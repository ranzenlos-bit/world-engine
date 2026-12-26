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
function instant(s){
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

export function elapsedEvidence({markup,body,previous,current},durationMs){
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
        const t=delta[k],ms=durationMs(t);
        if(ms===null){if(t!=null&&t!=='')invalid=true;continue;}
        if(/^(?:经过|流逝|\+)?\s*\d+(?:\.\d+)?\s*(?:分钟|小时|天|日|周)$/.test(t))legacy=ms;
        list.push(['tag',ms]);
      }
    }catch{return {issue:'tags',ms:0,legacy:0}}
  }
  // Restrict literal narrative jumps to an explicit leading time statement.
  const jump=/^(?:时间跳转[：:]\s*|(?:经过了?|过了|时间流逝了?)\s*)([^。！？；，,\n]{1,36})(?:[。！；，,\n]|$)|^([^。！？；，,\n]{1,32}后)(?:[，,。！\n]|$)/u.exec(body.trim());
  const next=jump&&body.trim().slice(jump[0].length).trim().split(/[。！？；\n]/u,1)[0];
  if(jump&&!(jump[2]&&/(?:将要|将会|即将|将于|也许|打算|如果|假如|预计|计划|可能|是否|会|才能|就要|要是|能否|记得|请|再来|将[在有到离开])/.test(next))){
    const ms=durationMs(jump[1]||jump[2]);
    if(ms!==null)list.push(['body',ms]);
  }
  const diff=between(previous,current);
  if(diff!==null)list.push(['variable',diff]);
  if(list.some(([,ms])=>ms<0||ms!==list[0][1]))return {issue:'conflict',ms:0,legacy};
  if(!list.length)return {source:invalid?'unclear':'none',ms:0,legacy};
  return {source:[...new Set(list.map(([type])=>type))].join('+'),ms:list[0][1],legacy};
}
