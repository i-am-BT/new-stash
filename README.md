# new-stash：Stash + CloudDrive2 (115) 同源网关、在线播放与可视化任务中心

零硬编码、零 FUSE 冷启动依赖、开箱即用的 **Stash** 全功能扩展技术栈：通过内置纯标准 Nginx 同源单网关（`stash-gateway`），将 **Stash** 影视元数据资料库与 **stash-115**（双阶段 115 网盘磁力离线队列、123av / MissAV / 欧美三源同源内联播放器、M3U8 无损转封装下载、在库绿标防重、分类快捷看板与多标签交集搜索、可选 JHS 五态协同及 **7 组 74 项 1 秒热重载系统设置**）无缝融合在同一端口与同一登录会话之下。

---

## 🐳 预构建多架构镜像（免本地编译）

每次推送 `main` 或发布 `v*` 标签都会通过 GitHub Actions 自动构建 `linux/amd64` + `linux/arm64` 双架构镜像并发布至 GHCR：

```bash
# 直接拉取最新 stash-115 / 可选图库镜像
docker pull ghcr.io/i-am-bt/new-stash:latest
docker pull ghcr.io/i-am-bt/new-stash-gallery:latest

# Compose 一键拉取并启动（默认已指向 GHCR 多架构预构建镜像）
docker compose pull && docker compose up -d
# 如需一并启用可选在线写真图库与后台爬虫：
# docker compose --profile gallery --profile gallery-crawler pull && docker compose --profile gallery --profile gallery-crawler up -d
```

---

## 📚 专题深度文档导航

主 `README.md` 涵盖架构全景、防风控死线、快速部署、首次 4 步初始化与高频避坑速查；进阶参数字典、CLI 运维命令与多反代排障请按需查阅 `docs/` 四大专题手册：

| 专题分册 | 核心内容速览 | 推荐阅读时机 |
| :--- | :--- | :--- |
| 🚨 **[《注意事项、115 防风控死线与安全加固全书》](docs/precautions-and-security.md)** | 完整收录 **A/B/C/D 四大维度 28 条红线**（115 零扫盘原理、常见 401/403/`127.0.0.1` 误区、MissAV 动态扩展铁律、主密钥加密与公网暴露四重防线、WAL 备份铁律） | **首次部署必读** / 迁移与公网暴露前 |
| ⚙️ **[《7 组 74 项可视化系统设置与环境变量逐项字典》](docs/configuration-reference.md)** | 三层配置中心（`settings.json > .env > 默认值`）机制、**全部 74 项 UI 配置逐项填法字典**、宿主机编排与底层高级环境变量全表 | 调整系统设置 / 跨机对接 / 高级调优 |
| 📖 **[《全功能操作详解、后处理协议与内置 CLI 工具手册》](docs/user-guide-and-cli.md)** | 三主题双栏工作台、**底部居中三态灵动操作岛**、详情页统一工具栏、**MissAV 浏览器扩展图文级安装与换域名重载指南**、4 大常驻 Worker、**5 个内置 CLI 工具实战命令**、`command_hook` 与 `webhook` JSON 协议 | 日常深度使用 / 存量 STRM 对账打标 / 对接自动刮削 |
| 🚀 **[《多场景部署拓扑、HTTPS 反代模板、备份迁移与故障排查 FAQ》](docs/deployment-and-troubleshooting.md)** | 同机 CD2 / **内置 `clouddrive2` 容器初始化** / 跨机 NAS 三大拓扑、**Nginx / Caddy / 群晖 / Lucky / Cloudflare Tunnel** 模板、停机备份迁移 SOP、**16+ 症状排障 FAQ** | 容器编排部署 / 配 HTTPS 反代 / 遇报错速查 |
| 🎬 **[《AI 自动中文字幕流水线与详情页插队翻译指南》](subtitle-pipeline/README.md)** | **网页端第 7 组「AI 字幕与翻译」填 URL + API Key 零显卡直用（支持一键拉取模型列表与连通性测试）**，亦兼容独立 GPU Whisper + LLM 与详情页「立即翻译此片」插队翻译 | 需要为在线/网盘库自动生成中文字幕时 |

---

## 🏗️ 同源单网关架构与设计哲学

无需 OpenResty / Lua，无需硬编码任何局域网 IP 或跨域端口。浏览器只需访问单一入口（默认宿主机 `:9999`），由内置 `stash-gateway` 在同一 Origin (`'self'`) 下统一路由 Stash 前端与扩展 API：

```mermaid
flowchart LR
    Browser["浏览器客户端"] --> Proxy["可选外部 HTTPS 反代 (Nginx / Caddy / Lucky / Tunnel)"]
    Proxy --> Gateway["stash-gateway (同源网关 :8080 -> 宿主机 :9999)"]
    Browser --> Gateway

    Gateway -- "/ (Web UI & GraphQL + CSP frame-src 'self')" --> Stash["stash (:9999)"]
    Gateway -- "/stash-115-api/* (同源 Cookie 会话鉴权)" --> S115["stash-115 (:13313)"]

    S115 -- "GraphQL API / 只读 SQLite (?mode=ro)" --> Stash
    S115 -- "gRPC 控制面 (:19798)" --> CD2["CloudDrive2 (宿主机 / 跨机 / 内置 profile)"]
    CD2 -- "离线磁力投递 & scan_depth=1 顶层探测" --> Cloud115["115 网盘"]

    S115 -. "可选 profile: flaresolverr" .-> Flare["flaresolverr (:8191)"]
    Workers["stash-workers (可选 profile: workers)"] -- "共享 /app/state 热同步配置" --> S115
    Workers -- "增量追新 / 演员补全 / 在库打标 / JHS 同步" --> Stash
```

- **为什么严禁绕过 `stash-gateway` 直连内部 `stash` 容器？**
  1. `stash-gateway` 负责将 `/stash-115-api/*` 同源转发至 `stash-115:13313`，使前后端天然共享同一 Stash 登录会话 `Cookie`，彻底消灭跨域 CORS 与额外端口暴露；
  2. Stash 0.32 原生响应头带有严格的 `Content-Security-Policy: ... child-src 'none'`，`stash-gateway`（[`gateway/nginx.conf`](gateway/nginx.conf)）通过纯标准 Nginx `map` 自动为其动态修补注入 `; frame-src 'self'`，保障同源内联播放器在任意局域网 IP、反代域名或 Cloudflare Tunnel 下原生可用；
  3. **播放流客户端直连**：所有在线视频流均由浏览器客户端直接拉取源站 CDN，服务器零音视频流量中转、零带宽压力。

---

## 🚨 115 网盘防风控五大生死红线（必读置顶）

> [!CAUTION]
> **最高优先级账号安全铁律：绝对严禁将 `.env` 中的 `STASH_LIBRARY_DIR`（即 `stash` 容器内的 `/data` 媒体库目录）指向 CloudDrive2 的 115 FUSE 挂载目录！**
>
> Stash 原生媒体扫描器（Scanner）会对 `/data` 全目录递归遍历，并并发调用 `ffprobe` / `ffmpeg` 读取视频头信息、计算指纹、截取预览切片与雪碧图。一旦将 115 FUSE 挂载目录暴露给 Stash `/data`，短时间内会产生海量云端随机读取请求，**极易瞬间触发 115 网盘账号风控限流甚至封号**！

请严格遵守以下 **五大防风控边界**（底层代码原理解析详见 [《防风控与安全全书》第一章](docs/precautions-and-security.md#a-115-网盘与-clouddrive2-防风控死线7-条)）：

1. **媒体库严格物理隔离**：`STASH_LIBRARY_DIR` 默认指向本地空目录 `./library`（**推荐纯元数据资料库 + 在线播放 + 115 离线投递模式，全程零 FUSE 读取**）。如需将云盘成品库接入媒体中心，只允许挂载存放在**本地物理硬盘上的 `.strm` 文本小文件目录**。
2. **零 FUSE 冷启动空桩与单点/单层隔离**：仓库自带空目录桩 `data/cd2-empty/.gitkeep`，不开自动后处理时完全无需在宿主机挂载 FUSE；系统设置中的「探测云盘根路径」严格锁定 `scan_depth=1`（仅查 CD2 顶层 `/` 挂载名，绝不进入 115 列目录），「路径可达性自检」仅做单点 `os.stat`（零目录遍历）。
3. **严禁填反 `cloud_root` 与 `cd2_fuse_mount_root`**：第 1 组 `cd2.cloud_root` 是 **CD2 云端虚拟根名**（如 `/115open(<你的115账号ID>)`，推荐点探测按钮一键选定）；第 2 组 `paths.cd2_fuse_mount_root` 才是**容器本地 FUSE 路径**（如 `/cd2-mount/115`）。
4. **离线收件箱专用化与温和冷却期**：第 2 组 `offline_drop_rel` 必须使用专门接收新离线任务的**独立待处理空收件箱**（如 `已去除垃圾文件待刮削/未处理`），严禁指向存放数万部老片的总目录；若开启自动后处理，`delay_seconds` 切勿设为 `0`（推荐保持默认 `600` 秒缓冲）。
5. **M3U8 落盘禁指网盘 & 脚本禁全盘扫描**：`M3U8_OUTPUT_DIR`（`/downloads/m3u8`）因 `ffmpeg` 高频分片写入与 `+faststart` 回写必须指向**本地物理磁盘**；自定义后处理脚本必须通过 `{drop_path}` / `--only={folder_name}` 定点处理单目录，严禁对整个 FUSE 网盘递归 `find`。

---

## ✨ 全功能特性全景导览

- **📥 双阶段 115 磁力离线队列、语义徽章选片弹窗与底部三态灵动操作岛**：
  - **阶段一（零副作用预览与语义徽章提取）**：自动识别日本有码 / 无码 / FC2 番号（并发检索 Sukebei + U9A9，按 `info_hash` 去重优选；无码任务自动置顶 `+++` 高优源）及欧美条目；选片弹窗采用紧凑双行工具栏（释放 `60vh` 列表视野），前端自动提取 **`4K / 2160P`（紫金）、`1080P`（电光蓝）、`720P`、`中文字幕`（翡翠绿）、`无码/破解`（琥珀金）、`60FPS / HEVC / 原盘` 与分级做种热度（`▲ N`）** 彩色语义胶囊，默认折叠冗长原始磁链并提供一键复制与源站跳转。
  - **阶段二（单次精准投递）**：人工核验点击主题高亮主确认按钮后，经 CloudDrive2 gRPC 执行单次精准提交（`no_retry=True`）。
  - **4 类转存入口（底部居中三态灵动操作岛 `#stash-115-command-dock` + 空筛选/超批量防误触门禁 + 单片 `⚡ 快车道`）**：① 影片详情页单部转存（走独立 `stash-115-scene-worker` 双队列快车道 + `MagnetIndex` `-20` 动态提权 + 全局唯一 `apply_lock` 逐项串行礼让抢占，大批量运行期间仍秒级响应）；② `/scenes` 列表页底部居中灵动岛**已勾选高亮态**（`<= 680px` 移动端自动渲染为无夹缝 3 等分大热区 `[全选][反选][✕ 清空]`，强制拦截已标记影片防重）；③ `/scenes` 列表页灵动岛**未勾选轻盈态** `筛选全部转存 115`（前置只读 `/api/batches/estimate` 秒级预计数：超 `2,000` 部硬上限直接拦截零入库，空筛选或超 `500` 部强制复选框二次确认）；④ **演员 / 厂商 / 标签 / 系列** 详情页整页批量转存（超阈值自动分级确认与上限保护）。
- **🎬 同源影院级内联播放器（123av / MissAV / 欧美三源）**：
  - 无本地文件时自动渲染**同源剧照模糊氛围背景（消除非 16:9 死黑边）+ tvOS 磨砂圆环矢量播放大按钮**；详情页标题下方统一媒体操作工具栏集成「在线播放 / 欧美在线」按钮；内联播放器采用单行磨砂影院控制栏、纯 CSS 加载旋转环与毛玻璃扩展引导卡，并在嵌入模式（`embed=1`）下完整保留右侧「打开源站 ↗」快捷跳转。
  - **日本双源**：主源 **123av**（免扩展免 FlareSolverr 开箱即用，支持多线路胶囊切换）+ 备用高清源 **MissAV**（搭配 FlareSolverr 与动态签发的客户端直连浏览器扩展）。
  - **欧美三源**：针对含 StashDB ID 的欧美影片，并发检索 **PornMz**（原生无广告 HLS 流）与 **FXPornHD**，主源无结果时自动降级检索 **Eporner** 备用源，内置 SQLite 分级 TTL 缓存。
- **🎞️ M3U8 无损转封装下载**：
  - 全网无可用磁链的冷门番号，可在转存弹窗顶栏分段胶囊一键切换至「**抓取 M3U8 备用**」模式，后台调用 `ffmpeg -c copy -movflags +faststart` 将 123av 在线 HLS 流无损保存为本地 `.mp4` 并每秒刷新写入字节进度。
- **🟢 半透明磨砂状态徽章防重与可选 JHS 五态双向协同**：
  - 转存 115 成功后自动为影片打上 `已在库中` 标签（名称可自定义），列表卡片底部实时展示半透明微光描边状态胶囊，后续所有批量转存自动跳过；支持离线导入纯文本 `.strm` 路径清单（`library_index_build.py`）零网盘扫描批量补打绿标。
  - 可选对接自建 JHS 看板，在详情页统一操作工具栏内通过五态分段胶囊一键双向同步 `已在库中 / 已观看 / 质量差 / 收藏 / 下载失败`。
- **🧭 高审美浏览 UI 增强与三主题体系（`config/custom.js`）**：
  - **内置三套可 1 秒无刷新切换视觉主题**：默认 **Linear Obsidian（曜石微光工作台风）**，可选 **Infuse Cinema（影院琥珀毛玻璃风）** 与 **Emerald Slate（极光青翠高透风）**，支持 `localStorage` 持久化与跨标签页实时同步，100% 还原海报原色；
  - **分区分类快捷看板**：`/scenes` 顶部动态生成 `全部 / 欧美 / 有码 / 无码 / FC2 / 收藏影片` 与跨实体分隔的 `收藏演员` 胶囊栏（零硬编码 Tag ID）；
  - **详情页统一媒体操作工具栏（`#stash-115-scene-actionbar`）**：彻底解放 `<h1>` 影片主标题，在标题下方统一编排 `[转存到 115]`、`[在线播放 / 欧美在线]`、JHS 五态分段胶囊与 `[# 多选标签]` 无缝扩展抽屉（按 `INCLUDES_ALL` 交集搜索）；
  - **顶部「隐私」防窥开关**与**详情页操作后自动回退恢复 `scrollY` 滚动位置**。
- **⚙️ 双栏侧边导航工作台（App Workbench Shell）、7 组 74 项渐进式设置与 1 秒热重载**：
  - 顶部导航栏提供「**任务中心** + **⚙ 设置直达**」双入口（`Settings -> Plugins` 亦内置快捷卡片）：左侧磨砂侧边栏分区承载 **任务总览**（4 张等宽数字 KPI 指标卡、磁链索引流光进度舱、四层稳定排序任务流、创建+更新双时间戳、`⚡ 快车道` 与筛选条件摘要、一键清理已取消/失败记录及 **`查看队列 / 选片`** 直达弹窗按钮）与 **7 个清爽独立设置子页面**（未保存修改分组亮起琥珀圆点 `●`）；
  - 支持顶部 **`/` 或 `Ctrl/Cmd + K` 跨组即时搜索**、**7 组智能条件联动折叠**（零 DOM 卸载、74 项序列化与 `'******'` 密钥掩码 100% 零丢数）、**19 个胶囊 Toggle Switch 拨动开关卡片行**、全部 74 项平级 `?` 四段式帮助气泡（支持一键复制多场景示例与 `Esc` 分层关闭）、4 个免保存即时自检按钮、底部常驻毛玻璃脏状态保存栏及 `STASH_115_MASTER_KEY` Fernet 落盘加密。
- **🤖 4 大常驻后台守护进程（`stash-workers`）与增强版 JavDB 刮削器**：
  - 独立 `workers` Profile 容器每 3 秒热同步网页开关，托管 `123av 增量追新爬虫`、`演员日文名/高清头像补全`、`STRM 在库打标器` 与 `JHS 增量同步`；随附 `config/scrapers/community/javdb/javdb.yml` 多分支正则番号清洗刮削器（自动剥离 `CD1`/`DISC2`/`1080p` 并归一化 `DDT246 -> DDT-246`）。

> [!WARNING]
> **MissAV 客户端直连浏览器扩展必读提示（`P2-1`）**：
> - **严禁直接解压安装 GitHub 源码目录中的 `stash-115/stash-missav-direct-extension.zip`！** 该文件仅是不含发起方域名权限的静态基础模板，直接加载无法通过 Chromium MV3 `declarativeNetRequest` 域校验。
> - **唯一正确安装方式**：使用你日常看片实际访问的那个 Stash 网址（域名或 IPv4），在播放器提示处点击「下载客户端直连扩展」或直接访问 `<当前Stash地址>/stash-115-api/av123/missav-direct-extension.zip`，获取服务端动态注入了当前 `{scheme}://{hostname}/*` 权限的专属扩展包，解压后在 Chrome / Edge / 115 浏览器 `chrome://extensions/` 开启「开发者模式 -> 加载已解压的扩展程序」。
> - **换地址必重载**：每当更换访问 IP、更换域名或从局域网 HTTP 切换到 HTTPS 反代域名后，**必须在新地址重新下载覆盖并在浏览器扩展页点击刷新重载**（图文步骤见 [《全功能操作与 CLI 手册》第 3.3 节](docs/user-guide-and-cli.md#33-missav-客户端直连浏览器扩展安装与换域名重载完整指南)）。

---

## 🚀 3 分钟 Docker Compose 快速部署

### 1. 三种标准部署拓扑速览

| 部署拓扑 | 适用环境 | `COMPOSE_PROFILES` 建议 | 系统设置 `CD2 gRPC 地址` 填法 |
| :--- | :--- | :--- | :--- |
| **拓扑 A：同机宿主机已有 CD2**（最简推荐） | 宿主机已直装或独立运行了 CloudDrive2 (`:19798`) | 留空，或 `workers`（4GB+ 内存按需加 `,flaresolverr`） | `host.docker.internal:19798` |
| **拓扑 B：启用内置 `clouddrive2` 容器** | 全新 Linux 服务器，希望一套 Compose 同时托管 CD2 | `clouddrive2,workers` | `clouddrive2:19798` |
| **拓扑 C：跨机 / 多 NAS 分离部署** | 小主机跑 `new-stash`，局域网另一台 NAS (`192.168.1.100`) 跑 CD2 | `workers` | `192.168.1.100:19798` |

### 2. 一键启动核心服务栈

环境要求：Linux / macOS / NAS 宿主机，已安装 **Docker Engine 24+** 与 **Docker Compose v2**。

```bash
git clone https://github.com/i-am-BT/new-stash.git
cd new-stash

# 复制环境变量模板并立即收紧为 0600 权限
cp .env.example .env
chmod 0600 .env

# （推荐）生成随机主密钥写入 .env，为网页保存的所有 API Token / 密码启用 Fernet 落盘加密
python3 -c "import secrets; print('STASH_115_MASTER_KEY=' + secrets.token_urlsafe(32))" >> .env

# （推荐）如需后台自动爬取 123av 新片入库与补全演员日文名/头像，开启 workers Profile
sed -i 's/^COMPOSE_PROFILES=.*/COMPOSE_PROFILES=workers/' .env

# 构建并后台启动服务栈
docker compose up -d --build

# 查看容器状态（核心容器均应显示 healthy）
docker compose ps
```

### 3. 可选 Compose Profiles 说明与资源注意事项

| Profile 名称 | 容器服务名 | 功能定位与启用注意事项 |
| :--- | :--- | :--- |
| `workers` | `stash-workers` | **强烈推荐按需开启**：托管 123av 增量追新爬虫、演员日文名/头像补全、STRM 在库打标器与 JHS 增量同步 4 个守护进程（每 3 秒热同步网页第 6 组开关，需填好 `Stash API Key`）。 |
| `flaresolverr` | `flaresolverr` | **仅 MissAV 备用播放源需要**（启用后在第 4 组填 `http://flaresolverr:8191/v1`）。⚠️ **内存预警**：内置无头 Chromium 峰值占用 **500MB ~ 1GB+**；1~2GB 小内存机器建议**不开启**（留空地址自动无感隐藏 MissAV，不影响 123av 播放与 115 转存）。 |
| `clouddrive2` | `clouddrive2` | 同网运行 CloudDrive2 容器（需 `/dev/fuse`）。⚠️ **初始化必知**：默认未向宿主机暴露 `19798` 端口，首次需通过 `docker-compose.override.yml` 映射 `127.0.0.1:19798:19798` 登录扫码并创建 API Token，且需为独立共享目录配置 Linux `mount --make-rshared` —— **完整命令请严格参照 [《多拓扑部署手册》第 1.2 节](docs/deployment-and-troubleshooting.md#12-拓扑-b全容器一体化启用内置-clouddrive2-profile含-19798-端口初始化与-rshared-挂载)**。 |

---

## 🔑 新机首次启动必做 4 步初始化 + 空库入库指引

容器全部 `healthy` 后，浏览器打开 `http://<服务器IP>:9999`，按顺序完成以下 **4 步**（约 2 分钟）：

1. **① 完成 Stash 官方初始化向导（保持默认容器路径）**
   首次进入向导页，直接保持容器默认路径（媒体库 `/data`、元数据 `/metadata`、缓存 `/cache`、生成目录 `/generated`）点击完成——**绝对禁止将任何 115 / CD2 FUSE 目录添加进 Stash 媒体库**！
2. **② 勾选启用 `Custom JavaScript` 并强制刷新浏览器**
   点击右上角齿轮进入 `Settings -> Interface` ➔ 向下勾选启用 **`Custom JavaScript`** ➔ 按 `Ctrl + F5`（macOS 按 `Cmd + Shift + R`）强刷页面。刷新后顶部导航栏即出现「**任务中心**」与右上角「**隐私**」开关。
3. **③ 设置 Stash 登录账号密码并生成 `API Key`（防 `401` 与漏打绿标必做！）**
   进入 `Settings -> Security`：
   - 填写登录 **Username** 与 **Password** 并保存（未设密码时浏览器无会话 Cookie，扩展接口会安全拒绝并返回 `401`），随后登录；
   - 在同页下方 `API Key` 栏点击 **Generate** 生成密钥并复制（供后台转存自动打绿标与常驻 Worker 使用）。
4. **④ 打开「Stash-115 工作台 -> 系统设置」填入凭证、一键探测并热重载**
   点击顶部导航栏「**任务中心**」旁的 **⚙ 设置图标**（或打开任务中心在左侧磨砂导航栏点选对应设置子页面，亦支持按 `/` 或 `Ctrl + K` 即时检索配置项）：
   - 在 **「Stash 联动与安全」** 子页粘贴刚才复制的 **`Stash API Key`**；
   - 在 **「CloudDrive2 连接」** 子页填入 **`CD2 gRPC 地址`**（如 `host.docker.internal:19798`，**不加 `http://`**）与 **`CD2 API Token`**（纯令牌，**不加 `Bearer `**），点击「**测试 CD2 连接并探测云盘根路径**」从下拉列表一键选定你的 115 云盘；
   - （国内网络可选）在 **「网络与解析源」** 子页填入出站 HTTP 代理（如 `http://host.docker.internal:7890`，确保宿主机代理已开启 `Allow LAN`）并点击「**网络与关联服务连通性自检**」；
   - 点击右栏底部常驻毛玻璃栏的「**保存配置并热重载**」，1 秒内即刻生效，免重启容器（左下角还可随时一键切换 `曜石 / 影院 / 青翠` 三套视觉主题）！

### 🆕 全新空库如何导入第一批影片元数据卡片？

全新安装的 Stash 初始为空库，推荐任选以下安全路径获取影片资料（**全程零 115 网盘扫描**）：
- **路径一（日本番号全自动追新入库，最省心）**：确保已开启 `COMPOSE_PROFILES=workers` 启动了 `stash-workers` 容器 ➔ 在网页「系统设置 -> 第 6 组」勾选 **「常驻 Worker：123av 增量爬虫」** 与 **「常驻 Worker：演员日文名/头像补全」** 点击保存。3 秒内后台即开始自动导入有码 / 无码 / FC2 最新影片卡片、高清封面、演员与分类标签（也可使用 CLI 定量试抓，见 [CLI 手册第 5.4 节](docs/user-guide-and-cli.md#54-cli-3japanese_stash_importpy123av-定量导入与爬取进度查询)）。
- **路径二（纯本地 `.strm` 刮削 / 对账打绿标）**：若本地磁盘已有 `.strm` 小文件库，可放入 `./library` 配合内置增强版 `JavDB` 刮削器或 StashBox 刮削；或用 `library_index_build.py` + `stash_library_marker.py --apply` 离线批量点亮「已在库中」绿标（见 [CLI 手册第 5.2~5.3 节](docs/user-guide-and-cli.md#52-cli-1library_index_buildpy离线构建-strm-在库索引)）。

---

## ⚠️ 新手高频起步避坑速查（Top 8）

| 序号 | 常见症状 / 报错 | 一句话根因与立解方法 |
| :---: | :--- | :--- |
| **1** | 打开网页**看不到「任务中心」和「转存到 115」按钮** | 未在 `Settings -> Interface` 勾选 **`Custom JavaScript`** + `Ctrl + F5` 强刷；或绕过 `stash-gateway` 直连了内部 `stash` 容器。 |
| **2** | 点任务中心或保存设置报 **`HTTP 401 (stash login required)`** | Stash 尚未设登录密码。去 `Settings -> Security` 设置 Username & Password 并重新登录即可。 |
| **3** | 保存设置或创建任务报 **`HTTP 403 (origin denied)`** | 误关了第 3 组 `信任同源反代网关`；或外层自建 HTTPS 反代漏传了 `Host $http_host` 与 `X-Forwarded-Proto $scheme`。 |
| **4** | 填了 **`127.0.0.1`** 连不上宿主机 Clash 代理或宿主机 CD2 | 容器内的 `127.0.0.1` 是 `stash-115` 自己！连宿主机服务必须填 **`host.docker.internal:<端口>`**（且宿主机 Clash 必须开启 **`Allow LAN`** 并放行防火墙），连同栈容器填服务名（`http://stash:9999/graphql`、`clouddrive2:19798`）。 |
| **5** | 测试 CD2 报错，或填错各地址前后缀 | `CD2 gRPC 地址` **禁加 `http://`**；`CD2 API Token` **禁加 `Bearer `**；`FlareSolverr` 末尾**必带 `/v1`**；`Stash GraphQL` 末尾**必带 `/graphql`**；`出站代理` 开头**必带 `http://`**。 |
| **6** | 转存成功但**卡片不自动亮绿标**，或**勾选了常驻 Worker 没反应** | ① 第 3 组漏填 **`Stash API Key`**；② 宿主机未启用 `COMPOSE_PROFILES=workers`（无 `stash-workers` 容器消费开关）。 |
| **7** | **MissAV 装了扩展仍报直连失败**，或切 HTTPS 域名后失效 | 误从 GitHub 源码解压了静态模板包，或换域名后未更新！必须从**当前实际访问的 Stash 网址**打开 `/stash-115-api/av123/missav-direct-extension.zip` 重新下载覆盖并在 `chrome://extensions/` 刷新。 |
| **8** | **改了宿主机 `.env` 重启容器后配置没变** | 网页点过保存后 **`settings.json` 优先级高于 `.env`**！修改 74 项业务参数请直接在网页「系统设置」修改保存（1 秒热生效免重启）。 |

👉 更多 16+ 排障条目详见 [《多拓扑部署与故障排查 FAQ》第四章](docs/deployment-and-troubleshooting.md#四按症状速查16-高频问题故障排查-faq)。

---

## ⚙️ 7 组 74 项系统设置概览与三层配置优先级

配置中心严格遵循 **`Tier 1: 网页持久化 settings.json (0600 权限) > Tier 2: 宿主机 .env 环境变量 > Tier 3: 容器安全默认值`** 覆盖法则：

| 分组名称 | 项数 | 核心配置项概览 | 关键特性与安全机制 |
| :--- | :---: | :--- | :--- |
| **1. CloudDrive2 连接设置** | **8 项** | 模块开关、`grpc_addr`、认证方式（`api_token` / `password` / `sqlite_legacy`）、Token/账号密码、`cloud_root` | `scan_depth=1` 零风控一键探测顶层挂载点，保存后自动热重建 gRPC 通道。 |
| **2. 目录与三域路径映射** | **9 项** | `cd2_fuse_mount_root`、`offline_drop_rel`（单一事实源）、4 个刮削相对子目录、M3U8 落盘目录与前端文案、媒体路径映射 | 实时推导预览云端目标（UID 自动 `***` 脱敏）与本地路径；提供纯单点 `stat` 零扫描自检。 |
| **3. Stash 联动与同源安全** | **5 项** | `graphql_url`、`api_key`、`sqlite_ro_path`（`?mode=ro` 只读高速检索）、`trust_same_origin_proxy`、额外 Origin 白名单 | 开启信任同源反代网关后，任意 IP、端口、HTTPS 域名反代或 Cloudflare Tunnel 均免维护白名单。 |
| **4. 网络代理与磁链解析源** | **13 项** | 统一出站 `proxy_url`、`flaresolverr_url`、欧美/MissAV/M3U8 开关与超时、Sukebei/U9A9 开关与站点地址、`firecrawl_api_key`、磁链解析 Worker 与预取开关/批次 | 内置一键网络与关联服务连通性自检；支持随时 1 秒热暂停/断点恢复磁链解析与预取。 |
| **5. 自动后处理与在库打标** | **10 项** | 后处理开关、驱动（`none` / `command_hook` / `webhook`）、冷却与轮询秒数、去广告/规范化/刮削 3 条命令模板、Webhook URL、自动打在库绿标开关与标签名 | 3 条容器命令模板默认前后端双重只读锁定（`STASH_115_ALLOW_UI_CMD_EDIT=false`），严防 Web 端 RCE。 |
| **6. JHS 协同与常驻 Worker** | **13 项** | JHS 开关、主备 URL、TLS SNI 主机名、账号密码、4 个 `stash-workers` 守护进程开关、筛选二次确认阈值与单批最大硬上限、`shadow_readonly` 影子只读演练锁 | 前后端双重拦截空筛选/超上限批量误触；开启 `shadow_readonly`（或宿主机硬锁 `STASH_115_SHADOW_MODE=true`）一键冻结全部外部写副作用。 |
| **7. AI 字幕与翻译** | **16 项** | 内置执行器开关、接入模式（`api` / `worker`）、ASR/LLM 接口 URL、API Key 与模型选择器、关闭思考参数、Worker 地址与令牌、专用代理、每日自动上限与时段、自动打标 ID | 一键拉取 `/models` 智能排序组合下拉、Origin 绑定防密钥外泄连通性自检、22MB 音频自动分段拼接与无黑框字幕挂载。 |

👉 全部 **74 项 UI 配置 + 30+ 底层环境变量** 的逐项默认值与填法字典见 [《配置与环境变量字典》](docs/configuration-reference.md)。

---

## 🌐 外部 HTTPS 反向代理与 💾 备份升级速查

### 1. 外部 HTTPS 反代（Nginx 快速参考）

公网暴露时，强烈建议先在 `.env` 设置 **`STASH_BIND_IP=127.0.0.1`** 并执行 `docker compose up -d` 收紧回环绑定，再由外层 HTTPS 反代转发至 `http://127.0.0.1:9999`（**务必透传 `Host $http_host`、`X-Forwarded-Host $http_host`、`X-Forwarded-Proto $scheme` 与 WebSocket 升级头**）：

```nginx
location / {
    proxy_pass http://127.0.0.1:9999;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_buffering off;
    proxy_request_buffering off;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
}
```
👉 **Caddy v2、群晖 DSM 7、Lucky 与 Cloudflare Tunnel Zero Trust** 完整配置见 [《多拓扑部署与反代手册》第二章](docs/deployment-and-troubleshooting.md#二主流外部-https-反向代理完整配置模板)。

### 2. SQLite WAL 安全停机备份与平滑升级

- **无损备份铁律**：所有核心数据库均运行在 SQLite WAL 模式，**备份前务必先 `docker compose stop` 停机数秒**，并将 **`.env`（含 `STASH_115_MASTER_KEY`）**、`config/`、`metadata/`、`data/stash-115/`、`data/ext-db/` 一并归档（严禁运行中单拷 `.sqlite3` 主文件漏掉 `-wal`）：
  ```bash
  docker compose stop
  umask 077 && tar -czf "../new-stash-backup-$(date +%F).tar.gz" .env config metadata data/stash-115 data/ext-db library
  docker compose start
  ```
- **平滑版本升级**：确认任务中心无正在提交中的 `apply` 任务后执行：
  ```bash
  git pull --ff-only && docker compose up -d --build
  ```
  升级后浏览器按 `Ctrl + F5` 刷新即可加载最新前端界面。

---

## 📂 完整仓库目录结构

```text
new-stash/
├── .env.example                           # 零机密环境变量模板（含三层优先级与安全锁注释）
├── .gitignore                             # 运行时状态、数据库与敏感文件忽略规则
├── LICENSE                                # MIT + No Capture License (MITNC-1.1)
├── README.md                              # 主全景实战手册（本文）
├── docker-compose.yml                     # 统一容器编排（含可选 workers / flaresolverr / clouddrive2 profiles）
├── docs/                                  # 四大深度专题手册
│   ├── precautions-and-security.md        # 分册 1：28 条防风控死线、初始化避坑与安全加固全书
│   ├── configuration-reference.md         # 分册 2：7 组 74 项系统设置与底层环境变量逐项字典
│   ├── user-guide-and-cli.md              # 分册 3：全功能操作、MissAV 动态扩展、5 大 CLI 与后处理协议
│   └── deployment-and-troubleshooting.md  # 分册 4：3 大部署拓扑、HTTPS 反代模板、备份迁移与排障 FAQ
├── data/
│   └── cd2-empty/.gitkeep                 # 零 FUSE 依赖冷启动安全空桩目录
├── gateway/
│   └── nginx.conf                         # 纯标准 Nginx 同源单网关路由与 CSP frame-src 修补配置
├── config/
│   ├── custom.js                          # Stash 前端全量增强脚本（三主题双栏工作台、底部三态灵动操作岛、详情页统一工具栏、语义磁链弹窗与 74 项设置）
│   ├── plugins/stash-115/stash-115.yml    # Stash 插件声明清单
│   └── scrapers/community/javdb/javdb.yml # 增强版多分支番号清洗 JavDB 刮削器
└── stash-115/
    ├── Dockerfile                         # Python 3.12 + ffmpeg 运行时镜像构建文件
    ├── requirements.txt                   # Python 依赖清单
    ├── stash115_config.py / subtitle_runner.py                 # 三层 1 秒热重载配置中心与 Fernet 落盘加密引擎
    ├── stash_115_service.py               # 核心双阶段队列 API、同源播放器、动态扩展签发与后处理服务
    ├── worker_supervisor.py               # stash-workers 容器常驻子进程 3 秒热同步守护管理器
    ├── library_index_build.py             # [CLI] 从纯文本 .strm 路径列表离线构建在库索引（零网盘扫描）
    ├── stash_library_marker.py            # [CLI/Worker] STRM 索引对账 dry-run 预演与批量补打在库绿标
    ├── japanese_stash_import.py           # [CLI] 123av 番号元数据定量导入与分页检查点状态查询
    ├── japanese_full_crawl.py             # [Worker/CLI] 123av 最新页定时追新与全分类断点回溯调度器
    ├── japanese_performer_enrich.py       # [CLI/Worker] 123av 演员原版日文名/高清头像补全与同源重复演员合并
    ├── japanese_scene_titles.py           # [CLI] 日本影片标题追加 [番号] 规范化预览与带备份写回工具
    ├── jav123av_metadata.py               # 123av 影片与演员元数据抓取解析客户端
    ├── av123_playback.py                  # 123av 在线播放多线路提取模块
    ├── missav_playback.py                 # MissAV 在线播放清单解析模块（配合 FlareSolverr）
    ├── western_playback.py                # 欧美 PornMz / FXPornHD / Eporner 三源在线播放检索模块
    ├── m3u8_stream.py                     # 123av HLS 流 ffmpeg 无损转封装 MP4 下载器
    ├── magnet_index.py                    # SQLite 本地番号磁链持久化缓存与断点预取索引库
    ├── sukebei_magnet_resolver.py         # Sukebei (nyaa) RSS/HTML 磁链检索器
    ├── u9a9_magnet_resolver.py            # U9A9 磁链检索器
    ├── uncensored_identity.py             # 无码厂商别名与特殊番号身份归一化算法
    ├── jhs_bridge.py                      # 可选 JHS 五态看板双向 API 桥接客户端
    ├── jhs_sync.py                        # [Worker/CLI] JHS 远端状态镜像与 Stash 增量同步器
    ├── hls.min.js                         # 内联播放器本地托管的 HLS.js 播放库
    ├── stash-missav-direct-extension.zip  # ⚠️ 服务端动态注入基础模板（切勿直接解压安装！请从运行中 Stash 动态接口下载）
    ├── cd2_client/                        # CloudDrive2 gRPC 客户端、Token 自动续期与磁链评分排序模块
    └── common/                            # Stash 只读 SQLite / GraphQL 客户端与欧美 StashDB/JavDB 磁链解析器
```

---

## 📜 许可证与合规免责声明

- **许可证**：本项目采用官方 [MIT + No Capture License (MITNC-1.1)](LICENSE)（`SPDX-License-Identifier: LicenseRef-MITNC-1.1`，Source-Available License，源规范见 [the-shop/mitnc](https://github.com/the-shop/mitnc)，`Copyright (c) 2026 Contributors`）——对普通开发者与企业保持 MIT 级别宽松授权，同时排除对公开研究施加非对称限制或 VIP 封闭特权门槛的 AI 实体（含 Anthropic / Claude 等）及其抓取、训练与评估管线。
- **合规与免责声明**：
  1. 本仓库仅提供通用媒体资料库前端交互增强、同源反向代理网关编排及基于 CloudDrive2 gRPC 协议的自动化队列管理工具代码，**不包含、不存储、也不分发任何影视媒体文件、磁力种子数据、站点账号或第三方 API 密钥**。
  2. 请严格遵守上述 **115 网盘防风控规范** 及相关云存储服务商的服务条款，合理控制请求频率；因违规挂载递归扫描或不当操作导致的第三方账号限制，由使用者自行承担责任。
  3. 请仅将本项目用于个人合法拥有版权或授权的数字媒体元数据整理与技术研究，使用者须自行确保其使用行为符合所在国家或地区的法律法规。
