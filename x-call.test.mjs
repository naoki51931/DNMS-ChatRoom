import test from 'node:test';import assert from 'node:assert/strict';import {xCallTarget,parseXCallCommand} from './x-call-extension/target.js';
test('X voice call command is separated from posting and DM commands',()=>{
 assert.deepEqual(parseXCallCommand('Xで https://x.com/messages/123-456 に電話して'),{target:'https://x.com/messages/123-456'});
 assert.deepEqual(parseXCallCommand('X（PC）で @alice に音声通話して'),{target:'@alice'});
 assert.deepEqual(parseXCallCommand('Xで電話して'),{target:''});
 for(const t of ['Xで電話しないで','Xで電話についてポストして','LINEで電話して','XでDMして'])assert.equal(parseXCallCommand(t),null);
});
test('only exact X DM links can dial; usernames are manual navigation only',()=>{
 assert.deepEqual(xCallTarget('https://x.com/messages/123-456/?q=test'),{kind:'dm',url:'https://x.com/messages/123-456',label:'/messages/123-456/'});
 assert.equal(xCallTarget('https://x.com/i/chat/123-456').kind,'dm');assert.equal(xCallTarget('@alice').kind,'profile');
 for(const t of ['https://evil.test/messages/123','https://x.com.evil.test/messages/123','https://x.com/messages','https://x.com/messages/compose','https://x.com/user/status/123','https://x.com:444/messages/123','https://bad@x.com/messages/123'])assert.equal(xCallTarget(t),null);
});

test('extension accepts only local origin and never repeats or clicks ambiguous controls',async()=>{
 let listener,created=0,clicked=0,confirmed=0,mode='single',tabUrl='',menuOpened=false;
 globalThis.HTMLElement=class{
  getClientRects(){return [1];}closest(){return null;}matches(){return false;}
  getAttribute(key){return key==='aria-label'?'Audio call':null;}click(){clicked++;}
 };
 const button=new HTMLElement(),second=new HTMLElement(),menu=new HTMLElement();menu.getAttribute=k=>k==='aria-label'?'Call':k==='aria-haspopup'?'menu':null;menu.click=()=>{menuOpened=true;};
 globalThis.getComputedStyle=()=>({visibility:'visible',display:'block',pointerEvents:'auto'});
 const avatar={src:'https://pbs.twimg.com/profile_images/123/avatar.jpg',getClientRects:()=>[1]};
 const link={href:'https://x.com/alice',innerText:'Alice'};
 const header=new HTMLElement();header.contains=()=>true;header.querySelectorAll=q=>q==='a[href]'?[link]:q==='img'?[avatar]:[];header.querySelector=()=>({innerText:'Alice'});
 globalThis.document={querySelectorAll:q=>q.startsWith('[data-testid=')?[header]:q==='a[href]'?[]:mode==='ambiguous'?[button,second]:mode==='menu'&&!menuOpened?[menu]:[button]};
 globalThis.window={confirm(){confirmed++;return mode!=='cancel';}};
 globalThis.location={origin:'https://x.com',pathname:'/messages/123-456',href:'https://x.com/messages/123-456'};
 globalThis.chrome={runtime:{getManifest:()=>({version:'0.1.3'}),onMessageExternal:{addListener(fn){listener=fn;}}},
  tabs:{async query(){return mode==='multiple'?[{id:1,url:'https://x.com/i/chat'},{id:2,url:'https://x.com/i/chat'}]:mode==='empty'?[]:[{id:1,url:tabUrl}];},async update(){},async create({url}){created++;tabUrl=url;return {id:1};},async get(){return {status:'complete',url:mode==='redirect'?'https://x.com/messages/999':tabUrl};}},
  scripting:{async executeScript({func,args}){return [{result:await func(...args)}];}}
 };
 await import('./x-call-extension/background.js');
 const msg={action:'dnms-x-audio-call',url:'https://x.com/messages/123-456'};
 assert.equal(listener(msg,{url:'https://evil.test/'},()=>assert.fail()),false);
 assert.equal(created,0);
 let ping;assert.equal(listener({action:'dnms-x-call-ping'},{url:'http://127.0.0.1:5173/'},result=>{ping=result;}),false);assert.deepEqual(ping,{status:'ready',version:'0.1.3'});assert.equal(created,0);
 const contact={target:'https://x.com/messages/123-456',name:'Alice',handle:'@alice',avatar:avatar.src};
 const send=(message=msg)=>new Promise(resolve=>listener(message,{url:'http://127.0.0.1:5173/'},result=>setTimeout(()=>resolve(result),0)));
 assert.deepEqual(await send(),{status:'clicked',contact});assert.equal(clicked,1);assert.equal(confirmed,1);
 mode='ambiguous';assert.deepEqual(await send(),{status:'manual'});assert.equal(clicked,1);
 mode='cancel';assert.deepEqual(await send(),{status:'cancelled'});assert.equal(clicked,1);
 mode='redirect';assert.deepEqual(await send(),{status:'manual',reason:'changed-page'});assert.equal(clicked,1);
 mode='menu';assert.deepEqual(await send(),{status:'clicked',contact});assert.equal(menuOpened,true);assert.equal(clicked,2);
 mode='single';const old=created;assert.deepEqual(await send({action:'dnms-x-audio-call',current:true}),{status:'clicked',contact});assert.equal(clicked,3);assert.equal(created,old);
 mode='multiple';assert.deepEqual(await send({action:'dnms-x-audio-call',current:true}),{status:'multiple-tabs'});assert.equal(clicked,3);
 mode='empty';assert.deepEqual(await send({action:'dnms-x-audio-call',current:true}),{status:'no-chat-tab'});assert.equal(clicked,3);
});
