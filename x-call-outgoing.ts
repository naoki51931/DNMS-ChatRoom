import {xCallTarget,parseXCallCommand} from './x-call-extension/target.js';
const extensionId='bopkfkhknimfeaggdbncjgpiibkcfggg';
type Runtime={sendMessage:(id:string,message:unknown,callback:(response?:{status?:string;version?:string;reason?:string})=>void)=>void;lastError?:{message?:string}};
export function mountXOutgoing(panel:HTMLElement,form:HTMLElement,field:HTMLInputElement,status:HTMLElement,selectLog:()=>void){
 const target=document.createElement('input');target.placeholder='相手のX DM URL（空欄なら開いているXチャット）';target.setAttribute('aria-label','X通話相手');target.autocomplete='off';
 const dial=document.createElement('button');dial.type='button';dial.textContent='📞 X音声通話を発信';
 const manual=document.createElement('button');manual.type='button';manual.textContent='Xで相手を開く（手動発信）';
 const connected=document.createElement('button');connected.type='button';connected.textContent='X接続済み・奈央の会話開始';
 const diagnose=document.createElement('button');diagnose.type='button';diagnose.textContent='拡張機能接続テスト（発信しない）';
 const hint=document.createElement('p');hint.textContent='Xで相手のチャットを開いてから、宛先を空欄のまま発信できます（Xチャットタブは1つにしてください）。接続後に会話開始を押してください。';
 let busy=false;
 const getTarget=()=>xCallTarget(target.value);
 const getRuntime=()=>(window as unknown as {chrome?:{runtime?:Runtime}}).chrome?.runtime;
 const connectionError=(error?:string)=>'拡張機能との通信失敗：'+(error||'応答なし')+'。Chromeの拡張機能を再読み込みし、ChatRoomを更新してください。';
 diagnose.onclick=()=>{
  selectLog();
  if(!['http://127.0.0.1:5173','http://localhost:5173'].includes(location.origin)){status.textContent='接続先URLが異なります。http://127.0.0.1:5173/ を開いてください。';return;}
  const runtime=getRuntime();
  if(!runtime?.sendMessage){status.textContent='Chrome拡張機能の通信APIがありません。拡張機能をONにしてChatRoomを再読み込みしてください。';return;}
  diagnose.disabled=true;status.textContent='拡張機能の接続を確認中…';
  let done=false;const finish=(message:string)=>{if(done)return;done=true;clearTimeout(timer);diagnose.disabled=false;status.textContent=message;};
  const timer=setTimeout(()=>finish(connectionError('5秒で応答なし')),5000);
  try{runtime.sendMessage(extensionId,{action:'dnms-x-call-ping'},response=>{
   const error=runtime.lastError?.message;
   if(error)finish(connectionError(error));
   else if(response?.status==='ready')finish('拡張機能接続成功：v'+String(response.version??'不明')+'（発信していません）');
   else finish('拡張機能が旧版または応答不正です。拡張機能とChatRoomを再読み込みしてください。');
  });}catch(e){finish(connectionError(String(e)));}
 };
 function openManual(){
  const t=getTarget();if(!t){status.textContent='相手のDM URLまたは @アカウントを入力してください';return;}
  window.open(t.url,'_blank','noopener,noreferrer');status.textContent='Xで宛先とアカウントを確認し、音声通話を発信してください。接続後に会話開始を押してください。';
 }
 manual.onclick=()=>{selectLog();openManual();};
 function requestCall(){
  selectLog();if(busy)return;const t=getTarget(),current=!target.value.trim();
  if(!t&&!current){status.textContent='指定されたDM URLに対応していません。Xで相手のチャットを開き、宛先を空欄にして発信してください。';target.focus();return;}
  if(t?.kind==='profile'){openManual();return;}
  if(!confirm((current?'開いているXチャット':('Xの '+t?.url))+' にAI音声通話を発信しますか？ 相手にAIであることを明示し、会話・記憶利用の同意を得てください。'))return;
  const runtime=getRuntime();
  if(!runtime?.sendMessage){status.textContent='拡張機能が未設定です。Xで相手を開くボタンで手動発信できます。';return;}
  busy=true;dial.disabled=true;status.textContent='X通話画面を準備中…';
  let expired=false;const timer=setTimeout(()=>{expired=true;busy=false;dial.disabled=false;status.textContent='Xの応答待ちタイムアウト。発信済みかX側を確認してください。自動再試行しません。';},90000);
  try{runtime.sendMessage(extensionId,{action:'dnms-x-audio-call',url:t?.url,current},response=>{
   clearTimeout(timer);if(expired){void runtime.lastError;return;}busy=false;dial.disabled=false;
   if(runtime.lastError){status.textContent='X拡張機能との通信失敗：'+(runtime.lastError.message??'詳細なし')+'。発信済みかX側で確認してください。自動再試行しません。';return;}
   switch(response?.status){
    case 'clicked':status.textContent='Xの音声通話ボタンを操作しました。相手が出たことを確認し、会話開始を押してください。';break;
    case 'manual':status.textContent=response.reason==='changed-page'?'Xが別の画面に移動しました。相手のチャットを開いて宛先を空欄にし、再度発信してください。':'音声通話ボタンを特定できません。Xの電話アイコンを開いて音声通話を手動で選択してください。';break;
    case 'no-chat-tab':status.textContent='Xで相手のチャットを先に開いてください。';break;
    case 'multiple-tabs':status.textContent='Xチャットのタブが複数あります。通話相手のタブだけを残してください。';break;
    case 'invalid':status.textContent='DM URLを認識できません。宛先を空欄にし、相手のチャットを開いて発信してください。';break;
    case 'cancelled':status.textContent='発信をキャンセルしました。';break;
    case 'busy':status.textContent='別のX発信処理中です。';break;
    default:status.textContent='発信結果不明。X側を確認してください。自動再試行しません。';
   }
  });}catch{clearTimeout(timer);busy=false;dial.disabled=false;status.textContent='X拡張機能との接続に失敗しました。X側を確認してください。';}
 }
 dial.onclick=requestCall;
 connected.onclick=()=>{if(busy)return;if(!confirm('Xの音声通話は接続済みで、相手はAIとの通話に同意していますか？'))return;window.dispatchEvent(new Event('dnms-x-call-connected'));};
 panel.append(target,diagnose,dial,manual,connected,hint);
 window.addEventListener('submit',e=>{
  if(e.target!==form)return;const command=parseXCallCommand(field.value);
  if(!command)return;e.preventDefault();e.stopImmediatePropagation();panel.setAttribute('open','');panel.scrollIntoView({block:'nearest'});
  target.value=command.target;
  field.value='';requestCall();
 },true);
}
