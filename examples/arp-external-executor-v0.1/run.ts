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
export type ArpFixtureCase = "V01" | "V05" | "V06";
export type BoundaryAttestLayerReport = {
  executor_signature: ArpInteropResult;
  cross_protocol_binding: ArpInteropResult;
  execution_evidence: "executor_reported" | "unknown" | "not_evaluated";
};

export const PROFILE_ID = "boundaryattest.arp-external-executor.v0.1";
export const ACTION_TYPE = "arp.external_executor_observation";

const FIXTURE_RECORDS: Record<ArpFixtureCase, string> = {
  V01: "arp-v01-record.json",
  V05: "arp-v05-record.json",
  V06: "arp-v06-record.json",
};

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

export function loadPinnedArpRecordBytes(caseId: ArpFixtureCase): Buffer {
  return readFileSync(
    resolve(
      "examples",
      "arp-external-executor-v0.1",
      "native",
      FIXTURE_RECORDS[caseId],
    ),
  );
}

export function createArpExecutorClaim(options: {
  arpRecordBytes: Buffer;
  execution: JsonRecord;
  output?: JsonRecord;
  outcome: "succeeded" | "failed" | "unknown";
}): JsonRecord {
  const proposal = parseArpRecord(options.arpRecordBytes);
  const integrity = proposal.integrity;
  if (!isRecord(integrity) || !isRecord(proposal.action)) {
    throw new Error("ARP fixture is missing integrity or action");
  }

  if (
    !isNonEmptyString(options.execution.attempt_id)
    || !isNonEmptyString(options.execution.generation)
  ) {
    throw new Error("execution requires explicit attempt_id and generation");
  }

  if (!(OUTCOMES as readonly unknown[]).includes(options.outcome)) {
    throw new Error("outcome must be succeeded, failed, or unknown");
  }

  if (options.outcome !== "unknown" && !isRecord(options.output)) {
    throw new Error("known outcome requires explicit output");
  }
  if (options.outcome === "unknown" && options.output !== undefined) {
    throw new Error("unknown outcome must not include output");
  }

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
    action: {
      digest: sha256Jcs(proposal.action),
      representation: "rfc8785_jcs",
    },
    execution: {
      attempt_id: options.execution.attempt_id,
      generation: options.execution.generation,
    },
    outcome: options.outcome,
  };

  if (options.outcome !== "unknown") {
    assertion.output = {
      digest: sha256Jcs(options.output),
      representation: "rfc8785_jcs",
    };
  }

  return {
    receipt_version: "0.2",
    receipt_role: "server_attested",
    event_id: `arp-external:${String(options.execution.generation)}:${String(options.execution.attempt_id)}:${options.outcome}`,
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

function validateBindings(
  receiptText: string,
  expected: {
    arpRecordBytes: Buffer;
    execution: JsonRecord;
    output?: JsonRecord;
  },
): ArpInteropResult {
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

  if (Object.prototype.hasOwnProperty.call(assertion, "executor_checks")) {
    return { ok: false, reason: "native_arp_verdict_must_be_separate" };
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

  const action = assertion.action;
  if (
    !isRecord(action)
    || action.representation !== "rfc8785_jcs"
    || action.digest !== sha256Jcs(proposal.action)
  ) {
    return { ok: false, reason: "arp_action_digest_mismatch" };
  }

  const executionError = validateExecutionBinding(assertion.execution, expected.execution);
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
    if (expected.output !== undefined) {
      return { ok: false, reason: "unexpected_expected_output_for_unknown_outcome" };
    }
    return { ok: true };
  }

  if (!isRecord(expected.output)) {
    return { ok: false, reason: "missing_expected_output" };
  }

  const output = assertion.output;
  if (
    !isRecord(output)
    || output.representation !== "rfc8785_jcs"
    || output.digest !== sha256Jcs(expected.output)
  ) {
    return { ok: false, reason: "output_digest_mismatch" };
  }

  return { ok: true };
}

export function inspectArpExecutorReceiptLayers(
  receiptText: string,
  independentlySuppliedPublicKeyPem: string,
  expected: {
    arpRecordBytes: Buffer;
    execution: JsonRecord;
    output?: JsonRecord;
  },
): BoundaryAttestLayerReport {
  const signature = verifyInteropV02Receipt(receiptText, independentlySuppliedPublicKeyPem);
  if (!signature.ok) {
    return {
      executor_signature: signature,
      cross_protocol_binding: { ok: false, reason: "not_evaluated" },
      execution_evidence: "not_evaluated",
    };
  }

  const binding = validateBindings(receiptText, expected);
  if (!binding.ok) {
    return {
      executor_signature: { ok: true },
      cross_protocol_binding: binding,
      execution_evidence: "not_evaluated",
    };
  }

  const parsed = JSON.parse(receiptText) as JsonRecord;
  const claim = parsed.claim as JsonRecord;
  const assertion = claim.arp_executor_assertion as JsonRecord;

  return {
    executor_signature: { ok: true },
    cross_protocol_binding: { ok: true },
    execution_evidence:
      assertion.outcome === "unknown" ? "unknown" : "executor_reported",
  };
}

export function validateArpExecutorReceipt(
  receiptText: string,
  independentlySuppliedPublicKeyPem: string,
  expected: {
    arpRecordBytes: Buffer;
    execution: JsonRecord;
    output?: JsonRecord;
  },
): ArpInteropResult {
  const layers = inspectArpExecutorReceiptLayers(
    receiptText,
    independentlySuppliedPublicKeyPem,
    expected,
  );
  if (!layers.executor_signature.ok) return layers.executor_signature;
  return layers.cross_protocol_binding;
}
