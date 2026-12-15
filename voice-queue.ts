import {stopVoice} from './voice-client';
export function createVoiceQueue(signal:AbortSignal,play:(text:string)=>Promise<void>){
 let chain=Promise.resolve(),failure:unknown,failed=false,closed=false;
 const abort=()=>{closed=true;stopVoice();};
 signal.addEventListener('abort',abort,{once:true});
 if(signal.aborted)abort();
 return {
  enqueue(text:string){if(closed||failed)return;chain=chain.then(async()=>{if(!closed&&!failed&&!signal.aborted)await play(text);}).catch(e=>{failed=true;failure=e;stopVoice();});},
  async drain(){await chain;signal.throwIfAborted();if(failed)throw failure;},
  async close(){closed=true;signal.removeEventListener('abort',abort);stopVoice();await chain;}
 };
}
