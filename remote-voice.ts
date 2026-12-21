type Recognition={lang:string;onresult:((e:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void)|null;onend:(()=>void)|null;onerror:(()=>void)|null;start():void;abort():void};
export function mountRemoteVoice(host:HTMLElement){
 const panel=document.createElement('details'),title=document.createElement('summary');title.textContent='奈央の遠隔音声通話（有料テスト）';
 const status=document.createElement('p'),input=document.createElement('input'),answer=document.createElement('p');
 const button=(label:string)=>{const b=document.createElement('button');b.type='button';b.textContent=label;return b;};
 const check=button('接続・残り枠確認'),listen=button('録音・認識'),send=button('会話する'),play=button('入力文を奈央の声で再生'),stop=button('停止');
 const demo=button('🔊 ノートPCの奈央の声を聞く');demo.style.cssText='display:block;width:100%;min-height:72px;margin:12px 0;padding:16px;font-size:20px;font-weight:bold;background:#15803d;color:white;border:1px solid #166534;border-radius:12px;';
 const demoState=document.createElement('p');demoState.setAttribute('role','status');demoState.textContent='Googleログイン後、1日3回まで無料で奈央の声を試せます。';
 const replay=document.createElement('audio');replay.controls=true;replay.hidden=true;replay.style.width='100%';let demoUrl:string|undefined;
 const notice=document.createElement('p');notice.textContent='Googleログインとテスト契約が必要です。音声認識はブラウザ提供元を利用する場合があります。音声生成1回につき30秒枠を消費します。';
 let active:AbortController|undefined,recognition:Recognition|undefined,audio:HTMLAudioElement|undefined;
 const api='https://dnms-voucher.nagineco.workers.dev/billing/account';
 async function request(path:string,body?:object,signal?:AbortSignal){
  const token=sessionStorage.getItem('dnms.billing.session');if(!token)throw Error('料金プランからGoogleログインしてください');
  const res=await fetch(api+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal});
  if(!res.ok)throw Error('遠隔音声 HTTP '+res.status+' '+(await res.text()).slice(0,160));return res;
 }
 async function refresh(){const s=await (await request('/voice-status')).json();status.textContent=(s.online?'PCオンライン':'PCオフライン')+' / '+(s.enabled?'有効':'準備中')+' / 残り '+Math.max(0,s.limitSeconds-s.usedSeconds)/60+'分';}
 check.onclick=()=>void refresh().catch(e=>{status.textContent=String(e);});
 const cancel=()=>{replay.pause();active?.abort();recognition?.abort();recognition=undefined;audio?.pause();status.textContent='停止';};
 stop.onclick=cancel;window.addEventListener('pagehide',cancel);document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();});
 const w=window as unknown as {SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};
 const Ctor=w.SpeechRecognition??w.webkitSpeechRecognition;listen.disabled=!Ctor;
 listen.onclick=()=>{if(!Ctor||active||recognition)return;const r=new Ctor();recognition=r;r.lang='ja-JP';r.onresult=e=>{if(recognition===r)input.value=Array.from(e.results).map(x=>x[0].transcript).join('');};r.onend=r.onerror=()=>{if(recognition===r)recognition=undefined;};try{r.start();}catch(e){recognition=undefined;status.textContent=String(e);}};
 async function speak(text:string,signal:AbortSignal){
  const {id}=await (await request('/voice-speak',{text},signal)).json();
  for(let i=0;i<55;i++){
   signal.throwIfAborted();await new Promise(r=>setTimeout(r,2000));signal.throwIfAborted();
   const res=await request('/voice-result',{id},signal);if(res.status===202)continue;
   const url=URL.createObjectURL(await res.blob());const a=new Audio(url);audio=a;
   try{await new Promise<void>((resolve,reject)=>{const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);resolve();};const abort=()=>{a.pause();finish();};const timer=setTimeout(()=>{a.pause();finish();},35000);a.onended=finish;a.onerror=()=>{finish();};signal.addEventListener('abort',abort,{once:true});a.play().catch(e=>{finish();reject(e);});});}finally{URL.revokeObjectURL(url);audio=undefined;}return;
  }throw Error('音声生成タイムアウト');
 }
 const history:{role:string;content:string}[]=[];
 async function run(chat:boolean){if(active||recognition||!input.value.trim())return;const t=new AbortController();active=t;try{status.textContent='処理中';let text=input.value.trim();if(chat){const messages=[{role:'system',content:'奈央として日本語80文字以内で自然に会話してください。'},...history.slice(-10),{role:'user',content:text}];const d=await (await request('/chat',{messages},t.signal)).json();const reply=d.choices?.[0]?.message?.content;if(typeof reply!=='string'||!reply.trim())throw Error('AI応答なし');history.push({role:'user',content:text},{role:'assistant',content:reply});text=reply;answer.textContent=reply;}await speak(text.slice(0,80),t.signal);if(!t.signal.aborted)await refresh();}catch(e){if(!t.signal.aborted)status.textContent=String(e);}finally{if(active===t)active=undefined;}}
 demo.onclick=async()=>{if(active||recognition)return;const t=new AbortController();active=t;demo.disabled=true;replay.pause();replay.hidden=true;if(demoUrl){URL.revokeObjectURL(demoUrl);demoUrl=undefined;}try{
 demoState.textContent='PC接続・利用枠を確認中…';const s=await (await request('/voice-status',undefined,t.signal)).json();if(!s.online||!s.enabled)throw Error('ノートPCの遠隔音声がオフラインまたは利用不可です');if(s.demoRemaining===0)throw Error('本日の無料音声テスト上限（3回）に達しました');
 demoState.textContent='奈央の音声を生成中…';const {id}=await (await request('/voice-demo',{},t.signal)).json();
 for(let i=0;i<55;i++){await new Promise(r=>setTimeout(r,2000));t.signal.throwIfAborted();const res=await request('/voice-result',{id},t.signal);if(res.status===202)continue;const blob=await res.blob();t.signal.throwIfAborted();demoUrl=URL.createObjectURL(blob);replay.src=demoUrl;replay.hidden=false;try{await replay.play();demoState.textContent='奈央の声を再生中。下の再生ボタンで再度聞けます。';}catch{demoState.textContent='音声生成完了。下の再生ボタンを押してください。';}return;}throw Error('音声生成タイムアウト');
 }catch(e){demoState.textContent=t.signal.aborted?'停止しました':String(e);}finally{if(active===t)active=undefined;demo.disabled=false;}};
 replay.onended=()=>{demoState.textContent='再生完了。下の再生ボタンで再度聞けます。';};replay.onerror=()=>{demoState.textContent='音声再生に失敗しました。';};window.addEventListener('pagehide',()=>{if(demoUrl)URL.revokeObjectURL(demoUrl);});
 send.onclick=()=>void run(true);play.onclick=()=>void run(false);panel.append(title,notice,check,status,listen,input,send,play,stop,answer);if(['localhost','127.0.0.1','[::1]'].includes(location.hostname)){host.before(panel);}else{host.before(demo,demoState,replay,panel);}
}
