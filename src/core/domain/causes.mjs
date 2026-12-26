// A fact id is local to this branch. References are never grants.
// Each inner array is required together; a separate row is a sufficient alternative.
import {revisionScope} from './revision-scope.mjs';
import {stamp} from './edition.mjs';

const id=s=>typeof s==='string' && s.length>0 && s.length<=160 && s.trim()===s;
const group=g=>Array.isArray(g)&&g.length>0&&g.every(id);
const valid=groups=>Array.isArray(groups)&&groups.length>0&&groups.every(group);
const union=(a,b)=>[...new Set([...a,...b])];

export function supports(f){
  const single=f.origin==='sim'&&f.advanceBasis;
  if(f.origin==='sim'&&Object.hasOwn(f,'causeGroups')){
    if(!valid(f.causeGroups)||single&&!id(single))return [];
    return single?f.causeGroups.map(g=>union(g,[single])):f.causeGroups;
  }
  if(single)return id(single)?[[single]]:[];
  if(f.basisFactIds?.length)return group(f.basisFactIds)?[f.basisFactIds]:[];
  return [[]];
}

// New evidence is accepted only as a whole. Invalid members must never
// silently turn an AND into a weaker condition, or into an empty root.
export function validateGroups(row,required,canUse){
  let groups=row.basisGroups;
  if(groups!==undefined){
    if(!valid(groups)||groups.length>8||groups.some(g=>g.length>12))return null;
  }else groups=[[]];
  if(row.basisFactIds!==undefined){
    if(!group(row.basisFactIds)||row.basisFactIds.length>12)return null;
    required=union(required,row.basisFactIds);
  }
  const seen=new Set(),out=[];
  for(const g of groups){
    const all=union(g,required);
    if(!all.length)return [];
    if(!all.every(v=>id(v)&&canUse(v)))return null;
    const key=JSON.stringify(all.slice().sort());
    if(!seen.has(key)){seen.add(key);out.push(all)}
  }
  return out;
}

export function causeScope(facts,removed=[]){
  const rows=facts.map(f=>({id:f.id,supports:supports(f)}));
  return revisionScope(rows,removed);
}

// A physical removal can make an id available to a future record. Retire the
// whole broken alternative now. Temporary corrections never call this function.
export function prunePaths(facts,gone){
  if(!gone.size)return;
  for(const f of facts){
    if(f.origin!=='sim'||!valid(f.causeGroups))continue;
    const kept=f.causeGroups.filter(g=>!g.some(x=>gone.has(x)));
    if(kept.length!==f.causeGroups.length)f.causeGroups=kept;
  }
}

const turning=/违约|背约|失约|背叛|食言|断交|分手|决裂|拒绝|解除约定|撕毁|毁约|失信/u;
const material=/资助|捐赠|赠送|赠予|送给|借给|救助|救下|援助|结识|结盟|和解|失去|受损|学会|改变|发现|获悉|收到|交付|传授|承诺|答应|约定|托付|期限|欠下|归还|受聘|入学|拜师|开业|停业/u;
const uncertain=/如果|假设|可能|也许|打算|传闻|并未|尚未|没有|据说|听说|[?？]/u;
// A derived local index. It contains no prose, no future outcomes and no
// identity inferred from a donation. Rebuild on demand from the effective facts.
export function traceSeeds(facts){
  const lines=[],recent=new Map(),turns=new Map();
  let sample;
  for(const f of facts){
    if(!id(f.id)||f.pendingHistory||f.isFalse||f.retracted||!Number.isSafeInteger(f.floor))continue;
    const words=String(f.content||'').trim();
    if(!words||uncertain.test(words))continue;
    const row={first:f.id,last:f.id,count:1};
    const actors=(f.entities||[]).filter(id);
    if(turning.test(words)){
      for(const actor of actors)turns.set(actor,f.id);
      lines.push({...row,kind:'turn'});continue;
    }
    if(!material.test(words)){
      // A stable, small sample. No reroll on reopening or repeating a check.
      const n=parseInt(stamp(f.id+' '+f.floor).split('.')[1],36);
      if(n<0x4000000&&(!sample||n<sample.n||n===sample.n&&f.id<sample.row.first))sample={n,row};
      continue;
    }
    const k=JSON.stringify([f.world,f.placeId,f.isSecret,actors,actors.map(a=>turns.get(a)),stamp(words)]);
    const prev=recent.get(k);
    if(prev&&prev.words===words&&actors.length){
      prev.row.last=f.id;prev.row.count++;continue;
    }
    row.kind='change';
    lines.push(row);recent.set(k,{row,words});
  }
  if(sample)lines.push({...sample.row,kind:'possible'});
  return lines;
}
