export async function createBargeMonitor(onSpeech:()=>void,signal:AbortSignal){
 const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:false}});
 if(signal.aborted){stream.getTracks().forEach(t=>t.stop());throw new DOMException('Aborted','AbortError');}
 const context=new AudioContext();
 let frame=0,closed=false,above=0,armed=false;
 const close=()=>{if(closed)return;closed=true;cancelAnimationFrame(frame);stream.getTracks().forEach(t=>t.stop());void context.close().catch(()=>{});signal.removeEventListener('abort',close);};
 signal.addEventListener('abort',close,{once:true});
 try{
 const source=context.createMediaStreamSource(stream),analyser=context.createAnalyser();analyser.fftSize=1024;source.connect(analyser);
 await context.resume();
 if(closed)throw new DOMException('Aborted','AbortError');
 const samples=new Float32Array(analyser.fftSize);
 const tick=()=>{if(closed)return;analyser.getFloatTimeDomainData(samples);let sum=0;for(const v of samples)sum+=v*v;
 if(armed&&Math.sqrt(sum/samples.length)>0.035){if(++above>=6){armed=false;above=0;onSpeech();}}else above=0;
 frame=requestAnimationFrame(tick);};frame=requestAnimationFrame(tick);
 return {arm(value:boolean){armed=value;above=0;},close};
 }catch(e){close();throw e;}
}
