import test from 'node:test';
import assert from 'node:assert/strict';
import {mountVoiceCall} from './voice-call.ts';
import {callLogText} from './voice-call-log.ts';
class Elem {
 children=[];style={};value='';textContent='';disabled=false;checked=false;
 append(...nodes){this.children.push(...nodes);}
 before(node){this.panel=node;}
 setAttribute(){}
 scrollIntoView(){}
 click(){return this.onclick?.();}
}
const events=new Map();
globalThis.window={addEventListener:(name,fn)=>events.set(name,fn)};
globalThis.document={createElement:()=>new Elem(),createTextNode:text=>text,addEventListener(){}};
globalThis.confirm=()=>false;
globalThis.localStorage={getItem:()=> 'virtual-output'};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{enumerateDevices:async()=>[{kind:'audiooutput',deviceId:'virtual-output'}]}}});
let actions=[];
globalThis.Audio=class {
 constructor(url){this.src=url;}
 async setSinkId(){actions.push('route');}
 async play(){actions.push('play');setTimeout(()=>this.onended?.(),0);}
 pause(){}
};
globalThis.AudioContext=class {
 async decodeAudioData(){return {sampleRate:100,getChannelData:()=>new Float32Array(100)};}
 async close(){}
};
test('external call plays greeting before checking recognition; reports missing settings',async()=>{
 const origFetch=globalThis.fetch;
 globalThis.fetch=async(url)=>{
  actions.push(url);
  if(url.endsWith('/speak'))return new Response(new Uint8Array(100),{headers:{'Content-Type':'audio/wav'}});
  if(url.endsWith('/external-check'))return new Response('Missing settings: DNMS_WHISPER_MODEL',{status:400});
  throw Error('Unexpected request '+url);
 };
 try{
  const host=new Elem();mountVoiceCall(host,async()=>{throw Error('Unexpected reply');});
  events.get('dnms-x-call-connected')();
  for(let i=0;i<100&&!callLogText().includes('外部通話準備失敗');i++)await new Promise(r=>setTimeout(r,5));
  assert.ok(callLogText().includes('挨拶再生完了'));
  assert.ok(callLogText().includes('Missing settings: DNMS_WHISPER_MODEL'));
  assert.ok(actions.indexOf('play')<actions.indexOf('/__dnms/voice/control/external-check'));
  assert.ok(!actions.includes('/__dnms/voice/control/listen'));
 }finally{globalThis.fetch=origFetch;}
});

test('X call forwards the recognized speech and consent even when AI reply fails',async()=>{
 const origFetch=globalThis.fetch,prevConfirm=globalThis.confirm;
 globalThis.confirm=()=>true;
 const greetings=[],heard=[];
 globalThis.fetch=async url=>{
  if(url.endsWith('/speak'))return new Response(new Uint8Array(100),{headers:{'Content-Type':'audio/wav'}});
  if(url.endsWith('/external-check'))return Response.json({configured:true});
  if(url.endsWith('/listen'))return Response.json({text:'今日は元気ですか？'});
  if(url.endsWith('/cancel'))return Response.json({cancelled:true});
  throw Error('Unexpected request '+url);
 };
 const host=new Elem();
 try{
  mountVoiceCall(host,async(text,token,signal,remember,source)=>{heard.push({text,remember,source});throw Error('AI unavailable');},(text,clip,source)=>greetings.push({text,source}));
  events.get('dnms-x-call-connected')();
  for(let i=0;i<100&&!heard.length;i++)await new Promise(r=>setTimeout(r,5));
  assert.deepEqual(heard,[{text:'今日は元気ですか？',remember:true,source:'x'}]);
  assert.equal(greetings.length,1);assert.equal(greetings[0].source,'x');
 }finally{
  host.panel.children.find(e=>e?.textContent==='通話終了')?.click();
  globalThis.fetch=origFetch;globalThis.confirm=prevConfirm;
 }
});
test('X call does not request greeting storage without consent',async()=>{
 const origFetch=globalThis.fetch,prevConfirm=globalThis.confirm;globalThis.confirm=()=>false;
 const greetings=[];
 globalThis.fetch=async url=>url.endsWith('/speak')?new Response(new Uint8Array(100),{headers:{'Content-Type':'audio/wav'}}):new Response('Whisper probe failed',{status:502});
 try{
  const host=new Elem();mountVoiceCall(host,async()=>{},(...args)=>greetings.push(args));events.get('dnms-x-call-connected')();
  for(let i=0;i<100&&!callLogText().includes('Whisper probe failed');i++)await new Promise(r=>setTimeout(r,5));
  assert.ok(callLogText().includes('Whisper probe failed'));assert.deepEqual(greetings,[]);
 }finally{globalThis.fetch=origFetch;globalThis.confirm=prevConfirm;}
});
