# ARP external-executor interoperability probe v0.1 (draft)

Status: experimental interoperability fixture. This does not change BoundaryAttest Interop v0.2 or the ARP specification.

Runnable fixture: [`examples/arp-external-executor-v0.1/`](../examples/arp-external-executor-v0.1/).

External review: Christopher Ryan Evans's 16 December 2026 ARP × BoundaryAttest review reproduced the original probe and identified a useful fixture correction: the original copied record was ARP V06, an intentional Tier 1 signature-negative case. The revision here incorporates that finding.

## Research question

Can an ARP write-ahead commitment and a BoundaryAttest execution receipt coexist without duplicating native evidence or conflating independent verification layers?

The proposed boundary is:

```text
ARP producer
  -> signs proposed action before release
  -> ARP remains authoritative for native deliberation and journal evidence

receiver
  -> verifies ARP under ARP-native rules
  -> applies receiver policy

independent external executor
  -> consumes exact proposal bytes
  -> performs one concrete attempt
  -> signs only its own newly available execution observation
```

## Native ARP evidence stays native

BoundaryAttest does not reproduce ARP Tier 1 verification, receiver-policy evaluation, or ARP release-journal observations.

The executor receipt therefore contains no `arp_tier1` success field. A separately authenticated executor statement must not be confused with independent verification of the record it references.

## Pinned controls

At ARP revision `52e05903d6f1ce3dbc7fe3496b9c56bbb70180b0`:

```text
V01 -> Tier 1 pass; receiver policy accept
V05 -> Tier 1 pass; receiver policy modify
V06 -> Tier 1 fail at signature step 2
```

The fixture carries those native records and a small copy of the upstream expected verdicts. Those expected verdicts are test metadata, not BoundaryAttest-generated ARP verification results.

## Identity layers

Keep four identities separate:

1. ARP native record identity, interpreted by ARP;
2. exact transported artifact bytes consumed by the executor;
3. canonical proposed-action identity;
4. executor-owned attempt ID plus generation.

A receipt for one attempt-generation pair must not settle another, even if proposal and output bytes are identical.

## Verdict layers

A relying party should report at least:

```text
native_arp_verification
receiver_policy
executor_signature
cross_protocol_binding
execution_evidence
```

These are not aliases for one another.

Examples:

```text
V01:
native ARP = pass
receiver policy = accept
executor signature = pass
cross-protocol binding = pass
execution evidence = executor_reported

V06:
native ARP = fail at signature step 2
receiver policy = not evaluated
executor signature = pass
cross-protocol binding = pass
execution evidence = executor_reported
```

The V06 combination is intentionally valid as a test result: it demonstrates that a signed executor assertion may authentically refer to an ARP artifact that independently fails ARP verification.

V05 provides the policy control:

```text
native ARP = pass
receiver policy = modify
executor signature = pass
cross-protocol binding = pass
```

A positive binding result does not convert `modify` into `accept`.

## Exact expectations

Tests use explicit expected attempt IDs, generations and output objects. Shared synthetic defaults are intentionally avoided so the comparison always states which execution evidence is expected.

## History completeness

ARP's reservation mechanism and BoundaryAttest attempt binding address different questions. Neither establishes globally authorized exactly-once execution.

Likewise, a valid authenticated journal prefix does not establish a complete history. Independent checkpointing/witnessing remains a separate experiment.

## Non-proofs

A passing BoundaryAttest layer does not prove:

- native ARP verification passed;
- receiver policy accepted the action;
- the executor was uncompromised;
- the claimed external effect actually occurred;
- no other attempt occurred;
- ARP history is complete;
- an omitted journal suffix never existed; or
- either project should change its core specification.

The experiment is intended to falsify a narrow coexistence design before standardization.
