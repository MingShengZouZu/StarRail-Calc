<div align="center">

<img src="assets/app.svg" alt="StarRailCalc" width="84" height="84" />

# ✦ StarRailCalc

**【StarRailHub 生态】《崩坏：星穹铁道》独立桌面养成计算与刷取规划工作台**

100% 独立运行 · 零内置游戏数据 · 只读消费 StarRailCore · StarRailOCR & StarRailRunner 跨模块联动

[![Release](https://img.shields.io/github/v/release/MingShengZouZu/StarRailCalc?style=flat-square&color=e4c378&label=Release)](https://github.com/MingShengZouZu/StarRailCalc/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-6ea8fe?style=flat-square)](https://github.com/MingShengZouZu/StarRailCalc/releases/latest)
[![Contract](https://img.shields.io/badge/CONTRACT-v2.5.1-e4c378?style=flat-square)](https://github.com/MingShengZouZu/StarRailCore/blob/main/docs/CONTRACT.md)
[![License](https://img.shields.io/badge/License-MIT-8f9bb2?style=flat-square)](LICENSE)

[界面预览](#1-界面预览) · [生态全家桶](#2-starrailhub-生态全家桶导航) · [核心功能与边界](#3-核心功能与解耦边界) · [快速开始](#4-快速开始普通用户) · [开发与打包](#5-目录结构与开发测试打包)

</div>

---

## 1. 界面预览

<div align="center">

![StarRailCalc 独立桌面端主界面](docs/screenshots/main.png)

*默认 `940×760` 窄窗口无边框深空界面（StarRailHub Design System v1）：精简单行开拓力条 · 三槽位工作台 · 平滑折叠行迹栏 · 四格缺口仪表盘 · 刷取计划表*

</div>

---

## 2. StarRailHub 生态全家桶导航

```mermaid
flowchart TB
    Core["StarRailCore\n0 号纯数据底库（三层按需分包）"]
    DataRoot[("<dataRoot>\n共享只读 data/ + 共享存档 user/")]
    Toolbox["StarRailToolbox (:8730)\n可选模块管家 · 多标签内嵌工作台"]
    MagicData["StarRailMagicData (:8731)\n视觉图鉴观察"]
    Calc["StarRailCalc (:8732)\n养成计算与刷取规划（本仓）"]
    OCR["StarRailOCR (:8733)\n背包材料与开拓力识别"]
    Runner["StarRailRunner (:8734)\n自动化刷本执行器"]

    Core -->|按需分包校验落盘| DataRoot
    Toolbox -.->|可选装卸 / 多标签内嵌| MagicData
    Toolbox -.->|可选装卸 / 多标签内嵌| Calc
    Toolbox -.->|可选装卸 / 多标签内嵌| OCR
    Toolbox -.->|可选装卸 / 多标签内嵌| Runner
    MagicData <--> DataRoot
    Calc <--> DataRoot
    OCR <--> DataRoot
    Runner <--> DataRoot
```

| 生态模块 | 仓库 | 职责定位 | 默认端口 |
| :--- | :--- | :--- | :--- |
| `StarRailCore` | [MingShengZouZu/StarRailCore](https://github.com/MingShengZouZu/StarRailCore) | 0 号纯数据底库与三层按需分包、全生态契约总源 | 无 |
| `StarRailToolbox` | [MingShengZouZu/StarRailToolbox](https://github.com/MingShengZouZu/StarRailToolbox) | 可选模块管家、多源下载器与多标签内嵌工作台 | `127.0.0.1:8730` |
| `StarRailMagicData` | [MingShengZouZu/StarRailMagicData](https://github.com/MingShengZouZu/StarRailMagicData) | 纯视觉图鉴观察前端（角色 / 光锥 / 遗器 / 行迹图） | `127.0.0.1:8731` |
| **`StarRailCalc`（当前仓库）** | [**MingShengZouZu/StarRailCalc**](https://github.com/MingShengZouZu/StarRailCalc) | **独立养成材料计算与刷取规划工作台** | **`127.0.0.1:8732`** |
| `StarRailOCR` | [MingShengZouZu/StarRailOCR](https://github.com/MingShengZouZu/StarRailOCR) | 零点击背包材料与开拓力 OCR 识别工具 | `127.0.0.1:8733` |
| `StarRailRunner` | [MingShengZouZu/StarRailRunner](https://github.com/MingShengZouZu/StarRailRunner) | 自动化执行器前端（驱动外部小助手刷本） | `127.0.0.1:8734` |

> 全生态统一遵循唯一权威规范：[StarRailCore/docs/CONTRACT.md](https://github.com/MingShengZouZu/StarRailCore/blob/main/docs/CONTRACT.md)。

---

## 3. 核心功能与解耦边界

- **三槽位精确核算**：角色 + 光锥 + 遗器配装/强化三槽位联动，支持独立等级区间、「已突破」跳过开关、分星级经验曲线与推荐套装一键套用。
- **内置交互式行迹图**：内置独立行迹渲染器（仅读取 `StarRailCore` 的 `trace-data.js`），提供 5 档快捷预设与平滑 CSS Grid 折叠展开，零抖动联动总信用点与缺口。
- **跨模块数据互通**：共享 `<dataRoot>/user/inventory.json`（支持 `POST /api/inventory` 实时回填与前向无损扩展合并），并支持一键导出 `<dataRoot>/user/farm_plan.json` 供 `StarRailRunner` 消费。
- **清晰职责边界**：**零内置游戏数据与立绘**（仅声明强依赖 `core-meta` + `icons-common`，无 `art-hd` 时自动回退图标不报错）；支持 `--no-gui` + `iframe` 无缝内嵌至 `StarRailToolbox` 多标签工作台，脱离 Toolbox 亦可 100% 独立运行。

---

## 4. 快速开始（普通用户）

### 方式 A：通过 StarRailToolbox 一键安装（推荐）
1. 启动 [**StarRailToolbox**](https://github.com/MingShengZouZu/StarRailToolbox)，在模块商店中一键安装 **`StarRailCalc`**。
2. Toolbox 会自动按需拉取并校验 `StarRailCore` 的 `core-meta`（~0.3 MB）与 `icons-common`（~6.1 MB）落盘至 `<dataRoot>/data/`，并支持在多标签页内嵌或独立窗口启动。

### 方式 B：独立绿色版运行
1. 前往 [**Releases 最新版本页**](https://github.com/MingShengZouZu/StarRailCalc/releases/latest)，下载 **`StarRailCalc-<ver>-release.zip`**（附同名 `.sha256` 校验文件）。
2. 解压至任意目录（支持中文路径），双击 **`StarRailCalc.exe`**。
3. 首次启动按原生引导窗选择共享数据根目录 `<dataRoot>`（如 `D:\StarRailHubData`，指针写入 `%LOCALAPPDATA%\StarRailHub\bootstrap.json`）；若尚未下载 `StarRailCore` 基础包，界面将直接展示当前 `<dataRoot>/data/` 路径并引导同步或切换目录。

> [!TIP]
> 已有运行环境仅需更新程序本体时，可下载轻量增量包 **`StarRailCalc-<ver>-app-patch.zip`**（< 1 MB）覆盖，不会触碰任何用户存档或底库数据。

---

## 5. 目录结构与开发、测试、打包

### 仓库结构
```text
StarRailCalc/
├── assets/
│   ├── app.svg             # 家族同构矢量应用图标
│   └── app.ico             # Windows 打包图标
├── docs/screenshots/       # 当前大版本界面预览截图
├── scripts/
│   ├── calc_app.py         # 独立桌面入口（pywebview + 安全本地 HTTP 服务 + 端口防冲突）
│   ├── starrail_hub.py     # 轻 Hub 协议（bootstrap 定位 / 分包检测 / 原子读写 / 服务发现）
│   └── updater.py          # 零重依赖底库按需同步器 + 轻量增量自更新与回滚引擎
├── web/
│   ├── index.html          # 独立前端壳页与 3 步星轨缺库引导页
│   ├── base.css / calc.css # StarRailHub Design System v1（--sr-*）与自包含暗色样式
│   └── trace.js / calc.js  # 内置行迹渲染器与养成计算器核心逻辑
├── AGENTS.md               # 生态开发铁律（指向 StarRailCore/docs/CONTRACT.md）
├── module.json             # 生态模块清单（requires: core-meta, icons-common）
└── LICENSE                 # MIT 开源协议
```

### 本地启动与接口速查
```powershell
pip install pywebview
python scripts/calc_app.py                     # 启动无边框独立桌面窗口（默认 127.0.0.1:8732）
python scripts/calc_app.py --no-gui --port 8732  # 无窗口模式（供浏览器访问或 Toolbox 内嵌）
python scripts/calc_app.py --smoke-test        # 无头自动化启动自检
python ../StarRailCore/scripts/check_repo_contract.py .  # 生态契约自动体检
```

| 端点 | 方法 | 说明 |
| :--- | :--- | :--- |
| `/api/status`, `/api/hub/status` | `GET` | 标准探活（`ok/id/version/pid/embedded`）、`<dataRoot>`、`StarRailCore` 三层分包状态 |
| `/api/hub/data-root` | `POST` | 切换共享 `<dataRoot>`（后端原生目录选择弹窗，不依赖 `window.pywebview`） |
| `/api/core/sync`, `/api/core/cancel` | `POST` | 按 `requires` 自拉 `StarRailCore` 分包（增量合并 `manifest.json`）与取消 |
| `/api/task/progress` | `GET` | 统一可视化下载/更新进度 JSON 状态机 |
| `/api/app/check`, `/api/app/update` | `GET` / `POST` | 后台非阻塞版本检查与增量补丁自更新（含备份回滚与内嵌态避让） |
| `/api/inventory` | `GET` / `POST` / `DELETE` | 读写共享 `user/inventory.json`（含 `stamina` 300 上限与前向无损扩展合并） |
| `/api/farm-plan` | `GET` / `POST` | 读写共享 `user/farm_plan.json`（`starrail-farm-plan-v1`，供 `StarRailRunner` 消费） |
| `/api/push` | `POST` | 接收 `{ char, lc, relic }` 无刷新预填养成对象并前置窗口 |

> 所有写接口均严格绑定 `127.0.0.1`，并校验 `Host`、`Origin`、`X-SR-Request: 1` 与 `Content-Type: application/json`。

### PyInstaller 打包命令（`--onedir`）
```powershell
python -m PyInstaller --noconfirm --clean --onedir --noconsole --uac-admin `
  --name StarRailCalc --icon "assets/app.ico" --distpath "dist" `
  --add-data "web/index.html;calc_ui" --add-data "web/base.css;calc_ui" `
  --add-data "web/calc.css;calc_ui" --add-data "web/calc.js;calc_ui" --add-data "web/trace.js;calc_ui" `
  --add-data "assets/app.svg;calc_ui\assets" --add-data "assets/app.ico;calc_ui\assets" `
  --exclude-module tkinter --exclude-module _tkinter --exclude-module setuptools `
  --exclude-module pkg_resources --exclude-module wheel --exclude-module unittest `
  --exclude-module pydoc --exclude-module doctest --exclude-module test `
  scripts/calc_app.py
```

---

## 6. 免责声明与开源协议

- 本项目基于 [MIT License](LICENSE) 开源，仅作非商业性质的玩家辅助计算与数据展示工具。
- 《崩坏：星穹铁道》游戏内所有角色、光锥、遗器、道具名称及美术素材版权均归米哈游（HoYoverse）所有；游戏底层数据来源于开源社区与 [`StarRailCore`](https://github.com/MingShengZouZu/StarRailCore) 构建产物。
