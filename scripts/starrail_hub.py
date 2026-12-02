# -*- coding: utf-8 -*-
"""StarRailHub 生态共享数据目录与轻 Core 定位器（遵循 ECOSYSTEM-SPEC v1.0）。

定位优先级：
1. 环境变量 STARRAIL_HUB_HOME（最高优先级，用于开发/测试隔离）
2. C 盘门牌号指针 %LOCALAPPDATA%\\StarRailHub\\bootstrap.json（~100 B）
3. 未配置时返回空字符串，由桌面端触发首次引导选目录，或由无头模式回退旧路径。
"""
import ctypes
import json
import os
import shutil
import time

BOOTSTRAP_SCHEMA = "starrail-hub-bootstrap-v1"


def bootstrap_dir() -> str:
    """返回仅存放门牌号指针 bootstrap.json 的固定本机目录。"""
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
        return os.path.join(base, "StarRailHub")
    xdg = os.environ.get("XDG_DATA_HOME") or os.path.join(os.path.expanduser("~"), ".local", "share")
    return os.path.join(xdg, "StarRailHub")


def bootstrap_path() -> str:
    return os.path.join(bootstrap_dir(), "bootstrap.json")


def get_data_root() -> str:
    """解析当前生效的生态共享数据根目录；若尚未初始化则返回空字符串。"""
    env = (os.environ.get("STARRAIL_HUB_HOME") or "").strip()
    if env:
        return os.path.abspath(os.path.expanduser(env))
    bp = bootstrap_path()
    if os.path.isfile(bp):
        try:
            with open(bp, encoding="utf-8") as f:
                cfg = json.load(f)
            dr = (cfg.get("dataRoot") or "").strip() if isinstance(cfg, dict) else ""
            if dr:
                return os.path.abspath(os.path.expanduser(dr))
        except Exception:
            pass
    return ""


def needs_bootstrap() -> bool:
    return not bool(get_data_root())


def default_suggested_root(app_root: str = "") -> str:
    """为首次引导挑选默认推荐目录（优先当前程序所在非 C 盘，不占系统盘）。"""
    if os.name == "nt":
        if app_root:
            drive, _ = os.path.splitdrive(os.path.abspath(app_root))
            if drive and drive.upper() != "C:":
                return drive + os.sep + "StarRailHubData"
        docs = os.path.join(os.path.expanduser("~"), "Documents", "StarRailHubData")
        return os.path.abspath(docs)
    return os.path.abspath(os.path.join(os.path.expanduser("~"), "StarRailHubData"))


def data_dir(root: str) -> str:
    return os.path.join(root, "data")


def user_dir(root: str) -> str:
    return os.path.join(root, "user")


def cache_dir(app_id: str, root: str) -> str:
    return os.path.join(root, "cache", app_id)


def logs_dir(root: str) -> str:
    return os.path.join(root, "logs")


def log_path(app_id: str, root: str) -> str:
    return os.path.join(logs_dir(root), f"{app_id}.log")


def services_path(root: str) -> str:
    return os.path.join(root, "services.json")


def inventory_path(root: str) -> str:
    return os.path.join(user_dir(root), "inventory.json")


def farm_plan_path(root: str) -> str:
    return os.path.join(user_dir(root), "farm_plan.json")


def _dir_non_empty(path: str) -> bool:
    if not path or not os.path.isdir(path):
        return False
    try:
        for _, _, files in os.walk(path):
            if files:
                return True
    except OSError:
        return False
    return False


def get_core_pack_status(data_web_dir: str) -> dict:
    """按 CONTRACT.md v2.3 §4.1 检测 manifest.json 并核验三层分包磁盘目录非空。"""
    res = {
        "coreMeta": False,
        "iconsCommon": False,
        "artHd": False,
        "coreVersion": "",
        "manifestPacks": [],
    }
    if not data_web_dir or not os.path.isdir(data_web_dir):
        return res
    mf = os.path.join(data_web_dir, "manifest.json")
    packs = {}
    if os.path.isfile(mf):
        try:
            with open(mf, encoding="utf-8") as f:
                m = json.load(f)
            if isinstance(m, dict):
                res["coreVersion"] = str(m.get("version") or "")
                if isinstance(m.get("packs"), dict):
                    packs = m["packs"]
                    res["manifestPacks"] = sorted(packs.keys())
        except Exception:
            pass
    has_meta_files = (
        os.path.isfile(os.path.join(data_web_dir, "data.js"))
        and os.path.isfile(os.path.join(data_web_dir, "srdata.js"))
    )
    has_icons = _dir_non_empty(os.path.join(data_web_dir, "assets", "icon"))
    has_art = _dir_non_empty(os.path.join(data_web_dir, "assets", "image"))
    res["coreMeta"] = has_meta_files and (not packs or "core-meta" in packs)
    res["iconsCommon"] = has_icons and (not packs or "icons-common" in packs)
    res["artHd"] = has_art and (not packs or "art-hd" in packs)
    return res


def ensure_layout(root: str) -> str:
    """创建 <dataRoot> 下的标准目录树。"""
    norm = os.path.abspath(os.path.expanduser(root))
    for d in (norm, data_dir(norm), user_dir(norm), os.path.join(norm, "cache"), logs_dir(norm)):
        os.makedirs(d, exist_ok=True)
    return norm


def atomic_write_json(path: str, payload: dict) -> None:
    """写临时文件 + 原子 os.replace，避免多模块并发读写损坏文件。"""
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = f"{path}.{os.getpid()}.{int(time.time() * 1000)}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def save_bootstrap(root: str) -> str:
    """初始化目录树并将 <dataRoot> 原子写入 bootstrap.json。"""
    norm = ensure_layout(root)
    atomic_write_json(bootstrap_path(), {
        "schema": BOOTSTRAP_SCHEMA,
        "dataRoot": norm,
    })
    return norm


def migrate_legacy_inventory(legacy_path: str, root: str) -> bool:
    """若目标共享区尚无 inventory.json 而旧程序目录存在，则无损复制迁移。"""
    if not root or not legacy_path or not os.path.isfile(legacy_path):
        return False
    dst = inventory_path(root)
    if os.path.abspath(legacy_path) == os.path.abspath(dst) or os.path.isfile(dst):
        return False
    try:
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(legacy_path, dst)
        return True
    except OSError:
        return False


def is_pid_alive(pid: int) -> bool:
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


def get_live_service(app_id: str, root: str = ""):
    """读取 <dataRoot>/services.json 中指定模块的存活服务信息（校验 PID）。"""
    dr = root or get_data_root()
    if not dr:
        return None
    sp = services_path(dr)
    if not os.path.isfile(sp):
        return None
    try:
        with open(sp, encoding="utf-8") as f:
            data = json.load(f)
        entry = data.get(app_id) if isinstance(data, dict) else None
        if not isinstance(entry, dict):
            return None
        pid = int(entry.get("pid") or 0)
        url = str(entry.get("url") or "").strip().rstrip("/")
        if url and is_pid_alive(pid):
            return entry
    except Exception:
        pass
    return None


def register_service(app_id: str, url: str, version: str = "", root: str = "", pid: int = None) -> bool:
    """将当前运行中的模块服务注册至 <dataRoot>/services.json。"""
    dr = root or get_data_root()
    if not dr:
        return False
    sp = services_path(dr)
    try:
        data = {}
        if os.path.isfile(sp):
            with open(sp, encoding="utf-8") as f:
                loaded = json.load(f)
            if isinstance(loaded, dict):
                data = loaded
        data[app_id] = {
            "url": url,
            "pid": os.getpid() if pid is None else int(pid),
            "version": str(version or ""),
            "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        atomic_write_json(sp, data)
        return True
    except Exception:
        return False


def unregister_service(app_id: str, root: str = "", pid: int = None) -> bool:
    """退出时从 <dataRoot>/services.json 注销本进程记录。"""
    dr = root or get_data_root()
    if not dr:
        return False
    sp = services_path(dr)
    if not os.path.isfile(sp):
        return False
    try:
        with open(sp, encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict) or app_id not in data:
            return False
        want_pid = os.getpid() if pid is None else int(pid)
        cur = data.get(app_id)
        if isinstance(cur, dict) and cur.get("pid") not in (None, want_pid):
            return False
        data.pop(app_id, None)
        atomic_write_json(sp, data)
        return True
    except Exception:
        return False
