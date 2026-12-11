import sys, subprocess, time, re, xml.etree.ElementTree as ET, base64, json
adb, serial, encoded = sys.argv[1:]
d = json.loads(base64.b64decode(encoded))
pkg = "com.cdcraft.tomo.app"
def run(*args):
    return subprocess.check_output([adb,"-s",serial,*args],timeout=25)
def nodes(require_room=True):
    run("shell","uiautomator","dump","/data/local/tmp/dnms-reply.xml")
    ns=list(ET.fromstring(run("shell","cat","/data/local/tmp/dnms-reply.xml")).iter("node"))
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
def tap(n):
    run("shell","input","tap",*point(n))
ns=nodes()
edit=unique([n for n in ns if n.get("class")=="android.widget.EditText"])
if edit.get("text","") not in ("","メッセージを入力...","メッセージを入力…"):
    raise RuntimeError("Existing draft; refusing to overwrite")
row=unique([n for n in ns if n.get("class")=="android.view.View" and label(n)==d["replyTarget"]])
if d["replyMode"]=="quote":
    reply_label = "\u8fd4\u4fe1"
    a,b,c,e=map(int,re.findall(r"\d+",row.get("bounds","")))
    body=d["replyTarget"].split("\n")[1:-1]
    body="\n".join(body).strip()
    # Prefer the actual message bubble over the full accessibility row.
    children=[n for n in row.iter("node") if n is not row and body and label(n).strip()==body]
    positions=[]
    for n in children:
        try: positions.append(point(n))
        except (ValueError,RuntimeError): pass
    # Incoming messages are left aligned; avoid the avatar and timestamp.
    for fx,fy in ((.25,.55),(.35,.55),(.5,.5),(.2,.7)):
        positions.append((str(int(a+(c-a)*fx)),str(int(b+(e-b)*fy))))
    found=False
    for x,y in dict.fromkeys(positions):
        current=nodes()
        if not any(label(n)==d["replyTarget"] and n.get("bounds")==row.get("bounds") for n in current):
            raise RuntimeError("Target moved; retry from chat room")
        run("shell","input","swipe",x,y,x,y,"1200")
        time.sleep(.7)
        menu=nodes(require_room=False)
        candidates=[n for n in menu if reply_label in ((n.get("text") or "").strip(),(n.get("content-desc") or "").strip()) and n.get("enabled")!="false"]
        if candidates:
            clickable=[n for n in candidates if n.get("clickable")=="true"]
            tap(unique(clickable or candidates))
            found=True
            break
        if not any(n.get("class")=="android.widget.EditText" for n in menu):
            raise RuntimeError("Unexpected screen after long press; inspect manually")
    if not found:
        raise RuntimeError("Reply menu did not open after long press at message bubble positions")
    time.sleep(.6)
    ns=nodes()
    if not any(d["replyTarget"].split("\n")[0] in label(n) for n in ns if n.get("class")=="android.widget.EditText" or "返信" in label(n)):
        raise RuntimeError("Quote preview not verified; inspect manually")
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
