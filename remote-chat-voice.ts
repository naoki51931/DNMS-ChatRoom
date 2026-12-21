let active:AbortController|undefined;
let audio:HTMLAudioElement|undefined;
export function stopRemoteChatVoice(){active?.abort();audio?.pause();}
export async function playRemoteChatVoice(text:string){
 stopRemoteChatVoice();
 const token=sessionStorage.getItem('dnms.billing.session');
 if(!token)throw Error('料金プランからGoogleログインしてください');
 const controller=new AbortController();active=controller;const signal=controller.signal;
 const request=async(path:string,body?:object)=>{
 const res=await fetch('https://dnms-voucher.nagineco.workers.dev/billing/account'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal});
 if(!res.ok)throw Error('遠隔音声 HTTP '+res.status+' '+(await res.text()).slice(0,160));return res;
 };
 try{
 const s=await (await request('/voice-status')).json();
 if(!s.online||!s.enabled)throw Error('奈央のノートPCがオフラインです');
 if(s.limitSeconds-s.usedSeconds<30)throw Error('音声利用枠が不足しています');
 const chars=Array.from(text.trim());if(!chars.length)return;
 for(let offset=0;offset<chars.length;offset+=80){
 signal.throwIfAborted();
 const {id}=await (await request('/voice-speak',{text:chars.slice(offset,offset+80).join('')})).json();
 let blob:Blob|undefined;
 for(let i=0;i<55;i++){await new Promise(r=>setTimeout(r,2000));signal.throwIfAborted();const res=await request('/voice-result',{id});if(res.status!==202){blob=await res.blob();break;}}
 if(!blob)throw Error('音声生成タイムアウト');
 signal.throwIfAborted();const url=URL.createObjectURL(blob);const a=new Audio(url);audio=a;
 try{await new Promise<void>((resolve,reject)=>{const finish=(error?:Error)=>{clearTimeout(timer);signal.removeEventListener('abort',abort);error?reject(error):resolve();};const abort=()=>{a.pause();finish();};const timer=setTimeout(()=>{a.pause();finish(Error('再生タイムアウト'));},35000);a.onended=()=>finish();a.onerror=()=>finish(Error('音声再生失敗'));signal.addEventListener('abort',abort,{once:true});a.play().catch(e=>finish(e));});}finally{URL.revokeObjectURL(url);if(audio===a)audio=undefined;}
 }
 }catch(e){if(!signal.aborted)throw e;}finally{if(active===controller)active=undefined;}
}
