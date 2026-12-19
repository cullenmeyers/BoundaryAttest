# GUAC / UOR graph identity contract v0.1

Status: experimental end-to-end fixture. No BoundaryAttest, GUAC, or UOR protocol change.

This fixture follows the representation-specific addressing discussion in
[guacsec/guac#3343](https://github.com/guacsec/guac/issues/3343).

It composes two deliberately separate checks:

1. an **actual GUAC negative control** against the pinned key-value backend, showing
   that today's generic `Artifact { algorithm, digest }` identity cannot distinguish
   two records that share `sha256:<digest>` but use different addressing
   realizations/versions; and
2. a small **reference graph contract** for the semantics discussed in the issue.

The negative control is expected to observe the limitation. It is not a failing
GUAC test and this fixture does not claim GUAC already implements the reference
contract.

## Pins

GUAC source commit:

`a898815dd9bdf715e313b9b6cf82a46af60fe787`

UOR JSON addressing implementation:

`uor-addr = 0.4.0`

The UOR runner uses the real `uor_addr::json::address_sha256` entry point.

## Identity rule under test

```text
identity = (realization, version, address)

equal tuple
-> one identity node

different tuple
-> different identity nodes
```

The envelope is not part of record identity.

## Provenance rule under test

```text
same identity + same exact envelope ingested twice
-> one identity node
-> one provenance record

same identity + envelope A / signer A + envelope B / signer B
-> one identity node
-> two provenance records
```

In short:

```text
identity converges
history does not
```

## Required rows

1. The exact source bytes are addressed by `uor-addr 0.4.0`.
2. The same tuple plus the same exact envelope ingested twice is idempotent:
   one identity node and one provenance record.
3. The same tuple carried by two different envelopes/signers converges to one
   identity node while preserving both provenance records.
4. The same bare SHA-256 value under different realization/version tuples stays
   as two identity nodes.
5. Read-back by bare digest returns both collision nodes and exposes the
   realization/version for each; it never silently picks one.
6. The actual pinned GUAC key-value backend is exercised as a negative control:
   two logically distinct realization/version tuples reduced to the current
   `Artifact { algorithm: "sha256", digest }` shape converge to one GUAC node.

## Run

The workflow checks out the pinned GUAC source into `_guac/` and then runs:

```bash
bash verify.sh
```

The JSON report separates `current_guac_negative_control` from
`reference_contract` so a reader cannot mistake the reference behavior for
current GUAC behavior.
