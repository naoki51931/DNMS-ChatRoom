export async function archiveTexts():Promise<string[]>{
 const db=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open('dnms-memory-archives',1);r.onupgradeneeded=()=>r.result.createObjectStore('archives');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const texts:string[]=[];
 try{
 const keys=await new Promise<IDBValidKey[]>((resolve,reject)=>{const r=db.transaction('archives').objectStore('archives').getAllKeys();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 for(const key of keys){
 if(typeof key!=='string'||!key.startsWith('chatroom/'))continue;
 const bytes=await new Promise<Uint8Array>((resolve,reject)=>{const r=db.transaction('archives').objectStore('archives').get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 if(!(bytes instanceof Uint8Array)||bytes.length<30)throw Error('Invalid archive');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),size=v.getUint32(18,true),rawSize=v.getUint32(22,true),start=30+v.getUint16(26,true)+v.getUint16(28,true);
 if(v.getUint32(0,true)!==0x04034b50||v.getUint16(8,true)!==8||start+size>bytes.length||rawSize>32*1024*1024||new TextDecoder().decode(bytes.slice(30,30+v.getUint16(26,true)))!=='memory.json')throw Error('Unsupported memory archive');
 const reader=new Blob([bytes.slice(start,start+size)]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
 const chunks:Uint8Array[]=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>rawSize)throw Error('Archive size mismatch');chunks.push(value);}}finally{await reader.cancel();}
 if(total!==rawSize)throw Error('Archive size mismatch');
 const data=JSON.parse(await new Blob(chunks).text());
 if(!Array.isArray(data.episodes))throw Error('Invalid episodes');
 for(const e of data.episodes)if(typeof e.text==='string'&&e.text.trim())texts.push(e.text);
 }
 return texts;
 }finally{db.close();}
}
