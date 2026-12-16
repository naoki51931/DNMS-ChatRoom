import test from 'node:test';
import assert from 'node:assert/strict';
import {beginCallThinking,finishCallThinking,filterVoiceEcho} from './voice-client.ts';
let spoken=[],canceled=0,active;
globalThis.localStorage={getItem:()=>null};
globalThis.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
globalThis.speechSynthesis={speak(u){spoken.push(u.text);active=u;u.onstart?.();},cancel(){canceled++;active=undefined;}};
globalThis.window={speechSynthesis};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
test('quick reply skips acknowledgement',async()=>{
 const s=new AbortController();const dispose=beginCallThinking(s.signal,()=>undefined,true);
 await finishCallThinking(s.signal);await delay(700);assert.equal(spoken.length,0);dispose();
});
test('slow reply uses one fallback, drains before full reply, filters echo',async()=>{
 const s=new AbortController();const dispose=beginCallThinking(s.signal,()=>undefined,true);
 await delay(700);assert.equal(spoken.length,1);assert.equal(filterVoiceEcho(active.text),'');
 let done=false;const drain=finishCallThinking(s.signal).then(()=>{done=true;});
 await delay(20);assert.equal(done,false);active.onend();await drain;dispose();assert.equal(spoken.length,1);
});
test('abort before and during acknowledgement',async()=>{
 const a=new AbortController();beginCallThinking(a.signal,()=>undefined,true);a.abort();await delay(700);assert.equal(spoken.length,1);
 const b=new AbortController();beginCallThinking(b.signal,()=>undefined,true);await delay(700);assert.equal(spoken.length,2);b.abort();assert.equal(canceled,1);await finishCallThinking(b.signal);
});
test('external or configured output does not use unrouted fallback',async()=>{
 const s=new AbortController();const dispose=beginCallThinking(s.signal,()=>undefined,false);
 await delay(700);await finishCallThinking(s.signal);dispose();assert.equal(spoken.length,2);
 globalThis.localStorage={getItem:()=> 'configured'};
 const a=new AbortController();const close=beginCallThinking(a.signal,()=>undefined,true);await delay(700);await finishCallThinking(a.signal);close();assert.equal(spoken.length,2);
});
