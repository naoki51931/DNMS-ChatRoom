import argparse
import json
import os
import statistics
import time
from urllib.request import Request, urlopen

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--runs",type=int,default=5,choices=range(1,31))
    args=p.parse_args()
    token=os.environ["DNMS_VOICE_TOKEN"]
    values=[]
    for _ in range(args.runs):
        request=Request("http://127.0.0.1:8765/speak",data=json.dumps({"text":"こんにちは。今日はいい天気ですね。","speed":1,"style":"Neutral"}).encode(),headers={"Authorization":"Bearer "+token,"Content-Type":"application/json","Origin":"http://127.0.0.1:5173"})
        start=time.perf_counter()
        with urlopen(request,timeout=40) as response:
            first=response.read(1)
            first_ms=(time.perf_counter()-start)*1000
            body=first+response.read(32*1024*1024)
        if not body.startswith(b"RIFF"): raise RuntimeError("Expected WAV")
        values.append((first_ms,(time.perf_counter()-start)*1000))
    print(json.dumps({"runs":values,"median_first_byte_ms":statistics.median(v[0] for v in values),"median_complete_ms":statistics.median(v[1] for v in values),"scope":"local TTS HTTP only; excludes STT, LLM and playback"},indent=2))
if __name__=="__main__": main()
