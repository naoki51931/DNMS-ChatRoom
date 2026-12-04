export const SAVE_KEY='dnms-chatroom-v1';
export const BACKUP_KEY=SAVE_KEY+'-backup';
export const SAVE_VERSION=2;
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export function parseSave(raw:string|null){
 try{const s=JSON.parse(raw??'null');return s&&(s.schemaVersion===undefined||s.schemaVersion===1||s.schemaVersion===SAVE_VERSION)&&Array.isArray(s.actors)&&s.actors.length>=1&&s.actors.length<=256&&s.actors.every((a:any)=>a&&typeof a.action==='string'&&a.items&&typeof a.items==='object'&&!Array.isArray(a.items))?s:null;}catch{return null;}
}
function assertSupported(raw:string|null){
 let v:unknown;try{v=JSON.parse(raw??'null')?.schemaVersion;}catch{return;}
 if(v!==undefined&&v!==1&&v!==SAVE_VERSION)throw new RangeError('Unsupported save version');
}
export function loadSave(store:Store){
 const raw=store.getItem(SAVE_KEY),primary=parseSave(raw);
 assertSupported(raw);
 if(primary)return {state:primary,recovered:false};
 if(raw===null)return {state:null,recovered:false};
 const state=parseSave(store.getItem(BACKUP_KEY));
 if(state)for(const a of state.actors){a.consent={decisions:{bodySimulation:'revoked',sensorySimulation:'revoked',suggestionSimulation:'revoked',memorySharing:'revoked'},history:[]};a.suggestionActive=false;if(a.body&&typeof a.body==='object'){a.body.enabled=false;a.body.signals={};a.body.sensitivity=1;}}
 return {state,recovered:!!state};
}
export function writeSave(store:Store,state:unknown){
 const next=JSON.stringify({...state as object,schemaVersion:SAVE_VERSION});if(!parseSave(next))throw Error('Invalid save');
 const previous=store.getItem(SAVE_KEY);assertSupported(previous);
 if(previous!==null&&parseSave(previous))try{store.setItem(BACKUP_KEY,previous);}catch{/* quota: prioritize current save */}
 store.setItem(SAVE_KEY,next);
}
export function resetSave(store:Store,state:unknown){
 const next=JSON.stringify({...state as object,schemaVersion:SAVE_VERSION});if(!parseSave(next))throw Error('Invalid reset');
 store.removeItem(BACKUP_KEY);store.setItem(SAVE_KEY,next);
}
