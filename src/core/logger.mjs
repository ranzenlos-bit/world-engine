// src/core/logger.mjs
// 环形日志：内存 500 条，落盘交给 index.js。密钥自动打码。

export const LEVELS = ['debug', 'info', 'warn', 'error'];

const HIDDEN = '[凭据已隐藏]';
const CREDENTIAL = /(?:api[_ -]?(?:key|secret|token)|x[-_]?(?:api[-_]?)?key|authorization|bearer|password|passwd|passphrase|secret|cookie|token|session[_-]?(?:id|key)|signature|credential|private[_ -]?key|access[_-]?key|(?:密钥|秘钥|口令|密码|凭据|令牌|验证码))/i;
const LABEL = /(?:\b(?:bearer|basic|digest|apikey|private[-_ ]?key)\s+|(?:[A-Za-z0-9_-]{0,32}(?:token|authorization|api[-_ ]?key|cookie|password|passwd|passphrase|credential|signature|secret|access[-_]?key|session[-_]?id)|key|auth|sig|pwd|bearer|session|session[-_ ]?key|x[-_]?key|密钥|秘钥|密码|令牌|口令|凭据|验证码)["']?\s*(?:[:：=]|%3[dD]|%3[aA]|是|为|\s+\S))/i;
const field=(o,k)=>o && Object.getOwnPropertyDescriptor(o,k)?.value;

// Scan before shortening any excerpt. Drop the affected line, including
// quoted values, rather than guessing where a header or URL parameter ends.
export function redact(text) {
  try {
    if(typeof text!=='string'&&typeof text!=='number'&&typeof text!=='boolean')return HIDDEN;
    let s=String(text);
    if(s.length>65536)return HIDDEN;
    const cfg=field(globalThis.SillyTavern?.getContext?.()?.extensionSettings,'world_engine');
    const slots=field(cfg,'apiSlots');
    const configurations=[cfg,field(cfg,'provider')];
    if(Array.isArray(slots))for(let i=0;i<slots.length;i++){
      const slot=field(slots,i);configurations.push(slot,field(slot,'config'));
    }
    for(const obj of configurations)if(obj&&typeof obj==='object'){
      for(const key of Object.keys(obj))if(CREDENTIAL.test(key)){
        const value=field(obj,key);
        if(typeof value==='string'&&value)s=s.split(value).join(HIDDEN);
      }
    }
    const check=s.normalize('NFKC').replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\\]/gu,'');
    if(LABEL.test(check)||/-----BEGIN|(?:https?|wss?):\/\/|(?:%3A%2F%2F|%3D)[a-z0-9_-]{4,}|(?:sk-|sk_|gg-gcli-|ark-|gh[pousr]_|github_pat_|xox[baprs]-|AIza|AKIA|ASIA|eyJ)[\w.+/-]{4,}|[A-Za-z0-9_+=/-]{28,}/i.test(check))return HIDDEN;
    return s;
  }catch{return HIDDEN}
}

export function deepRedact(value, depth = 0) {
  if (depth > 4) return '[过深]';
  if (typeof value === 'string') return redact(value);
  if (value && typeof value === 'object') {
    try{
      if(value instanceof Error)return {message:redact(field(value,'message'))};
      const out=Array.isArray(value)?[]:{};
      for(const k of Object.keys(value).slice(0,80)) {
        if(['__proto__','prototype','constructor'].includes(k))continue;
        const key=redact(k);
        out[key]=CREDENTIAL.test(k)||/^(auth|pwd|key|sig|session)$/i.test(k)?HIDDEN:deepRedact(field(value,k),depth+1);
      }
      return out;
    }catch{return HIDDEN}
  }
  return value==null||typeof value==='boolean'||typeof value==='number'?value:HIDDEN;
}

function stamp(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function createLogger(options = {}) {
  const capacity = Number(options.capacity) || 500;
  const buffer = [];
  let sink = null;
  // Object identity survives both front-trimming buffers. Old chats' rows
  // never become fresh merely because a buffer filled up or was reloaded.
  let currentRows = null;
  function beginScope() { currentRows = new WeakSet(); }
  function inScope(entry) { return !currentRows || currentRows.has(entry); }

  // Capture the scope before async work starts. A cancelled provider may report a
  // failure after a switch/clear. It must not append to the new log or its sink.
  function forScope() {
    const origin = currentRows;
    return Object.fromEntries(LEVELS.map(level => [level, (tag, message, detail) =>
      origin === currentRows ? push(level, tag, message, detail) : undefined]));
  }

  function push(level, tag, message, detail) {
    const entry = {
      t: stamp(options.now ? options.now() : new Date()),
      level,
      tag: redact(tag || 'general'),
      message: redact(message),
    };
    if (detail !== undefined && detail !== null) {
      entry.detail = deepRedact(detail);
    }
    currentRows?.add(entry);
    buffer.push(entry);
    if (buffer.length > capacity) buffer.splice(0, buffer.length - capacity);
    if (sink) { try { sink(entry); } catch { /* ignore */ } }
    return entry;
  }

  return {
    setSink(fn) { sink = fn; },
    debug: (tag, msg, d) => push('debug', tag, msg, d),
    info: (tag, msg, d) => push('info', tag, msg, d),
    warn: (tag, msg, d) => push('warn', tag, msg, d),
    error: (tag, msg, d) => push('error', tag, msg, d),
    beginScope, inScope, forScope,
    entries: () => buffer.slice(),
    scopedEntries: () => buffer.filter(inScope),
    recent: (n = 50) => buffer.slice(-n),
    countByLevel: () => buffer.reduce((acc, e) => { acc[e.level] = (acc[e.level] || 0) + 1; return acc; }, {}),
    clear: () => { buffer.length = 0; beginScope(); },
    exportPayload: (extra = {}) => ({
      exportedAt: new Date().toISOString(),
      app: 'world-engine',
      ...extra,
      entries: buffer.map(e => ({ ...e })),
    }),
  };
}

/** 供 index.js 使用：全局单例 + 内存环形 + 落盘节流 */
export const logger = createLogger({ capacity: 500 });
