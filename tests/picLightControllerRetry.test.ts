import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  createControllerClaim,
  createControllerReceipt,
  loadPinnedPicApproval,
  validateControllerReceipt,
  verifyPinnedPicApprovalBytes,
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
