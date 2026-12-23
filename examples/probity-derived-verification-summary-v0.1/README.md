# Probity-derived verification summary v0.1 experiment

This fixture tests one narrow interoperability question raised in
[probityai/probity#484](https://github.com/probityai/probity/issues/484):

> Can a separately attributable verification summary reuse the SLSA VSA field
> structure without collapsing Probity's `not_established` state into
> `PASSED` or `FAILED`?

The first version of the experiment tried:

```text
supported       -> PASSED
contradicted    -> FAILED
not_established -> no ordinary VSA
```

Independent review showed that this direct rule is necessary but not sufficient.
The safe conclusion of the current experiment is now:

```text
Probity native decision
  supported | contradicted | not_established
          |
          v
derived Probity verification-summary predicate
  preserves the native result

ordinary VSA projection
  -> blocked for all three states in this experiment
```

This is an experimental semantic mapping only. It does not change
BoundaryAttest Interop v0.2, Probity, SLSA VSA, or in-toto, and it does not yet
choose a signature carrier.

## Pinned native vectors

The three files under `native/` are copied from real Probity verifier outputs
at upstream commit:

`02a168c876d565d97b7ddc7ea6607b68acd6de66`

They use Probity's `probity-decision/v1` envelope and preserve the native
`supported`, `contradicted`, and `not_established` vocabulary.

Sources:

- `supported.json`: ADK nested-compaction `event_absence/v1` verifier output.
- `contradicted.json`: ADK user-response control where the event is observed.
- `not-established.json`: ADK user-response control where observation coverage is unavailable.

## Why ordinary VSA projection is blocked

SLSA VSA v1 requires `verificationResult` to be `PASSED` or `FAILED`, and
stock consumers may ignore unknown extension fields.

Independent review found three additional upgrade paths:

1. **Claim-to-subject binding gap.** The native Probity decision names its
   case/claim/scope but does not itself bind the result to the caller-supplied
   VSA artifact digest. A supported decision for one claim can therefore be
   attached to the same VSA subject used by a different unresolved claim.
2. **Stale-positive gap.** Emitting no VSA for a later `not_established`
   result does not supersede or revoke an older `PASSED` VSA for the same
   subject.
3. **Derived-label consistency gap.** A projector that trusts only the derived
   `verificationResult` can emit `PASSED` after that label is changed even
   when the preserved reason/checks still describe an unresolved native result.

A future ordinary VSA projection therefore needs, at minimum:

```text
native claim -> subject binding
+ all required checks resolved (independent of native result)
+ lifecycle/currentness or supersession semantics
+ re-derivation/consistency from the exact pinned native decision bytes
```

## Claim/evidence binding increment

The [binding note](../../docs/probity-verification-summary-v0.1-draft.md#narrow-claimevidence-binding-experiment)
defines the narrow, versioned `event_absence/v1` manifest. The derived subject
is the SHA-256 of canonical manifest bytes, not an arbitrary caller-supplied
artifact. The consumer must independently select both the expected manifest
SHA-256 and the exact native decision SHA-256. They are required arguments to
`derivedMatchesProbityBinding(summary, nativeText, expectedSubjectSha256, expectedNativeDecisionSha256)`.
The manifest alone does not authenticate a native verdict. The original native
`scope.limit` is retained in both the manifest and the predicate. This compares
recorded pins, not the underlying witness files.

The two user-response decisions have the same local claim key but different
manifest subjects. All three fixtures have bound witness records. Only
supported has all three required checks resolved: contradicted returns early
after an observed event, and not_established reports unavailable coverage.
Neither binding nor completeness authorizes projection; currentness is deferred.

Additional controls reject scope changes, policy/evidence substitution,
consumer-pin disagreement, unsupported scope, modified
subject or manifest, and missing/duplicate/unknown/unavailable checks.
The original caller-selected subject path remains only as
`createUnboundProbitySummaryUnsafe()`.

## Review corrections

Following [Probity's implementation review](https://github.com/probityai/probity/issues/484#issuecomment-8011332481),
the tests also pin all three original native byte digests and reproduce a
substituted answer with the same manifest: a forged supported answer fails
the separately selected native decision pin.

Missing or mismatched witness bindings yield a typed `no_subject` local
diagnostic, retaining the native result, reason, checks and proof limit;
no in-toto subject or binding is generated. `derivedMatchesProbityNoSubject()`
requires the separately pinned native decision digest and re-derives the
failure. The added unavailable/mismatch controls are synthetic, based on
the pinned adapter's output shapes; they are not new upstream vectors.
Unsupported non-witness scope still fails closed. Existing experimental
manifest digests must be regenerated because the native limit is now included.

## Negative-control projector

`projectResolvedSummaryToVsaUnsafe()` remains in the fixture only to reproduce
the unsafe paths mechanically. It is not an approved mapping.

`projectResolvedSummaryToVsa()` is the safe conclusion of this experiment and
currently returns no ordinary VSA.

## Regression vectors

The test suite now covers:

1. supported remains a native supported result, with ordinary VSA blocked;
2. contradicted remains a native contradicted result, with ordinary VSA blocked;
3. not_established remains first-class, with ordinary VSA blocked;
4. unknown extension + PASSED remains unsafe for stock consumers;
5. cross-claim/same-subject binding can create a false-positive PASSED;
6. an older PASSED remains visible after a later unresolved result; and
7. a mislabelled derived result can project PASSED unless checked against the
   exact pinned native decision.

Run through the repository test suite:

```sh
npm test
```
