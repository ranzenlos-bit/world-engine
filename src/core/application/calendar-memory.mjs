// The host admits one selected, visible story reply at a time. A fact date,
// a receipt, an old recap or a clipped backfill range is never a scene clock.
const own=(x,k)=>x!=null?Object.getOwnPropertyDescriptor(x,k)?.value:undefined;
const validFloor=n=>Number.isSafeInteger(n)&&n>=0;
const enabled=x=>x&&own(x,'enabled')!==false&&!own(x,'disabled')&&!own(x,'hidden')&&!own(x,'deleted');
const clean=s=>typeof s==='string'?s.trim():'';
const cap=256;

// Use the same local, read-only bridge as backfill. Do not invoke an async
// loader and do not keep a copy of its snapshot in the graph or metadata.
function snapshot(book){
  for(const name of ['getInjectedHistory','getHistory']){
    const method=own(book,name);
    if(typeof method!=='function')continue;
    if(method.constructor?.name==='AsyncFunction')return null;
    const data=method.call(book);
    if(data?.then){
      if(data instanceof Promise)data.catch(()=>{});
      return null;
    }
    if(data)return data;
  }
  return null;
}

// Only standalone protocol fields on the selected reply. Never search inside
// a quoted example, private briefing, parallel scene or a block of old text.
function inlineTime(text){
  if(!/<bbs_start>/iu.test(text))return '';
  const match=/<bbs_start>([^<>]{1,128})<bbs_end>/iu.exec(text);
  if(!match)return '';
  const left=text.slice(0,match.index).trim(),right=text.slice(match.index+match[0].length).trim();
  if(!left&&!right||left&&(right||/[<>\x60]/u.test(left))||/<\/?bbs_(?:start|end)\b/iu.test(right))return '';
  if(left&&/(?:回忆|示例|记得|曾经|转述|约定|日期|演示|之前|过去|明天|未来|引述|引用|格式|写道|写着)[：:]?$/u.test(left))return '';
  return match[1];
}

// Table imports retain flattened field names, not a trustworthy selected
// floor by default. Require a single exact source, an explicit current time
// column and the corresponding selected body. Never trust 时间跨度 alone.
function tableEntry(record){
  if(!enabled(record)||!['status','history'].includes(own(record,'kind')))return null;
  const text=own(record,'text');
  if(typeof text!=='string'||text.length>=420)return null;
  const fields=new Map();
  for(const field of text.split(' | ')){
    const i=field.indexOf('='),name=field.slice(0,i).trim();
    if(i<1||!name||fields.has(name))return null;
    fields.set(name,field.slice(i+1).trim());
  }
  const get=names=>{
    const found=names.filter(k=>fields.has(k));
    return found.length===1?fields.get(found[0]):'';
  };
  const floor=/^#?(0|[1-9]\d*)$/u.exec(get(['楼号','楼层','来源楼层']));
  const clock=get(['当前日期','当前时间','当前剧情时间','世界时间','世界日期']);
  const body=get(['原文','正文','本楼原文','选稿原文']);
  return floor&&clock&&body?{floor:+floor[1],clock,body,world:fields.get('世界')}:null;
}

export function calendarMemory({book,chatId,world,records,parseDate}){
  const index=new Map();
  const validChat=typeof chatId==='string'&&chatId.trim()!==''||Number.isSafeInteger(chatId);
  const identified=x=>own(x,'hostChatId')===chatId||own(x,'chatId')===chatId;
  const same=x=>enabled(x)&&['chatId','hostChatId'].every(k=>own(x,k)==null||own(x,k)===chatId)&&
    (own(x,'world')==null||own(x,'world')===world);
  const add=(floor,item)=>{
    if(!validFloor(floor))return;
    if(!index.has(floor))index.set(floor,[]);
    index.get(floor).push(item);
  };
  function read(label){
    if(typeof label!=='string'||label.length>128)return null;
    const value=label.trim().replace(/^(?:当前(?:剧情)?|世界|剧情)?(?:时间|日期)[：:]\s*/u,'');
    if(!value||/[<>{}\n\r|~～→至]|昨日|明日|预计|回顾|回忆|记录于|起始|结束/u.test(value))return null;
    return parseDate(value);
  }
  try{
    if(validChat&&same(book)){
      const data=snapshot(book);
      const nodes=Array.isArray(data)?data:own(data,'nodes');
      if(same(data)&&Array.isArray(nodes)){
        const identifiedChat=identified(book)||identified(data);
        for(let j=nodes.length-1;j>=Math.max(0,nodes.length-cap);j--){
          const n=own(nodes,j),floor=own(n,'floorStart'),kind=own(n,'kind'),level=own(n,'level');
          if(!validFloor(floor)||own(n,'floorEnd')!==floor||kind!=null&&kind!=='leaf'||
            level!=null&&level!==0||!same(n)||!identifiedChat&&!identified(n))continue;
          const body=own(n,'text');
          if(typeof body!=='string'||body.length>16384)continue;
          const end=own(n,'timeEnd'),label=own(n,'timeLabel'),start=own(n,'timeStart');
          if(end||label||start)add(floor,{body:body.trim(),end,label,start});
        }
      }
    }
  }catch{ /* optional bridge may have left the chat */ }
  try{
    if(validChat&&Array.isArray(records)&&records.length<=300){
      for(let j=0;j<records.length;j++){
        const record=own(records,j);
        if(!same(record))continue;
        const row=tableEntry(record);
        if(row&&same(row))add(row.floor,row);
      }
    }
  }catch{ /* unreadable imported record */ }

  return function evidence(floor,selected,digest){
    if(!validFloor(floor))return [];
    const raw=clean(selected),story=clean(digest),hits=new Map();
    if(!raw)return [];
    function emit(date,source,inferred=false){
      if(!date)return;
      const key=JSON.stringify([source,date.era,date.year,date.month,date.day,date.minute]);
      if(!hits.has(key)||!inferred)hits.set(key,{date,source,inferred});
    }
    emit(read(inlineTime(raw)),'柏宝书');
    for(const item of index.get(floor)||[]){
      // A floor number alone survives rewrites, swipes and branch copies.
      // Do not inherit its old time from a matching substring or a summary.
      if(item.body.length<6||item.body!==raw&&item.body!==story)continue;
      if(item.clock){
        emit(read(item.clock),'数据库');
      }else{
        const last=read(item.end),label=read(item.label);
        if(item.end&&!last)continue;
        if(last||label){
          emit(last,'柏宝书');
          emit(label,'柏宝书');
        }else if(!item.label)emit(read(item.start),'柏宝书',true);
      }
    }
    return [...hits.values()];
  };
}

