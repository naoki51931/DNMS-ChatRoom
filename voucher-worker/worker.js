export default {async fetch(req,env){
 const route=new URL(req.url).pathname;
 if(['/auth/start','/auth/callback','/auth/poll','/notifications'].includes(route))return env.VOUCHERS.get(env.VOUCHERS.idFromName('notifications')).fetch(req);
 const origin=req.headers.get('Origin');
 if(origin!==env.ALLOWED_ORIGIN)return new Response('Forbidden',{status:403});
 const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Content-Type':'application/json'};
 if(req.method==='OPTIONS')return new Response(null,{headers});
 if(req.method!=='POST')return new Response('Method not allowed',{status:405,headers});
 const path=new URL(req.url).pathname;
 if(path==='/issue'&&(!env.ADMIN_PASSWORD||req.headers.get('CF-Connecting-IP')!==env.ISSUER_IP||req.headers.get('Authorization')!=='Bearer '+env.ADMIN_PASSWORD))return new Response(JSON.stringify({error:'発行権限なし'}),{status:403,headers});
 if(path==='/test-issue'&&(!env.TEST_TOKEN||req.headers.get('Authorization')!=='Bearer '+env.TEST_TOKEN))return new Response(JSON.stringify({error:'テスト認証失敗'}),{status:403,headers});
 if(!['/issue','/test-issue','/chat','/billing/usage'].includes(path))return new Response('Not found',{status:404,headers});
 const result=await env.VOUCHERS.get(env.VOUCHERS.idFromName('global')).fetch(req);
 return new Response(result.body,{status:result.status,headers});
}};
export class VoucherStore{
 constructor(ctx,env){this.ctx=ctx;this.env=env;}
 async fetch(req){
 const json=(v,status=200)=>Response.json(v,{status});
 const path=new URL(req.url).pathname;
 if(['/auth/start','/auth/callback','/auth/poll','/notifications'].includes(path))return notification(req,this.ctx.storage,this.env);
 if(path==='/issue'||path==='/test-issue'){
 const test=path==='/test-issue',expiresIn=test?300:86400;const code='free-ticket-'+crypto.randomUUID();await this.ctx.storage.put('voucher:'+code,{expires:Date.now()+expiresIn*1000,test});return json({code,expiresIn});
 }
 const raw=await req.text();if(raw.length>100000)return json({error:'入力上限'},413);
 let d;try{d=JSON.parse(raw);}catch{return json({error:'Invalid JSON'},400);}
 const code=req.headers.get('Authorization')?.replace(/^Bearer /,'')||'';
 const voucher=await this.ctx.storage.transaction(async tx=>{const k='voucher:'+code;const v=await tx.get(k);if(v?.test&&v.expires>Date.now())await tx.delete(k);return v;});
 if(!voucher||voucher.expires<Date.now())return json({error:'無料券が無効または期限切れ'},403);
 const usageKey='billing:usage:'+await digest(code);
 if(path==='/billing/usage'){const usage=await this.ctx.storage.get(usageKey)||{usd:0,uncertain:false};return json({usedUsd:usage.usd,limitUsd:2,blocked:usage.usd>=2||!!usage.uncertain});}
 if(!this.env.OPENROUTER_KEY)return json({error:'サーバーキー未設定'},503);
 if(!Array.isArray(d.messages)||d.messages.length>30||d.messages.some(m=>!['system','user','assistant'].includes(m.role)||typeof m.content!=='string'))return json({error:'無料券はテキストのみ対応'},400);
 const model=typeof d.model==='string'?d.model.trim():'openrouter/free';if(!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.:-]+$/.test(model)||model.length>200)return json({error:'無効なモデルID'},400);
 const day=new Date().toISOString().slice(0,10);
 const count=await this.ctx.storage.transaction(async tx=>{const k='count:'+day;const n=await tx.get(k)||0;if(n>=100)return -1;await tx.put(k,n+1);return n+1;});
 if(count<0)return json({error:'本日の無料利用回数上限'},429);
 const admitted=await this.ctx.storage.transaction(async tx=>{const usage=await tx.get(usageKey)||{usd:0,uncertain:false};if(usage.usd>=2||usage.uncertain)return false;await tx.put(usageKey,{...usage,uncertain:true});return true;});
 if(!admitted)return json({error:{message:'無料利用枠の上限または利用額確認待ち',code:'DNMS_BILLING_LIMIT'}},402);
 const response=await fetch('https://openrouter.ai/api/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+this.env.OPENROUTER_KEY,'Content-Type':'application/json'},body:JSON.stringify({model,messages:d.messages,max_tokens:1024,usage:{include:true}})});
 const body=await response.text();
 let cost;try{cost=JSON.parse(body).usage?.cost;}catch{}
 if(typeof cost==='number'&&Number.isFinite(cost)&&cost>=0){await this.ctx.storage.transaction(async tx=>{const usage=await tx.get(usageKey);await tx.put(usageKey,{usd:usage.usd+cost,uncertain:false});});}
 return new Response(body,{status:response.status,headers:{'Content-Type':'application/json'}});
 }
}

const random=()=>crypto.randomUUID()+crypto.randomUUID();
const digest=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,'0')).join('');
async function notification(req,store,env){
 const u=new URL(req.url),path=u.pathname,now=Date.now(),bearer=req.headers.get('Authorization')?.replace(/^Bearer /,'')||'';
 const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
 const redirect='https://dnms-voucher.nagineco.workers.dev/auth/callback';
 try{
 if(path==='/notifications'&&req.method==='POST'){
 if(!env.DNMS_NOTIFICATION_INGEST_TOKEN||await digest(bearer)!==await digest(env.DNMS_NOTIFICATION_INGEST_TOKEN))return json({},403);
 const raw=await req.text();if(raw.length>20000)return json({},413);const d=JSON.parse(raw);
 if(!d.id||typeof d.title!=='string'||typeof d.text!=='string')return json({},400);
 await store.transaction(async tx=>{const rows=await tx.get('rows')||[];if(!rows.some(r=>r.id===d.id)){rows.unshift({id:String(d.id),title:d.title,at:new Date().toISOString(),text:d.text,url:String(d.url||'')});await tx.put('rows',rows.slice(0,200));}});return json({ok:true});}
 if(!env.DNMS_GOOGLE_CLIENT_ID||!env.DNMS_GOOGLE_CLIENT_SECRET||!env.DNMS_GOOGLE_ALLOWED_EMAIL)return json({error:'Google OAuth not configured'},503);
 if(path==='/auth/start'&&req.method==='POST'){
 const state=random(),poll=random(),verifier=random();const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));const challenge=btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
 await store.put('state:'+state,{poll,verifier,expires:now+600000});await store.put('poll:'+await digest(poll),{state,expires:now+600000});
 const auth=new URL('https://accounts.google.com/o/oauth2/v2/auth');auth.search=new URLSearchParams({client_id:env.DNMS_GOOGLE_CLIENT_ID,redirect_uri:redirect,response_type:'code',scope:'openid email',state,code_challenge:challenge,code_challenge_method:'S256',prompt:'select_account'});return json({url:auth.href,poll});}
 if(path==='/auth/callback'&&req.method==='GET'){
 const key='state:'+u.searchParams.get('state');const p=await store.transaction(async tx=>{const p=await tx.get(key);await tx.delete(key);return p;});if(!p||p.expires<now||!u.searchParams.get('code'))return json({},400);
 const t=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:env.DNMS_GOOGLE_CLIENT_ID,client_secret:env.DNMS_GOOGLE_CLIENT_SECRET,code:u.searchParams.get('code'),redirect_uri:redirect,grant_type:'authorization_code',code_verifier:p.verifier})});if(!t.ok)return json({},403);
 const info=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+(await t.json()).access_token}});if(!info.ok)return json({},403);const user=await info.json();if(user.email_verified!==true||String(user.email).toLowerCase()!==env.DNMS_GOOGLE_ALLOWED_EMAIL.toLowerCase())return json({},403);
 const token=random();await store.put('session:'+await digest(token),now+86400000);await store.put('poll:'+await digest(p.poll),{token,expires:p.expires});return new Response('ログイン完了。アプリに戻ってください。',{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});}
 if(path==='/auth/poll'&&req.method==='POST'){const key='poll:'+await digest(bearer);return store.transaction(async tx=>{const p=await tx.get(key);if(!p||p.expires<now)return json({},401);if(!p.token)return json({},202);await tx.delete(key);return json({token:p.token});});}
 if(path==='/notifications'&&req.method==='GET'){const expiry=await store.get('session:'+await digest(bearer));if(!expiry||expiry<now)return json({},401);return json(await store.get('rows')||[]);}
 return json({},405);
 }catch{return json({error:'server error'},500);}
}
