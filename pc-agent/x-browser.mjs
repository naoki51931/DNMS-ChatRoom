import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
const d=JSON.parse(process.argv[2]);
const profile=join(process.env.LOCALAPPDATA||homedir(),'DNMS','x-nao7w5zz');
const {mkdir,readFile,writeFile,unlink}=await import('node:fs/promises');
await mkdir(profile,{recursive:true});
const lock=join(profile,'dnms-login-stop.json');
const stopped=await readFile(lock,'utf8').then(JSON.parse).catch(()=>null);
if(stopped&&Date.now()<stopped.until&&d.action!=='login')throw Error('ログイン制限・未認証により停止中。制限解除後に手動ログインしてください。');
if(stopped&&Date.now()<stopped.until)throw Error('ログイン再試行を停止中。'+new Date(stopped.until).toLocaleString('ja-JP')+' 以降に手動で確認してください。');
const stopLogin=async(reason)=>{await writeFile(lock,JSON.stringify({reason,until:Date.now()+3600000}));};
const token=process.env.DNMS_X_ACCESS_TOKEN?.trim();
if(token&&d.action==='dm'&&d.text&&d.id){
 const conversation=String(d.id);
 if(!/^\d+-\d+$/.test(conversation))throw Error('DM会話IDが必要です');
 const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
 const me=await fetch('https://api.x.com/2/users/me',{headers,signal:AbortSignal.timeout(15000)});
 if(!me.ok)throw Error('X認証失敗');
 const user=await me.json();
 if(user.data?.username?.toLowerCase()!=='nao7w5zz'||!conversation.split('-').includes(String(user.data.id)))throw Error('DMアカウント不一致');
 const text=String(d.text).trim();if(!text||text.length>10000)throw Error('DM本文不正');
 const res=await fetch('https://api.x.com/2/dm_conversations/'+conversation+'/messages',{method:'POST',headers,body:JSON.stringify({text}),signal:AbortSignal.timeout(20000)});
 if(!res.ok)throw Error('DM送信失敗 HTTP '+res.status+'。再送前に確認してください');
 const result=await res.json();const event=String(result.data?.dm_event_id||'');if(!/^\d+$/.test(event))throw Error('DM送信ID未確認。再送しないでください');
 const notice={id:'dm-'+event,title:'X DM返信完了',at:new Date().toISOString(),text,url:'https://x.com/messages/'+conversation};
 try{const {appendFile}=await import('node:fs/promises');await appendFile(join(profile,'..','notifications.jsonl'),JSON.stringify(notice)+'\n');if(process.env.DNMS_NOTIFICATION_INGEST_TOKEN){const n=await fetch('https://dnms-voucher.nagineco.workers.dev/notifications',{method:'POST',headers:{Authorization:'Bearer '+process.env.DNMS_NOTIFICATION_INGEST_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(notice),signal:AbortSignal.timeout(10000)});if(!n.ok)throw Error('notification failed');}else throw Error('notification token missing');}catch{console.log(JSON.stringify({message:'X DM送信完了（通知転送失敗）'}));process.exit(0);}
 console.log(JSON.stringify({message:'X DM送信完了'}));process.exit(0);
}
if(token&&['post','reply'].includes(d.action)){
 const id=String(d.id||'');
 if(d.action==='reply'&&!/^\d+$/.test(id))throw Error('Invalid post ID');
 const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
 const me=await fetch('https://api.x.com/2/users/me',{headers,signal:AbortSignal.timeout(15000)});
 if(me.status===401||me.status===429){await stopLogin('API認証またはレート制限');throw Error('X API認証・レート制限。停止しました。');}
 if(me.ok){
 const user=await me.json();
 if(user.data?.username?.toLowerCase()!=='nao7w5zz')throw Error('X APIアカウント不一致');
 const text=String(d.text||'').trim();if(!text)throw Error('投稿本文なし');
 const res=await fetch('https://api.x.com/2/tweets',{method:'POST',headers,body:JSON.stringify({text,...(d.action==='reply'?{reply:{in_reply_to_tweet_id:id}}:{})}),signal:AbortSignal.timeout(20000)});
 if(res.ok){const result=await res.json();const postId=String(result.data?.id||'');if(!/^\d+$/.test(postId))throw Error('投稿ID未確認。再送しないでください');try{const {appendFile}=await import('node:fs/promises');await appendFile(join(profile,'..','notifications.jsonl'),JSON.stringify({id:postId,title:d.action==='reply'?'X返信完了':'X投稿完了',at:new Date().toISOString(),text,url:'https://x.com/nao7w5zz/status/'+postId})+'\n');if(process.env.DNMS_NOTIFICATION_INGEST_TOKEN){const n=await fetch('https://dnms-voucher.nagineco.workers.dev/notifications',{method:'POST',headers:{Authorization:'Bearer '+process.env.DNMS_NOTIFICATION_INGEST_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({id:postId,title:d.action==='reply'?'X返信完了':'X投稿完了',text,url:'https://x.com/nao7w5zz/status/'+postId}),signal:AbortSignal.timeout(10000)});if(!n.ok)throw Error('notification HTTP '+n.status);}}catch{console.log(JSON.stringify({message:'X API投稿完了: '+postId+'（通知保存失敗）'}));process.exit(0);}console.log(JSON.stringify({message:'X API投稿完了: '+postId}));process.exit(0);}
 if(res.status===401||res.status===429){await stopLogin('API認証またはレート制限');throw Error('X API制限。停止しました。');}
 if(![402,403].includes(res.status))throw Error('X API投稿失敗 HTTP '+res.status+'。再送信しません。');
 // Permission/payment errors are not retried automatically; open manual composer only.
 }else if(![402,403].includes(me.status))throw Error('X API確認失敗 HTTP '+me.status);
}
// Open the user's ordinary Chrome session, without automation or a separate profile.
const id=String(d.id||'');
if(['reply','reply-compose','repost'].includes(d.action)&&!/^\d+$/.test(id))throw Error('Invalid post ID');
const text=String(d.text||'').slice(0,280);
if(d.action==='history')throw Error('通常Chromeモードでは履歴の自動取得はできません。Xの過去ポストを履歴欄に貼り付けてください。');
const urls={login:'https://x.com/home',post:'https://x.com/intent/tweet?text='+encodeURIComponent(text),reply:'https://x.com/intent/tweet?in_reply_to='+id+'&text='+encodeURIComponent(text),'reply-compose':'https://x.com/intent/tweet?in_reply_to='+id+'&text='+encodeURIComponent(text),repost:'https://x.com/intent/retweet?tweet_id='+id,dm:'https://x.com/messages'};
if(!Object.hasOwn(urls,d.action))throw Error('Invalid action');
const candidates=[process.env.DNMS_CHROME_PATH,...[process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA].filter(Boolean).map(p=>join(p,'Google','Chrome','Application','chrome.exe'))].filter(Boolean);
const chrome=candidates.find(p=>existsSync(p));
if(!chrome)throw Error('通常版Chromeが見つかりません。DNMS_CHROME_PATHを設定してください。');
await new Promise((resolve,reject)=>{const child=spawn(chrome,[urls[d.action]],{detached:true,stdio:'ignore'});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});
console.log(JSON.stringify({message:'通常版Chromeを開きました。@nao7w5zz と内容・宛先を確認し、手動で操作してください。ログイン制限時は再試行しないでください。'}));
