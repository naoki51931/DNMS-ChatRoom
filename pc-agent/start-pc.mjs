import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const cwd=fileURLToPath(new URL('../',import.meta.url));
if(process.platform!=='win32'){console.error('Windows PC required');process.exit(1);}
delete process.env.DNMS_CALL_OPERATOR_TOKEN;
process.env.DNMS_PC_AGENT='1';
const children=[];
let stopping=false;
function stop(code=0){if(stopping)return;stopping=true;for(const child of children){if(child.pid&&!child.killed)child.kill();}process.exitCode=code;}
function launch(command,args){const child=spawn(command,args,{cwd,stdio:'inherit',windowsHide:false});children.push(child);child.on('error',e=>{console.error(e);stop(1);});child.on('exit',code=>stop(code??0));return child;}
const sync=spawn(process.execPath,['sync.mjs'],{cwd,stdio:'inherit'});
children.push(sync);
sync.on('error',e=>{console.error(e);stop(1);});
sync.on('exit',code=>{if(stopping)return;if(code!==0){stop(code??1);return;}launch(process.execPath,[resolve(cwd,'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--strictPort','--open']);launch(process.env.DNMS_PYTHON||'python',[resolve(cwd,'pc-agent/android_agent.py')]);});
process.on('SIGINT',()=>stop());
process.on('SIGTERM',()=>stop());
