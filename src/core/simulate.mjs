// src/core/simulate.mjs
// 世界推进任务（三档）：
// - 精简档（runSimulation）：单次副 API 调用
// - 标准档（runWorldPipeline）：1) 世界导演 -> 2) 角色演绎与传谣 -> 3) 按需整理压缩（2~3 次调用）
// - 深度剧场档（runDeepWorldPipeline）：1) 总导演选角(1) -> 2) N 位角色各自独立知情视角演绎(N) -> 3) 合流汇总官(1)（2+N 次调用）
// 硬约束：不造实体、传谣须过知情硬校验、独立视角物理防全知、必须传 provider（严禁回落主线）。
import { describeCandidate } from './heat.mjs';
import { visibleFactIds } from './filter.mjs';
import { ensureArcs, activeArcs, applyDirectorUpdates, needsCompaction, applyCompaction } from './arcs.mjs';
import { extractStoryDigest, isNonStoryReply, isNonStoryUserInput } from './mode_guard.mjs';
import { lookupActorProfile, expandExcludeAliases, pickWarmupActorsFromDict, isInvalidWorldbookPlaceName } from './worldbook_dict.mjs';
import { formatMacroWorldBrief, extractWorldLoreSummary } from './macro_world.mjs';

export const MAX_EVENTS = 6;
export const MAX_MOVES = 8;
export const MAX_SPREADS = 8;
export const MAX_CONTEXT_CHARS = 5000;
export const DEFAULT_SIM_RECENT_FLOORS = 4;
export const DEFAULT_SIM_SAFETY_CHARS = 36000;
export const MAX_DYNAMIC_PROFILE_CHARS = 800;
export const DEFAULT_SIM_CONTEXT_CHARS = DEFAULT_SIM_SAFETY_CHARS;
export const MAX_CUSTOM_PROMPT_CHARS = 400;
export const MAX_ENTRY_CUES = 2;
export const ENTRY_CUE_TTL_FLOORS = 6;
const RECENT_TURNS = 5;
const TURN_CHAR_LIMIT = 600;

function resolveSimReadConfig({ recentFloorCount, maxContextChars, defaultBaseTurns = RECENT_TURNS } = {}) {
  const hasExplicitFloors = recentFloorCount !== undefined && recentFloorCount !== null && Number.isFinite(Number(recentFloorCount));
  const hasExplicitBudget = maxContextChars !== undefined && maxContextChars !== null && Number.isFinite(Number(maxContextChars));
  if (!hasExplicitFloors && !hasExplicitBudget) {
    return {
      budget: MAX_CONTEXT_CHARS,
      turns: defaultBaseTurns,
      turnCap: TURN_CHAR_LIMIT,
      snippetLen: 75,
      loreCap: 0,
      richProfileMode: false,
    };
  }
  const budget = hasExplicitBudget
    ? clampInt(maxContextChars, 8000, 48000, DEFAULT_SIM_SAFETY_CHARS)
    : DEFAULT_SIM_SAFETY_CHARS;
  const turns = hasExplicitFloors
    ? clampInt(recentFloorCount, 2, 10, DEFAULT_SIM_RECENT_FLOORS)
    : clampInt(budget >= 20000 ? 6 : DEFAULT_SIM_RECENT_FLOORS, 2, 10, DEFAULT_SIM_RECENT_FLOORS);
  return {
    budget,
    turns,
    turnCap: 8000, // 仅作单楼极端防爆窗兜底，保证 2K~6K 提纯完整正文不被腰斩
    snippetLen: 220,
    loreCap: 1400,
    richProfileMode: true,
  };
}

/** 滚动更新角色「当前动态状态与成长演进」（800 字防失控安全阀，不腰斩正常成长段落） */
export function updateActorDynamicProfile(actor, shiftText, { floor = null } = {}) {
  if (!actor || typeof actor !== 'object') return false;
  const clean = String(shiftText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return false;
  if(Number.isFinite(floor) && actor.dynamicProfileFloor!==floor){
    actor.profileHistory=[...(actor.profileHistory||[]),{floor,prior:actor.dynamicProfile,priorFloor:actor.dynamicProfileFloor}].slice(-16);
  }
  actor.dynamicProfile = clean.length > MAX_DYNAMIC_PROFILE_CHARS
    ? clean.slice(0, MAX_DYNAMIC_PROFILE_CHARS - 1) + '…'
    : clean;
  if (Number.isFinite(floor)) actor.dynamicProfileFloor = floor;
  return true;
}

export function applyProfileShifts(state, shifts = [], { floor = null } = {}) {
  if (!state || !Array.isArray(state.actors) || !Array.isArray(shifts) || !shifts.length) return 0;
  let count = 0;
  for (const item of shifts) {
    const who = String(item?.who || '').trim();
    const profile = String(item?.profile || item?.dynamicProfile || '').trim();
    if (!who || !profile) continue;
    const actor = state.actors.find(a => a && (a.name === who || (Array.isArray(a.aliases) && a.aliases.includes(who))));
    if (actor && updateActorDynamicProfile(actor, profile, { floor })) count++;
  }
  return count;
}

function formatRecentActorFlags(state, actorName, limit = 5) {
  if (!state || !actorName) return '';
  const hits = [];
  for (let i = (state.flags || []).length - 1; i >= 0 && hits.length < limit; i--) {
    const fl = state.flags[i];
    if (!fl) continue;
    if (fl.a === actorName || fl.b === actorName || (typeof fl.k === 'string' && fl.k.includes(actorName))) {
      hits.push(`- ${fl.a && fl.b && fl.chg ? `${fl.a} ↔ ${fl.b}：${fl.chg}` : fl.k}`);
    }
  }
  return hits.join('\n');
}

function validPlacesText(state, limit = 60) {
  return (state?.places || [])
    .filter(p => p?.name && !isInvalidWorldbookPlaceName(p.name))
    .slice(0, limit)
    .map(p => p.name)
    .join('、') || '（无）';
}

export const DEFAULT_SIM_PROMPTS = Object.freeze({
  director: [
    '你是后台世界导演。请依据当前已发生剧情、各角色自身动机与局势推进暗线与短期目标，只做全局调度，不写具体台词。',
    '',
    '规则：',
    '1. 只能使用「候选角色」和「已知地点」中已有的名字，严禁创造新人物或新地点；严禁推演主角本人或当前正与主角同场对话的同伴，仅在存在合理动机时才令角色牵涉主角。',
    '2. 严格贴合当前聊天的世界观、时间跨度与题材，不串戏、不重复最近剧情（含「平行视角/与此同时」）已演过的内容；若平行视角已写某人刚做完某事，请顺接下一步，勿倒带重演。',
    '3. 进行中的暗线最多 5 条；已有暗线推进时用 arcUpdates 更新（status 仅取 active / paused / resolved / abandoned），确有新冲突且未满 5 条再添 newArcs。',
    '4. 角色短期意图有变化时用 actorGoals 更新，并只将有必要行动的候选人原名写入 focusActors，无需行动时返回空数组；若某角色在最近剧情中出现明显性格成长/立场转折，或新登场原创角色首次展露鲜明性情，可用可选字段 profileShifts 记录其最新性格状态（无明显变化不写）。',
    '5. 只输出 JSON，不要解释。',
    '',
    '输出格式：',
    '{"arcUpdates":[{"id":"arc_xxx","stage":2,"status":"active","summary":"进度描述","nextHook":"下一步伏笔"}],',
    ' "newArcs":[{"title":"暗线标题","actors":["角色名"],"places":["地点名"],"maxStage":4,"summary":"起因","nextHook":"下一步动向"}],',
    ' "actorGoals":[{"who":"角色名","goal":"短期目标"}],',
    ' "profileShifts":[{"who":"角色名","profile":"可选：最新性格状态/成长演进（无重大变化则省略该项）"}],',
    ' "focusActors":["角色名"],',
    ' "directorNote":"本轮局势要点"}',
  ].join('\n'),

  actorSim: [
    '你是后台角色演绎器。依据导演调度与当前局势，推演各角色在暗处的行动、位置移动与消息传播。',
    '',
    '规则：',
    '1. 只能使用「候选角色」和「已知地点」中出现过的名字，禁止发明新人物或新地点；严禁让主角本人或当前正与主角同场的同伴作为后台事件主体。',
    '2. 贴合当前题材，不重复或倒带「最近剧情」与「平行视角/与此同时」已发生的事（若已写过某人刚做完某事，只顺接下一步或写他人）。',
    '3. events 最多 6 条：what 直接以动作开头（不重复写人名、地名或句号）；私密行动标 "isSecret":true 并用 "visibleClue" 写路人可见的表面痕迹（不泄密）。',
    '4. keywords 填 1~3 个具体动作或物件词（至少两字），不要只填人名或地名。',
    '5. moves 写角色移动；spreads 写知情者把「现有可传播事实」的 factId 传给他人，严禁不知情者传播！mode 仅取 HEARSAY（转述）或 RUMOR_FALSE（谣言）。',
    '6. 世界自主运转，若有重大动向会自然外溢成普通人也能察觉的公开风声/异象，请用 publicRipple 写一句公开风声（路人议论、告示、商队异动或远处可见光痕；严禁泄露任何私密阴谋，没有可留空）。',
    '7. 只输出 JSON，不要解释。',
    '',
    '输出格式：',
    '{"events":[{"who":"角色名","where":"地点名","what":"动作描述","keywords":["关键词"],"witnesses":["在场角色名"],"isSecret":false,"visibleClue":""}],',
    ' "moves":[{"who":"角色名","to":"已知地点名"}],',
    ' "spreads":[{"from":"传播者","to":"接收者","factId":"已有事实id","mode":"HEARSAY","distortedContent":"听到的版本或谣言，忠实转述可留空"}],',
    ' "publicRipple":"一句话公开外溢风声（不泄密，没有可留空）",',
    ' "summary":"一句世界概况"}',
  ].join('\n'),

  compactor: [
    '你是世界账本整理压缩官。请把既有背景进展与已完结暗线提炼为简明纪要，并精简仍在进行的暗线文本。',
    '',
    '规则：',
    '1. worldDigest 不超过 220 字，概括长期有效的大局变化；',
    '2. arcSummaries 只保留仍在进行的 active 暗线，压缩 summary（<=80字）和 nextHook（<=60字）；',
    '3. 只输出 JSON，不要解释。',
    '',
    '输出格式：{"worldDigest":"...","arcSummaries":[{"id":"arc_xxx","summary":"...","nextHook":"..."}]}',
  ].join('\n'),

  lite: [
    '你是世界后台的推演器。根据下面的剧情，推测同一时间段里主角视野之外的其他角色在做什么。',
    '',
    '规则：',
    '1. 只能使用「候选角色」和「已知地点」里出现过的名字；不要发明新人物或新地点；严禁推演主角本人或当前正与主角同场的同伴。',
    '2. 每位角色一件事，最多 6 条。what 直接以动作开头，只写客观发生的事，不写心理活动和猜测，必须推进到新状态/新去向，禁止重复上轮已演过的动作或「平行视角/与此同时」已写完的事件。',
    '3. witnesses 填当时真正看见的人，没有别人就只填他自己。',
    '4. keywords 填 1~3 个具体事件词（动作或物件，至少两字），不要只填地名或人名；可用 publicRipple 写一句公开外溢风声（不泄密）。',
    '5. 如果这一轮没有值得记的事，返回 {"events":[],"summary":""}。',
    '6. 只输出 JSON，不要解释。',
    '',
    '输出格式：',
    '{"events":[{"who":"角色名","where":"地点名","what":"动作描述","keywords":["具体事件词"],"witnesses":["角色名"]}],"publicRipple":"","summary":"一句世界概况"}',
  ].join('\n'),

  deepDirector: [
    '你是深度剧场模式的总导演。请统筹主角视野之外的暗线大局，并在不触碰主角与在场同伴的前提下，点名本轮要独立登场的 N 位离线角色、戏剧切入点及人物交锋/传讯编排。',
    '',
    '规则：',
    '1. 只能使用「候选角色」和「已知地点」里已有的名字；严禁点名主角本人或当前与主角同场的同伴，仅在存在合理动机时才令角色行动牵涉主角。',
    '2. 按需挑选有行动依据的离线角色，不必凑满；无行动需求时返回空 cast 并在 directorNote 说明原因，优先避开刚演过的「冷却」角色；每位角色都要给出具体且区别于上轮的实质新冲突/新行动切入点（hook，写清因果与动机），严禁原地重复。',
    '3. 进行中暗线最多 5 条；推进已有暗线写 arcUpdates，确有新矛盾且未满 5 条再添 newArcs，同时写清楚逼近主线的 nextHook。',
    '4. 如需安排两位角色在本轮产生交涉/会面/传讯（interactions，最多 2 条），同区可用 "in_person"，异地请用 "message"，严格用候选角色名与议题。',
    '5. 仅当最新剧情反映出某角色发生明显性格成长/立场转变或新角色首次展露鲜明性情时，可用可选字段 profileShifts 记录（平时省略）。',
    '6. 只输出 JSON，不要解释。',
    '',
    '输出格式：',
    '{"cast":[{"who":"角色名","hook":"本轮必须推进的新冲突、动机或行动切入点","placeHint":"已知地点名"}],',
    ' "interactions":[{"from":"发起角色","to":"响应角色","channel":"in_person","topic":"交涉议题"}],',
    ' "arcUpdates":[{"id":"arc_xxx","stage":2,"status":"active","summary":"进度","nextHook":"下一步伏笔"}],',
    ' "newArcs":[{"title":"暗线标题","actors":["角色名"],"places":["地点名"],"maxStage":4,"summary":"起因","nextHook":"下一步动向"}],',
    ' "actorGoals":[{"who":"角色名","goal":"更新后短期目标"}],',
    ' "profileShifts":[{"who":"角色名","profile":"可选：最新性格状态与成长演进"}],',
    ' "directorNote":"本轮宏观与后台局势要点"}',
  ].join('\n'),

  deepActor: [
    '你是后台单一角色的独立扮演者。请依据「当前性格状态」「个人记忆」「时间跨度」与「当前客观局势切入点」自然推演行动。',
    '',
    '规则（红线）：',
    '1. 严守知情边界与设定优先：你不知道他人未告知你的秘密！若上方给出「当前性格状态与成长演进」，其优先级高于「早期初始背景」；若要散播消息（spreads），factId 必须严格来自「本人可转述事实」，严禁编造。',
    '2. 写出有实质因果与画面感的推进：events 中 what 直接以动作开头，写清【具体动作 + 关键物件/话术 + 产生的新局面】，避免空洞电报句；若有私密谋划标 "isSecret":true，并用 "visibleClue" 写旁人可见的客观痕迹（不泄密）。仅在存在合理动机时才牵涉主角，严禁替主角做决定。',
    '3. 地点仅限「已知地点」表内已有名字；moveTo 填移动去向地名（无移动留空）；goal 填更新后短期目标（无变化留空）。',
    '4. 若需当面回应或发消息给另一角色，用 messageTo；若确实打算近期接近主角或现身当前主线场景，填 approachCue，否则置 null；若经历本轮出现明显性格/立场转折（或你无早期背景需要定格当前性格特征），可用 profileShift 更新一句话/一段话当前性格状态（无重大变化留空）。',
    '5. 若行动外溢成路人能察觉的声响/动静/传闻，用 rippleHint 写不泄密的感官风声（没有可留空）。',
    '6. 只输出 JSON，不要解释。',
    '',
    '输出格式：',
    '{"events":[{"where":"已知地点名","what":"以动作开头、含具体细节与结果的新进展","keywords":["动作或物件词"],"witnesses":["在场角色名"],"isSecret":false,"visibleClue":""}],',
    ' "moveTo":"已知地点名或空",',
    ' "goal":"更新后短期目标或空",',
    ' "profileShift":"",',
    ' "spreads":[{"to":"已知角色名","factId":"本人知情的factId","mode":"HEARSAY","distortedContent":""}],',
    ' "messageTo":[{"to":"已知角色名","content":"实际发出的信息或当面说的话"}],',
    ' "approachCue":{"intent":"仅当你确定近期主动接近主角或现身主线场景时填写意图与由头，否则整项填null","channel":"登门/埋伏/传讯","urgency":"medium"},',
    ' "rippleHint":"可感知的外界风声线索或空"}',
  ].join('\n'),

  deepSynth: [
    '你是深度剧场模式的合流汇总官。多位离线角色刚刚在各自独立知情视角下完成了本轮行动，请收束大局：更新暗线推进与即将汇入主线的伏笔，并提炼具象感官型公开风声供主线正文自然承接。',
    '',
    '规则：',
    '1. 进行中暗线严格最多 5 条；根据本轮角色实际行动推进已有暗线 stage 或补充 nextHook（写明下一步如何与主角所在局势交汇），无必要不乱开新线。',
    '2. publicRipples 输出 0~3 条有证据且普通路人、新闻/通讯、巡逻或环境层面能察觉的具象外界风声（严禁泄露角色未公开的阴谋或秘密！）。',
    '3. summary 清晰完整地概括本轮世界后台最新态势与各条线的因果去向（建议 120~350 字），不强求压缩成一句电报。',
    '4. 只输出 JSON，不要解释。',
    '',
    '输出格式：',
    '{"arcUpdates":[{"id":"arc_xxx","stage":2,"status":"active","summary":"进度","nextHook":"即将逼近主线的伏笔"}],',
    ' "newArcs":[],',
    ' "publicRipples":["具象外界风声1","具象外界风声2"],',
    ' "summary":"本轮后台最新大局态势与因果脉络"}',
  ].join('\n'),
});

function formatCustomClause(customPrompt) {
  const txt = String(customPrompt || '').replace(/\r\n/g, '\n').trim();
  if (!txt) return '';
  const clipped = txt.length > MAX_CUSTOM_PROMPT_CHARS ? txt.slice(0, MAX_CUSTOM_PROMPT_CHARS) + '…' : txt;
  return `\n附加推演要求（用户自定义）：\n${clipped}`;
}

/** 预览某一步的内置提示词原文（含附加要求块） */
export function previewSimPrompt(step = 'director', customPrompt = '') {
  const key = Object.prototype.hasOwnProperty.call(DEFAULT_SIM_PROMPTS, step) ? step : 'director';
  const base = DEFAULT_SIM_PROMPTS[key];
  const noCustomSteps = new Set(['compactor', 'deepSynth']);
  const clause = noCustomSteps.has(key) ? '' : formatCustomClause(customPrompt);
  return clause ? `${base}${clause}` : base;
}

function clip(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

function nextSimFactId(state) {
  const used = new Set((state.facts || []).map(f => f.id));
  let idx = (state.facts || []).length;
  while (used.has(`f_sim_${idx}`)) idx++;
  return `f_sim_${idx}`;
}

function buildSimKeywords(e) {
  // 首位锚词严禁放纯地名/人名（否则会大面积误遮包含该地名的正常句子）
  const customKws = (Array.isArray(e.keywords) ? e.keywords : [])
    .map(k => String(k || '').trim())
    .filter(k => k.length >= 2 && k !== e.where && k !== e.who);
  const cleanWhat = String(e.what || '').replace(/^[，。！？、\s]+|[，。！？、\s]+$/g, '').trim();
  const anchorKws = customKws.length ? customKws : (cleanWhat.length >= 2 ? [cleanWhat] : []);
  return [...anchorKws, e.who, e.where].filter((v, idx, arr) => v && arr.indexOf(v) === idx);
}

/** 从聊天里取最近 N 轮正文（配对跳过场外/拷打 AI 楼层，4层漏斗提纯正文 + 平行视角 + 状态快照） */
export function recentTurns(chat, turns = RECENT_TURNS, options = {}) {
  const list = Array.isArray(chat) ? chat : [];
  const customStoryTags = options.customStoryTags || [];
  const customExcludeTags = options.customExcludeTags || [];
  const promptOnlyRegexes = options.promptOnlyRegexes || [];
  const out = [];
  let skipPrecedingUser = false;

  for (let i = list.length - 1; i >= 0 && out.length < turns; i--) {
    const m = list[i];
    if (!m || m.is_system) continue;
    const raw = String(m.mes || '');

    if (!m.is_user) {
      if (isNonStoryReply(raw, m.extra)) {
        if (m.extra?.world_engine_non_story === true) skipPrecedingUser = true;
        continue;
      }
      skipPrecedingUser = false;
    } else {
      if (skipPrecedingUser || isNonStoryUserInput(raw, m.extra)) {
        skipPrecedingUser = false;
        continue;
      }
    }

    let text;
    if (m.is_user) {
      const inpMatch = raw.match(/<本轮用户输入>([\s\S]*?)<\/本轮用户输入>/);
      text = inpMatch
        ? inpMatch[1].trim()
        : raw.replace(/<recall>[\s\S]*?<\/recall>/gi, '').replace(/<ep_delta>[\s\S]*?<\/ep_delta>/g, '').trim();
    } else {
      text = extractStoryDigest(raw, {
        customStoryTags,
        customExcludeTags,
        promptOnlyRegexes,
        includeParallel: true,
        includeSnapshot: true,
      });
    }
    if (!text) continue;
    out.unshift({ isUser: !!m.is_user, name: m.name || (m.is_user ? '玩家' : '角色'), text });
  }
  return out;
}

function recentSimFactsForCandidates(state, candidates = [], limit = 5) {
  const candIds = new Set((candidates || []).map(c => c?.actor?.id).filter(Boolean));
  const out = [];
  for (let i = (state?.facts || []).length - 1; i >= 0 && out.length < limit; i--) {
    const f = state.facts[i];
    if (!f || f.origin !== 'sim') continue;
    if (candIds.size && f.entities?.[0] && !candIds.has(f.entities[0])) continue;
    out.push(`- ${clip(f.content, 65)}`);
  }
  return out.join('\n');
}

/** 组装精简模式单步推演提示词 */
export function buildSimPrompt({
  state, chat, candidates, snippets = [], worldbookDict = null, summarySoFar = '',
  customPrompt = '', customStoryTags = [], customExcludeTags = [], promptOnlyRegexes = [],
  worldLore = '', books = null, recentFloorCount, maxContextChars,
}) {
  const cfg = resolveSimReadConfig({ recentFloorCount, maxContextChars, defaultBaseTurns: RECENT_TURNS });
  const turns = recentTurns(chat, cfg.turns, { customStoryTags, customExcludeTags, promptOnlyRegexes });
  const turnText = turns
    .map(t => `【${t.isUser ? '玩家' : t.name}】${clip(t.text, cfg.turnCap)}`)
    .join('\n');

  const candLines = (candidates || [])
    .map(x => `- ${describeCandidate(state, x, worldbookDict ? { worldbookDict, snippetLen: cfg.snippetLen } : undefined)}`)
    .join('\n');

  const snippetText = (snippets || [])
    .map(s => `- ${clip(s.title || '', 40)}：${clip(s.content || '', 300)}`)
    .join('\n');
  const prevSim = recentSimFactsForCandidates(state, candidates, 4);
  const macroBrief = formatMacroWorldBrief(state, { maxItems: 4, maxChars: cfg.richProfileMode ? 1200 : 340 });
  const loreText = worldLore || (books && cfg.loreCap > 0 ? extractWorldLoreSummary(books, { maxChars: cfg.loreCap }) : '');

  const prompt = [
    DEFAULT_SIM_PROMPTS.lite,
    formatCustomClause(customPrompt),
    macroBrief ? '\n当前宏观大世界局势（供外部背景联动，勿剧透）：\n' + macroBrief : '',
    loreText ? '\n世界观与势力设定（0调用摘要）：\n' + loreText : '',
    '',
    '已知地点：',
    validPlacesText(state, 60),
    '',
    '候选角色：',
    candLines || '（无）',
    snippetText ? '\n相关设定：\n' + snippetText : '',
    prevSim ? '\n上轮已演过（严禁原地复读）：\n' + prevSim : '',
    summarySoFar ? '\n上一轮世界概况：' + clip(summarySoFar, 260) : '',
    '',
    '最近剧情：',
    turnText || '（无）',
  ].filter(v => v !== '').join('\n');

  return prompt.length > cfg.budget ? prompt.slice(0, cfg.budget) : prompt;
}

/** 容错取 JSON */
export function extractJson(text) {
  const raw = String(text || '');
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : raw;
  const start = body.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < body.length; i++) {
    const ch = body[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (!depth) return body.slice(start, i + 1); }
  }
  return null;
}

/** 解析精简模式推演结果 */
export function parseSimResult(text) {
  const json = extractJson(text);
  if (!json) return { events: [], summary: '', error: '没有找到 JSON' };
  let obj;
  try { obj = JSON.parse(json); } catch (e) { return { events: [], summary: '', error: 'JSON 解析失败：' + e.message }; }
  const events = Array.isArray(obj?.events) ? obj.events : [];
  return {
    events: events.map(e => ({
      who: String(e.who || '').trim(), isSecret:e.isSecret===true, visibleClue:clip(e.visibleClue||'',200),
      where: String(e.where || '').trim(),
      what: String(e.what || '').trim(),
      keywords: Array.isArray(e.keywords) ? e.keywords.map(k => String(k || '').trim()).filter(Boolean) : [],
      witnesses: Array.isArray(e.witnesses) ? e.witnesses.map(String).filter(Boolean) : [],
    })).filter(e => e.who && e.what),
    publicRipple: clip(obj?.publicRipple || '', 300),
    summary: String(obj?.summary || '').trim(),
    error: null,
  };
}

function buildExcludeNameSet(state, options = {}) {
  const rawNames = options.excludeActorNames ? [...options.excludeActorNames] : [];
  const expanded = options.worldbookDict
    ? expandExcludeAliases(options.worldbookDict, rawNames)
    : rawNames;
  const set = new Set(
    expanded.map(n => String(n || '').trim().toLowerCase()).filter(Boolean),
  );
  const idSet = new Set(options.excludeActorIds ? [...options.excludeActorIds].filter(Boolean) : []);
  if (idSet.size && Array.isArray(state?.actors)) {
    for (const a of state.actors) {
      if (!a || !idSet.has(a.id)) continue;
      if (a.name) set.add(String(a.name).trim().toLowerCase());
      for (const al of a.aliases || []) {
        if (al) set.add(String(al).trim().toLowerCase());
      }
      for (const idObj of a.identities || []) {
        if (idObj?.name) set.add(String(idObj.name).trim().toLowerCase());
      }
      if (options.worldbookDict) {
        const prof = lookupActorProfile(options.worldbookDict, a);
        if (prof?.entry) {
          set.add(String(prof.entry.name || '').trim().toLowerCase());
          for (const al of prof.entry.aliases || []) set.add(String(al || '').trim().toLowerCase());
        }
      }
    }
  }
  return set;
}

/** 校验事件：who/where 必须是已知实体；禁止主角或在场同伴；超量截断；不造实体。 */
export function vetEvents(events, state, options = {}) {
  const actorNames = new Set((state?.actors || []).map(a => a.name));
  const placeNames = new Set((state?.places || []).map(p => p.name));
  const excludedNames = buildExcludeNameSet(state, options);
  const accepted = [];
  const dropped = [];

  for (const e of events || []) {
    if (accepted.length >= MAX_EVENTS) { dropped.push({ ...e, reason: '超过事件上限' }); continue; }
    if (!actorNames.has(e.who)) { dropped.push({ ...e, reason: `未知角色：${e.who}` }); continue; }
    if (excludedNames.has(String(e.who || '').trim().toLowerCase())) {
      dropped.push({ ...e, reason: `主角或在场同伴禁推：${e.who}` });
      continue;
    }
    if (e.where && !placeNames.has(e.where)) { dropped.push({ ...e, reason: `未知地点：${e.where}` }); continue; }
    const witnesses = (e.witnesses || []).filter(n => actorNames.has(n));
    accepted.push({ ...e, witnesses: witnesses.length ? witnesses : [e.who] });
  }
  return { accepted, dropped };
}

export function recordPublicRipple(state, rippleText, floor = null, region = '') {
  const clean = clip(rippleText, 300);
  if (!state || !clean) return false;
  if (!Array.isArray(state.publicRipples)) state.publicRipples = [];
  if (state.publicRipples.some(x => x?.text === clean)) return false;
  const item = { text: clean, floor: floor ?? null, at: Date.now() };
  if (region) item.region = String(region).slice(0, 24);
  state.publicRipples.push(item);
  if (state.publicRipples.length > 8) state.publicRipples.splice(0, state.publicRipples.length - 8);
  return true;
}

const VIRTUAL_PLACE_RE = /(?:网站|内网|暗网|论坛|频道|群聊|通讯|电话|线上|网络|系统)/i;

/** 写入图谱：事实 + 认知边（精简模式直接调用，同时为后台角色同步非虚拟地点） */
export function applySimEvents(state, events, meta = {}) {
  const result = { facts: 0, grants: 0, skipped: 0 };
  if (!state) return result;
  const floor = meta.floor;
  const day = state.clock?.day ?? 0;

  for (const e of events || []) {
    let rawWhat = String(e.what || '').trim().replace(/[。！？]+$/g, '');
    const where = String(e.where || '').trim();
    const whoEsc = String(e.who || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const whereEsc = where.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (whoEsc) {
      rawWhat = rawWhat.replace(new RegExp(`^${whoEsc}(?:在${whereEsc})?\\s*`), '');
      rawWhat = rawWhat.replace(new RegExp(`([，,])\\s*${whoEsc}(?=[在将把从向于])`, 'g'), '$1');
    }
    let content;
    if (!where) content = `${e.who}${rawWhat}。`;
    else if (rawWhat.startsWith(`在${where}`)) content = `${e.who}${rawWhat}。`;
    else if (rawWhat.startsWith('在')) content = `${e.who}于${where}${rawWhat}。`;
    else content = `${e.who}在${where}${rawWhat}。`;
    if ((state.facts || []).some(f => f.content === content && f.floor === floor)) { result.skipped++; continue; }

    const fid = nextSimFactId(state);
    const whoActor = (state.actors || []).find(a => a.name === e.who);
    const placeObj = (state.places || []).find(p => p.name === e.where);
    const placeId = placeObj?.id || null;
    const isSecret = e.isSecret === true;
    const visibleClue = isSecret && typeof e.visibleClue === 'string' && e.visibleClue.trim()
      ? clip(e.visibleClue, 240)
      : null;

    state.facts.push({
      id: fid, floor: floor ?? null, day, placeId,
      content, entities: [whoActor?.id || e.who, placeId || e.where].filter(Boolean),
      keywords: buildSimKeywords(e),
      isSecret, isFalse: false, visibleClue, requiresAbilities: [],
      supersedesFactId: null, origin: 'sim',
    });
    if (whoActor) {
      if (Number.isFinite(floor)) whoActor.lastSimFloor = floor;
      if (placeId && !VIRTUAL_PLACE_RE.test(where)) whoActor.place = placeId;
    }
    result.facts++;

    for (const [idx, name] of (e.witnesses || []).entries()) {
      const actor = (state.actors || []).find(a => a.name === name);
      if (!actor) continue;
      if ((state.grants || []).some(g => g.factId === fid && g.actorId === actor.id)) continue;
      state.grants.push({
        factId: fid, actorId: actor.id,
        sourceType: idx === 0 && name === e.who ? 'ACTOR' : 'WITNESS',
        sourceNpcId: null, distortedContent: null, basisFactIds: [],
        noticedCue: null, knownAtDay: day, knownAtFloor: floor ?? null,
      });
      result.grants++;
    }
  }
  return result;
}

/** 精简模式：1 次副 API 调用推演（兼容测试与 lite 设置） */
export async function runSimulation(options = {}) {
  const {
    provider, state, chat, candidates = [], snippets = [], worldbookDict = null, summarySoFar = '',
    floor, customPrompt = '', customStoryTags = [], customExcludeTags = [], promptOnlyRegexes = [],
    worldLore = '', books = null, recentFloorCount = DEFAULT_SIM_RECENT_FLOORS, maxContextChars = DEFAULT_SIM_SAFETY_CHARS,
    excludeActorIds = [], excludeActorNames = [],
  } = options;
  if (!provider) throw new Error('缺少 provider：世界推进需要副 API');
  if (!provider.isConfigured?.()) throw new Error('副 API 未配置：世界推进已禁用（不会改用主线）');
  if (!candidates.length) return { ok: true, skipped: '没有候选角色', callsUsed: 0, events: [], summary: '' };

  const prompt = buildSimPrompt({
    state, chat, candidates, snippets, worldbookDict, summarySoFar, customPrompt,
    customStoryTags, customExcludeTags, promptOnlyRegexes, worldLore, books, recentFloorCount, maxContextChars,
  });
  const started = Date.now();
  const res = await provider.complete({ prompt, maxTokens: 3072, purpose: 'world-advance' });
  const parsed = parseSimResult(res.text);
  if (parsed.error) return { ok: false, callsUsed: 1, error: parsed.error, events: [], summary: '' };

  const vetted = vetEvents(parsed.events, state, { excludeActorIds, excludeActorNames, worldbookDict });
  const applied = applySimEvents(state, vetted.accepted, { floor });
  if (parsed.publicRipple) recordPublicRipple(state, parsed.publicRipple, floor);
  if (parsed.summary) state.worldDigest = clip(parsed.summary, 500);

  return {
    ok: true,
    callsUsed: 1,
    elapsedMs: Date.now() - started,
    promptChars: prompt.length,
    events: vetted.accepted,
    dropped: vetted.dropped,
    publicRipple: parsed.publicRipple || '',
    summary: parsed.summary,
    applied,
    model: res.model || '',
  };
}

/* ───────── 标准模式（2~3 步管线：世界导演 -> 角色演绎与传谣 -> 按需压缩整理）───────── */

function formatActiveArcs(state) {
  const arcs = activeArcs(state);
  if (!arcs.length) return '（暂无进行中的暗线）';
  return arcs.map(a =>
    `- [${a.id}] ${a.title}（阶段 ${a.stage}/${a.maxStage}）｜简介：${clip(a.summary, 60) || '无'}｜下一步伏笔：${clip(a.nextHook, 50) || '无'}`,
  ).join('\n');
}

/** Step 1：组装「世界导演」提示词 */
export function buildDirectorPrompt({
  state, chat, candidates = [], worldbookDict = null, summarySoFar = '',
  customPrompt = '', customStoryTags = [], customExcludeTags = [], promptOnlyRegexes = [],
  worldLore = '', books = null, recentFloorCount, maxContextChars,
}) {
  const cfg = resolveSimReadConfig({ recentFloorCount, maxContextChars, defaultBaseTurns: 4 });
  const turnText = recentTurns(chat, cfg.turns, { customStoryTags, customExcludeTags, promptOnlyRegexes })
    .map(t => `【${t.isUser ? '玩家' : t.name}】${clip(t.text, cfg.turnCap)}`)
    .join('\n');
  const candLines = (candidates || [])
    .map(x => `- ${describeCandidate(state, x, worldbookDict ? { worldbookDict, snippetLen: cfg.snippetLen } : undefined)}`)
    .join('\n');
  const places = validPlacesText(state, 60);
  const digest = String(state?.worldDigest || '').trim();
  const prevSim = recentSimFactsForCandidates(state, candidates, 4);
  const macroBrief = formatMacroWorldBrief(state, { maxItems: 4, maxChars: cfg.richProfileMode ? 1400 : 380 });
  const loreText = worldLore || (books && cfg.loreCap > 0 ? extractWorldLoreSummary(books, { maxChars: cfg.loreCap }) : '');
  const timeNote = state?.clock?.lastAdvance ? `\n距上次推进时间跨度：${state.clock.lastAdvance}` : '';

  const prompt = [
    DEFAULT_SIM_PROMPTS.director,
    formatCustomClause(customPrompt),
    timeNote,
    '',
    '当前活跃暗线：',
    formatActiveArcs(state),
    macroBrief ? `\n当前宏观大世界局势（大局环境联动）：\n${macroBrief}` : '',
    loreText ? `\n世界观与势力设定（0调用摘要）：\n${loreText}` : '',
    digest ? `\n世界背景纪要：${clip(digest, 360)}` : '',
    summarySoFar ? `\n上轮世界概况：${clip(summarySoFar, 300)}` : '',
    prevSim ? `\n上轮后台已演（禁止重复）：\n${prevSim}` : '',
    `\n已知地点：${places}`,
    `\n候选角色：\n${candLines || '（无）'}`,
    `\n最近剧情：\n${turnText || '（无）'}`,
  ].filter(Boolean).join('\n');

  return prompt.length > cfg.budget ? prompt.slice(0, cfg.budget) : prompt;
}

/** 解析「世界导演」结果 */
export function parseDirectorResult(text) {
  const json = extractJson(text);
  if (!json) return { arcUpdates: [], newArcs: [], actorGoals: [], profileShifts: [], focusActors: [], directorNote: '', error: '没有找到 JSON' };
  let obj;
  try { obj = JSON.parse(json); } catch (e) {
    return { arcUpdates: [], newArcs: [], actorGoals: [], profileShifts: [], focusActors: [], directorNote: '', error: 'JSON 解析失败：' + e.message };
  }
  return {
    arcUpdates: Array.isArray(obj?.arcUpdates) ? obj.arcUpdates : [],
    newArcs: Array.isArray(obj?.newArcs) ? obj.newArcs : [],
    actorGoals: Array.isArray(obj?.actorGoals) ? obj.actorGoals : [],
    profileShifts: Array.isArray(obj?.profileShifts) ? obj.profileShifts : [],
    focusActors: Array.isArray(obj?.focusActors) ? obj.focusActors.map(String).filter(Boolean) : [],
    directorNote: String(obj?.directorNote || '').trim(),
    error: null,
  };
}

function buildSpreadCandidatesText(state) {
  const facts = state?.facts || [];
  if (!facts.length) return '（无可用事实）';
  const actorMap = new Map((state.actors || []).map(a => [a.id, a.name]));
  const grantsByFact = new Map();
  for (const g of state.grants || []) {
    if (!['ACTOR', 'WITNESS', 'HEARSAY', 'INFERRED', 'RUMOR_FALSE'].includes(g.sourceType)) continue;
    if (!grantsByFact.has(g.factId)) grantsByFact.set(g.factId, []);
    const nm = actorMap.get(g.actorId);
    if (nm && !grantsByFact.get(g.factId).includes(nm)) grantsByFact.get(g.factId).push(nm);
  }
  const picked = [];
  for (let i = facts.length - 1; i >= 0 && picked.length < 12; i--) {
    const f = facts[i];
    if (!f?.id || !f.content) continue;
    const knowers = grantsByFact.get(f.id) || [];
    if (!knowers.length) continue;
    picked.push(`- [${f.id}] ${clip(f.content, 65)}（目前知情：${knowers.slice(0, 5).join('、')}）`);
  }
  return picked.length ? picked.join('\n') : '（无可用事实）';
}

/** Step 2：组装「角色演绎与传谣」提示词（已获导演要点时精简旧概况与剧情轮次，省额度去重） */
export function buildActorSimPrompt({
  state, chat, candidates = [], directorOut = {}, worldbookDict = null, summarySoFar = '',
  customPrompt = '', customStoryTags = [], customExcludeTags = [], promptOnlyRegexes = [], recentFloorCount, maxContextChars,
}) {
  const cfg = resolveSimReadConfig({ recentFloorCount, maxContextChars, defaultBaseTurns: 2 });
  const turnText = recentTurns(chat, cfg.turns, { customStoryTags, customExcludeTags, promptOnlyRegexes })
    .map(t => `【${t.isUser ? '玩家' : t.name}】${clip(t.text, cfg.turnCap)}`)
    .join('\n');
  const focusSet = new Set(Array.isArray(directorOut?.focusActors) ? directorOut.focusActors : []);
  const ordered = [...(candidates || [])].sort((a, b) => {
    const fa = focusSet.has(a.actor.name) ? 1 : 0;
    const fb = focusSet.has(b.actor.name) ? 1 : 0;
    return fb - fa;
  });
  const candLines = ordered.map(x => `- ${describeCandidate(state, x, worldbookDict ? { worldbookDict, snippetLen: cfg.snippetLen } : undefined)}`).join('\n');
  const places = validPlacesText(state, 60);
  const prevSim = recentSimFactsForCandidates(state, ordered, 4);
  const macroBrief = formatMacroWorldBrief(state, { maxItems: 4, maxChars: cfg.richProfileMode ? 1200 : 340 });

  const prompt = [
    DEFAULT_SIM_PROMPTS.actorSim,
    formatCustomClause(customPrompt),
    '',
    directorOut?.directorNote ? `导演调度要点：${clip(directorOut.directorNote, 260)}` : (summarySoFar ? `上一轮概况：${clip(summarySoFar, 220)}` : ''),
    '当前活跃暗线：',
    formatActiveArcs(state),
    macroBrief ? `\n当前宏观大世界局势：\n${macroBrief}` : '',
    prevSim ? `\n上轮后台已演（严禁复读，必须顺接下一步）：\n${prevSim}` : '',
    `\n已知地点：${places}`,
    `\n候选角色：\n${candLines || '（无）'}`,
    `\n现有可传播事实：\n${buildSpreadCandidatesText(state)}`,
    `\n最近剧情：\n${turnText || '（无）'}`,
  ].filter(Boolean).join('\n');

  return prompt.length > cfg.budget ? prompt.slice(0, cfg.budget) : prompt;
}

/** 解析 Step 2「角色演绎与传谣」结果 */
export function parseActorSimResult(text) {
  const json = extractJson(text);
  if (!json) return { events: [], moves: [], spreads: [], summary: '', error: '没有找到 JSON' };
  let obj;
  try { obj = JSON.parse(json); } catch (e) {
    return { events: [], moves: [], spreads: [], summary: '', error: 'JSON 解析失败：' + e.message };
  }
  const events = (Array.isArray(obj?.events) ? obj.events : []).map(e => ({
    who: String(e?.who || '').trim(),
    where: String(e?.where || '').trim(),
    what: String(e?.what || '').trim(),
    keywords: Array.isArray(e?.keywords) ? e.keywords.map(k => String(k || '').trim()).filter(Boolean) : [],
    witnesses: Array.isArray(e?.witnesses) ? e.witnesses.map(String).filter(Boolean) : [],
    isSecret: e?.isSecret === true,
    visibleClue: typeof e?.visibleClue === 'string' ? clip(e.visibleClue, 240) : '',
  })).filter(e => e.who && e.what);

  const moves = (Array.isArray(obj?.moves) ? obj.moves : []).map(m => ({
    who: String(m?.who || '').trim(),
    to: String(m?.to || '').trim(),
  })).filter(m => m.who && m.to);

  const spreads = (Array.isArray(obj?.spreads) ? obj.spreads : []).map(sp => ({
    from: String(sp?.from || '').trim(),
    to: String(sp?.to || '').trim(),
    factId: String(sp?.factId || '').trim(),
    mode: String(sp?.mode || 'HEARSAY').trim().toUpperCase(),
    distortedContent: typeof sp?.distortedContent === 'string' ? clip(sp.distortedContent, 200) : '',
  })).filter(sp => sp.from && sp.to && sp.factId);

  return {
    events,
    moves,
    spreads,
    publicRipple: clip(obj?.publicRipple || '', 300),
    summary: String(obj?.summary || '').trim(),
    error: null,
  };
}

/** 硬校验 Step 2 结果：实体不新建 + 禁推主角与在场同伴 + 传谣必须过 visibleFactIds 硬知情检查 */
export function vetActorSimResult(parsed, state, options = {}) {
  const ev = vetEvents(parsed?.events || [], state, options);
  const actorMap = new Map((state?.actors || []).map(a => [a.name, a]));
  const placeMap = new Map((state?.places || []).map(p => [p.name, p]));
  const factSet = new Set((state?.facts || []).map(f => f.id));
  const excludedNames = buildExcludeNameSet(state, options);

  const moves = [];
  const droppedMoves = [];
  for (const m of parsed?.moves || []) {
    if (moves.length >= MAX_MOVES) { droppedMoves.push({ ...m, reason: '超过移动上限' }); continue; }
    if (!actorMap.has(m.who)) { droppedMoves.push({ ...m, reason: `未知角色：${m.who}` }); continue; }
    if (excludedNames.has(String(m.who || '').trim().toLowerCase())) {
      droppedMoves.push({ ...m, reason: `主角或在场同伴禁推移动：${m.who}` });
      continue;
    }
    if (!placeMap.has(m.to)) { droppedMoves.push({ ...m, reason: `未知地点：${m.to}` }); continue; }
    moves.push(m);
  }

  const spreads = [];
  const droppedSpreads = [];
  const visCache = new Map();
  const getVis = id => {
    if (!visCache.has(id)) visCache.set(id, visibleFactIds(state, id));
    return visCache.get(id);
  };

  for (const sp of parsed?.spreads || []) {
    if (spreads.length >= MAX_SPREADS) { droppedSpreads.push({ ...sp, reason: '超过传谣上限' }); continue; }
    const fromActor = actorMap.get(sp.from);
    const toActor = actorMap.get(sp.to);
    if (!fromActor) { droppedSpreads.push({ ...sp, reason: `未知传播者：${sp.from}` }); continue; }
    if (!toActor) { droppedSpreads.push({ ...sp, reason: `未知接收者：${sp.to}` }); continue; }
    if (fromActor.id === toActor.id) { droppedSpreads.push({ ...sp, reason: '不能自己传给自己' }); continue; }
    if (!factSet.has(sp.factId)) { droppedSpreads.push({ ...sp, reason: `未知事实：${sp.factId}` }); continue; }
    if (!getVis(fromActor.id).has(sp.factId)) {
      droppedSpreads.push({ ...sp, reason: `传播者不知情：${sp.from} 未获知 ${sp.factId}` });
      continue;
    }
    spreads.push({
      ...sp,
      fromId: fromActor.id,
      toId: toActor.id,
      mode: sp.mode === 'RUMOR_FALSE' ? 'RUMOR_FALSE' : 'HEARSAY',
    });
  }

  return {
    events: ev.accepted,
    droppedEvents: ev.dropped,
    moves,
    droppedMoves,
    spreads,
    droppedSpreads,
  };
}

/** 将 Step 2 已核验结果写入图谱（位置移动 + 后台事实 + 传谣认知边） */
export function applyActorSimResult(state, vetted, meta = {}) {
  const result = { facts: 0, grants: 0, moves: 0, spreads: 0, skipped: 0 };
  if (!state || !vetted) return result;
  const floor = meta.floor ?? null;
  const day = state.clock?.day ?? 0;

  for (const m of vetted.moves || []) {
    const actor = (state.actors || []).find(a => a.name === m.who);
    const place = (state.places || []).find(p => p.name === m.to);
    if (!actor || !place) continue;
    if (actor.place !== place.id) {
      actor.place = place.id;
      result.moves++;
    }
  }

  const evStat = applySimEvents(state, vetted.events || [], { floor });
  result.facts += evStat.facts;
  result.grants += evStat.grants;
  result.skipped += evStat.skipped;

  for (const sp of vetted.spreads || []) {
    if ((state.grants || []).some(g => g.factId === sp.factId && g.actorId === sp.toId)) {
      result.skipped++;
      continue;
    }
    state.grants.push({
      factId: sp.factId,
      actorId: sp.toId,
      sourceType: sp.mode === 'RUMOR_FALSE' ? 'RUMOR_FALSE' : 'HEARSAY',
      sourceNpcId: sp.fromId,
      distortedContent: sp.distortedContent || null,
      basisFactIds: [],
      noticedCue: null,
      knownAtDay: day,
      knownAtFloor: floor,
    });
    result.spreads++;
    result.grants++;
  }

  return result;
}

/** Step 3：组装「整理压缩官」提示词（仅在积压过多或暗线需归档时调用） */
export function buildCompactPrompt({ state }) {
  const arcsText = ensureArcs(state).map(a =>
    `- [${a.id}]（${a.status} ${a.stage}/${a.maxStage}）${a.title}｜摘要：${a.summary || '无'}｜伏笔：${a.nextHook || '无'}`,
  ).join('\n') || '（无）';

  const recentSimFacts = (state?.facts || [])
    .filter(f => f.origin === 'sim')
    .slice(-25)
    .map(f => `- ${clip(f.content, 80)}`)
    .join('\n') || '（无）';

  const prompt = [
    DEFAULT_SIM_PROMPTS.compactor,
    '',
    state?.worldDigest ? `既有世界纪要：${clip(state.worldDigest, 220)}` : '',
    `\n全部暗线：\n${arcsText}`,
    `\n近期后台事件：\n${recentSimFacts}`,
  ].filter(Boolean).join('\n');

  return prompt.length > MAX_CONTEXT_CHARS ? prompt.slice(0, MAX_CONTEXT_CHARS) : prompt;
}

/** 解析 Step 3「整理压缩官」结果 */
export function parseCompactResult(text) {
  const json = extractJson(text);
  if (!json) return { worldDigest: '', arcSummaries: [], error: '没有找到 JSON' };
  let obj;
  try { obj = JSON.parse(json); } catch (e) {
    return { worldDigest: '', arcSummaries: [], error: 'JSON 解析失败：' + e.message };
  }
  return {
    worldDigest: String(obj?.worldDigest || '').trim(),
    arcSummaries: Array.isArray(obj?.arcSummaries) ? obj.arcSummaries : [],
    error: null,
  };
}

/**
 * 标准模式总编排：Step 1 世界导演 -> Step 2 角色演绎与传谣 -> 按需 Step 3 整理压缩。
 * options: { provider, state, chat, candidates, summarySoFar, floor, budgetRemaining }
 */
export async function runWorldPipeline(options = {}) {
  const {
    provider, state, chat = [], candidates = [], worldbookDict = null,
    summarySoFar = '', floor = null, budgetRemaining = Infinity, customPrompt = '',
    customStoryTags = [], customExcludeTags = [], promptOnlyRegexes = [],
    worldLore = '', books = null, recentFloorCount = DEFAULT_SIM_RECENT_FLOORS, maxContextChars = DEFAULT_SIM_SAFETY_CHARS,
    excludeActorIds = [], excludeActorNames = [],
  } = options;

  if (!provider) throw new Error('缺少 provider：世界推进需要副 API');
  if (!provider.isConfigured?.()) throw new Error('副 API 未配置：世界推进已禁用（不会改用主线）');
  if (!candidates.length) {
    return { ok: true, skipped: '没有候选角色', callsUsed: 0, steps: [], events: [], dropped: [], moves: [], spreads: [], summary: '' };
  }
  if (budgetRemaining < 1) {
    return { ok: false, error: '今日副 API 额度不足', callsUsed: 0, steps: [], events: [], dropped: [], moves: [], spreads: [], summary: '' };
  }

  ensureArcs(state);
  const started = Date.now();
  let callsUsed = 0;
  const steps = [];
  let lastModel = '';

  // Step 1：世界导演
  const dirPrompt = buildDirectorPrompt({
    state, chat, candidates, worldbookDict, summarySoFar, customPrompt,
    customStoryTags, customExcludeTags, promptOnlyRegexes, worldLore, books, recentFloorCount, maxContextChars,
  });
  const res1 = await provider.complete({ prompt: dirPrompt, maxTokens: 3072, purpose: 'world-director' });
  callsUsed++;
  lastModel = res1.model || '';
  const dirParsed = parseDirectorResult(res1.text);
  if (dirParsed.error) {
    return {
      ok: false,
      callsUsed,
      steps: ['director:fail'],
      error: '导演步骤解析失败：' + dirParsed.error,
      elapsedMs: Date.now() - started,
      events: [], dropped: [], moves: [], spreads: [],
      summary: '',
      model: lastModel,
    };
  }
  steps.push('director:ok');
  const arcsChanged = applyDirectorUpdates(state, dirParsed, { floor });
  applyProfileShifts(state, dirParsed.profileShifts, { floor });

  const chosen = candidates.filter(x => dirParsed.focusActors.includes(x.actor.name));
  if (provider.meter) provider.meter.run.selected = chosen.length;
  if (!chosen.length) return {ok:true, skipped:'导演未选出需要行动的角色', callsUsed, steps, arcsChanged,
    events:[], dropped:[], moves:[], spreads:[], cast:[], summary:dirParsed.directorNote || summarySoFar, model:lastModel};

  // 预算仅够 1 次时安全收尾
  if (budgetRemaining - callsUsed < 1) {
    steps.push('actor-sim:budget-skip');
    return {
      ok: true,
      callsUsed,
      steps,
      elapsedMs: Date.now() - started,
      events: [], dropped: [], moves: [], spreads: [],
      arcsChanged,
      compacted: null,
      summary: dirParsed.directorNote || summarySoFar,
      applied: { facts: 0, grants: 0, moves: 0, spreads: 0, skipped: 0 },
      model: lastModel,
    };
  }

  // Step 2：角色演绎与传谣
  const simPrompt = buildActorSimPrompt({
    state, chat, candidates:chosen, directorOut: dirParsed, worldbookDict, summarySoFar,
    customPrompt, customStoryTags, customExcludeTags, promptOnlyRegexes, recentFloorCount, maxContextChars,
  });
  let res2;
  try {
    res2 = await provider.complete({ prompt: simPrompt, maxTokens: 3072, purpose: 'world-actor-sim' });
  } catch (err) {
    err.callsUsed = callsUsed;
    throw err;
  }
  callsUsed++;
  if (res2.model) lastModel = res2.model;
  const simParsed = parseActorSimResult(res2.text);
  if (simParsed.error) {
    return {
      ok: false,
      callsUsed,
      steps: [...steps, 'actor-sim:fail'],
      error: '演绎步骤解析失败：' + simParsed.error,
      elapsedMs: Date.now() - started,
      events: [], dropped: [], moves: [], spreads: [],
      arcsChanged,
      summary: dirParsed.directorNote || '',
      model: lastModel,
    };
  }
  steps.push('actor-sim:ok');
  const vetted = vetActorSimResult(simParsed, state, { excludeActorIds, excludeActorNames, worldbookDict });
  const applied = applyActorSimResult(state, vetted, { floor });
  if (simParsed.publicRipple) recordPublicRipple(state, simParsed.publicRipple, floor);

  // Step 3：整理压缩官（仅在触发压缩阈值且今日预算允许时执行）
  let compacted = null;
  if (needsCompaction(state) && (budgetRemaining - callsUsed) >= 1) {
    try {
      const compactPrompt = buildCompactPrompt({ state });
      const res3 = await provider.complete({ prompt: compactPrompt, maxTokens: 1600, purpose: 'world-compactor' });
      callsUsed++;
      if (res3.model) lastModel = res3.model;
      const compactParsed = parseCompactResult(res3.text);
      if (!compactParsed.error) {
        compacted = applyCompaction(state, compactParsed);
        steps.push('compactor:ok');
      } else {
        steps.push('compactor:fail');
      }
    } catch {
      steps.push('compactor:error');
    }
  }

  const outSummary = simParsed.summary || dirParsed.directorNote || summarySoFar;
  if (!compacted && (simParsed.summary || dirParsed.directorNote)) {
    state.worldDigest = clip(simParsed.summary || dirParsed.directorNote, 500);
  }

  return {
    ok: true,
    callsUsed,
    steps,
    elapsedMs: Date.now() - started,
    events: vetted.events,
    dropped: [...vetted.droppedEvents, ...vetted.droppedMoves, ...vetted.droppedSpreads],
    moves: vetted.moves,
    spreads: vetted.spreads,
    arcsChanged,
    compacted,
    publicRipple: simParsed.publicRipple || '',
    summary: outSummary,
    applied,
    model: lastModel,
  };
}

/* ───────── 深度剧场模式（总导演 1 + N 位角色独立知情视角 N + 合流汇总官 1）───────── */

function clampInt(val, min, max, fallback) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/** 阶段 1：组装深度剧场「总导演」提示词 */
export function buildDeepDirectorPrompt({
  state, chat = [], candidates = [], worldbookDict = null,
  targetActors = 3, summarySoFar = '', customPrompt = '', customStoryTags = [],
  customExcludeTags = [], promptOnlyRegexes = [], worldLore = '', books = null, recentFloorCount, maxContextChars,
}) {
  const cfg = resolveSimReadConfig({ recentFloorCount, maxContextChars, defaultBaseTurns: 4 });
  const turnText = recentTurns(chat, cfg.turns, { customStoryTags, customExcludeTags, promptOnlyRegexes })
    .map(t => `【${t.isUser ? '玩家' : t.name}】${clip(t.text, cfg.turnCap)}`)
    .join('\n');
  const candLines = (candidates || [])
    .map(x => `- ${describeCandidate(state, x, worldbookDict ? { worldbookDict, snippetLen: cfg.snippetLen } : undefined)}`)
    .join('\n');
  const places = validPlacesText(state, 60);
  const digest = String(state?.worldDigest || '').trim();
  const prevSim = recentSimFactsForCandidates(state, candidates, 5);
  const macroBrief = formatMacroWorldBrief(state, { maxItems: 4, maxChars: cfg.richProfileMode ? 1600 : 400 });
  const loreText = worldLore || (books && cfg.loreCap > 0 ? extractWorldLoreSummary(books, { maxChars: cfg.loreCap }) : '');
  const timeNote = state?.clock?.lastAdvance ? `\n距上次推进时间跨度：${state.clock.lastAdvance}` : '';

  const prompt = [
    DEFAULT_SIM_PROMPTS.deepDirector,
    `\n本轮最多选择 ${targetActors} 位离线角色，可少选或不选。`,
    formatCustomClause(customPrompt),
    timeNote,
    '',
    '当前活跃暗线：',
    formatActiveArcs(state),
    macroBrief ? `\n当前宏观大世界局势（用于统筹背景与大局冲突）：\n${macroBrief}` : '',
    loreText ? `\n世界观与势力设定（0调用摘要）：\n${loreText}` : '',
    digest ? `\n世界背景纪要：${clip(digest, 360)}` : '',
    summarySoFar ? `\n上轮世界概况：${clip(summarySoFar, 300)}` : '',
    prevSim ? `\n上轮后台已演（禁止点名复读，必须给新切入点）：\n${prevSim}` : '',
    `\n已知地点：${places}`,
    `\n候选离线角色（已自动排除主角与在场同伴）：\n${candLines || '（无）'}`,
    `\n最近主线剧情：\n${turnText || '（无）'}`,
  ].filter(Boolean).join('\n');

  return prompt.length > cfg.budget ? prompt.slice(0, cfg.budget) : prompt;
}

/** 解析深度剧场「总导演」结果 */
export function parseDeepDirectorResult(text) {
  const json = extractJson(text);
  if (!json) return { cast: [], interactions: [], arcUpdates: [], newArcs: [], actorGoals: [], profileShifts: [], directorNote: '', error: '没有找到 JSON' };
  let obj;
  try { obj = JSON.parse(json); } catch (e) {
    return { cast: [], interactions: [], arcUpdates: [], newArcs: [], actorGoals: [], profileShifts: [], directorNote: '', error: 'JSON 解析失败：' + e.message };
  }
  const cast = (Array.isArray(obj?.cast) ? obj.cast : [])
    .map(item => ({
      who: String(item?.who || '').trim(),
      hook: clip(item?.hook || '', 300),
      placeHint: String(item?.placeHint || '').trim(),
    }))
    .filter(x => x.who);
  const interactions = (Array.isArray(obj?.interactions) ? obj.interactions : [])
    .slice(0, 2)
    .map(it => ({
      from: String(it?.from || '').trim(),
      to: String(it?.to || '').trim(),
      channel: String(it?.channel || '').toLowerCase() === 'message' ? 'message' : 'in_person',
      topic: clip(it?.topic || '', 120),
    }))
    .filter(it => it.from && it.to && it.from !== it.to);
  return {
    cast,
    interactions,
    arcUpdates: Array.isArray(obj?.arcUpdates) ? obj.arcUpdates : [],
    newArcs: Array.isArray(obj?.newArcs) ? obj.newArcs : [],
    actorGoals: Array.isArray(obj?.actorGoals) ? obj.actorGoals : [],
    profileShifts: Array.isArray(obj?.profileShifts) ? obj.profileShifts : [],
    directorNote: String(obj?.directorNote || '').trim(),
    error: null,
  };
}

/**
 * 校验导演安排的互动路线并做空间可行性检查：
 * 若两名角色不在同地/同大区，则强行把 'in_person' 降级为 'message'（隔空传讯），杜绝瞬移碰面。
 */
export function vetInteractions(interactions = [], state = {}, options = {}) {
  const actorsByName = new Map((state?.actors || []).map(a => [a.name, a]));
  const placeMap = new Map((state?.places || []).map(p => [p.id, p]));
  const excluded = buildExcludeNameSet(state, options);
  const out = [];

  for (const it of (Array.isArray(interactions) ? interactions : []).slice(0, 2)) {
    const fromA = actorsByName.get(it?.from);
    const toA = actorsByName.get(it?.to);
    if (!fromA || !toA || fromA.id === toA.id) continue;
    if (excluded.has(fromA.name.toLowerCase()) || excluded.has(toA.name.toLowerCase())) continue;

    let channel = it.channel === 'message' ? 'message' : 'in_person';
    let downgraded = false;
    if (channel === 'in_person') {
      const p1 = fromA.place ? placeMap.get(fromA.place) : null;
      const p2 = toA.place ? placeMap.get(toA.place) : null;
      const samePlace = Boolean(p1 && p2 && p1.id === p2.id);
      const r1 = p1 ? extractRegionName(p1.name) : '';
      const r2 = p2 ? extractRegionName(p2.name) : '';
      const sameRegion = Boolean(r1 && r2 && r1 === r2);
      if (!samePlace && !sameRegion) {
        channel = 'message';
        downgraded = true;
      }
    }
    out.push({
      from: fromA.name,
      to: toA.name,
      channel,
      downgraded,
      topic: clip(it.topic || '', 45),
    });
  }
  return out;
}

function orderCastByInteractions(castQueue = [], vettedInteractions = []) {
  if (!vettedInteractions.length || castQueue.length <= 1) return castQueue;
  const inQueue = new Set(castQueue.map(x => x.actor.name));
  const preds = new Map();
  for (const x of castQueue) preds.set(x.actor.name, new Set());
  for (const it of vettedInteractions) {
    if (inQueue.has(it.from) && inQueue.has(it.to) && it.from !== it.to) {
      preds.get(it.to).add(it.from);
    }
  }
  const ordered = [];
  const remaining = [...castQueue];
  while (remaining.length) {
    const idx = remaining.findIndex(x => preds.get(x.actor.name).size === 0);
    const pickIdx = idx >= 0 ? idx : 0; // 成环时按原排序破环
    const [chosen] = remaining.splice(pickIdx, 1);
    ordered.push(chosen);
    for (const s of preds.values()) s.delete(chosen.actor.name);
  }
  return ordered;
}

/** 清理过期或主角已实际见到的角色入场预备队列 */
export function pruneStaleEntryCues(state, { presentActorIds = [], floor = null } = {}) {
  if (!state || !Array.isArray(state.entryCues)) return 0;
  const presentSet = new Set(presentActorIds || []);
  const before = state.entryCues.length;
  state.entryCues = state.entryCues.filter(cue => {
    if (!cue?.actorName || !cue?.intent) return false;
    if (cue.actorId && presentSet.has(cue.actorId)) return false;
    if (Number.isFinite(floor) && Number.isFinite(cue.floor) && (floor - cue.floor) > ENTRY_CUE_TTL_FLOORS) {
      return false;
    }
    return true;
  });
  return before - state.entryCues.length;
}

/** 记录或更新待汇入主线的角色主动接近信号（上限 MAX_ENTRY_CUES = 2） */
export function recordEntryCue(state, { actorId = '', actorName = '', intent = '', channel = '', urgency = 'medium', floor = 0 } = {}) {
  if (!state || !actorName || !intent) return false;
  if (!Array.isArray(state.entryCues)) state.entryCues = [];
  const cleanIntent = clip(intent, 70);
  if (!cleanIntent) return false;
  const cleanChannel = clip(channel || '动向', 20);
  const urg = ['high', 'medium', 'low'].includes(String(urgency || '').toLowerCase())
    ? String(urgency).toLowerCase()
    : 'medium';

  const existingIdx = state.entryCues.findIndex(c =>
    (actorId && c.actorId === actorId) || c.actorName === actorName,
  );
  const entry = {
    actorId: String(actorId || ''),
    actorName: String(actorName),
    intent: cleanIntent,
    channel: cleanChannel,
    urgency: urg,
    floor: Number(floor) || 0,
  };
  if (existingIdx >= 0) {
    state.entryCues[existingIdx] = entry;
  } else {
    state.entryCues.push(entry);
    if (state.entryCues.length > MAX_ENTRY_CUES) {
      state.entryCues = state.entryCues.slice(-MAX_ENTRY_CUES);
    }
  }
  return true;
}

/** 阶段 2：为单一角色组装「物理防全知」独立视角演绎提示词 */
export function buildDeepActorPrompt({
  state, actor, castItem = {}, worldbookDict = null,
  eventsPerActor = 1, customPrompt = '', directorNote = '',
  incomingContacts = [], outgoingContacts = [], maxContextChars,
}) {
  if (!state || !actor) return '';
  const cfg = resolveSimReadConfig({ recentFloorCount: DEFAULT_SIM_RECENT_FLOORS, maxContextChars });
  const visIds = visibleFactIds(state, actor.id);
  const placeMap = new Map((state.places || []).map(p => [p.id, p.name]));
  const grantMap = new Map();
  for (const g of state.grants || []) {
    if (g?.actorId === actor.id && !grantMap.has(g.factId)) {
      grantMap.set(g.factId, g);
    }
  }

  // 严格只取出「该角色本人可见」的近期记忆，若是传谣/误判只给扭曲文本
  const ownMemories = [];
  const spreadable = [];
  const prevSimSelf = [];
  const facts = state.facts || [];
  const memLimit = 16;
  for (let i = facts.length - 1; i >= 0 && ownMemories.length < memLimit; i--) {
    const f = facts[i];
    if (!f?.id || !visIds.has(f.id)) continue;
    const g = grantMap.get(f.id);
    const displayText = ((g?.sourceType === 'HEARSAY' || g?.sourceType === 'RUMOR_FALSE') && g.distortedContent)
      ? g.distortedContent
      : f.content;
    const pName = f.placeId ? placeMap.get(f.placeId) : '';
    const line = `- [${f.id}]${pName ? `(${pName})` : ''} ${clip(displayText, 300)}`;
    ownMemories.push(line);
    if (spreadable.length < 6) spreadable.push(line);
    if (f.origin === 'sim' && f.entities?.[0] === actor.id && prevSimSelf.length < 3) {
      prevSimSelf.push(`- ${clip(f.content, 200)}`);
    }
  }

  const prof = worldbookDict ? lookupActorProfile(worldbookDict, actor) : null;
  const profileText = prof?.richProfile || prof?.snippet || '';
  const curPlace = actor.place ? (placeMap.get(actor.place) || '未知') : '未知';
  const placesText = validPlacesText(state, 50);
  const otherActorsText = (state.actors || [])
    .filter(a => a && a.alive !== false && a.id !== actor.id)
    .slice(0, 35)
    .map(a => a.name)
    .join('、') || '（无）';

  const myArcs = activeArcs(state)
    .filter(arc => Array.isArray(arc.actors) && arc.actors.includes(actor.id))
    .map(arc => `- ${arc.title}（${arc.stage}/${arc.maxStage}）：${clip(arc.nextHook || arc.summary, 180)}`)
    .join('\n');

  const macroBrief = formatMacroWorldBrief(state, { maxItems: 4, maxChars: 1400 });
  const incomingText = (incomingContacts || [])
    .map(c => `- [来自 ${c.from}（${c.channel === 'in_person' ? '现场交涉' : '来讯'}）] ${c.text}`)
    .join('\n');
  const outgoingText = (outgoingContacts || [])
    .map(c => `- 对象「${c.to}」｜方式：${c.channel === 'in_person' ? '当面接触' : '远程传讯'}${c.topic ? `｜议题：${c.topic}` : ''}`)
    .join('\n');

  const idList = Array.isArray(actor.identities) && actor.identities.length > 1
    ? actor.identities.map(x => {
        const tag = x.isPublic !== false
          ? '公开身份'
          : `秘密马甲(仅:${(x.knownBy || []).map(k => (state.actors || []).find(a => a.id === k)?.name || k).filter(Boolean).join('、') || '本人'}知晓)`;
        return `- ${x.name} [${tag}]${actor.activeIdentity === x.name ? ' ← 当前对外激活' : ''}`;
      }).join('\n')
    : '';
  const recentFlags = formatRecentActorFlags(state, actor.name, 5);
  const timeNote = state?.clock?.lastAdvance ? `｜时间跨度：${state.clock.lastAdvance}` : '';

  const prompt = [
    DEFAULT_SIM_PROMPTS.deepActor,
    `\n你的角色名：${actor.name}${(actor.aliases || []).length ? `（别名：${actor.aliases.slice(0, 4).join('、')}）` : ''}`,
    `当前所在地：${curPlace}${actor.faction ? `｜所属势力：${actor.faction}` : ''}${actor.goal ? `｜当前目标：${actor.goal}` : ''}${timeNote}`,
    idList ? `\n【你的多面身份与知情边界（你的记忆在全部身份间完全互通，但绝不可对不知情者主动说破秘密马甲关系）】\n${idList}` : '',
    actor.dynamicProfile ? `\n【你当前的性格状态与成长演进（最高优先，若与早期背景冲突一律以此为准）】\n${actor.dynamicProfile}` : '',
    recentFlags ? `\n【近期人际态度与关系变化】\n${recentFlags}` : '',
    profileText ? `\n【早期初始背景参考（仅作早期底色，优先级低于上述动态成长与最新剧情）】\n${profileText}` : '',
    `\n【本轮可产出的事件上限】：${eventsPerActor} 条（仅记录有依据的变化，允许零条）`,
    castItem?.hook ? `【当前客观局势切入点】${castItem.hook}${castItem.placeHint ? `（相关地点：${castItem.placeHint}）` : ''}` : '',
    incomingText ? `\n【刚刚发生与你相关的现场交涉/来讯（仅含非机密内容）】\n${incomingText}` : '',
    outgoingText ? `\n【本轮需接触/回应的对象（可用 messageTo 表达）】\n${outgoingText}` : '',
    directorNote ? `【环境气氛参考】${clip(directorNote, 260)}` : '',
    macroBrief ? `\n【你能感受到的大世界风向】\n${macroBrief}` : '',
    myArcs ? `\n【你正在参与的暗线】\n${myArcs}` : '',
    prevSimSelf.length ? `\n【你上轮已演过的事（严禁重复或原地打转）】\n${prevSimSelf.join('\n')}` : '',
    `\n【你本人真正知道的近期记忆（未在此列表的他人秘密你一概不知）】\n${ownMemories.join('\n') || '（暂无额外记忆）'}`,
    spreadable.length ? `\n【你本人可向他人转述的 factId】\n${spreadable.join('\n')}` : '',
    formatCustomClause(customPrompt),
    `\n已知地点表：${placesText}`,
    `已知其他角色（传谣/同场见证人/传讯对象仅限此表或你本人）：${otherActorsText}`,
  ].filter(Boolean).join('\n');

  return prompt.length > cfg.budget ? prompt.slice(0, cfg.budget) : prompt;
}

/** 解析单角色独立演绎结果 */
export function parseDeepActorResult(text, actorName) {
  const json = extractJson(text);
  if (!json) return { events: [], moveTo: '', goal: '', profileShift: '', spreads: [], messageTo: [], approachCue: null, rippleHint: '', error: '没有找到 JSON' };
  let obj;
  try { obj = JSON.parse(json); } catch (e) {
    return { events: [], moveTo: '', goal: '', profileShift: '', spreads: [], messageTo: [], approachCue: null, rippleHint: '', error: 'JSON 解析失败：' + e.message };
  }
  const events = (Array.isArray(obj?.events) ? obj.events : []).map(e => ({
    who: actorName,
    where: String(e?.where || '').trim(),
    what: String(e?.what || '').trim(),
    keywords: Array.isArray(e?.keywords) ? e.keywords.map(k => String(k || '').trim()).filter(Boolean) : [],
    witnesses: Array.isArray(e?.witnesses) ? e.witnesses.map(String).filter(Boolean) : [actorName],
    isSecret: e?.isSecret === true,
    visibleClue: typeof e?.visibleClue === 'string' ? clip(e.visibleClue, 240) : '',
  })).filter(e => e.what);

  const spreads = (Array.isArray(obj?.spreads) ? obj.spreads : []).map(sp => ({
    from: actorName,
    to: String(sp?.to || '').trim(),
    factId: String(sp?.factId || '').trim(),
    mode: String(sp?.mode || 'HEARSAY').trim().toUpperCase(),
    distortedContent: typeof sp?.distortedContent === 'string' ? clip(sp.distortedContent, 200) : '',
  })).filter(sp => sp.to && sp.factId);

  const messageTo = (Array.isArray(obj?.messageTo) ? obj.messageTo : [])
    .slice(0, 2)
    .map(m => ({
      to: String(m?.to || '').trim(),
      content: clip(m?.content || '', 300),
    }))
    .filter(m => m.to && m.content);

  let approachCue = null;
  if (obj?.approachCue && typeof obj.approachCue === 'object') {
    const intent = clip(obj.approachCue.intent || obj.approachCue.reason || '', 220);
    if (intent) {
      approachCue = {
        intent,
        channel: clip(obj.approachCue.channel || '动向', 24),
        urgency: ['high', 'medium', 'low'].includes(String(obj.approachCue.urgency || '').toLowerCase())
          ? String(obj.approachCue.urgency).toLowerCase()
          : 'medium',
      };
    }
  }

  return {
    events,
    moveTo: String(obj?.moveTo || '').trim(),
    goal: clip(obj?.goal || '', 140),
    profileShift: clip(obj?.profileShift || '', MAX_DYNAMIC_PROFILE_CHARS),
    spreads,
    messageTo,
    approachCue,
    rippleHint: clip(obj?.rippleHint || '', 300),
    error: null,
  };
}

/** 阶段 3：组装深度剧场「合流汇总官」提示词 */
export function buildDeepSynthPrompt({ state, directorNote = '', actorOutcomes = [], summarySoFar = '' }) {
  const outcomeLines = (actorOutcomes || []).map(o => {
    const bits = [`【${o.actorName}】`];
    if (o.moveTo) bits.push(`移动→${o.moveTo}`);
    if (o.goal) bits.push(`新目标=${o.goal}`);
    for (const e of o.events || []) {
      const sec = e.isSecret ? `[暗中${e.visibleClue ? `·外界可察痕迹:${e.visibleClue}` : ''}]` : '[公开]';
      bits.push(`${e.where ? `@${e.where} ` : ''}${e.what}${sec}`);
    }
    if (o.rippleHint) bits.push(`风声线索=${o.rippleHint}`);
    return `- ${bits.join('；')}`;
  }).join('\n');

  const prompt = [
    DEFAULT_SIM_PROMPTS.deepSynth,
    '',
    '当前活跃暗线：',
    formatActiveArcs(state),
    directorNote ? `\n导演开场基调：${clip(directorNote, 260)}` : '',
    summarySoFar ? `上一轮概况：${clip(summarySoFar, 260)}` : '',
    `\n本轮各角色独立演绎实况：\n${outcomeLines || '（本轮无有效角色产出）'}`,
  ].filter(Boolean).join('\n');

  return prompt.length > 16000 ? prompt.slice(0, 16000) : prompt;
}

/** 解析「合流汇总官」结果 */
export function parseDeepSynthResult(text) {
  const json = extractJson(text);
  if (!json) return { arcUpdates: [], newArcs: [], publicRipples: [], summary: '', error: '没有找到 JSON' };
  let obj;
  try { obj = JSON.parse(json); } catch (e) {
    return { arcUpdates: [], newArcs: [], publicRipples: [], summary: '', error: 'JSON 解析失败：' + e.message };
  }
  const ripples = (Array.isArray(obj?.publicRipples) ? obj.publicRipples : [])
    .map(r => clip(r, 300))
    .filter(Boolean)
    .slice(0, 3);
  return {
    arcUpdates: Array.isArray(obj?.arcUpdates) ? obj.arcUpdates : [],
    newArcs: Array.isArray(obj?.newArcs) ? obj.newArcs : [],
    publicRipples: ripples,
    summary: clip(obj?.summary || '', 800),
    error: null,
  };
}

/**
 * 深度剧场模式总编排：总导演(1) -> N 位角色独立知情视角(N) -> 合流汇总官(1)。
 * 严格额度兜底：余量不足 3 次时自动优雅降级为标准档；余量 < 2+N 时按余量收紧本轮人数。
 */
export async function runDeepWorldPipeline(options = {}) {
  const {
    provider, state, chat = [], candidates = [], worldbookDict = null,
    targetActors = 3, eventsPerActor = 1, allowWarmup = false, focusPlaceName = '',
    summarySoFar = '', floor = null, budgetRemaining = Infinity, customPrompt = '',
    customStoryTags = [], customExcludeTags = [], promptOnlyRegexes = [],
    worldLore = '', books = null, recentFloorCount = DEFAULT_SIM_RECENT_FLOORS, maxContextChars = DEFAULT_SIM_SAFETY_CHARS,
    excludeActorIds = [], excludeActorNames = [], onProgress = null,
  } = options;

  if (!provider) throw new Error('缺少 provider：世界推进需要副 API');
  if (!provider.isConfigured?.()) throw new Error('副 API 未配置：世界推进已禁用（不会改用主线）');
  if (budgetRemaining < 1) {
    return { ok: false, error: '今日副 API 额度不足', callsUsed: 0, steps: [], events: [], dropped: [], moves: [], spreads: [], summary: '' };
  }

  ensureArcs(state);
  const wantActors = clampInt(targetActors, 2, 6, 3);
  const perActorEvents = clampInt(eventsPerActor, 1, 3, 1);

  const expandedExcludeNames = worldbookDict
    ? expandExcludeAliases(worldbookDict, excludeActorNames)
    : [...excludeActorNames];
  const excludedSet = buildExcludeNameSet(state, { excludeActorIds, excludeActorNames: expandedExcludeNames, worldbookDict });

  const workingCandidates = [...(candidates || [])].filter(c => {
    const nm = String(c?.actor?.name || '').trim().toLowerCase();
    return nm && !excludedSet.has(nm);
  });

  // 可选：熟人不足时从世界书字典按同区域/同势力暖场补位（仅在 allowWarmup 为 true 时触发）
  let warmupAdded = [];
  if (allowWarmup && worldbookDict && workingCandidates.length < wantActors) {
    const existingFactions = (state.actors || [])
      .filter(a => a?.faction && Number.isFinite(a.lastSeenFloor))
      .map(a => a.faction);
    const region = extractRegionName(focusPlaceName);
    const created = pickWarmupActorsFromDict(state, worldbookDict, {
      region,
      existingFactions,
      excludeNames: expandedExcludeNames,
      count: wantActors - workingCandidates.length,
      floor,
      activate: true,
    });
    warmupAdded = created.map(a => a.name);
    for (const a of created) {
      workingCandidates.push({ actor: a, score: 1, reasons: ['世界书暖场补位'] });
    }
  }

  if (!workingCandidates.length) {
    return { ok: true, skipped: '没有可用的不在场候选角色', callsUsed: 0, steps: [], events: [], dropped: [], moves: [], spreads: [], summary: '' };
  }

  // 智能额度兜底：不足深度剧场最低需求(3次 = 导演1 + 1人 + 汇总1)时优雅降级为标准档
  if (budgetRemaining < 3) {
    onProgress?.('今日额度不足深度剧场最低需求(3次)，已自动降级为标准档…');
    const fallback = await runWorldPipeline({
      provider, state, chat, candidates: workingCandidates, worldbookDict,
      summarySoFar, floor, budgetRemaining, customPrompt, customStoryTags,
      customExcludeTags, promptOnlyRegexes, worldLore, books, recentFloorCount, maxContextChars,
      excludeActorIds, excludeActorNames: expandedExcludeNames,
    });
    return {
      ...fallback,
      downgradedFrom: 'deep',
      downgradeReason: '今日剩余额度不足 3 次，已自动降级为标准档',
      warmupAdded,
    };
  }

  let actualTarget = Math.min(wantActors, workingCandidates.length);
  let budgetTrimmedTo = null;
  if (Number.isFinite(budgetRemaining) && budgetRemaining < 2 + actualTarget) {
    actualTarget = Math.max(1, budgetRemaining - 2);
    budgetTrimmedTo = actualTarget;
  }

  const started = Date.now();
  let callsUsed = 0;
  const steps = [];
  let lastModel = '';

  // ── 阶段 1：总导演统筹暗线与选角 ──
  onProgress?.(`深度剧场（1/${actualTarget + 2}）：总导演正在统筹暗线与选角…`);
  const dirPrompt = buildDeepDirectorPrompt({
    state, chat, candidates: workingCandidates, worldbookDict,
    targetActors: actualTarget, summarySoFar, customPrompt, customStoryTags,
    customExcludeTags, promptOnlyRegexes, worldLore, books, recentFloorCount, maxContextChars,
  });
  const resDir = await provider.complete({ prompt: dirPrompt, maxTokens: 3072, purpose: 'world-deep-director' });
  callsUsed++;
  lastModel = resDir.model || '';
  const dirParsed = parseDeepDirectorResult(resDir.text);
  if (dirParsed.error) {
    return {
      ok: false, callsUsed, steps: ['deep-director:fail'],
      error: '深度剧场总导演解析失败：' + dirParsed.error,
      elapsedMs: Date.now() - started,
      events: [], dropped: [], moves: [], spreads: [], summary: '', model: lastModel,
    };
  }
  steps.push('deep-director:ok');
  const arcsChanged = applyDirectorUpdates(state, dirParsed, { floor });
  applyProfileShifts(state, dirParsed.profileShifts, { floor });

  // 仅校验导演实际选角（绝不选主角/在场同伴/不存在角色）
  const candByName = new Map(workingCandidates.map(c => [c.actor.name, c]));
  const rawQueue = [];
  const pickedNames = new Set();
  for (const item of dirParsed.cast || []) {
    if (rawQueue.length >= actualTarget) break;
    if (!candByName.has(item.who) || pickedNames.has(item.who) || excludedSet.has(item.who.toLowerCase())) continue;
    pickedNames.add(item.who);
    rawQueue.push({ actor: candByName.get(item.who).actor, castItem: item });
  }
  if (provider.meter) provider.meter.run.selected = rawQueue.length;
  if (!rawQueue.length) return {
    ok:true, skipped:'导演未选出有行动需求的角色', callsUsed, cast:[], events:[], steps,
  };

  // 空间可行性校验 + 拓扑排序（交互发起方优先于接收方执行）
  const vettedInteractions = vetInteractions((dirParsed.interactions || []).filter(x=>pickedNames.has(x.from)&&pickedNames.has(x.to)), state, {
    excludeActorIds, excludeActorNames: expandedExcludeNames, worldbookDict,
  });
  const castQueue = orderCastByInteractions(rawQueue, vettedInteractions);

  // ── 阶段 2：N 位角色串行独立知情视角演绎（同轮物理防全知交接）──
  const allEvents = [];
  const allDropped = [];
  const allMoves = [];
  const allSpreads = [];
  const actorOutcomes = [];
  const inboxByName = new Map();
  let entryCuesAdded = 0;
  const totalApplied = { facts: 0, grants: 0, moves: 0, spreads: 0, skipped: 0 };

  for (let i = 0; i < castQueue.length; i++) {
    if (budgetRemaining - callsUsed < 1) {
      steps.push(`deep-actor:${castQueue[i].actor.name}:budget-skip`);
      break;
    }
    const { actor, castItem } = castQueue[i];
    onProgress?.(`深度剧场（${i + 2}/${castQueue.length + 2}）：「${actor.name}」独立知情视角演绎中…`);

    const incomingContacts = inboxByName.get(actor.name) || [];
    const outgoingContacts = vettedInteractions.filter(it => it.from === actor.name);
    const actorPrompt = buildDeepActorPrompt({
      state, actor, castItem, worldbookDict,
      eventsPerActor: perActorEvents, customPrompt, directorNote: dirParsed.directorNote,
      incomingContacts, outgoingContacts, maxContextChars,
    });
    try {
      const resA = await provider.complete({ prompt: actorPrompt, maxTokens: 3072, purpose: `world-deep-actor:${actor.name}` });
      callsUsed++;
      if (resA.model) lastModel = resA.model;
      const parsedA = parseDeepActorResult(resA.text, actor.name);
      if (parsedA.error) {
        if (provider.automatic) throw new Error("角色演绎解析失败");
        steps.push(`deep-actor:${actor.name}:fail`);
        allDropped.push({ who: actor.name, reason: `角色演绎解析失败：${parsedA.error}` });
        continue;
      }

      const cappedEvents = parsedA.events.slice(0, perActorEvents);
      const fakeActorSimPayload = {
        events: cappedEvents,
        moves: parsedA.moveTo ? [{ who: actor.name, to: parsedA.moveTo }] : [],
        spreads: parsedA.spreads,
      };
      const vettedA = vetActorSimResult(fakeActorSimPayload, state, {
        excludeActorIds, excludeActorNames: expandedExcludeNames, worldbookDict,
      });
      const appA = applyActorSimResult(state, vettedA, { floor });
      totalApplied.facts += appA.facts;
      totalApplied.grants += appA.grants;
      totalApplied.moves += appA.moves;
      totalApplied.spreads += appA.spreads;
      totalApplied.skipped += appA.skipped;

      if (typeof parsedA.goal === 'string') {
        const nextG = clip(parsedA.goal, 40);
        actor.goal = (!nextG || /^(?:无|暂无|已完成|已达成|清空|none)$/i.test(nextG)) ? null : nextG;
        if (Number.isFinite(floor)) actor.goalUpdatedFloor = floor;
      }
      if (parsedA.profileShift) {
        updateActorDynamicProfile(actor, parsedA.profileShift, { floor });
      }
      if (Number.isFinite(floor)) {
        actor.lastSimFloor = floor;
      }

      if (parsedA.approachCue && !excludedSet.has(actor.name.toLowerCase())) {
        if (recordEntryCue(state, {
          actorId: actor.id,
          actorName: actor.name,
          intent: parsedA.approachCue.intent,
          channel: parsedA.approachCue.channel,
          urgency: parsedA.approachCue.urgency,
          floor,
        })) entryCuesAdded++;
      }

      // 物理防全知交接：仅把「非机密事件」和明确发出的 messageTo 投递给下一位交互对象
      const pushInbox = (targetName, channel, text) => {
        if (!targetName || !text || targetName === actor.name || excludedSet.has(targetName.toLowerCase())) return;
        if (!inboxByName.has(targetName)) inboxByName.set(targetName, []);
        inboxByName.get(targetName).push({ from: actor.name, channel, text: clip(text, 240) });
      };
      for (const it of outgoingContacts) {
        for (const ev of vettedA.events) {
          if (ev.isSecret) continue; // 硬红线：机密阴谋绝不泄露给交互对象
          pushInbox(it.to, it.channel, `${ev.who}${ev.what}`);
        }
      }
      for (const msg of parsedA.messageTo || []) {
        const matchedIt = outgoingContacts.find(it => it.to === msg.to);
        pushInbox(msg.to, matchedIt?.channel || 'message', msg.content);
      }

      allEvents.push(...vettedA.events);
      allMoves.push(...vettedA.moves);
      allSpreads.push(...vettedA.spreads);
      allDropped.push(...vettedA.droppedEvents, ...vettedA.droppedMoves, ...vettedA.droppedSpreads);
      actorOutcomes.push({
        actorName: actor.name,
        events: vettedA.events,
        moveTo: vettedA.moves[0]?.to || '',
        goal: parsedA.goal || '',
        rippleHint: parsedA.rippleHint || '',
      });
      steps.push(`deep-actor:${actor.name}:ok`);
    } catch (err) {
      if (provider.automatic || provider.meter?.run.stopped) throw err;
      steps.push(`deep-actor:${actor.name}:error`);
      allDropped.push({ who: actor.name, reason: String(err?.message || err) });
    }
  }

  // ── 阶段 3：合流汇总官收束暗线与公开外界风声 ──
  let finalSummary = '';
  const recordedRipples = [];
  if (actorOutcomes.length > 0 && (budgetRemaining - callsUsed) >= 1) {
    onProgress?.(`深度剧场（${castQueue.length + 2}/${castQueue.length + 2}）：合流汇总官正在收束暗线与外界风声…`);
    try {
      const synthPrompt = buildDeepSynthPrompt({
        state, directorNote: dirParsed.directorNote, actorOutcomes, summarySoFar,
      });
      const resSynth = await provider.complete({ prompt: synthPrompt, maxTokens: 3072, purpose: 'world-deep-synth' });
      callsUsed++;
      if (resSynth.model) lastModel = resSynth.model;
      const synthParsed = parseDeepSynthResult(resSynth.text);
      if (!synthParsed.error) {
        const synArc = applyDirectorUpdates(state, synthParsed, { floor });
        arcsChanged.updated += synArc.updated;
        arcsChanged.created += synArc.created;
        for (const rip of synthParsed.publicRipples) {
          if (recordPublicRipple(state, rip, floor)) recordedRipples.push(rip);
          else if (!recordedRipples.includes(rip)) recordedRipples.push(rip);
        }
        finalSummary = synthParsed.summary;
        steps.push('deep-synth:ok');
      } else {
        if (provider.automatic) throw new Error('合流汇总解析失败');
        steps.push('deep-synth:fail');
      }
    } catch (err) {
      if (provider.automatic || provider.meter?.run.stopped) throw err;
      steps.push('deep-synth:error');
    }
  }

  // 兜底风声与摘要（汇总被跳过或失败时保证本轮演出成果 100% 落盘）
  if (!recordedRipples.length) {
    for (const o of actorOutcomes) {
      if (o.rippleHint && recordedRipples.length < 2) {
        recordPublicRipple(state, o.rippleHint, floor);
        recordedRipples.push(o.rippleHint);
      }
    }
  }
  if (!finalSummary) {
    const bits = actorOutcomes
      .flatMap(o => (o.events || []).slice(0, 1).map(e => `${o.actorName}${e.isSecret ? '暗中有所行动' : e.what}`))
      .slice(0, 3);
    finalSummary = bits.join('；') || summarySoFar;
  }
  if (finalSummary) state.worldDigest = clip(finalSummary, 500);

  return {
    ok: true,
    depth: 'deep',
    callsUsed,
    steps,
    elapsedMs: Date.now() - started,
    cast: castQueue.map(x => x.actor.name),
    events: allEvents,
    dropped: allDropped,
    moves: allMoves,
    spreads: allSpreads,
    arcsChanged,
    compacted: null,
    publicRipple: recordedRipples[0] || '',
    publicRipples: recordedRipples,
    interactions: vettedInteractions,
    entryCuesAdded,
    summary: finalSummary,
    applied: totalApplied,
    warmupAdded,
    budgetTrimmedTo,
    model: lastModel,
  };
}

/** 从细分地点名提取首段大区域（如 "芝加哥·密歇根大道A店" -> "芝加哥"） */
export function extractRegionName(placeName) {
  const s = String(placeName || '').trim();
  if (!s) return '';
  const seg = s.split(/[·•・—–\-\/（(]/)[0]?.trim() || s;
  return seg;
}

/** 仅当两端均有有效地点且所属大区域不同时，才算跨大场景切换 */
export function isMajorRegionChange(prevPlaceName, curPlaceName) {
  const r1 = extractRegionName(prevPlaceName);
  const r2 = extractRegionName(curPlaceName);
  if (!r1 || !r2) return false;
  return r1 !== r2;
}

/**
 * 一键清理旧存档中误推的“主角本人/同场同伴抢演”后台事件（origin==='sim'），
 * 100% 保留所有主线事实（origin !== 'sim'）与合法的离线 NPC 后台事件。
 */
export function purgeProtagonistSimFacts(state, protagonistNameOrId, options = {}) {
  if (!state || typeof state !== 'object' || !Array.isArray(state.facts)) {
    return { removedFacts: 0, removedGrants: 0, remainingSimFacts: 0, keptMainFacts: 0 };
  }
  const target = String(protagonistNameOrId || '').trim();
  const protag = (state.actors || []).find(a =>
    a && (a.id === target || a.name === target || (Array.isArray(a.aliases) && a.aliases.includes(target))),
  );
  const protagId = protag?.id || '';
  const protagName = protag?.name || target;
  const protagHead = protagName.includes('·') ? protagName.split('·')[0].trim() : '';

  // 构建“主角前台同楼层在场”索引（可用于按需清理同楼层抢演同场同伴事件）
  const protagPresentByFloor = new Map();
  if (options.includeSameFloorPresent && protagId) {
    const fgFloorGrants = new Set();
    for (const g of state.grants || []) {
      if (g?.actorId === protagId && ['ACTOR', 'WITNESS'].includes(g.sourceType)) {
        fgFloorGrants.add(g.factId);
      }
    }
    for (const f of state.facts) {
      if (!f || f.origin === 'sim' || !Number.isFinite(f.floor)) continue;
      if (fgFloorGrants.has(f.id) || (Array.isArray(f.entities) && f.entities.includes(protagId))) {
        if (!protagPresentByFloor.has(f.floor)) protagPresentByFloor.set(f.floor, new Set());
        for (const eid of f.entities || []) protagPresentByFloor.get(f.floor).add(eid);
      }
    }
  }

  const removedIds = new Set();
  const keptFacts = [];
  for (const f of state.facts) {
    if (!f || f.origin !== 'sim') {
      keptFacts.push(f);
      continue;
    }
    const primaryEntity = Array.isArray(f.entities) ? f.entities[0] : '';
    const isProtagSubject = Boolean(
      (protagId && primaryEntity === protagId)
      || (protagName && String(f.content || '').startsWith(protagName))
      || (protagHead && protagHead.length >= 2 && String(f.content || '').startsWith(protagHead)),
    );
    const sameFloorActors = Number.isFinite(f.floor) ? protagPresentByFloor.get(f.floor) : null;
    const isSameFloorPresent = Boolean(sameFloorActors && primaryEntity && sameFloorActors.has(primaryEntity));

    if (isProtagSubject || isSameFloorPresent) {
      if (f.id) removedIds.add(f.id);
    } else {
      keptFacts.push(f);
    }
  }

  state.facts = keptFacts;
  const grantsBefore = (state.grants || []).length;
  if (removedIds.size) {
    state.grants = (state.grants || []).filter(g => g && !removedIds.has(g.factId));
  }
  if (protag && protag.goal) protag.goal = null;

  return {
    removedFacts: removedIds.size,
    removedGrants: grantsBefore - (state.grants || []).length,
    remainingSimFacts: keptFacts.filter(f => f && f.origin === 'sim').length,
    keptMainFacts: keptFacts.filter(f => f && f.origin !== 'sim').length,
  };
}

/** 触发判定：每 N 回合，或跨大场景切换（可设最小间隔 minSceneGap 防止同区微调频繁触发） */
export function shouldRunSim({ turnIndex, lastRunTurn = 0, everyTurns = 3, force = false }) {
  if (force) return { run:true, reason:'manual' };
  const run = turnIndex - Math.max(0,lastRunTurn) >= Math.max(1,everyTurns);
  return { run, reason:run?'interval':'idle' };
}

/** 每日预算 */
export function budgetLeft(dailyCount, dailyLimit = 40) {
  return Math.max(0, Number(dailyLimit) - Number(dailyCount || 0));
}
