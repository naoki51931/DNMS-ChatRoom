import test from 'node:test';import assert from 'node:assert/strict';
import {playPreparedVoice,speakVoice,stopVoice} from './voice-client.ts';
import {callLogText} from './voice-call-log.ts';
const blob=new Blob([new Uint8Array(100)],{type:'audio/wav'});
globalThis.localStorage={getItem:()=> 'virtual-output'};
globalThis.fetch=async()=>new Response(blob,{headers:{'Content-Type':'audio/wav'}});
globalThis.AudioContext=class {async decodeAudioData(){return {sampleRate:100,getChannelData:()=>new Float32Array(100)};}async close(){}};
let mode='natural',routed=0,instance;
globalThis.Audio=class {
 constructor(src){this.src=src;instance=this;}
 currentTime=0;duration=2.938;paused=true;ended=false;error=null;
 async setSinkId(){routed++;}
 async play(){
  this.paused=false;
  setTimeout(()=>{
   this.paused=true;
   if(mode==='error'){this.error={code:3};this.onerror?.();return;}
   if(mode==='hang')return;
   if(mode==='pause'){this.currentTime=1;this.onpause?.();return;}
   this.currentTime=this.duration;
   if(mode==='natural'){this.ended=true;this.onpause?.();this.onended?.();}
   else {this.onpause?.();setTimeout(()=>{this.ended=true;this.onended?.();},5);}
  },5);
 }
 pause(){this.paused=true;this.onpause?.();}
};
test('normal pause before ended completes and preserves selected device',async()=>{
 mode='natural';assert.equal(await playPreparedVoice(blob,new AbortController().signal),true);assert.equal(routed,1);
 assert.match(callLogText(),/音声再生終了.*position=2.938s \/ duration=2.938s \/ ended=true/);
});
test('pause just before delayed ended is success, not a false interruption',async()=>{
 mode='delayed';assert.equal(await playPreparedVoice(blob,new AbortController().signal),true);
});
test('actual mid-clip pause remains an error with playback position',async()=>{
 mode='pause';await assert.rejects(playPreparedVoice(blob,new AbortController().signal),/途中で一時停止.*position=1.000s/);
});
test('media error remains an error',async()=>{
 mode='error';await assert.rejects(playPreparedVoice(blob,new AbortController().signal),/MediaError 3/);
});
test('manual abort is not logged as a failure or counted as complete',async()=>{
 mode='hang';const c=new AbortController();const p=playPreparedVoice(blob,c.signal);
 setTimeout(()=>c.abort(),15);assert.equal(await p,false);
});
test('chat history speaker uses the same normal-end logic',async()=>{
 mode='natural';await speakVoice('こんにちは','local');assert.equal(instance.ended,true);
 mode='pause';await assert.rejects(speakVoice('こんにちは','local'),/途中で一時停止/);
});
