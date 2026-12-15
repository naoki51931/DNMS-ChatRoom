"""Generate paired WAVs for human evaluation; does not claim accent accuracy."""
import argparse
import json
from pathlib import Path
from tts import synthesize

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--text",required=True)
    p.add_argument("--reading",required=True)
    p.add_argument("--output",type=Path,required=True)
    p.add_argument("--port",type=int,default=5000)
    p.add_argument("--style",default="Neutral")
    args=p.parse_args()
    args.output.mkdir(parents=True,exist_ok=False)
    for label,value in (("original",args.text),("reading",args.reading)):
        audio=synthesize(value,port=args.port,style=args.style)
        (args.output/(label+".wav")).write_bytes(audio)
    (args.output/"evaluation.json").write_text(json.dumps({
        "text":args.text,"reading":args.reading,"style":args.style,
        "original_accuracy":None,"reading_accuracy":None,
        "original_naturalness":None,"reading_naturalness":None,
        "notes":"Listen to both WAVs and score 1–5; no automatic accent verification."
    },ensure_ascii=False,indent=2),encoding="utf-8")
if __name__=="__main__":
    main()
