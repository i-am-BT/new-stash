# 全功能操作详解、后处理协议与内置 CLI 工具手册

📚 **文档导航**：[🏠 主 README 全景手册](../README.md) ｜ [🚨 防风控与安全全书](./precautions-and-security.md) ｜ [⚙️ 58 项配置与环境变量字典](./configuration-reference.md) ｜ **📖 全功能操作与 CLI 手册（本文）** ｜ [🚀 多拓扑部署、反代与排障 FAQ](./deployment-and-troubleshooting.md)

---

本文档面向日常使用与进阶自动化需求，全面拆解 **new-stash** 的前端交互增强功能、双阶段 115 磁力离线与 M3U8 抓取队列、三源同源内联播放器（含 **MissAV 客户端直连浏览器扩展** 安装与换域名重载完整指南）、`stash-workers` 四大常驻守护进程、5 类 `ext-db` 索引生态、**5 个内置 CLI 运维工具的 `docker compose exec` 实战命令**，以及自动后处理 `command_hook` / `webhook` 完整协议契约。

## 目录

- [一、日常浏览与高频 UI 增强全解](#一日常浏览与高频-ui-增强全解)
  - [1.1 分类快捷看板（Category Quick Boards）与零硬编码标签解析](#11-分类快捷看板category-quick-boards与零硬编码标签解析)
  - [1.2 详情页统一媒体操作工具栏与「多选标签」交集搜索（`INCLUDES_ALL`）](#12-详情页统一媒体操作工具栏与多选标签交集搜索includes_all)
  - [1.3 顶部「隐私」一键高斯模糊防窥开关](#13-顶部隐私一键高斯模糊防窥开关)
  - [1.4 默认日期降序归一化与详情页操作后自动回退恢复 `scrollY`](#14-默认日期降序归一化与详情页操作后自动回退恢复-scrolly)
  - [1.5 三套可切换高审美主题与双栏侧边导航工作台（App Workbench Shell）](#15-三套可切换高审美主题与双栏侧边导航工作台app-workbench-shell)
- [二、双阶段 115 磁力离线队列、三态灵动操作岛与 M3U8 无损抓取](#二双阶段-115-磁力离线队列三态灵动操作岛与-m3u8-无损抓取)
  - [2.1 双阶段安全队列模型与单次精准投递（`no_retry`）](#21-双阶段安全队列模型与单次精准投递no_retry)
  - [2.2 4 种转存发起方式与底部居中三态灵动操作岛（Floating Command Dock）](#22-4-种转存发起方式与底部居中三态灵动操作岛floating-command-dock)
  - [2.3 磁链智能评分排序、彩色语义胶囊徽章与预览弹窗进阶筛选](#23-磁链智能评分排序彩色语义胶囊徽章与预览弹窗进阶筛选)
  - [2.4 「抓取 M3U8 备用」无损转封装模式](#24-抓取-m3u8-备用无损转封装模式)
  - [2.5 工作台「任务总览」全局面板与一键唤起选片弹窗](#25-工作台任务总览全局面板与一键唤起选片弹窗)
- [三、同源内联播放器与 MissAV 浏览器直连扩展专项指南](#三同源内联播放器与-missav-浏览器直连扩展专项指南)
  - [3.1 内联播放器触发方式与服务器零带宽消耗架构](#31-内联播放器触发方式与服务器零带宽消耗架构)
  - [3.2 日本双源（123av + MissAV）与欧美三源（PornMz / FXPornHD / Eporner）机制](#32-日本双源123av--missav与欧美三源pornmz--fxpornhd--eporner机制)
  - [3.3 MissAV 客户端直连浏览器扩展安装与换域名重载完整指南](#33-missav-客户端直连浏览器扩展安装与换域名重载完整指南)
- [四、在库绿标防重、可选 JHS 五态联动与 `stash-workers` 四大守护进程](#四在库绿标防重可选-jhs-五态联动与-stash-workers-四大守护进程)
  - [4.1 在库绿标实时防重闭环](#41-在库绿标实时防重闭环)
  - [4.2 可选 JHS 五态标签双向联动](#42-可选-jhs-五态标签双向联动)
  - [4.3 `stash-workers`（`worker_supervisor.py`）四大常驻守护进程详解](#43-stash-workersworker_supervisorpy四大常驻守护进程详解)
- [五、外部索引库（`ext-db`）生态与 5 大内置 CLI 运维工具实战手册](#五外部索引库ext-db生态与-5-大内置-cli-运维工具实战手册)
  - [5.1 5 类 `ext-db` 目录定位表（自建状态库 vs 可选欧美离线索引库）](#51-5-类-ext-db-目录定位表自建状态库-vs-可选欧美离线索引库)
  - [5.2 CLI 1：`library_index_build.py`（离线构建 STRM 在库索引）](#52-cli-1library_index_buildpy离线构建-strm-在库索引)
  - [5.3 CLI 2：`stash_library_marker.py`（dry-run 对账预演与 `--apply` 批量补打绿标）](#53-cli-2stash_library_markerpydry-run-对账预演与---apply-批量补打绿标)
  - [5.4 CLI 3：`japanese_stash_import.py`（123av 定量导入与爬取进度查询）](#54-cli-3japanese_stash_importpy123av-定量导入与爬取进度查询)
  - [5.5 CLI 4：`japanese_performer_enrich.py`（演员日文名/头像补全与同源重复演员合并）](#55-cli-4japanese_performer_enrichpy演员日文名头像补全与同源重复演员合并)
  - [5.6 CLI 5：`japanese_scene_titles.py`（日本影片标题追加 `[番号]` 规范化与备份）](#56-cli-5japanese_scene_titlespy日本影片标题追加-番号-规范化与备份)
- [六、自动后处理双驱动对接规范（`command_hook` 与 `webhook`）](#六自动后处理双驱动对接规范command_hook-与-webhook)
  - [6.1 后处理生命周期与匹配规则](#61-后处理生命周期与匹配规则)
  - [6.2 驱动一：`command_hook`（7 大占位符表、非 Shell 分词规则与流水线锁让步）](#62-驱动一command_hook7-大占位符表非-shell-分词规则与流水线锁让步)
  - [6.3 驱动二：`webhook`（完整 POST JSON Schema 示例与响应状态码约定）](#63-驱动二webhook完整-post-json-schema-示例与响应状态码约定)

---

## 一、日常浏览与高频 UI 增强全解

在 Stash `Settings -> Interface` 启用 `Custom JavaScript` 后，`config/custom.js` 会为原生界面注入一整套零侵入的高效浏览增强体验。

### 1.1 分类快捷看板（Category Quick Boards）与零硬编码标签解析

- **影片列表页（`/scenes`）顶部分区胶囊栏**：左侧生成 **`全部` / `欧美` / `有码` / `无码` / `FC2` / `收藏影片`** 场景筛选组，并通过精细分隔线与右侧跨实体跳转的 **`收藏演员`** 胶囊清晰分区。
- **演员列表页（`/performers`）顶部胶囊栏**：自动生成 **`收藏演员` / `收藏影片`** 快捷跳转胶囊。
- **动态解析原理**：
  - `有码`、`无码`、`FC2` 与 `收藏`（对应「收藏影片」）由后端 `/api/ui-bootstrap`（优先读取只读 SQLite `tags` 表，自动降级 GraphQL `findTags`）按标签名称动态解析真实 Tag ID，**全程零硬编码 ID**。
  - **新空库正常表现**：全新安装的空库在尚未创建 `有码` / `无码` / `FC2` / `收藏` 标签前，对应的胶囊会自动隐藏不展示空链接；一旦通过 `123av 增量爬虫` 导入第一批影片创建标签后，刷新页面即自动显现。
  - `欧美` 看板按影片 URL 包含 `https://javdb.com/v/` 条件过滤；`收藏演员` 按演员原生 `filter_favorites=true` 过滤。

### 1.2 详情页统一媒体操作工具栏与「多选标签」交集搜索（`INCLUDES_ALL`）

为保持影片详情页 `<h1>` 大标题纯净舒展的呼吸感（不在 `<h1>` 内混塞任何插件按钮），系统在标题区正下方注入了一体化 **统一媒体操作工具栏（`#stash-115-scene-actionbar`）**，从左至右有序编排：
- **左侧主动作组**：`[转存到 115]` 主按钮 +（具备在线源时）`[在线播放 / 欧美在线]` 直连播放按钮；
- **中部状态组**（开启 JHS 协同时）：圆润紧凑的五态分段胶囊选择器 `[已在库中 | 已观看 | 质量差 | 收藏 | 下载失败]`；
- **右侧工具组与无缝扩展抽屉**：**`[# 多选标签]`** 切换按钮。原生 Stash 在详情页点击标签只能查看单一标签，开启多选后：
  1. 点击工具栏右侧的 **「多选标签」** 按钮，工具栏下沿即平滑展开 `#stash-tag-multi-bar` 多选抽屉；
  2. 依次点击详情页上任意多个标签（如同时点选 `中文字幕` + `单体作品` + 某题材标签），已选标签实时汇入扩展抽屉（支持随时单点取消或一键清空）；
  3. 点击抽屉内的 **「匹配全部标签」**，即可直接按 `INCLUDES_ALL`（逻辑与 AND 交集）跳转检索出同时具备上述全部标签的影片列表！

### 1.3 顶部「隐私」一键高斯模糊防窥开关

- 前端会自动隐藏顶部导航栏右上角原生的外部赞助图标，并在原位置替换为清爽的 **「隐私」** 拨动开关。
- 开启后，列表页内所有卡片缩略图（`img`）、悬停预览视频（`video`）及画布（`canvas`）立即施加 `blur(22px)` 高斯模糊滤镜，适合公共区域或旁人经过时一键防窥。
- 开关状态持久化保存在浏览器 `localStorage`（`stash115.privacyMode.v1`），且跨多个已打开的浏览器标签页**毫秒级实时联动同步**。

### 1.4 默认日期降序归一化与详情页操作后自动回退恢复 `scrollY`

- **默认最新发片优先**：首次进入未指定其他排序的影片列表若处于 `sortby=date&sortdir=asc`（最老影片在前），会自动无感修正为 `sortby=date&sortdir=desc`（最新发片在前）。
- **单部操作自动返回原位**：当你从第 N 页列表滚动到中部点击进入某部影片详情页（`/scenes/<id>`）：
  - 完成**单部 115 确认转存**，或点击详情页 **JHS 五态标记按钮新增/切换状态**后，页面会自动后退返回刚才的列表页，并**像素级精确恢复你点击前的纵向滚动条位置（`scrollY`）**，免去频繁手点后退和重新翻找刚才看到哪里的烦恼（注：若在详情页再次点击当前已激活的同一五态按钮以取消标记，则会留在本详情页方便核对）。

### 1.5 三套可切换高审美主题与双栏侧边导航工作台（App Workbench Shell）

- **内置三套现代 CSS Design Tokens 视觉主题（1 秒无刷新热切换）**：
  - **曜石（`Linear Obsidian`，默认）**：对标 Linear / Raycast 的深邃碳黑曜石底配克制靛青微光与 1px 顶部内高光切边，适合长时间高频管理；
  - **影院（`Infuse Cinema`）**：对标 Apple TV / Infuse 的暖黑影院暗场、高透大模糊毛玻璃与琥珀金焦点，100% 还原影片海报本色；
  - **青翠（`Emerald Slate`）**：深海冷岩蓝底配冰川蓝至极光青翠渐变，清爽通透；
  - 可在工作台左侧栏底部随时一键切换，持久化至 `localStorage`（`stash115.theme.v1`）并跨多标签页实时同步，全面启用 `tabular-nums` 等宽数字对齐与 `prefers-reduced-motion` 无障碍适配。
- **双栏侧边导航工作台（`#stash-task-center-modal`）与快捷直达入口**：
  - 顶部导航栏同时提供 **「任务中心」** 按钮与右侧 **⚙ 设置快捷图标**（Stash 原生 `Settings -> Plugins` 页面顶部亦内置快捷横幅卡片）；
  - 桌面端采用稳态双栏布局（左侧 `236px` 磨砂导航栏 + 右侧独立滚动主区 + 底部常驻毛玻璃脏状态操作栏；`<= 768px` 移动端自动切换为顶部横向胶囊导航栏 + 单列卡片）；
  - **58 项配置拆分为 6 个清爽独立子页面**（未保存更改的分组右侧自动亮起琥珀色圆点 `●`），顶部内置 **`/` 或 `Ctrl/Cmd + K` 跨分组即时搜索框**，配合 **6 组智能条件联动折叠**（仅切换 DOM `hidden` 显隐，隐藏项与 `'******'` 密钥掩码在保存和自检时 **100% 零丢失**）、**17 个现代胶囊 Toggle Switch 开关卡片行**（平级独立 `?` 按钮零误触）以及底部常驻 **`● 未保存更改 (N 项)` / `重置更改` / `保存配置并热重载`** 操作栏。

---

## 二、双阶段 115 磁力离线队列、三态灵动操作岛与 M3U8 无损抓取

### 2.1 双阶段安全队列模型与单次精准投递（`no_retry`）

所有 115 转存与 M3U8 抓取任务均严格遵循 **「第一阶段解析预览 (`preview`) ➔ 人工核验/换源 ➔ 第二阶段确认执行 (`apply`)」** 的双阶段安全架构：

```mermaid
flowchart LR
    Trigger["发起转存 (单部 / 勾选 / 全筛选 / 演员厂商标签系列)"] --> Dedup["自动过滤跳过已有状态标记影片"]
    Dedup --> Preview["阶段一 preview: 并发检索磁链 / M3U8 流并优选排序"]
    Preview --> Modal["预览弹窗 (可切换磁链 / 过滤 Sukebei 或 U9A9 / 切 M3U8 模式)"]
    Modal --> Apply["人工点击确认 apply: CD2 gRPC 单次精准投递 (no_retry=True)"]
    Apply --> Post["自动打『已在库中』绿标 + 可选入队冷却期后处理"]
```

- **第一阶段零副作用**：点击任何「转存到 115」按钮时，**绝不会立刻往 115 提交下载**，而是先读取目标影片分页、自动剔除已打过状态标记的影片、解析候选磁链并在弹窗中清晰列出清晰度、文件大小、做种数与磁力链接。
- **第二阶段单次精准投递**：只有当你在弹窗点击 **「直接转存 N 部到 115」** 确认按钮后，后台才调用 CloudDrive2 gRPC `AddOfflineFiles` 执行**单次精准提交（`no_retry=True`，不阻塞死等、不盲目轮询重试多条磁链污染你的 115 列表）**。

### 2.2 4 种转存发起方式与底部居中三态灵动操作岛（Floating Command Dock）

列表页摒弃遮挡左右底角卡片的旧式双角落悬浮框，统一收敛为底部居中的 **`#stash-115-command-dock` 三态灵动操作岛**（支持未勾选轻盈态、已勾选高亮态与右下角最小化收纳态，收纳状态持久化记忆且在新勾选卡片时自动唤醒展开）：

| 转存模式 | 触发入口位置 | 收集范围与防误扫保护机制 |
| :--- | :--- | :--- |
| **① 单部影片转存（⚡ 快车道）** | 影片详情页 `/scenes/<id>` 标题下方统一操作工具栏「**转存到 115**」按钮 | 仅针对当前单部影片，走**独立 `stash-115-scene-worker` 快车道队列 + `MagnetIndex` `-20` 最高优提权**（即使后台正在跑大批量解析也 0 等待立即出磁链；确认转存时在单部边界自动礼让抢占全局唯一 `apply_lock` 串行提交），完成后自动返回上一页列表滚动位置。 |
| **② 本页勾选批量转存** | `/scenes` 列表页底部居中灵动操作岛 **已勾选高亮态** | 勾选 `>= 1` 部影片时操作岛自动高亮聚焦，展示 `● 已选 N 部`、**`✕ 清空`**、`转存已勾选 (N)` 主按钮（单次支持 `1 ~ 1,000` 部，小选片 `<= 50` 部自动享批量队列高优调度）及 `全选 / 反选`（`<= 680px` 移动端自动隐藏夹缝中的「筛选全量」，第 2 行渲染为 3 等分大热区 `[全选][反选][✕ 清空]` 彻底防拇指误触）。**前端强制防重保护**：已带有在库状态胶囊或 JHS 标记的卡片会被自动拦截禁止勾选！ |
| **③ 跨分页全筛选批量转存** | `/scenes` 列表页底部居中灵动操作岛「**筛选全部转存 115**」（移动端 `idle` 态左侧安全区 `[全选本页][反选]` 与右侧 `[筛选转存]` 物理分隔，空筛选态自动降级为克制次级防护态） | 点击后**先调只读 `POST /api/batches/estimate` 秒级预估匹配数**并弹出确认面板：**超单批上限（默认 `> 2,000` 部）直接红色拦截且数据库零入库**；空筛选或超过二次确认阈值（默认 `> 500` 部）弹出琥珀色高风险确认（默认聚焦 `[取消]`，必须勾选复选框才解锁提交）；常规小筛选弹出轻量确认卡片。后端 `POST /api/batches` 同步强制执行四重门禁校验。 |
| **④ 演员 / 厂商 / 标签 / 系列整页转存** | `/performers/<id>`、`/studios/<id>`、`/tags/<id>`、`/groups/<id>` 底部居中灵动操作岛 | 显示 **「本演员/厂商/标签/系列全部转存 115（跳过已标）」**：`<= 500` 部保持零弹窗一键直达；`501 ~ 2,000` 部自动弹出复选框二次确认；`> 2,000` 部（如超大标签）自动安全拦截防误入库。 |

### 2.3 磁链智能评分排序、彩色语义胶囊徽章与预览弹窗进阶筛选

- **通用磁链优选算法（`cd2_client.rank_magnets`）**：按 `info_hash` 自动合并去重 Sukebei 与 U9A9 双源结果后，依次按 **`分辨率（4K > 2K > 1080P > 720P） > 文件精简度（文件数 ≤ 2 优先，规避零散垃圾图包） > 文件体积 > 是否含中文字幕（中字/CHS/CHT） > 单文件优先`** 降序排列，默认自动勾选排第一的最佳磁链。
- **无码影片专属重排优化**：当任务关联「无码」标签时，前端 `orderedCandidates()` 会优先置顶名称带有 **`+++` 前缀** 的高优片源（渲染 `★ 优选` 琥珀徽章），再按分辨率、体积与做种人数降序排列。
- **智能彩色语义胶囊徽章（`extractCandidateBadges`）与折叠磁链操作**：
  - 每条候选自动解析展示 **`4K / 2160P`**（紫金）、**`1080P`**（电光蓝）、**`720P`**（冷灰）、**`中文字幕`**（翡翠绿）、**`无码破解 / 无码流出`**（琥珀金）、**`60FPS / HEVC / 原盘 / VR`**（青灰技术标）、等宽体积与**分级做种热度（`▲ N`）**；
  - 默认折叠冗长的 `magnet:?xt=...` 原始串，提供单行 **`复制磁链`**、**`展开磁链`**、**`源站 ↗`** 与短 Hash 摘要，同屏可清晰对比 5~7 条候选。
- **紧凑双行头部工具栏（释放 `60vh` 列表高度）**：
  - 顶栏集成 `[115 磁力转存 | 抓取 M3U8 备用]` 分段胶囊控制器；第二行内联聚合阶段进度、处理状态胶囊筛选（`已处理 / 可转存 / 成功 / 失败 / 跳过 / 取消`）与磁链来源筛选（`全部来源 / Sukebei / U9A9`）；
  - 底部提供 `暂停`、`继续`、`重试失败`、`取消队列`、`重新扫描` 及主题主色高亮确认按钮。

### 2.4 「抓取 M3U8 备用」无损转封装模式

遇到年代久远或极冷门、Sukebei 与 U9A9 全网均无可用磁链（或 115 长期 0% 死种）的日本番号时：
1. 在转存弹窗顶部点击切换至 **「抓取 M3U8 备用」** 模式；
2. 第一阶段会自动解析该番号在 123av 的所有在线 HLS 播放线路（`.m3u8` 播放列表）；
3. 选定线路后点击 **「确认抓取 N 部 M3U8」**，后台独立 `m3u8_worker` 线程会调用 `ffmpeg -c copy -movflags +faststart` **不重编码、零画质损耗**地将 HLS 流转封装为标准 `.mp4` 文件（原子写入 `.part.mp4` 完成后改名为 `<番号> - <标题> [scene-<id>].mp4`），保存在系统设置第 2 组配置的本地物理磁盘目录（默认 `/downloads/m3u8`，对应宿主机 `./data/downloads/m3u8`）；
4. 弹窗与任务中心会每秒实时刷新 **`已写入字节大小 ｜ 已运行耗时 ｜ 当前流名称`**。

### 2.5 工作台「任务总览」全局面板与一键唤起选片弹窗

点击顶部导航栏 **「任务中心」** 默认打开工作台左侧栏第一项 **「任务总览」**，一屏掌控全局后台动态：
- **顶部 4 张 KPI 指标卡**：等宽大数字实时展示 `执行中`、`等待处理`、`待确认 · 暂停` 与 `最近异常`（含队列、后处理与磁链索引分项明细）。
- **磁链全量索引进度舱**：可视化胶囊流光进度条 + `已收录番号`、`Sukebei`、`U9A9`、`排队 / 抓取中` 数据胶囊 + 可折叠源站异常明细抽屉。
- **双维度分段过滤、四层稳定排序、双时间戳与历史清理**：
  - 后端与前端采用 **四层稳定排序**（`正在执行` ➔ `排队等待`（`apply` 置顶、单片 `⚡ 快车道` 次之，同层按 `created_at ASC` 先来先排）➔ `待确认 · 已暂停` ➔ `已结束历史` 按 `created_at DESC`），长任务刷新 `updated_at` 期间卡片位置稳定零跳动；
  - 每张任务卡片同时展示 **`创建 HH:mm · 更新/排队/结束`** 双时间标签（悬停可查精确到秒的创建与最近更新时间），筛选任务标题自动附带可读 **`filter_summary`** 条件摘要，单片任务附带 **`⚡ 快车道`** 标识；
  - 工具栏右侧提供 **`清理已取消/失败 (N)`** 一键清理按钮，已结束任务卡片提供单卡 **`移除`** 按钮（内置外键级联保护：自动跳过仍关联 `waiting/processing` 自动后处理的任务，并自动清理前端失效缓存）。

---

## 三、同源内联播放器与 MissAV 浏览器直连扩展专项指南

### 3.1 内联播放器触发方式与服务器零带宽消耗架构

- **无本地视频文件时（纯元数据影院播放舱）**：进入影片详情页 `/scenes/<id>`，`.scene-player-no-file` 占位区会被升级为双层影院封面舱——底层铺设同源剧照 `blur(28px)` 模糊氛围背景（彻底消除非 16:9 海报两侧的死黑边），上层居中展示清晰剧照与 **tvOS 风格半透明磨砂圆环矢量播放大按钮**。
- **统一操作工具栏直连入口**：无论影片是否已有本地/STRM 文件，只要具备可用在线源，详情页标题下方的统一媒体操作工具栏（`#stash-115-scene-actionbar`）均会集成 **「在线播放」**（日本番号）或 **「欧美在线」** 按钮；内联播放器顶部采用单行磨砂影院控制栏（集成播放源胶囊、多线路切换与右侧常驻 **「打开源站 ↗」** 按钮）。
- **服务器零流量中转**：无论 123av、MissAV 还是欧美播放源，`stash-115` 后端仅负责解析播放页/清单地址并渲染同源播放器壳页面（`/stash-115-api/av123/player/<scene_id>`），**真正的音视频 HLS/iframe 数据流 100% 由你当前的浏览器客户端直连源站 CDN 拉取**，绝不消耗 Stash 宿主机的中转带宽！

### 3.2 日本双源（123av + MissAV）与欧美三源（PornMz / FXPornHD / Eporner）机制

- **日本番号播放器**：
  - **主源 `123av`**：开箱即用，无需 FlareSolverr 也无需安装浏览器扩展，自动解析多集/多线路切换按钮，解析结果在本地 SQLite 缓存 24 小时（`AV123_PLAYBACK_CACHE_SECONDS=86400`）。
  - **备用高清源 `MissAV`**：当系统设置第 4 组填好 `FlareSolverr 地址` 且开启 `启用 MissAV 在线播放` 时，播放器顶部额外出现 `MissAV` 切换按钮，配合浏览器客户端直连扩展即可高清播放（缓存 6 小时）。
- **欧美影片播放器（含 StashDB ID）**：
  - 点击播放后，后端 `western_playback.py` 按影片标题、演员名与厂商名智能打分匹配：首先**并发检索主源 `PornMz`（提取 `video.twimg.com` 原生无广告 HLS 流）与 `FXPornHD`（第三方嵌入 iframe）**；
  - 若两个主源均无可用结果，**自动无缝降级检索第三备用源 `Eporner`**！
  - 内置**三级 SQLite 智能缓存**：命中可用源缓存 7 天（`604800s`）、无匹配结果负缓存 6 小时（`21600s`）、网络错误仅短缓存 2 分钟（`120s`）；如需跳过缓存重新检索，请求接口支持附带 `?refresh=1` 参数强制刷新。

### 3.3 MissAV 客户端直连浏览器扩展安装与换域名重载完整指南

> [!WARNING]
> **核心防坑铁律（`P2-1`）**：
> 1. **绝对禁止**直接解压安装 GitHub 仓库源码目录里的 `stash-115/stash-missav-direct-extension.zip`！源码中的文件只是不含你服务器域名权限的静态模板，直接加载无法生效。
> 2. **必须从已启动运行的 Stash 网页动态下载**，且**每次更换访问 IP、更换域名或从 HTTP 切换到 HTTPS 反代后，都必须在新地址重新下载覆盖并在浏览器扩展页点击刷新重载**！

#### 第一步：从你日常实际看片用的 Stash 地址动态下载扩展包

请用桌面端 Chromium 内核浏览器（**Google Chrome / Microsoft Edge / Brave / 115 浏览器** 等）登录你**日常实际访问的那个 Stash 地址**（优先使用域名如 `https://stash.example.com` 或局域网 IPv4 如 `http://192.168.1.100:9999`，请勿使用带方括号的裸 IPv6 地址），任选以下两种方式之一下载：
- **方式 A（播放器内直达）**：打开任意日本影片点击播放 ➔ 顶部切换到 `MissAV` ➔ 在提示画面中直接点击 **「下载客户端直连扩展」** 按钮；
- **方式 B（地址栏直接下载）**：在当前已登录的浏览器打开：
  ```text
  <你的Stash访问根地址>/stash-115-api/av123/missav-direct-extension.zip
  # 例如：https://stash.example.com/stash-115-api/av123/missav-direct-extension.zip
  # 或：  http://192.168.1.100:9999/stash-115-api/av123/missav-direct-extension.zip
  ```
后端会自动提取你当前访问的 `{scheme}://{hostname}/*` 与 `initiatorDomains: [hostname]` 实时写入 `manifest.json` 和 `rules.json` 后生成专属 ZIP 包。

#### 第二步：解压并在浏览器开发者模式加载

1. 在电脑硬盘固定位置新建一个不会被随手清理的文件夹（例如 `D:\BrowserExtensions\stash-missav-direct` 或 `~/Extensions/stash-missav-direct`），将刚才下载的 `stash-missav-direct-extension.zip` **完整解压**到该文件夹内（确认文件夹内直接能看到 `manifest.json` 与 `rules.json`）；
2. 在浏览器地址栏输入以下对应地址并回车打开扩展管理页：
   - **Chrome / 115 浏览器**：`chrome://extensions/`
   - **Microsoft Edge**：`edge://extensions/`
3. 打开页面右上角（Edge 在左侧栏）的 **「开发者模式 (Developer mode)」** 开关；
4. 点击左上角出现的 **「加载已解压的扩展程序 (Load unpacked)」** 按钮，选中第 1 步解压出来的那个文件夹确认；
5. 回到 Stash 影片详情页按 `F5` 刷新，再次点击 `MissAV` 即可流畅直连播放！

#### 第三步：更换访问域名 / IP / HTTPS 协议后的更新重载步骤

如果你最初是在局域网 `http://192.168.1.100:9999` 下载安装的扩展，后来配好了公网反代改用 `https://stash.example.com` 访问（或局域网 IP 变了）：
1. 使用**新的访问地址**（如 `https://stash.example.com/stash-115-api/av123/missav-direct-extension.zip`）重新下载一次扩展 ZIP；
2. 解压并**覆盖**原先电脑上的扩展文件夹（替换旧的 `manifest.json` 与 `rules.json`）；
3. 打开 `chrome://extensions/`，找到该扩展卡片右下角的 **🔄 刷新（重新加载）** 图标点击一下，再刷新 Stash 网页即可立即恢复播放。

---

## 四、在库绿标防重、可选 JHS 五态联动与 `stash-workers` 四大守护进程

### 4.1 在库绿标实时防重闭环

只要系统设置第 3 组填好了 `Stash API Key` 且第 5 组保持开启 `转存成功后自动打在库标签`（默认标签名 `已在库中`）：
1. 每次在网页确认提交 115 离线转存返回成功后，系统立即将 `scene_id` 记入持久化待打标表 `pending.sqlite3` 并异步调用 Stash GraphQL 为影片打上 `已在库中` 标签（首次自动建标签）；
2. 影片列表卡片底部日期旁立即展示半透明微光描边的翠绿色 **`● 已在库中`** 状态胶囊；
3. 此后无论是底部灵动操作岛的本页勾选、全筛选跨页转存，还是演员/厂商/标签/系列整页转存，**全部自动识别并跳过该影片**，从根源杜绝重复下载。

### 4.2 可选 JHS 五态标签双向联动

对于额外部署了自建 **JHS 同步记录看板** 的进阶用户，在系统设置「JHS 与常驻任务」子页开启 `启用 JHS 五态标签协同` 并填入 JHS 地址与账号密码后：
- 影片详情页统一操作工具栏中部会展示圆润的五态分段胶囊选择器：**`已在库中`**（翠绿）、**`已观看`**（琥珀）、**`质量差`**（绯红）、**`收藏`**（天蓝）、**`下载失败`**（冷灰）；
- 点击任一状态会**同时更新本地 Stash 标签与远端 JHS 看板记录**（采用事务级回滚保护：若远端 JHS 因缺少唯一番号/链接匹配失败，会自动回滚撤销本地标签变更并提示原因，确保两端状态 100% 一致），成功后自动返回列表页原滚动位置。

### 4.3 `stash-workers`（`worker_supervisor.py`）四大常驻守护进程详解

> [!IMPORTANT]
> **双重开关启用前提**：系统设置第 6 组的 4 个「常驻 Worker」复选框由独立容器 **`stash-workers`** 托管执行。你必须先在宿主机 `.env` 中启用 `COMPOSE_PROFILES=workers`（执行 `docker compose up -d` 启动 `stash-workers` 容器）并在第 3 组填好 **`Stash API Key`**，网页勾选这 4 个开关才会有后台进程实时响应！

`worker_supervisor.py` 每 **3 秒**热轮询一次 `settings.json`：勾选即自动拉起独立进程组，取消勾选或开启 `shadow_readonly` 则发送 `SIGTERM` 优雅终止（10 秒超时兜底 `SIGKILL` 清理整组子进程防僵尸），子进程意外退出时自动施加 **15 秒退避冷却**后重启：

| 网页开关项（第 6 组） | 内部进程标识与实际启动命令 | 默认周期与核心职责 |
| :--- | :--- | :--- |
| **常驻 Worker：JHS 增量同步**<br/>(`workers.jhs_sync_enabled`) | `jhs_sync`<br/>`python3 /app/jhs_sync.py --daemon` | 每 **60 秒**比对远端 JHS `lastModified` 时间戳与本地 Stash `updated_at` 增量游标，仅将发生变更的五态标签批量同步回 Stash。 |
| **常驻 Worker：STRM 在库打标器**<br/>(`workers.library_marker_enabled`) | `library_marker`<br/>`python3 /app/stash_library_marker.py --apply --loop` | 每 **600 秒**只读联表比对 `library_index_db`（本地 STRM 索引库）与 `stash-go.sqlite`，每 **60 秒**冲刷 `pending.sqlite3` 为在库未打标影片批量补打绿标（**纯 SQLite 比对，零 FUSE 扫描**）。 |
| **常驻 Worker：123av 增量爬虫**<br/>(`workers.japanese_crawl_enabled`) | `japanese_crawl`<br/>`python3 /app/japanese_full_crawl.py` | **新空库自动追新主力**：每 **900 秒（15 分钟）**抓取 `censored`（有码）、`uncensored`（无码）、`FC2` 最新前 2 页新发片（`--no-checkpoint`），并在间隙按 SQLite 页码检查点持续回溯导入历史全量番号、封面、演员、厂商与系列进 Stash！ |
| **常驻 Worker：演员日文名/头像补全**<br/>(`workers.performer_enrich_enabled`) | `performer_enrich`<br/>`python3 /app/japanese_performer_enrich.py --daemon` | 每 **300 秒**扫描包含 `https://123av.com/cn/actresses/...` 链接的新演员，自动抓取补全原版日文汉字/假名姓名与高清头像，遇到同名同源冲突时自动执行安全合并。 |

查看常驻 Worker 实时运行日志命令：
```bash
docker compose logs -f --tail=100 stash-workers
```

---

## 五、外部索引库（`ext-db`）生态与 5 大内置 CLI 运维工具实战手册

### 5.1 5 类 `ext-db` 目录定位表（自建状态库 vs 可选欧美离线索引库）

在 `.env` 与 `docker-compose.yml` 中共挂载了 5 个 `/app/ext-db/*` 目录。理解哪些是**程序运行自动创建生成**、哪些是**可选外部离线索引库**，能彻底消除新用户的认知疑惑：

| 宿主机默认目录（`.env` 变量） | 容器内挂载路径与核心文件 | 生成来源分类 | 新机器未提供时的系统表现 |
| :--- | :--- | :---: | :--- |
| `./data/ext-db/stash-japanese`<br/>(`EXT_JAPANESE_DB_DIR`) | `/app/ext-db/stash-japanese/`<br/>├─ `index.sqlite3`<br/>└─ `performer-enrich.sqlite3` | 🟢 **自动创建**<br/>（123av 爬虫与演员补全自动建库维护） | 初始为空目录，开启爬虫/补全 Worker 或运行对应 CLI 后自动生成。 |
| `./data/ext-db/stash-library`<br/>(`EXT_LIBRARY_DB_DIR`) | `/app/ext-db/stash-library/`<br/>├─ `pending.sqlite3`（自动创建）<br/>└─ `index.sqlite3`（CLI 生成） | 🟢 **自动创建 + CLI 生成** | `pending.sqlite3` 在首次网页转存打绿标时自动生成；`index.sqlite3` 仅在你有存量 `.strm` 影视库需离线对账补标时用下方 CLI 1 生成。 |
| `./data/ext-db/stash-jhs-sync`<br/>(`EXT_JHS_SYNC_DB_DIR`) | `/app/ext-db/stash-jhs-sync/`<br/>└─ `state.sqlite3` | 🟢 **自动创建**<br/>（JHS 同步 Worker 自动生成） | 未启用 JHS 时保持空目录，零影响。 |
| `./data/ext-db/stashbox-western-index`<br/>(`EXT_STASHBOX_DB_DIR`) | `/app/ext-db/stashbox-western-index/`<br/>├─ `index.sqlite3`<br/>└─ `canonical.sqlite3` | 🔵 **可选外部离线索引库** | 未挂载时：日本全品类转存、含 JavDB 链接影片及**欧美在线播放均 100% 正常**；仅纯 StashDB ID（无 JavDB URL）的欧美影片点磁链转存会优雅提示 `StashDB 本地索引未挂载或尚未收录该记录`。 |
| `./data/ext-db/javdb-western`<br/>(`EXT_JAVDB_WESTERN_DB_DIR`) | `/app/ext-db/javdb-western/`<br/>└─ `index.sqlite3` | 🔵 **可选外部离线索引库** | 未挂载时优雅降级（若无预缓存记录会提示未挂载或未收录磁链）。 |

---

### 5.2 CLI 1：`library_index_build.py`（离线构建 STRM 在库索引）

如果你本地硬盘已有一套按 `/欧美/`、`/亚洲/`、`/FC2/`、`/有码/` 分类整理的 `.strm` 影视库，希望把已拥有的数万部影片一次性在 Stash 中全部亮起「已在库中」绿标——**千万不要去扫 115 网盘**！只需在宿主机对**纯本地 `.strm` 目录**导出一份路径纯文本清单，交给 `library_index_build.py` 做 **100% 纯文本离线正则解析**即可生成 `/app/ext-db/stash-library/index.sqlite3`。

- **源码验证参数（`argparse`）**：
  - `paths`（必填位置参数）：UTF-8 纯文本文件路径，每行一条 `.strm` 文件路径（仅处理 `.strm` 结尾行）；
  - `--library-prefix`（可选，默认读取环境变量 `STRM_LIBRARY_PREFIX` 或空）：当你的路径在 `/欧美/`、`/亚洲/`、`/FC2/`、`/有码/` 分类目录前带有固定顶层前缀（例如 `/mnt/local-strm/media/有码/...` 的前缀为 `mnt/local-strm/media`）时指定该前缀以精准匹配分类段；
  - `--output`（可选，默认 `/app/ext-db/stash-library/index.sqlite3`）；
  - `--stash-db` / `--javdb-db`（可选，默认读取 `stashbox_db` 与 `javdb_western_db` 用于欧美 STRM 严格标题校验）。
- **实战执行步骤**：
  ```bash
  # 1. 在宿主机对【纯本地物理磁盘上的 STRM 目录】（严禁对 115 FUSE 目录执行 find！）导出路径清单
  find /mnt/local-disk/strm-library -type f -name '*.strm' > ./data/ext-db/stash-library/strm-paths.txt

  # 2. 在 stash-115 容器内离线解析清单构建 index.sqlite3（通过 --library-prefix 指定分类段之前的顶层前缀）
  docker compose exec stash-115 python3 /app/library_index_build.py \
    /app/ext-db/stash-library/strm-paths.txt \
    --library-prefix "mnt/local-disk/strm-library"
  ```

### 5.3 CLI 2：`stash_library_marker.py`（dry-run 对账预演与 `--apply` 批量补打绿标）

构建好上一步的 `index.sqlite3` 后，使用 `stash_library_marker.py` 将其与 Stash 数据库比对并批量补打在库绿标。

- **源码验证参数（`argparse`）**：
  - 默认无参数：**纯只读 `dry-run` 预演模式**（输出预计命中数量 `would_mark`、命中原因统计 `japanese_strm_code` / `western_strm_verified` 及前 50 个示例 `scene_id`，不写任何数据）；
  - `--apply`：正式将命中影片入队并通过 Stash GraphQL 批量打上 `已在库中` 标签（若开启 JHS 同步推送 `hasDown`）；
  - `--loop`（必须配合 `--apply`）：常驻循环模式（搭配 `--scan-interval 600`、`--flush-interval 60`）；
  - `--index` / `--state` / `--stash-db`：可选覆盖对应 SQLite 路径。
- **实战执行命令**：
  ```bash
  # 第一步：安全 Dry-Run 预演，查看预计会为多少部未打标影片补上绿标
  docker compose exec stash-115 python3 /app/stash_library_marker.py

  # 第二步：确认数量符合预期后，加 --apply 一次性批量打标生效（需已在系统设置填好 Stash API Key）
  docker compose exec stash-115 python3 /app/stash_library_marker.py --apply
  ```

### 5.4 CLI 3：`japanese_stash_import.py`（123av 定量导入与爬取进度查询）

不想开常驻爬虫、只想在命令行查看当前 123av 爬取检查点状态，或定量测试抓取几页新番号入库时，可直接调用 `japanese_stash_import.py`（或调用外层调度器 `japanese_full_crawl.py --once`）。

- **源码验证参数（`argparse`）**：
  - `--status`：打印各分类（`censored` / `uncensored` / `FC2`）已入库总数与当前分页检查点 `next_page` / `max_page`；
  - `--category {censored,uncensored,FC2}`：可多次指定分类（不传则默认依次跑全部分类）；
  - `--page <N>`：起始页码（默认 `0` 表示续接 SQLite 检查点；刷最新第 1 页传 `--page 1`）；
  - `--pages <1-20>`：每个分类本次抓取的页数（范围 `1 ~ 20`，默认 `1`）；
  - `--limit <1-100>`：每页抓取详情条数（范围 `1 ~ 100`，默认 `1`）；
  - `--apply`：正式写入 SQLite 与 Stash（**不加 `--apply` 默认为纯内存 `dry-run` 预演**）；
  - `--no-checkpoint`：刷最新页时不改写历史回溯检查点游标；
  - `--no-cover`：跳过下载封面图片；`--interval 3.0`：请求间隔秒数。
- **实战执行命令**：
  ```bash
  # 1. 查看本地 123av 索引库各分类导入统计与回溯页码进度
  docker compose exec stash-115 python3 /app/japanese_stash_import.py --status

  # 2. Dry-Run 测试连通性：试抓有码分类第 1 页前 3 部（不写入 Stash）
  docker compose exec stash-115 python3 /app/japanese_stash_import.py \
    --category censored --page 1 --pages 1 --limit 3

  # 3. 定量正式导入：抓取有码与无码最新第 1 页各 20 部新片入库（保留历史检查点不变）
  docker compose exec stash-115 python3 /app/japanese_stash_import.py \
    --category censored --category uncensored \
    --page 1 --pages 1 --limit 20 --no-checkpoint --apply
  ```

### 5.5 CLI 4：`japanese_performer_enrich.py`（演员日文名/头像补全与同源重复演员合并）

用于查看演员日文名/高清头像补全进度、定量单次补全，或一键合并拥有相同 123av 演员主页 URL 的历史重复演员条目。

- **源码验证参数（`argparse`）**：
  - `--status`：查看 `done` / `pending` / `merged` / `error` 统计与最近 10 条错误详情；
  - `--limit <N>`：单次仅处理前 `N` 个待补全演员后退出；
  - `--only-id <PERFORMER_ID>`：仅针对指定 Stash Performer ID 执行补全；
  - `--merge-duplicates`：查找状态库中 `source_url`（123av 演员主页）完全一致的重复演员条目，在 Stash 中安全合并至最早创建的演员 ID；
  - `--refresh-targets`：强制全量重新扫描已有目标演员；
  - `--interval 3.0`（最低 `0.2`）、`--daemon`、`--poll-seconds 300`。
- **实战执行命令**：
  ```bash
  # 1. 查看演员补全总体进度与错误列表
  docker compose exec stash-115 python3 /app/japanese_performer_enrich.py --status

  # 2. 手动定量补全 50 位待处理演员的日文名与头像
  docker compose exec stash-115 python3 /app/japanese_performer_enrich.py --limit 50

  # 3. 一键合并具有相同 123av 演员 URL 的历史重复演员
  docker compose exec stash-115 python3 /app/japanese_performer_enrich.py --merge-duplicates
  ```

### 5.6 CLI 5：`japanese_scene_titles.py`（日本影片标题追加 `[番号]` 规范化与备份）

将 Stash 中带有 `有码` / `无码` / `FC2` 标签且含番号（`code`）的影片标题，统一规范化为 `原片名 [番号]` 格式（自动剥离末尾重复的括号或连字符番号后缀）。

> [!CAUTION]
> **执行 `--apply` 写库注意事项**：默认情况下 `stash-115` 容器挂载 `/stash-metadata` 为 `:ro` 只读卷！因此**无 `--apply` 的预览可直接在 `stash-115` 容器内运行**；若确需执行 `--apply` 直接改写 `stash-go.sqlite` 标题，请先暂停 `stash` 主容器避免并发写冲突，并在宿主机或临时读写挂载容器上附带 `--backup` 执行。

- **源码验证参数（`argparse`）**：
  - `--db`（默认 `/stash-metadata/stash-go.sqlite`）；
  - `--apply`（默认不加为只读 `dry-run`，安全打印前 10 条标题变更对比样本 `samples`）；
  - `--backup <JSON路径>`（`--apply` 修改前将所有被改行的原始 `{id, old_title, code}` 完整备份为 `0600` JSON 文件）。
- **实战执行命令**：
  ```bash
  # 在容器内安全只读预览需要规范化标题的影片数量与前 10 条前后对比样本
  docker compose exec stash-115 python3 /app/japanese_scene_titles.py
  ```

---

## 六、自动后处理双驱动对接规范（`command_hook` 与 `webhook`）

当你在系统设置第 5 组开启 `启用离线后自动刮削后处理`（`postprocess.enabled = true`）并将 `后处理驱动类型` 设为 `command_hook` 或 `webhook` 时，系统按以下严谨协议驱动下游整理流水线。

### 6.1 后处理生命周期与匹配规则

1. **分类判定（`processing_kind`）**：提交 115 离线成功瞬间，`postprocess_kind()` 自动将任务归类为三者之一：
   - `"fc2"`：标签或番号/标题包含 `FC2`；
   - `"western"`：影片 URL 以 `stashbox://stashdb/` 开头（且非日本分类标签）；
   - `"japanese"`：其余日本有码、无码、动漫番号。
2. **冷却缓冲期（`quality_cooldown`）**：任务进入 `waiting` 状态，静默等待 `postprocess.delay_seconds`（默认 `600` 秒即 10 分钟）。在此期间**零 FUSE 访问**。
3. **单层收件箱名称打分认领（`claimed`）**：度过冷却期后，`postprocess_drop_dirs()` 对本地 FUSE 收件箱 `<cd2_fuse_mount_root>/<offline_drop_rel>` 执行单层 `os.scandir()`（忽略 `.` 开头隐藏目录与 `国产整理失败` 目录），按番号、VID 与所选种子名计算匹配分（`postprocess_folder_score >= 80` 认领绑定该文件夹 `folder_name`）。若超过 `postprocess.wait_seconds`（默认 7 天）仍未出现匹配目录，自动标记超时失败。

### 6.2 驱动一：`command_hook`（7 大占位符表、非 Shell 分词规则与流水线锁让步）

在 `command_hook` 模式下，`stash-115` 依次按条件在容器内调用最多 3 条命令模板：
1. **第一步 `cleanup_cmd`**：当 `{drop_path}` 目录存在且配置了 `cleanup_cmd` 时执行（阶段 `cleaning_ads`）；
2. **第二步 `normalize_cmd`**：**仅当 `processing_kind == "western"`**、且 `{ads_path}` 目录存在、且配置了 `normalize_cmd` 时执行（阶段 `normalizing`）；
3. **第三步 `pipeline_cmd`**：配置了 `pipeline_cmd` 时执行（若同时配了 `cleanup_cmd`，执行前会校验影片必须已进入 `{source_path}`，否则直接报错阻断；阶段 `scraping_<kind>`）。

#### 全部 7 个内置命令模板占位符（源码 `execute_postprocess_job` `tpl_vars` 核实）

| 占位符变量名 | 渲染值推导规则与具体示例（假设 `folder_name` 为 `ABC-123-C`） |
| :--- | :--- |
| `{folder_name}` | 在离线收件箱中匹配认领到的**纯文件夹名称**（不含父路径），如 `ABC-123-C` |
| `{drop_path}` | 离线收件箱内该影片的完整容器路径：`<cd2_fuse_mount_root>/<offline_drop_rel>/<folder_name>` |
| `{source_path}` | 待刮削源文件夹内该影片的完整容器路径：`<cd2_fuse_mount_root>/<source_rel>/<folder_name>` |
| `{ads_path}` | 去广告暂存目录内该影片的完整容器路径：`<cd2_fuse_mount_root>/<ads_rel>/<folder_name>` |
| `{output_path}` | 成品输出目录内该影片的完整容器路径：`<cd2_fuse_mount_root>/<output_rel>/<folder_name>` |
| `{mode}` | 自动根据 `processing_kind` 注入去广告流向标志：`western` 为 `--to-ads`；`japanese` 与 `fc2` 为 `--to-source` |
| `{extra_flags}` | 自动根据 `processing_kind` 注入刮削分类标志：`western` 为 `--classify-euro`；`fc2` 为 `--classify-fc2`；`japanese` 为空字符串 `""`（空 Token 会被自动剔除，不会传入空参数 `""`） |

#### `command_hook` 执行契约与特殊返回识别

1. **`shlex.split` 非 Shell 安全传参**：`_render_cmd_template()` 先对模板做 `shlex.split`，再在每个参数 Token 内替换 `{占位符}`（若某占位符如 `{extra_flags}` 替换后为空字符串，该 Token 自动省略），最后以 `subprocess.run(argv, timeout=timeout_seconds)` 直接执行（`shell=False`）。**因此路径含空格无需在模板里手加双引号，且严禁在模板中写 `&&`、`|`、`>` 等 Shell 操作符**。
2. **流水线并发锁自动排队让步（`waiting_pipeline`）**：如果 `pipeline_cmd` 返回非 0 退出码，但标准输出/标准错误中包含文本 **`pipeline 已有实例正在运行`** 或 **`pipeline 正在运行`**，系统**不会将其判为失败**，而是优雅退回 `waiting` 状态（`phase='waiting_pipeline'`），在下一个轮询周期自动重试！
3. **成功退出码与成品输出校验**：命令返回码 `rc == 0` 视为成功；但若 `pipeline_cmd` 输出中包含 `✅` 符号，系统会额外核验输出中是否包含以下任一确认移入成品目录标记（防止脚本漏移文件却误返 0）：
   - `✅ 已移到输出目录:`
   - `✅ 已移到输出目录 (无maker)`
   - `✅ 已移到 FC2/刮削完成:`
   - `✅ 已分类:`
   （注：如果你自写的简洁脚本完全不输出 `✅` 字符，只要 `rc == 0` 即直接判定后处理成功。）

### 6.3 驱动二：`webhook`（完整 POST JSON Schema 示例与响应状态码约定）

对于跨容器或跨主机部署的整理服务（如自建 Python/Go 刮削微服务、n8n、Node-RED 工作流），强烈推荐使用零 RCE 风险、完全解耦的 **`webhook` 驱动**！

- **请求方法与头部**：`POST <postprocess.webhook_url>`，`Content-Type: application/json`
- **网络路由与超时**：显式设置 `session.trust_env = False` **强制直连发送**（不走第 4 组的海外 `proxy_url`，确保局域网与容器内网回调 100% 直达），单次 HTTP 超时为 `min(postprocess.timeout_seconds, 300)`（默认 `300` 秒）。
- **完整请求体 JSON Payload 示例（全部 10 个字段与源码 `stash_115_service.py` 1:1 对齐）**：
  ```json
  {
    "job_id": 42,
    "scene_id": "1086",
    "processing_kind": "japanese",
    "code": "ABC-123",
    "title": "示例影片标题 [ABC-123]",
    "folder_name": "ABC-123-1080P-SUB",
    "drop_path": "/cd2-mount/115/已去除垃圾文件待刮削/未处理/ABC-123-1080P-SUB",
    "source_path": "/cd2-mount/115/已去除垃圾文件待刮削/源文件夹/ABC-123-1080P-SUB",
    "ads_path": "/cd2-mount/115/已去除垃圾文件待刮削/已去广告/ABC-123-1080P-SUB",
    "output_path": "/cd2-mount/115/已去除垃圾文件待刮削/输出文件夹/ABC-123-1080P-SUB"
  }
  ```
  - `processing_kind` 枚举值：`"japanese"` ｜ `"fc2"` ｜ `"western"`。
- **响应状态码判定契约**：
  - **成功（HTTP `< 300`，如 `200 OK` / `201 Created` / `202 Accepted` / `204 No Content`）**：`stash-115` 记录响应正文前 4,000 字符至后处理日志，并将任务标记为 `completed`（消息追加 `自动后处理已完成（Webhook 回调成功）`）。建议耗时超过 3 分钟的重型刮削任务由接收端收到 Webhook 入队后立即返回 `202 Accepted` 异步执行。
  - **失败（HTTP `>= 300` 或连接超时）**：记录 HTTP 状态码与响应体至任务中心后处理日志，将后处理状态标记为 `failed`。

---

## 继续阅读

- 需要配置 **同机/内置 CD2/跨机 NAS 部署拓扑、Nginx / Caddy / 群晖 / Lucky / Cloudflare Tunnel HTTPS 反向代理或查阅 15+ 故障排障表**？请前往 👉 [《多场景部署拓扑、HTTPS 反代模板、备份迁移与故障排查 FAQ》](./deployment-and-troubleshooting.md)
