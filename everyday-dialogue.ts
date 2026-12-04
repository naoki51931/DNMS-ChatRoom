export type Turn={from:number;to?:number;text:string};
const normalize=(s:string)=>s.normalize('NFKC').replace(/@NPC\d{3}/gi,'').trim().replace(/[。！!？?]+$/,'');
type PreferenceChange={target:string;positive:boolean};
export function preferenceChanges(q:string):PreferenceChange[]{
 const text=normalize(q).replace(/^(?:違う|訂正)[、, ]*/,'').replace(/^(?:私は|僕は|俺は)/,'');
 const correction=text.match(/^(.{1,40})ではなく[、, ]*(.{1,40})(?:が|も)好き(?:です|なんだ|だよ)?$/);
 if(correction)return [{target:correction[1],positive:false},{target:correction[2],positive:true}];
 const negative=text.match(/^(.{1,40})(?:は|が)(?:好きではない|好きじゃない|好きじゃなくなった|好きではなくなった)(?:です)?$/);
 if(negative)return [{target:negative[1],positive:false}];
 const positive=text.match(/^(.{1,80})(?:が|も)好き(?:です|なんだ|だよ)?$/);
 if(!positive)return [];
 return positive[1].split(/も|と|、/).map(target=>target.trim()).filter(Boolean).map(target=>({target,positive:true}));
}
export function preferences(history:Turn[],id:number):string[]{
 const values=new Set<string>();
 for(const t of history)if(t.from===0&&t.to===id)for(const change of preferenceChanges(t.text)){if(change.positive)values.add(change.target);else values.delete(change.target);}
 return [...values];
}
// Prototype: derive private structured facts from retained conversation.
export type Relation='likes'|'owns'|'occupation'|'residence'|'hobby';
export type StructuredFact={subject:0;observer:number;relation:Relation;target:string;positive:boolean;sequence:number};
export function structuredFacts(history:Turn[],id:number):StructuredFact[]{
 const facts=new Map<string,StructuredFact>();
 history.forEach((t,sequence)=>{
 if(t.from!==0||t.to!==id)return;
 const q=normalize(t.text);
 const changes:{relation:Relation;target:string;positive:boolean}[]=preferenceChanges(q).map(c=>({...c,relation:'likes'}));
 const own=q.match(/^(?:私は|僕は|俺は)?(.{1,60})を(持っています|持っている|持っていない|持っていません)$/);
 if(own)changes.push({relation:'owns',target:own[1],positive:! /いない|いません/.test(own[2])});
 const job=q.match(/^(?:私|僕|俺)の職業は(.{1,40})です$/);
 const residence=q.match(/^(?:私は|僕は|俺は)(.{1,40})に住んでいます$/);if(residence){for(const [k,v] of facts)if(v.relation==='residence')facts.delete(k);changes.push({relation:'residence',target:residence[1],positive:true});}
 const hobby=q.match(/^(?:私|僕|俺)の趣味は(.{1,40})です$/);if(hobby)changes.push({relation:'hobby',target:hobby[1],positive:true});
 if(job){for(const [k,v] of facts)if(v.relation==='occupation')facts.delete(k);changes.push({relation:'occupation',target:job[1],positive:true});}
 for(const c of changes)facts.set(c.relation+'|'+c.target,{subject:0,observer:id,...c,sequence});
 });
 return [...facts.values()];
}
export function everydayReply(input:string,id:number,history:Turn[],stored?:StructuredFact[]):string|null{
 const q=normalize(input);
 if(/^(命令|命令だ|命令です)$/.test(q))return '命令って言われても、何をするかによるよ。';
 if(/^(おはよう(?:ございます)?|こんにちは|こんばんは|やあ|お久しぶり)$/.test(q))return q+'。今日はどんな話をしようか？';
 if(/^(元気|調子はどう|最近どう|元気ですか)$/.test(q))return '会話できる状態だよ。そっちはどう？';
 if(/^(ありがとう(?:ございます)?|助かったよ)$/.test(q))return 'どういたしまして。また話そうね。';
 if(/^(おやすみ|またね|さようなら|バイバイ)$/.test(q))return 'また話そうね。';
 if(/(?:して|やって|触って|いじって|見せて|聞いて|手伝って)(?:ください|くれる|ほしい)?$/.test(q)&&!/教えて|説明して|話して|移動して|採掘して/.test(q))return 'なんで？';
 const changes=preferenceChanges(q);
 const added=changes.filter(c=>c.positive).map(c=>c.target);
 if(added.length)return added.join('と')+'が好きなんだね。どんなところが好きなの？';
 if(changes.length)return changes.map(c=>c.target).join('と')+'は好きではないんだね。覚えておくよ。';
 const turns=history.filter(t=>(t.from===0&&t.to===id)||(t.from===id&&t.to===0));
 if(turns.at(-1)?.from===0&&normalize(turns.at(-1)!.text)===q)turns.pop();
 const prior=turns.filter(t=>t.from===0).slice(-12).reverse();
 const lastPreference=prior.map(t=>preferenceChanges(t.text).filter(c=>c.positive).map(c=>c.target).join('と')).find(Boolean);
 const facts=stored??structuredFacts(turns,id);
 const likes=facts.filter(f=>f.relation==='likes'&&f.positive).map(f=>f.target);
 const relation:Relation|null=/^(?:私|僕|俺)の職業は(?:何)?$/.test(q)?'occupation':/^(?:私|僕|俺)の(?:住んでいる場所|住所)は(?:何|どこ)?$/.test(q)?'residence':/^(?:私|僕|俺)の趣味は(?:何)?$/.test(q)?'hobby':/^(?:私|僕|俺)が持っているものは(?:何)?$/.test(q)?'owns':null;
 if(relation){const values=facts.filter(f=>f.relation===relation&&f.positive).map(f=>f.target);return values.length?(relation==='occupation'?'職業は':relation==='residence'?'住んでいる場所は':relation==='hobby'?'趣味は':'持っているものは')+values.join('と')+'だと聞いたよ。':'まだその情報は聞いていないよ。';}
 if(/^(?:私|僕|俺)の好きなもの(?:は何|覚えてる|は)$/.test(q))return likes.length?likes.join('と')+'が好きだと話してくれたね。':'まだ好きなものを聞いていないみたい。教えてくれる？';
 const last=turns.at(-1);
 if(last?.from===id&&lastPreference&&last.text===lastPreference+'が好きなんだね。どんなところが好きなの？'){
 const reason=q.match(/^(.{1,100})(?:からです|からだよ|から)$/);
 if(reason)return lastPreference+'の魅力は、'+reason[1]+'ことなんだね。もっと聞かせて。';
 if(/^(それについて|その話を|もっと)(?:話そう|話して|詳しく)$/.test(q))return lastPreference+'について話そう。どんな経験があるの？';
 }
 if(/^(?:話題を変えよう|別の話をしよう|違う話をしよう)$/.test(q))return 'いいよ。趣味や最近の出来事など、何について話そうか？';
 return null;
}
