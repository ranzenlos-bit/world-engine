export {frameRows,framePrompt,frameIdentity,frameLine,frameCaption} from '../domain/world-frame.mjs';
export {prepare,notes,noteGroups,createTicket} from '../domain/analysis.mjs';
export {catalog,selectedRows} from '../domain/analysis-catalog.mjs';
import {reconcile} from '../domain/continuity-view.mjs';
import {project} from '../domain/book-scope.mjs';
export {observe,project} from '../domain/book-scope.mjs';
// Classify each source before filtering or content deduplication. The index
// belongs to one chat session and is never written into settings or a graph.
import {compare} from '../domain/book-diff.mjs';

const record=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const list=x=>Array.isArray(x)||record(x)&&Object.prototype.toString.call(x)==='[object Object]';
const id=x=>typeof x==='string'?!!x.trim():Number.isSafeInteger(x)&&x>=0;

export function inspect(role,name,book,prior){
  const out={role,name,total:0,disabled:0,invalid:0,anonymous:0};
  const source=JSON.stringify([role,name]);
  const prev=prior?.snapshot?.source===source?prior.snapshot:null;
  if(!name)return {...out,status:'absent'};
  if(!record(book)||!list(book.entries)){
    return {...out,status:'failed',snapshot:prev};
  }
  const map=!Array.isArray(book.entries);
  const entries=map?Object.entries(book.entries):Array.from(book.entries,(e,i)=>[i,e]);
  out.total=entries.length;
  const rows=[],usable=[];
  const ids=new Set();
  for(const [key,e] of entries){
    if(!record(e)){out.invalid++;continue}
    const disabled=e.disable===true||e.enabled===false||e.disabled===true;
    if(disabled)out.disabled++;
    const keys=e.key??e.keys??[];
    const words=typeof keys==='string'?[keys]:keys;
    const dataOk=['enabled','disable','disabled','constant'].every(k=>e[k]==null||typeof e[k]==='boolean')
       && Array.isArray(words)&&words.every(k=>typeof k==='string');
    if(!dataOk||(!disabled&&typeof e.content!=='string')){
      out.invalid++;continue;
    }
    if(!disabled&&!e.content.trim())out.blank=(out.blank||0)+1;
    usable.push(e);
    // Never use an array offset to infer a missing identity.
    const uid=e.uid??e.id??(map?key:null);
    if(!id(uid)){out.anonymous++;continue}
    if(ids.has(String(uid)))out.duplicate=true;
    ids.add(String(uid));
    rows.push({uid,title:JSON.stringify([e.comment,e.name,e.title,e.constant??null,e.keysecondary,e.selective,e.selectiveLogic]),content:e.content??'',
      enabled:!disabled,constant:e.constant===true,keys:words});
  }
  const partial=!!out.invalid||book.complete===false||book.partial===true;
  out.status=partial?'partial':!entries.length?'empty':
    out.disabled===entries.length?'disabled':'ready';
  out.data={...book,entries:usable};
  const reliable=!partial&&!out.anonymous&&!out.duplicate;
  const current={source,complete:reliable,rows};
  out.snapshot=reliable?current:prev;
  if(prev&&reliable)out.changes=compare(prev,current);
  out.review=!reliable;
  return out;
}

export function inventory({embedded,bound,extra,previous=[],context,receipt}){
  const sources=[inspect('embedded',embedded==null?'':'__embedded__',embedded,previous[0]),
    inspect('bound',bound.name,bound.data,previous[1]),
    inspect('reference',extra.name,extra.data,previous[2])];
  if(bound.unconfirmed)sources[1].status='unconfirmed';
  if(extra.unconfirmed)sources[2].status='unconfirmed';
  if(context)for(const src of sources)if(src.data)src.projected=project(src,context,receipt);
  const review=context&&reconcile(sources,context);
  const books=[],dictionary=[],seen=new Set();
  for(const item of sources){
    if(!item.data)continue;
    const key=JSON.stringify(item.data.entries);
    const ref=item.role==='reference'||item.data.referenceOnly===true;
    const duplicate=seen.has(key);seen.add(key);
    const view=item.projected||item.data;
    if(!ref&&!duplicate)books.push(view);
    // Transient prompt results must never seed permanent dictionary/import data.
    item.usable={...view,entries:view.entries.filter(e=>!e.currentSelection)};
    const lookup={...view,entries:view.entries.filter(e=>!e.currentSelection||e.nameOnly)};
    if(duplicate){
      item.shared=true;
      if(!ref&&item.scope?.selected&&item.role==='bound'){books[0]=view;dictionary[0]=lookup}
      continue;
    }
    dictionary.push(ref?{...lookup,referenceOnly:true}:lookup);
  }
  const incomplete=s=>['failed','partial','unconfirmed'].includes(s.status);
  return {sources,books,dictionary,review,blocked:sources.slice(0,2).some(incomplete)};
}

const names={embedded:'内嵌',bound:'绑定',reference:'仅供字典参考'};
const labels={absent:'未挂载',empty:'空书',unconfirmed:'返回空列表，来源待核对',disabled:'全部停用',partial:'未读全',failed:'读取失败',ready:'已读取'};
export function describe(sources){
  return sources.map(s=>{
    const head=names[s.role]+(s.name&&s.role!=='embedded'?'「'+s.name+'」':'');
    const info=[labels[s.status]];
    if(s.total)info.push(s.total+' 条',s.disabled+' 停用');
    if(s.blank)info.push(s.blank+' 条空白正文');
    if(s.invalid)info.push(s.invalid+' 条资料不完整');
    if(s.anonymous||s.duplicate)info.push('编号待核对');
    if(s.scope){
      const {pending,later,selected,restricted,hidden}=s.scope;
      if(pending)info.push('条件待核对 '+pending+' 条');
      if(later)info.push('未到生效日 '+later+' 条');
      if(selected)info.push('本轮选中并核对 '+selected+' 条');
      if(hidden)info.push('本轮无输出 '+hidden+' 条');
      if(restricted)info.push('非公开 '+restricted+' 条');
    }
    if(s.shared)info.push('相同内容已去重');
    const d=s.changes;
    if(d&&(d.added.length||d.changed.length||d.missing.length))
      info.push('新增 '+d.added.length+'，变化 '+d.changed.length+'，本次未见 '+d.missing.length);
    return head+'：'+info.join(' · ');
  }).join('\n');
}
