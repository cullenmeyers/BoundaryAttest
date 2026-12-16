# Probity verification-summary mapping v0.1 (draft)

Status: experimental interoperability note. No protocol or release commitment.

## Selection rule

Probity already owns the verification semantics. BoundaryAttest should not
invent a parallel meaning for `supported`, `contradicted`, or
`not_established`.

A separate signed handoff can still be useful when a verifier needs to make the
attributable claim:

> I ran this verifier over these exact inputs under this policy and obtained
> this native result.

The record should preserve the native Probity result rather than translate
uncertainty into a binary outcome.

## VSA relationship

Reuse VSA-shaped fields where the meaning matches:

- statement `subject`;
- `verifier`;
- `timeVerified`;
- `resourceUri`;
- `policy`.

Do not use an extension field to carry `not_established` inside an otherwise
ordinary VSA. A conforming VSA consumer may ignore that extension and only test
whether `verificationResult == PASSED`.

The experimental derived predicate therefore allows:

```text
verificationResult =
  supported
  contradicted
  not_established
```

An ordinary VSA projection is allowed only for resolved results:

```text
supported    -> PASSED
contradicted -> FAILED
not_established -> no VSA
```

This mapping is intentionally specific to Probity. It does not collapse the
generic BoundaryAttest verification-record draft's finer per-check states such
as `unresolved`, `not_run`, or `evidence_unavailable`.

## Carrier deferred

This experiment tests semantic loss before selecting a carrier. A later
experiment may place the derived statement in DSSE or another signed carrier,
but signature mechanics should not decide the result vocabulary.

## Non-proofs

A derived signed summary would establish attribution and integrity of the
signer's statement. It would not establish that:

- the underlying evidence is true or complete;
- the signer chose an appropriate policy;
- the verifier implementation was uncompromised;
- a `supported` result is globally authoritative; or
- a recipient should delegate its own decision to the signer.
