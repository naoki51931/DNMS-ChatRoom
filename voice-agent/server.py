"""Local authenticated browser bridge. Start with DNMS_VOICE_TOKEN set."""
import os
import sys
import json
import hmac
import subprocess
import tempfile
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock, Event
from concurrent.futures import ThreadPoolExecutor
import re
import time
from tts import synthesize
from stt_worker import Worker
from python_stt import read_config
from audio_route import Lease

def probe_route():
    r=subprocess.run([sys.executable,str(Path(__file__).with_name("audio_route.py")),"--probe"],capture_output=True,text=True,timeout=15)
    if r.returncode:raise RuntimeError(r.stdout.strip() or "DNMS_ROUTE_SETUP_FAILED")
import atexit

def stt_config():
    engine=os.environ.get("DNMS_VOICE_ENGINE")
    model=os.environ.get("DNMS_WHISPER_MODEL")
    endpoint=os.environ.get("DNMS_CAPTURE_ENDPOINT")
    if not any((engine,model,endpoint)):
        config=read_config()
        if config:
            model,endpoint=config
            return [sys.executable,str(Path(__file__).with_name("python_stt.py"))],model,endpoint,[]
    missing=[name for name,value in (("DNMS_VOICE_ENGINE",engine),("DNMS_WHISPER_MODEL",model),("DNMS_CAPTURE_ENDPOINT",endpoint)) if not value]
    return [engine] if engine else [],model,endpoint,missing

def serve():
    token=os.environ.get("DNMS_VOICE_TOKEN","")
    if len(token)<32:
        raise SystemExit("Set DNMS_VOICE_TOKEN (32+ characters)")
    origins={"http://127.0.0.1:5173","http://localhost:5173"}
    worker=Worker()
    atexit.register(worker.close)
    route=Lease()
    atexit.register(route.end)
    operation=Lock()
    state_lock=Lock()
    cancelled={}
    def run_capture(command,timeout,event):
        with subprocess.Popen(command,stdout=subprocess.PIPE,stderr=subprocess.PIPE) as proc:
            deadline=time.monotonic()+timeout
            try:
                while True:
                    if event.is_set(): raise InterruptedError('Capture cancelled')
                    remaining=deadline-time.monotonic()
                    if remaining<=0: raise TimeoutError('Capture timeout')
                    try:
                        stdout,stderr=proc.communicate(timeout=min(.1,remaining))
                        if event.is_set(): raise InterruptedError('Capture cancelled')
                        if proc.returncode:
                            diagnostic=stderr.decode('utf-8',errors='replace')
                            for code in ('DNMS_CAPTURE_OPEN_FAILED','DNMS_CAPTURE_READ_FAILED','DNMS_CAPTURE_OVERFLOW'):
                                if 'DNMS Python STT: RuntimeError '+code in diagnostic.splitlines():
                                    raise RuntimeError(code)
                            raise RuntimeError('DNMS_CAPTURE_FAILED')
                        return stdout
                    except subprocess.TimeoutExpired: pass
            finally:
                if proc.poll() is None: proc.kill();proc.communicate()
    def event_for(key):
        with state_lock:
            now=time.monotonic()
            for k,(stamp,_) in list(cancelled.items()):
                if now-stamp>300: del cancelled[k]
            if key not in cancelled:
                if len(cancelled)>=2048: raise ValueError('Too many capture IDs')
                cancelled[key]=(now,Event())
            return cancelled[key][1]
    class Handler(BaseHTTPRequestHandler):
        timeout=15
        def log_message(self,*args):
            pass
        def reply(self,status,data=b"",kind="text/plain"):
            print(f'[DNMS voice bridge] {self.path} HTTP {status}',flush=True)
            self.send_response(status)
            origin=self.headers.get("Origin")
            if origin in origins:
                self.send_header("Access-Control-Allow-Origin",origin)
                self.send_header("Vary","Origin")
            self.send_header("Content-Type",kind)
            self.send_header("Content-Length",str(len(data)))
            self.send_header("Cache-Control","no-store")
            self.end_headers()
            self.wfile.write(data)
        def do_OPTIONS(self):
            if self.headers.get("Origin") not in origins:
                self.reply(403); return
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin",self.headers["Origin"])
            self.send_header("Access-Control-Allow-Methods","POST")
            self.send_header("Access-Control-Allow-Headers","Content-Type, Authorization")
            self.end_headers()
        def do_POST(self):
            if self.path not in {"/speak","/listen","/health","/external-check","/cancel","/route-start","/route-ping","/route-end","/route-check"} or self.headers.get("Origin") not in origins or not hmac.compare_digest(self.headers.get("Authorization",""),"Bearer "+token):
                self.reply(403); return
            if self.path.startswith("/route-"):
                try:
                    n=int(self.headers.get("Content-Length","0"))
                    if not 0<n<=1024:raise ValueError()
                    data=json.loads(self.rfile.read(n));key=data.get("route_id")
                    if self.path=="/route-check":
                        if not read_config():raise RuntimeError("DNMS_ROUTE_WHISPER_REQUIRED")
                        probe_route()
                    else:
                        if not isinstance(key,str) or not re.fullmatch(r"[a-f0-9-]{36}",key):raise ValueError()
                        if self.path=="/route-start":
                            if not read_config():raise RuntimeError("DNMS_ROUTE_WHISPER_REQUIRED")
                            if data.get("channel") not in {"line","x"}:raise ValueError()
                            probe_route();route.start(key)
                        elif self.path=="/route-ping":route.ping(key)
                        elif not route.end(key):raise RuntimeError("DNMS_ROUTE_RESTORE_FAILED")
                    self.reply(200,b'{"ok":true}',"application/json")
                except (ValueError,KeyError,TypeError):self.reply(400,b"Invalid request")
                except Exception as exc:
                    codes={"DNMS_ROUTE_CABLE_MISSING","DNMS_ROUTE_SPEAKER_REQUIRED","DNMS_ROUTE_RECOVERY_REQUIRED","DNMS_ROUTE_SWITCH_FAILED","DNMS_ROUTE_RESTORE_FAILED","DNMS_ROUTE_BUSY","DNMS_ROUTE_EXPIRED","DNMS_ROUTE_WHISPER_REQUIRED"}
                    self.reply(502,(str(exc) if str(exc) in codes else "DNMS_ROUTE_SETUP_FAILED").encode())
                return
            if self.path=="/cancel":
                try:
                    n=int(self.headers.get('Content-Length','0'))
                    if not 0<n<=1024: raise ValueError()
                    key=json.loads(self.rfile.read(n))['capture_id']
                    if not isinstance(key,str) or not re.fullmatch(r'[a-f0-9-]{36}',key): raise ValueError()
                    event_for(key).set()
                    self.reply(200,b'{"cancelled":true}', 'application/json')
                except (ValueError,KeyError,TypeError): self.reply(400)
                return
            if not operation.acquire(blocking=False):
                self.reply(409,b"Voice engine busy"); return
            try:
                n=int(self.headers.get("Content-Length","0"))
                if not 0<n<=16000: raise ValueError()
                data=json.loads(self.rfile.read(n))
                if self.path=="/external-check":
                    engine,model,endpoint,missing=stt_config()
                    if data.get("route_id"):
                        config=read_config()
                        if not config:raise RuntimeError("Missing Python Whisper")
                        model,_=config;engine=[sys.executable,str(Path(__file__).with_name("python_stt.py"))]
                        route.ping(data["route_id"]);missing=[]
                    if missing:
                        self.reply(400,("Missing settings: "+", ".join(missing)).encode()); return
                    if data.get("channel") not in {"line","x"}: raise ValueError("Invalid external channel")
                    try:
                        if not data.get("route_id"):subprocess.run([*engine,"--check-capture",endpoint],check=True,timeout=10,capture_output=True)
                    except (OSError,subprocess.SubprocessError):
                        self.reply(502,b"Capture endpoint check failed"); return
                    try:
                        subprocess.run([*engine,"--probe-stt",model],check=True,timeout=30,capture_output=True)
                    except (OSError,subprocess.SubprocessError):
                        self.reply(502,b"Whisper probe failed"); return
                    backend="python" if len(engine)>1 else "native"
                    print(f"[DNMS voice bridge] STT backend: {backend}",flush=True)
                    self.reply(200,json.dumps({"configured":True,"backend":backend}).encode(),"application/json")
                    return
                if self.path=="/health":
                    audio=synthesize("こんにちは。",port=int(os.environ.get("DNMS_TTS_PORT","5000")))
                    self.reply(200,json.dumps({"tts":True,"wav_bytes":len(audio)}).encode(),"application/json")
                    return
                if self.path=="/listen":
                    key=data.get("capture_id")
                    if not isinstance(key,str) or not re.fullmatch(r"[a-f0-9-]{36}",key): raise ValueError()
                    event=event_for(key)
                    if event.is_set(): raise InterruptedError()
                    engine,model,endpoint,missing=stt_config()
                    routed=data.get("external") is True and data.get("route_id")
                    if routed:
                        config=read_config()
                        if not config:raise RuntimeError("DNMS_CAPTURE_FAILED")
                        model,_=config;engine=[sys.executable,str(Path(__file__).with_name("python_stt.py"))]
                        endpoint=route.ping(data["route_id"])
                    if data.get("pc_test") is True and data.get("external") is not True:
                        config=read_config()
                        if not config:raise RuntimeError("DNMS_CAPTURE_FAILED")
                        model,_=config;engine=[sys.executable,str(Path(__file__).with_name("python_stt.py"))]
                        endpoint="DNMS_PC_MIC"
                    if not engine or not model: raise RuntimeError("Missing engine/model")
                    with tempfile.TemporaryDirectory() as folder:
                        pcm=str(Path(folder)/"capture.pcm")
                        detect=data.get("endpoint_detection") is True
                        command=[*engine,"--record-loopback" if routed else ("--record-utterance" if detect else "--record-pcm"),pcm,"10" if detect else "5"]
                        if data.get("external") is True and (not endpoint or data.get("channel") not in {"line","x"}): raise ValueError("External capture endpoint required")
                        if endpoint: command.append(endpoint)
                        captures=[pcm]
                        if routed and data.get("channel")=="line" and data.get("admin_join") is True:
                            mic_pcm=str(Path(folder)/"admin.pcm")
                            mic_command=[*engine,"--record-utterance",mic_pcm,"10","DNMS_PC_MIC"]
                            with ThreadPoolExecutor(max_workers=2) as pool:
                                remote=pool.submit(run_capture,command,17,event)
                                admin=pool.submit(run_capture,mic_command,17,event)
                                remote.result()
                                admin.result()
                            captures.append(mic_pcm)
                        else:
                            run_capture(command,17,event)
                        results=[]
                        for captured in captures:
                            if Path(captured).stat().st_size==0: continue
                            try: result=worker.transcribe(engine,model,captured,event)
                            except InterruptedError: raise
                            except Exception: raise RuntimeError("DNMS_WHISPER_FAILED") from None
                            value=result.decode("utf-8").strip()
                            if value and value not in results: results.append(value)
                    self.reply(200,json.dumps({"text":"\n".join(results)},ensure_ascii=False).encode("utf-8"),"application/json; charset=utf-8")
                    return
                original=data["text"]
                reading=data.get("reading",original)
                if not isinstance(original,str) or not original.strip() or len(original)>2000: raise ValueError("Invalid original text")
                if not isinstance(reading,str) or not reading.strip() or len(reading)>2000: raise ValueError("Invalid reading")
                audio=synthesize(reading,speed=float(data.get("speed",1)),style=data.get("style","Neutral"),port=int(os.environ.get("DNMS_TTS_PORT","5000")))
                self.reply(200,audio,"audio/wav")
            except InterruptedError:
                self.reply(409,b"Capture cancelled")
            except (ValueError,KeyError,TypeError):
                self.reply(400,b"Invalid request")
            except Exception as exc:
                if self.path=="/listen":
                    codes={"DNMS_CAPTURE_OPEN_FAILED","DNMS_CAPTURE_READ_FAILED","DNMS_CAPTURE_OVERFLOW","DNMS_CAPTURE_FAILED","DNMS_WHISPER_FAILED"}
                    code=str(exc) if str(exc) in codes else ("DNMS_CAPTURE_TIMEOUT" if isinstance(exc,TimeoutError) else "DNMS_LISTEN_FAILED")
                    print("[DNMS voice bridge] "+code,flush=True)
                    self.reply(502,code.encode())
                else: self.reply(502,b"Voice engine unavailable")
            finally:
                operation.release()
    ThreadingHTTPServer(("127.0.0.1",8765),Handler).serve_forever()
if __name__=="__main__":
    serve()
