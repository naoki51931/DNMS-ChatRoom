import sys, subprocess, time, re, xml.etree.ElementTree as ET, base64, json
adb, serial, encoded = sys.argv[1:]
d=json.loads(base64.b64decode(encoded))
target=json.loads(d["replyTarget"])
pkg="jp.naver.line.android"
def run(*args):
    return subprocess.check_output([adb,"-s",serial,*args],timeout=15)
def nodes():
    for i in range(3):
        try:
            run("shell","rm","-f","/data/local/tmp/dnms-line.xml")
            run("shell","uiautomator","dump","/data/local/tmp/dnms-line.xml")
            return [n for n in ET.fromstring(run("shell","cat","/data/local/tmp/dnms-line.xml")).iter("node") if n.get("package")==pkg]
        except (ET.ParseError,subprocess.SubprocessError):
            time.sleep(.5)
    raise RuntimeError("LINE UI dump failed")
def label(n):
    return n.get("text") or n.get("content-desc") or ""
def point(n):
    a,b,c,e=map(int,re.findall(r"\d+",n.get("bounds","")))
    return str((a+c)//2),str((b+e)//2)
def unique(ns):
    m={point(n):n for n in ns}
    if len(m)!=1: raise RuntimeError("LINE action not unique: "+str(len(m)))
    return next(iter(m.values()))
def tap(n):
    run("shell","input","tap",*point(n))
ns=nodes()
if not any(n.get("resource-id")==pkg+":id/header_title" and label(n)==d["title"] for n in ns):
    raise RuntimeError("Wrong LINE room")
edit=unique([n for n in ns if n.get("resource-id")==d["inputId"]])
if edit.get("text") and edit.get("text")!=edit.get("hint"):
    raise RuntimeError("Existing LINE draft")
if d["replyMode"]=="quote":
    matches=[]
    for row in ns:
        if row.get("resource-id")!=pkg+":id/chat_ui_row_swipeable_framelayout": continue
        body=[n for n in row.iter("node") if re.search("message_text|message_body|row_text",n.get("resource-id",""),re.I) and n.get("text")]
        if "\n".join(dict.fromkeys(n.get("text") for n in body))==target["body"]:
            matches.extend(body[:1])
    x,y=point(unique(matches))
    run("shell","input","swipe",x,y,x,y,"1200")
    time.sleep(.7)
    tap(unique([n for n in nodes() if label(n).strip() in ("\u8fd4\u4fe1","Reply")]))
    time.sleep(.7)
    ns=nodes()
    edit=unique([n for n in ns if n.get("resource-id")==d["inputId"]])
    ey=int(point(edit)[1])
    if not any(target["body"] in label(n) and ey-250<=int(point(n)[1])<ey for n in ns if re.search("reply|quote",n.get("resource-id",""),re.I)):
        raise RuntimeError("LINE quote preview not verified")
elif d["replyMode"]=="mention":
    name=target["sender"].strip()
    if not name or name in ("全員","all","不明"): raise RuntimeError("Invalid LINE mention")
    tap(edit)
    run("shell","input","text","@")
    time.sleep(.7)
    tap(unique([n for n in nodes() if label(n).strip() in (name,"@"+name)]))
    if name not in label(unique([n for n in nodes() if n.get("resource-id")==d["inputId"]])):
        raise RuntimeError("LINE mention not verified")
else:
    raise RuntimeError("Invalid LINE reply mode")
print("DNMS_REPLY_PREPARED")
