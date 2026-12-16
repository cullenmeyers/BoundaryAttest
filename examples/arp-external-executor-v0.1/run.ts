#!/usr/bin/env node

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { jcsCanonicalBytes } from "../../src/jcs.js";
import {
  interopV02PublicKeyId,
  signInteropV02Claim,
  verifyInteropV02Receipt,
} from "../interop-v0.2/verify-receipt.js";

type JsonRecord = Record<string, unknown>;
export type ArpInteropResult = { ok: true } | { ok: false; reason: string };

export const PROFILE_ID = "boundaryattest.arp-external-executor.v0.1";
export const ACTION_TYPE = "arp.external_executor_observation";

const FIXTURE_RECORD = resolve(
  "examples",
  "arp-external-executor-v0.1",
  "arp-record-05.json",
);

const OUTCOMES = ["succeeded", "failed", "unknown"] as const;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isDigest(value: unknown): value is string {
  return typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
}

function sha256Bytes(value: Buffer | string): string {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

function sha256Jcs(value: unknown): string {
  return sha256Bytes(jcsCanonicalBytes(value));
}

function parseArpRecord(bytes: Buffer): JsonRecord {
  const parsed = JSON.parse(bytes.toString("utf8")) as unknown;
  if (!isRecord(parsed)) throw new Error("ARP fixture must be a JSON object");
  return parsed;
}

export function loadPinnedArpRecordBytes(): Buffer {
  return readFileSync(FIXTURE_RECORD);
}

export function syntheticExecution(
  attemptId = "attempt-arp-external-A",
  generation = "generation-1",
): JsonRecord {
  return { attempt_id: attemptId, generation };
}

export function syntheticOutput(): JsonRecord {
  return {
    executor_request_id: "req-arp-external-001",
    observed_state: "completed",
  };
}

export function createArpExecutorClaim(options: {
  arpRecordBytes: Buffer;
  execution?: JsonRecord;
  output?: JsonRecord;
  outcome?: "succeeded" | "failed" | "unknown";
}): JsonRecord {
  const proposal = parseArpRecord(options.arpRecordBytes);
  const integrity = proposal.integrity;
  if (!isRecord(integrity) || !isRecord(proposal.action)) {
    throw new Error("ARP fixture is missing integrity or action");
  }

  const execution = options.execution ?? syntheticExecution();
  const outcome = options.outcome ?? "succeeded";
  const output = options.output ?? syntheticOutput();

  const assertion: JsonRecord = {
    profile: PROFILE_ID,
    arp_record: {
      schema: proposal.schema,
      record_id: proposal.record_id,
      native_hash_alg: integrity.hash_alg,
      native_hash: integrity.hash,
      artifact_digest: sha256Bytes(options.arpRecordBytes),
      artifact_representation: "exact_bytes",
    },
    executor_checks: {
      arp_tier1: "verified",
    },
    action: {
      digest: sha256Jcs(proposal.action),
      representation: "rfc8785_jcs",
    },
    execution: {
      attempt_id: execution.attempt_id,
      generation: execution.generation,
    },
    outcome,
  };

  if (outcome !== "unknown") {
    assertion.output = {
      digest: sha256Jcs(output),
      representation: "rfc8785_jcs",
    };
  }

  return {
    receipt_version: "0.2",
    receipt_role: "server_attested",
    event_id: `arp-external:${String(execution.generation)}:${String(execution.attempt_id)}:${outcome}`,
    timestamp: "2026-12-15T04:00:00.000Z",
    action_type: ACTION_TYPE,
    status: "recorded",
    arp_executor_assertion: assertion,
  };
}

export function createArpExecutorReceipt(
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

function validateExecutionBinding(value: unknown, expected: JsonRecord): string | null {
  if (!isRecord(value)) return "invalid_execution_binding";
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

export function validateArpExecutorReceipt(
  receiptText: string,
  independentlySuppliedPublicKeyPem: string,
  expected: {
    arpRecordBytes: Buffer;
    execution?: JsonRecord;
    output?: JsonRecord;
  },
): ArpInteropResult {
  const signature = verifyInteropV02Receipt(receiptText, independentlySuppliedPublicKeyPem);
  if (!signature.ok) return signature;

  let parsed: unknown;
  try {
    parsed = JSON.parse(receiptText);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }

  if (!isRecord(parsed) || !isRecord(parsed.claim)) {
    return { ok: false, reason: "invalid_executor_claim" };
  }

  const claim = parsed.claim;
  if (
    claim.receipt_role !== "server_attested"
    || claim.action_type !== ACTION_TYPE
    || claim.status !== "recorded"
  ) {
    return { ok: false, reason: "invalid_executor_claim" };
  }

  const assertion = claim.arp_executor_assertion;
  if (!isRecord(assertion) || assertion.profile !== PROFILE_ID) {
    return { ok: false, reason: "invalid_executor_claim" };
  }

  const proposal = parseArpRecord(expected.arpRecordBytes);
  const integrity = proposal.integrity;
  if (!isRecord(integrity) || !isRecord(proposal.action)) {
    return { ok: false, reason: "invalid_expected_arp_record" };
  }

  const arpRecord = assertion.arp_record;
  if (!isRecord(arpRecord)) return { ok: false, reason: "invalid_arp_record_reference" };
  if (
    arpRecord.schema !== proposal.schema
    || arpRecord.record_id !== proposal.record_id
    || arpRecord.native_hash_alg !== integrity.hash_alg
    || arpRecord.native_hash !== integrity.hash
  ) {
    return { ok: false, reason: "arp_native_reference_mismatch" };
  }

  const expectedArtifactDigest = sha256Bytes(expected.arpRecordBytes);
  if (
    arpRecord.artifact_representation !== "exact_bytes"
    || !isDigest(arpRecord.artifact_digest)
    || arpRecord.artifact_digest !== expectedArtifactDigest
  ) {
    return { ok: false, reason: "arp_artifact_digest_mismatch" };
  }

  const checks = assertion.executor_checks;
  if (!isRecord(checks) || checks.arp_tier1 !== "verified") {
    return { ok: false, reason: "invalid_executor_check_claim" };
  }

  const action = assertion.action;
  if (
    !isRecord(action)
    || action.representation !== "rfc8785_jcs"
    || action.digest !== sha256Jcs(proposal.action)
  ) {
    return { ok: false, reason: "arp_action_digest_mismatch" };
  }

  const executionError = validateExecutionBinding(
    assertion.execution,
    expected.execution ?? syntheticExecution(),
  );
  if (executionError) return { ok: false, reason: executionError };

  if (
    typeof assertion.outcome !== "string"
    || !(OUTCOMES as readonly string[]).includes(assertion.outcome)
  ) {
    return { ok: false, reason: "invalid_outcome" };
  }

  if (assertion.outcome === "unknown") {
    if (Object.prototype.hasOwnProperty.call(assertion, "output")) {
      return { ok: false, reason: "unknown_outcome_must_not_claim_output" };
    }
    return { ok: true };
  }

  const output = assertion.output;
  if (
    !isRecord(output)
    || output.representation !== "rfc8785_jcs"
    || output.digest !== sha256Jcs(expected.output ?? syntheticOutput())
  ) {
    return { ok: false, reason: "output_digest_mismatch" };
  }

  return { ok: true };
}
