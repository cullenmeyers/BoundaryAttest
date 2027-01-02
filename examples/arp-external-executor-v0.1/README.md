# ARP external-executor ↔ BoundaryAttest synthetic interoperability probe

This fixture tests one narrow seam raised in the ARP / BoundaryAttest discussion with Christopher Ryan Evans:

```text
ARP producer
  -> creates and signs a write-ahead proposal
  -> ARP remains authoritative for that native evidence

independently operated executor
  -> receives the exact ARP proposal
  -> performs one concrete execution attempt
  -> makes its own attributable BoundaryAttest claim
```

It deliberately does **not** create BoundaryAttest equivalents of ARP's local `dispatch_started`, `callback_returned`, `callback_raised`, or `withheld` receipts. When ARP already signs those observations, they remain native ARP evidence.

## Pinned ARP inputs

The fixture now carries three byte-for-byte records from:

- repository: `sqrrl-lab/Agent-Reasoning-Provenance_ARP_Hyperion_CoRI`
- commit: `52e05903d6f1ce3dbc7fe3496b9c56bbb70180b0`

| Case | Upstream record | Native ARP expected result | Purpose |
| --- | --- | --- | --- |
| V01 | `records/01.json` | Tier 1 pass; Tier 2 accept | positive interoperability path |
| V05 | `records/04.json` | Tier 1 pass; Tier 2 modify | policy control: integrity does not imply acceptance |
| V06 | `records/05.json` | Tier 1 fail at step 2 | native-verification negative control |

`native/expected-native-arp.json` copies only those pinned upstream expected verdicts. BoundaryAttest does **not** execute the ARP verifier and does not upgrade those expectations into its own verdict.

Christopher Ryan Evans's review identified that the first version of this probe used V06 as its sole example while the executor claim also stated `arp_tier1: verified`. That was too strong. The revised fixture removes native ARP verification from the BoundaryAttest claim entirely and reports native ARP results separately.

## Executor-owned claim

The BoundaryAttest receipt binds:

- exact transported ARP record bytes with SHA-256;
- the ARP record ID and native `integrity.hash` as copied references;
- RFC 8785/JCS digest of the proposal's `action`;
- an explicit executor-owned attempt ID and generation;
- executor-observed outcome;
- an explicit output digest when an output is known.

The receipt does **not** assert that ARP Tier 1 passed and does not restate receiver-policy acceptance.

## Separate verdict layers

The experiment keeps these results distinct:

```text
native ARP verification
  -> evaluated only under ARP rules and ARP trust/history inputs

receiver policy
  -> accept / modify / other ARP-native decision

executor signature
  -> does this BoundaryAttest receipt authenticate under the expected executor key?

cross-protocol binding
  -> does the signed executor claim refer to these exact ARP bytes,
     action, attempt/generation and expected output?

execution evidence
  -> executor_reported | unknown
  -> never upgraded into independently observed external effect
```

A valid executor signature and valid cross-protocol binding can coexist with a native ARP failure. V06 is retained specifically to prove that point.

Likewise, V05 demonstrates that native integrity can pass while receiver policy says `modify`. BoundaryAttest binding does not authorize the unmodified action.

## Negative controls

The tests require:

1. V01 native expected pass/accept plus valid executor signature and binding;
2. V06 native signature failure while the separate executor signature and binding can still pass;
3. V05 native Tier 1 pass with receiver-policy `modify`;
4. changed ARP bytes to fail the proposal-artifact binding;
5. an observation for one explicit attempt-generation pair to fail for another;
6. `outcome: unknown` to remain unknown without invented output evidence; and
7. a valid BoundaryAttest signature not to rescue an incorrect action binding.

## What this experiment can answer

If these checks pass, they support a limited coexistence claim:

> ARP can remain authoritative for write-ahead deliberation and receiver-policy evidence while a distinct external executor signs only its own new execution claim.

They do **not** establish that BoundaryAttest should wrap ARP's native release journal, that an executor signature validates an ARP record, that receiver policy accepted an action, that an external effect actually occurred, or that either core specification should change.

Run with:

```sh
npm test
```
