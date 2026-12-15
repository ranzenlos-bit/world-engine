// src/core/tables.mjs
// 世界书里的 Markdown 表格（常见于数据库/ACU 导出）→ 结构化实体。
// 纯本地、零调用、可解释。
import { normalizeEntityName } from './normalize.mjs';

const NAME_HEADERS = [/^(姓名|名字|名称|角色|人物|代号|称呼)$/];
const GENDER_HEADERS = [/^(性别|性別)/];
const AGE_HEADERS = [/^(年龄|年齡|年岁)/];
const DESC_HEADERS = [/^(外貌|特征|描述|简介|说明|备注|背景)/];
const PRESENT_HEADERS = [/^(是否离场|离场|在场|状态)$/];
const PLACE_HEADERS = [/^(地点|位置|所在地|场景)$/];
const REL_HEADERS = [/^(关系|关系描述)/];

const TABLE_KIND = {
  outline:/纲要|大纲|章节概要/,
  history:/纪要|摘要|历史回顾|剧情总结/,
  relation:/关系表|关系网/,
  status:/当前状态|全局状态|实时状态/,
  actor: /(人物|角色|NPC|重要人物|登场)/i,
  place: /(地点|地图|场景|区域)/,
  item: /(物品|道具|装备|库存)/,
  quest: /(任务|目标|委托)/,
};

/** 解析一段 Markdown 表格；返回 { headers, rows } 或 null */
export function parseMarkdownTable(text) {
  const lines = String(text || '').split('\n').map(l => l.trim()).filter(l => l.startsWith('|'));
  if (lines.length < 2) return null;

  const cells = line => line.replace(/^\||\|$/g, '').split('|').map(s => s.trim());
  const headers = cells(lines[0]);
  if (!headers.length) return null;

  // 第二行是分隔行（|---|）
  let startIdx = 1;
  if (/^[-:\s|]+$/.test(lines[1])) startIdx = 2;

  const rows = [];
  for (let i = startIdx; i < lines.length; i++) {
    const vals = cells(lines[i]);
    if (!vals.length) continue;
    if (vals.every(v => !v)) continue;
    const row = {};
    headers.forEach((h, idx) => { row[h] = vals[idx] ?? ''; });
    rows.push(row);
  }
  return rows.length ? { headers, rows } : null;
}

function pick(row, patterns) {
  for (const h of Object.keys(row)) {
    if (patterns.some(re => re.test(h.trim()))) return row[h];
  }
  return null;
}

/** 表名 → 实体类型 */
export function kindOfTable(title) {
  const t = String(title || '');
  for (const [kind, re] of Object.entries(TABLE_KIND)) if (re.test(t)) return kind;
  return 'actor';
}

/**
 * 从整本书里找表格条目并抽出实体。
 * options: { maxRows?: number }
 */
export function planFromTables(book, options = {}) {
  const maxRows = Number(options.maxRows) || 300;
  const entries = Array.isArray(book?.entries) ? book.entries : Object.values(book?.entries || {});

  const actors = [];
  const places = [];
  const others = [];
  const records=[];
  const tablesSeen = [];
  const seen = new Set();

  const includeDisabled = options.includeDisabled === true;
  for (const e of entries) {
    if (!includeDisabled && (e?.disable === true || e?.enabled === false)) continue;
    const title = String(e?.comment || e?.name || (Array.isArray(e?.key) ? e.key[0] : '') || '').trim();
    const text = String(e?.content || '');
    if (!text.includes('|')) continue;

    const parsed = parseMarkdownTable(text);
    if (!parsed) continue;
    // 允许单行表格：数据库导出常是「一条目一行」的独立表
    if (!parsed.rows.length) continue;

    const kind = options.aliases?.[title]||kindOfTable(title+' '+parsed.headers.join(' '));
    tablesSeen.push({ title, kind, rows: parsed.rows.length, headers: parsed.headers });
    if (tablesSeen.length > 40) break;

    for (const row of parsed.rows) {
      if (actors.length + places.length + others.length >= maxRows) break;

      if(['outline','history','relation','status'].includes(kind)){
        if(records.length<maxRows&&(!options.historyOnly||['outline','history'].includes(kind)))records.push({kind,source:title,text:Object.entries(row).map(([k,v])=>k+'='+v).join(' | ').slice(0,420)});
        continue;
      }
      if(options.historyOnly)continue;
      const rawName = pick(row, NAME_HEADERS);
      const name = String(rawName || '').trim();
      if (!name || name.length < 2 || name.length > 16) continue;
      if (/^[-—\s]*$/.test(name)) continue;
      const dedupKey = `${kind}:${name}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      if (kind === 'actor') {
        actors.push({
          name,
          gender: String(pick(row, GENDER_HEADERS) || '').trim() || null,
          age: String(pick(row, AGE_HEADERS) || '').trim() || null,
          desc: String(pick(row, DESC_HEADERS) || '').trim().slice(0, 120) || null,
          place: String(pick(row, PLACE_HEADERS) || '').trim() || null,
          relation: String(pick(row, REL_HEADERS) || '').trim() || null,
          left: /是|离场|退场/.test(String(pick(row, PRESENT_HEADERS) || '')),
        });
        continue;
      }
      if (kind === 'place') { places.push({ name }); continue; }
      others.push({ name, kind: kind === 'item' ? 'item' : 'other' });
    }
  }

  return {
    actors, places, others, records,
    tables: tablesSeen,
    stats: { records:records.length, actors: actors.length, places: places.length, others: others.length, tables: tablesSeen.length },
  };
}

/** 合并表格抽取结果进 state（原地） */
export function applyTablePlan(state, plan, meta = {}) {
  const bookName = meta.bookName || '(未命名)';
  const result = { actors: 0, places: 0, others: 0, aliases: 0, skipped: 0 };
  if (!state || !plan) return result;
  const records=state.tableRecords||=[];
  result.records=0;
  for(const row of plan.records||[]){
    if(!records.some(x=>x.kind===row.kind&&x.text===row.text)){records.push({...row,book:bookName});result.records++}
  }
  state.tableRecords=records.slice(-300);
  if (!state.entityKinds) state.entityKinds = {};
  if (!state.roster) state.roster = {};

  const slug = s => String(s).replace(/[\s·]+/g, '_').replace(/[^\w\u4e00-\u9fff_]/g, '');
  const resolvePlaceId = rawPlace => {
    const pStr = String(rawPlace || '').trim();
    if (!pStr) return null;
    const pNorm = normalizeEntityName(pStr) || pStr;
    const hitPlace = (state.places || []).find(
      p => p.name === pStr || p.name === pNorm || normalizeEntityName(p.name) === pNorm,
    );
    return hitPlace ? hitPlace.id : null;
  };

  for (const a of plan.actors || []) {
    const mappedPlaceId = resolvePlaceId(a.place);
    const hit = state.actors.find(x => x.name === a.name);
    if (hit) {
      if (a.gender && !hit.gender) hit.gender = a.gender;
      if (a.age && !hit.age) hit.age = a.age;
      if (a.desc && !hit.desc) hit.desc = a.desc;
      if (a.relation && !hit.relation) hit.relation = a.relation;
      if (mappedPlaceId && !hit.place) hit.place = mappedPlaceId;
      result.skipped++;
      continue;
    }
    const id = `e_${slug(a.name)}`;
    state.actors.push({
      id, name: a.name, aliases: [], place: mappedPlaceId, goal: null, schedule: [],
      abilities: [], alive: true, absent:!!a.left, lastSeenFloor: null,
      gender: a.gender || null, age: a.age || null, desc: a.desc || null,
      relation: a.relation || null, fromTable: bookName,
    });
    state.entityKinds[id] = 'actor';
    result.actors++;
  }

  for (const p of plan.places || []) {
    if (state.places.some(x => x.name === p.name)) { result.skipped++; continue; }
    const id = `p_${slug(p.name)}`;
    state.places.push({ id, name: p.name, links: [], fromTable: bookName });
    state.entityKinds[id] = 'place';
    result.places++;
  }

  for (const o of plan.others || []) {
    const id = `x_${slug(o.name)}`;
    if (state.roster[id]) { result.skipped++; continue; }
    state.roster[id] = { name: o.name, kind: o.kind, aliases: [], fromTable: bookName };
    state.entityKinds[id] = o.kind;
    result.others++;
  }

  if (!state.worldbookImports) state.worldbookImports = {};
  state.worldbookImports[bookName] = { at: new Date().toISOString(), mode: 'table', ...result };
  return result;
}
