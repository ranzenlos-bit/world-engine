// A host may reuse its metadata object or chat name during a branch/account switch.
// Read only documented host identity accessors. Never evaluate getters in saved data.
function own(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined;
  try {
    return Object.getOwnPropertyDescriptor(obj, key)?.value;
  } catch {
    return undefined;
  }
}

// Luker implements these four context fields as live getters. Treat a
// failed read as a lost visit, never as two matching undefined values.
function hostIdentity(ctx, key) {
  if (!ctx || typeof ctx !== 'object') return undefined;
  try {
    const desc = Object.getOwnPropertyDescriptor(ctx, key);
    if (!desc) return undefined;
    if ('value' in desc) return desc.value;
    if (desc.get) return desc.get.call(ctx);
  } catch { /* unique sentinel invalidates this snapshot */ }
  return Symbol();
}

export function captureVisit(ctx) {
  const meta = hostIdentity(ctx, 'chatMetadata');
  const integrity = own(meta, 'integrity');
  const storage = own(ctx, 'accountStorage');
  const account = own(ctx, 'accountId');
  const user = own(ctx, 'userId');
  const chatId = hostIdentity(ctx, 'chatId');
  const group = hostIdentity(ctx, 'groupId');
  const character = hostIdentity(ctx, 'characterId');
  return now => hostIdentity(now, 'chatMetadata') === meta && own(meta, 'integrity') === integrity &&
    own(now, 'accountStorage') === storage && own(now, 'accountId') === account &&
    own(now, 'userId') === user && hostIdentity(now, 'chatId') === chatId &&
    hostIdentity(now, 'groupId') === group && hostIdentity(now, 'characterId') === character;
}
