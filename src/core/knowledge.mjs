// One immutable read of the current records. No cache survives edits, rollback or a chat switch.
// A grant about a fact is not necessarily permission to read that fact's original text.
import { SOURCE_TYPES } from './facts.mjs';

const text = s => typeof s === 'string' ? s.trim() : '';
const direct = g => g.sourceType === 'ACTOR' || g.sourceType === 'WITNESS';
const floorOf = g => Number.isFinite(g.knownAtFloor) ? g.knownAtFloor : -1;
const dayOf = g => Number.isFinite(g.knownAtDay) ? g.knownAtDay : -1;
const later = (a,b) => floorOf(a) - floorOf(b) || dayOf(a) - dayOf(b);

// Keep independently sourced evidence so undoing a later sighting restores the earlier report.
export function grantKey(g) {
  return JSON.stringify([g.actorId, g.factId, g.sourceType, g.sourceNpcId ?? null,
    text(g.distortedContent), g.basisFactIds || [], g.knownAtFloor ?? null, g.sourceGrantFloor ?? null, g.noticedCue ?? null,
    !!g.requiresReport, !!g.historical, !!g.faithful, g.deliveryId ?? null]);
}

// A live reply can put a visible action and an explicitly concealed one in
// the same record. Narrow the observer's copy only. Never infer an observer
// from the wording, split a quote, or revise an imported historical grant.
const bare = s => text(s).replace(/[。！？.!?]+$/u,'');
const containsSyntax = /[\r\n<>{}|\[\]「」『』“”"'（）()]/u;
const hiddenCue = /隐形(?!眼镜)|隐身|无法看见|看不见|不可见|(?<!黑|昏)暗中|暗藏|偷偷藏|悄悄藏|瞒着|无人察觉/;
function mixedAction(content){
  const raw=bare(content);
  if(!hiddenCue.test(raw) || !/[，,；;。]/u.test(raw))return null;
  // A complicated, qualified or quoted action cannot be certified as a
  // sighting. Do not turn the other half (e.g. an inner thought) into one.
  const uncertain={seen:'',hidden:raw};
  if(raw.length>360 || containsSyntax.test(raw) ||
     /并未|不是|没有|并非|未能|假如|如果|可能|猜测|看穿|看破|识破|透视画面|当众揭示|显形|解除/.test(raw))return uncertain;
  const parts=raw.split(/[，,；;。]/u).map(s=>s.trim());
  if(parts.length!==2 || parts.some(s=>s.length<3) ||
     hiddenCue.test(parts[0])===hiddenCue.test(parts[1]))return uncertain;
  const [seen,hidden]=hiddenCue.test(parts[0])?parts.reverse():parts;
  if(/心里|内心|以为|想要|计划|其实|秘密|真实身份|打算|准备|所以|因为|虽然|但是/.test(seen))return uncertain;
  return {seen,hidden};
}

// Corroborate a recorded term with a second detail outside it and the actor
// name. A shared subject, an isolated noun or the same purchase is too weak.
// Two adjacent halves of a compound in the same order do not establish
// another matching detail. Keep an independent action, location or qualifier.
export function independentDetail(a,b,pair,terms) {
  if(!a.includes(pair)||!b.includes(pair))return false;
  if(/藏|密|暗|偷|隐|拿|带|取|放|存|交|身|藏|骗|杀|转|给|送|埋|爱|借|盗|锁|口令|代号/u.test(pair))return true;
  for(const k of terms){
    if(!k)continue;
    for(const word of [pair+k,k+pair]){
      if(a.includes(word)&&b.includes(word)&&!a.replaceAll(word,' ').includes(pair)&&
         !b.replaceAll(word,' ').includes(pair))return false;
    }
  }
  return true;
}
function matchesDetails(part,{raw,action,terms,ends},names,known){
  if(part.includes(raw) || part===action)return true;
  if(known)return false;
  if(ends)return ends.every(k=>part.includes(k));
  if(!terms.length || !terms.some(k=>part.includes(k)))return false;
  let a=part,b=raw;
  for(const name of names)if(a.includes(name) || b.includes(name)){
    a=a.replaceAll(name,' ');b=b.replaceAll(name,' ');
  }
  let hits=0;
  for(const term of terms){
    if(!a.includes(term) || !b.includes(term))continue;
    if(++hits===2)return true;
    a=a.replaceAll(term,' ');b=b.replaceAll(term,' ');
  }
  if(!hits)return false;
  for(const word of b.match(/[\p{L}\p{N}]{2,}/gu)||[]){
    for(let i=0;i<word.length-1;i++){
      const pair=word.slice(i,i+2);
      if(!/^(?:一个|一把|一枚|一件|一份|拿着|看到|看见|知道|已经|自己|他们|正在|打算|准备|其实)$/.test(pair) &&
         a.includes(pair)&&independentDetail(part,raw,pair,terms))return true;
    }
  }
  return false;
}

// Restrict only fresh events. Existing saves and independently sourced
// later grants retain their evidence. A declared ability is checked by forGrant.
export function witnessScope(fact,meta={}){
  if(meta.history)return null;
  const parts=mixedAction(fact.content);
  if(!parts)return null;
  fact.isSecret=true;
  return fact.requiresAbilities?.length ? null : parts;
}

export function appendGrant(state, grant, observation) {
  if(observation && grant.sourceType==='WITNESS' && !grant.historical){
    if(!observation.seen)return false;
    const note=bare(grant.distortedContent);
    if(note && note!==observation.seen)return false;
    grant={...grant,distortedContent:observation.seen,requiresReport:true};
  }
  const key = grantKey(grant);
  if (state.grants.some(g => g.actorId === grant.actorId && g.factId === grant.factId && grantKey(g) === key)) return false;
  state.grants.push(grant);
  return true;
}

function preferred(a, b) {
  if (!b) return true;
  const rank = v => direct(v.grant) && v.original ? 2 : v.kind === 'INFERRED' ? 0 : 1;
  return (rank(a) - rank(b) || later(a.grant,b.grant) || Number(b.original) - Number(a.original)) > 0;
}

export function knowledgeView(state, throughFloor) {
  // A future grant can mask text, but cannot establish knowledge or
  // support another relay yet. Preserve undated legacy rows as before.
  const later=n=>Number.isSafeInteger(throughFloor)&&throughFloor>=0&&Number.isFinite(n)&&n>throughFloor;
  const facts = new Map((state?.facts || []).map(f => [f.id, f]));
  const abilities = new Map((state?.actors || []).map(a => [a.id, new Set(a.abilities || [])]));
  const records = new Map();
  const restricted = new Set();
  const versions = new Map();
  for (const f of facts.values()) if (f.isSecret || f.requiresAbilities?.length || later(f.floor)) restricted.add(f.id);
  for (const g of state?.grants || []) {
    if (!g || !abilities.has(g.actorId) || !facts.has(g.factId)) continue;
    if (!direct(g) || g.requiresReport) restricted.add(g.factId);
    const words=text(g.distortedContent).replace(/[。！？]+$/, '');
    if (words.length >= 3) {
      if (!versions.has(g.factId)) versions.set(g.factId,new Set());
      versions.get(g.factId).add(words);
    }
    if(later(g.knownAtFloor)){restricted.add(g.factId);continue}
    if (!records.has(g.actorId)) records.set(g.actorId, new Map());
    const byFact = records.get(g.actorId);
    if (!byFact.has(g.factId)) byFact.set(g.factId, []);
    byFact.get(g.factId).push(g);
  }

  // A dependency can be a source of a report or a personal basis for an inference.
  // Resolve iteratively so old saves with long or cyclic chains do not exhaust the stack.
  const cache = new Map();
  function evidence(actorId, factId, asOf, sourceFloor) {
    const list = records.get(actorId)?.get(factId) || [];
    if (!asOf) return list;
    return list.filter(g => {
      if (Number.isFinite(sourceFloor) && floorOf(g) !== sourceFloor) return false;
      // A later discovery cannot change what somebody previously passed on.
      if (floorOf(asOf) >= 0 && floorOf(g) >= 0) return floorOf(g) <= floorOf(asOf);
      return dayOf(asOf) < 0 || dayOf(g) < 0 || dayOf(g) <= dayOf(asOf);
    });
  }

  function dependencies(g) {
    if (g.sourceType === 'INFERRED') {
      return Array.isArray(g.basisFactIds) ? g.basisFactIds.map(id => evidence(g.actorId,id,g)) : [];
    }
    if (g.sourceNpcId && (g.sourceType === 'HEARSAY' || Number.isFinite(g.sourceGrantFloor))) {
      return [evidence(g.sourceNpcId, g.factId, g, g.sourceGrantFloor)];
    }
    return [];
  }

  function pick(list) {
    let best = null;
    for (const g of list) {
      const item = cache.get(g);
      if (item && preferred(item, best)) best = item;
    }
    return best;
  }

  function forGrant(root) {
    if (!root || cache.has(root)) return cache.get(root) || null;
    const pending = new Set(), stack = [{g:root}];
    while (stack.length) {
      const step = stack.pop(), g = step.g;
      if (cache.has(g)) continue;
      const f = facts.get(g.factId), skills = abilities.get(g.actorId);
      if (!f || later(f.floor) || later(g.knownAtFloor) || !skills || typeof g.sourceType !== 'string' || !Object.hasOwn(SOURCE_TYPES, g.sourceType)
        || (f.requiresAbilities || []).some(a => !skills.has(a))) {
        cache.set(g,null);
        continue;
      }
      if (step.inputs) {
        pending.delete(g);
        cache.set(g, resolve(g, f, step.inputs.map(pick)));
      } else if (!pending.has(g)) {
        pending.add(g);
        const inputs = dependencies(g);
        stack.push({g,inputs});
        for (const list of inputs) {
          for (const dep of list) if (!pending.has(dep) && !cache.has(dep)) stack.push({g:dep});
        }
      }
    }
    return cache.get(root) || null;
  }

  function get(actorId, factId) {
    const candidates = evidence(actorId, factId);
    for (const g of candidates) forGrant(g);
    return pick(candidates);
  }

  function resolve(g, fact, inputs) {
    const d = text(g.distortedContent), original = text(fact.content);
    if (!original || (g.requiresReport && !d)) return null;
    if (g.sourceType === 'HEARSAY' && g.distortedContent != null && !d) return null;
    const kind = g.sourceType;
    // New relays are bound to the speaker's evidence. An old, independent report
    // with its own wording remains usable, even without a recorded speaker.
    const speaker = inputs[0];
    if (Number.isFinite(g.sourceGrantFloor) && !speaker) return null;
    if (kind==='HEARSAY' && fact.isSecret && Number.isFinite(g.sourceGrantFloor) && speaker?.original &&
        !d && g.faithful!==true) return null;
    const personal = content => ({grant:g, kind, content, original:false});
    const full = {grant:g, kind:g.historical && kind==='HEARSAY' && !d ? 'HISTORY' : kind,
      content:original, original:true};
    const literal = original.replace(/[。！？]+$/, '');
    if (kind === 'RUMOR_FALSE') return d && !d.includes(literal) ? personal(d) : null;
    if (g.requiresReport && d.includes(literal)) return null;
    if (d && d.includes(literal) && (kind === 'INFERRED' || (speaker && !speaker.original))) return null;
    if (kind === 'INFERRED') {
      if (!inputs.length || inputs.some(v => !v)) return null;
      if (d && d !== original) return personal(d);
      // Older cards can model a conjecture itself as a public fact.
      return !fact.isSecret && inputs.every(v => v.original) ? personal(original) : null;
    }
    if (d && d !== original) return personal(d);
    if (g.distortedContent != null && typeof g.distortedContent !== 'string') return null;
    if (kind === 'HEARSAY' && g.sourceNpcId) {
      if (!speaker) return null;
      if (!speaker.original) return {...personal(speaker.content), kind:speaker.kind};
    }
    // In ep_delta, ordinary HEARSAY without a speaker or a variant is a faithful report.
    return full;
  }

  function forActor(id) {
    const result = new Map();
    for (const fid of records.get(id)?.keys() || []) {
      const view = get(id,fid);
      if (view) result.set(fid, view);
    }
    return result;
  }

  function shared(ids, factId) {
    if (!ids.length) return null;
    const first = get(ids[0], factId);
    if (!first) return null;
    let mixed = false;
    for (let i = 1; i < ids.length; i++) {
      const v = get(ids[i], factId);
      if (!v || v.content !== first.content || v.original !== first.original) return null;
      if (v.kind !== first.kind || v.grant.sourceNpcId !== first.grant.sourceNpcId) mixed = true;
    }
    return mixed ? {...first, mixed:true} : first;
  }

  // Compile once for this read, never cache permissions across turns. A
  // partial version is eligible only if every viewer can read these words.
  const actors=new Map((state?.actors||[]).map(a=>[a.id,a.name]));
  const labels=new Set((state?.actors||[]).flatMap(a=>[a.name,...(a.aliases||[])])
    .filter(n=>typeof n==='string'&&n.length>=2));
  function commonObservation(ids,factId,part){
    return !!part && ids.length>0 && ids.every(id=>{
      const v=get(id,factId);
      return v?.original || (v?.kind==='WITNESS' && v.grant.requiresReport && bare(v.content)===part);
    });
  }
  const readings=new Map();
  function reading(ids,scope){
    const key=JSON.stringify(ids);
    if(!scope && readings.has(key))return readings.get(key);
    const seen=new Set(),hidden=[];
    for(const f of scope || facts.values()){
      if(!f.content || f.retracted || f.pendingHistory)continue;
      const known=shared(ids,f.id), names=(f.entities||[]).map(i=>actors.get(i)).filter(Boolean);
      const include=words=>{
        if(words.length>=3)seen.add(words);
        for(const n of ['我',...names])if(words.startsWith(n)&&words.length>=n.length+5)seen.add(words.slice(n.length));
      };
      if(known){
        const version=bare(known.content);
        include(version);
        // One complete, attributable report is not confirmation of its truth.
        // shared() already requires every viewer to know this exact version.
        if(!known.original && !known.mixed && ['RUMOR_FALSE','HEARSAY'].includes(known.kind) && version.length>=3){
          for(const id of ids){
            const name=actors.get(id);
            if(!name || !f.entities?.includes(id))continue;
            for(const verb of ['听说','听人说'])seen.add(name+verb+version);
          }
        }
      }
      else if(!ids.length && !restricted.has(f.id) && !f.isFalse)include(bare(f.content));
      if(!restricted.has(f.id) || known?.original)continue;
      const mixed=mixedAction(f.content);
      if(mixed && commonObservation(ids,f.id,mixed.seen))include(mixed.seen);
      const raw=mixed?.hidden||bare(f.content);
      if(raw.length<3)continue;
      const prefix=['我',...names].find(n=>raw.startsWith(n) && raw.length>=n.length+5);
      const action=prefix?raw.slice(prefix.length):raw;
      const terms=[...new Set((f.keywords||[]).filter(k=>typeof k==='string' && k.length>=2 &&
        !labels.has(k) && action.includes(k)))].sort((a,b)=>b.length-a.length);
      // Some old records have only a name. For an explicitly concealed
      // action, require both distinct ends; a single shared noun cannot match.
      const edges=!terms.length && hiddenCue.test(action) && /^[\p{L}\p{N}]{6,}$/u.test(action)
        ? [action.slice(0,2),action.slice(-2)] : null;
      const ends=edges && edges[0]!==edges[1] && edges.every(k=>!labels.has(k)) ? edges : null;
      hidden.push({id:f.id,raw,action,terms,ends});
    }
    const result={seen,hidden};
    if(!scope)readings.set(key,result);
    return result;
  }
  // Exact evidence outranks a coincidental combination of two topic words.
  const recorded=(input,ids)=>reading(ids).seen.has(bare(input));

  // Only cut at complete boundaries. A comma alone is never permission to
  // disclose either side. Keep the speaker's words, never manufacture prose.
  function project(input,ids,scope=null,{mixedOnly=false}={}){
    const raw=bare(input.trim().replace(/[”’」』"]+$/u,''));
    if(raw.length<3 || raw.length>640 || /[\r\n<>{}|\[\]。！？!?]/u.test(raw))return null;
    const parts=raw.split(/[，,；;]/u).map(s=>s.trim());
    if(mixedOnly && parts.length===1)return null;
    const {seen,hidden}=reading(ids,scope);
    if(!hidden.length)return null;
    const qualified=containsSyntax.test(input) || /如果|假如|除非|一旦|假使|要是|倘若|只要|万一|并非|并未|也许|猜测|可能|[？?]/.test(input);
    const blocked=new Set(), kept=[];
    for(const part of parts){
      // Exact shared evidence for the entire sentence also defeats weak
      // topic collisions in a clause. Literal restricted matches still win.
      const known=seen.has(raw) || seen.has(part) || (part.startsWith('我') && seen.has(part.slice(1)));
      const hit=hidden.find(h=>matchesDetails(part,h,labels,known));
      if(hit)blocked.add(hit.id);
      else if(!qualified && known)kept.push(part);
    }
    if(!blocked.size || mixedOnly && !kept.length)return null;
    // No synthesis from a denied record that happens to contain a shorter
    // public fragment. Only keep independent, complete, positive clauses.
    if(kept.length && hidden.some(h=>raw.includes(h.raw) && /[，,；;]/.test(h.raw)))return null;
    const end=input.match(/[。！？.!?]+(?=\s*$)/u)?.[0]||'';
    const visible=kept.length ? kept.join('，')+end : '〔未获知〕';
    return {text:input.replace(input.trim(),()=>visible),blockedBy:[...blocked],retained:!!kept.length};
  }

  // A separately recorded event can confirm the exact words of a report.
  // Never use a substring, a topic match or the restricted original itself.
  function publicWords(ids,part,scope){
    if(!ids.length)return false;
    for(const f of scope || facts.values()){
      if(f.origin!=='ep_delta' || f.isSecret || f.isFalse || f.retracted || f.pendingHistory ||
         f.requiresAbilities?.length || bare(f.content)!==part)continue;
      if(ids.every(id=>{
        const v=get(id,f.id);
        return v?.original && direct(v.grant);
      }))return true;
    }
    return false;
  }

  // Scan prose before clipping. Leave delimiters, tags, table cells and
  // serialized objects to their own readers. Never edit the source ledger.
  // Require a unique attribution across both visible and hidden records.
  // Two adjacent pieces of the same compound do not constitute two clues.
  function delegatedRedactor(ids) {
    const denied=new Set(), byTerm=new Map(), wordsByFact=new Map(), authorized=new Set();
    for(const f of facts.values()){
      if(f.retracted||f.pendingHistory)continue;
      const raw=bare(f.content), words=versions.get(f.id);
      const audience=shared(ids,f.id);
      if(audience)authorized.add(bare(audience.content));
      const forbidden=restricted.has(f.id)&&!audience?.original;
      if(forbidden&&raw.length>=4)denied.add(raw);
      for(const part of words||[]){
        if(part.length<4||bare(audience?.content)===part)continue;
        if(raw.includes(part)&&(audience?.original||commonObservation(ids,f.id,part)))continue;
        denied.add(part);
      }
      if(!raw||later(f.floor))continue;
      const terms=Array.from(new Set((f.keywords||[]).filter(k=>typeof k==='string'&&k.length>=2&&k.length<=36&&
        !labels.has(k)&&raw.includes(k)&&!/^(自己|一个|东西|看到|看见|知道|消息|有人|今天|现在|已经|人物|地点|他们|我们|其实)$/u.test(k))));
      if(terms.length<2)continue;
      wordsByFact.set(f.id,{raw,forbidden,terms});
      for(const k of terms){
        if(!byTerm.has(k))byTerm.set(k,[]);
        byTerm.get(k).push(f.id);
      }
    }
    for(const t of authorized)denied.delete(t);
    const matches=[...denied].sort((a,b)=>b.length-a.length);
    function uniqueHit(part){
      if(part.length<4||part.length>192||authorized.has(bare(part))||recorded(part,ids)||
         /〔未获知〕|示例|格式要求|如果|假设|并非|没有|未曾|不是|是否|也许|可能|[?？{}]/u.test(part))return false;
      const byId=new Map();
      for(const [term,keys] of byTerm){
        if(!part.includes(term))continue;
        for(const id of keys){
          if(!byId.has(id))byId.set(id,[]);
          byId.get(id).push(term);
        }
      }
      let hit;
      for(const [id,terms] of byId){
        if(terms.length<2)continue;
        const row=wordsByFact.get(id);
        const pair=terms.some((x,i)=>terms.slice(i+1).some(y=>
          !x.includes(y)&&!y.includes(x)&&part.replaceAll(x,' ').includes(y)&&row.raw.replaceAll(x,' ').includes(y)&&
          independentDetail(part,row.raw,x,[y])&&independentDetail(part,row.raw,y,[x])));
        if(!pair)continue;
        if(hit||!row.forbidden)return false;
        hit=row;
      }
      return !!hit;
    }
    return value=>{
      for(const phrase of matches)if(value.includes(phrase))value=value.replaceAll(phrase,'〔未获知〕');
      return value.replace(/[^，,。！？!?；;：:\n\r|、]+/gu,(clause,at,src)=>{
        if(/[？?]/u.test(src[at+clause.length]||'')||!uniqueHit(clause.trim()))return clause;
        return clause.replace(clause.trim(),()=>'〔未获知〕');
      });
    };
  }
  function redact(input, ids, scope=null) {
    let result = String(input ?? '');
    if (!result) return result;
    result=result.replace(/<[^<>\r\n]*>|[^。！？!?<>\r\n]+(?:[。！？!?][”’」』"]*)?/gu,line=>{
      if(/[{}<>|]/.test(line))return line;
      const match=project(line,ids,scope);
      return match && (match.retained || !match.blockedBy.some(id=>line.includes(bare(facts.get(id)?.content))))
        ? match.text : line;
    });
    // Match the entire recorded wording, never an isolated name or a topic.
    // Longer text must go first when a limited report is a prefix of a secret.
    const hidden = new Set();
    for (const f of scope || facts.values()) {
      if (!restricted.has(f.id)) continue;
      const raw = text(f.content).replace(/[。！？]+$/, '');
      const matches = raw.length >= 2 && result.includes(raw);
      const parts = versions.get(f.id);
      if (!matches && !parts) continue;
      const audience = shared(ids,f.id);
      if (matches && !audience?.original &&
        !(audience?.kind === 'INFERRED' && !f.isSecret && audience.content === text(f.content))) hidden.add(raw);
      for (const part of parts || []) {
        if (!result.includes(part) || audience?.content.replace(/[。！？]+$/, '') === part) continue;
        if (raw.includes(part) && (audience?.original || commonObservation(ids,f.id,part)))continue;
        if (!publicWords(ids,part,scope)) hidden.add(part);
      }
    }
    for (const phrase of [...hidden].sort((a,b)=>b.length-a.length))
      result = result.replaceAll(phrase,'〔未获知〕');
    return result;
  }

  // Goal progress discloses the outcome itself. Only the original version can
  // settle it. Public facts need no individual grant unless a limited version exists.
  function canConfirmOriginal(actorId, factId) {
    if (!facts.has(factId)) return false;
    if (!restricted.has(factId) && !records.get(actorId)?.has(factId)) return true;
    return !!actorId && get(actorId, factId)?.original === true;
  }
  const view = { get, forActor, forGrant, shared, recorded, project, redact, delegatedRedactor, canConfirmOriginal };
  view.profileFor = (actor, world) => effectiveDynamicProfile(actor, state, { floor: throughFloor, world, knowledge: view });
  return view;
}

// Only the sender's version may travel. Take a snapshot of indirect reports so later
// correction of the sender cannot retroactively change what the recipient heard.
export function relay(view, mode, content) {
  if (!view) return null;
  const falseRumor = mode === 'RUMOR_FALSE' || view.kind === 'RUMOR_FALSE';
  // Only an explicit false statement can replace what an indirect speaker knew.
  // Missing words never confer access to the underlying event.
  const value = view.original || mode === 'RUMOR_FALSE' ? text(content) : view.content;
  if (falseRumor && !value) return null;
  const requiresReport = !view.original || falseRumor ||
    (value && value.replace(/[。！？]+$/, '') !== view.content.replace(/[。！？]+$/, ''));
  return {
    sourceType: falseRumor ? 'RUMOR_FALSE' : 'HEARSAY',
    distortedContent: value || null,
    ...(requiresReport ? {requiresReport:true} : {faithful:true}),
    ...(floorOf(view.grant) >= 0 ? {sourceGrantFloor: floorOf(view.grant)} : {}),
  };
}

export function narrativeText(view) {
  if (view.mixed) return '共同掌握的内容（每人来源可能不同）：' + view.content;
  if (view.kind === 'HISTORY') return '既有认知（来源未记载）：' + view.content;
  if (view.kind === 'INFERRED') return '个人推测：' + view.content;
  if (view.kind === 'HEARSAY' || view.kind === 'RUMOR_FALSE') return '本人所闻：' + view.content;
  return view.content;
}

const GROWTH_TIER_LABEL = {
  belief: '长期信念',
  habit: '习惯',
  interest: '兴趣',
  wish: '愿望',
  reaction: '当下反应',
  unknown: '状态',
};
const GROWTH_WISH_STATUS_LABEL = {
  active: '未实现',
  fading: '已淡化',
  released: '已放下',
  integrated: '已融入新事',
};
const EXPIRED_GROWTH_FACT_RE = /已过期|已失效|已作废|已取消|已截止|早已结束|不再有效|已撤销|作废/u;

function isFactExpiredReadOnly(fact, state, world) {
  if (!fact) return true;
  if (EXPIRED_GROWTH_FACT_RE.test(String(fact.content || ''))) return true;
  const change = fact.dailyChange;
  if (change) {
    const day = state?.clock?.day;
    if (change.expiresOnDay != null && Number.isSafeInteger(day) && day >= change.expiresOnDay) return true;
    if (change.expiresAtHours != null) {
      const targetWorld = fact.world || world;
      const hours = state?.living?.worlds?.find(w => w?.name === targetWorld)?.hours;
      if (Number.isFinite(hours) && hours >= change.expiresAtHours) return true;
    }
  }
  return false;
}

function buildLiveFactContext(state, floor, world) {
  const byId = new Map();
  const superseded = new Set();
  const facts = Array.isArray(state?.facts) ? state.facts : [];
  for (const f of facts) {
    if (!f?.id) continue;
    byId.set(f.id, f);
  }
  for (const f of facts) {
    if (!f || f.retracted || f.isFalse || f.pendingHistory) continue;
    if (world && f.world && f.world !== world) continue;
    if (Number.isSafeInteger(floor) && Number.isSafeInteger(f.floor) && f.floor > floor) continue;
    if (f.supersedesFactId) superseded.add(f.supersedesFactId);
  }
  return { byId, superseded };
}

function isCauseGroupsLive(groups, actorId, state, floor, world, knowledge, liveCtx) {
  if (!Array.isArray(groups) || !groups.length) return false;
  return groups.some(grp =>
    Array.isArray(grp) && grp.length > 0 && grp.every(id => {
      const f = liveCtx.byId.get(id);
      if (!f || f.retracted || f.isFalse || f.pendingHistory) return false;
      if (liveCtx.superseded.has(id)) return false;
      if (world && f.world && f.world !== world) return false;
      if (Number.isSafeInteger(floor) && Number.isSafeInteger(f.floor) && f.floor > floor) return false;
      if (isFactExpiredReadOnly(f, state, world)) return false;
      if (knowledge) {
        const v = knowledge.get(actorId, id);
        if (!v?.original || !['ACTOR', 'WITNESS'].includes(v.kind)) return false;
      }
      return true;
    })
  );
}

function isGrowthEntryExpired(entry, state) {
  if (!entry || entry.tier !== 'reaction') return false;
  if (entry.expiresOnDay != null && Number.isSafeInteger(state?.clock?.day)) {
    return state.clock.day >= entry.expiresOnDay;
  }
  return false;
}

function resolveLiveGrowthEntry(entry, actorId, state, floor, world, knowledge, liveCtx) {
  if (!entry || entry.active === false) return null;
  const checkOne = snap => {
    if (!snap || !snap.text) return false;
    if (world && snap.world && snap.world !== world) return false;
    if (Number.isSafeInteger(floor) && Number.isSafeInteger(snap.floor) && snap.floor > floor) return false;
    if (isGrowthEntryExpired(snap, state)) return false;
    if (Array.isArray(snap.causeGroups) && snap.causeGroups.length) {
      return isCauseGroupsLive(snap.causeGroups, actorId, state, floor, world, knowledge, liveCtx);
    }
    return true;
  };
  if (checkOne(entry)) return entry;
  // Read-only fallback to newest still-live snapshot in entry.history.
  const hist = Array.isArray(entry.history) ? entry.history : [];
  for (let i = hist.length - 1; i >= 0; i--) {
    if (checkOne(hist[i])) return hist[i];
  }
  return null;
}

/**
 * Pure read-only live view of `actor.dynamicProfile`.
 * Filters expired reactions, cross-world entries, and temporarily invalidated
 * (`isFalse`, `pendingHistory`, `retracted`, superseded) basis facts WITHOUT mutating state.
 */
export function effectiveDynamicProfile(actor, state, { floor = null, world = null, knowledge = null } = {}) {
  if (!actor || typeof actor !== 'object') return '';
  const g = actor.growth;
  if (!g || typeof g !== 'object') {
    return typeof actor.dynamicProfile === 'string' ? actor.dynamicProfile.trim() : '';
  }
  if (g.disabled) return '';
  const rows = [];
  if (typeof g.legacyBase === 'string' && g.legacyBase.trim()) {
    if (!Number.isSafeInteger(floor) || !Number.isSafeInteger(g.legacyFloor) || g.legacyFloor <= floor) {
      rows.push(g.legacyBase.trim());
    }
  }
  const liveCtx = buildLiveFactContext(state, floor, world);
  const liveEntries = [];
  for (const e of Array.isArray(g.entries) ? g.entries : []) {
    const resolved = resolveLiveGrowthEntry(e, actor.id, state, floor, world, knowledge, liveCtx);
    if (resolved) liveEntries.push(resolved);
  }
  for (const e of liveEntries.slice(-6)) {
    const label = GROWTH_TIER_LABEL[e.tier] || '状态';
    const wishTag = e.tier === 'wish' && e.status && GROWTH_WISH_STATUS_LABEL[e.status]
      ? `·${GROWTH_WISH_STATUS_LABEL[e.status]}`
      : '';
    rows.push(`【${label}${wishTag}】${e.text}`);
  }
  if (!rows.length) return '';
  const out = rows.join('；');
  return out.length > 360 ? out.slice(0, 359) + '…' : out;
}

/**
 * Pure read-only live view of `actor.goal`.
 * Hides goals whose bound `causeGroups` are temporarily invalidated or expired,
 * falling back read-only to the newest earlier still-live goal in `goalHistory`.
 */
export function effectiveActorGoal(actor, state, { floor = null, world = null, knowledge = null } = {}) {
  if (!actor || typeof actor !== 'object') return '';
  const current = typeof actor.goal === 'string' ? actor.goal.trim() : '';
  const hist = Array.isArray(actor.goalHistory) ? actor.goalHistory : [];
  if (!hist.length) {
    if (Number.isSafeInteger(floor) && Number.isSafeInteger(actor.goalUpdatedFloor) && actor.goalUpdatedFloor > floor) {
      return '';
    }
    return current;
  }
  const liveCtx = buildLiveFactContext(state, floor, world);
  // Check the latest history record matching the current goal floor.
  const latest = hist.at(-1);
  const currentBound = latest && (latest.floor === actor.goalUpdatedFloor || latest.goal === current) &&
    Array.isArray(latest.causeGroups) && latest.causeGroups.length;
  if (current && (!Number.isSafeInteger(floor) || !Number.isSafeInteger(actor.goalUpdatedFloor) || actor.goalUpdatedFloor <= floor)) {
    if (!currentBound || isCauseGroupsLive(latest.causeGroups, actor.id, state, floor, world, knowledge, liveCtx)) {
      return current;
    }
  }
  // Current goal is temporarily invalid or future; walk backwards read-only.
  for (let i = hist.length - 1; i >= 0; i--) {
    const h = hist[i];
    if (!h) continue;
    if (Number.isSafeInteger(floor) && Number.isSafeInteger(h.floor) && h.floor > floor) continue;
    const candidate = typeof h.goal === 'string' ? h.goal.trim() : '';
    if (!candidate) continue;
    if (Array.isArray(h.causeGroups) && h.causeGroups.length) {
      if (isCauseGroupsLive(h.causeGroups, actor.id, state, floor, world, knowledge, liveCtx)) return candidate;
      continue;
    }
    return candidate;
  }
  return '';
}
