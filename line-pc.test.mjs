import test from 'node:test';import assert from 'node:assert/strict';import {mountLinePC} from './line-pc.ts';
class Elem{children=[];style={};textContent='';hidden=false;checked=false;disabled=false;append(...xs){this.children.push(...xs);}before(x){this.children.push(x);}setAttribute(){}addEventListener(){}get firstElementChild(){return this.children[0];}}
test('LINE panel exposes controls; consent and manual mode require explicit actions',async()=>{
 const calls=[];globalThis.document={createElement:()=>new Elem(),createTextNode:x=>x};globalThis.CustomEvent=class{constructor(type,options){this.type=type;this.detail=options.detail;}};globalThis.window={addEventListener(){},dispatchEvent(){}};
 const host=new Elem();const voice={connect:manual=>{calls.push(['connect',manual]);return 'connect';},check:async()=>{calls.push(['check']);return 'checked';},output:()=> 'output',listen:()=>{calls.push(['listen']);return 'listen';},send:()=>{calls.push(['send']);return 'send';},end:()=>{calls.push(['end']);return 'end';},show:()=> 'show'};
 mountLinePC(host,voice);const panel=host.children[1];const button=label=>panel.children.find(x=>x.textContent===label);
 assert.equal(calls.length,0);globalThis.confirm=()=>false;button('LINE接続済み・奈央の会話開始').onclick();assert.equal(calls.length,0);
 globalThis.confirm=()=>true;const manual=panel.children.find(x=>x.children.some(c=>c?.type==='checkbox'));manual.children[0].checked=true;
 button('LINE接続済み・奈央の会話開始').onclick();button('LINE相手の発話を認識（手動）').onclick();button('LINE発話送信・奈央が返答（手動）').onclick();button('LINE通話終了（奈央）').onclick();
 assert.deepEqual(calls,[['connect',true],['listen'],['send'],['end']]);
});
