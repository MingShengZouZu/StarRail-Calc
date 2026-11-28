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
import socket
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

APP_DIR = (os.path.dirname(os.path.abspath(sys.executable))
           if getattr(sys, "frozen", False)
           else os.path.dirname(os.path.abspath(__file__)))

WINDOW_TITLE = "养成计算器 - StarRail-Calc"
DEFAULT_PORT = 8732
CALC_WIDTH = 940
CALC_HEIGHT = 760
CALC_MIN_SIZE = (760, 580)
BG_COLOR = "#0b0f1a"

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


def find_data_web_dir(cli_dir: str = "") -> str:
    """按优先级定位数据库 web 数据目录（含 data.js / data.json / srdata.js / assets/）。"""
    candidates = []
    if cli_dir:
        candidates.append(cli_dir)
        candidates.append(os.path.join(cli_dir, "web"))
    env_dir = (os.environ.get("STARRAIL_DATA_DIR") or "").strip()
    if env_dir:
        candidates.append(env_dir)
        candidates.append(os.path.join(env_dir, "web"))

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
    1. APP_DIR（独立解压目录）
    2. APP_DIR/modules/calc（EXE 放在 MagicData 根目录时）
    3. data_web_dir 同级 modules/calc
    4. PyInstaller --onefile 内嵌的 calc_ui/ 兜底目录
    """
    candidates = [
        APP_DIR,
        os.path.join(APP_DIR, "modules", "calc"),
    ]
    parent = os.path.dirname(data_web_dir) if os.path.basename(data_web_dir).lower() == "web" else data_web_dir
    candidates.append(os.path.join(parent, "modules", "calc"))
    meipass = getattr(sys, "_MEIPASS", "")
    if meipass:
        candidates.append(os.path.join(meipass, "calc_ui"))
    for cand in candidates:
        if os.path.isfile(os.path.join(cand, "index.html")) and os.path.isfile(os.path.join(cand, "calc.js")):
            return cand
    return APP_DIR


def _profile_dir() -> str:
    """将计算器 WebView2 缓存放在共享应用数据目录，避免污染 MagicData/data/。"""
    local_app = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    return os.path.join(local_app, "StarRailHub", "calc", "webview_profile")


def _inventory_path(data_web_dir: str) -> str:
    parent = os.path.dirname(data_web_dir) if os.path.basename(data_web_dir).lower() == "web" else data_web_dir
    d = os.path.join(parent, "data")
    if os.path.isdir(d):
        return os.path.join(d, "inventory.json")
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


def _try_push_existing(port: int, payload: dict) -> bool:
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
            with urllib.request.urlopen(f"http://127.0.0.1:{p}/api/status", timeout=0.35) as r:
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
            with urllib.request.urlopen(req, timeout=1.0) as pr:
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


def _start_local_server(port: int, ui_dir: str, data_web_dir: str, inv_path: str, win_ref: list):
    inv_lock = threading.Lock()
    inv_rev = [0]

    def _load_inv():
        if not os.path.isfile(inv_path):
            return {
                "ok": True, "exists": False, "schema": "starrail-magicdata-inventory-v1",
                "source": "", "updatedAt": "", "receivedAt": "", "count": 0,
                "items": {}, "stamina": None, "rev": inv_rev[0],
            }
        try:
            mtime = int(os.path.getmtime(inv_path))
            with open(inv_path, encoding="utf-8") as f:
                d = json.load(f)
            rev = max(inv_rev[0], int(d.get("rev") or 1), mtime % 1000000)
            inv_rev[0] = rev
            items_map = d.get("items") if isinstance(d.get("items"), dict) else {}
            return {
                "ok": True, "exists": True,
                "schema": d.get("schema") or "starrail-magicdata-inventory-v1",
                "source": d.get("source") or "",
                "updatedAt": d.get("updatedAt") or "",
                "receivedAt": d.get("receivedAt") or "",
                "count": len(items_map),
                "items": items_map,
                "stamina": d.get("stamina") if isinstance(d.get("stamina"), dict) else None,
                "rev": rev,
            }
        except Exception:
            return {"ok": True, "exists": False, "count": 0, "items": {}, "stamina": None, "rev": inv_rev[0]}

    def _save_inv(body: dict):
        if not isinstance(body, dict):
            return None, "invalid json"
        raw_items = body.get("items")
        raw_stam = body.get("stamina")
        if raw_items is None and raw_stam is None:
            return None, "missing items or stamina"
        with inv_lock:
            prev = _load_inv()
            items_map = dict(prev.get("items") or {})
            if isinstance(raw_items, dict):
                items_map = {str(k): max(0, int(float(v))) for k, v in raw_items.items() if k and str(v) != ""}
            stam = raw_stam if isinstance(raw_stam, dict) else prev.get("stamina")
            rev = max(inv_rev[0], int(prev.get("rev") or 0)) + 1
            inv_rev[0] = rev
            record = {
                "schema": body.get("schema") or "starrail-magicdata-inventory-v1",
                "source": body.get("source") or "StarRailOCR",
                "updatedAt": body.get("updatedAt") or time.strftime("%Y-%m-%dT%H:%M:%S"),
                "receivedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
                "count": len(items_map),
                "items": items_map,
                "stamina": stam,
                "rev": rev,
            }
            os.makedirs(os.path.dirname(inv_path), exist_ok=True)
            with open(inv_path, "w", encoding="utf-8") as f:
                json.dump(record, f, ensure_ascii=False, indent=2)
            return {"ok": True, "count": len(items_map), "hasStamina": bool(stam), "rev": rev}, None

    def _clear_inv():
        with inv_lock:
            if os.path.isfile(inv_path):
                try:
                    os.remove(inv_path)
                except OSError:
                    pass
            inv_rev[0] += 1
            return {"ok": True, "cleared": True, "rev": inv_rev[0]}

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

        def do_DELETE(self):
            path = urllib.parse.urlparse(self.path).path
            if path == "/api/inventory":
                if self.headers.get("X-SR-Request") != "1":
                    return self._json(403, {"ok": False, "error": "missing X-SR-Request"})
                return self._json(200, _clear_inv())
            return self._json(404, {"ok": False, "error": "not found"})

        def do_GET(self):
            path = urllib.parse.urlparse(self.path).path
            if path == "/api/status":
                with inv_lock:
                    inv = _load_inv()
                return self._json(200, {
                    "ok": True,
                    "server": "calc_app.py",
                    "version": "1.2.1",
                    "inventoryRev": inv.get("rev", 0),
                    "inventoryCount": inv.get("count", 0),
                })
            if path == "/api/inventory":
                with inv_lock:
                    return self._json(200, _load_inv())
            if path == "/favicon.ico":
                return self._send(204, b"", "image/x-icon")

            rel = urllib.parse.unquote(path.lstrip("/")) or "index.html"
            # 计算器自有前端入口禁止回退到宿主 data_web_dir（避免误展示图鉴页面）
            calc_own_files = {"index.html", "calc.js", "calc.css"}
            if rel.lower() in calc_own_files:
                full = _safe_file(ui_dir, rel)
            else:
                full = _safe_file(ui_dir, rel) or _safe_file(data_web_dir, rel)
            if not full:
                return self._send(404, "not found", "text/plain; charset=utf-8")
            ext = os.path.splitext(full)[1].lower()
            with open(full, "rb") as f:
                raw = f.read()
            self._send(200, raw, MIME.get(ext, "application/octet-stream"),
                       no_store=ext in (".html", ".js", ".css", ".json"))

        def do_POST(self):
            path = urllib.parse.urlparse(self.path).path
            if self.headers.get("X-SR-Request") != "1":
                return self._json(403, {"ok": False, "error": "missing X-SR-Request"})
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

    for p in range(port, port + 10):
        try:
            httpd = Srv(("127.0.0.1", p), CalcHandler)
            return httpd, p
        except OSError:
            continue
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
    ap.add_argument("--smoke-test", action="store_true", help="启动验证后自动退出")
    args = ap.parse_args(argv)

    push_payload = {k: v for k, v in (("char", args.char), ("lc", args.lc), ("relic", args.relic)) if v}
    if not args.smoke_test:
        if _try_push_existing(args.port, push_payload):
            return 0
        if not push_payload and _focus_existing_window(WINDOW_TITLE):
            return 0

    data_web_dir = find_data_web_dir(args.data_dir)
    if not data_web_dir:
        _notify_error(
            "未检测到数据底库",
            "StarRail-Calc 需要依赖 StarRail-MagicData 的游戏数据（data.js / srdata.js）。\n"
            "请先安装 StarRail-MagicData，或通过环境变量 STARRAIL_DATA_DIR 指定数据目录。",
        )
        return 1

    try:
        import webview
    except ImportError:
        if os.environ.get("SR_CALC_REEXEC") != "1":
            alt = _find_python_with_webview()
            if alt:
                env = os.environ.copy()
                env["SR_CALC_REEXEC"] = "1"
                cmd = [alt, os.path.abspath(__file__)] + (list(argv) if argv is not None else sys.argv[1:])
                if args.smoke_test:
                    return subprocess.run(cmd, cwd=APP_DIR, env=env).returncode
                kw = {"cwd": APP_DIR, "env": env}
                if os.name == "nt":
                    kw["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
                subprocess.Popen(cmd, **kw)
                return 0
        _notify_error("未安装 pywebview", "未检测到 pywebview，请执行：pip install pywebview")
        return 1

    ui_dir = _find_ui_dir(data_web_dir)
    inv_path = _inventory_path(data_web_dir)
    win_ref = [None]
    httpd, port = _start_local_server(args.port, ui_dir, data_web_dir, inv_path, win_ref)
    if httpd is None:
        _notify_error("端口被占用", f"端口 {args.port}-{args.port + 9} 均被占用。")
        return 1

    t = threading.Thread(target=httpd.serve_forever, name="sr-calc-http", daemon=True)
    t.start()
    _write_runtime_info(port)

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

    smoke_ok = [True]

    def _smoke(w):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/status", timeout=5) as r:
                if r.status != 200:
                    smoke_ok[0] = False
            time.sleep(1.2)
        except Exception:
            smoke_ok[0] = False
        finally:
            try:
                w.destroy()
            except Exception:
                pass

    profile_dir = _profile_dir()
    os.makedirs(profile_dir, exist_ok=True)
    start_kw = {
        "gui": "edgechromium" if os.name == "nt" else None,
        "debug": args.debug,
        "private_mode": False,
        "storage_path": profile_dir,
    }
    icon_cand = os.path.join(data_web_dir, "assets", "app.ico")
    if os.path.isfile(icon_cand):
        start_kw["icon"] = icon_cand

    try:
        if args.smoke_test:
            webview.start(_smoke, win, **start_kw)
        else:
            webview.start(**start_kw)
    finally:
        _clear_runtime_info()
        try:
            httpd.shutdown()
            httpd.server_close()
        except Exception:
            pass
    return 0 if smoke_ok[0] else 1


if __name__ == "__main__":
    sys.exit(main())
