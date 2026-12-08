import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { corpus, plan, checkPlan, coverage, checkQuestion, checkReview, checkBank, parseResponse } from "./core.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const master = path.join(root, "data/english");
const read = f => JSON.parse(fs.readFileSync(f, "utf8"));
const manifest = read(path.join(master, "manifest.json"));
const c = corpus(manifest, manifest.files.flatMap(f => read(path.join(master, f.path)).items));

test("full master: deterministic 300-task plan with valid IDs and both directions", () => {
  const p = checkPlan(c, plan(c, [], {"en-ja":150,"ja-en":150}));
  assert.equal(p.tasks.length, 300);
  assert.deepEqual(p, plan(c, [], {"en-ja":150,"ja-en":150}));
  const stats = coverage(c, p.tasks);
  for (const dir of manifest.directions) {
    assert.equal(stats[dir].questions, 150);
    assert.equal(stats[dir].categories.grammar.covered, 30);
    assert.equal(stats[dir].categories.syntax.covered, 30);
    assert.ok(stats[dir].categories.collocation.covered >= 250);
    assert.ok(stats[dir].covered >= 650);
  }
  const next = checkPlan(c, plan(c, p.tasks, {"en-ja":10,"ja-en":10}));
  assert.ok(next.tasks.every(t => !p.tasks.some(q => q.id === t.id)));
});

const task = {
  id:"original.en-ja.000001", direction:"en-ja", topicId:"environment-energy",
  primarySkillIds:["collocation.depend-on"], secondarySkillIds:["vocabulary.renewable"]
};
const question = {
  ...task, sourceType:"original", curriculumVersion:manifest.curriculumVersion,
  context:"", prompt:"The amount of electricity produced by renewable sources can depend on the weather and the capacity of local storage systems.",
  modelAnswers:["再生可能なエネルギー源から生み出される電力量は、天候や地域の蓄電設備の容量に左右されることがある。"],
  explanationJa:"depend on は依存関係を表す。",
  rubric:[{criterionJa:"意味の正確性",points:80},{criterionJa:"日本語の自然さ",points:20}],
  skillEvidence:[{skillId:"collocation.depend-on",evidence:"depend on",noteJa:"依存関係を表す"},{skillId:"vocabulary.renewable",evidence:"renewable",noteJa:"再生可能な"}]
};
test("rejects wrong tags, nonliteral evidence, wrong answer language and bad rubrics", () => {
  assert.deepEqual(checkQuestion(c, task, question), question);
  assert.throws(() => checkQuestion(c, task, {...question, primarySkillIds:["vocabulary.energy"]}));
  assert.throws(() => checkQuestion(c, task, {...question, skillEvidence:[]}));
  assert.throws(() => checkQuestion(c, task, {...question, modelAnswers:[question.prompt]}));
  assert.throws(() => checkQuestion(c, task, {...question, rubric:[{criterionJa:"意味",points:20}]}));
  assert.throws(() => checkBank(c,[question,{...question,id:"original.en-ja.000002"}]));
  assert.throws(() => checkReview(question,{id:question.id,verdict:"reject",issues:[]}));
  assert.deepEqual(parseResponse("[1,2]"),[1,2]);
});

test("CLI workflow: plan -> prompt -> ingest -> reject -> retry -> accept -> publish", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),"ascent-english-"));
  const work=path.join(temp,"work"), bank=path.join(temp,"bank.json"), req=path.join(temp,"request.json"), input=path.join(temp,"response.json");
  const cli = (...args) => spawnSync(process.execPath,[path.join(root,"tools/english/cli.mjs"),...args,"--work",work,"--bank",bank],{encoding:"utf8"});
  const run = (...args) => {const res=cli(...args);assert.equal(res.status,0,res.stderr);return res.stdout;};
  try {
    run("plan","--en-ja","1","--ja-en","0");
    const file=path.join(work,"plan.json");
    const p=read(file);
    // Fixed semantic fixture exercises plumbing independently of a live model.
    p.tasks=[task];fs.writeFileSync(file,JSON.stringify(p));
    assert.notEqual(cli("publish").status,0);
    run("prompt","--stage","generate","--output",req);
    fs.writeFileSync(input,JSON.stringify([question]));
    run("ingest","--request",req,"--input",input);
    run("prompt","--stage","review","--output",req);
    const old=read(req);
    fs.writeFileSync(input,JSON.stringify([{id:task.id,verdict:"reject",issues:["校閲テスト"]}]));
    run("ingest","--request",req,"--input",input);
    assert.notEqual(cli("publish").status,0);
    run("retry-rejected");
    assert.equal(JSON.parse(run("status")).missingDraft,1);
    // Provider adapter is exercised by a local mock; no API calls.
    const generator=path.join(temp,"mock-generator.cjs");
    fs.writeFileSync(generator,"process.stdin.resume();process.stdin.on('end',()=>console.log("+JSON.stringify(JSON.stringify([question]))+"));");
    run("generate","--limit","1","--command",JSON.stringify([process.execPath,generator]));
    run("prompt","--stage","review","--output",req);
    const draftPath=path.join(work,"drafts",task.id+".json");
    fs.writeFileSync(draftPath,JSON.stringify({...question,explanationJa:"依存するという意味です。"}));
    fs.writeFileSync(input,JSON.stringify([{id:task.id,verdict:"accept",issues:[]}]));
    assert.notEqual(cli("ingest","--request",req,"--input",input).status,0);
    run("prompt","--stage","review","--output",req);
    run("ingest","--request",req,"--input",input);
    assert.equal(JSON.parse(run("publish")).added,1);
    assert.equal(JSON.parse(run("publish")).added,0);
    assert.equal(JSON.parse(run("coverage"))["en-ja"].covered,2);
    assert.equal(read(bank).questions.length,1);
    assert.notEqual(old.planHash,undefined);
  } finally {fs.rmSync(temp,{recursive:true,force:true});}
});
