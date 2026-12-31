import {elapsedEvidence,timeProblem,instant,sceneYears} from '../domain/time-evidence.mjs';
import {stamp} from '../domain/edition.mjs';

const HOUR=3600000;
const nonnegative=n=>Number.isSafeInteger(n)&&n>=0;
const knownHours=h=>Number.isFinite(h)&&h>=0&&Number.isSafeInteger(Math.round(h*HOUR));
const named=w=>typeof w?.name==='string'&&w.name.trim()&&knownHours(w.hours)&&
  (w.outsideHours==null||knownHours(w.outsideHours));
const unique=ws=>Array.isArray(ws)&&ws.every(named)&&new Set(ws.map(w=>w.name)).size===ws.length;
const versions=state=>state?.clock?.timeline;
const labels={tag:'建图',body:'正文',variable:'变量',travel:'故事内时间切换'};
const issues={conflict:'时间依据冲突',tags:'时间块不明确',range:'时长超出范围',world:'所属世界未确认'};

// Own the clock of a single graph. Never reach into the host or start work
// from a load, an edit or a restored contribution.
export function createStoryClock(core,compat,pages,publish){
  // Project on an isolated copy. An immutable or rejected field must leave
  // the entire clock and its matching selection keys untouched.
  function commit(state,log,extra=[]){
    const l=state.living;
    if(!l||!Array.isArray(l.tasks)||state.clock!=null&&
        (typeof state.clock!=='object'||Array.isArray(state.clock)))return false;
    const clock={...(state.clock||{day:0,phase:''}),timeline:log};
    const living={tasks:l.tasks.map(t=>({...t}))};
    if(!core.projectClock({clock,living}))return false;
    const changes=[[state,'clock',clock],[l,'worlds',living.worlds],...extra];
    living.tasks.forEach((t,i)=>{if(t.after!==l.tasks[i].after)changes.push([l.tasks[i],'after',t.after])});
    return publish(changes);
  }
  function eligible(m){
    return m && !m.is_system && m.role!=='system' && m.role!=='tool' && !m.extra?.is_hidden &&
      !m.extra?.world_engine_non_story && !m.extra?.isSmallSys && !m.extra?.tool_invocations?.length &&
      !compat.temporary(m) && compat.selected(m);
  }
  function signal(chat,i,mode){
    const prev=chat[i-1],curr=chat[i];
    const start=prev?.is_user&&eligible(prev)?core.clockInputs(prev,mode):null;
    const end=core.clockInputs(curr,mode);
    const blocked=!!(prev?.is_user&&core.isNonStoryUserInput(prev.mes,prev.extra));
    const visible=!!eligible(curr)&&!curr.is_user&&curr.role!=='user';
    if(visible&&!blocked&&![start,end].some(x=>x?.time||x?.zone||x?.ambiguous))return '';
    return stamp(JSON.stringify([visible,blocked,start,end]));
  }
  function compact(row){
    if(!row.years&&row.world==='当前世界'&&!row.pinned&&!row.rateSource&&!row.rate&&!row.signal&&
       (row.source==='none'||row.source==='tag'&&row.ms>0))return row.ms;
    return row;
  }
  function sample(chat,i,view,ctx,prior){
    const m=chat[i], prev=chat[i-1];
    const direct=core.clockInputs(m);
    const recent=chat.slice(Math.max(0,i-11),i+1).filter(eligible);
    const env=core.environment(ctx.books,recent,ctx.prefs);
    // A later change to a manual world override must not move older time.
    const world=prior?(prior.pinned||!direct.zone?prior.world:direct.zone):env.world;
    const data={world,signal:signal(chat,i)};
    if(prior?.pinned||!prior&&ctx.prefs.world)data.pinned=true;
    if(prior?.world===world){
      if(prior.rate)data.rate=prior.rate;
      if(prior.rateSource)data.rateSource=prior.rateSource;
    }else if(!prior && env.locked && (direct.zone||ctx.prefs.lock==='on'||ctx.prefs.world||core.environmentInputs(recent).zone)){
      if(Number.isFinite(env.ratio)&&env.ratio>0)data.rate=env.ratio;
      if(env.rateSource)data.rateSource=env.rateSource;
    }
    // A compressed older key lacks a separate body checksum. Reuse it only
    // on the same, already accepted edition when its starting time changes.
    const accepted=prior&&prior.source!=='held'&&!view.changed&&view.last?.slot==null&&view.last?.key===view.page.key;
    if(!eligible(m)||m.is_user||m.role==='user'||view.blocked||view.page.ignore&&!accepted||
       core.parallelFloor(m)||core.isNonStoryReply(m.mes,m.extra)||
       prev?.is_user && core.isNonStoryUserInput(prev.mes,prev.extra))return {...data,source:'held',ms:0};
    const raw=core.clockMarkup(core.graphMarkup(m.mes),ctx.cfg.customExcludeTags);
    const body=core.extractStoryDigest(raw,ctx.cfg)||(ctx.loose?core.relaxedStory(raw,ctx.cfg):'');
    if(!body||core.onlyPayload(core.receiptText(raw)))return {...data,source:'held',ms:0};
    const a=eligible(prev) && (prev.is_user || prev.role==='user') ? core.clockInputs(prev) : {};
    const same=!a.zone&&!direct.zone || a.zone && a.zone===direct.zone;
    if(direct.ambiguous||same&&a.ambiguous)return {...data,issue:'conflict',reason:'fields',ms:0};
    // A late variable rewrite can invalidate the anchor. It is never a
    // license to charge half a year or silently move a committed graph.
    if(prior?.cut&&!ctx.jump)return prior.signal===data.signal?prior:
      {...data,cut:true,issue:'conflict',reason:'travel',ms:0};
    const jump=ctx.jump;
    if(jump?.floor===i){
      if(jump.blocked||jump.elapsed==null)return {...data,issue:'conflict',reason:'travel',ms:0,cut:true};
      return {...data,world:jump.world,ms:jump.elapsed,source:'travel',cut:true,
        ...(jump.kind==='visit'&&jump.from!=null?{departure:jump.from}:{})};
    }
    // Only a unique explicit calendar rule from the original world may
    // convert years. Never re-price an old save on load or on a later edit.
    const rules=(env.permissions||'').split(/[。！？；\n]/u).map(s=>s.trim()).filter(s=>/每年|一年有|闰年/u.test(s));
    const days=rules.length===1&&/^(?:本世界)?每年\s*([1-9]\d{0,3})\s*天$/u.exec(rules[0]);
    const yearDays=prior?prior.yearDays:world===env.world&&days?Number(days[1]):undefined;
    const evidence=elapsedEvidence({markup:raw,body,previous:same?a.time:null,current:direct.time,yearDays},core.durationMs);
    const years=sceneYears(body);
    if(years&&!evidence.issue){
      data.years=years;
      if(yearDays&&evidence.source?.includes('body'))data.yearDays=yearDays;
    }
    const start=same&&instant(a.time),end=instant(direct.time);
    if(start?.date&&end?.date&&end.ms<start.ms)evidence.departure=start.ms;
    return {...data,...evidence};
  }

  // A pre-upgrade snapshot includes its own floor. Match only the suffix
  // and only where one world and the original counters can be reconciled.
  function recover(store,chat,ctx){
    const state=store.state,l=state?.living,q=store.cadence;
    if(!l || versions(state)!=null || !unique(l.worlds)||!l.worlds.length ||
       !Array.isArray(l.history)||!Array.isArray(q?.floors)||!nonnegative(q.through)||q.through>=chat.length||
       !l.worlds.every(w=>nonnegative(w.floor)&&w.floor<=q.through)||
       !q.floors.every((i,k)=>nonnegative(i)&&i<=q.through&&(!k||q.floors[k-1]<i)))return false;
    const latest=l.history.filter(h=>nonnegative(h?.floor)&&h.floor<chat.length&&h.floor<=q.through&&
      unique(h.data?.worlds)&&h.data.worlds.length===l.worlds.length&&
      h.data.worlds.some(w=>w.floor===h.floor)&&h.data.worlds.every(w=>nonnegative(w.floor)&&w.floor<=h.floor&&
        l.worlds.some(v=>v.name===w.name&&v.floor>=w.floor&&v.hours>=w.hours))).sort((a,b)=>b.floor-a.floor).find(h=>{
      const m=chat[h.floor];
      if(!eligible(m)||m.is_user||m.role==='user')return false;
      const head=pages.inspect(store,chat,h.floor);
      return !head.blocked&&!(head.changed&&store.storyEditions?.[h.floor]);
    });
    if(!latest)return false;
    const through=latest.floor;
    const base=latest.data.worlds.map(w=>({...w}));
    const suffix=q.floors.filter(i=>i>through);
    const rows={}, sums=new Map(base.map(w=>[w.name,{old:0,all:0}]));
    const staged={storyEditions:{...store.storyEditions}};
    const archive={...ctx,prefs:{...ctx.prefs,world:'',lock:'off',ratio:0},books:[]};
    for(const i of suffix){
      const m=chat[i];
      if(!eligible(m)||m.is_user)continue;
      const view=pages.inspect(store,chat,i);
      if(view.changed&&store.storyEditions?.[i]||view.blocked||view.page.ignore)continue;
      const {legacy=0,...entry}=sample(chat,i,view,archive);
      // Never trade an already counted interval for a larger, unrelated
      // missing one when the exact older basis now disagrees.
      if(legacy&&legacy!==entry.ms)return false;
      const w=l.worlds.find(w=>w.name===entry.world);
      if(!w||i>w.floor || base.length>1&&!core.clockInputs(m).zone)continue;
      // No use of today's books or ratios for pre-upgrade history.
      if(entry.source==='held')continue;
      const sum=sums.get(w.name);
      sum.old+=legacy;
      sum.all+=entry.ms;
      rows[i]=compact(entry);
      if(!staged.storyEditions[i])pages.save(staged,i,view.page);
    }
    for(const w of base){
      const current=l.worlds.find(x=>x.name===w.name),sum=sums.get(w.name);
      const delta=Math.round(current.hours*HOUR)-Math.round(w.hours*HOUR);
      if((delta!==sum.old && delta!==sum.all) || sum.all<delta ||
          w.outsideHours!==current.outsideHours)return false;
    }
    if(!Object.keys(rows).length)return false;
    // No messages, model requests, graph replay or cadence/fee changes.
    return commit(state,{version:1,through,base,rows,recovered:true},[
      [store,'storyEditions',staged.storyEditions]
    ]);
  }

  function previous(store,i){
    return core.clockEntry(versions(store.state)?.rows?.[i]??store.storyEditions?.[i]?.untimed);
  }
  function record(state,chat,i,view,ctx,prior){
    if(!chat[i]||!nonnegative(i)||i<1)return null;
    const worlds=state?.living?.worlds||[];
    if(!unique(worlds))return null;
    const log=versions(state)??{version:1,through:i-1,base:worlds.map(w=>({...w})),rows:{}};
    if(log.version!==1||!log.rows||i<=log.through&&!prior)return null;
    const {legacy,...row}=sample(chat,i,view,ctx,prior);
    // An unresolved excursion must never fast-forward the waiting clock
    // merely because the card has returned to the prior century.
    if(!row.cut&&row.ms>0&&chat[i-1]?.is_user){
      const to=instant(core.clockInputs(chat[i]).time);
      if(to?.date){
        const start=instant(core.clockInputs(chat[i-1]).time);
        if(start?.date)for(const k of Object.keys(log.rows).reverse()){
          if(+k>=i)continue;
          const p=log.rows[k];
          if(!p||p.world!==row.world)continue;
          if(p.departure>start.ms&&p.departure<=to.ms){
            row.issue='conflict';row.reason='travel';row.ms=0;delete row.source;break;
          }
          if(p.cut)break;
        }
      }
    }
    // A selected reply can precede the first graph. Keep its zero-time
    // position for later corrections without creating a placeholder graph.
    if(!state&&!row.ms&&!row.cut){view.page.untimed=compact(row);return null}
    const next={...log,rows:{...log.rows,[i]:compact(row)}};
    if(i<=log.through){next.limited=!!log.base.length;next.through=i-1}
    const target=state||core.emptyState();
    core.life(target);
    return commit(target,next)?target:null;
  }

  function describe(state){
    const log=versions(state), lines=[];
    const worlds=state?.living?.worlds;
    if(!Array.isArray(worlds))return lines;
    if(log&&!core.validTimeline(log))lines.push('时间记录格式无法核实，保留原有计数。');
    if(log?.limited)lines.push('改动早于可还原范围，旧档合计仍保留。');
    else if(log?.recovered)lines.push('已从第 '+log.through+' 楼之后核对旧档时间，未补跑剧情。');
    else if(log?.base?.length)lines.push('保留旧档计数，逐楼记录从第 '+(log.through+1)+' 楼开始。');
    else if(!log&&worlds.length)lines.push('沿用旧档时间，缺少可复核的逐楼记录。');
    const fmt=h=>knownHours(h)?core.durationLabel(Math.round(h*HOUR)):'待核对';
    for(const w of worlds.slice(-4)){
      if(!w)continue;
      const source=typeof w.timeSource==='string'&&w.timeSource.split('+').map(k=>labels[k]).filter(Boolean).join('、');
      let line=w.name+' · 已知流逝 '+fmt(w.hours);
      if(w.outsideHours!=null)line+='，折算外界 '+fmt(w.outsideHours);
      if(w.rateSource==='rule')line+='（世界书比例）';
      if(w.rateSource==='setting')line+='（本档设置的比例）';
      if(w.rateSource==='conflict')line+='（比例冲突，外界时间未换算）';
      if(w.clockIssue){
        const reason=timeProblem(core.clockEntry(log?.rows?.[w.issueAt])?.reason);
        line+=' · 第 '+w.issueAt+' 楼'+(issues[w.clockIssue]||'时间待核对')+(reason?'。'+reason+'，这段暂不计时。':'');
      }
      else if(source)line+=' · 最近依据为'+source;
      const latest=core.clockEntry(log?.rows?.[w.floor]);
      if(latest?.years&&!latest.issue&&latest.world===w.name&&!latest.ms&&Number.isFinite(latest.years))
        line+=' · 第 '+w.floor+' 楼写明过了'+(latest.years===0.5?'半年':latest.years+'年')+'，缺少换算依据，未加到等待时长。';
      lines.push(line);
    }
    return lines;
  }
  // On load only, keep a matching pre-upgrade count. The concession belongs
  // to this message and this reading, not to subsequent variable edits.
  const adopted=new WeakMap();
  function needsRefresh(store,chat,i,loading=false){
    const prior=previous(store,i),m=chat[i];
    if(!prior||!m)return false;
    const now=signal(chat,i);
    if(prior.signal===now){adopted.delete(m);return false}
    if(loading&&prior.signal===signal(chat,i,'legacy')){
      adopted.set(m,{prior:prior.signal,now});
      return false;
    }
    const seen=adopted.get(m);
    return !seen||seen.prior!==prior.signal||seen.now!==now;
  }
  function refresh(store,chat,i,view,ctx){
    if(view.transaction||!needsRefresh(store,chat,i))return false;
    const next=record(store.state,chat,i,view,ctx,previous(store,i));
    if(!next)return view.page.untimed!=null&&publish([[store.storyEditions[i],'untimed',view.page.untimed]]);
    return next===store.state||publish([[store,'state',next]]);
  }

  // ST reports the new chat length for both middle and tail deletions.
  // Match the surviving object in this chat and confirm the selected edition.
  // A repeated sentence in another world cannot serve as an identity.
  function shifted(store,chat){
    const moved=new Map();
    const positions=pages.local(store).positions;
    if(!positions)return moved;
    for(let i=1;i<chat.length;i++){
      const m=chat[i],old=positions.get(m);
      if(!(old>i))continue;
      const entry=pages.previous(store,old);
      if(!entry||entry.key!==pages.read(m).key)continue;
      // A withdrawn answer has no remaining time. Its withdrawal must still
      // follow the selected object and must not attach to its replacement.
      const clock=previous(store,old);
      if(clock||entry.muted||entry.holds?.length||pages.previous(store,i)?.holds?.length)
        moved.set(i,{clock,entry});
    }
    return moved;
  }

  return {record,recover,describe,refresh,needsRefresh,shifted,previous};
}
