# Verification record profile v0.1 (draft)

Status: experimental, documentation-only semantic profile. This does not change the BoundaryAttest Interop v0.2 envelope, schema, or verifier.

## Purpose

This profile describes a portable record of **what a verifier checked** about an exact evidence artifact, under a named verification profile and recorded trust inputs.

It is intentionally narrower than a review, approval, release, or reliance decision.

A verification record answers:

> Verifier V evaluated exact subject S under profile P and trust inputs T, at time X, and recorded these per-check states.

It does **not** answer:

> Should a downstream system accept, deploy, release, trust, pay, block, or otherwise act on that result?

Those are separate relying-party decisions.

This split was sharpened by external interoperability discussion in [guacsec/guac#3343](https://github.com/guacsec/guac/issues/3343), including a concrete predicate sketch from independent researcher Eshaan Jain. That discussion is design input, not an official GUAC schema, adoption statement, or maintainer commitment.

## Selection rule

Do not create a verification record merely because evidence crossed a trust boundary.

Use native signed verification evidence directly when it already expresses the verifier's attributable claim.

If an ecosystem already has a suitable signed attestation/response envelope, map these semantics into that native envelope rather than wrapping it.

BoundaryAttest Interop v0.2 is a fallback carrier when no suitable signed object already exists.

## Conceptual flow

```text
source system
  -> produces immutable evidence artifact S

verifier V
  -> evaluates exact S
  -> under profile P
  -> with trust inputs T
  -> records one explicit state per defined check

portable verification record
  -> preserves V's attributable verification statement
  -> carries no downstream policy decision

relying party R
  -> may later use the record as one input to its own policy/review decision
```

Multiple verifiers may independently evaluate the same subject. Their records coexist; they are not merged into one "winning" outcome.

## Suggested predicate shape

Field names are experimental and may change.

```json
{
  "predicate_type": "boundaryattest.verification-record.v0.1-draft",

  "subject": {
    "digest": "sha256:<hex>",
    "representation": "raw_bytes",
    "byte_length": 12345
  },

  "verifier": {
    "id": "example-verifier",
    "version": "1.4.2",
    "implementation_digest": "sha256:<optional-exact-binary-or-build-digest>"
  },

  "profile": {
    "id": "example-verification-profile",
    "version": "3",
    "digest": "sha256:<exact-profile-artifact-digest>"
  },

  "trust_inputs": [
    {
      "id": "release-root",
      "digest": "sha256:<exact-input-digest>",
      "reference": "registry-or-config-reference",
      "as_of": "2026-12-03T00:00:00Z"
    }
  ],

  "checks": [
    {
      "id": "signature-valid",
      "state": "resolved_satisfied",
      "evidence_refs": ["sha256:<digest>"]
    },
    {
      "id": "transparency-entry",
      "state": "unresolved",
      "evidence_refs": []
    }
  ],

  "verified_at": "2026-12-03T00:00:00Z",
  "evidence_as_of": "2026-12-03T00:00:00Z",

  "applicability": {
    "artifact_version": "optional-source-version",
    "revalidate_after": "2026-12-03T01:00:00Z",
    "revalidate_on": [
      "trust_root_change",
      "profile_superseded"
    ]
  }
}
```

## Per-check states

Every check defined by the declared profile must have an explicit state. Absence must not be treated as success.

The base state set is:

- `resolved_satisfied` — the check ran and its profile-defined success condition was satisfied.
- `resolved_failed` — the check ran and definitively failed.
- `unresolved` — the check ran far enough to establish that the result cannot currently be resolved.
- `not_run` — the check was not executed.
- `evidence_unavailable` — the check requires evidence that was unavailable to the verifier.

`not_run` and `evidence_unavailable` are intentionally different. A verifier that never attempted a check did not learn the same thing as a verifier that attempted it but lacked required evidence.

Profiles MAY add source-specific detail fields, but should not collapse these states into missing fields or ambiguous booleans.

## Derived verification result

The portable record MUST NOT contain an independently writable overall outcome that can contradict its checks.

A consumer derives any summary result from:

1. the exact declared profile artifact;
2. which checks that profile defines as required; and
3. the signed per-check states.

A profile used for deterministic derivation MUST declare at least one required check.

A minimal derivation is:

```text
required check set is empty
  -> incomplete / invalid-for-derivation

all required checks == resolved_satisfied
  -> verified

any required check == resolved_failed
  -> failed

otherwise
  -> incomplete / unresolved
```

The zero-required-check rule prevents vacuous verification: the logical statement "all required checks passed" is otherwise true when the required set is empty, even though no verification obligation existed.

The labels `verified`, `failed`, and `incomplete` are derived presentation values, not separately signed facts.

A domain profile may define a more specific deterministic derivation, but it must not permit a positive result while a required check is unresolved, not run, or missing required evidence.

## Verifier identity

`verifier.id` alone is not enough when verifier behavior can change.

Record a stable verifier version when available. Where a version string does not fully identify the implementation actually run, profiles may additionally bind an immutable source revision, build identifier, or exact binary digest.

The verification record does not prove the verifier implementation was trustworthy or uncompromised. It records what implementation the signer claims produced the checks.

## Verification profile identity

The profile is identified by `id`, `version`, and—whenever a consumer derives a verification result from profile-defined required checks—the digest of the exact profile artifact used.

A stable ID with a mutable meaning is insufficient because the same artifact can legitimately produce a different result under a later profile revision.

Likewise, `id` + `version` alone are not enough for deterministic derivation when the consumer does not already possess an immutable, independently resolved profile definition. The consumer must know the exact profile bytes that define which checks are required.

Therefore, when derivation matters:

- `profile.digest` is REQUIRED;
- the digest covers the exact immutable profile artifact or a profile-defined canonical representation;
- the consumer must retrieve or already possess bytes that match that digest before deriving a summary result; and
- a missing or mismatched profile artifact yields `incomplete / unresolved`, never `verified`.

A profile that is informational only and is never used to derive a result may omit the digest, but consumers must not infer required-check semantics from an unbound mutable profile reference.

## Trust inputs

Verification can depend on trust roots, key sets, revocation state, policy bundles, allowlists, authority records, or other external inputs.

The record should commit to the effective inputs actually used, not merely their human-readable names.

A digest commits the verifier to the input representation it used. It does not prove that input was authoritative, current, complete, or appropriate.

References may help a later verifier retrieve the material, but a reference alone is not a trust decision.

## Evidence references

A check may reference evidence used to resolve it.

Evidence references should be stable and attributable where possible, such as:

- exact artifact digests;
- native attestation digests;
- retained verification-report digests;
- transparency-log entry identifiers plus committed bytes;
- immutable registry/config references.

A reference does not upgrade evidence into objective truth. It tells a later consumer what material the verifier says supported the check.

## Time and applicability

Keep these concepts separate:

- `verified_at` — when the verifier performed the evaluation;
- `evidence_as_of` — the state/time the verification evidence describes;
- `revalidate_after` — optional profile-defined point after which fresh evaluation is expected;
- `revalidate_on` — named changes/events that invalidate continued reliance on the old verification state.

An authentic historical record can remain valid as a signed document while becoming stale or inapplicable for a current relying party.

## No policy fields

This profile deliberately excludes:

- accepted / rejected;
- approved / denied;
- release / block;
- compliant / non-compliant;
- safe / unsafe;
- pay / do-not-pay;
- custody or ownership state;
- business workflow decisions.

Those values belong in a separate actor-owned policy, review, or reliance claim if a system genuinely needs one.

A relying party may reference a verification record by digest and make its own decision without modifying the original verification record.

## Cardinality and disagreement

Verification records are plural and append-only.

For the same subject:

```text
V1 / P1 / T1 -> all required checks satisfied
V2 / P2 / T2 -> one required check unresolved
```

Both records remain attributable to their own verifier/profile/trust context.

Do not merge them into one artifact property or silently choose a winner. Verifier disagreement may itself be important downstream evidence.

## Envelope mappings

### BoundaryAttest Interop v0.2

A BoundaryAttest carrier may place these semantics inside signed extension fields of a normal Interop v0.2 claim.

BoundaryAttest core remains responsible only for:

- strict envelope compatibility;
- RFC 8785/JCS claim canonicalization;
- Ed25519 signature verification;
- independently supplied expected-key fingerprint agreement; and
- signed claim integrity.

The verification-record semantics remain profile-owned.

### Native signed envelopes

If a system already has a signed attestation/response object capable of carrying these semantics, prefer that object.

The useful interoperability target is the semantic profile, not universal use of the BoundaryAttest envelope.

### in-toto / DSSE style carriers

These semantics can also be represented as a predicate over an exact subject digest inside an in-toto-style Statement and signed by DSSE or another suitable carrier.

A future interoperability test should compare mappings rather than assume one carrier must win.

## Non-proofs

A valid signed verification record does not by itself prove:

- the underlying subject is truthful, complete, or safe;
- the verifier implementation was uncompromised;
- the trust inputs were authoritative or appropriate;
- the verification profile is correct;
- the signer is organizationally authorized;
- the record remains applicable now;
- a downstream party should take any particular action.

Those remain domain and relying-party responsibilities.

## Relationship to review / reliance claims

A later actor may make a separate claim such as:

> I reviewed verification record V for case C and accepted it for purpose P.

That is a new actor-owned review/reliance assertion and should reference the verification record rather than rewriting it.

See [Evidence Review Predicate v0.1 draft](evidence-review-predicate-v0.1-draft.md).

## Open questions

1. Which trust-input reference forms are sufficiently interoperable across ecosystems?
2. Should profiles require exact binary digests for verifiers when a stable semantic version exists?
3. Which applicability fields are generic versus domain-specific?
4. What interoperable profile-artifact format should declare required versus optional checks without turning the verification record itself into a policy engine?
5. Can the same semantic record map cleanly into BoundaryAttest, in-toto/DSSE, GUAC-style attestation graphs, and native signed response formats without lossy translation?

No answer to these questions changes BoundaryAttest Interop v0.2. This is a design experiment, not a protocol revision or release commitment.
