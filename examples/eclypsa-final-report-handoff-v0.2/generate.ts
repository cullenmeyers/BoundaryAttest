#!/usr/bin/env node

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { jcsCanonicalBytes } from "../../src/jcs.js";
import {
  interopV02PublicKeyId,
  signInteropV02Claim,
} from "../interop-v0.2/verify-receipt.js";

export const ECLYPSA_REPOSITORY = "mkfih3r/eclypsa-ai";
export const ECLYPSA_COMMIT = "26d0c6c4012790957b695613773a1e550eca60d7";
export const ECLYPSA_REACT_PATH = "agent/react.py";
export const ECLYPSA_API_PATH = "api/server.py";
export const REPORT_FILENAME = "synthetic-final-report.json";

const fixtureDir = resolve("examples", "eclypsa-final-report-handoff-v0.2");
const reportPath = resolve(fixtureDir, REPORT_FILENAME);
const serverPrivateKeyPath = resolve(
  "examples",
  "interop-v0.2",
  "test-vectors",
  "test-only-private-key.pem",
);
const serverPublicKeyPath = resolve(
  "examples",
  "interop-v0.2",
  "test-vectors",
  "public-key.pem",
);
const clientPrivateKeyPath = resolve(fixtureDir, "test-only-client-private-key.pem");
const clientPublicKeyPath = resolve(fixtureDir, "client-public-key.pem");

export function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function createSyntheticFinalReport(): Record<string, unknown> {
  return {
    fixture_notice:
      "Synthetic test representation only; not an official ECLYPSA final-report schema.",
    report_version: "synthetic-1",
    task: {
      kind: "security_recon_summary",
      target: "192.0.2.10",
      authorization_ref: "synthetic://authorization/fixture-001",
    },
    execution: {
      status: "completed",
      engine_version: "0.0.1-alpha",
      plugin: "recon",
      observations: [
        {
          port: 443,
          service: "https",
          state: "open",
        },
      ],
    },
    summary: "Synthetic fixture: one HTTPS service observed.",
    limitations: [
      "No real target was scanned.",
      "No ECLYPSA runtime executed.",
      "Findings are synthetic fixture content.",
    ],
  };
}

export function serializeSyntheticFinalReport(): Buffer {
  return Buffer.from(`${JSON.stringify(createSyntheticFinalReport(), null, 2)}\n`, "utf8");
}

function artifactBinding(reportBytes: Buffer): Record<string, unknown> {
  return {
    filename: REPORT_FILENAME,
    media_type: "application/json",
    representation: "raw_bytes",
    byte_length: reportBytes.length,
    sha256: sha256Hex(reportBytes),
  };
}

export function createServerAttestedClaim(reportBytes: Buffer): Record<string, unknown> {
  return {
    receipt_version: "0.2",
    receipt_role: "server_attested",
    event_id: "eclypsa-synthetic-handoff:server:001",
    timestamp: "2026-12-05T18:00:00.000Z",
    action_type: "eclypsa.synthetic_final_report_handoff",
    status: "exported",
    eclypsa_handoff: {
      source: {
        repository: ECLYPSA_REPOSITORY,
        commit: ECLYPSA_COMMIT,
        react_path: ECLYPSA_REACT_PATH,
        api_path: ECLYPSA_API_PATH,
      },
      artifact: artifactBinding(reportBytes),
      context: {
        provenance: "synthetic_test_representation",
        official_eclypsa_report_schema: false,
      },
      assertion_scope:
        "Expected server signer attests only to export of the exact synthetic report bytes and the signed fixture context.",
    },
  };
}

export function receiptJcsDigest(receipt: Record<string, unknown>): string {
  return `sha256:${sha256Hex(jcsCanonicalBytes(receipt))}`;
}

export function createClientObservedClaim(
  reportBytes: Buffer,
  serverReceipt: Record<string, unknown>,
): Record<string, unknown> {
  const serverClaim = serverReceipt.claim as Record<string, unknown>;
  return {
    receipt_version: "0.2",
    receipt_role: "client_observed",
    event_id: "eclypsa-synthetic-handoff:client:001",
    timestamp: "2026-12-05T18:00:01.000Z",
    action_type: "eclypsa.synthetic_final_report_observation",
    status: "observed",
    eclypsa_observation: {
      artifact: artifactBinding(reportBytes),
      server_receipt: {
        event_id: serverClaim.event_id,
        digest: receiptJcsDigest(serverReceipt),
        representation: "rfc8785_jcs",
      },
      observation: {
        received_exact_artifact: true,
        received_exact_server_receipt: true,
      },
      context: {
        provenance: "synthetic_test_representation",
        official_eclypsa_report_schema: false,
      },
      assertion_scope:
        "Expected client signer attests only that it observed the exact synthetic report bytes and exact server receipt object.",
    },
  };
}

function signReceipt(
  claim: Record<string, unknown>,
  privateKeyPem: string,
  publicKeyPem: string,
): Record<string, unknown> {
  return {
    claim,
    signature: signInteropV02Claim(claim, privateKeyPem),
    public_key_id: interopV02PublicKeyId(publicKeyPem),
  };
}

export function generateFixture(): void {
  const reportBytes = serializeSyntheticFinalReport();
  writeFileSync(reportPath, reportBytes);

  const serverPrivateKey = readFileSync(serverPrivateKeyPath, "utf8");
  const serverPublicKey = readFileSync(serverPublicKeyPath, "utf8");
  const clientPrivateKey = readFileSync(clientPrivateKeyPath, "utf8");
  const clientPublicKey = readFileSync(clientPublicKeyPath, "utf8");

  const serverClaim = createServerAttestedClaim(reportBytes);
  const serverReceipt = signReceipt(serverClaim, serverPrivateKey, serverPublicKey);
  writeFileSync(
    resolve(fixtureDir, "server-attested-receipt.json"),
    `${JSON.stringify(serverReceipt, null, 2)}\n`,
  );

  const clientClaim = createClientObservedClaim(reportBytes, serverReceipt);
  const clientReceipt = signReceipt(clientClaim, clientPrivateKey, clientPublicKey);
  writeFileSync(
    resolve(fixtureDir, "client-observed-receipt.json"),
    `${JSON.stringify(clientReceipt, null, 2)}\n`,
  );

  writeFileSync(
    resolve(fixtureDir, "expected.json"),
    `${JSON.stringify(
      {
        report_filename: REPORT_FILENAME,
        report_byte_length: reportBytes.length,
        report_sha256: sha256Hex(reportBytes),
        server_public_key_id: serverReceipt.public_key_id,
        client_public_key_id: clientReceipt.public_key_id,
        server_receipt_jcs_digest: receiptJcsDigest(serverReceipt),
      },
      null,
      2,
    )}\n`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generateFixture();
  console.log("Generated deterministic synthetic ECLYPSA final-report handoff fixture.");
}
