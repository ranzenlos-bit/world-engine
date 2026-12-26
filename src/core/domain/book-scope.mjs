// One source at a time. Host selection is evidence of a prompt candidate,
// never a grant to a character. Never evaluate a card or parse the whole prompt.
import {isServiceRuleText} from './limited-service.mjs';
import {isDailyRuleText} from './daily-changes.mjs';
const template=/<%|%>|{{|}}|^\s*@@/m;
const privateText=/秘密|机密|私密|仅.{0,12}知(?:道|晓|情)|隐藏身份|不可公开|尚未公开|剧透/;
const disabled=e=>!e||e.disable||e.disabled||e.enabled===false;
const uid=e=>Number.isSafeInteger(e.uid)&&e.uid>=0?String(e.uid):
  typeof e.uid==='string'&&e.uid.trim()?e.uid:'';
const signature=e=>JSON.stringify([e.comment,e.name,e.content,e.constant,e.key,e.keysecondary,e.selective,
  e.selectiveLogic,e.disable,e.enabled,e.disabled,e.group,e.probability,e.useProbability,e.delay,e.triggers]);
function unique(entries,name){
  const map=new Map();
  for(const e of entries){
    if(!e||e.world!==name||!uid(e))continue;
    const key=uid(e);
    map.set(key,map.has(key)?null:e);
  }
  return map;
}
// Called before pre-processing, then once with the host's activated entries.
// A missing/ambiguous identity or unchanged template cannot prove a branch.
export function observe(data,name){
  if(!name||!data)return;
  const rows=['characterLore','globalLore','chatLore','personaLore'].flatMap(k=>Array.isArray(data[k])?data[k]:[]);
  const before=new Map();
  for(const [id,e] of unique(rows,name))if(!disabled(e))before.set(id,signature(e));
  if(!before.size)return;
  return entries=>{
    if(!Array.isArray(entries))return;
    const selected=new Map();
    for(const [id,e] of unique(entries,name)){
      if(!disabled(e)&&before.has(id)&&typeof e.content==='string'&&!template.test(e.content))
        selected.set(id,e.content);
    }
    if(!selected.size)return;
    return (source,e)=>{
      if(source!==name||!uid(e)||before.get(uid(e))!==signature(e))return;
      const value=selected.get(uid(e));
      if(value===e.content||/^\s*@@preprocessing\b/m.test(e.content)&&/<%/.test(e.content))return value;
    };
  };
}

const date=/(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?/g;
function day(text){
  const all=[...String(text||'').matchAll(date)];
  if(all.length!==1)return;
  const [_,y,m,d]=all[0].map(Number);
  const max=[0,31,y%4===0&&(y%100!==0||y%400===0)?29:28,31,30,31,30,31,31,30,31,30,31];
  if(y>0&&d>=1&&d<=max[m])return y*10000+m*100+d;
}
function condition(text,ctx){
  if((text.match(/(?:适用世界|限定世界|适用副本|限定副本)\s*[:：]/g)||[]).length>1)return 'pending';
  const area=text.match(/(?:适用世界|限定世界|适用副本|限定副本)\s*[:：]\s*([^。；，\n]+)/);
  if(area&&(ctx.foreign||ctx.ambiguous||!ctx.zone||ctx.zone!==area[1].trim()||area[0].includes('副本')&&!ctx.inside))return 'pending';
  if(/生效日|生效时间|起生效|开始生效|起执行|起适用|后生效|起启用|日起/.test(text)){
    const when=day(text),now=day(ctx.time);
    if(!when||!now||/\d{1,2}[:时]\d{1,2}/.test(text)||ctx.ambiguous||ctx.foreign||/到期|截至|失效|结束|后生效/.test(text))return 'pending';
    if(now<when)return 'later';
  }
  if(/(?:副本内|副本中|在副本|进入副本后|仅限副本)/.test(text)&&(!ctx.inside||ctx.foreign))return 'pending';
  if(/(?:等级达到|通关后|完成.{0,12}后|未解锁|仅限等级|如果|假如|尚未生效|条件满足|解锁后|才可|仅当|仅在|仅适用|前提是|满足.{0,8}后)/.test(text))return 'pending';
}
// Unknown restrictions cannot supply facts or positive permissions. Keep
// only the affected decisions on hold, never publish the matched text.
function reserve(raw,risk,pending=true){
  if(/副本|主线|通关|结算|归原卡|由原卡|原卡负责/.test(raw))risk.add('settlement');
  if(/战斗协议|战斗结算|伤害公式|回合制|骰池|胜负.{0,8}判定/.test(raw))risk.add('battle');
  if(pending&&/流速|(?:外界|现实).{0,8}小时/.test(raw))risk.add('time');
  for(const line of raw.split(/[。！？；\n]/)){
    if(!/禁止|不得|不能|不允许|严禁|仅限|由原卡|只能由|不许|不可|不通|停用|禁用|无效|免死|不死/.test(line))continue;
    if(/传讯/.test(line))risk.add('magic');
    if(/手机|电话/.test(line))risk.add('phone');
    if(/星际通讯/.test(line))risk.add('space');
    else if(/通信|通讯/.test(line))risk.add('contact');
    if(/死亡|寿命|摧毁|毁灭|终老|免死|不死/.test(line))risk.add('loss');
    if(/晋升|修炼|突破|成长|强化|延寿/.test(line))risk.add('growth');
    if(/进入|通行|封闭|开放/.test(line))risk.add('route');
  }
}
const keyed=e=>e.constant===false||
  e.vectorized||e.group||e.delay||e.sticky||e.cooldown||e.triggers?.length||e.useProbability&&e.probability<100||
  e.characterFilter?.names?.length||e.characterFilter?.tags?.length;
export function project(source,ctx={},receipt){
  const entries=[],localRules=[],serviceRules=[],dailyRules=[],status={pending:0,later:0,selected:0,hidden:0,restricted:0};
  const risk=new Set();
  for(const row of source.data.entries){
    if(disabled(row)||!row.content?.trim())continue;
    const title=row.comment||row.name||row.title||'';
    const dynamic=template.test(row.content)||template.test(title)||[row.key,row.keys,row.keysecondary].some(x=>x&&template.test(String(x)));
    const legacyNames=row.constant==null&&!!(row.key?.length||row.keys?.length);
    const needs=dynamic||keyed(row)||legacyNames&&!ctx.manualNames;
    const text=needs?source.role==='bound'&&!source.review?receipt?.(source.name,row):undefined:row.content;
    let reason=typeof text!=='string'||template.test(title)||template.test(text)?'pending':
      !text.trim()?'hidden':condition(text,ctx);
    if(!reason&&(row.isSecret||row.private||row.isPublic===false||privateText.test(title+'\n'+text)))reason='restricted';
    if(reason){
      status[reason]++;
      if(reason==='pending'||reason==='restricted'){
        reserve(row.content,risk);
      }
      continue;
    }
    if(needs)status.selected++;
    // Preserve the source for diffing. Only a bounded, current view is consumed.
    if(needs){
      const resolved={uid:row.uid,comment:title,content:text};
      Object.defineProperty(resolved,'currentSelection',{value:true});
      if(!dynamic)Object.defineProperty(resolved,'nameOnly',{value:true});
      reserve(text,risk,false);
      entries.push(resolved);
    }else{
      entries.push(row);
      if(!source.review&&uid(row)){
        if(/标准报价|标准价格|统一报价|收费标准/.test(text))
          localRules.push({key:JSON.stringify([source.role,source.name,uid(row)]),text});
        if(isServiceRuleText(text))
          serviceRules.push({key:JSON.stringify([source.role,source.name,uid(row)]),text});
        if(isDailyRuleText(text))
          dailyRules.push({key:JSON.stringify([source.role,source.name,uid(row)]),text});
      }
    }
  }
  source.scope=status;
  return {...source.data,entries,localRules,serviceRules,dailyRules,limits:null,scopeRisks:[...risk]};
}
