import unittest
import json
from python_stt import open_input

class FakeSD:
    class PortAudioError(Exception): pass
    def __init__(self,fail_all=False): self.attempts=[];self.fail_all=fail_all
    def query_hostapis(self): return [{"name":"Windows WASAPI"}]
    def query_devices(self,index=None):
        devices=[{"name":"CABLE Output","hostapi":0,"max_input_channels":2,"default_samplerate":48000},
                 {"name":"Mic","hostapi":0,"max_input_channels":1,"default_samplerate":16000}]
        return devices if index is None else devices[index]
    def check_input_settings(self,**kwargs): pass
    def InputStream(self,**kwargs):
        self.attempts.append(kwargs)
        if self.fail_all or kwargs["channels"]==2: raise self.PortAudioError()
        return FakeStream()
class FakeStream:
    def start(self): pass
    def close(self): pass

class TestCapture(unittest.TestCase):
    endpoint=json.dumps({"name":"CABLE Output","hostapi":"Windows WASAPI"})
    def test_native_rate_and_same_device_fallback(self):
        sd=FakeSD()
        _,rate=open_input(sd,self.endpoint)
        self.assertEqual(rate,48000)
        self.assertEqual([(d["device"],d["samplerate"],d["channels"],d["blocksize"]) for d in sd.attempts],[(0,48000,2,0),(0,48000,1,0)])
    def test_no_fallback_to_microphone(self):
        sd=FakeSD(True)
        with self.assertRaisesRegex(RuntimeError,"DNMS_CAPTURE_OPEN_FAILED"):
            open_input(sd,self.endpoint)
        self.assertEqual({d["device"] for d in sd.attempts},{0})

if __name__=="__main__": unittest.main()
