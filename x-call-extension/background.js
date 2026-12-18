import {xCallTarget} from './target.js';
let active=false;
const allowed=new Set(['http://127.0.0.1:5173','http://localhost:5173']);
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function dial(url){
 const target=xCallTarget(url);
 if(!target||target.kind!=='dm')return {status:'invalid'};
 const tab=await chrome.tabs.create({url:target.url,active:true});
 if(tab.id===undefined)return {status:'manual'};
 const deadline=Date.now()+20000;
 while(Date.now()<deadline){
  const current=await chrome.tabs.get(tab.id);
  if(current.status==='complete'){
   // No redirect or recipient change is allowed.
   if(xCallTarget(current.url)?.url!==target.url)return {status:'manual'};
   const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:async expected=>{
    const same=()=>location.origin==='https://x.com'&&location.pathname.replace(/\/$/,'')===new URL(expected).pathname;
    const labels=new Set(['audio call','start audio call','voice call','start voice call','音声通話','音声通話を開始','音声通話を発信']);
    const find=()=>Array.from(document.querySelectorAll('button,[role="button"],[role="menuitem"]')).filter(e=>{
     if(!(e instanceof HTMLElement)||!e.getClientRects().length||e.closest('[hidden],[aria-hidden="true"]')||e.matches(':disabled,[aria-disabled="true"]'))return false;
     const style=getComputedStyle(e);if(style.visibility!=='visible'||style.display==='none'||style.pointerEvents==='none')return false;
     const label=(e.getAttribute('aria-label')||e.getAttribute('title')||e.innerText||'').trim().toLowerCase();
     return labels.has(label);
    });
    const until=Date.now()+10000;
    while(same()&&Date.now()<until){
     const candidates=find();
     if(candidates.length>1)return 'manual';
     if(candidates.length===1){
      const button=candidates[0];
      if(!window.confirm('Xの画面でログイン中のアカウント @nao7w5zz と通話相手を確認しましたか？ AI音声で発信します。相手にはAIであることを伝えてください。'))return 'cancelled';
      const fresh=find();if(!same()||fresh.length!==1||fresh[0]!==button)return 'manual';
      button.click();return 'clicked';
     }
     await new Promise(r=>setTimeout(r,250));
    }
    return 'manual';
   },args:[target.url]});
   return {status:result?.result??'manual'};
  }
  await pause(250);
 }
 return {status:'manual'};
}
chrome.runtime.onMessageExternal.addListener((message,sender,respond)=>{
 let origin;try{origin=new URL(sender.url).origin;}catch{return false;}
 if(!allowed.has(origin))return false;
 if(message?.action==='dnms-x-call-ping'){respond({status:'ready',version:chrome.runtime.getManifest().version});return false;}
 if(message?.action!=='dnms-x-audio-call')return false;
 if(active){respond({status:'busy'});return false;}
 active=true;
 dial(message.url).then(respond,e=>{console.warn('[DNMS X call]',e);respond({status:'unknown',reason:'browser-error'});}).finally(()=>{active=false;});
 return true;
});
