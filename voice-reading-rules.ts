export function applyReadingDictionary(text:string,dictionary:Record<string,string>):string{
 const words=Object.keys(dictionary).filter(Boolean).sort((a,b)=>b.length-a.length);
 let output='';for(let i=0;i<text.length;){const word=words.find(w=>text.startsWith(w,i));if(word){output+=dictionary[word];i+=word.length;}else{output+=text[i];i++;}}return output;
}
export function validReading(text:string,reading:string):boolean{
 return !!reading.trim()&&reading.length<=Math.max(100,text.length*12)&&!/[\p{Script=Han}A-Za-z0-9]/u.test(reading);
}
