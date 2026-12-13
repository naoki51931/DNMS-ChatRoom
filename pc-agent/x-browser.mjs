import {chromium} from 'playwright';
import {join} from 'node:path';
import {homedir} from 'node:os';
const d=JSON.parse(process.argv[2]);
// Use the installed Chromium version rather than a stale hard-coded UA.
const probe=await chromium.launch({headless:true});
let version;
try{version=probe.version().split('.')[0];}finally{await probe.close();}
const userAgent=process.env.DNMS_X_USER_AGENT?.trim()||`Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version}.0.0.0 Safari/537.36`;
const ctx=await chromium.launchPersistentContext(join(process.env.LOCALAPPDATA||homedir(),'DNMS','x-nao7w5zz'),{headless:false,acceptDownloads:false,userAgent});
try{
 const page=ctx.pages()[0]||await ctx.newPage();
 await page.goto('https://x.com/home',{waitUntil:'domcontentloaded',timeout:30000});
 const account=page.locator('[data-testid="SideNav_AccountSwitcher_Button"]');
 if(d.action==='login'){
 console.log(JSON.stringify({message:'専用ブラウザでログインし、完了後にウィンドウを閉じてください'}));
 await new Promise(resolve=>ctx.on('close',resolve));
 }else{
 await account.waitFor({timeout:15000});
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
}finally{await ctx.close().catch(()=>{});}
