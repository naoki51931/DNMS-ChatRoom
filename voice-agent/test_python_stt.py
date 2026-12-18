import json
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch
import python_stt
sys.modules.setdefault("tts",types.SimpleNamespace(synthesize=lambda *a,**k:b""))
import server
from stt_worker import Worker

class FakeSD:
    class PortAudioError(Exception): pass
    def __init__(self,duplicate=False): self.duplicate=duplicate
    def query_hostapis(self): return [{"name":"Windows WASAPI"}]
    def query_devices(self,i=None):
        d={"name":"CABLE-B Output","hostapi":0,"max_input_channels":2,"default_samplerate":48000}
        return ([d,d] if self.duplicate else [d]) if i is None else d
    def check_input_settings(self,**kw):
        if kw["samplerate"]!=48000 or kw["channels"]!=2: raise self.PortAudioError()

class Tests(unittest.TestCase):
    def test_exact_endpoint_and_format_fallback(self):
        endpoint=json.dumps({"name":"CABLE-B Output","hostapi":"Windows WASAPI"})
        self.assertEqual(python_stt.resolve_device(FakeSD(),endpoint),(0,48000,2))
        with self.assertRaises(RuntimeError):python_stt.resolve_device(FakeSD(True),endpoint)
        with self.assertRaises(RuntimeError):python_stt.resolve_device(FakeSD(),json.dumps({"name":"microphone","hostapi":"Windows WASAPI"}))

    def test_config_only_when_native_unset(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder)
            for name in ("model.bin","config.json","tokenizer.json"):(root/name).touch()
            config=root/"stt.json"
            config.write_text(json.dumps({"model":str(root),"endpoint":{"name":"CABLE-B Output","hostapi":"Windows WASAPI"}}),encoding="utf-8")
            with patch.object(python_stt,"CONFIG",config),patch.dict(os.environ,{},clear=True):
                engine,model,endpoint,missing=server.stt_config()
                self.assertEqual(engine[0],sys.executable)
                self.assertEqual(model,str(root))
                self.assertEqual(missing,[])
                self.assertIn("CABLE-B Output",endpoint)
                os.environ["DNMS_VOICE_ENGINE"]="native.exe"
                self.assertEqual(server.stt_config()[0],["native.exe"])
                self.assertIn("DNMS_WHISPER_MODEL",server.stt_config()[3])
            config.unlink()
            with patch.object(python_stt,"CONFIG",config),patch.dict(os.environ,{},clear=True):
                self.assertEqual(len(server.stt_config()[3]),3)

    def test_worker_supports_python_command_prefix(self):
        from threading import Event
        with tempfile.TemporaryDirectory() as folder:
            script=Path(folder)/"worker.py"
            script.write_text("import sys\nout=sys.stdout.buffer\nout.write(b'READY\\n');out.flush()\nfor line in sys.stdin.buffer:\n out.write(b'OK 3\\nabc');out.flush()\n")
            worker=Worker()
            try:
                self.assertEqual(worker.transcribe([sys.executable,str(script)],"model","test.pcm",Event()),b"abc")
                self.assertEqual(worker.transcribe([sys.executable,str(script)],"model","test2.pcm",Event()),b"abc")
            finally:worker.close()

if __name__=="__main__":unittest.main()
