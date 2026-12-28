import { createHash, createPublicKey } from "node:crypto";
import {
  createInteropV02Receipt,
  verifyArtifactAttestationV02,
  type InteropV02Claim,
} from "../../src/interopV02.js";
import { jcsCanonicalBytes } from "../../src/jcs.js";

export const PROFILE = "boundaryattest.actionproxy-siem-export.v0.1";
export const ACTION_TYPE = "actionproxy.siem_export_handoff";
export const UPSTREAM = "72710d86fb9f3b9552b9238d294fb3612639a996";
export const DECLARED_TIME = "2026-12-27T12:06:00.000Z";
export const SELECTION = {
  deployment_id: "synthetic-actionproxy-exporter",
  workspace_id: "synthetic-workspace",
  format: "siem",
  media_type: "application/x-ndjson",
  endpoint: "/v1/audit/export",
  filters: {
    tool_call_id: "call-incident-1",
    from: "2026-12-27T12:00:00.000Z",
    to: "2026-12-27T12:05:00.000Z",
  },
  redaction: {
    mode: "fixture-only",
    paths: ["data.note"],
    replacement: "[REDACTED]",
  },
};

type RecordObject = Record<string, unknown>;
export type NativeRecord = RecordObject & { data: RecordObject };

/** Fixture-only projection of the retained redacted records, matching the
 * relevant fields and newest-first order of ActionProxy's SIEM export.
 * Not an ActionProxy API response or a general SIEM-to-native decoder. */
export function renderSiem(records: NativeRecord[]): Buffer {
  return Buffer.from(records.slice().reverse().map((event) => JSON.stringify({
    actionproxy_event_hash: event.eventHash,
    actionproxy_previous_event_hash: event.previousEventHash,
    actionproxy_type: event.type,
    actor: event.actor,
    approval_id: event.approvalId,
    event_id: event.id,
    input_hash: event.inputHash,
    policy_version_hash: event.policyVersionHash,
    policy_version_id: event.policyVersionId,
    timestamp: event.timestamp,
    tool_call_id: event.toolCallId,
    workspace_id: event.workspaceId,
    ...event.data,
  })).join("\n"), "utf8");
}

export function createHandoffClaim(bytes: Buffer, selection = SELECTION): InteropV02Claim {
  return {
    receipt_version: "0.2",
    receipt_role: "server_attested",
    event_id: "synthetic-incident-export-1",
    timestamp: DECLARED_TIME,
    action_type: ACTION_TYPE,
    status: "exported",
    profile: PROFILE,
    actionproxy_source_commit: UPSTREAM,
    artifact: {
      representation: "raw_bytes",
      sha256: createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.length,
    },
    selection,
  };
}
export function signHandoff(bytes: Buffer, privateKeyPem: string, selection = SELECTION): string {
  return jcsCanonicalBytes(createInteropV02Receipt(createHandoffClaim(bytes, selection), privateKeyPem)).toString("utf8");
}

/** The verifier receives public key and expected selection from the relying
 * side, never from the archive. This profile uses one canonical receipt JSON
 * encoding to reject ambiguous/duplicate-key receipt representations. */
export function verifyHandoff(
  bytes: Buffer, receiptText: string, trustedPublicKeyPem: string,
  independentlyExpectedSelection: typeof SELECTION,
) {
  try {
    if (trustedPublicKeyPem.includes("PRIVATE KEY") ||
        createPublicKey(trustedPublicKeyPem).asymmetricKeyType !== "ed25519") {
      return { ok: false, reason: "expected_ed25519_public_key" } as const;
    }
  } catch {
    return { ok: false, reason: "invalid_trusted_key" } as const;
  }
  let receipt;
  try {
    receipt = JSON.parse(receiptText);
    if (jcsCanonicalBytes(receipt).toString("utf8") !== receiptText) {
      return { ok: false, reason: "noncanonical_receipt" } as const;
    }
  } catch {
    return { ok: false, reason: "invalid_receipt_json" } as const;
  }
  const result = verifyArtifactAttestationV02(bytes, receiptText, trustedPublicKeyPem);
  if (!result.ok) return result;
  const claim = receipt.claim;
  // The generic verifier authenticates a claim; this fixture checks the exact
  // expected claim role, profile, event and shape, not just the digest.
  const expected = createHandoffClaim(bytes, independentlyExpectedSelection);
  const { selection, ...rest } = claim;
  const { selection: expectedSelection, ...expectedRest } = expected;
  if (!jcsCanonicalBytes(rest).equals(jcsCanonicalBytes(expectedRest))) {
    return { ok: false, reason: "unexpected_fixture_claim" } as const;
  }
  if (!selection || !jcsCanonicalBytes(selection).equals(jcsCanonicalBytes(expectedSelection))) {
    return { ok: false, reason: "selection_mismatch" } as const;
  }
  return {
    ok: true, exact_bytes: "matched", declared_selection: "matched",
    signer: result.publicKeyId, sha256: result.sha256, bytes: result.bytes,
    declared_time: claim.timestamp, trustworthy_time: "unverified",
    completeness: "not_established", provider_effect: "not_established",
    historical_inner_hashes: "preserved-not-revalidated",
  } as const;
}
