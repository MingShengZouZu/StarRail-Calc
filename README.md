# StarRail-Calc

崩坏：星穹铁道独立养成计算器桌面程序（`StarRail-MagicData` / `StarRail-Toolbox` 生态的独立扩展模块）。

> **独立程序入口，共享数据底库**：可直接双击 `StarRail-Calc.exe` 或运行 `python calc_app.py` 单独启动，无需先打开数据库前端；底层游戏数据与图标自动共享本机 `StarRail-MagicData`（或 `STARRAIL_DATA_DIR` / `%LOCALAPPDATA%\StarRailHub\data\`）。

## 核心特性
- **独立窄窗口**：默认 `940×760` 屏幕居中，带完整最小化 / 放大还原 / 关闭控制栏与拖拽顶栏。
- **与数据库双向联动**：从 `StarRail-MagicData` 点击「养成计算器 ↗」或角色/光锥/遗器上的「+ 加入计算器」，自动拉起本程序或通过 `POST /api/push` 无刷新传送目标。
- **StarRailOCR 实时联动**：共享本机 `inventory.json` 并支持 `POST /api/inventory` 推送，内置顶置 OCR 体力控制台、缺口导向仪表盘、背包库存核对 Tab 与刷取计划增强。

## 安装与启动
1. 在 `StarRail-MagicData` 的 **「模块」** 中心一键下载安装。
2. 单独启动：双击 `StarRail-Calc.exe`，或运行 `python modules/calc/calc_app.py`。
