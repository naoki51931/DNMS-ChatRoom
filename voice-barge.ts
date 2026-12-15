export async function createBargeMonitor(onSpeech:()=>void,signal:AbortSignal){
 const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:false}});
 if(signal.aborted){stream.getTracks().forEach(t=>t.stop());throw new DOMException('Aborted','AbortError');}
 const context=new AudioContext();
 let frame=0,closed=false,above=0,armed=false,noise=0.008,last=0,armedAt=0;
 const close=()=>{if(closed)return;closed=true;cancelAnimationFrame(frame);stream.getTracks().forEach(t=>t.stop());void context.close().catch(()=>{});signal.removeEventListener('abort',close);};
 signal.addEventListener('abort',close,{once:true});
 try{
 const source=context.createMediaStreamSource(stream),analyser=context.createAnalyser();analyser.fftSize=1024;source.connect(analyser);
 await context.resume();
 if(closed)throw new DOMException('Aborted','AbortError');
 const samples=new Float32Array(analyser.fftSize);
 const tick=()=>{if(closed)return;analyser.getFloatTimeDomainData(samples);let sum=0;for(const v of samples)sum+=v*v;
 const now=performance.now(),dt=last?Math.min(40,now-last):0;last=now;const rms=Math.sqrt(sum/samples.length);
 if(!armed){noise=Math.max(.002,Math.min(.04,noise*.97+rms*.03));above=0;}
 else if(now-armedAt>=120){const threshold=Math.max(.025,noise*3.5);if(rms>=threshold)above+=dt;else above=Math.max(0,above-dt*2);if(above>=110){armed=false;above=0;onSpeech();}}
 frame=requestAnimationFrame(tick);};frame=requestAnimationFrame(tick);
 return {arm(value:boolean){armed=value;above=0;armedAt=performance.now();},close};
 }catch(e){close();throw e;}
}
