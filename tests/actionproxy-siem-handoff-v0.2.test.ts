import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createInteropV02Receipt } from "../src/interopV02.js";
import { jcsCanonicalBytes } from "../src/jcs.js";
import {
  createHandoffClaim, renderSiem, SELECTION, signHandoff, verifyHandoff,
} from "../examples/actionproxy-siem-handoff-v0.2/fixture.js";

const dir = resolve("examples/actionproxy-siem-handoff-v0.2");
const bytes = readFileSync(resolve(dir, "archive/export.ndjson"));
const receipt = readFileSync(resolve(dir, "archive/receipt.json"), "utf8");
const publicPem = readFileSync(resolve(dir, "retained/exporter-public.pem"), "utf8");
const selection = JSON.parse(readFileSync(resolve(dir, "retained/expected-selection.json"), "utf8")) as typeof SELECTION;
const check = (data = bytes, signed = receipt, key = publicPem, expected = selection) =>
  verifyHandoff(data, signed, key, expected);
const parseLines = (data: Buffer) => data.toString("utf8").split(/\r?\n/).map(x => JSON.parse(x));

test("ActionProxy: frozen offline archive matches pinned key, selection and raw bytes", () => {
  assert.deepEqual(selection, SELECTION);
  assert.deepEqual(bytes, renderSiem(JSON.parse(readFileSync(resolve(dir,"source-records.json"), "utf8"))));
  const result = check();
  assert.equal(result.ok, true);
  if (!result.ok) throw Error("fixture failed");
  assert.equal(result.sha256, "077f51ac166662fd059d283d4125fcba98d35d957cfb9400f8d5dbff670c85a9");
  assert.equal(result.trustworthy_time, "unverified");
  assert.equal(result.completeness, "not_established");
  assert.equal(result.provider_effect, "not_established");
});

test("ActionProxy: CRLF vs LF parses identically but exact-file verification rejects", () => {
  const crlf = Buffer.from(bytes.toString("utf8").replaceAll("\n", "\r\n"));
  assert.deepEqual(parseLines(crlf), parseLines(bytes));
  assert.notDeepEqual(crlf, bytes);
  assert.deepEqual(check(crlf), { ok: false, reason: "artifact_length_mismatch" });
});

test("ActionProxy: same-length value edit fails digest, missing record fails length", () => {
  const modified = Buffer.from(bytes.toString("utf8").replace('"executed"', '"declined"'));
  assert.notDeepEqual(modified, bytes);
  assert.equal(modified.length, bytes.length);
  assert.deepEqual(check(modified), { ok: false, reason: "artifact_digest_mismatch" });
  const missing = Buffer.from(bytes.toString("utf8").split("\n").slice(1).join("\n"));
  assert.equal(check(missing).ok, false);
});

test("ActionProxy: equal-length reordering fails raw digest", () => {
  const reordered = Buffer.from(bytes.toString("utf8").split("\n").reverse().join("\n"));
  assert.equal(reordered.length, bytes.length);
  assert.deepEqual(check(reordered), { ok: false, reason: "artifact_digest_mismatch" });
});

for (const [name, change] of [
  ["filter", (s: typeof SELECTION) => {s.filters.tool_call_id = "other-call";}],
  ["time range", (s: typeof SELECTION) => {s.filters.to = "2026-12-27T12:04:00.000Z";}],
  ["workspace", (s: typeof SELECTION) => {s.workspace_id = "different-workspace";}],
  ["redaction", (s: typeof SELECTION) => {s.redaction.paths = [];}],
] as const) {
  test("ActionProxy: changing signed " + name + " without changing file rejects", () => {
    const edited = JSON.parse(receipt);
    change(edited.claim.selection);
    assert.deepEqual(check(bytes, jcsCanonicalBytes(edited).toString("utf8")), { ok: false, reason: "invalid_signature" });
    const other = structuredClone(selection);
    change(other);
    assert.deepEqual(check(bytes, receipt, publicPem, other), { ok: false, reason: "selection_mismatch" });
  });
}

test("ActionProxy: independently pinned key required, including when another key signs", () => {
  const pair = generateKeyPairSync("ed25519");
  const wrongPublic = pair.publicKey.export({type:"spki",format:"pem"}).toString();
  const wrongPrivate = pair.privateKey.export({type:"pkcs8",format:"pem"}).toString();
  assert.deepEqual(check(bytes, receipt, wrongPublic), {ok:false,reason:"public_key_id_mismatch"});
  assert.deepEqual(check(bytes, signHandoff(bytes, wrongPrivate)), {ok:false,reason:"public_key_id_mismatch"});
  assert.deepEqual(check(bytes, receipt, wrongPrivate), {ok:false,reason:"expected_ed25519_public_key"});
});

test("ActionProxy: new valid signature with changed selection is not the expected handoff", () => {
  const pair = generateKeyPairSync("ed25519");
  const key = pair.publicKey.export({type:"spki",format:"pem"}).toString();
  const priv = pair.privateKey.export({type:"pkcs8",format:"pem"}).toString();
  const other = structuredClone(selection);
  other.filters.tool_call_id = "other-call";
  const signed = signHandoff(bytes, priv, other);
  assert.equal(check(bytes, signed, key, other).ok, true);
  assert.deepEqual(check(bytes,signed,key,selection), {ok:false,reason:"selection_mismatch"});
  // This does not prove the new exporter's selection is truthful.
});

test("ActionProxy: valid signatures over a different role or extra causal claim fail profile", () => {
  const pair = generateKeyPairSync("ed25519");
  const key = pair.publicKey.export({type:"spki",format:"pem"}).toString();
  const priv = pair.privateKey.export({type:"pkcs8",format:"pem"}).toString();
  for (const claim of [
    {...createHandoffClaim(bytes),receipt_role:"client_observed"},
    {...createHandoffClaim(bytes),provider_effect:"proven"},
  ]) {
    const signed = jcsCanonicalBytes(createInteropV02Receipt(claim,priv)).toString("utf8");
    assert.deepEqual(check(bytes,signed,key),{ok:false,reason:"unexpected_fixture_claim"});
  }
});

test("ActionProxy: noncanonical or duplicate-key receipt representation fails closed", () => {
  assert.deepEqual(check(bytes, receipt + "\n"),{ok:false,reason:"noncanonical_receipt"});
  const dupe = receipt.replace('{"claim":', '{"claim":null,"claim":');
  assert.notEqual(dupe, receipt);
  assert.deepEqual(check(bytes, dupe),{ok:false,reason:"noncanonical_receipt"});
});
