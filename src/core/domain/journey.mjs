// Verified story time only. All ids in a model response are lookups, never
// new evidence. Do not infer a start date from a quest, turn count or retry.
export function elapsedSince(log,world,start,through,ignore){
  if(log?.version!==1||!Number.isSafeInteger(log.through)||log.through< -1||!Array.isArray(log.base)||!Number.isSafeInteger(start)||start<0||start<log.through||
    !Number.isSafeInteger(through)||through<start||!log.rows)return null;
  let ms=0;
  for(const [key,value] of Object.entries(log.rows)){
    const floor=Number(key);
    if(!Number.isSafeInteger(floor)||floor<=log.through||String(floor)!==key)return null;
    if(floor<=start||floor>through||ignore?.(floor))continue;
    const row=typeof value==='number'?{world:'当前世界',ms:value}:value;
    if(row?.world!==world)continue;
    if(row.issue||!Number.isSafeInteger(row.ms)||row.ms<0||!Number.isSafeInteger(ms+row.ms))return null;
    ms+=row.ms;
  }
  return ms;
}

const length=/(?:(?:\d+(?:\.\d+)?|[零一二两三四五六七八九十]{1,3})\s*(?:小时|分钟|min|秒|天|周|h|m|s)\s*){1,5}|半小时/gu;
export function requiredMs(lines,parse){
  let ms=0;
  for(const line of lines){
    if(/(?:小时|天)半|(?:小时|天|分钟)(?:到|至|或|以上或以下)|[-~～]\s*\d+\s*(?:小时|分钟)/u.test(line))return null;
    for(const [value] of line.matchAll(length)){
      const actual=parse(value==='半小时'?'30分钟':value);
      if(!actual||actual<0)return null;
      ms=Math.max(ms,actual);
    }
  }
  return ms||null;
}

export const outcomeText=text=>trip.test(text)&&!prep.test(text);
const decisive=/通关|完成主线|主线.{0,5}(?:完成|失败)|任务结算|副本结算|返回主城|发放.{0,6}奖励|强制回归|领取.{0,5}奖励|解锁下一|跨界传|跨世界联/u;
const exclusive=/(?:占据|占下|用完|独占|抢到|拿下|抢先|抢走|耗尽|用掉|占用|取消|获得|夺得|耗掉|毁掉|错过|失去|剥夺|锁死|截断|封死).{0,18}(?:唯一|最后一个|仅剩|仅有|参赛资格|全部名额)|(?:唯一|最后一个|仅剩|仅有).{0,16}(?:被占|已用|错过|耗尽|取消|失效|作废)|(?:其他人|其余队伍|玩家).{0,12}失去.{0,8}资格/u;
const irreversible=/永久死亡|角色死亡|主角死亡|玩家死亡|彻底覆灭|抹杀玩家|幕后身份曝光|揭露.{0,6}幕后/u;
export const withoutNegation=t=>String(t||'').replace(/(?:还没有|没有|尚未|并未|未能|没能)(?:通关|完成主线|完成任务结算|返回主城|领取奖励|发放奖励)/gu,'');
const reserved=/(?:由|交给|归|仅限|只能由)(?:原卡|角色卡|主线|正文|协议|战斗系统|系统)(?:负责|处理|判定|裁决|结算|决定)|(?:原卡|角色卡|主线|协议|系统)(?:负责|独占|裁决|结算)/u;
const subjects=['名额','排名','竞拍','资格','胜负','积分','通关','阶段','进度','资源','竞争','对手行动','奖励','结局'];
export function ownership(text,env){
  const claim=withoutNegation(text);
  if(exclusive.test(claim))return '不得占用玩家唯一机会';
  if(irreversible.test(claim))return '重大后果需另行核实';
  if((env.locked||env.reserveSettlement)&&decisive.test(claim))return '结算归原卡';
  if(!claim||!(env.fullRules??env.rules))return '';
  for(const line of (env.fullRules??env.rules).split(/[。！？\n；]/u)){
    if(!reserved.test(line))continue;
    if(subjects.some(x=>line.includes(x)&&claim.includes(x))||decisive.test(claim)&&/结算/.test(line))return '此事已有裁决规则';
  }
  return '';
}

export function activeFact(state,id,world,floor){
  if(!id||typeof id!=='string')return;
  const record=state.facts.find(f=>f.id===id);
  const interval=state.clock?.timeline?.rows?.[record?.floor];
  if(!record?.world&&interval!=null&&(typeof interval==='number'?'当前世界':interval.world)!==world)return;
  if(!record||typeof record.content!=='string'||record.retracted||record.isFalse||record.pendingHistory||record.world&&record.world!==world||
     !Number.isSafeInteger(record.floor)||record.floor<0||record.floor>floor||
     state.facts.some(f=>f!==record&&(f.id===id||!f.retracted&&f.supersedesFactId===id&&f.floor<=floor)))return;
  return record;
}

export function proof(state,knowledge,actor,id,world,floor){
  const fact=activeFact(state,id,world,floor);
  if(!fact||!actor||actor.world&&actor.world!==world)return;
  const view=knowledge.get(actor.id,id);
  if(!view?.original||view.grant?.knownAtFloor>floor||!['ACTOR','WITNESS','HISTORY'].includes(view.kind)&&!view.grant?.faithful)return;
  return fact;
}

const trip=/(?:远行结束|救援成功|救援完成|赶路完毕|赶至|已经赶往|顺利进入|抵达|到达|赶到|赶回|赶赴|进入第|登上第|前往.{1,16}并|完成.{0,6}(?:远行|长途|救援)|送达|到期|已经到|穿过.{1,10}抵|成功开门)/u;
const prep=/^(?:准备|计划|打算|考虑|打听|调查|查看|观察|尝试|询问|正在准备|想要|还没|尚未|没有)/u;
const departure=/出发|动身|启程|上路|出门|踏上|开始(?:赶路|徒步|攀登|救援|行驶|航行)|正在(?:前往|赶路|路上|救援)|进入通道/u;
const speculative=/尚未|没有|假如|如果|打算|计划|据说|听说|预计|也许|或许|尚需确认|无法|未曾|取消/u;
const wait='行动的耗时或路线尚未核实';

export function checkTrip(row,actor,{state,env,floor,knowledge,duration},fallback){
  const what=String(row.what||'').trim().replace(/[。！？]+$/u,'');
  const location=state.places.find(p=>p.id===actor?.place)?.name;
  const target=row.what?row.where:row.to;
  const moved=target&&location&&target!==location;
  const acts=trip.test(what)&&(!prep.test(what)||/[，。；、]|并且|随后|已经|成功/u.test(what));
  if(!moved&&!acts&&(!row.to||target===location))return '';
  if(/期限|到期|送达/.test(what))return wait;
  if(typeof target!=='string'||!location)return wait;
  const basis=proof(state,knowledge,actor,row.basisFactId||fallback,env.world,floor);
  if(!basis||basis.floor>=floor)return wait;
  const places=state.places.filter(p=>p.name===target);
  if(!target||places.length!==1||places[0].world&&places[0].world!==env.world)return wait;
  const dest=target, placed=state.places.filter(p=>p.name&&what.includes(p.name)&&p.name!==location);
  if(placed.length&&!placed.some(p=>p.name===dest))return wait;
  const lines=value=>String(value).split(/[。！？\n；]/u).filter(t=>t.includes(dest)&&!speculative.test(t));
  const active=lines(basis.content).find(t=>departure.test(t)&&t.includes(actor.name));
  if(!active||location!==dest&&!active.includes(location))return wait;

  // A previous offstage departure can start the journey. It cannot invent
  // the route, permission, time cost or a key that only occurs in that action.
  const original=basis.origin==='sim'?proof(state,knowledge,actor,basis.advanceBasis,env.world,basis.floor):basis;
  if(!original||original.origin==='sim'||original!==basis&&
     (basis.entities?.[0]!==actor.id||original.floor>=basis.floor))return wait;
  const ground=lines(original.content).find(t=>t.includes(actor.name)&&t.includes(location));
  if(!ground)return wait;
  const rules=(env.permissions??env.rules??'').split(/[。！？\n；]/u).filter(t=>t.includes(dest));
  if(env.reserveRoute&&/隐藏|副本|第[一二三四五六七八九十百\d]+层/.test(dest+what))return wait;
  if(rules.some(t=>/禁止进入|不可进入|未开放|不得进入|封闭|禁止通行|不允许|禁止自行/u.test(t)))return '当前路线未开放';
  if(/隐藏|副本|第[一二三四五六七八九十百\d]+层/.test(dest+what)){
    if(!rules.some(t=>/允许|可自行|可自由|可进入/.test(t))||!/(?:掌握|获得|拿到|得到|持有|找到).{0,10}(?:线索|钥匙|地图|通行证)/.test(ground))
      return '缺少原卡许可或路线线索';
  }
  for(const text of [...rules,ground]){
    for(const [,skill] of text.matchAll(/(?:需要|必须|要求|须)(?:掌握|具备|会使用|会|使用)([^，,。；、\s]{1,18})/gu)){
      if(!actor.abilities?.includes(skill))return '缺少行动所需能力';
    }
  }
  const ms=requiredMs([ground,...rules],duration);
  if(/救援/.test(what)&&!/救援/.test(active))return wait;
  const known=knowledge.get(actor.id,basis.id).grant.knownAtFloor;
  if(!Number.isSafeInteger(known))return wait;
  const start=Math.max(basis.floor,known);
  const delta=elapsedSince(state.clock?.timeline,env.world,start,floor);
  if(!ms||delta===null||delta<ms||state.living?.worlds?.some(w=>w.name===env.world&&w.clockIssue))return wait;
  if(state.facts.some(f=>f.journey&&f.advanceBasis===basis.id&&f.entities?.[0]===actor.id))
    return '这次行程已有记录';
  return {from:actor.place,to:places[0].id,world:env.world,start,ms,basis:basis.id};
}
