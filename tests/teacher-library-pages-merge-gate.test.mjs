import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
const flow=fs.readFileSync(".github/workflows/deploy-pages.yml","utf8");

function git(dir,...args){
  return execFileSync("git",args,{cwd:dir,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
}
test("Pages refuses pre-Worker publication for backend changes in merge commits",()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"edusentia-pages-merge-"));
  try{
    git(dir,"init","-q","-b","main");
    git(dir,"config","user.name","Synthetic CI");
    git(dir,"config","user.email","qa@example.test");
    fs.writeFileSync(path.join(dir,"README.md"),"Synthetic baseline\n");
    git(dir,"add",".");git(dir,"commit","-qm","baseline");
    git(dir,"checkout","-qb","feature");
    fs.mkdirSync(path.join(dir,"worker"));
    fs.writeFileSync(path.join(dir,"worker","feature.ts"),"// Synthetic Teacher Library Worker change\n");
    git(dir,"add",".");git(dir,"commit","-qm","new worker");
    git(dir,"checkout","-q","main");
    git(dir,"merge","--no-ff","-qm","Merge feature PR","feature");
    // Git's default diff-tree output for a merge commit is empty.
    assert.equal(git(dir,"diff-tree","--no-commit-id","--name-only","-r","HEAD"),"");
    // Our Pages deploy gate uses first-parent or full push diff instead.
    const changed=git(dir,"diff","--name-only","HEAD^","HEAD").split("\n");
    assert.ok(changed.includes("worker/feature.ts"));
    assert.match(flow,/github\.event\.before/);
    assert.match(flow,/git diff --name-only "\$base" "\$GITHUB_SHA"/);
    assert.doesNotMatch(flow,/git diff-tree --no-commit-id --name-only -r "\$GITHUB_SHA"/);
    assert.match(flow,/Backend-changing push: Pages will deploy after the Worker workflow succeeds/);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
