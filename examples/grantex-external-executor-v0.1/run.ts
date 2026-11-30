#!/usr/bin/env node

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { jcsCanonicalBytes } from "../../src/jcs.js";
import {
  interopV02PublicKeyId,
  signInteropV02Claim,
  verifyInteropV02Receipt,
} from "../interop-v0.2/verify-receipt.js";

type JsonRecord = Record<string, unknown>;
export type GrantexFixtureResult = { ok: true } | { ok: false; reason: string };

export const PROFILE_ID = "boundaryattest.grantex-executor.v0.1";
export const ACK_PROFILE_ID = "boundaryattest.grantex-executor-ack.v0.1";
export const ACTION_TYPE = "grantex.external_executor_action";
export const ACK_ACTION_TYPE = "grantex.external_executor_acknowledgment";

const FIXTURE_DIR = resolve("examples", "grantex-external-executor-v0.1");
const TEST_PRIVATE_KEY = resolve("examples", "interop-v0.2", "test-vectors", "test-only-private-key.pem");
const TEST_PUBLIC_KEY = resolve("examples", "interop-v0.2", "test-vectors", "public-key.pem");

const CHECK_RESULTS = ["verified", "failed", "unknown"] as const;
const REVOCATION_METHODS = ["online", "feed", "offline"] as const;
const OUTCOMES = ["succeeded", "failed", "unknown"] as const;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(value: JsonRecord, field: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, field);
}

function sha256Jcs(value: unknown): string {
  return `sha256:${createHash("sha256").update(jcsCanonicalBytes(value)).digest("hex")}`;
}

function isDigest(value: unknown): value is string {
  return typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isEnumValue<T extends readonly string[]>(value: unknown, values: T): value is T[number] {
  return typeof value === "string" && (values as readonly string[]).includes(value);
}

export function syntheticGrant(): JsonRecord {
  return {
    grant_id: "grant-synthetic-001",
    issuer: "did:web:authority.example",
    subject: "did:web:agent.example",
    audience: "https://executor.example",
    permissions: ["invoice.create"],
    caps: { max_amount_usd: 2500 },
    issued_at: "2026-11-27T20:00:00.000Z",
    expires_at: "2026-11-27T22:00:00.000Z",
    fixture_notice: "Synthetic Grantex-style authority artifact; not a real token or grant.",
  };
}

export function syntheticInput(): JsonRecord {
  return {
    invoice_id: "inv-synthetic-001",
    customer_id: "cust-synthetic-001",
    amount_usd: 1250,
  };
}

export function syntheticOutput(): JsonRecord {
  return {
    provider_request_id: "req-synthetic-001",
    invoice_status: "created",
  };
}

export function syntheticExecution(
  attemptId = "attempt-synthetic-A",
  generation = "generation-1",
): JsonRecord {
  return {
    attempt_id: attemptId,
    generation,
  };
}

export function syntheticAcknowledgment(): JsonRecord {
  return {
    provider_request_id: "req-synthetic-001",
    acknowledgment: "accepted",
  };
}

export function executorReceiptDigest(receipt: JsonRecord): string {
  return sha256Jcs(receipt);
}

export function createExecutorClaim(options: {
  grant?: JsonRecord;
  input?: JsonRecord;
  output?: JsonRecord;
  execution?: JsonRecord;
  outcome?: "succeeded" | "failed" | "unknown";
  revocationResult?: "verified" | "failed" | "unknown";
  revocationMethod?: "online" | "feed" | "offline";
  revocationCheckedAt?: string;
} = {}): JsonRecord {
  const grant = options.grant ?? syntheticGrant();
  const input = options.input ?? syntheticInput();
  const output = options.output ?? syntheticOutput();
  const execution = options.execution ?? syntheticExecution();
  const outcome = options.outcome ?? "succeeded";

  const assertion: JsonRecord = {
    profile: PROFILE_ID,
    grant: {
      id: grant.grant_id,
      digest: sha256Jcs(grant),
    },
    execution: {
      attempt_id: execution.attempt_id,
      generation: execution.generation,
    },
    authority_checks: {
      grant_signature: "verified",
      audience: "verified",
      permission: "verified",
      caps: "verified",
      revocation: {
        method: options.revocationMethod ?? "online",
        checked_at: options.revocationCheckedAt ?? "2026-11-27T20:15:00.000Z",
        result: options.revocationResult ?? "verified",
      },
    },
    input: {
      digest: sha256Jcs(input),
      representation: "rfc8785_jcs",
    },
    outcome,
  };

  if (outcome !== "unknown") {
    assertion.output = {
      digest: sha256Jcs(output),
      representation: "rfc8785_jcs",
    };
  }

  const attempt = String(execution.attempt_id);
  const generation = String(execution.generation);

  return {
    receipt_version: "0.2",
    receipt_role: "server_attested",
    event_id: `grantex-executor:${generation}:${attempt}:${outcome}`,
    timestamp: "2026-11-27T20:15:01.000Z",
    action_type: ACTION_TYPE,
    status: "recorded",
    executor_assertion: assertion,
  };
}

export function createExecutorReceipt(
  claim: JsonRecord,
  privateKeyPem: string,
  publicKeyPem: string,
): JsonRecord {
  return {
    claim,
    signature: signInteropV02Claim(claim, privateKeyPem),
    public_key_id: interopV02PublicKeyId(publicKeyPem),
  };
}

export function createAcknowledgmentClaim(options: {
  priorReceipt: JsonRecord;
  execution?: JsonRecord;
  acknowledgment?: JsonRecord;
  observedAt?: string;
}): JsonRecord {
  const execution = options.execution ?? syntheticExecution();
  const acknowledgment = options.acknowledgment ?? syntheticAcknowledgment();
  const priorClaim = isRecord(options.priorReceipt.claim) ? options.priorReceipt.claim : {};
  const priorEventId = priorClaim.event_id;

  return {
    receipt_version: "0.2",
    receipt_role: "server_attested",
    event_id: `grantex-executor-ack:${String(execution.generation)}:${String(execution.attempt_id)}`,
    timestamp: options.observedAt ?? "2026-11-27T20:17:00.000Z",
    action_type: ACK_ACTION_TYPE,
    status: "recorded",
    executor_acknowledgment: {
      profile: ACK_PROFILE_ID,
      execution: {
        attempt_id: execution.attempt_id,
        generation: execution.generation,
      },
      prior_receipt: {
        event_id: priorEventId,
        digest: executorReceiptDigest(options.priorReceipt),
      },
      acknowledgment: {
        digest: sha256Jcs(acknowledgment),
        representation: "rfc8785_jcs",
        observed_at: options.observedAt ?? "2026-11-27T20:17:00.000Z",
      },
    },
  };
}

function validateAuthorityChecks(value: unknown): string | null {
  if (!isRecord(value)) return "invalid_authority_checks";

  for (const field of ["grant_signature", "audience", "permission", "caps"]) {
    if (!isEnumValue(value[field], CHECK_RESULTS)) return "invalid_authority_checks";
  }

  const revocation = value.revocation;
  if (!isRecord(revocation)) return "invalid_revocation_check";
  if (!isEnumValue(revocation.method, REVOCATION_METHODS)) return "invalid_revocation_check";
  if (!isTimestamp(revocation.checked_at)) return "invalid_revocation_check";
  if (!isEnumValue(revocation.result, CHECK_RESULTS)) return "invalid_revocation_check";

  return null;
}

function validateExecutionBinding(value: unknown, expected: JsonRecord): string | null {
  if (!isRecord(value)) return "invalid_execution_binding";
  if (Object.keys(value).some((key) => key !== "attempt_id" && key !== "generation")) {
    return "invalid_execution_binding";
  }
  if (!isNonEmptyString(value.attempt_id) || !isNonEmptyString(value.generation)) {
    return "invalid_execution_binding";
  }
  if (!isNonEmptyString(expected.attempt_id) || !isNonEmptyString(expected.generation)) {
    return "invalid_expected_execution";
  }
  if (value.attempt_id !== expected.attempt_id || value.generation !== expected.generation) {
    return "execution_binding_mismatch";
  }
  return null;
}

export function validateGrantexExecutorReceipt(
  receiptText: string,
  independentlySuppliedPublicKeyPem: string,
  expected: {
    grant: JsonRecord;
    input: JsonRecord;
    output?: JsonRecord;
    execution?: JsonRecord;
  },
): GrantexFixtureResult {
  const signature = verifyInteropV02Receipt(receiptText, independentlySuppliedPublicKeyPem);
  if (!signature.ok) return signature;

  let parsed: unknown;
  try {
    parsed = JSON.parse(receiptText);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }

  if (!isRecord(parsed) || !isRecord(parsed.claim)) return { ok: false, reason: "invalid_executor_claim" };
  const claim = parsed.claim;

  if (claim.receipt_role !== "server_attested"
    || claim.action_type !== ACTION_TYPE
    || claim.status !== "recorded") {
    return { ok: false, reason: "invalid_executor_claim" };
  }

  const assertion = claim.executor_assertion;
  if (!isRecord(assertion) || assertion.profile !== PROFILE_ID) {
    return { ok: false, reason: "invalid_executor_claim" };
  }

  const executionError = validateExecutionBinding(assertion.execution, expected.execution ?? syntheticExecution());
  if (executionError) return { ok: false, reason: executionError };

  const grant = assertion.grant;
  if (!isRecord(grant)) return { ok: false, reason: "invalid_grant_reference" };
  if (hasOwn(grant, "token") || hasOwn(grant, "access_token") || hasOwn(grant, "grant_token")) {
    return { ok: false, reason: "grant_reference_must_not_include_token" };
  }
  if (Object.keys(grant).some((key) => key !== "id" && key !== "digest")) {
    return { ok: false, reason: "invalid_grant_reference" };
  }
  if (grant.id !== expected.grant.grant_id || !isDigest(grant.digest)) {
    return { ok: false, reason: "invalid_grant_reference" };
  }
  if (grant.digest !== sha256Jcs(expected.grant)) {
    return { ok: false, reason: "grant_digest_mismatch" };
  }

  const authorityError = validateAuthorityChecks(assertion.authority_checks);
  if (authorityError) return { ok: false, reason: authorityError };

  const input = assertion.input;
  if (!isRecord(input) || input.representation !== "rfc8785_jcs" || !isDigest(input.digest)) {
    return { ok: false, reason: "invalid_input_binding" };
  }
  if (input.digest !== sha256Jcs(expected.input)) {
    return { ok: false, reason: "input_digest_mismatch" };
  }

  if (!isEnumValue(assertion.outcome, OUTCOMES)) {
    return { ok: false, reason: "invalid_outcome" };
  }

  if (assertion.outcome === "succeeded") {
    if (!isRecord(assertion.output) || assertion.output.representation !== "rfc8785_jcs" || !isDigest(assertion.output.digest)) {
      return { ok: false, reason: "invalid_output_binding" };
    }
    if (!expected.output || assertion.output.digest !== sha256Jcs(expected.output)) {
      return { ok: false, reason: "output_digest_mismatch" };
    }
  }

  if (assertion.outcome === "unknown" && hasOwn(assertion, "output")) {
    return { ok: false, reason: "unknown_outcome_must_not_claim_output" };
  }

  return { ok: true };
}

export function validateExecutorAcknowledgmentReceipt(
  receiptText: string,
  independentlySuppliedPublicKeyPem: string,
  expected: {
    priorReceipt: JsonRecord;
    execution: JsonRecord;
    acknowledgment: JsonRecord;
  },
): GrantexFixtureResult {
  const signature = verifyInteropV02Receipt(receiptText, independentlySuppliedPublicKeyPem);
  if (!signature.ok) return signature;

  const priorSignature = verifyInteropV02Receipt(
    JSON.stringify(expected.priorReceipt),
    independentlySuppliedPublicKeyPem,
  );
  if (!priorSignature.ok) return { ok: false, reason: "invalid_prior_receipt_signature" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(receiptText);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }

  if (!isRecord(parsed) || !isRecord(parsed.claim)) {
    return { ok: false, reason: "invalid_acknowledgment_claim" };
  }
  const claim = parsed.claim;
  if (claim.receipt_role !== "server_attested"
    || claim.action_type !== ACK_ACTION_TYPE
    || claim.status !== "recorded") {
    return { ok: false, reason: "invalid_acknowledgment_claim" };
  }

  const acknowledgmentClaim = claim.executor_acknowledgment;
  if (!isRecord(acknowledgmentClaim) || acknowledgmentClaim.profile !== ACK_PROFILE_ID) {
    return { ok: false, reason: "invalid_acknowledgment_claim" };
  }

  const executionError = validateExecutionBinding(acknowledgmentClaim.execution, expected.execution);
  if (executionError) return { ok: false, reason: executionError };

  const priorClaim = expected.priorReceipt.claim;
  if (!isRecord(priorClaim) || !isRecord(priorClaim.executor_assertion)) {
    return { ok: false, reason: "invalid_prior_receipt" };
  }
  if (priorClaim.executor_assertion.outcome !== "unknown") {
    return { ok: false, reason: "prior_receipt_must_be_unknown" };
  }

  const priorExecutionError = validateExecutionBinding(priorClaim.executor_assertion.execution, expected.execution);
  if (priorExecutionError) return { ok: false, reason: "prior_execution_binding_mismatch" };

  const priorReference = acknowledgmentClaim.prior_receipt;
  if (!isRecord(priorReference)
    || priorReference.event_id !== priorClaim.event_id
    || priorReference.digest !== executorReceiptDigest(expected.priorReceipt)) {
    return { ok: false, reason: "prior_receipt_binding_mismatch" };
  }

  const observed = acknowledgmentClaim.acknowledgment;
  if (!isRecord(observed)
    || observed.representation !== "rfc8785_jcs"
    || !isDigest(observed.digest)
    || !isTimestamp(observed.observed_at)) {
    return { ok: false, reason: "invalid_acknowledgment_binding" };
  }
  if (observed.digest !== sha256Jcs(expected.acknowledgment)) {
    return { ok: false, reason: "acknowledgment_digest_mismatch" };
  }

  if (!isTimestamp(priorClaim.timestamp)
    || Date.parse(observed.observed_at) < Date.parse(priorClaim.timestamp)) {
    return { ok: false, reason: "acknowledgment_precedes_prior_receipt" };
  }

  return { ok: true };
}

function expect(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function main(): void {
  const privateKey = readFileSync(TEST_PRIVATE_KEY, "utf8");
  const publicKey = readFileSync(TEST_PUBLIC_KEY, "utf8");
  const grant = syntheticGrant();
  const input = syntheticInput();
  const output = syntheticOutput();
  const attemptA = syntheticExecution("attempt-A", "generation-1");
  const attemptB = syntheticExecution("attempt-B", "generation-1");

  const claimA = createExecutorClaim({ grant, input, output, execution: attemptA });
  const receiptA = createExecutorReceipt(claimA, privateKey, publicKey);
  const receiptAText = JSON.stringify(receiptA);

  const validA = validateGrantexExecutorReceipt(receiptAText, publicKey, {
    grant,
    input,
    output,
    execution: attemptA,
  });
  expect(validA.ok, `valid synthetic executor receipt failed: ${validA.ok ? "" : validA.reason}`);
  console.log("PASS executor-owned v0.2 receipt verifies with independently supplied expected key");
  console.log("PASS completion is bound to a specific full attempt id + run generation");
  console.log("PASS grant is referenced by id + RFC 8785/JCS SHA-256 digest without carrying a token");
  console.log("PASS revocation method/time/result and RFC 8785/JCS input/output bindings validate");

  const oldObservationForB = validateGrantexExecutorReceipt(receiptAText, publicKey, {
    grant,
    input,
    output,
    execution: attemptB,
  });
  expect(
    !oldObservationForB.ok && oldObservationForB.reason === "execution_binding_mismatch",
    "attempt A observation incorrectly settled attempt B",
  );
  console.log("PASS identical output bytes from attempt A cannot settle attempt B");

  const claimB = createExecutorClaim({ grant, input, output, execution: attemptB });
  const receiptB = createExecutorReceipt(claimB, privateKey, publicKey);
  const freshB = validateGrantexExecutorReceipt(JSON.stringify(receiptB), publicKey, {
    grant,
    input,
    output,
    execution: attemptB,
  });
  expect(freshB.ok, `fresh attempt B observation failed: ${freshB.ok ? "" : freshB.reason}`);
  console.log("PASS a fresh observation for attempt B may carry identical output bytes");

  const redeliveryA = validateGrantexExecutorReceipt(receiptAText, publicKey, {
    grant,
    input,
    output,
    execution: attemptA,
  });
  expect(redeliveryA.ok, "idempotent redelivery of the same settled attempt failed");
  console.log("PASS re-delivery of the same signed observation remains idempotently valid, not evidence of another execution");

  const changedGrant = clone(grant);
  changedGrant.caps = { max_amount_usd: 100 };
  const wrongGrant = validateGrantexExecutorReceipt(receiptAText, publicKey, {
    grant: changedGrant,
    input,
    output,
    execution: attemptA,
  });
  expect(!wrongGrant.ok && wrongGrant.reason === "grant_digest_mismatch", "changed grant did not fail the digest binding");
  console.log("PASS changed grant artifact is rejected even though the BoundaryAttest signature is still valid");

  const changedInput = clone(input);
  changedInput.amount_usd = 1251;
  const wrongInput = validateGrantexExecutorReceipt(receiptAText, publicKey, {
    grant,
    input: changedInput,
    output,
    execution: attemptA,
  });
  expect(!wrongInput.ok && wrongInput.reason === "input_digest_mismatch", "changed input did not fail the digest binding");
  console.log("PASS changed canonical input is rejected");

  const changedOutput = clone(output);
  changedOutput.invoice_status = "rejected";
  const wrongOutput = validateGrantexExecutorReceipt(receiptAText, publicKey, {
    grant,
    input,
    output: changedOutput,
    execution: attemptA,
  });
  expect(!wrongOutput.ok && wrongOutput.reason === "output_digest_mismatch", "changed output did not fail the digest binding");
  console.log("PASS changed canonical output is rejected");

  const tokenClaim = clone(claimA);
  const tokenAssertion = tokenClaim.executor_assertion as JsonRecord;
  const tokenGrant = tokenAssertion.grant as JsonRecord;
  tokenGrant.token = "synthetic-secret-that-must-not-travel";
  const tokenReceipt = createExecutorReceipt(tokenClaim, privateKey, publicKey);
  const tokenResult = validateGrantexExecutorReceipt(JSON.stringify(tokenReceipt), publicKey, {
    grant,
    input,
    output,
    execution: attemptA,
  });
  expect(!tokenResult.ok && tokenResult.reason === "grant_reference_must_not_include_token", "embedded token was not rejected");
  console.log("PASS correctly signed receipt is still rejected if it carries a grant token");

  const timeoutClaim = createExecutorClaim({
    grant,
    input,
    execution: attemptA,
    outcome: "unknown",
    revocationResult: "verified",
  });
  const timeoutReceipt = createExecutorReceipt(timeoutClaim, privateKey, publicKey);
  const timeoutResult = validateGrantexExecutorReceipt(JSON.stringify(timeoutReceipt), publicKey, {
    grant,
    input,
    execution: attemptA,
  });
  expect(timeoutResult.ok, `unknown timeout outcome should be valid: ${timeoutResult.ok ? "" : timeoutResult.reason}`);
  console.log("PASS timeout-style outcome=unknown is valid without inventing an output/result claim");

  const acknowledgment = syntheticAcknowledgment();
  const acknowledgmentClaim = createAcknowledgmentClaim({
    priorReceipt: timeoutReceipt,
    execution: attemptA,
    acknowledgment,
  });
  const acknowledgmentReceipt = createExecutorReceipt(acknowledgmentClaim, privateKey, publicKey);
  const acknowledgmentResult = validateExecutorAcknowledgmentReceipt(
    JSON.stringify(acknowledgmentReceipt),
    publicKey,
    { priorReceipt: timeoutReceipt, execution: attemptA, acknowledgment },
  );
  expect(
    acknowledgmentResult.ok,
    `later acknowledgment failed: ${acknowledgmentResult.ok ? "" : acknowledgmentResult.reason}`,
  );
  expect(
    (timeoutClaim.executor_assertion as JsonRecord).outcome === "unknown",
    "later acknowledgment mutated the original timeout outcome",
  );
  console.log("PASS later acknowledgment is a separate signed claim bound to the same attempt and prior receipt digest");
  console.log("PASS the original timeout receipt remains outcome=unknown and is never upgraded in place");

  console.log("LIMIT Grantex remains authoritative for grant semantics; this receipt proves only the executor's signed statement and exact profile bindings.");
  console.log("LIMIT A valid content digest alone does not prove which execution attempt produced or observed those bytes.");
  console.log(`Fixture profile: ${PROFILE_ID}`);
  console.log(`Fixture directory: ${FIXTURE_DIR}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
