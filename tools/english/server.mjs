import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {spawn} from "node:child_process";
import {gradePrompt,parseGrade} from "./grader.mjs";
import {corpus,checkBank} from "./core.mjs";

const ROOT=fileURLToPath(new URL("../../",import.meta.url));
const BANK=path.join(ROOT,"data/english/questions.json");
const master=path.join(ROOT,"data/english");
const read=f=>JSON.parse(fs.readFileSync(f,"utf8"));
const manifest=read(path.join(master,"manifest.json"));
const c=corpus(manifest,manifest.files.flatMap(f=>read(path.join(master,f.path)).items));
const staticFiles={"/":"index.html","/index.html":"index.html","/app.js":"app.js","/style.css":"style.css","/english.js":"english.js","/english.css":"english.css"};
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8"};
export function createServer({port=8000,bank=BANK,command=process.env.ASCENT_AI_COMMAND||'["claude","-p","--output-format","text","--tools",""]'}={}){
  const host="127.0.0.1",origin="http://"+host+":"+port;
  const argv=JSON.parse(command);
  if(!Array.isArray(argv)||!argv.length||!argv.every(s=>typeof s==="string"&&s.length))throw Error("Invalid ASCENT_AI_COMMAND");
  let grading=false, job=null, cache=null, cachedText=null;
  function questions(){
    if(!fs.existsSync(bank))return [];
    const text=fs.readFileSync(bank,"utf8");
    if(text!==cachedText){const b=JSON.parse(text);if(b.schemaVersion!==1||b.curriculumVersion!==manifest.curriculumVersion)throw Error("Question bank version mismatch");cache=checkBank(c,b.questions);cachedText=text;}
    return cache;
  }
  function json(res,status,data){res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"});res.end(JSON.stringify(data));}
  async function body(req){
    if(!String(req.headers["content-type"]).startsWith("application/json"))throw Error("JSON required");
    const chunks=[];let size=0;
    for await(const chunk of req){size+=chunk.length;if(size>32000)throw Error("Request too large");chunks.push(chunk);}
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  }
  function grade(q,answer){
    return new Promise((resolve,reject)=>{
      // Disable tools and permission prompts when using the default Claude CLI.
      const child=spawn(argv[0],argv.slice(1),{cwd:ROOT,stdio:["pipe","pipe","pipe"],shell:false,env:process.env});
      let out="",err="",settled=false;
      const finish=(e,value)=>{if(settled)return;settled=true;clearTimeout(timer);e?reject(e):resolve(value);};
      const timer=setTimeout(()=>{child.kill("SIGTERM");finish(Error("AI timeout"));},300000);
      child.on("error",e=>finish(e));
      child.stdout.on("data",x=>{out+=x;if(out.length>2000000){child.kill();finish(Error("AI response too large"));}});
      child.stderr.on("data",x=>{err=(err+x).slice(-2000);});
      child.stdin.on("error",e=>finish(e));
      child.on("close",code=>{if(code!==0)return finish(Error("AI command failed ("+code+"): "+err.slice(-400)));try{finish(null,parseGrade(q,out));}catch(e){finish(e);}});
      child.stdin.end(gradePrompt(q,answer));
    });
  }
  function launch(){
    const child=spawn(process.execPath,[path.join(ROOT,"tools/english/topup.mjs")],{cwd:ROOT,stdio:["ignore","pipe","pipe"],shell:false,env:{...process.env,ASCENT_AI_COMMAND:command}});
    job={state:"running",log:"",code:null};
    const j=job, append=x=>{j.log=(j.log+x.toString()).slice(-16000);};
    child.stdout.on("data",append);child.stderr.on("data",append);
    child.on("error",e=>{j.state="failed";append(e.message);});
    child.on("close",code=>{j.code=code;j.state=code===0?"complete":"failed";});
  }
  return http.createServer(async(req,res)=>{
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if(req.headers.host!==host+":"+port){return json(res,403,{error:"Use "+origin});}
    const url=new URL(req.url,origin);
    try{
      if(req.method==="GET"&&Object.hasOwn(staticFiles,url.pathname)){
        const f=path.join(ROOT,staticFiles[url.pathname]);res.writeHead(200,{"Content-Type":mime[path.extname(f)],"Cache-Control":"no-store"});return res.end(fs.readFileSync(f));
      }
      if(!url.pathname.startsWith("/api/english/"))return json(res,404,{error:"Not found"});
      if(req.headers["sec-fetch-site"]==="cross-site"|| (req.headers.origin&&req.headers.origin!==origin))return json(res,403,{error:"Same-origin only"});
      if(req.method==="POST"&&req.headers.origin!==origin)return json(res,403,{error:"Origin required"});
      if(req.method==="GET"&&url.pathname==="/api/english/health")return json(res,200,{service:"ascent",version:1});
      if(req.method==="GET"&&url.pathname==="/api/english/questions"){
        return json(res,200,{questions:questions().map(({id,direction,topicId,context,prompt})=>({id,direction,topicId,context,prompt})),topics:manifest.topics});
      }
      if(req.method==="GET"&&url.pathname==="/api/english/generation")return json(res,200,{job,grading});
      if(req.method==="POST"&&url.pathname==="/api/english/generation"){
        await body(req);if(job?.state==="running"||grading)return json(res,409,{error:"AI処理中です"});
        if(bank!==BANK)return json(res,400,{error:"Generation requires the default bank"});
        launch();return json(res,202,{job});
      }
      if(req.method==="POST"&&url.pathname==="/api/english/grade"){
        const data=await body(req);
        const q=questions().find(x=>x.id===data.id);
        if(!q||typeof data.answer!=="string"||!data.answer.trim()||data.answer.length>8000)return json(res,400,{error:"問題・解答を確認してください"});
        if(grading||job?.state==="running")return json(res,409,{error:"AI処理中です。完了後に再提出してください"});
        grading=true;
        try{return json(res,200,{feedback:await grade(q,data.answer)});}
        finally{grading=false;}
      }
      return json(res,404,{error:"Not found"});
    }catch(e){if(!res.headersSent)json(res,500,{error:e.message||"処理に失敗しました"});else res.end();}
  });
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const port=Number(process.env.ASCENT_PORT||8000);
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error("Invalid port");
 createServer({port}).listen(port,"127.0.0.1",()=>console.log("ASCENT: http://127.0.0.1:"+port+"/#english"));
}
