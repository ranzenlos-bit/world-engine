// Bounded, evidenced daily life changes for offscreen actors.
// Pure domain logic: validates pre-action records, enforces worldbook/card rules,
// handles expiration & deduplication, and never writes host state or invents evidence.
import { validateGroups } from './causes.mjs';
import { proof, elapsedSince, requiredMs } from './journey.mjs';
import { activeFacts } from './intersections.mjs';
import { compact, plain, claims as effectClaims } from './effect-claims.mjs';
import {
  exactActorMatch,
  otherActorMatch,
  toolPermissionAllowsActor,
  ruleTargetsOtherActor,
  sentenceMatchesSkillAction,
  splitSkillEvidenceUnits,
  extractSkillClaimsFromClause,
} from './daily-evidence.mjs';

const dayOk = n => Number.isSafeInteger(n) && n >= 0;

// Non-factual / speculative / failed-inquiry markers in supporting evidence.
const NON_FACT_DAILY_RE = /如果|假如|假设|可能|也许|或许|似乎|听说|传闻|据说|谣言|误以为|猜测|梦见|打算|计划|准备|希望|想要?|要是能|建议|抱怨|打听未果|没打听到|扑空|未获回复|未答复|尚未确定|待定|暂时不知|不确定|[?？]/u;

// Rule text detection for background enforcement only (never leaked into prompts).
const DAILY_RULE_TOPIC_RE = /营业时间|开门|开张|开业|打烊|关门|收摊|出摊|店规|作息|学徒|练习|学艺|操作|工具|工艺|手艺/u;
const DAILY_RULE_COND_RE = /禁止|不得|不能|不允许|严禁|不准|不可私自|统一规定|统一由|只有|仅限|至少练习|需要.{0,8}(?:小时|分钟|天|日)/u;

// Hours adjustment claim & scope markers.
const HOURS_TOPIC_RE = /开门|开张|开业|打烊|关门|收摊|出摊|营业时间|营业|店规|作息/u;
const HOURS_COMMIT_RE = /(?:决定|改为|改到|改在|定为|暂改|试行|实行|修改.{0,6}店规|写进店规|调整(?:了)?(?:本?店)?(?:营业|开门|开张|打烊|关门|收摊|店规|作息)|(?:提早|提前|推迟|延后).{0,6}(?:开门|开张|开业|打烊|关门|收摊)|(?:延长|缩短)营业)/u;
const FOLLOWUP_REF_RE = /^(?:按|照|依|遵照)/u;
const HOURS_REF_CUE_RE = /旧安排|原安排|调整后的时间|提早开门|提前开门|提早打烊|提前打烊|开门|打烊|营业时间/u;
const HOURS_OVERREACH_PERM_RE = /永久|长期|一直|永远|今后一律|以后每天|今后每天|长期店规/u;
const HOURS_OVERREACH_SCOPE_RE = /全城|全镇|全村|全街|所有店|所有商铺|所有铺子|各家|别家|其他店|别的店|原卡|世界书|全城规则|统一规定/u;
const HOURS_ONEOFF_RE = /^(?:今天|今日|刚才|昨日|昨天|昨晚|刚才顺手|顺手)?(?:早些|提前|早早|晚些)?(?:收了摊|关了门|打了烊|歇了业|开了门)$/u;
const HOURS_OCCASION_RE = /(赶集日|集市日|早市|晚市|渡班|雨季|汛期|节假日)/u;

// Skill / daily operation mastery claim markers.
const SKILL_VERB_RE = /(?:学会|掌握|练会|摸透|熟练掌握|能够独立完成|能独立完成|能独立操作|独立掌握|正式掌握|学成)(?:了)?/gu;
const SKILL_OVERREACH_PROF_RE = /成为(?:正式)?(?:面包师|大厨|厨师|铁匠|医师|大夫|药师|船长|工匠|大师|师傅|宗师|专家|学者|法师|骑士|术士|炼金师)|获得.{0,8}(?:执业资格|职业资质|从业资格|正式资质|行会执照|资格证|大师称号|完整手艺|整门手艺|全套手艺|全部技艺)|整门(?:手艺|技艺|职业)|全套(?:手艺|技艺|工艺)/u;
const SKILL_OVERREACH_SUPER_RE = /魔法|法术|咒语|剑术|刀法|内功|真气|灵力|斗气|炼丹|炼器|阵法|秘术|禁术|绝技|超凡|异能|神通|血脉|炼金|附魔|晋升|突破/u;
const SKILL_OVERREACH_BUNDLE_RE = /加薪|涨薪|涨工资|领到工资|薪水|秘方|秘密|额外知情|解锁权限|成为恋人|确立关系|顺带获得|同时获得.{0,6}(?:资格|薪|秘|权|爱)/u;
const SKILL_OVERREACH_COMPLEX_RE = /外科手术|锻造名剑|独立造船|大型机械|精密仪器|复杂工艺/u;

// Local negation / intent window checked right before a matched verb.
const LOCAL_NEG_RE = /(?:尚未|没有|未能|没能|未曾|并未|不曾|还没|暂未|暂不|不打算|不准备|不会|无意|无法|没|未|不)\s*(?:能|会|再|去|愿)?$/u;
const LOCAL_INTENT_RE = /(?:想|想要|希望|打算|准备|计划|争取|试图|渴望|考虑)\s*(?:去|能|要)?$/u;

const SAFE_PREFIX_RE = /^(?:清点|核对|整理|盘点|检查|打扫|打听|询问|提交|擦拭|准备|继续练习|尝试|试做)(?:了)?[^，,。；;！!\n]{1,24}$/u;

// Basis verification patterns.
const OWNER_AUTH_RE = /店主|掌柜|老板|铺主|东家|经营|负责管理|负责决定|主持|自家铺子|管理自己/u;
const NEG_AUTH_RE = /不是|并非|非本|不再|从未|没有|并未|尚未|已卸任|已辞去|已转让|已交出|无权|不得|不能|不负责|不再管理|不再经营|不是店主|不是掌柜|不是老板/u;
const NON_OWNER_RE = /学徒|伙计|帮工|顾客|路人|过客|无权|不得决定|无决定权|不能决定/u;
const EXT_COND_TOPIC_RE = /渡班|早班|班船|船期|集市|赶集|早市|晚市|客流|供货|送货|宵禁|城门|码头|轮班|班车|驿车|市集|商队|作息/u;
const EXT_COND_CHANGE_RE = /调整|提前|提早|推迟|延后|延长|缩短|改到|改为|改期|增多|大增|提前发船|提前发车|提前开市|生效|实行|变更/u;
const CONDITION_DENIAL_RE = /没有|并未|未曾|尚未|未发生|没发生|未作|未调整|未改|照旧|照常|维持原状|未变|不变|取消|撤销|作废|中止|驳回|否决|失败|落空/u;
const CONDITION_FUTURE_RE = /下周|下月|下个月|下季|下一季|明年|来春|来年|次月|次年|日后|以后|将来|未来|才会|将会|将要|即将|拟于|预计|计划于|届时|尚未生效|还未实行|暂未实行|起才/u;
const ONEOFF_CLOSE_BASIS_RE = /早收摊|提前收摊|早关门|早早打烊|提前关门|早早收摊/u;

const TOOL_OK_RE = /工具|割包刀|划刀|案板|面团|木刨|针线|秤杆|器材|备料|工具齐全|配有|备有|允许使用|提供.{0,8}工具|空闲|有机会|练习机会|当学徒|打下手|做工|帮忙/u;
const TOOL_BAD_RE = /缺少工具|没有工具|无工具|工具损坏|工具坏了|禁止触碰|不让碰|不得使用|没有机会|无机会/u;
const PRACTICE_RE = /(?:亲手|动手|自己|反复|多次|连续|数次|实际)?(?:练习|实操|试做|演练|操作|划出|划过|划好|缝制|缝补|缝好|修补|修理|修好|修整|擦洗|清洗|擦拭|刷洗|冲洗|打磨|抛光|编织|熬煮|炖煮|蒸煮|冲泡|烘烤|烘干|裁剪|切割|装订|组装|拆卸|称量|校准|校对|上蜡|涂抹|包扎|打包|捆扎|抄写|誊抄|裱糊|拓印|调配|上釉|晾晒|熨烫|锁边)/u;
const PRACTICE_OK_RE = /成功|完成|稳定|合格|整齐|顺利|成效|已经能|像样|熟练|无误|平整|切开|划好|缝好|修好|做好|洗净|擦净|编好|织好|磨平|磨光|煮好|泡好|烤好|叠好|捆牢|钉牢|装好|调好|校好|量好|画好/u;
const COACH_RE = /(?:手把手|当面|亲自)?(?:教|指导|指点|示范)/u;
const BAD_PRACTICE_RE = /旁观|远远看|在旁看|只看不练|光看|想学|打算学|希望学会|失败|未成功|没成功|没有成功|并未成功|未能成功|不成功|尚未成功|未掌握|没掌握|划坏|划歪|切坏|切歪|缝坏|缝歪|做坏|搞砸|没做成|未做成|没有进展|无进展|仍不稳|不够稳|没能完成|未能完成|屡次失败|始终没成功/u;

const SESSION_COMPLETE_RE = /(?:完成|做完|结束)(?:了)?(?:今天|今日|本次|这次|当次)?(?:的)?(?:练习|实操|训练|试做)|(?:练习|实操|训练|试做)(?:已|已经)?(?:完成|结束)/gu;
const NEGATED_SUCCESS_RE = /(?:未|没|没有|并未|未能|没能|尚未|不)\s*(?:能|曾)?(?:成功|完成|稳定|合格|整齐|顺利|划好|切好|缝好|修好|做好|洗净|擦净|编好|织好|磨平|磨光|煮好|泡好|烤好|叠好|捆牢|钉牢|装好|调好|校好|量好|画好)/gu;

// Named shop/venue extraction catches even unregistered shops NOT present in state.places.
const SHOP_NAME_RE = /[\p{Script=Han}]{1,10}(?:面包铺|杂货铺|铁匠铺|药铺|茶铺|茶肆|酒铺|布铺|米铺|鞋铺|肉铺|鱼铺|书铺|花铺|面铺|裁缝铺|布庄|铺子|商铺|小店|店铺|茶馆|医馆|酒馆|客栈|旅店|工坊|作坊|船厂|商行|钱庄|书局|酒楼|茶楼|饭馆|餐厅|铺|店|坊|馆)/gu;
const GENERIC_SHOP_SET = new Set([
  '本店', '自家铺子', '自己铺子', '这家铺子', '这家店', '该店', '该铺', '铺子', '店铺',
  '小店', '门店', '店面', '店里', '店门', '店规', '商铺', '各家店', '所有店', '别家',
  '其他店', '别的店', '全城商铺', '所有商铺', '所有铺子', '药店', '茶店', '酒铺子',
]);
const LEAD_PREP_RE = /^(?:决定|试行|暂定|临时|改为|改到|改在|位于|管理|经营|负责|主持|前往|来到|走进|进入|来自|出自|在|把|将|让|对|给|去|到|进|于|为|向|由|是|和|与|及|的|本周|这周|今日|今天|赶集日|集市日)+/u;

const PREFIX_BOUNDARY_OK = /^[、，,。；;：:！？!?\s"'「」『』（）()\[\]在的为向由是把对给让去到进于自本管理经营负责主持和与及或]/u;

const CN_NUM = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function parseCnSmallInt(str) {
  const s = String(str || '').trim();
  if (/^\d+$/.test(s)) return Number(s);
  if (s.length === 1 && s in CN_NUM) return CN_NUM[s];
  const m = /^([一二两三四五六七八九]?)十([一二两三四五六七八九]?)$/u.exec(s);
  if (!m) return NaN;
  const tens = m[1] ? CN_NUM[m[1]] : 1;
  const ones = m[2] ? CN_NUM[m[2]] : 0;
  return tens * 10 + ones;
}

function isLocallyNegatedOrIntent(clause, matchIndex) {
  const before = clause.slice(Math.max(0, matchIndex - 10), matchIndex);
  return LOCAL_NEG_RE.test(before) || LOCAL_INTENT_RE.test(before);
}

export function isDailyRuleText(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 220) return false;
  return DAILY_RULE_TOPIC_RE.test(text) && DAILY_RULE_COND_RE.test(text);
}

export function isExpiredDaily(fact, state, world) {
  const dc = fact?.dailyChange;
  if (!dc || typeof dc !== 'object') return false;
  if (dc.expiresOnDay != null && Number.isSafeInteger(state?.clock?.day) && state.clock.day >= dc.expiresOnDay) {
    return true;
  }
  if (dc.expiresAtHours != null) {
    const targetWorld = fact.world || world;
    const w = state?.living?.worlds?.find(x => x?.name === targetWorld);
    if (Number.isFinite(w?.hours) && w.hours >= dc.expiresAtHours) return true;
  }
  return false;
}

// First strip schedule-shift offsets ("提早2小时", "每天提早1小时") so they are
// NEVER mistaken for validity durations. Vague words ("临时", "暂定") never invent a 7d TTL.
function parseHoursWindow(clause) {
  const s = compact(clause);
  const stripped = s.replace(
    /(?:每天|每日)?(?:提早|提前|推迟|延后|延长|缩短|早开|晚开|早关|晚关|多开|少开)\s*(?:半|\d{1,2}(?:\.\d+)?|[零一二两三四五六七八九十]{1,2})\s*(?:个)?(?:小时|分钟|刻钟|时辰)/gu,
    '',
  );

  const numDay = /(?:试行|暂定|为期|仅限|维持|持续|连续)?(\d{1,2})\s*(?:天|日)/u.exec(stripped);
  if (numDay) {
    const n = Number(numDay[1]);
    if (n >= 1 && n <= 30) return { days: n, hours: null, windowKey: `${n}d`, unbounded: false };
  }
  const cnDay = /(?:试行|暂定|为期|仅限|维持|持续|连续)([一二两三四五六七八九十]{1,2})\s*(?:天|日)/u.exec(stripped);
  if (cnDay) {
    const n = parseCnSmallInt(cnDay[1]);
    if (n >= 1 && n <= 30) return { days: n, hours: null, windowKey: `${n}d`, unbounded: false };
  }
  if (/今天|今日|当日|仅今日|仅限今日|一天/u.test(stripped)) return { days: 1, hours: null, windowKey: '1d', unbounded: false };
  if (/今明两天|今明两日|两天|两日/u.test(stripped)) return { days: 2, hours: null, windowKey: '2d', unbounded: false };
  if (/三天|三日|近三日/u.test(stripped)) return { days: 3, hours: null, windowKey: '3d', unbounded: false };
  if (/本周|这周|这一周|一周|七天|七日/u.test(stripped)) return { days: 7, hours: null, windowKey: '7d', unbounded: false };
  if (/半月|半个月|十五天/u.test(stripped)) return { days: 15, hours: null, windowKey: '15d', unbounded: false };
  if (/本月|这月|一个月|三十天/u.test(stripped)) return { days: 30, hours: null, windowKey: '30d', unbounded: false };

  // Hour-based TTL requires an explicit validity keyword on the stripped text.
  const numHour = /(?:试行|暂定|为期|仅限|维持|持续|有效)(\d{1,3})\s*(?:个)?小时/u.exec(stripped);
  if (numHour) {
    const n = Number(numHour[1]);
    if (n >= 1 && n <= 168) return { days: null, hours: n, windowKey: `${n}h`, unbounded: false };
  }
  return { days: null, hours: null, windowKey: '', unbounded: true };
}

function parseHoursDirection(clause) {
  if (/(?:提早|提前).{0,6}(?:开门|开张|开业|出摊)/u.test(clause)) return 'early_open';
  if (/(?:推迟|延后|晚).{0,6}(?:开门|开张|开业|出摊)/u.test(clause)) return 'late_open';
  if (/(?:提早|提前).{0,6}(?:打烊|关门|收摊)/u.test(clause)) return 'early_close';
  if (/(?:推迟|延后|晚).{0,6}(?:打烊|关门|收摊)/u.test(clause)) return 'late_close';
  if (/延长营业/u.test(clause)) return 'extend';
  if (/缩短营业/u.test(clause)) return 'shorten';
  return 'shift';
}

// Secondary colloquial mastery tail inside the same event (e.g. "学会了修补瓷器，也会编织竹篮").
const EXTRA_MASTERY_RE = /(?:^|[并且又还也])(?:顺便|顺带|同时)?(?:也会|也能|已会|已能|又会|还会|并会)(?:独立)?[\p{Script=Han}]{2,}/u;

function extractNamedShops(text) {
  const out = [];
  for (const m of String(text || '').matchAll(SHOP_NAME_RE)) {
    const raw = m[0].replace(LEAD_PREP_RE, '').trim();
    if (!raw || raw.length < 2 || GENERIC_SHOP_SET.has(raw)) continue;
    if (/^(?:开|关|进|出|到|在|去|回|过|这|那|本|自|他|她|其|别|各|所|全)/.test(raw) && raw.length <= 2) continue;
    out.push(raw);
  }
  return [...new Set(out)];
}

export function extractDailyClaims(text) {
  const s = plain(text);
  if (!s) return [];
  const out = [];
  const clauses = s.split(/[，,。；;！!\n]+/u).map(x => x.trim()).filter(Boolean);
  for (const c of clauses) {
    // Hours adjustments (local-polarity aware: leading "没有..." / "按旧安排..." cannot suppress a commit verb).
    const hasHoursTopic = HOURS_TOPIC_RE.test(c);
    const hoursMatch = HOURS_COMMIT_RE.exec(c);
    const hasHoursCommit = !!hoursMatch && !isLocallyNegatedOrIntent(c, hoursMatch.index);
    const hasHoursPerm = HOURS_OVERREACH_PERM_RE.test(c);
    const hasHoursScope = HOURS_OVERREACH_SCOPE_RE.test(c);
    if (hasHoursTopic && (hasHoursCommit || hasHoursPerm || hasHoursScope) && !HOURS_ONEOFF_RE.test(c)) {
      const followupOnly = FOLLOWUP_REF_RE.test(c) && !hasHoursCommit && !hasHoursPerm && !hasHoursScope;
      if (!followupOnly) {
        let win = parseHoursWindow(c);
        // Handle multi-clause trial phrasing like "决定试行3天，每天提早1小时开门".
        if (win.unbounded && clauses.length > 1) {
          const fullWin = parseHoursWindow(s);
          if (!fullWin.unbounded) win = fullWin;
        }
        const occ = HOURS_OCCASION_RE.exec(c)?.[1] || '';
        const overreach = hasHoursPerm || hasHoursScope || (/店规/.test(c) && !win.days && !win.hours);
        out.push({
          kind: 'hours',
          raw: c,
          direction: parseHoursDirection(c),
          occasion: occ,
          ...win,
          overreach,
        });
      }
    }

    // Skill / operation mastery: extract ALL un-negated mastery claims and coordinated
    // compounds within the clause (never stop at the first verb or truncate silently).
    const skillClaims = extractSkillClaimsFromClause(c, {
      skillVerbRe: SKILL_VERB_RE,
      isLocallyNegatedOrIntent,
      overProfRe: SKILL_OVERREACH_PROF_RE,
      overSuperRe: SKILL_OVERREACH_SUPER_RE,
      overBundleRe: SKILL_OVERREACH_BUNDLE_RE,
      overComplexRe: SKILL_OVERREACH_COMPLEX_RE,
    });
    if (skillClaims.length) {
      out.push(...skillClaims);
    } else if (out.some(x => x.kind === 'skill') && EXTRA_MASTERY_RE.test(c) && !LOCAL_NEG_RE.test(c)) {
      out.push({
        kind: 'skill',
        raw: c,
        operation: '',
        operationKey: '',
        objects: [],
        families: [],
        residualVerbs: [],
        overreach: true,
      });
    }
  }
  return out;
}

export function dailyClaims(text) {
  return extractDailyClaims(text).length > 0;
}

// Ensure `shopName` is NOT merely a suffix of a longer distinct shop name
// (e.g. "东城白鹭面包铺" MUST NOT match "白鹭面包铺").
export function exactShopMatch(text, shopName) {
  if (typeof text !== 'string' || typeof shopName !== 'string' || !shopName) return false;
  let from = 0;
  while (from <= text.length - shopName.length) {
    const idx = text.indexOf(shopName, from);
    if (idx < 0) return false;
    const prev = idx === 0 ? '' : text[idx - 1];
    if (idx === 0 || PREFIX_BOUNDARY_OK.test(prev)) {
      return true;
    }
    from = idx + 1;
  }
  return false;
}

function otherPlaceMentioned(text, placeName, state) {
  for (const p of state.places || []) {
    if (p?.name && p.name !== placeName && exactShopMatch(text, p.name)) return true;
  }
  return false;
}

function maskExactShop(text, placeName) {
  if (!text || !placeName) return text;
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text.startsWith(placeName, i)) {
      const prev = i === 0 ? '' : text[i - 1];
      if (i === 0 || PREFIX_BOUNDARY_OK.test(prev)) {
        out += ' ';
        i += placeName.length;
        continue;
      }
    }
    out += text[i];
    i++;
  }
  return out;
}

function differentNamedShopMentioned(text, placeName, state) {
  if (otherPlaceMentioned(text, placeName, state)) return true;
  // Mask exact occurrences of `placeName` first so trailing role nouns like "白鹭面包铺店主"
  // do not merge with the single-char suffix "店" inside SHOP_NAME_RE, while keeping
  // distinct prefixes ("东城白鹭面包铺") and unregistered shops ("翠柳布庄") intact.
  const masked = maskExactShop(String(text || ''), placeName);
  for (const raw of extractNamedShops(masked)) {
    if (raw === placeName) continue;
    return true;
  }
  return false;
}

function violatesDailyRule(claim, actor, place, env, state) {
  if (claim.kind === 'skill' && env.reserveGrowth) return true;
  const lines = [];
  for (const r of [...(env.dailyRules || []), ...(env.serviceRules || [])]) {
    if (typeof r?.text === 'string') lines.push(...r.text.split(/[。！？；\n]/u));
  }
  for (const src of [env.permissions, env.fullRules]) {
    if (typeof src === 'string') lines.push(...src.split(/[。！？；\n]/u));
  }
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || NON_FACT_DAILY_RE.test(line)) continue;
    if (ruleTargetsOtherActor(line, actor, state)) continue;
    if (claim.kind === 'hours') {
      if (!HOURS_TOPIC_RE.test(line)) continue;
      const appliesHere = exactShopMatch(line, place.name) || /全城|全镇|所有商铺|所有铺子|各家|商铺/.test(line);
      if (!appliesHere) continue;
      if (/禁止|不得|不能|不允许|严禁|不准|不可私自|统一规定|统一由/u.test(line)) {
        return true;
      }
    } else if (claim.kind === 'skill') {
      if (!/禁止|不得|不能|不允许|严禁|不准/u.test(line)) continue;
      const appliesActor = exactActorMatch(line, actor) || /学徒|伙计|帮工|任何人|所有人|他人/u.test(line);
      const appliesPlace = !env.places || exactShopMatch(line, place.name) || (!line.includes('铺') && !line.includes('店') && !line.includes('坊'));
      const overlapsTopic = /学习|学艺|练习|操作|使用工具|动刀|触碰工具|后台掌握/u.test(line) ||
        claim.objects.some(t => line.includes(t));
      if ((appliesActor || exactShopMatch(line, place.name)) && appliesPlace && overlapsTopic) {
        return true;
      }
    }
  }
  return false;
}

function requiredPracticeMs(claim, place, env, duration) {
  if (!duration) return 0;
  let need = 0;
  for (const r of env.dailyRules || []) {
    for (const raw of String(r?.text || '').split(/[。！？；\n]/u)) {
      const line = raw.trim();
      if (!line || NON_FACT_DAILY_RE.test(line)) continue;
      if (exactShopMatch(line, place.name) || claim.objects.some(t => line.includes(t))) {
        const ms = requiredMs([line], duration);
        if (ms && ms > need) need = ms;
      }
    }
  }
  return need;
}

function usableBasisFact(state, knowledge, actor, id, env, floor) {
  const f = proof(state, knowledge, actor, id, env.world, floor);
  if (!f) return null;
  if (f.origin === 'sim' && (!Number.isSafeInteger(f.floor) || f.floor >= floor)) return null;
  if (isExpiredDaily(f, state, env.world)) return null;
  return f;
}

function verifyHoursGroup(facts, actor, place, claim, state, floor) {
  let latestAuthFloor = -1;
  let latestNegAuthFloor = -1;
  let hasCondition = false;
  const occStem = claim.occasion ? claim.occasion.replace(/日$/u, '') : '';

  for (const f of facts) {
    const content = String(f.content || '');
    const fl = Number.isSafeInteger(f.floor) ? f.floor : 0;
    for (const rawSent of content.split(/[。！？；\n]+/u)) {
      const sent = rawSent.trim();
      if (!sent || NON_FACT_DAILY_RE.test(sent)) continue;

      // 1. Authority: exact actor explicitly manages/owns THIS exact shop
      // (never a shorter name inside a longer unregistered/registered name, never negated, never another shop).
      if (
        exactShopMatch(sent, place.name) &&
        exactActorMatch(sent, actor) &&
        !otherActorMatch(sent, actor, state) &&
        !differentNamedShopMentioned(sent, place.name, state)
      ) {
        const isNeg = NEG_AUTH_RE.test(sent) || NON_OWNER_RE.test(sent);
        if (OWNER_AUTH_RE.test(sent) || (isNeg && /管理/u.test(sent))) {
          if (isNeg) {
            if (fl >= latestNegAuthFloor) latestNegAuthFloor = fl;
          } else if (fl >= latestAuthFloor) {
            latestAuthFloor = fl;
          }
        }
      }

      // 2. Independent external operational condition (already occurred, neither negated nor future-only).
      if (
        !ONEOFF_CLOSE_BASIS_RE.test(sent) &&
        !CONDITION_DENIAL_RE.test(sent) &&
        !CONDITION_FUTURE_RE.test(sent) &&
        EXT_COND_TOPIC_RE.test(sent) &&
        EXT_COND_CHANGE_RE.test(sent)
      ) {
        if (!occStem || sent.includes(occStem) || sent.includes(claim.occasion)) {
          hasCondition = true;
        }
      }
    }
  }

  // Also check if any newer active verified fact at this shop revokes THIS exact actor's authority.
  // Sentence-scoped + exact actor boundaries so "林青禾不是店主" never revokes real "青禾".
  if (latestAuthFloor >= 0) {
    for (const f of state.facts || []) {
      if (!f || f.retracted || f.isFalse || f.pendingHistory) continue;
      if (!Number.isSafeInteger(f.floor) || f.floor < latestAuthFloor || f.floor > floor) continue;
      for (const rawSent of String(f.content || '').split(/[。！？；\n]+/u)) {
        const sent = rawSent.trim();
        if (!sent || NON_FACT_DAILY_RE.test(sent)) continue;
        if (
          exactShopMatch(sent, place.name) &&
          exactActorMatch(sent, actor) &&
          !otherActorMatch(sent, actor, state) &&
          !differentNamedShopMentioned(sent, place.name, state) &&
          (OWNER_AUTH_RE.test(sent) || /管理/u.test(sent)) &&
          (NEG_AUTH_RE.test(sent) || NON_OWNER_RE.test(sent))
        ) {
          return false;
        }
      }
    }
  }

  return latestAuthFloor >= 0 && latestAuthFloor > latestNegAuthFloor && hasCondition;
}

function verifySkillGroup(facts, actor, place, claim, state, env, floor, duration) {
  let hasToolOrOpp = false;
  let hasSuccessPractice = false;
  let hasCoachingWithPractice = false;
  let earliestStart = Infinity;

  for (const f of facts) {
    const content = String(f.content || '');
    for (const rawSent of content.split(/[。！？；\n]+/u)) {
      const sent = rawSent.trim();
      if (!sent || NON_FACT_DAILY_RE.test(sent)) continue;
      if (TOOL_BAD_RE.test(sent)) return false;

      // Tool / opportunity must belong to this shop and must not exclusively target another actor.
      if (
        TOOL_OK_RE.test(sent) &&
        (!differentNamedShopMentioned(sent, place.name, state) || exactShopMatch(sent, place.name)) &&
        toolPermissionAllowsActor(sent, actor, state)
      ) {
        hasToolOrOpp = true;
      }

      // Split multi-event sentences into independent event units so actions, objects,
      // success/failure polarity, subjects, and coaching recipients never leak across events.
      const { globalFailed, units } = splitSkillEvidenceUnits(sent, {
        placeName: place.name,
        actor,
        state,
        coachRe: COACH_RE,
        maskExactShop,
      });
      if (globalFailed) continue;

      for (const u of units) {
        if (BAD_PRACTICE_RE.test(u.text)) continue;
        if (!u.matchesActor) continue;
        if (!sentenceMatchesSkillAction(u.noShop, claim)) continue;

        // Strip session-completion phrasing ("练习完成") and negated success ("未成功")
        // so neither can ever masquerade as actual task mastery.
        const successText = u.text
          .replace(SESSION_COMPLETE_RE, '')
          .replace(NEGATED_SUCCESS_RE, '');
        if (!PRACTICE_RE.test(u.text) || !PRACTICE_OK_RE.test(successText)) continue;

        if (u.isCoaching) {
          hasCoachingWithPractice = true;
        } else {
          hasSuccessPractice = true;
        }
        if (Number.isSafeInteger(f.floor) && f.floor < earliestStart) earliestStart = f.floor;
      }
    }
  }

  // Require tool/opportunity and single-sentence bound action + object + actor + success/coaching.
  if (!hasToolOrOpp) return false;
  if (!hasSuccessPractice && !hasCoachingWithPractice) return false;

  const needMs = requiredPracticeMs(claim, place, env, duration);
  if (needMs > 0) {
    if (!Number.isFinite(earliestStart)) return false;
    const elapsed = elapsedSince(state.clock?.timeline, env.world, earliestStart, floor);
    if (elapsed == null || elapsed < needMs) return false;
  }
  return true;
}

function uniqueShopPlace(state, actor, env, event) {
  const found = (state.places || []).filter(p => p?.id === actor?.place && p.name && !p.virtual);
  if (found.length !== 1) return null;
  const place = found[0];
  if (place.world && place.world !== env.world) return null;
  if ((state.places || []).some(p => p !== place && p.name === place.name)) return null;
  if (event?.where && event.where !== place.name) return null;
  return place;
}

function safeAttemptPrefix(what, name) {
  const start = String(what || '').split(/[，,。；;！!\n]/u, 1)[0].trim();
  if (start.length >= String(what || '').length) return '';
  const body = start.startsWith(name) ? start.slice(name.length).trim() : start;
  if (!SAFE_PREFIX_RE.test(body) || effectClaims(body) || dailyClaims(body)) return '';
  return body;
}

function citesExpiredDaily(event, fallback, state, world) {
  const ids = [];
  if (event?.basisFactId) ids.push(event.basisFactId);
  if (fallback) ids.push(fallback);
  if (Array.isArray(event?.basisFactIds)) ids.push(...event.basisFactIds);
  if (Array.isArray(event?.basisGroups)) {
    for (const g of event.basisGroups) if (Array.isArray(g)) ids.push(...g);
  }
  for (const id of ids) {
    const f = (state.facts || []).find(x => x?.id === id && !x.retracted && !x.isFalse);
    if (f && isExpiredDaily(f, state, world)) return true;
  }
  return false;
}

function reliesOnExpiredHoursWithoutActive(body, actor, place, state, world) {
  if (!FOLLOWUP_REF_RE.test(body) || !HOURS_REF_CUE_RE.test(body)) return false;
  if (!actor || !place) return false;
  let hasExpired = false;
  let hasActive = false;
  for (const f of state.facts || []) {
    if (f?.origin !== 'sim' || f.retracted || f.isFalse) continue;
    if (f.dailyChange?.kind !== 'hours' || f.dailyChange.placeId !== place.id) continue;
    if (isExpiredDaily(f, state, world)) hasExpired = true;
    else hasActive = true;
  }
  return hasExpired && !hasActive;
}

/**
 * Validates daily small-change claims (bounded shop hours & concrete daily operations)
 * within an action reply. Returns `{ keys: Map<event, {key, kind, world, daily}>, affected: Set<string> }`.
 */
export function checkDailyChanges(obj, ctx, fallback, acceptedEffects = new Map()) {
  const { state, knowledge, env, floor, solo, duration } = ctx;
  const affected = new Set();
  const keys = new Map();
  const kept = [];
  const acceptedDaily = [];
  const actorOf = e => solo || e.who;

  // Existing active non-expired keys prevent cross-turn and post-reload duplicates.
  const usedKeys = new Set();
  for (const f of state.facts || []) {
    if (f?.origin === 'sim' && f.effectKey && !f.retracted && !f.isFalse &&
        (!Number.isSafeInteger(f.floor) || f.floor <= floor) &&
        !isExpiredDaily(f, state, env.world)) {
      usedKeys.add(f.effectKey);
    }
  }
  const seenInReply = new Set();

  for (const e of obj.events || []) {
    const who = actorOf(e);
    const fb = fallback(who);
    const body = String(e.what || '').startsWith(who) ? String(e.what).slice(who.length) : String(e.what || '');
    const list = extractDailyClaims(body);

    // Cross-mechanism guard: NEVER skip daily validation just because effects.mjs accepted the event.
    // A valid pay/hire receipt must not smuggle an ungrounded or compound daily claim.
    if (acceptedEffects.has(e)) {
      if (list.length > 0 || citesExpiredDaily(e, fb, state, env.world)) {
        acceptedEffects.delete(e);
        affected.add(who);
        continue;
      }
      kept.push(e);
      continue;
    }

    // Block continuing to rely on an expired temporary daily change (with or without explicit basisFactId).
    if (citesExpiredDaily(e, fb, state, env.world)) {
      affected.add(who);
      continue;
    }

    const matches = (state.actors || []).filter(a => a?.name === who);
    const actor = matches.length === 1 ? matches[0] : null;
    const place = actor ? uniqueShopPlace(state, actor, env, e) : null;

    if (!list.length) {
      if (reliesOnExpiredHoursWithoutActive(body, actor, place, state, env.world)) {
        affected.add(who);
        continue;
      }
      kept.push(e);
      continue;
    }

    const reject = (ownPlaceName = '', allowPrefix = true) => {
      affected.add(who);
      if (!allowPrefix || list.length > 1 || effectClaims(body)) return;
      const prefix = safeAttemptPrefix(e.what, who);
      const safeWhere = !e.where || (ownPlaceName && e.where === ownPlaceName);
      if (prefix && !e.dependsOn?.length && safeWhere && !e.basisFactId && !e.basisGroups && !e.basisFactIds && !fb) {
        kept.push({ who, what: prefix, isSecret: e.isSecret === true, witnesses: [who], dependsOn: [] });
      }
    };

    // Compound event containing multiple daily claims (e.g. hours + skill in one record):
    // cannot safely maintain independent dedup and causal withdrawal on one fact.
    if (list.length > 1) {
      reject(place?.name || '', false);
      continue;
    }

    if (ctx.publicOnly || list.some(c => c.overreach)) {
      reject(place?.name || '');
      continue;
    }

    if (!actor || !place) {
      reject('');
      continue;
    }

    // Disallow claiming another shop (even unregistered names NOT in state.places).
    if (list[0].kind === 'hours' && differentNamedShopMentioned(e.what, place.name, state)) {
      reject('');
      continue;
    }
    if (list[0].kind === 'hours' && list[0].unbounded) {
      reject('');
      continue;
    }
    if (violatesDailyRule(list[0], actor, place, env, state)) {
      reject('');
      continue;
    }

    const required = [e.basisFactId, fb].filter(x => x != null && x !== '');
    const resolvedGroups = validateGroups(e, required, id => !!usableBasisFact(state, knowledge, actor, id, env, floor));
    if (!resolvedGroups || !resolvedGroups.length) {
      reject('');
      continue;
    }

    const primary = list[0];
    const allGroupsValid = resolvedGroups.every(g => {
      const facts = g.map(id => usableBasisFact(state, knowledge, actor, id, env, floor)).filter(Boolean);
      if (facts.length !== g.length) return false;
      return primary.kind === 'hours'
        ? verifyHoursGroup(facts, actor, place, primary, state, floor)
        : verifySkillGroup(facts, actor, place, primary, state, env, floor, duration);
    });
    if (!allGroupsValid) {
      reject('');
      continue;
    }

    // Deterministic dedup key & clock-locatable expiration metadata.
    let key;
    let daily;
    const curWorld = state.living?.worlds?.find(x => x?.name === env.world);
    if (primary.kind === 'hours') {
      if (curWorld?.clockIssue) {
        reject('');
        continue;
      }
      daily = {
        kind: 'hours',
        actorId: actor.id,
        placeId: place.id,
        direction: primary.direction,
        ...(primary.occasion ? { occasion: primary.occasion } : {}),
      };
      if (primary.days != null) {
        if (!dayOk(state.clock?.day)) {
          reject('');
          continue;
        }
        daily.expiresOnDay = state.clock.day + primary.days;
        if (Number.isFinite(curWorld?.hours)) daily.expiresAtHours = curWorld.hours + primary.days * 24;
      } else if (primary.hours != null) {
        if (!Number.isFinite(curWorld?.hours)) {
          reject('');
          continue;
        }
        daily.expiresAtHours = curWorld.hours + primary.hours;
      }
      if (daily.expiresOnDay == null && daily.expiresAtHours == null) {
        reject('');
        continue;
      }
      key = JSON.stringify(['daily:hours', env.world, place.id, actor.id, primary.direction, primary.occasion, primary.windowKey]);
    } else {
      key = JSON.stringify(['daily:skill', env.world, actor.id, primary.operationKey]);
      daily = {
        kind: 'skill',
        actorId: actor.id,
        placeId: place.id,
        operation: primary.operation,
      };
    }

    if (usedKeys.has(key) || seenInReply.has(key)) {
      reject('');
      continue;
    }
    seenInReply.add(key);

    if (primary.kind === 'skill') {
      if (e.isSecret) e.witnesses = [who];
      delete e.visibleClue;
    }
    keys.set(e, { key, kind: primary.kind, world: env.world, daily });
    acceptedDaily.push(e);
    kept.push(e);
  }

  obj.events = kept;
  // Preserve independent sibling events for the same actor when another item is rejected.
  for (const e of acceptedDaily) {
    const who = actorOf(e);
    if (affected.has(who) && !('dependsOn' in e) && !e.witnesses?.some?.(n => n !== who)) {
      e.dependsOn = [];
    }
  }
  return { keys, affected };
}

/**
 * Builds a concise planning note exposing ONLY active, non-expired daily changes
 * personally known to EVERY actor in `audience`. Background rules never enter here.
 */
export function dailyNote(state, env, floor, knowledge, audience) {
  if (!audience?.length || !dayOk(floor)) return '';
  const active = activeFacts(state, env.world, floor, env.locked);
  const items = [];
  let total = 0;
  for (const f of active.values()) {
    if (f?.origin !== 'sim' || !f.dailyChange || f.retracted || f.isFalse) continue;
    if (isExpiredDaily(f, state, env.world)) continue;
    const shared = knowledge.shared(audience, f.id);
    if (!shared?.original || !dayOk(shared.grant?.knownAtFloor) || shared.grant.knownAtFloor > floor) continue;
    const label = f.dailyChange.kind === 'hours' ? '限时营业调整' : '已掌握操作';
    const row = `[${f.id}]（${label}）${String(f.content || '').trim()}`;
    if (total + row.length > 260) break;
    items.push(row);
    total += row.length;
    if (items.length >= 4) break;
  }
  if (!items.length) return '';
  return '本人已知的当前有效日常变化（过期不再适用，请引用编号继续）：' + items.join('；');
}

function containsDailyClaim(value) {
  if (typeof value === 'string') return dailyClaims(value);
  return !!value && typeof value === 'object' && Object.values(value).some(containsDailyClaim);
}

/**
 * Screens non-event fields (summary, profileShifts, decisions, signals, ripples,
 * visibleClue, keywords) so ungrounded hours/skill changes cannot bypass validation.
 */
export function screenDailyExtras(obj, action) {
  let limited = false;
  for (const key of Object.keys(obj || {})) {
    if (action && key === 'events') continue;
    const value = obj[key];
    if (Array.isArray(value)) {
      const next = value.filter(row => !containsDailyClaim(row));
      if (next.length !== value.length) {
        obj[key] = next;
        limited = true;
      }
    } else if (containsDailyClaim(value)) {
      if (key === 'summary' || key === 'worldDigest') obj[key] = '';
      else delete obj[key];
      limited = true;
    }
  }
  if (action) {
    for (const e of obj.events || []) {
      if (containsDailyClaim(e?.visibleClue)) {
        delete e.visibleClue;
        limited = true;
      }
      if (Array.isArray(e?.keywords)) {
        const nextKw = e.keywords.filter(k => !containsDailyClaim(k));
        if (nextKw.length !== e.keywords.length) {
          if (nextKw.length) e.keywords = nextKw;
          else delete e.keywords;
          limited = true;
        }
      } else if (containsDailyClaim(e?.keywords)) {
        delete e.keywords;
        limited = true;
      }
    }
  }
  return limited;
}
