/* ASCENT English: browser state stays separate from the existing study log. */
(() => {
  const KEY="ascent.english.v1";
  const root=()=>document.getElementById("english-root");
  const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const date=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
  let state={attempts:[],drafts:{},days:{}}, storageError="";
  try{const raw=localStorage.getItem(KEY);if(raw){const v=JSON.parse(raw);if(!Array.isArray(v.attempts)||!v.drafts||!v.days)throw Error("Invalid history");state=v;}}catch(e){storageError="英語履歴の読み込みに失敗しました。上書きせず、ブラウザの保存データを確認してください。";}
  function save(){if(storageError)return;try{localStorage.setItem(KEY,JSON.stringify(state));}catch(e){storageError="英語履歴を保存できません。画面からバックアップを出力してください。";}}
  let questions=[],topics={},loaded=false,error="",loading=false,job=null,jobError="",jobBusy=false,busy=false,mode="daily",selected=null,feedback=null,feedbackAnswer="",gradeError="",pollTimer=null;
  const byId=id=>questions.find(q=>q.id===id);
  const attempts=id=>state.attempts.filter(a=>a.id===id);
  const latest=id=>attempts(id).at(-1);
  const countToday=()=>state.attempts.filter(a=>a.day===date()).length;
  const label=d=>d==="en-ja"?"英文和訳":"和文英訳";
  async function api(p,body){
    const res=await fetch("/api/english/"+p,body===undefined?{cache:"no-store"}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    let data;try{data=await res.json();}catch(e){throw Error("ローカル添削サーバーで起動してください。node tools/english/server.mjs");}
    if(!res.ok)throw Error(data.error||"通信エラー");
    return data;
  }
  function daily(){
    const d=date(), saved=state.days[d];
    if(saved&&saved.length)return saved.filter(id=>byId(id));
    if(!questions.length)return [];
    const order=Number(d.slice(-2))%2?["en-ja","ja-en","en-ja"]:["ja-en","en-ja","ja-en"];
    const ids=[],score=q=>latest(q.id)?[1,latest(q.id).feedback.score,latest(q.id).at]:[0,0,""];
    const compare=(a,b)=>{const x=score(a),y=score(b);return x[0]-y[0]||x[1]-y[1]||x[2].localeCompare(y[2])||a.id.localeCompare(b.id);};
    for(const direction of order){
      const available=questions.filter(q=>!ids.includes(q.id)).sort(compare);
      const q=available.find(q=>q.direction===direction)||available[0];
      if(q)ids.push(q.id);
    }
    state.days[d]=ids;save();return ids;
  }
  function choose(){
    if(mode==="daily"){const ids=daily();selected=ids.find(id=>!state.attempts.some(a=>a.id===id&&a.day===date()))||null;}
    else{const pool=questions.filter(q=>mode==="all"||q.direction===mode|| (mode==="review"&&latest(q.id)&&latest(q.id).feedback.score<80));
      pool.sort((a,b)=>Number(!!latest(a.id))-Number(!!latest(b.id))||(latest(a.id)?.feedback.score??0)-(latest(b.id)?.feedback.score??0)||a.id.localeCompare(b.id));
      selected=pool[0]?.id||null;}
  }
  async function load(){
    if(loading)return;loading=true;error="";
    if(!busy)paint();
    try{const data=await api("questions");questions=data.questions;topics=Object.fromEntries(data.topics.map(t=>[t.id,t.labelJa]));loaded=true;if(!byId(selected)&&!feedback)choose();}
    catch(e){error=e.message;}
    finally{loading=false;paint();}
    await poll();
  }
  function section(title,content){return '<section class="english-section"><h3>'+esc(title)+'</h3>'+content+'</section>';}
  function feedbackHtml(g,answer){
    return '<div class="panel english-feedback"><div class="english-score"><div><div class="eyebrow">AI FEEDBACK</div><div class="english-number">'+esc(g.score)+'<small> / 100</small></div></div><p>'+esc(g.summaryJa)+'</p></div>'+
      section("あなたの解答",'<div class="english-plain">'+esc(answer)+'</div>')+
      section("最優先で直す箇所",g.corrections.length?g.corrections.map(x=>'<div class="english-correction"><div class="english-source">'+esc(x.source)+'</div><div><span class="english-mini">解答</span> '+esc(x.answer||"未訳")+'</div><div><span class="english-mini">改善</span> '+esc(x.fix)+'</div><p class="note">'+esc(x.whyJa)+'</p></div>').join(""):'<p>大きな誤訳は指摘されていません。</p>')+
      section("構文の理解",'<div class="english-plain">'+esc(g.structureJa)+'</div>')+
      section("模範解答・別解",g.modelAnswers.map((a,i)=>'<div class="english-model"><div class="eyebrow">'+(i===0?"MODEL ANSWER":"ALTERNATIVE "+i)+'</div><div class="english-plain">'+esc(a)+'</div></div>').join(""))+
      section("覚える語彙・熟語",g.expressions.map(x=>'<div class="english-expression"><strong>'+esc(x.term)+'</strong><div>'+esc(x.meaningJa)+'</div><small>'+esc(x.example)+'</small></div>').join("")||'<p>追加の重要表現はありません。</p>')+
      '<details class="english-section"><summary>採点基準ごとの得点</summary>'+g.criteria.map(x=>'<div class="english-criterion"><div><strong>'+esc(x.criterionJa)+'</strong><p class="note">'+esc(x.reasonJa)+'</p></div><strong>'+x.points+' / '+x.max+'</strong></div>').join("")+'</details>'+
      '<details class="english-section"><summary>教材の補足解説</summary><p class="english-plain">'+esc(g.explanationJa)+'</p></details>'+
      section("次の問題で意識すること",'<p>'+esc(g.nextStepJa)+'</p>')+'</div>';
  }
  function paint(){
    const el=root();if(!el)return;
    const q=byId(selected), ids=loaded?daily():[], completed=ids.filter(id=>state.attempts.some(a=>a.id===id&&a.day===date())).length;
    const nJa=questions.filter(q=>q.direction==="en-ja").length,nEn=questions.length-nJa;
    const latestAttempts=state.attempts.slice().reverse().slice(0,12);
    el.innerHTML='<div class="english-layout"><div class="english-main">'+
      '<div class="panel english-overview"><div><div class="eyebrow">TRANSLATION PRACTICE</div><h2>今日の英語演習</h2><p class="note">和訳・英訳を1日3問。回答は改行を含めて提出できます。</p></div><div class="english-number">'+completed+'<small> / 3</small></div><div class="english-track"><i style="width:'+Math.min(100,completed/3*100)+'%"></i></div></div>'+
      '<div class="english-tabs">'+[["daily","今日の3問"],["all","全問題"],["en-ja","和訳"],["ja-en","英訳"],["review","復習（80点未満）"]].map(([m,l])=>'<button class="secondary '+(m===mode?"english-active":"")+'" data-en="mode" data-mode="'+m+'" '+(busy?"disabled":"")+'>'+l+'</button>').join("")+'</div>'+
      (storageError?'<p class="english-error">'+esc(storageError)+'</p>':"")+
      (error?'<div class="panel"><p class="english-error">'+esc(error)+'</p><button class="secondary" data-en="reload">再接続</button></div>':"")+
      (loading&&!loaded?'<div class="panel">問題バンクを読み込み中...</div>':"")+
      (q?'<div class="panel english-question"><div class="english-question-meta"><span class="tag">'+label(q.direction)+'</span><span class="note">'+esc(topics[q.topicId]||q.topicId)+'</span><span class="note">'+esc(q.id.split(".").at(-1))+'</span></div><h2>次の'+(q.direction==="en-ja"?"英文を日本語":"日本文を英語")+'に訳しなさい。</h2>'+
      (q.context?'<div class="english-context"><div class="eyebrow">CONTEXT</div><p class="english-plain">'+esc(q.context)+'</p></div>':"")+
      '<p class="english-prompt '+(q.direction==="en-ja"?"latin":"")+'">'+esc(q.prompt)+'</p>'+
      (feedback?'<button class="primary" data-en="next">次の問題へ</button> <button class="secondary" data-en="retry">もう一度解く</button>':
      '<label for="english-answer" class="field">解答</label><textarea id="english-answer" rows="7" maxlength="8000" ' +(busy?"disabled":"")+' placeholder="ここに解答を入力">'+esc(state.drafts[q.id]||"")+'</textarea><div class="english-actions"><span class="note">自動保存 / Ctrl・⌘ + Enterで提出</span><button class="secondary" data-en="skip" '+(busy?"disabled":"")+'>スキップ</button><button class="primary" data-en="submit" '+(busy||job?.state==="running"?"disabled":"")+'>'+(busy?"添削中…":"提出してAI添削")+'</button></div>')+
      (gradeError?'<p role="alert" class="english-error">'+esc(gradeError)+'</p>':"")+'</div>':loaded?'<div class="panel"><h2>'+(mode==="daily"&&questions.length?"今日の演習は完了！":"出題できる問題がありません")+'</h2><p class="note">問題バンクの追加生成、または別の演習モードを選んでください。</p></div>':"")+
      (feedback?feedbackHtml(feedback,feedbackAnswer):"")+
      (mode!=="daily"&&questions.length?'<div class="panel"><h3>問題を選ぶ</h3><select id="english-picker" ' +(busy?"disabled":"")+' ><option value="">問題番号を選択</option>'+questions.filter(q=>mode==="all"||q.direction===mode||(mode==="review"&&latest(q.id)&&latest(q.id).feedback.score<80)).map(q=>'<option value="'+esc(q.id)+'" '+(q.id===selected?"selected":"")+'>'+esc(label(q.direction)+" / "+q.id.split(".").at(-1)+" / "+(topics[q.topicId]||q.topicId)+(latest(q.id)?" / "+latest(q.id).feedback.score+"点":" / 未回答"))+'</option>').join("")+'</select></div>':"")+
      '</div><aside class="english-rail"><div class="panel"><div class="eyebrow">QUESTION BANK</div><h3>問題バンク</h3><div class="english-number">'+questions.length+'<small> / 300</small></div><div class="english-count"><span>和訳</span><strong>'+nJa+' / 150</strong></div><div class="english-count"><span>英訳</span><strong>'+nEn+' / 150</strong></div><button class="secondary english-wide" data-en="reload" '+(busy?"disabled":"")+'>再読み込み</button><button class="primary english-wide" data-en="generate" '+(busy||jobBusy||job?.state==="running"||(nJa>=150&&nEn>=150)?"disabled":"")+'>'+(job?.state==="running"?"追加生成中…":"不足分を300問まで生成")+'</button><p class="note">Claude Codeをローカルで実行。生成・校閲の利用枠を消費します。</p>'+
      (job?'<details '+(job.state==="running"?"open":"")+'><summary>生成ログ / '+esc(job.state)+'</summary><pre class="english-log">'+esc(job.log||"開始しています")+'</pre></details>':"")+(jobError?'<p class="english-error">'+esc(jobError)+'</p>':"")+'</div>'+
      '<div class="panel"><div class="eyebrow">PRACTICE HISTORY</div><h3>回答履歴</h3><div class="english-count"><span>累計</span><strong>'+state.attempts.length+'回</strong></div><div class="english-count"><span>今日の回答</span><strong>'+countToday()+'回</strong></div>'+latestAttempts.map((a,i)=>'<button class="english-history" data-en="history" data-index="'+(state.attempts.length-1-i)+'"><span>'+esc(label(a.direction))+'<small>'+esc(a.day)+' · '+esc(a.id.split(".").at(-1))+'</small></span><strong>'+a.feedback.score+'点</strong></button>').join("")+'<button class="secondary english-wide" data-en="export">英語履歴をバックアップ</button></div></aside></div>';
  }
  function clearFeedback(){feedback=null;feedbackAnswer="";gradeError="";}
  async function submit(){
    const q=byId(selected);if(!q||busy||feedback||job?.state==="running")return;
    const answer=(document.getElementById("english-answer")?.value||"").trim();
    if(!answer){gradeError="解答を入力してください。";paint();return;}
    state.drafts[q.id]=answer;save();busy=true;gradeError="";paint();
    try{const data=await api("grade",{id:q.id,answer});feedback=data.feedback;feedbackAnswer=answer;state.attempts.push({id:q.id,direction:q.direction,day:date(),at:new Date().toISOString(),answer,feedback});delete state.drafts[q.id];save();}
    catch(e){gradeError=e.message+"。解答は保存されています。再提出できます。";}
    finally{busy=false;paint();}
  }
  async function poll(){
    try{const d=await api("generation");const old=job?.state;job=d.job;jobError="";
      if(root()&&!busy){const a=document.getElementById("english-answer"),focused=document.activeElement===a;if(!focused)paint();}
      if(old==="running"&&job?.state!=="running"&&!loading){await load();return;}
    }catch(e){jobError=e.message;}
    if(pollTimer)clearTimeout(pollTimer);
    if(job?.state==="running")pollTimer=setTimeout(poll,4000);
  }
  document.addEventListener("input",e=>{if(e.target.id==="english-answer"&&selected){state.drafts[selected]=e.target.value;save();}});
  document.addEventListener("change",e=>{if(e.target.id==="english-picker"&&!busy&&e.target.value){selected=e.target.value;clearFeedback();paint();}});
  document.addEventListener("keydown",e=>{if(e.target.id==="english-answer"&&e.key==="Enter"&&(e.metaKey||e.ctrlKey)&&!e.isComposing){e.preventDefault();submit();}});
  document.addEventListener("click",async e=>{
    const b=e.target.closest("[data-en]");if(!b||!root())return;
    const a=b.dataset.en;if(busy&&a!=="export")return;
    if(a==="mode"){mode=b.dataset.mode;clearFeedback();choose();paint();}
    if(a==="submit")await submit();
    if(a==="retry"){clearFeedback();paint();}
    if(a==="next"||a==="skip"){
      const previous=selected;clearFeedback();
      const pool=mode==="daily"?daily():questions.filter(q=>mode==="all"||q.direction===mode||(mode==="review"&&latest(q.id)&&latest(q.id).feedback.score<80)).map(q=>q.id);
      if(mode==="daily"&&a==="next")choose();
      else{const i=pool.indexOf(previous);selected=pool.length>1?pool[(i+1)%pool.length]:null;}
      paint();
    }
    if(a==="reload")await load();
    if(a==="history"){const h=state.attempts[Number(b.dataset.index)];if(!h)return;mode="all";selected=h.id;feedback=h.feedback;feedbackAnswer=h.answer;gradeError="";paint();}
    if(a==="export"){const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:"application/json"}));const link=document.createElement("a");link.href=url;link.download="ascent-english-"+date()+".json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    if(a==="generate"){
      if(!confirm("不足分を生成・校閲します。Claudeの利用枠を消費します。開始しますか？"))return;
      jobBusy=true;paint();try{job=(await api("generation",{})).job;await poll();}catch(e){jobError=e.message;}finally{jobBusy=false;paint();}
    }
  });
  window.AscentEnglish={shell:()=>'<div id="english-root"></div>',mount(){paint();if(!loaded&&!loading)load();else poll();}};
})();
