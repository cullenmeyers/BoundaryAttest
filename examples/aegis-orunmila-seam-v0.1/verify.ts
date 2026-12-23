#!/usr/bin/env node

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { jcsCanonicalBytes } from "../../src/jcs.js";

export type SeamVerdict =
  | "CORRELATED_EVIDENCE"
  | "BROKER_ONLY_UNOBSERVED"
  | "UNRESOLVED_WITNESS_DOWN"
  | "DIGEST_MISMATCH"
  | "NEGATIVE_CONTROL_DENIED"
  | "UNKNOWN_OR_CONFLICTING";

export type VerifyResult =
  | {
      ok: true;
      cases: Array<{
        case: string;
        derived_verdict: SeamVerdict;
        expected_marker_sha256: string | null;
        observed_marker_sha256: string | null;
        digest_match: boolean | null;
      }>;
    }
  | { ok: false; reason: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function sha256Jcs(value: unknown): string {
  return "sha256:" + createHash("sha256").update(jcsCanonicalBytes(value)).digest("hex");
}

function stringArray(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) return null;
  return value as string[];
}

function validateExcerptConsistency(result: Record<string, unknown>): string | null {
  const aegis = result.aegis;
  const orunmila = result.orunmila;
  const excerpts = result.excerpts;
  if (!isRecord(aegis) || !isRecord(orunmila) || !isRecord(excerpts)) {
    return "missing_case_sections";
  }

  const events = asArray(excerpts.aegis_telemetry_v1).filter(isRecord);
  const commits = events.filter((event) => event.event_type === "EPOCH_COMMIT");
  const denied = events.filter(
    (event) => event.event_type === "POLICY_DENIED" || event.event_type === "AUTH_DENIED",
  );

  if (aegis.commit_count !== commits.length) return "aegis_commit_count_mismatch";

  const deniedEvents = denied.map((event) => event.event_type);
  const deniedVerdicts = denied.map((event) => event.verdict);
  const expectedDeniedEvents = stringArray(aegis.denied_events);
  const expectedDeniedVerdicts = stringArray(aegis.denied_verdicts);
  if (
    !expectedDeniedEvents
    || !expectedDeniedVerdicts
    || JSON.stringify(deniedEvents) !== JSON.stringify(expectedDeniedEvents)
    || JSON.stringify(deniedVerdicts) !== JSON.stringify(expectedDeniedVerdicts)
  ) {
    return "aegis_denied_event_mismatch";
  }

  if (commits.length === 1) {
    const commit = commits[0];
    const payload = commit.payload;
    if (!isRecord(payload)) return "aegis_commit_payload_missing";
    if (commit.attempt_id !== aegis.attempt_id) return "aegis_attempt_id_mismatch";
    if (payload.cause_hint !== aegis.cause_hint) return "aegis_request_digest_mismatch";
  }

  const markerOdu = excerpts.orunmila_marker_odu;
  if (markerOdu !== null) {
    if (!isRecord(markerOdu)) return "orunmila_marker_odu_invalid";
    const witnessStatus = markerOdu.witness_status;
    const netChange = markerOdu.net_change;
    if (!isRecord(witnessStatus) || !isRecord(netChange)) return "orunmila_marker_fields_missing";
    const sentinel = witnessStatus.sentinel;
    if (!isRecord(sentinel)) return "orunmila_sentinel_status_missing";
    if (sentinel.status !== orunmila.sentinel_status) return "orunmila_sentinel_status_mismatch";
    if (netChange.after !== orunmila.net_change_after) return "orunmila_net_change_mismatch";
  } else if (orunmila.sentinel_status !== null || orunmila.net_change_after !== null) {
    return "orunmila_missing_marker_excerpt";
  }

  const sessionVerdict = excerpts.orunmila_session_verdict;
  if (isRecord(sessionVerdict) && sessionVerdict.verdict !== orunmila.session_verdict) {
    return "orunmila_session_verdict_mismatch";
  }

  return null;
}

export function deriveCase(result: Record<string, unknown>): {
  verdict: SeamVerdict;
  expectedMarkerSha256: string | null;
  observedMarkerSha256: string | null;
  digestMatch: boolean | null;
} {
  const aegis = result.aegis;
  const orunmila = result.orunmila;
  if (!isRecord(aegis) || !isRecord(orunmila)) {
    return {
      verdict: "UNKNOWN_OR_CONFLICTING",
      expectedMarkerSha256: null,
      observedMarkerSha256: null,
      digestMatch: null,
    };
  }

  const commitCount = typeof aegis.commit_count === "number" ? aegis.commit_count : -1;
  const deniedEvents = stringArray(aegis.denied_events) ?? [];
  const attemptId = typeof aegis.attempt_id === "string" ? aegis.attempt_id : null;
  const requestDigest = typeof aegis.cause_hint === "string" ? aegis.cause_hint : null;
  const markerExists = orunmila.marker_exists_on_disk === true;
  const observedMarkerSha256 =
    typeof orunmila.net_change_after === "string" ? orunmila.net_change_after : null;

  let expectedMarkerSha256: string | null = null;
  let digestMatch: boolean | null = null;
  if (attemptId && requestDigest) {
    expectedMarkerSha256 = sha256Jcs({
      attempt_id: attemptId,
      request_digest: requestDigest,
    });
    digestMatch =
      observedMarkerSha256 === null ? false : expectedMarkerSha256 === observedMarkerSha256;
  }

  if (
    commitCount === 0
    && deniedEvents.length > 0
    && aegis.audit_chain_ok === true
    && orunmila.verify_ok === true
    && !markerExists
    && orunmila.sentinel_status === null
  ) {
    return {
      verdict: "NEGATIVE_CONTROL_DENIED",
      expectedMarkerSha256,
      observedMarkerSha256,
      digestMatch,
    };
  }

  const nativeInputsVerified =
    commitCount > 0
    && aegis.audit_chain_ok === true
    && orunmila.verify_ok === true;

  if (!nativeInputsVerified) {
    return {
      verdict: "UNKNOWN_OR_CONFLICTING",
      expectedMarkerSha256,
      observedMarkerSha256,
      digestMatch,
    };
  }

  if (orunmila.sentinel_status === "down" || orunmila.watch_proven !== true) {
    return {
      verdict: "UNRESOLVED_WITNESS_DOWN",
      expectedMarkerSha256,
      observedMarkerSha256,
      digestMatch,
    };
  }

  if (orunmila.sentinel_status === "saw_nothing") {
    return {
      verdict: "BROKER_ONLY_UNOBSERVED",
      expectedMarkerSha256,
      observedMarkerSha256,
      digestMatch,
    };
  }

  if (orunmila.sentinel_status === "saw" && digestMatch === true) {
    return {
      verdict: "CORRELATED_EVIDENCE",
      expectedMarkerSha256,
      observedMarkerSha256,
      digestMatch,
    };
  }

  if (orunmila.sentinel_status === "saw" && digestMatch === false) {
    return {
      verdict: "DIGEST_MISMATCH",
      expectedMarkerSha256,
      observedMarkerSha256,
      digestMatch,
    };
  }

  return {
    verdict: "UNKNOWN_OR_CONFLICTING",
    expectedMarkerSha256,
    observedMarkerSha256,
    digestMatch,
  };
}

export function verifyPublishedBundle(bundleText: string): VerifyResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bundleText);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.results)) {
    return { ok: false, reason: "invalid_bundle" };
  }

  const outputs: Array<{
    case: string;
    derived_verdict: SeamVerdict;
    expected_marker_sha256: string | null;
    observed_marker_sha256: string | null;
    digest_match: boolean | null;
  }> = [];

  for (const item of parsed.results) {
    if (!isRecord(item) || typeof item.case !== "string") {
      return { ok: false, reason: "invalid_case" };
    }
    const consistencyError = validateExcerptConsistency(item);
    if (consistencyError) {
      return { ok: false, reason: `${item.case}:${consistencyError}` };
    }

    const derived = deriveCase(item);
    if (item.correlator_verdict !== derived.verdict) {
      return { ok: false, reason: `${item.case}:verdict_mismatch` };
    }

    const cross = item.cross_check;
    if (!isRecord(cross)) return { ok: false, reason: `${item.case}:missing_cross_check` };
    if (cross.expected_marker_sha256 !== derived.expectedMarkerSha256) {
      return { ok: false, reason: `${item.case}:expected_marker_digest_mismatch` };
    }
    if (cross.observed_marker_sha256 !== derived.observedMarkerSha256) {
      return { ok: false, reason: `${item.case}:observed_marker_digest_mismatch` };
    }
    if (cross.digest_match !== derived.digestMatch) {
      return { ok: false, reason: `${item.case}:digest_match_mismatch` };
    }

    outputs.push({
      case: item.case,
      derived_verdict: derived.verdict,
      expected_marker_sha256: derived.expectedMarkerSha256,
      observed_marker_sha256: derived.observedMarkerSha256,
      digest_match: derived.digestMatch,
    });
  }

  return { ok: true, cases: outputs };
}

function main(): void {
  const bundlePath = resolve(
    "examples",
    "aegis-orunmila-seam-v0.1",
    "five_cases_bundle.json",
  );
  const result = verifyPublishedBundle(readFileSync(bundlePath, "utf8"));
  if (!result.ok) throw new Error(`Aegis/Orunmila seam verification failed: ${result.reason}`);

  for (const item of result.cases) {
    console.log(`PASS ${item.case} -> ${item.derived_verdict}`);
  }
  console.log("PASS recomputed marker JCS/SHA-256 joins match the published cross-check fields");
  console.log("PASS sanitized Aegis telemetry and Orunmila odù/session excerpts agree with bundle summaries");
  console.log("LIMIT sanitized bundle reports native verification outcomes but does not contain every raw native-chain row needed to independently replay both native verifiers");
  console.log("LIMIT Orunmila verify_ok shows hash-chain integrity of the provided record, not proof that a live agent session produced it");
  console.log("LIMIT BoundaryAttest adds no signature or wrapper; it only correlates published native evidence");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
