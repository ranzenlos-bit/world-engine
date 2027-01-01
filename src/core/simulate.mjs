// src/core/simulate.mjs
// 世界推进任务（三档）：
// - 精简档（runSimulation）：单次副 API 调用
// - 标准档（runWorldPipeline）：1) 世界导演 -> 2) 角色演绎与传谣 -> 3) 按需整理压缩（2~3 次调用）
// - 深度剧场档（runDeepWorldPipeline）：1) 总导演选角(1) -> 2) N 位角色各自独立知情视角演绎(N) -> 3) 合流汇总官(1)（2+N 次调用）
// 硬约束：不造实体、传谣须过知情硬校验、独立视角物理防全知、必须传 provider（严禁回落主线）。
import { describeCandidate } from './heat.mjs';
import { knowledgeView, narrativeText, relay, appendGrant, witnessScope, effectiveDynamicProfile, effectiveActorGoal } from './knowledge.mjs';
import { ensureArcs, activeArcs, applyDirectorUpdates, needsCompaction, applyCompaction } from './arcs.mjs';
import { extractStoryDigest, isNonStoryReply, isNonStoryUserInput, storyUserText } from './mode_guard.mjs';
import { lookupActorProfile, expandExcludeAliases, pickWarmupActorsFromDict, isInvalidWorldbookPlaceName } from './worldbook_dict.mjs';
import { formatMacroWorldBrief, extractWorldLoreSummary } from './macro_world.mjs';
// Legacy prompt rendering reads only the persisted deadline. Keep both
// clocks aligned with the domain check without importing application code.
function expiredInPrompt(fact, state) {
  const change = fact.dailyChange;
  if (!change) return false;
  const day = state.clock?.day;
  if (change.expiresOnDay != null && Number.isSafeInteger(day) && day >= change.expiresOnDay) return true;
  if (change.expiresAtHours == null) return false;
  const hours = state.living?.worlds?.find(w => w?.name === fact.world)?.hours;
  return Number.isFinite(hours) && hours >= change.expiresAtHours;
}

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
export function updateActorDynamicProfile(actor, shiftText, { floor = null, growth = null, state = null, world = null } = {}) {
  if (!actor || typeof actor !== 'object') return false;
  if (growth?.apply) return growth.apply(actor, { state, floor, world });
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

export function applyProfileShifts(state, shifts = [], { floor = null, gate = null, world = null } = {}) {
  if (!state || !Array.isArray(state.actors) || !Array.isArray(shifts) || !shifts.length) return 0;
  let count = 0;
  for (const item of shifts) {
    const who = String(item?.who || '').trim();
    const profile = String(item?.profile || item?.dynamicProfile || '').trim();
    if (!who || !profile) continue;
    const actor = state.actors.find(a => a && (a.name === who || (Array.isArray(a.aliases) && a.aliases.includes(who))));
    if (!actor) continue;
    const growth = gate?.forActor ? gate.forActor(actor.name) : null;
    if (gate?.forActor && !growth) continue;
    if (updateActorDynamicProfile(actor, profile, { floor, growth, state, world })) count++;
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

const RECORD_STYLE = '用简洁、自然的现代中文记录事实。沿用原作的称呼、时代和表达习惯，不替角色卡指定叙事风格。';
export const DEFAULT_SIM_PROMPTS = Object.freeze({
  director: [
    '你是后台世界导演。根据已经发生的事和人物动机安排下一步，只做计划，不写对白。',
    RECORD_STYLE,
    '',
    '规则：',
    '1. 只能用候选角色和已知地点。不要安排玩家或与玩家同场的角色行动。其他人只有在动机充分时才会联系玩家。',
    '2. 遵循当前题材和故事时间。最近剧情或平行视角已经写过的事不要重演，从已确认的结果继续。',
    '3. 最多保留 5 条进行中的线索。已有线索用 arcUpdates 更新，status 只能填 active、paused、resolved 或 abandoned。确有新冲突且还有空位时才填 newArcs。',
    '4. 目标变化写入 actorGoals。focusActors 只列本轮有行动依据的角色原名，允许空数组。只有剧情证实的性格或立场变化才写入 profileShifts。',
    '5. 只输出 JSON，不要解释。',
    '',
    '输出格式：',
    '{"arcUpdates":[{"id":"arc_xxx","stage":2,"status":"active","summary":"进度描述","nextHook":"下一步线索"}],',
    ' "newArcs":[{"title":"线索标题","actors":["角色名"],"places":["地点名"],"maxStage":4,"summary":"起因","nextHook":"下一步动向"}],',
    ' "actorGoals":[{"who":"角色名","goal":"短期目标"}],',
    ' "profileShifts":[{"who":"角色名","profile":"可选：性格或立场的变化（无重大变化则省略该项）"}],',
    ' "focusActors":["角色名"],',
    ' "directorNote":"本轮局势要点"}',
  ].join('\n'),

  actorSim: [
    '你是后台角色演绎器。根据计划和当前情况，记录每个角色做了什么、去了哪里、把哪些信息告诉了谁。',
    RECORD_STYLE,
    '',
    '规则：',
    '1. 使用候选角色和已知地点中的名字。不要新建人物或地点，不要安排玩家和当前同场的角色在后台行动。',
    '2. 沿用当前题材。最近剧情或平行视角写过的行动不重复，只记录之后的变化。',
    '3. events 最多 6 条。what 以动作开头，不重复人名、地名或句号。私密行动标记 "isSecret":true。visibleClue 只写旁人能观察到的痕迹，不透露秘密。',
    '4. keywords 填 1~3 个具体动作或物件词（至少两字），不要只填人名或地名。',
    '5. 移动时在 events 和 moves 使用一致的地点和依据。spreads 写知情者把「现有可传播事实」的 factId 传给他人，严禁不知情者传播！mode 仅取 HEARSAY（转述）或 RUMOR_FALSE（谣言）。',
    '6. publicRipple 可写一句当地人能核实的公开变化，比如某处暂停开放。不要公开原因不明的内部信息，没有就留空。',
    '7. 只输出 JSON，不要解释。',
    '',
    '输出格式：',
    '{"events":[{"who":"角色名","where":"地点名","what":"动作描述","keywords":["关键词"],"witnesses":["在场角色名"],"isSecret":false,"visibleClue":""}],',
    ' "moves":[{"who":"角色名","to":"已知地点名","basisFactId":"已有出发记录编号"}],',
    ' "spreads":[{"from":"传播者","to":"接收者","factId":"已有事实id","mode":"HEARSAY","distortedContent":"听到的版本或谣言，忠实转述可留空"}],',
    ' "publicRipple":"一句话公开变化（不泄密，没有可留空）",',
    ' "summary":"一句世界概况"}',
  ].join('\n'),

  compactor: [
    '你负责整理已有记录。概括已经发生的事，简化仍在进行中的线索，保持人物、时间和因果一致。',
    RECORD_STYLE,
    '',
    '规则：',
    '1. worldDigest 不超过 220 字，概括长期有效的大局变化；',
    '2. arcSummaries 只保留仍在进行的 active 暗线，压缩 summary（<=80字）和 nextHook（<=60字）；',
    '3. 只输出 JSON，不要解释。',
    '',
    '输出格式：{"worldDigest":"...","arcSummaries":[{"id":"arc_xxx","summary":"...","nextHook":"..."}]}',
  ].join('\n'),

  lite: [
    '你负责推演玩家视野以外的角色。只考虑这段时间内他们有条件完成的事。',
    RECORD_STYLE,
    '',
    '规则：',
    '1. 只使用候选角色和已知地点中的名字。不要添加人物和地点，不要安排玩家或同场的角色行动。',
    '2. 每位角色最多一件事，共不超过 6 条。what 以动作开头，写明实际变化。不要写心理猜测，也不要重复最近剧情或平行视角中的行动。',
    '3. witnesses 填当时真正看见的人，没有别人就只填他自己。',
    '4. keywords 选 1 到 3 个具体动作或物品词，每个至少两个字。publicRipple 只写他人有机会知道的公开变化，没有则留空。',
    '5. 如果这一轮没有值得记的事，返回 {"events":[],"summary":""}。',
    '6. 只输出 JSON，不要解释。',
    '',
    '输出格式：',
    '{"events":[{"who":"角色名","where":"地点名","what":"动作描述","keywords":["具体事件词"],"witnesses":["角色名"]}],"publicRipple":"","summary":"一句世界概况"}',
  ].join('\n'),

  deepDirector: [
    '你是深度剧场模式的总导演。根据人物动机、时间和地点，选择需要在后台独立行动的角色，说明行动原因及可能的联系。不要代替玩家或同场角色行动。',
    RECORD_STYLE,
    '',
    '规则：',
    '1. 用候选表中的角色名和已知地点名。只有角色确有理由时才让行动与玩家相关。',
    '2. 按实际需要选人，不凑人数。无需行动时返回空 cast，在 directorNote 说明原因。尽量避免刚行动过的角色。hook 写明这次行动的原因和新进展。',
    '3. 进行中的线索最多 5 条。已有线索用 arcUpdates，有新冲突且未满 5 条才用 newArcs。nextHook 写下一步可能出现的联系。',
    '4. 需要联系时填 interactions，最多 2 条。当面交谈用 in_person，异地实时联系用 message 并填 via 和 routeFactId。写明双方姓名与话题，未送达的消息不得当场回应。',
    '5. 只有最新剧情明确显示性格或立场变化时才填写 profileShifts。',
    '6. 只输出 JSON，不要解释。',
    '',
    '输出格式：',
    '{"cast":[{"who":"角色名","hook":"已有行动依据","dependsOn":[],"placeHint":"已知地点名"}],',
    ' "interactions":[{"from":"发起角色","to":"响应角色","channel":"in_person","topic":"联系内容"}],',
    ' "arcUpdates":[{"id":"arc_xxx","stage":2,"status":"active","summary":"进度","nextHook":"下一步线索"}],',
    ' "newArcs":[{"title":"线索标题","actors":["角色名"],"places":["地点名"],"maxStage":4,"summary":"起因","nextHook":"下一步动向"}],',
    ' "actorGoals":[{"who":"角色名","goal":"更新后短期目标"}],',
    ' "profileShifts":[{"who":"角色名","profile":"可选：性格或立场的变化"}],',
    ' "directorNote":"本轮宏观与后台局势要点"}',
  ].join('\n'),

  deepActor: [
    '你是后台单一角色的独立扮演者。根据这个人知道的事、当前性格和实际经过的时间，判断他会怎么做。',
    RECORD_STYLE,
    '',
    '规则（红线）：',
    '1. 只使用本人知道的信息。当前性格和经历优先于早期背景。spreads 中的 factId 只能来自本人可转述的事实列表。',
    '2. events 的 what 以动作开头，写出具体做法和实际结果。私下行动标记 "isSecret":true，visibleClue 只写外人能观察到的现象。没有合理动机就不要牵涉玩家。',
    '3. 移动时用 moveTo 填已知地点。goal 写更新后的短期目标。没有变化的字段留空。',
    '4. 实际发出的消息或当面回应写入 messageTo。近期有明确计划进入当前场景才填 approachCue，否则为 null。性格或立场有明确变化时才填写 profileShift。',
    '5. rippleHint 只写其他人可以观察到的变化，不说明秘密。没有就留空。',
    '6. 只输出 JSON，不要解释。',
    '',
    '输出格式：',
    '{"dependsOn":[],"events":[{"where":"已知地点名","what":"以动作开头、含具体细节与结果的新进展","keywords":["动作或物件词"],"witnesses":["在场角色名"],"isSecret":false,"visibleClue":""}],',
    ' "moveTo":"已知地点名或空",',
    ' "goal":"更新后短期目标或空",',
    ' "profileShift":"",',
    ' "spreads":[{"to":"已知角色名","factId":"本人知情的factId","mode":"HEARSAY","distortedContent":""}],',
    ' "messageTo":[{"to":"已知角色名","content":"实际发出的信息或当面说的话"}],',
    ' "approachCue":{"intent":"仅当你确定近期主动接近主角或现身主线场景时填写目的和理由，否则整项填null","channel":"符合设定的联系方式","urgency":"medium"},',
    ' "rippleHint":"可观察到的外部变化或空"}',
  ].join('\n'),

  deepSynth: [
    '你负责汇总本轮已经完成的行动，更新相关线索，区分内部事实和外部可以观察到的结果。',
    RECORD_STYLE,
    '',
    '规则：',
    '1. 同时进行的线索最多 5 条。根据已完成的行动更新 stage 或 nextHook。没有新依据时保持原状。',
    '2. publicRipples 只写有证据、普通人能直接观察到或通过可靠渠道听到的变化，共 0 到 3 条。不要泄露未公开的计划或秘密。',
    '3. summary 用 120 到 350 字概括变化及原因，区分已经发生的事和后续可能性。',
    '4. 只输出 JSON，不要解释。',
    '',
    '输出格式：',
    '{"arcUpdates":[{"id":"arc_xxx","stage":2,"status":"active","summary":"进度","nextHook":"与当前剧情的可能联系"}],',
    ' "newArcs":[],',
    ' "publicRipples":["公开变化1","公开变化2"],',
    ' "summary":"本轮变化及原因"}',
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
      const storyInput=storyUserText(raw);
      const inpMatch = storyInput.match(/<本轮用户输入>([\s\S]*?)<\/本轮用户输入>/);
      text = inpMatch
        ? inpMatch[1].trim()
        : storyInput.replace(/<recall>[\s\S]*?<\/recall>/gi, '').replace(/<ep_delta>[\s\S]*?<\/ep_delta>/g, '').trim();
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

function castContext(state, candidates = [], floor) {
  const knowledge = knowledgeView(state,floor);
  const ids = candidates.map(c => c.actor.id);
  const excerpt = (s, limit) => clip(knowledge.redact(s, ids), limit);
  // Redact dynamic fields that bypass recent-turn extraction as well.
  const render = (value, limit) => knowledge.redact(value,ids).slice(0,limit);
  return { knowledge, excerpt, render };
}

// Macro work has no individual viewer. Use the same reader before clipping.
export function publicExcerpt(state,floor){
  return castContext(state,[],floor).render;
}

function recentSimFactsForCandidates(state, candidates, limit, knowledge) {
  const candIds = (candidates || []).map(c => c?.actor?.id).filter(Boolean);
  const out = [];
  for (let i = (state?.facts || []).length - 1; i >= 0 && out.length < limit; i--) {
    const f = state.facts[i];
    if (!f || f.origin !== 'sim') continue;
    if (f.entities?.[0] && !candIds.includes(f.entities[0])) continue;
    const v = knowledge.shared(candIds, f.id);
    if (v) {
      const expired = expiredInPrompt(f, state);
      const prefix = expired ? '[已过期历史，不再作为现行安排] ' : '';
      out.push('- ' + prefix + clip(narrativeText(v), 65));
    }
  }
  return out.join('\n');
}

/** 组装精简模式单步推演提示词 */
export function buildSimPrompt({floor,
  state, chat, candidates, snippets = [], worldbookDict = null, summarySoFar = '',
  customPrompt = '', customStoryTags = [], customExcludeTags = [], promptOnlyRegexes = [],
  worldLore = '', books = null, recentFloorCount, maxContextChars,
}) {
  const cfg = resolveSimReadConfig({ recentFloorCount, maxContextChars, defaultBaseTurns: RECENT_TURNS });
  const { knowledge, excerpt, render } = castContext(state, candidates, floor);
  const turns = recentTurns(chat, cfg.turns, { customStoryTags, customExcludeTags, promptOnlyRegexes });
  const turnText = turns
    .map(t => `【${t.isUser ? '玩家' : t.name}】${excerpt(t.text, cfg.turnCap)}`)
    .join('\n');

  const candLines = (candidates || [])
    .map(x => `- ${describeCandidate(state, x, {worldbookDict,snippetLen:cfg.snippetLen,visible:render})}`)
    .join('\n');

  const snippetText = (snippets || [])
    .map(s => `- ${excerpt(s.title || '', 40)}：${excerpt(s.content || '', 300)}`)
    .join('\n');
  const prevSim = recentSimFactsForCandidates(state, candidates, 4, knowledge);
  const macroBrief = formatMacroWorldBrief(state, { visible:render, maxItems: 4, maxChars: cfg.richProfileMode ? 1200 : 340 });
  const loreText = worldLore || (books && cfg.loreCap > 0 ? extractWorldLoreSummary(books, { maxChars: cfg.loreCap }) : '');

  const prompt = [
    DEFAULT_SIM_PROMPTS.lite,
    formatCustomClause(customPrompt),
    '已有共同依据及编号（只可引用现有记录）\n'+buildSpreadCandidatesText(state,candidates,knowledge),
    macroBrief ? '\n当前世界动态（仅限公开背景）：\n' + macroBrief : '',
    loreText ? '\n背景和组织设定摘要：\n' + loreText : '',
    '',
    '已知地点：',
    validPlacesText(state, 60),
    '',
    '候选角色：',
    candLines || '（无）',
    snippetText ? '\n相关设定：\n' + snippetText : '',
    prevSim ? '\n上轮已演过（严禁原地复读）：\n' + prevSim : '',
    summarySoFar ? '\n上一轮世界概况：' + excerpt(summarySoFar, 260) : '',
    '',
    '最近剧情：',
    turnText || '（无）',
  ].filter(v => v !== '').join('\n');

  return render(prompt, cfg.budget);
}

/** 仅接受一个完整对象或包住该对象的一对 Markdown 围栏。由调用者解析并核实字段。 */
export function extractJson(text) {
  const body=String(text||'').trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1').trim();
  return body.startsWith('{')&&body.endsWith('}')?body:null;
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

    const effect=meta.gate?.effectFor?.(e);
    const groups=meta.gate?.basisFor?.(e);
    const single=groups?.length===1&&groups[0].length===1?groups[0][0]:null;
    const basis=e.advanceBasis||single;
    const fact={
      id: fid, floor: floor ?? null, day, placeId,
      content, entities: [whoActor?.id || e.who, placeId || e.where].filter(Boolean),
      keywords: buildSimKeywords(e),
      isSecret, isFalse: false, visibleClue, requiresAbilities: [],
      supersedesFactId: null, origin: 'sim',
      ...(effect?{effectKey:effect.key}:{}),
      ...(effect?.daily?{dailyChange:effect.daily}:{}),
      ...(basis?{advanceBasis:basis}:{}),
      ...(groups?.length&&(!single||basis!==single)?{causeGroups:groups}:{}),
      ...(e.journey?{journey:e.journey,world:e.journey.world}:(effect?.world?{world:effect.world}:{})),
    };
    const observation=witnessScope(fact,meta);
    state.facts.push(fact);
    meta.created?.push({who:e.who,fact});
    if (whoActor) {
      if (Number.isFinite(floor)) whoActor.lastSimFloor = floor;
      if (placeId && !VIRTUAL_PLACE_RE.test(where)) whoActor.place = placeId;
    }
    result.facts++;

    for (const [idx, name] of (e.witnesses || []).entries()) {
      const actor = (state.actors || []).find(a => a.name === name);
      if (!actor) continue;
      if ((state.grants || []).some(g => g.factId === fid && g.actorId === actor.id)) continue;
      const recorded=appendGrant(state,{
        factId: fid, actorId: actor.id,
        sourceType: idx === 0 && name === e.who ? 'ACTOR' : 'WITNESS',
        sourceNpcId: null, distortedContent: null, basisFactIds: [],
        noticedCue: null, knownAtDay: day, knownAtFloor: floor ?? null,
      },observation);
      if(recorded)result.grants++;else result.skipped++;
    }
  }
  return result;
}

/** 精简模式：1 次副 API 调用推演（兼容测试与 lite 设置） */
// A written action, a deliberate decision to wait, and an unresolved action
// have different consequences. A director's plan never counts as evidence.
function readable(result) {
  if (!result || result.ok===false || result.incomplete || result.truncated ||
      result.finishReason&&!/^(stop|end_turn|stop_sequence|completed|complete|eos|eos_token|end)$/i.test(result.finishReason))
    throw Error('推演回执不完整');
  return result.text;
}
function metadata(result){
  try {return JSON.parse(extractJson(result.text))||{}}catch {return {}}
}
const byteCount=text=>new TextEncoder().encode(text).length;
const tagsOf=value=>value===undefined?[]:Array.isArray(value)&&value.every(v=>typeof v==='string'&&v.trim())?
  value.map(v=>v.trim()):[null];
function actionScope(state,queue,failed,knowledge,floor) {
  const accepted=new Set(),waiting=new Set(),unresolved=new Map();
  for(const item of queue) {
    const {who,proof,deps,wait}=item;
    if(failed.has(who))continue;
    const actor=state.actors.find(x=>x.name===who);
    if(proof){
      const f=state.facts.find(x=>x.id===proof);
      if(!actor||!f||f.isFalse||f.retracted||f.floor>floor||!knowledge.get(actor.id,f.id)?.original){
        failed.set(who,'独立依据不可用');continue;
      }
    }
    if(wait)waiting.add(who);
    unresolved.set(who,new Set(deps));
  }
  // Only previously accepted prerequisites can justify a result. Cycles
  // and missing participants cannot validate one another.
  let changed=true;
  while(changed){
    changed=false;
    for(const [who,needs] of unresolved){
      if([...needs].some(dep=>!accepted.has(dep)||waiting.has(dep)))continue;
      accepted.add(who);unresolved.delete(who);changed=true;
    }
  }
  for(const who of unresolved.keys())failed.set(who,'所依赖的行动未成立');
  return {accepted,completed:[...accepted].filter(x=>!waiting.has(x)),idle:[...accepted].filter(x=>waiting.has(x)),
    deferred:[...failed].map(([who,reason])=>({who,reason})),partial:failed.size>0};
}
// Contemporaneous actions add mandatory links, never new witnesses. A
// dependency without a fact must not be treated as an independent result.
function linkActions(created,dependencies){
  if(!dependencies)return;
  for(const {who,fact} of created){
    const needs=dependencies.get(who);
    if(!needs?.size)continue;
    const ids=created.filter(x=>needs.has(x.who)).map(x=>x.fact.id);
    if(ids.length)fact.causeGroups=(fact.causeGroups||[[]]).map(g=>[...new Set([...g,...ids])]);
    fact.coaction=true;
  }
}
function bindJourney(state,e,gate){
  const path=gate?.trips?.get(e.who);
  if(!path||!state.places.some(p=>p.id===path.to&&p.name===e.where))return;
  e.journey=path;e.advanceBasis=path.basis;
}
// A previously verified face-to-face opportunity is enough to greet someone.
 // Do not infer a reverse dependency on the recipient's as-yet unwritten reply.
function mentionsPeer(e,name,gate){
  const effect=gate?.effectFor?.(e);
  if(effect?.kind==='social'&&effect.peer===name)return false;
  return e.what?.includes(name)||e.witnesses?.includes(name)||e.to===name;
}
function batchScope(state,candidates,result,vetted,floor,selected=true) {
  const names=candidates.map(x=>x.actor.name),failed=new Map(result.gate?.denied),raw=metadata(result);
  if(!Array.isArray(raw.events))throw Error('缺少有效的行动列表');
  const decisions=Array.isArray(raw.decisions)?raw.decisions:[];
  const actions=[...vetted.events,...(vetted.moves||[]),...(vetted.spreads||[])];
  for(const x of [...(vetted.droppedEvents||[]),...(vetted.droppedMoves||[]),...(vetted.droppedSpreads||[])]){
    if(names.includes(x.who||x.from))failed.set(x.who||x.from,'本人的行动未通过校验');
  }
  if(actions.some(x=>!names.includes(x.who||x.from)))throw Error('行动超出选角范围');
  const queue=names.map((who,index)=>{
    const action=actions.filter(x=>(x.who||x.from)===who);
    const d=decisions.find(x=>x?.who===who);
    const wait=!action.length&&d?.action==='wait'&&!!String(d.reason||'').trim();
    if(selected&&!wait&&!action.length&&(actions.length||failed.size))failed.set(who,'未返回完整个人结果');
    const entries=[...raw.events,...(raw.moves||[]),...(raw.spreads||[]),...decisions].filter(x=>(x?.who||x?.from)===who);
    const deps=[...tagsOf(candidates[index].task?.dependsOn),...entries.flatMap(x=>tagsOf(x.dependsOn))];
    for(const other of names)if(other!==who&&action.some(e=>mentionsPeer(e,other,result.gate)))deps.push(other);
    return {who,deps,wait,proof:entries.find(x=>x.basisFactId)?.basisFactId,explicit:entries.some(x=>Array.isArray(x.dependsOn))};
  });
  if(failed.size)for(const row of queue)if(!row.wait&&!row.proof&&!row.explicit&&!failed.has(row.who))
    failed.set(row.who,'缺少独立行动依据');
  const scope=actionScope(state,queue,failed,knowledgeView(state,floor),floor);
  for(const k of ['events','moves','spreads'])if(vetted[k])vetted[k]=vetted[k].filter(x=>scope.accepted.has(x.who||x.from));
  for(const e of vetted.events){
    delete e.advanceBasis;
    const source=queue.find(x=>x.who===e.who);
    if(source?.proof&&!source.deps.length&&scope.accepted.has(e.who)&&!result.gate?.basisFor)e.advanceBasis=source.proof;
    bindJourney(state,e,result.gate);
  }
  if(result.gate?.partial)scope.partial=true;
  if(scope.partial&&!scope.accepted.size)throw Error('必要行动均未通过校验');
  // An empty events array is a valid no-change reply, but is not proof of
  // deliberate inaction and cannot enact the director's goals.
  const acted=scope.completed.filter(who=>actions.some(x=>(x.who||x.from)===who));
  result.acceptPolicy?.([...acted,...scope.idle],scope.partial);
  const dependencies=new Map(queue.map(x=>[x.who,new Set(x.deps)]));
  return {completed:acted,checked:scope.completed,idle:scope.idle,deferred:scope.deferred,partial:scope.partial,dependencies};
}

function directorFor(plan,names,whole) {
  const selected=rows=>(rows||[]).filter(row=>names.includes(row?.who));
  return {
    actorGoals:selected(plan.actorGoals),profileShifts:selected(plan.profileShifts),
    arcUpdates:whole?plan.arcUpdates:[],
    newArcs:whole?plan.newArcs?.filter(a=>!a.actors||a.actors.every(n=>names.includes(n))):[],
  };
}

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

  const prompt = options.publicBrief || buildSimPrompt({floor,
    state, chat, candidates, snippets, worldbookDict, summarySoFar, customPrompt,
    customStoryTags, customExcludeTags, promptOnlyRegexes, worldLore, books, recentFloorCount, maxContextChars,
    ...options.material?.(candidates),
  });
  const started = Date.now();
  const res = await provider.complete({ prompt, maxTokens:3072, purpose:'world-advance', cast:candidates.map(x=>x.actor.name) });
  const parsed = parseSimResult(readable(res));
  if (parsed.error) return { ok: false, callsUsed: 1, error: parsed.error, events: [], summary: '' };

  const rows=vetActorSimResult({events:parsed.events,spreads:res.gate&&!options.publicBrief?
    parseActorSimResult(res.text).spreads:[]},state,{floor,excludeActorIds,excludeActorNames,worldbookDict,candidates});
  const {dependencies,...outcome}=batchScope(state,candidates,res,rows,floor,!!options.publicBrief);
  const applied=applyActorSimResult(state,rows,{floor,gate:res.gate,dependencies});
  if(outcome.partial){parsed.summary='';parsed.publicRipple=''}
  if (parsed.publicRipple) recordPublicRipple(state, parsed.publicRipple, floor);
  if (parsed.summary) state.worldDigest = clip(parsed.summary, 500);

  return {
    ok:true,...outcome,
    callsUsed:1,
    elapsedMs: Date.now() - started,
    promptChars: prompt.length,
    events:rows.events,spreads:rows.spreads,
    dropped:[...rows.droppedEvents,...rows.droppedSpreads],
    publicRipple: parsed.publicRipple || '',
    summary: parsed.summary,
    applied,
    model: res.model || '',
  };
}

/* ───────── 标准模式（2~3 步管线：世界导演 -> 角色演绎与传谣 -> 按需压缩整理）───────── */

function formatActiveArcs(state, sanitize = clip) {
  const arcs = activeArcs({...state});
  if (!arcs.length) return '（暂无进行中的暗线）';
  return arcs.map(a =>
    `- [${a.id}] ${sanitize(a.title, 120)}（阶段 ${a.stage}/${a.maxStage}）｜简介：${sanitize(a.summary, 60) || '无'}｜下一步伏笔：${sanitize(a.nextHook, 50) || '无'}`,
  ).join('\n');
}

/** Step 1：组装「世界导演」提示词 */
export function buildDirectorPrompt({floor,
  state, chat, candidates = [], worldbookDict = null, summarySoFar = '',
  customPrompt = '', customStoryTags = [], customExcludeTags = [], promptOnlyRegexes = [],
  worldLore = '', books = null, recentFloorCount, maxContextChars,
}) {
  const cfg = resolveSimReadConfig({ recentFloorCount, maxContextChars, defaultBaseTurns: 4 });
  const { knowledge, excerpt, render } = castContext(state, candidates, floor);
  const turnText = recentTurns(chat, cfg.turns, { customStoryTags, customExcludeTags, promptOnlyRegexes })
    .map(t => `【${t.isUser ? '玩家' : t.name}】${excerpt(t.text, cfg.turnCap)}`)
    .join('\n');
  const candLines = (candidates || [])
    .map(x => `- ${describeCandidate(state, x, {worldbookDict,snippetLen:cfg.snippetLen,visible:render})}`)
    .join('\n');
  const places = validPlacesText(state, 60);
  const digest = String(state?.worldDigest || '').trim();
  const prevSim = recentSimFactsForCandidates(state, candidates, 4, knowledge);
  const macroBrief = formatMacroWorldBrief(state, { visible:render, maxItems: 4, maxChars: cfg.richProfileMode ? 1400 : 380 });
  const loreText = worldLore || (books && cfg.loreCap > 0 ? extractWorldLoreSummary(books, { maxChars: cfg.loreCap }) : '');

  const prompt = [
    DEFAULT_SIM_PROMPTS.director,
    formatCustomClause(customPrompt),
    '',
    '当前活跃暗线：',
    formatActiveArcs(state, excerpt),
    macroBrief ? `\n当前世界动态：\n${macroBrief}` : '',
    loreText ? `\n背景和组织设定摘要：\n${loreText}` : '',
    digest ? `\n世界背景纪要：${excerpt(digest, 360)}` : '',
    summarySoFar ? `\n上轮世界概况：${excerpt(summarySoFar, 300)}` : '',
    prevSim ? `\n上轮后台已演（禁止重复）：\n${prevSim}` : '',
    `\n已知地点：${places}`,
    `\n候选角色：\n${candLines || '（无）'}`,
    `\n最近剧情：\n${turnText || '（无）'}`,
  ].filter(Boolean).join('\n');

  return render(prompt, cfg.budget);
}

function noCastReason(reply,proposals){
  if(reply.policyBlocked)return '选角未通过当前存档的保护规则，未演绎';
  if(proposals.length)return '导演选角未匹配到可行动的候选角色，未演绎';
  return '导演未选出需要行动的角色';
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

function buildSpreadCandidatesText(state, candidates, knowledge) {
  const facts = state?.facts || [];
  const ids = candidates.map(c => c.actor.id);
  const picked = [];
  for (let i = facts.length - 1; i >= 0 && picked.length < 12; i--) {
    const f = facts[i];
    if(f.retracted||f.pendingHistory)continue;
    if(expiredInPrompt(f, state))continue;
    const shared = knowledge.shared(ids, f.id);
    if (shared) picked.push('- [' + f.id + '] ' + clip(narrativeText(shared), 65));
  }
  return picked.length ? picked.join('\n') : '（无可用事实）';
}

/** Step 2：组装「角色演绎与传谣」提示词（已获导演要点时精简旧概况与剧情轮次，省额度去重） */
export function buildActorSimPrompt({floor,
  state, chat, candidates = [], directorOut = {}, worldbookDict = null, summarySoFar = '',
  customPrompt = '', customStoryTags = [], customExcludeTags = [], promptOnlyRegexes = [], recentFloorCount, maxContextChars,
}) {
  const cfg = resolveSimReadConfig({ recentFloorCount, maxContextChars, defaultBaseTurns: 2 });
  const { knowledge, excerpt, render } = castContext(state, candidates, floor);
  const turnText = recentTurns(chat, cfg.turns, { customStoryTags, customExcludeTags, promptOnlyRegexes })
    .map(t => `【${t.isUser ? '玩家' : t.name}】${excerpt(t.text, cfg.turnCap)}`)
    .join('\n');
  const focusSet = new Set(Array.isArray(directorOut?.focusActors) ? directorOut.focusActors : []);
  const ordered = [...(candidates || [])].sort((a, b) => {
    const fa = focusSet.has(a.actor.name) ? 1 : 0;
    const fb = focusSet.has(b.actor.name) ? 1 : 0;
    return fb - fa;
  });
  const candLines = ordered.map(x => `- ${describeCandidate(state, x, {worldbookDict,snippetLen:cfg.snippetLen,visible:render})}`).join('\n');
  const places = validPlacesText(state, 60);
  const prevSim = recentSimFactsForCandidates(state, ordered, 4, knowledge);
  const macroBrief = formatMacroWorldBrief(state, { visible:render, maxItems: 4, maxChars: cfg.richProfileMode ? 1200 : 340 });

  const prompt = [
    DEFAULT_SIM_PROMPTS.actorSim,
    formatCustomClause(customPrompt),
    '',
    directorOut?.directorNote ? `导演调度要点：${excerpt(directorOut.directorNote, 260)}` : (summarySoFar ? `上一轮概况：${excerpt(summarySoFar, 220)}` : ''),
    '当前活跃暗线：',
    formatActiveArcs(state, excerpt),
    macroBrief ? `\n当前世界动态：\n${macroBrief}` : '',
    prevSim ? `\n上次已完成的行动（不要重复）：\n${prevSim}` : '',
    `\n已知地点：${places}`,
    `\n候选角色：\n${candLines || '（无）'}`,
    `\n现有可传播事实：\n${buildSpreadCandidatesText(state, ordered, knowledge)}`,
    `\n最近剧情：\n${turnText || '（无）'}`,
  ].filter(Boolean).join('\n');

  return render(prompt, cfg.budget);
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
  const knowledge = knowledgeView(state,options.floor);
  const cast = options.candidates?.map(x => x.actor.id);

  for (const sp of parsed?.spreads || []) {
    if (spreads.length >= MAX_SPREADS) { droppedSpreads.push({ ...sp, reason: '超过传谣上限' }); continue; }
    const fromActor = actorMap.get(sp.from);
    const toActor = actorMap.get(sp.to);
    if (!fromActor) { droppedSpreads.push({ ...sp, reason: `未知传播者：${sp.from}` }); continue; }
    if (!toActor) { droppedSpreads.push({ ...sp, reason: `未知接收者：${sp.to}` }); continue; }
    if (fromActor.id === toActor.id) { droppedSpreads.push({ ...sp, reason: '不能自己传给自己' }); continue; }
    if (!factSet.has(sp.factId)) { droppedSpreads.push({ ...sp, reason: `未知事实：${sp.factId}` }); continue; }
    const source = knowledge.get(fromActor.id, sp.factId);
    if (!source || (cast && (!cast.includes(fromActor.id) || !knowledge.shared(cast, sp.factId)))) {
      droppedSpreads.push({ ...sp, reason: `传播者不知情：${sp.from} 未获知 ${sp.factId}` });
      continue;
    }
    if (!['HEARSAY','RUMOR_FALSE'].includes(sp.mode || 'HEARSAY')) {
      droppedSpreads.push({...sp,reason:'传播类型未知'});continue;
    }
    // Only a sender's actual evidence may appear in a statement to a recipient.
    if (sp.distortedContent && knowledge.redact(sp.distortedContent,[fromActor.id])!==sp.distortedContent) {
      droppedSpreads.push({...sp,reason:'转述超出发送者所知'});continue;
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
export function receiveMail(state,floor,actions){
  if(!state.living?.mail?.length)return false;
  return actions.refreshMail(state,floor,true,appendGrant,knowledgeView(state,floor));
}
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

  const created=meta.created||[];
  const evStat = applySimEvents(state, vetted.events || [], {floor,gate:meta.gate,created});
  if(!meta.created)linkActions(created,meta.dependencies);
  result.facts += evStat.facts;
  result.grants += evStat.grants;
  result.skipped += evStat.skipped;

  const knowledge = knowledgeView(state,floor);
  for (const sp of vetted.spreads || []) {
    const report = relay(knowledge.get(sp.fromId, sp.factId), sp.mode, sp.distortedContent);
    if (!report || sp.fromId === sp.toId || !state.actors.some(a => a.id === sp.toId)) {
      result.skipped++;
      continue;
    }
    const channel=meta.gate?.delivery(sp);
    if(meta.gate&&!channel){result.skipped++;continue}
    const letter={factId:sp.factId,actorId:sp.toId,...report,sourceNpcId:sp.fromId,simulated:true,
      basisFactIds:[],noticedCue:null};
    if(channel?.ms>0){
      if(meta.gate.queue(state,channel,letter,floor))result.spreads++;
      else result.skipped++;
      continue;
    }
    const added=appendGrant(state,{...letter,routeFactId:channel?.route,knownAtDay:day,knownAtFloor:floor});
    if (!added) { result.skipped++; continue; }
    result.spreads++;
    result.grants++;
  }

  return result;
}

/** Step 3：组装「整理压缩官」提示词（仅在积压过多或暗线需归档时调用） */
export function buildCompactPrompt({floor, state }) {
  const visible=publicExcerpt(state,floor);
  const arcsText = ensureArcs({...state}).map(a =>
    `- [${a.id}]（${a.status} ${a.stage}/${a.maxStage}）${visible(a.title)}｜摘要：${visible(a.summary) || '无'}｜伏笔：${visible(a.nextHook) || '无'}`,
  ).join('\n') || '（无）';

  const recentSimFacts = (state?.facts || [])
    .filter(f => f.origin === 'sim' && !f.isSecret && !f.isFalse && !f.requiresAbilities?.length)
    .slice(-25)
    .map(f => `- ${clip(visible(f.content), 80)}`)
    .join('\n') || '（无）';

  const prompt = [
    DEFAULT_SIM_PROMPTS.compactor,
    '',
    state?.worldDigest ? `既有世界纪要：${clip(visible(state.worldDigest), 220)}` : '',
    `\n全部暗线：\n${arcsText}`,
    `\n近期后台事件：\n${recentSimFacts}`,
  ].filter(Boolean).join('\n');

  return knowledgeView(state,floor).redact(prompt, []).slice(0, MAX_CONTEXT_CHARS);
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
  if (budgetRemaining < 2) {
    return {ok:true, skipped:'剩余额度不足以完成选角和行动，未发出请求', callsUsed:0, steps:[], events:[]};
  }

  ensureArcs(state);
  const started = Date.now();
  let callsUsed = 0;
  const steps = [];
  let lastModel = '';

  // Step 1：世界导演
  const dirPrompt = buildDirectorPrompt({floor,
    state, chat, candidates, worldbookDict, summarySoFar, customPrompt,
    customStoryTags, customExcludeTags, promptOnlyRegexes, worldLore, books, recentFloorCount, maxContextChars,
    ...options.material?.(candidates),
  });
  if(provider.reserve){
    // Price all potentially visible spans before asking the director. A single
    // chosen perspective can see more evidence than the full cast shares.
    const actor=buildActorSimPrompt({floor,...options,...options.material?.(candidates),directorOut:{directorNote:'占'.repeat(260)}});
    const count=Math.min(16,state.facts.length);
    const variable=candidates.length>1?(count*(215+Math.max(0,...state.facts.slice(-16).map(f=>byteCount(String(f.id)))))+
      state.facts.filter(x=>x.isSecret||x.requiresAbilities?.length).reduce((n,x)=>n+byteCount(String(x.content||'')),0)):0;
    await provider.reserve([{purpose:'world-director',prompt:dirPrompt},
      {purpose:'world-actor-sim',prompt:actor,extraBytes:Math.min(variable,3*(maxContextChars||MAX_CONTEXT_CHARS))}]);
  }
  const res1 = await provider.complete({ prompt: dirPrompt, maxTokens: 3072, purpose: 'world-director' });
  callsUsed++;
  lastModel = res1.model || '';
  const dirParsed = parseDirectorResult(readable(res1));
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


  const chosen = candidates.filter(x => dirParsed.focusActors.includes(x.actor.name));
  if (provider.meter) provider.meter.run.selected = chosen.length;
  if (!chosen.length) return {ok:true, skipped:noCastReason(res1,dirParsed.focusActors), callsUsed, steps, arcsChanged:{created:0,updated:0},
    events:[], dropped:[], moves:[], spreads:[], cast:[], summary:dirParsed.directorNote || summarySoFar, model:lastModel};


  // Step 2：角色演绎与传谣
  const simPrompt = buildActorSimPrompt({floor,
    state, chat, candidates:chosen, directorOut: dirParsed, worldbookDict, summarySoFar,
    ...options.material?.(chosen),
    customPrompt, customStoryTags, customExcludeTags, promptOnlyRegexes, recentFloorCount, maxContextChars,
  });
  let res2;
  try {
    res2 = await provider.complete({ prompt: simPrompt, maxTokens: 3072, purpose: 'world-actor-sim',cast:chosen.map(x=>x.actor.name) });
  } catch (err) {
    err.callsUsed = callsUsed;
    throw err;
  }
  callsUsed++;
  if (res2.model) lastModel = res2.model;
  const simParsed = parseActorSimResult(readable(res2));
  if (simParsed.error) {
    return {
      ok: false,
      callsUsed,
      steps: [...steps, 'actor-sim:fail'],
      error: '演绎步骤解析失败：' + simParsed.error,
      elapsedMs: Date.now() - started,
      events: [], dropped: [], moves: [], spreads: [],
      arcsChanged:{created:0,updated:0},
      summary: summarySoFar,
      model: lastModel,
    };
  }
  steps.push('actor-sim:ok');
  const vetted = vetActorSimResult(simParsed, state, { floor,excludeActorIds, excludeActorNames, worldbookDict, candidates:chosen });
  const {dependencies,...outcome}=batchScope(state,chosen,res2,vetted,floor);
  const plan=directorFor(dirParsed,res2.gate?.delayed||res2.gate?.partial?[]:outcome.completed,!res2.gate?.delayed&&!outcome.partial&&outcome.completed.length>0);
  const arcsChanged=applyDirectorUpdates(state,plan,{floor});
  applyProfileShifts(state,plan.profileShifts,{floor,gate:res1.growthGate,world:options.world});
  const applied=applyActorSimResult(state,vetted,{floor,gate:res2.gate,dependencies});
  if(outcome.partial){simParsed.summary='';simParsed.publicRipple=''}
  if(simParsed.publicRipple)recordPublicRipple(state,simParsed.publicRipple,floor);

  // Step 3：整理压缩官（仅在触发压缩阈值且今日预算允许时执行）
  let compacted = null;
  if (!outcome.partial && !res2.gate?.delayed && !options.isolated && needsCompaction(state) && (budgetRemaining - callsUsed) >= 1) {
    try {
      const compactPrompt = buildCompactPrompt({floor,state:options.material?{...state,arcs:[],worldDigest:''}:state});
      const res3 = await provider.complete({ prompt: compactPrompt, maxTokens: 1600, purpose: 'world-compactor' });
      callsUsed++;
      if (res3.model) lastModel = res3.model;
      const compactParsed = parseCompactResult(readable(res3));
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

  const outSummary=simParsed.summary||summarySoFar;
  if(!compacted&&simParsed.summary){
    state.worldDigest=clip(simParsed.summary,500);
  }

  return {
    ok: true,
    ...outcome,
    partial:outcome.partial||steps.some(s=>s==='compactor:error'||s==='compactor:fail'),
    optional:steps.some(s=>s==='compactor:error'||s==='compactor:fail')?['可选整理未完成']:[],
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
export function buildDeepDirectorPrompt({floor,
  state, chat = [], candidates = [], worldbookDict = null,
  targetActors = 3, summarySoFar = '', customPrompt = '', customStoryTags = [],
  customExcludeTags = [], promptOnlyRegexes = [], worldLore = '', books = null, recentFloorCount, maxContextChars,
}) {
  const cfg = resolveSimReadConfig({ recentFloorCount, maxContextChars, defaultBaseTurns: 4 });
  const { knowledge, excerpt, render } = castContext(state, candidates, floor);
  const turnText = recentTurns(chat, cfg.turns, { customStoryTags, customExcludeTags, promptOnlyRegexes })
    .map(t => `【${t.isUser ? '玩家' : t.name}】${excerpt(t.text, cfg.turnCap)}`)
    .join('\n');
  const candLines = (candidates || [])
    .map(x => `- ${describeCandidate(state, x, {worldbookDict,snippetLen:cfg.snippetLen,visible:render})}`)
    .join('\n');
  const places = validPlacesText(state, 60);
  const digest = String(state?.worldDigest || '').trim();
  const prevSim = recentSimFactsForCandidates(state, candidates, 5, knowledge);
  const macroBrief = formatMacroWorldBrief(state, { visible:render, maxItems: 4, maxChars: cfg.richProfileMode ? 1600 : 400 });
  const loreText = worldLore || (books && cfg.loreCap > 0 ? extractWorldLoreSummary(books, { maxChars: cfg.loreCap }) : '');

  const prompt = [
    DEFAULT_SIM_PROMPTS.deepDirector,
    `\n本轮最多选择 ${targetActors} 位离线角色，可少选或不选。`,
    formatCustomClause(customPrompt),
    '',
    '当前活跃暗线：',
    formatActiveArcs(state, excerpt),
    macroBrief ? `\n当前世界动态：\n${macroBrief}` : '',
    loreText ? `\n背景和组织设定摘要：\n${loreText}` : '',
    digest ? `\n世界背景纪要：${excerpt(digest, 360)}` : '',
    summarySoFar ? `\n上轮世界概况：${excerpt(summarySoFar, 300)}` : '',
    prevSim ? `\n上次已完成的行动（不要重复）：\n${prevSim}` : '',
    `\n已知地点：${places}`,
    `\n候选离线角色（已自动排除主角与在场同伴）：\n${candLines || '（无）'}`,
    `\n最近主线剧情：\n${turnText || '（无）'}`,
  ].filter(Boolean).join('\n');

  return render(prompt, cfg.budget);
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
      placeHint: clip(item?.placeHint||'',80),
      dependsOn:tagsOf(item?.dependsOn),
      explicit:Array.isArray(item?.dependsOn),
      basisFactId:item?.basisFactId,
    }))
    .filter(x => x.who);
  const interactions = (Array.isArray(obj?.interactions) ? obj.interactions : [])
    .slice(0, 2)
    .map(it => ({
      from: String(it?.from || '').trim(),
      to: String(it?.to || '').trim(),
      channel: String(it?.channel || '').trim().toLowerCase(),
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
 * 当面交流需要同地证据。异地传讯必须单独提出，不能把见面计划自动改成已送达的消息。
 */
export function vetInteractions(interactions = [], state = {}, options = {}) {
  const actorsByName = new Map();
  for(const a of state?.actors || []) if(a?.name)
    actorsByName.set(a.name,actorsByName.has(a.name)?null:a);
  const placeMap = new Map((state?.places || []).map(p => [p.id, p]));
  const excluded = buildExcludeNameSet(state, options);
  const out = [];

  for (const it of (Array.isArray(interactions) ? interactions : []).slice(0, 2)) {
    const fromA = actorsByName.get(it?.from);
    const toA = actorsByName.get(it?.to);
    if (!fromA || !toA || fromA.id === toA.id) continue;
    if (excluded.has(fromA.name.toLowerCase()) || excluded.has(toA.name.toLowerCase())) continue;

    const channel = it.channel;
    if (channel !== 'message' && channel !== 'in_person') continue;
    if (channel === 'in_person') {
      if (!fromA.place || !placeMap.has(fromA.place) || fromA.place !== toA.place) continue;
    }
    out.push({
      from: fromA.name,
      to: toA.name,
      channel,
      downgraded: false,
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
export function buildDeepActorPrompt({floor,
  state, actor, castItem = {}, worldbookDict = null,
  eventsPerActor = 1, customPrompt = '', directorNote = '',
  incomingContacts = [], outgoingContacts = [], maxContextChars,
}) {
  if (!state || !actor) return '';
  const cfg = resolveSimReadConfig({ recentFloorCount: DEFAULT_SIM_RECENT_FLOORS, maxContextChars });
  const { knowledge, excerpt, render } = castContext(state, [{actor}],floor);
  const personal = knowledge.forActor(actor.id);
  const placeMap = new Map((state.places || []).map(p => [p.id, p.name]));

  // 严格只取出「该角色本人可见」的近期记忆，若是传谣/误判只给扭曲文本
  const ownMemories = [];
  const spreadable = [];
  const prevSimSelf = [];
  const facts = state.facts || [];
  const memLimit = 16;
  for (let i = facts.length - 1; i >= 0 && ownMemories.length < memLimit; i--) {
    const f = facts[i];
    if (!f || f.retracted || f.pendingHistory) continue;
    const view = personal.get(f.id);
    if (!view) continue;
    const displayText = narrativeText(view);
    const pName = view.original && ['ACTOR','WITNESS'].includes(view.kind) && f.placeId ? placeMap.get(f.placeId) : '';
    const expired = expiredInPrompt(f, state);
    const line = `- [${f.id}]${pName ? `(${pName})` : ''} ${clip(displayText, 300)}${expired ? '（已过期，仅作历史记录，不再作为现行安排）' : ''}`;
    ownMemories.push(line);
    if (!expired && spreadable.length < 6) spreadable.push(line);
    if (view.kind === 'ACTOR' && f.origin === 'sim' && f.entities?.[0] === actor.id && prevSimSelf.length < 3) {
      prevSimSelf.push('- ' + (expired ? '[已过期历史] ' : '') + clip(displayText, 200));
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

  const myArcs = activeArcs({...state})
    .filter(arc => Array.isArray(arc.actors) && arc.actors.includes(actor.id))
    .map(arc => `- ${render(arc.title)}（${arc.stage}/${arc.maxStage}）：${excerpt(arc.nextHook || arc.summary, 180)}`)
    .join('\n');

  const macroBrief = formatMacroWorldBrief(state, { visible:render, maxItems: 4, maxChars: 1400 });
  const incomingText = (incomingContacts || [])
    .map(c => `- [来自 ${c.from}（${c.channel === 'in_person' ? '当面对话' : '收到消息'}）] ${render(c.text)}`)
    .join('\n');
  const outgoingText = (outgoingContacts || [])
    .map(c => `- 对象「${c.to}」｜方式：${c.channel === 'in_person' ? '当面接触' : '远程联系'}${c.topic ? `｜议题：${render(c.topic)}` : ''}`)
    .join('\n');

  const idList = Array.isArray(actor.identities) && actor.identities.length > 1
    ? actor.identities.map(x => {
        const tag = x.isPublic !== false
          ? '公开身份'
          : `未公开的身份(仅:${(x.knownBy || []).map(k => (state.actors || []).find(a => a.id === k)?.name || k).filter(Boolean).join('、') || '本人'}知晓)`;
        return `- ${x.name} [${tag}]${actor.activeIdentity === x.name ? ' ← 当前对外激活' : ''}`;
      }).join('\n')
    : '';
  const recentFlags = formatRecentActorFlags(state, actor.name, 5);
  const activeWorld = state.clock?.timeline?.rows?.[floor]?.world || actor.world || null;
  const liveGoal = effectiveActorGoal(actor, state, { floor, world: activeWorld, knowledge });
  const liveDynamicProfile = effectiveDynamicProfile(actor, state, { floor, world: activeWorld, knowledge });
  const prompt = [
    DEFAULT_SIM_PROMPTS.deepActor,
    `\n你的角色名：${actor.name}${(actor.aliases || []).length ? `（别名：${actor.aliases.slice(0, 4).join('、')}）` : ''}`,
    `当前所在地：${curPlace}${actor.faction ? `｜所属势力：${actor.faction}` : ''}${liveGoal ? `｜当前目标：${render(liveGoal)}` : ''}`,
    idList ? `\n【你的多面身份与知情边界（你的记忆在全部身份间完全互通，但绝不可对不知情者主动说破未公开的身份关系）】\n${idList}` : '',
    liveDynamicProfile ? `\n【你当前的性格状态与成长演进（最高优先，与早期背景冲突时以当前情况为准）】\n${render(liveDynamicProfile)}` : '',
    recentFlags ? `\n【近期人际态度与关系变化】\n${recentFlags}` : '',
    profileText ? `\n【早期初始背景参考（仅作早期底色，优先级低于上述动态成长与最新剧情）】\n${profileText}` : '',
    `\n【本轮可产出的事件上限】：${eventsPerActor} 条（仅记录有依据的变化，允许零条）`,
    castItem?.hook ? `【当前行动依据】${excerpt(castItem.hook, 260)}${castItem.placeHint ? `（相关地点：${castItem.placeHint}）` : ''}` : '',
    incomingText ? `\n【刚刚参与的对话或收到的消息（仅含非机密内容）】\n${incomingText}` : '',
    outgoingText ? `\n【本轮需接触/回应的对象（可用 messageTo 表达）】\n${outgoingText}` : '',
    directorNote ? `【环境气氛参考】${excerpt(directorNote, 260)}` : '',
    macroBrief ? `\n【你能观察到的外部变化】\n${macroBrief}` : '',
    myArcs ? `\n【你正在参与的暗线】\n${myArcs}` : '',
    prevSimSelf.length ? `\n【你上轮已演过的事（严禁重复或原地打转）】\n${prevSimSelf.join('\n')}` : '',
    `\n【你本人的近期记忆（听到的消息或推测不一定准确）】\n${ownMemories.join('\n') || '（暂无额外记忆）'}`,
    spreadable.length ? `\n【你本人可向他人转述的 factId】\n${spreadable.join('\n')}` : '',
    formatCustomClause(customPrompt),
    `\n已知地点表：${placesText}`,
    `已知其他角色（传谣/同场见证人/联系对象仅限此表或你本人）：${otherActorsText}`,
  ].filter(Boolean).join('\n');

  return render(prompt, cfg.budget);
}

/** 解析单角色独立演绎结果 */
export function parseDeepActorResult(text, actorName) {
  const json = extractJson(text);
  if (!json) return { events: [], moveTo: '', goal: '', profileShift: '', spreads: [], messageTo: [], approachCue: null, rippleHint: '', error: '没有找到 JSON' };
  let obj;
  try { obj = JSON.parse(json); } catch (e) {
    return { events: [], moveTo: '', goal: '', profileShift: '', spreads: [], messageTo: [], approachCue: null, rippleHint: '', error: 'JSON 解析失败：' + e.message };
  }
  if (!Array.isArray(obj?.events) || obj.events.some(e=>typeof e?.what!=='string'||!e.what.trim()))
    return {error:'缺少有效的行动列表'};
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
export function buildDeepSynthPrompt({floor, state, directorNote = '', actorOutcomes = [], summarySoFar = '' }) {
  const {excerpt,render}=castContext(state,[],floor);
  const outcomeLines = (actorOutcomes || []).map(o => {
    const bits = [`【${o.actorName}】`];
    if (o.moveTo) bits.push(`移动→${o.moveTo}`);
    // Goals and undisclosed actions stay with the individual, not the public digest.
    for (const e of o.events || []) {
      if (e.isSecret) {
        if (e.visibleClue && !e.visibleClue.includes(e.what)) bits.push('可见痕迹：' + render(e.visibleClue));
        continue;
      }
      const sec = '[公开]';
      bits.push(`${e.where ? `@${e.where} ` : ''}${render(e.what)}${sec}`);
    }
    if (o.rippleHint) bits.push(`公开线索=${render(o.rippleHint)}`);
    return `- ${bits.join('；')}`;
  }).join('\n');

  const prompt = [
    DEFAULT_SIM_PROMPTS.deepSynth,
    '',
    '当前活跃暗线：',
    formatActiveArcs(state, excerpt),
    directorNote ? `\n导演开场基调：${excerpt(directorNote, 260)}` : '',
    summarySoFar ? `上一轮概况：${excerpt(summarySoFar, 260)}` : '',
    `\n本轮各角色独立演绎实况：\n${outcomeLines || '（本轮无有效角色产出）'}`,
  ].filter(Boolean).join('\n');

  return render(prompt,16000);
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
 * 按完整步骤预留，不足时在发送前返回。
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

  const actualTarget=Math.min(wantActors,workingCandidates.length);
  if(budgetRemaining<actualTarget+2)return {ok:true,skipped:'额度不足以完成选角、个人行动和汇总，未发送',
    callsUsed:0,steps:[],events:[],dropped:[],moves:[],spreads:[],summary:''};
  const budgetTrimmedTo=null;

  const started = Date.now();
  let callsUsed = 0;
  const steps = [];
  let lastModel = '';

  // ── 阶段 1：总导演统筹暗线与选角 ──
  onProgress?.(`深度剧场（1/${actualTarget + 2}）：总导演正在统筹暗线与选角…`);
  const personal=actor=>options.material?.([{actor,task:{}}]);
  const dirPrompt = buildDeepDirectorPrompt({floor,
    state, chat, candidates: workingCandidates, worldbookDict,
    targetActors: actualTarget, summarySoFar, customPrompt, customStoryTags,
    customExcludeTags, promptOnlyRegexes, worldLore, books, recentFloorCount, maxContextChars,
    ...options.material?.(candidates),
  });
  if(provider.reserve) {
    // Actor prompts read the same baseline until adjudication. Only the hook,
    // short contacts and director note vary. Allow for all permitted contacts.
    const widest=workingCandidates.map(({actor})=>({
      purpose:'world-deep-actor:'+actor.name,
      prompt:buildDeepActorPrompt({floor,state,actor,worldbookDict,eventsPerActor:perActorEvents,customPrompt,maxContextChars,...personal(actor)}),
    })).sort((a,b)=>byteCount(b.prompt+b.purpose)-byteCount(a.prompt+a.purpose))[0];
    const longest=Math.max(...workingCandidates.map(x=>byteCount(x.actor.name)));
    const deliveries=actualTarget>1?2*perActorEvents+2*(actualTarget-1):0;
    const extraBytes=2200+deliveries*(800+longest)+(actualTarget>1?2*(240+longest):0);
    await provider.reserve([{purpose:'world-deep-director',prompt:dirPrompt},
      ...Array.from({length:actualTarget},()=>({...widest,extraBytes})),
      // The summary template caps its body at 16,000 UTF-16 code units.
      {purpose:'world-deep-synth',prompt:'',extraBytes:48000+6000}]);
  }
  const resDir = await provider.complete({ prompt: dirPrompt, maxTokens: 3072, purpose: 'world-deep-director' });
  callsUsed++;
  lastModel = resDir.model || '';
  const dirParsed = parseDeepDirectorResult(readable(resDir));
  if (dirParsed.error) {
    return {
      ok: false, callsUsed, steps: ['deep-director:fail'],
      error: '深度剧场总导演解析失败：' + dirParsed.error,
      elapsedMs: Date.now() - started,
      events: [], dropped: [], moves: [], spreads: [], summary: '', model: lastModel,
    };
  }
  steps.push('deep-director:ok');
  // No plan is persisted until the actions it depends on have been accepted.

  // 仅校验导演实际选角（绝不选主角/在场同伴/不存在角色）
  const candByName = new Map(workingCandidates.map(c => [c.actor.name, c]));
  const rawQueue = [];
  const pickedNames = new Set();
  for (const item of dirParsed.cast || []) {
    if (rawQueue.length >= actualTarget) break;
    if (!candByName.has(item.who) || pickedNames.has(item.who) || excludedSet.has(item.who.toLowerCase())) continue;
    pickedNames.add(item.who);
    const source=candByName.get(item.who);
    const dependsOn=[...new Set([...item.dependsOn,...tagsOf(source.task?.dependsOn)])];
    rawQueue.push({actor:source.actor,castItem:{...item,dependsOn}});
  }
  if (provider.meter) provider.meter.run.selected = rawQueue.length;
  if (!rawQueue.length) return {
    ok:true, skipped:noCastReason(resDir,dirParsed.cast), callsUsed, cast:[], events:[], steps,
  };

  // 空间可行性校验 + 拓扑排序（交互发起方优先于接收方执行）
  const vettedInteractions = vetInteractions((dirParsed.interactions || []).filter(x=>pickedNames.has(x.from)&&pickedNames.has(x.to)), state, {
    excludeActorIds, excludeActorNames: expandedExcludeNames, worldbookDict,
  });
  const dependencies=rawQueue.flatMap(({actor,castItem})=>castItem.dependsOn.map(from=>({from,to:actor.name})));
  const castQueue=orderCastByInteractions(rawQueue,[...vettedInteractions,...dependencies]);
  const allEvents=[],allDropped=[],allMoves=[],allSpreads=[],actorOutcomes=[];
  const inboxByName=new Map(),failed=new Map(),pending=[];
  const totalApplied={facts:0,grants:0,moves:0,spreads:0,skipped:0};
  const knowledge=knowledgeView(state,floor);
  let entryCuesAdded=0;
  for (const {actor,castItem} of castQueue) {
    const who=actor.name;
    const contacts=vettedInteractions.filter(x=>x.to===who);
    const deps=new Set([...castItem.dependsOn,...contacts.map(x=>x.from)]);
    const fail=reason=>{
      failed.set(who,reason);steps.push('deep-actor:'+who+':deferred');
      allDropped.push({who,reason});
    };
    if(provider.valid&&!provider.valid())throw Error('任务失效');
    if(provider.meter?.run.stopped || budgetRemaining<=callsUsed) {
      fail('请求已暂停');continue;
    }
    if([...deps].some(n=>failed.has(n)||!pending.some(p=>p.who===n&&!p.wait))){
      fail('所依赖的行动尚未完成');continue;
    }
    onProgress?.('正在核对「'+who+'」的个人行动…');
    const incomingContacts=inboxByName.get(who)||[];
    const outgoingContacts=vettedInteractions.filter(it=>it.from===who);
    const actorPrompt=buildDeepActorPrompt({floor,
      state,actor,castItem,worldbookDict,eventsPerActor:perActorEvents,customPrompt,directorNote:dirParsed.directorNote,
      incomingContacts,outgoingContacts,maxContextChars,...personal(actor),
    });
    try {
      callsUsed++;
      const reply=await provider.complete({prompt:actorPrompt,maxTokens:3072,purpose:'world-deep-actor:'+who,cast:[...pickedNames]});
      if(reply.model)lastModel=reply.model;
      const parsed=parseDeepActorResult(readable(reply),who);
      if(parsed.error){fail('个人回复结构不完整');continue}
      const response=metadata(reply);
      const d=Array.isArray(response.decisions)&&response.decisions.find(x=>x?.who===who);
      const quiet=!parsed.events.length&&!parsed.moveTo&&!parsed.spreads.length&&!parsed.goal&&
        !parsed.profileShift&&!parsed.approachCue&&!parsed.messageTo.length;
      const wait=quiet&&d?.action==='wait'&&!!String(d.reason||'').trim();
      // events:[] is a complete legacy answer. It supplies no proof for a
      // dependent action or a change proposed by the director.
      const unchanged=quiet&&!wait;
      const proof=response.basisFactId||castItem.basisFactId||d?.basisFactId;
      for(const row of [response,...response.events,d])for(const prerequisite of tagsOf(row?.dependsOn))deps.add(prerequisite);
      for(const message of incomingContacts)deps.add(message.from);
      const named=[parsed.goal,parsed.profileShift,parsed.approachCue?.intent,parsed.rippleHint,
        ...(d?[d.reason,d.next]:[])].join(' ');
      for(const other of pickedNames)if(other!==who&&(named.includes(other)||parsed.events.some(e=>mentionsPeer(e,other,reply.gate))))deps.add(other);
      const vetted=vetActorSimResult({
        events:parsed.events.slice(0,perActorEvents),
        moves:parsed.moveTo?[{who,to:parsed.moveTo}]:[],spreads:parsed.spreads,
      },state,{floor,excludeActorIds,excludeActorNames:expandedExcludeNames,worldbookDict});
      if(vetted.droppedEvents.length||vetted.droppedMoves.length||vetted.droppedSpreads.length||
          parsed.events.length>perActorEvents){
        fail('个人行动未完整通过校验');continue;
      }
      if([...deps].some(x=>!pickedNames.has(x)||failed.has(x))){fail('所依赖的行动不可用');continue}
      // A message can inform this round only along an approved contact. No
      // grants or mutations are made while the other replies are pending.
      const push=(to,channel,text)=>{
        if(!text||to===who||!pickedNames.has(to))return;
        const list=inboxByName.get(to)||[];
        list.push({from:who,channel,text:clip(text,240)});
        inboxByName.set(to,list);
      };
      for(const it of outgoingContacts)for(const ev of vetted.events) {
        if(!ev.isSecret && it.channel==='in_person' && ev.witnesses?.includes(it.to))
          push(it.to,it.channel,who+ev.what);
      }
      for(const msg of parsed.messageTo){
        const it=outgoingContacts.find(x=>x.to===msg.to);
        if(it)push(msg.to,it.channel,msg.content);
      }
      pending.push({beforeFailure:failed.size===0,who,actor,parsed,vetted,reply,deps,proof,wait:quiet,unchanged,
        explicit:castItem.explicit||Array.isArray(response.dependsOn)||response.events.some(e=>Array.isArray(e.dependsOn))});
    } catch {
      if(provider.valid&&!provider.valid())throw Error('任务失效');
      fail('个人演绎失败或回执不完整');
    }
  }
  // Deep replies are reviewed separately. Resolve competing offers together
  // before any character or dependent can commit an outcome.
  const offers=new Map();
  const slotOwners=new Map();
  for(const row of pending)for(const e of row.vetted.events){
    const effect=row.reply.gate?.effectFor?.(e);
    if(effect?.kind!=='hire')continue;
    const other=offers.get(effect.key);
    if(other&&other!==row.who){
      for(const who of [other,row.who])failed.set(who,'同一名额有多个有效录用依据');
    }else offers.set(effect.key,row.who);
  }
  for(const row of pending)for(const sc of row.reply.gate?.slotClaims||[]){
    if(!sc?.slotKey)continue;
    let set=slotOwners.get(sc.slotKey);
    if(!set){set=new Set();slotOwners.set(sc.slotKey,set)}
    set.add(row.who);
  }
  for(const set of slotOwners.values()){
    if(set.size>1)for(const who of set)failed.set(who,'同一稀缺名额有多个竞争者');
  }
  let scope=actionScope(state,pending,failed,knowledge,floor);
  if(scope.partial){
    for(const row of pending){
      // Older single-role replies have no dependency field. Keep an
      // established solo task only with its own prior goal and no cross-result
      // or side channel. Otherwise require evidence or an explicit decision.
      const {actor,parsed,who}=row;
      const standalone=actor.goal&&!row.deps.size&&!parsed.spreads.length&&!parsed.messageTo.length&&
        !parsed.rippleHint&&!parsed.approachCue&&!parsed.profileShift&&
        parsed.events.every(e=>e.witnesses.every(n=>n===who))&&
        (!parsed.events.length||row.beforeFailure&&Number.isFinite(actor.lastSeenFloor)&&actor.lastSeenFloor<=floor);
      if(!row.wait&&!row.proof&&!row.explicit&&!standalone&&!failed.has(who))failed.set(who,'缺少独立行动依据');
      if(row.vetted.spreads.some(s=>failed.has(s.to)))failed.set(who,'消息接收人未完成');
    }
    scope=actionScope(state,pending,failed,knowledge,floor);
  }
  let partial=scope.partial||pending.some(row=>row.reply.gate?.partial);
  if(!scope.accepted.size)return {ok:false,depth:'deep',error:'本轮所有角色的必要行动均未完成',
    callsUsed,steps,events:[],dropped:allDropped,moves:[],spreads:[],summary:summarySoFar,deferred:scope.deferred};

  const unchanged=[];
  const created=[];
  for(const {who,actor,parsed,vetted,reply,proof,deps,wait,unchanged:quiet} of pending){
    if(!scope.accepted.has(who))continue;
    if(quiet){
      unchanged.push(who);
      steps.push('deep-actor:'+who+':unchanged');
      continue;
    }
    reply.acceptPolicy?.([who],partial);
    if(wait){
      steps.push('deep-actor:'+who+':wait');
      continue;
    }
    // A partial round cannot validate a director's cross-role changes.
    if(!partial&&!reply.gate?.delayed){
      const plan=directorFor(dirParsed,[who],false);
      applyDirectorUpdates(state,plan,{floor});
      applyProfileShifts(state,plan.profileShifts,{floor,gate:resDir.growthGate,world:options.world});
    }
    for(const e of vetted.events){
      delete e.advanceBasis;
      if(proof&&!deps.size)e.advanceBasis=proof;
      bindJourney(state,e,reply.gate);
    }
    const applied=applyActorSimResult(state,vetted,{floor,gate:reply.gate,created});
    for(const k of Object.keys(totalApplied))totalApplied[k]+=applied[k]||0;
    if(parsed.goal){
      const goal=clip(parsed.goal,40);
      const nextGoal=/^(?:无|暂无|已完成|已达成|清空|none)$/i.test(goal)?null:goal;
      const gGroups=reply.gate?.goalGroupsFor?.(who);
      if(Number.isFinite(floor)&&actor.goalUpdatedFloor!==floor){
        actor.goalHistory=[...(actor.goalHistory||[]),{floor,goal:nextGoal,prior:actor.goal??null,priorFloor:actor.goalUpdatedFloor??null,...(gGroups?.length?{causeGroups:gGroups}:{}) }].slice(-8);
      }
      actor.goal=nextGoal;
      if(Number.isFinite(floor))actor.goalUpdatedFloor=floor;
    }
    const growthEntry=reply.gate?.growthFor?.(who);
    if(parsed.profileShift&&(!reply.gate?.growthFor||growthEntry)){
      updateActorDynamicProfile(actor,parsed.profileShift,{floor,growth:growthEntry,state,world:options.world});
    }
    if(Number.isFinite(floor))actor.lastSimFloor=floor;
    if(!partial&&parsed.approachCue&&recordEntryCue(state,{actorId:actor.id,actorName:actor.name,...parsed.approachCue,floor}))entryCuesAdded++;
    allEvents.push(...vetted.events);allMoves.push(...vetted.moves);allSpreads.push(...vetted.spreads);
    actorOutcomes.push({actorName:who,events:vetted.events,moveTo:vetted.moves[0]?.to||'',
      goal:parsed.goal||'',rippleHint:parsed.rippleHint||''});
    steps.push('deep-actor:'+who+':ok');
  }
  linkActions(created,new Map(pending.map(x=>[x.who,x.deps])));
  const delayed=pending.some(row=>row.reply.gate?.delayed);
  const arcsChanged=partial||delayed||!actorOutcomes.length?{updated:0,created:0}:
    applyDirectorUpdates(state,{...directorFor(dirParsed,scope.completed,true),actorGoals:[]},{floor});
  const optional=[];


  // ── 阶段 3：合流汇总官收束暗线与公开外界风声 ──
  let finalSummary = '';
  const recordedRipples = [];
  if (!partial && !delayed && (actorOutcomes.length||unchanged.length) && (budgetRemaining - callsUsed) >= 1) {
    onProgress?.(`深度剧场（${castQueue.length + 2}/${castQueue.length + 2}）：合流汇总官正在收束暗线与外界风声…`);
    try {
      const synthPrompt = buildDeepSynthPrompt({floor,
        state:options.material?{...state,arcs:[]}:state, actorOutcomes,
        directorNote: !options.material&&actorOutcomes.length?dirParsed.directorNote:'', summarySoFar:options.material?'':summarySoFar,
      });
      callsUsed++;
      const resSynth = await provider.complete({ prompt: synthPrompt, maxTokens: 3072, purpose: 'world-deep-synth' });
      if (resSynth.model) lastModel = resSynth.model;
      const synthParsed=parseDeepSynthResult(readable(resSynth));
      if(!synthParsed.error&&!actorOutcomes.length) {
        steps.push('deep-synth:unchanged');
      } else if (!synthParsed.error) {
        const synArc = applyDirectorUpdates(state, directorFor(synthParsed,scope.completed,true), { floor });
        arcsChanged.updated += synArc.updated;
        arcsChanged.created += synArc.created;
        for (const rip of synthParsed.publicRipples) {
          if (recordPublicRipple(state, rip, floor)) recordedRipples.push(rip);
          else if (!recordedRipples.includes(rip)) recordedRipples.push(rip);
        }
        finalSummary = synthParsed.summary;
        steps.push('deep-synth:ok');
      } else {
        partial=true;
        steps.push('deep-synth:fail');
      }
    } catch (err) {
      partial=true;
      steps.push('deep-synth:error');
    }
  }

  if(steps.some(s=>s==='deep-synth:error'||s==='deep-synth:fail'))optional.push('汇总未完成');
  if (!partial && !delayed && !recordedRipples.length) {
    for (const o of actorOutcomes) {
      if (o.rippleHint && recordedRipples.length < 2) {
        recordPublicRipple(state, o.rippleHint, floor);
        recordedRipples.push(o.rippleHint);
      }
    }
  }
  if (!finalSummary&&!delayed) {
    const bits = actorOutcomes
      .flatMap(o => (o.events || []).slice(0, 1).map(e => `${o.actorName}${e.isSecret ? '暗中有所行动' : e.what}`))
      .slice(0, 3);
    finalSummary = bits.join('；') || summarySoFar;
  }
  if (finalSummary) state.worldDigest = clip(finalSummary, 500);

  return {
    ok:true,partial,completed:scope.completed,idle:scope.idle.filter(who=>!unchanged.includes(who)),unchanged,deferred:scope.deferred,optional,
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
    interactions:vettedInteractions.filter(x=>scope.completed.includes(x.from)&&scope.completed.includes(x.to)),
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
