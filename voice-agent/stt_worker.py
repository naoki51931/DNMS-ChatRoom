import subprocess
import threading
import queue
import time

class Worker:
    def __init__(self):
        self.proc=None
        self.key=None
        self.messages=None

    def close(self):
        p=self.proc
        self.proc=None
        self.key=None
        if p is not None:
            if p.poll() is None:p.kill()
            p.wait(timeout=5)
            p.stdin.close()
            p.stdout.close()

    def read(self,event,deadline):
        while not event.is_set():
            remaining=deadline-time.monotonic()
            if remaining<=0:raise TimeoutError("STT worker timeout")
            try:
                value=self.messages.get(timeout=min(.1,remaining))
                if isinstance(value,Exception):raise value
                return value
            except queue.Empty:pass
        raise InterruptedError("Capture cancelled")

    def transcribe(self,engine,model,path,event):
        engine=(engine,) if isinstance(engine,str) else tuple(engine)
        deadline=time.monotonic()+60
        try:
            if event.is_set():raise InterruptedError()
            if self.proc is None or self.proc.poll() is not None or self.key!=(engine,model):
                self.close()
                p=subprocess.Popen([*engine,"--stt-worker",model],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
                self.proc=p
                self.key=(engine,model)
                messages=queue.Queue(maxsize=4)
                self.messages=messages
                def pump():
                    try:
                        line=p.stdout.readline(128).strip()
                        if line!=b"READY":raise RuntimeError("STT startup failed")
                        messages.put(b"READY")
                        while True:
                            line=p.stdout.readline(128).strip()
                            if not line:raise EOFError("STT exited")
                            if line==b"ERROR":raise RuntimeError("STT inference failed")
                            if not line.startswith(b"OK "):raise ValueError("Invalid STT frame")
                            n=int(line[3:])
                            if not 0<=n<=65536:raise ValueError("Invalid STT length")
                            value=p.stdout.read(n)
                            if len(value)!=n:raise EOFError("Truncated STT frame")
                            messages.put(value)
                    except Exception as exc:messages.put(exc)
                threading.Thread(target=pump,daemon=True).start()
                self.read(event,deadline)
            if "\n" in path or "\r" in path:raise ValueError("Invalid path")
            self.proc.stdin.write(path.encode("utf-8")+b"\n")
            self.proc.stdin.flush()
            return self.read(event,deadline)
        except Exception:
            self.close()
            raise
