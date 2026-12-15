// src/core/filter.mjs
// 召回与遮罩。纯函数，无 SillyTavern 依赖。

import {
  SOURCE_TYPES,
  actorIndex,
  factIndex,
  grantsByActor,
  nameIndex,
} from './facts.mjs';

const MASK_TOKEN = '〔未获知〕';

function normalizeActorIds(actorIdOrIds) {
  if (typeof actorIdOrIds === 'string') return actorIdOrIds ? [actorIdOrIds] : [];
  if (Array.isArray(actorIdOrIds) || actorIdOrIds instanceof Set) {
    const seen = new Set();
    const out = [];
    for (const id of actorIdOrIds) {
      if (typeof id === 'string' && id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }
  return [];
}

function visibleFactIdsForSingle(state, actorId, facts, grantsMap, actorsMap) {
  const grants = grantsMap.get(actorId) || [];
  const actor = actorsMap.get(actorId);
  if (!actor) return new Set();

  const abilities = new Set(actor.abilities || []);
  const visible = new Set();
  const pendingInferred = [];

  for (const g of grants) {
    const fact = facts.get(g.factId);
    if (!fact) continue;
    // 专长门槛
    if ((fact.requiresAbilities || []).some(a => !abilities.has(a))) continue;
    if (g.sourceType === SOURCE_TYPES.INFERRED) {
      pendingInferred.push(g);
    } else {
      visible.add(g.factId);
    }
  }

  // 不动点：依据齐全的推断逐轮转正
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = pendingInferred.length - 1; i >= 0; i--) {
      const g = pendingInferred[i];
      const basis = g.basisFactIds || [];
      if (basis.every(b => visible.has(b))) {
        visible.add(g.factId);
        pendingInferred.splice(i, 1);
        changed = true;
      }
    }
  }
  return visible;
}

/**
 * 计算某角色（或一组角色并集视角）可见的事实 id 集合。
 * INFERRED 边要求全部依据可见，因此先按单角色做不动点迭代，再取并集。
 */
export function visibleFactIds(state, actorIdOrIds) {
  const ids = normalizeActorIds(actorIdOrIds);
  if (!ids.length) return new Set();
  const facts = factIndex(state);
  const grantsMap = grantsByActor(state);
  const actorsMap = actorIndex(state);
  if (ids.length === 1) {
    return visibleFactIdsForSingle(state, ids[0], facts, grantsMap, actorsMap);
  }
  const union = new Set();
  for (const id of ids) {
    for (const fid of visibleFactIdsForSingle(state, id, facts, grantsMap, actorsMap)) {
      union.add(fid);
    }
  }
  return union;
}

/**
 * 召回：返回该角色能看到的事实条目。
 * 同一事实多条边时，取最早的 knownAtDay；内容优先用 distortedContent。
 */
export function recall(state, actorId) {
  const facts = factIndex(state);
  const grants = grantsByActor(state).get(actorId) || [];
  const visible = visibleFactIds(state, actorId);
  const byFact = new Map();

  for (const g of grants) {
    if (!visible.has(g.factId)) continue;
    const prev = byFact.get(g.factId);
    if (!prev || (g.knownAtDay ?? 0) < (prev.knownAtDay ?? 0)) {
      byFact.set(g.factId, g);
    }
  }

  const out = [];
  for (const [factId, g] of byFact) {
    const fact = facts.get(factId);
    if (!fact) continue;
    out.push({
      factId,
      floor: fact.floor,
      day: fact.day,
      placeId: fact.placeId,
      isSecret: !!fact.isSecret,
      isFalse: !!fact.isFalse,
      sourceType: g.sourceType,
      distorted: !!g.distortedContent,
      content: g.distortedContent || fact.content,
    });
  }
  out.sort((x, y) => (x.floor ?? 0) - (y.floor ?? 0));
  return out;
}

/**
 * 引号平衡感知切句：引号内的 。！？； 不作为分句点。
 */
export function splitSentences(text) {
  const PAIRS = { '「': '」', '“': '”', '『': '』', '"': '"', '《': '》' };
  const PUNCT = new Set(['。', '！', '？', '；', '\n']);

  const out = [];
  let buf = '';
  let openCh = null;

  for (const ch of String(text)) {
    if (ch === '\n') {
      // 跨行强制收束引号状态，避免未闭合引号把后面整块记忆吞成同一句
      openCh = null;
      buf += ch;
      out.push(buf);
      buf = '';
      continue;
    }
    if (openCh === null && PAIRS[ch]) {
      openCh = ch;
      buf += ch;
      continue;
    }
    if (openCh !== null && ch === PAIRS[openCh]) {
      openCh = null;
      buf += ch;
      continue;
    }
    if (openCh === null && PUNCT.has(ch)) {
      buf += ch;
      out.push(buf);
      buf = '';
      continue;
    }
    buf += ch;
  }
  if (buf) out.push(buf);
  return out;
}

/**
 * 句子里提到某事实的强弱打分。
 * - keywords[0] 是「锚词」：句中没有锚词 → 不认为提到了这条事实（避免共用词串味）
 * - 命中其余 keyword 或该事实涉及的角色名 → 加分
 */
function mentionScore(sentence, fact, names, actors) {
  const kws = fact.keywords || [];
  if (!kws.length) return 0;
  // 锚词至少两个字：单字锚（如「回」「问」）会命中火星文和标签，误伤面太大
  const anchor = String(kws[0] || '');
  if (anchor.length < 2) return 0;
  if (!sentence.includes(anchor)) return 0;

  let score = 1;
  for (let i = 1; i < kws.length; i++) {
    const kw = kws[i];
    if (kw && sentence.includes(kw)) score += 1;
  }
  for (const ent of fact.entities || []) {
    const nm = names.get(ent);
    if (nm && actors.has(ent) && sentence.includes(nm)) score += 1;
  }
  return score;
}

/**
 * 遮罩注入文本。
 * 对每句：
 *   1. 用锚词筛出候选事实
 *   2. 取分数最高者为主事实；同分时优先选「可见」的那条（放行原则）
 *   3. 主事实不可见 → 整句遮掉；否则保留
 *   4. 没有任何候选 → 原样保留
 */
export function maskText(state, text, actorId, options = {}) {
  const token = options.token || MASK_TOKEN;
  const names = nameIndex(state);
  const actors = new Set(state.actors.map(a => a.id));
  const visible = visibleFactIds(state, actorId);
  const facts = state.facts;

  const sentences = splitSentences(text);
  const masked = [];
  const kept = [];

  const result = sentences.map(sentence => {
    const scored = facts
      .map(f => ({ fact: f, score: mentionScore(sentence, f, names, actors) }))
      .filter(x => x.score > 0);

    if (!scored.length) {
      kept.push(sentence);
      return sentence;
    }

    const best = Math.max(...scored.map(x => x.score));
    const top = scored.filter(x => x.score === best);
    const visibleTop = top.filter(x => visible.has(x.fact.id));

    // 同分情况下只要有一条可见，就按放行处理
    if (visibleTop.length) {
      kept.push(sentence);
      return sentence;
    }

    masked.push({ sentence, blockedBy: top.map(x => x.fact.id) });
    return token;
  }).join('');

  return { text: result, masked, kept };
}

/** 诊断：某角色为什么看不到某事实 */
export function whyHidden(state, actorId, factId) {
  const actor = actorIndex(state).get(actorId);
  const fact = factIndex(state).get(factId);
  if (!actor) return '角色不存在';
  if (!fact) return '事实不存在';

  const grants = (grantsByActor(state).get(actorId) || []).filter(g => g.factId === factId);
  if (!grants.length) return '没有任何认知边';

  const abilities = new Set(actor.abilities || []);
  const lacking = (fact.requiresAbilities || []).filter(a => !abilities.has(a));
  if (lacking.length) return `缺少专长：${lacking.join('、')}`;

  if (grants.every(g => g.sourceType === SOURCE_TYPES.INFERRED)) {
    const visible = visibleFactIds(state, actorId);
    const bad = (grants[0].basisFactIds || []).filter(b => !visible.has(b));
    if (bad.length) return `推断依据不可见：${bad.join('、')}`;
  }
  return '可见';
}

export { MASK_TOKEN };
