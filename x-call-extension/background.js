import {xCallTarget} from './target.js';
let active=false;
const allowed=new Set(['http://127.0.0.1:5173','http://localhost:5173']);
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const chatPage=raw=>{try{const u=new URL(raw);return u.origin==='https://x.com'&&/^\/(?:messages|i\/chat)(?:\/[^/]+)?\/?$/.test(u.pathname);}catch{return false;}};
async function dial(url,useCurrent=false){
 let tab,expected;
 if(useCurrent){
  const tabs=(await chrome.tabs.query({url:['https://x.com/i/chat*','https://x.com/messages*']})).filter(t=>chatPage(t.url));
  if(tabs.length!==1)return {status:tabs.length?'multiple-tabs':'no-chat-tab'};
  tab=tabs[0];expected=tab.url;
 }else{
  const target=xCallTarget(url);
  if(!target||target.kind!=='dm')return {status:'invalid'};
  expected=target.url;tab=await chrome.tabs.create({url:expected,active:true});
 }
 if(tab.id===undefined)return {status:'manual'};
 if(useCurrent){await chrome.tabs.update(tab.id,{active:true});if(tab.windowId!==undefined)await chrome.windows.update(tab.windowId,{focused:true});}
 const deadline=Date.now()+25000;
 while(Date.now()<deadline){
  const current=await chrome.tabs.get(tab.id);
  if(current.status==='complete'){
   if(!chatPage(current.url))return {status:'manual',reason:'not-chat'};
   if(useCurrent?current.url!==expected:xCallTarget(current.url)?.url!==expected)return {status:'manual',reason:'changed-page'};
   const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:async (expected,allowCurrent)=>{
    const same=()=>location.origin==='https://x.com'&&(allowCurrent?location.href===expected:location.pathname.replace(/\/$/,'')===new URL(expected).pathname);
    const audioLabels=new Set(['audio call','start audio call','voice call','start voice call','音声通話','音声通話を開始','音声通話を発信','音声通話する']);
    const menuLabels=new Set(['call','calls','call options','audio and video calls','通話','電話','通話オプション','音声通話とビデオ通話','通話を開始']);
    const label=e=>(e.getAttribute('aria-label')||e.getAttribute('title')||e.innerText||'').trim().toLowerCase();
    const buttons=()=>Array.from(document.querySelectorAll('button,[role="button"],[role="menuitem"]')).filter(e=>{
     if(!(e instanceof HTMLElement)||!e.getClientRects().length||e.closest('[hidden],[aria-hidden="true"]')||e.matches(':disabled,[aria-disabled="true"]'))return false;
     const style=getComputedStyle(e);return style.visibility==='visible'&&style.display!=='none'&&style.pointerEvents!=='none';
    });
    const audios=()=>buttons().filter(e=>audioLabels.has(label(e)));
    // Generic phone buttons are never blindly clicked: only an explicitly marked menu.
    const menus=()=>buttons().filter(e=>menuLabels.has(label(e))&&e.getAttribute('aria-haspopup')==='menu');
    let menuOpened=false;
    const until=Date.now()+12000;
    while(same()&&Date.now()<until){
     const candidates=audios();
     if(candidates.length>1)return 'manual';
     if(candidates.length===1){
      const button=candidates[0];
      if(!window.confirm('X画面のログイン中のアカウントと現在表示中の通話相手を確認してください。AI音声で発信します。相手にAIであることを伝えてください。音声通話を発信しますか？'))return 'cancelled';
      const fresh=audios();if(!same()||fresh.length!==1||fresh[0]!==button)return 'manual';
      button.click();return 'clicked';
     }
     if(!menuOpened){const options=menus();if(options.length===1){menuOpened=true;options[0].click();}}
     await new Promise(r=>setTimeout(r,250));
    }
    return 'manual';
   },args:[expected,useCurrent]});
   return {status:result?.result??'manual'};
  }
  await pause(250);
 }
 return {status:'manual',reason:'load-timeout'};
}
chrome.runtime.onMessageExternal.addListener((message,sender,respond)=>{
 let origin;try{origin=new URL(sender.url).origin;}catch{return false;}
 if(!allowed.has(origin))return false;
 if(message?.action==='dnms-x-call-ping'){respond({status:'ready',version:chrome.runtime.getManifest().version});return false;}
 if(message?.action!=='dnms-x-audio-call')return false;
 if(active){respond({status:'busy'});return false;}
 active=true;
 dial(message.url,message.current===true).then(respond,e=>{console.warn('[DNMS X call]',e);respond({status:'unknown',reason:'browser-error'});}).finally(()=>{active=false;});
 return true;
});
