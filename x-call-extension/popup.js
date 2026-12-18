const state=document.getElementById('state');
state.textContent='拡張機能が読み込まれています';
document.getElementById('version').textContent='v'+chrome.runtime.getManifest().version+' / ID: '+chrome.runtime.id;
document.getElementById('open').addEventListener('click',()=>{chrome.tabs.create({url:'http://127.0.0.1:5173/'}).catch(e=>{state.textContent='ChatRoomを開けません: '+String(e.message??e);});});
