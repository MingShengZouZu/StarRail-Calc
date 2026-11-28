# StarRail-Calc

崩坏：星穹铁道独立养成计算器桌面程序（遵循 `StarRailHub v1.0` 生态架构与共享数据规范）。

> **100% 独立运行，零重复资源**：可直接双击 `StarRail-Calc.exe` 或运行 `python calc_app.py` 单独启动；首次启动弹出引导窗口选择共享数据目录（写入 `%LOCALAPPDATA%\StarRailHub\bootstrap.json`），自动与 `StarRail-MagicData`、`StarRail-Toolbox`、`StarRailOCR` 共享数据、库存与服务发现。

## 核心特性
- **独立窄窗口**：默认 `940×760` 屏幕居中（最小 `760×580`），三列工作台 + 四格缺口仪表盘 + 折叠行迹快切条，`--onedir` 零解压秒开。
- **StarRailHub 生态互通**：
  - 统一目录规范：`<dataRoot>/data/`（游戏数据）、`<dataRoot>/user/inventory.json`（原子写入共享背包）、`<dataRoot>/cache/calc/`（独立 WebView2 缓存）、`<dataRoot>/logs/calc.log`、`<dataRoot>/services.json`（运行时服务发现）。
  - 多级数据加载链：优先复用运行中的 `MagicData` 服务或 `<dataRoot>/data/`，并兼容同级 `StarRail-MagicData/web` 目录。
- **StarRailOCR 实时联动**：共享 `inventory.json` 并支持 `POST /api/inventory` 推送，内置顶置 OCR 体力控制台、缺口导向仪表盘、背包库存核对 Tab 与刷取计划增强。

## 安装与启动
1. **推荐**：在 Release 下载 `StarRail-Calc-<ver>-release.zip` 解压后双击 `StarRail-Calc.exe`，或通过 `StarRail-Toolbox` 一键安装/更新。
2. **源码运行**：`python calc_app.py`（依赖 `pywebview`）。
