// Pure evidence-binding helpers for bounded daily changes (CAT-08203-R2).
// Leaf domain module: imports only effect-claims utilities to keep dependencies acyclic.
import { compact, plain } from './effect-claims.mjs';

// Safe syntactic left boundaries for actor names.
// Intentionally excludes Han characters commonly used as surnames or name prefixes
// (e.g. 林/许/于/陈/李/王/张/白/陆/顾/沈/周/小/大/老/阿).
const ACTOR_LEFT_CHAR_RE = /^[、，,。；;：:！？!?\s"'「」『』（）()\[\]—–\-的在由向对把将让被给供和与跟同及或是为教带帮替找见看听]$/u;
const ACTOR_LEFT_PREFIX_RE = /(?:允许|准许|指导|指点|示范|帮助|协助|通知|告知|转告|告诉|陪伴|陪同|关于|对于|至于|属于|交由|交给|交与|提供给|安排给|准备给|手把手教|亲自教|当面教|带着|领着|看着|听着|只让|仅让|不让|严禁|禁止|不得|不能|邀请|安排|督促|提醒|询问|托付|委托|跟随|跟着|随着|配合|接替|替代|代替|雇佣|雇用|指派|吩咐|交代|叮嘱|教导|劝说|劝告|店主|掌柜|老板|老板娘|东家|铺主|学徒|伙计|帮工|师傅|师父|师兄|师姐|师弟|师妹|徒弟|紧接着|紧接|接着|随后|然后|之后|继而|后来|同时|顺便|顺带)$/u;

// Safe syntactic right boundaries for actor names.
// Avoids Han characters that commonly serve as the trailing character of given names.
const ACTOR_RIGHT_CHAR_RE = /^[、，,。；;：:！？!?\s"'「」『』（）()\[\]—–\-的地得着过是非不没未已正在把将被让给和与跟同及或也都只仅仍还却但而并且曾能会可要去来到进出回于向对为由从替帮教看听问试练学做用按照依因虽若如]$/u;
const ACTOR_RIGHT_PREFIX_RE = /^(?:负责|掌管|管理|经营|主持|多次|屡次|反复|亲手|动手|自己|独自|独立|成功|正式|已经|正在|尚未|没有|未能|没能|并未|不曾|不会|不能|不得|不是|并非|不再|无权|卸任|辞去|转让|交出|指导|指点|示范|协助|帮助|通知|告知|决定|打算|计划|准备|想要|希望|尝试|练习|实操|演练|操作|缝补|缝制|修补|修理|擦洗|擦拭|打磨|抛光|编织|熬煮|冲泡|划出|划开|划好|切开|切好|学会|掌握|练会|摸透|打扫|清点|整理|核对|检查|打听|询问|明天|明日|今天|今日|昨天|昨日|本周|这周|本月|这月|一直|一起|一边|一定|一番|一次|数次|偶尔|经常|常常|再次|重新|随后|后来|终于|始终|仍然|暂时|先亲|先动|先练|先试|先学|先修|先擦|先洗|先缝|先织|先划|先切|先做|先在|先用|先给|先把|先将|先后|接着|紧接|当面|手把手|当学徒|当伙计|当帮工|当店员|来店|来铺|去店|去铺|在店|在铺|在馆|在坊|在茶|在场|到店|到铺|使用|触碰|动刀|学艺|学徒|伙计|帮工|店主|掌柜|老板|师傅|了)/u;

// Disjoint semantic action families so distinct operations on the SAME object
// (e.g. 擦洗瓷器 vs 修补瓷器) never satisfy each other.
const ACTION_FAMILIES = [
  ['clean', /擦洗|清洗|洗净|洗涤|擦拭|刷洗|冲洗|拭净|擦净|擦|洗|刷(?!漆|墙|油)/u],
  ['repair', /修补|修理|修好|修复|修整|修缮|补好|补洞|粘合|粘补|黏合|补(?!蜡|充|给|贴|足|全|位|课|觉|办)|修/u],
  ['sew', /缝制|缝补|缝合|缝好|穿针|纳鞋|锁边|缝/u],
  ['cut', /切割|裁剪|切开|切好|划出|划开|划好|划口|切口|切|划|裁|剪/u],
  ['weave', /编织|编结|编好|织造|织布|织好|编(?!写|号|排|制|辑|译|码)|织/u],
  ['polish', /打磨|抛光|研磨|磨光|磨平|磨/u],
  ['cook', /熬煮|炖煮|烹煮|煮熟|煮好|冲泡|泡制|烘焙|烘烤|煎炒|炒菜|煮|泡|烤|煎|炒|熬|炖/u],
  ['carve', /雕刻|雕琢|刻制|削木|削制|锯开|锯断|雕|刻|削|锯/u],
  ['pack', /捆扎|绑扎|打包|包扎|打结|缠绕|折叠|叠放|叠好|捆|绑|扎|叠|折/u],
  ['measure', /校对|校准|称量|测量|丈量|量取|核对|秤|称(?!呼|赞|为|作|号)|量(?!产|力|刑)/u],
  ['coat', /上蜡|补蜡|涂抹|涂刷|上油|刷漆|粉刷|刷墙|刷油|涂|抹/u],
  ['assemble', /拆装|拆卸|组装|安装|装配|拼装|钉牢|装订|钉|拆|装/u],
];

const FAMILY_MAP = new Map(ACTION_FAMILIES);

const OP_STOP_PREFIX_RE = /^(?:给|把|用|为|对)/u;
const OP_STOP_SUFFIX_RE = /(?:的)?(?:基本|简单|日常|常规)?(?:技巧|手法|方法|做法|操作|步骤|要领|窍门|本事|手艺)$/u;
const OP_FILLER_RE = /(?:一道|一个|一种|一项|一点|简单地?|基本地?|日常|基础|常规|的|了)/gu;

// Action verb matcher used for both object extraction and residual-verb binding.
const OP_VERB_TOKEN_RE = /(?:缝制|缝补|缝合|缝好|修补|修理|修好|修复|修整|修缮|擦洗|清洗|洗净|洗涤|擦拭|刷洗|冲洗|拭净|擦净|打磨|抛光|研磨|磨光|磨平|切割|裁剪|切开|切好|划出|划开|划好|编织|编结|编好|织造|织布|织好|熬煮|炖煮|烹煮|煮熟|煮好|冲泡|泡制|烘焙|烘烤|烘干|煎炒|炒菜|雕刻|雕琢|刻制|削木|削制|锯开|锯断|捆扎|绑扎|打包|包扎|打结|缠绕|折叠|叠放|叠好|校对|校准|称量|测量|丈量|量取|核对|上蜡|补蜡|涂抹|涂刷|上油|刷漆|粉刷|刷墙|刷油|拆装|拆卸|组装|安装|装配|拼装|钉牢|装订|粘合|粘补|黏合|补好|补洞|锁边|穿针|拓印|裱糊|调配|上釉|淬火|锻打|捻线|炒青|揉捻|筛分|捣碎|过滤|浸泡|蒸煮|腌制|晾晒|熨烫|挑拣|分拣|装箱|记账|誊抄|抄写|装裱|描红|临摹|漂洗|浆洗|划|切|缝|补(?!蜡|充|给|贴|足|全|位|课|觉|办)|修|磨|擦|洗|织|编(?!写|号|排|制|辑|译|码)|煮|泡|校|绑|扎|叠|折|烤|炒|熬|炖|煎|削|锯|钉|涂|抹|做|打|拆|装|理|量|称(?!呼|赞|为|作|号)|贴|剪|裁|穿|绕|刷(?!蜡)|雕|刻|捆|抄|筛|捣|滤|揉|捻|焊|铸|锤|锻|浇|裱|拓|腌|拌|捏|压|卷|剥|刨|凿|砌|糊|染|漂|浆)/gu;

const GENERIC_OP_TOKENS = new Set([
  '一道', '一个', '一种', '一项', '简单', '基本', '日常', '常规', '基础',
  '操作', '手法', '技巧', '方式', '做法', '可以', '能够', '独立', '完成',
  '正式', '熟练', '已经', '给', '的', '了', '进行', '掌握', '学会', '本事', '手艺',
]);

// Compound / coordination connectors inside a single clause.
const CONTRAST_SPLIT_RE = /(?:但是|但|却|不过|只是|然而)/u;
const COORD_SPLIT_RE = /(?:并且|而且|以及|同时|顺带|顺便|还有|并|且|还|又|和|与|及|、)/u;
const SAME_ACTION_QUALITY_RE = /^(?:能|可以|能够)?(?:独立完成|独立操作|熟练掌握|熟练完成|掌握|学会)?$|^(?:保持|维持)?(?:手法|动作|力道|速度|技艺|火候|效果|状态)?(?:稳定|熟练|利落|平整|整齐|像样|不错|顺畅|平稳|稳当|娴熟|自然|轻松|顺手|很快|越来越稳|很稳|合格)$/u;

// Permission target extraction inside tool-availability sentences.
const RESTRICT_PERM_RE = /(?:仅允许|只允许|仅限|只限|专供|仅供|允许|准许|供)\s*([\p{Script=Han}]{2,6})/gu;
const GENERIC_PERM_TARGET_RE = /^(?:学徒|伙计|帮工|店员|众人|大家|他人|店内|店里|自家|日常|练习|实操|使用)/u;
const GENERIC_COACH_TARGET_RE = /^(?:如何|怎样|怎么|亲手|动手|自己|练习|实操|试做|演练|操作|完成|划|切|缝|修|补|擦|洗|织|编|煮|泡|打|她|他|对方|大家|众人|学徒|徒弟|了|的)/u;

const RULE_PROHIBIT_TARGET_RE = /(?:禁止|严禁|不准|不允许|不得|不能)\s*([\p{Script=Han}]{2,6})/gu;
const GENERIC_RULE_TARGET_RE = /^(?:学徒|伙计|帮工|店员|任何人|所有人|他人|私自|擅自|自行|随意|动刀|操作|练习|学习|学艺|触碰|使用|更改|调整|修改|提前|提早|推迟|延后|开门|关门|打烊|收摊|营业|本店|本铺|全城|全镇|各家|店里|店内)/u;

// Event-unit segmentation helpers for multi-event single sentences (CAT-08203-R3).
const HARD_SEQ_LEAD_RE = /^(?:紧接着|紧接|接着|随后|然后|之后|继而|后来|顺便|顺带|同时)/u;
const SOFT_SEQ_LEAD_RE = /^(?:又|再|并且|而且|并(?!未|不|非|无|且)|且)/u;
const SEQ_BREAK_BETWEEN_RE = /(?:[，,；;]|紧接着|紧接|接着|随后|然后|之后|继而|后来|顺便|顺带|同时|并且|而且)/u;
const GLOBAL_ALL_FAIL_RE = /(?:都|均|皆|全|全都|两者|两项).{0,4}(?:(?:未|没|没有|并未|未能|没能|不)(?:成功|完成|做成|学会|掌握)|失败|搞砸)/u;
const STATUS_NOISE_RE = /(?:多次|反复|连续|数次|实际|亲自|亲手|动手|自己|独自|独立|尝试|试做|演练|实操|练习|操作|继续|再次|重新|仍然|已经|正在|尚未|还没|暂时|终于|始终|都|均|皆|全都|两者|两项|一起|一同|一并|紧接着|紧接|接着|随后|然后|之后|继而|后来|顺便|顺带|同时|并且|而且|但是|但|却|不过|只是|然而|并未|未能|没能|没有|尚未|未|没|不|很|颇为|颇|十分|非常|顺利|成功|完成|稳定|合格|整齐|平整|熟练|像样|成效|无误|不错|失败|搞砸|在店里|在店内|在铺子里|当学徒|当伙计|当帮工|当店员|店里|店内|学徒|伙计|帮工|店员|手把手|当面|指导|指点|示范|教|整齐切口|简单切口|切口|方法|技巧|步骤|已|先|后|也|还|又|再|并|且|的|了|着|过|地|得|把|给|将|为|对|向|由|与|和|跟|同|及|或|是|能|可以|能够)/gu;

/**
 * Checks whether a prohibition rule line targets a different specific actor
 * (registered or unregistered, e.g. "松风茶馆禁止林青禾操作工具") rather than
 * `actor` or a general role/shop-wide rule.
 */
export function ruleTargetsOtherActor(line, actor, state) {
  const s = String(line || '');
  const name = typeof actor === 'string' ? actor : actor?.name;
  if (otherActorMatch(s, actor, state) && !exactActorMatch(s, actor)) return true;

  let targetedOther = false;
  let targetedSelf = false;
  for (const m of s.matchAll(RULE_PROHIBIT_TARGET_RE)) {
    const target = m[1];
    if (GENERIC_RULE_TARGET_RE.test(target)) continue;
    const startIdx = m.index + m[0].length - target.length;
    if (name && target.startsWith(name) && exactActorIndices(s, name).includes(startIdx)) {
      targetedSelf = true;
    } else {
      targetedOther = true;
    }
  }
  return targetedOther && !targetedSelf;
}

/**
 * Finds all exact occurrence start indices of `actorName` in `text`, enforcing
 * strict left/right character boundaries so a shorter name ("青禾") never matches
 * inside a longer unregistered or registered name ("林青禾", "青禾林").
 */
export function exactActorIndices(text, actorName) {
  const hits = [];
  if (typeof text !== 'string' || typeof actorName !== 'string' || !actorName) return hits;
  let from = 0;
  while (from <= text.length - actorName.length) {
    const idx = text.indexOf(actorName, from);
    if (idx < 0) break;
    const prev = idx === 0 ? '' : text[idx - 1];
    const leftSlice = text.slice(Math.max(0, idx - 6), idx);
    const leftOk = idx === 0 || ACTOR_LEFT_CHAR_RE.test(prev) || ACTOR_LEFT_PREFIX_RE.test(leftSlice);

    const end = idx + actorName.length;
    const next = end === text.length ? '' : text[end];
    const rightSlice = text.slice(end, end + 6);
    const rightOk = end === text.length || ACTOR_RIGHT_CHAR_RE.test(next) || ACTOR_RIGHT_PREFIX_RE.test(rightSlice);

    if (leftOk && rightOk) hits.push(idx);
    from = idx + 1;
  }
  return hits;
}

export function exactActorMatch(text, actor) {
  const name = typeof actor === 'string' ? actor : actor?.name;
  return exactActorIndices(text, name).length > 0;
}

export function otherActorMatch(text, actor, state) {
  const selfName = typeof actor === 'string' ? actor : actor?.name;
  const selfId = typeof actor === 'object' ? actor?.id : null;
  for (const a of state?.actors || []) {
    if (!a?.name) continue;
    if (selfId != null && a.id === selfId) continue;
    if (a.name === selfName) continue;
    if (exactActorMatch(text, a.name)) return true;
  }
  return false;
}

/**
 * Checks whether a restrictive tool-availability sentence excludes `actor`
 * (including when the permitted name is unregistered, e.g. "仅允许林青禾使用工具").
 */
export function toolPermissionAllowsActor(sent, actor, state) {
  const name = typeof actor === 'string' ? actor : actor?.name;
  let sawRestrictive = false;
  let matchedSelf = false;
  let matchedOther = false;
  let hardExclusive = false;

  for (const m of String(sent || '').matchAll(RESTRICT_PERM_RE)) {
    sawRestrictive = true;
    const verb = m[0];
    if (/仅允许|只允许|仅限|只限|专供|仅供/u.test(verb)) hardExclusive = true;
    const target = m[1];
    if (GENERIC_PERM_TARGET_RE.test(target)) {
      if (!hardExclusive) matchedSelf = true;
      continue;
    }
    if (name && target.startsWith(name) && exactActorIndices(sent, name).some(i => i === m.index + m[0].length - target.length)) {
      matchedSelf = true;
    } else {
      matchedOther = true;
    }
  }
  if (!sawRestrictive) return true;
  if (matchedSelf && !otherActorMatch(sent, actor, state)) return true;
  if (matchedSelf && !hardExclusive) return true;
  if (hardExclusive && !matchedSelf) return false;
  if (matchedOther && !matchedSelf) return false;
  return true;
}

/**
 * Ensures coaching credits ONLY the learner (never the teacher, and never a
 * shorter name inside a longer learner/teacher name).
 */
export function isCoachingForActor(sent, actor, state, coachRe) {
  const name = typeof actor === 'string' ? actor : actor?.name;
  if (!name || typeof sent !== 'string') return false;
  const selfHits = exactActorIndices(sent, name);
  if (!selfHits.length) return false;

  // Pattern A: "徒弟在师傅(的)?(指导|指点)下亲手练习..."
  const underCoach = /在([\p{Script=Han}]{2,6}?)(?:的)?(?:指导|指点)下/u.exec(sent);
  if (underCoach) {
    const beforeIdx = underCoach.index;
    const afterEnd = underCoach.index + underCoach[0].length;
    const selfBefore = selfHits.some(i => i + name.length <= beforeIdx);
    const selfRightAfter = selfHits.some(i => i >= afterEnd && i <= afterEnd + 4);
    const teacherIsSelf = underCoach[1].includes(name) &&
      exactActorIndices(underCoach[1], name).length > 0;
    if (!teacherIsSelf && (selfBefore || selfRightAfter)) return true;
    return false;
  }

  // Pattern B: "师傅(手把手|当面|亲自)?(教|指导|指点|示范)徒弟亲手练习..."
  const flags = coachRe.flags.includes('g') ? coachRe.flags : coachRe.flags + 'g';
  const re = new RegExp(coachRe.source, flags);
  for (const m of sent.matchAll(re)) {
    const coachStart = m.index;
    const coachEnd = coachStart + m[0].length;

    // Explicit recipient directly before "示范"/"指导" (e.g. "林记给阿禾示范了划切口，阿禾...")
    const before = sent.slice(0, coachStart);
    const giveRecipient = /(?:给|为|向)([\p{Script=Han}]{2,6})$/u.exec(before);
    if (giveRecipient && exactActorIndices(giveRecipient[1], name).length > 0 && selfHits.some(i => i >= coachEnd)) {
      return true;
    }

    const after = sent.slice(coachEnd).trimStart();
    if (!after) continue;

    // If coaching verb immediately names a specific person target, require it to be `actor`.
    const directLead = sent.slice(coachEnd);
    const leadMatch = /^([\p{Script=Han}]{1,6})/u.exec(directLead);
    if (leadMatch) {
      const lead = leadMatch[1];
      if (!GENERIC_COACH_TARGET_RE.test(lead)) {
        // Check if `actor` starts right at `coachEnd` with valid boundaries.
        if (selfHits.includes(coachEnd)) return true;
        // Otherwise a different named learner (registered or unregistered) immediately follows the verb.
        if (lead.length >= 2 && !/^[了着过在把将并又也已正]/u.test(lead)) continue;
      }
    }

    // Generic verb continuation (e.g. "示范了划切口，阿禾亲手练习并成功划好"):
    // accept only if `actor` appears strictly after `coachEnd`.
    if (selfHits.some(i => i >= coachEnd)) {
      return true;
    }
  }
  return false;
}

export function canonicalSkillKey(op) {
  let k = compact(op)
    .replace(OP_STOP_PREFIX_RE, '')
    .replace(OP_STOP_SUFFIX_RE, '')
    .replace(OP_FILLER_RE, '');
  k = k
    .replace(/划出|划开|划好/gu, '划')
    .replace(/缝制|缝合|缝好/gu, '缝')
    .replace(/修好/gu, '修')
    .replace(/切开|切好/gu, '切');
  return k;
}

/**
 * Parses a claimed daily skill operation into bound components:
 * `{ operation, operationKey, objects, families, residualVerbs }`.
 */
export function parseSkillAction(op) {
  const operation = String(op || '').trim();
  const cleaned = compact(operation)
    .replace(OP_STOP_PREFIX_RE, '')
    .replace(OP_STOP_SUFFIX_RE, '')
    .replace(OP_FILLER_RE, '');

  const objects = [...new Set(
    cleaned
      .split(OP_VERB_TOKEN_RE)
      .map(p => p.trim())
      .filter(p => p.length >= 2 && !GENERIC_OP_TOKENS.has(p)),
  )];

  const families = new Set();
  const residualVerbs = new Set();
  OP_VERB_TOKEN_RE.lastIndex = 0;
  for (const m of cleaned.matchAll(OP_VERB_TOKEN_RE)) {
    const tok = m[0];
    let hitFamily = false;
    for (const [fam, re] of ACTION_FAMILIES) {
      if (re.test(tok)) {
        families.add(fam);
        hitFamily = true;
      }
    }
    if (!hitFamily && tok.length >= 2) {
      residualVerbs.add(tok);
    }
  }

  return {
    operation,
    operationKey: canonicalSkillKey(operation),
    objects,
    families: [...families],
    residualVerbs: [...residualVerbs],
  };
}

function findActionSpans(text) {
  const spans = [];
  const s = String(text || '');
  OP_VERB_TOKEN_RE.lastIndex = 0;
  for (const m of s.matchAll(OP_VERB_TOKEN_RE)) {
    const token = m[0];
    const families = [];
    for (const [fam, re] of ACTION_FAMILIES) {
      if (re.test(token)) families.push(fam);
    }
    spans.push({ start: m.index, end: m.index + token.length, token, families });
  }
  return spans;
}

function findSubstringSpans(text, sub) {
  const out = [];
  if (!text || !sub) return out;
  let from = 0;
  while (from <= text.length - sub.length) {
    const idx = text.indexOf(sub, from);
    if (idx < 0) break;
    out.push({ start: idx, end: idx + sub.length });
    from = idx + 1;
  }
  return out;
}

function pairLocallyBound(sent, aSpan, oSpan, foreignSpans) {
  const vo = aSpan.end <= oSpan.start;
  const ov = oSpan.end <= aSpan.start;
  if (!vo && !ov) return false;
  const lo = vo ? aSpan.end : oSpan.end;
  const hi = vo ? oSpan.start : aSpan.start;
  const between = sent.slice(lo, hi);
  if (SEQ_BREAK_BETWEEN_RE.test(between)) return false;
  if (ov && /(?:^|[^以之])后$|后$/u.test(between)) return false;
  if (ov && /^后/u.test(between)) return false;
  for (const fs of foreignSpans) {
    if (fs.start < hi && fs.end > lo) return false;
  }
  return true;
}

/**
 * Verifies that ONE single supporting sentence/unit locally binds ALL objects AND ALL
 * action families/residual verbs of `parsed` without foreign action verbs or sequential
 * event breaks separating an action from its object.
 */
export function sentenceMatchesSkillAction(sentNoShop, parsed) {
  if (!sentNoShop || !parsed) return false;
  if (!parsed.objects?.length) return false;
  const fams = parsed.families || [];
  const res = parsed.residualVerbs || [];
  if (fams.length === 0 && res.length === 0) return false;

  const famSet = new Set(fams);
  const resSet = new Set(res);
  const allSpans = findActionSpans(sentNoShop);
  const foreignSpans = allSpans.filter(sp => {
    if (sp.families.some(f => famSet.has(f))) return false;
    if (resSet.has(sp.token)) return false;
    if (sp.families.length === 0 && sp.token.length < 2) return false;
    return true;
  });

  const objSpanMap = new Map();
  for (const obj of parsed.objects) {
    const spans = findSubstringSpans(sentNoShop, obj);
    if (!spans.length) return false;
    objSpanMap.set(obj, spans);
  }

  for (const fam of fams) {
    const famSpans = allSpans.filter(sp => sp.families.includes(fam));
    if (!famSpans.length) return false;
    for (const obj of parsed.objects) {
      const oSpans = objSpanMap.get(obj);
      const ok = famSpans.some(a => oSpans.some(o => pairLocallyBound(sentNoShop, a, o, foreignSpans)));
      if (!ok) return false;
    }
  }

  for (const rv of res) {
    const rvSpans = allSpans.filter(sp => sp.token === rv);
    if (!rvSpans.length) return false;
    for (const obj of parsed.objects) {
      const oSpans = objSpanMap.get(obj);
      const ok = rvSpans.some(a => oSpans.some(o => pairLocallyBound(sentNoShop, a, o, foreignSpans)));
      if (!ok) return false;
    }
  }
  return true;
}

function profileSubClause(text, placeName, state, maskExactShop) {
  const noShop = maskExactShop ? maskExactShop(text, placeName) : String(text || '').replaceAll(placeName || '', '');
  let cleaned = noShop;
  for (const a of state?.actors || []) {
    if (a?.name) {
      for (const idx of exactActorIndices(cleaned, a.name).reverse()) {
        cleaned = cleaned.slice(0, idx) + ' ' + cleaned.slice(idx + a.name.length);
      }
    }
  }
  const actionSpans = findActionSpans(cleaned).filter(sp => sp.families.length > 0 || sp.token.length >= 2);
  const families = [...new Set(actionSpans.flatMap(sp => sp.families))];
  const residualVerbs = [...new Set(actionSpans.filter(sp => sp.families.length === 0).map(sp => sp.token))];

  const objectsRaw = cleaned
    .replace(OP_VERB_TOKEN_RE, ' ')
    .replace(STATUS_NOISE_RE, ' ')
    .split(/[\s，,、。；;：:！？!?"'「」『』（）()\[\]]+/u)
    .map(x => x.trim())
    .filter(x => x.length >= 2 && !GENERIC_OP_TOKENS.has(x));
  const objects = [...new Set(objectsRaw)];

  return {
    text: String(text || '').trim(),
    noShop,
    families,
    residualVerbs,
    objects,
    hasAction: families.length > 0 || residualVerbs.length > 0,
  };
}

function rawSplitSubClauses(sent) {
  const commaParts = String(sent || '').split(/[，,]+/u).map(x => x.trim()).filter(Boolean);
  const out = [];
  for (const part of commaParts) {
    // Split on enumeration comma "、" only when both sides carry an action verb.
    const enumParts = part.split(/、+/u).map(x => x.trim()).filter(Boolean);
    const expandedEnum = [];
    if (enumParts.length > 1) {
      let cur = enumParts[0];
      for (let i = 1; i < enumParts.length; i++) {
        const next = enumParts[i];
        const leftHasAct = findActionSpans(cur).some(sp => sp.families.length > 0 || sp.token.length >= 2);
        const rightHasAct = findActionSpans(next).some(sp => sp.families.length > 0 || sp.token.length >= 2);
        if (leftHasAct && rightHasAct) {
          expandedEnum.push(cur);
          cur = next;
        } else {
          cur = `${cur}、${next}`;
        }
      }
      expandedEnum.push(cur);
    } else {
      expandedEnum.push(part);
    }

    for (const seg of expandedEnum) {
      // Split before explicit sequential transition linkers.
      const seqChunks = seg
        .split(/(?<!^)(?=(?:紧接着|紧接|接着|随后|然后|之后|继而|后来|顺便|顺带|同时))/u)
        .map(x => x.trim())
        .filter(Boolean);

      for (const sc of seqChunks) {
        // Split before soft linkers (又/再/并且/而且/并/且) when both sides look like predicates.
        const softChunks = [];
        let cursor = 0;
        const softRe = /(?:并且|而且|又|再|并(?!未|不|非|无|且)|且)/gu;
        for (const m of sc.matchAll(softRe)) {
          if (m.index <= cursor) continue;
          const left = sc.slice(cursor, m.index).trim();
          const right = sc.slice(m.index).trim();
          const leftAct = findActionSpans(left).some(sp => sp.families.length > 0 || sp.token.length >= 2);
          const rightAct = findActionSpans(right).some(sp => sp.families.length > 0 || sp.token.length >= 2) ||
            /(?:成功|完成|顺利|洗净|修好|缝好|划好|切好|未成功|失败)/u.test(right);
          if (leftAct && rightAct) {
            softChunks.push(left);
            cursor = m.index;
          }
        }
        softChunks.push(sc.slice(cursor).trim());

        for (const piece of softChunks.filter(Boolean)) {
          // Split right after "后" when preceded by an action and immediately followed by another action.
          let pCursor = 0;
          const afterRe = /后(?=(?:[\p{Script=Han}]{0,2})?(?:修补|修理|修好|擦洗|清洗|擦拭|缝补|缝制|编织|打磨|抛光|熬煮|冲泡|切割|裁剪|上蜡|涂抹|捆扎|打包|拆装|组装|上釉|裱糊|拓印|调配|亲手|动手|练习|尝试))/gu;
          for (const m of piece.matchAll(afterRe)) {
            const left = piece.slice(pCursor, m.index).trim();
            const right = piece.slice(m.index + 1).trim();
            if (!left || !right) continue;
            const leftAct = findActionSpans(left).some(sp => sp.families.length > 0 || sp.token.length >= 2);
            const rightAct = findActionSpans(right).some(sp => sp.families.length > 0 || sp.token.length >= 2);
            if (leftAct && rightAct) {
              out.push(left);
              pCursor = m.index + 1;
            }
          }
          const tail = piece.slice(pCursor).trim();
          if (tail) out.push(tail);
        }
      }
    }
  }
  return out;
}

function hasForeignLeadingSubject(text, actor, placeName, knownObjects) {
  const name = typeof actor === 'string' ? actor : actor?.name;
  const s = String(text || '')
    .replace(HARD_SEQ_LEAD_RE, '')
    .replace(SOFT_SEQ_LEAD_RE, '')
    .replace(/^[先再又还也]+/u, '')
    .trim();
  const lead = /^([\p{Script=Han}]{2,6}?)(?:先亲|先动|先练|先试|先学|先修|先擦|先洗|先缝|先织|先划|先切|先做|多次|反复|连续|亲手|动手|自己|独自|练习|尝试|试做|实操|演练|操作|修补|修理|修好|擦洗|清洗|擦拭|缝补|缝制|编织|打磨|抛光|熬煮|冲泡|切割|裁剪|上釉|裱糊|拓印|调配)/u.exec(s);
  if (!lead) return false;
  const subj = lead[1].trim();
  if (!subj || subj === name || subj === placeName) return false;
  if (knownObjects?.some(o => subj.includes(o))) return false;
  if (/^(?:在店|在铺|在馆|学徒|伙计|帮工|大家|众人|自己|本人|对方|随后|接着|然后|之后|继而|已经|正在|尚未|还没|暂时|终于|始终|成功|顺利|完成|失败|未成|没成|继续|反复|多次|亲自|亲手|实际|尝试|试做|演练|实操|练习|重新|再次|仍然|未能|没能|并未|没有|不错|像样|整齐|平整|熟练|稳定)/u.test(subj)) return false;
  return true;
}

function registeredActorsIn(text, state) {
  const out = [];
  for (const a of state?.actors || []) {
    if (a?.name && exactActorMatch(text, a.name)) out.push(a);
  }
  return out;
}

function actionsAreSubset(child, parent) {
  const pf = new Set(parent.families);
  const pr = new Set(parent.residualVerbs);
  return child.families.every(f => pf.has(f)) && child.residualVerbs.every(r => pr.has(r));
}

function objectsAreSubset(child, parent) {
  if (!child.objects.length) return true;
  return child.objects.every(o => parent.objects.some(po => po === o || po.includes(o) || o.includes(po)));
}

/**
 * Splits a single sentence into independent event units so that actions, objects,
 * success/failure polarity, subjects, and coaching recipients stay strictly paired.
 */
export function splitSkillEvidenceUnits(sent, { placeName, actor, state, coachRe, maskExactShop }) {
  const subs = rawSplitSubClauses(sent);
  if (!subs.length) return { globalFailed: false, units: [] };

  let globalFailed = false;
  const rawUnits = [];
  let cur = null;

  for (const sub of subs) {
    if (GLOBAL_ALL_FAIL_RE.test(sub)) {
      globalFailed = true;
      continue;
    }
    const prof = profileSubClause(sub, placeName, state, maskExactShop);
    const hasCoach = coachRe ? coachRe.test(sub) : false;
    const isHardSeq = HARD_SEQ_LEAD_RE.test(sub);
    const isSoftSeq = SOFT_SEQ_LEAD_RE.test(sub);
    const actorsInSub = registeredActorsIn(sub, state);
    const hasForeignLead = hasForeignLeadingSubject(sub, actor, placeName, prof.objects);

    let startNew = false;
    if (!cur) {
      startNew = true;
    } else if (hasCoach) {
      startNew = true;
    } else if (isHardSeq && (prof.hasAction || prof.objects.length > 0 || actorsInSub.length > 0 || hasForeignLead)) {
      startNew = true;
    } else if (isSoftSeq && prof.hasAction && (!actionsAreSubset(prof, cur) || (prof.objects.length > 0 && !objectsAreSubset(prof, cur)))) {
      startNew = true;
    } else if (cur.hasAction && cur.objects.length > 0 && (
      (prof.hasAction && !actionsAreSubset(prof, cur)) ||
      (prof.objects.length > 0 && !objectsAreSubset(prof, cur))
    )) {
      startNew = true;
    } else if (actorsInSub.length > 0) {
      // A different actor than the current unit's actor/learner starts a new unit.
      const matchesCurActor = cur.actors.some(ca => actorsInSub.some(sa => sa.id === ca.id));
      const sameCoachLearner = cur.isCoaching && actorsInSub.every(sa => isCoachingForActor(cur.text, sa, state, coachRe));
      if (!matchesCurActor && !sameCoachLearner && (prof.hasAction || prof.objects.length > 0)) {
        startNew = true;
      }
    } else if (hasForeignLead && (prof.hasAction || prof.objects.length > 0)) {
      startNew = true;
    }

    if (startNew) {
      cur = {
        text: prof.text,
        noShop: prof.noShop,
        families: [...prof.families],
        residualVerbs: [...prof.residualVerbs],
        objects: [...prof.objects],
        hasAction: prof.hasAction,
        isCoaching: hasCoach,
        actors: actorsInSub,
        hasForeignLead,
      };
      rawUnits.push(cur);
    } else {
      cur.text = `${cur.text}，${prof.text}`;
      cur.noShop = `${cur.noShop}，${prof.noShop}`;
      cur.families = [...new Set([...cur.families, ...prof.families])];
      cur.residualVerbs = [...new Set([...cur.residualVerbs, ...prof.residualVerbs])];
      cur.objects = [...new Set([...cur.objects, ...prof.objects])];
      cur.hasAction = cur.families.length > 0 || cur.residualVerbs.length > 0;
      if (actorsInSub.length) {
        for (const a of actorsInSub) {
          if (!cur.actors.some(x => x.id === a.id)) cur.actors.push(a);
        }
      }
    }
  }

  let soloSubject = false;
  const units = rawUnits.map((u, idx) => {
    const selfExact = exactActorMatch(u.text, actor);
    const otherExact = otherActorMatch(u.text, actor, state);
    const foreignLead = u.hasForeignLead || hasForeignLeadingSubject(u.text, actor, placeName, u.objects);
    let matchesActor = false;

    if (u.isCoaching) {
      matchesActor = coachRe ? isCoachingForActor(u.text, actor, state, coachRe) : false;
      soloSubject = false;
    } else if (selfExact) {
      matchesActor = !otherExact && !foreignLead;
      soloSubject = idx === 0 ? matchesActor : (soloSubject && matchesActor);
    } else if (otherExact || foreignLead) {
      matchesActor = false;
      soloSubject = false;
    } else if (idx > 0 && soloSubject) {
      matchesActor = true;
    } else {
      matchesActor = false;
      soloSubject = false;
    }

    return {
      text: u.text,
      noShop: u.noShop,
      matchesActor,
      isCoaching: u.isCoaching,
    };
  });

  return { globalFailed, units };
}

function cleanOperationTail(raw) {
  return String(raw || '')
    .trim()
    .replace(/^[的了]\s*/u, '')
    .replace(/[。！？.!;；，,].*$/u, '')
    .replace(OP_STOP_SUFFIX_RE, '')
    .trim()
    .slice(0, 40);
}

function isSimpleSameActionTail(tail) {
  const t = compact(tail).replace(/^[的了]/u, '');
  if (!t) return true;
  return SAME_ACTION_QUALITY_RE.test(t);
}

function splitCoordinatedOperations(opText) {
  const s = String(opText || '').trim();
  if (!s) return [];
  const parts = s.split(COORD_SPLIT_RE).map(x => x.trim()).filter(Boolean);
  if (parts.length <= 1) return [s];

  const first = parseSkillAction(parts[0]);
  const firstHasAction = first.families.length > 0 || first.residualVerbs.length > 0;
  // Benign tool coordination like "用针和线缝补皮靴" has NO action verb on the left side.
  if (!firstHasAction || first.objects.length === 0) return [s];

  // Filter out pure quality descriptors of the SAME action ("并保持手法稳定", "并能独立完成").
  const nonTrivialRest = [];
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i];
    if (isSimpleSameActionTail(p)) continue;
    nonTrivialRest.push(p);
  }
  if (!nonTrivialRest.length) return [parts[0]];

  // Any non-trivial trailing clause after a complete action+object (another action verb,
  // a distinct operation, or an unverified extra claim like "并拿走铜壶" / "并顺带改规则")
  // must emit multiple entries so checkDailyChanges holds the compound event.
  return [parts[0], ...nonTrivialRest];
}

/**
 * Extracts ALL un-negated daily skill mastery claims from a single clause,
 * handling contrastive caveats ("学会了A但还没掌握B" -> [A]), multiple mastery verbs
 * ("学会了A并掌握了B" -> [A, B]), and coordinated operations ("学会了A和B" -> [A, B]).
 */
export function extractSkillClaimsFromClause(clause, {
  skillVerbRe,
  isLocallyNegatedOrIntent,
  overProfRe,
  overSuperRe,
  overBundleRe,
  overComplexRe,
}) {
  const segments = String(clause || '').split(CONTRAST_SPLIT_RE).map(s => s.trim()).filter(Boolean);
  const out = [];

  for (const seg of segments) {
    const re = new RegExp(skillVerbRe.source, 'gu');
    const hits = [];
    for (const m of seg.matchAll(re)) {
      if (!isLocallyNegatedOrIntent(seg, m.index)) {
        hits.push(m);
      }
    }

    const overProf = overProfRe.test(seg);
    const overSuper = overSuperRe.test(seg);
    const overBundle = overBundleRe.test(seg);
    const overComplex = overComplexRe.test(seg);

    if (!hits.length && !overProf) continue;

    if (!hits.length && overProf) {
      out.push({
        kind: 'skill',
        raw: seg,
        operation: '',
        operationKey: '',
        objects: [],
        families: [],
        residualVerbs: [],
        overreach: true,
      });
      continue;
    }

    // Multiple un-negated mastery verbs inside the same contrastive segment:
    // inspect every hit's slice up to the next mastery verb so no tail is silently dropped.
    for (let i = 0; i < hits.length; i++) {
      const m = hits[i];
      const start = m.index + m[0].length;
      const end = i + 1 < hits.length ? hits[i + 1].index : seg.length;
      let rawSlice = seg.slice(start, end).trim();
      // Trim trailing dangling coordination connector right before the next mastery verb.
      rawSlice = rawSlice.replace(/(?:并且|而且|以及|同时|顺带|顺便|还有|并|且|还|又|和|与|及|、)\s*(?:已经|已|也|能|可以|正式|熟练)?\s*$/u, '').trim();
      const opText = cleanOperationTail(rawSlice);

      // Ignore empty emphatic restatements at the end (e.g. "学会了修补瓷器并能独立完成").
      if (i > 0 && isSimpleSameActionTail(opText) && !overProf && !overSuper && !overBundle && !overComplex) {
        continue;
      }

      const subOps = opText ? splitCoordinatedOperations(opText) : [''];
      for (const sub of subOps) {
        const parsed = parseSkillAction(sub);
        const hasAction = parsed.families.length > 0 || parsed.residualVerbs.length > 0;
        const overreach = overProf || overSuper || overBundle || overComplex ||
          !parsed.operation || parsed.objects.length === 0 || parsed.operationKey.length < 2 || !hasAction;
        out.push({
          kind: 'skill',
          raw: seg,
          operation: parsed.operation,
          operationKey: parsed.operationKey,
          objects: parsed.objects,
          families: parsed.families,
          residualVerbs: parsed.residualVerbs,
          overreach,
        });
      }
    }
  }
  return out;
}
