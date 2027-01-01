(() => {
  // Keep API requests on the Stash origin so the Stash login cookie is sent
  // whether the UI is opened by LAN IP, port, or an external reverse proxy.
  const apiBase = '/stash-115-api';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const sceneButtonId = 'javdb-115-transfer-link';
  const sceneActionBarId = 'stash-115-scene-actionbar';
  const commandDockId = 'stash-115-command-dock';
  const legacyFilterBatchDockId = 'stash-115-batch-dock';
  const legacySelectedBatchDockId = 'stash-115-selected-batch-dock';
  const batchButtonId = 'stash-115-batch-button';
  const selectedBatchButtonId = 'stash-115-selected-batch-button';
  const clearSelectionButtonId = 'stash-115-clear-selection-button';
  const pageSelectionToolbarId = 'stash-115-page-selection-toolbar';
  const selectPageButtonId = 'stash-115-select-page-button';
  const invertPageButtonId = 'stash-115-invert-page-button';
  const categoryBoardsId = 'stash-category-boards';
  const tagToggleId = 'stash-tag-multi-toggle';
  const tagBarId = 'stash-tag-multi-bar';
  const av123ButtonId = 'av123-playback-button';
  const subtitleTranslateButtonId = 'stash-115-subtitle-translate-btn';
  const av123NoFileId = 'av123-no-file-playback';
  const av123OverlayId = 'av123-player-overlay';
  const av123ScrollLockClass = 'stash-av123-scroll-lock';
  const modalId = 'stash-115-modal';
  const confirmModalId = 'stash-115-confirm-modal';
  const taskCenterNavId = 'stash-task-center-nav';
  const taskCenterModalId = 'stash-task-center-modal';
  const privacyModeSlotClass = 'stash-privacy-mode-slot';
  const privacyModeHiddenClass = 'stash-privacy-mode-hidden';
  const mobileNavQuickClass = 's115-mobile-nav-quick';
  const jhsGlobalStatusErrorId = 'stash-jhs-global-status-error';
  const libraryBadgeClass = 'stash-library-cover-badge';

  const pluginSettingsShortcutId = 'stash-115-plugin-settings-shortcut';
  const commandDockOccludedClass = 'is-occluded-by-native';

  const ownUiSelector = '[data-s115-ui="1"],' + [
    commandDockId, sceneActionBarId, sceneButtonId, batchButtonId,
    selectedBatchButtonId, clearSelectionButtonId, pageSelectionToolbarId,
    selectPageButtonId, invertPageButtonId,
    categoryBoardsId, tagToggleId, tagBarId, av123ButtonId, av123NoFileId,
    av123OverlayId, modalId, confirmModalId, taskCenterNavId, taskCenterModalId,
    pluginSettingsShortcutId, jhsGlobalStatusErrorId,
  ].map(id => `#${id}`).join(',')
    + `,#stash-jhs-status-buttons,.stash-library-card-status,.${privacyModeSlotClass},.${privacyModeHiddenClass},.${mobileNavQuickClass},`
    + `.${libraryBadgeClass},.stash-settings-popover`;

  const GENERIC_SEARCH_PLACEHOLDERS = new Set(['搜索...', '搜索…', 'Search...', 'Search…']);

  const libraryBadgeCacheKey = 'stash115.libraryScenes.v1';
  const jhsMarkerCacheKey = 'stash115.jhsMarkers.v3';
  const sceneListReturnStorageKey = 'stash115.sceneListReturn.v1';
  const privacyModeStorageKey = 'stash115.privacyMode.v1';
  const themeStorageKey = 'stash115.theme.v1';
  const commandDockMinStorageKey = 'stash115.commandDockMin.v1';
  const libraryBadgeCacheTtl = 30 * 1000;

  const VALID_THEMES = ['linear', 'infuse', 'emerald'];
  const SETTINGS_GROUPS = [
    { key: 'cd2', label: 'CloudDrive2 连接', shortLabel: 'CD2 连接', icon: 'cloud', desc: 'gRPC 通道、认证令牌与顶层云盘挂载点探测' },
    { key: 'paths', label: '目录与路径映射', shortLabel: '目录映射', icon: 'folder', desc: '离线投递收件箱、M3U8 落盘目录与双域实时路径推导' },
    { key: 'stash', label: 'Stash 联动与安全', shortLabel: 'Stash 安全', icon: 'shield', desc: 'GraphQL 接口、API Key、只读 SQLite 加速与同源反代保护' },
    { key: 'network', label: '网络与解析源', shortLabel: '网络解析', icon: 'globe', desc: '出站代理、FlareSolverr、三源在线播放与磁链解析预取' },
    { key: 'postprocess', label: '后处理与打标', shortLabel: '后处理打标', icon: 'sparkles', desc: '在库绿标自动防重与离线完成后的命令钩子 / Webhook 流水线' },
    { key: 'jhs', label: 'JHS 与常驻任务', shortLabel: 'JHS 与任务', icon: 'layers', desc: 'JHS 五态看板双向协同、4 大常驻守护进程与影子只读演练锁' },
    { key: 'ai_subtitle', label: 'AI 字幕与翻译', shortLabel: 'AI 字幕', icon: 'subtitles', desc: '配置 ASR 语音识别与 LLM 翻译 API 或自建 GPU Worker' },
  ];

  let libraryBadgeTagName = '已在库中';
  let m3u8DisplayLabel = 'M3U8 下载目录';
  let jhsStatusLabels = {
    hasDown: '已在库中',
    hasWatch: '已观看',
    filter: '质量差',
    favorite: '收藏',
    hasFail: '下载失败',
  };
  let uiFeatures = {
    cd2_enabled: true,
    jhs_enabled: true,
    postprocess_enabled: true,
    library_marker_enabled: true,
    western_playback_enabled: true,
    missav_enabled: true,
    m3u8_enabled: true,
    shadow_readonly: false,
    allow_ui_cmd_edit: false,
  };
  let batchLimits = {
    filter_confirm_threshold: 500,
    max_filter_batch_size: 2000,
    max_selection_size: 1000,
  };
  let shortcutTagIds = {
    '有码': '',
    '无码': '',
    'FC2': '',
    '收藏': '',
  };
  let shortcutTagsGqlPending = null;
  let shortcutTagsGqlAttemptedAt = 0;
  let uiBootstrapLoaded = false;
  let uiBootstrapPending = null;
  let uiBootstrapCooldownUntil = 0;
  let lastSawLoginRoute = false;

  let taskCenterActiveTab = 'tasks';
  let activeSettingsGroup = 'cd2';
  let settingsSearchQuery = '';
  let settingsTabBeforeSearch = '';
  let taskMonitorStatusFilter = 'all';
  let taskMonitorStreamFilter = 'batches';
  let settingsState = null;
  let settingsLoading = false;
  let settingsBaselineMap = null;
  let settingsSaveFeedbackText = '';
  let pollTimer = null;
  let taskCenterTimer = null;
  let taskCenterPending = false;
  let taskCenterOpen = false;
  let taskCenterStarted = false;
  let taskCenterPayload = null;
  let activeJobId = '';
  let av123RequestSerial = 0;
  let av123EscapeHandler = null;
  let av123LastPlaybackMeta = null;
  let librarySceneIds = null;
  let librarySceneIdsFetchedAt = 0;
  let libraryBadgeRefreshTimer = null;
  let libraryBadgeSuccessSignature = '';
  let stopSceneListReturnRestore = null;
  const optimisticLibrarySceneIds = new Set();
  let jhsStatusByScene = null;

  const jhsCheckedSceneIds = new Set();
  let jhsMarkersFetchedAt = 0;
  let jhsMarkersPending = null;
  let jhsMarkersPendingIds = new Set();
  let jhsMarkersForceRefresh = true;
  let jhsSceneRequestedFor = '';
  let jhsSceneRequestPending = null;
  let tagSelectionMode = false;
  let tagSelectionSceneId = '';
  const selectedTags = new Map();

  let privacyMode = false;
  let currentTheme = 'linear';
  let commandDockMinimized = false;
  let lastKnownSelectedCount = 0;

  try { privacyMode = window.localStorage.getItem(privacyModeStorageKey) === '1'; } catch (_) {}
  try {
    const storedTheme = window.localStorage.getItem(themeStorageKey);
    if (VALID_THEMES.includes(storedTheme)) currentTheme = storedTheme;
  } catch (_) {}
  try { commandDockMinimized = window.localStorage.getItem(commandDockMinStorageKey) === '1'; } catch (_) {}

  document.documentElement.classList.toggle('stash-privacy-mode', privacyMode);
  document.documentElement.setAttribute('data-s115-theme', currentTheme);

  function taskCenterElement(tag, className = '', text = '') {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== '' && text !== null && text !== undefined) element.textContent = String(text);
    return element;
  }

  function markOwnUi(element) {
    if (element) element.dataset.s115Ui = '1';
    return element;
  }

  const ICON_PATHS = {
    tasks: ['M4 5.5A1.5 1.5 0 0 1 5.5 4h3A1.5 1.5 0 0 1 10 5.5v3A1.5 1.5 0 0 1 8.5 10h-3A1.5 1.5 0 0 1 4 8.5v-3Z', 'M12 5.5A1.5 1.5 0 0 1 13.5 4h5A1.5 1.5 0 0 1 20 5.5v3A1.5 1.5 0 0 1 18.5 10h-5A1.5 1.5 0 0 1 12 8.5v-3Z', 'M4 15.5A1.5 1.5 0 0 1 5.5 14h5A1.5 1.5 0 0 1 12 15.5v3A1.5 1.5 0 0 1 10.5 20h-5A1.5 1.5 0 0 1 4 18.5v-3Z', 'M14 15.5a1.5 1.5 0 0 1 1.5-1.5h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3a1.5 1.5 0 0 1-1.5-1.5v-3Z'],
    gear: ['M12 8.75a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5Z', 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z'],
    cloud: ['M17.5 19H7a4.5 4.5 0 0 1-.42-8.98A6.002 6.002 0 0 1 18.3 8.4 4.002 4.002 0 0 1 17.5 19Z'],
    folder: ['M3 7.5A2.5 2.5 0 0 1 5.5 5h3.38c.66 0 1.3.26 1.77.73l1.12 1.12c.28.28.66.44 1.06.44H18.5A2.5 2.5 0 0 1 21 9.79v7.71A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5v-10Z'],
    shield: ['M12 3l7 3.2v5.3c0 4.52-2.98 8.67-7 9.9-4.02-1.23-7-5.38-7-9.9V6.2L12 3Z'],
    globe: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M3.6 9h16.8', 'M3.6 15h16.8', 'M12 3a13.5 13.5 0 0 1 0 18', 'M12 3a13.5 13.5 0 0 0 0 18'],
    sparkles: ['M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3Z', 'M18.5 15l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1Z'],
    layers: ['M12 4L3.5 8.5 12 13l8.5-4.5L12 4Z', 'M3.5 12.5L12 17l8.5-4.5', 'M3.5 16.5L12 21l8.5-4.5'],
    subtitles: ['M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13Z', 'M7.5 14h4', 'M13.5 14h3', 'M7.5 10.5h9'],
    search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z', 'M20 20l-3.8-3.8'],
    close: ['M6 6l12 12', 'M18 6L6 18'],
    refresh: ['M20 11a8 8 0 1 0 2.1 5.4', 'M20 4v7h-7'],
    bolt: ['M13 2L4.5 13.5H12L11 22l8.5-11.5H12L13 2Z'],
    play: ['M8 5.5v13l11-6.5-11-6.5Z'],
    tag: ['M9.5 4L7.5 20', 'M16.5 4l-2 16', 'M4.5 9.5h15', 'M4 14.5h15'],
    chevronDown: ['M6 9l6 6 6-6'],
    chevronUp: ['M6 15l6-6 6 6'],
    chevronRight: ['M9 6l6 6-6 6'],
    external: ['M14 4h6v6', 'M20 4l-9.5 9.5', 'M18 13.5V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V7.5A1.5 1.5 0 0 1 5 6h5.5'],
    lock: ['M7.5 11V7.5a4.5 4.5 0 0 1 9 0V11', 'M6 11h12a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 18 21H6a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 6 11Z'],
    palette: ['M12 3a9 9 0 0 0 0 18 1.8 1.8 0 0 0 1.8-1.8c0-.46-.18-.88-.47-1.2a1.78 1.78 0 0 1 1.33-2.98H16a5 5 0 0 0 5-5c0-3.87-4.03-7.02-9-7.02Z'],
    eye: ['M2.2 12S5.8 5.5 12 5.5 21.8 12 21.8 12 18.2 18.5 12 18.5 2.2 12 2.2 12Z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'],
    eyeOff: ['M3 3l18 18', 'M10.6 10.6a2 2 0 0 0 2.8 2.8', 'M9.9 5.8A9.8 9.8 0 0 1 12 5.5c6.2 0 9.8 6.5 9.8 6.5a17.2 17.2 0 0 1-3.2 4.2', 'M6.3 6.3C3.8 8.1 2.2 12 2.2 12s3.6 6.5 9.8 6.5c1.5 0 2.8-.3 4-.9'],
  };

  function createSvgIcon(name, size = 15, className = '') {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    if (className) svg.setAttribute('class', className);
    const filled = name === 'play';
    (ICON_PATHS[name] || ICON_PATHS.tasks).forEach(d => {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      if (filled) {
        path.setAttribute('fill', 'currentColor');
      } else {
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', 'currentColor');
        path.setAttribute('stroke-width', '1.85');
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
      }
      svg.appendChild(path);
    });
    return svg;
  }

  const themeStyle = document.createElement('style');
  markOwnUi(themeStyle);
  themeStyle.dataset.stash115Theme = currentTheme;
  themeStyle.textContent = `
    :root,
    :root[data-s115-theme="linear"] {
      --s115-font-sans: Inter, -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", system-ui, sans-serif;
      --s115-font-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Monaco, Consolas, monospace;
      --s115-bg: #090b10;
      --s115-bg-soft: #0d1117;
      --s115-body-bg:
        radial-gradient(960px 480px at 15% -10%, rgba(94, 106, 210, 0.14), transparent 62%),
        radial-gradient(780px 420px at 88% -6%, rgba(56, 139, 253, 0.09), transparent 58%),
        linear-gradient(180deg, #0d1017 0%, #090b10 55%, #07090d 100%);
      --s115-surface: rgba(17, 20, 29, 0.88);
      --s115-surface-solid: #11141d;
      --s115-surface-raised: #171b26;
      --s115-surface-sidebar: rgba(12, 14, 21, 0.94);
      --s115-surface-card: linear-gradient(180deg, #151924 0%, #0f121a 100%);
      --s115-surface-input: rgba(9, 11, 17, 0.86);
      --s115-backdrop: blur(20px) saturate(145%);
      --s115-border: rgba(255, 255, 255, 0.085);
      --s115-border-strong: rgba(118, 132, 235, 0.38);
      --s115-specular: inset 0 1px 0 rgba(255, 255, 255, 0.065);
      --s115-text: #f3f5f9;
      --s115-text-secondary: #c5cddb;
      --s115-muted: #8b95a7;
      --s115-accent: #5e6ad2;
      --s115-accent-bright: #818cf8;
      --s115-accent-soft: rgba(94, 106, 210, 0.18);
      --s115-accent-grad: linear-gradient(180deg, #6975e0 0%, #4e5ac0 100%);
      --s115-accent-grad-hover: linear-gradient(180deg, #7884ec 0%, #5865cf 100%);
      --s115-accent-border: rgba(135, 148, 250, 0.55);
      --s115-accent-glow: 0 8px 24px rgba(94, 106, 210, 0.34);
      --s115-accent-fg: #ffffff;
      --s115-link: #93a4ff;
      --s115-link-hover: #c3cdff;
      --s115-success: #34d399;
      --s115-warning: #f59e0b;
      --s115-danger: #f87171;
      --s115-radius-card: 12px;
      --s115-radius-shell: 16px;
      --s115-radius-ctrl: 8px;
      --s115-radius-pill: 999px;
      --s115-shadow-card: 0 0 0 1px rgba(255, 255, 255, 0.07), 0 12px 28px rgba(0, 0, 0, 0.34);
      --s115-shadow-card-hover: 0 0 0 1px rgba(129, 140, 248, 0.48), 0 18px 40px rgba(0, 0, 0, 0.48);
      --s115-shadow-shell: 0 28px 80px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.07);
      --s115-shadow-dock: 0 18px 46px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(255, 255, 255, 0.09);
    }

    :root[data-s115-theme="infuse"] {
      --s115-bg: #08080a;
      --s115-bg-soft: #121318;
      --s115-body-bg:
        radial-gradient(960px 500px at 22% -10%, rgba(245, 166, 35, 0.11), transparent 64%),
        radial-gradient(840px 460px at 85% 0%, rgba(255, 255, 255, 0.045), transparent 60%),
        linear-gradient(180deg, #111216 0%, #09090c 56%, #060608 100%);
      --s115-surface: rgba(24, 24, 30, 0.76);
      --s115-surface-solid: #16171d;
      --s115-surface-raised: #1e2028;
      --s115-surface-sidebar: rgba(16, 16, 21, 0.84);
      --s115-surface-card: linear-gradient(180deg, #1a1b22 0%, #111217 100%);
      --s115-surface-input: rgba(10, 10, 14, 0.78);
      --s115-backdrop: blur(32px) saturate(180%);
      --s115-border: rgba(255, 255, 255, 0.10);
      --s115-border-strong: rgba(245, 166, 35, 0.44);
      --s115-specular: inset 0 1px 0 rgba(255, 255, 255, 0.09);
      --s115-text: #f8fafc;
      --s115-text-secondary: #d4d8e2;
      --s115-muted: #989eae;
      --s115-accent: #e59518;
      --s115-accent-bright: #fbbf24;
      --s115-accent-soft: rgba(245, 166, 35, 0.18);
      --s115-accent-grad: linear-gradient(180deg, #f0a224 0%, #c97a0b 100%);
      --s115-accent-grad-hover: linear-gradient(180deg, #f8b038 0%, #da8812 100%);
      --s115-accent-border: rgba(252, 196, 85, 0.58);
      --s115-accent-glow: 0 10px 28px rgba(235, 148, 18, 0.34);
      --s115-accent-fg: #ffffff;
      --s115-link: #fbbf24;
      --s115-link-hover: #fde68a;
      --s115-radius-card: 16px;
      --s115-radius-shell: 22px;
      --s115-radius-ctrl: 11px;
      --s115-radius-pill: 999px;
      --s115-shadow-card: 0 0 0 1px rgba(255, 255, 255, 0.08), 0 16px 36px rgba(0, 0, 0, 0.45);
      --s115-shadow-card-hover: 0 0 0 1px rgba(251, 191, 36, 0.52), 0 24px 48px rgba(0, 0, 0, 0.58);
      --s115-shadow-shell: 0 32px 92px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255, 255, 255, 0.09);
      --s115-shadow-dock: 0 22px 54px rgba(0, 0, 0, 0.68), inset 0 1px 0 rgba(255, 255, 255, 0.11);
    }

    :root[data-s115-theme="emerald"] {
      --s115-bg: #071018;
      --s115-bg-soft: #0c1824;
      --s115-body-bg:
        radial-gradient(980px 520px at 10% -8%, rgba(56, 189, 248, 0.14), transparent 62%),
        radial-gradient(880px 480px at 92% -4%, rgba(45, 212, 191, 0.13), transparent 58%),
        linear-gradient(180deg, #0b1723 0%, #071018 54%, #050c12 100%);
      --s115-surface: rgba(13, 25, 38, 0.85);
      --s115-surface-solid: #0e1b29;
      --s115-surface-raised: #142536;
      --s115-surface-sidebar: rgba(9, 18, 28, 0.92);
      --s115-surface-card: linear-gradient(180deg, #132334 0%, #0c1723 100%);
      --s115-surface-input: rgba(7, 14, 22, 0.84);
      --s115-backdrop: blur(24px) saturate(160%);
      --s115-border: rgba(148, 197, 232, 0.14);
      --s115-border-strong: rgba(45, 212, 191, 0.42);
      --s115-specular: inset 0 1px 0 rgba(255, 255, 255, 0.075);
      --s115-text: #f0f7fb;
      --s115-text-secondary: #c2d6e6;
      --s115-muted: #86a0b5;
      --s115-accent: #0d9488;
      --s115-accent-bright: #2dd4bf;
      --s115-accent-soft: rgba(45, 212, 191, 0.17);
      --s115-accent-grad: linear-gradient(135deg, #0284c7 0%, #0d9488 100%);
      --s115-accent-grad-hover: linear-gradient(135deg, #0ea5e9 0%, #14b8a6 100%);
      --s115-accent-border: rgba(94, 234, 212, 0.52);
      --s115-accent-glow: 0 10px 26px rgba(20, 184, 166, 0.32);
      --s115-accent-fg: #ffffff;
      --s115-link: #5eead4;
      --s115-link-hover: #99f6e4;
      --s115-radius-card: 14px;
      --s115-radius-shell: 18px;
      --s115-radius-ctrl: 10px;
      --s115-radius-pill: 999px;
      --s115-shadow-card: 0 0 0 1px rgba(148, 197, 232, 0.13), 0 14px 32px rgba(0, 0, 0, 0.38);
      --s115-shadow-card-hover: 0 0 0 1px rgba(45, 212, 191, 0.5), 0 20px 44px rgba(0, 0, 0, 0.52);
      --s115-shadow-shell: 0 30px 84px rgba(0, 0, 0, 0.74), inset 0 1px 0 rgba(255, 255, 255, 0.08);
      --s115-shadow-dock: 0 20px 50px rgba(0, 0, 0, 0.64), inset 0 1px 0 rgba(255, 255, 255, 0.09);
    }

    html { color-scheme: dark; background: var(--s115-bg); }
    body {
      font-family: var(--s115-font-sans);
      background: var(--s115-body-bg);
      background-attachment: fixed;
      color: var(--s115-text);
      letter-spacing: 0.004em;
    }
    ::selection { background: var(--s115-accent-soft); color: #fff; }
    * { scrollbar-width: thin; scrollbar-color: rgba(140, 155, 178, 0.28) transparent; }
    ::-webkit-scrollbar { width: 9px; height: 9px; }
    ::-webkit-scrollbar-thumb { background: rgba(140, 155, 178, 0.26); border: 2px solid transparent; border-radius: 999px; background-clip: padding-box; }
    ::-webkit-scrollbar-thumb:hover { background: rgba(165, 182, 208, 0.42); border: 2px solid transparent; background-clip: padding-box; }
    :where(a, button, input, select, textarea, [tabindex]):focus-visible { outline: 2px solid var(--s115-accent-bright); outline-offset: 2px; }
    a { color: var(--s115-link); }
    a:hover { color: var(--s115-link-hover); }

    /* Native Stash Chrome Clean Integration (Zero Poster Overlay Pollution) */
    .top-nav.navbar { background: var(--s115-surface) !important; border-bottom: 1px solid var(--s115-border); box-shadow: 0 8px 28px rgba(0, 0, 0, 0.32); backdrop-filter: var(--s115-backdrop); -webkit-backdrop-filter: var(--s115-backdrop); }
    .top-nav .navbar-collapse.bg-dark { background: transparent !important; }
    .top-nav .navbar-brand .brand-link { display: inline-flex !important; align-items: center; gap: 7px; min-height: 36px; padding: 0 13px !important; border: 1px solid var(--s115-border-strong) !important; border-radius: var(--s115-radius-ctrl) !important; background: var(--s115-surface-raised) !important; color: var(--s115-text) !important; font-size: 13.5px; font-weight: 750; letter-spacing: 0.02em; box-shadow: var(--s115-specular) !important; }
    .top-nav .navbar-nav:not(.navbar-buttons) > .nav-link > a.btn { background: transparent; color: var(--s115-text-secondary); border: 1px solid transparent; border-radius: var(--s115-radius-ctrl); transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease; }
    .top-nav .navbar-nav:not(.navbar-buttons) > .nav-link > a.btn:hover { color: var(--s115-text); background: rgba(255, 255, 255, 0.06); }
    .top-nav .navbar-nav:not(.navbar-buttons) > .nav-link > a.btn.active { color: var(--s115-accent-fg); background: var(--s115-accent-soft); border-color: var(--s115-accent-border); box-shadow: var(--s115-specular); }
    .top-nav .navbar-buttons .btn:not(.minimal) { background: var(--s115-accent-grad); border-color: var(--s115-accent-border); color: var(--s115-accent-fg); box-shadow: var(--s115-specular); }

    .card:not(.grid-card) { background: var(--s115-surface-card); border: 1px solid var(--s115-border); border-radius: var(--s115-radius-card); box-shadow: var(--s115-shadow-card); color: var(--s115-text); }
    .scene-card.card, .performer-card.card, .movie-card.card, .studio-card.card, .tag-card.card, .gallery-card.card, .image-card.card { background: var(--s115-surface-card); border-radius: var(--s115-radius-card); box-shadow: var(--s115-shadow-card); transition: transform 0.18s ease, box-shadow 0.18s ease; }
    .scene-card.card > .thumbnail-section, .performer-card.card > .thumbnail-section, .movie-card.card > .thumbnail-section, .studio-card.card > .thumbnail-section, .tag-card.card > .thumbnail-section, .gallery-card.card > .thumbnail-section, .image-card.card > .thumbnail-section { background: #07090d; }
    .card-section-title { color: var(--s115-text); }
    .scene-card__date { color: var(--s115-text-secondary); font-variant-numeric: tabular-nums; }
    .scene-card__description { color: var(--s115-muted); }
    .scene-card .studio-overlay { top: 10px; right: 10px; height: auto; max-width: min(62%, 210px); background: transparent; }
    .scene-card .studio-overlay a { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #f1f5f9; font-size: 12px; font-weight: 750; text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95); }
    @media (hover: hover) {
      .scene-card.card:hover, .performer-card.card:hover, .movie-card.card:hover, .studio-card.card:hover, .tag-card.card:hover, .gallery-card.card:hover, .image-card.card:hover { transform: translateY(-3px); box-shadow: var(--s115-shadow-card-hover); }
    }

    .btn:not(.minimal) { border-radius: var(--s115-radius-ctrl); transition: transform 0.12s ease, background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease; }
    .btn:not(.minimal):active:not(:disabled) { transform: translateY(1px); }
    .btn.btn-primary:not(.minimal) { background: var(--s115-accent-grad); border-color: var(--s115-accent-border); color: var(--s115-accent-fg); box-shadow: var(--s115-specular); }
    .btn.btn-primary:not(.minimal):hover:not(:disabled) { background: var(--s115-accent-grad-hover); }
    .btn.btn-secondary:not(.minimal) { background: var(--s115-surface-raised); border-color: var(--s115-border); color: var(--s115-text-secondary); }
    .btn.btn-secondary:not(.minimal):hover:not(:disabled) { border-color: var(--s115-border-strong); color: var(--s115-text); }
    .form-control, .clearable-text-field, .react-select__control { background: var(--s115-surface-input); border: 1px solid var(--s115-border); border-radius: var(--s115-radius-ctrl); color: var(--s115-text); }
    .form-control:focus, .clearable-text-field:focus { background: var(--s115-surface-solid); border-color: var(--s115-accent-bright); color: #fff; box-shadow: 0 0 0 3px var(--s115-accent-soft); }
    .dropdown-menu { background: var(--s115-surface-solid); border: 1px solid var(--s115-border-strong); border-radius: var(--s115-radius-card); box-shadow: 0 20px 50px rgba(0, 0, 0, 0.56); }
    .dropdown-item { color: var(--s115-text-secondary); }
    .dropdown-item:hover, .dropdown-item:focus { background: var(--s115-accent-soft); color: #fff; }
    .sidebar { background: var(--s115-surface-sidebar); border-right: 1px solid var(--s115-border); }
    .filtered-list-toolbar { padding: 6px 10px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-card); background: var(--s115-surface); backdrop-filter: var(--s115-backdrop); }
    .scene-tabs > div:first-child, .detail-header .detail-container { background: var(--s115-surface); border: 1px solid var(--s115-border); border-radius: var(--s115-radius-card); box-shadow: var(--s115-shadow-card); }
    .scene-tabs .tab-content { background: rgba(12, 15, 22, 0.65); border: 1px solid var(--s115-border); border-radius: var(--s115-radius-card); padding: 14px 16px 28px; }

    /* Top Nav Workbench Entry & Privacy Toggle */
    #${taskCenterNavId} { display: inline-flex; align-items: center; gap: 3px; }
    #${taskCenterNavId} > a { cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; }
    #${taskCenterNavId} .stash-task-center-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 19px; height: 18px; margin-left: 2px; padding: 0 6px; border-radius: 999px; background: rgba(255, 255, 255, 0.14); color: #fff; font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; }
    #${taskCenterNavId} .stash-task-center-badge.active { background: var(--s115-accent-grad); box-shadow: 0 0 12px var(--s115-accent-soft); }
    #${taskCenterNavId} .s115-nav-settings-trigger { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; padding: 0; border: 1px solid transparent; border-radius: var(--s115-radius-ctrl); background: transparent; color: var(--s115-muted); cursor: pointer; transition: color 0.15s ease, background-color 0.15s ease, border-color 0.15s ease; }
    #${taskCenterNavId} .s115-nav-settings-trigger:hover { color: var(--s115-text); background: rgba(255, 255, 255, 0.08); border-color: var(--s115-border); }
    .${privacyModeHiddenClass} { display: none !important; }
    .${privacyModeSlotClass} { display: inline-flex; align-items: center; }
    .${mobileNavQuickClass} { display: inline-flex; align-items: center; gap: 6px; margin-right: 6px; flex: 0 0 auto; }
    .${mobileNavQuickClass} .s115-mobile-quick-btn { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 0; border: 1px solid var(--s115-border); border-radius: 10px; background: var(--s115-surface-raised); color: var(--s115-text-secondary); cursor: pointer; box-shadow: var(--s115-specular); transition: color 0.15s ease, background 0.15s ease, border-color 0.15s ease; }
    .${mobileNavQuickClass} .s115-mobile-quick-btn:hover { color: #fff; border-color: var(--s115-border-strong); }
    .${mobileNavQuickClass} .s115-mobile-privacy-btn[aria-pressed="true"] { border-color: var(--s115-accent-border); background: var(--s115-accent-grad); color: var(--s115-accent-fg); box-shadow: var(--s115-accent-glow); }
    .${mobileNavQuickClass} .stash-task-center-badge { position: absolute; top: -5px; right: -5px; display: inline-flex; align-items: center; justify-content: center; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 999px; background: var(--s115-surface-solid); border: 1px solid var(--s115-border-strong); color: #fff; font-size: 10px; font-weight: 800; font-variant-numeric: tabular-nums; pointer-events: none; }
    .${mobileNavQuickClass} .stash-task-center-badge.active { background: var(--s115-accent-grad); border-color: var(--s115-accent-border); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45); }
    .${mobileNavQuickClass} .stash-task-center-badge[hidden] { display: none !important; }
    @media (min-width: 1200px) {
      .${mobileNavQuickClass} { display: none !important; }
    }
    @media (max-width: 1199.98px) {
      .top-nav .navbar-buttons .${privacyModeSlotClass} { display: none !important; }
      #${taskCenterNavId} { position: relative; display: block !important; box-sizing: border-box; }
      #${taskCenterNavId} > a[data-open-workbench] { display: flex !important; width: 100%; max-width: 100%; box-sizing: border-box; position: relative; gap: 0; }
      #${taskCenterNavId} .stash-task-center-badge { position: absolute; top: 8px; right: 36px; margin: 0; z-index: 2; }
      #${taskCenterNavId} .stash-task-center-badge[hidden] { display: none !important; }
      #${taskCenterNavId} .s115-nav-settings-trigger { position: absolute; top: 6px; right: 5px; width: 28px; height: 28px; z-index: 2; background: rgba(255, 255, 255, 0.06); border-color: var(--s115-border); }
    }
    .stash-privacy-mode-toggle { display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 6px; border: 0; border-radius: 6px; background: transparent; color: var(--s115-text-secondary); cursor: pointer; }
    .stash-privacy-mode-toggle:hover { color: #fff; }
    .stash-privacy-mode-label { font-size: 13px; white-space: nowrap; }
    .stash-privacy-mode-switch { position: relative; display: inline-block; width: 34px; height: 18px; border-radius: 999px; background: rgba(255, 255, 255, 0.18); transition: background 0.18s ease; }
    .stash-privacy-mode-switch::after { content: ''; position: absolute; left: 2px; top: 2px; width: 14px; height: 14px; border-radius: 50%; background: #f8fafc; transition: transform 0.18s ease; }
    .stash-privacy-mode-toggle[aria-pressed="true"] { color: var(--s115-accent-bright); }
    .stash-privacy-mode-toggle[aria-pressed="true"] .stash-privacy-mode-switch { background: var(--s115-accent); }
    .stash-privacy-mode-toggle[aria-pressed="true"] .stash-privacy-mode-switch::after { transform: translateX(16px); }
    html.stash-privacy-mode .card .thumbnail-section img,
    html.stash-privacy-mode .card .thumbnail-section video,
    html.stash-privacy-mode .card .thumbnail-section canvas { filter: blur(22px) saturate(0.85); transform: scale(1.08); transform-origin: center; }

    /* Plugin Settings Banner */
    #${pluginSettingsShortcutId} { margin: 12px 0; padding: 13px 16px; border: 1px solid var(--s115-border-strong); border-radius: var(--s115-radius-card); background: var(--s115-surface); backdrop-filter: var(--s115-backdrop); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; color: var(--s115-text); box-shadow: var(--s115-specular); }
    #${pluginSettingsShortcutId} .s115-shortcut-actions { display: inline-flex; gap: 8px; }

    /* Category Quick Boards (Partitioned Visual) */
    #${categoryBoardsId} { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 16px; padding: 10px 14px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-card); background: var(--s115-surface); backdrop-filter: var(--s115-backdrop); box-shadow: var(--s115-specular); }
    #${categoryBoardsId} .s115-board-group { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 7px; }
    #${categoryBoardsId} .s115-board-divider { width: 1px; height: 20px; margin: 0 4px; background: var(--s115-border); }
    #${categoryBoardsId} .stash-category-board-label { margin-right: 2px; color: var(--s115-muted); font-size: 12.5px; font-weight: 600; }
    #${categoryBoardsId} .stash-category-board-link { display: inline-flex; align-items: center; gap: 5px; padding: 5px 14px; border: 1px solid var(--s115-border); border-radius: 999px; background: rgba(255, 255, 255, 0.035); color: var(--s115-text-secondary); font-size: 13px; font-weight: 600; text-decoration: none; transition: all 0.15s ease; }
    #${categoryBoardsId} .stash-category-board-link:hover { border-color: var(--s115-border-strong); background: rgba(255, 255, 255, 0.08); color: #fff; text-decoration: none; }
    #${categoryBoardsId} .stash-category-board-link.active { border-color: var(--s115-accent-border); background: var(--s115-accent-grad); color: var(--s115-accent-fg); box-shadow: var(--s115-accent-glow); }
    @media (max-width: 768px) {
      #${categoryBoardsId} { flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; -webkit-overflow-scrolling: touch; scrollbar-width: none; gap: 6px; margin: 0 0 10px; padding: 7px 10px; mask-image: linear-gradient(90deg, #000 0%, #000 calc(100% - 22px), transparent 100%); -webkit-mask-image: linear-gradient(90deg, #000 0%, #000 calc(100% - 22px), transparent 100%); }
      #${categoryBoardsId}::-webkit-scrollbar { display: none; }
      #${categoryBoardsId} .s115-board-group { flex-wrap: nowrap; flex: none; gap: 6px; }
      #${categoryBoardsId} .stash-category-board-label { display: none; }
      #${categoryBoardsId} .s115-board-divider { flex: none; height: 16px; margin: 0 2px; }
      #${categoryBoardsId} .stash-category-board-link { flex: none; padding: 4px 12px; font-size: 12.5px; line-height: 1.4; white-space: nowrap; }
    }
    @media (max-width: 575.98px) {
      .sidebar-pane .filtered-list-toolbar { margin-left: 8px !important; margin-right: 8px !important; }
      .item-list-container .row:has(> .performer-card),
      .performer-list .row:has(> .performer-card) { display: grid !important; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; padding: 0 10px; margin-left: 0 !important; margin-right: 0 !important; }
      .item-list-container .row:has(> .performer-card) > .performer-card,
      .performer-list .row:has(> .performer-card) > .performer-card { width: 100% !important; min-width: 0 !important; max-width: none !important; margin: 0 !important; }
      .performer-card .performer-card-image { min-width: 0 !important; width: 100% !important; height: auto !important; aspect-ratio: 2 / 3; }
      .performer-card .card-section { padding: 8px 10px; }
      .performer-card .card-section-title { font-size: 13.5px; line-height: 1.35; }
      .scene-list .scene-card.grid-card { width: calc(100% - 20px); margin: 5px 10px; }
      .scene-card .card-section { padding: 8px 11px 10px; }
      .scene-card .scene-card__details { margin-bottom: 6px !important; }
      .scene-card .scene-card__description { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
    }
    @media (hover: none), (pointer: coarse) {
      .scene-card.grid-card .card-controls { top: 4px; left: 4px; width: 42px; height: 42px; justify-content: center; border-radius: 10px; background: rgba(9, 11, 16, 0.52); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); z-index: 7; cursor: pointer; }
      .scene-card.grid-card .card-check { width: 22px !important; height: 22px !important; padding: 0 !important; margin: 0 !important; opacity: 0.88 !important; accent-color: var(--s115-accent); }
    }

    /* Translucent Frosted Card Status Badges */
    .thumbnail-section.stash-library-cover { position: relative; }
    .stash-library-card-status { display: inline-flex; align-items: center; gap: 5px; margin: 0 0 0 8px; padding: 2px 9px; border-radius: 999px; border: 1px solid rgba(52, 211, 153, 0.38); background: rgba(16, 185, 129, 0.16); color: #6ee7b7; font-size: 11.5px; font-weight: 650; line-height: 1.4; white-space: nowrap; vertical-align: middle; pointer-events: none; backdrop-filter: blur(8px); }
    .stash-library-card-status::before { content: ''; width: 5px; height: 5px; border-radius: 50%; background: currentColor; flex: none; }
    .stash-library-card-status[data-status="hasWatch"] { border-color: rgba(251, 191, 36, 0.40); background: rgba(245, 158, 11, 0.16); color: #fcd34d; }
    .stash-library-card-status[data-status="filter"] { border-color: rgba(248, 113, 113, 0.40); background: rgba(239, 68, 68, 0.16); color: #fca5a5; }
    .stash-library-card-status[data-status="favorite"] { border-color: rgba(56, 189, 248, 0.42); background: rgba(14, 165, 233, 0.16); color: #7dd3fc; }
    .stash-library-card-status[data-status="hasFail"] { border-color: rgba(148, 163, 184, 0.34); background: rgba(100, 116, 139, 0.18); color: #cbd5e1; }

    /* Bottom-Centered Three-State Floating Command Dock */
    #${commandDockId} { position: fixed; left: 50%; bottom: max(18px, env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 90; width: max-content; max-width: calc(100vw - 24px); transition: transform 0.16s ease, opacity 0.16s ease; }
    #${commandDockId}[data-dock-state="minimized"] { left: auto; right: 20px; transform: none; }
    #${commandDockId}.${commandDockOccludedClass} { opacity: 0 !important; visibility: hidden !important; pointer-events: none !important; transform: translate(-50%, 12px) !important; transition: none !important; }
    #${commandDockId}[data-dock-state="minimized"].${commandDockOccludedClass} { transform: translateY(12px) !important; }
    #${commandDockId} .s115-dock-bar { display: inline-flex; align-items: center; gap: 7px; min-height: 46px; padding: 6px 10px; border: 1px solid var(--s115-border); border-radius: 999px; background: var(--s115-surface); backdrop-filter: var(--s115-backdrop); -webkit-backdrop-filter: var(--s115-backdrop); box-shadow: var(--s115-shadow-dock); color: var(--s115-text); }
    #${commandDockId}[data-dock-state="selected"] .s115-dock-bar { border-color: var(--s115-accent-border); box-shadow: var(--s115-shadow-dock), 0 0 0 1px var(--s115-accent-soft); }
    #${commandDockId} .s115-dock-bar[hidden], #${commandDockId} .s115-dock-wake[hidden] { display: none !important; }
    #${commandDockId} .s115-dock-sep { width: 1px; height: 20px; background: var(--s115-border); flex: none; }
    #${commandDockId} .s115-dock-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 34px; padding: 0 13px; border: 1px solid var(--s115-border); border-radius: 999px; background: rgba(255, 255, 255, 0.045); color: var(--s115-text-secondary); font-size: 12.5px; font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap; cursor: pointer; transition: all 0.15s ease; }
    #${commandDockId} .s115-dock-btn:hover:not(:disabled) { border-color: var(--s115-border-strong); background: rgba(255, 255, 255, 0.09); color: #fff; }
    #${commandDockId} .s115-dock-btn:disabled { opacity: 0.42; cursor: not-allowed; }
    #${commandDockId} .s115-dock-btn.is-scope { border-color: rgba(245, 158, 11, 0.42); background: rgba(245, 158, 11, 0.13); color: #fde68a; }
    #${commandDockId} .s115-dock-btn.is-scope:hover:not(:disabled) { border-color: rgba(251, 191, 36, 0.72); background: rgba(245, 158, 11, 0.22); color: #fff; }
    #${commandDockId} .s115-dock-btn.is-guarded { border-color: var(--s115-border); background: rgba(255, 255, 255, 0.035); color: var(--s115-muted); }
    #${commandDockId} .s115-dock-btn.is-guarded:hover:not(:disabled) { border-color: var(--s115-border-strong); background: rgba(255, 255, 255, 0.08); color: var(--s115-text); }
    #${commandDockId} .s115-dock-lbl-short { display: none; }
    #${commandDockId} .s115-dock-btn.is-primary { border-color: var(--s115-accent-border); background: var(--s115-accent-grad); color: var(--s115-accent-fg); box-shadow: var(--s115-accent-glow); font-weight: 700; padding: 0 16px; }
    #${commandDockId} .s115-dock-btn.is-primary:hover:not(:disabled) { background: var(--s115-accent-grad-hover); }
    #${commandDockId} .s115-dock-btn.is-ghost { padding: 0 10px; border-color: transparent; background: transparent; color: var(--s115-muted); }
    #${commandDockId} .s115-dock-btn.is-ghost:hover:not(:disabled) { color: #fff; background: rgba(255, 255, 255, 0.07); }
    #${commandDockId} .s115-dock-sub { padding: 1px 6px; border-radius: 999px; background: rgba(0, 0, 0, 0.26); font-size: 10.5px; font-weight: 600; opacity: 0.88; }
    #${commandDockId} .s115-dock-sel-pill { display: inline-flex; align-items: center; gap: 6px; padding: 0 10px; height: 30px; border-radius: 999px; background: var(--s115-accent-soft); border: 1px solid var(--s115-accent-border); color: var(--s115-text); font-size: 12.5px; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
    #${commandDockId} .s115-dock-sel-pill::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--s115-accent-bright); }
    #${commandDockId} .s115-dock-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; border: 1px solid transparent; border-radius: 50%; background: transparent; color: var(--s115-muted); cursor: pointer; }
    #${commandDockId} .s115-dock-icon-btn:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }
    #${commandDockId} .s115-dock-wake { display: inline-flex; align-items: center; gap: 6px; height: 40px; padding: 0 14px; border: 1px solid var(--s115-border-strong); border-radius: 999px; background: var(--s115-surface); backdrop-filter: var(--s115-backdrop); color: var(--s115-text); font-size: 12.5px; font-weight: 700; font-variant-numeric: tabular-nums; box-shadow: var(--s115-shadow-dock); cursor: pointer; }
    #${commandDockId} .s115-dock-wake:hover { border-color: var(--s115-accent-bright); }
    @media (max-width: 680px) {
      #${commandDockId}:not([data-dock-state="minimized"]) { left: 10px; right: 10px; width: auto; max-width: none; transform: none; }
      #${commandDockId}.${commandDockOccludedClass} { transform: translateY(12px) !important; }
      #${commandDockId} .s115-dock-bar { display: flex; width: 100%; min-height: 50px; box-sizing: border-box; flex-wrap: nowrap; align-items: center; justify-content: flex-start; border-radius: 16px; padding: 6px 8px; gap: 8px; }
      #${commandDockId}:not([data-dock-scene-idle="1"])[data-dock-state="idle"] .s115-dock-bar { justify-content: space-between; }
      #${commandDockId} .s115-dock-sep { display: none !important; }
      #${commandDockId}[data-dock-state="idle"][data-dock-scene-idle="1"] .s115-dock-sep.is-mobile-guard-sep { display: block !important; width: 1px; height: 22px; margin-left: auto; margin-right: 4px; flex: 0 0 1px; background: var(--s115-border-strong); }
      #${commandDockId} .s115-dock-sub { display: none !important; }
      #${commandDockId} .s115-dock-lbl-full { display: none !important; }
      #${commandDockId} .s115-dock-lbl-short { display: inline !important; }
      #${commandDockId} .s115-dock-btn { height: 38px; padding: 0 11px; font-size: 12.5px; min-width: 0; flex: 0 0 auto; }
      #${commandDockId} .s115-dock-icon-btn { width: 38px; height: 38px; flex: 0 0 38px; }
      #${commandDockId}[data-dock-state="idle"] #${batchButtonId} { flex: 0 0 auto; min-width: 0; }
      #${commandDockId} #${pageSelectionToolbarId} { display: inline-flex; flex-wrap: nowrap; flex: 0 0 auto; gap: 8px; }
      #${commandDockId}[data-dock-state="selected"] .s115-dock-bar { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 8px; align-items: center; }
      #${commandDockId}[data-dock-state="selected"] .s115-dock-sel-pill { grid-column: 1 / span 3; grid-row: 1; justify-content: center; height: 36px; padding: 0 6px; font-size: 12px; }
      #${commandDockId}[data-dock-state="selected"] #${selectedBatchButtonId} { grid-column: 4 / span 7; grid-row: 1; width: 100%; height: 36px; padding: 0 10px; }
      #${commandDockId}[data-dock-state="selected"] [data-dock-minimize] { grid-column: 11 / span 2; grid-row: 1; justify-self: end; width: 36px; height: 36px; }
      #${commandDockId}[data-dock-state="selected"] #${pageSelectionToolbarId} { display: contents; }
      #${commandDockId}[data-dock-state="selected"] #${batchButtonId} { display: none !important; }
      #${commandDockId}[data-dock-state="selected"] #${selectPageButtonId} { grid-column: 1 / span 4; grid-row: 2; width: 100%; height: 36px; padding: 0 6px; }
      #${commandDockId}[data-dock-state="selected"] #${invertPageButtonId} { grid-column: 5 / span 4; grid-row: 2; width: 100%; height: 36px; padding: 0 6px; }
      #${commandDockId}[data-dock-state="selected"] #${clearSelectionButtonId} { grid-column: 9 / span 4; grid-row: 2; width: 100%; height: 36px; padding: 0 6px; border-color: var(--s115-border); background: rgba(255, 255, 255, 0.04); color: var(--s115-text-secondary); }
    }
    @media (max-width: 575.98px) and (orientation: portrait) {
      #${commandDockId},
      #${commandDockId}[data-dock-state="minimized"] { bottom: calc(54px + env(safe-area-inset-bottom, 0px) + 8px); }
      #${commandDockId}[data-dock-state="minimized"] { right: 12px; }
      body:has(#${commandDockId}) .main { padding-bottom: calc(156px + env(safe-area-inset-bottom, 0px)); }
    }
    @media (max-width: 576px) {
      .edit-filter-dialog .modal-header { gap: 10px; flex-wrap: nowrap; }
      .edit-filter-dialog .modal-header > div:first-child { flex: 0 0 auto; white-space: nowrap; font-weight: 600; }
      .edit-filter-dialog .modal-header .search-input { flex: 1 1 auto; min-width: 0; width: auto; font-size: 12.5px; padding-left: 10px; padding-right: 10px; }
    }
    @media (max-width: 576px) and (orientation: portrait) {
      body.modal-open .top-nav,
      body:has(.modal.show) .top-nav { opacity: 0 !important; visibility: hidden !important; pointer-events: none !important; }
      .modal-backdrop.show { opacity: 0.82; }
      .modal.show .modal-dialog { margin: 10px 10px calc(14px + env(safe-area-inset-bottom, 0px)); max-height: calc(100vh - 24px - env(safe-area-inset-bottom, 0px)); max-height: calc(100dvh - 24px - env(safe-area-inset-bottom, 0px)); }
      .modal.show .modal-content { max-height: calc(100vh - 24px - env(safe-area-inset-bottom, 0px)); max-height: calc(100dvh - 24px - env(safe-area-inset-bottom, 0px)); border-radius: 12px; box-shadow: 0 18px 48px rgba(0, 0, 0, 0.62); }
      .modal.show .modal-body,
      .modal.show.edit-filter-dialog .modal-body { max-height: calc(100vh - 146px - env(safe-area-inset-bottom, 0px)); max-height: calc(100dvh - 146px - env(safe-area-inset-bottom, 0px)); }
      .modal.show .modal-footer { padding: 10px 12px calc(10px + env(safe-area-inset-bottom, 0px)); }
    }

    /* Detail Page Unified Media Action Bar (Liberates <h1>) */
    #${sceneActionBarId} { width: 100%; flex-basis: 100%; box-sizing: border-box; margin: 10px 0 14px; padding: 9px 12px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-card); background: var(--s115-surface); backdrop-filter: var(--s115-backdrop); box-shadow: var(--s115-specular); display: flex; flex-direction: column; gap: 9px; }
    #${sceneActionBarId}.is-fallback { position: fixed; right: 16px; bottom: 16px; z-index: 90; width: auto; max-width: calc(100vw - 32px); }
    #${sceneActionBarId} .s115-actionbar-main { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; }
    #${sceneActionBarId} .s115-actionbar-primary { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    #${sceneActionBarId} .s115-actionbar-jhs { display: inline-flex; flex-wrap: wrap; align-items: center; }
    #${sceneActionBarId} .s115-actionbar-tools { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; }
    #${sceneActionBarId} .s115-action-btn { display: inline-flex; align-items: center; gap: 7px; height: 36px; padding: 0 15px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-ctrl); background: var(--s115-surface-raised); color: var(--s115-text); font-size: 13.5px; font-weight: 650; white-space: nowrap; cursor: pointer; transition: all 0.15s ease; }
    #${sceneActionBarId} .s115-action-btn:hover { border-color: var(--s115-border-strong); color: #fff; }
    #${sceneActionBarId} .s115-action-btn.is-primary { border-color: var(--s115-accent-border); background: var(--s115-accent-grad); color: var(--s115-accent-fg); box-shadow: var(--s115-accent-glow); }
    #${sceneActionBarId} .s115-action-btn.is-primary:hover { background: var(--s115-accent-grad-hover); }
    #${sceneActionBarId} .s115-action-btn.is-play { border-color: rgba(52, 211, 153, 0.48); background: rgba(16, 185, 129, 0.18); color: #6ee7b7; }
    #${sceneActionBarId} .s115-action-btn.is-play:hover { border-color: rgba(52, 211, 153, 0.78); background: rgba(16, 185, 129, 0.28); color: #ecfdf5; }
    #${sceneActionBarId} .s115-action-btn.active { border-color: var(--s115-accent-border); background: var(--s115-accent-soft); color: #fff; }
    #${sceneActionBarId} .s115-action-btn.is-sub-idle { border-color: rgba(139, 92, 246, 0.48); background: rgba(139, 92, 246, 0.16); color: #ddd6fe; }
    #${sceneActionBarId} .s115-action-btn.is-sub-idle:hover { border-color: rgba(167, 139, 250, 0.8); background: rgba(139, 92, 246, 0.28); color: #fff; }
    #${sceneActionBarId} .s115-action-btn.is-sub-busy { border-color: rgba(251, 191, 36, 0.55); background: rgba(245, 158, 11, 0.18); color: #fde68a; }
    #${sceneActionBarId} .s115-action-btn.is-sub-done { border-color: rgba(52, 211, 153, 0.45); background: rgba(16, 185, 129, 0.15); color: #6ee7b7; }
    .stash-jhs-statuses { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 3px; border: 1px solid var(--s115-border); border-radius: 999px; background: rgba(0, 0, 0, 0.24); }
    .stash-jhs-status-button { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 11px; border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--s115-text-secondary); font-size: 12.5px; font-weight: 600; cursor: pointer; transition: all 0.14s ease; }
    .stash-jhs-status-button:hover:not(:disabled) { color: #fff; background: rgba(255, 255, 255, 0.06); }
    .stash-jhs-status-button[data-status="hasDown"].active { border-color: rgba(52, 211, 153, 0.5); background: rgba(16, 185, 129, 0.24); color: #6ee7b7; }
    .stash-jhs-status-button[data-status="hasWatch"].active { border-color: rgba(251, 191, 36, 0.5); background: rgba(245, 158, 11, 0.24); color: #fcd34d; }
    .stash-jhs-status-button[data-status="filter"].active { border-color: rgba(248, 113, 113, 0.5); background: rgba(239, 68, 68, 0.24); color: #fca5a5; }
    .stash-jhs-status-button[data-status="favorite"].active { border-color: rgba(56, 189, 248, 0.5); background: rgba(14, 165, 233, 0.24); color: #7dd3fc; }
    .stash-jhs-status-button[data-status="hasFail"].active { border-color: rgba(148, 163, 184, 0.45); background: rgba(100, 116, 139, 0.28); color: #e2e8f0; }
    .stash-jhs-status-button:disabled { opacity: 0.6; cursor: wait; }
    .stash-jhs-status-error { color: var(--s115-danger); font-size: 12px; padding-left: 6px; }
    .stash-jhs-status-error:empty { display: none; }
    @media (max-width: 680px) {
      #${sceneActionBarId} { padding: 8px 10px; gap: 7px; margin: 8px 0 12px; }
      #${sceneActionBarId} .s115-actionbar-main { gap: 7px; }
      #${sceneActionBarId} .s115-actionbar-primary { order: 1; flex: 1 1 0; min-width: 0; display: flex; flex-wrap: nowrap; gap: 6px; }
      #${sceneActionBarId} .s115-actionbar-primary .s115-action-btn { flex: 1 1 0; min-width: 0; justify-content: center; height: 36px; padding: 0 8px; font-size: 12.5px; gap: 5px; }
      #${sceneActionBarId} .s115-actionbar-tools { order: 2; flex: 0 0 auto; margin-left: 0; }
      #${sceneActionBarId} .s115-actionbar-tools .s115-action-btn { height: 36px; padding: 0 10px; font-size: 12.5px; gap: 5px; }
      #${sceneActionBarId} .s115-actionbar-jhs { order: 3; flex: 1 1 100%; width: 100%; min-width: 0; }
      #${sceneActionBarId} .s115-actionbar-jhs:empty { display: none; }
      #${sceneActionBarId} .stash-jhs-statuses { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); width: 100%; box-sizing: border-box; border-radius: 10px; padding: 3px; gap: 3px; }
      #${sceneActionBarId} .stash-jhs-status-button { width: 100%; min-width: 0; justify-content: center; height: 30px; padding: 0 2px; font-size: 11.5px; border-radius: 7px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #${sceneActionBarId} .stash-jhs-status-error { grid-column: 1 / -1; padding: 2px 4px 0; }
      #${tagBarId} { padding: 7px 9px; gap: 6px; }
      #${tagBarId} .stash-tag-multi-labels { flex: 1 1 90px; min-width: 60px; }
    }
    #${jhsGlobalStatusErrorId} { position: fixed; top: 16px; left: 50%; transform: translateX(-50%); z-index: 12000; max-width: min(720px, calc(100vw - 32px)); padding: 11px 16px; border: 1px solid rgba(248, 113, 113, 0.5); border-radius: var(--s115-radius-ctrl); background: rgba(69, 18, 22, 0.96); color: #ffe4e6; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5); font-size: 13px; }
    #${tagBarId} { display: flex; flex-wrap: wrap; align-items: center; gap: 9px; padding: 9px 12px; border-top: 1px solid var(--s115-border); border-radius: var(--s115-radius-ctrl); background: rgba(0, 0, 0, 0.24); color: var(--s115-text); }
    #${tagBarId}[hidden] { display: none !important; }
    #${tagBarId} .stash-tag-multi-count { font-size: 12.5px; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--s115-accent-bright); }
    #${tagBarId} .stash-tag-multi-labels { flex: 1 1 180px; min-width: 120px; color: var(--s115-text-secondary); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #${tagBarId} button { height: 30px; padding: 0 12px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-ctrl); background: var(--s115-surface-raised); color: var(--s115-text); font-size: 12.5px; font-weight: 600; cursor: pointer; }
    #${tagBarId} button[data-search]:not(:disabled) { border-color: var(--s115-accent-border); background: var(--s115-accent-grad); color: var(--s115-accent-fg); }
    #${tagBarId} button:disabled { opacity: 0.42; cursor: not-allowed; }
    a.stash-tag-selectable { cursor: pointer; }
    a.stash-tag-selected { outline: 2px solid var(--s115-accent-bright); outline-offset: 2px; background-color: var(--s115-accent-soft) !important; color: #fff !important; }

    /* Cinema No-File Playback Pod & Inline Player Overlay */
    #${av123NoFileId} { position: relative; display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; padding: 0; overflow: hidden; border-radius: var(--s115-radius-card); background: #06070a; border: 1px solid var(--s115-border); }
    #${av123NoFileId} .s115-av123-backdrop { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; filter: blur(28px) brightness(0.42) saturate(1.25); transform: scale(1.14); pointer-events: none; }
    #${av123NoFileId} .stash-av123-cover { position: relative; z-index: 1; display: block; width: 100%; height: 100%; object-fit: contain; }
    #${av123NoFileId} .stash-av123-cover-shade { position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; background: radial-gradient(circle at center, rgba(0, 0, 0, 0.14), rgba(0, 0, 0, 0.56)); }
    #${av123NoFileId} .stash-av123-cover-play { display: inline-flex; flex-direction: column; align-items: center; gap: 11px; border: 0; background: transparent; color: #fff; cursor: pointer; padding: 8px; }
    #${av123NoFileId} .s115-play-ring { display: flex; align-items: center; justify-content: center; width: 76px; height: 76px; border-radius: 50%; border: 1.5px solid rgba(255, 255, 255, 0.42); background: rgba(20, 24, 34, 0.56); backdrop-filter: blur(18px) saturate(160%); box-shadow: 0 14px 38px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.25); transition: transform 0.2s ease, background-color 0.2s ease, border-color 0.2s ease; }
    #${av123NoFileId} .s115-play-ring svg { margin-left: 3px; }
    #${av123NoFileId} .stash-av123-cover-play:hover .s115-play-ring { transform: scale(1.08); border-color: rgba(255, 255, 255, 0.85); background: var(--s115-accent-soft); }
    #${av123NoFileId} .s115-play-caption { padding: 4px 13px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, 0.2); background: rgba(10, 12, 18, 0.68); backdrop-filter: blur(12px); color: #f1f5f9; font-size: 12.5px; font-weight: 600; letter-spacing: 0.02em; }
    html.${av123ScrollLockClass}, body.${av123ScrollLockClass} { overflow: hidden !important; overscroll-behavior: none; }
    #${av123OverlayId} { position: fixed; inset: 0; z-index: 30000; display: flex; align-items: center; justify-content: center; padding: 18px; background: rgba(3, 5, 9, 0.84); backdrop-filter: blur(10px); }
    #${av123OverlayId} .stash-av123-dialog { width: min(1180px, 96vw); max-height: 92vh; overflow: hidden; border: 1px solid var(--s115-border-strong); border-radius: var(--s115-radius-shell); background: var(--s115-surface-solid); box-shadow: var(--s115-shadow-shell); display: flex; flex-direction: column; }
    #${av123OverlayId} .stash-av123-dialog-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--s115-border); background: var(--s115-surface-raised); color: var(--s115-text); }
    #${av123OverlayId} .stash-av123-close { display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 12px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-ctrl); background: rgba(255, 255, 255, 0.06); color: var(--s115-text); font-size: 12.5px; font-weight: 600; cursor: pointer; }
    #${av123OverlayId} .stash-av123-close:hover { border-color: var(--s115-border-strong); background: rgba(255, 255, 255, 0.12); }
    #${av123OverlayId} .stash-av123-frame-host { width: 100%; aspect-ratio: 16 / 9; max-height: calc(92vh - 52px); overflow: hidden; background: #000; }
    #${av123OverlayId} iframe { display: block; width: 100%; height: 100%; border: 0; background: #000; }
    @media (max-width: 680px) {
      #${av123NoFileId} .stash-av123-cover-shade { gap: 8px; }
      #${av123NoFileId} .stash-av123-cover-play { gap: 7px; padding: 4px; }
      #${av123NoFileId} .s115-play-ring { width: 52px; height: 52px; }
      #${av123NoFileId} .s115-play-ring svg { width: 22px; height: 22px; margin-left: 2px; }
      #${av123NoFileId} .s115-play-caption { padding: 3px 10px; font-size: 11.5px; }
      #${av123OverlayId} { padding: 0; }
      #${av123OverlayId} .stash-av123-dialog { width: 100vw; max-width: 100vw; max-height: 100vh; max-height: 100dvh; border-radius: 14px; border-left: 0; border-right: 0; }
      #${av123OverlayId} .stash-av123-dialog-head { padding: 8px 12px; }
      #${av123OverlayId} .stash-av123-close { min-height: 38px; height: 38px; padding: 0 14px; }
      #${av123OverlayId} .stash-av123-frame-host { aspect-ratio: auto; height: min(calc(100vw * 9 / 16 + 84px), calc(100vh - 56px)); height: min(calc(100vw * 9 / 16 + 84px), calc(100dvh - 56px)); max-height: calc(100vh - 56px); max-height: calc(100dvh - 56px); }
    }

    /* Semantic Magnet Queue Modal (#stash-115-modal) */
    #${modalId} { position: fixed; inset: 0; z-index: 20000; background: rgba(4, 6, 11, 0.76); backdrop-filter: blur(8px); display: flex; align-items: center; justify-content: center; padding: 16px; }
    #${modalId} .stash-115-dialog { width: min(980px, 96vw); max-height: 90vh; overflow: hidden; background: var(--s115-surface-solid); border: 1px solid var(--s115-border-strong); border-radius: var(--s115-radius-shell); box-shadow: var(--s115-shadow-shell); color: var(--s115-text); display: flex; flex-direction: column; }
    #${modalId} .stash-115-head { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px 18px; border-bottom: 1px solid var(--s115-border); background: var(--s115-surface-raised); }
    #${modalId} .stash-115-head h3 { margin: 0; font-size: 16.5px; font-weight: 750; margin-right: auto; }
    #${modalId} .stash-115-modes { display: inline-flex; align-items: center; gap: 4px; padding: 3px; border: 1px solid var(--s115-border); border-radius: 999px; background: rgba(0, 0, 0, 0.28); }
    #${modalId} .stash-115-mode { height: 28px; padding: 0 13px; border: 0; border-radius: 999px; background: transparent; color: var(--s115-text-secondary); font-size: 12.5px; font-weight: 650; cursor: pointer; }
    #${modalId} .stash-115-mode.active { background: var(--s115-accent-grad); color: var(--s115-accent-fg); box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25); }
    #${modalId} .s115-modal-toolbar { padding: 10px 18px; border-bottom: 1px solid var(--s115-border); background: rgba(0, 0, 0, 0.16); display: flex; flex-direction: column; gap: 8px; }
    #${modalId} .s115-modal-meta-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; font-size: 12.5px; font-variant-numeric: tabular-nums; }
    #${modalId} .stash-115-summary-phase { font-weight: 700; color: var(--s115-text); }
    #${modalId} .stash-115-canonical, #${modalId} .stash-115-filter, #${modalId} .stash-115-mode-note { color: var(--s115-muted); font-size: 12px; }
    #${modalId} .s115-modal-filter-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
    #${modalId} .stash-115-status-filters { display: inline-flex; flex-wrap: wrap; gap: 5px; }
    #${modalId} .stash-115-status-button, #${modalId} .stash-115-source-button { height: 26px; padding: 0 10px; border: 1px solid var(--s115-border); border-radius: 999px; background: rgba(255, 255, 255, 0.04); color: var(--s115-text-secondary); font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; cursor: pointer; }
    #${modalId} .stash-115-status-button.active, #${modalId} .stash-115-source-button.active { border-color: var(--s115-accent-border); background: var(--s115-accent-soft); color: #fff; }
    #${modalId} .stash-115-status-button[data-status-filter="failed"].active { border-color: rgba(248, 113, 113, 0.55); background: rgba(239, 68, 68, 0.22); color: #fecaca; }
    #${modalId} .stash-115-source-tools { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 5px; }
    #${modalId} .stash-115-source-tools[hidden] { display: none !important; }
    #${modalId} .stash-115-source-count { color: var(--s115-muted); font-size: 11.5px; font-variant-numeric: tabular-nums; margin-left: 4px; }
    #${modalId} .stash-115-body { padding: 0 18px; overflow: hidden; display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
    #${modalId} .stash-115-error { color: var(--s115-danger); font-size: 12.5px; white-space: pre-wrap; padding-top: 8px; }
    #${modalId} .stash-115-error:empty { display: none; }
    #${modalId} .stash-115-items { max-height: 60vh; overflow-y: auto; padding: 8px 0 12px; flex: 1 1 auto; }
    #${modalId} .stash-115-item { padding: 10px 0; border-bottom: 1px solid var(--s115-border); font-size: 13px; }
    #${modalId} .stash-115-item:last-child { border-bottom: 0; }
    #${modalId} .s115-item-head { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; line-height: 1.45; }
    #${modalId} .s115-item-status { padding: 1px 8px; border-radius: 999px; background: rgba(255, 255, 255, 0.08); color: var(--s115-text-secondary); font-size: 11.5px; font-weight: 650; }
    #${modalId} .s115-item-status[data-status="ready"] { background: var(--s115-accent-soft); color: var(--s115-accent-bright); }
    #${modalId} .s115-item-status[data-status="success"] { background: rgba(16, 185, 129, 0.18); color: #6ee7b7; }
    #${modalId} .s115-item-status[data-status="failed"] { background: rgba(239, 68, 68, 0.2); color: #fca5a5; }
    #${modalId} .stash-115-candidate { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px; margin: 7px 0; padding: 10px 12px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-ctrl); background: rgba(255, 255, 255, 0.025); cursor: pointer; transition: border-color 0.14s ease, background-color 0.14s ease; }
    #${modalId} .stash-115-candidate.selected { border-color: var(--s115-accent-border); background: var(--s115-accent-soft); }
    #${modalId} .stash-115-candidate input[type="radio"] { margin-top: 3px; accent-color: var(--s115-accent); }
    #${modalId} .stash-115-candidate-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    #${modalId} .s115-cand-badge { display: inline-flex; align-items: center; padding: 1.5px 8px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, 0.12); background: rgba(255, 255, 255, 0.06); color: var(--s115-text-secondary); font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
    #${modalId} .s115-cand-badge[data-tone="res-4k"] { border-color: rgba(232, 179, 84, 0.58); background: linear-gradient(135deg, rgba(168, 85, 247, 0.28), rgba(234, 179, 8, 0.24)); color: #fde68a; }
    #${modalId} .s115-cand-badge[data-tone="res-2k"] { border-color: rgba(167, 139, 250, 0.5); background: rgba(139, 92, 246, 0.22); color: #ddd6fe; }
    #${modalId} .s115-cand-badge[data-tone="res-1080"] { border-color: rgba(56, 189, 248, 0.5); background: rgba(14, 165, 233, 0.2); color: #7dd3fc; }
    #${modalId} .s115-cand-badge[data-tone="res-720"] { border-color: rgba(148, 163, 184, 0.35); background: rgba(100, 116, 139, 0.2); color: #cbd5e1; }
    #${modalId} .s115-cand-badge[data-tone="emerald"] { border-color: rgba(52, 211, 153, 0.52); background: rgba(16, 185, 129, 0.2); color: #6ee7b7; }
    #${modalId} .s115-cand-badge[data-tone="amber"], #${modalId} .s115-cand-badge[data-tone="preferred"] { border-color: rgba(251, 191, 36, 0.52); background: rgba(245, 158, 11, 0.2); color: #fcd34d; }
    #${modalId} .s115-cand-badge[data-tone="tech"] { border-color: rgba(94, 234, 212, 0.35); background: rgba(20, 184, 166, 0.14); color: #99f6e4; }
    #${modalId} .s115-cand-badge[data-tone="size"] { border-color: rgba(255, 255, 255, 0.18); background: rgba(0, 0, 0, 0.28); color: #f8fafc; }
    #${modalId} .s115-cand-badge[data-tone="seed-hot"] { border-color: rgba(52, 211, 153, 0.45); background: rgba(16, 185, 129, 0.16); color: #6ee7b7; }
    #${modalId} .s115-cand-badge[data-tone="seed-warm"] { border-color: rgba(96, 165, 250, 0.42); background: rgba(59, 130, 246, 0.16); color: #93c5fd; }
    #${modalId} .s115-cand-badge[data-tone="seed-cold"] { border-color: rgba(148, 163, 184, 0.25); background: rgba(100, 116, 139, 0.14); color: #94a3b8; }
    #${modalId} .stash-115-candidate-name { margin-top: 6px; color: var(--s115-text); font-size: 12.5px; line-height: 1.45; word-break: break-word; }
    #${modalId} .stash-115-candidate-links { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 6px; font-size: 11.5px; }
    #${modalId} .s115-cand-btn { display: inline-flex; align-items: center; gap: 4px; height: 23px; padding: 0 9px; border: 1px solid var(--s115-border); border-radius: 6px; background: rgba(255, 255, 255, 0.05); color: var(--s115-text-secondary); font-size: 11px; font-weight: 600; text-decoration: none; cursor: pointer; }
    #${modalId} .s115-cand-btn:hover { border-color: var(--s115-border-strong); color: #fff; text-decoration: none; }
    #${modalId} .s115-cand-btn.copied { border-color: rgba(52, 211, 153, 0.55); background: rgba(16, 185, 129, 0.2); color: #6ee7b7; }
    #${modalId} .s115-cand-hash { color: var(--s115-muted); font-family: var(--s115-font-mono); font-size: 11px; }
    #${modalId} .stash-115-candidate-magnet { display: block; margin-top: 6px; padding: 6px 8px; border-radius: 6px; background: rgba(0, 0, 0, 0.35); color: var(--s115-link); font: 11px/1.45 var(--s115-font-mono); white-space: pre-wrap; word-break: break-all; user-select: text; }
    #${modalId} .stash-115-candidate-magnet[hidden] { display: none !important; }
    #${modalId} .stash-115-selection-summary { margin: 6px 0; padding: 5px 10px; border-left: 3px solid var(--s115-accent); border-radius: 0 6px 6px 0; background: var(--s115-accent-soft); color: var(--s115-text); font-size: 12px; }
    #${modalId} .stash-115-progress { margin: 6px 0; padding: 6px 10px; border-left: 3px solid var(--s115-warning); background: rgba(245, 158, 11, 0.12); color: #fde68a; font: 11.5px/1.5 var(--s115-font-mono); }
    #${modalId} .stash-115-output { margin-top: 5px; color: #6ee7b7; font: 11px/1.45 var(--s115-font-mono); white-space: pre-wrap; word-break: break-all; }
    #${modalId} .stash-115-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 9px; padding: 12px 18px; border-top: 1px solid var(--s115-border); background: var(--s115-surface-raised); }
    #${modalId} .stash-115-controls { display: flex; flex-wrap: wrap; gap: 7px; margin-right: auto; }
    #${modalId} .s115-apply-btn { background: var(--s115-accent-grad) !important; border-color: var(--s115-accent-border) !important; color: var(--s115-accent-fg) !important; font-weight: 700; box-shadow: var(--s115-accent-glow); }
    #${modalId} .s115-apply-btn:disabled { opacity: 0.45; box-shadow: none; }
    #${modalId} .s115-ctrl-short { display: none; }
    @media (max-width: 768px) {
      #${modalId} { padding: 0; align-items: flex-end; }
      #${modalId} .stash-115-dialog { width: 100vw; max-width: 100vw; height: 92vh; height: 92dvh; max-height: 92vh; max-height: 92dvh; border-radius: 18px 18px 0 0; border-left: 0; border-right: 0; border-bottom: 0; }
      #${modalId} .stash-115-head { flex-wrap: nowrap; gap: 8px; padding: 9px 12px; }
      #${modalId} .stash-115-head h3 { font-size: 15px; min-width: 0; flex: 1 1 auto; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #${modalId} .stash-115-modes { flex: 0 0 auto; padding: 2px; gap: 2px; }
      #${modalId} .stash-115-mode { height: 28px; padding: 0 8px; font-size: 11.5px; white-space: nowrap; }
      #${modalId} .stash-115-head [data-close] { padding: 0 10px; height: 30px; font-size: 12px; flex: 0 0 auto; white-space: nowrap; }
      #${modalId} .s115-modal-toolbar { padding: 7px 12px; gap: 6px; }
      #${modalId} .s115-modal-meta-row { flex-wrap: nowrap; gap: 8px; overflow: hidden; white-space: nowrap; }
      #${modalId} .stash-115-summary-phase { flex: 0 0 auto; font-size: 12px; }
      #${modalId} .stash-115-canonical, #${modalId} .stash-115-filter, #${modalId} .stash-115-mode-note { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; }
      #${modalId} .s115-modal-filter-row { flex-wrap: nowrap; justify-content: flex-start; gap: 6px; overflow-x: auto; overflow-y: hidden; -webkit-overflow-scrolling: touch; scrollbar-width: none; mask-image: linear-gradient(90deg, #000 0%, #000 calc(100% - 20px), transparent 100%); -webkit-mask-image: linear-gradient(90deg, #000 0%, #000 calc(100% - 20px), transparent 100%); }
      #${modalId} .s115-modal-filter-row::-webkit-scrollbar { display: none; }
      #${modalId} .stash-115-status-filters, #${modalId} .stash-115-source-tools { flex-wrap: nowrap; flex: 0 0 auto; gap: 5px; }
      #${modalId} .stash-115-status-button, #${modalId} .stash-115-source-button { flex: 0 0 auto; height: 28px; padding: 0 10px; white-space: nowrap; }
      #${modalId} .stash-115-source-count { flex: 0 0 auto; white-space: nowrap; }
      #${modalId} .stash-115-body { padding: 0 12px; }
      #${modalId} .stash-115-items { max-height: none; min-height: 0; flex: 1 1 auto; padding: 6px 0 10px; }
      #${modalId} .stash-115-candidate { padding: 9px 10px; gap: 8px; }
      #${modalId} .stash-115-candidate-head { gap: 4px; }
      #${modalId} .s115-cand-badge { padding: 1px 6px; font-size: 10.5px; }
      #${modalId} .s115-cand-btn { min-height: 32px; height: 32px; padding: 0 11px; font-size: 11.5px; }
      #${modalId} .stash-115-foot { flex-wrap: nowrap; gap: 6px; padding: 9px 12px calc(9px + env(safe-area-inset-bottom, 0px)); }
      #${modalId} .stash-115-controls { flex-wrap: nowrap; gap: 6px; margin-right: 0; flex: 0 0 auto; }
      #${modalId} .stash-115-controls button:disabled { display: none !important; }
      #${modalId} .stash-115-foot button { height: 36px; padding: 0 10px; font-size: 12.5px; white-space: nowrap; }
      #${modalId} .s115-apply-btn { flex: 1 1 auto; min-width: 0; justify-content: center; overflow: hidden; text-overflow: ellipsis; }
    }
    @media (max-width: 540px) {
      #${modalId} .stash-115-canonical { display: none !important; }
      #${modalId} .s115-ctrl-full { display: none; }
      #${modalId} .s115-ctrl-short { display: inline; }
    }

    /* Pre-Creation Batch Estimate & Anti-Mistouch Confirm Dialog (#stash-115-confirm-modal) */
    #${confirmModalId} { position: fixed; inset: 0; z-index: 20010; display: none; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 6, 11, 0.80); backdrop-filter: blur(10px); }
    #${confirmModalId} .s115-confirm-dialog { width: min(500px, 94vw); border: 1px solid var(--s115-border-strong); border-radius: var(--s115-radius-shell); background: var(--s115-surface-solid); color: var(--s115-text); box-shadow: var(--s115-shadow-shell); overflow: hidden; display: flex; flex-direction: column; }
    #${confirmModalId}[data-risk="blocked"] .s115-confirm-dialog { border-color: rgba(248, 113, 113, 0.58); }
    #${confirmModalId}[data-risk="high"] .s115-confirm-dialog { border-color: rgba(251, 191, 36, 0.58); }
    #${confirmModalId} .s115-confirm-head { display: flex; align-items: center; gap: 10px; padding: 14px 18px; border-bottom: 1px solid var(--s115-border); background: var(--s115-surface-raised); }
    #${confirmModalId}[data-risk="blocked"] .s115-confirm-head { background: rgba(127, 29, 29, 0.28); border-bottom-color: rgba(248, 113, 113, 0.26); }
    #${confirmModalId}[data-risk="high"] .s115-confirm-head { background: rgba(120, 53, 15, 0.28); border-bottom-color: rgba(251, 191, 36, 0.26); }
    #${confirmModalId} .s115-confirm-head h4 { margin: 0; font-size: 15.5px; font-weight: 750; line-height: 1.35; }
    #${confirmModalId}[data-risk="blocked"] .s115-confirm-head h4 { color: #fecaca; }
    #${confirmModalId}[data-risk="high"] .s115-confirm-head h4 { color: #fde68a; }
    #${confirmModalId} .s115-confirm-body { padding: 16px 18px; display: flex; flex-direction: column; gap: 11px; font-size: 13px; line-height: 1.55; color: var(--s115-text-secondary); }
    #${confirmModalId} .s115-confirm-summary-box { padding: 10px 12px; border-radius: var(--s115-radius-ctrl); border: 1px solid var(--s115-border); background: rgba(0, 0, 0, 0.26); display: flex; flex-direction: column; gap: 5px; font-variant-numeric: tabular-nums; }
    #${confirmModalId} .s115-confirm-summary-line { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px; }
    #${confirmModalId} .s115-confirm-summary-line strong { color: var(--s115-text); font-weight: 700; }
    #${confirmModalId}[data-risk="blocked"] .s115-confirm-count { color: #fca5a5; font-size: 15px; font-weight: 800; }
    #${confirmModalId}[data-risk="high"] .s115-confirm-count { color: #fcd34d; font-size: 15px; font-weight: 800; }
    #${confirmModalId}[data-risk="normal"] .s115-confirm-count { color: var(--s115-accent-bright); font-size: 15px; font-weight: 800; }
    #${confirmModalId} .s115-confirm-check-label { display: flex; align-items: flex-start; gap: 9px; padding: 10px 12px; border-radius: var(--s115-radius-ctrl); border: 1px solid rgba(251, 191, 36, 0.38); background: rgba(245, 158, 11, 0.10); color: #fef3c7; font-size: 12.5px; font-weight: 600; cursor: pointer; user-select: none; }
    #${confirmModalId} .s115-confirm-check-label input[type="checkbox"] { margin-top: 2px; width: 16px; height: 16px; flex: 0 0 16px; accent-color: #f59e0b; cursor: pointer; }
    #${confirmModalId} .s115-confirm-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 10px; padding: 12px 18px; border-top: 1px solid var(--s115-border); background: var(--s115-surface-raised); }
    #${confirmModalId} .s115-confirm-btn { min-height: 36px; padding: 0 16px; border-radius: var(--s115-radius-ctrl); border: 1px solid var(--s115-border-strong); background: rgba(255, 255, 255, 0.06); color: var(--s115-text); font-size: 13px; font-weight: 650; cursor: pointer; transition: all 0.15s ease; }
    #${confirmModalId} .s115-confirm-btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.12); color: #fff; }
    #${confirmModalId} .s115-confirm-btn:focus-visible { outline: 2px solid var(--s115-accent-bright); outline-offset: 2px; }
    #${confirmModalId} .s115-confirm-btn.is-safe-primary { border-color: var(--s115-accent-border); background: var(--s115-accent-grad); color: var(--s115-accent-fg); font-weight: 700; box-shadow: var(--s115-accent-glow); }
    #${confirmModalId} .s115-confirm-btn.is-warn-confirm { border-color: rgba(251, 191, 36, 0.55); background: rgba(245, 158, 11, 0.20); color: #fde68a; font-weight: 700; }
    #${confirmModalId} .s115-confirm-btn.is-warn-confirm:hover:not(:disabled) { background: rgba(245, 158, 11, 0.32); color: #fff; }
    #${confirmModalId} .s115-confirm-btn:disabled { opacity: 0.38; cursor: not-allowed; box-shadow: none; }
    @media (max-width: 680px) {
      #${confirmModalId} { padding: 0; align-items: flex-end; }
      #${confirmModalId} .s115-confirm-dialog { width: 100vw; max-width: 100vw; border-radius: 18px 18px 0 0; border-left: 0; border-right: 0; border-bottom: 0; }
      #${confirmModalId} .s115-confirm-foot { padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px)); }
      #${confirmModalId} .s115-confirm-btn { flex: 1 1 auto; min-height: 40px; justify-content: center; }
    }

    /* App Workbench Shell (#stash-task-center-modal) */
    #${taskCenterModalId} { position: fixed; inset: 0; z-index: 10020; display: none; align-items: center; justify-content: center; padding: 16px; background: rgba(3, 5, 10, 0.76); backdrop-filter: blur(8px); }
    #${taskCenterModalId} .stash-task-center-dialog { display: grid; grid-template-columns: 236px minmax(0, 1fr); width: min(1160px, 96vw); height: min(780px, 90vh); overflow: hidden; border: 1px solid var(--s115-border-strong); border-radius: var(--s115-radius-shell); background: var(--s115-surface-solid); color: var(--s115-text); box-shadow: var(--s115-shadow-shell); }
    #${taskCenterModalId} .s115-wb-sidebar { display: flex; flex-direction: column; gap: 12px; padding: 15px 12px 13px; border-right: 1px solid var(--s115-border); background: var(--s115-surface-sidebar); overflow-y: auto; }
    #${taskCenterModalId} .s115-wb-brand { display: flex; flex-direction: column; gap: 7px; padding: 2px 6px 10px; border-bottom: 1px solid var(--s115-border); }
    #${taskCenterModalId} .s115-wb-brand-title { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 800; letter-spacing: 0.01em; color: var(--s115-text); }
    #${taskCenterModalId} .s115-wb-status-pill { display: inline-flex; align-items: center; gap: 6px; align-self: flex-start; padding: 2px 9px; border-radius: 999px; border: 1px solid rgba(52, 211, 153, 0.36); background: rgba(16, 185, 129, 0.14); color: #6ee7b7; font-size: 11px; font-weight: 650; }
    #${taskCenterModalId} .s115-wb-status-pill::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
    #${taskCenterModalId} .s115-wb-status-pill.is-shadow { border-color: rgba(251, 191, 36, 0.48); background: rgba(245, 158, 11, 0.16); color: #fcd34d; }
    #${taskCenterModalId} .s115-wb-nav-section { display: flex; flex-direction: column; gap: 3px; }
    #${taskCenterModalId} .s115-wb-nav-heading { padding: 0 8px 4px; color: var(--s115-muted); font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; }
    #${taskCenterModalId} .s115-wb-nav-item { display: flex; align-items: center; gap: 9px; width: 100%; padding: 8px 10px; border: 1px solid transparent; border-radius: var(--s115-radius-ctrl); background: transparent; color: var(--s115-text-secondary); font-size: 13px; font-weight: 600; text-align: left; cursor: pointer; transition: all 0.14s ease; }
    #${taskCenterModalId} .s115-wb-nav-item:hover { background: rgba(255, 255, 255, 0.05); color: #fff; }
    #${taskCenterModalId} .s115-wb-nav-item.active { border-color: var(--s115-accent-border); background: var(--s115-accent-soft); color: #fff; font-weight: 700; }
    #${taskCenterModalId} .s115-wb-nav-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #${taskCenterModalId} .s115-nav-lbl-short { display: none; }
    #${taskCenterModalId} .s115-wb-mobile-actions { display: none; }
    #${taskCenterModalId} .s115-wb-mobile-save-mini { display: none; }
    #${taskCenterModalId} .s115-wb-nav-badge { padding: 1px 7px; border-radius: 999px; background: rgba(255, 255, 255, 0.12); color: #fff; font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; }
    #${taskCenterModalId} .s115-wb-nav-badge.active { background: var(--s115-accent); }
    #${taskCenterModalId} .s115-wb-dirty-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--s115-warning); box-shadow: 0 0 8px rgba(245, 158, 11, 0.8); flex: none; }
    #${taskCenterModalId} .s115-wb-dirty-dot[hidden] { display: none !important; }
    #${taskCenterModalId} .s115-wb-theme-box { margin-top: auto; padding: 10px 6px 2px; border-top: 1px solid var(--s115-border); display: flex; flex-direction: column; gap: 6px; }
    #${taskCenterModalId} .s115-wb-theme-label { display: flex; align-items: center; gap: 6px; color: var(--s115-muted); font-size: 11.5px; font-weight: 650; }
    #${taskCenterModalId} .s115-wb-theme-pills { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; padding: 3px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-ctrl); background: rgba(0, 0, 0, 0.28); }
    #${taskCenterModalId} .s115-wb-theme-btn { height: 27px; padding: 0 4px; border: 0; border-radius: calc(var(--s115-radius-ctrl) - 2px); background: transparent; color: var(--s115-muted); font-size: 11.5px; font-weight: 650; cursor: pointer; transition: all 0.14s ease; }
    #${taskCenterModalId} .s115-wb-theme-btn:hover { color: var(--s115-text); }
    #${taskCenterModalId} .s115-wb-theme-btn.active { background: var(--s115-accent-grad); color: var(--s115-accent-fg); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.28); }

    #${taskCenterModalId} .s115-wb-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; background: var(--s115-surface-solid); }
    #${taskCenterModalId} .stash-task-center-head { flex: 0 0 auto; display: flex; align-items: center; gap: 10px; padding: 12px 18px; border-bottom: 1px solid var(--s115-border); background: var(--s115-surface-raised); flex-wrap: nowrap; }
    #${taskCenterModalId} .s115-wb-head-titles { flex: 1 1 0; min-width: 0; margin-right: auto; }
    #${taskCenterModalId} .s115-wb-head-titles h3 { margin: 0; font-size: 16px; font-weight: 750; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #${taskCenterModalId} .s115-wb-head-sub { color: var(--s115-muted); font-size: 11.5px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #${taskCenterModalId} .s115-wb-search-box { position: relative; display: flex; align-items: center; flex: 0 1 280px; width: min(280px, 100%); min-width: 160px; }
    #${taskCenterModalId} .s115-wb-search-icon { position: absolute; left: 10px; color: var(--s115-muted); pointer-events: none; }
    #${taskCenterModalId} .s115-wb-search-input { width: 100%; height: 32px; padding: 0 54px 0 31px; border: 1px solid var(--s115-border); border-radius: 999px; background: var(--s115-surface-input); color: var(--s115-text); font-size: 12.5px; }
    #${taskCenterModalId} .s115-wb-search-input:focus { border-color: var(--s115-accent-bright); outline: none; box-shadow: 0 0 0 3px var(--s115-accent-soft); }
    #${taskCenterModalId} .s115-wb-search-kbd { position: absolute; right: 10px; padding: 1px 6px; border: 1px solid var(--s115-border); border-radius: 5px; color: var(--s115-muted); font: 10.5px/1.3 var(--s115-font-mono); pointer-events: none; }
    #${taskCenterModalId} .s115-wb-search-clear { position: absolute; right: 7px; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 50%; background: rgba(255, 255, 255, 0.1); color: var(--s115-text); font-size: 13px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
    #${taskCenterModalId} .s115-wb-search-clear[hidden], #${taskCenterModalId} .s115-wb-search-kbd[hidden] { display: none !important; }
    #${taskCenterModalId} .s115-wb-head-btn { flex: 0 0 auto; white-space: nowrap; display: inline-flex; align-items: center; gap: 5px; height: 32px; padding: 0 11px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-ctrl); background: rgba(255, 255, 255, 0.045); color: var(--s115-text-secondary); font-size: 12.5px; font-weight: 600; cursor: pointer; }
    #${taskCenterModalId} .s115-wb-head-btn:hover { border-color: var(--s115-border-strong); color: #fff; }
    #${taskCenterModalId} .stash-task-center-body { flex: 1 1 auto; min-height: 0; padding: 16px 20px; overflow-y: auto; overscroll-behavior: contain; }
    #${taskCenterModalId} .stash-task-center-error { color: var(--s115-danger); font-size: 12.5px; margin-bottom: 8px; }
    #${taskCenterModalId} .stash-task-center-error:empty { display: none; }

    /* Monitor View KPI Cards, Progress Pod & Segmented Task Stream */
    #${taskCenterModalId} .stash-task-center-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
    #${taskCenterModalId} .stash-task-center-card { position: relative; padding: 12px 14px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-card); background: var(--s115-surface-raised); box-shadow: var(--s115-specular); overflow: hidden; }
    #${taskCenterModalId} .stash-task-center-card::before { content: ''; position: absolute; left: 0; top: 10px; bottom: 10px; width: 3px; border-radius: 0 3px 3px 0; background: var(--s115-accent-bright); }
    #${taskCenterModalId} .stash-task-center-card[data-kpi="waiting"]::before { background: #38bdf8; }
    #${taskCenterModalId} .stash-task-center-card[data-kpi="ready"]::before { background: var(--s115-warning); }
    #${taskCenterModalId} .stash-task-center-card[data-kpi="failed"]::before { background: var(--s115-danger); }
    #${taskCenterModalId} .stash-task-center-card span { display: block; color: var(--s115-muted); font-size: 12px; font-weight: 600; }
    #${taskCenterModalId} .stash-task-center-card strong { display: block; margin-top: 4px; font-size: 24px; font-weight: 800; font-variant-numeric: tabular-nums; color: var(--s115-text); }
    #${taskCenterModalId} .stash-task-center-card small { display: block; margin-top: 3px; color: var(--s115-muted); font-size: 11px; font-variant-numeric: tabular-nums; }
    #${taskCenterModalId} .s115-magnet-pod { padding: 13px 15px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-card); background: var(--s115-surface-raised); margin-bottom: 14px; }
    #${taskCenterModalId} .s115-magnet-pod-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    #${taskCenterModalId} .s115-magnet-pod-head h4 { margin: 0; font-size: 14px; font-weight: 750; }
    #${taskCenterModalId} .s115-magnet-pct { padding: 2px 9px; border-radius: 999px; background: var(--s115-accent-soft); color: var(--s115-accent-bright); font-size: 12px; font-weight: 750; font-variant-numeric: tabular-nums; }
    #${taskCenterModalId} .stash-task-center-progress { height: 8px; margin: 10px 0; overflow: hidden; border-radius: 999px; background: rgba(255, 255, 255, 0.08); }
    #${taskCenterModalId} .stash-task-center-progress > div { height: 100%; border-radius: 999px; background: var(--s115-accent-grad); transition: width 0.25s ease; }
    #${taskCenterModalId} .s115-magnet-pills { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 8px; }
    #${taskCenterModalId} .s115-magnet-pill { padding: 3px 10px; border-radius: 999px; border: 1px solid var(--s115-border); background: rgba(0, 0, 0, 0.22); color: var(--s115-text-secondary); font-size: 11.5px; font-variant-numeric: tabular-nums; }
    #${taskCenterModalId} .s115-magnet-errors { margin-top: 8px; font-size: 12px; color: var(--s115-warning); }
    #${taskCenterModalId} .s115-monitor-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
    #${taskCenterModalId} .s115-monitor-toolbar-right { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    #${taskCenterModalId} .s115-cleanup-btn { display: inline-flex; align-items: center; gap: 5px; height: 29px; padding: 0 12px; border: 1px solid rgba(248, 113, 113, 0.36); border-radius: 999px; background: rgba(239, 68, 68, 0.12); color: #fecaca; font-size: 12px; font-weight: 650; font-variant-numeric: tabular-nums; cursor: pointer; transition: all 0.14s ease; }
    #${taskCenterModalId} .s115-cleanup-btn:hover:not(:disabled) { border-color: rgba(248, 113, 113, 0.68); background: rgba(239, 68, 68, 0.22); color: #fff; }
    #${taskCenterModalId} .s115-cleanup-btn:disabled { opacity: 0.45; cursor: not-allowed; }
    #${taskCenterModalId} .s115-task-group-divider { display: flex; align-items: center; gap: 10px; margin: 12px 0 7px; color: var(--s115-muted); font-size: 11.5px; font-weight: 700; letter-spacing: 0.04em; }
    #${taskCenterModalId} .s115-task-group-divider:first-child { margin-top: 2px; }
    #${taskCenterModalId} .s115-task-group-divider::after { content: ''; flex: 1 1 auto; height: 1px; background: var(--s115-border); }
    #${taskCenterModalId} .s115-fast-lane-badge { display: inline-flex; align-items: center; gap: 3px; padding: 1.5px 7px; border-radius: 999px; border: 1px solid rgba(56, 189, 248, 0.45); background: rgba(14, 165, 233, 0.16); color: #7dd3fc; font-size: 10.5px; font-weight: 700; white-space: nowrap; }
    #${taskCenterModalId} .s115-seg-group { display: inline-flex; flex-wrap: wrap; gap: 3px; padding: 3px; border: 1px solid var(--s115-border); border-radius: 999px; background: rgba(0, 0, 0, 0.24); }
    #${taskCenterModalId} .s115-seg-btn { height: 27px; padding: 0 11px; border: 0; border-radius: 999px; background: transparent; color: var(--s115-muted); font-size: 12px; font-weight: 650; font-variant-numeric: tabular-nums; cursor: pointer; }
    #${taskCenterModalId} .s115-seg-btn.active { background: var(--s115-accent-grad); color: var(--s115-accent-fg); }
    #${taskCenterModalId} .stash-task-center-row { padding: 11px 13px; margin-bottom: 8px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-ctrl); background: rgba(255, 255, 255, 0.02); }
    #${taskCenterModalId} .stash-task-center-row-head { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; }
    #${taskCenterModalId} .stash-task-center-status { padding: 2px 8px; border-radius: 999px; background: rgba(255, 255, 255, 0.1); color: #fff; font-size: 11px; font-weight: 650; }
    #${taskCenterModalId} .stash-task-center-status[data-tone="active"] { background: rgba(56, 189, 248, 0.22); color: #7dd3fc; }
    #${taskCenterModalId} .stash-task-center-status[data-tone="success"] { background: rgba(16, 185, 129, 0.22); color: #6ee7b7; }
    #${taskCenterModalId} .stash-task-center-status[data-tone="failed"] { background: rgba(239, 68, 68, 0.24); color: #fca5a5; }
    #${taskCenterModalId} .stash-task-center-status[data-tone="waiting"] { background: rgba(245, 158, 11, 0.22); color: #fcd34d; }
    #${taskCenterModalId} .stash-task-center-time { margin-left: auto; color: var(--s115-muted); font-size: 11.5px; font-variant-numeric: tabular-nums; cursor: default; }
    #${taskCenterModalId} .stash-task-center-actions { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 5px; }
    #${taskCenterModalId} .stash-task-center-action { height: 26px; padding: 0 9px; border: 1px solid var(--s115-border); border-radius: 6px; background: rgba(255, 255, 255, 0.05); color: var(--s115-text-secondary); font-size: 11.5px; font-weight: 600; cursor: pointer; }
    #${taskCenterModalId} .stash-task-center-action:hover:not(:disabled) { border-color: var(--s115-border-strong); color: #fff; }
    #${taskCenterModalId} .stash-task-center-action.is-queue-open { border-color: var(--s115-accent-border); background: var(--s115-accent-soft); color: #fff; }
    #${taskCenterModalId} .stash-task-center-action[data-task-action="cancel"] { border-color: rgba(248, 113, 113, 0.35); color: #fecaca; }
    #${taskCenterModalId} .stash-task-center-action[data-task-action="delete"] { border-color: rgba(148, 163, 184, 0.28); color: var(--s115-muted); }
    #${taskCenterModalId} .stash-task-center-action[data-task-action="delete"]:hover:not(:disabled) { border-color: rgba(248, 113, 113, 0.55); background: rgba(239, 68, 68, 0.16); color: #fecaca; }
    #${taskCenterModalId} .stash-task-center-action:disabled { opacity: 0.38; cursor: not-allowed; }
    #${taskCenterModalId} .stash-task-center-meta { margin-top: 5px; color: var(--s115-muted); font-size: 12px; line-height: 1.5; font-variant-numeric: tabular-nums; }
    #${taskCenterModalId} .stash-task-center-empty { padding: 24px 12px; text-align: center; color: var(--s115-muted); font-size: 13px; }

    /* 6-Page Settings, Toggle Switch Cards, Progressive Drawers & Sticky Footer */
    #${taskCenterModalId} .stash-settings-wrap { display: flex; flex-direction: column; gap: 14px; }
    #${taskCenterModalId} .stash-settings-banner { padding: 10px 13px; border: 1px solid var(--s115-border-strong); border-radius: var(--s115-radius-ctrl); background: var(--s115-accent-soft); color: var(--s115-text); font-size: 12.5px; line-height: 1.55; }
    #${taskCenterModalId} .stash-settings-banner.warn { border-color: rgba(251, 191, 36, 0.48); background: rgba(245, 158, 11, 0.14); color: #fde68a; }
    #${taskCenterModalId} .s115-search-banner { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 13px; border: 1px solid var(--s115-accent-border); border-radius: var(--s115-radius-ctrl); background: rgba(0, 0, 0, 0.26); font-size: 12.5px; color: var(--s115-text); }
    #${taskCenterModalId} .s115-search-banner[hidden] { display: none !important; }
    #${taskCenterModalId} .stash-settings-group { padding: 16px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-card); background: var(--s115-surface-raised); box-shadow: var(--s115-specular); }
    #${taskCenterModalId} .stash-settings-group[hidden] { display: none !important; }
    #${taskCenterModalId} .stash-settings-group h4 { margin: 0 0 4px; font-size: 15px; font-weight: 750; color: var(--s115-text); }
    #${taskCenterModalId} .s115-group-desc { margin: 0 0 14px; color: var(--s115-muted); font-size: 12px; }
    #${taskCenterModalId} .s115-subcard-title { grid-column: 1 / -1; margin: 8px 0 2px; padding-top: 10px; border-top: 1px solid var(--s115-border); color: var(--s115-accent-bright); font-size: 12.5px; font-weight: 750; letter-spacing: 0.02em; }
    #${taskCenterModalId} .s115-subcard-title:first-child { margin-top: 0; padding-top: 0; border-top: 0; }
    #${taskCenterModalId} .stash-settings-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 11px 14px; align-items: start; }
    #${taskCenterModalId} .stash-settings-field { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; color: var(--s115-text-secondary); }
    #${taskCenterModalId} .stash-settings-field.full { grid-column: 1 / -1; }
    #${taskCenterModalId} .stash-settings-field[hidden] { display: none !important; }
    #${taskCenterModalId} .stash-settings-label-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-height: 22px; }
    #${taskCenterModalId} .stash-settings-field label { font-weight: 650; color: var(--s115-text); margin: 0; }
    #${taskCenterModalId} .s115-collapsed-hit-badge { padding: 1px 7px; border-radius: 999px; border: 1px solid rgba(251, 191, 36, 0.45); background: rgba(245, 158, 11, 0.14); color: #fcd34d; font-size: 10.5px; font-weight: 650; }
    #${taskCenterModalId} .s115-collapsed-hit-badge[hidden] { display: none !important; }

    /* 17 Modern Toggle Switch Card Rows */
    #${taskCenterModalId} .stash-settings-field.s115-toggle-card { padding: 10px 13px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-ctrl); background: rgba(0, 0, 0, 0.2); transition: border-color 0.15s ease, background-color 0.15s ease; }
    #${taskCenterModalId} .stash-settings-field.s115-toggle-card.is-checked { border-color: var(--s115-border-strong); background: rgba(255, 255, 255, 0.03); }
    #${taskCenterModalId} .stash-settings-field.s115-toggle-card.is-warning-card { border-color: rgba(251, 191, 36, 0.42); background: rgba(245, 158, 11, 0.08); }
    #${taskCenterModalId} .s115-toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
    #${taskCenterModalId} .s115-toggle-copy { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1 1 auto; }
    #${taskCenterModalId} .s115-toggle-title { cursor: pointer; font-size: 13px; font-weight: 650; color: var(--s115-text); }
    #${taskCenterModalId} .s115-switch { position: relative; display: inline-flex; align-items: center; width: 42px; height: 24px; flex: 0 0 42px; cursor: pointer; margin: 0; }
    #${taskCenterModalId} .s115-switch-input { position: absolute; width: 1px; height: 1px; opacity: 0; margin: 0; pointer-events: none; }
    #${taskCenterModalId} .s115-switch-track { position: relative; width: 42px; height: 24px; border-radius: 999px; background: rgba(255, 255, 255, 0.16); border: 1px solid rgba(255, 255, 255, 0.14); transition: background 0.18s ease, border-color 0.18s ease; }
    #${taskCenterModalId} .s115-switch-thumb { position: absolute; left: 2px; top: 2px; width: 18px; height: 18px; border-radius: 50%; background: #f8fafc; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45); transition: transform 0.18s cubic-bezier(0.2, 0.85, 0.32, 1.2); }
    #${taskCenterModalId} .s115-switch-input:checked + .s115-switch-track { background: var(--s115-accent); border-color: var(--s115-accent-border); }
    #${taskCenterModalId} .s115-switch-input:checked + .s115-switch-track .s115-switch-thumb { transform: translateX(18px); }
    #${taskCenterModalId} .s115-switch-input:focus-visible + .s115-switch-track { outline: 2px solid var(--s115-accent-bright); outline-offset: 2px; }
    #${taskCenterModalId} .s115-switch-input:disabled + .s115-switch-track { opacity: 0.45; cursor: not-allowed; }

    #${taskCenterModalId} .s115-drawer-toggle { grid-column: 1 / -1; display: inline-flex; align-items: center; gap: 7px; padding: 8px 12px; border: 1px dashed var(--s115-border-strong); border-radius: var(--s115-radius-ctrl); background: rgba(255, 255, 255, 0.025); color: var(--s115-text-secondary); font-size: 12.5px; font-weight: 650; cursor: pointer; text-align: left; }
    #${taskCenterModalId} .s115-drawer-toggle:hover { color: #fff; background: rgba(255, 255, 255, 0.05); }
    #${taskCenterModalId} .s115-drawer-toggle[hidden], #${taskCenterModalId} .s115-inline-hint[hidden] { display: none !important; }
    #${taskCenterModalId} .s115-inline-hint { grid-column: 1 / -1; padding: 8px 11px; border-radius: var(--s115-radius-ctrl); border: 1px solid rgba(251, 191, 36, 0.4); background: rgba(245, 158, 11, 0.11); color: #fde68a; font-size: 12px; }

    #${taskCenterModalId} .stash-settings-field input[type="text"],
    #${taskCenterModalId} .stash-settings-field input[type="password"],
    #${taskCenterModalId} .stash-settings-field input[type="number"],
    #${taskCenterModalId} .stash-settings-field select,
    #${taskCenterModalId} .stash-settings-field textarea { width: 100%; box-sizing: border-box; padding: 8px 11px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-ctrl); background: var(--s115-surface-input); color: var(--s115-text); font-size: 13px; }
    #${taskCenterModalId} .stash-settings-field textarea { min-height: 62px; resize: vertical; font-family: var(--s115-font-mono); }
    #${taskCenterModalId} .stash-settings-hint { color: var(--s115-muted); font-size: 11.5px; line-height: 1.45; }
    #${taskCenterModalId} .stash-settings-secret-row { display: flex; gap: 8px; align-items: center; }
    #${taskCenterModalId} .stash-settings-secret-badge { flex: none; padding: 1.5px 8px; border-radius: 999px; font-size: 11px; font-weight: 650; }
    #${taskCenterModalId} .stash-settings-secret-badge.ok { background: rgba(16, 185, 129, 0.18); border: 1px solid rgba(52, 211, 153, 0.42); color: #6ee7b7; }
    #${taskCenterModalId} .stash-settings-secret-badge.empty { background: rgba(255, 255, 255, 0.06); border: 1px solid var(--s115-border); color: var(--s115-muted); }
    #${taskCenterModalId} .s115-secret-clear-pill { display: inline-flex; align-items: center; gap: 5px; height: 32px; padding: 0 10px; border: 1px solid var(--s115-border); border-radius: var(--s115-radius-ctrl); background: rgba(255, 255, 255, 0.04); color: var(--s115-text-secondary); font-size: 11.5px; font-weight: 600; white-space: nowrap; cursor: pointer; margin: 0; }
    #${taskCenterModalId} .s115-secret-clear-pill.is-clearing { border-color: rgba(248, 113, 113, 0.55); background: rgba(239, 68, 68, 0.18); color: #fecaca; }
    #${taskCenterModalId} .stash-settings-preview { grid-column: 1 / -1; margin-top: 4px; padding: 10px 12px; border: 1px dashed var(--s115-border-strong); border-radius: var(--s115-radius-ctrl); background: rgba(0, 0, 0, 0.28); font: 12px/1.6 var(--s115-font-mono); color: var(--s115-text-secondary); word-break: break-all; white-space: pre-line; }
    #${taskCenterModalId} .stash-settings-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 9px; margin-top: 12px; }
    #${taskCenterModalId} .stash-settings-btn { height: 34px; padding: 0 14px; border: 1px solid var(--s115-border-strong); border-radius: var(--s115-radius-ctrl); background: rgba(255, 255, 255, 0.06); color: var(--s115-text); font-size: 12.5px; font-weight: 650; cursor: pointer; transition: all 0.14s ease; }
    #${taskCenterModalId} .stash-settings-btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.12); }
    #${taskCenterModalId} .stash-settings-btn.primary { border-color: var(--s115-accent-border); background: var(--s115-accent-grad); color: var(--s115-accent-fg); box-shadow: var(--s115-accent-glow); padding: 0 18px; font-size: 13px; font-weight: 700; }
    #${taskCenterModalId} .stash-settings-btn.primary:hover:not(:disabled) { background: var(--s115-accent-grad-hover); }
    #${taskCenterModalId} .stash-settings-btn:disabled { opacity: 0.45; cursor: not-allowed; box-shadow: none; }
    #${taskCenterModalId} .stash-settings-test-out { margin-top: 8px; padding: 9px 12px; border-radius: var(--s115-radius-ctrl); background: rgba(0, 0, 0, 0.35); border: 1px solid var(--s115-border); font: 12px/1.55 var(--s115-font-mono); white-space: pre-wrap; word-break: break-word; color: var(--s115-text-secondary); }
    #${taskCenterModalId} .stash-settings-test-out.ok { border-color: rgba(52, 211, 153, 0.5); color: #a7f3d0; }
    #${taskCenterModalId} .stash-settings-test-out.fail { border-color: rgba(248, 113, 113, 0.55); color: #fecaca; }

    /* Sticky Frosted Save Footer */
    #${taskCenterModalId} .s115-wb-footer { flex: 0 0 auto; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 11px 20px; border-top: 1px solid var(--s115-border); background: var(--s115-surface); backdrop-filter: var(--s115-backdrop); }
    #${taskCenterModalId} .s115-wb-footer[hidden] { display: none !important; }
    #${taskCenterModalId} .s115-wb-dirty-status { font-size: 12.5px; color: var(--s115-muted); font-variant-numeric: tabular-nums; }
    #${taskCenterModalId} .s115-dirty-short { display: none; }
    #${taskCenterModalId} .s115-wb-dirty-status.is-dirty { color: #fcd34d; font-weight: 700; }
    #${taskCenterModalId} .s115-wb-dirty-status.is-error { color: #f87171; font-weight: 700; }
    #${taskCenterModalId} .s115-wb-dirty-status.is-saved { color: #6ee7b7; font-weight: 650; }
    #${taskCenterModalId} .s115-wb-footer-actions { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; }

    /* Help ? Button & 4-Section Popover */
    #${taskCenterModalId} .stash-settings-help-btn { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 19px; height: 19px; margin: 0; padding: 0; border: 1px solid var(--s115-border-strong); border-radius: 50%; background: var(--s115-accent-soft); color: var(--s115-text); font-size: 11.5px; font-weight: 800; line-height: 1; cursor: pointer; user-select: none; }
    #${taskCenterModalId} .stash-settings-help-btn:hover, #${taskCenterModalId} .stash-settings-help-btn.is-open { border-color: var(--s115-accent-border); background: var(--s115-accent-grad); color: var(--s115-accent-fg); }
    .stash-settings-popover { position: fixed; z-index: 10040; box-sizing: border-box; width: min(420px, calc(100vw - 24px)); max-height: min(420px, calc(100vh - 28px)); display: flex; flex-direction: column; overflow: visible; pointer-events: auto; }
    .stash-settings-popover-inner { position: relative; z-index: 1; display: flex; flex-direction: column; width: 100%; max-height: inherit; min-height: 0; overflow: hidden; border: 1px solid var(--s115-border-strong); border-radius: var(--s115-radius-card); background: var(--s115-surface-solid); color: var(--s115-text); font-size: 12.5px; line-height: 1.58; box-shadow: 0 22px 56px rgba(0, 0, 0, 0.72), var(--s115-specular); }
    .stash-settings-popover-arrow { position: absolute; z-index: 2; width: 12px; height: 12px; box-sizing: border-box; pointer-events: none; transform: translateX(-50%) rotate(45deg); background: var(--s115-surface-solid); }
    .stash-settings-popover[data-placement="top"] .stash-settings-popover-arrow { bottom: -6px; border-right: 1px solid var(--s115-border-strong); border-bottom: 1px solid var(--s115-border-strong); }
    .stash-settings-popover[data-placement="bottom"] .stash-settings-popover-arrow { top: -6px; border-left: 1px solid var(--s115-border-strong); border-top: 1px solid var(--s115-border-strong); }
    .stash-settings-popover-head { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 13px; border-bottom: 1px solid var(--s115-border); background: var(--s115-surface-raised); }
    .stash-settings-popover-title { color: var(--s115-accent-bright); font-size: 13px; font-weight: 750; }
    .stash-settings-popover-close { width: 24px; height: 24px; padding: 0; border: 1px solid var(--s115-border); border-radius: 6px; background: rgba(255, 255, 255, 0.06); color: var(--s115-text); font-size: 15px; cursor: pointer; }
    .stash-settings-popover-body { flex: 1 1 auto; min-height: 0; padding: 10px 13px 12px; overflow-y: auto; overscroll-behavior: contain; }
    .stash-settings-popover-sec { margin-top: 8px; }
    .stash-settings-popover-sec:first-child { margin-top: 0; }
    .stash-settings-popover-sec-title { color: var(--s115-accent-bright); font-weight: 700; margin-right: 4px; }
    .stash-settings-popover-sec-text { white-space: pre-line; word-break: break-word; color: var(--s115-text-secondary); }
    .stash-settings-popover-sec.is-risk { margin-top: 9px; padding: 8px 10px; border: 1px solid rgba(251, 191, 36, 0.45); border-left: 3px solid var(--s115-warning); border-radius: 8px; background: rgba(245, 158, 11, 0.12); color: #fde68a; }
    .stash-settings-popover-sec.is-risk .stash-settings-popover-sec-title { color: #fbbf24; }
    .stash-settings-popover-sec.is-risk .stash-settings-popover-sec-text { color: #fef3c7; }
    .stash-settings-help-examples { display: flex; flex-direction: column; gap: 5px; margin-top: 6px; }
    .stash-settings-help-example { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 5px 8px; border: 1px solid var(--s115-border); border-radius: 7px; background: rgba(0, 0, 0, 0.35); }
    .stash-settings-help-ex-tag { padding: 1px 6px; border-radius: 4px; background: var(--s115-accent-soft); color: var(--s115-text); font-size: 11px; font-weight: 650; }
    .stash-settings-help-ex-code { flex: 1 1 auto; min-width: 120px; color: #f8fafc; font: 11.5px/1.45 var(--s115-font-mono); word-break: break-all; user-select: all; }
    .stash-settings-help-copy { margin-left: auto; padding: 2px 9px; border: 1px solid var(--s115-border-strong); border-radius: 5px; background: var(--s115-surface-raised); color: var(--s115-text); font-size: 11px; font-weight: 650; cursor: pointer; }
    .stash-settings-help-copy.copied { border-color: rgba(52, 211, 153, 0.6); background: rgba(16, 185, 129, 0.22); color: #6ee7b7; }

    /* Responsive Mobile Workbench (<= 768px) & Help Bottom Sheet (<= 640px) */
    @media (max-width: 640px) {
      .stash-settings-popover { left: 0 !important; right: 0 !important; bottom: 0 !important; top: auto !important; width: 100vw !important; max-height: min(72vh, 520px) !important; max-height: min(72dvh, 520px) !important; }
      .stash-settings-popover-arrow { display: none !important; }
      .stash-settings-popover-inner { border-radius: 18px 18px 0 0; border-left: 0; border-right: 0; border-bottom: 0; padding-bottom: env(safe-area-inset-bottom, 0px); }
      .stash-settings-popover-close { width: 34px; height: 34px; font-size: 18px; }
    }
    @media (max-width: 768px) {
      #${taskCenterModalId} { padding: 0; }
      #${taskCenterModalId} .stash-task-center-dialog { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); width: 100vw; max-width: 100vw; height: 100vh; height: 100dvh; max-height: 100dvh; border-radius: 0; border: 0; }
      #${taskCenterModalId} .s115-wb-sidebar { flex-direction: column; gap: 6px; padding: 6px 12px 6px; border-right: 0; border-bottom: 1px solid var(--s115-border); overflow: visible; }
      #${taskCenterModalId} .s115-wb-brand { flex-direction: row; align-items: center; justify-content: flex-start; gap: 7px; min-height: 36px; padding: 0; border-bottom: 0; }
      #${taskCenterModalId} .s115-wb-brand-title { font-size: 14px; white-space: nowrap; gap: 6px; }
      #${taskCenterModalId} .s115-wb-status-pill { align-self: center; font-size: 0; width: 8px; height: 8px; padding: 0; border: 0; background: transparent; flex: 0 0 8px; }
      #${taskCenterModalId} .s115-wb-status-pill::before { width: 8px; height: 8px; box-shadow: 0 0 8px currentColor; }
      #${taskCenterModalId} .s115-wb-mobile-actions { display: inline-flex; align-items: center; gap: 5px; margin-left: auto; flex: 0 0 auto; }
      #${taskCenterModalId} .s115-wb-mobile-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; padding: 0; border: 1px solid var(--s115-border); border-radius: 9px; background: rgba(255, 255, 255, 0.05); color: var(--s115-text-secondary); cursor: pointer; }
      #${taskCenterModalId} .s115-wb-mobile-icon-btn:hover,
      #${taskCenterModalId} .s115-wb-mobile-icon-btn.active { border-color: var(--s115-accent-border); background: var(--s115-accent-soft); color: #fff; }
      #${taskCenterModalId} .s115-wb-mobile-save-mini { height: 30px; padding: 0 10px; border: 1px solid var(--s115-accent-border); border-radius: 8px; background: var(--s115-accent-grad); color: var(--s115-accent-fg); font-size: 12px; font-weight: 700; white-space: nowrap; cursor: pointer; }
      #${taskCenterModalId} .s115-wb-theme-box { display: none !important; }
      #${taskCenterModalId} .s115-wb-nav-heading { display: none; }
      #${taskCenterModalId} .s115-nav-lbl-full { display: none; }
      #${taskCenterModalId} .s115-nav-lbl-short { display: inline; }
      #${taskCenterModalId} .s115-wb-nav-scroll { display: flex; flex-direction: row; align-items: center; gap: 6px; overflow-x: auto; overflow-y: hidden; -webkit-overflow-scrolling: touch; scrollbar-width: none; padding-bottom: 0; mask-image: linear-gradient(90deg, #000 0%, #000 calc(100% - 24px), transparent 100%); -webkit-mask-image: linear-gradient(90deg, #000 0%, #000 calc(100% - 24px), transparent 100%); }
      #${taskCenterModalId} .s115-wb-nav-scroll::-webkit-scrollbar { display: none; }
      #${taskCenterModalId} .s115-wb-nav-section { flex-direction: row; gap: 6px; flex: none; }
      #${taskCenterModalId} .s115-wb-nav-item { width: auto; flex: none; height: 32px; padding: 0 11px; border-radius: 999px; background: rgba(255, 255, 255, 0.04); font-size: 12.5px; gap: 6px; }
      #${taskCenterModalId} .stash-task-center-head { display: none !important; }
      #${taskCenterModalId}.is-mobile-search-open .stash-task-center-head,
      #${taskCenterModalId}.is-searching .stash-task-center-head { display: flex !important; padding: 6px 12px; gap: 8px; }
      #${taskCenterModalId} .s115-wb-head-titles,
      #${taskCenterModalId} .stash-task-center-head .s115-wb-head-btn { display: none !important; }
      #${taskCenterModalId} .s115-wb-search-box { flex: 1 1 100%; width: 100%; max-width: none; min-width: 0; order: 1; }
      #${taskCenterModalId} .s115-wb-search-input { height: 34px; font-size: 13px; }
      #${taskCenterModalId} .stash-task-center-body { padding: 12px; }
      #${taskCenterModalId} .stash-task-center-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      #${taskCenterModalId} .stash-task-center-action { height: 34px; padding: 0 11px; font-size: 12px; }
      #${taskCenterModalId} .stash-settings-grid { grid-template-columns: minmax(0, 1fr); }
      #${taskCenterModalId} .stash-settings-group { padding: 13px; }
      #${taskCenterModalId} .s115-wb-footer { flex-wrap: nowrap; gap: 8px; padding: 8px 12px calc(8px + env(safe-area-inset-bottom, 0px)); }
      #${taskCenterModalId} .s115-wb-dirty-status { flex: 1 1 auto; min-width: 0; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #${taskCenterModalId} .s115-dirty-full { display: none; }
      #${taskCenterModalId} .s115-dirty-short { display: inline; }
      #${taskCenterModalId} .s115-wb-footer-actions { flex: 0 0 auto; gap: 6px; }
      #${taskCenterModalId} .s115-wb-footer .stash-settings-btn { height: 34px; padding: 0 11px; font-size: 12px; white-space: nowrap; }
      #${taskCenterModalId} .stash-settings-help-btn { width: 22px; height: 22px; font-size: 12px; }
      #${taskCenterModalId}.is-keyboard-open .s115-wb-nav-scroll { display: none !important; }
      #${taskCenterModalId}.is-keyboard-open .s115-wb-footer { display: none !important; }
      #${taskCenterModalId}.is-keyboard-open[data-active-tab="settings"] .s115-wb-mobile-save-mini { display: inline-flex; align-items: center; justify-content: center; }
    }
    @media (max-width: 768px) and (max-height: 480px) {
      #${taskCenterModalId} .s115-wb-sidebar { padding: 4px 10px; gap: 4px; }
      #${taskCenterModalId} .s115-wb-brand { min-height: 32px; }
      #${taskCenterModalId} .s115-wb-nav-item { height: 28px; padding: 0 10px; font-size: 12px; }
      #${taskCenterModalId} .s115-wb-footer { display: none !important; }
      #${taskCenterModalId} .s115-wb-footer.has-save-error:not([hidden]) { display: flex !important; }
      #${taskCenterModalId}[data-active-tab="settings"] .s115-wb-mobile-save-mini { display: inline-flex; align-items: center; justify-content: center; }
    }
    @media (max-width: 480px) {
      #${taskCenterModalId} .s115-secret-clear-pill { padding: 0 8px; }
      #${taskCenterModalId} .s115-secret-clear-short { display: inline; }
      #${taskCenterModalId} .s115-secret-clear-full { display: none; }
    }
    @media (min-width: 480.02px) {
      #${taskCenterModalId} .s115-secret-clear-short { display: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation: none !important; transition: none !important; }
    }
  `;
  document.head.appendChild(themeStyle);

  function updateThemeSwitcherUi() {
    document.querySelectorAll('[data-theme-choice]').forEach(btn => {
      const active = btn.dataset.themeChoice === currentTheme;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const themeLabels = { linear: '曜石', infuse: '影院', emerald: '青翠' };
    document.querySelectorAll('[data-mobile-theme-cycle]').forEach(btn => {
      const curName = themeLabels[currentTheme] || '曜石';
      btn.dataset.currentTheme = currentTheme;
      btn.title = `当前主题：${curName}（点击循环切换）`;
      btn.setAttribute('aria-label', `切换界面主题（当前：${curName}）`);
    });
  }

  function applyTheme(themeName, persist = true) {
    currentTheme = VALID_THEMES.includes(themeName) ? themeName : 'linear';
    document.documentElement.setAttribute('data-s115-theme', currentTheme);
    themeStyle.dataset.stash115Theme = currentTheme;
    if (persist) {
      try { window.localStorage.setItem(themeStorageKey, currentTheme); } catch (_) {}
    }
    updateThemeSwitcherUi();
  }
  function isLoginRoute() {
    return /^\/login(?:\/|$)/.test(window.location.pathname);
  }

  function isSafeHttpUrl(value) {
    const text = String(value || '').trim();
    if (!/^https?:\/\//i.test(text)) return false;
    try {
      const parsed = new URL(text);
      return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.host);
    } catch (_) {
      return false;
    }
  }

  async function fetchJson(path, options = {}) {
    const response = await fetch(apiBase + path, {
      ...options,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    });
    let payload = {};
    try { payload = await response.json(); } catch (_) {}
    if (!response.ok) {
      const error = new Error(payload.error || `请求失败 HTTP ${response.status}`);
      error.status = response.status;
      error.code = payload.code || '';
      error.payload = payload;
      throw error;
    }
    return payload;
  }

  function sceneInfo() {
    const match = window.location.pathname.match(/^\/scenes\/(\d+)(?:\/|$)/);
    if (!match) return null;
    for (const anchor of document.querySelectorAll('a[href*="javdb.com/v/"]')) {
      try {
        const url = new URL(anchor.href);
        if ((url.hostname === 'javdb.com' || url.hostname === 'www.javdb.com') && /^\/v\/[A-Za-z0-9]+$/.test(url.pathname)) {
          const heading = anchor.closest('h1') || document.querySelector('main h1') || document.querySelector('.scene-header') || document.querySelector('h1');
          return { id: match[1], anchor, heading };
        }
      } catch (_) {}
    }
    const heading = document.querySelector('main h1') || document.querySelector('.scene-header') || document.querySelector('h1');
    return { id: match[1], anchor: null, heading };
  }

  function categoryInfo() {
    const match = window.location.pathname.match(/^\/(performers|studios|tags|groups)\/(\d+)(?:\/|$)/);
    if (!match) return null;
    const kinds = { performers: 'performer', studios: 'studio', tags: 'tag', groups: 'group' };
    const labels = { performers: '演员', studios: '厂商', tags: '标签', groups: '系列' };
    return { kind: kinds[match[1]], id: match[2], label: labels[match[1]] };
  }

  function isSceneList() { return /^\/scenes\/?$/.test(window.location.pathname); }
  function isPerformerList() { return /^\/performers\/?$/.test(window.location.pathname); }

  function normalizeInitialDateSort() {
    const path = window.location.pathname;
    if (!/^\/(?:scenes|performers|studios|tags|groups)(?:\/\d+)?\/?$/.test(path)) return;
    const url = new URL(window.location.href);
    const sortBy = url.searchParams.get('sortby') || url.searchParams.get('qsort');
    const sortDir = url.searchParams.get('sortdir') || url.searchParams.get('qsortdir');
    if (sortBy !== 'date' || sortDir !== 'asc') return;
    if (url.searchParams.has('qsort')) url.searchParams.set('qsortdir', 'desc');
    else {
      url.searchParams.set('sortby', 'date');
      url.searchParams.set('sortdir', 'desc');
    }
    window.location.replace(url.pathname + url.search + url.hash);
  }

  function sceneListReturnLocation() {
    return window.location.pathname + window.location.search + window.location.hash;
  }

  function saveSceneListReturn(event) {
    if (event.defaultPrevented || event.button !== 0
      || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest('input,button,select,textarea')) return;
    const anchor = target.closest('a[href*="/scenes/"]');
    if (!anchor || anchor.hasAttribute('download')
      || (anchor.target && anchor.target !== '_self') || !document.querySelector('.scene-list')) return;
    let url;
    try { url = new URL(anchor.href, window.location.href); } catch (_) { return; }
    const detailMatch = url.pathname.match(/^\/scenes\/(\d+)(?:\/|$)/);
    if (url.origin !== window.location.origin || !detailMatch) return;
    if (stopSceneListReturnRestore) stopSceneListReturnRestore(false);
    try {
      sessionStorage.setItem(sceneListReturnStorageKey, JSON.stringify({
        listUrl: sceneListReturnLocation(),
        sceneId: detailMatch[1],
        scrollY: Math.max(0, Math.round(window.scrollY || document.documentElement.scrollTop || 0)),
      }));
    } catch (_) {}
  }

  function scheduleSceneListReturnRestore() {
    if (stopSceneListReturnRestore) stopSceneListReturnRestore(false);
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(sceneListReturnStorageKey) || 'null'); } catch (_) { return; }
    if (!saved || saved.listUrl !== sceneListReturnLocation()
      || !Number.isFinite(saved.scrollY) || saved.scrollY < 0) return;
    const startedAt = Date.now();
    let listSeenAt = 0;
    let timer = null;
    let active = true;
    const userEvents = ['wheel', 'pointerdown', 'touchstart', 'keydown'];
    const finish = clearStored => {
      if (!active) return;
      active = false;
      if (timer) window.clearTimeout(timer);
      userEvents.forEach(type => window.removeEventListener(type, onUserInteraction, true));
      if (stopSceneListReturnRestore === finish) stopSceneListReturnRestore = null;
      if (clearStored) {
        try { sessionStorage.removeItem(sceneListReturnStorageKey); } catch (_) {}
      }
    };
    const onUserInteraction = () => finish(true);
    const attempt = () => {
      if (!active) return;
      if (sceneListReturnLocation() !== saved.listUrl) { finish(true); return; }
      const now = Date.now();
      const list = document.querySelector('.scene-list');
      if (list) {
        if (!listSeenAt) listSeenAt = now;
        const scrollHeight = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0);
        const maxScroll = Math.max(0, scrollHeight - window.innerHeight);
        if (saved.scrollY <= maxScroll + 2 || now - listSeenAt >= 3000) {
          const top = Math.min(saved.scrollY, maxScroll);
          window.scrollTo({ top, left: 0, behavior: 'instant' });
          window.requestAnimationFrame(() => {
            if (!active) return;
            window.scrollTo({ top, left: 0, behavior: 'instant' });
            finish(true);
          });
          return;
        }
      }
      if (now - startedAt >= 15000) { finish(true); return; }
      timer = window.setTimeout(attempt, 100);
    };
    stopSceneListReturnRestore = finish;
    userEvents.forEach(type => window.addEventListener(type, onUserInteraction, { capture: true, passive: true }));
    attempt();
  }

  function returnToSceneListAfterDetailAction(info) {
    if (!info || info.kind !== 'scene') return;
    const sceneMatch = window.location.pathname.match(/^\/scenes\/(\d+)(?:\/|$)/);
    if (!sceneMatch || sceneMatch[1] !== String(info.id)) return;
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(sceneListReturnStorageKey) || 'null'); } catch (_) { return; }
    if (!saved || typeof saved.listUrl !== 'string'
      || (saved.sceneId && String(saved.sceneId) !== String(info.id))) return;
    const detailLocation = sceneListReturnLocation();
    if (window.history.length <= 1) {
      window.location.replace(saved.listUrl);
      return;
    }
    window.history.back();
    window.setTimeout(() => {
      if (sceneListReturnLocation() === detailLocation) window.location.replace(saved.listUrl);
    }, 1000);
  }

  function sceneSelectionCheckboxes() {
    const entries = [];
    document.querySelectorAll('.scene-list input[type="checkbox"]').forEach(checkbox => {
      const card = checkbox.closest('.scene-card, .scene-list-item, article, [data-scene-id]');
      if (!card) return;
      const directId = String(checkbox.dataset.sceneId || card.dataset.sceneId || '');
      const anchor = card.querySelector('a[href*="/scenes/"]');
      const href = anchor ? String(anchor.getAttribute('href') || '') : '';
      const match = href.match(/(?:^|\/)scenes\/(\d+)(?:[/?#]|$)/);
      const sceneId = /^\d+$/.test(directId) ? directId : (match ? match[1] : '');
      if (sceneId) entries.push({ checkbox, sceneId, card });
    });
    return entries;
  }

  function sceneEntryHasMarker(entry) {
    if (entry.card.querySelector(
      `.${libraryBadgeClass}[data-status], `
      + '.stash-library-card-status[data-status], .stash-jhs-status-button.active[data-status]',
    )) return true;
    return Boolean(currentSceneStatus(entry.sceneId));
  }

  function enforceMarkedSceneSelections() {
    let changed = false;
    sceneSelectionCheckboxes().forEach(entry => {
      if (entry.checkbox.checked && sceneEntryHasMarker(entry)) {
        entry.checkbox.checked = false;
        changed = true;
      }
    });
    return changed;
  }

  function selectedSceneIds() {
    enforceMarkedSceneSelections();
    return [...new Set(sceneSelectionCheckboxes()
      .filter(entry => entry.checkbox.checked)
      .map(entry => entry.sceneId))];
  }

  function changePageSelection(invert) {
    const count = sceneSelectionCheckboxes().length;
    for (let index = 0; index < count; index += 1) {
      const entry = sceneSelectionCheckboxes()[index];
      if (!entry) break;
      const marked = sceneEntryHasMarker(entry);
      const shouldCheck = marked ? false : (invert ? !entry.checkbox.checked : true);
      if (entry.checkbox.checked !== shouldCheck) entry.checkbox.click();
    }
    scheduleInstall();
  }

  function clearPageSelection() {
    const count = sceneSelectionCheckboxes().length;
    for (let index = 0; index < count; index += 1) {
      const entry = sceneSelectionCheckboxes()[index];
      if (!entry) break;
      if (entry.checkbox.checked) entry.checkbox.click();
    }
    scheduleInstall();
  }

  function buildFavoriteScenesCriterion() {
    const favId = String(shortcutTagIds['收藏'] || '').trim();
    if (!favId) return null;
    return {
      type: 'tags', modifier: 'INCLUDES',
      value: { items: [{ id: favId, label: '收藏' }], excluded: [] },
    };
  }
  const favoritePerformersCriterion = { type: 'filter_favorites', value: true };

  function buildSceneBoards() {
    const boards = [
      { key: 'all', label: '全部' },
      {
        key: 'western', label: '欧美',
        criterion: { type: 'url', modifier: 'INCLUDES', value: 'https://javdb.com/v/' },
      },
    ];
    [
      ['censored', '有码'],
      ['uncensored', '无码'],
      ['FC2', 'FC2'],
    ].forEach(([key, label]) => {
      const id = String(shortcutTagIds[label] || '').trim();
      if (!id) return;
      boards.push({
        key,
        label,
        criterion: {
          type: 'tags', modifier: 'INCLUDES',
          value: { items: [{ id, label }], excluded: [] },
        },
      });
    });
    const favCriterion = buildFavoriteScenesCriterion();
    if (favCriterion) {
      boards.push({ key: 'favorites', label: '收藏影片', criterion: favCriterion });
    }
    return boards;
  }

  function resolveShortcutTagsViaGraphql() {
    if (isLoginRoute() || shortcutTagsGqlPending) return;
    const missing = Object.keys(shortcutTagIds).filter(name => !shortcutTagIds[name]);
    if (!missing.length) return;
    if (Date.now() - shortcutTagsGqlAttemptedAt < 15000) return;
    shortcutTagsGqlAttemptedAt = Date.now();
    shortcutTagsGqlPending = Promise.all(missing.map(async tagName => {
      const resp = await fetch('/graphql', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: 'query($q:String!){findTags(filter:{q:$q,per_page:100}){tags{id name}}}',
          variables: { q: tagName },
        }),
      });
      if (!resp.ok) return;
      const body = await resp.json();
      const tags = body?.data?.findTags?.tags || [];
      const exact = tags.find(t => String(t?.name || '').toLowerCase() === tagName.toLowerCase());
      if (exact && exact.id) {
        shortcutTagIds[tagName] = String(exact.id);
      }
    }))
      .then(() => { scheduleInstall(); })
      .catch(() => {})
      .finally(() => { shortcutTagsGqlPending = null; });
  }

  function encodedCriterion(board) {
    if (!board.criterion) return '';
    return JSON.stringify(board.criterion).replace(/\{/g, '(').replace(/\}/g, ')');
  }

  function sceneBoardUrl(board) {
    const criterion = board.criterion ? 'c=' + encodeURIComponent(encodedCriterion(board)) + '&' : '';
    return '/scenes?' + criterion + 'sortby=date&sortdir=desc';
  }

  function favoritePerformersUrl() {
    return '/performers?c=' + encodeURIComponent(encodedCriterion({ criterion: favoritePerformersCriterion }))
      + '&sortby=name&sortdir=asc';
  }

  function installCategoryBoards() {
    const old = document.getElementById(categoryBoardsId);
    const scenes = isSceneList();
    const performers = isPerformerList();
    if (!scenes && !performers) {
      if (old) old.remove();
      return;
    }
    const list = scenes
      ? document.querySelector('.scene-list')
      : document.querySelector('.performer-list, .main .item-list-container.gallery-list, .main .item-list-container, .item-list-container.gallery-list');
    if (!list) return;
    if (uiBootstrapLoaded && Object.values(shortcutTagIds).some(v => !v)) {
      resolveShortcutTagsViaGraphql();
    }
    const nav = old || markOwnUi(document.createElement('nav'));
    markOwnUi(nav);
    const tagSig = Object.entries(shortcutTagIds).map(([k, v]) => `${k}:${v}`).join('|');
    const signature = `${window.location.pathname}${window.location.search}#${tagSig}`;
    if (old && old.dataset.signature === signature && list.previousElementSibling === old) return;
    nav.id = categoryBoardsId;
    nav.setAttribute('aria-label', scenes ? '影片分类与收藏' : '演员与影片收藏');
    nav.dataset.signature = signature;
    const current = new URLSearchParams(window.location.search).get('c') || '';
    nav.replaceChildren();

    if (scenes) {
      const sceneGroup = taskCenterElement('div', 's115-board-group');
      sceneGroup.appendChild(taskCenterElement('span', 'stash-category-board-label', '影片分类'));
      buildSceneBoards().forEach(board => {
        const link = document.createElement('a');
        const active = board.criterion ? current === encodedCriterion(board) : !current;
        link.className = 'stash-category-board-link' + (active ? ' active' : '');
        link.href = sceneBoardUrl(board);
        link.textContent = board.label;
        if (active) link.setAttribute('aria-current', 'page');
        sceneGroup.appendChild(link);
      });
      nav.appendChild(sceneGroup);
      nav.appendChild(taskCenterElement('span', 's115-board-divider'));
    }

    const entityGroup = taskCenterElement('div', 's115-board-group');
    if (performers) {
      entityGroup.appendChild(taskCenterElement('span', 'stash-category-board-label', '收藏导航'));
    }
    const favoritePerformers = document.createElement('a');
    const favoritePerformersActive = performers && current === encodedCriterion({ criterion: favoritePerformersCriterion });
    favoritePerformers.className = 'stash-category-board-link' + (favoritePerformersActive ? ' active' : '');
    favoritePerformers.href = favoritePerformersUrl();
    favoritePerformers.textContent = '收藏演员';
    if (favoritePerformersActive) favoritePerformers.setAttribute('aria-current', 'page');
    entityGroup.appendChild(favoritePerformers);

    const favScenesCrit = buildFavoriteScenesCriterion();
    if (performers && favScenesCrit) {
      const favoriteScenes = document.createElement('a');
      favoriteScenes.className = 'stash-category-board-link';
      favoriteScenes.href = sceneBoardUrl({ criterion: favScenesCrit });
      favoriteScenes.textContent = '收藏影片';
      entityGroup.appendChild(favoriteScenes);
    }
    nav.appendChild(entityGroup);

    if (list.previousElementSibling !== nav) list.insertAdjacentElement('beforebegin', nav);
  }

  function filterFromProps(props) {
    if (!props || typeof props !== 'object') return null;
    const filter = props.filter;
    if (!filter || filter.mode !== 'SCENES' || typeof filter.makeFilter !== 'function') return null;
    return { filter, effective: Array.isArray(props.scenes) };
  }

  function currentSceneFilter() {
    const root = document.querySelector('.scene-list');
    if (!root) throw new Error('没有找到当前影片列表，请等待列表加载完成');
    let fallback = null;
    const visited = new Set();
    const elements = [root, ...root.querySelectorAll('*')];
    for (const element of elements) {
      const fiberKey = Object.keys(element).find(key => key.startsWith('__reactFiber$'));
      if (!fiberKey) continue;
      let fiber = element[fiberKey];
      while (fiber && !visited.has(fiber)) {
        visited.add(fiber);
        const candidate = filterFromProps(fiber.memoizedProps) || filterFromProps(fiber.pendingProps);
        if (candidate) {
          if (candidate.effective) return candidate.filter;
          fallback = fallback || candidate.filter;
        }
        fiber = fiber.return;
      }
    }
    if (!fallback) throw new Error('无法读取 Stash 当前筛选条件；已阻止创建任务，避免误处理全库');
    return fallback;
  }

  function isEffectiveSceneFilterCriterion(criterion) {
    if (criterion === null || criterion === undefined) return false;
    if (typeof criterion === 'boolean' || typeof criterion === 'number') return true;
    if (typeof criterion === 'string') return Boolean(criterion.trim());
    if (Array.isArray(criterion)) return criterion.some(item => isEffectiveSceneFilterCriterion(item));
    if (typeof criterion === 'object') {
      const keys = Object.keys(criterion);
      if (!keys.length) return false;
      if ('modifier' in criterion && keys.every(k => ['modifier', 'value', 'value2', 'excludes', 'depth'].includes(k))) {
        const mod = String(criterion.modifier || '').trim().toUpperCase();
        if (mod === 'IS_NULL' || mod === 'NOT_NULL') return true;
        return ['value', 'value2', 'excludes'].some(vk => isEffectiveSceneFilterCriterion(criterion[vk]));
      }
      return keys.some(k => {
        if (['sort', 'sortby', 'sortdir', 'direction', 'page', 'per_page'].includes(k.toLowerCase())) return false;
        return isEffectiveSceneFilterCriterion(criterion[k]);
      });
    }
    return false;
  }

  function isCurrentSceneListUnfiltered() {
    if (!isSceneList()) return false;
    try {
      const filter = currentSceneFilter();
      const sf = filter.makeFilter();
      const q = String(filter.searchTerm || '').trim();
      return !q && !isEffectiveSceneFilterCriterion(sf);
    } catch (_) {
      const sp = new URLSearchParams(window.location.search);
      return !String(sp.get('c') || '').trim()
        && !String(sp.get('q') || '').trim()
        && !String(sp.get('qfc') || '').trim();
    }
  }

  function restoreLibrarySceneIds() {
    if (librarySceneIds) return librarySceneIds;
    try {
      const cached = JSON.parse(localStorage.getItem(libraryBadgeCacheKey) || 'null');
      if (cached && Number.isFinite(cached.fetchedAt) && Array.isArray(cached.ids)) {
        librarySceneIds = new Set(cached.ids.map(value => String(value)));
        librarySceneIdsFetchedAt = cached.fetchedAt;
      }
    } catch (_) {}
    return librarySceneIds;
  }

  function saveLibrarySceneIds(ids, fetchedAt) {
    try {
      localStorage.setItem(libraryBadgeCacheKey, JSON.stringify({ fetchedAt, ids: Array.from(ids) }));
    } catch (_) {}
  }

  function restoreJhsStatuses() {
    if (jhsStatusByScene) return jhsStatusByScene;
    jhsStatusByScene = new Map();
    try {
      const cached = JSON.parse(localStorage.getItem(jhsMarkerCacheKey) || 'null');
      if (cached && typeof cached === 'object') {
        Object.entries(cached.markers || {}).forEach(([sceneId, marker]) => {
          if (marker && jhsStatusLabels[marker.status]) jhsStatusByScene.set(String(sceneId), marker);
        });
        (cached.checkedIds || []).forEach(sceneId => jhsCheckedSceneIds.add(String(sceneId)));

        if (Number.isFinite(cached.fetchedAt)) jhsMarkersFetchedAt = cached.fetchedAt;
      }
    } catch (_) {}
    return jhsStatusByScene;
  }

  function saveJhsStatuses() {
    try {
      localStorage.setItem(jhsMarkerCacheKey, JSON.stringify({
        fetchedAt: jhsMarkersFetchedAt,
        markers: Object.fromEntries(restoreJhsStatuses()),
        checkedIds: Array.from(jhsCheckedSceneIds),

      }));
    } catch (_) {}
  }

  function currentSceneStatus(sceneId) {
    const marker = restoreJhsStatuses().get(String(sceneId));
    if (marker && jhsStatusLabels[marker.status]) return marker.status;
    const libraryIds = restoreLibrarySceneIds();
    if (optimisticLibrarySceneIds.has(String(sceneId)) || (libraryIds && libraryIds.has(String(sceneId)))) return 'hasDown';
    return '';
  }

  function setLocalJhsStatus(sceneId, status, source = 'stash') {
    restoreJhsStatuses();
    sceneId = String(sceneId);
    if (status && jhsStatusLabels[status]) {
      jhsStatusByScene.set(sceneId, { status, label: jhsStatusLabels[status], source });
      if (status === 'hasDown') optimisticLibrarySceneIds.add(sceneId);
      else optimisticLibrarySceneIds.delete(sceneId);
    } else {
      jhsStatusByScene.delete(sceneId);
      optimisticLibrarySceneIds.delete(sceneId);
    }
    jhsCheckedSceneIds.add(sceneId);
    jhsMarkersFetchedAt = Date.now();
    saveJhsStatuses();
    applyLibraryBadges();
  }

  function sceneIdsOnCards() {
    const ids = new Set();
    document.querySelectorAll('.scene-card > .thumbnail-section').forEach(thumbnail => {
      const link = thumbnail.querySelector('a.scene-card-link[href]') || thumbnail.querySelector('a[href^="/scenes/"]');
      if (!link) return;
      try {
        const sceneId = new URL(link.getAttribute('href'), window.location.origin).pathname.match(/^\/scenes\/(\d+)(?:\/|$)/)?.[1];
        if (sceneId) ids.add(sceneId);
      } catch (_) {}
    });
    return Array.from(ids);
  }

  function applyLibraryBadges() {
    restoreJhsStatuses();
    document.querySelectorAll('.scene-card > .thumbnail-section').forEach(thumbnail => {
      const link = thumbnail.querySelector('a.scene-card-link[href]') || thumbnail.querySelector('a[href^="/scenes/"]');
      if (!link) return;
      let sceneId = '';
      try {
        sceneId = new URL(link.getAttribute('href'), window.location.origin).pathname.match(/^\/scenes\/(\d+)(?:\/|$)/)?.[1] || '';
      } catch (_) {}
      if (!sceneId) return;
      thumbnail.classList.add('stash-library-cover');
      const badge = thumbnail.querySelector(`:scope > .${libraryBadgeClass}`);
      if (badge) badge.remove();
      const status = currentSceneStatus(sceneId);

      applyLibraryCardStatus(thumbnail.closest('.scene-card'), sceneId, status);
    });
    if (enforceMarkedSceneSelections()) scheduleInstall();
  }

  function applyLibraryCardStatus(card, sceneId, status) {
    if (!card) return;
    const existing = Array.from(card.querySelectorAll('.stash-library-card-status'));
    let cardStatus = existing.shift() || null;
    existing.forEach(element => element.remove());
    if (!status) {
      if (cardStatus) cardStatus.remove();
      return;
    }
    if (!cardStatus) {
      cardStatus = markOwnUi(document.createElement('span'));
      cardStatus.className = 'stash-library-card-status';
      const dateLeaf = Array.from(card.querySelectorAll('.card-section *, .scene-card-section *'))
        .find(element => element.children.length === 0 && /^\d{4}-\d{2}-\d{2}(?:\s|$)/.test(element.textContent.trim()));
      if (dateLeaf) dateLeaf.insertAdjacentElement('afterend', cardStatus);
      else {
        const cardSection = card.querySelector(':scope > .card-section, :scope > .scene-card-section');
        (cardSection || card).appendChild(cardStatus);
      }
    }
    markOwnUi(cardStatus);
    const marker = jhsStatusByScene.get(sceneId);
    cardStatus.dataset.sceneId = sceneId;
    cardStatus.dataset.status = status;
    cardStatus.textContent = jhsStatusLabels[status];
    cardStatus.title = `${marker && marker.source === 'jhs' ? 'JHS 同步记录看板' : 'Stash'}状态：${jhsStatusLabels[status]}`;
    cardStatus.setAttribute('aria-label', `此影片状态为${jhsStatusLabels[status]}`);
  }

  function scheduleLibraryBadgeRefresh() {
    if (libraryBadgeRefreshTimer) return;
    const delay = Math.max(1000, jhsMarkersFetchedAt + libraryBadgeCacheTtl - Date.now() + 500);
    libraryBadgeRefreshTimer = window.setTimeout(() => {
      libraryBadgeRefreshTimer = null;
      installLibraryBadges();
    }, delay);
  }

  function installLibraryBadges() {
    applyLibraryBadges();
    const sceneIds = sceneIdsOnCards();
    if (!sceneIds.length) return;
    restoreJhsStatuses();
    const fresh = Date.now() - jhsMarkersFetchedAt < libraryBadgeCacheTtl;
    const force = jhsMarkersForceRefresh || !fresh;
    if (!force && sceneIds.every(sceneId => jhsCheckedSceneIds.has(sceneId))) {
      scheduleLibraryBadgeRefresh();
      return;
    }
    jhsMarkersForceRefresh = false;
    loadJhsMarkers(sceneIds, force).then(() => {
      scheduleLibraryBadgeRefresh();
      applyLibraryBadges();
    }).catch(() => {});
  }

  function loadJhsMarkers(sceneIds, force = false) {
    restoreJhsStatuses();
    const ids = Array.from(new Set(sceneIds.map(String)));
    const requested = force ? ids : ids.filter(sceneId => !jhsCheckedSceneIds.has(sceneId));
    if (!requested.length) return Promise.resolve(jhsStatusByScene);
    if (jhsMarkersPending) {
      const pending = jhsMarkersPending;
      const coveredIds = new Set(jhsMarkersPendingIds);
      return pending.then(() => {
        const remaining = requested.filter(sceneId => !coveredIds.has(sceneId));
        return remaining.length ? loadJhsMarkers(remaining, force) : jhsStatusByScene;
      });
    }
    jhsMarkersPendingIds = new Set(requested);
    jhsMarkersPending = fetchJson(`/api/jhs/markers?ids=${encodeURIComponent(requested.join(','))}`)
      .then(result => {
        const markers = result.markers || {};
        requested.forEach(sceneId => {
          if (markers[sceneId]) jhsStatusByScene.set(sceneId, markers[sceneId]);
          else jhsStatusByScene.delete(sceneId);
          jhsCheckedSceneIds.add(sceneId);

        });

        jhsMarkersFetchedAt = Date.now();
        saveJhsStatuses();
        applyLibraryBadges();
        return jhsStatusByScene;
      })
      .finally(() => {
        jhsMarkersPending = null;
        jhsMarkersPendingIds = new Set();
      });
    return jhsMarkersPending;
  }

  function refreshLibraryBadgesForSuccessfulItems(job) {
    const successfulIds = (job.items || [])
      .filter(item => item.status === 'success' && item.scene_id)
      .map(item => String(item.scene_id))
      .sort();
    if (!successfulIds.length) return;
    const signature = `${job.id}:${successfulIds.join(',')}`;
    if (signature === libraryBadgeSuccessSignature) return;
    libraryBadgeSuccessSignature = signature;
    successfulIds.forEach(sceneId => setLocalJhsStatus(sceneId, 'hasDown', 'stash'));
    successfulIds.forEach(sceneId => jhsCheckedSceneIds.delete(sceneId));
    loadJhsMarkers(successfulIds).then(scheduleLibraryBadgeRefresh).catch(() => {});
  }

  /* Bottom-Centered Three-State Floating Command Dock (#stash-115-command-dock) */
  function setCommandDockMinimized(minimized, persist = true) {
    commandDockMinimized = Boolean(minimized);
    if (persist) {
      try { window.localStorage.setItem(commandDockMinStorageKey, commandDockMinimized ? '1' : '0'); } catch (_) {}
    }
    installCommandDock();
  }

  function ensureCommandDock() {
    let dock = document.getElementById(commandDockId);
    if (dock && dock._parts) return dock._parts;
    if (dock) dock.remove();

    dock = markOwnUi(document.createElement('section'));
    dock.id = commandDockId;
    dock.setAttribute('role', 'region');
    dock.setAttribute('aria-label', '115 批量转存操作岛');

    const bar = taskCenterElement('div', 's115-dock-bar');
    const selPill = taskCenterElement('span', 's115-dock-sel-pill');
    selPill.setAttribute('aria-live', 'polite');

    const clearBtn = taskCenterElement('button', 's115-dock-btn is-ghost');
    clearBtn.id = clearSelectionButtonId;
    clearBtn.type = 'button';
    clearBtn.textContent = '✕ 清空';
    clearBtn.title = '清空当前页面已勾选的影片';
    clearBtn.addEventListener('click', clearPageSelection);

    const selectedBtn = taskCenterElement('button', 's115-dock-btn is-primary');
    selectedBtn.id = selectedBatchButtonId;
    selectedBtn.type = 'button';
    selectedBtn.addEventListener('click', openSelectedScenesJob);

    const batchBtn = taskCenterElement('button', 's115-dock-btn');
    batchBtn.id = batchButtonId;
    batchBtn.type = 'button';

    const sep1 = taskCenterElement('span', 's115-dock-sep');

    const pageTools = taskCenterElement('div', 's115-board-group');
    pageTools.id = pageSelectionToolbarId;

    const selectPageBtn = taskCenterElement('button', 's115-dock-btn');
    selectPageBtn.id = selectPageButtonId;
    selectPageBtn.type = 'button';
    selectPageBtn.title = '勾选当前页面所有无状态标记的影片（不含后续分页）';
    selectPageBtn.addEventListener('click', () => changePageSelection(false));

    const invertPageBtn = taskCenterElement('button', 's115-dock-btn');
    invertPageBtn.id = invertPageButtonId;
    invertPageBtn.type = 'button';
    invertPageBtn.title = '反转当前页面未标记影片的勾选状态';
    invertPageBtn.addEventListener('click', () => changePageSelection(true));

    pageTools.append(selectPageBtn, invertPageBtn);

    const sep2 = taskCenterElement('span', 's115-dock-sep');

    const minBtn = taskCenterElement('button', 's115-dock-icon-btn');
    minBtn.type = 'button';
    minBtn.dataset.dockMinimize = '1';
    minBtn.title = '最小化收纳操作岛（新勾选卡片时自动唤醒）';
    minBtn.setAttribute('aria-label', '最小化收纳操作岛');
    minBtn.appendChild(createSvgIcon('chevronDown', 16));
    minBtn.addEventListener('click', () => setCommandDockMinimized(true));

    bar.append(selPill, clearBtn, selectedBtn, batchBtn, sep1, pageTools, sep2, minBtn);

    const wakeBtn = taskCenterElement('button', 's115-dock-wake');
    wakeBtn.type = 'button';
    wakeBtn.dataset.dockExpand = '1';
    wakeBtn.title = '展开 115 批量转存操作岛';
    wakeBtn.setAttribute('aria-label', '展开 115 批量转存操作岛');
    const wakeText = taskCenterElement('span', '', '115');
    wakeBtn.append(createSvgIcon('bolt', 14), wakeText, createSvgIcon('chevronUp', 14));
    wakeBtn.addEventListener('click', () => setCommandDockMinimized(false));

    dock.append(bar, wakeBtn);
    document.body.appendChild(dock);

    dock._parts = {
      dock, bar, selPill, clearBtn, selectedBtn, batchBtn,
      sep1, pageTools, selectPageBtn, invertPageBtn, sep2, minBtn, wakeBtn, wakeText,
    };
    return dock._parts;
  }

  function installCommandDock() {
    const legacyLeft = document.getElementById(legacyFilterBatchDockId);
    const legacyRight = document.getElementById(legacySelectedBatchDockId);
    if (legacyLeft) legacyLeft.remove();
    if (legacyRight) legacyRight.remove();

    const category = categoryInfo();
    const sceneList = isSceneList();
    const existingDock = document.getElementById(commandDockId);
    if (!category && !sceneList) {
      if (existingDock) existingDock.remove();
      lastKnownSelectedCount = 0;
      return;
    }

    const selectedCount = sceneList ? selectedSceneIds().length : 0;
    if (sceneList && selectedCount > lastKnownSelectedCount && commandDockMinimized) {
      commandDockMinimized = false;
      try { window.localStorage.setItem(commandDockMinStorageKey, '0'); } catch (_) {}
    }
    lastKnownSelectedCount = selectedCount;

    const parts = ensureCommandDock();
    const state = commandDockMinimized ? 'minimized' : (sceneList && selectedCount > 0 ? 'selected' : 'idle');
    parts.dock.dataset.dockState = state;
    parts.dock.dataset.dockSceneIdle = (sceneList && state === 'idle') ? '1' : '0';
    parts.bar.hidden = commandDockMinimized;
    parts.wakeBtn.hidden = !commandDockMinimized;
    parts.wakeText.textContent = selectedCount > 0 ? `115 (${selectedCount})` : '115';

    if (sceneList) {
      const hasCheckboxes = sceneSelectionCheckboxes().length > 0;
      parts.pageTools.hidden = false;
      parts.selectPageBtn.disabled = !hasCheckboxes;
      parts.invertPageBtn.disabled = !hasCheckboxes;
      parts.sep2.hidden = false;

      if (selectedCount > 0) {
        parts.selPill.hidden = false;
        parts.selPill.textContent = `已选 ${selectedCount} 部`;
        parts.clearBtn.hidden = false;
        parts.selectedBtn.hidden = false;
        parts.selectedBtn.disabled = false;
        parts.selectedBtn.replaceChildren(
          createSvgIcon('bolt', 14),
          taskCenterElement('span', '', `转存已勾选 (${selectedCount})`),
        );
        parts.selectedBtn.title = `仅解析并转存当前页面勾选的 ${selectedCount} 部未标记影片`;

        parts.selectPageBtn.textContent = '全选';
        parts.invertPageBtn.textContent = '反选';

        parts.sep1.classList.remove('is-mobile-guard-sep');
        parts.batchBtn.className = 's115-dock-btn';
        parts.batchBtn.replaceChildren(taskCenterElement('span', '', '筛选全量'));
        parts.batchBtn.title = '对整个当前筛选结果跨全部分页创建任务，自动跳过已标记影片';
        parts.batchBtn.onclick = openCurrentFilterJob;
        parts.sep1.hidden = false;
        // Reorder bar for State 2: selPill | clearBtn | selectedBtn | sep1 | pageTools | batchBtn | sep2 | minBtn
        const desired = [parts.selPill, parts.clearBtn, parts.selectedBtn, parts.sep1, parts.pageTools, parts.batchBtn, parts.sep2, parts.minBtn];
        if (parts.bar.children.length !== desired.length || desired.some((el, i) => parts.bar.children[i] !== el)) {
          parts.bar.replaceChildren(...desired);
        }
      } else {
        const isEmptyFilter = isCurrentSceneListUnfiltered();
        parts.selPill.hidden = true;
        parts.clearBtn.hidden = true;
        parts.selectedBtn.hidden = true;
        parts.selectedBtn.disabled = true;

        parts.selectPageBtn.textContent = '全选本页';
        parts.invertPageBtn.textContent = '反选';

        parts.sep1.hidden = false;
        parts.sep1.classList.add('is-mobile-guard-sep');
        parts.batchBtn.className = isEmptyFilter ? 's115-dock-btn is-guarded' : 's115-dock-btn is-scope';
        parts.batchBtn.replaceChildren(
          createSvgIcon('bolt', 14),
          taskCenterElement('span', 's115-dock-lbl-full', '筛选全部转存 115'),
          taskCenterElement('span', 's115-dock-lbl-short', '筛选转存'),
          taskCenterElement('span', 's115-dock-sub', isEmptyFilter ? '需设筛选' : '跳过已标'),
        );
        parts.batchBtn.title = isEmptyFilter
          ? '当前未设置搜索词或筛选条件；点击将进行全库数量预估与防误触拦截保护'
          : '对整个当前筛选结果跨全部分页预估数量并确认创建任务，自动跳过已标记影片';
        parts.batchBtn.onclick = openCurrentFilterJob;
        const desired = [parts.pageTools, parts.sep1, parts.batchBtn, parts.sep2, parts.minBtn];
        if (parts.bar.children.length !== desired.length || desired.some((el, i) => parts.bar.children[i] !== el)) {
          parts.bar.replaceChildren(...desired);
        }
      }
    } else if (category) {
      parts.selPill.hidden = false;
      parts.selPill.textContent = `${category.label}批量`;
      parts.clearBtn.hidden = true;
      parts.selectedBtn.hidden = true;
      parts.pageTools.hidden = true;
      parts.sep1.hidden = true;
      parts.sep1.classList.remove('is-mobile-guard-sep');
      parts.sep2.hidden = false;

      parts.batchBtn.className = 's115-dock-btn is-primary';
      parts.batchBtn.replaceChildren(
        createSvgIcon('bolt', 14),
        taskCenterElement('span', 's115-dock-lbl-full', `本${category.label}全部转存 115`),
        taskCenterElement('span', 's115-dock-lbl-short', `本${category.label}转存`),
        taskCenterElement('span', 's115-dock-sub', '跳过已标'),
      );
      parts.batchBtn.title = `读取本${category.label}的全部影片分页；自动跳过已有状态标记的影片`;
      parts.batchBtn.onclick = () => openCategoryBatchJob(category);
      const desired = [parts.selPill, parts.batchBtn, parts.sep2, parts.minBtn];
      if (parts.bar.children.length !== desired.length || desired.some((el, i) => parts.bar.children[i] !== el)) {
        parts.bar.replaceChildren(...desired);
      }
    }
    syncCommandDockNativeOcclusion();
  }

  function isCommandDockOccludedByNative() {
    if (document.body && document.body.classList.contains('modal-open')) return true;
    const nativeModals = document.querySelectorAll('.modal.show');
    for (let i = 0; i < nativeModals.length; i += 1) {
      const el = nativeModals[i];
      if (el.closest(ownUiSelector)) continue;
      const st = window.getComputedStyle(el);
      if (st.display !== 'none' && st.visibility !== 'hidden') return true;
    }
    if (window.innerWidth < 1200) {
      const navCollapse = document.querySelector('.top-nav .navbar-collapse.show');
      if (navCollapse) {
        const st = window.getComputedStyle(navCollapse);
        if (st.display !== 'none' && st.visibility !== 'hidden') return true;
      }
    }
    if (window.innerWidth <= 767) {
      const sidebars = document.querySelectorAll('.sidebar');
      for (let i = 0; i < sidebars.length; i += 1) {
        const sb = sidebars[i];
        if (sb.closest(ownUiSelector)) continue;
        const st = window.getComputedStyle(sb);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        const pane = sb.closest('.sidebar-pane');
        if (pane) {
          if (!pane.classList.contains('hide-sidebar') || sb.classList.contains('show') || sb.classList.contains('open')) {
            return true;
          }
        } else if (!sb.classList.contains('hide-sidebar') && !sb.classList.contains('collapsed')) {
          const rect = sb.getBoundingClientRect();
          if (rect.width > 0 && rect.right > 8) return true;
        }
      }
    }
    return false;
  }

  function syncCommandDockNativeOcclusion() {
    const dock = document.getElementById(commandDockId);
    if (!dock) return;
    const occluded = isCommandDockOccludedByNative();
    if (dock.classList.contains(commandDockOccludedClass) !== occluded) {
      dock.classList.toggle(commandDockOccludedClass, occluded);
    }
  }

  function applyNativeInputPlaceholder(selector, nextPlaceholder) {
    const inputs = document.querySelectorAll(selector);
    for (let i = 0; i < inputs.length; i += 1) {
      const input = inputs[i];
      if (!(input instanceof HTMLInputElement)) continue;
      if (input.closest(ownUiSelector)) continue;
      const cur = (input.getAttribute('placeholder') || '').trim();
      if (cur === nextPlaceholder) continue;
      if (GENERIC_SEARCH_PLACEHOLDERS.has(cur)) {
        input.setAttribute('placeholder', nextPlaceholder);
      }
    }
  }

  function syncNativeSearchPlaceholders() {
    applyNativeInputPlaceholder(
      '.edit-filter-dialog .modal-header input.search-input, .edit-filter-dialog .modal-header input',
      '查找筛选项（如：分辨率、标签）...',
    );
    applyNativeInputPlaceholder(
      '.edit-filter-dialog .search-term-row input',
      '输入关键词（标题 / 番号 / 详情）...',
    );
    applyNativeInputPlaceholder(
      '.sidebar .sidebar-search-container input',
      '输入关键词（标题 / 番号）...',
    );
  }

  function syncRouteDocumentTitle() {
    const path = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
    const listFallbacks = {
      '/': '',
      '/scenes': '短片',
      '/images': '图片',
      '/groups': '集合',
      '/scenes/markers': '标记',
      '/galleries': '图库',
      '/performers': '演员',
      '/studios': '工作室',
      '/tags': '标签',
      '/settings': '设置',
      '/stats': '统计',
    };
    if (!Object.prototype.hasOwnProperty.call(listFallbacks, path)) return;
    let label = listFallbacks[path];
    if (path !== '/') {
      const navLinks = document.querySelectorAll('nav a[href]');
      for (const a of navLinks) {
        try {
          const u = new URL(a.getAttribute('href'), window.location.origin);
          const lp = (u.pathname || '/').replace(/\/+$/, '') || '/';
          if (lp === path) {
            const txt = (a.textContent || '').trim();
            if (txt) { label = txt; break; }
          }
        } catch (_) {}
      }
    }
    const expected = label ? `${label} | Stash` : 'Stash';
    if (document.title !== expected) {
      document.title = expected;
    }
  }

  function syncNativeUiAdaptations() {
    syncCommandDockNativeOcclusion();
    syncNativeSearchPlaceholders();
    syncRouteDocumentTitle();
  }
  /* Section 03 · Detail Page Unified Action Bar, Cinema Player & Semantic Queue Modal */
  function selectableTag(anchor) {
    if (!anchor || anchor.closest(`#${tagBarId}, #${tagToggleId}, #${sceneActionBarId}, nav, [role="navigation"]`)) return null;
    let url;
    try { url = new URL(anchor.getAttribute('href'), window.location.href); } catch (_) { return null; }
    if (url.origin !== window.location.origin) return null;
    const match = url.pathname.match(/^\/tags\/(\d+)\/?$/);
    let id = match ? match[1] : '';
    let criterionLabel = '';
    if (!id && /^\/scenes\/?$/.test(url.pathname)) {
      for (const key of ['c', 'qfc']) {
        const raw = url.searchParams.get(key);
        if (!raw) continue;
        try {
          const criterion = JSON.parse(raw.replace(/\(/g, '{').replace(/\)/g, '}'));
          const items = criterion && criterion.type === 'tags' && criterion.value && criterion.value.items;
          if (!Array.isArray(items) || items.length !== 1 || !/^\d+$/.test(String(items[0].id))) continue;
          id = String(items[0].id);
          criterionLabel = String(items[0].label || '').trim();
          break;
        } catch (_) {}
      }
    }
    const label = (anchor.textContent || '').replace(/\s+/g, ' ').trim() || criterionLabel;
    if (!id || !label || label === '标签') return null;
    return { id, label };
  }

  function tagSearchUrl() {
    const criterion = {
      type: 'tags', modifier: 'INCLUDES_ALL',
      value: { items: [...selectedTags.values()], excluded: [] },
    };
    return `/scenes?c=${encodeURIComponent(encodedCriterion({ criterion }))}&sortby=date&sortdir=desc`;
  }

  function ensureTagSelectionBar() {
    let bar = document.getElementById(tagBarId);
    if (bar) return bar;
    bar = markOwnUi(document.createElement('div'));
    bar.id = tagBarId;
    bar.hidden = true;
    const countSpan = taskCenterElement('span', 'stash-tag-multi-count', '已选 0 个标签');
    const labelsSpan = taskCenterElement('span', 'stash-tag-multi-labels', '');
    const searchBtn = taskCenterElement('button', '', '匹配全部标签');
    searchBtn.type = 'button';
    searchBtn.dataset.search = '1';
    searchBtn.disabled = true;
    searchBtn.addEventListener('click', () => {
      if (selectedTags.size) window.location.href = tagSearchUrl();
    });
    const clearBtn = taskCenterElement('button', '', '清空');
    clearBtn.type = 'button';
    clearBtn.dataset.clear = '1';
    clearBtn.disabled = true;
    clearBtn.addEventListener('click', () => {
      selectedTags.clear();
      renderTagSelection();
    });
    bar.append(countSpan, labelsSpan, searchBtn, clearBtn);
    return bar;
  }

  function renderTagSelection() {
    const toggle = document.getElementById(tagToggleId);
    const bar = document.getElementById(tagBarId);
    if (toggle) {
      const labelSpan = toggle.querySelector('[data-tag-toggle-text]');
      if (labelSpan) labelSpan.textContent = tagSelectionMode ? '退出标签多选' : '多选标签';
      else toggle.textContent = tagSelectionMode ? '退出标签多选' : '多选标签';
      toggle.classList.toggle('active', tagSelectionMode);
      toggle.setAttribute('aria-pressed', tagSelectionMode ? 'true' : 'false');
    }
    if (bar) {
      bar.hidden = !tagSelectionMode;
      const countEl = bar.querySelector('.stash-tag-multi-count');
      const labelsEl = bar.querySelector('.stash-tag-multi-labels');
      const searchEl = bar.querySelector('[data-search]');
      const clearEl = bar.querySelector('[data-clear]');
      if (countEl) countEl.textContent = `已选 ${selectedTags.size} 个标签`;
      if (labelsEl) labelsEl.textContent = [...selectedTags.values()].map(tag => tag.label).join('、');
      if (searchEl) searchEl.disabled = selectedTags.size === 0;
      if (clearEl) clearEl.disabled = selectedTags.size === 0;
    }
    document.querySelectorAll('a[href]').forEach(anchor => {
      const tag = tagSelectionMode ? selectableTag(anchor) : null;
      anchor.classList.toggle('stash-tag-selectable', Boolean(tag));
      anchor.classList.toggle('stash-tag-selected', Boolean(tag && selectedTags.has(tag.id)));
      if (tag) anchor.setAttribute('aria-pressed', selectedTags.has(tag.id) ? 'true' : 'false');
      else anchor.removeAttribute('aria-pressed');
    });
  }

  document.addEventListener('click', event => {
    if (!tagSelectionMode || !/^\/scenes\/\d+(?:\/|$)/.test(window.location.pathname)) return;
    const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
    const tag = selectableTag(anchor);
    if (!tag) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    if (selectedTags.has(tag.id)) selectedTags.delete(tag.id);
    else selectedTags.set(tag.id, tag);
    renderTagSelection();
  }, true);

  function renderJhsStatusButtons(container, sceneId, busy = false) {
    const current = currentSceneStatus(sceneId);
    const signature = `${sceneId}|${current}|${busy ? '1' : '0'}`;
    if (container.dataset.renderSignature === signature) return;
    container.dataset.renderSignature = signature;
    container.replaceChildren();
    Object.entries(jhsStatusLabels).forEach(([status, label]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'stash-jhs-status-button' + (current === status ? ' active' : '');
      button.dataset.status = status;
      button.textContent = label;
      button.disabled = busy;
      button.title = current === status ? `再次点击取消${label}标记，取消后留在本页` : `将 Stash 与 JHS 状态切换为${label}`;
      button.addEventListener('click', () => setJhsSceneStatus(sceneId, status));
      container.appendChild(button);
    });
    container.appendChild(taskCenterElement('span', 'stash-jhs-status-error'));
  }

  async function loadJhsSceneStatus(sceneId) {
    if (jhsSceneRequestedFor === sceneId && jhsSceneRequestPending) return jhsSceneRequestPending;
    if (jhsSceneRequestedFor === sceneId && jhsCheckedSceneIds.has(sceneId)) return;
    jhsSceneRequestedFor = sceneId;
    jhsSceneRequestPending = fetchJson(`/api/jhs/scenes/${encodeURIComponent(sceneId)}`)
      .then(marker => {
        setLocalJhsStatus(sceneId, jhsStatusLabels[marker.status] ? marker.status : '', marker.source || 'jhs');
        const container = document.getElementById('stash-jhs-status-buttons');
        if (container && container.dataset.sceneId === sceneId) renderJhsStatusButtons(container, sceneId);
      })
      .catch(() => { jhsSceneRequestedFor = ''; })
      .finally(() => { jhsSceneRequestPending = null; });
    return jhsSceneRequestPending;
  }

  async function setJhsSceneStatus(sceneId, status) {
    const container = document.getElementById('stash-jhs-status-buttons');
    if (!container || container.dataset.busy === '1') return;
    const previous = currentSceneStatus(sceneId);
    const previousMarker = restoreJhsStatuses().get(String(sceneId));
    const nextStatus = status === previous ? '' : status;
    if (nextStatus === previous) return;
    container.dataset.busy = '1';
    setLocalJhsStatus(sceneId, nextStatus, 'stash');
    renderJhsStatusButtons(container, sceneId, true);
    const request = fetchJson(`/api/jhs/scenes/${encodeURIComponent(sceneId)}/status`, {
      method: 'POST', body: JSON.stringify({ status: nextStatus }),
    });
    if (nextStatus) returnToSceneListAfterDetailAction({ kind: 'scene', id: sceneId });
    try {
      const result = await request;
      jhsSceneRequestedFor = sceneId;
      setLocalJhsStatus(sceneId, result.status, 'stash');
      container.dataset.busy = '0';
      renderJhsStatusButtons(container, sceneId);
    } catch (error) {
      setLocalJhsStatus(sceneId, previous, (previousMarker && previousMarker.source) || 'stash');
      container.dataset.busy = '0';
      renderJhsStatusButtons(container, sceneId);
      const message = container.querySelector('.stash-jhs-status-error');
      if (container.isConnected && sceneInfo()?.id === String(sceneId)) {
        if (message) message.textContent = error.message;
      } else {
        showJhsGlobalStatusError(sceneId, error);
      }
    } finally {
      if (container.dataset.busy === '1') container.dataset.busy = '0';
    }
  }

  function showJhsGlobalStatusError(sceneId, error) {
    let toast = document.getElementById(jhsGlobalStatusErrorId);
    if (!toast) {
      toast = markOwnUi(document.createElement('div'));
      toast.id = jhsGlobalStatusErrorId;
      toast.setAttribute('role', 'alert');
      document.body.appendChild(toast);
    }
    toast.textContent = `场景 ${sceneId} 标记同步失败：${error.message || error}；已恢复原标记`;
    if (toast._hideTimer) window.clearTimeout(toast._hideTimer);
    toast._hideTimer = window.setTimeout(() => toast.remove(), 8000);
  }

  let subtitleStatusCache = { sceneId: '', data: null };
  let subtitlePollTimer = null;
  let subtitleRequestedFor = '';

  function stopSubtitlePolling() {
    if (subtitlePollTimer) {
      window.clearTimeout(subtitlePollTimer);
      subtitlePollTimer = null;
    }
  }

  function renderSubtitleActionButton(sceneId, payload) {
    const bar = document.getElementById(sceneActionBarId);
    const primaryGroup = bar ? bar.querySelector('.s115-actionbar-primary') : null;
    if (!primaryGroup) return;
    let btn = document.getElementById(subtitleTranslateButtonId);
    if (!btn) {
      btn = markOwnUi(document.createElement('button'));
      btn.id = subtitleTranslateButtonId;
      btn.type = 'button';
      btn.className = 's115-action-btn is-sub-idle';
    }
    btn.dataset.sceneId = String(sceneId);
    const job = payload && payload.job ? payload.job : null;
    const status = job ? String(job.status || '') : '';
    const hasSub = Boolean(payload && payload.has_subtitle);
    const dailyInfo = payload && typeof payload.daily_done === 'number'
      ? `（今日自动 ${payload.daily_done}/${payload.daily_limit || 20}）`
      : '';

    let label = '立即翻译此片';
    let cls = 's115-action-btn is-sub-idle';
    let title = '点击手动插队生成 AI 中文字幕（不占每日自动额度）' + dailyInfo;
    let disabled = false;

    if (status === 'queued') {
      const pos = payload && payload.queue_pos ? ` #${payload.queue_pos}` : '';
      label = `翻译排队中${pos}`;
      cls = 's115-action-btn is-sub-busy';
      title = (job.phase || '已进入翻译队列') + dailyInfo;
      disabled = true;
    } else if (status === 'extracting' || status === 'translating') {
      label = job.phase || (status === 'translating' ? 'AI 翻译中…' : '抽取音频中…');
      cls = 's115-action-btn is-sub-busy';
      title = `正在后台生成中文字幕：${label}` + dailyInfo;
      disabled = true;
    } else if (hasSub) {
      label = '中文字幕已就绪';
      cls = 's115-action-btn is-sub-done';
      const cues = job && job.cues ? `，共 ${job.cues} 条字幕` : '';
      title = `本片已有 AI 中文字幕${cues}；在线播放时自动加载，点击可重新翻译` + dailyInfo;
    } else if (status === 'no_source') {
      label = '暂无在线源 · 重试翻译';
      cls = 's115-action-btn is-sub-idle';
      title = '上次未匹配到在线流，点击可插队重新尝试' + dailyInfo;
    } else if (status === 'failed') {
      label = '翻译失败 · 重试';
      cls = 's115-action-btn is-sub-idle';
      title = `上次失败：${job.error || '未知错误'}；点击可插队重试` + dailyInfo;
    }

    btn.className = cls;
    btn.disabled = disabled;
    btn.title = title;
    btn.replaceChildren(
      createSvgIcon('sparkles', 14),
      taskCenterElement('span', '', label),
    );
    btn.onclick = () => {
      if (btn.disabled) return;
      if (hasSub) {
        if (!window.confirm('本片已有 AI 中文字幕，确定要手动插队重新生成吗？')) return;
        triggerSubtitleTranslate(sceneId, true);
      } else {
        triggerSubtitleTranslate(sceneId, false);
      }
    };
    if (btn.parentElement !== primaryGroup) primaryGroup.appendChild(btn);
  }

  async function refreshSubtitleStatus(sceneId) {
    const sid = String(sceneId);
    stopSubtitlePolling();
    try {
      const payload = await fetchJson(`/api/scenes/${encodeURIComponent(sid)}/subtitle-status`, { method: 'GET' });
      if (subtitleRequestedFor !== sid) return;
      subtitleStatusCache = { sceneId: sid, data: payload };
      renderSubtitleActionButton(sid, payload);
      const st = payload && payload.job ? payload.job.status : '';
      if (st === 'queued' || st === 'extracting' || st === 'translating') {
        subtitlePollTimer = window.setTimeout(() => {
          if (subtitleRequestedFor === sid) refreshSubtitleStatus(sid);
        }, 5000);
      }
    } catch (_) {}
  }

  async function triggerSubtitleTranslate(sceneId, force = false) {
    const sid = String(sceneId);
    const btn = document.getElementById(subtitleTranslateButtonId);
    if (btn) {
      btn.disabled = true;
      btn.replaceChildren(createSvgIcon('sparkles', 14), taskCenterElement('span', '', '正在提交插队…'));
    }
    try {
      const westernHint = av123LastPlaybackMeta && av123LastPlaybackMeta.sceneId === sid
        ? (av123LastPlaybackMeta.westernMode ? 'western' : 'japanese')
        : '';
      const payload = await fetchJson(`/api/scenes/${encodeURIComponent(sid)}/subtitle-translate`, {
        method: 'POST',
        body: JSON.stringify({ force: Boolean(force), category: westernHint }),
      });
      subtitleStatusCache = { sceneId: sid, data: payload };
      renderSubtitleActionButton(sid, payload);
      const st = payload && payload.job ? payload.job.status : '';
      if (st === 'queued' || st === 'extracting' || st === 'translating') {
        stopSubtitlePolling();
        subtitlePollTimer = window.setTimeout(() => {
          if (subtitleRequestedFor === sid) refreshSubtitleStatus(sid);
        }, 4000);
      }
    } catch (err) {
      if (btn) {
        btn.disabled = false;
        btn.replaceChildren(createSvgIcon('sparkles', 14), taskCenterElement('span', '', '提交失败 · 重试'));
        btn.title = String(err && err.message || err);
      }
    }
  }

  function syncActionBarSubtitleButton(sceneId) {
    const sid = String(sceneId);
    if (subtitleStatusCache.sceneId === sid && subtitleStatusCache.data) {
      renderSubtitleActionButton(sid, subtitleStatusCache.data);
    } else {
      renderSubtitleActionButton(sid, null);
    }
    if (subtitleRequestedFor !== sid) {
      subtitleRequestedFor = sid;
      refreshSubtitleStatus(sid);
    }
  }

  function syncActionBarPlaybackButton(sceneId) {
    const bar = document.getElementById(sceneActionBarId);
    const primaryGroup = bar ? bar.querySelector('.s115-actionbar-primary') : null;
    const oldBtn = document.getElementById(av123ButtonId);
    if (!primaryGroup || !av123LastPlaybackMeta || av123LastPlaybackMeta.sceneId !== String(sceneId) || !av123LastPlaybackMeta.available) {
      if (oldBtn) oldBtn.remove();
      return;
    }
    const westernMode = Boolean(av123LastPlaybackMeta.westernMode);
    let btn = oldBtn;
    if (!btn) {
      btn = markOwnUi(document.createElement('button'));
      btn.id = av123ButtonId;
      btn.type = 'button';
      btn.className = 's115-action-btn is-play';
    }
    btn.dataset.sceneId = String(sceneId);
    btn.replaceChildren(
      createSvgIcon('play', 14),
      taskCenterElement('span', '', westernMode ? '欧美在线' : '在线播放'),
    );
    btn.title = westernMode
      ? '在详情页内播放；欧美来源 PornMz / FXPornHD'
      : '在详情页内播放；123av 与 MissAV 均由浏览器直连';
    btn.onclick = () => openAv123Playback(sceneId, westernMode);
    if (btn.parentElement !== primaryGroup) primaryGroup.appendChild(btn);
  }

  function installSceneActionBar(scene) {
    // Strictly keep all <h1> titles 100% pure without any plugin buttons inside.
    document.querySelectorAll('h1.stash-115-title-row').forEach(h => h.classList.remove('stash-115-title-row'));

    const existingBar = document.getElementById(sceneActionBarId);
    if (!scene) {
      if (existingBar) existingBar.remove();
      stopSubtitlePolling();
      subtitleRequestedFor = '';
      [sceneButtonId, av123ButtonId, subtitleTranslateButtonId, 'stash-jhs-status-buttons', tagToggleId, tagBarId].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.remove();
      });
      tagSelectionMode = false;
      tagSelectionSceneId = '';
      selectedTags.clear();
      jhsSceneRequestedFor = '';
      return;
    }

    if (tagSelectionSceneId !== scene.id) {
      tagSelectionSceneId = scene.id;
      tagSelectionMode = false;
      selectedTags.clear();
    }

    let bar = existingBar;
    if (!bar || !bar._parts) {
      if (bar) bar.remove();
      bar = markOwnUi(document.createElement('section'));
      bar.id = sceneActionBarId;
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', '影片媒体操作工具栏');

      const mainRow = taskCenterElement('div', 's115-actionbar-main');
      const primaryGroup = taskCenterElement('div', 's115-actionbar-primary');
      const jhsGroup = taskCenterElement('div', 's115-actionbar-jhs');
      const toolsGroup = taskCenterElement('div', 's115-actionbar-tools');
      mainRow.append(primaryGroup, jhsGroup, toolsGroup);

      const transferBtn = markOwnUi(taskCenterElement('button', 's115-action-btn is-primary'));
      transferBtn.id = sceneButtonId;
      transferBtn.type = 'button';
      transferBtn.title = '在 Stash 内查询磁链并确认转存';
      transferBtn.append(createSvgIcon('cloud', 15), taskCenterElement('span', '', '转存到 115'));
      primaryGroup.appendChild(transferBtn);

      const tagBtn = markOwnUi(taskCenterElement('button', 's115-action-btn'));
      tagBtn.id = tagToggleId;
      tagBtn.type = 'button';
      tagBtn.title = '开启后点击详情页标签可多选，并按全部标签交集搜索影片';
      const tagBtnLabel = taskCenterElement('span', '', '多选标签');
      tagBtnLabel.dataset.tagToggleText = '1';
      tagBtn.append(createSvgIcon('tag', 14), tagBtnLabel);
      tagBtn.addEventListener('click', () => {
        tagSelectionMode = !tagSelectionMode;
        renderTagSelection();
      });
      toolsGroup.appendChild(tagBtn);

      const selectionDrawer = ensureTagSelectionBar();
      bar.append(mainRow, selectionDrawer);
      bar._parts = { primaryGroup, jhsGroup, toolsGroup, transferBtn, tagBtn, selectionDrawer };
    }

    bar.dataset.sceneId = scene.id;
    bar._parts.transferBtn.onclick = () => openJob('scene', scene.id);

    // Mount right BELOW <h1> (never inside <h1>)
    if (scene.heading) {
      bar.classList.remove('is-fallback');
      if (bar.previousElementSibling !== scene.heading) {
        scene.heading.insertAdjacentElement('afterend', bar);
      }
    } else if (scene.anchor) {
      bar.classList.remove('is-fallback');
      if (bar.previousElementSibling !== scene.anchor) {
        scene.anchor.insertAdjacentElement('afterend', bar);
      }
    } else {
      bar.classList.add('is-fallback');
      if (!bar.isConnected) document.body.appendChild(bar);
    }

    // JHS 5-state segmented capsule inside middle group
    let jhsContainer = document.getElementById('stash-jhs-status-buttons');
    if (!uiFeatures.jhs_enabled) {
      if (jhsContainer) jhsContainer.remove();
      jhsSceneRequestedFor = '';
    } else {
      if (!jhsContainer || jhsContainer.dataset.sceneId !== scene.id) {
        if (jhsContainer) jhsContainer.remove();
        jhsContainer = markOwnUi(document.createElement('div'));
        jhsContainer.id = 'stash-jhs-status-buttons';
        jhsContainer.className = 'stash-jhs-statuses';
        jhsContainer.dataset.sceneId = scene.id;
      }
      if (jhsContainer.parentElement !== bar._parts.jhsGroup) {
        bar._parts.jhsGroup.appendChild(jhsContainer);
      }
      renderJhsStatusButtons(jhsContainer, scene.id, jhsContainer.dataset.busy === '1');
      if (jhsSceneRequestedFor !== scene.id || !jhsCheckedSceneIds.has(scene.id)) {
        loadJhsSceneStatus(scene.id);
      }
    }

    syncActionBarPlaybackButton(scene.id);
    syncActionBarSubtitleButton(scene.id);
    renderTagSelection();
  }

  function closeAv123Playback() {
    const overlay = document.getElementById(av123OverlayId);
    if (overlay) {
      const frame = overlay.querySelector('iframe');
      if (frame) frame.src = 'about:blank';
      overlay.remove();
    }
    document.documentElement.classList.remove(av123ScrollLockClass);
    document.body.classList.remove(av123ScrollLockClass);
    if (av123EscapeHandler) {
      document.removeEventListener('keydown', av123EscapeHandler, true);
      av123EscapeHandler = null;
    }
  }

  function openAv123Playback(sceneId, western = false) {
    closeAv123Playback();
    const overlay = markOwnUi(document.createElement('div'));
    overlay.id = av123OverlayId;
    overlay.dataset.sceneId = String(sceneId);
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', western ? '欧美在线播放' : '123av 在线播放');

    const dialog = taskCenterElement('div', 'stash-av123-dialog');
    const head = taskCenterElement('div', 'stash-av123-dialog-head');
    const title = taskCenterElement('strong', '', western ? '欧美在线播放' : '在线直连播放');
    const close = taskCenterElement('button', 'stash-av123-close');
    close.type = 'button';
    close.append(createSvgIcon('close', 13), taskCenterElement('span', '', '关闭播放'));
    close.addEventListener('click', closeAv123Playback);
    head.append(title, close);

    const host = taskCenterElement('div', 'stash-av123-frame-host');
    const frame = document.createElement('iframe');
    frame.title = '在线播放';
    frame.src = `${apiBase}/av123/player/${encodeURIComponent(sceneId)}?embed=1${western ? '&western=1' : ''}`;
    frame.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'no-referrer';
    frame.setAttribute('scrolling', 'no');
    host.appendChild(frame);
    dialog.append(head, host);
    overlay.appendChild(dialog);
    overlay.addEventListener('click', event => {
      if (event.target === overlay) closeAv123Playback();
    });
    av123EscapeHandler = event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeAv123Playback();
      }
    };
    document.addEventListener('keydown', av123EscapeHandler, true);
    document.documentElement.classList.add(av123ScrollLockClass);
    document.body.classList.add(av123ScrollLockClass);
    document.body.appendChild(overlay);
    close.focus();
  }

  function resetAv123NoFile() {
    const panel = document.getElementById(av123NoFileId);
    if (!panel) return;
    panel.removeAttribute('id');
    delete panel.dataset.sceneId;
    delete panel.dataset.s115Ui;
    panel.replaceChildren(document.createTextNode('This scene has no file.'));
  }

  function installAv123NoFile(panel, scene, coverUrl, western = false) {
    panel.id = av123NoFileId;
    panel.dataset.sceneId = scene.id;
    markOwnUi(panel);

    const backdrop = document.createElement('img');
    backdrop.className = 's115-av123-backdrop';
    backdrop.src = coverUrl;
    backdrop.alt = '';
    backdrop.setAttribute('aria-hidden', 'true');

    const cover = document.createElement('img');
    cover.className = 'stash-av123-cover';
    cover.src = coverUrl;
    cover.alt = `${scene.title || '影片'}封面`;

    const shade = taskCenterElement('div', 'stash-av123-cover-shade');
    const button = taskCenterElement('button', 'stash-av123-cover-play');
    button.type = 'button';
    button.setAttribute('aria-label', western ? '播放欧美在线流' : '播放在线直连流');
    button.title = western
      ? '在详情页内播放；欧美来源 PornMz / FXPornHD'
      : '在详情页内播放；123av 与 MissAV 均由浏览器直连';

    const ring = taskCenterElement('span', 's115-play-ring');
    ring.appendChild(createSvgIcon('play', 28));
    const caption = taskCenterElement(
      'span',
      's115-play-caption',
      western ? 'PornMz · FXPornHD 欧美直连播放' : '123av · MissAV 影院直连播放',
    );
    button.append(ring, caption);
    button.addEventListener('click', () => openAv123Playback(scene.id, western));
    shade.appendChild(button);
    panel.replaceChildren(backdrop, cover, shade);
  }

  async function installAv123Playback() {
    const scene = sceneInfo();
    const oldBtn = document.getElementById(av123ButtonId);
    const oldNoFile = document.getElementById(av123NoFileId);
    const oldOverlay = document.getElementById(av123OverlayId);
    if (oldOverlay && (!scene || oldOverlay.dataset.sceneId !== scene.id)) closeAv123Playback();
    if (!scene) {
      av123RequestSerial += 1;
      av123LastPlaybackMeta = null;
      if (oldBtn) oldBtn.remove();
      resetAv123NoFile();
      return;
    }

    const noFile = document.querySelector('.scene-player-no-file');
    if (av123LastPlaybackMeta && av123LastPlaybackMeta.sceneId === scene.id) {
      if (av123LastPlaybackMeta.available) {
        syncActionBarPlaybackButton(scene.id);
        if (noFile && noFile.isConnected && av123LastPlaybackMeta.screenshot && oldNoFile !== noFile) {
          installAv123NoFile(noFile, { id: scene.id, title: av123LastPlaybackMeta.title }, av123LastPlaybackMeta.screenshot, av123LastPlaybackMeta.westernMode);
        }
      }
      return;
    }

    if (oldBtn) oldBtn.remove();
    if (oldNoFile) resetAv123NoFile();
    const serial = ++av123RequestSerial;
    try {
      const response = await fetch('/graphql', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: 'query($id:ID!){findScene(id:$id){title code tags{name} urls paths{screenshot} stash_ids{endpoint stash_id}}}',
          variables: { id: scene.id },
        }),
      });
      const payload = await response.json();
      const data = payload.data && payload.data.findScene;
      if (!data || serial !== av123RequestSerial || !sceneInfo() || sceneInfo().id !== scene.id) return;
      const hasSource = (data.stash_ids || []).some(value => /^https?:\/\/123av\.com\/?$/i.test(value.endpoint || ''))
        || (data.urls || []).some(value => /^https?:\/\/(?:www\.)?123av\.com\/cn\/v\//i.test(value));
      const tags = new Set((data.tags || []).map(tag => String(tag.name || '')));
      const japanese = ['有码', '无码', 'FC2', '动漫'].some(tag => tags.has(tag))
        || /\b(?:FC2|HEYZO|MUSUME|PACO|CARIBBEANCOM|10MUSUME|1PONDO)\b/i.test(data.code || '');
      const western = (data.stash_ids || []).some(value => /stashdb\.org/i.test(value.endpoint || ''));
      const westernMode = western && !japanese && !hasSource;
      const available = !(westernMode && !uiFeatures.western_playback_enabled) && (hasSource || japanese || westernMode);
      const screenshot = (data.paths && data.paths.screenshot) || '';
      av123LastPlaybackMeta = {
        sceneId: scene.id,
        title: data.title || '',
        westernMode,
        screenshot,
        available,
      };
      if (!available) return;
      const liveNoFile = document.querySelector('.scene-player-no-file');
      if (liveNoFile && liveNoFile.isConnected && screenshot) {
        installAv123NoFile(liveNoFile, { id: scene.id, title: data.title }, screenshot, westernMode);
      }
      syncActionBarPlaybackButton(scene.id);
    } catch (_) {}
  }

  /* Semantic Magnet Selection Modal (#stash-115-modal) */
  function storageKey(kind, id, mode = '115') {
    const base = `stash115.job.${kind}.${id}`;
    return mode === 'm3u8' ? `${base}.m3u8` : base;
  }

  function statusText(status) {
    return ({
      pending: '等待', ready: '可转存', skipped: '跳过', failed: '失败',
      transferring: '转存中', success: '已完成', cancelled: '已取消', previewing: '解析中',
      index_pending: '后台补全',
    })[status] || status;
  }

  function candidateHash(candidate) {
    const value = String((candidate || {}).info_hash || '').trim().toLowerCase();
    if (/^[a-f0-9]{40}$/.test(value)) return value;
    const match = String((candidate || {}).magnet || '').match(/urn:btih:([a-f0-9]{40})(?:[&#]|$)/i);
    return match ? match[1].toLowerCase() : '';
  }

  function formatMagnetSize(candidate) {
    const original = String((candidate || {}).size || '').trim();
    if (original) return original;
    const sizeMb = Number((candidate || {}).size_mb);
    if (!Number.isFinite(sizeMb) || sizeMb <= 0) return '体积未知';
    if (sizeMb >= 1024) {
      const sizeGb = sizeMb / 1024;
      return `${sizeGb >= 100 ? sizeGb.toFixed(0) : sizeGb.toFixed(1)} GB`;
    }
    return `${sizeMb >= 100 ? sizeMb.toFixed(0) : sizeMb.toFixed(1)} MB`;
  }

  function candidateResolutionValue(candidate) {
    const explicit = Number((candidate || {}).res);
    if (Number.isFinite(explicit) && explicit > 0) return explicit;
    const text = `${(candidate || {}).name || ''} ${(candidate || {}).magnet || ''}`;
    const resolutions = [
      [4320, /(?:4320p|7680x4320|\b8k\b)/i],
      [2160, /(?:2160p|3840x2160|\b4k\b|\buhd\b)/i],
      [1440, /(?:1440p|2560x1440|\b2k\b)/i],
      [1080, /(?:1080p|1920x1080|\bfhd\b)/i],
      [720, /(?:720p|1280x720)/i],
      [480, /(?:480p|854x480|640x480)/i],
    ];
    return resolutions.find(([, pattern]) => pattern.test(text))?.[0] || 0;
  }

  function candidateResolution(candidate) {
    const value = candidateResolutionValue(candidate);
    if (value >= 4320) return '8K';
    if (value >= 2160) return '4K';
    if (value >= 1440) return '2K';
    return value > 0 ? `${value}P` : '清晰度未知';
  }

  function candidateSizeMB(candidate) {
    const explicit = Number((candidate || {}).size_mb);
    if (Number.isFinite(explicit) && explicit > 0) return explicit;
    const match = String((candidate || {}).size || '').match(/([\d.]+)\s*(TiB|GiB|MiB|KiB|TB|GB|MB|KB|B)/i);
    if (!match) return 0;
    const amount = Number(match[1]);
    const unit = match[2].toUpperCase().replace('IB', 'B');
    const factors = { B: 1 / 1048576, KB: 1 / 1024, MB: 1, GB: 1024, TB: 1048576 };
    return Number.isFinite(amount) ? amount * (factors[unit] || 0) : 0;
  }

  function candidateSourceLabel(source) {
    const value = String(source || '').trim();
    return ({ sukebei: 'Sukebei', u9a9: 'U9A9', '123av': '123av' })[value.toLowerCase()]
      || value || '未知来源';
  }

  function candidateSourceKey(source) {
    return String(source || '').trim().toLowerCase();
  }

  function candidateSelectionKey(candidate) {
    return String((candidate || {}).selection_key || '').trim().toLowerCase();
  }

  function extractCandidateBadges(candidate) {
    const badges = [];
    const name = String((candidate || {}).name || '');
    const resVal = candidateResolutionValue(candidate);

    badges.push({ key: 'source', text: candidateSourceLabel(candidate && candidate.source), tone: 'source' });

    if (/^\s*\+{3,}/.test(name)) {
      badges.push({ key: 'preferred', text: '★ 优选', tone: 'preferred' });
    }

    if (resVal >= 4320) badges.push({ key: 'res', text: '8K', tone: 'res-4k' });
    else if (resVal >= 2160) badges.push({ key: 'res', text: '4K / 2160P', tone: 'res-4k' });
    else if (resVal >= 1440) badges.push({ key: 'res', text: '2K / 1440P', tone: 'res-2k' });
    else if (resVal >= 1080) badges.push({ key: 'res', text: '1080P', tone: 'res-1080' });
    else if (resVal >= 720) badges.push({ key: 'res', text: '720P', tone: 'res-720' });
    else if (resVal > 0) badges.push({ key: 'res', text: `${resVal}P`, tone: 'muted' });

    const hasZhSub = /(?:中文字幕|中字|简繁|内封中字|外挂中字|(?:[-_.\s\[【(])(?:CHS|CHT|CH|UC|U-C)(?=[-_.\s\]】)]|$)|(?:[-_\[\s【(])C(?![-_]?\d{2,})(?=[-_.\s\]】)]|$))/i.test(name);
    if (hasZhSub) {
      badges.push({ key: 'sub-zh', text: '中文字幕', tone: 'emerald' });
    }

    if (/(?:破解|马赛克破坏|decensored)/i.test(name)) {
      badges.push({ key: 'uncensored', text: '无码破解', tone: 'amber' });
    } else if (/(?:流出|leaked?)/i.test(name)) {
      badges.push({ key: 'uncensored', text: '无码流出', tone: 'amber' });
    } else if (/(?:无码|無碼|uncensored|無修正|(?:[-_.\[\s【(])UC(?=[-_.\s\]】)]|$))/i.test(name)) {
      badges.push({ key: 'uncensored', text: '无码/破解', tone: 'amber' });
    }

    if (/(?:\b60\s*fps\b|\b59\.94\s*fps\b)/i.test(name)) badges.push({ key: '60fps', text: '60FPS', tone: 'tech' });
    if (/(?:\bhevc\b|\bh\.?265\b|\bx265\b)/i.test(name)) badges.push({ key: 'hevc', text: 'HEVC', tone: 'tech' });
    if (/(?:\biso\b|\bbdmv\b|原盘|\bblu-?ray\b|\bremux\b)/i.test(name)) badges.push({ key: 'disc', text: '原盘', tone: 'tech' });
    if (/(?:\b8k\s*vr\b|\bvr\b)/i.test(name)) badges.push({ key: 'vr', text: 'VR', tone: 'tech' });

    badges.push({ key: 'size', text: formatMagnetSize(candidate), tone: 'size' });

    if (candidate && candidate.seeders !== undefined && candidate.seeders !== null && candidate.seeders !== '') {
      const seeds = Math.max(0, Number(candidate.seeders) || 0);
      const seedTone = seeds >= 30 ? 'seed-hot' : (seeds >= 5 ? 'seed-warm' : 'seed-cold');
      badges.push({ key: 'seeders', text: `▲ ${seeds}`, tone: seedTone });
    }

    if (Number((candidate || {}).files) > 0) {
      badges.push({ key: 'files', text: `${Number(candidate.files)} 文件`, tone: 'muted' });
    }
    return badges;
  }

  function isUncensoredJob(job) {
    const uncensoredId = String(shortcutTagIds['无码'] || '').trim();
    if (uncensoredId && String(job.kind || '') === 'tag' && String(job.entity_id || '') === uncensoredId) return true;
    try {
      const criterion = JSON.parse(job.filter_json || '{}');
      return (criterion.value?.items || []).some(
        item => (uncensoredId && String(item.id || '') === uncensoredId) || item.label === '无码',
      );
    } catch (_) {
      return false;
    }
  }

  function uncensoredCandidateRank(candidate) {
    return {
      plusPrefix: /^\s*\+{3,}/.test(String((candidate || {}).name || '')) ? 1 : 0,
      resolution: candidateResolutionValue(candidate),
      sizeMB: candidateSizeMB(candidate),
      seeders: Number(candidate.seeders) || 0,
    };
  }

  function orderedCandidates(job, candidates) {
    const uncensored = isUncensoredJob(job);
    return candidates.slice().sort((left, right) => {
      const a = uncensoredCandidateRank(left);
      const b = uncensoredCandidateRank(right);
      const plusPriority = b.plusPrefix - a.plusPrefix;
      if (plusPriority || !uncensored) return plusPriority;
      return b.resolution - a.resolution || b.sizeMB - a.sizeMB || b.seeders - a.seeders;
    });
  }

  function candidateBrief(candidate) {
    const hash = candidateHash(candidate);
    const shortHash = hash ? `${hash.slice(0, 8)}…${hash.slice(-6)}` : '';
    return `${candidateSourceLabel(candidate.source)}｜${candidateResolution(candidate)}｜${formatMagnetSize(candidate)}`
      + `${shortHash ? `｜${shortHash}` : ''}`;
  }

  function formatBytes(value) {
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let amount = bytes;
    let unit = 0;
    while (amount >= 1024 && unit < units.length - 1) {
      amount /= 1024;
      unit += 1;
    }
    return `${amount >= 100 || unit === 0 ? amount.toFixed(0) : amount.toFixed(1)} ${units[unit]}`;
  }

  function formatElapsed(value) {
    const seconds = Math.max(0, Math.floor(Number(value) || 0));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const rest = seconds % 60;
    if (hours) return `${hours} 小时 ${minutes} 分 ${rest} 秒`;
    if (minutes) return `${minutes} 分 ${rest} 秒`;
    return `${rest} 秒`;
  }

  function ensureModal() {
    let modal = document.getElementById(modalId);
    if (modal) return modal;

    modal = markOwnUi(document.createElement('div'));
    modal.id = modalId;
    modal.style.display = 'none';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');

    const dialog = taskCenterElement('div', 'stash-115-dialog');

    // Row 1: Title + Segmented Mode Capsule + Close
    const head = taskCenterElement('div', 'stash-115-head');
    const titleEl = taskCenterElement('h3', '', '转存到 115');
    const modesGroup = taskCenterElement('div', 'stash-115-modes');
    modesGroup.setAttribute('role', 'group');
    modesGroup.setAttribute('aria-label', '处理方式');
    const btnMode115 = taskCenterElement('button', 'stash-115-mode active', '115 磁力转存');
    btnMode115.type = 'button';
    btnMode115.dataset.mode = '115';
    const btnModeM3u8 = taskCenterElement('button', 'stash-115-mode', '抓取 M3U8 备用');
    btnModeM3u8.type = 'button';
    btnModeM3u8.dataset.mode = 'm3u8';
    modesGroup.append(btnMode115, btnModeM3u8);

    const closeBtn = taskCenterElement('button', 'btn btn-secondary', '关闭');
    closeBtn.type = 'button';
    closeBtn.dataset.close = '1';
    head.append(titleEl, modesGroup, closeBtn);

    // Row 2: Compact Dual-Line Filter & Summary Bar
    const toolbar = taskCenterElement('div', 's115-modal-toolbar');
    const metaRow = taskCenterElement('div', 's115-modal-meta-row');
    const summaryEl = taskCenterElement('span', 'stash-115-summary stash-115-summary-phase', '正在创建任务…');
    const canonicalEl = taskCenterElement('span', 'stash-115-canonical', '');
    const filterEl = taskCenterElement('span', 'stash-115-filter', '');
    const modeNoteEl = taskCenterElement('span', 'stash-115-mode-note', 'M3U8 模式只下载到指定本地目录，不自动刮削。');
    modeNoteEl.hidden = true;
    metaRow.append(summaryEl, canonicalEl, filterEl, modeNoteEl);

    const filterRow = taskCenterElement('div', 's115-modal-filter-row');
    const statusFiltersHost = taskCenterElement('div', 'stash-115-status-filters');
    statusFiltersHost.setAttribute('role', 'group');
    statusFiltersHost.setAttribute('aria-label', '按处理状态筛选');

    const sourceTools = taskCenterElement('div', 'stash-115-source-tools');
    sourceTools.setAttribute('role', 'group');
    sourceTools.setAttribute('aria-label', '磁链来源筛选');
    sourceTools.hidden = true;
    [['all', '全部来源'], ['sukebei', 'Sukebei'], ['u9a9', 'U9A9']].forEach(([srcKey, srcLabel]) => {
      const sBtn = taskCenterElement('button', 'stash-115-source-button', srcLabel);
      sBtn.type = 'button';
      sBtn.dataset.sourceFilter = srcKey;
      sourceTools.appendChild(sBtn);
    });
    sourceTools.appendChild(taskCenterElement('span', 'stash-115-source-count', ''));
    filterRow.append(statusFiltersHost, sourceTools);
    toolbar.append(metaRow, filterRow);

    // Body (60vh items viewport)
    const body = taskCenterElement('div', 'stash-115-body');
    const errorEl = taskCenterElement('div', 'stash-115-error', '');
    const itemsEl = taskCenterElement('div', 'stash-115-items');
    body.append(errorEl, itemsEl);

    // Footer (Primary theme accent on [data-apply])
    const foot = taskCenterElement('div', 'stash-115-foot');
    const controls = taskCenterElement('div', 'stash-115-controls');
    const mkCtrl = (attr, fullText, shortText = '', cls = 'btn btn-secondary') => {
      const b = taskCenterElement('button', cls);
      b.type = 'button';
      b.setAttribute(`data-${attr}`, '1');
      b.disabled = true;
      if (shortText && shortText !== fullText) {
        b.append(
          taskCenterElement('span', 's115-ctrl-full', fullText),
          taskCenterElement('span', 's115-ctrl-short', shortText),
        );
      } else {
        b.textContent = fullText;
      }
      return b;
    };
    controls.append(
      mkCtrl('pause', '暂停'),
      mkCtrl('resume', '继续'),
      mkCtrl('retry', '重试失败', '重试'),
      mkCtrl('cancel', '取消队列', '取消'),
    );
    const newBtn = taskCenterElement('button', 'btn btn-secondary');
    newBtn.type = 'button';
    newBtn.dataset.new = '1';
    newBtn.append(
      taskCenterElement('span', 's115-ctrl-full', '重新扫描'),
      taskCenterElement('span', 's115-ctrl-short', '重扫'),
    );
    const applyBtn = taskCenterElement('button', 'btn btn-primary s115-apply-btn', '直接转存到 115');
    applyBtn.type = 'button';
    applyBtn.dataset.apply = '1';
    applyBtn.disabled = true;
    foot.append(controls, newBtn, applyBtn);

    dialog.append(head, toolbar, body, foot);
    modal.appendChild(dialog);
    document.body.appendChild(modal);

    modal.addEventListener('click', event => {
      if (event.target === modal) modal.style.display = 'none';
    });
    closeBtn.addEventListener('click', () => { modal.style.display = 'none'; });
    newBtn.addEventListener('click', () => {
      const info = modal._jobInfo;
      if (!info) return;
      localStorage.removeItem(storageKey(info.kind, info.id, info.mode || '115'));
      activeJobId = '';
      createJob(info.kind, info.id, info.extra, info.mode || '115', info.confirmOpts || null);
    });
    modal.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => {
      const info = modal._jobInfo;
      const mode = button.dataset.mode;
      if (!info || mode === (info.mode || '115')) return;
      if (pollTimer) window.clearTimeout(pollTimer);
      activeJobId = '';
      createJob(info.kind, info.id, info.extra, mode, info.confirmOpts || null);
    }));
    modal.querySelectorAll('[data-source-filter]').forEach(button => button.addEventListener('click', () => {
      modal._sourceFilter = button.dataset.sourceFilter || 'all';
      if (modal._currentJob) renderJob(modal._currentJob);
    }));
    applyBtn.addEventListener('click', applyJob);
    ['pause', 'resume', 'cancel', 'retry'].forEach(action => {
      modal.querySelector(`[data-${action}]`).addEventListener('click', () => controlJob(action));
    });
    return modal;
  }

  function renderJob(job) {
    const modal = ensureModal();
    modal._currentJob = job;
    if (modal._selectionJobId !== job.id || !(modal._candidateSelections instanceof Map)) {
      modal._selectionJobId = job.id;
      modal._candidateSelections = new Map();
      modal._statusFilter = 'all';
    }
    if (!['all', 'processed', 'ready', 'success', 'failed', 'skipped', 'cancelled'].includes(modal._statusFilter)) {
      modal._statusFilter = 'all';
    }
    refreshLibraryBadgesForSuccessfulItems(job);
    const summary = modal.querySelector('.stash-115-summary');
    const statusFilters = modal.querySelector('.stash-115-status-filters');
    const modeNote = modal.querySelector('.stash-115-mode-note');
    const error = modal.querySelector('.stash-115-error');
    const list = modal.querySelector('.stash-115-items');
    const apply = modal.querySelector('[data-apply]');
    const counts = job.counts || {};
    const mode = job.mode === 'm3u8' ? 'm3u8' : '115';
    if (!['all', 'sukebei', 'u9a9'].includes(modal._sourceFilter)) modal._sourceFilter = 'all';
    modal._lastOperation = job.operation;
    modal._lastMode = mode;
    modal.querySelector('.stash-115-head h3').textContent = mode === 'm3u8' ? '抓取 M3U8 视频流' : '转存到 115';
    modal.querySelectorAll('[data-mode]').forEach(button => {
      if (button.dataset.mode === 'm3u8') button.hidden = !uiFeatures.m3u8_enabled;
      button.classList.toggle('active', button.dataset.mode === mode);
    });
    modal.querySelector('.stash-115-canonical').style.display = mode === 'm3u8' ? 'none' : '';
    if (modeNote) modeNote.hidden = mode !== 'm3u8';

    const sourceTools = modal.querySelector('.stash-115-source-tools');
    const sourceCounts = new Map();
    (job.items || []).forEach(item => (item.candidates || []).forEach(candidate => {
      const source = candidateSourceKey(candidate.source);
      if (source === 'sukebei' || source === 'u9a9') sourceCounts.set(source, (sourceCounts.get(source) || 0) + 1);
    }));
    const showSourceFilter = mode !== 'm3u8' && (sourceCounts.has('sukebei') || sourceCounts.has('u9a9'));
    sourceTools.hidden = !showSourceFilter;
    sourceTools.querySelectorAll('[data-source-filter]').forEach(button => {
      const source = button.dataset.sourceFilter;
      const available = source === 'all' || sourceCounts.has(source);
      button.classList.toggle('active', source === modal._sourceFilter);
      button.disabled = !available;
    });
    sourceTools.querySelector('.stash-115-source-count').textContent = showSourceFilter
      ? `Sukebei ${sourceCounts.get('sukebei') || 0} · U9A9 ${sourceCounts.get('u9a9') || 0}`
      : '';

    const filterLine = modal.querySelector('.stash-115-filter');
    if (job.kind === 'selection') {
      try {
        const selectedIds = JSON.parse(job.filter_json || '{}').scene_ids || [];
        filterLine.textContent = `勾选快照：${selectedIds.length} 部`;
      } catch (_) { filterLine.textContent = ''; }
    } else if (job.kind === 'filter') {
      try {
        const savedFilter = JSON.parse(job.filter_json || '{}');
        filterLine.textContent = `筛选快照：“${savedFilter.q || '全部'}”｜条件 ${Object.keys(savedFilter.scene_filter || {}).length} 项`;
      } catch (_) { filterLine.textContent = ''; }
    } else {
      filterLine.textContent = '';
    }

    const phase = ({
      queued: '排队等待', collecting: '正在读取 Stash 全部分页',
      preview: mode === 'm3u8' ? '正在解析 M3U8' : '正在解析磁力',
      ready: '预览完成，等待确认', running: mode === 'm3u8' ? '正在抓取 M3U8' : '正在单次提交 115',
      completed: '本队列处理完成', failed: '队列失败', paused: '已暂停', cancelled: '已取消',
    })[job.phase] || job.phase;
    summary.textContent = `${phase}｜共 ${job.total || 0} 部`
      + (counts.index_pending ? `｜后台补全 ${counts.index_pending}` : '');

    statusFilters.replaceChildren();
    [
      ['processed', '已处理', job.processed || 0],
      ['ready', mode === 'm3u8' ? '可抓取' : '可转存', counts.ready || 0],
      ['success', '成功', counts.success || 0],
      ['failed', '失败', counts.failed || 0],
      ['skipped', '跳过', counts.skipped || 0],
      ['cancelled', '取消', counts.cancelled || 0],
    ].forEach(([status, label, count]) => {
      const button = taskCenterElement('button', 'stash-115-status-button', `${label} ${count}`);
      button.type = 'button';
      button.dataset.statusFilter = status;
      button.classList.toggle('active', modal._statusFilter === status);
      button.title = modal._statusFilter === status ? `取消${label}筛选，显示全部项目` : `仅显示${label}项目`;
      button.onclick = () => {
        modal._statusFilter = modal._statusFilter === status ? 'all' : status;
        renderJob(modal._currentJob);
      };
      statusFilters.appendChild(button);
    });

    error.textContent = job.error || '';
    apply.disabled = !(job.phase === 'ready' && (counts.ready || 0) > 0) || (counts.index_pending || 0) > 0;
    apply.textContent = counts.index_pending && job.operation !== 'apply'
      ? `后台补全 ${counts.index_pending} 部`
      : job.operation === 'apply'
      ? (mode === 'm3u8' ? 'M3U8 抓取中' : '转存处理中')
      : (mode === 'm3u8' ? `确认抓取 ${counts.ready || 0} 部 M3U8` : `直接转存 ${counts.ready || 0} 部到 115`);
    modal.querySelector('[data-pause]').disabled = !['queued', 'collecting', 'preview', 'running'].includes(job.phase);
    modal.querySelector('[data-resume]').disabled = job.phase !== 'paused';
    modal.querySelector('[data-cancel]').disabled = ['completed', 'cancelled'].includes(job.phase);
    const retryableFailure = (counts.failed || 0) > 0 || (job.operation === 'preview' && job.phase === 'failed');
    modal.querySelector('[data-retry]').disabled = !['ready', 'completed', 'failed'].includes(job.phase) || !retryableFailure;

    list.replaceChildren();
    const processedStatuses = new Set(['ready', 'success', 'failed', 'skipped', 'cancelled', 'index_pending']);
    const visibleItems = (job.items || []).filter(item => (
      modal._statusFilter === 'all'
      || (modal._statusFilter === 'processed' ? processedStatuses.has(item.status) : item.status === modal._statusFilter)
    ));

    visibleItems.slice(0, 300).forEach(item => {
      const row = taskCenterElement('div', 'stash-115-item');
      const headLine = taskCenterElement('div', 's115-item-head');
      const itemStatusText = mode === 'm3u8' && item.status === 'transferring' ? '抓取中' : statusText(item.status);
      const statusPill = taskCenterElement('span', 's115-item-status', itemStatusText);
      statusPill.dataset.status = item.status || '';
      headLine.appendChild(statusPill);
      headLine.appendChild(taskCenterElement('strong', '', String(item.code || item.scene_id || '')));
      if (item.title) headLine.appendChild(taskCenterElement('span', '', item.title));
      if (item.message) headLine.appendChild(taskCenterElement('span', 'stash-115-mode-note', `· ${item.message}`));
      if (item.url && isSafeHttpUrl(item.url)) {
        const itemLink = taskCenterElement('a', 's115-cand-btn', '详情源 ↗');
        itemLink.href = String(item.url).trim();
        itemLink.target = '_blank';
        itemLink.rel = 'noopener noreferrer';
        headLine.appendChild(itemLink);
      }
      row.appendChild(headLine);

      const progress = item.progress || {};
      if (mode === 'm3u8' && (progress.downloaded_bytes || progress.elapsed_seconds || progress.updated_at)) {
        row.appendChild(taskCenterElement(
          'div',
          'stash-115-progress',
          `下载进度：已写入 ${formatBytes(progress.downloaded_bytes)}｜已运行 ${formatElapsed(progress.elapsed_seconds)}｜当前流：${progress.candidate_name || '未知'}`,
        ));
      }

      if (mode === 'm3u8' && (item.candidates || []).length) {
        const details = document.createElement('details');
        details.open = job.kind === 'scene';
        details.appendChild(taskCenterElement('summary', '', `${item.candidates.length} 个 M3U8 视频流｜请选择要抓取的一条`));
        const selectionSummary = taskCenterElement('div', 'stash-115-selection-summary');
        details.appendChild(selectionSummary);
        const itemKey = String(item.id ?? item.scene_id);
        const initialCandidate = item.candidates.find(c => candidateSelectionKey(c) === String(item.selected_hash || '').toLowerCase())
          || item.candidates.find(c => candidateSelectionKey(c) === modal._candidateSelections.get(itemKey))
          || item.candidates[0];
        const initialKey = candidateSelectionKey(initialCandidate);
        if (initialKey) modal._candidateSelections.set(itemKey, initialKey);
        selectionSummary.textContent = initialCandidate
          ? `当前选择：第 ${initialCandidate.episode || item.candidates.indexOf(initialCandidate) + 1} 条｜${initialCandidate.name || '视频'}`
          : '当前没有可选择的视频流';
        const selectionLocked = job.operation === 'apply' || job.phase !== 'ready';
        item.candidates.forEach((candidate, index) => {
          const stream = taskCenterElement('div', 'stash-115-m3u8 stash-115-candidate');
          const selectionKey = candidateSelectionKey(candidate);
          const radio = document.createElement('input');
          radio.type = 'radio';
          radio.name = `stash115-m3u8-${itemKey}`;
          radio.value = selectionKey;
          radio.disabled = !selectionKey || selectionLocked;
          radio.checked = Boolean(selectionKey) && selectionKey === modal._candidateSelections.get(itemKey);
          radio.setAttribute('aria-label', `选择第 ${candidate.episode || index + 1} 条 M3U8 视频流`);
          const cBody = taskCenterElement('div', 'stash-115-candidate-body');
          const cHead = taskCenterElement('div', 'stash-115-candidate-head');
          const streamName = candidate.name || `第 ${candidate.episode || index + 1} 条视频流`;
          [
            ['source', candidate.source || '123av'],
            ['res-1080', `第 ${candidate.episode || index + 1} 条`],
            ['tech', streamName],
          ].forEach(([tone, txt]) => {
            const b = taskCenterElement('span', 's115-cand-badge', txt);
            b.dataset.tone = tone;
            cHead.appendChild(b);
          });
          cBody.appendChild(cHead);

          const cLinks = taskCenterElement('div', 'stash-115-candidate-links');
          const playlist = taskCenterElement('code', 'stash-115-candidate-magnet', candidate.stream || '');
          playlist.hidden = true;
          if (candidate.stream) {
            const toggleStreamBtn = taskCenterElement('button', 's115-cand-btn', '展开流地址');
            toggleStreamBtn.type = 'button';
            toggleStreamBtn.addEventListener('click', event => {
              event.stopPropagation();
              playlist.hidden = !playlist.hidden;
              toggleStreamBtn.textContent = playlist.hidden ? '展开流地址' : '收起流地址';
            });
            cLinks.appendChild(toggleStreamBtn);
          }
          if (candidate.url && isSafeHttpUrl(candidate.url)) {
            const sourceLink = taskCenterElement('a', 's115-cand-btn', '源站播放器 ↗');
            sourceLink.href = String(candidate.url).trim();
            sourceLink.target = '_blank';
            sourceLink.rel = 'noopener noreferrer';
            cLinks.appendChild(sourceLink);
          }
          cBody.append(cLinks, playlist);
          radio.addEventListener('change', () => {
            if (!radio.checked || !selectionKey) return;
            modal._candidateSelections.set(itemKey, selectionKey);
            details.querySelectorAll('.stash-115-m3u8').forEach(opt => opt.classList.toggle('selected', opt.contains(radio)));
            selectionSummary.textContent = `当前选择：第 ${candidate.episode || index + 1} 条｜${streamName}`;
          });
          stream.addEventListener('click', event => {
            if (radio.disabled || radio.checked) return;
            if (event.target instanceof Element && event.target.closest('a, button, code, input')) return;
            radio.checked = true;
            radio.dispatchEvent(new Event('change', { bubbles: true }));
          });
          stream.append(radio, cBody);
          stream.classList.toggle('selected', radio.checked);
          details.appendChild(stream);
        });
        row.appendChild(details);
      } else if ((item.candidates || []).length) {
        const allCandidates = item.candidates || [];
        const filteredCandidates = modal._sourceFilter === 'all'
          ? allCandidates
          : allCandidates.filter(c => candidateSourceKey(c.source) === modal._sourceFilter);
        const details = document.createElement('details');
        details.open = job.kind === 'scene';
        details.appendChild(taskCenterElement(
          'summary',
          '',
          modal._sourceFilter === 'all'
            ? `${allCandidates.length} 条候选磁链｜点击展开切换片源`
            : `${candidateSourceLabel(modal._sourceFilter)} ${filteredCandidates.length} 条磁链（共 ${allCandidates.length} 条）`,
        ));
        const selectionSummary = taskCenterElement('div', 'stash-115-selection-summary');
        details.appendChild(selectionSummary);

        const itemKey = String(item.id ?? item.scene_id);
        const candidates = orderedCandidates(job, filteredCandidates);
        const rememberedHash = modal._candidateSelections.get(itemKey) || String(item.selected_hash || '').toLowerCase();
        const rememberedCandidate = allCandidates.find(c => candidateHash(c) === rememberedHash);
        const defaultCandidate = orderedCandidates(job, allCandidates)[0];
        const initialCandidate = rememberedCandidate || (!rememberedHash ? defaultCandidate : null);
        const initialHash = candidateHash(initialCandidate);
        if (initialHash) modal._candidateSelections.set(itemKey, initialHash);
        const initialVisible = initialCandidate && candidates.some(c => candidateHash(c) === initialHash);
        selectionSummary.textContent = initialCandidate
          ? `当前选择：${candidateBrief(initialCandidate)}${initialVisible ? '' : '（未显示在当前来源筛选中）'}`
          : rememberedHash
            ? `当前来源无已选磁链；已保持原选择 ${rememberedHash.slice(0, 10)}…`
            : '当前来源没有候选；请切换来源查看';

        candidates.forEach(candidate => {
          const magnetCard = taskCenterElement('div', 'stash-115-magnets stash-115-candidate');
          const hash = candidateHash(candidate);
          const radio = document.createElement('input');
          radio.type = 'radio';
          radio.name = `stash115-candidate-${itemKey}`;
          radio.value = hash;
          radio.disabled = !hash;
          radio.checked = Boolean(hash) && hash === modal._candidateSelections.get(itemKey);
          radio.setAttribute('aria-label', `选择 ${candidateBrief(candidate)}`);

          const cBody = taskCenterElement('div', 'stash-115-candidate-body');
          const cHead = taskCenterElement('div', 'stash-115-candidate-head');
          extractCandidateBadges(candidate).forEach(badge => {
            const chip = taskCenterElement('span', 's115-cand-badge', badge.text);
            chip.dataset.tone = badge.tone;
            chip.dataset.badgeKey = badge.key;
            cHead.appendChild(chip);
          });
          cBody.appendChild(cHead);
          cBody.appendChild(taskCenterElement('div', 'stash-115-candidate-name', candidate.name || '未命名磁链'));

          const magnetCode = taskCenterElement('code', 'stash-115-candidate-magnet', candidate.magnet || '磁力链接缺失');
          magnetCode.hidden = true;

          const links = taskCenterElement('div', 'stash-115-candidate-links');
          if (candidate.magnet) {
            const copyBtn = taskCenterElement('button', 's115-cand-btn', '复制磁链');
            copyBtn.type = 'button';
            copyBtn.dataset.copyMagnet = '1';
            copyBtn.addEventListener('click', event => {
              event.stopPropagation();
              copyTextWithFeedback(candidate.magnet, copyBtn, '复制磁链');
            });
            const toggleBtn = taskCenterElement('button', 's115-cand-btn', '展开磁链');
            toggleBtn.type = 'button';
            toggleBtn.dataset.toggleMagnet = '1';
            toggleBtn.addEventListener('click', event => {
              event.stopPropagation();
              magnetCode.hidden = !magnetCode.hidden;
              toggleBtn.textContent = magnetCode.hidden ? '展开磁链' : '收起磁链';
            });
            links.append(copyBtn, toggleBtn);
          }
          if (candidate.url && isSafeHttpUrl(candidate.url)) {
            const sourceLink = taskCenterElement('a', 's115-cand-btn', '源站 ↗');
            sourceLink.href = String(candidate.url).trim();
            sourceLink.target = '_blank';
            sourceLink.rel = 'noopener noreferrer';
            links.appendChild(sourceLink);
          }
          if (hash) {
            const hashSpan = taskCenterElement('span', 's115-cand-hash', `Hash: ${hash.slice(0, 8)}…${hash.slice(-6)}`);
            hashSpan.title = `infoHash: ${hash}`;
            links.appendChild(hashSpan);
          }
          cBody.append(links, magnetCode);
          magnetCard.append(radio, cBody);
          radio.addEventListener('change', () => {
            if (!radio.checked) return;
            modal._candidateSelections.set(itemKey, hash);
            details.querySelectorAll('.stash-115-candidate').forEach(opt => opt.classList.toggle('selected', opt.contains(radio)));
            selectionSummary.textContent = `当前选择：${candidateBrief(candidate)}`;
          });
          magnetCard.addEventListener('click', event => {
            if (radio.disabled || radio.checked) return;
            if (event.target instanceof Element && event.target.closest('a, button, code, input')) return;
            radio.checked = true;
            radio.dispatchEvent(new Event('change', { bubbles: true }));
          });
          magnetCard.classList.toggle('selected', radio.checked);
          details.appendChild(magnetCard);
        });
        row.appendChild(details);
      }

      if (item.output_path) {
        row.appendChild(taskCenterElement('div', 'stash-115-output', `已保存文件：\n${item.output_path}`));
      }
      list.appendChild(row);
    });

    if (visibleItems.length > 300) {
      list.appendChild(taskCenterElement('div', 'stash-115-item', `当前筛选有 ${visibleItems.length} 条，仅显示前 300 条，后台仍会处理完整队列。`));
    } else if (!visibleItems.length) {
      list.appendChild(taskCenterElement('div', 'stash-115-item', '当前筛选状态没有条目；再次点击上方状态胶囊可恢复全部。'));
    }
  }

  function purgeStoredJobReferences(jobIds) {
    const idSet = jobIds instanceof Set
      ? jobIds
      : new Set(Array.isArray(jobIds) ? jobIds.map(String) : [String(jobIds || '')]);
    idSet.delete('');
    if (!idSet.size) return;
    try {
      const toRemove = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (!key || !key.startsWith('stash115.job.')) continue;
        const val = window.localStorage.getItem(key);
        if (val && idSet.has(val)) toRemove.push(key);
      }
      toRemove.forEach(key => window.localStorage.removeItem(key));
    } catch (_) {}
  }

  async function pollJob(jobId, opts = {}) {
    activeJobId = jobId;
    if (pollTimer) window.clearTimeout(pollTimer);
    try {
      const payload = await fetchJson(`/api/batches/${jobId}`);
      renderJob(payload.job);
      const items = Array.isArray(payload.job.items) ? payload.job.items : [];
      const allItemsLoaded = Number.isInteger(payload.job.total)
        && payload.job.total >= 0 && items.length >= payload.job.total;
      const hasUnfinishedItems = items.some(item => [
        'pending', 'previewing', 'ready', 'transferring', 'index_pending',
      ].includes(item.status));
      const completedSuccessfully = payload.job.mode !== 'm3u8'
        && payload.job.operation === 'apply'
        && (payload.job.phase === 'completed' || allItemsLoaded)
        && (payload.job.counts?.success || 0) > 0 && !(payload.job.counts?.failed || 0)
        && !hasUnfinishedItems;
      if (completedSuccessfully) {
        const modal = ensureModal();
        const info = modal._jobInfo;
        if (info) localStorage.removeItem(storageKey(info.kind, info.id, info.mode || '115'));
        activeJobId = '';
        modal.style.display = 'none';
        returnToSceneListAfterDetailAction(info);
        return;
      }
      const activeItem = items.some(item => ['previewing', 'transferring', 'index_pending'].includes(item.status));
      const stopped = ['ready', 'completed', 'failed', 'cancelled', 'paused'].includes(payload.job.phase) && !activeItem;
      if (!stopped) {
        pollTimer = window.setTimeout(() => pollJob(jobId), 2000);
      }
    } catch (error) {
      if (error && error.status === 404) {
        purgeStoredJobReferences(new Set([jobId]));
        const modal = ensureModal();
        const info = modal._jobInfo;
        if (info) {
          try { localStorage.removeItem(storageKey(info.kind, info.id, info.mode || '115')); } catch (_) {}
        }
        if (activeJobId === jobId) activeJobId = '';
        if (opts && opts.recreateOnMissing && info) {
          await createJob(info.kind, info.id, info.extra, info.mode || '115', info.confirmOpts || null);
          return;
        }
        modal.querySelector('.stash-115-summary').textContent = '任务已移除';
        modal.querySelector('.stash-115-error').textContent = '该任务记录已被清理或不存在，可点击下方「重新扫描」新建任务。';
        return;
      }
      ensureModal().querySelector('.stash-115-error').textContent = error.message;
      pollTimer = window.setTimeout(() => pollJob(jobId), 5000);
    }
  }

  async function createJob(kind, id, extra = null, mode = '115', confirmOpts = null) {
    const modal = ensureModal();
    modal.style.display = 'flex';
    modal._jobInfo = { kind, id, extra, mode, confirmOpts };
    modal.querySelectorAll('[data-mode]').forEach(button => {
      if (button.dataset.mode === 'm3u8') button.hidden = !uiFeatures.m3u8_enabled;
      button.classList.toggle('active', button.dataset.mode === mode);
    });
    modal.querySelector('.stash-115-head h3').textContent = mode === 'm3u8' ? '抓取 M3U8 视频流' : '转存到 115';
    modal.querySelector('.stash-115-canonical').style.display = mode === 'm3u8' ? 'none' : '';
    modal.querySelector('.stash-115-summary').textContent = '正在创建任务…';
    modal.querySelector('.stash-115-error').textContent = '';
    modal.querySelector('.stash-115-items').replaceChildren();
    modal.querySelector('[data-apply]').disabled = true;
    try {
      const reqBody = {
        kind,
        id,
        mode,
        ...(extra ? { filter: extra } : {}),
        ...(confirmOpts && confirmOpts.confirm_large === true ? { confirm_large: true } : {}),
        ...(confirmOpts && confirmOpts.allow_empty_filter === true ? { allow_empty_filter: true } : {}),
      };
      const payload = await fetchJson('/api/batches', {
        method: 'POST', body: JSON.stringify(reqBody),
      });
      localStorage.setItem(storageKey(kind, id, mode), payload.job_id);
      await pollJob(payload.job_id);
    } catch (error) {
      modal.querySelector('.stash-115-summary').textContent = '未创建任务';
      modal.querySelector('.stash-115-error').textContent = error.message;
    }
  }

  async function loadCanonicalStatus() {
    const target = ensureModal().querySelector('.stash-115-canonical');
    try {
      const payload = await fetchJson('/api/canonical-status');
      const value = payload.canonical || {};
      const scope = value.source_full_complete ? '全量索引' : '部分索引';
      target.textContent = `去重（${scope}）：主条目 ${value.canonical_films || 0}｜版本 ${value.version_records || 0}`;
    } catch (_) {
      target.textContent = '';
    }
  }

  async function openJob(kind, id, forceNew = false, extra = null, mode = '115', confirmOpts = null) {
    const modal = ensureModal();
    modal.style.display = 'flex';
    modal._jobInfo = { kind, id, extra, mode, confirmOpts };
    modal.querySelectorAll('[data-mode]').forEach(button => {
      if (button.dataset.mode === 'm3u8') button.hidden = !uiFeatures.m3u8_enabled;
      button.classList.toggle('active', button.dataset.mode === mode);
    });
    loadCanonicalStatus();
    const saved = forceNew ? '' : localStorage.getItem(storageKey(kind, id, mode));
    if (saved) {
      activeJobId = saved;
      await pollJob(saved, { recreateOnMissing: true });
    } else {
      await createJob(kind, id, extra, mode, confirmOpts);
    }
  }

  async function openJobById(job) {
    if (!job || !job.id) return;
    closeActiveSettingsHelp();
    const mode = job.mode === 'm3u8' ? 'm3u8' : '115';
    const modal = ensureModal();
    modal.style.display = 'flex';
    modal._jobInfo = {
      kind: job.kind || 'scene',
      id: job.entity_id || job.id,
      extra: null,
      mode,
    };
    modal.querySelectorAll('[data-mode]').forEach(button => {
      if (button.dataset.mode === 'm3u8') button.hidden = !uiFeatures.m3u8_enabled;
      button.classList.toggle('active', button.dataset.mode === mode);
    });
    modal.querySelector('.stash-115-summary').textContent = '正在加载任务队列…';
    modal.querySelector('.stash-115-error').textContent = '';
    loadCanonicalStatus();
    await pollJob(job.id);
  }

  async function applyJob() {
    if (!activeJobId) return;
    const modal = ensureModal();
    const selections = modal._candidateSelections instanceof Map
      ? Object.fromEntries(modal._candidateSelections.entries())
      : {};
    const selectedCount = Object.keys(selections).length;
    const mode = modal._lastMode || (modal._jobInfo && modal._jobInfo.mode) || '115';
    if (mode === 'm3u8' && !window.confirm(
      `确认按当前选择抓取 ${selectedCount} 部影片各自的 1 条 M3U8 视频流并保存到 ${m3u8DisplayLabel} 吗？此模式不会自动去广告或刮削。`,
    )) return;
    modal.querySelector('[data-apply]').disabled = true;
    try {
      await fetchJson(`/api/batches/${activeJobId}/apply`, {
        method: 'POST', body: JSON.stringify({ confirm: true, selections }),
      });
      await pollJob(activeJobId);
    } catch (error) {
      modal.querySelector('.stash-115-error').textContent = error.message;
      modal.querySelector('[data-apply]').disabled = false;
    }
  }

  async function controlJob(action) {
    if (!activeJobId) return;
    if (action === 'cancel' && !window.confirm('确认取消此队列？正在提交的项目会先完成核验，未开始的项目不会提交。')) return;
    const operation = ensureModal()._lastOperation;
    const mode = ensureModal()._lastMode || '115';
    if (action === 'retry' && operation === 'apply'
        && !window.confirm(mode === 'm3u8'
          ? '仅重试失败的 M3U8 项目，成功文件不会重复下载。确认继续吗？'
          : '仅重试失败项并再次提交到 115，成功项不会重复提交。确认继续吗？')) return;
    try {
      await fetchJson(`/api/batches/${activeJobId}/${action}`, {
        method: 'POST', body: JSON.stringify(action === 'retry' && operation === 'apply' ? { confirm: true } : {}),
      });
      await pollJob(activeJobId);
    } catch (error) {
      ensureModal().querySelector('.stash-115-error').textContent = error.message;
    }
  }

  function closeFilterBatchConfirmDialog() {
    const modal = document.getElementById(confirmModalId);
    if (modal) {
      modal.style.display = 'none';
      modal._onConfirm = null;
    }
  }

  function ensureFilterBatchConfirmModal() {
    let modal = document.getElementById(confirmModalId);
    if (modal) return modal;

    modal = markOwnUi(document.createElement('div'));
    modal.id = confirmModalId;
    modal.style.display = 'none';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');

    const dialog = taskCenterElement('div', 's115-confirm-dialog');
    const head = taskCenterElement('div', 's115-confirm-head');
    const titleEl = taskCenterElement('h4', '', '确认创建解析任务');
    head.appendChild(titleEl);

    const body = taskCenterElement('div', 's115-confirm-body');
    const foot = taskCenterElement('div', 's115-confirm-foot');
    dialog.append(head, body, foot);
    modal.appendChild(dialog);
    document.body.appendChild(modal);

    modal.addEventListener('click', event => {
      if (event.target === modal) closeFilterBatchConfirmDialog();
    });
    modal._parts = { titleEl, body, foot };
    return modal;
  }

  function openFilterBatchConfirmDialog(est, onConfirm, scopeTitle = '当前筛选') {
    const modal = ensureFilterBatchConfirmModal();
    const { titleEl, body, foot } = modal._parts;
    body.replaceChildren();
    foot.replaceChildren();

    const matched = Number(est.matched_total) || 0;
    const unmarked = Number(est.unmarked_estimate ?? matched) || 0;
    const maxBatch = Number(est.max_batch_size || batchLimits.max_filter_batch_size) || 2000;
    const threshold = Number(est.confirm_threshold || batchLimits.filter_confirm_threshold) || 500;
    const summaryText = String(est.filter_summary || (est.is_empty_filter ? '⚠️ 未设置任何搜索词与筛选条件' : scopeTitle));

    const summaryBox = taskCenterElement('div', 's115-confirm-summary-box');
    const line1 = taskCenterElement('div', 's115-confirm-summary-line');
    line1.append(
      taskCenterElement('span', '', '筛选范围'),
      taskCenterElement('strong', '', est.is_empty_filter ? `⚠️ ${summaryText}` : summaryText),
    );
    const line2 = taskCenterElement('div', 's115-confirm-summary-line');
    line2.append(
      taskCenterElement('span', '', '预计匹配影片'),
      taskCenterElement('span', 's115-confirm-count', `${taskCenterNumber(matched)} 部`),
    );
    summaryBox.append(line1, line2);
    if (matched > 0 && est.count_source === 'sqlite_ro') {
      const line3 = taskCenterElement('div', 's115-confirm-summary-line');
      line3.append(
        taskCenterElement('span', '', '未标记待解析（估算）'),
        taskCenterElement('strong', '', `约 ${taskCenterNumber(unmarked)} 部`),
      );
      summaryBox.appendChild(line3);
    }
    body.appendChild(summaryBox);

    if (matched === 0) {
      modal.dataset.risk = 'blocked';
      titleEl.textContent = '当前条件未匹配到影片';
      body.appendChild(taskCenterElement('div', '', '预计匹配 0 部影片，无需创建解析队列。请调整搜索关键词或筛选条件后再试。'));
      const backBtn = taskCenterElement('button', 's115-confirm-btn is-safe-primary', '返回调整筛选条件');
      backBtn.type = 'button';
      backBtn.dataset.confirmCancel = '1';
      backBtn.addEventListener('click', closeFilterBatchConfirmDialog);
      foot.appendChild(backBtn);
      modal.style.display = 'flex';
      backBtn.autofocus = true;
      backBtn.focus();
      window.requestAnimationFrame(() => backBtn.focus());
      return;
    }

    if (est.exceeds_hard_limit || matched > maxBatch) {
      modal.dataset.risk = 'blocked';
      titleEl.textContent = '已拦截超大规模批量任务';
      body.appendChild(taskCenterElement(
        'div',
        '',
        `预计匹配 ${taskCenterNumber(matched)} 部（超过单批安全上限 ${taskCenterNumber(maxBatch)} 部）。为防止误触触发全库扫描与队列阻塞，系统已安全拦截此次请求，未写入任何任务记录。`,
      ));
      body.appendChild(taskCenterElement(
        'div',
        '',
        '建议先添加番号关键词、演员或标签筛选缩小范围；如确需放宽上限，可在「工作台 -> 系统设置 -> JHS 与任务」中调整单批上限。',
      ));
      const backBtn = taskCenterElement('button', 's115-confirm-btn is-safe-primary', '返回添加筛选条件');
      backBtn.type = 'button';
      backBtn.dataset.confirmCancel = '1';
      backBtn.addEventListener('click', closeFilterBatchConfirmDialog);
      foot.appendChild(backBtn);
      modal.style.display = 'flex';
      backBtn.autofocus = true;
      backBtn.focus();
      window.requestAnimationFrame(() => backBtn.focus());
      return;
    }

    if (est.is_empty_filter || est.requires_large_confirm || matched > threshold) {
      modal.dataset.risk = 'high';
      titleEl.textContent = est.is_empty_filter
        ? '⚠️ 空筛选全库解析二次确认'
        : '⚠️ 大批量解析任务二次确认';
      body.appendChild(taskCenterElement(
        'div',
        '',
        est.is_empty_filter
          ? `当前未设置任何搜索词或筛选条件，将扫描全库 ${taskCenterNumber(matched)} 部影片（未标记待解析约 ${taskCenterNumber(unmarked)} 部）。`
          : `预计匹配 ${taskCenterNumber(matched)} 部影片（超过二次确认阈值 ${taskCenterNumber(threshold)} 部，未标记待解析约 ${taskCenterNumber(unmarked)} 部）。`,
      ));

      const checkLabel = taskCenterElement('label', 's115-confirm-check-label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.dataset.confirmUnlock = '1';
      checkLabel.append(
        checkbox,
        taskCenterElement('span', '', `我已确认筛选范围无误，创建 ${taskCenterNumber(matched)} 部解析任务`),
      );
      body.appendChild(checkLabel);

      const cancelBtn = taskCenterElement('button', 's115-confirm-btn is-safe-primary', '取消');
      cancelBtn.type = 'button';
      cancelBtn.dataset.confirmCancel = '1';
      cancelBtn.addEventListener('click', closeFilterBatchConfirmDialog);

      const confirmBtn = taskCenterElement('button', 's115-confirm-btn is-warn-confirm', `确认创建 (${taskCenterNumber(matched)} 部)`);
      confirmBtn.type = 'button';
      confirmBtn.dataset.confirmSubmit = '1';
      confirmBtn.disabled = true;
      checkbox.addEventListener('change', () => {
        confirmBtn.disabled = !checkbox.checked;
      });
      confirmBtn.addEventListener('click', () => {
        if (!checkbox.checked) return;
        closeFilterBatchConfirmDialog();
        if (typeof onConfirm === 'function') {
          onConfirm({
            confirm_large: true,
            ...(est.is_empty_filter ? { allow_empty_filter: true } : {}),
          });
        }
      });

      foot.append(cancelBtn, confirmBtn);
      modal.style.display = 'flex';
      cancelBtn.autofocus = true;
      cancelBtn.focus();
      window.requestAnimationFrame(() => cancelBtn.focus());
      return;
    }

    // Scenario C: Normal effective filter (1 <= matched <= confirm_threshold)
    modal.dataset.risk = 'normal';
    titleEl.textContent = '确认创建筛选解析任务';
    body.appendChild(taskCenterElement(
      'div',
      '',
      `预计匹配 ${taskCenterNumber(matched)} 部影片，解析阶段仅查询磁链候选、不会直接提交 115 离线任务，并将自动跳过已标记影片。`,
    ));
    const cancelBtn = taskCenterElement('button', 's115-confirm-btn', '取消');
    cancelBtn.type = 'button';
    cancelBtn.dataset.confirmCancel = '1';
    cancelBtn.addEventListener('click', closeFilterBatchConfirmDialog);

    const startBtn = taskCenterElement('button', 's115-confirm-btn is-safe-primary', `开始解析 (${taskCenterNumber(matched)} 部)`);
    startBtn.type = 'button';
    startBtn.dataset.confirmSubmit = '1';
    startBtn.addEventListener('click', () => {
      closeFilterBatchConfirmDialog();
      if (typeof onConfirm === 'function') onConfirm({});
    });
    foot.append(cancelBtn, startBtn);
    modal.style.display = 'flex';
    startBtn.autofocus = true;
    startBtn.focus();
    window.requestAnimationFrame(() => startBtn.focus());
  }

  async function openCurrentFilterJob() {
    try {
      const filter = currentSceneFilter();
      const extra = { scene_filter: filter.makeFilter(), q: filter.searchTerm || '' };
      const id = window.location.pathname + window.location.search;
      const est = await fetchJson('/api/batches/estimate', {
        method: 'POST',
        body: JSON.stringify({ kind: 'filter', id, mode: '115', filter: extra }),
      });
      if (est.existing_job_id) {
        localStorage.setItem(storageKey('filter', id, '115'), est.existing_job_id);
        const modal = ensureModal();
        modal.style.display = 'flex';
        modal._jobInfo = { kind: 'filter', id, extra, mode: '115', confirmOpts: null };
        loadCanonicalStatus();
        await pollJob(est.existing_job_id, { recreateOnMissing: false });
        return;
      }
      openFilterBatchConfirmDialog(est, confirmOpts => {
        openJob('filter', id, true, extra, '115', confirmOpts);
      }, '当前筛选');
    } catch (error) {
      const modal = ensureModal();
      modal.style.display = 'flex';
      modal.querySelector('.stash-115-summary').textContent = '未创建任务';
      modal.querySelector('.stash-115-error').textContent = error.message;
    }
  }

  async function openCategoryBatchJob(category) {
    if (!category || !category.kind || !category.id) return;
    try {
      const est = await fetchJson('/api/batches/estimate', {
        method: 'POST',
        body: JSON.stringify({ kind: category.kind, id: category.id, mode: '115' }),
      });
      if (est.existing_job_id) {
        localStorage.setItem(storageKey(category.kind, category.id, '115'), est.existing_job_id);
        await openJob(category.kind, category.id, false, null, '115');
        return;
      }
      if (est.exceeds_hard_limit || est.requires_large_confirm || Number(est.matched_total) === 0) {
        openFilterBatchConfirmDialog(est, confirmOpts => {
          openJob(category.kind, category.id, true, null, '115', confirmOpts);
        }, `本${category.label} #${category.id}`);
        return;
      }
      await openJob(category.kind, category.id, true, null, '115');
    } catch (error) {
      const modal = ensureModal();
      modal.style.display = 'flex';
      modal.querySelector('.stash-115-summary').textContent = '未创建任务';
      modal.querySelector('.stash-115-error').textContent = error.message;
    }
  }

  async function openSelectedScenesJob() {
    const sceneIds = selectedSceneIds();
    if (!sceneIds.length) return;
    await openJob('selection', sceneIds.join(','), false, { scene_ids: sceneIds });
  }
  /* Section 04 · Top Navbar Controls & App Workbench Shell (#stash-task-center-modal) */
  function taskCenterNumber(value) {
    return (Number(value) || 0).toLocaleString('zh-CN');
  }

  function taskCenterTime(value) {
    const time = Number(value);
    if (!time) return '';
    return new Date(time * 1000).toLocaleString('zh-CN', { hour12: false });
  }

  function taskCenterPad2(num) {
    return String(Math.max(0, Math.floor(Number(num) || 0))).padStart(2, '0');
  }

  function taskCenterShortTime(value, nowSec = Date.now() / 1000) {
    const ts = Number(value);
    if (!ts) return '--:--';
    const d = new Date(ts * 1000);
    const now = new Date((Number(nowSec) || (Date.now() / 1000)) * 1000);
    const hm = `${taskCenterPad2(d.getHours())}:${taskCenterPad2(d.getMinutes())}`;
    if (
      d.getFullYear() === now.getFullYear()
      && d.getMonth() === now.getMonth()
      && d.getDate() === now.getDate()
    ) {
      return hm;
    }
    const md = `${taskCenterPad2(d.getMonth() + 1)}-${taskCenterPad2(d.getDate())}`;
    if (d.getFullYear() === now.getFullYear()) return `${md} ${hm}`;
    return `${d.getFullYear()}-${md} ${hm}`;
  }

  function taskCenterDuration(seconds) {
    const sec = Math.max(0, Math.floor(Number(seconds) || 0));
    if (sec < 60) return `${sec}秒`;
    const mins = Math.floor(sec / 60);
    if (mins < 60) return `${mins}分`;
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return remMins > 0 ? `${hours}小时${remMins}分` : `${hours}小时`;
  }

  function taskCenterCardTimeText(job, nowSec = Date.now() / 1000) {
    const now = Number(nowSec) || (Date.now() / 1000);
    const created = Number(job.created_at) || Number(job.updated_at) || 0;
    const updated = Number(job.updated_at) || created;
    if (!created) return '';
    const cShort = taskCenterShortTime(created, now);
    const uShort = taskCenterShortTime(updated, now);
    const phase = String(job.phase || '');
    if (['collecting', 'preview', 'running', 'applying', 'downloading'].includes(phase)) {
      return `创建 ${cShort} · 更新 ${uShort}（已运行 ${taskCenterDuration(Math.max(0, now - created))}）`;
    }
    if (phase === 'queued') {
      if (Math.abs(updated - created) >= 60 && cShort !== uShort) {
        return `创建 ${cShort} · 入队 ${uShort}（排队 ${taskCenterDuration(Math.max(0, now - updated))}）`;
      }
      return `创建 ${cShort} · 排队 ${taskCenterDuration(Math.max(0, now - updated))}`;
    }
    if (phase === 'ready') return `创建 ${cShort} · 就绪 ${uShort}`;
    if (phase === 'paused') return `创建 ${cShort} · 暂停 ${uShort}`;
    if (['completed', 'failed', 'cancelled'].includes(phase)) {
      if (cShort === uShort) {
        return `创建 ${cShort} · 耗时 ${taskCenterDuration(Math.max(0, updated - created))}`;
      }
      return `创建 ${cShort} · 结束 ${uShort}`;
    }
    return `创建 ${cShort} · 更新 ${uShort}`;
  }

  function taskCenterCardTimeTitle(job) {
    const created = Number(job.created_at) || 0;
    const updated = Number(job.updated_at) || created;
    const lines = [];
    if (created) lines.push(`创建时间：${taskCenterTime(created)}`);
    if (updated) lines.push(`最近更新：${taskCenterTime(updated)}`);
    return lines.join('\n');
  }

  function taskCenterJobTierGroup(job) {
    const phase = String(job.phase || '');
    if (['running', 'applying', 'downloading', 'collecting', 'preview'].includes(phase)) {
      return ['executing', '正在执行'];
    }
    if (phase === 'queued') return ['queued', '排队等待'];
    if (['ready', 'paused'].includes(phase)) return ['waiting', '待确认 · 已暂停'];
    return ['history', '已结束历史'];
  }

  function taskCenterStatus(text, tone = '') {
    const status = taskCenterElement('span', 'stash-task-center-status', text);
    if (tone) status.dataset.tone = tone;
    return status;
  }

  function taskCenterJobStatus(job) {
    return ({
      queued: ['排队中', 'waiting'], collecting: ['收集中', 'active'], preview: ['解析中', 'active'],
      ready: ['待确认', 'waiting'], running: ['执行中', 'active'], applying: ['执行中', 'active'],
      completed: ['已完成', 'success'], failed: ['失败', 'failed'], paused: ['已暂停', 'waiting'],
      cancelled: ['已取消', ''],
    })[job.phase] || [job.phase || '未知', ''];
  }

  function taskCenterJobBucket(job) {
    if (['collecting', 'preview', 'running', 'applying', 'queued'].includes(job.phase)) return 'active';
    if (['ready', 'paused'].includes(job.phase)) return 'waiting';
    if (job.phase === 'failed' || ((job.counts && job.counts.failed) || 0) > 0) return 'failed';
    return 'done';
  }

  function taskCenterPostStatus(job) {
    if (job.status === 'completed') return ['已完成', 'success'];
    if (job.status === 'failed') return ['失败', 'failed'];
    if (job.status === 'processing') return ['执行中', 'active'];
    return ['等待中', 'waiting'];
  }

  function taskCenterPostBucket(job) {
    if (job.status === 'processing') return 'active';
    if (job.status === 'failed') return 'failed';
    if (job.status === 'completed') return 'done';
    return 'waiting';
  }

  function taskCenterJobTitle(job) {
    const kinds = { scene: '单部影片', performer: '演员', studio: '厂商', tag: '标签', group: '系列', filter: '当前筛选', selection: '勾选影片' };
    const mode = job.mode === 'm3u8' ? 'M3U8' : '115';
    const action = job.operation === 'apply' ? (job.mode === 'm3u8' ? '抓取' : '转存') : '解析';
    const base = `${mode} ${action}｜${kinds[job.kind] || job.kind || '任务'}${['filter', 'selection'].includes(job.kind) ? '' : ` #${job.entity_id}`}`;
    const summary = String(job.filter_summary || '').trim();
    return summary ? `${base}（${summary}）` : base;
  }

  function taskCenterJobUrl(job) {
    const paths = { scene: 'scenes', performer: 'performers', studio: 'studios', tag: 'tags', group: 'groups' };
    return paths[job.kind] && /^\d+$/.test(String(job.entity_id)) ? `/${paths[job.kind]}/${job.entity_id}` : '';
  }

  function updatePrivacyModeUi() {
    document.querySelectorAll('.stash-privacy-mode-toggle').forEach(button => {
      button.setAttribute('aria-pressed', privacyMode ? 'true' : 'false');
      button.setAttribute('aria-label', privacyMode ? '关闭隐私模式' : '开启隐私模式');
      button.title = privacyMode ? '隐私模式已开启：点击恢复列表清晰封面' : '隐私模式已关闭：点击模糊列表封面';
    });
    document.querySelectorAll('.s115-mobile-privacy-btn').forEach(button => {
      button.setAttribute('aria-pressed', privacyMode ? 'true' : 'false');
      button.setAttribute('aria-label', privacyMode ? '关闭隐私模式' : '开启隐私模式');
      button.title = privacyMode ? '隐私模式已开启：点击恢复列表清晰封面' : '隐私模式已关闭：点击模糊列表封面';
      const wantedIcon = privacyMode ? 'eyeOff' : 'eye';
      if (button.dataset.iconState !== wantedIcon) {
        button.dataset.iconState = wantedIcon;
        button.replaceChildren(createSvgIcon(wantedIcon, 17));
      }
    });
  }

  function applyPrivacyMode(enabled, persist = true) {
    privacyMode = Boolean(enabled);
    document.documentElement.classList.toggle('stash-privacy-mode', privacyMode);
    if (persist) {
      try { window.localStorage.setItem(privacyModeStorageKey, privacyMode ? '1' : '0'); } catch (_) {}
    }
    updatePrivacyModeUi();
  }

  function createPrivacyModeSlot() {
    const slot = markOwnUi(taskCenterElement('div', `nav-utility nav-link ${privacyModeSlotClass}`));
    const button = taskCenterElement('button', 'minimal stash-privacy-mode-toggle btn btn-primary');
    button.type = 'button';
    button.appendChild(taskCenterElement('span', 'stash-privacy-mode-label', '隐私'));
    const switchTrack = taskCenterElement('span', 'stash-privacy-mode-switch');
    switchTrack.setAttribute('aria-hidden', 'true');
    button.appendChild(switchTrack);
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      applyPrivacyMode(!privacyMode);
    });
    slot.appendChild(button);
    return slot;
  }

  function installPrivacyModeToggle() {
    const sponsorLinks = Array.from(document.querySelectorAll('a.nav-utility')).filter(link =>
      String(link.getAttribute('href') || '').includes('opencollective.com/stashapp')
      || Boolean(link.querySelector('button.donate'))
    );
    const activeSlots = new Set();
    sponsorLinks.forEach(link => {
      link.classList.add(privacyModeHiddenClass);
      let slot = link.previousElementSibling;
      if (!slot || !slot.classList.contains(privacyModeSlotClass)) {
        slot = createPrivacyModeSlot();
        link.insertAdjacentElement('beforebegin', slot);
      }
      markOwnUi(slot);
      activeSlots.add(slot);
    });
    document.querySelectorAll(`.${privacyModeSlotClass}`).forEach(slot => {
      if (!activeSlots.has(slot)) slot.remove();
    });
    if (!sponsorLinks.length && !document.querySelector(`.${privacyModeSlotClass}`)) {
      const utility = document.querySelector('.navbar-buttons') || document.querySelector('.navbar-nav');
      if (utility) utility.appendChild(createPrivacyModeSlot());
    }
    updatePrivacyModeUi();
  }

  function syncTaskCenterBadges(payload) {
    const summary = (payload && payload.summary) || {};
    const magnet = (payload && payload.magnet) || {};
    const running = (summary.active_jobs || 0) + (summary.active_postprocess || 0) + (magnet.running || 0);
    const active = running + (summary.queued_jobs || 0);
    const badgeText = active > 99 ? '99+' : String(active);
    document.querySelectorAll(
      `#${taskCenterNavId} .stash-task-center-badge, [data-wb-tasks-badge], [data-mobile-wb-badge]`,
    ).forEach(b => {
      b.textContent = badgeText;
      b.hidden = !active;
      b.classList.toggle('active', active > 0);
    });
    return { running, active, summary, magnet };
  }

  function installMobileNavQuick() {
    const navButtons = document.querySelector('.top-nav .navbar-buttons');
    if (!navButtons) return;
    const toggler = navButtons.querySelector('.navbar-toggler');
    let quick = navButtons.querySelector(`:scope > .${mobileNavQuickClass}`);
    if (!quick) {
      quick = markOwnUi(taskCenterElement('div', mobileNavQuickClass));

      const privBtn = taskCenterElement('button', 's115-mobile-quick-btn s115-mobile-privacy-btn');
      privBtn.type = 'button';
      privBtn.dataset.mobilePrivacyToggle = '1';
      privBtn.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        applyPrivacyMode(!privacyMode);
      });

      const wbBtn = taskCenterElement('button', 's115-mobile-quick-btn s115-mobile-workbench-btn');
      wbBtn.type = 'button';
      wbBtn.dataset.openWorkbenchQuick = '1';
      wbBtn.title = '打开 Stash-115 工作台';
      wbBtn.setAttribute('aria-label', '打开 Stash-115 工作台');
      const badge = taskCenterElement('span', 'stash-task-center-badge', '0');
      badge.hidden = true;
      badge.dataset.mobileWbBadge = '1';
      wbBtn.append(createSvgIcon('bolt', 17), badge);
      wbBtn.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        openTaskCenter('tasks');
      });

      quick.append(privBtn, wbBtn);
    }
    markOwnUi(quick);
    if (toggler) {
      if (quick.nextElementSibling !== toggler) toggler.insertAdjacentElement('beforebegin', quick);
    } else if (quick.parentElement !== navButtons) {
      navButtons.appendChild(quick);
    }
    updatePrivacyModeUi();
    if (taskCenterPayload) syncTaskCenterBadges(taskCenterPayload);
  }

  function installPluginSettingsShortcut() {
    const isPluginsPage = window.location.pathname.startsWith('/settings')
      && (window.location.search.includes('tab=plugins') || Boolean(document.getElementById('plugins-page')));
    const existing = document.getElementById(pluginSettingsShortcutId);
    if (!isPluginsPage) {
      if (existing) existing.remove();
      return;
    }
    if (existing && existing.isConnected) return;
    const host = document.getElementById('plugins-page')
      || document.querySelector('.setting-section')
      || document.querySelector('.settings-container');
    if (!host) return;
    const bar = markOwnUi(taskCenterElement('div', ''));
    bar.id = pluginSettingsShortcutId;
    const info = taskCenterElement('div', '', 'Stash-115 工作台（115 离线转存 / 三源影院播放 / M3U8 抓取 / JHS 五态协同 / 7 组 74 项热重载配置）');
    const actions = taskCenterElement('div', 's115-shortcut-actions');
    const monBtn = taskCenterElement('button', 'btn btn-secondary', '任务总览');
    monBtn.type = 'button';
    monBtn.addEventListener('click', () => openTaskCenter('tasks'));
    const setBtn = taskCenterElement('button', 'btn btn-primary', '打开 Stash-115 系统设置');
    setBtn.type = 'button';
    setBtn.addEventListener('click', () => openTaskCenter('settings'));
    actions.append(monBtn, setBtn);
    bar.append(info, actions);
    host.insertAdjacentElement('afterbegin', bar);
  }

  function updateWorkbenchServiceStatusPill() {
    const modal = document.getElementById(taskCenterModalId);
    if (!modal) return;
    const pill = modal.querySelector('[data-wb-status-pill]');
    if (!pill) return;
    const meta = (settingsState && settingsState.meta) || {};
    const shadow = Boolean(meta.forced_shadow_mode || meta.shadow_readonly || uiFeatures.shadow_readonly);
    pill.classList.toggle('is-shadow', shadow);
    pill.textContent = shadow ? '影子只读锁定' : '服务在线';
    pill.title = shadow
      ? '当前处于影子只读保护模式：所有外部写操作已被安全拦截'
      : 'Stash-115 扩展服务运行正常，支持 1 秒热重载';
  }

  async function loadUiBootstrap(force = false) {
    if (isLoginRoute()) {
      lastSawLoginRoute = true;
      return;
    }
    if (lastSawLoginRoute) {
      lastSawLoginRoute = false;
      uiBootstrapCooldownUntil = 0;
    }
    if (uiBootstrapLoaded && !force) return;
    if (uiBootstrapPending && !force) return uiBootstrapPending;
    if (!force && Date.now() < uiBootstrapCooldownUntil) return;
    uiBootstrapPending = fetchJson('/api/ui-bootstrap')
      .then(payload => {
        if (!payload || !payload.ok) return;
        uiBootstrapLoaded = true;
        uiBootstrapCooldownUntil = 0;
        if (payload.features && typeof payload.features === 'object') {
          uiFeatures = { ...uiFeatures, ...payload.features };
        }
        if (typeof payload.allow_ui_cmd_edit === 'boolean') {
          uiFeatures.allow_ui_cmd_edit = payload.allow_ui_cmd_edit;
        }
        if (payload.shortcut_tags && typeof payload.shortcut_tags === 'object') {
          Object.keys(shortcutTagIds).forEach(tagName => {
            if (payload.shortcut_tags[tagName]) {
              shortcutTagIds[tagName] = String(payload.shortcut_tags[tagName]);
            }
          });
        }
        const labels = payload.labels || {};
        if (labels.library_tag_name) libraryBadgeTagName = String(labels.library_tag_name);
        if (labels.m3u8_display_label) m3u8DisplayLabel = String(labels.m3u8_display_label);
        if (labels.jhs_status_labels && typeof labels.jhs_status_labels === 'object') {
          jhsStatusLabels = { ...jhsStatusLabels, ...labels.jhs_status_labels };
        }
        if (payload.batch_limits && typeof payload.batch_limits === 'object') {
          batchLimits = {
            ...batchLimits,
            filter_confirm_threshold: Number(payload.batch_limits.filter_confirm_threshold) || 500,
            max_filter_batch_size: Number(payload.batch_limits.max_filter_batch_size) || 2000,
            max_selection_size: Number(payload.batch_limits.max_selection_size) || 1000,
          };
        }
        if (Object.values(shortcutTagIds).some(v => !v)) {
          resolveShortcutTagsViaGraphql();
        }
        updateWorkbenchServiceStatusPill();
        scheduleInstall();
      })
      .catch(error => {
        if (error && error.status === 401) {
          uiBootstrapCooldownUntil = Date.now() + 10 * 1000;
        } else {
          resolveShortcutTagsViaGraphql();
        }
      })
      .finally(() => {
        uiBootstrapPending = null;
      });
    return uiBootstrapPending;
  }

  function taskCenterCanControl(job, action) {
    if (action === 'pause') return ['queued', 'collecting', 'preview', 'running'].includes(job.phase);
    if (action === 'resume') return job.phase === 'paused';
    if (action === 'cancel') return !['completed', 'cancelled'].includes(job.phase);
    if (action === 'delete') return ['completed', 'failed', 'cancelled'].includes(job.phase);
    return false;
  }

  async function taskCenterDeleteJob(job, buttons) {
    const modal = ensureTaskCenterModal();
    modal.querySelector('.stash-task-center-error').textContent = '';
    buttons.forEach(button => { if (button.dataset.taskAction !== 'open-modal') button.disabled = true; });
    try {
      await fetchJson(`/api/batches/${encodeURIComponent(job.id)}/delete`, { method: 'POST', body: '{}' });
      purgeStoredJobReferences(new Set([String(job.id)]));
      if (activeJobId === job.id) {
        activeJobId = '';
        const qModal = document.getElementById(modalId);
        if (qModal) qModal.style.display = 'none';
      }
      if (taskCenterPayload && Array.isArray(taskCenterPayload.jobs)) {
        taskCenterPayload.jobs = taskCenterPayload.jobs.filter(item => item.id !== job.id);
        renderTaskCenter(taskCenterPayload);
      }
      refreshTaskCenter();
    } catch (error) {
      modal.querySelector('.stash-task-center-error').textContent = error.message;
      buttons.forEach(button => {
        if (button.dataset.taskAction !== 'open-modal') {
          button.disabled = !taskCenterCanControl(job, button.dataset.taskAction);
        }
      });
    }
  }

  async function taskCenterCleanupJobs(btn, cleanableCount) {
    if (!window.confirm(`确认一键清理 ${taskCenterNumber(cleanableCount)} 条已取消 / 失败的历史任务记录吗？（不会影响正在执行、待确认或已完成的任务）`)) {
      return;
    }
    const modal = ensureTaskCenterModal();
    modal.querySelector('.stash-task-center-error').textContent = '';
    if (btn) btn.disabled = true;
    try {
      const res = await fetchJson('/api/batches/cleanup', {
        method: 'POST',
        body: JSON.stringify({ phases: ['cancelled', 'failed'] }),
      });
      const deletedIds = new Set((res.deleted_job_ids || []).map(String));
      purgeStoredJobReferences(deletedIds);
      if (activeJobId && deletedIds.has(activeJobId)) {
        activeJobId = '';
        const qModal = document.getElementById(modalId);
        if (qModal) qModal.style.display = 'none';
      }
      await refreshTaskCenter();
    } catch (error) {
      modal.querySelector('.stash-task-center-error').textContent = error.message;
      if (btn) btn.disabled = false;
    }
  }

  async function taskCenterControlJob(job, action, buttons) {
    if (action === 'cancel' && !window.confirm('确认取消此任务？正在提交的项目会先完成核验，未开始的项目不会提交。')) return;
    const modal = ensureTaskCenterModal();
    modal.querySelector('.stash-task-center-error').textContent = '';
    buttons.forEach(button => { if (button.dataset.taskAction !== 'open-modal') button.disabled = true; });
    try {
      const payload = await fetchJson(`/api/batches/${encodeURIComponent(job.id)}/${action}`, { method: 'POST', body: '{}' });
      const updated = payload.job || {};
      if (taskCenterPayload && Array.isArray(taskCenterPayload.jobs)) {
        const index = taskCenterPayload.jobs.findIndex(item => item.id === job.id);
        if (index >= 0) {
          const current = taskCenterPayload.jobs[index];
          taskCenterPayload.jobs[index] = {
            ...current,
            phase: updated.phase || current.phase,
            error: updated.error ?? current.error,
            updated_at: updated.updated_at || current.updated_at,
            counts: updated.counts || current.counts || {},
          };
        }
        renderTaskCenter(taskCenterPayload);
      }
      scheduleTaskCenterRefresh();
    } catch (error) {
      modal.querySelector('.stash-task-center-error').textContent = error.message;
      buttons.forEach(button => {
        if (button.dataset.taskAction !== 'open-modal') {
          button.disabled = !taskCenterCanControl(job, button.dataset.taskAction);
        }
      });
    }
  }

  function updateWorkbenchHeaderTitle() {
    const modal = document.getElementById(taskCenterModalId);
    if (!modal) return;
    const titleEl = modal.querySelector('[data-wb-head-title]');
    const subEl = modal.querySelector('[data-wb-head-sub]');
    const footer = modal.querySelector('.s115-wb-footer');
    const mobSearchBtn = modal.querySelector('[data-mobile-search-toggle]');
    const q = settingsSearchQuery.trim();
    modal.dataset.activeTab = q ? 'settings' : taskCenterActiveTab;
    modal.classList.toggle('is-searching', Boolean(q));
    if (mobSearchBtn) {
      const open = Boolean(q) || modal.classList.contains('is-mobile-search-open');
      mobSearchBtn.classList.toggle('active', open);
      mobSearchBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    if (q) {
      if (titleEl) titleEl.textContent = '跨分组设置检索';
      if (subEl) subEl.textContent = `在全部 7 组 74 项配置中实时匹配“${q}”`;
      if (footer) footer.hidden = false;
      return;
    }
    if (taskCenterActiveTab === 'tasks') {
      if (titleEl) titleEl.textContent = '任务总览';
      if (subEl) subEl.textContent = '实时监控 115 离线队列、M3U8 无损抓取、磁链索引预热与自动后处理';
      if (footer) footer.hidden = true;
    } else {
      const grp = SETTINGS_GROUPS.find(g => g.key === activeSettingsGroup) || SETTINGS_GROUPS[0];
      if (titleEl) titleEl.textContent = grp.label;
      if (subEl) subEl.textContent = grp.desc;
      if (footer) footer.hidden = false;
    }
  }

  function ensureTaskCenterModal() {
    let modal = document.getElementById(taskCenterModalId);
    if (modal) return modal;

    modal = markOwnUi(document.createElement('div'));
    modal.id = taskCenterModalId;

    const dialog = taskCenterElement('div', 'stash-task-center-dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Stash-115 工作台');

    // Left Frosted Sidebar
    const sidebar = taskCenterElement('aside', 's115-wb-sidebar');
    const brand = taskCenterElement('div', 's115-wb-brand');
    const brandTitle = taskCenterElement('div', 's115-wb-brand-title');
    brandTitle.append(createSvgIcon('bolt', 16), taskCenterElement('span', '', 'Stash-115 工作台'));
    const statusPill = taskCenterElement('span', 's115-wb-status-pill', '服务在线');
    statusPill.dataset.wbStatusPill = '1';

    const mobileActions = taskCenterElement('div', 's115-wb-mobile-actions');
    const mobThemeBtn = taskCenterElement('button', 's115-wb-mobile-icon-btn');
    mobThemeBtn.type = 'button';
    mobThemeBtn.dataset.mobileThemeCycle = '1';
    mobThemeBtn.appendChild(createSvgIcon('palette', 15));

    const mobSearchBtn = taskCenterElement('button', 's115-wb-mobile-icon-btn');
    mobSearchBtn.type = 'button';
    mobSearchBtn.dataset.mobileSearchToggle = '1';
    mobSearchBtn.title = '展开 / 收起跨分组配置搜索';
    mobSearchBtn.setAttribute('aria-label', '展开或收起配置搜索');
    mobSearchBtn.setAttribute('aria-expanded', 'false');
    mobSearchBtn.appendChild(createSvgIcon('search', 15));

    const mobRefreshBtn = taskCenterElement('button', 's115-wb-mobile-icon-btn');
    mobRefreshBtn.type = 'button';
    mobRefreshBtn.dataset.mobileTaskRefresh = '1';
    mobRefreshBtn.title = '刷新当前面板';
    mobRefreshBtn.setAttribute('aria-label', '刷新');
    mobRefreshBtn.appendChild(createSvgIcon('refresh', 15));

    const mobSaveMiniBtn = taskCenterElement('button', 's115-wb-mobile-save-mini', '保存');
    mobSaveMiniBtn.type = 'button';
    mobSaveMiniBtn.dataset.mobileSaveMini = '1';
    mobSaveMiniBtn.title = '保存配置并热重载';

    const mobCloseBtn = taskCenterElement('button', 's115-wb-mobile-icon-btn');
    mobCloseBtn.type = 'button';
    mobCloseBtn.dataset.mobileTaskClose = '1';
    mobCloseBtn.title = '关闭工作台';
    mobCloseBtn.setAttribute('aria-label', '关闭工作台');
    mobCloseBtn.appendChild(createSvgIcon('close', 15));

    mobileActions.append(mobThemeBtn, mobSearchBtn, mobRefreshBtn, mobSaveMiniBtn, mobCloseBtn);
    brand.append(brandTitle, statusPill, mobileActions);

    const navScroll = taskCenterElement('div', 's115-wb-nav-scroll');

    const monSection = taskCenterElement('div', 's115-wb-nav-section');
    monSection.appendChild(taskCenterElement('div', 's115-wb-nav-heading', '监控中心'));
    const tasksNavBtn = taskCenterElement('button', 's115-wb-nav-item active');
    tasksNavBtn.type = 'button';
    tasksNavBtn.dataset.wbNav = 'tasks';
    tasksNavBtn.dataset.taskTab = 'tasks';
    const tasksNavBadge = taskCenterElement('span', 's115-wb-nav-badge', '0');
    tasksNavBadge.hidden = true;
    tasksNavBadge.dataset.wbTasksBadge = '1';
    tasksNavBtn.append(
      createSvgIcon('tasks', 15),
      taskCenterElement('span', 's115-wb-nav-label', '任务总览'),
      tasksNavBadge,
    );
    tasksNavBtn.addEventListener('click', () => navigateWorkbench('tasks'));
    monSection.appendChild(tasksNavBtn);

    const setSection = taskCenterElement('div', 's115-wb-nav-section');
    setSection.appendChild(taskCenterElement('div', 's115-wb-nav-heading', '系统设置 · 7 组'));
    SETTINGS_GROUPS.forEach(grp => {
      const btn = taskCenterElement('button', 's115-wb-nav-item');
      btn.type = 'button';
      btn.dataset.wbNav = `settings:${grp.key}`;
      btn.dataset.settingsGroupNav = grp.key;
      const dirtyDot = taskCenterElement('span', 's115-wb-dirty-dot');
      dirtyDot.hidden = true;
      dirtyDot.title = '该分组存在未保存更改';
      dirtyDot.dataset.dirtyDotFor = grp.key;
      const navLabelWrap = taskCenterElement('span', 's115-wb-nav-label');
      navLabelWrap.append(
        taskCenterElement('span', 's115-nav-lbl-full', grp.label),
        taskCenterElement('span', 's115-nav-lbl-short', grp.shortLabel || grp.label),
      );
      btn.append(
        createSvgIcon(grp.icon, 15),
        navLabelWrap,
        dirtyDot,
      );
      btn.addEventListener('click', () => navigateWorkbench('settings', grp.key));
      setSection.appendChild(btn);
    });

    navScroll.append(monSection, setSection);

    // Sidebar Footer: 1-Second Zero-Refresh 3-Theme Switcher
    const themeBox = taskCenterElement('div', 's115-wb-theme-box');
    const themeLbl = taskCenterElement('div', 's115-wb-theme-label');
    themeLbl.append(createSvgIcon('palette', 13), taskCenterElement('span', '', '界面主题'));
    const themePills = taskCenterElement('div', 's115-wb-theme-pills');
    themePills.setAttribute('role', 'group');
    themePills.setAttribute('aria-label', '切换视觉主题');
    [
      ['linear', '曜石', 'Linear Obsidian · 曜石微光工作台风（默认）'],
      ['infuse', '影院', 'Infuse Cinema · 影院琥珀毛玻璃风'],
      ['emerald', '青翠', 'Emerald Slate · 极光青翠高透风'],
    ].forEach(([key, shortName, tip]) => {
      const tBtn = taskCenterElement('button', 's115-wb-theme-btn' + (currentTheme === key ? ' active' : ''), shortName);
      tBtn.type = 'button';
      tBtn.dataset.themeChoice = key;
      tBtn.title = tip;
      tBtn.setAttribute('aria-pressed', currentTheme === key ? 'true' : 'false');
      tBtn.addEventListener('click', () => applyTheme(key, true));
      themePills.appendChild(tBtn);
    });
    themeBox.append(themeLbl, themePills);
    sidebar.append(brand, navScroll, themeBox);

    // Right Main Pane
    const main = taskCenterElement('div', 's115-wb-main');
    const head = taskCenterElement('div', 'stash-task-center-head');
    const headTitles = taskCenterElement('div', 's115-wb-head-titles');
    const h3 = taskCenterElement('h3', '', '任务总览');
    h3.dataset.wbHeadTitle = '1';
    const headSub = taskCenterElement('div', 's115-wb-head-sub', '');
    headSub.dataset.wbHeadSub = '1';
    headTitles.append(h3, headSub);

    const searchBox = taskCenterElement('div', 's115-wb-search-box');
    const searchIcon = createSvgIcon('search', 14, 's115-wb-search-icon');
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 's115-wb-search-input';
    searchInput.placeholder = '搜索 74 项配置 (名称 / 键名 / 用途)…';
    searchInput.setAttribute('aria-label', '跨分组搜索 74 项系统设置');
    const searchKbd = taskCenterElement('kbd', 's115-wb-search-kbd', '/');
    const searchClear = taskCenterElement('button', 's115-wb-search-clear', '×');
    searchClear.type = 'button';
    searchClear.hidden = true;
    searchClear.title = '清空搜索并恢复分组视图';
    searchClear.setAttribute('aria-label', '清空搜索');
    searchBox.append(searchIcon, searchInput, searchKbd, searchClear);

    const refreshBtn = taskCenterElement('button', 's115-wb-head-btn');
    refreshBtn.type = 'button';
    refreshBtn.dataset.taskRefresh = '1';
    refreshBtn.append(createSvgIcon('refresh', 13), taskCenterElement('span', '', '刷新'));

    const closeBtn = taskCenterElement('button', 's115-wb-head-btn');
    closeBtn.type = 'button';
    closeBtn.dataset.taskClose = '1';
    closeBtn.append(createSvgIcon('close', 13), taskCenterElement('span', '', '关闭'));

    head.append(headTitles, searchBox, refreshBtn, closeBtn);

    const body = taskCenterElement('div', 'stash-task-center-body');
    const errDiv = taskCenterElement('div', 'stash-task-center-error');
    const tasksPanel = taskCenterElement('div', 'stash-task-center-content');
    tasksPanel.dataset.tabPanel = 'tasks';
    const settingsPanel = taskCenterElement('div', 'stash-task-center-settings');
    settingsPanel.dataset.tabPanel = 'settings';
    settingsPanel.hidden = true;
    body.append(errDiv, tasksPanel, settingsPanel);

    // Sticky Frosted Action Footer
    const footer = taskCenterElement('footer', 's115-wb-footer');
    footer.hidden = true;
    const dirtyStatus = taskCenterElement('div', 's115-wb-dirty-status');
    dirtyStatus.append(
      taskCenterElement('span', 's115-dirty-full', '✓ 所有配置已同步（保存后 1 秒内热重载生效）'),
      taskCenterElement('span', 's115-dirty-short', '✓ 已同步'),
    );
    dirtyStatus.dataset.saveFeedback = '1';
    const footerActions = taskCenterElement('div', 's115-wb-footer-actions');
    const resetBtn = taskCenterElement('button', 'stash-settings-btn', '重置更改');
    resetBtn.type = 'button';
    resetBtn.dataset.settingsReset = '1';
    resetBtn.disabled = true;
    const saveBtn = taskCenterElement('button', 'stash-settings-btn primary', '保存配置并热重载');
    saveBtn.type = 'button';
    saveBtn.dataset.settingsSave = '1';
    footerActions.append(resetBtn, saveBtn);
    footer.append(dirtyStatus, footerActions);

    main.append(head, body, footer);
    dialog.append(sidebar, main);
    modal.appendChild(dialog);
    document.body.appendChild(modal);

    // Wire Search Input
    const handleSearchInput = () => {
      closeActiveSettingsHelp();
      const raw = searchInput.value || '';
      const trimmed = raw.trim();
      searchClear.hidden = !raw.length;
      searchKbd.hidden = raw.length > 0;
      if (trimmed && taskCenterActiveTab !== 'settings') {
        settingsTabBeforeSearch = 'tasks';
        taskCenterActiveTab = 'settings';
        tasksPanel.hidden = true;
        settingsPanel.hidden = false;
        loadAndRenderSettings(!settingsState);
      } else if (!trimmed && settingsTabBeforeSearch === 'tasks') {
        settingsTabBeforeSearch = '';
        settingsSearchQuery = '';
        navigateWorkbench('tasks');
        return;
      }
      settingsSearchQuery = trimmed;
      updateWorkbenchNavHighlight();
      updateWorkbenchHeaderTitle();
      syncSettingsVisibility(settingsPanel);
    };
    searchInput.addEventListener('input', handleSearchInput);
    searchClear.addEventListener('click', () => {
      searchInput.value = '';
      handleSearchInput();
      searchInput.focus();
    });

    // Wire Footer Reset & Save
    resetBtn.addEventListener('click', () => {
      if (!settingsState) return;
      settingsSaveFeedbackText = '已放弃未保存修改，恢复至当前生效配置';
      renderSettingsPanel(settingsPanel, settingsState);
    });
    saveBtn.addEventListener('click', () => saveWorkbenchSettings(settingsPanel, saveBtn, dirtyStatus));

    closeBtn.addEventListener('click', closeTaskCenter);
    const triggerWorkbenchRefresh = () => {
      if (taskCenterActiveTab === 'settings') loadAndRenderSettings(true);
      else refreshTaskCenter();
    };
    refreshBtn.addEventListener('click', triggerWorkbenchRefresh);

    mobThemeBtn.addEventListener('click', () => {
      const idx = VALID_THEMES.indexOf(currentTheme);
      const nextTheme = VALID_THEMES[(idx + 1) % VALID_THEMES.length];
      applyTheme(nextTheme, true);
    });
    mobSearchBtn.addEventListener('click', () => {
      const isOpen = modal.classList.contains('is-mobile-search-open') || Boolean(settingsSearchQuery.trim());
      if (isOpen) {
        modal.classList.remove('is-mobile-search-open');
        if (searchInput.value) {
          searchInput.value = '';
          handleSearchInput();
        }
        updateWorkbenchHeaderTitle();
      } else {
        modal.classList.add('is-mobile-search-open');
        updateWorkbenchHeaderTitle();
        searchInput.focus();
      }
    });
    mobRefreshBtn.addEventListener('click', triggerWorkbenchRefresh);
    mobSaveMiniBtn.addEventListener('click', () => saveWorkbenchSettings(settingsPanel, saveBtn, dirtyStatus));
    mobCloseBtn.addEventListener('click', closeTaskCenter);

    // Mobile Soft-Keyboard Guard (focusin / focusout + visualViewport shrink detection)
    let maxMobileViewportH = 0;
    let keyboardBlurTimer = 0;
    const isTextEditable = el => el instanceof HTMLElement
      && el.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select')
      && modal.contains(el);
    const syncWorkbenchKeyboardState = focusedTarget => {
      if (!taskCenterOpen || window.innerWidth > 768) {
        modal.classList.remove('is-keyboard-open');
        dialog.style.height = '';
        return;
      }
      const vvH = window.visualViewport ? window.visualViewport.height : window.innerHeight;
      if (vvH > maxMobileViewportH && window.innerHeight >= window.innerWidth) {
        maxMobileViewportH = vvH;
      }
      const activeEl = focusedTarget || document.activeElement;
      const hasEditableFocus = isTextEditable(activeEl);
      const shrunkForKeyboard = vvH <= 500 || (maxMobileViewportH > 0 && maxMobileViewportH - vvH >= 110);
      const kbOpen = hasEditableFocus && shrunkForKeyboard;
      modal.classList.toggle('is-keyboard-open', kbOpen);
      if (window.visualViewport && kbOpen) {
        dialog.style.height = `${Math.round(vvH)}px`;
      } else {
        dialog.style.height = '';
      }
      if (kbOpen && activeEl instanceof HTMLElement && body.contains(activeEl)) {
        try { activeEl.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (_) {
          activeEl.scrollIntoView({ block: 'center' });
        }
        window.requestAnimationFrame(() => {
          if (document.activeElement === activeEl && body.contains(activeEl)) {
            activeEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
          }
        });
      }
    };
    modal.addEventListener('focusin', event => {
      if (keyboardBlurTimer) {
        window.clearTimeout(keyboardBlurTimer);
        keyboardBlurTimer = 0;
      }
      if (isTextEditable(event.target)) syncWorkbenchKeyboardState(event.target);
    });
    modal.addEventListener('focusout', () => {
      if (keyboardBlurTimer) window.clearTimeout(keyboardBlurTimer);
      keyboardBlurTimer = window.setTimeout(() => {
        keyboardBlurTimer = 0;
        syncWorkbenchKeyboardState(null);
      }, 100);
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', () => syncWorkbenchKeyboardState(null), { passive: true });
    }
    window.addEventListener('resize', () => {
      if (window.innerWidth > 768) maxMobileViewportH = 0;
      syncWorkbenchKeyboardState(null);
    }, { passive: true });

    modal.addEventListener('click', event => {
      if (event.target !== modal) return;
      if (backdropDismissedPopoverAt && Date.now() - backdropDismissedPopoverAt < 400) {
        backdropDismissedPopoverAt = 0;
        return;
      }
      closeTaskCenter();
    });

    document.addEventListener('keydown', event => {
      const queueModal = document.getElementById(modalId);
      const queueModalOpen = Boolean(queueModal && queueModal.style.display !== 'none');
      const playerOpen = Boolean(document.getElementById(av123OverlayId));
      if (playerOpen) return;

      if (event.key === 'Escape') {
        const confirmModal = document.getElementById(confirmModalId);
        if (confirmModal && confirmModal.style.display !== 'none') {
          event.preventDefault();
          event.stopPropagation();
          closeFilterBatchConfirmDialog();
          return;
        }
        if (queueModalOpen) {
          event.preventDefault();
          event.stopPropagation();
          queueModal.style.display = 'none';
          return;
        }
        if (!taskCenterOpen) return;
        if (activeSettingsHelp) {
          event.preventDefault();
          event.stopPropagation();
          const triggerBtn = activeSettingsHelp.btn;
          closeActiveSettingsHelp();
          if (triggerBtn && triggerBtn.isConnected) triggerBtn.focus();
          return;
        }
        if (document.activeElement === searchInput && searchInput.value) {
          event.preventDefault();
          event.stopPropagation();
          searchInput.value = '';
          handleSearchInput();
          return;
        }
        closeTaskCenter();
        return;
      }

      if (!taskCenterOpen || queueModalOpen) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInput.focus();
        searchInput.select();
        return;
      }
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const tgt = event.target;
        const inEditable = tgt instanceof Element && Boolean(tgt.closest('input, textarea, select, [contenteditable="true"]'));
        if (!inEditable) {
          event.preventDefault();
          searchInput.focus();
        }
      }
    }, true);

    modal.addEventListener('pointerdown', event => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest('[data-mobile-save-mini]')) return;
      if (modal.classList.contains('is-keyboard-open') && !isTextEditable(event.target)) {
        modal.classList.remove('is-keyboard-open');
        dialog.style.height = '';
      }
    }, true);
    updateWorkbenchServiceStatusPill();
    updateThemeSwitcherUi();
    updateWorkbenchHeaderTitle();
    return modal;
  }

  function updateWorkbenchNavHighlight() {
    const modal = document.getElementById(taskCenterModalId);
    if (!modal) return;
    const searching = Boolean(settingsSearchQuery.trim());
    modal.querySelectorAll('[data-wb-nav]').forEach(btn => {
      const target = btn.dataset.wbNav;
      let active = false;
      if (!searching) {
        if (taskCenterActiveTab === 'tasks' && target === 'tasks') active = true;
        if (taskCenterActiveTab === 'settings' && target === `settings:${activeSettingsGroup}`) active = true;
      }
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-current', active ? 'page' : 'false');
    });
  }

  function navigateWorkbench(tabName, groupKey = '') {
    closeActiveSettingsHelp();
    const modal = ensureTaskCenterModal();
    const searchInput = modal.querySelector('.s115-wb-search-input');
    const searchClear = modal.querySelector('.s115-wb-search-clear');
    const searchKbd = modal.querySelector('.s115-wb-search-kbd');
    if (searchInput && searchInput.value) {
      searchInput.value = '';
      if (searchClear) searchClear.hidden = true;
      if (searchKbd) searchKbd.hidden = false;
    }
    settingsSearchQuery = '';
    settingsTabBeforeSearch = '';

    taskCenterActiveTab = tabName === 'settings' ? 'settings' : 'tasks';
    if (groupKey && SETTINGS_GROUPS.some(g => g.key === groupKey)) {
      activeSettingsGroup = groupKey;
    }
    modal.querySelector('.stash-task-center-error').textContent = '';

    const tasksPanel = modal.querySelector('[data-tab-panel="tasks"]');
    const settingsPanel = modal.querySelector('[data-tab-panel="settings"]');
    if (tasksPanel) tasksPanel.hidden = taskCenterActiveTab !== 'tasks';
    if (settingsPanel) settingsPanel.hidden = taskCenterActiveTab !== 'settings';

    updateWorkbenchNavHighlight();
    updateWorkbenchHeaderTitle();

    const scrollBody = modal.querySelector('.stash-task-center-body');
    if (scrollBody) scrollBody.scrollTop = 0;

    if (taskCenterActiveTab === 'settings') {
      if (settingsState && settingsPanel.querySelector('.stash-settings-wrap')) {
        syncSettingsVisibility(settingsPanel);
      } else {
        loadAndRenderSettings(!settingsState);
      }
    } else if (taskCenterPayload) {
      renderTaskCenter(taskCenterPayload);
    } else {
      refreshTaskCenter();
    }
  }

  function switchTaskCenterTab(tabName) {
    navigateWorkbench(tabName, activeSettingsGroup);
  }

  function closeTaskCenter() {
    closeActiveSettingsHelp();
    taskCenterOpen = false;
    const modal = document.getElementById(taskCenterModalId);
    if (modal) {
      modal.classList.remove('is-keyboard-open', 'is-mobile-search-open');
      const dialog = modal.querySelector('.stash-task-center-dialog');
      if (dialog) dialog.style.height = '';
      modal.style.display = 'none';
    }
  }

  function openTaskCenter(initialTab = 'tasks', groupKey = '') {
    taskCenterOpen = true;
    const modal = ensureTaskCenterModal();
    modal.style.display = 'flex';
    modal.querySelector('.stash-task-center-error').textContent = '';
    navigateWorkbench(initialTab, groupKey);
    if (taskCenterActiveTab === 'tasks') {
      if (taskCenterPayload) renderTaskCenter(taskCenterPayload);
      else modal.querySelector('.stash-task-center-content').textContent = '正在读取任务状态…';
      refreshTaskCenter();
    }
  }

  function renderTaskCenter(payload) {
    const { running, summary, magnet } = syncTaskCenterBadges(payload);
    if (!taskCenterOpen) return;

    const content = ensureTaskCenterModal().querySelector('.stash-task-center-content');
    content.replaceChildren();

    // 1. 4 Modern KPI Cards
    const cards = taskCenterElement('div', 'stash-task-center-summary');
    [
      ['active', '执行中', running, `队列 ${summary.active_jobs || 0} · 后处理 ${summary.active_postprocess || 0} · 磁链 ${magnet.running || 0}`],
      ['waiting', '等待处理', (summary.waiting_postprocess || 0) + (summary.queued_jobs || 0), `排队 ${summary.queued_jobs || 0} · 冷却等待 ${summary.waiting_postprocess || 0}`],
      ['ready', '待确认 · 暂停', summary.waiting_jobs || 0, '可点击下方「查看队列 / 选片」提交'],
      ['failed', '最近异常', (summary.failed_jobs || 0) + (summary.failed_postprocess || 0) + (magnet.failed || 0), `队列 ${summary.failed_jobs || 0} · 后处理 ${summary.failed_postprocess || 0} · 索引 ${magnet.failed || 0}`],
    ].forEach(([kpiKey, label, value, sub]) => {
      const card = taskCenterElement('div', 'stash-task-center-card');
      card.dataset.kpi = kpiKey;
      card.append(
        taskCenterElement('span', '', label),
        taskCenterElement('strong', '', taskCenterNumber(value)),
        taskCenterElement('small', '', sub),
      );
      cards.appendChild(card);
    });
    content.appendChild(cards);

    // 2. Magnet Index Progress Pod
    const magnetPod = taskCenterElement('section', 's115-magnet-pod');
    const percent = Math.max(0, Math.min(100, Number(magnet.progress) || 0));
    const podHead = taskCenterElement('div', 's115-magnet-pod-head');
    podHead.append(
      taskCenterElement('h4', '', '磁链全量索引进度舱'),
      taskCenterElement('span', 's115-magnet-pct', `${percent.toFixed(2)}%（${taskCenterNumber(magnet.completed_codes)} / ${taskCenterNumber(magnet.total_codes)}）`),
    );
    magnetPod.appendChild(podHead);

    const progress = taskCenterElement('div', 'stash-task-center-progress');
    const progressFill = document.createElement('div');
    progressFill.style.width = `${percent}%`;
    progress.appendChild(progressFill);
    magnetPod.appendChild(progress);

    const sources = magnet.sources || {};
    const pills = taskCenterElement('div', 's115-magnet-pills');
    [
      `已收录番号 ${taskCenterNumber(magnet.indexed_codes)}（${taskCenterNumber(magnet.magnets)} 条磁链）`,
      `Sukebei ${taskCenterNumber(sources.sukebei)}`,
      `U9A9 ${taskCenterNumber(sources.u9a9)}`,
      `排队 ${taskCenterNumber(magnet.queued)} · 抓取中 ${taskCenterNumber(magnet.running)}`,
      `无磁链 ${taskCenterNumber(magnet.no_magnet)}`,
    ].forEach(txt => pills.appendChild(taskCenterElement('span', 's115-magnet-pill', txt)));
    if (magnet.current && magnet.current.code) {
      pills.appendChild(taskCenterElement('span', 's115-magnet-pill', `正在抓取：${magnet.current.code}（第 ${taskCenterNumber(magnet.current.attempts)} 次）`));
    }
    magnetPod.appendChild(pills);

    const recentErrors = magnet.recent_errors || [];
    if (recentErrors.length || magnet.total_error) {
      const errDrawer = document.createElement('details');
      errDrawer.className = 's115-magnet-errors';
      errDrawer.appendChild(taskCenterElement('summary', '', `查看最近磁链源异常明细（${recentErrors.length + (magnet.total_error ? 1 : 0)} 条）`));
      recentErrors.slice(0, 5).forEach(err => {
        errDrawer.appendChild(taskCenterElement('div', 'stash-task-center-error', `${err.code || ''}：${err.error || ''}`));
      });
      if (magnet.total_error) {
        errDrawer.appendChild(taskCenterElement('div', 'stash-task-center-error', magnet.total_error));
      }
      magnetPod.appendChild(errDrawer);
    }
    content.appendChild(magnetPod);

    // 3. Dual Segmented Filter Toolbar
    const allJobs = payload.jobs || [];
    const allPost = payload.postprocess || [];
    const toolbar = taskCenterElement('div', 's115-monitor-toolbar');

    const streamSeg = taskCenterElement('div', 's115-seg-group');
    streamSeg.setAttribute('role', 'tablist');
    [
      ['batches', `115 & M3U8 任务 (${allJobs.length})`],
      ['postprocess', `自动后处理 (${allPost.length})`],
    ].forEach(([key, label]) => {
      const b = taskCenterElement('button', 's115-seg-btn' + (taskMonitorStreamFilter === key ? ' active' : ''), label);
      b.type = 'button';
      b.dataset.monitorStream = key;
      b.addEventListener('click', () => {
        taskMonitorStreamFilter = key;
        renderTaskCenter(payload);
      });
      streamSeg.appendChild(b);
    });

    const sourceList = taskMonitorStreamFilter === 'postprocess' ? allPost : allJobs;
    const bucketOf = item => (taskMonitorStreamFilter === 'postprocess' ? taskCenterPostBucket(item) : taskCenterJobBucket(item));
    const bucketCounts = { all: sourceList.length, active: 0, waiting: 0, failed: 0 };
    sourceList.forEach(item => {
      const bk = bucketOf(item);
      if (bucketCounts[bk] !== undefined) bucketCounts[bk] += 1;
    });

    const statusSeg = taskCenterElement('div', 's115-seg-group');
    statusSeg.setAttribute('role', 'group');
    [
      ['all', `全部 ${bucketCounts.all}`],
      ['active', `进行中 ${bucketCounts.active}`],
      ['waiting', `待确认 ${bucketCounts.waiting}`],
      ['failed', `失败 ${bucketCounts.failed}`],
    ].forEach(([key, label]) => {
      const b = taskCenterElement('button', 's115-seg-btn' + (taskMonitorStatusFilter === key ? ' active' : ''), label);
      b.type = 'button';
      b.dataset.monitorStatus = key;
      b.addEventListener('click', () => {
        taskMonitorStatusFilter = key;
        renderTaskCenter(payload);
      });
      statusSeg.appendChild(b);
    });

    const toolbarRight = taskCenterElement('div', 's115-monitor-toolbar-right');
    toolbarRight.appendChild(statusSeg);
    if (taskMonitorStreamFilter === 'batches') {
      const cleanableCount = allJobs.filter(j => ['cancelled', 'failed'].includes(j.phase)).length;
      if (cleanableCount > 0) {
        const cleanupBtn = taskCenterElement(
          'button',
          's115-cleanup-btn',
          `清理已取消/失败 (${taskCenterNumber(cleanableCount)})`,
        );
        cleanupBtn.type = 'button';
        cleanupBtn.dataset.monitorCleanup = '1';
        cleanupBtn.title = '一键移除所有已取消与失败的旧任务记录（保留已完成历史）';
        cleanupBtn.addEventListener('click', () => taskCenterCleanupJobs(cleanupBtn, cleanableCount));
        toolbarRight.appendChild(cleanupBtn);
      }
    }

    toolbar.append(streamSeg, toolbarRight);
    content.appendChild(toolbar);

    // 4. Filtered Task Stream List
    const listWrap = taskCenterElement('section', 'stash-task-center-section');
    const filtered = sourceList.filter(item => taskMonitorStatusFilter === 'all' || bucketOf(item) === taskMonitorStatusFilter);
    const nowSec = Number(payload.generated_at) || (Date.now() / 1000);

    if (!filtered.length) {
      listWrap.appendChild(taskCenterElement('div', 'stash-task-center-empty', '当前筛选条件下暂无任务记录'));
    } else if (taskMonitorStreamFilter === 'batches') {
      let lastTierKey = '';
      filtered.slice(0, 30).forEach(job => {
        if (taskMonitorStatusFilter === 'all') {
          const [tierKey, tierLabel] = taskCenterJobTierGroup(job);
          if (tierKey !== lastTierKey) {
            lastTierKey = tierKey;
            const divider = taskCenterElement('div', 's115-task-group-divider');
            divider.appendChild(taskCenterElement('span', '', tierLabel));
            listWrap.appendChild(divider);
          }
        }
        const row = taskCenterElement('div', 'stash-task-center-row');
        const head = taskCenterElement('div', 'stash-task-center-row-head');
        const [status, tone] = taskCenterJobStatus(job);
        head.appendChild(taskCenterStatus(status, tone));
        if (job.fast_lane || job.kind === 'scene') {
          const fastBadge = taskCenterElement('span', 's115-fast-lane-badge', '⚡ 快车道');
          fastBadge.title = '单片独立快车道队列：不受大批量解析阻塞，优先调度执行';
          head.appendChild(fastBadge);
        }
        const url = taskCenterJobUrl(job);
        if (url) {
          const link = taskCenterElement('a', '', taskCenterJobTitle(job));
          link.href = url;
          head.appendChild(link);
        } else {
          head.appendChild(taskCenterElement('strong', '', taskCenterJobTitle(job)));
        }
        const timeEl = taskCenterElement('span', 'stash-task-center-time', taskCenterCardTimeText(job, nowSec));
        timeEl.title = taskCenterCardTimeTitle(job);
        head.appendChild(timeEl);

        const actions = taskCenterElement('div', 'stash-task-center-actions');
        const openModalBtn = taskCenterElement('button', 'stash-task-center-action is-queue-open', '查看队列 / 选片');
        openModalBtn.type = 'button';
        openModalBtn.dataset.taskAction = 'open-modal';
        openModalBtn.dataset.jobId = String(job.id || '');
        openModalBtn.title = '打开候选预览与选片确认弹窗';
        openModalBtn.addEventListener('click', event => {
          event.preventDefault();
          openJobById(job);
        });
        actions.appendChild(openModalBtn);

        [
          ['pause', '暂停', '暂停当前任务'],
          ['resume', '继续', '继续已暂停的任务'],
          ['cancel', '取消', '取消当前任务'],
        ].forEach(([action, label, title]) => {
          const button = taskCenterElement('button', 'stash-task-center-action', label);
          button.type = 'button';
          button.dataset.taskAction = action;
          button.title = title;
          button.disabled = !taskCenterCanControl(job, action);
          button.addEventListener('click', event => {
            event.preventDefault();
            taskCenterControlJob(job, action, Array.from(actions.querySelectorAll('button')));
          });
          actions.appendChild(button);
        });
        if (taskCenterCanControl(job, 'delete')) {
          const delBtn = taskCenterElement('button', 'stash-task-center-action', '移除');
          delBtn.type = 'button';
          delBtn.dataset.taskAction = 'delete';
          delBtn.title = '从任务列表中移除此已结束记录';
          delBtn.addEventListener('click', event => {
            event.preventDefault();
            taskCenterDeleteJob(job, Array.from(actions.querySelectorAll('button')));
          });
          actions.appendChild(delBtn);
        }
        head.appendChild(actions);
        row.appendChild(head);

        const counts = job.counts || {};
        const countText = [`进度 ${taskCenterNumber(job.processed)} / ${taskCenterNumber(job.total)}`];
        if (counts.ready) countText.push(`待确认 ${taskCenterNumber(counts.ready)}`);
        if (counts.index_pending) countText.push(`等待索引 ${taskCenterNumber(counts.index_pending)}`);
        if (counts.success) countText.push(`成功 ${taskCenterNumber(counts.success)}`);
        if (counts.failed) countText.push(`失败 ${taskCenterNumber(counts.failed)}`);
        row.appendChild(taskCenterElement('div', 'stash-task-center-meta', countText.join('｜')));
        if (job.error) row.appendChild(taskCenterElement('div', 'stash-task-center-error', job.error));
        listWrap.appendChild(row);
      });
    } else {
      filtered.slice(0, 30).forEach(job => {
        const row = taskCenterElement('div', 'stash-task-center-row');
        const head = taskCenterElement('div', 'stash-task-center-row-head');
        const [status, tone] = taskCenterPostStatus(job);
        head.appendChild(taskCenterStatus(status, tone));
        const title = `${job.code || '未识别番号'}｜${job.title || job.selected_name || '后处理'}`;
        if (/^\d+$/.test(String(job.scene_id))) {
          const link = taskCenterElement('a', '', title);
          link.href = `/scenes/${job.scene_id}`;
          head.appendChild(link);
        } else {
          head.appendChild(taskCenterElement('strong', '', title));
        }
        const ppCreated = Number(job.created_at) || Number(job.updated_at) || 0;
        const ppUpdated = Number(job.updated_at) || ppCreated;
        const ppTimeText = ppCreated
          ? `创建 ${taskCenterShortTime(ppCreated, nowSec)} · 更新 ${taskCenterShortTime(ppUpdated, nowSec)}`
          : taskCenterTime(job.updated_at);
        const ppTimeEl = taskCenterElement('span', 'stash-task-center-time', ppTimeText);
        ppTimeEl.title = taskCenterCardTimeTitle(job);
        head.appendChild(ppTimeEl);
        row.appendChild(head);
        row.appendChild(taskCenterElement(
          'div',
          'stash-task-center-meta',
          `${job.processing_kind || ''}｜${job.phase || job.status || ''}${job.selected_name ? `｜${job.selected_name}` : ''}`,
        ));
        if (job.error) row.appendChild(taskCenterElement('div', 'stash-task-center-error', job.error));
        listWrap.appendChild(row);
      });
    }
    content.appendChild(listWrap);
    content.appendChild(taskCenterElement('div', 'stash-task-center-meta', `数据更新于 ${taskCenterTime(payload.generated_at)}`));
  }

  function scheduleTaskCenterRefresh() {
    if (taskCenterTimer) window.clearTimeout(taskCenterTimer);
    const delay = taskCenterOpen ? 5000 : (document.hidden ? 60000 : 30000);
    taskCenterTimer = window.setTimeout(refreshTaskCenter, delay);
  }

  async function refreshTaskCenter() {
    if (taskCenterPending) return;
    if (isLoginRoute()) {
      scheduleTaskCenterRefresh();
      return;
    }
    if (taskCenterTimer) window.clearTimeout(taskCenterTimer);
    taskCenterPending = true;
    try {
      const payload = await fetchJson('/api/tasks');
      taskCenterPayload = payload;
      const modal = document.getElementById(taskCenterModalId);
      if (modal) modal.querySelector('.stash-task-center-error').textContent = '';
      renderTaskCenter(payload);
    } catch (error) {
      const modal = document.getElementById(taskCenterModalId);
      if (modal && taskCenterOpen) modal.querySelector('.stash-task-center-error').textContent = error.message;
    } finally {
      taskCenterPending = false;
      scheduleTaskCenterRefresh();
    }
  }

  function installTaskCenter() {
    let item = document.getElementById(taskCenterNavId);
    if (!item) {
      const nav = document.querySelector('.navbar-nav');
      if (!nav) return;
      const nativeItem = nav.querySelector(':scope > .nav-link');
      const nativeButton = nativeItem ? nativeItem.querySelector('a') : null;
      item = markOwnUi(document.createElement('div'));
      item.id = taskCenterNavId;
      item.className = nativeItem ? nativeItem.className : 'col-4 col-sm-3 col-md-2 col-lg-auto nav-link';
      item.dataset.rbEventKey = 'stash-task-center';

      const button = document.createElement('a');
      button.href = '#';
      button.dataset.openWorkbench = '1';
      button.className = nativeButton ? nativeButton.className : 'minimal p-4 p-xl-2 d-flex d-xl-inline-block flex-column justify-content-between align-items-center btn btn-primary';
      button.setAttribute('role', 'button');
      button.title = '打开 Stash-115 工作台（任务总览与 7 组系统设置）';
      const icon = createSvgIcon('tasks', 15, 'svg-inline--fa fa-icon nav-menu-icon d-block d-xl-inline mb-2 mb-xl-0');
      const badge = taskCenterElement('span', 'stash-task-center-badge', '0');
      badge.hidden = true;
      button.append(icon, taskCenterElement('span', '', '任务中心'), badge);
      button.addEventListener('click', event => {
        event.preventDefault();
        openTaskCenter('tasks');
      });

      const gearBtn = taskCenterElement('button', 's115-nav-settings-trigger');
      gearBtn.type = 'button';
      gearBtn.dataset.openSettings = '1';
      gearBtn.title = '直达 Stash-115 系统设置';
      gearBtn.setAttribute('aria-label', '直达 Stash-115 系统设置');
      gearBtn.appendChild(createSvgIcon('gear', 15));
      gearBtn.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        openTaskCenter('settings');
      });

      item.append(button, gearBtn);
      nav.appendChild(item);
    }
    if (!taskCenterStarted) {
      taskCenterStarted = true;
      refreshTaskCenter();
    }
  }
  /* Section 05 · 58-Item Help Popovers, 6-Page Progressive Settings, Dirty State & Observer */
  const SETTINGS_HELP_DOCS = {
    // === 1. CloudDrive2 连接设置（8 项）===
    'cd2.enabled': {
      purpose: '总开关，控制是否启用通过 CloudDrive2 向 115 网盘提交磁力链接离线下载任务。',
      fillGuide: '• 勾选（开启）：需要使用「转存到 115」单部或批量磁力离线投递功能时勾选。\n• 不勾选（关闭）：新机器尚未安装 CloudDrive2 或暂时只想把 Stash 当作纯影视资料库浏览、在线播放（123av / MissAV / 欧美）、抓取 M3U8 视频流时，取消勾选即可独立运行。',
      defaultWay: '默认勾选（开启）。关闭后点击「转存到 115」提交时会安全拦截并提示模块已禁用，不会报错崩溃。',
      caution: '关闭此开关不会影响已有的在库角标展示、JHS 状态同步和在线播放功能。',
      antiRisk: false,
    },
    'cd2.grpc_addr': {
      purpose: '告诉 stash-115 容器通过哪个网络地址和端口去连接你的 CloudDrive2 服务（使用 gRPC 高速接口通信，默认端口为 19798）。',
      fillGuide: '格式为「主机名或IP:端口」，注意前面不要加 http:// 或 https:// 前缀（跨机请替换为运行 CD2 机器的局域网 IP）：',
      examples: [
        { tag: '同机宿主机 CD2', code: 'host.docker.internal:19798' },
        { tag: '同机内置容器 CD2', code: 'clouddrive2:19798' },
        { tag: '跨机局域网 CD2', code: '192.168.1.100:19798' },
      ],
      defaultWay: '端口号可在 CloudDrive2 启动参数或 Web 界面端口配置中查看（官方默认 19798）。留空时自动回退为 host.docker.internal:19798。',
      caution: '千万不要加 http:// 前缀（正确：192.168.1.100:19798，错误：http://192.168.1.100:19798）。跨机连接时请确保目标机器防火墙已放行 19798/tcp 端口。填完后可点击本组下方「测试 CD2 连接并探测云盘根路径」按钮一键验证。',
      antiRisk: false,
    },
    'cd2.auth_mode': {
      purpose: '选择 stash-115 登录认证 CloudDrive2 接口的方式。',
      fillGuide: '• API Token（推荐，值 api_token）：新部署首选！只需在下方填一次 CD2 API Token，长期有效、不暴露主账号密码，同机与跨机均完美支持。\n• 账号 + 密码（值 password）：适合未开启 API Token 功能的旧版 CD2，需填写下方「CD2 用户名」和「CD2 密码」，程序会自动获取令牌并无感续期。\n• 同机旧版 SQLite 只读兼容（值 sqlite_legacy）：仅限 CD2 与本服务同宿主机且已只读挂载 CD2 配置目录时迁移过渡使用，跨机不可用。',
      defaultWay: '默认选中「API Token（推荐，跨容器/跨主机通用）」。',
      caution: '选定哪种认证方式，就只需填写下方对应的那一项凭证（例如选了 API Token，下方的「CD2 用户名 / 密码 / 旧版 SQLite 路径」全部留空或保持默认即可）。',
      antiRisk: false,
    },
    'cd2.api_token': {
      purpose: '当「CD2 认证方式」选为 API Token 时使用的专属访问令牌，用于授权提交 115 离线任务和单层读取顶层云盘挂载名。',
      fillGuide: '• 首次配置或更换令牌：直接粘贴完整的纯 Token 字符串（前后不要带空格或 Bearer 前缀）。\n• 后续改其他设置时：保持输入框留空即可（标题旁绿色「已配置 ******」代表后端已安全保存，留空不会覆盖原令牌）。\n• 彻底删除已存令牌：勾选右侧的「清空」复选框并点击底部保存。',
      defaultWay: '打开 CloudDrive2 Web 管理后台（如 http://192.168.1.100:19798）➔ 登录账号 ➔ 点击右上角头像/设置图标（系统设置 / API 令牌管理）➔ 创建并复制一个新的 API Token。',
      caution: '粘贴时请直接粘贴纯 Token 本体，不要手动在前面加 Bearer（后端发请求时会自动拼接）。后端以 0600 权限独立加密存储，前端永远不会回显明文。',
      antiRisk: false,
    },
    'cd2.username': {
      purpose: '仅在「CD2 认证方式」选择「账号 + 密码」时生效，填写你登录 CloudDrive2 Web 界面的账户名（通常是注册邮箱）。',
      fillGuide: '填写 CloudDrive2 软件本身的登录账号（不是 115 网盘手机号！）。若认证方式选了推荐的 API Token，此项直接留空：',
      examples: [
        { tag: 'CD2 账号示例', code: 'user@example.com' },
      ],
      defaultWay: '在 CloudDrive2 Web 界面右上角账户信息中查看。默认留空。',
      caution: '新手常见误区是填成 115 网盘手机号；请确认填的是打开 :19798 网页时登录 CloudDrive2 用的用户名或邮箱。',
      antiRisk: false,
    },
    'cd2.password': {
      purpose: '仅在「CD2 认证方式」选择「账号 + 密码」时生效，配合上方「CD2 用户名」通过 gRPC 自动换取并续期登录凭证。',
      fillGuide: '密码模式下首次配置直接输入你的 CloudDrive2 登录密码；已显示「已配置 ******」后留空即保持原密码不变；若使用 API Token 模式，此项保持留空即可。',
      defaultWay: '即你登录 CloudDrive2 :19798 网页后台的密码。默认未配置。',
      caution: '若修改过 CloudDrive2 网页登录密码，记得回到此处重新输入新密码保存（或直接改用不受改密影响的 API Token 模式）。',
      antiRisk: false,
    },
    'cd2.sqlite_db_path': {
      purpose: '仅在「CD2 认证方式」选为「同机旧版 SQLite 只读兼容」时使用，用于从容器内只读挂载的 CD2 数据库提取管理员 Token。',
      fillGuide: '同机 legacy 模式填容器内挂载路径；新机器 / API Token 模式 / 密码模式无需理会，保持默认值即可（不会被调用）：',
      examples: [
        { tag: '容器内默认路径', code: '/cd2-config/clouddrive_data.sqlite' },
      ],
      defaultWay: '默认值为 /cd2-config/clouddrive_data.sqlite（对应 docker-compose.yml 中挂载到 /cd2-config:ro 的目录）。',
      caution: '此框填的是 stash-115 容器内部看到的路径，而非宿主机路径；新装机器强烈建议直接使用 API Token 模式，彻底摆脱数据库文件挂载依赖。',
      antiRisk: false,
    },
    'cd2.cloud_root': {
      purpose: '指定你的 115 网盘在 CloudDrive2 云端虚拟目录树（不是宿主机本地磁盘路径！）中的顶层挂载点名称，用于与下方「离线投递相对子目录」自动拼接 115 离线目标云端路径。',
      fillGuide: '推荐免手填方法：先填好上方 CD2 地址与 Token，直接点击本组下方「测试 CD2 连接并探测云盘根路径」按钮，从自动弹出的下拉框点选你的 115 云盘即可（单云盘会自动填入）。常见格式（以 / 开头）：',
      examples: [
        { tag: '常见格式 1', code: '/115open(<你的115账号ID>)' },
        { tag: '常见格式 2', code: '/115' },
      ],
      defaultWay: '通过下方「测试 CD2 连接并探测云盘根路径」一键探测获取，或在 CD2 :19798 网页顶层「/」查看 115 图标对应的文件夹全名。默认为空（未填写时点击转存会提示先探测选择）。',
      caution: '千万不要填成宿主机本地挂载路径（如 /mnt/cd2/115 或 /cd2-mount/115 属于下一组 FUSE 路径）。115 防风控保障：下方探测按钮严格限制 scan_depth=1（仅查 CD2 顶层 "/" 挂载点），绝不递归扫描 115 内部目录，且前端预览与日志自动对括号内账号 ID 做 *** 脱敏保护。',
      antiRisk: true,
    },

    // === 2. 目录与三域路径映射（9 项）===
    'paths.cd2_fuse_mount_root': {
      purpose: '当开启「自动刮削后处理」功能时，stash-115 容器在本地文件系统中定点检查 115 离线下载落盘文件夹的 FUSE 挂载根路径（指向 115 网盘在容器 /cd2-mount 下的根目录）。',
      fillGuide: '填 stash-115 容器内路径（开头带 /）。若跨机部署或不开启自动后处理（仅用磁力离线投递、在线播放、M3U8 下载），保持默认值即可，无需本地挂载 FUSE：',
      examples: [
        { tag: '同机标准容器路径', code: '/cd2-mount/115' },
        { tag: '带账号目录名示例', code: '/cd2-mount/115open(<你的115账号ID>)' },
      ],
      defaultWay: '留空时自动恢复默认 /cd2-mount/115。填完后可点击本组下方「路径可达性自检（单点 stat 零目录扫描）」检查容器内是否存在且可读。',
      caution: '115 防风控最高红线：此 FUSE 目录仅允许由 stash-115 做单点 stat 校验及对离线落盘子目录做单层定点检查；严禁在 docker-compose.yml 或 Stash 媒体库设置中将任何 115 / CD2 FUSE 目录挂载为 Stash 的 /data 媒体库目录！一旦让 Stash 扫描 115 FUSE 目录读取视频元数据/截图，会瞬间触发高频请求导致 115 账号风控限流甚至封禁！Stash /data 只能放本地 .strm 文件或纯本地硬盘文件。',
      antiRisk: true,
    },
    'paths.offline_drop_rel': {
      purpose: '115 网盘内专门用来接收新建离线下载任务的相对文件夹路径（单一事实源：系统会自动用它同时推导出「CD2 云端离线投递目标」和「本地 FUSE 定点监控目录」，可在下方虚线预览框实时查看）。',
      fillGuide: '填相对于 115 网盘根目录的子路径，开头和结尾均不需要写 /：',
      examples: [
        { tag: '默认工作流目录', code: '已去除垃圾文件待刮削/未处理' },
        { tag: '自定义简洁目录', code: '离线下载/Stash待整理' },
      ],
      defaultWay: '请先在 115 网盘网页版或客户端里手动建好对应的文件夹，再把相对路径填到这里。留空时自动使用默认值「已去除垃圾文件待刮削/未处理」。',
      caution: '只填相对子路径，不要把前面的 /115open(...) 或 /cd2-mount/115 重复填进来（观察下方「实时推导预览」确认无重复前缀）。115 防风控提示：务必使用专门的独立“未处理/收件箱”空目录接收新离线任务，切勿填成存放数万部老电影的大目录，确保后处理单层检查目录项最少、最安全。',
      antiRisk: true,
    },
    'paths.source_rel': {
      purpose: '仅在开启「第 5 组：离线后自动刮削后处理」时使用，表示影片完成垃圾/广告文件清理后、正式进入元数据刮削器之前的待刮削源文件夹（相对于 115 根目录）。',
      fillGuide: '填相对于 115 根目录的子路径（开头结尾不加 /）；未开启自动后处理的新机器无需修改，保持默认值即可：',
      examples: [
        { tag: '标准默认相对路径', code: '已去除垃圾文件待刮削/源文件夹' },
      ],
      defaultWay: '留空时自动使用默认值「已去除垃圾文件待刮削/源文件夹」，后处理执行时作为 {source_path} 变量传给命令模板或 Webhook。',
      caution: '同样只填相对路径；若第 5 组未开启自动后处理，本项及下方三个刮削子目录完全不会触发任何磁盘或网盘访问。',
      antiRisk: false,
    },
    'paths.ads_rel': {
      purpose: '仅在开启「自动刮削后处理」且处理欧美影片时使用，作为去广告完成之后、执行文件名规范化（normalize_cmd）之前的中间暂存相对目录。',
      fillGuide: '填相对于 115 根目录的子路径；未开启自动后处理保持默认值即可：',
      examples: [
        { tag: '标准默认相对路径', code: '已去除垃圾文件待刮削/已去广告' },
      ],
      defaultWay: '留空时自动回退为「已去除垃圾文件待刮削/已去广告」，对应后处理变量 {ads_path}。',
      caution: '只填相对于 115 网盘根目录的子路径，不要带 /cd2-mount 等本地容器挂载前缀。',
      antiRisk: false,
    },
    'paths.output_rel': {
      purpose: '仅在开启「自动刮削后处理」时使用，表示刮削流水线整理完毕后的成品输出相对目录。',
      fillGuide: '填相对于 115 根目录的子路径；未开启自动后处理保持默认值即可：',
      examples: [
        { tag: '标准默认相对路径', code: '已去除垃圾文件待刮削/输出文件夹' },
      ],
      defaultWay: '留空时自动回退为「已去除垃圾文件待刮削/输出文件夹」，对应后处理变量 {output_path}。',
      caution: '115 防风控红线：整理完成后的云盘成品目录如果要接入 Emby / Jellyfin / Stash 媒体库，请务必使用 STRM 生成工具生成本地 .strm 文件后再挂载媒体库，严禁将 Stash 扫描目录直接指向该 115 FUSE 文件夹！',
      antiRisk: true,
    },
    'paths.quarantine_rel': {
      purpose: '仅在开启「自动刮削后处理」时使用，当发现新转存了更高清的洗版影片时，用于临时移入旧版重复文件以便人工核对后再清理的隔离区相对目录（防止误删）。',
      fillGuide: '填相对于 115 根目录的子路径；未开启自动后处理保持默认值即可：',
      examples: [
        { tag: '标准默认相对路径', code: '已去除垃圾文件待刮削/重复旧版待删除' },
      ],
      defaultWay: '留空时自动回退为「已去除垃圾文件待刮削/重复旧版待删除」。',
      caution: '只填相对子路径，无需前置斜杠 /。',
      antiRisk: false,
    },
    'paths.m3u8_output_dir': {
      purpose: '当你使用弹窗中的「抓取 M3U8 备用」模式从 123av 下载在线视频流时，stash-115 容器将合并后的 .mp4 视频文件保存在容器内部的哪个目录。',
      fillGuide: '填 stash-115 容器内绝对路径（推荐保持标准 Docker 挂载路径不变）：',
      examples: [
        { tag: '标准容器内落盘路径', code: '/downloads/m3u8' },
      ],
      defaultWay: '留空时自动恢复默认 /downloads/m3u8（docker-compose.yml 中已自动映射到宿主机 ./data/downloads/m3u8 或 .env 设置的 M3U8_OUTPUT_DIR）。点击下方「路径可达性自检」可验证是否可写。',
      caution: '如果想改宿主机硬盘保存位置，请修改宿主机 .env 中的 M3U8_OUTPUT_DIR 卷映射，不要把宿主机路径直接填进此框。115 防风控红线：M3U8 抓取会产生大量分片高频磁盘写入，必须指向本地物理硬盘挂载目录（如 /downloads/m3u8），严禁填成 /cd2-mount/... 下的 115 FUSE 云盘目录，否则会导致卡死与 115 接口风控！',
      antiRisk: true,
    },
    'paths.m3u8_display_label': {
      purpose: '纯界面友好显示名称！当你点击确认抓取 M3U8 视频流时，网页确认弹窗和完成提示会显示“保存到【某某位置】”，方便记住文件落在哪块硬盘，同时避免前端暴露服务器底层路径。',
      fillGuide: '随意起一个易记的中文位置标签即可：',
      examples: [
        { tag: '通用默认文案', code: 'M3U8 下载目录' },
        { tag: '自定义易记示例', code: 'NAS 下载盘 M3U8 文件夹' },
      ],
      defaultWay: '留空自动恢复为「M3U8 下载目录」。',
      caution: '修改此项只改变网页提示文字，不会改变文件实际保存的磁盘路径（实际路径由上一项「M3U8 实际落盘目录」决定）。',
      antiRisk: false,
    },
    'paths.stash_media_mappings': {
      purpose: '可选的高级路径前缀转换表。当外部脚本/工具生成的本地硬盘或 .strm 文件路径前缀，与 stash 容器内部 /data 看到的挂载路径前缀不一致时，用 => 配置对应关系（最多支持 50 条）。',
      fillGuide: '纯元数据浏览 + 115 转存 + 在线播放模式（绝大多数用户）请完全留空不填！有本地 STRM 媒体库时每行一条（外部前缀 => Stash 容器前缀）：',
      examples: [
        { tag: '本地 STRM 映射示例', code: '/mnt/media/strm-library => /data/strm-library' },
      ],
      defaultWay: '默认留空（解析为空列表 []）。格式不符合「前缀A => 前缀B」的空行会被自动忽略。',
      caution: '115 防风控最高红线：即使配置媒体库映射，右侧 Stash 容器 /data 挂载的也只能是本地硬盘视频或本地 .strm 小文件目录，绝对禁止把 CloudDrive2 的 115 FUSE 挂载目录直接映射给 Stash 扫描！',
      antiRisk: true,
    },

    // === 3. Stash 联动与同源安全（5 项）===
    'stash.graphql_url': {
      purpose: 'stash-115 后端用来与 Stash 主程序通信的 GraphQL API 接口地址（用于校验当前浏览器登录态、读取影片番号/筛选列表、以及转存成功后自动给影片打标签）。',
      fillGuide: '必须以 http:// 或 https:// 开头，并以 /graphql 结尾（同机 Docker 强烈推荐保持默认容器内网地址）：',
      examples: [
        { tag: '同机 Docker 标准地址', code: 'http://stash:9999/graphql' },
        { tag: '跨机分离部署示例', code: 'http://192.168.1.100:9999/graphql' },
      ],
      defaultWay: '留空自动恢复为标准容器内网地址 http://stash:9999/graphql。可在第 4 组点击「网络与关联服务连通性自检」测试是否能成功读出 Stash 版本号。',
      caution: '同机 Docker 部署时不要填 http://127.0.0.1:9999/graphql（容器内的 127.0.0.1 指向 stash-115 自己而不是 stash 容器，会导致连接被拒绝！同机请务必填 http://stash:9999/graphql）。结尾的 /graphql 不能省略。',
      antiRisk: false,
    },
    'stash.api_key': {
      purpose: '授权 stash-115 后台异步任务（在没有浏览器打开网页的情况下，如后台转存完成自动打「已在库中」标签、JHS 后台增量同步、演员头像补全）向 Stash 写入标签与元数据的 API 密钥。',
      fillGuide: '在 Stash 生成 API Key 后完整粘贴到此框保存；标题旁显示绿色「已配置 ******」后，日常修改其他配置时保持此框留空即可；勾选右侧「清空」可移除已存密钥。',
      defaultWay: '获取步骤：① 打开 Stash 右上角齿轮「设置 (Settings) -> 安全 (Security)」；② 确保已设置 Stash 登录用户名和密码（新机器必做，否则扩展接口返回 401）；③ 在同页「API 密钥 (API Key)」栏点击「生成 (Generate)」并复制整串密钥粘贴到此处。',
      caution: '如果不填此项，网页前台浏览虽能借用当前浏览器 Cookie 查询，但后台异步任务（转存后自动打在库标签、常驻同步 Worker）会因缺少后台凭证无法写回标签，新环境强烈建议填写！若在 Stash 安全设置里重新生成了 API Key，请同步更新此处。',
      antiRisk: false,
    },
    'stash.sqlite_ro_path': {
      purpose: '本地高速查询加速器（可选）。当 Stash 元数据目录只读挂载进 stash-115 容器时，直接通过 SQLite 只读模式（?mode=ro）批量比对数万部影片标签与番号状态，比逐页调用 GraphQL 快数十倍。',
      fillGuide: '同机 Docker Compose 标准部署默认已配好；跨机部署无法挂载本地文件时留空或保持默认即可（检测到不存在会自动无感回退 GraphQL）：',
      examples: [
        { tag: '同机只读挂载默认路径', code: '/stash-metadata/stash-go.sqlite' },
      ],
      defaultWay: '默认值为 /stash-metadata/stash-go.sqlite。点击第 2 组的「路径可达性自检」可查看当前处于 sqlite_ro 高速模式还是 graphql_fallback 回退模式。',
      caution: '后端严格使用 ?mode=ro 纯只读连接读取该数据库，绝不会与 Stash 主程序争抢写锁或损坏数据库；请认准填容器内挂载路径而非宿主机路径。',
      antiRisk: false,
    },
    'stash.trust_same_origin_proxy': {
      purpose: '零配置防跨域（CSRF / Origin 校验）智能开关。通过内置 stash-gateway 同源网关访问时，自动校验浏览器请求的 Origin 与当前访问的 Host / X-Forwarded-Host 是否一致。',
      fillGuide: '• 勾选（强烈推荐保持开启）：无论用 http://192.168.1.100:9999、换端口、套群晖/Lucky/Nginx HTTPS 域名反代，还是通过 Tailscale / Cloudflare Tunnel 远程访问，全部开箱即用，无需手动维护白名单！\n• 不勾选（关闭）：所有写请求（保存设置、创建转存任务）的浏览器地址必须严格列在下一项白名单中，否则报 403 origin denied。',
      defaultWay: '默认勾选（开启）。',
      caution: '若在外层自建了公网 HTTPS 反代（Nginx / Caddy / Lucky），请确保外层反代正确传递了标准的 Host 和 X-Forwarded-Proto 请求头；切勿随意取消勾选，否则换个局域网 IP 打开网页就会提示 403 无法保存。',
      antiRisk: false,
    },
    'stash.extra_allowed_origins': {
      purpose: '补充信任的浏览器前端访问源（Origin）白名单。仅在未走内置同源网关 stash-gateway（如跨域直连 13313 端口调试），或关闭了上一项「信任同源反代网关」时才需填写。',
      fillGuide: '正常使用 stash-gateway（99% 同机与局域网场景）请完全留空！跨域场景填「协议://域名或IP:端口」，末尾不要带 /，多个地址用英文逗号或换行分隔：',
      examples: [
        { tag: '多 Origin 白名单示例', code: 'http://192.168.1.100:9999, https://stash.example.com' },
      ],
      defaultWay: '默认留空。保存时会自动去除每个地址末尾多余的 /。',
      caution: 'Origin 只包含「协议 + 主机 + 端口」（如 https://stash.example.com），不要在后面带 /scenes 等具体页面路径。',
      antiRisk: false,
    },

    // === 4. 网络代理与磁链解析源（13 项）===
    'network.proxy_url': {
      purpose: '当服务器处于国内网络环境，访问海外磁链源（Sukebei、U9A9、BitSearch）、123av M3U8 视频流、欧美播放源或 JHS 远端接口受阻时，统一走此处配置的 HTTP 代理服务器出站。',
      fillGuide: '完整格式为 http://代理主机或IP:端口；海外服务器或软路由透明网关环境直接留空即可：',
      examples: [
        { tag: '同机宿主机代理 (需开 Allow LAN)', code: 'http://host.docker.internal:7890' },
        { tag: '同 Docker 网络代理容器', code: 'http://clash:7890' },
        { tag: '跨机局域网 / 旁路由代理', code: 'http://192.168.1.2:7890' },
      ],
      defaultWay: '在 Clash / Mihomo / Sing-box / v2ray 设置中查看 HTTP/Mixed 混合代理端口（常见 7890、7893、10809）并打开「允许局域网连接 (Allow LAN)」。留空则直连出站。',
      caution: '绝不要填 http://127.0.0.1:7890！在容器内 127.0.0.1 是 stash-115 容器自身，连不到宿主机代理；宿主机代理请填 http://host.docker.internal:7890 或宿主机局域网 IP。填完可点本组底部「网络与关联服务连通性自检」实测；此代理只用于外部站点，连内部 Stash 和 CD2 自动直连不走代理。',
      antiRisk: false,
    },
    'network.flaresolverr_url': {
      purpose: '用于自动协助通过目标站点（主要是 MissAV 在线播放源）前端浏览器环境校验的 FlareSolverr 服务接口地址。',
      fillGuide: '通常以 /v1 结尾；若不使用 MissAV 备用播放源（仅用 123av 原生播放和 115 转存），直接留空即可：',
      examples: [
        { tag: '同机内置 profile 容器', code: 'http://flaresolverr:8191/v1' },
        { tag: '同机宿主机 8191 端口', code: 'http://host.docker.internal:8191/v1' },
        { tag: '跨机局域网部署', code: 'http://192.168.1.100:8191/v1' },
      ],
      defaultWay: 'FlareSolverr 默认端口为 8191，API 路径固定为 /v1。留空时系统自动无感隐藏/禁用 MissAV 备用播放源，其余 123av 播放与 115 转存不受任何影响。',
      caution: '记住末尾要带 /v1（如 http://flaresolverr:8191/v1）；如果启用了下方「启用 MissAV 在线播放」，必须同时正确填写本项，MissAV 播放源才会生效。',
      antiRisk: false,
    },
    'network.enable_western_playback': {
      purpose: '控制是否在包含 StashDB 标识的欧美影片详情页显示绿色的「欧美在线」/ 封面「播放」按钮，按片名自动检索 PornMz / FXPornHD 在线流并在当前页内嵌播放。',
      fillGuide: '• 勾选（开启）：浏览无本地视频文件的欧美资料片时，可在详情页一键在线点播预览。\n• 不勾选（关闭）：隐藏欧美影片详情页的在线播放按钮，不做欧美播放源检索。',
      defaultWay: '默认勾选（开启）。',
      caution: '检索欧美播放源可能需要上方配置好可用的「统一出站代理」；其中 FXPornHD 为第三方嵌入播放器，播放界面内可能带有源站自身贴片广告，属外部源站行为。',
      antiRisk: false,
    },
    'network.enable_missav': {
      purpose: '控制在日本番号影片详情页的在线播放器中，除了主源 123av 之外，是否额外提供 MissAV 作为可切换的备用高清在线播放源。',
      fillGuide: '• 勾选（开启）：当已部署并填好上方「FlareSolverr 地址」时勾选，播放器顶部会出现 MissAV 切换按钮。\n• 不勾选（关闭）：仅使用 123av 在线播放，不请求 MissAV。',
      defaultWay: '默认勾选（开启），但如果上方「FlareSolverr 地址」留空，前端会自动暂停展示 MissAV 切换项。',
      caution: 'MissAV 视频流采用浏览器客户端直连播放，若浏览器因防盗链拦截播放，可按播放器界面提示一键下载并安装内置的客户端直连浏览器扩展。',
      antiRisk: false,
    },
    'network.enable_m3u8': {
      purpose: '控制在「转存到 115」任务弹窗顶部是否显示「抓取 M3U8 备用」模式切换按钮。当稀有/老旧番号全网找不到可用磁链（或 115 无法离线）时，可直接把 123av 在线视频流抓取合并成 .mp4 保存到本地硬盘。',
      fillGuide: '• 勾选（开启）：任务弹窗内可在「115 磁力转存」与「抓取 M3U8 备用」两种模式间自由切换。\n• 不勾选（关闭）：隐藏弹窗内的「抓取 M3U8 备用」按钮，并拦截所有 M3U8 抓取任务创建。',
      defaultWay: '默认勾选（开启）。',
      caution: 'M3U8 模式下载的文件直接存入第 2 组设置的「M3U8 实际落盘目录」（默认 /downloads/m3u8），不会提交给 115 网盘，也不会触发第 5 组的自动去广告和刮削流水线。',
      antiRisk: false,
    },
    'network.m3u8_download_timeout': {
      purpose: '限制单部影片 M3U8 视频流抓取合并的最长允许耗时（单位：秒）。超过该时间仍未下载完会自动中止并标记失败，防止异常卡死的流永远占住下载队列。',
      fillGuide: '填纯整数秒数（最小值为 300）：',
      examples: [
        { tag: '标准默认（6 小时）', code: '21600' },
        { tag: '高速带宽快速跳过死链（1 小时）', code: '3600' },
      ],
      defaultWay: '默认值为 21600 秒（6 小时）；若输入小于 300 的数字或留空，后端会自动兜底修正为最低 300 秒（或恢复 21600）。',
      caution: '单位是「秒」不是分钟（1 小时 = 3600，6 小时 = 21600），切勿填得太小导致正常长视频下载到一半被超时切断。',
      antiRisk: false,
    },
    'sources.src_sukebei': {
      purpose: '启用海外主流番号磁力站 Sukebei (sukebei.nyaa.si) 作为日本有码、无码及 FC2 影片的磁力链接搜索源（优先走轻量 RSS 接口，自动降级 HTML 解析，含做种人数信息）。',
      fillGuide: '• 勾选（强烈推荐开启）：解析番号时并发检索 Sukebei，资源质量高、高清与原盘版本齐全。\n• 不勾选（关闭）：仅使用旁边的 U9A9 源（前提是 U9A9 保持勾选）。',
      defaultWay: '默认勾选（开启）。',
      caution: '国内网络直连 sukebei.nyaa.si 通常受阻，勾选时请确保上方「统一出站代理 (proxy_url)」已配置可用代理。保底防空保护：若把 Sukebei 和 U9A9 同时取消勾选，保存时会自动恢复为双源全开；想彻底暂停解析请关闭下方「启用后台磁链解析 Worker」。',
      antiRisk: false,
    },
    'sources.src_u9a9': {
      purpose: '启用 U9A9 磁力搜索站作为日本番号（有码 / 无码 / FC2）的并发补充磁链源，与 Sukebei 结果自动按 info_hash 去重合并，提高冷门番号与中文字幕版本的命中率。',
      fillGuide: '• 勾选（推荐与 Sukebei 同时开启）：双源并发互补，并在转存弹窗中支持按「全部 / Sukebei / U9A9」一键筛选候选磁链。\n• 不勾选（关闭）：当 U9A9 站点临时维护不想等待超时，可单独取消勾选（保留 Sukebei 勾选）。',
      defaultWay: '默认勾选（开启）。',
      caution: '与上一项相同，不可与 Sukebei 同时取消勾选（同时取消会自动回退为双源全开）。',
      antiRisk: false,
    },
    'sources.u9a9_base_url': {
      purpose: '指定 U9A9 磁链搜索站的基础网址。方便未来该站更换备用域名时直接在界面热修改，无需改代码重建镜像。',
      fillGuide: '填写以 https:// 或 http:// 开头的站点首页根网址（末尾 / 后端会自动补齐）：',
      examples: [
        { tag: '默认官方根地址', code: 'https://u9a9.com/' },
      ],
      defaultWay: '留空时自动恢复默认 https://u9a9.com/。',
      caution: '只填网站首页根地址（如 https://u9a9.com/），不要把 ?type=2&search=... 等搜索参数填进去。',
      antiRisk: false,
    },
    'sources.firecrawl_api_key': {
      purpose: '完全可选的欧美磁链网页抓取兜底密钥。仅在解析欧美（StashDB）影片磁链、且通过直连/代理请求第三方磁力站（BitSearch / BTDigg）遭遇反爬拦截或连接失败时，才自动调用 Firecrawl 云端接口做备用抓取。',
      fillGuide: '• 绝大多数用户（无账号或主要转存日本番号）：直接留空不填！\n• 有 Firecrawl 密钥的用户：填入 fc- 开头的纯 API Key 字符串（不要带 Bearer 前缀）；已配置后留空保持原密钥不变，勾选「清空」可移除。',
      defaultWay: '可在 https://www.firecrawl.dev 注册获取。默认未配置（留空），留空时欧美磁链解析完全走本地直连或「统一出站代理」，无任何报错。',
      caution: '日常直连/代理正常时完全不会消耗 Firecrawl 额度，只有在本地请求失败或触发反爬验证时才会作为最后兜底触发。',
      antiRisk: false,
    },
    'sources.magnet_worker_enabled': {
      purpose: '控制 stash-115 内部负责消费磁链查询队列的后台解析线程是否工作。点击本地尚未缓存磁链的番号时提示“本地索引未收录，已登记后台补全”，正是靠此 Worker 实时去 Sukebei / U9A9 抓取补全。',
      fillGuide: '• 勾选（日常使用必须开启）：按需实时补全未收录番号的磁链，并在开启预取时执行后台索引。\n• 不勾选（临时暂停）：当代理节点故障维护、不想产生外部请求错误时，可临时取消勾选暂停解析（本地已缓存磁链仍可秒开转存）。',
      defaultWay: '默认勾选（开启）。',
      caution: '如果关闭此项，遇到本地磁链库尚未收录的新番号时，转存任务会一直停留在「后台补全」等待状态，直到重新勾选开启。',
      antiRisk: false,
    },
    'sources.prefetch_enabled': {
      purpose: '闲时全量磁链预热开关。开启后，后台自动按顺序从本地日本番号元数据索引库（japanese_db）分批提取尚未抓取过磁链的番号，提前抓好存入本地索引库（进度可在「任务监控 -> 磁链全量索引」查看）。',
      fillGuide: '• 不勾选（新机器推荐默认关闭）：用哪部查哪部（按需实时抓取），平时零后台网络流量，不消耗代理流量。\n• 勾选（全量建库模式）：希望提前把全库番号磁链缓存到本地、实现点开任意影片“0 秒出磁链”时勾选。',
      defaultWay: '默认不勾选（关闭）。必须同时勾选上一项「启用后台磁链解析 Worker」且本地存在 japanese_db 索引库时才会运行。',
      caution: '开启全量预取会以受控速率持续通过代理访问 Sukebei / U9A9，使用按流量计费代理节点请注意流量消耗；随时取消勾选保存即可 1 秒内无损暂停（下次开启从游标断点续抓）。',
      antiRisk: false,
    },
    'sources.prefetch_batch': {
      purpose: '仅在勾选开启上一项「启用番号磁链后台自动预取」时生效，控制每次待抓队列低于水位线时，一次性往后台待抓队列补充多少个未收录番号。',
      fillGuide: '填正整数（最小为 1）：',
      examples: [
        { tag: '默认推荐批次', code: '1000' },
        { tag: '轻量小步预取', code: '200' },
      ],
      defaultWay: '默认值为 1000。未开启上一项「自动预取」时此数值不会触发任何操作。',
      caution: '此数值只决定入队批次大小，不会放大并发请求频率（底层严格遵守单线程限速间隔：Sukebei 约 3 秒/次、U9A9 约 1.5 秒/次，保护代理 IP 不被封禁），且手动点击的新转存任务拥有更高优先级不会被阻塞。',
      antiRisk: false,
    },

    // === 5. 自动后处理与在库打标（10 项）===
    'postprocess.enabled': {
      purpose: '高阶自动化流水线开关。开启后，每次成功提交 115 离线转存，系统会在冷却期后定点单层检查「本地 FUSE 定点监控目录」是否出现对应番号文件夹，匹配成功即自动触发去广告、规范命名与刮削命令（或发送 Webhook）。',
      fillGuide: '• 不勾选（新机器 / 通用环境强烈推荐默认关闭）：只负责将磁力离线转存进 115 指定文件夹，零本地 FUSE 依赖！\n• 勾选（开启全自动流水线）：本机已挂载 CD2 FUSE 目录，且配好下方「后处理驱动类型」（命令钩子或 Webhook）时勾选。',
      defaultWay: '默认不勾选（关闭）。',
      caution: '开启前请确保下一项「后处理驱动类型」不是 none，且第 2 组「路径可达性自检」中离线监控目录可读。115 防风控设计：后处理轮询仅对 offline_drop_rel 单一收件箱目录执行单层 scandir 列目录名匹配，绝不递归遍历子文件夹或读大视频文件，请确保收件箱是专用待处理目录而非数万文件的总库目录。',
      antiRisk: true,
    },
    'postprocess.driver': {
      purpose: '决定当检测到 115 离线文件夹落盘后，通过什么方式驱动执行后续的去广告与刮削整理动作。',
      fillGuide: '• 不执行外部驱动 (none)：不调用任何命令或回调（与关闭自动后处理等效，适合绝大多数用户）。\n• 命令模板钩子 (command_hook)：直接在 stash-115 容器内按顺序执行下方「去广告 -> (欧美)命名规范化 -> 刮削流水线」命令。\n• HTTP Webhook 回调 (webhook)：推荐跨容器/跨机联动方式！文件夹就绪时向下方 Webhook URL 发送包含番号、标题及路径的 JSON POST 请求，交由外部整理服务处理。',
      defaultWay: '默认值为「不执行外部驱动 (none)」。',
      caution: '若勾选了上一项「启用离线后自动刮削后处理」但此处仍留在 none，系统不会排队任何后处理任务；启用后处理时请切换为 command_hook 或 webhook。',
      antiRisk: false,
    },
    'postprocess.delay_seconds': {
      purpose: '提交 115 离线转存成功后，刻意先安静等待多少秒（质量检查与云端落盘缓冲期），才开始去 FUSE 监控目录匹配并执行后处理。',
      fillGuide: '填非负整数秒数（最小为 0）：',
      examples: [
        { tag: '标准推荐（10 分钟缓冲）', code: '600' },
        { tag: '快速调试（1 分钟）', code: '60' },
      ],
      defaultWay: '默认值为 600 秒（10 分钟）。未开启自动后处理时此项不生效。',
      caution: '115 防风控与防半成品损坏提示：CloudDrive2 FUSE 目录树同步云端新建文件夹通常有数秒到数十秒延迟，且非秒传磁链需要下载时间；不建议设为 0，保持 300~600 秒能有效避免文件尚未同步稳定就过早触发移动和刮削。',
      antiRisk: true,
    },
    'postprocess.poll_seconds': {
      purpose: '当且仅当后台存在「已过冷却期、正在等待落盘的后处理任务」时，每隔多少秒检查一次离线收件箱目录（若当前没有任何等待中的后处理任务，后台直接休眠跳过，完全不会去碰 FUSE 目录！）。',
      fillGuide: '填整数秒数（最小值为 5）：',
      examples: [
        { tag: '标准默认周期', code: '15' },
        { tag: '跨机温和防风控周期', code: '30' },
      ],
      defaultWay: '默认 15 秒；若填小于 5 的值会自动被限制为最低 5 秒。',
      caution: '115 防风控提示：虽然系统已有“无待办任务时零访问 FUSE”的保护机制，仍不建议把周期压得过低；保持 15~60 秒既响应迅速又极度温和安全。',
      antiRisk: true,
    },
    'postprocess.cleanup_cmd': {
      purpose: '当后处理驱动选为 command_hook 时执行的第一步命令：剔除离线下载文件夹内的垃圾广告小文件/网址快捷方式，并将干净的视频目录移入待刮削源目录（或欧美去广告暂存目录）。',
      fillGuide: '支持占位符 {mode}、{drop_path}、{folder_name}、{source_path}、{ads_path}、{output_path}（{mode} 会自动按影片类型替换为 --to-source 或欧美 --to-ads，无需手加引号，后端按 shlex 安全分词传参）：',
      examples: [
        { tag: '去广告命令模板', code: 'bash /app/scripts/cleanup.sh {mode} -- {drop_path}' },
      ],
      defaultWay: '防误操作安全保护：此框默认灰显只读锁定，推荐在宿主机 .env 中通过 STASH_115_CLEANUP_CMD 配置；确需网页编辑时需在容器环境变量显式设置 STASH_115_ALLOW_UI_CMD_EDIT=true 重启 stash-115 容器解锁。',
      caution: '命令在 stash-115 容器内部执行，脚本与工具须在容器内存在且有执行权限；后端直接执行进程参数列表而非 sh -c，请勿直接使用 | 或 && 管道语法（复杂逻辑请封装入 .sh 脚本）。',
      antiRisk: true,
    },
    'postprocess.normalize_cmd': {
      purpose: '当后处理驱动选为 command_hook 且当前任务为欧美影片 (western) 时执行的第二步可选命令：对去广告暂存目录（{ads_path}）中的欧美影片文件名做标准化重命名并移入待刮削源目录。',
      fillGuide: '支持占位符 {folder_name}、{ads_path}、{source_path} 等；不处理欧美自动改名或不用 command_hook 时保持留空即可（留空自动跳过该步骤）：',
      examples: [
        { tag: '欧美命名规范化模板', code: 'python3 /app/scripts/normalize_western.py --apply --only={folder_name}' },
      ],
      defaultWay: '默认留空且只读锁定（默认通过宿主机 .env 的 STASH_115_NORMALIZE_CMD 注入；开启 STASH_115_ALLOW_UI_CMD_EDIT=true 后可网页编辑）。',
      caution: '日本有码/无码与 FC2 影片不会触发此步骤，仅针对 StashDB 欧美来源且 {ads_path} 目录存在时才会调用。',
      antiRisk: false,
    },
    'postprocess.pipeline_cmd': {
      purpose: '当后处理驱动选为 command_hook 时执行的最终刮削入库命令：针对已进入待刮削源文件夹（{source_path}）的单一影片目录执行元数据刮削、生成 NFO/封面/STRM 并移至成品输出目录。',
      fillGuide: '支持占位符 {extra_flags}、{folder_name}、{source_path}、{output_path}（{extra_flags} 在欧美片自动替换为 --classify-euro、FC2 替换为 --classify-fc2、普通日片为空）：',
      examples: [
        { tag: '定点刮削流水线模板', code: 'bash /app/scripts/pipeline.sh --once {extra_flags} --only={folder_name}' },
      ],
      defaultWay: '默认留空且只读锁定（默认通过宿主机 .env 的 STASH_115_PIPELINE_CMD 配置；需网页编辑时开启 STASH_115_ALLOW_UI_CMD_EDIT=true）。',
      caution: '115 防风控红线：请务必通过 --only={folder_name} 让脚本仅定点处理当前这一个新影片目录！严禁编写全盘递归扫描整个 115 挂载目录的脚本命令，以免引发 115 高频遍历风控！',
      antiRisk: true,
    },
    'postprocess.webhook_url': {
      purpose: '当上方「后处理驱动类型」选为 HTTP Webhook 回调 (webhook) 时生效。离线文件夹在冷却期后就绪时，自动向该 URL 发送 JSON POST 请求（含 scene_id、processing_kind、code、title、folder_name、drop_path、source_path、ads_path、output_path）。',
      fillGuide: '填写完整 http:// 或 https:// 回调地址；驱动未选 webhook 时直接留空：',
      examples: [
        { tag: '同机容器接收示例', code: 'http://my-scraper:8080/hooks/stash-115' },
        { tag: '同机宿主机接收示例', code: 'http://host.docker.internal:9000/webhook' },
        { tag: '跨机局域网接收示例', code: 'http://192.168.1.100:5678/webhook/stash115' },
      ],
      defaultWay: '由外部自动化服务（如 n8n、Node-RED、自建整理服务）提供 Webhook 地址。默认留空；接收端返回 HTTP 2xx 即视为后处理成功。',
      caution: 'Webhook 请求默认直连不走上方配置的海外出站代理（避免局域网回调被误送到海外代理导致连接失败）。',
      antiRisk: false,
    },
    'library_marker.enabled': {
      purpose: '最实用的防重复转存开关！开启后，每当影片成功提交转存到 115 网盘，系统立即自动在 Stash 中为该影片打上「已在库中」标签（开启 JHS 协同还会同步推送 JHS），列表封面立刻亮起绿色在库角标，下次批量转存自动跳过它！',
      fillGuide: '• 勾选（强烈推荐保持开启）：转存成功即刻打标并显示绿色角标，杜绝重复下载同一部片。\n• 不勾选（关闭）：转存成功后不自动修改 Stash 影片标签。',
      defaultWay: '默认勾选（开启）。若 Stash 中尚无该标签，首次打标时会自动创建，无需手动去建。',
      caution: '为确保后台异步任务在关闭网页后也能顺利把标签写进 Stash，请务必同时在第 3 组填好「Stash API Key」。',
      antiRisk: false,
    },
    'library_marker.tag_name': {
      purpose: '自定义表示“这部影片已经转存/拥有在库”的 Stash 标签名字，同时也是影片列表卡片左上角绿色状态角标所显示的文字。',
      fillGuide: '填简短清晰的标签名即可：',
      examples: [
        { tag: '标准推荐默认名', code: '已在库中' },
        { tag: '个性化名称示例', code: '115已存' },
      ],
      defaultWay: '留空自动恢复为「已在库中」。保存后前端角标与后端打标器立即同步切换为新名称。',
      caution: '首次选定后不建议频繁改名——若中途改了新名字而未去 Stash「标签」管理页把旧标签同步重命名，以前打过旧标签的影片会因找不到新名字而不显示绿标（去 Stash 把原标签重命名成一致名称即可无缝衔接）。注意避免建大小写不同但同名的重复标签。',
      antiRisk: false,
    },

    // === 6. JHS 协同与常驻 Worker 开关（13 项）===
    'jhs.enabled': {
      purpose: '控制是否连接外部 JHS 同步记录看板服务，实现影片五种状态（已在库中 / 已观看 / 质量差 / 收藏 / 下载失败）在 Stash 与 JHS 间的双向联动。开启后影片详情页标题旁会出现一排五态快捷标记按钮，点击即可一键打标并自动返回列表原位置！',
      fillGuide: '• 不勾选（无自建 JHS 看板服务的新机器用户）：保持关闭即可！关闭后详情页自动隐藏五态按钮栏，界面清爽无报错，列表页依然根据 Stash 本地标签正常显示「已在库中」绿标。\n• 勾选（已部署 JHS 服务的用户）：勾选开启，并在下方填写 JHS 地址、用户名与密码。',
      defaultWay: '默认不勾选（关闭）。即使勾选了此框，若下方 JHS 地址或密码为空，系统也会自动判定未就绪而不发请求。',
      caution: '无 JHS 服务的用户请勿盲目勾选，保持关闭完全不影响 115 转存、分类看板和标签多选等核心功能。',
      antiRisk: false,
    },
    'jhs.primary_url': {
      purpose: '你的 JHS 同步记录看板服务的首选访问根地址。',
      fillGuide: '包含 http:// 或 https://，末尾不带 /；未启用 JHS 协同时直接留空：',
      examples: [
        { tag: '同机 Docker 容器示例', code: 'http://jhs:8080' },
        { tag: '跨机局域网示例', code: 'http://192.168.1.100:8080' },
        { tag: '远程 HTTPS 域名示例', code: 'https://jhs.example.com' },
      ],
      defaultWay: '填写自建 JHS Web 服务的根网址；默认留空。可在第 4 组点击「网络与关联服务连通性自检」实测连通性与登录状态。',
      caution: '只填服务根地址（如 https://jhs.example.com），不要带 /api/... 等子路径。注意：若第 4 组配置了「统一出站代理」，JHS 请求默认也会经过代理，局域网部署请确保路由可达或配合备用地址使用。',
      antiRisk: false,
    },
    'jhs.fallback_url': {
      purpose: '可选的高可用容灾地址。当上方「JHS 主地址」连接超时或返回 5xx 服务端错误时，自动无缝切换到此备用地址重试。',
      fillGuide: '双线路用户可主地址填公网域名、备用地址填内网/异地组网地址；只有一个地址或未启用 JHS 时直接留空：',
      examples: [
        { tag: '异地组网备用地址示例', code: 'http://100.64.0.10:8080' },
      ],
      defaultWay: '由你自建 JHS 的备用线路或异地组网入口提供；默认留空（无备用线路时无需配置）。',
      caution: '主地址正常响应时不会请求备用地址。',
      antiRisk: false,
    },
    'jhs.tls_hostname': {
      purpose: '高级 HTTPS 证书主机名校验配置（SNI）。仅当你在上方 JHS 地址里写了 https://某个IP地址:端口 以绕过 DNS 污染，而服务端 SSL 证书签发给特定域名时，用来告诉客户端按该域名校验 TLS 证书。',
      fillGuide: '99% 常规情况（上方填的是普通域名或 http:// 局域网 IP）必须留空！仅 HTTPS 直连 IP 时填纯域名（不带 https:// 和端口）：',
      examples: [
        { tag: 'HTTPS 直连 IP 时的域名示例', code: 'jhs.example.com' },
      ],
      defaultWay: '对应 JHS 服务端 HTTPS SSL 证书所签发的域名；默认留空。',
      caution: '如果上方填的是 http:// 明文地址或已经是正常域名，此处一定要保持留空，乱填不匹配的域名反而会导致 HTTPS 证书校验报错拒绝连接！',
      antiRisk: false,
    },
    'jhs.username': {
      purpose: '登录 JHS 同步记录看板的管理员账号名。',
      fillGuide: '填写 JHS 管理员用户名（未启用 JHS 时保持默认 admin 无需改动）：',
      examples: [
        { tag: '默认管理员用户名', code: 'admin' },
      ],
      defaultWay: '对应 JHS 服务端配置的管理员用户名；留空自动恢复默认 admin。',
      caution: '需与下一项「JHS 密码」配套使用。',
      antiRisk: false,
    },
    'jhs.password': {
      purpose: '登录 JHS 同步记录看板的密码。后端用它换取临时登录会话并缓存，用于读写影片五态标记。',
      fillGuide: '启用 JHS 时填入密码并保存；看到「已配置 ******」后留空即保持原密码不变；勾选「清空」可彻底清除已存密码。未启用 JHS 时留空即可。',
      defaultWay: '即登录 JHS 网页后台的管理员密码（或 JHS 配置中的 JHS_ADMIN_PASS）。默认未配置。',
      caution: '若只勾选了「启用 JHS 五态标签协同」却忘记填此密码，JHS 协同不会生效；填好后建议点一次第 4 组「网络与关联服务连通性自检」确认 JHS 看板显示正常。',
      antiRisk: false,
    },
    'workers.jhs_sync_enabled': {
      purpose: '控制独立容器 stash-workers 中的 jhs_sync 守护进程启停：定期拉取 JHS 远端看板状态镜像，并将新增或变更的五态标签增量同步回本地 Stash 数据库。',
      fillGuide: '• 勾选（开启）：已启用上方 JHS 协同且启动了 stash-workers 容器时勾选，保存后 3 秒内自动拉起后台同步进程。\n• 不勾选（关闭）：无 JHS 服务或无需后台定时拉取同步时保持关闭（3 秒内自动优雅停止子进程）。',
      defaultWay: '默认不勾选（关闭）。',
      caution: '本组全部 4 个「常驻 Worker」开关均由独立的 stash-workers 容器（每 3 秒热轮询配置）托管运行；宿主机需已启动 stash-workers 容器且第 3 组填好「Stash API Key」才会执行后台同步写回。',
      antiRisk: false,
    },
    'workers.library_marker_enabled': {
      purpose: '控制 stash-workers 中的 stash_library_marker 守护进程启停：周期性对比本地已生成的 STRM 在库索引库（library_index_db）与 Stash 只读数据库，自动为本地 STRM 影视库已存在但 Stash 未打标的影片批量补打「已在库中」标签。',
      fillGuide: '• 勾选（开启）：已构建本地 STRM 索引库（/app/ext-db/stash-library/index.sqlite3）、挂载 Stash SQLite 只读库且配好 Stash API Key 时开启。\n• 不勾选（无外部 STRM 索引库时）：保持关闭即可（只要第 5 组勾选了「转存成功后自动打在库标签」，每次网页转存成功的影片依然会实时立即打标！）。',
      defaultWay: '默认不勾选（关闭）。',
      caution: '115 防风控安心提示：该打标器只读取本地 SQLite 索引文件（index.sqlite3 与 stash-go.sqlite）做纯数据库比对，绝不会去扫描 115 / CloudDrive2 FUSE 挂载目录，100% 零网盘风控风险！',
      antiRisk: true,
    },
    'workers.japanese_crawl_enabled': {
      purpose: '控制 stash-workers 中的 japanese_full_crawl 后台爬虫进程启停：自动从 123av 增量抓取日本影片分类（有码 censored、无码 uncensored、FC2）的新发片资料并导入 Stash 资料库。',
      fillGuide: '• 勾选（开启自动追新）：希望后台自动同步补充最新日本番号元数据卡片进 Stash 时勾选（需配好 Stash API Key，国内网络受限还需配好第 4 组出站代理）。\n• 不勾选（关闭）：暂停自动抓取新番号入库，仅使用现有资料库。',
      defaultWay: '默认不勾选（关闭）。保存后 stash-workers 容器会在 3 秒内自动启动或优雅终止该爬虫进程。',
      caution: '首次在新空库开启时会按分页检查点逐步入库影片卡片，属正常现象；随时取消勾选即可安全停止，下次开启从断点继续。',
      antiRisk: false,
    },
    'workers.performer_enrich_enabled': {
      purpose: '控制 stash-workers 中的 japanese_performer_enrich 守护进程启停：自动遍历 Stash 中来自 123av 的演员条目，为其补全缺失的原版日文汉字/假名姓名以及高清演员头像照片。',
      fillGuide: '• 勾选（开启）：导入 123av 影片后发现演员只有罗马音名字或缺少头像时勾选开启，后台会逐个自动美化补齐。\n• 不勾选（关闭）：无需自动更新演员名字和头像时保持关闭。',
      defaultWay: '默认不勾选（关闭）。已处理过的演员记录在本地 performer-enrich.sqlite3 状态库中，不会重复抓取。',
      caution: '同样需要第 3 组已填写有效的「Stash API Key」才能把补全后的演员头像与日文名写回 Stash。',
      antiRisk: false,
    },
    'workers.filter_confirm_threshold': {
      purpose: '防误触第一道安全阀：当点击「筛选全部转存 115」或「本分类全部转存 115」且预计匹配影片数超过此阈值时，前后端强制弹出琥珀色高风险二次确认弹窗（默认聚焦「取消」，且须手动勾选确认复选框才允许创建）。',
      fillGuide: '填整数部数（有效范围 10 ~ 10000）：',
      examples: [
        { tag: '标准推荐默认阈值', code: '500' },
        { tag: '严格防手滑模式', code: '200' },
      ],
      defaultWay: '默认值为 500 部（环境变量 STASH_115_FILTER_CONFIRM_THRESHOLD）；保存后 1 秒内前后端实时同步生效。',
      caution: '建议保持小于或等于下一项「单批筛选最大影片硬上限」；日常几十到几百部的有效筛选不会受高风险复选框打扰。',
      antiRisk: true,
    },
    'workers.max_filter_batch_size': {
      purpose: '防误触终极硬上限！单次「当前筛选」或「演员/厂商/标签/系列」批量任务允许入库的最大匹配影片数。超出此上限（如未设筛选条件误点全库十几万部、或在大分类标签页误点全部转存）将被前后端直接拦截（HTTP 409），绝不写入数据库或阻塞队列。',
      fillGuide: '填整数部数（有效范围 50 ~ 20000）：',
      examples: [
        { tag: '标准推荐硬上限', code: '2000' },
        { tag: '大批量整理临时放宽', code: '5000' },
      ],
      defaultWay: '默认值为 2000 部（环境变量 STASH_115_MAX_FILTER_BATCH_SIZE）；小于 50 或大于 20000 的输入会自动夹紧到安全区间 [50, 20000]。',
      caution: '115 防风控与队列健康提示：不建议长期调得过大；大范围影片建议结合关键词、日期或标签分批筛选处理，既便于核验候选磁链，也能保持 SQLite 与磁链索引队列秒级响应。',
      antiRisk: true,
    },
    'workers.shadow_readonly': {
      purpose: '全系统最高级别的“演练 / 防误操作安全锁”！开启后可照常浏览影片、解析预览磁链、修改保存系统设置与执行连通性自检，但所有产生外部副作用的真实写操作（115 离线转存、M3U8 下载、修改 JHS/Stash 标签、自动后处理、磁链预取及全部 4 个常驻 Worker）均被一键冻结拦截！',
      fillGuide: '• 不勾选（日常正常使用必须取消勾选！）：解除只读锁定，正常使用 115 离线转存、打标与下载功能。\n• 勾选（新机器迁移调试 / 灰度对账时开启）：刚迁到新机器想先测连接和预览磁链，又怕手滑提交真离线任务或改乱线上标签时临时勾选。',
      defaultWay: '默认不勾选（关闭）。开启时系统设置顶部横幅会变为醒目的琥珀色警告条提示“当前处于【影子只读保护模式】”。',
      caution: '若点击「转存到 115」提示“影子只读模式下已拦截”，来此处取消勾选并保存即可立即恢复！若此复选框本身呈灰色不可点选，说明宿主机环境变量设置了强制锁 STASH_115_SHADOW_MODE=true，需将宿主机环境变量改为 false 重启容器后才可在网页端自由开关。',
      antiRisk: true,
    },
    // === 7. AI 字幕与翻译（16 项）===
    'ai_subtitle.enabled': {
      purpose: '开启后由 stash-115 容器内置线程直接接管详情页「立即翻译此片」及定时自动翻译任务，无需额外部署宿主机脚本或 GPU 环境。如已使用外部宿主机 GPU 流水线，保持关闭即可互不冲突。',
      defaultWay: '默认关闭。填完下方接口并点「测试连通性」通过后再勾选保存即可 1 秒热生效。',
    },
    'ai_subtitle.mode': {
      purpose: '选择翻译引擎接入方式：「纯 API 模式」填 OpenAI 兼容 ASR + LLM URL 与 Key 即可零显卡直用；「自建一体化 Worker 模式」适合独立 GPU 服务器部署 subtitle-pipeline/worker/server.py。',
      defaultWay: '绝大多数无显卡或希望开箱即用的用户直接选「纯 API 模式」。',
    },
    'ai_subtitle.asr_url': {
      purpose: 'OpenAI 兼容语音转文字接口地址（支持基础 /v1 地址或完整 /v1/audio/transcriptions），把抽出的电影音轨识别为带时间轴的英/日原文。音频超 22MB 自动按 18 分钟分段无缝拼接。',
      defaultWay: 'Groq 免费高速：https://api.groq.com/openai/v1 ；OpenAI：https://api.openai.com/v1 ；或本地 Speaches/Faster-Whisper-Server。',
    },
    'ai_subtitle.asr_api_key': {
      purpose: '语音转文字服务（ASR）的 API Key，自动使用 Fernet 加密保存至 settings.json。',
      defaultWay: '填对应平台 Key；本地免鉴权 Whisper 服务可留空。',
    },
    'ai_subtitle.asr_model': {
      purpose: '调用 ASR 接口时传递的 model 参数名称，可点击右侧「获取模型」自动拉取站点模型列表选择。',
      defaultWay: '推荐支持 verbose_json 时间轴分段的 Whisper 模型：Groq 填 whisper-large-v3-turbo；OpenAI 填 whisper-1；或本地 Faster-Whisper-Server。',
    },
    'ai_subtitle.llm_url': {
      purpose: 'OpenAI 兼容对话补全接口地址（支持基础 /v1 地址或完整 /v1/chat/completions），将外语字幕逐批翻译为自然简体中文。',
      defaultWay: 'DeepSeek：https://api.deepseek.com/v1 ；OpenAI：https://api.openai.com/v1 ；本地 Ollama：http://host.docker.internal:11434/v1 。',
    },
    'ai_subtitle.llm_api_key': {
      purpose: '翻译大模型（LLM）的 API Key，自动使用 Fernet 加密保存。',
      defaultWay: '填 DeepSeek / OpenAI / OneAPI / 硅基流动 Key；本地 Ollama 免鉴权可留空。',
    },
    'ai_subtitle.llm_model': {
      purpose: '调用 LLM 接口时使用的模型名，可点击右侧「获取模型」自动拉取站点模型列表选择。',
      defaultWay: '如 deepseek-chat、gpt-4o-mini、qwen2.5:14b、Qwen/Qwen2.5-32B-Instruct 等。',
    },
    'ai_subtitle.llm_disable_thinking': {
      purpose: '开启后附带 chat_template_kwargs: { enable_thinking: false }，用于关闭本地 llama.cpp / vLLM 上 Qwen3/4 思考模型的推理链。',
      defaultWay: '默认关闭！接入 OpenAI / DeepSeek / 商业云 API 时请保持关闭，防止对方报 400 未知参数。',
    },
    'ai_subtitle.worker_url': {
      purpose: '自建一体化 GPU Worker（subtitle-pipeline/worker/server.py）根地址。',
      defaultWay: '如 http://192.168.1.50:13315（不带尾部斜杠）。',
    },
    'ai_subtitle.worker_token': {
      purpose: '可选：自建一体化 Worker 启用 WORKER_API_TOKEN 时的访问密钥（Bearer Token，Fernet 加密托管）。',
      defaultWay: '与 Worker 端 WORKER_API_TOKEN 保持一致；未启用鉴权时留空。',
    },
    'ai_subtitle.audio_proxy': {
      purpose: '仅用于抽取在线音频与调用海外 ASR/LLM API 的专用 HTTP/HTTPS 代理。',
      defaultWay: '留空自动沿用「网络与解析源」中的全局出站代理（两者皆空则直连）。',
    },
    'ai_subtitle.daily_auto_limit': {
      purpose: '内置执行器每天在自动时段内最多自动翻译的影片数（详情页手动点「立即翻译此片」不受限）。',
      defaultWay: '默认 0（仅响应手动点击）；填正整数（如 10~30）即可自动跑队列。',
    },
    'ai_subtitle.auto_start_hour': {
      purpose: '每日自动翻译窗口开始小时（0~23，支持跨夜如 22 到 8）。',
      defaultWay: '默认 22（晚上 22:00 开始）。',
    },
    'ai_subtitle.auto_end_hour': {
      purpose: '每日自动翻译窗口结束小时（0~23）。',
      defaultWay: '默认 8（次日早 08:00 停止）。',
    },
    'ai_subtitle.subtitle_tag_id': {
      purpose: '可选：译完生成 .zh.vtt 后，自动给影片追加的 Stash 标签数字 ID。',
      defaultWay: '打开 Stash 对应标签页，地址栏 /tags/数字 即为 ID；留空不自动打标。',
    },
  };

  let activeSettingsHelp = null;
  let backdropDismissedPopoverAt = 0;

  function safeHelpId(nameAttr) {
    return String(nameAttr || '').replace(/[^a-zA-Z0-9_-]/g, '-');
  }

  async function copyTextWithFeedback(text, btn, defaultLabel = '复制') {
    let ok = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch (_) {
        ok = false;
      }
    }
    if (!ok) {
      const ta = markOwnUi(document.createElement('textarea'));
      ta.value = text;
      ta.readOnly = true;
      ta.setAttribute('aria-hidden', 'true');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      ta.style.pointerEvents = 'none';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      try {
        ok = document.execCommand('copy');
      } catch (_) {
        ok = false;
      }
      ta.remove();
    }
    if (!ok) return;
    btn.textContent = '已复制 ✓';
    btn.classList.add('copied');
    if (btn._copyTimer) window.clearTimeout(btn._copyTimer);
    btn._copyTimer = window.setTimeout(() => {
      if (btn.isConnected) {
        btn.textContent = defaultLabel;
        btn.classList.remove('copied');
      }
    }, 1600);
  }

  function copyHelpExample(text, btn) {
    return copyTextWithFeedback(text, btn, '复制');
  }

  function closeActiveSettingsHelp() {
    if (!activeSettingsHelp) return;
    const current = activeSettingsHelp;
    activeSettingsHelp = null;
    if (typeof current.cleanup === 'function') current.cleanup();
    if (current.popover && current.popover.isConnected) current.popover.remove();
    if (current.btn) {
      current.btn.classList.remove('is-open');
      current.btn.setAttribute('aria-expanded', 'false');
    }
  }

  function positionActiveSettingsPopover() {
    if (!activeSettingsHelp) return;
    const { btn, popover, arrowEl, field } = activeSettingsHelp;
    if (!taskCenterOpen || !btn || !btn.isConnected || !popover || !popover.isConnected) {
      closeActiveSettingsHelp();
      return;
    }
    const modal = document.getElementById(taskCenterModalId);
    const scrollHost = modal ? modal.querySelector('.stash-task-center-body') : null;
    const btnRect = btn.getBoundingClientRect();
    if (btnRect.width === 0 && btnRect.height === 0) {
      closeActiveSettingsHelp();
      return;
    }
    if (scrollHost) {
      const bodyRect = scrollHost.getBoundingClientRect();
      const btnCenterY = btnRect.top + btnRect.height / 2;
      if (btnCenterY < bodyRect.top || btnCenterY > bodyRect.bottom) {
        closeActiveSettingsHelp();
        return;
      }
    }

    const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
    const vh = window.innerHeight || document.documentElement.clientHeight || 768;
    if (vw <= 640) {
      popover.dataset.placement = 'bottom-sheet';
      popover.style.left = '0px';
      popover.style.right = '0px';
      popover.style.bottom = '0px';
      popover.style.top = 'auto';
      popover.style.maxHeight = `${Math.min(520, Math.round(vh * 0.72))}px`;
      return;
    }
    popover.style.right = '';
    popover.style.bottom = '';
    const edgePad = 12;
    const vMargin = 14;
    const arrowGap = 10;
    const baseMaxH = Math.max(150, Math.min(420, vh - 28));
    popover.style.maxHeight = `${baseMaxH}px`;

    const popWidth = popover.offsetWidth || Math.min(420, vw - 24);
    const naturalHeight = popover.offsetHeight || 240;

    const fieldRect = field && field.isConnected ? field.getBoundingClientRect() : btnRect;
    const btnCenterX = btnRect.left + btnRect.width / 2;
    let popLeft = fieldRect.left;
    if (btnCenterX > popLeft + popWidth - 24) {
      popLeft = btnCenterX - popWidth + 32;
    } else if (btnCenterX < popLeft + 24) {
      popLeft = btnCenterX - 32;
    }
    const maxLeft = Math.max(edgePad, vw - popWidth - edgePad);
    popLeft = Math.min(Math.max(popLeft, edgePad), maxLeft);

    const spaceAbove = btnRect.top - arrowGap - vMargin;
    const spaceBelow = vh - btnRect.bottom - arrowGap - vMargin;
    const useTop = spaceAbove >= naturalHeight || spaceAbove >= spaceBelow;
    const placement = useTop ? 'top' : 'bottom';
    const availSpace = useTop ? spaceAbove : spaceBelow;
    const effectiveMaxH = Math.max(120, Math.min(baseMaxH, Math.floor(availSpace)));
    if (effectiveMaxH < baseMaxH) {
      popover.style.maxHeight = `${effectiveMaxH}px`;
    }
    const finalHeight = popover.offsetHeight || Math.min(naturalHeight, effectiveMaxH);
    let popTop = useTop
      ? btnRect.top - arrowGap - finalHeight
      : btnRect.bottom + arrowGap;
    popTop = Math.min(Math.max(popTop, vMargin), Math.max(vMargin, vh - vMargin - finalHeight));

    const hostRect = modal ? modal.getBoundingClientRect() : { left: 0, top: 0 };
    popover.dataset.placement = placement;
    popover.style.left = `${Math.round(popLeft - hostRect.left)}px`;
    popover.style.top = `${Math.round(popTop - hostRect.top)}px`;

    if (arrowEl) {
      const rawArrowX = btnCenterX - popLeft;
      const clampedArrowX = Math.min(Math.max(rawArrowX, 18), Math.max(18, popWidth - 18));
      arrowEl.style.left = `${Math.round(clampedArrowX)}px`;
    }
  }

  function createSettingsHelpPopover(nameAttr, labelText, doc) {
    const popover = markOwnUi(taskCenterElement('div', 'stash-settings-popover'));
    popover.id = `s115-help-${safeHelpId(nameAttr)}`;
    popover.dataset.placement = 'top';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-modal', 'false');
    popover.setAttribute('aria-label', `${labelText} 填法说明`);

    const arrowEl = taskCenterElement('div', 'stash-settings-popover-arrow');
    arrowEl.setAttribute('aria-hidden', 'true');
    popover.appendChild(arrowEl);

    const inner = taskCenterElement('div', 'stash-settings-popover-inner');
    const head = taskCenterElement('div', 'stash-settings-popover-head');
    head.appendChild(taskCenterElement('span', 'stash-settings-popover-title', `${labelText} · 填法说明`));
    const closeBtn = taskCenterElement('button', 'stash-settings-popover-close', '×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', `关闭「${labelText}」填法说明`);
    closeBtn.addEventListener('click', event => {
      event.stopPropagation();
      const triggerBtn = activeSettingsHelp && activeSettingsHelp.btn;
      closeActiveSettingsHelp();
      if (triggerBtn && triggerBtn.isConnected) triggerBtn.focus();
    });
    head.appendChild(closeBtn);
    inner.appendChild(head);

    const body = taskCenterElement('div', 'stash-settings-popover-body');
    const appendSection = (numTitle, bodyText, isRisk = false, examples = null) => {
      if (!bodyText && !(examples && examples.length)) return;
      const sec = taskCenterElement('div', 'stash-settings-popover-sec' + (isRisk ? ' is-risk' : ''));
      sec.appendChild(taskCenterElement('span', 'stash-settings-popover-sec-title', numTitle));
      if (bodyText) sec.appendChild(taskCenterElement('span', 'stash-settings-popover-sec-text', bodyText));
      if (Array.isArray(examples) && examples.length) {
        const list = taskCenterElement('div', 'stash-settings-help-examples');
        examples.forEach(ex => {
          const row = taskCenterElement('div', 'stash-settings-help-example');
          if (ex.tag) row.appendChild(taskCenterElement('span', 'stash-settings-help-ex-tag', ex.tag));
          row.appendChild(taskCenterElement('code', 'stash-settings-help-ex-code', ex.code));
          if (ex.copyable !== false) {
            const copyBtn = taskCenterElement('button', 'stash-settings-help-copy', '复制');
            copyBtn.type = 'button';
            copyBtn.setAttribute('aria-label', `复制示例 ${ex.code}`);
            copyBtn.addEventListener('click', event => {
              event.stopPropagation();
              copyHelpExample(ex.code, copyBtn);
            });
            row.appendChild(copyBtn);
          }
          list.appendChild(row);
        });
        sec.appendChild(list);
      }
      body.appendChild(sec);
    };

    appendSection('① 作用说明：', doc.purpose);
    appendSection('② 具体填法与示例：', doc.fillGuide, false, doc.examples);
    appendSection('③ 获取方式 / 默认行为：', doc.defaultWay);
    appendSection('④ 注意事项 / 防踩坑：', doc.caution, Boolean(doc.antiRisk));
    inner.appendChild(body);
    popover.appendChild(inner);
    return { popover, arrowEl };
  }

  function openSettingsHelpPopover(nameAttr, labelText, fieldEl, btn, doc) {
    closeActiveSettingsHelp();
    const modal = ensureTaskCenterModal();
    const { popover, arrowEl } = createSettingsHelpPopover(nameAttr, labelText, doc);
    modal.appendChild(popover);
    btn.classList.add('is-open');
    btn.setAttribute('aria-expanded', 'true');

    const scrollHost = modal.querySelector('.stash-task-center-body');
    let rafId = 0;
    const scheduleReposition = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        positionActiveSettingsPopover();
      });
    };
    const onOutsidePointerDown = event => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (popover.contains(target)) return;
      if (btn.contains(target)) return;
      if (target instanceof Element && target.closest('.stash-settings-help-btn')) return;
      if (fieldEl && fieldEl.contains(target)) return;
      if (target === modal) backdropDismissedPopoverAt = Date.now();
      closeActiveSettingsHelp();
    };

    if (scrollHost) scrollHost.addEventListener('scroll', scheduleReposition, { passive: true });
    window.addEventListener('resize', scheduleReposition, { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', scheduleReposition, { passive: true });
      window.visualViewport.addEventListener('scroll', scheduleReposition, { passive: true });
    }
    document.addEventListener('pointerdown', onOutsidePointerDown, true);

    const cleanup = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (scrollHost) scrollHost.removeEventListener('scroll', scheduleReposition);
      window.removeEventListener('resize', scheduleReposition);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', scheduleReposition);
        window.visualViewport.removeEventListener('scroll', scheduleReposition);
      }
      document.removeEventListener('pointerdown', onOutsidePointerDown, true);
    };

    activeSettingsHelp = { key: nameAttr, btn, popover, arrowEl, field: fieldEl, cleanup };
    positionActiveSettingsPopover();
    scheduleReposition();
  }

  function createSettingsHelpButton(nameAttr, labelText, fieldEl) {
    const doc = SETTINGS_HELP_DOCS[nameAttr];
    if (!doc) return null;
    const btn = taskCenterElement('button', 'stash-settings-help-btn', '?');
    btn.type = 'button';
    btn.dataset.helpFor = nameAttr;
    btn.setAttribute('aria-label', `查看「${labelText}」填法说明`);
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', `s115-help-${safeHelpId(nameAttr)}`);
    btn.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (activeSettingsHelp && activeSettingsHelp.key === nameAttr) {
        closeActiveSettingsHelp();
        return;
      }
      openSettingsHelpPopover(nameAttr, labelText, fieldEl, btn, doc);
    });
    return btn;
  }

  function attachFieldMeta(field, groupKey, nameAttr, labelText, hintText, labelRow) {
    const doc = SETTINGS_HELP_DOCS[nameAttr] || {};
    field.dataset.fieldName = nameAttr;
    field.dataset.fieldGroup = groupKey;
    field.dataset.searchIndex = [
      labelText,
      nameAttr,
      hintText || '',
      doc.purpose || '',
    ].join(' ').toLowerCase();
    if (labelRow) {
      const hitBadge = taskCenterElement('span', 's115-collapsed-hit-badge', '所属主开关未开启');
      hitBadge.hidden = true;
      hitBadge.dataset.collapsedHitBadge = '1';
      labelRow.appendChild(hitBadge);
    }
    return field;
  }

  function buildSecretField(groupKey, labelText, nameAttr, secretMeta, hintText = '') {
    const field = taskCenterElement('div', 'stash-settings-field');
    const configured = Boolean(secretMeta && secretMeta.configured);
    const inputId = `s115-cfg-${safeHelpId(nameAttr)}`;
    const labelRow = taskCenterElement('div', 'stash-settings-label-row');
    const topLabel = taskCenterElement('label', '', labelText);
    topLabel.htmlFor = inputId;
    labelRow.appendChild(topLabel);
    const helpBtn = createSettingsHelpButton(nameAttr, labelText, field);
    if (helpBtn) labelRow.appendChild(helpBtn);
    const badge = taskCenterElement(
      'span',
      `stash-settings-secret-badge ${configured ? 'ok' : 'empty'}`,
      configured ? '● 已配置 ******' : '○ 未配置',
    );
    labelRow.appendChild(badge);
    field.appendChild(labelRow);

    const row = taskCenterElement('div', 'stash-settings-secret-row');
    const input = document.createElement('input');
    input.id = inputId;
    input.type = 'password';
    input.name = nameAttr;
    input.autocomplete = 'new-password';
    input.placeholder = configured ? '已安全保存（留空保持原密钥不变）' : '输入新密钥…';
    row.appendChild(input);

    const clearWrap = taskCenterElement('label', 's115-secret-clear-pill');
    const clearBox = document.createElement('input');
    clearBox.type = 'checkbox';
    clearBox.className = 's115-switch-input';
    clearBox.dataset.clearFor = nameAttr;
    const clearTextFull = taskCenterElement('span', 's115-secret-clear-full', '清空密钥');
    const clearTextShort = taskCenterElement('span', 's115-secret-clear-short', '清空');
    clearBox.addEventListener('change', () => {
      clearWrap.classList.toggle('is-clearing', clearBox.checked);
      clearTextFull.textContent = clearBox.checked ? '保存后清除' : '清空密钥';
      clearTextShort.textContent = clearBox.checked ? '待清除' : '清空';
    });
    clearWrap.append(clearBox, clearTextFull, clearTextShort);
    row.appendChild(clearWrap);
    field.appendChild(row);
    if (hintText) field.appendChild(taskCenterElement('div', 'stash-settings-hint', hintText));
    return attachFieldMeta(field, groupKey, nameAttr, labelText, hintText, labelRow);
  }

  function buildTextField(groupKey, labelText, nameAttr, value, hintText = '', opts = {}) {
    const field = taskCenterElement('div', 'stash-settings-field' + (opts.full ? ' full' : ''));
    const inputId = `s115-cfg-${safeHelpId(nameAttr)}`;
    const labelRow = taskCenterElement('div', 'stash-settings-label-row');
    const lbl = taskCenterElement('label', '', labelText);
    lbl.htmlFor = inputId;
    labelRow.appendChild(lbl);
    const helpBtn = createSettingsHelpButton(nameAttr, labelText, field);
    if (helpBtn) labelRow.appendChild(helpBtn);
    const input = opts.textarea ? document.createElement('textarea') : document.createElement('input');
    input.id = inputId;
    if (!opts.textarea) input.type = opts.type || 'text';
    if (opts.min !== undefined) input.min = String(opts.min);
    if (opts.max !== undefined) input.max = String(opts.max);
    if (opts.placeholder) input.placeholder = opts.placeholder;
    if (opts.readOnly) {
      input.readOnly = true;
      input.setAttribute('aria-readonly', 'true');
      input.style.opacity = '0.72';
      input.style.cursor = 'not-allowed';
    }
    input.name = nameAttr;
    input.value = value ?? '';
    field.append(labelRow, input);
    if (hintText) field.appendChild(taskCenterElement('div', 'stash-settings-hint', hintText));
    return attachFieldMeta(field, groupKey, nameAttr, labelText, hintText, labelRow);
  }

  function buildCheckField(groupKey, labelText, nameAttr, checked, hintText = '', full = true) {
    const field = taskCenterElement(
      'div',
      'stash-settings-field s115-toggle-card' + (full ? ' full' : '') + (checked ? ' is-checked' : ''),
    );
    const inputId = `s115-cfg-${safeHelpId(nameAttr)}`;
    const mainRow = taskCenterElement('div', 's115-toggle-row');
    const textCol = taskCenterElement('div', 's115-toggle-copy');
    const labelRow = taskCenterElement('div', 'stash-settings-label-row');

    // Title <label> contains ONLY text; ? helpBtn is strictly outside <label> as a sibling!
    const titleLabel = taskCenterElement('label', 's115-toggle-title', labelText);
    titleLabel.htmlFor = inputId;
    labelRow.appendChild(titleLabel);
    const helpBtn = createSettingsHelpButton(nameAttr, labelText, field);
    if (helpBtn) labelRow.appendChild(helpBtn);

    textCol.appendChild(labelRow);
    if (hintText) textCol.appendChild(taskCenterElement('div', 'stash-settings-hint', hintText));

    const switchLabel = taskCenterElement('label', 's115-switch');
    switchLabel.htmlFor = inputId;
    const input = document.createElement('input');
    input.id = inputId;
    input.type = 'checkbox';
    input.name = nameAttr;
    input.className = 's115-switch-input';
    input.checked = Boolean(checked);
    input.addEventListener('change', () => {
      field.classList.toggle('is-checked', input.checked);
    });
    const track = taskCenterElement('span', 's115-switch-track');
    track.setAttribute('aria-hidden', 'true');
    track.appendChild(taskCenterElement('span', 's115-switch-thumb'));
    switchLabel.append(input, track);

    mainRow.append(textCol, switchLabel);
    field.appendChild(mainRow);
    return attachFieldMeta(field, groupKey, nameAttr, labelText, hintText, labelRow);
  }

  function buildSelectField(groupKey, labelText, nameAttr, currentValue, choices, hintText = '') {
    const field = taskCenterElement('div', 'stash-settings-field');
    const inputId = `s115-cfg-${safeHelpId(nameAttr)}`;
    const labelRow = taskCenterElement('div', 'stash-settings-label-row');
    const lbl = taskCenterElement('label', '', labelText);
    lbl.htmlFor = inputId;
    labelRow.appendChild(lbl);
    const helpBtn = createSettingsHelpButton(nameAttr, labelText, field);
    if (helpBtn) labelRow.appendChild(helpBtn);
    const sel = document.createElement('select');
    sel.id = inputId;
    sel.name = nameAttr;
    choices.forEach(([val, text]) => {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = text;
      if (String(currentValue) === String(val)) opt.selected = true;
      sel.appendChild(opt);
    });
    field.append(labelRow, sel);
    if (hintText) field.appendChild(taskCenterElement('div', 'stash-settings-hint', hintText));
    return attachFieldMeta(field, groupKey, nameAttr, labelText, hintText, labelRow);
  }

  function collectSettingsPayloadFromForm(panel) {
    const val = name => {
      const el = panel.querySelector(`[name="${name}"]`);
      return el ? el.value.trim() : '';
    };
    const num = (name, fallback) => {
      const raw = val(name);
      if (raw === '') return fallback;
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : fallback;
    };
    const chk = name => {
      const el = panel.querySelector(`[name="${name}"]`);
      return Boolean(el && el.checked);
    };
    const secretVal = name => {
      const clearEl = panel.querySelector(`[data-clear-for="${name}"]`);
      if (clearEl && clearEl.checked) return { clear: true };
      const raw = val(name);
      return raw ? raw : '******';
    };

    const jpSources = [];
    if (chk('sources.src_sukebei')) jpSources.push('sukebei');
    if (chk('sources.src_u9a9')) jpSources.push('u9a9');

    const mappingsRaw = val('paths.stash_media_mappings');
    const mappings = [];
    mappingsRaw.split('\n').forEach(line => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const parts = trimmed.split('=>');
      if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
        mappings.push({
          host_or_fuse_prefix: parts[0].trim(),
          stash_container_prefix: parts[1].trim(),
        });
      }
    });

    const originsRaw = val('stash.extra_allowed_origins');
    const extraOrigins = originsRaw
      .split(/[\n,]+/)
      .map(s => s.trim())
      .filter(Boolean);

    return {
      settings: {
        cd2: {
          enabled: chk('cd2.enabled'),
          grpc_addr: val('cd2.grpc_addr'),
          auth_mode: val('cd2.auth_mode') || 'api_token',
          api_token: secretVal('cd2.api_token'),
          username: val('cd2.username'),
          password: secretVal('cd2.password'),
          sqlite_db_path: val('cd2.sqlite_db_path'),
          cloud_root: val('cd2.cloud_root'),
        },
        paths: {
          cd2_fuse_mount_root: val('paths.cd2_fuse_mount_root'),
          offline_drop_rel: val('paths.offline_drop_rel'),
          scrape_dirs: {
            source_rel: val('paths.source_rel'),
            ads_rel: val('paths.ads_rel'),
            output_rel: val('paths.output_rel'),
            quarantine_rel: val('paths.quarantine_rel'),
          },
          stash_media_mappings: mappings,
          m3u8_output_dir: val('paths.m3u8_output_dir'),
          m3u8_display_label: val('paths.m3u8_display_label'),
        },
        stash: {
          graphql_url: val('stash.graphql_url'),
          api_key: secretVal('stash.api_key'),
          sqlite_ro_path: val('stash.sqlite_ro_path'),
          trust_same_origin_proxy: chk('stash.trust_same_origin_proxy'),
          extra_allowed_origins: extraOrigins,
        },
        network: {
          proxy_url: val('network.proxy_url'),
          flaresolverr_url: val('network.flaresolverr_url'),
          enable_western_playback: chk('network.enable_western_playback'),
          enable_missav: chk('network.enable_missav'),
          enable_m3u8: chk('network.enable_m3u8'),
          m3u8_download_timeout: num('network.m3u8_download_timeout', 21600),
        },
        sources: {
          japanese_sources: jpSources.length ? jpSources : ['sukebei', 'u9a9'],
          u9a9_base_url: val('sources.u9a9_base_url'),
          magnet_worker_enabled: chk('sources.magnet_worker_enabled'),
          prefetch_enabled: chk('sources.prefetch_enabled'),
          prefetch_batch: num('sources.prefetch_batch', 1000),
          firecrawl_api_key: secretVal('sources.firecrawl_api_key'),
        },
        postprocess: {
          enabled: chk('postprocess.enabled'),
          driver: val('postprocess.driver') || 'none',
          delay_seconds: num('postprocess.delay_seconds', 600),
          poll_seconds: num('postprocess.poll_seconds', 15),
          cleanup_cmd: val('postprocess.cleanup_cmd'),
          normalize_cmd: val('postprocess.normalize_cmd'),
          pipeline_cmd: val('postprocess.pipeline_cmd'),
          webhook_url: val('postprocess.webhook_url'),
        },
        library_marker: {
          enabled: chk('library_marker.enabled'),
          tag_name: val('library_marker.tag_name') || '已在库中',
        },
        jhs: {
          enabled: chk('jhs.enabled'),
          primary_url: val('jhs.primary_url'),
          fallback_url: val('jhs.fallback_url'),
          tls_hostname: val('jhs.tls_hostname'),
          username: val('jhs.username') || 'admin',
          password: secretVal('jhs.password'),
        },
        workers: {
          filter_confirm_threshold: num('workers.filter_confirm_threshold', 500),
          max_filter_batch_size: num('workers.max_filter_batch_size', 2000),
          shadow_readonly: chk('workers.shadow_readonly'),
          jhs_sync_enabled: chk('workers.jhs_sync_enabled'),
          library_marker_enabled: chk('workers.library_marker_enabled'),
          japanese_crawl_enabled: chk('workers.japanese_crawl_enabled'),
          performer_enrich_enabled: chk('workers.performer_enrich_enabled'),
        },
        ai_subtitle: {
          enabled: chk('ai_subtitle.enabled'),
          mode: val('ai_subtitle.mode') || 'api',
          asr_url: val('ai_subtitle.asr_url'),
          asr_api_key: secretVal('ai_subtitle.asr_api_key'),
          asr_model: val('ai_subtitle.asr_model') || 'whisper-large-v3-turbo',
          llm_url: val('ai_subtitle.llm_url'),
          llm_api_key: secretVal('ai_subtitle.llm_api_key'),
          llm_model: val('ai_subtitle.llm_model'),
          llm_disable_thinking: chk('ai_subtitle.llm_disable_thinking'),
          worker_url: val('ai_subtitle.worker_url'),
          worker_token: secretVal('ai_subtitle.worker_token'),
          audio_proxy: val('ai_subtitle.audio_proxy'),
          daily_auto_limit: num('ai_subtitle.daily_auto_limit', 0),
          auto_start_hour: num('ai_subtitle.auto_start_hour', 22),
          auto_end_hour: num('ai_subtitle.auto_end_hour', 8),
          subtitle_tag_id: val('ai_subtitle.subtitle_tag_id'),
        },
      },
    };
  }

  function snapshotNormalizedFieldMap(panel) {
    const map = new Map();
    panel.querySelectorAll('.stash-settings-field[data-field-name]').forEach(field => {
      const name = field.dataset.fieldName;
      const group = field.dataset.fieldGroup || 'cd2';
      const el = panel.querySelector(`[name="${name}"]`);
      const clearEl = panel.querySelector(`[data-clear-for="${name}"]`);
      let serialized = '';
      if (clearEl) {
        serialized = clearEl.checked ? '__CLEAR__' : (el && el.value.trim() ? `__SET__:${el.value.trim()}` : '__KEEP__');
      } else if (el && el.type === 'checkbox') {
        serialized = el.checked ? '1' : '0';
      } else if (el) {
        serialized = el.value.trim();
      }
      map.set(name, { group, value: serialized });
    });
    return map;
  }

  function updateSettingsDirtyState(panel) {
    const modal = document.getElementById(taskCenterModalId);
    if (!modal || !panel || !settingsBaselineMap) return;
    const currentMap = snapshotNormalizedFieldMap(panel);
    let dirtyCount = 0;
    const dirtyGroups = new Set();
    currentMap.forEach((entry, name) => {
      const base = settingsBaselineMap.get(name);
      if (base && base.value !== entry.value) {
        dirtyCount += 1;
        dirtyGroups.add(entry.group);
      }
    });

    modal.querySelectorAll('[data-dirty-dot-for]').forEach(dot => {
      dot.hidden = !dirtyGroups.has(dot.dataset.dirtyDotFor);
    });

    const statusEl = modal.querySelector('[data-save-feedback]');
    const wbFooter = modal.querySelector('.s115-wb-footer');
    const resetBtn = modal.querySelector('[data-settings-reset]');
    if (resetBtn) resetBtn.disabled = dirtyCount === 0;
    if (wbFooter) wbFooter.classList.remove('has-save-error');
    if (statusEl) {
      statusEl.classList.remove('is-error');
      statusEl.classList.toggle('is-dirty', dirtyCount > 0);
      statusEl.classList.toggle('is-saved', dirtyCount === 0 && Boolean(settingsSaveFeedbackText));
      let fullMsg = '✓ 所有配置已同步（保存后 1 秒内热重载生效）';
      let shortMsg = '✓ 已同步';
      if (dirtyCount > 0) {
        fullMsg = `● 未保存更改 (${dirtyCount} 项)`;
        shortMsg = `● 待保存 (${dirtyCount})`;
      } else if (settingsSaveFeedbackText) {
        fullMsg = settingsSaveFeedbackText;
        shortMsg = settingsSaveFeedbackText.startsWith('✓') ? '✓ 已保存并热重载' : settingsSaveFeedbackText;
      }
      statusEl.replaceChildren(
        taskCenterElement('span', 's115-dirty-full', fullMsg),
        taskCenterElement('span', 's115-dirty-short', shortMsg),
      );
    }
  }

  function syncSettingsVisibility(panel) {
    if (!panel || !panel.querySelector('.stash-settings-wrap')) return;
    const chk = name => Boolean(panel.querySelector(`[name="${name}"]`)?.checked);
    const val = name => (panel.querySelector(`[name="${name}"]`)?.value || '').trim();

    const drawers = panel._drawerState || {};
    const cd2Enabled = chk('cd2.enabled');
    const authMode = val('cd2.auth_mode') || 'api_token';
    const postEnabled = chk('postprocess.enabled');
    const postDriver = val('postprocess.driver') || 'none';
    const lmEnabled = chk('library_marker.enabled');
    const trustProxy = chk('stash.trust_same_origin_proxy');
    const enableM3u8 = chk('network.enable_m3u8');
    const enableMissav = chk('network.enable_missav');
    const prefetchEnabled = chk('sources.prefetch_enabled');
    const jhsEnabled = chk('jhs.enabled');
    const aiSubMode = val('ai_subtitle.mode') || 'api';

    // Compute natural progressive-disclosure collapsed state for each of the 74 fields
    const collapsedByRule = new Set();

    // Rule 1: CD2 enabled & auth_mode
    const cd2ShowDetails = cd2Enabled || Boolean(drawers.cd2Prefill);
    if (!cd2ShowDetails) {
      ['cd2.grpc_addr', 'cd2.auth_mode', 'cd2.api_token', 'cd2.username', 'cd2.password', 'cd2.sqlite_db_path', 'cd2.cloud_root']
        .forEach(k => collapsedByRule.add(k));
    } else {
      if (authMode !== 'api_token') collapsedByRule.add('cd2.api_token');
      if (authMode !== 'password') {
        collapsedByRule.add('cd2.username');
        collapsedByRule.add('cd2.password');
      }
      if (authMode !== 'sqlite_legacy') collapsedByRule.add('cd2.sqlite_db_path');
    }

    // Rule 2: Paths advanced FUSE & scrape dirs drawer
    const pathsAdvOpen = postEnabled || Boolean(val('paths.stash_media_mappings')) || Boolean(drawers.pathsAdv);
    if (!pathsAdvOpen) {
      ['paths.cd2_fuse_mount_root', 'paths.source_rel', 'paths.ads_rel', 'paths.output_rel', 'paths.quarantine_rel', 'paths.stash_media_mappings']
        .forEach(k => collapsedByRule.add(k));
    }

    // Rule 3: Stash extra_allowed_origins drawer
    const originsOpen = !trustProxy || Boolean(val('stash.extra_allowed_origins')) || Boolean(drawers.stashOrigins);
    if (!originsOpen) collapsedByRule.add('stash.extra_allowed_origins');

    // Rule 4: Network & Sources dependent inputs
    if (!enableM3u8) collapsedByRule.add('network.m3u8_download_timeout');
    if (!prefetchEnabled) collapsedByRule.add('sources.prefetch_batch');

    // Rule 5: Library Marker & Postprocess driver matrix
    if (!lmEnabled) collapsedByRule.add('library_marker.tag_name');
    if (!postEnabled) {
      ['postprocess.driver', 'postprocess.delay_seconds', 'postprocess.poll_seconds',
       'postprocess.cleanup_cmd', 'postprocess.normalize_cmd', 'postprocess.pipeline_cmd', 'postprocess.webhook_url']
        .forEach(k => collapsedByRule.add(k));
    } else if (postDriver === 'none') {
      ['postprocess.delay_seconds', 'postprocess.poll_seconds',
       'postprocess.cleanup_cmd', 'postprocess.normalize_cmd', 'postprocess.pipeline_cmd', 'postprocess.webhook_url']
        .forEach(k => collapsedByRule.add(k));
    } else if (postDriver === 'webhook') {
      ['postprocess.cleanup_cmd', 'postprocess.normalize_cmd', 'postprocess.pipeline_cmd']
        .forEach(k => collapsedByRule.add(k));
    } else if (postDriver === 'command_hook') {
      collapsedByRule.add('postprocess.webhook_url');
    }

    // Rule 7: AI Subtitle mode toggle (API fields vs all-in-one Worker URL)
    if (aiSubMode === 'worker') {
      ['ai_subtitle.asr_url', 'ai_subtitle.asr_api_key', 'ai_subtitle.asr_model',
       'ai_subtitle.llm_url', 'ai_subtitle.llm_api_key', 'ai_subtitle.llm_model',
       'ai_subtitle.llm_disable_thinking'].forEach(k => collapsedByRule.add(k));
    } else {
      collapsedByRule.add('ai_subtitle.worker_url');
      collapsedByRule.add('ai_subtitle.worker_token');
    }

    // Rule 6: JHS enabled & secondary failover/SNI drawer
    if (!jhsEnabled) {
      ['jhs.primary_url', 'jhs.fallback_url', 'jhs.tls_hostname', 'jhs.username', 'jhs.password']
        .forEach(k => collapsedByRule.add(k));
    } else {
      const jhsAdvOpen = Boolean(val('jhs.fallback_url')) || Boolean(val('jhs.tls_hostname')) || Boolean(drawers.jhsAdv);
      if (!jhsAdvOpen) {
        collapsedByRule.add('jhs.fallback_url');
        collapsedByRule.add('jhs.tls_hostname');
      }
    }

    const q = settingsSearchQuery.trim().toLowerCase();
    const searchBanner = panel.querySelector('[data-search-banner]');
    const searchBannerText = panel.querySelector('[data-search-banner-text]');

    // Update auxiliary drawer buttons & inline hints
    const setAux = (sel, visible, text = '') => {
      const el = panel.querySelector(sel);
      if (!el) return;
      el.hidden = Boolean(q) || !visible;
      if (text) el.textContent = text;
    };
    setAux('[data-drawer-btn="cd2Prefill"]', !cd2Enabled, drawers.cd2Prefill ? '▾ 收起 CD2 连接预填项' : '▸ CD2 离线转存已关闭 · 点击展开预填连接参数');
    setAux('[data-cd2-actions]', cd2ShowDetails);
    setAux(
      '[data-drawer-btn="pathsAdv"]',
      !(postEnabled || Boolean(val('paths.stash_media_mappings'))),
      drawers.pathsAdv ? '▾ 收起高级 FUSE 与后处理目录映射' : '▸ 展开高级 FUSE 与后处理目录映射（未启用自动后处理时保持默认即可）',
    );
    setAux(
      '[data-drawer-btn="stashOrigins"]',
      trustProxy && !val('stash.extra_allowed_origins'),
      drawers.stashOrigins ? '▾ 收起高级跨域直连白名单' : '▸ 展开高级跨域直连白名单（同源网关模式下无需填写）',
    );
    setAux('[data-hint="missav-flare"]', enableMissav && !val('network.flaresolverr_url'));
    setAux('[data-hint="post-driver-none"]', postEnabled && postDriver === 'none');
    setAux(
      '[data-drawer-btn="jhsAdv"]',
      jhsEnabled && !val('jhs.fallback_url') && !val('jhs.tls_hostname'),
      drawers.jhsAdv ? '▾ 收起容灾备用地址与高级 TLS SNI' : '▸ 展开容灾备用地址与高级 TLS SNI（单地址常规部署无需填写）',
    );
    panel.querySelectorAll('.s115-subcard-title').forEach(h => { h.hidden = Boolean(q); });

    let totalMatches = 0;
    const matchedGroups = new Set();

    panel.querySelectorAll('.stash-settings-field[data-field-name]').forEach(field => {
      const name = field.dataset.fieldName;
      const group = field.dataset.fieldGroup;
      const naturallyCollapsed = collapsedByRule.has(name);
      const hitBadge = field.querySelector('[data-collapsed-hit-badge]');
      if (q) {
        const matched = (field.dataset.searchIndex || '').includes(q);
        field.hidden = !matched;
        if (hitBadge) hitBadge.hidden = !(matched && naturallyCollapsed);
        if (matched) {
          totalMatches += 1;
          matchedGroups.add(group);
        }
      } else {
        field.hidden = naturallyCollapsed;
        if (hitBadge) hitBadge.hidden = true;
      }
    });

    panel.querySelectorAll('.stash-settings-group[data-settings-group]').forEach(sec => {
      const gKey = sec.dataset.settingsGroup;
      if (q) {
        sec.hidden = !matchedGroups.has(gKey);
      } else {
        sec.hidden = gKey !== activeSettingsGroup;
      }
    });

    if (searchBanner && searchBannerText) {
      searchBanner.hidden = !q;
      if (q) {
        searchBannerText.textContent = totalMatches > 0
          ? `跨分组检索“${settingsSearchQuery.trim()}”：共匹配到 ${totalMatches} 项配置（跨 ${matchedGroups.size} 个分组）`
          : `未找到与“${settingsSearchQuery.trim()}”匹配的配置项，请尝试搜索英文键名或用途关键词`;
      }
    }
  }

  async function saveWorkbenchSettings(panel, btnSave, statusEl) {
    if (!panel || !panel.querySelector('.stash-settings-wrap')) return;
    const wbModal = document.getElementById(taskCenterModalId);
    const wbFooter = wbModal ? wbModal.querySelector('.s115-wb-footer') : null;
    const footerSaveBtn = btnSave || (wbModal && wbModal.querySelector('[data-settings-save]'));
    const miniSaveBtn = wbModal ? wbModal.querySelector('[data-mobile-save-mini]') : null;
    if ((footerSaveBtn && footerSaveBtn.disabled) || (miniSaveBtn && miniSaveBtn.disabled)) return;
    closeActiveSettingsHelp();
    if (footerSaveBtn) footerSaveBtn.disabled = true;
    if (miniSaveBtn) miniSaveBtn.disabled = true;
    if (wbFooter) wbFooter.classList.remove('has-save-error');
    if (statusEl) {
      statusEl.classList.remove('is-dirty', 'is-error', 'is-saved');
      statusEl.textContent = '正在原子写入 settings.json 并触发 1 秒热重载…';
    }
    try {
      const body = collectSettingsPayloadFromForm(panel);
      const res = await fetchJson('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(body),
      });
      settingsState = res;
      const changed = (res.changed_keys || []).length
        ? `已更新字段：${res.changed_keys.join(', ')}`
        : '配置无变更（已保持原密钥）';
      settingsSaveFeedbackText = `✓ 保存成功并已热重载生效！${changed}`;
      await loadUiBootstrap(true);
      renderSettingsPanel(panel, res);
    } catch (err) {
      const hint401 = err && err.status === 401
        ? '（新环境请先在 Stash 安全设置中启用登录密码并重新登录）'
        : '';
      if (wbFooter) wbFooter.classList.add('has-save-error');
      if (statusEl) {
        statusEl.classList.add('is-dirty', 'is-error');
        statusEl.textContent = `保存失败：${err.message}${hint401}`;
      }
      if (wbModal && wbModal.classList.contains('is-keyboard-open')) {
        if (document.activeElement instanceof HTMLElement && wbModal.contains(document.activeElement)) {
          document.activeElement.blur();
        }
        wbModal.classList.remove('is-keyboard-open');
        const wbDialog = wbModal.querySelector('.stash-task-center-dialog');
        if (wbDialog) wbDialog.style.height = '';
      }
    } finally {
      if (footerSaveBtn) footerSaveBtn.disabled = false;
      if (miniSaveBtn) miniSaveBtn.disabled = false;
    }
  }

  async function loadAndRenderSettings(force = false) {
    const modal = ensureTaskCenterModal();
    const panel = modal.querySelector('[data-tab-panel="settings"]');
    if (!panel) return;
    if (settingsLoading) return;
    if (!force && settingsState) {
      if (!panel.querySelector('.stash-settings-wrap')) {
        renderSettingsPanel(panel, settingsState);
      } else {
        syncSettingsVisibility(panel);
        updateSettingsDirtyState(panel);
      }
      return;
    }
    settingsLoading = true;
    closeActiveSettingsHelp();
    panel.replaceChildren(taskCenterElement('div', 'stash-task-center-meta', '正在加载 7 组 74 项配置工作台…'));
    try {
      const payload = await fetchJson('/api/settings');
      settingsState = payload;
      settingsSaveFeedbackText = '';
      updateWorkbenchServiceStatusPill();
      renderSettingsPanel(panel, payload);
    } catch (error) {
      const msg = error && error.status === 401
        ? '无法加载系统设置（HTTP 401 未登录认证）：新环境请先在 Stash「设置 -> 安全 (Settings -> Security)」中启用登录用户名与密码并重新登录（或配置 STASH_API_KEY），然后再访问系统设置。'
        : `无法加载系统设置：${error.message}`;
      panel.replaceChildren(taskCenterElement('div', 'stash-task-center-error', msg));
    } finally {
      settingsLoading = false;
    }
  }

  function renderSettingsPanel(panel, payload) {
    closeActiveSettingsHelp();
    panel.replaceChildren();
    panel._drawerState = { cd2Prefill: false, pathsAdv: false, stashOrigins: false, jhsAdv: false };

    const s = payload.settings || {};
    const meta = payload.meta || {};
    const cd2 = s.cd2 || {};
    const paths = s.paths || {};
    const scrape = paths.scrape_dirs || {};
    const stash = s.stash || {};
    const net = s.network || {};
    const src = s.sources || {};
    const pp = s.postprocess || {};
    const lm = s.library_marker || {};
    const jhs = s.jhs || {};
    const wk = s.workers || {};
    const aiSub = s.ai_subtitle || {};

    const wrap = taskCenterElement('div', 'stash-settings-wrap');

    const isShadow = Boolean(meta.forced_shadow_mode || meta.shadow_readonly);
    const bannerText = isShadow
      ? '当前处于【影子只读保护模式】：配置保存与连通性自检正常可用，所有 115 离线投递、后台爬虫与自动后处理写操作均已被安全锁定拦截。'
      : '统一配置工作台：保存后 1 秒内热重载生效（免重启容器）。所有密钥均在后端 0600 隔离加密托管，前端仅展示状态胶囊且留空不会覆盖原密钥。';
    wrap.appendChild(taskCenterElement('div', 'stash-settings-banner' + (isShadow ? ' warn' : ''), bannerText));

    const searchBanner = taskCenterElement('div', 's115-search-banner');
    searchBanner.hidden = true;
    searchBanner.dataset.searchBanner = '1';
    const searchBannerText = taskCenterElement('span', '');
    searchBannerText.dataset.searchBannerText = '1';
    const clearSearchInlineBtn = taskCenterElement('button', 'stash-settings-btn', '清空搜索');
    clearSearchInlineBtn.type = 'button';
    clearSearchInlineBtn.addEventListener('click', () => {
      const modal = document.getElementById(taskCenterModalId);
      const searchInput = modal && modal.querySelector('.s115-wb-search-input');
      if (searchInput) {
        searchInput.value = '';
        searchInput.dispatchEvent(new Event('input'));
      }
    });
    searchBanner.append(searchBannerText, clearSearchInlineBtn);
    wrap.appendChild(searchBanner);

    const makeDrawerBtn = key => {
      const btn = taskCenterElement('button', 's115-drawer-toggle');
      btn.type = 'button';
      btn.dataset.drawerBtn = key;
      btn.addEventListener('click', () => {
        closeActiveSettingsHelp();
        panel._drawerState[key] = !panel._drawerState[key];
        syncSettingsVisibility(panel);
      });
      return btn;
    };

    const makeGroupSection = groupKey => {
      const info = SETTINGS_GROUPS.find(g => g.key === groupKey) || { label: groupKey, desc: '' };
      const sec = taskCenterElement('section', 'stash-settings-group');
      sec.dataset.settingsGroup = groupKey;
      sec.append(
        taskCenterElement('h4', '', info.label),
        taskCenterElement('p', 's115-group-desc', info.desc),
      );
      return sec;
    };

    // === Group 1: CloudDrive2 连接 (8 items) ===
    const g1 = makeGroupSection('cd2');
    const g1Grid = taskCenterElement('div', 'stash-settings-grid');
    g1Grid.appendChild(buildCheckField('cd2', '启用 CloudDrive2 离线转存', 'cd2.enabled', cd2.enabled, '关闭后仍可使用元数据浏览、在线播放与 M3U8 下载'));
    g1Grid.appendChild(makeDrawerBtn('cd2Prefill'));
    g1Grid.appendChild(buildTextField('cd2', 'CD2 gRPC 地址', 'cd2.grpc_addr', cd2.grpc_addr, '如 host.docker.internal:19798 或 clouddrive2:19798'));
    g1Grid.appendChild(buildSelectField('cd2', 'CD2 认证方式', 'cd2.auth_mode', cd2.auth_mode, [
      ['api_token', 'API Token（推荐，跨容器/跨主机通用）'],
      ['password', '账号 + 密码（gRPC GetToken 自动续期）'],
      ['sqlite_legacy', '同机旧版 SQLite 只读兼容（仅迁移过渡用）'],
    ]));
    g1Grid.appendChild(buildSecretField('cd2', 'CD2 API Token', 'cd2.api_token', cd2.api_token, '在 CD2 Web 界面生成 API Token'));
    g1Grid.appendChild(buildTextField('cd2', 'CD2 用户名（密码模式）', 'cd2.username', cd2.username));
    g1Grid.appendChild(buildSecretField('cd2', 'CD2 密码（密码模式）', 'cd2.password', cd2.password));
    g1Grid.appendChild(buildTextField('cd2', '旧版 SQLite 路径（仅 legacy 模式）', 'cd2.sqlite_db_path', cd2.sqlite_db_path));

    const rootField = taskCenterElement('div', 'stash-settings-field full');
    const rootInputId = `s115-cfg-${safeHelpId('cd2.cloud_root')}`;
    const rootLabelText = '云盘挂载根路径 (cloud_root)';
    const rootLabelRow = taskCenterElement('div', 'stash-settings-label-row');
    const rootLabel = taskCenterElement('label', '', rootLabelText);
    rootLabel.htmlFor = rootInputId;
    rootLabelRow.appendChild(rootLabel);
    const rootHelpBtn = createSettingsHelpButton('cd2.cloud_root', rootLabelText, rootField);
    if (rootHelpBtn) rootLabelRow.appendChild(rootHelpBtn);
    rootField.appendChild(rootLabelRow);
    const rootInput = document.createElement('input');
    rootInput.id = rootInputId;
    rootInput.type = 'text';
    rootInput.name = 'cd2.cloud_root';
    rootInput.value = cd2.cloud_root || '';
    rootInput.placeholder = '点击下方探测按钮自动列出下拉选择…';
    const rootSelect = document.createElement('select');
    rootSelect.hidden = true;
    rootSelect.style.marginTop = '5px';
    rootSelect.addEventListener('change', () => {
      if (rootSelect.value) {
        rootInput.value = rootSelect.value;
        updateDerivedPreview();
        updateSettingsDirtyState(panel);
      }
    });
    const rootHint = '仅单层读取 CD2 顶层 "/" 挂载点名称，绝不扫描 115 内部目录';
    rootField.append(rootInput, rootSelect, taskCenterElement('div', 'stash-settings-hint', rootHint));
    attachFieldMeta(rootField, 'cd2', 'cd2.cloud_root', rootLabelText, rootHint, rootLabelRow);
    g1Grid.appendChild(rootField);
    g1.appendChild(g1Grid);

    const cd2Actions = taskCenterElement('div', 'stash-settings-actions');
    cd2Actions.dataset.cd2Actions = '1';
    const btnTestCd2 = taskCenterElement('button', 'stash-settings-btn', '测试 CD2 连接并探测云盘根路径');
    btnTestCd2.type = 'button';
    const outTestCd2 = taskCenterElement('div', 'stash-settings-test-out');
    outTestCd2.hidden = true;
    btnTestCd2.addEventListener('click', async () => {
      btnTestCd2.disabled = true;
      outTestCd2.hidden = false;
      outTestCd2.className = 'stash-settings-test-out';
      outTestCd2.textContent = '正在连接 CD2 gRPC 并单层查询 "/" 挂载点…';
      try {
        const res = await fetchJson('/api/settings/test-cd2', {
          method: 'POST',
          body: JSON.stringify(collectSettingsPayloadFromForm(panel)),
        });
        if (!res.ok) throw new Error(res.error || 'CD2 测试失败');
        const roots = res.roots || [];
        rootSelect.replaceChildren();
        const placeholderOpt = document.createElement('option');
        placeholderOpt.value = '';
        placeholderOpt.textContent = roots.length ? `-- 选择探测到的云盘根目录 (${roots.length} 个) --` : '-- 未发现已挂载云盘 --';
        rootSelect.appendChild(placeholderOpt);
        roots.forEach(item => {
          const opt = document.createElement('option');
          opt.value = item.path;
          opt.textContent = `${item.name} (${item.masked_path || item.path})`;
          if (item.path === rootInput.value.trim()) opt.selected = true;
          rootSelect.appendChild(opt);
        });
        rootSelect.hidden = !roots.length;
        if (roots.length === 1 && !rootInput.value.trim()) {
          rootInput.value = roots[0].path;
          updateDerivedPreview();
          updateSettingsDirtyState(panel);
        }
        outTestCd2.className = 'stash-settings-test-out ok';
        outTestCd2.textContent = `CD2 连接成功（${res.latency_ms} ms，探测深度=${res.scan_depth || 1}）｜已登录=${Boolean(res.system && res.system.is_login)}｜顶层挂载点=${roots.map(r => r.masked_path || r.name).join(', ') || '无'}`;
      } catch (err) {
        outTestCd2.className = 'stash-settings-test-out fail';
        outTestCd2.textContent = `CD2 连接失败：${err.message}`;
      } finally {
        btnTestCd2.disabled = false;
      }
    });
    cd2Actions.appendChild(btnTestCd2);
    g1.append(cd2Actions, outTestCd2);
    wrap.appendChild(g1);

    // === Group 2: 目录与路径映射 (9 items) ===
    const g2 = makeGroupSection('paths');
    const g2Grid = taskCenterElement('div', 'stash-settings-grid');
    g2Grid.appendChild(buildTextField('paths', '离线投递相对子目录 (offline_drop_rel)', 'paths.offline_drop_rel', paths.offline_drop_rel, '单一事实源自动推导云端投递目录与本地监控目录', { full: true }));
    const previewBox = taskCenterElement('div', 'stash-settings-preview');
    g2Grid.appendChild(previewBox);
    g2Grid.appendChild(buildTextField('paths', 'M3U8 实际落盘目录', 'paths.m3u8_output_dir', paths.m3u8_output_dir, '容器内本地磁盘绝对路径（严禁指向 115 FUSE）'));
    g2Grid.appendChild(buildTextField('paths', 'M3U8 前端展示文案', 'paths.m3u8_display_label', paths.m3u8_display_label, '用于前端抓取确认弹窗友好提示'));
    g2Grid.appendChild(makeDrawerBtn('pathsAdv'));
    g2Grid.appendChild(buildTextField('paths', '容器内 CD2 FUSE 挂载根目录', 'paths.cd2_fuse_mount_root', paths.cd2_fuse_mount_root, '默认 /cd2-mount/115（严禁挂载为 Stash /data 媒体库，防 115 扫描风控）', { full: true }));
    g2Grid.appendChild(buildTextField('paths', '刮削源相对目录 (source_rel)', 'paths.source_rel', scrape.source_rel));
    g2Grid.appendChild(buildTextField('paths', '去广告暂存相对目录 (ads_rel)', 'paths.ads_rel', scrape.ads_rel));
    g2Grid.appendChild(buildTextField('paths', '刮削输出相对目录 (output_rel)', 'paths.output_rel', scrape.output_rel));
    g2Grid.appendChild(buildTextField('paths', '重复旧版隔离相对目录 (quarantine_rel)', 'paths.quarantine_rel', scrape.quarantine_rel));
    const mappingText = (paths.stash_media_mappings || [])
      .map(m => `${m.host_or_fuse_prefix} => ${m.stash_container_prefix}`)
      .join('\n');
    g2Grid.appendChild(buildTextField('paths', '可选 Stash 媒体路径映射（每行：本地或STRM前缀 => Stash容器前缀）', 'paths.stash_media_mappings', mappingText, '纯元数据模式下留空即可；严禁将 115 FUSE 目录直接交给 Stash 扫描', { textarea: true, full: true }));
    g2.appendChild(g2Grid);

    function updateDerivedPreview() {
      const cRoot = (panel.querySelector('[name="cd2.cloud_root"]')?.value || '').trim().replace(/\/+$/, '');
      const fRoot = (panel.querySelector('[name="paths.cd2_fuse_mount_root"]')?.value || '/cd2-mount/115').trim().replace(/\/+$/, '');
      const dRel = (panel.querySelector('[name="paths.offline_drop_rel"]')?.value || '').trim().replace(/^\/+|\/+$/g, '');
      const maskedRoot = cRoot.replace(/(\/(?:115open|115)\()[^)]+(\))/g, '$1***$2');
      const cloudTarget = cRoot ? (dRel ? `${maskedRoot}/${dRel}` : maskedRoot) : '(待在 CloudDrive2 连接页选择 cloud_root)';
      const localTarget = dRel ? `${fRoot}/${dRel}` : fRoot;
      previewBox.textContent = `双域实时路径推导预览：\n• CD2 云端离线投递目标：${cloudTarget}\n• 本地 FUSE 定点监控目录：${localTarget}`;
    }

    const pathActions = taskCenterElement('div', 'stash-settings-actions');
    const btnTestPaths = taskCenterElement('button', 'stash-settings-btn', '路径可达性自检（单点 stat 零目录扫描）');
    btnTestPaths.type = 'button';
    const outTestPaths = taskCenterElement('div', 'stash-settings-test-out');
    outTestPaths.hidden = true;
    btnTestPaths.addEventListener('click', async () => {
      btnTestPaths.disabled = true;
      outTestPaths.hidden = false;
      outTestPaths.className = 'stash-settings-test-out';
      outTestPaths.textContent = '正在执行路径单点 stat 校验…';
      try {
        const res = await fetchJson('/api/settings/test-paths', {
          method: 'POST',
          body: JSON.stringify(collectSettingsPayloadFromForm(panel)),
        });
        const c = res.checks || {};
        const lines = [
          `总体结果：${res.ok ? '通过' : '存在待检查项'}`,
          `• FUSE 挂载根 (${c.cd2_fuse_mount_root?.path})：存在=${Boolean(c.cd2_fuse_mount_root?.exists)} 可读=${Boolean(c.cd2_fuse_mount_root?.readable)}`,
          `• 离线监控目录 (${c.local_drop_dir?.path})：存在=${Boolean(c.local_drop_dir?.exists)} 可读=${Boolean(c.local_drop_dir?.readable)} 可写=${Boolean(c.local_drop_dir?.writable)}`,
          `• M3U8 下载目录 (${c.m3u8_output_dir?.path})：存在=${Boolean(c.m3u8_output_dir?.exists)} 可写=${Boolean(c.m3u8_output_dir?.writable || c.m3u8_output_dir?.parent_writable)}`,
          `• Stash 元数据加速：模式=${c.stash_sqlite_ro?.mode || 'graphql_fallback'}${c.stash_sqlite_ro?.scene_count !== undefined ? `（场景数 ${c.stash_sqlite_ro.scene_count}）` : '（将自动使用 GraphQL 查询）'}`,
        ];
        outTestPaths.className = 'stash-settings-test-out ' + (res.ok ? 'ok' : 'fail');
        outTestPaths.textContent = lines.join('\n');
      } catch (err) {
        outTestPaths.className = 'stash-settings-test-out fail';
        outTestPaths.textContent = `路径自检失败：${err.message}`;
      } finally {
        btnTestPaths.disabled = false;
      }
    });
    pathActions.appendChild(btnTestPaths);
    g2.append(pathActions, outTestPaths);
    wrap.appendChild(g2);

    // === Group 3: Stash 联动与安全 (5 items) ===
    const g3 = makeGroupSection('stash');
    const g3Grid = taskCenterElement('div', 'stash-settings-grid');
    g3Grid.appendChild(buildTextField('stash', 'Stash GraphQL 内部地址', 'stash.graphql_url', stash.graphql_url, '容器网络默认 http://stash:9999/graphql'));
    g3Grid.appendChild(buildSecretField('stash', 'Stash API Key', 'stash.api_key', stash.api_key, '用于后台打标与常驻 Worker 写操作'));
    g3Grid.appendChild(buildTextField('stash', 'Stash SQLite 只读挂载路径（可选）', 'stash.sqlite_ro_path', stash.sqlite_ro_path, '存在时走 ?mode=ro 高速查询；不存在自动回退 GraphQL', { full: true }));
    g3Grid.appendChild(buildCheckField('stash', '信任同源反代网关 (Host / X-Forwarded-Host)', 'stash.trust_same_origin_proxy', stash.trust_same_origin_proxy, '开启后更换 IP、端口、HTTPS 反代或 Cloudflare Tunnel 均无需手改白名单'));
    g3Grid.appendChild(makeDrawerBtn('stashOrigins'));
    g3Grid.appendChild(buildTextField('stash', '额外允许的 Origin 白名单（逗号或换行分隔）', 'stash.extra_allowed_origins', (stash.extra_allowed_origins || []).join(', '), '仅在跨域直连或关闭同源网关信任时需要填写', { full: true }));
    g3.appendChild(g3Grid);
    wrap.appendChild(g3);

    // === Group 4: 网络与解析源 (13 items) ===
    const g4 = makeGroupSection('network');
    const g4Grid = taskCenterElement('div', 'stash-settings-grid');
    g4Grid.appendChild(taskCenterElement('div', 's115-subcard-title', '出站代理与 FlareSolverr'));
    g4Grid.appendChild(buildTextField('network', '统一出站代理 (proxy_url)', 'network.proxy_url', net.proxy_url, '如 http://host.docker.internal:7890，留空则直连'));
    g4Grid.appendChild(buildTextField('network', 'FlareSolverr 地址', 'network.flaresolverr_url', net.flaresolverr_url, '如 http://flaresolverr:8191/v1，留空自动隐藏 MissAV'));

    g4Grid.appendChild(taskCenterElement('div', 's115-subcard-title', '在线播放与 M3U8 流抓取'));
    g4Grid.appendChild(buildCheckField('network', '启用欧美在线播放 (PornMz / FXPornHD)', 'network.enable_western_playback', net.enable_western_playback, '含 StashDB ID 的欧美影片提供直连点播'));
    g4Grid.appendChild(buildCheckField('network', '启用 MissAV 在线播放', 'network.enable_missav', net.enable_missav, '日本番号播放器提供 MissAV 备用高清源'));
    const missavHint = taskCenterElement('div', 's115-inline-hint', '提示：已开启 MissAV 在线播放，请同步填写上方 FlareSolverr 地址（末尾带 /v1）后生效。');
    missavHint.dataset.hint = 'missav-flare';
    missavHint.hidden = true;
    g4Grid.appendChild(missavHint);
    g4Grid.appendChild(buildCheckField('network', '启用 123av M3U8 备用流抓取', 'network.enable_m3u8', net.enable_m3u8, '无可用磁链时支持无损转封装保存本地 .mp4'));
    g4Grid.appendChild(buildTextField('network', 'M3U8 超时秒数', 'network.m3u8_download_timeout', net.m3u8_download_timeout, '单部视频流最长抓取秒数（最低 300）', { type: 'number', min: 300, full: true }));

    g4Grid.appendChild(taskCenterElement('div', 's115-subcard-title', '磁链解析引擎与闲时预热'));
    const activeJp = new Set(src.japanese_sources || ['sukebei', 'u9a9']);
    g4Grid.appendChild(buildCheckField('network', '启用 Sukebei 磁链源', 'sources.src_sukebei', activeJp.has('sukebei'), '主力高清/原盘磁链源 (sukebei.nyaa.si)', false));
    g4Grid.appendChild(buildCheckField('network', '启用 U9A9 磁链源', 'sources.src_u9a9', activeJp.has('u9a9'), '并发补充磁链源，提升冷门与中字命中率', false));
    g4Grid.appendChild(buildTextField('network', 'U9A9 站点地址', 'sources.u9a9_base_url', src.u9a9_base_url));
    g4Grid.appendChild(buildSecretField('network', 'Firecrawl API Key（可选备用）', 'sources.firecrawl_api_key', src.firecrawl_api_key));
    g4Grid.appendChild(buildCheckField('network', '启用后台磁链解析 Worker', 'sources.magnet_worker_enabled', src.magnet_worker_enabled, '负责实时消费待补全番号磁链查询队列'));
    g4Grid.appendChild(buildCheckField('network', '启用番号磁链后台自动预取', 'sources.prefetch_enabled', src.prefetch_enabled, '闲时按序预热本地番号库磁链（新机器推荐关闭按需抓取）'));
    g4Grid.appendChild(buildTextField('network', '单批预取数量', 'sources.prefetch_batch', src.prefetch_batch, '水位线补充批次大小', { type: 'number', min: 1, full: true }));
    g4.appendChild(g4Grid);

    const netActions = taskCenterElement('div', 'stash-settings-actions');
    const btnTestNet = taskCenterElement('button', 'stash-settings-btn', '网络与关联服务连通性自检');
    btnTestNet.type = 'button';
    const outTestNet = taskCenterElement('div', 'stash-settings-test-out');
    outTestNet.hidden = true;
    btnTestNet.addEventListener('click', async () => {
      btnTestNet.disabled = true;
      outTestNet.hidden = false;
      outTestNet.className = 'stash-settings-test-out';
      outTestNet.textContent = '正在检测 Stash GraphQL、出站代理、FlareSolverr 与 JHS 连通性…';
      try {
        const res = await fetchJson('/api/settings/test-network', {
          method: 'POST',
          body: JSON.stringify(collectSettingsPayloadFromForm(panel)),
        });
        const c = res.checks || {};
        const fmt = (label, item) => {
          if (!item) return `• ${label}：未测试`;
          if (item.skipped) return `• ${label}：${item.message || '已跳过'}`;
          return item.ok
            ? `• ${label}：正常（${item.latency_ms} ms${item.version ? `，版本 ${item.version}` : ''}）`
            : `• ${label}：失败（${item.error || 'unknown'}）`;
        };
        outTestNet.className = 'stash-settings-test-out ' + (res.ok ? 'ok' : 'fail');
        outTestNet.textContent = [
          fmt('Stash GraphQL', c.stash_graphql),
          fmt('出站代理', c.outbound_proxy),
          fmt('FlareSolverr', c.flaresolverr),
          fmt('JHS 看板', c.jhs),
        ].join('\n');
      } catch (err) {
        outTestNet.className = 'stash-settings-test-out fail';
        outTestNet.textContent = `网络自检失败：${err.message}`;
      } finally {
        btnTestNet.disabled = false;
      }
    });
    netActions.appendChild(btnTestNet);
    g4.append(netActions, outTestNet);
    wrap.appendChild(g4);

    // === Group 5: 后处理与打标 (10 items) ===
    const g5 = makeGroupSection('postprocess');
    const g5Grid = taskCenterElement('div', 'stash-settings-grid');
    g5Grid.appendChild(taskCenterElement('div', 's115-subcard-title', '在库自动打标防重'));
    g5Grid.appendChild(buildCheckField('postprocess', '转存成功后自动打在库标签', 'library_marker.enabled', lm.enabled, '转存 115 成功即刻写入标签，后续批量转存自动跳过防重'));
    g5Grid.appendChild(buildTextField('postprocess', '在库状态标签名称', 'library_marker.tag_name', lm.tag_name, '前后端统一读取，默认 已在库中', { full: true }));

    g5Grid.appendChild(taskCenterElement('div', 's115-subcard-title', '离线后自动刮削后处理'));
    g5Grid.appendChild(buildCheckField('postprocess', '启用离线后自动刮削后处理', 'postprocess.enabled', pp.enabled, '通用环境默认关闭（零本地 FUSE 依赖）；开启后仅单层定点检查收件箱目录'));
    g5Grid.appendChild(buildSelectField('postprocess', '后处理驱动类型', 'postprocess.driver', pp.driver, [
      ['none', '不执行外部驱动 (none)'],
      ['command_hook', '命令模板钩子 (command_hook)'],
      ['webhook', 'HTTP Webhook 回调 (webhook)'],
    ]));
    const postDriverHint = taskCenterElement('div', 's115-inline-hint', '当前驱动为 none（不触发动作）；请切换为 command_hook 或 webhook 以展开对应执行参数。');
    postDriverHint.dataset.hint = 'post-driver-none';
    postDriverHint.hidden = true;
    g5Grid.appendChild(postDriverHint);
    g5Grid.appendChild(buildTextField('postprocess', '转存后冷却等待秒数', 'postprocess.delay_seconds', pp.delay_seconds, '云端落盘缓冲期（推荐 300~600 秒）', { type: 'number', min: 0 }));
    g5Grid.appendChild(buildTextField('postprocess', '定点轮询周期秒数', 'postprocess.poll_seconds', pp.poll_seconds, '无待办任务时自动零访问休眠', { type: 'number', min: 5 }));
    const allowCmdEdit = Boolean(
      payload.allow_ui_cmd_edit ?? meta.allow_ui_cmd_edit ?? uiFeatures.allow_ui_cmd_edit,
    );
    const cmdLockNote = allowCmdEdit
      ? ''
      : '｜当前已只读锁定（需通过容器环境变量 STASH_115_ALLOW_UI_CMD_EDIT=true 开启编辑）';
    g5Grid.appendChild(buildTextField('postprocess', '去广告命令模板 (cleanup_cmd)', 'postprocess.cleanup_cmd', pp.cleanup_cmd, `支持占位符 {mode} {drop_path} {folder_name}${cmdLockNote}`, { full: true, readOnly: !allowCmdEdit }));
    g5Grid.appendChild(buildTextField('postprocess', '命名规范化命令模板 (normalize_cmd)', 'postprocess.normalize_cmd', pp.normalize_cmd, `支持占位符 {folder_name} {ads_path}${cmdLockNote}`, { full: true, readOnly: !allowCmdEdit }));
    g5Grid.appendChild(buildTextField('postprocess', '刮削流水线命令模板 (pipeline_cmd)', 'postprocess.pipeline_cmd', pp.pipeline_cmd, `支持占位符 {extra_flags} {folder_name}${cmdLockNote}`, { full: true, readOnly: !allowCmdEdit }));
    g5Grid.appendChild(buildTextField('postprocess', 'Webhook 回调 URL', 'postprocess.webhook_url', pp.webhook_url, '文件夹就绪后发送含 10 个上下文字段的 JSON POST 请求', { full: true }));
    g5.appendChild(g5Grid);
    wrap.appendChild(g5);

    // === Group 6: JHS 与常驻任务 (13 items) ===
    const g6 = makeGroupSection('jhs');
    const g6Grid = taskCenterElement('div', 'stash-settings-grid');
    g6Grid.appendChild(taskCenterElement('div', 's115-subcard-title', 'JHS 五态看板协同'));
    g6Grid.appendChild(buildCheckField('jhs', '启用 JHS 五态标签协同', 'jhs.enabled', jhs.enabled, '关闭后详情页自动隐藏五态同步胶囊栏'));
    g6Grid.appendChild(buildTextField('jhs', 'JHS 主地址 (primary_url)', 'jhs.primary_url', jhs.primary_url, '如 http://jhs:8080 或 https://jhs.example.com', { full: true }));
    g6Grid.appendChild(buildTextField('jhs', 'JHS 用户名', 'jhs.username', jhs.username));
    g6Grid.appendChild(buildSecretField('jhs', 'JHS 密码', 'jhs.password', jhs.password));
    g6Grid.appendChild(makeDrawerBtn('jhsAdv'));
    g6Grid.appendChild(buildTextField('jhs', 'JHS 备用地址 (fallback_url)', 'jhs.fallback_url', jhs.fallback_url));
    g6Grid.appendChild(buildTextField('jhs', 'TLS SNI 主机名（直连 IP 时可选）', 'jhs.tls_hostname', jhs.tls_hostname));

    g6Grid.appendChild(taskCenterElement('div', 's115-subcard-title', '常驻后台守护进程（stash-workers 3 秒热同步）'));
    g6Grid.appendChild(buildCheckField('jhs', '常驻 Worker：JHS 增量同步', 'workers.jhs_sync_enabled', wk.jhs_sync_enabled, '定期拉取远端 JHS 五态变更同步回 Stash'));
    g6Grid.appendChild(buildCheckField('jhs', '常驻 Worker：STRM 在库打标器', 'workers.library_marker_enabled', wk.library_marker_enabled, '纯本地 SQLite 比对 STRM 索引库批量补打在库绿标'));
    g6Grid.appendChild(buildCheckField('jhs', '常驻 Worker：123av 增量爬虫', 'workers.japanese_crawl_enabled', wk.japanese_crawl_enabled, '定时抓取有码 / 无码 / FC2 最新影片资料并按断点回溯'));
    g6Grid.appendChild(buildCheckField('jhs', '常驻 Worker：演员日文名/头像补全', 'workers.performer_enrich_enabled', wk.performer_enrich_enabled, '自动补全 123av 演员原版日文姓名与高清头像'));

    g6Grid.appendChild(taskCenterElement('div', 's115-subcard-title', '全局演练与防误操作安全锁'));
    g6Grid.appendChild(buildTextField('jhs', '筛选批量二次确认阈值 (filter_confirm_threshold)', 'workers.filter_confirm_threshold', wk.filter_confirm_threshold ?? 500, '预计匹配超过此数量时强制弹窗勾选二次确认（10~10000，默认 500）', { type: 'number', min: 10, max: 10000 }));
    g6Grid.appendChild(buildTextField('jhs', '单批筛选最大影片硬上限 (max_filter_batch_size)', 'workers.max_filter_batch_size', wk.max_filter_batch_size ?? 2000, '超过此上限的空筛选或超大分类直接拦截拒绝入库（50~20000，默认 2000）', { type: 'number', min: 50, max: 20000 }));
    const shadowField = buildCheckField('jhs', '影子只读保护模式 (shadow_readonly)', 'workers.shadow_readonly', wk.shadow_readonly, '开启时一键冻结拦截全部 CD2 / JHS / M3U8 / 后处理与常驻 Worker 写操作', true);
    shadowField.classList.add('is-warning-card');
    if (meta.forced_shadow_mode) {
      const inp = shadowField.querySelector('input');
      if (inp) inp.disabled = true;
    }
    g6Grid.appendChild(shadowField);
    g6.appendChild(g6Grid);
    wrap.appendChild(g6);

    // === Group 7: AI 字幕与翻译 (16 items) ===
    const g7 = makeGroupSection('ai_subtitle');
    const g7Grid = taskCenterElement('div', 'stash-settings-grid');
    g7Grid.appendChild(taskCenterElement('div', 's115-subcard-title', '内置翻译执行器开关与接入模式'));
    g7Grid.appendChild(buildCheckField('ai_subtitle', '启用容器内置 AI 字幕执行器', 'ai_subtitle.enabled', aiSub.enabled, '开启后直接由 stash-115 接管详情页「立即翻译此片」；如已使用外部宿主机 GPU 流水线请保持关闭', true));
    g7Grid.appendChild(buildSelectField('ai_subtitle', '翻译引擎接入模式', 'ai_subtitle.mode', aiSub.mode || 'api', [
      ['api', '纯 API 模式（填入 ASR + LLM URL 与 Key 即可零显卡直用）'],
      ['worker', '自建一体化 Worker 模式（对接独立 GPU Whisper+LLM 服务）'],
    ]));

    const buildModelPickerField = (label, name, value, hint, target, placeholder) => {
      const box = buildTextField('ai_subtitle', label, name, value, hint, { placeholder });
      const inp = box.querySelector(`input[name="${name}"]`);
      if (!inp) return box;

      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:8px;align-items:center;';

      const comboWrap = document.createElement('div');
      comboWrap.style.cssText = 'position:relative;flex:1 1 auto;min-width:0;display:flex;align-items:center;';

      inp.style.width = '100%';
      inp.style.minWidth = '0';
      inp.setAttribute('autocomplete', 'off');
      inp.parentNode.insertBefore(row, inp);
      comboWrap.appendChild(inp);

      const dropBtn = document.createElement('button');
      dropBtn.type = 'button';
      dropBtn.title = '展开已获取的模型列表';
      dropBtn.textContent = '▾';
      dropBtn.hidden = true;
      dropBtn.style.cssText = 'position:absolute;right:6px;top:50%;transform:translateY(-50%);width:24px;height:24px;border:0;border-radius:6px;background:transparent;color:var(--s115-muted,#94a3b8);font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;';
      comboWrap.appendChild(dropBtn);

      const menu = document.createElement('div');
      menu.hidden = true;
      menu.style.cssText = 'position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:80;max-height:220px;overflow-y:auto;border:1px solid var(--s115-border-strong,rgba(148,163,184,0.35));border-radius:10px;background:var(--s115-surface-solid,#0f172a);box-shadow:0 12px 32px rgba(0,0,0,0.52);padding:4px;';
      comboWrap.appendChild(menu);

      let cachedModels = [];
      let visibleModels = [];
      let activeIdx = -1;
      const closeMenu = () => { menu.hidden = true; activeIdx = -1; };
      const selectModelValue = m => {
        inp.value = String(m || '');
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
        closeMenu();
      };
      const highlightMenuIdx = idx => {
        const btns = menu.querySelectorAll('button[data-model-opt]');
        if (!btns.length) { activeIdx = -1; return; }
        activeIdx = ((idx % btns.length) + btns.length) % btns.length;
        btns.forEach((b, i) => {
          const isCur = i === activeIdx || inp.value.trim() === b.dataset.modelOpt;
          b.style.background = i === activeIdx
            ? 'var(--s115-accent-soft,rgba(20,184,166,0.28))'
            : (isCur ? 'rgba(255,255,255,0.08)' : 'transparent');
          b.style.color = i === activeIdx ? '#fff' : 'var(--s115-text,#e2e8f0)';
        });
        btns[activeIdx].scrollIntoView({ block: 'nearest' });
      };
      const renderMenu = (filterText = '') => {
        if (!cachedModels.length) { closeMenu(); return; }
        const q = String(filterText || '').trim().toLowerCase();
        visibleModels = q ? cachedModels.filter(m => String(m).toLowerCase().includes(q)) : cachedModels.slice();
        activeIdx = -1;
        menu.replaceChildren();
        if (!visibleModels.length) {
          const empty = document.createElement('div');
          empty.textContent = '无匹配模型（可继续手填）';
          empty.style.cssText = 'padding:7px 10px;font-size:12px;color:var(--s115-muted,#94a3b8);';
          menu.appendChild(empty);
        } else {
          const cur = inp.value.trim();
          visibleModels.forEach((m, i) => {
            const ms = String(m);
            const item = document.createElement('button');
            item.type = 'button';
            item.dataset.modelOpt = ms;
            item.textContent = ms;
            const active = cur === ms;
            item.style.cssText = `display:block;width:100%;text-align:left;padding:7px 10px;border:0;border-radius:7px;background:${active ? 'var(--s115-accent-soft,rgba(20,184,166,0.22))' : 'transparent'};color:${active ? '#fff' : 'var(--s115-text,#e2e8f0)'};font-size:12.5px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`;
            item.addEventListener('mouseenter', () => highlightMenuIdx(i));
            item.addEventListener('click', ev => {
              ev.preventDefault();
              selectModelValue(ms);
            });
            menu.appendChild(item);
          });
        }
        menu.hidden = false;
      };

      // Prevent scrollbar dragging or option clicks from stealing focus & closing menu prematurely
      menu.addEventListener('mousedown', ev => ev.preventDefault());
      const onOutsidePointer = ev => {
        if (!comboWrap.isConnected) {
          document.removeEventListener('pointerdown', onOutsidePointer, true);
          return;
        }
        if (!menu.hidden && !comboWrap.contains(ev.target)) closeMenu();
      };
      document.addEventListener('pointerdown', onOutsidePointer, true);

      dropBtn.addEventListener('mousedown', ev => {
        ev.preventDefault();
        if (menu.hidden) { renderMenu(''); inp.focus(); } else { closeMenu(); }
      });
      inp.addEventListener('focus', () => { if (cachedModels.length) renderMenu(''); });
      inp.addEventListener('input', () => { if (cachedModels.length && !menu.hidden) renderMenu(inp.value); });
      inp.addEventListener('keydown', ev => {
        if (menu.hidden) {
          if (ev.key === 'ArrowDown' && cachedModels.length) {
            ev.preventDefault();
            renderMenu('');
            highlightMenuIdx(0);
          }
          return;
        }
        if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          highlightMenuIdx(activeIdx + 1);
        } else if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          highlightMenuIdx(activeIdx <= 0 ? visibleModels.length - 1 : activeIdx - 1);
        } else if (ev.key === 'Enter' && activeIdx >= 0 && activeIdx < visibleModels.length) {
          ev.preventDefault();
          selectModelValue(visibleModels[activeIdx]);
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          closeMenu();
        }
      });

      const fetchBtn = taskCenterElement('button', 'stash-settings-btn', '获取模型');
      fetchBtn.type = 'button';
      fetchBtn.style.cssText = 'flex:0 0 auto;white-space:nowrap;padding:7px 12px;';
      row.append(comboWrap, fetchBtn);

      const statusEl = taskCenterElement('div', 'stash-settings-test-out');
      statusEl.hidden = true;
      statusEl.style.marginTop = '6px';

      fetchBtn.addEventListener('click', async () => {
        fetchBtn.disabled = true;
        const origTxt = fetchBtn.textContent;
        fetchBtn.textContent = '获取中…';
        statusEl.hidden = true;
        try {
          const payload = collectSettingsPayloadFromForm(panel);
          payload.target = target;
          const res = await fetchJson('/api/settings/ai-subtitle-models', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          if (!res.ok) throw new Error(res.error || '获取模型列表失败');
          cachedModels = Array.isArray(res.models) ? res.models : [];
          dropBtn.hidden = cachedModels.length === 0;
          inp.style.paddingRight = cachedModels.length ? '30px' : '';
          if (cachedModels.length) {
            renderMenu('');
            inp.focus();
          }
        } catch (err) {
          cachedModels = [];
          dropBtn.hidden = true;
          inp.style.paddingRight = '';
          closeMenu();
          statusEl.hidden = false;
          statusEl.className = 'stash-settings-test-out fail';
          statusEl.textContent = err.message || '获取模型失败';
        } finally {
          fetchBtn.disabled = false;
          fetchBtn.textContent = origTxt;
        }
      });

      const hintEl = box.querySelector('.stash-settings-hint');
      if (hintEl) box.insertBefore(statusEl, hintEl);
      else box.appendChild(statusEl);
      return box;
    };

    g7Grid.appendChild(taskCenterElement('div', 's115-subcard-title', '语音识别接口 (ASR · OpenAI /v1/audio/transcriptions 兼容)'));
    g7Grid.appendChild(buildTextField('ai_subtitle', 'ASR 接口 URL', 'ai_subtitle.asr_url', aiSub.asr_url, '支持填基础地址（如 https://api.groq.com/openai/v1）或完整 /audio/transcriptions 地址', { full: true }));
    g7Grid.appendChild(buildSecretField('ai_subtitle', 'ASR API Key', 'ai_subtitle.asr_api_key', aiSub.asr_api_key, 'Fernet 加密保存；本地免鉴权服务可留空'));
    g7Grid.appendChild(buildModelPickerField('ASR 模型名', 'ai_subtitle.asr_model', aiSub.asr_model || 'whisper-large-v3-turbo', '支持只填站点根地址 /v1；Groq 填 whisper-large-v3-turbo，OpenAI 填 whisper-1', 'asr', 'whisper-large-v3-turbo'));

    g7Grid.appendChild(taskCenterElement('div', 's115-subcard-title', '字幕翻译接口 (LLM · OpenAI /v1/chat/completions 兼容)'));
    g7Grid.appendChild(buildTextField('ai_subtitle', 'LLM 接口 URL', 'ai_subtitle.llm_url', aiSub.llm_url, '支持填基础地址（如 https://api.deepseek.com/v1）或完整 /chat/completions 地址', { full: true }));
    g7Grid.appendChild(buildSecretField('ai_subtitle', 'LLM API Key', 'ai_subtitle.llm_api_key', aiSub.llm_api_key, 'Fernet 加密保存；本地 Ollama 免鉴权可留空'));
    g7Grid.appendChild(buildModelPickerField('LLM 模型名', 'ai_subtitle.llm_model', aiSub.llm_model, '支持只填站点根地址 /v1；点击「获取模型」自动拉取列表选择', 'llm', '如 deepseek-chat / gpt-4o-mini'));
    g7Grid.appendChild(buildCheckField('ai_subtitle', '附加关闭思考参数 (enable_thinking=false)', 'ai_subtitle.llm_disable_thinking', aiSub.llm_disable_thinking, '仅本地 llama.cpp / vLLM 跑 Qwen 思考模型时勾选；云端商业 API 请保持关闭', true));

    g7Grid.appendChild(buildTextField('ai_subtitle', '自建一体化 Worker 地址', 'ai_subtitle.worker_url', aiSub.worker_url, '如 http://192.168.1.50:13315（需运行 subtitle-pipeline/worker/server.py）', { full: true }));
    g7Grid.appendChild(buildSecretField('ai_subtitle', 'Worker 访问令牌（可选）', 'ai_subtitle.worker_token', aiSub.worker_token, 'Fernet 加密保存；与 Worker 端 WORKER_API_TOKEN 一致，未开启可留空'));

    const aiTestRow = taskCenterElement('div', 'stash-settings-field full');
    const aiTestBtnWrap = taskCenterElement('div', 'stash-settings-actions');
    const btnTestAi = taskCenterElement('button', 'stash-settings-btn', '🧪 测试 AI 字幕接口连通性');
    btnTestAi.type = 'button';
    const outTestAi = taskCenterElement('div', 'stash-settings-test-out');
    outTestAi.hidden = true;
    btnTestAi.addEventListener('click', async () => {
      btnTestAi.disabled = true;
      outTestAi.hidden = false;
      outTestAi.className = 'stash-settings-test-out';
      outTestAi.textContent = '正在检测已填接口的连通性与模型鉴权…';
      try {
        const res = await fetchJson('/api/settings/test-ai-subtitle', {
          method: 'POST',
          body: JSON.stringify(collectSettingsPayloadFromForm(panel)),
        });
        outTestAi.className = `stash-settings-test-out ${res.ok ? 'ok' : 'fail'}`;
        outTestAi.textContent = res.summary || res.error || (res.ok ? '全部接口连通正常' : '接口检测失败');
      } catch (err) {
        outTestAi.className = 'stash-settings-test-out fail';
        outTestAi.textContent = `测试失败：${err.message}`;
      } finally {
        btnTestAi.disabled = false;
      }
    });
    aiTestBtnWrap.appendChild(btnTestAi);
    aiTestRow.append(aiTestBtnWrap, outTestAi);
    g7Grid.appendChild(aiTestRow);

    g7Grid.appendChild(taskCenterElement('div', 's115-subcard-title', '抽流代理与排期选项（可选）'));
    g7Grid.appendChild(buildTextField('ai_subtitle', '音频与 API 专用代理（可选）', 'ai_subtitle.audio_proxy', aiSub.audio_proxy, '留空自动沿用全局出站代理；如 http://host.docker.internal:7890', { full: true }));
    g7Grid.appendChild(buildTextField('ai_subtitle', '每日自动翻译上限', 'ai_subtitle.daily_auto_limit', aiSub.daily_auto_limit ?? 0, '0 = 仅手动点「立即翻译此片」触发；填正整数则开启自动跑', { type: 'number', min: 0, max: 200 }));
    g7Grid.appendChild(buildTextField('ai_subtitle', '译完自动打标 ID（可选）', 'ai_subtitle.subtitle_tag_id', aiSub.subtitle_tag_id, '如「中文字幕」标签的数字 ID，留空则不自动打标'));
    g7Grid.appendChild(buildTextField('ai_subtitle', '自动时段开始（小时）', 'ai_subtitle.auto_start_hour', aiSub.auto_start_hour ?? 22, '0~23，默认 22 点', { type: 'number', min: 0, max: 23 }));
    g7Grid.appendChild(buildTextField('ai_subtitle', '自动时段结束（小时）', 'ai_subtitle.auto_end_hour', aiSub.auto_end_hour ?? 8, '0~23，默认次日 8 点', { type: 'number', min: 0, max: 23 }));

    g7.appendChild(g7Grid);
    wrap.appendChild(g7);

    panel.appendChild(wrap);
    updateDerivedPreview();

    // Capture baseline for real-time Dirty State engine
    settingsBaselineMap = snapshotNormalizedFieldMap(panel);

    const onFormMutate = event => {
      const tgt = event.target;
      if (tgt instanceof Element) {
        const name = tgt.getAttribute('name') || '';
        if (['cd2.cloud_root', 'paths.cd2_fuse_mount_root', 'paths.offline_drop_rel'].includes(name)) {
          updateDerivedPreview();
        }
        if ([
          'cd2.enabled', 'cd2.auth_mode', 'paths.stash_media_mappings',
          'stash.trust_same_origin_proxy', 'stash.extra_allowed_origins',
          'network.enable_m3u8', 'network.enable_missav', 'network.flaresolverr_url',
          'sources.prefetch_enabled', 'library_marker.enabled',
          'postprocess.enabled', 'postprocess.driver',
          'jhs.enabled', 'jhs.fallback_url', 'jhs.tls_hostname',
          'ai_subtitle.mode',
        ].includes(name)) {
          if (event.type === 'change') closeActiveSettingsHelp();
          syncSettingsVisibility(panel);
        }
      }
      updateSettingsDirtyState(panel);
    };
    wrap.addEventListener('input', onFormMutate);
    wrap.addEventListener('change', onFormMutate);

    syncSettingsVisibility(panel);
    updateSettingsDirtyState(panel);
  }

  /* Global Installer, Cross-Tab Sync & Anti-Self-Trigger MutationObserver */
  function installButtons() {
    loadUiBootstrap();
    if (isLoginRoute()) return;
    installTaskCenter();
    installPluginSettingsShortcut();
    installPrivacyModeToggle();
    installMobileNavQuick();
    installCategoryBoards();
    const scene = sceneInfo();
    installSceneActionBar(scene);
    installAv123Playback();
    installLibraryBadges();
    installCommandDock();
    syncNativeUiAdaptations();
  }

  normalizeInitialDateSort();

  let scheduled = false;
  function scheduleInstall() {
    if (scheduled) return;
    scheduled = true;
    window.setTimeout(() => {
      scheduled = false;
      installButtons();
    }, 150);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleInstall);
    document.addEventListener('DOMContentLoaded', scheduleSceneListReturnRestore);
  } else {
    scheduleInstall();
    scheduleSceneListReturnRestore();
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      jhsMarkersForceRefresh = true;
      installLibraryBadges();
      if (taskCenterStarted) refreshTaskCenter();
    }
  });

  window.addEventListener('pageshow', () => {
    jhsMarkersForceRefresh = true;
    installLibraryBadges();
  });

  window.addEventListener('storage', event => {
    if (event.key === privacyModeStorageKey) applyPrivacyMode(event.newValue === '1', false);
    if (event.key === themeStorageKey && event.newValue) applyTheme(event.newValue, false);
    if (event.key === commandDockMinStorageKey) setCommandDockMinimized(event.newValue === '1', false);
  });

  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    if (event.target.matches('.scene-card.grid-card .card-controls')) {
      const check = event.target.querySelector('input.card-check[type="checkbox"]');
      if (check && !check.disabled) {
        event.preventDefault();
        event.stopPropagation();
        check.click();
      }
    }
  });

  document.addEventListener('change', event => {
    if (event.target instanceof Element && event.target.matches('.scene-list input[type="checkbox"]')) {
      const entry = sceneSelectionCheckboxes().find(value => value.checkbox === event.target);
      if (entry && entry.checkbox.checked && sceneEntryHasMarker(entry)) entry.checkbox.checked = false;
      scheduleInstall();
    }
  });

  window.addEventListener('popstate', () => {
    scheduleInstall();
    scheduleSceneListReturnRestore();
    syncNativeUiAdaptations();
  });
  window.addEventListener('resize', () => {
    syncNativeUiAdaptations();
    scheduleInstall();
  });
  document.addEventListener('click', saveSceneListReturn, true);

  new MutationObserver(mutations => {
    let hasExternalChildChange = false;
    let needsNativeSync = false;
    for (let i = 0; i < mutations.length; i += 1) {
      const mutation = mutations[i];
      const target = mutation.target.nodeType === Node.ELEMENT_NODE
        ? mutation.target
        : mutation.target.parentElement;
      if (!target || target.closest(ownUiSelector)) continue;
      if (mutation.type === 'childList') {
        hasExternalChildChange = true;
        needsNativeSync = true;
      } else if (
        mutation.type === 'attributes'
        && (
          target === document.body
          || target.classList.contains('sidebar-pane')
          || target.classList.contains('sidebar')
          || target.classList.contains('modal')
          || target.classList.contains('modal-backdrop')
          || target.classList.contains('navbar-collapse')
        )
      ) {
        needsNativeSync = true;
      }
    }
    if (needsNativeSync) syncNativeUiAdaptations();
    if (hasExternalChildChange) scheduleInstall();
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style'],
  });
})();

/* === Optional stash-gallery-source UI loader === */
(function () {
  if (document.getElementById("stash-gallery-source-script")) return;
  var sc = document.createElement("script");
  sc.id = "stash-gallery-source-script";
  sc.src = "/stash-gallery-api/static/gallery-ui.js?v=9";
  sc.defer = true;
  document.head.appendChild(sc);
})();
