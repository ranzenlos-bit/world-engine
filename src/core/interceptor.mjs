// src/core/interceptor.mjs
// 提示词拦截的纯逻辑部分：识别注入块、规划遮罩、按需改写。
// 不做任何 IO，方便离线测试。

import { maskText } from './filter.mjs';
import { normalizeEntityName, lookupCanonical } from './normalize.mjs';
import { isHaroGeneratedMessage } from './haroBridge.mjs';
import { isBaiBaiBriefing, isBaiBaiTimeTagPrompt, splitBaiBaiBriefing } from './baibaiBridge.mjs';

/** 消息正文（不同版本字段不同） */
export function messageText(msg) {
  if (!msg) return '';
  if (typeof msg.mes === 'string') return msg.mes;
  if (typeof msg.content === 'string') return msg.content;
  return '';
}

function setMessageText(msg, text) {
  if (typeof msg.mes === 'string') msg.mes = text;
  else if (typeof msg.content === 'string') msg.content = text;
}

function isSystemMsg(msg) {
  return msg?.is_system === true || msg?.role === 'system';
}

function isUserMsg(msg) {
  return msg?.is_user === true || msg?.role === 'user';
}

function isOwnRuleMsg(msg) {
  return msg?.name === 'world-engine:graph-rule' || messageText(msg).startsWith('【本回合建图】');
}

function isWorldFeedMsg(msg) {
  return msg?.name === 'world-engine:world-feed' || messageText(msg).startsWith('【世界动态】');
}

function isSceneEchoMsg(msg) {
  return msg?.name === 'world-engine:scene-echo' || messageText(msg).startsWith('【在场动态回响】');
}

function normalizeActorList(actorIdOrIds) {
  if (typeof actorIdOrIds === 'string') return actorIdOrIds ? [actorIdOrIds] : [];
  if (Array.isArray(actorIdOrIds) || actorIdOrIds instanceof Set) {
    return [...new Set([...actorIdOrIds].filter(id => typeof id === 'string' && id))];
  }
  return [];
}

/**
 * 挑出「注入块」（兼容 ST 原始 chat 数组与 OpenAI ChatCompletion 消息数组）。
 * mode: 'system'（只看 system）/ 'tag'（只看标签命中）/ 'both'
 * 返回 [{ index, text, reason, tag }]
 */
export function collectInjectedMessages(chat, options = {}) {
  const mode = options.mode || (options.onlySystem === false ? 'tag' : 'system');
  const tagPatterns = Array.isArray(options.tagPatterns) ? options.tagPatterns.filter(Boolean) : [];
  const maskWorldFeed = options.maskWorldFeed !== false;
  const maskTaggedOnly = options.maskTaggedOnly === true;
  const skipHaroPrompts = options.skipHaroPrompts !== false;
  const maskBaiBaiBriefings = options.maskBaiBaiBriefings !== false;

  const out = [];
  if (!Array.isArray(chat)) return out;

  chat.forEach((msg, index) => {
    const text = messageText(msg);
    if (!text) return;
    if (isOwnRuleMsg(msg)) return;
    if (isSceneEchoMsg(msg)) return;
    if (isBaiBaiTimeTagPrompt(text)) return;
    if (skipHaroPrompts && isHaroGeneratedMessage(text)) return;
    if (!maskWorldFeed && isWorldFeedMsg(msg)) return;

    const isBaiBai = maskBaiBaiBriefings && isBaiBaiBriefing(text);
    const matchedTag = tagPatterns.find(t => text.includes(t)) || null;
    if (maskTaggedOnly) {
      if (maskWorldFeed && isWorldFeedMsg(msg)) {
        out.push({ index, text, reason: 'world_feed', tag: null });
        return;
      }
      if (isBaiBai) {
        out.push({ index, text, reason: 'baibai_briefing', tag: null });
        return;
      }
      const sysOk = mode === 'system' ? isSystemMsg(msg) : true;
      if (sysOk && matchedTag) {
        out.push({ index, text, reason: `tag:${matchedTag}`, tag: matchedTag });
      }
      return;
    }

    if (isBaiBai) {
      out.push({ index, text, reason: 'baibai_briefing', tag: null });
      return;
    }

    const wantSystem = mode === 'system' || mode === 'both';
    const wantTag = mode === 'tag' || mode === 'both';

    if (wantSystem && isSystemMsg(msg)) {
      out.push({ index, text, reason: 'is_system', tag: matchedTag });
      return;
    }
    if (wantTag && matchedTag) {
      out.push({ index, text, reason: `tag:${matchedTag}`, tag: matchedTag });
    }
  });

  return out;
}

/**
 * 把文本按 <tag>…</tag> 切开，只遮中间正文，保留标签外壳。
 * 找不到配对闭合标签时，遮到文末。
 */
export function splitByTag(text, tag) {
  if (!tag) return null;
  const open = String(tag);
  const close = open.replace('<', '</');
  const i = text.indexOf(open);
  if (i < 0) return null;
  const bodyStart = i + open.length;
  const j = text.indexOf(close, bodyStart);
  const bodyEnd = j < 0 ? text.length : j;
  return {
    head: text.slice(0, bodyStart),
    body: text.slice(bodyStart, bodyEnd),
    tail: text.slice(bodyEnd),
  };
}

/**
 * 若文本内命中了 <tag>…</tag> 标签，逐段遮罩所有匹配标签体，保留标签外壳与标签外内容；
 * 否则对整段文本执行 maskText。
 */
export function maskByTags(state, text, actorIdOrIds, tagPatterns = [], options = {}) {
  const list = Array.isArray(tagPatterns) ? tagPatterns.filter(t => String(t).startsWith('<')) : [];
  let current = String(text || '');
  const allMasked = [];
  let matchedTagBlock = false;

  if (isBaiBaiBriefing(current)) {
    const sp = splitBaiBaiBriefing(current);
    if (sp && sp.body) {
      const res = maskText(state, sp.body, actorIdOrIds, options);
      return { text: sp.head + res.text + sp.tail, masked: res.masked };
    }
  }

  for (const rawTag of list) {
    const open = String(rawTag);
    const close = open.replace('<', '</');
    if (!current.includes(open)) continue;

    let out = '';
    let pos = 0;
    while (pos < current.length) {
      const i = current.indexOf(open, pos);
      if (i < 0) {
        out += current.slice(pos);
        break;
      }
      matchedTagBlock = true;
      const bodyStart = i + open.length;
      const j = current.indexOf(close, bodyStart);
      const bodyEnd = j < 0 ? current.length : j;
      const tailEnd = j < 0 ? current.length : j + close.length;

      const body = current.slice(bodyStart, bodyEnd);
      const res = maskText(state, body, actorIdOrIds, options);
      allMasked.push(...res.masked);

      out += current.slice(pos, bodyStart) + res.text + current.slice(bodyEnd, tailEnd);
      pos = tailEnd;
    }
    current = out;
  }

  if (matchedTagBlock) {
    return { text: current, masked: allMasked };
  }
  const res = maskText(state, current, actorIdOrIds, options);
  return { text: res.text, masked: res.masked };
}

/** 把消息正文换成「不在场」占位 */
const ABSENT_TOKEN = '〔不在场〕';

/**
 * 近楼改写：判断发言角色（或视角集合）在某楼是否在场，不在场就把该楼发送副本替换成占位。
 * 只在「该楼已经建过图」时才判断；没建图的楼层一律保守放行。
 */
export function planFloorMask(state, chat, actorIdOrIds, options = {}) {
  const apply = options.apply === true;
  const speakerName = options.speakerName || '';
  const skipSpeakerNameMatch = options.skipSpeakerNameMatch === true;
  const actorIds = normalizeActorList(actorIdOrIds);
  const facts = state?.facts || [];
  const grants = state?.grants || [];
  const blocks = [];

  if (!actorIds.length || !Array.isArray(chat) || !facts.length || !grants.length) return blocks;

  for (let i = 0; i < chat.length; i++) {
    const m = chat[i];
    if (!m || isSystemMsg(m) || isUserMsg(m)) continue;    // 只处理 AI 剧情楼
    if (!skipSpeakerNameMatch && speakerName && m.name === speakerName) continue; // 自己说的话不遮

    const floorFacts = facts.filter(f => f.floor === i && f.origin !== 'sim');
    if (!floorFacts.length) continue;                       // 该楼没建图 → 放行

    const factIds = new Set(floorFacts.map(f => f.id));
    const present = new Set(
      grants.filter(g => factIds.has(g.factId)).map(g => g.actorId),
    );
    if (!present.size) continue;                            // 没记录谁在场 → 放行
    if (actorIds.some(id => present.has(id))) continue;     // 任一视角角色在场 → 保留

    const text = messageText(m);
    blocks.push({
      index: i,
      reason: 'floor:not-present',
      originalLength: text.length,
      maskedCount: 1,
      masked: [{ sentence: text.slice(0, 40), blockedBy: [...factIds].slice(0, 3) }],
      preview: ABSENT_TOKEN,
      changed: true,
    });
    if (apply) setMessageText(m, ABSENT_TOKEN);
  }
  return blocks;
}

/**
 * 规划遮罩（用于第一阶段 generate_interceptor 或离线整包调用）。
 * 算出每块会被改成什么样，但不写回（除非 apply）。
 */
export function planMask(state, chat, actorIdOrIds, options = {}) {
  const apply = options.apply === true;
  const candidates = collectInjectedMessages(chat, options);
  const tagPatterns = Array.isArray(options.tagPatterns) ? options.tagPatterns.filter(Boolean) : [];
  const blocks = [];
  let changed = false;

  // ① 近楼不在场改写（必须在注入新规则前按原楼层索引执行）
  if (options.maskAbsentFloors) {
    for (const b of planFloorMask(state, chat, actorIdOrIds, {
      apply,
      speakerName: options.speakerName,
      skipSpeakerNameMatch: options.skipSpeakerNameMatch,
    })) {
      blocks.push(b);
      changed = true;
    }
  }

  // ② 注入块逐句遮罩
  for (const c of candidates) {
    const patterns = c.tag ? [c.tag, ...tagPatterns.filter(t => t !== c.tag)] : tagPatterns;
    const res = maskByTags(state, c.text, actorIdOrIds, patterns, options);
    const nextText = res.text;
    const didChange = nextText !== c.text;

    blocks.push({
      index: c.index,
      reason: c.reason,
      tag: c.tag || null,
      originalLength: c.text.length,
      maskedCount: res.masked.length,
      masked: res.masked.map(m => ({
        sentence: String(m.sentence).slice(0, 60),
        blockedBy: m.blockedBy,
      })),
      preview: nextText.slice(0, 120),
      changed: didChange,
    });

    if (didChange) {
      changed = true;
      if (apply) setMessageText(chat[c.index], nextText);
    }
  }

  return {
    blocks,
    changed,
    applied: apply && changed,
    candidateCount: candidates.length,
  };
}

/**
 * 阶段二（CHAT_COMPLETION_PROMPT_READY）：对最终发送给模型的消息数组做逐句遮罩。
 * 自动识别 system 消息（含世界书/数据库注入块）与匹配标签块，跳过插件自身建图规则。
 */
export function planPromptMask(state, messages, actorIdOrIds, options = {}) {
  const mode = options.onlySystem === false ? 'both' : 'system';
  return planMask(state, messages, actorIdOrIds, {
    ...options,
    mode,
    maskAbsentFloors: false,
  });
}

/** 按名字、别名或归一化名解析角色 id */
export function resolveActorId(state, name) {
  if (!state || !name) return null;
  const target = String(name).trim();
  if (!target) return null;
  const norm = normalizeEntityName(target) || target;

  const canonId = lookupCanonical(state, target) || lookupCanonical(state, norm);
  if (canonId && (state.actors || []).some(a => a.id === canonId)) return canonId;

  for (const a of state.actors || []) {
    if (a.name === target || a.name === norm || normalizeEntityName(a.name) === norm) return a.id;
    if (Array.isArray(a.aliases) && a.aliases.some(al => al === target || al === norm || normalizeEntityName(al) === norm)) {
      return a.id;
    }
  }
  return null;
}

/**
 * 统一解析当前防全知视角（适配单角色卡、群聊与世界模拟器卡）。
 * 绝不回落到离线预览下拉框 s.speaker。
 *
 * mode: 'auto'（默认，世界卡自动切最近一楼在场视角）/ 'strict'（严格单角色）
 */
export function resolvePerspective(state, options = {}) {
  const manual = String(options.manualSpeaker || '').trim();
  const charName = String(options.charName || '').trim();
  const userName = String(options.userName || '').trim();
  const mode = options.mode === 'strict' ? 'strict' : 'auto';
  const includeUserInPresent = options.includeUserInPresent === true;

  if (!state) {
    return { kind: 'none', actorIds: [], label: '', skipSpeakerNameMatch: false, skipped: '未载入图谱' };
  }

  // 1. 强制发言角色
  if (manual) {
    const id = resolveActorId(state, manual);
    if (!id) {
      return { kind: 'manual', actorIds: [], label: manual, skipSpeakerNameMatch: false, skipped: `强制发言角色「${manual}」不在图谱中` };
    }
    const actor = (state.actors || []).find(a => a.id === id);
    return { kind: 'manual', actorIds: [id], label: actor?.name || manual, skipSpeakerNameMatch: false, skipped: null };
  }

  // 2. 宿主当前角色（单卡或群聊当前发言角色）
  if (charName) {
    const id = resolveActorId(state, charName);
    if (id) {
      const actor = (state.actors || []).find(a => a.id === id);
      return { kind: 'character', actorIds: [id], label: actor?.name || charName, skipSpeakerNameMatch: false, skipped: null };
    }
  }

  // 3. 世界卡 / 旁白卡（charName 不在图谱中）
  if (mode === 'strict') {
    return {
      kind: 'strict',
      actorIds: [],
      label: charName,
      skipSpeakerNameMatch: false,
      skipped: charName ? `发言角色「${charName}」不在图谱中（严格单角色模式）` : '未识别出发言角色',
    };
  }

  const actorSet = new Set((state.actors || []).map(a => a.id));
  const presentIds = new Set();

  // 取最近有前台建图授权的楼层中的在场者（ACTOR / WITNESS），排除后台推演（origin==='sim'）
  const simFactIds = new Set();
  const factFloorMap = new Map();
  let maxFloor = -1;
  for (const f of state.facts || []) {
    if (f?.origin === 'sim') {
      if (f.id) simFactIds.add(f.id);
      continue;
    }
    if (Number.isFinite(f.floor)) factFloorMap.set(f.id, f.floor);
  }
  const presentGrants = [];
  for (const g of state.grants || []) {
    if (simFactIds.has(g.factId)) continue;
    if (g.sourceType !== 'ACTOR' && g.sourceType !== 'WITNESS') continue;
    const fl = Number.isFinite(g.knownAtFloor) ? g.knownAtFloor : factFloorMap.get(g.factId);
    if (Number.isFinite(fl) && actorSet.has(g.actorId)) {
      if (fl > maxFloor) maxFloor = fl;
      presentGrants.push({ fl, actorId: g.actorId });
    }
  }
  if (maxFloor >= 0) {
    for (const pg of presentGrants) {
      if (pg.fl === maxFloor) presentIds.add(pg.actorId);
    }
  }

  // 有其他 NPC 在场时默认排除玩家独享秘密（防读心）；仅玩家独自在场或用户显式开启时才纳入玩家视角
  const userId = userName ? resolveActorId(state, userName) : null;
  if (userId) {
    if (includeUserInPresent) {
      presentIds.add(userId);
    } else {
      const nonUserIds = [...presentIds].filter(id => id !== userId);
      if (nonUserIds.length > 0) {
        presentIds.clear();
        for (const id of nonUserIds) presentIds.add(id);
      } else {
        presentIds.add(userId);
      }
    }
  }

  const actorIds = [...presentIds];
  if (!actorIds.length) {
    return {
      kind: 'present',
      actorIds: [],
      label: '',
      skipSpeakerNameMatch: true,
      skipped: '世界卡尚无在场记录（等待建图或导入角色）',
    };
  }

  const names = actorIds.map(id => state.actors.find(a => a.id === id)?.name || id);
  return {
    kind: 'present',
    actorIds,
    label: `在场视角（${names.join('、')}）`,
    skipSpeakerNameMatch: true,
    skipped: null,
  };
}
