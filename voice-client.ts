
// Persistent local audio cache; failures never prevent playback.
function voiceCache(key:string, value?:Blob):Promise<Blob|undefined>{
 return new Promise(resolve=>{
  try{
   const req=indexedDB.open('dnms-voice-audio',1);
   req.onupgradeneeded=()=>{req.result.createObjectStore('audio');};
   req.onerror=req.onblocked=()=>resolve(undefined);
   req.onsuccess=()=>{
    const db=req.result;
    try{
     const tx=db.transaction('audio',value?'readwrite':'readonly');
     const store=tx.objectStore('audio');
     const op=value?store.put(value,key):store.get(key);
     tx.oncomplete=()=>{db.close();resolve(value??(op.result instanceof Blob?op.result:undefined));};
     tx.onerror=tx.onabort=()=>{db.close();resolve(undefined);};
    }catch{db.close();resolve(undefined);}
   };
  }catch{resolve(undefined);}
 });
}
const outputKey='dnms.voice.output';
export async function chooseVoiceOutput(){
  if(!navigator.mediaDevices?.enumerateDevices)throw Error('音声デバイス選択非対応');
  const devices=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audiooutput'&&d.deviceId);
  const choice=prompt('出力先番号（0:既定）\n'+devices.map((d,i)=>String(i+1)+': '+(d.label||d.deviceId)).join('\n'),'0');
  if(choice===null)return;
  const index=Number(choice);
  if(!Number.isInteger(index)||index<0||index>devices.length)throw Error('無効な出力先');
  localStorage.setItem(outputKey,index===0?'':devices[index-1].deviceId);
}
export async function hasVoiceOutput(){const id=localStorage.getItem(outputKey);if(!id||!navigator.mediaDevices?.enumerateDevices)return false;try{const devices=await navigator.mediaDevices.enumerateDevices();const audio=new Audio() as HTMLAudioElement & {setSinkId?:(id:string)=>Promise<void>};if(!devices.some(d=>d.kind==='audiooutput'&&d.deviceId===id)||!audio.setSinkId)return false;await audio.setSinkId(id);return true;}catch{return false;}}
let current: HTMLAudioElement | undefined;
let pending: AbortController | undefined;
export function stopVoice() {
  pending?.abort(); pending=undefined;
  if(current){current.pause(); current=undefined;}
}
let preparedActive=false;
export function isCallVoicePlaying(){return preparedActive;}
export async function speakVoice(text:string, token:string, speed=1, style='Neutral', reading?:string) {
  if(preparedActive)throw Error('通話音声の再生中です。通話終了後に再生してください');
  stopVoice();
  const controller=new AbortController(); pending=controller;
  let playbackTimer:ReturnType<typeof setTimeout>|undefined;
  const timer=setTimeout(()=>controller.abort(),195000);
  let url:string|undefined;
  try {
    const key=JSON.stringify(['nao-v1',text,reading??text,speed,style]);
    let blob=await voiceCache(key);
    if(!blob){
    const response=await fetch('/__dnms/voice/speak',{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},body:JSON.stringify({text,reading,speed,style}),signal:controller.signal});
    if(!response.ok)throw Error('音声合成 HTTP '+response.status+': '+(await response.text()).slice(0,300));
    blob=await response.blob();

      if(blob.size>44&&blob.type.includes('audio/'))await voiceCache(key,blob);
    }
    if(controller.signal.aborted)return;
    url=URL.createObjectURL(blob);
    const audio=new Audio(url); current=audio;
    const cleanup=()=>{URL.revokeObjectURL(audio.src);if(current===audio)current=undefined;};
    audio.addEventListener('ended',cleanup,{once:true});
    audio.addEventListener('pause',cleanup,{once:true});
    audio.addEventListener('error',cleanup,{once:true});
    const sink=localStorage.getItem(outputKey);
    if(sink){
      const routed=audio as HTMLAudioElement & {setSinkId?:(id:string)=>Promise<void>};
      if(!routed.setSinkId)throw Error('出力先指定非対応');
      await routed.setSinkId(sink);
    }
    if(controller.signal.aborted||current!==audio){cleanup();return;}
    const finished=new Promise<boolean>(resolve=>{audio.addEventListener('ended',()=>resolve(true),{once:true});audio.addEventListener('pause',()=>resolve(false),{once:true});audio.addEventListener('error',()=>resolve(false),{once:true});controller.signal.addEventListener('abort',()=>{audio.pause();resolve(false);},{once:true});playbackTimer=setTimeout(()=>{resolve(false);audio.pause();},180000);});
    await audio.play();
    clearTimeout(timer);
    if(!await finished&&!controller.signal.aborted)throw Error('音声再生中断・タイムアウト');
  }catch(e){if(url){URL.revokeObjectURL(url);if(current?.src===url){current.pause();current=undefined;}}if(!controller.signal.aborted)throw e; if(pending===controller)throw Error('音声合成タイムアウトまたは停止');}
  finally{clearTimeout(timer);clearTimeout(playbackTimer);if(pending===controller)pending=undefined;}
}

export async function prepareVoice(text:string,token:string,speed:number,style:string,signal:AbortSignal,reading?:string){
 const response=await fetch('/__dnms/voice/speak',{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},body:JSON.stringify({text,reading,speed,style}),signal:AbortSignal.any([signal,AbortSignal.timeout(195000)])});
 if(!response.ok)throw Error('音声合成 HTTP '+response.status);
 const blob=await response.blob();signal.throwIfAborted();return blob;
}
export async function playPreparedVoice(blob:Blob,signal:AbortSignal){
 signal.throwIfAborted();stopVoice();
 const controller=new AbortController();pending=controller;
 const url=URL.createObjectURL(blob),audio=new Audio(url);current=audio;preparedActive=true;
 const abort=()=>controller.abort();signal.addEventListener('abort',abort,{once:true});
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const sink=localStorage.getItem(outputKey);
  if(sink){const routed=audio as HTMLAudioElement & {setSinkId?:(id:string)=>Promise<void>};if(!routed.setSinkId)throw Error('出力先指定非対応');await routed.setSinkId(sink);}
  controller.signal.throwIfAborted();
  const done=new Promise<boolean>(resolve=>{audio.onended=()=>resolve(true);audio.onerror=audio.onpause=()=>resolve(false);controller.signal.addEventListener('abort',()=>{audio.pause();resolve(false);},{once:true});timer=setTimeout(()=>{controller.abort();resolve(false);},180000);});
  await audio.play();if(!await done&&!signal.aborted)console.warn('[DNMS voice] 通話音声クリップ中断',new Date().toISOString(),audio.error);
 }finally{preparedActive=false;clearTimeout(timer);signal.removeEventListener('abort',abort);audio.pause();URL.revokeObjectURL(url);if(current===audio)current=undefined;if(pending===controller)pending=undefined;}
}
