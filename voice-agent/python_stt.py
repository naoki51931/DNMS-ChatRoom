"""Optional local CPU STT backend for DNMS. No capture until a user starts a call."""
import collections
import json
import os
from pathlib import Path
import sys

CONFIG = Path.home() / ".dnms-chatroom" / "stt.json"

def read_config():
    try:
        d=json.loads(CONFIG.read_text(encoding="utf-8"))
        endpoint=d["endpoint"]
        model=d["model"]
        if not isinstance(endpoint,dict) or not all(isinstance(endpoint.get(k),str) and endpoint[k] for k in ("name","hostapi")):
            return None
        if not isinstance(model,str) or not all((Path(model)/name).is_file() for name in ("model.bin","config.json","tokenizer.json")):
            return None
        return model,json.dumps(endpoint,ensure_ascii=False)
    except (OSError,ValueError,KeyError,TypeError):
        return None

def devices(sd):
    apis=sd.query_hostapis()
    return [(i,{"name":v["name"],"hostapi":apis[v["hostapi"]]["name"]}) for i,v in enumerate(sd.query_devices()) if v["max_input_channels"]>0]

def input_formats(sd,endpoint):
    identity=json.loads(endpoint)
    matches=[i for i,d in devices(sd) if d==identity]
    if len(matches)!=1:
        raise RuntimeError("Configured input is missing or ambiguous; rerun setup")
    i=matches[0]
    info=sd.query_devices(i)
    # WASAPI shared mode is most reliable at the endpoint native mix rate.
    wasapi="WASAPI" in identity["hostapi"]
    rates=[int(info["default_samplerate"]),16000] if wasapi else [16000,int(info["default_samplerate"])]
    for rate in dict.fromkeys(rates):
        for channels in ([2,1] if wasapi else [1,2]):
            if channels>info["max_input_channels"]:
                continue
            try:
                sd.check_input_settings(device=i,channels=channels,dtype="float32",samplerate=rate)
                yield i,rate,channels
            except (ValueError,sd.PortAudioError):
                pass

def resolve_device(sd,endpoint):
    try: return next(input_formats(sd,endpoint))
    except StopIteration: raise RuntimeError("Unsupported input format") from None

def open_input(sd,endpoint):
    for i,rate,channels in input_formats(sd,endpoint):
        stream=None
        try:
            # Let PortAudio choose its host buffer size; read fixed-size chunks instead.
            stream=sd.InputStream(device=i,samplerate=rate,channels=channels,dtype="float32",blocksize=0,latency="high")
            stream.start()
            return stream,rate
        except (ValueError,sd.PortAudioError):
            if stream is not None: stream.close()
    raise RuntimeError("DNMS_CAPTURE_OPEN_FAILED")

def load_model(path):
    from faster_whisper import WhisperModel
    return WhisperModel(path,device="cpu",compute_type="int8",cpu_threads=4,local_files_only=True)

def setup():
    import sounddevice as sd
    from faster_whisper.utils import download_model
    options=devices(sd)
    if not options: raise RuntimeError("No input devices")
    print("LINE/Xのスピーカー出力につながる仮想録音デバイスを選択してください。奈央の音声出力用ケーブルや物理マイクは選ばないでください。")
    for i,d in options: print(f'{i}: {d["name"]} [{d["hostapi"]}]')
    chosen=int(input("録音デバイス番号: ").strip())
    endpoint=next((d for i,d in options if i==chosen),None)
    if endpoint is None: raise ValueError("Invalid input device")
    print("Selected:",endpoint["name"],endpoint["hostapi"])
    resolve_device(sd,json.dumps(endpoint,ensure_ascii=False))
    if input("多言語Whisper baseを取得・再利用し、設定を保存しますか？ [y/N] ").strip().lower()!="y":
        print("Cancelled");return
    model=str(Path(download_model("base")).resolve())
    load_model(model)
    CONFIG.parent.mkdir(parents=True,exist_ok=True)
    tmp=CONFIG.with_suffix(".tmp")
    tmp.write_text(json.dumps({"model":model,"endpoint":endpoint},ensure_ascii=False,indent=2),encoding="utf-8")
    os.replace(tmp,CONFIG)
    print("DNMS Python STT setup OK. ChatRoomを再起動してください。")

def record(path,seconds,endpoint,detect,loopback=False):
    import sounddevice as sd
    import numpy as np
    pc_test=endpoint=="DNMS_PC_MIC" and not loopback
    peak=0.0
    if loopback:
        from speaker_loopback import open_loopback
        stream,rate=open_loopback(endpoint)
    else:
        if endpoint=="DNMS_PC_MIC":
            options=[d for _,d in devices(sd) if not any(x in d["name"].lower() for x in ("cable","vb-audio","virtual","voicemeeter","stereo mix")) and any(x in d["name"].lower() for x in ("microphone","mic","マイク"))]
            options.sort(key=lambda d:("realtek" not in d["name"].lower(),"WASAPI" not in d["hostapi"]))
            if not options: raise RuntimeError("DNMS_CAPTURE_OPEN_FAILED")
            endpoint=json.dumps(options[0],ensure_ascii=False)
            print("[DNMS PC mic] "+options[0]["name"],file=sys.stderr)
        stream,rate=open_input(sd,endpoint)
    frames=max(1,round(rate*.03))
    blocks=collections.deque(maxlen=16)
    collected=[]
    started=False
    quiet=0
    count=max(1,round(seconds*rate/frames))
    consecutive_overflows=0
    try:
        for _ in range(count):
            try: data,overflow=stream.read(frames)
            except sd.PortAudioError: raise RuntimeError("DNMS_CAPTURE_READ_FAILED") from None
            consecutive_overflows=consecutive_overflows+1 if overflow else 0
            if consecutive_overflows>=5: raise RuntimeError("DNMS_CAPTURE_OVERFLOW")
            mono=data.mean(axis=1)
            if pc_test:
                peak=max(peak,float(np.sqrt(np.mean(mono*mono))))
                mono=np.clip(mono*6,-1,1)
            if not detect:
                collected.append(mono);continue
            loud=float(np.sqrt(np.mean(mono*mono)))>=(.006 if pc_test else .008)
            if not started:
                blocks.append(mono)
                if loud:
                    started=True
                    collected.extend(blocks)
                continue
            collected.append(mono)
            quiet=0 if loud else quiet+1
            if quiet>=(30 if pc_test else 24): break
    finally:
        stream.close()
    if pc_test: print(f"[DNMS PC mic] peak RMS={peak:.5f}, gain=6",flush=True,file=sys.stderr)
    if not collected:
        Path(path).write_bytes(b"");return
    samples=np.concatenate(collected)
    if rate!=16000:
        # PyAV resampling supplies a filtered 16 kHz mono signal for Whisper.
        import av
        frame=av.AudioFrame.from_ndarray(samples.reshape(1,-1).astype("float32"),format="fltp",layout="mono")
        frame.sample_rate=rate
        resampler=av.AudioResampler(format="s16",layout="mono",rate=16000)
        chunks=resampler.resample(frame)+resampler.resample(None)
        pcm=np.concatenate([f.to_ndarray().reshape(-1) for f in chunks]).astype("<i2") if chunks else np.empty(0,dtype="<i2")
    else:
        pcm=(np.clip(samples,-1,1)*32767).astype("<i2")
    Path(path).write_bytes(pcm.tobytes())

def worker(path):
    import numpy as np
    model=load_model(path)
    out=sys.stdout.buffer
    out.write(b"READY\n");out.flush()
    for line in sys.stdin.buffer:
        try:
            pcm=np.fromfile(line.decode("utf-8").rstrip("\r\n"),dtype="<i2").astype("float32")/32768
            segments,_=model.transcribe(pcm,language="ja",beam_size=3,condition_on_previous_text=False,vad_filter=True,vad_parameters={"threshold":0.35,"min_speech_duration_ms":100,"min_silence_duration_ms":350,"speech_pad_ms":400})
            result="".join(seg.text for seg in segments).strip().encode("utf-8")
            if len(result)>65536: raise ValueError("STT result too large")
            out.write(b"OK "+str(len(result)).encode()+b"\n"+result);out.flush()
        except Exception:
            out.write(b"ERROR\n");out.flush();return

def main(args):
    if args==["--setup"]: setup();return
    if len(args)==2 and args[0]=="--check-capture":
        import sounddevice as sd
        resolve_device(sd,args[1]);return
    if len(args)==2 and args[0]=="--probe-stt": load_model(args[1]);return
    if len(args)==2 and args[0]=="--stt-worker": worker(args[1]);return
    if len(args)==4 and args[0] in ("--record-pcm","--record-utterance","--record-loopback"):
        seconds=int(args[2])
        if not 1<=seconds<=10: raise ValueError("Invalid capture duration")
        record(args[1],seconds,args[3],args[0]!="--record-pcm",args[0]=="--record-loopback");return
    raise ValueError("Invalid command")

if __name__=="__main__":
    try: main(sys.argv[1:])
    except Exception as exc:
        print("DNMS Python STT:",type(exc).__name__,str(exc),file=sys.stderr)
        sys.exit(1)
