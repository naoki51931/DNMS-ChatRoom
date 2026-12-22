import {callLease,CallAuthError,normalizeCallCode,parseSpokenCallCode} from './external-call-billing.ts';
import {runConversationLoop} from './voice-conversation.ts';
import type {CallSource} from './voice-transcript.ts';
import {createPushRecognition,type PushRecognizer} from './voice-ptt.ts';
import {createBargeMonitor} from './voice-barge.ts';
import {callLog,callLogText,onCallLog,callErrorKind} from './voice-call-log.ts';
import {prepareVoice,playPreparedVoice,stopVoice,chooseVoiceOutput,savedVoiceOutput,hasVoiceOutput,checkCableOutput,useCableOutput,usePcOutput,startAdminParticipation,filterVoiceEcho,markVoiceEcho,monitorAcousticEcho,isAcousticEcho,warmCallThinking,beginCallThinking} from './voice-client.ts';
export function mountVoiceCall(host:HTMLElement,reply:(text:string,token:string,signal:AbortSignal,remember:boolean,source:CallSource)=>Promise<void>,_recordGreeting?:(text:string,clip:Blob,source:CallSource)=>void){
 const panel=document.createElement('details'),title=document.createElement('summary');
 title.textContent='音声通話（試験版）';
 const token='local';
 const input=document.createElement('input');input.placeholder='音声認識結果（確認・修正可能）';
 const listen=document.createElement('button');listen.type='button';listen.textContent='発話録音・認識';listen.style.backgroundColor='#15803d';listen.style.color='#fff';listen.style.borderColor='#166534';
 const pushMode=document.createElement('input');pushMode.type='checkbox';pushMode.checked=true;const pushLabel=document.createElement('label');pushLabel.append(pushMode,document.createTextNode(' プッシュ時送信（押している間だけマイク認識）'));
 const push=document.createElement('button');push.type='button';push.textContent='🎙 押して話す・離して送信';push.style.backgroundColor='#15803d';push.style.color='#fff';push.style.borderColor='#166534';push.style.touchAction='none';push.style.userSelect='none';push.setAttribute('aria-pressed','false');
 const start=document.createElement('button'),end=document.createElement('button'),send=document.createElement('button'),status=document.createElement('span');
 for(const b of [start,end,send])b.type='button';
 start.textContent='通話開始';start.style.backgroundColor='#15803d';start.style.color='#fff';start.style.borderColor='#166534';end.textContent='通話終了';send.textContent='発話送信';send.style.backgroundColor='#15803d';send.style.color='#fff';send.style.borderColor='#166534';
 const consent=document.createElement('input');consent.type='checkbox';consent.checked=true;const consentLabel=document.createElement('label');consentLabel.append(consent,document.createTextNode(' 通話内容を会話履歴・記憶に保存（既存の同期設定も適用）'));
 const auto=document.createElement('input');auto.type='checkbox';const autoLabel=document.createElement('label');autoLabel.append(auto,document.createTextNode(' 自動連続認識（発話終了検出）'));
 const handsfree=document.createElement('input');handsfree.type='checkbox';const handsfreeLabel=document.createElement('label');handsfreeLabel.append(handsfree,document.createTextNode(' 認識結果を自動送信（AIと交互に通話）'));
 const interrupt=document.createElement('button');interrupt.type='button';interrupt.textContent='返答を中断';
 const barge=document.createElement('input');barge.type='checkbox';const bargeLabel=document.createElement('label');bargeLabel.append(barge,document.createTextNode(' 自動割り込み（試験版・ヘッドホン推奨）'));
 const external=document.createElement('input');external.type='checkbox';const externalLabel=document.createElement('label');externalLabel.append(external,document.createTextNode(' 外部通話（相手の同意・仮想音声設定済み）'));
 const oneCable=document.createElement('input');oneCable.type='checkbox';oneCable.checked=true;
 const adminJoin=document.createElement('input');adminJoin.type='checkbox';adminJoin.checked=false;
 const adminJoinLabel=document.createElement('label');adminJoinLabel.append(adminJoin,document.createTextNode(' PCで管理者も通話に参加する（LINE・ヘッドセット推奨）'));
 const oneCableLabel=document.createElement('label');oneCableLabel.append(oneCable,document.createTextNode(' LINE/X：VB-CABLE 1本・通話中だけ自動切替'));
 const channel=document.createElement('select');for(const [value,label] of [['line','LINE'],['x','X（PC）']]){const option=document.createElement('option');option.value=value;option.textContent=label;channel.append(option);}
 const test=document.createElement('button');test.type='button';test.textContent='テスト通話（PCマイク・スピーカー）';test.style.backgroundColor='#15803d';test.style.color='#fff';test.style.borderColor='#166534';
 type Rec=PushRecognizer;
 const w=window as unknown as {SpeechRecognition?:new()=>Rec;webkitSpeechRecognition?:new()=>Rec};
 let testRec:Rec|undefined,testMode=false;
 let queuedSpeech='';
 let ptt:ReturnType<typeof createPushRecognition>|undefined,hold:string|undefined;
 const pushIdle='🎙 押して話す・離して送信';
 const getRecognizer=()=>w.SpeechRecognition??w.webkitSpeechRecognition;
 const cancelPush=()=>{hold=undefined;ptt?.cancel();};
 let pcBrowserFallback=false;
 let thinkingClip:Blob|undefined;
 const warmThinking=(s:AbortController)=>{thinkingClip=undefined;void warmCallThinking(s.signal).then(clip=>{if(session===s&&!s.signal.aborted)thinkingClip=clip;}).catch(e=>{if(!s.signal.aborted)console.warn('[DNMS voice] 待機音声準備失敗',e);});};
 let ackTimer:ReturnType<typeof setTimeout>|undefined,ack:SpeechSynthesisUtterance|undefined;
 const clearAck=()=>{clearTimeout(ackTimer);if(ack){speechSynthesis.cancel();ack=undefined;}};
 let captureId:string|undefined;
 let monitor:Awaited<ReturnType<typeof createBargeMonitor>>|undefined;
 const source=():CallSource=>external.checked?(channel.value==='x'?'x':'line'):'chatroom';
 let session:AbortController|undefined,turn:AbortController|undefined,busy=false,externalReady=false;
 interrupt.onclick=()=>{if(!turn)return;turn.abort();stopVoice();status.textContent='返答中断';};
 let uncertainCode='';
 const authState=document.createElement('div');authState.setAttribute('role','status');authState.textContent='認証番号入力待ち';
 const submitCode=document.createElement('button');submitCode.type='button';submitCode.textContent='入力した番号で認証';submitCode.hidden=true;
 const listenCode=document.createElement('button');listenCode.type='button';listenCode.textContent='通話音声から認証番号を確認';listenCode.hidden=true;
 const setAuth=(message:string)=>{authState.textContent=message;status.textContent=message;};
 async function readCallCode(s:AbortController,initial:string):Promise<string>{
  const current=normalizeCallCode(codeInput.value);
  if(/^\d{6}$/.test(current))return current;
  if(initial&&/^\d{6}$/.test(initial))return initial;
  setAuth('認証番号入力待ち：通話音声またはテキストで確認します。');
  callLog('認証案内音声','入力待ち');
  submitCode.hidden=false;listenCode.hidden=false;codeInput.focus();
  const guidance=new AbortController();
  let capture:AbortController|undefined,captureId:string|undefined,finished=false;
  const cancelCapture=()=>{
   capture?.abort();capture=undefined;
   if(captureId){
    const id=captureId;captureId=undefined;
    void fetch('/__dnms/voice/control/cancel',{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},body:JSON.stringify({capture_id:id}),signal:AbortSignal.timeout(5000)}).catch(()=>{});
   }
  };
  const stopGuidance=()=>{guidance.abort();cancelCapture();};
  s.signal.addEventListener('abort',stopGuidance,{once:true});
  try{return await new Promise<string>((resolve,reject)=>{
   const cleanup=()=>{finished=true;submitCode.onclick=null;listenCode.onclick=null;codeInput.oninput=null;codeInput.onkeydown=null;s.signal.removeEventListener('abort',abort);stopGuidance();};
   const abort=()=>{cleanup();reject(new DOMException('中断','AbortError'));};
   const accept=(code:string,fromSpeech=false)=>{if(finished)return;if(fromSpeech)codeInput.value=code;cleanup();resolve(code);};
   const listenOnce=async()=>{
    if(finished||capture||s.signal.aborted)return;
    const controller=new AbortController();capture=controller;const id=crypto.randomUUID();captureId=id;
    listenCode.disabled=true;setAuth('通話音声から6桁の認証番号を確認中。相手に番号を一桁ずつ話してもらってください。');
    callLog('認証音声の確認開始');
    try{
     const res=await fetch('/__dnms/voice/control/listen',{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},
      body:JSON.stringify({capture_id:id,endpoint_detection:true,external:true,channel:channel.value,route_id:routeIds.get(s)}),signal:controller.signal});
     if(captureId===id)captureId=undefined;
     if(!res.ok)throw Error('HTTP '+res.status);
     const data=await res.json();
     if(finished||controller.signal.aborted)return;
     const code=parseSpokenCallCode(data.text);
     if(!code){setAuth('6桁を確認できませんでした。再度確認するか、テキストで入力してください。');callLog('認証音声の形式不一致');return;}
     callLog('認証音声の6桁を確認');accept(code,true);
    }catch{
     if(!finished&&!controller.signal.aborted){setAuth('認証音声の取得に失敗しました。テキスト入力も利用できます。');callLog('認証音声の取得失敗');}
    }finally{
     if(capture===controller)capture=undefined;
     if(captureId===id)captureId=undefined;
     listenCode.disabled=false;
    }
   };
   listenCode.onclick=()=>{guidance.abort();stopVoice();void listenOnce();};
   let typing=false;
   const submitTyped=()=>{
    const code=normalizeCallCode(codeInput.value);
    if(!/^\d{6}$/.test(code))return false;
    accept(code);return true;
   };
   codeInput.oninput=()=>{
    if(!typing){typing=true;stopGuidance();stopVoice();}
    if(!submitTyped())setAuth('認証番号入力中：6桁入力すると自動で認証します。');
   };
   codeInput.onkeydown=e=>{
    if(e.key==='Enter'){e.preventDefault();if(!submitTyped())setAuth('認証番号不正：6桁の数字を入力してください。');}
   };
   submitCode.onclick=()=>{
    const code=normalizeCallCode(codeInput.value);
    if(!/^\d{6}$/.test(code)){setAuth('認証番号不正：6桁の数字を入力してください。');return;}
    accept(code);
   };
   if(s.signal.aborted){abort();return;}
   s.signal.addEventListener('abort',abort,{once:true});
   // Wait for guidance to finish so the loopback does not recognize our own voice.
   void (async()=>{
    const signal=AbortSignal.any([guidance.signal,AbortSignal.timeout(12000)]);
    try{
     const clip=await prepareVoice('本人確認のため、DNMSの6桁の認証番号を一桁ずつ話すか、テキストで入力してね。',token,1,'Neutral',signal);
     if(!signal.aborted)await playPreparedVoice(clip,signal);
    }catch{if(!guidance.signal.aborted)callLog('認証案内音声失敗','入力を継続');}
    if(!finished&&!guidance.signal.aborted)await listenOnce();
   })();
  });}finally{submitCode.hidden=true;listenCode.hidden=true;stopGuidance();s.signal.removeEventListener('abort',stopGuidance);stopVoice();}
 }
 const routeIds=new WeakMap<AbortController,string>();
 const routeRequest=async(action:string,body:object)=>{
  const res=await fetch('/__dnms/voice/control/'+action,{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},body:JSON.stringify(body),signal:AbortSignal.timeout(35000),keepalive:action==='route-end'});
  if(!res.ok){const code=(await res.text()).trim();const safe=/^DNMS_ROUTE_[A-Z_]+$/.test(code)?code:'HTTP '+res.status;callLog('音声経路エラー',safe);throw Error('音声経路 '+safe);}
 };
 async function startRoute(s:AbortController){
  await useCableOutput(s.signal);
  const key=crypto.randomUUID();routeIds.set(s,key);
  setAuth('音声経路準備中');
  let timer:ReturnType<typeof setInterval>|undefined,checking=false;
  const restore=async()=>{try{await routeRequest('route-end',{route_id:key});callLog('Windows音声設定復元完了');}catch{callLog('Windows音声設定復元確認失敗','復元コマンドを確認');}};
  s.signal.addEventListener('abort',()=>{clearInterval(timer);void restore();},{once:true});
  callLog('Windows音声設定切替開始');
  await routeRequest('route-start',{route_id:key,channel:channel.value});
  if(s.signal.aborted){await restore();s.signal.throwIfAborted();}
  callLog('Windows音声設定切替完了','送話 CABLE Input / 受話 PCスピーカー');
  timer=setInterval(()=>{if(checking||s.signal.aborted)return;checking=true;void routeRequest('route-ping',{route_id:key}).catch(()=>{if(session===s){end.click();status.textContent='音声経路が切断されました。再接続してください。';}}).finally(()=>{checking=false;});},5000);
 }
 function refresh(){adminJoin.disabled=!!session||busy;oneCable.disabled=!!session||busy;test.disabled=!!session||busy;pushMode.disabled=!!session||busy||external.checked;external.disabled=!!session||busy;channel.disabled=!!session||busy||!external.checked;barge.disabled=!!session||busy||pushMode.checked;interrupt.disabled=!turn||turn.signal.aborted;consent.disabled=!!session||busy;auto.disabled=!!session||busy||pushMode.checked;handsfree.disabled=!!session||busy||pushMode.checked;listen.disabled=!session||busy||testMode||pushMode.checked||(external.checked&&!externalReady);push.disabled=!session||!pushMode.checked||external.checked||((!testMode||pcBrowserFallback)&&!getRecognizer())||!!queuedSpeech;start.disabled=!!session||busy;end.disabled=!session;send.disabled=!session||busy||testMode||!!ptt;input.disabled=!session;}
 external.onchange=()=>{if(external.checked){pushMode.checked=false;barge.checked=false;auto.checked=true;handsfree.checked=true;}refresh();};pushMode.onchange=refresh;
 start.onclick=async()=>{if(session||busy)return;const startedAt=Date.now();const initialCode=normalizeCallCode(codeInput.value);if(pushMode.checked){if(!getRecognizer()){status.textContent='ブラウザ音声認識非対応：プッシュ時送信をOFFにしてください';return;}if(!confirm('押している間だけPCマイクを使用します。音声認識はブラウザ提供元のサービスに送信される場合があります。開始しますか？'))return;}if(external.checked&&barge.checked){status.textContent='外部通話には出力先指定と自動割り込みOFFが必要です';return;}if(external.checked&&oneCable.checked&&!confirm('Windowsの既定マイクとスピーカーを通話中だけ切り替えます。LINE/Xの音声設定はシステム既定を選択してください。デバイス名の取得に必要な場合はマイク権限を確認します（録音は保存しません）。PCスピーカー上の他アプリ音声も認識対象になるため、他の音声を停止し、相手の同意を確認してください。開始しますか？'))return;session=new AbortController();externalReady=false;callLog('通話開始',external.checked?channel.value:'chatroom');status.textContent=pushMode.checked?'プッシュ通話：ボタンを押して話す':'通話開始（録音ボタンで発話）';refresh();const s=session;if(external.checked){busy=true;refresh();try{
  const prepareRoute=async()=>{
   setAuth('音声経路準備中');
   try{
    if(oneCable.checked){await startRoute(s);s.signal.throwIfAborted();}
    else if(!await hasVoiceOutput())throw Error('有効な音声出力先を設定してください');
    callLog('音声経路準備結果','成功');
   }catch(e){callLog('音声経路準備結果','失敗');throw e;}
  };
  const hasInitialCode=/^\d{6}$/.test(initialCode);
  if(!hasInitialCode)await prepareRoute();
  callLog('認証番号入力済み',/^\d{6}$/.test(initialCode)?'あり':'なし');
  if(initialCode&&/^\d{6}$/.test(initialCode))callLog('認証案内音声','省略');
  const code=await readCallCode(s,initialCode);
  s.signal.throwIfAborted();
  if(uncertainCode===code)throw new CallAuthError('uncertain','前回の認証結果が不明です。新しい番号を発行してください。',true);
  setAuth('認証処理中');callLog('認証処理開始');
  let lease:Awaited<ReturnType<typeof callLease>>;
  codeInput.disabled=true;
  try{
   lease=await callLease(channel.value,{code},s.signal,n=>callLog('認証API HTTP',String(n)));
  }catch(e){
   if(e instanceof CallAuthError&&e.uncertain)uncertainCode=code;
   callLog('認証失敗',e instanceof CallAuthError?e.reason:'unknown');throw e;
  }finally{codeInput.disabled=false;}
  if(session!==s||s.signal.aborted)return;
  codeInput.value='';uncertainCode='';setAuth('認証成功');callLog('認証成功');
  if(hasInitialCode)await prepareRoute();
  let timer:ReturnType<typeof setTimeout>|undefined,warning:ReturnType<typeof setTimeout>|undefined;
  const expire=()=>{if(session===s){externalReady=false;end.click();status.textContent='利用時間終了または課金確認失敗。AI音声停止済み。X・LINE側の通話も終了してください。';}};
  const schedule=()=>{
   clearTimeout(timer);clearTimeout(warning);
   if(lease.remaining<=60){
    warning=setTimeout(()=>{if(session!==s||s.signal.aborted)return;turn?.abort();stopVoice();void prepareVoice('残り1分以内です。続けるには課金してね。',token,1,'Neutral',s.signal).then(clip=>playPreparedVoice(clip,s.signal)).catch(()=>{});},Math.max(0,lease.until-Date.now()-60000));
   }
   timer=setTimeout(()=>{if(session!==s)return;if(lease.remaining<=60){expire();return;}externalReady=false;turn?.abort();stopVoice();void callLease(channel.value,{lease:lease.lease},s.signal).then(next=>{if(session!==s)return;lease=next;externalReady=true;schedule();refresh();}).catch(expire);},Math.max(0,lease.until-Date.now()));
  };
  s.signal.addEventListener('abort',()=>{clearTimeout(timer);clearTimeout(warning);},{once:true});schedule();
  if(adminJoin.checked&&channel.value==='line'&&!oneCable.checked)throw Error('管理者参加にはVB-CABLE自動切替をONにしてください');
  if(adminJoin.checked&&channel.value==='line'){if(!confirm('管理者の物理マイクをLINEへ送信します。参加者の同意を確認し、音の回り込み防止にヘッドセットを使用してください。開始しますか？'))throw Error('管理者参加をキャンセルしました');await startAdminParticipation(s.signal);s.signal.throwIfAborted();}
  callLog('音声出力先の検査開始');if(!oneCable.checked&&!await hasVoiceOutput()){callLog('音声出力先 NG','仮想出力を指定してください');throw Error('有効な音声出力先を設定してください');}if(s.signal.aborted)return;callLog('音声出力先 OK');
  // Validate receive audio before beginning the conversation.
  status.textContent='相手の音声入力を確認中';callLog('外部音声認識の検査開始');
  const res=await fetch('/__dnms/voice/control/external-check',{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},body:JSON.stringify({channel:channel.value,route_id:routeIds.get(s)}),signal:s.signal});
  callLog('外部音声認識の検査 HTTP',String(res.status));
  if(!res.ok){const reason=(await res.text()).slice(0,300);if(/^Missing settings: DNMS_[A-Z_, ]+$|^Capture endpoint check failed$|^Whisper probe failed$/.test(reason))callLog('外部音声認識 NG',reason);throw Error('外部通話設定 HTTP '+res.status+': '+reason);}
  externalReady=true;callLog('外部音声認識 OK');callLog('通話開始までの時間',String(Date.now()-startedAt)+' ms');status.textContent='相手の発話待ち';authState.textContent='認証成功・相手の発話待ち';
 }catch(e){if(session===s&&!s.signal.aborted){callLog('外部通話準備失敗',e instanceof Error&&/^DNMS_(?:CABLE|ROUTE)_[A-Z_]+/.test(e.message)?e.message.match(/^DNMS_(?:CABLE|ROUTE)_[A-Z_]+/)![0]:callErrorKind(e));setAuth(e instanceof CallAuthError?e.message:String(e));session=undefined;s.abort();}return;}finally{busy=false;refresh();}if(session!==s)return;}if(!pushMode.checked&&barge.checked){try{const m=await createBargeMonitor(()=>interrupt.click(),s.signal);if(session!==s){m.close();return;}monitor=m;}catch(e){if(session===s){session=undefined;s.abort();status.textContent=String(e);refresh();}return;}}if(session===s){if(external.checked){status.textContent='待機音声を準備中';try{thinkingClip=await warmCallThinking(s.signal);}catch(e){if(!s.signal.aborted)callLog('待機音声準備失敗',callErrorKind(e));}if(session!==s||s.signal.aborted||!externalReady)return;status.textContent='送話テスト中';busy=true;refresh();try{callLog('送話テスト開始',channel.value);const clip=await prepareVoice('音声通話のテストです。聞こえていますか？',token,1,'Neutral',s.signal);await playPreparedVoice(clip,s.signal);if(!s.signal.aborted)callLog('送話テスト再生完了',channel.value);}catch(e){if(!s.signal.aborted)callLog('送話テスト失敗',callErrorKind(e));}finally{busy=false;refresh();}if(session!==s||s.signal.aborted)return;status.textContent='相手の発話待ち';}else warmThinking(s);if(!pushMode.checked&&(auto.checked||handsfree.checked))void loop(s);}};
 end.onclick=()=>{callLog('通話終了');externalReady=false;cancelPush();clearAck();queuedSpeech='';testMode=false;testRec?.abort();testRec=undefined;if(captureId){void fetch('/__dnms/voice/control/cancel',{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},body:JSON.stringify({capture_id:captureId}),signal:AbortSignal.timeout(5000)}).catch(console.warn);}monitor?.close();monitor=undefined;session?.abort();turn?.abort();session=undefined;stopVoice();status.textContent='通話終了';refresh();};
 async function sendTurn(){const s=session,text=input.value.trim();if(!s||busy||ptt||!text||(external.checked&&!externalReady))return;clearAck();busy=true;const t=new AbortController();turn=t;monitor?.arm(true);const cancel=()=>t.abort();s.signal.addEventListener('abort',cancel,{once:true});refresh();status.textContent='応答待ち';callLog('AI応答開始','入力 '+text.length+' 文字');const cancelThinking=beginCallThinking(t.signal,()=>thinkingClip,!external.checked);try{await reply(text,token,t.signal,consent.checked,source());callLog(t.signal.aborted?'AI応答中断':'AI応答・音声処理完了');if(session===s&&!ptt&&!queuedSpeech){input.value='';status.textContent=t.signal.aborted?'返答中断':'応答完了';}}catch(e){callLog('AI応答失敗',callErrorKind(e));if(session===s&&!ptt&&!queuedSpeech){if(external.checked)input.value='';status.textContent=t.signal.aborted?'返答中断':String(e);}}finally{cancelThinking();monitor?.arm(false);s.signal.removeEventListener('abort',cancel);if(turn===t)turn=undefined;if(t.signal.aborted&&session===s&&!testMode&&!ptt&&!queuedSpeech)input.value='';busy=false;refresh();if((testMode||pushMode.checked)&&session===s&&!ptt&&queuedSpeech){input.value=queuedSpeech;queuedSpeech='';void sendTurn();}}}
 send.onclick=()=>{void sendTurn();};
 function beginPush(owner:string){
  if(testMode&&!pcBrowserFallback){if(!session||busy||hold)return false;input.value='';hold=owner;push.setAttribute('aria-pressed','true');push.textContent='録音中…';void (async()=>{await capture();if(session&&testMode&&input.value.trim())await sendTurn();hold=undefined;push.setAttribute('aria-pressed','false');push.textContent=pushIdle;refresh();})();return true;}
  const s=session,Ctor=getRecognizer();
  if(!s||s.signal.aborted||!Ctor||!pushMode.checked||external.checked||ptt||hold||queuedSpeech)return false;
  let rec:Rec;try{rec=new Ctor();}catch(e){status.textContent=String(e);return false;}
  clearAck();turn?.abort();stopVoice();input.value='';
  hold=owner;push.textContent='🔴 認識中… 離して送信';push.setAttribute('aria-pressed','true');status.textContent='発話を認識中';
  const controller:ReturnType<typeof createPushRecognition>=createPushRecognition(rec,{
   filter:filterVoiceEcho,
   draft:text=>{if(session===s&&ptt===controller)input.value=text;},
   finish:(text,error)=>{
    if(ptt!==controller)return;
    ptt=undefined;hold=undefined;push.textContent=pushIdle;push.setAttribute('aria-pressed','false');
    if(session!==s||s.signal.aborted){refresh();return;}
    input.value=text;status.textContent=error??(text?'認識完了・送信':'発話なし・送信しません');refresh();
    if(text&&!error){if(busy){queuedSpeech=text;refresh();}else void sendTurn();}
   }
  });
  ptt=controller;refresh();controller.start();return true;
 }
 function releasePush(owner:string){
  if(hold!==owner)return;if(testMode&&!pcBrowserFallback){push.setAttribute('aria-pressed','false');return;}hold=undefined;push.setAttribute('aria-pressed','false');push.textContent='認識結果を確定中…';status.textContent='発話終了・認識結果を確定中';ptt?.release();
 }
 push.onpointerdown=e=>{if(e.button!==0||!e.isPrimary)return;e.preventDefault();if(beginPush('pointer:'+e.pointerId)){try{push.setPointerCapture(e.pointerId);}catch{cancelPush();}}};
 push.onpointerup=e=>{releasePush('pointer:'+e.pointerId);};
 push.onpointercancel=e=>{if(hold==='pointer:'+e.pointerId)cancelPush();};
 push.onlostpointercapture=e=>{if(hold==='pointer:'+e.pointerId)cancelPush();};
 push.onkeydown=e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();if(!e.repeat)beginPush('key:'+e.key);}};
 push.onkeyup=e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();releasePush('key:'+e.key);}};
 push.onblur=()=>{if(hold?.startsWith('key:'))cancelPush();};
 push.oncontextmenu=e=>e.preventDefault();
 window.addEventListener('blur',cancelPush);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelPush();});
 async function capture(){const s=session;if(!s||busy||(external.checked&&!externalReady))return;busy=true;const id=crypto.randomUUID();captureId=id;refresh();stopVoice();status.textContent='発話待ち・認識中';callLog('相手の音声認識開始');try{const res=await fetch('/__dnms/voice/control/listen',{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},body:JSON.stringify({capture_id:id,endpoint_detection:true,pc_test:testMode,admin_join:adminJoin.checked&&external.checked&&channel.value==='line',external:external.checked,channel:external.checked?channel.value:'chatroom',route_id:routeIds.get(s)}),signal:s.signal});callLog('音声認識 HTTP',String(res.status));if(!res.ok){const reason=(await res.text()).trim();const details:Record<string,string>={DNMS_CAPTURE_OPEN_FAILED:'録音デバイスを開けません。仮想ケーブルの設定・使用状況を確認',DNMS_CAPTURE_READ_FAILED:'録音データの取得失敗',DNMS_CAPTURE_OVERFLOW:'録音バッファの連続オーバーフロー',DNMS_CAPTURE_FAILED:'録音処理の失敗',DNMS_WHISPER_FAILED:'Whisper認識処理の失敗',DNMS_CAPTURE_TIMEOUT:'録音タイムアウト',DNMS_LISTEN_FAILED:'音声認識処理の失敗'};const diagnostic=Object.hasOwn(details,reason)?reason+' '+details[reason]:'HTTP '+res.status;callLog('音声認識エラー詳細',diagnostic);throw Error('音声認識 '+diagnostic);}const data=await res.json();if(session===s){if(typeof data.text!=='string')throw Error('認識結果が不正です');input.value=external.checked?filterVoiceEcho(data.text):data.text;callLog(input.value.trim()?'音声認識成功':'発話未検出',String(input.value.length)+' 文字');status.textContent='認識完了・確認して送信';if(testMode&&!input.value.trim()&&getRecognizer()){pcBrowserFallback=true;status.textContent='Whisper認識結果が空：ブラウザ音声認識に切替。もう一度押して話してください';callLog('PCテスト認識切替','空の認識結果');}}}catch(e){callLog('音声認識失敗',callErrorKind(e));if(session===s){status.textContent=String(e);if(testMode&&!s.signal.aborted&&getRecognizer()){pcBrowserFallback=true;input.value='';status.textContent='Whisper利用不可：ブラウザ音声認識に切替。もう一度押して話してください';callLog('PCテスト認識切替','ブラウザ音声認識');}if(external.checked&&!s.signal.aborted){externalReady=false;session=undefined;s.abort();stopVoice();status.textContent+='（設定確認後に会話開始を押してください）';callLog('外部通話停止','音声認識失敗・再接続可能');}}}finally{if(captureId===id)captureId=undefined;busy=false;refresh();}}
 listen.onclick=()=>{void capture();};
 async function loop(s:AbortController){await runConversationLoop({active:()=>session===s&&!s.signal.aborted,ready:()=>!busy&&(!external.checked||externalReady),capture:async()=>{await capture();return session===s&&String(status.textContent)==='認識完了・確認して送信';},text:()=>input.value,automatic:()=>handsfree.checked,reply:async()=>{await sendTurn();if(session===s){input.value='';status.textContent='相手の発話待ち';}},wait:()=>new Promise<void>(resolve=>setTimeout(resolve,100))});}
 test.onclick=async()=>{
 if(session||busy)return;
 const Ctor=w.SpeechRecognition??w.webkitSpeechRecognition;
 if(!confirm('PCの物理マイクとローカルWhisperを使用します。開始しますか？'))return;
 external.checked=false;pushMode.checked=true;auto.checked=false;handsfree.checked=false;pcBrowserFallback=false;testMode=true;session=new AbortController();const s=session;busy=true;refresh();try{await usePcOutput(s.signal);}catch(e){if(session===s){session=undefined;testMode=false;s.abort();status.textContent=String(e);}return;}finally{busy=false;refresh();}if(session!==s||s.signal.aborted)return;warmThinking(s);if(pushMode.checked){status.textContent='テスト通話：ボタンを押して発話・無音で自動認識';return;}void monitorAcousticEcho(s.signal).catch(e=>console.warn('[DNMS voice] 音響照合非対応',e));
 const next=()=>{
 if(!testMode||session!==s||s.signal.aborted)return;
 if(!Ctor)return;const r=new Ctor();testRec=r;r.lang='ja-JP';r.continuous=true;r.interimResults=true;
 let heard='',failed=false,acknowledged=false,processed=0;
 r.onresult=e=>{if(session!==s||!testMode)return;const results=Array.from(e.results);const fresh=results.slice(processed);const finals=fresh.filter(v=>v.isFinal);heard=filterVoiceEcho(finals.map(v=>v[0].transcript).join('').trim());const draft=filterVoiceEcho(fresh.map(v=>v[0].transcript).join('').trim());processed+=finals.length;if(isAcousticEcho()&&!draft&&!heard)return;if(draft&&turn&&!turn.signal.aborted){turn.abort();stopVoice();}if(draft)input.value=draft;if(heard){queuedSpeech=[queuedSpeech,heard].filter(Boolean).join(' ');heard='';if(!busy){input.value=queuedSpeech;queuedSpeech='';void sendTurn();}acknowledged=false;return;}clearTimeout(ackTimer);if(!busy&&!acknowledged&&draft.length>=8&&results.some(v=>!v.isFinal)&&'speechSynthesis'in window){ackTimer=setTimeout(()=>{if(session!==s||testRec!==r||acknowledged)return;acknowledged=true;ack=new SpeechSynthesisUtterance('うん');ack.lang='ja-JP';ack.volume=0.35;ack.onend=ack.onerror=()=>{ack=undefined;};markVoiceEcho('うん');speechSynthesis.speak(ack);},650);}};
 r.onerror=e=>{if(e.error!=='no-speech'){failed=true;status.textContent='マイク認識: '+e.error;}};
 r.onend=()=>{clearAck();if(testRec===r)testRec=undefined;if(session!==s||!testMode)return;if(failed){session=undefined;testMode=false;s.abort();refresh();return;}void(async()=>{if(session===s&&testMode)setTimeout(next,150);})();};
 try{status.textContent='テスト通話：マイク待機';r.start();}catch(e){status.textContent=String(e);testMode=false;session=undefined;s.abort();refresh();}
 };next();
 };
 const showPanel=()=>{panel.open=true;panel.scrollIntoView({block:'nearest'});};
 function connectExternal(kind:'x'|'line',manual=false){
  const label=kind==='x'?'X':'LINE';callLog(label+'接続確認ボタン受信');showPanel();
  if(session||busy){const message='既存の通話を終了してから'+label+'通話を開始してください。';status.textContent=message;callLog('外部通話開始を保留','既存セッションあり');return message;}
  external.checked=true;channel.value=kind;pushMode.checked=false;barge.checked=false;auto.checked=!manual;handsfree.checked=!manual;input.value='';
  consent.checked=consent.checked&&confirm('相手は会話内容の履歴・記憶への保存にも同意していますか？ キャンセルなら保存しません。');
  refresh();start.click();return label+'の音声経路を準備中。音声通話欄で進捗を確認してください。';
 }
 window.addEventListener('dnms-x-call-connected',()=>{connectExternal('x');});
 window.addEventListener('pagehide',()=>{if(session)end.click();});
 const output=document.createElement('button');output.type='button';output.textContent='音声出力先設定';
 const outputState=document.createElement('span');outputState.textContent='現在の出力先：確認中';
 let outputGeneration=0;
 const updateOutput=async()=>{const generation=++outputGeneration;let label:string;try{label=await savedVoiceOutput();}catch{label='保存状態を確認できません';}if(generation===outputGeneration)outputState.textContent='現在の出力先：'+label;};
 const selectOutput=async()=>{
  if(session||busy)return '通話終了後に変更してください。';
  busy=true;output.disabled=true;refresh();
  try{const result=await chooseVoiceOutput();status.textContent=result;return result;}
  catch(e){const message=e instanceof Error?e.message:'出力先設定に失敗しました';status.textContent=message;return message;}
  finally{await updateOutput();busy=false;output.disabled=false;refresh();}
 };
 output.onclick=()=>{void selectOutput();};void updateOutput();
 const check=document.createElement('button');check.type='button';check.textContent='音声モデル接続テスト';check.onclick=async()=>{if(session||busy)return;busy=true;refresh();try{const res=await fetch('/__dnms/voice/speak',{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},body:JSON.stringify({text:'こんにちは。',speed:1}),signal:AbortSignal.timeout(195000)});if(!res.ok)throw Error('音声モデル接続 HTTP '+res.status);const data=await res.blob();status.textContent='音声合成成功: '+data.size+' bytes';}catch(e){status.textContent=String(e);}finally{busy=false;refresh();}};
 const hearNao=document.createElement('button');hearNao.type='button';hearNao.textContent='🔊 奈央の声を聞く（PCスピーカー）';hearNao.style.cssText='display:block;width:100%;min-height:64px;margin:12px 0;padding:16px;font-size:20px;font-weight:bold;background:#15803d;color:white;border:1px solid #166534;border-radius:12px;';
 const hearState=document.createElement('div');hearState.setAttribute('role','status');hearState.textContent='ノートPCの音声モデルからテスト音声を再生します。';
 hearNao.onclick=async()=>{if(session||busy){hearState.textContent='通話を終了してから試してください。';return;}busy=true;hearNao.disabled=true;refresh();const controller=new AbortController();try{hearState.textContent='奈央の音声を生成中…';await usePcOutput(controller.signal);const clip=await prepareVoice('こんにちは、奈央だよ。私の声、聞こえてる？',token,1,'Neutral',controller.signal);hearState.textContent='奈央の声を再生中…';await playPreparedVoice(clip,controller.signal);hearState.textContent='再生完了。聞こえない場合はPCの音量を確認してください。';}catch(e){hearState.textContent='音声再生失敗：'+String(e)+'。PCの音声サーバーを確認してください。';}finally{controller.abort();busy=false;hearNao.disabled=false;refresh();}};
 const logs=document.createElement('details');logs.open=true;const logTitle=document.createElement('summary');logTitle.textContent='通話診断ログ（会話本文なし）';
 const logArea=document.createElement('textarea');logArea.readOnly=true;logArea.rows=7;logArea.style.cssText='width:100%;font:12px monospace;white-space:pre;';logArea.value=callLogText()||'診断イベント待機中（通話開始・接続テストで更新）';
 onCallLog(()=>{logArea.value=callLogText();logArea.scrollTop=logArea.scrollHeight;});
 const copyLog=document.createElement('button');copyLog.type='button';copyLog.textContent='ログをコピー';copyLog.onclick=()=>{void navigator.clipboard.writeText(logArea.value).catch(()=>{logArea.focus();logArea.select();});};
 logs.append(logTitle,logArea,copyLog);
 const authBox=document.createElement('div');authBox.style.cssText='border:2px solid #2563eb;border-radius:12px;padding:16px;margin:12px 0;';
 const authTitle=document.createElement('h3');authTitle.textContent='X・LINE電話の本人確認（管理者側）';
 const authHelp=document.createElement('p');authHelp.textContent='管理者キーはPC側で自動認証します。通話開始後、相手がDNMSで発行した6桁の番号を通話音声から確認します。テキスト入力も利用できます。';
 const codeLabel=document.createElement('label');codeLabel.textContent='通話相手の6桁の認証番号';
 const codeInput=document.createElement('input');codeInput.type='text';codeInput.inputMode='numeric';codeInput.autocomplete='off';codeInput.maxLength=32;codeInput.placeholder='123456';codeInput.style.cssText='display:block;width:100%;box-sizing:border-box;padding:14px;font-size:26px;letter-spacing:6px;margin:8px 0;';codeLabel.append(codeInput);
 authBox.append(authTitle,authHelp,codeLabel,submitCode,listenCode,authState);
 panel.append(title,test,check,consentLabel,pushLabel,autoLabel,handsfreeLabel,bargeLabel,externalLabel,oneCableLabel,adminJoinLabel,channel,output,outputState,authBox,start,end,interrupt,listen,input,push,send,status);host.before(hearNao,hearState,logs,panel);refresh();
 const activeLine=()=>!!session&&external.checked&&channel.value==='line';
 const manualReady=()=>activeLine()&&externalReady&&!auto.checked&&!handsfree.checked&&!busy;
 return {
  connect:(manual:boolean)=>connectExternal('line',manual),
  async check(){
   showPanel();
   if(session||busy)return '既存の通話を終了してから接続テストしてください。';
   busy=true;refresh();status.textContent='LINE接続テスト中';callLog('LINE接続テスト開始');
   try{
    if(oneCable.checked){await checkCableOutput();await routeRequest('route-check',{});}else if(!await hasVoiceOutput())throw Error('仮想音声出力先を設定してください。');
    const controller=new AbortController();
    if(!oneCable.checked){const res=await fetch('/__dnms/voice/control/external-check',{method:'POST',headers:{'Content-Type':'application/json','x-dnms-voice':'1'},body:JSON.stringify({channel:'line'}),signal:AbortSignal.timeout(60000)});
    if(!res.ok)throw Error('外部音声認識 HTTP '+res.status+': '+(await res.text()).slice(0,300));}
    await prepareVoice('こんにちは。',token,1,'Neutral',controller.signal);
    status.textContent='LINE音声経路の検査成功（発信・録音・再生なし）。LINEアプリ側の接続は手動確認してください。';callLog('LINE接続テスト成功');
   }catch(e){status.textContent=String(e);callLog('LINE接続テスト失敗',callErrorKind(e));}
   finally{busy=false;refresh();}
   return status.textContent||'接続テスト終了';
  },
  output(){showPanel();return selectOutput();},
  listen(){showPanel();if(!activeLine())return 'LINEとの通話接続後に会話開始を押してください。';if(!manualReady())return '音声経路の準備中、自動連続会話中、または録音・返答中です。手動モードは通話開始前に選択してください。';listen.click();return '相手の発話認識を開始しました。音声通話欄で確認してください。';},
  send(){showPanel();if(!manualReady())return 'LINEの手動通話が待機状態のときに送信できます。';if(!input.value.trim()){input.focus();return '発話欄に文字を入力するか、相手の発話を認識してください。';}send.click();return '発話を送信しました。奈央の返答を待っています。';},
  end(){showPanel();if(!activeLine())return 'LINEの通話セッションは開始されていません。';end.click();return '奈央のLINE通話を終了しました。LINEアプリ側でも通話を終了してください。';},
  show(){showPanel();if(activeLine()&&!busy)input.focus();return '音声通話欄を表示しました。';}
 };
}
