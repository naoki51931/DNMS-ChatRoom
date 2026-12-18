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
