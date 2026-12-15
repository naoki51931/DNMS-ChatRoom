import io
import unittest
import wave
from unittest.mock import patch, MagicMock
from tts import synthesize

class TtsTests(unittest.TestCase):
    def test_invalid(self):
        for text,speed in [("",1),("hello",0),("hello",float("nan"))]:
            with self.assertRaises(ValueError):
                synthesize(text,speed=speed)
    @patch("tts.urllib.request.build_opener")
    def test_request(self,build):
        buf=io.BytesIO()
        with wave.open(buf,"wb") as w:
            w.setparams((1,2,24000,0,"NONE","not compressed"))
            w.writeframes(b"\x00\x00")
        response=MagicMock()
        response.__enter__.return_value.read.return_value=buf.getvalue()
        build.return_value.open.return_value=response
        self.assertEqual(synthesize("こんにちは",speed=2),buf.getvalue())
        url=build.return_value.open.call_args.args[0]
        self.assertIn("length=0.5",url)
        self.assertTrue(url.startswith("http://127.0.0.1:5000/voice?"))
if __name__=="__main__":
    unittest.main()
