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

Instead, this fixture models controller-owned Interop v0.2 claims:

1. `executed` — the controller key says it executed the approved command on delivery 1.
2. `retry_recognized` — the same controller key says delivery 2 matched the same verified owner and canonical signed approval and caused no new execution; this claim references the first controller receipt by event id + RFC 8785/JCS SHA-256 digest.
3. `different_signed_approval` — delivery 2 presents a different valid signed object under the same owner and approval ID. The controller observation references the first receipt but asserts zero additional executions. It does not decide whether the new approval supersedes the old one or authorizes another execution.

The useful downstream fact is therefore not merely “the same approval was delivered twice.” It is the controller's attributable statement that the two deliveries corresponded to one execution.

## Native PIC evidence remains authoritative

`run.ts` performs a fixture-limited independent check of the committed PIC vector:

- Ed25519 signature over the canonical `PIC-ATT/1.0` payload;
- exact argument digest binding;
- claim and intent digests;
- tool / impact / provenance binding;
- evidence form and owner key id; and
- expiry at the public bundle's reference instant.

That is only an interoperability check for this pinned public vector and the narrowly scoped generated variants below. It is **not** a replacement implementation of the PIC SDK or a claim that BoundaryAttest owns PIC semantics.

## Controller receipt shape

Each signed claim binds:

- raw-byte SHA-256 + byte length of the exact PIC proposal;
- upstream PIC Git blob SHA (only for the original exact bytes; null for generated deliveries);
- SHA-256 of the canonical PIC-ATT/1.0 object verified under the owner key;
- SHA-256 of the independently supplied owner's DER/SPKI public key;
- PIC approval id;
- PIC tool name;
- the native PIC signed `args_digest`;
- delivery index;
- controller decision;
- execution-count delta; and
- for either follow-up observation, the prior controller receipt event id + digest, checked against the independently verified earlier delivery binding.

The expected controller public key is supplied independently to the verifier.

## Approval identity versus delivery identity

Independent review by Fabio Marcello Salvadori identified that raw proposal
bytes are not the signed approval itself. The pinned canonical attestation is
399 bytes, SHA-256:

```
dedc81c6405d0c029b7bd7ed2e22fbf933463644d5e383ea363660af0601b340
```

The new signed controller fields are `pic_approval.attestation_sha256` and
`pic_approval.owner_public_key_sha256` (the latter is SHA-256 of the DER/SPKI
public key, not the human-readable PIC key ID). Compare these together with
the signed approval ID/args context, after verifying each proposal under the
independently selected owner key. Equality of signed-message digests means
the same canonical message, not necessarily the same signature bytes or
proof of the same real-world approval event.

| Delivery 2 | Raw digest vs. delivery 1 | Canonical signed object | Controller decision | New executions |
| --- | --- | --- | --- | --- |
| Exact replay | same | same | retry_recognized | 0 |
| JSON reserialization | different | same | retry_recognized | 0 |
| Later expiry, signed again with the public test key | different | different | different_signed_approval | 0 |

The independent raw pin remains mandatory for the original upstream vector.
`verifyPicDeliveryBytes` is a separate, deliberately limited check of the
pinned proposal and generated reserialization/expiry variants: compact,
two-space pretty or canonical outer JSON (optional final newline), canonical
signed payload, and otherwise the same proposal/attestation fields as the
pinned example. It does not implement general PIC acceptance or dispatch a
device. The later-expiry control uses the publicly documented RFC 8032 test
seed; no production signing material is used. Both exact deliveries are
checked separately and neither generated variant is claimed to be the
upstream Git blob.

The controller verifier requires the independently derived prior binding for
a changed raw delivery; the same-byte case can reuse the current binding.
It revalidates the prior signed execution against that prior binding, then
compares approval identity across the two records. A second execution is
outside this two-delivery fixture. This is not a general replay cache,
re-authorization rule, lifecycle rule or exactly-once execution protocol.

The originally generated example receipts without the two new fields are not
accepted by this revised fixture validator; the Interop v0.2 envelope and
native PIC vector remain unchanged.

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

- changed pinned PIC proposal bytes (original artifact pin stays strict);
- mutated arguments, unsigned expiry changes, invalid owner keys and ambiguous generated encodings;
- re-spaced signed payloads with the original valid signature (`unsupported_pic_fixture_attestation_encoding`); this is a fixture encoding limit, not a native PIC rejection;
- changed arguments with a matching updated signed digest and intent, re-signed under the same test owner and approval ID (`unsupported_pic_fixture_variant`); this is a fixture scope limit, not a claim about native PIC acceptance;
- a valid changed signed approval mislabeled as a retry, or a reserialization mislabeled as a different approval;
- unbound or substituted approval digests/owner key fingerprints;
- second-delivery execution claims or a different-approval observation claiming a new effect;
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
