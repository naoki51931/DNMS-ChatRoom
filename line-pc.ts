import {registrationInvitation} from './line-share.ts';
export type LineVoiceControls={
 connect:(manual:boolean)=>string;
 check:()=>Promise<string>;
 output:()=>Promise<string>;
 listen:()=>string;
 send:()=>string;
 end:()=>string;
 show:()=>string;
};
export function mountLinePC(host:HTMLElement,voice:LineVoiceControls){
 const panel=document.createElement('details');panel.className='chat-attachment';
 const title=document.createElement('summary');title.textContent='LINE（PC）';
 const status=document.createElement('div');status.setAttribute('role','status');status.textContent='待機中';
 const log=document.createElement('div');log.className='chat-attachment';log.hidden=true;log.style.cssText='padding:8px;border:1px solid #64748b;border-radius:12px;margin:6px 0;max-height:150px;overflow:auto;font-size:12px';
 const heading=document.createElement('strong');heading.textContent='LINE PC操作ログ';const entries=document.createElement('div');log.append(heading,entries);
 const select=()=>window.dispatchEvent(new CustomEvent('dnms-operation-log-select',{detail:'line-pc'}));
 window.addEventListener('dnms-operation-log-select',e=>{log.hidden=(e as CustomEvent<string>).detail!=='line-pc';});
 const report=(message:string)=>{status.textContent=message;const line=document.createElement('div');line.textContent=new Date().toLocaleTimeString('ja-JP')+' '+message;entries.append(line);while(entries.children.length>20)entries.firstElementChild?.remove();log.scrollTop=log.scrollHeight;};
 const button=(label:string,action:()=>void)=>{const b=document.createElement('button');b.type='button';b.textContent=label;if(/会話開始|発話を認識|発話送信/.test(label)){b.style.backgroundColor='#15803d';b.style.color='#fff';b.style.borderColor='#166534';}b.onclick=()=>{select();action();};panel.append(b);return b;};
 panel.append(title);
 panel.addEventListener('toggle',()=>{if(panel.open)select();});
 button('LINE（PC）を操作対象にする',()=>report('LINE PCを選択しました。'));
 const shareText=registrationInvitation;
 const shareField=document.createElement('textarea');shareField.value=shareText;shareField.readOnly=true;shareField.hidden=true;shareField.rows=4;
 shareField.setAttribute('aria-label','LINEに貼り付ける登録案内');
 const share=button('LINEでDNMS奈央の登録リンクを共有',()=>{
  if(share.disabled)return;
  share.disabled=true;shareField.hidden=false;
  // Clipboard access must be requested during the user's click.
  const copy=(async()=>{
   if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable');
   await navigator.clipboard.writeText(shareText);
  })();
  const opening=fetch('/__dnms/line/pc/open',{method:'POST',headers:{'x-dnms-line-pc':'1'},signal:AbortSignal.timeout(15000)});
  void Promise.allSettled([copy,opening]).then(([copied,opened])=>{
   const copiedOk=copied.status==='fulfilled';
   const openedOk=opened.status==='fulfilled'&&opened.value.ok;
   if(!copiedOk){shareField.focus();shareField.select();}
   report((copiedOk?'案内文をコピーしました。':'案内文を選択しました。Ctrl+Cでコピーしてください。')+
    (openedOk?' LINEを開き、相手を選んで貼り付けてください。':' LINEを手動で開き、相手を選んで貼り付けてください。'));
  }).finally(()=>{share.disabled=false;});
 });
 panel.append(shareField);
 const note=document.createElement('p');note.textContent='PC版LINEで相手を選び、音声通話を発信・応答してください。LINEの通話設定で仮想マイクとスピーカーを指定し、接続後に本人確認を行い、認証成功後に奈央の会話を開始します。';panel.append(note);
 const launch=button('LINE（PC）を開く・手動発信',()=>{
  if(launch.disabled)return;launch.disabled=true;report('LINEを開いています…');
  void fetch('/__dnms/line/pc/open',{method:'POST',headers:{'x-dnms-line-pc':'1'},signal:AbortSignal.timeout(15000)}).then(async res=>{
   if(!res.ok)throw Error('LINE起動 HTTP '+res.status);
   report('LINEの起動を要求しました。LINE画面で相手を確認して発信・応答してください。');
  }).catch(()=>report('LINEの起動を確認できません。WindowsのスタートメニューからLINEを開いてください。')).finally(()=>{launch.disabled=false;});
 });
 launch.style.backgroundColor='#15803d';launch.style.color='#ffffff';launch.style.borderColor='#166534';
 const output=button('LINE音声出力先設定',()=>{
  if(output.disabled)return;output.disabled=true;report('音声出力先を確認中…');
  void voice.output().then(report,e=>report(String(e))).finally(()=>{output.disabled=false;});
 });
 const check=button('LINE接続テスト（発信・録音なし）',()=>{
  if(check.disabled)return;check.disabled=true;report('音声出力・音声合成・相手側入力の接続を確認中…');
  void voice.check().then(report,e=>report(String(e))).finally(()=>{check.disabled=false;});
 });
 const manual=document.createElement('input');manual.type='checkbox';const manualLabel=document.createElement('label');manualLabel.append(manual,document.createTextNode(' 手動発話（OFFなら自動連続会話）'));panel.append(manualLabel);
 const authNote=document.createElement('p');authNote.textContent='本人確認：DNMSの料金プラン画面でGoogleログインしてください。認証が完了するまで通常会話は開始されません。現在、LINEの自動認証・自動切断には対応していません。';panel.append(authNote);
 button('LINE接続済み・本人確認開始',()=>{
  if(!confirm('PC版LINEで通話相手を確認しましたか？ 相手がAIとの通話に同意し、DNMSの本人確認を行える場合のみ続けてください。'))return;
  report(voice.connect(manual.checked));
 });
 button('LINE相手の発話を認識（手動）',()=>report(voice.listen()));
 button('LINE発話送信・奈央が返答（手動）',()=>report(voice.send()));
 button('LINE通話の発話欄・診断ログを表示',()=>report(voice.show()));
 button('LINE通話終了（奈央）',()=>report(voice.end()));
 const billingLink=document.createElement('a');billingLink.href='#billing';billingLink.textContent='料金プラン・アップグレード';billingLink.style.cssText='display:block;margin:8px 0;text-decoration:underline';billingLink.onclick=e=>{e.preventDefault();window.dispatchEvent(new Event('dnms-open-billing'));};panel.append(billingLink);
 panel.append(status);host.before(log);host.before(panel);
}
