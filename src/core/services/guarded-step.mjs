// No writes or retries here. The owner checks again in its synchronous publish.
function current(valid) {
  try { return valid() === true; } catch { return false; }
}
export async function runGuardedStep({ valid, work, commit, notify }) {
  const stale = { status:'stale' };
  if (!current(valid)) return stale;
  let value;
  try {
    const r = await work();
    if (!current(valid)) return stale;
    if (r && Object.hasOwn(r,'skipped') && !Object.hasOwn(r,'ok') &&
        typeof r.skipped === 'string' && r.skipped.trim()) {
      return { status:'skipped', reason:r.skipped };
    }
    if (!r || !Object.hasOwn(r,'ok') || r.ok !== true || Object.hasOwn(r,'skipped') ||
        !Object.hasOwn(r,'value') || (value = r.value) === undefined) return { status:'failed' };
  } catch { return current(valid) ? { status:'failed' } : stale; }
  if (!current(valid)) return stale;
  let receipt, revision;
  try {
    receipt = await commit(value);
    if (!receipt || !Object.hasOwn(receipt,'accepted') || receipt.accepted !== true ||
        !Object.hasOwn(receipt,'revision') || !Number.isSafeInteger(revision=receipt.revision) ||
        revision < 1) throw Error('rejected');
  } catch { return current(valid) ? { status:'rejected' } : stale; }
  // Only the scalar confirmation crosses into a view. A successful write
  // can invalidate its own prior version. Do not check the old lease here.
  if (notify) {
    const view = Object.freeze({ status:'accepted', receipt:Object.freeze({ accepted:true, revision }) });
    try { Promise.resolve(notify(view)).catch(() => {}); } catch { /* display only */ }
  }
  return { status:'accepted', receipt };
}
