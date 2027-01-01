# 7 组 74 项可视化系统设置与环境变量逐项字典

📚 **文档导航**：[🏠 主 README 全景手册](../README.md) ｜ [🚨 防风控与安全全书](./precautions-and-security.md) ｜ **⚙️ 74 项配置与环境变量字典（本文）** ｜ [📖 全功能操作与 CLI 手册](./user-guide-and-cli.md) ｜ [🚀 多拓扑部署、反代与排障 FAQ](./deployment-and-troubleshooting.md)

---

本文档与源码 `stash-115/stash115_config.py`、`stash-115/stash_115_service.py`、`docker-compose.yml` 及前端 `config/custom.js` 的 `SETTINGS_HELP_DOCS` **1:1 严格对齐**，完整收录三层配置中心原理、**7 大分组全部 74 项网页可视化系统设置**以及所有**宿主机编排与底层高级环境变量**。

## 目录

- [一、三层配置中心、1 秒热重载与密钥加密机制](#一三层配置中心1-秒热重载与密钥加密机制)
  - [1.1 三层配置覆盖优先级（Tier 1 > Tier 2 > Tier 3）](#11-三层配置覆盖优先级tier-1--tier-2--tier-3)
  - [1.2 `st_mtime_ns` 1 秒无感热重载与跨容器同步](#12-st_mtime_ns-1-秒无感热重载与跨容器同步)
  - [1.3 8 项敏感凭证掩码保护、`清空` 交互与 `STASH_115_MASTER_KEY` 加密](#13-8-项敏感凭证掩码保护清空-交互与-stash_115_master_key-加密)
  - [1.4 四大免保存连通性/路径自检按钮](#14-四大免保存连通性路径自检按钮)
- [二、7 组 74 项可视化系统设置逐项完整字典](#二7-组-74-项可视化系统设置逐项完整字典)
  - [2.1 第 1 组：CloudDrive2 连接设置（`#01` ~ `#08`，共 8 项）](#21-第-1-组clouddrive2-连接设置01--08共-8-项)
  - [2.2 第 2 组：目录与三域路径映射（`#09` ~ `#17`，共 9 项）](#22-第-2-组目录与三域路径映射09--17共-9-项)
  - [2.3 第 3 组：Stash 联动与同源安全（`#18` ~ `#22`，共 5 项）](#23-第-3-组stash-联动与同源安全18--22共-5-项)
  - [2.4 第 4 组：网络代理与磁链解析源（`#23` ~ `#35`，共 13 项）](#24-第-4-组网络代理与磁链解析源23--35共-13-项)
  - [2.5 第 5 组：自动后处理与在库打标（`#36` ~ `#45`，共 10 项）](#25-第-5-组自动后处理与在库打标36--45共-10-项)
  - [2.6 第 6 组：JHS 协同与常驻 Worker 开关（`#46` ~ `#58`，共 13 项）](#26-第-6-组jhs-协同与常驻-worker-开关46--58共-13-项)
  - [2.7 第 7 组：AI 字幕与翻译（#59 ~ #74，共 16 项）](#27-第-7-组ai-字幕与翻译ai_subtitle59--74共-16-项)
- [三、宿主机编排与底层高级环境变量完整字典](#三宿主机编排与底层高级环境变量完整字典)
  - [3.1 Docker Compose 端口、镜像与宿主机卷目录变量](#31-docker-compose-端口镜像与宿主机卷目录变量)
  - [3.2 安全锁、主密钥与服务运行控制环境变量](#32-安全锁主密钥与服务运行控制环境变量)
  - [3.3 预取水位线、后处理超时、JHS 调优与播放缓存 TTL 环境变量](#33-预取水位线后处理超时jhs-调优与播放缓存-ttl-环境变量)
  - [3.4 容器内 8 个外部 SQLite 路径覆盖与向后兼容环境变量](#34-容器内-8-个外部-sqlite-路径覆盖与向后兼容环境变量)

---

## 一、三层配置中心、1 秒热重载与密钥加密机制

### 1.1 三层配置覆盖优先级（Tier 1 > Tier 2 > Tier 3）

`stash115_config.py` 构建了线程安全的统一三层配置中心（`ConfigCenter`），运行时按深度合并（`_deep_merge`）与类型边界归一化（`_normalize_config`）计算出当前生效配置：

```mermaid
flowchart LR
    T3["Tier 3: 容器标准默认值 (standard_defaults 零硬编码 IP/UID)"] --> Merge1["第一轮覆盖"]
    T2["Tier 2: 容器环境变量 (.env / docker-compose environment)"] --> Merge1
    Merge1 --> Merge2["第二轮覆盖 (_deep_merge + _normalize_config)"]
    T1["Tier 1: 网页持久化配置 (/app/state/settings.json 0600 权限)"] --> Merge2
    Merge2 --> Effective["运行时生效配置 (stash-115 1秒热重载 / stash-workers 3秒热同步)"]
```

| 优先级层级 | 配置载体 | 定位与职责 | 何时修改这一层？ |
| :---: | :--- | :--- | :--- |
| **Tier 1（最高）** | `./data/stash-115/settings.json`（容器内 `/app/state/settings.json`） | 由网页「任务中心 -> 系统设置 -> **保存配置并热重载**」原子生成（文件权限强制 `0600`），并记录变更审计日志至 `queue.sqlite3` 的 `settings_audit` 表。 | **日常 99% 的业务调优**：配置 CD2 地址/Token、一键探测 `cloud_root`、填写 Stash API Key、切换 HTTP 代理、开关播放源或后台 Worker。**1 秒内立即生效，无需重启任何容器！** |
| **Tier 2（中等）** | 宿主机 `.env` 与 `docker-compose.yml` `environment` | 提供容器首次启动（尚未生成 `settings.json` 前）的初始引导值，以及**仅限宿主机控制的容器编排与安全锁变量**。 | ① 修改监听 IP/端口（`STASH_BIND_IP` / `STASH_HTTP_PORT`）、宿主机挂载目录、`COMPOSE_PROFILES`；② 配置主加密密钥 `STASH_115_MASTER_KEY`、安全锁 `STASH_115_SHADOW_MODE` / `STASH_115_ALLOW_UI_CMD_EDIT` 及默认锁定的 3 条 `STASH_115_*_CMD`。修改后需执行 `docker compose up -d`。 |
| **Tier 3（兜底）** | `stash115_config.py` `standard_defaults()` | 与宿主机完全解耦的安全标准默认值（零局域网 IP、零私人 UID、默认关闭后处理与预取）。 | 代码内置保底，当某数字/文本项在 UI 被清空时自动回退至安全下限或标准默认值。 |

> [!IMPORTANT]
> **为什么改了 `.env` 重启容器后网页里的配置没变？**
> 因为 **Tier 1 (`settings.json`) 优先级高于 Tier 2 (`.env`)**！只要你在网页点击过一次「保存配置并热重载」，全部 74 项 UI 配置即由 `settings.json` 持久化接管。此后修改这 74 项业务参数，请直接在网页「系统设置」面板修改并点击保存即可实时生效。

### 1.2 `st_mtime_ns` 1 秒无感热重载与跨容器同步

- **`stash-115` 主服务（0~1 秒生效）**：网页点击保存时，`save_settings()` 使用临时文件 + `os.fsync` + `os.replace` 原子替换 `settings.json`，并在当前进程内存**立即（0 延迟）**刷新缓存；其他工作线程调用 `get_config()` 时，最多每隔 `1.0` 秒执行一次极轻量的 `os.stat(path).st_mtime_ns` 纳秒时间戳比对，仅在文件实际变更时重新解析。当 `cd2.grpc_addr` 发生变化时，`cd2_client.get_stub()` 会自动安全关闭旧 gRPC 通道并按新地址透明重建连接。
- **`stash-workers` 守护容器（3 秒生效）**：独立容器 `stash-workers` 与 `stash-115` 共享挂载同一个 `./data/stash-115:/app/state` 目录。`worker_supervisor.py` 每 **3 秒**读取一次最新合并配置，自动按第 6 组的 4 个 Worker 开关与 `shadow_readonly` 状态动态拉起新子进程或向进程组发送 `SIGTERM` 优雅停止，全程免重启容器。

### 1.3 8 项敏感凭证掩码保护、`清空` 交互与 `STASH_115_MASTER_KEY` 加密

系统中共有 **8 项敏感密钥字段**（`SECRET_FIELDS`）：
1. `cd2.api_token`（CD2 API Token）
2. `cd2.password`（CD2 密码）
3. `stash.api_key`（Stash API Key）
4. `jhs.password`（JHS 密码）
5. `sources.firecrawl_api_key`
6. `ai_subtitle.asr_api_key`
7. `ai_subtitle.llm_api_key`
8. `ai_subtitle.worker_token`（Firecrawl API Key）

它们的读写安全机制如下：
- **前端零明文回显**：`GET /api/settings` 永远只返回 `{ "configured": true, "masked": "******" }`，前端密码框旁显示绿色的 **`已配置 ******`**（或 `未配置`）状态徽章。
- **修改其他设置时免重填密码**：当某项密钥已显示 `已配置 ******` 时，你修改代理或开关后直接点击保存，**密码框保持留空即代表“保留现有密钥不变”**；只有当你在密码框输入了新字符时才会更新密钥；若想彻底删除已存密钥，勾选密码框右侧的 **`清空`** 复选框再点击保存即可。
- **Fernet 落盘加密与失配保护**：在 `.env` 配置 `STASH_115_MASTER_KEY`（支持标准 44 位 Fernet Key，或任意高强度长口令自动经 SHA-256 派生）后，上述 8 项凭证在 `settings.json` 中全部以 `enc:v1:<Fernet密文>` 存储。若迁移时 `STASH_115_MASTER_KEY` 意外丢失或失配，系统不会崩溃也不会在保存其他设置时覆盖毁掉原有 `enc:v1:` 密文（详见 [防风控与安全全书 C.2](./precautions-and-security.md#c2-stash_115_master_key-fernet-落盘加密迁移必备份死线与密钥失配防损毁机制)）。

### 1.4 四大免保存连通性/路径自检按钮

系统设置面板内置了 3 个**支持免保存即时测试**（`merge_unsaved_for_test`：直接拿你当前表单里刚填好但还没点保存的值叠加现有密钥进行实测）的自检工具：
1. **第 1 组「测试 CD2 连接并探测云盘根路径」**（`POST /api/settings/test-cd2`）：测试 gRPC 握手与 Token 鉴权，并以 `scan_depth=1` 安全列出 CD2 顶层 `/` 下的云盘挂载点供下拉点选自动填入 `cd2.cloud_root`。
2. **第 2 组「路径可达性自检（单点 stat 零目录扫描）」**（`POST /api/settings/test-paths`）：仅用单点 `os.stat` 检查 FUSE 挂载根、离线收件箱监控目录、M3U8 落盘目录（含写权限检查）与 Stash SQLite 只读库（显示当前处于 `sqlite_ro` 高速模式还是 `graphql_fallback` 回退模式），**100% 零目录遍历**。
3. **第 4 组「网络与关联服务连通性自检」**（`POST /api/settings/test-network`）：一次并发实测 Stash GraphQL 版本号、出站代理 TCP 端口连通性、FlareSolverr `/v1` 状态及（启用时）JHS 看板登录延迟。
4. **第 7 组「测试 AI 字幕接口连通性」与「获取模型」**（`POST /api/settings/test-ai-subtitle` / `/api/settings/ai-subtitle-models`）：支持免保存实时探测 ASR / LLM / Worker 鉴权与拉取模型列表，并实施 Origin 绑定防止改 URL 误泄已保存 API Key。

---

## 二、7 组 74 项可视化系统设置逐项完整字典

> [!TIP]
> 在网页「**任务中心 -> 系统设置**」中，全部 74 项配置标题右侧均配有蓝色的 **`?`** 帮助按钮——点击即可在当前输入框正下方展开内嵌说明卡片（支持边看边填、一键复制示例值、按 `Esc` 仅收起说明卡片而不关闭设置弹窗）。

### 2.1 第 1 组：CloudDrive2 连接设置（`#01` ~ `#08`，共 8 项）

| 编号 | UI 标签名 | UI 表单 / JSON 路径 | 对应环境变量 | 类型与默认值 | 约束 / 加密 |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **#01** | `启用 CloudDrive2 离线转存` | `cd2.enabled` | `CD2_ENABLED` | `bool` / `true` | 复选框 |
| **#02** | `CD2 gRPC 地址` | `cd2.grpc_addr` | `CD2_GRPC_ADDR` | `string` / `host.docker.internal:19798` | 纯 `主机:端口`（禁加 `http://`） |
| **#03** | `CD2 认证方式` | `cd2.auth_mode` | `CD2_AUTH_MODE` | `enum` / `api_token` | `api_token` \| `password` \| `sqlite_legacy` |
| **#04** | `CD2 API Token` | `cd2.api_token` | `CD2_API_TOKEN` | `secret` / `""` | 🔐 Fernet 加密掩码字段 |
| **#05** | `CD2 用户名（密码模式）` | `cd2.username` | `CD2_USERNAME` | `string` / `""` | 仅 `password` 模式生效 |
| **#06** | `CD2 密码（密码模式）` | `cd2.password` | `CD2_PASSWORD` | `secret` / `""` | 🔐 Fernet 加密掩码字段 |
| **#07** | `旧版 SQLite 路径（仅 legacy 模式）` | `cd2.sqlite_db_path` | `CD2_SQLITE_DB_PATH` | `string` / `/cd2-config/clouddrive_data.sqlite` | 容器内只读路径 |
| **#08** | `云盘挂载根路径 (cloud_root)` | `cd2.cloud_root` | `CD2_CLOUD_ROOT` | `string` / `""` | 自动标准化前置 `/` |

#### 逐项详解与多场景填法

- **#01 `启用 CloudDrive2 离线转存` (`cd2.enabled`)**
  - **用途**：控制是否允许通过 CloudDrive2 向 115 网盘投递磁力离线下载任务。
  - **填法与默认行为**：默认开启（`true`）。新机器暂未安装 CD2、仅需使用纯元数据浏览、123av / MissAV / 欧美在线播放或 M3U8 本地下载时，可取消勾选独立运行（不影响在库绿标展示与在线播放）。
- **#02 `CD2 gRPC 地址` (`cd2.grpc_addr`)**
  - **用途**：`stash-115` 连接 CloudDrive2 gRPC 控制面的目标地址（官方默认端口 `19798`）。保存变更后自动热重建 gRPC Channel。
  - **多场景示例**：
    - 宿主机直接安装的 CD2（或同机独立桥接容器映射了宿主机端口）：`host.docker.internal:19798`
    - 使用本栈内置 `--profile clouddrive2` 启动：`clouddrive2:19798`
    - 跨机局域网另一台 NAS / 服务器上的 CD2：`192.168.1.100:19798`
  - **注意**：**严禁加 `http://` 或 `https://` 前缀**；同机容器内**严禁填 `127.0.0.1:19798`**。留空自动恢复 `host.docker.internal:19798`。
- **#03 `CD2 认证方式` (`cd2.auth_mode`)**
  - **用途**：选择 CloudDrive2 gRPC 鉴权模式。
  - **可选项**：
    - `api_token`（`API Token（推荐，跨容器/跨主机通用）`，**默认首选**）：长期有效、免暴露主密码，同机与跨机通用。
    - `password`（`账号 + 密码（gRPC GetToken 自动续期）`）：通过 `#05` 用户名 + `#06` 密码调用 gRPC `GetToken` 换取 JWT 并在过期前无感续期。
    - `sqlite_legacy`（`同机旧版 SQLite 只读兼容（仅迁移过渡用）`）：仅限同机挂载了 CD2 配置目录的老环境过渡使用，跨机不可用。
- **#04 `CD2 API Token` (`cd2.api_token`)**
  - **用途**：`auth_mode = api_token` 时使用的专属访问令牌。
  - **获取与填法**：登录 CloudDrive2 `:19798` 网页后台 ➔ 右上角设置/API 令牌管理 ➔ 创建并复制纯 Token 字符串粘贴保存（**切勿手动加 `Bearer ` 前缀**）。已显示 `已配置 ******` 后留空即保留原值。
- **#05 `CD2 用户名（密码模式）` (`cd2.username`)**
  - **用途**：仅在 `auth_mode = password` 时填写登录 CloudDrive2 `:19798` 网页的账户名（如 `user@example.com`）。
  - **注意**：填的是 **CloudDrive2 软件账户名**，不是 115 网盘手机号！使用 `api_token` 模式时直接留空。
- **#06 `CD2 密码（密码模式）` (`cd2.password`)**
  - **用途**：仅在 `auth_mode = password` 时填写 CloudDrive2 登录密码（加密托管）。使用 `api_token` 模式时直接留空。
- **#07 `旧版 SQLite 路径（仅 legacy 模式）` (`cd2.sqlite_db_path`)**
  - **用途**：仅在 `auth_mode = sqlite_legacy` 时从容器内只读挂载路径提取 Token。默认 `/cd2-config/clouddrive_data.sqlite`（对应宿主机 `CD2_CONFIG_DIR` 挂载卷）。`api_token` / `password` 模式下无需改动、不会被调用。
- **#08 `云盘挂载根路径 (cloud_root)` (`cd2.cloud_root`)**
  - **用途**：115 网盘在 **CloudDrive2 云端虚拟目录树顶层 `/`** 中的挂载名称，与第 2 组 `#10 offline_drop_rel` 拼接生成云端离线投递目标路径。
  - **推荐填法**：填好 `#02` 与 `#04` 后，直接点击本组下方「**测试 CD2 连接并探测云盘根路径**」按钮（`scan_depth=1` 零扫盘风控），从弹出的下拉菜单一键点选自动填入（常见格式如 `/115open(<你的115账号ID>)` 或 `/115`）。
  - **防坑红线**：此处填的是 **CD2 云端虚拟根名**，**切勿填成宿主机或容器本地 FUSE 路径（如 `/mnt/cd2/115` 或 `/cd2-mount/115`）**！

---

### 2.2 第 2 组：目录与三域路径映射（`#09` ~ `#17`，共 9 项）

| 编号 | UI 标签名 | UI 表单 Key / `settings.json` 路径 | 对应环境变量 | 类型与默认值 | 约束与说明 |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **#09** | `容器内 CD2 FUSE 挂载根目录` | `paths.cd2_fuse_mount_root` | `CD2_FUSE_MOUNT_ROOT` | `string` / `/cd2-mount/115` | 容器内路径（仅后处理使用） |
| **#10** | `离线投递相对子目录 (offline_drop_rel)` | `paths.offline_drop_rel` | `OFFLINE_DROP_REL` | `string` / `已去除垃圾文件待刮削/未处理` | 单一事实源，自动剥离首尾 `/` |
| **#11** | `刮削源相对目录 (source_rel)` | UI: `paths.source_rel`<br/>JSON: `paths.scrape_dirs.source_rel` | `SCRAPE_SOURCE_REL` | `string` / `已去除垃圾文件待刮削/源文件夹` | 相对 115 根路径（后处理 `{source_path}`） |
| **#12** | `去广告暂存相对目录 (ads_rel)` | UI: `paths.ads_rel`<br/>JSON: `paths.scrape_dirs.ads_rel` | `SCRAPE_ADS_REL` | `string` / `已去除垃圾文件待刮削/已去广告` | 相对 115 根路径（欧美后处理 `{ads_path}`） |
| **#13** | `刮削输出相对目录 (output_rel)` | UI: `paths.output_rel`<br/>JSON: `paths.scrape_dirs.output_rel` | `SCRAPE_OUTPUT_REL` | `string` / `已去除垃圾文件待刮削/输出文件夹` | 相对 115 根路径（后处理 `{output_path}`） |
| **#14** | `重复旧版隔离相对目录 (quarantine_rel)` | UI: `paths.quarantine_rel`<br/>JSON: `paths.scrape_dirs.quarantine_rel` | `SCRAPE_QUARANTINE_REL` | `string` / `已去除垃圾文件待刮削/重复旧版待删除` | 相对 115 根路径 |
| **#15** | `M3U8 实际落盘目录` | `paths.m3u8_output_dir` | `M3U8_OUTPUT_ROOT`（容器内）<br/>*宿主机卷：`M3U8_OUTPUT_DIR`* | `string` / `/downloads/m3u8` | **严禁指向 FUSE 网盘** |
| **#16** | `M3U8 前端展示文案` | `paths.m3u8_display_label` | `M3U8_DISPLAY_LABEL` | `string` / `M3U8 下载目录` | 纯前端友好展示名称 |
| **#17** | `可选 Stash 媒体路径映射（每行：本地或STRM前缀 => Stash容器前缀）` | `paths.stash_media_mappings` | *(仅 UI / `settings.json`)* | `list[dict]` / `[]`（留空） | 每行 `源前缀 => 容器前缀`，上限 50 条 |

#### 逐项详解与多场景填法

- **#09 `容器内 CD2 FUSE 挂载根目录` (`paths.cd2_fuse_mount_root`)**
  - **用途**：仅在开启第 5 组「自动后处理」时，`stash-115` 在容器本地文件系统中访问 115 网盘根目录的挂载路径。
  - **填法示例**：
    - 未开启自动后处理（仅用 115 磁力离线投递、在线播放、M3U8 下载）：保持默认 `/cd2-mount/115` 即可，宿主机无需挂载 FUSE（默认绑定 `./data/cd2-empty` 空桩）。
    - 开启自动后处理（宿主机 `CD2_FUSE_HOST_DIR` 已映射到容器 `/cd2-mount`）：填 `/cd2-mount/115` 或 `/cd2-mount/115open(<你的115账号ID>)`（取决于 `/cd2-mount` 下的实际子目录名）。
  - **防风控死线**：**绝对严禁将任何 115 FUSE 目录挂载为 Stash 主程序的 `/data`（`STASH_LIBRARY_DIR`）**！
- **#10 `离线投递相对子目录 (offline_drop_rel)` (`paths.offline_drop_rel`)**
  - **用途**：**单一事实源（Single Source of Truth）**——相对于 115 网盘根目录的待整理收件箱子路径。系统自动用它同时推导出：
    - CD2 云端离线投递目标：`<cloud_root>/<offline_drop_rel>`（如 `/115open(***)/已去除垃圾文件待刮削/未处理`）
    - 本地 FUSE 定点监控目录：`<cd2_fuse_mount_root>/<offline_drop_rel>`
  - **填法与防风控要求**：先在 115 网盘内建好该文件夹，此处只填相对路径（如 `已去除垃圾文件待刮削/未处理` 或 `离线下载/Stash待整理`，首尾无需 `/`），并通过本组底部的「实时推导预览框」核对无重复前缀。**务必使用专用收件箱空目录，切勿填成存有数万部老片的总目录**。
- **#11 `刮削源相对目录 (source_rel)` (`paths.source_rel` ➔ `paths.scrape_dirs.source_rel`)**
  - **用途**：开启后处理时，存放去广告完成后待刮削影片的 115 相对目录，渲染为后处理占位符 `{source_path}`。未开后处理保持默认 `已去除垃圾文件待刮削/源文件夹` 即可（不会产生任何磁盘访问）。
- **#12 `去广告暂存相对目录 (ads_rel)` (`paths.ads_rel` ➔ `paths.scrape_dirs.ads_rel`)**
  - **用途**：开启后处理且处理欧美影片（`western`）时，去广告之后、执行命名规范化（`normalize_cmd`）之前的中间暂存相对目录，对应 `{ads_path}`。默认 `已去除垃圾文件待刮削/已去广告`。
- **#13 `刮削输出相对目录 (output_rel)` (`paths.output_rel` ➔ `paths.scrape_dirs.output_rel`)**
  - **用途**：开启后处理时，刮削整理完毕的成品相对目录，对应 `{output_path}`。默认 `已去除垃圾文件待刮削/输出文件夹`。**注意**：云盘成品目录若需接入媒体中心，必须先生成本地 `.strm` 文件，严禁让 Stash 直接扫描 FUSE 目录。
- **#14 `重复旧版隔离相对目录 (quarantine_rel)` (`paths.quarantine_rel` ➔ `paths.scrape_dirs.quarantine_rel`)**
  - **用途**：开启后处理洗版时用于隔离旧版重复影片的相对目录，默认 `已去除垃圾文件待刮削/重复旧版待删除`。
- **#15 `M3U8 实际落盘目录` (`paths.m3u8_output_dir`)**
  - **用途**：「抓取 M3U8 备用」模式下，`ffmpeg` 无损合并输出 `.mp4` 文件的**`stash-115` 容器内绝对路径**。
  - **填法与红线**：标准 Docker 部署请保持默认 `/downloads/m3u8`（若想改宿主机物理硬盘保存位置，请改宿主机 `.env` 的 `M3U8_OUTPUT_DIR` 卷源路径）。**绝对严禁填成 `/cd2-mount/...` 下的 FUSE 云盘目录**！
- **#16 `M3U8 前端展示文案` (`paths.m3u8_display_label`)**
  - **用途**：纯界面友好显示标签（用于前端抓取确认弹窗提示“保存至【xxx】”，避免暴露宿主机底层路径）。默认 `M3U8 下载目录`。
- **#17 `可选 Stash 媒体路径映射` (`paths.stash_media_mappings`)**
  - **用途**：可选路径前缀转换表（在 `settings.json` 中存为 `[{"host_or_fuse_prefix": "...", "stash_container_prefix": "..."}]`，上限 50 条）。
  - **填法示例**：纯元数据模式**完全留空**；有本地 `.strm` 库且宿主机路径与 `stash` 容器 `/data` 前缀不同时，每行填一条：`/mnt/media/strm-library => /data/strm-library`。

---

### 2.3 第 3 组：Stash 联动与同源安全（`#18` ~ `#22`，共 5 项）

| 编号 | UI 标签名 | UI 表单 / JSON 路径 | 对应环境变量 | 类型与默认值 | 约束 / 加密 |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **#18** | `Stash GraphQL 内部地址` | `stash.graphql_url` | `STASH_GRAPHQL_URL`<br/>*(回退 `STASH_INTERNAL_ORIGIN` / `STASH_ORIGIN` + `/graphql`)* | `string` / `http://stash:9999/graphql` | 必带 `http(s)://` 与 `/graphql` |
| **#19** | `Stash API Key` | `stash.api_key` | `STASH_API_KEY`<br/>*(回退文件 `STASH_API_KEY_FILE`)* | `secret` / `""` | 🔐 Fernet 加密掩码字段 |
| **#20** | `Stash SQLite 只读挂载路径（可选）` | `stash.sqlite_ro_path` | `STASH_SQLITE_RO_PATH` | `string` / `/stash-metadata/stash-go.sqlite` | `?mode=ro` 纯只读加速，缺失自动回退 GraphQL |
| **#21** | `信任同源反代网关 (Host / X-Forwarded-Host)` | `stash.trust_same_origin_proxy` | `STASH_TRUST_SAME_ORIGIN_PROXY` | `bool` / `true` | 强烈推荐保持开启 |
| **#22** | `额外允许的 Origin 白名单（逗号或换行分隔）` | `stash.extra_allowed_origins` | `STASH_ALLOWED_ORIGINS` | `list[str]` / `[]`（留空） | 自动剥离末尾 `/` |

#### 逐项详解与多场景填法

- **#18 `Stash GraphQL 内部地址` (`stash.graphql_url`)**
  - **用途**：`stash-115` 与 `stash-workers` 访问 Stash 主程序核验会话、查询筛选影片及写回标签的 GraphQL 端点。
  - **多场景示例**：
    - 同机 Docker Compose 标准部署（**保持默认**）：`http://stash:9999/graphql`（严禁填 `http://127.0.0.1:9999/graphql`！）
    - 跨机分离部署：`http://192.168.1.100:9999/graphql`
- **#19 `Stash API Key` (`stash.api_key`)**
  - **用途**：授权后台异步线程（转存成功自动打「已在库中」绿标）以及 `stash-workers` 四大守护进程在无浏览器 Cookie 时向 Stash 写回标签与元数据。
  - **获取步骤**：打开 Stash `Settings -> Security` ➔ 先设置登录账号密码 ➔ 在 `API Key` 栏点击 `Generate` 复制并粘贴到此处保存。
- **#20 `Stash SQLite 只读挂载路径（可选）` (`stash.sqlite_ro_path`)**
  - **用途**：同机高速查询加速器。当该文件存在时，后端以 `file:...?mode=ro` 纯只读 URI 直连批量比对数万部影片标签与番号（零写锁争抢，比分页调 GraphQL 快数十倍）。
  - **跨机回退**：同机默认已配好 `/stash-metadata/stash-go.sqlite`；跨机部署无法挂载本地文件时可留空（或保持默认，系统检测到文件不存在会自动无感回退至 `#18` GraphQL 查询）。
- **#21 `信任同源反代网关 (Host / X-Forwarded-Host)` (`stash.trust_same_origin_proxy`)**
  - **用途**：免白名单动态同源 CSRF/Origin 校验。开启后（默认 `true`），只要经过 `stash-gateway` 访问，无论使用局域网 IP、自定义端口、Nginx/Caddy/群晖/Lucky HTTPS 域名反代（需透传 `Host` 与 `X-Forwarded-Proto`）还是 Cloudflare Tunnel / Tailscale，均零配置即插即用。
- **#22 `额外允许的 Origin 白名单` (`stash.extra_allowed_origins`)**
  - **用途**：仅在绕过同源网关跨域调试，或关闭了 `#21` 时手动补充允许的浏览器 `Origin`。常规走 `stash-gateway` 的用户**直接留空**。填法示例：`http://192.168.1.100:9999, https://stash.example.com`（不带末尾 `/` 与子路径）。

---

### 2.4 第 4 组：网络代理与磁链解析源（`#23` ~ `#35`，共 13 项）

| 编号 | UI 标签名 | UI 表单 Key / `settings.json` 路径 | 对应环境变量 | 类型与默认值 | 约束 / 加密 |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **#23** | `统一出站代理 (proxy_url)` | `network.proxy_url` | `OUTBOUND_PROXY`<br/>*(回退 `M3U8_PROXY` / `JAPANESE_PROXY`)* | `string` / `""`（直连） | 格式 `http://主机:端口` |
| **#24** | `FlareSolverr 地址` | `network.flaresolverr_url` | `FLARESOLVERR_URL` | `string` / `""`（禁用 MissAV） | 末尾必带 `/v1` |
| **#25** | `启用欧美在线播放 (PornMz / FXPornHD)` | `network.enable_western_playback` | `ENABLE_WESTERN_PLAYBACK` | `bool` / `true` | 含 Eporner 自动备用源 |
| **#26** | `启用 MissAV 在线播放` | `network.enable_missav` | `ENABLE_MISSAV` | `bool` / `true` | 需同时填好 `#24` 才生效 |
| **#27** | `启用 123av M3U8 备用流抓取` | `network.enable_m3u8` | `ENABLE_M3U8` | `bool` / `true` | 复选框 |
| **#28** | `M3U8 超时秒数` | `network.m3u8_download_timeout` | `M3U8_DOWNLOAD_TIMEOUT` | `int` / `21600`（6 小时） | 最小值 `>= 300` 秒 |
| **#29** | `启用 Sukebei 磁链源` | UI: `sources.src_sukebei`<br/>JSON: `sources.japanese_sources` 含 `"sukebei"` | `STASH_115_JAPANESE_SOURCES` | `bool` / `true` | 与 `#30` 同时取消会自动回退全开 |
| **#30** | `启用 U9A9 磁链源` | UI: `sources.src_u9a9`<br/>JSON: `sources.japanese_sources` 含 `"u9a9"` | `STASH_115_JAPANESE_SOURCES` | `bool` / `true` | 与 `#29` 同时取消会自动回退全开 |
| **#31** | `U9A9 站点地址` | `sources.u9a9_base_url` | `U9A9_BASE_URL` | `string` / `https://u9a9.com/` | 自动补齐末尾 `/` |
| **#32** | `Firecrawl API Key（可选备用）` | `sources.firecrawl_api_key` | `FIRECRAWL_API_KEY` | `secret` / `""` | 🔐 Fernet 加密掩码字段 |
| **#33** | `启用后台磁链解析 Worker` | `sources.magnet_worker_enabled` | `STASH_115_MAGNET_WORKER_ENABLED` | `bool` / `true` | 日常使用建议保持开启 |
| **#34** | `启用番号磁链后台自动预取` | `sources.prefetch_enabled` | `STASH_115_MAGNET_PREFETCH_ENABLED` | `bool` / `false` | 按量计费代理建议保持关闭 |
| **#35** | `单批预取数量` | `sources.prefetch_batch` | `STASH_115_MAGNET_PREFETCH_BATCH` | `int` / `1000` | 最小值 `>= 1` |

#### 逐项详解与多场景填法

- **#23 `统一出站代理 (proxy_url)` (`network.proxy_url`)**
  - **用途**：供容器访问海外站点（Sukebei、U9A9、BitSearch、BTDigg、123av、欧美播放源及远端 JHS）的统一 HTTP 出站代理。容器内连 Stash 与 CD2 均走内网直连不受代理影响（`session.trust_env = False` 精确按模块注入）。
  - **多场景示例**：
    - 宿主机运行 Clash / Mihomo / v2ray（**必须开启 `Allow LAN` 并放行防火墙**）：`http://host.docker.internal:7890`
    - 局域网旁路由 / 软路由 / 另一台机器上的代理：`http://192.168.1.2:7890`
    - 海外服务器或透明网关环境：**直接留空**。
  - **防坑**：**严禁填 `http://127.0.0.1:7890`**！
- **#24 `FlareSolverr 地址` (`network.flaresolverr_url`)**
  - **用途**：仅用于辅助 **MissAV 备用在线播放源** 通过站点前端浏览器环境校验。
  - **多场景示例**：
    - 启用本栈 `--profile flaresolverr`：`http://flaresolverr:8191/v1`
    - 宿主机独立容器映射了 8191：`http://host.docker.internal:8191/v1`
    - 跨机局域网：`http://192.168.1.100:8191/v1`
    - 小内存机器不用 MissAV：**直接留空**（自动无感隐藏 MissAV，省去 500MB~1GB 内存占用）。
- **#25 `启用欧美在线播放 (PornMz / FXPornHD)` (`network.enable_western_playback`)**
  - **用途**：在含 StashDB ID 的欧美影片详情页提供内联在线播放（并发检索主源 PornMz 原生 HLS + FXPornHD 嵌入源，主源无结果时自动降级检索 **Eporner** 备用源）。默认 `true`。
- **#26 `启用 MissAV 在线播放` (`network.enable_missav`)**
  - **用途**：在日本影片内联播放器顶部提供 `MissAV` 备用高清源切换按钮（需 `#24` 同时非空才生效，且浏览器需安装本服务动态签发的客户端直连扩展）。默认 `true`。
- **#27 `启用 123av M3U8 备用流抓取` (`network.enable_m3u8`)**
  - **用途**：在转存预览弹窗顶部提供「抓取 M3U8 备用」模式切换，可将无磁链冷门番号的 123av 在线 HLS 流通过 `ffmpeg -c copy` 无损转封装为本地 `.mp4`。默认 `true`。
- **#28 `M3U8 超时秒数` (`network.m3u8_download_timeout`)**
  - **用途**：单部 M3U8 视频流下载最长允许秒数，超时自动终止防卡死队列。默认 `21600`（6 小时），最低强制 `300` 秒。
- **#29 `启用 Sukebei 磁链源` (`sources.src_sukebei`) & #30 `启用 U9A9 磁链源` (`sources.src_u9a9`)**
  - **用途**：共同组成后端 `sources.japanese_sources` 数组（环境变量 `STASH_115_JAPANESE_SOURCES=sukebei,u9a9`）。默认双源并发检索并按 `info_hash` 去重优选。
  - **防空保护**：若在界面将两个复选框同时取消勾选，后端 `_normalize_config()` 会自动保底恢复为 `["sukebei", "u9a9"]` 双源开启；若需彻底暂停后台解析请关闭 `#33`。
- **#31 `U9A9 站点地址` (`sources.u9a9_base_url`)**
  - **用途**：U9A9 搜索站根域名，便于未来站点换域名时热替换。默认 `https://u9a9.com/`（只填首页根地址，勿带查询参数）。
- **#32 `Firecrawl API Key（可选备用）` (`sources.firecrawl_api_key`)**
  - **用途**：完全可选的欧美磁链抓取云端兜底密钥。仅当本地直连/代理请求 BitSearch 或 BTDigg 遭遇反爬验证码或连接失败时才触发 `api.firecrawl.dev/v2/scrape`。默认留空即可。
- **#33 `启用后台磁链解析 Worker` (`sources.magnet_worker_enabled`)**
  - **用途**：控制 `stash-115` 内部磁链解析线程是否消费 `magnet_requests` 队列。日常使用必须保持开启（`true`）；关闭后未缓存过的新番号会停留在 `后台补全` 等待态。
- **#34 `启用番号磁链后台自动预取` (`sources.prefetch_enabled`)**
  - **用途**：闲时全量磁链预热开关。默认 `false`（推荐新机与按量计费代理保持关闭，随点随查零闲时流量）；开启后按游标从 `japanese_db` 顺序预抓全库未收录番号磁链。
- **#35 `单批预取数量` (`sources.prefetch_batch`)**
  - **用途**：开启 `#34` 时单次入队批次大小（默认 `1000`，最小 `1`）。仅影响队列单批填充量，底层请求严格保持单线程限速（Sukebei 约 3s/次、U9A9 约 1.5s/次），且手动点击的转存任务优先插队处理。

---

### 2.5 第 5 组：自动后处理与在库打标（`#36` ~ `#45`，共 10 项）

| 编号 | UI 标签名 | UI 表单 / JSON 路径 | 对应环境变量 | 类型与默认值 | 约束与安全锁 |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **#36** | `启用离线后自动刮削后处理` | `postprocess.enabled` | `STASH_115_POSTPROCESS_ENABLED` | `bool` / `false` | 通用环境默认关闭 |
| **#37** | `后处理驱动类型` | `postprocess.driver` | `STASH_115_POSTPROCESS_DRIVER` | `enum` / `none` | `none` \| `command_hook` \| `webhook` |
| **#38** | `转存后冷却等待秒数` | `postprocess.delay_seconds` | `STASH_115_POSTPROCESS_DELAY_SECONDS` | `int` / `600`（10 分钟） | `>= 0`（**防风控勿设 `0`**） |
| **#39** | `定点轮询周期秒数` | `postprocess.poll_seconds` | `STASH_115_POSTPROCESS_POLL_SECONDS` | `int` / `15` | 最小值 `>= 5` 秒（空闲零访问） |
| **#40** | `去广告命令模板 (cleanup_cmd)` | `postprocess.cleanup_cmd` | `STASH_115_CLEANUP_CMD`<br/>*(兼容脚本路径 `STASH_115_CLEANUP_SCRIPT`)* | `string` / `""` | 🔒 默认 UI 只读锁定 |
| **#41** | `命名规范化命令模板 (normalize_cmd)` | `postprocess.normalize_cmd` | `STASH_115_NORMALIZE_CMD`<br/>*(兼容脚本路径 `STASH_115_NORMALIZE_SCRIPT`)* | `string` / `""` | 🔒 默认 UI 只读锁定（仅欧美触发） |
| **#42** | `刮削流水线命令模板 (pipeline_cmd)` | `postprocess.pipeline_cmd` | `STASH_115_PIPELINE_CMD`<br/>*(兼容脚本路径 `STASH_115_PIPELINE_SCRIPT`)* | `string` / `""` | 🔒 默认 UI 只读锁定 |
| **#43** | `Webhook 回调 URL` | `postprocess.webhook_url` | `STASH_115_POSTPROCESS_WEBHOOK_URL` | `string` / `""` | 直连发送 JSON `POST` |
| **#44** | `转存成功后自动打在库标签` | `library_marker.enabled` | `STASH_LIBRARY_MARKER_ENABLED` | `bool` / `true` | 强烈推荐保持开启（需 `#19` API Key） |
| **#45** | `在库状态标签名称` | `library_marker.tag_name` | `STASH_LIBRARY_TAG_NAME` | `string` / `已在库中` | 前后端动态统一读取 |

#### 逐项详解与多场景填法

- **#36 `启用离线后自动刮削后处理` (`postprocess.enabled`)**
  - **用途**：开启后，向 115 成功提交离线任务会自动入队后处理跟踪，度过 `#38` 冷却期后对 `#10` 本地 FUSE 收件箱做单层 `os.scandir` 名称匹配并调用驱动。通用部署**默认关闭（`false`）**，零 FUSE 依赖即可完整使用 115 离线转存。
- **#37 `后处理驱动类型` (`postprocess.driver`)**
  - **可选项**：
    - `none`（`不执行外部驱动 (none)`，默认）：不排队执行外部动作。
    - `command_hook`（`命令模板钩子 (command_hook)`）：在 `stash-115` 容器内按 `shlex` 非 Shell 参数数组依次执行 `#40` ➔（欧美）`#41` ➔ `#42`。
    - `webhook`（`HTTP Webhook 回调 (webhook)`，**推荐跨容器/跨机方案**）：向 `#43` 发送含 10 个上下文字段的 JSON `POST` 回调（协议规范见 [全功能操作与 CLI 手册第六章](./user-guide-and-cli.md#六自动后处理双驱动对接规范command_hook-与-webhook)）。
- **#38 `转存后冷却等待秒数` (`postprocess.delay_seconds`)**
  - **用途**：提交 115 离线后先静默等待多少秒再开始去 FUSE 收件箱匹配。默认 `600` 秒（10 分钟）。**切勿设为 `0`**，以免云端尚未下载完或 CD2 FUSE 目录树未刷新完全时抢先移动导致半成品失败。
- **#39 `定点轮询周期秒数` (`postprocess.poll_seconds`)**
  - **用途**：存在已过冷却期的 `waiting` 任务时的检查间隔（无待办任务时完全休眠零 FUSE 访问）。默认 `15` 秒（最低 `5` 秒，跨机建议 `30~60` 秒）。
- **#40 `去广告命令模板 (cleanup_cmd)` / #41 `命名规范化命令模板 (normalize_cmd)` / #42 `刮削流水线命令模板 (pipeline_cmd)`**
  - **安全锁机制**：这 3 项默认在网页上呈灰显只读锁定状态（由容器环境变量 `STASH_115_ALLOW_UI_CMD_EDIT=false` 前后端双重锁定防 RCE），推荐在宿主机 `.env` 中配置。
  - **标准模板示例**：
    - `#40 cleanup_cmd`：`bash /app/scripts/cleanup.sh {mode} -- {drop_path}`
    - `#41 normalize_cmd`（仅 `western` 且 `{ads_path}` 存在时执行）：`python3 /app/scripts/normalize_western.py --apply --only={folder_name}`
    - `#42 pipeline_cmd`：`bash /app/scripts/pipeline.sh --once {extra_flags} --only={folder_name}`
  - **语法与防风控红线**：后端采用 `shlex.split` + `subprocess.run(argv)`（无 `sh -c`），**模板内严禁直接书写 `|`、`&&`、`>` 等 Shell 管道符**；脚本内部**必须定点处理单目录 `{drop_path}` / `{folder_name}`，严禁全盘递归扫描 `/cd2-mount/115`**！
- **#43 `Webhook 回调 URL` (`postprocess.webhook_url`)**
  - **用途**：`driver = webhook` 时的回调目标（如 `http://host.docker.internal:9000/webhook` 或 `http://192.168.1.100:5678/webhook/stash115`）。直连不走海外出站代理，HTTP 状态码 `< 300` 判定成功。
- **#44 `转存成功后自动打在库标签` (`library_marker.enabled`)**
  - **用途**：离线转存提交成功后立即自动为该 Stash 影片打上 `#45` 标签（若不存在会自动创建标签，若开启 JHS 还会同步推送 `hasDown` 状态），列表封面上立刻亮起绿色角标并在后续批量转存中自动跳过防重。默认 `true`（**务必配合 `#19 Stash API Key` 使用**）。
- **#45 `在库状态标签名称` (`library_marker.tag_name`)**
  - **用途**：自定义在库绿标对应的 Stash 标签名，默认 `已在库中`。选定后建议长期保持固定（若中途改名，请同步在 Stash 标签页将旧标签重命名，并避免创建仅大小写不同的同名标签）。

---

### 2.6 第 6 组：JHS 协同与常驻 Worker 开关（`#46` ~ `#58`，共 13 项）

| 编号 | UI 标签名 | UI 表单 / JSON 路径 | 对应环境变量 | 类型与默认值 | 约束与前提 |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **#46** | `启用 JHS 五态标签协同` | `jhs.enabled` | `JHS_ENABLED` | `bool` / `false` | 无自建 JHS 服务请保持关闭 |
| **#47** | `JHS 主地址 (primary_url)` | `jhs.primary_url` | `JHS_PRIMARY_URL` | `string` / `""` | 根 URL，自动剥离末尾 `/` |
| **#48** | `JHS 备用地址 (fallback_url)` | `jhs.fallback_url` | `JHS_FALLBACK_URL` | `string` / `""` | 主地址超时/`5xx` 时自动切换 |
| **#49** | `TLS SNI 主机名（直连 IP 时可选）` | `jhs.tls_hostname` | `JHS_TLS_HOSTNAME` | `string` / `""` | 常规域名或 `http://` **必须留空** |
| **#50** | `JHS 用户名` | `jhs.username` | `JHS_USER` | `string` / `admin` | 留空自动恢复 `admin` |
| **#51** | `JHS 密码` | `jhs.password` | `JHS_PASSWORD`<br/>*(回退文件 `JHS_CONFIG_FILE`)* | `secret` / `""` | 🔐 Fernet 加密掩码字段 |
| **#52** | `常驻 Worker：JHS 增量同步` | `workers.jhs_sync_enabled` | `WORKER_JHS_SYNC_ENABLED` | `bool` / `false` | 需启动 `workers` Profile + `#19` |
| **#53** | `常驻 Worker：STRM 在库打标器` | `workers.library_marker_enabled` | `WORKER_LIBRARY_MARKER_ENABLED` | `bool` / `false` | 需启动 `workers` Profile + `#19` |
| **#54** | `常驻 Worker：123av 增量爬虫` | `workers.japanese_crawl_enabled` | `WORKER_JAPANESE_CRAWL_ENABLED` | `bool` / `false` | 需启动 `workers` Profile + `#19` |
| **#55** | `常驻 Worker：演员日文名/头像补全` | `workers.performer_enrich_enabled` | `WORKER_PERFORMER_ENRICH_ENABLED` | `bool` / `false` | 需启动 `workers` Profile + `#19` |
| **#56** | `筛选批量二次确认阈值 (filter_confirm_threshold)` | `workers.filter_confirm_threshold` | `STASH_115_FILTER_CONFIRM_THRESHOLD` | `int` / `500` | 范围 `10 .. 10000`；超出需勾选二次确认 |
| **#57** | `单批筛选最大影片硬上限 (max_filter_batch_size)` | `workers.max_filter_batch_size` | `STASH_115_MAX_FILTER_BATCH_SIZE` | `int` / `2000` | 范围 `50 .. 20000`；超出直接 `409` 拦截 |
| **#58** | `影子只读保护模式 (shadow_readonly)` | `workers.shadow_readonly` | `WORKER_SHADOW_READONLY`<br/>*(硬锁 `STASH_115_SHADOW_MODE`)* | `bool` / `false` | 开启时一键拦截全部外部写操作 |

#### 逐项详解与多场景填法

- **#46 `启用 JHS 五态标签协同` (`jhs.enabled`)**
  - **用途**：对接外部自建 **JHS 同步记录看板**，实现 `已在库中 (hasDown)`、`已观看 (hasWatch)`、`质量差 (filter)`、`收藏 (favorite)`、`下载失败 (hasFail)` 五种状态在 Stash 与 JHS 间的双向实时同步，并在影片详情页注入五态一键打标栏。
  - **注意**：没有自建 JHS 看板的用户**请保持默认关闭（`false`）**，关闭后详情页自动隐藏五态按钮，列表页依然基于 Stash 本地标签正常显示「已在库中」绿标。即使勾选了本项，若 `#47/#48` 地址或 `#51` 密码为空，系统也会自动降级不发请求。
- **#47 `JHS 主地址 (primary_url)` & #48 `JHS 备用地址 (fallback_url)`**
  - **填法示例**：主地址填 `https://jhs.example.com` 或 `http://192.168.1.100:8080`（只填根地址，不带 `/api/...`）；若有异地组网双线路，可在备用地址填 `http://100.64.0.10:8080`（主地址超时或 `5xx` 时自动无缝容灾切换）。注意：若 `#23` 配置了出站代理，JHS 请求默认也经过代理，局域网地址请确保代理直连规则可达。
- **#49 `TLS SNI 主机名（直连 IP 时可选）` (`jhs.tls_hostname`)**
  - **用途**：仅当 `#47` 填写了 `https://<直接IP>:端口` 绕过 DNS、但服务端 TLS 证书签发给域名（如 `jhs.example.com`）时填写纯域名用于 SNI 与证书校验。**常规填普通域名或 `http://` IP 时必须保持留空**！
- **#50 `JHS 用户名` (`jhs.username`) & #51 `JHS 密码` (`jhs.password`)**
  - **用途**：登录 JHS 后台换取 Bearer 会话的管理员账号（默认 `admin`）与密码（加密存储）。配好后可点击第 4 组「网络与关联服务连通性自检」确认 `JHS 看板` 连通正常。
- **#52 ~ #55 四大常驻后台 Worker 开关**（**双重开关前提**：宿主机必须启用 `COMPOSE_PROFILES=workers` 运行 `stash-workers` 容器，且第 3 组已配置 `#19 Stash API Key`）：
  - **#52 `常驻 Worker：JHS 增量同步` (`workers.jhs_sync_enabled`)**：托管 `jhs_sync.py --daemon`（默认每 60 秒轮询远端时间戳，仅增量写回变更的五态标签）。
  - **#53 `常驻 Worker：STRM 在库打标器` (`workers.library_marker_enabled`)**：托管 `stash_library_marker.py --apply --loop`（每 600 秒纯只读对比本地 `library_index_db` 与 `stash-go.sqlite`，每 60 秒批量冲刷 `pending_scenes` 打绿标，**100% 零 FUSE 扫描**）。注：即使不开启此常驻巡检 Worker，只要 `#44` 开启，网页日常转存成功仍会立即实时打绿标。
  - **#54 `常驻 Worker：123av 增量爬虫` (`workers.japanese_crawl_enabled`)**：托管 `japanese_full_crawl.py`（每 15 分钟刷新 `censored` / `uncensored` / `FC2` 最新前 2 页新片，并按检查点断点回溯导入历史番号元数据与封面进 Stash，是新空库全自动获取日本影片资料库的核心引擎）。
  - **#55 `常驻 Worker：演员日文名/头像补全` (`workers.performer_enrich_enabled`)**：托管 `japanese_performer_enrich.py --daemon`（每 300 秒巡检 Stash 中来自 123av 的演员，自动补全原版日文姓名与高清头像，状态记入 `performer-enrich.sqlite3` 不重复抓取）。
- **#56 `筛选批量二次确认阈值 (filter_confirm_threshold)` (`workers.filter_confirm_threshold`)**
  - **用途**：防误触第一道安全阀。当点击「筛选全部转存 115」或「本演员/厂商/标签/系列全部转存 115」时，系统先调用只读 `POST /api/batches/estimate` 秒级预计数；若匹配数超过该阈值（默认 `500` 部，合法范围 `10..10000`），前后端强制要求显式勾选确认复选框（`confirm_large: true`，弹窗默认焦点固定在「取消」）后才允许建批。
- **#57 `单批筛选最大影片硬上限 (max_filter_batch_size)` (`workers.max_filter_batch_size`)**
  - **用途**：防误触终极硬上限（默认 `2000` 部，合法范围 `50..20000`）。当空筛选全库或超大分类标签匹配影片数超过该上限时，前后端一律直接拒绝入库（`HTTP 409 BATCH_LIMIT_EXCEEDED`，数据库零新增行），从根源杜绝误触将数万部全库影片塞入解析队列。
- **#58 `影子只读保护模式 (shadow_readonly)` (`workers.shadow_readonly`)**
  - **用途**：全局最高防误操作演练锁。勾选开启后，浏览、播放、磁链解析预览与连通性测试照常工作，但**一键拦截所有 115 离线投递、M3U8 下载、Stash/JHS 标签修改、后处理、磁链预取并立即停止 `stash-workers` 全部 4 个子进程**。日常正式使用时请保持**不勾选（`false`）**；若复选框灰显无法取消，说明宿主机设置了 `STASH_115_SHADOW_MODE=true` 硬锁。

---

### 2.7 第 7 组：AI 字幕与翻译（`ai_subtitle.*`，#59 ~ #74，共 16 项）

无需额外部署宿主机脚本或本地显卡，在网页端填入 OpenAI 兼容的 ASR + LLM 接口 URL 与 API Key 即可直接驱动详情页「立即翻译此片」与可选自动排期；亦支持切换为自建一体化 GPU Worker。

| 序号 | UI 字段名 | 配置键（`settings.json`） | 默认值 | 说明 |
| :---: | :--- | :--- | :--- | :--- |
| #59 | 启用容器内置 AI 字幕执行器 | `ai_subtitle.enabled` | `false` | 开启后由 `stash-115` 容器内置线程接管翻译队列；使用外部宿主机流水线时保持关闭。 |
| #60 | 翻译引擎接入模式 | `ai_subtitle.mode` | `api` | `api`（纯 API 零显卡直用）或 `worker`（自建一体化 GPU Worker）。 |
| #61 | ASR 接口 URL | `ai_subtitle.asr_url` | 空 | OpenAI `/v1/audio/transcriptions` 兼容地址（支持仅填 `/v1`、`/v3`、`/v4` 等基础地址）。 |
| #62 | ASR API Key | `ai_subtitle.asr_api_key` | 空（加密） | Fernet 加密托管；本地免鉴权 Whisper 服务可留空。 |
| #63 | ASR 模型名 | `ai_subtitle.asr_model` | `whisper-large-v3-turbo` | 推荐支持 `verbose_json` 时间轴分段的 Whisper 模型，支持点击「获取模型」组合下拉选择。 |
| #64 | LLM 接口 URL | `ai_subtitle.llm_url` | 空 | OpenAI `/v1/chat/completions` 兼容地址（支持仅填基础地址）。 |
| #65 | LLM API Key | `ai_subtitle.llm_api_key` | 空（加密） | Fernet 加密托管；本地 Ollama 免鉴权可留空。 |
| #66 | LLM 模型名 | `ai_subtitle.llm_model` | 空 | 支持点击「获取模型」自动拉取站点模型并支持输入过滤与键盘选择。 |
| #67 | 附加关闭思考参数 | `ai_subtitle.llm_disable_thinking` | `false` | 仅本地 llama.cpp / vLLM 跑 Qwen 思考模型时开启；商业云 API 保持关闭。 |
| #68 | 自建一体化 Worker 地址 | `ai_subtitle.worker_url` | 空 | `mode=worker` 时必填（如 `http://192.168.1.50:13315`）。 |
| #69 | Worker 访问令牌（可选） | `ai_subtitle.worker_token` | 空（加密） | Fernet 加密托管；与 Worker 端 `WORKER_API_TOKEN` 一致，未开启可留空。 |
| #70 | 音频与 API 专用代理 | `ai_subtitle.audio_proxy` | 空 | 仅支持 `http/https/socks5/socks5h`；留空沿用 `network.proxy_url`（均空则直连）。 |
| #71 | 每日自动翻译上限 | `ai_subtitle.daily_auto_limit` | `0` | `0` 表示仅响应手动「立即翻译此片」；填 `1~200` 开启自动选片翻译。 |
| #72 | 自动时段开始（小时） | `ai_subtitle.auto_start_hour` | `22` | 24 小时制（0~23，支持 `0` 点与跨夜窗口）。 |
| #73 | 自动时段结束（小时） | `ai_subtitle.auto_end_hour` | `8` | 24 小时制（0~23）。 |
| #74 | 译完自动打标 ID | `ai_subtitle.subtitle_tag_id` | 空 | 可选：翻译完成后自动追加的 Stash 标签数字 ID。 |

---

## 三、宿主机编排与底层高级环境变量完整字典

以下参数**不在网页 UI 渲染输入框**（仅通过宿主机 `.env` 或 `docker-compose.yml` 容器环境变量控制），修改后需执行 `docker compose up -d` 生效。全部参数均已逐行核对 `docker-compose.yml`、`.env.example`、`stash115_config.py`、`stash_115_service.py`、`library_index_build.py` 与 `m3u8_stream.py`。

### 3.1 Docker Compose 端口、镜像与宿主机卷目录变量

| 环境变量名 | `.env.example` / Compose 默认值 | 作用范围与详细说明 |
| :--- | :--- | :--- |
| `COMPOSE_PROJECT_NAME` | `stash` | Docker Compose 项目与容器名前缀（默认生成 `stash-gateway`、`stash`、`stash-115`、`stash-workers` 等）。 |
| `TZ` | `Asia/Shanghai` | 全栈容器统一时区。 |
| `STASH_BIND_IP` | `0.0.0.0` | `stash-gateway` 在宿主机绑定的监听网卡 IP。局域网直连用 `0.0.0.0`；**公网外挂 HTTPS 反代强烈建议改为 `127.0.0.1`**。 |
| `STASH_HTTP_PORT` | `9999` | `stash-gateway` 映射到宿主机的单一入口 HTTP 端口（容器内部固定转发至 `:8080`）。 |
| `COMPOSE_PROFILES` | `""`（空，仅核心 3 容器） | 逗号分隔启用可选扩展服务，支持组合：`workers`、`flaresolverr`、`clouddrive2`（例如 `workers,flaresolverr`）。 |
| `STASH_IMAGE` | `stashapp/stash:latest` | Stash 主程序容器镜像。 |
| `STASH_CONTAINER_NAME` | `stash` | Stash 主程序容器名称覆盖（未设置时默认为 `stash`）。 |
| `STASH_CONFIG_DIR` | `./config` | 挂载至 `stash` 容器 `/root/.stash` 的配置目录（含 `custom.js`、插件清单与 `javdb.yml` 刮削器）。 |
| `STASH_LIBRARY_DIR` | `./library` | 挂载至 `stash` 容器 `/data` 的媒体库目录。🚨 **防风控死线：绝对严禁指向 115 / CD2 FUSE 目录！** |
| `STASH_METADATA_DIR` | `./metadata` | 挂载至 `stash:/metadata`（读写）及 `stash-115:/stash-metadata:ro`、`stash-workers:/stash-metadata:ro`（只读）的数据库目录（含 `stash-go.sqlite`）。 |
| `STASH_CACHE_DIR` | `./cache` | Stash 临时缓存目录（`/cache`）。 |
| `STASH_GENERATED_DIR` | `./generated` | Stash 生成预览图/切片目录（`/generated`）。 |
| `STASH_115_IMAGE` | `ghcr.io/i-am-bt/new-stash:latest` | GHCR 多架构预构建的 `stash-115`（与 `stash-workers` 共用）运行时镜像（亦可通过 `--build` 本地覆盖构建）。 |
| `STASH_GALLERY_IMAGE` | `ghcr.io/i-am-bt/new-stash-gallery:latest` | GHCR 多架构预构建的可选在线写真图库（`stash-gallery` 与 `stash-gallery-crawler` 共用）运行时镜像（亦可通过 `--build` 本地覆盖构建）。 |
| `STASH_115_STATE_DIR` | 宿主机 `./data/stash-115`<br/>（容器内固定 `/app/state`） | 持久化存放 `settings.json`（可视化设置）与 `queue.sqlite3`（任务队列、磁链缓存、播放缓存与设置审计表）的核心状态目录。 |
| `M3U8_OUTPUT_DIR` | `./data/downloads/m3u8` | 挂载至 `stash-115:/downloads/m3u8` 的宿主机本地物理磁盘目录（🚨 **严禁指向 FUSE 网盘**）。 |
| `CD2_FUSE_HOST_DIR` | `./data/cd2-empty` | 宿主机 CloudDrive2 导出的 FUSE 根目录（以 `rslave` 传播挂载至 `stash-115:/cd2-mount`）。不开自动后处理时保持指向 `./data/cd2-empty` 空桩即可；启用内置 `clouddrive2` Profile 时需改为独立共享目录如 `./data/cd2-shared` 并设置 `mount --make-rshared`。 |
| `CD2_CONFIG_DIR` | `./data/clouddrive2/config` | 内置 `clouddrive2` Profile 的持久化 `/Config` 目录（同时以 `:ro` 挂载至 `stash-115:/cd2-config` 兼容旧版 `sqlite_legacy` 模式）。 |
| `NO_PROXY` | `localhost,127.0.0.1,::1,stash,stash-115,stash-gateway,clouddrive2,flaresolverr` | 传递给 `stash` 主容器的内网免代理主机列表，确保容器间内网直连不误走 `OUTBOUND_PROXY`。 |
| `EXT_JAPANESE_DB_DIR` | `./data/ext-db/stash-japanese` | 挂载至 `/app/ext-db/stash-japanese`，存放 123av 爬虫索引库 `index.sqlite3` 与演员补全状态库 `performer-enrich.sqlite3`（运行爬虫/补全时自动创建）。 |
| `EXT_STASHBOX_DB_DIR` | `./data/ext-db/stashbox-western-index` | 挂载至 `/app/ext-db/stashbox-western-index`，用于放置可选的欧美 StashDB 离线索引库 `index.sqlite3` 与多版本去重库 `canonical.sqlite3`。 |
| `EXT_JAVDB_WESTERN_DB_DIR` | `./data/ext-db/javdb-western` | 挂载至 `/app/ext-db/javdb-western`，用于放置可选的 JavDB 欧美离线磁链索引库 `index.sqlite3`。 |
| `EXT_LIBRARY_DB_DIR` | `./data/ext-db/stash-library` | 挂载至 `/app/ext-db/stash-library`，存放实时待打标队列 `pending.sqlite3`（自动创建）与 `library_index_build.py` 生成的 STRM 索引 `index.sqlite3`。 |
| `EXT_JHS_SYNC_DB_DIR` | `./data/ext-db/stash-jhs-sync` | 挂载至 `/app/ext-db/stash-jhs-sync`，存放 `jhs_sync.py` 的本地远端状态镜像库 `state.sqlite3`（开启 JHS Worker 时自动创建）。 |

### 3.2 安全锁、主密钥与服务运行控制环境变量

| 环境变量名 | 默认值 | 源码位置 | 详细作用说明 |
| :--- | :--- | :--- | :--- |
| `STASH_115_MASTER_KEY` | `""`（未启用加密） | `stash115_config.py` | **强烈推荐配置**！用于对 `settings.json` 中的 5 项敏感密钥执行 `enc:v1:` Fernet 落盘加密（支持 44 位 Fernet Key 或任意高强度口令）。跨机迁移时必须随 `settings.json` 一同备份。 |
| `STASH_115_SHADOW_MODE` | `false` | `stash115_config.py` | **宿主机级影子只读硬锁**。设为 `true` 时强制锁定 `workers.shadow_readonly = True` 并将网页复选框置为 `disabled`，禁止通过网页解除只读模式。 |
| `STASH_115_ALLOW_UI_CMD_EDIT` | `false` | `stash115_config.py` | **防 RCE 命令编辑安全锁**。默认 `false` 前后端双重禁止 Web UI 修改 `cleanup_cmd` / `normalize_cmd` / `pipeline_cmd`；仅在显式设为 `true` 并重建 `stash-115` 容器时才允许网页编辑。 |
| `STASH_115_DB_READONLY` | `false` | `stash_115_service.py` | 设为 `true`（或 `1` / `yes`）时，强制 `stash-115` 以 `?mode=ro` 纯只读模式打开自身 `queue.sqlite3`，拒绝创建/修改任务并暂停后处理与磁链入库，适合纯离线排障审计。 |
| `STASH_115_BIND_HOST` | `0.0.0.0` | `stash_115_service.py` | `stash-115` 容器内部 Flask HTTP 服务监听地址（仅暴露于 `stash-net` 供 `stash-gateway` 反代）。 |
| `STASH_115_BIND_PORT` | `13313` | `stash_115_service.py` | `stash-115` 容器内部监听端口。 |
| `STASH_115_SETTINGS_FILE` | `/app/state/settings.json` | `stash115_config.py` | 显式覆盖 `settings.json` 文件完整路径（一般保持默认由 `STASH_115_STATE_DIR` 推导）。 |
| `STASH_115_DB` | `/app/state/queue.sqlite3` | `stash115_config.py` | 显式覆盖 `queue.sqlite3` 队列与磁链缓存数据库完整路径。 |

### 3.3 预取水位线、后处理超时、JHS 调优与播放缓存 TTL 环境变量

> 注：表中标注 `settings.*` JSON 路径的 6 个调优项支持写入 `settings.json` 对应字段或通过容器环境变量覆盖；其余运行时常量在 `stash-115` 进程启动时从环境变量读取。

| 环境变量名 | 默认值（下限约束） | 对应内部配置 / 源码位置 | 详细作用说明 |
| :--- | :--- | :--- | :--- |
| `STASH_115_MAGNET_PREFETCH_LOW_WATERMARK` | `2000`（`>= prefetch_batch`） | `sources.prefetch_low_watermark`<br/>(`stash115_config.py`) | 开启磁链自动预取时，当 `queued + resolving` 待解析队列低于该低水位线时自动补充下一批 `prefetch_batch` 番号。 |
| `STASH_115_MAGNET_PREFETCH_INTERVAL` | `5` 秒（`>= 5`） | `sources.prefetch_interval`<br/>(`stash115_config.py`) | 磁链自动预取器的低水位巡检间隔秒数。 |
| `STASH_115_POSTPROCESS_WAIT_SECONDS` | `604800` 秒即 7 天（`>= 3600`） | `postprocess.wait_seconds`<br/>(`stash115_config.py`) | 后处理任务最长允许等待 115 云端离线落盘的总时长，超过 7 天仍未在 FUSE 收件箱匹配到目录则标记超时失败，不再无限挂起。 |
| `STASH_115_PIPELINE_TIMEOUT` | `3600` 秒即 1 小时（`>= 60`） | `postprocess.timeout_seconds`<br/>(`stash115_config.py`) | 单条后处理 `command_hook` 命令的最长执行超时秒数（`webhook` 请求超时取 `min(timeout_seconds, 300)`）。 |
| `STASH_115_POSTPROCESS_NOTICE_SECONDS` | `300` 秒（`>= 30`） | `stash_115_service.py` | 后处理任务度过冷却期但尚未匹配到落盘目录时，将阶段状态更新为 `waiting_download` 的节流间隔秒数。 |
| `JHS_TIMEOUT` | `8.0` 秒（`>= 2.0`） | `jhs.timeout`<br/>(`stash115_config.py`) | 请求远端 JHS 同步看板 API 的单次 HTTP 超时秒数。 |
| `JHS_CACHE_TTL` | `60.0` 秒（`>= 5.0`） | `jhs.cache_ttl`<br/>(`stash115_config.py`) | 本地内存中缓存 JHS 全量记录快照的秒数，避免浏览列表翻页时重复拉取远端接口。 |
| `AV123_PLAYBACK_CACHE_SECONDS` | `86400` 秒即 24 小时（`>= 60`） | `stash_115_service.py` | 123av 在线播放线路解析结果的 SQLite 缓存有效期秒数。 |
| `MISSAV_PLAYBACK_CACHE_SECONDS` | `21600` 秒即 6 小时（`>= 300`） | `stash_115_service.py` | MissAV 播放清单 URL 解析结果的 SQLite 缓存有效期秒数。 |
| `WESTERN_PLAYBACK_CACHE_SECONDS` | `604800` 秒即 7 天（`>= 300`） | `stash_115_service.py` | 欧美在线播放（PornMz / FXPornHD / Eporner）**命中可用源**时的 SQLite 缓存有效期秒数（接口加 `?refresh=1` 可强制跳过缓存刷新）。 |
| `WESTERN_PLAYBACK_MISS_CACHE_SECONDS` | `21600` 秒即 6 小时（`>= 300`） | `stash_115_service.py` | 欧美在线播放检索**无匹配源**时的负缓存有效期秒数。 |
| `WESTERN_PLAYBACK_ERROR_CACHE_SECONDS` | `120` 秒即 2 分钟（`>= 60`） | `stash_115_service.py` | 欧美在线播放检索遭遇**网络异常**时的短暂错误缓存秒数。 |
| `WESTERN_PLAYBACK_TIMEOUT` | `12` 秒（`>= 5`） | `stash_115_service.py` | 检索单个欧美在线播放站点的 HTTP 超时秒数。 |
| `M3U8_FFMPEG` | 系统 `PATH` 中的 `ffmpeg` | `m3u8_stream.py` | 显式指定 M3U8 无损转封装所使用的 `ffmpeg` 二进制文件路径（容器镜像已内置标准 `ffmpeg`）。 |
| `STRM_LIBRARY_PREFIX` | `""`（空） | `library_index_build.py` | 运行 `library_index_build.py` CLI 时 `--library-prefix` 参数的默认环境变量值，用于剥离 `/欧美/`、`/亚洲/`、`/FC2/`、`/有码/` 分类段之前的自定义顶层目录前缀。 |

### 3.4 容器内 8 个外部 SQLite 路径覆盖与向后兼容环境变量

大多数用户只需按 3.1 节调整宿主机 `EXT_*_DB_DIR` 挂载目录即可，无需改动容器内具体 `.sqlite3` 文件名；仅在高级定制数据库文件名时才使用下表变量：

| 环境变量名 | 对应 `paths.external_dbs.*` 键 | 容器内默认 SQLite 路径 | 用途分类 |
| :--- | :--- | :--- | :--- |
| `STASH_JAPANESE_DB` | `japanese_db` | `/app/ext-db/stash-japanese/index.sqlite3` | 123av 影片元数据与分类爬取检查点状态库（爬虫自动生成）。 |
| `STASH_PERFORMER_ENRICH_DB` | `performer_enrich_db` | `/app/ext-db/stash-japanese/performer-enrich.sqlite3` | 演员日文名与高清头像补全进度库（Worker/CLI 自动生成）。 |
| `STASHBOX_WESTERN_DB` | `stashbox_db` | `/app/ext-db/stashbox-western-index/index.sqlite3` | **可选外部离线库**：纯 StashDB 欧美影片兼容检索码与去重转存记录库。 |
| `STASHBOX_CANONICAL_DB` | `canonical_db` | `/app/ext-db/stashbox-western-index/canonical.sqlite3` | **可选外部离线库**：欧美多版本影片主从归并去重库（`/api/canonical-status`）。 |
| `JAVDB_WESTERN_DB` | `javdb_western_db` | `/app/ext-db/javdb-western/index.sqlite3` | **可选外部离线库**：含 `javdb.com/v/` 链接的欧美影片预缓存磁链库。 |
| `STASH_LIBRARY_INDEX` | `library_index_db` | `/app/ext-db/stash-library/index.sqlite3` | 由 `library_index_build.py` 从纯文本 `.strm` 列表离线构建的在库对账索引库。 |
| `STASH_LIBRARY_STATE` | `library_pending_db` | `/app/ext-db/stash-library/pending.sqlite3` | 待冲刷写入 Stash 的在库绿标持久化队列库（服务自动生成）。 |
| `STASH_JHS_SYNC_DB` | `jhs_sync_db` | `/app/ext-db/stash-jhs-sync/state.sqlite3` | `jhs_sync.py` 维护的远端 JHS 状态本地镜像与增量游标库（自动生成）。 |

此外，`stash115_config.py` 还保留了若干**旧版宿主机迁移向后兼容只读变量**（新部署无需使用，优先使用上文标准变量或网页 UI）：
- `STASH_INTERNAL_ORIGIN` / `STASH_ORIGIN`：当未显式设置 `STASH_GRAPHQL_URL` 时，自动拼接 `/graphql` 作为 `stash.graphql_url`（`STASH_ORIGIN` 同时并入 `extra_allowed_origins`）。
- `STASH_API_KEY_FILE` / `JHS_CONFIG_FILE`：当 `STASH_API_KEY` 或 `JHS_PASSWORD` 为空时支持从挂载密钥文件读取。
- `M3U8_PROXY` / `JAPANESE_PROXY`：`OUTBOUND_PROXY` 为空时的历史代理变量别名。
- `JAVDB_WESTERN_TO_FOLDER`：`CD2_CLOUD_ROOT` 为空时自动按首个 `/` 拆分为 `cloud_root` 与 `offline_drop_rel`。
- `STASH_115_CLEANUP_SCRIPT` / `STASH_115_NORMALIZE_SCRIPT` / `STASH_115_PIPELINE_SCRIPT`：对应 `*_CMD` 为空时自动包装成标准脚本调用模板。

---

## 继续阅读

- 想掌握 **4 种批量转存操作、MissAV 动态扩展图文级安装步骤、5 个内置 CLI 运维命令及后处理 Webhook JSON 契约**？请前往 👉 [《全功能操作详解、后处理协议与内置 CLI 工具手册》](./user-guide-and-cli.md)
- 想查看 **3 类 Docker 部署拓扑、Nginx / Caddy / 群晖 / Lucky / Cloudflare Tunnel 反代模板与排障 FAQ**？请前往 👉 [《多场景部署拓扑、HTTPS 反代模板、备份迁移与故障排查 FAQ》](./deployment-and-troubleshooting.md)
