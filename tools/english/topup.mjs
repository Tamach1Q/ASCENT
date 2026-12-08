import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";
const root=fileURLToPath(new URL("../../",import.meta.url));
const work=path.join(root,"tools/english/work-300");
const bank=path.join(root,"data/english/questions.json");
const cli=path.join(root,"tools/english/cli.mjs");
const provider=process.env.ASCENT_AI_COMMAND || '["claude","-p","--output-format","text","--tools",""]';
const reviewer=process.env.ASCENT_REVIEW_COMMAND || provider;
function run(...args){
  const p=spawnSync(process.execPath,[cli,...args,"--work",work,"--bank",bank],{cwd:root,stdio:"inherit",env:process.env});
  if(p.error)throw p.error;
  if(p.status!==0)throw Error("CLI failed: "+args[0]);
}
function counts(){
  const qs=fs.existsSync(bank)?JSON.parse(fs.readFileSync(bank,"utf8")).questions:[];
  return Object.fromEntries(["en-ja","ja-en"].map(d=>[d,qs.filter(q=>q.direction===d).length]));
}
try{
  let c=counts();
  if(c["en-ja"]>=150&&c["ja-en"]>=150){console.log("Target already reached:",c);process.exit(0);}
  if(!fs.existsSync(path.join(work,"plan.json")))run("plan","--en-ja",String(Math.max(0,150-c["en-ja"])),"--ja-en",String(Math.max(0,150-c["ja-en"])));
  // Resume the same plan. Retrying only rejected items preserves accepted drafts.
  for(let pass=0;pass<3;pass++){
    run("retry-rejected");
    run("generate","--command",provider,"--limit","300","--batch-size","5");
    run("review","--command",reviewer,"--limit","300","--batch-size","5");
    run("publish","--partial");
    c=counts();console.log("Published:",c);
    if(c["en-ja"]>=150&&c["ja-en"]>=150)break;
  }
  console.log("Final counts:",c);
  if(c["en-ja"]<150||c["ja-en"]<150){console.log("Some items still need review. Run this command again to resume.");process.exitCode=2;}
}catch(e){console.error(e.message);process.exitCode=1;}
