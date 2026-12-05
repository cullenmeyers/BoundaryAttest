#!/usr/bin/env node

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { jcsCanonicalBytes } from "../../src/jcs.js";
import { verifyInteropV02Receipt } from "../interop-v0.2/verify-receipt.js";
import {
  ECLYPSA_API_PATH,
  ECLYPSA_COMMIT,
  ECLYPSA_REACT_PATH,
  ECLYPSA_REPOSITORY,
  REPORT_FILENAME,
} from "./generate.js";

export type FixtureResult = { ok: true } | { ok: false; reason: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function parseReceipt(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function validateArtifact(
  value: unknown,
  reportBytes: Buffer,
  prefix: "server" | "client",
): FixtureResult {
  if (
    !isRecord(value)
    || value.filename !== REPORT_FILENAME
    || value.media_type !== "application/json"
    || value.representation !== "raw_bytes"
    || !Number.isSafeInteger(value.byte_length)
    || (value.byte_length as number) < 0
    || typeof value.sha256 !== "string"
    || !/^[0-9a-f]{64}$/.test(value.sha256)
  ) {
    return { ok: false, reason: `${prefix}_invalid_artifact_binding` };
  }

  if (value.byte_length !== reportBytes.length) {
    return { ok: false, reason: `${prefix}_artifact_byte_length_mismatch` };
  }
  if (value.sha256 !== sha256Hex(reportBytes)) {
    return { ok: false, reason: `${prefix}_artifact_digest_mismatch` };
  }
  return { ok: true };
}

function validSyntheticContext(value: unknown): boolean {
  return (
    isRecord(value)
    && value.provenance === "synthetic_test_representation"
    && value.official_eclypsa_report_schema === false
  );
}

export function verifyServerAttestedHandoff(
  receiptText: string,
  reportBytes: Buffer,
  independentlySuppliedServerPublicKeyPem: string,
): FixtureResult {
  const envelope = verifyInteropV02Receipt(
    receiptText,
    independentlySuppliedServerPublicKeyPem,
  );
  if (!envelope.ok) return { ok: false, reason: `server_${envelope.reason}` };

  const receipt = parseReceipt(receiptText);
  const claim = receipt && isRecord(receipt.claim) ? receipt.claim : null;
  if (!claim) return { ok: false, reason: "server_invalid_receipt" };

  if (claim.receipt_role !== "server_attested") {
    return { ok: false, reason: "server_role_mismatch" };
  }
  if (
    claim.action_type !== "eclypsa.synthetic_final_report_handoff"
    || claim.status !== "exported"
  ) {
    return { ok: false, reason: "server_invalid_handoff_claim" };
  }

  const handoff = claim.eclypsa_handoff;
  if (!isRecord(handoff)) {
    return { ok: false, reason: "server_invalid_handoff_claim" };
  }

  const source = handoff.source;
  if (
    !isRecord(source)
    || source.repository !== ECLYPSA_REPOSITORY
    || source.commit !== ECLYPSA_COMMIT
    || source.react_path !== ECLYPSA_REACT_PATH
    || source.api_path !== ECLYPSA_API_PATH
  ) {
    return { ok: false, reason: "server_source_binding_mismatch" };
  }

  if (!validSyntheticContext(handoff.context)) {
    return { ok: false, reason: "server_context_mismatch" };
  }
  if (
    typeof handoff.assertion_scope !== "string"
    || handoff.assertion_scope.length === 0
  ) {
    return { ok: false, reason: "server_invalid_assertion_scope" };
  }

  return validateArtifact(handoff.artifact, reportBytes, "server");
}

export function verifyClientObservedHandoff(
  receiptText: string,
  serverReceiptText: string,
  reportBytes: Buffer,
  independentlySuppliedClientPublicKeyPem: string,
): FixtureResult {
  const envelope = verifyInteropV02Receipt(
    receiptText,
    independentlySuppliedClientPublicKeyPem,
  );
  if (!envelope.ok) return { ok: false, reason: `client_${envelope.reason}` };

  const receipt = parseReceipt(receiptText);
  const claim = receipt && isRecord(receipt.claim) ? receipt.claim : null;
  if (!claim) return { ok: false, reason: "client_invalid_receipt" };

  if (claim.receipt_role !== "client_observed") {
    return { ok: false, reason: "client_role_mismatch" };
  }
  if (
    claim.action_type !== "eclypsa.synthetic_final_report_observation"
    || claim.status !== "observed"
  ) {
    return { ok: false, reason: "client_invalid_observation_claim" };
  }

  const observation = claim.eclypsa_observation;
  if (!isRecord(observation)) {
    return { ok: false, reason: "client_invalid_observation_claim" };
  }
  if (!validSyntheticContext(observation.context)) {
    return { ok: false, reason: "client_context_mismatch" };
  }
  if (
    typeof observation.assertion_scope !== "string"
    || observation.assertion_scope.length === 0
  ) {
    return { ok: false, reason: "client_invalid_assertion_scope" };
  }

  const artifactResult = validateArtifact(observation.artifact, reportBytes, "client");
  if (!artifactResult.ok) return artifactResult;

  const serverReceipt = parseReceipt(serverReceiptText);
  const serverClaim =
    serverReceipt && isRecord(serverReceipt.claim) ? serverReceipt.claim : null;
  const serverRef = observation.server_receipt;
  if (!serverReceipt || !serverClaim || !isRecord(serverRef)) {
    return { ok: false, reason: "client_server_receipt_binding_mismatch" };
  }

  const expectedDigest = `sha256:${sha256Hex(jcsCanonicalBytes(serverReceipt))}`;
  if (
    serverRef.event_id !== serverClaim.event_id
    || serverRef.digest !== expectedDigest
    || serverRef.representation !== "rfc8785_jcs"
  ) {
    return { ok: false, reason: "client_server_receipt_binding_mismatch" };
  }

  const observed = observation.observation;
  if (
    !isRecord(observed)
    || observed.received_exact_artifact !== true
    || observed.received_exact_server_receipt !== true
  ) {
    return { ok: false, reason: "client_observation_mismatch" };
  }

  return { ok: true };
}

export function verifyEclypsaSyntheticHandoff(
  serverReceiptText: string,
  clientReceiptText: string,
  reportBytes: Buffer,
  independentlySuppliedServerPublicKeyPem: string,
  independentlySuppliedClientPublicKeyPem: string,
): FixtureResult {
  const server = verifyServerAttestedHandoff(
    serverReceiptText,
    reportBytes,
    independentlySuppliedServerPublicKeyPem,
  );
  if (!server.ok) return server;

  return verifyClientObservedHandoff(
    clientReceiptText,
    serverReceiptText,
    reportBytes,
    independentlySuppliedClientPublicKeyPem,
  );
}

function main(): void {
  const fixtureDir = resolve("examples", "eclypsa-final-report-handoff-v0.2");
  const report = readFileSync(resolve(fixtureDir, REPORT_FILENAME));
  const serverReceipt = readFileSync(
    resolve(fixtureDir, "server-attested-receipt.json"),
    "utf8",
  );
  const clientReceipt = readFileSync(
    resolve(fixtureDir, "client-observed-receipt.json"),
    "utf8",
  );
  const serverPublicKey = readFileSync(
    resolve("examples", "interop-v0.2", "test-vectors", "public-key.pem"),
    "utf8",
  );
  const clientPublicKey = readFileSync(
    resolve(fixtureDir, "client-public-key.pem"),
    "utf8",
  );

  const result = verifyEclypsaSyntheticHandoff(
    serverReceipt,
    clientReceipt,
    report,
    serverPublicKey,
    clientPublicKey,
  );
  if (!result.ok) {
    throw new Error(`ECLYPSA synthetic handoff verification failed: ${result.reason}`);
  }

  console.log("PASS server_attested receipt verifies with independently supplied server key");
  console.log("PASS client_observed receipt verifies with a distinct independently supplied client key");
  console.log("PASS both roles bind the exact synthetic report bytes");
  console.log("PASS client observation binds the exact server receipt by RFC 8785/JCS digest");
  console.log("LIMIT fixture is synthetic and is not an official ECLYPSA report schema");
  console.log("LIMIT signatures do not prove authorization, scope, plugin correctness, finding truth, runtime integrity, or real-world execution");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
