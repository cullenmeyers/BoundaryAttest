from __future__ import annotations

import json
import sqlite3
import tempfile
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path

import arp
from arp.jsonio import loads

ARP_PIN = "52e05903d6f1ce3dbc7fe3496b9c56bbb70180b0"
ROOT = Path("arp/conformance/v0.1/inputs")

cases = {c["id"]: c for c in loads((ROOT / "index.json").read_text())["cases"]}
raw = {k: (ROOT / cases[k]["record"]).read_bytes() for k in ("V01", "V05", "V06")}

expected = {
    "V01": ("pass", "accept"),
    "V05": ("pass", "modify"),
    "V06": ("fail_2", "none"),
}

observed = {}
for case_id in ("V01", "V05", "V06"):
    c = cases[case_id]
    record = loads(raw[case_id].decode("utf-8"))
    keys = arp.FileKeyDirectory(ROOT / c["keys"])
    chain_bytes = (ROOT / c["chain"]).read_bytes()
    chain = arp.Ledger()
    for line in chain_bytes.splitlines():
        if line.strip():
            chain.append(loads(line.decode("utf-8")))
    verification, policy = arp.Verifier(keys, chain=chain).verify_and_decide(
        record, arp.TrustPolicy()
    )
    native = "pass" if verification.ok else f"fail_{verification.failure.step}"
    decision = policy.decision if policy else "none"
    observed[case_id] = {"native": native, "policy": decision}
    assert (native, decision) == expected[case_id], (
        case_id,
        (native, decision),
        expected[case_id],
    )

# Reproduce the receiver-scoped claim_once distinction with the same fixed clock
# used in Christopher's addendum. This tests reservation semantics only.
keys = arp.FileKeyDirectory(ROOT / cases["V01"]["keys"])
fixed = datetime(2026, 12, 8, 15, 48, 28, tzinfo=timezone.utc)
limits = arp.ReceiverTimePolicy(
    maximum_age=timedelta(minutes=5),
    future_skew=timedelta(0),
    clock=lambda: fixed,
)
policy = arp.TrustPolicy()

native_conditions = [
    ("R1", "V06", "receiver-1", "shared", "fail_2", "none", "none", 0),
    ("R2", "V05", "receiver-1", "shared", "pass", "modify", "modify", 0),
    ("R3", "V01", "receiver-1", "shared", "pass", "accept", "accept", 1),
    ("R4", "V01", "receiver-1", "shared", "pass", "accept", "refuse", 1),
    ("R6", "V01", "receiver-2", "shared", "pass", "accept", "accept", 2),
    ("R7", "V01", "receiver-1", "separate", "pass", "accept", "accept", 1),
]

claim_once = []
with tempfile.TemporaryDirectory() as td:
    td = Path(td)
    for ident, case_id, receiver, store, want_native, want_policy, want_claim, want_rows in native_conditions:
        verifier = arp.Verifier(keys, chain=arp.Ledger(), time_policy=limits)
        record = loads(raw[case_id].decode("utf-8"))
        verification, ordinary = verifier.verify_and_decide(record, policy)
        db = td / (store + ".sqlite")
        if ident == "R7":
            db = td / "separate.sqlite"
        verification2, claimed = verifier.claim_once(
            record, policy, receiver_id=receiver, database=db
        )
        assert verification.to_dict() == verification2.to_dict()
        got_native = "pass" if verification.ok else f"fail_{verification.failure.step}"
        got_policy = ordinary.decision if ordinary else "none"
        got_claim = claimed.decision if claimed else "none"
        rows = 0
        if db.exists():
            with closing(sqlite3.connect(db)) as conn:
                rows = conn.execute("SELECT count(*) FROM claims").fetchone()[0]
        got = (got_native, got_policy, got_claim, rows)
        want = (want_native, want_policy, want_claim, want_rows)
        assert got == want, (ident, got, want)
        claim_once.append(
            {
                "id": ident,
                "case": case_id,
                "receiver": receiver,
                "store": store,
                "native": got_native,
                "policy": got_policy,
                "claim_once": got_claim,
                "rows": rows,
            }
        )

print(json.dumps({
    "arp_pin": ARP_PIN,
    "native": observed,
    "claim_once": claim_once,
}, indent=2))
