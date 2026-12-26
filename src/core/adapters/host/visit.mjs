// A host may reuse its metadata object or chat name during a branch/account switch.
// Compare optional identity signals only in memory. Never invoke getters, log or persist them.
function own(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined;
  try {
    return Object.getOwnPropertyDescriptor(obj, key)?.value;
  } catch {
    return undefined;
  }
}

export function captureVisit(ctx) {
  const meta = own(ctx, 'chatMetadata');
  const integrity = own(meta, 'integrity');
  const storage = own(ctx, 'accountStorage');
  const account = own(ctx, 'accountId');
  const user = own(ctx, 'userId');
  const chatId = own(ctx, 'chatId');
  const group = own(ctx, 'groupId');
  const character = own(ctx, 'characterId');
  return now => own(now, 'chatMetadata') === meta && own(meta, 'integrity') === integrity &&
    own(now, 'accountStorage') === storage && own(now, 'accountId') === account &&
    own(now, 'userId') === user && own(now, 'chatId') === chatId &&
    own(now, 'groupId') === group && own(now, 'characterId') === character;
}
