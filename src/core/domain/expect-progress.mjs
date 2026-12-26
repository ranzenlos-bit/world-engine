// Pure domain derivation for Stage 04 "世界期望" progress & rollback (CAT-08302-04-R1).
// Depends ONLY on ../contracts/expect-progress.mjs. Zero mutation, I/O, or DOM access.
// IMPORTANT:
// - Never hardcodes floor counts to auto-fade.
// - Never lets questions, hypotheticals, hearsay, negations, third-party actions,
//   or spatial-neighbor objects decide the player's goal status.
// - Never leaks secret facts unknown to the player into completion status.
import { PROGRESS_STATUS } from '../contracts/expect-progress.mjs';

const STOP_RE = /(?:我想|想要|希望|打算|准备|计划|决定|已经|正式|开始|终于|还是|不再|不要|没有|并未|尚未|未能|没能|如果|假如|可能|也许|听说|据说|传闻|提到|谈起|路过|偶尔|经常|总是|一直|彻底|主动|坦然|一家|一个|一次|一些|一点|这个|那个|的|了|着|过|地|得)/gu;

const QUESTION_OR_HEARSAY_RE = /[?？]|(?:吗|呢|么|是否|难道|岂会|会不会|要不要|能不能)(?:[，,。！？\s]|$)|如果|假如|假设|要是|万一|听说|据说|传闻|谣言|误以为|猜测|梦见|转述|有人说|别人说/u;
const NEGATED_OR_PLANNED_RE = /还未|还没|还没有|尚未|未曾|并未|没有|没能|未能|不曾|不会|并非|不是|打算|计划|准备|想开|想学|想考|想去|希望|盼望|争取|尝试|试图|打听|询问|筹备|筹划/u;
const NEGATED_ABANDON_RE = /(?:没有|并未|未曾|不会|不想|不想再|从未|绝不|并不)放弃/u;
const ACHIEVED_RE = /开张|开业|正式开|挂牌营业|开始营业|已建成|建成|已学会|学会|掌握|入学|录取|获批|拜师成功|达成|完成|办成|成交|拿下执照/u;
const ABANDONED_RE = /放弃|不再想|不再打算|决定不开|决定不学|决定不去|打消.{0,6}念头|彻底放下|主动放下|作罢|不再强求|不开了|不学了/u;

const THIRD_PARTY_RE = /邻居|旁人|别人|他人|某人|路人|对方|朋友|熟人|同行|隔壁|对面|陌生人|对手|学徒|店员|掌柜|师傅|他们|她们/u;
const PLAYER_PRONOUN_RE = /(?:^|[\s，,。；;：:！!])(?:我|我的|自己|本人|主角|玩家)/u;
const SPATIAL_MODIFIER_RE = /[\p{Script=Han}]{1,10}(?:旁边|旁|附近|对面|门口|门前|隔壁|后面|前面|楼上|楼下|外|里|内)的/gu;

export function extractTopicTokens(text) {
  const s = String(text || '')
    .replace(/[，,。；;：:！!？?（）()「」『』"'`·、\[\]{}<>|\\/]+/gu, ' ')
    .replace(STOP_RE, ' ');
  const out = new Set();
  for (const m of s.matchAll(/[A-Za-z0-9]{2,}|[\p{Script=Han}]{2,}/gu)) {
    const w = m[0];
    if (/^[A-Za-z0-9]+$/u.test(w)) {
      out.add(w.toLowerCase());
      continue;
    }
    if (w.length === 2) {
      out.add(w);
    } else {
      for (let i = 0; i <= w.length - 2; i++) out.add(w.slice(i, i + 2));
    }
  }
  return out;
}

export function tokensOverlap(a, b) {
  const ta = a instanceof Set ? a : extractTopicTokens(a);
  const tb = b instanceof Set ? b : extractTopicTokens(b);
  if (!ta.size || !tb.size) return false;
  for (const t of ta) if (tb.has(t)) return true;
  return false;
}

function stripSpatialNeighbors(clause) {
  return clause.replace(SPATIAL_MODIFIER_RE, '');
}

function isAttributedToOther(clause, opts = {}) {
  const user = typeof opts.userName === 'string' ? opts.userName.trim() : '';
  // A named subject or owner in the same clause cannot be overridden by a bystander.
  if (THIRD_PARTY_RE.test(clause) || opts.otherActorNames?.some(name =>
      name && name !== user && clause.includes(name))) return true;
  if (!user) return false;
  return !PLAYER_PRONOUN_RE.test(clause) && !clause.includes(user);
}

function outcomeMatches(goal, clause) {
  // A milestone for a related activity is not necessarily the requested result.
  if (/将于|即将|明天|明日|后天|下周|下月|明年|预计|预定|尚待|即会|有望|未开|未学|未完成|未达成|并不|开业典礼/u.test(clause)) return false;
  if (/开(?:设|办)?(?:一?家|间|个)?.{0,14}(?:店|铺|馆|坊|摊)/u.test(goal)) {
    return /开张|开业|挂牌营业|开始营业|正式营业/u.test(clause);
  }
  if (/学(?:习|会)?|掌握/u.test(goal) && !/入学|学校|学院|大学/u.test(goal)) {
    return /学会|掌握/u.test(clause);
  }
  return ACHIEVED_RE.test(clause);
}

/**
 * Collects currently valid, non-superseded, non-muted, player-visible story facts strictly read-only.
 */
export function collectValidStoryFacts(state, { floor = Infinity, world = null, knowledge = null, mutedFloors = null, playerActorId = null } = {}) {
  const facts = Array.isArray(state?.facts) ? state.facts : [];
  const muted = mutedFloors instanceof Set ? mutedFloors : new Set(Array.isArray(mutedFloors) ? mutedFloors : []);
  const maxFloor = Number.isSafeInteger(floor) ? floor : Infinity;

  // A missing view must not turn a restricted record into a public one.
  const hasView = typeof knowledge?.canConfirmOriginal === 'function';
  const linked = !hasView ? new Set((Array.isArray(state?.grants) ? state.grants : []).map(g => g?.factId)) : null;
  const out = [];
  for (const f of facts) {
    if (!f?.id || typeof f.content !== 'string' || !f.content.trim()) continue;
    if (f.retracted || f.isFalse || f.pendingHistory) continue;

    if (world && f.world && f.world !== world) continue;
    if (Number.isSafeInteger(f.floor) && (f.floor > maxFloor || muted.has(f.floor))) continue;
    if (hasView) {
      if (!knowledge.canConfirmOriginal(playerActorId, f.id)) continue;
    } else if (f.isSecret || f.requiresAbilities?.length || linked.has(f.id)) {
      if (!playerActorId || knowledge?.get?.(playerActorId, f.id)?.original !== true) continue;
    }
    out.push(f);
  }
  const superseded = new Set(out.map(f => f.supersedesFactId).filter(Boolean));
  return out.filter(f => !superseded.has(f.id));
}

/**
 * Classifies whether a single valid story fact proves achievement, explicit abandonment,
 * casual mention, or is unrelated to `goalText`.
 */
export function classifyGoalFact(goalText, fact, opts = {}) {
  const target = { text: goalText, tokens: extractTopicTokens(goalText) };
  return classify(target, clausesOf(fact), opts);
}

function clausesOf(fact) {
  const parts = String(fact?.content || '').split(/(?<=[。！？；\n])/u);
  const clauses = [];
  for (const part of parts) {
    const rawClause = part.trim();
    if (!rawClause) continue;
    const coreClause = stripSpatialNeighbors(rawClause);
    clauses.push({ rawClause, coreClause, tokens: extractTopicTokens(coreClause) });
  }
  return clauses;
}

function classify({ text: goalText, tokens }, clauses, opts) {
  let sawMention = false;
  for (const { rawClause, coreClause, tokens: subject } of clauses) {
    if (!tokensOverlap(tokens, subject)) continue;
    sawMention = true;

    // Questions, rhetorical questions, hypotheticals, and hearsay NEVER decide status.
    if (QUESTION_OR_HEARSAY_RE.test(rawClause)) continue;
    // Third-party actions/achievements NEVER decide the player's goal.
    if (isAttributedToOther(rawClause, opts)) continue;

    // Explicit abandonment (unless negated or planned).
    if (ABANDONED_RE.test(coreClause) && !NEGATED_ABANDON_RE.test(coreClause) && !/打算|计划|准备/u.test(coreClause)) {
      return 'abandoned';
    }
    // Accomplished concrete outcome on the player's goal object (not negated, not planned).
    if (outcomeMatches(goalText, coreClause) && !NEGATED_OR_PLANNED_RE.test(coreClause)) {
      return 'achieved';
    }
  }

  return sawMention ? 'mention' : 'unrelated';
}

// Only share work inside this derivation, after applying visibility and corrections.
// Release each fact's temporary terms before proceeding to the next one.
function gatherEvidence(items, facts, opts) {
  const goals = new Map();
  for (const item of items) {
    if (!item?.id || item.kind === 'boundary' || item.kind === 'preference') continue;
    goals.set(item, { text: item.text, tokens: extractTopicTokens(item.text),
      achievedFacts: [], abandonedFacts: [], mentionFacts: [] });
  }
  if (!goals.size) return goals;
  for (const fact of facts) {
    const clauses = clausesOf(fact);
    for (const goal of goals.values()) {
      const cls = classify(goal, clauses, opts);
      if (cls === 'achieved') goal.achievedFacts.push(fact);
      else if (cls === 'abandoned') goal.abandonedFacts.push(fact);
      else if (cls === 'mention') goal.mentionFacts.push(fact);
    }
  }
  return goals;
}

function evaluateGoalItem(item, { achievedFacts, abandonedFacts, mentionFacts }, opts) {

  const latestFloor = arr => arr.reduce((m, f) => Math.max(m, Number.isSafeInteger(f.floor) ? f.floor : -1), -1);

  if (achievedFacts.length || abandonedFacts.length) {
    const achMax = latestFloor(achievedFacts);
    const abnMax = latestFloor(abandonedFacts);
    // Latest decisive evidence wins; casual mention NEVER revives achieved or abandoned.
    if (abnMax > achMax) {
      return {
        id: item.id,
        kind: item.kind,
        status: PROGRESS_STATUS.ABANDONED,
        sourceFactIds: abandonedFacts.map(f => f.id),
        sourceFloors: [...new Set(abandonedFacts.map(f => f.floor).filter(Number.isSafeInteger))].sort((a, b) => a - b),
      };
    }
    return {
      id: item.id,
      kind: item.kind,
      status: PROGRESS_STATUS.ACHIEVED,
      sourceFactIds: achievedFacts.map(f => f.id),
      sourceFloors: [...new Set(achievedFacts.map(f => f.floor).filter(Number.isSafeInteger))].sort((a, b) => a - b),
    };
  }

  // Explicit fade/reawaken inputs only — NEVER auto-fade from floor counts or revive from casual mention.
  const { explicitFadeIds, explicitReawaken } = opts;
  const isFaded = explicitFadeIds instanceof Set
    ? explicitFadeIds.has(item.id)
    : Array.isArray(explicitFadeIds) && explicitFadeIds.includes(item.id);
  const reawaken = explicitReawaken && typeof explicitReawaken === 'object' ? explicitReawaken[item.id] : null;

  if (isFaded) {
    if (reawaken && reawaken.requested === true) {
      if (reawaken.hasValidChannel === true) {
        return {
          id: item.id,
          kind: item.kind,
          status: PROGRESS_STATUS.ACTIVE,
          sourceFactIds: [],
          sourceFloors: [],
          reawakened: true,
        };
      }
      return {
        id: item.id,
        kind: item.kind,
        status: PROGRESS_STATUS.UNDECIDED,
        sourceFactIds: [],
        sourceFloors: [],
      };
    }
    return {
      id: item.id,
      kind: item.kind,
      status: PROGRESS_STATUS.FADED,
      sourceFactIds: [],
      sourceFloors: [],
    };
  }

  return {
    id: item.id,
    kind: item.kind,
    status: PROGRESS_STATUS.ACTIVE,
    sourceFactIds: mentionFacts.map(f => f.id),
    sourceFloors: [...new Set(mentionFacts.map(f => f.floor).filter(Number.isSafeInteger))].sort((a, b) => a - b),
  };
}

/**
 * Derives progress strictly read-only for every expectation item.
 * Boundaries NEVER fade; preferences stay active; goals follow valid story evidence.
 */
export function deriveExpectProgress(expectations, state, opts = {}) {
  const items = Array.isArray(expectations?.items) ? expectations.items : [];
  const branchKey = String(opts.branchKey || '');
  const rev = Number.isSafeInteger(expectations?.rev) ? expectations.rev : 0;
  const affected = Array.isArray(opts.affectedFloors)
    ? new Set(opts.affectedFloors.filter(Number.isSafeInteger))
    : null;
  const prev = opts.previous &&
    opts.previous.branchKey === branchKey &&
    opts.previous.rev === rev &&
    opts.previous.byId instanceof Object
    ? opts.previous
    : null;

  const validFacts = collectValidStoryFacts(state, opts);
  const liveSources = prev && affected ? new Set(validFacts.map(f => f.id)) : null;
  if (opts.userName && !opts.playerActorId && Array.isArray(state?.actors)) {
    opts = { ...opts, otherActorNames: [...new Set([...(opts.otherActorNames || []), ...state.actors.map(a => a?.name).filter(Boolean)])] };
  }
  const byId = {};
  const recheckedIds = [];
  const pending = [];

  for (const item of items) {
    if (!item?.id) continue;
    // Boundaries NEVER weaken or fade over time.
    if (item.kind === 'boundary' || item.kind === 'preference') {
      byId[item.id] = {
        id: item.id,
        kind: item.kind,
        status: PROGRESS_STATUS.ACTIVE,
        sourceFactIds: [],
        sourceFloors: [],
      };
      continue;
    }

    // Optional incremental recheck when only specific floors changed.
    if (prev && affected && affected.size > 0 && prev.byId[item.id]) {
      const old = prev.byId[item.id];
      const touchesOld = Array.isArray(old.sourceFloors) && old.sourceFloors.some(fl => affected.has(fl));
      const touchesNew = validFacts.some(f => Number.isSafeInteger(f.floor) && affected.has(f.floor) && tokensOverlap(item.text, f.content));
      // A grant/ability can change on a different floor from its fact.
      const lostSource = old.sourceFactIds?.some(id => !liveSources.has(id));
      const newSource = validFacts.some(f => !old.sourceFactIds?.includes(f.id) && tokensOverlap(item.text, f.content));
      if (!touchesOld && !touchesNew && !lostSource && !newSource) {
        byId[item.id] = old;
        continue;
      }
    }

    byId[item.id] = null;
    pending.push(item);
    recheckedIds.push(item.id);
  }
  const evidence = gatherEvidence(pending, validFacts, opts);
  for (const item of pending) {
    byId[item.id] = evaluateGoalItem(item, evidence.get(item), opts);
  }

  return {
    branchKey,
    rev,
    byId,
    recheckedIds,
    validFactCount: validFacts.length,
  };
}
