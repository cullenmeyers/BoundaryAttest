import assert from "node:assert/strict";
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { jcsCanonicalBytes } from "../src/jcs.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  createControllerClaim,
  createControllerReceipt,
  loadPinnedPicApproval,
  validateControllerReceipt,
  verifyPinnedPicApprovalBytes,
  verifyPicDeliveryBytes,
} from "../examples/pic-light-controller-retry-v0.1/run.js";

const PRIVATE_KEY = resolve(
  "examples",
  "interop-v0.2",
  "test-vectors",
  "test-only-private-key.pem",
);
const PUBLIC_KEY = resolve(
  "examples",
  "interop-v0.2",
  "test-vectors",
  "public-key.pem",
);
const PIC_PROPOSAL = resolve(
  "examples",
  "pic-light-controller-retry-v0.1",
  "pic-signed-flash-2s.json",
);
const PIC_OWNER_KEY = resolve(
  "examples",
  "pic-light-controller-retry-v0.1",
  "pic-owner-public-key.hex",
);

test("pinned PIC approval vector verifies and exposes stable binding fields", () => {
  const result = loadPinnedPicApproval();
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.binding.approval_id, "appr-bundle-flash-2s-v1");
  assert.equal(result.binding.tool, "light.flash");
  assert.equal(result.binding.device_id, "device-a");
  assert.equal(result.binding.duration_s, 2);
  assert.equal(result.binding.pic_attestation_sha256,
    "sha256:dedc81c6405d0c029b7bd7ed2e22fbf933463644d5e383ea363660af0601b340");
});

test("changed PIC proposal bytes fail the pinned upstream artifact binding", () => {
  const original = JSON.parse(readFileSync(PIC_PROPOSAL, "utf8")) as Record<string, unknown>;
  const action = original.action as Record<string, unknown>;
  const args = action.args as Record<string, unknown>;
  args.duration_s = 1;

  const changed = Buffer.from(`${JSON.stringify(original, null, 2)}\n`, "utf8");
  assert.deepEqual(
    verifyPinnedPicApprovalBytes(changed, readFileSync(PIC_OWNER_KEY, "utf8")),
    { ok: false, reason: "upstream_fixture_digest_mismatch" },
  );
});

test("controller execution then retry verify as two deliveries but one execution", () => {
  const pic = loadPinnedPicApproval();
  assert.equal(pic.ok, true);
  if (!pic.ok) return;

  const privateKey = readFileSync(PRIVATE_KEY, "utf8");
  const publicKey = readFileSync(PUBLIC_KEY, "utf8");

  const executionClaim = createControllerClaim({
    binding: pic.binding,
    decision: "executed",
    deliveryIndex: 1,
  });
  const executionReceipt = createControllerReceipt(executionClaim, privateKey);

  assert.deepEqual(
    validateControllerReceipt(JSON.stringify(executionReceipt), publicKey, {
      binding: pic.binding,
      decision: "executed",
      deliveryIndex: 1,
    }),
    { ok: true },
  );

  const retryClaim = createControllerClaim({
    binding: pic.binding,
    decision: "retry_recognized",
    deliveryIndex: 2,
    priorReceipt: executionReceipt,
  });
  const retryReceipt = createControllerReceipt(retryClaim, privateKey);

  assert.deepEqual(
    validateControllerReceipt(JSON.stringify(retryReceipt), publicKey, {
      binding: pic.binding,
      decision: "retry_recognized",
      deliveryIndex: 2,
      priorReceipt: executionReceipt,
    }),
    { ok: true },
  );

  const executionObservation = executionClaim.controller_observation as Record<string, unknown>;
  const retryObservation = retryClaim.controller_observation as Record<string, unknown>;
  assert.equal(
    Number(executionObservation.execution_count_delta)
      + Number(retryObservation.execution_count_delta),
    1,
  );
});

test("retry must bind the exact prior controller receipt", () => {
  const pic = loadPinnedPicApproval();
  assert.equal(pic.ok, true);
  if (!pic.ok) return;

  const privateKey = readFileSync(PRIVATE_KEY, "utf8");
  const publicKey = readFileSync(PUBLIC_KEY, "utf8");

  const executionReceipt = createControllerReceipt(
    createControllerClaim({
      binding: pic.binding,
      decision: "executed",
      deliveryIndex: 1,
    }),
    privateKey,
  );

  const retryClaim = createControllerClaim({
    binding: pic.binding,
    decision: "retry_recognized",
    deliveryIndex: 2,
    priorReceipt: executionReceipt,
  });
  const observation = retryClaim.controller_observation as Record<string, unknown>;
  const prior = observation.prior_controller_receipt as Record<string, unknown>;
  prior.digest = `sha256:${"0".repeat(64)}`;

  const retryReceipt = createControllerReceipt(retryClaim, privateKey);
  assert.deepEqual(
    validateControllerReceipt(JSON.stringify(retryReceipt), publicKey, {
      binding: pic.binding,
      decision: "retry_recognized",
      deliveryIndex: 2,
      priorReceipt: executionReceipt,
    }),
    { ok: false, reason: "prior_controller_receipt_binding_mismatch" },
  );
});

test("retry cannot claim another execution", () => {
  const pic = loadPinnedPicApproval();
  assert.equal(pic.ok, true);
  if (!pic.ok) return;

  const privateKey = readFileSync(PRIVATE_KEY, "utf8");
  const publicKey = readFileSync(PUBLIC_KEY, "utf8");

  const executionReceipt = createControllerReceipt(
    createControllerClaim({
      binding: pic.binding,
      decision: "executed",
      deliveryIndex: 1,
    }),
    privateKey,
  );

  const retryClaim = createControllerClaim({
    binding: pic.binding,
    decision: "retry_recognized",
    deliveryIndex: 2,
    priorReceipt: executionReceipt,
  });
  const observation = retryClaim.controller_observation as Record<string, unknown>;
  observation.execution_count_delta = 1;

  const retryReceipt = createControllerReceipt(retryClaim, privateKey);
  assert.deepEqual(
    validateControllerReceipt(JSON.stringify(retryReceipt), publicKey, {
      binding: pic.binding,
      decision: "retry_recognized",
      deliveryIndex: 2,
      priorReceipt: executionReceipt,
    }),
    { ok: false, reason: "retry_must_not_claim_execution" },
  );
});


test("controller observation device must match the PIC-approved device", () => {
  const pic = loadPinnedPicApproval();
  assert.equal(pic.ok, true);
  if (!pic.ok) return;

  const privateKey = readFileSync(PRIVATE_KEY, "utf8");
  const publicKey = readFileSync(PUBLIC_KEY, "utf8");

  const executionClaim = createControllerClaim({
    binding: pic.binding,
    decision: "executed",
    deliveryIndex: 1,
  });
  const observation = executionClaim.controller_observation as Record<string, unknown>;
  const controller = observation.controller as Record<string, unknown>;
  controller.device_id = "device-b";

  const receipt = createControllerReceipt(executionClaim, privateKey);
  assert.deepEqual(
    validateControllerReceipt(JSON.stringify(receipt), publicKey, {
      binding: pic.binding,
      decision: "executed",
      deliveryIndex: 1,
    }),
    { ok: false, reason: "controller_device_mismatch" },
  );
});

test("retry revalidates the full prior execution semantics", () => {
  const pic = loadPinnedPicApproval();
  assert.equal(pic.ok, true);
  if (!pic.ok) return;

  const privateKey = readFileSync(PRIVATE_KEY, "utf8");
  const publicKey = readFileSync(PUBLIC_KEY, "utf8");

  const malformedExecutionClaim = createControllerClaim({
    binding: pic.binding,
    decision: "executed",
    deliveryIndex: 1,
  });
  const malformedObservation =
    malformedExecutionClaim.controller_observation as Record<string, unknown>;
  malformedObservation.execution_count_delta = 0;

  const malformedExecutionReceipt = createControllerReceipt(
    malformedExecutionClaim,
    privateKey,
  );

  const retryClaim = createControllerClaim({
    binding: pic.binding,
    decision: "retry_recognized",
    deliveryIndex: 2,
    priorReceipt: malformedExecutionReceipt,
  });
  const retryReceipt = createControllerReceipt(retryClaim, privateKey);

  assert.deepEqual(
    validateControllerReceipt(JSON.stringify(retryReceipt), publicKey, {
      binding: pic.binding,
      decision: "retry_recognized",
      deliveryIndex: 2,
      priorReceipt: malformedExecutionReceipt,
    }),
    { ok: false, reason: "prior_executed_must_claim_one_execution" },
  );
});

type Proposal = Record<string, unknown> & {
  evidence: Array<{ payload: string; signature: string }>;
};

// RFC 8032 §7.1 test vector 3, published in the PIC interop bundle README.
// This is publicly known test material, never a real owner credential.
const TEST_OWNER_SEED = "c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7";
const testOwnerKey = createPrivateKey({
  key: Buffer.from("302e020100300506032b657004220420" + TEST_OWNER_SEED, "hex"),
  format: "der",
  type: "pkcs8",
});

function proposal(): Proposal {
  return JSON.parse(readFileSync(PIC_PROPOSAL, "utf8")) as Proposal;
}

function reSignedExpiry(ownerKey = testOwnerKey, expiresAt = "2031-01-01T00:00:00+00:00"): Buffer {
  const next = proposal();
  const evidence = next.evidence[0];
  const attestation = JSON.parse(evidence.payload) as Record<string, unknown>;
  attestation.expires_at = expiresAt;
  const signedBytes = jcsCanonicalBytes(attestation);
  evidence.payload = signedBytes.toString("utf8");
  evidence.signature = sign(null, signedBytes, ownerKey).toString("base64");
  return Buffer.from(JSON.stringify(next), "utf8");
}

test("reserialized delivery binds the same native signed approval without copying the upstream raw pin", () => {
  const original = loadPinnedPicApproval();
  assert.ok(original.ok);
  const ownerKey = readFileSync(PIC_OWNER_KEY, "utf8").trim();
  const raw = Buffer.from(JSON.stringify(proposal()), "utf8");
  assert.deepEqual(verifyPinnedPicApprovalBytes(raw, ownerKey),
    { ok: false, reason: "upstream_fixture_digest_mismatch" });
  const retry = verifyPicDeliveryBytes(raw, ownerKey);
  assert.ok(retry.ok);
  assert.notEqual(retry.binding.proposal_sha256, original.binding.proposal_sha256);
  assert.notEqual(retry.binding.proposal_bytes, original.binding.proposal_bytes);
  assert.equal(retry.binding.upstream_git_blob_sha, null);
  assert.equal(retry.binding.pic_attestation_sha256, original.binding.pic_attestation_sha256);
  assert.equal(retry.binding.owner_public_key_sha256, original.binding.owner_public_key_sha256);
  const source = proposal();
  assert.equal(Buffer.byteLength(source.evidence[0].payload, "utf8"), 399);
  assert.equal((JSON.parse(raw.toString("utf8")) as Proposal).evidence[0].signature,
    source.evidence[0].signature);

  const controllerPrivate = readFileSync(PRIVATE_KEY, "utf8");
  const controllerPublic = readFileSync(PUBLIC_KEY, "utf8");
  const priorReceipt = createControllerReceipt(createControllerClaim({
    binding: original.binding, decision: "executed", deliveryIndex: 1,
  }), controllerPrivate);
  const expected = {
    binding: retry.binding, priorBinding: original.binding, priorReceipt,
    deliveryIndex: 2, decision: "retry_recognized" as const,
  };
  const claim = createControllerClaim(expected);
  const receipt = createControllerReceipt(claim, controllerPrivate);
  assert.deepEqual(validateControllerReceipt(JSON.stringify(receipt), controllerPublic, expected), { ok: true });
  assert.deepEqual(validateControllerReceipt(JSON.stringify(receipt), controllerPublic,
    { ...expected, priorBinding: undefined }), { ok: false, reason: "prior_pic_proposal_binding_mismatch" });

  const mislabeled = { ...expected, decision: "different_signed_approval" as const };
  const wrongReceipt = createControllerReceipt(createControllerClaim(mislabeled), controllerPrivate);
  assert.deepEqual(validateControllerReceipt(JSON.stringify(wrongReceipt), controllerPublic, mislabeled),
    { ok: false, reason: "approval_identity_decision_mismatch" });
});

test("same approval ID and args with re-signed expiry is distinct, not a retry or new execution", () => {
  const original = loadPinnedPicApproval();
  assert.ok(original.ok);
  const ownerKey = readFileSync(PIC_OWNER_KEY, "utf8").trim();
  const exported = createPublicKey(testOwnerKey).export({ format: "der", type: "spki" });
  assert.equal(exported.subarray(-32).toString("hex"), ownerKey);
  const raw = reSignedExpiry();
  const next = verifyPicDeliveryBytes(raw, ownerKey);
  assert.ok(next.ok);
  assert.equal(next.binding.approval_id, original.binding.approval_id);
  assert.equal(next.binding.pic_args_digest, original.binding.pic_args_digest);
  assert.equal(next.binding.owner_public_key_sha256, original.binding.owner_public_key_sha256);
  assert.notEqual(next.binding.pic_attestation_sha256, original.binding.pic_attestation_sha256);
  assert.notEqual(next.binding.proposal_sha256, original.binding.proposal_sha256);
  assert.equal(next.binding.upstream_git_blob_sha, null);
  assert.notEqual((JSON.parse(raw.toString("utf8")) as Proposal).evidence[0].signature,
    proposal().evidence[0].signature);

  const controllerPrivate = readFileSync(PRIVATE_KEY, "utf8");
  const controllerPublic = readFileSync(PUBLIC_KEY, "utf8");
  const priorReceipt = createControllerReceipt(createControllerClaim({
    binding: original.binding, decision: "executed", deliveryIndex: 1,
  }), controllerPrivate);
  const expected = {
    binding: next.binding, priorBinding: original.binding, priorReceipt,
    deliveryIndex: 2, decision: "different_signed_approval" as const,
  };
  const claim = createControllerClaim(expected);
  const observation = claim.controller_observation as Record<string, unknown>;
  assert.equal(observation.execution_count_delta, 0);
  assert.equal(Object.hasOwn(observation, "observed_call"), false);
  const receipt = createControllerReceipt(claim, controllerPrivate);
  assert.deepEqual(validateControllerReceipt(JSON.stringify(receipt), controllerPublic, expected), { ok: true });

  const asRetry = { ...expected, decision: "retry_recognized" as const };
  const wrong = createControllerReceipt(createControllerClaim(asRetry), controllerPrivate);
  assert.deepEqual(validateControllerReceipt(JSON.stringify(wrong), controllerPublic, asRetry),
    { ok: false, reason: "approval_identity_decision_mismatch" });
  const asExecuted = { binding: next.binding, decision: "executed" as const, deliveryIndex: 2 };
  const secondExecution = createControllerReceipt(createControllerClaim(asExecuted), controllerPrivate);
  assert.deepEqual(validateControllerReceipt(JSON.stringify(secondExecution), controllerPublic, asExecuted),
    { ok: false, reason: "fixture_execution_requires_first_delivery" });
  observation.execution_count_delta = 1;
  const falseDelta = createControllerReceipt(claim, controllerPrivate);
  assert.deepEqual(validateControllerReceipt(JSON.stringify(falseDelta), controllerPublic, expected),
    { ok: false, reason: "different_approval_must_not_claim_execution" });
});

test("delivery verifier rejects changed unsigned arguments, unsigned expiry change, ambiguous encoding and wrong key", () => {
  const ownerKey = readFileSync(PIC_OWNER_KEY, "utf8").trim();
  const changedArgs = proposal();
  const action = changedArgs.action as Record<string, unknown>;
  (action.args as Record<string, unknown>).duration_s = 1;
  assert.deepEqual(verifyPicDeliveryBytes(Buffer.from(JSON.stringify(changedArgs)), ownerKey),
    { ok: false, reason: "pic_args_digest_mismatch" });
  const changedExpiry = proposal();
  const attestation = JSON.parse(changedExpiry.evidence[0].payload) as Record<string, unknown>;
  attestation.expires_at = "2031-01-01T00:00:00+00:00";
  changedExpiry.evidence[0].payload = jcsCanonicalBytes(attestation).toString("utf8");
  assert.deepEqual(verifyPicDeliveryBytes(Buffer.from(JSON.stringify(changedExpiry)), ownerKey),
    { ok: false, reason: "invalid_pic_owner_signature" });
  const duplicated = JSON.stringify(proposal()).replace('{"protocol":', '{"protocol":"PIC/1.0","protocol":');
  assert.deepEqual(verifyPicDeliveryBytes(Buffer.from(duplicated), ownerKey),
    { ok: false, reason: "unsupported_pic_fixture_encoding" });
  assert.deepEqual(verifyPicDeliveryBytes(reSignedExpiry(), "00".repeat(32)),
    { ok: false, reason: "invalid_pic_owner_signature" });
  assert.deepEqual(verifyPicDeliveryBytes(reSignedExpiry(testOwnerKey, "2026-01-01T00:00:00+00:00"), ownerKey),
    { ok: false, reason: "pic_attestation_expired_at_reference_instant" });
});

test("correctly signed controller receipt cannot substitute attestation digest or owner-key fingerprint", () => {
  const original = loadPinnedPicApproval();
  assert.ok(original.ok);
  const controllerPrivate = readFileSync(PRIVATE_KEY, "utf8");
  const controllerPublic = readFileSync(PUBLIC_KEY, "utf8");
  const expected = { binding: original.binding, decision: "executed" as const, deliveryIndex: 1 };
  for (const [field, reason] of [
    ["attestation_sha256", "pic_attestation_digest_mismatch"],
    ["owner_public_key_sha256", "pic_owner_public_key_digest_mismatch"],
  ]) {
    const claim = createControllerClaim(expected);
    const native = (claim.controller_observation as Record<string, unknown>).pic_approval as Record<string, unknown>;
    native[field] = "sha256:" + "0".repeat(64);
    const receipt = createControllerReceipt(claim, controllerPrivate);
    assert.deepEqual(validateControllerReceipt(JSON.stringify(receipt), controllerPublic, expected), { ok: false, reason });
  }
});

test("matching owner key label is not proof that two approvals use the same verified key", () => {
  const original = loadPinnedPicApproval();
  assert.ok(original.ok);
  const otherOwner = generateKeyPairSync("ed25519");
  const otherPublic = otherOwner.publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
  const next = verifyPicDeliveryBytes(reSignedExpiry(otherOwner.privateKey), otherPublic);
  assert.ok(next.ok);
  assert.equal(next.binding.owner_key_id, original.binding.owner_key_id);
  assert.notEqual(next.binding.owner_public_key_sha256, original.binding.owner_public_key_sha256);
  const controllerPrivate = readFileSync(PRIVATE_KEY, "utf8");
  const controllerPublic = readFileSync(PUBLIC_KEY, "utf8");
  const priorReceipt = createControllerReceipt(createControllerClaim({
    binding: original.binding, decision: "executed", deliveryIndex: 1,
  }), controllerPrivate);
  const expected = { binding: next.binding, priorBinding: original.binding, priorReceipt,
    deliveryIndex: 2, decision: "different_signed_approval" as const };
  const receipt = createControllerReceipt(createControllerClaim(expected), controllerPrivate);
  assert.deepEqual(validateControllerReceipt(JSON.stringify(receipt), controllerPublic, expected),
    { ok: false, reason: "prior_approval_context_mismatch" });
});

test("fixture refuses a re-spaced attestation payload despite the unchanged canonical message and valid owner signature", () => {
  const ownerKey = readFileSync(PIC_OWNER_KEY, "utf8").trim();
  const ownerPublic = createPublicKey(testOwnerKey);
  assert.equal(ownerPublic.export({ format: "der", type: "spki" }).subarray(-32).toString("hex"), ownerKey);
  const next = proposal();
  const evidence = next.evidence[0];
  const originalPayload = evidence.payload;
  const originalSignature = evidence.signature;
  const attestation = JSON.parse(originalPayload) as Record<string, unknown>;
  evidence.payload = JSON.stringify(attestation, null, 2);
  assert.notEqual(evidence.payload, originalPayload);
  const canonical = jcsCanonicalBytes(JSON.parse(evidence.payload));
  assert.deepEqual(canonical, Buffer.from(originalPayload, "utf8"));
  assert.equal(evidence.signature, originalSignature);
  assert.ok(verify(null, canonical, ownerPublic, Buffer.from(originalSignature, "base64")));
  assert.deepEqual(verifyPicDeliveryBytes(Buffer.from(JSON.stringify(next)), ownerKey),
    { ok: false, reason: "unsupported_pic_fixture_attestation_encoding" });
});

test("fixture refuses changed arguments re-signed by the same owner under the same approval ID", () => {
  const ownerKey = readFileSync(PIC_OWNER_KEY, "utf8").trim();
  const ownerPublic = createPublicKey(testOwnerKey);
  assert.equal(ownerPublic.export({ format: "der", type: "spki" }).subarray(-32).toString("hex"), ownerKey);
  const next = proposal();
  const action = next.action as Record<string, unknown>;
  const args = action.args as Record<string, unknown>;
  const approvalId = args.approval_id;
  const evidence = next.evidence[0];
  const attestation = JSON.parse(evidence.payload) as Record<string, unknown>;
  const originalArgsDigest = attestation.args_digest;
  const originalSignature = evidence.signature;
  args.duration_s = 1;
  const intent = "Flash device-a for 1 second per owner approval appr-bundle-flash-2s-v1.";
  next.intent = intent;
  attestation.args_digest = createHash("sha256").update(jcsCanonicalBytes(args)).digest("hex");
  attestation.intent_digest = createHash("sha256").update(intent, "utf8").digest("hex");
  const canonical = jcsCanonicalBytes(attestation);
  evidence.payload = canonical.toString("utf8");
  evidence.signature = sign(null, canonical, testOwnerKey).toString("base64");
  assert.equal(args.approval_id, approvalId);
  assert.notEqual(attestation.args_digest, originalArgsDigest);
  assert.notEqual(evidence.signature, originalSignature);
  assert.ok(verify(null, canonical, ownerPublic, Buffer.from(evidence.signature, "base64")));
  assert.deepEqual(verifyPicDeliveryBytes(Buffer.from(JSON.stringify(next)), ownerKey),
    { ok: false, reason: "unsupported_pic_fixture_variant" });
});
