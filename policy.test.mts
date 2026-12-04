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

 test('256 actors across 24 simulated hours with periodic persistence',()=>{
 const start=performance.now();const count=256;
 let actors:ConsentActor[]=Array.from({length:count},()=>({action:'idle',mined:0,auto:false,items:{}}));
 const mood={suggestionActive:false,fatigue:0,fear:10};
 for(const a of actors){assert.equal(decideDiagnosticConsent(actorConsent(a),'bodySimulation',mood),true);assert.equal(decideDiagnosticConsent(actorConsent(a),'sensorySimulation',mood),true);}
 for(let minute=0;minute<1440;minute++){
 if(minute===720)for(let i=0;i<count;i+=2)recordConsent(actorConsent(actors[i]),'sensorySimulation','revoked',{source:'player',suggestionActive:false});
 for(let i=0;i<count;i++){const c=actorConsent(actors[i]);assert.equal(hasConsent(c,'sensorySimulation'),minute<720||i%2===1);assert.equal(hasConsent(c,'suggestionSimulation'),false);}
 if(minute%60===59)actors=JSON.parse(JSON.stringify(actors));
 }
 assert.equal(new Set(actors.map(actorConsent)).size,count);
 console.log(JSON.stringify({simulatedHours:24,actors:count,actorChecks:count*1440,restoreCycles:24,elapsedMs:performance.now()-start,serializedBytes:Buffer.byteLength(JSON.stringify(actors))}));
 });

import {restoreActorConsent} from './restore-consent.ts';
test('legacy and malformed consent fail closed',()=>{
 for(const consent of [undefined,null,{decisions:{bodySimulation:'invalid'},history:[]},{decisions:{bodySimulation:'granted'},history:null}]){
 const a=JSON.parse(JSON.stringify({action:'idle',mined:0,auto:false,items:{},consent,suggestionActive:true,body:{enabled:true,signals:{leftHand:{touch:50}},sensitivity:5,memory:[]}}));
 restoreActorConsent(a);assert.equal(hasConsent(actorConsent(a),'bodySimulation'),false);assert.equal(a.body.enabled,false);assert.deepEqual(a.body.signals,{});assert.equal(a.suggestionActive,false);assert.equal(a.body.sensitivity,1);
 }
});
test('valid diagnostic consent survives recovery',()=>{const a:ConsentActor={action:'idle',mined:0,auto:false,items:{}};decideDiagnosticConsent(actorConsent(a),'bodySimulation',{suggestionActive:false,fatigue:0,fear:10});restoreActorConsent(a);assert.equal(hasConsent(actorConsent(a),'bodySimulation'),true);});

import {SAVE_KEY,BACKUP_KEY,loadSave,writeSave,resetSave,parseSave} from './save-recovery.ts';
function testStore(){const m=new Map<string,string>();return {getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);},removeItem:(k:string)=>{m.delete(k);}};}
test('backup recovery never restores old grants',()=>{const s=testStore();const a:ConsentActor={action:'idle',mined:0,auto:false,items:{}};decideDiagnosticConsent(actorConsent(a),'bodySimulation',{suggestionActive:false,fatigue:0,fear:10});writeSave(s,{actors:[a]});writeSave(s,{actors:[{...a,action:'next'}]});assert.equal(loadSave(s).state.actors[0].action,'next');s.setItem(SAVE_KEY,'{');const recovered=loadSave(s);assert.equal(recovered.recovered,true);assert.equal(recovered.state.actors[0].action,'idle');assert.equal(hasConsent(actorConsent(recovered.state.actors[0]),'bodySimulation'),false);resetSave(s,{actors:[{action:'fresh',items:{}}]});assert.equal(s.getItem(BACKUP_KEY),null);s.setItem(SAVE_KEY,'{');assert.equal(loadSave(s).state,null);});
test('backup quota failure does not block primary write',()=>{const s=testStore();writeSave(s,{actors:[{action:'old',items:{}}]});const put=s.setItem;s.setItem=(k,v)=>{if(k===BACKUP_KEY)throw Error('quota');put(k,v);};writeSave(s,{actors:[{action:'new',items:{}}]});assert.equal(loadSave(s).state.actors[0].action,'new');});
test('invalid save structure rejected',()=>{for(const raw of ['{','null','{"actors":[]}','{"actors":[{"action":"idle","items":[]}]}'])assert.equal(parseSave(raw),null);});

test('legacy saves migrate on write',()=>{for(const version of [undefined,1]){const s=testStore();s.setItem(SAVE_KEY,JSON.stringify({schemaVersion:version,actors:[{action:'legacy',items:{}}]}));const loaded=loadSave(s);assert.equal(loaded.state.actors[0].action,'legacy');writeSave(s,loaded.state);assert.equal(JSON.parse(s.getItem(SAVE_KEY)!).schemaVersion,2);}});
test('unsupported save version is not overwritten automatically',()=>{const s=testStore();const raw=JSON.stringify({schemaVersion:99,actors:[{action:'future',items:{}}]});s.setItem(SAVE_KEY,raw);assert.throws(()=>loadSave(s),RangeError);assert.throws(()=>writeSave(s,{actors:[{action:'new',items:{}}]}),RangeError);assert.equal(s.getItem(SAVE_KEY),raw);assert.equal(s.getItem(BACKUP_KEY),null);});

import {newBody,stimulate,decayBody,type Body} from './body.ts';
import {newMotivation,embodiedGoal,interact,type Motivation} from './motivation.ts';
import {newMemory,remember,integrate} from './memory.ts';
test('integrated 256 actors across 1440 simulated minutes',()=>{
 const start=performance.now(),cpu=process.cpuUsage(),samples:number[]=[];const store=testStore(),count=256,base=Date.now();
 let actors:(Actor&{body:Body;motivation:Motivation})[]=Array.from({length:count},()=>({action:'idle',mined:0,auto:true,items:{},body:newBody(),motivation:newMotivation()}));
 let memory=newMemory(),chat:ChatEntry[]=[];
 for(const a of actors){const c=actorConsent(a),m={suggestionActive:false,fatigue:0,fear:10};decideDiagnosticConsent(c,'bodySimulation',m);decideDiagnosticConsent(c,'sensorySimulation',m);a.body.enabled=true;}
 for(let minute=0;minute<1440;minute++){
 const t=performance.now(),at=base+minute*60000;
 for(let i=0;i<count;i++){const a=actors[i],c=actorConsent(a);
 if(minute===720&&i%2===0){recordConsent(c,'sensorySimulation','revoked',{source:'player',suggestionActive:false});restoreActorConsent(a);}
 if(hasConsent(c,'sensorySimulation')&&minute%60===0)stimulate(a.body,'leftHand','touch',50,1000,at);
 decayBody(a.body,60000);const mood=feelings(a);a.motivation.goal=embodiedGoal(mood,a.motivation.goal,a.body);
 assert.equal(hasConsent(c,'sensorySimulation'),minute<720||i%2===1);assert.ok(a.motivation.goal);
 if(minute%60===0){const other=(i+1)%count+1;interact(a.motivation,other,'neutral',at);decideChat(a,'ありがとう');appendChat(chat,{tick:minute,from:i+1,to:other,text:'ありがとう'});remember(memory,i+1,other,'ありがとう',at);}
 }
 if(minute%60===59){writeSave(store,{actors,memory,chat});const restored=loadSave(store);assert.equal(restored.recovered,false);({actors,memory,chat}=restored.state);assert.equal(actors.length,count);assert.equal(new Set(actors.map(a=>a.body)).size,count);assert.ok(chat.length<=500);}
 samples.push(performance.now()-t);
 }
 assert.equal(memory.episodes.length,6144);assert.equal(integrate(memory,'simulated-day',base+86400000),6144);assert.equal(integrate(memory,'simulated-day',base+86400000),0);assert.equal(new Set(memory.shared.map(r=>r.id)).size,6144);
 const used=process.cpuUsage(cpu);samples.sort((a,b)=>a-b);console.log(JSON.stringify({integrated:true,actors:count,simulatedMinutes:1440,actorCycles:count*1440,restoreCycles:24,episodes:memory.episodes.length,elapsedMs:performance.now()-start,p95MinuteMs:samples[Math.ceil(samples.length*.95)-1],cpuMs:(used.user+used.system)/1000,heapBytes:process.memoryUsage().heapUsed,serializedBytes:Buffer.byteLength(JSON.stringify({actors,memory,chat}))}));
});

import {everydayReply} from './everyday-dialogue.ts';
test('everyday dialogue and private context',()=>{for(const q of ['こんにちは','おはようございます','元気？','ありがとう','またね','話題を変えよう','私は将棋が好きです'])assert.ok(everydayReply(q,1,[]));const h=[{from:0,to:1,text:'私は将棋が好きです'},{from:0,to:2,text:'私は音楽が好きです'}];assert.match(everydayReply('私の好きなものは何？',1,h)!,/将棋/);assert.match(everydayReply('私の好きなものは何？',2,h)!,/音楽/);assert.match(everydayReply('私の好きなものは何？',3,h)!,/聞いていない/);assert.equal(everydayReply('量子力学を説明して',1,h),null);});

test('multi-turn dialogue follows local context and corrections',()=>{const h=[{from:0,to:1,text:'私は将棋が好きです'},{from:1,to:0,text:'将棋が好きなんだね。どんなところが好きなの？'},{from:0,to:1,text:'考えるのが楽しいから'}];assert.match(everydayReply('考えるのが楽しいから',1,h)!,/将棋.*考えるのが楽しい/);assert.equal(everydayReply('考えるのが楽しいから',2,h),null);h.push({from:0,to:1,text:'訂正、将棋ではなく囲碁が好きです'});assert.match(everydayReply('私の好きなものは何？',1,h)!,/囲碁/);});

import {preferences} from './everyday-dialogue.ts';
test('multiple preferences, targeted correction and denial',()=>{const h=[{from:0,to:1,text:'将棋が好き'},{from:0,to:1,text:'囲碁も好き'},{from:0,to:1,text:'チェスも好き'},{from:0,to:2,text:'音楽が好き'}];assert.deepEqual(preferences(h,1),['将棋','囲碁','チェス']);h.push({from:0,to:1,text:'囲碁は好きじゃなくなった'},{from:0,to:1,text:'訂正、将棋ではなく麻雀が好き'});assert.deepEqual(preferences(h,1),['チェス','麻雀']);assert.deepEqual(preferences(h,2),['音楽']);assert.match(everydayReply('私の好きなものは何？',1,h)!,/チェスと麻雀/);});

import {structuredFacts} from './everyday-dialogue.ts';
test('structured relation prototype',()=>{const h=[{from:0,to:1,text:'私は本を持っています'},{from:0,to:1,text:'私の職業はSEです'},{from:0,to:1,text:'私は本を持っていない'},{from:0,to:1,text:'私の職業は教師です'}];assert.equal(structuredFacts(h,1).find(f=>f.relation==='owns')?.positive,false);assert.match(everydayReply('私の職業は何？',1,h)!,/教師/);assert.equal(structuredFacts(h,2).length,0);});

import {updateFacts,clarify} from './dialogue-extension.ts';
test('persistent facts survive history eviction and serialization',()=>{let facts=updateFacts([],1,'将棋が好き');facts=updateFacts(facts,1,'囲碁も好き');facts=JSON.parse(JSON.stringify(facts));assert.match(everydayReply('私の好きなものは何？',1,[],facts)!,/将棋と囲碁/);assert.equal(updateFacts(facts,2,'音楽が好き').length,1);assert.match(clarify('掃除しろ')!,/できない/);});

import {interpretTouch,sensorCommand,parts} from './body.ts';
test('independent ordinary finger sensors',()=>{const a=newBody(),b=newBody();a.enabled=true;b.enabled=true;assert.equal(parts.length,16);assert.ok(sensorCommand(a,'左人差し指の触覚テスト'));assert.ok((a.signals.leftIndex?.touch??0)>0);assert.equal(a.signals.rightIndex,undefined);assert.equal(b.signals.leftIndex,undefined);const before=JSON.stringify(a);assert.equal(interpretTouch(a,'右親指に触れたらどう感じる？')?.prediction,true);assert.equal(JSON.stringify(a),before);decayBody(a,60000);assert.ok((a.signals.leftIndex?.touch??1)<0.1);});

import {analyzeIntent,intentFallback} from './intent-engine.ts';
test('intent structure and conservative fallback',()=>{assert.equal(analyzeIntent('私は本を読む。')[0].object,'本');assert.equal(analyzeIntent('昨日は行かなかった。')[0].time,'past');assert.equal(analyzeIntent('もし雨なら？')[0].intent,'conditional');assert.equal(analyzeIntent('掃除してください')[0].intent,'request');assert.match(intentFallback('掃除してください')!,/実行できない/);assert.equal(analyzeIntent('こんにちは。元気ですか？').length,2);});
test('10000 synthetic intent classifications',()=>{for(let i=0;i<2500;i++){assert.equal(analyzeIntent('資料'+i+'を説明してください')[0].intent,'request');assert.equal(analyzeIntent('資料'+i+'は何？')[0].intent,'question');assert.equal(analyzeIntent('もし資料'+i+'があるなら')[0].intent,'conditional');assert.equal(analyzeIntent('私は資料'+i+'を読む')[0].intent,'statement');}});

test('private residence and hobby facts',()=>{let f=updateFacts([],1,'私は京都に住んでいます');f=updateFacts(f,1,'私は大阪に住んでいます');f=updateFacts(f,1,'私の趣味は将棋です');assert.match(everydayReply('私の住んでいる場所はどこ？',1,[],f)!,/大阪/);assert.equal(f.filter(x=>x.relation==='residence').length,1);assert.match(everydayReply('私の趣味は何？',1,[],f)!,/将棋/);});

import {observeContext,contextReply} from './context-reasoning.ts';
test('private causal context survives serialization',()=>{let s=observeContext(undefined,'将棋について話そう');s=observeContext(s,'原因：雨、結果：地面が濡れる');s=JSON.parse(JSON.stringify(s));assert.match(contextReply('それについて話して',s)!,/将棋/);assert.match(contextReply('地面が濡れるの原因は何？',s)!,/雨/);assert.match(contextReply('もし雨ならどうなる？',s)!,/地面が濡れる/);assert.match(contextReply('地面が濡れるの原因は何？',observeContext(undefined,''))!,/教わっていない/);});

import {ordinaryReaction} from './ordinary-reaction.ts';
test('ordinary touch intensity feedback',()=>{assert.equal(ordinaryReaction('touch',5),null);assert.match(ordinaryReaction('touch',15)!.text,/くすぐったい/);assert.match(ordinaryReaction('touch',25)!.text,/こそばゆい/);assert.equal(ordinaryReaction('touch',70)!.emotion,'fear');});

import {recall as mipRecall} from './memory.ts';
for(const count of [24,64,128,256])test('MIP conversation recall across '+count+' NPCs',()=>{
 const m=newMemory();const text='明日の集合場所は青い時計台、合言葉は銀色のリンゴ';const id=remember(m,0,1,text);remember(m,1,0,'青い時計台で会おうね');
 for(let n=1;n<=count;n++)assert.equal(mipRecall(m,n,'合言葉を覚えてる？'.replace('を','')).some(e=>e.id===id),n===1);
 assert.equal(integrate(m,'test-day'),2);assert.equal(integrate(m,'test-day'),0);
 const restored=JSON.parse(JSON.stringify(m));let passed=0;for(let n=1;n<=count;n++){const found=mipRecall(restored,n,'合言葉覚えてる？');assert.ok(found.some(e=>e.id===id&&e.text===text),'NPC '+n);passed++;}assert.equal(restored.episodes.filter((e:any)=>e.id===id).length,1);console.log('MIP recall '+passed+'/'+count);
});
