# Completion gates: which commit passed CI?

A native completion decision and a check result for a particular commit are
different claims. This read-only example implements that distinction without
creating a BoundaryAttest receipt, changing the native gate, or adding a
provider dependency.

## Source and limits

Carlos Casalicchio described his closing gate in [this AI Lounge discussion](https://ai.lounge.ai/p/22-of-my-ai-agents-done-tickets-had-never-been-merged-dec-22-2026#c-2f039ec2-bcc3-4666-b1fc-6cab84e64f21).
He supplied four anonymized activity-log objects and explained the recovery
rule. They are transcribed in `reported-records.json`, not preserved native
log bytes, authenticated records, or live Git/CI results. His reported
recovery sequence was:

- Required check on merge commit A failed; the gate refused the transition.
- Later main head B contained A, four commits ahead; the same check passed.
- The ticket closed 100 minutes after the refusal. The acceptance record
  contains mergedSha A and checksState passing, but does not identify B.

The gate can legitimately accept a recovered main branch. It is not claiming
that CI necessarily passed on the original merge commit. A reader of the
anonymized objects can report the native decision, not independently establish
the original ticket/PR/commit bindings, exact checks, or deployment. The
no-required-checks interpretation of checksState null was described by Carlos;
he did not supply a separate such log record.

## Reproduce

From the repository root:

```sh
npm ci
npm run build
node dist/examples/completion-gate-checked-commit-v0.1/run.js
node --test dist/tests/completion-gate-checked-commit-v0.1.test.js
```

The example also creates a disposable local Git repository, with an actual
merge A and a descendant B four commits later; it runs Git ancestry checks
and removes the repository. The ticket/PR observations, required-check set,
gate record and check results are **synthetic**, not from the original case.
The negative controls include a passing unrelated commit C.

| Input | Native gate decision | Independently bound merge | CI on A | CI on later B |
|---|---|---|---|---|
| Reported accepted object | Reported accepted | Not established | Not established | Not established |
| Reported missing PR | Refused: PR not linked | Not established | Not established | Not established |
| Reported recovery refusal | Refused: checks not green | Not established | Not established | Not established |
| Reported recovery acceptance | Reported accepted | Not established | Not established | Not established |
| Synthetic recovery with supplied binding, check policy, results and ancestry | Reported accepted | Verified from supplied evidence | Failed | Passed |
| Synthetic exact-merge success | Reported accepted | Verified from supplied evidence | Passed | Not established |
| Synthetic no required checks | Reported accepted | Verified from supplied evidence | Not required | Not required |

The synthetic recovery does **not** prove exactly which SHA the gate checked
at close: the record contains no checked SHA. A passing descendant is an
independent candidate, not evidence of the gate's historical selection.

## Reader contract

`evaluateGate(record, evidence?)` is a fixture-specific, typed evidence join,
not a production parser, signature verifier, or GitHub API client.
It accepts caller-supplied normalized observations; it cannot authenticate
their provenance. An actual verifier must retrieve or otherwise authenticate
the native records against independently chosen context. In the fixture:

- The expected repository, ticket, PR, base ref and full merge SHA must bind
  to the observed ticket link and merge. The accepted record must contain
  matching structured ticket, PR and merge identity; no guessed linkage
  from a reason string or a branch name. SHA placeholders remain unresolved.
- CI is scoped to repository, full commit SHA, applicable required-check
  set, and each check's source/name. Missing policy, missing check data,
  pending checks and ambiguous duplicate results cannot produce PASSED.
  An uncontested required failure is sufficient for FAILED. An explicitly
  empty independently supplied policy produces NOT_REQUIRED, not PASSED.
- A later main candidate must be different from A and accompanied by
  an observation of exact, ordered, positive ancestry. Current/historical
  policy selection and check-run selection are external to this example.
- No result proves deployment, a historical gate selection, or absence of
  execution. Refusal records report a refusal, not an assertion that the
  requested action never happened.

A useful native change is to persist the actual checked SHA separately from
mergedSha (and the corresponding check identities/results and applicable
policy if needed to reconstruct the decision). A recorded checked SHA would
be evidence of what the gate reports it checked; independently establishing
CI still requires appropriately bound native check observations. No new
signed object is warranted by this example.
