export type Turn={from:number;to?:number;text:string};
const normalize=(s:string)=>s.normalize('NFKC').replace(/@NPC\d{3}/gi,'').trim().replace(/[。！!？?]+$/,'');
function preference(q:string){return q.match(/^(?:(?:違う|訂正)[、, ]*)?(?:私は|僕は|俺は)?(.{1,40})(?:が好きです|が好きなんだ|が好きだよ|が好き)$/)?.[1];}
export function everydayReply(input:string,id:number,history:Turn[]):string|null{
 const q=normalize(input);
 if(/^(おはよう(?:ございます)?|こんにちは|こんばんは|やあ|お久しぶり)$/.test(q))return q+'。今日はどんな話をしようか？';
 if(/^(元気|調子はどう|最近どう|元気ですか)$/.test(q))return '会話できる状態だよ。そっちはどう？';
 if(/^(ありがとう(?:ございます)?|助かったよ)$/.test(q))return 'どういたしまして。また話そうね。';
 if(/^(おやすみ|またね|さようなら|バイバイ)$/.test(q))return 'また話そうね。';
 const m=preference(q);
 if(m)return m+'が好きなんだね。どんなところが好きなの？';
 const turns=history.filter(t=>(t.from===0&&t.to===id)||(t.from===id&&t.to===0));
 if(turns.at(-1)?.from===0&&normalize(turns.at(-1)!.text)===q)turns.pop();
 const prior=turns.filter(t=>t.from===0).slice(-12).reverse();
 const lastPreference=prior.map(t=>preference(normalize(t.text))).find(Boolean);
 if(/^(?:私|僕|俺)の好きなもの(?:は何|覚えてる|は)$/.test(q))return lastPreference?lastPreference+'が好きだと話してくれたね。':'まだ好きなものを聞いていないみたい。教えてくれる？';
 const last=turns.at(-1);
 if(last?.from===id&&lastPreference&&last.text===lastPreference+'が好きなんだね。どんなところが好きなの？'){
 const reason=q.match(/^(.{1,100})(?:からです|からだよ|から)$/);
 if(reason)return lastPreference+'の魅力は、'+reason[1]+'ことなんだね。もっと聞かせて。';
 if(/^(それについて|その話を|もっと)(?:話そう|話して|詳しく)$/.test(q))return lastPreference+'について話そう。どんな経験があるの？';
 }
 if(/^(?:話題を変えよう|別の話をしよう|違う話をしよう)$/.test(q))return 'いいよ。趣味や最近の出来事など、何について話そうか？';
 return null;
}
