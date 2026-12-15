"""Explicitly approved model downloads; content-addressed shared cache."""
import hashlib
import os
import re
import tempfile
from pathlib import Path
from urllib.request import urlopen
from urllib.parse import urlsplit

def digest(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda:f.read(1024*1024),b""): h.update(block)
    return h.hexdigest()

def acquire(root, url, sha256, size, license_accepted=False):
    if not license_accepted: raise ValueError("Accept model license first")
    if urlsplit(url).scheme!="https" or not re.fullmatch("[0-9a-f]{64}",sha256) or not 0<size<=8*1024**3:
        raise ValueError("Invalid model manifest")
    root=Path(root);root.mkdir(parents=True,exist_ok=True)
    target=root/sha256
    if target.is_file() and target.stat().st_size==size and digest(target)==sha256: return target
    temporary=None
    try:
        with tempfile.NamedTemporaryFile(dir=root,delete=False) as out:
            temporary=Path(out.name);h=hashlib.sha256();total=0
            with urlopen(url,timeout=30) as response:
                if urlsplit(response.geturl()).scheme!="https": raise ValueError("Insecure redirect")
                while True:
                    block=response.read(1024*1024)
                    if not block: break
                    total+=len(block)
                    if total>size: raise ValueError("Model too large")
                    h.update(block);out.write(block)
            if total!=size or h.hexdigest()!=sha256: raise ValueError("Model integrity mismatch")
        os.replace(temporary,target)
        return target
    finally:
        if temporary is not None: temporary.unlink(missing_ok=True)
