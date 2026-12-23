#!/usr/bin/env node

import {
  createHash,
  createPublicKey,
  verify,
} from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createInteropV02Receipt,
  verifyInteropV02Receipt,
} from "../../src/interopV02.js";
import { jcsCanonicalBytes } from "../../src/jcs.js";

type JsonRecord = Record<string, unknown>;

export type FixtureResult =
  | { ok: true }
  | { ok: false; reason: string };

export type PicApprovalBinding = {
  proposal_sha256: string;
  proposal_bytes: number;
  upstream_git_blob_sha: string | null;
  pic_attestation_sha256: string;
  owner_public_key_sha256: string;
  approval_id: string;
  tool: string;
  device_id: string;
  duration_s: number;
  pic_args_digest: string;
  owner_key_id: string;
};

export const PROFILE_ID = "boundaryattest.pic-controller-observation.v0.1";
export const ACTION_TYPE = "pic.light_controller_observation";
export const PIC_UPSTREAM_GIT_BLOB_SHA =
  "cef66335fdb3a596dd8e7931dfa8ef7abb612b74";
export const PIC_RAW_SHA256 =
  "46a43504312d3652b2ce8f9dfb7f51c2e5b784f6eb5e3401f3fbce1a501d692d";
export const PIC_RAW_BYTES = 1413;
export const PIC_ATTESTATION_SHA256 =
  "dedc81c6405d0c029b7bd7ed2e22fbf933463644d5e383ea363660af0601b340";
export const PIC_ATTESTATION_BYTES = 399;
export const PIC_REFERENCE_INSTANT = "2027-01-01T00:00:00.000Z";

const FIXTURE_DIR = resolve("examples", "pic-light-controller-retry-v0.1");
const PIC_PROPOSAL_PATH = resolve(FIXTURE_DIR, "pic-signed-flash-2s.json");
const PIC_OWNER_PUBLIC_KEY_PATH = resolve(FIXTURE_DIR, "pic-owner-public-key.hex");
const CONTROLLER_PRIVATE_KEY_PATH = resolve(
  "examples",
  "interop-v0.2",
  "test-vectors",
  "test-only-private-key.pem",
);
const CONTROLLER_PUBLIC_KEY_PATH = resolve(
  "examples",
  "interop-v0.2",
  "test-vectors",
  "public-key.pem",
);

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function sha256Jcs(value: unknown): string {
  return `sha256:${sha256Hex(jcsCanonicalBytes(value))}`;
}

function rawEd25519PublicKeyFromHex(hex: string) {
  const raw = Buffer.from(hex.trim(), "hex");
  if (raw.byteLength !== 32) {
    throw new TypeError("PIC fixture owner key must be exactly 32 raw bytes");
  }
  return createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
    format: "der",
    type: "spki",
  });
}

function parseJsonObject(text: string, label: string): JsonRecord {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) throw new TypeError(`${label} must be a JSON object`);
  return parsed;
}

function stringArray(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    return null;
  }
  return value as string[];
}

export function verifyPinnedPicApprovalBytes(
  raw: Buffer,
  ownerPublicKeyHex: string,
): { ok: true; binding: PicApprovalBinding } | { ok: false; reason: string } {
  if (raw.byteLength !== PIC_RAW_BYTES || sha256Hex(raw) !== PIC_RAW_SHA256) {
    return { ok: false, reason: "upstream_fixture_digest_mismatch" };
  }

  return verifyPicDeliveryBytes(raw, ownerPublicKeyHex);
}

// Fixture-limited delivery check, distinct from the upstream raw artifact pin.
// Only spelling/serialization of the pinned proposal and a re-signed expiry
// variant are in scope; this is not a substitute for native PIC verification.
export function verifyPicDeliveryBytes(
  raw: Buffer,
  ownerPublicKeyHex: string,
): { ok: true; binding: PicApprovalBinding } | { ok: false; reason: string } {
  let proposal: JsonRecord;
  try {
    proposal = parseJsonObject(raw.toString("utf8"), "PIC proposal");
  } catch {
    return { ok: false, reason: "invalid_pic_proposal_json" };
  }

  // Admit only unambiguous generated JSON encodings in this synthetic fixture.
  // Do not interpret duplicate-key or invalid UTF-8 deliveries as equivalent.
  try {
    const encodings = [JSON.stringify(proposal), JSON.stringify(proposal, null, 2),
      jcsCanonicalBytes(proposal).toString("utf8")];
    if (!encodings.some((text) => raw.equals(Buffer.from(text, "utf8"))
      || raw.equals(Buffer.from(`${text}\n`, "utf8")))) {
      return { ok: false, reason: "unsupported_pic_fixture_encoding" };
    }
  } catch {
    return { ok: false, reason: "unsupported_pic_fixture_encoding" };
  }

  if (proposal.protocol !== "PIC/1.0") {
    return { ok: false, reason: "unsupported_pic_protocol" };
  }
  const action = proposal.action;
  if (!isRecord(action) || action.tool !== "light.flash" || !isRecord(action.args)) {
    return { ok: false, reason: "invalid_pic_action" };
  }
  const args = action.args;
  if (
    typeof args.device_id !== "string"
    || typeof args.approval_id !== "string"
    || !Number.isSafeInteger(args.duration_s)
  ) {
    return { ok: false, reason: "invalid_pic_action_args" };
  }

  const evidenceList = proposal.evidence;
  if (!Array.isArray(evidenceList) || evidenceList.length !== 1 || !isRecord(evidenceList[0])) {
    return { ok: false, reason: "invalid_pic_evidence" };
  }
  const evidence = evidenceList[0];
  if (
    evidence.type !== "sig"
    || evidence.alg !== "ed25519"
    || evidence.key_id !== "interop-bundle-owner-v1"
    || typeof evidence.payload !== "string"
    || typeof evidence.signature !== "string"
  ) {
    return { ok: false, reason: "invalid_pic_evidence" };
  }

  let attestation: JsonRecord;
  try {
    attestation = parseJsonObject(evidence.payload, "PIC attestation payload");
  } catch {
    return { ok: false, reason: "invalid_pic_attestation_payload" };
  }

  if (attestation.attestation_version !== "PIC-ATT/1.0") {
    return { ok: false, reason: "unsupported_pic_attestation_version" };
  }

  let ownerPublicKey;
  try {
    ownerPublicKey = rawEd25519PublicKeyFromHex(ownerPublicKeyHex);
  } catch {
    return { ok: false, reason: "invalid_pic_owner_public_key" };
  }

  let signedBytes: Buffer;
  try {
    signedBytes = jcsCanonicalBytes(attestation);
    if (evidence.payload !== signedBytes.toString("utf8")) {
      return { ok: false, reason: "unsupported_pic_fixture_attestation_encoding" };
    }
    const signature = Buffer.from(evidence.signature, "base64");
    if (!verify(null, signedBytes, ownerPublicKey, signature)) {
      return { ok: false, reason: "invalid_pic_owner_signature" };
    }
  } catch {
    return { ok: false, reason: "invalid_pic_owner_signature" };
  }

  const argsDigest = sha256Hex(jcsCanonicalBytes(args));
  if (attestation.args_digest !== argsDigest) {
    return { ok: false, reason: "pic_args_digest_mismatch" };
  }

  if (!Array.isArray(proposal.claims)) {
    return { ok: false, reason: "invalid_pic_claims" };
  }
  const claimsDigest = sha256Hex(jcsCanonicalBytes(proposal.claims));
  if (attestation.claims_digest !== claimsDigest) {
    return { ok: false, reason: "pic_claims_digest_mismatch" };
  }

  if (typeof proposal.intent !== "string") {
    return { ok: false, reason: "invalid_pic_intent" };
  }
  const intentDigest = sha256Hex(Buffer.from(proposal.intent, "utf8"));
  if (attestation.intent_digest !== intentDigest) {
    return { ok: false, reason: "pic_intent_digest_mismatch" };
  }

  if (attestation.tool !== action.tool || attestation.impact !== proposal.impact) {
    return { ok: false, reason: "pic_tool_or_impact_binding_mismatch" };
  }

  if (!Array.isArray(proposal.provenance)) {
    return { ok: false, reason: "invalid_pic_provenance" };
  }
  const provenanceIds = proposal.provenance.map((entry) =>
    isRecord(entry) && typeof entry.id === "string" ? entry.id : null
  );
  if (provenanceIds.some((id) => id === null)) {
    return { ok: false, reason: "invalid_pic_provenance" };
  }
  const signedProvenanceIds = stringArray(attestation.provenance_ids);
  if (
    !signedProvenanceIds
    || signedProvenanceIds.length !== provenanceIds.length
    || signedProvenanceIds.some((id, index) => id !== provenanceIds[index])
  ) {
    return { ok: false, reason: "pic_provenance_binding_mismatch" };
  }

  if (typeof attestation.expires_at !== "string") {
    return { ok: false, reason: "invalid_pic_expiry" };
  }
  const expiresAt = Date.parse(attestation.expires_at);
  const referenceInstant = Date.parse(PIC_REFERENCE_INSTANT);
  if (!Number.isFinite(expiresAt) || referenceInstant > expiresAt) {
    return { ok: false, reason: "pic_attestation_expired_at_reference_instant" };
  }

  // Do not broaden the accepted native shapes: only the pinned proposal and
  // an independently signed change of expiry are admitted by this example.
  const pinnedRaw = readFileSync(PIC_PROPOSAL_PATH);
  if (pinnedRaw.byteLength !== PIC_RAW_BYTES || sha256Hex(pinnedRaw) !== PIC_RAW_SHA256) {
    return { ok: false, reason: "upstream_fixture_digest_mismatch" };
  }
  const pinned = parseJsonObject(pinnedRaw.toString("utf8"), "pinned PIC proposal");
  const pinnedEvidence = (pinned.evidence as JsonRecord[])[0];
  const pinnedAttestation = parseJsonObject(String(pinnedEvidence.payload), "pinned PIC attestation");
  const pinnedSignedBytes = jcsCanonicalBytes(pinnedAttestation);
  if (pinnedSignedBytes.byteLength !== PIC_ATTESTATION_BYTES
    || sha256Hex(pinnedSignedBytes) !== PIC_ATTESTATION_SHA256) {
    return { ok: false, reason: "pinned_pic_attestation_digest_mismatch" };
  }
  const normalized = clone(proposal);
  const normalizedEvidence = (normalized.evidence as JsonRecord[])[0];
  normalizedEvidence.payload = pinnedEvidence.payload;
  normalizedEvidence.signature = pinnedEvidence.signature;
  const normalizedAttestation = { ...attestation, expires_at: pinnedAttestation.expires_at };
  if (!jcsCanonicalBytes(normalized).equals(jcsCanonicalBytes(pinned))
    || !jcsCanonicalBytes(normalizedAttestation).equals(jcsCanonicalBytes(pinnedAttestation))) {
    return { ok: false, reason: "unsupported_pic_fixture_variant" };
  }

  const rawDigest = sha256Hex(raw);
  return {
    ok: true,
    binding: {
      proposal_sha256: `sha256:${rawDigest}`,
      proposal_bytes: raw.byteLength,
      upstream_git_blob_sha: rawDigest === PIC_RAW_SHA256 && raw.byteLength === PIC_RAW_BYTES
        ? PIC_UPSTREAM_GIT_BLOB_SHA : null,
      pic_attestation_sha256: `sha256:${sha256Hex(signedBytes)}`,
      owner_public_key_sha256: `sha256:${sha256Hex(ownerPublicKey.export({ format: "der", type: "spki" }))}`,
      approval_id: args.approval_id,
      tool: action.tool,
      device_id: args.device_id,
      duration_s: args.duration_s as number,
      pic_args_digest: `sha256:${argsDigest}`,
      owner_key_id: String(evidence.key_id),
    },
  };
}

export function loadPinnedPicApproval():
  { ok: true; binding: PicApprovalBinding } | { ok: false; reason: string } {
  const raw = readFileSync(PIC_PROPOSAL_PATH);
  const ownerPublicKeyHex = readFileSync(PIC_OWNER_PUBLIC_KEY_PATH, "utf8");
  return verifyPinnedPicApprovalBytes(raw, ownerPublicKeyHex);
}

export function controllerReceiptDigest(receipt: JsonRecord): string {
  return sha256Jcs(receipt);
}

type ControllerDecision = "executed" | "retry_recognized" | "different_signed_approval";

export function createControllerClaim(options: {
  binding: PicApprovalBinding;
  decision: ControllerDecision;
  deliveryIndex: number;
  priorReceipt?: JsonRecord;
}): JsonRecord {
  const { binding, decision, deliveryIndex, priorReceipt } = options;
  const observation: JsonRecord = {
    profile: PROFILE_ID,
    controller: {
      controller_id: "pic-light-controller-synthetic-device-a",
      device_id: binding.device_id,
    },
    pic_approval: {
      proposal: {
        sha256: binding.proposal_sha256,
        bytes: binding.proposal_bytes,
        upstream_git_blob_sha: binding.upstream_git_blob_sha,
      },
      approval_id: binding.approval_id,
      tool: binding.tool,
      args_digest: binding.pic_args_digest,
      attestation_sha256: binding.pic_attestation_sha256,
      owner_key_id: binding.owner_key_id,
      owner_public_key_sha256: binding.owner_public_key_sha256,
    },
    delivery: {
      index: deliveryIndex,
      proposal_sha256: binding.proposal_sha256,
    },
    decision,
    execution_count_delta: decision === "executed" ? 1 : 0,
  };

  if (decision === "executed") {
    observation.observed_call = {
      method: "Light.flash",
      duration_s: binding.duration_s,
    };
  } else if (priorReceipt) {
    const priorClaim = isRecord(priorReceipt.claim) ? priorReceipt.claim : {};
    observation.prior_controller_receipt = {
      event_id: priorClaim.event_id,
      digest: controllerReceiptDigest(priorReceipt),
      representation: "rfc8785_jcs",
    };
  }

  return {
    receipt_version: "0.2",
    receipt_role: "server_attested",
    event_id: `pic-controller:${binding.approval_id}:delivery-${deliveryIndex}:${decision}`,
    timestamp:
      decision === "executed"
        ? "2026-12-02T04:00:01.000Z"
        : "2026-12-02T04:00:02.000Z",
    action_type: ACTION_TYPE,
    status: "recorded",
    controller_observation: observation,
  };
}

export function createControllerReceipt(
  claim: JsonRecord,
  privateKeyPem: string,
): JsonRecord {
  return createInteropV02Receipt(claim, privateKeyPem) as unknown as JsonRecord;
}

function validateControllerIdentity(
  observation: JsonRecord,
  expected: PicApprovalBinding,
): string | null {
  const controller = observation.controller;
  if (!isRecord(controller)) return "invalid_controller_identity";
  if (controller.controller_id !== "pic-light-controller-synthetic-device-a") {
    return "controller_id_mismatch";
  }
  if (controller.device_id !== expected.device_id) {
    return "controller_device_mismatch";
  }
  return null;
}

function validateExecutedClaimSemantics(
  claim: JsonRecord,
  expected: PicApprovalBinding,
  deliveryIndex: number,
): FixtureResult {
  if (
    claim.receipt_role !== "server_attested"
    || claim.action_type !== ACTION_TYPE
    || claim.status !== "recorded"
  ) {
    return { ok: false, reason: "invalid_controller_receipt" };
  }

  const observation = claim.controller_observation;
  if (!isRecord(observation) || observation.profile !== PROFILE_ID) {
    return { ok: false, reason: "invalid_controller_observation" };
  }

  const controllerError = validateControllerIdentity(observation, expected);
  if (controllerError) return { ok: false, reason: controllerError };

  const picBindingError = validatePicBinding(observation.pic_approval, expected);
  if (picBindingError) return { ok: false, reason: picBindingError };

  const delivery = observation.delivery;
  if (
    !isRecord(delivery)
    || delivery.index !== deliveryIndex
    || delivery.proposal_sha256 !== expected.proposal_sha256
  ) {
    return { ok: false, reason: "delivery_binding_mismatch" };
  }

  if (deliveryIndex !== 1) {
    return { ok: false, reason: "fixture_execution_requires_first_delivery" };
  }
  if (observation.decision !== "executed") {
    return { ok: false, reason: "controller_decision_mismatch" };
  }
  if (observation.execution_count_delta !== 1) {
    return { ok: false, reason: "executed_must_claim_one_execution" };
  }
  if (hasOwn(observation, "prior_controller_receipt")) {
    return { ok: false, reason: "executed_must_not_reference_prior_receipt" };
  }

  const call = observation.observed_call;
  if (
    !isRecord(call)
    || call.method !== "Light.flash"
    || call.duration_s !== expected.duration_s
  ) {
    return { ok: false, reason: "executed_call_binding_mismatch" };
  }

  return { ok: true };
}

function validatePicBinding(value: unknown, expected: PicApprovalBinding): string | null {
  if (!isRecord(value)) return "invalid_pic_approval_binding";

  const proposal = value.proposal;
  if (
    !isRecord(proposal)
    || proposal.sha256 !== expected.proposal_sha256
    || proposal.bytes !== expected.proposal_bytes
    || proposal.upstream_git_blob_sha !== expected.upstream_git_blob_sha
  ) {
    return "pic_proposal_binding_mismatch";
  }

  if (value.approval_id !== expected.approval_id) {
    return "pic_approval_id_mismatch";
  }
  if (value.tool !== expected.tool) {
    return "pic_tool_mismatch";
  }
  if (value.args_digest !== expected.pic_args_digest) {
    return "pic_args_digest_mismatch";
  }
  if (value.attestation_sha256 !== expected.pic_attestation_sha256) {
    return "pic_attestation_digest_mismatch";
  }
  if (value.owner_public_key_sha256 !== expected.owner_public_key_sha256) {
    return "pic_owner_public_key_digest_mismatch";
  }
  if (value.owner_key_id !== expected.owner_key_id) {
    return "pic_owner_key_id_mismatch";
  }

  return null;
}

export function validateControllerReceipt(
  receiptText: string,
  independentlySuppliedControllerPublicKeyPem: string,
  expected: {
    binding: PicApprovalBinding;
    decision: ControllerDecision;
    deliveryIndex: number;
    priorReceipt?: JsonRecord;
    // Independently verified binding for the exact earlier delivery; same-byte
    // callers may omit this only when the prior binding equals the current one.
    priorBinding?: PicApprovalBinding;
  },
): FixtureResult {
  const envelope = verifyInteropV02Receipt(
    receiptText,
    independentlySuppliedControllerPublicKeyPem,
  );
  if (!envelope.ok) return envelope;

  let parsed: unknown;
  try {
    parsed = JSON.parse(receiptText);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
  if (!isRecord(parsed) || !isRecord(parsed.claim)) {
    return { ok: false, reason: "invalid_controller_receipt" };
  }
  const claim = parsed.claim;
  if (
    claim.receipt_role !== "server_attested"
    || claim.action_type !== ACTION_TYPE
    || claim.status !== "recorded"
  ) {
    return { ok: false, reason: "invalid_controller_receipt" };
  }

  const observation = claim.controller_observation;
  if (!isRecord(observation) || observation.profile !== PROFILE_ID) {
    return { ok: false, reason: "invalid_controller_observation" };
  }

  const controllerError = validateControllerIdentity(
    observation,
    expected.binding,
  );
  if (controllerError) return { ok: false, reason: controllerError };

  const picBindingError = validatePicBinding(
    observation.pic_approval,
    expected.binding,
  );
  if (picBindingError) return { ok: false, reason: picBindingError };

  const delivery = observation.delivery;
  if (
    !isRecord(delivery)
    || delivery.index !== expected.deliveryIndex
    || delivery.proposal_sha256 !== expected.binding.proposal_sha256
  ) {
    return { ok: false, reason: "delivery_binding_mismatch" };
  }

  if (observation.decision !== expected.decision) {
    return { ok: false, reason: "controller_decision_mismatch" };
  }

  if (expected.decision === "executed") {
    return validateExecutedClaimSemantics(
      claim,
      expected.binding,
      expected.deliveryIndex,
    );
  }

  if (expected.deliveryIndex !== 2) {
    return { ok: false, reason: "fixture_observation_requires_second_delivery" };
  }
  if (observation.execution_count_delta !== 0) {
    return { ok: false, reason: expected.decision === "retry_recognized"
      ? "retry_must_not_claim_execution" : "different_approval_must_not_claim_execution" };
  }
  if (hasOwn(observation, "observed_call")) {
    return { ok: false, reason: expected.decision === "retry_recognized"
      ? "retry_must_not_claim_new_call" : "different_approval_must_not_claim_new_call" };
  }
  if (!expected.priorReceipt) {
    return { ok: false, reason: "retry_requires_expected_prior_receipt" };
  }

  const priorEnvelope = verifyInteropV02Receipt(
    JSON.stringify(expected.priorReceipt),
    independentlySuppliedControllerPublicKeyPem,
  );
  if (!priorEnvelope.ok) {
    return { ok: false, reason: "invalid_prior_controller_receipt_signature" };
  }

  const priorClaim = isRecord(expected.priorReceipt.claim)
    ? expected.priorReceipt.claim
    : null;
  if (!priorClaim) {
    return { ok: false, reason: "invalid_prior_controller_receipt" };
  }

  const priorBinding = expected.priorBinding ?? expected.binding;
  const priorExecutionResult = validateExecutedClaimSemantics(
    priorClaim,
    priorBinding,
    expected.deliveryIndex - 1,
  );
  if (!priorExecutionResult.ok) {
    return {
      ok: false,
      reason: `prior_${priorExecutionResult.reason}`,
    };
  }

  // The raw bytes identify a delivery, not a signed authorization. Compare
  // verified owner key + approval ID + signed object across the two deliveries.
  if (priorBinding.owner_public_key_sha256 !== expected.binding.owner_public_key_sha256
    || priorBinding.owner_key_id !== expected.binding.owner_key_id
    || priorBinding.approval_id !== expected.binding.approval_id
    || priorBinding.device_id !== expected.binding.device_id) {
    return { ok: false, reason: "prior_approval_context_mismatch" };
  }
  const sameApproval = priorBinding.pic_attestation_sha256 === expected.binding.pic_attestation_sha256;
  if ((expected.decision === "retry_recognized") !== sameApproval) {
    return { ok: false, reason: "approval_identity_decision_mismatch" };
  }

  const priorRef = observation.prior_controller_receipt;
  if (
    !isRecord(priorRef)
    || priorRef.event_id !== priorClaim.event_id
    || priorRef.digest !== controllerReceiptDigest(expected.priorReceipt)
    || priorRef.representation !== "rfc8785_jcs"
  ) {
    return { ok: false, reason: "prior_controller_receipt_binding_mismatch" };
  }

  return { ok: true };
}

function expect(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function main(): void {
  const pic = loadPinnedPicApproval();
  expect(pic.ok, `pinned PIC approval failed: ${pic.ok ? "" : pic.reason}`);
  if (!pic.ok) return;

  const controllerPrivateKey = readFileSync(CONTROLLER_PRIVATE_KEY_PATH, "utf8");
  const controllerPublicKey = readFileSync(CONTROLLER_PUBLIC_KEY_PATH, "utf8");

  console.log("PASS pinned PIC public vector matches the exact upstream raw-byte digest");
  console.log("PASS fixture-limited native PIC owner signature and proposal bindings verify");

  const executedClaim = createControllerClaim({
    binding: pic.binding,
    decision: "executed",
    deliveryIndex: 1,
  });
  const executedReceipt = createControllerReceipt(
    executedClaim,
    controllerPrivateKey,
  );
  const executedResult = validateControllerReceipt(
    JSON.stringify(executedReceipt),
    controllerPublicKey,
    {
      binding: pic.binding,
      decision: "executed",
      deliveryIndex: 1,
    },
  );
  expect(
    executedResult.ok,
    `execution receipt failed: ${executedResult.ok ? "" : executedResult.reason}`,
  );
  console.log("PASS controller-owned execution claim verifies against an independently supplied expected key");

  const retryClaim = createControllerClaim({
    binding: pic.binding,
    decision: "retry_recognized",
    deliveryIndex: 2,
    priorReceipt: executedReceipt,
  });
  const retryReceipt = createControllerReceipt(
    retryClaim,
    controllerPrivateKey,
  );
  const retryResult = validateControllerReceipt(
    JSON.stringify(retryReceipt),
    controllerPublicKey,
    {
      binding: pic.binding,
      decision: "retry_recognized",
      deliveryIndex: 2,
      priorReceipt: executedReceipt,
    },
  );
  expect(
    retryResult.ok,
    `retry receipt failed: ${retryResult.ok ? "" : retryResult.reason}`,
  );
  console.log("PASS retry claim binds the same PIC approval and exact prior controller receipt");
  console.log("PASS two deliveries are represented as one execution plus one retry recognition, not two executions");

  const changedProposal = clone(
    parseJsonObject(readFileSync(PIC_PROPOSAL_PATH, "utf8"), "PIC proposal"),
  );
  const changedAction = changedProposal.action as JsonRecord;
  const changedArgs = changedAction.args as JsonRecord;
  changedArgs.duration_s = 1;
  const changedBytes = Buffer.from(
    `${JSON.stringify(changedProposal, null, 2)}\n`,
    "utf8",
  );
  const changedPic = verifyPinnedPicApprovalBytes(
    changedBytes,
    readFileSync(PIC_OWNER_PUBLIC_KEY_PATH, "utf8"),
  );
  expect(
    !changedPic.ok && changedPic.reason === "upstream_fixture_digest_mismatch",
    "changed PIC proposal bytes did not fail the pinned artifact binding",
  );
  console.log("PASS changed PIC proposal bytes are rejected before controller receipt validation");

  const wrongArgsClaim = clone(retryClaim);
  const wrongArgsObservation = wrongArgsClaim.controller_observation as JsonRecord;
  const wrongArgsPic = wrongArgsObservation.pic_approval as JsonRecord;
  wrongArgsPic.args_digest = `sha256:${"0".repeat(64)}`;
  const wrongArgsReceipt = createControllerReceipt(
    wrongArgsClaim,
    controllerPrivateKey,
  );
  const wrongArgsResult = validateControllerReceipt(
    JSON.stringify(wrongArgsReceipt),
    controllerPublicKey,
    {
      binding: pic.binding,
      decision: "retry_recognized",
      deliveryIndex: 2,
      priorReceipt: executedReceipt,
    },
  );
  expect(
    !wrongArgsResult.ok && wrongArgsResult.reason === "pic_args_digest_mismatch",
    "wrong PIC args digest did not fail",
  );
  console.log("PASS a correctly signed controller receipt is rejected when it binds the wrong PIC args digest");

  const wrongPriorClaim = clone(retryClaim);
  const wrongPriorObservation = wrongPriorClaim.controller_observation as JsonRecord;
  const wrongPrior = wrongPriorObservation.prior_controller_receipt as JsonRecord;
  wrongPrior.digest = `sha256:${"0".repeat(64)}`;
  const wrongPriorReceipt = createControllerReceipt(
    wrongPriorClaim,
    controllerPrivateKey,
  );
  const wrongPriorResult = validateControllerReceipt(
    JSON.stringify(wrongPriorReceipt),
    controllerPublicKey,
    {
      binding: pic.binding,
      decision: "retry_recognized",
      deliveryIndex: 2,
      priorReceipt: executedReceipt,
    },
  );
  expect(
    !wrongPriorResult.ok
      && wrongPriorResult.reason === "prior_controller_receipt_binding_mismatch",
    "wrong prior controller receipt digest did not fail",
  );
  console.log("PASS retry claim cannot point at a different prior controller receipt");

  const doubleExecutionClaim = clone(retryClaim);
  const doubleExecutionObservation =
    doubleExecutionClaim.controller_observation as JsonRecord;
  doubleExecutionObservation.execution_count_delta = 1;
  const doubleExecutionReceipt = createControllerReceipt(
    doubleExecutionClaim,
    controllerPrivateKey,
  );
  const doubleExecutionResult = validateControllerReceipt(
    JSON.stringify(doubleExecutionReceipt),
    controllerPublicKey,
    {
      binding: pic.binding,
      decision: "retry_recognized",
      deliveryIndex: 2,
      priorReceipt: executedReceipt,
    },
  );
  expect(
    !doubleExecutionResult.ok
      && doubleExecutionResult.reason === "retry_must_not_claim_execution",
    "retry incorrectly claimed another execution",
  );
  console.log("PASS retry recognition cannot be encoded as a second execution");

  console.log("LIMIT PIC remains authoritative for owner approval semantics; BoundaryAttest does not wrap or replace the PIC approval.");
  console.log("LIMIT Controller signatures attribute the controller's observations; they do not prove the physical light flashed or that the runtime was uncompromised.");
}

if (
  process.argv[1]
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    main();
  } catch (error) {
    console.error(`FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
