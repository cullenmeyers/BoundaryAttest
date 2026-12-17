# GUAC / UOR address conformance fixture v0.1

This is an isolated, **non-normative** interoperability fixture. It does not change
BoundaryAttest core verification, receipt semantics, or the draft verification-record
profile.

The fixture tests the addressing distinction discussed in GUAC issue #3343:

- a raw byte digest identifies exact bytes;
- a JSON κ address identifies a JSON value under a named realization and version;
- the digest label alone is not the complete evidence identity;
- duplicate JSON member names reject before canonicalization;
- an addressed record keeps the same record identity when moved between envelopes,
  provided the envelope is not part of the addressed content.

Source discussion:
https://github.com/guacsec/guac/issues/3343#issuecomment-7821789237

## Pinned implementation

The cross-implementation runner uses `uor-addr = 0.4.0` and its SHA-256 JSON
entry point, corresponding to tag `v0.4.0` at commit:

`69f6b3afa6a103b55d1ff1a46e7ed790d5fd4572`

The realization under test is named by this fixture as:

`uor-json-jcs-nfc / 0.4.0 / sha256`

That name is fixture metadata, not a new BoundaryAttest standard identifier.

## Expected distinctions

`1a` and `1b` have different raw byte SHA-256 values but the same κ address.

`2a` (`1`) and `2b` (`1.0`) remain distinct under uor-addr 0.4.0.
This deliberately must not be generalized to every JCS-based realization.

`3` contains duplicate JSON member names and must reject.

`4a`, `4b`, and `4c` encode the same string using literal NFC, an escaped
code point, and NFD respectively. They have different raw digests but the same
κ address under the pinned NFC realization.

`5-raw-same-label-different-realization` deliberately shares the literal
`sha256:...` value of `1a`, but it uses `raw-bytes / 1` rather than
`uor-json-jcs-nfc / 0.4.0`. The fixture therefore assigns it a different
equivalence class. Consumers must compare realization + version + address, not
the digest string alone.

The two envelope examples carry the same record bytes as base64 while changing
envelope metadata. The runner verifies that the extracted record bytes remain
identical; the envelope identity never participates in the record address.

## Run

```bash
node examples/guac-uor-address-conformance-v0.1/verify.mjs
```

The Node runner recomputes raw SHA-256 and invokes the pinned Rust UOR JSON
SHA-256 implementation for κ-address results.
