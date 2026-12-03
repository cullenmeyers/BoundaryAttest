# Evidence Review Predicate v0.1 (draft)

Status: experimental, envelope-independent downstream review/reliance profile.

This draft is deliberately separate from the reusable [Verification Record Profile v0.1 draft](verification-record-profile-v0.1-draft.md).

## Purpose

A verification record describes what a verifier checked.

An evidence-review predicate describes a **different actor's downstream decision** about an exact verification record for a particular case or purpose.

```text
source evidence artifact
        |
        v
portable verification record
  "verifier V checked S under P/T and recorded these states"
        |
        v
optional review / reliance claim
  "reviewer R considered verification record V for case C and decided D"
```

Do not collapse these layers.

A reviewer should not restate the entire verification context as if it owned the native verification result. It should reference the exact verification record it relied on and make only its distinct downstream claim.

## Selection rule

Use this predicate only when a new downstream actor is making a genuinely new review/reliance decision.

Do not create it:

- merely because evidence crossed a trust boundary;
- merely because a verification record exists;
- to duplicate a source system's native decision;
- to convert a verification result into a universal policy verdict.

If no new actor-owned review/reliance claim exists, stop at the verification record.

## Suggested predicate shape

Field names are experimental.

```json
{
  "predicate_type": "boundaryattest.evidence-review.v0.1-draft",

  "subject": {
    "verification_record_digest": "sha256:<exact-signed-record-or-predicate-digest>",
    "evidence_subject_digest": "sha256:<artifact-digest-from-the-verification-record>"
  },

  "review": {
    "case_ref": "case-X",
    "purpose": "release-review",
    "decision": "accepted",
    "reviewed_at": "2026-12-03T00:05:00Z"
  },

  "applicability_checked": {
    "verification_record_still_applicable": true,
    "checked_at": "2026-12-03T00:05:00Z"
  },

  "not_proven": [
    "the underlying evidence is objectively true",
    "the verification profile is correct",
    "the reviewer was authorized by organizational policy",
    "the downstream decision was correct"
  ]
}
```

## Verification-record binding

The review claim should bind the exact verification record it used.

Prefer a digest over the exact signed record bytes or a profile-defined canonical predicate representation. The profile must state which representation the digest covers.

The review predicate may also copy the verification record's subject digest as a correlation field, but the verification-record digest is the authoritative link to what the reviewer actually considered.

Do not reconstruct a verification record from selected fields and pretend it is the same object.

## Review semantics

Typical fields include:

- `case_ref` — downstream case, assessment, incident, release, or workflow identifier;
- `purpose` — why the reviewer evaluated the verification record;
- `decision` — application-defined result such as `accepted`, `rejected`, or `needs_changes`;
- `reviewed_at` — when the reviewer made that decision.

These values require a domain/application contract. BoundaryAttest core does not define their organizational meaning.

## Applicability check

A verification record can remain cryptographically authentic while becoming stale or inapplicable.

A review claim should therefore state whether the reviewer checked the verification record's applicability/revalidation conditions for this use.

`verification_record_still_applicable: true` is itself only the reviewer's signed claim. A later relying party may independently disagree.

## Cardinality

Review claims are plural and non-exclusive.

Two reviewers may inspect the same verification record and reach different decisions:

```text
verification record V
  -> reviewer R1 / release-review -> accepted
  -> reviewer R2 / incident-review -> needs_changes
```

Both claims coexist. Neither overwrites or invalidates the other merely because it was written first.

Do not use this profile for custody transfer, singular ownership, or first-writer-wins state.

## Signer trust

The signed carrier must be verified against an expected reviewer key obtained independently from the predicate and subject artifacts.

A valid signature establishes only that the expected key committed to the review claim.

It does not prove:

- human or organizational identity by itself;
- authorization to make the review decision;
- secure private-key custody;
- correctness of the review;
- current trust or non-revocation.

Those remain relying-party governance decisions.

## Relationship to native verification

The reviewer should verify the referenced verification record using its own carrier/profile rules before relying on it.

The review predicate does not make the underlying verification stronger.

In particular:

```text
verification record
  -> some required check unresolved

review claim
  -> accepted
```

does **not** transform the unresolved check into a verified fact. It only records that the reviewer chose to accept despite that state under its own policy.

That distinction is why verification and review are separate objects.

## Envelope mappings

This profile is envelope-independent.

It may be carried by:

- BoundaryAttest Interop v0.2;
- an in-toto/DSSE style statement;
- a native ecosystem's signed review/decision object; or
- another signed container that preserves the predicate bytes and expected-signer trust model.

If a native signed review object already exists, prefer it rather than adding another BoundaryAttest wrapper.

## Obsign-specific note

The earlier version of this draft embedded extensive Obsign verification details directly inside the review predicate.

Those details were useful design input, but they belong conceptually in an Obsign-specific mapping to the verification-record profile, not in the generic review/reliance claim.

If that mapping is revived, it should preserve the earlier useful distinctions, including:

- exact artifact-byte binding;
- exact verifier implementation/revision;
- effective options;
- trusted-key inputs;
- deployment-bundle source;
- stable finding codes/severity;
- out-of-band evidence checks;
- verification-report digest; and
- evidence/applicability timing.

The review claim should then reference the resulting verification record rather than duplicating those fields.

## Non-proofs

A signed evidence-review predicate does not by itself prove:

- underlying evidence truth or completeness;
- native verifier correctness;
- verification profile correctness;
- reviewer organizational authorization;
- objective correctness of the downstream decision;
- current applicability beyond what the reviewer claims it checked.

## Open questions

1. What exact representation should be hashed when referencing a verification record carried by different envelopes?
2. Should generic review profiles standardize any decision vocabulary, or leave it entirely application-defined?
3. Which applicability facts should be copied into a review claim versus only referenced from the verification record?
4. When does an ecosystem's native decision object make this profile unnecessary?

No answer to these questions changes BoundaryAttest Interop v0.2. This is a design experiment, not a protocol revision or release commitment.
