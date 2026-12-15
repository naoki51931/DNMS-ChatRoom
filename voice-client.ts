let current: HTMLAudioElement | undefined;
let pending: AbortController | undefined;
export function stopVoice() {
  pending?.abort(); pending=undefined;
  if(current){current.pause(); current=undefined;}
}
export async function speakVoice(text:string, token:string, speed=1, style='Neutral') {
  stopVoice();
  const controller=new AbortController(); pending=controller;
  const timer=setTimeout(()=>controller.abort(),35000);
  let url:string|undefined;
  try {
    const response=await fetch('http://127.0.0.1:8765/speak',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({text,speed,style}),signal:controller.signal});
    if(!response.ok)throw Error('音声合成 HTTP '+response.status);
    const blob=await response.blob();
    if(controller.signal.aborted)return;
    url=URL.createObjectURL(blob);
    const audio=new Audio(url); current=audio;
    const cleanup=()=>{URL.revokeObjectURL(audio.src);if(current===audio)current=undefined;};
    audio.addEventListener('ended',cleanup,{once:true});
    audio.addEventListener('pause',cleanup,{once:true});
    audio.addEventListener('error',cleanup,{once:true});
    await audio.play();
  }catch(e){if(url)URL.revokeObjectURL(url);if(!controller.signal.aborted)throw e;}
  finally{clearTimeout(timer);if(pending===controller)pending=undefined;}
}
