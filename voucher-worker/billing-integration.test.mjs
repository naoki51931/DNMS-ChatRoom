import test from 'node:test';
import assert from 'node:assert/strict';
import {VoucherStore} from './worker.js';
test('billing entitlement integration',async()=>{
 const map=new Map();
 const storage={get:async k=>map.get(k),put:async(k,v)=>map.set(k,v),delete:async k=>map.delete(k),transaction:async fn=>fn(storage)};
 const env={DNMS_CALL_OPERATOR_TOKEN:'test-operator',ALLOWED_ORIGIN:'https://example.test',DNMS_GOOGLE_CLIENT_ID:'test-client',STRIPE_SECRET_KEY:'sk_test_mock',STRIPE_PRICE_BASIC:'price_basic',STRIPE_PRICE_STANDARD:'price_standard',STRIPE_PRICE_PREMIUM:'price_premium',STRIPE_PRICE_BUSINESS:'price_business'};
 const worker=new VoucherStore({storage},env);
 const original=globalThis.fetch;
 let subscriptions=[],stripeUnavailable=false;
 globalThis.fetch=async input=>{
  const url=String(input);
  if(url.startsWith('https://oauth2.googleapis.com/tokeninfo?'))return Response.json({aud:'test-client',iss:'https://accounts.google.com',exp:Math.floor(Date.now()/1000)+3600,email_verified:true,sub:'mock-user'});
  if(url.startsWith('https://api.stripe.com/v1/subscriptions?'))return stripeUnavailable?new Response('',{status:503}):Response.json({data:subscriptions,has_more:false});
  throw Error('Unexpected network request');
 };
 try{
  const request=(path,token,body)=>worker.fetch(new Request('https://worker.test/billing/account/'+path,{method:body?'POST':'GET',headers:{Origin:env.ALLOWED_ORIGIN,Authorization:'Bearer '+(token||''),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}));
  const login=await request('login','',{credential:'mock'});
  assert.equal(login.status,200);
  const {token}=await login.json();
  assert.equal((await (await request('me',token)).json()).level,'free');
  const id=[...map.values()].find(v=>v?.id)?.id;
  assert.ok(id);
  await storage.put('customer:'+id,{stripeId:'cus_mock'});
  for(const plan of ['basic','standard','premium','business']){
   subscriptions=[{status:'active',livemode:false,items:{data:[{price:{id:'price_'+plan}}]}}];
   assert.equal((await (await request('me',token)).json()).level,plan);
   const voice=await (await request('voice-status',token)).json();
   assert.equal(voice.limitSeconds,{basic:1800,standard:7200,premium:18000,business:90000}[plan]);
  }
  subscriptions=[
   {status:'active',livemode:false,items:{data:[{price:{id:'price_business'}}]}},
   {status:'active',livemode:false,items:{data:[{price:{id:'price_basic'}}]}}
  ];
  assert.equal((await (await request('me',token)).json()).level,'business');
  subscriptions=[{status:'active',livemode:false,items:{data:[{price:{id:'price_unknown'}}]}}];
  assert.equal((await (await request('me',token)).json()).level,'free');
  subscriptions=[{status:'active',livemode:false,items:{data:[{price:{id:'price_basic'}}]}}];
  subscriptions[0].status='past_due';
  assert.equal((await (await request('me',token)).json()).level,'free');
  subscriptions[0].status='canceled';
  assert.equal((await (await request('me',token)).json()).level,'free');
  subscriptions[0].status='active';subscriptions[0].livemode=true;
  assert.equal((await (await request('me',token)).json()).level,'free');
  assert.equal((await request('me','invalid')).status,401);
  for(const channel of ['line','x']){
   assert.equal((await request('call-code','invalid',{channel})).status,401);
   assert.equal((await request('call-admit','invalid',{channel,code:'000000'})).status,403);
   assert.equal((await request('call-renew','invalid',{channel,lease:'invalid'})).status,403);
  }
  const operator=(path,body)=>worker.fetch(new Request('https://worker.test/billing/account/'+path,{method:'POST',headers:{Origin:env.ALLOWED_ORIGIN,Authorization:'Bearer test-operator','Content-Type':'application/json'},body:JSON.stringify(body)}));
  for(const channel of ['line','x']){
   const issued=await request('call-code',token,{channel});assert.equal(issued.status,200);
   const {code}=await issued.json();
   const wrong=await operator('call-admit',{channel:channel==='line'?'x':'line',code});
   assert.equal(wrong.status,403);assert.equal((await wrong.json()).error,'invalid_code');
   const admitted=await operator('call-admit',{channel,code});assert.equal(admitted.status,200);
   const replay=await operator('call-admit',{channel,code});assert.equal((await replay.json()).error,'code_used');
   const expired=await request('call-code',token,{channel});
   // Issuance is throttled for the same account. Reset only the test fixture.
   assert.equal(expired.status,429);
   for(const k of map.keys())if(k.startsWith('call-code-issued:'))await storage.delete(k);
   const next=await request('call-code',token,{channel});const nextCode=(await next.json()).code;
   for(const [k,v] of map)if(k.startsWith('call-code:')&&!v.used&&v.channel===channel)await storage.put(k,{...v,expires:Date.now()-1});
   const denied=await operator('call-admit',{channel,code:nextCode});
   assert.equal((await denied.json()).error,'code_expired');
   for(const k of map.keys())if(k.startsWith('call-code-issued:'))await storage.delete(k);
  }
  stripeUnavailable=true;
  assert.equal((await request('me',token)).ok,false);
  assert.equal((await request('voice-status',token)).ok,false);
 }finally{globalThis.fetch=original;}
});
