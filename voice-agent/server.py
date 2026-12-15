"""Local authenticated browser bridge. Start with DNMS_VOICE_TOKEN set."""
import os
import json
import hmac
from http.server import BaseHTTPRequestHandler, HTTPServer
from tts import synthesize

def serve():
    token=os.environ.get("DNMS_VOICE_TOKEN","")
    if len(token)<32:
        raise SystemExit("Set DNMS_VOICE_TOKEN (32+ characters)")
    origins={"http://127.0.0.1:5173","http://localhost:5173"}
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):
            pass
        def reply(self,status,data=b"",kind="text/plain"):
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
            if self.path!="/speak" or self.headers.get("Origin") not in origins or not hmac.compare_digest(self.headers.get("Authorization",""),"Bearer "+token):
                self.reply(403); return
            try:
                n=int(self.headers.get("Content-Length","0"))
                if not 0<n<=16000: raise ValueError()
                data=json.loads(self.rfile.read(n))
                audio=synthesize(data["text"],speed=float(data.get("speed",1)),style=data.get("style","Neutral"))
                self.reply(200,audio,"audio/wav")
            except (ValueError,KeyError,TypeError):
                self.reply(400,b"Invalid request")
            except Exception:
                self.reply(502,b"TTS unavailable")
    HTTPServer(("127.0.0.1",8765),Handler).serve_forever()
if __name__=="__main__":
    serve()
