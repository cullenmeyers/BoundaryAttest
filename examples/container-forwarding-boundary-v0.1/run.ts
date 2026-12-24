import { createHash, createPublicKey, randomUUID } from "node:crypto";
import { createInteropV02Receipt, verifyInteropV02Receipt } from "../../src/interopV02.js";

type Json = Record<string, unknown>;
const record = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
export const sha256 = (v: string | Buffer) => createHash("sha256").update(v).digest("hex");
export const SCRIPT = "/* synthetic container; no browser-side forwarding */\n";
export const ACTION = "synthetic.container_forwarding";
export const EXPECTED_BODY = "fixture=baseline";
export const CHANGED_BODY = "fixture=changed";

export function keyId(publicPem: string): string {
  return "sha256:" + sha256(createPublicKey(publicPem).export({ type: "spki", format: "der" }));
}

export type Run = { origin: string; destination: string; mode: "baseline" | "changed" };
export type DestinationObservation = {
  deliveryId: string; bodySha256: string; byteLength: number; receivedAt: string;
};
export function observeDestination(deliveryId: string, body: Buffer): DestinationObservation {
  return { deliveryId, bodySha256: sha256(body), byteLength: body.length, receivedAt: new Date().toISOString() };
}

// Only a constant synthetic body is transmitted to the configured destination.
// No browser headers, cookies, user inputs, IP addresses or consent data are forwarded.
export async function forward(run: Run, privatePem: string) {
  const deliveryId = randomUUID();
  const body = run.mode === "baseline" ? EXPECTED_BODY : CHANGED_BODY;
  const begin = new Date().toISOString();
  let outcome = "forwarding_unconfirmed";
  let destinationObservation: DestinationObservation | null = null;
  try {
    const response = await fetch(run.destination, {
      method: "POST",
      headers: { "content-type": "text/plain", "x-fixture-delivery-id": deliveryId },
      body, redirect: "error", signal: AbortSignal.timeout(3500),
    });
    if (response.ok) {
      const observed = await response.json() as DestinationObservation;
      if (observed.deliveryId === deliveryId && observed.bodySha256 === sha256(body)
        && observed.byteLength === Buffer.byteLength(body) && typeof observed.receivedAt === "string") {
        destinationObservation = observed;
        outcome = "destination_acknowledged";
      }
    }
  } catch { /* not proof of absence: preserve uncertainty */ }
  const receipt = createInteropV02Receipt({
    receipt_version: "0.2", receipt_role: "server_attested", event_id: deliveryId,
    timestamp: new Date().toISOString(), action_type: ACTION, status: "recorded",
    fixture: {
      origin: run.origin, requestUrl: run.origin + "/container.js", method: "GET",
      destination: run.destination, outboundBodySha256: sha256(body),
      outboundBytes: Buffer.byteLength(body), begin, outcome, destinationObservation,
    },
  }, privatePem);
  return { receipt, script: SCRIPT, destinationObservation };
}

// Customer-facing report only. Not a parser for an unpublished full request log.
// Until the first native report is obtained, "render" is a synthetic mode assumption.
// Require a quiet page and positive request evidence; missing evidence is not absence.
export function firstHop(report: unknown, origin: string) {
  if (!record(report) || !record(report.collection) || report.collection.mode !== "render"
    || report.renderOutcome !== "page" || report.settleOutcome !== "quiet") {
    return { result: "not_established", reason: "capture_not_eligible" } as const;
  }
  if (report.targetUrl !== origin + "/" || report.finalUrl !== origin + "/") {
    return { result: "not_established", reason: "capture_origin_mismatch" } as const;
  }
  const url = origin + "/container.js";
  const trackers = Array.isArray(report.trackers) ? report.trackers : [];
  const gating = record(report.gating) && Array.isArray(report.gating.nonEssentialRequestsBeforeConsent)
    ? report.gating.nonEssentialRequestsBeforeConsent : [];
  const observed = trackers.some(x => record(x) && x.evidenceKind === "request" && x.evidence === url)
    || gating.some(x => record(x) && x.url === url);
  return observed ? { result: "observed", requestUrl: url } as const
    : { result: "not_established", reason: "request_not_exposed" } as const;
}

export type Signer = { publicPem: string; role: "container" | "browser_observer"; origin: string };
export function verifyForwarding(receiptText: string, signers: readonly Signer[], expected: Run,
  observed: DestinationObservation | null, report: unknown, uniqueDeliveryEstablished: boolean) {
  let candidate: unknown;
  try { candidate = JSON.parse(receiptText); } catch { return "invalid_receipt"; }
  if (!record(candidate)) return "invalid_receipt";
  const matching = signers.filter(s => keyId(s.publicPem) === candidate.public_key_id);
  if (matching.length !== 1) return "unknown_or_ambiguous_key";
  const signer = matching[0];
  const cryptographic = verifyInteropV02Receipt(receiptText, signer.publicPem);
  if (!cryptographic.ok) return cryptographic.reason;
  // Signature is verified first using the independently registered key.
  if (signer.role !== "container" || signer.origin !== expected.origin) return "role_mismatch";
  if (!record(candidate.claim) || candidate.claim.receipt_role !== "server_attested"
    || candidate.claim.action_type !== ACTION || candidate.claim.status !== "recorded"
    || !record(candidate.claim.fixture)) return "claim_mismatch";
  const claim = candidate.claim, f = claim.fixture as Json;
  if (f.origin !== expected.origin || f.requestUrl !== expected.origin + "/container.js"
    || f.method !== "GET" || f.destination !== expected.destination) return "binding_mismatch";
  if (firstHop(report, expected.origin).result !== "observed" || !uniqueDeliveryEstablished) return "not_established";
  if (f.outcome !== "destination_acknowledged" || !observed || !record(f.destinationObservation)) return "not_established";
  if (observed.deliveryId !== claim.event_id || f.outboundBodySha256 !== observed.bodySha256
    || f.outboundBytes !== observed.byteLength
    || f.destinationObservation.deliveryId !== observed.deliveryId
    || f.destinationObservation.bodySha256 !== observed.bodySha256
    || f.destinationObservation.byteLength !== observed.byteLength
    || f.destinationObservation.receivedAt !== observed.receivedAt) return "destination_binding_mismatch";
  return observed.bodySha256 === sha256(EXPECTED_BODY) ? "expected_forwarding" :
    observed.bodySha256 === sha256(CHANGED_BODY) ? "different_forwarding" : "unexpected_forwarding";
}
