"""Opt-in local TTS soak test; does not place calls or invoke OpenRouter."""
import argparse
import json
import os
import statistics
import time
from urllib.request import Request, build_opener, ProxyHandler, HTTPRedirectHandler

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def run(minutes, interval, token):
    if not 1<=minutes<=480 or not 1<=interval<=300 or len(token)<32:
        raise ValueError("Invalid duration, interval or token")
    opener=build_opener(ProxyHandler({}),NoRedirect())
    deadline=time.monotonic()+minutes*60
    timings=[]; failures=0; consecutive=0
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
        time.sleep(max(0,min(interval,deadline-time.monotonic())))
    return {"success":len(timings),"failures":failures,"median_ms":statistics.median(timings) if timings else None,"max_ms":max(timings,default=None),"scope":"local TTS only; no RAM or full call measurement"}

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--minutes",type=int,default=10)
    p.add_argument("--interval",type=int,default=10)
    args=p.parse_args()
    result=run(args.minutes,args.interval,os.environ["DNMS_VOICE_TOKEN"])
    print(json.dumps(result,indent=2))
    raise SystemExit(1 if result["failures"] or not result["success"] else 0)
