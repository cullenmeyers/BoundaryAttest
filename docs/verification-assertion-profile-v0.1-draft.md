# Verification assertion profile v0.1 (draft)

Status: superseded experimental draft.

This document has been superseded by the narrower [Verification Record Profile v0.1 draft](verification-record-profile-v0.1-draft.md).

The earlier draft combined:

- verifier identity;
- verification profile and trust inputs;
- per-check results;
- a separately stored determination; and
- applicability/revalidation semantics.

External interoperability feedback exposed a cleaner split:

```text
portable verification record
  -> records what verifier V checked under profile P / trust inputs T
  -> carries explicit per-check states
  -> derives any summary result from those states
  -> contains no downstream policy decision

optional review / reliance claim
  -> separate actor-owned statement about what a relying party decided
  -> may reference the verification record
```

The replacement profile therefore removes an independently writable overall determination and uses five explicit per-check states:

- `resolved_satisfied`
- `resolved_failed`
- `unresolved`
- `not_run`
- `evidence_unavailable`

This file remains only to preserve links to the earlier experiment. Do not use it as the current reusable verification-record design.

BoundaryAttest Interop v0.2 is unchanged.
