# Signed external grant composition — synthetic companion

This is a maintained, fixture-specific follow-up to **Nightshift Labs'
[PR #4](https://github.com/cullenmeyers/BoundaryAttest/pull/4)**, pinned at
[`1b195710684435becb6c5946440cfb08a6dace46`](https://github.com/cullenmeyers/BoundaryAttest/tree/1b195710684435becb6c5946440cfb08a6dace46/examples/x402-authorization-linked-receipt-v0.1).
The contributor's unsigned grant body, signed grant, signed BoundaryAttest
receipt and result artifact are copied **byte-for-byte** into this folder.
The original PR branch is not modified. The newer
[parent example](../README.md), including its distinct executor/operator
roles and exact-file digest rule, remains unchanged.

This companion retains the contributor's different, explicitly declared link
rule:

- External grant: SHA-256 of the canonical grant **body**, excluding
  `content_sha256` and `signatures`, with the original synthetic
  Ed25519 signature.
- BoundaryAttest: native Interop v0.1 signature over the claim; compare
  `authorization_ref` to the recomputed canonical grant-body digest
  prefixed with `sha256:`.
- Result artifact: SHA-256 of the **exact** file bytes.

This body digest is not a commitment to the exact signed grant envelope.
Reformatting the grant JSON can preserve its body commitment; reformatting
the result file changes the result digest. This is the declared
ASCII, float-free, safe-integer JSON subset of this fixture, not a general
consent-receipt schema or a new BoundaryAttest link rule.

## Why the independent expected authorizer key matters

The original check verified the grant using the public key inside the
received grant. In a local regression, the same grant body was signed by a
new unrelated test key. The original checker returned `ok: true` even though
the expected authorizer had changed: the grant body digest, BoundaryAttest
signature, and result digest still matched.

The replacement checker requires the expected authorizer key from the
receiver, compares it to the embedded key and verifies using the expected
key. The expected receipt key is independently selected as well.
Missing expected authorizer context remains NOT_ESTABLISHED; a different
authorizer key is a distinct rejection, without changing the validity of
the BoundaryAttest envelope or the body/reference comparison.

`expected-test-authorizer-key.hex` pins the public test key from the **reviewed
original fixture** at the commit above. It is a separate receiver input for
this controlled experiment, not evidence of real identity, custody, or
independent organizational key distribution. A real receiver must establish
the expected authorizer under its own trust policy, outside the arriving
grant itself.

## Reproduce

From the repository root (uses the Python interop CI dependencies):

```sh
python3 -m pip install -r examples/python-interop-v0.2/requirements.txt
d=examples/x402-authorization-linked-receipt-v0.1/signed-grant-composition
python3 "$d/verify-authorization-link.py" \
  --expected-authorizer-key "$d/expected-test-authorizer-key.hex" \
  --expected-receipt-key examples/python-interop-v0.1/demo-public-key.pem
python3 "$d/test_verify_authorization_link.py" -v
```

Expected: `ok: true`, grant verdict VERIFIED, BoundaryAttest envelope
`ok: true`, matching grant body and result hashes. Authority applicability
remains NOT_EVALUATED and execution/settlement NOT_ESTABLISHED. Negative
controls include a valid unrelated signature over identical body bytes,
missing/wrong expected key, invalid signature, changed grant body, wrong
receipt signer, valid receipt signature with incorrect authorization link,
changed result bytes, a placeholder grant and duplicate JSON members.

No new signature was added to the four preserved source artifacts. The
negative controls generate ephemeral test keys solely to exercise failure
paths. The original historical receipt does not carry the newer explicit
executor and transaction references. Neither a passing composition nor the
grant's signed fields establishes that the action was authorized, fresh,
unrevoked, actually executed, settled, or legally sufficient. This is not
an x402 implementation, Nightshift integration/adoption or production
authorization verifier. It changes no BoundaryAttest core or schema.

Thanks to Nightshift Labs for the original independently signed synthetic
grant and composition checker.
