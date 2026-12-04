import {test} from 'node:test';import assert from 'node:assert/strict';import {feelings,decideChat,recipients,appendChat,type Actor,type ChatEntry} from './policy.ts';test('256 independent emotions and addressed chat',()=>{const a:Actor[]=Array.from({length:256},()=>({action:'待機',mined:0,auto:true,items:{}}));decideChat(a[4],'ありがとう');assert.equal(feelings(a[4]).joy,60);assert.equal(feelings(a[5]).joy,50);assert.deepEqual(recipients('@NPC005 @NPC256',256,1),[5,256]);});test('bounded history',()=>{const c:ChatEntry[]=[];for(let i=0;i<600;i++)appendChat(c,{tick:i,from:1,text:'x'});assert.equal(c.length,500);});
import {consentFor as actorConsent,type Actor as ConsentActor} from './policy.ts';
import {decideDiagnosticConsent,hasConsent,recordConsent} from './consent-policy.ts';
test('synced consent survives actor save and restore',()=>{
 const a:ConsentActor={action:'idle',mined:0,auto:false,items:{}};
 const c=actorConsent(a),m={suggestionActive:false,fatigue:0,fear:10};
 assert.equal(hasConsent(c,'bodySimulation'),false);
 assert.equal(decideDiagnosticConsent(c,'bodySimulation',m),true);
 assert.equal(decideDiagnosticConsent(c,'sensorySimulation',m),true);
 const restored:ConsentActor=JSON.parse(JSON.stringify(a));
 assert.equal(hasConsent(actorConsent(restored),'sensorySimulation'),true);
 recordConsent(actorConsent(restored),'sensorySimulation','revoked',{source:'player',suggestionActive:true});
 assert.equal(hasConsent(actorConsent(restored),'sensorySimulation'),false);
 assert.equal(hasConsent(c,'sensorySimulation'),true);
 assert.equal(decideDiagnosticConsent(actorConsent(restored),'sensorySimulation',m),false);
 assert.equal(hasConsent(actorConsent(restored),'suggestionSimulation'),false);
});

for(const count of [24,64,128,256])test('consent isolation at '+count+' actors',()=>{
 const start=performance.now();
 const actors:ConsentActor[]=Array.from({length:count},()=>({action:'idle',mined:0,auto:false,items:{}}));
 const mood={suggestionActive:false,fatigue:0,fear:10};
 for(let i=0;i<count;i++){const c=actorConsent(actors[i]);if(i%2===0){assert.equal(decideDiagnosticConsent(c,'bodySimulation',mood),true);assert.equal(decideDiagnosticConsent(c,'sensorySimulation',mood),true);}}
 const json=JSON.stringify(actors),restored:ConsentActor[]=JSON.parse(json);
 assert.equal(restored.length,count);
 for(let i=0;i<count;i++){const c=actorConsent(restored[i]);assert.equal(hasConsent(c,'sensorySimulation'),i%2===0);assert.equal(hasConsent(c,'suggestionSimulation'),false);}
 recordConsent(actorConsent(restored[0]),'sensorySimulation','revoked',{source:'player',suggestionActive:false});
 assert.equal(hasConsent(actorConsent(restored[0]),'sensorySimulation'),false);
 assert.equal(hasConsent(actorConsent(restored[2]),'sensorySimulation'),true);
 assert.equal(hasConsent(actorConsent(actors[0]),'sensorySimulation'),true);
 assert.equal(new Set(restored.map(actorConsent)).size,count);
 console.log(JSON.stringify({actors:count,elapsedMs:performance.now()-start,serializedBytes:Buffer.byteLength(json)}));
});
