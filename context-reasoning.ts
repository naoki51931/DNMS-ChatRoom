export type Cause={cause:string;effect:string;at:number};
export type ContextState={topic:string;causes:Cause[]};
export function observeContext(previous:ContextState|undefined,input:string):ContextState{
 const q=input.normalize('NFKC').replace(/@NPC\d{3}/gi,'').trim().replace(/[。]+$/,'');
 const state:ContextState={topic:typeof previous?.topic==='string'?previous.topic.slice(0,80):'',causes:Array.isArray(previous?.causes)?previous.causes.filter(c=>c&&typeof c.cause==='string'&&typeof c.effect==='string'&&Number.isFinite(c.at)).slice(-128):[]};
 const topic=q.match(/^(.{1,80})について話そう$/);
 if(topic)state.topic=topic[1];
 const m=q.match(/^原因[:：]\s*(.{1,80})[、,]\s*結果[:：]\s*(.{1,80})$/);
 if(m){state.causes=state.causes.filter(c=>c.cause!==m[1]||c.effect!==m[2]);state.causes.push({cause:m[1],effect:m[2],at:Date.now()});state.causes=state.causes.slice(-128);}
 return state;
}
export function contextReply(input:string,state:ContextState):string|null{
 const q=input.normalize('NFKC').replace(/@NPC\d{3}/gi,'').trim().replace(/[。!?]+$/,'');
 if(/^(それ|その話題)について話して$/.test(q)&&state.topic)return state.topic+'について話そう。何を知りたい？';
 const m=q.match(/^(.{1,80})の原因は(?:何)?$/);
 if(m){const found=state.causes.filter(c=>c.effect===m[1]);return found.length?'教わった原因は'+found.map(c=>c.cause).join('、')+'だよ。':'その原因はまだ教わっていないよ。';}
 const h=q.match(/^もし(.{1,80})ならどうなる$/);
 if(h){const found=state.causes.filter(c=>c.cause===h[1]);if(found.length)return '教わった関係では'+found.map(c=>c.effect).join('、')+'が考えられるよ。必ず起こるとは限らないよ。';}
 return null;
}
