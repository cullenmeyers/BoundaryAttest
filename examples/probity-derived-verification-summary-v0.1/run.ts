import { createHash } from "node:crypto";

type JsonRecord = Record<string, unknown>;

export type ProbityDecisionValue = "supported" | "contradicted" | "not_established";

export const DERIVED_PREDICATE_TYPE =
  "https://boundaryattest.com/experimental/probity-verification-summary/v0.1";
export const VSA_PREDICATE_TYPE = "https://slsa.dev/verification_summary/v1";
export const IN_TOTO_STATEMENT_TYPE = "https://in-toto.io/Statement/v1";

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function sha256Bytes(value: string): string {
  return createHash("sha256").update(Buffer.from(value, "utf8")).digest("hex");
}

export function parseProbityDecision(text: string): JsonRecord {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("invalid_probity_json");
  }
  if (!isRecord(parsed) || parsed.schema_version !== "probity-decision/v1") {
    throw new Error("invalid_probity_decision");
  }
  if (
    parsed.decision !== "supported"
    && parsed.decision !== "contradicted"
    && parsed.decision !== "not_established"
  ) {
    throw new Error("invalid_probity_result");
  }
  if (!isSha256(parsed.policy_sha256)) {
    throw new Error("invalid_probity_policy_digest");
  }
  if (!Array.isArray(parsed.checks)) {
    throw new Error("invalid_probity_checks");
  }
  return parsed;
}

export function createDerivedProbitySummary(
  nativeDecisionText: string,
  options: {
    subjectName: string;
    subjectSha256: string;
    verifierId: string;
    verifierVersion: string;
    timeVerified: string;
    resourceUri: string;
    policyUri?: string;
  },
): JsonRecord {
  if (!isSha256(options.subjectSha256)) throw new Error("invalid_subject_digest");
  const decision = parseProbityDecision(nativeDecisionText);
  const policySha256 = String(decision.policy_sha256);

  return {
    _type: IN_TOTO_STATEMENT_TYPE,
    subject: [
      {
        name: options.subjectName,
        digest: { sha256: options.subjectSha256 },
      },
    ],
    predicateType: DERIVED_PREDICATE_TYPE,
    predicate: {
      verifier: {
        id: options.verifierId,
        version: {
          "agent-evidence-verify": options.verifierVersion,
        },
      },
      timeVerified: options.timeVerified,
      resourceUri: options.resourceUri,
      policy: {
        uri: options.policyUri ?? `urn:probity:consumer-policy:${policySha256}`,
        digest: { sha256: policySha256 },
      },
      verificationResult: decision.decision,
      probityDecision: {
        digest: { sha256: sha256Bytes(nativeDecisionText) },
        schemaVersion: decision.schema_version,
        caseId: decision.case_id,
        claimType: decision.claim_type,
        reason: decision.reason,
        checks: decision.checks,
      },
    },
  };
}

export function projectResolvedSummaryToVsa(
  derived: JsonRecord,
): JsonRecord | null {
  if (derived.predicateType !== DERIVED_PREDICATE_TYPE || !isRecord(derived.predicate)) {
    throw new Error("invalid_derived_summary");
  }
  const predicate = derived.predicate;
  const nativeResult = predicate.verificationResult;
  if (nativeResult === "not_established") return null;
  if (nativeResult !== "supported" && nativeResult !== "contradicted") {
    throw new Error("invalid_derived_result");
  }

  return {
    _type: IN_TOTO_STATEMENT_TYPE,
    subject: derived.subject,
    predicateType: VSA_PREDICATE_TYPE,
    predicate: {
      verifier: predicate.verifier,
      timeVerified: predicate.timeVerified,
      resourceUri: predicate.resourceUri,
      policy: predicate.policy,
      verificationResult: nativeResult === "supported" ? "PASSED" : "FAILED",
      verifiedLevels: nativeResult === "supported"
        ? ["PROBITY_DECISION_SUPPORTED"]
        : ["FAILED"],
    },
  };
}

export function stockVsaConsumerAccepts(statement: JsonRecord): boolean {
  if (
    statement._type !== IN_TOTO_STATEMENT_TYPE
    || statement.predicateType !== VSA_PREDICATE_TYPE
    || !isRecord(statement.predicate)
  ) {
    return false;
  }
  return statement.predicate.verificationResult === "PASSED";
}
