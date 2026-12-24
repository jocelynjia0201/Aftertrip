'use strict';
const $ = id => document.getElementById(id);
const show = (id, on) => $(id).hidden = !on;
const val = id => $(id).value;
const put = (id, text) => $(id).textContent = text;
let pages=[], assets=[], current, decision='';
let state, busy=false, timer;
const directLabel='生成脚本';
const effortNames={high:'高',xhigh:'极高',ultra:'Ultra'};
const effortOf=item=>item?.session?.confirmedEffort??item?.session?.effort??item?.settings?.effort??'ultra';
const astraLabel=effort=>'Astra 6.3 · '+effortNames[effort];
const supportsEfforts=()=>Array.isArray(state.efforts)&&Object.keys(effortNames).every(e=>state.efforts.includes(e));
const oldDesk='当前工作台只支持 Ultra。请打开新版工作台使用高、极高。';
const supported=item=>supportsEfforts()||effortOf(item)==='ultra';
let includeSound=true, otherJob=false, draft=null;
function note(text, linger=6000) {
  clearTimeout(timer);
  put('notice',text);show('notice',true);
  if(linger) timer=setTimeout(()=>show('notice',false),linger);
}
async function api(path, data) {
  const opts=data===undefined?{}:{method:'POST',headers:{'X-Aftertrip':'1','Content-Type':data instanceof File?'application/octet-stream':'application/json'},body:data instanceof File?data:JSON.stringify(data)};
  const res=await fetch('/'+path,opts);
  const result=await res.json();
  if(!res.ok) throw Error(result.error);
  return result;
}
async function task(label,fn) {
  if(busy)return;
  busy=true; note(label,0);
  const locks=[...document.querySelectorAll('button:not(dialog button):not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled)')];
  locks.forEach(e=>e.disabled=true);
  try{await fn();show('notice',false)}
  catch(e){note(e.message||'操作失败，请检查本机服务。',9000)}
  finally{busy=false;locks.forEach(e=>e.disabled=false);availability()}
}
function el(tag,text,fn) {
  const e=document.createElement(tag);e.textContent=text;
  if(fn)e.onclick=fn;
  return e;
}

document.querySelector('nav [data-tab=make]').onclick=()=>{
  $('player').pause();
  window.scrollTo(0,0);
};
function availability(){
  if(!state)return;
  const codex=state.codex?.loggedIn;
  const locked=busy||otherJob||!codex||!supported(draft||current);
  $('plan').disabled=$('replace').disabled=$('reroll').disabled=locked;
  $('renderScript').disabled=locked||!draft||!$('scriptOptions').querySelector('input:checked');
  put('mode',astraLabel(effortOf(draft||current)));
  show('plan',!draft);
  put('planState',!supportsEfforts()?oldDesk:!codex?'未检测到本机 Codex 的 ChatGPT 登录。请登录后重新打开。':
    draft?'修改素材或行程后需重新生成脚本。本次结果保留在「最近的脚本」。':
    '这一步只生成文字。写脚本和制作视频都会使用 ChatGPT 账号额度。');
}

// A local draft link restores the result, never a selection or consent.
function setDraft(value){
  draft=value;
  const url=new URL(location.href);
  if(value)url.searchParams.set('draft',value.id);
  else url.searchParams.delete('draft');
  if(url.href!==location.href)history.replaceState(null,'',url);
}
function resetIdeas(){
  decision='';
  show('concept',false);put('reply','');put('plan',directLabel);
  setDraft(null);
  $('scriptOptions').replaceChildren();
  $('renderScript').disabled=true;
  show('scriptPanel',false);show('decisionPanel',false);
  show('scriptIntro',true);show('moviePanel',false);
  $('player').pause();show('player',false);show('download',false);
  if(!otherJob)show('directorProgress',false);
  if(current){
    show('revise',false);show('reviewDetails',false);
    current=null;
  }
  availability();
}
$('trip').oninput=resetIdeas;
function stamp(seconds){
  const ms=Math.round(seconds*1000);
  return Math.floor(ms/60000)+':'+((ms%60000)/1000).toFixed(3).padStart(6,'0');
}
function span(s){return stamp(s.start)+' 至 '+stamp(s.end)}

async function load(file){
  if(file.size>2*1024**3)throw Error('每份视频上限为 2 GB。');
  if(!state)await ready;
  if(!state)throw Error('未能读取工作台模式，请检查本机服务。');
  const a=await api('import',file);
  a.name=file.name;a.start=0;
  return {...a,scope:'full',end:a.duration};
}
function setScope(a,scope){
  Object.assign(a,{scope,start:0,end:scope==='full'?a.duration:Math.min(a.duration,6)});
  resetIdeas();list();
}
function sourceLabel(a){
  if(a.kind==='image')return '整张图片';
  return (a.scope==='full'?'整片':'短选段')+' · '+span(a)+' · '+(a.audio?'有原声':'无原声');
}
function list(){
  $('assets').replaceChildren();
  assets.forEach((a,i)=>{
    const row=el('div','');
    const info=el('span',(i+1)+' · '+a.name);
    const label=el('small',sourceLabel(a));
    info.append(el('br',''),label);
    if(a.duration>6){
      const full=a.scope==='full';
      const toggle=el('button',full?'只看短选段':'使用整片',()=>setScope(a,full?'clip':'full'));
      info.append(el('br',''),toggle);
      if(!full){
        const pos=el('input','');
        Object.assign(pos,{type:'range',min:0,max:Math.floor((a.duration-.6)*10)/10,step:.1,value:a.start});
        pos.setAttribute('aria-label','调整第 '+(i+1)+' 段的起点');
        pos.oninput=()=>{
          const range={start:+pos.value,end:Math.min(a.duration,+pos.value+6)};
          Object.assign(a,range);label.textContent=sourceLabel(a);resetIdeas();
        };
        info.append(pos);
      }
    }
    row.append(info,el('button','移除',()=>{assets.splice(i,1);resetIdeas();list()}));
    $('assets').append(row);
  });
}
function accept(files){
  if(busy)return;
  if(files.length+assets.length>6)return note('最多选六份，请先移除不需要的素材。');
  task('正在本机读取素材…',async()=>{
    for(const f of files){assets.push(await load(f));resetIdeas();list()}
  });
}
$('files').onchange=e=>{accept([...e.target.files]);e.target.value=''};
$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('over')};
$('drop').ondragleave=()=>$('drop').classList.remove('over');
$('drop').ondrop=e=>{e.preventDefault();$('drop').classList.remove('over');accept([...e.dataTransfer.files])};

function approval(title,content,terms){
  put('reviewTitle',title);put('terms',terms);
  $('proof').replaceChildren(...content);
  show('sendCount',false);
  $('ok').disabled=false;
  $('proof').scrollTop=0;
  show('notice',false);
  const dialog=$('review');
  return new Promise(resolve=>{
    dialog.onclose=()=>{$('proof').replaceChildren();resolve(dialog.returnValue==='allow')};
    $('ok').onclick=()=>dialog.close('allow');$('cancel').onclick=()=>dialog.close('cancel');
    dialog.returnValue='';dialog.showModal();
  });
}
async function plan(){
  if(!assets.length||(!val('trip').trim()&&!pages.length))throw Error('请先选择素材并添加行程。');
  return requestScripts(assets);
}
function elapsed(p){
  return (p.message||'Astra 正在制作')+' · 已用 '+Math.floor(p.elapsed/60)+' 分 '+Math.floor(p.elapsed%60)+' 秒';
}
// A re-opened tab may observe a job. Never submit it again or overwrite edits.
async function observeJob(){
  try{
    const p=await api('progress');
    if(p.active){
      otherJob=true;
      show('directorProgress',true);
      put('directorProgress',elapsed(p)+'。完成后可在最近的脚本或预演中打开。');
    }else if(otherJob){
      const latest=await api('status');
      state.versions=latest.versions;state.drafts=latest.drafts;
      versions();
      put('directorProgress','本轮已结束。请在最近的脚本或预演中查看已保存的结果。');
      otherJob=false;
    }
  }catch{
    if(otherJob)put('directorProgress','正在重新连接工作台，请勿重复提交。');
  }
  if(!busy)availability();
  if(otherJob)setTimeout(observeJob,4000);
}
async function requestScripts(inputs,replacement=false){
  if(!supported(draft||current))throw Error(oldDesk);
  if(otherJob)throw Error('Astra 正在处理另一项任务，请稍候。');
  if(!state.codex?.loggedIn)throw Error('请先在本机 Codex 登录 ChatGPT。');
  const sources=inputs.map(({id,scope,start,end})=>scope==='clip'?{id,scope,start,end}:{id,scope:'full'});
  const trip=val('trip');
  let previous=current?.note||'';
  const retake='最后一份是补拍的实拍素材，请结合它和上版创意重新构思。';
  let feedback=replacement?retake:decision;
  if(draft){
    const change='请换一组，试试不同的思路。';
    // Discard obsolete automatic constraints when retrying a saved draft.
    feedback=(draft.feedback||'').replace(/(?:^|\n)请换一组，构思与上组不同的三个方向。$/, '')
      .replace(/^请用最后一份补拍实拍替换原来的下一镜。(?=\n|$)/,retake);
    previous=draft.scripts.map(s=>[s.title,s.scene,s.shot].join(' ')).join('\n')||draft.previous||'';
    if(draft.scripts.length&&!feedback.includes(change))feedback=[feedback,change].filter(Boolean).join('\n');
  }
  previous=previous.slice(0,4000);
  const content=inputs.map((a,i)=>el('p',(i+1)+' · '+a.name+'\n'+sourceLabel(a)));
  const effort=el('select',''),level=el('label','Astra 6.3 思考档位');
  effort.id='effort';
  for(const [value,name] of Object.entries(effortNames)){
    if(supportsEfforts()||value==='ultra')effort.add(new Option(name,value));
  }
  effort.value=effortOf(draft||current);
  level.append(effort);
  content.unshift(level);
  const audio=el('input','');
  audio.type='checkbox';audio.checked=inputs.some(a=>a.audio)&&includeSound;
  if(inputs.some(a=>a.audio)){
    const label=el('label','允许使用所选范围的原声');
    label.append(audio);content.push(label);
  }
  if(previous)content.push(el('p','上一版\n'+previous));
  if(feedback)content.push(el('p','本次反馈\n'+feedback));
  if(trip.trim())content.push(el('p','行程与攻略\n'+trip));
  const docs=pages.map((p,i)=>{
    const img=el('img','');img.className='doc';img.src='/page/'+p.id;img.alt='行程第 '+(i+1)+' 页';
    content.push(el('p',img.alt),img);return img;
  });
  const pending=approval(draft?'让 Astra 再想想？':'让 Astra 构思脚本？',content,
    '本次只写文字，不生图、不剪视频。Astra 会按需抽看素材，长片可能看不全。图文、抽帧和获准的声音节选可能发给 OpenAI，使用账号额度。为方便选定后继续制作，Codex 会在本机保留会话记录。');
  put('ok','确认生成脚本');
  const loaded=()=>{
    const missing=docs.some(img=>!img.naturalWidth);
    $('ok').disabled=missing;
    show('sendCount',missing);
    if(missing)put('sendCount',docs.some(img=>img.complete&&!img.naturalWidth)?
      '有行程页无法显示，请取消并重新导入。':'正在载入行程页…');
  };
  for(const img of docs)img.onload=img.onerror=loaded;
  loaded();
  const confirmed=await pending;
  for(const img of docs)img.onload=img.onerror=null;
  if(!confirmed)return;
  put('mode',astraLabel(effort.value));
  const d=await runDirector('scripts',{sources,audio:audio.checked,trip,pages:pages.map(p=>p.id),previous,feedback,effort:effort.value});
  state.drafts.unshift(d);versions();
  openDraft(d,inputs);
}
async function runDirector(op,body){
  show('directorProgress',false);
  note(op==='scripts'?'Astra 正在看素材、构思脚本…':'Astra 正在制作选中的脚本，可能需要几分钟…',0);
  let polling=true;
  const progress=async()=>{
    try{
      const p=await api('progress');
      if(polling&&p.active)note(elapsed(p),0);
    }catch{/* The original request remains authoritative. */}
    if(polling)setTimeout(progress,4000);
  };
  const poll=setTimeout(progress,2500);
  try{
    return await api(op,{via:'codex',consent:true,...body});
  }catch(error){
    observeJob();
    throw error;
  }finally{polling=false;clearTimeout(poll)}
}
function draftAssets(d){
  return d.inputs.map(({asset,scope,start,end},i)=>({...asset,scope,start,end,name:asset.origin+' '+(i+1)}));
}
function openDraft(d,inputs=draftAssets(d)){
  resetIdeas();
  setDraft(d);
  includeSound=d.settings.audio===true;
  restoreInputs(d,inputs);
  show('scriptIntro',false);show('scriptPanel',true);
  const count=d.scripts.length;
  put('scriptTitle',count?'推荐 '+count+' 个脚本':'这次暂无推荐');
  put('scriptHint',astraLabel(effortOf(d))+'　'+(!supported(d)?oldDesk:
    count?'选一个脚本，确认后才制作视频。':'可以补充素材、调整行程，或让 Astra 再想想。'));
  for(const id of ['scriptOptions','skipScript','renderScript'])show(id,count>0);
  d.scripts.forEach((s,i)=>{
    const label=el('label',''),radio=el('input','');
    Object.assign(radio,{type:'radio',name:'script',value:String(i)});
    radio.onchange=availability;
    const title=el('strong',''),shot=el('span','');
    title.append(el('small',String(i+1).padStart(2,'0')),s.title);
    shot.className='shot';shot.append(el('b','现场'),s.shot);
    label.append(title,radio,el('span',s.scene),shot);
    $('scriptOptions').append(label);
  });
  availability();
  $('scriptPanel').scrollIntoView({block:'start'});
}
async function renderSelected(){
  if(!supported(draft))throw Error(oldDesk);
  const checked=$('scriptOptions').querySelector('input:checked');
  if(!draft||!checked||otherJob)return;
  const choice=Number(checked.value),d=draft,s=d.scripts[choice];
  const content=[el('strong',s.title),el('p',s.scene),el('p','现场 · '+s.shot),
    el('p',astraLabel(effortOf(d))+' · 沿用这组脚本的行程和素材 · '+(d.settings.audio?'允许使用原声':'不使用原声'))];
  assets.forEach((a,i)=>content.push(el('small',(i+1)+' · '+a.name+' · '+(a.kind==='image'?'整张图片':span(a))),el('br','')));
  const pending=approval('制作第 '+(choice+1)+' 个脚本的预演？',content,
    '同一 Astra 会话将只制作这一版，可按需多次生图、编程剪辑和检查。图文、抽帧、获准的声音节选和工具输出可能发给 OpenAI。会使用账号额度，可能需要较长时间。');
  put('ok','确认制作预演');
  if(!await pending||d!==draft)return;
  const v=await runDirector('direct',{draft:d.id,choice});
  state.versions.unshift(v);versions();display(v);
}
$('renderScript').onclick=()=>task('准备预演…',renderSelected);
$('reroll').onclick=()=>task('核对素材…',plan);
$('skipScript').onclick=()=>{
  resetIdeas();$('pastDrafts').open=true;
  note('未开始制作。以后可从「最近的脚本」重新选择。');
};
$('plan').onclick=()=>task('核对素材…',plan);

function display(v){
  setDraft(null);
  $('scriptOptions').replaceChildren();
  show('scriptIntro',false);show('scriptPanel',false);show('moviePanel',true);
  show('decisionPanel',v.director===true);show('reselect',state.drafts.some(d=>d.id===v.draft));
  showDecision(v);
  put('plan',directLabel);
  current=v;show('player',true);show('revise',true);show('download',true);
  $('download').href=$('player').src='/movie/'+v.id;
  if(v.director){
    const effort=v.session?.confirmedEffort?effortNames[effortOf(v)]:'按 '+effortNames[effortOf(v)]+' 提交';
    const record=['Astra 报告使用第 '+(v.inputs.findIndex(x=>x.asset.id===v.source.id)+1)+' 份素材'+
      (v.source.kind==='video'?'的 '+span(v.settings):'')+'。'];
    if(v.session?.elapsed)record.push('制作耗时约 '+Math.round(v.session.elapsed)+' 秒。');
    if(v.session?.images)record.push('本轮生成 '+v.session.images+' 张图片。');
    const cut=Number.isFinite(v.cut)?' · 转场约 '+v.cut.toFixed(2)+' 秒':'';
    put('description','预演 '+v.seconds.toFixed(1)+' 秒 · '+effort+cut+'。'+v.method);
    put('reviewLog',record.join(' ')+'\n'+v.review);
    show('reviewDetails',true);$('reviewDetails').open=false;
  }else{
    show('reviewDetails',false);
    put('description',v.studio?'预演 '+v.seconds.toFixed(1)+' 秒 · '+(v.target?.origin||'自绘示意')+' · Astra 自述转场位置 '+v.cut.toFixed(2)+' 秒。'+v.method+' 检查记录（Astra 自述） · '+v.review:
    '第一镜 '+span(v.settings)+' · 预演 '+v.seconds.toFixed(1)+' 秒 · '+v.cut.toFixed(2)+' 秒切到'+v.target.origin+'的'+(v.target.kind==='image'?'图片动画':'视频'));
  }
  showConcept(v);
  put('reply',v.choice?'已记录 · '+v.choice:'');
  $('player').scrollIntoView({block:'center'});
}
function restoreInputs(record,inputs){
  pages=(record.pages||[]).map((id,i)=>({id,label:'行程附件 '+(i+1)}));drawPages();
  assets=inputs;list();$('trip').value=record.trip||'';
}

function restore(v){
  resetIdeas();
  includeSound=v.settings.audio===true;
  // Older saved previews list the two source clips separately.
  const inputs=v.inputs?draftAssets(v):[v.source,v.target].filter(Boolean).map((item,i)=>{
    const start=i?v.settings.offset:v.settings.start;
    return {...item,start,end:i?start+v.settings.tail:v.settings.end,
      scope:item.kind==='image'?'full':'clip',name:item.origin+' '+(i+1)};
  });
  restoreInputs(v,inputs);
  decision=v.choice||'';
  display(v);
}
function showConcept(v){
  show('concept',true);put('conceptTitle',v.note.split('\n')[0]);put('ideaText',v.note.split('\n').slice(1).join('\n'));
}
function versions(){
  state.drafts??=[];
  $('drafts').replaceChildren();
  for(const d of state.drafts.slice(0,20)){
    const label=d.scripts.map(s=>s.title).join(' · ')||'暂无推荐 · '+d.inputs.length+' 份素材';
    $('drafts').append(el('button',effortNames[effortOf(d)]+' · '+label,()=>task('正在打开脚本…',()=>openDraft(d))));
  }
  if(!state.drafts.length)put('drafts','还没有脚本。');
  $('versions').replaceChildren();
  for(const v of state.versions.slice(0,20)){
    const origin=v.director?' · '+effortNames[effortOf(v)]:' · 旧版';
    const mark=v.decision?' · '+(v.decision==='采用'?'已采用':'暂不采用'):'';
    const label=(v.note.split('\n')[0].slice(0,24)||'预演')+origin+' · '+v.seconds.toFixed(1)+' 秒 · '+v.id.slice(0,5)+mark;
    $('versions').append(el('button',label,()=>task('正在恢复这版素材…',()=>restore(v))));
  }
  if(!state.versions.length)put('versions','还没有记录。');
}
function showDecision(v){
  $('adopt').setAttribute('aria-pressed',String(v.decision==='采用'));
  $('decline').setAttribute('aria-pressed',String(v.decision==='暂不采用'));
  put('decisionText',v.decision?(v.decision==='采用'?'已标记为采用。':'暂不采用，预演仍保存在本机。'):'');
}
function markDecision(value){
  if(!current?.director)return;
  task('正在保存选择…',async()=>{
    const v=current;
    const result=await api('decision',{id:v.id,decision:value});
    v.decision=result.decision;
    const saved=state.versions.find(item=>item.id===v.id);
    if(saved)saved.decision=v.decision;
    showDecision(v);versions();
  });
}
$('adopt').onclick=()=>markDecision('采用');
$('decline').onclick=()=>markDecision('暂不采用');
$('reselect').onclick=()=>{
  const d=state.drafts.find(item=>item.id===current?.draft);
  if(d)openDraft(d,assets);
};
function feedback(answer){
  task('正在保存选择…',async()=>{
    const r=await api('feedback',{id:current.id,answer});
    decision=current.choice=r.choice;
    put('plan','按反馈生成脚本');
    put('reply',answer==='可以补拍'?'已记下。导入实拍后会先生成脚本。':'已记下。可以按反馈重新生成脚本。');
  });
}
$('yes').onclick=()=>feedback('可以补拍');
$('no').onclick=()=>feedback('不方便补拍');
$('replace').onclick=()=>$('reshoot').click();
$('reshoot').onchange=e=>{
  const file=e.target.files[0];e.target.value='';
  if(!file||!current)return;
  task('正在检查补拍画面…',async()=>{
    if(assets.length>=6)throw Error('已有六份素材，请先移除不需要的素材，再加入补拍画面。');
    const target=await load(file);
    return requestScripts([...assets,target],true);
  });
};

const ready=api('status').then(r=>{
  state=r;availability();versions();
  const id=new URL(location.href).searchParams.get('draft');
  if(id){
    const d=state.drafts.find(item=>item.id===id);
    if(d)openDraft(d);
    else note('这组脚本不在最近的记录中，请从「最近的脚本」选择。');
  }
  observeJob();
}).catch(()=>note('本机服务没有响应，请重新启动。',0));
function drawPages(){
  $('attachments').replaceChildren();
  pages.forEach((p,i)=>{
    const tile=el('div',''),img=el('img','');
    img.src='/page/'+p.id;img.alt=p.label;
    const preview=el('button','',()=>{$('fullPage').src=img.src;$('zoom').showModal()});
    preview.append(img,el('small',p.label));
    const remove=el('button','×',()=>{pages.splice(i,1);drawPages();resetIdeas()});
    remove.setAttribute('aria-label','移除行程附件 '+(i+1));
    tile.append(preview,remove);$('attachments').append(tile);
  });
}
function attach(files){
  task('正在本机读取行程…',async()=>{
    for(const f of files){
      if(f.size>25*1024**2)throw Error('行程附件每份最多 25 MB。');
      const added=await api('itinerary',f);
      if(pages.length+added.length>24)throw Error('行程附件总计最多 24 页。这份未加入。');
      pages.push(...added);drawPages();resetIdeas();
    }
  });
}
$('closeZoom').onclick=()=>$('zoom').close();
$('importTrip').onclick=()=>$('tripFile').click();
$('tripFile').onchange=e=>{attach([...e.target.files]);e.target.value=''};
$('itinerary').onpaste=e=>{
  const images=[...e.clipboardData.files].filter(f=>f.type.startsWith('image/'));
  if(images.length){e.preventDefault();attach(images)}
};
$('itinerary').ondragover=e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()};
$('itinerary').ondrop=e=>{
  if(e.dataTransfer.files.length){e.preventDefault();attach([...e.dataTransfer.files])}
};
