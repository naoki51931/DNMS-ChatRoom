const api='https://dnms-voucher.nagineco.workers.dev/billing/account';
export function mountCallCode(host:HTMLElement){
 const panel=document.createElement('details'),title=document.createElement('summary');title.textContent='X・LINE通話の本人確認番号';
 const status=document.createElement('p');panel.append(title);
 for(const channel of ['x','line']){
 const b=document.createElement('button');b.type='button';b.textContent=channel.toUpperCase()+' 6桁番号発行';
 b.onclick=async()=>{b.disabled=true;try{const token=sessionStorage.getItem('dnms.billing.session');if(!token)throw Error('料金プランからGoogleログインしてください');const r=await fetch(api+'/call-code',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({channel})});if(!r.ok)throw Error('番号発行不可 HTTP '+r.status);const d=await r.json();status.textContent='認証番号 '+d.code+'（5分間・1回限り）。通話相手の奈央の管理者にのみ伝えてください。';}catch(e){status.textContent=String(e);}finally{b.disabled=false;}};panel.append(b);
 }panel.append(status);host.before(panel);
}
type Lease={lease:string;until:number;remaining:number;level:string};
export class CallAuthError extends Error {
 readonly reason:string; readonly uncertain:boolean;
 constructor(reason:string,message:string,uncertain=false){super(message);this.name='CallAuthError';this.reason=reason;this.uncertain=uncertain;}
}
export function normalizeCallCode(value:string){return value.normalize('NFKC').trim();}
export async function callLease(channel:string,body:{code:string}|{lease:string},signal:AbortSignal,onStatus?:(status:number)=>void):Promise<Lease>{
 if(!['http://127.0.0.1:5173','http://localhost:5173'].includes(location.origin))throw new CallAuthError('local_only','管理者通話はローカルPC専用です');
 let r:Response;
 try{
  r=await fetch('/__dnms/call'+('code'in body?'/call-admit':'/call-renew'),{method:'POST',redirect:'error',mode:'same-origin',headers:{'X-DNMS-Call':'1','Content-Type':'application/json'},body:JSON.stringify({channel,...body}),signal:AbortSignal.any([signal,AbortSignal.timeout(35000)])});
 }catch{
  throw new CallAuthError('communication','認証サーバーとの通信に失敗しました。結果が不明なため、新しい番号を発行してください。',true);
 }
 onStatus?.(r.status);
 let data:any;
 try{data=await r.json();}catch{throw new CallAuthError('response','認証結果を確認できません。新しい番号を発行してください。',true);}
 if(!r.ok){
  const errors:Record<string,string>={invalid_code:'認証番号不正または対象チャネルが違います。',code_expired:'認証番号期限切れ。新しい番号を発行してください。',code_used:'認証番号使用済み。新しい番号を発行してください。',billing_unavailable:'課金・利用時間確認エラー。',operator_rejected:'管理者キーのサーバー検証に失敗しました。',operator_unavailable:'管理者キー設定エラー。同じWindowsユーザーで起動してください。'};
  const reason=typeof data?.error==='string'?data.error:'';
  if(r.status===503&&!reason)throw new CallAuthError('operator_unavailable','管理者専用通話認証キーが未設定または復号できません。同じWindowsユーザーで start-all.ps1 を起動してください。');
  if(Object.hasOwn(errors,reason))throw new CallAuthError(reason,errors[reason]);
  if(r.status===402)throw new CallAuthError('billing','課金・利用時間確認エラーまたは通話枠終了。');
  if(r.status===429)throw new CallAuthError('rate_limit','認証回数制限です。時間を置いて新しい番号を発行してください。');
  if(r.status===403)throw new CallAuthError('forbidden','管理者認証または通話認証が拒否されました。');
  throw new CallAuthError('server','認証サーバー通信エラー HTTP '+r.status+'。結果が不明なため、新しい番号を発行してください。',true);
 }
 const d=data;
 if(!d||typeof d.lease!=='string'||!d.lease.trim()||!Number.isFinite(d.until)||d.until<=Date.now()||d.until>Date.now()+65000||!Number.isSafeInteger(d.remaining)||d.remaining<=0||!Object.hasOwn({free:300,basic:1800,standard:7200,premium:18000,business:90000},d.level)||d.remaining>({free:300,basic:1800,standard:7200,premium:18000,business:90000} as Record<string,number>)[d.level]||('lease'in body&&d.lease!==body.lease))throw new CallAuthError('response','認証結果を確認できません。新しい番号を発行してください。',true);
 return d;
}

/** Accept one six-digit utterance only. Never log the transcript or the code. */
export function parseSpokenCallCode(text:string):string|undefined{
 if(typeof text!=='string'||text.length>100)return;
 let rest=text.normalize('NFKC').trim()
  .replace(/^(?:認証番号|番号)(?:は|が)?[、,:：\s]*/,'')
  .replace(/(?:です|だよ)?[。.!！、,\s]*$/,'')
  .replace(/[\s、,・-]/g,'');
 const words:Record<string,string>={'ゼロ':'0','ぜろ':'0','れい':'0','レイ':'0','まる':'0','〇':'0','零':'0','いち':'1','一':'1','に':'2','二':'2','さん':'3','三':'3','よん':'4','し':'4','四':'4','ご':'5','五':'5','ろく':'6','六':'6','なな':'7','しち':'7','七':'7','はち':'8','八':'8','きゅう':'9','く':'9','九':'9'};
 const keys=Object.keys(words).sort((a,b)=>b.length-a.length);
 let code='';
 while(rest&&code.length<6){
  if(/^[0-9]/.test(rest)){code+=rest[0];rest=rest.slice(1);continue;}
  const word=keys.find(k=>rest.startsWith(k));if(!word)return;
  code+=words[word];rest=rest.slice(word.length);
 }
 return !rest&&code.length===6?code:undefined;
}
