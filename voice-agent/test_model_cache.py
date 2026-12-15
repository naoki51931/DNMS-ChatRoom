import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from io import BytesIO
from model_cache import acquire
class Response(BytesIO):
    def geturl(self): return "https://example.com/model"
class CacheTest(unittest.TestCase):
    def test_shared(self):
        data=b"model";sha=hashlib.sha256(data).hexdigest()
        with tempfile.TemporaryDirectory() as root, patch("model_cache.urlopen",return_value=Response(data)) as request:
            a=acquire(root,"https://example.com/model",sha,len(data),True)
            b=acquire(root,"https://example.com/model",sha,len(data),True)
            self.assertEqual(a,b);self.assertEqual(request.call_count,1)
    def test_bad_hash(self):
        with tempfile.TemporaryDirectory() as root, patch("model_cache.urlopen",return_value=Response(b"bad")):
            with self.assertRaises(ValueError): acquire(root,"https://example.com/model","0"*64,3,True)
            self.assertEqual(list(Path(root).iterdir()),[])
    def test_license(self):
        with self.assertRaises(ValueError): acquire(".","https://example.com/model","0"*64,3)
    def test_interrupted_download_retry(self):
        data=b"model";sha=hashlib.sha256(data).hexdigest()
        with tempfile.TemporaryDirectory() as root:
            with patch("model_cache.urlopen",side_effect=TimeoutError):
                with self.assertRaises(TimeoutError): acquire(root,"https://example.com/model",sha,len(data),True)
            self.assertEqual(list(Path(root).iterdir()),[])
            with patch("model_cache.urlopen",return_value=Response(data)):
                self.assertEqual(acquire(root,"https://example.com/model",sha,len(data),True).read_bytes(),data)
    def test_corrupt_cache_recovery(self):
        data=b"model";sha=hashlib.sha256(data).hexdigest()
        with tempfile.TemporaryDirectory() as root:
            (Path(root)/sha).write_bytes(b"wrong")
            with patch("model_cache.urlopen",return_value=Response(data)):
                self.assertEqual(acquire(root,"https://example.com/model",sha,len(data),True).read_bytes(),data)
