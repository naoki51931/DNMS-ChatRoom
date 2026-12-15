import {stopVoice} from './voice-client.ts';
export function mountVoiceCall(host:HTMLElement,reply:(text:string,token:string,signal:AbortSignal)=>Promise<void>){
 const panel=document.createElement('details'),title=document.createElement('summary');
 title.textContent='音声通話（試験版）';
 const token=document.createElement('input');token.type='password';token.placeholder='ローカル音声トークン';
 const input=document.createElement('input');input.placeholder='音声認識結果（現在は手入力）';
 const start=document.createElement('button'),end=document.createElement('button'),send=document.createElement('button'),status=document.createElement('span');
 for(const b of [start,end,send])b.type='button';
 start.textContent='通話開始';end.textContent='通話終了';send.textContent='発話送信';
 let session:AbortController|undefined,busy=false;
 function refresh(){start.disabled=!!session;end.disabled=!session;send.disabled=!session||busy;input.disabled=!session;}
 start.onclick=()=>{if(token.value.length<32){status.textContent='トークンを入力してください';return;}session=new AbortController();status.textContent='通話開始（手入力試験）';refresh();};
 end.onclick=()=>{session?.abort();session=undefined;stopVoice();status.textContent='通話終了';refresh();};
 send.onclick=async()=>{const s=session,text=input.value.trim();if(!s||busy||!text)return;busy=true;refresh();status.textContent='応答待ち';try{await reply(text,token.value,s.signal);if(session===s){input.value='';status.textContent='応答完了';}}catch(e){if(session===s)status.textContent=String(e);}finally{busy=false;refresh();}};
 panel.append(title,token,start,end,input,send,status);host.before(panel);refresh();
}
