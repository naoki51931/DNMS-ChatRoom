export default {async fetch(req,env){
 const origin=req.headers.get('Origin');
 if(origin!==env.ALLOWED_ORIGIN)return new Response('Forbidden',{status:403});
 const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Content-Type':'application/json'};
 if(req.method==='OPTIONS')return new Response(null,{headers});
 if(req.method!=='POST')return new Response('Method not allowed',{status:405,headers});
 const path=new URL(req.url).pathname;
 if(path==='/issue'&&(!env.ADMIN_PASSWORD||req.headers.get('CF-Connecting-IP')!==env.ISSUER_IP||req.headers.get('Authorization')!=='Bearer '+env.ADMIN_PASSWORD))return new Response(JSON.stringify({error:'発行権限なし'}),{status:403,headers});
 if(path==='/test-issue'&&(!env.TEST_TOKEN||req.headers.get('Authorization')!=='Bearer '+env.TEST_TOKEN))return new Response(JSON.stringify({error:'テスト認証失敗'}),{status:403,headers});
 if(!['/issue','/test-issue','/chat'].includes(path))return new Response('Not found',{status:404,headers});
 const result=await env.VOUCHERS.get(env.VOUCHERS.idFromName('global')).fetch(req);
 return new Response(result.body,{status:result.status,headers});
}};
export class VoucherStore{
 constructor(ctx,env){this.ctx=ctx;this.env=env;}
 async fetch(req){
 const json=(v,status=200)=>Response.json(v,{status});
 const path=new URL(req.url).pathname;
 if(path==='/issue'||path==='/test-issue'){
 const test=path==='/test-issue',expiresIn=test?300:86400;const code='free-ticket-'+crypto.randomUUID();await this.ctx.storage.put('voucher:'+code,{expires:Date.now()+expiresIn*1000,test});return json({code,expiresIn});
 }
 const raw=await req.text();if(raw.length>100000)return json({error:'入力上限'},413);
 let d;try{d=JSON.parse(raw);}catch{return json({error:'Invalid JSON'},400);}
 const code=req.headers.get('Authorization')?.replace(/^Bearer /,'')||'';
 const voucher=await this.ctx.storage.transaction(async tx=>{const k='voucher:'+code;const v=await tx.get(k);if(v?.test&&v.expires>Date.now())await tx.delete(k);return v;});
 if(!voucher||voucher.expires<Date.now())return json({error:'無料券が無効または期限切れ'},403);
 if(!this.env.OPENROUTER_KEY)return json({error:'サーバーキー未設定'},503);
 if(!Array.isArray(d.messages)||d.messages.length>30||d.messages.some(m=>!['system','user','assistant'].includes(m.role)||typeof m.content!=='string'))return json({error:'無料券はテキストのみ対応'},400);
 const model=typeof d.model==='string'?d.model.trim():'openrouter/free';if(!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.:-]+$/.test(model)||model.length>200)return json({error:'無効なモデルID'},400);
 const day=new Date().toISOString().slice(0,10);
 const count=await this.ctx.storage.transaction(async tx=>{const k='count:'+day;const n=await tx.get(k)||0;if(n>=100)return -1;await tx.put(k,n+1);return n+1;});
 if(count<0)return json({error:'本日の無料利用回数上限'},429);
 const response=await fetch('https://openrouter.ai/api/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+this.env.OPENROUTER_KEY,'Content-Type':'application/json'},body:JSON.stringify({model,messages:d.messages,max_tokens:1024})});
 return new Response(await response.text(),{status:response.status,headers:{'Content-Type':'application/json'}});
 }
}
