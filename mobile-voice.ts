type RecognitionResult={isFinal:boolean;[index:number]:{transcript:string}};
type Recognition={lang:string;continuous:boolean;interimResults:boolean;onresult:((e:{results:ArrayLike<RecognitionResult>})=>void)|null;onerror:((e:{error:string})=>void)|null;onend:(()=>void)|null;start():void;abort():void};
type RecognitionConstructor=new()=>Recognition;
function constructorForSpeech(){const w=window as unknown as {SpeechRecognition?:RecognitionConstructor;webkitSpeechRecognition?:RecognitionConstructor};return w.SpeechRecognition??w.webkitSpeechRecognition;}
export function mountMobileVoice(host:HTMLElement,reply:(text:string,signal:AbortSignal,remember:boolean)=>Promise<string>){
 const Ctor=constructorForSpeech();if(!('speechSynthesis'in window))return;
 const panel=document.createElement('details'),title=document.createElement('summary');title.textContent='スマホ音声会話（試験版・端末音声）';
 const notice=document.createElement('p');notice.textContent='音声認識はブラウザ提供元のサービスを利用する場合があります。認識結果を確認して送信します。';
 const input=document.createElement('input'),status=document.createElement('span'),listen=document.createElement('button'),send=document.createElement('button'),stop=document.createElement('button'),remember=document.createElement('input'),label=document.createElement('label');
 remember.type='checkbox';remember.checked=true;label.append(remember,' 会話履歴・記憶に保存');
 listen.type=send.type=stop.type='button';listen.textContent='録音';send.textContent='送信・読み上げ';stop.textContent='停止';
 let recognition:Recognition|undefined,turn:AbortController|undefined;
 const cancel=()=>{const r=recognition;recognition=undefined;r?.abort();turn?.abort();speechSynthesis.cancel();status.textContent='停止';};
 stop.onclick=cancel;document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();});window.addEventListener('pagehide',cancel);
 listen.disabled=!Ctor;if(!Ctor)status.textContent='音声認識非対応：文字入力で利用できます';
 listen.onclick=()=>{if(!Ctor||recognition||turn)return;const r=new Ctor();recognition=r;r.lang='ja-JP';r.continuous=false;r.interimResults=false;r.onresult=e=>{if(recognition!==r)return;input.value=Array.from(e.results).filter(v=>v.isFinal).map(v=>v[0].transcript).join('');};r.onerror=e=>{if(recognition===r)status.textContent=e.error;};r.onend=()=>{if(recognition===r)recognition=undefined;};try{r.start();status.textContent='認識中';}catch(e){recognition=undefined;status.textContent=String(e);}};
 send.onclick=async()=>{if(turn||recognition||!input.value.trim())return;const t=new AbortController();turn=t;status.textContent='応答待ち';try{const answer=await reply(input.value.trim(),t.signal,remember.checked);if(t.signal.aborted)return;const u=new SpeechSynthesisUtterance(answer);u.lang='ja-JP';await new Promise<void>((resolve,reject)=>{const finish=(error?:Error)=>{clearTimeout(timer);t.signal.removeEventListener('abort',abort);u.onend=u.onerror=null;error?reject(error):resolve();};const abort=()=>finish();const timer=setTimeout(()=>{finish(Error('音声再生タイムアウト'));speechSynthesis.cancel();},120000);u.onend=()=>finish();u.onerror=()=>finish(Error('音声再生失敗'));t.signal.addEventListener('abort',abort,{once:true});try{speechSynthesis.speak(u);}catch(e){finish(e instanceof Error?e:Error(String(e)));}});if(!t.signal.aborted)status.textContent='応答完了';}catch(e){if(!t.signal.aborted)status.textContent=String(e);}finally{if(turn===t)turn=undefined;}};
 panel.append(title,notice,label,listen,input,send,stop,status);host.before(panel);
}
