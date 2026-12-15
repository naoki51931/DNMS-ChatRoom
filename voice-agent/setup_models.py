"""Download approved models from a locally trusted manifest."""
import argparse
import json
import os
from pathlib import Path
from model_cache import acquire

def setup(manifest, root, accepted=False):
    data=json.loads(Path(manifest).read_text(encoding="utf-8"))
    entries=data["models"]
    if not isinstance(entries,list) or not 1<=len(entries)<=32:
        raise ValueError("Expected 1..32 model entries")
    ids=set()
    for item in entries:
        if not isinstance(item["id"],str) or not item["id"] or item["id"] in ids:
            raise ValueError("Invalid or duplicate model ID")
        ids.add(item["id"])
        if not isinstance(item["license"],str) or not item["license"].strip():
            raise ValueError("Missing license")
        if type(item["size"]) is not int:
            raise ValueError("Invalid size")
    if not accepted:
        raise ValueError("Review and explicitly accept every listed license")
    return {item["id"]:str(acquire(root,item["url"],item["sha256"],item["size"],license_accepted=True)) for item in entries}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest",type=Path)
    parser.add_argument("--cache",type=Path,default=Path(os.environ.get("LOCALAPPDATA",str(Path.home()/".cache")))/"DNMSVoice"/"models")
    parser.add_argument("--accept-licenses",action="store_true")
    args=parser.parse_args()
    if not args.accept_licenses:
        for item in json.loads(args.manifest.read_text(encoding="utf-8"))["models"]:
            print(item["id"],item["license"],item["size"],"bytes")
        parser.exit(0,"Review trusted manifest and licenses, then rerun with --accept-licenses. No downloads performed.\n")
    print(json.dumps(setup(args.manifest,args.cache,True),ensure_ascii=False,indent=2))

if __name__=="__main__":
    main()
