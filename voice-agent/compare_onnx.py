"""Compare identical prepared inputs; numerical metrics are not listening tests."""
import argparse
import json
import statistics
import time
from pathlib import Path

def compare(source, quantized, inputs, runs=5):
    import numpy as np
    import onnxruntime as ort
    if not 1 <= runs <= 30:
        raise ValueError("runs must be 1..30")
    options=ort.SessionOptions()
    options.intra_op_num_threads=2
    def evaluate(path):
        session=ort.InferenceSession(str(path),sess_options=options,providers=["CPUExecutionProvider"])
        with np.load(inputs,allow_pickle=False) as archive:
            feed={name:archive[name] for name in archive.files}
        if set(feed)!={item.name for item in session.get_inputs()}:
            raise ValueError("Input names do not match model")
        session.run(None,feed)
        times=[]
        for _ in range(runs):
            start=time.perf_counter()
            outputs=session.run(None,feed)
            times.append((time.perf_counter()-start)*1000)
        return {"bytes":Path(path).stat().st_size,"median_ms":statistics.median(times),"output_names":[o.name for o in session.get_outputs()]},outputs
    a,reference=evaluate(source)
    b,candidate=evaluate(quantized)
    if a["output_names"]!=b["output_names"]:
        raise ValueError("Output names differ")
    metrics=[]
    for name,x,y in zip(a["output_names"],reference,candidate):
        if x.shape!=y.shape or not x.size or not np.isfinite(x).all() or not np.isfinite(y).all():
            raise ValueError("Invalid or incompatible output: "+name)
        x=x.astype(np.float64);y=y.astype(np.float64)
        error=x-y
        metrics.append({"name":name,"shape":list(x.shape),"mae":float(np.mean(np.abs(error))),"rmse":float(np.sqrt(np.mean(error**2)))})
    return {"original":a,"int8":b,"size_reduction_percent":100*(1-b["bytes"]/a["bytes"]),"speedup":a["median_ms"]/b["median_ms"],"outputs":metrics,"limitations":"Model file only; no external weights, RAM, end-to-end latency or perceptual quality measurement."}

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source",type=Path)
    parser.add_argument("quantized",type=Path)
    parser.add_argument("inputs",type=Path,help="NPZ containing exact model input names")
    parser.add_argument("--runs",type=int,default=5)
    args=parser.parse_args()
    print(json.dumps(compare(args.source,args.quantized,args.inputs,args.runs),indent=2,allow_nan=False))
