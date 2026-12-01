#!/usr/bin/env node

import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { jcsCanonicalBytes } from "../../src/jcs.js";

type JsonRecord = Record<string, unknown>;

export type NativeAegisResult =
  | { ok: true }
  | { ok: false; reason: string };

export const FIXTURE_PATH = resolve(
  "examples",
  "aegis-native-interop-v0.1",
  "aegis-python-jcs-vector.json",
);

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sha256Jcs(value: unknown): string {
  return `sha256:${createHash("sha256").update(jcsCanonicalBytes(value)).digest("hex")}`;
}

function publicKeyFromRawBase64Url(rawBase64Url: string) {
  const raw = Buffer.from(rawBase64Url, "base64url");
  if (raw.byteLength !== 32) {
    throw new TypeError("Ed25519 public key must be exactly 32 raw bytes");
  }
  return createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
    format: "der",
    type: "spki",
  });
}

function verifyDigest(value: unknown, expected: unknown): boolean {
  return typeof expected === "string" && sha256Jcs(value) === expected;
}

export function verifyNativeAegisEnvelope(
  envelope: unknown,
  expectedRole: string,
  expectedKid: string,
  expectedRawPublicKeyBase64Url: string,
): NativeAegisResult {
  if (!isRecord(envelope)) return { ok: false, reason: "invalid_envelope" };
  if (
    envelope.alg !== "Ed25519"
    || envelope.canon !== "RFC8785-JCS"
    || !isRecord(envelope.payload)
    || typeof envelope.payload_digest !== "string"
    || typeof envelope.signature_b64url !== "string"
  ) {
    return { ok: false, reason: "invalid_envelope" };
  }

  if (
    envelope.payload.signer_role !== expectedRole
    || envelope.payload.signer_kid !== expectedKid
  ) {
    return { ok: false, reason: "signer_role_mismatch" };
  }

  if (!verifyDigest(envelope.payload, envelope.payload_digest)) {
    return { ok: false, reason: "payload_digest_mismatch" };
  }

  try {
    const key = publicKeyFromRawBase64Url(expectedRawPublicKeyBase64Url);
    const signature = Buffer.from(envelope.signature_b64url, "base64url");
    return verify(null, jcsCanonicalBytes(envelope.payload), key, signature)
      ? { ok: true }
      : { ok: false, reason: "invalid_signature" };
  } catch {
    return { ok: false, reason: "invalid_signature" };
  }
}

export function validateAegisNativePolicy(vector: unknown): NativeAegisResult {
  if (!isRecord(vector)
    || !isRecord(vector.outbound_request)
    || !isRecord(vector.downstream_receipt)
    || !isRecord(vector.downstream_receipt.payload)
    || !isRecord(vector.host_forensic_bundle)
    || !isRecord(vector.host_forensic_bundle.payload)) {
    return { ok: false, reason: "invalid_vector" };
  }

  const issuedAt = vector.outbound_request.issued_at_unix;
  const executedAt = vector.downstream_receipt.payload.executed_at_unix;
  const sealedAt = vector.host_forensic_bundle.payload.sealed_at_unix;

  if (
    !Number.isSafeInteger(issuedAt)
    || !Number.isSafeInteger(executedAt)
    || !Number.isSafeInteger(sealedAt)
  ) {
    return { ok: false, reason: "invalid_aegis_timestamp" };
  }

  if ((issuedAt as number) > (executedAt as number)
    || (executedAt as number) > (sealedAt as number)) {
    return { ok: false, reason: "aegis_timestamp_order_mismatch" };
  }

  const hostPayload = vector.host_forensic_bundle.payload;
  if (
    hostPayload.final_status === "COMMIT_VERIFIED"
    && hostPayload.biba_watermarked_low !== false
  ) {
    return { ok: false, reason: "aegis_commit_verified_requires_clean_biba_watermark" };
  }

  return { ok: true };
}

export function verifyAegisCrossRuntimeVector(vector: unknown): NativeAegisResult {
  if (!isRecord(vector)
    || !isRecord(vector.public_keys)
    || !isRecord(vector.outbound_request)
    || !isRecord(vector.downstream_receipt)
    || !isRecord(vector.host_forensic_bundle)) {
    return { ok: false, reason: "invalid_vector" };
  }

  const downstreamKey = vector.public_keys.downstream_mcp_executor;
  const hostKey = vector.public_keys.host_vault_broker;
  if (!isRecord(downstreamKey) || !isRecord(hostKey)) {
    return { ok: false, reason: "invalid_key_set" };
  }

  if (!verifyDigest(vector.outbound_request, vector.request_digest)) {
    return { ok: false, reason: "request_digest_mismatch" };
  }

  const downstream = verifyNativeAegisEnvelope(
    vector.downstream_receipt,
    "downstream_mcp_executor",
    String(downstreamKey.kid),
    String(downstreamKey.raw_b64url),
  );
  if (!downstream.ok) return downstream;

  if (!verifyDigest(vector.downstream_receipt, vector.downstream_receipt_digest)) {
    return { ok: false, reason: "downstream_receipt_digest_mismatch" };
  }

  const downstreamPayload = vector.downstream_receipt.payload;
  const hostPayload = vector.host_forensic_bundle.payload;
  if (!isRecord(downstreamPayload) || !isRecord(hostPayload)) {
    return { ok: false, reason: "invalid_payload" };
  }

  for (const field of ["attempt_id", "trace_id", "tenant_id", "request_digest"] as const) {
    if (
      downstreamPayload[field] !== vector.outbound_request[field === "request_digest" ? "request_digest" : field]
      && field !== "request_digest"
    ) {
      return { ok: false, reason: `downstream_binding_mismatch:${field}` };
    }
  }
  if (downstreamPayload.request_digest !== vector.request_digest) {
    return { ok: false, reason: "downstream_binding_mismatch:request_digest" };
  }

  const host = verifyNativeAegisEnvelope(
    vector.host_forensic_bundle,
    "host_vault_broker",
    String(hostKey.kid),
    String(hostKey.raw_b64url),
  );
  if (!host.ok) return host;

  if (!verifyDigest(vector.host_forensic_bundle, vector.host_forensic_bundle_digest)) {
    return { ok: false, reason: "host_forensic_bundle_digest_mismatch" };
  }

  if (
    hostPayload.attempt_id !== downstreamPayload.attempt_id
    || hostPayload.trace_id !== downstreamPayload.trace_id
    || hostPayload.tenant_id !== downstreamPayload.tenant_id
    || hostPayload.request_digest !== vector.request_digest
  ) {
    return { ok: false, reason: "host_binding_mismatch" };
  }

  if (hostPayload.downstream_receipt_digest !== vector.downstream_receipt_digest) {
    return { ok: false, reason: "downstream_chain_binding_mismatch" };
  }

  const nativePolicy = validateAegisNativePolicy(vector);
  if (!nativePolicy.ok) return nativePolicy;

  return { ok: true };
}

export function loadFixture(): JsonRecord {
  const parsed: unknown = JSON.parse(readFileSync(FIXTURE_PATH, "utf8"));
  if (!isRecord(parsed)) throw new TypeError("Aegis fixture root must be an object");
  return parsed;
}

function expect(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function main(): void {
  const vector = loadFixture();
  const result = verifyAegisCrossRuntimeVector(vector);
  expect(result.ok, `fixture failed: ${result.ok ? "" : result.reason}`);

  const keys = vector.public_keys as JsonRecord;
  const downstreamKey = keys.downstream_mcp_executor as JsonRecord;
  const hostKey = keys.host_vault_broker as JsonRecord;

  const downstreamAsHost = verifyNativeAegisEnvelope(
    vector.downstream_receipt,
    "host_vault_broker",
    String(hostKey.kid),
    String(hostKey.raw_b64url),
  );
  expect(
    !downstreamAsHost.ok && downstreamAsHost.reason === "signer_role_mismatch",
    "downstream receipt unexpectedly satisfied the host role",
  );

  const hostAsDownstream = verifyNativeAegisEnvelope(
    vector.host_forensic_bundle,
    "downstream_mcp_executor",
    String(downstreamKey.kid),
    String(downstreamKey.raw_b64url),
  );
  expect(
    !hostAsDownstream.ok && hostAsDownstream.reason === "signer_role_mismatch",
    "host bundle unexpectedly satisfied the downstream role",
  );

  console.log("PASS BoundaryAttest TypeScript JCS reproduces the Python request/payload/envelope digests");
  console.log("PASS downstream Ed25519 signature verifies under independently expected downstream key");
  console.log("PASS host Ed25519 signature verifies under independently expected host key");
  console.log("PASS host bundle binds the exact downstream receipt digest and execution attempt");
  console.log("PASS opposite-role verification fails before a valid signature can satisfy the wrong actor role");
  console.log("PASS Aegis native policy enforces issued_at <= executed_at <= sealed_at");
  console.log("PASS Aegis COMMIT_VERIFIED requires biba_watermarked_low=false");
  console.log("LIMIT Aegis keeps its native envelope; these policy checks remain Aegis-owned adapter semantics, not BoundaryAttest core");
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
