import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import {
  createAcknowledgmentClaim,
  createExecutorClaim,
  createExecutorReceipt,
  syntheticAcknowledgment,
  syntheticExecution,
  syntheticGrant,
  syntheticInput,
  syntheticOutput,
  validateExecutorAcknowledgmentReceipt,
  validateGrantexExecutorReceipt,
} from "../examples/grantex-external-executor-v0.1/run.js";

function keys() {
  return generateKeyPairSync("ed25519", {
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
}

test("Grantex external-executor profile verifies distinct executor claim", () => {
  const keyPair = keys();
  const grant = syntheticGrant();
  const input = syntheticInput();
  const output = syntheticOutput();
  const execution = syntheticExecution();
  const claim = createExecutorClaim({ grant, input, output, execution });
  const receipt = createExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  assert.deepEqual(
    validateGrantexExecutorReceipt(JSON.stringify(receipt), keyPair.publicKey, {
      grant,
      input,
      output,
      execution,
    }),
    { ok: true },
  );
});

test("same output bytes do not let an old observation settle a different attempt", () => {
  const keyPair = keys();
  const grant = syntheticGrant();
  const input = syntheticInput();
  const output = syntheticOutput();
  const attemptA = syntheticExecution("attempt-A", "generation-1");
  const attemptB = syntheticExecution("attempt-B", "generation-1");

  const claimA = createExecutorClaim({ grant, input, output, execution: attemptA });
  const receiptA = createExecutorReceipt(claimA, keyPair.privateKey, keyPair.publicKey);

  assert.deepEqual(
    validateGrantexExecutorReceipt(JSON.stringify(receiptA), keyPair.publicKey, {
      grant,
      input,
      output,
      execution: attemptB,
    }),
    { ok: false, reason: "execution_binding_mismatch" },
  );

  const claimB = createExecutorClaim({ grant, input, output, execution: attemptB });
  const receiptB = createExecutorReceipt(claimB, keyPair.privateKey, keyPair.publicKey);

  assert.deepEqual(
    validateGrantexExecutorReceipt(JSON.stringify(receiptB), keyPair.publicKey, {
      grant,
      input,
      output,
      execution: attemptB,
    }),
    { ok: true },
  );
});

test("one single-attempt observation cannot settle two concurrent attempts", () => {
  const keyPair = keys();
  const grant = syntheticGrant();
  const input = syntheticInput();
  const output = syntheticOutput();
  const attemptA = syntheticExecution("attempt-concurrent-A", "generation-9");
  const attemptB = syntheticExecution("attempt-concurrent-B", "generation-9");

  const claim = createExecutorClaim({ grant, input, output, execution: attemptA });
  const receipt = createExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);
  const receiptText = JSON.stringify(receipt);

  assert.deepEqual(
    validateGrantexExecutorReceipt(receiptText, keyPair.publicKey, {
      grant,
      input,
      output,
      execution: attemptA,
    }),
    { ok: true },
  );
  assert.deepEqual(
    validateGrantexExecutorReceipt(receiptText, keyPair.publicKey, {
      grant,
      input,
      output,
      execution: attemptB,
    }),
    { ok: false, reason: "execution_binding_mismatch" },
  );
});

test("same settled attempt may be redelivered idempotently", () => {
  const keyPair = keys();
  const grant = syntheticGrant();
  const input = syntheticInput();
  const output = syntheticOutput();
  const execution = syntheticExecution("attempt-idempotent", "generation-2");
  const claim = createExecutorClaim({ grant, input, output, execution });
  const receipt = createExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);
  const receiptText = JSON.stringify(receipt);
  const expected = { grant, input, output, execution };

  assert.deepEqual(
    validateGrantexExecutorReceipt(receiptText, keyPair.publicKey, expected),
    { ok: true },
  );
  assert.deepEqual(
    validateGrantexExecutorReceipt(receiptText, keyPair.publicKey, expected),
    { ok: true },
  );
});

test("generation discriminator prevents stale same-identity observation after resume", () => {
  const keyPair = keys();
  const grant = syntheticGrant();
  const input = syntheticInput();
  const output = syntheticOutput();
  const oldGeneration = syntheticExecution("worker-session-1", "generation-1");
  const resumedGeneration = syntheticExecution("worker-session-1", "generation-2");

  const claim = createExecutorClaim({ grant, input, output, execution: oldGeneration });
  const receipt = createExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  assert.deepEqual(
    validateGrantexExecutorReceipt(JSON.stringify(receipt), keyPair.publicKey, {
      grant,
      input,
      output,
      execution: resumedGeneration,
    }),
    { ok: false, reason: "execution_binding_mismatch" },
  );
});

test("Grantex external-executor profile rejects changed grant under a valid receipt signature", () => {
  const keyPair = keys();
  const grant = syntheticGrant();
  const input = syntheticInput();
  const output = syntheticOutput();
  const execution = syntheticExecution();
  const claim = createExecutorClaim({ grant, input, output, execution });
  const receipt = createExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  const changedGrant = { ...grant, audience: "https://different-executor.example" };

  assert.deepEqual(
    validateGrantexExecutorReceipt(JSON.stringify(receipt), keyPair.publicKey, {
      grant: changedGrant,
      input,
      output,
      execution,
    }),
    { ok: false, reason: "grant_digest_mismatch" },
  );
});

test("Grantex external-executor profile allows unknown timeout without output claim", () => {
  const keyPair = keys();
  const grant = syntheticGrant();
  const input = syntheticInput();
  const execution = syntheticExecution();
  const claim = createExecutorClaim({ grant, input, execution, outcome: "unknown" });
  const receipt = createExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  assert.deepEqual(
    validateGrantexExecutorReceipt(JSON.stringify(receipt), keyPair.publicKey, {
      grant,
      input,
      execution,
    }),
    { ok: true },
  );
});

test("later acknowledgment is separate from and bound to the original unknown receipt", () => {
  const keyPair = keys();
  const grant = syntheticGrant();
  const input = syntheticInput();
  const execution = syntheticExecution("attempt-timeout", "generation-3");
  const timeoutClaim = createExecutorClaim({ grant, input, execution, outcome: "unknown" });
  const timeoutReceipt = createExecutorReceipt(timeoutClaim, keyPair.privateKey, keyPair.publicKey);
  const acknowledgment = syntheticAcknowledgment();

  const acknowledgmentClaim = createAcknowledgmentClaim({
    priorReceipt: timeoutReceipt,
    execution,
    acknowledgment,
  });
  const acknowledgmentReceipt = createExecutorReceipt(
    acknowledgmentClaim,
    keyPair.privateKey,
    keyPair.publicKey,
  );

  assert.deepEqual(
    validateExecutorAcknowledgmentReceipt(
      JSON.stringify(acknowledgmentReceipt),
      keyPair.publicKey,
      { priorReceipt: timeoutReceipt, execution, acknowledgment },
    ),
    { ok: true },
  );

  assert.equal(
    (timeoutClaim.executor_assertion as Record<string, unknown>).outcome,
    "unknown",
  );
});

test("later acknowledgment cannot be attached to a different attempt", () => {
  const keyPair = keys();
  const grant = syntheticGrant();
  const input = syntheticInput();
  const attemptA = syntheticExecution("attempt-A", "generation-4");
  const attemptB = syntheticExecution("attempt-B", "generation-4");
  const timeoutClaim = createExecutorClaim({ grant, input, execution: attemptA, outcome: "unknown" });
  const timeoutReceipt = createExecutorReceipt(timeoutClaim, keyPair.privateKey, keyPair.publicKey);
  const acknowledgment = syntheticAcknowledgment();
  const acknowledgmentClaim = createAcknowledgmentClaim({
    priorReceipt: timeoutReceipt,
    execution: attemptA,
    acknowledgment,
  });
  const acknowledgmentReceipt = createExecutorReceipt(
    acknowledgmentClaim,
    keyPair.privateKey,
    keyPair.publicKey,
  );

  assert.deepEqual(
    validateExecutorAcknowledgmentReceipt(
      JSON.stringify(acknowledgmentReceipt),
      keyPair.publicKey,
      { priorReceipt: timeoutReceipt, execution: attemptB, acknowledgment },
    ),
    { ok: false, reason: "execution_binding_mismatch" },
  );
});

test("Grantex external-executor profile rejects embedded grant tokens even when correctly signed", () => {
  const keyPair = keys();
  const grant = syntheticGrant();
  const input = syntheticInput();
  const output = syntheticOutput();
  const execution = syntheticExecution();
  const claim = createExecutorClaim({ grant, input, output, execution });
  const assertion = claim.executor_assertion as Record<string, unknown>;
  const grantRef = assertion.grant as Record<string, unknown>;
  grantRef.token = "must-not-travel";

  const receipt = createExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  assert.deepEqual(
    validateGrantexExecutorReceipt(JSON.stringify(receipt), keyPair.publicKey, {
      grant,
      input,
      output,
      execution,
    }),
    { ok: false, reason: "grant_reference_must_not_include_token" },
  );
});
