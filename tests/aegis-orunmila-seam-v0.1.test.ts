import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { verifyPublishedBundle } from "../examples/aegis-orunmila-seam-v0.1/verify.js";

const bundlePath = resolve(
  "examples",
  "aegis-orunmila-seam-v0.1",
  "five_cases_bundle.json",
);
const bundleText = readFileSync(bundlePath, "utf8");

function bundle(): { results: Array<Record<string, unknown>> } {
  return structuredClone(JSON.parse(bundleText));
}

test("published Aegis + Orunmila five-case bundle reproduces all verdicts", () => {
  const result = verifyPublishedBundle(bundleText);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(
    result.cases.map((item) => [item.case, item.derived_verdict]),
    [
      ["case_1_correlated_evidence", "CORRELATED_EVIDENCE"],
      ["case_2_broker_only_unobserved", "BROKER_ONLY_UNOBSERVED"],
      ["case_3_unresolved_witness_down", "UNRESOLVED_WITNESS_DOWN"],
      ["case_4_digest_mismatch", "DIGEST_MISMATCH"],
      ["case_5_negative_control_role_swap", "NEGATIVE_CONTROL_DENIED"],
    ],
  );
});

test("tampering a correlated marker digest is detected", () => {
  const value = bundle();
  const case1 = value.results[0];
  const orunmila = case1.orunmila as Record<string, unknown>;
  const excerpts = case1.excerpts as Record<string, unknown>;
  const marker = excerpts.orunmila_marker_odu as Record<string, unknown>;
  const netChange = marker.net_change as Record<string, unknown>;

  const wrong = "sha256:" + "0".repeat(64);
  orunmila.net_change_after = wrong;
  netChange.after = wrong;

  const result = verifyPublishedBundle(JSON.stringify(value));
  assert.deepEqual(result, {
    ok: false,
    reason: "case_1_correlated_evidence:verdict_mismatch",
  });
});

test("watch coverage cannot be upgraded silently", () => {
  const value = bundle();
  const case3 = value.results[2];
  const orunmila = case3.orunmila as Record<string, unknown>;
  orunmila.watch_proven = true;
  orunmila.watch_why = null;

  const result = verifyPublishedBundle(JSON.stringify(value));
  assert.deepEqual(result, {
    ok: false,
    reason: "case_3_unresolved_witness_down:verdict_mismatch",
  });
});

test("saw_nothing cannot be relabeled as saw", () => {
  const value = bundle();
  const case2 = value.results[1];
  const orunmila = case2.orunmila as Record<string, unknown>;
  const excerpts = case2.excerpts as Record<string, unknown>;
  const marker = excerpts.orunmila_marker_odu as Record<string, unknown>;
  const witness = marker.witness_status as Record<string, unknown>;
  const sentinel = witness.sentinel as Record<string, unknown>;

  orunmila.sentinel_status = "saw";
  sentinel.status = "saw";

  const result = verifyPublishedBundle(JSON.stringify(value));
  assert.deepEqual(result, {
    ok: false,
    reason: "case_2_broker_only_unobserved:verdict_mismatch",
  });
});

test("attempt binding mismatch is detected through recomputed marker digest", () => {
  const value = bundle();
  const case1 = value.results[0];
  const aegis = case1.aegis as Record<string, unknown>;
  const excerpts = case1.excerpts as Record<string, unknown>;
  const events = excerpts.aegis_telemetry_v1 as Array<Record<string, unknown>>;

  aegis.attempt_id = "prop-other";
  events[0].attempt_id = "prop-other";

  const result = verifyPublishedBundle(JSON.stringify(value));
  assert.deepEqual(result, {
    ok: false,
    reason: "case_1_correlated_evidence:verdict_mismatch",
  });
});

test("published excerpt summaries must remain internally consistent", () => {
  const value = bundle();
  const case4 = value.results[3];
  const excerpts = case4.excerpts as Record<string, unknown>;
  const marker = excerpts.orunmila_marker_odu as Record<string, unknown>;
  const witness = marker.witness_status as Record<string, unknown>;
  const sentinel = witness.sentinel as Record<string, unknown>;
  sentinel.status = "saw_nothing";

  const result = verifyPublishedBundle(JSON.stringify(value));
  assert.deepEqual(result, {
    ok: false,
    reason: "case_4_digest_mismatch:orunmila_sentinel_status_mismatch",
  });
});

test("negative control fails closed when native chain status is not verified", () => {
  for (const field of ["audit_chain_ok", "verify_ok"] as const) {
    const value = bundle();
    const case5 = value.results[4];
    if (field === "audit_chain_ok") {
      const aegis = case5.aegis as Record<string, unknown>;
      aegis.audit_chain_ok = false;
    } else {
      const orunmila = case5.orunmila as Record<string, unknown>;
      orunmila.verify_ok = false;
    }

    const result = verifyPublishedBundle(JSON.stringify(value));
    assert.deepEqual(result, {
      ok: false,
      reason: "case_5_negative_control_role_swap:verdict_mismatch",
    });
  }
});
