// Read-only calendar projection. The ordinal is an anchor in this story,
// never the day of the month. No host clock, task counters or calendar writes.
import {stampOf,looksDated} from './time-evidence.mjs';

import {parseDate,compareDate} from './calendar-date.mjs';

// Recognise only a leading date. Never scan the event for a deadline.
export const localPrefix=/^(?:[【\[])?(?:[\p{Script=Han}A-Za-z\d]{0,24}年\s*)?[\p{Script=Han}A-Za-z\d]{1,12}月\s*(?:初|第)?[一二三四五六七八九十百零两\d]+[日号號]/u;
const DAY=86400000;
const skip=/^(?:时间跳转|次日|翌日|隔天|第二天后|[一二三四五六七八九十百两半\d]+(?:个)?(?:小时|天|日|周|星期|月|年)后|(?:过了|经过|时间流逝))/u;

export function calendarTarget(s){
  const t=stampOf(s,true);
  if(!t&&typeof s==='string'&&localPrefix.test(s)){
    const match=/^(.{1,70}?[日号號](?:[ \t]*(?:凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|深夜)?\d{1,2}[:：]\d\d)?[】\]]?)(?=$|[，,。！、\s])/u.exec(s);
    const local=match&&parseDate(match[1]);
    const rest=local?s.slice(match[0].length).replace(/^[，,。！、\s]+/u,''):'';
    if(!local||/^(?:\d+[:：]|凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|深夜|以前|之前|之后|或|至|到期)/u.test(rest))return {invalid:true};
    return {local,rest};
  }
  if(!t)return null;
  if(t.invalid)return {invalid:true};
  return t;
}

const empty=issue=>({day:null,date:null,ms:null,dayFloor:null,issue});
// Fold selected, eligible story rows in order. Only connect a day label to
// a date on that row or to the verified start of its consecutive turn.
export function calendarStep(latest,row,observation,explicit,allowHeader=true){
  const {current={},previous={},issue,world,elapsed}=observation;
  const conflict=reason=>({...empty('conflict'),reason,sourceFloor:row.floor});
  if(issue||current.ambiguous||previous.ambiguous)
    return conflict(observation.reason||(current.ambiguous||previous.ambiguous?'fields':null));
  if(current.zone&&current.zone!==world)return empty('world');
  const text=row.text.trim();
  const prefix=explicit?text.replace(/^(?:故事时间[：:]\s*)?[【\[]?第[一二三四五六七八九十零两\d]+[天日][】\]，,：:\s]*/u,''):text;
  const head=allowHeader?stampOf(prefix,true):null;
  const cardDays=new Set((current.ordinals||[]).map(label=>ordinal('第'+label.replace(/^第|[天日]$/gu,'')+'天')));
  const cardDay=cardDays.values().next().value;
  if(cardDays.has(null)||cardDays.size>1||cardDay&&explicit&&cardDay!==explicit)return conflict('dayFields');
  const direct=explicit??cardDay;
  const end=stampOf(current.time);
  const sameZone=(!current.zone&&!previous.zone||current.zone&&current.zone===previous.zone);
  const start=sameZone?stampOf(previous.time):null;
  const spanning=previous.zone&&previous.zone!==world;
  if(spanning)latest=empty('world');
  if(head?.invalid||end?.invalid||start?.invalid)return conflict('calendar');
  if(head?.date!=null&&end?.date!=null&&head.date!==end.date)return conflict('bodyCard');
  // Two explicit timestamps on the same civil day can establish the day,
  // even when they cannot establish a minute. Never choose the later hour.
  const hour=head?.ms!=null&&end?.ms!=null&&head.ms!==end.ms;
  const ms=hour?null:end?.ms??head?.ms??null;
  const date=end?.date??head?.date??null;
  if(end?.time!=null&&ms!=null&&end.time!==ms%DAY)return conflict('bodyCard');
  if(start?.date!=null&&date!=null&&(date<start.date||ms!=null&&start.ms!=null&&ms<start.ms))return conflict('reverse');
  if(start?.ms!=null&&ms!=null&&elapsed!=null&&ms-start.ms!==elapsed)return conflict('span');
  if(start?.date!=null&&latest.date!=null&&(start.date<latest.date||
      start.ms!=null&&latest.ms!=null&&start.ms<latest.ms))return conflict('order');
  if(date!=null&&latest.date!=null&&(date<latest.date||
      ms!=null&&latest.ms!=null&&ms<latest.ms))return conflict('order');
  if(!direct&&date==null){
    if(end?.time!=null&&latest.ms!=null&&end.time<latest.ms%DAY)return empty('gap');
    if(skip.test(text)||elapsed>0||start?.date!=null||!allowHeader&&looksDated.test(text))return empty('gap');
    return latest;
  }
  // An undated label cannot be paired with the end date of a later turn.
  // A same-world, complete start/end pair can bridge the immediately prior label.
  const origin=latest.date??(start?.ms!=null&&ms!=null&&latest.dayFloor===row.floor-2?start.date:null);
  const derived=latest.day!=null&&origin!=null&&date!=null?latest.day+date-origin:null;
  if(direct!=null&&(derived!=null?derived!==direct:latest.day!=null&&direct<latest.day))return conflict('ordinal');
  const day=direct??derived;
  const fromBody=!!(head||explicit),fromCard=!!(cardDay||end?.date!=null);
  return {date,ms,day,dayFloor:row.floor,issue:hour?'hour':day==null?'anchor':null,
    source:fromBody&&fromCard?'both':fromBody?'body':'card',
    origin:direct?row.floor:latest.origin,spans:date!=null&&start?.date!=null&&date!==start.date};
}

export const unknownCalendar=()=>empty(null);

export function compareMoment(moment,target){
  if(!target||target.invalid||!moment)return null;
  if(target.local){
    const a=moment.local,b=target.local;
    if(!a)return null;
    const diff=compareDate(a,b,moment.table);
    if(diff==null||!diff&&b.minute!=null&&a.minute==null)return null;
    return Math.sign(diff);
  }
  if(moment.date==null)return null;
  if(target.date!==moment.date)return Math.sign(moment.date-target.date);
  if(target.ms==null)return 0;
  return moment.ms==null?null:Math.sign(moment.ms-target.ms);
}

const cn='零一二三四五六七八九';
export function ordinal(s){
  const num=/^(?:故事时间[：:]\s*)?第([一二三四五六七八九十零两\d]{1,4})[天日](?!期)/u.exec(s)?.[1]?.replace('两','二');
  if(!num)return null;
  if(/^\d+$/.test(num))return Number(num)||null;
  if(num.length===1&&cn.indexOf(num)>0)return cn.indexOf(num);
  if(!/^[一二三四五六七八九]?十[一二三四五六七八九]?$/.test(num))return null;
  const [hi,lo]=num.split('十');
  return 10*(hi?cn.indexOf(hi):1)+(lo?cn.indexOf(lo):0);
}
