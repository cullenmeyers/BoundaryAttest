import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateGate, type GateRecord } from "../examples/completion-gate-checked-commit-v0.1/verify.js";
import { makeSyntheticRecovery } from "../examples/completion-gate-checked-commit-v0.1/synthetic.js";

const reported = JSON.parse(readFileSync("examples/completion-gate-checked-commit-v0.1/reported-records.json","utf8")) as {
  records: Record<string,GateRecord>;
};
const fixture = makeSyntheticRecovery();
const {record,A,B,C} = fixture;
const evidence = () => structuredClone(fixture.evidence);

test("anonymized source records preserve reported acceptance/refusal without independently proving completion", () => {
  const expected = {
    reported_acceptance:"REPORTED_ACCEPTED",
    missing_pr_link:"REFUSED_PR_NOT_LINKED",
    recovery_refusal:"REFUSED_CHECKS_NOT_GREEN",
    recovery_acceptance:"REPORTED_ACCEPTED",
  };
  for (const [name,decision] of Object.entries(expected)) {
    const r = evaluateGate(reported.records[name]);
    assert.equal(r.gate_decision,decision,name);
    assert.equal(r.native_merge_report,decision==="REPORTED_ACCEPTED"?"REPORTED_MERGED":"NOT_ESTABLISHED");
    assert.equal(r.merge_binding,"NOT_ESTABLISHED");
    assert.equal(r.merge_commit_ci,"NOT_ESTABLISHED");
    assert.equal(r.later_main_ci,"NOT_ESTABLISHED");
    assert.equal(r.actual_gate_check_binding,"NOT_ESTABLISHED");
  }
});

test("synthetic recovery: actual local Git ancestry, separate check outcomes, no proven gate selection", () => {
  assert.equal(fixture.commitsAhead,4);
  assert.equal(fixture.containsMerge,true);
  assert.equal(fixture.unrelatedContainsMerge,false);
  const r = evaluateGate(record,evidence());
  assert.equal(r.gate_decision,"REPORTED_ACCEPTED");
  assert.equal(r.native_checks_report,"REPORTED_PASSING");
  assert.equal(r.merge_binding,"VERIFIED_FROM_SUPPLIED_EVIDENCE");
  assert.equal(r.merge_commit_ci,"FAILED");
  assert.equal(r.later_main_ci,"PASSED");
  assert.equal(r.later_main_sha,B);
  assert.equal(r.gate_checked_sha,"NOT_RECORDED");
  assert.equal(r.actual_gate_check_binding,"NOT_ESTABLISHED");
  assert.equal(r.deployment,"NOT_ESTABLISHED");
});

test("exact merge check success can establish exact-commit CI without a later head", () => {
  const e = evidence();
  e.checks = e.checks.map(c => c.commit === A ? {...c,conclusion:"success"} : c);
  delete e.laterHead;
  delete e.ancestry;
  const r = evaluateGate(record,e);
  assert.equal(r.merge_commit_ci,"PASSED");
  assert.equal(r.later_main_ci,"NOT_ESTABLISHED");
  assert.equal(r.actual_gate_check_binding,"NOT_ESTABLISHED");
});

test("later success alone cannot establish exact-merge CI", () => {
  const e = evidence();
  e.checks = e.checks.filter(c => c.commit !== A);
  const r = evaluateGate(record,e);
  assert.equal(r.merge_commit_ci,"NOT_ESTABLISHED");
  assert.equal(r.later_main_ci,"PASSED");
});

test("null native check report and independently empty required-check set are not CI pass", () => {
  const e = evidence();
  e.policy!.required = [];
  const noChecks = {...record,checksState:null};
  const r = evaluateGate(noChecks,e);
  assert.equal(r.native_checks_report,"REPORTED_NO_REQUIRED_CHECKS");
  assert.equal(r.merge_binding,"VERIFIED_FROM_SUPPLIED_EVIDENCE");
  assert.equal(r.merge_commit_ci,"NOT_REQUIRED");
  assert.equal(r.later_main_ci,"NOT_REQUIRED");
  delete e.policy;
  assert.equal(evaluateGate(noChecks,e).merge_commit_ci,"NOT_ESTABLISHED");
});

test("wrong repository, wrong required check source or identity cannot establish CI pass", () => {
  for (const overrides of [{repository:"other/repo"},{source:"other-ci"},{name:"unrelated-test"}]) {
    const e = evidence();
    e.checks = e.checks.map(c => c.commit === A ? {...c,conclusion:"success",...overrides} : c);
    assert.equal(evaluateGate(record,e).merge_commit_ci,"NOT_ESTABLISHED");
  }
  const e = evidence();
  e.policy!.repository = "other/repo";
  assert.equal(evaluateGate(record,e).merge_commit_ci,"NOT_ESTABLISHED");
});

test("missing or mismatched ticket, PR, merge or expected full SHA leaves independent binding unresolved", () => {
  const reject = (r:GateRecord,e=evidence()) => {
    const result = evaluateGate(r,e);
    assert.equal(result.merge_binding,"NOT_ESTABLISHED");
    assert.equal(result.merge_commit_ci,"NOT_ESTABLISHED");
  };
  reject({...record,identifier:"wrong-ticket"});
  reject({...record,prNumber:13});
  reject({...record,mergedSha:B});
  reject(reported.records.recovery_acceptance);
  reject(reported.records.reported_acceptance);
  const e = evidence();
  delete e.ticketLink;
  reject(record,e);
  const e2 = evidence();
  e2.merge!.repository = "other/repo";
  reject(record,e2);
  const e3 = evidence();
  e3.merge!.mergedSha = B;
  reject(record,e3);
  const e4 = evidence();
  e4.expected.mergedSha = "A";
  e4.merge!.mergedSha = "A";
  reject({...record,mergedSha:"A"},e4);
});

test("a later candidate must be a distinct same-repository main descendant", () => {
  const variants = [
    (e:ReturnType<typeof evidence>) => {delete e.ancestry;},
    (e:ReturnType<typeof evidence>) => {e.ancestry!.ancestor=C;},
    (e:ReturnType<typeof evidence>) => {e.ancestry!.repository="other/repo";},
    (e:ReturnType<typeof evidence>) => {e.laterHead!.repository="other/repo";},
    (e:ReturnType<typeof evidence>) => {e.laterHead!.ref="refs/heads/other";},
    (e:ReturnType<typeof evidence>) => {e.laterHead!.sha=A; e.ancestry!.descendant=A;},
    (e:ReturnType<typeof evidence>) => {
      e.laterHead!.sha=C; e.ancestry!.descendant=C; e.ancestry!.contains=fixture.unrelatedContainsMerge;
    }
  ];
  for (const mutate of variants) {
    const e = evidence(); mutate(e);
    const r = evaluateGate(record,e);
    assert.equal(r.merge_commit_ci,"FAILED");
    assert.equal(r.later_main_ci,"NOT_ESTABLISHED");
    assert.equal(r.later_main_sha,null);
  }
});

test("pending, missing, duplicate or ambiguous required checks cannot establish CI pass", () => {
  const e = evidence();
  e.checks = e.checks.map(c=>c.commit===A?{...c,conclusion:"success"}:c);
  e.policy!.required.push({source:"synthetic-ci",name:"required-second"});
  assert.equal(evaluateGate(record,e).merge_commit_ci,"NOT_ESTABLISHED");
  const second = {repository:e.expected.repository,commit:A,source:"synthetic-ci",name:"required-second"} as const;
  e.checks.push({...second,conclusion:"pending"});
  assert.equal(evaluateGate(record,e).merge_commit_ci,"NOT_ESTABLISHED");
  e.checks.pop();
  e.checks.push({...second,conclusion:"success"});
  assert.equal(evaluateGate(record,e).merge_commit_ci,"PASSED");
  e.checks.push({...second,conclusion:"failure"});
  assert.equal(evaluateGate(record,e).merge_commit_ci,"NOT_ESTABLISHED");
  const e2 = evidence();
  e2.policy!.required.push(second);
  assert.equal(evaluateGate(record,e2).merge_commit_ci,"FAILED");
});

test("refusal is a reported transition refusal, not a verified assertion about current merge or CI", () => {
  const r = evaluateGate(reported.records.recovery_refusal,evidence());
  assert.equal(r.gate_decision,"REFUSED_CHECKS_NOT_GREEN");
  assert.equal(r.merge_binding,"NOT_ESTABLISHED");
  assert.equal(r.merge_commit_ci,"NOT_ESTABLISHED");
  assert.equal(r.later_main_ci,"NOT_ESTABLISHED");
});
