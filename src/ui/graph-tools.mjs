// Deliberate two-step actions. Keep the target stable through repaint, and
// abandon confirmation on branch switches or another operation.
export function bindGraphTools(root,{latest,prepare}){
  const el=id=>root.find('#we-graph-'+id);
  const input=el('floor'), note=el('notice'), action=el('accept'), cancel=el('cancel');
  let intent;
  const reset=(text='')=>{
    intent=null;
    action.hide();cancel.hide();
    note.text(text);
  };
  const refresh=()=>{
    const n=latest();
    input.attr('placeholder',n?'最近 #'+n:'输入楼层编号');
  };
  input.on('input change',()=>reset());
  cancel.on('click',()=>reset('已取消。'));
  for(const key of ['withdraw','restore'])el(key).on('click',()=>{
    reset();
    const raw=String(input.val()??'').trim();
    const i=raw?(/^[1-9]\d*$/.test(raw)?Number(raw):0):latest();
    if(!Number.isSafeInteger(i)||i<=0)return reset('请输入有建图记录的楼层编号。');
    try{
      const result=prepare(i,key);
      if(!result?.confirm)return reset(result?.text||'这层暂时无法操作，请检查当前选稿。');
      input.val(String(i));intent=result;
      note.text(result.text);
      action.text(key==='restore'?'确认重新建图':'确认撤销').show();
      cancel.show();
    }catch{reset('无法核对这一楼，未处理。')}
  });
  action.on('click',()=>{
    const task=intent;
    if(!task)return;
    reset();
    if(String(input.val())!==String(task.floor))return reset('楼层已变化，请重新选择。');
    try{reset(task.confirm())}catch{reset('无法安全更新这一楼，请检查记录后再试。')}
  });
  refresh();
  return {refresh,clear:()=>{reset();input.val('');refresh()}};
}
