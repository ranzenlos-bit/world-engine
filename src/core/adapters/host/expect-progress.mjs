// Host adapter for Stage 04 "世界期望" progress tracking (CAT-08302-04-R1).
// Strictly read-only: NEVER mutates state, chat, expectations, or calls save APIs.
// Depends ONLY on contracts. Zero UI imports.
import { PROGRESS_STATUS } from '../../contracts/expect-progress.mjs';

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

export function createExpectProgressHost({ context, readWorld, readKnowledge, readPlayerInfo }) {
  function readProgressInput() {
    const ctx = context();
    const md = isPlainObject(ctx?.chatMetadata) ? ctx.chatMetadata : null;
    const store = md ? readOwnDataProp(md, CHAT_KEY) : null;
    const expectations = isPlainObject(store) ? readOwnDataProp(store, 'expectations') : null;
    const state = isPlainObject(store) ? readOwnDataProp(store, 'state') : null;
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const floor = chat.length ? chat.length - 1 : 0;
    const branchKey = String(readOwnDataProp(md, 'integrity') || ctx?.chatId || '');
    const editions = isPlainObject(store) ? readOwnDataProp(store, 'storyEditions') : null;
    const mutedFloors = new Set();
    if (isPlainObject(editions)) {
      for (const [k, page] of Object.entries(editions)) {
        const fl = Number(k);
        if (Number.isSafeInteger(fl) && (page?.ignore === true || page?.muted === true)) {
          mutedFloors.add(fl);
        }
      }
    }
    let world = null;
    try { world = readWorld?.(ctx, state) || null; } catch { world = null; }
    let playerInfo = null;
    try { playerInfo = readPlayerInfo?.(ctx, state) || null; } catch { playerInfo = null; }
    let knowledge = null;
    try { knowledge = state ? (readKnowledge?.(state, floor) || null) : null; } catch { knowledge = null; }

    return {
      expectations: isPlainObject(expectations) ? expectations : null,
      state: isPlainObject(state) ? state : null,
      floor,
      world,
      branchKey,
      mutedFloors,
      userName: playerInfo?.userName || (typeof ctx?.name1 === 'string' ? ctx.name1 : ''),
      playerActorId: playerInfo?.playerActorId || null,
      otherActorNames: Array.isArray(playerInfo?.otherActorNames) ? playerInfo.otherActorNames : [],
      knowledge,
      statusConst: PROGRESS_STATUS,
    };
  }

  return { readProgressInput };
}
