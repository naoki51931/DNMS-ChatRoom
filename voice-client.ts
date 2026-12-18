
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
type VoiceOutput={deviceId:string;label:string;kind:string};
async function listVoiceOutputs(){
  if(!navigator.mediaDevices?.enumerateDevices)throw Error('音声デバイス選択非対応');
  return (await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audiooutput'&&d.deviceId);
}
function outputName(device:VoiceOutput,index:number){return device.label||'出力先 '+(index+1)+'（名前非公開）';}
function describeOutput(id:string,devices:VoiceOutput[]){
  if(!id)return '既定（0）';
  const index=devices.findIndex(d=>d.deviceId===id);
  return index<0?'保存済み（現在の一覧にありません・再選択してください）':outputName(devices[index],index)+'（番号 '+(index+1)+'）';
}
export async function savedVoiceOutput(){
  const id=localStorage.getItem(outputKey)||'';
  if(!id)return '既定（0）';
  try{return describeOutput(id,await listVoiceOutputs());}catch{return '保存済み（出力先を確認できません）';}
}
async function verifyOutput(id:string){
  const audio=new Audio() as HTMLAudioElement & {setSinkId?:(id:string)=>Promise<void>};
  if(!audio.setSinkId)throw Error('出力先指定に非対応のブラウザです');
  try{await audio.setSinkId(id);}catch(e){
    const name=e instanceof Error?e.name:'';
    throw Error(name==='NotAllowedError'||name==='SecurityError'?'選択した出力先へのアクセスが許可されていません。ブラウザのマイク／音声権限を確認してください。':name==='NotFoundError'?'選択した出力先が見つかりません。仮想ケーブルを確認してください。':'選択した出力先を使用できません。Windowsのサウンド設定を確認してください。');
  }
}
let temporaryOutput:{id:string;signal:AbortSignal}|undefined;
function cableCandidates(list:VoiceOutput[]){
 const devices=list.filter(d=>!['default','communications'].includes(d.deviceId));
 const standard=devices.filter(d=>/^\s*CABLE\s+Input(?:\s*\(|\s*$)/i.test(d.label));
 const aliases=devices.filter(d=>/\bVB-Audio\s+Virtual\s+Cable\b/i.test(d.label)&&! /\bCABLE\s+Output\b/i.test(d.label)&&(/\bCABLE\s+In\s+16\s+Ch\b/i.test(d.label)||/スピーカー|Speakers?/i.test(d.label)));
 const saved=localStorage.getItem(outputKey);
 const selected=[...standard,...aliases].find(d=>d.deviceId===saved);
 if(selected)return [selected];
 if(standard.length)return standard;
 const speakers=aliases.filter(d=>/スピーカー|Speakers?/i.test(d.label));
 return speakers.length?speakers:aliases;
}
function cableError(code:string,message:string):never{
 callLog('CABLE Input 検査失敗',code);
 throw Error(code+'：'+message);
}
export async function checkCableOutput(requestLabels=false,signal?:AbortSignal){
 callLog('CABLE Input 検査開始');
 let stream:MediaStream|undefined;
 try{
  let list:VoiceOutput[]=[];
  try{list=await listVoiceOutputs();}catch{cableError('DNMS_CABLE_ENUM_FAILED','ブラウザの音声デバイス一覧を取得できません。');}
  signal?.throwIfAborted();
  let matches=cableCandidates(list);
  // Chrome can hide device names until microphone access is granted. Only request
  // access following the user's explicit call-start permission, then discard stream.
  if(!matches.length&&requestLabels&&(!list.length||list.some(d=>!d.label))){
   if(!navigator.mediaDevices?.getUserMedia)cableError('DNMS_CABLE_PERMISSION_REQUIRED','マイク権限を許可してから再試行してください。');
   callLog('出力デバイス名の取得','マイク権限確認・会話の録音なし');
   try{stream=await navigator.mediaDevices.getUserMedia({audio:true});}
   catch{cableError('DNMS_CABLE_PERMISSION_REQUIRED','ChromeでChatRoomのマイク使用を許可してください。');}
   signal?.throwIfAborted();
   try{list=await listVoiceOutputs();}catch{cableError('DNMS_CABLE_ENUM_FAILED','音声デバイス一覧を取得できません。');}
   matches=cableCandidates(list);
  }
  callLog('CABLE Input 検査結果','出力 '+list.length+' 件 / 名前あり '+list.filter(d=>d.label).length+' 件 / ケーブル候補 '+matches.length+' 件');
  if(!matches.length)cableError(!list.length||list.some(d=>!d.label)?'DNMS_CABLE_PERMISSION_REQUIRED':'DNMS_CABLE_NOT_FOUND','CABLE Inputが見つかりません。ブラウザのマイク許可・Windowsの再生デバイスを確認してください。');
  const saved=localStorage.getItem(outputKey);
  const chosen=matches.length===1?matches[0]:matches.find(d=>d.deviceId===saved);
  if(!chosen)cableError('DNMS_CABLE_AMBIGUOUS','CABLE Inputが複数あります。音声出力先設定から使用するCABLE Inputを選択してください。');
  signal?.throwIfAborted();
  try{await verifyOutput(chosen.deviceId);}catch(e){cableError('DNMS_CABLE_SINK_FAILED',e instanceof Error?e.message:'選択した出力先を使用できません。');}
  callLog('CABLE Input 検査成功');
  return chosen.deviceId;
 }finally{stream?.getTracks().forEach(track=>track.stop());}
}
export async function usePcOutput(signal:AbortSignal){
 const list=await listVoiceOutputs();
 const physical=list.filter(d=>!['default','communications'].includes(d.deviceId)&&!/CABLE|VB-Audio|Voicemeeter|virtual/i.test(d.label));
 const device=physical.find(d=>/Realtek/i.test(d.label))??physical.find(d=>/スピーカー|Speakers?|Headphones/i.test(d.label));
 const id=device?.deviceId??'default';
 await verifyOutput(id);signal.throwIfAborted();
 const chosen={id,signal};temporaryOutput=chosen;
 signal.addEventListener('abort',()=>{if(temporaryOutput===chosen)temporaryOutput=undefined;},{once:true});
 callLog('PCテスト音声出力',device?'物理スピーカー':'システム既定');
}
let adminMonitor:{id:string;signal:AbortSignal}|undefined;
export async function startAdminParticipation(signal:AbortSignal){
 const cable=temporaryOutput?.id;if(!cable)throw Error('管理者参加にはVB-CABLE自動切替が必要です');
 const physical=(d:MediaDeviceInfo)=>!!d.label&&!['default','communications'].includes(d.deviceId)&&!/CABLE|VB-Audio|Voicemeeter|virtual|stereo mix/i.test(d.label);
 const devices=await navigator.mediaDevices.enumerateDevices();
 const mic=devices.filter(d=>d.kind==='audioinput'&&physical(d)).find(d=>/Realtek|マイク|microphone/i.test(d.label));
 const speaker=devices.filter(d=>d.kind==='audiooutput'&&physical(d)).find(d=>/Realtek|スピーカー|speaker|headphone/i.test(d.label));
 if(!mic||!speaker)throw Error('管理者用の物理マイク・スピーカーを確認してください');
 await verifyOutput(speaker.deviceId);signal.throwIfAborted();
 const stream=await navigator.mediaDevices.getUserMedia({audio:{deviceId:{exact:mic.deviceId},echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
 const relay=new Audio();relay.srcObject=stream;
 const routed=relay as HTMLAudioElement & {setSinkId?:(id:string)=>Promise<void>};
 const monitor={id:speaker.deviceId,signal};
 const cleanup=()=>{relay.pause();relay.srcObject=null;stream.getTracks().forEach(t=>t.stop());if(adminMonitor===monitor)adminMonitor=undefined;};
 try{signal.throwIfAborted();signal.addEventListener('abort',cleanup,{once:true});if(!routed.setSinkId)throw Error('音声出力先指定非対応');await routed.setSinkId(cable);signal.throwIfAborted();await relay.play();signal.throwIfAborted();adminMonitor=monitor;callLog('管理者参加','物理マイク → CABLE / 奈央 → PCスピーカー');}catch(e){cleanup();throw e;}
}
export async function useCableOutput(signal:AbortSignal){
 const id=await checkCableOutput(true,signal);signal.throwIfAborted();const chosen={id,signal};temporaryOutput=chosen;
 signal.addEventListener('abort',()=>{if(temporaryOutput===chosen)temporaryOutput=undefined;},{once:true});
}
export async function chooseVoiceOutput(){
  const devices=await listVoiceOutputs();
  const previous=localStorage.getItem(outputKey)||'';
  const currentIndex=devices.findIndex(d=>d.deviceId===previous);
  const current=describeOutput(previous,devices);
  if(!devices.length)throw Error('選択可能な出力先がありません。ブラウザの音声権限とWindowsのサウンド設定を確認してください。');
  const choice=prompt('現在の出力先: '+current+'\n出力先番号を入力してOK（0: 既定）\n'+devices.map((d,i)=>String(i+1)+': '+outputName(d,i)).join('\n'),previous?(currentIndex>=0?String(currentIndex+1):''):'0');
  if(choice===null)return '変更なし：'+current;
  if(!/^\d+$/.test(choice.trim()))throw Error('出力先番号を入力してください（設定は変更していません）');
  const index=Number(choice);
  if(!Number.isSafeInteger(index)||index<0||index>devices.length)throw Error('無効な出力先（設定は変更していません）');
  const id=index===0?'':devices[index-1].deviceId;
  if(id)await verifyOutput(id);
  try{
    localStorage.setItem(outputKey,id);
    if(localStorage.getItem(outputKey)!==id)throw Error('保存の確認に失敗');
  }catch{
    try{localStorage.setItem(outputKey,previous);}catch{}
    throw Error('出力先の保存に失敗しました。ブラウザのサイトデータ保存設定を確認してください。');
  }
  return '保存済み：'+describeOutput(id,devices);
}
export async function hasVoiceOutput(){
  const id=localStorage.getItem(outputKey);
  if(!id)return false;
  try{if(!(await listVoiceOutputs()).some(d=>d.deviceId===id))return false;await verifyOutput(id);return true;}catch{return false;}
}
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
type PlaybackResult='ended'|'paused'|'error'|'aborted'|'timeout';
function playbackPosition(audio:HTMLAudioElement){
 const seconds=(n:number)=>Number.isFinite(n)?n.toFixed(3):'?';
 return 'position='+seconds(audio.currentTime)+'s / duration='+seconds(audio.duration)+'s / ended='+String(audio.ended===true);
}
// HTML media fires pause before ended at the natural end of playback.
// Do not revoke the blob or classify that pause as an interrupted clip.
function watchPlayback(audio:HTMLAudioElement,signal:AbortSignal,timeout=180000){
 let settled=false,resolveResult!:(result:PlaybackResult)=>void;
 let pauseTimer:ReturnType<typeof setTimeout>|undefined,deadline:ReturnType<typeof setTimeout>|undefined;
 const finished=new Promise<PlaybackResult>(resolve=>{resolveResult=resolve;});
 const dispose=()=>{clearTimeout(pauseTimer);clearTimeout(deadline);signal.removeEventListener('abort',abort);audio.onended=null;audio.onpause=null;audio.onerror=null;};
 const finish=(result:PlaybackResult)=>{if(settled)return;settled=true;dispose();resolveResult(result);};
 const abort=()=>{finish('aborted');audio.pause();};
 audio.onended=()=>finish(signal.aborted?'aborted':'ended');
 audio.onerror=()=>finish(signal.aborted?'aborted':'error');
 audio.onpause=()=>{
  if(signal.aborted){finish('aborted');return;}
  if(audio.error){finish('error');return;}
  if(audio.ended){finish('ended');return;}
  // A browser may deliver the ended flag/event just after pause.
  // Allow it to arrive, but never accept a genuine mid-clip pause as successful.
  clearTimeout(pauseTimer);pauseTimer=setTimeout(()=>{
   if(signal.aborted)finish('aborted');
   else if(audio.error)finish('error');
   else if(audio.ended)finish('ended');
   else if(audio.paused!==false)finish('paused');
  },75);
 };
 signal.addEventListener('abort',abort,{once:true});
 deadline=setTimeout(()=>{finish('timeout');audio.pause();},timeout);
 if(signal.aborted)abort();
 return {finished,dispose};
}
function playbackError(result:PlaybackResult,audio:HTMLAudioElement){
 return result==='error'?'MediaError '+(audio.error?.code??'unknown'):result==='timeout'?'再生タイムアウト':result==='paused'?'途中で一時停止':'再生中断';
}
export async function speakVoice(text:string, token:string, speed=1, style='Neutral', reading?:string, actor?:number) {
  if(preparedActive||temporaryOutput)throw Error('通話音声の再生中です。通話終了後に再生してください');
  stopVoice();
  const controller=new AbortController(); pending=controller;
  const timer=setTimeout(()=>controller.abort(),195000);
  let url:string|undefined,audio:HTMLAudioElement|undefined,watch:ReturnType<typeof watchPlayback>|undefined;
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
    url=URL.createObjectURL(blob);audio=new Audio(url);current=audio;
    const sink=localStorage.getItem(outputKey);
    if(sink){
      const routed=audio as HTMLAudioElement & {setSinkId?:(id:string)=>Promise<void>};
      if(!routed.setSinkId)throw Error('出力先指定非対応');
      await routed.setSinkId(sink);
    }
    if(controller.signal.aborted||current!==audio)return;
    watch=watchPlayback(audio,controller.signal);
    await audio.play();clearTimeout(timer);
    const result=await watch.finished;
    if(result!=='ended'&&!controller.signal.aborted)throw Error(playbackError(result,audio)+' | '+playbackPosition(audio));
  }catch(e){if(!controller.signal.aborted)throw e; if(pending===controller)throw Error('音声合成タイムアウトまたは停止');}
  finally{clearTimeout(timer);watch?.dispose();audio?.pause();if(url)URL.revokeObjectURL(url);if(current===audio)current=undefined;if(pending===controller)pending=undefined;}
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
 let watch:ReturnType<typeof watchPlayback>|undefined;
 let monitorAudio:HTMLAudioElement|undefined;
 try{
  const sink=temporaryOutput?.id??localStorage.getItem(outputKey);
  callLog('通話音声出力',sink?'指定デバイス':'既定デバイス');
  if(sink){const routed=audio as HTMLAudioElement & {setSinkId?:(id:string)=>Promise<void>};if(!routed.setSinkId)throw Error('出力先指定非対応');await routed.setSinkId(sink);}
  controller.signal.throwIfAborted();
  markVoiceEcho(...(clipText.get(blob)??[]));await setAcousticReference(blob,audio).catch(console.warn);controller.signal.throwIfAborted();
  watch=watchPlayback(audio,controller.signal);
  if(adminMonitor&&!adminMonitor.signal.aborted){const local=new Audio(url) as HTMLAudioElement & {setSinkId?:(id:string)=>Promise<void>};monitorAudio=local;if(!local.setSinkId)throw Error('管理者音声出力非対応');await local.setSinkId(adminMonitor.id);controller.signal.throwIfAborted();await local.play();}
  await audio.play();callLog('音声再生開始',playbackPosition(audio));
  const result=await watch.finished;
  if(result==='ended')callLog('音声再生終了',playbackPosition(audio));
  else if(!controller.signal.aborted){const reason=playbackError(result,audio)+' | '+playbackPosition(audio);callLog('音声再生失敗',reason);throw Error('通話音声再生失敗: '+reason);}
  else callLog('音声再生停止',playbackPosition(audio));
  return result==='ended';
 }catch(e){callLog('音声出力エラー',callErrorKind(e));throw e;}finally{if(acousticRef?.audio===audio)acousticRef=undefined;echoUntil=Date.now()+1500;preparedActive=false;watch?.dispose();signal.removeEventListener('abort',abort);monitorAudio?.pause();audio.pause();URL.revokeObjectURL(url);if(current===audio)current=undefined;if(pending===controller)pending=undefined;}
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
