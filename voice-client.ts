
import {callLog,callErrorKind} from './voice-call-log.ts';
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
let acousticRef:{audio:HTMLAudioElement;levels:number[]}|undefined;
let acousticMatchUntil=0;
export function isAcousticEcho(){return Date.now()<acousticMatchUntil;}
export async function monitorAcousticEcho(signal:AbortSignal){
 const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
 const ctx=new AudioContext();const analyser=ctx.createAnalyser();analyser.fftSize=1024;ctx.createMediaStreamSource(stream).connect(analyser);
 const samples=new Float32Array(1024),history:number[]=[];let timer:ReturnType<typeof setInterval>|undefined;
 const close=()=>{clearInterval(timer);stream.getTracks().forEach(t=>t.stop());void ctx.close().catch(()=>{});acousticMatchUntil=0;};
 if(signal.aborted){close();return;}signal.addEventListener('abort',close,{once:true});
 try{await ctx.resume();if(signal.aborted)return;timer=setInterval(()=>{
 const ref=acousticRef;if(!ref||ref.audio.paused){history.length=0;return;}
 analyser.getFloatTimeDomainData(samples);history.push(Math.sqrt(samples.reduce((a,b)=>a+b*b,0)/samples.length));if(history.length>20)history.shift();if(history.length<20)return;
 const mean=history.reduce((a,b)=>a+b,0)/20;if(mean<.004)return;
 const end=Math.floor(ref.audio.currentTime*50);let best=0;
 for(let lag=0;lag<=25;lag++){const start=end-lag-19;if(start<0||start+20>ref.levels.length)continue;const x=ref.levels.slice(start,start+20),m=x.reduce((a,b)=>a+b,0)/20;let xy=0,xx=0,yy=0;for(let i=0;i<20;i++){const a=x[i]-m,b=history[i]-mean;xy+=a*b;xx+=a*a;yy+=b*b;}if(xx>1e-6&&yy>1e-6)best=Math.max(best,xy/Math.sqrt(xx*yy));}
 if(best>.94)acousticMatchUntil=Date.now()+250;
 },20);}catch(e){close();throw e;}
}
async function setAcousticReference(blob:Blob,audio:HTMLAudioElement){
 const ctx=new AudioContext();try{const decoded=await ctx.decodeAudioData(await blob.arrayBuffer());const x=decoded.getChannelData(0),step=Math.max(1,Math.round(decoded.sampleRate/50)),levels:number[]=[];for(let p=0;p<x.length;p+=step){let sum=0;const end=Math.min(p+step,x.length);for(let i=p;i<end;i++)sum+=x[i]*x[i];levels.push(Math.sqrt(sum/(end-p)));}acousticRef={audio,levels};}finally{await ctx.close();}
}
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
 callLog('音声合成開始',String(text.length)+' 文字');
 const response=await fetch('/__dnms/voice/speak',{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},body:JSON.stringify({text,reading,speed,style}),signal:AbortSignal.any([signal,AbortSignal.timeout(195000)])});
 callLog('音声合成 HTTP',String(response.status));if(!response.ok)throw Error('音声合成 HTTP '+response.status+': '+(await response.text()).slice(0,300));
 const blob=await response.blob();signal.throwIfAborted();if(blob.size<=44||!blob.type.includes('audio/'))throw Error('音声合成データが不正');callLog('音声合成成功',String(blob.size)+' bytes');clipText.set(blob,[text,reading??text]);return blob;
}
export async function playPreparedVoice(blob:Blob,signal:AbortSignal){
 signal.throwIfAborted();stopVoice();
 const controller=new AbortController();pending=controller;
 const url=URL.createObjectURL(blob),audio=new Audio(url);current=audio;preparedActive=true;
 const abort=()=>controller.abort();signal.addEventListener('abort',abort,{once:true});
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const sink=localStorage.getItem(outputKey);
  callLog('通話音声出力',sink?'指定デバイス':'既定デバイス');
  if(sink){const routed=audio as HTMLAudioElement & {setSinkId?:(id:string)=>Promise<void>};if(!routed.setSinkId)throw Error('出力先指定非対応');await routed.setSinkId(sink);}
  controller.signal.throwIfAborted();
  const done=new Promise<boolean>(resolve=>{audio.onended=()=>resolve(true);audio.onerror=audio.onpause=()=>resolve(false);controller.signal.addEventListener('abort',()=>{audio.pause();resolve(false);},{once:true});timer=setTimeout(()=>{resolve(false);audio.pause();},180000);});
  markVoiceEcho(...(clipText.get(blob)??[]));await setAcousticReference(blob,audio).catch(console.warn);controller.signal.throwIfAborted();await audio.play();callLog('音声再生開始');const complete=await done;if(complete)callLog('音声再生終了');else if(!controller.signal.aborted){callLog('音声再生失敗',audio.error?'MediaError '+audio.error.code:'再生中断・タイムアウト');throw Error('通話音声再生失敗');}else callLog('音声再生停止');return complete;
 }catch(e){callLog('音声出力エラー',callErrorKind(e));throw e;}finally{if(acousticRef?.audio===audio)acousticRef=undefined;echoUntil=Date.now()+1500;preparedActive=false;clearTimeout(timer);signal.removeEventListener('abort',abort);audio.pause();URL.revokeObjectURL(url);if(current===audio)current=undefined;if(pending===controller)pending=undefined;}
}


// A short acknowledgement is separate from reply clips and never enters chat history.
const thinkingText='うん、ちょっと考えてるね。';
const thinkingKey=JSON.stringify(['call-thinking-v1',thinkingText]);
export async function warmCallThinking(signal:AbortSignal){
 let blob=await voiceCache(thinkingKey);
 signal.throwIfAborted();
 if(!blob||blob.size<=44){
  blob=await prepareVoice(thinkingText,'local',1,'Neutral',signal,thinkingText);
  if(blob.size<=44)throw Error('待機音声が空です');
  void voiceCache(thinkingKey,blob);
 }
 clipText.set(blob,[thinkingText]);
 return blob;
}
const thinkingTurns=new WeakMap<AbortSignal,{finish:()=>Promise<void>;cancel:()=>void}>();
// The device voice is only a local fallback; never bypass a configured output.
function playThinkingFallback(signal:AbortSignal):Promise<void>{
 if(signal.aborted||!('speechSynthesis'in window)||localStorage.getItem(outputKey))return Promise.resolve();
 return new Promise(resolve=>{
  const u=new SpeechSynthesisUtterance(thinkingText);u.lang='ja-JP';
  const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);u.onend=u.onerror=null;markVoiceEcho(thinkingText);resolve();};
  const abort=()=>{finish();speechSynthesis.cancel();};
  const timer=setTimeout(abort,4000);
  u.onend=u.onerror=finish;u.onstart=()=>markVoiceEcho(thinkingText);
  signal.addEventListener('abort',abort,{once:true});
  try{markVoiceEcho(thinkingText);speechSynthesis.speak(u);}catch{finish();}
 });
}
export function beginCallThinking(signal:AbortSignal,getClip:()=>Blob|undefined,allowFallback:boolean){
 const controller=new AbortController();let playback=Promise.resolve();
 let timer:ReturnType<typeof setTimeout>|undefined;
 const cancel=()=>{clearTimeout(timer);controller.abort();signal.removeEventListener('abort',cancel);thinkingTurns.delete(signal);};
 const finish=async()=>{clearTimeout(timer);await playback;};
 if(signal.aborted)return cancel;
 thinkingTurns.set(signal,{finish,cancel});
 signal.addEventListener('abort',cancel,{once:true});
 timer=setTimeout(()=>{
  if(controller.signal.aborted)return;
  const clip=getClip();
  playback=(async()=>{
   if(clip)await playPreparedVoice(clip,AbortSignal.any([controller.signal,AbortSignal.timeout(5000)]));
   else if(allowFallback)await playThinkingFallback(controller.signal);
  })().catch(e=>{if(!controller.signal.aborted)console.warn('[DNMS voice] 待機音声を省略',e);});
 },650);
 return cancel;
}
export async function finishCallThinking(signal:AbortSignal){await thinkingTurns.get(signal)?.finish();}
