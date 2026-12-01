import assert from "node:assert/strict";
import { test } from "node:test";
import {
  loadFixture,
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
