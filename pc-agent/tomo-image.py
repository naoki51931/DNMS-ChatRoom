import sys, subprocess, time, re, xml.etree.ElementTree as ET, base64, json
adb, serial, encoded = sys.argv[1:]
req = json.loads(base64.b64decode(encoded))
pkg = req.get("package", "com.cdcraft.tomo.app")
if pkg not in ("com.cdcraft.tomo.app", "jp.naver.line.android"): raise RuntimeError("Unsupported app")
def run(*args):
    return subprocess.check_output([adb, "-s", serial, *args], timeout=25)
def nodes():
    for _ in range(2):
        try:
            out = run("shell","uiautomator","dump","/data/local/tmp/dnms-image.xml")
            if b"dumped to" in out:
                return list(ET.fromstring(run("shell","cat","/data/local/tmp/dnms-image.xml")).iter("node"))
        except Exception:
            pass
        time.sleep(1)
    raise RuntimeError("Image UI unavailable")
def room(ns):
    if pkg == "jp.naver.line.android":
        return any(n.get("package")==pkg and n.get("resource-id")==pkg+":id/header_title" and n.get("text")==req["room"] for n in ns)
    return any(n.get("package")==pkg and n.get("class")=="android.widget.ImageView" and n.get("content-desc")==req["room"] for n in ns)
def bounds(n):
    return tuple(map(int,re.findall(r"\d+",n.get("bounds",""))))
def tap(n):
    x,y,X,Y=bounds(n)
    run("shell","input","tap",str((x+X)//2),str((y+Y)//2))
def files():
    return set(run("shell","find /sdcard/Download /sdcard/Pictures /sdcard/DCIM -type f 2>/dev/null; true").decode("utf-8","replace").splitlines())
ns=nodes()
if not room(ns): raise RuntimeError("Wrong room")
matches=[n for n in ns if n.get("package")==pkg and (n.get("class")=="android.widget.ImageView" or (pkg=="jp.naver.line.android" and re.search(r"photo|image|picture",n.get("resource-id",""),re.I))) and list(bounds(n))==req["bounds"] and n.get("clickable")=="true"]
if not matches: raise RuntimeError("Image target not unique")
before=files()
tap(matches[0])
try:
    time.sleep(1.5)
    ns=nodes()
    if room(ns) or not any(n.get("package")==pkg for n in ns): raise RuntimeError("Image viewer not confirmed")
    def save_buttons(ns, multiple=False):
        found = []
        for n in ns:
            if n.get("package") != pkg or n.get("enabled") == "false": continue
            label = (n.get("content-desc") or n.get("text") or "").strip()
            label = label.replace("　", " ")
            single = label in ("この写真のみを保存","保存","画像を保存","ダウンロード","Save","Download","保存 ボタン","ダウンロード ボタン")
            multi = bool(re.fullmatch(r"[0-9０-９]+枚の写真をすべて保存", label)) or bool(re.fullmatch(r"(?:[0-9０-９]+\s*枚\s*(?:を\s*)?(?:ダウンロード|保存)(?:する)?|(?:ダウンロード|保存)\s*[\(（]?[0-9０-９]+\s*枚[\)）]?)(?:\s*ボタン)?", label))
            if (multi if multiple else single) and len(bounds(n)) == 4:
                found.append(n)
        unique = {bounds(n): n for n in found}
        return list(unique.values())
    data=None
    batch=[]
    saves=save_buttons(ns)
    multi=save_buttons(ns, True) if pkg=="jp.naver.line.android" else []
    if len(saves)==1 or len(multi)==1:
        tap(multi[0] if len(multi)==1 else saves[0])
        for _ in range(12):
            time.sleep(1)
            current=nodes() if _ in (0,2) else []
            if current and pkg=="jp.naver.line.android":
                choices=save_buttons(current, True)
                if len(choices)==1 and not multi:
                    tap(choices[0])
                    multi=choices
            new=sorted(p for p in files()-before if re.search(r"\.(png|jpe?g|webp)$",p,re.I))
            if len(new)==1 and not multi:
                import shlex
                data=run("exec-out","cat",shlex.quote(new[0]))
                break
            if len(new)>1:
                if pkg=="jp.naver.line.android" and multi:
                    import shlex
                    time.sleep(2)
                    new=sorted(p for p in files()-before if re.search(r"\.(png|jpe?g|webp)$",p,re.I))
                    expected=int(re.search(r"\d+",multi[0].get("text") or multi[0].get("content-desc") or "0").group())
                    if len(new)!=expected or expected>6: raise RuntimeError("Bulk image count mismatch")
                    batch=[run("exec-out","cat",shlex.quote(p)) for p in new]
                    if any(not v or len(v)>15*1024*1024 for v in batch) or sum(map(len,batch))>16*1024*1024: raise RuntimeError("Bulk image size limit")
                    data=batch[0]
                break
    if not data:
        if pkg=="jp.naver.line.android": raise RuntimeError("LINE original image download not confirmed")
        ns=nodes()
        if room(ns) or not any(n.get("package")==pkg for n in ns): raise RuntimeError("Viewer changed")
        data=run("exec-out","screencap","-p")
        mode="expanded"
    else: mode="download"
    if len(data)>15*1024*1024: raise RuntimeError("Image too large")
finally:
    ns=nodes()
    if not room(ns) and any(n.get("package")==pkg for n in ns):
        run("shell","input","keyevent","4")
        time.sleep(1)
    if not room(nodes()): raise RuntimeError("Return to room failed")
sys.stdout.write(json.dumps({"mode":mode,"data":base64.b64encode(data).decode(),"images":[base64.b64encode(v).decode() for v in batch]}))
