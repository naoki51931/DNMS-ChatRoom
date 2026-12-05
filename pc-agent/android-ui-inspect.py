import os
import subprocess
import re
import xml.etree.ElementTree as ET
from pathlib import Path

sdk = Path(os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT") or str(Path.home() / "AppData/Local/Android/Sdk"))
adb = sdk / "platform-tools/adb.exe"
def run(*args):
    return subprocess.check_output([str(adb), *args], timeout=25)
devices = [line.split()[0] for line in run("devices").decode().splitlines() if re.fullmatch(r"emulator-\d+\s+device", line.strip())]
if len(devices) != 1:
    raise SystemExit("Exactly one emulator must be connected")
serial = devices[0]
run("-s", serial, "shell", "uiautomator", "dump", "/data/local/tmp/dnms-inspect.xml")
root = ET.fromstring(run("-s", serial, "shell", "cat", "/data/local/tmp/dnms-inspect.xml"))
allowed = {"jp.naver.line.android", "com.twitter.android", "com.cdcraft.tomo.app"}
for node in root.iter("node"):
    a = node.attrib
    if a.get("package") not in allowed:
        continue
    print(" | ".join(a.get(k, "") for k in ("package", "resource-id", "class", "text", "content-desc", "clickable", "bounds")))
