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
 *  - `艾拉 · 洛维尔` → `艾拉·洛维尔`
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

// Normalize table structure for both imports and outbound message copies.
// Offsets are UTF-16 indices into the original string, including CRLF and padding.
export function tableCells(line, start = 0) {
  const cells = [];
  let begin = line.indexOf('|') + 1;
  if (!begin || line.slice(0,begin-1).trim()) return cells;
  for (let pos = begin; pos <= line.length; pos++) {
    if (line[pos] === '\\' && pos+1 < line.length) { pos++; continue; }
    if (pos < line.length && line[pos] !== '|') continue;
    const raw = line.slice(begin,pos);
    if (pos === line.length && !raw.trim()) break;
    const offset = start + begin + raw.length - raw.trimStart().length;
    cells.push({value:raw.trim().replace(/\\\|/g,'|'), start:offset, end:offset+raw.trim().length});
    begin = pos+1;
  }
  return cells;
}

const divider = row => row.length && row.every(c=>/^:?-+:?$/.test(c.value));
const headerHint = /^(?:姓名|名字|人物名称|地点|物品名称|角色名|时间跨度|纪要|概要|编码索引|名称|身份|角色|旅客)$/;

export function markdownTables(text, initial = null) {
  const tables = [];
  let title='', active=null;
  const lines=Array.from(String(text||'').matchAll(/[^\r\n]+/g));
  const parsed=lines.map(m=>tableCells(m[0],m.index));
  const open=(headers,name,start)=>{
    active={headers,title:name,start,rows:[]};
    tables.push(active);
  };
  if(initial) open(initial.headers,initial.title,0);
  for(let i=0;i<lines.length;i++){
    const line=lines[i], row=parsed[i];
    if(!row.length){
      active=null;
      title=line[0].match(/^\s*#{1,6}\s+(.+?)\s*$/)?.[1]||'';
      continue;
    }
    const next=parsed[i+1]||[];
    const names=row.map(c=>c.value);
    const separated=divider(next);
    if(separated || (!active && names.some(n=>headerHint.test(n)) && next.length===row.length)){
      active=null;
      if(names.every(Boolean) && new Set(names).size===names.length && (!separated || next.length===names.length))
        open(names,title,line.index);
      title='';
      if(separated)i++;
      continue;
    }
    if(active && row.length===active.headers.length && !divider(row) && row.some(c=>c.value))
      active.rows.push({start:line.index,end:line.index+line[0].length,cells:row});
  }
  return tables;
}

// Only pair physically split entries from the same book and export group.
// An absent or ambiguous header must never borrow a neighbouring table's schema.
export function splitHeaders(entries) {
  const headers=new Map(), data=[];
  for(const e of entries){
    if(!e || e.disable || e.disabled || e.enabled===false || typeof e.content!=='string')continue;
    const match=String(e.comment||'').match(/^(.*TavernDB-ACU-CustomExport-.+)-(表头|\d+|包裹-上)$/);
    if(!match) continue;
    const key=JSON.stringify([e.world||'',match[1]]);
    if(/^\d+$/.test(match[2]))data.push({key,body:e.content.trim()});
    else{
      const blocks=markdownTables(e.content);
      headers.set(key,!headers.has(key)&&blocks.length===1?blocks[0]:null);
    }
  }
  const result=new Map();
  for(const {key,body} of data)if(body)
    result.set(body,result.has(body)?null:headers.get(key)||null);
  return result;
}
