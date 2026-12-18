import {stopVoice,playPreparedVoice,finishCallThinking} from './voice-client.ts';
export function createVoiceQueue(signal:AbortSignal,prepare:(text:string,signal:AbortSignal)=>Promise<Blob>,onPlayed?:(text:string,clip:Blob)=>void){
 const controller=new AbortController();let chain=Promise.resolve(),synthesis=Promise.resolve(),failure:unknown,failed=false,closed=false;
 const abort=()=>{closed=true;controller.abort();stopVoice();};
 signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
 return {
 enqueue(text:string){if(closed||failed)return;
 const previousPlayback=chain;
 const ready=synthesis.then(async()=>{controller.signal.throwIfAborted();return prepare(text,controller.signal);});
 // Allow one prefetched clip; further synthesis waits for the preceding playback.
 synthesis=Promise.all([ready,previousPlayback]).then(()=>{},()=>{});
 const safe=ready.then(blob=>({blob}),error=>({error}));
 chain=previousPlayback.then(async()=>{const result=await safe;if(closed||failed)return;if('error'in result)throw result.error;await finishCallThinking(signal);if(closed||failed)return;if(await playPreparedVoice(result.blob,controller.signal))onPlayed?.(text,result.blob);}).catch(e=>{failed=true;failure=e;controller.abort();stopVoice();});
 },
 async drain(){await chain;signal.throwIfAborted();if(failed)throw failure;},
 async close(){abort();signal.removeEventListener('abort',abort);await chain;await synthesis;}
 };
}
