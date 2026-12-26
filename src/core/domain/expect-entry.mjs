import {RECEIPT_VERSION,MAX_RECEIPTS,isValidChatIdentity} from '../contracts/expect-entry.mjs';
export {RECEIPT_STORAGE_KEY,RECEIPT_VERSION,MAX_RECEIPTS,isValidChatIdentity} from '../contracts/expect-entry.mjs';

/**
 * Parses a persisted account-scoped receipt store string conservatively.
 * Returns `{ ok: true, ids }` for empty/valid stores, or `{ ok: false, reason: 'corrupt' }`
 * for malformed, wrong-version, unexpected-key, or invalid-element payloads.
 */
export function parseReceiptStore(raw) {
  if (raw === null) {
    return { ok: true, ids: [] };
  }
  if (typeof raw !== 'string' || raw.length > MAX_RECEIPTS * 64) {
    return { ok: false, reason: 'corrupt' };
  }
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'corrupt' };
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, reason: 'corrupt' };
  }
  const keys = Object.keys(obj);
  if (keys.length !== 2 || !keys.includes('v') || !keys.includes('ids')) {
    return { ok: false, reason: 'corrupt' };
  }
  if (obj.v !== RECEIPT_VERSION || !Array.isArray(obj.ids) || obj.ids.length > MAX_RECEIPTS) {
    return { ok: false, reason: 'corrupt' };
  }
  const seen = new Set();
  const ids = [];
  for (const item of obj.ids) {
    if (!isValidChatIdentity(item)) {
      return { ok: false, reason: 'corrupt' };
    }
    if (!seen.has(item)) {
      seen.add(item);
      ids.push(item);
    }
  }

  return { ok: true, ids };
}

/**
 * Serializes ONLY `{ v: 1, ids: string[] }` with bounded deduplicated opaque IDs.
 * Never embeds names, account IDs, chat text, or preference objects.
 */
export function serializeReceiptStore(existingIds, nextId) {
  if (!isValidChatIdentity(nextId)) {
    throw new Error('invalid-identity');
  }
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(existingIds) ? existingIds : []) {
    if (!isValidChatIdentity(item) || item === nextId || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  out.push(nextId);
  if (out.length > MAX_RECEIPTS) throw new Error('receipt-capacity');
  return JSON.stringify({ v: RECEIPT_VERSION, ids: out });
}

/**
 * Determines whether the current snapshot is eligible for an active notice,
 * should stay panel-only, or should be skipped silently without consuming anything.
 */
export function assessEligibility(snapshot) {
  if (!snapshot?.bootValid) return { mode: 'skip', reason: 'stale-boot' };
  if (!snapshot.engineEnabled) return { mode: 'skip', reason: 'disabled' };
  if (snapshot.previewing) return { mode: 'skip', reason: 'preview' };
  if (snapshot.generating) return { mode: 'skip', reason: 'generating' };
  if (snapshot.pageHidden) return { mode: 'skip', reason: 'hidden' };
  if (!snapshot.hasUsableChat) return { mode: 'skip', reason: 'no-chat' };
  if (!snapshot.identityValid) return { mode: 'panel-only', reason: 'no-identity' };
  if (!snapshot.hasAccountStorage) return { mode: 'panel-only', reason: 'no-storage' };
  return { mode: 'eligible', identity: snapshot.identity };
}

/**
 * Produces a strictly read-only summary of existing per-chat protection settings.
 * Never mutates or populates defaults on `livingPrefs`.
 */
export function summarizeProtectionReadOnly(livingPrefs) {
  if (!livingPrefs || typeof livingPrefs !== 'object' || Array.isArray(livingPrefs)) {
    return '本档暂未保存额外保护设置（可留空，或前往规则区按需配置）。';
  }
  const bits = [];
  if (typeof livingPrefs.protect === 'boolean') {
    bits.push(livingPrefs.protect ? '玩家感情保护：开启' : '玩家感情保护：关闭');
  }
  if (typeof livingPrefs.protected === 'string' && livingPrefs.protected.trim()) {
    bits.push(`私下关注名单：${livingPrefs.protected.trim()}`);
  }
  if (typeof livingPrefs.preserve === 'string' && livingPrefs.preserve.trim()) {
    bits.push(`后台保护对象：${livingPrefs.preserve.trim()}`);
  }
  if (typeof livingPrefs.allowDeath === 'boolean') {
    bits.push(livingPrefs.allowDeath ? '允许重要死亡（有证据时）：开启' : '允许重要死亡：关闭');
  }
  if (typeof livingPrefs.romance === 'boolean') {
    bits.push(livingPrefs.romance ? 'NPC 自主恋爱：开启' : 'NPC 自主恋爱：关闭');
  }
  if (typeof livingPrefs.mutable === 'boolean') {
    bits.push(livingPrefs.mutable ? '允许原作感情变化：开启' : '允许原作感情变化：关闭');
  }
  if (!bits.length) {
    return '本档已有规则对象，但暂未填写保护名单（可留空）。';
  }
  return `当前本档已有保护设置：${bits.join(' ｜ ')}`;
}
