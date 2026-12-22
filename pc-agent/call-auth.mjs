import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';

// pwsh can pass incompatible modules to Windows PowerShell 5.1.
export const systemModules="$env:PSModulePath = $PSHOME + '/Modules';";

const worker='https://dnms-voucher.nagineco.workers.dev/billing/account';
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const limits=new Map(Object.entries({free:300,basic:1800,standard:7200,premium:18000,business:90000}));

// Check the client side of this specific TCP connection before using CurrentUser DPAPI.
// Only the private stdout pipe carries the result. Never propagate child errors.
export async function readOperator(socket, root=process.cwd()){
 if(process.platform!=='win32')return null;
 const script=[
  systemModules,
  "$ErrorActionPreference='Stop'",
  "try {",
  "$tcp=@(Get-NetTCPConnection -LocalAddress 127.0.0.1 -RemoteAddress 127.0.0.1 -LocalPort $env:CLIENT_PORT -RemotePort $env:SERVER_PORT -State Established)",
  "if($tcp.Count -ne 1){exit 3}",
  "$client=Get-CimInstance Win32_Process -Filter ('ProcessId='+$tcp[0].OwningProcess)",
  "$owner=Invoke-CimMethod -InputObject $client -MethodName GetOwnerSid",
  "if($owner.Sid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value){exit 3}",
  "} catch {exit 3}",
  "try {",
  "$saved=Get-Content -LiteralPath 'config/secrets.local.json' -Raw | ConvertFrom-Json",
  "$value=ConvertTo-SecureString $saved.DNMS_CALL_OPERATOR_TOKEN",
  "[Console]::Write([Net.NetworkCredential]::new('', $value).Password)",
  "} catch {exit 4}"
 ].join('\n');
 try{
  const {stdout}=await promisify(execFile)(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
   ['-NoProfile','-NonInteractive','-Command',script],
   {cwd:root,windowsHide:true,timeout:15000,maxBuffer:8192,
    env:{...process.env,CLIENT_PORT:String(socket.remotePort),SERVER_PORT:String(socket.localPort)}});
  return stdout;
 }catch(error){return error.code===3?null:'';}
}

export function callAuth(load=readOperator,request=fetch){
 return async (req,res)=>{
  function send(status,data={}){
   res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
   res.end(JSON.stringify(data));
  }
  const h=req.headers;
  if(req.method!=='POST'||req.socket.remoteAddress!=='127.0.0.1'||
     !['127.0.0.1:5173','localhost:5173'].includes(h.host)||h.origin!=='http://'+h.host||
     h['sec-fetch-site']!=='same-origin'||h['x-dnms-call']!=='1'||h['content-type']!=='application/json')
   return send(403);
  const admit=req.url==='/call-admit';
  if(!admit&&req.url!=='/call-renew')return send(404);
  let body;
  try{
   let raw='';
   for await(const chunk of req){raw+=chunk;if(raw.length>256)return send(413);}
   body=JSON.parse(raw);
   if(!body||Object.keys(body).length!==2||!['x','line'].includes(body.channel)||
      !(admit?typeof body.code==='string'&&/^\d{6}$/.test(body.code):typeof body.lease==='string'&&uuid.test(body.lease)))
    return send(400);
  }catch{return send(400);}
  try{
   const key=await load(req.socket);
   if(key===null)return send(403);
   if(typeof key!=='string'||! /^[!-~]+$/.test(key))return send(503,{error:'operator_unavailable'});
   if(res.destroyed)return;
   const upstream=await request(worker+req.url,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',Origin:h.origin},
    body:JSON.stringify(body)
   });
   if(!upstream.ok){
    let reason;
    try{const data=await upstream.json();if(['invalid_code','code_expired','code_used','billing_unavailable'].includes(data?.error))reason=data.error;}catch{}
    const status=[400,402,403,429,503].includes(upstream.status)?upstream.status:502;
    return send(status,reason?{error:reason}:status===403?{error:'operator_rejected'}:status===503?{error:'billing_unavailable'}:{});
   }
   const {lease,until,remaining,level}=await upstream.json();
   if(typeof lease!=='string'||!uuid.test(lease)||lease===key||(!admit&&lease!==body.lease)||
      !Number.isSafeInteger(until)||until<=Date.now()||until>Date.now()+65000||
      !limits.has(level)||!Number.isSafeInteger(remaining)||remaining<1||remaining>limits.get(level))
    return send(502);
   return send(200,{lease,until,remaining,level});
  }catch{return send(502);}
 };
}
