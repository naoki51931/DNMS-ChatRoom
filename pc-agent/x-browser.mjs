import {chromium} from 'playwright';
import {join} from 'node:path';
import {homedir} from 'node:os';
const d=JSON.parse(process.argv[2]);
const profile=join(process.env.LOCALAPPDATA||homedir(),'DNMS','x-nao7w5zz');
const {mkdir,readFile,writeFile,unlink}=await import('node:fs/promises');
await mkdir(profile,{recursive:true});
const lock=join(profile,'dnms-login-stop.json');
const stopped=await readFile(lock,'utf8').then(JSON.parse).catch(()=>null);
if(stopped&&d.action!=='login')throw Error('ログイン制限・未認証により停止中。制限解除後に手動ログインしてください。');
if(stopped&&Date.now()<stopped.until)throw Error('ログイン再試行を停止中。'+new Date(stopped.until).toLocaleString('ja-JP')+' 以降に手動で確認してください。');
const stopLogin=async(reason)=>{await writeFile(lock,JSON.stringify({reason,until:Date.now()+3600000}));};
const token=process.env.DNMS_X_ACCESS_TOKEN?.trim();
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
 if(res.ok){const result=await res.json();console.log(JSON.stringify({message:'X API投稿完了: '+result.data?.id}));process.exit(0);}
 if(res.status===401||res.status===429){await stopLogin('API認証またはレート制限');throw Error('X API制限。停止しました。');}
 if(![402,403].includes(res.status))throw Error('X API投稿失敗 HTTP '+res.status+'。再送信しません。');
 // Permission/payment errors are not retried automatically; open manual composer only.
 }else if(![402,403].includes(me.status))throw Error('X API確認失敗 HTTP '+me.status);
}
const ctx=await chromium.launchPersistentContext(profile,{channel:'chrome',headless:false,acceptDownloads:false});
let blocked=false;
const inspect=async(page)=>{
 try{const url=page.url();const body=await page.locator('body').innerText({timeout:2000});
 if(/accounts\\.google\\.com.*(?:rejected|denied)/i.test(url)||/ログインを一時的に制限|安全でない可能性|temporarily restricted|couldn.t sign you in|too many login attempts/i.test(body)){
 if(!blocked){blocked=true;await stopLogin('ブラウザ認証拒否');console.log(JSON.stringify({message:'ログイン制限検出。自動処理を停止しました。'}));await ctx.close();}
 }}catch{}
};
const timer=setInterval(()=>{for(const p of ctx.pages())void inspect(p);},1500);
try{
 const page=ctx.pages()[0]||await ctx.newPage();
 await page.goto('https://x.com/home',{waitUntil:'domcontentloaded',timeout:30000});
 const account=page.locator('[data-testid="SideNav_AccountSwitcher_Button"]');
 if(d.action==='login'){
 console.log(JSON.stringify({message:'専用ブラウザでログインし、完了後にウィンドウを閉じてください'}));
 await new Promise(resolve=>ctx.on('close',resolve));
 if(!blocked)await unlink(lock).catch(()=>{});
 }else{
 try{await account.waitFor({timeout:15000});}catch{await stopLogin('未認証');throw Error('未ログインのため停止。手動ログインしてください。');}
 if(!/(^|\s)@nao7w5zz(\s|$)/i.test(await account.innerText()))throw Error('ログイン中のアカウントが @nao7w5zz と確認できません');
 if(d.action==='history'){
 await page.goto('https://x.com/nao7w5zz',{waitUntil:'domcontentloaded'});
 await page.locator('[data-testid="tweetText"]').first().waitFor({timeout:15000});
 const seen=new Set();
 for(let i=0;i<8;i++){for(const t of await page.locator('article[data-testid="tweet"]').evaluateAll(articles=>articles.map(a=>{const author=a.querySelector('[data-testid="User-Name"]')?.innerText||'不明';const body=a.querySelector('[data-testid="tweetText"]')?.innerText||'';const time=a.querySelector('time')?.getAttribute('datetime')||'';const url=a.querySelector('a:has(time)')?.getAttribute('href')||'';return body?JSON.stringify({author,time,url,body}):'';}).filter(Boolean)))seen.add(t);if([...seen].join('\n').length>=10000)break;await page.mouse.wheel(0,700);await page.waitForTimeout(650);}
 console.log(JSON.stringify({text:[...seen].join('\n').slice(0,10000)}));
 }else{
 const id=String(d.id||'');if(['reply','repost'].includes(d.action)&&!/^\d+$/.test(id))throw Error('Invalid post ID');
 const text=String(d.text||'').slice(0,280);
 const urls={post:'https://x.com/intent/tweet?text='+encodeURIComponent(text),reply:'https://x.com/intent/tweet?in_reply_to='+id+'&text='+encodeURIComponent(text),repost:'https://x.com/intent/retweet?tweet_id='+id,dm:'https://x.com/messages'};
 if(!Object.hasOwn(urls,d.action))throw Error('Invalid action');
 await page.goto(urls[d.action],{waitUntil:'domcontentloaded'});
 console.log(JSON.stringify({message:'専用ブラウザで内容・宛先を確認し、送信してください。完了後ウィンドウを閉じてください'}));
 await new Promise(resolve=>ctx.on('close',resolve));
 }
 }
}finally{clearInterval(timer);await ctx.close().catch(()=>{});}
