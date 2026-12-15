import {createBargeMonitor} from './voice-barge.ts';
import {stopVoice,chooseVoiceOutput} from './voice-client.ts';
export function mountVoiceCall(host:HTMLElement,reply:(text:string,token:string,signal:AbortSignal,remember:boolean)=>Promise<void>){
 const panel=document.createElement('details'),title=document.createElement('summary');
 title.textContent='音声通話（試験版）';
 const token=document.createElement('input');token.type='password';token.placeholder='ローカル音声トークン';
 const input=document.createElement('input');input.placeholder='音声認識結果（確認・修正可能）';
 const listen=document.createElement('button');listen.type='button';listen.textContent='発話録音・認識';
 const start=document.createElement('button'),end=document.createElement('button'),send=document.createElement('button'),status=document.createElement('span');
 for(const b of [start,end,send])b.type='button';
 start.textContent='通話開始';end.textContent='通話終了';send.textContent='発話送信';
 const consent=document.createElement('input');consent.type='checkbox';consent.checked=true;const consentLabel=document.createElement('label');consentLabel.append(consent,document.createTextNode(' 通話内容を会話履歴・記憶に保存（既存の同期設定も適用）'));
 const auto=document.createElement('input');auto.type='checkbox';const autoLabel=document.createElement('label');autoLabel.append(auto,document.createTextNode(' 自動連続認識（発話終了検出）'));
 const handsfree=document.createElement('input');handsfree.type='checkbox';const handsfreeLabel=document.createElement('label');handsfreeLabel.append(handsfree,document.createTextNode(' 認識結果を自動送信（AIと交互に通話）'));
 const interrupt=document.createElement('button');interrupt.type='button';interrupt.textContent='返答を中断';
 const barge=document.createElement('input');barge.type='checkbox';const bargeLabel=document.createElement('label');bargeLabel.append(barge,document.createTextNode(' 自動割り込み（試験版・ヘッドホン推奨）'));
 let monitor:Awaited<ReturnType<typeof createBargeMonitor>>|undefined;
 let session:AbortController|undefined,turn:AbortController|undefined,busy=false;
 interrupt.onclick=()=>{if(!turn)return;turn.abort();stopVoice();status.textContent='返答中断';};
 function refresh(){barge.disabled=!!session||busy;interrupt.disabled=!turn||turn.signal.aborted;consent.disabled=!!session||busy;auto.disabled=!!session||busy;handsfree.disabled=!!session||busy;token.disabled=!!session||busy;listen.disabled=!session||busy;start.disabled=!!session||busy;end.disabled=!session;send.disabled=!session||busy;input.disabled=!session;}
 start.onclick=async()=>{if(token.value.length<32){status.textContent='トークンを入力してください';return;}session=new AbortController();status.textContent='通話開始（録音ボタンで発話）';refresh();const s=session;if(barge.checked){try{const m=await createBargeMonitor(()=>interrupt.click(),s.signal);if(session!==s){m.close();return;}monitor=m;}catch(e){if(session===s){session=undefined;s.abort();status.textContent=String(e);refresh();}return;}}if(session===s&&(auto.checked||handsfree.checked))void loop(s);};
 end.onclick=()=>{monitor?.close();monitor=undefined;session?.abort();turn?.abort();session=undefined;stopVoice();status.textContent='通話終了';refresh();};
 async function sendTurn(){const s=session,text=input.value.trim();if(!s||busy||!text)return;busy=true;const t=new AbortController();turn=t;monitor?.arm(true);const cancel=()=>t.abort();s.signal.addEventListener('abort',cancel,{once:true});refresh();status.textContent='応答待ち';try{await reply(text,token.value,t.signal,consent.checked);if(session===s){input.value='';status.textContent=t.signal.aborted?'返答中断':'応答完了';}}catch(e){if(session===s)status.textContent=t.signal.aborted?'返答中断':String(e);}finally{monitor?.arm(false);s.signal.removeEventListener('abort',cancel);if(turn===t)turn=undefined;if(t.signal.aborted&&session===s)input.value='';busy=false;refresh();}}
 send.onclick=()=>{void sendTurn();};
 async function capture(){const s=session;if(!s||busy)return;busy=true;refresh();stopVoice();status.textContent='発話待ち・認識中';try{const res=await fetch('http://127.0.0.1:8765/listen',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token.value},body:JSON.stringify({endpoint_detection:true}),signal:s.signal});if(!res.ok)throw Error('音声認識 HTTP '+res.status);const data=await res.json();if(session===s){if(typeof data.text!=='string')throw Error('認識結果が不正です');input.value=data.text;status.textContent='認識完了・確認して送信';}}catch(e){if(session===s)status.textContent=String(e);}finally{busy=false;refresh();}}
 listen.onclick=()=>{void capture();};
 async function loop(s:AbortController){while(session===s&&!s.signal.aborted){if(!busy&&!input.value.trim()){await capture();if(session!==s)return;if(String(status.textContent)!=='認識完了・確認して送信')return;if(handsfree.checked&&input.value.trim()){await sendTurn();if(session!==s||!['応答完了','返答中断'].includes(String(status.textContent)))return;}}await new Promise<void>(resolve=>setTimeout(resolve,500));}}
 const output=document.createElement('button');output.type='button';output.textContent='音声出力先設定';output.onclick=()=>{if(session||busy){status.textContent='通話終了後に変更してください';return;}void chooseVoiceOutput().then(()=>{status.textContent='出力先設定を確認しました';}).catch(e=>{status.textContent=String(e);});};
 const check=document.createElement('button');check.type='button';check.textContent='音声モデル接続テスト';check.onclick=async()=>{if(session||busy)return;if(token.value.length<32){status.textContent='トークンを入力してください';return;}busy=true;refresh();try{const res=await fetch('http://127.0.0.1:8765/health',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token.value},body:'{}',signal:AbortSignal.timeout(35000)});if(!res.ok)throw Error('音声モデル接続 HTTP '+res.status);const data=await res.json();status.textContent='音声合成成功: '+data.wav_bytes+' bytes';}catch(e){status.textContent=String(e);}finally{busy=false;refresh();}};
 panel.append(title,token,check,consentLabel,autoLabel,handsfreeLabel,bargeLabel,output,start,end,interrupt,listen,input,send,status);host.before(panel);refresh();
}
