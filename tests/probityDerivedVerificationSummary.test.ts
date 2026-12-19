import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  VSA_PREDICATE_TYPE,
  createDerivedProbitySummary,
  derivedMatchesNativeDecision,
  projectResolvedSummaryToVsa,
  projectResolvedSummaryToVsaUnsafe,
  stockVsaConsumerAccepts,
} from "../examples/probity-derived-verification-summary-v0.1/run.js";

const FIXTURE_DIR = resolve("examples", "probity-derived-verification-summary-v0.1", "native");
const SUBJECT = {
  subjectName: "synthetic-artifact",
  subjectSha256: "1111111111111111111111111111111111111111111111111111111111111111",
  verifierId: "https://example.invalid/verifier-b",
  verifierVersion: "probity-pinned-source-02a168c",
  timeVerified: "2026-12-15T16:02:37.000Z",
  resourceUri: "https://example.invalid/artifacts/synthetic-artifact",
};

function fixture(name: string): string {
  return readFileSync(resolve(FIXTURE_DIR, name), "utf8");
}

function predicate(statement: Record<string, unknown>): Record<string, unknown> {
  return statement.predicate as Record<string, unknown>;
}

test("Probity supported remains supported but ordinary VSA projection is blocked", () => {
  const native = fixture("supported.json");
  const derived = createDerivedProbitySummary(native, SUBJECT);
  assert.equal(predicate(derived).verificationResult, "supported");
  assert.equal(derivedMatchesNativeDecision(derived, native), true);
  assert.equal(projectResolvedSummaryToVsa(derived), null);
});

test("Probity contradicted remains contradicted but ordinary VSA projection is blocked", () => {
  const native = fixture("contradicted.json");
  const derived = createDerivedProbitySummary(native, SUBJECT);
  assert.equal(predicate(derived).verificationResult, "contradicted");
  assert.equal(derivedMatchesNativeDecision(derived, native), true);
  assert.equal(projectResolvedSummaryToVsa(derived), null);
});

test("Probity not_established remains first-class and emits no ordinary VSA", () => {
  const native = fixture("not-established.json");
  const derived = createDerivedProbitySummary(native, SUBJECT);
  assert.equal(predicate(derived).verificationResult, "not_established");
  assert.equal(derivedMatchesNativeDecision(derived, native), true);
  assert.equal(projectResolvedSummaryToVsa(derived), null);
});

test("unknown VSA extension cannot safely carry not_established", () => {
  const resolved = createDerivedProbitySummary(fixture("supported.json"), SUBJECT);
  const unsafeVsa = projectResolvedSummaryToVsaUnsafe(resolved);
  assert.ok(unsafeVsa);
  assert.equal(unsafeVsa.predicateType, VSA_PREDICATE_TYPE);

  predicate(unsafeVsa)["https://boundaryattest.com/experimental/probity-result"] =
    "not_established";

  // A stock VSA consumer may ignore the unknown extension and still sees PASSED.
  assert.equal(stockVsaConsumerAccepts(unsafeVsa), true);

  const unresolved = createDerivedProbitySummary(
    fixture("not-established.json"),
    SUBJECT,
  );
  assert.equal(projectResolvedSummaryToVsa(unresolved), null);
});

test("cross-claim same-subject binding can produce a false positive PASSED", () => {
  const supported = createDerivedProbitySummary(fixture("supported.json"), SUBJECT);
  const unresolved = createDerivedProbitySummary(
    fixture("not-established.json"),
    SUBJECT,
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
  const olderSupported = createDerivedProbitySummary(
    fixture("supported.json"),
    SUBJECT,
  );
  const oldUnsafeVsa = projectResolvedSummaryToVsaUnsafe(olderSupported);
  assert.ok(oldUnsafeVsa);
  assert.equal(stockVsaConsumerAccepts(oldUnsafeVsa), true);

  const laterUnresolved = createDerivedProbitySummary(
    fixture("not-established.json"),
    {
      ...SUBJECT,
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
  const derived = createDerivedProbitySummary(native, SUBJECT);
  assert.equal(derivedMatchesNativeDecision(derived, native), true);

  // Simulate a derived record whose top-level result label was changed while
  // the preserved reason/checks still describe unavailable observation coverage.
  predicate(derived).verificationResult = "supported";

  assert.equal(derivedMatchesNativeDecision(derived, native), false);

  const unsafeVsa = projectResolvedSummaryToVsaUnsafe(derived);
  assert.ok(unsafeVsa);
  assert.equal(predicate(unsafeVsa).verificationResult, "PASSED");
  assert.equal(stockVsaConsumerAccepts(unsafeVsa), true);

  // The safe experimental mapper emits no ordinary VSA.
  assert.equal(projectResolvedSummaryToVsa(derived), null);
});
