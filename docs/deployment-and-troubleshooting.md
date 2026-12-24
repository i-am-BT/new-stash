# 多场景部署拓扑、HTTPS 反代模板、备份迁移与故障排查 FAQ

📚 **文档导航**：[🏠 主 README 全景手册](../README.md) ｜ [🚨 防风控与安全全书](./precautions-and-security.md) ｜ [⚙️ 56 项配置与环境变量字典](./configuration-reference.md) ｜ [📖 全功能操作与 CLI 手册](./user-guide-and-cli.md) ｜ **🚀 多拓扑部署、反代与排障 FAQ（本文）**

---

本文档提供 **3 种典型硬件/网络环境的完整 Docker Compose 部署步骤**（涵盖同机宿主机 CD2、同栈内置 `clouddrive2` Profile 容器初始化与跨机 NAS 分离部署）、**4 类主流外部 HTTPS 反向代理开箱即用配置模板**、**SQLite WAL 安全备份与跨机迁移标准流程（SOP）**，以及 **16 个按症状速查的高频故障排查 FAQ**。

## 目录

- [一、三种典型部署拓扑实战](#一三种典型部署拓扑实战)
  - [1.1 拓扑 A（最简推荐）：宿主机已有 CloudDrive2 + 核心服务栈](#11-拓扑-a最简推荐宿主机已有-clouddrive2--核心服务栈)
  - [1.2 拓扑 B（全容器一体化）：启用内置 `clouddrive2` Profile（含 `19798` 端口初始化与 `rshared` 挂载）](#12-拓扑-b全容器一体化启用内置-clouddrive2-profile含-19798-端口初始化与-rshared-挂载)
  - [1.3 拓扑 C（计算与存储分离）：跨机 / 家庭多 NAS 分离部署](#13-拓扑-c计算与存储分离跨机--家庭多-nas-分离部署)
- [二、主流外部 HTTPS 反向代理完整配置模板](#二主流外部-https-反向代理完整配置模板)
  - [2.1 前置安全收紧基线（必做）](#21-前置安全收紧基线必做)
  - [2.2 Nginx 完整 HTTPS + WebSocket 反代配置](#22-nginx-完整-https--websocket-反代配置)
  - [2.3 Caddy v2 自动签发证书极简配置](#23-caddy-v2-自动签发证书极简配置)
  - [2.4 群晖 DSM 7 反向代理面板 & Lucky 反代要点](#24-群晖-dsm-7-反向代理面板--lucky-反代要点)
  - [2.5 Cloudflare Tunnel（Zero Trust）无公网 IP 穿透配置](#25-cloudflare-tunnelzero-trust无公网-ip-穿透配置)
- [三、无损备份、跨机迁移与版本升级标准操作流程（SOP）](#三无损备份跨机迁移与版本升级标准操作流程sop)
  - [3.1 核心持久化目录分级备份清单](#31-核心持久化目录分级备份清单)
  - [3.2 停机一致性备份标准命令（SQLite WAL 铁律）](#32-停机一致性备份标准命令sqlite-wal-铁律)
  - [3.3 跨机无损迁移 5 步 SOP（配合影子只读演练锁）](#33-跨机无损迁移-5-步-sop配合影子只读演练锁)
  - [3.4 日常平滑版本升级 SOP](#34-日常平滑版本升级-sop)
- [四、按症状速查：16+ 高频问题故障排查 FAQ](#四按症状速查16-高频问题故障排查-faq)

---

## 一、三种典型部署拓扑实战

> [!CAUTION]
> **任何拓扑下均不可逾越的防风控铁律**：无论采用哪种部署架构，`.env` 中的 `STASH_LIBRARY_DIR`（`stash` 容器 `/data`）**必须始终指向本地空目录 `./library` 或纯本地磁盘上的 `.strm` 目录，绝对严禁指向 115 / CloudDrive2 FUSE 挂载路径**！

### 1.1 拓扑 A（最简推荐）：宿主机已有 CloudDrive2 + 核心服务栈

适用场景：你的 Linux / macOS / 飞牛 fnOS / 群晖 / Unraid 宿主机上**已经运行着 CloudDrive2**（无论二进制直装还是其他 Compose 栈映射了宿主机 `:19798` 端口）。

```mermaid
flowchart LR
    User["浏览器 :9999"] --> GW["stash-gateway (:8080)"]
    GW --> Stash["stash (:9999)"]
    GW --> S115["stash-115 (:13313)"]
    S115 -- "host.docker.internal:19798 (gRPC)" --> HostCD2["宿主机已有 CloudDrive2 (:19798)"]
    S115 -. "http://host.docker.internal:7890 (可选代理)" .-> HostProxy["宿主机代理 (已开 Allow LAN)"]
```

#### 部署实操命令

```bash
# 1. 克隆仓库并创建 0600 权限的 .env
git clone https://github.com/i-am-BT/new-stash.git
cd new-stash
cp .env.example .env
chmod 0600 .env

# 2. （可选）如果需要后台自动爬 123av 新片、自动补全演员日文名/头像，启用 workers Profile
# 若机器内存 >= 4GB 且需要 MissAV 备用播放源，可同时加上 flaresolverr：COMPOSE_PROFILES=workers,flaresolverr
sed -i 's/^COMPOSE_PROFILES=.*/COMPOSE_PROFILES=workers/' .env

# 3. 构建并启动服务栈
docker compose up -d --build
docker compose ps
```

- **系统设置关键填法**（打开 `http://<服务器IP>:9999` 完成初始化后进入「任务中心 -> 系统设置」）：
  - **CD2 gRPC 地址**：`host.docker.internal:19798`（不加 `http://`）
  - **CD2 API Token**：填入宿主机 CD2 Web 后台生成的 API Token，点击「测试 CD2 连接并探测云盘根路径」一键选定 `cloud_root`
  - **统一出站代理**（国内网络可选）：若代理跑在宿主机，确保代理开启 `Allow LAN` 后填入 `http://host.docker.internal:7890`
  - **FUSE 目录说明**：若不开启第 5 组「自动后处理」，`.env` 保持默认 `CD2_FUSE_HOST_DIR=./data/cd2-empty` 即可（**零 FUSE 依赖**）；若未来需要开启本地自动后处理，再将 `.env` 的 `CD2_FUSE_HOST_DIR` 改为宿主机 CD2 的 FUSE 挂载根目录并执行 `docker compose up -d`。

---

### 1.2 拓扑 B（全容器一体化）：启用内置 `clouddrive2` Profile（含 `19798` 端口初始化与 `rshared` 挂载）

适用场景：全新干净的 Linux 服务器，宿主机尚未安装 CloudDrive2，希望用本仓库一套 `docker-compose.yml` 同时托管 `stash-gateway` + `stash` + `stash-115` + `clouddrive2`（要求 Linux 宿主机具备 `/dev/fuse` 设备权限）。

> [!IMPORTANT]
> **内置 `clouddrive2` Profile 两大关键细节**：
> 1. `docker-compose.yml` 出于安全默认**未向宿主机暴露 `clouddrive2` 的 `19798` 端口**（防止公网裸奔）；首次初始化扫码登录 115 与创建 API Token 时，需创建 `docker-compose.override.yml` 将端口安全绑定在 `127.0.0.1:19798:19798`。
> 2. `clouddrive2` 容器挂载卷要求 `:shared` 传播属性，因此需创建独立共享目录 `./data/cd2-shared`（勿混用冷启动空桩 `./data/cd2-empty`）并在 Linux 宿主机设置 `mount --make-rshared`。

#### 完整部署与首次初始化步骤

```bash
# 1. 克隆仓库并初始化 .env
git clone https://github.com/i-am-BT/new-stash.git
cd new-stash
cp .env.example .env
chmod 0600 .env

# 2. 创建独立 FUSE 共享挂载点并开启 Linux rshared 传播属性（避免报 "is not a shared mount"）
mkdir -p ./data/cd2-shared
sudo mount --bind ./data/cd2-shared ./data/cd2-shared
sudo mount --make-rshared ./data/cd2-shared

# 3. 更新 .env 启用 clouddrive2（可按需加 workers）并指向共享目录与容器内网服务名
sed -i 's|^COMPOSE_PROFILES=.*|COMPOSE_PROFILES=clouddrive2,workers|' .env
sed -i 's|^CD2_GRPC_ADDR=.*|CD2_GRPC_ADDR=clouddrive2:19798|' .env
sed -i 's|^CD2_FUSE_HOST_DIR=.*|CD2_FUSE_HOST_DIR=./data/cd2-shared|' .env

# 4. 创建 docker-compose.override.yml 仅向宿主机本机回环暴露 19798 管理口
cat > docker-compose.override.yml <<'EOF'
services:
  clouddrive2:
    ports:
      - "127.0.0.1:19798:19798"
EOF

# 5. 启动全栈容器
docker compose up -d --build
```

- **如何安全打开内置 CD2 `:19798` 网页初始化 115 与 API Token**：
  - 若你在宿主机桌面本地操作：浏览器直接访问 `http://127.0.0.1:19798`；
  - 若这是远程服务器 / 无桌面 NAS：在你的个人电脑终端建立一条 SSH 本地端口转发隧道：
    ```bash
    ssh -L 19798:127.0.0.1:19798 root@<你的服务器IP>
    ```
    随后在你个人电脑浏览器打开 `http://127.0.0.1:19798` ➔ 注册/登录 CD2 管理员账号 ➔ 扫码挂载 115 网盘 ➔ 在 CD2 右上角设置中生成 **API Token**。
- **回到 Stash 系统设置完成对接**：
  - 在「任务中心 -> 系统设置 -> 第 1 组」确认 **CD2 gRPC 地址** 为 `clouddrive2:19798`（走 `stash-net` 容器内网高速直连），粘贴刚才生成的 **CD2 API Token**，点击「测试 CD2 连接并探测云盘根路径」一键选定 115 根路径并保存！
- **（可选）宿主机重启后自动保持 `rshared` 挂载**：如果开启了第 5 组本地 FUSE 后处理，可在宿主机 `/etc/rc.local` 或 systemd 启动前脚本中加入 `mount --bind /path/to/new-stash/data/cd2-shared /path/to/new-stash/data/cd2-shared && mount --make-rshared /path/to/new-stash/data/cd2-shared`（若不开启自动后处理，甚至无需关心 FUSE 目录传播）。

---

### 1.3 拓扑 C（计算与存储分离）：跨机 / 家庭多 NAS 分离部署

适用场景：家庭局域网内有分工明确的多台设备，例如：
- **应用服务器 / 小主机（`192.168.1.50`）**：运行 `new-stash` Docker 栈；
- **主力存储 NAS（`192.168.1.100`）**：运行 CloudDrive2（`:19798` 已对局域网放行）；
- **旁路由 / 软路由（`192.168.1.2`）**：运行 HTTP 出站代理（`:7890` 已开启局域网监听）。

```mermaid
flowchart LR
    HostA["应用小主机 192.168.1.50 (运行 new-stash 核心栈)"] -- "gRPC 192.168.1.100:19798" --> NAS["存储 NAS 192.168.1.100 (CloudDrive2)"]
    HostA -- "HTTP 代理 192.168.1.2:7890" --> Router["旁路由 192.168.1.2 (Clash/Mihomo)"]
    HostA -. "可选 Webhook POST" .-> Scraper["NAS 上的整理服务 :9000"]
```

- **跨机配置要点（全程零 NFS/SMB 挂载即可跑通）**：
  1. 应用主机 `.env` 保持 `CD2_FUSE_HOST_DIR=./data/cd2-empty` 不动，直接 `docker compose up -d --build` 启动；
  2. 在网页「系统设置」中填写：
     - 第 1 组 **CD2 gRPC 地址**：`192.168.1.100:19798`
     - 第 1 组 **CD2 认证方式**：`API Token`（跨机模式严禁选 `sqlite_legacy`）
     - 第 3 组 **Stash GraphQL 内部地址**：保持同栈容器名 `http://stash:9999/graphql`（若连 Stash 主程序也拆在另一台机器上，则填远端 `http://192.168.1.x:9999/graphql` 并将 `#20 sqlite_ro_path` 留空自动回退 GraphQL）
     - 第 4 组 **统一出站代理**：`http://192.168.1.2:7890`
     - 第 5 组 **自动后处理**（若需跨机触发存储 NAS 上的刮削器）：选择 **`HTTP Webhook 回调 (webhook)`**，将 `Webhook 回调 URL` 指向存储 NAS 上的接收端（注：若无需本地 FUSE 检测直接由 NAS 自监控收件箱，保持第 5 组关闭即可）。

---

## 二、主流外部 HTTPS 反向代理完整配置模板

### 2.1 前置安全收紧基线（必做）

当在外层接入 HTTPS 反向代理或内网穿透对外提供服务时：
1. 编辑宿主机 `.env`，将 `stash-gateway` 收紧为**仅监听本机回环地址**（防止任何人绕过外层 HTTPS 反代直接通过 `http://<公网IP>:9999` 访问）：
   ```dotenv
   STASH_BIND_IP=127.0.0.1
   STASH_HTTP_PORT=9999
   ```
   修改后执行 `docker compose up -d` 重建网关端口绑定。
2. 确认「系统设置 -> 第 3 组 -> **信任同源反代网关 (`stash.trust_same_origin_proxy`)**」保持勾选开启（默认开启）。
3. **切记**：从局域网 HTTP 切换到 HTTPS 新域名访问后，若使用 MissAV 播放源，请务必在新的 `https://stash.example.com` 域名下**重新下载一次 MissAV 客户端直连扩展覆盖并刷新浏览器扩展**！

---

### 2.2 Nginx 完整 HTTPS + WebSocket 反代配置

> **关键检查项**：`Host $http_host`、`X-Forwarded-Host $http_host` 与 `X-Forwarded-Proto $scheme` 三个头缺一不可，漏传会导致保存设置报 `403 origin denied` 及动态扩展签发协议错配！

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name stash.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name stash.example.com;

    ssl_certificate     /etc/nginx/ssl/stash.example.com/fullchain.pem;
    ssl_certificate_key /etc/nginx/ssl/stash.example.com/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;

    # 允许上传大体积演员/封面图片及长请求体
    client_max_body_size 0;

    location / {
        proxy_pass http://127.0.0.1:9999;
        proxy_http_version 1.1;

        # 同源 CSRF/Origin 校验与动态扩展签发必传头部
        proxy_set_header Host $http_host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Host $http_host;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Stash 任务日志流 WebSocket 支持
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

        proxy_redirect off;
        proxy_buffering off;
        proxy_request_buffering off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
```

---

### 2.3 Caddy v2 自动签发证书极简配置

Caddy v2 的 `reverse_proxy` 默认已原生自动传递 `Host`、`X-Forwarded-For`、`X-Forwarded-Proto`、`X-Forwarded-Host` 并自动处理 WebSocket 升级，配置极度简洁：

```caddyfile
stash.example.com {
    encode zstd gzip

    reverse_proxy 127.0.0.1:9999 {
        flush_interval -1
        transport http {
            read_timeout 1h
            write_timeout 1h
        }
    }
}
```

---

### 2.4 群晖 DSM 7 反向代理面板 & Lucky 反代要点

- **群晖 DSM 7（控制面板 -> 登录门户 -> 高级 -> 反向代理服务器）**：
  1. **来源**：协议 `HTTPS`，主机名 `stash.example.com`，端口 `443`（或自定义非标 HTTPS 端口如 `8443`），勾选启用 `HSTS`（可选）；
  2. **目的地**：协议 `HTTP`，主机名 `127.0.0.1`（同机 Docker）或 `192.168.1.50`（局域网其他机器），端口 `9999`；
  3. **自定义标题（必做！）**：切换到「自定义标题」选项卡 ➔ 点击「新增」下拉箭头 ➔ 点击 **「WebSocket」**（自动生成 `Upgrade: $http_upgrade` 与 `Connection: $connection_upgrade`）➔ 保存即可（DSM 7 默认已自动附带 `Host` 与 `X-Forwarded-Proto`）。
- **Lucky（Web 服务 -> 反向代理子规则）**：
  1. 前端域名填写 `stash.example.com`，后端地址填写 `http://127.0.0.1:9999`；
  2. Lucky 默认已开启 WebSocket 透传并自动注入标准 `Host`、`X-Forwarded-Proto`、`X-Forwarded-Host` 头，保持默认反代参数开关即可完美工作（切勿在自定义头里强行把 `Host` 改写死成内网 IP）。

---

### 2.5 Cloudflare Tunnel（Zero Trust）无公网 IP 穿透配置

适合家庭宽带无公网 IPv4 / 80 / 443 端口的场景：
1. 在 Cloudflare Zero Trust 控制台 `Networks -> Tunnels` 创建 Tunnel 并添加 **Public Hostname**：
   - **Subdomain + Domain**：如 `stash.example.com`
   - **Service Type**：`HTTP`
   - **URL**：若 `cloudflared` 跑在宿主机填 `127.0.0.1:9999`；若 `cloudflared` 容器加入了同一个 `stash-net` 网络填 `stash-gateway:8080`。
2. `cloudflared` 会自动注入 `X-Forwarded-Host: stash.example.com` 与 `X-Forwarded-Proto: https`，配合本系统默认开启的 `trust_same_origin_proxy`，**零白名单配置直接可用**；且在线播放流走浏览器直连源站 CDN，不经过 Cloudflare Tunnel，绝不违反 Cloudflare 视频流中转条款！
3. **强烈推荐叠加防护**：在同一控制台的 `Access -> Applications` 为 `stash.example.com` 创建一条 Self-hosted 保护策略（例如仅限你本人邮箱接收一次性 PIN 码登录），将所有未授权扫描挡在 Cloudflare 边缘节点之外。

---

## 三、无损备份、跨机迁移与版本升级标准操作流程（SOP）

### 3.1 核心持久化目录分级备份清单

| 路径 | 备份重要度 | 包含的核心数据与漏备份后果 |
| :--- | :---: | :--- |
| **`.env`** | 🔴 **必备份（机密）** | 包含端口/卷路径以及至关重要的 **`STASH_115_MASTER_KEY`**！若启用了主密钥加密却丢了 `.env`，将无法解密 `settings.json` 中的 5 项 API Token/密码。 |
| **`./data/stash-115/`** | 🔴 **必备份（核心）** | 包含 `settings.json`（全部 56 项可视化配置）与 `queue.sqlite3`（已抓取缓存的所有番号磁链索引、转存历史任务、播放缓存与变更审计日志）。 |
| **`./metadata/`** | 🔴 **必备份（核心）** | 包含 Stash 主数据库 `stash-go.sqlite`（所有已导入的影片元数据、演员、厂商、系列及「已在库中」/ JHS 标签关系）。 |
| **`./config/`** | 🔴 **必备份（核心）** | 包含 Stash 主配置文件 `config.yml`（登录账号哈希、API Key）、`custom.js` 与内置 `javdb.yml` 刮削器。 |
| **`./data/ext-db/`** | 🟡 **强烈建议备份** | 包含 123av 爬虫检查点 `stash-japanese/`、演员补全进度库、在库打标状态 `stash-library/`、JHS 增量游标及你放入的可选欧美离线索引库。备份后无需重新回溯爬取。 |
| **`./library/`** & **`./data/downloads/m3u8/`** | 🟢 **按需备份** | 你放入的本地 `.strm` 文件以及通过「抓取 M3U8 备用」下载到本地的 `.mp4` 视频文件。 |
| `./cache/` & `./generated/` | ⚪ **可跳过** | Stash 运行时临时缓存与生成图，体积较大时可按需舍弃重建。 |

### 3.2 停机一致性备份标准命令（SQLite WAL 铁律）

> [!WARNING]
> 本项目全部 SQLite 数据库均运行在 **WAL（Write-Ahead Logging）** 模式。**绝对禁止**在容器不停机写入期间仅拷贝单个 `.sqlite` / `.sqlite3` 主文件而丢掉 `-wal` 文件！请务必按下方命令先执行 `docker compose stop` 优雅停机数秒钟完成归档。

```bash
cd /path/to/new-stash

# 1. 优雅停止容器，确保所有 SQLite WAL 事务完整落盘刷写
docker compose stop

# 2. 收紧默认掩码为 077，将核心状态与 .env 打包为 0600 权限的压缩归档
umask 077
BACKUP_FILE="../new-stash-backup-$(date +%Y%m%d-%H%M%S).tar.gz"
tar -czf "${BACKUP_FILE}" \
  .env \
  config \
  metadata \
  data/stash-115 \
  data/ext-db \
  library

# 3. 立即恢复服务启动（全程停机通常仅需 5~15 秒）
docker compose start
ls -lh "${BACKUP_FILE}"
```

### 3.3 跨机无损迁移 5 步 SOP（配合影子只读演练锁）

1. **旧机一致性打包**：在旧服务器按 3.2 节停机打包生成 `new-stash-backup-*.tar.gz`，通过 `scp` / `rsync` 传至新服务器；
2. **新机拉取代码并解压还原**：
   ```bash
   git clone https://github.com/i-am-BT/new-stash.git
   cd new-stash
   tar -xzf /path/to/new-stash-backup-*.tar.gz
   chmod 0600 .env
   ```
3. **核对宿主机差异并加装影子只读硬锁启动**：检查 `.env` 中的宿主机挂载目录（如 `CD2_FUSE_HOST_DIR`、`M3U8_OUTPUT_DIR`）在新机是否有效；若想先零风险演练，可临时用只读演练模式拉起：
   ```bash
   STASH_115_SHADOW_MODE=true docker compose up -d --build
   ```
4. **网页端三项自检验证**：打开新机 Stash 网页进入「任务中心 -> 系统设置」，根据新机网络微调 CD2 地址或代理地址后，依次点击 **「测试 CD2 连接并探测云盘根路径」**、**「路径可达性自检」** 与 **「网络与关联服务连通性自检」**，并试打开一部影片点「转存到 115」确认第一阶段磁链预览与在线播放一切正常；
5. **解除只读锁正式切换上线**：确认无误后停止旧机容器，在新机执行正常启动命令解除硬锁（并确认网页第 6 组 `影子只读保护模式` 未勾选）：
   ```bash
   docker compose up -d
   ```

### 3.4 日常平滑版本升级 SOP

```bash
cd /path/to/new-stash

# 1. 打开网页「任务中心 -> 任务监控」确认当前无正在执行中的 apply 转存任务，然后拉取最新代码
git pull --ff-only

# 2. 重新构建 stash-115 镜像并平滑滚动更新容器（settings.json 与数据库自动无损保留）
docker compose up -d --build

# 3. 清理悬空旧构建镜像（可选）
docker image prune -f
```
升级完成后，在浏览器对 Stash 页面按一次 **`Ctrl + F5`**（macOS 按 `Cmd + Shift + R`）即可立即加载最新前端 `custom.js`。

---

## 四、按症状速查：16+ 高频问题故障排查 FAQ

### Q1：部署启动后打开 Stash 页面，看不到顶部「任务中心」、分类看板和「转存到 115」按钮？
- **排查原因 1（占 90%）**：尚未开启 Stash 自定义脚本开关。进入右上角齿轮 `Settings -> Interface` ➔ 向下勾选 **`Custom JavaScript`** ➔ 按 `Ctrl + F5` 强制刷新页面。
- **排查原因 2**：绕过了 `stash-gateway` 直连了内部 `stash` 容器。请确保访问的是 `docker-compose.yml` 中 `stash-gateway` 映射的端口（默认 `:9999`），验证 `http://<你的地址>/stash-115-api/api/health` 应返回 `{"ok":true,...}`。

### Q2：点击「任务中心」或保存系统设置弹窗报错 `HTTP 401 (stash login required)`？
- **原因与解决**：全新 Stash 未设置登录密码时浏览器不发认证 Cookie，被 `stash-115` 安全拦截。前往 Stash `Settings -> Security` 设置 **Username** 与 **Password** 保存，重新登录后即刻恢复正常。

### Q3：保存系统设置或创建转存任务报错 `HTTP 403 (origin denied)`？
- **原因与解决**：防 CSRF 同源校验拦截。
  1. 检查第 3 组 `信任同源反代网关 (stash.trust_same_origin_proxy)` 是否被误关（请保持开启）；
  2. 若外层架设了 Nginx / Caddy / 群晖反代，对照本文 [第 2.2 节模板](#22-nginx-完整-https--websocket-反代配置) 确认外层反代完整传递了 `proxy_set_header Host $http_host;`、`X-Forwarded-Host $http_host;` 与 `X-Forwarded-Proto $scheme;`。

### Q4：访问网关页面报 `502 Bad Gateway`？
- **原因与解决**：上游 `stash` 或 `stash-115` 容器尚未完成启动初始化或异常退出。在宿主机执行 `docker compose ps` 和 `docker compose logs --tail=80 stash stash-115` 查看具体容器状态（`stash` 首次初始化数据库约需 10~20 秒通过健康检查）。

### Q5：点击「测试 CD2 连接并探测云盘根路径」报错连接失败或 `UNAUTHENTICATED`？
- **逐项核对**：
  1. **前缀错误**：`CD2 gRPC 地址` **绝对不能带 `http://`**（正确：`host.docker.internal:19798` 或 `192.168.1.100:19798`）；
  2. **`127.0.0.1` 误区**：容器内填 `127.0.0.1:19798` 连的是 `stash-115` 自己！宿主机 CD2 请填 `host.docker.internal:19798`，内置 Profile 容器请填 `clouddrive2:19798`；
  3. **Token 格式错误**：粘贴 `CD2 API Token` 时不要在前面手加 `Bearer `，也不要首尾混入换行空格；若选密码模式，`CD2 用户名` 填的是登录 `:19798` 网页的账号而非 115 手机号；
  4. **防火墙拦截**：跨机或宿主机开启了 `ufw` / `firewalld` 时，确保已放行 Docker 网桥或局域网对 `19798/tcp` 的访问。

### Q6：第 4 组「网络与关联服务连通性自检」提示代理不可达（但宿主机 Clash 明明开着）？
- **原因与解决**：
  1. 代理地址不能填 `http://127.0.0.1:7890`，必须填 `http://host.docker.internal:7890`（或宿主机真实局域网 IP 如 `http://192.168.1.50:7890`），且开头必带 `http://`；
  2. 宿主机上的 Clash / Mihomo / v2rayN **必须勾选开启「允许局域网连接 (`Allow LAN`)」**（使代理监听 `0.0.0.0:7890` 而非仅 `127.0.0.1:7890`），并确认宿主机系统防火墙未拦截来自 `docker0` / `br-*` 虚拟网卡的 `7890` 端口入站连接。

### Q7：点击 MissAV 播放提示 `MissAV 客户端直连失败`（或换了 HTTPS 域名后突然不能播了）？
- **原因与解决**：
  1. 检查是否误从 GitHub 源码树直接解压安装了静态模板 ZIP（静态模板无你服务器的发起域权限！）；
  2. **必须用当前实际看片的浏览器与当前网址**，访问 `<当前Stash地址>/stash-115-api/av123/missav-direct-extension.zip` 下载动态注入了当前域名权限的扩展包，解压覆盖后在 `chrome://extensions/` 点击 **🔄 刷新**，再刷新 Stash 页面（详见 [扩展安装完整指南](./user-guide-and-cli.md#33-missav-客户端直连浏览器扩展安装与换域名重载完整指南)）；
  3. 确保未使用裸 IPv6 地址访问（请用域名或 IPv4），且移动端无扩展支持的浏览器请直接使用免扩展的 **`123av` 主播放源**。

### Q8：为什么日本影片播放器顶部只有 `123av`，根本没有显示 `MissAV` 切换按钮？
- **原因与解决**：查看 `stash115_config.py` `get_ui_bootstrap()` 可知，`missav_enabled` 要求第 4 组 **`启用 MissAV 在线播放` 已勾选，且 `FlareSolverr 地址` 非空** 才会激活。启用 `--profile flaresolverr` 并在第 4 组填入 `http://flaresolverr:8191/v1` 保存后刷新网页即可出现。

### Q9：点击「转存到 115」后，任务一直停留在 `后台补全`（`index_pending`）不进入可转存状态？
- **排查步骤**：
  1. 检查系统设置第 4 组 **`启用后台磁链解析 Worker` (`sources.magnet_worker_enabled`)** 是否处于勾选开启状态；
  2. 打开「任务中心 -> 任务监控 -> 磁链全量索引」卡片，查看 `最近错误` 列表：若报超时或连接重置，说明国内环境访问 `sukebei.nyaa.si` / `u9a9.com` 受阻，请在第 4 组配置可用的 `统一出站代理` 并点击「重试失败」。

### Q10：日本番号都能秒出磁链，为什么点某些欧美（StashDB）影片转存提示 `StashDB 本地索引未挂载或尚未收录该记录`？
- **原因与说明**：这是预期解耦设计。纯 StashDB 标识（不含 `javdb.com/v/` 链接）的欧美条目磁链检索依赖挂载可选的外部离线索引库 `./data/ext-db/stashbox-western-index/index.sqlite3` 提取兼容检索码；新机器未放置该离线库时会给出此友好提示。**欧美在线播放功能完全不依赖该离线库**，点击详情页「播放 / 欧美在线」可直接按片名搜索 PornMz / FXPornHD / Eporner 在线观看。

### Q11：磁链已成功提交到 115 网盘，为什么 Stash 列表封面上没有自动打上「已在库中」绿标？
- **排查步骤**：
  1. **最常见原因**：系统设置第 3 组的 **`Stash API Key`** 未填写，或在 Stash 安全页重置过 API Key 后忘记同步更新到第 3 组！后台异步打标线程无浏览器 Cookie，必须凭有效 `Stash API Key` 写回标签；
  2. 检查第 5 组 `转存成功后自动打在库标签` 是否保持勾选；
  3. 检查 Stash「标签 (Tags)」管理中是否人为创建了两个仅大小写不同的同名 `已在库中` 标签导致 `ambiguous library tag` 冲突。

### Q12：为什么我修改了宿主机 `.env` 文件里的参数并 `docker compose restart`，网页设置里还是老配置？
- **原因与解决**：遵循 **`Tier 1 (settings.json) > Tier 2 (.env) > Tier 3 (默认值)`** 法则。只要你在网页点过一次「保存配置并热重载」，全部 56 项 UI 配置即以 `./data/stash-115/settings.json` 为准。请直接在网页「系统设置」里修改并点击保存（1 秒热生效，根本不需要改 `.env` 也不需要重启容器）！

### Q13：点击确认转存或打标签时提示 `409 当前处于影子灰度只读模式`（或网页只读开关灰显无法取消）？
- **原因与解决**：
  - 若复选框可点击：前往「系统设置 -> 第 6 组末尾」，取消勾选 **`影子只读保护模式 (shadow_readonly)`** 并点击保存；
  - 若复选框呈灰色禁用态（`disabled`）：说明宿主机 `.env` 或启动命令中注入了环境变量硬锁 `STASH_115_SHADOW_MODE=true`（或 `STASH_115_DB_READONLY=true`），将其移除或改为 `false` 后执行 `docker compose up -d` 即可解除。

### Q14：为什么重启容器后，之前正在提交中的批量转存任务变成了 `failed`（提示 `服务重启，实际转存已中断；请核对 115 后重新确认`）？
- **原因与解决**：这是 `recover_jobs()` 内置的**防重复投递安全保护**（第一阶段预览任务重启会自动无感续跑，而第二阶段正在调 115 接口的 `apply` 任务被进程重启打断时绝不盲目自动重放）。先去 115 离线列表看一眼最后一部是否已入队，随后在任务中心点开该任务点击 **「重试失败」** 即可继续提交剩余未成功的影片。

### Q15：启用内置 `--profile clouddrive2` 时容器启动报 `is not a shared mount`，或无法打开 `:19798` 网页？
- **原因与解决**：完整对照本文 [第 1.2 节拓扑 B 步骤](#12-拓扑-b全容器一体化启用内置-clouddrive2-profile含-19798-端口初始化与-rshared-挂载)：① 先对宿主机独立目录 `./data/cd2-shared` 执行 `sudo mount --bind` 与 `sudo mount --make-rshared`；② 创建 `docker-compose.override.yml` 映射 `127.0.0.1:19798:19798`（远程机器通过 `ssh -L 19798:127.0.0.1:19798` 访问完成首次扫码与生成 Token）。

### Q16：在网页第 6 组勾选了 `123av 增量爬虫` 等常驻 Worker，为什么后台没有任何爬取动静？
- **排查步骤**：
  1. 确认宿主机已启用 `workers` Profile：执行 `docker compose ps` 检查是否存在运行中的 **`stash-workers`** 容器！若没有，在 `.env` 设置 `COMPOSE_PROFILES=workers` 并执行 `docker compose up -d`；
  2. 确认第 3 组已填好有效的 **`Stash API Key`**，且第 6 组未开启 `影子只读保护模式`；
  3. 执行 `docker compose logs -f --tail=50 stash-workers` 实时查看子进程拉起日志与请求报错（国内网络爬取 123av 通常需在第 4 组配好 `统一出站代理`）。
