// Pure synchronous actor retention planner (contract v1).
// Zero imports, zero I/O, zero global mutable state, zero cross-call caching.

const VALID_ORIGINS = new Set([
  'existing',
  'admitted',
  'temporary',
  'uncertain',
]);

const VALID_KINDS = new Set([
  'fact',
  'knowledge',
  'task',
  'protection',
  'cause',
  'position',
  'message',
  'identity',
  'review',
  'history',
]);

function fail() {
  return { ok: false, rows: [] };
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasExactBatchKeys(obj) {
  if (Object.getOwnPropertySymbols(obj).length !== 0) return false;
  const keys = Object.getOwnPropertyNames(obj);
  return keys.length === 3
    && Object.hasOwn(obj, 'complete')
    && Object.hasOwn(obj, 'candidates')
    && Object.hasOwn(obj, 'refs');
}

function hasExactTwoKeys(obj, first, second) {
  if (Object.getOwnPropertySymbols(obj).length !== 0) return false;
  const keys = Object.getOwnPropertyNames(obj);
  return keys.length === 2
    && Object.hasOwn(obj, first)
    && Object.hasOwn(obj, second);
}

function isValidKey(value) {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
}

export function planRetention(batch) {
  try {
    if (!isPlainObject(batch) || !hasExactBatchKeys(batch)) {
      return fail();
    }

    const complete = batch.complete;
    const candidates = batch.candidates;
    const refs = batch.refs;

    if (complete !== true || !Array.isArray(candidates) || !Array.isArray(refs)) {
      return fail();
    }

    const candidateCount = candidates.length;
    const candidateKeys = new Set();
    const parsedCandidates = new Array(candidateCount);

    for (let i = 0; i < candidateCount; i++) {
      if (!Object.hasOwn(candidates, i)) return fail();
      const item = candidates[i];
      if (!isPlainObject(item) || !hasExactTwoKeys(item, 'key', 'origin')) {
        return fail();
      }
      const key = item.key;
      const origin = item.origin;
      if (!isValidKey(key) || !VALID_ORIGINS.has(origin) || candidateKeys.has(key)) {
        return fail();
      }
      candidateKeys.add(key);
      parsedCandidates[i] = { key, origin };
    }

    const refKindsByKey = new Map();
    const refCount = refs.length;

    for (let i = 0; i < refCount; i++) {
      if (!Object.hasOwn(refs, i)) return fail();
      const ref = refs[i];
      if (!isPlainObject(ref) || !hasExactTwoKeys(ref, 'key', 'kind')) {
        return fail();
      }
      const key = ref.key;
      const kind = ref.kind;
      if (!isValidKey(key) || !VALID_KINDS.has(kind)) {
        return fail();
      }
      if (!candidateKeys.has(key)) continue;

      let kindSet = refKindsByKey.get(key);
      if (!kindSet) {
        kindSet = new Set();
        refKindsByKey.set(key, kindSet);
      }
      kindSet.add(kind);
    }

    const rows = new Array(candidateCount);
    for (let i = 0; i < candidateCount; i++) {
      const { key, origin } = parsedCandidates[i];
      const kindSet = refKindsByKey.get(key);
      const reasons = kindSet ? Array.from(kindSet).sort() : [];
      let decision;
      if (origin === 'uncertain') {
        decision = 'hold';
      } else if (origin === 'existing' || origin === 'admitted') {
        decision = 'keep';
      } else {
        decision = reasons.length > 0 ? 'keep' : 'release';
      }
      rows[i] = { key, decision, reasons };
    }

    return { ok: true, rows };
  } catch {
    return fail();
  }
}
