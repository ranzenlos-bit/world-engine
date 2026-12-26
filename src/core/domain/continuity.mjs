function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isToken(value) {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
}

function isNonNegSafeInt(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function assertValidQuery(query) {
  if (
    !isObject(query) ||
    !Object.hasOwn(query, 'save') || !isToken(query.save) ||
    !Object.hasOwn(query, 'branch') || !isToken(query.branch) ||
    !Object.hasOwn(query, 'world') || !isToken(query.world) ||
    !Object.hasOwn(query, 'day') || !isNonNegSafeInt(query.day)
  ) {
    throw new TypeError('Invalid query: expected own save, branch, world tokens and non-negative safe integer day');
  }
}

export function plan(query, rows) {
  assertValidQuery(query);
  if (!Array.isArray(rows)) {
    throw new TypeError('Invalid rows: expected an array');
  }

  const qSave = query.save;
  const qBranch = query.branch;
  const qWorld = query.world;
  const qDay = query.day;

  const candidates = [];
  const idCounts = new Map();

  for (let i = 0; i < rows.length; i += 1) {
    if (!Object.hasOwn(rows, i)) {
      throw new TypeError(`Invalid row at index ${i}: sparse hole`);
    }
    const row = rows[i];
    if (!isObject(row)) {
      throw new TypeError(`Invalid row at index ${i}: expected an object`);
    }

    if (
      !Object.hasOwn(row, 'save') || !isToken(row.save) ||
      !Object.hasOwn(row, 'branch') || !isToken(row.branch) ||
      !Object.hasOwn(row, 'world') || !isToken(row.world)
    ) {
      throw new TypeError(`Invalid row domain at index ${i}`);
    }

    if (row.save !== qSave || row.branch !== qBranch || row.world !== qWorld) {
      continue;
    }

    if (
      !Object.hasOwn(row, 'id') || !isToken(row.id) ||
      !Object.hasOwn(row, 'topic') || !isToken(row.topic)
    ) {
      throw new TypeError(`Invalid in-domain id or topic at index ${i}`);
    }

    const id = row.id;
    const topic = row.topic;

    const hasState = Object.hasOwn(row, 'state');
    const state = hasState ? row.state : undefined;
    if (state === 'withdrawn' || state === 'inactive') {
      continue;
    }

    const stateOk = state === 'valid' || state === 'missing' || state === 'pending';
    const hasKind = Object.hasOwn(row, 'kind');
    const kind = hasKind ? row.kind : undefined;
    const kindOk = kind === 'rule' || kind === 'history' || kind === 'anchor';

    const valueOk = Object.hasOwn(row, 'value') && isToken(row.value);
    const value = valueOk ? row.value : undefined;

    const dayOk = Object.hasOwn(row, 'day') && isNonNegSafeInt(row.day);
    const day = dayOk ? row.day : undefined;

    const hasUntil = Object.hasOwn(row, 'until') && row.until !== undefined;
    let untilOk = true;
    let until;
    if (hasUntil) {
      until = row.until;
      untilOk = kind === 'rule' && isNonNegSafeInt(until) && dayOk && until >= day;
    }

    if (!stateOk || !kindOk || !valueOk || !dayOk || !untilOk) {
      candidates.push({ id, topic, status: 'hold' });
      idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
      continue;
    }

    if (day > qDay || (hasUntil && qDay > until)) {
      continue;
    }

    if (state === 'missing' || state === 'pending') {
      candidates.push({ id, topic, status: 'hold' });
    } else {
      candidates.push({ id, topic, status: 'valid', kind, value });
    }
    idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
  }

  const holdSet = new Set();
  const reviewSet = new Set();
  const historySet = new Set();
  const validRules = [];
  const topicValue = new Map();

  for (let i = 0; i < candidates.length; i += 1) {
    const item = candidates[i];
    if (idCounts.get(item.id) > 1) {
      holdSet.add(item.id);
      reviewSet.add(item.topic);
      continue;
    }
    if (item.status === 'hold') {
      holdSet.add(item.id);
      reviewSet.add(item.topic);
      continue;
    }

    if (item.kind === 'history') {
      historySet.add(item.id);
    } else {
      if (!topicValue.has(item.topic)) {
        topicValue.set(item.topic, item.value);
      } else if (topicValue.get(item.topic) !== item.value) {
        reviewSet.add(item.topic);
      }
      if (item.kind === 'anchor') {
        historySet.add(item.id);
      } else {
        validRules.push(item);
      }
    }
  }

  const openSet = new Set();
  for (let i = 0; i < validRules.length; i += 1) {
    const rule = validRules[i];
    if (reviewSet.has(rule.topic)) {
      holdSet.add(rule.id);
    } else {
      openSet.add(rule.id);
    }
  }

  return {
    open: Array.from(openSet).sort(),
    hold: Array.from(holdSet).sort(),
    history: Array.from(historySet).sort(),
    review: Array.from(reviewSet).sort(),
  };
}
