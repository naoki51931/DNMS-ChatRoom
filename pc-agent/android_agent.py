import os
import subprocess
import tkinter as tk
from tkinter import ttk, messagebox, filedialog
from pathlib import Path
import re
import time

SDK = Path(os.environ.get("ANDROID_HOME", os.environ.get("ANDROID_SDK_ROOT", str(Path.home() / "AppData/Local/Android/Sdk"))))
ADB = SDK / "platform-tools/adb.exe"
EMU = SDK / "emulator/emulator.exe"
APPS = {"LINE":"jp.naver.line.android", "X":"com.twitter.android", "TOMO":"com.cdcraft.tomo.app"}
root = tk.Tk()
root.title("DNMS Android Agent")
root.geometry("800x680")
app = tk.StringVar(value="LINE")
avd = tk.StringVar()
serial = tk.StringVar()
status = tk.StringVar(value="Android SDKを設定してください")
preview = tk.Label(root)
photo = None

def run(args, timeout=20):
    return subprocess.check_output([str(x) for x in args], timeout=timeout, stderr=subprocess.STDOUT)

def adb(*args, timeout=20):
    s = serial.get()
    if not re.fullmatch(r"emulator-\d+", s):
        raise ValueError("エミュレーターを選択してください")
    return run([ADB, "-s", s, *args], timeout=timeout)

def safe(fn):
    def call():
        try:
            fn()
        except Exception as e:
            messagebox.showerror("操作エラー", str(e))
    return call

def refresh():
    avds = run([EMU, "-list-avds"]).decode().splitlines()
    avd_box["values"] = avds
    if avds and avd.get() not in avds:
        avd.set(avds[0])
    devices = [line.split()[0] for line in run([ADB, "devices"]).decode().splitlines() if re.match(r"emulator-\d+\s+device$", line.strip())]
    device_box["values"] = devices
    if devices and serial.get() not in devices:
        serial.set(devices[0])
    status.set("接続済み: " + ", ".join(devices))
    if devices:
        install_apps()

def start():
    if avd.get() not in avd_box["values"]:
        raise ValueError("AVDを選択してください")
    subprocess.Popen([str(EMU), "-avd", avd.get()], shell=False)
    status.set("起動中。起動後に接続更新してください")

def install_apps():
    for attempt in range(3):
        try:
            boot = adb("shell", "getprop", "sys.boot_completed", timeout=10).decode().strip()
            if boot != "1":
                status.set("Android起動完了待ち。起動後に接続更新してください")
                return
            installed = set(adb("shell", "pm", "list", "packages", timeout=45).decode().splitlines())
            if not any(line.startswith("package:") for line in installed):
                raise ValueError("Package manager not ready")
            break
        except (subprocess.TimeoutExpired, subprocess.CalledProcessError, ValueError):
            if attempt == 2:
                status.set("ADB応答なし：接続更新またはエミュレーター再起動を試してください")
                return
            status.set("パッケージ取得再試行 "+str(attempt+1)+"/2")
            root.update_idletasks()
            time.sleep(2)
    missing = [(name, pkg) for name, pkg in APPS.items() if "package:"+pkg not in installed]
    if not missing:
        status.set("LINE・X・TOMO インストール済み")
        return
    name, pkg = missing[0]
    adb("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "market://details?id="+pkg, "-p", "com.android.vending")
    status.set(name+" をGoogle Playでインストール後、再度接続更新してください")

def launch():
    adb("shell", "monkey", "-p", APPS[app.get()], "-c", "android.intent.category.LAUNCHER", "1")

def capture():
    global photo
    import base64
    raw = adb("exec-out", "screencap", "-p")
    photo = tk.PhotoImage(data=base64.b64encode(raw))
    factor = max(1, (photo.height()+399)//400, (photo.width()+599)//600)
    photo = photo.subsample(factor, factor)
    preview.configure(image=photo)
    preview.factor = factor

def tap(event):
    if not photo or not messagebox.askyesno("操作確認", "表示位置をタップしますか？"):
        return
    adb("shell", "input", "tap", str(event.x*preview.factor), str(event.y*preview.factor))
    capture()

def image_import():
    p = filedialog.askopenfilename(filetypes=[("Images","*.png *.jpg *.jpeg *.webp")])
    if not p:
        return
    if not messagebox.askyesno("画像転送", "選択画像をエミュレーターへ転送しますか？"):
        return
    suffix = Path(p).suffix.lower()
    dest = "/sdcard/Download/dnms_image" + suffix
    adb("push", p, dest)
    adb("shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", "file://" + dest)
    status.set("画像転送済み。アプリ内で選択・確認して投稿してください")

def chat_prepare():
    launch()
    messagebox.showinfo("投稿先の選択", app.get()+" の画面で投稿先グループまたは会話を開いてください。")
    capture()

def copy_draft():
    text = draft.get("1.0", "end-1c").strip()
    if not text:
        raise ValueError("投稿文を入力してください")
    root.clipboard_clear()
    root.clipboard_append(text)
    root.update()
    status.set("投稿文をPCクリップボードにコピーしました。Android画面で貼り付け、宛先を確認して送信してください。")

avd_box = ttk.Combobox(root, textvariable=avd, state="readonly")
avd_box.pack(fill="x")
device_box = ttk.Combobox(root, textvariable=serial, state="readonly")
device_box.pack(fill="x")
ttk.Combobox(root, textvariable=app, values=list(APPS), state="readonly").pack(fill="x")
for title, fn in [("接続更新",refresh),("Android起動",start),("標準アプリのインストール",install_apps),("アプリ起動",launch),("画面取得",capture),("画像転送",image_import)]:
    ttk.Button(root,text=title,command=safe(fn)).pack(fill="x")
ttk.Label(root,text="投稿先アプリ（上の選択欄）").pack()
ttk.Button(root,text="選択アプリで投稿先を開く",command=safe(chat_prepare)).pack(fill="x")
ttk.Label(root,text="投稿文").pack()
draft=tk.Text(root,height=3,wrap="word")
draft.pack(fill="x")
ttk.Button(root,text="投稿文をコピー（送信前に確認）",command=safe(copy_draft)).pack(fill="x")
ttk.Label(root,textvariable=status,wraplength=740).pack()
preview.pack()
preview.bind("<Button-1>",safe(lambda: None)) if False else preview.bind("<Button-1>",lambda e:safe(lambda:tap(e))())
ttk.Label(root,text="ログイン・日本語入力・送信はエミュレーター画面で手動操作").pack()
root.mainloop()
