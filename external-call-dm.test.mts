import test from 'node:test';
import assert from 'node:assert/strict';
import {verificationCode,selectCallDM,waitForCallDM,type CallDM} from './external-call-dm.ts';
const now=Date.now();
const dm=(patch:Partial<CallDM>={}):CallDM=>({id:'1',channel:'x',peerId:'peer',incoming:true,receivedAt:now,text:'認証番号：１２３４５６',...patch});
test('strict six digit parsing',()=>{
 for(const value of ['123456','１２３４５６','認証番号：123456','認証番号は１２３４５６です'])assert.equal(verificationCode(value),'123456');
 for(const value of ['1234567','電話123456','123456 654321',''])assert.equal(verificationCode(value),null);
});
test('reject wrong peer, outgoing, old and other channel',()=>{
 for(const patch of [{peerId:'other'},{incoming:false},{receivedAt:now-10000},{channel:'line' as const}])assert.equal(selectCallDM([dm(patch)],'x','peer',now-1000,now,new Set()),null);
});
test('consume only newest and never replay',()=>{
 const seen=new Set<string>();
 const messages=[dm({id:'old',receivedAt:now-1,text:'654321'}),dm()];
 assert.equal(selectCallDM(messages,'x','peer',now-1000,now,seen),'123456');
 assert.equal(selectCallDM(messages,'x','peer',now-1000,now,seen),null);
});
test('ambiguous timestamps fail closed',()=>assert.equal(selectCallDM([dm(),dm({id:'2'})],'x','peer',now-1000,now,new Set()),null));
test('polling returns verified peer code',async()=>assert.equal(await waitForCallDM(async()=>[dm()],'x','peer',now-1000,new AbortController().signal),'123456'));
test('aborted polling does not read',async()=>{const c=new AbortController();c.abort();await assert.rejects(waitForCallDM(async()=>{throw Error('must not read');},'x','peer',now,c.signal),{name:'AbortError'});});
