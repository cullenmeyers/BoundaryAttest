import assert from "node:assert/strict";
import { test } from "node:test";
import {
  loadFixture,
  validateAegisNativePolicy,
  verifyAegisCrossRuntimeVector,
  verifyNativeAegisEnvelope,
} from "../examples/aegis-native-interop-v0.1/verify.js";

test("Aegis Python JCS vector verifies byte-exactly with BoundaryAttest TypeScript primitives", () => {
  const vector = loadFixture();
  assert.deepEqual(verifyAegisCrossRuntimeVector(vector), { ok: true });
});

test("downstream native receipt cannot satisfy the host role", () => {
  const vector = loadFixture();
  const keys = vector.public_keys as Record<string, Record<string, unknown>>;
  assert.deepEqual(
    verifyNativeAegisEnvelope(
      vector.downstream_receipt,
      "host_vault_broker",
      String(keys.host_vault_broker.kid),
      String(keys.host_vault_broker.raw_b64url),
    ),
    { ok: false, reason: "signer_role_mismatch" },
  );
});

test("host native bundle cannot satisfy the downstream role", () => {
  const vector = loadFixture();
  const keys = vector.public_keys as Record<string, Record<string, unknown>>;
  assert.deepEqual(
    verifyNativeAegisEnvelope(
      vector.host_forensic_bundle,
      "downstream_mcp_executor",
      String(keys.downstream_mcp_executor.kid),
      String(keys.downstream_mcp_executor.raw_b64url),
    ),
    { ok: false, reason: "signer_role_mismatch" },
  );
});

test("changed execution attempt fails the downstream signature/digest chain", () => {
  const vector = loadFixture();
  const changed = JSON.parse(JSON.stringify(vector)) as Record<string, unknown>;
  const downstream = changed.downstream_receipt as Record<string, unknown>;
  const payload = downstream.payload as Record<string, unknown>;
  payload.attempt_id = "att-jcs-20261130-002";

  const result = verifyAegisCrossRuntimeVector(changed);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "payload_digest_mismatch");
});

test("changed downstream receipt breaks the host's digest binding", () => {
  const vector = loadFixture();
  const changed = JSON.parse(JSON.stringify(vector)) as Record<string, unknown>;
  const downstream = changed.downstream_receipt as Record<string, unknown>;
  downstream.signature_b64url = String(downstream.signature_b64url).replace(/^./, "A");

  const result = verifyAegisCrossRuntimeVector(changed);
  assert.equal(result.ok, false);
});


test("Aegis native policy accepts non-decreasing issued/executed/sealed timestamps", () => {
  const vector = loadFixture();
  assert.deepEqual(validateAegisNativePolicy(vector), { ok: true });
});

test("Aegis native policy rejects execution before issuance", () => {
  const vector = loadFixture();
  const changed = JSON.parse(JSON.stringify(vector)) as Record<string, unknown>;
  const request = changed.outbound_request as Record<string, unknown>;
  const downstream = changed.downstream_receipt as Record<string, unknown>;
  const payload = downstream.payload as Record<string, unknown>;
  request.issued_at_unix = 1796085002;
  payload.executed_at_unix = 1796085001;

  assert.deepEqual(
    validateAegisNativePolicy(changed),
    { ok: false, reason: "aegis_timestamp_order_mismatch" },
  );
});

test("Aegis native policy rejects sealing before execution", () => {
  const vector = loadFixture();
  const changed = JSON.parse(JSON.stringify(vector)) as Record<string, unknown>;
  const downstream = changed.downstream_receipt as Record<string, unknown>;
  const downstreamPayload = downstream.payload as Record<string, unknown>;
  const host = changed.host_forensic_bundle as Record<string, unknown>;
  const hostPayload = host.payload as Record<string, unknown>;
  downstreamPayload.executed_at_unix = 1796085003;
  hostPayload.sealed_at_unix = 1796085002;

  assert.deepEqual(
    validateAegisNativePolicy(changed),
    { ok: false, reason: "aegis_timestamp_order_mismatch" },
  );
});

test("Aegis COMMIT_VERIFIED rejects a low Biba watermark", () => {
  const vector = loadFixture();
  const changed = JSON.parse(JSON.stringify(vector)) as Record<string, unknown>;
  const host = changed.host_forensic_bundle as Record<string, unknown>;
  const payload = host.payload as Record<string, unknown>;
  payload.final_status = "COMMIT_VERIFIED";
  payload.biba_watermarked_low = true;

  assert.deepEqual(
    validateAegisNativePolicy(changed),
    { ok: false, reason: "aegis_commit_verified_requires_clean_biba_watermark" },
  );
});
