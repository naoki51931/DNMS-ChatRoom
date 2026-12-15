"""Opt-in local TTS soak test; does not place calls or invoke OpenRouter."""
import argparse
import json
import os
import statistics
import subprocess
import time
from urllib.request import Request, build_opener, ProxyHandler, HTTPRedirectHandler

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def working_sets(pids):
    if not pids:return {}
    if os.name!="nt":raise ValueError("PID sampling requires Windows")
    command="Get-Process -Id "+",".join(str(int(p)) for p in pids)+" -ErrorAction Stop | Select-Object Id,WorkingSet64 | ConvertTo-Json -Compress"
    result=subprocess.run(["powershell.exe","-NoProfile","-NonInteractive","-Command",command],capture_output=True,check=True,timeout=15)
    rows=json.loads(result.stdout)
    if isinstance(rows,dict):rows=[rows]
    values={str(row["Id"]):int(row["WorkingSet64"]) for row in rows}
    if set(values)!=set(map(str,pids)):raise ValueError("Missing monitored process")
    return values

def run(minutes, interval, token, pids=(), max_growth_mb=None):
    if not 1<=minutes<=480 or not 1<=interval<=300 or len(token)<32:
        raise ValueError("Invalid duration, interval or token")
    opener=build_opener(ProxyHandler({}),NoRedirect())
    deadline=time.monotonic()+minutes*60
    timings=[]; failures=0; consecutive=0
    baseline=working_sets(pids);peak=dict(baseline);latest=dict(baseline);memory_failures=0
    while time.monotonic()<deadline:
        start=time.monotonic()
        try:
            request=Request("http://127.0.0.1:8765/speak",data=json.dumps({"text":"音声動作確認です。"}).encode(),headers={"Origin":"http://127.0.0.1:5173","Authorization":"Bearer "+token,"Content-Type":"application/json"})
            with opener.open(request,timeout=40) as response:
                data=response.read(32*1024*1024+1)
            if len(data)>32*1024*1024 or len(data)<44 or data[:4]!=b"RIFF" or data[8:12]!=b"WAVE":
                raise ValueError("Invalid WAV")
            timings.append((time.monotonic()-start)*1000);consecutive=0
        except Exception as exc:
            failures+=1;consecutive+=1
            print(json.dumps({"failure":type(exc).__name__}),flush=True)
            if consecutive>=3:break
        if pids:
            try:
                latest=working_sets(pids)
                for pid,value in latest.items():peak[pid]=max(peak[pid],value)
            except Exception as exc:
                memory_failures+=1
                print(json.dumps({"memory_failure":type(exc).__name__}),flush=True)
                break
        time.sleep(max(0,min(interval,deadline-time.monotonic())))
    growth={pid:round((latest[pid]-value)/1048576,2) for pid,value in baseline.items()}
    exceeded=max_growth_mb is not None and any(v>max_growth_mb for v in growth.values())
    return {"memory_failures":memory_failures,"growth_exceeded":exceeded,"baseline_bytes":baseline,"peak_bytes":peak,"last_bytes":latest,"growth_mib":growth,"success":len(timings),"failures":failures,"median_ms":statistics.median(timings) if timings else None,"max_ms":max(timings,default=None),"scope":"local TTS and optional selected process working sets; no full call measurement"}

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--minutes",type=int,default=10)
    p.add_argument("--interval",type=int,default=10)
    p.add_argument('--pid',type=int,action='append',default=[])
    p.add_argument('--max-growth-mb',type=float)
    args=p.parse_args()
    if any(pid<=0 for pid in args.pid) or (args.max_growth_mb is not None and (not args.pid or not 0<=args.max_growth_mb<100000)):p.error('Invalid memory monitoring options')
    result=run(args.minutes,args.interval,os.environ["DNMS_VOICE_TOKEN"],args.pid,args.max_growth_mb)
    print(json.dumps(result,indent=2))
    raise SystemExit(1 if result["failures"] or result["memory_failures"] or result["growth_exceeded"] or not result["success"] else 0)
