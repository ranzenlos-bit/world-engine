// Reader-only calendar math. No host clock, elapsed-time ledger or world state.
import {customDate,parseMonths} from './custom-calendar.mjs';
import {instant} from './time-evidence.mjs';

const integer=Number.isSafeInteger;
const pad=n=>String(n).padStart(2,'0');
const digits=s=>s.replace(/[０-９]/gu,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0));
const civilMonth=/^\d{1,2}月$/u;
const civil=d=>!d.era&&civilMonth.test(d.month);
const leap=y=>y%4===0&&(y%100!==0||y%400===0);
const lengths=y=>[31,y===null||leap(y)?29:28,31,30,31,30,31,31,30,31,30,31];
const clock=minute=>minute===null?'':' '+pad(Math.floor(minute/60))+':'+pad(minute%60);
const dateText=d=>d.era+(d.year===null?'':d.year+'年')+d.month+d.day+'日';
const prefix=/^(?:故事时间|剧情时间|当前日期|当前时间|日期|时间)[：:]\s*/u;
const suffix=/(?:(?:周|星期|礼拜)[一二三四五六日天](?:[ \t]*[·・,-])?[ \t]*)?((?:(?:凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|深夜)[ \t]*)?\d{1,2}[:：]\d{2}(?:[:：]\d{2})?)$/u;
const weekday=/(?:[ \t]*[·・,-])?[ \t]*(?:周|星期|礼拜)[一二三四五六日天]$/u;

// Use the existing calendar's Chinese numeral grammar for matching table names.
function monthKey(name){
  if(civilMonth.test(name))return Number(name.slice(0,-1))+'月';
  if(!/^[一二三四五六七八九十两零〇]+月$/u.test(name))return name;
  const n=customDate('霜月'+name.slice(0,-1)+'日')?.day;
  return n?n+'月':null;
}

function datePart(raw){
  const iso=/^(\d{4})([-./])(\d{1,2})\2(\d{1,2})$/u.exec(raw);
  if(iso)return {era:'',year:+iso[1],month:+iso[3]+'月',day:+iso[4]};
  const compact=raw.replace(/\s+(?=[年月日号號])/gu,'');
  if(/年\s*-/u.test(compact)!==/月\s*-/u.test(compact))return null;
  const s=compact.replace(/([年月])\s*-\s*/gu,'$1');
  // Numeric month names without an era are intentionally outside customDate.
  // Supply a private grammar prefix while parsing, then remove it completely.
  const bare=/^(?:\d{1,2}|[一二三四五六七八九十两]{1,3})月/u.test(s);
  const plain=/^(?:[0-9一二三四五六七八九零〇○两十百千]{1,9}年\s*)(?:\d{1,2}|[一二三四五六七八九十两]{1,3})月/u.test(s);
  const token=(bare?'中土历1年':plain?'中土历':'')+s;
  const found=customDate(token);
  if(!found||found.label!==token)return null;
  const month=monthKey(found.month);
  if(!month)return null;
  const {era,year,day}=found;
  return {era:bare||plain?'':era,year:bare?null:year,month,day};
}

// Consume a single isolated field or date heading. Story prose and its source
// selection stay with the caller, so an event or a date range cannot win here.
export function parseDate(text){
  if(typeof text!=='string'||text.length>384)return null;
  let s=digits(text.trim()).replace(prefix,'').replace(/，/gu,',');
  if(s[0]==='【'&&s.endsWith('】')||s[0]==='['&&s.endsWith(']'))s=s.slice(1,-1).trim().replace(prefix,'');
  if(/[\n\r]|此前|过去|之前|以后|回溯|那年|梦境|出生|截至|直到|到了|日期为|当前|原定|已是|时间为/u.test(s))return null;
  const time=suffix.exec(s);
  let minute=null;
  if(time){
    const parsed=instant(time[1].trim());
    if(!parsed||parsed.date)return null;
    minute=Math.floor(parsed.ms/60000);
    const before=s.slice(0,time.index);
    if(!/[日号號\sT·・,-]$/u.test(before))return null;
    s=before.trimEnd().replace(/[T·・,-]$/u,'').trimEnd();
  }else s=s.replace(weekday,'').trimEnd();
  const explicit=/^(?:公历|公曆|公元|西历|西曆)\s*/u;
  const d=datePart(s.replace(explicit,''));
  if(!d||d.year!==null&&d.year<1||d.day<1||explicit.test(s)&&!civil(d))return null;
  if(civil(d)){
    const max=lengths(d.year)[Number(d.month.slice(0,-1))-1];
    if(d.year>9999||!max||d.day>max)return null;
  }
  const label=(/[一二三四五六七八九十百千〇]/u.test(s)?s:dateText(d))+clock(minute);
  return label.length<=80?{...d,minute,label}:null;
}

function valid(d){
  if(!d||typeof d.era!=='string'||typeof d.month!=='string'||d.era.length>16||d.month.length>13||
    d.year!==null&&!integer(d.year)||!integer(d.day)||
    d.minute!==null&&(!integer(d.minute)||d.minute<0||d.minute>=1440))return false;
  const q=parseDate(dateText(d));
  return q&&q.era===d.era&&q.year===d.year&&q.month===d.month&&q.day===d.day;
}

const total=values=>values.reduce((a,b)=>a+b,0);
function beforeYear(year){
  const n=year-1;
  return n*365+Math.floor(n/4)-Math.floor(n/100)+Math.floor(n/400);
}
function yearOf(index){
  let lo=1,hi=10000;
  if(index<0||index>=beforeYear(hi))return null;
  while(hi-lo>1){
    const mid=Math.floor((lo+hi)/2);
    if(beforeYear(mid)>index)hi=mid;else lo=mid;
  }
  return lo;
}

// Build a bounded annual cycle only for calendars with known month lengths.
function place(d,table,year=d.year){
  let days,names,start;
  if(civil(d)){
    days=lengths(year);
    names=days.map((_,i)=>(i+1)+'月');
    start=beforeYear(year);
  }else{
    let rows;
    try{rows=parseMonths(table)}catch{return null}
    days=rows.map(r=>r.days);
    names=rows.map(r=>monthKey(r.name));
    start=(year-1)*total(days);
  }
  const at=names.indexOf(d.month);
  if(at<0||d.day>days[at])return null;
  return {index:start+total(days.slice(0,at))+d.day-1,days,names};
}

function move(d,delta,table,year){
  const base=place(d,table,year);
  if(!base)return null;
  const target=base.index+delta;
  let offset,days;
  if(civil(d)){
    year=yearOf(target);
    if(year===null)return null;
    offset=target-beforeYear(year);
    days=lengths(year);
  }else{
    days=base.days;
    const span=total(days);
    year=Math.floor(target/span)+1;
    offset=target-(year-1)*span;
    if(d.year!==null&&(year<1||year>999999))return null;
  }
  let i=0;
  while(offset>=days[i])offset-=days[i++];
  return {era:d.era,year:d.year===null?null:year,month:base.names[i],day:offset+1};
}

const sameMonth=(a,b)=>a.era===b.era&&a.year===b.year&&a.month===b.month;

// With no year, a civil result must agree for all possible leap-year contexts.
// A custom month of unknown length can extend only as far as an observed day.
export function shiftDate(d,deltaMinutes,table='',seen=null){
  if(!valid(d)||!integer(deltaMinutes)||d.minute===null&&deltaMinutes%1440)return null;
  const value=(d.minute??0)+deltaMinutes;
  if(!integer(value))return null;
  const delta=Math.floor(value/1440);
  const minute=d.minute===null?null:value-delta*1440;
  let point;
  if(!civil(d)&&!table){
    const bound=seen&&valid(seen)&&sameMonth(d,seen)?Math.max(d.day,seen.day):d.day;
    const day=d.day+delta;
    if(day<1||day>bound)return null;
    point={era:d.era,year:d.year,month:d.month,day};
  }else{
    point=move(d,delta,table,d.year??2000);
    if(!point)return null;
    if(civil(d)&&d.year===null){
      // A known Feb 29 is itself evidence that this year is leap.
      if(Math.abs(delta)>365)return null;
      if(d.month!=='2月'||d.day!==29){
        for(const year of [2001,2002,2003]){
          const other=move(d,delta,table,year);
          if(!other||!sameMonth(point,other)||point.day!==other.day)return null;
        }
      }
    }
  }
  const label=dateText(point)+clock(minute);
  return valid({...point,minute})?{...point,minute,label}:null;
}

// Compare the common precision only. A missing clock is never midnight.
// A nonzero result is signed days (fractional when both minutes are known).
export function compareDate(a,b,table=''){
  if(!valid(a)||!valid(b)||a.era!==b.era||civil(a)!==civil(b)||(a.year===null)!==(b.year===null))return null;
  let span;
  if(!civil(a)&&!table){
    if(!sameMonth(a,b))return null;
    span=a.day-b.day;
  }else{
    const end=place(a,table,a.year??2000),start=place(b,table,b.year??2000);
    if(!end||!start)return null;
    span=end.index-start.index;
    if(civil(a)&&a.year===null){
      const x=place(a,table,2001),y=place(b,table,2001);
      if(x&&y&&x.index-y.index!==span)return null;
    }
  }
  return a.minute===null||b.minute===null?span:(span*1440+a.minute-b.minute)/1440;
}
