import {defineConfig} from 'vite';
import {execFile} from 'node:child_process';
import {join} from 'node:path';
export default defineConfig({plugins:[{name:'dnms-android-screen',configureServer(server){
 if(process.env.DNMS_PC_AGENT!=='1')return;
 server.middlewares.use('/__dnms/android/text',(req,res)=>{
 const host=req.headers.host??'';
 if(req.method!=='POST'||req.headers['x-dnms-screen']!=='1'||!/^127\.0\.0\.1:\d+$/.test(host)||req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
 const sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT||join(process.env.LOCALAPPDATA||'','Android','Sdk');
 const adb=join(sdk,'platform-tools','adb.exe');
 execFile(adb,['devices'],{timeout:5000},(err,out)=>{
 const devices=out?.split(/\r?\n/).filter(s=>/^emulator-\d+\s+device$/.test(s.trim())).map(s=>s.split(/\s+/)[0])??[];
 if(err||devices.length!==1){res.statusCode=503;res.end();return;}
 execFile(adb,['-s',devices[0],'shell','uiautomator','dump','/data/local/tmp/dnms-window.xml'],{timeout:15000},error=>{
 if(error){res.statusCode=503;res.end();return;}
 execFile(adb,['-s',devices[0],'shell','cat','/data/local/tmp/dnms-window.xml'],{timeout:5000,maxBuffer:2*1024*1024},(error,xml)=>{
 if(error){res.statusCode=503;res.end();return;}
 res.setHeader('Content-Type','application/xml; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(xml);
 });
 });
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
