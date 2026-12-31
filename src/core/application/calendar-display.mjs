// Selected dates can constrain schedules. They never write elapsed time or grant knowledge.
import {stamp} from '../domain/edition.mjs';
import {parseDate,compareDate,shiftDate} from '../domain/calendar-date.mjs';
import {elapsedEvidence} from '../domain/time-evidence.mjs';
import {stampOf,sceneYears} from '../domain/time-evidence.mjs';
import {ordinal} from '../domain/story-calendar.mjs';
import {calendarMemory} from './calendar-memory.mjs';
import {customDate,parseMonths,projectDay} from '../domain/custom-calendar.mjs';

const fingerprint=values=>stamp(JSON.stringify(values));
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const dayNumber=n=>integer(n)&&n>0&&n<=999999;
const validLabel=s=>typeof s==='string'&&s.length<=80&&!!s.trim()&&
  !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>{}]/u.test(s);
const value=(o,k)=>Object.getOwnPropertyDescriptor(o,k)?.value;
const changed='聊天或时间记录已变化，这次没保存。请重新打开时间轴。';
const asText=(label,day)=>day?label+' · 剧情第 '+day+' 天':label;
const size=32;

function readItems(raw,scope){
  if(raw===undefined)return [];
  if(!raw||value(raw,'v')!==1||typeof value(raw,'scope')!=='string')return null;
  if(value(raw,'scope')!==scope)return []; // a branch may have copied its parent's metadata
  const items=value(raw,'items');
  if(!Array.isArray(items)||items.length>64)return null;
  const result=[],seen=new Set();
  for(let i=0;i<items.length;i++){
    const m=value(items,i);
    if(!m||typeof m!=='object')return null;
    const r={};
    for(const k of ['segment','floor','edition','label','day','only','table'])r[k]=value(m,k);
    if(value(m,'play')===true)r.play=true;
    if(!integer(r.floor)||!validLabel(r.label)||r.day!==null&&!dayNumber(r.day)||typeof r.only!=='boolean'||
       typeof r.table!=='string'||r.table.length>2048||!validLabel(r.segment)||!validLabel(r.edition))return null;
    const key=r.segment+'/'+r.floor;
    if(seen.has(key))return null;
    seen.add(key);result.push(r);
  }
  return result;
}


// Only a scene heading can set the present. Never scan summaries, instructions
// or the body for the last date-like string.
function heading(text){
  const body=text.slice(0,384).trim().replace(/^(?:故事时间[：:]\s*)?第[一二三四五六七八九十零两\d]+[天日][，,：:\s]+/u,'');
  const [line,next]=body.split(/[。\r\n！]/u,2);
  if(next&&parseDate(next))return null;
  const bracket=/^(【[^】]+】|\[[^\]]+\])/u.exec(line);
  const candidate=bracket?.[1]||line;
  if(bracket&&/回忆|计划|假如|可能|据说|约定|明天|昨日|往事|梦境|预告|预言|回想|或|未来|[?？]/u.test(line.slice(candidate.length)))return null;
  const custom=customDate(body);
  const withTime=custom&&parseDate(line.split(/[，,]/u,1)[0]);
  return parseDate(candidate)||withTime||custom&&parseDate(custom.label);
}

function currentFields(message){
  const text=message||'';
  const tag=/^\s*(?:<recorder_output>\s*)?(?:<recorder_body>\s*)?<tp>\s*([^<\r\n@]{1,120})(?:@[^<]{0,480})?\s*<\/tp>/iu.exec(text);
  return tag&&!/<tp>/iu.test(text.slice(tag[0].length))?parseDate(tag[1]):null;
}
function same(a,b){
  return a.era===b.era&&a.year===b.year&&a.month===b.month&&a.day===b.day&&
    (a.minute==null||b.minute==null||a.minute===b.minute);
}
function candidates(source,memory,floor){
  const dates=[];
  function add(date,name,inferred=false){
    if(date)dates.push({date,source:name,inferred});
  }
  add(heading(source.text),'正文');
  add(currentFields(source.scene),'场景栏');
  for(const field of source.fields)add(parseDate(field),'角色卡');
  if(source.time)add(parseDate(source.time),'角色卡');
  if(source.arrival)add(parseDate(source.arrival),'时间线');
  try{
    for(const item of memory(floor,source.message||'',source.text))
      add(item.date,item.source,item.inferred);
  }catch{ /* A missing optional plugin cannot suppress the selected reply. */ }
  const strong=dates.filter(d=>!d.inferred);
  const choices=(strong.length?strong:dates).sort((a,b)=>Number(a.date.minute==null)-Number(b.date.minute==null));
  const first=choices[0]?.date;
  const conflict=choices.some(c=>!same(first,c.date));
  const names=[...new Set(choices.map(c=>c.source))].join('、');
  const hints=[...new Set(choices.map(c=>c.source+' '+c.date.label))];
  return {date:conflict?null:first,conflict,inferred:!strong.length&&dates.length>0,names,
    details:hints.slice(0,4).join('，'),card:choices.find(c=>c.source==='角色卡')?.date};
}
function inspect(source,memory,floor,durationMs){
  if(!source||source.stop)return source;
  const edition=source.edition??stamp([source.slot,source.text].join('\n'));
  let day=source.day;
  if(source.day===undefined){
    const days=new Set((source.ordinals||[]).map(v=>ordinal('第'+v.replace(/^第|[天日]$/gu,'')+'天')));
    const first=source.text.split(/[。！\n]/u,1)[0];
    if(!/假如|可能|听说|回忆|以为|据说|打算|梦境|预告|预言|计划|约定|明天|昨天|[?？]/u.test(first)){
      const day=ordinal(first.replace(/^[【\[]/u,''));
      if(day)days.add(day);
    }
    day=days.size===1?[...days][0]:null;
  }
  const direct=candidates(source,memory,floor);
  const saved=source.saved;
  const elapsed=durationMs?elapsedEvidence({markup:source.markup||'',body:source.text,yearDays:saved?.yearDays},durationMs):{};
  const values=[];
  if(elapsed.source&&!['none','unclear'].includes(elapsed.source))values.push(elapsed.ms);
  const evidence=[];
  if(elapsed.source?.includes('body'))evidence.push('正文');
  if(elapsed.source?.includes('tag'))evidence.push('建图时长');
  if(saved&&saved.source&&!['none','unclear','held','travel'].includes(saved.source)&&!saved.issue){
    values.push(saved.ms);
    evidence.push('轻量记忆');
  }
  const bad=!!elapsed.issue||values.some(n=>!integer(n)||n!==values[0])||!!source.held;
  const bodyMinutes=elapsed.source?.includes('body')&&!elapsed.issue&&integer(elapsed.ms)&&elapsed.ms%60000===0?
    elapsed.ms/60000:null;
  const ms=values[0];
  return {...direct,day,years:sceneYears(source.text),reset:!!source.reset,bad,bodyMinutes,
    minutes:bad||ms==null||ms%60000?null:ms/60000,elapsed:evidence.join('、'),
    edition:fingerprint([source.proof??edition,source.fields,day,source.world]),
    legacy:fingerprint([edition,source.fields,day,source.world]),
    witness:fingerprint([source.proof,direct.details,saved,ms,bad])};
}
function discrepancy(a,b,table){
  const delta=compareDate(a,b,table);
  if(delta&&Number.isInteger(delta))return '与角色卡相差 '+Math.abs(delta)+' 天';
  return '角色卡记为 '+b.label;
}
const present=(d,day)=>asText(d?.label||'',day);
const dated=(date,hint,other={})=>({date,hint,...other});
const show=(r)=>r?.text||r?.date?.label||'';

// Public data for the editor contains labels, never messages or state objects.
export function calendarReader({scopeKey,world,cut,through,raw,get,live,guard,put,book,chatId,records,durationMs,play=false}){
  const scope=fingerprint(scopeKey),segment=fingerprint([world,cut]);
  const items=readItems(raw,scope);
  if(!items)return {problem:'历法记录无法核实，已保留原数据。'};
  const list=items.filter(m=>m.segment===segment&&m.floor<=through&&(!play||m.play&&!m.only)).sort((a,b)=>b.floor-a.floor);
  const start=cut?.[0]??0;
  const rows=new Map();
  const initMemory=()=>calendarMemory({book,chatId,world,parseDate,records});
  const memory=initMemory();
  const read=(i,fresh=false)=>inspect(get(i,fresh),fresh?initMemory():memory,i,durationMs);
  function row(i){
    if(!integer(i)||i<start||i>through)return null;
    if(!rows.has(i))rows.set(i,read(i));
    return rows.get(i);
  }
  const matches=(r,pin)=>!!r&&!r.stop&&!!pin&&(pin.edition===r.edition||pin.edition===r.legacy);
  const sourceAt=i=>list.find(m=>m.floor===i);
  function project(i,r,pin){
    if(!pin?.day||!r.date||r.conflict||pin.floor>=i||pin.only)return null;
    const origin=row(pin.floor);
    if(!matches(origin,pin))return null;
    const anchor=parseDate(pin.label);
    if(!anchor)return null;
    let day;
    try{day=projectDay(anchor,pin.day,parseMonths(pin.table),r.date)}catch{return null}
    if(day==null||day<pin.day||r.day!=null&&r.day!==day)return null;
    return day;
  }

  function step(i,r,prev,anchors){
    const pin=anchors.find(m=>m.floor===i);
    if(matches(r,pin)){
      const date=parseDate(pin.label);
      return dated(date,'手动修正'+(pin.only?' · 只改了这一楼':' · 后续从这里推算'),{
        text:asText(pin.label,pin.day),day:pin.day,base:pin.only?null:pin,manual:true});
    }
    const expired=pin?'这楼的回复或日期变了，原来的修改已停用。':'';
    if(expired||r.reset)prev=null;
    const base=prev?.base;
    const table=base?.table||'';
    // The waiting clock may have held a card/body mismatch. A player
    // correction can still project the explicit narrative delta in this view.
    const elapsed=base&&r.card&&r.names==='角色卡'&&r.bodyMinutes!=null?r.bodyMinutes:r.minutes;
    let shift=prev?.date&&elapsed!=null?shiftDate(prev.date,elapsed,table,r.date):null;
    let annual=false;
    if(!shift&&!r.bad&&elapsed==null&&r.years&&Number.isInteger(r.years)&&prev?.date?.year){
      const d=prev.date;
      if(table||!d.era&&/^\d+月$/u.test(d.month)){
        const end=parseDate(d.era+(d.year+r.years)+'年'+d.month+d.day+'日');
        if(end&&compareDate(end,d,table)>0){shift=end;annual=true}
      }
    }
    const distance=annual?r.years+' 年':elapsed+' 分钟';
    if(base&&shift&&r.card&&!same(shift,r.card)&&(!r.date||r.names==='角色卡')&&!r.conflict){
      const hint='推测 · 你改过第 '+base.floor+' 楼的时间。'+
        (r.elapsed.includes('正文')?'按正文往后算了 ':'按记录往后算了 ')+distance+'，'+discrepancy(shift,r.card,table)+'。';
      const projected=project(i,{...r,date:shift},base);
      return dated(shift,hint,{base,inferred:true,projected,text:present(shift,projected),day:projected});
    }
    if(r.conflict)return dated(null,'两处时间不一致，请确认用哪一个。'+r.details,{conflict:true});
    if(r.date&&!(shift&&r.inferred)){
      const projected=project(i,r,base),day=projected??r.day;
      const delta=prev?.date&&compareDate(r.date,prev.date,table);
      const minutes=delta>0&&delta<=1&&r.date.minute!=null&&prev.date.minute!=null?Math.round(delta*1440):null;
      const agree=shift&&same(shift,r.date);
      const mismatch=shift&&!agree||r.bad;
      const hint=expired+(r.inferred?'推测 · 根据':'来自')+r.names+
        (mismatch?' · 还不能确定过了多久':minutes?' · 比上次晚 '+minutes+' 分钟':'');
      return dated(r.date,hint,{base:delta<0||r.inferred?null:base,inferred:r.inferred,
        text:present(r.date,day),day,projected});
    }
    if(shift){
      const projected=project(i,{...r,date:shift},base),day=projected??r.day;
      return dated(shift,'推测 · '+(base?'从第 '+base.floor+' 楼改过的时间开始':'从上次记录开始')+'，按'+(annual?'正文':r.elapsed)+'往后算了 '+distance,
        {text:present(shift,day),day,projected,base,inferred:true});
    }
    if(r.years&&!r.bad)return dated(null,expired+'正文写明过了'+(r.years===0.5?'半年':r.years+'年')+'。还不能确定具体日期，可以在这里填写。');
    return dated(null,expired+(r.bad?'几处记录对不上，暂时算不出时间。':r.minutes!=null?'缺少起始时间或每月的天数，暂时算不出几点。':'没找到这一楼的时间。你知道的话，可以自己填。'),
      {noReport:!r.bad&&r.minutes==null,text:r.day?'剧情第 '+r.day+' 天':'',day:r.day,base:r.bad?null:base});
  }

  // Windows are bounded by floor (including skipped messages). Past pages
  // cannot borrow an anchor or a date from later on the same branch.
  function windowAt(end,anchors=list){
    const first=Math.max(start,end-(play?65:size)+1),data=[];
    let previous=null;
    for(let i=Math.max(start,play?first:first-size);i<=end;i++){
      const r=row(i);
      if(!r)continue;
      if(r.stop){
        previous=null;
        if(i>=first)data.push({floor:i,blocked:true,hint:'暂时无法确认这条回复属于当前剧情，不能修改。'});
        continue;
      }
      let value=step(i,r,previous,anchors);
      if(play&&!value.manual){
        const delta=value.date&&previous?.date?compareDate(value.date,previous.date,value.base?.table||''):null;
        if(r.bad||delta<0||r.inferred&&!r.minutes||r.years&&!value.date&&!r.minutes||
           r.years&&previous?.date?.year&&value.date?.year&&Number.isInteger(r.years)&&value.date.year-previous.date.year!==r.years)
          value={conflict:true};
        else if(value.inferred&&(!previous?.date||r.minutes==null&&!r.years))value={};
        else if(value.date&&r.minutes!=null&&previous?.date&&previous.date.minute!=null&&value.date.minute!=null&&
          delta!=null&&Math.round(delta*1440)!==r.minutes&&!value.inferred)
          value={conflict:true};
        else if(!value.date&&!r.minutes&&!r.day&&!r.reset&&!value.conflict&&previous?.date&&!r.years)
          value={...previous,carried:true,manual:false};
      }
      if(i>=first)data.push({...value,floor:i});
      previous=value.manual&&!value.base?step(i,r,previous,anchors.filter(m=>m.floor!==i)):value;
    }
    return {data,older:first>start?first-1:null};
  }
  const active=windowAt(through).data;
  if(play){
    const byFloor=new Map(active.map(v=>[v.floor,v]));
    // The old ordinal/civil check remains authoritative for its conflicts.
    // Never use a carried or projected label to date a past event.
    function moment(i,legacy,prior,allowed,info){
      const r=rows.get(i),v=byFloor.get(i);
      if(!v||!r)return legacy;
      const hold=()=>({date:null,day:null,ms:null,dayFloor:null,issue:'conflict',sourceFloor:i,reason:legacy.reason});
      if(v.blocked||info.current?.zone&&info.current.zone!==world)return hold();
      if(legacy.issue==='hour'&&!v.manual)return legacy;
      if(v.conflict)return r.years&&!r.date&&!r.bad&&!r.conflict?{...hold(),issue:'gap',years:r.years}:hold();
      if(!v.date||v.carried){
        if(r.years&&!v.date)return {...hold(),issue:'gap',years:r.years};
        return legacy;
      }
      const corrected=v.manual||v.base&&v.inferred;
      if(!corrected&&(legacy.issue==='conflict'||legacy.issue==='world'))return legacy;
      if(!allowed&&r.names?.includes('正文')&&!corrected)return hold();
      const local=v.date,table=v.base?.table||'';
      const civil=!local.era&&local.year!=null&&/^\d+月$/u.test(local.month)?
        stampOf(String(local.year).padStart(4,'0')+'年'+local.month+local.day+'日'):null;
      const date=civil?.date??null;
      const ms=date!=null&&local.minute!=null?date*86400000+local.minute*60000:null;
      if(!corrected&&legacy.date!=null&&date!=null&&legacy.date!==date)return hold();
      const day=v.day??(corrected?null:legacy.day);
      if(!corrected&&v.day&&legacy.day&&v.day!==legacy.day)return hold();
      const spans=legacy.spans||v.inferred||v.manual||!r.names?.includes('正文')&&legacy.dayFloor!==i;
      // Keep civil timestamps with second precision from the original clock.
      const exactMs=!corrected&&date!=null&&legacy.date===date&&legacy.ms!=null?legacy.ms:ms;
      return {local,table,day,date,ms:exactMs,years:r.years,dayFloor:i,spans,source:corrected?'manual':legacy.source||'timeline',
        origin:v.base?.floor??legacy.origin,issue:day==null?'anchor':null};
    }
    return {moment,world,witness(){
      // Include exact memory matches and selected card fields, even if the
      // other plugin changed them without replacing the store object.
      const fresh=initMemory();
      return fingerprint([readItems(raw,scope),[...rows.keys()].map(i=>{
        const s=get(i,false);
        if(!s||s.stop)return s;
        return [s.proof,s.slot,s.fields,s.time,s.ordinals,s.held,s.saved,fresh(i,s.message,s.text)];
      })]);
    }};
  }
  const last=active.at(-1),recent=last?.floor??null;
  const shown=i=>active.find(v=>v.floor===i)??windowAt(i).data.find(v=>v.floor===i);
  function label(i){
    if(!list.length||!integer(i)||i<start||i>through)return '';
    const v=shown(i);
    if(!v||!v.manual&&!v.projected)return '';
    return show(v)+(v.inferred?' · 推测':'');
  }
  // A selected floor's own date is not proof of when an event occurred.
  function floorDate(i){
    const manual=label(i);
    if(manual)return manual;
    const r=row(i);
    return r?.date&&!r.inferred?r.date.label:'';
  }
  function history(end=through){
    if(!live())return {error:changed};
    if(!integer(end)||end<start||end>through)return {error:'请填写这段故事里的楼号。'};
    const {data,older}=windowAt(end);
    return {rows:data.reverse().filter(v=>v.floor===end||show(v)||v.conflict||v.blocked||!v.noReport).map(v=>({floor:v.floor,blocked:v.blocked,label:show(v)||'日期待核对',hint:v.hint})),older};
  }
  function describe(i){
    if(!live())return {error:changed};
    const r=row(i),m=sourceAt(i),canClear=!!m;
    if(!r||r.stop)return {canClear,error:'请选当前故事里的一条有效回复。玩家发言不能改时间。'};
    const match=matches(r,m)?m:null;
    const v=shown(i);
    return {canClear,day:match?.day??v?.day??r.day??'',
      label:match?.label??v?.date?.label??'',fixed:false,
      table:match?.table??v?.base?.table??'',only:!!match?.only,
      help:match&&!match.play&&!match.only?'旧标记只用于显示。重新预览并保存后，才会影响大纲和推进。':m&&!match?'这楼的回复或日期变了，原来的修改已停用。':v?.hint||'可直接填写本楼的历法日期。'};
  }
  function preview(fields,remove=false){
    if(!live())return {error:changed};
    const i=fields.floor,r=row(i),old=sourceAt(i);
    const retained=items.filter(m=>m.segment!==segment||m.floor!==i);
    let message;
    if(remove){
      if(!old)return {error:'这一楼没有标记。'};
      message='清除第 '+i+' 楼标记？后续日期和到期条件将重新核对，不改正文或累计时长。';
    }else{
      if(!r||r.stop)return {error:describe(i).error};
      const label=fields.label.trim(),day=fields.day===''?null:Number(fields.day);
      if(!validLabel(label))return {error:'请填写历法日期，不要包含标签。'};
      const date=parseDate(label);
      if(!date&&(/[:：]|\d{1,2}月|\d{4}[-/.]\d/u.test(label)||!day))
        return {error:'未能读懂日期，请核对月日和时分。如「4月17日 00:00」。节日名称可配合剧情日序只标本楼。'};
      if(day!==null&&(!/^[1-9]\d{0,5}$/u.test(String(fields.day))||!dayNumber(day)))return {error:'剧情第几天可留空，或填 1 到 999999 的整数。'};
      if(day!=null&&r.day!=null&&day!==r.day)return {error:'本楼已有剧情第 '+r.day+' 天的依据，不能用标注改写。'};
      if(retained.length>=64)return {error:'本档最多保留 64 条标记，请先清除不再使用的标记。'};
      const only=!!fields.only||!date;
      const table=only?'':fields.table.trim();
      if(table){
        let months;
        try{months=parseMonths(table)}catch(e){return {error:e.message}}
        if(projectDay(date,day??1,months,date)!==(day??1))return {error:'月表未包含该月，或本日超出设置的天数。'};
      }
      const record={floor:i,day,label,only,table,segment,edition:r.edition,...(!only?{play:true}:{})};
      retained.push(record);
      message='第 '+i+' 楼　'+asText(label,day)+(old?'（替换原标记）':'')+'\n'+
        (only?'只改这一楼的显示。':'大纲和推进会从这里判断日期。不会补算等待时长，也不会改聊天原文和角色卡。');
      if(!only&&recent!=null&&recent>i&&recent-i<size){
        const updated=windowAt(recent,[record,...list.filter(m=>m.floor!==i)]).data.at(-1);
        if(updated?.base===record&&show(updated))message+='\n第 '+recent+' 楼　'+show(updated)+(updated.inferred?' · 推测':'');
      }
    }
    const sameRow=()=>{
      const current=read(i,true);
      return current?.edition===r?.edition&&current?.witness===r?.witness;
    };
    if(!sameRow())return {error:changed};
    const check=guard(),prior=fingerprint(items);
    let used=false;
    return {message,commit(){
      if(used||!live()||!check()||fingerprint(readItems(raw,scope))!==prior||!sameRow())return changed;
      used=true;
      return put(retained.length?{v:1,scope,items:retained}:undefined)?'':'本档暂不能写入，请等当前操作结束后再试。';
    }};
  }
  const earlier=!show(last)&&!last?.conflict&&!last?.blocked?active.findLast(v=>show(v)):null;
  return {label,floorDate,describe,preview,history,through,recent,initial:recent,marks:list.map(m=>m.floor),
    latest:active.filter(v=>show(v)).slice(-4).reverse().map(v=>({floor:v.floor,label:show(v),hint:v.hint})),
    pending:!!(last?.conflict||last?.blocked),heading:show(last),hint:(last?.hint||'最近没找到具体时间，可以查以前的记录。')+
      (earlier?'。上次记录在第 '+earlier.floor+' 楼，'+show(earlier):'')};
}
