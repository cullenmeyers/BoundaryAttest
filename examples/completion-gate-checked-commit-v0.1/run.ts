import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { evaluateGate, type GateRecord } from "./verify.js";
import { makeSyntheticRecovery } from "./synthetic.js";

const source = JSON.parse(readFileSync(resolve("examples/completion-gate-checked-commit-v0.1/reported-records.json"),"utf8")) as {
  source: unknown; records:Record<string,GateRecord>; recovery_context_reported_by_contributor:unknown;
};

console.log(JSON.stringify({
  provenance:source.source,
  reported_recovery_context:source.recovery_context_reported_by_contributor,
  classifications:Object.fromEntries(Object.entries(source.records).map(([k,record])=>[k,evaluateGate(record)])),
  limitation:"The provided anonymized records cannot independently establish a merge, exact-commit CI, historical gate selection or deployment."
},null,2));

const synthetic = makeSyntheticRecovery();
console.log(JSON.stringify({
  provenance:"Synthetic local Git graph; simulated ticket, PR, gate, policy and CI observations, not original case evidence.",
  git:{merge:synthetic.A,laterHead:synthetic.B,commitsAhead:synthetic.commitsAhead,containsMerge:synthetic.containsMerge},
  classification:evaluateGate(synthetic.record,synthetic.evidence)
},null,2));
