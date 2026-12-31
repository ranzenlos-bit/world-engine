// One selected story, one amount of elapsed time. This layer sees neither
// host objects nor account clocks. A label or a date alone is not a duration.
const MINUTE=60000;
const gregorian=(y,m,d)=>{
  if(y<1||m<1||m>12||d<1)return null;
  const leap=y%4===0&&(y%100!==0||y%400===0);
  const months=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
  if(d>months[m-1])return null;
  const a=y-1;
  return a*365+Math.floor(a/4)-Math.floor(a/100)+Math.floor(a/400)+months.slice(0,m-1).reduce((s,n)=>s+n,0)+d-1;
};

// Deliberately no local dates, guessed midnight crossings or mixed calendars.
export function instant(s){
  if(typeof s!=='string'||s.length>64)return null;
  const m=/^(?:(\d{4})(年|[-/.])(\d{1,2})(月|[-/.])(\d{1,2})(日|[T ])\s*(?:(?:周|星期)[一二三四五六日天]\s*)?)?(凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|深夜)?\s*(\d{1,2})[:：](\d\d)(?:[:：](\d\d))?$/u.exec(s.trim());
  if(!m)return null;
  const date=!!m[1],day=date?gregorian(+m[1],+m[3],+m[5]):0;
  if(date&&(m[2]==='年'?m[4]!=='月'||m[6]!=='日':m[4]!==m[2]||m[6]==='日'))return null;
  const period=m[7];
  let h=+m[8],min=+m[9],sec=+(m[10]||0);
  if(day===null||h>23||min>59||sec>59)return null;
  if(h<12&&/下午|晚上|傍晚/.test(period))h+=12;
  if(h===12&&period==='凌晨')h=0;
  if((h>12&&/清晨|上午|早上|凌晨/.test(period))||(period==='中午'&&(h<11||h>13)))return null;
  return {date,ms:((day*24+h)*60+min)*MINUTE+sec*1000};
}

export function between(a,b){
  const prev=instant(a),next=instant(b);
  if(!prev||!next||prev.date!==next.date)return null;
  if(next.ms<prev.ms)return -1;
  return next.ms-prev.ms;
}

// JSON.parse silently accepts repeated keys. Check only the top level;
// a character's type field called t must never be interpreted as elapsed time.
function repeatedKey(json){
  const seen=new Set();
  let depth=0;
  for(const m of json.matchAll(/"(?:\\.|[^"\\])*"|[{}[\]]/gu)){
    const t=m[0];
    if(t==='{'||t==='[')depth++;
    else if(t==='}'||t===']')depth--;
    else if(depth===1&&/^\s*:/.test(json.slice(m.index+t.length))){
      const key=JSON.parse(t);
      if(key!=='t'&&key!=='time')continue;
      if(seen.has(key))return true;
      seen.add(key);
    }
  }
  return false;
}

const DAY=86400000;
const datePrefix=/^(?:故事时间[：:]\s*)?[【\[]?((?:\d{4}年\d{1,2}月\d{1,2}日|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}))(?:(?:[T ]\s*|(?<=日))((?:凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|深夜)?\s*\d{1,2}[:：]\d\d(?:[:：]\d\d)?))?(?=$|[】\]，,。！、\s])/u;
export const looksDated=/^(?:故事时间[：:]\s*)?[【\[]?\d{4}(?:年|[-/.])\d/u;

export const stampOf=(s,heading=false)=>{
  if(typeof s!=='string'||!s.trim())return null;
  const t=s.trim();
  const direct=!heading&&instant(t);
  if(direct?.date)return {date:Math.floor(direct.ms/DAY),ms:direct.ms};
  if(direct)return {time:direct.ms};
  const m=datePrefix.exec(t);
  if(!m)return looksDated.test(t)?{invalid:true}:null;
  const tail=t.slice(m[0].length);
  if(!heading&&tail.trim()||/^\s*\d+[:：]/u.test(tail))return {invalid:true};
  const when=instant(m[1]+' '+(m[2]||'00:00'));
  if(!when?.date)return {invalid:true};
  return {date:Math.floor(when.ms/DAY),ms:m[2]?when.ms:null,label:m[1]+(m[2]?' '+m[2]:''),
    rest:tail.replace(/^[】\]，,。！、\s]+/u,'')};
};

// Only recognise explicit passage of time at the start of the selected scene.
// Appointment times, quotes and recollections don't move either clock.
const hypothetical=/昨晚|昨夜|昨天|昨日|明天|明日|后天|明晚|下周|上周|当年|去年|将要|将会|即将|将于|也许|打算|如果|假如|预计|计划|可能|是否|会|才能|就要|要是|能否|记得|请|再来|将[在有到离开]|回忆|回想|梦见|梦里|传闻|曾经|听说|据说|约定|预告|预言|假设|猜测|[?？“”「」『』]/u;
const ordinalHeading=/^(?:故事时间[：:]\s*)?[【\[]?第[一二三四五六七八九十零两\d]+[天日](?:[】\]，,：:、\s]+|$)/u;
function passage(value,parse){
  const ms=parse(value);
  if(ms!==null||typeof value!=='string'||value.length>64)return ms;
  const s=value.trim().replace(/^(?:经过了?|流逝了?|过了|\+|＋)\s*/u,'').replace(/(?:之?后)$/u,'').trim();
  if(/^半个?小时$/u.test(s))return parse('30分钟');
  const m=/^([一二两三四五六七八九十\d]+)(?:个?半小时|个?小时(半|(?:[一二两三四五六七八九十\d]+分(?:钟)?)?))$/u.exec(s);
  if(!m)return null;
  return parse(m[1]+'小时'+(s.includes('半')?'30分钟':m[2]));
}
function sceneClock(body){
  const text=body.trim().replace(ordinalHeading,'');
  const heading=stampOf(text,true);
  const line=heading?.rest??text;
  const active=heading&&!heading.invalid&&!hypothetical.test(line.split(/[。！\n]/u,1)[0]);
  const jump=/^(?:时间跳转[：:]\s*|(?:经过了?|过了|时间流逝了?)\s*)([^。！？；，,\n]{1,36})(?:[。！；，,\n]|$)|^([^。！？；，,\n]{1,32}后)(?:[，,。！\n]|$)/u.exec(line);
  const next=jump&&line.slice(jump[0].length).trim().split(/[。！？；\n]/u,1)[0];
  return {head:active?heading:null,jump:jump&&!hypothetical.test(next)?jump[1]||jump[2]:null};
}

// A calendar year is not a fixed duration. Keep a narrative span even in
// worlds where no conversion to minutes is justified.
export function sceneYears(body){
  if(typeof body!=='string'||!/年/u.test(body.slice(0,120))||
    /或许|大概|若是|一旦|将来|预定|将要|我将|你将|未来|计划|想象|说不定|未必/u.test(body.trim().split(/[。！\n]/u,1)[0]))return null;
  const jump=sceneClock(body).jump;
  const token=jump&&/^(?:(?:我|你|主角)?(?:闭关|沉睡|休眠|修行)(?:了)?)?\s*(半|\d{1,5}|[一二两三四五六七八九十百千]{1,4})\s*年(?:之?后)?$/u.exec(jump)?.[1];
  if(!token)return null;
  if(token==='半')return 0.5;
  if(/^\d+$/.test(token))return Number(token)||null;
  const parts=/^(?:([一二两三四五六七八九]?)([千百十]))?([一二两三四五六七八九])?$/u.exec(token);
  if(!parts||parts[3]&&parts[2]&&parts[2]!=='十')return null;
  const n=c=>'零一二三四五六七八九'.indexOf(c.replace('两','二'));
  return (parts[2]?(parts[1]?n(parts[1]):1)*({十:10,百:100,千:1000})[parts[2]]:0)+(parts[3]?n(parts[3]):0);
}

const problems={
  dayFields:'剧情日序有不同说法，请核对正文与角色卡',
  fields:'角色卡里有多份日期、钟点或世界记录，无法对应',
  tags:'建图块里的时间字段不一致或不完整',
  travel:'跨越了未确认的时间边界，请核对出发与返回时间',
  reverse:'角色卡的结束时间早于开始时间，跨夜请写明两边日期',
  tagBody:'正文跳时和建图时长不一致',tagCard:'角色卡时间差和建图时长不一致',
  bodyCard:'正文时间和角色卡记录不一致',multiple:'正文、角色卡与建图时长未能对上',
  calendar:'日期或钟点无法识别',ordinal:'正文的第几天与前后日期推算不一致',
  order:'当前时间早于此前确认的时间',span:'本轮起止时间和流逝时长不一致',
  hour:'正文和角色卡的日期相同，钟点不同'
};
// Only fixed descriptions leave the clock. Never echo text from a card or a tag.
export function timeProblem(reason){
  return Object.hasOwn(problems,reason)?problems[reason]:'';
}

export function elapsedEvidence({markup,body,previous,current,yearDays},durationMs){
  const list=[];
  let legacy=0, invalid=false;
  // Recognise complete foreground blocks only. Never search inside a character
  // record or across a closing tag, or borrow the prior swipe's extra copy.
  const blocks=Array.from(markup.matchAll(/<ep_delta>([\s\S]*?)<\/ep_delta>/gi));
  if(blocks.length>1 || (markup.match(/<ep_delta\b/gi)||[]).length!==blocks.length)return {issue:'tags',ms:0,legacy:0};
  if(blocks.length){
    const raw=blocks[0][1].trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1');
    try{
      const delta=JSON.parse(raw);
      if(!delta||Array.isArray(delta)||typeof delta!=='object'||repeatedKey(raw))return {issue:'tags',ms:0,legacy:0};
      for(const k of ['t','time'])if(Object.hasOwn(delta,k)){
        const t=delta[k],ms=passage(t,durationMs);
        if(ms===null){if(t!=null&&t!=='')invalid=true;continue;}
        if(/^(?:经过|流逝|\+)?\s*\d+(?:\.\d+)?\s*(?:分钟|小时|天|日|周)$/.test(t))legacy=ms;
        list.push(['tag',ms]);
      }
    }catch{return {issue:'tags',ms:0,legacy:0}}
  }
  const {head,jump}=sceneClock(body);
  if(jump){
    const ms=passage(jump,durationMs);
    if(ms!==null)list.push(['body',ms]);
  }
  const years=jump&&sceneYears(body);
  const span=years*yearDays*DAY;
  if(years&&Number.isSafeInteger(yearDays)&&yearDays>0&&Number.isSafeInteger(span))
    list.push(['body',span]);
  const diff=between(previous,current);
  if(diff!==null)list.push(['variable',diff]);
  const hold=reason=>({issue:'conflict',reason,ms:0,legacy});
  if(invalid&&list.some(([kind])=>kind==='tag'))return hold('tags');
  if(list.some(([,ms])=>ms<0||ms!==list[0][1])){
    const sources=new Set(list.map(([kind])=>kind));
    return hold(sources.size===1?(sources.has('tag')?'tags':'reverse'):
      sources.size===3?'multiple':sources.has('tag')?(sources.has('body')?'tagBody':'tagCard'):'bodyCard');
  }
  if(years&&!yearDays&&diff!=null){
    const a=instant(previous),b=instant(current);
    if(!a?.date||!b?.date||!Number.isInteger(years)||
       Number(current.trim().slice(0,4))-Number(previous.trim().slice(0,4))!==years||
       current.trim().slice(4)!==previous.trim().slice(4))
      return hold('bodyCard');
  }
  if(years&&!yearDays&&diff==null&&list.length)return hold('tagBody');
  if(!list.length)return {source:invalid?'unclear':'none',ms:0,legacy};
  // An absolute heading only checks a duration. It cannot add one on its own.
  const start=stampOf(previous),end=stampOf(current);
  if(head&&start?.ms!=null&&head.ms!=null&&head.ms-start.ms!==list[0][1])return hold('bodyCard');
  if(head&&diff!==null&&((end?.date!=null&&head.date!==end.date)||
     (head.ms!=null&&end?.time!=null&&head.ms%DAY!==end.time)))return hold('bodyCard');
  return {source:[...new Set(list.map(([type])=>type))].join('+'),ms:list[0][1],legacy};
}
