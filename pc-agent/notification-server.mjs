import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {timingSafeEqual} from 'node:crypto';
const key=process.env.DNMS_NOTIFICATION_TOKEN||'';
if(key.length<32)throw Error('Set DNMS_NOTIFICATION_TOKEN (32+ characters)');
const file=join(process.env.LOCALAPPDATA||homedir(),'DNMS','notifications.jsonl');
createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 const a=Buffer.from(req.headers.authorization||''),b=Buffer.from('Bearer '+key);
 if(a.length!==b.length||!timingSafeEqual(a,b)){res.writeHead(401).end();return;}
 if(req.method!=='GET'||req.url!=='/notifications'){res.writeHead(404).end();return;}
 try{const raw=await readFile(file,'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;});const rows=raw.trim().split('\n').filter(Boolean).slice(-200).reverse().map(JSON.parse);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(rows));}catch{res.writeHead(500).end();}
}).listen(8789,'127.0.0.1');
