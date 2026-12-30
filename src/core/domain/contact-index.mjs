// Single-choose-lifetime contact lookup index.
// Zero cross-call caching, zero state mutation, zero external dependencies.

const CONTACT_EVIDENCE_RE = /(互相|与.{0,12}通话|回复你|当面|你和|你与|与你|你面前|见到|碰面|握手)/;
const CONTACT_NEGATION_RE = /(听说|提到|想象|没有|如果)/;

function isDirectGrant(g) {
  return g && (g.sourceType === 'ACTOR' || g.sourceType === 'WITNESS');
}



function isValidForegroundFact(f) {
  return f && !f.observationOnly && f.origin !== 'sim' && !f.isFalse && !f.retracted && !f.pendingHistory;
}

export function createContactIndex(state, chat, user, { isParallelFloor, separateAt=()=>false, acceptRecorded=()=>true } = {}) {
  let recordedIds = null;
  let recentLines = null;
  let sharedDirectIds = null;

  function ensureRecorded() {
    recordedIds = new Set();
    const contacts = state?.living?.contacts;
    if (Array.isArray(contacts)) {
      for (const x of contacts) {
        if (x && acceptRecorded(x)) recordedIds.add(x.id);
      }
    }
  }

  function ensureRecentLines() {
    recentLines = [];
    const list = Array.isArray(chat) ? chat.slice(-30) : [];
    for (const m of list) {
      if (!m || m.extra?.is_hidden || m.extra?.world_engine_non_story) continue;
      if (m.is_user || m.is_system) continue;
      if (isParallelFloor && isParallelFloor(m)) continue;
      const lines = String(m.mes || '').split(/[。！？\n]/);
      for (const line of lines) {
        if (CONTACT_EVIDENCE_RE.test(line) && !CONTACT_NEGATION_RE.test(line)) {
          recentLines.push(line);
        }
      }
    }
  }

  function ensureSharedDirect() {
    sharedDirectIds = new Set();
    const actors = Array.isArray(state?.actors) ? state.actors : [];
    const player = actors.find(x => x && x.name === user)?.id;
    if (!player) return;

    const facts = Array.isArray(state?.facts) ? state.facts : [];
    const person=new Map(actors.filter(Boolean).map(a=>[a.id,a]));
    const timeline=new Map();
    const validFactIds = new Set();
    for (const f of facts) {
      if (isValidForegroundFact(f)){validFactIds.add(f.id);timeline.set(f.id,f)}
    }
    if (!validFactIds.size) return;

    const grants = Array.isArray(state?.grants) ? state.grants : [];
    const playerDirectFacts = new Set();
    for (const g of grants) {
      if (isDirectGrant(g) && g.actorId === player && validFactIds.has(g.factId)) {
        playerDirectFacts.add(g.factId);
      }
    }
    if (!playerDirectFacts.size) return;

    for (const g of grants) {
      if (isDirectGrant(g) && playerDirectFacts.has(g.factId) &&
          !separateAt(timeline.get(g.factId),person.get(player),person.get(g.actorId))) {
        sharedDirectIds.add(g.actorId);
      }
    }
  }

  return {
    has(a) {
      if (!a) return false;
      if (!recordedIds) ensureRecorded();
      if (recordedIds.has(a.id)) return true;
      // Older saves do not carry contacts. Only use foreground evidence.
      if (a.lastSeenFloor === 0 && !a.fromWorldbook && !a.fromTable && !a.fromLlm && a.goal) return true;
      if (!recentLines) ensureRecentLines();
      if (recentLines.length && recentLines.some(line => line.includes(a.name))) return true;
      if (!sharedDirectIds) ensureSharedDirect();
      return sharedDirectIds.has(a.id);
    },
  };
}
