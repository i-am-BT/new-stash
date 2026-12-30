# AI 自动中文字幕流水线（可选模块）

本目录提供与 `stash-115` 详情页「立即翻译此片」按钮及内联播放器无缝对接的离线/在线 AI 中文字幕流水线。

## 核心特性
- **纯在线流抽音频（零网盘视频读取）**：优先抽取欧美 PornMz HLS 独立纯音轨（`#EXT-X-MEDIA:TYPE=AUDIO`）或日片 MissAV 最低码率流，支持独立 `AUDIO_PROXY`，不触发网盘下载风控。
- **每日自动额度 + 详情页最高优先级插队**：后台每日自动按「欧美最新入库优先 → 日片兜底」处理 `SUBTITLE_DAILY_AUTO_LIMIT`（默认 20）部，无在线源自动跳过不占额度；在 Stash 详情页点击 **「立即翻译此片」** 立即插队至队列首位且不消耗每日自动额度。
- **本地 GPU Whisper + 本地 LLM 共存**：`worker/server.py` 使用 `faster-whisper-large-v3-turbo (int8)` 识别语音并立即释放显存，随后单槽位调用任意 OpenAI 兼容本地 LLM 接口逐批翻译为自然简体中文字幕。
- **双端挂载**：生成 `<scene_id>.zh.vtt` 供 Stash Web 内联播放器自动无黑框白字描边加载（顶部可一键开关），同时可选通过本地 STRM 索引零扫盘定位影片目录并同步写入同名 UTF-8 `<原视频名>.srt` 供网盘/Emby/本地播放器直接使用。

## 主要环境变量

### 1. 调度端 `stash_subtitle_daily.py`
| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `STASH_GATEWAY_URL` | `http://127.0.0.1:9999` | Stash 同源网关地址 |
| `STASH_API_KEY` / `STASH_ENV_PATH` | `/docker/stash/.env` | Stash API Key 或 `.env` 路径 |
| `STASH_DB_PATH` | `/docker/stash/metadata/stash-go.sqlite` | Stash SQLite 只读路径 |
| `SUBTITLE_DIR` | `/var/lib/stash-115/subtitles` | 与 `stash-115` 共享的字幕及队列库目录 |
| `AI_WORKER_URL` | `http://127.0.0.1:8195` | GPU 翻译 Worker 地址 |
| `AUDIO_PROXY` | 空（直连） | 可选专用 HTTP/HTTPS 代理，仅用于抽取在线流音频 |
| `SUBTITLE_DAILY_AUTO_LIMIT` | `20` | 每日自动翻译上限（手动插队不计入） |
| `IN_LIBRARY_TAG_ID` | `0`（不限） | 可选：仅自动翻译带指定「已在库中」标签的影片 |
| `SUBTITLE_TAG_ID` | 空 | 可选：翻译完成后自动追加的「中文字幕」标签 ID |
| `CLOUD_MOUNT_ROOT` / `STRM_PREFIX` | 空（关闭） | 可选：开启后通过 `LIBRARY_INDEX_DB` 零扫盘写入同名 `.srt` |

### 2. GPU 翻译端 `worker/server.py`
| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `WHISPER_MODEL_DIR` | `./models/faster-whisper-large-v3-turbo` | CTranslate2 格式 Whisper 模型目录 |
| `WHISPER_DEVICE` / `WHISPER_COMPUTE_TYPE` | `cuda` / `int8` | 推理设备与量化精度 |
| `LLM_URL` / `LLM_MODEL` | `http://127.0.0.1:18291/v1/chat/completions` | OpenAI 兼容翻译模型接口与模型名 |
| `LISTEN_HOST` / `LISTEN_PORT` | `0.0.0.0` / `8195` | Worker 监听地址与端口 |
