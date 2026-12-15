"""Explicit local model acceptance test; no microphone capture or external calls."""
import argparse
import json
import subprocess
import time
from pathlib import Path
from tts import synthesize

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--engine",required=True)
    p.add_argument("--model",required=True)
    p.add_argument("--pcm",required=True,help="Known Japanese speech, raw 16kHz mono PCM16LE")
    p.add_argument("--expected",required=True,help="Expected Japanese substring")
    p.add_argument("--tts-port",type=int,default=5000)
    p.add_argument("--wav",required=True)
    a=p.parse_args()
    if not a.expected.strip():p.error("Expected text must not be empty")
    output=Path(a.wav)
    if output.exists():p.error("Refusing to overwrite WAV")
    start=time.monotonic()
    wav=synthesize("こんにちは。音声接続の確認です。",port=a.tts_port)
    tts_ms=round((time.monotonic()-start)*1000)
    with output.open("xb") as f:f.write(wav)
    start=time.monotonic()
    result=subprocess.run([a.engine,"--transcribe-pcm",a.model,a.pcm],capture_output=True,check=True,timeout=120)
    text=result.stdout.decode("utf-8").strip()
    stt_ms=round((time.monotonic()-start)*1000)
    passed=a.expected in text
    print(json.dumps({"tts_ms":tts_ms,"wav_bytes":len(wav),"stt_ms":stt_ms,"recognized":text,"expected_match":passed},ensure_ascii=False))
    return 0 if passed else 1

if __name__=="__main__":
    raise SystemExit(main())
