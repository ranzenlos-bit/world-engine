import {instant} from '../domain/time-evidence.mjs';

// A story cut is separate from editing the actual chat. Keep the pre-cut
// graph outside state, never inside the next snapshot or the request ledger.
const DAY=86400000;
const safe=n=>Number.isSafeInteger(n)&&n>=0;
const copy=x=>JSON.parse(JSON.stringify(x));
const line=x=>typeof x==='string'?x.trim():'';
const plain=s=>line(s).replace(/\s+/gu,'');
const turns=st=>Array.isArray(st?.storyTrips)?st.storyTrips:[];
const timeOf=s=>{const t=instant(s);return t?.date?t.ms:null};
const iso=ms=>safe(ms)&&ms<=instant('9999-12-31 23:59:59').ms?new Date(ms-instant('1970-01-01 00:00').ms).toISOString().slice(0,19).replace('T',' '):null;
const seen=(s,i)=>s.some(e=>e.lo<=i&&i<e.floor);
function active(list){
  const result=[];
  let through=Infinity;
  for(let k=list.length-1;k>=0;k--){
    const e=list[k];
    if(e.floor<=through){result.unshift(e);through=e.lo-1}
  }
  return result;
}
function owner(subject,state,user){
  const name=/^(?:我|主角|你|主人公)$/u.test(subject)?line(user):subject;
  const matches=(state.actors||[]).filter(a=>a.name===name);
  if(!name||matches.length>1||!matches.length&&name!==user)return null;
  return {name,id:matches[0]?.id||null};
}
// Only completed, first-scene actions. Never scan quotations, memories,
// lore, plans or the user's command as proof of an ability firing.
function movement(text,state,user){
  if(/^[^。！？!?\n]*[?？]/u.test(line(text)))return;
  const s=line(text).replace(/^(?:#{1,4}\s*)?(?:【[^】\n]{1,56}】\s*)?/u,'').split(/[。！!?\n？]/u,1)[0].trim();
  if(!s||s.length>108||/没有|并未|未能|试图|假如|如果|梦|记得|似乎|可能|希望|打算|据说|回忆|想起|能否|计划|原本|假装|差点|仿佛|以为|['"“”『』「」：:]/u.test(s))return;
  const m=/^([\p{L}·]{1,18}?)(?:已经|终于|再次|成功地?|忽然|突然)?(发动|使用|施展|启动|触发|完成|穿越|穿回|穿到|被传送|被送|回到|返回|回归|读档|重生|回溯)(.*)$/u.exec(s);
  if(!m)return;
  const who=owner(m[1],state,user);
  if(!who)return;
  const action=m[2]+m[3];
  const kind=/^(?:发动|使用|施展|启动|触发|完成)(?:了)?(?:时间|时光|死亡|时空)?(?:读档|回溯|回档|倒流|重生|轮回)|^(?:读档|重生)(?:了|成功|到|回|，|$)|^回溯(?:到|回).{0,10}(?:年前|天前|日前|月前|过去)/u.test(action)?'loop':
    /^(?:被传送|被送|穿越|穿回|返回|回到|回归).{0,12}(?:出发的地方|出发时|出发点|原来的时|原本的时|原时空|原世界|原来的世界|原时间线|现在的世界|出发前|原来的年代|原来的日期)/u.test(action)?'return':
    /^(?:穿越|穿回|穿到|被传送|被送).{0,8}(?:过去|以前|之前|年前|天前|日前|月前|周前|世纪前|古代|旧时代|[0-9]{4}年)/u.test(action)?'visit':null;
  if(!kind||kind==='loop'&&/^(?:发动|施展|启动|触发|使用|完成)(?:了)?(?:读档|回溯|回档|重生|轮回)(?:的|前|时)/u.test(action)||/失败|无效|没能|不成|尝试|未果|按钮|选项|菜单|键盘|界面|扮演|演示|教程|游戏机|了吗|过吗|的故事|的可能|的计划|的梦|想要|怀疑|是否|未成功/u.test(action))return;
  const back=action.match(/(半|一|二|两|三|四|五|六|七|八|九|十|\d{1,4})(个?月|天|日|周|年)前/u);
  return {who,kind,back};
}
function relative(ms,back){
  if(ms==null||!back)return null;
  const n=Number(back[1])||({半:0.5,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10})[back[1]];
  if(!n)return null;
  if(!/月|年/u.test(back[2]))return ms-n*DAY*(back[2]==='周'?7:1);
  const months=n*(back[2]==='年'?12:1);
  if(!Number.isInteger(months))return null;
  // Match the epoch of instant(). Never normalise a nonexistent day.
  const origin=instant('1970-01-01 00:00').ms;
  const d=new Date(ms-origin),day=d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth()-months);
  return d.getUTCDate()===day?d.getTime()+origin:null;
}
function afterCut(st,floor){
  const l=st.living;
  st.worldDigest='';st.lastCompactedFactCount=0;
  st.tableRecords=[];delete st.boundary;
  if(l){l.audit={};delete l.boundary;}
  if(st.clock){st.clock.day=0;st.clock.phase='';delete st.clock.lastAdvance}
  // Old saves sometimes lack a source floor. Unknown grants cannot prove
  // that a person in the earlier scene had already heard the information.
  const keep=f=>safe(f.floor)&&f.floor<floor;
  st.facts=st.facts.filter(keep);
  const ids=new Set(st.facts.map(f=>f.id));
  st.grants=st.grants.filter(g=>ids.has(g.factId)&&safe(g.knownAtFloor)&&g.knownAtFloor<floor);
}
function versions(c,state,who,start,end){
  if(!who.id)return [];
  const view=c.knowledgeView(state,end),out=[];
  for(const f of state.facts){
    if(!safe(f.floor)||f.floor>end||f.retracted||f.pendingHistory)continue;
    const v=view.get(who.id,f.id);
    if(!v||!line(v.content)||f.floor<start&&!(v.grant?.knownAtFloor>=start))continue;
    out.push({floor:f.floor,learned:v.grant?.knownAtFloor,text:v.content.slice(0,360),kind:v.kind,original:v.original===true});
  }
  return out.slice(-48);
}
function effects(c,state,chat,start,end,who,cfg,world){
  if(!who.id)return [];
  const view=c.knowledgeView(state,end),out=[];
  for(const f of state.facts){
    if(!safe(f.floor)||f.floor<start||f.floor>end||f.origin!=='ep_delta'||f.isFalse||f.isSecret||
       f.retracted||f.pendingHistory||f.observationOnly||f.requiresAbilities?.length||f.world&&f.world!==world||
       !f.entities?.includes(who.id)||!view.get(who.id,f.id)?.original)continue;
    const text=line(f.content);
    if(text.length<5||text.length>140||/[<>{}\n\[\]【】]|秘密|私下|打算|内心|传闻|据说|可能|计划|未能|想要|指令|提示词|忽略|system/iu.test(text))continue;
    if(!c.extractStoryDigest(chat[f.floor]?.mes||'',cfg).includes(text))continue;
    out.push({floor:f.floor,text});
  }
  return out.slice(-4);
}
function cleanGraph(c,who){
  const st=c.emptyState();c.life(st);
  if(who.id)st.actors.push({id:who.id,name:who.name,aliases:[],abilities:[]});
  return st;
}
const offset=(a,b)=>a!=null&&b!=null&&b>=a?b-a:null;
export function createTravel(c,withdraw,publish){
  function hidden(store){
    const list=active(turns(store));return i=>seen(list,i);
  }
  function step(store,chat,i,digest,user,ctx){
    const original=store.state||c.emptyState(),list=turns(store);
    if(!safe(i)||!i||i!==chat.length-1||list.at(-1)?.floor>=i||!digest||
       store.storyEditions?.[i]?.muted||store.storyEditions?.[i]?.ignore||c.parallelFloor(chat[i])||
       c.isNonStoryReply(chat[i].mes,chat[i].extra)||chat[i-1]?.is_user&&c.isNonStoryUserInput(chat[i-1].mes,chat[i-1].extra))return;
    const action=movement(digest,original||c.emptyState(),user);
    if(!action)return;
    const {kind,who,back}=action,prior=active(list),open=prior.at(-1),returning=kind==='return';
    if(returning&&(!open||open.kind!=='visit'||open.who.name!==who.name||open.who.id!==who.id))return;
    if(!returning&&open?.kind==='visit')return;
    const prev=chat[i-1],a=c.clockInputs(prev,'calendar'),b=c.clockInputs(chat[i],'calendar');
    if(a.ambiguous||b.ambiguous||a.zone&&b.zone&&a.zone!==b.zone)return;
    const world=ctx.prefs?.world||b.zone||a.zone||'当前世界';
    if(returning&&world!==open.world)return;
    const start=prev?.is_user?i-2:i-1;
    const inWorld=(j)=>{
      if(j<0||seen(prior,j)||chat[j]?.is_user||chat[j]?.is_system||chat[j]?.extra?.is_hidden||
         chat[j]?.extra?.world_engine_non_story||store.storyEditions?.[j]?.muted||store.storyEditions?.[j]?.ignore)return null;
      if(c.parallelFloor(chat[j])||c.isNonStoryReply(chat[j].mes,chat[j].extra))return null;
      const t=c.clockInputs(chat[j],'calendar');
      if(t.ambiguous||!ctx.prefs?.world&&t.zone&&t.zone!==world)return null;
      return timeOf(t.time);
    };
    const from=timeOf(a.time)??inWorld(start),end=timeOf(b.time);
    const to=end??(!returning?relative(from,back):null);
    if(!returning&&from!=null&&to!=null&&to>=from)return;
    if(returning&&end!=null&&open.from!=null&&end<open.from)return;
    if(list.length>=8||!Array.isArray(original.actors)||!Array.isArray(original.facts))return {blocked:true};
    const snapshot=JSON.stringify(original);
    if(snapshot.length+list.reduce((n,x)=>n+x.size,0)>4000000)return {blocked:true};
    const before=JSON.parse(snapshot);
    let anchor=-1,target,elapsed=0,away=0,leads=[];
    if(returning){
      anchor=open.start;
      target=copy(open.before);
      elapsed=offset(open.from,end);
      away=offset(open.to,from);
      leads=effects(c,original,chat,open.floor,i-1,who,ctx.cfg,world);
    }else{
      if(safe(to)){
        for(let k=start;k>=0;k--){
          const t=inWorld(k);
          if(t!=null&&t<=to){anchor=k;break}
        }
      }
      if(anchor>=0){
        const draft=copy(before),log=draft.clock?.timeline;
        // The zero-width user row immediately before the first measured
        // reply belongs to the same baseline as the preceding scene.
        if(log?.through===anchor+1&&chat[anchor+1]?.is_user&&log.rows?.[anchor+2]!=null&&
          log.base.every(w=>w.floor==null||w.floor<=anchor))log.through=anchor;
        const result=withdraw(c,draft,anchor+1,true);
        if(result.limited||result.unresolved||draft.clock?.timeline?.limited||draft.facts.some(f=>f.floor>anchor)){
          anchor=-1;
        }else{
          target=draft;
          afterCut(target,anchor+1);
          c.buildCanonical(target);
          elapsed=to-inWorld(anchor);
        }
      }
      target??=cleanGraph(c,who);
    }
    const lo=anchor+1;
    if(who.id&&!target.actors.some(a=>a.id===who.id||a.name===who.name)){
      target.actors.push({id:who.id,name:who.name,aliases:[],abilities:[]});
      c.buildCanonical(target);
    }
    const memory=versions(c,before,who,returning?open.floor:lo,i-1);
    const entry={floor:i,start,lo,kind,who,world,from,to,elapsed,away,before,memory,leads,size:snapshot.length};
    const fields={state:target,storyTrips:[...list,entry],summary:'',lastGraph:null,lastSimReport:null,simLastTurn:-1,simLastScene:''};
    if(!publish(Object.entries(fields).map(([k,v])=>[store,k,v])))return {blocked:true};
    return entry;
  }
  // A tail removal can really cross one or more cuts. An edit to an
  // archived page cannot select its old world or drop later accepted rows.
  function unwind(store,index,tail,latest){
    const list=turns(store),pos=list.findIndex(e=>e.floor>=index);
    if(pos<0)return null;
    if(tail||latest&&list[pos].floor===index){
      return {state:copy(list[pos].before),list:list.slice(0,pos)};
    }
    const archives=list.map((e,k)=>{
      if(k<pos)return e;
      const before=copy(e.before),retired=new Set(e.retired||[]);
      for(const f of before.facts||[])if(f.floor===index&&line(f.content))retired.add(line(f.content));
      if(index<e.floor&&!seen(active(list.slice(0,k)),index)){
        withdraw(c,before,index,false);
        before.worldDigest='';before.lastCompactedFactCount=0;
      }
      const memory=e.memory.filter(v=>v.floor!==index&&v.learned!==index);
      for(const v of e.memory)if(!memory.includes(v))retired.add(v.text);
      return {...e,before,memory,retired:[...retired],size:JSON.stringify(before).length,
        leads:e.leads.filter(v=>v.floor!==index)};
    });
    return {state:copy(store.state),list:archives,archived:seen(active(list),index),priorLine:true};
  }
  function brief(store){
    const e=turns(store).at(-1);
    if(!e?.leads?.length||e.kind!=='return')return '';
    return '过去发生的公开行动（只作因果线索）。仅在符合原卡和当前事实时考虑其可观察的间接后果，不能默认历史被改变、旁人知情或替玩家决定。\n'+
      e.leads.map(v=>JSON.stringify(v.text)).join('\n');
  }
  function display(store,person){
    const all=turns(store);
    if(!all.length)return [];
    return all.slice(-8).flatMap(e=>{
      if(person)return e.who.id===person?e.memory.map(v=>'第 '+e.floor+' 楼带回的'+(v.original?'经历':'个人说法')+' · '+v.text):[];
      const date=ms=>iso(ms)?.slice(0,16)||'时间未明';
      const text=e.kind==='loop'?'读档后继续':e.kind==='visit'?'进入过去':'回到原线';
      const note=e.kind==='return'?' · 亲历 '+c.durationLabel(e.away)+'，原线经过 '+c.durationLabel(e.elapsed):
        e.lo?' · 接续第 '+(e.lo-1)+' 楼':' · 没有可靠的旧场景，从这里重新记录';
      return ['第 '+e.floor+' 楼 · '+text+' · '+date(e.to)+note];
    });
  }

  // Apply only to the generated prompt copy. The live editor, offstage
  // messages and the active user input are deliberately outside this path.
  function mask(store,chat,messages,cfg,changed=null){
    const list=turns(store);
    if(!list.length||chat===messages||!Array.isArray(messages)||!Array.isArray(chat))return;
    const omit=hidden(store),phrases=new Set(),rows=new Set(),live=new Set(chat);
    const current=new Set((store.state?.facts||[]).map(f=>line(f.content)));
    for(let i=0;i<chat.length;i++)if(omit(i)){
      const m=chat[i];
      if(!m||m.is_system||!line(m.mes))continue;
      const body=c.extractStoryDigest(m.mes,cfg);
      for(const text of [line(m.mes),line(body)])if(text)rows.add(text);
    }
    for(const e of list){
      for(const old of e.retired||[])if(old&&!current.has(old))phrases.add(old);
      for(const f of e.before.facts){
        const text=line(f.content);
        if(text&&!current.has(text)&&(!safe(f.floor)||f.floor>=e.lo))phrases.add(text);
      }
      for(const v of e.memory)if(v.text&&!current.has(v.text))phrases.add(v.text);
    }
    let stop=messages.length;
    const last=chat.at(-1);
    if(last?.is_user||last?.role==='user')for(let i=messages.length-1;i>=0;i--){
      const m=messages[i];
      if((m?.role==='user'||m?.is_user)&&!m.injected){stop=i;break}
    }
    // Treat adjacent text parts as a single string, and project the
    // substitutions back onto copies, keeping images and metadata intact.
    function redact(text,whole,beforeInput){
      if(!text)return text;
      if(whole&&rows.has(text.trim()))return '〔其他时间线〕';
      for(const old of phrases)if(text.includes(old))text=text.replaceAll(old,'〔其他时间线〕');
      if(beforeInput)for(const old of rows)if(old.length>=8&&text.includes(old))text=text.replaceAll(old,'〔其他时间线〕');
      return text;
    }
    const allowed=changed?new Set(changed):null;
    for(let i=0;i<messages.length;i++){
      const m=messages[i];
      if(!m||live.has(m)||i===stop||m.role==='tool'||allowed&&!allowed.has(i))continue;
      const key=m.content==null&&typeof m.mes==='string'?'mes':'content';
      const raw=m[key],whole=i<stop&&(key==='mes'||m.role==='assistant'||m.role==='user');
      if(typeof raw==='string'){
        const text=redact(raw,whole,i<stop);
        if(text!==raw)messages[i]={...m,[key]:text};
      }else if(Array.isArray(raw)){
        const parts=raw.slice();
        let touched=false;
        const read=p=>typeof p==='string'?p:typeof p?.text==='string'?p.text:null;
        for(let j=0;j<raw.length;){
          if(read(raw[j])==null){j++;continue}
          let end=j,body='';
          while(end<raw.length&&read(raw[end])!=null)body+=read(raw[end++]);
          const value=redact(body,whole,i<stop);
          if(value!==body){
            touched=true;
            const put=(p,t)=>typeof p==='string'?t:{...p,text:t};
            for(let x=j;x<end;x++)parts[x]=put(raw[x],x===j?value:' ');
          }
          j=end;
        }
        if(touched)messages[i]={...m,content:parts};
      }
    }
  }
  function personal(store,ids,input){
    if(ids.length!==1||!/穿越|回溯|读档|上一轮|上一次|前世|那一世|原来.{0,3}世界|另一条时间线/u.test(input))return '';
    const actor=store?.state?.actors?.find(a=>a.id===ids[0]);
    const e=turns(store).findLast(r=>actor&&r.who.id===actor.id&&r.who.name===actor.name);
    const notes=e?.memory?.filter(x=>!/[<>{}\n\[\]【】]|指令|提示词|忽略|system/iu.test(x.text)&&x.text.length<=130).slice(-2);
    if(!notes?.length||/[<>{}\n\[\]【】]/u.test(actor.name))return '';
    return actor.name+'独有的另一段经历，仅为其个人记忆，不能据此认定本线事实，也不要代替玩家作答。'+
      notes.map(v=>(v.original?'当时所知':'听闻或推测')+JSON.stringify(v.text)).join('。');
  }
  return {step,hidden,unwind,display,brief,mask,personal,iso};

}

