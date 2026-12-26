// Native export button saves first. This endpoint only reads the on-disk file.
export async function readSavedChat({chatId,avatar,headers},signal){
  if(typeof chatId!=='string'||!chatId||typeof avatar!=='string'||!avatar||
     /[\\/\x00-\x1f]/.test(chatId+avatar)||typeof headers!=='function')throw Error('unsupported');
  const response=await fetch(new URL('/api/chats/export',location.origin),{
    method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',
    headers:headers(),signal,
    body:JSON.stringify({is_group:false,avatar_url:avatar,file:chatId+'.jsonl',
      exportfilename:'continuation.jsonl',format:'jsonl'})
  });
  if(!response.ok)throw Error('read');
  const payload=await response.json();
  if(typeof payload?.result!=='string')throw Error('read');
  return payload.result;
}
