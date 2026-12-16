import test from 'node:test';
import assert from 'node:assert/strict';
import {createPushRecognition} from './voice-ptt.ts';
function setup(timeout=5000){
 const calls=[],drafts=[],results=[];
 const r={start(){calls.push('start');},stop(){calls.push('stop');},abort(){calls.push('abort');}};
 const p=createPushRecognition(r,{draft:t=>drafts.push(t),finish:(t,e)=>results.push([t,e]),filter:t=>t.replace('エコー','')},timeout);
 const say=(...items)=>r.onresult?.({results:items.map(([t,isFinal])=>({isFinal,0:{transcript:t}}))});
 return {r,p,calls,drafts,results,say};
}
test('only a hold starts recognition and release submits final result once',()=>{
 const {r,p,calls,drafts,results,say}=setup();
 assert.deepEqual(calls,[]);p.start();r.onstart();say(['こんにちは',false]);
 assert.deepEqual(drafts,['こんにちは']);assert.deepEqual(results,[]);
 say(['こんにちは',true]);assert.deepEqual(results,[]);
 p.release();assert.deepEqual(calls,['start','stop']);assert.deepEqual(results,[]);
 say(['こんにちは',true],['奈央',true]);r.onend();p.release();assert.deepEqual(results,[['こんにちは奈央',undefined]]);
});
test('natural recognition end does not send while button held',()=>{
 const {r,p,results,say}=setup();p.start();r.onstart();say(['話す',true]);r.onend();assert.deepEqual(results,[]);p.release();assert.deepEqual(results,[['話す',undefined]]);
});
test('cancel, pointer cancellation or focus loss discards all results',()=>{
 const {r,p,calls,results,say}=setup();p.start();r.onstart();say(['送らない',true]);p.cancel();r.onend?.();p.release();assert.deepEqual(calls,['start','abort']);assert.deepEqual(results,[['',undefined]]);
});
test('release before permission or microphone start aborts and does not submit',()=>{
 const {r,p,calls,results}=setup();p.start();p.release();r.onstart?.();r.onend?.();assert.deepEqual(calls,['start','abort']);assert.deepEqual(results,[['',undefined]]);
});
test('only interim result and echo are not submitted',()=>{
 const {r,p,results,say}=setup();p.start();r.onstart();say(['エコー',true],['未確定',false]);p.release();r.onend();assert.deepEqual(results,[['',undefined]]);
});
test('failed recognition finalization aborts rather than submitting uncertain text',async()=>{
 const {r,p,calls,results,say}=setup(10);p.start();r.onstart();say(['内容',true]);p.release();
 await new Promise(resolve=>setTimeout(resolve,30));assert.deepEqual(calls,['start','stop','abort']);assert.match(results[0][1],/タイムアウト/);assert.equal(results[0][0],'');
});
