"""Local Style-Bert-VITS2 HTTP adapter; no external network destinations."""
import io
import math
import urllib.parse
import urllib.request
import wave

class LocalOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError("Redirects are disabled")

def synthesize(text, model_id=0, speaker_id=0, style="Neutral", speed=1.0, style_weight=1.0, port=5000):
    if not isinstance(text, str) or not text.strip() or len(text)>2000:
        raise ValueError("Invalid text")
    if not math.isfinite(speed) or not 0.5 <= speed <= 2 or not math.isfinite(style_weight) or not 0 <= style_weight <= 2:
        raise ValueError("Invalid voice parameters")
    if not isinstance(port,int) or not 1 <= port <= 65535:
        raise ValueError("Invalid port")
    query=urllib.parse.urlencode(dict(text=text,model_id=model_id,speaker_id=speaker_id,style=style,style_weight=style_weight,length=1/speed,language="JP"))
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),LocalOnly())
    with opener.open(f"http://127.0.0.1:{port}/voice?{query}",timeout=30) as response:
        data=response.read(32*1024*1024+1)
    if len(data)>32*1024*1024:
        raise ValueError("Audio too large")
    with wave.open(io.BytesIO(data),"rb") as audio:
        if not audio.getnframes():
            raise ValueError("Empty audio")
    return data
