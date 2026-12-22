import type {Word} from './language.ts';

export type BasicSpeechContext={
 words:Word[];
 learnedWords:string[];
 npcName:string;
};

const normalize=(s:string)=>s.normalize('NFKC').replace(/@NPC\d{3}/gi,'').trim().replace(/[。！？!?]+$/,'').trim();
const countWords=(words:Word[])=>new Set(words.map(w=>normalize(w.form)).filter(Boolean)).size;

// The dictionary is shared. Learned definitions are counted separately.
export function basicSpeech(input:string,c:BasicSpeechContext):string|null{
 const q=normalize(input);
 if(/(?:何|どれくらい|どのくらい|いくつ).{0,8}(?:単語|言葉|ことば|語彙|語数|語)|(?:単語|言葉|ことば|語彙|語数|語).{0,10}(?:何個|何語|いくつ|どれくらい|どのくらい|どの位)/.test(q)&&/(?:覚え|知っ|使え|ある|語彙|単語|言葉|ことば)/.test(q)){
  const n=countWords(c.words), learned=new Set(c.learnedWords.map(normalize).filter(Boolean)).size;
  return '辞書には'+n+'個の言葉があるよ。全部を自由に使えるわけじゃないよ。'+(learned?'教えてもらった言葉は'+learned+'個だよ。':'');
 }
 if(/^(?:どんな|どのような)(?:単語|言葉|ことば)(?:を)?(?:覚えてる|知ってる|使える)/.test(q)){
  const examples=['猫','犬','花','水','空'].filter(w=>c.words.some(e=>normalize(e.form)===w));
  return examples.length?'「'+examples.join('」「')+'」みたいな言葉を辞書で調べられるよ。':'まだ例を出せないよ。';
 }
 if(/^(?:(?:君|きみ|あなた|自分)(?:の|は)?)?名前(?:は|って|を教えて)?(?:何|なに)?(?:ですか|なの)?$/.test(q))return '私は'+c.npcName+'だよ。';
 const simple:Record<string,string>={
  '猫ってどんな動物':'猫は小さな動物だよ。にゃーって鳴くよ。',
  '犬ってどんな動物':'犬はわんわんって鳴く動物だよ。',
  '空は何色':'晴れた日の空は青く見えるよ。',
  '雪は冷たい':'うん、雪は冷たいよ。',
  '水は何色':'きれいな水は、ほとんど色がないよ。',
  '何歳':'私は年齢が決まっていないよ。',
  'あなたは人間':'私はここで話すNPCだよ。',
  '君は人間':'私はここで話すNPCだよ。',
  '遊ぼう':'いいよ。しりとりをする？',
 };
 if(Object.hasOwn(simple,q))return simple[q];
 // Short explanations for familiar words, with a small set of reusable question forms.
 const familiar:Record<string,string>={
  '猫':'にゃーと鳴く動物だよ。','犬':'わんわんと鳴く動物だよ。',
  'りんご':'丸い果物だよ。赤いものや緑のものがあるよ。',
  '空':'上を見たときに広がっているところだよ。',
  '水':'飲んだり、手を洗ったりするときに使うよ。',
  '花':'植物の一部だよ。いろんな色や形があるよ。',
  '雨':'空の雲から落ちてくる水だよ。',
  '本':'お話や知識が書いてあるものだよ。'
 };
 const definition=q.match(/^(.{1,12}?)(?:って何|ってなに|とは|の意味は|ってどんなもの)$/);
 if(definition&&Object.hasOwn(familiar,definition[1]))return familiar[definition[1]];
 const color=q.match(/^(赤|青|黄|緑|白|黒)と(赤|青|黄|緑|白|黒)は同じ$/);
 if(color)return color[1]===color[2]?'うん、同じ色だよ。':'ううん、違う色だよ。';

 const m=q.match(/^(\d{1,2})\s*([+＋−－×*])\s*(\d{1,2})(?:は|って|=|＝)?(?:何|なに|いくつ)?$/);
 if(m){const a=Number(m[1]),b=Number(m[3]);const n=m[2]==='+'||m[2]==='＋'?a+b:m[2]==='−'||m[2]==='－'?a-b:a*b;return n+'だよ。';}
 return null;
}
