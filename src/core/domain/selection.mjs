// Narrow text hints cannot create promises or amend recorded tasks.
// A later cancellation only retires the matching hint in this lookback.
const verb=/约好|约定|答应|承诺/u;
const speculative=/如果|假如|要是|听说|提到|据说|传闻|似乎|可能|也许|假设|是否|梦见|打算|[?？]/u;
const cancel=/取消|撤销|作废|解除|撤回|收回|失效|不再履行/u;
const negative=/没|未|否认|拒绝|并非|别再|不/u;
function directSubject(prefix){
  const words=prefix.replace(/\s/g,'').replace(/^(?:刚刚|刚|已经|已|曾经|曾|终于|又|也|亲口|当面|明确|正式|郑重|当场|再次|点头|主动|随后|仍然|当时|才|便|还|早就|昨天|今天|之前|此前|最终|后来|并|确实)+/u,'');
  return !words||/^(?:向|和|与|对)[\p{L}\d·]{1,8}$/u.test(words);
}
function topic(text){
  return text.replace(/[。！!]+$/u,'').replace(/^(?:了|过|要|会|来|去|于|今天|明天|后天|今晚|明早|之前|原来|那份|那次|那个|一起|\s)+/u,'')
    .replace(/(?:的)?(?:约定|承诺|约好)$/u,'').trim();
}
export function hasAgreement(name,lines){
  if(!name)return false;
  const open=new Set();
  for(const line of lines){
    if(!line.includes(name)||!verb.test(line)||speculative.test(line))continue;
    for(const clause of line.split(/[，,；;]/u)){
      const at=clause.indexOf(name);
      if(at<0)continue;
      const before=clause.slice(0,at).trim();
      if(before&&!/(?:^|[\s：“「])(?:当时|后来|昨天|今天|当晚|随后|这时|于是|最后|当场|此时|而|但|其实|只有|不过)?$/u.test(before))continue;
      const tail=clause.slice(at+name.length).trim(),v=verb.exec(tail);
      if(!v)continue;
      const stop=cancel.exec(tail);
      if(stop){
        if(negative.test(tail.slice(0,stop.index)))continue;
        const target=topic(stop.index<v.index?tail.slice(stop.index+stop[0].length,v.index).replace(/的$/u,''):tail.slice(0,v.index));
        if(!target||/^(?:所有|全部|一切)$/u.test(target)){
          if(open.size===1||target)open.clear();
        }else for(const key of open)if(key===target||key.endsWith(target))open.delete(key);
        continue;
      }
      const prefix=tail.slice(0,v.index);
      if(!directSubject(prefix)||negative.test(prefix))continue;
      const what=topic(tail.slice(v.index+v[0].length));
      if(!what||/^(?:吗|过吗|了吗|了没|是|被|的|已完成|已经完成)/u.test(what))continue;
      open.add(what);
    }
  }
  return open.size>0;
}

// A direct undertaking in this turn can establish an interaction without a
// separate "they met" sentence. It is a cue, never a grant or stored contact.
// Keep only a named subject and an explicit addressee in foreground prose.
const closed=/取消|作废|失效|撤销|撤回|解除|放弃|拒绝|中止|搁置|终止|完成|解决|办妥|兑现|交差|交付完|结束|履行完|修好了|不必|不再|无需|不用|不需要/u;
const uncertain=/[?？“”「」]|假设|如果|倘若|要是|也许|或许|可能|似乎|听说|据说|提起|提到|传闻|回忆|想起|曾经|以为|梦见|打算|没有|否认|并未|尚未|并非|没能|拒不|无法|模仿|举例/u;
const future=/明天|后天|明早|明晚|下周|下个|下月|第[一二三四五六七八九十两\d]+[天日]|[一二三四五六七八九十两\d]+(?:年|月|日|天|周|时|分|秒|点|刻|小时)|之后|以后|再过|才会|之前|等到|届时|到期|[0-9]:[0-9]/u;
export function directErrand(name,user,lines,after){
  if(!name||name===user||name.length>80)return null;
  let cue=null;
  for(const row of lines){
    if(row.floor<=after)continue;
    const text=row.text;
    if(closed.test(text)){
      if(cue&&(text.includes(name)||text.includes(cue.topic)||/委托|约定|任务|此事|这件事/u.test(text)))cue=null;
      continue;
    }
    if(!text.startsWith(name)||uncertain.test(text)||speculative.test(text)||text.length>180)continue;
    const clause=text.slice(name.length).split(/[，,；;。！!]/u)[0].trim()
      .replace(/^(?:当场|当面|亲口|明确|郑重|已经|正式|刚刚|刚|主动|又|再次)+/u,'');
    if(future.test(text)||negative.test(clause)||/但|却|不过|作罢|食言|不能|没法|未能|暂缓|推迟/u.test(text))continue;
    for(const to of ['你',user]){
      if(!to||to.length>80)continue;
      const promise=/^(?:答应|承诺)(?:了)?(?:帮|替|为|给)?/u.exec(clause);
      const accept=/^(?:接下|接手|接受|承接)(?:了)?/u.exec(clause);
      const rest=clause.slice((promise||accept)?.[0].length||0);
      if(!rest.startsWith(to))continue;
      const action=rest.slice(to.length);
      if(!action||/^(?:们|的朋友|的同伴|方|家人|所说|所提)/u.test(action))continue;
      const job=accept&&/^的.{0,48}(?:委托|请求|任务)$/u.test(action);
      if(!job&&!(promise&&action.length>=2&&!/^(?:的|吗|会吗|了吗|这件事|是否)/u.test(action)))continue;
      cue={floor:row.floor,text,topic:action};
      break;
    }
  }
  return cue;
}
