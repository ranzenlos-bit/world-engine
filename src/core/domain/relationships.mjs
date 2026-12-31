// Derived policy only. Never append a preference or a guessed relationship to a fact.
const list=value=>Array.isArray(value)?value:[];
const uncertain=/听说|传闻|据说|谣言|据传|假如|如果|是否|似乎|打算|也许|可能|猜测|误以为|梦见|玩笑|也想|[？?]/u;
const ends=/分手$|离婚$|已经分手|已分手|正式分手|和平分手|分手了|决定分手|解除婚约|结束了?恋情|已离婚|离婚了|正式离婚|不再是恋人/u;
const together=/正式交往|开始交往|结为夫妻|成为恋人|确立恋爱关系|订婚|结婚|互许终身|确认.{0,3}伴侣|是.{0,3}(?:恋人|夫妻|伴侣)|承诺专一|约定专一/u;
const open=/非排他|开放式关系|约定不排他/u;
const refused=/婉拒|明确拒绝.{0,8}(?:追求|表白|告白)|拒绝了.{0,8}(?:追求|表白|告白)|放弃(?:了)?追求|不再追求/u;
const mutual=/双方|彼此|互相|双向|两人相互/u;
const denial=/从未|并未|没有|并非|不是|否认|不愿|拒绝|不曾|尚未|不想|不会|不同意|不分手|不离婚|不解除|不再/u;
const social=/追求(?:者|她|他)|告白|表白|追求者|示爱|求爱|展开追求|追求她|追求他/u;
const change=/爱上|动了?心|心动|动情|暗恋|爱慕|生出爱意|萌生爱意|移情|私奔|另结新欢|背叛感情|劈腿|出轨|恋爱|订婚|结婚|成婚|求婚|互许终身|私定终身|开始交往|成为.{0,3}(?:恋人|伴侣)|相爱|情愫|分手|离婚|解除婚约|放弃婚约|情愫暗生|变心|芳心暗许|心生爱意|倾心|一见钟情/u;
// Strip only the locally negated action, never a following independent claim.
export function affirmative(text){
 return String(text||'').replace(/(?:拒绝|谢绝|婉拒|从未|并未|没有|并非|不想|不会|不曾|不同意|不愿|不)(?:了|再|曾|过)?(?:与|和|向|对|跟)?[^，。！？、；,\n"{}]{0,7}?(?:私奔|分手|离婚|结婚|订婚|求婚|解除婚约|告白|表白|示爱|追求|动心|心动|动情|爱上|恋爱|交往|出轨|背叛感情)/gu,'');
}
export function relationshipRisk(text,p,protectedList,auto=true){
 const t=affirmative(text);
 if(!change.test(t)&&!social.test(t))return '';
 if(p.romance===false)return '关闭自主恋爱';
 if(p.mutable===false&&/分手|离婚|解除婚约|变心|移情|出轨/u.test(t))return '原作关系锁定';
 if(protectedList.some(n=>n&&t.includes(n)))return '玩家感情保护';
 if(auto&&p.protect!==false&&social.test(t))return '不新增追求或忠诚考验';
 return '';
}

function activeRows(state,floor){
 const valid=list(state.facts).filter(f=>f&&!f.isFalse&&!f.pendingHistory&&!f.retracted&&f.origin!=='sim'&&
   Number.isSafeInteger(f.floor)&&f.floor>=0&&f.floor<=floor);
 const retired=new Set(valid.map(f=>f.supersedesFactId).filter(Boolean));
 return valid.filter(f=>!retired.has(f.id));
}
const titles=a=>[a.name,...list(a.aliases)].filter(s=>typeof s==='string'&&s.trim());
export function relationships(state,p,user,floor=Infinity,chat=[]){
 const actors=list(state.actors),byName=new Map();
 for(const a of actors)for(const n of titles(a)){
   if(!byName.has(n))byName.set(n,a);
   else if(byName.get(n)!==a)byName.set(n,null);
 }
 const player=[user,'玩家','你'].filter(Boolean);
 const named=String(p.protected||'').split(/[、,，\n]/).map(s=>s.trim()).filter(Boolean);
 const guarded=new Set(),entries=new Map();
 const facts=activeRows(state,floor);
 const choices=[];
 for(const [i,m] of chat.entries()){
   if(i>floor||!m?.is_user||m.is_system||m.extra?.is_hidden||m.extra?.world_engine_non_story)continue;
   const text=String(m.mes??'').trim().replace(/[。！]$/,'');
   const hit=/^我(明确表示想追求|想追求|决定追求|放弃追求|不再追求)(.{1,32})$/u.exec(text);
   if(hit&&byName.get(hit[2]))choices.push({floor:i,content:'玩家'+hit[1]+hit[2]});
 }
 const rows=[...facts,...choices,...list(state.flags).filter(f=>!f.retracted&&!f.isFalse&&f.chg&&f.a&&f.b&&
   Number.isSafeInteger(f.floor)&&f.floor<=floor).map(f=>({...f,content:f.a+'和'+f.b+f.chg,pair:[f.a,f.b]}))]
   .filter(f=>player.some(n=>String(f.content||'').includes(n))&&/交往|夫妻|婚|恋人|伴侣|终身|专一|追求|婉拒|表白|告白|排他|分手|开放式|暧昧|互相|情意/u.test(f.content)).sort((a,b)=>a.floor-b.floor);
 for(const a of actors){
   if(a.name===user||!a.name)continue;
   const labels=titles(a),unique=labels.filter(n=>byName.get(n)===a);
   const manual=named.find(n=>n===a.id||unique.includes(n));
   let bond=/非排他|开放式关系/.test(a.relation||'')?'open':/玩家的(?:配偶|恋人|伴侣)|玩家专属/.test(a.relation||'')?'exclusive':'';
   let chance=!!manual, lastMutual=-1;
   const from=manual?p.namedSince?.[manual]??-1:-1;
   for(const f of rows){
     const line=String(f.content||'');
     if(!unique.some(n=>line.includes(n))||uncertain.test(line))continue;
     if(f.pair&&!(f.pair.some(n=>unique.includes(n))&&f.pair.some(n=>player.includes(n))))continue;
     if(f.entities?.length && !f.entities.includes(a.id) && actors.some(b=>b!==a&&b.name===a.name))continue;
     for(const t of line.split(/[。！？；\n]/u)){
       if(!player.some(n=>t.includes(n))||!unique.some(n=>t.includes(n)))continue;
       if(!f.pair&&actors.some(b=>b!==a&&b.name&&b.name!==user&&b.name.length>a.name.length&&b.name.includes(a.name)&&t.includes(b.name)&&!t.replaceAll(b.name,'').includes(a.name)))continue;
       if(refused.test(t)&&!/未拒绝|没有拒绝|没有放弃|不愿放弃/u.test(t)){
         if(f.floor>from){chance=false;lastMutual=-1}
         continue;
       }
       if(denial.test(t)&&!open.test(t)&&!t.includes('不再是恋人'))continue;
       if(ends.test(t)){
         bond='';lastMutual=-1;if(f.floor>from)chance=false;
       }else if(open.test(t))bond='open';
       else if(together.test(t))bond='exclusive';
       else if(player.some(n=>[n+'明确表示想追求',n+'想追求',n+'决定追求',n+'明确要追求'].some(s=>t.includes(s))))chance=true;
       else if(mutual.test(t)&&/暧昧|互相示好|互相表达爱意|互有情意/u.test(t)){
         if(/持续|长期|多次/u.test(t)||lastMutual>=0&&lastMutual!==f.floor)chance=true;
         lastMutual=f.floor;
       }
     }
   }
   if(bond==='exclusive'||!bond&&chance)for(const n of labels)guarded.add(n);
   if(bond||chance)entries.set(a.id,{bond,opportunity:!bond&&chance});
 }
 // Unresolved manual names cannot identify an actor. Keep a conservative text
 // veto for exact mentions without granting anyone a new role or knowledge.
 for(const n of named)if(!byName.get(n)&&!actors.some(a=>a.id===n))guarded.add(n);
 return {protectedList:[...guarded],entries};
}

// A proposed relationship needs an independent source, visible to both people.
// Direct changes involving the player belong to the foreground.
export function checkPair(row,state,ctx,floor,view){
 const match=n=>state.actors.filter(a=>titles(a).includes(n));
 const left=match(row.who),right=match(row.target);
 if(left.length!==1||right.length!==1||left[0]===right[0])return false;
 const pair=[left[0],right[0]];
 if(pair.some(a=>a.name===ctx.user||ctx.protectedList.includes(a.name)))return false;
 const id=row.basisFactId||row.evidence;
 const f=activeRows(state,floor).find(x=>x.id===id);
 if(/结婚|成婚|互许终身|订婚/u.test(row.status)&&!/双方同意结婚|决定结婚|确认婚约/u.test(f?.content||''))return false;
 if(/分手|背叛|出轨|离婚|变心|解除婚约/u.test(row.status))return false;
 if(!f||f.isSecret||f.world&&f.world!==ctx.env.world||!row.status||uncertain.test(f.content)||denial.test(f.content))return false;
 return pair.every(a=>{
   const v=view.get(a.id,id);
   return titles(a).some(n=>f.content.includes(n))&&v?.original&&['ACTOR','WITNESS'].includes(v.kind)&&v.grant?.knownAtFloor<=floor;
 })&&/互相爱慕|彼此倾心|双方同意交往|互相表白|正式交往|成为恋人|决定结婚|双方同意结婚/u.test(f.content);
}

// Do not let a free-text field create a major change that an event would have
// to justify. Check each claim against the same pre-action view.
const growth=/突破境界|修为(?:大涨|暴涨|突破)|晋升为|实力(?:暴涨|大增|翻倍)|获得.{0,6}(?:神力|超能力)|练成绝技|成为强敌|长生不老|成功延寿/u;
const hostility=/反目成仇|结下死仇|怀恨在心|决意报复|视.{1,12}为死敌|产生敌意|一直仇恨|结为宿敌/u;
const revision=/其实早已|多年前就|当年就|早在.{1,8}年前|一直以来都/u;
export function consequenceRisk(row,ctx){
 const {state,env,floor,knowledge,solo}=ctx;
 const line=affirmative(row.what||row.profile||row.dynamicProfile||row.status||row.text||row.next||'');
 const skill=growth.test(line),hate=hostility.test(line),love=change.test(line);
 if(!skill&&!hate&&!love&&!revision.test(line))return '';
 const who=solo||row.who||row.source;
 const actor=state.actors.filter(a=>a.name===who);
 if(actor.length!==1)return '当事人不明确';
 const id=row.basisFactId||row.evidence;
 const f=activeRows(state,floor).find(f=>f.id===id);
 const v=f&&knowledge.get(actor[0].id,id);
 if(!f||!v?.original||v.grant?.knownAtFloor>floor||f.world&&f.world!==env.world||
    !f.content?.includes(who)||uncertain.test(f.content)||denial.test(f.content))return '变化缺少当前有效依据';
 if(revision.test(line)&&!f.content.includes(line))return '不能补造旧事';
 if(skill&&(env.reserveGrowth||!/修炼|训练|学徒|研习|练习|修行|延寿途径/u.test(f.content)||
    /(?:禁止|不得|不允许|不能).{0,12}(?:修炼|晋升|突破|延寿|成长|强化)/u.test(env.permissions||'')||
    !/允许.{0,12}(?:修炼|晋升|突破|延寿|成长|强化)/u.test(env.permissions||'')||
    !Number.isSafeInteger(f.floor)||f.floor>=floor||!ctx.elapsed?.(f)))return '能力变化缺少条件';
 if(hate&&!/遭到.{0,8}(?:袭击|陷害|背叛)|亲眼目睹.{0,12}(?:杀害|伤害)|结仇|明确敌对/u.test(f.content))return '成长不会自动引起敌意';
 if(love){
   const other=state.actors.filter(a=>a.name!==who&&line.includes(a.name));
   if(other.length!==1||!checkPair({who,target:other[0].name,status:line,evidence:id},state,ctx,floor,knowledge))
     return '缺少双方共同的关系依据';
 }
 return '';
}
export function unsupportedSummary(obj){
 const text=affirmative(JSON.stringify(obj));
 return growth.test(text)||hostility.test(text)||change.test(text)||revision.test(text);
}

// Use existing personal records only, after a real trigger. The gap has no
// synthetic events or independent clock. No global facts are sent here.
// Keep a bounded sample of established changes, not one invented step per year.
export function lifeAnchors(rows,name,from,to){
  const seen=new Set(),keep=[];
  const changes=[/开店|接手|学徒|开业|任职|经营|拜师|创立|创办|传授|继任|退休|转行/u,
    /迁居|搬到|搬离|回乡|返乡|定居|离开故乡/u,/成婚|结婚|收养|收徒|履行|兑现|完成|毕业/u];
  for(const f of rows){
    if(f.floor<=from||f.floor>=to||!f.content.includes(name)||/[<>{}\n]|没有|未能|尚未|愿望|目标|准备|打算|希望|约定|可能|将要|听说|据说|传闻|猜测|梦见|如果|回忆|计划/u.test(f.content))continue;
    const kind=changes.findIndex(re=>re.test(f.content));
    if(kind===-1||seen.has(kind))continue;
    seen.add(kind);keep.push(f);
    if(keep.length===2)break;
  }
  return keep.reverse();
}

export function returnContext(state,actor,world,floor,knowledge) {
  if(!actor?.name||actor.alive===false||actor.world&&actor.world!==world)return '';
  const t=state.living?.tasks?.find(v=>v.world===world&&v.id===actor.id);
  const since=t?.rest?.floor??t?.last;
  if(Number.isSafeInteger(since)&&since>=floor)return '';
  const available=activeRows(state,floor).filter(f=>{
    const v=knowledge.get(actor.id,f.id);
    return (f.world===world||!f.world&&(!state.clock?.timeline?.rows?.[f.floor]?.world||state.clock.timeline.rows[f.floor].world===world))&&f.origin==='ep_delta'&&!f.observationOnly&&!f.isSecret&&!f.requiresAbilities?.length&&
      v?.original&&['ACTOR','WITNESS'].includes(v.kind)&&v.grant.knownAtFloor===f.floor&&
      f.entities?.includes(actor.id)&&!uncertain.test(f.content)&&f.content?.length<=120;
  }).sort((a,b)=>b.floor-a.floor);
  const event=available.find(f=>(Number.isSafeInteger(since)?f.floor>since:f.floor===floor)&&/重逢|当面交谈|收到|求助|遇险|委托|期限已到/u.test(f.content)&&
    !/未能|没有|路过|并未|尚未|未收到/u.test(f.content));
  if(!event)return '';
  const cutoff=Number.isSafeInteger(since)?since:event.floor-1;
  const before=available.filter(f=>f.floor<=cutoff&&/职业|任职|学徒|经营|约定|承诺|亲耳|当面|希望|学习|决定|训练/u.test(f.content)).slice(0,3);
  if(!before.length)return '';
  const changes=lifeAnchors(available,actor.name,before[0].floor,event.floor);
  // Only read actual selected jumps since the latest old observation.
  // A lack of observations does not establish uninterrupted elapsed time.
  let span=0;
  const clock=state.clock?.timeline;
  if(clock?.version===1&&clock.rows)for(const [key,r] of Object.entries(clock.rows)){
    if(+key<=before[0].floor||+key>event.floor||!r||typeof r!=='object')continue;
    if(r.world!==world||r.cut||r.issue||r.source==='held'){span=0;break}
    if(Number.isFinite(r.years)&&r.years>0&&r.years<=99999)span=Math.max(span,r.years);
  }
  const gap=span?'其间剧情有一次跨过'+(span===0.5?'半年':span+'年')+'。这不代表本人一直在场或经历了同样的时间。':'';
  return gap+'个人经历（只补当前行动需要的部分）。旧职业、地点和目标只代表当时，留白可保持不变。禁止追造相遇、旧怨、背约或未经证实的成长。'+
    '跨年也只展开与眼前有关的一件事。既有经历必须相容，失联不代表拒绝，不能靠年月推定生死、突破或变心。依据按先后排列：'+
    JSON.stringify([...before.reverse(),...changes,event].map(f=>[f.id,f.floor,f.content]));
}
