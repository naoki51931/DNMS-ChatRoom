export async function runConversationLoop(options:{active:()=>boolean;ready:()=>boolean;capture:()=>Promise<boolean>;text:()=>string;automatic:()=>boolean;reply:()=>Promise<void>;wait:()=>Promise<void>}) {
 while(options.active()){
  if(!options.ready()){await options.wait();continue;}
  if(!options.text().trim()){
   if(!await options.capture()||!options.active())return;
  }
  if(options.automatic()&&options.text().trim()&&options.active())await options.reply();
  if(options.active()&&(!options.automatic()||!options.ready()||!options.text().trim()))await options.wait();
 }
}
