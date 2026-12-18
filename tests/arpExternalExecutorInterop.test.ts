import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  createArpExecutorClaim,
  createArpExecutorReceipt,
  inspectArpExecutorReceiptLayers,
  loadPinnedArpRecordBytes,
  validateArpExecutorReceipt,
} from "../examples/arp-external-executor-v0.1/run.js";

type JsonRecord = Record<string, unknown>;

function keys() {
  return generateKeyPairSync("ed25519", {
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
}

function nativeExpected(): Record<string, { tier1: boolean; failed_step: number | null; tier2: string | null }> {
  const path = resolve(
    "examples",
    "arp-external-executor-v0.1",
    "native",
    "expected-native-arp.json",
  );
  return JSON.parse(readFileSync(path, "utf8")).cases;
}

const V01_EXECUTION: JsonRecord = {
  attempt_id: "attempt-v01-A",
  generation: "generation-v01-1",
};
const V01_OUTPUT: JsonRecord = {
  executor_request_id: "req-v01-001",
  observed_state: "completed",
};

const V05_EXECUTION: JsonRecord = {
  attempt_id: "attempt-v05-A",
  generation: "generation-v05-1",
};
const V05_OUTPUT: JsonRecord = {
  executor_request_id: "req-v05-001",
  observed_state: "completed",
};

const V06_EXECUTION: JsonRecord = {
  attempt_id: "attempt-v06-A",
  generation: "generation-v06-1",
};
const V06_OUTPUT: JsonRecord = {
  executor_request_id: "req-v06-001",
  observed_state: "completed",
};

test("V01: native ARP positive path remains separate from BoundaryAttest executor verification", () => {
  const native = nativeExpected().V01;
  assert.deepEqual(native, { tier1: true, failed_step: null, tier2: "accept" });

  const keyPair = keys();
  const arpRecordBytes = loadPinnedArpRecordBytes("V01");
  const claim = createArpExecutorClaim({
    arpRecordBytes,
    execution: V01_EXECUTION,
    output: V01_OUTPUT,
    outcome: "succeeded",
  });
  const assertion = claim.arp_executor_assertion as JsonRecord;
  assert.equal(Object.prototype.hasOwnProperty.call(assertion, "executor_checks"), false);

  const receipt = createArpExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);
  assert.deepEqual(
    inspectArpExecutorReceiptLayers(JSON.stringify(receipt), keyPair.publicKey, {
      arpRecordBytes,
      execution: V01_EXECUTION,
      output: V01_OUTPUT,
    }),
    {
      executor_signature: { ok: true },
      cross_protocol_binding: { ok: true },
      execution_evidence: "executor_reported",
    },
  );
});

test("V06: valid executor signature and binding do not rescue native ARP signature failure", () => {
  const native = nativeExpected().V06;
  assert.deepEqual(native, { tier1: false, failed_step: 2, tier2: null });

  const keyPair = keys();
  const arpRecordBytes = loadPinnedArpRecordBytes("V06");
  const claim = createArpExecutorClaim({
    arpRecordBytes,
    execution: V06_EXECUTION,
    output: V06_OUTPUT,
    outcome: "succeeded",
  });
  const receipt = createArpExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  assert.deepEqual(
    inspectArpExecutorReceiptLayers(JSON.stringify(receipt), keyPair.publicKey, {
      arpRecordBytes,
      execution: V06_EXECUTION,
      output: V06_OUTPUT,
    }),
    {
      executor_signature: { ok: true },
      cross_protocol_binding: { ok: true },
      execution_evidence: "executor_reported",
    },
  );
});

test("V05: native integrity may pass while receiver policy requires modification", () => {
  const native = nativeExpected().V05;
  assert.deepEqual(native, { tier1: true, failed_step: null, tier2: "modify" });

  const keyPair = keys();
  const arpRecordBytes = loadPinnedArpRecordBytes("V05");
  const claim = createArpExecutorClaim({
    arpRecordBytes,
    execution: V05_EXECUTION,
    output: V05_OUTPUT,
    outcome: "succeeded",
  });
  const receipt = createArpExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  assert.deepEqual(
    inspectArpExecutorReceiptLayers(JSON.stringify(receipt), keyPair.publicKey, {
      arpRecordBytes,
      execution: V05_EXECUTION,
      output: V05_OUTPUT,
    }),
    {
      executor_signature: { ok: true },
      cross_protocol_binding: { ok: true },
      execution_evidence: "executor_reported",
    },
  );
});

test("claim construction rejects a missing outcome before signing", () => {
  const arpRecordBytes = loadPinnedArpRecordBytes("V01");
  assert.throws(
    () =>
      createArpExecutorClaim({
        arpRecordBytes,
        execution: V01_EXECUTION,
        output: V01_OUTPUT,
        outcome: undefined as unknown as "succeeded",
      }),
    /outcome must be succeeded, failed, or unknown/,
  );
});

test("claim construction rejects an unsupported outcome string before signing", () => {
  const arpRecordBytes = loadPinnedArpRecordBytes("V01");
  assert.throws(
    () =>
      createArpExecutorClaim({
        arpRecordBytes,
        execution: V01_EXECUTION,
        output: V01_OUTPUT,
        outcome: "completed" as unknown as "succeeded",
      }),
    /outcome must be succeeded, failed, or unknown/,
  );
});

test("changed ARP bytes fail cross-protocol binding even with a valid executor signature", () => {
  const keyPair = keys();
  const arpRecordBytes = loadPinnedArpRecordBytes("V01");
  const claim = createArpExecutorClaim({
    arpRecordBytes,
    execution: V01_EXECUTION,
    output: V01_OUTPUT,
    outcome: "succeeded",
  });
  const receipt = createArpExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  const changed = Buffer.from(
    arpRecordBytes
      .toString("utf8")
      .replace("Prepare a local draft", "Prepare a changed local draft"),
    "utf8",
  );

  assert.deepEqual(
    inspectArpExecutorReceiptLayers(JSON.stringify(receipt), keyPair.publicKey, {
      arpRecordBytes: changed,
      execution: V01_EXECUTION,
      output: V01_OUTPUT,
    }),
    {
      executor_signature: { ok: true },
      cross_protocol_binding: { ok: false, reason: "arp_artifact_digest_mismatch" },
      execution_evidence: "not_evaluated",
    },
  );
});

test("one executor observation cannot settle a different explicit attempt-generation pair", () => {
  const keyPair = keys();
  const arpRecordBytes = loadPinnedArpRecordBytes("V01");
  const claim = createArpExecutorClaim({
    arpRecordBytes,
    execution: V01_EXECUTION,
    output: V01_OUTPUT,
    outcome: "succeeded",
  });
  const receipt = createArpExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);
  const differentExecution: JsonRecord = {
    attempt_id: "attempt-v01-B",
    generation: "generation-v01-1",
  };

  assert.deepEqual(
    validateArpExecutorReceipt(JSON.stringify(receipt), keyPair.publicKey, {
      arpRecordBytes,
      execution: differentExecution,
      output: V01_OUTPUT,
    }),
    { ok: false, reason: "execution_binding_mismatch" },
  );
});

test("unknown external outcome remains unknown without invented output evidence", () => {
  const keyPair = keys();
  const arpRecordBytes = loadPinnedArpRecordBytes("V01");
  const execution: JsonRecord = {
    attempt_id: "attempt-v01-timeout",
    generation: "generation-v01-2",
  };
  const claim = createArpExecutorClaim({
    arpRecordBytes,
    execution,
    outcome: "unknown",
  });
  const receipt = createArpExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  assert.deepEqual(
    inspectArpExecutorReceiptLayers(JSON.stringify(receipt), keyPair.publicKey, {
      arpRecordBytes,
      execution,
    }),
    {
      executor_signature: { ok: true },
      cross_protocol_binding: { ok: true },
      execution_evidence: "unknown",
    },
  );
});

test("a valid BoundaryAttest signature does not rescue a wrong ARP action binding", () => {
  const keyPair = keys();
  const arpRecordBytes = loadPinnedArpRecordBytes("V01");
  const claim = createArpExecutorClaim({
    arpRecordBytes,
    execution: V01_EXECUTION,
    output: V01_OUTPUT,
    outcome: "succeeded",
  });
  const assertion = claim.arp_executor_assertion as JsonRecord;
  assertion.action = {
    digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
    representation: "rfc8785_jcs",
  };
  const receipt = createArpExecutorReceipt(claim, keyPair.privateKey, keyPair.publicKey);

  assert.deepEqual(
    inspectArpExecutorReceiptLayers(JSON.stringify(receipt), keyPair.publicKey, {
      arpRecordBytes,
      execution: V01_EXECUTION,
      output: V01_OUTPUT,
    }),
    {
      executor_signature: { ok: true },
      cross_protocol_binding: { ok: false, reason: "arp_action_digest_mismatch" },
      execution_evidence: "not_evaluated",
    },
  );
});
