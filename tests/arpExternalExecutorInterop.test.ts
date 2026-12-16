import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import {
  createArpExecutorClaim,
  createArpExecutorReceipt,
  loadPinnedArpRecordBytes,
  syntheticExecution,
  syntheticOutput,
  validateArpExecutorReceipt,
} from "../examples/arp-external-executor-v0.1/run.js";

function keys() {
  return generateKeyPairSync("ed25519", {
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
}

test("ARP native proposal can be bound to a distinct external executor claim", () => {
  const keyPair = keys();
  const arpRecordBytes = loadPinnedArpRecordBytes();
  const execution = syntheticExecution();
  const output = syntheticOutput();
  const claim = createArpExecutorClaim({ arpRecordBytes, execution, output });
  const receipt = createArpExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  assert.deepEqual(
    validateArpExecutorReceipt(JSON.stringify(receipt), keyPair.publicKey, {
      arpRecordBytes,
      execution,
      output,
    }),
    { ok: true },
  );
});

test("changed ARP bytes fail even when the BoundaryAttest receipt signature is valid", () => {
  const keyPair = keys();
  const arpRecordBytes = loadPinnedArpRecordBytes();
  const execution = syntheticExecution();
  const output = syntheticOutput();
  const claim = createArpExecutorClaim({ arpRecordBytes, execution, output });
  const receipt = createArpExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  const changed = Buffer.from(
    arpRecordBytes
      .toString("utf8")
      .replace("Prepare a local draft", "Prepare a changed local draft"),
    "utf8",
  );

  assert.deepEqual(
    validateArpExecutorReceipt(JSON.stringify(receipt), keyPair.publicKey, {
      arpRecordBytes: changed,
      execution,
      output,
    }),
    { ok: false, reason: "arp_artifact_digest_mismatch" },
  );
});

test("one executor observation cannot settle a different attempt for the same ARP proposal", () => {
  const keyPair = keys();
  const arpRecordBytes = loadPinnedArpRecordBytes();
  const output = syntheticOutput();
  const attemptA = syntheticExecution("attempt-A", "generation-1");
  const attemptB = syntheticExecution("attempt-B", "generation-1");
  const claim = createArpExecutorClaim({ arpRecordBytes, execution: attemptA, output });
  const receipt = createArpExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  assert.deepEqual(
    validateArpExecutorReceipt(JSON.stringify(receipt), keyPair.publicKey, {
      arpRecordBytes,
      execution: attemptB,
      output,
    }),
    { ok: false, reason: "execution_binding_mismatch" },
  );
});

test("unknown external outcome stays valid without inventing output evidence", () => {
  const keyPair = keys();
  const arpRecordBytes = loadPinnedArpRecordBytes();
  const execution = syntheticExecution("attempt-timeout", "generation-2");
  const claim = createArpExecutorClaim({ arpRecordBytes, execution, outcome: "unknown" });
  const receipt = createArpExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  assert.deepEqual(
    validateArpExecutorReceipt(JSON.stringify(receipt), keyPair.publicKey, {
      arpRecordBytes,
      execution,
    }),
    { ok: true },
  );
});

test("a valid BoundaryAttest signature does not rescue a wrong ARP action binding", () => {
  const keyPair = keys();
  const arpRecordBytes = loadPinnedArpRecordBytes();
  const execution = syntheticExecution();
  const output = syntheticOutput();
  const claim = createArpExecutorClaim({ arpRecordBytes, execution, output });
  const assertion = claim.arp_executor_assertion as Record<string, unknown>;
  assertion.action = {
    digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
    representation: "rfc8785_jcs",
  };
  const receipt = createArpExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  assert.deepEqual(
    validateArpExecutorReceipt(JSON.stringify(receipt), keyPair.publicKey, {
      arpRecordBytes,
      execution,
      output,
    }),
    { ok: false, reason: "arp_action_digest_mismatch" },
  );
});
