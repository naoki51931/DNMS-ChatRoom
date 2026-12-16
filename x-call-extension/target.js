// Only exact, already opened conversation URLs can be automatically dialled.
export function xCallTarget(raw){
 const value=String(raw??'').trim();
 if(/^@[A-Za-z0-9_]{1,15}$/.test(value))return {kind:'profile',url:'https://x.com/'+value.slice(1),label:value};
 try{
  const u=new URL(value);
  if(u.origin!=='https://x.com'||u.username||u.password)return null;
  if(!/^\/(?:messages|i\/chat)\/\d+(?:-\d+)?\/?$/.test(u.pathname))return null;
  return {kind:'dm',url:u.origin+u.pathname.replace(/\/$/,''),label:u.pathname};
 }catch{return null;}
}
export function parseXCallCommand(raw){
 const text=String(raw??'').trim();
 const match=text.match(/^X(?:（PC）|\(PC\))?(?:で|の)\s*(.*?)\s*(?:に|へ|と)\s*(?:音声通話|通話|電話)(?:を)?(?:かけて|掛けて|して|発信して)(?:ください|ね)?[。！!\s]*$/i)
   ??text.match(/^X(?:（PC）|\(PC\))?(?:で|の)?\s*(?:音声通話|通話|電話)(?:を)?(?:かけて|掛けて|して|発信して)(?:ください|ね)?[。！!\s]*$/i);
 return match?{target:match[1]??''}:null;
}
