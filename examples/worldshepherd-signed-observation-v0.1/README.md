# WorldShepherd synthetic signed-observation replay

Independent reproduction of Brandon Davis's frozen synthetic fixture, not
native BoundaryAttest, WorldShepherd or Upper Hand conformance. No receipt is
wrapped or re-signed. The upstream archive is not vendored and no private
keys are required. This is a fixture-specific verifier for the pinned bytes,
not a general-purpose verifier for arbitrary receipts.

## Source and integrity

- [Pinned upstream exchange](https://github.com/Bdavis1390/sara-service-health/tree/a95d1c5acefce7748cc8091d7e04330b3cb6cb9e/examples/synthetic-signed-observation-87112113)
- Publication commit: `a95d1c5acefce7748cc8091d7e04330b3cb6cb9e`.
- Original fixture commit (recovered from bundle): `87112113ce3967b383c02523a741cc060bed68d2`.
- Archive SHA-256: `873b3e6ef17071f6a29201e8f232bb10902b12cecdc399c31f6425ef74275733`.
- Bundle SHA-256: `340d6503fda8ba9e0089debe811b32c1a157cf472f423c6443fc15ff9de73650`.
- Frozen-SHA256SUMS SHA-256: `ea12b896d336e791801f30d37e82a92c17b47621dbee2a1a22b5436e8e91e778`.

This newly frozen instance is not the earlier ephemeral-signature set.
All 13 frozen file digests matched the upstream manifest before and after
replay; the Git bundle checkout and extracted archive matched byte-for-byte.

## Reproduce

Download the two files from the pinned upstream folder. From the BoundaryAttest
repository root, substitute your download directory for `/path/to/downloads`:

```sh
work=$(mktemp -d)
archive=/path/to/downloads/Cullen-synthetic-frozen-87112113.tar.gz
bundle=/path/to/downloads/Cullen-synthetic-frozen-87112113.bundle
shasum -a 256 "$archive" "$bundle"
# Stop unless both hashes above match the published pinned values.
mkdir "$work/archive"
tar -xzf "$archive" -C "$work/archive"
git clone "$bundle" "$work/bundle"
git -C "$work/bundle" rev-parse HEAD
diff -r --exclude=.git "$work/archive" "$work/bundle"
node examples/worldshepherd-signed-observation-v0.1/verify.mjs "$work/archive/frozen" > "$work/results.json"
diff -u examples/worldshepherd-signed-observation-v0.1/results.json "$work/results.json"
node examples/worldshepherd-signed-observation-v0.1/verify.mjs "$work/bundle/frozen" > "$work/bundle-results.json"
diff -u "$work/results.json" "$work/bundle-results.json"
```

Node 20+; no dependencies, network access, signer or generator needed for the
independent verifier. The verifier first checks its own pinned 13-file
digest map, then verifies Ed25519 signatures with the frozen public keys
against canonical ASCII payload bytes, computes the claim digest directly
from the original bytes, and checks attempt, generation, target, expectation
and verifier role. Raw observations are compared to the actual expected
bytes and independently checked against signed digests and lengths.

The separate upstream Python replay was run using Python 3 with cryptography
50.0.0 and agreed with the Node 24.24.0 verifier (9/9 dispositions and 3/3
raw-byte/availability controls). The checked-in results are the Node output
from both unpacked copies. A one-byte newline append to a **scratch copy**
of the claim was also rejected by the pinned-file integrity check before
replay. No shared input was changed.

## Dispositions

| Case | Signature | Disposition |
| --- | --- | --- |
| matching bytes | valid | MATCH |
| different bytes | valid | MISMATCH |
| missing observation | absent | NOT_RUN_OR_UNOBSERVED |
| signed missing-file observation | valid | READ_ERROR |
| tampered length | invalid | INVALID_SIGNATURE |
| wrong expected key | invalid | INVALID_SIGNATURE |
| previous generation | valid | BINDING_MISMATCH |
| different attempt, same expected bytes | valid | BINDING_MISMATCH |
| different filed expectation | valid | BINDING_MISMATCH |

The three binding controls differ in both the named field and the original
claim digest; this does not isolate either check's independent contribution.
The signed READ_ERROR has null digest and length. The absent observation has
no signature or receipt, and is not evidence that the reader ran. A valid
MATCH is synthetic evidence for a native decision, **not** a native LANDED
verdict, proof of execution, production trust, or claim truth.

Normal repository CI does not download external fixture archives. The exact
upstream bytes were verified locally using the independent script above;
the next step is an actual native verification exchange with collaborators.
