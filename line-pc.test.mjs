import test from 'node:test';import assert from 'node:assert/strict';import {mountLinePC} from './line-pc.ts';
class Elem{children=[];style={};textContent='';hidden=false;checked=false;disabled=false;append(...xs){this.children.push(...xs);}before(x){this.children.push(x);}setAttribute(){}addEventListener(){}get firstElementChild(){return this.children[0];}}
test('LINE panel exposes controls; consent and manual mode require explicit actions',async()=>{
 const calls=[];globalThis.document={createElement:()=>new Elem(),createTextNode:x=>x};globalThis.CustomEvent=class{constructor(type,options){this.type=type;this.detail=options.detail;}};globalThis.window={addEventListener(){},dispatchEvent(){}};
 const host=new Elem();const voice={connect:manual=>{calls.push(['connect',manual]);return 'connect';},check:async()=>{calls.push(['check']);return 'checked';},output:async()=> '保存済み：CABLE Input（番号 4）',listen:()=>{calls.push(['listen']);return 'listen';},send:()=>{calls.push(['send']);return 'send';},end:()=>{calls.push(['end']);return 'end';},show:()=> 'show'};
 mountLinePC(host,voice);const panel=host.children[1];const button=label=>panel.children.find(x=>x.textContent===label);
 button('LINE音声出力先設定').onclick();await new Promise(r=>setTimeout(r,0));assert.equal(panel.children.at(-1).textContent,'保存済み：CABLE Input（番号 4）');
 assert.equal(calls.length,0);globalThis.confirm=()=>false;button('LINE接続済み・本人確認開始').onclick();assert.equal(calls.length,0);
 globalThis.confirm=()=>true;const manual=panel.children.find(x=>x.children.some(c=>c?.type==='checkbox'));manual.children[0].checked=true;
 button('LINE接続済み・本人確認開始').onclick();button('LINE相手の発話を認識（手動）').onclick();button('LINE発話送信・奈央が返答（手動）').onclick();button('LINE通話終了（奈央）').onclick();
 assert.deepEqual(calls,[['connect',true],['listen'],['send'],['end']]);
});

import {registrationUrl,registrationInvitation,lineRegistrationShareUrl} from './line-share.ts';
test('LINE mobile share carries the invitation and desktop web share carries the URL',()=>{
 const mobile=new URL(lineRegistrationShareUrl(true));
 assert.equal(mobile.origin,'https://line.me');
 assert.equal(mobile.searchParams.get('text'),registrationInvitation);
 assert.ok(registrationInvitation.includes('\n'+registrationUrl));
 const web=new URL(lineRegistrationShareUrl(false));
 assert.equal(web.origin,'https://social-plugins.line.me');
 assert.equal(web.searchParams.get('url'),registrationUrl);
});
test('PC sharing copies the invitation and requests LINE launch without sending',async()=>{
 const savedFetch=globalThis.fetch;const savedNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 globalThis.document={createElement:()=>new Elem(),createTextNode:x=>x};
 globalThis.window={addEventListener(){},dispatchEvent(){}};
 globalThis.CustomEvent=class{};
 const calls=[];
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async text=>calls.push(['copy',text])}}});
 globalThis.fetch=async(url,opt)=>{calls.push(['fetch',url,opt.method]);return new Response('{}');};
 try{
  const host=new Elem();mountLinePC(host,{});
  const panel=host.children[1];
  const share=panel.children.find(x=>x.textContent==='LINEでDNMS奈央の登録リンクを共有');
  share.onclick();await new Promise(r=>setTimeout(r,0));
  assert.deepEqual(calls,[['copy',registrationInvitation],['fetch','/__dnms/line/pc/open','POST']]);
  assert.match(panel.children.at(-1).textContent,/貼り付け/);
 }finally{globalThis.fetch=savedFetch;if(savedNavigator)Object.defineProperty(globalThis,'navigator',savedNavigator);else delete globalThis.navigator;}
});
