import {preserveArchiveOrigins} from '../domain/memory-time.mjs';
import {originHint} from './operations.mjs';

// Only fixed labels reach the player. Never echo markup, old blocks or a
// host exception in the explanation for a refused command.
const repairHints=new Map([
  ['missingTranslation','计划区缺少独立的译文标签（ta_zh）。请核对当前选稿。'],
  ['multipleTranslations','发现多组译文标签（ta_zh），无法判断哪一段是正文。'],
  ['multipleGraphs','发现多组建图标签（ep_delta），无法确认它们对应哪一稿。'],
  ['missingGraph','没有找到独立、完整的建图块（ep_delta）。'],
  ['repeatedSection','计划区有重复的附属标签，无法确认这些内容是否属于同一稿。'],
  ['unknownSection','计划区有无法识别的标签，暂时无法单独取出译文。'],
  ['planShape','计划区的标签未配对或层级不清，请核对当前选稿。'],
  ['planUnsafe','译文与示例、标记或其他内容混在一起，不能只取出剧情。'],
  ['planEmpty','没有找到可单独核对的译文，请查看当前回复的译文部分。'],
  ['repairBlocks','建图块或显示标签的边界不完整，无法排除旧内容。'],
  ['repairEmpty','排除旧块和非剧情内容后，没有可核对的正文。'],
  ['unseeded','缺少本楼的选稿记录。请等酒馆保存后重新打开聊天，再免费预览。'],
  ['swipe','当前显示的正文与所选稿无法对应，请先确定使用哪一稿。'],
  ['withdrawn','这楼有撤销或保留记录，请先在「单楼建图」核对。'],
  ['pending','选稿、变量或后台写入尚未完成，请等操作结束后再免费预览。'],
  ['parallel','这楼是场外事件，不能作为当前剧情重新提取。'],
  ['changed','本楼正文或选稿与记录不一致，请确认当前稿后再免费预览。'],
  ['confirmed','本楼已有接收依据，不覆盖原记录。'],
  ['done','本楼已有接收依据，不覆盖原记录。'],
  ['size','本楼超出输入上限，不能截断提取。'],
  ['empty','没有可单独核对的剧情正文。'],
]);
function repairRefusal(problem){
  const hint=repairHints.get(problem?.issue)||repairHints.get(problem?.detail)||repairHints.get(problem?.reason);
  return (hint||'无法核实本楼的选稿依据，请先确认当前稿。')+'本次不会发送。';
}


// Application entry point. The panel gets scalar views and opaque intents
// only. A request closes over its own session, never a panel or DOM node.
const idle = Object.freeze({ status:'idle', running:false, operation:0, acceptedBatches:0, callsUsed:0 });
const modes = ['smart','recent','full'];
const fields = ['mode','maxBatches','recentFloors','preferBaiBaiDigest'];
function parameters(input) {
  if (input?.mode==='floors') {
    if (Object.keys(input).some(k=>k!=='floors' && !fields.includes(k)) ||
        typeof input.floors!=='string' || !input.floors.trim() || input.floors.length>512)return null;
    return Object.freeze({mode:'floors',floors:input.floors,preferBaiBaiDigest:false,maxBatches:50});
  }
  if (!input || Object.keys(input).some(k => !fields.includes(k))) return null;
  const { mode, maxBatches, recentFloors, preferBaiBaiDigest } = input;
  if (!modes.includes(mode) || !Number.isInteger(maxBatches) || maxBatches < 1 || maxBatches > 50 ||
      !Number.isInteger(recentFloors) || recentFloors < 10 || recentFloors > 500 ||
      typeof preferBaiBaiDigest !== 'boolean') return null;
  return Object.freeze({ mode, maxBatches, recentFloors, preferBaiBaiDigest });
}

export function createBackfill({ host, receive, run }) {
  const intents = new WeakMap(), tasks = new WeakMap(), observers = new Set();
  const active = new Set();
  let serial = 0, visit = 0;
  const view = () => tasks.get(host.read())?.view || idle;
  function notify() {
    const job = tasks.get(host.read()), snapshot = job?.view || idle;
    const warn = () => {
      if (job && !job.view.displayError) job.view = Object.freeze({ ...job.view, displayError:true });
    };
    for (const fn of [...observers]) {
      if (!observers.has(fn) || view().operation !== snapshot.operation) continue;
      try { Promise.resolve(fn(snapshot)).catch(warn); } catch { warn(); }
    }
  }
  function subscribe(fn) {
    observers.add(fn);
    return () => observers.delete(fn);
  }
  function preview(input) {
    const options = parameters(input);
    if (!options) return null;
    try {
      const { batches, ...summary } = host.forecast(options);
      return Object.freeze(summary);
    } catch { return null; }
  }
  function prepare(input, kind = 'run') {
    if (!['run','reset'].includes(kind)) return null;
    const options = parameters(input);
    if (!options) return null;
    const command = Object.freeze({ kind, operation:++serial });
    let frame;
    try { frame = host.capture(options, kind === 'reset'); }
    catch (e) { frame = { error:e instanceof RangeError && options.mode==='floors' ? 'numbers':'unavailable' }; }
    intents.set(command, { options, frame, owner:host.read(), prior:tasks.get(host.read()), visit });
    return command;
  }
  // Show counts from the exact immutable intent the player can confirm.
  // Do not expose a source row, provider or prompt to the panel.
  function review(command) {
    const item=intents.get(command);
    if(!item||item.options.mode!=='floors'||item.result)return null;
    const {frame}=item;
    if(frame.error)return {error:frame.error};
    const {selected,skipped,plannedBatches}=frame.plan;
    return Object.freeze({selected,skipped,plannedBatches});
  }
  // Mint a separate one-batch command from a reviewed conflict.
  function prepareRepair(preview,floor){
    const stale={error:'原预览已失效，请重新免费预览。'};
    try {
      const source=intents.get(preview);
      if(!Number.isSafeInteger(floor)||floor<1||!source||preview.kind!=='run'||source.result||
         source.options.mode!=='floors'||source.visit!==visit||source.owner!==host.read()||
         source.prior!==tasks.get(source.owner)||source.prior?.view.running||
         !source.frame.plan?.skipped?.some(s=>s.floor===floor&&(s.detail==='held'||s.detail==='scene'))||
         !source.frame.valid())return stale;
      const options=parameters({mode:'floors',floors:String(floor)});
      const frame=host.capture(options,false,floor);
      if(frame.error||!frame.valid()||!source.frame.valid())return stale;
      const problem=frame.plan.skipped[0];
      if(problem||frame.plan.batches.length!==1||!frame.review){
        return {error:repairRefusal(problem)};
      }
      const batch=frame.plan.batches[0];
      if(!batch.repair||batch.anchorFloor!==floor||!batch.exact||batch.floors.length!==1)return stale;
      const command=Object.freeze({kind:'repair',operation:++serial});
      intents.set(command,{options,frame,owner:source.owner,prior:source.prior,visit});
      return Object.freeze({command,floor,reason:frame.review.reason,swipe:frame.review.swipe,
        body:batch.text.slice(batch.evidenceRows[0].start)});
    }catch{return stale}
  }
  function dispatch(command) {
    const item = intents.get(command);
    if (!item) return Promise.resolve('forbidden');
    if (item.result) return item.result;
    const { owner, prior, options, frame } = item;
    const reset = command.kind === 'reset';
    if (item.visit!==visit || owner !== host.read() || prior !== tasks.get(owner)) return Promise.resolve('stale');
    if (!owner) return Promise.resolve('no-chat');
    if (prior?.view.running && (!reset || prior.reset)) return prior.result;
    const controller = new AbortController();
    const job = { reset, view:Object.freeze({ ...idle, storage:prior?.view.storage }), cancel };
    const { operation } = command;
    function change(patch) {
      job.view = Object.freeze({ ...job.view, ...patch, operation });
      if (tasks.get(owner) === job && host.read() === owner) notify();
    }
    function cancel() {
      if (!job.view.running || controller.signal.aborted) return;
      controller.abort();
      change({ status:'stopping' });
    }
    let admitted = () => true;
    const valid = () => !controller.signal.aborted && tasks.get(owner) === job && admitted() && frame.valid();
    function explainOrigin(error){
      const hint=originHint(error);
      if(hint)change({originHint:hint});
    }
    async function execute() {
      if (frame.error) return frame.error;
      if (reset && prior?.view.running) await prior.result;
      if (!valid()) return 'stale';
      if (reset && !frame.hasState) return 'no-state';
      if (!reset && !frame.plan.plannedBatches) return frame.plan.unresolvedFloors ? 'unresolved' : 'empty';
      const channel = reset ? null : host.provider(valid);
      if (!reset && !channel.isConfigured()) return 'no-provider';
      try {
        return await frame.withWriter(async (fence, current) => {
          if (current) admitted = current;
          if (!admitted()) return 'origin';
          if (!valid()) return 'stale';
          const commitBatch = receive({ operation, valid, publish:frame.publish,
            fence:async apply=>{
              try {return await fence(apply)}
              catch(error){explainOrigin(error);throw error}
            },
          });
          if (reset) {
            preserveArchiveOrigins(frame.state);
            delete frame.state.backfillMeta;
            const receipt = await commitBatch({ index:0, state:frame.state });
            if (!receipt.accepted) return receipt.reason;
            change({ storage:'memory' });
            return 'reset';
          }
          let summary;
          try {
            summary = await run({
              provider:channel, plan:frame.plan, state:frame.state, maxBatches:options.maxBatches,
              shouldStop:() => !valid(), signal:controller.signal, commitBatch,
              onSend:(callsUsed,counts) => change({ callsUsed,...counts }),
              onProgress:progress => change({ ...progress, storage:'memory' }),
            });
          } catch { return 'unavailable'; }
          change({ callsUsed:summary.callsUsed, attempted:summary.executedBatches,
            sentBatches:summary.sentBatches, failures:summary.failures.length,remainingBatches:summary.remainingBatches,
            stopReason:summary.stopReason,diagnosis:summary.diagnosis });
          if (summary.stopped && !admitted()) return 'origin';
          const last = summary.failures.at(-1)?.error;
          if (summary.stopped) return last === 'rejected' || last === 'origin' ? last : summary.stopReason ? 'limit' : 'stale';
          if (summary.failures.length) return summary.failures.some(f => f.error === 'invalid') ? 'invalid' : 'request';
          return 'complete';
        });
      } catch(error) { explainOrigin(error);return 'origin'; }
    }

    // Install the run and its promise before calling an observer or awaiting I/O.
    tasks.set(owner, job);
    active.add(job);
    job.result = item.result = Promise.resolve().then(execute).catch(() => 'unavailable').then(status => {
      active.delete(job);
      if (controller.signal.aborted && status !== 'reset') status = 'cancelled';
      job.cancel = null; // do not retain plans, host references, or a closed controller
      change({ status, running:false });
      return status;
    });
    if (reset) prior?.cancel?.();
    change({ status:'running', running:true, limit:frame.plan?.plannedBatches || 0,sentBatches:0,failures:0,
      deferredBatches:(frame.plan?.totalBatches||0)-(frame.plan?.plannedBatches||0),
      remainingBatches:frame.plan?.totalBatches || 0, unresolved:frame.plan?.unresolvedFloors || 0 });
    return job.result;
  }

  function stop(operation) {
    const job = tasks.get(host.read());
    if (job?.view.operation === operation) job.cancel?.();
  }
  function invalidate() {
    visit++;
    for (const job of [...active]) job.cancel();
    notify();
  }
  return Object.freeze({ preview, prepare, review, prepareRepair, dispatch, stop, view, invalidate, subscribe });
}
