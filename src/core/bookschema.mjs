// src/core/bookschema.mjs
// 世界书形态检测：city / region / role / flat，附带证据与命名空间统计。
import { normalizeEntityName } from './normalize.mjs';

const PERSON_FIELDS = [/性别/, /年龄|身高|外貌|长相/, /性格|喜好|习惯|口癖/, /身份|职业|出身|阵营|关系/];

/** 人物特征计数：≥2 基本就是人物卡，不该被当成地点 */
export function personScore(text) {
  const t = String(text || '');
  return PERSON_FIELDS.reduce((n, re) => n + (re.test(t) ? 1 : 0), 0);
}

const FIELD = {
  city: /^\s*(位置|地点|规模)[:：]/m,
  region: /^\s*(区域|层级)[:：]/m,
  role: /^\s*(性别|身份|年龄)[:：]/m,
};

/** 取条目数组（兼容 entries 为对象或数组） */
export function entryArray(book) {
  if (!book || typeof book !== 'object') return [];
  const entries = book.entries ?? book;
  if (Array.isArray(entries)) return entries;
  if (typeof entries === 'object') return Object.values(entries);
  return [];
}

/** 命名空间统计：[本体][势力] 这种前缀 */
export function namespaceStats(book) {
  const stats = new Map();
  for (const e of entryArray(book)) {
    const title = String(e?.comment || e?.name || '');
    const m = title.match(/^(\s*\[[^\]]{1,20}\])+/);
    const tag = m ? m[0].replace(/\s+/g, '') : '(无前缀)';
    stats.set(tag, (stats.get(tag) || 0) + 1);
  }
  return [...stats.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count);
}

/**
 * 检测书型。阈值：占非空条目 ≥5% 且绝对数 ≥5 条。
 */
export function detectSchema(book, options = {}) {
  const entries = entryArray(book).filter(e => String(e?.content || '').trim());
  const total = entries.length;
  if (!total) return { schema: 'flat', total: 0, evidence: { city: 0, region: 0, role: 0 }, namespaces: [] };

  const evidence = { city: 0, region: 0, role: 0, personLike: 0 };
  for (const e of entries) {
    const text = String(e.content || '');
    const isPerson = personScore(text) >= 2;
    if (isPerson) evidence.personLike++;
    // 人物卡里也可能写「位置: 某地」，所以城市/区域证据要排除人物条目
    if (!isPerson && FIELD.city.test(text)) evidence.city++;
    if (!isPerson && FIELD.region.test(text)) evidence.region++;
    if (FIELD.role.test(text)) evidence.role++;
  }

  // 小书也要能判定：绝对阈值随总条目数收缩，最大 8
  const minAbs = Number(options.minAbs) || Math.min(8, Math.max(2, Math.floor(total * 0.08)));
  const minRatio = typeof options.minRatio === 'number' ? options.minRatio : 0.08;
  const enough = n => n >= minAbs && n / total >= minRatio;

  let schema = 'flat';
  if (enough(evidence.city)) schema = 'city';
  else if (enough(evidence.region)) schema = 'region';
  else if (enough(evidence.role)) schema = 'role';

  return { schema, total, evidence, namespaces: namespaceStats(book) };
}

/** 条目是否已在世界书中禁用 */
export function isDisabledEntry(e) {
  return e?.disable === true || e?.disabled === true || e?.enabled === false;
}

export const SYSTEM_NAMESPACE_RE = /(变量|命定系统|快捷功能|控制|格式|规则|模板|说明|预设|API|接口|脚本|正则|UI|界面|状态栏|提示词|插件|指南|教程)/i;

/** 标题开头的 [标签] 前缀是否属于系统/变量/控制类命名空间 */
export function isSystemNamespaceTitle(title) {
  if (/TavernDB-ACU-/.test(title))return true;
  const m = String(title || '').match(/^(\s*\[[^\]]{1,24}\])+/);
  if (!m) return false;
  return SYSTEM_NAMESPACE_RE.test(m[0]);
}

/** 这类命名空间看起来像设定（而不是系统提示/变量） */
export function suggestNamespaces(namespaces = []) {
  return namespaces
    .filter(n => n.tag !== '(无前缀)' && !SYSTEM_NAMESPACE_RE.test(n.tag))
    .slice(0, 12)
    .map(n => ({ ...n, suggested: true }));
}

/** 统一取条目标题：comment → name → key[0]（很多书标题为空，名字在触发词里） */
export function titleOfEntry(entry) {
  const c = String(entry?.comment || '').trim();
  if (c) return c;
  const n = String(entry?.name || '').trim();
  if (n) return n;
  const k = Array.isArray(entry?.key) ? entry.key : [];
  return String(k[0] || '').trim();
}

/** 条目正文是否属于系统规则/DM 审查/机制说明而非实体设定 */
export function looksLikeSystemContent(content) {
  const head = String(content || '').slice(0, 220);
  if (!head.trim()) return false;
  // Database exports are consumed by the table reader, not as a single
  // person/location profile. Preserve a normal character bio followed by a table.
  if (/^\s*(?:#{1,6}[^\r\n]*\s+)?\|[^\r\n]*\|\s*\|[-:| \t]+\|/.test(head)) return true;
  if (/^\s*<(?:最新数据与记录|重要角色索引|已登场角色|已发生的事件概览|记忆回溯)>/.test(head)) return true;
  if (/<[^>\n]{1,24}(?:规则|审查|系统|机制|提示|说明|模板|变量)[^>\n]*>/i.test(head)) return true;
  if (/^\s*(?:核心原则|刷新规则|系统规则|DM规则|使用说明|注意事项)\s*[:：]/m.test(head)) return true;
  return false;
}

/** 标题是否像实体（供 roster/skeleton/llmFill 用） */
export function looksLikeEntityTitle(title) {
  const raw = String(title || '');
  // 只匹配齿轮/扳手/钉子/警告等工具控制图标的基础码位，避免误包含变体选择符 U+FE0F 伤及 🗺️ 等地点图标
  if (/TavernDB-ACU-/.test(raw))return false;
  if (/[\u2699\u26A0\u{1F527}\u{1F6E0}\u{1F4CB}\u{1F4CC}\u{1F6A8}]/u.test(raw)) return false;
  const t = normalizeEntityName(raw);
  if (!t) return false;
  if (t.length > 24) return false;
  if (/^[-—_=*·\s]+$/.test(t)) return false;
  if (/(规则|审查|机制)$/.test(t)) return false;
  if (/(?:人类|精灵|兽人|龙|神|魔|妖|森精|天翼|机凯|地精|妖魔|幻想)种(?:\s*[-—].*)?$/.test(t)) return false;
  if (/(?:种族|体系|阶位)(?:\s*[-—].*)?$/.test(t)) return false;
  if (/(提示|规则|模板|说明|示例|设定集|系统|插件|正则|格式|写法|注意|注释|分隔|目录|索引|变量|审查|刷新|机制|法则|原则|指南|教程|总览|简介|世界观|种族)/i.test(t)) return false;
  return true;
}
