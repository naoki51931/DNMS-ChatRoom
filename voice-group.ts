export function groupVoiceOrder(ids:number[],text:string,name:(id:number)=>string,offset:number,limit=3){
 const unique=[...new Set(ids)].slice(0,24);
 if(!unique.length)return [];
 const start=((offset%unique.length)+unique.length)%unique.length;
 const rotated=unique.slice(start).concat(unique.slice(0,start));
 const mentioned=rotated.filter(id=>text.includes('@'+name(id))||text.includes('@'+String(id)+' '));
 return [...mentioned,...rotated.filter(id=>!mentioned.includes(id))].slice(0,Math.max(1,Math.min(24,limit)));
}
