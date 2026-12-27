// Host adapter for one-time "世界期望" entry notice (CAT-08301).
// Strict layering: receipt contract and in-memory host identity only.
// Strictly read-only against chat, chatMetadata, and extensionSettings:
// NEVER calls chatStore(), preferences(), saveMetadata, saveChatConditional,
// saveSettings, localStorage, or any model endpoint.
import {
  RECEIPT_STORAGE_KEY,
  isValidChatIdentity,
} from '../../contracts/expect-entry.mjs';
import { captureVisit } from './visit.mjs';
function readOwnDataProp(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined;
  const desc = Object.getOwnPropertyDescriptor(obj, key);
  if (!desc || !Object.hasOwn(desc, 'value')) return undefined;
  return desc.value;
}

function isPlainObject(val) {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

function readIdentity(ctx) {
  const md = ctx?.chatMetadata;
  if (!isPlainObject(md)) return '';
  const raw = readOwnDataProp(md, 'integrity');
  const forbidden = [ctx?.name1, ctx?.name2, ctx?.chatId];
  return isValidChatIdentity(raw, forbidden) ? raw : '';
}

function isUsableChat(ctx) {
  if (!ctx || !isPlainObject(ctx.chatMetadata) || !Array.isArray(ctx.chat) || !ctx.chat.length) return false;
  if (typeof ctx.chatId !== 'string' || !ctx.chatId.trim()) return false;
  return ctx.groupId != null || (ctx.characterId != null && ctx.characterId !== '');
}

function hasAccountStorage(storage) {
  return Boolean(
    storage &&
    typeof storage === 'object' &&
    typeof storage.getItem === 'function' &&
    typeof storage.setItem === 'function'
  );
}

function readCharAvatar(ctx) {
  if (!ctx || !Array.isArray(ctx.characters) || ctx.characterId == null) return null;
  const ch = ctx.characters[ctx.characterId];
  return ch && typeof ch === 'object' ? (ch.avatar ?? null) : null;
}

export function createExpectHost({
  context,
  bootValid,
  previewing,
  isGenerating,
  getTheme,
  openPanel,
  focusPolicy,
  readEngineEnabled,
}) {
  const checkVisible = () => {
    try {
      if (typeof document === 'undefined') return true;
      return document.visibilityState !== 'hidden';
    } catch {
      return false;
    }
  };

  const checkGenerating = ctx => {
    try {
      if (typeof isGenerating === 'function' && isGenerating(ctx)) return true;
      if (ctx?.isGenerating === true) return true;
      if (typeof ctx?.isGenerating === 'function' && ctx.isGenerating()) return true;
      if (ctx?.streamingProcessor?.isFinished === false) return true;
    } catch { return true; }
    return false;
  };

  const captureToken = gen => {
    const ctx = context();
    return {
      gen,
      matches: captureVisit(ctx),
      chatMetadata: ctx?.chatMetadata ?? null,
      chat: ctx?.chat ?? null,
      chatId: ctx?.chatId ?? null,
      characterId: ctx?.characterId ?? null,
      groupId: ctx?.groupId ?? null,
      charAvatar: readCharAvatar(ctx),
      accountStorage: ctx?.accountStorage ?? null,
      // Session-only scope. Neither field is included in a stored receipt.
      accountId: readOwnDataProp(ctx, 'accountId'),
      userId: readOwnDataProp(ctx, 'userId'),
      identity: readIdentity(ctx),
    };
  };

  const readSnapshot = token => {
    const ctx = context();
    const usable = isUsableChat(ctx);
    const id = token?.identity ?? readIdentity(ctx);
    const storage = token?.accountStorage ?? ctx?.accountStorage ?? null;
    let enabled = false;
    try { enabled = Boolean(readEngineEnabled?.(ctx)); } catch { enabled = false; }
    let isPrev = false;
    try { isPrev = Boolean(previewing?.()); } catch { isPrev = true; }
    let boot = false;
    try { boot = Boolean(bootValid?.()); } catch { boot = false; }
    return {
      bootValid: boot,
      engineEnabled: enabled,
      previewing: isPrev,
      generating: checkGenerating(ctx),
      pageHidden: !checkVisible(),
      hasUsableChat: usable,
      identity: id,
      identityValid: Boolean(id),
      hasAccountStorage: hasAccountStorage(storage),
    };
  };

  const isSameSession = token => {
    if (!token) return false;
    try {
      if (!bootValid?.()) return false;
      if (previewing?.()) return false;
    } catch {
      return false;
    }
    const ctx = context();
    if (!ctx || !checkVisible() || checkGenerating(ctx)) return false;
    try {
      if (!readEngineEnabled?.(ctx)) return false;
    } catch {
      return false;
    }
    return (
      token.matches(ctx) &&
      (ctx.chatMetadata ?? null) === token.chatMetadata &&
      (ctx.chat ?? null) === token.chat &&
      (ctx.chatId ?? null) === token.chatId &&
      (ctx.characterId ?? null) === token.characterId &&
      (ctx.groupId ?? null) === token.groupId &&
      readCharAvatar(ctx) === token.charAvatar &&
      (ctx.accountStorage ?? null) === token.accountStorage &&
      readIdentity(ctx) === token.identity
    );
  };

  const canWriteReceipt = token => {
    if (!token || !hasAccountStorage(token.accountStorage)) return false;
    try {
      const desc = Object.getOwnPropertyDescriptor(token.accountStorage, 'setItem');
      if (desc && Object.hasOwn(desc, 'value') && typeof desc.value !== 'function') return false;
    } catch {
      return false;
    }
    return true;
  };

  const readReceipts = async token => {
    if (!hasAccountStorage(token?.accountStorage) || !isSameSession(token)) {
      throw new Error('storage-unavailable');
    }
    return await token.accountStorage.getItem(RECEIPT_STORAGE_KEY);
  };

  const writeReceipts = async (token, payload) => {
    if (!hasAccountStorage(token?.accountStorage) || !isSameSession(token)) {
      return false;
    }
    const outcome = token.accountStorage.setItem(RECEIPT_STORAGE_KEY, payload);
    const ok = outcome && typeof outcome.then === 'function' ? await outcome : outcome;
    if (ok === false || !isSameSession(token)) return false;
    // Verify asynchronous adapters too. A resolved setter alone does not
    // guarantee the next read can see the receipt, much less a disk write.
    const readback = await token.accountStorage.getItem(RECEIPT_STORAGE_KEY);
    return isSameSession(token) && readback === payload;
  };

  const readProtection = () => {
    const ctx = context();
    const md = ctx?.chatMetadata;
    const store = isPlainObject(md) ? readOwnDataProp(md, 'world_engine_v1') : null;
    const lp = isPlainObject(store) ? readOwnDataProp(store, 'livingPrefs') : null;
    const fields = ['protect','protected','preserve','allowDeath','romance','mutable'];
    return isPlainObject(lp) ? Object.fromEntries(fields.map(k=>[k,readOwnDataProp(lp,k)])) : null;
  };

  return {
    captureToken,
    readSnapshot,
    isSameSession,
    isVisible: checkVisible,
    canWriteReceipt,
    readReceipts,
    writeReceipts,
    readProtection,
    getTheme: () => {
      try { return getTheme?.() || 'classical-ink'; } catch { return 'classical-ink'; }
    },
    openExpectPanel: valid => openPanel?.(valid),
    focusPolicy: valid => focusPolicy?.(valid),
  };
}
