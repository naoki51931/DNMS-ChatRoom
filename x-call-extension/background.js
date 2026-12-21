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
    // Capture metadata before opening a menu, whose options may be rendered outside the DM header.
    const contactFor=anchor=>{try{
      // Only read identity from the call header or one visible conversation link matching the exact DM URL.
      const roots=Array.from(document.querySelectorAll('[data-testid="DMConversationHeader"],[data-testid="DmConversationHeader"],[data-testid="dmConversationHeader"],[data-testid="conversationHeader"],[data-testid="chatHeader"],[data-testid="DM_Conversation_Header"],[data-testid="conversation-header"]')).filter(n=>n instanceof HTMLElement&&n.getClientRects().length&&n.contains(anchor));
      const activePath=location.pathname.replace(/\/$/,'');
      const exact=/^\/(?:messages|i\/chat)\/\d+(?:-\d+)?$/.test(activePath);
      const matching=exact?Array.from(document.querySelectorAll('a[href]')).filter(a=>{try{const u=new URL(a.href,location.origin);return u.origin==='https://x.com'&&u.pathname.replace(/\/$/,'')===activePath&&a.getClientRects().length&&a.querySelector('img');}catch{return false;}}):[];
      const header=roots.length===1?roots[0]:anchor.closest('header')||(matching.length===1?matching[0]:null);
      const profileLinks=header?Array.from(header.querySelectorAll('a[href]')).map(a=>{try{const u=new URL(a.href,location.origin);return u.origin==='https://x.com'&&/^\/[A-Za-z0-9_]{1,15}$/.test(u.pathname)&&!['home','messages','explore','notifications','settings','compose','search','i'].includes(u.pathname.slice(1).toLowerCase())?{a,handle:'@'+u.pathname.slice(1)}:null;}catch{return null;}}).filter(Boolean):[];
      const handles=[...new Set(profileLinks.map(p=>p.handle.toLowerCase()))];
      const profile=handles.length===1?profileLinks[0]:null;
      const avatarNodes=header?Array.from(header.querySelectorAll('img')).filter(img=>{try{const u=new URL(img.currentSrc||img.src);return u.origin==='https://pbs.twimg.com'&&u.pathname.startsWith('/profile_images/')&&img.getClientRects().length;}catch{return false;}}):[];
      const avatarUrls=[...new Set(avatarNodes.map(img=>img.currentSrc||img.src))];
      const avatar=avatarUrls.length===1?avatarUrls[0]:'';
      const named=header?.querySelector('[data-testid="UserName"],[data-testid="userName"],[data-testid="conversationName"],[data-testid="chatName"]');
      const name=(named?.innerText||profile?.a.innerText||(matching.length===1&&header===matching[0]?header.innerText:'')||'').split('\n')[0].trim().slice(0,120);
      const target=/^\/(?:messages|i\/chat)\/\d+(?:-\d+)?$/.test(activePath)?location.origin+activePath:profile?.handle||'';
      if(!target)return null;
      return {target,name,handle:profile?.handle||'',avatar};
    }catch{return null;}};
    let menuOpened=false,menuContact=null;
    const until=Date.now()+12000;
    while(same()&&Date.now()<until){
     const candidates=audios();
     if(candidates.length>1)return 'manual';
     if(candidates.length===1){
      const button=candidates[0];
      if(!window.confirm('X画面のログイン中のアカウントと現在表示中の通話相手を確認してください。AI音声で発信します。相手にAIであることを伝えてください。音声通話を発信しますか？'))return 'cancelled';
      const fresh=audios();if(!same()||fresh.length!==1||fresh[0]!==button)return 'manual';
      const direct=contactFor(button);const contact=direct&&(direct.name||direct.handle||direct.avatar)?direct:menuContact??direct;
      button.click();return {status:'clicked',contact};
     }
     if(!menuOpened){const options=menus();if(options.length===1){menuOpened=true;menuContact=contactFor(options[0]);options[0].click();}}
     await new Promise(r=>setTimeout(r,250));
    }
    return 'manual';
   },args:[expected,useCurrent]});
   return typeof result?.result==='object'&&result.result?.status==='clicked'?result.result:{status:result?.result??'manual'};
  }
  await pause(250);
 }
 return {status:'manual',reason:'load-timeout'};
}
async function readVerificationDM(peer,since){
 const target=xCallTarget(peer);
 if(!target||target.kind!=='dm'||!Number.isFinite(since)||Date.now()-since>300000)return {status:'invalid'};
 const tabs=(await chrome.tabs.query({url:['https://x.com/i/chat*','https://x.com/messages*']})).filter(t=>xCallTarget(t.url)?.url===target.url);
 if(tabs.length!==1||tabs[0].id===undefined)return {status:'unavailable'};
 const [result]=await chrome.scripting.executeScript({target:{tabId:tabs[0].id},func:(expected,since)=>{
  if(location.origin!=='https://x.com'||location.pathname.replace(/\/$/,'')!==new URL(expected).pathname.replace(/\/$/,''))return [];
  const rows=Array.from(document.querySelectorAll('[data-testid="messageEntry"]'));
  return rows.flatMap(row=>{
   // Require explicit incoming direction, stable ID and machine-readable timestamp.
   if(row.getAttribute('data-message-direction')!=='incoming')return [];
   const id=row.getAttribute('data-message-id'),time=row.querySelector('time[datetime]'),body=row.querySelector('[data-testid="messageText"]');
   const receivedAt=Date.parse(time?.getAttribute('datetime')||'');
   const text=body?.textContent?.normalize('NFKC').trim()||'';
   if(!id||!Number.isFinite(receivedAt)||receivedAt<since||receivedAt>Date.now())return [];
   if(!/^(?:認証番号\s*(?:[:：]|は)?\s*)?[0-9]{6}(?:\s*です[。.]?)?$/.test(text))return [];
   return [{id,channel:'x',peerId:expected,incoming:true,receivedAt,text}];
  });
 },args:[target.url,since]});
 return {status:'ok',messages:result?.result||[]};
}
chrome.runtime.onMessageExternal.addListener((message,sender,respond)=>{
 let origin;try{origin=new URL(sender.url).origin;}catch{return false;}
 if(!allowed.has(origin))return false;
 if(message?.action==='dnms-x-call-ping'){respond({status:'ready',version:chrome.runtime.getManifest().version});return false;}
 if(message?.action==='dnms-x-read-verification'){readVerificationDM(message.peer,message.since).then(respond,()=>respond({status:'unavailable'}));return true;}
 if(message?.action!=='dnms-x-audio-call')return false;
 if(active){respond({status:'busy'});return false;}
 active=true;
 dial(message.url,message.current===true).then(respond,e=>{console.warn('[DNMS X call]',e);respond({status:'unknown',reason:'browser-error'});}).finally(()=>{active=false;});
 return true;
});
