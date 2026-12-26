// Host adapter for Stage 03 "世界期望" local candidate selection (CAT-08302-04).
// Strictly read-only: NEVER mutates state, chat, or expectations.
// Depends ONLY on contracts. Zero UI imports.
import { GUIDE_MODES } from '../../contracts/expect-guide.mjs';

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

function splitNames(raw) {
  return String(raw || '')
    .split(/[、,，\n]/u)
    .map(x => x.trim())
    .filter(Boolean);
}

export function createExpectGuideHost({ context, readProgress }) {
  function readGuideContext() {
    const ctx = context();
    const md = isPlainObject(ctx?.chatMetadata) ? ctx.chatMetadata : null;
    const store = md ? readOwnDataProp(md, CHAT_KEY) : null;
    const expectations = isPlainObject(store) ? readOwnDataProp(store, 'expectations') : null;
    if (!isPlainObject(expectations) || !Array.isArray(expectations.items) || !expectations.items.length) {
      return { mode: GUIDE_MODES.LOCAL_ONLY, expectations: null, progress: null, protectedNames: [], protectionActive: true };
    }
    const lp = isPlainObject(store) ? readOwnDataProp(store, 'livingPrefs') : null;
    const protectedNames = isPlainObject(lp)
      ? [...new Set([...splitNames(lp.protected), ...splitNames(lp.preserve)])]
      : [];
    const protectionActive = !(isPlainObject(lp) && lp.protect === false);
    const progress = readProgress?.() || null;
    return {
      mode: GUIDE_MODES.LOCAL_ONLY,
      expectations,
      progress,
      protectedNames,
      protectionActive,
    };
  }

  return { readGuideContext };
}
