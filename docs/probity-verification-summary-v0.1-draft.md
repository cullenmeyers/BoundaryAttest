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
all required checks resolved (separate from the native result)
claim lifecycle/currentness or supersession
exact native-decision consistency/re-derivation
```

The fixture retains an explicitly named unsafe projector only as a negative
control so these failure modes remain regression-tested.

## Native-decision consistency

The derived summary carries the SHA-256 of the exact native Probity decision
text plus the native schema version, case ID, claim type, reason, checks,
policy digest, and the exact native `scope.limit` string.

The recipient must supply an expected SHA-256 of the native decision,
independently selected before reading the candidate summary or candidate native
text. Both `derivedMatchesNativeDecision()` and `derivedMatchesProbityBinding()`
require this argument and reject omitted or mismatched pins. The manifest digest
alone does not identify the result: changing `not_established` to `supported`
and changing its checks can leave the manifest unchanged. Re-deriving from such
substituted bytes is not an authentication check.

That consistency check is separate from the narrow binding experiment below and
still does not establish lifecycle semantics.

## Narrow claim/evidence binding experiment

Scope: the three retained `event_absence/v1` decisions at Probity commit
`02a168c876d565d97b7ddc7ea6607b68acd6de66`. The [retained adapter](https://github.com/probityai/probity/blob/02a168c876d565d97b7ddc7ea6607b68acd6de66/packages/agent-evidence-observer/interop/adk-nested-compaction-2026-10-04/retained/actual-run/verify-consumer/verify-source/src/probity_verify/adapters/event_absence.py)
checks case ID, invocation, interval and event type against policy-selected
witnesses. A matching observed event contradicts absence even when visibility or
coverage is not evaluated. Absence is supported only with visibility and complete
coverage.

The experimental constructor no longer uses the caller's artifact digest. It
derives two different identifiers using SHA-256 over UTF-8 RFC 8785 JCS:

- Local claim key: profile identifier, case ID, claim type, event type,
  invocation ID and exact interval ID/start/end strings. It is not a global
  claim ID or proof of actor identity.
- Statement subject: the JCS bytes of a versioned claim/evidence manifest
  containing that claim object, the original native `scope.limit` (as
  `scope_limit`), the native policy digest, and the distinct
  capability and observation witness records (IDs, artifact IDs, authorities,
  paths, lengths, recorded hashes and consumer pins). Each witness must report
  `bound` with a matching consumer pin. The subject
  `probity-event-absence-claim-evidence.json` denotes this manifest, not an
  arbitrary execution artifact or the native decision file.

The exact native decision byte digest remains separate. The recipient must
independently select the expected native decision SHA-256 and manifest digest;
re-derivation rejects swapped claims, changed evidence/policy, arbitrary
subjects and altered derived fields. It does not read or hash the original
witness files, validate their identities, rerun Probity, or establish provenance.
Unsupported schemas or malformed non-witness scope still fail closed. The
original caller-selected constructor is retained as an explicitly unsafe
negative control; exact native consistency alone is not a binding check.
The new `scope_limit` field changes the experimental subject digest relative
to the previous draft, not the native bytes or local claim key.

### Unbound witnesses: no-subject diagnostic

A native event-absence decision can report an unavailable or misbound witness.
Instead of losing that native decision, the constructor returns a typed
`NoSubjectProbitySummary` with `bindingStatus: "no_subject"` and a specific
`bindingFailure`. It preserves the native verdict (including
`not_established`), reason, checks, policy digest, native decision digest
and exact `probityDecision.scopeLimit`. This is a local diagnostic, **not**
an in-toto Statement: it has no subject, statement type, predicate type or
claim/evidence manifest. No subject digest is invented.

`derivedMatchesProbityNoSubject()` requires the independent native decision
digest, checks the retained fields and derives the witness-binding failure
again. It cannot succeed for a candidate with a subject or for a decision
whose recorded witnesses actually bind. A diagnostic may also preserve a
native early contradiction when a capability witness is unavailable.
Neither native verdict nor diagnostic consistency implies authorization
or a successful subject binding. Both projection paths cannot project this
diagnostic to VSA (the safe path returns null; the intentionally unsafe
Statement-only negative control rejects it).

### Separate check-completeness requirement

For this profile, all three required check IDs (`event`, `field_visibility`,
`observation_coverage`) must occur exactly once with status `met` or
`failed`; missing, duplicate, unknown or unavailable checks fail this
completeness-only test.

| Native vector | Recorded binding | All required checks resolved | Ordinary VSA |
| --- | --- | --- | --- |
| supported | match | yes | blocked |
| contradicted | match | no (short circuit after observed event) | blocked |
| not_established | match | no (coverage unavailable) | blocked |

The contradicted and not-established vectors share a local claim key but have
different evidence/policy manifest digests. This does not establish that one
supersedes the other. No result, including a supported result with all checks
resolved, enables ordinary VSA projection. Currentness, recipient trust,
arbitrary artifact binding and carrier selection remain open.

## Carrier deferred

This experiment tests semantic loss before selecting a carrier. A later
experiment may place the derived statement in DSSE or another signed carrier,
but signature mechanics should not decide the result vocabulary or repair a
missing semantic binding.

## Non-proofs

A derived signed summary would establish attribution and integrity of the
signer's statement. It would not establish that:

- the underlying evidence is true or complete;
- an external artifact is natively bound to the Probity claim; the experimental
  subject identifies only the recorded claim/evidence manifest;
- an older positive statement has been superseded;
- the signer chose an appropriate policy;
- the verifier implementation was uncompromised;
- a `supported` result is globally authoritative; or
- a recipient should delegate its own decision to the signer.
