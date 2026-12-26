function unknownResult() {
  return { mode: 'unknown', refs: [], personal: [] };
}

function isPlainObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isToken(value) {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
}

function isNonNegSafeInt(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isValidQuery(query) {
  return (
    isPlainObject(query) &&
    Object.hasOwn(query, 'branch') && isToken(query.branch) &&
    Object.hasOwn(query, 'world') && isToken(query.world) &&
    Object.hasOwn(query, 'place') && isToken(query.place) &&
    Object.hasOwn(query, 'topic') && isToken(query.topic) &&
    Object.hasOwn(query, 'aspect') && isToken(query.aspect) &&
    Object.hasOwn(query, 'terms') && isToken(query.terms) &&
    Object.hasOwn(query, 'actor') && isToken(query.actor) &&
    Object.hasOwn(query, 'day') && isNonNegSafeInt(query.day) &&
    Object.hasOwn(query, 'coverage') && (query.coverage === 'complete' || query.coverage === 'partial')
  );
}

function inspectKnownBy(list, actor) {
  if (!Array.isArray(list)) {
    return null;
  }
  let knows = false;
  for (let i = 0; i < list.length; i += 1) {
    if (!Object.hasOwn(list, i)) {
      return null;
    }
    const item = list[i];
    if (!isToken(item)) {
      return null;
    }
    if (item === actor) {
      knows = true;
    }
  }
  return knows;
}

export function selectReferences(query, rows) {
  if (!isValidQuery(query) || !Array.isArray(rows)) {
    return unknownResult();
  }

  const seenIds = new Set();
  const dupIds = new Set();
  for (let i = 0; i < rows.length; i += 1) {
    if (!Object.hasOwn(rows, i)) {
      continue;
    }
    const row = rows[i];
    if (!isPlainObject(row) || !Object.hasOwn(row, 'id') || !isToken(row.id)) {
      continue;
    }
    if (seenIds.has(row.id)) {
      dupIds.add(row.id);
    } else {
      seenIds.add(row.id);
    }
  }

  const ruleIds = [];
  const historyIds = [];
  const guessIds = [];
  const personalIds = [];

  for (let i = 0; i < rows.length; i += 1) {
    if (!Object.hasOwn(rows, i)) {
      continue;
    }
    const row = rows[i];
    if (!isPlainObject(row)) {
      continue;
    }
    if (!Object.hasOwn(row, 'id') || !Object.hasOwn(row, 'origin')) {
      continue;
    }
    const { id, origin } = row;
    if (!isToken(id) || !isToken(origin) || id !== origin || dupIds.has(id)) {
      continue;
    }

    if (
      !Object.hasOwn(row, 'branch') || row.branch !== query.branch ||
      !Object.hasOwn(row, 'world') || row.world !== query.world ||
      !Object.hasOwn(row, 'place') || row.place !== query.place ||
      !Object.hasOwn(row, 'topic') || row.topic !== query.topic ||
      !Object.hasOwn(row, 'aspect') || row.aspect !== query.aspect ||
      !Object.hasOwn(row, 'terms') || row.terms !== query.terms
    ) {
      continue;
    }

    if (!Object.hasOwn(row, 'day') || !isNonNegSafeInt(row.day) || row.day > query.day) {
      continue;
    }
    if (Object.hasOwn(row, 'until') && row.until !== undefined) {
      if (!isNonNegSafeInt(row.until) || row.until < row.day || query.day > row.until) {
        continue;
      }
    }

    if (!Object.hasOwn(row, 'privateFor')) {
      continue;
    }
    if (row.privateFor !== null && row.privateFor !== query.actor) {
      continue;
    }

    if (!Object.hasOwn(row, 'knownBy')) {
      continue;
    }
    const actorKnows = inspectKnownBy(row.knownBy, query.actor);
    if (actorKnows === null) {
      continue;
    }

    if (!Object.hasOwn(row, 'kind') || !Object.hasOwn(row, 'status')) {
      continue;
    }

    if (row.kind === 'rule') {
      if (row.status === 'verified' && Object.hasOwn(row, 'active') && row.active === true) {
        ruleIds.push(id);
        if (actorKnows) {
          personalIds.push(id);
        }
      }
    } else if (row.kind === 'history') {
      if (row.status === 'verified') {
        historyIds.push(id);
        if (actorKnows) {
          personalIds.push(id);
        }
      }
    } else if (row.kind === 'guess') {
      if (row.status === 'tentative' && query.coverage === 'complete') {
        guessIds.push(id);
      }
    }
  }

  let mode = 'unknown';
  let refs = [];
  if (ruleIds.length > 0) {
    mode = 'rule';
    refs = ruleIds.sort();
  } else if (historyIds.length > 0) {
    mode = 'reference';
    refs = historyIds.sort();
  } else if (guessIds.length > 0) {
    mode = 'tentative';
    refs = guessIds.sort();
  }

  personalIds.sort();

  return {
    mode,
    refs,
    personal: personalIds,
  };
}
