export type Intent='question'|'request'|'statement'|'conditional';
export type Clause={text:string;intent:Intent;negative:boolean;subject:string|null;object:string|null;predicate:string|null;time:'past'|'present'|'future'|'unknown'};
export function analyzeIntent(input:string):Clause[]{
 const q=input.normalize('NFKC').replace(/@NPC\d{3}/gi,'').trim().slice(0,1000);
 return (q.match(/[^。！？!?\n]+[。！？!?]?/g)??[]).slice(0,12).map(raw=>{
 const text=raw.trim();const t=text.replace(/[。！？!?]+$/,'');
 const conditional=/もし|なら|場合|たら/.test(t);
 const question=/[?？]$/.test(text)||/(?:ですか|ますか|何|なぜ|どうして|でしょうか)$/.test(t);
 const request=/(?:してください|してくれる|してほしい|して|しろ|なさい|やれ)$/.test(t);
 const m=t.match(/^(.{1,40}?)(?:は|が)(.{1,80})$/);
 const tail=m?.[2]??t;const o=tail.match(/^(.{1,40}?)を(.{1,60})$/);
 return {text,intent:conditional?'conditional':question?'question':request?'request':'statement',negative:/ない|ません|ではなく/.test(t),subject:m?.[1]??null,object:o?.[1]??null,predicate:o?.[2]??(m?tail:null),time:/昨日|以前|昨年/.test(t)?'past':/明日|来年|今後/.test(t)?'future':/今日|現在|今/.test(t)?'present':'unknown'};
 });
}
export function intentFallback(input:string):string|null{
 const clauses=analyzeIntent(input);if(!clauses.length)return null;
 if(clauses.length>1)return '複数の内容があるね。一つずつ確認してもいい？';
 const c=clauses[0];if(c.intent==='conditional')return 'その条件で何が起こるか判断するには、もう少し情報が必要だよ。';
 if(c.intent==='question')return 'その質問について、まだ確かな答えを持っていないよ。';
 if(c.intent==='request')return 'その操作はまだ実行できないよ。';
 return null;
}
