// This projection is only for comparing selected replies. Never give it to
// the host, a model, a commit guard, or the parser in place of the message.
const marker=/<\/?(?:StatusPlaceHolderImpl|GlobalStatusPlaceHolderImpl[\w-]*|bbi_image)\b/i;
const panel='<StatusPlaceHolderImpl/>';
const globalPanel=/^<GlobalStatusPlaceHolderImpl_[0-9]{1,8}\/>$/u;
// A structured clock is part of the story. Recognise its delimiters only
// for the context check; leave the complete line in the byte comparison.
const clockComment=/<!--wave-clock:-?\d{1,9}\|-?\d{1,9}(?:\|[^|\r\n<>{}\u0060]{1,96}){3}-->/gu;
// Only self-contained, single-line renderer metadata. Never strip general
// comments, instructions, markup or an arbitrary piece of the selected prose.
const annotation=/^<!--[ \t]*(?:(?:时间[ \t]*\/[ \t]*文风|时间|文风)注释|时间(?:注释)?[ \t]*[:：][ \t]*[0-9年月日周星期一二三四五六天早上午下午晚间点分秒时:：.\/ -]{1,48}|文风(?:注释)?[ \t]*[:：][ \t]*[\p{Script=Han}a-zA-Z、，, ]{1,24})[ \t]*-->$/u;
export function hasStatusTail(text){
  return /<\/?GlobalStatusPlaceHolderImpl|<!--[ \t]*(?:时间|文风)/iu.test(text);
}
const picture=/^<bbi_image>(.+)<\/bbi_image>$/u;
// Accept complete, single-line drawing fields only. A partial tag or
// another protocol inside the artwork is not safe to ignore.
function drawing(line){
  const match=picture.exec(line);
  if(!match||!match[1].trim()||match[1].includes('{{'))return false;
  const rest=match[1].replace(/<(tag|nl|characters|size|negative|layout|type)>[^<>]*<\/\1>/gu,'');
  return !/[<>]/u.test(rest);
}

// Don't discard quoted examples, code or lines inside data records.
// Preserve all other bytes, including line endings between paragraphs.
const context=/<(\/?)(ep_delta|ta_graph_delta|graph_op|UpdateVariable|JSONPatch|tableEdit|pre|code|blockquote|textarea|script|style)\b[^<>]*>|[“”「」『』‘’"\u0060]/giu;
const pairs={'“':'”','「':'」','『':'』','‘':'’','"':'"','\u0060':'\u0060'};
export function displayText(text){
  if(!marker.test(text))return text.trimEnd()||null;
  if(/~~~|<!\[CDATA\[/u.test(text))return null;
  if(text.includes('<!--')&&text.replace(clockComment,'').includes('<!--'))return null;
  const lines=text.trimEnd().split('\n'),out=[],stack=[];
  for(const [i,raw] of lines.entries()){
    const line=raw.endsWith('\r')?raw.slice(0,-1):raw;
    if(marker.test(line)){
      if(stack.length)return null;
      if(line===panel){
        if(i!==lines.length-1||!i)return null;
      }else if(!drawing(line))return null;
      continue;
    }
    out.push(raw);
    for(const [token,end,name] of line.matchAll(context)){
      if(name){
        if(end){
          if(stack.pop()!==name.toLowerCase())return null;
        }else if(!token.endsWith('/>'))stack.push(name.toLowerCase());
      }else if(token===stack.at(-1))stack.pop();
      else if(pairs[token]&&(!stack.length||stack.at(-1).length===1))stack.push(pairs[token]);
    }
  }
  return stack.length?null:out.join('\n').trimEnd()||null;
}

// An extra projection for a confirmed live block only. Reuse the ordinary
// context scan with a sentinel so quotes, code and open protocols still veto it.
export function statusTailText(text){
  if(!hasStatusTail(text))return null;
  let rest=text.trimEnd(),extra=false,previousPanel=false;
  for(let i=0;i<32;i++){
    const at=rest.lastIndexOf('\n');
    if(at<0)return null;
    const line=rest.slice(at+1);
    if(line===panel){
      if(previousPanel)return null;
    }else if(globalPanel.test(line)||annotation.test(line))extra=true;
    else break;
    previousPanel=line===panel;
    rest=rest.slice(0,at).trimEnd();
  }
  if(!extra||hasStatusTail(rest)||!rest.includes('</ep_delta>'))return null;
  return displayText(rest+'\n'+panel);
}

// A drawing instruction can contain literal examples of the graph protocol.
// The general delta parser searches for the last opening tag, so reject such
// ambiguous records before either native or bridge processing can apply them.
export function embeddedGraph(text){
  if(!marker.test(text)&&!hasStatusTail(text))return false;
  let depth=0;
  let inComment=false;
  for(const [token,end,name] of text.matchAll(/<!--[ \t]*(?:时间|文风)|-->|<(\/?)(bbi_image|StatusPlaceHolderImpl|GlobalStatusPlaceHolderImpl[\w-]*|ep_delta|ta_graph_delta|graph_op)\b(?![ \t]*\/>)/gi)){
    if(token.startsWith('<!--')){inComment=true;continue}
    if(token==='-->'){inComment=false;continue}
    if(/^(?:bbi_image|StatusPlaceHolderImpl|GlobalStatusPlaceHolderImpl[\w-]*)$/i.test(name)){
      depth=end?Math.max(0,depth-1):depth+1;
    }else if(depth||inComment)return true;
  }
  return false;
}
