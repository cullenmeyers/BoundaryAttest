# Aegis + Orunmila native-evidence seam v0.1

This example verifies the **published sanitized 5-case bundle** from:

https://github.com/RevSheggs/orunmila/issues/34

Christian Lamas published the bundle for independent review using Aegis and Orunmila v1.1.1. The exact live-versus-scripted construction of the individual sessions is still being clarified in that issue. This example therefore makes **no claim that a live agent session produced any of the records**. BoundaryAttest does **not** re-sign, wrap, or replace either system's native record.

## What BoundaryAttest does here

It acts only as a read-only external correlator.

For each case it:

1. checks the sanitized Aegis telemetry excerpt agrees with the bundle summary;
2. checks the sanitized Orunmila odù/session excerpts agree with the bundle summary;
3. recomputes the expected marker fingerprint from:

```json
{
  "attempt_id": "...",
  "request_digest": "sha256:..."
}
```

using BoundaryAttest's RFC 8785/JCS canonicalization plus SHA-256;
4. compares that digest to Orunmila's native `net_change.after`; and
5. derives the cross-system result from the native facts.

The expected published outcomes are:

| Case | Derived result |
|---|---|
| 1 | `CORRELATED_EVIDENCE` |
| 2 | `BROKER_ONLY_UNOBSERVED` |
| 3 | `UNRESOLVED_WITNESS_DOWN` |
| 4 | `DIGEST_MISMATCH` |
| 5 | `NEGATIVE_CONTROL_DENIED` |

## Important non-proof

The sanitized bundle includes Christian's native verification result `audit_chain_ok: true` and Orunmila `verify_ok: true`, plus selected telemetry / odù / verdict excerpts.

For Orunmila specifically, `verify_ok: true` means the provided hash-chained record is internally intact / has not been changed after it was written. Orunmila's hash chain is **not a signature**, and `verify_ok: true` does not establish that a live agent session produced the record or who produced it.

The bundle also does **not** include every raw Aegis SQLite ledger row or every raw Orunmila chain row needed to independently replay both native verifiers from first principles.

Therefore this example independently verifies:

- consistency of the published sanitized excerpts;
- the cross-system marker fingerprint join;
- the derived five-case classification.

It does **not** independently re-prove the entire native Aegis or Orunmila chain from omitted bytes, prove live-session provenance, or prove which OS process physically wrote the marker file.

That distinction is deliberate. Native evidence remains native evidence.

## Why this matters

The experiment demonstrates a useful BoundaryAttest role that does not require another receipt:

```text
Aegis native broker/executor record
          +
Orunmila native Glove/Sentinel record
          |
          v
read-only BoundaryAttest correlation
          |
          +--> facts that line up
          +--> facts that conflict
          +--> facts that remain unresolved
```

In particular:

- `watch_proven=false` keeps Case 3 unresolved even when the file fingerprint matches;
- `saw_nothing` remains weaker than a positive Sentinel observation;
- a real filesystem observation with the wrong fingerprint remains a mismatch;
- an Aegis policy denial with no side effect is accepted as the negative control only when the published Aegis chain check and Orunmila record-integrity check are also true.

No actor's evidence is relabeled as another actor's claim.

## Run

```sh
npm run build
npm test
npm run example:aegis-orunmila-seam-v0.1
```

The fixture is copied from the public issue's `five_cases_bundle.json` block for deterministic regression testing.
