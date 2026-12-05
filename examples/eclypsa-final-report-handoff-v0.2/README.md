# ECLYPSA synthetic final-report handoff → BoundaryAttest v0.2

This is a BoundaryAttest-authored **synthetic interoperability experiment** approved for review in [`mkfih3r/eclypsa-ai#2`](https://github.com/mkfih3r/eclypsa-ai/issues/2#issuecomment-7442410359).

It is **not an official ECLYPSA report schema**, changes no ECLYPSA code, and makes no claim of ECLYPSA integration, adoption, endorsement, production support, or execution.

The fixture is pinned to ECLYPSA repository `mkfih3r/eclypsa-ai`, commit `26d0c6c4012790957b695613773a1e550eca60d7`, with the current relevant source paths:

- `agent/react.py` — the ReAct loop currently returns the final `action_input` as a string;
- `api/server.py` — the current `/v1/agent/execute` response exposes status/task/version/telemetry rather than a stable committed final-report artifact.

Because ECLYPSA does not currently define an authoritative final-report serialization for this boundary, `synthetic-final-report.json` is intentionally marked as a test representation.

## What the experiment tests

The experiment keeps two actor claims separate:

```text
server_attested
→ expected server signer says:
  "I exported these exact synthetic report bytes."

client_observed
→ distinct expected client signer says:
  "I observed these exact report bytes and this exact server receipt."
```

The client receipt binds the server receipt by the SHA-256 of its RFC 8785/JCS canonical bytes. Both receipts independently bind the same report raw-byte SHA-256 and byte length.

The two roles use **different Ed25519 test keys**. A valid signature from the wrong expected key or wrong receipt role is rejected.

## Expected-key model

The verifier receives both expected public keys independently:

- the server key reuses BoundaryAttest's published v0.2 test-vector key;
- `client-public-key.pem` is a separate fixture-only client key.

Neither receipt is allowed to establish its own trust merely by naming or bundling a key. `public_key_id` is only the SHA-256 fingerprint of the independently supplied expected SPKI public key.

The checked-in private keys are public **test-only** material and are unsafe for production.

## What successful verification means

Successful verification establishes only that:

1. the independently expected server signer signed an export claim bound to the exact synthetic report bytes;
2. the independently expected client signer signed a separate observation claim bound to those same bytes; and
3. the client observation references the exact server receipt object.

It does **not** establish:

- that ECLYPSA actually ran;
- that any target was scanned;
- authorization or scope correctness;
- plugin correctness;
- finding truth or severity;
- completeness of evidence;
- runtime integrity;
- signer organizational authority;
- production key custody;
- independently witnessed time; or
- that this synthetic JSON shape is an ECLYPSA report format.

ECLYPSA remains authoritative for its authorization, execution, scope, plugin semantics, findings, and evidence interpretation.

## Verify and regenerate

```sh
npm run build
npm test
npm run example:eclypsa-final-report-handoff-v0.2
npm run generate:eclypsa-final-report-handoff-v0.2
git diff --exit-code -- examples/eclypsa-final-report-handoff-v0.2
```

Focused tests cover the valid fixture; changed report bytes; invalid signatures; wrong independently supplied server/client keys; correctly signed role swaps; client/server receipt binding mismatch; and correctly signed wrong artifact digests.

If this adds no meaningful assurance beyond ECLYPSA's native evidence model, the correct result is to record the experiment as a non-fit rather than add an unnecessary integration.
