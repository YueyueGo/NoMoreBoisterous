# 今天能不能不下雨 · RainOrNot

<img src="docs/icon.png" width="112" align="right" alt="应用图标">

一款常驻 Windows 系统托盘的桌面天气软件，参考 [TrayWeather](https://github.com/FelixdelasPozas/TrayWeather) 的思路，用 Electron 重写为现代化的界面与托盘体验。名字取自每天出门前那句最实在的疑问——降水预报（未来两小时 + 逐小时柱状图）因此被放在首页最显眼的位置。

**下载**：`release/RainOrNot-1.2.1-portable.exe`（免安装单文件，双击即用；首次运行会在设置里配置数据源与开机自启）。绿色目录版与安装包请参考下文「打包」一节自行构建。

![主界面](docs/main.png)

悬停详情卡片：

![悬停卡片](docs/hover.png)

托盘图标按尺寸分档渲染（深/浅任务栏 × 16/24/32px × 三种模式）：

![托盘图标](docs/tray.png)

## 功能

- **托盘常驻**：启动后驻留在任务栏右下角，图标实时反映当前天气（晴/多云/雨/雪/雷/雾/霾等符号，可选叠加温度数字），图标配色可跟随系统明暗自动切换。
- **小尺寸可读性**：任务栏图标只有 16–20px，因此图标按尺寸分档渲染（16/20/24/32 多倍率位图，避免系统缩放糊掉）；小尺寸下「图标+温度」会自动简化为**温度数字 + 天气配色**（雨=蓝、晴=琥珀、雷=紫、雪=青），「仅图标」模式则用加粗简化的符号。
- **悬停详情**：鼠标移到托盘图标上弹出详情卡片（城市、温度、体感、湿度、风速、AQI、未来两小时降水、今日高低温）。开启悬停卡片时会主动关闭系统原生 tooltip，避免两个浮层叠在一起。
- **降雨小时报**：面板首页固定两张降水卡片——
  - 大卡内的 **未来两小时提示条**：彩云分钟级降水描述（如「未来两小时有小雨，约 40 分钟后转阴」），无降水时自动变为中性灰；
  - **降水 · 未来 24 小时** 柱状图：按 mm/h 强度着色（浅蓝→蓝→紫），右上角显示累计降水量，底部显示峰值时段与一句小时级描述；全天无雨时降级为「未来 24 小时无降水」空状态。
- **现代化面板**：点击图标打开大面板，包含当前天气大卡、AQI 与日出日落标签、6 项指标、未来 24 小时温度曲线、未来 24 小时降水柱状图、多天温度区间预报。背景光晕随天气类型变化。
- **横向拖动**：温度曲线与降水柱状图按每小时 34–38px 铺开，按住左右拖动可看完 24 小时（滚轮横向滚动同样可用），拖动时自动隐藏悬停提示，避免误触。
- **可配置的天气源**：内置多数据源管理，可添加任意多个源并随时切换
  - **彩云天气**（官方 API v2.6，需 Token，支持分钟级降水）——默认主用
  - **彩云兼容源**（自建/代理服务，填服务地址即可）
  - **Open-Meteo**（免密钥，开箱即用，作为备用源保留）
- **城市搜索**：点顶栏放大镜弹出搜索条，输入城市名或「纬度,经度」直接定位，也可用 IP 定位。
- **其他**：刷新间隔设置、℃/℉ 切换、托盘图标样式、开机自启（设置里可开关）、配置持久化、离线读取上次数据。

## 快速开始

```bash
# 安装依赖
npm install

# 开发运行
npm start
# 或带调试工具
npm run dev

# 打包 Windows 安装包 + 绿色版（输出到 release/）
npm run dist
```

> **关于 Windows 11「智能应用控制」(Smart App Control)**：开启该功能时，未签名（或签名被破坏）的程序会被系统直接阻止（提示「应用程序控制策略已阻止此文件」）。electron-builder 打包时会改写 `electron.exe` 的资源（图标、版本信息、asar 完整性），一旦改写签名即失效，于是**本机**运行不了自己打的包，NSIS 安装包也会卡在生成卸载器那一步。
>
> 本机可用的打包方式（保持 exe 原始签名，SAC 允许运行）：
>
> ```bash
> # 1) 不改资源 + 关闭 asar，exe 保持 Electron 官方签名
> npm run pack:local
> # 2) 少数透明加密驱动会把写出的 .css 加密，需要用普通拷贝还原
> cp renderer/styles.css dist-local/win-unpacked/resources/app/renderer/styles.css
> cp renderer/hover.css  dist-local/win-unpacked/resources/app/renderer/hover.css
> ```
>
> 代价：exe 图标/名称仍是 Electron 的（窗口与托盘图标不受影响），没有安装程序，只能以绿色目录形式使用。想要正常的安装包/自定义 exe 图标，需要关闭智能应用控制（关闭后需重装系统才能重新开启）或购买代码签名证书。
>
> **单文件 portable.exe 同样会被拦**：NSIS 自解压外壳是打包时现生成的，未签名，SAC 会直接报「应用程序控制策略已阻止此文件」。所以在本机请用绿色目录版；`release/RainOrNot-*-portable.exe` 只适合关闭了 SAC 的机器。

**开机自启**：设置 → 通用 → 开机自启动。绿色版每次启动都会用当前 exe 路径重写 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`，所以把目录挪到别处后，从新位置启动一次即可继续生效。

> 若所用环境缺少可用 GPU（虚拟机、远程桌面），可加 `--disable-gpu` 启动。

调试用参数（开发自测）：`--screenshot=路径` 启动后自动截图退出，`--shot-hover` 改截悬停卡片，`--shot-settings` 打开设置抽屉，`--shot-search` 打开搜索条，`--shot-scroll` 把设置滚到底，`--eval="js"` 截图前先执行一段脚本，`--mock=夹具.json` 用本地数据文件替代真实请求（便于离线校验界面），`--measure` 输出各区块尺寸。

## 配置彩云天气

1. 打开 [彩云天气开放平台](https://platform.caiyunapp.com/)，注册并创建应用，拿到 API Token。
2. 点击面板右上角 ⚙ → **数据源**，填名称与 Token，点「测试连接」确认可用后「保存并启用」。

免费版每月有一定调用额度；默认刷新间隔 15 分钟，一天约 96 次请求。每次刷新只发 **1 个 `weather.json`** 请求（实时 + 小时 + 多天一次拿全），再补一个 `minutely.json` 取分钟级降水；早先并行请求 4 个端点会触发彩云的 QPS 限制（表现为切到彩云后一直拿不到数据），现已改为顺序请求。

如需接入自建代理或私有部署，点「使用自建 / 代理服务地址」填写服务地址（默认 `https://api.caiyunapp.com`），请求路径为 `/v2.6/{token}/{lng},{lat}/weather.json`（兼容旧版 `realtime.json` 系列）。

## 数据源能力对比

| 能力 | 彩云天气 | Open-Meteo |
| --- | --- | --- |
| 实时天气 | ✅ | ✅ |
| 逐小时预报 | ✅ | ✅ |
| **逐小时降水量（mm/h）** | ✅ | ✅ |
| **分钟级降水（未来两小时）** | ✅ | ❌（用逐小时近似） |
| 多天预报 | ✅（免费版 3 天，付费更多） | ✅（7 天） |
| 空气质量 | ✅（国标 AQI） | ✅（US AQI） |
| 生活指数（紫外线/舒适度） | ✅ | 仅紫外线 |
| 需要 API Key | ✅ | ❌ |

## 目录结构

```
electron/
  main.js            主进程：托盘、窗口、刷新调度、IPC
  preload.js         安全桥接（contextIsolation）
  store.js           配置与缓存持久化
  providers/
    index.js         数据源调度、城市搜索、IP 定位
    caiyun.js        彩云天气 v2.6 映射
    openmeteo.js     Open-Meteo 映射
    util.js          HTTP、风向、AQI、文案
  lib/
    glyphs.js        天气符号的 SDF 定义 + 点阵数字字体
    raster.js        SDF 光栅器（超采样抗锯齿 + alpha 合成）
    png.js           手写 PNG 编码器（零依赖）
    tray-icon.js     托盘图标 / 应用图标合成
renderer/
  index.html|css|js  主面板
  hover.html|css|js  托盘悬停卡片
  icons.js           界面用 SVG 天气图标
scripts/
  make-icon.py       设计稿 → 圆角方形应用图标（icon.png / 多尺寸 icon.ico）
  gen-icons.js       托盘图标预览图（人工校验用）
```

## 实现要点

**托盘图标是代码直接画出来的**，没有引入任何图形库：天气符号用有符号距离场（SDF）描述，光栅器做 4×4 超采样抗锯齿与 src-over 合成，再用自写的 PNG 编码器（zlib + CRC32）输出位图，交给 `nativeImage` 生成托盘图标。温度数字使用 5×7 / 3×5 两套点阵字体，按图标尺寸自动切换，因此图标在任何 DPI 下都清晰，且无需打包一堆静态图片。

**字体**：界面统一使用随包分发的「苹方 Pro SC」(`renderer/fonts/PingFangProSC-Regular.ttf`)，通过 `@font-face` 加载，无需用户系统安装。

**天气符号与界面配色同源**：托盘图标、面板大图标、7 天列表图标都基于同一套天气代码（`CLEAR_DAY`、`PARTLY_CLOUDY_NIGHT`、`MODERATE_RAIN` 等），面板背景光晕颜色随天气类别切换。

## 说明

- 天气数据来自第三方服务，仅供参考。
- 托盘图标为程序化绘制；应用图标由 `docs/icon.png` 这张设计稿裁切圆角后生成（`python scripts/make-icon.py <设计稿>` 可复现）。
- 随包分发的「苹方 Pro SC」版权归 Apple 所有，仅作本地构建/个人使用，不建议再分发。
