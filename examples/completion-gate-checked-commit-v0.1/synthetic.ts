/** Generate a disposable local Git graph. CI, ticket, PR and gate observations
 * are synthetic, not retrieved from the contributor or a CI provider. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Evidence, GateRecord } from "./verify.js";

export function makeSyntheticRecovery() {
  const dir = mkdtempSync(join(tmpdir(), "ba-completion-gate-"));
  const git = (...args:string[]) => execFileSync("git", [
    "-c", "user.name=BoundaryAttest Fixture", "-c", "user.email=fixture@example.invalid",
    "-c", "commit.gpgsign=false", "-c", "merge.gpgsign=false", ...args
  ], { cwd:dir, encoding:"utf8", stdio:["ignore","pipe","pipe"] }).trim();
  const ancestor = (a:string,b:string) => {
    const r = spawnSync("git", ["merge-base","--is-ancestor",a,b], {cwd:dir});
    if (r.status !== 0 && r.status !== 1) throw new Error("Unable to evaluate synthetic ancestry");
    return r.status === 0;
  };
  try {
    git("init","-q","--initial-branch=main");
    git("commit","--allow-empty","-m","base");
    const base = git("rev-parse","HEAD");
    git("switch","-q","-c","ticket-101");
    git("commit","--allow-empty","-m","implementation");
    git("switch","-q","main");
    git("merge","--no-ff","-m","synthetic merge","ticket-101");
    const A = git("rev-parse","HEAD");
    for (let i=1;i<=4;i++) git("commit","--allow-empty","-m",`later main ${i}`);
    const B = git("rev-parse","HEAD");
    const commitsAhead = Number(git("rev-list","--count",`${A}..${B}`));
    const containsMerge = ancestor(A,B);
    git("switch","-q","-c","unrelated",base);
    git("commit","--allow-empty","-m","unrelated passing commit");
    const C = git("rev-parse","HEAD");
    const unrelatedContainsMerge = ancestor(A,C);
    const repository = "fixture/synthetic-completion";
    const expected = {repository,ticket:"SYN-101",prNumber:12,baseRef:"refs/heads/main",mergedSha:A};
    const check = {source:"synthetic-ci",name:"required-test"};
    const record:GateRecord = {
      identifier:expected.ticket, status:"done", prNumber:12, prState:"merged",
      mergedSha:A, checksState:"passing"
    };
    const evidence:Evidence = {
      expected,
      ticketLink:{repository,ticket:expected.ticket,prNumber:12},
      merge:{...expected,state:"merged"},
      policy:{repository,required:[check]},
      checks:[
        {...check,repository,commit:A,conclusion:"failure"},
        {...check,repository,commit:B,conclusion:"success"},
        {...check,repository,commit:C,conclusion:"success"}
      ],
      laterHead:{repository,ref:expected.baseRef,sha:B},
      ancestry:{repository,ancestor:A,descendant:B,contains:containsMerge}
    };
    return {record,evidence,A,B,C,commitsAhead,containsMerge,unrelatedContainsMerge};
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
}
