# 注意事项、115 防风控死线与安全加固全书

📚 **文档导航**：[🏠 主 README 全景手册](../README.md) ｜ **🚨 防风控与安全全书（本文）** ｜ [⚙️ 58 项配置与环境变量字典](./configuration-reference.md) ｜ [📖 全功能操作与 CLI 手册](./user-guide-and-cli.md) ｜ [🚀 多拓扑部署、反代与排障 FAQ](./deployment-and-troubleshooting.md)

---

本文档完整汇总部署与日常运行 **new-stash（Stash + stash-115 + CloudDrive2 同源网关栈）** 时必须了解的 **四大维度、共计 28 条核心红线与避坑规范**。每条均按 **「结论红线 ➔ 底层代码/协议原因 ➔ ✅ 正确做法 vs ❌ 错误示范」** 结构展开，建议首次部署或迁移上线前完整通读第一章与第二章。

## 目录

- [A. 115 网盘与 CloudDrive2 防风控死线（7 条）](#a-115-网盘与-clouddrive2-防风控死线7-条)
  - [A.1 严禁将 115 / CloudDrive2 FUSE 目录设为 `STASH_LIBRARY_DIR`（容器 `/data`）](#a1-严禁将-115--clouddrive2-fuse-目录设为-stash_library_dir容器-data)
  - [A.2 媒体库必须保持空目录 `./library`（纯元数据模式）或纯本地 `.strm` 目录](#a2-媒体库必须保持空目录-library纯元数据模式或纯本地-strm-目录)
  - [A.3 `scan_depth=1` 顶层探测与单点 `stat` 零扫盘原理，且严禁填反 `cd2.cloud_root` 与 `paths.cd2_fuse_mount_root`](#a3-scan_depth1-顶层探测与单点-stat-零扫盘原理且严禁填反-cd2cloud_root-与-pathscd2_fuse_mount_root)
  - [A.4 `offline_drop_rel` 必须使用专用待处理收件箱目录，严禁指向数万部老片总库](#a4-offline_drop_rel-必须使用专用待处理收件箱目录严禁指向数万部老片总库)
  - [A.5 `postprocess.delay_seconds` 严禁盲目设 `0`，`poll_seconds` 保持温和轮询](#a5-postprocessdelay_seconds-严禁盲目设-0poll_seconds-保持温和轮询)
  - [A.6 M3U8 实际落盘目录严禁指向 FUSE 网盘挂载路径](#a6-m3u8-实际落盘目录严禁指向-fuse-网盘挂载路径)
  - [A.7 自定义后处理钩子脚本严禁编写全盘递归扫描逻辑](#a7-自定义后处理钩子脚本严禁编写全盘递归扫描逻辑)
- [B. 首次初始化、浏览器扩展与常见报错避坑（9 条）](#b-首次初始化浏览器扩展与常见报错避坑9-条)
  - [B.1 看不到顶部「任务中心」、分类看板与「转存到 115」按钮的两大原因](#b1-看不到顶部任务中心分类看板与转存到-115按钮的两大原因)
  - [B.2 打开任务中心或保存设置报 `HTTP 401 (stash login required)`](#b2-打开任务中心或保存设置报-http-401-stash-login-required)
  - [B.3 未生成填写 `Stash API Key` 导致转存后不自动打绿标、常驻 Worker 不工作](#b3-未生成填写-stash-api-key-导致转存后不自动打绿标常驻-worker-不工作)
  - [B.4 保存设置或提交任务报 `HTTP 403 (origin denied)`](#b4-保存设置或提交任务报-http-403-origin-denied)
  - [B.5 Docker 容器内填 `127.0.0.1` 的经典网络误区与代理 `Allow LAN` 要求](#b5-docker-容器内填-127001-的经典网络误区与代理-allow-lan-要求)
  - [B.6 各服务地址前后缀与认证凭证格式禁忌清单](#b6-各服务地址前后缀与认证凭证格式禁忌清单)
  - [B.7 【必读】MissAV 浏览器直连扩展必须从运行中的 Stash 动态接口下载，换域名/协议后必须重新下载重载](#b7-必读missav-浏览器直连扩展必须从运行中的-stash-动态接口下载换域名协议后必须重新下载重载)
  - [B.8 启用内置 `clouddrive2` Profile 时的 `19798` 端口初始化与 Linux `shared` 挂载要求](#b8-启用内置-clouddrive2-profile-时的-19798-端口初始化与-linux-shared-挂载要求)
  - [B.9 新空库起步认知预期（分类胶囊隐藏、Workers 双开关前提、欧美 StashDB 离线索引依赖）](#b9-新空库起步认知预期分类胶囊隐藏workers-双开关前提欧美-stashdb-离线索引依赖)
- [C. 密钥安全、主密钥加密与公网暴露安全（6 条）](#c-密钥安全主密钥加密与公网暴露安全6-条)
  - [C.1 `.env` 与 `data/stash-115/` 状态文件的 `0600` / `0700` 最小权限保护](#c1-env-与-datastash-115-状态文件的-0600--0700-最小权限保护)
  - [C.2 `STASH_115_MASTER_KEY` Fernet 落盘加密、迁移必备份死线与密钥失配防损毁机制](#c2-stash_115_master_key-fernet-落盘加密迁移必备份死线与密钥失配防损毁机制)
  - [C.3 公网暴露四重安全防线](#c3-公网暴露四重安全防线)
  - [C.4 默认锁死 Web UI 编辑 `postprocess.*_cmd` 命令模板的防容器 RCE 设计](#c4-默认锁死-web-ui-编辑-postprocess_cmd-命令模板的防容器-rce-设计)
  - [C.5 `shadow_readonly` 网页软开关与 `STASH_115_SHADOW_MODE=true` 宿主机硬锁](#c5-shadow_readonly-网页软开关与-stash_115_shadow_modetrue-宿主机硬锁)
  - [C.6 自动 `***` 脱敏保护与公开提 Issue 前的日志自查规范](#c6-自动--脱敏保护与公开提-issue-前的日志自查规范)
- [D. 资源占用、预取流量、配置优先级与备份升级（6 条）](#d-资源占用预取流量配置优先级与备份升级6-条)
  - [D.1 `flaresolverr` 容器内存峰值预警（500MB~1GB+）与小内存机器免启用方案](#d1-flaresolverr-容器内存峰值预警500mb1gb与小内存机器免启用方案)
  - [D.2 开启 `prefetch_enabled` 全量磁链预取对按量计费代理流量的影响](#d2-开启-prefetch_enabled-全量磁链预取对按量计费代理流量的影响)
  - [D.3 三层配置覆盖法则（`settings.json > .env > 默认值`）——为何改 `.env` 重启不生效？](#d3-三层配置覆盖法则settingsjson--env--默认值为何改-env-重启不生效)
  - [D.4 容器重启对执行中 `apply` 转存任务的主动中断防重放保护](#d4-容器重启对执行中-apply-转存任务的主动中断防重放保护)
  - [D.5 无损备份核心目录清单与 SQLite WAL 停机备份铁律](#d5-无损备份核心目录清单与-sqlite-wal-停机备份铁律)
  - [D.6 `command_hook` 非 Shell 直传参限制（禁用管道符）与升级后强刷浏览器缓存](#d6-command_hook-非-shell-直传参限制禁用管道符与升级后强刷浏览器缓存)

---

## A. 115 网盘与 CloudDrive2 防风控死线（7 条）

> [!CAUTION]
> **115 账号安全第一铁律**：115 网盘对短时间高频列举深层目录、并发随机读取大视频文件头部字节极为敏感。违反本节任一红线均可能在数分钟内触发 115 接口限流、弹验证码掉线甚至封禁账号。

### A.1 严禁将 115 / CloudDrive2 FUSE 目录设为 `STASH_LIBRARY_DIR`（容器 `/data`）

- **结论红线**：**绝对严禁**将 `.env` 中的 `STASH_LIBRARY_DIR`（映射到 `stash` 主程序容器内的 `/data`）指向 CloudDrive2 的 115 FUSE 挂载目录，也**绝对严禁**在 Stash 网页后台 `Settings -> Library` 中把任何 FUSE 网盘路径加入媒体库！
- **底层代码/协议原因**：Stash 原生媒体扫描器（Scanner）一旦发现 `/data` 下存在视频文件，会立即对全目录树递归遍历，并启动多线程并发调用 `ffprobe` / `ffmpeg` 读取每个大视频文件的头部/尾部元数据、计算 Phash/OSHASH 指纹、截取预览视频切片与雪碧图。通过 FUSE 挂载层转化后，这等同于在极短时间内向 115 云端发起成千上万次 HTTP Range 文件下载请求，几乎必触发 115 风控。
- **✅ 正确做法 vs ❌ 错误示范**：
  ```dotenv
  # ✅ 正确做法：保持指向本地空目录（纯元数据模式）或纯本地磁盘上的 .strm 目录
  STASH_LIBRARY_DIR=./library

  # ❌ 致命错误：切勿将 Stash 媒体库指向宿主机 CloudDrive2 的 115 FUSE 挂载点！
  # STASH_LIBRARY_DIR=/mnt/cd2/115
  ```

### A.2 媒体库必须保持空目录 `./library`（纯元数据模式）或纯本地 `.strm` 目录

- **结论红线**：`stash` 容器的 `/data` 只允许存放两类内容：**① 保持为空目录 `./library`（推荐的纯元数据资料库模式）**；**② 存放在本地物理硬盘上的 `.strm` 纯文本小文件目录**。
- **底层代码/协议原因**：
  - 在**纯元数据模式**下，影片元数据（番号、标题、封面、演员、标签）全部保存在本地 `metadata/stash-go.sqlite` 中；在线预览走浏览器客户端直连 123av / MissAV / 欧美源站 CDN，磁力下载走 `stash-115` 调用 CloudDrive2 gRPC `AddOfflineFiles` 控制面接口——**全生命周期对 115 FUSE 挂载目录是 0 次读取、0 次扫描**。
  - 若希望将已整理好的 115 影视库关联进媒体中心，也应由外部 STRM 生成工具在本地物理磁盘生成几十字节的 `.strm` 链接文本文件，绝不能直接把云端原盘目录喂给 Stash 扫描。
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **纯元数据追新 + 在线播放 + 一键转存**：保持 `STASH_LIBRARY_DIR=./library` 不动，直接用 `123av 增量爬虫` 导入元数据卡片。
  - ✅ **已有 STRM 影视库对账打绿标**：使用内置离线工具 `library_index_build.py` 解析 `.strm` 路径清单文本生成本地 SQLite 索引（详见 [全功能操作与 CLI 手册](./user-guide-and-cli.md#52-cli-1library_index_buildpy离线构建-strm-在库索引)），零网盘 I/O 完成万部影片在库绿标比对。
  - ❌ **错误示范**：为了省去生成 `.strm` 步骤，直接把 `/CloudNAS/115/影视库` 软链接进 `./library`。

### A.3 `scan_depth=1` 顶层探测与单点 `stat` 零扫盘原理，且严禁填反 `cd2.cloud_root` 与 `paths.cd2_fuse_mount_root`

- **结论红线**：可以放心点击系统设置中的「**测试 CD2 连接并探测云盘根路径**」与「**路径可达性自检**」按钮（100% 零扫盘风控）；但配置时**严禁将云端虚拟路径 `cd2.cloud_root` 与容器本地 FUSE 路径 `paths.cd2_fuse_mount_root` 填反**！
- **底层代码/协议原因**：
  - 在 `cd2_client/client.py` 中，探测按钮严格固定 `scan_depth=1`，仅对 CloudDrive2 虚拟根目录 `/` 调用一次单层 `GetSubFiles("/")` 读取顶层挂载点名称，**绝不踏入 115 网盘内部列举任何一级子目录**。
  - 在 `stash_115_service.py` 的 `/api/settings/test-paths` 中，路径自检仅对目标路径调用单点 `os.stat()` 检查目录存在性与读写位，**零 `scandir` / 零 `walk`**。
  - 系统采用**三域路径分离**设计：`cd2.cloud_root` 是发给 CloudDrive2 gRPC 服务端识别的**云端虚拟挂载名**；`paths.cd2_fuse_mount_root` 则是 `stash-115` 容器在开启自动后处理时访问本地 Linux VFS 的**容器内挂载路径**，二者语义完全不同。
- **✅ 正确做法 vs ❌ 错误示范**：
  ```text
  # ✅ 正确填法（点击「测试 CD2 连接并探测云盘根路径」可自动填入第 1 项）：
  第 1 组 - 云盘挂载根路径 (cd2.cloud_root)          : /115open(<你的115账号ID>)
  第 2 组 - 容器内 CD2 FUSE 挂载根目录 (cd2_fuse_mount_root) : /cd2-mount/115
  第 2 组 - 离线投递相对子目录 (offline_drop_rel)    : 已去除垃圾文件待刮削/未处理

  # ❌ 错误示范（把本地路径填进 cloud_root，或把相对目录带上了根前缀）：
  第 1 组 - 云盘挂载根路径 (cd2.cloud_root)          : /mnt/cd2/115          <-- ❌ 这是宿主机本地路径，CD2 gRPC 不认识！
  第 2 组 - 离线投递相对子目录 (offline_drop_rel)    : /cd2-mount/115/未处理  <-- ❌ 不要重复拼入前缀，观察下方实时推导预览框！
  ```

### A.4 `offline_drop_rel` 必须使用专用待处理收件箱目录，严禁指向数万部老片总库

- **结论红线**：第 2 组「离线投递相对子目录 (`paths.offline_drop_rel`)」必须指向 115 网盘中**专门用于接收新离线任务的独立“待整理收件箱”文件夹**，严禁直接填成已存放几千上万部历史影片的总目录。
- **底层代码/协议原因**：当未开启第 5 组「自动后处理」时，`stash-115` 仅投递磁链不读目录；但一旦开启自动后处理，`postprocess_drop_dirs()` 会在任务度过冷却期后对 `<cd2_fuse_mount_root>/<offline_drop_rel>` 执行单层 `os.scandir()` 来匹配新落盘的影片文件夹名。如果该目录里堆放了数万个历史文件夹，每次单层列目录都会迫使 CloudDrive2 拉取庞大的目录项列表；而使用**专用收件箱目录**（后处理整理完立即移入成品目录，收件箱常年保持空置或仅有几部待处理新片），单层 `scandir` 仅读取极少量条目，既快又安全。
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **正确做法**：在 115 网盘创建专用收件箱，如 `已去除垃圾文件待刮削/未处理` 或 `离线下载/Stash收件箱`。
  - ❌ **错误示范**：直接将 `offline_drop_rel` 设为 `我的影视总库`（内含 30,000 个历史子目录）。

### A.5 `postprocess.delay_seconds` 严禁盲目设 `0`，`poll_seconds` 保持温和轮询

- **结论红线**：开启第 5 组「离线后自动刮削后处理」时，「转存后冷却等待秒数 (`postprocess.delay_seconds`)」**切勿设为 `0`**（推荐保持 `300 ~ 600` 秒），「定点轮询周期秒数 (`postprocess.poll_seconds`)」建议保持 `15 ~ 60` 秒。
- **底层代码/协议原因**：
  1. 即使磁链在 115 云端瞬间秒传，CloudDrive2 通过事件流将云端新建目录同步刷新到本地 FUSE 目录树通常也有数秒至数十秒延迟；非秒传冷门磁链更需要云端下载耗时。若 `delay_seconds=0`，后处理线程会在提交离线后的下一秒立刻去 FUSE 收件箱轮询甚至在文件尚未完整同步时抢先触发移动与刮削，导致半成品报错或增加无意义的空轮询。
  2. 在 `postprocess_cycle()` 中内置了**空闲零打扰机制**：当数据库内不存在已过冷却期的 `waiting` 后处理任务时，线程直接跳过本轮休眠，**100% 不触碰 FUSE 目录**。保持 `delay_seconds=600`（10 分钟）+ `poll_seconds=15~60`，往往在冷却期结束后的第一次单层检查就能一次命中完成。
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **正确做法**：`delay_seconds = 600`（或 `300`），`poll_seconds = 15`（跨机挂载建议 `30` 或 `60`）。
  - ❌ **错误示范**：追求“秒级触发”将 `delay_seconds` 设为 `0`、同时把 `poll_seconds` 压到极限最小值。

### A.6 M3U8 实际落盘目录严禁指向 FUSE 网盘挂载路径

- **结论红线**：宿主机 `.env` 的 `M3U8_OUTPUT_DIR` 以及系统设置第 2 组的 `paths.m3u8_output_dir`（容器内默认 `/downloads/m3u8`），**必须指向本地物理硬盘（SSD / HDD / 本地 NAS 存储池）**，绝对严禁指向任何 CloudDrive2 / rclone FUSE 云盘目录！
- **底层代码/协议原因**：查看 `stash-115/m3u8_stream.py` 可知，抓取 123av HLS 视频流时，后台调用 `ffmpeg ... -c copy -movflags +faststart -f mp4` 持续并发拉取数百上千个 TS 分片高频顺序/随机写入 `.part.mp4` 临时文件，下载结束瞬间还需重新寻址回写 MP4 头部的 `moov` 索引原子（`+faststart`），且下载期间进度监控线程**每秒执行一次 `part.stat().st_size`**。FUSE 网盘挂载既不支持高效的随机覆盖写（`+faststart` 回写极易卡死损坏），高频小块写与每秒 `stat` 更会直接触发云盘接口异常风控。
- **✅ 正确做法 vs ❌ 错误示范**：
  ```dotenv
  # ✅ 正确做法：指向宿主机本地物理磁盘目录（容器内保持 /downloads/m3u8）
  M3U8_OUTPUT_DIR=./data/downloads/m3u8

  # ❌ 严重错误：将 M3U8 下载直接写往 115 FUSE 挂载路径！
  # M3U8_OUTPUT_DIR=/mnt/cd2/115/M3U8下载
  ```

### A.7 自定义后处理钩子脚本严禁编写全盘递归扫描逻辑

- **结论红线**：使用 `command_hook` 驱动编写自定义去广告或刮削脚本（`cleanup_cmd` / `normalize_cmd` / `pipeline_cmd`）时，脚本内部**必须且只能定点操作传入的单个新影片路径参数**（`{drop_path}` 或 `--only={folder_name}`），严禁在脚本里对整个 `/cd2-mount/115` 做全目录遍历。
- **底层代码/协议原因**：`stash-115` 已经通过单层收件箱匹配为你定位到了精确的单部影片文件夹 `{folder_name}` 和完整路径 `{drop_path}`。如果外部脚本忽视该参数，在每次回调时自行执行 `find /cd2-mount/115 -type f` 或调用刮削器扫描整个网盘根目录，批量转存 20 部影片就会触发 20 次全网盘递归遍历，瞬间引爆 115 风控。
- **✅ 正确做法 vs ❌ 错误示范**：
  ```bash
  # ✅ 正确做法：严格接收单目录参数定点处理当前这一部影片
  STASH_115_CLEANUP_CMD="bash /app/scripts/cleanup.sh {mode} -- {drop_path}"
  STASH_115_PIPELINE_CMD="bash /app/scripts/pipeline.sh --once {extra_flags} --only={folder_name}"

  # ❌ 致命错误：不限定 --only 单目录，让刮削器全盘递归扫描 FUSE 总目录
  # STASH_115_PIPELINE_CMD="my-scraper --scan-all /cd2-mount/115"
  ```

---

## B. 首次初始化、浏览器扩展与常见报错避坑（9 条）

> [!IMPORTANT]
> 新机器首次部署遇到“界面没变化”、“点按钮报 401/403”、“填了 `127.0.0.1` 连不上代理或 CD2”、“MissAV 提示安装扩展仍无法播放”，99% 都命中了本节以下 9 条初始化细节。

### B.1 看不到顶部「任务中心」、分类看板与「转存到 115」按钮的两大原因

- **结论红线**：部署完成后必须同时满足两点才能加载全部增强 UI：**① 通过 `stash-gateway` 网关入口端口（默认 `:9999`）访问**；**② 在 Stash `Settings -> Interface` 中勾选启用 `Custom JavaScript` 并按 `Ctrl + F5` 强制刷新**。
- **底层代码/协议原因**：
  1. Stash 官方容器出于初始洁净度考虑，全新初始化时默认未开启加载 `/root/.stash/custom.js` 的开关；未勾选 `Custom JavaScript` 前，前端不会注入任何任务中心、分类看板或转存按钮。
  2. 如果你自行修改编排绕过 `stash-gateway` 直接暴露并访问了 `stash` 主程序容器内部端口：一方面该容器根本没有 `/stash-115-api/*` 反向代理路由（所有 API 请求均返回 `404`）；另一方面 Stash 0.32 原生响应头带有极严格的 `Content-Security-Policy: ... child-src 'none'`，未经过 `stash-gateway`（`gateway/nginx.conf`）动态修补注入 `; frame-src 'self'`，所有同源内联播放器 iframe 都会被浏览器 CSP 强行拦截白屏！
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **正确做法**：浏览器访问 `stash-gateway` 映射的 `http://<服务器IP>:9999` ➔ 进入 `Settings -> Interface` 勾选 **`Custom JavaScript`** ➔ 按 `Ctrl + F5`（macOS 按 `Cmd + Shift + R`）强制刷新。
  - ❌ **错误示范**：在 `docker-compose.yml` 中给 `stash` 容器单独加 `ports: ["9998:9999"]` 并直接访问 `:9998`。

### B.2 打开任务中心或保存设置报 `HTTP 401 (stash login required)`

- **结论红线**：全新部署必须在 Stash 网页 `Settings -> Security` 中**设置登录用户名与密码（Username & Password）并重新登录**，绝不能让 Stash 处于“无密码裸奔”状态。
- **底层代码/协议原因**：`stash-115` 掌控着你的 115 网盘离线投递权限与系统核心配置。在 `stash_115_service.py` 的 `authenticate()` 鉴权中间件中，除 `/api/health` 健康检查与静态扩展下载外，所有 API 请求均强制提取浏览器的会话 `Cookie`（或请求头 `ApiKey`）向 Stash 核验有效登录会话（`valid_stash_auth`）。当全新 Stash 未设置密码时，浏览器不会携带任何有效认证会话 Cookie，`stash-115` 出于安全保护一律拒绝请求并返回 `HTTP 401 (stash login required)`。
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **正确做法**：首次进入 Stash 后，立即前往 `Settings -> Security`，填写 `Username` 与强 `Password` 保存，在弹出的登录页登录后再使用任务中心。
  - ❌ **错误示范**：认为局域网自用无需设密码，留空 Stash 账号密码导致所有 `/stash-115-api/*` 接口报 `401`。

### B.3 未生成填写 `Stash API Key` 导致转存后不自动打绿标、常驻 Worker 不工作

- **结论红线**：设好登录密码后，务必顺手在 `Settings -> Security -> API Key` 点击 **Generate** 生成密钥，并粘贴到「任务中心 -> 系统设置 -> 第 3 组 -> **Stash API Key**」保存（若日后在 Stash 中重置了 API Key，也必须同步更新此处）。
- **底层代码/协议原因**：当你在浏览器前台点击按钮时，`stash-115` 可以临时借用你当前浏览器的登录 `Cookie` 向 Stash GraphQL 查询影片信息；但**后台异步线程**（如离线转存成功后由后台队列异步冲刷写入「已在库中」绿标 `flush_pending`、以及独立容器 `stash-workers` 里的 4 大常驻守护进程）在执行时**没有任何浏览器 Cookie 上下文**，必须依赖持久化的 `stash.api_key` 才能调用 Stash GraphQL Mutation 写回标签、导入新番号或更新演员头像。
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **正确做法**：`Stash Settings -> Security -> API Key -> Generate` ➔ 复制 ➔ 粘贴至「任务中心 -> 系统设置 -> 第 3 组 `Stash API Key`」➔ 保存并点击第 4 组「网络与关联服务连通性自检」确认 `Stash GraphQL` 返回正常版本号。
  - ❌ **错误示范**：留空 `Stash API Key`，导致每次成功转存到 115 后影片卡片迟迟不亮绿标，下次批量转存又被重复选中。

### B.4 保存设置或提交任务报 `HTTP 403 (origin denied)`

- **结论红线**：保持系统设置第 3 组「**信任同源反代网关 (`stash.trust_same_origin_proxy`)**」处于开启状态；若在外层架设了自建 HTTPS 反向代理（Nginx / Caddy / Lucky / 群晖反代），**必须原样透传 `Host $http_host`、`X-Forwarded-Host` 与 `X-Forwarded-Proto $scheme` 请求头**。
- **底层代码/协议原因**：为防御跨站请求伪造（CSRF），`stash-115` 对所有 `POST / PUT / DELETE` 写请求严格执行 `is_origin_allowed()` 校验：提取浏览器发来的 `Origin` 头（例如 `https://stash.example.com` 或 `http://192.168.1.100:9999`），与网关收到的 `X-Forwarded-Host` / `Host` 及 `X-Forwarded-Proto` 比对。如果外层 Nginx 反代未写 `proxy_set_header Host $http_host;`（导致下游收到上游内网 `Host: 127.0.0.1:9999`），或者外层是 `https` 却漏传 `X-Forwarded-Proto https`，就会触发协议/主机名不匹配，直接返回 `HTTP 403 (origin denied)`。
- **✅ 正确做法 vs ❌ 错误示范**：
  ```nginx
  # ✅ 正确做法：外层 Nginx 反向代理完整透传同源校验头
  proxy_set_header Host $http_host;
  proxy_set_header X-Forwarded-Host $http_host;
  proxy_set_header X-Forwarded-Proto $scheme;

  # ❌ 错误示范：只写一行 proxy_pass http://127.0.0.1:9999; 不传 Host 与 Proto 头
  ```

### B.5 Docker 容器内填 `127.0.0.1` 的经典网络误区与代理 `Allow LAN` 要求

- **结论红线**：在「系统设置」或 `.env` 给 `stash-115` 配置 Stash、CloudDrive2、FlareSolverr 或出站 HTTP 代理地址时，**绝对不要填 `127.0.0.1` 或 `localhost`**！连接宿主机上的代理软件（Clash / Mihomo / Sing-box / v2ray）时，**必须开启代理软件的「允许局域网连接 (`Allow LAN`)」并放行宿主机防火墙端口**。
- **底层代码/协议原因**：在 Docker Bridge 网络隔离模型下，`stash-115` 容器有自己独立的网络命名空间，容器内的 `127.0.0.1` 永远指向 **`stash-115` 容器自身**（里面既没有跑 `:9999` 的 Stash，也没有跑 `:19798` 的宿主机 CD2 或 `:7890` 的宿主机 Clash）。`docker-compose.yml` 已自动注入 `host.docker.internal:host-gateway` 供容器访问宿主机，并建立了 `stash-net` 内部 DNS 供同栈容器按服务名互访。此外，若宿主机 Clash 未开启 `Allow LAN`（仅监听宿主机 `127.0.0.1:7890`），来自 Docker 网桥 `docker0` / `br-*` 的 `host.docker.internal:7890` 数据包仍会被拒绝（`Connection refused`）。
- **✅ 正确做法 vs ❌ 错误示范**：

| 访问目标位置 | ✅ 正确填法示例 | ❌ 错误填法（必然连接失败） |
| :--- | :--- | :--- |
| **同栈内置容器**（Stash / FlareSolverr / 内置 CD2） | `http://stash:9999/graphql`<br/>`http://flaresolverr:8191/v1`<br/>`clouddrive2:19798` | `http://127.0.0.1:9999/graphql`<br/>`http://localhost:8191/v1` |
| **同一台宿主机上的软件**（宿主机 CD2 / 宿主机 Clash，需开 `Allow LAN`） | `host.docker.internal:19798`<br/>`http://host.docker.internal:7890` | `127.0.0.1:19798`<br/>`http://127.0.0.1:7890` |
| **局域网另一台 NAS / 旁路由** | `192.168.1.100:19798`<br/>`http://192.168.1.2:7890` | 填了未开启局域网监听的目标 IP |

### B.6 各服务地址前后缀与认证凭证格式禁忌清单

- **结论红线**：不同协议组件的地址前后缀与认证字段有严格语法格式，填错一个前缀就会导致解析或握手失败。
- **底层代码/协议原因**：`cd2.grpc_addr` 传入的是原生 `grpc.insecure_channel(target_addr)`（要求纯 `host:port`，带 `http://` 会导致 gRPC DNS 解析失败）；`cd2.api_token` 在后端发请求时会自动加上 `Authorization: Bearer <token>`（手填 `Bearer ` 会变成双层 `Bearer Bearer ...` 鉴权失败）；FlareSolverr REST 接口只监听 `/v1` POST 路由；Stash GraphQL 只监听 `/graphql` 路由。
- **✅ 正确做法 vs ❌ 错误示范**：

| 配置项 | ✅ 正确格式示例 | ❌ 高频填错示范 |
| :--- | :--- | :--- |
| **CD2 gRPC 地址 (`cd2.grpc_addr`)** | `host.docker.internal:19798` 或 `192.168.1.100:19798` | `http://192.168.1.100:19798`（多加了 `http://`） |
| **CD2 API Token (`cd2.api_token`)** | `<你的API_Token>`（纯令牌本体字符串） | `Bearer <你的API_Token>`（多加了 `Bearer `） |
| **CD2 用户名 (`cd2.username`，密码模式)** | `user@example.com`（登录 `:19798` CD2 后台的账号） | `13800138000`（误填成了 115 网盘手机号） |
| **Stash GraphQL 地址 (`stash.graphql_url`)** | `http://stash:9999/graphql` | `http://stash:9999`（漏掉了末尾 `/graphql`） |
| **FlareSolverr 地址 (`network.flaresolverr_url`)** | `http://flaresolverr:8191/v1` | `http://flaresolverr:8191`（漏掉了末尾 `/v1`） |
| **统一出站代理 (`network.proxy_url`)** | `http://host.docker.internal:7890` | `host.docker.internal:7890`（漏掉了开头 `http://`） |

### B.7 【必读】MissAV 浏览器直连扩展必须从运行中的 Stash 动态接口下载，换域名/协议后必须重新下载重载

> [!WARNING]
> **切勿直接解压安装 GitHub 仓库源码树里的 `stash-115/stash-missav-direct-extension.zip`！** 源码中的 ZIP 只是不含任何发起方站点权限的静态基础模板，直接安装会导致浏览器 `declarativeNetRequest` 规则不触发，MissAV 依然报跨域/防盗链错误。

- **结论红线**：
  1. 首次安装 MissAV 客户端直连浏览器扩展时，**必须使用你日常看片实际访问的那个 Stash 网址（域名或 IPv4）**，在播放器报错提示处点击「**下载客户端直连扩展**」，或浏览器直接打开 `<当前Stash地址>/stash-115-api/av123/missav-direct-extension.zip` 下载；
  2. **每当你更换了访问 Stash 的地址**（例如：从局域网 `http://192.168.1.100:9999` 切换到公网反代域名 `https://stash.example.com`，或更换了新域名/新局域网 IP），**必须在新地址重新下载一次扩展 ZIP 解压覆盖，并在浏览器 `chrome://extensions/` 页面点击「刷新」重载扩展**！
  3. 请优先通过 **域名** 或 **IPv4 地址** 访问 Stash 下载该扩展（勿用带方括号的裸 IPv6 字面量）。
- **底层代码/协议原因**：
  - MissAV 的媒体流（`surrit.com` CDN）采用浏览器客户端直连播放（不耗费服务器中转流量），需要 Chromium Manifest V3 扩展通过 `declarativeNetRequest` (`modifyHeaders`) 为跨域请求补充防盗链请求头与 CORS 响应头。根据 Chromium MV3 安全规范，扩展要修改某个页面发起的网络请求，**必须同时在 `manifest.json` 的 `host_permissions` 中拥有该发起页面的 `{scheme}://{hostname}/*` 权限，且 `rules.json` 的 `initiatorDomains` 精确匹配该 `hostname`**。
  - 查看 `stash_115_service.py` 的 `_build_missav_extension_for_request()` 可知：每次请求 `/stash-115-api/av123/missav-direct-extension.zip` 时，后端会实时读取当前请求的 `X-Forwarded-Proto` / `scheme` 与 `X-Forwarded-Host` / `Host`（校验主机名满足 `[a-z0-9.-]+`），在内存中动态把当前 `{scheme}://{hostname}/*` 注入 `manifest.json` 并把 `[hostname]` 写入 `rules.json` 后即时打包下发（带 `Cache-Control: no-store`）。因此静态源码包无发起域权限，换域名/协议后旧包权限也不再匹配新域名。
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **正确做法**：日常用 `https://stash.example.com` 访问 ➔ 浏览器访问 `https://stash.example.com/stash-115-api/av123/missav-direct-extension.zip` 下载 ➔ 解压到本地固定目录 ➔ 打开 Chrome / Edge / 115 浏览器的 `chrome://extensions/` ➔ 开启右上角「开发者模式」 ➔ 点击「加载已解压的扩展程序」选择该解压文件夹（详细图文级步骤见 [全功能操作与 CLI 手册](./user-guide-and-cli.md#33-missav-客户端直连浏览器扩展安装与换域名重载完整指南)）。
  - ❌ **错误示范**：`git clone` 代码后直接把源码目录下的 `stash-115/stash-missav-direct-extension.zip` 解压拖进浏览器；或者在 `http://192.168.1.100:9999` 下载安装的扩展，切到 `https://stash.example.com` 后不重新下载更新。

### B.8 启用内置 `clouddrive2` Profile 时的 `19798` 端口初始化与 Linux `shared` 挂载要求

- **结论红线**：如果你宿主机原本没有装 CloudDrive2，打算启用本仓库内置的 `--profile clouddrive2` 容器，必须注意两个关键初始化步骤：**① 首次需通过 `docker-compose.override.yml` 临时映射 `127.0.0.1:19798:19798`（或 SSH 隧道）打开 CD2 网页扫码登录 115 并创建 API Token**；**② 若还需开启本地 FUSE 后处理，必须修改 `CD2_FUSE_HOST_DIR` 为独立共享目录并在 Linux 宿主机执行 `mount --make-rshared`**。
- **底层代码/协议原因**：
  1. 出于最小攻击面安全原则，`docker-compose.yml` 中的 `clouddrive2` 服务**默认没有配置 `ports:` 将 `19798` 暴露到宿主机公网网卡**（仅在 `stash-net` 容器内网供 `stash-115` 通过 `clouddrive2:19798` 访问）。全新启动时你必须先进入一次 CD2 Web 管理台挂载 115 网盘并生成 API Token。
  2. `clouddrive2` 容器卷声明了 `${CD2_FUSE_HOST_DIR:-./data/cd2-shared}:/CloudNAS:shared`，而 `.env.example` 默认为冷启动无 FUSE 模式填了 `CD2_FUSE_HOST_DIR=./data/cd2-empty`。在部分 Linux 发行版（或非 `shared` 挂载传播的分区）直接启动 `:shared` 绑定卷会报错 `path ... is mounted on ... but it is not a shared mount`。
- **✅ 正确做法 vs ❌ 错误示范**：
  ```bash
  # ✅ 正确做法（启用内置 clouddrive2 Profile 时）：
  # 1. 在 .env 中将 FUSE 共享目录改为独立路径（勿混用 cd2-empty 空桩）
  mkdir -p ./data/cd2-shared
  # 在宿主机确保挂载点具备 shared 传播属性（见部署分册第一章完整命令）：
  sudo mount --bind ./data/cd2-shared ./data/cd2-shared
  sudo mount --make-rshared ./data/cd2-shared

  # 2. 新建 docker-compose.override.yml 仅向本机或内网安全暴露 19798 管理口（配合 SSH 端口转发访问）
  cat > docker-compose.override.yml <<'EOF'
  services:
    clouddrive2:
      ports:
        - "127.0.0.1:19798:19798"
  EOF
  ```
  - ❌ **错误示范**：直接加 `COMPOSE_PROFILES=clouddrive2` 启动却不映射端口无法登录 CD2，或把 `0.0.0.0:19798:19798` 未设强密码直接裸露在公网云服务器上。

### B.9 新空库起步认知预期（分类胶囊隐藏、Workers 双开关前提、欧美 StashDB 离线索引依赖）

- **结论红线**：全新空库启动后，遇到以下三种现象均属**架构正常设计而非 Bug**：
  1. `/scenes` 顶部分类快捷看板起初只显示 `全部` 与 `欧美`，未显示 `有码 / 无码 / FC2 / 收藏影片` 胶囊；
  2. 在网页系统设置第 6 组勾选了 4 个「常驻 Worker」，但后台没有开始抓取入库；
  3. 欧美影片点击「欧美在线」能正常播放，但部分纯 StashDB 欧美影片点击「转存到 115」提示 `StashDB 本地索引未挂载或尚未收录该记录`。
- **底层代码/协议原因**：
  1. **零硬编码动态标签解析**：`resolve_shortcut_tags()` 与 `custom.js` 绝不硬编码任何 Tag ID，而是动态查询 Stash 数据库中是否存在名为 `有码`、`无码`、`FC2`、`收藏` 的标签。新空库尚未导入任何日本影片或建立上述标签前，前端会自动隐藏对应空胶囊；一旦通过 `123av 增量爬虫` 导入第一批影片自动建好标签，刷新页面胶囊即自动浮现！此外，「欧美」快捷看板按影片 URL 包含 `https://javdb.com/v/` 筛选。
  2. **常驻 Worker 双重开关前提**：系统设置第 6 组的 4 个复选框只是写入 `settings.json` 配置意图；实际拉起子进程的是独立容器 `stash-workers`（`worker_supervisor.py` 每 3 秒轮询一次 `settings.json`）。宿主机必须在 `.env` 配置 `COMPOSE_PROFILES=workers`（或 `docker compose --profile workers up -d`）启动该容器，网页开关才会生效。
  3. **欧美磁链解析与在线播放的解耦设计**：欧美在线播放（`western_playback.py`）直接实时按影片标题+演员+厂商检索 PornMz / FXPornHD / Eporner，零外部数据库依赖；而纯 StashDB 条目（不含 `javdb.com/v/` URL）的磁链解析函数 `resolve_stashbox()`（位于 `common/western_resolver.py`）设计上需先从可选挂载的离线索引库 `/app/ext-db/stashbox-western-index/index.sqlite3` 读取兼容检索番号（`compat_codes`）再去 BitSearch / BTDigg 搜索。新机器未挂载该外部离线索引库时会自动优雅提示未挂载，不影响日本全品类转存、含 JavDB 链接影片及全部在线播放功能。
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **新空库快速注入第一批日本影片元数据**：在 `.env` 设置 `COMPOSE_PROFILES=workers` 并 `docker compose up -d` ➔ 在网页系统设置填好 `Stash API Key` 与代理 ➔ 勾选第 6 组「常驻 Worker：123av 增量爬虫」与「演员日文名/头像补全」保存（或运行一次性定量导入 CLI `japanese_stash_import.py`）。
  - ❌ **错误示范**：未启动 `stash-workers` 容器就以为勾选网页 Worker 复选框能后台爬数据。

---

## C. 密钥安全、主密钥加密与公网暴露安全（6 条）

> [!WARNING]
> 本系统连接着你的 115 网盘令牌、Stash 管理密钥及可选容器命令钩子。若需在公网 VPS、异地组网或多人共享环境运行，请严格落实以下 6 条安全加固措施。

### C.1 `.env` 与 `data/stash-115/` 状态文件的 `0600` / `0700` 最小权限保护

- **结论红线**：创建 `.env` 后必须立即执行 `chmod 0600 .env`，且**绝对严禁**在排障时对项目根目录或 `./data` 目录执行 `chmod -R 777`！
- **底层代码/协议原因**：`stash115_config.py` 在落盘保存配置时，会自动以 `0700` 权限创建状态目录 `/app/state`（宿主机 `./data/stash-115`），并通过临时文件 `os.fchmod(fd, 0o600)` + `os.replace` 原子写入 `0600` 权限的 `settings.json`；各 SQLite 状态库（`queue.sqlite3`、`pending.sqlite3` 等）同样强制收紧为 `0600`。若宿主机人为对 `.env` 或 `./data` 执行 `chmod -R 777`，会导致同机其他低权限进程或容器可读出 `.env` 中的 `STASH_115_MASTER_KEY` 及数据库文件。
- **✅ 正确做法 vs ❌ 错误示范**：
  ```bash
  # ✅ 正确做法：收紧宿主机 .env 与状态目录权限
  cp .env.example .env
  chmod 0600 .env

  # ❌ 高危错误：切勿粗暴赋予全局读写权限
  # chmod -R 777 /opt/new-stash/data
  ```

### C.2 `STASH_115_MASTER_KEY` Fernet 落盘加密、迁移必备份死线与密钥失配防损毁机制

- **结论红线**：强烈建议在 `.env` 中配置高强度随机密钥 `STASH_115_MASTER_KEY` 开启落盘加密；一旦开启，**备份或跨机迁移 `settings.json` 时必须同时备份 `.env` 中的 `STASH_115_MASTER_KEY`（二者缺一不可）**！
- **底层代码/协议原因**：
  - 查看 `stash115_config.py` 的 `SECRET_FIELDS` 可知，系统托管了 **5 项核心敏感凭证**：`cd2.api_token`、`cd2.password`、`stash.api_key`、`jhs.password`、`sources.firecrawl_api_key`。
  - 当设置了 `STASH_115_MASTER_KEY`（支持标准 44 位 URL-safe Base64 Fernet Key，或任意长度高强度口令经 SHA-256 派生），这 5 项凭证在写入 `settings.json` 时全部自动加密为 `enc:v1:<Fernet密文>`，磁盘上零明文残留（可在系统设置顶部状态栏看到加密已启用标识）。
  - **密钥失配防擦除保护**：如果在迁移时忘记拷贝 `STASH_115_MASTER_KEY` 或填错了主密钥，`_read_persisted_file()` 解密失败时会自动从内存中剔除不可解密的覆写项以回退读取环境变量，**且在后续你点击网页保存其他普通设置时，`save_settings()` 会原封不动保留磁盘上原有的 `enc:v1:...` 密文绝不用空字符串覆盖擦除**！只要找回原 `STASH_115_MASTER_KEY` 重启即可无损恢复，或在网页密码框重新输入新凭证即可用新密钥重新加密。
- **✅ 正确做法 vs ❌ 错误示范**：
  ```bash
  # ✅ 正确做法：生成随机主密钥写入 .env，并将 .env 纳入加密备份包
  python3 -c "import secrets; print('STASH_115_MASTER_KEY=' + secrets.token_urlsafe(32))" >> .env
  ```
  - ❌ **错误示范**：重装系统只备份了 `./data/stash-115/settings.json`，把宿主机 `.env` 删了导致主密钥遗失，需要重新生成并输入全部 5 项 API Token/密码。

### C.3 公网暴露四重安全防线

- **结论红线**：严禁在公网云服务器（VPS）或具有公网 IP 的宽带上保持 `STASH_BIND_IP=0.0.0.0` 直接裸奔 HTTP 端口！公网访问必须落实**「本机回环绑定 + Stash 强密码 + 外部 HTTPS TLS 反代 + 接入层防护」**四重防线。
- **底层代码/协议原因**：HTTP 明文传输在公网环境下会导致你的 Stash 登录密码、会话 Cookie 及保存时提交的 CD2 API Token 在链路中被嗅探截获；而直接绑定 `0.0.0.0:9999` 还会绕过外层 Nginx / Caddy 的 TLS 与访问控制策略（Docker 自动写入 `iptables` `DOCKER-USER` / `DOCKER` 链，往往无视宿主机 `ufw` 默认规则直接对外暴露端口！）。
- **✅ 正确做法 vs ❌ 错误示范**：
  1. ✅ 在 `.env` 中强制收紧网关仅监听宿主机本地回环：
     ```dotenv
     STASH_BIND_IP=127.0.0.1
     STASH_HTTP_PORT=9999
     ```
  2. ✅ 在 Stash `Settings -> Security` 配置高复杂度随机密码；
  3. ✅ 使用 Nginx / Caddy / Cloudflare Tunnel 终结 HTTPS（TLS 1.2/1.3），转发至 `http://127.0.0.1:9999` 并完整传递 `Host`、`X-Forwarded-Host`、`X-Forwarded-Proto`、WebSocket `Upgrade` 头；
  4. ✅ 推荐在外层叠加 Cloudflare Access（Zero Trust 邮箱 OTP / OAuth 预鉴权）、Tailscale / WireGuard 异地组网或 Fail2ban 暴力破解封禁。
  - ❌ **错误示范**：公网 VPS 保持 `STASH_BIND_IP=0.0.0.0`，以为开了 `ufw enable` 就能挡住 Docker 映射端口，结果 `:9999` 全网裸奔。

### C.4 默认锁死 Web UI 编辑 `postprocess.*_cmd` 命令模板的防容器 RCE 设计

- **结论红线**：请保持 `.env` 中 `STASH_115_ALLOW_UI_CMD_EDIT=false` 的默认安全锁状态！优先使用 **`webhook` 回调驱动**，或仅通过宿主机 `.env` 文件配置 `STASH_115_CLEANUP_CMD` / `STASH_115_NORMALIZE_CMD` / `STASH_115_PIPELINE_CMD`。
- **底层代码/协议原因**：后处理的 `command_hook` 驱动会在 `stash-115` 容器内部直接执行外部程序。如果允许通过 Web API (`PUT /api/settings`) 随意修改这 3 条命令模板，一旦用户的浏览器会话或 Stash Web 密码在公网泄露，攻击者就能通过修改 `cleanup_cmd` 获得 `stash-115` 容器内的任意命令执行（RCE）权限。因此系统在**前端（输入框 `readOnly` 灰显）与后端（`save_settings()` 与 `merge_unsaved_for_test()` 强制忽略 `POSTPROCESS_CMD_KEYS`）**实施了双重硬锁定，并将每次设置修改记录入 `queue.sqlite3` 的 `settings_audit` 审计表中。
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **正确做法**：跨服务整理优先选 `webhook` 驱动；确需 `command_hook` 时在宿主机 `.env` 写好命令重启生效，保持 `STASH_115_ALLOW_UI_CMD_EDIT=false`。
  - ❌ **错误示范**：公网暴露环境下长期开启 `STASH_115_ALLOW_UI_CMD_EDIT=true`。

### C.5 `shadow_readonly` 网页软开关与 `STASH_115_SHADOW_MODE=true` 宿主机硬锁

- **结论红线**：新机器迁移对账、灰度测试或临时将资料库展示给他人只读浏览时，可开启「**影子只读保护模式 (`workers.shadow_readonly`)**」一键冻结全部外部写副作用；若发现网页上该复选框灰显不可取消且点击转存报 `409 当前处于影子灰度只读模式`，请检查宿主机环境变量是否设置了 `STASH_115_SHADOW_MODE=true` 硬锁（或 `STASH_115_DB_READONLY=true`）。
- **底层代码/协议原因**：系统提供两级只读锁：
  - **网页软开关（`workers.shadow_readonly`）**：可在系统设置第 6 组末尾随时勾选/取消（1 秒热生效）。开启期间，浏览影片、在线播放、第一阶段解析磁链预览、连通性自检全部正常可用；但**第二阶段提交 115 离线转存、M3U8 下载落盘、修改 JHS/Stash 状态标签、后台自动后处理、磁链预取以及 `stash-workers` 全部 4 个子进程均被强制拦截/停止**。
  - **宿主机环境变量硬锁（`STASH_115_SHADOW_MODE=true`）**：当宿主机容器环境变量注入该项为 `true` 时，`_normalize_config()` 会无条件强制 `shadow_readonly = True` 且前端自动 `disabled` 禁用复选框，任何拥有 Web 登录态的人都无法在网页上解除只读保护。
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **迁移演练标准姿势**：旧库迁入新机先勾选 `shadow_readonly` ➔ 测试 CD2 探测、路径自检、点一部影片测试磁链预览正常 ➔ 确认无误后取消勾选 `shadow_readonly` 保存，正式投入生产。
  - ❌ **错误示范**：排障时忘了自己开过 `shadow_readonly` 或宿主机配了 `STASH_115_SHADOW_MODE=true`，误以为 CD2 接口坏了。

### C.6 自动 `***` 脱敏保护与公开提 Issue 前的日志自查规范

- **结论红线**：虽然系统前端推导预览、任务日志与后台标准输出均已内置 `redact_sensitive_text()` 自动将 `/115open(<UID>)` 脱敏为 `/115open(***)`，但在 GitHub Issue、论坛或群聊粘贴排障信息前，**仍必须人工自查剔除 `.env` 明文密钥、Cookie、私有域名与公网 IP**。
- **底层代码/协议原因**：`stash115_config.py` 对 `115open(...)` / `115(...)` 括号内的账号标识做了正则替换脱敏，并对 `GET /api/settings` 的 5 项密码字段统一返回 `******` 掩码；但如果你直接在宿主机执行 `cat .env`、`docker inspect`、浏览器 F12 复制 `Cookie` 请求头或粘贴第三方反代访问日志，这些宿主机原始输出不受 Python 应用层脱敏器管辖。
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **正确做法**：贴日志前将私人域名替换为 `stash.example.com`、内网 IP 替换为 `192.168.1.100`、所有 Token/密钥替换为 `<REDACTED>`。
  - ❌ **错误示范**：直接将包含 `STASH_115_MASTER_KEY`、`CD2_API_TOKEN` 或浏览器 `Cookie` 的原始文本发到公开 Issue。

---

## D. 资源占用、预取流量、配置优先级与备份升级（6 条）

> [!TIP]
> 掌握以下 6 条运行期机制与维护铁律，可避免小内存机器 OOM、代理流量异常消耗、“改了 `.env` 不生效”的困惑以及热拷贝损坏 SQLite 数据库。

### D.1 `flaresolverr` 容器内存峰值预警（500MB~1GB+）与小内存机器免启用方案

- **结论红线**：如果你的 NAS 或轻量 VPS 物理内存仅有 **1GB ~ 2GB**，强烈建议**不要启用 `flaresolverr` Profile**，并将系统设置第 4 组的「FlareSolverr 地址」保持**留空**！
- **底层代码/协议原因**：`flaresolverr` 容器内部运行的是完整的无头 Chromium / Undetected-Chromedriver 浏览器实例，每次冷启动及过盾解析期间常驻与峰值内存高达 **500MB ~ 1GB 以上**。在本技术栈中，**只有 MissAV 这一个备用在线播放源需要调用 FlareSolverr**；核心的 115 磁力搜索（Sukebei / U9A9 / BitSearch / BTDigg）、CD2 离线转存、123av 主源多线路播放、M3U8 无损下载、欧美三源在线播放以及全部 4 大常驻 Worker **均完全不需要 FlareSolverr**！当 `flaresolverr_url` 留空时，`get_ui_bootstrap()` 会自动将 `missav_enabled` 置为 `false`，前端无感隐藏 MissAV 切换项，零报错、零额外内存开销。
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **1~2GB 小内存机器**：`COMPOSE_PROFILES` 不加 `flaresolverr`，`FLARESOLVERR_URL` 留空，畅享 123av 播放 + M3U8 + 115 转存。
  - ✅ **4GB+ 充裕内存机器**：按需开启 `COMPOSE_PROFILES=flaresolverr` 并填入 `http://flaresolverr:8191/v1` 解锁 MissAV 双源互补。
  - ❌ **错误示范**：在 1GB 内存无 Swap 的小鸡上强开 `stash` + `stash-115` + `stash-workers` + `flaresolverr` 全部容器导致系统 OOM 杀进程。

### D.2 开启 `prefetch_enabled` 全量磁链预取对按量计费代理流量的影响

- **结论红线**：使用**按流量计费（Pay-as-you-go / 轻量流量包）**代理节点的用户，请保持系统设置第 4 组「**启用番号磁链后台自动预取 (`sources.prefetch_enabled`)**」为**关闭（默认不勾选）**状态！
- **底层代码/协议原因**：
  - 默认关闭 `prefetch_enabled` 时，系统处于**按需查询（On-Demand）**模式：只有当你在网页上点开某部影片或发起批量转存、且本地 `queue.sqlite3` 尚未缓存该番号磁链时，才去请求一次 Sukebei + U9A9 并永久缓存结果，平时待机 **0 字节代理流量**。
  - 一旦勾选开启 `prefetch_enabled`，`prefetch_japanese_magnets()` 会按游标从 `japanese_db`（若已通过 123av 爬虫入库数万至十余万部日本番号）持续分批提取未索引番号送入后台解析线程，以单线程限速（Sukebei 约 3s/次、U9A9 约 1.5s/次）昼夜不停抓取全库网页/RSS，长期累计会产生可观的海外 HTTP 代理请求流量。
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **轻量流量包用户**：保持 `prefetch_enabled` 不勾选，随点随查（单部仅需 1~3 秒即可解析并缓存）。
  - ✅ **无限流量 / 大流量包用户想随时暂停预取**：在系统设置取消勾选 `prefetch_enabled` 点击保存，**1 秒内立即停止新批次入队**，已抓取的进度游标安全保存在 `magnet_prefetch_state` 表中，下次开启自动断点续抓。
  - ❌ **错误示范**：挂着昂贵的按量计费流量节点同时开启 `123av 增量爬虫`（全量回溯数十万番号及封面图）+ `番号磁链后台自动预取`。

### D.3 三层配置覆盖法则（`settings.json > .env > 默认值`）——为何改 `.env` 重启不生效？

- **结论红线**：**一旦你在网页「任务中心 -> 系统设置」点击过一次「保存配置并热重载」，全部 58 项业务配置的最高决策权即归属 `data/stash-115/settings.json`（Tier 1）**！此后去宿主机修改 `.env`（Tier 2）里的同名业务变量并重启容器，**不会覆盖**你在网页上保存过的值！
- **底层代码/协议原因**：查看 `stash115_config.py` 的 `ConfigCenter.get_config()` 合并公式：
  ```python
  merged = _normalize_config(_deep_merge(env_defaults(), persisted_settings_json))
  ```
  这是为了保证用户在可视化 UI 面板中热修改的代理、CD2 地址、开关在未来容器升级重建后依然持久保留，不被 `.env` 里的初始空值或旧模板倒退覆盖。
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **修改 58 项日常业务配置**（代理地址、CD2 地址/Token、云盘根路径、M3U8 超时、JHS 开关、Worker 开关、批量防误触阈值等）：**直接在网页「系统设置」里修改并点击「保存配置并热重载」**，1 秒内热生效，根本无需碰 `.env` 也无需重启容器！
  - ✅ **必须修改宿主机 `.env` 并执行 `docker compose up -d` 的底层容器参数**：宿主机监听 IP/端口（`STASH_BIND_IP` / `STASH_HTTP_PORT`）、宿主机目录挂载路径（`STASH_LIBRARY_DIR` / `M3U8_OUTPUT_DIR` / `CD2_FUSE_HOST_DIR` / `EXT_*_DB_DIR`）、`COMPOSE_PROFILES`、主加密密钥 `STASH_115_MASTER_KEY`、只读硬锁 `STASH_115_SHADOW_MODE`、命令解锁开关 `STASH_115_ALLOW_UI_CMD_EDIT` 以及默认锁定的 3 条 `STASH_115_*_CMD`。
  - ❌ **错误示范**：已经在网页保存过旧代理端口 `7890`，后来换了 `7893` 只去改 `.env` 里的 `OUTBOUND_PROXY` 重启容器，纳闷为什么网页里还是 `7890`（若想彻底重置回纯 `.env` 接管，需停机删除或移走 `./data/stash-115/settings.json`）。

### D.4 容器重启对执行中 `apply` 转存任务的主动中断防重放保护

- **结论红线**：尽量避免在批量转存任务正处于「正在提交 115 (`applying` / `running`)」的数秒窗口内强制重启 `stash-115` 容器；若在此期间发生重启，系统会将该执行中的 `apply` 任务**主动标记为 `failed`（提示 `服务重启，实际转存已中断；请核对 115 后重新确认`）**，这是刻意设计的防重复投递安全机制。
- **底层代码/协议原因**：查看 `stash_115_service.py` 的 `recover_jobs()`：
  - 对于无外部副作用的**第一阶段解析预览任务（`operation='preview'`）**，容器启动时会自动将其重置回 `queued` 无感断点恢复继续解析；
  - 但对于**第二阶段实际向 115 提交离线任务的 `operation='apply'`**，进程被 `SIGTERM`/`SIGKILL` 打断的瞬间，可能某条 gRPC `AddOfflineFiles` 请求已经送达 115 云端但尚未落库更新本地 `status='success'`。若重启后盲目自动重放整个 `apply` 批次，会向 115 重复提交离线任务。因此系统遵循**宁停勿乱（Fail-Safe）**原则主动中断，交由人工核对后在任务中心一键点击「重试失败」补交剩余未成功的条目。
- **✅ 正确做法 vs ❌ 错误示范**：
  - ✅ **升级/重启前习惯**：打开顶部「任务中心 -> 任务监控」，确认上方摘要卡片 `执行中任务 = 0` 后再执行 `docker compose up -d --build`。
  - ❌ **错误示范**：刚在批量弹窗点下「确认转存 50 部」不到 2 秒就去宿主机敲 `docker compose restart`。

### D.5 无损备份核心目录清单与 SQLite WAL 停机备份铁律

- **结论红线**：备份或跨机迁移本项目时，**严禁在容器运行状态下只复制 `.sqlite` / `.sqlite3` 单个主文件而遗漏同目录下的 `-wal` / `-shm` 日志文件**！执行打包备份前，**最稳妥的标准动作是先执行 `docker compose stop` 短暂停机几秒钟再 `tar` 打包**。
- **底层代码/协议原因**：Stash 主数据库（`metadata/stash-go.sqlite`）、`stash-115` 队列与磁链缓存库（`data/stash-115/queue.sqlite3`）以及 `ext-db` 下的全部状态数据库均显式开启了 `PRAGMA journal_mode=WAL`（预写式日志并发模式）。在容器运行写入期间，最新提交的事务数据暂存在旁边的 `*.sqlite3-wal` 文件中尚未 Checkpoint 合入主文件：
  - 如果你在不停机的情况下用脚本只拷贝了 `queue.sqlite3` 或 `stash-go.sqlite` 单文件，丢弃了 `-wal`，恢复后会丢失近期数据；
  - 如果你在高并发写入中途直接 `cp`/`tar` 整目录，可能读到主库页与 `-wal` 帧不一致的撕裂快照，严重时引发 `database disk image is malformed` 损坏！
- **✅ 正确做法 vs ❌ 错误示范**：
  ```bash
  # ✅ 正确做法：先优雅停机触发 SQLite WAL 完整落盘，打包核心目录 + .env 后立即恢复启动
  cd /path/to/new-stash
  docker compose stop
  umask 077
  tar -czf "../new-stash-backup-$(date +%F).tar.gz" \
    .env config metadata data/stash-115 data/ext-db library
  docker compose start

  # ❌ 致命错误：容器正在后台高频写入时，只手动拖走单个 stash-go.sqlite 文件且忘了备份 .env
  ```

### D.6 `command_hook` 非 Shell 直传参限制（禁用管道符）与升级后强刷浏览器缓存

- **结论红线**：
  1. 编写后处理 `command_hook` 命令模板（`cleanup_cmd` / `normalize_cmd` / `pipeline_cmd`）时，**绝对不能直接在模板字符串里写 `|`、`&&`、`||`、`>`、`;`、`$(...)` 等 Shell 管道与重定向语法**（复杂逻辑必须封装进 `.sh` 脚本文件，再用 `bash /path/to/script.sh {drop_path}` 调用）；
  2. 每次 `git pull` 拉取新版本升级后，若前端 `config/custom.js` 有更新，建议在浏览器按 `Ctrl + F5`（或移动端下拉强刷）确保立即加载最新脚本。
- **底层代码/协议原因**：
  1. 查看 `stash_115_service.py` 的 `_render_cmd_template()` 与 `run_postprocess_command()`：为了彻底杜绝因种子文件夹名含有空格、引号、括号甚至 `; rm -rf` 恶意字符引发的 **Shell 命令注入漏洞**，后端采用 `shlex.split(template)` 先分词、再逐个 Token 替换 `{drop_path}` 等占位符，最终以 `subprocess.run(argv)`（`shell=False`！）直接向操作系统 `execve` 传递参数数组。在 `shell=False` 模式下，如果你在模板里写了 `&&` 或 `>`，它们不会被当成 Shell 连接符，而是作为普通字符串参数原样传给第一个程序，导致脚本参数解析报错！
  2. `stash` 容器对 `/javascript`（即 `custom.js`）返回 `Cache-Control: no-cache` + `ETag`，桌面浏览器普通 `F5` 通常即可校验更新，但部分移动端浏览器或外层 CDN 缓存可能存在延迟，升级后做一次强刷最稳妥。
- **✅ 正确做法 vs ❌ 错误示范**：
  ```dotenv
  # ✅ 正确做法：将多步判断或重定向写进独立脚本，模板只写干净的程序 + 参数调用
  STASH_115_CLEANUP_CMD="bash /app/scripts/cleanup.sh {mode} -- {drop_path}"

  # ❌ 错误示范：在 command_hook 模板中直接书写 && 串联命令或 > 重定向（shell=False 下必失败！）
  # STASH_115_CLEANUP_CMD="cd {drop_path} && rm -f *.url > /tmp/clean.log"
  ```

---

## 继续阅读

- 需要查阅 **6 组 58 项可视化系统设置与全部底层环境变量** 的默认值与填法示例？请前往 👉 [《6 组 58 项可视化系统设置与环境变量逐项字典》](./configuration-reference.md)
- 需要了解 **MissAV 动态扩展安装细节、4 种批量转存、5 个内置 CLI 工具与 Webhook JSON 协议**？请前往 👉 [《全功能操作详解、后处理协议与内置 CLI 工具手册》](./user-guide-and-cli.md)
- 需要查看 **内置 `clouddrive2` 容器拓扑、Nginx / Caddy / 群晖 / Lucky / Cloudflare Tunnel 反代配置与 15+ 症状排障表**？请前往 👉 [《多场景部署拓扑、HTTPS 反代模板、备份迁移与故障排查 FAQ》](./deployment-and-troubleshooting.md)
