# ARP external-executor ↔ BoundaryAttest synthetic interoperability probe

This fixture tests one narrow seam raised in the ARP / BoundaryAttest discussion with Christopher Ryan Evans:

```text
ARP producer
  -> creates and signs a write-ahead proposal
  -> ARP remains authoritative for that native evidence

independently operated executor
  -> receives the exact ARP proposal
  -> verifies it under ARP rules
  -> performs one concrete execution attempt
  -> makes its own attributable BoundaryAttest claim
```

It deliberately does **not** create BoundaryAttest equivalents of ARP's local `dispatch_started`, `callback_returned`, `callback_raised`, or `withheld` receipts. When ARP already signs those observations, they remain native ARP evidence.

## Pinned ARP input

`arp-record-05.json` is copied byte-for-byte from:

- repository: `sqrrl-lab/Agent-Reasoning-Provenance_ARP_Hyperion_CoRI`
- commit: `52e05903d6f1ce3dbc7fe3496b9c56bbb70180b0`
- path: `conformance/v0.1/inputs/records/05.json`

The upstream project licenses its software under Apache-2.0 and its specifications/documentation under CC BY 4.0. The record is retained here only as a pinned interoperability fixture with attribution.

BoundaryAttest does **not** reinterpret the ARP signature, deliberation semantics, PKD evaluations, or Tier 1 rules. Native ARP verification is a separate prerequisite. This probe only tests what a separately operated executor may truthfully add afterward.

## Executor-owned claim

The BoundaryAttest receipt binds:

- exact transported ARP record bytes with SHA-256;
- the ARP record ID and its native `integrity.hash` as copied references;
- RFC 8785/JCS digest of the proposal's `action`;
- executor-owned attempt ID and generation;
- executor-observed outcome;
- output digest only when an output is actually known.

The executor additionally states that it obtained an ARP Tier 1 result of `verified`. That is the executor's signed claim. This fixture does not turn BoundaryAttest into an ARP verifier.

## Negative controls

The tests require:

1. a correctly signed executor receipt to bind the exact pinned ARP bytes;
2. changed ARP bytes to fail the proposal-artifact binding;
3. a receipt for attempt A to fail when presented as evidence for attempt B;
4. `outcome: unknown` to remain valid without inventing an output claim; and
5. a valid BoundaryAttest signature to remain insufficient if the cross-protocol bindings are wrong.

## What this experiment can answer

If these checks pass, it supports a limited coexistence claim:

> ARP can remain authoritative for the agent's write-ahead deliberation evidence while a distinct external executor signs only the new execution claim that ARP could not truthfully contain beforehand.

It does **not** establish that BoundaryAttest should wrap ARP's native release journal, that either project should change its specification, or that an external checkpoint solves selective withholding of history. Those remain separate research questions.

Run with the repository test suite:

```sh
npm test
```
