import {createBargeMonitor} from './voice-barge.ts';
import {stopVoice,chooseVoiceOutput,hasVoiceOutput,filterVoiceEcho,markVoiceEcho,monitorAcousticEcho,isAcousticEcho,warmCallThinking,beginCallThinking} from './voice-client.ts';
export function mountVoiceCall(host:HTMLElement,reply:(text:string,token:string,signal:AbortSignal,remember:boolean)=>Promise<void>){
 const panel=document.createElement('details'),title=document.createElement('summary');
 title.textContent='音声通話（試験版）';
 const token='local';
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
 const external=document.createElement('input');external.type='checkbox';const externalLabel=document.createElement('label');externalLabel.append(external,document.createTextNode(' 外部通話（相手の同意・仮想音声設定済み）'));
 const channel=document.createElement('select');for(const [value,label] of [['line','LINE'],['x','X']]){const option=document.createElement('option');option.value=value;option.textContent=label;channel.append(option);}
 const test=document.createElement('button');test.type='button';test.textContent='テスト通話（PCマイク・スピーカー）';
 type Rec={lang:string;continuous:boolean;interimResults:boolean;onresult:((e:{results:ArrayLike<{isFinal:boolean;0:{transcript:string}}>})=>void)|null;onerror:((e:{error:string})=>void)|null;onend:(()=>void)|null;start():void;abort():void};
 const w=window as unknown as {SpeechRecognition?:new()=>Rec;webkitSpeechRecognition?:new()=>Rec};
 let testRec:Rec|undefined,testMode=false;
 let queuedSpeech='';
 let thinkingClip:Blob|undefined;
 const warmThinking=(s:AbortController)=>{thinkingClip=undefined;void warmCallThinking(s.signal).then(clip=>{if(session===s&&!s.signal.aborted)thinkingClip=clip;}).catch(e=>{if(!s.signal.aborted)console.warn('[DNMS voice] 待機音声準備失敗',e);});};
 let ackTimer:ReturnType<typeof setTimeout>|undefined,ack:SpeechSynthesisUtterance|undefined;
 const clearAck=()=>{clearTimeout(ackTimer);if(ack){speechSynthesis.cancel();ack=undefined;}};
 let captureId:string|undefined;
 let monitor:Awaited<ReturnType<typeof createBargeMonitor>>|undefined;
 let session:AbortController|undefined,turn:AbortController|undefined,busy=false;
 interrupt.onclick=()=>{if(!turn)return;turn.abort();stopVoice();status.textContent='返答中断';};
 function refresh(){test.disabled=!!session||busy;external.disabled=!!session||busy;channel.disabled=!!session||busy||!external.checked;barge.disabled=!!session||busy;interrupt.disabled=!turn||turn.signal.aborted;consent.disabled=!!session||busy;auto.disabled=!!session||busy;handsfree.disabled=!!session||busy;listen.disabled=!session||busy||testMode;start.disabled=!!session||busy;end.disabled=!session;send.disabled=!session||busy||testMode;input.disabled=!session;}
 external.onchange=refresh;
 start.onclick=async()=>{if(session||busy)return;if(external.checked&&barge.checked){status.textContent='外部通話には出力先指定と自動割り込みOFFが必要です';return;}session=new AbortController();status.textContent='通話開始（録音ボタンで発話）';refresh();const s=session;if(external.checked){busy=true;refresh();try{if(!await hasVoiceOutput())throw Error('有効な音声出力先を設定してください');if(s.signal.aborted)return;const res=await fetch('/__dnms/voice/control/external-check',{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},body:JSON.stringify({channel:channel.value}),signal:s.signal});if(!res.ok)throw Error('外部通話設定 HTTP '+res.status);}catch(e){if(session===s){session=undefined;s.abort();status.textContent=String(e);}return;}finally{busy=false;refresh();}if(session!==s)return;}if(barge.checked){try{const m=await createBargeMonitor(()=>interrupt.click(),s.signal);if(session!==s){m.close();return;}monitor=m;}catch(e){if(session===s){session=undefined;s.abort();status.textContent=String(e);refresh();}return;}}if(session===s){warmThinking(s);if(auto.checked||handsfree.checked)void loop(s);}};
 end.onclick=()=>{clearAck();queuedSpeech='';testMode=false;testRec?.abort();testRec=undefined;if(captureId){void fetch('/__dnms/voice/control/cancel',{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},body:JSON.stringify({capture_id:captureId}),signal:AbortSignal.timeout(5000)}).catch(console.warn);}monitor?.close();monitor=undefined;session?.abort();turn?.abort();session=undefined;stopVoice();status.textContent='通話終了';refresh();};
 async function sendTurn(){const s=session,text=input.value.trim();if(!s||busy||!text)return;clearAck();busy=true;const t=new AbortController();turn=t;monitor?.arm(true);const cancel=()=>t.abort();s.signal.addEventListener('abort',cancel,{once:true});refresh();status.textContent='応答待ち';const cancelThinking=beginCallThinking(t.signal,()=>thinkingClip,!external.checked);try{await reply(text,token,t.signal,consent.checked);if(session===s){input.value='';status.textContent=t.signal.aborted?'返答中断':'応答完了';}}catch(e){if(session===s)status.textContent=t.signal.aborted?'返答中断':String(e);}finally{cancelThinking();monitor?.arm(false);s.signal.removeEventListener('abort',cancel);if(turn===t)turn=undefined;if(t.signal.aborted&&session===s&&!testMode)input.value='';busy=false;refresh();if(testMode&&session===s&&queuedSpeech){input.value=queuedSpeech;queuedSpeech='';void sendTurn();}}}
 send.onclick=()=>{void sendTurn();};
 async function capture(){const s=session;if(!s||busy)return;busy=true;const id=crypto.randomUUID();captureId=id;refresh();stopVoice();status.textContent='発話待ち・認識中';try{const res=await fetch('/__dnms/voice/control/listen',{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},body:JSON.stringify({capture_id:id,endpoint_detection:true,external:external.checked,channel:external.checked?channel.value:'chatroom'}),signal:s.signal});if(!res.ok)throw Error('音声認識 HTTP '+res.status);const data=await res.json();if(session===s){if(typeof data.text!=='string')throw Error('認識結果が不正です');input.value=data.text;status.textContent='認識完了・確認して送信';}}catch(e){if(session===s)status.textContent=String(e);}finally{if(captureId===id)captureId=undefined;busy=false;refresh();}}
 listen.onclick=()=>{void capture();};
 async function loop(s:AbortController){while(session===s&&!s.signal.aborted){if(!busy&&!input.value.trim()){await capture();if(session!==s)return;if(String(status.textContent)!=='認識完了・確認して送信')return;if(handsfree.checked&&input.value.trim()){await sendTurn();if(session!==s||!['応答完了','返答中断'].includes(String(status.textContent)))return;}}await new Promise<void>(resolve=>setTimeout(resolve,500));}}
 test.onclick=()=>{
 if(session||busy)return;
 const Ctor=w.SpeechRecognition??w.webkitSpeechRecognition;
 if(!Ctor){status.textContent='ブラウザ音声認識非対応';return;}
 if(!confirm('PCマイクを使用します。音声認識はブラウザ提供元のサービスに送信される場合があります。開始しますか？'))return;
 external.checked=false;consent.checked=true;testMode=true;session=new AbortController();const s=session;refresh();warmThinking(s);void monitorAcousticEcho(s.signal).catch(e=>console.warn('[DNMS voice] 音響照合非対応',e));
 const next=()=>{
 if(!testMode||session!==s||s.signal.aborted)return;
 const r=new Ctor();testRec=r;r.lang='ja-JP';r.continuous=true;r.interimResults=true;
 let heard='',failed=false,acknowledged=false,processed=0;
 r.onresult=e=>{if(session!==s||!testMode)return;const results=Array.from(e.results);const fresh=results.slice(processed);const finals=fresh.filter(v=>v.isFinal);heard=filterVoiceEcho(finals.map(v=>v[0].transcript).join('').trim());const draft=filterVoiceEcho(fresh.map(v=>v[0].transcript).join('').trim());processed+=finals.length;if(isAcousticEcho()&&!draft&&!heard)return;if(draft&&turn&&!turn.signal.aborted){turn.abort();stopVoice();}if(draft)input.value=draft;if(heard){queuedSpeech=[queuedSpeech,heard].filter(Boolean).join(' ');heard='';if(!busy){input.value=queuedSpeech;queuedSpeech='';void sendTurn();}acknowledged=false;return;}clearTimeout(ackTimer);if(!busy&&!acknowledged&&draft.length>=8&&results.some(v=>!v.isFinal)&&'speechSynthesis'in window){ackTimer=setTimeout(()=>{if(session!==s||testRec!==r||acknowledged)return;acknowledged=true;ack=new SpeechSynthesisUtterance('うん');ack.lang='ja-JP';ack.volume=0.35;ack.onend=ack.onerror=()=>{ack=undefined;};markVoiceEcho('うん');speechSynthesis.speak(ack);},650);}};
 r.onerror=e=>{if(e.error!=='no-speech'){failed=true;status.textContent='マイク認識: '+e.error;}};
 r.onend=()=>{clearAck();if(testRec===r)testRec=undefined;if(session!==s||!testMode)return;if(failed){session=undefined;testMode=false;s.abort();refresh();return;}void(async()=>{if(session===s&&testMode)setTimeout(next,150);})();};
 try{status.textContent='テスト通話：マイク待機';r.start();}catch(e){status.textContent=String(e);testMode=false;session=undefined;s.abort();refresh();}
 };next();
 };
 window.addEventListener('pagehide',()=>{if(session)end.click();});
 const output=document.createElement('button');output.type='button';output.textContent='音声出力先設定';output.onclick=()=>{if(session||busy){status.textContent='通話終了後に変更してください';return;}void chooseVoiceOutput().then(()=>{status.textContent='出力先設定を確認しました';}).catch(e=>{status.textContent=String(e);});};
 const check=document.createElement('button');check.type='button';check.textContent='音声モデル接続テスト';check.onclick=async()=>{if(session||busy)return;busy=true;refresh();try{const res=await fetch('/__dnms/voice/speak',{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},body:JSON.stringify({text:'こんにちは。',speed:1}),signal:AbortSignal.timeout(195000)});if(!res.ok)throw Error('音声モデル接続 HTTP '+res.status);const data=await res.blob();status.textContent='音声合成成功: '+data.size+' bytes';}catch(e){status.textContent=String(e);}finally{busy=false;refresh();}};
 panel.append(title,test,check,consentLabel,autoLabel,handsfreeLabel,bargeLabel,externalLabel,channel,output,start,end,interrupt,listen,input,send,status);host.before(panel);refresh();
}
