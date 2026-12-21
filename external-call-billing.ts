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
export async function callLease(channel:string,body:{code:string}|{lease:string},signal:AbortSignal):Promise<Lease>{
 if(!['http://127.0.0.1:5173','http://localhost:5173'].includes(location.origin))throw Error('管理者通話はローカルPC専用です');
 const r=await fetch('/__dnms/call'+('code'in body?'/call-admit':'/call-renew'),{method:'POST',redirect:'error',mode:'same-origin',headers:{'X-DNMS-Call':'1','Content-Type':'application/json'},body:JSON.stringify({channel,...body}),signal});
 if(r.status===503)throw Error('管理者専用通話認証キーが未設定または復号できません。同じWindowsユーザーで start-all.ps1 の設定を確認してください。');
 if(!r.ok)throw Error('通話認証・利用枠確認失敗 HTTP '+r.status);
 const d=await r.json();if(typeof d.lease!=='string'||!d.lease.trim()||!Number.isFinite(d.until)||d.until<=Date.now()||d.until>Date.now()+65000||!Number.isSafeInteger(d.remaining)||d.remaining<=0||!Object.hasOwn({free:300,basic:1800,standard:7200,premium:18000,business:90000},d.level)||d.remaining>({free:300,basic:1800,standard:7200,premium:18000,business:90000} as Record<string,number>)[d.level]||('lease'in body&&d.lease!==body.lease))throw Error('通話許可応答不正');return d;
}
