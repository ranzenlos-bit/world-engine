// Keep only navigation state. Re-read the active branch on every interaction.
const sections=[
 ['people','故人后来','暂时没有可核实的故人近况。'],
 ['causes','因果脉络','暂时没有能核实前因和结果的记录。'],
 ['world','世界变迁','暂时没有确认的公开变化。'],
 ['others','未曾相遇','暂时没有其他人物的公开近况。'],
 ['uncertain','传闻与推测','暂时没有可展示的公开传闻。'],
];
export function bindReflections(root,read,escape){
  const el=id=>root.find('#we-reflections-'+id);
  let tab=0,page=0;
  const size=5;
  function clear(){
    page=tab=0;
    el('body').html('');el('query').val('');el('status').text('');
    el('box').prop('hidden',true);
    el('open').attr('aria-expanded','false');
  }
  const note=x=>'<li><small>#'+x.floor+'</small> '+escape(x.text)+'</li>';
  function card(x){
    const extra=(x.earlier?.length?'<ul>'+x.earlier.map(note).join('')+'</ul>':'')+
      (x.unknown?'<small>此后的近况还不清楚。</small>':'');
    const paths=(x.groups||[]).map((g,i)=>'<div class="we-ref-source">'+
      (x.groups.length>1?'可核实的依据 '+(i+1):'相关依据')+'<ul>'+g.map(note).join('')+'</ul></div>').join('');
    return '<article><header><small>'+escape(x.kind)+' · #'+x.floor+'</small><b>'+escape(x.title)+'</b></header>'+
      '<p>'+escape(x.text)+'</p>'+extra+paths+'</article>';
  }
  function draw(){
    const [key,,empty]=sections[tab];
    el('body').html('');el('status').text('');
    sections.forEach(([k],i)=>el(k).attr('aria-pressed',String(i===tab)));
    el('prev').prop('disabled',true);el('next').prop('disabled',true);
    try{
      const data=read();
      if(data.blocked)return el('status').text('当前选稿或世界范围还无法核实，请稍后刷新。');
      if(data.empty)return el('status').text('当前对话还没有可回顾的记录。不会自动回填。');
      const q=String(el('query').val()||'').trim();
      const items=q?data[key].filter(r=>[r.title,r.text,...(r.earlier||[]).map(a=>a.text),...(r.groups||[]).flat().map(a=>a.text)].some(t=>t.includes(q))):data[key];
      if(!items.length)return el('status').text(q?'没有匹配的公开或已确认记录。':empty);
      const pages=Math.ceil(items.length/size);
      page=Math.min(Math.max(page,0),pages-1);
      el('body').html(items.slice(page*size,(page+1)*size).map(card).join(''));
      el('status').text((key==='others'?'未查到相遇记录，仅列公开近况。 ':key==='causes'?'按已有来源列出，先后顺序不代表因果。 ':'')+
        '第 '+(page+1)+' / '+pages+' 页');
      el('prev').prop('disabled',!page);el('next').prop('disabled',page+1>=pages);
    }catch{el('status').text('暂时无法核对这些记录。存档保持原样。')}
  }
  function open(){
    clear();el('box').prop('hidden',false);el('open').attr('aria-expanded','true');draw();
  }
  el('open').on('click',open);el('close').on('click',clear);
  el('refresh').on('click',draw);
  el('search').on('click',()=>{page=0;draw()});
  el('query').on('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();page=0;draw()}});
  sections.forEach(([key],i)=>el(key).on('click',()=>{tab=i;page=0;draw()}));
  for(const [id,step] of [['prev',-1],['next',1]])el(id).on('click',()=>{page+=step;draw()});
  return {clear};
}
