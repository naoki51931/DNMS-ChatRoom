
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
// Save the exact synthesized call clips in a single WAV for instant history playback.
export async function saveCallVoice(text:string,actor:number,clips:Blob[]){
 if(!clips.length)return;
 try{
 let fmt:Uint8Array|undefined;const data:Uint8Array[]=[];let total=0;
 for(const clip of clips){
 const bytes=new Uint8Array(await clip.arrayBuffer()),v=new DataView(bytes.buffer);
 const tag=(p:number)=>String.fromCharCode(...bytes.subarray(p,p+4));
 if(bytes.length<44||tag(0)!=='RIFF'||tag(8)!=='WAVE')return;
 let f:Uint8Array|undefined,d:Uint8Array|undefined;
 for(let p=12;p+8<=bytes.length;){const n=v.getUint32(p+4,true),end=p+8+n;if(end>bytes.length)return;if(tag(p)==='fmt ')f=bytes.slice(p+8,end);if(tag(p)==='data')d=bytes.slice(p+8,end);p=end+n%2;}
 if(!f||f.length<16||!d)return;
 if(fmt&&(fmt.length!==f.length||fmt.some((x,i)=>x!==f![i])))return;
 fmt=f;data.push(d);total+=d.length;if(total>32*1024*1024)return;
 }
 if(!fmt)return;
 const pad=fmt.length%2,h=new Uint8Array(28+fmt.length+pad),v=new DataView(h.buffer);
 const put=(p:number,t:string)=>h.set(Array.from(t,c=>c.charCodeAt(0)),p);
 put(0,'RIFF');v.setUint32(4,h.length+total+total%2-8,true);put(8,'WAVE');put(12,'fmt ');v.setUint32(16,fmt.length,true);h.set(fmt,20);put(20+fmt.length+pad,'data');v.setUint32(24+fmt.length+pad,total,true);
 const blob=new Blob([h.buffer,...data.map(d=>d.buffer as ArrayBuffer),new Uint8Array(total%2).buffer],{type:'audio/wav'});
 await voiceCache(JSON.stringify(['call-nao-v1',actor,text]),blob);
 }catch(e){console.warn('[DNMS voice] 通話音声保存失敗',e);}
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
const clipText=new WeakMap<Blob,string[]>();
let echoTexts:string[]=[],echoUntil=0;
const normEcho=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));
export function markVoiceEcho(...texts:string[]){echoTexts=texts.map(normEcho).filter(Boolean);echoUntil=Date.now()+1500;}
export function filterVoiceEcho(text:string){
 if(!preparedActive&&Date.now()>echoUntil)return text;
 const normalized=normEcho(text);if(!normalized)return '';
 if(echoTexts.some(t=>t.includes(normalized)))return '';
 // Remove only contiguous matches of at least four characters, retaining novel speech.
 let out=normalized;
 for(const t of echoTexts){for(let i=0;i<out.length;){let n=Math.min(out.length-i,t.length);while(n>=4&&!t.includes(out.slice(i,i+n)))n--;if(n>=4)out=out.slice(0,i)+out.slice(i+n);else i++;}}
 return out===normalized?text:out;
}
let current: HTMLAudioElement | undefined;
let pending: AbortController | undefined;
export function stopVoice() {
  pending?.abort(); pending=undefined;
  if(current){current.pause(); current=undefined;}
}
let preparedActive=false;
export function isCallVoicePlaying(){return preparedActive;}
export async function speakVoice(text:string, token:string, speed=1, style='Neutral', reading?:string, actor?:number) {
  if(preparedActive)throw Error('通話音声の再生中です。通話終了後に再生してください');
  stopVoice();
  const controller=new AbortController(); pending=controller;
  let playbackTimer:ReturnType<typeof setTimeout>|undefined;
  const timer=setTimeout(()=>controller.abort(),195000);
  let url:string|undefined;
  try {
    const key=JSON.stringify(['nao-v1',text,reading??text,speed,style]);
    let blob=actor===undefined?undefined:await voiceCache(JSON.stringify(['call-nao-v1',actor,text]));
    blob??=await voiceCache(key);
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
 const blob=await response.blob();signal.throwIfAborted();clipText.set(blob,[text,reading??text]);return blob;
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
  markVoiceEcho(...(clipText.get(blob)??[]));await audio.play();if(!await done&&!signal.aborted)console.warn('[DNMS voice] 通話音声クリップ中断',new Date().toISOString(),audio.error);
 }finally{echoUntil=Date.now()+1500;preparedActive=false;clearTimeout(timer);signal.removeEventListener('abort',abort);audio.pause();URL.revokeObjectURL(url);if(current===audio)current=undefined;if(pending===controller)pending=undefined;}
}
