type Listener=(line:string)=>void;
const lines:string[]=[];
const listeners=new Set<Listener>();
export function callLog(stage:string,detail=''){
 const line=new Date().toISOString()+' [DNMS call] '+stage+(detail?' | '+detail:'');
 lines.push(line);if(lines.length>200)lines.shift();
 console.info(line);for(const listener of listeners)listener(line);
}
export function callLogText(){return lines.join('\n');}
export function onCallLog(listener:Listener){listeners.add(listener);return ()=>listeners.delete(listener);}
export function callErrorKind(e:unknown){return e instanceof Error?e.name:'UnknownError';}
