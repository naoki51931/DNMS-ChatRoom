export type CallSource='x'|'line'|'chatroom';
export type CallEntryMeta={callSource?:CallSource};
export function callSourceLabel(source:unknown){return source==='x'?'X通話':source==='line'?'LINE通話':source==='chatroom'?'音声通話':'';}
export function callMessageLabel(entry:{from:number;to?:number;tick:number}&CallEntryMeta,name:(id:number)=>string){
 const label=callSourceLabel(entry.callSource);
 const from=entry.from===0&&label&&entry.callSource!=='chatroom'?'相手':name(entry.from);
 const to=entry.to===0&&entry.from===0&&label?'全体':entry.to===0&&label&&entry.callSource!=='chatroom'?'相手':entry.to===undefined?'全体':name(entry.to);
 return (label?'['+label+' '+new Date(entry.tick).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit',second:'2-digit'})+'] ':'')+from+' → '+to;
}
export function completedSpeech(){
 const texts:string[]=[],clips:Blob[]=[];
 return {add(text:string,blob:Blob){if(text.trim()){texts.push(text);clips.push(blob);}},get text(){return texts.join('');},get clips(){return clips.slice();}};
}
