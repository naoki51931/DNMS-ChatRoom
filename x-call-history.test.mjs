import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeXContact,mergeXContact,readXCallHistory,rememberXCall,forgetXCall,filterXContacts} from './x-call-history.ts';
const at=Date.now()-1000;
const contact={target:'https://x.com/messages/123-456',name:'Alice',handle:'@alice',avatar:'https://pbs.twimg.com/profile_images/1/a.jpg',at};
test('history keeps canonical DM URL, latest time and available metadata',()=>{
 let h=mergeXContact([],contact);
 h=mergeXContact(h,{target:contact.target+'/?foo=1',at:at+1});
 assert.equal(h.length,1);assert.deepEqual(h[0],{...contact,at:at+1});
 assert.equal(filterXContacts(h,'ALICE').length,1);
 assert.equal(filterXContacts(h,'missing').length,0);
});
test('invalid recipients and non-X avatar sources cannot enter history',()=>{
 assert.equal(normalizeXContact({...contact,target:'https://evil.test/messages/123'}),null);
 assert.equal(normalizeXContact({...contact,avatar:'https://pbs.twimg.com.evil.test/profile_images/a'}).avatar,'');
 assert.equal(normalizeXContact({...contact,avatar:'data:image/svg+xml,abc'}).avatar,'');
 assert.equal(normalizeXContact({...contact,target:'@alice'}).target,'@alice');
 assert.equal(normalizeXContact({...contact,at:NaN}),null);
});
test('history persists, can delete a recipient, and is limited to 100',()=>{
 const local=new Map();globalThis.localStorage={getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v)};
 assert.equal(rememberXCall(contact),true);assert.equal(readXCallHistory()[0].name,'Alice');
 for(let i=1;i<=101;i++)assert.equal(rememberXCall({target:'https://x.com/messages/'+i,at:at+i}),true);
 assert.equal(readXCallHistory().length,100);
 assert.equal(readXCallHistory()[0].target,'https://x.com/messages/101');
 assert.equal(forgetXCall('https://x.com/messages/101'),true);assert.equal(readXCallHistory().length,99);
 local.set('dnms.x-call.history.v1','invalid');assert.deepEqual(readXCallHistory(),[]);
});

test('focusing the DM field shows image and selection fills URL without placing a call',async()=>{
 const local=new Map();globalThis.localStorage={getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v)};
 rememberXCall(contact);
 class Element{
  constructor(tag){this.tag=tag;}
  children=[];style={};attrs={};value='';textContent='';hidden=false;
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(){this.children=[];}
  setAttribute(k,v){this.attrs[k]=v;}
  addEventListener(){}
  focus(){this.onfocus?.();}
 }
 let dialed=0;
 globalThis.document={createElement:tag=>new Element(tag),addEventListener(){}};
 globalThis.window={addEventListener(){},chrome:{runtime:{sendMessage(){dialed++;}}}};
 const {mountXOutgoing}=await import('./x-call-outgoing.ts');
 const panel=new Element('details');
 mountXOutgoing(panel,new Element('form'),new Element('input'),new Element('div'),()=>{});
 const [field,menu]=panel.children[0].children;
 field.focus();assert.equal(menu.hidden,false);
 const choose=menu.children[0].children[0];
 assert.equal(choose.children[0].children[0].src,contact.avatar);
 assert.equal(choose.children[1].children[0].textContent,'Alice');
 choose.onclick();assert.equal(field.value,contact.target);assert.equal(menu.hidden,true);assert.equal(dialed,0);
});
