// Host adapter for D2 per-operation trace lifecycle.
// Strict layering: ZERO imports from domain, application, or ui layers.
// Pure in-memory read-only snapshot helpers: zero persistence, zero model calls, zero getter invocation.
import { captureVisit } from './visit.mjs';
function safeOwn(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined;
  try {
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (!desc || typeof desc.get === 'function' || typeof desc.set === 'function') return undefined;
    return desc.value;
  } catch {
    return undefined;
  }
}

export function createDiagTraceHost({ context, getEpoch, readSettings }) {
  const safeCall = (fn, fb) => {
    try {
      return typeof fn === 'function' ? fn() : fb;
    } catch {
      return fb;
    }
  };

  function captureScope() {
    return Object.freeze({
      matches: captureVisit(safeCall(context, null)),
      epoch: safeCall(getEpoch, 0),
    });
  }

  // A revision ends write access to a ticket, but stays in the same chat visit.
  function isSameVisit(token) {
    const ctx = safeCall(context, null);
    return !!ctx && token?.matches?.(ctx) === true;
  }

  function isSameScope(token) {
    return isSameVisit(token) && safeCall(getEpoch, 0) === token.epoch;
  }

  function readSafeConfig() {
    const s = safeCall(readSettings, null);
    if (!s || typeof s !== 'object') return {};
    return {
      interceptorEnabled: safeOwn(s, 'interceptorEnabled'),
      apply: safeOwn(s, 'apply'),
      autoGraph: safeOwn(s, 'autoGraph'),
      simEnabled: safeOwn(s, 'simEnabled'),
      oocMode: safeOwn(s, 'oocMode'),
    };
  }

  return {
    captureScope,
    isSameVisit,
    isSameScope,
    readSafeConfig,
  };
}
