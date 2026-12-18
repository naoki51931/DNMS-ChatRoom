import test from 'node:test';
import assert from 'node:assert/strict';
import {runConversationLoop} from './voice-conversation.ts';
async function simulate(frames,{stopOnReply=false,failCapture=false,automatic=true}={}){
 let active=true,text='',captures=0,waits=0;const replies=[];
 await runConversationLoop({active:()=>active,ready:()=>true,automatic:()=>automatic,text:()=>text,capture:async()=>{captures++;if(failCapture)return false;if(!frames.length){active=false;return false;}text=frames.shift();return true;},reply:async()=>{replies.push(text);text='';if(stopOnReply)active=false;},wait:async()=>{waits++;if(!automatic)active=false;}});
 return {replies,captures,waits};
}
test('silence does not reply',async()=>assert.deepEqual((await simulate(['','  '])).replies,[]));
test('short speech replies once',async()=>assert.deepEqual((await simulate(['うん'])).replies,['うん']));
test('twenty successive turns preserve order',async()=>{const frames=Array.from({length:20},(_,i)=>'発話'+i);assert.deepEqual((await simulate([...frames])).replies,frames);});
test('capture failure stops safely',async()=>assert.deepEqual((await simulate(['hello'],{failCapture:true})).replies,[]));
test('ending during reply prevents further capture',async()=>assert.equal((await simulate(['a','b'],{stopOnReply:true})).captures,1));
test('manual mode does not automatically reply',async()=>assert.deepEqual((await simulate(['a'],{automatic:false})).replies,[]));
test('long recognized utterance stays intact',async()=>{const text='長い発話です。'.repeat(100);assert.deepEqual((await simulate([text])).replies,[text]);});
test('same words in separate turns remain valid',async()=>assert.deepEqual((await simulate(['はい','はい'])).replies,['はい','はい']));
