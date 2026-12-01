<div align="center">

# ✦ StarRail-Calc

**《崩坏：星穹铁道》独立桌面养成与刷取规划计算器**

[![Release](https://img.shields.io/github/v/release/MingShengZouZu/StarRail-Calc?style=flat-square&color=e4c378&label=最新版本)](https://github.com/MingShengZouZu/StarRail-Calc/releases)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-6ea8fe?style=flat-square)](https://github.com/MingShengZouZu/StarRail-Calc/releases)
[![Python](https://img.shields.io/badge/Python-3.10%2B-6ee7a8?style=flat-square)](https://www.python.org/)
[![Ecosystem](https://img.shields.io/badge/Ecosystem-StarRailHub%20v1.0-a78bfa?style=flat-square)](#starrailhub-v10-生态架构)
[![License](https://img.shields.io/github/license/MingShengZouZu/StarRail-Calc?style=flat-square&color=8f9bb2)](LICENSE)

*100% 独立双击运行 · 零重复游戏资源 · StarRailOCR 实时回填 · 窄窗口零抖动交互*

</div>

---

## 项目简介

**StarRail-Calc** 是面向《崩坏：星穹铁道》玩家的轻量级独立桌面养成计算器，遵循 **`StarRailHub v1.0`** 平级微内核生态规范：

- **可完全独立使用**：无需预先启动数据库或浏览器，双击 `StarRail-Calc.exe` 即可在 `940×760` 居中无边框桌面窗中运行，采用 `--onedir` 打包方案实现零解压秒开。
- **零重复数据底库**：只读复用 `StarRail-MagicData` 的游戏数据与素材图标，不额外拷贝冗余资源；同时也支持从数据库或工具箱一键拉起并无刷新预填目标角色、光锥与遗器。
- **与 StarRailOCR 实时联动**：内置本地 HTTP 接口（默认 `127.0.0.1:8732`），可直接接收背包材料与开拓力推送，自动核算真实缺口、剩余刷本次数与预计刷齐日期。

---

## 核心功能

### 1. 三槽位养成工作台
- **角色养成**：可视化筛选弹窗（支持星级 / 属性 / 命途 / 关键词检索），独立等级区间滑块、`1→80 / 1→70 / 70→80 / 满级` 快捷预设，以及突破节点「已突破」精确跳过开关。
- **光锥养成**：优先展示与当前角色同命途的推荐光锥，支持「跟随角色等级同步」或独立设置等级区间与突破状态，按 5★ / 4★ / 3★ 分别校准经验曲线。
- **遗器配装 & 强化估算**：自动套用角色推荐外圈 / 内圈套装，支持 `4件套` 与 `2+2` 散搭切换，内置 5★ 遗器强化件数与强化区间（如 `6件 +15`、`4件 +15`）的经验、遗失晶块与信用点核算。

### 2. 内嵌交互式行迹图
- 选中角色后自动挂载内嵌行迹面板，默认以紧凑快捷条呈现，一键切换 **全满 / 进阶 / 常用 / 开荒 / 不计** 5 档预设。
- 点击「行迹图」通过平滑折叠动效展开完整交互式行迹节点树，支持逐级微调与实时联动总信用点与材料缺口。

### 3. 缺口导向仪表盘与四大结果视图
- **四格核心仪表盘**：直观汇总「本次养成总信用点（含背包余额比对）」「预计总开拓力与刷齐日期」「刷取总次数与就绪率」「历战余响（周本）次数与周数」。
- **刷取计划**：按副本归类核算缺口、每次期望、所需次数与体力；支持「只看缺口」「含行迹」切换、行内滑块微调、`OCR / 手动` 来源标记与单行 `↺OCR` 一键恢复；「命运的足迹」与「敌人掉落」默认折叠为单行缺口摘要卡片，按需展开。
- **材料明细**：按角色、光锥、行迹、遗器分项列出经验书与各突破阶段材料清单，联动高亮背包是否已备齐。
- **刷取路线**：自动聚合所需拟造花萼、凝滞虚影、历战余响与遗器侵蚀隧洞的副本来源。
- **背包库存**：按「通用资产 / 晋阶材料 / 行迹材料 / 周本与足迹 / 敌方掉落」分类检索，支持「仅看本次养成相关」筛选与内联修改。

### 4. 精简主界面与集中式设置中心
- **顶置精简开拓力条**：主界面仅保留同步指示、开拓力 / 后备 / 燃料快捷抵扣胶囊与「刷新同步」按钮，同步结果通过底部悬浮 Toast 明确提示，全程零布局抖动。
- **计算口径按钮（`i`）**：顶栏右上角支持鼠标悬停预览与点击固定展开，随时查阅经验曲线、信用点倍率与遗器/周本口径。
- **设置与状态中心（`⚙`）**：集中收纳完整 4 格体力资源卡（含星琼与总可用体力）、体力覆盖进度条、导入 JSON / 恢复 OCR / 清空数据、自定义副本掉落参数与周本上限、主界面显示偏好开关，以及本机服务状态与数据目录信息。

---

## 快速开始

### 方式一：下载绿色版（推荐）
1. 前往 [Releases](https://github.com/MingShengZouZu/StarRail-Calc/releases) 下载最新版的 **`StarRail-Calc-<ver>-release.zip`**（完整绿色版）。
2. 解压至任意目录，双击运行 **`StarRail-Calc.exe`**（或通过 `StarRail-Toolbox` 一键安装与增量更新）。
3. 首次启动时会弹出原生引导窗口，选择或确认 `StarRailHub` 共享数据目录即可。

> 若已有运行环境仅需更新程序逻辑与前端页面，可下载轻量的 **`StarRail-Calc-<ver>-app-patch.zip`** 覆盖。

### 方式二：从源码运行
环境要求：**Windows 10 / 11**、**Python 3.10+**、系统内置 **Edge WebView2 Runtime**。

```powershell
# 安装桌面窗口依赖
pip install pywebview

# 启动独立桌面窗口
python calc_app.py

# 或仅启动本地 HTTP 服务（供浏览器访问或工具箱内嵌）
python calc_app.py --no-gui --port 8732
```

### 常用命令行参数

| 参数 | 说明 |
| :--- | :--- |
| `--port <端口>` | 指定本地 HTTP 服务端口（默认 `8732`，被占用时自动顺延） |
| `--data-dir <目录>` | 手动指定游戏数据底库目录（含 `data.js` / `srdata.js` / 图标资源） |
| `--char <ID>` | 启动时预填指定角色（若已有实例运行则无刷新前置并切换） |
| `--lc <ID>` | 启动时预填指定光锥 |
| `--relic <ID>` | 启动时预填指定遗器套装 |
| `--no-gui` | 仅启动本地 HTTP 服务，不打开桌面窗口 |
| `--debug` | 开启 WebView2 开发者调试工具 |
| `--smoke-test` | 无窗口启动自检后自动退出（用于打包验证与 CI） |

---

## StarRailHub v1.0 生态架构

`StarRail-Calc` 作为平级独立组件融入 **StarRailHub** 生态，与 `StarRail-MagicData`、`StarRail-Toolbox`、`StarRailOCR` 共享统一数据布局：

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

### 数据底库探测顺序
`--data-dir` → 环境变量 `STARRAIL_DATA_DIR` → `<dataRoot>/data` 与运行中的 `MagicData` 服务代理 → 同级 / 上级目录中的 `StarRail-MagicData/web` → `%LOCALAPPDATA%\StarRailHub\data`。

---

## 本地 HTTP API 与扩展协议

程序启动后默认监听 `http://127.0.0.1:8732`（写操作需携带请求头 `X-SR-Request: 1`）：

| 接口 | 方法 | 说明 |
| :--- | :--- | :--- |
| `/api/status` | `GET` | 返回服务状态、版本号、数据目录、库存版本号 `inventoryRev` 与物品数量 |
| `/api/push` | `POST` | 接收 `{ "char", "lc", "relic" }`，无刷新切换当前养成对象并前置窗口 |
| `/api/inventory` | `GET` | 读取共享 `inventory.json` 中的全部背包、开拓力与扩展数据域 |
| `/api/inventory` | `POST` | 写入或合并更新背包、开拓力及任意扩展域数据（原子落盘） |
| `/api/inventory` | `DELETE` | 清空已同步的背包与开拓力数据 |

### 前向无损扩展支持
`POST /api/inventory` 与 `GET /api/inventory` 支持**无损透传与按域合并**：
- 除内置的 `items`（材料 ID → 数量）与 `stamina`（开拓力 / 后备 / 燃料 / 星琼）外，任意新增的顶层数据域（例如 `characters`、`lightCones`、`relics`、`currencies`、`profile` 等）均会被完整持久化并返回，且单独推送某一数据域不会覆盖其他已存数据域。
- 前端自动将所有扩展域收纳至 `state.ocr.extras` 并随本地状态同步保留，便于未来平滑扩展更多 StarRailOCR 识别能力。

---

## 仓库结构

```text
StarRail-Calc/
├── calc_app.py        # 独立桌面程序入口（pywebview + 本地 HTTP 服务 + 首次启动引导）
├── starrail_hub.py    # StarRailHub v1.0 共享目录、原子写入与服务发现核心模块
├── index.html         # 独立前端壳页与窗口控制栏
├── calc.js            # 养成计算器核心逻辑（三槽位、行迹联动、OCR 同步、设置中心）
├── calc.css           # 自包含暗色主题样式与平缓零抖动动效
├── module.json        # 生态模块清单（供 StarRail-Toolbox / MagicData 探测与拉起）
└── LICENSE            # MIT 开源协议
```

---

## 本地打包说明

推荐使用 PyInstaller `--onedir` 模式打包，并将前端静态文件嵌入 `calc_ui` 作为兜底资源：

```powershell
python -m PyInstaller --noconfirm --clean --onedir --noconsole --uac-admin `
  --name StarRail-Calc `
  --icon "<path/to/app.ico>" `
  --add-data "index.html;calc_ui" `
  --add-data "calc.js;calc_ui" `
  --add-data "calc.css;calc_ui" `
  --exclude-module tkinter --exclude-module _tkinter `
  --exclude-module setuptools --exclude-module pkg_resources --exclude-module wheel `
  --exclude-module unittest --exclude-module pydoc --exclude-module doctest --exclude-module test `
  calc_app.py
```

---

## 版本演进

- **`v1.3.1`**：主界面状态精简、计算口径收纳为 `i` 浮窗、OCR 全套功能与掉落参数迁入 `⚙` 设置中心、命运的足迹与敌人掉落默认折叠、修复角色/光锥图像上偏与窄窗遗器换行、全面根治刷新同步与行迹图展开抖动、升级 OCR 接口为前向无损扩展。
- **`v1.3.0`**：全面对齐 `StarRailHub v1.0` 生态规范，新增首次启动共享数据目录原生引导窗，迁移至 `--onedir` 零解压打包与双发布包（完整绿色版 + 轻量增量包）。
- **`v1.2.x`**：深度适配 `940×760` / `760×580` 窄窗口布局，修复冷启动端口探测阻塞，优化启动速度与打包体积。
- **`v1.1.x`**：独立桌面程序成型，完成三槽位工作台、内嵌行迹图与 StarRailOCR 实时联动。

---

## 开源协议与免责声明

- 本项目基于 [MIT License](LICENSE) 开源。
- 本项目为玩家自制的非官方辅助计算工具，与 HoYoverse / 米哈游无任何官方关联；游戏内角色、光锥、遗器与道具相关名称及素材版权均归原作者所有。
