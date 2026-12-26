import { createHash } from "node:crypto";
import { jcsCanonicalize } from "../../src/jcs.js";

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

type SummaryOptions = {
  verifierId: string;
  verifierVersion: string;
  timeVerified: string;
  resourceUri: string;
  policyUri?: string;
};

function createProbityPredicate(nativeDecisionText: string, options: SummaryOptions): JsonRecord {
  const decision = parseProbityDecision(nativeDecisionText);
  const policySha256 = String(decision.policy_sha256);

  return {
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
      scopeLimit: isRecord(decision.scope) ? decision.scope.limit : undefined,
    },
  };
}

// Retained solely for the original caller-selected subject negative control.
export function createUnboundProbitySummaryUnsafe(
  nativeDecisionText: string,
  options: SummaryOptions & { subjectName: string; subjectSha256: string },
): JsonRecord {
  if (!isSha256(options.subjectSha256)) throw new Error("invalid_subject_digest");
  return {
    _type: IN_TOTO_STATEMENT_TYPE,
    subject: [{ name: options.subjectName, digest: { sha256: options.subjectSha256 } }],
    predicateType: DERIVED_PREDICATE_TYPE,
    predicate: createProbityPredicate(nativeDecisionText, options),
  };
}

const BINDING_PROFILE = "boundaryattest/probity-event-absence-binding-experiment/v1";
const SUBJECT_NAME = "probity-event-absence-claim-evidence.json";

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function exactKeys(value: JsonRecord, keys: string[]): boolean {
  return Object.keys(value).length === keys.length
    && keys.every((key) => Object.hasOwn(value, key));
}

type BindingFailure = "invalid_probity_witness" | "unbound_probity_witness"
  | "nonseparate_probity_witnesses";

class WitnessBindingError extends Error {
  constructor(readonly reason: BindingFailure) {
    super(reason);
  }
}

function boundWitness(value: unknown): JsonRecord {
  if (!isRecord(value)
    || !exactKeys(value, ["id", "artifact", "authority", "consumer_pinned_sha256", "binding"])
    || !nonempty(value.id) || !nonempty(value.artifact) || !nonempty(value.authority)
    || !isSha256(value.consumer_pinned_sha256) || !isRecord(value.binding)) {
    throw new WitnessBindingError("invalid_probity_witness");
  }
  const binding = value.binding;
  if (!exactKeys(binding, ["status", "path", "length", "sha256"])
    || binding.status !== "bound" || !nonempty(binding.path)
    || typeof binding.length !== "number" || !Number.isSafeInteger(binding.length)
    || binding.length < 0 || binding.sha256 !== value.consumer_pinned_sha256) {
    throw new WitnessBindingError("unbound_probity_witness");
  }
  return value;
}

// Deliberately limited to the retained event_absence/v1 decision shape.
// This derives a local claim key and a digest of a manifest of recorded pins;
// it does not re-run Probity or verify the witness files themselves.
export function deriveProbityBinding(nativeDecisionText: string) {
  const decision = parseProbityDecision(nativeDecisionText);
  const scope = decision.scope;
  if (decision.claim_type !== "event_absence/v1" || !nonempty(decision.case_id)
    || !isRecord(scope)
    || (!exactKeys(scope, ["event_type", "invocation_id", "interval", "witnesses", "limit"])
      && !exactKeys(scope, ["event_type", "invocation_id", "interval", "limit"]))
    || !nonempty(scope.event_type) || !nonempty(scope.invocation_id) || !nonempty(scope.limit)
    || !isRecord(scope.interval) || !exactKeys(scope.interval, ["id", "start", "end"])
    || !nonempty(scope.interval.id) || !nonempty(scope.interval.start) || !nonempty(scope.interval.end)) {
    throw new Error("unsupported_probity_binding_scope");
  }
  if (!isRecord(scope.witnesses) || !exactKeys(scope.witnesses, ["capability", "observation"])) {
    throw new WitnessBindingError("invalid_probity_witness");
  }
  const capability = boundWitness(scope.witnesses.capability);
  const observation = boundWitness(scope.witnesses.observation);
  if (capability.id === observation.id || capability.artifact === observation.artifact) {
    throw new WitnessBindingError("nonseparate_probity_witnesses");
  }

  const claim = {
    profile: BINDING_PROFILE,
    case_id: decision.case_id,
    claim_type: decision.claim_type,
    event_type: scope.event_type,
    invocation_id: scope.invocation_id,
    interval: scope.interval,
  };
  const manifest = {
    profile: BINDING_PROFILE,
    claim,
    scope_limit: scope.limit,
    evidence: {
      policy_sha256: decision.policy_sha256,
      witnesses: { capability, observation },
    },
  };
  return {
    claimKeySha256: sha256Bytes(jcsCanonicalize(claim)),
    manifest,
    subjectSha256: sha256Bytes(jcsCanonicalize(manifest)),
  };
}

// This is NOT equivalent to a decisive native result. event_absence/v1 can
// short-circuit on a matching event before visibility or coverage is evaluated.
export function allRequiredProbityChecksResolved(nativeDecisionText: string): boolean {
  try {
    const decision = parseProbityDecision(nativeDecisionText);
    if (decision.claim_type !== "event_absence/v1" || !Array.isArray(decision.checks)) return false;
    const remaining = new Set(["event", "field_visibility", "observation_coverage"]);
    for (const check of decision.checks) {
      if (!isRecord(check) || typeof check.id !== "string" || !remaining.delete(check.id)
        || (check.status !== "met" && check.status !== "failed")) return false;
    }
    return remaining.size === 0;
  } catch {
    return false;
  }
}

export type BoundProbitySummary = JsonRecord & {
  bindingStatus?: never;
  _type: typeof IN_TOTO_STATEMENT_TYPE;
  subject: Array<{ name: string; digest: { sha256: string } }>;
  predicateType: typeof DERIVED_PREDICATE_TYPE;
  predicate: JsonRecord;
};

// A local diagnostic summary, deliberately not an in-toto Statement.
// No subject, subject digest, or claim/evidence binding is manufactured.
export type NoSubjectProbitySummary = JsonRecord & {
  bindingStatus: "no_subject";
  _type?: never;
  subject?: never;
  predicateType?: never;
  summaryType: typeof DERIVED_PREDICATE_TYPE;
  bindingFailure: BindingFailure;
  predicate: JsonRecord;
};

export type DerivedProbitySummary = BoundProbitySummary | NoSubjectProbitySummary;

export function createDerivedProbitySummary(
  nativeDecisionText: string,
  options: SummaryOptions,
): DerivedProbitySummary {
  const predicate = createProbityPredicate(nativeDecisionText, options);
  predicate.allRequiredChecksResolved = allRequiredProbityChecksResolved(nativeDecisionText);
  try {
    const binding = deriveProbityBinding(nativeDecisionText);
    predicate.claimEvidenceBinding = binding;
    return {
      _type: IN_TOTO_STATEMENT_TYPE,
      subject: [{ name: SUBJECT_NAME, digest: { sha256: binding.subjectSha256 } }],
      predicateType: DERIVED_PREDICATE_TYPE,
      predicate,
    };
  } catch (error) {
    if (!(error instanceof WitnessBindingError)) throw error;
    return {
      bindingStatus: "no_subject",
      summaryType: DERIVED_PREDICATE_TYPE,
      bindingFailure: error.reason,
      predicate,
    };
  }
}

function exactNativePinMatches(nativeDecisionText: string, expectedNativeDecisionSha256: string): boolean {
  return isSha256(expectedNativeDecisionSha256)
    && sha256Bytes(nativeDecisionText) === expectedNativeDecisionSha256;
}

// Both expected digests must be independently chosen by the consumer, never
// copied from the candidate record or calculated from its supplied decision.
export function derivedMatchesProbityBinding(
  derived: JsonRecord,
  nativeDecisionText: string,
  expectedSubjectSha256: string,
  expectedNativeDecisionSha256: string,
): boolean {
  try {
    if (derived._type !== IN_TOTO_STATEMENT_TYPE
      || Object.hasOwn(derived, "bindingStatus")
      || !derivedMatchesNativeDecision(derived, nativeDecisionText, expectedNativeDecisionSha256)
      || !isRecord(derived.predicate)) return false;
    const binding = deriveProbityBinding(nativeDecisionText);
    return binding.subjectSha256 === expectedSubjectSha256
      && jcsCanonicalize(derived.subject) === jcsCanonicalize([
        { name: SUBJECT_NAME, digest: { sha256: binding.subjectSha256 } },
      ])
      && jcsCanonicalize(derived.predicate.claimEvidenceBinding) === jcsCanonicalize(binding)
      && derived.predicate.allRequiredChecksResolved === allRequiredProbityChecksResolved(nativeDecisionText);
  } catch {
    return false;
  }
}

// Checks a no-subject diagnostic against independently pinned native bytes,
// without upgrading it to an artifact binding or an in-toto Statement.
export function derivedMatchesProbityNoSubject(
  derived: JsonRecord,
  nativeDecisionText: string,
  expectedNativeDecisionSha256: string,
): boolean {
  try {
    if (!isNoSubjectSummary(derived)
      || !derivedMatchesNativeDecision(derived, nativeDecisionText, expectedNativeDecisionSha256)
      || !isRecord(derived.predicate)
      || derived.predicate.allRequiredChecksResolved !== allRequiredProbityChecksResolved(nativeDecisionText)) return false;
    try {
      deriveProbityBinding(nativeDecisionText);
      return false;
    } catch (error) {
      return error instanceof WitnessBindingError && error.reason === derived.bindingFailure;
    }
  } catch {
    return false;
  }
}

function isNoSubjectSummary(derived: JsonRecord): boolean {
  return derived.bindingStatus === "no_subject"
    && derived.summaryType === DERIVED_PREDICATE_TYPE
    && exactKeys(derived, ["bindingStatus", "summaryType", "bindingFailure", "predicate"])
    && isRecord(derived.predicate)
    && !Object.hasOwn(derived.predicate, "claimEvidenceBinding");
}

// Exact native decision pin plus preserved predicate consistency; this is not
// subject binding, signature verification, or independent native adjudication.
export function derivedMatchesNativeDecision(
  derived: JsonRecord,
  nativeDecisionText: string,
  expectedNativeDecisionSha256: string,
): boolean {
  if (!exactNativePinMatches(nativeDecisionText, expectedNativeDecisionSha256)) return false;
  if (
    (derived.predicateType !== DERIVED_PREDICATE_TYPE && !isNoSubjectSummary(derived))
    || !isRecord(derived.predicate)
  ) {
    return false;
  }

  let decision: JsonRecord;
  try {
    decision = parseProbityDecision(nativeDecisionText);
  } catch {
    return false;
  }

  const predicate = derived.predicate;
  if (!isRecord(predicate.probityDecision) || !isRecord(predicate.policy)) {
    return false;
  }
  const native = predicate.probityDecision;
  const nativeDigest = native.digest;
  const policyDigest = predicate.policy.digest;
  if (!isRecord(nativeDigest) || !isRecord(policyDigest)) {
    return false;
  }

  return predicate.verificationResult === decision.decision
    && nativeDigest.sha256 === sha256Bytes(nativeDecisionText)
    && native.schemaVersion === decision.schema_version
    && native.caseId === decision.case_id
    && native.claimType === decision.claim_type
    && native.reason === decision.reason
    && native.scopeLimit === (isRecord(decision.scope) ? decision.scope.limit : undefined)
    && JSON.stringify(native.checks) === JSON.stringify(decision.checks)
    && policyDigest.sha256 === decision.policy_sha256;
}

// Intentionally unsafe negative-control projector. It demonstrates why copying a
// derived binary-looking label into an ordinary VSA is insufficient. Production
// code must not treat this helper as an approved mapping.
export function projectResolvedSummaryToVsaUnsafe(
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

// Safe conclusion of this experiment: no ordinary VSA projection is emitted yet.
// A future projection needs native claim-to-subject binding, lifecycle/currentness
// semantics, all required checks resolved, and exact native consistency.
export function projectResolvedSummaryToVsa(
  derived: JsonRecord,
): JsonRecord | null {
  if (isNoSubjectSummary(derived)) return null;
  if (derived.predicateType !== DERIVED_PREDICATE_TYPE || !isRecord(derived.predicate)) {
    throw new Error("invalid_derived_summary");
  }
  return null;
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
