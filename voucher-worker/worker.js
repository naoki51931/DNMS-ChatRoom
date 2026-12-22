export default {async fetch(req,env){
 const route=new URL(req.url).pathname;
 const ip=req.headers.get('CF-Connecting-IP');
 const blocked=(env.DNMS_BLOCKED_IPS||'').split(/[\s,]+/).filter(Boolean);
 if(ip&&blocked.includes(ip))return new Response('Forbidden',{status:403});
 const limits={'/billing/account/login':20,'/billing/account/checkout':10,'/billing/account/call-code':15,'/billing/account/call-admit':30,'/billing/account/voice-demo':30,'/auth/start':20};
 if(req.method==='POST'&&Object.hasOwn(limits,route)){
  if(!ip)return new Response('Forbidden',{status:403});
  const guard=env.VOUCHERS.get(env.VOUCHERS.idFromName('ip-guard:'+await digest(ip)));
  const result=await guard.fetch(new Request('https://internal/ip-guard',{method:'POST',body:JSON.stringify({route,limit:limits[route]})}));
  if(!result.ok)return new Response('Too many requests',{status:429,headers:{'Retry-After':'600','Access-Control-Allow-Origin':env.ALLOWED_ORIGIN,'Cache-Control':'no-store'}});
 }
 if(route.startsWith('/billing/account/'))return env.VOUCHERS.get(env.VOUCHERS.idFromName('billing')).fetch(req);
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
 if(path==='/ip-guard'){
  const {route,limit}=await req.json();const now=Date.now();
  const ok=await this.ctx.storage.transaction(async tx=>{const k='rate:'+route;let v=await tx.get(k);if(!v||v.until<=now)v={count:0,until:now+600000};if(v.count>=limit)return false;v.count++;await tx.put(k,v);return true;});
  return json({},ok?200:429);
 }
 if(path.startsWith('/billing/account/'))return billingAccount(req,this.ctx.storage,this.env);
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

 
// Separate customer identity and test-mode billing; never grants notification access.
async function billingAccount(req,store,env){
 const path=new URL(req.url).pathname,origin=req.headers.get('Origin');
 const allowed=origin===env.ALLOWED_ORIGIN||origin==='http://127.0.0.1:5173'||origin==='http://localhost:5173';
 const headers={'Cache-Control':'no-store','Access-Control-Allow-Origin':allowed?origin:'null','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Vary':'Origin'};
 const json=(v,status=200)=>Response.json(v,{status,headers});
 // Dedicated outbound-only PC bridge; no customer or administrator access.
 if(path==='/billing/account/voice-agent'&&req.method==='POST'){
  if(!env.DNMS_VOICE_AGENT_TOKEN||req.headers.get('Authorization')!=='Bearer '+env.DNMS_VOICE_AGENT_TOKEN)return json({},403);
  const action=req.headers.get('X-Voice-Action');
  if(action==='poll')return store.transaction(async tx=>{
   await tx.put('voice-heartbeat',Date.now());
   const job=await tx.get('voice-job');
   if(!job||job.state!=='queued'||job.expires<Date.now())return json({});
   await tx.put('voice-job',{...job,state:'running'});return json({id:job.id,text:job.text});
  });
  if(action==='complete'||action==='fail'){
   const id=req.headers.get('X-Voice-Job');
   const bytes=action==='complete'?await req.arrayBuffer():null;
   if(bytes&&(bytes.byteLength<44||bytes.byteLength>1800000))return json({},400);
   return store.transaction(async tx=>{
    const job=await tx.get('voice-job');
    if(!job||job.id!==id||job.state!=='running'||job.expires<Date.now())return json({},409);
    await tx.put('voice-job',{...job,text:'',state:bytes?'done':'failed',audio:bytes});return json({ok:true});
   });
  }
  return json({},400);
 }
 const live=env.BILLING_STRIPE_MODE==='live';
 const stripeReady=typeof env.STRIPE_SECRET_KEY==='string'&&(live?/^(?:sk|rk)_live_/.test(env.STRIPE_SECRET_KEY):/^sk_test_/.test(env.STRIPE_SECRET_KEY));
 const adminBusiness=email=>typeof email==='string'&&email==='naoki.xyz.ueda.xyz.5@gmail.com';
 const customerKey=id=>(live?'customer-live:':'customer:')+id;
 if(path.endsWith('/call-admit')||path.endsWith('/call-renew')){
  if(req.method!=='POST'||!env.DNMS_CALL_OPERATOR_TOKEN||req.headers.get('Authorization')!=='Bearer '+env.DNMS_CALL_OPERATOR_TOKEN)return json({},403);
  try{
   const d=await req.json(),now=Date.now();
   if(!['x','line'].includes(d.channel))return json({},400);
   const admit=path.endsWith('/call-admit');
   const key=admit?'call-code:'+await digest(String(d.code)):'call-lease:'+await digest(String(d.lease));
   if(admit&&!/^\d{6}$/.test(String(d.code)))return json({},400);
   const record=await store.get(key);
   if(!record||record.channel!==d.channel)return json({error:'invalid_code'},403);
   if(record.used)return json({error:'code_used'},403);
   if(record.expires<=now)return json({error:'code_expired'},403);
   const customer=await store.get(customerKey(record.id))||{};
   let level=adminBusiness(record.email)?'business':'free';
   const prices={basic:env.STRIPE_PRICE_BASIC,standard:env.STRIPE_PRICE_STANDARD,premium:env.STRIPE_PRICE_PREMIUM,business:env.STRIPE_PRICE_BUSINESS};
   if(level!=='business'&&customer.stripeId){
    if(!stripeReady)return json({error:'billing_unavailable'},503);
    const res=await fetch('https://api.stripe.com/v1/subscriptions?customer='+encodeURIComponent(customer.stripeId)+'&status=all&limit=100',{headers:{Authorization:'Bearer '+env.STRIPE_SECRET_KEY}});
    if(!res.ok)return json({error:'billing_unavailable'},503);const data=await res.json();if(data.has_more)return json({error:'billing_unavailable'},503);
    for(const p of Object.keys(prices))if(prices[p]&&data.data.some(sub=>sub.status==='active'&&sub.livemode===live&&sub.items?.data?.some(i=>i.price?.id===prices[p])))level=p;
   }
   const limit={free:300,basic:1800,standard:7200,premium:18000,business:90000}[level];
   const usage='external-call:'+record.id+':'+(level==='free'?'trial':new Date(now).toISOString().slice(0,7));
   const lease=admit?crypto.randomUUID():String(d.lease),leaseKey='call-lease:'+await digest(lease);
   return store.transaction(async tx=>{
    const current=await tx.get(key);
    if(!current||current.channel!==d.channel)return json({error:'invalid_code'},403);
    if(current.used)return json({error:'code_used'},403);
    if(current.id!==record.id)return json({error:'invalid_code'},403);
    if(current.expires<=Date.now())return json({error:'code_expired'},403);
    if(!admit&&current.until>Date.now())return json({lease,until:current.until,remaining:current.remaining,level});
    const used=await tx.get(usage)||0;if(used>=limit)return json({error:'通話枠終了'},402);
    const seconds=Math.min(60,limit-used),until=Date.now()+seconds*1000,remaining=limit-used;
    await tx.put(usage,used+seconds);
    // Keep a short-lived tombstone so a replay can be distinguished from an unknown code.
    if(admit)await tx.put(key,{channel:current.channel,expires:current.expires,used:true});
    await tx.put(leaseKey,{id:record.id,email:record.email,channel:d.channel,until,remaining,expires:until+15000});
    return json({lease,until,remaining,level});
   });
  }catch{return json({},503);}
 }
 if(!allowed)return json({error:'Forbidden'},403);
 if(req.method==='OPTIONS')return new Response(null,{headers});
 try{
 const bearer=req.headers.get('Authorization')?.replace(/^Bearer /,'')||'';
 if(path.endsWith('/config')&&req.method==='GET')return json({clientId:env.DNMS_GOOGLE_CLIENT_ID||'',testMode:!live,ready:!!(stripeReady&&env.BILLING_RETURN_URL&&env.DNMS_GOOGLE_CLIENT_ID&&[env.STRIPE_PRICE_BASIC,env.STRIPE_PRICE_STANDARD,env.STRIPE_PRICE_PREMIUM,env.STRIPE_PRICE_BUSINESS].every(p=>typeof p==='string'&&p.startsWith('price_')))});
 if(path.endsWith('/login')&&req.method==='POST'){
  // Google ID token supplied by Google Identity Services; validate audience and issuer.
  if(!env.DNMS_GOOGLE_CLIENT_ID)return json({error:'Google not configured'},503);
  const d=await req.json();if(typeof d.credential!=='string'||d.credential.length>10000)return json({},400);
  const result=await fetch('https://oauth2.googleapis.com/tokeninfo?id_token='+encodeURIComponent(d.credential));
  if(!result.ok)return json({},401);
  const u=await result.json();
  if(u.aud!==env.DNMS_GOOGLE_CLIENT_ID||!['accounts.google.com','https://accounts.google.com'].includes(u.iss)||Number(u.exp)*1000<=Date.now()||String(u.email_verified)!=='true'||!u.sub)return json({},401);
  const id=await digest('google:'+u.sub),token=random();
  await store.put('customer-session:'+await digest(token),{id,email:String(u.email||'').trim().toLowerCase(),expires:Date.now()+86400000});
  return json({token});
 }
 const session=await store.get('customer-session:'+await digest(bearer));
 if(!session||session.expires<Date.now())return json({},401);
 const key=customerKey(session.id);
 const customer=await store.get(key)||{};
 const stripe=async(endpoint,body)=>{
  if(!stripeReady)throw Error('Stripe mode/key mismatch');
  const res=await fetch('https://api.stripe.com/v1/'+endpoint,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+env.STRIPE_SECRET_KEY,...(body?{'Content-Type':'application/x-www-form-urlencoded'}:{})},body:body?new URLSearchParams(body):undefined});
  if(!res.ok)throw Error('Stripe request failed');return res.json();
 };
 const plans={basic:env.STRIPE_PRICE_BASIC,standard:env.STRIPE_PRICE_STANDARD,premium:env.STRIPE_PRICE_PREMIUM,business:env.STRIPE_PRICE_BUSINESS};
 const ranks=['free','basic','standard','premium','business'];
 const entitlement=async()=>{
  if(adminBusiness(session.email))return 'business';
  let level='free';
  if(customer.stripeId){
   const data=await stripe('subscriptions?customer='+encodeURIComponent(customer.stripeId)+'&status=all&limit=100');
   if(data.has_more)throw Error('Subscription list incomplete');
   for(const sub of data.data||[]){if(sub.status!=='active'||sub.livemode!==live)continue;for(const item of sub.items?.data||[]){const p=Object.keys(plans).find(k=>plans[k]&&plans[k]===item.price?.id);if(p&&ranks.indexOf(p)>ranks.indexOf(level))level=p;}}
  }
  return level;
 };
 if(path.endsWith('/voice-status')&&req.method==='GET'||path.endsWith('/voice-speak')&&req.method==='POST'||path.endsWith('/voice-demo')&&req.method==='POST'||path.endsWith('/voice-result')&&req.method==='POST'){
  const demo=path.endsWith('/voice-demo'),result=path.endsWith('/voice-result');
  const level=demo||result?'free':await entitlement(),limits={free:0,basic:1800,standard:7200,premium:18000,business:90000},limit=limits[level];
  const unlimitedDemo=adminBusiness(session.email)||!!env.DNMS_UNLIMITED_DEMO_EMAIL&&session.email===env.DNMS_UNLIMITED_DEMO_EMAIL.trim().toLowerCase();
  const demoKey='voice-demo:'+session.id+':'+new Date(Date.now()+9*3600000).toISOString().slice(0,10);
  const month=new Date().toISOString().slice(0,7),usageKey='voice-usage:'+session.id+':'+month;
  const online=Date.now()-(await store.get('voice-heartbeat')||0)<20000;
  const enabled=(live?env.DNMS_ENABLE_LIVE_VOICE==='1':env.DNMS_ENABLE_TEST_VOICE==='1')&&!!env.DNMS_VOICE_AGENT_TOKEN;
  if(path.endsWith('/voice-status'))return json({level,online,enabled,limitSeconds:limit,usedSeconds:await store.get(usageKey)||0,demoUnlimited:unlimitedDemo,demoRemaining:unlimitedDemo?null:Math.max(0,3-(await store.get(demoKey)||0))});
  if(!enabled||(!demo&&!result&&!limit))return json({error:'音声利用未許可'},403);
  const d=await req.json();
  if(path.endsWith('/voice-result')){
   const job=await store.get('voice-job');
   if(!job||job.owner!==session.id||job.id!==d.id||job.expires<Date.now())return json({error:'音声要求期限切れ'},404);
   if(job.state==='failed')return json({error:'音声生成失敗'},503);
   if(job.state!=='done')return json({pending:true},202);
   await store.transaction(async tx=>{const current=await tx.get('voice-job');if(current?.id===job.id)await tx.delete('voice-job');});
   return new Response(job.audio,{headers:{...headers,'Content-Type':'audio/wav'}});
  }
  if(!online)return json({error:'奈央のPCはオフライン'},503);
  if(!demo&&(typeof d.text!=='string'||!d.text.trim()||d.text.length>80))return json({error:'音声は80文字以内'},400);
  return store.transaction(async tx=>{
   const old=await tx.get('voice-job');
   if(old&&old.expires>Date.now())return json({error:'音声サーバー使用中'},409);
   const used=await tx.get(demo?demoKey:usageKey)||0;
   if(demo?(!unlimitedDemo&&used>=3):used+30>limit)return json({error:demo?'本日の無料音声テスト上限（3回）':'月間音声枠上限'},402);
   const id=crypto.randomUUID();
   if(!demo||!unlimitedDemo)await tx.put(demo?demoKey:usageKey,used+(demo?1:30));
   await tx.put('voice-job',{id,owner:session.id,text:demo?'こんにちは、奈央だよ。私の声、聞こえてる？':d.text,state:'queued',expires:Date.now()+120000});
   return json({id},202);
  });
 }
 if(path.endsWith('/call-code')&&req.method==='POST'){
  const d=await req.json();if(!['x','line'].includes(d.channel))return json({},400);
  const level=await entitlement(),limit={free:300,basic:1800,standard:7200,premium:18000,business:90000}[level];
  const usage='external-call:'+session.id+':'+(level==='free'?'trial':new Date().toISOString().slice(0,7));
  return store.transaction(async tx=>{
   if((await tx.get(usage)||0)>=limit)return json({error:'通話枠終了'},402);
   const throttle='call-code-issued:'+session.id,now=Date.now();if((await tx.get(throttle)||0)>now-30000)return json({},429);
   const code=String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000),key='call-code:'+await digest(code);
   const old=await tx.get(key);if(old&&old.expires>now)return json({},409);
   await tx.put(key,{id:session.id,email:session.email,channel:d.channel,expires:now+300000});await tx.put(throttle,now);
   return json({code,expires:now+300000,level});
  });
 }
 if(path.endsWith('/me')&&req.method==='GET')return json({level:await entitlement(),testMode:!live});
 if((path.endsWith('/usage')&&req.method==='GET')||(path.endsWith('/chat')&&req.method==='POST')){
  const level=await entitlement(),paid=level!=='free';
  // Test subscriptions must never unlock a real-cost key by default.
  const limits={basic:2,standard:6,premium:10,business:60};
  const limit=paid?limits[level]:2;
  const month=new Date().toISOString().slice(0,7);
  const usageKey=paid?'account-paid-usage:'+session.id+':'+month:'account-usage:'+session.id;
  const apiKey=paid?((live||env.BILLING_ENABLE_PAID_TEST_AI==='1')?env.OPENROUTER_PAID_KEY:null):env.OPENROUTER_KEY;
  const model=paid?env.BILLING_PAID_MODEL:env.BILLING_FREE_MODEL;
  if(path.endsWith('/usage')){
   const usage=await store.get(usageKey)||{usd:0,pending:false};
   return json({level,usedUsd:usage.usd,limitUsd:limit,blocked:usage.usd>=limit||usage.pending,available:!!(apiKey&&model),period:paid?month:'lifetime'});
  }
  if(!apiKey||!model)return json({error:{message:'AIサービス未設定またはテスト有料AI無効'}},503);
  const raw=await req.text();if(raw.length>100000)return json({},413);
  let d;try{d=JSON.parse(raw);}catch{return json({error:'Invalid JSON'},400);}
  if(!d||!Array.isArray(d.messages)||d.messages.length>30||d.messages.some(m=>!m||!['system','user','assistant'].includes(m.role)||typeof m.content!=='string'))return json({},400);
  const admitted=await store.transaction(async tx=>{const u=await tx.get(usageKey)||{usd:0,pending:false};if(u.pending||u.usd>=limit)return false;await tx.put(usageKey,{...u,pending:true});return true;});
  if(!admitted)return json({error:{code:'DNMS_BILLING_LIMIT',message:'利用枠の上限または利用額確認待ち'}},402);
  const res=await fetch('https://openrouter.ai/api/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},body:JSON.stringify({model,messages:d.messages,max_tokens:1024,usage:{include:true},stream:false})});
  const body=await res.text();let cost;try{cost=JSON.parse(body).usage?.cost;}catch{}
  if(typeof cost==='number'&&Number.isFinite(cost)&&cost>=0)await store.transaction(async tx=>{const u=await tx.get(usageKey);await tx.put(usageKey,{usd:u.usd+cost,pending:false});});
  return new Response(body,{status:res.status,headers:{...headers,'Content-Type':'application/json'}});
 }
 if(path.endsWith('/checkout')&&req.method==='POST'){
  if(customer.pending&&customer.checkoutId){
   const previous=await stripe('checkout/sessions/'+encodeURIComponent(customer.checkoutId));
   if(previous.status==='open')return json({url:previous.url});
   if(previous.status==='expired'||previous.status==='complete')await store.transaction(async tx=>{const c=await tx.get(key);if(c?.checkoutId===customer.checkoutId)await tx.put(key,{...c,pending:false,checkoutId:null});});
  }
  const d=await req.json();if(!Object.hasOwn(plans,d.plan)||!plans[d.plan])return json({error:'Plan not configured'},503);
  if(!env.BILLING_RETURN_URL||!stripeReady)return json({error:'Billing not configured'},503);
  if(live){
   const price=await stripe('prices/'+encodeURIComponent(plans[d.plan]));
   const expected={basic:980,standard:2980,premium:4980,business:30000}[d.plan];
   if(price.livemode!==true||price.active!==true||price.currency!=='jpy'||price.unit_amount!==expected||price.recurring?.interval!=='month'||price.recurring?.interval_count!==1)return json({error:'Live price mismatch'},503);
  }
  // Serialize customer creation; uncertain requests require operator review.
  const lock=await store.transaction(async tx=>{const c=await tx.get(key)||{};if(c.pending)return false;await tx.put(key,{...c,pending:true});return true;});
  if(!lock)return json({error:'Checkout already pending'},409);
  let c=await store.get(key);
  if(!c.stripeId){const created=await stripe('customers',{'metadata[dnms_id]':session.id});c={...c,stripeId:created.id};await store.put(key,c);}
  const existing=await stripe('subscriptions?customer='+encodeURIComponent(c.stripeId)+'&status=all&limit=100');
  if(existing.has_more)throw Error('Subscription list incomplete');
  if(existing.data?.some(s=>!['canceled','incomplete_expired'].includes(s.status))){await store.put(key,{...c,pending:false});return json({error:'Existing subscription; use portal'},409);}
  const checkout=await stripe('checkout/sessions',{mode:'subscription',customer:c.stripeId,'line_items[0][price]':plans[d.plan],'line_items[0][quantity]':'1',success_url:env.BILLING_RETURN_URL,cancel_url:env.BILLING_RETURN_URL});
  await store.put(key,{...c,checkoutId:checkout.id,pending:true});return json({url:checkout.url});
 }
 if(path.endsWith('/cancel-checkout')&&req.method==='POST'&&customer.pending&&customer.checkoutId){
  const previous=await stripe('checkout/sessions/'+encodeURIComponent(customer.checkoutId));
  if(previous.status==='open')await stripe('checkout/sessions/'+encodeURIComponent(customer.checkoutId)+'/expire',{});
  await store.transaction(async tx=>{const c=await tx.get(key);if(c?.checkoutId===customer.checkoutId)await tx.put(key,{...c,pending:false,checkoutId:null});});
  return json({ok:true});
 }
 if(path.endsWith('/portal')&&req.method==='POST'&&customer.stripeId&&env.BILLING_RETURN_URL){const portal=await stripe('billing_portal/sessions',{customer:customer.stripeId,return_url:env.BILLING_RETURN_URL});return json({url:portal.url});}
 return json({},404);
 }catch{return json({error:'Billing unavailable; contact administrator'},503);}
}
