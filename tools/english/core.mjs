// Pure planning, validation and prompt construction; no provider or filesystem dependencies.
function assert(ok,msg){if(!ok)throw new Error(msg)}

function rng(seed){let n=seed>>>0;return()=>{n=(Math.imul(1664525,n)+1013904223)>>>0;return n/4294967296}}

function isText(x){return typeof x==="string"&&x.trim().length>0}

function unique(a){return Array.isArray(a)&&new Set(a).size===a.length}

function normalize(s){return s.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\s]/gu,"")}

function words(s){return (s.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g)||[]).length}

function japanese(s){return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s)}

function corpus(manifest,items){
 const skills=new Map(items.map(i=>[i.id,i]));assert(skills.size===items.length&&items.length===manifest.total,"invalid master count or duplicate ID");
 return {manifest,skills,topics:new Map(manifest.topics.map(t=>[t.id,t])),items};
}

function coverage(c,questions){
 const directions=c.manifest.directions, byDirection={};
 for(const direction of directions){
  const eligible=c.items.filter(i=>i.directions.includes(direction)), stats=Object.fromEntries(eligible.map(i=>[i.id,{primary:0,secondary:0}]));
  const qs=questions.filter(q=>q.direction===direction);
  for(const q of qs){for(const [key,kind] of [["primarySkillIds","primary"],["secondarySkillIds","secondary"]])for(const id of q[key]||[]){assert(stats[id],`unknown/ineligible skill ${id}`);stats[id][kind]++}}
  const categories={};for(const i of eligible){const s=stats[i.id],g=categories[i.category]??={total:0,covered:0,primaryCovered:0,appearances:0};g.total++;if(s.primary+s.secondary)g.covered++;if(s.primary)g.primaryCovered++;g.appearances+=s.primary+s.secondary}
  byDirection[direction]={questions:qs.length,total:eligible.length,covered:eligible.filter(i=>stats[i.id].primary+stats[i.id].secondary>0).length,primaryCovered:eligible.filter(i=>stats[i.id].primary>0).length,unseenPriorityS:eligible.filter(i=>i.priority==="S"&&!stats[i.id].primary&&!stats[i.id].secondary).map(i=>i.id),categories,skills:stats};
 }
 return byDirection;
}

function plan(c,bank,counts,seed=42){
 assert(Number.isSafeInteger(seed)&&seed>=0&&seed<=4294967295,"seed must be uint32");
 const random=rng(seed), cov=coverage(c,bank), tasks=[], usedIds=new Set(bank.map(q=>q.id));
 const weights=[3,3,3,2,2,1,1], topicCycle=c.manifest.topics.flatMap((t,i)=>Array(weights[i]||1).fill(t.id));
 const affinities={"science-research":["research","evidence-method","statistics","logic","physical-science","biology-health","research-method","evaluation","evidence","academic-description"],"engineering-technology":["technology","engineering","technology-engineering","physical-science","roles-relationships"],"society-policy":["policy","society","economy-policy","policy-solution","constraints-risk"],"economy-industry":["economy","statistics","quantity-change","quantity","comparison","economy-policy"],"environment-energy":["energy-environment","environment-energy","quantity-change","cause-result"],"psychology-education":["cognition","biology-health","communication-cognition"],"humanities-other":["logic","abstract-properties","relations","contrast-logic","argument","academic-writing"]};
 const slots=[["grammar","collocation","vocabulary"],["syntax","collocation","vocabulary"],["grammar","expression","vocabulary"],["syntax","collocation","expression"],["vocabulary","collocation","expression"]];
 for(const direction of c.manifest.directions){
  const count=counts[direction]??0;assert(Number.isSafeInteger(count)&&count>=0&&count<=5000,"invalid count");
  const st=cov[direction].skills, eligible=c.items.filter(i=>i.directions.includes(direction));let serial=0;
  for(let n=0;n<count;n++){
   let id;do{id=`original.${direction}.${String(++serial).padStart(6,"0")}`}while(usedIds.has(id));usedIds.add(id);
   const seq=cov[direction].questions+n, topicId=topicCycle[seq%topicCycle.length], primarySkillIds=[],secondarySkillIds=[];
   const select=(category,primary)=>{
    const candidates=eligible.filter(i=>i.category===category&&!primarySkillIds.includes(i.id)&&!secondarySkillIds.includes(i.id));
    const ranked=candidates.map(i=>{const s=st[i.id],total=s.primary+s.secondary;return {i,score:(total===0?10:0)-total*2-(primary?s.primary*3:0)+({S:3,A:1,B:0}[i.priority]||0)+(affinities[topicId]?.includes(i.group)?2:0)+random()}}).sort((a,b)=>b.score-a.score);
    assert(ranked.length,"no candidate for "+category);const k=ranked[0].i.id;(primary?primarySkillIds:secondarySkillIds).push(k);st[k][primary?"primary":"secondary"]++;
   };
   let cats=slots[seq%slots.length];if(direction==="ja-en"&&seq%5===0)cats=["expression","collocation","vocabulary"];
   for(const cat of cats)select(cat,true);
   select("vocabulary",false);select("collocation",false);
   tasks.push({id,direction,topicId,primarySkillIds,secondarySkillIds});
  }
 }
 return {schemaVersion:1,curriculumVersion:c.manifest.curriculumVersion,seed,tasks};
}

function checkPlan(c,p){
 assert(p.schemaVersion===1&&p.curriculumVersion===c.manifest.curriculumVersion&&Array.isArray(p.tasks),"invalid plan/version");
 assert(unique(p.tasks.map(t=>t.id)),"duplicate plan ID");
 for(const t of p.tasks){assert(c.manifest.directions.includes(t.direction)&&c.topics.has(t.topicId)&&new RegExp("^original\\."+t.direction+"\\.\\d{6,}$").test(t.id),`invalid task ${t.id}`);assert(unique(t.primarySkillIds)&&t.primarySkillIds.length>=1&&t.primarySkillIds.length<=3&&unique(t.secondarySkillIds)&&t.secondarySkillIds.length<=5&&unique([...t.primarySkillIds,...t.secondarySkillIds]),`invalid tags ${t.id}`);for(const id of [...t.primarySkillIds,...t.secondarySkillIds])assert(c.skills.get(id)?.directions.includes(t.direction),`invalid skill ${id}`)}
 return p;
}

function checkQuestion(c,t,q){
 assert(q&&q.id===t.id&&q.direction===t.direction&&q.topicId===t.topicId&&q.sourceType==="original"&&q.curriculumVersion===c.manifest.curriculumVersion,`metadata mismatch ${t.id}`);
 assert(unique(q.primarySkillIds)&&q.primarySkillIds.length===t.primarySkillIds.length&&t.primarySkillIds.every(id=>q.primarySkillIds.includes(id)),`primary skills mismatch ${t.id}`);
 assert(unique(q.secondarySkillIds)&&q.secondarySkillIds.every(id=>t.secondarySkillIds.includes(id)),`secondary skills mismatch ${t.id}`);
 assert(typeof q.context==="string"&&isText(q.prompt)&&q.prompt.length<=1500&&q.context.length<=2000,`bad prompt/context ${t.id}`);
 assert(Array.isArray(q.modelAnswers)&&q.modelAnswers.length>=1&&q.modelAnswers.length<=4&&q.modelAnswers.every(isText)&&unique(q.modelAnswers.map(normalize)),`bad answers ${t.id}`);
 const sourceJa=t.direction==="ja-en";assert(japanese(q.prompt)===sourceJa&&(sourceJa? q.prompt.trim().length>=25:words(q.prompt)>=15),`wrong prompt language/length ${t.id}`);
 if(q.context.trim())assert(japanese(q.context)===sourceJa,`wrong context language ${t.id}`);
 assert(q.modelAnswers.every(a=>japanese(a)!==sourceJa&&(sourceJa?words(a)>=8:a.length>=15)),`wrong answer language/length ${t.id}`);
 assert(isText(q.explanationJa)&&japanese(q.explanationJa),`missing explanation ${t.id}`);
 assert(Array.isArray(q.rubric)&&q.rubric.length>=2&&q.rubric.every(x=>isText(x.criterionJa)&&japanese(x.criterionJa)&&Number.isInteger(x.points)&&x.points>0)&&q.rubric.reduce((n,x)=>n+x.points,0)===100,`rubric must total 100 ${t.id}`);
 const tagged=[...q.primarySkillIds,...q.secondarySkillIds];
 assert(Array.isArray(q.skillEvidence)&&unique(q.skillEvidence.map(e=>e.skillId))&&q.skillEvidence.length===tagged.length&&tagged.every(id=>q.skillEvidence.some(e=>e.skillId===id&&isText(e.evidence)&&isText(e.noteJa)&&[q.prompt,...q.modelAnswers].some(s=>s.includes(e.evidence)))),`missing literal skill evidence ${t.id}`);
 return q;
}

function checkBank(c,bank){
 assert(Array.isArray(bank)&&unique(bank.map(q=>q.id)),"duplicate bank IDs");
 assert(unique(bank.map(q=>normalize(q.prompt))),"duplicate bank prompts");
 for(const q of bank){checkPlan(c,{schemaVersion:1,curriculumVersion:c.manifest.curriculumVersion,tasks:[q]});checkQuestion(c,q,q)}
 return bank;
}

function generationPrompt(c,tasks){
 const payload=tasks.map(t=>({...t,topic:c.topics.get(t.topicId).labelJa,primary:t.primarySkillIds.map(id=>c.skills.get(id)),secondary:t.secondarySkillIds.map(id=>c.skills.get(id))}));
 return `あなたは大学編入向け英語教材の執筆者。次の計画に対し独自の翻訳問題を1件ずつ作成。既存過去問の転載禁止。科学・社会等の自然な説明文。en-ja は標準30〜50語の英語、ja-en は自然な学術日本語（目安60〜120字）。必要なら同じ言語の前後文を context に入れる（不要なら空文字）。文脈に依存する指示語は解決可能に。架空の数値・研究は仮定だと明示し、未確認の固有名・研究結果を断定しない。主技能は全て自然に使い、補助技能は実際に現れるもののみ残す。和訳では対象英文に、英訳では模範英文または正当な別解に技能の根拠があること。指定熟語を使わない自然な英訳も正解とする。各技能の evidence は prompt または modelAnswers 内の完全一致部分文字列とし、noteJa で用法を説明。rubric の points は正の整数で計100。日本語の解説。JSON配列のみ、Markdown禁止。各要素のキーは id, sourceType ("original"), curriculumVersion ("${c.manifest.curriculumVersion}"), direction, topicId, primarySkillIds, secondarySkillIds, context, prompt, modelAnswers (文字列配列), explanationJa, rubric (criterionJa, points のオブジェクト配列), skillEvidence (skillId, evidence, noteJa の配列)。IDと主技能を変更しない。\n計画:\n${JSON.stringify(payload)}`;
}

function reviewPrompt(c,questions){
 return `あなたは執筆者とは独立した厳格な英語教材校閲者。次の問題を原文から再検討し、文法と自然さ、意味・数値・因果・否定の忠実性、曖昧な文脈、事実の扱い、全技能タグの実在性、採点基準と別解の妥当性を確認。問題や解答を修正して返さず、少しでも重大な問題があれば reject。英訳は自然な別表現を許容すること。JSON配列のみ。各要素は {"id":"元のID","verdict":"accept または reject","issues":["日本語の具体的な問題点"]}。accept は issues を空配列。reject は1件以上。全IDを1回ずつ返す。\n${JSON.stringify(questions.map(q=>({question:q,skills:[...q.primarySkillIds,...q.secondarySkillIds].map(id=>c.skills.get(id))})))}`;
}

function checkReview(q,r){assert(r&&r.id===q.id&&["accept","reject"].includes(r.verdict)&&Array.isArray(r.issues)&&r.issues.every(isText)&&(r.verdict==="accept"?r.issues.length===0:r.issues.length>0),`invalid review ${q.id}`);return r;}

function parseResponse(s){const v=s.trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"");const a=JSON.parse(v);assert(Array.isArray(a),"response must be JSON array");return a;}

function matchBatch(tasks,results,check){assert(Array.isArray(results)&&results.length===tasks.length&&unique(results.map(x=>x.id)),"response IDs/count mismatch");const map=new Map(results.map(q=>[q.id,q]));return tasks.map(t=>check(t,map.get(t.id)))}

export { assert, rng, isText, unique, normalize, words, japanese, corpus, coverage, plan, checkPlan, checkQuestion, checkBank, generationPrompt, reviewPrompt, checkReview, parseResponse, matchBatch };
