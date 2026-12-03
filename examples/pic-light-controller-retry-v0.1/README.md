# PIC light-controller retry boundary fixture v0.1

Status: synthetic BoundaryAttest interoperability example built against the public PIC Standard light-controller interop vector.

Upstream fixture:
https://github.com/pic-standard/pic-standard/tree/main/examples/light-controller

Pinned accepted proposal:
https://github.com/pic-standard/pic-standard/blob/main/examples/light-controller/interop-bundle/signed_flash_2s.json

Upstream Git blob SHA: `cef66335fdb3a596dd8e7931dfa8ef7abb612b74`

Raw UTF-8 SHA-256 of the checked-in accepted proposal bytes:

```text
46a43504312d3652b2ce8f9dfb7f51c2e5b784f6eb5e3401f3fbce1a501d692d
```

The copied PIC material is public test material. The owner key in the PIC bundle comes from a published RFC 8032 test vector and must never be used for a real device.

## Why this fixture exists

PIC already owns the approval claim:

```text
owner
  -> signs exact light.flash arguments

PIC
  -> verifies the owner signature and proposal/argument bindings
```

The controller has a different claim after dispatch:

```text
delivery 1
  -> controller observes this approval for the first time
  -> calls flash() once

reply is lost

delivery 2
  -> same PIC approval arrives again
  -> controller recognizes the retry
  -> does not execute a second time
```

BoundaryAttest does **not** wrap the PIC approval or replace PIC verification.

Instead, this fixture models two controller-owned Interop v0.2 claims:

1. `executed` — the controller key says it executed the approved command on delivery 1.
2. `retry_recognized` — the same controller key says delivery 2 matched the same approval/command and caused no new execution; this claim references the first controller receipt by event id + RFC 8785/JCS SHA-256 digest.

The useful downstream fact is therefore not merely “the same approval was delivered twice.” It is the controller's attributable statement that the two deliveries corresponded to one execution.

## Native PIC evidence remains authoritative

`run.ts` performs a fixture-limited independent check of the committed PIC vector:

- Ed25519 signature over the canonical `PIC-ATT/1.0` payload;
- exact argument digest binding;
- claim and intent digests;
- tool / impact / provenance binding;
- evidence form and owner key id; and
- expiry at the public bundle's reference instant.

That is only an interoperability check for this pinned public vector. It is **not** a replacement implementation of the PIC SDK or a claim that BoundaryAttest owns PIC semantics.

## Controller receipt shape

Each signed claim binds:

- raw-byte SHA-256 + byte length of the exact PIC proposal;
- upstream PIC Git blob SHA;
- PIC approval id;
- PIC tool name;
- the native PIC signed `args_digest`;
- delivery index;
- controller decision;
- execution-count delta; and
- for a retry, the prior controller receipt event id + digest.

The expected controller public key is supplied independently to the verifier.

## Proof boundary

A passing controller receipt proves only that the expected controller key signed the unchanged claim and that the fixture-level bindings match.

It does **not** independently prove:

- that the physical light actually flashed;
- that the controller runtime was uncompromised;
- that the PIC owner was a real-world authorized person;
- that the signed controller observation is objectively true; or
- that no other side effect occurred.

PIC remains authoritative for the original approval. The controller remains the source of the later execution/retry observation.

## Negative controls

The runnable fixture rejects:

- changed PIC proposal bytes;
- a controller receipt bound to the wrong PIC `args_digest`;
- a controller observation naming a different device than the PIC-approved device;
- a retry receipt whose prior-receipt digest is wrong;
- a retry whose linked prior receipt is signed but fails the full executed semantics; and
- a retry claim that asserts another execution instead of `execution_count_delta: 0`.

## Run

```sh
npm run build
npm run example:pic-light-controller-retry-v0.1
npm test
```
