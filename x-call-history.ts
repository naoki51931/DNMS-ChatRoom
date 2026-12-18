import {xCallTarget} from './x-call-extension/target.js';
export type XCallContact={target:string;name:string;handle:string;avatar:string;at:number};
const key='dnms.x-call.history.v1';
const cleanText=(v:unknown,max=120)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max):'';
export function xAvatar(v:unknown):string{
 if(typeof v!=='string'||v.length>2048)return '';
 try{const url=new URL(v);return url.origin==='https://pbs.twimg.com'&&!url.username&&!url.password&&url.pathname.startsWith('/profile_images/')?url.href:'';}catch{return '';}
}
export function normalizeXContact(raw:unknown):XCallContact|null{
 if(!raw||typeof raw!=='object')return null;
 const d=raw as Record<string,unknown>,t=xCallTarget(typeof d.target==='string'?d.target:'');
 if(!t)return null;
 const handle=typeof d.handle==='string'&&/^@[A-Za-z0-9_]{1,15}$/.test(d.handle)?d.handle:t.kind==='profile'?t.label:'';
 const target=t.kind==='dm'?t.url:t.label;
 const at=typeof d.at==='number'&&Number.isFinite(d.at)&&d.at>0&&d.at<=Date.now()+60000?d.at:0;
 if(!at)return null;
 return {target,name:cleanText(d.name),handle,avatar:xAvatar(d.avatar),at};
}
export function mergeXContact(history:XCallContact[],raw:unknown):XCallContact[]{
 const item=normalizeXContact(raw);if(!item)return history;
 const previous=history.find(v=>v.target===item.target);
 const next={...item,name:item.name||previous?.name||'',handle:item.handle||previous?.handle||'',avatar:item.avatar||previous?.avatar||''};
 return [next,...history.filter(v=>v.target!==item.target)].sort((a,b)=>b.at-a.at).slice(0,100);
}
export function readXCallHistory():XCallContact[]{
 try{const entries:unknown=JSON.parse(localStorage.getItem(key)||'[]');if(!Array.isArray(entries))return [];
 return entries.slice(0,100).reduce<XCallContact[]>((all,entry)=>mergeXContact(all,entry),[]);}catch{return [];}
}
export function rememberXCall(raw:unknown):boolean{
 const item=normalizeXContact(raw);if(!item)return false;
 try{localStorage.setItem(key,JSON.stringify(mergeXContact(readXCallHistory(),item)));return true;}catch{return false;}
}
export function forgetXCall(target:string):boolean{
 try{localStorage.setItem(key,JSON.stringify(readXCallHistory().filter(v=>v.target!==target)));return true;}catch{return false;}
}
export function filterXContacts(history:XCallContact[],query:string){
 const q=query.trim().toLowerCase();return history.filter(v=>!q||[v.target,v.name,v.handle].some(s=>s.toLowerCase().includes(q)));
}
