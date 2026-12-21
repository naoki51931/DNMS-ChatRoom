export type PushRecognizer={
 lang:string;continuous:boolean;interimResults:boolean;
 onresult:((e:{results:ArrayLike<{isFinal:boolean;0:{transcript:string}}>})=>void)|null;
 onerror:((e:{error:string})=>void)|null;onend:(()=>void)|null;onstart:(()=>void)|null;
 start():void;stop():void;abort():void;
};
// One recognition instance per hold. Only a released, completed hold can submit.
export function createPushRecognition(rec:PushRecognizer,callbacks:{
 draft:(text:string)=>void;finish:(text:string,error?:string)=>void;filter:(text:string)=>string;
},timeoutMs=5000){
 let held=true,finished=false,ended=false,started=false,text='',draft='',hasFinal=false;
 let timer:ReturnType<typeof setTimeout>|undefined;
 const finish=(value:string,error?:string,abort=false)=>{
  if(finished)return;finished=true;clearTimeout(timer);
  rec.onstart=rec.onend=rec.onresult=rec.onerror=null;
  if(abort)try{rec.abort();}catch{}
  callbacks.finish(value,error);
 };
 rec.lang='ja-JP';rec.continuous=true;rec.interimResults=true;
 rec.onstart=()=>{started=true;if(!held)finish('',undefined,true);};
 rec.onresult=e=>{
  if(finished||ended)return;
  const results=Array.from(e.results);
  hasFinal=results.some(v=>v.isFinal);
  text=callbacks.filter(results.filter(v=>v.isFinal).map(v=>v[0].transcript).join('').trim());
  draft=callbacks.filter(results.map(v=>v[0].transcript).join('').trim());callbacks.draft(draft);
 };
 rec.onerror=e=>{if(e.error==='no-speech'){ended=true;if(!held)finish(text||(!hasFinal?draft:''),undefined,true);return;}finish('','マイク認識: '+e.error,true);};
 rec.onend=()=>{ended=true;if(!held)finish(text||(!hasFinal?draft:''));};
 return {
  start(){try{rec.start();}catch(e){finish('',String(e),true);}},
  release(){
   if(!held||finished)return;held=false;
   if(ended){finish(text||(!hasFinal?draft:''),undefined,true);return;}
   // If permission/start is still pending, do not allow a late microphone start.
   if(!started){finish('',undefined,true);return;}
   timer=setTimeout(()=>finish('','音声認識の終了待ちタイムアウト',true),timeoutMs);
   try{rec.stop();}catch(e){finish('',String(e),true);}
  },
  cancel(){finish('',undefined,true);}
 };
}
