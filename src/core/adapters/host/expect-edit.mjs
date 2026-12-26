// Host adapter for Stage 02 "世界期望" editing & sorting (CAT-08302-04).
// Strict layering: contracts and in-memory host identity only.
// Never mutates livingPrefs, graph state, or chat; never calls saveMetadata.
import { EXPECT_STORE_KEY } from '../../contracts/expect-edit.mjs';
import { captureVisit } from './visit.mjs';

const CHAT_KEY = 'world_engine_v1';

function isPlainObject(v) {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function readOwnDataProp(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined;
  const desc = Object.getOwnPropertyDescriptor(obj, key);
  if (!desc || !Object.hasOwn(desc, 'value')) return undefined;
  return desc.value;
}

function readCharAvatar(ctx) {
  if (!ctx || !Array.isArray(ctx.characters) || ctx.characterId == null) return null;
  const ch = ctx.characters[ctx.characterId];
  return ch && typeof ch === 'object' ? (ch.avatar ?? null) : null;
}

export function createExpectEditHost({
  normalizeExpectStore,
  context,
  bootValid,
  previewing,
  inspectRoute,
  runSort,
  publish,
  onChanged,
}) {
  const readExpectations = () => {
    const ctx = context();
    const md = ctx?.chatMetadata;
    const store = isPlainObject(md) ? readOwnDataProp(md, CHAT_KEY) : null;
    const raw = isPlainObject(store) ? readOwnDataProp(store, EXPECT_STORE_KEY) : null;
    return normalizeExpectStore(raw);
  };

  const captureScope = gen => {
    const ctx = context();
    if (!ctx || !isPlainObject(ctx.chatMetadata) || !Array.isArray(ctx.chat)) return null;
    const store = readOwnDataProp(ctx.chatMetadata, CHAT_KEY);
    if (store !== undefined && !isPlainObject(store)) return null;
    const current = normalizeExpectStore(isPlainObject(store) ? readOwnDataProp(store, EXPECT_STORE_KEY) : null);
    return {
      gen,
      matches: captureVisit(ctx),
      owner: store,
      baseItems: current.items,
      chatMetadata: ctx.chatMetadata,
      chat: ctx.chat,
      chatId: ctx.chatId ?? null,
      characterId: ctx.characterId ?? null,
      groupId: ctx.groupId ?? null,
      charAvatar: readCharAvatar(ctx),
      accountStorage: ctx.accountStorage ?? null,
      baseRev: current.rev,
    };
  };

  const isCurrentVisit = (token, ctx = context()) => {
    if (!token || !ctx || !token.matches?.(ctx) ||
        readOwnDataProp(ctx.chatMetadata, CHAT_KEY) !== token.owner) return false;
    return (
      (ctx.chatMetadata ?? null) === token.chatMetadata &&
      (ctx.chat ?? null) === token.chat &&
      (ctx.chatId ?? null) === token.chatId &&
      (ctx.characterId ?? null) === token.characterId &&
      (ctx.groupId ?? null) === token.groupId &&
      readCharAvatar(ctx) === token.charAvatar &&
      (ctx.accountStorage ?? null) === token.accountStorage
    );
  };

  const isSameScope = (token, ctx = context()) => {
    try {
      return !!bootValid?.() && !previewing?.() && isCurrentVisit(token, ctx);
    } catch {
      return false;
    }
  };

  const publishExpectations = (token, nextStore) => {
    const ctx = context();
    if (!isSameScope(token, ctx)) return false;
    const md = ctx?.chatMetadata;
    if (!isPlainObject(md)) return false;
    let owner = readOwnDataProp(md, CHAT_KEY);
    const changes = [];
    if (!isPlainObject(owner)) {
      if (owner !== undefined) return false;
      owner = { state: null, lastGraph: null, summary: '', simLastTurn: -1, simLastScene: '', [EXPECT_STORE_KEY]: nextStore };
      changes.push([md, CHAT_KEY, owner]);
    } else {
      const live = normalizeExpectStore(readOwnDataProp(owner, EXPECT_STORE_KEY));
      if (live.rev !== token.baseRev || JSON.stringify(live.items) !== JSON.stringify(token.baseItems)) return false;
      changes.push([owner, EXPECT_STORE_KEY, nextStore]);
    }
    const ok = Boolean(publish?.(changes, owner));
    if (ok) {
      try { onChanged?.(nextStore); } catch { /* ignore */ }
    }
    return ok;
  };

  return {
    readExpectations,
    captureScope,
    isCurrentVisit,
    isSameScope,
    inspectRoute: (channel, prompt) => inspectRoute?.(channel, prompt) || null,
    runSort: args => runSort?.(args),
    publishExpectations,
  };
}
