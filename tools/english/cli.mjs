#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import {
  assert, corpus, coverage, plan, checkPlan, checkQuestion, checkBank,
  generationPrompt, reviewPrompt, checkReview, parseResponse, matchBatch,
} from "./core.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MASTER = path.join(ROOT, "data/english");
const { positionals, values: opts } = parseArgs({
  allowPositionals: true,
  options: {
    work: { type: "string" }, bank: { type: "string" },
    "en-ja": { type: "string" }, "ja-en": { type: "string" },
    seed: { type: "string" }, stage: { type: "string" },
    limit: { type: "string" }, "batch-size": { type: "string" },
    command: { type: "string" }, input: { type: "string" },
    request: { type: "string" }, output: { type: "string" },
    partial: { type: "boolean" }, help: { type: "boolean" },
    "timeout-ms": { type: "string" },
  },
});
const action = positionals[0];
const WORK = path.resolve(opts.work ?? path.join(ROOT, "tools/english/work"));
const BANK = path.resolve(opts.bank ?? path.join(MASTER, "questions.json"));
const PLAN = path.join(WORK, "plan.json");
const read = f => JSON.parse(fs.readFileSync(f, "utf8"));
const exists = f => fs.existsSync(f);
function write(f, value) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const temp = f + ".tmp-" + process.pid;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2) + "\n");
  fs.renameSync(temp, f);
}
function writeText(f, value) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, value, "utf8");
}
const sha = x => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const integer = (name, fallback, min, max) => {
  const v = opts[name] === undefined ? fallback : Number(opts[name]);
  assert(Number.isSafeInteger(v) && v >= min && v <= max, "invalid --" + name);
  return v;
};
const manifest = read(path.join(MASTER, "manifest.json"));
const c = corpus(manifest, manifest.files.flatMap(f => read(path.join(MASTER, f.path)).items));
const loadBank = () => {
  if (!exists(BANK)) return [];
  const b = read(BANK);
  assert(b.schemaVersion === 1 && b.curriculumVersion === manifest.curriculumVersion, "bank version mismatch");
  return checkBank(c, b.questions);
};
const loadPlan = () => checkPlan(c, read(PLAN));
const draftFile = id => path.join(WORK, "drafts", id + ".json");
const reviewFile = id => path.join(WORK, "reviews", id + ".json");
function draft(t) {
  return exists(draftFile(t.id)) ? checkQuestion(c, t, read(draftFile(t.id))) : null;
}
function review(t, q) {
  if (!q || !exists(reviewFile(t.id))) return null;
  const r = read(reviewFile(t.id));
  if (r.draftHash !== sha(q)) return null;
  return checkReview(q, r);
}
function pending(p, stage) {
  assert(["generate", "review"].includes(stage), "stage must be generate or review");
  return p.tasks.filter(t => {
    const q = draft(t);
    return stage === "generate" ? !q : q && !review(t, q);
  });
}
function makeRequest(p, stage, limit) {
  const tasks = pending(p, stage).slice(0, limit);
  const qs = stage === "review" ? tasks.map(draft) : [];
  return {
    schemaVersion: 1, stage, planHash: sha(p), taskIds: tasks.map(t => t.id),
    draftHashes: Object.fromEntries(qs.map(q => [q.id, sha(q)])),
    prompt: stage === "generate" ? generationPrompt(c, tasks) : reviewPrompt(c, qs),
  };
}
function ingest(p, req, results) {
  assert(req.schemaVersion === 1 && req.planHash === sha(p), "request does not match this plan");
  assert(["generate", "review"].includes(req.stage) && Array.isArray(req.taskIds) && req.taskIds.length > 0, "invalid request");
  const taskMap = new Map(p.tasks.map(t => [t.id, t]));
  const tasks = req.taskIds.map(id => {
    assert(taskMap.has(id), "unknown task " + id);
    return taskMap.get(id);
  });
  assert(new Set(req.taskIds).size === req.taskIds.length, "duplicate request IDs");
  if (req.stage === "generate") {
    const questions = matchBatch(tasks, results, (t, q) => checkQuestion(c, t, q));
    const existing = p.tasks.map(draft).filter(Boolean);
    for (const q of questions) assert(!exists(draftFile(q.id)), "draft already exists: " + q.id);
    checkBank(c, [...loadBank(), ...existing.filter(q => !loadBankIds.has(q.id)), ...questions]);
    for (const q of questions) write(draftFile(q.id), q);
  } else {
    const questions = tasks.map(t => {
      const q = draft(t);
      assert(q && req.draftHashes[t.id] === sha(q) && !review(t, q), "draft changed or already reviewed: " + t.id);
      return q;
    });
    const checked = matchBatch(questions, results, checkReview);
    for (const q of questions) {
      const r = checked.find(r => r.id === q.id);
      write(reviewFile(q.id), { ...r, draftHash: sha(q) });
    }
  }
  return tasks.length;
}
const loadBankIds = new Set(loadBank().map(q => q.id));
function invoke(command, prompt) {
  const argv = JSON.parse(command);
  assert(Array.isArray(argv) && argv.length && argv.every(s => typeof s === "string" && s.length), "--command must be a JSON array of executable and arguments");
  const result = spawnSync(argv[0], argv.slice(1), {
    input: prompt, encoding: "utf8", shell: false,
    timeout: integer("timeout-ms", 300000, 1000, 1800000), maxBuffer: 16 * 1024 * 1024,
    cwd: ROOT, env: process.env,
  });
  if (result.error) throw new Error("AI command failed: " + result.error.message);
  assert(result.status === 0, "AI command exited with status " + result.status);
  return parseResponse(result.stdout);
}
function status(p) {
  const summary = { planned: p.tasks.length, missingDraft: 0, pendingReview: 0, accepted: 0, rejected: 0 };
  for (const t of p.tasks) {
    const q = draft(t), r = review(t, q);
    if (!q) summary.missingDraft++;
    else if (!r) summary.pendingReview++;
    else if (r.verdict === "accept") summary.accepted++;
    else summary.rejected++;
  }
  return summary;
}
function compact(v) {
  return Object.fromEntries(Object.entries(v).map(([dir, s]) => [dir, {
    questions: s.questions, covered: s.covered, total: s.total,
    primaryCovered: s.primaryCovered, unseenPriorityS: s.unseenPriorityS.length,
    categories: s.categories,
  }]));
}
function help() {
  console.log(`ASCENT English generation CLI (Node.js 20+)
  plan [--en-ja 150 --ja-en 150 --seed 42]
  prompt --stage generate|review [--limit 5]
  ingest --request FILE --input RESPONSE.json
  generate --command '["your-ai-cli","arg"]' [--limit 10 --batch-size 5]
  review   --command '["your-review-cli","arg"]' [--limit 10 --batch-size 5]
  status
  retry-rejected
  publish [--partial]
  coverage [--output FILE]
All commands accept --work DIR --bank FILE.
AI commands receive the prompt on stdin and must return a JSON array on stdout.
`);
}
function main() {
  if (opts.help || !action) return help();
  assert(positionals.length === 1, "unexpected positional arguments");
  if (action === "plan") {
    assert(!exists(PLAN), "plan already exists; use a new --work for another batch");
    const bank = loadBank();
    const p = checkPlan(c, plan(c, bank, {
      "en-ja": integer("en-ja", manifest.initialQuestionTargets["en-ja"], 0, 5000),
      "ja-en": integer("ja-en", manifest.initialQuestionTargets["ja-en"], 0, 5000),
    }, integer("seed", 42, 0, 4294967295)));
    assert(p.tasks.length, "empty plan");
    write(PLAN, p);
    console.log(JSON.stringify({ file: PLAN, planned: p.tasks.length, projected: compact(coverage(c, [...bank, ...p.tasks])) }, null, 2));
    return;
  }
  if (action === "coverage") {
    const report = coverage(c, loadBank());
    if (opts.output) write(path.resolve(opts.output), report);
    console.log(JSON.stringify(compact(report), null, 2));
    return;
  }
  const p = loadPlan();
  if (action === "status") return console.log(JSON.stringify(status(p), null, 2));
  if (action === "prompt") {
    const req = makeRequest(p, opts.stage, integer("limit", 5, 1, 50));
    if (!req.taskIds.length) return console.log("No pending tasks");
    const file = path.resolve(opts.output ?? path.join(WORK, "requests", req.stage + "-" + sha(req).slice(0, 12) + ".json"));
    write(file, req);
    writeText(file + ".txt", req.prompt);
    return console.log(JSON.stringify({ request: file, prompt: file + ".txt", tasks: req.taskIds.length }));
  }
  if (action === "ingest") {
    assert(opts.request && opts.input, "--request and --input are required");
    const count = ingest(p, read(path.resolve(opts.request)), parseResponse(fs.readFileSync(path.resolve(opts.input), "utf8")));
    return console.log("Imported " + count);
  }
  if (action === "generate" || action === "review") {
    assert(opts.command, "--command is required; alternatively use prompt and ingest");
    const limit = integer("limit", 10, 1, 5000), batchSize = integer("batch-size", 5, 1, 50);
    let done = 0;
    while (done < limit) {
      const req = makeRequest(p, action, Math.min(batchSize, limit - done));
      if (!req.taskIds.length) break;
      const file = path.join(WORK, "requests", action + "-" + sha(req).slice(0, 12) + ".json");
      write(file, req);
      const results = invoke(opts.command, req.prompt);
      write(file + ".response.json", results);
      done += ingest(p, req, results);
      console.log(action + ": " + done + "/" + limit);
    }
    return console.log(JSON.stringify(status(p), null, 2));
  }
  if (action === "retry-rejected") {
    let count = 0;
    for (const t of p.tasks) {
      const q = draft(t), r = review(t, q);
      if (r?.verdict !== "reject") continue;
      assert(!loadBankIds.has(t.id), "cannot reset published item " + t.id);
      const folder = path.join(WORK, "archive", t.id, sha(q).slice(0, 16) + "-" + Date.now());
      write(path.join(folder, "draft.json"), q);
      write(path.join(folder, "review.json"), r);
      fs.unlinkSync(reviewFile(t.id));
      fs.unlinkSync(draftFile(t.id));
      count++;
    }
    return console.log("Archived rejected drafts: " + count);
  }
  if (action === "publish") {
    const s = status(p);
    assert(opts.partial || s.accepted === s.planned, "not all tasks accepted; use --partial only to publish accepted items");
    const bank = loadBank(), map = new Map(bank.map(q => [q.id, q]));
    let added = 0;
    for (const t of p.tasks) {
      const q = draft(t);
      if (review(t, q)?.verdict !== "accept") continue;
      if (map.has(t.id)) {
        assert(sha(map.get(t.id)) === sha(q), "published ID collision " + t.id);
      } else {
        map.set(t.id, q);
        added++;
      }
    }
    const questions = checkBank(c, [...map.values()]);
    if (added) write(BANK, { schemaVersion: 1, curriculumVersion: manifest.curriculumVersion, questions });
    return console.log(JSON.stringify({ added, total: questions.length, bank: BANK }, null, 2));
  }
  throw new Error("unknown command " + action);
}
try { main(); } catch (e) { console.error("ERROR:", e.message); process.exitCode = 1; }
