import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseVoiceOutput,savedVoiceOutput,hasVoiceOutput} from './voice-client.ts';
const devices=[1,2,3,4].map(n=>({kind:'audiooutput',deviceId:'id'+n,label:'Device '+n}));
devices[3].label='CABLE Input';
const map=new Map();let choice='4',initial,fail=false,ignoreWrite=false;
globalThis.localStorage={getItem:k=>map.get(k)??null,setItem:(k,v)=>{if(!ignoreWrite)map.set(k,v);}};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{enumerateDevices:async()=>devices}}});
globalThis.prompt=(text,value)=>{initial=value;return choice;};
globalThis.Audio=class{async setSinkId(){if(fail)throw new DOMException('denied','NotAllowedError');}};
test('selection 4 saves and reopens with saved number, even after listing order changes',async()=>{
 assert.match(await chooseVoiceOutput(),/保存済み：CABLE Input（番号 4）/);
 assert.equal(map.get('dnms.voice.output'),'id4');
 choice=null;assert.match(await chooseVoiceOutput(),/変更なし/);assert.equal(initial,'4');
 devices.reverse();assert.match(await savedVoiceOutput(),/番号 1/);assert.equal(await hasVoiceOutput(),true);await chooseVoiceOutput();assert.equal(initial,'1');devices.reverse();
});
test('cancel, empty choice, permission denied and failed write do not silently replace previous output',async()=>{
 choice='';await assert.rejects(chooseVoiceOutput(),/番号を入力/);
 choice='2';fail=true;await assert.rejects(chooseVoiceOutput(),/許可されていません/);fail=false;
 ignoreWrite=true;await assert.rejects(chooseVoiceOutput(),/保存に失敗/);ignoreWrite=false;
 assert.equal(map.get('dnms.voice.output'),'id4');
});
test('explicit default is saved and is not treated as external output',async()=>{
 choice='0';assert.match(await chooseVoiceOutput(),/既定/);assert.equal(map.get('dnms.voice.output'),'');assert.equal(await hasVoiceOutput(),false);
});
