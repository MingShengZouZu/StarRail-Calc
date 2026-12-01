<div align="center">

<img src="assets/app.ico" alt="StarRail-Calc" width="84" height="84" />

# ✦ StarRail-Calc

**《崩坏：星穹铁道》独立桌面养成与刷取规划计算器**

100% 独立双击运行 · 零重复游戏资源 · StarRailOCR 实时联动 · 窄窗口零抖动交互

[![Release](https://img.shields.io/github/v/release/MingShengZouZu/StarRail-Calc?style=flat-square&color=e8c46a&label=Release)](https://github.com/MingShengZouZu/StarRail-Calc/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-3b82f6?style=flat-square)](https://github.com/MingShengZouZu/StarRail-Calc/releases/latest)
[![Python](https://img.shields.io/badge/Python-3.10%2B-3776ab?style=flat-square)](#%EF%B8%8F-开发者与打包指南)
[![Ecosystem](https://img.shields.io/badge/Ecosystem-StarRailHub%20v1.0-8b7bff?style=flat-square)](#-starrailhub-v10-生态架构)
[![License](https://img.shields.io/badge/License-MIT-64748b?style=flat-square)](LICENSE)

[立即下载](#-快速开始) · [界面预览](#-界面预览) · [核心功能](#-核心功能详解) · [生态架构](#-starrailhub-v10-生态架构) · [API 与扩展](#-本地-http-api-与前向扩展) · [开发者指南](#%EF%B8%8F-开发者与打包指南)

</div>

---

## 📸 界面预览

<div align="center">

![StarRail-Calc 独立桌面端主界面](assets/preview/main.png)

*默认 `940×760` 窄窗口无边框深空界面：精简单行开拓力条 · 三槽位工作台 · 折叠行迹快切栏 · 四格缺口仪表盘 · 实时刷取计划表*

</div>

---

## ✨ 为什么选择 StarRail-Calc？

| 特性 | 说明 |
| --- | --- |
| **🚀 独立秒开 · 零重复资源** | `--onedir` 零解压打包，双击 `StarRail-Calc.exe` 直接启动，无需先开图鉴或浏览器；只读复用 `StarRail-MagicData` 游戏数据与图标，零重复拷贝。 |
| **🖥️ 窄窗口精简 · 零抖动交互** | 专为 `940×760`（最小 `760×580`）桌面窗口打磨，全局稳定滚动条槽位与平滑折叠动效，计算口径收纳至 `i` 浮窗、次要状态与掉落参数收纳至 `⚙` 设置中心。 |
| **🧮 三槽位 + 交互式行迹图** | 角色 + 光锥 + 遗器配装/强化三槽位联动，内嵌 5 档快捷行迹预设与可展开交互式行迹树，精确核算信用点、经验书、突破材料与周本次数。 |
| **🔗 StarRailOCR 实时联动与扩展** | 共享 `<dataRoot>/user/inventory.json` 并监听 `POST /api/inventory`，支持背包材料与开拓力实时回填，且前向无损透传任意未来扩展数据域。 |

---

## 🚀 快速开始

### 方式一：下载绿色成品版（推荐 · 开箱即用）

无需安装 Python 或任何运行环境，3 步即可使用：

1. 前往 [**Releases 最新版本页**](https://github.com/MingShengZouZu/StarRail-Calc/releases/latest)，下载完整绿色版 **`StarRail-Calc-<ver>-release.zip`**。
2. 解压到任意目录（支持中文路径）。
3. 双击根目录下的 **`StarRail-Calc.exe`**，首次启动时按原生引导窗口选择或确认 `StarRailHub` 共享数据目录即可进入主界面。

> [!TIP]
> 若已安装运行环境或使用 `StarRail-Toolbox` 管理组件，仅需更新程序逻辑与前端页面时可下载轻量增量包 **`StarRail-Calc-<ver>-app-patch.zip`**（约 60 KB）。

### 方式二：从源码运行（开发者）

环境要求：**Windows 10 / 11**、**Python 3.10+**、系统内置 **Edge WebView2 Runtime**：

```powershell
# 克隆仓库
git clone https://github.com/MingShengZouZu/StarRail-Calc.git
cd StarRail-Calc

# 安装桌面窗口依赖
pip install pywebview

# 启动无边框独立桌面窗口
python calc_app.py

# 或仅启动本地 HTTP 服务（供浏览器访问或工具箱内嵌）
python calc_app.py --no-gui --port 8732
```

### 常用命令行参数

| 参数 | 说明 |
| --- | --- |
| `--port <端口>` | 指定本地 HTTP 服务端口（默认 `8732`，被占用时自动顺延） |
| `--data-dir <目录>` | 手动指定游戏数据底库目录（含 `data.js` / `srdata.js` / 图标资源） |
| `--char <ID>` | 启动时预填指定角色（若已有实例运行则无刷新前置并切换） |
| `--lc <ID>` | 启动时预填指定光锥 |
| `--relic <ID>` | 启动时预填指定遗器套装 |
| `--no-gui` | 仅启动本地 HTTP 服务，不打开桌面窗口 |
| `--debug` | 开启 WebView2 开发者调试工具 |
| `--smoke-test` | 无窗口启动自检后自动退出（用于打包验证与 CI） |

---

## 📚 核心功能详解

### 1. 三槽位养成工作台
- **角色养成**：可视化筛选弹窗（星级 / 属性 / 命途 / 关键词），独立等级区间滑块、`1→80 / 1→70 / 70→80 / 满级` 快捷预设，以及突破节点「已突破」精确跳过开关。
- **光锥养成**：优先展示与当前角色同命途的推荐光锥，支持「跟随角色等级同步」或独立设置等级区间与突破状态，按 5★ / 4★ / 3★ 分别校准经验曲线。
- **遗器配装 & 强化估算**：自动套用角色推荐外圈 / 内圈套装，支持 `4件套` 与 `2+2` 散搭切换，内置 5★ 遗器强化件数与区间（`6件 +15`、`4件 +15` 等）的经验、遗失晶块与信用点核算。

### 2. 内嵌交互式行迹图
- 选中角色后自动挂载行迹快捷栏，一键切换 **全满 / 进阶 / 常用 / 开荒 / 不计** 5 档预设。
- 点击「行迹图」通过 CSS Grid 平滑展开完整交互式行迹节点树，支持逐级微调并与总信用点及刷取缺口实时联动。

### 3. 四格缺口仪表盘与四大结果视图
- **四格核心仪表盘**：直观汇总「本次养成总信用点（含背包余额比对）」「预计总开拓力与刷齐日期」「刷取总次数与就绪率」「历战余响（周本）次数与周数」。
- **刷取计划**：按副本归类核算缺口、每次期望、所需次数与体力；支持「只看缺口」「含行迹」、行内滑块微调、`OCR / 手动` 来源标记与单行 `↺OCR` 恢复；「命运的足迹」与「敌人掉落」默认折叠为单行缺口摘要卡片，点击平滑展开明细。
- **材料明细 / 刷取路线 / 背包库存**：分项核对经验书与突破材料、聚合秘境路线、按分类检索与微调背包库存。

### 4. 精简主界面与 `i` / `⚙` 辅助中心
- **顶置精简开拓力条**：仅保留同步状态、开拓力 / 后备 / 燃料快捷抵扣胶囊与「刷新同步」按钮，同步结果通过底部悬浮 Toast 明确提示。
- **计算口径按钮（`i`）**：支持鼠标悬停预览与点击固定展开，随时查阅经验曲线、信用点倍率与遗器/周本口径。
- **设置与状态中心（`⚙`）**：集中收纳完整 4 格体力资源卡（含星琼与总可用体力）、体力覆盖进度条、刷新同步 / 导入 JSON / 恢复 OCR / 清空数据、自定义副本掉落参数与周本上限、主界面显示偏好开关，以及版本、本机服务状态与数据目录信息。

---

## 🔗 StarRailHub v1.0 生态架构

`StarRail-Calc` 作为平级独立组件融入 **StarRailHub** 生态，与 `StarRail-MagicData`、`StarRail-Toolbox`、`StarRailOCR` 共享统一数据目录与服务发现机制：

```mermaid
flowchart LR
  UI["StarRail-Calc.exe<br/>(无边框 WebView2 窗口)"] -->|localhost:8732| SRV["calc_app.py<br/>(内嵌本机轻服务)"]
  SRV -->|只读游戏数据与图标| DATA["<dataRoot>/data/<br/>或 MagicData 服务代理"]
  SRV -->|原子读写共享库存| INV["<dataRoot>/user/inventory.json"]
  SRV -->|服务注册与发现| REG["<dataRoot>/services.json"]
  OCR["StarRailOCR"] -->|POST /api/inventory| SRV
  MD["StarRail-MagicData"] -->|POST /api/push| SRV
```

```text
%LOCALAPPDATA%\StarRailHub\
└── bootstrap.json              # 引导指针（记录用户选定的 <dataRoot>）

<dataRoot>\
├── data\                       # 共享只读游戏数据与素材底库
├── user\
│   └── inventory.json          # 原子写入的共享背包与开拓力数据
├── cache\
│   └── calc\                   # StarRail-Calc 独立 WebView2 缓存目录
├── logs\
│   └── calc.log                # 运行日志
└── services.json               # 运行时服务注册与跨应用自动发现
```

---

## 🔌 本地 HTTP API 与前向扩展

程序启动后默认监听 `http://127.0.0.1:8732`（写操作需携带请求头 `X-SR-Request: 1`）：

| 接口 | 方法 | 说明 |
| --- | --- | --- |
| `/api/status` | `GET` | 返回服务状态、版本号、数据目录、库存版本号 `inventoryRev` 与物品数量 |
| `/api/push` | `POST` | 接收 `{ "char", "lc", "relic" }`，无刷新切换当前养成对象并前置窗口 |
| `/api/inventory` | `GET` | 读取共享 `inventory.json` 中的全部背包、开拓力与扩展数据域 |
| `/api/inventory` | `POST` | 写入或合并更新背包、开拓力及任意扩展域数据（原子落盘） |
| `/api/inventory` | `DELETE` | 清空已同步的背包与开拓力数据 |

### 前向无损扩展能力
- **服务端无损透传与按域合并**：除 `items` 与 `stamina` 外，未来 StarRailOCR 扩展推送的任意顶层数据域（如 `characters`、`lightCones`、`relics`、`currencies`、`profile` 等）均会被完整持久化并随 `GET /api/inventory` 一并返回；单独推送某一数据域不会覆盖其他已存数据域。
- **前端自动承接**：`calc.js` 自动将所有扩展域收纳至 `state.ocr.extras` 并随本地状态持久化，无需破坏旧版协议即可平滑接入新功能。

---

## 🛠️ 开发者与打包指南

### 仓库结构

```text
StarRail-Calc/
├── assets/
│   ├── app.ico        # 应用图标
│   └── preview/       # 仓库界面预览图
├── calc_app.py        # 独立桌面程序入口（pywebview + 本地 HTTP 服务 + 首次启动引导）
├── starrail_hub.py    # StarRailHub v1.0 共享目录、原子写入与服务发现核心模块
├── index.html         # 独立前端壳页与窗口控制栏
├── calc.js            # 养成计算器核心逻辑（三槽位、行迹联动、OCR 同步、设置中心）
├── calc.css           # 自包含暗色主题样式与平缓零抖动动效
├── module.json        # 生态模块清单（供 StarRail-Toolbox / MagicData 探测与拉起）
└── LICENSE            # MIT 开源协议
```

### PyInstaller 打包命令（`--onedir`）

```powershell
python -m PyInstaller --noconfirm --clean --onedir --noconsole --uac-admin `
  --name StarRail-Calc `
  --icon "assets/app.ico" `
  --add-data "index.html;calc_ui" `
  --add-data "calc.js;calc_ui" `
  --add-data "calc.css;calc_ui" `
  --exclude-module tkinter --exclude-module _tkinter --exclude-module setuptools `
  --exclude-module pkg_resources --exclude-module wheel --exclude-module unittest `
  --exclude-module pydoc --exclude-module doctest --exclude-module test `
  calc_app.py
```

---

## 📜 版本演进

- **`v1.3.1`**：主界面状态精简、计算口径收纳为 `i` 浮窗、OCR 全套功能与掉落参数迁入 `⚙` 设置中心、命运的足迹与敌人掉落默认折叠、修复角色/光锥图像上偏与窄窗遗器换行、全面根治刷新同步与行迹图展开抖动、升级 OCR 接口为前向无损扩展。
- **`v1.3.0`**：全面对齐 `StarRailHub v1.0` 生态规范，新增首次启动共享数据目录原生引导窗，迁移至 `--onedir` 零解压打包与双发布包（完整绿色版 + 轻量增量包）。
- **`v1.2.x`**：深度适配 `940×760` / `760×580` 窄窗口布局，修复冷启动端口探测阻塞，优化启动速度与打包体积。
- **`v1.1.x`**：独立桌面程序成型，完成三槽位工作台、内嵌行迹图与 StarRailOCR 实时联动。

---

## 📄 开源协议与免责声明

- 本项目基于 [MIT License](LICENSE) 开源。
- 本项目为玩家自制的非官方辅助计算工具，与 HoYoverse / 米哈游无任何官方关联；游戏内角色、光锥、遗器与道具相关名称及素材版权均归原作者所有。
