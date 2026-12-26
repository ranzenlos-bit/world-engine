function emptyReview() {
  return {
    status: 'review',
    added: [],
    changed: [],
    missing: [],
    uncertain: [],
  };
}

function isPlainObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isValidSource(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function normalizeUid(value) {
  if (typeof value === 'number') {
    if (Number.isSafeInteger(value) && value >= 0) {
      return String(value);
    }
    return null;
  }
  if (typeof value === 'string') {
    return value.trim().length > 0 ? value : null;
  }
  return null;
}

function isValidKeys(value) {
  if (!Array.isArray(value)) {
    return false;
  }
  for (let i = 0; i < value.length; i += 1) {
    if (!Object.hasOwn(value, i) || typeof value[i] !== 'string') {
      return false;
    }
  }
  return true;
}

function isValidRowFields(row) {
  return (
    Object.hasOwn(row, 'title') && typeof row.title === 'string' &&
    Object.hasOwn(row, 'content') && typeof row.content === 'string' &&
    Object.hasOwn(row, 'enabled') && typeof row.enabled === 'boolean' &&
    Object.hasOwn(row, 'constant') && typeof row.constant === 'boolean' &&
    Object.hasOwn(row, 'keys') && isValidKeys(row.keys)
  );
}

function keysEqual(a, b) {
  if (a.length === b.length) {
    let same = true;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) {
        same = false;
        break;
      }
    }
    if (same) {
      return true;
    }
  }
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) {
    return false;
  }
  for (const key of setA) {
    if (!setB.has(key)) {
      return false;
    }
  }
  return true;
}

function isValidSnapshot(snapshot) {
  return (
    isPlainObject(snapshot) &&
    Object.hasOwn(snapshot, 'source') && isValidSource(snapshot.source) &&
    Object.hasOwn(snapshot, 'complete') && snapshot.complete === true &&
    Object.hasOwn(snapshot, 'rows') && Array.isArray(snapshot.rows)
  );
}

function indexSnapshot(rows, uncertainSet) {
  const map = new Map();
  for (let i = 0; i < rows.length; i += 1) {
    if (!Object.hasOwn(rows, i)) {
      return null;
    }
    const row = rows[i];
    if (!isPlainObject(row) || !Object.hasOwn(row, 'uid')) {
      return null;
    }
    const uid = normalizeUid(row.uid);
    if (uid === null) {
      return null;
    }
    if (map.has(uid)) {
      uncertainSet.add(uid);
      continue;
    }
    if (!isValidRowFields(row)) {
      uncertainSet.add(uid);
      map.set(uid, null);
      continue;
    }
    map.set(uid, {
      title: row.title,
      content: row.content,
      enabled: row.enabled,
      constant: row.constant,
      keys: row.keys,
    });
  }
  return map;
}

export function compare(before, after) {
  if (!isValidSnapshot(before) || !isValidSnapshot(after) || before.source !== after.source) {
    return emptyReview();
  }

  const uncertainSet = new Set();
  const beforeMap = indexSnapshot(before.rows, uncertainSet);
  const afterMap = indexSnapshot(after.rows, uncertainSet);
  if (beforeMap === null || afterMap === null) {
    return emptyReview();
  }

  const added = [];
  const changed = [];
  const missing = [];

  for (const [uid, bRow] of beforeMap) {
    if (uncertainSet.has(uid)) {
      continue;
    }
    if (!afterMap.has(uid)) {
      missing.push(uid);
      continue;
    }
    const aRow = afterMap.get(uid);
    if (
      bRow.title !== aRow.title ||
      bRow.content !== aRow.content ||
      bRow.enabled !== aRow.enabled ||
      bRow.constant !== aRow.constant ||
      !keysEqual(bRow.keys, aRow.keys)
    ) {
      changed.push(uid);
    }
  }

  for (const uid of afterMap.keys()) {
    if (uncertainSet.has(uid)) {
      continue;
    }
    if (!beforeMap.has(uid)) {
      added.push(uid);
    }
  }

  const uncertain = Array.from(uncertainSet);

  added.sort();
  changed.sort();
  missing.sort();
  uncertain.sort();

  return {
    status: uncertain.length > 0 ? 'review' : 'ok',
    added,
    changed,
    missing,
    uncertain,
  };
}
