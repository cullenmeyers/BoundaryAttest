# Aegis + Orunmila native-evidence seam v0.1

This example verifies the **published sanitized 5-case bundle** from:

https://github.com/RevSheggs/orunmila/issues/34

**All five cases were scripted harness runs, not live interactive agent sessions.** Christian Lamas [confirmed their case-by-case provenance](https://github.com/RevSheggs/orunmila/issues/34#issuecomment-8130815330): the driver used real Aegis `SwarmEngine` policy/ledger code and an in-process Node wrapper invoking Orunmila v1.1.1's `createRouter` with a deterministic synthetic clock. BoundaryAttest does **not** re-sign, wrap, or replace either system's native record.

| Case | Reported scripted construction |
|---|---|
| 1 | Positive observation (`mode="saw"`). |
| 2 | Synthetic `saw_nothing` / R11: `Atomics.wait` starved callbacks in the shared test process. |
| 3 | Synthetic clock advance past 125 seconds inside a 300-second token TTL. |
| 4 | Deliberately mismatched marker (`tamper_marker=True`, different digest/attempt). |
| 5 | Real `SwarmEngine` policy denial inside the harness (`no_write`). |

Case 2 has **not** been observed by Christian in a live separate-process `orunmila watch` session. The harness's in-process callback starvation should not be interpreted as a failure mode demonstrated in a normal separate-process Sentinel deployment.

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
5. derives the cross-system result from the published evidence.

This verifier is scoped to the original Orunmila v1.1.1 bundle. It is not a verifier for v1.3.0+ records: in a `fingerprint_mismatch` conflict, attribution of the agent's write must compare against `wrote`, not the later `net_change.after` / `found`. See [Orunmila's correlation specification](https://github.com/RevSheggs/orunmila/blob/main/spec/correlating.md) and [maintainer clarification](https://github.com/cullenmeyers/BoundaryAttest/pull/29#issuecomment-8105405123). Supporting those newer records would require a separate experiment.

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

For Orunmila specifically, `verify_ok: true` reports that the provided record passes its internal hash-chain integrity check. Orunmila's hash chain is **not a signature**: someone can construct a new internally valid chain. `verify_ok: true` alone does not authenticate the record's origin, establish that a live agent session produced it, or establish who produced it.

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
- a positive observation in the scripted fixture with the wrong fingerprint remains a mismatch;
- the scripted Aegis policy denial with `no_write` is accepted as the negative control only when the published Aegis chain check and Orunmila record-integrity check are also true.

No actor's evidence is relabeled as another actor's claim.

## Run

```sh
npm run build
npm test
npm run example:aegis-orunmila-seam-v0.1
```

The fixture is copied from the public issue's `five_cases_bundle.json` block for deterministic regression testing.
