export type CallDM={id:string;channel:'x'|'line';peerId:string;incoming:boolean;receivedAt:number;text:string};
export function verificationCode(text:string):string|null{
 const value=text.normalize('NFKC').trim();
 return value.match(/^(?:認証番号\s*(?:[:：]|は)?\s*)?([0-9]{6})(?:\s*です[。.]?)?$/)?.[1]??null;
}
export function selectCallDM(messages:CallDM[],channel:CallDM['channel'],peerId:string,since:number,now:number,seen:Set<string>):string|null{
 if(!peerId)return null;
 const latest=messages.filter(m=>m.id&&m.channel===channel&&m.peerId===peerId&&m.incoming===true&&Number.isFinite(m.receivedAt)&&m.receivedAt>=since&&m.receivedAt<=now&&now-m.receivedAt<=300000&&!seen.has(m.id)).sort((a,b)=>b.receivedAt-a.receivedAt);
 if(!latest.length)return null;
 for(const m of latest)seen.add(m.id);
 if(latest.length>1&&latest[0].receivedAt===latest[1].receivedAt)return null;
 return verificationCode(latest[0].text);
}
export async function waitForCallDM(read:()=>Promise<CallDM[]>,channel:CallDM['channel'],peerId:string,since:number,signal:AbortSignal):Promise<string>{
 const seen=new Set<string>();
 while(Date.now()-since<300000){
  signal.throwIfAborted();
  const messages=await read();signal.throwIfAborted();
  const code=selectCallDM(messages,channel,peerId,since,Date.now(),seen);
  if(code)return code;
  await new Promise<void>(resolve=>setTimeout(resolve,1000));
 }
 throw Error('認証番号の待機期限終了');
}
