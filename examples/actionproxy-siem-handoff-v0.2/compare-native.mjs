// Optional reference experiment, not a BoundaryAttest dependency or CI step.
// Use Node 24.23+ and ActionProxy's installed tsx loader; see README.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { jcsCanonicalBytes } from "../../dist/src/jcs.js";
import { renderSiem, UPSTREAM, verifyHandoff } from "../../dist/examples/actionproxy-siem-handoff-v0.2/fixture.js";

if (process.argv.length !== 3) throw Error("Supply the pinned ActionProxy checkout path.");
const upstream = resolve(process.argv[2]);
const git = (...args) => execFileSync("git", ["-C", upstream, ...args], {encoding:"utf8"}).trim();
assert.equal(git("rev-parse","HEAD"), UPSTREAM);
assert.equal(git("status","--porcelain","--untracked-files=no"), "");
const native = async (path) => import(pathToFileURL(join(upstream,path)).href);
const {signAuditCheckpoint, verifyAuditCheckpoint, auditCheckpointAnchor, parseAuditCheckpointJson}
  = await native("apps/server/src/security/audit-checkpoints.ts");
const {ChainedAuditStore, verifyAuditEvents} = await native("apps/server/src/security/audit-chain.ts");
const {JsonlAuditStore} = await native("apps/server/src/storage/jsonl-audit-store.ts");
const read = (path) => readFileSync(new URL(path,import.meta.url));
const source = JSON.parse(read("./source-records.json"));
const bytes = read("./archive/export.ndjson");
const receipt = read("./archive/receipt.json").toString("utf8");
const key = read("./retained/exporter-public.pem").toString("utf8");
const selection = JSON.parse(read("./retained/expected-selection.json"));

// Reproduce the retained snapshot from the unmodified native chain/store.
// The one illustrative redaction is synthetic, applied after verifying raw records.
const dir = mkdtempSync(join(tmpdir(),"ba-ap-"));
let checkpoint, anchor, nativePublic;
try {
  const store = new ChainedAuditStore(new JsonlAuditStore(dir));
  const base = {workspaceId:"synthetic-workspace",toolCallId:"call-incident-1"};
  await store.append({...base,id:"event-1",timestamp:"2026-12-27T12:00:00.000Z",type:"tool_call.submitted",actor:"synthetic-agent",data:{synthetic:true,note:"synthetic-private-value"}});
  await store.append({...base,id:"event-2",timestamp:"2026-12-27T12:01:00.000Z",type:"approval.approved",actor:"synthetic-reviewer",approvalId:"approval-1",data:{synthetic:true}});
  await store.append({...base,id:"event-3",timestamp:"2026-12-27T12:02:00.000Z",type:"execution.attempt_completed",actor:"synthetic-runner",approvalId:"approval-1",data:{synthetic:true,attemptId:"attempt-1",grantId:"grant-1",outcome:"executed"}});
  await store.append({...base,toolCallId:"other-call",id:"event-4",timestamp:"2026-12-27T12:03:00.000Z",type:"tool_call.submitted",actor:"synthetic-agent",data:{synthetic:true}});
  const raw = (await store.list("all")).reverse();
  assert.equal(raw.length,4);
  assert.equal(verifyAuditEvents(raw).valid,true);
  const selected = (await store.list("all",{workspaceId:base.workspaceId,toolCallId:base.toolCallId,from:selection.filters.from,to:selection.filters.to}))
    .reverse().map(x => x.id==="event-1"?{...x,data:{...x.data,note:"[REDACTED]"}}:x);
  // JSON serialization omits undefined native fields, as the export does.
  assert.deepEqual(JSON.parse(JSON.stringify(selected)),source);
  assert.deepEqual(renderSiem(source),bytes);
  const {privateKey,publicKey} = generateKeyPairSync("ml-dsa-65");
  nativePublic = publicKey;
  checkpoint = signAuditCheckpoint({records:source,workspaceId:base.workspaceId,keyId:"synthetic-native-audit",privateKey,representation:"redacted-export",createdAt:"2026-12-27T12:06:00.000Z"});
  anchor = auditCheckpointAnchor(checkpoint);
} finally {
  rmSync(dir,{recursive:true,force:true});
}
// The originating synthetic store and native signing key are no longer needed.
// Local variable retention models, but does not constitute, independent custody.
const opts = {trustedKey:nativePublic,trustedKeyId:"synthetic-native-audit",expectedAnchor:anchor};
const valid = verifyAuditCheckpoint(checkpoint,opts);
assert.equal(valid.externalAnchoring,"matched");
assert.equal(valid.trustworthyTime,"unverified");
assert.equal(valid.historicalInnerHashes,"preserved-not-revalidated");
assert.throws(()=>verifyAuditCheckpoint({...checkpoint,records:checkpoint.records.slice(1)},opts));
const corrupt = structuredClone(checkpoint);
corrupt.records[0].data.note = "changed";
assert.throws(()=>verifyAuditCheckpoint(corrupt,opts));
assert.throws(()=>verifyAuditCheckpoint(checkpoint,{...opts,trustedKey:generateKeyPairSync("ml-dsa-65").publicKey}));
const cpLf = JSON.stringify(checkpoint,null,2);
const cpCrlf = cpLf.replaceAll("\n","\r\n");
assert.equal(verifyAuditCheckpoint(parseAuditCheckpointJson(cpLf),opts).valid,true);
assert.equal(verifyAuditCheckpoint(parseAuditCheckpointJson(cpCrlf),opts).valid,true);

// SIEM is a DISTINCT flattened representation, not valid native checkpoint
// input. Test equality of the parsed SIEM records without pretending the
// native verifier ingests this format, and compare direct raw-file binding.
const crlf = Buffer.from(bytes.toString("utf8").replaceAll("\n","\r\n"));
const lines = (data) => data.toString("utf8").split(/\r?\n/).map(x=>JSON.parse(x));
assert.deepEqual(lines(crlf),lines(bytes));
assert.throws(()=>parseAuditCheckpointJson(bytes.toString("utf8")));
assert.throws(()=>signAuditCheckpoint({records:lines(bytes),workspaceId:selection.workspace_id,keyId:"synthetic-native-audit",privateKey:generateKeyPairSync("ml-dsa-65").privateKey,representation:"redacted-export"}));
assert.equal(verifyHandoff(bytes,receipt,key,selection).ok,true);
assert.deepEqual(verifyHandoff(crlf,receipt,key,selection),{ok:false,reason:"artifact_length_mismatch"});
const edited = JSON.parse(receipt);
edited.claim.selection.filters.tool_call_id = "other-call";
assert.deepEqual(verifyHandoff(bytes,jcsCanonicalBytes(edited).toString("utf8"),key,selection),{ok:false,reason:"invalid_signature"});
assert.equal(verifyAuditCheckpoint(checkpoint,opts).valid,true); // external SIEM selection not an input
console.log(JSON.stringify({
  actionproxy_commit: UPSTREAM,
  runtime: process.version,
  native_raw_chain_before_redaction: "verified",
  retained_records: "3 selected of 4 synthetic source records",
  native_checkpoint: valid,
  native_missing_record: "rejected",
  native_modified_record: "rejected",
  native_wrong_key: "rejected",
  native_checkpoint_json_lf_and_crlf: "both verified",
  direct_siem_ndjson_native_input: "unsupported",
  siem_parsed_records_lf_and_crlf: "equal",
  siem_bytes_lf_and_crlf: [bytes.length,crlf.length],
  boundaryattest_original: "verified",
  boundaryattest_crlf: "artifact_length_mismatch",
  boundaryattest_altered_signed_selection: "invalid_signature",
  native_external_siem_selection: "not an input to verifier",
},null,2));
