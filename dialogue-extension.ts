import {structuredFacts,type StructuredFact} from './everyday-dialogue.ts';
export function updateFacts(previous:StructuredFact[],id:number,input:string):StructuredFact[]{
 const changes=structuredFacts([{from:0,to:id,text:input}],id);
 let result=(Array.isArray(previous)?previous:[]).filter(f=>f&&f.observer===id&&f.subject===0&&['likes','owns','occupation','residence','hobby'].includes(f.relation)&&typeof f.target==='string'&&f.target.length>0&&f.target.length<=80&&typeof f.positive==='boolean'&&Number.isFinite(f.sequence));
 for(const c of changes){result=result.filter(f=>f.relation!==c.relation||(!['occupation','residence'].includes(c.relation)&&f.target!==c.target));result.push({...c,sequence:Date.now()});}
 return result.slice(-256);
}
export function clarify(input:string):string|null{
 const q=input.normalize('NFKC').replace(/@NPC\d{3}/gi,'').trim().replace(/[。！？!?]+$/,'');
 if(/^(?:命令|指示)(?:だ|です)?$/.test(q))return '具体的に何をしてほしいの？';
 if(/(?:して|しろ|してください|してくれる|やれ|なさい)$/.test(q))return 'その操作はまだできないよ。';
 if(/(?:なぜ|どうして|理由)/.test(q))return '理由を判断するための情報がまだ足りないよ。';
 if(/(?:とは|って何|どういう意味)$/.test(q))return 'その言葉はまだよく知らないよ。意味を教えてくれる？';
 if(/[?？]$/.test(input.trim()))return 'その質問にはまだ答えられないよ。もう少し条件を教えてくれる？';
 return null;
}
