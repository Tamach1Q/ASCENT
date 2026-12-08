import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import {createServer} from "./server.mjs";
import {parseGrade,gradePrompt} from "./grader.mjs";
const q={id:"original.en-ja.000001",direction:"en-ja",topicId:"environment-energy",primarySkillIds:["collocation.depend-on"],secondarySkillIds:[],sourceType:"original",curriculumVersion:"0.1.0",context:"",prompt:"The amount of electricity produced by renewable sources can depend on the weather and the capacity of local storage systems.",modelAnswers:["再生可能なエネルギー源から生み出される電力量は、天候や地域の蓄電設備の容量に左右されることがある。"],explanationJa:"依存関係を表す。",rubric:[{criterionJa:"意味の正確性",points:80},{criterionJa:"日本語の自然さ",points:20}],skillEvidence:[{skillId:"collocation.depend-on",evidence:"depend on",noteJa:"依存関係を表す"}]};
const result={criteria:[{points:70,reasonJa:"意味を把握できている。"},{points:18,reasonJa:"ほぼ自然。"}],summaryJa:"おおむね正確です。",corrections:[],structureJa:"長い主語を見極める。",expressions:[{term:"depend on",meaningJa:"～に依存する",example:"It depends on the weather."}],nextStepJa:"主語を先に確定する。"};
test("scores derive from validated rubric and prompt preserves multiline answers",()=>{
 assert.equal(parseGrade(q,JSON.stringify(result)).score,88);
 assert.throws(()=>parseGrade(q,JSON.stringify({...result,criteria:[{points:81,reasonJa:"不正"},{points:18,reasonJa:"自然"}]})));
 assert.ok(gradePrompt(q,"第1文\n第2文").includes(JSON.stringify("第1文\n第2文")));
});
test("local server keeps answers private and grades the full answer",async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),"ascent-server-"));
 const bank=path.join(temp,"bank.json"), mock=path.join(temp,"mock.cjs");
 fs.writeFileSync(bank,JSON.stringify({schemaVersion:1,curriculumVersion:"0.1.0",questions:[q]}));
 fs.writeFileSync(mock,"let p='';process.stdin.setEncoding('utf8');process.stdin.on('data',x=>p+=x);process.stdin.on('end',()=>{if(!p.includes(JSON.stringify('第1文\\n第2文')))process.exit(2);console.log("+JSON.stringify(JSON.stringify(result))+")});");
 const p=net.createServer();await new Promise(resolve=>p.listen(0,"127.0.0.1",resolve));const port=p.address().port;await new Promise(resolve=>p.close(resolve));
 const server=createServer({port,bank,command:JSON.stringify([process.execPath,mock])});
 await new Promise(resolve=>server.listen(port,"127.0.0.1",resolve));
 const origin="http://127.0.0.1:"+port;
 try{
  const questions=await (await fetch(origin+"/api/english/questions")).json();
  assert.equal(questions.questions.length,1);assert.equal(questions.questions[0].modelAnswers,undefined);
  assert.equal((await fetch(origin+"/data/english/questions.json")).status,404);
  const body=JSON.stringify({id:q.id,answer:"第1文\n第2文"});
  const bad=await fetch(origin+"/api/english/grade",{method:"POST",headers:{"Content-Type":"application/json",Origin:"https://example.com"},body});assert.equal(bad.status,403);
  const good=await fetch(origin+"/api/english/grade",{method:"POST",headers:{"Content-Type":"application/json",Origin:origin},body});
  assert.equal(good.status,200);assert.equal((await good.json()).feedback.score,88);
  assert.equal((await fetch(origin+"/english.js")).status,200);
 }finally{await new Promise(resolve=>server.close(resolve));fs.rmSync(temp,{recursive:true,force:true});}
});
