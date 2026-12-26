// src/ui/avatars.mjs
// 通用角色头像解析、自动扫描与压缩存储模块（零外部依赖，禁用 eval）。
// 优先级：1. 玩家在世界引擎手动设置 > 2. 角色自带字段 > 3. 大卡脚本/正则内置头像 > 4. 页面实时 DOM / 酒馆 Persona 与角色卡头像

export function normalizeAvatarKey(name) {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
}

export function isSafeAvatarUrl(url) {
  const s = String(url ?? '').trim();
  if (!s || s === 'none' || s === 'null' || s === 'undefined') return false;
  if (/^(javascript|vbscript):/i.test(s)) return false;
  if (/^(https?:\/\/|data:image\/|blob:|\/|\.\/|\.\.\/)/i.test(s)) return true;
  return false;
}

const cardScriptCache = new Map();
const idbAvatarCache = new Map();
let idbLoadPromise = null;

function evalSimpleStringExpr(expr) {
  const parts = String(expr || '').split('+').map(x => x.trim()).filter(Boolean);
  if (!parts.length) return '';
  let out = '';
  for (const p of parts) {
    const lit = p.match(/^(['"`])([\s\S]*)\1$/);
    if (lit) {
      out += lit[2];
      continue;
    }
    const enc = p.match(/^encodeURIComponent\(\s*(['"`])([\s\S]*?)\1\s*\)$/);
    if (enc) {
      out += encodeURIComponent(enc[2]);
      continue;
    }
    return '';
  }
  return out;
}

function readBalancedBlock(src, openIdx, openCh = '{', closeCh = '}') {
  let depth = 0;
  let quote = null;
  let esc = false;
  for (let i = openIdx; i < src.length; i++) {
    const ch = src[i];
    if (esc) { esc = false; continue; }
    if (quote) {
      if (ch === '\\') esc = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === openCh) depth++;
    else if (ch === closeCh) {
      depth--;
      if (depth === 0) return src.slice(openIdx, i + 1);
    }
  }
  return '';
}

function parseQuotedStrings(arrSrc) {
  const res = [];
  const re = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
  let m;
  while ((m = re.exec(String(arrSrc || ''))) !== null) {
    const val = m[2].replace(/\\(['"\\])/g, '$1').trim();
    if (val) res.push(val);
  }
  return res;
}

function resolveRegistryUrl(avatarBase, canonicalName, relAvatar) {
  if (!avatarBase) return isSafeAvatarUrl(relAvatar) ? String(relAvatar).trim() : '';
  const base = String(avatarBase).endsWith('/') ? String(avatarBase) : `${avatarBase}/`;
  if (!relAvatar) {
    return `${base}${encodeURIComponent(canonicalName)}.png`;
  }
  const raw = String(relAvatar).trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  let cleaned = raw.replace(/^\.\//, '');
  if (/profile(?:%20|\s)photo\/$/i.test(base) && /^profile\s+photo\//i.test(cleaned)) {
    cleaned = cleaned.replace(/^profile\s+photo\//i, '');
  }
  const encodedPath = cleaned.split('/').filter(Boolean).map(seg => encodeURIComponent(seg)).join('/');
  return `${base}${encodedPath}`;
}

/**
 * 静态安全解析大卡正则 / 酒馆助手脚本里内置的 NPC 头像表（禁用 eval）。
 * 兼容：
 *  1. 《创世回廊6.1》AVATAR_BASE + charAvatar(...) + CHARACTER_CONFIG 格式
 *  2. 《龙族remake》AVATAR_BASE + CHARACTER_REGISTRY ({ characters, aliases }) 格式
 *  3. 通用 '角色名': 'https://.../xxx.png|webp|jpg' 映射
 * @returns {Map<string, { url: string, color: string|null, source: 'card' }>}
 */
export function parseCardAvatarScript(text) {
  const map = new Map();
  const src = String(text || '');
  if (!src || (!/avatar|CHARACTER_CONFIG|CHARACTER_REGISTRY|portrait|头像/i.test(src))) return map;

  // 1) 提取可选 AVATAR_BASE 与 charAvatar 后缀
  let avatarBase = '';
  const baseMatch = src.match(/\b(?:const|let|var)\s+AVATAR_BASE\s*=\s*([^;\n]+)/);
  if (baseMatch) {
    avatarBase = evalSimpleStringExpr(baseMatch[1]);
  }
  let avatarSuffix = '.webp';
  const suffixMatch = src.match(/charAvatar\s*=[\s\S]{0,120}?encodeURIComponent\(\s*\w+\s*\)\s*\+\s*(['"])(\.[a-z0-9]+)\1/i);
  if (suffixMatch) avatarSuffix = suffixMatch[2];

  const addEntry = (names, url, color = null) => {
    if (!isSafeAvatarUrl(url)) return;
    const item = { url: String(url).trim(), color: color || null, source: 'card' };
    for (const nm of names) {
      const k = normalizeAvatarKey(nm);
      if (k && !map.has(k)) map.set(k, item);
    }
  };

  // 2) 解析《创世回廊》CHARACTER_CONFIG = { '角色': { color, avatar, aliases, given_name }, ... }
  const cfgIdx = src.search(/\bCHARACTER_CONFIG\s*=\s*\{/);
  if (cfgIdx >= 0) {
    const braceIdx = src.indexOf('{', cfgIdx);
    const block = readBalancedBlock(src, braceIdx, '{', '}');
    if (block) {
      const inner = block.slice(1, -1);
      const entryRe = /(['"])((?:\\.|(?!\1)[^\\])+)\1\s*:\s*\{/g;
      let em;
      while ((em = entryRe.exec(inner)) !== null) {
        const mainName = em[2].trim();
        const objStart = em.index + em[0].length - 1;
        const objStr = readBalancedBlock(inner, objStart, '{', '}');
        if (!objStr) continue;

        const colorM = objStr.match(/\bcolor\s*:\s*(['"])(#[0-9a-fA-F]{3,8})\1/);
        const color = colorM ? colorM[2] : null;

        let url = '';
        const avLit = objStr.match(/\bavatar\s*:\s*(['"])([^'"]+)\1/);
        if (avLit) {
          url = avLit[2];
        } else {
          const avFn = objStr.match(/\bavatar\s*:\s*charAvatar\(\s*(['"])([^'"]+)\1\s*\)/);
          if (avFn && avatarBase) {
            url = `${avatarBase}${encodeURIComponent(avFn[2])}${avatarSuffix}`;
          }
        }
        if (!url) continue;

        const names = [mainName];
        const givenM = objStr.match(/\bgiven_name\s*:\s*(['"])([^'"]+)\1/);
        if (givenM) names.push(givenM[2]);
        const alIdx = objStr.search(/\baliases\s*:\s*\[/);
        if (alIdx >= 0) {
          const arrStr = readBalancedBlock(objStr, objStr.indexOf('[', alIdx), '[', ']');
          names.push(...parseQuotedStrings(arrStr));
        }
        addEntry(names, url, color);
        entryRe.lastIndex = objStart + objStr.length;
      }
    }
  }

  // 3) 解析《龙族remake》CHARACTER_REGISTRY = Object.freeze({ characters: {...}, aliases: {...} })
  const regIdx = src.search(/\bCHARACTER_REGISTRY\s*=\s*(?:Object\.freeze\s*\(\s*)?\{/);
  if (regIdx >= 0) {
    const braceIdx = src.indexOf('{', regIdx);
    const block = readBalancedBlock(src, braceIdx, '{', '}');
    if (block) {
      let regObj = null;
      try { regObj = JSON.parse(block); } catch { /* fall back */ }
      if (regObj && typeof regObj === 'object') {
        const chars = regObj.characters && typeof regObj.characters === 'object' ? regObj.characters : {};
        const aliases = regObj.aliases && typeof regObj.aliases === 'object' ? regObj.aliases : {};
        const aliasesByCanon = new Map();
        for (const [al, canon] of Object.entries(aliases)) {
          if (!canon) continue;
          if (!aliasesByCanon.has(canon)) aliasesByCanon.set(canon, []);
          aliasesByCanon.get(canon).push(al);
        }
        for (const [canon, entry] of Object.entries(chars)) {
          if (!canon || !entry || typeof entry !== 'object') continue;
          const url = resolveRegistryUrl(avatarBase, canon, entry.avatar || '');
          if (!isSafeAvatarUrl(url)) continue;
          const names = [canon, ...(aliasesByCanon.get(canon) || [])];
          addEntry(names, url, entry.accent || entry.color || null);
        }
      }
    }
  }

  // 4) 兜底解析通用键值对：'角色名': 'https://.../xxx.png|webp|jpg'
  const directRe = /(['"])([^\n'"\\]{1,24})\1\s*:\s*(['"])(https?:\/\/[^'"]+\.(?:png|jpg|jpeg|webp|gif|avif)(?:\?[^'"]*)?)\3/gi;
  let dm;
  while ((dm = directRe.exec(src)) !== null) {
    addEntry([dm[2]], dm[4], null);
  }

  return map;
}

function getCardAvatarMap(ctx) {
  if (!ctx) return new Map();
  const charId = ctx.characterId;
  const charObj = Array.isArray(ctx.characters) ? ctx.characters[charId] : null;
  const cacheKey = charObj ? `${charId}:${charObj.avatar || charObj.name || ''}` : 'global';
  if (cardScriptCache.has(cacheKey)) return cardScriptCache.get(cacheKey);

  const merged = new Map();
  const absorb = text => {
    if (!text) return;
    const parsed = parseCardAvatarScript(text);
    for (const [k, v] of parsed.entries()) {
      if (!merged.has(k)) merged.set(k, v);
    }
  };

  // 角色卡内置正则与酒馆助手脚本
  const ext = charObj?.data?.extensions || charObj?.extensions || {};
  for (const r of ext.regex_scripts || []) {
    if (r?.disabled) continue;
    absorb(r?.replaceString);
  }
  const th = ext.tavern_helper || {};
  for (const sc of th.scripts || []) {
    if (sc?.enabled === false) continue;
    absorb(sc?.content);
  }

  // 酒馆当前启用的全局/局部正则
  for (const r of ctx.extensionSettings?.regex || []) {
    if (r?.disabled) continue;
    absorb(r?.replaceString);
  }

  if (cardScriptCache.size > 16) cardScriptCache.clear();
  cardScriptCache.set(cacheKey, merged);
  return merged;
}

function actorNameKeys(actor) {
  if (!actor) return [];
  const raw = [actor.name, ...(Array.isArray(actor.aliases) ? actor.aliases : [])];
  const out = [];
  for (const r of raw) {
    const k = normalizeAvatarKey(r);
    if (k && !out.includes(k)) out.push(k);
    // 也兼容 "艾拉·洛维尔" 匹配 "艾拉"
    const s = String(r || '').trim();
    if (s.includes('·')) {
      const head = normalizeAvatarKey(s.split('·')[0]);
      if (head && head.length >= 2 && !out.includes(head)) out.push(head);
    }
  }
  return out;
}

/**
 * 扫描当前激活聊天的变量表（如《命定之诗》status.externalAvatars）里的外链头像。
 */
export function scanChatVariableAvatars(ctx) {
  const map = new Map();
  const vars = ctx?.chatMetadata?.variables;
  if (!vars || typeof vars !== 'object') return map;

  const absorbDict = (obj, srcLabel = 'card') => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    for (const [k, v] of Object.entries(obj)) {
      const url = typeof v === 'string' ? v : (v?.url || v?.avatar || v?.src || '');
      const nk = normalizeAvatarKey(k);
      if (nk && !map.has(nk) && isSafeAvatarUrl(url)) {
        map.set(nk, { url: String(url).trim(), color: v?.color || null, source: srcLabel });
      }
    }
  };

  absorbDict(vars.status?.externalAvatars, 'card');
  absorbDict(vars.status?.avatars, 'card');
  absorbDict(vars.externalAvatars, 'card');
  absorbDict(vars.avatars, 'card');
  return map;
}

/**
 * 异步只读读取《命定之诗》status-avatar-db IndexedDB 里的已存角色头像（绝不主动新建空库）。
 */
export function preloadIndexedDbAvatars(onUpdate) {
  if (idbLoadPromise) return idbLoadPromise;
  idbLoadPromise = (async () => {
    try {
      const idb = typeof globalThis.indexedDB !== 'undefined' ? globalThis.indexedDB : null;
      if (!idb) return 0;
      if (typeof idb.databases === 'function') {
        const list = await idb.databases().catch(() => []);
        if (!Array.isArray(list) || !list.some(d => d?.name === 'status-avatar-db')) return 0;
      }
      const records = await new Promise(resolve => {
        let aborted = false;
        let req;
        try { req = idb.open('status-avatar-db'); } catch { resolve([]); return; }
        req.onupgradeneeded = () => {
          aborted = true;
          try { req.transaction?.abort?.(); } catch { /* ignore */ }
        };
        req.onerror = () => resolve([]);
        req.onsuccess = () => {
          const db = req.result;
          if (aborted || !db?.objectStoreNames?.contains?.('avatars')) {
            try { db?.close?.(); } catch { /* ignore */ }
            resolve([]);
            return;
          }
          try {
            const tx = db.transaction('avatars', 'readonly');
            const store = tx.objectStore('avatars');
            const out = [];
            const curReq = store.openCursor();
            curReq.onsuccess = () => {
              const cur = curReq.result;
              if (cur) {
                out.push({ key: cur.key, value: cur.value });
                cur.continue();
              } else {
                try { db.close(); } catch { /* ignore */ }
                resolve(out);
              }
            };
            curReq.onerror = () => {
              try { db.close(); } catch { /* ignore */ }
              resolve(out);
            };
          } catch {
            try { db.close(); } catch { /* ignore */ }
            resolve([]);
          }
        };
      });

      let added = 0;
      for (const rec of records || []) {
        const val = rec?.value;
        let url = '';
        if (typeof val === 'string') url = val;
        else if (val && typeof val === 'object') {
          if (typeof val.url === 'string') url = val.url;
          else if (typeof val.src === 'string') url = val.src;
          else if (typeof val.dataUrl === 'string') url = val.dataUrl;
          else if (typeof Blob !== 'undefined' && val.blob instanceof Blob && typeof URL !== 'undefined') {
            try { url = URL.createObjectURL(val.blob); } catch { /* ignore */ }
          }
        }
        if (!isSafeAvatarUrl(url)) continue;
        const rawKey = (val && typeof val === 'object' ? (val.name || val.actor || val.character || val.key) : null) || String(rec.key || '');
        const cleanName = String(rawKey).split(':').pop()?.trim();
        const nk = normalizeAvatarKey(cleanName);
        if (nk && !idbAvatarCache.has(nk)) {
          idbAvatarCache.set(nk, { url: String(url).trim(), color: null, source: 'card' });
          added++;
        }
      }
      if (added > 0 && typeof onUpdate === 'function') {
        try { onUpdate(); } catch { /* ignore */ }
      }
      return added;
    } catch {
      return 0;
    }
  })();
  return idbLoadPromise;
}

/**
 * 扫描当前酒馆页面 DOM（含同源 iframe 与悬浮状态栏）、当前激活角色卡（严禁读取无关角色卡）与 localStorage 头像缓存。
 */
export function scanLiveDomAvatars(doc, actorList = [], ctx = null) {
  const map = new Map();
  const put = (key, url, source = 'dom') => {
    const k = normalizeAvatarKey(key);
    if (!k || map.has(k) || !isSafeAvatarUrl(url)) return;
    map.set(k, { url: String(url).trim(), color: null, source });
  };

  // A) 严格仅读取当前激活角色卡（或当前群聊成员）与当前用户 Persona，严禁遍历全部 ctx.characters 造成跨卡串台！
  if (ctx) {
    const allowedCards = [];
    if (ctx.groupId && Array.isArray(ctx.groups)) {
      const grp = ctx.groups.find(g => g?.id === ctx.groupId);
      const members = new Set(Array.isArray(grp?.members) ? grp.members : []);
      for (const ch of ctx.characters || []) {
        if (ch && (members.has(ch.avatar) || members.has(ch.name))) allowedCards.push(ch);
      }
    } else if (Array.isArray(ctx.characters) && ctx.characterId !== undefined && ctx.characterId !== null) {
      const activeCh = ctx.characters[ctx.characterId];
      if (activeCh) allowedCards.push(activeCh);
    }
    for (const ch of allowedCards) {
      if (ch?.name && ch.avatar && ch.avatar !== 'none') {
        put(ch.name, `/characters/${encodeURIComponent(ch.avatar)}`, 'st');
      }
    }
    const userName = String(ctx.name1 || '').trim();
    const personaFile = ctx.powerUserSettings?.default_persona;
    if (userName && personaFile && personaFile !== 'none') {
      put(userName, `/User Avatars/${encodeURIComponent(personaFile)}`, 'st');
    }
  }

  // B) 扫描页面及同源 iframe 内已渲染的角色头像（适配远端脚本渲染卡如《命定之诗》）
  const docsToScan = [];
  if (doc) docsToScan.push(doc);
  try {
    const frames = doc?.querySelectorAll?.('iframe') || [];
    for (const ifr of frames) {
      try {
        if (ifr?.contentDocument) docsToScan.push(ifr.contentDocument);
      } catch { /* ignore cross-origin */ }
    }
  } catch { /* ignore */ }

  const candidateTerms = [];
  for (const a of actorList || []) {
    for (const term of [a.name, ...(a.aliases || [])]) {
      const t = String(term || '').trim();
      if (t.length >= 2) candidateTerms.push({ key: normalizeAvatarKey(a.name), term: t });
    }
  }

  const userNameKey = normalizeAvatarKey(ctx?.name1);

  for (const d of docsToScan) {
    try {
      // 用户消息头像或 Persona 选中头像
      if (userNameKey && !map.has(userNameKey)) {
        const userImg = d.querySelector?.('.mes[is_user="true"] .avatar img, #user_avatar_block .avatar.selected img');
        const usrc = userImg?.currentSrc || userImg?.src || userImg?.getAttribute?.('src');
        if (isSafeAvatarUrl(usrc) && !String(usrc).includes('user-default.png')) {
          put(ctx.name1, usrc, 'st');
        }
      }

      const imgs = d.querySelectorAll?.('#chat img, .mes_text img, .chara_avatar img, body img') || [];
      for (const img of imgs) {
        if (img.closest?.('#we-panel, #we-ball, .we-root')) continue;
        const src = img.currentSrc || img.src || img.getAttribute?.('src') || '';
        if (!isSafeAvatarUrl(src)) continue;
        // 排除内置 UI 小图标
        const wAttr = Number(img.getAttribute?.('width') || 0);
        if (wAttr > 0 && wAttr < 16) continue;
        if (Number.isFinite(img.naturalWidth) && img.naturalWidth > 0 && img.naturalWidth < 18) continue;

        const hints = [
          img.getAttribute?.('alt'),
          img.getAttribute?.('title'),
          img.dataset?.name,
          img.dataset?.char,
          img.dataset?.character,
          img.parentNode?.getAttribute?.('title'),
          img.parentNode?.getAttribute?.('data-char'),
        ].filter(Boolean).join(' ');

        if (!hints) continue;
        const normHints = normalizeAvatarKey(hints);
        for (const item of candidateTerms) {
          if (normHints.includes(item.term.toLowerCase().replace(/\s+/g, ''))) {
            put(item.key, src, 'dom');
          }
        }
      }
    } catch { /* ignore */ }
  }

  // C) 扫描同域 localStorage 里的角色自定义头像缓存（支持单条 URL 与《龙族》longzu.avatars.v1 JSON 字典）
  try {
    const ls = typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
    if (ls && typeof ls.length === 'number' && typeof ls.key === 'function') {
      for (let i = 0; i < ls.length && i < 400; i++) {
        const k = String(ls.key(i) || '');
        if (!/avatar|portrait|head|头像/i.test(k)) continue;
        const rawVal = String(ls.getItem(k) || '').trim();
        if (!rawVal) continue;
        if (rawVal.startsWith('{')) {
          try {
            const obj = JSON.parse(rawVal);
            if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
              for (const [entryName, entryVal] of Object.entries(obj)) {
                const url = typeof entryVal === 'string' ? entryVal : (entryVal?.url || entryVal?.src || entryVal?.avatar || '');
                if (isSafeAvatarUrl(url)) put(entryName, url, 'card');
              }
            }
          } catch { /* ignore invalid json */ }
          continue;
        }
        if (!isSafeAvatarUrl(rawVal)) continue;
        const nk = normalizeAvatarKey(k);
        for (const item of candidateTerms) {
          if (nk.includes(normalizeAvatarKey(item.term))) {
            put(item.key, rawVal, 'card');
          }
        }
      }
    }
  } catch { /* ignore */ }

  return map;
}

/**
 * 构建统一头像解析器，供星图与角色列表直接读取与显示。
 */
export function collectAvatarRegistry({ ctx = null, settings = null, state = null, doc = null } = {}) {
  const actors = Array.isArray(state?.actors) ? state.actors : [];
  const stateCustom = state?.customAvatars && typeof state.customAvatars === 'object' ? state.customAvatars : {};
  const globalCustom = settings?.customAvatars && typeof settings.customAvatars === 'object' ? settings.customAvatars : {};

  const cardMap = getCardAvatarMap(ctx);
  const varMap = scanChatVariableAvatars(ctx);
  const domMap = scanLiveDomAvatars(doc || (typeof document !== 'undefined' ? document : null), actors, ctx);

  function resolve(actor) {
    if (!actor) return { url: null, color: null, source: null };
    const keys = actorNameKeys(actor);

    // 1) 当前聊天内自定义覆盖
    if (actor.id && isSafeAvatarUrl(stateCustom[actor.id])) {
      return { url: stateCustom[actor.id], color: null, source: 'custom' };
    }
    // 2) 全局按角色名记住的自定义头像
    for (const k of keys) {
      if (isSafeAvatarUrl(globalCustom[k])) {
        return { url: globalCustom[k], color: null, source: 'custom' };
      }
    }
    // 3) 角色对象自身属性
    if (isSafeAvatarUrl(actor.avatar)) {
      return { url: actor.avatar, color: actor.color || null, source: 'custom' };
    }
    // 4) 大卡脚本/正则内置头像（含创世回廊 CHARACTER_CONFIG / 龙族 CHARACTER_REGISTRY）
    for (const k of keys) {
      if (cardMap.has(k)) return cardMap.get(k);
    }
    // 5) 聊天变量与只读 IndexedDB 头像（《命定之诗》status.externalAvatars / status-avatar-db）
    for (const k of keys) {
      if (idbAvatarCache.has(k)) return idbAvatarCache.get(k);
      if (varMap.has(k)) return varMap.get(k);
    }
    // 6) 实时 DOM / 同源 iframe / localStorage / 当前激活角色卡与 Persona
    for (const k of keys) {
      if (domMap.has(k)) return domMap.get(k);
    }
    return { url: null, color: null, source: null };
  }

  return {
    resolve,
    getAvatar: actor => resolve(actor).url,
    getColor: actor => resolve(actor).color,
    sourceOf: actor => resolve(actor).source,
  };
}

/**
 * 浏览器端居中裁方并压缩上传图片为轻量化 DataURL（默认 192×192），避免撑爆配置存储。
 */
export function compressAvatarFile(file, maxSize = 192) {
  return new Promise((resolve, reject) => {
    if (!file) { reject(new Error('未选择图片文件')); return; }
    if (typeof FileReader === 'undefined') { reject(new Error('当前环境不支持读取本地文件')); return; }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (typeof Image === 'undefined' || typeof document === 'undefined') {
        resolve(dataUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          if (!canvas || typeof canvas.getContext !== 'function') {
            resolve(dataUrl);
            return;
          }
          const side = Math.min(img.naturalWidth || img.width || maxSize, img.naturalHeight || img.height || maxSize);
          const sx = Math.max(0, Math.round(((img.naturalWidth || side) - side) / 2));
          const sy = Math.max(0, Math.round(((img.naturalHeight || side) - side) / 2));
          canvas.width = maxSize;
          canvas.height = maxSize;
          const ctx2d = canvas.getContext('2d');
          if (!ctx2d) { resolve(dataUrl); return; }
          ctx2d.drawImage(img, sx, sy, side, side, 0, 0, maxSize, maxSize);
          let out = '';
          try { out = canvas.toDataURL('image/webp', 0.86); } catch { /* ignore */ }
          if (!out || !out.startsWith('data:image/webp')) {
            try { out = canvas.toDataURL('image/jpeg', 0.86); } catch { out = dataUrl; }
          }
          resolve(out || dataUrl);
        } catch {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}
