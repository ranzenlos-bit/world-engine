// This projection is only for comparing selected replies. Never give it to
// the host, a model, a commit guard, or the parser in place of the message.
const marker=/<\/?(?:StatusPlaceHolderImpl|bbi_image)\b/i;
const panel='<StatusPlaceHolderImpl/>';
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
  if(/~~~|<!--|<!\[CDATA\[/u.test(text))return null;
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

// A drawing instruction can contain literal examples of the graph protocol.
// The general delta parser searches for the last opening tag, so reject such
// ambiguous records before either native or bridge processing can apply them.
export function embeddedGraph(text){
  if(!marker.test(text))return false;
  let depth=0;
  for(const [,end,name] of text.matchAll(/<(\/?)(bbi_image|StatusPlaceHolderImpl|ep_delta|ta_graph_delta|graph_op)\b(?![ \t]*\/>)/gi)){
    if(/^(?:bbi_image|StatusPlaceHolderImpl)$/i.test(name)){
      depth=end?Math.max(0,depth-1):depth+1;
    }else if(depth)return true;
  }
  return false;
}
