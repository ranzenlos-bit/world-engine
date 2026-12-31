import {compareMoment} from '../domain/story-calendar.mjs';
import {elapsedEvidence,timeProblem} from '../domain/time-evidence.mjs';
import {splitOutline,readOutline,progress,timeline,startPosition,sources,reviewAnswer,direction,backgroundGuard,isBookRef,materialize,outlinedEntries,sourceStamp} from '../domain/outline.mjs';

export function createOutline({host,ui,read,stage,put,eligible,bookList,bookData}){
  let ticket=null,flight=null,session=null;
  function begin(){
    const scope=host.captureScope(0);
    if(!scope||!host.isSameScope(scope))return null;
    const raw=read();
    return {scope,raw,signature:JSON.stringify(raw)};
  }
  function same(t){
    return !!t&&host.isSameScope(t.scope)&&t.raw===read()&&t.signature===JSON.stringify(read());
  }
  function clear(){
    flight?.abort();
    flight=null;ticket=null;
    ui.clearPreview();
  }
  function reset(){
    ++generation;++choiceGeneration;loaded=null;editing=null;drafting=false;clear();session=null;ui.reset();
  }
  // Authority is per visit. No full book or draft is persisted in chat metadata.
  let generation=0,choiceGeneration=0,editing=null,loaded=null,drafting=false;
  const lost=new WeakSet();
  const stored=()=>{
    const raw=read();
    if(!raw?.source)return readOutline(raw);
    return loaded?.raw===raw&&same(loaded.scope)?materialize(raw,loaded.entry):null;
  };
  const goodRaw=p=>readOutline(p)||p?.v===1&&isBookRef(p.source)&&Number.isSafeInteger(p.rev);
  const sameEntry=(a,b)=>!!a&&!!b&&a.ref.kind===b.ref.kind&&a.ref.name===b.ref.name&&a.ref.uid===b.ref.uid&&
    a.text===b.text&&a.title===b.title&&a.disabled===b.disabled;
  async function entries(source){
    if(!bookList().some(x=>x.kind===source?.kind&&x.name===source?.name))throw Error('当前找不到这本世界书。');
    return outlinedEntries(await bookData(source),source);
  }
  async function currentEntry(source){
    return (await entries(source)).find(item=>item.ref.uid===source.uid);
  }
  function showSaved(p,entry){
    ui.load(p);
    if(entry)ui.source(entry,p.enabled?'linked':'paused');
    const view=stage();
    if(!view||view.world!==p.world)return ui.status('当前世界不同，暂停引用。');
    const report=progress(p.steps,view);
    const {next,pinExpired}=startPosition(report,p.pin,view);
    ui.summary(report,next?.index,pinExpired);
    const hint=next&&calendarHint(next,view);
    ui.status(pinExpired?'手动起点的依据已变化。请重新核对并启用。':
      !p.enabled?'已暂停。保留本档大纲。':!eligible()?'大纲已保存。开启知情边界和场景回响后才用于普通正文。':
      next?.status==='review'?'相遇时机需要核对，暂不自动跳过。':
      hint?hint:
      calendarLabel(view)+(entry?(next?'本档下一幕 · 第 '+(next.index+1)+' 幕':'本档各幕已核实'):'本档已启用。改动后请重新预览、确认。'));
  }
  async function sync(show=false){
    const scope=begin(),raw=scope?.raw;
    if(!isBookRef(raw?.source)){loaded=null;return !raw?.source}
    const seq=++generation;
    let entry;
    if(!lost.has(raw)){
      try{
        entry=await currentEntry(raw.source);
        if(seq!==generation||!same(scope))return false;
        if(!entry||sourceStamp(entry.title)!==raw.source.titleKey){lost.add(raw);entry=null}
      }catch{entry=null}
    }
    if(seq!==generation||!same(scope))return false;
    const p=materialize(raw,entry);
    const changed=!sameEntry(loaded?.entry,entry)||loaded?.raw!==raw;
    if(!p)loaded=null;
    else if(changed||!same(loaded.scope))loaded={entry,scope,raw};
    if(!drafting&&(changed||show)){
      clear();session=scope;editing=p?entry:null;ui.reset();
      if(p)showSaved(p,entry);else ui.missing(raw);
    }
    return !!p;
  }
  function refresh(){
    reset();session=begin();
    if(!session)return ui.status('进入聊天后再填写大纲。');
    if(session.raw?.source){
      ui.missing(session.raw);
      return sync(true).catch(()=>{});
    }
    const p=readOutline(session.raw);
    if(!p)return ui.status(session.raw==null?'可选。留空会照常游玩。':'当前大纲格式无法识别，保留原记录。');
    showSaved(p);
  }
  function manual(){
    if(!same(session))return reject();
    ++choiceGeneration;clear();editing=null;drafting=true;
    ui.source(null);ui.picker(false);
    ui.status('可直接编辑。预览并启用后才会解除跟随，原书不变。');
  }
  function books(){
    if(!same(session))return reject();
    ++choiceGeneration;clear();ui.bookOptions(bookList());
  }
  async function list(source){
    const seq=++choiceGeneration,scope=session;
    clear();ui.entryOptions([],true);
    if(!source||!same(scope))return;
    try{
      const items=await entries(source);
      if(seq!==choiceGeneration||!same(scope))return;
      ui.entryOptions(items);
    }catch{
      if(seq===choiceGeneration&&same(scope))ui.status('这本书未读全、编号重复或暂不可用。未更改本档。');
    }
  }
  function pick(item){
    if(!item||!same(session))return;
    ++choiceGeneration;clear();editing=item;drafting=true;
    ui.source(item);preview('');
  }
  async function recheck(t){
    if(!t?.entry)return true;
    let entry;
    try{entry=await currentEntry(t.entry.ref)}catch{}
    if(t!==ticket||!same(t.session))return false;
    if(sameEntry(t.entry,entry))return true;
    clear();if(read()?.source){loaded=null;drafting=false;void sync(true).catch(()=>{});}
    ui.status('原条目已变化或无法读取，本次操作已取消。请重新选择条目。');
    return false;
  }
  function bookChanged(name,embedded=false){
    const raw=read();
    const affected=ref=>ref&&(embedded?ref.kind==='embedded':!name||ref.kind==='named'&&ref.name===name);
    if(affected(editing?.ref)){
      ++choiceGeneration;clear();editing=null;drafting=false;
      ui.reset();ui.status('条目有变化，先前预览已取消，请重新核对。');
    }
    if(affected(raw?.source)){
      generation++;loaded=null;
      if(!drafting)ui.missing(raw);
      void sync(true).catch(()=>{});
    }
  }
  function reject(){
    refresh();ui.status('聊天、稿件或设置已变化，请重新预览。');
  }
  function preview(channel){
    clear();
    if(!same(session))return reject();
    if(session.raw!=null&&!goodRaw(session.raw))return ui.status('大纲格式无法识别，保留原记录。');
    if(session.raw?.source&&!editing&&!drafting)return ui.status('请重新选择来源，或改用粘贴。');
    if(editing&&editing.text!==ui.text())return ui.status('请重新选择原条目。');
    let steps;
    try{steps=splitOutline(ui.text())}catch(e){return ui.status(e.message)}
    const view=stage();
    if(!view?.world||!view.valid())return ui.status('当前剧情尚未就绪，稍后再试。');
    const report=progress(steps,view);
    const t={session,view,steps,report,text:ui.text(),entry:editing,channel,old:stored()};
    ticket=t;
    const chosen=startPosition(report,t.old?.steps.join('\n')===steps.join('\n')?t.old.pin:null,view);
    ui.preview(report,chosen.next?.index,!chosen.pinExpired&&t.old?.steps.join('\n')===steps.join('\n')?t.old?.pin?.index:null);
    if(!channel)return ui.status((chosen.next&&calendarHint(chosen.next,view)||'')+'本地预览不调用模型。可调整从哪一幕继续，选起点不会补写过去。');
    if(!['main','side'].includes(channel)||channel!==ui.channel())return ui.status('请选择分析通道。');
    const source=sources(steps,view);
    let route;
    try{route=host.inspectRoute(channel,source.prompt)}catch{}
    if(!route?.code||route.blocked)return ui.status(route?.blockedReason||'通道不可用，请核对模型和用量。未发送。');
    t.source=source;t.code=route.code;
    ui.disclose(source.prompt,route.label,route.costLabel);
    ui.status('请核对大纲、候选事实与费用。仅确认后发一次，分析结果供你审核。');
  }
  function live(t){
    return t===ticket&&same(t.session)&&t.text===ui.text()&&t.view.valid();
  }
  async function analyze(){
    const t=ticket;
    if(!t?.code||flight||t.used)return;
    const valid=()=>{
      try{
        if(!live(t)||ui.channel()!==t.channel)return false;
        const route=host.inspectRoute(t.channel,t.source.prompt);
        return !!route&&!route.blocked&&route.code===t.code;
      }catch{return false}
    };
    if(!valid())return reject();
    t.used=true;
    if(t.entry&&(!await recheck(t)||!valid()))return;
    const ctl=new AbortController();flight=ctl;
    ui.busy(true);ui.status('正在分析。取消后不会重试，已发送的请求可能计费。');
    const current=()=>flight===ctl&&!ctl.signal.aborted&&valid();
    try{
      const result=await host.runSort({channel:t.channel,prompt:t.source.prompt,purpose:'world-outline',valid:current,signal:ctl.signal});
      if(flight!==ctl)return;
      if(!current())return reject();
      if(t.entry&&(!await recheck(t)||!current()))return;
      if(!result?.ok)throw Error();
      const {hints,focus}=reviewAnswer(result.text,t.steps,t.source);
      ui.annotations(t.report,hints,focus);
      ui.status('分析完成。核对引用后选择续接位置，不自动写入历史。');
    }catch{
      if(flight===ctl)ui.status('未获得能核实的完整结果。仍可用本地预览，不会自动重发。');
    }finally{
      if(flight===ctl){flight=null;ui.busy(false)}
    }
  }
  function commit(change){
    if(!same(session))return reject();
    if(!put(session.scope,change))return ui.status('当前存档无法安全更新，未改动。');
    refresh();
    if(change?.source||change?.enabled&&!eligible())return;
    ui.status((change===null?'已移除本档大纲。':change.enabled?'已启用本档大纲。':'已暂停，保留大纲。')+'随聊天正常保存。');
  }
  async function adopt(){
    const t=ticket;
    if(!t||flight||!live(t))return reject();
    if(t.entry&&(!await recheck(t)||!live(t)||flight))return;
    const start=ui.start();
    let pin=null;
    if(start!=='auto'){
      const index=Number(start);
      if(!Number.isSafeInteger(index)||!t.report[index])return ui.status('请重新选择起点。');
      const anchor=t.view.anchor;
      if(!anchor)return ui.status('当前还没有可绑定的剧情稿件，请先用自动起点。');
      pin={index,floor:anchor.floor,edition:anchor.edition};
    }
    const plan={v:1,enabled:true,rev:(session.raw?.rev??0)+1,world:t.view.world,steps:t.steps,pin};
    if(!readOutline(plan))return ui.status('大纲超出限制，请精简内容。');
    if(t.entry){
      if(pin)pin.outline=sourceStamp(t.entry.text);
      plan.source={...t.entry.ref,titleKey:sourceStamp(t.entry.title)};
      delete plan.steps;
    }
    commit(plan);
  }
  function pause(remove){
    if(!same(session))return reject();
    const p=session.raw;
    if(!goodRaw(p))return;
    clear();commit(remove?null:{...p,rev:p.rev+1,enabled:false});
  }
  function prompt(input){
    const p=stored();
    if(!p?.enabled||!eligible())return '';
    const view=stage(true);
    if(!view||!view.valid()||p.world!==view.world)return '';
    const report=progress(p.steps,view);
    const {next}=startPosition(report,p.pin,view);
    if(!next||view.blocked(next.step))return '';
    return direction(p,view,input,report);
  }
  function guard(){
    const p=stored();
    if(!p?.enabled)return null;
    const view=stage(true);
    return view&&view.valid()?backgroundGuard(p,view):null;
  }
  function cancel(){
    if(editing||read()?.source){refresh();return}
    clear();ui.status('已取消，本档设置不变。');
  }
  const mount=root=>ui.mount(root,{refresh,preview,adopt,analyze,pause,clear,manual,books,list,pick,cancel});
  return {mount,refresh,reset,prompt,guard,bookChanged,sync,
    witness:()=>{const v=loaded;return ()=>!!v&&v===loaded&&same(v.scope)},
    follows:()=>!!read()?.source&&read()?.enabled===true,
    enabled:()=>stored()?.enabled===true};
}

export function buildTimeline(snap,chat,story){
  return timeline(snap,chat,story);
}

export function observeCalendar(sample,markup,body,durationMs){
  const {current,previous}=sample;
  const same=(!current.zone&&!previous.zone)||current.zone&&current.zone===previous.zone;
  const evidence=elapsedEvidence({markup,body,current:current.time,previous:same?previous.time:null,yearDays:sample.yearDays},durationMs);
  return {...sample,issue:sample.issue||evidence.issue,reason:evidence.reason||(evidence.issue==='tags'?'tags':null),elapsed:evidence.source&&evidence.source!=='none'&&evidence.source!=='unclear'?evidence.ms:null};
}

export function calendarLabel(view){
  const t=view.calendar;
  if(t?.day==null&&t?.date==null&&!t?.local)return '';
  const parts=[];
  if(t.day!=null)parts.push('剧情第 '+t.day+' 天');
  if(t.date!=null){
    // Civil day zero is 0001-01-01. Formatting never reads the local timezone.
    const civil=(t.ms??t.date*86400000)-62135596800000;
    parts.push(new Date(civil).toISOString().slice(0,t.ms==null?10:16).replace('T',' '));
  }
  if(t.local&&t.date==null)parts.push(t.local.label);
  const source={timeline:'剧情时间轴',manual:'手动修正',body:'正文',both:'正文和角色卡',card:'角色卡'}[t.source];
  const note=t.issue==='hour'?timeProblem('hour')+'，只确认到日期。':'';
  return parts.join(' · ')+'。'+(source?'依据第 '+t.dayFloor+' 楼的'+source+'。':'')+note;
}
function calendarHint(next,view){
  if(!next.due&&!next.target)return '';
  if(next.target?.invalid)return '请核对大纲日期，例如 2026-01-03。';
  const t=view.calendar;
  if(t?.issue==='conflict'){
    const reason=timeProblem(t.reason);
    return '第 '+t.sourceFloor+' 楼剧情时间有冲突，这一幕暂缓。'+(reason?reason+'。':'请核对选中的正文和角色卡时间。');
  }
  if(t?.issue==='hour'&&next.target?.ms!=null&&next.target.date===t.date)
    return '第 '+t.dayFloor+' 楼'+timeProblem('hour')+'。核对前暂不按钟点推进。';
  if(next.target&&compareMoment(t,next.target)==null)
    return '尚未确认剧情日期或时刻。请核对角色卡时间或在正文开头写明完整日期和时间。';
  if(next.due&&view.day==null)return '尚未确认剧情日期。可在正文开头写明第几天，暂不提前推进。';
  return '';
}
