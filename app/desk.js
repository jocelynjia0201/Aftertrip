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
let includeSound=true, includeCovers=true, otherJob=false, draft=null, viewing='assets';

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
  finally{busy=false;document.body.classList.remove('scanning');locks.forEach(e=>e.disabled=false);availability()}
}
function el(tag,text,fn) {
  const e=document.createElement(tag);e.textContent=text;
  if(fn)e.onclick=fn;
  return e;
}

function autoGrowTrip(){
  const ta=$('trip');
  ta.style.height='auto';
  ta.style.height=Math.min(180,Math.max(30,ta.scrollHeight))+'px';
}

function syncStage(){
  const hasAssets=assets.length>0;
  const hasTrip=Boolean(val('trip').trim()||pages.length);
  let mode=viewing;
  if(mode==='movie'&&!current)mode=draft?'scripts':hasAssets?'trip':'assets';
  if(mode==='scripts'&&!draft)mode=hasAssets?'trip':'assets';
  if(mode==='trip'&&!hasAssets&&!hasTrip)mode='assets';
  viewing=mode;

  const stageGroup=mode==='movie'?'movie':mode==='scripts'?'scripts':'input';
  const stepNum=mode==='movie'?'4':mode==='scripts'?'3':mode==='trip'?'2':'1';
  document.body.dataset.stage=stageGroup;
  document.body.dataset.step=stepNum;

  show('inputStage',true);
  show('scriptPanel',mode==='scripts');
  show('moviePanel',mode==='movie');
  show('summaryBar',mode==='scripts'||mode==='movie');
  show('itinerary',hasAssets||hasTrip||mode!=='assets');
  show('planState',true);
  show('scriptIntro',mode==='assets'&&!hasAssets&&!hasTrip);
  $('filmShell').classList.toggle('has-assets',hasAssets);
  show('filmFooter',hasAssets);
  show('addMoreBtn',assets.length<6);

  let heading='放进已拍的视频', sub='原片只读留在本机。先导入 1–6 份素材，导入后即可写下你的下一站。';
  if(mode==='assets'&&hasAssets){
    heading='管理已导入的素材';
    sub='可调整短选段、继续添加素材，或点击「2 写下行程」输入下一站。';
  }else if(mode==='trip'){
    heading='写下你的下一站';
    sub='补充接下来的行程或攻略，也可以直接拖入或粘贴行程截图、PDF。';
  }else if(mode==='scripts'){
    heading='挑一个想法，先做预演';
    sub='这一步只写了文字。选中有兴趣的脚本并确认后，才会制作视频预演。';
  }else if(mode==='movie'){
    heading='视频预演';
    sub='预览效果已保存在本机。可以采用、重选脚本，或拍完新素材后加入补拍。';
  }
  put('stageNum',stepNum);put('stageHeading',heading);put('stageSub',sub);

  if(stageGroup!=='input'){
    const parts=[];
    if(assets.length)parts.push('已加载 '+assets.length+' 份素材');
    if(pages.length)parts.push(pages.length+' 页行程附件');
    else if(val('trip').trim())parts.push('行程：'+val('trip').trim().slice(0,22)+(val('trip').trim().length>22?'…':''));
    put('summaryInfo',parts.join(' · ')||'当前素材与行程');
  }

  const activeStep=Number(stepNum);
  const hasLinkedDraft=Boolean(draft||(current?.draft&&state?.drafts?.some(d=>d.id===current.draft)));
  const hasLinkedMovie=Boolean(current||(draft&&state?.versions?.some(v=>v.draft===draft.id)));
  document.querySelectorAll('.stepper button').forEach(btn=>{
    const s=Number(btn.dataset.step);
    btn.classList.toggle('active',s===activeStep);
    btn.classList.toggle('done',s<activeStep);
    if(s===2)btn.disabled=!hasAssets&&!hasTrip;
    if(s===3)btn.disabled=!hasLinkedDraft;
    if(s===4)btn.disabled=!hasLinkedMovie;
  });

  put('filmStatusText',document.body.classList.contains('scanning')
    ?'AI 正在识别动作与光线…'
    :'已就绪 '+assets.length+' 份素材 · 原片只读留在本机');
}

document.querySelectorAll('.stepper button').forEach(btn=>{
  btn.onclick=()=>{
    const s=Number(btn.dataset.step);
    $('player').pause();
    if(s===1){viewing='assets';syncStage();$('filmShell').scrollIntoView({behavior:'smooth',block:'center'});}
    else if(s===2&&(assets.length||val('trip').trim()||pages.length)){viewing='trip';syncStage();$('itinerary').scrollIntoView({behavior:'smooth',block:'center'});$('trip').focus();}
    else if(s===3){
      if(draft){viewing='scripts';syncStage();window.scrollTo({top:0,behavior:'smooth'});}
      else{
        const d=current?.draft&&state?.drafts?.find(item=>item.id===current.draft);
        if(d)openDraft(d,assets);
      }
    }else if(s===4){
      if(current){viewing='movie';syncStage();window.scrollTo({top:0,behavior:'smooth'});}
      else{
        const v=draft&&state?.versions?.find(item=>item.draft===draft.id);
        if(v)task('正在打开预演…',()=>restore(v));
      }
    }
  };
});
$('editInputsBtn').onclick=()=>{
  $('player').pause();
  viewing=assets.length?'trip':'assets';
  syncStage();
  window.scrollTo({top:0,behavior:'smooth'});
};
$('addMoreBtn').onclick=()=>$('files').click();

function availability(){
  if(!state)return;
  const codex=state.codex?.loggedIn;
  const locked=busy||otherJob||!codex||!supported(draft||current);
  $('plan').disabled=$('replace').disabled=$('reroll').disabled=locked;
  $('renderScript').disabled=locked||!draft||!$('scriptOptions').querySelector('input:checked');
  put('mode',astraLabel(effortOf(draft||current)));
  show('plan',true);
  put('plan',draft?'重新生成脚本':directLabel);
  put('planState',!supportsEfforts()?oldDesk:!codex?'未检测到本机 Codex 的 ChatGPT 登录。请登录后重新打开。':
    draft?'修改素材或行程后可点「重新生成脚本」。当前脚本保留在「最近的脚本」。':
    '这一步只生成文字脚本，会使用 ChatGPT 账号额度。');
  syncStage();
}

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
  show('decisionPanel',false);
  $('player').pause();show('player',false);show('download',false);
  if(!otherJob)show('directorProgress',false);
  if(current){
    show('revise',false);show('reviewDetails',false);
    current=null;
  }
  viewing=assets.length?'trip':'assets';
  availability();
}
$('trip').oninput=()=>{autoGrowTrip();resetIdeas()};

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

function shortTime(seconds){
  const s=Math.max(0,seconds||0);
  const m=Math.floor(s/60);
  return m+':'+(s%60).toFixed(2).padStart(5,'0');
}

function list(){
  $('assets').replaceChildren();
  assets.forEach((a,i)=>{
    const card=el('div','');card.className='asset-card';
    const top=el('div','');top.className='asset-top';
    const title=el('span',(i+1)+' · '+a.name);title.className='asset-title';
    const right=el('div','');right.className='asset-right';
    const meta=el('small',sourceLabel(a));meta.className='asset-meta';
    right.append(meta);
    const expandBtn=el('button',a.kind==='image'?'查看大图':'⤢ 展开');
    right.append(expandBtn);
    if(a.duration>6){
      const full=a.scope==='full';
      right.append(el('button',full?'只看短选段':'使用整片',()=>setScope(a,full?'clip':'full')));
    }
    const rem=el('button','移除',()=>{assets.splice(i,1);resetIdeas();list()});
    rem.className='remove-btn';
    right.append(rem);
    top.append(title,right);
    card.append(top);

    const wrap=el('div','');wrap.className='track-wrap';
    const viewer=el('div','');viewer.className='track-preview';viewer.hidden=true;
    const pop=el('div','');pop.className='scrub-pop';pop.hidden=true;

    // 4-frame interactive video track (drag playhead directly to scrub without layout jump)
    const strip=el('div','');
    strip.className='filmstrip'+(a.kind==='image'?' single':'');
    const count=a.kind==='image'?1:4;
    for(let k=0;k<count;k++){
      const img=el('img','');
      img.src='/frame/'+a.id+'/'+k;
      img.alt=a.name+' 帧 '+(k+1);
      img.loading='lazy';
      strip.append(img);
    }

    // Standard progress bar shown below expanded video
    const prog=el('div','');prog.className='progress-track';prog.hidden=true;
    const rail=el('div','');rail.className='progress-rail';
    const progSel=el('div','');progSel.className='progress-selection';progSel.hidden=true;
    const progFill=el('div','');progFill.className='progress-fill';
    const progThumb=el('div','');progThumb.className='progress-thumb';
    const progTip=el('div','0:00.00');progTip.className='progress-tip';
    rail.append(progSel,progFill,progThumb);
    prog.append(rail,progTip);

    // Clip selection highlight overlay (synced to both strip & expanded progress bar)
    let selBox=null;
    const updateSel=()=>{
      if(!a.duration)return;
      const l=Math.max(0,Math.min(100,(a.start/a.duration)*100));
      const w=Math.max(2,Math.min(100-l,((a.end-a.start)/a.duration)*100));
      if(selBox){selBox.style.left=l+'%';selBox.style.width=w+'%';}
      if(a.kind==='video'&&a.duration>6&&a.scope!=='full'){
        progSel.hidden=false;progSel.style.left=l+'%';progSel.style.width=w+'%';
      }else{
        progSel.hidden=true;
      }
    };
    if(a.kind==='video'&&a.duration>6&&a.scope!=='full'){
      selBox=el('div','');selBox.className='track-selection';
      strip.append(selBox);
    }
    updateSel();

    const playhead=el('div','');playhead.className='playhead';
    const tip=el('div','0:00.00');tip.className='scrub-tip';
    const hint=el('span',a.kind==='image'?'点击查看大图':'按住拖动指针预览视频');hint.className='track-hint';
    const beam=el('div','');beam.className='scan-beam';
    strip.append(playhead,tip,hint,beam);

    let vid=null, expanded=false, curRatio=0;
    let popPlayBtn=null, popTime=null, bigPlayBtn=null, bigTime=null, bigBar=null, popBar=null;
    let pendingSeek=null, pendingPlay=false;

    const setTimeLabels=sec=>{
      const txt=shortTime(sec)+' / '+shortTime(a.duration);
      if(popTime)popTime.textContent=txt;
      if(bigTime)bigTime.textContent=txt;
    };
    const setTip=(ratio,targetTip=tip)=>{
      const pct=Math.max(0,Math.min(1,ratio))*100;
      targetTip.style.left=Math.max(8,Math.min(92,pct))+'%';
      if(a.duration)targetTip.textContent=shortTime(ratio*a.duration);
    };
    const syncPosition=ratio=>{
      curRatio=Math.max(0,Math.min(1,ratio));
      const pct=curRatio*100;
      playhead.style.left=pct+'%';
      pop.style.left=Math.max(22,Math.min(78,pct))+'%';
      progFill.style.width=pct+'%';
      progThumb.style.left=pct+'%';
      setTip(curRatio,tip);
      setTip(curRatio,progTip);
    };

    const applyPending=()=>{
      if(!vid||vid.readyState<1)return;
      if(pendingSeek!==null){
        const t=Math.max(0,Math.min(a.duration||pendingSeek,pendingSeek));
        vid.currentTime=t;
        if(a.duration)syncPosition(t/a.duration);
        setTimeLabels(t);
        pendingSeek=null;
      }
      if(pendingPlay){
        pendingPlay=false;
        vid.play().catch(()=>{});
      }
    };

    const togglePlay=()=>{if(!vid)return;if(vid.paused)vid.play().catch(()=>{});else vid.pause()};

    const ensureVideo=()=>{
      if(vid)return;
      vid=el('video','');
      Object.assign(vid,{src:'/asset/'+a.id,playsInline:true,preload:'metadata'});
      vid.onclick=togglePlay;

      popBar=el('div','');popBar.className='scrub-pop-bar';
      popPlayBtn=el('button','▶',togglePlay);
      popTime=el('span','0:00.00 / '+shortTime(a.duration));popTime.className='track-time';
      const popActs=el('div','');popActs.className='scrub-pop-actions';
      popActs.append(
        el('button','⤢',()=>setExpanded(true)),
        el('button','×',closePop)
      );
      popBar.append(popPlayBtn,popTime,popActs);

      bigBar=el('div','');bigBar.className='track-bar';
      bigPlayBtn=el('button','▶ 播放',togglePlay);
      bigTime=el('span','0:00.00 / '+shortTime(a.duration));bigTime.className='track-time';
      const muteBtn=el('button','🔊',()=>{vid.muted=!vid.muted;muteBtn.textContent=vid.muted?'🔇':'🔊'});
      const collapseBtn=el('button','收起',()=>setExpanded(false));
      bigBar.append(bigPlayBtn,bigTime,muteBtn,collapseBtn);

      vid.onloadedmetadata=applyPending;
      vid.ontimeupdate=()=>{
        if(!a.duration)return;
        const t=vid.currentTime;
        if(!strip.classList.contains('scrubbing')&&!prog.classList.contains('scrubbing'))syncPosition(t/a.duration);
        setTimeLabels(t);
      };
      vid.onplay=()=>{
        strip.classList.add('playing');
        if(popPlayBtn)popPlayBtn.textContent='⏸';
        if(bigPlayBtn)bigPlayBtn.textContent='⏸ 暂停';
      };
      vid.onpause=()=>{
        strip.classList.remove('playing');
        if(popPlayBtn)popPlayBtn.textContent='▶';
        if(bigPlayBtn)bigPlayBtn.textContent='▶ 播放';
      };
      vid.onended=()=>{
        syncPosition(1);strip.classList.remove('playing');
        if(popPlayBtn)popPlayBtn.textContent='▶';
        if(bigPlayBtn)bigPlayBtn.textContent='▶ 重播';
      };
      vid.onerror=()=>{
        const msg='当前浏览器暂无法解码此视频，不影响后续预演';
        if(popTime)popTime.textContent=msg;
        if(bigTime)bigTime.textContent=msg;
      };
    };

    const closePop=()=>{
      if(vid&&!expanded)vid.pause();
      pop.hidden=true;
      strip.classList.remove('open');
    };
    const openPop=(seekSec=null,autoPlay=false)=>{
      ensureVideo();
      if(vid.parentElement!==pop){
        pop.replaceChildren(vid,popBar);
      }
      pop.hidden=false;
      strip.classList.add('open');
      if(seekSec!==null)pendingSeek=seekSec;
      pendingPlay=autoPlay;
      if(vid.readyState>=1)applyPending();
    };

    const setExpanded=on=>{
      expanded=on;
      if(a.kind==='image'){
        if(on){
          if(!viewer.childElementCount){
            const im=el('img','');im.src='/asset/'+a.id;im.alt=a.name;
            const bar=el('div','');bar.className='track-bar';
            bar.append(el('span',a.name),el('button','收起',()=>setExpanded(false)));
            viewer.append(im,bar);
          }
          viewer.hidden=false;
          card.classList.add('expanded');
          expandBtn.textContent='收起';
        }else{
          viewer.hidden=true;
          card.classList.remove('expanded');
          expandBtn.textContent='查看大图';
        }
        return;
      }
      if(on){
        ensureVideo();
        const wasPaused=vid.paused;
        const keepTime=vid.readyState>=1?vid.currentTime:(pendingSeek??(a.scope==='clip'?a.start:curRatio*(a.duration||0)));
        pop.hidden=true;
        strip.classList.remove('open');
        if(vid.parentElement!==viewer){
          viewer.replaceChildren(vid,bigBar);
        }
        viewer.hidden=false;
        prog.hidden=false;
        card.classList.add('expanded');
        expandBtn.textContent='收起';
        pendingSeek=keepTime;
        pendingPlay=!wasPaused||pop.hidden;
        if(vid.readyState>=1){
          vid.currentTime=Math.max(0,Math.min(a.duration||keepTime,keepTime));
          if(a.duration)syncPosition(vid.currentTime/a.duration);
          setTimeLabels(vid.currentTime);
          pendingSeek=null;
          vid.play().catch(()=>{});
          pendingPlay=false;
        }
      }else{
        pendingPlay=false;
        if(vid)vid.pause();
        viewer.hidden=true;
        prog.hidden=true;
        card.classList.remove('expanded');
        expandBtn.textContent='⤢ 展开';
      }
    };

    expandBtn.onclick=()=>setExpanded(!expanded);

    if(a.kind==='image'){
      strip.onclick=()=>setExpanded(!expanded);
    }else{
      // Compact 4-frame strip: direct click / drag playhead to scrub in floating preview
      let stripDragging=false;
      const stripRatio=e=>{
        const r=strip.getBoundingClientRect();
        return Math.max(0,Math.min(1,(e.clientX-r.left)/Math.max(1,r.width)));
      };
      strip.onpointermove=e=>{
        const ratio=stripRatio(e);
        if(stripDragging){
          syncPosition(ratio);
          const target=ratio*(a.duration||0);
          pendingSeek=target;
          if(vid&&vid.readyState>=1)vid.currentTime=target;
          setTimeLabels(target);
        }else{
          setTip(ratio,tip);
        }
      };
      strip.onpointerdown=e=>{
        if(e.button!==0)return;
        stripDragging=true;
        strip.classList.add('scrubbing');
        strip.setPointerCapture(e.pointerId);
        const ratio=stripRatio(e);
        syncPosition(ratio);
        openPop(ratio*(a.duration||0),false);
        if(vid&&!vid.paused)vid.pause();
      };
      const endStripDrag=e=>{
        if(!stripDragging)return;
        stripDragging=false;
        strip.classList.remove('scrubbing');
        try{strip.releasePointerCapture(e.pointerId)}catch{}
        const ratio=stripRatio(e);
        syncPosition(ratio);
        const target=ratio*(a.duration||0);
        pendingSeek=target;
        pendingPlay=false;
        if(vid&&vid.readyState>=1)applyPending();
      };
      strip.onpointerup=endStripDrag;
      strip.onpointercancel=endStripDrag;

      // Expanded mode standard progress bar: click or drag to scrub big video
      let progDragging=false, progWasPlaying=false;
      const progRatio=e=>{
        const r=rail.getBoundingClientRect();
        return Math.max(0,Math.min(1,(e.clientX-r.left)/Math.max(1,r.width)));
      };
      prog.onpointermove=e=>{
        const ratio=progRatio(e);
        setTip(ratio,progTip);
        if(progDragging&&vid){
          syncPosition(ratio);
          const target=ratio*(a.duration||0);
          pendingSeek=target;
          if(vid.readyState>=1)vid.currentTime=target;
          setTimeLabels(target);
        }
      };
      prog.onpointerdown=e=>{
        if(e.button!==0)return;
        progDragging=true;
        prog.classList.add('scrubbing');
        prog.setPointerCapture(e.pointerId);
        progWasPlaying=Boolean(vid&&!vid.paused);
        if(vid&&!vid.paused)vid.pause();
        const ratio=progRatio(e);
        syncPosition(ratio);
        const target=ratio*(a.duration||0);
        pendingSeek=target;
        if(vid&&vid.readyState>=1)vid.currentTime=target;
        setTimeLabels(target);
      };
      const endProgDrag=e=>{
        if(!progDragging)return;
        progDragging=false;
        prog.classList.remove('scrubbing');
        try{prog.releasePointerCapture(e.pointerId)}catch{}
        const ratio=progRatio(e);
        syncPosition(ratio);
        pendingSeek=ratio*(a.duration||0);
        pendingPlay=progWasPlaying;
        if(vid&&vid.readyState>=1)applyPending();
      };
      prog.onpointerup=endProgDrag;
      prog.onpointercancel=endProgDrag;
    }

    wrap.append(pop,viewer,strip,prog);
    card.append(wrap);

    if(a.duration>6&&a.scope!=='full'){
      const sliderWrap=el('div','');sliderWrap.className='clip-slider';
      const pos=el('input','');
      Object.assign(pos,{type:'range',min:0,max:Math.floor((a.duration-.6)*10)/10,step:.1,value:a.start});
      pos.setAttribute('aria-label','调整第 '+(i+1)+' 段的起点');
      pos.oninput=()=>{
        const range={start:+pos.value,end:Math.min(a.duration,+pos.value+6)};
        Object.assign(a,range);meta.textContent=sourceLabel(a);updateSel();
        if(vid&&(expanded||!pop.hidden)&&vid.readyState>=1){
          vid.currentTime=a.start;
          if(a.duration)syncPosition(a.start/a.duration);
        }
        resetIdeas();
      };
      sliderWrap.append(el('small','选段起点'),pos);
      card.append(sliderWrap);
    }
    $('assets').append(card);
  });
  syncStage();
}

function accept(files){
  if(busy)return;
  if(files.length+assets.length>6)return note('最多选六份，请先移除不需要的素材。');
  task('正在本机读取素材…',async()=>{
    for(const f of files){assets.push(await load(f));resetIdeas();list()}
    viewing='trip';syncStage();
  });
}
$('files').onchange=e=>{accept([...e.target.files]);e.target.value=''};
const dropZone=$('drop');
const shell=$('filmShell');
for(const z of [dropZone,shell]){
  z.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();dropZone.classList.add('over')}};
  z.ondragleave=()=>dropZone.classList.remove('over');
  z.ondrop=e=>{if(e.dataTransfer.files.length){e.preventDefault();dropZone.classList.remove('over');accept([...e.dataTransfer.files])}};
}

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
async function observeJob(){
  try{
    const p=await api('progress');
    if(p.active){
      otherJob=true;
      show('directorProgress',true);
      put('directorProgress',elapsed(p)+'。完成后会自动打开结果，也可在最近的脚本或预演中查看。');
    }else if(otherJob){
      const prevVer=state.versions?.[0]?.id;
      const prevDraft=state.drafts?.[0]?.id;
      const latest=await api('status');
      state.versions=latest.versions;state.drafts=latest.drafts;
      versions();
      otherJob=false;
      if(latest.versions?.[0]&&latest.versions[0].id!==prevVer){
        show('directorProgress',false);
        restore(latest.versions[0]);
      }else if(latest.drafts?.[0]&&latest.drafts[0].id!==prevDraft){
        show('directorProgress',false);
        openDraft(latest.drafts[0]);
      }else{
        put('directorProgress','本轮已结束。请在最近的脚本或预演中查看已保存的结果。');
      }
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
  const coversSel=el('select',''),coverLabel=el('label','脚本概念预览图');
  coversSel.id='covers';
  coversSel.add(new Option('生成概念图（最多 3 张）','1'));
  coversSel.add(new Option('仅生成文字（不生图）','0'));
  coversSel.value=includeCovers?'1':'0';
  coverLabel.append(coversSel);
  content.unshift(level,coverLabel);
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
  const coverTerms=on=>on
    ?'本次会写最多 3 个短脚本，并各生成 1 张概念预览图，不剪辑也不制作视频（选「仅生成文字」则不生图）。图文、抽帧和获准的声音节选可能发给 OpenAI，使用账号额度（含生图）。Codex 会在本机保留会话记录。'
    :'本次只写文字，不生图、不剪视频。Astra 会按需抽看素材，长片可能看不全。图文、抽帧和获准的声音节选可能发给 OpenAI，使用账号额度。为方便选定后继续制作，Codex 会在本机保留会话记录。';
  const pending=approval(draft?'让 Astra 再想想？':'让 Astra 构思脚本？',content,coverTerms(coversSel.value==='1'));
  coversSel.onchange=()=>put('terms',coverTerms(coversSel.value==='1'));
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
  const wantCovers=coversSel.value==='1';
  includeCovers=wantCovers;
  put('mode',astraLabel(effort.value));
  document.body.classList.add('scanning');
  syncStage();
  const d=await runDirector('scripts',{sources,audio:audio.checked,covers:wantCovers,trip,pages:pages.map(p=>p.id),previous,feedback,effort:effort.value});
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
    }catch{}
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

function shortTag(shot){
  if(/不用补拍|无需补拍/.test(shot))return '不用补拍';
  const m=shot.match(/拍[^，。！？\s]{1,8}/);
  return m?m[0]:'现场补拍';
}

const NS='http://www.w3.org/2000/svg';
function svgEl(tag,attrs={}){
  const n=document.createElementNS(NS,tag);
  for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));
  return n;
}

// Distinct theme-driven storyboard illustration for each script card (zero extra API cost, CSP-safe SVG!)
function buildThemeArt(s,index,usedThemes){
  const text=[s.title,s.scene,s.shot].join(' ');
  const themes=[
    {id:'paper',re:/行程表|纸面|明信片|手写|日历|地图/,label:'纸面与水波'},
    {id:'disco',re:/舞池|灯光|舞台|夜灯|演出|音乐|五线谱|霓虹/,label:'光影与节奏'},
    {id:'arch',re:/电车|轨道|阳台|外墙|拱门|教堂|古城|楼梯|塔|窗|碎瓷|马赛克/,label:'建筑与转场'},
    {id:'shadow',re:/影子|剪影|挥手|奔跑|背影|人影/,label:'人物与影子'},
    {id:'sea',re:/海洋|海浪|沙滩|海滩|大海|海面|帆船|水花/,label:'海面与浪花'},
    {id:'sky',re:/飞机|晚霞|日落|夕阳|云|天空|光/,label:'天际与微光'},
  ];
  let picked=themes.find(t=>t.re.test(text)&&!usedThemes.has(t.id));
  if(!picked)picked=themes.find(t=>!usedThemes.has(t.id))||themes[index%themes.length];
  usedThemes.add(picked.id);

  const svg=svgEl('svg',{viewBox:'0 0 320 200',preserveAspectRatio:'xMidYMid slice'});
  const defs=svgEl('defs');
  const gid='g'+index+'_'+picked.id;
  const palettes={
    paper:['#eef3f8','#cfe0ef','#6ea0c8'],
    disco:['#131426','#2c1d4c','#e85d75'],
    arch:['#f4e5d3','#d89d6a','#2f6f9f'],
    shadow:['#243547','#d4825e','#f4c694'],
    sea:['#0c2d48','#1f6b99','#7ec8e3'],
    sky:['#1e2942','#9c5674','#f2a365'],
  };
  const [c1,c2,c3]=palettes[picked.id];
  const lg=svgEl('linearGradient',{id:gid,x1:'0%',y1:'0%',x2:'100%',y2:'100%'});
  lg.append(svgEl('stop',{offset:'0%','stop-color':c1}),svgEl('stop',{offset:'55%','stop-color':c2}),svgEl('stop',{offset:'100%','stop-color':c3}));
  defs.append(lg);
  svg.append(defs,svgEl('rect',{width:320,height:200,fill:`url(#${gid})`}));

  if(picked.id==='paper'){
    svg.append(
      svgEl('rect',{x:54,y:26,width:212,height:148,rx:10,fill:'rgba(255,255,255,.88)'}),
      svgEl('line',{x1:76,y1:54,x2:176,y2:54,stroke:'#9eb6cb','stroke-width':3,'stroke-linecap':'round'}),
      svgEl('line',{x1:76,y1:72,x2:232,y2:72,stroke:'#c7d7e5','stroke-width':2,'stroke-linecap':'round'}),
      svgEl('path',{d:'M54 128 Q108 106 160 126 T266 118 L266 174 L54 174 Z',fill:'rgba(34,126,184,.58)'}),
      svgEl('path',{d:'M54 146 Q116 128 172 145 T266 138 L266 174 L54 174 Z',fill:'rgba(14,88,142,.72)'}),
      svgEl('path',{d:'M126 118 Q154 88 188 112 Q166 110 156 122 Z',fill:'#fff',opacity:.92})
    );
  }else if(picked.id==='disco'){
    svg.append(
      svgEl('circle',{cx:92,cy:74,r:56,fill:'rgba(244,98,136,.36)'}),
      svgEl('circle',{cx:230,cy:66,r:64,fill:'rgba(56,189,248,.34)'}),
      svgEl('circle',{cx:164,cy:108,r:48,fill:'rgba(250,204,21,.28)'}),
      svgEl('path',{d:'M0 132 Q80 116 160 132 T320 128 L320 200 L0 200 Z',fill:'rgba(10,16,38,.78)'}),
      svgEl('line',{x1:72,y1:156,x2:128,y2:156,stroke:'rgba(244,98,136,.85)','stroke-width':4,'stroke-linecap':'round'}),
      svgEl('line',{x1:156,y1:148,x2:236,y2:148,stroke:'rgba(56,189,248,.85)','stroke-width':4,'stroke-linecap':'round'}),
      svgEl('line',{x1:114,y1:174,x2:204,y2:174,stroke:'rgba(250,204,21,.75)','stroke-width':3,'stroke-linecap':'round'})
    );
  }else if(picked.id==='arch'){
    svg.append(
      svgEl('circle',{cx:160,cy:96,r:54,fill:'rgba(255,255,255,.22)',stroke:'rgba(255,255,255,.78)','stroke-width':2.5}),
      svgEl('circle',{cx:160,cy:96,r:34,fill:'rgba(34,126,184,.52)',stroke:'rgba(255,255,255,.88)','stroke-width':2}),
      svgEl('path',{d:'M0 158 Q80 132 160 154 T320 146',fill:'none',stroke:'rgba(255,255,255,.82)','stroke-width':2.5}),
      svgEl('path',{d:'M0 172 Q80 146 160 168 T320 160',fill:'none',stroke:'rgba(255,255,255,.55)','stroke-width':2}),
      svgEl('rect',{x:28,y:28,width:52,height:96,rx:26,fill:'none',stroke:'rgba(255,255,255,.45)','stroke-width':2}),
      svgEl('rect',{x:240,y:28,width:52,height:96,rx:26,fill:'none',stroke:'rgba(255,255,255,.45)','stroke-width':2})
    );
  }else if(picked.id==='shadow'){
    svg.append(
      svgEl('rect',{x:0,y:126,width:320,height:74,fill:'rgba(28,36,46,.28)'}),
      svgEl('circle',{cx:160,cy:74,r:10,fill:'#1c1f26'}),
      svgEl('path',{d:'M151 86 L169 86 L174 128 L146 128 Z',fill:'#c93b37'}),
      svgEl('path',{d:'M158 128 L224 166 L264 148 M224 166 L248 188 M160 128 L206 176',stroke:'rgba(16,20,28,.55)','stroke-width':8,'stroke-linecap':'round','stroke-linejoin':'round',fill:'none'})
    );
  }else if(picked.id==='sea'){
    svg.append(
      svgEl('circle',{cx:244,cy:48,r:24,fill:'rgba(255,244,214,.82)'}),
      svgEl('path',{d:'M0 112 Q78 88 158 110 T320 102 L320 200 L0 200 Z',fill:'rgba(14,88,142,.62)'}),
      svgEl('path',{d:'M0 142 Q90 118 176 142 T320 134 L320 200 L0 200 Z',fill:'rgba(255,255,255,.26)'}),
      svgEl('path',{d:'M88 106 Q116 74 152 96 Q130 96 122 108 Z',fill:'rgba(255,255,255,.9)'}),
      svgEl('path',{d:'M156 122 Q180 96 210 114 Q192 114 184 124 Z',fill:'rgba(255,255,255,.78)'})
    );
  }else{
    svg.append(
      svgEl('circle',{cx:160,cy:118,r:48,fill:'rgba(255,220,168,.55)'}),
      svgEl('line',{x1:0,y1:138,x2:320,y2:138,stroke:'rgba(255,255,255,.65)','stroke-width':1.5}),
      svgEl('path',{d:'M92 66 L228 66 M142 54 L168 66 L142 78',fill:'none',stroke:'rgba(255,255,255,.85)','stroke-width':2.5,'stroke-linecap':'round','stroke-linejoin':'round'})
    );
  }
  return {svg,label:picked.label};
}

function openDraft(d,inputs=draftAssets(d)){
  resetIdeas();
  setDraft(d);
  includeSound=d.settings.audio===true;
  restoreInputs(d,inputs);
  viewing='scripts';
  const count=d.scripts.length;
  put('scriptTitle',count?'推荐 '+count+' 个脚本':'这次暂无推荐');
  put('scriptHint',astraLabel(effortOf(d))+' · '+(!supported(d)?oldDesk:
    count?'选一个脚本，确认后才制作视频。':'可以补充素材、调整行程，或让 Astra 再想想。'));
  for(const id of ['scriptOptions','skipScript','renderScript'])show(id,count>0);

  const usedThemes=new Set();
  d.scripts.forEach((s,i)=>{
    const label=el('label',''),radio=el('input','');
    Object.assign(radio,{type:'radio',name:'script',value:String(i)});
    radio.onchange=()=>{
      $('scriptOptions').querySelectorAll('.card-pick').forEach((p,idx)=>{
        p.textContent=idx===i?'已选中':'选这个';
      });
      availability();
    };

    // Priority: 1) already rendered preview video, 2) real Astra concept cover image, 3) fallback theme art
    const vis=el('div','');vis.className='card-visual';
    const rendered=(state?.versions||[]).find(v=>v.draft===d.id&&v.scriptIndex===i);
    if(rendered){
      const vid=el('video','');
      Object.assign(vid,{src:'/movie/'+rendered.id,muted:true,playsInline:true,preload:'metadata'});
      const badge=el('span','▶ 查看已生成预演');badge.className='card-visual-badge';
      vis.style.cursor='pointer';
      vis.title='点击查看已生成的预演视频';
      vis.onclick=e=>{e.preventDefault();e.stopPropagation();task('正在打开预演…',()=>restore(rendered))};
      vis.append(vid,badge);
    }else if(Array.isArray(d.covers)&&d.covers[i]){
      const img=el('img','');
      img.src='/draft-cover/'+d.id+'/'+i;
      img.alt=s.title;
      const badge=el('span','概念预览');badge.className='card-visual-badge';
      vis.append(img,badge);
    }else{
      const art=buildThemeArt(s,i,usedThemes);
      const badge=el('span',art.label);badge.className='card-visual-badge';
      vis.append(art.svg,badge);
    }

    const tag=el('span',shortTag(s.shot));tag.className='card-tag';
    const title=el('strong',s.title);
    const scene=el('span',s.scene);scene.className='card-scene';
    const shot=el('span','');shot.className='shot';shot.append(el('b','现场'),s.shot);
    const foot=el('div','');foot.className='card-foot';
    const num=el('span',String(i+1).padStart(2,'0'));num.className='card-num';
    const pick=el('span','选这个');pick.className='card-pick';
    foot.append(num,pick);

    label.append(radio,vis,tag,title,scene,shot,foot);
    $('scriptOptions').append(label);
  });
  availability();
  window.scrollTo({top:0,behavior:'smooth'});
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
  viewing='movie';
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
  availability();
  window.scrollTo({top:0,behavior:'smooth'});
}
function restoreInputs(record,inputs){
  pages=(record.pages||[]).map((id,i)=>({id,label:'行程附件 '+(i+1)}));drawPages();
  assets=inputs;list();$('trip').value=record.trip||'';autoGrowTrip();
}
function restore(v){
  resetIdeas();
  includeSound=v.settings.audio===true;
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
  syncStage();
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
