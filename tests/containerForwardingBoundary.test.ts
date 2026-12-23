import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createServer, type Server } from "node:http";
import { test } from "node:test";
import { createInteropV02Receipt, verifyInteropV02Receipt } from "../src/interopV02.js";
import { forward, firstHop, observeDestination, verifyForwarding, SCRIPT,
  EXPECTED_BODY, CHANGED_BODY, sha256, type Run, type DestinationObservation, type Signer } from "../examples/container-forwarding-boundary-v0.1/run.js";

const keys = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return { privatePem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    publicPem: publicKey.export({ type: "spki", format: "pem" }).toString() };
};
async function listen(server: Server): Promise<string> {
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return "http://127.0.0.1:" + address.port;
}
function close(server: Server) { return new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); }
function report(origin: string) {
  // Synthetic shape only, never represented as a report from Yassine's product.
  return { targetUrl: origin + "/", finalUrl: origin + "/", collection: { mode: "render" },
    renderOutcome: "page", settleOutcome: "quiet",
    trackers: [{ evidence: origin + "/container.js", evidenceKind: "request" }],
    gating: { nonEssentialRequestsBeforeConsent: [] } };
}

test("real HTTP forwarding: identical script bytes, distinct observed outbound bytes, independent destination records", async () => {
  const observed = new Map<string, DestinationObservation>();
  const destination = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const entry = observeDestination(String(req.headers["x-fixture-delivery-id"]), Buffer.concat(chunks));
    observed.set(entry.deliveryId, entry);
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(entry));
  });
  const dest = await listen(destination);
  const container = keys(), browser = keys();
  const servers: Server[] = [];
  try {
    const seen: string[] = [];
    for (const mode of ["baseline", "changed"] as const) {
      let origin = "";
      let result: Awaited<ReturnType<typeof forward>> | undefined;
      const server = createServer(async (req, res) => {
        if (req.url !== "/container.js") { res.writeHead(404).end(); return; }
        result = await forward({ origin, destination: dest, mode }, container.privatePem);
        res.setHeader("content-type", "application/javascript");
        res.end(result.script);
      });
      servers.push(server);
      origin = await listen(server);
      const run: Run = { origin, destination: dest, mode };
      const response = await fetch(origin + "/container.js");
      seen.push(await response.text());
      assert.ok(result);
      const entry = observed.get(result.receipt.claim.event_id);
      assert.ok(entry);
      assert.equal(entry.bodySha256, sha256(mode === "baseline" ? EXPECTED_BODY : CHANGED_BODY));
      const registry: Signer[] = [{ publicPem: container.publicPem, role: "container", origin },
        { publicPem: browser.publicPem, role: "browser_observer", origin }];
      const text = JSON.stringify(result.receipt);
      assert.equal(verifyForwarding(text, registry, run, entry, report(origin), true),
        mode === "baseline" ? "expected_forwarding" : "different_forwarding");
      const wrongRole = createInteropV02Receipt(result.receipt.claim, browser.privatePem);
      assert.deepEqual(verifyInteropV02Receipt(JSON.stringify(wrongRole), browser.publicPem), { ok: true });
      assert.equal(verifyForwarding(JSON.stringify(wrongRole), registry, run, entry, report(origin), true), "role_mismatch");
      assert.equal(verifyForwarding(text, registry, run, entry, report(origin), false), "not_established");
      assert.equal(verifyForwarding(text, registry, run, null, report(origin), true), "not_established");
      assert.equal(verifyForwarding(text, registry, run, { ...entry, bodySha256: "0".repeat(64) },
        report(origin), true), "destination_binding_mismatch");
      assert.equal(verifyForwarding(text, registry, { ...run, origin: origin + "-other" },
        entry, report(origin), true), "role_mismatch");
      const tampered = structuredClone(result.receipt);
      tampered.claim.status = "altered";
      assert.equal(verifyForwarding(JSON.stringify(tampered), registry, run, entry, report(origin), true), "invalid_signature");
    }
    assert.deepEqual(seen, [SCRIPT, SCRIPT]);
    assert.equal(observed.size, 2);
  } finally {
    for (const server of servers) await close(server);
    await close(destination);
  }
});

test("native-report seam fails closed on absent evidence, HTML-only evidence, static or challenge or unsettled capture", () => {
  const origin = "https://fixture.invalid";
  const original = report(origin);
  assert.equal(firstHop(original, origin).result, "observed");
  for (const variant of [
    { ...original, trackers: [] },
    { ...original, trackers: [{ evidence: origin + "/container.js", evidenceKind: "html" }] },
    { ...original, collection: { mode: "static" } },
    { ...original, renderOutcome: "challenge" },
    { ...original, settleOutcome: "ceiling" },
    { ...original, finalUrl: "https://different.invalid/" },
  ]) assert.equal(firstHop(variant, origin).result, "not_established");
  assert.equal(firstHop({ ...original, trackers: [],
    gating: { nonEssentialRequestsBeforeConsent: [{ name: "synthetic", url: origin + "/container.js" }] } }, origin).result, "observed");
});
