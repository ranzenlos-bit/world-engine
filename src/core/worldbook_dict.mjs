// src/core/worldbook_dict.mjs
// 世界书「0 调用随身人设字典」：
//  1. 严格过滤章节名、时间线、言灵/血统/系统规则、纯地点/势力条目，只索引真实人物；
//  2. 按名字与别名 0 调用检索人设摘要、阵营与常驻区域，并做同人别名归并（如 陈墨瞳 <-> 诺诺）；
//  3. 仅在正文实际提及时 0 调用按需激活进图谱，拒绝向图谱灌入未出场僵尸角色；
//  4. 支持旧存档一键清理未出场世界书僵尸角色。
import {
  entryArray,
  isDisabledEntry,
  isSystemNamespaceTitle,
  looksLikeSystemContent,
  personScore,
  titleOfEntry,
} from './bookschema.mjs';
import { buildCanonical, normalizeEntityName, slugEntityName } from './normalize.mjs';
import { isPseudoActorName, isActorIgnored, actorLinks } from './delta.mjs';

export const MAX_PROFILE_SNIPPET_CHARS = 180;
export const MAX_RICH_PROFILE_CHARS = 520;

const CHAR_TITLE_PREFIX_RE = /^\s*(?:\[(?:角色|人物|NPC|同伴|主要人物|次要人物|配角)\]|(?:共同|前传|正传|正文|日常|人物|角色|主角|配角|娘化[^_]{0,12}|旧龙[^_]{0,12}|新龙[^_]{0,12}|龙[一二三四五六0-9]*[^_]{0,12})[_·\-:]\s*)/i;
export const CHAPTER_TITLE_RE = /(?:第[一二三四五六七八九十百千零0-9]+[幕章回节卷集部篇]|楔子|序幕|序章|尾声|终章|前传|后记|引子|间章|时间线总表|分歧线总览)/;
export const LORE_TERM_RE = /(?:言灵|血统|炼金|黄金瞳|龙文|规则|设定|指南|系统|模板|提示|世界观|时间线|大事记|总览|简介|机制|法则|词条|目录|索引|状态栏|变量|种族|阶位|速查|体系|周期表|混血种|死侍|秘党|神仙|叙事基调|写作规范|文风基调|蝴蝶效应|因果推进)/i;
const ORG_OR_PLACE_SUFFIX_RE = /(?:学院|执行部|装备部|狮心会|学生会|委员会|协会|联盟|商会|帝国|王国|共和国|行省|城区|街道|大道|港口|码头|机场|车站|教堂|图书馆|博物馆|档案馆|餐厅|酒店|酒吧|咖啡馆|总部|基地|实验室|大厦|广场|分部|分校)$/;
const GENERIC_ROLE_ALIAS_RE = /(?:学生|成员|专员|部长|会长|主席|校长|老师|教授|导师|医生|护士|护士长|队长|头目|领队|组长|记者|社长|杀手|女仆|骑士|伯爵|侯爵|子爵|勋爵|男爵|王爵|公爵|侍卫|混血种|实习生|观察员|管理员|工作人员|旁支|执行部|学生会|狮心会|学院|家族|拷贝|替身|分身)$/;
const META_ALIAS_RE = /^(?:测试|作者|备注|注释|说明|占位|示例|草稿|备用|未用|已弃用|废弃|待定|版本|正文|设定|人物|角色|男|女|未知|无|暂无|本体|真实|不详|无独立|出生名未知|真名未知|原名未知|无名|未知身份)$|^v?\d+(?:\.\d+)*$/i;
const BRANCH_ALIAS_PREFIX_RE = /(?:^|[_\-])(?:娘化|旧龙|新龙|共同|前传|正传|分歧|龙[一二三四五六0-9])/i;
const INVALID_WB_PLACE_RE = /^(?:共同|前传|正传|日常|分歧|旧龙[^_]{0,12}|新龙[^_]{0,12}|娘化[^_]{0,12}|龙[一二三四五六0-9]*[^_]{0,12})_/i;

const POSITIVE_CHAR_NS_RE = /^\s*\[(?:角色|人物|NPC|同伴|主要人物|次要人物|配角)\]/i;
const PERSON_FIELD_LINE_RE = /(?:^|\n)\s*(?:【?基础信息】?\s*)?(?:姓名|性别|年龄|身高|外貌|性格|身份|职业|别名[／/]身份|核心动机|人物简介|种族[／/]所属势力)\s*[:：]/;

function stripDecor(text) {
  return String(text || '')
    .replace(/<[^>\n]{1,40}>/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>]/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function cleanEntryTitleName(rawTitle) {
  let s = String(rawTitle || '').trim();
  // 先去掉类似「共同_」「旧龙四分歧_」「新龙四新登场_」等分歧/时期分类前缀
  s = s.replace(CHAR_TITLE_PREFIX_RE, '');
  return normalizeEntityName(s);
}

function extractParenAliases(rawTitle, content = '', rawKeys = []) {
  const out = [];
  const normKeys = new Set((rawKeys || []).map(k => normalizeEntityName(k)).filter(Boolean));
  const matches = String(rawTitle || '').matchAll(/[（(]([^（）()]{1,24})[）)]/g);
  for (const m of matches) {
    for (const part of String(m[1] || '').split(/[\/／、,，]/)) {
      const cleaned = normalizeEntityName(part);
      if (!cleaned || cleaned.length < 2 || cleaned.length > 10) continue;
      if (META_ALIAS_RE.test(cleaned)) continue;
      // 尾部括号常被用来标注作者/测试标记（如 奈雅丽(测试)），须正文或触发词印证才收为别名
      if (normKeys.has(cleaned) || String(content || '').includes(cleaned)) {
        out.push(cleaned);
      }
    }
  }
  return out;
}

function collectRawKeys(entry) {
  const arr = [];
  if (Array.isArray(entry?.key)) arr.push(...entry.key);
  if (Array.isArray(entry?.keys)) arr.push(...entry.keys);
  return arr.map(k => String(k || '').trim()).filter(Boolean);
}

function isValidAliasToken(tok, mainName) {
  const s = normalizeEntityName(tok);
  if (!s || s === mainName) return false;
  if (s.length < 2 || s.length > 10) return false;
  if (/[*+?^${}()|[\]\\/<>=]/.test(s)) return false;
  if (/\d{4}年/.test(s)) return false;
  if (META_ALIAS_RE.test(s) || BRANCH_ALIAS_PREFIX_RE.test(s) || CHAR_TITLE_PREFIX_RE.test(s)) return false;
  if (CHAPTER_TITLE_RE.test(s) || LORE_TERM_RE.test(s) || GENERIC_ROLE_ALIAS_RE.test(s) || isPseudoActorName(s)) return false;
  return true;
}

function pickCanonicalCharName(entry, rawTitle) {
  const cleanedTitle = cleanEntryTitleName(rawTitle);
  const rawKeys = collectRawKeys(entry);
  const firstKey = rawKeys.length ? normalizeEntityName(rawKeys[0]) : '';

  // 如果清洗后的标题太泛或过长，优先用第一个合法触发词
  if (cleanedTitle && cleanedTitle.length >= 1 && cleanedTitle.length <= 14 && !CHAPTER_TITLE_RE.test(cleanedTitle)) {
    // 处理形如「第108号γ线诺诺拷贝」→ 保留；若是 1 字真名如「零」，确保 keys 也一致
    return cleanedTitle;
  }
  if (firstKey && firstKey.length >= 1 && firstKey.length <= 14 && !CHAPTER_TITLE_RE.test(firstKey)) {
    return firstKey;
  }
  const content = String(entry?.content || '');
  const m = content.match(/(?:^|\n)\s*姓名\s*[:：]\s*([^。\n；;，,（(]{1,14})/);
  if (m) return normalizeEntityName(m[1]);
  return '';
}

/**
 * 判断条目是否为非实体类资料（章节幕名、时间线、言灵/设定规则、模板规范等）。
 * 供随身字典与副 API 字典补漏共用。
 */
export function isNonEntityWorldbookEntry(entry, rawTitle = '') {
  if (!entry) return true;
  const title = String(rawTitle || titleOfEntry(entry) || '').trim();
  const content = String(entry.content || '').trim();
  if (!title || !content) return true;
  if (isSystemNamespaceTitle(title) || looksLikeSystemContent(content)) return true;
  if (CHAPTER_TITLE_RE.test(title)) return true;

  const cleanedTitle = cleanEntryTitleName(title);
  if (!cleanedTitle || isPseudoActorName(cleanedTitle)) return true;
  if (LORE_TERM_RE.test(cleanedTitle)) return true;

  const head = content.slice(0, 260);
  if (/^\s*(?:<[^>]+>\s*)?【定义】/.test(head) && !PERSON_FIELD_LINE_RE.test(head)) return true;
  if (/<剧情大全>|<原著时间线参考>|<customize_format>/i.test(head)) return true;
  return false;
}

/** 标题是否属于纯组织或纯地点后缀（未带人物前缀时跳过人物字典） */
export function isOrgOrPlaceTitle(rawTitle = '') {
  const title = String(rawTitle || '').trim();
  if (!title || POSITIVE_CHAR_NS_RE.test(title)) return false;
  const cleaned = cleanEntryTitleName(title);
  return Boolean(cleaned && ORG_OR_PLACE_SUFFIX_RE.test(cleaned));
}

/** 供外部复用的人设摘要提炼（<=180 字） */
export function buildProfileSnippetFromContent(content, limit = MAX_PROFILE_SNIPPET_CHARS) {
  return buildProfileSnippet(content, limit);
}

/**
 * 严格判定条目是否为「真实人物」设定，拦截章节幕名、时间线、言灵/设定规则、纯势力地点。
 */
export function isLikelyCharacterEntry(entry, rawTitle = '') {
  if (!entry || isDisabledEntry(entry)) return false;
  const title = String(rawTitle || titleOfEntry(entry) || '').trim();
  const content = String(entry.content || '').trim();
  if (!title || content.length < 18) return false;
  if (isNonEntityWorldbookEntry(entry, title)) return false;
  if (isOrgOrPlaceTitle(title)) return false;

  const hasExplicitCharPrefix = POSITIVE_CHAR_NS_RE.test(title);
  const head = content.slice(0, 260);
  const pScore = personScore(content);
  if (hasExplicitCharPrefix && pScore >= 1) return true;
  if (pScore >= 2) return true;
  if (PERSON_FIELD_LINE_RE.test(head) && /性别\s*[:：]/.test(content.slice(0, 400))) return true;
  return false;
}

function extractFieldValue(text, labelRe) {
  const m = String(text || '').match(labelRe);
  if (!m) return '';
  return String(m[1] || '').replace(/[。；;].*$/, '').trim().slice(0, 24);
}

function buildProfileSnippet(content, limit = MAX_PROFILE_SNIPPET_CHARS) {
  const plain = stripDecor(content);
  if (!plain) return '';

  const lines = plain
    .split(/\n+/)
    .map(l => l.trim())
    .filter(l => l.length >= 4 && !/^【基础信息】$/.test(l));

  const priority = [];
  const rest = [];
  const KEY_RE = /^(?:姓名|外貌|性格|气质|别名[／/]身份|身份|职业|所属势力|种族[／/]所属势力|核心动机|动机|目标|关系|言灵|能力)/;
  for (const line of lines) {
    if (KEY_RE.test(line)) priority.push(line);
    else rest.push(line);
  }

  const chosen = [...priority, ...rest];
  let out = '';
  for (const seg of chosen) {
    const piece = seg.length > 75 ? seg.slice(0, 75) + '…' : seg;
    const next = out ? `${out} ${piece}` : piece;
    if (next.length > limit) {
      if (!out) out = piece.slice(0, limit - 1) + '…';
      break;
    }
    out = next;
  }
  return out || (plain.length > limit ? plain.slice(0, limit - 1) + '…' : plain);
}

function extractBodyAliases(content, mainName) {
  const out = [];
  const head = String(content || '').slice(0, 600);
  const nameLine = head.match(/(?:^|\n)\s*姓名\s*[:：]\s*([^\n。；;]{1,36})/);
  if (nameLine) {
    for (const part of nameLine[1].split(/[；;，,、（）()]/)) {
      const cleaned = normalizeEntityName(part.replace(/通常称|原名|幼年名|本名/g, ''));
      if (isValidAliasToken(cleaned, mainName)) out.push(cleaned);
    }
  }
  const aliasLine = head.match(/(?:^|\n)\s*(?:真名|原名|别名|外号|绰号|昵称|又称|全名)\s*[:：]\s*([^\n。；;]{2,36})/);
  if (aliasLine) {
    for (const part of aliasLine[1].split(/[、，,;；/／]/)) {
      const cleaned = normalizeEntityName(part);
      if (isValidAliasToken(cleaned, mainName)) out.push(cleaned);
    }
  }
  return out;
}

function keyLower(s) {
  return normalizeEntityName(s).toLowerCase();
}

function indexEntryKeys(byKey, entry) {
  const kMain = keyLower(entry.name);
  if (kMain && !byKey.has(kMain)) byKey.set(kMain, entry);
  for (const al of entry.aliases || []) {
    const kl = keyLower(al);
    if (kl && !byKey.has(kl)) byKey.set(kl, entry);
  }
}

/**
 * 构建 0 调用随身世界书人物字典。
 * books: 单个 worldbook 对象或 worldbook 对象数组。
 * options: { extraEntries?: Array<{ name, aliases?, profileSnippet?, faction?, region? }> }
 */
export function buildWorldbookDictionary(books, options = {}) {
  const list = Array.isArray(books) ? books : (books ? [books] : []);
  const entries = [];
  const byKey = new Map();
  let rawEntries = 0;
  let skippedNonChar = 0;
  let fromLlmDict = 0;

  for (const book of list) {
    for (const rawEntry of entryArray(book)) {
      if(rawEntry?.disable || rawEntry?.disabled || rawEntry?.enabled===false||
          rawEntry?.constant===false||rawEntry?.currentSelection&&!rawEntry.nameOnly||/<%|%>|{{|}}|^\s*@@/m.test(rawEntry?.content))continue;
      rawEntries++;
      const rawTitle = titleOfEntry(rawEntry);
      if (!isLikelyCharacterEntry(rawEntry, rawTitle)) {
        skippedNonChar++;
        continue;
      }
      const name = pickCanonicalCharName(rawEntry, rawTitle);
      if (!name || isPseudoActorName(name)) {
        skippedNonChar++;
        continue;
      }

      // A host-selected static profile is only a name to check against
      // actual story text. No aliases, profile, faction or warm-up.
      if(rawEntry.nameOnly){
        if(name===rawTitle&&!byKey.has(keyLower(name))){
          const item={name,kind:'actor',aliases:[],keywords:[name],nameOnly:true,
            profileSnippet:'',richProfile:'',faction:'',region:'',rawLen:0};
          entries.push(item);indexEntryKeys(byKey,item);
        }
        continue;
      }
      const rawKeys = collectRawKeys(rawEntry);
      const parenAliases = extractParenAliases(rawTitle, rawEntry.content, rawKeys);
      const bodyAliases = extractBodyAliases(rawEntry.content, name);
      const aliasSet = new Set();
      for (const candidate of [...rawKeys, ...parenAliases, ...bodyAliases]) {
        if (isValidAliasToken(candidate, name)) aliasSet.add(normalizeEntityName(candidate));
      }

      const content = String(rawEntry.content || '');
      const faction = extractFieldValue(content, /(?:阵营|势力|所属势力|种族[／/]所属势力|社团)\s*[:：]\s*([^\n]{1,28})/) || '';
      const region = extractFieldValue(content, /(?:所在地|位置|区域|常驻|活动地点)\s*[:：]\s*([^\n]{1,28})/) || '';
      const snippet = buildProfileSnippet(content, MAX_PROFILE_SNIPPET_CHARS);
      const richProfile = buildProfileSnippet(content, MAX_RICH_PROFILE_CHARS);

      // 仅当同一人物名（或主触发词明确指向已有同名人物）时合并，防止不同人物因偶发关键词串联覆盖
      const directHit = byKey.get(keyLower(name));
      const keyHit = (!directHit && rawKeys.length)
        ? rawKeys.map(k => byKey.get(keyLower(k))).find(h => h && keyLower(h.name) === keyLower(name))
        : null;
      const existing = (directHit && keyLower(directHit.name) === keyLower(name)) ? directHit : keyHit;

      if (existing) {
        for (const al of aliasSet) {
          if (al !== existing.name && !existing.aliases.includes(al) && existing.aliases.length < 8) {
            existing.aliases.push(al);
          }
        }
        if (keyLower(existing.name) === keyLower(name) && snippet.length > (existing.profileSnippet || '').length) {
          existing.profileSnippet = snippet;
        }
        if (keyLower(existing.name) === keyLower(name) && richProfile.length > (existing.richProfile || '').length) {
          existing.richProfile = richProfile;
        }
        if (!existing.faction && faction) existing.faction = faction;
        if (!existing.region && region) existing.region = region;
        existing.keywords = [existing.name, ...existing.aliases];
        indexEntryKeys(byKey, existing);
        continue;
      }

      const item = {
        name,
        kind: 'actor',
        aliases: [...aliasSet].slice(0, 8),
        profileSnippet: snippet,
        richProfile,
        faction,
        region,
        keywords: [name, ...[...aliasSet].slice(0, 8)],
        rawLen: content.length,
      };
      entries.push(item);
      indexEntryKeys(byKey, item);
    }
  }

  // 并入持久化的「副 API 字典补漏」补充人物卡（0 污染图谱，按需激活照常生效）
  for (const extra of Array.isArray(options.extraEntries) ? options.extraEntries : []) {
    if(/<%|%>|^\s*@@/m.test([extra?.name,extra?.richProfile,extra?.profile,extra?.profileSnippet].join('\n')))continue;
    const name = normalizeEntityName(extra?.name || '');
    if (!name || isPseudoActorName(name)) continue;
    const aliasList = (Array.isArray(extra?.aliases) ? extra.aliases : [])
      .map(a => normalizeEntityName(a))
      .filter(a => a && a !== name && !GENERIC_ROLE_ALIAS_RE.test(a) && !META_ALIAS_RE.test(a));
    const rawProfileStr = String(extra?.richProfile || extra?.profile || extra?.profileSnippet || '').replace(/\s+/g, ' ').trim();
    const snippet = String(extra?.profileSnippet || rawProfileStr).replace(/\s+/g, ' ').trim().slice(0, MAX_PROFILE_SNIPPET_CHARS);
    const richProfile = rawProfileStr.slice(0, MAX_RICH_PROFILE_CHARS);
    const faction = String(extra?.faction || '').trim().slice(0, 24);
    const region = String(extra?.region || '').trim().slice(0, 24);

    const existing = byKey.get(keyLower(name));
    if (existing && keyLower(existing.name) === keyLower(name)) {
      for (const al of aliasList) {
        if (!existing.aliases.includes(al) && existing.aliases.length < 8) existing.aliases.push(al);
      }
      if (!existing.profileSnippet && snippet) existing.profileSnippet = snippet;
      if (!existing.richProfile && richProfile) existing.richProfile = richProfile;
      if (!existing.faction && faction) existing.faction = faction;
      if (!existing.region && region) existing.region = region;
      existing.keywords = [existing.name, ...existing.aliases];
      indexEntryKeys(byKey, existing);
      continue;
    }

    const item = {
      name,
      kind: 'actor',
      aliases: [...new Set(aliasList)].slice(0, 8),
      profileSnippet: snippet,
      richProfile: richProfile || snippet,
      faction,
      region,
      keywords: [name, ...[...new Set(aliasList)].slice(0, 8)],
      rawLen: richProfile.length || snippet.length,
      fromLlmDict: true,
    };
    entries.push(item);
    indexEntryKeys(byKey, item);
    fromLlmDict++;
  }

  return {
    entries,
    byKey,
    stats: {
      rawEntries,
      acceptedChars: entries.length,
      skippedNonChar,
      fromLlmDict,
    },
  };
}

/** 按角色对象或名字/别名 0 调用查人物人设卡 */
export function lookupActorProfile(dict, actorOrName) {
  if (!dict || !(dict.byKey instanceof Map) || !dict.byKey.size) return null;
  const candidates = [];
  if (typeof actorOrName === 'string') {
    candidates.push(actorOrName);
  } else if (actorOrName && typeof actorOrName === 'object') {
    if (actorOrName.name) candidates.push(actorOrName.name);
    for (const al of actorOrName.aliases || []) if (al) candidates.push(al);
  }

  for (const c of candidates) {
    const k = keyLower(c);
    if (!k) continue;
    const hit = dict.byKey.get(k);
    if (hit) {
      return {
        entry: hit,
        snippet: hit.profileSnippet,
        richProfile: hit.richProfile || hit.profileSnippet || '',
        aliases: hit.aliases,
        faction: hit.faction,
        region: hit.region,
      };
    }
  }
  return null;
}

/** 结合世界书字典扩展在场/主角排除名列表（如 诺诺 -> 自动含 陈墨瞳） */
export function expandExcludeAliases(dict, names = []) {
  const out = [];
  const seen = new Set();
  const push = n => {
    const s = String(n || '').trim();
    const kl = keyLower(s);
    if (!s || !kl || seen.has(kl)) return;
    seen.add(kl);
    out.push(s);
  };

  for (const n of names || []) {
    push(n);
    const prof = lookupActorProfile(dict, n);
    if (prof?.entry) {
      push(prof.entry.name);
      for (const al of prof.entry.aliases || []) push(al);
    }
  }
  return out;
}

function findMentionInText(text, term) {
  const t = normalizeEntityName(term);
  if (!t || t.length < 2) return false;
  if (/^[a-zA-Z0-9._\-\s]+$/.test(t)) {
    const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![a-zA-Z0-9])${esc}(?![a-zA-Z0-9])`, 'i').test(text);
  }
  return text.includes(t);
}

function nextUniqueActorId(state, baseName) {
  const rawId = `e_${slugEntityName(baseName) || 'char'}`;
  const used = new Set((state.actors || []).map(a => a.id));
  if (!used.has(rawId)) return rawId;
  let n = 2;
  while (used.has(`${rawId}_${n}`)) n++;
  return `${rawId}_${n}`;
}

/**
 * 扫描已提纯的正文：命中字典人物名或别名时，0 调用按需激活进图谱；已存在则补齐别名与势力。
 */
export function activateMentionedActorsFromText(state, dict, recentStoryText, options = {}) {
  const result = { activated: [], enriched: [] };
  if (!state || !Array.isArray(state.actors) || !dict || !Array.isArray(dict.entries)) return result;
  const text = String(recentStoryText || '').trim();
  if (!text) return result;

  const floor = options.floor ?? null;
  const maxActivate = Math.max(1, Number(options.maxActivate) || 4);
  const excludeLower = new Set(
    expandExcludeAliases(dict, options.excludeNames || []).map(x => keyLower(x)).filter(Boolean),
  );

  for (const entry of dict.entries) {
    if (!entry?.name) continue;
    const keysToCheck = [entry.name, ...(entry.aliases || [])].filter(k => String(k || '').trim().length >= 2);
    const matchedKeys = keysToCheck.filter(k => findMentionInText(text, k));
    if (!matchedKeys.length) continue;

    // 匹配图谱已有角色（名字或字典任一已知别名命中即归并；但只把本次正文真实出现的词写进 actor.aliases，防止剧透称号整包灌入）
    const entryKeySet = new Set([entry.name, ...(entry.aliases || [])].map(keyLower).filter(Boolean));
    const matchedAliasOnly = matchedKeys.filter(k => keyLower(k) !== keyLower(entry.name));
    const existing = state.actors.find(a => {
      if (!a) return false;
      if (entryKeySet.has(keyLower(a.name))) return true;
      return (a.aliases || []).some(al => entryKeySet.has(keyLower(al)));
    });

    if (existing) {
      let changed = false;
      if (!Array.isArray(existing.aliases)) existing.aliases = [];
      for (const al of matchedKeys) {
        if (al && keyLower(al) !== keyLower(existing.name) && !existing.aliases.some(x => keyLower(x) === keyLower(al))) {
          existing.aliases.push(al);
          changed = true;
        }
      }
      if (!existing.faction && entry.faction) {
        existing.faction = entry.faction;
        changed = true;
      }
      if (changed) result.enriched.push(existing.name);
      continue;
    }

    if (result.activated.length >= maxActivate) continue;
    if (isPseudoActorName(entry.name) || isActorIgnored(state, entry.name)) continue;
    if ([...entryKeySet].some(k => excludeLower.has(k))) continue;

    state.actors.push({
      id: nextUniqueActorId(state, entry.name),
      name: entry.name,
      aliases: matchedAliasOnly,
      place: null,
      faction: entry.faction || null,
      goal: null,
      schedule: [],
      abilities: [],
      alive: true,
      lastSeenFloor: floor,
      fromWorldbook: true,
      activatedFromText: true,
    });
    result.activated.push(entry.name);
  }

  return result;
}

/**
 * 仅在开启「熟人不足时允许世界书补位」时调用：按区域/势力相关度挑选未出场真实人物。
 */
export function pickWarmupActorsFromDict(state, dict, options = {}) {
  if (!state || !Array.isArray(state.actors) || !dict || !Array.isArray(dict.entries)) return [];
  const count = Math.max(1, Number(options.count) || 2);
  const floor = options.floor ?? null;
  const activate = options.activate !== false;
  const region = String(options.region || '').trim();
  const factions = new Set((options.existingFactions || []).map(x => String(x || '').trim()).filter(Boolean));
  const excludeLower = new Set(
    expandExcludeAliases(dict, options.excludeNames || []).map(x => keyLower(x)).filter(Boolean),
  );

  const existingKeys = new Set();
  for (const a of state.actors) {
    if (a?.name) existingKeys.add(keyLower(a.name));
    for (const al of a?.aliases || []) existingKeys.add(keyLower(al));
  }

  const scored = [];
  for (const entry of dict.entries) {
    if (entry?.nameOnly || !entry?.name || isPseudoActorName(entry.name) || isActorIgnored(state, entry.name)) continue;
    const keys = [entry.name, ...(entry.aliases || [])].map(keyLower).filter(Boolean);
    if (keys.some(k => existingKeys.has(k) || excludeLower.has(k))) continue;

    let score = 0;
    if (region && ((entry.region && entry.region.includes(region)) || (entry.profileSnippet && entry.profileSnippet.includes(region)))) {
      score += 4;
    }
    if (entry.faction && [...factions].some(f => entry.faction.includes(f) || f.includes(entry.faction))) {
      score += 3;
    }
    if (entry.profileSnippet && entry.profileSnippet.length >= 40) score += 1;
    scored.push({ entry, score });
  }

  scored.sort((a, b) => b.score - a.score || b.entry.rawLen - a.entry.rawLen);
  const picked = scored.slice(0, count).map(x => x.entry);
  if (!activate) return picked;

  const created = [];
  for (const entry of picked) {
    const actor = {
      id: nextUniqueActorId(state, entry.name),
      name: entry.name,
      aliases: [...(entry.aliases || [])],
      place: null,
      faction: entry.faction || null,
      goal: null,
      schedule: [],
      abilities: [],
      alive: true,
      lastSeenFloor: floor,
      fromWorldbook: true,
      warmup: true,
    };
    state.actors.push(actor);
    created.push(actor);
  }
  return created;
}

/**
 * 一键清理旧存档中「批量导入但从未出场、无任何事实/认知边/暗线关联」的世界书僵尸角色。
 * 绝不删除任何事实、认知边或活跃角色。
 */
export function pruneZombieWorldbookActors(state, prefs = {}) {
  if (!state || !Array.isArray(state.actors)) {
    return { removedActors: 0, removedNames: [], remainingActors: 0, keptFacts: state?.facts?.length || 0 };
  }

  // Manual cleanup may release only recognisable, never-activated imports.
  // New or private fields can carry ownership that this version cannot verify.
  const plain = new Set(['id','name','aliases','place','faction','goal','schedule','abilities',
    'alive','lastSeenFloor','fromWorldbook','fromLlm','activatedFromText']);
  const selected = state.actors.filter(a=>a && (a.fromWorldbook || a.fromLlm) &&
    a.id && a.name && a.alive!==false && !a.activatedFromText && a.lastSeenFloor==null &&
    Object.keys(a).every(key=>plain.has(key)));
  const referenced = actorLinks(state,selected,prefs);
  const remove = new Set(referenced ? selected.filter(a=>!referenced.has(a.id)) : []);
  const removedNames = [];
  const kept = [];
  for (const a of state.actors) {
    if (!remove.has(a)) { kept.push(a); continue; }
    removedNames.push(a.name || a.id);
    if (state.entityKinds) delete state.entityKinds[a.id];
  }
  if (removedNames.length) {
    const ids = new Set([...remove].map(a=>a.id));
    for (const [key,id] of Object.entries(state.canonical||{})) {
      if (ids.has(id)) delete state.canonical[key];
    }
    state.actors = kept;
    buildCanonical(state);
  }
  return {
    removedActors: removedNames.length,
    removedNames,
    remainingActors: kept.length,
    keptFacts: (state.facts || []).length,
  };
}

/** 识别世界书条目误当成的地点名（如 共同_路麟城 / 旧龙_xxx / 第X章） */
export function isInvalidWorldbookPlaceName(rawName = '') {
  const s = String(rawName || '').trim();
  if (!s) return false;
  return INVALID_WB_PLACE_RE.test(s) || CHAPTER_TITLE_RE.test(s);
}

/** 清理误建的世界书假地点（清空关联地点指针但不删任何事实） */
export function pruneInvalidWorldbookPlaces(state) {
  if (!state || !Array.isArray(state.places)) {
    return { removedPlaces: 0, removedNames: [], remainingPlaces: 0 };
  }
  const removedIds = new Set();
  const removedNames = [];
  const kept = [];
  for (const p of state.places) {
    if (!p) continue;
    if (isInvalidWorldbookPlaceName(p.name)) {
      if (p.id) removedIds.add(p.id);
      removedNames.push(p.name || p.id);
      continue;
    }
    kept.push(p);
  }
  if (!removedIds.size) {
    return { removedPlaces: 0, removedNames: [], remainingPlaces: kept.length };
  }
  state.places = kept;
  for (const a of state.actors || []) {
    if (a && removedIds.has(a.place)) a.place = null;
  }
  for (const f of state.facts || []) {
    if (!f) continue;
    if (removedIds.has(f.placeId)) f.placeId = null;
    if (Array.isArray(f.entities)) {
      f.entities = f.entities.filter(id => !removedIds.has(id));
    }
  }
  for (const arc of state.arcs || []) {
    if (Array.isArray(arc?.places)) {
      arc.places = arc.places.filter(id => !removedIds.has(id));
    }
  }
  if (state.canonical && typeof state.canonical === 'object') {
    for (const [k, v] of Object.entries(state.canonical)) {
      if (removedIds.has(v)) delete state.canonical[k];
    }
  }
  buildCanonical(state);
  return {
    removedPlaces: removedIds.size,
    removedNames,
    remainingPlaces: kept.length,
  };
}

const GENERIC_PLACE_CONSOLIDATE_SKIP = new Set([
  '卡塞尔学院', '芝加哥', '东京', '北京', '上海', '南京', '横滨',
  '学院', '图书馆', '办公室', '客厅', '餐厅', '卧室', '宿舍',
  '走廊', '大厅', '门口', '街道', '港口', '海边', '森林', '广场',
]);

/** 清理旧存档中残留的历史脏别名（如 不详 / 无独立 / 出生名未知 / 娘化新龙四_xxx） */
export function pruneDirtyActorAliases(state, options = {}) {
  if (!state || !Array.isArray(state.actors)) return { cleanedActors: 0, removedAliases: 0 };
  const stripWorldbookUnseen = options.stripWorldbookUnseen === true && typeof options.chatText === 'string';
  const chatText = options.chatText || '';
  let cleanedActors = 0;
  let removedAliases = 0;

  for (const a of state.actors) {
    if (!a || !Array.isArray(a.aliases) || !a.aliases.length) continue;
    const identityNames = new Set((a.identities || []).map(x => String(x?.name || '').trim()).filter(Boolean));
    const seen = new Set();
    const kept = [];
    for (const rawAl of a.aliases) {
      const al = String(rawAl || '').trim();
      if (!al || al === a.name) { removedAliases++; continue; }
      const lower = al.toLowerCase();
      if (seen.has(lower)) { removedAliases++; continue; }

      const isDirty = META_ALIAS_RE.test(al)
        || BRANCH_ALIAS_PREFIX_RE.test(al)
        || CHAR_TITLE_PREFIX_RE.test(al)
        || /^第\d+号/.test(al)
        || isPseudoActorName(al);
      if (isDirty) { removedAliases++; continue; }

      if (stripWorldbookUnseen && !identityNames.has(al) && !chatText.includes(al)) {
        removedAliases++;
        continue;
      }
      seen.add(lower);
      kept.push(al);
    }
    if (kept.length !== a.aliases.length) {
      a.aliases = kept;
      cleanedActors++;
    }
  }
  if (cleanedActors > 0) buildCanonical(state);
  return { cleanedActors, removedAliases };
}

/** 无损合并重复套娃地点（如 A区深海高压模拟测试馆 <-> 卡塞尔学院·A区深海高压模拟测试馆），0 事实丢失 */
export function consolidateDuplicatePlaces(state) {
  if (!state || !Array.isArray(state.places) || state.places.length < 2) {
    return { mergedPlaces: 0, remappedFacts: 0, remappedActors: 0, remappedArcs: 0 };
  }
  const factCount = new Map();
  for (const f of state.facts || []) {
    if (f?.placeId) factCount.set(f.placeId, (factCount.get(f.placeId) || 0) + 1);
  }

  const remap = new Map(); // loserId -> winnerId
  const removed = new Set();
  const list = state.places;

  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a?.id || removed.has(a.id)) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (!b?.id || removed.has(b.id)) continue;
      const na = String(a.name || '').trim();
      const nb = String(b.name || '').trim();
      if (!na || !nb) continue;

      const shorter = na.length <= nb.length ? a : b;
      const longer = na.length <= nb.length ? b : a;
      const sn = String(shorter.name || '').trim();
      const ln = String(longer.name || '').trim();

      const sameBare = sn === ln || normalizeEntityName(sn) === normalizeEntityName(ln);
      const isSuffixDup = sn.length >= 5
        && !GENERIC_PLACE_CONSOLIDATE_SKIP.has(sn)
        && (ln.endsWith(`·${sn}`) || ln.endsWith(`-${sn}`) || ln.endsWith(` ${sn}`));
      if (!sameBare && !isSuffixDup) continue;

      // 若短名已是规范的两段式且长名只是多拼了国家/州前缀（如 美国·伊利诺伊州·卡塞尔学院·校长室），保留规范短名
      const preferShorter = (sn.includes('·') && ln.split('·').length >= 3)
        || (sameBare && (factCount.get(shorter.id) || 0) >= (factCount.get(longer.id) || 0));
      const winner = preferShorter ? shorter : longer;
      const loser = winner.id === shorter.id ? longer : shorter;

      remap.set(loser.id, winner.id);
      removed.add(loser.id);
      if (loser === a) break;
    }
  }

  if (!remap.size) {
    return { mergedPlaces: 0, remappedFacts: 0, remappedActors: 0, remappedArcs: 0 };
  }
  const resolveId = id => {
    let cur = id;
    const guard = new Set();
    while (remap.has(cur) && !guard.has(cur)) { guard.add(cur); cur = remap.get(cur); }
    return cur;
  };

  let remappedFacts = 0;
  let remappedActors = 0;
  let remappedArcs = 0;
  for (const f of state.facts || []) {
    if (!f) continue;
    if (f.placeId && remap.has(f.placeId)) { f.placeId = resolveId(f.placeId); remappedFacts++; }
    if (Array.isArray(f.entities)) {
      f.entities = [...new Set(f.entities.map(eid => (remap.has(eid) ? resolveId(eid) : eid)))];
    }
  }
  for (const actor of state.actors || []) {
    if (actor?.place && remap.has(actor.place)) {
      actor.place = resolveId(actor.place);
      remappedActors++;
    }
  }
  for (const arc of state.arcs || []) {
    if (Array.isArray(arc?.places)) {
      const before = arc.places.join('|');
      arc.places = [...new Set(arc.places.map(pid => (remap.has(pid) ? resolveId(pid) : pid)))];
      if (arc.places.join('|') !== before) remappedArcs++;
    }
  }
  state.places = state.places.filter(p => p && !removed.has(p.id));
  if (state.canonical && typeof state.canonical === 'object') {
    for (const [k, v] of Object.entries(state.canonical)) {
      if (remap.has(v)) state.canonical[k] = resolveId(v);
    }
  }
  buildCanonical(state);
  return {
    mergedPlaces: removed.size,
    remappedFacts,
    remappedActors,
    remappedArcs,
  };
}
