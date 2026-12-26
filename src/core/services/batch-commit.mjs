// One instance per operation. Only the short, synchronous publish() may
// mutate live state. Neither the user interface nor the transport runs in it.
export function batchReceiver({ operation, valid, fence, publish }) {
  const receipts = new Map();
  let closed = false, busy = false, last = -1;
  const reject = (index, reason) => Object.freeze({ operation, index, accepted:false, reason });
  return ({ index, state, batch }) => {
    if (receipts.has(index)) return receipts.get(index);
    if (closed || busy || !Number.isInteger(index) || index <= last) {
      return Promise.resolve(reject(index, 'rejected'));
    }
    busy = true;
    last = index;
    const range = Object.freeze([...(batch?.floors || [])]);
    const result = Promise.resolve().then(async () => {
      if (!valid()) return reject(index, 'stale');
      return fence(head => {
        if (!valid()) return reject(index, 'stale');
        try {
          const revision = publish(state, head);
          if (!Number.isSafeInteger(revision) || revision < 1) return reject(index, 'rejected');
          return Object.freeze({ operation, index, accepted:true, revision, range, storage:'memory' });
        } catch { return reject(index, 'rejected'); }
      });
    }).catch(() => reject(index, 'origin')).then(receipt => {
      busy = false;
      if (!receipt?.accepted) closed = true;
      return receipt;
    });
    receipts.set(index, result);
    return result;
  };
}
