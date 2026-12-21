import {xCallTarget,parseXCallCommand} from './x-call-extension/target.js';
import {readXCallHistory,rememberXCall,forgetXCall,filterXContacts} from './x-call-history.ts';
const extensionId='bopkfkhknimfeaggdbncjgpiibkcfggg';
type Runtime={sendMessage:(id:string,message:unknown,callback:(response?:{status?:string;version?:string;reason?:string;contact?:{target?:string;name?:string;handle?:string;avatar?:string}})=>void)=>void;lastError?:{message?:string}};
export function mountXOutgoing(panel:HTMLElement,form:HTMLElement,field:HTMLInputElement,status:HTMLElement,selectLog:()=>void){
 const target=document.createElement('input');target.placeholder='相手のX DM URL（空欄なら開いているXチャット）';target.setAttribute('aria-label','X通話相手');target.autocomplete='off';
 const dial=document.createElement('button');dial.type='button';dial.textContent='📞 X音声通話を発信';dial.style.backgroundColor='#15803d';dial.style.color='#ffffff';dial.style.borderColor='#166534';
 const manual=document.createElement('button');manual.type='button';manual.textContent='Xで相手を開く（手動発信）';
 const connected=document.createElement('button');connected.type='button';connected.textContent='X接続済み・奈央の会話開始';connected.style.backgroundColor='#15803d';connected.style.color='#ffffff';connected.style.borderColor='#166534';
 const diagnose=document.createElement('button');diagnose.type='button';diagnose.textContent='拡張機能接続テスト（発信しない）';
 const hint=document.createElement('p');hint.textContent='Xで相手のチャットを開いてから、宛先を空欄のまま発信できます（Xチャットタブは1つにしてください）。接続後に会話開始を押してください。';
 const picker=document.createElement('div');picker.style.cssText='position:relative;min-width:0;width:100%';
 target.style.width='100%';target.style.boxSizing='border-box';target.setAttribute('aria-expanded','false');target.setAttribute('aria-controls','x-call-history');
 const menu=document.createElement('div');menu.id='x-call-history';menu.hidden=true;menu.style.cssText='margin-top:4px;max-height:320px;overflow:auto;background:#20252e;color:#f1f5f9;border:1px solid #64748b;border-radius:10px;box-shadow:0 6px 18px #0005;padding:4px';
 const closeHistory=()=>{menu.hidden=true;target.setAttribute('aria-expanded','false');};
 function showHistory(query=''){
  const entries=filterXContacts(readXCallHistory(),query);menu.replaceChildren();
  if(!entries.length){const empty=document.createElement('div');empty.textContent=query?'一致する発信履歴がありません':'発信履歴はまだありません';empty.style.padding='10px';menu.append(empty);}
  for(const contact of entries){
   const row=document.createElement('div');row.style.cssText='display:flex;align-items:center;gap:5px;margin:3px 0';
   const choose=document.createElement('button');choose.type='button';choose.style.cssText='display:flex;align-items:center;text-align:left;gap:10px;flex:1;min-width:0;padding:8px;background:transparent;color:inherit;border:1px solid #64748b;border-radius:8px';
   const avatar=document.createElement('span');avatar.style.cssText='width:40px;height:40px;flex:0 0 40px;position:relative;display:grid;place-items:center;border-radius:50%;background:#475569;overflow:hidden';avatar.textContent=(contact.name||contact.handle.replace('@','')||'X').slice(0,1);
   if(contact.avatar){const img=document.createElement('img');img.alt='';img.referrerPolicy='no-referrer';img.loading='lazy';img.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:cover';img.onerror=()=>img.remove();avatar.append(img);img.src=contact.avatar;}
   const info=document.createElement('span');info.style.cssText='min-width:0;overflow-wrap:anywhere;flex:1';
   const name=document.createElement('strong');name.textContent=contact.name||contact.handle||'X DM '+contact.target.split('/').at(-1);
   const detail=document.createElement('small');detail.style.cssText='display:block;opacity:.8';detail.textContent=[contact.handle&&contact.handle!==name.textContent?contact.handle:'',new Date(contact.at).toLocaleString('ja-JP'),contact.target.startsWith('@')?'手動発信':''].filter(Boolean).join(' · ');info.append(name,detail);choose.append(avatar,info);
   choose.onclick=()=>{target.value=contact.target;target.focus();closeHistory();};
   const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.title='この発信履歴を削除';remove.setAttribute('aria-label',name.textContent+' の履歴を削除');remove.onclick=()=>{if(forgetXCall(contact.target))showHistory();else status.textContent='発信履歴を削除できませんでした。';};
   row.append(choose,remove);menu.append(row);
  }
  menu.hidden=false;target.setAttribute('aria-expanded','true');
 }
 target.onfocus=()=>showHistory();target.onclick=()=>{if(menu.hidden)showHistory();};target.oninput=()=>showHistory(target.value);
 picker.addEventListener('focusout',e=>{if(!picker.contains(e.relatedTarget as Node|null))closeHistory();});
 picker.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();target.focus();closeHistory();}else if(e.key==='ArrowDown'&&e.target===target){e.preventDefault();if(menu.hidden)showHistory();menu.querySelector('button')?.focus();}});
 document.addEventListener('pointerdown',e=>{if(!picker.contains(e.target as Node))closeHistory();});
 picker.append(target,menu);
 let busy=false,confirmedPeer='',confirmedContact:{target?:string;name?:string;handle?:string;avatar?:string}|undefined;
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
  confirmedPeer=t.kind==='dm'?t.url:t.label;confirmedContact=undefined;window.open(t.url,'_blank','noopener,noreferrer');status.textContent='Xで宛先とアカウントを確認し、音声通話を発信してください。接続後に会話開始を押してください。';
 }
 manual.onclick=()=>{selectLog();openManual();};
 function requestCall(){
  selectLog();closeHistory();if(busy)return;const t=getTarget(),current=!target.value.trim();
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
    case 'clicked':{
     const c=response.contact;
     confirmedPeer=t?.url||c?.target||'';confirmedContact=c;
     // Use the explicit DM target if available; current-tab calls need a confirmed identity from X.
     const saved=rememberXCall({target:t?.url||c?.target,name:c?.name,handle:c?.handle,avatar:c?.avatar,at:Date.now()});
     status.textContent='Xの音声通話ボタンを操作しました。相手が出たことを確認し、会話開始を押してください。'+(saved?'（発信履歴に保存）':'（宛先不明または保存不可）');break;
    }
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
 const connectedState=document.createElement('p');connectedState.setAttribute('role','status');
 const reportConnected=(message:string)=>{connectedState.textContent=message;status.textContent=message;};
 connected.onclick=()=>{if(busy){reportConnected('X発信処理中です。完了後に押してください。');return;}reportConnected('X接続確認を開始します。');if(!confirm('Xの音声通話は接続済みで、相手はAIとの通話に同意していますか？')){reportConnected('会話開始をキャンセルしました。');return;}const t=getTarget();const peer=confirmedPeer||(t?.kind==='dm'?t.url:t?.label);const saved=peer?rememberXCall({...confirmedContact,target:peer,at:Date.now()}):false;reportConnected('奈央の会話開始を要求しました。音声通話欄で本人確認と進捗を確認してください。'+(saved?'（発信履歴に保存）':'（宛先不明または履歴保存不可）'));window.dispatchEvent(new CustomEvent('dnms-x-call-connected'));};
 panel.append(picker,diagnose,dial,manual,connected,connectedState,hint);
 const billingLink=document.createElement('a');billingLink.href='#billing';billingLink.textContent='料金プラン・アップグレード';billingLink.style.cssText='display:block;margin:8px 0;text-decoration:underline';billingLink.onclick=e=>{e.preventDefault();window.dispatchEvent(new Event('dnms-open-billing'));};panel.append(billingLink);
 
 window.addEventListener('submit',e=>{
  if(e.target!==form)return;const command=parseXCallCommand(field.value);
  if(!command)return;e.preventDefault();e.stopImmediatePropagation();panel.setAttribute('open','');panel.scrollIntoView({block:'nearest'});
  target.value=command.target;
  field.value='';requestCall();
 },true);
}
