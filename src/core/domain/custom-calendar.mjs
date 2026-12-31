// Calendar projection for the reader only. A calendar date does not imply elapsed time.
const calDigits='零一二三四五六七八九';
const calAscii=s=>s.replace(/[０-９]/gu,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0));
const calEpoch=/^[\p{Script=Han}A-Za-z]{1,12}(?:历|曆|纪元|紀元|纪|紀)$/u;
const calUncertain=/回忆|回憶|想起|回想|追忆|遥想|想念|怀念|回顾|旧闻|过往|昔日|往事|记得|記得|曾经|传言|听闻|听说|据说|传闻|传说|相传|据称|预言|预告|预计|估计|打算|计划|計畫|日程|准备在|拟定|将来|预定|预测|预期|谣言|相约|安排在|将在|定在|写着|记载|記載|提到|日记|未来|预览|本周|上一章|本来|约好|几天前|天后的|如果|假如|假设|假定|可能|也许|似乎|仿佛|或者|不确定|想象|梦中|梦见|梦里|大概|不知|是否|疑似|大约|好像|说是|现在是|本月|下月|次月|上月|曾在|若是|明日|明天|昨天|昨日|去年|明年|上个|下个|明晚|昨晚|昨夜|将于|将会|约定|据传|并非|不是|[?？]/u;
const calCount=(n,max)=>Number.isSafeInteger(n)&&n>0&&n<=max;
const calNotName=/^第|^(?:我|他|她|你|曾|按|将|待|若|到|从|至|于|在|去|等到|时间|当时|大约|今日|此时|今天|以为|听到|早在|那是|那天|定于|也许|回到)|(?:正是|之前|之后|天前|本来|约好|后再|说到|现在)/u;
const calMonthName=v=>typeof v==='string'&&(/^[1-9]\d?月$/u.test(v)&&+v.slice(0,-1)<=48||
  /^[\p{Script=Han}A-Za-z]{1,12}月$/u.test(v)&&!/[年月历曆]/u.test(v.slice(0,-1))&&!calUncertain.test(v)&&
  !calNotName.test(v)&&!/^(?:本|上|下|每|这|当|前|次|昨|来|某|同|整|半)月$/u.test(v));
const calValidEra=v=>typeof v==='string'&&(v===''||calEpoch.test(v)&&!calUncertain.test(v)&&!calNotName.test(v)&&
  !/^(?:公|阳|陽|西|农|農|阴|陰|旧|舊|夏)[历曆]$|^公[纪紀]元$/u.test(v));

// Parse positional years (三一二) separately from unit numbers (三百一十二).
// Do not silently turn shorthand such as 一百二 into a specific day or year.
function calNumber(token,year=false){
  const s=calAscii(token).replace(/[〇○]/gu,'零').replace(/两/gu,'二');
  if(/^\d+$/u.test(s))return Number(s);
  if(year&&/^[零一二三四五六七八九]{1,6}$/u.test(s))
    return Number([...s].map(c=>calDigits.indexOf(c)).join(''));
  const m=/^(?:([一二三四五六七八九])千)?(零?)(?:([一二三四五六七八九])百)?(零?)(?:([一二三四五六七八九]?)十)?(零?)([一二三四五六七八九])?$/u.exec(s);
  if(!m)return null;
  const d=c=>c?calDigits.indexOf(c):0;
  const n=d(m[1])*1000+d(m[3])*100+(m[5]===''?1:d(m[5]))*10+d(m[7]);
  // Round-trip the unit spelling to reject extra or missing zeros.
  const canonical=(v,top)=>{
    if(v<10)return calDigits[v];
    const unit=v>=1000?1000:v>=100?100:10,hi=Math.floor(v/unit),lo=v%unit;
    return (top&&unit===10&&hi===1?'':calDigits[hi])+({1000:'千',100:'百',10:'十'})[unit]+
      (!lo?'':(lo<unit/10?'零':'')+canonical(lo,false));
  };
  return n&&s===canonical(n,true)?n:null;
}

const calMonthId=month=>{
  if(!calMonthName(month))return null;
  if(!/^[\d一二三四五六七八九十两零〇]+月$/u.test(month))return month;
  const n=calNumber(month.slice(0,-1));
  return calCount(n,48)?n+'月':null;
};
const calPrefix=/^(?:故事时间|剧情时间|当前日期|当前时间|日期|时间)[：:][ \t]*/u;
const calYear=/^(?:([\p{Script=Han}A-Za-z]{1,12}(?:历|曆|纪元|紀元|纪|紀))[ \t]*[·・]?[ \t]*)?(?:第[ \t]*)?([0-9０-９一二三四五六七八九零〇○两十百千]{1,9})[ \t]*年[ \t]*[·・，,]?[ \t]*/u;
const calStamp=/^((?:[\p{Script=Han}A-Za-z]{1,12}|[0-9０-９]{1,2})月)[ \t]*[·・]?[ \t]*(第|初)?[ \t]*([0-9０-９一二三四五六七八九零〇两十百]{1,6})(?:[ \t]*(日|号|號))?/u;
const calClock=/^[ \t·]*(?:(?:凌晨|清晨|早晨|上午|中午|下午|傍晚|晚上|深夜)[ \t]*)?(?:[01]?\d|2[0-3])[:：][0-5]\d(?:[:：][0-5]\d)?(?=$|[ \t\n\r，。】\]])/u;

export function customDate(text){
  if(typeof text!=='string')return null;
  // Limit matching to the opening heading, even on very long story rows.
  const start=text.slice(0,384).trimStart().replace(calPrefix,'');
  const close=start[0]==='【'?'】':start[0]==='['?']':'';
  const body=close?start.slice(1).replace(/^[ \t]+/u,'').replace(calPrefix,''):start;
  const y=calYear.exec(body),era=y?.[1]||'',year=y?calNumber(y[2],true):null;
  if(!calValidEra(era)||y&&!calCount(year,999999))return null;
  const m=calStamp.exec(y?body.slice(y[0].length):body);
  if(!m||!m[4]&&m[2]!=='初')return null;
  const month=calAscii(m[1]).replace(/^0(?=\d月$)/u,''),day=calNumber(m[3]),key=calMonthId(month);
  if(!key||!era&&/^\d/u.test(key)||!calCount(day,m[2]==='初'?10:999))return null;
  const label=body.slice(0,(y?.[0].length||0)+m[0].length);
  if(label.length>80)return null;
  let rest=body.slice(label.length).replace(calClock,'');
  if(close){
    rest=rest.replace(/^[ \t]+/u,'');
    if(!rest.startsWith(close))return null;
    rest=rest.slice(1);
  }else if(rest&&!/^[，,。：:！\s·]/u.test(rest))return null;
  // A range, competing date or retrospective is not a current heading.
  // Two consecutive date headings do not establish a unique opening day.
  const nextLine=/^[ \t]*[\n\r][\s【\[]*([^\n\r]+)/u.exec(rest);
  if(nextLine&&/^[\p{Script=Han}A-Za-z０-９\d ：:·・]{0,32}月[ \t]*(?:第|初)?[ \t]*[一二三四五六七八九十百零〇两0-9０-９]{1,6}[ \t]*(?:日|号|號)|^\d{4}[-/.]\d/u.test(nextLine[1]))return null;
  const clause=rest.split(/[。！\n\r]/u,1)[0];
  if(calUncertain.test(clause)||/^[，,：:\s·]*(?:或|(?:之|以)[前后]|[前后](?=$|[，,。\s])|还是|[-~～—/]|[0-9０-９]+[:：])/u.test(clause)||
     /[0-9０-９一二三四五六七八九十百零〇](?:日|号|號)|\d{1,6}[-/.]\d{1,2}[-/.]\d|第[一二三四五六七八九十0-9]+天/u.test(clause))return null;
  return {era,year,month,day,label};
}

// Table order is significant. Never sort or fill missing months.
export function parseMonths(text){
  if(typeof text!=='string'||text.length>2048)throw Error('月份设置最多填写 2048 个字符。');
  if(!text.trim())return [];
  const rows=text.trim().split(/\r\n?|[\n,，、;；]/u);
  if(rows.length>48)throw Error('最多设置 48 个月份。');
  const seen=new Set();
  return rows.map((v,i)=>{
    const m=/^((?:[\p{Script=Han}A-Za-z]{1,12}|\d{1,2})月)\s*[:：=]?\s*(\d{1,3})\s*[天日]?$/u.exec(calAscii(v.trim()));
    const name=m&&calMonthId(m[1]);
    if(!name||!calCount(+m[2],999))
      throw Error('第 '+(i+1)+' 个月份需要月名和 1 到 999 之间的整数天数，例如「霜月 30」。');
    if(seen.has(name))throw Error('月份「'+m[1]+'」重复了，请检查月份顺序。');
    seen.add(name);
    return {name:m[1],days:+m[2]};
  });
}

function calDateKey(date){
  if(!date||!calValidEra(date.era)||(date.year!==null&&!calCount(date.year,999999))||!calCount(date.day,999))return null;
  const key=calMonthId(date.month);
  return !date.era&&/^\d/u.test(key)?null:key;
}

export function projectDay(anchor,storyDay,months,current){
  const first=calDateKey(anchor),last=calDateKey(current);
  if(!first||!last||!calCount(storyDay,999999)||
     !Array.isArray(months)||months.length>48||anchor.era!==current.era||
     (anchor.year===null)!==(current.year===null))return null;
  const years=current.year===null?0:current.year-anchor.year;
  let delta=current.day-anchor.day;
  if(!months.length){
    if(years!==0||first!==last)return null;
  }else{
    let days=0,from=null,to=null;
    const seen=new Set();
    for(const entry of months){
      const name=calMonthId(entry?.name);
      if(!name||!calCount(entry.days,999)||seen.has(name))return null;
      seen.add(name);
      if(name===first&&anchor.day<=entry.days)from=days;
      if(name===last&&current.day<=entry.days)to=days;
      days+=entry.days;
    }
    if(from===null||to===null)return null;
    delta+=years*days+to-from;
  }
  return calCount(storyDay+delta,999999)?storyDay+delta:null;
}
