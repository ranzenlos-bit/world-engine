// Application coordinator & exact-content cached reader for Stage 04 progress tracking (CAT-08302-04-R1).
// Depends ONLY on contracts & domain. Zero browser, DOM, host, or save-layer globals.
import { deriveExpectProgress } from '../domain/expect-progress.mjs';

function hashStr(h, str) {
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h;
}

export function createExpectProgress({ host }) {
  let cache = new WeakMap();
  let scanCount = 0;

  // Deterministic full content + metadata fingerprint across all facts & expectation items.
  // Immediately invalidates on same-id / same-floor / same-count in-place replacement,
  // retraction, isFalse, pendingHistory, isSecret, supersedesFactId, branch, or world change.
  function buildFullSig(snap) {
    let h = 2166136261;
    h = hashStr(h, snap.branchKey);
    h = hashStr(h, '|');
    h = hashStr(h, snap.world);
    h = hashStr(h, '|');
    h = hashStr(h, snap.floor);
    h = hashStr(h, '|');
    h = hashStr(h, snap.playerActorId);
    h = hashStr(h, '|');
    h = hashStr(h, snap.userName);
    h = hashStr(h, JSON.stringify([snap.otherActorNames, snap.playerActorId ? null : snap.state?.actors?.map(a => a?.name)]));
    h = hashStr(h, '|');
    h = hashStr(h, snap.expectations?.rev);
    for (const item of snap.expectations?.items || []) {
      h = hashStr(h, `~${item.id}:${item.kind}:${item.text}`);
    }
    if (snap.mutedFloors?.size) {
      h = hashStr(h, '|m:');
      h = hashStr(h, [...snap.mutedFloors].sort((a, b) => a - b).join(','));
    }
    const facts = Array.isArray(snap.state?.facts) ? snap.state.facts : [];
    h = hashStr(h, `|f:${facts.length}`);
    for (const f of facts) {
      if (!f) { h = hashStr(h, '|_'); continue; }
      h = hashStr(h, `|${f.id}\x00${f.floor}\x00${f.world}\x00${f.retracted ? 1 : 0}${f.isFalse ? 1 : 0}${f.pendingHistory ? 1 : 0}${f.isSecret ? 1 : 0}\x00${f.supersedesFactId || ''}\x00${f.content || ''}`);
    }
    const grants = Array.isArray(snap.state?.grants) ? snap.state.grants : [];
    h = hashStr(h, `|g:${grants.length}`);
    for (const g of grants) {
      if (!g) continue;
      h = hashStr(h, `|${g.actorId}:${g.factId}:${g.sourceType}:${g.knownAtFloor ?? ''}`);
    }
    return (h >>> 0).toString(36) + ':' + facts.length + ':' + grants.length;
  }

  function read(extraOpts = {}) {
    const snap = host.readProgressInput();
    if (!snap?.expectations?.items?.length) {
      return { branchKey: snap?.branchKey || '', rev: snap?.expectations?.rev || 0, byId: {}, recheckedIds: [], validFactCount: 0 };
    }
    const keyObj = snap.state && typeof snap.state === 'object' ? snap.state : null;
    // Compare the actual visibility bits separately. Grant IDs and counts do
    // not reflect corrections, skill changes, or a newly partial witness.
    const canConfirm = snap.knowledge?.canConfirmOriginal;
    const hasExplicitOverrides = Object.keys(extraOpts).length > 0 || (
      !canConfirm && (snap.state?.grants?.length || snap.state?.facts?.some(f => f?.isSecret || f?.requiresAbilities?.length))
    );
    const visibility = !hasExplicitOverrides && canConfirm
      ? (snap.state.facts || []).map(f => f && canConfirm(snap.playerActorId, f.id) ? '1' : '0').join('')
      : '';
    const sig = !hasExplicitOverrides ? buildFullSig(snap) : '';

    if (keyObj && !hasExplicitOverrides) {
      const hit = cache.get(keyObj);
      if (hit && hit.sig === sig && hit.visibility === visibility) {
        return hit.result;
      }
    }

    scanCount++;
    const result = deriveExpectProgress(snap.expectations, snap.state, {
      floor: snap.floor,
      world: snap.world,
      branchKey: snap.branchKey,
      mutedFloors: snap.mutedFloors,
      userName: snap.userName,
      playerActorId: snap.playerActorId,
      otherActorNames: snap.otherActorNames,
      knowledge: snap.knowledge,
      ...extraOpts,
    });

    if (keyObj && !hasExplicitOverrides) {
      cache.set(keyObj, { sig, visibility, result });
    }
    return result;
  }

  function invalidate() {
    cache = new WeakMap();
  }

  return {
    read,
    invalidate,
    getScanCount: () => scanCount,
  };
}
