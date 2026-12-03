# External interop patterns

## Why this page exists

BoundaryAttest is experimental and is not a standard. This page indexes external implementations, integration examples, and repository examples that have exercised its portable signed-claim model. It is a starting point for maintainers evaluating what has actually been tried, where strict interoperability ends, and which checks remain the integrating system's responsibility.

## Pattern 1: source/provenance claim receipt

[ckg-agentforce](https://github.com/Yarmoluk/ckg-agentforce) is an external implementation whose `verify_source(concept, receipt=True)` option emits a BoundaryAttest-style signed receipt for a source/provenance claim. The repository includes a [mapping note](ckg-agentforce-boundaryattest-mapping-v0.1-draft.md) and [runnable fixtures](../examples/ckg-agentforce-verify-source-v0.1/).

This validates source verification as a useful receipt seam, but the external envelope is not strictly compatible with Interop Profile v0.1. ckg-agentforce includes a top-level `public_key` convenience field and fingerprints raw Ed25519 key bytes. The strict BoundaryAttest envelope keeps only `claim`, `signature`, and `public_key_id`, and derives the key ID from SPKI DER bytes. Translation therefore requires explicit normalization and re-signing; the strict verifier is not relaxed.

## Pattern 2: export/import artifact handoff receipt

[agentenv](https://github.com/css521/agentenv) has an external integration example at `examples/boundaryattest-export/` (commit [`7110a264332509b8601c7090a9a80409f38ff9d3`](https://github.com/css521/agentenv/commit/7110a264332509b8601c7090a9a80409f38ff9d3)). It uses BoundaryAttest's Python interop example as a pinned compatibility checkout and gates import on:

- strict receipt verification against an expected public key;
- `server_attested`, action, status, and export-kind policy checks;
- SHA-256 recomputation over the exact received bundle bytes; and
- importing the same private staged bytes that were hashed.

The division of responsibility matters: BoundaryAttest proves expected-key possession and signed-claim integrity. The agentenv adapter owns claim policy, artifact binding, staging, and import gating. This is an external integration example, not a partnership, endorsement, or production-deployment claim.

## Pattern 3: Causly server-attested workflow receipts

[Causly Server PR #10](https://github.com/KNIHAL/causly-server/pull/10) is a real upstream-merged, optional BoundaryAttest Interop v0.2 `server_attested` integration. It is off by default and covers selected Causly workflow operations rather than every tool. The Causly runtime/operator controls the Ed25519 signing key, and the integration uses RFC 8785/JCS with the strict v0.2 envelope. Receipt failures do not change the underlying tool outcome.

The integration remains experimental. It does not establish runtime integrity, independent truth, production-grade key custody, universal Causly support, partnership, endorsement, or production deployment.

## Pattern 4: PriorSeal context-commitment composition

[PriorSeal Issue #2](https://github.com/imokokok/PriorSeal/issues/2) produced an independently implemented paired fixture at commit [`3c70ea54975de3fc71c122b9ea9bf512f65f7f58`](https://github.com/imokokok/PriorSeal/tree/3c70ea54975de3fc71c122b9ea9bf512f65f7f58/examples/boundaryattest-paired-v0.2). The fixture binds a BoundaryAttest Interop v0.2 decision-record claim to a separate PriorSeal exact-call authorization and execution receipt without making either system authoritative for the other's semantics.

The composition verifies each side independently under its own expected trust root, then checks a namespaced commitment over `SHA-256(RFC8785-JCS(claim))`. The namespace `boundaryattest.jcs-claim.v0.2` is explicitly provisional and fixture-specific, not a normative BoundaryAttest namespace.

The fixture also keeps composition policy outside BoundaryAttest core:

- `claim.timestamp` is used for export-age and clock-skew policy;
- `decision_record.resolution.timestamp` is checked separately for underlying decision freshness;
- exact signed-export replay is keyed by `(public_key_id, event_id)` rather than treating `event_id` as a BoundaryAttest-wide replay invariant;
- optional one-time `decision_id` consumption is modeled as a separate domain policy; and
- `subject.action_ref` plus action type provide the narrow cross-system correlation contract.

Its negative vectors fail closed for exact-export replay, wrong committed digest, stale export, stale underlying decision, optional decision replay, claim tampering, and a wrong independently supplied BoundaryAttest key. This is a synthetic interoperability fixture, not a production integration, partnership, endorsement, shared standard, or cross-domain truth claim.

## Pattern 5: Python-native arbitrary digest signing

The [Python interop example](../examples/python-interop-v0.1/) signs arbitrary host-provided artifact or action digests plus structured metadata. It emits the strict Interop Profile v0.1 envelope—`claim`, `signature`, and `public_key_id`—and requires Python's `cryptography` package. Its checked-in keys are demo-only, and its documented cross-language canonicalization limits are part of the example's compatibility boundary.

## Pattern 6: benchmark/eval result artifact receipt

The [benchmark/eval design note](benchmark-result-receipt-example.md) and [public-artifact example](../examples/benchmark-result-public-v0.1/) show a receipt binding a benchmark or eval artifact hash and signed metadata. That binding does not establish that the benchmark is correct, fair, representative, or complete.

Where reproducibility requires both views, a producer can record a hash of the exact raw artifact bytes and a separate hash of a documented public canonical artifact. The producer must define which bytes and canonicalization each digest covers; this does not change BoundaryAttest's signed-claim canonicalization.

## Pattern 7: x402 authorization-linked receipt

The [draft x402 authorization-linked receipt profile](x402-authorization-linked-receipt-v0.1-draft.md) and [synthetic fixtures](../examples/x402-authorization-linked-receipt-v0.1/) show how an optional signed `authorization_ref` can bind a BoundaryAttest action/result receipt to a separate authorization artifact by digest. Authorization identity, cap, purpose, expiry, validity, and payment settlement remain external checks; the pattern does not change the Interop v0.1 schema or verifier.

## Pattern 8: exported gate decision and asynchronous run result

The [exported gate decision and run result design note](exported-gate-and-run-result-profile-v0.1-draft.md) narrows receipts to two trust-boundary seams: exported gate decisions and asynchronous result handoffs. Its signed claims carry an explicit draft profile version and self-describing digest bindings; an exported gate decision binds both the request and exact response body. It distinguishes portable public-key receipts from shared-secret webhook delivery signatures and explicitly excludes same-boundary gate calls, RBAC restatements, and generic high-volume tool-call receipts. It is a design note only and does not change the Interop v0.1 schema.

## Pattern 9: Pragma bundle export receipt

The [Pragma bundle export receipt draft](pragma-bundle-export-receipt-v0.1-draft.md) and [synthetic fixture](../examples/pragma-bundle-export-receipt-v0.1/) show an external signed claim over Pragma-computed bundle, project, root, and export metadata values. Pragma remains responsible for validating the `.pragma` bundle's internal structure and content; BoundaryAttest verifies only the surrounding claim, and a relying verifier compares its fields with values from Pragma's normal verification path. This docs/examples-only pattern is not an integration, endorsement, or statement of Pragma support.

## Pattern 10: SLICC transcript-export handoff

The [SLICC transcript-export handoff fixture](../examples/slicc-transcript-export-v0.2/) is a BoundaryAttest-authored synthetic Interop Profile v0.2 experiment over the exact bytes of a documented SLICC transcript ZIP shape. It was created after the SLICC maintainer agreed the synthetic experiment sounded useful for review in [`ai-ecoverse/slicc#3603`](https://github.com/ai-ecoverse/slicc/issues/3603). It makes no SLICC code changes and is not adoption, endorsement, partnership, production support, or a claim that an actual SLICC runtime produced the fixture.

The signed extension binds the ZIP's raw-byte SHA-256 and length to its export ID, synthetic session reference, documented format/schema version, pinned upstream source, and explicit synthetic approval context. SLICC's native approval and transfer semantics remain authoritative. Because the pinned transcript format does not expose a durable portable approval receipt/reference at this boundary, the fixture records that reference as unavailable rather than inventing one.

## Pattern 11: Judikt audit checkpoint handoff

The [Judikt checkpoint handoff fixture](../examples/judikt-checkpoint-handoff-v0.2/) is a BoundaryAttest-authored synthetic Interop Profile v0.2 experiment over the exact bytes of Judikt's exported checkpoint JSON shape. It was created after the Judikt maintainer identified the checkpoint—not individual audit events—as the useful receipt seam and invited an example in [`gaurav-gs7/Judikt#2`](https://github.com/gaurav-gs7/Judikt/issues/2#issuecomment-6396544950).

The fixture reproduces the pinned Judikt HMAC checkpoint signing and file-export semantics with a public fixture-only secret, while the separate external verifier deliberately receives no Judikt HMAC secret. A BoundaryAttest export-adapter claim binds the exact checkpoint-file digest plus `chain_id`, `seq`, and `head_hash` to an independently expected Ed25519 signer. Judikt remains authoritative for the audit chain and native checkpoint semantics; the fixture does not independently validate the underlying audit history, completeness, runtime integrity, or pre-export state.

The maintainer's preferred long-term direction is native asymmetric signing of exported Judikt checkpoints with operator-controlled key custody. If that becomes available, an extra BoundaryAttest wrapper may be redundant for simple signature portability; this fixture demonstrates composition with the current shared-secret boundary rather than a requirement that Judikt adopt BoundaryAttest.


## Pattern 12: AgentLock native authorization receipt and audit-export handoff

[AgentLock Issue #3](https://github.com/webpro255/agentlock/issues/3#issuecomment-6456860762) produced a maintainer-validated boundary that is useful precisely because AgentLock already has native asymmetric evidence. AgentLock's Ed25519 authorization receipt is the complete portable claim for the authorization decision; an outer BoundaryAttest receipt would add another signer without adding a distinct claim. The correct composition at that boundary is therefore to verify the native AgentLock receipt directly and leave it authoritative.

AgentLock deliberately keeps post-authorization audit evidence separate. Gate-owned execution through `execute()` is recorded as first-hand observation with `reported_by="gate"`, while externally performed execution reported through `confirm_execution` is labeled `reported_by="caller"`. Neither audit path is currently signed, and the distinction is intentional: a gate-observed callable return is not proof that the intended real-world effect occurred, and a caller report must not be upgraded into a gate attestation.

If an operator exports selected AgentLock audit evidence across a trust boundary, a BoundaryAttest-style commitment can fit at that separate handoff: freeze the exact exported bytes, have the expected exporter sign only that artifact commitment, and let the recipient verify the exporter independently. That claim establishes signer commitment to the exact exported bundle and post-signing integrity only. It does not prove execution, real-world outcome, audit completeness, correctness of the authorization decision, or that caller-reported evidence is gate-observed.

This pattern establishes a general non-wrapping rule: when a source system already provides appropriate native asymmetric evidence for the portable claim, BoundaryAttest should defer to it. BoundaryAttest belongs only at a distinct unsigned handoff boundary if that boundary carries a separate claim.


## Pattern 13: TargetDash account-brief evidence handoff

[TargetDash Issue #36](https://github.com/chzchzchzchz/AI-CRM/issues/36#issuecomment-6461318675) produced a maintainer-validated handoff boundary that progressed to an upstream-adopted implementation. The maintainer invited a BoundaryAttest integration for cross-boundary CRM intelligence evidence, and the resulting [PR #92](https://github.com/chzchzchzchz/AI-CRM/pull/92) was incorporated into upstream `main` as commit [`63fc14eecc945239c95c5962f5bd2e337b7e3bcf`](https://github.com/chzchzchzchz/AI-CRM/commit/63fc14eecc945239c95c5962f5bd2e337b7e3bcf). The maintainer then closed the issue with the explicit note that the BoundaryAttest integration provides signed receipts for CRM intelligence evidence handoffs.

The integration leaves normal `intel.accountBrief` behavior unchanged and adds an explicit external-by-design `intel.accountBriefHandoff` path. TargetDash first computes and validates its native account brief. Only when a caller deliberately requests a handoff does the adapter freeze the final JSON artifact and create an Interop Profile v0.2 `server_attested` receipt over a narrow export claim.

The signed extension binds the full SHA-256 and byte length of the exact UTF-8 artifact being handed off. TargetDash's native `signalHash` remains TargetDash-owned metadata and is not repurposed as the artifact digest. The claim may also correlate native brief metadata such as account ID, brief version, generation time, rendered-Markdown digest, dropped-claim count, and degraded state, but BoundaryAttest does not become authoritative for those semantics.

The relying party must obtain the expected Ed25519 public key independently. A passing verification establishes only expected-key possession, signed-claim integrity, and binding to the exact exported artifact bytes. It does not prove that CRM source data is complete or correct, that model judgement is correct, that connectors are truthful, that the runtime is uncompromised, or that downstream actions should be taken.

This pattern validates a product-shaped BoundaryAttest seam: a source system already has its own grounding, validation, and native identifiers, but the final evidence artifact becomes independently verifiable when it deliberately leaves that system. The adapter preserves the source system's semantics and adds only the missing portable exporter commitment.

## Pattern 14: Grantex external executor owns the action/effect claim

[Grantex Issue #2109](https://github.com/mishrasanjeev/grantex/issues/2109) tested whether a separately operated executor should sign its own receipt after verifying Grantex-issued authority. The maintainer's answer was explicit: the authority issuer and executor should each sign their own claim.

Grantex remains authoritative for the grant, delegation chain, decisions, and revocation history. A Grantex tenant can send tool-call evidence back into the evidence package, but that record is tenant-asserted; the package signature establishes that Grantex received the statement, not that an independently operated executor made it. A non-tenant executor may also be able to verify a grant without having the tenant credentials needed to write the record back directly.

That leaves a distinct executor-owned assertion: which grant it checked, how and when it checked revocation, what canonical input/output it observed, and whether the outcome was succeeded, failed, or unknown. The maintainer specifically recommended grant id + digest rather than carrying the token, revocation method + check time, SHA-256 over RFC 8785 JCS for structured input/output digests, and an `unknown` outcome for timeouts.

The draft [Grantex external-executor receipt profile](grantex-external-executor-receipt-profile-v0.1-draft.md) records this as a profile-level composition, and the [runnable synthetic fixture](../examples/grantex-external-executor-v0.1/) exercises the valid path plus grant/input/output binding failures, forbidden token carriage, and timeout-style `outcome: unknown`. BoundaryAttest does not wrap or replace Grantex authority evidence; it supplies a fallback signed object only for the executor's separate claim.

## Pattern 15: Trust Tasks — semantic gap before artifact gap

[Trust Tasks Issue #1403](https://github.com/trustoverip/dtgwg-trust-tasks-tf/issues/1403) tested whether a retained signed response should be wrapped in a new attestation when it crosses to another relying party. The maintainers pushed back on the artifact-first framing.

Their rule is stricter: crossing a trust boundary does not by itself require another signed object. First ask whether the existing signed response and governing profile already let the relying party establish the assertion's scope, evidence, verification rules, unresolved checks, and applicability. If the missing information can be expressed in the existing response semantics, a second envelope is unnecessary.

They also tested the independent-review case. Their preferred model is for evaluator B to make B's own signed task response with the original evidence as its subject, rather than introducing another generic envelope. Multiple evaluators can assess the same immutable source independently.

The discussion identified a separate unresolved problem: **document lifetime and claim applicability are not the same thing**. A signed response may remain authentic and worth retaining even after the verification state it carries should no longer be relied upon without re-evaluation. The narrower [verification record profile](verification-record-profile-v0.1-draft.md) therefore separates document authenticity, per-check verification state, evidence as-of state, trust inputs, and applicability/revalidation conditions. Any later review/reliance decision belongs in a separate actor-owned claim.

This is negative evidence against positioning BoundaryAttest as a universal signed envelope, and positive evidence for profile-level assertion semantics that can ride either in BoundaryAttest's Interop envelope or in a native ecosystem's signed response format.

## Pattern 16: PCP OS — identical bytes do not identify an execution attempt

[PCP OS interoperability note in issue #236](https://github.com/KirtusJ/pcp-os/issues/236#issuecomment-7267741843) contributed two concrete negative cases to the BoundaryAttest executor fixture.

The first shows that an old completion observation MUST NOT settle a later attempt merely because both attempts produced identical bytes. A fresh observation of those same bytes may settle the later attempt. Likewise, one single-attempt observation must not settle two concurrent attempts.

The second documents a worker-ID collision where two distinct full IDs shared their first 200 characters. The writes were serialized and the hash chain remained valid, but clipping the identity before binding caused one worker's completion to settle another worker's task. The repair binds full session/worker identity before display clipping; a resumed same-identity worker still needs a generation discriminator or stronger upstream evidence.

BoundaryAttest therefore treats content binding and execution binding as separate properties. The Grantex external-executor fixture now carries an exact `attempt_id` + `generation`, rejects cross-attempt settlement, permits idempotent re-delivery for the same attempt, and models a later acknowledgment as a separate linked claim rather than rewriting an earlier `outcome: unknown`.

## Pattern 17: Aegis native-envelope reciprocal verification

[Aegis Tenant Vault](https://github.com/Christianlamas062/aegis-tenant-vault) and BoundaryAttest now maintain a reciprocal reference over the same synthetic Aegis-native handoff vector without introducing runtime coupling or translating the native envelopes.

The [Aegis joint reference architecture](https://github.com/Christianlamas062/aegis-tenant-vault/blob/main/docs/interop-boundaryattest.md) and [offline Python runner](https://github.com/Christianlamas062/aegis-tenant-vault/blob/main/scripts/interop_reference_flow.py), refined in commit [`bbf51d2`](https://github.com/Christianlamas062/aegis-tenant-vault/commit/bbf51d2e05b72777facd51f68f6fffbd26815799), independently verify the same wire contract that BoundaryAttest checks in the [Aegis TypeScript fixture](../examples/aegis-native-interop-v0.1/). Aegis runs its own Python verifier; BoundaryAttest runs its own TypeScript harness; neither calls the other at runtime.

The useful composition is therefore native-object interoperability rather than a universal receipt wrapper. Both sides check RFC 8785/JCS canonicalization, SHA-256 digest chaining, independent Ed25519 role keys, exact attempt/trace bindings, and selected Aegis adapter invariants. Aegis remains authoritative for host policy and envelope semantics.

The joint reference also separates three categories that should not be collapsed:

- **cryptographically verified facts:** properties directly recomputed from the signed bytes and independently supplied role keys;
- **signed actor claims:** what the expected host or downstream key attested, without treating the signature as proof of objective runtime truth; and
- **unresolved / out of scope:** business-logic correctness, organizational key ownership, compromised runtimes, and other facts outside the portable evidence boundary.

This is a reciprocal interoperability reference, not a runtime dependency, production deployment, endorsement of objective claim truth, or requirement that Aegis emit BoundaryAttest receipts. It is positive evidence for BoundaryAttest's broader direction: verify native signed evidence directly when possible, and keep source-owned semantics outside the core.

## Pattern 18: GUAC-style first-class verification records

[GUAC Issue #3343](https://github.com/guacsec/guac/issues/3343) tested whether independent verification results should be modeled as first-class evidence rather than collapsed into properties of the artifact being verified.

Independent researcher Eshaan Jain proposed one Attestation node per verification record, with the artifact digest as subject and a predicate carrying verifier identity/version, verification-profile id/version, trust inputs, explicit per-check states, verification/evidence timing, and applicability/revalidation metadata. The proposal deliberately keeps downstream policy out of the verification record.

A key refinement is that the overall verification result should be **derived from the per-check states**, not stored as a separately writable field. That prevents a record from claiming a positive overall result while a required check remains unresolved. The proposed base states distinguish:

- resolved/satisfied;
- resolved/failed;
- unresolved;
- verification not run; and
- required evidence unavailable.

The same artifact may therefore have multiple independently attributable verification records under different verifiers, profiles, or trust inputs without requiring one merged "truth" in the graph.

BoundaryAttest's [verification record profile draft](verification-record-profile-v0.1-draft.md) adopts this separation as an experimental interoperability target. This is design feedback from an independent researcher in the GUAC repository, **not** an official GUAC schema, maintainer endorsement, adoption commitment, or statement that GUAC currently implements this predicate.

## What these patterns have in common

- A distinct actor has a distinct claim that must remain attributable; crossing a system or trust boundary alone is insufficient.
- When native asymmetric evidence already covers that actor and claim, verify it directly rather than wrapping it with a second BoundaryAttest signature.
- When an existing signed envelope can carry the needed semantics, prefer a profile or mapping over a parallel BoundaryAttest container.
- When no suitable native signed object exists, BoundaryAttest's Interop envelope can carry the missing actor-owned assertion.
- The expected public key comes from trusted verifier configuration, not from an untrusted receipt alone.
- Artifact consumers recompute digests over the exact bytes they will use.
- Native hashes and identifiers keep their source-system meaning; BoundaryAttest should not repurpose them as artifact digests when a separate exact-byte binding is needed.
- Domain semantics and accept/reject policy stay with the adapter or relying party.
- Strict envelope and key-ID rules remain stable even when an external producer uses a nearby experimental shape.

Additional [TrustMCP](../examples/trustmcp-post-scan-receipt/), [FAF](../examples/faf-mcp-handoff-v0.1/), and [Airflow](../examples/airflow-report-receipt/) examples explore related handoff and post-action receipt seams; they are experimental examples, not adoption claims.

The [synthetic SCRIBE report example](../examples/openclaw-scribe-report-v0.1/) narrows the SOC use case to the external handoff of an exact report artifact. Internal SOC logs remain authoritative inside the trust domain, lineage is represented only by reference hashes, and RESPONDER is explicitly optional. This is a docs/examples-only pattern, not an OpenClaw, Wazuh, or OpenCTI integration or endorsement.

## What BoundaryAttest does not prove

A passing signature check proves only that the corresponding expected key signed the unchanged claim. It does not prove truth, authorization, safety, compliance, signer trustworthiness, key custody, runtime integrity, artifact correctness, freshness, completeness, or downstream state. Relying parties must separately define signer trust, semantic policy, replay/freshness rules, artifact retrieval and digest checks, and the action taken after verification.

## Where to start

1. Read [Interop Profile v0.1](interop-profile-v0.1.md) and its [verification limits](interop-verification-limits-v0.1.md).
2. Run the [Interop v0.1 vectors](../examples/interop-v0.1/) to understand the strict envelope and failure cases.
3. Use the [Python interop example](../examples/python-interop-v0.1/) for a minimal cross-language signer/verifier or the [adapter guide](interop-adapter-guide-v0.1.md) for a dependency-free implementation path.
4. Choose the closest pattern above, then document the adapter-owned semantic and artifact checks explicitly.
