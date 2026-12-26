const MAX_IDENT_LEN = 160;
const MAX_GROUPS = 8;
const MAX_GROUP_ITEMS = 12;

const EVIDENCE_KINDS = new Set(['note', 'hire', 'pay', 'aid']);
const PART_KINDS = new Set(['try', 'idle', 'know', 'hire', 'pay', 'aid']);

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIdent(value) {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= MAX_IDENT_LEN &&
    value.trim() === value
  );
}

function indexEvidence(evidence) {
  const byActor = new Map();

  for (let i = 0; i < evidence.length; i += 1) {
    if (!Object.hasOwn(evidence, i)) {
      continue;
    }
    const row = evidence[i];
    if (!isRecord(row) || !Object.hasOwn(row, 'actor') || !Object.hasOwn(row, 'id')) {
      continue;
    }
    const actor = row.actor;
    const id = row.id;
    if (!isIdent(actor) || !isIdent(id)) {
      continue;
    }

    let actorMap = byActor.get(actor);
    if (!actorMap) {
      actorMap = new Map();
      byActor.set(actor, actorMap);
    }

    if (actorMap.has(id)) {
      actorMap.set(id, null);
      continue;
    }

    if (
      Object.hasOwn(row, 'topic') && isIdent(row.topic) &&
      Object.hasOwn(row, 'kind') && typeof row.kind === 'string' && EVIDENCE_KINDS.has(row.kind) &&
      Object.hasOwn(row, 'live') && row.live === true
    ) {
      actorMap.set(id, { topic: row.topic, kind: row.kind });
    } else {
      actorMap.set(id, null);
    }
  }

  return byActor;
}

function parseGroups(part) {
  if (!Object.hasOwn(part, 'groups') || part.groups === undefined) {
    return [];
  }
  const rawGroups = part.groups;
  if (!Array.isArray(rawGroups) || rawGroups.length > MAX_GROUPS) {
    return null;
  }
  if (rawGroups.length === 0) {
    return [];
  }

  const parsed = new Array(rawGroups.length);
  for (let i = 0; i < rawGroups.length; i += 1) {
    if (!Object.hasOwn(rawGroups, i)) {
      return null;
    }
    const group = rawGroups[i];
    if (!Array.isArray(group) || group.length < 1 || group.length > MAX_GROUP_ITEMS) {
      return null;
    }
    const deduped = new Set();
    for (let j = 0; j < group.length; j += 1) {
      if (!Object.hasOwn(group, j)) {
        return null;
      }
      const refId = group[j];
      if (!isIdent(refId)) {
        return null;
      }
      deduped.add(refId);
    }
    parsed[i] = Array.from(deduped);
  }
  return parsed;
}

function groupsSatisfy(kind, actor, topic, groups, evidenceByActor) {
  const actorMap = evidenceByActor.get(actor);
  if (!actorMap) {
    return false;
  }

  const isPersonal = kind === 'try' || kind === 'idle';

  for (let i = 0; i < groups.length; i += 1) {
    const group = groups[i];
    let groupSupports = isPersonal;

    for (let j = 0; j < group.length; j += 1) {
      const ev = actorMap.get(group[j]);
      if (!ev) {
        return false;
      }
      if (!groupSupports) {
        if (kind === 'know') {
          if (ev.topic === topic) {
            groupSupports = true;
          }
        } else if (ev.topic === topic && ev.kind === kind) {
          groupSupports = true;
        }
      }
    }

    if (!groupSupports) {
      return false;
    }
  }

  return true;
}

function markKeptOnce(keptMap, actor, kind, topic) {
  let byKind = keptMap.get(actor);
  if (!byKind) {
    byKind = new Map();
    keptMap.set(actor, byKind);
  }
  let topics = byKind.get(kind);
  if (!topics) {
    topics = new Set();
    byKind.set(kind, topics);
  }
  if (topics.has(topic)) {
    return false;
  }
  topics.add(topic);
  return true;
}

export function judgeEffects(parts, evidence) {
  if (!Array.isArray(parts) || !Array.isArray(evidence)) {
    throw new TypeError('Invalid arguments: parts and evidence must both be arrays');
  }

  const evidenceByActor = indexEvidence(evidence);
  const results = new Array(parts.length);
  const qualified = new Array(parts.length);

  const hireFirstActor = new Map();
  const conflictedHireTopics = new Set();

  for (let i = 0; i < parts.length; i += 1) {
    if (!Object.hasOwn(parts, i)) {
      results[i] = 'invalid';
      continue;
    }
    const part = parts[i];
    if (!isRecord(part) || !Object.hasOwn(part, 'actor') || !Object.hasOwn(part, 'kind')) {
      results[i] = 'invalid';
      continue;
    }

    const actor = part.actor;
    const kind = part.kind;
    if (!isIdent(actor) || typeof kind !== 'string' || !PART_KINDS.has(kind)) {
      results[i] = 'invalid';
      continue;
    }

    const needsTopic = kind !== 'try' && kind !== 'idle';
    let topic = null;
    if (needsTopic) {
      if (!Object.hasOwn(part, 'topic') || !isIdent(part.topic)) {
        results[i] = 'invalid';
        continue;
      }
      topic = part.topic;
    }

    const groups = parseGroups(part);
    if (groups === null) {
      results[i] = 'invalid';
      continue;
    }

    if (groups.length === 0) {
      if (needsTopic) {
        results[i] = 'hold';
      } else {
        results[i] = 'keep';
      }
      continue;
    }

    if (!groupsSatisfy(kind, actor, topic, groups, evidenceByActor)) {
      results[i] = 'hold';
      continue;
    }

    if (kind === 'hire') {
      const existingActor = hireFirstActor.get(topic);
      if (existingActor === undefined) {
        hireFirstActor.set(topic, actor);
      } else if (existingActor !== actor) {
        conflictedHireTopics.add(topic);
      }
    }

    qualified[i] = { actor, kind, topic };
  }

  const keptResults = new Map();

  for (let i = 0; i < parts.length; i += 1) {
    if (Object.hasOwn(results, i)) {
      continue;
    }
    const item = qualified[i];
    const { actor, kind, topic } = item;

    if (kind === 'try' || kind === 'idle' || kind === 'know') {
      results[i] = 'keep';
      continue;
    }

    if (kind === 'hire' && conflictedHireTopics.has(topic)) {
      results[i] = 'hold';
      continue;
    }

    if (markKeptOnce(keptResults, actor, kind, topic)) {
      results[i] = 'keep';
    } else {
      results[i] = 'hold';
    }
  }

  return results;
}
