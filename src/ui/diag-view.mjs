// Pure UI module for D4 player-readable per-operation diagnosis card.
// Strict layering: ZERO imports from core, host, network, or save layers.
// Renders all text exclusively via textContent.

export function createDiagViewUi() {
  let box = null;
  let handlers = null;
  const boundRoots = new WeakSet();

  function clearNode(node) {
    if (!node) return;
    if (typeof node.removeChild === 'function' && 'firstChild' in node) {
      while (node.firstChild) node.removeChild(node.firstChild);
    } else if (Array.isArray(node.childNodes)) {
      for (const child of node.childNodes) {
        if (child) child.parentNode = null;
      }
      node.childNodes.length = 0;
    } else {
      node.textContent = '';
    }
  }

  function mount(rootEl, nextHandlers) {
    if (!rootEl) return false;
    box = rootEl.querySelector('#we-diag-ops-box');
    handlers = nextHandlers || handlers;
    if (!box) return false;
    if (!boundRoots.has(rootEl)) {
      boundRoots.add(rootEl);
    }
    return true;
  }

  function describe(row) {
    const words=[{cast:'选角',backfill:'补记',session:'入口',graph:'建图',prompt:'规则',advance:'推进'}[row.kind]];
    const labels={floor:'楼号 #',swipe:'选稿索引 ',batch:'批次 ',attempt:'批内尝试 ',stage:'',person:'人物 ',reason:'',excerpt:'依据 ',configured:'配置上限 ',limit:'实际请求上限 ',finish:'结束标记 ',hasText:'收到正文 ',hasThinking:'收到思考 ',sent:'实际发送 ',retry:'重试 ',stored:'本档写入 ',facts:'新增事实 ',grants:'新增知情 ',moves:'移动 ',flags:'关系 ',calls:'实发次数 ',tokens:'用量 '};
    for(const [key,label] of Object.entries(labels)){
      const v=row[key];if(v!==undefined)words.push(label+(typeof v==='boolean'?(v?'是':'否'):v));
    }
    return words.join(' · ');
  }

  function render({ options = [], selectedOpNum = null, viewModel = null, selectionEvicted = false, traceHealth = null, gap='fresh', detailAvailable=false } = {}) {
    if (!box) return;
    clearNode(box);
    const doc = box.ownerDocument;

    const head = doc.createElement('div');
    head.className = 'we-card-head';
    const title = doc.createElement('h4');
    title.textContent = '按轮诊断';
    head.appendChild(title);

    if (traceHealth?.truncated) {
      const chip = doc.createElement('span');
      chip.className = 'we-chip we-chip-warn';
      chip.textContent = `已省略旧记录 ${traceHealth.evictedCount || 0} 条`;
      head.appendChild(chip);
    }
    box.appendChild(head);

    const bar = doc.createElement('div');
    bar.className = 'we-row';

    const select = doc.createElement('select');
    select.id = 'we-diag-op-select';
    select.className = 'text_pole';
    if (!options.length) {
      const opt = doc.createElement('option');
      opt.value = '';
      opt.textContent = '暂无操作记录';
      select.appendChild(opt);
      select.disabled = true;
    } else {
      for (const item of options) {
        const opt = doc.createElement('option');
        opt.value = String(item.value);
        opt.textContent = String(item.label);
        if (item.value === selectedOpNum) opt.selected = true;
        select.appendChild(opt);
      }
      select.value = selectedOpNum != null ? String(selectedOpNum) : String(options[0].value);
      select.addEventListener('change', () => {
        const n = Number(select.value);
        if (Number.isSafeInteger(n) && n > 0) handlers?.onSelect?.(n);
      });
    }

    const refreshBtn = doc.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.id = 'we-diag-op-refresh';
    refreshBtn.className = 'menu_button';
    refreshBtn.textContent = '刷新';
    refreshBtn.addEventListener('click', () => {
      handlers?.onRefresh?.();
    });

    bar.appendChild(select);
    bar.appendChild(refreshBtn);
    box.appendChild(bar);

    if (selectionEvicted) {
      const warn = doc.createElement('div');
      warn.id = 'we-diag-op-evicted';
      warn.className = 'we-warn';
      warn.textContent = '此前手动选择的操作已超出队列上限被淘汰，未自动替换为其他操作，请从上方下拉框重新选择。';
      box.appendChild(warn);
      return;
    }

    if (!viewModel) {
      const empty = doc.createElement('div');
      empty.id = 'we-diag-op-empty';
      empty.className = 'we-empty';
      const why={
        fresh:'可能还未开始，也可能未捕获生成入口。',
        reload:'页面已重载。上一页的按轮记录只保存在内存中。',
        switch:'已切换聊天。仅显示本次进入后的记录。',
        expired:'原访问身份已变化。旧记录已隔离，无法据此判定本轮是否执行。',
        cleared:'已主动清空日志与按轮记录。',
        capacity:'记录已满，本次未能保留新操作。',
        unlinked:'捕获了部分步骤，但无法关联到当前操作。',
        unavailable:'按轮记录尚未就绪。'
      };
      empty.textContent = '暂无按轮记录。'+(why[gap]||why.fresh)+' 可点刷新核对。';
      box.appendChild(empty);
      return;
    }

    const card = doc.createElement('div');
    card.id = 'we-diag-op-summary';

    const headerRow = doc.createElement('div');
    headerRow.id = 'we-diag-op-header';
    headerRow.className = 'we-report-head';
    const headerText = doc.createElement('span');
    headerText.className = 'we-chip we-chip-accent';
    headerText.textContent = String(viewModel.header || '');
    const statusChip = doc.createElement('span');
    statusChip.className = viewModel.hasAnomaly ? 'we-chip we-chip-warn' : 'we-chip we-chip-ok';
    statusChip.textContent = String(viewModel.statusLabel || '');
    headerRow.appendChild(headerText);
    headerRow.appendChild(statusChip);
    card.appendChild(headerRow);

    const conclusions = doc.createElement('div');
    conclusions.id = 'we-diag-op-conclusions';
    for (const line of viewModel.summaryLines || []) {
      const p = doc.createElement('div');
      p.textContent = String(line);
      conclusions.appendChild(p);
    }
    card.appendChild(conclusions);

    if (viewModel.firstAnomaly) {
      const anom = doc.createElement('div');
      anom.id = 'we-diag-op-anomaly';
      anom.className = 'we-warn';
      anom.textContent = `首个异常：${viewModel.firstAnomaly.stageLabel} · ${viewModel.firstAnomaly.reasonLabel}。${viewModel.firstAnomaly.impact}`;
      card.appendChild(anom);
    } else if (viewModel.lastConfirmed) {
      const okNote = doc.createElement('div');
      okNote.id = 'we-diag-op-confirmed';
      okNote.className = 'we-note';
      okNote.textContent = String(viewModel.lastConfirmed);
      card.appendChild(okNote);
    }

    const unk = doc.createElement('div');
    unk.id = 'we-diag-op-unknown';
    unk.className = 'we-hint';
    unk.textContent = String(viewModel.unknownNotice || '');
    card.appendChild(unk);

    const details = doc.createElement('details');
    details.id = 'we-diag-op-details';
    const summary = doc.createElement('summary');
    summary.textContent = `展开详细阶段（${(viewModel.stageRows || []).length} 步）`;
    details.appendChild(summary);

    for (const row of viewModel.stageRows || []) {
      const item = doc.createElement('div');
      item.className = 'we-note';
      item.textContent = `[${row.stageLabel}] ${row.statusLabel} · ${row.detail}`;
      details.appendChild(item);
    }
    for (const req of viewModel.requestRows || []) {
      const item = doc.createElement('div');
      item.className = 'we-note';
      item.textContent = `[副请求 #${req.seq}] ${req.purposeLabel} · ${req.sentLabel || '状态未知'} · ${req.stateLabel} · ${req.settledLabel}`;
      details.appendChild(item);
    }

    card.appendChild(details);
    if(detailAvailable){
      const context=doc.createElement('details');
      context.id='we-diag-context';
      const heading=doc.createElement('summary');
      heading.textContent='本次操作的判定依据 · 可能含剧情和剧透';
      context.appendChild(heading);
      const content=doc.createElement('div');
      context.appendChild(content);
      const active=()=>!box.contains || box.contains(context);
      context.addEventListener('toggle',()=>{
        clearNode(content);
        if(!context.open||!active())return;
        const records=handlers?.readDetails?.(selectedOpNum);
        const put=(tag,text)=>{
          const el=doc.createElement(tag);el.textContent=text;
          content.appendChild(el);return el;
        };
        if(!records?.some(a=>a.rows.length)){
          put('p','记录已失效。请刷新后重新选择。');return;
        }
        put('p','只按观察顺序列出本次操作的步骤。未捕获不代表没有发生。请求参数仅代表发送前最后一次检查。');
        for(const a of records){
          put('strong','尝试 '+a.attempt+(a.dropped?' · 已省略 '+a.dropped+' 条':''));
          if(a.rows.some(r=>r.kind==='session')&&!a.rows.some(r=>r.kind==='graph'))
            put('p','没有观察到可关联的收楼记录。可能仍在生成或提前停止。');
          if(!a.rows.length)put('p','该次尝试未记录详情。');
          a.rows.forEach((row,i)=>{
            const p=put('p',(i+1)+'. '+describe(row));p.className='we-note';
            if(p.style)p.style.overflowWrap='anywhere';
          });
        }
        put('p','只在本机查看无需分享。下面先预览所选操作的全部尝试，可能包含人名和剧情，确认后才会复制或下载。');
        for(const [action,label] of [['copy_detail','预览并复制详情'],['export_detail','预览并下载详情']]){
          const btn=put('button',label);btn.type='button';btn.id='we-diag-'+action.replace('_','-');btn.className='menu_button';
          btn.addEventListener('click',()=>{if(context.open&&active())handlers?.onShare?.(action,selectedOpNum)});
        }
      });
      card.appendChild(context);
    }
    box.appendChild(card);
  }

  function clear(gap='fresh') {
    render({ gap,options: [], selectedOpNum: null, viewModel: null, traceHealth: null });
  }

  return {
    mount,
    render,
    clear,
  };
}
