"""Run on the model PC only. No listening socket or public tunnel."""
import os, time, json, urllib.request, urllib.parse, urllib.error, wave, io

BASE = "https://dnms-voucher.nagineco.workers.dev/billing/account/voice-agent"
TOKEN = os.environ["DNMS_VOICE_AGENT_TOKEN"]

def request(action, job="", data=b""):
    req = urllib.request.Request(BASE, data=data, headers={
        "Authorization": "Bearer " + TOKEN, "X-Voice-Action": action,
        "X-Voice-Job": job, "Content-Type": "application/octet-stream",
        "User-Agent": "DNMS-Voice-Agent/1.0"})
    with urllib.request.urlopen(req, timeout=15) as res:
        return res.read(65536)

def synth(text):
    with urllib.request.urlopen("http://127.0.0.1:5000/models/info", timeout=15) as res:
        models = json.load(res)
    matches = [(mid, model) for mid, model in models.items()
               if str(model.get("model_path", "")).replace("\\", "/").split("/")[-2:] == ["nao", "nao.onnx"]
               and "nao" in model.get("spk2id", {})]
    if len(matches) != 1:
        raise ValueError("Nao ONNX model missing or ambiguous")
    mid, model = matches[0]
    query = urllib.parse.urlencode({"text": text, "model_id": int(mid), "speaker_id": model["spk2id"]["nao"],
                                   "style": "Neutral", "language": "JP"})
    with urllib.request.urlopen("http://127.0.0.1:5000/voice?" + query, timeout=85) as res:
        data = res.read(1800001)
    if len(data) > 1800000:
        raise ValueError("Audio too large")
    with wave.open(io.BytesIO(data)) as wav:
        if wav.getnframes() / wav.getframerate() > 30:
            raise ValueError("Audio exceeds 30 seconds")
    return data

print("[DNMS] Nao voice agent starting (Ctrl+C to stop)", flush=True)
online = False
while True:
    try:
        job = json.loads(request("poll"))
        if not online:
            print("[DNMS] Cloudflare connected - waiting for voice requests", flush=True)
            online = True
        if job.get("id"):
            try:
                print("[DNMS] Generating Nao ONNX voice...", flush=True)
                audio = synth(job["text"])
            except Exception as exc:
                print("Nao synthesis failed:", type(exc).__name__, str(exc) if isinstance(exc, ValueError) else "", flush=True)
                request("fail", job["id"])
            else:
                request("complete", job["id"], audio)
                print("[DNMS] Audio delivered - waiting for next request", flush=True)
    except urllib.error.HTTPError as exc:
        online = False
        hints = {401: "Authentication required", 403: "Check matching DNMS_VOICE_AGENT_TOKEN on PC and Cloudflare", 404: "Check Worker deployment and voice-agent route", 429: "Rate limited", 500: "Worker internal error", 503: "Service unavailable"}
        print(f"Voice bridge unavailable: HTTP {exc.code} - {hints.get(exc.code, 'Unexpected HTTP response')}", flush=True)
        exc.close()
    except Exception as exc:
        online = False
        print("Voice bridge unavailable:", type(exc).__name__, flush=True)
    time.sleep(2)
