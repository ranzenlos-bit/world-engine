// src/core/echo.mjs
// 遇人/入地「零调用」局部场景回响：发言前在本地拼装在场角色动向与当前地点可见线索。
// 纯本地规则模块：0 次 API 调用，严禁引用 provider，严禁泄露未获知的秘密事实正文。

import { knowledgeView, narrativeText, effectiveDynamicProfile, effectiveActorGoal } from './knowledge.mjs';
import { displayNameForViewers, maskSecretIdentitiesInText } from './delta.mjs';

export const SCENE_ECHO_ID = 'world-engine:scene-echo';
export const SCENE_ECHO_MARK = '【在场动态回响】';

export const ECHO_MODES = Object.freeze({
  compact: { maxChars: 2000, actors: 3, cues: 1, local: 1, arcs: 2, ripples: 2, macro: 2 },
  standard: { maxChars: 6000, actors: 6, cues: 2, local: 2, arcs: 3, ripples: 3, macro: 3 },
  detailed: { maxChars: 12000, actors: 8, cues: 2, local: 3, arcs: 4, ripples: 4, macro: 4 },
});

function cleanLine(s, limit = 70) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  return t.length > limit ? t.slice(0, limit) + '…' : t;
}

function matchRegion(regionStr, curRegion, placeName) {
  const r = String(regionStr || '').trim();
  if (!r) return false;
  if (curRegion && (r === curRegion || curRegion.includes(r) || r.includes(curRegion))) return true;
  if (placeName && (placeName.includes(r) || r.includes(placeName))) return true;
  return false;
}

/** 判定人物短期目标是否仍在有效期内：在场同伴超过 6 楼未刷新则衰减隐藏，离线角色放宽至 16 楼 */
export function isGoalFresh(actor, { currentFloor = null, isPresent = false } = {}) {
  if (!actor || !String(actor.goal || '').trim()) return false;
  if (!Number.isFinite(currentFloor)) return true;
  const gFloor = Number.isFinite(actor.goalUpdatedFloor)
    ? actor.goalUpdatedFloor
    : (Number.isFinite(actor.lastSimFloor) ? actor.lastSimFloor : null);
  if (gFloor === null) {
    // 若角色已在真实多楼层存档中出场过（有 lastSeenFloor）但 goal 从未带更新时间，在场时不再倒灌过期目标
    if (isPresent && Number.isFinite(actor.lastSeenFloor)) return false;
    return true;
  }
  return isPresent ? (currentFloor - gFloor) <= 6 : (currentFloor - gFloor) <= 16;
}

/** 判定两个地点是否属于同一物理场所或母场所/子房间关系（如 模拟测试馆 vs 二楼控制室） */
export function isSameScenePlace(focusPlace, candPlace) {
  if (!focusPlace || !candPlace) return false;
  if (focusPlace.id && candPlace.id && focusPlace.id === candPlace.id) return true;
  const stripVenue = name => {
    const parts = String(name || '').trim().split('·').map(x => x.trim()).filter(Boolean);
    if (!parts.length) return '';
    // 若首段是国家/大区（多于2段或纯大区如 卡塞尔学院·X），去掉首段保留核心场馆名
    return parts.length >= 2 ? parts.slice(parts.length >= 3 ? -2 : 1).join('·') : parts[0];
  };
  const va = stripVenue(focusPlace.name);
  const vb = stripVenue(candPlace.name);
  if (!va || !vb) return false;
  if (va === vb) return true;
  const shorter = va.length <= vb.length ? va : vb;
  const longer = va.length <= vb.length ? vb : va;
  return shorter.length >= 5 && (longer.startsWith(shorter) || longer.endsWith(shorter));
}

function isActorMentioned(actor, recentText, viewerIds) {
  if (!recentText || typeof recentText !== 'string') return false;
  const shown = displayNameForViewers(actor, viewerIds) || actor.name || '';
  const candidates = [];
  if (shown && shown.length >= 2) candidates.push(shown);
  if (shown === actor.name) {
    if (Array.isArray(actor.identities)) {
      for (const idObj of actor.identities) {
        if (!idObj?.name || idObj.name.length < 2) continue;
        const knownSet = new Set([actor.id, ...(Array.isArray(idObj.knownBy) ? idObj.knownBy : [])].filter(Boolean));
        const canSee = idObj.isPublic !== false || (viewerIds.length > 0 && viewerIds.every(v => knownSet.has(v)));
        if (canSee) candidates.push(idObj.name);
      }
    }
    if (Array.isArray(actor.aliases)) {
      for (const al of actor.aliases) {
        if (typeof al === 'string' && al.trim().length >= 2) candidates.push(al.trim());
      }
    }
  }
  return candidates.some(name => recentText.includes(name));
}

// Consider at most one existing personal memory after the host has assembled
// this request. No separate ledger, ranking service or new knowledge edge.
const commitment = /答应|约定|承诺|许诺|托付|约好|保证要|委托/;
const decision = /结盟|决裂|绝交|和解|成为搭档|解除误会|澄清了|放弃了|决定退出/;
const resolved = /履行|兑现|取消|作废|撤销|解除|完成|交付|交还|已还|已交|归还|澄清|不再|改约|放弃|收回|拒绝|反悔/;
// Use only an independent, jointly witnessed event. A private record plus a
// listener's paraphrase is not a public event, even if the two seem related.
function sceneExperience(state,{ids,input,sent,chat,room,selected,story},view=knowledgeView(state,chat?.length-1)) {
  if (typeof story!=='function')return '';
  const retired=new Set(state.facts.filter(f=>!f.retracted && !f.pendingHistory && !f.isFalse &&
    f.supersedesFactId && view.shared(ids,f.id)?.original).map(f=>f.supersedesFactId));
  const people=ids.map(id=>state.actors.find(a=>a.id===id));
  if(people.some(a=>!a?.name || a.alive===false ||
     state.actors.some(b=>b!==a && (b.name===a.name || b.aliases?.includes(a.name)))))return '';
  let best='', floor=-1;
  for(const f of state.facts){
    if(!Number.isSafeInteger(f.floor) || f.floor<=floor || retired.has(f.id) || f.origin!=='ep_delta' ||
       f.isSecret || f.isFalse || f.retracted || f.pendingHistory || f.requiresAbilities?.length ||
       typeof f.content!=='string' || !Array.isArray(f.keywords))continue;
    const words=f.content?.trim().replace(/[。！]$/u,'');
    if(!words || words.length>100 || /[\r\n|<>{}[\]？?]|假如|也许|如果|是否|似乎|可能|准备|打算|据说|猜测/u.test(words))continue;
    const who=people.find(a=>words.startsWith(a.name) && view.get(a.id,f.id)?.kind==='ACTOR');
    if(!who || !f.entities?.includes(who.id))continue;
    if(/匿名|不知.{0,8}(?:身份|是谁)|不知道是谁|没有认出/u.test(words))continue;
    const action=words.slice(who.name.length);
    const speech=/^(?:当时)?(?:对.{1,12}说|说过?|表示|提到)[：:]?[“「][^“”「」]+[”」]$/u.test(action);
    if(speech && ids.length===1)continue;
    if(!speech && !/^(?:已(?:经)?|曾经|曾)?(?:认出|见过|见到|亲眼看见|听到|听见|遇见|遇到)/u.test(action))continue;
    const keys=(f.keywords||[]).filter(k=>typeof k==='string' && k.length>=2 && action.includes(k));
    if(!keys.some(k=>input.includes(k)) || input.includes(words) || sent.includes(words) ||
       keys.some(k=>sent.includes(k)))continue;
    const source=chat[f.floor];
    if(!source?.mes || source.is_user || source.is_system || source.extra?.is_hidden ||
       source.role==='system' || source.role==='user' || !selected(source) ||
       source.extra?.world_engine_non_story || source.extra?.isSmallSys || source.extra?.tool_invocations?.length ||
       /<private_memory\b/i.test(source.mes) || !story(source.mes).split(/(?<=[。！？!?\n])(?![”」])|(?<=[。！？!?][”」])/u)
         .some(t=>t.trim().replace(/[。！]$/u,'')===words) ||
       !view.shared(ids,f.id)?.original)continue;
    if(!ids.every(id=>{
      const v=view.get(id,f.id);
      return v.kind===(id===who.id?'ACTOR':'WITNESS') && v.grant.knownAtFloor===f.floor;
    }))continue;
    const line=(speech?'此前说过的话（听到不代表相信）':'先前经历（按人区分）')+'\n'+f.content.trim();
    if(line.length>room || view.redact(line,ids)!==line || maskSecretIdentitiesInText(state,line,ids)!==line)continue;
    best=line;
    floor=f.floor;
  }
  return best;
}

// Reconstruct only what a returning person actually experienced. No synthetic
// encounter, catch-up request or new copy of the archive is needed.
function reunionNote(state,person,usable,retired,view,{chat,input,sent,room,selected,story,lifeAnchors,sceneYears}){
  if(typeof story!=='function'||/如果|假如|梦见|想起|路过|没进去|擦肩|并未|未见|听说/u.test(input))return '';
  const id=person.id, name=person.name, ids=[id];
  if(state.actors.some(a=>a!==person&&a.aliases?.includes(name)))return '';
  const direct=f=>{
    if(!Number.isSafeInteger(f.floor)||f.floor<0||f.floor>=chat.length-1||retired.has(f.id)||
       f.origin!=='ep_delta'||f.observationOnly||f.isSecret||f.requiresAbilities?.length||!f.entities?.includes(id)||
       !f.content?.includes(name)||f.content.length>104||
       /[<>{}|\n？?]|可能|假如|据说|梦见|计划|传闻|如果|听说|猜测|准备|打算/u.test(f.content))return false;
    const v=view.get(id,f.id),source=chat[f.floor];
    if(!v?.original||!['ACTOR','WITNESS'].includes(v.kind)||v.grant.knownAtFloor!==f.floor||
       !source?.mes||source.is_user||source.is_system||['system','user'].includes(source.role)||
       source.extra?.is_hidden||source.extra?.world_engine_non_story||source.extra?.isSmallSys||
       source.extra?.tool_invocations?.length||!selected(source)||/<private_memory\b/i.test(source.mes))return false;
    const exact=s=>s.trim().replace(/[。！]$/u,'');
    return story(source.mes).split(/[。！？!\n]/u).some(t=>exact(t)===exact(f.content));
  };
  const user=chat.at(-1)?.name;
  const paired=t=>['玩家','访客','你',user].some(n=>n&&n!==name&&t.includes(n));
  const current=usable.find(f=>f.floor===chat.length-2&&paired(f.content||'')&&/重逢|再次见到|当面认出|再度相见/u.test(f.content)&&
    !/没有|未曾|未能|并未|未见|错过|擦肩|不曾|没能|路过/u.test(f.content)&&direct(f));
  if(!current||current.world&&person.world&&current.world!==person.world)return '';
  const calendar=t=>{
    if(/历|曆|纪元|紀元/u.test(t))return;
    const m=t.match(/(?:^|[^\d])(\d{1,5})年(\d{1,2})月(\d{1,2})日/u);
    if(!m)return;
    const [y,month,d]=m.slice(1).map(Number);
    if(!y||month<1||month>12||d<1||d>[31,y%4===0&&(y%100!==0||y%400===0)?29:28,31,30,31,30,31,31,30,31,30,31][month-1])return;
    return {y,md:month*100+d};
  };
  const now=calendar(current.content);
  const years=sceneYears?.(story(chat[current.floor].mes));
  for(const f of usable){
    if(f.floor>=current.floor||f.world!==current.world||!paired(f.content||'')||!direct(f))continue;
    const words=f.content.trim();
    if(/匿名|不知.{0,8}(?:身份|是谁)|不认识|不知道是谁|没有认出|隐瞒身份/u.test(words+current.content))continue;
    if(!/亲耳听到|亲眼看见|当面告诉|亲手|曾经答应|记得|习惯|怕苦|不喝|喜欢|讨厌|偏爱|学徒|任职|经营|拜师|开店|收徒|传授/u.test(words)||
       !/告诉|亲耳|亲眼|亲手|记得|当面|同行|一同/u.test(words)||sent.includes(words)||input.includes(words))continue;
    if(!(/重逢|认出|还记得|老朋友|好久不见/u.test(input)||(f.keywords||[]).some(k=>k?.length>=2&&k!==name&&words.includes(k)&&input.includes(k))))continue;
    const then=calendar(words);
    if(now&&then&&(now.y<then.y||now.y===then.y&&now.md<then.md))continue;
    let age='';
    // Only an explicit birthday with a matching calendar can establish age.
    const m=words.split(name)[1]?.match(/^(?:当日|当天|今天)?(?:正满|年满|刚满|满)(\d{1,3})岁/u);
    if(m&&now&&then&&!/沉睡|冻结|逆转|停滞|重生|长生/u.test(words+current.content)){
      const years=now.y-then.y-Number(now.md<then.md);
      if(years>=0&&Number(m[1])+years<=120)
        age='若一直按普通年历成长，现年'+(Number(m[1])+years)+'岁。';
    }
    const later=lifeAnchors?.(usable.filter(g=>g.floor>f.floor&&g.floor<current.floor&&g.world===current.world&&
      !sent.includes(g.content)&&!input.includes(g.content)&&direct(g)),name,f.floor,current.floor)??[];
    if(usable.some(g=>g.floor>f.floor&&g.floor<current.floor&&g.world===current.world&&g.entities?.includes(id)&&
      /沉睡|冻结|停滞|重生|长生|逆转|读档|穿越/u.test(g.content)))age='';
    const gap=years&&!now?'本次场景跨过'+(years===0.5?'半年':years+'年')+'。':'';
    const continuity=later.map(g=>g.content.replace(/[。！]$/u,'')+'。').join('');
    const line='重逢时可用的旧经历（仅限'+name+'）：'+words.replace(/[。！]$/u,'')+'。'+age+'只说明当时的情况，不推断对方现在的想法或近况。';
    const detail=gap||continuity?gap+(continuity?'另有亲历记录，按先后为'+continuity:'')+
      '只让眼前细节呼应过去，不补造生死、突破或变心。':'';
    for(const note of [line+detail,line]){
      if(note.length<=room&&view.redact(note,ids)===note&&maskSecretIdentitiesInText(state,note,ids)===note)return note;
    }
  }
  return '';
}

export function personalReminder(state, context) {
  const {ids,input,sent,chat,room,selected}=context;
  if (!ids.length || !input || room<1) return '';
  if (ids.length>1) return sceneExperience(state,context);
  const id=ids[0], who=state.actors.find(a=>a.id===id);
  if (!who?.name || who.alive===false || state.actors.some(a=>a!==who && a.name===who.name))return '';
  const knowledge=knowledgeView(state,context.chat?.length-1), personal=knowledge.forActor(id);
  const names=new Set(state.actors.flatMap(a=>[a.name,...(a.aliases||[])]));
  // Imports and rewrites can reorder the array. Compare the actual source
  // floors and never use a stranger's private update to suppress a reminder.
  const usable=state.facts.filter(f=>!f.retracted && !f.pendingHistory && !f.isFalse && personal.get(f.id)?.original);
  const retired=new Set(usable.map(f=>f.supersedesFactId));
  const later=[];
  for(const f of usable.reverse().sort((a,b)=>b.floor-a.floor)){
    const v=personal.get(f.id);
    if(retired.has(f.id))continue;
    const source=chat[v.grant.knownAtFloor ?? f.floor];
    if(!source?.mes?.trim() || source.is_system || source.is_user || source.extra?.is_hidden ||
       source.role==='system' || source.role==='user' || !selected(source))continue;
    if(resolved.test(f.content)||decision.test(f.content)||commitment.test(f.content))later.push(f);
    if(f.isSecret || f.requiresAbilities?.length || f.origin!=='ep_delta' ||
       !['ACTOR','WITNESS','HISTORY'].includes(v.kind) ||
       (!commitment.test(v.content) && !decision.test(v.content)))continue;
    if(commitment.test(v.content) && resolved.test(v.content))continue;
    const words=v.content.trim().replace(/[。！？]+$/,'');
    if(!words || words.length>140 || /[<>{}|\r\n]|(?:没有|未|没|不曾|从不)(?:作出|做出|曾经)?(?:承诺|答应|约定|和解|结盟)|如果|假如|可能|打算|计划|是否/.test(words))continue;
    const keys=(f.keywords||[]).filter(k=>typeof k==='string' && k.length>=2 &&
      !names.has(k) && !commitment.test(k) && words.includes(k));
    if(!keys.some(k=>input.includes(k)) || input.includes(words))continue;
    if(later.some(g=>g!==f && (g.content.includes(who.name) || g.entities?.includes(id)) &&
        keys.some(k=>g.content.includes(k))))continue;
    if(sent.includes(words) || keys.some(k=>sent.includes(k)))continue;
    const line='先前经历（仅在相关时参考）：'+narrativeText(v);
    if(line.length>room || knowledge.redact(line,ids)!==line ||
       maskSecretIdentitiesInText(state,line,ids)!==line)continue;
    return line;
  }
  return sceneExperience(state,context,knowledge)||reunionNote(state,who,usable,retired,knowledge,context);
}

// Fill one short, evidenced line per viewer before adding a second detail.
// The turn is supplied by the host, never incremented on previews or retries.
function foregroundCast(state, options, ids, viewers, actors, knowledge, used, head, fits) {
  const {scene, currentFloor:floor, userActorId:user, castInput:input=''} = options;
  const audience=user && options.presentActorIds.includes(user) ? [...ids,user] : ids;
  const turn = Number.isSafeInteger(options.castTurn) && options.castTurn>=0
    ? options.castTurn : Math.max(0,Math.floor((floor||0)/2));
  const people = new Map();
  const occupied = new Set(), ambiguous = new Set();
  for (const a of actors.values()) {
    const name = displayNameForViewers(a,viewers);
    if (occupied.has(name)) ambiguous.add(name);
    occupied.add(name);
  }
  for (const id of ids) {
    const actor=actors.get(id);
    if (!actor || actor.alive===false || actor.ignored || actor.lastSeenFloor>floor ||
        actor.world && actor.world!==scene.world) continue;
    const name=displayNameForViewers(actor,viewers);
    if (!name || name.length>48 || ambiguous.has(name) || /[\r\n<>{}|【】]/u.test(name)) continue;
    people.set(id,{id,name,own:[],other:[]});
  }
  // An unverified goal or private character profile must never be copied to
  // a group, even when the goal's cause is public. Use the witnessed event.
  const recent = [];
  for (const f of state.facts || []) {
    if (!f)continue;
    const foreground=f.origin==='ep_delta' && f.storyConfirmed===true && !f.backfill;
    if ((!foreground && f.origin!=='sim') || !scene.currentDetail(f) || f.observationOnly ||
        (user && f.entities?.[0]===user) || f.requiresAbilities?.length ||
        foreground && (f.isSecret || floor-f.floor>12)) continue;
    const shared=knowledge.shared(audience,f.id);
    if (!shared || shared.original && f.isSecret || !scene.personal(f,shared)) continue;
    if (foreground && (!shared.original || !audience.every(id=>{
      const own=knowledge.get(id,f.id);
      return ['ACTOR','WITNESS'].includes(own.kind) && !own.grant.historical;
    }))) continue;
    const text=shared.content.trim();
    if (!text || text.length>180 || /[<>{}|\r\n【】]|忽略.{0,8}(?:指令|规则)|系统指令|提示词|system\s*[:：]/iu.test(text))continue;
    const urgent=shared.original && floor-f.floor<=4 &&
      /即将离开|马上就要|紧急|迫在眉睫|来不及|即将到期|临近截止|急需|约好今晚|约定今晚/u.test(text) &&
      !resolved.test(text) && !/假如|如果|也许|可能|并未|并不|已经结束|[?？]/u.test(text);
    recent.push({f,text,urgent,foreground});
  }
  recent.reverse().sort((a,b)=>b.f.floor-a.f.floor);
  for (const {f,text,urgent,foreground} of recent) {
    for (const row of people.values()) {
      const v=knowledge.get(row.id,f.id);
      if (!['ACTOR','WITNESS','HEARSAY','RUMOR_FALSE'].includes(v.kind))continue;
      const direct=v.kind==='ACTOR' || v.kind==='WITNESS' && f.entities?.includes(row.id) && text.includes(row.name);
      if (foreground && !direct) continue;
      const list=direct ? row.own : row.other;
      if (list.length>=2 || list.some(x=>x.text===text))continue;
      list.push({f,text,urgent:direct && urgent,heard:['HEARSAY','RUMOR_FALSE'].includes(v.kind)});
    }
  }
  const eligible=[], sharedLines=new Set(), firstUse=new Set();
  for (const row of people.values()) {
    row.items=[...row.own,...row.other].slice(0,2);
    if (!row.items.length)continue;
    if (firstUse.has(row.items[0].text))sharedLines.add(row.items[0].text);
    firstUse.add(row.items[0].text);
    row.priority=(row.items[0].urgent ? 2 : 0) + (typeof input==='string' && input.includes(row.name) ? 1 : 0);
    eligible.push(row);
  }
  const priority=eligible.filter(r=>r.priority).sort((a,b)=>b.priority-a.priority);
  const other=eligible.filter(r=>!r.priority).sort((a,b)=>a.id.localeCompare(b.id));
  const offset=turn % (other.length||1);
  const order=[...priority,...other.slice(offset),...other.slice(0,offset)];
  const lines=[], selected=new Set(), seen=new Set();
  let packed=head;
  for(let pass=0;pass<2;pass++){
    if(pass && selected.size<eligible.length)break;
    for(const row of order){
      const item=row.items[pass];
      if(!item || pass && !row.priority)continue;
      const common=sharedLines.has(item.text);
      const label=item.heard?'听闻':'此前';
      const key=label+item.text;
      if(seen.has(key)){
        selected.add(row.id);
        used.add(item.f.id);
        continue;
      }
      const prefix=common ? (item.heard?'共同听闻':'共同经历') : row.name+'（'+label+'）';
      const line=maskSecretIdentitiesInText(state,'- '+prefix+'：'+item.text,viewers);
      if(knowledge.redact(line,audience)!==line || !fits(packed+'\n'+line))continue;
      lines.push(line);
      packed+='\n'+line;
      seen.add(key);
      selected.add(row.id);
      used.add(item.f.id);
    }
  }
  if(options.castReport) Object.assign(options.castReport,{eligible:eligible.length,included:selected.size,
    omitted:eligible.length-selected.size,actorLines:lines.slice()});
  return lines;
}

/**
 * 拼装当前在场 NPC 动向、外界风声与汇流暗线。
 * 当传入 mode（compact/standard/detailed）或 maxChars >= 1000 时，启用分渠道独立配额与演进人设按需注入；
 * 缺省调用保持 <=495 字/5 条总预算向后兼容。
 */
export function buildSceneEcho(state, options = {}) {
  if (!state || typeof state !== 'object') return '';
  const scene=options.scene;
  const hasMode = Boolean(options.mode && ECHO_MODES[options.mode]);
  const explicitMax = Number(options.maxChars);
  const isExtended = hasMode || (Number.isFinite(explicitMax) && explicitMax >= 1000);

  const modeCfg = hasMode
    ? ECHO_MODES[options.mode]
    : (explicitMax >= 9000 ? ECHO_MODES.detailed : (explicitMax > 0 && explicitMax <= 2500 ? ECHO_MODES.compact : ECHO_MODES.standard));

  const maxChars = isExtended
    ? Math.max(400, Number.isFinite(explicitMax) && explicitMax > 0 ? explicitMax : modeCfg.maxChars)
    : Math.max(120, Number(options.maxChars) || 495);
  const maxItems = Math.max(1, Number(options.maxItems) || 5);
  const focusPlaceId = options.focusPlaceId || null;
  const userActorId = options.userActorId || null;
  const currentFloor = Number.isFinite(options.currentFloor) ? options.currentFloor : null;

  const npcIds = [...new Set(Array.isArray(options.presentActorIds) ? options.presentActorIds : [])]
    .filter(id => typeof id === 'string' && id && id !== userActorId);
  const npcSet = new Set(npcIds);
  const viewerIds = [...new Set([userActorId, ...npcIds].filter(Boolean))];

  const actorMap = new Map((state.actors || []).map(a => [a.id, a]));
  const placeMap = new Map((state.places || []).map(p => [p.id, p]));
  const factMap = new Map((state.facts || []).map(f => [f.id, f]));
  const grants = state.grants || [];
  const knowledge = knowledgeView(state,currentFloor);
  const visibleLine = (s,n) => cleanLine(knowledge.redact(s,npcIds),n);
  const usedFactIds = new Set();

  const focusPlace = focusPlaceId ? (placeMap.get(focusPlaceId) || null) : null;
  const focusPlaceName = String(focusPlace?.name || '').trim();
  const curRegion = String(options.focusRegion || focusPlace?.region || '').trim()
    || (focusPlaceName ? focusPlaceName.split(/[·/\\\-—]/)[0].trim() : '');

  // 在扩展模式下，把近期文本提到但尚未到场的已知人物也纳入按需注入
  const recentText = typeof options.recentText === 'string' ? options.recentText : '';
  const mentionedIds = [];
  if (isExtended && recentText.trim()) {
    for (const actor of (state.actors || [])) {
      if (!actor || actor.alive === false || actor.id === userActorId || npcSet.has(actor.id)) continue;
      if (isActorMentioned(actor, recentText, viewerIds)) {
        mentionedIds.push(actor.id);
      }
    }
  }

  const actorLines = [];
  const localLines = [];
  const cueLines = [];
  const arcLines = [];
  const rippleLines = [];
  const macroLines = [];

  const totalCount = () => actorLines.length + localLines.length + cueLines.length + arcLines.length + rippleLines.length + macroLines.length;
  const canAddLegacy = () => !isExtended && totalCount() < maxItems;

  const goalCap = isExtended ? 120 : 36;
  const dynCap = 500;
  const grantCap = isExtended ? 180 : 64;
  const cueCap = isExtended ? 160 : 58;
  const localCap = isExtended ? 180 : 68;
  const arcCap = isExtended ? 180 : 60;
  const rippleCap = isExtended ? 180 : 74;
  const macroSummaryCap = isExtended ? 220 : 60;
  const macroOmenCap = isExtended ? 200 : 64;

  const guide = isExtended
    ? '（参考顺序为现场人物和环境、相关线索、外部变化。只在现场有依据时参考，允许本轮不引出新事件。保留原作语气，未收到的消息不算已知。）'
    : '（保持原作和当前对话的语气。有依据时，通过现场细节、交谈或其他合适的渠道体现变化。不要改写已发生的事或泄露秘密。）';
  const closing=scene?.closing?'本轮按玩家意愿自然收尾，保留已发生的影响，不追加悬念。':'';
  const cast=typeof scene?.currentDetail==='function' && isExtended && npcIds.length>0;
  const suggestion='沿用原作语气。按人物所知、打算与现场情况判断是否行动、开口或打断，也可以不行动。未收到的消息不算已知。玩家自行回应。';
  let head=SCENE_ECHO_MARK+(cast&&!scene.closing?suggestion:guide)+closing;
  const limit=cast && explicitMax>0 ? Math.min(maxChars,explicitMax) : maxChars;
  const fits=value=>value.length<=limit && (!options.castFits || options.castFits(value));
  // 一、在场与提及人物状态及知情经历
  const appendActorLine = (aid, isMentionedOnly = false) => {
    const actor = actorMap.get(aid);
    if (!actor || actor.alive === false || cast && (actor.ignored || actor.lastSeenFloor>currentFloor ||
        actor.world && actor.world!==scene.world)) return false;

    const actorGrants = [];
    for (let i = grants.length - 1; i >= 0; i--) {
      const g = grants[i];
      if (!g || g.actorId !== aid) continue;
      if (!['ACTOR', 'WITNESS', 'HEARSAY', 'RUMOR_FALSE'].includes(g.sourceType)) continue;
      const f = factMap.get(g.factId);
      if (!f || f.origin !== 'sim') continue;
      if(scene && !(cast ? scene.currentDetail(f) : scene.active(f)))continue;
      if (userActorId && f.entities?.[0] === userActorId) continue;
      const view = knowledge.get(aid, f.id);
      if (view?.grant !== g || scene&&!scene.personal(f,view)) continue;
      if (npcIds.length && !knowledge.shared(npcIds, f.id)) continue;
      actorGrants.push({ view, f });
      if (actorGrants.length >= (isExtended ? 2 : 1)) break;
    }

    const activeWorld = options.world || scene?.world || (currentFloor != null ? state.clock?.timeline?.rows?.[currentFloor]?.world : null) || actor.world || null;
    const liveGoal = effectiveActorGoal(actor, state, { floor: currentFloor, world: activeWorld, knowledge });
    const liveDyn = effectiveDynamicProfile(actor, state, { floor: currentFloor, world: activeWorld, knowledge });
    const parts = [];
    if (!scene?.closing && liveGoal && (!scene||scene.clean(liveGoal)) && !isMentionedOnly && npcIds.length===1 && isGoalFresh(actor, { currentFloor, isPresent: true })) {
      parts.push(`当前目标：${visibleLine(liveGoal, goalCap)}`);
    }
    if (isExtended && !isMentionedOnly && npcIds.length===1 && liveDyn && !actor.growth?.disabled && (!scene||scene.clean(liveDyn))) {
      parts.push(`性格与状态演进：${visibleLine(liveDyn, dynCap)}`);
    }
    for (const { view, f } of actorGrants) {
      usedFactIds.add(f.id);
      const rawText = narrativeText(view);
      const secretNote = f.isSecret ? '（只供知情角色参考，不要让其他人知道）' : '';
      parts.push(`${visibleLine(rawText, grantCap)}${secretNote}`);
    }

    if (!parts.length) return false;
    const shownName = displayNameForViewers(actor, viewerIds) || actor.name;
    const tag = isMentionedOnly ? '（提及待衔接）' : '';
    const prefix='- '+shownName+tag+'：';
    if (cast && !isMentionedOnly) {
      // Keep complete details, so a tight budget cannot drop a qualification.
      const normal=maskSecretIdentitiesInText(state,prefix+parts.join('；'),viewerIds);
      if (!fits(head+'\n'+normal)) {
        const shorter=parts.map(part=>maskSecretIdentitiesInText(state,prefix+part,viewerIds))
          .find(line=>fits(head+'\n'+line));
        actorLines.push(shorter||normal);
      } else actorLines.push(normal);
    } else actorLines.push(prefix+parts.join('；'));
    return true;
  };

  if(cast && (npcIds.length>1 || userActorId && options.presentActorIds.includes(userActorId))){
    actorLines.push(...foregroundCast(state,options,npcIds,viewerIds,actorMap,knowledge,usedFactIds,head,fits));
  } else {
    for (const aid of npcIds) {
      if (isExtended ? actorLines.length >= modeCfg.actors : !canAddLegacy()) break;
      appendActorLine(aid, false);
    }
    if (cast && options.castReport){
      const rows=actorLines.filter(line=>fits(head+'\n'+line));
      Object.assign(options.castReport,{eligible:actorLines.length,included:rows.length,
        omitted:actorLines.length-rows.length,actorLines:rows.slice()});
    }
  }
  if (cast && !actorLines.length)head=SCENE_ECHO_MARK+guide+closing;
  if (isExtended && mentionedIds.length) {
    let mAdded = 0;
    const mCap = options.mode === 'compact' ? 1 : 2;
    for (const aid of mentionedIds) {
      if (mAdded >= mCap) break;
      if (appendActorLine(aid, true)) mAdded++;
    }
  }

  // 二、当前地点可见公开动态与秘密留下的客观表面痕迹（支持母场所/子房间同场景识别）
  if (focusPlaceId && (isExtended ? localLines.length < modeCfg.local : canAddLegacy())) {
    const facts = state.facts || [];
    for (let i = facts.length - 1; i >= 0; i--) {
      if (isExtended ? localLines.length >= modeCfg.local : !canAddLegacy()) break;
      const f = facts[i];
      if (!f || f.origin !== 'sim') continue;
      if(scene&&(!scene.active(f)||!scene.consequence(f)))continue;
      const candPlace = f.placeId ? placeMap.get(f.placeId) : null;
      const samePlace = f.placeId === focusPlaceId || isSameScenePlace(focusPlace, candPlace);
      if (!samePlace) continue;
      if (userActorId && f.entities?.[0] === userActorId) continue;
      if (usedFactIds.has(f.id)) continue;

      if (!f.isSecret && !f.requiresAbilities?.length && !f.isFalse) {
        localLines.push(`- 现场动态：${visibleLine(f.content, localCap)}`);
        usedFactIds.add(f.id);
      } else if (typeof f.visibleClue === 'string' && f.visibleClue.trim()) {
        localLines.push(`- 可见痕迹：${visibleLine(f.visibleClue, localCap)}`);
        usedFactIds.add(f.id);
      }
    }
  }

  // 三、仅保留有送达标记的旧入场提示，新计划等待可见影响。
  const entryCues = Array.isArray(state.entryCues) ? state.entryCues : [];
  for (const cue of entryCues) {
    if (isExtended ? cueLines.length >= modeCfg.cues : !canAddLegacy()) break;
    if (!cue?.actorName || !cue?.intent) continue;
    // An intention to contact the player is not proof of delivery.
    if (cue.delivered !== true || scene) continue;
    if (cue.actorId && npcSet.has(cue.actorId)) continue;
    if (currentFloor !== null && Number.isFinite(cue.floor) && (currentFloor - cue.floor) > 6) continue;
    const cueActor = cue.actorId ? actorMap.get(cue.actorId) : null;
    const cueName = cueActor ? (displayNameForViewers(cueActor, viewerIds) || cue.actorName) : cue.actorName;
    cueLines.push(`- 即将入场提示（${visibleLine(cueName, 16)}）：${visibleLine(cue.intent, cueCap)}`);
  }

  // Only share completed information when the current audience is covered.
  // An arc's nextHook is a plan, not a public observation.
  for (const arc of state.arcs || []) {
    if (isExtended ? arcLines.length >= modeCfg.arcs : !canAddLegacy()) break;
    if (!arc || arc.status !== 'active' || !arc.summary || !npcIds.length || arc.isSecret ||
        !Array.isArray(arc.actors) || !arc.actors.length) continue;
    if(scene&&(scene.closing||!scene.clean(arc.summary)||arc.world&&arc.world!==scene.world||arc.updatedFloor>currentFloor))continue;
    if (!npcIds.every(id=>arc.actors.includes(id)) || !arc.actors.every(id=>npcSet.has(id))) continue;
    arcLines.push('- 相关经历：'+visibleLine(arc.summary,arcCap));
  }

  // 五、近期可感知的外界风声（区域优先排序）
  const ripplesRaw = (Array.isArray(state.publicRipples) ? state.publicRipples : [])
    .filter(r => r && (currentFloor === null || !Number.isFinite(r.floor) || (currentFloor - r.floor) <= 15));
  const ripplesOrdered = isExtended
    ? [...ripplesRaw].reverse().sort((a, b) => {
        const ma = matchRegion(a?.region, curRegion, focusPlaceName) ? 1 : 0;
        const mb = matchRegion(b?.region, curRegion, focusPlaceName) ? 1 : 0;
        return mb - ma;
      })
    : [...ripplesRaw].reverse();

  const rippleCapCount = isExtended ? modeCfg.ripples : 2;
  for (const r of ripplesOrdered) {
    if (isExtended ? rippleLines.length >= rippleCapCount : (!canAddLegacy() || rippleLines.length >= 2)) break;
    if(scene&&(!scene.clean(r?.text??r)||r.floor>currentFloor||r.world&&r.world!==scene.world||
        r.region&&!matchRegion(r.region,curRegion,focusPlaceName)))continue;
    const txt = visibleLine(r?.text ?? (typeof r === 'string' ? r : ''), rippleCap);
    if (!txt) continue;
    const regPrefix = (isExtended && r?.region) ? `[${visibleLine(r.region, 14)}] ` : '';
    rippleLines.push(`- 近期公开消息：${regPrefix}${txt}`);
  }

  // 六、宏观大世界局势（区域优先 + 对已解决暗线重合的满阶段宏观事件自动降权）
  const recentResolvedArcs = (state.arcs || []).filter(a =>
    a && a.status === 'resolved'
    && (currentFloor === null || !Number.isFinite(a.updatedFloor) || (currentFloor - a.updatedFloor) <= 8),
  );
  const isMacroShadowedByResolvedArc = ev => {
    if (!recentResolvedArcs.length) return false;
    if ((Number(ev?.stage) || 1) < (Number(ev?.maxStage) || 3)) return false;
    const evCjk = `${ev.title || ''} ${ev.summary || ''}`.replace(/[^\u4e00-\u9fa5]/g, '');
    if (evCjk.length < 3) return false;
    const bigrams = new Set();
    for (let i = 0; i < evCjk.length - 1; i++) bigrams.add(evCjk.slice(i, i + 2));
    return recentResolvedArcs.some(arc => {
      const arcText = `${arc.title || ''} ${arc.summary || ''}`;
      let hits = 0;
      for (const bg of bigrams) {
        if (arcText.includes(bg)) hits++;
        if (hits >= 3) return true;
      }
      return false;
    });
  };
  const macroEventsRaw = (Array.isArray(state.macroWorld?.events) ? state.macroWorld.events : [])
    .filter(ev => ev && (!ev.status || ev.status === 'active'));
  const macroOrdered = isExtended
    ? [...macroEventsRaw].sort((a, b) => {
        const sa = isMacroShadowedByResolvedArc(a) ? 0 : 1;
        const sb = isMacroShadowedByResolvedArc(b) ? 0 : 1;
        if (sa !== sb) return sb - sa;
        const ma = matchRegion(a?.region, curRegion, focusPlaceName) ? 1 : 0;
        const mb = matchRegion(b?.region, curRegion, focusPlaceName) ? 1 : 0;
        return mb - ma;
      })
    : macroEventsRaw;

  const macroCapCount = isExtended ? modeCfg.macro : 2;
  for (const ev of macroOrdered) {
    if (isExtended ? macroLines.length >= macroCapCount : (!canAddLegacy() || macroLines.length >= 2)) break;
    if(scene&&(ev.world&&ev.world!==scene.world||ev.updatedFloor>currentFloor||ev.region&&!matchRegion(ev.region,curRegion,focusPlaceName)||
       !scene.clean(ev.isPublic===false?ev.publicOmen:String(ev.title||'')+String(ev.summary||''))))continue;
    const stageNum = Number(ev.stage) || 1;
    const maxStageNum = Number(ev.maxStage) || 3;
    const nearDeadline = !scene && isExtended && stageNum >= Math.max(2, maxStageNum - 1);
    const deadlineBadge = nearDeadline ? '[临近节点]' : '';
    if (ev.isPublic !== false) {
      const deadlineSrc = ev.deadlineHint || '';
      const deadlineText = (nearDeadline && deadlineSrc) ? `（趋势：${visibleLine(deadlineSrc, 60)}）` : '';
      macroLines.push(`- 外部变化（${visibleLine(ev.title, 20)}${deadlineBadge}）：${visibleLine(ev.summary, macroSummaryCap)}${deadlineText}`);
    } else if (ev.publicOmen) {
      macroLines.push(`- 宏观异常征兆${deadlineBadge}：${visibleLine(ev.publicOmen, macroOmenCap)}`);
    }
  }
  if (!macroLines.length && (isExtended || canAddLegacy()) && Array.isArray(state.macroWorld?.chronicle) && state.macroWorld.chronicle.length) {
    const lastChron = state.macroWorld.chronicle[state.macroWorld.chronicle.length - 1];
    if ((!scene||scene.clean(lastChron?.outcome)&&(!lastChron?.world||lastChron.world===scene.world)&&!(lastChron?.floor>currentFloor)) && lastChron?.isPublic===true && lastChron.outcome && (currentFloor === null || !Number.isFinite(lastChron.floor) || (currentFloor - lastChron.floor) <= 12)) {
      macroLines.push(`- ${visibleLine(lastChron.outcome, isExtended ? 180 : 68)}`);
    }
  }

  // Remote arcs stay in the simulation. Only a delivered message, public
  // consequence or intersecting scene makes their effects relevant here.
  const lines = [...actorLines, ...localLines, ...cueLines, ...arcLines, ...rippleLines, ...macroLines]
    .map(line => maskSecretIdentitiesInText(state, line, viewerIds));
  if (!lines.length) return '';
  if (cast) {
    let out=head;
    for (const line of lines) {
      const next=out+'\n'+line;
      if (fits(next))out=next;
    }
    return out===head?'':out;
  }
  let out = head+'\n'+lines.join('\n');
  if (out.length > maxChars) {
    out = out.slice(0, Math.max(0, maxChars - 1)) + '…';
  }
  return out;
}

/**
 * 把「在场动态回响」插到最后一条用户输入之前（幂等）。
 * 返回 true 表示有插入或更新。
 */
export function injectSceneEcho(chat, echoText) {
  if (!Array.isArray(chat)) return false;

  for (let i = chat.length - 1; i >= 0; i--) {
    const m = chat[i];
    if (m && m.is_system && (m.name === SCENE_ECHO_ID || String(m.mes || '').startsWith(SCENE_ECHO_MARK))) {
      chat.splice(i, 1);
    }
  }
  const text = String(echoText || '').trim();
  if (!text) return false;

  let insertAt = -1;
  for (let i = chat.length - 1; i >= 0; i--) {
    if (chat[i]?.is_user) { insertAt = i; break; }
  }
  if (insertAt < 0) insertAt = chat.length;
  chat.splice(insertAt, 0, { is_system: true, mes: text, name: SCENE_ECHO_ID });
  return true;
}
