// src/core/worldfeed.mjs
// 「世界动态」注入块：由我们自己在拦截器里插入，不依赖任何预设占位符。

export const WORLDFEED_MARK = '【世界动态】';
export const WORLDFEED_ID = 'world-engine:world-feed';
const WORLDFEED_GUIDE = '\n（以上是背景信息。正文和平行视角沿用角色卡与当前对话的语言风格，只在有依据时体现相关影响。角色只能使用自己有渠道获得的信息。）';

/** 构造注入文本；summary 为空则返回空串 */
export function buildWorldFeed(summary, options = {}) {
  const s = String(summary || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const limit = Math.max(120, Number(options?.maxChars) || 800);
  const body = s.length > limit ? s.slice(0, limit) + '…' : s;
  return `${WORLDFEED_MARK}${body}${WORLDFEED_GUIDE}`;
}

/**
 * 把世界动态插到最后一条用户输入之前（幂等）。
 * 返回 true 表示有插入/更新。
 */
export function injectWorldFeed(chat, summary) {
  if (!Array.isArray(chat)) return false;
  const text = buildWorldFeed(summary);

  // 先移除旧的
  for (let i = chat.length - 1; i >= 0; i--) {
    const m = chat[i];
    if (m && m.is_system && (m.name === WORLDFEED_ID || String(m.mes || '').startsWith(WORLDFEED_MARK))) {
      chat.splice(i, 1);
    }
  }
  if (!text) return false;

  // 插到最后一条用户输入之前（紧邻当前轮，而非第一楼）
  let insertAt = -1;
  for (let i = chat.length - 1; i >= 0; i--) {
    if (chat[i]?.is_user) { insertAt = i; break; }
  }
  if (insertAt < 0) insertAt = chat.length;
  chat.splice(insertAt, 0, { is_system: true, mes: text, name: WORLDFEED_ID });
  return true;
}

/** 从聊天里读回上一次注入的世界动态（供面板显示） */
export function readWorldFeed(chat) {
  if (!Array.isArray(chat)) return '';
  for (const m of chat) {
    if (m && m.is_system && (m.name === WORLDFEED_ID || String(m.mes || '').startsWith(WORLDFEED_MARK))) {
      let s = String(m.mes || '');
      if (s.startsWith(WORLDFEED_MARK)) s = s.slice(WORLDFEED_MARK.length);
      if (s.endsWith(WORLDFEED_GUIDE)) s = s.slice(0, -WORLDFEED_GUIDE.length);
      return s;
    }
  }
  return '';
}
