import {callAuth} from './pc-agent/call-auth.mjs';
import {randomBytes} from 'node:crypto';
import {mkdirSync,appendFileSync,writeFileSync} from 'node:fs';
import {defineConfig} from 'vite';
import {execFile,spawn} from 'node:child_process';
import {join} from 'node:path';
export default defineConfig({server:{fs:{deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/secrets.local.json*']}},plugins:[{name:'dnms-android-screen',configureServer(server){

 server.middlewares.use('/__dnms/voice/speak',async(req,res)=>{
 const host=req.headers.host??'';
 if(req.method!=='POST'||req.headers['x-dnms-voice']!=='1'||! /^(127\.0\.0\.1|localhost):5173$/.test(host)||req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
 try{
 let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>16000)throw Error('Request too large');}
 const d=JSON.parse(raw),text=d.reading||d.text,speed=Number(d.speed??1);
 if(typeof text!=='string'||!text.trim()||text.length>2000||!Number.isFinite(speed)||speed<0.5||speed>2)throw Error('Invalid voice parameters');
 console.info('[DNMS voice] synthesis request',new Date().toISOString());
 const base='http://127.0.0.1:5000';
 const info=await fetch(base+'/models/info',{signal:AbortSignal.timeout(10000),redirect:'error'});
 if(!info.ok)throw Error('Model list HTTP '+info.status);
 const models=await info.json() as Record<string,{model_path?:string}>;
 const id=Object.keys(models).find(k=>models[k].model_path?.replace(/\\/g,'/').split('/').includes('nao'));
 if(id===undefined)throw Error('nao model not found');
 const parts:string[]=[];let part='';
 for(const ch of text){part+=ch;if(part.length>=80||(/[。！？\n]/.test(ch)&&part.trim().length>=15)){if(part.trim())parts.push(part.trim());part='';}}
 if(part.trim())parts.push(part.trim());
 const chunks:Buffer[]=[];let fmt:Buffer|undefined;let total=0;
 for(const segment of parts){
 const query=new URLSearchParams({text:segment,model_id:id,speaker_id:'0',style:'Neutral',language:'JP',length:String(1/speed)});
 const audio=await fetch(base+'/voice?'+query,{signal:AbortSignal.timeout(180000),redirect:'error'});
 if(!audio.ok)throw Error('Style-Bert-VITS2 HTTP '+audio.status+': '+(await audio.text()).slice(0,500));
 const wav=Buffer.from(await audio.arrayBuffer());
 if(wav.length<44||wav.length>32*1024*1024||wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE')throw Error('Invalid WAV');
 let f:Buffer|undefined,d:Buffer|undefined;
 for(let p=12;p+8<=wav.length;){const n=wav.readUInt32LE(p+4),end=p+8+n;if(end>wav.length)throw Error('Truncated WAV');const tag=wav.toString('ascii',p,p+4);if(tag==='fmt ')f=wav.subarray(p+8,end);if(tag==='data')d=wav.subarray(p+8,end);p=end+(n%2);}
 if(!f||!d||f.length<16)throw Error('Missing WAV chunks');
 if(fmt&&!fmt.equals(f))throw Error('WAV format mismatch');fmt=f;total+=d.length;if(total>32*1024*1024)throw Error('Audio too large');chunks.push(d);
 }
 if(!fmt||!chunks.length)throw Error('Empty audio');
 const pad=fmt.length%2, dataPad=total%2;const header=Buffer.alloc(28+fmt.length+pad);header.write('RIFF');header.writeUInt32LE(header.length+total+dataPad-8,4);header.write('WAVEfmt ',8);header.writeUInt32LE(fmt.length,16);fmt.copy(header,20);header.write('data',20+fmt.length+pad);header.writeUInt32LE(total,24+fmt.length+pad);
 const bytes=Buffer.concat([header,...chunks,Buffer.alloc(dataPad)]);
 console.info('[DNMS voice] synthesis OK',bytes.length,'bytes');
 res.setHeader('Content-Type','audio/wav');res.setHeader('Cache-Control','no-store');res.end(bytes);
 }catch(e){console.warn('[DNMS voice] synthesis failed',e instanceof Error?e.name:'Error');res.statusCode=502;res.end(String(e));}
 });
 if(process.env.DNMS_PC_AGENT!=='1')return;
 if(process.platform==='win32')server.middlewares.use('/__dnms/call',callAuth());
 // Launch exactly one installed LINE Start-menu entry; no arbitrary commands, recipient or call automation.
 server.middlewares.use('/__dnms/line/pc/open',(req,res)=>{
 const host=req.headers.host??'';
 if(req.method!=='POST'||req.headers['x-dnms-line-pc']!=='1'||! /^(127\.0\.0\.1|localhost):5173$/.test(host)||req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
 if(process.platform!=='win32'){res.statusCode=501;res.end('Windows LINE app required');return;}
 const script=String.raw`$ErrorActionPreference='Stop'; $apps=@(Get-StartApps | Where-Object { $_.Name -eq 'LINE' -and $_.AppID }); if($apps.Count -ne 1){ exit 3 }; $id=$apps[0].AppID; if($id -match '[\r\n"]'){exit 3}; Start-Process -FilePath explorer.exe -ArgumentList ('"shell:AppsFolder\'+$id+'"')`;
 execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{timeout:12000,windowsHide:true},error=>{res.setHeader('Cache-Control','no-store');if(error){res.statusCode=503;res.end('Open LINE manually from the Windows Start menu');}else{res.end('Launch requested');}});
 });
 const voiceToken=randomBytes(32).toString('hex');
 let bridge:ReturnType<typeof spawn>|undefined;
 server.httpServer?.once('close',()=>bridge?.kill());
 server.middlewares.use('/__dnms/voice/control',async(req,res)=>{
 const host=req.headers.host??'';
 if(req.method!=='POST'||req.headers['x-dnms-voice']!=='1'||!/^(127\.0\.0\.1|localhost):5173$/.test(host)||req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
 try{
 const action=(req.url??'').split('?')[0];
 if(!['/listen','/cancel','/external-check','/route-start','/route-ping','/route-end','/route-check'].includes(action))throw Error('Invalid voice action');
 let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>16000)throw Error('Request too large');}
 console.info('[DNMS voice] bridge request',action,new Date().toISOString());
 if(!bridge){
 const child=spawn(process.env.DNMS_VOICE_PYTHON||'python',[join(process.cwd(),'voice-agent','server.py')],{env:{...process.env,DNMS_VOICE_TOKEN:voiceToken},stdio:['ignore','inherit','ignore']});
 bridge=child;child.on('error',e=>{console.warn('[DNMS voice] bridge spawn failed',e.name);if(bridge===child)bridge=undefined;});child.on('exit',code=>{console.warn('[DNMS voice] bridge exit',code);if(bridge===child)bridge=undefined;});
 await new Promise(resolve=>setTimeout(resolve,1500));
 }
 const upstream=await fetch('http://127.0.0.1:8765'+action,{method:'POST',headers:{Origin:'http://'+host,Authorization:'Bearer '+voiceToken,'Content-Type':'application/json'},body:raw,signal:AbortSignal.timeout(180000),redirect:'error'});
 const body=await upstream.text();console.info('[DNMS voice] bridge response',action,upstream.status);if(action==='/external-check'&&!upstream.ok&&/^Missing settings: DNMS_[A-Z_, ]+$|^Capture endpoint check failed$|^Whisper probe failed$/.test(body))console.warn('[DNMS voice]',body);
 res.statusCode=upstream.status;res.setHeader('Content-Type',upstream.headers.get('content-type')||'text/plain');res.setHeader('Cache-Control','no-store');res.end(body);
 }catch(e){console.warn('[DNMS voice] bridge failed',e instanceof Error?e.name:'Error');res.statusCode=502;res.end(String(e));}
 });

 server.middlewares.use('/__dnms/browser/read',async(req,res)=>{
 const host=req.headers.host??'';
 if(req.method!=='POST'||req.headers['x-dnms-screen']!=='1'||!/^127\\.0\\.0\\.1:\\d+$/.test(host)||req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
 try{
 let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>4096)throw Error('URL too long');}
 const u=new URL(JSON.parse(raw).url);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('HTTP/HTTPS URL required');
 const result=await new Promise<string>((resolve,reject)=>execFile(process.execPath,[join(process.cwd(),'pc-agent','browser-read.mjs'),u.href],{timeout:65000,maxBuffer:12*1024*1024},(e,out,err)=>e?reject(Error(err.slice(0,500)||e.message)):resolve(out)));
 res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(result);
 }catch(e){res.statusCode=503;res.end(String(e));}
 });
 let xContext:{id:string;url:string;author:string;body:string;frames:string[];at:number;candidates?:{id:string;url:string;author:string;body:string}[]}|undefined;
 server.middlewares.use('/__dnms/x/context',async(req,res)=>{
 const host=req.headers.host??'',origin=req.headers.origin??'';
 if(!/^127\.0\.0\.1:\d+$/.test(host)){res.statusCode=403;res.end();return;}
 res.setHeader('Cache-Control','no-store');
 if(req.method==='GET'&&origin!==''&&origin!=='http://'+host){res.statusCode=403;res.end();return;}
 if(req.method==='GET'&&req.headers['x-dnms-screen']==='1'){
 if(!xContext||Date.now()-xContext.at>300000){res.statusCode=404;res.end('X拡張機能で投稿を取得してください');return;}
 res.setHeader('Content-Type','application/json');res.end(JSON.stringify(xContext));return;}
 if(!/^chrome-extension:\/\/[a-p]{32}$/.test(origin)){res.statusCode=403;res.end();return;}
 res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');
 if(req.method==='OPTIONS'){res.statusCode=204;res.end();return;}
 if(req.method!=='POST'){res.statusCode=405;res.end();return;}
 try{let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>12*1024*1024)throw Error('画像サイズ超過');}
 const d=JSON.parse(raw),u=new URL(d.url);
 if(u.origin!=='https://x.com'||!/^\d+$/.test(d.id)||u.pathname.match(/\/status\/(\d+)/)?.[1]!==d.id||typeof d.author!=='string'||typeof d.body!=='string'||!d.body.trim()||!Array.isArray(d.frames)||d.frames.length!==3||!d.frames.every((f:unknown)=>typeof f==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(f)))throw Error('投稿情報が不正です');
 const candidates=(Array.isArray(d.candidates)?d.candidates:[]).slice(0,20).map((c:any)=>{const url=new URL(c.url);if(url.origin!=='https://x.com'||typeof c.id!=='string'||!/^\d+$/.test(c.id)||url.pathname.match(/\/status\/(\d+)/)?.[1]!==c.id||typeof c.author!=='string'||typeof c.body!=='string'||!c.body.trim())throw Error('返信候補が不正です');return {id:c.id,url:url.href,author:c.author.slice(0,500),body:c.body.slice(0,10000)};});xContext={candidates,id:d.id,url:u.href,author:d.author.slice(0,500),body:d.body.slice(0,10000),frames:d.frames,at:Date.now()};
 res.end('OK');}catch(e){res.statusCode=400;res.end(String(e));}
 });
 let xBusy=false;
 server.middlewares.use('/__dnms/x/browser',async(req,res)=>{
 const host=req.headers.host??'';
 if(req.method!=='POST'||req.headers['x-dnms-screen']!=='1'||!/^127\.0\.0\.1:\d+$/.test(host)||req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
 if(xBusy){res.statusCode=409;res.end('X専用ブラウザを閉じてから再試行してください');return;}
 xBusy=true;
 try{
 let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>4096)throw Error('Request too large');}
 const d=JSON.parse(raw);if(!['login','history','post','reply','reply-compose','repost','dm'].includes(d.action))throw Error('Invalid action');
 const args=[join(process.cwd(),'pc-agent','x-browser.mjs'),JSON.stringify(d)];
 if(d.action==='history'){
 const result=await new Promise<string>((resolve,reject)=>execFile(process.execPath,args,{timeout:65000,maxBuffer:1024*1024},(e,out,err)=>e?reject(Error(err.slice(0,500)||e.message)):resolve(out)));
 res.setHeader('Content-Type','application/json');res.end(result);xBusy=false;
 }else{
 const child=spawn(process.execPath,args,{stdio:['ignore','pipe','pipe']});
 let responded=false;const finish=(code:number,msg:string)=>{if(responded)return;responded=true;res.statusCode=code;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({message:msg}));};
 let output='';child.stdout.on('data',chunk=>{output+=String(chunk);});
 child.stderr.on('data',chunk=>finish(503,String(chunk).slice(0,500)));
 child.on('error',e=>{xBusy=false;finish(503,e.message);});child.on('close',code=>{xBusy=false;try{if(code===0){finish(200,JSON.parse(output).message);return;}}catch{}finish(503,'X操作失敗');});
 }
 }catch(e){xBusy=false;res.statusCode=503;res.end(String(e));}
 });
 const coordinateLog:unknown[]=[];
 const logCoordinate=(entry:unknown)=>{coordinateLog.push(entry);try{const dir=join(process.cwd(),'logs');mkdirSync(dir,{recursive:true});appendFileSync(join(dir,'tomo-coordinate-'+new Date().toISOString().slice(0,10)+'.jsonl'),JSON.stringify(entry)+'\n','utf8');writeFileSync(join(dir,'tomo-coordinate-latest.json'),JSON.stringify(coordinateLog.slice(-2000),null,2),'utf8');}catch(e){console.error('Coordinate log save failed',e);}};

 server.middlewares.use('/__dnms/android/coordinate-log',(req,res)=>{
 const host=req.headers.host??'';
 if(req.method!=='POST'||req.headers['x-dnms-screen']!=='1'||!/^127\.0\.0\.1:\d+$/.test(host)||req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
 res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(coordinateLog));
 });
 let lastSend=0,sending=false,reading=false;
 server.middlewares.use('/__dnms/android/image',async(req,res)=>{
 const host=req.headers.host??'';
 if(req.method!=='POST'||req.headers['x-dnms-screen']!=='1'||!/^127\.0\.0\.1:\d+$/.test(host)||req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
 if(reading||sending){res.statusCode=409;res.end('Android操作中');return;}
 reading=true;
 try{
 let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>4096)throw Error('Request too large');}
 const d=JSON.parse(raw);if(typeof d.room!=='string'||!d.room.trim()||!Array.isArray(d.bounds)||d.bounds.length!==4||!d.bounds.every((v:unknown)=>Number.isInteger(v)&&Number(v)>=0&&Number(v)<10000))throw Error('Invalid image target');
 const adb=join(process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT||join(process.env.LOCALAPPDATA||'','Android','Sdk'),'platform-tools','adb.exe');
 const run=(exe:string,args:string[],timeout:number)=>new Promise<string>((resolve,reject)=>execFile(exe,args,{timeout,maxBuffer:24*1024*1024},(e,out)=>e?reject(Error('画像取得処理失敗: '+String(e.code??'timeout'))):resolve(out)));
 const devices=(await run(adb,['devices'],5000)).split(/\r?\n/).filter(s=>/^emulator-\d+\s+device$/.test(s.trim())).map(s=>s.split(/\s+/)[0]);
 if(devices.length!==1)throw Error('Exactly one emulator required');
 const result=await run('python',[join(process.cwd(),'pc-agent','tomo-image.py'),adb,devices[0],Buffer.from(JSON.stringify(d)).toString('base64')],240000);
 res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(result);
 }catch(e){res.statusCode=503;res.end(String(e));}finally{reading=false;}
 });
 server.middlewares.use('/__dnms/android/send',async(req,res)=>{
 const host=req.headers.host??'';
 if(req.method!=='POST'||req.headers['x-dnms-screen']!=='1'||!/^127\.0\.0\.1:\d+$/.test(host)||req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
 if(reading||sending||Date.now()-lastSend<60000){res.statusCode=429;res.end();return;}
 sending=true;
 try{
 let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>8192)throw Error('Request too large');}
 const d=JSON.parse(raw);const pkg=d.package;
 if(!['jp.naver.line.android','com.twitter.android','com.cdcraft.tomo.app'].includes(pkg)||!(pkg==='com.cdcraft.tomo.app'?d.titleId==='desc:'+d.title&&d.inputId==='class:android.widget.EditText'&&d.sendId==='desc:送信':[d.titleId,d.inputId,d.sendId].every(v=>typeof v==='string'&&v.startsWith(pkg+':id/')&&/^[a-zA-Z0-9_.:/]+$/.test(v)))||typeof d.title!=='string'||!d.title.trim()||d.title.length>240||typeof d.text!=='string'||!d.text.trim()||d.text.length>240)throw Error('Invalid target');
 const sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT||join(process.env.LOCALAPPDATA||'','Android','Sdk');const adb=join(sdk,'platform-tools','adb.exe');
 const run=(args:string[])=>new Promise<string>((resolve,reject)=>execFile(adb,args,{timeout:args.includes('instrument')?65000:5000},(e,out,stderr)=>{
 if(!e){resolve(out);return;}
 const diagnostic=out.match(/DNMS_INPUT_FAILED:[^\r\n]*/)?.[0];
 if(diagnostic){reject(Error(diagnostic));return;}
 reject(Error('ADB '+(args.includes('instrument')?'送信処理（再送前に画面確認）':'接続確認')+' / '+(e.killed?'タイムアウト': '終了コード '+String(e.code??'unknown'))+' / '+String(stderr||'').replace(/[A-Za-z0-9+/=]{24,}/g,'[redacted]').slice(0,300)));
 }));
 const devices=(await run(['devices'])).split(/\r?\n/).filter(s=>/^emulator-\d+\s+device$/.test(s.trim())).map(s=>s.split(/\s+/)[0]);
 if(devices.length!==1)throw Error('Exactly one emulator required');
 if(d.replyMode){if(!['com.cdcraft.tomo.app','jp.naver.line.android'].includes(pkg)||!['quote','mention'].includes(d.replyMode)||typeof d.replyTarget!=='string'||!d.replyTarget.trim()||d.replyTarget.length>4000)throw Error('Invalid reply target');await new Promise<void>((resolve,reject)=>execFile('python',[join(process.cwd(),'pc-agent',pkg==='jp.naver.line.android'?'line-reply.py':'tomo-reply.py'),adb,devices[0],Buffer.from(JSON.stringify(d)).toString('base64')],{timeout:60000},(e,out,stderr)=>{for(const line of out.split(/\r?\n/)){if(line.startsWith('DNMS_COORD ')){try{logCoordinate({at:new Date().toISOString(),...JSON.parse(line.slice(11))});}catch{}}}if(coordinateLog.length>2000)coordinateLog.splice(0,coordinateLog.length-2000);logCoordinate({at:new Date().toISOString(),event:'reply_result',success:!e&&out.includes('DNMS_REPLY_PREPARED')});if(e||!out.includes('DNMS_REPLY_PREPARED'))reject(Error('返信準備失敗: '+String(stderr||e?.message||out).slice(-500)));else resolve();}));}
 lastSend=Date.now();
 const b64=(v:string)=>Buffer.from(v,'utf8').toString('base64');
 const out=await run(['-s',devices[0],'shell','am','instrument','-w','-e','package',pkg,'-e','titleId',pkg==='com.cdcraft.tomo.app'?'desc64:'+b64(d.title):d.titleId,'-e','inputId',d.inputId,'-e','sendId',pkg==='com.cdcraft.tomo.app'?'desc64:'+b64('送信'):d.sendId,'-e','title64',b64(d.title),'-e','text64',b64(pkg==='jp.naver.line.android'?'【奈央】'+d.text.replace(/^\s*(?:(?:【奈央】|（奈央）|\(奈央\))\s*)+/,'').slice(0,236):d.text),'-e','send','1','dnms.helper/.ChatInput']);
 if(!out.includes('DNMS_SEND_CLICKED_INPUT_CLEARED'))throw Error('Android送信未確認（再送前に画面確認）: '+out.trim().slice(0,1500));
 res.end('DNMS_SEND_CLICKED_INPUT_CLEARED');
 }catch(e){res.statusCode=503;res.end(String(e));}finally{sending=false;}
 });
 server.middlewares.use('/__dnms/android/history-swipe',async(req,res)=>{
 const host=req.headers.host??'';if(req.method!=='POST'||req.headers['x-dnms-screen']!=='1'||!/^127\.0\.0\.1:\d+$/.test(host)||req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
 if(reading||sending){res.statusCode=409;res.end();return;}reading=true;
 try{let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>2048)throw Error('Invalid request');}const d=JSON.parse(raw);if(!Array.isArray(d.bounds)||d.bounds.length!==4||!d.bounds.every((v:unknown)=>Number.isInteger(v)&&Number(v)>=0&&Number(v)<10000)||!['older','newer'].includes(d.direction))throw Error('Invalid swipe');
 const adb=join(process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT||join(process.env.LOCALAPPDATA||'','Android','Sdk'),'platform-tools','adb.exe');const run=(args:string[])=>new Promise<string>((resolve,reject)=>execFile(adb,args,{timeout:10000},(e,out)=>e?reject(e):resolve(out)));
 const devices=(await run(['devices'])).split(/\r?\n/).filter(v=>/^emulator-\d+\s+device$/.test(v.trim()));if(devices.length!==1)throw Error('Exactly one emulator required');const id=devices[0].trim().split(/\s+/)[0];const [l,t,r,b]=d.bounds;const x=Math.round((l+r)/2),a=Math.round(t+(b-t)*.25),z=Math.round(t+(b-t)*.75);if(r-l<100||b-t<200)throw Error('Invalid scroll area');await run(['-s',id,'shell','input','swipe',String(x),String(d.direction==='older'?a:z),String(x),String(d.direction==='older'?z:a),'450']);res.end('OK');
 }catch(e){res.statusCode=503;res.end(String(e));}finally{reading=false;}
 });
 server.middlewares.use('/__dnms/android/text',(req,res)=>{
 const host=req.headers.host??'';
 if(req.method!=='POST'||req.headers['x-dnms-screen']!=='1'||!/^127\.0\.0\.1:\d+$/.test(host)||req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
 if(sending||reading){res.statusCode=409;res.end('Android操作中');return;}
 reading=true;
 const sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT||join(process.env.LOCALAPPDATA||'','Android','Sdk');
 const adb=join(sdk,'platform-tools','adb.exe');
 const fail=(message:string)=>{reading=false;res.statusCode=503;res.end(message);};
 execFile(adb,['devices'],{timeout:5000},(err,out)=>{
 const devices=out?.split(/\r?\n/).filter(s=>/^emulator-\d+\s+device$/.test(s.trim())).map(s=>s.split(/\s+/)[0])??[];
 if(err||devices.length!==1){fail(err?'ADB: '+err.message:'接続済みエミュレーターが1台必要: '+devices.length);return;}
 const dump=(attempt:number)=>execFile(adb,['-s',devices[0],'exec-out','sh','-c','uiautomator dump /data/local/tmp/dnms-window.xml >/dev/null && cat /data/local/tmp/dnms-window.xml'],{timeout:22000,maxBuffer:2*1024*1024},(error,xml,stderr)=>{
 if(error||!xml.trim().startsWith('<?xml')||!xml.includes('</hierarchy>')){if(attempt<1&&!error?.killed){setTimeout(()=>dump(attempt+1),500);return;}fail('UI dump: '+(error?.killed?'timeout; ':'')+(stderr||error?.message||'invalid XML'));return;}
 reading=false;res.setHeader('Content-Type','application/xml; charset=utf-8');res.setHeader('Cache-Control','no-store');try{const dir=join(process.cwd(),'logs');mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'android-ui-latest.xml'),xml,'utf8');}catch(e){console.warn('UI diagnostic save failed',e);} res.end(xml);
 });
 dump(0);
 });
 });
 server.middlewares.use('/__dnms/android/screen',(req,res)=>{
 const host=req.headers.host??'';
 if(req.method!=='POST'||req.headers['x-dnms-screen']!=='1'||!/^127\.0\.0\.1:\d+$/.test(host)||req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
 const sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT||join(process.env.LOCALAPPDATA||'','Android','Sdk');
 const adb=join(sdk,'platform-tools','adb.exe');
 execFile(adb,['devices'],{timeout:5000},(err,out)=>{
 const devices=out?.split(/\r?\n/).filter(s=>/^emulator-\d+\s+device$/.test(s.trim())).map(s=>s.split(/\s+/)[0])??[];
 if(err||devices.length!==1){res.statusCode=503;res.end('Exactly one emulator required');return;}
 execFile(adb,['-s',devices[0],'exec-out','screencap','-p'],{encoding:'buffer',timeout:10000,maxBuffer:8*1024*1024},(error,png)=>{
 if(error){res.statusCode=503;res.end('Capture failed');return;}
 res.setHeader('Content-Type','image/png');res.setHeader('Cache-Control','no-store');res.end(png);
 });
 });
 });
}}]});
