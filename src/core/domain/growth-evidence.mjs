// Pure evidence, classification, deduplication, and milestone-selection helpers
// for long-term character growth (CAT-08205).
// Leaf domain module: zero host, I/O, clock, randomness, or network access.
import { compact, plain } from './effect-claims.mjs';
import { activeFacts } from './intersections.mjs';
import { isExpiredDaily } from './daily-changes.mjs';
import { exactActorMatch, otherActorMatch } from './daily-evidence.mjs';

const SPECULATIVE_RE = /如果|假如|假设|可能|也许|或许|似乎|听说|传闻|据说|谣言|误以为|猜测|梦见|打算|计划|准备|要是能|建议|打听未果|没打听到|扑空|未获回复|未答复|尚未确定|待定|暂时不知|不确定|[?？]/u;
const WISH_FACT_RE = /一直想|心愿|梦想|愿望|希望有朝一日|想有朝一日|盼望|渴望|向往/u;
const EXPIRED_TEXT_RE = /已过期|已失效|已作废|已取消|已截止|早已结束|不再有效|已撤销|作废/u;
const MINOR_REFUSAL_RE = /拒绝帮忙|婉拒|谢绝|没有帮|没帮|不肯帮|一次失败|碰壁|没借给|未借给|没答应|暂缓答复|拒绝代劳|拒绝借/u;
const MAJOR_TURNING_RE = /至亲(?:离世|身亡|遇难|重病)|家破人亡|火灾|洪水|战乱|袭击|陷害|背叛|重大变故|生死攸关|长期煎熬|彻底决裂|救命之恩|大病初愈|失去全部|多年心血|痛失/u;

const PASSIVE_HOBBY_RE = /^(?:平时|闲暇|闲时|业余|私下|向来|素来|一直)?(?:喜欢|爱|热衷|偏爱|爱好|对.{1,16}(?:感兴趣|有兴趣)|享受)/u;
const ACTIONABLE_GOAL_RE = /调查|查明|寻找|筹措|攒钱|学习|报名|参加|前往|赶往|修复|修理|整理|清点|送达|交付|完成|联系|拜访|核实|核对|争取|保护|守护|准备|申请|打听|追查|开店|开业|还清|偿还|买下|购买|练习|掌握|解决|处理|回应|汇报|核查|赶制|撰写|抄完|写完/u;

const BELIEF_RE = /从此|彻底(?!放下.{0,8}(?:愿望|心愿|梦想|念头))|变得冷漠|变得多疑|不再相信|不再信任|再也不信|再也不信任|性格大变|性格彻底|性情大变|性情彻底|立誓|发誓|决心一生|看透|坚定认为|立场(?:彻底)?转变|原则|不再轻信|再不轻信|彻底改变|改行|终生|黑化|绝望|再也不帮/u;
const ACHIEVEMENT_RE = /(?:已?被?(?:破格)?(?:录取|录用|聘用|选中|选为|提拔|晋升|授予|颁发|表彰)|直接(?:被)?(?:录取|录用|聘为)|正式成为|成为(?:首席|专家|导师|长老|宗师|冠军|头名|负责人|主管)|(?:拿到|获得|取得|赢得|夺得|拿下|抢到).{0,8}(?:唯一|独占|独家)?(?:名额|席位|资格|头名|第一名|职位|岗位|通行证|许可|批文|推荐信|资助|奖励|奖金|荣誉|学位|证书)|(?:凑齐|筹够|挣到|赚到).{0,6}路费|独占(?:了)?(?:唯一|独家)?(?:名额|席位|资格))/u;
const ACHIEVEMENT_DONE_RE = /已被|已经被|直接(?:被)?|正式|已经(?:凑齐|筹够|拿到|获得|取得|赢得|夺得|拿下|抢到|破格)|破格(?:录取|录用)|独占|唯一/u;
const HIGH_IMPACT_UNKNOWN_RE = /(?:重塑|跃升|蜕变|格局|境界|定性|定型|一生|一辈子|终身|永远|再也不|彻头彻尾|判若两人|翻天覆地|脱胎换骨|性格|人格|本性|处世|信念|信仰|世界观|价值观|准则|底线|志向|转型|改头换面)/u;
const HABIT_RE = /养成.{0,10}习惯|渐渐习惯|已经习惯|习惯于|习惯.{0,10}(?:早起|晚睡|记账|巡查|检查|整理|记录|清点|练字|读书|喝茶|复核|核对|打扫|备料|写信|记下)|每逢.{1,8}都会|总爱|常去|一贯|改掉.{0,10}习惯|不再拖延|每天坚持|每日坚持|坚持每天|坚持每日/u;
const INTEREST_RE = /产生兴趣|感兴趣|有兴趣|喜欢上|爱好|热衷|闲暇.{0,4}喜欢|业余.{0,4}喜欢|爱上(?!.{0,6}(?:他|她|对方|本人|你))/u;
const WISH_RE = /希望有朝一日|一直想|心愿|梦想|盼望|愿望|想有朝一日|期盼|渴望|想开一家|想学|想考|想去|向往/u;
const WISH_FADING_RE = /渐渐淡了|逐渐淡了|淡了下去|不再强求|没那么执着|不如从前执着|念头淡了/u;
const WISH_RELEASED_RE = /决定放下|主动放弃|坦然放下|彻底放下|不再执着|已经释怀|放下这个念头|放下.{0,8}(?:愿望|心愿|梦想|执念)/u;
const WISH_INTEGRATED_RE = /融入|借着.{1,16}(?:兼顾|融入|实现|转向|推进)|结合.{1,16}(?:转向|兼顾|推进|开展)|把.{1,16}(?:融入|带入|用到)|顺势兼顾/u;
const REACTION_RE = /一时|有些|暂时|当下|松了口气|略有警惕|颇为欣喜|情绪低落|略有失望|心头一沉|心有余悸|感到安心|心里一暖|略显疲惫|略有不安|暂时保持|先观望/u;

const LONG_TERM_EVIDENCE_RE = /多次|反复|连续|连日来|长期|一贯|坚持|习惯|渐渐|逐渐|数次|接连|几周|数月|半年|一年|每天|每日|每逢/u;
const TOPIC_STRIP_RE = /(?:渐渐|逐渐|开始|已经|变得|一直|从此|彻底|暂时|有些|一时|似乎|重新|继续|再次|养成|形成|产生|保持|决定|选择|主动|坦然|的习惯|的念头|的想法|的愿望|的心愿|的兴趣|的态度|的立场|的性格|的信念|的方法|的技巧|的步骤|了|着|过|地|得)/gu;

const SLOT_NOUN_RE = /(?:名额\s*\(?([A-Za-z0-9_-]{1,24})\)?|独占名额|独家名额|唯一名额|唯一席位|唯一机会|唯一职位|头名|第一名|仅限一人|只招一人|独家资格|唯一推荐|入选名单)/u;
const SLOT_CLAIM_VERB_RE = /获得|拿到|拿下|抢到|赢得|夺得|取得|中选|入选|获选|当选|破格录取|直接录取|破格录用|录取为|录取|受聘|获聘|中标|独占/u;
const SLOT_INTENT_RE = /希望|想要?|打算|准备|计划|争取|报名|申请|参加|竞选|尝试|试图|竞争|打听|询问|未|没|没有|未能|没能|尚未|[?？]/u;

const TIER_RANK = {
  achievement: 6,
  belief: 5,
  unknown: 4,
  wish: 3,
  habit: 3,
  interest: 2,
  reaction: 1,
};

const SEMANTIC_STOP_RE = /(?:自己|本人|他们|她们|大家|他人|别人|对方|有人|人们|什么|事情|东西|时候|时间|方面|问题|情况|结果|方式|机会|条件|原因|这里|那里|现在|目前|如今|以后|今后|从此|彻底|一直|一直想|已经|逐渐|渐渐|开始|变得|有些|一时|暂时|当下|稍微|颇为|略显|略有|决定|选择|主动|尝试|试着|打算|准备|计划|继续|再次|重新|仍然|依然|反复|多次|连续|连日来|长期|每天|每日|每逢|养成|形成|产生|保持|拥有|获得|感到|觉得|心头|心里|心中|认为|习惯|信念|立场|态度|原则|性格|性情|人格|处世|心愿|愿望|梦想|盼望|渴望|向往|兴趣|爱好|热衷|喜欢|爱上|融入|结合|借着|顺势|兼顾|推进|开展|带入|用到|放下|放弃|释怀|淡了|执着|强求|周一|周二|周三|周四|周五|周六|周日|昨天|今天|明天|早上|中午|晚上|下午|上午|闲暇|业余|私下|安静|认真|仔细|一起|共同|一下|一次|一个|一只|一件|一本|一把|一张|一名|一位|一点|一些|那个|这个|没有|不再|再也|不要|不能|不会|必须|应该|能够|可以|需要|因为|所以|但是|虽然|而且|然后|于是|并且|以及|或者|还是|如果|假如)/gu;

// Compact causal bridges for natural cause -> inner-state/principle shifts.
// Never used for habits, wishes, or external achievements.
const CAUSAL_BRIDGES = [
  [/拒绝|婉拒|谢绝|背叛|欺骗|失信|陷害|伤害|谎言|出卖|利用|冷落|苛待|逼迫|威胁|袭击/u, /冷漠|信任|轻信|相信|防备|警惕|疏远|心寒|绝望|黑化|不再帮|戒备|怀疑|多疑|寒心|失望|低落|不安|余悸/u],
  [/帮助|安慰|照顾|守护|救命|相助|信任|支持|鼓励|赞扬|表扬|认可|问候|致谢|道谢|送礼|款待/u, /安心|温暖|一暖|欣喜|信任|感激|振奋|信心|放松|舒心|松了口气|善意|亲近/u],
  [/失败|受挫|碰壁|落选|失误|亏损|遗失|损坏|延误|扑空|争执|吵架|危机|变故|离世|重病|火灾|洪水|战乱/u, /低落|失望|谨慎|沮丧|沉重|一沉|不安|焦虑|疲惫|防备|心寒|绝望|冷漠|坚强|谨慎/u],
  [/忙碌|奔波|熬夜|加班|劳累|操劳|赶制|搬运|清点/u, /疲惫|累|休息|松了口气|倦/u],
  [/火灾|失火|烧毁|走水/u, /防火|消防|火烛|备份|小心用火/u],
];

const VALID_HINTS = new Set(['achievement', 'belief', 'unknown', 'wish', 'habit', 'interest', 'reaction']);

export function isExpiredOrStaleFact(fact, state, world) {
  if (!fact) return true;
  if (isExpiredDaily(fact, state, world)) return true;
  return EXPIRED_TEXT_RE.test(String(fact.content || ''));
}

export function isPassiveHobbyGoal(text) {
  const s = plain(text);
  if (!s) return false;
  if (ACTIONABLE_GOAL_RE.test(s)) return false;
  if (PASSIVE_HOBBY_RE.test(s)) return true;
  if (/^(?:喜欢|爱|爱好|热衷|习惯)/u.test(s) && s.length <= 24) return true;
  return false;
}

/**
 * Content-first strict classifier returning:
 * 'achievement' | 'belief' | 'unknown' | 'wish' | 'habit' | 'interest' | 'reaction'
 * plus wishStatus ('active' | 'fading' | 'released' | 'integrated') when tier === 'wish'.
 * A model-supplied `hint` may ONLY escalate to a stricter tier, NEVER downgrade.
 */
export function classifyGrowthTier(text, hint = '') {
  const s = compact(text);
  const h = String(hint || '').trim().toLowerCase();
  const isUnachievedIntent = /^(?:一直|始终)?(?:想|希望|盼望|渴望|梦想|向往|打算|计划|准备|争取)/u.test(s) && !ACHIEVEMENT_DONE_RE.test(s);
  const isAchievement = ACHIEVEMENT_RE.test(s) && !isUnachievedIntent && !/(?:打听|询问|未获|没获|未能|没能|尚未|条件)/u.test(s);
  const hasWish = WISH_RE.test(s) || WISH_FADING_RE.test(s) || WISH_RELEASED_RE.test(s) || WISH_INTEGRATED_RE.test(s);
  const hasSevereBelief = /(?:不再相信|不再信任|再也不信|再也不信任|从此冷漠|彻底冷漠|彻底黑化|彻底绝望|性格大变|性格彻底|性情大变|性情彻底|再也不帮|彻底改变)/u.test(s);
  const isWishLifecycle = (WISH_FADING_RE.test(s) || WISH_RELEASED_RE.test(s) || WISH_INTEGRATED_RE.test(s)) && !hasSevereBelief;
  const hasBelief = BELIEF_RE.test(s);
  const hasHabit = HABIT_RE.test(s);
  const hasInterest = INTEREST_RE.test(s);

  let tier = 'unknown';
  let status = 'active';

  if (isAchievement) {
    tier = 'achievement';
  } else if (isWishLifecycle) {
    tier = 'wish';
    status = WISH_INTEGRATED_RE.test(s)
      ? 'integrated'
      : WISH_RELEASED_RE.test(s)
        ? 'released'
        : 'fading';
  } else if (hasBelief) {
    tier = 'belief';
  } else if (hasHabit) {
    tier = 'habit';
  } else if (hasWish && !hasInterest) {
    tier = 'wish';
    status = 'active';
  } else if (hasInterest) {
    tier = 'interest';
  } else if (hasWish) {
    tier = 'wish';
    status = 'active';
  } else if (REACTION_RE.test(s) && !HIGH_IMPACT_UNKNOWN_RE.test(s)) {
    tier = 'reaction';
  } else {
    tier = 'unknown';
  }

  // Hint may ONLY escalate severity, never downgrade.
  if (VALID_HINTS.has(h) && (TIER_RANK[h] || 0) > (TIER_RANK[tier] || 0)) {
    tier = h;
    if (tier !== 'wish') status = 'active';
  }
  return { tier, status };
}

/**
 * Extracts meaningful semantic tokens (2-char CJK bigrams + alphanumeric tokens)
 * after stripping punctuation, actor names, and generic growth meta-words.
 */
export function extractSemanticTokens(text, actor = null) {
  let s = plain(text).replace(/[，,。；;：:！!？?（）()「」『』"'`·、\[\]{}<>\|\\/]+/gu, ' ');
  if (actor) {
    for (const n of [actor.name, ...(Array.isArray(actor.aliases) ? actor.aliases : [])]) {
      if (n && String(n).length >= 1) s = s.replaceAll(String(n), ' ');
    }
  }
  s = s.replace(SEMANTIC_STOP_RE, ' ');
  const tokens = new Set();
  for (const m of s.matchAll(/[A-Za-z0-9]{2,}|[\p{Script=Han}]{2,}/gu)) {
    const w = m[0];
    if (/^[A-Za-z0-9]+$/u.test(w)) {
      tokens.add(w.toLowerCase());
      continue;
    }
    if (w.length === 2) {
      tokens.add(w);
    } else {
      for (let i = 0; i <= w.length - 2; i++) {
        tokens.add(w.slice(i, i + 2));
      }
    }
  }
  return tokens;
}

export function tokensOverlap(a, b, actor = null) {
  const ta = a instanceof Set ? a : extractSemanticTokens(a, actor);
  const tb = b instanceof Set ? b : extractSemanticTokens(b, actor);
  if (!ta.size || !tb.size) return false;
  for (const t of ta) if (tb.has(t)) return true;
  return false;
}

function causalBridgeMatch(claimText, factText) {
  for (const [causeRe, effectRe] of CAUSAL_BRIDGES) {
    if (causeRe.test(factText) && effectRe.test(claimText)) return true;
  }
  return false;
}

/**
 * Checks whether a single supporting fact semantically corresponds to a growth claim.
 * Strict token overlap for habits/interests/wishes/unknown; allows compact causal
 * bridges for natural cause -> belief/reaction shifts.
 */
export function factCorrespondsToClaim(claim, fact, tier, _status = 'active', actor = null) {
  const c = String(claim || '').trim();
  const f = String(fact?.content ?? fact ?? '').trim();
  if (!c || !f) return false;
  if (tokensOverlap(c, f, actor)) return true;
  if (tier === 'belief' || tier === 'reaction') {
    return causalBridgeMatch(c, f);
  }
  return false;
}

export function canonicalGrowthTopic(text) {
  const k = plain(text)
    .replace(/[，,。；;：:！!（）()「」『』"'`]/gu, '')
    .replace(TOPIC_STRIP_RE, '')
    .trim();
  return k.slice(0, 36);
}

/**
 * Normalizes a fact's text for duplicate/paraphrase detection so repeated or
 * slightly reworded reports NEVER stack to reach multi-event thresholds.
 */
export function normalizeFactSignature(text) {
  return plain(text)
    .replace(/[，,。；;：:！!（）()「」『』"'`]/gu, '')
    .replace(/(?:再次|又一次|又|依然|仍然|还是|确实|已经|已经再次|重复|转述|据说|听说|重申|强调|补充)/gu, '')
    .replace(TOPIC_STRIP_RE, '')
    .trim()
    .slice(0, 48);
}

/**
 * Collects active, directly known, same-branch, same-identity personal facts for `actor`.
 * Separates usable (non-speculative, non-expired) vs historical (expired/stale) facts
 * and deduplicates repeated/paraphrased entries.
 */
export function collectPersonalEvidence(state, actor, world, floor, knowledge) {
  if (!state || !actor || !knowledge) return { usable: [], historical: [], allById: new Map() };
  const live = activeFacts(state, world, floor, false);
  const allById = new Map();
  const usable = [];
  const historical = [];
  const seenSig = new Set();

  for (const f of live.values()) {
    if (!f?.id || f.retracted || f.isFalse || f.pendingHistory) continue;
    if (f.world && f.world !== world) continue;
    const v = knowledge.get(actor.id, f.id);
    if (!v?.original || !['ACTOR', 'WITNESS'].includes(v.kind)) continue;
    if (!Number.isSafeInteger(v.grant?.knownAtFloor) || v.grant.knownAtFloor > floor) continue;
    const text = String(f.content || '').trim();
    if (!text) continue;
    const mentionsSelf = f.entities?.includes(actor.id) || exactActorMatch(text, actor);
    if (!mentionsSelf) continue;

    allById.set(f.id, f);
    if (isExpiredOrStaleFact(f, state, world)) {
      historical.push(f);
      continue;
    }
    if (SPECULATIVE_RE.test(text) && !WISH_FACT_RE.test(text)) continue;

    const sig = normalizeFactSignature(text);
    if (sig && seenSig.has(sig)) continue;
    if (sig) seenSig.add(sig);
    usable.push(f);
  }

  usable.sort((a, b) => (a.floor ?? 0) - (b.floor ?? 0) || String(a.id).localeCompare(String(b.id)));
  historical.sort((a, b) => (a.floor ?? 0) - (b.floor ?? 0) || String(a.id).localeCompare(String(b.id)));
  return { usable, historical, allById };
}

export function distinctEvidenceFacts(facts) {
  const out = [];
  const seen = new Set();
  for (const f of facts || []) {
    const sig = normalizeFactSignature(f?.content || '');
    if (!sig || seen.has(sig)) continue;
    seen.add(sig);
    out.push(f);
  }
  return out;
}

export function hasLongTermEvidence(facts) {
  return (facts || []).some(f => LONG_TERM_EVIDENCE_RE.test(String(f?.content || '')));
}

export function hasMajorTurningEvidence(facts) {
  return (facts || []).some(f => MAJOR_TURNING_RE.test(String(f?.content || '')));
}

export function isSingleMinorRefusal(facts) {
  const uniq = distinctEvidenceFacts(facts);
  if (!uniq.length || uniq.length > 1) return false;
  const text = String(uniq[0]?.content || '');
  return MINOR_REFUSAL_RE.test(text) && !MAJOR_TURNING_RE.test(text);
}

export function isSpeculativeText(text) {
  const s = String(text || '');
  if (WISH_FACT_RE.test(s) && !/如果|假如|假设|可能|也许|听说|传闻|据说|谣言|猜测|打听未果|未获回复|[?？]/u.test(s)) {
    return false;
  }
  return SPECULATIVE_RE.test(s);
}

export function mentionsOtherActorExclusively(text, actor, state) {
  return otherActorMatch(text, actor, state) && !exactActorMatch(text, actor);
}

/**
 * Extracts a deterministic, traversal-order-independent scarce slot key when a
 * sentence or proposal claims an exclusive/shared slot. Returns '' for wishes/attempts.
 */
export function extractSlotKey(text, env, placeId = '') {
  const s = compact(text);
  if (!s) return '';
  const m = SLOT_NOUN_RE.exec(s);
  if (!m) return '';
  if (!SLOT_CLAIM_VERB_RE.test(s)) return '';
  if (SLOT_INTENT_RE.test(s.slice(0, m.index + m[0].length))) return '';
  const token = m[1] ? `id:${m[1]}` : m[0];
  // Explicit slot IDs (e.g. 名额(S12)) are world-scoped so cross-place claims still collide.
  const scope = m[1] ? 'world' : (placeId || 'world');
  return JSON.stringify(['slot', env?.world || '当前世界', scope, token]);
}

/**
 * Selects up to `maxItems` older important personal milestone facts within `maxChars`,
 * matching active growth topics, wishes, interests, or turning points while staying
 * strictly personal to `actor.id` and never altering ordinary recent memories.
 */
export function selectRelevantMilestones(state, actor, env, floor, knowledge, maxItems = 3, maxChars = 240) {
  if (!state || !actor || !knowledge) return [];
  const world = env?.world || '当前世界';
  const { usable } = collectPersonalEvidence(state, actor, world, floor, knowledge);
  if (!usable.length) return [];

  const topicTokens = [];
  for (const e of actor.growth?.entries || []) {
    if (e?.active === false || !e?.topicKey) continue;
    if (e.topicKey.length >= 2) topicTokens.push(e.topicKey.slice(0, 8));
  }
  const goalTopic = actor.goal ? canonicalGrowthTopic(actor.goal) : '';
  if (goalTopic.length >= 2) topicTokens.push(goalTopic.slice(0, 8));

  const scored = [];
  for (const f of usable) {
    const content = String(f.content || '').trim();
    if (!content) continue;
    let score = 0;
    if (MAJOR_TURNING_RE.test(content)) score += 5;
    if (WISH_RE.test(content) || INTEREST_RE.test(content) || HABIT_RE.test(content) || BELIEF_RE.test(content)) score += 3;
    if (LONG_TERM_EVIDENCE_RE.test(content)) score += 2;
    if (topicTokens.some(tok => content.includes(tok))) score += 4;
    if (f.origin !== 'sim') score += 1;
    // Skip trivial routine lines with no relevance signal unless no older milestones exist.
    if (score < 2) continue;
    scored.push({ f, score });
  }

  scored.sort((a, b) => b.score - a.score || (b.f.floor ?? 0) - (a.f.floor ?? 0) || String(a.f.id).localeCompare(String(b.f.id)));
  const picked = scored.slice(0, maxItems).sort((a, b) => (a.f.floor ?? 0) - (b.f.floor ?? 0));

  const out = [];
  let total = 0;
  for (const { f } of picked) {
    const row = `[${f.id}] ${String(f.content || '').trim().slice(0, 80)}`;
    if (total + row.length > maxChars) break;
    out.push(row);
    total += row.length;
  }
  return out;
}
