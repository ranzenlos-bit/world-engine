const textEncoder = new TextEncoder();

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isToken(value) {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
}

function isNonNegSafeInt(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function planPreview(rows, limit) {
  if (!Array.isArray(rows)) {
    throw new TypeError('Invalid rows: expected an array');
  }
  if (!isNonNegSafeInt(limit)) {
    throw new TypeError('Invalid limit: expected a non-negative safe integer');
  }

  const seenIds = new Set();
  const dupIds = new Set();

  for (let i = 0; i < rows.length; i += 1) {
    if (!Object.hasOwn(rows, i)) {
      continue;
    }
    const row = rows[i];
    if (!isObject(row) || !Object.hasOwn(row, 'id')) {
      continue;
    }
    const id = row.id;
    if (!isToken(id)) {
      continue;
    }
    if (seenIds.has(id)) {
      dupIds.add(id);
    } else {
      seenIds.add(id);
    }
  }

  const eligible = [];
  let blocked = 0;

  for (let i = 0; i < rows.length; i += 1) {
    if (!Object.hasOwn(rows, i)) {
      blocked += 1;
      continue;
    }
    const row = rows[i];
    if (!isObject(row)) {
      blocked += 1;
      continue;
    }
    if (!Object.hasOwn(row, 'id')) {
      blocked += 1;
      continue;
    }
    const id = row.id;
    if (!isToken(id) || dupIds.has(id)) {
      blocked += 1;
      continue;
    }
    if (!Object.hasOwn(row, 'allowed') || row.allowed !== true) {
      blocked += 1;
      continue;
    }
    if (!Object.hasOwn(row, 'rank') || !isNonNegSafeInt(row.rank)) {
      blocked += 1;
      continue;
    }
    const rank = row.rank;
    if (!Object.hasOwn(row, 'text')) {
      blocked += 1;
      continue;
    }
    const text = row.text;
    if (typeof text !== 'string' || text.trim().length === 0 || /[\uD800-\uDFFF]/u.test(text)) {
      blocked += 1;
      continue;
    }

    const byteLength = textEncoder.encode(text).byteLength;
    eligible.push({ id, rank, index: i, bytes: byteLength });
  }

  eligible.sort((a, b) => {
    if (a.rank !== b.rank) {
      return b.rank > a.rank ? 1 : -1;
    }
    return a.index - b.index;
  });

  const ids = [];
  let bytes = 0;
  let omitted = 0;

  for (let i = 0; i < eligible.length; i += 1) {
    const item = eligible[i];
    if (item.bytes <= limit - bytes) {
      ids.push(item.id);
      bytes += item.bytes;
    } else {
      omitted += 1;
    }
  }

  return { ids, blocked, omitted, bytes };
}

export function createTicket() {
  let state = 'init';
  let armedVersion = null;

  function arm(version) {
    if (state !== 'init') {
      return false;
    }
    if (!isToken(version)) {
      state = 'done';
      return false;
    }
    armedVersion = version;
    state = 'armed';
    return true;
  }

  function claim(version) {
    if (state !== 'armed') {
      return false;
    }
    if (!isToken(version) || version !== armedVersion) {
      state = 'done';
      return false;
    }
    state = 'claimed';
    return true;
  }

  function finish(version, ok) {
    if (state !== 'claimed') {
      return false;
    }
    state = 'done';
    return isToken(version) && version === armedVersion && ok === true;
  }

  function cancel() {
    state = 'done';
  }

  return Object.freeze({ arm, claim, finish, cancel });
}
