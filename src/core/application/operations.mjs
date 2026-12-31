// The application owns the task and its draft. The host owns admission and publication.
// Never forward exception messages, database identifiers or opaque versions.
const hints = new Map([
  ['WE_ORIGIN_BUSY','另一个任务正占用这份聊天，请等它结束后再试。也可以看看其他页面是否还在运行。'],
  ['WE_ORIGIN_HEAD','聊天和本机记录的进度不同，暂时分不出哪份更新。请先分别备份，不要覆盖原档。到「图谱管理 → 旧档安全副本」核对进度。'],
  ['WE_ORIGIN_OLDER','本机见过更新的进度，这份聊天可能是旧档。请先备份，不要覆盖原档。到「图谱管理 → 旧档安全副本」核对进度。'],
  ['WE_ORIGIN_EXPIRED','操作中断，未能确认保存。请求可能已经发出，请先核对聊天和用量。'],
  ['WE_ORIGIN_BLOCKED','浏览器正在等待其他页面释放本地数据库。请核对并关闭多余页面。'],
  ['WE_ORIGIN_STORAGE','无法读写本地存档保护记录。请检查浏览器站点存储权限和可用空间。'],
  ['WE_ORIGIN_QUOTA','本地存储空间不足。请先备份，再检查设备可用空间。'],
  ['WE_ORIGIN_NONCE','浏览器无法生成写入凭据。请检查浏览器环境。'],
  ['WE_ORIGIN_SCOPE','无法识别当前聊天。请先打开要操作的存档。'],
]);
export function originHint(error) {
  try { return hints.get(error?.code)||''; } catch { return ''; }
}
const captureHints=new Set(['请先打开聊天','当前聊天还没有图谱','存档版本不受支持，未写入','存档只读，未执行']);
function captureHint(error) {
  try { const message=error?.message; if(captureHints.has(message))return message; } catch {}
  return '无法读取当前存档，请检查聊天和存储状态。';
}

// Keep known local explanations without echoing host or provider exceptions.
const workHints=new Set([
  '账本超出可核对的范围，已暂停发送','Token 数值无效，已暂停发送','费用超出可核对的范围',
  '副 API 限额设置无效，已暂停发送','这个配置的用量回执异常，今日自动请求已暂停',
  '单次推进的请求上限不足以完成整项任务','今日剩余请求次数不足以完成整项任务',
  '单次输入空间不足，未发送','今日 Token 预算不足以预留整项输入和最大输出',
  '存在未核实价格或通道，无法保证金额上限，未发送','今日费用预算不足，未发送',
  '账本版本不明，未发送','原任务或配置已改变，未发送','额度或接口配置无效，未发送',
  '用量账本尚未核实，未发送','其他页面修改了预算，请刷新并核对设置',
  '本次自动请求已有记录，不再重复发送','不能重复预留任务','已有同编号请求',
  '请求配置发生变化，未发送','任务步骤不匹配','整项预留已失效，未继续发送',
  '本步骤超过原预留，未继续发送','这个请求已登记','未找到原周期的发送记录',
  '输出上限无效','当前通道不可用','提示为空','任务已停止','任务已停止或配置已改变，未发送',
  '副 API 请求失败，未自动重发','主 API 已变动','酒馆没有连接配置档服务','任务已失效',
  '没有选择世界书','世界书选择已变化','所选世界书未读全，请检查来源','所选世界书未读全，本次未导入',
  '原档已变化','聊天已改变','推演回执不完整','推演返回为空，本次停止',
  '推演返回未形成单个完整 JSON，停止本周期','推演返回格式错误',
]);
function workHint(error) {
  try {
    const message=error?.message;
    if(workHints.has(message))return message;
    // The provider builds this notice with a validated numeric task minimum.
    // Never copy arbitrary error text into diagnostics to recover that number.
    const low=typeof message==='string'&&/^输出上限不足，本步骤至少需要 ([1-9][0-9]{0,4}) Token，未发送$/u.exec(message);
    if(low&&Number(low[1])<=32768)return '输出上限不足，本步骤至少需要 '+low[1]+' Token，未发送';
  } catch {}
  return '任务处理异常，请查看本轮诊断。';
}

export function createOperations({ capture, step }) {
  const active = new WeakSet();
  async function execute(options, work) {
    let frame;
    try { frame=capture(options); }
    catch (e) { return {status:'rejected', reason:captureHint(e)}; }
    const {owner, draft, same}=frame;
    if (active.has(owner)) return {status:'busy',reason:'这个存档已有任务在执行'};
    active.add(owner);
    try {
      return await frame.run(async (fence, alive) => {
        if(!alive()||!frame.admit())return {status:'stale'};
        const valid=()=>!options.signal?.aborted && alive() && frame.valid();
        let info, error, blocked;
        const result=await step({
          valid,
          work:async()=>{
            try {
              const r=await work(draft,valid);
              if(r?.skipped)return {skipped:r.skipped};
              if(r?.ok!==true){error=r?.error;return {ok:false};}
              info=r.info;
              return {ok:true,value:r.fields||{}};
            } catch(e){ error=workHint(e); return {ok:false}; }
          },
          commit:async fields=>{
            try { return await fence(head=>valid()?frame.publish(fields,head):{accepted:false}); }
            catch(e){ blocked=originHint(e); throw e; }
          },
        });
        if(result.status==='accepted')return {...result, info, same};
        if(result.status==='rejected'&&blocked)return {...result,reason:blocked,same};
        if(result.status==='failed')return {...result, reason:error||'结果无效，未写入', same};
        return {...result, same};
      });
    } catch(e) { return {status:'rejected',reason:originHint(e)||'任务异常中断，请核对本次操作记录和存档状态。',same}; }
    finally { active.delete(owner); }
  }
  return {execute};
}
