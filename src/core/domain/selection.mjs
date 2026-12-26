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
