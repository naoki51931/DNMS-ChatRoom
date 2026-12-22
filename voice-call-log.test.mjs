import test from 'node:test';
import assert from 'node:assert/strict';
import {mountVoiceCall as mountRaw} from './voice-call.ts';
import {callLogText} from './voice-call-log.ts';
class Elem {
 children=[];style={};value='';textContent='';disabled=false;checked=false;
 append(...nodes){this.children.push(...nodes);}
 before(...nodes){this.panel=nodes.at(-1);}
 setAttribute(){}
 scrollIntoView(){}
 focus(){}
 click(){return this.onclick?.();}
}
function findCode(node){if(node?.placeholder==='123456')return node;for(const child of node?.children??[]){const found=findCode(child);if(found)return found;}}
function mountVoiceCall(host,...args){const controls=mountRaw(host,...args);findCode(host.panel).value='123456';const label=host.panel.children.find(e=>e?.children?.some(x=>typeof x==='string'&&x.includes('VB-CABLE 1本')));label.children[0].checked=false;return controls;}
const events=new Map();
globalThis.window={addEventListener:(name,fn)=>events.set(name,fn)};
globalThis.document={createElement:()=>new Elem(),createTextNode:text=>text,addEventListener(){}};
globalThis.confirm=()=>false;
globalThis.location={origin:'http://127.0.0.1:5173'};
globalThis.prompt=()=> '123456';
globalThis.localStorage={getItem:()=> 'virtual-output'};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{enumerateDevices:async()=>[{kind:'audiooutput',deviceId:'virtual-output'}]}}});
let actions=[];
const mockLease=()=>Response.json({lease:'mock-lease',until:Date.now()+60000,remaining:300,level:'free'});
globalThis.Audio=class {
 constructor(url){this.src=url;}
 async setSinkId(){actions.push('route');}
 async play(){actions.push('play');setTimeout(()=>{this.paused=true;this.ended=true;this.onpause?.();this.onended?.();},0);}
 pause(){}
};
globalThis.AudioContext=class {
 async decodeAudioData(){return {sampleRate:100,getChannelData:()=>new Float32Array(100)};}
 async close(){}
};
test('external call validates recognition before conversation playback; reports missing settings',async()=>{
 const origFetch=globalThis.fetch;
 globalThis.fetch=async(url)=>{
  if(url.endsWith('/call-admit'))return mockLease();
  actions.push(url);
  if(url.endsWith('/speak'))return new Response(new Uint8Array(100),{headers:{'Content-Type':'audio/wav'}});
  if(url.endsWith('/external-check'))return new Response('Missing settings: DNMS_WHISPER_MODEL',{status:400});
  throw Error('Unexpected request '+url);
 };
 try{
  const host=new Elem();mountVoiceCall(host,async()=>{throw Error('Unexpected reply');});
  events.get('dnms-x-call-connected')();
  for(let i=0;i<100&&!callLogText().includes('外部通話準備失敗');i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(actions.filter(x=>x==='play').length,0,'pre-filled code skips the authentication announcement');
  assert.ok(callLogText().includes('Missing settings: DNMS_WHISPER_MODEL'));
  assert.ok(actions.includes('/__dnms/voice/control/external-check'));
  assert.ok(!actions.includes('/__dnms/voice/control/listen'));
 }finally{globalThis.fetch=origFetch;}
});

test('X call forwards the recognized speech and consent even when AI reply fails',async()=>{
 const origFetch=globalThis.fetch,prevConfirm=globalThis.confirm;
 globalThis.confirm=()=>true;
 const greetings=[],heard=[];
 globalThis.fetch=async url=>{
  if(url.endsWith('/call-admit'))return mockLease();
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
  assert.equal(greetings.length,0); // diagnostic playback is not conversation history
 }finally{
  host.panel.children.find(e=>e?.textContent==='通話終了')?.click();
  globalThis.fetch=origFetch;globalThis.confirm=prevConfirm;
 }
});
test('X call does not request greeting storage without consent',async()=>{
 const origFetch=globalThis.fetch,prevConfirm=globalThis.confirm;globalThis.confirm=()=>false;
 const greetings=[];
 globalThis.fetch=async url=>url.endsWith('/call-admit')?mockLease():url.endsWith('/speak')?new Response(new Uint8Array(100),{headers:{'Content-Type':'audio/wav'}}):new Response('Whisper probe failed',{status:502});
 try{
  const host=new Elem();mountVoiceCall(host,async()=>{},(...args)=>greetings.push(args));events.get('dnms-x-call-connected')();
  for(let i=0;i<100&&!callLogText().includes('Whisper probe failed');i++)await new Promise(r=>setTimeout(r,5));
  assert.ok(callLogText().includes('Whisper probe failed'));assert.deepEqual(greetings,[]);
 }finally{globalThis.fetch=origFetch;globalThis.confirm=prevConfirm;}
});

test('LINE manual mode routes recognition, response and history as LINE; cannot end X session',async()=>{
 const origFetch=globalThis.fetch,prevConfirm=globalThis.confirm;
 globalThis.confirm=()=>true;
 const requests=[],heard=[],greetings=[];
 globalThis.fetch=async(url,options)=>{
  if(url.endsWith('/call-admit'))return mockLease();
  requests.push({url,body:JSON.parse(options?.body||'{}')});
  if(url.endsWith('/speak'))return new Response(new Uint8Array(100),{headers:{'Content-Type':'audio/wav'}});
  if(url.endsWith('/external-check'))return Response.json({configured:true});
  if(url.endsWith('/listen'))return Response.json({text:'LINEでこんにちは'});
  if(url.endsWith('/cancel'))return Response.json({cancelled:true});
  throw Error('Unexpected request '+url);
 };
 const host=new Elem();
 try{
  const controls=mountVoiceCall(host,async(text,token,signal,remember,source)=>{heard.push({text,remember,source});},(text,clip,source)=>greetings.push(source));
  assert.match(controls.end(),/開始されていません/);
  assert.match(controls.connect(true),/LINEの音声経路/);
  for(let i=0;i<100&&!requests.some(r=>r.url.endsWith('/external-check'));i++)await new Promise(r=>setTimeout(r,5));
  const listenButton=host.panel.children.find(e=>e?.textContent==='発話録音・認識');
  for(let i=0;i<200&&listenButton.disabled;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(listenButton.disabled,false,'manual recording becomes available after startup playback');
  assert.equal(requests.find(r=>r.url.endsWith('/external-check')).body.channel,'line');
  assert.deepEqual(greetings,[]); // diagnostic playback is not conversation history
  assert.equal(requests.filter(r=>r.url.endsWith('/listen')).length,0);
  assert.match(controls.listen(),/開始しました/);
  for(let i=0;i<100&&host.panel.children.find(e=>e?.placeholder==='音声認識結果（確認・修正可能）').value!=='LINEでこんにちは';i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(requests.find(r=>r.url.endsWith('/listen')).body.channel,'line');
  assert.equal(heard.length,0);assert.match(controls.send(),/送信しました/);
  for(let i=0;i<100&&!heard.length;i++)await new Promise(r=>setTimeout(r,5));
  assert.deepEqual(heard,[{text:'LINEでこんにちは',remember:true,source:'line'}]);
  assert.match(controls.end(),/終了しました/);
  const x=mountVoiceCall(new Elem(),async()=>{});
  events.get('dnms-x-call-connected')();
  assert.match(x.end(),/開始されていません/);
  assert.match(x.connect(true),/既存の通話/);
  // Explicitly stop the X session using the original shared handler.
  events.get('pagehide')();
 }finally{host.panel.children.find(e=>e?.textContent==='通話終了')?.click();globalThis.fetch=origFetch;globalThis.confirm=prevConfirm;}
});
test('LINE connection test checks synthesis and input without opening a call or recording/playing',async()=>{
 const origFetch=globalThis.fetch;
 const calls=[],before=actions.filter(a=>a==='play').length;
 globalThis.fetch=async(url,options)=>{
  if(url.endsWith('/call-admit'))return mockLease();
  calls.push({url,body:JSON.parse(options?.body||'{}')});
  if(url.endsWith('/external-check'))return Response.json({configured:true});
  if(url.endsWith('/speak'))return new Response(new Uint8Array(100),{headers:{'Content-Type':'audio/wav'}});
  throw Error('Unexpected '+url);
 };
 try{
  const controls=mountVoiceCall(new Elem(),async()=>{});
  assert.match(await controls.check(),/検査成功/);
  assert.equal(calls[0].body.channel,'line');assert.equal(calls.length,2);
  assert.equal(actions.filter(a=>a==='play').length,before);
  assert.match(controls.end(),/開始されていません/);
 }finally{globalThis.fetch=origFetch;}
});

 test('LINE capture 502 logs a safe diagnostic and allows reconnect',async()=>{
 const original=globalThis.fetch;let captures=0;
 globalThis.fetch=async url=>{
  if(url.endsWith('/call-admit'))return mockLease();
 if(url.endsWith('/speak'))return new Response(new Uint8Array(100),{headers:{'Content-Type':'audio/wav'}});
 if(url.endsWith('/external-check'))return Response.json({configured:true});
 if(url.endsWith('/listen')){captures++;return new Response('DNMS_CAPTURE_OPEN_FAILED',{status:502});}
 throw Error('Unexpected request');
 };
 const host=new Elem();const controls=mountVoiceCall(host,async()=>{throw Error('Unexpected AI call');});
 try{
 controls.connect(false);
 for(let i=0;i<100&&!callLogText().includes('外部通話停止');i++)await new Promise(r=>setTimeout(r,5));
 assert.match(callLogText(),/音声認識エラー詳細.*DNMS_CAPTURE_OPEN_FAILED/);
 assert.equal(captures,1);assert.match(controls.connect(true),/音声経路を準備中/);
 }finally{host.panel.children.find(e=>e?.textContent==='通話終了')?.click();globalThis.fetch=original;}
 });

 test('one cable X call starts route before greeting, passes lease to STT, restores on end',async()=>{
 const prevFetch=globalThis.fetch,prevConfirm=globalThis.confirm,prevNav=globalThis.navigator;
 globalThis.confirm=()=>true;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{enumerateDevices:async()=>[{kind:'audiooutput',deviceId:'cable',label:'CABLE Input (VB-Audio Virtual Cable)'}]}}});
 const requests=[];globalThis.fetch=async(url,opt)=>{
  if(url.endsWith('/call-admit'))return mockLease();
  requests.push({url,body:JSON.parse(opt?.body||'{}')});
  if(url.endsWith('/speak'))return new Response(new Uint8Array(100),{headers:{'Content-Type':'audio/wav'}});
  if(url.endsWith('/listen'))return Response.json({text:''});
  return Response.json({ok:true});
 };
 const host=new Elem();mountRaw(host,async()=>{});findCode(host.panel).value='123456';
 try{
  events.get('dnms-x-call-connected')();
  for(let i=0;i<100&&!requests.some(r=>r.url.endsWith('/listen'));i++)await new Promise(r=>setTimeout(r,5));
  const start=requests.find(r=>r.url.endsWith('/route-start')),listen=requests.find(r=>r.url.endsWith('/listen'));
  assert.ok(start);assert.ok(listen);assert.equal(start.body.channel,'x');assert.equal(listen.body.route_id,start.body.route_id);
  assert.ok(requests.indexOf(start)<requests.findIndex(r=>r.url.endsWith('/listen')));
  host.panel.children.find(e=>e?.textContent==='通話終了').click();
  assert.equal(requests.find(r=>r.url.endsWith('/route-end')).body.route_id,start.body.route_id);
 }finally{host.panel.children.find(e=>e?.textContent==='通話終了')?.click();globalThis.fetch=prevFetch;globalThis.confirm=prevConfirm;Object.defineProperty(globalThis,'navigator',{configurable:true,value:prevNav});}
 });

const waitFor=async predicate=>{
 for(let i=0;i<200;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}
 assert.fail('condition timed out');
};
test('prefilled full-width codes authenticate once without guidance; failures preserve input',async()=>{
 const original=globalThis.fetch;
 const requests=[];let replyCount=0;
 globalThis.fetch=async(url,opt)=>{
  requests.push({url,body:JSON.parse(opt?.body||'{}')});
  if(url.endsWith('/call-admit'))return Response.json({error:'code_expired'},{status:403});
  throw Error('Unexpected request');
 };
 const host=new Elem(),controls=mountVoiceCall(host,async()=>{replyCount++;});
 const input=findCode(host.panel);input.value='　１２３４５６　';
 try{
  controls.connect(true);controls.connect(true);
  await waitFor(()=>host.panel.children.some(e=>e?.textContent==='認証番号期限切れ。新しい番号を発行してください。')||callLogText().includes('認証失敗 | code_expired'));
  assert.equal(requests.filter(r=>r.url.endsWith('/call-admit')).length,1);
  assert.equal(requests[0].body.code,'123456');
  assert.ok(!requests.some(r=>r.url.endsWith('/speak')));
  assert.equal(input.value,'　１２３４５６　');assert.equal(replyCount,0);
  assert.ok(!callLogText().includes('123456'));
 }finally{host.panel.children.find(e=>e?.textContent==='通話終了')?.click();globalThis.fetch=original;}
});

test('failed guidance leaves text entry available; successful admission clears only after success',async()=>{
 const original=globalThis.fetch;let admitResolve;const requests=[];
 globalThis.fetch=async(url,opt)=>{
  requests.push(url);
  if(url.endsWith('/speak'))throw Error('TTS offline');
  if(url.endsWith('/call-admit'))return await new Promise(r=>{admitResolve=()=>r(mockLease());});
  if(url.endsWith('/external-check'))return Response.json({configured:true});
  throw Error('Unexpected request');
 };
 const host=new Elem(),controls=mountVoiceCall(host,async()=>{assert.fail('AI before authentication');});
 const code=findCode(host.panel);code.value='';
 const submit=host.panel.children.find(e=>e?.children?.some(c=>c?.textContent==='入力した番号で認証')).children.find(c=>c?.textContent==='入力した番号で認証');
 try{
  controls.connect(true);await waitFor(()=>submit.hidden===false);
  code.value='１２３';submit.click();assert.equal(requests.filter(x=>x.endsWith('/call-admit')).length,0);
  code.value='１２３４５６';submit.click();await waitFor(()=>!!admitResolve);
  assert.equal(code.value,'１２３４５６');admitResolve();
  await waitFor(()=>requests.some(x=>x.endsWith('/external-check')));
  assert.equal(code.value,'');
 }finally{host.panel.children.find(e=>e?.textContent==='通話終了')?.click();globalThis.fetch=original;}
});

test('uncertain admission is not automatically retried with the same code',async()=>{
 const original=globalThis.fetch;let attempts=0;
 globalThis.fetch=async url=>{if(url.endsWith('/call-admit')){attempts++;throw Error('network');}throw Error('unexpected');};
 const host=new Elem(),controls=mountVoiceCall(host,async()=>{});
 try{
  controls.connect(true);await waitFor(()=>callLogText().includes('認証失敗 | communication'));
  controls.connect(true);await new Promise(r=>setTimeout(r,20));
  assert.equal(attempts,1);
 }finally{host.panel.children.find(e=>e?.textContent==='通話終了')?.click();globalThis.fetch=original;}
});

import {parseSpokenCallCode} from './external-call-billing.ts';
test('spoken call codes accept six Japanese digits and reject unrelated speech',()=>{
 assert.equal(parseSpokenCallCode('認証番号は、いち に さん よん ご ろくです。'),'123456');
 assert.equal(parseSpokenCallCode('１２３４５６'),'123456');
 assert.equal(parseSpokenCallCode('ゼロ いち 二 三 四 五'),'012345');
 for(const text of ['12345','1234567','こんにちは123456','12と3456',''])assert.equal(parseSpokenCallCode(text),undefined);
});
test('connected LINE call verifies one spoken code before AI conversation',async()=>{
 const original=globalThis.fetch;const requests=[];let replies=0;
 globalThis.fetch=async(url,opt)=>{
  requests.push({url,body:JSON.parse(opt?.body||'{}')});
  if(url.endsWith('/speak'))throw Error('TTS unavailable');
  if(url.endsWith('/listen'))return Response.json({text:'１２３４５６'});
  if(url.endsWith('/call-admit'))return mockLease();
  if(url.endsWith('/external-check'))return Response.json({configured:true});
  if(url.endsWith('/cancel'))return Response.json({});
  throw Error('Unexpected request');
 };
 const host=new Elem(),controls=mountVoiceCall(host,async()=>{replies++;});
 findCode(host.panel).value='';
 try{
  controls.connect(true);
  for(let i=0;i<200&&!requests.some(r=>r.url.endsWith('/external-check'));i++)await new Promise(r=>setTimeout(r,5));
  const admit=requests.find(r=>r.url.endsWith('/call-admit'));
  assert.deepEqual(admit.body,{channel:'line',code:'123456'});
  assert.equal(requests.filter(r=>r.url.endsWith('/call-admit')).length,1);
  assert.ok(requests.findIndex(r=>r.url.endsWith('/listen'))<requests.indexOf(admit));
  assert.ok(requests.indexOf(admit)<requests.findIndex(r=>r.url.endsWith('/external-check')));
  assert.equal(replies,0);assert.ok(!callLogText().includes('123456'));
 }finally{host.panel.children.find(e=>e?.textContent==='通話終了')?.click();globalThis.fetch=original;}
});

test('typing six digits while waiting submits once without a second click',async()=>{
 const original=globalThis.fetch;const requests=[];
 globalThis.fetch=async(url,opt)=>{
  requests.push({url,body:JSON.parse(opt?.body||'{}')});
  if(url.endsWith('/speak'))throw Error('TTS unavailable');
  if(url.endsWith('/listen'))return await new Promise(()=>{});
  if(url.endsWith('/cancel'))return Response.json({});
  if(url.endsWith('/call-admit'))return mockLease();
  if(url.endsWith('/external-check'))return Response.json({configured:true});
  throw Error('Unexpected request');
 };
 const host=new Elem(),controls=mountVoiceCall(host,async()=>{assert.fail('AI before authentication');});
 const input=findCode(host.panel);input.value='';
 try{
  controls.connect(true);
  for(let i=0;i<200&&!input.oninput;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(typeof input.oninput,'function');
  input.value='１２３';input.oninput();assert.equal(requests.filter(r=>r.url.endsWith('/call-admit')).length,0);
  input.value='１２３４５６';input.oninput();
  for(let i=0;i<200&&!requests.some(r=>r.url.endsWith('/external-check'));i++)await new Promise(r=>setTimeout(r,5));
  const admissions=requests.filter(r=>r.url.endsWith('/call-admit'));
  assert.equal(admissions.length,1);assert.equal(admissions[0].body.code,'123456');
  assert.equal(input.value,'');assert.ok(!callLogText().includes('123456'));
 }finally{host.panel.children.find(e=>e?.textContent==='通話終了')?.click();globalThis.fetch=original;}
});
