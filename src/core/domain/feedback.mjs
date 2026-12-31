// Read-only projection. A proposed contact grants no knowledge or obligations.
import {isExpiredOrStaleFact} from './growth-evidence.mjs';
import {heardVersion} from './heard.mjs';
import {supports} from './causes.mjs';
import {activeFact,proof} from './journey.mjs';

const request=/邀请|求助|请求|委托|拜托|恳请|请你|请玩家|希望你|找你帮|请.{1,12}帮忙|接下任务|接取任务|接受任务/u;
const uncertain=/假如|如果|猜测|据说|听说|梦见|或许|可能|尚未|并未|没有|没能|未曾|并不|未能|不曾|[?？]/u;
const closed=/过期|逾期|已到期|超时|取消|作废|失效|已(?:经)?(?:完成|解决|结束|办妥|送达)|不再需要|自行处理了|自己解决了/u;
const refusal=/拒绝|婉拒|谢绝|明确放弃|不接(?:受)?|不愿意|不去|不帮/u;
const alternative=/已有他人|另有人|已经有人|(?:能|可以|能够|决定|选择)(?:自行|自己|另找|找别人)|有其他办法|无需帮助/u;
const motive=/信任|熟悉|认识|曾(?:经)?帮|约好|擅长|会修|懂得|只有|唯一|持有|掌握|负责|专长|有经验/u;
const pressing=/急需|迫在眉睫|危及|紧急|马上就要|即将决堤|来不及/u;
const unearned=/无依据|凭空|注定|强行(?:安排|引出)|必须(?:安排|引出|触发|反转|制造)|新的危机即将|危机将至|危机降临|强敌即将|突然出现更强|留下伏笔|未完待续|(?:预告|预言|预示).{0,8}(?:灾难|入侵)|(?:灾难|入侵|大战|大劫).{0,5}(?:将至|预告|即将|将要)|(?:天外来敌|更强的敌人).{0,8}(?:即将|将要|降临)|(?:原来|其实|竟然|反而|没想到).{0,24}(?:救了|害了|导致|造成|幕后|真凶)/u;
const concealed=/匿名|不知.{0,8}(?:身份|是谁)|不知道是谁|不认识|没有认出|素未谋面/u;
const validText=s=>typeof s==='string'&&s.trim()&&s.length<=64&&!/[<>[\]{}|\r\n“”「」"。！？!?]/u.test(s);
const asPlayer=(t,user)=>t.includes('玩家')||t.includes('你')||!!user&&t.includes(user);

export function ending(input){
  return typeof input==='string'&&!/^(?:大?结局)(?![。！吧了\s]|$)/u.test(input.trim())&&!/(?:不要|别|不想|不必|暂不|先不|拒绝|还没|不用).{0,6}(?:结束|结局|收尾|完结|大结局)|[?？“”「」]/u.test(input)&&
    /(?:请|想|帮我|直接|就|现在|该|可以|给我|^)(?:在这里|到这里|为故事|写个|写一个|写|自然|平静地|正式|好好|把故事|让故事|来个){0,3}(?:收尾|完结|大结局|结局|结束故事|结束这一章|画上句号)|故事到此结束|故事就到这里/u.test(input.trim());
}

// Reconstruct only from confirmed narrative on this branch. A refusal in the
// live user turn may suppress a suggestion but is never stored as acceptance.
export function responseTo(facts,topic,user){
  const result={offered:null,received:null,answered:null,promised:null,refused:null,closed:null};
  for(const f of facts){
    if(/[?？「」“”]|假如|如果|梦见|听说|猜测/u.test(f.content))continue;
    const t=f.content.split(/[，。！？\n]/u).filter(s=>s.includes(topic)&&!uncertain.test(s)).join('，');
    if(!t)continue;
    const note=k=>result[k]=Math.max(result[k]??-1,f.floor);
    if(closed.test(t))note('closed');
    if(!asPlayer(t,user))continue;
    if(/发出|提出|寄出|递出|发给|当面邀请/u.test(t)&&request.test(t))note('offered');
    if(/收到|收到了|读到|听到|听见|接到|签收/u.test(t)&&request.test(t))note('received');
    const player=[user,'玩家','你'].filter(Boolean).some(n=>t.includes(n)&&
      /^(?:已|已经|明确|正式|亲口|当面|直接|最终|再次|亲自|曾经|刚刚|[，, ])*(?:回复|回应|答复|拒绝|婉拒|谢绝|明确放弃|不接|不愿意|不去|不帮|答应|承诺|接受了委托|同意承担)/u.test(t.slice(t.indexOf(n)+n.length)));
    if(!player)continue;
    note('answered');
    if(refusal.test(t))note('refused');
    else if(/答应|承诺|接受了委托|同意承担/u.test(t))note('promised');
  }
  return result;
}

export function feedback(state,{world,floor,ids,user,input,knowledge,place,blocked=false}){
  const closing=ending(input);
  const current=f=>{const slot=state.clock?.timeline?.rows?.[f.floor];return !slot||f.world||(typeof slot==='number'?'当前世界':slot.world)===world};
  const retired=new Set(),unique=new Map();
  for(const f of state.facts){
    if(!f||f.retracted||f.pendingHistory||f.isFalse||!Number.isSafeInteger(f.floor)||f.floor<0||f.floor>floor||
       f.world&&f.world!==world||!current(f)||!f.id||typeof f.content!=='string')continue;
    if(f.supersedesFactId)retired.add(f.supersedesFactId);
    if(unique.has(f.id))retired.add(f.id);
    unique.set(f.id,f);
  }
  for(const id of retired)unique.delete(id);
  const facts=[...unique.values()].filter(f=>f.origin==='ep_delta'&&f.storyConfirmed&&!f.isSecret&&!f.requiresAbilities?.length);
  const recent=facts.filter(f=>floor-f.floor<=4);
  const busy=recent.some(f=>asPlayer(f.content,user)&&!uncertain.test(f.content)&&
    /正在(?:忙|救援|战斗|赶路|处理|抢救|逃离)|无暇|脱不开身|分身乏术/u.test(f.content));
  const disturbed=recent.some(f=>request.test(f.content)&&asPlayer(f.content,user)&&!uncertain.test(f.content));
  const shared=f=>ids.length&&knowledge.shared(ids,f.id)?.original&&ids.every(id=>{
    const at=knowledge.get(id,f.id)?.grant?.knownAtFloor;
    return Number.isSafeInteger(at)&&at>=f.floor&&at<=floor;
  });
  // Do not re-create a private appeal from the digest, arc text or a forwarded copy.
  const topics=(state.living?.signals||[]).filter(x=>x.world===world&&x.request).map(x=>x.request);
  const clean=t=>typeof t==='string'&&!request.test(t)&&!concealed.test(t)&&!unearned.test(t)&&
    !topics.some(k=>t.includes(k))&&!(closing&&/即将|也许|将会|下一步|打算|计划|伏笔|悬念|当前目标|临近节点|新线索/u.test(t));
  const ambient=t=>String(t||'').split(/(?<=[。！？!\n])/u).filter(clean).join('').trim();
  function offer(x){
    const topic=x.request;
    if(closing||blocked||x.world!==world||!Number.isSafeInteger(x.floor)||x.floor<0||x.floor>floor||!validText(topic)||topic.length<2||typeof x.text!=='string'||!x.text.includes(topic)||
       request.test(topic)||concealed.test(topic)||unearned.test(topic)||closed.test(topic)||
       !ids.length||!['当面','手机','传讯魔法','星际通讯','信件','口信'].includes(x.channel))return '';
    const people=state.actors.filter(a=>a.name===x.source||a.aliases?.includes(x.source));
    const a=people[0];
    if(people.length!==1||a.name!==x.source||a.alive===false||a.name===user||!ids.includes(a.id)&&x.channel==='当面')return '';
    if(x.channel==='当面'&&(!place||a.place!==place||!state.places.some(p=>p.id===place&&p.name===x.where)))return '';
    const f=proof(state,knowledge,a,x.basisFactId,world,x.floor);
    if(!f||!unique.has(f.id)||f.origin!=='ep_delta'||f.isSecret||f.requiresAbilities?.length||!f.storyConfirmed||
       !shared(f)||!Number.isSafeInteger(knowledge.get(a.id,f.id)?.grant?.knownAtFloor))return '';
    const line=f.content.split(/[。！？\n]/u).find(t=>t.includes(a.name)&&asPlayer(t,user)&&t.includes(topic)&&
      /需要|想请|希望|求助|委托|请求|邀请|急需/u.test(t)&&motive.test(t));
    if(!line||uncertain.test(f.content)||concealed.test(f.content)||alternative.test(f.content)||closed.test(line))return '';
    if(x.channel!=='当面'){
      const path=proof(state,knowledge,a,x.routeFactId,world,x.floor);
      if(!path||!path.content.includes(x.channel)||!path.content.includes(x.source)||uncertain.test(path.content)||
        /中断|不通|停运|断开|失效/u.test(path.content))return '';
      if(['口信','信件'].includes(x.channel)?!x.delayMs||!path.content.includes(x.where):
         !asPlayer(path.content,user)||!/接通|已读|实时/u.test(path.content))return '';
    }
    const status=responseTo(facts.filter(v=>v.floor>=f.floor),topic,user);
    if(Object.values(status).some(v=>v!==null)||input.includes(topic)&&refusal.test(input))return '';
    if(state.living.signals.some(y=>y.world===world&&(y.request===topic||y.request&&y.basisFactId===x.basisFactId)&&
        (Number.isSafeInteger(y.suggestedAt)&&y.suggestedAt>=f.floor||Number.isSafeInteger(y.delivered)&&y.delivered>=f.floor)))return '';
    if(facts.some(v=>v.floor>=f.floor&&v.content.includes(topic)&&alternative.test(v.content)))return '';
    const task=state.living?.tasks?.find(t=>t.world===world&&t.id===a.id);
    if(task?.deadlineFactId){
      const clock=state.living.worlds.find(w=>w.name===world);
      if(!clock||clock.clockIssue||!Number.isFinite(clock.hours)||!Number.isFinite(task.deadlineHour)||
         clock.hours>=task.deadlineHour||!activeFact(state,task.deadlineFactId,world,floor))return '';
    }
    if((busy||disturbed)&&!pressing.test(line))return '';
    const via=x.channel==='当面'?'当面':'通过'+x.channel;
    return a.name+'想'+via+'询问玩家是否愿意帮忙处理「'+topic+'」。是否提出取决于现场和人设，玩家可以自行决定如何回应。';
  }
  function consequence(f){
    if(!unearned.test(f.content))return clean(f.content);
    if(!/反而|竟然|没想到|原来|其实/u.test(f.content)||/即将|伏笔|预告|将要|强行|注定|必须/u.test(f.content))return false;
    if(uncertain.test(f.content)||!shared(f)||request.test(f.content)||concealed.test(f.content))return false;
    // A reversal needs an actual event with independently surviving causes.
    return supports(f).some(g=>g.length>0&&g.every(id=>{
      const cause=unique.get(id);
      return cause&&cause.floor<f.floor&&shared(cause)&&!cause.isSecret&&!cause.requiresAbilities?.length;
    }));
  }
  function personal(f,version){
    if(version.original)return shared(f)&&consequence(f);
    const heard=heardVersion(knowledge,ids,f,floor);
    return heard?.content===version.content&&clean(version.content);
  }
  const currentDetail=f=>unique.get(f.id)===f && !isExpiredOrStaleFact(f,state,world);
  return {closing,ambient,clean,offer,active:f=>unique.get(f.id)===f,currentDetail,shared,consequence,personal,world};
}
