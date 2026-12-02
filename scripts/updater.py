#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""StarRailCalc 独立运行闭环引擎（CONTRACT.md v2.5 §5.4）。

纯 Python 标准库零重依赖实现：
  1. 按 module.json.requires（core-meta + icons-common）自拉 StarRailCore 底库，
     严格校验 size/sha256 并按 §3.3 增量合并写入 <dataRoot>/data/manifest.json；
  2. 非阻塞检测 StarRailCalc 最新 Release，优先下载 *-app-patch.zip 校验覆盖并支持失败自动回滚；
  3. 统一可视化下载进度状态机（connecting -> downloading -> verifying -> extracting -> done/error），
     支持取消与切换镜像重试。
"""
import hashlib
import json
import os
import re
import shutil
import tempfile
import threading
import time
import urllib.error
import urllib.request
import zipfile
from typing import Callable, Dict, List, Optional, Tuple

import starrail_hub

CORE_REPO = "MingShengZouZu/StarRailCore"
APP_REPO = "MingShengZouZu/StarRailCalc"
DEFAULT_REQUIRES = ["core-meta", "icons-common"]
DEFAULT_MIRRORS = ["https://ghfast.top/", "https://ghproxy.net/", ""]
CONNECT_TIMEOUT = 8.0
READ_TIMEOUT = 30.0
CHUNK_SIZE = 65536


def _mirror_label(mirror: str) -> str:
    if not mirror:
        return "GitHub 直连"
    m = mirror.strip().rstrip("/")
    m = re.sub(r"^https?://", "", m)
    return m or "GitHub 直连"


def _parse_version(ver: str) -> Tuple[int, ...]:
    s = (ver or "").strip().lstrip("vV")
    parts = re.findall(r"\d+", s)
    return tuple(int(p) for p in parts) if parts else (0,)


def _is_newer(remote_ver: str, local_ver: str) -> bool:
    return _parse_version(remote_ver) > _parse_version(local_ver)


def get_mirrors(hub_root: str = "", skip_mirrors: Optional[List[str]] = None) -> List[str]:
    """按 §4.5 获取公共 GitHub 镜像回退链（支持 settings.json 覆盖，确保直连兜底）。"""
    mirrors = list(DEFAULT_MIRRORS)
    if hub_root:
        settings_path = os.path.join(hub_root, "user", "settings.json")
        if os.path.isfile(settings_path):
            try:
                with open(settings_path, "r", encoding="utf-8") as f:
                    cfg = json.load(f)
                custom = cfg.get("githubMirrors") or cfg.get("mirrors")
                if isinstance(custom, list) and custom:
                    cleaned = [str(x).strip() for x in custom if isinstance(x, str)]
                    if "" not in cleaned:
                        cleaned.append("")
                    mirrors = cleaned
            except Exception:
                pass
    skip_set = set(skip_mirrors or [])
    filtered = [m for m in mirrors if _mirror_label(m) not in skip_set and m not in skip_set]
    return filtered if filtered else list(DEFAULT_MIRRORS)


def _apply_mirror(url: str, mirror: str) -> str:
    if not mirror:
        return url
    prefix = mirror.rstrip("/") + "/"
    if url.startswith(prefix):
        return url
    return prefix + url


class CancelledError(Exception):
    pass


class UpdateManager:
    """统一管理后台底库同步与本体自更新任务（单任务串行，提供标准进度 JSON）。"""

    def __init__(self, app_id: str, app_version: str, app_dir: str,
                 on_core_synced: Optional[Callable[[str], None]] = None):
        self.app_id = app_id
        self.app_version = app_version
        self.app_dir = app_dir
        self.on_core_synced = on_core_synced
        self._lock = threading.Lock()
        self._cancel_ev = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._state: Dict[str, object] = self._idle_state()
        self._last_check: Optional[Dict[str, object]] = None
        self._last_check_ts: float = 0.0

    @staticmethod
    def _idle_state() -> Dict[str, object]:
        return {
            "stage": "idle",
            "stageLabel": "",
            "percent": 0.0,
            "downloadedBytes": 0,
            "totalBytes": 0,
            "speedBps": 0,
            "mirror": "",
            "done": True,
            "error": None,
            "task": "none",
            "cancelled": False,
            "needRestart": False,
            "needFullRelease": False,
            "releaseUrl": "",
        }

    def _ua(self) -> str:
        return f"StarRailHub/{self.app_id}/{self.app_version}"

    def _set_state(self, **kwargs):
        with self._lock:
            self._state.update(kwargs)

    def get_progress(self) -> Dict[str, object]:
        with self._lock:
            return dict(self._state)

    def is_running(self) -> bool:
        with self._lock:
            return not bool(self._state.get("done", True))

    def cancel(self) -> bool:
        self._cancel_ev.set()
        return True

    def _open_url(self, url: str, timeout: float = CONNECT_TIMEOUT):
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": self._ua(),
                "Accept": "application/vnd.github+json, application/json, */*",
            },
        )
        return urllib.request.urlopen(req, timeout=timeout)

    def _fetch_bytes_with_mirrors(self, raw_url: str, mirrors: List[str],
                                  label: str = "") -> Tuple[bytes, str]:
        last_err = ""
        for m in mirrors:
            if self._cancel_ev.is_set():
                raise CancelledError("用户已取消")
            mlabel = _mirror_label(m)
            self._set_state(
                stage="connecting",
                stageLabel=f"{label or '正在连接'}（{mlabel}）",
                mirror=mlabel,
            )
            url = _apply_mirror(raw_url, m)
            try:
                with self._open_url(url, timeout=CONNECT_TIMEOUT) as resp:
                    data = resp.read()
                return data, mlabel
            except Exception as exc:
                last_err = f"{mlabel}: {exc}"
                continue
        raise RuntimeError(f"所有镜像源均连接失败（{last_err}）")

    def _download_file_with_mirrors(self, raw_url: str, dst_path: str,
                                    mirrors: List[str], stage_label: str,
                                    expected_size: int = 0) -> str:
        last_err = ""
        for m in mirrors:
            if self._cancel_ev.is_set():
                raise CancelledError("用户已取消")
            mlabel = _mirror_label(m)
            self._set_state(
                stage="connecting",
                stageLabel=f"正在连接镜像：{mlabel}",
                mirror=mlabel,
                speedBps=0,
            )
            url = _apply_mirror(raw_url, m)
            try:
                with self._open_url(url, timeout=READ_TIMEOUT) as resp:
                    cl = resp.headers.get("Content-Length")
                    total = int(cl) if (cl and cl.isdigit()) else int(expected_size or 0)
                    downloaded = 0
                    t0 = time.monotonic()
                    last_tick = t0
                    last_bytes = 0
                    self._set_state(
                        stage="downloading",
                        stageLabel=stage_label,
                        mirror=mlabel,
                        downloadedBytes=0,
                        totalBytes=total,
                        percent=0.0,
                        speedBps=0,
                    )
                    with open(dst_path, "wb") as f:
                        while True:
                            if self._cancel_ev.is_set():
                                raise CancelledError("用户已取消")
                            chunk = resp.read(CHUNK_SIZE)
                            if not chunk:
                                break
                            f.write(chunk)
                            downloaded += len(chunk)
                            now = time.monotonic()
                            dt = now - last_tick
                            if dt >= 0.2 or (total > 0 and downloaded >= total):
                                speed = int((downloaded - last_bytes) / max(dt, 0.05))
                                pct = round(min(100.0, downloaded * 100.0 / total), 1) if total > 0 else 0.0
                                self._set_state(
                                    downloadedBytes=downloaded,
                                    totalBytes=total,
                                    percent=pct,
                                    speedBps=max(0, speed),
                                )
                                last_tick = now
                                last_bytes = downloaded
                    self._set_state(
                        downloadedBytes=downloaded,
                        totalBytes=max(total, downloaded),
                        percent=100.0,
                        speedBps=0,
                    )
                    return mlabel
            except CancelledError:
                raise
            except Exception as exc:
                last_err = f"{mlabel}: {exc}"
                try:
                    if os.path.isfile(dst_path):
                        os.remove(dst_path)
                except OSError:
                    pass
                continue
        raise RuntimeError(f"下载失败，所有镜像源不可用（{last_err}）")

    @staticmethod
    def _sha256_file(path: str) -> str:
        h = hashlib.sha256()
        with open(path, "rb") as f:
            for chunk in iter(lambda: f.read(CHUNK_SIZE), b""):
                h.update(chunk)
        return h.hexdigest().lower()

    @staticmethod
    def _safe_extract_zip(zip_path: str, dest_dir: str):
        dest_abs = os.path.abspath(dest_dir)
        os.makedirs(dest_abs, exist_ok=True)
        with zipfile.ZipFile(zip_path, "r") as zf:
            for info in zf.infolist():
                rel = info.filename.replace("\\", "/")
                if not rel or rel.startswith("/") or ".." in rel.split("/"):
                    continue
                target = os.path.abspath(os.path.join(dest_abs, rel))
                try:
                    if os.path.commonpath([dest_abs, target]) != dest_abs:
                        continue
                except ValueError:
                    continue
                if info.is_dir():
                    os.makedirs(target, exist_ok=True)
                else:
                    os.makedirs(os.path.dirname(target), exist_ok=True)
                    with zf.open(info, "r") as src, open(target, "wb") as dst:
                        shutil.copyfileobj(src, dst)

    def _read_requires(self) -> List[str]:
        mod_path = os.path.join(self.app_dir, "module.json")
        if os.path.isfile(mod_path):
            try:
                with open(mod_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                reqs = data.get("requires")
                if isinstance(reqs, list) and reqs:
                    return [str(x) for x in reqs if isinstance(x, str)]
            except Exception:
                pass
        return list(DEFAULT_REQUIRES)

    # ── 1. 按 requires 自拉 StarRailCore 底库（§5.4 第 1 条） ──

    def start_core_sync(self, hub_root: str, force: bool = False,
                        skip_mirrors: Optional[List[str]] = None) -> Tuple[bool, str]:
        if self.is_running():
            return False, "已有下载或更新任务正在运行"
        if not hub_root:
            return False, "请先选择共享数据目录 <dataRoot>"
        self._cancel_ev.clear()
        self._set_state(
            stage="connecting",
            stageLabel="正在连接 StarRailCore 获取清单…",
            percent=0.0,
            downloadedBytes=0,
            totalBytes=0,
            speedBps=0,
            mirror="",
            done=False,
            error=None,
            task="core-sync",
            cancelled=False,
            needRestart=False,
            needFullRelease=False,
            releaseUrl="",
        )
        t = threading.Thread(
            target=self._run_core_sync,
            args=(hub_root, force, skip_mirrors or []),
            name="sr-calc-core-sync",
            daemon=True,
        )
        self._thread = t
        t.start()
        return True, "started"

    def _run_core_sync(self, hub_root: str, force: bool, skip_mirrors: List[str]):
        tmp_dir = tempfile.mkdtemp(prefix="sr_core_sync_")
        try:
            starrail_hub.ensure_layout(hub_root)
            data_dir = starrail_hub.data_dir(hub_root)
            os.makedirs(data_dir, exist_ok=True)
            mirrors = get_mirrors(hub_root, skip_mirrors)
            requires = self._read_requires()

            manifest_url = f"https://github.com/{CORE_REPO}/releases/latest/download/manifest.json"
            raw_manifest, mlabel = self._fetch_bytes_with_mirrors(
                manifest_url, mirrors, label="正在获取 StarRailCore 清单"
            )
            remote_manifest = json.loads(raw_manifest.decode("utf-8"))
            remote_packs = remote_manifest.get("packs") or {}

            # 读取本地已安装 manifest.json（用于增量比对与增量合并写入）
            local_manifest_path = os.path.join(data_dir, "manifest.json")
            local_manifest = {}
            if os.path.isfile(local_manifest_path):
                try:
                    with open(local_manifest_path, "r", encoding="utf-8") as f:
                        d = json.load(f)
                    if isinstance(d, dict):
                        local_manifest = d
                except Exception:
                    local_manifest = {}
            local_packs = dict(local_manifest.get("packs") or {})
            disk_status = starrail_hub.get_core_pack_status(data_dir)

            # 仅拉取 requires 中缺失、目录为空或 sha256 变更的分包
            to_fetch = []
            for pid in requires:
                rinfo = remote_packs.get(pid)
                if not isinstance(rinfo, dict):
                    continue
                linfo = local_packs.get(pid) if isinstance(local_packs.get(pid), dict) else {}
                same_sha = (
                    not force
                    and disk_status.get(pid, False)
                    and linfo.get("sha256")
                    and linfo.get("sha256") == rinfo.get("sha256")
                )
                if not same_sha:
                    to_fetch.append((pid, rinfo))

            if not to_fetch:
                self._set_state(
                    stage="done",
                    stageLabel="所需 StarRailCore 底库已是最新版本",
                    percent=100.0,
                    done=True,
                    error=None,
                )
                if self.on_core_synced:
                    self.on_core_synced(hub_root)
                return

            total_cnt = len(to_fetch)
            for idx, (pid, rinfo) in enumerate(to_fetch, start=1):
                if self._cancel_ev.is_set():
                    raise CancelledError("用户已取消")
                asset = str(rinfo.get("asset") or f"{pid}.zip")
                expected_sha = str(rinfo.get("sha256") or "").lower()
                expected_size = int(rinfo.get("size") or 0)
                zip_url = f"https://github.com/{CORE_REPO}/releases/latest/download/{asset}"
                zip_dst = os.path.join(tmp_dir, asset)

                used_mirror = self._download_file_with_mirrors(
                    zip_url,
                    zip_dst,
                    mirrors,
                    stage_label=f"正在下载 {asset} ({idx}/{total_cnt})",
                    expected_size=expected_size,
                )

                # verifying
                self._set_state(
                    stage="verifying",
                    stageLabel=f"正在校验 {asset} SHA256 ({idx}/{total_cnt})",
                    mirror=used_mirror,
                    speedBps=0,
                )
                actual_size = os.path.getsize(zip_dst)
                if expected_size > 0 and actual_size != expected_size:
                    raise RuntimeError(f"{asset} 体积校验失败（期望 {expected_size} B，实际 {actual_size} B）")
                if expected_sha:
                    actual_sha = self._sha256_file(zip_dst)
                    if actual_sha != expected_sha:
                        raise RuntimeError(f"{asset} SHA256 校验不匹配，文件可能已损坏")

                # extracting
                self._set_state(
                    stage="extracting",
                    stageLabel=f"正在解压落盘 {asset} ({idx}/{total_cnt})",
                    mirror=used_mirror,
                )
                self._safe_extract_zip(zip_dst, data_dir)

                # §3.3 增量合并写入：仅记录本次实际校验落盘的分包
                local_packs[pid] = dict(rinfo)
                merged_manifest = {
                    "schema": remote_manifest.get("schema") or "starrail-core-v1",
                    "version": remote_manifest.get("version") or "",
                    "gameVersion": remote_manifest.get("gameVersion") or "",
                    "updatedAt": remote_manifest.get("updatedAt") or "",
                    "packs": local_packs,
                }
                starrail_hub.atomic_write_json(local_manifest_path, merged_manifest)

            if self.on_core_synced:
                self.on_core_synced(hub_root)

            self._set_state(
                stage="done",
                stageLabel="StarRailCore 底库初始化完成",
                percent=100.0,
                speedBps=0,
                done=True,
                error=None,
            )
        except CancelledError as exc:
            self._set_state(
                stage="error",
                stageLabel="已取消下载",
                speedBps=0,
                done=True,
                cancelled=True,
                error=str(exc),
            )
        except Exception as exc:
            self._set_state(
                stage="error",
                stageLabel="底库下载失败",
                speedBps=0,
                done=True,
                error=str(exc),
            )
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)

    # ── 2. 轻量本体自更新（§5.4 第 2 条） ──

    def check_app_update(self, hub_root: str = "", force: bool = False) -> Dict[str, object]:
        now = time.monotonic()
        if not force and self._last_check and (now - self._last_check_ts) < 300:
            return dict(self._last_check)
        api_url = f"https://api.github.com/repos/{APP_REPO}/releases/latest"
        try:
            with self._open_url(api_url, timeout=CONNECT_TIMEOUT) as resp:
                rel = json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            return {
                "ok": False,
                "currentVersion": self.app_version,
                "hasUpdate": False,
                "error": f"检查更新失败：{exc}",
            }

        tag = str(rel.get("tag_name") or "").strip()
        latest = tag.lstrip("vV")
        assets = rel.get("assets") or []
        patch_url = ""
        patch_sha_url = ""
        full_url = ""
        for a in assets:
            name = str(a.get("name") or "")
            dl = str(a.get("browser_download_url") or "")
            if name.endswith("-app-patch.zip"):
                patch_url = dl
            elif name.endswith("-app-patch.zip.sha256"):
                patch_sha_url = dl
            elif name.endswith("-release.zip"):
                full_url = dl

        res = {
            "ok": True,
            "currentVersion": self.app_version,
            "latestVersion": latest,
            "tag": tag,
            "hasUpdate": _is_newer(latest, self.app_version),
            "hasPatch": bool(patch_url),
            "patchUrl": patch_url,
            "patchShaUrl": patch_sha_url,
            "fullReleaseUrl": full_url,
            "releaseUrl": str(rel.get("html_url") or f"https://github.com/{APP_REPO}/releases/latest"),
            "releaseTitle": str(rel.get("name") or tag),
        }
        self._last_check = res
        self._last_check_ts = now
        return dict(res)

    def start_app_update(self, hub_root: str,
                         skip_mirrors: Optional[List[str]] = None) -> Tuple[bool, str]:
        if self.is_running():
            return False, "已有下载或更新任务正在运行"
        self._cancel_ev.clear()
        self._set_state(
            stage="connecting",
            stageLabel="正在检查 StarRailCalc 最新版本…",
            percent=0.0,
            downloadedBytes=0,
            totalBytes=0,
            speedBps=0,
            mirror="",
            done=False,
            error=None,
            task="app-update",
            cancelled=False,
            needRestart=False,
            needFullRelease=False,
            releaseUrl="",
        )
        t = threading.Thread(
            target=self._run_app_update,
            args=(hub_root, skip_mirrors or []),
            name="sr-calc-app-update",
            daemon=True,
        )
        self._thread = t
        t.start()
        return True, "started"

    def _run_app_update(self, hub_root: str, skip_mirrors: List[str]):
        tmp_dir = tempfile.mkdtemp(prefix="sr_app_upd_")
        backup_dir = ""
        try:
            info = self.check_app_update(hub_root, force=True)
            if not info.get("ok"):
                raise RuntimeError(str(info.get("error") or "无法获取最新版本信息"))
            if not info.get("hasUpdate"):
                self._set_state(
                    stage="done",
                    stageLabel=f"当前已是最新版本 v{self.app_version}",
                    percent=100.0,
                    done=True,
                )
                return

            release_url = str(info.get("releaseUrl") or "")
            patch_url = str(info.get("patchUrl") or "")
            patch_sha_url = str(info.get("patchShaUrl") or "")
            latest = str(info.get("latestVersion") or "")

            if not patch_url:
                self._set_state(
                    stage="done",
                    stageLabel=f"新版本 v{latest} 包含运行时变更，请下载完整包更新",
                    percent=100.0,
                    done=True,
                    needFullRelease=True,
                    releaseUrl=release_url,
                )
                return

            mirrors = get_mirrors(hub_root, skip_mirrors)
            zip_dst = os.path.join(tmp_dir, f"StarRailCalc-{latest}-app-patch.zip")
            used_mirror = self._download_file_with_mirrors(
                patch_url,
                zip_dst,
                mirrors,
                stage_label=f"正在下载增量补丁 v{latest}",
            )

            # 校验 SHA256（若存在 .sha256 资产）
            self._set_state(
                stage="verifying",
                stageLabel=f"正在校验增量补丁 v{latest} SHA256",
                mirror=used_mirror,
                speedBps=0,
            )
            if patch_sha_url:
                sha_bytes, _ = self._fetch_bytes_with_mirrors(
                    patch_sha_url, mirrors, label="正在获取补丁校验文件"
                )
                expected_sha = sha_bytes.decode("utf-8", errors="replace").strip().split()[0].lower()
                actual_sha = self._sha256_file(zip_dst)
                if len(expected_sha) == 64 and actual_sha != expected_sha:
                    raise RuntimeError("增量补丁 SHA256 校验失败，已中止更新")

            # 解压到临时目录，识别根目录剥离前缀
            self._set_state(
                stage="extracting",
                stageLabel="正在备份并原子覆盖业务文件…",
                mirror=used_mirror,
            )
            unpack_dir = os.path.join(tmp_dir, "unpacked")
            self._safe_extract_zip(zip_dst, unpack_dir)
            entries = os.listdir(unpack_dir)
            src_root = unpack_dir
            if len(entries) == 1 and os.path.isdir(os.path.join(unpack_dir, entries[0])):
                src_root = os.path.join(unpack_dir, entries[0])

            # 仅允许覆盖白名单业务路径，严禁触碰 _internal / 用户存档 / 底库
            allowed_top = {"web", "scripts", "assets", "module.json", "README.md", "LICENSE"}
            files_to_apply: List[Tuple[str, str]] = []
            for dp, _, fns in os.walk(src_root):
                for fn in fns:
                    src_file = os.path.join(dp, fn)
                    rel = os.path.relpath(src_file, src_root).replace("\\", "/")
                    top = rel.split("/")[0]
                    if top not in allowed_top or top == "_internal":
                        continue
                    files_to_apply.append((src_file, rel))

            if not files_to_apply:
                raise RuntimeError("增量补丁包内未发现有效业务文件")

            # 备份已有文件，失败自动回滚
            cache_base = os.path.join(hub_root, "cache", "calc") if hub_root else tmp_dir
            os.makedirs(cache_base, exist_ok=True)
            backup_dir = os.path.join(cache_base, f"backup-{self.app_version}-{int(time.time())}")
            os.makedirs(backup_dir, exist_ok=True)
            applied: List[str] = []
            try:
                for src_file, rel in files_to_apply:
                    dst_file = os.path.join(self.app_dir, rel.replace("/", os.sep))
                    if os.path.isfile(dst_file):
                        bk_file = os.path.join(backup_dir, rel.replace("/", os.sep))
                        os.makedirs(os.path.dirname(bk_file), exist_ok=True)
                        shutil.copy2(dst_file, bk_file)
                    os.makedirs(os.path.dirname(dst_file), exist_ok=True)
                    tmp_target = dst_file + ".upd.tmp"
                    shutil.copy2(src_file, tmp_target)
                    os.replace(tmp_target, dst_file)
                    applied.append(rel)
            except Exception as apply_err:
                # 自动回滚
                for rel in applied:
                    bk_file = os.path.join(backup_dir, rel.replace("/", os.sep))
                    dst_file = os.path.join(self.app_dir, rel.replace("/", os.sep))
                    try:
                        if os.path.isfile(bk_file):
                            shutil.copy2(bk_file, dst_file)
                    except OSError:
                        pass
                raise RuntimeError(f"覆盖文件失败，已自动回滚：{apply_err}")

            self._set_state(
                stage="done",
                stageLabel=f"增量更新至 v{latest} 完成，刷新或重启后生效",
                percent=100.0,
                speedBps=0,
                done=True,
                needRestart=True,
                releaseUrl=release_url,
            )
        except CancelledError as exc:
            self._set_state(
                stage="error",
                stageLabel="已取消更新",
                speedBps=0,
                done=True,
                cancelled=True,
                error=str(exc),
            )
        except Exception as exc:
            self._set_state(
                stage="error",
                stageLabel="应用更新失败",
                speedBps=0,
                done=True,
                error=str(exc),
            )
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)
