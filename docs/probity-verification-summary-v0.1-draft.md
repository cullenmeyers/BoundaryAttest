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

The initial experiment tested whether resolved Probity results could project to
ordinary SLSA VSA while `not_established` emitted nothing.

That direct mapping is now rejected by this draft.

Independent review found that `not_established -> no VSA` prevents one direct
upgrade but does not prevent three other positive-upgrade paths:

1. **Claim-to-subject binding.** The pinned native Probity decision does not
   contain an artifact digest that establishes that its claim is the claim about
   the caller-supplied VSA `subject`.
2. **Lifecycle/currentness.** Silence on a later unresolved result does not
   revoke or supersede an older `PASSED` VSA that a consumer may still find.
3. **Derived-record consistency.** A projector that trusts a mutable derived
   `verificationResult` can emit `PASSED` even when the preserved native
   reason/checks still describe unresolved observation coverage.

The experimental derived predicate therefore continues to preserve:

```text
verificationResult =
  supported
  contradicted
  not_established
```

but the current safe projection rule is:

```text
supported       -> no ordinary VSA yet
contradicted    -> no ordinary VSA yet
not_established -> no ordinary VSA
```

A future ordinary VSA projection requires all of the following to be established
rather than inferred:

```text
native claim -> exact subject binding
claim lifecycle/currentness or supersession
exact native-decision consistency/re-derivation
```

The fixture retains an explicitly named unsafe projector only as a negative
control so these failure modes remain regression-tested.

## Native-decision consistency

The derived summary carries the SHA-256 of the exact native Probity decision
text plus the native schema version, case ID, claim type, reason, checks, and
policy digest.

The experiment now checks those fields back against the exact pinned native
decision before treating the derived record as internally consistent.

That consistency check still does **not** solve subject binding or lifecycle
semantics, so it is necessary but not sufficient for VSA projection.

## Carrier deferred

This experiment tests semantic loss before selecting a carrier. A later
experiment may place the derived statement in DSSE or another signed carrier,
but signature mechanics should not decide the result vocabulary or repair a
missing semantic binding.

## Non-proofs

A derived signed summary would establish attribution and integrity of the
signer's statement. It would not establish that:

- the underlying evidence is true or complete;
- the caller-supplied subject is natively bound to the Probity claim unless that
  binding is separately established;
- an older positive statement has been superseded;
- the signer chose an appropriate policy;
- the verifier implementation was uncompromised;
- a `supported` result is globally authoritative; or
- a recipient should delegate its own decision to the signer.
