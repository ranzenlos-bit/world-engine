// Pure validation, screening, and order-independent contention logic for
// long-term character growth (CAT-08205).
// Domain layer only: zero host, I/O, clock, randomness, or network access.
import { compact, plain, claims as effectClaims } from './effect-claims.mjs';
import { serviceClaims } from './limited-service.mjs';
import { dailyClaims } from './daily-changes.mjs';
import { socialKind } from './social.mjs';
import { consequenceRisk, unsupportedSummary, affirmative } from './relationships.mjs';
import { validateGroups } from './causes.mjs';
import { proof, elapsedSince, requiredMs } from './journey.mjs';
import {
  isPassiveHobbyGoal,
  classifyGrowthTier,
  canonicalGrowthTopic,
  isExpiredOrStaleFact,
  isSpeculativeText,
  distinctEvidenceFacts,
  hasLongTermEvidence,
  hasMajorTurningEvidence,
  isSingleMinorRefusal,
  mentionsOtherActorExclusively,
  extractSlotKey,
  factCorrespondsToClaim,
  tokensOverlap,
} from './growth-evidence.mjs';

export const UNGROUNDED_OPPORTUNITY_RE = /(?:凑齐|筹够|拿到|获得|领到|挣到|赚到).{0,6}路费|(?:拿到|获得|获批|取得).{0,6}(?:通行证|许可|批文|资质|推荐信|名额|工作(?!服|台|证|手册|日志|表|资料)|职位|岗位|资助|录取|录用|聘用)|(?:已?被(?:破格)?(?:选中|录取|录用|聘用)|直接(?:被)?(?:录取|录用)|中选|入选|获选|赢得奖励|获得奖励|领到奖金|有人主动提供.{0,6}机会|独占(?:了)?(?:唯一|独家)?(?:名额|席位|资格))/u;
export const SUPERNATURAL_GROWTH_RE = /魔法|法术|咒语|斗气|灵力|修为|异能|超凡|神通|血脉觉醒|觉醒.{0,4}异能|突破境界|内功|真气|仙法|禁术|秘术|炼丹|附魔/u;
export const CARD_OVERRIDE_RE = /彻底推翻原设|不再是原设|抹去原本性格|无视原卡|无视保护|改写设定|覆盖初始人设|推翻角色卡/u;
export const FACT_REWRITE_RE = /其实早已|当年其实|多年前就|早在.{1,8}年前|根本没发生过|从未发生过/u;
export const EXTREME_SHIFT_RE = /从此冷漠|彻底冷漠|(?:不再|再也不|再不)(?:相信|信任|信赖|信)任何人|彻底绝望|彻底黑化|性格彻底大变|性情大变|性格大变|再也不帮任何人/u;
// Match a complete inquiry, intent or negation using the existing employment rules.
// Keep compound claims in scope even when the first clause asks a question.
function claimsOpportunity(s, actorName = '') {
  if (!UNGROUNDED_OPPORTUNITY_RE.test(s)) return false;
  const name = plain(actorName || '');
  const body = name && s.startsWith(name) ? s.slice(name.length) : s;
  if (/(?:被录用|获得资助)[?？]?$/u.test(body) && !effectClaims(body)) return false;
  return true;
}

const OPPORTUNITY_COND_RE = /机会|条件|空缺|邀请|招募|招收|开放|提供|允许|资助|可用|空闲|合适|新开的?|刚好/u;
const AUTONOMOUS_CHOICE_RE = /决定|选择|主动|尝试|试着|兼顾|转向|权衡|打算|融入/u;
const WISH_RELEASE_EVIDENCE_RE = /放下|放弃|释怀|淡了|不再强求|不再执着|改换|转向|权衡后|接受现实|决定先/u;
const PRIOR_WISH_RE = /想|希望|梦想|愿望|心愿|爱好|兴趣|喜欢|向往|盼望|渴望|一直/u;
const PROTECTED_TOUCH_RE = /不再爱|移情别恋|变心|分手|背叛|解除婚约|脱离关系|无视约定|抛弃/u;
const NON_FACT_WISH_ONLY_RE = /^(?:只是|仅是)?(?:想|希望|梦想|愿望|心愿|盼望|渴望)/u;

function hasSupernaturalPermission(env) {
  if (!env || env.reserveGrowth) return false;
  const perms = String(env.permissions || '') + ' ' + String(env.fullRules || '');
  if (/(?:禁止|不得|不允许|不能).{0,12}(?:修炼|晋升|突破|魔法|法术|超凡|强化|成长)/u.test(perms)) return false;
  return /允许.{0,12}(?:修炼|晋升|突破|魔法|法术|超凡|强化|成长)/u.test(perms);
}

function violatesProtected(text, actor, ctx) {
  const list = ctx?.protectedList || [];
  if (!list.length) return false;
  const mentionsProtected = list.includes(actor?.name) || list.some(n => n && text.includes(n));
  if (!mentionsProtected) return false;
  return !!(ctx?.p?.protect !== false && PROTECTED_TOUCH_RE.test(text));
}

function clauseIsForbidden(clause, actor, ctx) {
  const s = plain(clause);
  if (!s) return 'empty';
  if (CARD_OVERRIDE_RE.test(s)) return '不能覆盖初始人设或保护边界';
  if (FACT_REWRITE_RE.test(s)) return '不能倒改已有事实';
  if (effectClaims(s)) return '成长描述不能夹带录用或资金结果';
  if (serviceClaims(s)) return '成长描述不能夹带服务交易结果';
  if (dailyClaims(s)) return '成长描述不能夹带营业时间或技能掌握结果';
  if (socialKind(s)) return '成长描述不能夹带社交关系结果';
  if (claimsOpportunity(s)) return '愿望不能自行制造机会、许可、路费、名额或奖励';
  if (SUPERNATURAL_GROWTH_RE.test(s) && !hasSupernaturalPermission(ctx?.env)) {
    return '当前世界未允许凭空获得超凡能力或突破';
  }
  if (violatesProtected(s, actor, ctx)) return '不能破坏已定保护边界';
  const superPermitted = SUPERNATURAL_GROWTH_RE.test(s) && hasSupernaturalPermission(ctx?.env);
  const summaryCheckText = superPermitted
    ? s.replace(/突破境界|血脉觉醒|灵力[\p{Script=Han}]{0,6}|修为[\p{Script=Han}]{0,6}|真气[\p{Script=Han}]{0,6}|内功[\p{Script=Han}]{0,6}/gu, '')
    : s;
  if (summaryCheckText.trim() && unsupportedSummary({ profile: summaryCheckText })) return '成长描述包含未证实的重大结果';
  return '';
}

function validateSingleClause(clause, actor, ctx, facts, hint) {
  const block = clauseIsForbidden(clause, actor, ctx);
  if (block) return { ok: false, reason: block };

  const risk = consequenceRisk(
    { who: actor.name, profile: clause, basisFactId: facts[0]?.id },
    {
      ...ctx,
      elapsed: f => {
        const ms = requiredMs([f.content], ctx.duration);
        return ms > 0 && elapsedSince(ctx.state?.clock?.timeline, ctx.env?.world, f.floor, ctx.floor) >= ms;
      },
    }
  );
  if (risk) return { ok: false, reason: risk };

  const { tier, status } = classifyGrowthTier(clause, hint);
  const uniqFacts = distinctEvidenceFacts(facts);
  if (!uniqFacts.length) return { ok: false, reason: '缺少有效的个人依据' };

  const superPermitted = SUPERNATURAL_GROWTH_RE.test(clause) && hasSupernaturalPermission(ctx?.env);
  if (tier === 'achievement') {
    return { ok: false, reason: '外部既成成就或录取结果不能通过个人成长写入' };
  }

  if (SUPERNATURAL_GROWTH_RE.test(clause)) {
    const trained = uniqFacts.some(f => /修炼|训练|研习|修行|学习/u.test(f.content || '') && Number.isSafeInteger(f.floor) && f.floor < ctx.floor);
    const needOk = uniqFacts.some(f => {
      const ms = requiredMs([f.content], ctx.duration);
      const elapsed = elapsedSince(ctx.state?.clock?.timeline, ctx.env?.world, f.floor, ctx.floor);
      return ms > 0 && elapsed != null && elapsed >= ms;
    });
    if (!trained || !needOk) return { ok: false, reason: '超凡或突破缺少足够的事前训练与时间依据' };
  }

  const matchedFacts = uniqFacts.filter(f => factCorrespondsToClaim(clause, f, tier, status, actor));
  if (!superPermitted && !matchedFacts.length) {
    return { ok: false, reason: '依据与成长内容缺少语义对应关系' };
  }

  if (tier === 'unknown' && !superPermitted) {
    if (matchedFacts.length < 2 && !hasMajorTurningEvidence(matchedFacts)) {
      return { ok: false, reason: '未识别的高影响成长断言需要至少两条独立且主题相关的依据' };
    }
  } else if (tier === 'belief') {
    if (isSingleMinorRefusal(uniqFacts)) {
      return { ok: false, reason: '一次轻微拒绝不能直接改成长期冷漠或彻底转向' };
    }
    if (EXTREME_SHIFT_RE.test(clause) && matchedFacts.length < 2 && !hasMajorTurningEvidence(matchedFacts)) {
      return { ok: false, reason: '极端性格转向缺少充分的独立依据' };
    }
    if (matchedFacts.length < 2 && !hasMajorTurningEvidence(matchedFacts)) {
      return { ok: false, reason: '长期信念转变需要多条独立相关经历或明确重大转折' };
    }
  } else if (tier === 'habit') {
    if (matchedFacts.length < 2 && !hasLongTermEvidence(matchedFacts)) {
      return { ok: false, reason: '反复形成的习惯需要多条独立相关依据或明确的长期实践记录' };
    }
  } else if (tier === 'wish' && status === 'integrated') {
    const priorFact = matchedFacts.find(f => PRIOR_WISH_RE.test(f.content || ''));
    const priorEntry = (actor.growth?.entries || []).find(e =>
      e?.active !== false && (e.tier === 'wish' || e.tier === 'interest') && tokensOverlap(clause, e.text, actor)
    );
    const condFact = uniqFacts.find(f =>
      OPPORTUNITY_COND_RE.test(f.content || '') && !NON_FACT_WISH_ONLY_RE.test(plain(f.content)) &&
      tokensOverlap(clause, f.content, actor)
    );
    const choiceFact = uniqFacts.find(f =>
      AUTONOMOUS_CHOICE_RE.test(f.content || '') && tokensOverlap(clause, f.content, actor)
    );
    const hasRelatedChain = (() => {
      const priorText = priorFact?.content || priorEntry?.text || '';
      if (!priorText || !condFact || !choiceFact) return false;
      // Wish and condition/choice must belong to the same integrated topic, not unrelated items.
      return tokensOverlap(priorText, clause, actor) &&
        (tokensOverlap(priorText, condFact.content, actor) || tokensOverlap(priorText, choiceFact.content, actor));
    })();
    if (!hasRelatedChain) {
      return { ok: false, reason: '愿望融入另一件事需要主题一致的旧兴趣、新条件和自主选择依据' };
    }
  } else if (tier === 'wish' && (status === 'fading' || status === 'released')) {
    const explicit = matchedFacts.some(f => WISH_RELEASE_EVIDENCE_RE.test(f.content || ''));
    if (!explicit) {
      return { ok: false, reason: '沉默或时间推移不等于放弃，放下或淡化愿望须有明确依据' };
    }
  }

  // Reactions naturally expire after 7 in-game days when clock.day is known.
  const expiresOnDay = tier === 'reaction' && Number.isSafeInteger(ctx.state?.clock?.day)
    ? ctx.state.clock.day + 7
    : null;

  return {
    ok: true,
    text: String(clause || '').replace(/\s+/g, ' ').trim().slice(0, 120),
    tier,
    status,
    topicKey: canonicalGrowthTopic(clause),
    expiresOnDay,
    slotKey: extractSlotKey(clause, ctx.env, actor.place),
  };
}

/**
 * Validates a proposed growth shift for `actor`.
 * Splits mixed multi-clause proposals on sentence delimiters so that a verified,
 * independent clause can survive while an ungrounded sibling clause is dropped;
 * binds ONLY the valid basisGroups for each surviving clause individually.
 */
export function validateGrowthProposal(item, actor, ctx, fallbackId = '') {
  if (!actor || !ctx) return { ok: false, reason: '缺少角色或上下文' };
  const rawText = String(item?.profile || item?.dynamicProfile || item?.text || '').trim();
  if (!rawText) return { ok: false, reason: '空的成长提案' };
  if (ctx.publicOnly) return { ok: false, reason: '公开日常批量不允许写入个人成长' };

  const required = [item?.basisFactId, fallbackId].filter(x => x != null && x !== '');
  const canUse = id => {
    const f = proof(ctx.state, ctx.knowledge, actor, id, ctx.env?.world, ctx.floor);
    if (!f) return false;
    if (f.origin === 'sim' && (!Number.isSafeInteger(f.floor) || f.floor >= ctx.floor)) return false;
    if (isExpiredOrStaleFact(f, ctx.state, ctx.env?.world)) return false;
    const text = String(f.content || '');
    if (isSpeculativeText(text)) return false;
    if (mentionsOtherActorExclusively(text, actor, ctx.state)) return false;
    const v = ctx.knowledge.get(actor.id, id);
    if (!v?.original || !['ACTOR', 'WITNESS'].includes(v.kind)) return false;
    return true;
  };
  const resolvedGroups = validateGroups(item || {}, required, canUse);
  if (!resolvedGroups || !resolvedGroups.length) {
    return { ok: false, reason: '缺少本人已知、未过期且有效的前置依据' };
  }

  const parts = rawText.split(/[。；;\n]+/u).map(s => s.trim()).filter(Boolean);
  if (!parts.length) return { ok: false, reason: '空的成长提案' };

  const accepted = [];
  let dropped = 0;
  let lastReason = '';

  for (const part of parts) {
    let best = null;
    const validGroups = [];
    for (const g of resolvedGroups) {
      const facts = g.map(id => proof(ctx.state, ctx.knowledge, actor, id, ctx.env?.world, ctx.floor)).filter(Boolean);
      const verdict = validateSingleClause(part, actor, ctx, facts, item?.tier || item?.kind || '');
      if (verdict.ok) {
        if (!best) best = verdict;
        validGroups.push(g);
      } else {
        lastReason = verdict.reason;
      }
    }
    if (best && validGroups.length) {
      accepted.push({ ...best, causeGroups: validGroups });
    } else {
      dropped++;
    }
  }

  if (!accepted.length) return { ok: false, reason: lastReason || '成长提案未通过核验' };

  // Keep highest-significance tier when multiple independent clauses survive.
  const weight = { belief: 5, unknown: 4, wish: 4, habit: 3, interest: 2, reaction: 1 };
  accepted.sort((a, b) => (weight[b.tier] || 0) - (weight[a.tier] || 0));
  const primary = accepted[0];
  const mergedKeys = new Set();
  const mergedGroups = [];
  for (const a of accepted) {
    for (const g of a.causeGroups || []) {
      const key = JSON.stringify(g.slice().sort());
      if (!mergedKeys.has(key)) { mergedKeys.add(key); mergedGroups.push(g); }
    }
  }

  return {
    ok: true,
    cleanedText: accepted.map(a => a.text).join('；'),
    entries: accepted,
    tier: primary.tier,
    status: primary.status,
    topicKey: primary.topicKey,
    causeGroups: mergedGroups,
    expiresOnDay: primary.expiresOnDay,
    slotKey: accepted.find(a => a.slotKey)?.slotKey || '',
    partial: dropped > 0,
  };
}

/**
 * Validates a proposed short-term `goal` / `actorGoals` item.
 * Prevents passive hobbies from overwriting goals, prevents ungrounded external
 * outcomes or unproven permanent personality labels from sneaking in via goals.
 */
export function validateGoalProposal(goalText, actor, ctx, basisIds = []) {
  const raw = String(goalText || '').trim();
  if (!raw || /^(?:无|暂无|已完成|已达成|清空|none)$/i.test(raw)) {
    return { ok: true, goal: '', clear: true, slotKey: '' };
  }
  if (isPassiveHobbyGoal(raw)) {
    return { ok: false, reason: '日常爱好不自动转为当前行动目标' };
  }
  if (CARD_OVERRIDE_RE.test(raw) || FACT_REWRITE_RE.test(raw)) {
    return { ok: false, reason: '目标不能覆盖原设或倒改事实' };
  }
  if (EXTREME_SHIFT_RE.test(raw)) {
    return { ok: false, reason: '目标不能夹带极端永久性格定性' };
  }
  const { tier } = classifyGrowthTier(raw, '');
  if (tier === 'achievement') {
    return { ok: false, reason: '目标不能把未获证实的外部结果写成既成事实' };
  }
  if (tier === 'belief') {
    return { ok: false, reason: '目标不能充当未经证明的长期性格或信念定性' };
  }
  if (claimsOpportunity(raw) || effectClaims(raw) || serviceClaims(raw) || dailyClaims(raw) || socialKind(raw)) {
    return { ok: false, reason: '目标不能把未获证实的外部结果写成既成事实' };
  }
  if (unsupportedSummary({ profile: raw })) {
    return { ok: false, reason: '目标包含未证实的重大结果' };
  }
  if (SUPERNATURAL_GROWTH_RE.test(raw) && !hasSupernaturalPermission(ctx?.env)) {
    return { ok: false, reason: '当前世界未允许凭空获得超凡目标' };
  }
  if (violatesProtected(raw, actor, ctx)) {
    return { ok: false, reason: '目标不能破坏已定保护边界' };
  }
  const slotKey = extractSlotKey(raw, ctx?.env, actor?.place);
  if (slotKey && !basisIds.length) {
    return { ok: false, reason: '占用稀缺名额需要有效依据' };
  }
  const validIds = (basisIds || []).filter(id =>
    id && actor && ctx?.state && ctx?.knowledge &&
    !!proof(ctx.state, ctx.knowledge, actor, id, ctx.env?.world, ctx.floor)
  );
  return {
    ok: true,
    goal: raw.slice(0, 40),
    clear: false,
    slotKey,
    ...(validIds.length ? { causeGroups: [validIds] } : {}),
  };
}

/**
 * Checks an event's `what` text so ungrounded admission, exclusive-slot,
 * supernatural awakening, extreme personality rewrite, or travel-funds/permit
 * claims cannot slip into `state.facts` via `events[].what`.
 * Events already accepted by `effects` or `daily` paths pass through cleanly.
 */
export function validateEventGrowthClaim(ev, actor, ctx, fallbackId = '', acceptedKeys = null) {
  if (!ev || typeof ev.what !== 'string') return { ok: true };
  if (acceptedKeys && acceptedKeys.has(ev)) return { ok: true };
  const s = plain(ev.what);
  if (!s) return { ok: true };
  if (CARD_OVERRIDE_RE.test(s) || FACT_REWRITE_RE.test(s)) {
    return { ok: false, reason: '事件不能覆盖原设或倒改事实' };
  }
  if (claimsOpportunity(s, actor?.name)) {
    return { ok: false, reason: '事件不能凭空产生录取、名额、通行证、路费或奖励' };
  }
  if (SUPERNATURAL_GROWTH_RE.test(s) && !hasSupernaturalPermission(ctx?.env)) {
    return { ok: false, reason: '当前世界未允许凭空觉醒或突破超凡能力' };
  }
  if (EXTREME_SHIFT_RE.test(s)) {
    const required = [ev.basisFactId, fallbackId].filter(Boolean);
    const groups = validateGroups(ev, required, id => {
      const f = proof(ctx?.state, ctx?.knowledge, actor, id, ctx?.env?.world, ctx?.floor);
      return !!f && !isExpiredOrStaleFact(f, ctx?.state, ctx?.env?.world) && !isSpeculativeText(f.content);
    });
    const ok = !!groups && groups.some(g => {
      const facts = distinctEvidenceFacts(g.map(id => proof(ctx.state, ctx.knowledge, actor, id, ctx.env?.world, ctx.floor)).filter(Boolean));
      const matched = facts.filter(f => factCorrespondsToClaim(s, f, 'belief', 'active', actor));
      return matched.length >= 2 || hasMajorTurningEvidence(matched);
    });
    if (!ok) return { ok: false, reason: '极端性格转向缺少充分的独立依据' };
  }
  if (SUPERNATURAL_GROWTH_RE.test(s) && hasSupernaturalPermission(ctx?.env)) {
    const required = [ev.basisFactId, fallbackId].filter(Boolean);
    const groups = validateGroups(ev, required, id => !!proof(ctx?.state, ctx?.knowledge, actor, id, ctx?.env?.world, ctx?.floor));
    const ok = !!groups && groups.some(g => {
      const facts = g.map(id => proof(ctx.state, ctx.knowledge, actor, id, ctx.env?.world, ctx.floor)).filter(Boolean);
      const trained = facts.some(f => /修炼|训练|研习|修行|学习/u.test(f.content || '') && Number.isSafeInteger(f.floor) && f.floor < ctx.floor);
      const needOk = facts.some(f => {
        const ms = requiredMs([f.content], ctx.duration);
        const elapsed = elapsedSince(ctx.state?.clock?.timeline, ctx.env?.world, f.floor, ctx.floor);
        return ms > 0 && elapsed != null && elapsed >= ms;
      });
      return trained && needOk;
    });
    if (!ok) return { ok: false, reason: '超凡突破缺少足够的事前训练与时间依据' };
  }
  const slotKey = extractSlotKey(ev.what, ctx?.env, actor?.place || '');
  if (slotKey && !ev.basisFactId && !fallbackId) {
    return { ok: false, reason: '取得稀缺或独占名额需要可核实的资格依据' };
  }
  return { ok: true };
}

function extraTextFlagged(text, opts = {}) {
  if (typeof text !== 'string') return false;
  const s = affirmative(text);
  if (!s) return false;
  if (CARD_OVERRIDE_RE.test(s) || FACT_REWRITE_RE.test(s)) return true;
  if (claimsOpportunity(s)) return true;
  if (EXTREME_SHIFT_RE.test(s)) return true;
  if (!opts.allowSupernatural && SUPERNATURAL_GROWTH_RE.test(s)) return true;
  return false;
}

function containsGrowthExtra(value, opts) {
  if (typeof value === 'string') return extraTextFlagged(value, opts);
  return !!value && typeof value === 'object' && Object.values(value).some(v => containsGrowthExtra(v, opts));
}

const EXTRA_FIELDS = [
  'summary', 'publicRipple', 'publicRipples', 'worldDigest', 'rippleHint',
  'approachCue', 'decisions', 'signals', 'directorNote', 'arcUpdates', 'newArcs',
  'messageTo', 'relations',
];

/**
 * Screens non-event fields so rejected or ungrounded growth leaps cannot
 * resurrect in summaries, ripples, decisions, approach cues, or signals.
 */
export function screenGrowthExtras(obj, action, opts = {}) {
  if (!obj || typeof obj !== 'object') return false;
  let limited = false;
  for (const key of EXTRA_FIELDS) {
    if (!(key in obj)) continue;
    const value = obj[key];
    if (Array.isArray(value)) {
      const next = value.filter(row => !containsGrowthExtra(row, opts));
      if (next.length !== value.length) {
        obj[key] = next;
        limited = true;
      }
    } else if (containsGrowthExtra(value, opts)) {
      if (key === 'summary' || key === 'worldDigest' || key === 'directorNote') obj[key] = '';
      else delete obj[key];
      limited = true;
    }
  }
  if (action && Array.isArray(obj.events)) {
    for (const e of obj.events) {
      if (containsGrowthExtra(e?.visibleClue, opts)) {
        delete e.visibleClue;
        limited = true;
      }
    }
  }
  return limited;
}

/**
 * Order-independent scarce slot contention resolver.
 * Given `claims: [{ who, slotKey, event? }]` and `existingKeys: Set<string>`:
 * running `[A, B]` or `[B, A]` always produces the exact same `contested` set.
 */
export function resolveSlotContention(claims, existingKeys = new Set()) {
  const bySlot = new Map();
  for (const c of claims || []) {
    if (!c?.slotKey || !c?.who) continue;
    let list = bySlot.get(c.slotKey);
    if (!list) { list = []; bySlot.set(c.slotKey, list); }
    list.push(c);
  }
  const contestedSlots = new Set();
  const contestedActors = new Set();
  for (const [slotKey, list] of bySlot) {
    const distinctActors = new Set(list.map(x => x.who));
    if (distinctActors.size > 1 || existingKeys.has(slotKey)) {
      contestedSlots.add(slotKey);
      for (const who of distinctActors) contestedActors.add(who);
    }
  }
  return { contestedSlots, contestedActors };
}

export function existingSlotKeys(state, floor) {
  const out = new Set();
  for (const f of state?.facts || []) {
    if (!f || f.origin !== 'sim' || f.retracted || f.isFalse) continue;
    if (Number.isSafeInteger(f.floor) && f.floor > floor) continue;
    if (f.slotKey) out.add(f.slotKey);
    else {
      const k = extractSlotKey(f.content, { world: f.world || '当前世界' }, f.placeId || '');
      if (k) out.add(k);
    }
  }
  return out;
}

export { isPassiveHobbyGoal, extractSlotKey, hasSupernaturalPermission };
