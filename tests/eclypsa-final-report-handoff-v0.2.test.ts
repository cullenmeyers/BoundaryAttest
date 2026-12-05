import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import {
  createClientObservedClaim,
  createServerAttestedClaim,
  receiptJcsDigest,
  serializeSyntheticFinalReport,
  sha256Hex,
} from "../examples/eclypsa-final-report-handoff-v0.2/generate.js";
import {
  verifyClientObservedHandoff,
  verifyEclypsaSyntheticHandoff,
  verifyServerAttestedHandoff,
} from "../examples/eclypsa-final-report-handoff-v0.2/verify.js";
import {
  interopV02PublicKeyId,
  signInteropV02Claim,
} from "../examples/interop-v0.2/verify-receipt.js";

const fixtureDir = resolve("examples", "eclypsa-final-report-handoff-v0.2");
const reportBytes = readFileSync(resolve(fixtureDir, "synthetic-final-report.json"));
const serverReceiptText = readFileSync(
  resolve(fixtureDir, "server-attested-receipt.json"),
  "utf8",
);
const clientReceiptText = readFileSync(
  resolve(fixtureDir, "client-observed-receipt.json"),
  "utf8",
);
const serverPrivateKey = readFileSync(
  resolve("examples", "interop-v0.2", "test-vectors", "test-only-private-key.pem"),
  "utf8",
);
const serverPublicKey = readFileSync(
  resolve("examples", "interop-v0.2", "test-vectors", "public-key.pem"),
  "utf8",
);
const clientPrivateKey = readFileSync(
  resolve(fixtureDir, "test-only-client-private-key.pem"),
  "utf8",
);
const clientPublicKey = readFileSync(resolve(fixtureDir, "client-public-key.pem"), "utf8");

function parsed(text: string): {
  claim: Record<string, unknown>;
  signature: string;
  public_key_id: string;
} {
  return structuredClone(JSON.parse(text));
}

function signReceipt(
  claim: Record<string, unknown>,
  privateKey: string,
  publicKey: string,
): string {
  return JSON.stringify({
    claim,
    signature: signInteropV02Claim(claim, privateKey),
    public_key_id: interopV02PublicKeyId(publicKey),
  });
}

test("valid synthetic ECLYPSA handoff verifies both distinct roles", () => {
  assert.deepEqual(
    verifyEclypsaSyntheticHandoff(
      serverReceiptText,
      clientReceiptText,
      reportBytes,
      serverPublicKey,
      clientPublicKey,
    ),
    { ok: true },
  );
  assert.deepEqual(serializeSyntheticFinalReport(), reportBytes);
  assert.notEqual(
    interopV02PublicKeyId(serverPublicKey),
    interopV02PublicKeyId(clientPublicKey),
  );
});

test("changed report bytes fail the server-attested raw-byte binding", () => {
  const tampered = Buffer.from(reportBytes);
  const needle = Buffer.from("HTTPS", "utf8");
  const offset = tampered.indexOf(needle);
  assert.notEqual(offset, -1);
  Buffer.from("HTTPX", "utf8").copy(tampered, offset);
  assert.equal(tampered.length, reportBytes.length);

  assert.deepEqual(
    verifyServerAttestedHandoff(serverReceiptText, tampered, serverPublicKey),
    { ok: false, reason: "server_artifact_digest_mismatch" },
  );
});

test("wrong independently supplied keys fail before semantic validation", () => {
  assert.deepEqual(
    verifyServerAttestedHandoff(serverReceiptText, reportBytes, clientPublicKey),
    { ok: false, reason: "server_public_key_id_mismatch" },
  );
  assert.deepEqual(
    verifyClientObservedHandoff(
      clientReceiptText,
      serverReceiptText,
      reportBytes,
      serverPublicKey,
    ),
    { ok: false, reason: "client_public_key_id_mismatch" },
  );
});

test("unsigned server and client receipt tampering fails signature verification", () => {
  const server = parsed(serverReceiptText);
  server.claim.status = "tampered";
  assert.deepEqual(
    verifyServerAttestedHandoff(JSON.stringify(server), reportBytes, serverPublicKey),
    { ok: false, reason: "server_invalid_signature" },
  );

  const client = parsed(clientReceiptText);
  client.claim.status = "tampered";
  assert.deepEqual(
    verifyClientObservedHandoff(
      JSON.stringify(client),
      serverReceiptText,
      reportBytes,
      clientPublicKey,
    ),
    { ok: false, reason: "client_invalid_signature" },
  );
});

test("correctly signed role swaps fail even with valid signatures", () => {
  const server = parsed(serverReceiptText);
  server.claim.receipt_role = "client_observed";
  const wrongServerRole = signReceipt(
    server.claim,
    serverPrivateKey,
    serverPublicKey,
  );
  assert.deepEqual(
    verifyServerAttestedHandoff(wrongServerRole, reportBytes, serverPublicKey),
    { ok: false, reason: "server_role_mismatch" },
  );

  const client = parsed(clientReceiptText);
  client.claim.receipt_role = "server_attested";
  const wrongClientRole = signReceipt(
    client.claim,
    clientPrivateKey,
    clientPublicKey,
  );
  assert.deepEqual(
    verifyClientObservedHandoff(
      wrongClientRole,
      serverReceiptText,
      reportBytes,
      clientPublicKey,
    ),
    { ok: false, reason: "client_role_mismatch" },
  );
});

test("correctly signed wrong artifact digests fail on both roles", () => {
  const server = parsed(serverReceiptText);
  const serverHandoff = server.claim.eclypsa_handoff as Record<string, unknown>;
  const serverArtifact = serverHandoff.artifact as Record<string, unknown>;
  serverArtifact.sha256 = "0".repeat(64);
  assert.deepEqual(
    verifyServerAttestedHandoff(
      signReceipt(server.claim, serverPrivateKey, serverPublicKey),
      reportBytes,
      serverPublicKey,
    ),
    { ok: false, reason: "server_artifact_digest_mismatch" },
  );

  const client = parsed(clientReceiptText);
  const clientObservation = client.claim.eclypsa_observation as Record<string, unknown>;
  const clientArtifact = clientObservation.artifact as Record<string, unknown>;
  clientArtifact.sha256 = "0".repeat(64);
  assert.deepEqual(
    verifyClientObservedHandoff(
      signReceipt(client.claim, clientPrivateKey, clientPublicKey),
      serverReceiptText,
      reportBytes,
      clientPublicKey,
    ),
    { ok: false, reason: "client_artifact_digest_mismatch" },
  );
});

test("client observation must bind the exact server receipt", () => {
  const client = parsed(clientReceiptText);
  const observation = client.claim.eclypsa_observation as Record<string, unknown>;
  const serverRef = observation.server_receipt as Record<string, unknown>;
  serverRef.digest = `sha256:${"0".repeat(64)}`;

  assert.deepEqual(
    verifyClientObservedHandoff(
      signReceipt(client.claim, clientPrivateKey, clientPublicKey),
      serverReceiptText,
      reportBytes,
      clientPublicKey,
    ),
    { ok: false, reason: "client_server_receipt_binding_mismatch" },
  );
});

test("fixture regeneration is deterministic and preserves role-specific claims", () => {
  const generatedReport = serializeSyntheticFinalReport();
  assert.deepEqual(generatedReport, reportBytes);

  const expectedServerClaim = createServerAttestedClaim(generatedReport);
  const server = parsed(serverReceiptText);
  assert.deepEqual(server.claim, expectedServerClaim);
  assert.equal(
    server.signature,
    signInteropV02Claim(expectedServerClaim, serverPrivateKey),
  );
  assert.equal(server.public_key_id, interopV02PublicKeyId(serverPublicKey));

  const expectedClientClaim = createClientObservedClaim(generatedReport, server);
  const client = parsed(clientReceiptText);
  assert.deepEqual(client.claim, expectedClientClaim);
  assert.equal(
    client.signature,
    signInteropV02Claim(expectedClientClaim, clientPrivateKey),
  );
  assert.equal(client.public_key_id, interopV02PublicKeyId(clientPublicKey));

  const expected = JSON.parse(
    readFileSync(resolve(fixtureDir, "expected.json"), "utf8"),
  ) as Record<string, unknown>;
  assert.equal(expected.report_byte_length, reportBytes.length);
  assert.equal(expected.report_sha256, sha256Hex(reportBytes));
  assert.equal(expected.server_receipt_jcs_digest, receiptJcsDigest(server));
});
