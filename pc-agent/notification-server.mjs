import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {randomBytes,createHash} from 'node:crypto';
const {DNMS_GOOGLE_CLIENT_ID:id,DNMS_GOOGLE_CLIENT_SECRET:secret,DNMS_NOTIFICATION_PUBLIC_URL:base,DNMS_GOOGLE_ALLOWED_EMAIL:email}=process.env;
if(!id||!secret||!email||!base||new URL(base).protocol!=='https:')throw Error('Configure Google OAuth and HTTPS public URL');
const redirect=base.replace(/\/$/,'')+'/auth/callback', file=join(process.env.LOCALAPPDATA||homedir(),'DNMS','notifications.jsonl');
const pending=new Map(),sessions=new Map(),random=()=>randomBytes(32).toString('base64url'),hash=v=>createHash('sha256').update(v).digest('base64url');
createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
 const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
 try{
 const u=new URL(req.url,'http://localhost'),now=Date.now();
 for(const [k,v] of pending)if(v.expires<now)pending.delete(k);
 for(const [k,v] of sessions)if(v<now)sessions.delete(k);
 if(req.method==='POST'&&u.pathname==='/auth/start'){
 if(pending.size>=1000)return send(429,{error:'busy'});
 const state=random(),poll=random(),verifier=random();pending.set(state,{poll,verifier,expires:now+600000});
 const auth=new URL('https://accounts.google.com/o/oauth2/v2/auth');auth.search=new URLSearchParams({client_id:id,redirect_uri:redirect,response_type:'code',scope:'openid email',state,code_challenge:hash(verifier),code_challenge_method:'S256',prompt:'select_account'}).toString();return send(200,{url:auth.href,poll});}
 if(req.method==='GET'&&u.pathname==='/auth/callback'){
 const p=pending.get(u.searchParams.get('state'));if(!p||p.used||!u.searchParams.get('code'))return send(400,{error:'invalid login'});p.used=true;
 const t=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:id,client_secret:secret,code:u.searchParams.get('code'),redirect_uri:redirect,grant_type:'authorization_code',code_verifier:p.verifier}),signal:AbortSignal.timeout(10000)});if(!t.ok)return send(403,{error:'login failed'});
 const tokens=await t.json();const info=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+tokens.access_token},signal:AbortSignal.timeout(10000)});if(!info.ok)return send(403,{error:'login failed'});const user=await info.json();if(user.email_verified!==true||String(user.email).toLowerCase()!==email.toLowerCase())return send(403,{error:'account not allowed'});
 p.session=random();sessions.set(hash(p.session),now+86400000);res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'});return res.end('ログイン完了。アプリに戻ってください。');}
 const bearer=(req.headers.authorization||'').replace(/^Bearer /,'');
 if(req.method==='POST'&&u.pathname==='/auth/poll'){for(const [k,p] of pending)if(p.poll===bearer){if(!p.session)return send(202,{});pending.delete(k);return send(200,{token:p.session});}return send(401,{});}
 if(!sessions.has(hash(bearer)))return send(401,{error:'login required'});
 if(req.method!=='GET'||u.pathname!=='/notifications')return send(404,{});
 const raw=await readFile(file,'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;});return send(200,raw.trim().split('\n').filter(Boolean).slice(-200).reverse().map(JSON.parse));
 }catch{return send(500,{error:'server error'});}
}).listen(8789,'127.0.0.1');
