const help='支持单人聊天的完整 JSONL 备份。制作副本不会覆盖原档。';
const compareAdvice='请先在两台设备上分别导出备份，对照聊天内容和推进结果。不要覆盖原档。';
const progressMessages={
  same:'当前聊天和本机记录的进度一致。',
  forward:'这份聊天接着本机上次的进度往下走了。回到原来的操作就可以继续。',
  older:'本机见过更新的进度，这份可能是旧档。'+compareAdvice,
  unknown:'两份进度不同，无法确认哪份更新。'+compareAdvice,
  empty:'这个浏览器还没有可对照的进度。请先确认打开的是想继续玩的那份聊天。',
  busy:'这份聊天还有任务在运行。请等任务结束后再核对。',
  unavailable:'请先打开要核对的聊天。',
  stale:'聊天已变化，请重新核对。',
};
const errors=new Map(Object.entries({
  read:'读取失败。可以改选一份完整的本地备份。',
  unsupported:'当前聊天不支持直接读取。请使用单人聊天的原生 JSONL 备份。',
  format:'文件无法完整解析。请选择未截断的 UTF-8 JSONL 原档。',
  message:'有消息缺少必要内容，请检查备份是否完整。',
  header:'找不到有效的聊天头，请使用酒馆原生单人聊天文件。',
  lossy:'聊天头中有重复字段或可能失真的数据，已停止转换。',
  version:'暂不支持这份存档的格式或版本，未转换。',
  swipe:'有候选回复与选稿不一致，请重新核对原档。',
  repair:'需要单独确认选稿修复，原档保持不变。',
  graph:'旧图谱的数据或引用不完整。已停止转换，原档未动。',
  progress:'旧进度与楼层不匹配。请确认整档已加载。',
  empty:'文件中没有可续玩的消息。',
  partial:'当前页面没有加载完整聊天。请改用完整备份。',
  unsaved:'当前内容与已保存版本不一致。等酒馆正常保存后再试，或选择已有备份。',
  stale:'聊天或来源已变化，请重新读取。',
  busy:'聊天正在处理其他任务，请稍后再试。',
  origin:'暂时无法确认这份聊天的进度。请点「核对存档进度」查看，或从已导出的备份创建副本。',
  already:'这已是续玩副本，无需重复接入。要核对它，请先选原档，再点“核验副本”。',
  mismatch:'文件与本次原档不符，先不要导入。请核对是否选错或下载不完整。',
  issued:'本次已请求下载。请核验下载的文件。',
  select:help
}));

export function download(raw,name){
  const url=URL.createObjectURL(raw);
  const a=document.createElement('a');
  try{
    a.href=url;a.download=name;a.hidden=true;
    document.body.appendChild(a);
    a.click();
  }finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
}
const reason={index:'编号越界或缺失',text:'正文与选稿不同',shape:'候选记录不完整',
  slot:'所选稿缺少对应变量',ambiguous:'记录格式不明确'};
function describe(d){
  const list=d.issues.map(x=>'#'+x.floor+' '+reason[x.code]);
  return ['发现 '+d.blocked+' 条选稿冲突，已检查 '+d.count+' 条消息。原档未改，未生成副本。',
    ...list, d.blocked>list.length?'只列出前 '+list.length+' 条。':'',
    d.repairCount||d.displayCount?'其余记录中可识别的占位符差异 '+d.displayCount+' 处，可单独确认的编号 '+d.repairCount+' 处。':'',
    '请核对这些楼层的选稿和变量，或改选其他完整备份。不要删除楼层。'].filter(Boolean).join('\n');
}
const difference={
  endings:'换行格式不同',spacing:'只发现空格、缩进或换行差异',
  status:'末尾的状态栏占位符有差异',content:'两份文字有差异',
  large:'文字过长，未展开比对'
};
const advice={
  endings:'换行格式会影响原文比对。先保留这份备份，再对照同一进度的原生备份。',
  spacing:'排版差异也可能影响插件标记。请用酒馆原生导出的完整备份核对，不要批量删空格。',
  status:'这处差异不符合已知的安全例外。请核对当时的状态栏和选稿，不要删除占位符。',
  content:'请在备份中核对最终保留的剧情和对应变量。拿不准时，改选同一进度的完整备份。',
  large:'请在本地备份中核对这一楼的两份文字和变量。',
  index:'选中的编号找不到对应稿件。请找候选稿还完整的备份，不要手改编号。',
  shape:'候选稿或附带记录不完整。请改选酒馆原生导出的完整备份。',
  slot:'当前选稿没有对应变量。请找保留了这份选稿和变量的备份，不要借用其他稿的变量。',
  ambiguous:'无法确认这条记录可以原样保留。请用未经转换的酒馆原生备份核对。'
};
function evidence(item){
  const notes=[];
  if(item.selected)notes.push('选中第 '+item.selected+' 稿，共 '+item.count+' 稿。');
  if(item.match)notes.push('正文与第 '+item.match+' 稿相同，无法据此改选。');
  if(item.variable==='missing')notes.push('当前选稿还缺少对应变量。');
  if(item.variable==='present')notes.push('有对应的变量记录，尚未核实内容。');
  if(item.kind==='content'&&!item.available)notes.push('含标记或可能敏感的内容，已隐藏片段。');
  return notes.join('\n');
}
function putExcerpt(target,part){
  const line=target[0],doc=line.ownerDocument;
  const visible=t=>t.replace(/\r/g,'␍').replace(/\n/g,'↵').replace(/[ \u3000]/g,'·').replace(/\t/g,'⇥');
  const mark=doc.createElement('mark');
  mark.textContent=visible(part.change)||'∅';
  line.replaceChildren(visible(part.before),mark,visible(part.after));
}

// The navigator has no write action. A new floor always starts with text hidden.
function mountConflictReview(el,app,stale){
  let total=0,index=0,turn=0,open=false;
  function conceal(){
    open=false;
    el('compare').prop('hidden',true);
    el('a').text('');el('b').text('');
    el('reveal').attr('aria-expanded','false').text('查看差异片段（可能剧透）');
  }
  function clear(){
    total=0;turn++;conceal();
    el('review').prop('hidden',true);
    for(const key of ['kind','evidence','advice','current'])el(key).text('');
  }
  async function show(next,reveal=false){
    if(next<0||next>=total)return;
    const ticket=++turn;
    index=next;conceal();
    el('reveal').prop('hidden',true);
    el('prev').prop('disabled',next===0);
    el('next').prop('disabled',next===total-1);
    el('current').text('读取中…');
    for(const key of ['kind','evidence','advice'])el(key).text('');
    try{
      const item=await app.inspect(next,reveal);
      if(ticket!==turn)return;
      el('current').text('第 '+item.floor+' 楼 · '+(next+1)+'/'+total);
      el('kind').text(difference[item.kind]||reason[item.code]);
      el('evidence').text(evidence(item));
      el('advice').text(advice[item.kind||item.code]);
      el('reveal').prop('hidden',!item.available);
      if(item.excerpts){
        putExcerpt(el('a'),item.excerpts[0]);putExcerpt(el('b'),item.excerpts[1]);
        open=true;
        el('compare').prop('hidden',false);
        el('reveal').attr('aria-expanded','true').text('收起片段');
      }
    }catch{
      if(ticket===turn)stale();
    }
  }
  el('prev').on('click',()=>void show(index-1));
  el('next').on('click',()=>void show(index+1));
  el('reveal').on('click',()=>open?conceal():void show(index,true));
  el('details').on('toggle',()=>{
    if(total&&!el('details').prop('open')){turn++;conceal();void show(index)}
  });
  return {
    clear,active:()=>total>0,
    start(count){total=count;el('review').prop('hidden',false);void show(0)}
  };
}

function rows(index,total){
  return index.map(i=>'#'+i).join('、')+(total>index.length?' 等 '+total+' 条':'');
}

export function mountContinuation(root,app,compare){
  const el=id=>root.find('#we-copy-'+id);
  const status=el('status');
  let ready=false,busy=false,issued=false,repair=false,seq=0,summary='';
  const review=mountConflictReview(el,app,()=>{clear();paint(errors.get('stale'))});
  const report=el('progress');
  function clearReport(){ report.text('').prop('hidden',true); }
  el('check').on('click',async()=>{
    if(!compare||busy)return;
    if(review.active())clear();
    const id=++seq;
    busy=true;
    el('check').prop('disabled',true);
    report.text('正在核对这份聊天…').prop('hidden',false);
    try{
      const result=await compare();
      if(id===seq)report.text(progressMessages[result]||progressMessages.unknown);
    }catch{
      if(id===seq)report.text('浏览器无法读取进度记录。请保留备份，检查本站的存储权限和可用空间。');
    }finally{
      if(id===seq){busy=false;el('check').prop('disabled',false)}
    }
  });
  function paint(line){
    el('check').prop('disabled',busy);
    status.text(line);
    el('live').prop('disabled',busy);
    el('pick').prop('disabled',busy);
    el('save').prop('hidden',repair).prop('disabled',busy||!ready||issued||repair);
    el('repair').prop('hidden',!repair).prop('disabled',busy||!ready||issued||!repair);
    el('verify').prop('disabled',busy||!ready);
    el('reset').prop('disabled',!ready&&!busy&&!review.active());
  }
  function clear(){
    seq++;
    clearReport();review.clear();summary='';app.reset();
    busy=ready=issued=repair=false;
    paint(help);
  }
  async function run(action,file){
    if(busy)return;
    const id=++seq;
    clearReport();
    if(action==='preview'){review.clear();summary='';ready=issued=repair=false;}
    busy=true;
    paint(action==='preview'?'检查存档和选稿…':action==='confirm'?'再次核对原档…':'正在逐项比对副本…');
    let line;
    try{
      const p=await app[action](file);
      if(id!==seq)return;
      if(action==='preview'){
        ready=true;
        repair=p.repairs.length>0;
        line=[(file?'本地备份':'已保存的当前聊天')+' · '+(p.mode==='upgrade'?'继承旧档进度':'首次接入'),
          p.count+' 楼 · '+p.choices+' 条其他候选回复',
          p.actors+' 位人物 · '+p.facts+' 条事实 · '+p.grants+' 条个人认知记录',
          (p.every?'计轮进度 '+p.progress+'/'+p.every+'。':'')+'从下一条有效回复继续，旧楼不补算。',
          p.displayCount?'状态栏占位符差异 '+rows(p.display,p.displayCount)+'。保留正文和候选原样。':'',
          repair?'待确认 '+rows(p.repairs,p.repairs.length)+'。仅在副本中将越界编号 1 改为 0，指向与正文一致的唯一候选和对应记录。':'只更新副本的聊天标识和接入进度。',
          repair?'不能恢复曾经删掉的稿件。确认要沿用这份记录再选择修复，否则请取消。':'',
          '下载后请核验文件。'].filter(Boolean).join('\n');
        summary=line;
      }else if(action==='confirm'){
        issued=true;
        line='已请求下载，尚未确认保存。请点“核验副本”，选择刚下载的文件。';
      }else{
        issued=true;
        line='核验通过。可以在相应角色的聊天管理中导入副本。保留原档，两份进度此后分别保存。';
      }
    }catch(e){
      if(id!==seq)return;
      if(action==='preview'&&e?.message==='swipe'&&e.diagnostics?.blocked&&app.inspect){
        review.start(e.diagnostics.blocked);
      }else if(action!=='verify'||e?.message==='stale'){app.reset();ready=issued=repair=false;review.clear()}
      line=action==='verify'&&e?.message!=='stale'?errors.get('mismatch'):
        e?.message==='swipe'&&e.diagnostics?describe(e.diagnostics):
        e?.code==='WE_ORIGIN_BUSY'?'这份聊天有任务正在运行，可能在其他页面。请等它结束后重新读取，未生成副本。':
        errors.get(e?.message)||'操作未完成，未确认副本。请重新选择完整的备份。';
      if(action==='verify'&&ready&&!issued)line+='\n'+summary;
    }finally{
      if(id===seq){busy=false;paint(line)}
    }
  }
  function picker(button,input,method){
    el(button).on('click',()=>{if(!busy)el(input)[0].click()});
    el(input).on('change',event=>{
      const f=event.target.files?.[0];
      event.target.value='';
      if(f&&!busy)void run(method,f);
    });
  }
  picker('pick','source','preview');
  picker('verify','result','verify');
  el('live').on('click',()=>run('preview'));
  el('save').on('click',()=>{if(ready&&!issued&&!repair)return run('confirm')});
  el('repair').on('click',()=>{if(ready&&!issued&&repair)return run('confirm',true)});
  el('reset').on('click',clear);
  paint(help);
  return {clear};
}
