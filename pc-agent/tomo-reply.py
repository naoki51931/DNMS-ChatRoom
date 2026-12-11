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
    x,y=point(row)
    run("shell","input","swipe",x,y,x,y,"850")
    # Menus may expose the same action through nested accessibility nodes.
    reply_label = "\u8fd4\u4fe1"
    for attempt in range(4):
        time.sleep(.5)
        menu = nodes(require_room=False)
        candidates = [n for n in menu if reply_label in ((n.get("text") or "").strip(), (n.get("content-desc") or "").strip()) and n.get("enabled") != "false"]
        clickable = [n for n in candidates if n.get("clickable") == "true"]
        candidates = clickable or candidates
        if candidates:
            centers = {point(n): n for n in candidates}
            if len(centers) == 1:
                tap(next(iter(centers.values())))
                break
            raise RuntimeError("Multiple distinct reply menu actions; refusing to tap")
        if attempt == 3:
            raise RuntimeError("Reply menu action not found; labels=" + ascii([label(n) for n in menu if label(n)][:40]))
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
