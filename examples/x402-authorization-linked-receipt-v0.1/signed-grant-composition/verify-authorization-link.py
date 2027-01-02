#!/usr/bin/env python3
"""Narrow synthetic composition check, adapted from Nightshift Labs PR #4.

This is not a payment, authorization-policy, or general consent verifier.
Both expected keys are receiver inputs, not trust anchors taken from a grant.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / "python-interop-v0.1"))
from verify_receipt import verify_receipt  # noqa: E402


def strict_object(text: str) -> dict:
    def pairs(entries):
        obj = {}
        for key, value in entries:
            if key in obj:
                raise ValueError("duplicate JSON member")
            obj[key] = value
        return obj

    def reject_constant(value):
        raise ValueError("non-JSON constant")

    obj = json.loads(text, object_pairs_hook=pairs, parse_constant=reject_constant)
    if not isinstance(obj, dict):
        raise ValueError("expected JSON object")
    return obj


def canonical_body(grant: dict) -> bytes:
    # Preserve the contributor's canonical-body digest rule, restricted to
    # the ASCII, float-free, safe-integer JSON subset exercised by this fixture.
    body = {k: v for k, v in grant.items() if k not in ("content_sha256", "signatures")}

    def check(value):
        if value is None or isinstance(value, bool):
            return
        if isinstance(value, str) and value.isascii():
            return
        if isinstance(value, int) and abs(value) <= 2**53 - 1:
            return
        if isinstance(value, list):
            for item in value:
                check(item)
            return
        if isinstance(value, dict):
            for key, item in value.items():
                if not key.isascii():
                    raise ValueError("unsupported canonical key")
                check(item)
            return
        raise ValueError("unsupported canonical value")

    check(body)
    if body.get("schema") != "nightshift.consent_receipt.v1" or type(body.get("schema_version")) is not int or body["schema_version"] != 1:
        raise ValueError("unsupported fixture profile")
    return json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def verify_grant(grant: dict, expected_key: bytes | None) -> dict:
    try:
        canonical = canonical_body(grant)
    except (TypeError, ValueError):
        return {"verdict": "REJECTED", "reason": "invalid_fixture_body", "body_sha256": None}
    digest = sha256(canonical)

    def outcome(verdict, reason):
        return {"verdict": verdict, "reason": reason, "body_sha256": digest}

    if grant.get("content_sha256") != digest:
        return outcome("REJECTED", "grant_digest_mismatch")
    try:
        auth = grant["signatures"]["authorizer"]
        if auth["alg"] != "ed25519" or not re.fullmatch(r"[0-9a-f]{64}", auth["public_key"]) or not re.fullmatch(r"[0-9a-f]{128}", auth["signature"]):
            return outcome("REJECTED", "invalid_grant_signature_metadata")
        embedded = bytes.fromhex(auth["public_key"])
        signature = bytes.fromhex(auth["signature"])
    except (KeyError, TypeError, ValueError):
        return outcome("REJECTED", "invalid_grant_signature_metadata")
    if expected_key is None or len(expected_key) != 32:
        return outcome("NOT_ESTABLISHED", "missing_or_invalid_expected_authorizer_key")
    if embedded != expected_key:
        return outcome("REJECTED", "authorizer_key_mismatch")
    try:
        Ed25519PublicKey.from_public_bytes(expected_key).verify(signature, canonical)
    except (ValueError, InvalidSignature):
        return outcome("REJECTED", "invalid_grant_signature")
    return outcome("VERIFIED", "expected_test_authorizer_signed_body")


def evaluate(receipt_text: str, grant_text: str, artifact: bytes,
             expected_authorizer_key: bytes | None, expected_receipt_key: bytes) -> dict:
    try:
        receipt = strict_object(receipt_text)
        envelope = verify_receipt(receipt_text, expected_receipt_key)
    except (TypeError, ValueError):
        receipt, envelope = {}, {"ok": False, "reason": "invalid_receipt_json"}
    try:
        grant = strict_object(grant_text)
        external = verify_grant(grant, expected_authorizer_key)
    except (TypeError, ValueError):
        external = {"verdict": "REJECTED", "reason": "invalid_grant_json", "body_sha256": None}

    claim = receipt.get("claim")
    if not isinstance(claim, dict):
        claim = {}
    digest = external["body_sha256"]
    # These are comparisons only; even a matching link does not authenticate
    # the grant or the receipt. The overall result requires both signatures.
    ref_ok = digest is not None and claim.get("authorization_ref") == "sha256:" + digest
    artifact_ok = claim.get("artifact_hash") == "sha256:" + sha256(artifact)
    return {
        "ok": external["verdict"] == "VERIFIED" and envelope.get("ok") is True and ref_ok and artifact_ok,
        "grant": external,
        "boundaryattest_envelope": envelope,
        "authorization_ref_matches_grant_body": ref_ok,
        "result_artifact_hash_matches": artifact_ok,
        "authority_applicability": "NOT_EVALUATED",
        "execution_or_settlement": "NOT_ESTABLISHED",
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--receipt", type=Path, default=HERE / "boundaryattest-receipt.json")
    parser.add_argument("--grant", type=Path, default=HERE / "authorization-grant-signed.json")
    parser.add_argument("--artifact", type=Path, default=HERE / "result-artifact.json")
    parser.add_argument("--expected-authorizer-key", type=Path, help="receiver-selected raw Ed25519 public key as hex; never read from the grant")
    parser.add_argument("--expected-receipt-key", type=Path, required=True, help="receiver-selected Ed25519 SPKI PEM")
    args = parser.parse_args()
    try:
        authorizer = bytes.fromhex(args.expected_authorizer_key.read_text().strip()) if args.expected_authorizer_key else None
        result = evaluate(args.receipt.read_text(encoding="utf-8"), args.grant.read_text(encoding="utf-8"),
                          args.artifact.read_bytes(), authorizer, args.expected_receipt_key.read_bytes())
    except (OSError, ValueError, UnicodeError):
        print(json.dumps({"ok": False, "reason": "missing_or_invalid_input"}))
        return 1
    print(json.dumps(result, indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
