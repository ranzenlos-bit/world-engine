// Read-only local browser. Only an explicitly enabled index reaches chat metadata.
export function bindAnalysis(root,{domain,capture,route,run}){
  const el=k=>root.find('#we-wa-'+k),say=s=>el('status').text(s);
  const chosen=new Set();
  let view=null,job=null,epoch=0,draft=null,active=[];
  const valid=v=>!!v&&v===view&&v.ctx.current();
  const show=()=>{
    const row=view?.byId.get(el('item').val());
    el('detail').text(row?[row.caption,row.guide,row.text].filter(Boolean).join('\n'):'没有匹配的可选条目');
  };
  function filter(){
    const query=String(el('query').val()||'').trim().toLowerCase(),box=el('item').empty();
    let count=0,first;
    for(const r of view?.local.rows||[]){
      if(query&&!(r.caption+'\n'+r.guide+'\n'+r.text).toLowerCase().includes(query))continue;
      if(++count<=100){
        first??=r.id;
        box.append(new Option(r.caption,r.id));
      }
    }
    box.val(first||'');
    el('count').text((view?.coverage||'')+' · 已启用 '+active.length+' 项 · 匹配 '+count+(count>100?'，显示前 100 条，请细化搜索':''));
    show();
  }
  function list(){
    el('list').text('已选 '+chosen.size+' 条 '+Array.from(chosen,r=>r.id).join('、'));
  }
  function stop(){
    const old=job;
    job=null;old?.ticket.cancel();old?.controller.abort();
    el('prompt').text('');el('cost').text('');el('send').prop('disabled',true);
    el('preview').prop('disabled',false);
    if(old)say('已取消。不会自动重发，已发出的请求可能计费。');
  }
  // Only saved, current text can be authorized. A draft or imported old
  // index has no permission by itself. No source text goes into the receipt.
  let previewed=null, revokeTarget=null, frameEpoch=0;
  const frameState=message=>el('frame-state').text(message);
  function closeFrame(){
    frameEpoch++;previewed=null;
    el('frame-review').prop('hidden',true);
    el('frame-use').prop('disabled',true);
    el('frame-content').text('');
  }
  function describeFrame(){
    closeFrame();
    revokeTarget=view?.ctx??null;
    const saved=revokeTarget?.saved,on=saved?.advance?.schema===1;
    el('frame-stop').prop('disabled',!on);
    if(on&&active.length)frameState('已允许本档后台参考。每次推进前会复核资料、世界和知情范围。');
    else if(on)frameState('资料或聊天已变化，框架暂停。可保留原索引，或核对新资料后重新保存。');
    else frameState(saved&&active.length?'索引仅供本地搜索，尚未授权后台使用。':'请先读取本档资料并保存索引。已保存过的索引无需重新分析。');
  }
  async function requestFrame(confirm){
    const ticket=previewed,v=view,guide=v?.ctx.saved;
    closeFrame();
    const epochNow=frameEpoch;
    if(confirm&&(!ticket||ticket.view!==v))return frameState('请先预览推进框架。');
    if(job||!valid(v)||!active.length||!guide)return frameState('请先读取本档资料并保存有效的本档索引。');
    const text=guide.text;
    if(text!==el('edit').val())return frameState('草稿已变化，请先保存本档索引，再重新预览。');
    const current=()=>frameEpoch===epochNow&&valid(v)&&!job&&guide.text===text&&el('edit').val()===text;
    const pack=await v.ctx.read();
    if(!current())return;
    const result=pack?.version===v.version&&await v.ctx.frame(pack);
    if(!current())return;
    if(!result?.accepted.length)return frameState('没有可用的公开摘要。请核对原书、当前世界和条目类别。人物、保密、推测及待触发的内容不采用。');
    const {stamp,world,accepted,excluded}=result;
    if(!confirm){
      const entries=accepted.map(row=>{
        const ref=v.byId.get(row.id);
        return row.id+' · '+ref.title+'\n'+domain.frameLine(row);
      });
      el('frame-content').text(domain.frameCaption+'\n\n'+entries.join('\n\n'));
      el('frame-review').prop('hidden',false);
      el('frame-use').prop('disabled',false);
      previewed={view:v,stamp};
      return frameState(world+' · 可用 '+accepted.length+' 条，排除 '+excluded+' 条。本次预览免费。');
    }
    if(ticket.stamp!==stamp)return frameState('资料、世界或可见范围已变化。请重新读取并预览。');
    if(!v.ctx.publish({...guide,advance:{schema:1,stamp}}))return frameState('本档发生变化，未启用框架。');
    v.ctx=capture();describeFrame();say('框架已启用。可以随时停止后台参考，索引仍可查阅。');
  }
  function disableFrame(){
    const ctx=capture(),guide=ctx?.saved;
    closeFrame();
    if(!guide?.advance)return frameState('本档未启用推进框架。');
    if(guide!==revokeTarget?.saved||ctx.scope!==revokeTarget.scope)return frameState('聊天或索引已切换，请重新读取本档。');
    const {advance,...local}=guide;
    if(!ctx.publish(local))return frameState('本档发生变化。请重新读取资料再停用。');
    revokeTarget=null;
    if(view)view.ctx=capture();
    el('frame-stop').prop('disabled',true);
    frameState('框架已停用。本档索引保留，已发出的请求仍可能计费。');
  }
  function clear(){
    revokeTarget=null;closeFrame();el('frame-stop').prop('disabled',true);frameState('仅读取本档的已保存索引，默认不发往后台。');
    epoch++;stop();view=draft=null;active=[];chosen.clear();
    for(const k of ['query','edit'])el(k).val('');
    el('item').empty();for(const k of ['count','list','detail','status'])el(k).text('');
  }
  function render(rows){
    active=rows;
    for(const r of view.local.rows)r.guide='';
    for(const n of rows)view.byId.get(n.id).guide+='【'+n.group+'】'+n.summary+'\n';
    filter();list();describeFrame();
  }
  const same=async v=>{
    if(!valid(v))return false;
    const pack=await v.ctx.read();
    return valid(v)&&pack?.version===v.version&&JSON.stringify(domain.catalog(pack))===v.raw;
  };
  async function read(){
    clear();
    const seq=epoch,ctx=capture();
    if(!ctx)return say('请先打开聊天。');
    // Keep revocation available even with an unreadable or outdated source.
    if(ctx.saved?.advance){revokeTarget=ctx;el('frame-stop').prop('disabled',false)}
    say('正在读取本档资料…');
    try{
      const pack=await ctx.read();
      if(seq!==epoch)return;
      if(!pack||!ctx.current())return say('本档已变化，请重新读取。');
      const local=domain.catalog(pack),raw=JSON.stringify(local);
      const hash=await fingerprint(raw);
      if(seq!==epoch||!ctx.current())return;
      const byId=new Map();
      for(const r of local.rows){
        r.caption=r.id+' · '+(r.role==='bound'?'绑定':'内嵌')+' '+r.source+' #'+r.uid+' '+(r.title||r.text.slice(0,28));
        byId.set(r.id,r);
      }
      const coverage=local.sources.map(s=>(s.role==='bound'?'绑定':s.role==='embedded'?'内嵌':'参考')+'可选 '+s.available+'/'+s.total).join(' · ');
      view={local,byId,ctx,raw,hash,version:pack.version,coverage};
      const old=ctx.saved,restore=old?.scope===ctx.scope&&old.hash===hash&&domain.notes(old.text,byId.keys());
      if(restore){el('edit').val(old.text);draft={ids:[...byId.keys()]}}
      render(restore||[]);
      say(old&&!restore?'资料或聊天已变，原索引已暂停使用。':'只列出符合当前条件的常驻资料。默认不外发。');
    }catch{if(seq===epoch)say('资料读取失败，请检查本档世界书。')}
  }
  const main=()=>el('mode').val()==='main';
  function preview(){
    closeFrame();
    if(job?.running)return;
    stop();
    if(!valid(view))return say('请重新读取本档资料。');
    const plan=domain.prepare(view.local,chosen);
    if(!plan.ids.length)return say('没有可发送的条目。请选取有效资料，单条不能超过 24000 字节。');
    const mode=main(),target=route(mode,plan.prompt);
    if(!target)return say('当前通道不可用。请检查配置。主 API 需要支持独立请求的聊天补全，暂不支持反向代理或自定义请求参数。');
    el('cost').text(target.label+' · 发送 '+plan.ids.length+' 条，超限跳过 '+plan.omitted+'，无效 '+plan.blocked+'。');
    el('prompt').text(plan.prompt);
    if(target.blocked)return say('请核对计价设置。');
    const ticket=domain.createTicket();
    ticket.arm(plan.prompt);
    job={plan,ticket,v:view,mode,target,controller:new AbortController()};
    el('send').prop('disabled',false);say('尚未发送。确认后新草稿将替换编辑框里的内容。');
  }
  async function send(){
    const j=job;
    if(!j||!j.ticket.claim(j.plan.prompt))return;
    j.running=true;
    el('send').prop('disabled',true);el('preview').prop('disabled',true);
    const {plan,v,mode,target,controller}=j;
    const live=()=>job===j&&valid(v)&&mode===main()&&target.code===route(mode,plan.prompt)?.code;
    say('正在核对本档资料和通道…');
    try{
      if(!live()||!await same(v)||!live()){
        if(job===j)say('资料、通道或预算已变化，未发送。请重新读取并预览。');
        return;
      }
      say('正在分析，取消后不会重发。');
      const result=await run(mode,plan.prompt,live,controller.signal);
      if(job!==j)return;
      if(!result||result.error)return say((result?.error||'请求未完成，请核对通道、限额和输出上限。')+' 不会自动重发。');
      if(!live()||!await same(v)||!live()||!j.ticket.finish(plan.prompt,true)){
        if(job===j)say('资料或通道已变化，已丢弃迟到结果。');
        return;
      }
      if(result.length>16000)return say('回复过长，未采用。不会自动重发。');
      draft={ids:plan.ids};el('edit').val(result);
      say(domain.notes(result,draft.ids)?'草稿可编辑，尚未启用。':'草稿格式或出处不符，请编辑后再启用。');
    }catch{if(job===j)say('核对或分析失败，未启用。不会自动重发。')}
    finally{
      j.ticket.cancel();
      if(job===j){job=null;el('preview').prop('disabled',false)}
    }
  }
  async function use(){
    closeFrame();
    if(job?.running)return;
    stop();
    const v=view,text=String(el('edit').val()||'');
    if(!valid(v))return say('请重新读取本档。');
    const rows=domain.notes(text,draft?.ids||v.byId.keys());
    if(!rows)return say('请检查编号、类别和摘要。分析草稿只接受本次已发送的编号。');
    if(!await same(v)||!valid(v)||text!==el('edit').val()){
      if(v===view)say('资料或草稿已变化，未启用。');
      return;
    }
    if(!v.ctx.publish({scope:v.ctx.scope,hash:v.hash,text}))return say('本档不可写，未启用。');
    v.ctx=capture();render(rows);say('已启用，搜索分类或摘要即可查到原条目。');
  }
  function undo(){
    stop();
    const ctx=capture();
    if(!ctx?.saved)return say('本档没有已启用的索引。');
    if(!ctx.publish(null))return say('撤销失败，本档未变。');
    clear();say('已撤销本档索引。原世界书和人物记录未改动。');
  }
  function bind(k,fn,event='click'){
    el(k).on(event,async()=>{try{await fn()}catch{say('操作未完成，请核对设置并重新读取。')}})
  }
  el('guide').text('每行写 编号|类别|摘要，最多 64 行，每条摘要最多 180 字。类别有 '+domain.noteGroups+'。补充内容请标推测。可免费手写。保存后只供本地搜索。要让后台参考，请另行预览并确认。不会写入角色知情或把规划当作历史。');
  bind('read',read);bind('preview',preview);bind('send',send);bind('cancel',stop);
  bind('use',use);bind('undo',undo);bind('mode',stop,'change');
  bind('query',filter,'input');bind('item',show,'change');
  bind('clear',()=>{stop();chosen.clear();list()});
  bind('add',()=>{
    stop();const row=view?.byId.get(el('item').val());
    if(row){if(!chosen.delete(row))chosen.add(row);list()}
  });
  bind('frame-preview',()=>requestFrame(false));
  bind('frame-use',()=>requestFrame(true));bind('frame-stop',disableFrame);
  bind('frame-cancel',describeFrame);
  bind('edit',()=>{closeFrame();frameState('编辑中的内容不会发送。保存新索引后需再次预览授权。')},'input');
  return {clear};
}

// Content identity only. Never store the book itself with an index.
export async function fingerprint(text){
  if(globalThis.crypto?.subtle){
    const hash=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
    return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  }
  let a=0,b=1;
  for(let i=0;i<text.length;i++){
    a=Math.imul(a^text.charCodeAt(i),16777619);
    b=Math.imul(b+text.charCodeAt(i),31);
  }
  return [text.length,a,b].join('-');
}
