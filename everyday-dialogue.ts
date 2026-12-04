export type Turn={from:number;to?:number;text:string};
export function everydayReply(input:string,id:number,history:Turn[]):string|null{
 const q=input.normalize('NFKC').replace(/@NPC\d{3}/gi,'').trim().replace(/[。！!？?]+$/,'');
 if(/^(おはよう(?:ございます)?|こんにちは|こんばんは|やあ|お久しぶり)$/.test(q))return q+'。今日はどんな話をしようか？';
 if(/^(元気|調子はどう|最近どう|元気ですか)$/.test(q))return '会話できる状態だよ。そっちはどう？';
 if(/^(ありがとう(?:ございます)?|助かったよ)$/.test(q))return 'どういたしまして。また話そうね。';
 if(/^(おやすみ|またね|さようなら|バイバイ)$/.test(q))return 'また話そうね。';
 const m=q.match(/^(?:私は|僕は|俺は)?(.{1,40})(?:が好きです|が好きなんだ|が好きだよ|が好き)$/);
 if(m)return m[1]+'が好きなんだね。どんなところが好きなの？';
 const prior=history.filter(t=>t.from===0&&t.to===id&&t.text!==input).slice(-12).reverse();
 if(/^(?:私|僕|俺)の好きなもの(?:は何|覚えてる|は)$/.test(q)){for(const t of prior){const p=t.text.normalize('NFKC').replace(/[。！!]+$/,'').match(/^(?:私は|僕は|俺は)?(.{1,40})(?:が好きです|が好きなんだ|が好きだよ|が好き)$/);if(p)return p[1]+'が好きだと話してくれたね。';}return 'まだ好きなものを聞いていないみたい。教えてくれる？';}
 if(/^(?:話題を変えよう|別の話をしよう|違う話をしよう)$/.test(q))return 'いいよ。趣味や最近の出来事など、何について話そうか？';
 return null;
}
