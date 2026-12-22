import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {callAuth,readOperator,systemModules} from './call-auth.mjs';
import {callLease} from '../external-call-billing.ts';

const key='test-only-operator';
const headers={host:'127.0.0.1:5173',origin:'http://127.0.0.1:5173','sec-fetch-site':'same-origin','x-dnms-call':'1','content-type':'application/json'};
const admit={channel:'line',code:'001234'};
const lease=crypto.randomUUID();
const valid=()=>({lease,remaining:300,until:Date.now()+60000,level:'free'});
async function run(opts={}){
 const req=Object.assign(Readable.from([JSON.stringify(opts.body??admit)]),{
  headers:{...headers,...opts.headers},url:opts.url??'/call-admit',method:opts.method??'POST',
  socket:{remoteAddress:opts.address??'127.0.0.1'}
 });
 let status,data;
 await callAuth(opts.load??(async()=>key),opts.request??(async()=>Response.json(valid())))(req,{
  writeHead(n,h){status=n;assert.equal(h['Cache-Control'],'no-store');},
  end(s){data=JSON.parse(s);}
 });
 assert.ok(!JSON.stringify(data).includes(key));
 return {status,data};
}
test('admission and renewal use only the fixed Worker and return selected fields',async()=>{
 for(const [url,body] of [['/call-admit',admit],['/call-renew',{channel:'x',lease}]]){
  const expected=valid();
  const result=await run({url,body,request:async(endpoint,init)=>{
   assert.equal(endpoint,'https://dnms-voucher.nagineco.workers.dev/billing/account'+url);
   assert.equal(init.redirect,'error');
   assert.equal(init.headers.Authorization,'Bearer '+key);
   assert.deepEqual(JSON.parse(init.body),body);
   return Response.json({...expected,debug:key});
  }});
  assert.deepEqual(result,{status:200,data:expected});
 }
});
test('reject foreign origins, CSRF, wrong routes and invalid inputs before decryption',async()=>{
 let reads=0;
 for(const option of [{method:'GET'},{method:'OPTIONS'},{address:'192.0.2.1'},
  ...Object.keys(headers).map(name=>({headers:{[name]:undefined}})),
  {headers:{origin:'https://naoki51931.github.io'}},{headers:{host:'evil.example',origin:'http://evil.example'}},
  {url:'/call-admit?target=x'},{body:{...admit,channel:'other'}},{body:{...admit,code:123456}},
  {body:{...admit,code:'12345'}},{body:{...admit,lease}},{url:'/call-renew',body:admit},{body:'x'.repeat(300)}]){
  assert.ok((await run({...option,load:()=>{reads++;return key;}})).status>=400);
 }
 assert.equal(reads,0);
});
test('fail closed on user mismatch, missing key, Worker errors and bad quotas',async()=>{
 assert.equal((await run({load:()=>null})).status,403);
 assert.equal((await run({load:()=>''})).status,503);
 assert.equal((await run({request:()=>new Response(key,{status:403})})).status,403);
 assert.equal((await run({request:()=>{throw Error(key);}})).status,502);
 for(const patch of [{level:'admin'},{remaining:301},{remaining:0},{until:0},{lease:key}]){
  assert.equal((await run({request:()=>Response.json({...valid(),...patch})})).status,502);
 }
 assert.equal((await run({url:'/call-renew',body:{channel:'x',lease:crypto.randomUUID()}})).status,502);
});
test('public client blocked and missing key explained',async t=>{
 let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json({error:'operator_unavailable'},{status:503});});
 globalThis.location={origin:'https://naoki51931.github.io'};
 const start=()=>callLease('line',{code:admit.code},new AbortController().signal);
 await assert.rejects(start,/PC/);
 assert.equal(calls,0);
 location.origin=headers.origin;
 await assert.rejects(start,/キー設定エラー/);
 assert.equal(calls,1);
});
test('Windows current-user TCP ownership and DPAPI round trip',{skip:process.platform!=='win32'},async t=>{
 const root=mkdtempSync(join(tmpdir(),'dnms-test-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 mkdirSync(join(root,'config'));
 execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
  systemModules+"@{DNMS_CALL_OPERATOR_TOKEN=(ConvertFrom-SecureString (ConvertTo-SecureString 'test-only-operator' -AsPlainText -Force))} | ConvertTo-Json | Set-Content config/secrets.local.json"],{cwd:root});
 const server=createServer(async(req,res)=>{res.end(String(await readOperator(req.socket,root)===key));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>server.close());
 const response=await fetch('http://127.0.0.1:'+server.address().port);
 assert.equal(await response.text(),'true');
});
