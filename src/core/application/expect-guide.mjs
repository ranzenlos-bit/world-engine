// Application wrapper for Stage 03 local candidate selection (CAT-08302-04).
// Depends ONLY on contracts & domain. Enforces strict subset invariant.
import { GUIDE_MODES } from '../contracts/expect-guide.mjs';
import { selectGuidedLines } from '../domain/expect-guide.mjs';

export function createExpectGuide({ host }) {
  function apply(candidates, context = {}) {
    if (!Array.isArray(candidates) || !candidates.length) return candidates;
    const snap = host.readGuideContext?.();
    if (!snap?.expectations?.items?.length) return candidates;

    const result = selectGuidedLines(candidates, snap.expectations, snap.progress, {
      protectedNames: context.protectedList ?? snap.protectedNames ?? [],
      protectionActive: context.protectionActive ?? snap.protectionActive ?? true,
    });

    // Hard safety net: verify every returned line is an exact member of original candidates.
    const allowed = new Set(candidates);
    return result.lines.filter(line => allowed.has(line));
  }

  return {
    mode: GUIDE_MODES.LOCAL_ONLY,
    apply,
  };
}
