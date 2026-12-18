"""One-cable Windows call lease. The guardian outlives the bridge and restores on EOF."""
import json, os, queue, subprocess, sys, threading
from pathlib import Path
JOURNAL=Path.home()/".dnms-chatroom"/"audio-route.json"

def virtual(name):
    return any(x in (name or "").lower() for x in ("cable","vb-audio","voicemeeter","virtual"))

class Audio:
    def __init__(self):
        from pycaw.pycaw import AudioUtilities
        from pycaw.constants import ERole
        self.au=AudioUtilities
        self.roles=ERole
    def current(self,flow,role):
        return self.au.GetDeviceEnumerator().GetDefaultAudioEndpoint(flow,role).GetId()
    def name(self,id):
        return self.au.CreateDevice(self.au.GetDeviceEnumerator().GetDevice(id)).FriendlyName or ""
    def set(self,id,role):
        self.au.SetDefaultDevice(id,[self.roles(role)])
    def plan(self):
        devices=self.au.GetDeviceEnumerator().EnumAudioEndpoints(1,1)
        cable=[]
        for i in range(devices.GetCount()):
            dev=devices.Item(i)
            name=(self.au.CreateDevice(dev).FriendlyName or "").lower()
            if "cable output" in name and "vb-audio" in name:cable.append(dev.GetId())
        if len(cable)!=1:raise RuntimeError("DNMS_ROUTE_CABLE_MISSING")
        speaker=self.current(0,1)
        if not self.name(speaker) or virtual(self.name(speaker)):raise RuntimeError("DNMS_ROUTE_SPEAKER_REQUIRED")
        return [{"flow":flow,"role":role,"before":self.current(flow,role),"target":target}
                for flow,target in ((0,speaker),(1,cable[0])) for role in range(3)]

def restore(audio,plan):
    ok=True
    for row in reversed(plan):
        try:
            flow,role,before,target=(row[k] for k in ("flow","role","before","target"))
            if audio.current(flow,role)==target and before!=target:
                audio.set(before,role)
                if audio.current(flow,role)!=before:ok=False
        except Exception:ok=False
    if ok:JOURNAL.unlink(missing_ok=True)
    return ok

def apply(audio,plan):
    JOURNAL.parent.mkdir(parents=True,exist_ok=True)
    with JOURNAL.open("x",encoding="utf-8") as file:
        json.dump(plan,file);file.flush();os.fsync(file.fileno())
    try:
        for row in plan:
            if row["before"]!=row["target"]:
                audio.set(row["target"],row["role"])
                if audio.current(row["flow"],row["role"])!=row["target"]:
                    raise RuntimeError("DNMS_ROUTE_SWITCH_FAILED")
    except Exception:
        restore(audio,plan)
        raise

def guardian():
    audio=Audio()
    if JOURNAL.exists():raise RuntimeError("DNMS_ROUTE_RECOVERY_REQUIRED")
    plan=audio.plan()
    speaker=next(r["target"] for r in plan if r["flow"]==0 and r["role"]==1)
    apply(audio,plan)
    inbox=queue.Queue()
    def pump():
        try:
            for line in sys.stdin:inbox.put(line.strip())
        finally:inbox.put("END")
    threading.Thread(target=pump,daemon=True).start()
    try:
        print("READY "+json.dumps(speaker),flush=True)
        while True:
            try:command=inbox.get(timeout=30)
            except queue.Empty:break
            if command!="PING":break
    finally:
        print("RESTORED" if restore(audio,plan) else "RESTORE_FAILED",flush=True)

class Lease:
    def __init__(self):
        self.lock=threading.RLock()
        self.proc=None;self.key=None;self.speaker=None
    def start(self,key):
        with self.lock:
            if self.proc and self.proc.poll() is None:raise RuntimeError("DNMS_ROUTE_BUSY")
            p=subprocess.Popen([sys.executable,str(Path(__file__)),"--lease"],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,encoding="utf-8")
            self.proc=p;self.key=key
            messages=queue.Queue();self.messages=messages
            def pump():
                for line in p.stdout:messages.put(line.strip())
                messages.put("EXIT")
            threading.Thread(target=pump,daemon=True).start()
            try:
                line=messages.get(timeout=15)
                if not line.startswith("READY "):
                    raise RuntimeError(line if line.startswith("DNMS_ROUTE_") else "DNMS_ROUTE_SWITCH_FAILED")
                self.speaker=json.loads(line[6:])
            except Exception:
                self.end(key);raise
    def ping(self,key):
        with self.lock:
            if key!=self.key or not self.proc or self.proc.poll() is not None:raise RuntimeError("DNMS_ROUTE_EXPIRED")
            self.proc.stdin.write("PING\n");self.proc.stdin.flush()
            return self.speaker
    def end(self,key=None):
        with self.lock:
            if key is not None and key!=self.key:return True
            p=self.proc
            if p is None:return True
            self.proc=None;self.key=None;self.speaker=None
            try:
                p.stdin.close();p.wait(timeout=15)
                return not JOURNAL.exists()
            except Exception:return False

def probe():
    import pyaudiowpatch
    if JOURNAL.exists():raise RuntimeError("DNMS_ROUTE_RECOVERY_REQUIRED")
    Audio().plan()

if __name__=="__main__":
    try:
        if sys.argv[1:]==["--lease"]:guardian()
        elif sys.argv[1:]==["--probe"]:probe();print("OK")
        elif sys.argv[1:]==["--restore"]:
            if JOURNAL.exists() and not restore(Audio(),json.loads(JOURNAL.read_text(encoding="utf-8"))):raise RuntimeError("DNMS_ROUTE_RESTORE_FAILED")
            print("RESTORED")
        else:raise ValueError()
    except Exception as e:
        code=str(e)
        print(code if code in {"DNMS_ROUTE_RECOVERY_REQUIRED","DNMS_ROUTE_CABLE_MISSING","DNMS_ROUTE_SPEAKER_REQUIRED","DNMS_ROUTE_SWITCH_FAILED","DNMS_ROUTE_RESTORE_FAILED"} else "DNMS_ROUTE_SETUP_FAILED",flush=True)
        sys.exit(1)
