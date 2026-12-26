import {endClaim,registerRisk,decide,observe} from '../domain/consequences.mjs';
import {elapsedSince} from '../domain/journey.mjs';
export {endClaim,observe};
export {lostChoices} from '../domain/consequences.mjs';

const list=x=>Array.isArray(x)?x:[];
const nameOf=x=>typeof x==='string'&&x.trim();
const caption=x=>[x?.title,x?.summary,x?.region,x?.publicOmen,x?.missedOutcome,...list(x?.factions)].join(' ');
const key=x=>String(x?.title||'').trim().slice(0,32);
const records=s=>s?.macroWorld?.events||[];
export function reference(state,visible){
  const ids=[];
  for(let i=state.facts.length-1;i>=0&&ids.length<10;i--){
    const f=state.facts[i];
    if(f.storyConfirmed!==true||f.isSecret||f.retracted||f.isFalse||f.pendingHistory||f.requiresAbilities?.length)continue;
    const line=visible(f.content,100);
    if(line&&line===f.content)ids.push([f.id,line]);
  }
  return ['重要后果只在宏观事件 resolved 提议。不要把可能性写进既成事实、行动、摘要、传闻或提示。没有前置证据就保留现状。',
    '登记危险可在 events 项内附 risk，填写 subject、danger、causeFactId、riskFactId。可行动时照已有记录填 action、window、travel。分别为当事人、危险、起因和遇险事实编号、具体行动、剩余时间、所需时间。不要编造时限。',
    '仅在后续轮次对原事件 id 提议结果，consequence 用 choice（能介入）、absent（确实不能介入）或 age（寿终）。absent 另给不能介入、无法自救和外援无法抵达的三个事实编号 unableFactId、selfFactId、aidFactId。勿自行判断玩家已看到或拒绝。',
    ids.length?'可引用的公开记录 '+JSON.stringify(ids):''].filter(Boolean).join('\n');
}

// The two maps stay inside this request. They never come from JSON.
// Preserve ordinary facts even if another item needs to wait.
export function screen(obj,ctx,state,floor,parse){
  const risks=new Map(),judgments=new Map(),seen=new Set();
  let held=0;
  const hold=()=>{held++;return false};
  if(Array.isArray(obj.events))obj.events=obj.events.filter(e=>{
    if(!e||endClaim(caption(e)))return hold();
    const title=key(e);
    if(!title||seen.has(title))return hold();
    seen.add(title);
    if(e.risk){
      const info=registerRisk(e.risk,ctx,state,floor,parse);
      if(info&&caption(e).includes(info.danger))risks.set(title,info);
      else held++;
      delete e.risk;
    }
    const old=records(state).find(x=>x.id===e.id||x.title===title);
    if(old?.risk&&(old.title!==title||!caption(e).includes(old.risk.danger)))return hold();
    return true;
  });
  const targets=new Set();
  if(Array.isArray(obj.resolved))obj.resolved=obj.resolved.filter(r=>{
    if(!r||typeof r.outcome!=='string')return hold();
    const hit=records(state).find(e=>e.id===r.id||e.title===r.title);
    if(!endClaim(r.outcome)&&!hit?.risk&&!r.consequence)return true;
    if(!r.conditionsMet||!nameOf(r.timeBasis)||!nameOf(r.intervention)||!nameOf(r.evidence))return hold();
    if(!hit||!r.id||hit.id!==r.id||r.title&&hit.title!==r.title||!hit.risk||
        targets.has(hit.risk.target)||judgments.has(hit.id))return hold();
    const q=hit.risk;
    const trusted=registerRisk(q,ctx,state,q.created,parse);
    if(!trusted||trusted.target!==q.target||trusted.wait!==q.wait||trusted.cost!==q.cost)return hold();
    const result=decide(hit,r,ctx,state,floor);
    if(!result)return hold();
    targets.add(hit.risk.target);
    judgments.set(hit.id,result);
    // Never relay arbitrary extra consequences bundled with a valid verdict.
    const {subject,danger}=hit.risk;
    r.outcome=result.route==='age'?subject+'自然离世。':
      subject+'在'+danger+'中'+(result.actor?'遇难。':'被毁。');
    r.isPublic=false;
    return true;
  });
  if(held||judgments.size)obj.ripples=[];
  else if(Array.isArray(obj.ripples))obj.ripples=obj.ripples.filter(x=>!endClaim(JSON.stringify(x)));
  if(held){
    const l=state.living;
    l.review.push({floor,purpose:'world-macro',reason:'重大后果待核实',detail:held+' 项，保留现状'});
    l.review=l.review.slice(-12);
  }
  return {risks,judgments,held};
}

export function interrupt(state,floor,publish){
  const changes=records(state).filter(e=>e.risk&&e.risk.created<=floor&&e.risk.fault==null)
    .map(e=>[e,'risk',{...e.risk,fault:floor}]);
  if(changes.length)publish(changes);
}

function valid(s,hit,removed,clock){
  if(!s?.timer||[s.floor,s.created,s.seen,s.refused].some(hit)||!Array.isArray(s.bases)||
      s.bases.some(x=>hit(x.floor)||removed.has(x.id)))return false;
  if(s.opportunity){
    const before=elapsedSince(clock,s.world,s.opportunity.from,s.seen,hit);
    if(before==null||before>=s.opportunity.latest)return false;
  }
  const {from,ms,strict}=s.timer;
  const time=elapsedSince(clock,s.world,from,s.floor,hit);
  return time!=null&&(strict?time>ms:time>=ms);
}
export function retract(state,hit,removed){
  const mw=state.macroWorld,log=state.clock?.timeline;
  let touched=false;
  for(const a of state.actors||[]){
    const seal=a.offstageEnd;
    if(!seal||valid(seal,hit,removed,log))continue;
    if(a.alive===false){
      if(seal.prior==null)delete a.alive;
      else a.alive=seal.prior;
    }
    delete a.offstageEnd;touched=true;
  }
  if(!mw)return touched;
  for(const m of [mw,...list(mw.history)]){
    if(Array.isArray(m.chronicle))m.chronicle=m.chronicle.filter(c=>{
      if(!c.ruling||valid(c.ruling,hit,removed,log))return true;
      touched=true;return false;
    });
    for(const e of list(m.events)){
      const r=e.risk;
      if(!r)continue;
      if(hit(r.created)||hit(r.start)||removed.has(r.causeFactId)||removed.has(r.riskFactId)){
        delete e.risk;continue;
      }
      if(hit(r.refused)||hit(r.seen))delete r.decisionKey;
      if(hit(r.seen)){delete r.seen;delete r.refused}
      for(const key of ['refused','acted','fault'])if(hit(r[key]))delete r[key];
    }
  }
  return touched;
}
