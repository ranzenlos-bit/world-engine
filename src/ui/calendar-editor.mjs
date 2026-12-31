// The editor receives display values and guarded commands, never raw messages.
export function mountCalendar(host,model,refresh){
  if(!host||!model||!host.querySelector)return;
  host.innerHTML=`
    <span data-cal-note role="status"></span>
    <div class="cal-actions cal-tabs">
      <button type="button" data-cal-open aria-expanded="false">修改时间</button>
      <button type="button" data-cal-history aria-expanded="false">查以前的时间</button>
    </div>
    <div data-cal-body hidden></div>`;
  const el=name=>host.querySelector('[data-cal-'+name+']');
  const note=el('note'),toggle=el('open'),history=el('history'),body=el('body');
  if(!note||!toggle||!history||!body)return;
  if(model.problem){note.textContent=model.problem;toggle.hidden=history.hidden=true;return;}
  note.textContent=[model.recent==null?'':'第 '+model.recent+' 楼',model.hint].filter(Boolean).join(' · ');
  history.hidden=typeof model.history!=='function';
  const number=s=>/^\d{1,8}$/u.test(s)?Number(s):null;
  let active=null;
  function panel(next){
    active=next;
    body.innerHTML='';
    body.hidden=!next;
    toggle.setAttribute('aria-expanded',String(next===toggle));
    history.setAttribute('aria-expanded',String(next===history));
    toggle.textContent=next===toggle?'收起修改':'修改时间';
    history.textContent=next===history?'收起回看':'查以前的时间';
  }
  toggle.addEventListener('click',()=>active===toggle?panel(null):edit(model.initial??model.recent));
  history.addEventListener('click',()=>active===history?panel(null):browse(model.through));

  function browse(end){
    panel(history);
    body.innerHTML=`
      <p>输入楼号，查看这楼和更早的时间记录。查看不会改变当前时间。</p>
      <div class="cal-jump">
        <label>想查哪一楼？<input type="text" data-cal-jump inputmode="numeric" maxlength="8"></label>
        <button type="button" data-cal-go>查看</button>
      </div>
      <div class="cal-actions">
        <button type="button" data-cal-older>再往前看</button>
        <button type="button" data-cal-latest>回到最新</button>
      </div>
      <p data-cal-status role="status"></p>
      <div data-cal-list></div>`;
    const jump=el('jump'),list=el('list'),status=el('status'),older=el('older'),latest=el('latest');
    let previous=null;
    function load(i){
      list.innerHTML='';
      older.disabled=true;latest.disabled=false;previous=null;
      if(i==null||i>model.through){
        status.textContent='请填写 0 到 '+model.through+' 之间的楼号。';return;
      }
      jump.value=String(i);
      let page;
      try{page=model.history(i);}catch{status.textContent='日期读取失败，请重新打开时间轴。';return}
      if(page.error){status.textContent=page.error;return}
      previous=page.older;
      older.disabled=previous==null;
      latest.disabled=i===model.through;
      status.textContent=page.rows.length?'第 '+i+' 楼及以前 · '+page.rows.length+' 条':
        previous==null?'这段剧情里还没有日期记录。':'这一段暂无记录，可以查看更早日期。';
      const make=tag=>host.ownerDocument.createElement(tag);
      for(const row of page.rows){
        const entry=make('div'),date=make('div'),source=make('p'),action=make('button');
        entry.setAttribute('data-cal-row',String(row.floor));
        date.className='cal-date';date.textContent=row.label||'日期待核对';
        source.textContent=['第 '+row.floor+' 楼',row.hint].filter(Boolean).join(' · ');
        action.type='button';action.textContent='修改';
        action.setAttribute('data-cal-edit',String(row.floor));
        action.setAttribute('aria-label','修改第 '+row.floor+' 楼日期');
        action.addEventListener('click',()=>edit(row.floor,i));
        entry.appendChild(date);entry.appendChild(source);if(!row.blocked)entry.appendChild(action);list.appendChild(entry);
      }
    }
    const locate=()=>load(number(String(jump.value).trim()));
    el('go').addEventListener('click',locate);
    jump.addEventListener('keydown',e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();e.stopPropagation();locate()}
    });
    older.addEventListener('click',()=>load(previous));
    latest.addEventListener('click',()=>load(model.through));
    load(end);
  }

  function edit(initial,from){
    panel(toggle);
    body.innerHTML=`
      <p>保存后，大纲和世界推进会按新日期判断是否到期。等待时长单独计算，聊天原文和角色卡保持不变。</p>
      <div class="cal-marks" data-cal-marks></div>
      <div class="cal-pair">
        <label>要改哪一楼？<input data-cal-floor type="text" inputmode="numeric" maxlength="8" placeholder="如 12"></label>
        <label>故事第几天<input data-cal-day type="text" inputmode="numeric" maxlength="6" placeholder="可留空"></label>
      </div>
      <label>日期和时间（可以只填日期）<input data-cal-label type="text" maxlength="80" placeholder="如 4月17日 00:00"></label>
      <p data-cal-help></p>
      <div data-cal-projection>
        <label class="cal-only"><input type="checkbox" data-cal-only>只改这一楼</label>
        <p data-cal-scope></p>
        <details data-cal-rules>
          <summary>自定义历法怎么算下个月？（可选）</summary>
          <p>只在需要跨月推算时填。按顺序写出一整年的月份和天数，每行一个月。跨年时请写明年份。每年都按这张表计算。</p>
          <label>月表<textarea data-cal-months rows="3" maxlength="2048" placeholder="霜月 30&#10;雪月 31"></textarea></label>
        </details>
      </div>
      <div class="cal-result" data-cal-result role="status" aria-live="polite"></div>
      <div class="cal-actions">
        <button type="button" data-cal-preview>先看效果</button>
        <button type="button" data-cal-save hidden>确认保存</button>
        <button type="button" data-cal-confirm hidden>确认清除</button>
        <button type="button" data-cal-cancel>取消</button>
        <button type="button" data-cal-clear hidden>清除本楼修改</button>
      </div>
      <p>修改会随聊天一起保存。请等聊天保存好再刷新。</p>`;
    const floor=el('floor'),day=el('day'),date=el('label'),only=el('only'),table=el('months');
    const result=el('result'),preview=el('preview'),save=el('save'),clear=el('clear'),confirm=el('confirm');
    let checked=null,fields=null;
    const read=()=>({floor:number(String(floor.value).trim()),
      label:date.value,day:day.value,only:only.checked,table:table.value});
    function invalidate(){
      checked=fields=null;result.textContent='';save.hidden=confirm.hidden=true;
      preview.hidden=false;el('rules').hidden=only.checked;
      el('scope').textContent=only.checked?'只在时间轴显示，不影响剧情安排。':'后文写到「半小时后」，就从你改好的时间往后算。';
    }
    function select(){
      const r=model.describe(read().floor);
      day.value=r.day??'';date.value=r.label||'';
      only.checked=!!r.only;table.value=r.table||'';
      el('help').textContent=r.error||r.help;
      el('projection').hidden=!!r.error;el('rules').open=!!r.table;
      clear.hidden=!r.canClear;preview.disabled=!!r.error;
      date.disabled=day.disabled=!!r.error;
      invalidate();
    }
    for(const n of [...new Set([model.recent,...model.marks])]){
      if(n==null)continue;
      const b=host.ownerDocument.createElement('button');
      b.type='button';b.textContent=(n===model.recent?'最近 ':'')+'#'+n+(model.marks.includes(n)?' ✧':'');
      b.addEventListener('click',()=>{floor.value=String(n);select()});
      el('marks').appendChild(b);
    }
    function check(remove){
      invalidate();
      try{
        const data=read(),p=model.preview(data,remove);
        result.textContent=p.error||p.message;
        if(!p.commit)return;
        checked=p;fields=JSON.stringify(data);
        preview.hidden=true;confirm.hidden=!remove;save.hidden=remove;
      }catch{result.textContent='无法核对当前日期，请重新打开时间轴。'}
    }
    function commit(remove){
      if(active!==toggle||el('floor')!==floor)return;
      if(!checked||fields!==JSON.stringify(read())||remove!==!confirm.hidden){invalidate();return}
      let error;
      try{error=checked.commit()}catch{error='存档状态已变，请重新打开时间轴。'}
      invalidate();
      if(error){result.textContent=error;return;}
      panel(null);
      refresh(remove?'已清除本楼修改。':'已更正第 '+floor.value+' 楼。');
    }
    floor.value=initial??'';
    floor.addEventListener('input',select);
    for(const field of [day,date,table])field.addEventListener('input',invalidate);
    only.addEventListener('change',invalidate);
    preview.addEventListener('click',()=>check(false));
    clear.addEventListener('click',()=>check(true));
    save.addEventListener('click',()=>commit(false));
    confirm.addEventListener('click',()=>commit(true));
    el('cancel').addEventListener('click',()=>from==null?panel(null):browse(from));
    select();
    if(from!=null)toggle.scrollIntoView?.({block:'nearest'});
  }
}
