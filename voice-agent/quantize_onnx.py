"""Experimental offline quantization; never replaces the original model."""
import argparse
from pathlib import Path
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("source",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    if not args.source.is_file() or args.output.exists() or args.source.resolve()==args.output.resolve():
        parser.error("Use an existing source and a new output path")
    from onnxruntime.quantization import quantize_dynamic, QuantType
    import onnxruntime as ort
    quantize_dynamic(str(args.source),str(args.output),weight_type=QuantType.QInt8,op_types_to_quantize=["MatMul","Gemm"])
    ort.InferenceSession(str(args.output),providers=["CPUExecutionProvider"])
    print("Original bytes:",args.source.stat().st_size)
    print("Experimental INT8 bytes:",args.output.stat().st_size)
    print("Model load checked; inference quality and latency not validated.")
if __name__=="__main__":
    main()
