# Probity-derived verification summary v0.1 experiment

This fixture tests one narrow interoperability question raised in
[probityai/probity#484](https://github.com/probityai/probity/issues/484):

> Can a separately attributable verification summary reuse the SLSA VSA field
> structure without collapsing Probity's `not_established` state into
> `PASSED` or `FAILED`?

The answer under test is:

```text
Probity native decision
  supported | contradicted | not_established
          |
          v
derived Probity verification-summary predicate
  preserves the native three-state result
          |
          +--> supported     -> ordinary VSA projection may say PASSED
          +--> contradicted  -> ordinary VSA projection may say FAILED
          '--> not_established -> NO ordinary VSA projection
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

## Why a separate derived type

SLSA VSA v1 requires `verificationResult` to be `PASSED` or `FAILED`.
Its parsing rules also require consumers to ignore unrecognized fields.

Therefore this is unsafe:

```text
verificationResult = PASSED
custom extension = not_established
```

A stock VSA consumer may ignore the custom field and accept the object.

The fixture instead gives the derived predicate its own predicate type and keeps
Probity's result directly in `verificationResult`. A normal VSA is created
only after the Probity result is fully resolved.

## Four required vectors

1. `supported` -> derived type + eligible `PASSED` VSA.
2. `contradicted` -> derived type + eligible `FAILED` VSA.
3. `not_established` -> derived type only; no VSA.
4. Demonstrate that an unknown VSA extension cannot safely override a stock
   consumer's binary `PASSED` interpretation.

Run through the repository test suite:

```sh
npm test
```
