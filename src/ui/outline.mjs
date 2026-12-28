// Scope UI to the mounted panel. All authored text is displayed as text.
export function createOutlineUi(){
  let root,confirming=false;
  const el=k=>root.querySelector('#we-ol-'+k);
  const hide=(k,v)=>{el(k).hidden=v};
  const set=(k,v)=>{el(k).textContent=v};
  function status(text){if(root)set('status',text)}
  function clearPreview(){
    if(!root)return;
    confirming=false;
    hide('review',true);hide('confirm',true);
    el('apply').disabled=false;el('send').disabled=true;
    set('delete','移除大纲');set('out','');set('cost','');set('status','');
    el('report').innerHTML='';el('start').innerHTML='';
  }
  function reset(){
    if(!root)return;
    clearPreview();picker(false);source(null);el('text').value='';el('channel').value='';
    hide('pause',true);hide('delete',true);set('badge','可选 · 仅本档');
  }
  function load(plan){
    el('text').value=plan.steps.join('\n');
    hide('delete',false);hide('pause',!plan.enabled);
    set('badge',plan.enabled?'已启用 · 仅本档':'已暂停');
  }
  function render(report,next,hints,focus){
    const box=el('report');box.innerHTML='';
    const labels={met:'已核实',partial:'部分发生',review:'时机待核',unknown:'待核对'};
    for(const r of report){
      const line=document.createElement('div');
      line.className='we-ol-item';
      const label=document.createElement('strong');
      label.textContent=(r.index===next?'▸ ':'')+'第 '+(r.index+1)+' 幕 · '+labels[r.status]+(r.floor!=null?' · #'+r.floor:'');
      const story=document.createElement('div');story.textContent=r.step;
      line.appendChild(label);line.appendChild(story);
      if(focus?.has(r.index)){
        const key=document.createElement('small');key.textContent='本幕重点 · '+focus.get(r.index);
        line.appendChild(key);
      }
      const hint=hints?.get(r.index);
      if(hint){
        const note=document.createElement('small');
        note.textContent='AI 认为'+({met:'可能完成',partial:'部分发生',conflict:'可能有出入'})[hint.status]+' · #'+hint.floor+' '+hint.text;
        line.appendChild(note);
      }
      box.appendChild(line);
    }
  }
  function preview(report,next,prior){
    render(report,next);
    const start=el('start');
    const option=(value,label)=>{
      const row=document.createElement('option');row.value=value;row.textContent=label;start.appendChild(row);
    };
    option('auto',next==null?'自动 · 已全部核实':'自动 · 建议从第 '+(next+1)+' 幕继续');
    for(const r of report)option(String(r.index),'第 '+(r.index+1)+' 幕 · '+r.step.slice(0,26));
    start.value=prior==null?'auto':String(prior);hide('review',false);
  }
  function disclose(prompt,label,cost){
    set('out',prompt);set('cost',label+' · '+cost);
    hide('confirm',false);el('send').disabled=false;
  }
  let books=[],entries=[];
  function choices(key,label,items){
    const field=el(key);field.innerHTML='';
    for(const [i,name] of [label,...items].entries()){
      const item=document.createElement('option');
      item.value=i?String(i):'';item.textContent=name;field.appendChild(item);
    }
    field.value='';field.disabled=!items.length;
  }
  function picker(open){
    hide('picker',!open);el('books').setAttribute('aria-expanded',String(open));
    if(!open){books=[];entries=[];choices('book','请选择世界书',[]);choices('entry','先选一本书',[])}
  }
  function bookOptions(items){
    books=items;picker(true);choices('book',items.length?'请选择世界书':'当前没有可选择的世界书',items.map(x=>x.label));
    entryOptions([],true);
  }
  function entryOptions(items,waiting=false){
    entries=items;
    choices('entry',waiting?'先选一本书':items.length?'请选择条目':'没有可用的纯文字条目',
      items.map(e=>(e.disabled?'停用':'启用')+' · '+e.title.slice(0,64)+' #'+e.ref.uid));
  }
  function source(entry,saved=false){
    const locked=!!entry;
    el('text').readOnly=locked;
    hide('manual',!locked);
    set('source',locked?(saved==='paused'?'已暂停':saved?'已关联':'待确认')+' · '+(entry.ref.name||'角色卡内嵌')+' / '+entry.title+' #'+entry.ref.uid+
      (entry.disabled?' · 条目在酒馆中已停用。':' · 条目已启用，酒馆可能另行发送全文。')+
      ' 改书后自动重算本档进度，不自动调用 AI。':'');
    if(locked){el('text').value=entry.text.replace(/\r\n?/g,'\n');picker(false)}
  }
  function missing(plan){
    set('badge','来源待核对');set('source','大纲来源不可用，已暂停引用。请重新选择，或改用粘贴。');
    hide('delete',false);hide('pause',!plan.enabled);hide('manual',false);el('text').readOnly=true;
  }
  function mount(panel,h){
    const node=panel.querySelector('#we-outline');
    if(!node||root===node)return;
    root=node;
    const guard=fn=>()=>{if(node===root)try{fn()}catch{h.clear();status('无法安全读取当前档案，请重新打开大纲。')}};
    let dirty=false;
    node.addEventListener('toggle',guard(()=>{if(node.open&&!dirty)h.refresh()}));
    el('text').addEventListener('input',guard(()=>{dirty=true;h.clear()}));
    el('channel').addEventListener('change',guard(h.clear));
    const click=(k,fn)=>el(k).addEventListener('click',guard(fn));
    click('books',()=>el('books').getAttribute('aria-expanded')==='true'?picker(false):h.books());
    click('manual',()=>{dirty=true;h.manual()});
    el('book').addEventListener('change',guard(()=>h.list(books[Number(el('book').value)-1])));
    el('entry').addEventListener('change',guard(()=>{dirty=true;h.pick(entries[Number(el('entry').value)-1])}));
    click('preview',()=>h.preview(''));
    click('quote',()=>el('channel').value?h.preview(el('channel').value):status('请先选主 API 或副 API。'));
    click('send',()=>h.analyze().catch(()=>{h.clear();status('分析中断，没有自动重试。')}));
    click('apply',()=>{h.adopt().catch(()=>status('存档已变化，未采用。'));dirty=false});click('cancel',()=>{dirty=false;h.cancel()});
    click('pause',()=>h.pause(false));
    click('delete',()=>{if(confirming)return h.pause(true);confirming=true;set('delete','再点一次确认移除')});
  }
  return {mount,load,reset,picker,bookOptions,entryOptions,missing,source,preview,disclose,clearPreview,status,
    busy:working=>{el('send').disabled=true;el('apply').disabled=working},
    summary:(report,next,expired)=>render(report,expired?undefined:next),
    annotations:(report,hints,focus)=>render(report,report.find(r=>r.status!=='met')?.index,hints,focus),
    text:()=>el('text').value,start:()=>el('start').value,channel:()=>el('channel').value};
}
