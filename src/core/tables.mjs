// src/core/tables.mjs
// 世界书里的 Markdown 表格（常见于数据库/ACU 导出）→ 结构化实体。
// 纯本地、零调用、可解释。
import { normalizeEntityName, markdownTables, splitHeaders } from './normalize.mjs';

const NAME_HEADERS = {
  actor: [/^(姓名|名字|人物名称|角色名|角色姓名|人物姓名|角色|人物|旅客|成员|主角)$/],
  item: [/^(物品名称|物品名|道具名|装备名称)$/],
  place: [/^(地点名称|地点名|地点)$/],
};
const FALLBACK_NAME = [/^(名称|代号|称呼)$/];
const GENDER_HEADERS = [/^(性别|性別)/];
const AGE_HEADERS = [/^(年龄|年齡|年岁)/];
const DESC_HEADERS = [/^(外貌|特征|描述|简介|说明|备注|背景)/];
function absent(row) {
  const status=pick(row,[/^(是否离场|在场状态|状态)$/]);
  if(status)return /^(是|离场|已离场|退场|不在场)$/.test(status);
  if(row.离场)return /^(是|已离场|离场)$/.test(row.离场);
  return /^(否|不在场|已离场)$/.test(row.在场 || row.是否在场 || '');
}
const PLACE_HEADERS = [/^(地点|位置|所在地|所在地点|场景)$/];
const REL_HEADERS = [/^(关系|关系描述)/];

const TABLE_KIND = {
  outline:/纲要|大纲|章节概要/,
  history:/纪要|摘要|历史回顾|剧情总结|事件概览/,
  relation:/关系表|关系网/,
  status:/当前状态|全局状态|全局数据|实时状态/,
  item:/物品|道具|装备|库存|背包/,
  quest:/任务|目标|委托/,
  actor:/(人物|角色|NPC|主角|登场)/i,
  place:/(地点|地图|场景|区域)/,
};

function objects(block) {
  const {headers}=block;
  return {headers,rows:block.rows.map(r=>Object.fromEntries(headers.map((h,i)=>[h,r.cells[i].value])))};
}

export function parseMarkdownTable(text) {
  const block=markdownTables(text).find(t=>t.rows.length);
  return block ? objects(block) : null;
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
  return 'unknown';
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
  const records=[],indexes=[],groups=new Map();
  const tablesSeen = [];
  const seen = new Set();

  const active=entries.filter(e=>e && (options.includeDisabled || !(e.disable || e.disabled || e.enabled===false)));
  const split=splitHeaders(active);
  for (const e of active) {
    const label=String(e.comment || e.name || (Array.isArray(e.key) ? e.key[0] : '') || '').trim();
    const text=String(e.content||'');
    if(!text.includes('|'))continue;
    const group=split.get(text.trim());
    for(const block of markdownTables(text,group)){
      if(!block.rows.length)continue;
      const title=block.title||label;
      const {headers,rows}=objects(block);
      let kind=options.aliases?.[title] || kindOfTable(title);
      if(kind==='unknown'){
        if(headers.some(h=>/^(姓名|人物名称|角色名|人物姓名|角色姓名)$/.test(h)))kind='actor';
        else if(headers.some(h=>/^(纪要|编码索引|剧情摘要)$/.test(h)))kind='history';
        else if(headers.some(h=>/^(物品名|物品名称|道具名)$/.test(h)))kind='item';
        else if(headers.some(h=>/^(地点名|地点名称)$/.test(h)))kind='place';
      }
      // Split entries share one header, so count the sheet only once.
      const previous=groups.get(group);
      if(previous)previous.rows+=rows.length;
      else{
        if(tablesSeen.length>=40)continue;
        const info={title,kind,rows:rows.length,headers};
        tablesSeen.push(info);
        if(group)groups.set(group,info);
      }
      if(kind==='unknown')continue;
      const target=headers.includes('概览')&&!headers.includes('纪要')?indexes:records;
      for(const row of rows){
        if(['outline','history','relation','status'].includes(kind)){
          if(target.length<maxRows&&(!options.historyOnly||['outline','history'].includes(kind)))
            target.push({kind,source:title,text:Object.entries(row).map(([k,v])=>k+'='+v).join(' | ').slice(0,420)});
          continue;
        }
        if(options.historyOnly)continue;
        if(actors.length + places.length + others.length >= maxRows)break;
        const rawName = pick(row, NAME_HEADERS[kind]||[]) || pick(row,FALLBACK_NAME);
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
            left: absent(row),
          });
          continue;
        }
        if (kind === 'place') { places.push({ name }); continue; }
        others.push({ name, kind: kind === 'item' ? 'item' : 'other' });
      }
    }
  }
  // Prefer full records at capacity. A summary-only template is still useful.
  records.push(...indexes.slice(0,Math.max(0,maxRows-records.length)));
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
  const used=new Set([...Object.keys(state.entityKinds),...state.actors.map(a=>a.id),...state.places.map(p=>p.id),...Object.keys(state.roster)]);
  const allocate=base=>{
    let id=base;
    for(let n=2;used.has(id);n++)id=base+'_'+n;
    used.add(id);
    return id;
  };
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
    const matching=state.actors.filter(x=>x.name===a.name);
    if(matching.length>1){result.skipped++;continue;}
    const hit=matching[0];
    if (hit) {
      if (a.gender && !hit.gender) hit.gender = a.gender;
      if (a.age && !hit.age) hit.age = a.age;
      if (a.desc && !hit.desc) hit.desc = a.desc;
      if (a.relation && !hit.relation) hit.relation = a.relation;
      if (mappedPlaceId && !hit.place) hit.place = mappedPlaceId;
      result.skipped++;
      continue;
    }
    const id = allocate(`e_${slug(a.name)}`);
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
    const id = allocate(`p_${slug(p.name)}`);
    state.places.push({ id, name: p.name, links: [], fromTable: bookName });
    state.entityKinds[id] = 'place';
    result.places++;
  }

  for (const o of plan.others || []) {
    if(Object.values(state.roster).some(item=>item?.name===o.name)){result.skipped++;continue;}
    const id = allocate('x_'+slug(o.name));
    state.roster[id] = { name: o.name, kind: o.kind, aliases: [], fromTable: bookName };
    state.entityKinds[id] = o.kind;
    result.others++;
  }

  if (!state.worldbookImports) state.worldbookImports = {};
  state.worldbookImports[bookName] = { at: new Date().toISOString(), mode: 'table', ...result };
  return result;
}
