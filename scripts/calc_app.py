#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""StarRail-Calc 独立养成计算器程序入口。

特性：
  - 独立可执行程序：可直接双击 StarRail-Calc.exe 或运行 python calc_app.py 启动，无需先开数据库前端；
  - 共享数据底库：自动定位本机 StarRail-MagicData 的数据与图标（零重复拷贝）；
  - 双向松耦合通信：
      * 监听本机 127.0.0.1:8732（占用时自动顺延）
      * 共享 data/inventory.json，同时支持 StarRailOCR 实时推送 POST /api/inventory
      * 支持 StarRail-MagicData 通过 POST /api/push 无刷新传送角色 / 光锥 / 遗器
"""
import argparse
import ctypes
import glob
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

_SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if _SCRIPT_DIR not in sys.path:
    sys.path.insert(0, _SCRIPT_DIR)

import starrail_hub
import updater

APP_DIR = (os.path.dirname(os.path.abspath(sys.executable))
           if getattr(sys, "frozen", False)
           else os.path.dirname(_SCRIPT_DIR))

APP_ID = "calc"
APP_VERSION = "1.4.3"
WINDOW_TITLE = "养成计算器 - StarRailCalc"
DEFAULT_PORT = 8732
CALC_WIDTH = 940
CALC_HEIGHT = 760
CALC_MIN_SIZE = (760, 580)
BG_COLOR = "#080b14"

# CONTRACT.md v2.3 §4.3：所有本地回环请求强制绕过系统代理
_LOCAL_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".webp": "image/webp",
}


def _safe_stdout():
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def _get_work_area():
    if os.name == "nt":
        try:
            class RECT(ctypes.Structure):
                _fields_ = [("left", ctypes.c_long), ("top", ctypes.c_long),
                            ("right", ctypes.c_long), ("bottom", ctypes.c_long)]
            rect = RECT()
            if ctypes.windll.user32.SystemParametersInfoW(0x0030, 0, ctypes.byref(rect), 0):
                return rect.left, rect.top, rect.right, rect.bottom
        except Exception:
            pass
    return 0, 0, 1920, 1040


def _center_pos(width: int, height: int):
    left, top, right, bottom = _get_work_area()
    avail_w = max(width, right - left)
    avail_h = max(height, bottom - top)
    x = max(left, min(left + (avail_w - width) // 2, right - width))
    y = max(top, min(top + (avail_h - height) // 2, bottom - height))
    return int(x), int(y)


def _has_existing_window(title: str = WINDOW_TITLE) -> bool:
    if os.name != "nt":
        return False
    try:
        return bool(ctypes.windll.user32.FindWindowW(None, title))
    except Exception:
        return False


def _focus_existing_window(title: str = WINDOW_TITLE) -> bool:
    if os.name != "nt":
        return False
    try:
        user32 = ctypes.windll.user32
        hwnd = user32.FindWindowW(None, title)
        if not hwnd:
            return False
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, 9)
        user32.SetForegroundWindow(hwnd)
        return True
    except Exception:
        return False


def _notify_error(title: str, message: str):
    try:
        if sys.stderr is not None:
            print(f"[{title}] {message}", file=sys.stderr, flush=True)
    except Exception:
        pass
    if os.name == "nt":
        try:
            ctypes.windll.user32.MessageBoxW(0, str(message), str(title), 0x00000010)
        except Exception:
            pass


def _log_event(hub_root: str, level: str, message: str):
    if not hub_root:
        return
    try:
        lp = starrail_hub.log_path(APP_ID, hub_root)
        os.makedirs(os.path.dirname(lp), exist_ok=True)
        # §5.3 单文件上限 ≤ 2 MB 轮转
        if os.path.isfile(lp) and os.path.getsize(lp) >= 2 * 1024 * 1024:
            try:
                os.replace(lp, lp + ".1")
            except OSError:
                pass
        ts = time.strftime("%Y-%m-%d %H:%M:%S")
        with open(lp, "a", encoding="utf-8") as f:
            f.write(f"[{ts}] [{level}] {message}\n")
    except Exception:
        pass


def _ensure_dotnet_remote_sources_config():
    """在打包版 (--onedir) 首次初始化 CLR 前确保同级存在 .exe.config 启用 loadFromRemoteSources，
    避免低完整性目录或浏览器下载解压后的 Zone.Identifier 触发 .NET 0x80131515 异常。"""
    if os.name != "nt" or not getattr(sys, "frozen", False):
        return
    try:
        cfg_path = sys.executable + ".config"
        if os.path.isfile(cfg_path):
            return
        with open(cfg_path, "w", encoding="utf-8") as f:
            f.write(
                '<?xml version="1.0" encoding="utf-8"?>\n'
                "<configuration>\n"
                "  <runtime>\n"
                '    <loadFromRemoteSources enabled="true"/>\n'
                "  </runtime>\n"
                "</configuration>\n"
            )
    except Exception:
        pass


def _ensure_pythonnet_ascii_path():
    """修复 Windows 下 pythonnet/clr_loader 在中文路径加载 Python.Runtime.dll 失败的问题。"""
    if os.name != "nt":
        return
    try:
        import pythonnet as _pn
        src_rt = os.path.join(os.path.dirname(os.path.abspath(_pn.__file__)), "runtime")
        src_dll = os.path.join(src_rt, "Python.Runtime.dll")
        if not os.path.isfile(src_dll) or src_dll.isascii():
            return
        candidates = [
            os.path.join(os.environ.get("LOCALAPPDATA") or "", "StarRailHub", "pythonnet_rt"),
            os.path.join(os.environ.get("PROGRAMDATA") or r"C:\ProgramData", "StarRailHub", "pythonnet_rt"),
        ]
        ascii_base = ""
        for c in candidates:
            if c and c.isascii():
                try:
                    os.makedirs(os.path.join(c, "runtime"), exist_ok=True)
                    ascii_base = c
                    break
                except OSError:
                    continue
        if not ascii_base:
            return
        dst_rt = os.path.join(ascii_base, "runtime")
        for fn in os.listdir(src_rt):
            sp = os.path.join(src_rt, fn)
            dp = os.path.join(dst_rt, fn)
            if os.path.isfile(sp):
                if (not os.path.isfile(dp)) or os.path.getsize(sp) != os.path.getsize(dp):
                    shutil.copy2(sp, dp)
        _pn.__file__ = os.path.join(ascii_base, "__init__.py")
    except Exception:
        pass


def _prompt_first_run_data_root() -> str:
    """首次启动时弹出原生引导窗，让用户选择 StarRailHub 全生态共享数据与缓存目录。
    返回用户确认的目录路径；若用户取消关闭窗口则返回空字符串。"""
    suggested = starrail_hub.default_suggested_root(APP_DIR)
    if os.name != "nt":
        return starrail_hub.save_bootstrap(suggested)
    try:
        import clr  # noqa: PLC0415
        clr.AddReference("System.Windows.Forms")
        clr.AddReference("System.Drawing")
        import System.Windows.Forms as WinForms  # noqa: PLC0415
        import System.Drawing as Drawing  # noqa: PLC0415
        from System.Threading import Thread as NetThread, ThreadStart, ApartmentState  # noqa: PLC0415

        chosen = [""]
        err_box = [None]

        def _run_sta_dialog():
            try:
                WinForms.Application.EnableVisualStyles()
                form = WinForms.Form()
                form.Text = "StarRailHub 首次启动引导 · 选择共享数据目录"
                form.Size = Drawing.Size(560, 275)
                form.StartPosition = WinForms.FormStartPosition.CenterScreen
                form.FormBorderStyle = WinForms.FormBorderStyle.FixedDialog
                form.MaximizeBox = False
                form.MinimizeBox = False
                form.BackColor = Drawing.Color.FromArgb(18, 22, 34)
                form.ForeColor = Drawing.Color.FromArgb(236, 240, 250)

                lbl_title = WinForms.Label()
                lbl_title.Text = "✦ 选择 StarRailHub 共享数据与缓存目录"
                lbl_title.Font = Drawing.Font("Microsoft YaHei UI", 12.0, Drawing.FontStyle.Bold)
                lbl_title.ForeColor = Drawing.Color.FromArgb(240, 198, 116)
                lbl_title.Location = Drawing.Point(24, 20)
                lbl_title.Size = Drawing.Size(500, 28)
                form.Controls.Add(lbl_title)

                lbl_desc = WinForms.Label()
                lbl_desc.Text = (
                    "用于集中存放游戏数据、用户背包存档与界面缓存（建议选择非 C 盘目录）。\n"
                    "之后安装的图鉴数据库、总工具箱等其他崩铁工具会自动读取此目录，无需重复设置。"
                )
                lbl_desc.Font = Drawing.Font("Microsoft YaHei UI", 9.0)
                lbl_desc.ForeColor = Drawing.Color.FromArgb(165, 176, 198)
                lbl_desc.Location = Drawing.Point(24, 54)
                lbl_desc.Size = Drawing.Size(500, 44)
                form.Controls.Add(lbl_desc)

                txt = WinForms.TextBox()
                txt.Text = suggested
                txt.Font = Drawing.Font("Microsoft YaHei UI", 9.5)
                txt.Location = Drawing.Point(24, 114)
                txt.Size = Drawing.Size(404, 28)
                txt.BackColor = Drawing.Color.FromArgb(28, 34, 50)
                txt.ForeColor = Drawing.Color.FromArgb(240, 244, 255)
                txt.BorderStyle = WinForms.BorderStyle.FixedSingle
                form.Controls.Add(txt)

                btn_browse = WinForms.Button()
                btn_browse.Text = "浏览…"
                btn_browse.Font = Drawing.Font("Microsoft YaHei UI", 9.0)
                btn_browse.Location = Drawing.Point(436, 113)
                btn_browse.Size = Drawing.Size(88, 28)
                btn_browse.FlatStyle = WinForms.FlatStyle.Flat
                btn_browse.BackColor = Drawing.Color.FromArgb(40, 48, 70)
                btn_browse.ForeColor = Drawing.Color.FromArgb(230, 236, 248)

                def _on_browse(sender, args):
                    dlg = WinForms.FolderBrowserDialog()
                    dlg.Description = "选择 StarRailHub 共享数据与缓存目录"
                    dlg.ShowNewFolderButton = True
                    cur_dir = txt.Text.strip()
                    if cur_dir and os.path.isdir(cur_dir):
                        dlg.SelectedPath = cur_dir
                    if dlg.ShowDialog(form) == WinForms.DialogResult.OK and dlg.SelectedPath:
                        txt.Text = dlg.SelectedPath

                btn_browse.Click += _on_browse
                form.Controls.Add(btn_browse)

                lbl_note = WinForms.Label()
                lbl_note.Text = "仅在 C 盘保留约 100 字节的门牌号配置 (bootstrap.json)，不占用系统盘空间。"
                lbl_note.Font = Drawing.Font("Microsoft YaHei UI", 8.5)
                lbl_note.ForeColor = Drawing.Color.FromArgb(130, 142, 166)
                lbl_note.Location = Drawing.Point(24, 152)
                lbl_note.Size = Drawing.Size(500, 24)
                form.Controls.Add(lbl_note)

                btn_ok = WinForms.Button()
                btn_ok.Text = "确认并启动"
                btn_ok.Font = Drawing.Font("Microsoft YaHei UI", 9.5, Drawing.FontStyle.Bold)
                btn_ok.Location = Drawing.Point(392, 188)
                btn_ok.Size = Drawing.Size(132, 34)
                btn_ok.FlatStyle = WinForms.FlatStyle.Flat
                btn_ok.BackColor = Drawing.Color.FromArgb(215, 168, 78)
                btn_ok.ForeColor = Drawing.Color.FromArgb(20, 24, 34)

                def _on_ok(sender, args):
                    val = txt.Text.strip()
                    if not val:
                        WinForms.MessageBox.Show(form, "请先选择一个有效目录。", "提示")
                        return
                    try:
                        chosen[0] = starrail_hub.save_bootstrap(val)
                        form.DialogResult = WinForms.DialogResult.OK
                        form.Close()
                    except Exception as exc:
                        WinForms.MessageBox.Show(form, f"无法创建目录：{exc}", "目录不可用")

                btn_ok.Click += _on_ok
                form.Controls.Add(btn_ok)
                form.AcceptButton = btn_ok

                form.ShowDialog()
            except Exception as exc:
                err_box[0] = exc

        sta_thread = NetThread(ThreadStart(_run_sta_dialog))
        sta_thread.SetApartmentState(ApartmentState.STA)
        sta_thread.Start()
        sta_thread.Join()
        if err_box[0] is not None:
            raise err_box[0]
        return chosen[0]
    except Exception:
        return starrail_hub.save_bootstrap(suggested)


def find_data_web_dir(cli_dir: str = "", hub_root: str = "") -> str:
    """按优先级定位数据库 web 数据目录（含 data.js / srdata.js / assets/）。"""
    candidates = []
    if cli_dir:
        candidates.append(cli_dir)
        candidates.append(os.path.join(cli_dir, "web"))
    env_dir = (os.environ.get("STARRAIL_DATA_DIR") or "").strip()
    if env_dir:
        candidates.append(env_dir)
        candidates.append(os.path.join(env_dir, "web"))
    if hub_root:
        candidates.append(starrail_hub.data_dir(hub_root))
        candidates.append(os.path.join(hub_root, "apps", "StarRail-MagicData", "web"))

    p1 = os.path.dirname(APP_DIR)
    p2 = os.path.dirname(p1)
    for base in (
        APP_DIR,
        os.path.join(p1, "StarRail-MagicData"),
        os.path.join(p1, "StarRail MagicData"),
        os.path.join(p1, "StarRail-DataHub"),
        os.path.join(p1, "data"),
        p1,
        os.path.join(p2, "StarRail-MagicData"),
        os.path.join(p2, "StarRail MagicData"),
        p2,
    ):
        candidates.append(os.path.join(base, "web"))
        candidates.append(base)

    local_app = os.environ.get("LOCALAPPDATA") or ""
    if local_app:
        candidates.append(os.path.join(local_app, "StarRailHub", "data"))
        candidates.append(os.path.join(local_app, "StarRailHub", "data", "web"))

    seen = set()
    for c in candidates:
        ap = os.path.abspath(c)
        if ap in seen:
            continue
        seen.add(ap)
        if os.path.isfile(os.path.join(ap, "data.js")) and os.path.isfile(os.path.join(ap, "srdata.js")):
            return ap
    return ""


def _find_ui_dir(data_web_dir: str) -> str:
    """按优先级寻找计算器前端目录（含 index.html + calc.js）：
    1. APP_DIR/web（标准源码仓与绿色发行包布局）
    2. APP_DIR（兼容旧版根布局）
    3. PyInstaller 内嵌的 calc_ui/ 兜底目录
    4. APP_DIR/modules/calc 或 data_web_dir 同级 modules/calc
    """
    candidates = [
        os.path.join(APP_DIR, "web"),
        APP_DIR,
    ]
    meipass = getattr(sys, "_MEIPASS", "")
    if meipass:
        candidates.append(os.path.join(meipass, "calc_ui"))
    candidates.append(os.path.join(APP_DIR, "modules", "calc"))
    if data_web_dir:
        parent = os.path.dirname(data_web_dir) if os.path.basename(data_web_dir).lower() == "web" else data_web_dir
        candidates.append(os.path.join(parent, "modules", "calc"))
    for cand in candidates:
        if os.path.isfile(os.path.join(cand, "index.html")) and os.path.isfile(os.path.join(cand, "calc.js")):
            return cand
    return os.path.join(APP_DIR, "web")


def _profile_dir(hub_root: str = "") -> str:
    """将计算器 WebView2 缓存放在共享目录 <dataRoot>/cache/calc/，避免污染 C 盘。"""
    if hub_root:
        return starrail_hub.cache_dir(APP_ID, hub_root)
    local_app = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    return os.path.join(local_app, "StarRailHub", "calc", "webview_profile")


def _inventory_path(data_web_dir: str, hub_root: str = "") -> str:
    legacy = ""
    if data_web_dir:
        parent = os.path.dirname(data_web_dir) if os.path.basename(data_web_dir).lower() == "web" else data_web_dir
        d = os.path.join(parent, "data")
        if os.path.isdir(d):
            legacy = os.path.join(d, "inventory.json")
    if hub_root:
        if legacy:
            starrail_hub.migrate_legacy_inventory(legacy, hub_root)
        return starrail_hub.inventory_path(hub_root)
    if legacy:
        return legacy
    return os.path.join(APP_DIR, "inventory.json")


def _runtime_file() -> str:
    local_app = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    return os.path.join(local_app, "StarRailHub", "calc", "runtime.json")


def _is_pid_alive(pid: int) -> bool:
    if not pid or pid <= 0:
        return False
    if os.name == "nt":
        try:
            kernel32 = ctypes.windll.kernel32
            h = kernel32.OpenProcess(0x1000, False, int(pid))  # PROCESS_QUERY_LIMITED_INFORMATION
            if not h:
                return False
            try:
                code = ctypes.c_ulong(0)
                if kernel32.GetExitCodeProcess(h, ctypes.byref(code)):
                    return code.value == 259  # STILL_ACTIVE
            finally:
                kernel32.CloseHandle(h)
        except Exception:
            return False
    try:
        os.kill(int(pid), 0)
        return True
    except Exception:
        return False


def _read_live_runtime_port():
    try:
        with open(_runtime_file(), encoding="utf-8") as f:
            d = json.load(f)
        pid = int(d.get("pid") or 0)
        port = int(d.get("port") or 0)
        if port > 0 and _is_pid_alive(pid):
            return port
    except Exception:
        pass
    return None


def _write_runtime_info(port: int):
    try:
        p = _runtime_file()
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8") as f:
            json.dump({"pid": os.getpid(), "port": int(port)}, f)
    except Exception:
        pass


def _clear_runtime_info():
    try:
        p = _runtime_file()
        if os.path.isfile(p):
            with open(p, encoding="utf-8") as f:
                d = json.load(f)
            if int(d.get("pid") or 0) == os.getpid():
                os.remove(p)
    except Exception:
        pass


def _try_push_existing(port: int, payload: dict, hub_root: str = "") -> bool:
    live_port = None
    svc = starrail_hub.get_live_service(APP_ID, hub_root)
    if svc and svc.get("url"):
        try:
            u = urllib.parse.urlparse(svc["url"])
            if u.port:
                live_port = int(u.port)
        except Exception:
            pass
    if not live_port:
        live_port = _read_live_runtime_port()
    has_win = _has_existing_window(WINDOW_TITLE)
    # 冷启动快速路径：既无已打开窗口也无存活实例 PID，直接跳过 5 端口超时探测（省去 ~4s）
    if os.name == "nt" and not has_win and not live_port:
        return False

    ports = []
    if live_port:
        ports.append(live_port)
    for p in range(port, port + 5):
        if p not in ports:
            ports.append(p)

    for p in ports:
        try:
            with _LOCAL_OPENER.open(f"http://127.0.0.1:{p}/api/status", timeout=0.35) as r:
                info = json.loads(r.read().decode("utf-8"))
            if info.get("server") != "calc_app.py":
                continue
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            req = urllib.request.Request(
                f"http://127.0.0.1:{p}/api/push",
                data=body,
                method="POST",
                headers={
                    "Content-Type": "application/json",
                    "Origin": f"http://127.0.0.1:{p}",
                    "X-SR-Request": "1",
                },
            )
            with _LOCAL_OPENER.open(req, timeout=1.0) as pr:
                return pr.status == 200
        except Exception:
            continue
    return False


def _find_python_with_webview():
    cur = os.path.normcase(os.path.abspath(sys.executable))
    candidates, seen = [], set()

    def _add(p):
        if not p:
            return
        ap = os.path.normcase(os.path.abspath(p))
        if ap in seen or ap == cur or not os.path.isfile(p):
            return
        seen.add(ap)
        candidates.append(p)

    for d in os.environ.get("PATH", "").split(os.pathsep):
        if not d:
            continue
        for exe in ("pythonw.exe", "python.exe") if os.name == "nt" else ("python3", "python"):
            _add(os.path.join(d, exe))
    if os.name == "nt":
        local_app = os.environ.get("LOCALAPPDATA") or ""
        if local_app:
            for pat in ("Python3*\\pythonw.exe", "Python3*\\python.exe"):
                for hit in sorted(glob.glob(os.path.join(local_app, "Programs", "Python", pat)), reverse=True):
                    _add(hit)
    checked = set()
    for cand in candidates:
        cdir = os.path.normcase(os.path.dirname(cand))
        if cdir in checked:
            continue
        checked.add(cdir)
        probe = os.path.join(os.path.dirname(cand), "python.exe") if os.name == "nt" else cand
        if not os.path.isfile(probe):
            probe = cand
        try:
            kw = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL, "timeout": 5}
            if os.name == "nt":
                kw["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            if subprocess.run([probe, "-c", "import webview"], **kw).returncode == 0:
                if os.name == "nt":
                    pyw = os.path.join(os.path.dirname(cand), "pythonw.exe")
                    return pyw if os.path.isfile(pyw) else probe
                return probe
        except Exception:
            continue
    return None


def _start_local_server(port: int, ui_dir: str, data_web_dir: str, inv_path: str, win_ref: list,
                        hub_root: str = "", magicdata_url: str = "", embedded: bool = False):
    inv_lock = threading.Lock()
    inv_rev = [0]
    rt_lock = threading.Lock()
    rt = {
        "hub_root": hub_root or "",
        "data_web_dir": data_web_dir or "",
        "shared_data_dir": starrail_hub.data_dir(hub_root) if hub_root else "",
        "inv_path": inv_path,
        "fp_path": starrail_hub.farm_plan_path(hub_root) if hub_root else os.path.join(os.path.dirname(inv_path), "farm_plan.json"),
    }

    def _refresh_runtime(new_root: str = ""):
        with rt_lock:
            hr = new_root or rt["hub_root"] or starrail_hub.get_data_root()
            if hr:
                try:
                    starrail_hub.ensure_layout(hr)
                except Exception:
                    pass
                rt["hub_root"] = hr
                rt["shared_data_dir"] = starrail_hub.data_dir(hr)
                rt["inv_path"] = starrail_hub.inventory_path(hr)
                rt["fp_path"] = starrail_hub.farm_plan_path(hr)
                found = find_data_web_dir("", hr)
                if found:
                    rt["data_web_dir"] = found

    update_mgr = updater.UpdateManager(
        app_id=APP_ID,
        app_version=APP_VERSION,
        app_dir=APP_DIR,
        on_core_synced=_refresh_runtime,
    )

    _INV_CORE_KEYS = {
        "ok", "exists", "schema", "source", "updatedAt",
        "receivedAt", "count", "items", "stamina", "rev", "extraKeys",
    }

    def _load_inv():
        cur_inv = rt["inv_path"]
        if not os.path.isfile(cur_inv):
            return {
                "ok": True, "exists": False, "schema": "starrail-inventory-v1",
                "source": "", "updatedAt": "", "receivedAt": "", "count": 0,
                "items": {}, "stamina": None, "rev": inv_rev[0], "extraKeys": [],
            }
        try:
            mtime = int(os.path.getmtime(cur_inv))
            with open(cur_inv, encoding="utf-8") as f:
                d = json.load(f)
            rev = max(inv_rev[0], int(d.get("rev") or 1), mtime % 1000000)
            inv_rev[0] = rev
            items_map = d.get("items") if isinstance(d.get("items"), dict) else {}
            extras = {k: v for k, v in d.items() if k not in _INV_CORE_KEYS}
            out = {
                "ok": True, "exists": True,
                "schema": d.get("schema") or "starrail-inventory-v1",
                "source": d.get("source") or "",
                "updatedAt": d.get("updatedAt") or "",
                "receivedAt": d.get("receivedAt") or "",
                "count": len(items_map),
                "items": items_map,
                "stamina": d.get("stamina") if isinstance(d.get("stamina"), dict) else None,
                "rev": rev,
                "extraKeys": sorted(extras.keys()),
            }
            out.update(extras)
            return out
        except Exception:
            return {"ok": True, "exists": False, "count": 0, "items": {}, "stamina": None, "rev": inv_rev[0], "extraKeys": []}

    def _save_inv(body: dict):
        if not isinstance(body, dict):
            return None, "invalid json"
        raw_items = body.get("items")
        raw_stam = body.get("stamina")
        incoming_extras = {k: v for k, v in body.items() if k not in _INV_CORE_KEYS}
        if raw_items is None and raw_stam is None and not incoming_extras:
            return None, "missing items, stamina, or data payload"
        with inv_lock:
            prev = _load_inv()
            items_map = dict(prev.get("items") or {})
            if isinstance(raw_items, dict):
                items_map = {str(k): max(0, int(float(v))) for k, v in raw_items.items() if k and str(v) != ""}
            prev_stam = prev.get("stamina") if isinstance(prev.get("stamina"), dict) else None
            if isinstance(raw_stam, dict):
                stam = dict(prev_stam or {})
                stam.update(raw_stam)
            else:
                stam = prev_stam
            merged_extras = {k: v for k, v in prev.items() if k not in _INV_CORE_KEYS}
            for k, v in incoming_extras.items():
                if v is None:
                    merged_extras.pop(k, None)
                else:
                    merged_extras[k] = v
            rev = max(inv_rev[0], int(prev.get("rev") or 0)) + 1
            inv_rev[0] = rev
            record = {
                "schema": body.get("schema") or prev.get("schema") or "starrail-inventory-v1",
                "source": body.get("source") or prev.get("source") or "StarRailOCR",
                "updatedAt": body.get("updatedAt") or time.strftime("%Y-%m-%dT%H:%M:%S"),
                "receivedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
                "count": len(items_map),
                "items": items_map,
                "stamina": stam,
                "rev": rev,
            }
            record.update(merged_extras)
            starrail_hub.atomic_write_json(rt["inv_path"], record)
            return {
                "ok": True,
                "count": len(items_map),
                "hasStamina": bool(stam),
                "extraKeys": sorted(merged_extras.keys()),
                "rev": rev,
            }, None

    def _clear_inv():
        with inv_lock:
            cur_inv = rt["inv_path"]
            if os.path.isfile(cur_inv):
                try:
                    os.remove(cur_inv)
                except OSError:
                    pass
            inv_rev[0] += 1
            return {"ok": True, "cleared": True, "rev": inv_rev[0]}

    fp_lock = threading.Lock()

    def _load_farm_plan():
        cur_fp = rt["fp_path"]
        if not os.path.isfile(cur_fp):
            return {"ok": True, "exists": False, "schema": "starrail-farm-plan-v1", "rev": 0, "updatedAt": "", "source": "calc", "rows": []}
        try:
            with open(cur_fp, encoding="utf-8") as f:
                d = json.load(f)
            if isinstance(d, dict):
                out = dict(d)
                out.setdefault("ok", True)
                out["exists"] = True
                return out
        except Exception:
            pass
        return {"ok": True, "exists": False, "schema": "starrail-farm-plan-v1", "rev": 0, "updatedAt": "", "source": "calc", "rows": []}

    def _save_farm_plan(body: dict):
        if not isinstance(body, dict) or not isinstance(body.get("rows"), list):
            return None, "missing rows list"
        with fp_lock:
            prev = _load_farm_plan()
            rev = int(prev.get("rev") or 0) + 1
            record = {
                "schema": body.get("schema") or "starrail-farm-plan-v1",
                "rev": rev,
                "updatedAt": body.get("updatedAt") or time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "source": body.get("source") or "calc",
                "rows": body.get("rows"),
            }
            for k, v in body.items():
                if k not in ("ok", "exists", "schema", "rev", "updatedAt", "source", "rows"):
                    record[k] = v
            starrail_hub.atomic_write_json(rt["fp_path"], record)
            return {"ok": True, "rev": rev, "count": len(record["rows"])}, None

    bound_port = [port]

    def _safe_file(base_dir: str, rel: str):
        base_abs = os.path.abspath(base_dir)
        full = os.path.abspath(os.path.join(base_abs, rel))
        try:
            ok = os.path.commonpath([base_abs, full]) == base_abs
        except ValueError:
            ok = False
        return full if (ok and os.path.isfile(full)) else None

    class Srv(ThreadingHTTPServer):
        daemon_threads = True
        allow_reuse_address = False

        def server_bind(self):
            if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            super().server_bind()

    class CalcHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def _send(self, code, body, ctype="application/json; charset=utf-8", no_store=True):
            raw = body if isinstance(body, bytes) else body.encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store" if no_store else "public, max-age=3600")
            self.end_headers()
            self.wfile.write(raw)

        def _json(self, code, obj):
            self._send(code, json.dumps(obj, ensure_ascii=False))

        def _check_write_security(self, require_json: bool = False):
            """CONTRACT.md v2.3 §4.2：校验 Host、Origin 与 Content-Type 防 DNS Rebinding / CSRF。"""
            bp = bound_port[0]
            host = (self.headers.get("Host") or "").strip().lower()
            allowed_hosts = {f"127.0.0.1:{bp}", f"localhost:{bp}", "127.0.0.1", "localhost"}
            if host and host not in allowed_hosts:
                return 403, "forbidden host"
            origin = (self.headers.get("Origin") or "").strip().lower()
            if origin:
                allowed_origins = {
                    f"http://127.0.0.1:{bp}", f"http://localhost:{bp}",
                    "http://127.0.0.1:8730", "http://localhost:8730",
                }
                if origin not in allowed_origins:
                    return 403, "forbidden origin"
            if self.headers.get("X-SR-Request") != "1":
                return 403, "missing X-SR-Request"
            if require_json:
                length = int(self.headers.get("Content-Length") or 0)
                ctype = (self.headers.get("Content-Type") or "").lower()
                if length > 0 and "application/json" not in ctype:
                    return 415, "Content-Type must be application/json"
            return None, None

        def do_DELETE(self):
            path = urllib.parse.urlparse(self.path).path
            err_code, err_msg = self._check_write_security(require_json=False)
            if err_code:
                return self._json(err_code, {"ok": False, "error": err_msg})
            if path == "/api/inventory":
                return self._json(200, _clear_inv())
            return self._json(404, {"ok": False, "error": "not found"})

        def do_GET(self):
            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path
            qs = urllib.parse.parse_qs(parsed.query)
            if path in ("/api/status", "/api/hub/status"):
                with inv_lock:
                    inv = _load_inv()
                cur_hub = rt["hub_root"]
                cur_shared = rt["shared_data_dir"]
                cur_data = rt["data_web_dir"]
                active_data = cur_shared if (cur_shared and os.path.isdir(cur_shared)) else cur_data
                packs = starrail_hub.get_core_pack_status(active_data)
                core_ver = ""
                if active_data:
                    mf_path = os.path.join(active_data, "manifest.json")
                    if os.path.isfile(mf_path):
                        try:
                            with open(mf_path, "r", encoding="utf-8") as mf:
                                core_ver = str((json.load(mf) or {}).get("version") or "")
                        except Exception:
                            core_ver = ""
                needs_boot = starrail_hub.needs_bootstrap() or not cur_hub
                needs_core = not (packs.get("core-meta") and packs.get("icons-common"))
                return self._json(200, {
                    "ok": True,
                    "id": APP_ID,
                    "version": APP_VERSION,
                    "pid": os.getpid(),
                    "embedded": bool(embedded),
                    "server": "calc_app.py",
                    "port": bound_port[0],
                    "dataRoot": cur_hub,
                    "dataDir": active_data,
                    "coreVersion": core_ver,
                    "suggestedRoot": starrail_hub.default_suggested_root(APP_DIR),
                    "requires": list(updater.DEFAULT_REQUIRES),
                    "packs": packs,
                    "needsBootstrap": needs_boot,
                    "needsCoreSync": needs_core,
                    "inventoryRev": inv.get("rev", 0),
                    "inventoryCount": inv.get("count", 0),
                })
            if path == "/api/task/progress":
                return self._json(200, update_mgr.get_progress())
            if path == "/api/app/check":
                force = (qs.get("force") or ["0"])[0] in ("1", "true", "yes")
                return self._json(200, update_mgr.check_app_update(rt["hub_root"], force=force))
            if path == "/api/inventory":
                with inv_lock:
                    return self._json(200, _load_inv())
            if path == "/api/farm-plan":
                with fp_lock:
                    return self._json(200, _load_farm_plan())
            if path == "/favicon.ico":
                return self._send(204, b"", "image/x-icon")

            rel = urllib.parse.unquote(path.lstrip("/")) or "index.html"
            calc_own_files = {"index.html", "base.css", "calc.css", "calc.js", "trace.js"}
            cur_shared = rt["shared_data_dir"]
            cur_data = rt["data_web_dir"]
            if rel.lower() in calc_own_files:
                full = _safe_file(ui_dir, rel)
            else:
                full = (
                    _safe_file(ui_dir, rel)
                    or _safe_file(APP_DIR, rel)
                    or (cur_shared and _safe_file(cur_shared, rel))
                    or (cur_data and _safe_file(cur_data, rel))
                )
            if not full and rel.lower() not in calc_own_files and magicdata_url:
                try:
                    remote = f"{magicdata_url}/{urllib.parse.quote(rel, safe='/')}"
                    with _LOCAL_OPENER.open(remote, timeout=2.5) as resp:
                        raw = resp.read()
                        ctype = resp.headers.get("Content-Type") or MIME.get(os.path.splitext(rel)[1].lower(), "application/octet-stream")
                        ext = os.path.splitext(rel)[1].lower()
                        return self._send(200, raw, ctype, no_store=ext in (".html", ".js", ".css", ".json"))
                except Exception:
                    pass
            if not full:
                return self._send(404, "not found", "text/plain; charset=utf-8")
            ext = os.path.splitext(full)[1].lower()
            with open(full, "rb") as f:
                raw = f.read()
            self._send(200, raw, MIME.get(ext, "application/octet-stream"),
                       no_store=ext in (".html", ".js", ".css", ".json"))

        def do_POST(self):
            path = urllib.parse.urlparse(self.path).path
            err_code, err_msg = self._check_write_security(require_json=True)
            if err_code:
                return self._json(err_code, {"ok": False, "error": err_msg})
            try:
                length = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(length).decode("utf-8") or "{}") if length > 0 else {}
            except Exception:
                body = {}
            if path == "/api/inventory":
                res, err = _save_inv(body)
                return self._json(400, {"ok": False, "error": err}) if err else self._json(200, res)
            if path == "/api/inventory/clear":
                return self._json(200, _clear_inv())
            if path == "/api/farm-plan":
                res, err = _save_farm_plan(body)
                return self._json(400, {"ok": False, "error": err}) if err else self._json(200, res)
            if path == "/api/hub/data-root":
                chosen = ""
                if body.get("pick"):
                    chosen = _prompt_first_run_data_root(rt["hub_root"] or starrail_hub.default_suggested_root(APP_DIR))
                    if not chosen:
                        return self._json(200, {"ok": True, "cancelled": True})
                else:
                    raw_root = str(body.get("dataRoot") or "").strip()
                    if not raw_root:
                        return self._json(400, {"ok": False, "error": "missing dataRoot"})
                    chosen = starrail_hub.save_bootstrap(raw_root)
                _refresh_runtime(chosen)
                packs = starrail_hub.get_core_pack_status(rt["shared_data_dir"] or rt["data_web_dir"])
                return self._json(200, {
                    "ok": True,
                    "dataRoot": chosen,
                    "dataDir": rt["shared_data_dir"],
                    "packs": packs,
                })
            if path == "/api/core/sync":
                target_root = str(body.get("dataRoot") or "").strip()
                if target_root:
                    chosen = starrail_hub.save_bootstrap(target_root)
                    _refresh_runtime(chosen)
                elif not rt["hub_root"]:
                    chosen = starrail_hub.save_bootstrap(starrail_hub.default_suggested_root(APP_DIR))
                    _refresh_runtime(chosen)
                ok, msg = update_mgr.start_core_sync(
                    rt["hub_root"],
                    force=bool(body.get("force")),
                    skip_mirrors=body.get("skipMirrors") if isinstance(body.get("skipMirrors"), list) else None,
                )
                return self._json(200 if ok else 409, {"ok": ok, "message": msg, "dataRoot": rt["hub_root"]})
            if path == "/api/core/cancel":
                update_mgr.cancel()
                return self._json(200, {"ok": True})
            if path == "/api/app/update":
                if embedded:
                    return self._json(409, {"ok": False, "error": "当前处于 StarRailToolbox 内嵌模式，请由 Toolbox 统一更新"})
                ok, msg = update_mgr.start_app_update(
                    rt["hub_root"],
                    skip_mirrors=body.get("skipMirrors") if isinstance(body.get("skipMirrors"), list) else None,
                )
                return self._json(200 if ok else 409, {"ok": ok, "message": msg})
            if path == "/api/app/open-release":
                raw_url = str(body.get("url") or f"https://github.com/{updater.APP_REPO}/releases/latest").strip()
                if not raw_url.startswith("https://github.com/MingShengZouZu/"):
                    return self._json(400, {"ok": False, "error": "仅允许打开 StarRailHub 官方 GitHub 页面"})
                try:
                    webbrowser.open(raw_url)
                    return self._json(200, {"ok": True, "url": raw_url})
                except Exception as exc:
                    return self._json(500, {"ok": False, "error": f"打开浏览器失败：{exc}"})
            if path == "/api/push":
                win = win_ref[0]
                if win is not None:
                    try:
                        if any(body.get(k) for k in ("char", "lc", "relic")):
                            payload = json.dumps(body, ensure_ascii=False)
                            win.evaluate_js(f"window.__SR_CALC_PUSH__ && window.__SR_CALC_PUSH__({payload})")
                        win.restore()
                    except Exception:
                        pass
                _focus_existing_window(WINDOW_TITLE)
                return self._json(200, {"ok": True})
            return self._json(404, {"ok": False, "error": "unknown api"})

    # §5.3 端口占用与双开防闪退：优先绑定默认端口；冲突时探活识别自身实例或顺延空闲端口
    try:
        httpd = Srv(("127.0.0.1", port), CalcHandler)
        bound_port[0] = port
        return httpd, port
    except OSError:
        try:
            with _LOCAL_OPENER.open(f"http://127.0.0.1:{port}/api/status", timeout=0.6) as r:
                info = json.loads(r.read().decode("utf-8"))
            if info.get("id") == APP_ID or info.get("server") == "calc_app.py":
                if not embedded:
                    _focus_existing_window(WINDOW_TITLE)
                return "self_running", port
        except Exception:
            pass

    for p in range(port + 1, port + 51):
        try:
            httpd = Srv(("127.0.0.1", p), CalcHandler)
            bound_port[0] = p
            return httpd, p
        except OSError:
            continue
    try:
        httpd = Srv(("127.0.0.1", 0), CalcHandler)
        actual_port = int(httpd.server_address[1])
        bound_port[0] = actual_port
        return httpd, actual_port
    except OSError:
        return None, None


def main(argv=None) -> int:
    _safe_stdout()
    ap = argparse.ArgumentParser(description="StarRail-Calc 独立养成计算器")
    ap.add_argument("--port", type=int, default=DEFAULT_PORT, help="本地服务端口（默认 8732）")
    ap.add_argument("--data-dir", default="", help="数据库 web 数据目录路径")
    ap.add_argument("--char", default="", help="预填角色 ID")
    ap.add_argument("--lc", default="", help="预填光锥 ID")
    ap.add_argument("--relic", default="", help="预填遗器 ID")
    ap.add_argument("--debug", action="store_true", help="开启调试工具")
    ap.add_argument("--no-gui", action="store_true", help="仅启动本地 HTTP 服务，不打开桌面窗口（供工具箱内嵌使用）")
    ap.add_argument("--smoke-test", action="store_true", help="启动验证后自动退出")
    args = ap.parse_args(argv)

    _ensure_dotnet_remote_sources_config()
    _ensure_pythonnet_ascii_path()

    hub_root = starrail_hub.get_data_root()
    push_payload = {k: v for k, v in (("char", args.char), ("lc", args.lc), ("relic", args.relic)) if v}
    if not args.smoke_test and not args.no_gui:
        if _try_push_existing(args.port, push_payload, hub_root):
            return 0
        if not push_payload and _focus_existing_window(WINDOW_TITLE):
            return 0

    # 若已有 hub_root 则确保目录骨架存在；未配置或缺少 StarRailCore 底库时不再阻断退出，
    # 而是交由前端 3 步星轨居中引导页完成目录选择与按需底库同步（CONTRACT.md v2.5 §5.4）
    if hub_root:
        try:
            starrail_hub.ensure_layout(hub_root)
        except Exception:
            pass

    live_md = starrail_hub.get_live_service("magicdata", hub_root)
    magicdata_url = str(live_md.get("url") or "").rstrip("/") if live_md else ""
    data_web_dir = find_data_web_dir(args.data_dir, hub_root)
    ui_dir = _find_ui_dir(data_web_dir)
    inv_path = _inventory_path(data_web_dir, hub_root)

    # §5.3 无头 --smoke-test 自检：校验本地路由、静态资源与标准 /api/status 探活字段后退出
    if args.smoke_test:
        win_ref = [None]
        httpd, port = _start_local_server(
            args.port, ui_dir, data_web_dir, inv_path, win_ref,
            hub_root=hub_root, magicdata_url=magicdata_url, embedded=True,
        )
        if httpd == "self_running":
            return 0
        if httpd is None:
            print("[smoke-test] failed to bind local HTTP server", file=sys.stderr)
            return 1
        t = threading.Thread(target=httpd.serve_forever, name="sr-calc-smoke", daemon=True)
        t.start()
        ok = True
        try:
            with _LOCAL_OPENER.open(f"http://127.0.0.1:{port}/api/status", timeout=5) as r:
                st = json.loads(r.read().decode("utf-8"))
                required_keys = ("ok", "id", "version", "pid", "embedded")
                if r.status != 200 or not st.get("ok") or st.get("id") != APP_ID or not all(k in st for k in required_keys):
                    ok = False
                    print(f"[smoke-test] invalid /api/status payload: {st}", file=sys.stderr)
            for asset in ("/index.html", "/base.css", "/calc.css", "/calc.js", "/trace.js", "/assets/app.svg"):
                with _LOCAL_OPENER.open(f"http://127.0.0.1:{port}{asset}", timeout=5) as r:
                    if r.status != 200:
                        ok = False
                        print(f"[smoke-test] asset {asset} status={r.status}", file=sys.stderr)
        except Exception as exc:
            ok = False
            print(f"[smoke-test] exception: {exc}", file=sys.stderr)
        finally:
            try:
                httpd.shutdown()
                httpd.server_close()
            except Exception:
                pass
        return 0 if ok else 1

    if args.no_gui:
        win_ref = [None]
        httpd, port = _start_local_server(
            args.port, ui_dir, data_web_dir, inv_path, win_ref,
            hub_root=hub_root, magicdata_url=magicdata_url, embedded=True,
        )
        if httpd == "self_running":
            return 0
        if httpd is None:
            return 1
        t = threading.Thread(target=httpd.serve_forever, name="sr-calc-http", daemon=True)
        t.start()
        _write_runtime_info(port)
        starrail_hub.register_service(APP_ID, f"http://127.0.0.1:{port}", version=APP_VERSION, root=hub_root)
        _log_event(hub_root, "INFO", f"started headless v{APP_VERSION} on 127.0.0.1:{port}")
        stop_ev = threading.Event()
        def _on_sig(signum, frame):
            stop_ev.set()
        for sig_name in ("SIGINT", "SIGTERM"):
            sig_obj = getattr(signal, sig_name, None)
            if sig_obj is not None:
                try:
                    signal.signal(sig_obj, _on_sig)
                except Exception:
                    pass
        try:
            while not stop_ev.is_set():
                stop_ev.wait(0.5)
            return 0
        except KeyboardInterrupt:
            return 0
        finally:
            starrail_hub.unregister_service(APP_ID, root=hub_root)
            _clear_runtime_info()
            try:
                httpd.shutdown()
                httpd.server_close()
            except Exception:
                pass

    try:
        import webview
    except ImportError:
        if os.environ.get("SR_CALC_REEXEC") != "1":
            alt = _find_python_with_webview()
            if alt:
                env = os.environ.copy()
                env["SR_CALC_REEXEC"] = "1"
                cmd = [alt, os.path.abspath(__file__)] + (list(argv) if argv is not None else sys.argv[1:])
                kw = {"cwd": APP_DIR, "env": env}
                if os.name == "nt":
                    kw["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
                subprocess.Popen(cmd, **kw)
                return 0
        _notify_error("未安装 pywebview", "未检测到 pywebview，请执行：pip install pywebview")
        return 1

    win_ref = [None]
    httpd, port = _start_local_server(
        args.port, ui_dir, data_web_dir, inv_path, win_ref,
        hub_root=hub_root, magicdata_url=magicdata_url, embedded=False,
    )
    if httpd == "self_running":
        return 0
    if httpd is None:
        _log_event(hub_root, "ERROR", f"无法绑定本地端口（起始 {args.port}）")
        _notify_error("端口绑定失败", f"无法绑定本地服务端口（起始 {args.port}）。")
        return 1

    t = threading.Thread(target=httpd.serve_forever, name="sr-calc-http", daemon=True)
    t.start()
    _write_runtime_info(port)
    starrail_hub.register_service(APP_ID, f"http://127.0.0.1:{port}", version=APP_VERSION, root=hub_root)
    _log_event(hub_root, "INFO", f"started v{APP_VERSION} on 127.0.0.1:{port} (data={data_web_dir or magicdata_url or 'pending-onboarding'})")

    qs = urllib.parse.urlencode({"desktop": "1", **push_payload})
    url = f"http://127.0.0.1:{port}/index.html?{qs}"

    class CalcWindowAPI:
        def __init__(self):
            self._max = False

        def minimize(self):
            if win_ref[0] is not None:
                win_ref[0].minimize()

        def toggle_maximize(self):
            if win_ref[0] is None:
                return False
            if self._max:
                win_ref[0].restore()
                self._max = False
            else:
                win_ref[0].maximize()
                self._max = True
            return self._max

        def close(self):
            if win_ref[0] is not None:
                win_ref[0].destroy()

    wx, wy = _center_pos(CALC_WIDTH, CALC_HEIGHT)
    win = webview.create_window(
        WINDOW_TITLE,
        url=url,
        js_api=CalcWindowAPI(),
        x=wx,
        y=wy,
        width=CALC_WIDTH,
        height=CALC_HEIGHT,
        min_size=CALC_MIN_SIZE,
        resizable=True,
        frameless=True,
        easy_drag=False,
        shadow=True,
        background_color=BG_COLOR,
        text_select=True,
        zoomable=True,
    )
    win_ref[0] = win

    profile_dir = _profile_dir(hub_root)
    os.makedirs(profile_dir, exist_ok=True)
    start_kw = {
        "gui": "edgechromium" if os.name == "nt" else None,
        "debug": args.debug,
        "private_mode": False,
        "storage_path": profile_dir,
    }
    icon_cands = [
        os.path.join(APP_DIR, "assets", "app.ico"),
        os.path.join(getattr(sys, "_MEIPASS", ""), "calc_ui", "assets", "app.ico") if getattr(sys, "_MEIPASS", "") else "",
    ]
    for icon_cand in icon_cands:
        if icon_cand and os.path.isfile(icon_cand):
            start_kw["icon"] = icon_cand
            break

    try:
        webview.start(**start_kw)
    finally:
        starrail_hub.unregister_service(APP_ID, root=hub_root)
        _clear_runtime_info()
        _log_event(hub_root, "INFO", "stopped")
        try:
            httpd.shutdown()
            httpd.server_close()
        except Exception:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
