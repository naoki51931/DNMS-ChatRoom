import test from 'node:test';
import assert from 'node:assert/strict';
const key=process.env.STRIPE_TEST_KEY;
async function stripe(path,body,method=body?'POST':'GET'){
 const res=await fetch('https://api.stripe.com/v1/'+path,{method,headers:{Authorization:'Bearer '+key,...(body?{'Content-Type':'application/x-www-form-urlencoded'}:{})},body:body?new URLSearchParams(body):undefined,signal:AbortSignal.timeout(30000)});
 assert.ok(res.ok,'Stripe '+method+' '+path.split('/')[0]+' HTTP '+res.status);
 const data=await res.json();
 assert.notEqual(data.livemode,true,'Live Stripe object rejected');
 return data;
}
test('Stripe sandbox lifecycle',async()=>{
 assert.ok(key?.startsWith('sk_test_'),'Configure STRIPE_TEST_KEY with a test secret only');
 const plans={BASIC:980,STANDARD:2980,PREMIUM:4980,BUSINESS:30000};
 for(const [plan,amount] of Object.entries(plans)){
  const id=process.env['STRIPE_PRICE_'+plan];
  assert.match(id||'',/^price_/);
  const price=await stripe('prices/'+encodeURIComponent(id));
  assert.equal(price.livemode,false);
  assert.equal(price.active,true);
  assert.equal(price.currency,'jpy');
  assert.equal(price.unit_amount,amount);
  assert.equal(price.recurring?.interval,'month');
  assert.equal(price.recurring?.interval_count,1);
 }
 const customer=await stripe('customers',{'metadata[dnms_ci]':'true'});
 let subscription,checkout;
 try{
  for(const plan of Object.keys(plans)){
   checkout=await stripe('checkout/sessions',{mode:'subscription',customer:customer.id,'line_items[0][price]':process.env['STRIPE_PRICE_'+plan],'line_items[0][quantity]':'1',success_url:'https://example.com/success',cancel_url:'https://example.com/cancel'});
   assert.equal(checkout.livemode,false);
   assert.equal(checkout.status,'open');
   const expired=await stripe('checkout/sessions/'+checkout.id+'/expire',{});
   assert.equal(expired.status,'expired');
   checkout=undefined;
  }
  const pm=await stripe('payment_methods/pm_card_visa/attach',{customer:customer.id});
  subscription=await stripe('subscriptions',{customer:customer.id,'items[0][price]':process.env.STRIPE_PRICE_BASIC,default_payment_method:pm.id,payment_behavior:'error_if_incomplete'});
  assert.equal(subscription.status,'active');
  const list=await stripe('subscriptions?customer='+encodeURIComponent(customer.id)+'&status=all');
  assert.ok(list.data.some(s=>s.id===subscription.id&&s.status==='active'));
  const canceled=await stripe('subscriptions/'+subscription.id,undefined,'DELETE');
  assert.equal(canceled.status,'canceled');
  subscription=undefined;
 }finally{
  try{if(checkout?.status==='open')await stripe('checkout/sessions/'+checkout.id+'/expire',{});}
  finally{try{if(subscription)await stripe('subscriptions/'+subscription.id,undefined,'DELETE');}
  finally{await stripe('customers/'+customer.id,undefined,'DELETE');}}
 }
});
