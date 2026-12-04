export function ordinaryReaction(sense:string,value:number):{text:string;emotion:'joy'|'fear'|'curiosity';delta:number}|null{
 if(!Number.isFinite(value)||value<10||!['touch','warmth','cold'].includes(sense))return null;
 if(value>=60)return {text:'ちょっと強すぎるね。弱めてほしいな。',emotion:'fear',delta:3};
 if(sense==='warmth')return {text:'穏やかな温かさだね。',emotion:'joy',delta:2};
 if(sense==='cold')return {text:'ひんやりするね。',emotion:'curiosity',delta:1};
 if(value<20)return {text:'少しくすぐったいね。',emotion:'curiosity',delta:1};
 if(value<35)return {text:'少しこそばゆい感じだね。',emotion:'curiosity',delta:1};
 return {text:'あ、触れたんだね。',emotion:'curiosity',delta:1};
}
