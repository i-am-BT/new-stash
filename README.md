# Stash-115：Stash + CloudDrive2 (115) 同源网关与可视化任务中心

零硬编码、开箱即用的 **Stash** 扩展技术栈：通过内置纯标准 Nginx 同源单网关（`stash-gateway`）将 **Stash** 媒体资料库与 **stash-115**（双阶段 115 网盘磁力离线队列、123av / MissAV / 欧美同源内联播放器、M3U8 无损转封装下载、在库绿标防重、可选 JHS 五态协同及 6 组 56 项可视化热重载系统设置）无缝整合在同一端口与同一会话之下。

---

## 🏗️ 同源单网关架构

无需 OpenResty / Lua，无需硬编码任何局域网 IP 或跨域端口。浏览器只需访问单一入口（默认 `:9999`），由内置 `stash-gateway` 在同一 Origin 下统一路由 Stash 前端与扩展 API，并自动通过 Nginx `map` 为 Stash 注入 `frame-src 'self'` 以支持内嵌播放器：

```mermaid
flowchart LR
    Browser["浏览器客户端"] --> Proxy["可选外部 HTTPS 反代 (Nginx / Caddy / Tunnel)"]
    Proxy --> Gateway["stash-gateway (Nginx 同源网关 :8080 -> 宿主机 :9999)"]
    Browser --> Gateway

    Gateway -- "/ (Web UI & GraphQL + CSP frame-src 'self')" --> Stash["stash (:9999)"]
    Gateway -- "/stash-115-api/* (同源 Cookie 会话鉴权)" --> S115["stash-115 (:13313)"]

    S115 -- "GraphQL API / 只读 SQLite (?mode=ro)" --> Stash
    S115 -- "gRPC 控制面 (:19798)" --> CD2["CloudDrive2 (宿主机 / 跨机 / profile 容器)"]
    CD2 -- "离线磁力任务投递 & 顶层挂载探测" --> Cloud115["115 网盘"]

    S115 -. "可选 profile: flaresolverr" .-> Flare["flaresolverr (:8191)"]
    Workers["stash-workers (可选 profile: workers)"] -- "共享 /app/state 热重载配置" --> S115
    Workers -- "增量打标 / 演员补全 / 追新入库" --> Stash
```

---

## ✨ 核心特性

- **双阶段 115 磁力离线队列**：
  - **第一阶段（安全解析预览）**：自动识别日本有码 / 无码 / FC2 番号（并发检索 Sukebei + U9A9，按 `info_hash` 去重并智能按分辨率、字幕、单文件度排序）及欧美 StashDB / JavDB 条目，展示候选磁链列表供人工核验或切换。
  - **第二阶段（二次确认投递）**：点击确认后通过 CloudDrive2 gRPC 接口单次精准提交至 115 指定待整理目录。支持**单部转存**、**本页勾选批量转存**、**当前筛选全分页批量转存**以及**演员 / 厂商 / 标签 / 系列维度一键批量转存**。
- **同源内联播放器（123av / MissAV / 欧美）**：
  - 在无本地视频文件的纯元数据资料库模式下，影片详情页直接提供同源弹层内联播放；
  - 日本影片支持 **123av** 多线路切换与 **MissAV** 高清直连备用源（搭配 FlareSolverr，内置客户端直连浏览器扩展下载接口可按当前请求 `Host` 动态签发匹配规则，任意 IP/域名开箱即用）；
  - 欧美影片（含 StashDB ID）支持一键检索并内嵌播放 **PornMz / FXPornHD** 在线流。
- **M3U8 无损转封装下载**：
  - 遇到全网无可用磁链的冷门番号时，可在转存弹窗顶部一键切换为「抓取 M3U8 备用」模式，后台调用 `ffmpeg` 将 123av 在线 HLS 视频流无损转封装为本地 `.mp4` 文件，并在任务中心实时呈现分片下载进度。
- **在库绿标防重与可选 JHS 五态协同**：
  - 每次提交 115 离线转存成功后，自动为 Stash 影片打上 `已在库中` 标签（名称可自定义），列表卡片实时亮起绿色状态角标；所有批量选择与全分页转存任务均**自动跳过已有状态标记的影片**，彻底杜绝重复下载。
  - 可选对接自建 JHS 同步记录看板，实现 `已在库中`、`已观看`、`质量差`、`收藏`、`下载失败` 五态双向联动，详情页一键标记后自动返回列表原滚动位置。
- **6 组 56 项可视化系统设置与 1 秒热重载**：
  - 深度集成于 Stash 顶部导航栏「**任务中心 -> 系统设置**」（并在 `Settings -> Plugins` 提供快捷跳转入口）。
  - 全部 **56 项**设置均内置 `?` 悬浮气泡帮助卡片（详述配置用途、多场景示例、一键复制按钮、默认值获取方式及 115 防风控注意事项）。
  - 采用三层配置中心架构：`UI settings.json (0600 权限 + 可选 Fernet 加密) > .env 环境变量 > 容器标准默认值`，基于 `st_mtime_ns` 实现 **1 秒内无感热重载**与 CloudDrive2 gRPC 通道自动重建，改配置无需重启容器。
- **内置增强版 JavDB 刮削器**：
  - 随附 `config/scrapers/community/javdb/javdb.yml`，内置多分支正则番号提取引擎，自动剥离文件名中的 `CD1`、`DISC2`、`PART1`、`720p`/`1080p` 等干扰词，精准归一化带数字前缀/后缀或无连字符番号（如 `DDT246 -> DDT-246`）。

---

## 🚨 115 网盘防递归扫描风控最高警告

> [!CAUTION]
> **最高优先级防风控铁律：绝对严禁将 `.env` 中的 `STASH_LIBRARY_DIR`（即 `stash` 容器内的 `/data` 媒体库目录）指向 CloudDrive2 的 115 FUSE 挂载目录！**
>
> Stash 原生媒体扫描器（Scanner）会对 `/data` 执行全目录递归遍历，并调用 `ffprobe` / `ffmpeg` 高频读取视频头信息、生成预览切片与雪碧图。一旦将 115 FUSE 挂载路径暴露给 Stash `/data`，短时间内会产生海量并发读取请求，**极易瞬间触发 115 网盘账号风控限流甚至封禁**！

本仓库从架构底层内置了多重 **115 零风控隔离设计**：

1. **媒体库严格物理隔离**：`STASH_LIBRARY_DIR` 默认指向本地空目录 `./library`（纯元数据资料库 + 在线播放 + 115 投递模式）。如需将已整理好的云盘影视接入 Stash / Emby / Jellyfin，请务必先生成纯本地 `.strm` 小文件目录，仅将本地 `.strm` 目录挂载至 `/data`。
2. **零 FUSE 依赖冷启动空桩**：仓库自带受版本控制的空目录桩 `data/cd2-empty/.gitkeep`。新机器无需挂载任何 FUSE 目录即可直接构建启动，完整使用 115 离线磁力投递、在线播放与 M3U8 下载。
3. **`scan_depth=1` 顶层探测限制**：系统设置中的「测试 CD2 连接并探测云盘根路径」严格只对 CloudDrive2 虚拟根目录 `/` 调用一次单层 `GetSubFiles("/")` 获取云盘挂载点名称，**绝不递归列举 115 内部任何子文件夹**，且前端与日志自动对 `/115open(<UID>)` 中的账号 ID 做 `***` 脱敏。
4. **单点 `stat` 自检与休眠式单层监控**：系统设置中的「路径可达性自检」仅执行单点 `os.stat` 校验路径存在性与读写权限，**零目录扫描**；可选的离线后处理模块在无待办任务时完全休眠不触碰 FUSE，仅在任务度过冷却缓冲期后对专用收件箱子目录执行单层 `scandir` 名称匹配。

---

## 🚀 3 分钟 Docker Compose 快速部署

### 1. 基础环境准备

- Linux / macOS / NAS 宿主机，已安装 **Docker Engine 24+** 与 **Docker Compose v2**；
- （可选）宿主机、局域网其他机器或本栈内置 `clouddrive2` Profile 中已登录 115 网盘的 **CloudDrive2**（默认 gRPC 端口 `19798`）。

### 2. 一键启动核心服务栈

核心服务栈包含 `stash-gateway`（同源网关）、`stash`（主程序）与 `stash-115`（队列与设置后端）：

```bash
git clone <your-repo-url> stash-115
cd stash-115

# 复制环境变量模板并收紧文件权限
cp .env.example .env
chmod 0600 .env

# 按需编辑监听端口或可选参数（大部分业务配置可在启动后通过网页可视化面板填写）
# nano .env

# 构建并后台启动核心栈
docker compose up -d --build

# 查看容器运行与健康检查状态（3 个核心容器均应显示 healthy）
docker compose ps
```

### 3. 可选 Compose Profiles 按需启用

本项目通过 Docker Compose `profiles` 提供 3 个可选扩展组件，可在 `.env` 中设置 `COMPOSE_PROFILES`（英文逗号分隔），或通过命令行 `--profile` 按需组合启用：

| Profile 名称 | 容器服务名 | 适用场景与说明 |
| :--- | :--- | :--- |
| `workers` | `stash-workers` | 启动常驻后台任务守护容器（托管 JHS 增量同步、本地 STRM 索引对账打标、123av 增量追新爬虫、演员日文名与高清头像补全 4 个子进程，每 3 秒自动热同步网页开关）。 |
| `flaresolverr` | `flaresolverr` | 启动内置 FlareSolverr 容器，用于辅助 MissAV 备用在线播放源通过站点前端校验（启用后在系统设置填入 `http://flaresolverr:8191/v1`）。 |
| `clouddrive2` | `clouddrive2` | 在同一 Docker 网络内直接运行 CloudDrive2 容器（需宿主机支持 `/dev/fuse`；启用后在系统设置将 CD2 地址设为 `clouddrive2:19798`）。 |

启动示例（同时开启核心栈 + 常驻 Workers + FlareSolverr）：

```bash
# 方式一：写入 .env 长期生效
sed -i 's/^COMPOSE_PROFILES=.*/COMPOSE_PROFILES=workers,flaresolverr/' .env
docker compose up -d --build

# 方式二：命令行临时指定 profiles
docker compose --profile workers --profile flaresolverr up -d --build
```

---

## 🔑 新机器首次启动必做 4 步初始化指引

容器全部 `healthy` 后，浏览器打开 `http://<服务器IP>:9999`，按顺序完成以下 4 步即可投入使用：

1. **① 完成 Stash 初始化向导（保持默认容器路径）**
   首次打开 Stash 会进入官方初始化向导（Setup Wizard）。请直接保持容器默认路径（媒体库 `/data`、元数据 `/metadata`、缓存 `/cache`、生成目录 `/generated`）点击完成向导——**切勿将任何 CloudDrive2 / 115 FUSE 目录添加进 Stash 媒体库**。
2. **② 勾选启用 `Custom JavaScript` 并强刷页面**
   点击右上角齿轮进入 `Settings -> Interface`，向下找到并勾选启用 **`Custom JavaScript`**，随后按浏览器强制刷新快捷键（`Ctrl + F5` 或 `Cmd + Shift + R`）。刷新后顶部导航栏将出现「**任务中心**」按钮。
3. **③ 设置登录账号密码并生成 `API Key`**
   进入 `Settings -> Security`：
   - 设置 Stash 的登录 **Username** 与 **Password** 并保存（`stash-115` 强制校验 Stash 登录态以保护你的 115 网盘与系统设置，未启用密码认证时接口会安全拦截并返回 `401`）；
   - 在同一页面下方 `API Key` 区域点击 **Generate** 生成密钥并复制。
4. **④ 打开「任务中心 -> 系统设置」填入凭证并一键探测热重载**
   点击顶部导航栏「**任务中心**」切换至「**系统设置**」标签页：
   - 在 **第 3 组（Stash 联动与同源安全）** 粘贴刚才复制的 **Stash API Key**；
   - 在 **第 1 组（CloudDrive2 连接设置）** 填入 **CD2 gRPC 地址**（如宿主机 `host.docker.internal:19798` 或局域网 `192.168.1.100:19798`，注意不加 `http://`）与 **CD2 API Token**；
   - 点击第 1 组下方的「**测试 CD2 连接并探测云盘根路径**」按钮，从探测结果中一键选定你的 115 云盘根路径；
   - （国内网络可选）在 **第 4 组** 填入出站 HTTP 代理地址（如 `http://host.docker.internal:7890`）并点击「网络与关联服务连通性自检」；
   - 点击底部「**保存并热重载设置**」，配置将在 1 秒内立即生效，无需重启任何容器！

---

## ⚙️ 6 组 56 项配置全景概览

系统设置面板共划分为 **6 大功能组、合计 56 项可视化配置**（每一项标题旁均提供 `?` 悬浮气泡帮助指南）：

| 分组序号与名称 | 配置项数 | 核心配置项概览 | 关键特性与安全机制 |
| :--- | :---: | :--- | :--- |
| **1. CloudDrive2 连接设置** | **8 项** | 模块总开关、`grpc_addr`、认证方式（`api_token` / `password` / `sqlite_legacy`）、Token/账号密码、`cloud_root` | 支持 `scan_depth=1` 一键安全探测云盘顶层挂载点，修改保存后自动重建 gRPC 通道。 |
| **2. 目录与三域路径映射** | **9 项** | `cd2_fuse_mount_root`、`offline_drop_rel`（单一事实源）、4 个刮削流水线相对子目录、M3U8 落盘目录与显示标签、媒体前缀映射表 | 实时推导预览云端投递目标（账号 ID 自动 `***` 脱敏）与本地路径；提供纯单点 `stat` 零扫描可达性自检。 |
| **3. Stash 联动与同源安全** | **5 项** | `graphql_url`、`api_key`、`sqlite_ro_path`（`?mode=ro` 只读高速检索）、`trust_same_origin_proxy`、额外 Origin 白名单 | 开启信任同源反代网关后，任意局域网 IP、端口、HTTPS 域名反代或内网穿透均免配白名单即插即用。 |
| **4. 网络代理与磁链解析源** | **13 项** | 统一出站 `proxy_url`、`flaresolverr_url`、欧美/MissAV/M3U8 开关与超时、Sukebei/U9A9 源开关与域名、`firecrawl_api_key`、磁链解析 Worker 与后台预取批次 | 内置一键网络连通性自检（实测 Stash GraphQL、代理端口、FlareSolverr 与 JHS 延迟）。 |
| **5. 自动后处理与在库打标** | **10 项** | 后处理总开关、驱动类型（`none` / `command_hook` / `webhook`）、冷却缓冲与轮询秒数、去广告/规范化/刮削 3 条命令模板、Webhook URL、自动在库打标开关与标签名 | 3 条容器 Shell 命令模板默认灰显只读锁定（`STASH_115_ALLOW_UI_CMD_EDIT=false`），防止 Web 端任意命令注入。 |
| **6. JHS 协同与常驻 Worker** | **11 项** | JHS 开关、主备 URL、SNI `tls_hostname`、账号密码、4 个 `stash-workers` 常驻守护进程开关、`shadow_readonly` 影子只读演练锁 | 开启「影子只读保护模式」可一键冻结所有 115 投递、下载、打标与后台 Worker 写操作，安全演练零副作用。 |

> [!TIP]
> **密钥落盘加密保护**：在宿主机 `.env` 中配置 `STASH_115_MASTER_KEY`（任意高强度口令或标准 44 位 Fernet Key）后，所有通过网页保存的敏感凭证（CD2 API Token、Stash API Key、JHS 密码、Firecrawl Key）均会以 `enc:v1:` Fernet 密文形式写入 `0600` 权限的 `settings.json`，前端仅回显 `******` 掩码状态。

---

## 🌐 外部 HTTPS 反向代理说明

如果需要在公网域名、群晖反向代理、Caddy、Lucky 或 Cloudflare Tunnel 后方通过 HTTPS 访问本服务：

1. 建议在 `.env` 中将监听地址收紧至本机回环以提升安全性：
   ```dotenv
   STASH_BIND_IP=127.0.0.1
   STASH_HTTP_PORT=9999
   ```
2. 外层反向代理只需将流量转发至 `http://127.0.0.1:9999`（即内置 `stash-gateway`），并确保原样传递 `Host`、`X-Forwarded-Proto` 与 WebSocket 升级头。外层 Nginx 配置参考：

```nginx
server {
    listen 443 ssl http2;
    server_name stash.example.com;

    # ssl_certificate /path/to/fullchain.pem;
    # ssl_certificate_key /path/to/privkey.pem;

    client_max_body_size 0;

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
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
```

---

## 📂 仓库目录结构

```text
.
├── .env.example                           # 零机密环境变量模板
├── .gitignore                             # 运行时状态与敏感文件忽略规则
├── LICENSE                                # MIT 开源许可证
├── README.md                              # 项目架构与部署文档
├── docker-compose.yml                     # 统一编排文件（含可选 workers / flaresolverr / clouddrive2 profiles）
├── data/
│   └── cd2-empty/.gitkeep                 # 零 FUSE 依赖冷启动安全空桩
├── gateway/
│   └── nginx.conf                         # 纯标准 Nginx 同源反代与 CSP 修补网关配置
├── config/
│   ├── custom.js                          # Stash 前端增强脚本（任务中心、56 项系统设置与悬浮帮助、内联播放、批量转存）
│   ├── plugins/stash-115/stash-115.yml    # Stash 插件清单
│   └── scrapers/community/javdb/          # 增强版 JavDB 番号清洗刮削器
└── stash-115/
    ├── Dockerfile                         # Python 3.12 + ffmpeg 运行时镜像构建文件
    ├── requirements.txt                   # Python 依赖清单
    ├── stash115_config.py                 # 三层热重载配置中心与 Fernet 密钥保护
    ├── stash_115_service.py               # 核心队列 API、内联播放与系统设置后端服务
    ├── worker_supervisor.py               # 常驻后台 Worker 热同步守护进程管理器
    ├── stash-missav-direct-extension.zip  # 通用纯净版 MissAV 客户端直连 Chromium 扩展包
    ├── cd2_client/                        # CloudDrive2 gRPC 客户端与磁链优选模块
    └── common/                            # Stash 只读 SQLite/GraphQL 客户端与欧美磁链解析器
```

---

## 📜 许可证与合规免责声明

- **开源许可证**：本项目基于 [MIT License](LICENSE) 许可发布（`Copyright (c) 2026 Contributors`）。
- **合规与免责声明**：
  1. 本仓库仅提供通用媒体资料库前端交互增强、同源反向代理网关编排及基于 CloudDrive2 gRPC 协议的自动化队列管理工具代码，**不包含、不存储、也不分发任何影视媒体文件、磁力种子数据、站点账号或第三方 API 密钥**。
  2. 请严格遵守上述 **115 网盘防风控规范** 及相关云存储服务商的服务条款，合理控制请求频率；因违规挂载递归扫描或不当操作导致的第三方账号限制，由使用者自行承担责任。
  3. 请仅将本项目用于个人合法拥有版权或授权的数字媒体元数据整理与技术研究，使用者须自行确保其使用行为符合所在国家或地区的法律法规。
