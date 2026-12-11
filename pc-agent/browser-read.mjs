import {chromium} from 'playwright';
const url=new URL(process.argv[2]);
if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('Invalid URL');
const browser=await chromium.launch({headless:false});
try{
 const context=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:false,permissions:[]});
 await context.route('**/*',route=>{const u=new URL(route.request().url());return ['http:','https:'].includes(u.protocol)?route.continue():route.abort();});
 const page=await context.newPage();
 await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:30000});
 await page.waitForTimeout(1500);
 const title=await page.title();
 const body=(await page.locator('body').innerText({timeout:5000})).slice(0,12000);
 await page.locator('video').first().evaluate(v=>{v.muted=true;void v.play().catch(()=>{});},{timeout:1000}).catch(()=>{});
 const frames=[];
 for(let i=0;i<3;i++){if(i)await page.waitForTimeout(1500);frames.push('data:image/jpeg;base64,'+(await page.screenshot({type:'jpeg',quality:75,timeout:5000})).toString('base64'));}
 console.log(JSON.stringify({url:page.url(),title,body,frames}));
}finally{await browser.close();}
