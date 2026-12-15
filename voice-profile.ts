export type VoiceProfile={speed:number;style:string;followPersonality:boolean};
export const defaultVoice:VoiceProfile={speed:1,style:'Neutral',followPersonality:true};
export function loadVoice(id:number):VoiceProfile {
  try {
    const p=JSON.parse(localStorage.getItem('dnms.voice.'+id)??'null');
    if(p&&Number.isFinite(p.speed)&&p.speed>=0.5&&p.speed<=2&&typeof p.style==='string'&&p.style.length<=80&&typeof p.followPersonality==='boolean')return p;
  }catch{}
  return {...defaultVoice};
}
export function saveVoice(id:number,p:VoiceProfile){
  localStorage.setItem('dnms.voice.'+id,JSON.stringify(p));
}
export function resolveVoice(p:VoiceProfile,personality:string,mood:Record<string,unknown>):VoiceProfile{
  if(!p.followPersonality)return {...p};
  let factor=1;
  if(/明るい|活発|元気|積極的/.test(personality))factor+=0.12;
  if(/穏やか|冷静|内気|慎重|おとなしい/.test(personality))factor-=0.12;
  const joy=Number(mood.joy??0), fatigue=Number(mood.fatigue??0);
  if(Number.isFinite(joy)&&joy>70)factor+=0.05;
  if(Number.isFinite(fatigue)&&fatigue>70)factor-=0.08;
  return {...p,speed:Math.min(2,Math.max(0.5,p.speed*factor))};
}
export function editVoice(id:number){
  const p=loadVoice(id);
  const speed=prompt('基本話速（0.5〜2.0）',String(p.speed));if(speed===null)return;
  const n=Number(speed);if(!Number.isFinite(n)||n<0.5||n>2){alert('話速が不正です');return;}
  const style=prompt('音声モデルに存在するスタイル名',p.style);if(style===null)return;
  if(!style.trim()||style.length>80){alert('スタイル名が不正です');return;}
  saveVoice(id,{speed:n,style:style.trim(),followPersonality:confirm('最新の人格・感情に話速を連動しますか？')});
}
