// src/core/worldbook.mjs
// 世界书 → 实体名册（可选：公共设定 → 事实）。
// 纯函数，不碰 ST；由 index.js 负责取书本数据。

import { classifyEntity } from './delta.mjs';

const SECRET_HINT = /(秘密|隐瞒|只有.{0,6}知道|不为人知|真实身份)/;

// 明显的「不是实体」条目：系统提示、模板、分隔线、Mod 控制等
const NOT_ENTITY_TITLE = /^[-—_=*·\s]+$|(提示|规则|模板|说明|示例|设定集|系统|Mod|插件|正则|格式|写法|注意|注释|分隔|目录|索引)/i;

// 人物需要「多项」特征同时出现，单项不算（否则 223 个假角色）
function personScore(content) {
  const t = String(content || '');
  let s = 0;
  if (/性别/.test(t)) s++;
  if (/年龄|身高|外貌|长相/.test(t)) s++;
  if (/性格|喜好|习惯|口癖|口头禅/.test(t)) s++;
  if (/身份|职业|出身|阵营|关系/.test(t)) s++;
  return s;
}

function slug(s) {
  return String(s || '').trim().replace(/\s+/g, '_');
}

function entryArray(book) {
  if (!book || typeof book !== 'object') return [];
  const entries = book.entries || {};
  if (Array.isArray(entries)) return entries;
  return Object.values(entries);
}

function titleOf(e) {
  return String(e.comment || e.key?.[0] || e.name || '').trim();
}

function aliasesOf(e, title) {
  const keys = Array.isArray(e.key) ? e.key : [];
  const out = [];
  for (const k of keys) {
    const s = String(k || '').trim();
    if (!s || s === title) continue;
    if (s.length < 2) continue;          // 单字关键词当别名没意义
    if (s.length > 12) continue;         // 太长的是句子，不是名字
    if (!out.includes(s)) out.push(s);
  }
  return out.slice(0, 6);
}

/** 一条世界书条目属于什么（保守判定：证据不足就归 other） */
export function kindOfEntry(e, title) {
  const content = String(e.content || '');
  const base = classifyEntity(title, null);
  // 后缀已经判定为地点/势力/技能/物品，直接采信
  if (base !== 'other') return base;
  // 人物：标题短 + 人物特征至少两项
  if (String(title).length <= 10 && personScore(content) >= 2) return 'actor';
  return 'other';
}

/** 这条条目该不该进名册 */
export function shouldImportEntry(e, title) {
  if (!title) return false;
  if (title.length > 24) return false;
  if (NOT_ENTITY_TITLE.test(title)) return false;
  const content = String(e.content || '').trim();
  if (content.length < 4) return false;
  if (e.disable || e.disabled || e.enabled===false || /TavernDB-ACU-/.test(title)) return false;
  // Never turn a generated sheet into a public lore fact.
  if (/^[ \t]*\|[-:| \t]+\|/m.test(content)) return false;
  return true;
}

/**
 * 规划导入：只读，不改 state。
 * options.includeLore = true 时把 constant 条目切成公共事实。
 */
export function planImport(book, options = {}) {
  const includeLore = options.includeLore === true;
  const maxLoreFacts = Number(options.maxLoreFacts) || 40;
  const maxEntities = Number(options.maxEntities) || 400;
  // 默认只要「有明确身份」的实体；other（零散设定片段）默认不进名册
  const kinds = new Set(options.kinds || ['actor', 'place', 'faction', 'skill', 'item']);
  const keptByKind = [];

  const entries = entryArray(book);
  const entities = [];
  const loreFacts = [];
  const skipped = [];

  for (const e of entries) {
    const title = titleOf(e);
    if (!shouldImportEntry(e, title)) {
      skipped.push(title ? title.slice(0, 16) + '…' : '（无标题条目）');
      continue;
    }
    if (entities.length >= maxEntities) {
      skipped.push('（达到上限，剩余未处理）');
      break;
    }

    const kind = kindOfEntry(e, title);
    if (!kinds.has(kind)) { skipped.push(`${title.slice(0, 12)}…（${kind} 已过滤）`); continue; }
    keptByKind.push(kind);
    entities.push({
      name: title,
      kind,
      aliases: aliasesOf(e, title),
      isConstant: e.constant === true,
      isSecret: SECRET_HINT.test(String(e.content || '')),
    });

    if (includeLore && e.constant === true && loreFacts.length < maxLoreFacts) {
      const text = String(e.content || '').replace(/\s+/g, ' ').trim();
      if (text) {
        loreFacts.push({
          content: text.slice(0, 120),
          keywords: [title, ...aliasesOf(e, title)].filter(Boolean).slice(0, 3),
          isSecret: SECRET_HINT.test(text),
        });
      }
    }
  }

  const stats = entities.reduce((acc, x) => {
    acc[x.kind] = (acc[x.kind] || 0) + 1;
    return acc;
  }, {});

  return { entities, loreFacts, skipped, stats, total: entities.length };
}

/** 把实体名册合并进状态（原地修改），返回统计 */
export function applyWorldbook(state, plan, meta = {}) {
  const bookName = meta.bookName || '(未命名)';
  const result = { actors: 0, places: 0, others: 0, aliases: 0, loreFacts: 0, skipped: 0 };
  if (!plan) return result;

  if (!state.entityKinds) state.entityKinds = {};
  if (!state.worldbookImports) state.worldbookImports = {};

  for (const ent of plan.entities) {
    const name = ent.name;
    if (!name) { result.skipped++; continue; }

    if (ent.kind === 'actor') {
      const hit = state.actors.find(a => a.name === name || (a.aliases || []).includes(name));
      if (hit) {
        let added = 0;
        for (const al of ent.aliases) {
          if (al !== hit.name && !(hit.aliases || []).includes(al)) { hit.aliases.push(al); added++; }
        }
        result.aliases += added;
      } else {
        state.actors.push({
          id: `e_${slug(name)}`, name, aliases: [...ent.aliases],
          place: null, goal: null, schedule: [], abilities: [],
          alive: true, lastSeenFloor: null, fromWorldbook: bookName,
        });
        state.entityKinds[`e_${slug(name)}`] = 'actor';
        result.actors++;
      }
      continue;
    }

    if (ent.kind === 'place') {
      const hit = state.places.find(p => p.name === name);
      if (hit) { result.skipped++; continue; }
      const id = `p_${slug(name)}`;
      state.places.push({ id, name, links: [], fromWorldbook: bookName });
      state.entityKinds[id] = 'place';
      result.places++;
      continue;
    }

    // 技能 / 势力 / 物品 / 其它：只登记类型，不加进 actors/places
    const id = `${ent.kind === 'skill' ? 's' : ent.kind === 'faction' ? 'g' : ent.kind === 'item' ? 'i' : 'x'}_${slug(name)}`;
    if (state.entityKinds[id]) { result.skipped++; continue; }
    state.entityKinds[id] = ent.kind;
    if (!state.roster) state.roster = {};
    state.roster[id] = { name, kind: ent.kind, aliases: ent.aliases, fromWorldbook: bookName };
    result.others++;
  }

  // 公共设定 → 事实（授权给当前所有角色）
  if (plan.loreFacts?.length) {
    const allActors = state.actors.map(a => a.id);
    for (const lf of plan.loreFacts) {
      const dup = state.facts.find(f => f.content === lf.content);
      if (dup) continue;
      const fid = `f_wb_${state.facts.length}`;
      state.facts.push({
        id: fid, floor: null, day: state.clock?.day ?? 0, placeId: null,
        content: lf.content, entities: [], keywords: lf.keywords,
        isSecret: !!lf.isSecret, isFalse: false, requiresAbilities: [],
        supersedesFactId: null, origin: `worldbook:${bookName}`,
      });
      for (const aid of allActors) {
        if (state.grants.some(g => g.factId === fid && g.actorId === aid)) continue;
        state.grants.push({
          factId: fid, actorId: aid, sourceType: 'ACTOR', sourceNpcId: null,
          distortedContent: null, basisFactIds: [], noticedCue: null,
          knownAtDay: state.clock?.day ?? 0,
        });
      }
      result.loreFacts++;
    }
  }

  state.worldbookImports[bookName] = {
    at: new Date().toISOString(),
    entities: plan.total,
    loreFacts: result.loreFacts,
  };

  return result;
}
