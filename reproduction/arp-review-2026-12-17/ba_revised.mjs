import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const BA_PIN = "c1578dfe01791c90c64ccbefa30d053ed528fe39";
const ARP_PIN = "52e05903d6f1ce3dbc7fe3496b9c56bbb70180b0";

const probe = await import(
  pathToFileURL(resolve("dist/examples/arp-external-executor-v0.1/run.js")).href
);
const { verifyInteropV02Receipt } = await import(
  pathToFileURL(resolve("dist/examples/interop-v0.2/verify-receipt.js")).href
);

const arpRoot = resolve("arp/conformance/v0.1/inputs/records");
const bytes = {
  V01: readFileSync(resolve(arpRoot, "01.json")),
  V05: readFileSync(resolve(arpRoot, "04.json")),
  V06: readFileSync(resolve(arpRoot, "05.json")),
};

const signing = generateKeyPairSync("ed25519", {
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const explicit = {
  V01: {
    execution: { attempt_id: "attempt-v01", generation: "gen-v01" },
    output: { observed_state: "completed", result: "v01-output" },
  },
  V05: {
    execution: { attempt_id: "attempt-v05", generation: "gen-v05" },
    output: { observed_state: "completed", result: "v05-output" },
  },
  V06: {
    execution: { attempt_id: "attempt-v06", generation: "gen-v06" },
    output: { observed_state: "completed", result: "v06-output" },
  },
};

const layerResults = {};
for (const id of ["V01", "V05", "V06"]) {
  const claim = probe.createArpExecutorClaim({
    arpRecordBytes: bytes[id],
    execution: explicit[id].execution,
    output: explicit[id].output,
    outcome: "succeeded",
  });
  const receipt = probe.createArpExecutorReceipt(
    claim,
    signing.privateKey,
    signing.publicKey,
  );
  const text = JSON.stringify(receipt);
  const sig = verifyInteropV02Receipt(text, signing.publicKey);
  assert.equal(sig.ok, true, id + " signature");
  const layers = probe.inspectArpExecutorReceiptLayers(text, signing.publicKey, {
    arpRecordBytes: bytes[id],
    execution: explicit[id].execution,
    output: explicit[id].output,
  });
  assert.deepEqual(layers, {
    executor_signature: { ok: true },
    cross_protocol_binding: { ok: true },
    execution_evidence: "executor_reported",
  });
  layerResults[id] = layers;
}

// Revised API control discovered during reproduction:
// the TypeScript type requires outcome, but the runtime constructor still
// accepts an omitted outcome when output is present. The later validator
// correctly rejects the resulting claim as invalid_outcome.
const missingOutcomeClaim = probe.createArpExecutorClaim({
  arpRecordBytes: bytes.V01,
  execution: { attempt_id: "A", generation: "1" },
  output: { result: "x" },
});
const missingOutcomeReceipt = probe.createArpExecutorReceipt(
  missingOutcomeClaim,
  signing.privateKey,
  signing.publicKey,
);
const missingOutcomeResult = probe.validateArpExecutorReceipt(
  JSON.stringify(missingOutcomeReceipt),
  signing.publicKey,
  {
    arpRecordBytes: bytes.V01,
    execution: { attempt_id: "A", generation: "1" },
    output: { result: "x" },
  },
);
assert.deepEqual(missingOutcomeResult, { ok: false, reason: "invalid_outcome" });
assert.throws(
  () =>
    probe.createArpExecutorClaim({
      arpRecordBytes: bytes.V01,
      execution: { attempt_id: "A", generation: "1" },
      outcome: "succeeded",
    }),
  /known outcome requires explicit output/,
);
assert.throws(
  () =>
    probe.createArpExecutorClaim({
      arpRecordBytes: bytes.V01,
      execution: { attempt_id: "A", generation: "1" },
      output: { result: "x" },
      outcome: "unknown",
    }),
  /unknown outcome must not include output/,
);

// Reproduce Christopher's full attempt/generation comparison on the revised API.
const attempts = {
  A1: { attempt_id: "attempt-A", generation: "gen-1" },
  B1: { attempt_id: "attempt-B", generation: "gen-1" },
  A2: { attempt_id: "attempt-A", generation: "gen-2" },
};
const output = {
  observed_state: "completed",
  result: "same synthetic bytes",
};

const receipts = {};
const comparisons = [];
for (const [id, execution] of Object.entries(attempts)) {
  const claim = probe.createArpExecutorClaim({
    arpRecordBytes: bytes.V01,
    execution,
    output,
    outcome: "succeeded",
  });
  const receipt = probe.createArpExecutorReceipt(
    claim,
    signing.privateKey,
    signing.publicKey,
  );
  receipts[id] = receipt;
  const text = JSON.stringify(receipt);

  for (const [expected, expectedExecution] of Object.entries(attempts)) {
    const sig = verifyInteropV02Receipt(text, signing.publicKey);
    assert.equal(sig.ok, true);
    const result = probe.validateArpExecutorReceipt(text, signing.publicKey, {
      arpRecordBytes: bytes.V01,
      execution: expectedExecution,
      output,
    });
    const observed = result.ok ? "pass" : result.reason;
    const wanted = id === expected ? "pass" : "execution_binding_mismatch";
    assert.equal(observed, wanted, id + " vs " + expected);
    comparisons.push({ id, expected, signature: "pass", binding: observed });
  }
}

// Presenting two individually valid receipts does not itself establish that
// either protocol imposed a one-shot authorization rule.
for (const id of Object.keys(receipts)) {
  const result = probe.validateArpExecutorReceipt(
    JSON.stringify(receipts[id]),
    signing.publicKey,
    {
      arpRecordBytes: bytes.V01,
      execution: attempts[id],
      output,
    },
  );
  assert.equal(result.ok, true);
}

console.log(
  JSON.stringify(
    {
      boundaryattest_pin: BA_PIN,
      arp_pin: ARP_PIN,
      layers: layerResults,
      attempts,
      comparisons,
      missing_outcome_runtime_control: {
        constructor_accepted: true,
        validator_result: missingOutcomeResult,
      },
      observation:
        "attempt binding identifies the claimed tuple; authorization/count limits remain separate policy",
    },
    null,
    2,
  ),
);
