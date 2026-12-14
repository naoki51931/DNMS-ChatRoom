import sys, subprocess, time, re, xml.etree.ElementTree as ET, base64, json
adb, serial, encoded = sys.argv[1:]
d = json.loads(base64.b64decode(encoded))
pkg = "com.cdcraft.tomo.app"
def run(*args):
    return subprocess.check_output([adb,"-s",serial,*args],timeout=25)
def nodes(require_room=True):
    for attempt in range(4):
        try:
            run("shell","rm","-f","/data/local/tmp/dnms-reply.xml")
            result=run("shell","uiautomator","dump","/data/local/tmp/dnms-reply.xml")
            if b"ERROR" in result: raise RuntimeError("UI dump failed")
            ns=list(ET.fromstring(run("shell","cat","/data/local/tmp/dnms-reply.xml")).iter("node"))
            break
        except (RuntimeError,ET.ParseError,subprocess.SubprocessError):
            if attempt==3: raise RuntimeError("UI dump failed after four attempts")
            time.sleep(.6)
    if require_room and not any(n.get("package")==pkg and n.get("class")=="android.widget.ImageView" and n.get("content-desc")==d["title"] for n in ns):
        raise RuntimeError("Wrong room")
    return [n for n in ns if n.get("package")==pkg]
def label(n):
    return n.get("content-desc") or n.get("text") or ""
def point(n):
    a,b,c,e=map(int,re.findall(r"\d+",n.get("bounds","")))
    if c<=a or e<=b: raise RuntimeError("Invisible target")
    return str((a+c)//2),str((b+e)//2)
def unique(ns):
    m={point(n):n for n in ns}
    if len(m)!=1: raise RuntimeError("Reply target not unique")
    return next(iter(m.values()))
def trace(event, **data):
    print("DNMS_COORD "+json.dumps({"event":event,**data}),flush=True)
def tap(n):
    trace("tap", bounds=n.get("bounds"), point=point(n))
    run("shell","input","tap",*point(n))
ns=nodes()
edit=unique([n for n in ns if n.get("class")=="android.widget.EditText"])
draft=edit.get("text","").strip()
if draft in ("@","＠"):
    tap(edit)
    run("shell","input","keyevent","KEYCODE_MOVE_END")
    run("shell","input","keyevent","KEYCODE_DEL")
    time.sleep(.4)
    ns=nodes()
    edit=unique([n for n in ns if n.get("class")=="android.widget.EditText"])
if edit.get("text","") not in ("","メッセージを入力...","メッセージを入力…"):
    raise RuntimeError("Existing draft; refusing to overwrite")
def clear_preview(ns):
    edit=unique([n for n in ns if n.get("class")=="android.widget.EditText"])
    _,ey=map(int,point(edit))
    close=[]
    for n in ns:
        if label(n).strip() not in ("×","✕","閉じる","返信をキャンセル","引用を解除","Close","Cancel","キャンセル"): continue
        try: x,y=map(int,point(n))
        except (ValueError,RuntimeError): continue
        if ey-220<=y<ey: close.append(n)
    if close:
        tap(unique(close))
        time.sleep(.5)
        return nodes()
    # Never long-press while an existing photo preview is detected.
    for n in ns:
        if label(n).strip()!="写真": continue
        try: _,y=map(int,point(n))
        except (ValueError,RuntimeError): continue
        if ey-180<=y<ey:
            raise RuntimeError("Existing photo quote: close it with X before retrying")
    return ns
ns=clear_preview(ns)
def target_rows(ns):
    parents={child:parent for parent in ns for child in parent}
    for n in ns:
        if n.get("long-clickable")!="true": continue
        p=parents.get(n)
        sender=label(p).strip() if p is not None and p.get("class")=="android.view.View" else ""
        raw=label(n).strip()
        value=sender+"\n"+raw if sender and "\n" not in sender else raw
        ancestor=p
        while ancestor is not None and ancestor.get("class")!="android.widget.ScrollView":
            ancestor=parents.get(ancestor)
        if ancestor is not None and value==d["replyTarget"]: yield n
row=unique(list(target_rows(ns)))
if d["replyMode"]=="quote":
    reply_label = "\u8fd4\u4fe1"
    a,b,c,e=map(int,re.findall(r"\d+",row.get("bounds","")))
    body=d["replyTarget"].split("\n")[1:-1]
    body="\n".join(body).strip()
    trace("selected_text",body=body,sender=d["replyTarget"].split("\n")[0],bounds=row.get("bounds"))
    if not body or re.fullmatch(r"(写真|画像|スタンプ|動画|Photo|Image|Sticker)",body,re.I):
        raise RuntimeError("Photo-only target rejected")
    # Only use text descendants with independently verified bounds.
    def norm(v): return re.sub(r"\s+", "", v)
    tail=norm(body.splitlines()[-1]) if body else ""
    positions=[]
    for n in row.iter("node"):
        if n is row or n.get("class")=="android.widget.ImageView": continue
        value=norm(label(n))
        if not value or not tail or not (value==norm(body) or (len(value)>=8 and value in norm(body) and tail in value)): continue
        try:
            x,y=map(int,point(n))
            if a<=x<c and b<=y<e: positions.append((str(x),str(y)))
        except (ValueError,RuntimeError): pass
    if not positions and row.get("long-clickable")=="true" and label(row).strip():
        positions=[point(row)]
    trace("target",bounds=row.get("bounds"),positions=positions)
    if not positions:
        trace("target_text_unresolved",bounds=row.get("bounds"),children=[{"class":n.get("class"),"bounds":n.get("bounds"),"text_length":len(label(n))} for n in row.iter("node")])
        raise RuntimeError("Exact text coordinates unavailable; refusing estimated long press")
    found=False
    for x,y in dict.fromkeys(positions):
        current=nodes()
        if not any(n.get("bounds")==row.get("bounds") for n in target_rows(current)):
            raise RuntimeError("Target moved; retry from chat room")
        trace("long_press",x=x,y=y,duration_ms=1200)
        run("shell","input","swipe",x,y,x,y,"1200")
        time.sleep(.7)
        menu=nodes(require_room=False)
        candidates=[n for n in menu if reply_label in ((n.get("text") or "").strip(),(n.get("content-desc") or "").strip()) and n.get("enabled")!="false"]
        trace("reply_menu",count=len(candidates))
        if candidates:
            clickable=[n for n in candidates if n.get("clickable")=="true"]
            tap(unique(clickable or candidates))
            found=True
            break
        if any(label(n).strip()=="写真" for n in menu):
            clear_preview(menu)
        if not any(n.get("class")=="android.widget.EditText" for n in menu):
            raise RuntimeError("Unexpected screen after long press; inspect manually")
    if not found:
        raise RuntimeError("Reply menu did not open after long press at message bubble positions")
    time.sleep(.6)
    ns=nodes()
    sender=d["replyTarget"].split("\n")[0].strip()
    body="\n".join(d["replyTarget"].split("\n")[1:-1]).strip()
    def verify_preview(ns):
        edit=unique([n for n in ns if n.get("class")=="android.widget.EditText"])
        ex,ey=map(int,point(edit))
        nearby=[]
        for n in ns:
            try: x,y=map(int,point(n))
            except (ValueError,RuntimeError): continue
            if ey-220<=y<ey and label(n).strip()!=d["replyTarget"].strip():
                nearby.append(label(n).strip())
        def norm(v): return re.sub(r"\s+", "", v)
        # Preview may truncate text. Require a distinctive fragment, never sender alone.
        fragments=[norm(v) for v in body.splitlines() if len(norm(v))>=12]
        return bool(sender and any(sender in v for v in nearby) and any(f[:min(24,len(f))] in norm(v) for f in fragments for v in nearby) and not any(v=="写真" for v in nearby))
    for attempt in range(3):
        verified=verify_preview(ns)
        trace("preview_check",attempt=attempt,verified=verified)
        if verified: break
        if attempt==2:
            # Cancel only an explicitly identified preview-close control near composer.
            edit=unique([n for n in ns if n.get("class")=="android.widget.EditText"])
            _,ey=map(int,point(edit))
            close=[]
            for n in ns:
                if label(n).strip() not in ("×","✕","閉じる","返信をキャンセル","引用を解除","Close"): continue
                try: x,y=map(int,point(n))
                except (ValueError,RuntimeError): continue
                if ey-220<=y<ey: close.append(n)
            if len(close)==1: tap(close[0])
            raise RuntimeError("Quote preview mismatch; send blocked. Check target and retry.")
        time.sleep(.6)
        ns=nodes()
elif d["replyMode"]=="mention":
    name=d["replyTarget"].split("\n")[0].strip()
    if not name or name.lower() in ("all","全員"): raise RuntimeError("Invalid mention")
    tap(edit)
    run("shell","input","text","@")
    time.sleep(.7)
    tap(unique([n for n in nodes() if label(n).strip() in ("@"+name,"@ "+name)]))
    time.sleep(.5)
    edit=unique([n for n in nodes() if n.get("class")=="android.widget.EditText"])
    if name not in label(edit): raise RuntimeError("Mention not verified")
else:
    raise RuntimeError("Invalid mode")
print("DNMS_REPLY_PREPARED")
