const help='先读取当前已保存的单人聊天，或选择一份完整的酒馆 JSONL 备份。长档或手机内存紧张时，建议优先选择本地备份。';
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
  origin:'其他页面正在操作，或当前版本已过期。请核对后重新读取。',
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
function rows(index,total){
  return index.map(i=>'#'+i).join('、')+(total>index.length?' 等 '+total+' 条':'');
}

export function mountContinuation(root,app){
  const el=id=>root.find('#we-copy-'+id);
  const status=el('status');
  let ready=false,busy=false,issued=false,repair=false,seq=0,summary='';
  function paint(line){
    status.text(line);
    el('live').prop('disabled',busy);
    el('pick').prop('disabled',busy);
    el('save').prop('hidden',repair).prop('disabled',busy||!ready||issued||repair);
    el('repair').prop('hidden',!repair).prop('disabled',busy||!ready||issued||!repair);
    el('verify').prop('disabled',busy||!ready);
    el('reset').prop('disabled',!ready&&!busy);
  }
  function clear(){
    seq++;
    summary='';app.reset();
    busy=ready=issued=repair=false;
    paint(help);
  }
  async function run(action,file){
    if(busy)return;
    const id=++seq;
    if(action==='preview'){summary='';ready=issued=repair=false;}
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
      if(action!=='verify'||e?.message==='stale'){app.reset();ready=issued=repair=false}
      line=action==='verify'&&e?.message!=='stale'?errors.get('mismatch'):
        e?.message==='swipe'&&e.diagnostics?describe(e.diagnostics):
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
