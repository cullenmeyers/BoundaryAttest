# ARP external-executor interoperability probe v0.1 (draft)

Status: experimental interoperability fixture. This does not change BoundaryAttest Interop v0.2 or the ARP specification.

Runnable fixture: [`examples/arp-external-executor-v0.1/`](../examples/arp-external-executor-v0.1/).

## Research question

Can an ARP write-ahead commitment and a BoundaryAttest execution receipt coexist without duplicating native evidence?

The proposed boundary is:

```text
ARP producer
  -> signs and persists proposed action before release
  -> ARP remains authoritative for deliberation and native release-journal evidence

independent external executor
  -> receives the exact ARP record
  -> verifies it under ARP's own rules
  -> performs one concrete attempt
  -> signs only its own newly available execution observation
```

This follows the stronger BoundaryAttest selection rule:

> A new record is justified by a genuinely new consequential attributable claim or observation that prior immutable evidence could not already truthfully contain.

A change of network boundary alone is insufficient. A change of actor is useful evidence that a new claim may exist, but it is not the definition.

## Native ARP evidence stays native

ARP's experimental release journal already signs observations including `withheld`, `dispatch_started`, `released_without_callback`, `callback_returned`, and `callback_raised`.

BoundaryAttest should not create a second receipt for those same ARP-owned observations merely to place its own envelope around them.

The interoperability probe therefore begins only when execution is performed by a separately operated executor outside ARP's own observation domain.

## Cross-protocol binding

The executor-owned BoundaryAttest claim references the ARP evidence in two ways:

1. an exact-byte SHA-256 digest over the transported ARP record, used only as a cross-protocol artifact binding; and
2. the ARP record's own `schema`, `record_id`, `integrity.hash_alg`, and `integrity.hash`, copied without redefining their ARP meaning.

The executor also binds the proposal's `action` by SHA-256 over RFC 8785/JCS bytes.

This is intentionally redundant across two layers of identity:

```text
ARP native identity
  -> interpreted only by ARP

exact transported artifact digest
  -> interpreted only as "these are the bytes the executor says it consumed"

action digest
  -> lets a verifier correlate the execution claim to the exact proposed action
```

BoundaryAttest does not claim that SHA-256 is ARP's native record identity and does not replace ARP's SHA3-512 construction.

## Executor-owned attempt identity

The external executor adds its own:

- `attempt_id`; and
- `generation`.

That identity does not come from the ARP proposal because the execution attempt did not yet exist when the write-ahead commitment was created.

A completion observation for attempt A MUST NOT settle attempt B, even when both consume the same ARP proposal and produce identical output bytes.

## Verification layering

A relying party should perform two independent checks:

```text
ARP verifier
  -> verifies the ARP record under ARP rules and trusted ARP key/history evidence

BoundaryAttest verifier
  -> verifies the external executor signature under an independently supplied executor key
  -> checks the exact ARP artifact/action/attempt bindings
```

The BoundaryAttest receipt contains the executor's signed statement that its ARP Tier 1 check was `verified`. That statement is attributable to the executor. It is not a substitute for a relying party running ARP verification when independent verification matters.

## History-control question

Christopher Ryan Evans separately identified a stronger accountability problem: if one capable system exclusively controls its journal, artifacts, and signing infrastructure, it may be able to truncate, reconstruct, or selectively withhold history.

This probe does not pretend to solve that problem.

Potential follow-up experiments include:

- an independently operated checkpoint that preserves hashes or exact copies of selected ARP evidence;
- append-only transparency publication;
- cross-party acknowledgment of received evidence; or
- witness signatures over periodic journal heads.

Those mechanisms would create separate preservation/witness claims. They should not be conflated with the executor's action claim.

## Current test cases

The fixture requires:

1. the external executor receipt to verify against the expected key;
2. the receipt to bind the exact pinned ARP bytes;
3. the native ARP identifiers copied into the receipt to match the pinned record;
4. the proposed action digest to match;
5. a different execution attempt to reject an otherwise valid receipt;
6. an unknown outcome to remain unknown without an invented output; and
7. a valid BoundaryAttest signature not to rescue incorrect cross-protocol bindings.

## Non-proofs

A passing probe does not prove:

- the ARP record's deliberation is truthful or complete;
- ARP Tier 1 actually passed unless independently verified;
- the executor was uncompromised;
- the claimed external outcome equals the intended real-world effect;
- the histories are complete;
- an ARP journal entry was not withheld;
- either project should adopt the other's envelope; or
- either specification should be revised.

The experiment is intended to falsify a narrow coexistence design before either project standardizes it.
