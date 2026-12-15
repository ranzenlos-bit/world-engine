// src/core/normalize.mjs
// 实体名归一：去作者名、去 [标签] 前缀、去 emoji、统一间隔号与全角。

/** 全角 → 半角（只处理 ASCII 可见区） */
function toHalfWidth(s) {
  return s.replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\u3000/g, ' ');
}

/**
 * 归一化实体名。
 *  - `[本体][势力][帝国]暮林城(作者)` → `暮林城`
 *  - `🗺️雾瀑港` → `雾瀑港`
 *  - `维兰 · 伊格尼斯` → `维兰·伊格尼斯`
 */
export function normalizeEntityName(raw) {
  let s = String(raw ?? '');
  if (!s.trim()) return '';

  // 去尾部括号注释（作者名、版本、备注）
  s = s.replace(/[（(][^（）()]{0,24}[）)]\s*$/g, '');

  // 去开头的 [标签] 串
  s = s.replace(/^(\s*\[[^\]]{1,20}\]\s*)+/, '');

  // 去 emoji / 符号
  s = s.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}]/gu, '');
  // 表情变体选择符与零宽连接符（🗺️ 这类是 emoji + U+FE0F）
  s = s.replace(/[\uFE00-\uFE0F\u200D\u20E3]/g, '');

  // 全角 → 半角
  s = toHalfWidth(s);

  // 统一间隔号：` · ` / `・` / `.` 夹空格 → `·`
  s = s.replace(/\s*[·・‧]\s*/g, '·');

  // 压缩空白
  s = s.replace(/\s+/g, ' ').trim();

  return s;
}

/** 稳定的实体 id 片段 */
export function slugEntityName(name) {
  return normalizeEntityName(name).replace(/[\s·]+/g, '_').replace(/[^\w\u4e00-\u9fff_]/g, '');
}

/**
 * 维护 state.canonical：归一后的名字（及常见别名）→ 实体 id。
 * 返回新增映射数。
 */
export function buildCanonical(state) {
  if (!state) return 0;
  if (!state.canonical || typeof state.canonical !== 'object') state.canonical = {};
  let added = 0;

  const put = (key, id) => {
    if (!key) return;
    if (state.canonical[key] === id) return;
    if (!(key in state.canonical)) { state.canonical[key] = id; added++; }
  };

  for (const a of state.actors || []) {
    put(a.name, a.id);
    put(normalizeEntityName(a.name), a.id);
    for (const al of a.aliases || []) put(al, a.id);
    for (const idObj of a.identities || []) {
      if (idObj?.name) {
        put(idObj.name, a.id);
        put(normalizeEntityName(idObj.name), a.id);
      }
    }
  }
  for (const p of state.places || []) {
    put(p.name, p.id);
    put(normalizeEntityName(p.name), p.id);
  }
  return added;
}

/** 查表：先原样，再归一化 */
export function lookupCanonical(state, name) {
  const c = state?.canonical;
  if (!c) return null;
  const raw = String(name ?? '').trim();
  if (!raw) return null;
  if (c[raw]) return c[raw];
  const norm = normalizeEntityName(raw);
  if (norm && c[norm]) return c[norm];
  return null;
}
