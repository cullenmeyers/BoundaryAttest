import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  VSA_PREDICATE_TYPE,
  createDerivedProbitySummary,
  projectResolvedSummaryToVsa,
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

test("Probity supported maps to derived supported and may project to PASSED VSA", () => {
  const derived = createDerivedProbitySummary(fixture("supported.json"), SUBJECT);
  const predicate = derived.predicate as Record<string, unknown>;
  assert.equal(predicate.verificationResult, "supported");

  const vsa = projectResolvedSummaryToVsa(derived);
  assert.ok(vsa);
  assert.equal(vsa.predicateType, VSA_PREDICATE_TYPE);
  assert.equal((vsa.predicate as Record<string, unknown>).verificationResult, "PASSED");
  assert.equal(stockVsaConsumerAccepts(vsa), true);
});

test("Probity contradicted maps to derived contradicted and may project to FAILED VSA", () => {
  const derived = createDerivedProbitySummary(fixture("contradicted.json"), SUBJECT);
  const predicate = derived.predicate as Record<string, unknown>;
  assert.equal(predicate.verificationResult, "contradicted");

  const vsa = projectResolvedSummaryToVsa(derived);
  assert.ok(vsa);
  assert.equal((vsa.predicate as Record<string, unknown>).verificationResult, "FAILED");
  assert.equal(stockVsaConsumerAccepts(vsa), false);
});

test("Probity not_established remains first-class and emits no plain VSA", () => {
  const derived = createDerivedProbitySummary(fixture("not-established.json"), SUBJECT);
  const predicate = derived.predicate as Record<string, unknown>;
  assert.equal(predicate.verificationResult, "not_established");
  assert.equal(projectResolvedSummaryToVsa(derived), null);
});

test("unknown VSA extension cannot safely carry not_established", () => {
  const resolved = createDerivedProbitySummary(fixture("supported.json"), SUBJECT);
  const vsa = projectResolvedSummaryToVsa(resolved);
  assert.ok(vsa);

  const predicate = vsa.predicate as Record<string, unknown>;
  predicate["https://boundaryattest.com/experimental/probity-result"] = "not_established";

  // A stock VSA consumer is allowed to ignore the unknown extension and sees PASSED.
  assert.equal(stockVsaConsumerAccepts(vsa), true);

  // The safe mapper therefore never creates a plain VSA for the actual unresolved decision.
  const unresolved = createDerivedProbitySummary(fixture("not-established.json"), SUBJECT);
  assert.equal(projectResolvedSummaryToVsa(unresolved), null);
});
