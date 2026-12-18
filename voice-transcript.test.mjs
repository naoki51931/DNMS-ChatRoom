import test from 'node:test';
import assert from 'node:assert/strict';
import {completedSpeech,callMessageLabel} from './voice-transcript.ts';
import {createVoiceQueue} from './voice-queue.ts';
globalThis.localStorage={getItem:()=>null};
globalThis.Audio=class { constructor(src){this.src=src;} async play(){setTimeout(()=>this.onended?.(),0);} pause(){} };
globalThis.AudioContext=class{async decodeAudioData(){return {sampleRate:100,getChannelData:()=>new Float32Array(100)};}async close(){}};
test('only playback-completed clips are recorded, including before later failure',async()=>{
 const result=completedSpeech(),controller=new AbortController(),blob=new Blob(['audio']);
 const queue=createVoiceQueue(controller.signal,async text=>{if(text==='失敗。')throw Error('TTS failure');return blob;},(text,clip)=>result.add(text,clip));
 queue.enqueue('こんにちは。');queue.enqueue('失敗。');queue.enqueue('未再生。');
 await assert.rejects(queue.drain(),/TTS failure/);await queue.close();
 assert.equal(result.text,'こんにちは。');assert.deepEqual(result.clips,[blob]);
});
test('chat labels distinguish an X call from typed player messages',()=>{
 const tick=Date.now(),name=id=>id===0?'プレイヤー':'NPC'+id;
 assert.match(callMessageLabel({from:0,to:1,tick,callSource:'x'},name),/^\[X通話 .*\] 相手 → NPC1$/);
 assert.match(callMessageLabel({from:1,to:0,tick,callSource:'x'},name),/NPC1 → 相手$/);
 assert.match(callMessageLabel({from:0,to:0,tick,callSource:'x'},name),/相手 → 全体$/);
 assert.equal(callMessageLabel({from:0,to:1,tick},name),'プレイヤー → NPC1');
});
