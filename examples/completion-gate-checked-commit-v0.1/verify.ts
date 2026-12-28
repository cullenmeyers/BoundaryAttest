/** Read-only, fixture-specific evidence join. Callers supply independently
 * selected native observations; this code does not authenticate their origin,
 * fetch a provider, verify a real ticket, or add a receipt. */
export type GateRecord = Record<string, unknown>;
export type CiResult = "PASSED" | "FAILED" | "NOT_REQUIRED" | "NOT_ESTABLISHED";
export type RequiredCheck = { source: string; name: string };
export type CheckObservation = RequiredCheck & {
  repository: string;
  commit: string;
  conclusion: "success" | "failure" | "pending" | "other";
};
export type ExpectedMerge = {
  repository: string; ticket: string; prNumber: number; baseRef: string; mergedSha: string;
};
export type NativeMergeObservation = ExpectedMerge & {
  state: "merged" | "open" | "closed";
};
export type Evidence = {
  expected: ExpectedMerge;
  // Observed ticket→PR link; don't infer it from branch or a reason string.
  ticketLink?: {repository:string; ticket:string; prNumber:number};
  merge?: NativeMergeObservation;
  // The independently chosen applicable check set for this evaluation,
  // not a reconstruction of historical configuration at gate close.
  policy?: {repository:string; required:RequiredCheck[]};
  checks: CheckObservation[];
  laterHead?: {repository:string; ref:string; sha:string};
  // Independent ancestry observation for exactly one ordered pair.
  ancestry?: {repository:string; ancestor:string; descendant:string; contains:boolean};
};

export type Result = {
  gate_decision: "REPORTED_ACCEPTED" | "REFUSED_PR_NOT_LINKED" | "REFUSED_CHECKS_NOT_GREEN" | "NOT_ESTABLISHED";
  native_merge_report: "REPORTED_MERGED" | "NOT_ESTABLISHED";
  native_checks_report: "REPORTED_PASSING" | "REPORTED_NO_REQUIRED_CHECKS" | "NOT_ESTABLISHED";
  gate_checked_sha: "NOT_RECORDED";
  merge_binding: "VERIFIED_FROM_SUPPLIED_EVIDENCE" | "NOT_ESTABLISHED";
  merge_commit_ci: CiResult;
  later_main_ci: CiResult;
  later_main_sha: string | null;
  actual_gate_check_binding: "NOT_ESTABLISHED";
  deployment: "NOT_ESTABLISHED";
};

const fullSha = (x:unknown): x is string => typeof x === "string" && /^[0-9a-f]{40}$/.test(x);
const checkKey = (c:RequiredCheck) => JSON.stringify([c.source,c.name]);

function classifyCi(e:Evidence, sha:string): CiResult {
  if (!e.policy || e.policy.repository !== e.expected.repository) return "NOT_ESTABLISHED";
  const required = e.policy.required;
  if (!required.length) return "NOT_REQUIRED";
  const keys = required.map(checkKey);
  if (new Set(keys).size !== keys.length || required.some(c => !c.name || !c.source)) return "NOT_ESTABLISHED";
  const results = keys.map(key => e.checks.filter(c =>
    c.repository === e.expected.repository && c.commit === sha && checkKey(c) === key));
  // No implicit "latest run", no cross-commit fallback within a result.
  // Multiple results for one required identity are unresolved, not passed.
  if (results.some(r => r.length === 1 && r[0].conclusion === "failure")) return "FAILED";
  if (results.every(r => r.length === 1 && r[0].conclusion === "success")) return "PASSED";
  return "NOT_ESTABLISHED";
}

export function evaluateGate(record:GateRecord, e?:Evidence): Result {
  const refused = record.from === "in_review" && record.to === "done";
  const accepted = record.code === undefined && record.status === "done" &&
    record.prState === "merged" && typeof record.mergedSha === "string" && record.mergedSha.length > 0 &&
    (record.checksState === "passing" || record.checksState === null);
  const result:Result = {
    gate_decision: accepted ? "REPORTED_ACCEPTED" :
      refused && record.code === "PR_NOT_LINKED" ? "REFUSED_PR_NOT_LINKED" :
      refused && record.code === "CHECKS_NOT_GREEN" ? "REFUSED_CHECKS_NOT_GREEN" : "NOT_ESTABLISHED",
    native_merge_report: accepted ? "REPORTED_MERGED" : "NOT_ESTABLISHED",
    native_checks_report: !accepted ? "NOT_ESTABLISHED" : record.checksState === "passing" ?
      "REPORTED_PASSING" : "REPORTED_NO_REQUIRED_CHECKS",
    gate_checked_sha: "NOT_RECORDED",
    merge_binding: "NOT_ESTABLISHED",
    merge_commit_ci: "NOT_ESTABLISHED",
    later_main_ci: "NOT_ESTABLISHED",
    later_main_sha: null,
    actual_gate_check_binding: "NOT_ESTABLISHED",
    deployment: "NOT_ESTABLISHED",
  };
  if (!accepted || !e) return result;
  const x = e.expected, link = e.ticketLink, merge = e.merge;
  // The anonymized recovery object has no structured ticket/PR identity, and
  // A/B and <sha> are not full SHAs. Never repair missing bindings by guessing.
  if (!fullSha(x.mergedSha) || !x.repository || !x.ticket || !x.baseRef ||
      !Number.isSafeInteger(x.prNumber) || x.prNumber <= 0 ||
      record.identifier !== x.ticket || record.prNumber !== x.prNumber || record.mergedSha !== x.mergedSha ||
      !link || link.repository !== x.repository || link.ticket !== x.ticket || link.prNumber !== x.prNumber ||
      !merge || merge.state !== "merged" || merge.repository !== x.repository || merge.ticket !== x.ticket ||
      merge.prNumber !== x.prNumber || merge.baseRef !== x.baseRef || merge.mergedSha !== x.mergedSha) return result;
  result.merge_binding = "VERIFIED_FROM_SUPPLIED_EVIDENCE";
  result.merge_commit_ci = classifyCi(e,x.mergedSha);
  const head = e.laterHead, a = e.ancestry;
  if (head && head.repository === x.repository && head.ref === x.baseRef &&
      fullSha(head.sha) && head.sha !== x.mergedSha && a && a.repository === x.repository &&
      a.ancestor === x.mergedSha && a.descendant === head.sha && a.contains === true) {
    result.later_main_sha = head.sha;
    result.later_main_ci = classifyCi(e,head.sha);
  }
  // Even with a verified descendant and passing checks, B is just an
  // independently observed candidate: the gate never recorded what it checked.
  return result;
}
