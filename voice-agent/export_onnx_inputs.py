"""Export trusted NPZ tensors into a bounded native fixture format."""
import argparse
import struct
from pathlib import Path
import numpy as np

def export(source, destination):
    with np.load(source,allow_pickle=False) as data:
        if not 1<=len(data.files)<=32:raise ValueError("Invalid tensor count")
        chunks=[b"DNMSIN01",struct.pack("<I",len(data.files))]
        total=0
        for name in data.files:
            key=name.encode("utf-8")
            a=data[name]
            if a.dtype not in (np.dtype("float32"),np.dtype("int64")):raise ValueError("Unsupported dtype")
            if not 1<=len(key)<=256 or a.ndim>8 or not a.size:raise ValueError("Invalid tensor")
            if a.dtype.kind=="f" and not np.isfinite(a).all():raise ValueError("Nonfinite tensor")
            raw=a.astype("<f4" if a.dtype.kind=="f" else "<i8",copy=False).tobytes(order="C")
            total+=len(raw)
            if total>64*1024*1024:raise ValueError("Fixture too large")
            chunks.extend([struct.pack("<I",len(key)),key,struct.pack("<II",1 if a.dtype.kind=="f" else 7,a.ndim),struct.pack("<"+"Q"*a.ndim,*a.shape),raw])
        with Path(destination).open("xb") as out:
            for chunk in chunks:out.write(chunk)

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("npz");p.add_argument("output")
    a=p.parse_args();export(a.npz,a.output)
