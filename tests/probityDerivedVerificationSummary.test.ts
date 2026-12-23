import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  VSA_PREDICATE_TYPE,
  createDerivedProbitySummary,
  createUnboundProbitySummaryUnsafe,
  deriveProbityBinding,
  derivedMatchesProbityBinding,
  derivedMatchesProbityNoSubject,
  allRequiredProbityChecksResolved,
  derivedMatchesNativeDecision,
  projectResolvedSummaryToVsa,
  projectResolvedSummaryToVsaUnsafe,
  stockVsaConsumerAccepts,
} from "../examples/probity-derived-verification-summary-v0.1/run.js";

const FIXTURE_DIR = resolve("examples", "probity-derived-verification-summary-v0.1", "native");
const UNSAFE_SUBJECT = {
  subjectName: "synthetic-artifact",
  subjectSha256: "1111111111111111111111111111111111111111111111111111111111111111",
  verifierId: "https://example.invalid/verifier-b",
  verifierVersion: "probity-pinned-source-02a168c",
  timeVerified: "2026-12-15T16:02:37.000Z",
  resourceUri: "https://example.invalid/artifacts/synthetic-artifact",
};

const NATIVE_PINS = {
  "supported.json": "bb5df53f455d8636d5ec137f6969dd3574581dbac91c2d53392448a5cd32af45",
  "contradicted.json": "3c0bb9ac4a5cc9a598097836844f7c4befa508883bbb6495bc1e06ed2b3745c6",
  "not-established.json": "582a943a43fdce798f482a689a1bb7211590ea2a534f4ccae4c51652eaa99871",
} as const;

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function fixture(name: keyof typeof NATIVE_PINS): string {
  const text = readFileSync(resolve(FIXTURE_DIR, name), "utf8");
  assert.equal(sha256(text), NATIVE_PINS[name]);
  return text;
}

function predicate(statement: Record<string, unknown>): Record<string, unknown> {
  return statement.predicate as Record<string, unknown>;
}

test("Probity supported remains supported but ordinary VSA projection is blocked", () => {
  const native = fixture("supported.json");
  const derived = createDerivedProbitySummary(native, UNSAFE_SUBJECT);
  assert.equal(predicate(derived).verificationResult, "supported");
  assert.equal(derivedMatchesNativeDecision(derived, native, sha256(native)), true);
  assert.equal(projectResolvedSummaryToVsa(derived), null);
});

test("Probity contradicted remains contradicted but ordinary VSA projection is blocked", () => {
  const native = fixture("contradicted.json");
  const derived = createDerivedProbitySummary(native, UNSAFE_SUBJECT);
  assert.equal(predicate(derived).verificationResult, "contradicted");
  assert.equal(derivedMatchesNativeDecision(derived, native, sha256(native)), true);
  assert.equal(projectResolvedSummaryToVsa(derived), null);
});

test("Probity not_established remains first-class and emits no ordinary VSA", () => {
  const native = fixture("not-established.json");
  const derived = createDerivedProbitySummary(native, UNSAFE_SUBJECT);
  assert.equal(predicate(derived).verificationResult, "not_established");
  assert.equal(derivedMatchesNativeDecision(derived, native, sha256(native)), true);
  assert.equal(projectResolvedSummaryToVsa(derived), null);
});

test("unknown VSA extension cannot safely carry not_established", () => {
  const resolved = createDerivedProbitySummary(fixture("supported.json"), UNSAFE_SUBJECT);
  const unsafeVsa = projectResolvedSummaryToVsaUnsafe(resolved);
  assert.ok(unsafeVsa);
  assert.equal(unsafeVsa.predicateType, VSA_PREDICATE_TYPE);

  predicate(unsafeVsa)["https://boundaryattest.com/experimental/probity-result"] =
    "not_established";

  // A stock VSA consumer may ignore the unknown extension and still sees PASSED.
  assert.equal(stockVsaConsumerAccepts(unsafeVsa), true);

  const unresolved = createDerivedProbitySummary(
    fixture("not-established.json"),
    UNSAFE_SUBJECT,
  );
  assert.equal(projectResolvedSummaryToVsa(unresolved), null);
});

test("cross-claim same-subject binding can produce a false positive PASSED", () => {
  const supported = createUnboundProbitySummaryUnsafe(fixture("supported.json"), UNSAFE_SUBJECT);
  const unresolved = createUnboundProbitySummaryUnsafe(
    fixture("not-established.json"),
    UNSAFE_SUBJECT,
  );

  const supportedNative = predicate(supported).probityDecision as Record<string, unknown>;
  const unresolvedNative = predicate(unresolved).probityDecision as Record<string, unknown>;

  assert.notEqual(supportedNative.caseId, unresolvedNative.caseId);
  assert.deepEqual(supported.subject, unresolved.subject);

  const unsafeVsa = projectResolvedSummaryToVsaUnsafe(supported);
  assert.ok(unsafeVsa);
  assert.equal(stockVsaConsumerAccepts(unsafeVsa), true);

  // Current safe rule refuses both because native claim -> VSA subject binding
  // is not established by the pinned Probity decision.
  assert.equal(projectResolvedSummaryToVsa(supported), null);
  assert.equal(projectResolvedSummaryToVsa(unresolved), null);
});

test("silence on a later not_established result does not revoke an older PASSED VSA", () => {
  const olderSupported = createUnboundProbitySummaryUnsafe(
    fixture("supported.json"),
    UNSAFE_SUBJECT,
  );
  const oldUnsafeVsa = projectResolvedSummaryToVsaUnsafe(olderSupported);
  assert.ok(oldUnsafeVsa);
  assert.equal(stockVsaConsumerAccepts(oldUnsafeVsa), true);

  const laterUnresolved = createUnboundProbitySummaryUnsafe(
    fixture("not-established.json"),
    {
      ...UNSAFE_SUBJECT,
      timeVerified: "2026-12-16T16:02:37.000Z",
    },
  );

  assert.equal(projectResolvedSummaryToVsa(laterUnresolved), null);

  // The old statement still independently says PASSED. Emitting nothing now
  // does not establish supersession, revocation, or currentness.
  assert.equal(stockVsaConsumerAccepts(oldUnsafeVsa), true);
});

test("mislabelled derived result can project PASSED unless re-derived from pinned native bytes", () => {
  const native = fixture("not-established.json");
  const derived = createDerivedProbitySummary(native, UNSAFE_SUBJECT);
  assert.equal(derivedMatchesNativeDecision(derived, native, sha256(native)), true);

  // Simulate a derived record whose top-level result label was changed while
  // the preserved reason/checks still describe unavailable observation coverage.
  predicate(derived).verificationResult = "supported";

  assert.equal(derivedMatchesNativeDecision(derived, native, sha256(native)), false);

  const unsafeVsa = projectResolvedSummaryToVsaUnsafe(derived);
  assert.ok(unsafeVsa);
  assert.equal(predicate(unsafeVsa).verificationResult, "PASSED");
  assert.equal(stockVsaConsumerAccepts(unsafeVsa), true);

  // The safe experimental mapper emits no ordinary VSA.
  assert.equal(projectResolvedSummaryToVsa(derived), null);
});

test("all three pinned decisions bind to their selected claim/evidence manifest", () => {
  for (const [name, resolved] of [
    ["supported.json", true],
    ["contradicted.json", false],
    ["not-established.json", false],
  ] as const) {
    const native = fixture(name);
    const selected = deriveProbityBinding(native);
    const derived = createDerivedProbitySummary(native, UNSAFE_SUBJECT);
    assert.notEqual(selected.subjectSha256, UNSAFE_SUBJECT.subjectSha256);
    assert.equal(derivedMatchesProbityBinding(derived, native, selected.subjectSha256, NATIVE_PINS[name]), true);
    assert.equal(predicate(derived).allRequiredChecksResolved, resolved);
    assert.equal(projectResolvedSummaryToVsa(derived), null);
  }
});

test("distinct claims and different evidence for the same local claim cannot share a manifest subject", () => {
  const supported = fixture("supported.json");
  const contradicted = fixture("contradicted.json");
  const unresolved = fixture("not-established.json");
  const a = deriveProbityBinding(supported);
  const b = deriveProbityBinding(contradicted);
  const c = deriveProbityBinding(unresolved);
  assert.notEqual(a.claimKeySha256, b.claimKeySha256);
  assert.equal(b.claimKeySha256, c.claimKeySha256);
  assert.equal(new Set([a.subjectSha256, b.subjectSha256, c.subjectSha256]).size, 3);
  assert.equal(derivedMatchesProbityBinding(createDerivedProbitySummary(supported, UNSAFE_SUBJECT),
    supported, c.subjectSha256, NATIVE_PINS["supported.json"]), false);
  assert.equal(derivedMatchesProbityBinding(createDerivedProbitySummary(contradicted, UNSAFE_SUBJECT),
    contradicted, c.subjectSha256, NATIVE_PINS["contradicted.json"]), false);
  assert.equal(derivedMatchesProbityBinding(createUnboundProbitySummaryUnsafe(supported, UNSAFE_SUBJECT),
    supported, a.subjectSha256, NATIVE_PINS["supported.json"]), false);
});

test("claim scope, evidence, policy and exact native decision substitutions are detected", () => {
  const native = fixture("supported.json");
  const selected = deriveProbityBinding(native);
  const original = createDerivedProbitySummary(native, UNSAFE_SUBJECT);
  for (const mutate of [
    (d: any) => { d.scope.invocation_id += "-other"; },
    (d: any) => { d.scope.event_type += "-other"; },
    (d: any) => { d.scope.interval.end = "2026-11-01T20:36:05Z"; },
    (d: any) => { d.scope.interval.id += "-other"; },
    (d: any) => { d.scope.interval.start = "2026-11-01T20:36:02Z"; },
    (d: any) => { d.case_id += "-other"; },
    (d: any) => { d.scope.witnesses.observation.binding.sha256 = "a".repeat(64);
      d.scope.witnesses.observation.consumer_pinned_sha256 = "a".repeat(64); },
    (d: any) => { d.scope.witnesses.capability.binding.sha256 = "b".repeat(64);
      d.scope.witnesses.capability.consumer_pinned_sha256 = "b".repeat(64); },
    (d: any) => { d.policy_sha256 = "c".repeat(64); },
  ]) {
    const changed = JSON.parse(native);
    mutate(changed);
    const changedText = JSON.stringify(changed);
    assert.notEqual(deriveProbityBinding(changedText).subjectSha256, selected.subjectSha256);
    // A newly self-consistent summary of the substitute still fails the consumer pin.
    assert.equal(derivedMatchesProbityBinding(createDerivedProbitySummary(changedText, UNSAFE_SUBJECT),
      changedText, selected.subjectSha256, sha256(changedText)), false);
  }
  // Formatting alone keeps the manifest but changes the exact native decision digest.
  const reformatted = JSON.stringify(JSON.parse(native), null, 2);
  assert.equal(deriveProbityBinding(reformatted).subjectSha256, selected.subjectSha256);
  assert.equal(derivedMatchesProbityBinding(original, reformatted, selected.subjectSha256, NATIVE_PINS["supported.json"]), false);
});

test("rejects arbitrary subject, modified manifest, completeness flag and result label", () => {
  const native = fixture("supported.json");
  const selected = deriveProbityBinding(native);
  for (const mutate of [
    (d: any) => { d.subject[0].digest.sha256 = UNSAFE_SUBJECT.subjectSha256; },
    (d: any) => { d.subject.push(d.subject[0]); },
    (d: any) => { d.predicate.claimEvidenceBinding.manifest.claim.event_type = "other"; },
    (d: any) => { d.predicate.claimEvidenceBinding.claimKeySha256 = "0".repeat(64); },
    (d: any) => { d.predicate.allRequiredChecksResolved = false; },
    (d: any) => { d.predicate.verificationResult = "contradicted"; },
  ]) {
    const derived = createDerivedProbitySummary(native, UNSAFE_SUBJECT);
    mutate(derived);
    assert.equal(derivedMatchesProbityBinding(derived, native, selected.subjectSha256, NATIVE_PINS["supported.json"]), false);
    assert.equal(projectResolvedSummaryToVsa(derived), null);
  }
});

test("unsupported or malformed non-witness scopes remain rejected", () => {
  for (const mutate of [
    (d: any) => { d.claim_type = "event_absence/v2"; },
    (d: any) => { delete d.scope.interval.start; },
    (d: any) => { delete d.scope.limit; },
  ]) {
    const changed = JSON.parse(fixture("supported.json"));
    mutate(changed);
    assert.throws(() => createDerivedProbitySummary(JSON.stringify(changed), UNSAFE_SUBJECT));
  }
});

test("required check completion is separate from native outcome and fails closed", () => {
  assert.equal(allRequiredProbityChecksResolved(fixture("supported.json")), true);
  assert.equal(allRequiredProbityChecksResolved(fixture("contradicted.json")), false);
  assert.equal(allRequiredProbityChecksResolved(fixture("not-established.json")), false);
  for (const mutate of [
    (d: any) => { d.checks = []; },
    (d: any) => { d.checks.pop(); },
    (d: any) => { d.checks[2] = d.checks[0]; },
    (d: any) => { d.checks[2].id = "unknown"; },
    (d: any) => { d.checks[2].status = "unavailable"; },
    (d: any) => { d.checks[2].status = "not_run"; },
    (d: any) => { d.claim_type = "event_absence/v2"; },
  ]) {
    const changed = JSON.parse(fixture("supported.json"));
    mutate(changed);
    assert.equal(allRequiredProbityChecksResolved(JSON.stringify(changed)), false);
  }
  // Synthetic completeness-only control, NOT a native adjudication or VSA approval.
  const complete = JSON.parse(fixture("contradicted.json"));
  complete.checks.push({ id: "field_visibility", status: "met" },
    { id: "observation_coverage", status: "met" });
  const text = JSON.stringify(complete);
  assert.equal(allRequiredProbityChecksResolved(text), true);
  assert.equal(projectResolvedSummaryToVsa(createDerivedProbitySummary(text, UNSAFE_SUBJECT)), null);
});

test("same manifest cannot authenticate a substituted native answer even when re-derived", () => {
  const native = fixture("not-established.json");
  const expected = deriveProbityBinding(native);
  const changed = JSON.parse(native);
  changed.decision = "supported";
  changed.reason = "absence_within_covered_scope";
  for (const check of changed.checks) check.status = "met";
  const substitute = JSON.stringify(changed);
  const forged = createDerivedProbitySummary(substitute, UNSAFE_SUBJECT);
  assert.equal(deriveProbityBinding(substitute).subjectSha256, expected.subjectSha256);
  assert.equal(predicate(forged).verificationResult, "supported");
  assert.equal(predicate(forged).allRequiredChecksResolved, true);
  assert.equal(derivedMatchesProbityBinding(forged, substitute, expected.subjectSha256,
    NATIVE_PINS["not-established.json"]), false);
  assert.equal(derivedMatchesNativeDecision(forged, substitute, NATIVE_PINS["not-established.json"]), false);
  // Runtime negative controls: the required argument cannot be omitted or malformed.
  const original = createDerivedProbitySummary(native, UNSAFE_SUBJECT);
  for (const invalid of [undefined, "", "A".repeat(64), "0".repeat(64)] as const) {
    assert.equal(derivedMatchesProbityBinding(original, native, expected.subjectSha256,
      invalid as string), false);
  }
  assert.equal(derivedMatchesProbityBinding(original, native, expected.subjectSha256,
    NATIVE_PINS["not-established.json"]), true);
  assert.equal(projectResolvedSummaryToVsa(forged), null);
});

test("native proof limit is carried and independently checked in both manifest and predicate", () => {
  const native = fixture("supported.json");
  const limit = JSON.parse(native).scope.limit;
  const expected = deriveProbityBinding(native);
  assert.equal(expected.manifest.scope_limit, limit);
  const changed = JSON.parse(native);
  changed.scope.limit = "A weaker limitation";
  const changedText = JSON.stringify(changed);
  const changedBinding = deriveProbityBinding(changedText);
  // A limitation change is not a change to the local claim key.
  assert.equal(changedBinding.claimKeySha256, expected.claimKeySha256);
  assert.notEqual(changedBinding.subjectSha256, expected.subjectSha256);
  for (const location of ["predicate", "manifest"] as const) {
    const summary = createDerivedProbitySummary(native, UNSAFE_SUBJECT);
    const p = predicate(summary) as any;
    assert.equal(p.probityDecision.scopeLimit, limit);
    if (location === "predicate") delete p.probityDecision.scopeLimit;
    else p.claimEvidenceBinding.manifest.scope_limit = "A weaker limitation";
    assert.equal(derivedMatchesProbityBinding(summary, native, expected.subjectSha256,
      NATIVE_PINS["supported.json"]), false);
  }
});

test("unavailable, mismatched or missing witnesses retain a typed no-subject diagnostic", () => {
  for (const mutate of [
    // Shapes emitted by the pinned native adapter for missing/mismatched artifacts.
    (d: any) => { d.scope.witnesses.observation.binding = { status: "unavailable", path: "observation.json" }; },
    (d: any) => { d.scope.witnesses.observation.binding = { status: "binding_mismatch",
      path: "observation.json", actual_sha256: "a".repeat(64) }; },
    (d: any) => { d.scope.witnesses.observation.consumer_pinned_sha256 = "a".repeat(64); },
    // Additional synthetic malformed/missing witness controls.
    (d: any) => { delete d.scope.witnesses.observation; },
    (d: any) => { delete d.scope.witnesses; },
    (d: any) => { d.scope.witnesses.capability = d.scope.witnesses.observation; },
  ]) {
    const native = JSON.parse(fixture("not-established.json"));
    mutate(native);
    native.reason = "observation_unavailable_or_unbound";
    native.checks = [];
    const text = JSON.stringify(native);
    // This synthetic input is independently selected by the test harness.
    const expectedNativeDigest = sha256(text);
    const summary = createDerivedProbitySummary(text, UNSAFE_SUBJECT);
    assert.equal(summary.bindingStatus, "no_subject");
    assert.equal(Object.hasOwn(summary, "subject"), false);
    assert.equal(Object.hasOwn(summary, "_type"), false);
    assert.equal(Object.hasOwn(summary, "predicateType"), false);
    const p = predicate(summary);
    assert.equal(p.verificationResult, "not_established");
    assert.equal(p.allRequiredChecksResolved, false);
    assert.equal(Object.hasOwn(p, "claimEvidenceBinding"), false);
    const preserved = p.probityDecision as Record<string, unknown>;
    assert.equal(preserved.reason, native.reason);
    assert.deepEqual(preserved.checks, []);
    assert.equal(preserved.scopeLimit, native.scope.limit);
    assert.equal(derivedMatchesProbityNoSubject(summary, text, expectedNativeDigest), true);
    assert.equal(derivedMatchesProbityNoSubject(summary, text, NATIVE_PINS["not-established.json"]), false);
    assert.equal(derivedMatchesProbityBinding(summary, text, "0".repeat(64), expectedNativeDigest), false);
    assert.equal(projectResolvedSummaryToVsa(summary), null);
    assert.throws(() => projectResolvedSummaryToVsaUnsafe(summary));
    assert.equal(derivedMatchesProbityNoSubject({ ...summary, subject: [] }, text, expectedNativeDigest), false);
    assert.equal(derivedMatchesProbityNoSubject({ ...summary, bindingFailure: "made_up" }, text, expectedNativeDigest), false);
    const removedLimit = structuredClone(summary);
    delete ((predicate(removedLimit).probityDecision) as Record<string, unknown>).scopeLimit;
    assert.equal(derivedMatchesProbityNoSubject(removedLimit, text, expectedNativeDigest), false);
    p.verificationResult = "supported";
    assert.equal(derivedMatchesProbityNoSubject(summary, text, expectedNativeDigest), false);
  }
});

test("a native early contradiction with unavailable capability also has no subject", () => {
  const native = JSON.parse(fixture("contradicted.json"));
  native.scope.witnesses.capability.binding = { status: "unavailable", path: "capability.json" };
  const text = JSON.stringify(native);
  const summary = createDerivedProbitySummary(text, UNSAFE_SUBJECT);
  assert.equal(summary.bindingStatus, "no_subject");
  assert.equal(predicate(summary).verificationResult, "contradicted");
  assert.equal(predicate(summary).allRequiredChecksResolved, false);
  assert.equal(derivedMatchesProbityNoSubject(summary, text, sha256(text)), true);
  assert.equal(projectResolvedSummaryToVsa(summary), null);
});

test("an unavailable capability after an empty observation retains the native open check", () => {
  const native = JSON.parse(fixture("not-established.json"));
  native.scope.witnesses.capability.binding = { status: "unavailable", path: "capability.json" };
  native.reason = "capability_unavailable_or_unbound";
  native.checks = [native.checks[0]];
  const text = JSON.stringify(native);
  const summary = createDerivedProbitySummary(text, UNSAFE_SUBJECT);
  assert.equal(summary.bindingStatus, "no_subject");
  assert.equal(predicate(summary).verificationResult, "not_established");
  assert.equal(predicate(summary).allRequiredChecksResolved, false);
  assert.deepEqual((predicate(summary).probityDecision as Record<string, unknown>).checks, native.checks);
  assert.equal(derivedMatchesProbityNoSubject(summary, text, sha256(text)), true);
  assert.equal(projectResolvedSummaryToVsa(summary), null);
});
