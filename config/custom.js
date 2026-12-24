(() => {
  // Keep API requests on the Stash origin so the Stash login cookie is sent
  // whether the UI is opened by LAN IP, port, or the internal DNS name.
  const apiBase = '/stash-115-api';
  const sceneButtonId = 'javdb-115-transfer-link';
  const batchButtonId = 'stash-115-batch-button';
  const filterBatchDockId = 'stash-115-batch-dock';
  const filterBatchDockSummaryId = 'stash-115-batch-dock-summary';
  const selectedBatchDockId = 'stash-115-selected-batch-dock';
  const selectedBatchDockSummaryId = 'stash-115-selected-batch-dock-summary';
  const sceneCardWidthProperty = '--stash-115-scene-card-width';
  const batchScopeNoteId = 'stash-115-batch-scope-note';
  const selectedBatchButtonId = 'stash-115-selected-batch-button';
  const pageSelectionToolbarId = 'stash-115-page-selection-toolbar';
  const selectPageButtonId = 'stash-115-select-page-button';
  const invertPageButtonId = 'stash-115-invert-page-button';
  const categoryBoardsId = 'stash-category-boards';
  const tagToggleId = 'stash-tag-multi-toggle';
  const tagBarId = 'stash-tag-multi-bar';
  const av123ButtonId = 'av123-playback-button';
  const av123NoFileId = 'av123-no-file-playback';
  const av123OverlayId = 'av123-player-overlay';
  const av123ScrollLockClass = 'stash-av123-scroll-lock';
  const modalId = 'stash-115-modal';
  const taskCenterNavId = 'stash-task-center-nav';
  const taskCenterModalId = 'stash-task-center-modal';
  const privacyModeSlotClass = 'stash-privacy-mode-slot';
  const privacyModeHiddenClass = 'stash-privacy-mode-hidden';
  const jhsGlobalStatusErrorId = 'stash-jhs-global-status-error';
  const libraryBadgeClass = 'stash-library-cover-badge';
  const pluginSettingsShortcutId = 'stash-115-plugin-settings-shortcut';
  let libraryBadgeTagName = '已在库中';
  let m3u8DisplayLabel = 'M3U8 下载目录';
  const libraryBadgeCacheKey = 'stash115.libraryScenes.v1';
  const jhsMarkerCacheKey = 'stash115.jhsMarkers.v3';
  const sceneListReturnStorageKey = 'stash115.sceneListReturn.v1';
  const privacyModeStorageKey = 'stash115.privacyMode.v1';
  const libraryBadgeCacheTtl = 30 * 1000;
  let jhsStatusLabels = {
    hasDown: '已在库中', hasWatch: '已观看', filter: '质量差', favorite: '收藏', hasFail: '下载失败',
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
  let taskCenterActiveTab = 'tasks';
  let settingsState = null;
  let settingsLoading = false;
  let pollTimer = null;
  let taskCenterTimer = null;
  let taskCenterPending = false;
  let taskCenterOpen = false;
  let taskCenterStarted = false;
  let taskCenterPayload = null;
  let activeJobId = '';
  let av123RequestSerial = 0;
  let av123EscapeHandler = null;
  let librarySceneIds = null;
  let librarySceneIdsFetchedAt = 0;
  let librarySceneIdsPending = null;
  let librarySceneIdsRetryAt = 0;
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
  let privacyMode = false;
  try { privacyMode = window.localStorage.getItem(privacyModeStorageKey) === '1'; } catch (_) { /* Storage can be unavailable. */ }
  document.documentElement.classList.toggle('stash-privacy-mode', privacyMode);
  const selectedTags = new Map();

  const style = document.createElement('style');
  style.textContent = `
    .stash-115-inline { display:inline-flex; align-items:center; justify-content:center; margin:0 0 0 14px; padding:9px 20px; border-radius:7px; font-size:15px; font-weight:650; line-height:1.15; white-space:nowrap; vertical-align:middle; box-shadow:0 3px 12px rgba(0,0,0,.28); }
    h1.stash-115-title-row { display:flex; align-items:center; flex-wrap:wrap; gap:0 14px; }
    h1.stash-115-title-row .stash-115-inline { margin-left:0; }
    .stash-115-scene-fallback { position:fixed; right:18px; bottom:18px; z-index:10000; margin:0; white-space:nowrap; box-shadow:0 4px 18px rgba(0,0,0,.35); }
    .stash-115-batch-dock { position:fixed; bottom:18px; z-index:10000; box-sizing:border-box; width:min(272px,var(--stash-115-scene-card-width,272px),calc(50% - 26px)); padding:12px; border:1px solid rgba(137,158,180,.36); border-radius:13px; background:linear-gradient(180deg,rgba(32,40,48,.98),rgba(19,24,29,.98)); color:#edf2f6; box-shadow:0 18px 48px rgba(0,0,0,.5),0 4px 12px rgba(0,0,0,.34); backdrop-filter:blur(12px); }
    .stash-115-filter-batch-dock { left:20px; }
    .stash-115-selection-batch-dock { right:20px; }
    .stash-115-batch-dock-head { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:10px; }
    .stash-115-batch-dock-title { font-size:13px; font-weight:750; letter-spacing:.02em; color:#f1f5f8; }
    .stash-115-batch-dock-summary { flex:none; padding:2px 8px; border:1px solid rgba(126,146,166,.38); border-radius:999px; background:rgba(77,91,104,.28); color:#b8c4ce; font-size:11.5px; font-weight:650; line-height:1.45; }
    .stash-115-batch-dock-summary.has-selection { border-color:rgba(90,161,239,.62); background:rgba(42,105,177,.28); color:#cfe6ff; }
    .stash-115-batch-dock-body { display:flex; flex-direction:column; gap:9px; }
    .stash-115-page-selection { display:flex; gap:8px; }
    .stash-115-page-selection .btn { flex:1; margin:0; padding:7px 10px; border:1px solid #566575; border-radius:7px; background:#303b46; color:#edf2f6; font-size:12.5px; font-weight:650; white-space:nowrap; box-shadow:none; }
    .stash-115-page-selection .btn:not(:disabled):hover { border-color:#8296a9; background:#3b4855; }
    .stash-115-batch-dock .btn { margin:0; transition:transform .12s ease,background-color .12s ease,border-color .12s ease,box-shadow .12s ease; }
    .stash-115-batch-dock .btn:focus-visible { outline:2px solid #77b7ff; outline-offset:2px; }
    .stash-115-batch-dock .btn:active:not(:disabled) { transform:translateY(1px); }
    .stash-115-batch-dock .stash-115-batch-primary { width:100%; min-width:0; padding:10px 7px; border:1px solid #69a7f2; border-radius:8px; background:linear-gradient(180deg,#3d8be8,#2c70c9); color:#fff; font-size:13px; font-weight:750; line-height:1.25; white-space:nowrap; box-shadow:0 7px 18px rgba(37,105,194,.32); }
    .stash-115-batch-dock .stash-115-batch-primary:not(:disabled):hover { border-color:#8ec0f8; background:linear-gradient(180deg,#4a98f2,#317bd9); box-shadow:0 9px 22px rgba(37,105,194,.42); }
    .stash-115-batch-dock .stash-115-batch-primary:disabled { opacity:.52; cursor:not-allowed; box-shadow:none; }
    .stash-115-batch-scope-note { display:flex; align-items:center; gap:7px; padding-top:9px; border-top:1px solid rgba(137,158,180,.22); color:#e6bd78; font-size:11.5px; line-height:1.45; }
    .stash-115-batch-scope-note::before { content:''; flex:none; width:6px; height:6px; border-radius:50%; background:#e5a644; box-shadow:0 0 0 3px rgba(229,166,68,.15); }
    .stash-115-batch-scope-note strong { flex:none; color:#ffd79a; font-weight:750; white-space:nowrap; }
    .stash-115-batch-dock .stash-115-batch-scope-button { width:100%; min-width:0; padding:9px 6px; border:1px solid rgba(224,163,76,.72); border-radius:8px; background:rgba(55,45,31,.72); color:#ffdc9f; font-size:12px; font-weight:700; line-height:1.35; white-space:nowrap; box-shadow:none; }
    .stash-115-batch-dock .stash-115-batch-scope-button:not(:disabled):hover { border-color:#f0b965; background:rgba(92,64,29,.58); color:#fff1d8; }
    .stash-115-batch-dock .stash-115-batch-primary:disabled,.stash-115-batch-dock .stash-115-batch-scope-button:disabled,.stash-115-page-selection .btn:disabled { opacity:.52; cursor:not-allowed; }
    @media (max-width:640px) {
      .stash-115-batch-dock { bottom:max(12px,env(safe-area-inset-bottom)); width:min(272px,var(--stash-115-scene-card-width,272px),calc(50% - 26px)); padding:10px; }
      .stash-115-filter-batch-dock { left:20px; }
      .stash-115-selection-batch-dock { right:20px; }
      .stash-115-batch-dock-head { flex-wrap:wrap; align-items:flex-start; gap:5px 6px; margin-bottom:8px; }
      .stash-115-batch-dock-title { font-size:12px; line-height:1.25; }
      .stash-115-batch-dock-summary { max-width:22vw; padding:1px 6px; font-size:10.5px; line-height:1.25; text-align:right; white-space:normal; }
      .stash-115-batch-dock .stash-115-batch-primary { padding:9px 5px; font-size:12px; line-height:1.28; white-space:normal; }
      .stash-115-batch-dock .stash-115-batch-scope-button { padding:8px 4px; font-size:11px; line-height:1.3; white-space:normal; }
      .stash-115-batch-scope-note { position:relative; display:block; padding-top:7px; padding-left:11px; font-size:10px; }
      .stash-115-batch-scope-note::before { position:absolute; left:0; top:12px; margin:0; }
      .stash-115-batch-scope-note strong { display:block; margin-bottom:2px; white-space:normal; }
      .stash-115-page-selection { gap:5px; }
      .stash-115-page-selection .btn { padding:6px 4px; font-size:11px; }
    }
    @media (max-width:350px) {
      .stash-115-batch-dock-head { gap:5px 4px; }
      .stash-115-batch-dock-summary { padding:1px 4px; }
      .stash-115-batch-scope-note { font-size:9.5px; }
      .stash-115-page-selection { flex-direction:column; gap:5px; }
    }
    .thumbnail-section.stash-library-cover { position:relative; }
    .${libraryBadgeClass} { position:absolute; top:8px; left:8px; z-index:6; padding:3px 8px; border:1px solid rgba(255,255,255,.42); border-radius:5px; background:rgba(26,116,72,.96); color:#fff; font-size:12px; font-weight:700; line-height:1.35; pointer-events:none; box-shadow:0 2px 8px rgba(0,0,0,.48); }
    .${libraryBadgeClass}[data-status="hasWatch"] { background:rgba(178,124,16,.97); }
    .${libraryBadgeClass}[data-status="filter"] { background:rgba(178,43,43,.97); }
    .${libraryBadgeClass}[data-status="favorite"] { background:rgba(35,123,162,.97); }
    .${libraryBadgeClass}[data-status="hasFail"] { background:rgba(91,98,106,.97); }
    .stash-library-card-status { display:inline-flex; align-items:center; justify-content:center; margin:0 0 0 10px; padding:3px 8px; border:1px solid rgba(255,255,255,.32); border-radius:5px; background:rgba(26,116,72,.96); color:#fff; font-size:12px; font-weight:700; line-height:1.35; white-space:nowrap; vertical-align:middle; pointer-events:none; }
    .stash-library-card-status[data-status="hasWatch"] { background:rgba(178,124,16,.97); }
    .stash-library-card-status[data-status="filter"] { background:rgba(178,43,43,.97); }
    .stash-library-card-status[data-status="favorite"] { background:rgba(35,123,162,.97); }
    .stash-library-card-status[data-status="hasFail"] { background:rgba(91,98,106,.97); }
    .stash-jhs-statuses { display:inline-flex; flex-wrap:wrap; align-items:center; gap:7px; margin:0; vertical-align:middle; }
    .stash-jhs-status-button { padding:7px 13px; border:1px solid #596775; border-radius:6px; background:#303943; color:#e8edf2; font-size:13px; font-weight:650; line-height:1.2; cursor:pointer; }
    .stash-jhs-status-button:hover { border-color:#8ca1b5; background:#3b4651; }
    .stash-jhs-status-button[data-status="hasDown"].active { border-color:#63b845; background:#34752a; color:#fff; }
    .stash-jhs-status-button[data-status="hasWatch"].active { border-color:#d6a938; background:#8b6813; color:#fff; }
    .stash-jhs-status-button[data-status="filter"].active { border-color:#db5555; background:#9d2d2d; color:#fff; }
    .stash-jhs-status-button[data-status="favorite"].active { border-color:#45a9d2; background:#236b89; color:#fff; }
    .stash-jhs-status-button[data-status="hasFail"].active { border-color:#8e969e; background:#525960; color:#fff; }
    .stash-jhs-status-button:disabled { opacity:.7; cursor:wait; }
    .stash-jhs-status-error { width:100%; color:#ff9d9d; font-size:12px; }
    #${jhsGlobalStatusErrorId} { position:fixed; top:16px; left:50%; transform:translateX(-50%); z-index:12000; max-width:min(720px,calc(100vw - 32px)); padding:11px 16px; border:1px solid #b95858; border-radius:7px; background:rgba(87,28,28,.97); color:#ffe4e4; box-shadow:0 4px 20px rgba(0,0,0,.4); font-size:13px; }
    #${categoryBoardsId} { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:0 0 16px; padding:12px 14px; border:1px solid rgba(127,127,127,.25); border-radius:8px; background:rgba(32,37,43,.92); }
    #${categoryBoardsId} .stash-category-board-label { margin-right:4px; color:#b9c4ce; font-size:13px; }
    #${categoryBoardsId} .stash-category-board-link { padding:6px 16px; border:1px solid #49525c; border-radius:6px; color:#dbe3ea; text-decoration:none; }
    #${categoryBoardsId} .stash-category-board-link:hover { border-color:#7d91a6; color:#fff; text-decoration:none; }
    #${categoryBoardsId} .stash-category-board-link.active { border-color:#3f80c3; background:#245b8c; color:#fff; }
    .${tagToggleId} { padding:7px 14px; border:1px solid #596775; border-radius:7px; background:#303943; color:#e8edf2; font-size:13px; font-weight:650; cursor:pointer; }
    .${tagToggleId}.active { border-color:#3f80c3; background:#245b8c; color:#fff; }
    #${tagBarId} { display:flex; flex-wrap:wrap; align-items:center; gap:9px; margin:10px 0 16px; padding:10px 12px; border:1px solid #3f80c3; border-radius:8px; background:rgba(21,42,60,.96); color:#e8f2fb; box-shadow:0 5px 20px rgba(0,0,0,.3); }
    #${tagBarId}[hidden] { display:none !important; }
    #${tagBarId} .stash-tag-multi-count { font-weight:700; }
    #${tagBarId} .stash-tag-multi-labels { min-width:120px; max-width:min(760px,70vw); color:#c5d8e9; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    #${tagBarId} button { padding:6px 12px; border:1px solid #63788b; border-radius:6px; background:#344555; color:#f2f7fb; cursor:pointer; }
    #${tagBarId} button:hover:not(:disabled) { border-color:#8fb5d4; background:#40586c; }
    #${tagBarId} button:disabled { opacity:.45; cursor:not-allowed; }
    a.stash-tag-selectable { cursor:pointer; }
    a.stash-tag-selected { outline:2px solid #53a4e8; outline-offset:2px; background-color:rgba(63,128,195,.3) !important; color:#fff !important; }
    .stash-av123-play { position:fixed; right:18px; bottom:64px; z-index:10000; margin:0; white-space:nowrap; box-shadow:0 4px 18px rgba(0,0,0,.35); }
    html.${av123ScrollLockClass}, body.${av123ScrollLockClass} { overflow:hidden !important; overscroll-behavior:none; }
    #${av123OverlayId} { position:fixed; inset:0; z-index:30000; display:flex; align-items:center; justify-content:center; padding:18px; overflow:hidden; background:rgba(0,0,0,.8); backdrop-filter:blur(3px); }
    #${av123OverlayId} .stash-av123-dialog { width:min(1180px,96vw); max-height:92vh; overflow:hidden; border:1px solid #48535e; border-radius:10px; background:#11151a; box-shadow:0 20px 70px rgba(0,0,0,.8); display:flex; flex-direction:column; }
    #${av123OverlayId} .stash-av123-dialog-head { flex:0 0 auto; display:flex; align-items:center; justify-content:space-between; gap:12px; padding:7px 12px; background:#20262d; color:#eef2f5; }
    #${av123OverlayId} .stash-av123-dialog-head strong { font-size:14px; }
    #${av123OverlayId} .stash-av123-close { padding:6px 13px; border:1px solid #687583; border-radius:6px; background:#343d46; color:#fff; cursor:pointer; }
    #${av123OverlayId} .stash-av123-close:hover { background:#46515c; }
    #${av123OverlayId} .stash-av123-frame-host { flex:0 1 auto; width:100%; aspect-ratio:16/9; max-height:calc(92vh - 52px); overflow:hidden; background:#000; }
    #${av123OverlayId} iframe { display:block; width:100%; height:100%; border:0; overflow:hidden; background:#000; }
    #${av123NoFileId} { position:relative; display:block; width:100%; height:auto; min-height:0; aspect-ratio:16/9; padding:0; overflow:hidden; background:#050607; }
    #${av123NoFileId} .stash-av123-cover { position:absolute; inset:0; display:block; width:100%; height:100%; object-fit:contain; }
    #${av123NoFileId} .stash-av123-cover-shade { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:linear-gradient(transparent 45%,rgba(0,0,0,.48)); }
    #${av123NoFileId} .stash-av123-cover-play { padding:15px 28px; border:2px solid rgba(255,255,255,.9); border-radius:999px; background:rgba(26,116,72,.94); color:#fff; font-size:18px; font-weight:600; white-space:nowrap; box-shadow:0 5px 24px rgba(0,0,0,.55); cursor:pointer; }
    #${av123NoFileId} .stash-av123-cover-play:hover { background:rgba(32,145,90,.98); transform:scale(1.04); }
    #${modalId} { position:fixed; inset:0; z-index:20000; background:rgba(0,0,0,.65); display:flex; align-items:center; justify-content:center; padding:20px; }
    #${modalId} .stash-115-dialog { width:min(920px,96vw); max-height:88vh; overflow:hidden; background:#20252b; color:#eef2f5; border-radius:10px; box-shadow:0 16px 60px #000; display:flex; flex-direction:column; }
    #${modalId} .stash-115-head { display:flex; align-items:center; justify-content:space-between; padding:16px 20px; border-bottom:1px solid #3b424a; }
    #${modalId} .stash-115-head h3 { margin:0; }
    #${modalId} .stash-115-body { padding:14px 20px; overflow:auto; }
    #${modalId} .stash-115-modes { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:0 0 12px; padding:10px 12px; border:1px solid #3d4650; border-radius:7px; background:rgba(15,18,21,.38); }
    #${modalId} .stash-115-mode-label { margin-right:3px; color:#c6d0d9; font-weight:650; }
    #${modalId} .stash-115-mode { padding:7px 13px; border:1px solid #596775; border-radius:6px; background:#303943; color:#e8edf2; font-weight:650; cursor:pointer; }
    #${modalId} .stash-115-mode.active { border-color:#3f80c3; background:#245b8c; color:#fff; }
    #${modalId} .stash-115-mode-note { color:#aeb9c3; font-size:12px; }
    #${modalId} .stash-115-summary { line-height:1.8; margin-bottom:10px; }
    #${modalId} .stash-115-status-filters { display:flex; flex-wrap:wrap; gap:6px; margin-top:5px; }
    #${modalId} .stash-115-status-button { padding:4px 10px; border:1px solid #596775; border-radius:5px; background:#303943; color:#e8edf2; font-size:12px; font-weight:650; cursor:pointer; }
    #${modalId} .stash-115-status-button.active { border-color:#3f80c3; background:#245b8c; color:#fff; }
    #${modalId} .stash-115-status-button[data-status-filter="failed"].active { border-color:#c95c5c; background:#873b3b; }
    #${modalId} .stash-115-canonical { color:#b9c4ce; font-size:12px; margin:-5px 0 10px; }
    #${modalId} .stash-115-error { color:#ff9d9d; white-space:pre-wrap; }
    #${modalId} .stash-115-source-tools { display:flex; flex-wrap:wrap; align-items:center; gap:7px; margin:4px 0 10px; padding:7px 9px; border:1px solid #3d4650; border-radius:7px; background:rgba(21,26,31,.65); }
    #${modalId} .stash-115-source-tools[hidden] { display:none !important; }
    #${modalId} .stash-115-source-label { color:#b9c4ce; font-size:12px; margin-right:2px; }
    #${modalId} .stash-115-source-button { padding:4px 10px; border:1px solid #596775; border-radius:5px; background:#303943; color:#e8edf2; font-size:12px; font-weight:650; cursor:pointer; }
    #${modalId} .stash-115-source-button.active { border-color:#3f80c3; background:#245b8c; color:#fff; }
    #${modalId} .stash-115-source-button:disabled { opacity:.35; cursor:not-allowed; }
    #${modalId} .stash-115-source-count { margin-left:auto; color:#9eabb7; font-size:11.5px; }
    #${modalId} .stash-115-items { max-height:42vh; overflow:auto; border-top:1px solid #3b424a; }
    #${modalId} .stash-115-item { padding:8px 0; border-bottom:1px solid #343b43; font-size:13px; }
    #${modalId} .stash-115-item a { word-break:break-all; }
    #${modalId} .stash-115-magnets { padding:8px 0 0; color:#b9c4ce; }
    #${modalId} .stash-115-candidate { display:grid; grid-template-columns:auto minmax(0,1fr); gap:8px; margin:7px 0; padding:9px 10px; border:1px solid #3d4650; border-radius:7px; background:rgba(15,18,21,.45); }
    #${modalId} .stash-115-candidate.selected { border-color:#3f80c3; background:rgba(36,91,140,.22); }
    #${modalId} .stash-115-candidate input { margin-top:4px; }
    #${modalId} .stash-115-candidate-body { min-width:0; }
    #${modalId} .stash-115-candidate-head { display:flex; flex-wrap:wrap; align-items:center; gap:6px; color:#e7edf2; }
    #${modalId} .stash-115-candidate-chip { padding:1px 6px; border-radius:4px; background:#303943; color:#d8e7f5; font-size:11px; white-space:nowrap; }
    #${modalId} .stash-115-candidate-name { margin-top:5px; color:#d5dde4; line-height:1.45; word-break:break-word; }
    #${modalId} .stash-115-candidate-magnet { display:block; margin-top:5px; color:#9fd0ff; font:11px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace; white-space:pre-wrap; word-break:break-all; user-select:text; }
    #${modalId} .stash-115-candidate-links { display:flex; flex-wrap:wrap; gap:10px; margin-top:5px; font-size:11px; }
    #${modalId} .stash-115-selection-summary { margin:7px 0 2px; padding:5px 8px; border-left:3px solid #3f80c3; background:rgba(63,128,195,.1); color:#d9e8f6; }
    #${modalId} .stash-115-m3u8 { display:grid; grid-template-columns:auto minmax(0,1fr); gap:8px; margin:7px 0; padding:8px 10px; border:1px solid #3d4650; border-radius:7px; background:rgba(15,18,21,.45); color:#d5dde4; line-height:1.5; }
    #${modalId} .stash-115-m3u8.selected { border-color:#3f80c3; background:rgba(36,91,140,.22); }
    #${modalId} .stash-115-m3u8 input { margin-top:4px; }
    #${modalId} .stash-115-progress { margin:6px 0; padding:6px 9px; border-left:3px solid #d39b32; background:rgba(211,155,50,.1); color:#f1d59c; font-family:ui-monospace,SFMono-Regular,Consolas,monospace; font-size:11.5px; line-height:1.5; }
    #${modalId} .stash-115-output { margin-top:5px; color:#a8d9a5; font:11px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace; white-space:pre-wrap; word-break:break-all; user-select:text; }
    #${modalId} .stash-115-foot { display:flex; justify-content:flex-end; gap:10px; padding:14px 20px; border-top:1px solid #3b424a; }
    #${modalId} .stash-115-controls { display:flex; flex-wrap:wrap; gap:8px; margin-right:auto; }
    #${taskCenterNavId} > a { cursor:pointer; white-space:nowrap; }
    #${taskCenterNavId} .stash-task-center-badge { display:inline-block; min-width:19px; margin-left:5px; padding:1px 5px; border-radius:10px; background:#43505c; color:#fff; font-size:11px; line-height:1.25; text-align:center; }
    #${taskCenterNavId} .stash-task-center-badge.active { background:#286fa8; }
    .${privacyModeHiddenClass} { display:none !important; }
    .${privacyModeSlotClass} { display:inline-flex; align-items:center; }
    .stash-privacy-mode-toggle { display:inline-flex; align-items:center; gap:7px; height:34px; margin:0; padding:0 4px; border:0; border-radius:5px; background:transparent; color:#e7edf2; cursor:pointer; box-shadow:none; }
    .stash-privacy-mode-toggle:hover { background:transparent; color:#fff; }
    .stash-privacy-mode-toggle:focus-visible { outline:2px solid #59a9e1; outline-offset:2px; }
    .stash-privacy-mode-label { font-size:13px; line-height:1; white-space:nowrap; }
    .stash-privacy-mode-switch { position:relative; display:inline-block; width:34px; height:18px; flex:0 0 34px; border-radius:999px; background:#56616c; box-shadow:inset 0 0 0 1px rgba(255,255,255,.16); transition:background .18s ease; }
    .stash-privacy-mode-switch::after { content:''; position:absolute; left:2px; top:2px; width:14px; height:14px; border-radius:50%; background:#f2f5f8; box-shadow:0 1px 3px rgba(0,0,0,.45); transition:transform .18s ease; }
    .stash-privacy-mode-toggle[aria-pressed="true"] { color:#b9dcff; }
    .stash-privacy-mode-toggle[aria-pressed="true"] .stash-privacy-mode-switch { background:#2f85c6; }
    .stash-privacy-mode-toggle[aria-pressed="true"] .stash-privacy-mode-switch::after { transform:translateX(16px); }
    @media (prefers-reduced-motion:reduce) { .stash-privacy-mode-switch, .stash-privacy-mode-switch::after { transition:none; } }
    html.stash-privacy-mode .card .thumbnail-section img,
    html.stash-privacy-mode .card .thumbnail-section video,
    html.stash-privacy-mode .card .thumbnail-section canvas { filter:blur(22px) saturate(.85); transform:scale(1.08); transform-origin:center; }
    #${taskCenterModalId} { position:fixed; inset:0; z-index:10020; display:none; align-items:center; justify-content:center; padding:20px; background:rgba(0,0,0,.72); }
    #${taskCenterModalId} .stash-task-center-dialog { display:flex; flex-direction:column; width:min(1120px,100%); max-height:92vh; overflow:hidden; border:1px solid #46515c; border-radius:10px; background:#20252b; color:#e7edf2; box-shadow:0 16px 50px rgba(0,0,0,.5); }
    #${taskCenterModalId} .stash-task-center-head { display:flex; align-items:center; gap:10px; padding:14px 18px; border-bottom:1px solid #3b424a; flex-wrap:wrap; }
    #${taskCenterModalId} .stash-task-center-tabs { display:inline-flex; gap:6px; margin-right:auto; padding:3px; border:1px solid rgba(132,172,210,.26); border-radius:9px; background:rgba(11,20,30,.55); }
    #${taskCenterModalId} .stash-task-center-tab { padding:6px 13px; border:0; border-radius:7px; background:transparent; color:#b8c7d6; font-size:13.5px; font-weight:650; cursor:pointer; }
    #${taskCenterModalId} .stash-task-center-tab.active { background:linear-gradient(180deg,#2d7dd2,#1e5da3); color:#fff; box-shadow:0 3px 10px rgba(31,106,186,.35); }
    #${taskCenterModalId} .stash-settings-wrap { display:flex; flex-direction:column; gap:14px; }
    #${taskCenterModalId} .stash-settings-banner { padding:10px 13px; border:1px solid rgba(110,175,240,.32); border-radius:9px; background:rgba(24,52,80,.42); color:#cfe6ff; font-size:12.5px; line-height:1.55; }
    #${taskCenterModalId} .stash-settings-banner.warn { border-color:rgba(235,176,84,.48); background:rgba(78,52,18,.42); color:#ffe0a8; }
    #${taskCenterModalId} .stash-settings-group { padding:14px 16px; border:1px solid rgba(126,160,192,.24); border-radius:11px; background:rgba(17,28,40,.72); }
    #${taskCenterModalId} .stash-settings-group h4 { margin:0 0 11px; font-size:15px; color:#86cbff; display:flex; align-items:center; justify-content:space-between; gap:8px; }
    #${taskCenterModalId} .stash-settings-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:11px 14px; align-items:start; }
    #${taskCenterModalId} .stash-settings-field { display:flex; flex-direction:column; gap:5px; font-size:12.5px; color:#c8d6e3; }
    #${taskCenterModalId} .stash-settings-field.full { grid-column:1 / -1; }
    #${taskCenterModalId} .stash-settings-label-row { display:flex; align-items:center; flex-wrap:wrap; gap:6px; min-height:22px; }
    #${taskCenterModalId} .stash-settings-field label { display:flex; align-items:center; gap:7px; font-weight:600; color:#dce7f2; margin:0; }
    #${taskCenterModalId} .stash-settings-help-btn { flex:none; display:inline-flex; align-items:center; justify-content:center; width:19px; height:19px; margin:0; padding:0; border:1px solid rgba(114,184,248,.48); border-radius:50%; background:rgba(28,58,88,.75); color:#a3d6ff; font-size:11.5px; font-weight:800; font-family:ui-sans-serif,system-ui,-apple-system,sans-serif; line-height:1; cursor:pointer; user-select:none; transition:background-color .15s ease,border-color .15s ease,color .15s ease,box-shadow .15s ease,transform .12s ease; }
    #${taskCenterModalId} .stash-settings-help-btn:hover { border-color:#82c8ff; background:rgba(44,96,150,.92); color:#fff; box-shadow:0 0 10px rgba(82,172,255,.38); }
    #${taskCenterModalId} .stash-settings-help-btn.is-open { border-color:#93d5ff; background:linear-gradient(180deg,#378fe8,#2166b4); color:#fff; box-shadow:0 0 0 2px rgba(92,173,250,.28),0 3px 10px rgba(27,102,184,.5); }
    @media (pointer:coarse), (max-width:720px) { #${taskCenterModalId} .stash-settings-help-btn { width:22px; height:22px; font-size:12px; } }
    .stash-settings-popover { position:fixed; z-index:10040; box-sizing:border-box; width:min(420px,calc(100vw - 24px)); max-height:min(420px,calc(100vh - 28px)); display:flex; flex-direction:column; overflow:visible; pointer-events:auto; }
    .stash-settings-popover-inner { position:relative; z-index:1; display:flex; flex-direction:column; width:100%; max-height:inherit; min-height:0; overflow:hidden; border:1px solid rgba(112,184,248,.52); border-radius:12px; background:radial-gradient(320px 180px at 100% 0%,rgba(66,158,250,.18),transparent 70%),linear-gradient(165deg,rgba(21,36,53,.98),rgba(11,20,31,.99)); color:#dce8f5; font-size:12.5px; line-height:1.58; box-shadow:0 22px 56px rgba(0,0,0,.68),0 0 0 1px rgba(130,198,255,.12),inset 0 1px 0 rgba(255,255,255,.08); backdrop-filter:blur(14px); }
    .stash-settings-popover-arrow { position:absolute; z-index:2; width:12px; height:12px; box-sizing:border-box; pointer-events:none; transform:translateX(-50%) rotate(45deg); }
    .stash-settings-popover[data-placement="top"] .stash-settings-popover-arrow { bottom:-6px; background:#0c1521; border-right:1px solid rgba(112,184,248,.52); border-bottom:1px solid rgba(112,184,248,.52); }
    .stash-settings-popover[data-placement="bottom"] .stash-settings-popover-arrow { top:-6px; background:#162739; border-left:1px solid rgba(112,184,248,.52); border-top:1px solid rgba(112,184,248,.52); }
    .stash-settings-popover-head { flex:0 0 auto; display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 13px 9px; border-bottom:1px solid rgba(126,168,208,.22); background:linear-gradient(90deg,rgba(56,132,214,.18),rgba(20,35,52,.22) 65%,transparent); }
    .stash-settings-popover-title { min-width:0; color:#92d2ff; font-size:13px; font-weight:750; line-height:1.35; word-break:break-word; }
    .stash-settings-popover-close { flex:none; display:inline-flex; align-items:center; justify-content:center; width:24px; height:24px; margin:0; padding:0; border:1px solid rgba(132,172,210,.32); border-radius:6px; background:rgba(32,50,70,.78); color:#cfe0f0; font-size:16px; font-weight:600; line-height:1; cursor:pointer; }
    .stash-settings-popover-close:hover { border-color:#84c6ff; background:rgba(52,82,114,.92); color:#fff; }
    .stash-settings-popover-body { flex:1 1 auto; min-height:0; padding:10px 13px 12px; overflow-y:auto; overscroll-behavior:contain; }
    .stash-settings-popover-sec { margin-top:8px; }
    .stash-settings-popover-sec:first-child { margin-top:0; }
    .stash-settings-popover-sec-title { color:#a9d5ff; font-weight:700; margin-right:4px; }
    .stash-settings-popover-sec-text { white-space:pre-line; word-break:break-word; color:#d8e6f3; }
    .stash-settings-popover-sec.is-risk { margin-top:9px; padding:8px 10px; border:1px solid rgba(238,174,76,.5); border-left:3px solid #f0ad4e; border-radius:8px; background:rgba(78,48,14,.44); color:#ffe4b3; }
    .stash-settings-popover-sec.is-risk .stash-settings-popover-sec-title { color:#ffcc7a; }
    .stash-settings-popover-sec.is-risk .stash-settings-popover-sec-text { color:#ffe4b3; }
    .stash-settings-help-examples { display:flex; flex-direction:column; gap:5px; margin-top:6px; }
    .stash-settings-help-example { display:flex; align-items:center; flex-wrap:wrap; gap:6px; padding:5px 8px; border:1px solid rgba(124,168,210,.25); border-radius:7px; background:rgba(6,12,20,.76); }
    .stash-settings-help-ex-tag { flex:none; padding:1px 6px; border-radius:4px; background:rgba(52,104,158,.38); color:#bce0ff; font-size:11px; font-weight:650; }
    .stash-settings-help-ex-code { flex:1 1 auto; min-width:120px; color:#f0f7ff; font:11.5px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace; word-break:break-all; user-select:all; }
    .stash-settings-help-copy { flex:none; margin-left:auto; padding:2px 9px; border:1px solid rgba(114,176,238,.4); border-radius:5px; background:#1c344d; color:#dff0ff; font-size:11px; font-weight:650; cursor:pointer; }
    .stash-settings-help-copy:hover { border-color:#82c6ff; background:#264769; color:#fff; }
    .stash-settings-help-copy.copied { border-color:rgba(80,196,140,.65); background:rgba(34,112,74,.6); color:#c4f8dc; }
    #${taskCenterModalId} .stash-settings-field input[type="text"], #${taskCenterModalId} .stash-settings-field input[type="password"], #${taskCenterModalId} .stash-settings-field input[type="number"], #${taskCenterModalId} .stash-settings-field select, #${taskCenterModalId} .stash-settings-field textarea { width:100%; box-sizing:border-box; padding:7px 10px; border:1px solid rgba(132,168,204,.32); border-radius:7px; background:#0e1722; color:#eef4fa; font-size:13px; }
    #${taskCenterModalId} .stash-settings-field textarea { min-height:58px; resize:vertical; font-family:monospace; }
    #${taskCenterModalId} .stash-settings-hint { color:#93a6b8; font-size:11.5px; line-height:1.45; }
    #${taskCenterModalId} .stash-settings-secret-row { display:flex; gap:8px; align-items:center; }
    #${taskCenterModalId} .stash-settings-secret-badge { flex:none; padding:2px 7px; border-radius:999px; font-size:11px; font-weight:650; }
    #${taskCenterModalId} .stash-settings-secret-badge.ok { background:rgba(46,160,98,.25); border:1px solid rgba(72,199,130,.45); color:#9ef0c0; }
    #${taskCenterModalId} .stash-settings-secret-badge.empty { background:rgba(130,145,160,.2); border:1px solid rgba(150,165,180,.32); color:#b7c4d0; }
    #${taskCenterModalId} .stash-settings-preview { margin-top:8px; padding:9px 11px; border:1px dashed rgba(114,174,235,.38); border-radius:8px; background:rgba(10,18,27,.68); font-size:12px; line-height:1.6; color:#cde2f7; font-family:monospace; word-break:break-all; }
    #${taskCenterModalId} .stash-settings-actions { display:flex; flex-wrap:wrap; align-items:center; gap:9px; margin-top:10px; }
    #${taskCenterModalId} .stash-settings-btn { padding:7px 13px; border:1px solid rgba(122,174,226,.42); border-radius:7px; background:#20364d; color:#eaf3fc; font-size:12.5px; font-weight:650; cursor:pointer; }
    #${taskCenterModalId} .stash-settings-btn.primary { border-color:#5ca8f8; background:linear-gradient(180deg,#3385de,#2366b2); color:#fff; padding:9px 20px; font-size:13.5px; }
    #${taskCenterModalId} .stash-settings-btn:disabled { opacity:.55; cursor:not-allowed; }
    #${taskCenterModalId} .stash-settings-test-out { margin-top:8px; padding:9px 11px; border-radius:8px; background:rgba(9,15,22,.78); border:1px solid rgba(126,160,192,.25); font-size:12px; line-height:1.55; white-space:pre-wrap; word-break:break-word; color:#d7e5f2; }
    #${taskCenterModalId} .stash-settings-test-out.ok { border-color:rgba(72,199,130,.5); color:#b7f5d0; }
    #${taskCenterModalId} .stash-settings-test-out.fail { border-color:rgba(240,108,108,.55); color:#ffb8b4; }
    #${pluginSettingsShortcutId} { margin:12px 0; padding:12px 15px; border:1px solid rgba(105,167,242,.4); border-radius:10px; background:linear-gradient(145deg,rgba(26,44,64,.92),rgba(16,28,42,.94)); display:flex; align-items:center; justify-content:space-between; gap:12px; color:#e6eff8; }
    @media (max-width:720px) { #${taskCenterModalId} .stash-settings-grid { grid-template-columns:minmax(0,1fr); } }
    #${taskCenterModalId} .stash-task-center-head h3 { margin:0 auto 0 0; font-size:19px; }
    #${taskCenterModalId} .stash-task-center-head button { padding:6px 11px; border:1px solid #596775; border-radius:5px; background:#303943; color:#e8edf2; cursor:pointer; }
    #${taskCenterModalId} .stash-task-center-body { padding:16px 18px; overflow:auto; }
    #${taskCenterModalId} .stash-task-center-error { color:#ffaaa5; }
    #${taskCenterModalId} .stash-task-center-summary { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin-bottom:16px; }
    #${taskCenterModalId} .stash-task-center-card { padding:11px 13px; border:1px solid #3d4650; border-radius:7px; background:#272e35; }
    #${taskCenterModalId} .stash-task-center-card span { display:block; color:#9eabb7; font-size:12px; }
    #${taskCenterModalId} .stash-task-center-card strong { display:block; margin-top:4px; font-size:22px; }
    #${taskCenterModalId} .stash-task-center-section { margin-top:16px; }
    #${taskCenterModalId} .stash-task-center-section h4 { margin:0 0 9px; font-size:16px; }
    #${taskCenterModalId} .stash-task-center-meta { margin:5px 0; color:#b9c4ce; font-size:12.5px; line-height:1.55; }
    #${taskCenterModalId} .stash-task-center-progress { height:9px; margin:10px 0; overflow:hidden; border-radius:5px; background:#39434d; }
    #${taskCenterModalId} .stash-task-center-progress > div { height:100%; border-radius:5px; background:#3f80c3; transition:width .25s; }
    #${taskCenterModalId} .stash-task-center-row { padding:10px 0; border-top:1px solid #39414a; }
    #${taskCenterModalId} .stash-task-center-row-head { display:flex; align-items:center; flex-wrap:wrap; gap:7px; }
    #${taskCenterModalId} .stash-task-center-row-head a { color:#9fd0ff; text-decoration:none; }
    #${taskCenterModalId} .stash-task-center-actions { display:flex; align-items:center; gap:5px; margin-left:6px; }
    #${taskCenterModalId} .stash-task-center-action { padding:3px 8px; border:1px solid #596775; border-radius:4px; background:#303943; color:#e8edf2; font-size:11.5px; cursor:pointer; }
    #${taskCenterModalId} .stash-task-center-action:hover:not(:disabled) { border-color:#7da7d0; background:#384654; }
    #${taskCenterModalId} .stash-task-center-action[data-task-action="cancel"] { border-color:#8c4c48; color:#ffd0cc; }
    #${taskCenterModalId} .stash-task-center-action:disabled { opacity:.4; cursor:not-allowed; }
    #${taskCenterModalId} .stash-task-center-status { padding:2px 7px; border-radius:4px; background:#43505c; color:#fff; font-size:11px; }
    #${taskCenterModalId} .stash-task-center-status[data-tone="active"] { background:#286fa8; }
    #${taskCenterModalId} .stash-task-center-status[data-tone="success"] { background:#34752a; }
    #${taskCenterModalId} .stash-task-center-status[data-tone="failed"] { background:#9b3f3b; }
    #${taskCenterModalId} .stash-task-center-status[data-tone="waiting"] { background:#8b682b; }
    #${taskCenterModalId} .stash-task-center-time { margin-left:auto; color:#8f9ca8; font-size:11.5px; }
    #${taskCenterModalId} .stash-task-center-empty { padding:12px 0; color:#9eabb7; }
    @media (max-width:700px) { #${taskCenterModalId} { padding:8px; } #${taskCenterModalId} .stash-task-center-summary { grid-template-columns:repeat(2,minmax(0,1fr)); } #${taskCenterModalId} .stash-task-center-time { width:100%; margin-left:0; } }
  `;
  document.head.appendChild(style);
  const themeStyle = document.createElement('style');
  themeStyle.dataset.stash115Theme = 'obsidian';
  themeStyle.textContent = `
    :root {
      --s115-bg:#0a0f15;
      --s115-bg-soft:#0f1721;
      --s115-panel:rgba(17,26,37,.88);
      --s115-panel-solid:#111a25;
      --s115-panel-raised:#172331;
      --s115-border:rgba(126,160,192,.18);
      --s115-border-strong:rgba(126,176,225,.36);
      --s115-text:#f2f6fa;
      --s115-muted:#9aacbe;
      --s115-accent:#67b7ff;
      --s115-accent-strong:#2782e3;
      --s115-success:#50c48c;
      --s115-warning:#e6ad52;
      --s115-danger:#ef6b6b;
      --s115-radius:12px;
      --s115-shadow:0 18px 48px rgba(0,0,0,.34),0 1px 0 rgba(255,255,255,.045) inset;
    }
    html { color-scheme:dark; background:var(--s115-bg); }
    body {
      background:
        radial-gradient(1100px 560px at 8% -8%,rgba(50,124,206,.18),transparent 62%),
        radial-gradient(900px 520px at 96% 0%,rgba(34,148,148,.12),transparent 58%),
        linear-gradient(180deg,#0d141d 0%,#0a0f15 46%,#090d12 100%);
      background-attachment:fixed;
      color:var(--s115-text);
      letter-spacing:.005em;
    }
    ::selection { background:rgba(78,156,242,.42); color:#fff; }
    * { scrollbar-width:thin; scrollbar-color:#34485d transparent; }
    ::-webkit-scrollbar { width:10px; height:10px; }
    ::-webkit-scrollbar-thumb { background:#2c4054; border:2px solid transparent; border-radius:999px; background-clip:padding-box; }
    ::-webkit-scrollbar-thumb:hover { background:#3d5872; border:2px solid transparent; background-clip:padding-box; }
    :where(a,button,input,select,textarea,[tabindex]):focus-visible { outline:2px solid rgba(103,183,255,.85); outline-offset:2px; }
    a { color:#8fc8ff; }
    a:hover { color:#c4e2ff; }

    .top-nav.navbar { background:rgba(8,13,20,.86) !important; border-bottom:1px solid var(--s115-border); box-shadow:0 10px 34px rgba(0,0,0,.32); backdrop-filter:blur(18px) saturate(145%); }
    .top-nav .navbar-brand { opacity:.96; filter:drop-shadow(0 3px 12px rgba(72,151,235,.28)); }
    .top-nav .navbar-nav:not(.navbar-buttons) > .nav-link > a.btn { background:transparent; color:#aebfd0; border:1px solid transparent; border-radius:10px; transition:color .16s ease,background-color .16s ease,border-color .16s ease,box-shadow .16s ease; }
    .top-nav .navbar-nav:not(.navbar-buttons) > .nav-link > a.btn:hover { color:#f5f9fd; background:rgba(118,161,205,.11); border-color:rgba(135,178,220,.15); }
    .top-nav .navbar-nav:not(.navbar-buttons) > .nav-link > a.btn.active { color:#fff; background:linear-gradient(180deg,rgba(67,145,230,.34),rgba(38,102,184,.28)); border-color:rgba(112,180,255,.38); box-shadow:0 5px 18px rgba(26,95,174,.22),inset 0 1px 0 rgba(255,255,255,.08); }
    .top-nav .nav-utility, .top-nav .nav-link { color:#aebfd0; }
    .top-nav .nav-utility > .btn, .top-nav .nav-utility.btn { background:transparent; color:#aebfd0; border-color:transparent; border-radius:9px; }
    .top-nav .nav-utility > .btn:hover, .top-nav .nav-utility.btn:hover { color:#fff; background:rgba(118,161,205,.12); }
    .top-nav .navbar-buttons .btn:not(.minimal) { background:linear-gradient(180deg,#4398f3,#2778d5); border-color:#6fb4fb; color:#fff; box-shadow:0 6px 18px rgba(32,102,190,.28); }

    .card:not(.grid-card) { background:linear-gradient(180deg,rgba(22,33,46,.94),rgba(14,22,32,.96)); border:1px solid var(--s115-border); border-radius:var(--s115-radius); box-shadow:var(--s115-shadow); color:var(--s115-text); }
    .scene-card.card, .performer-card.card, .movie-card.card, .studio-card.card, .tag-card.card, .gallery-card.card, .image-card.card { background:linear-gradient(180deg,#182432 0%,#111a25 100%); border-radius:12px; box-shadow:0 0 0 1px rgba(126,164,201,.2),0 12px 30px rgba(0,0,0,.28); transition:transform .18s ease,box-shadow .18s ease; }
    .scene-card.card > .thumbnail-section, .performer-card.card > .thumbnail-section, .movie-card.card > .thumbnail-section, .studio-card.card > .thumbnail-section, .tag-card.card > .thumbnail-section, .gallery-card.card > .thumbnail-section, .image-card.card > .thumbnail-section { background:#0a0f15; box-shadow:inset 0 -1px 0 rgba(132,166,198,.16); }
    .scene-card .card-section, .performer-card .card-section, .movie-card .card-section, .studio-card .card-section, .tag-card .card-section, .gallery-card .card-section, .image-card .card-section { background:linear-gradient(180deg,rgba(20,31,44,.48),rgba(11,17,24,.3)); }
    .card-section-title { color:#f5f9fd; letter-spacing:.01em; text-shadow:0 1px 10px rgba(0,0,0,.2); }
    .scene-card__date { color:#7fbfff; }
    .scene-card__description { color:#9badbe; }
    .scene-card .studio-overlay a { color:#dcecff; text-shadow:0 1px 5px rgba(0,0,0,.8); }
    .scene-card .card-popovers, .performer-card .card-popovers { color:#9aacbe; }
    @media (hover:hover) {
      .scene-card.card:hover, .performer-card.card:hover, .movie-card.card:hover, .studio-card.card:hover, .tag-card.card:hover, .gallery-card.card:hover, .image-card.card:hover { transform:translateY(-3px); box-shadow:0 0 0 1px rgba(107,175,244,.5),0 18px 38px rgba(0,0,0,.42); }
    }

    .btn:not(.minimal) { border-radius:8px; transition:transform .14s ease,background-color .14s ease,border-color .14s ease,box-shadow .14s ease; }
    .btn:not(.minimal):active { transform:translateY(1px); }
    .btn.btn-primary:not(.minimal):not(.stash-115-batch-primary):not(.stash-115-batch-scope-button) { background:linear-gradient(180deg,#4295ee,#2674ce); border-color:#63aef8; color:#fff; box-shadow:0 6px 18px rgba(27,94,173,.26); }
    .btn.btn-primary:not(.minimal):not(.stash-115-batch-primary):not(.stash-115-batch-scope-button):hover { background:linear-gradient(180deg,#55a5fa,#3183df); border-color:#87c3ff; }
    .btn.btn-secondary:not(.minimal) { background:linear-gradient(180deg,#26374a,#1b2938); border-color:rgba(130,164,198,.28); color:#e5eef7; box-shadow:0 3px 10px rgba(0,0,0,.18); }
    .btn.btn-secondary:not(.minimal):hover { background:linear-gradient(180deg,#30465d,#223448); border-color:rgba(142,190,238,.5); color:#fff; }
    .btn.btn-danger:not(.minimal) { background:linear-gradient(180deg,#bd4f55,#933b42); border-color:#dd7277; color:#fff; }
    .minimal.btn-primary, .minimal.btn-secondary { background:transparent; border-color:transparent; color:#aebfd0; }
    .minimal.btn-primary:hover, .minimal.btn-secondary:hover { color:#fff; background:rgba(118,161,205,.12); }
    .form-control, .clearable-text-field, .react-select__control { background:rgba(10,16,23,.72); border:1px solid rgba(130,164,198,.24); border-radius:8px; color:var(--s115-text); box-shadow:inset 0 1px 2px rgba(0,0,0,.24); }
    .form-control::placeholder { color:#718598; }
    .form-control:focus, .clearable-text-field:focus { background:rgba(12,20,29,.9); border-color:rgba(103,183,255,.72); color:#fff; box-shadow:0 0 0 3px rgba(61,146,235,.16); }
    .dropdown-menu { background:rgba(15,24,35,.98); border:1px solid var(--s115-border-strong); border-radius:10px; box-shadow:0 18px 46px rgba(0,0,0,.48); }
    .dropdown-item { color:#c8d6e3; }
    .dropdown-item:hover, .dropdown-item:focus { background:rgba(89,151,216,.16); color:#fff; }
    .nav-tabs { border-bottom-color:var(--s115-border); gap:4px; }
    .nav-tabs .nav-link { color:#91a4b8; border:1px solid transparent; border-radius:8px 8px 0 0; }
    .nav-tabs .nav-link:hover { color:#eaf3fc; background:rgba(111,156,202,.08); }
    .nav-tabs .nav-link.active { color:#fff; background:rgba(28,43,60,.86); border-color:var(--s115-border) var(--s115-border) transparent; }
    .modal-content { background:linear-gradient(180deg,#192635,#101923); border:1px solid var(--s115-border-strong); border-radius:16px; box-shadow:0 24px 70px rgba(0,0,0,.58); color:var(--s115-text); }
    .modal-header, .modal-footer { border-color:var(--s115-border); }
    .modal-backdrop.show { opacity:.72; }

    .sidebar { background:linear-gradient(180deg,rgba(14,23,34,.97),rgba(9,15,22,.98)); border-right:1px solid var(--s115-border); box-shadow:14px 0 38px rgba(0,0,0,.28); }
    .sidebar-section { border-color:rgba(126,160,192,.13); }
    .filtered-list-toolbar { border-radius:12px; }
    .filtered-list-toolbar .btn-secondary, .filtered-list-toolbar .btn-primary:not(.minimal) { border-radius:8px; }
    .pagination .btn { border-radius:8px; }
    .pagination-footer-container { color:var(--s115-muted); }

    #${categoryBoardsId} { background:linear-gradient(135deg,rgba(24,38,54,.92),rgba(13,23,34,.94)); border-color:var(--s115-border); border-radius:12px; box-shadow:0 10px 28px rgba(0,0,0,.2),inset 0 1px 0 rgba(255,255,255,.04); }
    #${categoryBoardsId} .stash-category-board-link { background:rgba(82,119,156,.11); border-color:rgba(126,164,201,.24); border-radius:999px; color:#c7d6e5; transition:.15s ease; }
    #${categoryBoardsId} .stash-category-board-link:hover { background:rgba(95,146,201,.2); border-color:rgba(120,184,247,.52); }
    #${categoryBoardsId} .stash-category-board-link.active { background:linear-gradient(180deg,rgba(53,132,218,.88),rgba(35,99,176,.9)); border-color:#6eb7ff; color:#fff; box-shadow:0 5px 16px rgba(27,95,174,.28); }
    .${tagToggleId} { background:rgba(31,46,62,.9); border-color:var(--s115-border-strong); border-radius:9px; color:#dce7f1; }
    .${tagToggleId}:hover { background:rgba(43,67,91,.95); border-color:rgba(124,190,255,.55); color:#fff; }
    #${tagBarId} { background:linear-gradient(135deg,rgba(18,45,68,.96),rgba(14,32,49,.97)); border-color:rgba(91,161,236,.58); border-radius:12px; box-shadow:0 14px 34px rgba(0,0,0,.32); }
    #${tagBarId} button { background:rgba(48,82,114,.82); border-color:rgba(111,181,247,.42); border-radius:8px; }

    .scene-tabs > div:first-child, .detail-header .detail-container { background:linear-gradient(180deg,rgba(21,33,47,.86),rgba(12,20,30,.9)); border:1px solid var(--s115-border); border-radius:14px; box-shadow:var(--s115-shadow); }
    .scene-tabs > div:first-child { border-radius:14px 14px 10px 10px; }
    .scene-tabs .tab-content { background:rgba(13,21,31,.68); border:1px solid var(--s115-border); border-radius:12px; box-shadow:0 12px 32px rgba(0,0,0,.22); padding:14px 16px 28px; }
    .scene-header { color:#f6f9fc; letter-spacing:.025em; text-shadow:0 2px 14px rgba(67,145,230,.22); }
    .studio-name, .performer-name { color:#e7f1fb; }
    .scene-subheader, .detail-item-title { color:#8fa5ba; }
    .scene-toolbar .btn, .scene-toolbar-group .btn { border-radius:8px; }
    .scene-player-container .video-wrapper, .scene-player-container .VideoPlayer { border-radius:14px; box-shadow:0 20px 50px rgba(0,0,0,.42); }
    .detail-header-image img { border-radius:14px; box-shadow:0 16px 36px rgba(0,0,0,.36); }
    .detail-item { background:rgba(116,154,191,.08); border:1px solid rgba(126,160,192,.13); border-radius:9px; }
    .detail-body { background:rgba(10,17,25,.34); border:1px solid var(--s115-border); border-radius:14px; }

    .stash-115-batch-dock { border-color:rgba(116,170,224,.38); border-radius:14px; background:linear-gradient(180deg,rgba(22,34,48,.97),rgba(10,17,25,.98)); box-shadow:0 20px 52px rgba(0,0,0,.52),inset 0 1px 0 rgba(255,255,255,.06); }
    .stash-115-batch-dock-summary { background:rgba(86,122,158,.18); border-color:rgba(137,175,211,.28); }
    .stash-115-page-selection .btn { background:linear-gradient(180deg,#2b3d51,#1e2d3e); border-color:rgba(133,168,202,.34); }
    .stash-115-batch-dock .stash-115-batch-primary { border-color:#77bcff; background:linear-gradient(180deg,#499df6,#2878d4); box-shadow:0 8px 20px rgba(32,103,191,.36); }
    .stash-115-batch-dock .stash-115-batch-scope-button { background:rgba(91,63,31,.68); border-color:rgba(230,169,77,.78); }
    #${modalId} { background:rgba(2,6,10,.78); backdrop-filter:blur(7px); }
    #${modalId} .stash-115-dialog { background:linear-gradient(180deg,#182635,#0f1823); border:1px solid var(--s115-border-strong); border-radius:16px; box-shadow:0 24px 72px rgba(0,0,0,.62); }
    #${modalId} .stash-115-head, #${modalId} .stash-115-foot { border-color:var(--s115-border); }
    #${modalId} .stash-115-modes, #${modalId} .stash-115-source-tools { background:rgba(8,14,21,.5); border-color:var(--s115-border); border-radius:10px; }
    #${modalId} .stash-115-item, #${modalId} .stash-115-items { border-color:rgba(126,160,192,.14); }
    #${modalId} .stash-115-candidate, #${modalId} .stash-115-m3u8 { background:rgba(8,14,21,.48); border-color:rgba(126,160,192,.2); border-radius:9px; }
    #${modalId} .stash-115-candidate.selected, #${modalId} .stash-115-m3u8.selected { background:rgba(39,112,191,.22); border-color:#5ea9f5; }
    #${modalId} .stash-115-mode, #${modalId} .stash-115-status-button, #${modalId} .stash-115-source-button { background:#203044; border-color:rgba(130,168,204,.3); border-radius:7px; }
    #${modalId} .stash-115-mode.active, #${modalId} .stash-115-status-button.active, #${modalId} .stash-115-source-button.active { background:linear-gradient(180deg,#337fcf,#245fa7); border-color:#6eb5fb; }
    #${modalId} .stash-115-progress { background:rgba(230,173,82,.12); }
    #${av123OverlayId} { background:rgba(2,6,10,.84); backdrop-filter:blur(7px); }
    #${av123OverlayId} .stash-av123-dialog { background:#0b1118; border-color:var(--s115-border-strong); border-radius:16px; }
    #${av123OverlayId} .stash-av123-dialog-head { background:linear-gradient(180deg,#1b2938,#121d29); border-bottom:1px solid var(--s115-border); }
    #${av123OverlayId} .stash-av123-close { background:#223448; border-color:rgba(136,174,211,.34); border-radius:8px; }
    #${taskCenterModalId} { background:rgba(2,6,10,.78); backdrop-filter:blur(7px); }
    #${taskCenterModalId} .stash-task-center-dialog { background:linear-gradient(180deg,#182635,#0f1823); border:1px solid var(--s115-border-strong); border-radius:16px; box-shadow:0 24px 72px rgba(0,0,0,.62); }
    #${taskCenterModalId} .stash-task-center-head, #${taskCenterModalId} .stash-task-center-row { border-color:var(--s115-border); }
    #${taskCenterModalId} .stash-task-center-head button, #${taskCenterModalId} .stash-task-center-action { background:#223249; border-color:rgba(132,172,210,.32); border-radius:7px; }
    #${taskCenterModalId} .stash-task-center-card { background:linear-gradient(180deg,rgba(33,50,68,.92),rgba(21,34,49,.94)); border-color:var(--s115-border); border-radius:10px; }
    #${taskCenterModalId} .stash-task-center-progress { background:#26384b; }
    #${taskCenterModalId} .stash-task-center-progress > div { background:linear-gradient(90deg,#2f83df,#69bcff); }
    .stash-jhs-statuses { gap:8px; }
    .stash-jhs-status-button { background:#223349; border-color:rgba(131,167,201,.3); border-radius:9px; transition:.15s ease; }
    .stash-jhs-status-button:hover { background:#2a405a; border-color:rgba(131,189,247,.6); transform:translateY(-1px); }

    :root { --s115-cyan:#5ce6d3; --s115-violet:#8d80ff; }
    body {
      background-image:
        radial-gradient(980px 620px at 14% 2%,rgba(39,112,228,.29),transparent 63%),
        radial-gradient(820px 560px at 90% -2%,rgba(104,68,229,.23),transparent 60%),
        radial-gradient(920px 580px at 58% 104%,rgba(25,181,167,.17),transparent 62%),
        linear-gradient(155deg,#0d1724 0%,#090f18 46%,#080b12 100%);
      background-size:125% 125%,120% 120%,125% 125%,100% 100%;
      background-position:0% 0%,100% 0%,50% 100%,0 0;
      animation:s115-aurora 24s ease-in-out infinite alternate;
    }
    .top-nav.navbar { box-shadow:0 12px 40px rgba(0,0,0,.46),0 1px 0 rgba(112,195,255,.08); }
    .top-nav.navbar::after { content:''; position:absolute; left:0; right:0; bottom:-1px; height:1px; pointer-events:none; background:linear-gradient(90deg,transparent 2%,rgba(77,174,255,.5) 28%,rgba(91,235,215,.7) 50%,rgba(135,124,255,.46) 72%,transparent 98%); }
    .top-nav .navbar-collapse.bg-dark { background:transparent !important; background-color:transparent !important; }
    .top-nav .navbar-brand { filter:drop-shadow(0 0 16px rgba(79,169,255,.36)); }
    .top-nav .navbar-brand > a { display:inline-flex; text-decoration:none; }
    .top-nav .navbar-brand .brand-link { position:relative; display:inline-flex !important; align-items:center; justify-content:center; gap:8px; min-height:38px; margin:0; padding:0 14px !important; overflow:hidden; border:1px solid rgba(112,202,255,.52) !important; border-radius:12px !important; background:radial-gradient(circle at 18% 0%,rgba(121,231,255,.2),transparent 44%),linear-gradient(135deg,rgba(35,107,201,.5),rgba(18,39,64,.94) 55%,rgba(82,62,167,.34)) !important; color:#f6fbff !important; font-size:14px; font-weight:800; letter-spacing:.035em; line-height:1; white-space:nowrap; box-shadow:0 1px 0 rgba(255,255,255,.22) inset,0 7px 22px rgba(28,112,210,.3),0 0 20px rgba(65,179,233,.14) !important; transition:transform .16s ease,border-color .16s ease,box-shadow .16s ease; }
    .top-nav .navbar-brand .brand-link::before { content:''; flex:none; width:8px; height:8px; border-radius:2px; transform:rotate(45deg); background:linear-gradient(135deg,#7defff,#7d8cff); box-shadow:0 0 10px rgba(91,231,255,.95),0 0 18px rgba(123,130,255,.55); }
    @media (hover:hover) {
      .top-nav .navbar-brand .brand-link:hover { transform:translateY(-1px); border-color:rgba(137,229,255,.88) !important; color:#fff !important; box-shadow:0 1px 0 rgba(255,255,255,.28) inset,0 9px 26px rgba(30,125,229,.42),0 0 28px rgba(74,190,242,.24) !important; }
    }
    .top-nav .navbar-nav:not(.navbar-buttons) > .nav-link > a.btn.active { background:linear-gradient(135deg,rgba(43,125,220,.54),rgba(47,170,203,.3)); border-color:rgba(111,202,255,.7); box-shadow:0 0 0 1px rgba(103,193,255,.16),0 5px 24px rgba(38,134,239,.42),0 0 26px rgba(74,171,255,.22),inset 0 1px 0 rgba(255,255,255,.16); animation:s115-nav-glow 4.6s ease-in-out infinite; }
    .top-nav .navbar-buttons .btn:not(.minimal) { background:linear-gradient(135deg,#3288e8,#34b7de 56%,#2a78d6); box-shadow:0 7px 24px rgba(33,127,236,.44),0 0 22px rgba(55,191,226,.2),inset 0 1px 0 rgba(255,255,255,.28); }

    .scene-card.card, .performer-card.card, .movie-card.card, .studio-card.card, .tag-card.card, .gallery-card.card, .image-card.card { position:relative; isolation:isolate; background:linear-gradient(145deg,#1c2d41 0%,#131f2e 56%,#0e1722 100%); box-shadow:0 0 0 1px rgba(112,176,232,.34),0 14px 34px rgba(0,0,0,.4),0 0 22px rgba(48,139,230,.08); transition:transform .2s ease,box-shadow .24s ease; }
    .scene-card.card::after, .performer-card.card::after, .movie-card.card::after, .studio-card.card::after, .tag-card.card::after, .gallery-card.card::after, .image-card.card::after { content:''; position:absolute; inset:0; z-index:3; border-radius:inherit; pointer-events:none; background:linear-gradient(135deg,rgba(112,207,255,.28),transparent 28%,transparent 67%,rgba(80,232,209,.16)); mix-blend-mode:screen; opacity:.16; transition:opacity .22s ease; }
    .scene-card .card-section, .performer-card .card-section, .movie-card .card-section, .studio-card .card-section, .tag-card .card-section, .gallery-card .card-section, .image-card .card-section { background:linear-gradient(180deg,rgba(20,34,50,.62),rgba(9,16,24,.5)); }
    .scene-card .studio-overlay { top:10px; right:10px; height:auto; max-width:min(62%,210px); background:transparent; }
    .scene-card .studio-overlay a { display:block; max-width:100%; padding:0; overflow:hidden; border:0; border-radius:0; background:transparent; backdrop-filter:none; color:#eef7ff; font-size:12px; font-weight:800; line-height:1.25; letter-spacing:.01em; text-align:right; text-overflow:ellipsis; white-space:nowrap; text-shadow:0 1px 3px rgba(0,0,0,.96),0 0 14px rgba(0,0,0,.78); transition:color .15s ease,text-shadow .15s ease; }
    @media (hover:hover) {
      .scene-card.card:hover, .performer-card.card:hover, .movie-card.card:hover, .studio-card.card:hover, .tag-card.card:hover, .gallery-card.card:hover, .image-card.card:hover { transform:translateY(-5px); box-shadow:0 0 0 1px rgba(105,198,255,.68),0 0 34px rgba(46,145,246,.24),0 24px 52px rgba(0,0,0,.5); }
      .scene-card.card:hover::after, .performer-card.card:hover::after, .movie-card.card:hover::after, .studio-card.card:hover::after, .tag-card.card:hover::after, .gallery-card.card:hover::after, .image-card.card:hover::after { opacity:.92; }
    }

    .btn:not(.minimal) { transition:transform .14s ease,background-position .28s ease,background-color .14s ease,border-color .14s ease,box-shadow .18s ease,filter .18s ease; }
    .btn.btn-primary:not(.minimal):not(.stash-115-batch-primary):not(.stash-115-batch-scope-button) { background:linear-gradient(135deg,#2e7fe0 0%,#42b7ec 50%,#2e7fe0 100%); background-size:200% 100%; box-shadow:0 7px 22px rgba(33,128,238,.38),inset 0 1px 0 rgba(255,255,255,.28); }
    .btn.btn-primary:not(.minimal):not(.stash-115-batch-primary):not(.stash-115-batch-scope-button):hover { background-position:100% 0; box-shadow:0 9px 28px rgba(38,139,247,.5),0 0 24px rgba(72,190,241,.2),inset 0 1px 0 rgba(255,255,255,.34); }
    .form-control:focus, .clearable-text-field:focus { box-shadow:0 0 0 3px rgba(65,154,250,.22),0 0 22px rgba(65,154,250,.17); }
    .dropdown-menu { background:linear-gradient(180deg,rgba(20,32,47,.99),rgba(12,20,30,.99)); box-shadow:0 22px 56px rgba(0,0,0,.6),0 0 32px rgba(49,138,230,.12); }
    .sidebar { background:radial-gradient(260px 240px at 0% 0%,rgba(46,127,222,.15),transparent 72%),linear-gradient(180deg,rgba(14,24,37,.98),rgba(8,13,20,.99)); box-shadow:16px 0 42px rgba(0,0,0,.38),inset -1px 0 0 rgba(105,184,255,.08); }
    .filtered-list-toolbar { box-sizing:border-box; padding:7px 10px; border:1px solid rgba(128,174,222,.2); background:linear-gradient(135deg,rgba(19,32,48,.9),rgba(10,17,27,.88)); box-shadow:0 12px 30px rgba(0,0,0,.24),inset 0 1px 0 rgba(255,255,255,.04); backdrop-filter:blur(12px); }
    .pagination .btn { box-shadow:0 4px 14px rgba(0,0,0,.22); }

    #${categoryBoardsId} { background:radial-gradient(420px 180px at 0% 0%,rgba(66,163,246,.14),transparent 68%),linear-gradient(135deg,rgba(22,37,54,.94),rgba(11,20,31,.96)); box-shadow:0 14px 36px rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.06); }
    #${categoryBoardsId} .stash-category-board-link.active { background:linear-gradient(135deg,#2c7fe0,#28a9cb 62%,#5b78e4); border-color:rgba(137,219,255,.86); box-shadow:0 7px 22px rgba(32,126,224,.45),0 0 24px rgba(68,190,231,.24),inset 0 1px 0 rgba(255,255,255,.26); }
    #${tagBarId} { background:radial-gradient(400px 180px at 0% 0%,rgba(80,207,193,.16),transparent 70%),linear-gradient(135deg,rgba(18,48,72,.97),rgba(12,29,45,.98)); box-shadow:0 16px 40px rgba(0,0,0,.42),0 0 34px rgba(44,150,186,.13); }

    .scene-tabs > div:first-child, .detail-header .detail-container { background:radial-gradient(420px 250px at 100% 0%,rgba(71,168,255,.22),transparent 66%),radial-gradient(360px 240px at 0% 100%,rgba(83,83,220,.14),transparent 68%),linear-gradient(145deg,rgba(22,36,53,.94),rgba(11,19,29,.96)); box-shadow:0 0 0 1px rgba(105,181,246,.22),0 20px 52px rgba(0,0,0,.4),0 0 42px rgba(44,138,232,.14),inset 0 1px 0 rgba(255,255,255,.09); }
    .scene-tabs .tab-content { background:radial-gradient(300px 200px at 100% 0%,rgba(68,153,244,.09),transparent 70%),rgba(12,20,30,.76); box-shadow:0 16px 40px rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.04); }
    .scene-header { color:#f8fbff; text-shadow:0 0 20px rgba(78,174,255,.48),0 2px 14px rgba(0,0,0,.48); }
    .scene-player-container .video-wrapper, .scene-player-container .VideoPlayer { box-shadow:0 0 0 1px rgba(107,193,255,.28),0 0 58px rgba(40,135,235,.2),0 26px 62px rgba(0,0,0,.58); }
    .detail-header-image img { box-shadow:0 0 0 1px rgba(111,191,255,.28),0 0 42px rgba(45,133,228,.16),0 20px 44px rgba(0,0,0,.48); }
    .detail-body { background:radial-gradient(420px 260px at 100% 0%,rgba(65,151,242,.08),transparent 68%),rgba(9,16,25,.48); box-shadow:0 18px 44px rgba(0,0,0,.26); }
    .tab-pane.active .setting-section { margin:0 0 16px; padding:18px 18px 10px; border:1px solid rgba(127,172,218,.2); border-radius:14px; background:radial-gradient(380px 220px at 100% 0%,rgba(66,158,250,.11),transparent 68%),linear-gradient(145deg,rgba(20,34,50,.88),rgba(11,19,29,.92)); box-shadow:0 14px 34px rgba(0,0,0,.25),inset 0 1px 0 rgba(255,255,255,.05); }
    .tab-pane.active .setting-section > h1 { margin:0 0 16px; padding-left:12px; border-left:3px solid #62bdff; color:#f5faff; font-size:20px; letter-spacing:.02em; text-shadow:0 0 18px rgba(75,175,255,.38); }

    .stash-115-batch-dock { --dock-accent:rgba(66,151,255,.34); --dock-line:linear-gradient(90deg,transparent,#5bb8ff 24%,#61ead4 56%,#8985ff 78%,transparent); box-shadow:0 22px 58px rgba(0,0,0,.62),0 0 34px var(--dock-accent),inset 0 1px 0 rgba(255,255,255,.08); }
    .stash-115-batch-dock::before { content:''; position:absolute; top:0; left:14px; right:14px; height:2px; border-radius:999px; pointer-events:none; background:var(--dock-line); background-size:220% 100%; animation:s115-flow 5.5s linear infinite; }
    .stash-115-filter-batch-dock { --dock-accent:rgba(57,213,194,.28); --dock-line:linear-gradient(90deg,transparent,#46d9c5 24%,#5db8ff 62%,transparent); }
    .stash-115-selection-batch-dock { --dock-accent:rgba(58,148,255,.38); }
    .stash-115-batch-dock-summary.has-selection { box-shadow:0 0 16px rgba(67,169,255,.28); }
    .stash-115-batch-dock .stash-115-batch-primary { background:linear-gradient(135deg,#2475d8,#3aaee8 55%,#3478e1); box-shadow:0 10px 26px rgba(28,115,224,.48),0 0 24px rgba(59,186,234,.22),inset 0 1px 0 rgba(255,255,255,.28); }
    .stash-115-batch-dock .stash-115-batch-scope-button { box-shadow:0 8px 22px rgba(142,92,27,.28),inset 0 1px 0 rgba(255,239,197,.12); }

    #${modalId} .stash-115-dialog, #${av123OverlayId} .stash-av123-dialog, #${taskCenterModalId} .stash-task-center-dialog { position:relative; overflow:hidden; background:radial-gradient(480px 260px at 100% 0%,rgba(66,158,250,.18),transparent 68%),linear-gradient(160deg,#192b3f,#0d1621 56%,#0a1119); box-shadow:0 28px 86px rgba(0,0,0,.72),0 0 72px rgba(39,132,231,.17),inset 0 1px 0 rgba(255,255,255,.08); }
    #${modalId} .stash-115-dialog::before, #${av123OverlayId} .stash-av123-dialog::before, #${taskCenterModalId} .stash-task-center-dialog::before { content:''; position:absolute; top:0; left:0; right:0; height:2px; z-index:2; pointer-events:none; background:linear-gradient(90deg,transparent,#5ebaff 24%,#67ead6 54%,#8d84ff 78%,transparent); background-size:220% 100%; animation:s115-flow 6s linear infinite; }
    #${modalId} .stash-115-head, #${taskCenterModalId} .stash-task-center-head, #${av123OverlayId} .stash-av123-dialog-head { background:linear-gradient(90deg,rgba(61,137,220,.16),rgba(22,38,55,.18) 55%,transparent); }
    #${taskCenterModalId} .stash-task-center-card { background:linear-gradient(145deg,rgba(37,59,82,.96),rgba(18,32,48,.96)); box-shadow:0 10px 26px rgba(0,0,0,.22),inset 0 1px 0 rgba(255,255,255,.06); }
    #${taskCenterModalId} .stash-task-center-card strong { color:#7fc9ff; text-shadow:0 0 18px rgba(77,175,255,.34); }
    #${taskCenterModalId} .stash-task-center-progress > div { box-shadow:0 0 16px rgba(75,186,255,.58); }
    #${taskCenterModalId} .stash-task-center-status { box-shadow:0 3px 12px rgba(0,0,0,.22); }
    .stash-jhs-status-button.active { filter:saturate(1.12); }
    .stash-jhs-status-button[data-status="hasDown"].active { box-shadow:0 6px 18px rgba(73,196,112,.32),0 0 18px rgba(73,196,112,.2); }
    .stash-jhs-status-button[data-status="hasWatch"].active { box-shadow:0 6px 18px rgba(224,174,53,.34),0 0 18px rgba(224,174,53,.2); }
    .stash-jhs-status-button[data-status="filter"].active { box-shadow:0 6px 18px rgba(226,75,75,.34),0 0 18px rgba(226,75,75,.2); }
    .stash-jhs-status-button[data-status="favorite"].active { box-shadow:0 6px 18px rgba(56,172,218,.34),0 0 18px rgba(56,172,218,.2); }
    .stash-jhs-status-button[data-status="hasFail"].active { box-shadow:0 6px 18px rgba(143,153,164,.28); }

    @keyframes s115-aurora {
      0% { background-position:0% 0%,100% 0%,50% 100%,0 0; }
      100% { background-position:20% 8%,78% 10%,42% 90%,0 0; }
    }
    @keyframes s115-flow { 0% { background-position:200% 0; } 100% { background-position:-200% 0; } }
    @keyframes s115-nav-glow { 0%,100% { box-shadow:0 0 0 1px rgba(103,193,255,.16),0 5px 24px rgba(38,134,239,.38),0 0 22px rgba(74,171,255,.18),inset 0 1px 0 rgba(255,255,255,.16); } 50% { box-shadow:0 0 0 1px rgba(116,207,255,.26),0 7px 28px rgba(38,134,239,.48),0 0 30px rgba(74,181,255,.28),inset 0 1px 0 rgba(255,255,255,.2); } }
    @media (prefers-reduced-motion:reduce) { body, .top-nav .navbar-nav:not(.navbar-buttons) > .nav-link > a.btn.active, .stash-115-batch-dock::before, #${modalId} .stash-115-dialog::before, #${av123OverlayId} .stash-av123-dialog::before, #${taskCenterModalId} .stash-task-center-dialog::before { animation:none; } .top-nav .navbar-brand .brand-link, .scene-card.card, .performer-card.card, .movie-card.card, .studio-card.card, .tag-card.card, .gallery-card.card, .image-card.card { transition:none; } }

    @media (max-width:700px) {
      .top-nav .navbar-brand { margin-right:4px; }
      .top-nav .navbar-brand .brand-link { gap:6px; min-height:34px; padding:0 11px !important; border-radius:10px !important; font-size:13px; letter-spacing:.02em; }
      .top-nav .navbar-brand .brand-link::before { width:7px; height:7px; }
      .scene-card .studio-overlay { top:8px; right:8px; max-width:min(68%,190px); }
      .scene-card .studio-overlay a { font-size:11px; line-height:1.2; }
      .scene-tabs > div:first-child, .detail-header .detail-container, .detail-body { border-radius:11px; }
      .scene-tabs .tab-content { padding:12px 12px 24px; border-radius:10px; }
      #${modalId} .stash-115-dialog, #${taskCenterModalId} .stash-task-center-dialog, #${av123OverlayId} .stash-av123-dialog { border-radius:12px; }
      .filtered-list-toolbar { padding:5px 6px; border-radius:10px; }
      .stash-115-batch-dock::before { left:10px; right:10px; }
    }
    @media (max-width:1199.98px) {
      .top-nav .navbar-collapse.bg-dark.show, .top-nav .navbar-collapse.bg-dark.collapsing { margin:8px; padding:8px; border:1px solid rgba(113,183,243,.3) !important; border-radius:14px !important; background:radial-gradient(420px 180px at 8% 0%,rgba(65,165,245,.14),transparent 68%),linear-gradient(145deg,rgba(17,30,44,.99),rgba(9,15,23,.99)) !important; box-shadow:0 20px 54px rgba(0,0,0,.54),inset 0 1px 0 rgba(255,255,255,.06); }
    }
  `;
  document.head.appendChild(themeStyle);

  function sceneInfo() {
    const match = window.location.pathname.match(/^\/scenes\/(\d+)(?:\/|$)/);
    if (!match) return null;
    let anchor = null;
    for (const anchor of document.querySelectorAll('a[href*="javdb.com/v/"]')) {
      try {
        const url = new URL(anchor.href);
        if ((url.hostname === 'javdb.com' || url.hostname === 'www.javdb.com') && /^\/v\/[A-Za-z0-9]+$/.test(url.pathname)) {
          const heading = anchor.closest('h1') || document.querySelector('main h1') || document.querySelector('h1');
          return { id: match[1], anchor, heading };
        }
      } catch (_) { /* Ignore malformed third-party links. */ }
    }
    const heading = document.querySelector('main h1') || document.querySelector('h1');
    return { id: match[1], anchor, heading };
  }

  function categoryInfo() {
    const match = window.location.pathname.match(/^\/(performers|studios|tags|groups)\/(\d+)(?:\/|$)/);
    if (!match) return null;
    const kinds = { performers: 'performer', studios: 'studio', tags: 'tag', groups: 'group' };
    const labels = { performers: '演员', studios: '厂商', tags: '标签', groups: '系列' };
    return { kind: kinds[match[1]], id: match[2], label: labels[match[1]] };
  }

  function isSceneList() { return /^\/scenes\/?$/.test(window.location.pathname); }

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
    } catch (_) { /* Scroll restoration is optional when storage is unavailable. */ }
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
        try { sessionStorage.removeItem(sceneListReturnStorageKey); } catch (_) { /* Ignore storage failures. */ }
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
  function isPerformerList() { return /^\/performers\/?$/.test(window.location.pathname); }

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
      .catch(() => { /* Keep existing boards usable on transient network errors. */ })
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

  function selectableTag(anchor) {
    if (!anchor || anchor.closest(`#${tagBarId}, #${tagToggleId}, nav, [role="navigation"]`)) return null;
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
        } catch (_) { /* Ignore other Stash filter links. */ }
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
    bar = document.createElement('div');
    bar.id = tagBarId;
    bar.innerHTML = `
      <span class="stash-tag-multi-count">已选 0 个标签</span>
      <span class="stash-tag-multi-labels"></span>
      <button type="button" data-search disabled>匹配全部标签</button>
      <button type="button" data-clear disabled>清空</button>`;
    bar.querySelector('[data-search]').addEventListener('click', () => {
      if (selectedTags.size) window.location.href = tagSearchUrl();
    });
    bar.querySelector('[data-clear]').addEventListener('click', () => {
      selectedTags.clear();
      renderTagSelection();
    });
    return bar;
  }

  function renderTagSelection() {
    const toggle = document.getElementById(tagToggleId);
    const bar = document.getElementById(tagBarId);
    if (toggle) {
      toggle.textContent = tagSelectionMode ? '退出标签多选' : '多选标签';
      toggle.classList.toggle('active', tagSelectionMode);
      toggle.setAttribute('aria-pressed', tagSelectionMode ? 'true' : 'false');
    }
    if (bar) {
      bar.hidden = !tagSelectionMode;
      bar.querySelector('.stash-tag-multi-count').textContent = `已选 ${selectedTags.size} 个标签`;
      bar.querySelector('.stash-tag-multi-labels').textContent = [...selectedTags.values()]
        .map(tag => tag.label).join('、');
      bar.querySelector('[data-search]').disabled = selectedTags.size === 0;
      bar.querySelector('[data-clear]').disabled = selectedTags.size === 0;
    }
    document.querySelectorAll('a[href]').forEach(anchor => {
      const tag = tagSelectionMode ? selectableTag(anchor) : null;
      anchor.classList.toggle('stash-tag-selectable', Boolean(tag));
      anchor.classList.toggle('stash-tag-selected', Boolean(tag && selectedTags.has(tag.id)));
      if (tag) anchor.setAttribute('aria-pressed', selectedTags.has(tag.id) ? 'true' : 'false');
      else anchor.removeAttribute('aria-pressed');
    });
  }

  function installTagMultiSelect(scene) {
    const toggle = document.getElementById(tagToggleId);
    const bar = document.getElementById(tagBarId);
    if (!scene) {
      if (toggle) toggle.remove();
      if (bar) bar.remove();
      tagSelectionMode = false;
      tagSelectionSceneId = '';
      selectedTags.clear();
      return;
    }
    if (tagSelectionSceneId !== scene.id) {
      tagSelectionSceneId = scene.id;
      tagSelectionMode = false;
      selectedTags.clear();
    }
    let button = toggle || document.createElement('button');
    button.id = tagToggleId;
    button.type = 'button';
    button.className = `${tagToggleId} stash-115-inline`;
    button.title = '开启后点击详情页标签可多选，并按全部标签搜索影片';
    button.onclick = () => {
      tagSelectionMode = !tagSelectionMode;
      renderTagSelection();
    };
    const selectionBar = ensureTagSelectionBar();
    if (scene.heading) {
      if (button.parentElement !== scene.heading) scene.heading.appendChild(button);
      if (selectionBar.previousElementSibling !== scene.heading) {
        scene.heading.insertAdjacentElement('afterend', selectionBar);
      }
    } else {
      button.classList.add('stash-115-scene-fallback');
      if (!button.isConnected) document.body.appendChild(button);
      if (!selectionBar.isConnected) document.body.appendChild(selectionBar);
    }
    renderTagSelection();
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

  function installCategoryBoards() {
    const old = document.getElementById(categoryBoardsId);
    const scenes = isSceneList();
    const performers = isPerformerList();
    if (!scenes && !performers) {
      if (old) old.remove();
      return;
    }
    const list = document.querySelector(scenes ? '.scene-list' : '.performer-list');
    if (!list) return;
    if (uiBootstrapLoaded && Object.values(shortcutTagIds).some(v => !v)) {
      resolveShortcutTagsViaGraphql();
    }
    const nav = old || document.createElement('nav');
    const tagSig = Object.entries(shortcutTagIds).map(([k, v]) => `${k}:${v}`).join('|');
    const signature = `${window.location.pathname}${window.location.search}#${tagSig}`;
    if (old && old.dataset.signature === signature && list.previousElementSibling === old) return;
    nav.id = categoryBoardsId;
    nav.setAttribute('aria-label', scenes ? '影片分类与收藏' : '演员与影片收藏');
    nav.dataset.signature = signature;
    const current = new URLSearchParams(window.location.search).get('c') || '';
    nav.replaceChildren();
    const label = document.createElement('span');
    label.className = 'stash-category-board-label';
    label.textContent = scenes ? '影片分类' : '收藏';
    nav.appendChild(label);
    const boards = scenes ? buildSceneBoards() : [];
    boards.forEach(board => {
      const link = document.createElement('a');
      const active = board.criterion ? current === encodedCriterion(board) : !current;
      link.className = 'stash-category-board-link' + (active ? ' active' : '');
      link.href = sceneBoardUrl(board);
      link.textContent = board.label;
      if (active) link.setAttribute('aria-current', 'page');
      nav.appendChild(link);
    });
    const favoritePerformers = document.createElement('a');
    const favoritePerformersActive = performers && current === encodedCriterion({ criterion: favoritePerformersCriterion });
    favoritePerformers.className = 'stash-category-board-link' + (favoritePerformersActive ? ' active' : '');
    favoritePerformers.href = favoritePerformersUrl();
    favoritePerformers.textContent = '收藏演员';
    if (favoritePerformersActive) favoritePerformers.setAttribute('aria-current', 'page');
    nav.appendChild(favoritePerformers);
    const favScenesCrit = buildFavoriteScenesCriterion();
    if (performers && favScenesCrit) {
      const favoriteScenes = document.createElement('a');
      favoriteScenes.className = 'stash-category-board-link';
      favoriteScenes.href = sceneBoardUrl({ criterion: favScenesCrit });
      favoriteScenes.textContent = '收藏影片';
      nav.appendChild(favoriteScenes);
    }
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

  function storageKey(kind, id, mode = '115') {
    const base = `stash115.job.${kind}.${id}`;
    return mode === 'm3u8' ? `${base}.m3u8` : base;
  }

  function ensureModal() {
    let modal = document.getElementById(modalId);
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = modalId;
    modal.innerHTML = `
      <div class="stash-115-dialog">
        <div class="stash-115-head"><h3>转存到 115</h3><button type="button" class="btn btn-secondary" data-close>关闭</button></div>
        <div class="stash-115-body">
          <div class="stash-115-modes" role="group" aria-label="处理方式">
            <span class="stash-115-mode-label">处理方式</span>
            <button type="button" class="stash-115-mode" data-mode="115">115 磁力转存</button>
            <button type="button" class="stash-115-mode" data-mode="m3u8">抓取 M3U8 备用</button>
            <span class="stash-115-mode-note">M3U8 模式只下载到指定目录，不自动刮削。</span>
          </div>
          <div class="stash-115-summary">正在创建任务…</div>
          <div class="stash-115-filter"></div>
          <div class="stash-115-canonical"></div>
          <div class="stash-115-source-tools" role="group" aria-label="磁链来源筛选" hidden>
            <span class="stash-115-source-label">磁链来源</span>
            <button type="button" class="stash-115-source-button" data-source-filter="all">全部</button>
            <button type="button" class="stash-115-source-button" data-source-filter="sukebei">Sukebei</button>
            <button type="button" class="stash-115-source-button" data-source-filter="u9a9">U9A9</button>
            <span class="stash-115-source-count"></span>
          </div>
          <div class="stash-115-error"></div>
          <div class="stash-115-items"></div>
        </div>
        <div class="stash-115-foot">
          <div class="stash-115-controls">
            <button type="button" class="btn btn-secondary" data-pause disabled>暂停</button>
            <button type="button" class="btn btn-secondary" data-resume disabled>继续</button>
            <button type="button" class="btn btn-secondary" data-retry disabled>重试失败</button>
            <button type="button" class="btn btn-warning" data-cancel disabled>取消</button>
          </div>
          <button type="button" class="btn btn-secondary" data-new>重新扫描</button>
          <button type="button" class="btn btn-danger" data-apply disabled>直接转存到 115</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => {
      modal.style.display = 'none';
    }));
    modal.querySelector('[data-new]').addEventListener('click', () => {
      const info = modal._jobInfo;
      if (!info) return;
      localStorage.removeItem(storageKey(info.kind, info.id, info.mode || '115'));
      activeJobId = '';
      createJob(info.kind, info.id, info.extra, info.mode || '115');
    });
    modal.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => {
      const info = modal._jobInfo;
      const mode = button.dataset.mode;
      if (!info || mode === (info.mode || '115')) return;
      if (pollTimer) window.clearTimeout(pollTimer);
      activeJobId = '';
      createJob(info.kind, info.id, info.extra, mode);
    }));
    modal.querySelectorAll('[data-source-filter]').forEach(button => button.addEventListener('click', () => {
      modal._sourceFilter = button.dataset.sourceFilter || 'all';
      if (modal._currentJob) renderJob(modal._currentJob);
    }));
    modal.querySelector('[data-apply]').addEventListener('click', applyJob);
    ['pause', 'resume', 'cancel', 'retry'].forEach(action => {
      modal.querySelector(`[data-${action}]`).addEventListener('click', () => controlJob(action));
    });
    return modal;
  }

  async function fetchJson(path, options = {}) {
    const response = await fetch(apiBase + path, {
      ...options,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    });
    let payload = {};
    try { payload = await response.json(); } catch (_) { /* HTTP error below. */ }
    if (!response.ok) {
      const error = new Error(payload.error || `请求失败 HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return payload;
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
      document.removeEventListener('keydown', av123EscapeHandler);
      av123EscapeHandler = null;
    }
  }

  function openAv123Playback(sceneId, western = false) {
    closeAv123Playback();
    const overlay = document.createElement('div');
    overlay.id = av123OverlayId;
    overlay.dataset.sceneId = String(sceneId);
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', western ? '欧美在线播放' : '123av 在线播放');

    const dialog = document.createElement('div');
    dialog.className = 'stash-av123-dialog';
    const head = document.createElement('div');
    head.className = 'stash-av123-dialog-head';
    const title = document.createElement('strong');
    title.textContent = western ? '欧美在线播放' : '在线播放';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'stash-av123-close';
    close.textContent = '关闭播放';
    close.addEventListener('click', closeAv123Playback);
    head.appendChild(title);
    head.appendChild(close);

    const host = document.createElement('div');
    host.className = 'stash-av123-frame-host';
    const frame = document.createElement('iframe');
    frame.title = '在线播放';
    frame.src = `${apiBase}/av123/player/${encodeURIComponent(sceneId)}?embed=1${western ? '&western=1' : ''}`;
    frame.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'no-referrer';
    frame.setAttribute('scrolling', 'no');
    host.appendChild(frame);
    dialog.appendChild(head);
    dialog.appendChild(host);
    overlay.appendChild(dialog);
    overlay.addEventListener('click', event => {
      if (event.target === overlay) closeAv123Playback();
    });
    av123EscapeHandler = event => {
      if (event.key === 'Escape') closeAv123Playback();
    };
    document.addEventListener('keydown', av123EscapeHandler);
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
    panel.replaceChildren(document.createTextNode('This scene has no file.'));
  }

  function installAv123NoFile(panel, scene, coverUrl, western = false) {
    panel.id = av123NoFileId;
    panel.dataset.sceneId = scene.id;
    const cover = document.createElement('img');
    cover.className = 'stash-av123-cover';
    cover.src = coverUrl;
    cover.alt = `${scene.title || '影片'}封面`;
    const shade = document.createElement('div');
    shade.className = 'stash-av123-cover-shade';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'stash-av123-cover-play';
    button.textContent = '播放';
    button.title = western
      ? '在详情页内播放；欧美来源 PornMz / FXPornHD'
      : '在详情页内播放；123av 与 MissAV 均由浏览器直连';
    button.addEventListener('click', () => openAv123Playback(scene.id, western));
    shade.appendChild(button);
    panel.replaceChildren(cover, shade);
  }

  async function installAv123Playback() {
    const scene = sceneInfo();
    const old = document.getElementById(av123ButtonId);
    const oldNoFile = document.getElementById(av123NoFileId);
    const oldOverlay = document.getElementById(av123OverlayId);
    if (oldOverlay && (!scene || oldOverlay.dataset.sceneId !== scene.id)) closeAv123Playback();
    if (!scene) {
      av123RequestSerial += 1;
      if (old) old.remove();
      resetAv123NoFile();
      return;
    }
    const noFile = document.querySelector('.scene-player-no-file');
    if ((oldNoFile && oldNoFile === noFile && oldNoFile.dataset.sceneId === scene.id)
        || (!noFile && old && old.dataset.sceneId === scene.id)) return;
    if (old) old.remove();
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
      if (westernMode && !uiFeatures.western_playback_enabled) return;
      if (!hasSource && !japanese && !westernMode) return;
      if (noFile && noFile.isConnected && data.paths && data.paths.screenshot) {
        installAv123NoFile(noFile, { id: scene.id, title: data.title }, data.paths.screenshot, westernMode);
        return;
      }
      if (document.getElementById(av123ButtonId)) return;
      const button = document.createElement('button');
      button.id = av123ButtonId;
      button.dataset.sceneId = scene.id;
      button.type = 'button';
      button.className = 'btn btn-success stash-av123-play';
      button.textContent = westernMode ? '欧美在线' : '在线播放';
      button.title = westernMode
        ? '在详情页内播放；欧美来源 PornMz / FXPornHD'
        : '在详情页内播放；123av 与 MissAV 均由浏览器直连';
      button.addEventListener('click', () => openAv123Playback(scene.id, westernMode));
      document.body.appendChild(button);
    } catch (_) { /* The existing Stash detail page remains usable. */ }
  }

  function restoreLibrarySceneIds() {
    if (librarySceneIds) return librarySceneIds;
    try {
      const cached = JSON.parse(localStorage.getItem(libraryBadgeCacheKey) || 'null');
      if (cached && Number.isFinite(cached.fetchedAt) && Array.isArray(cached.ids)) {
        librarySceneIds = new Set(cached.ids.map(value => String(value)));
        librarySceneIdsFetchedAt = cached.fetchedAt;
      }
    } catch (_) { /* A disabled or full localStorage only disables the cache. */ }
    return librarySceneIds;
  }

  function saveLibrarySceneIds(ids, fetchedAt) {
    try {
      localStorage.setItem(libraryBadgeCacheKey, JSON.stringify({ fetchedAt, ids: Array.from(ids) }));
    } catch (_) { /* The in-memory cache remains usable. */ }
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
    } catch (_) { /* Cache is only an acceleration hint. */ }
    return jhsStatusByScene;
  }

  function saveJhsStatuses() {
    try {
      localStorage.setItem(jhsMarkerCacheKey, JSON.stringify({
        fetchedAt: jhsMarkersFetchedAt,
        markers: Object.fromEntries(restoreJhsStatuses()),
        checkedIds: Array.from(jhsCheckedSceneIds),
      }));
    } catch (_) { /* The in-memory cache remains usable. */ }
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
      } catch (_) { /* Ignore unusual card URLs. */ }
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
      } catch (_) { /* Ignore unusual card URLs. */ }
      if (!sceneId) return;
      thumbnail.classList.add('stash-library-cover');
      let badge = thumbnail.querySelector(`:scope > .${libraryBadgeClass}`);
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
      cardStatus = document.createElement('span');
      cardStatus.className = 'stash-library-card-status';
      const dateLeaf = Array.from(card.querySelectorAll('.card-section *, .scene-card-section *'))
        .find(element => element.children.length === 0 && /^\d{4}-\d{2}-\d{2}(?:\s|$)/.test(element.textContent.trim()));
      if (dateLeaf) dateLeaf.insertAdjacentElement('afterend', cardStatus);
      else {
        const cardSection = card.querySelector(':scope > .card-section, :scope > .scene-card-section');
        (cardSection || card).appendChild(cardStatus);
      }
    }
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
    const error = document.createElement('span');
    error.className = 'stash-jhs-status-error';
    container.appendChild(error);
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
      setLocalJhsStatus(sceneId, previous, previousMarker && previousMarker.source || 'stash');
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
      toast = document.createElement('div');
      toast.id = jhsGlobalStatusErrorId;
      toast.setAttribute('role', 'alert');
      document.body.appendChild(toast);
    }
    toast.textContent = `场景 ${sceneId} 标记同步失败：${error.message || error}；已恢复原标记`;
    if (toast._hideTimer) window.clearTimeout(toast._hideTimer);
    toast._hideTimer = window.setTimeout(() => toast.remove(), 8000);
  }

  function installJhsStatusButtons() {
    const scene = sceneInfo();
    const old = document.getElementById('stash-jhs-status-buttons');
    if (!scene || !uiFeatures.jhs_enabled) {
      if (old) old.remove();
      jhsSceneRequestedFor = '';
      return;
    }
    let container = old;
    if (!container || container.dataset.sceneId !== scene.id) {
      if (container) container.remove();
      container = document.createElement('div');
      container.id = 'stash-jhs-status-buttons';
      container.className = 'stash-jhs-statuses';
      container.dataset.sceneId = scene.id;
      const transfer = document.getElementById(sceneButtonId);
      if (transfer && transfer.parentElement) transfer.insertAdjacentElement('afterend', container);
      else if (scene.heading) scene.heading.appendChild(container);
      else if (scene.anchor) scene.anchor.insertAdjacentElement('afterend', container);
      else document.body.appendChild(container);
    }
    renderJhsStatusButtons(container, scene.id, container.dataset.busy === '1');
    const transfer = document.getElementById(sceneButtonId);
    if (transfer && transfer.parentElement && container.parentElement !== transfer.parentElement) {
      transfer.insertAdjacentElement('afterend', container);
    }
    if (jhsSceneRequestedFor !== scene.id || !jhsCheckedSceneIds.has(scene.id)) loadJhsSceneStatus(scene.id);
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

  function candidateResolution(candidate) {
    const value = Number((candidate || {}).res);
    return Number.isFinite(value) && value > 0 ? `${value}p` : '清晰度未知';
  }

  function candidateResolutionValue(candidate) {
    const explicit = Number((candidate || {}).res);
    if (Number.isFinite(explicit) && explicit > 0) return explicit;
    const text = `${(candidate || {}).name || ''} ${(candidate || {}).magnet || ''}`;
    const resolutions = [
      [4320, /(?:4320p|7680x4320|\b8k\b)/i],
      [2160, /(?:2160p|3840x2160|\b4k\b)/i],
      [1440, /(?:1440p|2560x1440|\b2k\b)/i],
      [1080, /(?:1080p|1920x1080)/i],
      [720, /(?:720p|1280x720)/i],
      [480, /(?:480p|854x480|640x480)/i],
    ];
    return resolutions.find(([, pattern]) => pattern.test(text))?.[0] || 0;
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
    return `${candidateSourceLabel(candidate.source)}｜${candidateResolution(candidate)}｜${formatMagnetSize(candidate)}`
      + `${hash ? `｜${hash}` : ''}`;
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
      ? `Sukebei ${sourceCounts.get('sukebei') || 0} 条｜U9A9 ${sourceCounts.get('u9a9') || 0} 条`
      : '';
    const filterLine = modal.querySelector('.stash-115-filter');
    if (job.kind === 'selection') {
      const selectedIds = JSON.parse(job.filter_json || '{}').scene_ids || [];
      filterLine.textContent = `仅处理本次勾选的 ${selectedIds.length} 部影片，不包含当前筛选中的其他影片。`;
    } else if (job.kind === 'filter') {
      try {
        const savedFilter = JSON.parse(job.filter_json || '{}');
        filterLine.textContent = `任务创建时的筛选快照：搜索“${savedFilter.q || ''}”｜高级条件 ${Object.keys(savedFilter.scene_filter || {}).length} 项`;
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
    const phaseLine = document.createElement('div');
    phaseLine.textContent = `${phase}｜Stash 共 ${job.total || 0} 部`
      + (counts.index_pending ? `｜后台补全 ${counts.index_pending}` : '');
    const statusFilters = document.createElement('div');
    statusFilters.className = 'stash-115-status-filters';
    statusFilters.setAttribute('role', 'group');
    statusFilters.setAttribute('aria-label', '按处理状态筛选');
    const statusDefinitions = [
      ['processed', '已处理', job.processed || 0],
      ['ready', mode === 'm3u8' ? '可抓取' : '可转存', counts.ready || 0],
      ['success', '成功', counts.success || 0],
      ['failed', '失败', counts.failed || 0],
      ['skipped', '跳过', counts.skipped || 0],
      ['cancelled', '取消', counts.cancelled || 0],
    ];
    statusDefinitions.forEach(([status, label, count]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'stash-115-status-button';
      button.dataset.statusFilter = status;
      button.classList.toggle('active', modal._statusFilter === status);
      button.textContent = `${label} ${count}`;
      button.title = modal._statusFilter === status ? `取消${label}筛选，显示全部项目` : `仅显示${label}项目`;
      button.onclick = () => {
        modal._statusFilter = modal._statusFilter === status ? 'all' : status;
        renderJob(modal._currentJob);
      };
      statusFilters.appendChild(button);
    });
    summary.replaceChildren(phaseLine, statusFilters);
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
      const row = document.createElement('div');
      row.className = 'stash-115-item';
      const title = document.createElement('div');
      const itemStatus = mode === 'm3u8' && item.status === 'transferring' ? '抓取中' : statusText(item.status);
      title.textContent = `[${itemStatus}] ${item.code || item.scene_id}｜${item.title || ''}｜${item.message || ''}`;
      row.appendChild(title);
      if (item.url) {
        if (isSafeHttpUrl(item.url)) {
          const link = document.createElement('a');
          link.href = String(item.url).trim();
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = item.url;
          row.appendChild(link);
        } else {
          const plainUrl = document.createElement('span');
          plainUrl.textContent = String(item.url);
          row.appendChild(plainUrl);
        }
      }
      const progress = item.progress || {};
      if (mode === 'm3u8' && (progress.downloaded_bytes || progress.elapsed_seconds || progress.updated_at)) {
        const progressLine = document.createElement('div');
        progressLine.className = 'stash-115-progress';
        progressLine.textContent = `下载进度：已写入 ${formatBytes(progress.downloaded_bytes)}`
          + `｜已运行 ${formatElapsed(progress.elapsed_seconds)}`
          + `｜当前流：${progress.candidate_name || '未知'}`;
        row.appendChild(progressLine);
      }
      if (mode === 'm3u8' && (item.candidates || []).length) {
        const details = document.createElement('details');
        details.open = job.kind === 'scene';
        const caption = document.createElement('summary');
        caption.textContent = `${item.candidates.length} 个 M3U8 视频流｜请选择要抓取的一条`;
        details.appendChild(caption);
        const selectionSummary = document.createElement('div');
        selectionSummary.className = 'stash-115-selection-summary';
        details.appendChild(selectionSummary);
        const itemKey = String(item.id ?? item.scene_id);
        const initialCandidate = item.candidates.find(candidate => candidateSelectionKey(candidate) === String(item.selected_hash || '').toLowerCase())
          || item.candidates.find(candidate => candidateSelectionKey(candidate) === modal._candidateSelections.get(itemKey))
          || item.candidates[0];
        const initialKey = candidateSelectionKey(initialCandidate);
        if (initialKey) modal._candidateSelections.set(itemKey, initialKey);
        selectionSummary.textContent = initialCandidate
          ? `当前选择：第 ${initialCandidate.episode || item.candidates.indexOf(initialCandidate) + 1} 条｜${initialCandidate.name || '视频'}`
          : '当前没有可选择的视频流';
        const selectionLocked = job.operation === 'apply' || job.phase !== 'ready';
        item.candidates.forEach((candidate, index) => {
          const stream = document.createElement('div');
          stream.className = 'stash-115-m3u8 stash-115-candidate';
          const selectionKey = candidateSelectionKey(candidate);
          const radio = document.createElement('input');
          radio.type = 'radio';
          radio.name = `stash115-m3u8-${itemKey}`;
          radio.value = selectionKey;
          radio.disabled = !selectionKey || selectionLocked;
          radio.checked = Boolean(selectionKey) && selectionKey === modal._candidateSelections.get(itemKey);
          radio.setAttribute('aria-label', `选择第 ${candidate.episode || index + 1} 条 M3U8 视频流`);
          const body = document.createElement('div');
          body.className = 'stash-115-candidate-body';
          const head = document.createElement('div');
          head.className = 'stash-115-candidate-head';
          const streamName = candidate.name || `第 ${candidate.episode || index + 1} 条视频流`;
          [`第 ${candidate.episode || index + 1} 条`, streamName, candidate.source || '123av']
            .forEach(text => {
              const chip = document.createElement('span');
              chip.className = 'stash-115-candidate-chip';
              chip.textContent = text;
              head.appendChild(chip);
            });
          body.appendChild(head);
          if (candidate.url) {
            if (isSafeHttpUrl(candidate.url)) {
              const sourceLink = document.createElement('a');
              sourceLink.href = String(candidate.url).trim();
              sourceLink.target = '_blank';
              sourceLink.rel = 'noopener noreferrer';
              sourceLink.textContent = '打开 123av 播放器';
              body.appendChild(sourceLink);
            } else {
              const sourceText = document.createElement('span');
              sourceText.textContent = String(candidate.url);
              body.appendChild(sourceText);
            }
          }
          if (candidate.stream) {
            const playlist = document.createElement('code');
            playlist.className = 'stash-115-candidate-magnet';
            playlist.textContent = candidate.stream;
            body.appendChild(playlist);
          }
          radio.addEventListener('change', () => {
            if (!radio.checked || !selectionKey) return;
            modal._candidateSelections.set(itemKey, selectionKey);
            details.querySelectorAll('.stash-115-m3u8').forEach(option => {
              option.classList.toggle('selected', option.contains(radio));
            });
            selectionSummary.textContent = `当前选择：第 ${candidate.episode || index + 1} 条｜${streamName}`;
          });
          stream.appendChild(radio);
          stream.appendChild(body);
          stream.classList.toggle('selected', radio.checked);
          details.appendChild(stream);
        });
        row.appendChild(details);
      } else if ((item.candidates || []).length) {
        const allCandidates = item.candidates || [];
        const filteredCandidates = modal._sourceFilter === 'all' ? allCandidates : allCandidates.filter(candidate => (
          candidateSourceKey(candidate.source) === modal._sourceFilter
        ));
        const details = document.createElement('details');
        details.open = job.kind === 'scene';
        const caption = document.createElement('summary');
        caption.textContent = modal._sourceFilter === 'all'
          ? `${allCandidates.length} 条磁链｜请选择要转存的一条`
          : `${candidateSourceLabel(modal._sourceFilter)} ${filteredCandidates.length} 条磁链`
            + `｜全部来源共 ${allCandidates.length} 条`;
        details.appendChild(caption);
        const selectionSummary = document.createElement('div');
        selectionSummary.className = 'stash-115-selection-summary';
        details.appendChild(selectionSummary);
        const itemKey = String(item.id ?? item.scene_id);
        const candidates = orderedCandidates(job, filteredCandidates);
        const rememberedHash = modal._candidateSelections.get(itemKey)
          || String(item.selected_hash || '').toLowerCase();
        const rememberedCandidate = allCandidates.find(candidate => candidateHash(candidate) === rememberedHash);
        const defaultCandidate = orderedCandidates(job, allCandidates)[0];
        const initialCandidate = rememberedCandidate || (!rememberedHash ? defaultCandidate : null);
        const initialHash = candidateHash(initialCandidate);
        if (initialHash) modal._candidateSelections.set(itemKey, initialHash);
        const initialVisible = initialCandidate && candidates.some(candidate => (
          candidateHash(candidate) === initialHash
        ));
        selectionSummary.textContent = initialCandidate
          ? `当前选择：${candidateBrief(initialCandidate)}`
            + (initialVisible ? '' : '（未显示在当前来源筛选中）')
          : rememberedHash
            ? `当前来源没有已选磁链；已选 ${rememberedHash} 保持不变，可切换来源查看`
            : '当前来源没有候选；请切换来源查看';
        candidates.forEach(candidate => {
          const magnet = document.createElement('div');
          magnet.className = 'stash-115-magnets stash-115-candidate';
          const hash = candidateHash(candidate);
          const radio = document.createElement('input');
          radio.type = 'radio';
          radio.name = `stash115-candidate-${itemKey}`;
          radio.value = hash;
          radio.disabled = !hash;
          radio.checked = Boolean(hash) && hash === modal._candidateSelections.get(itemKey);
          radio.setAttribute('aria-label', `选择 ${candidateBrief(candidate)}`);
          const body = document.createElement('div');
          body.className = 'stash-115-candidate-body';
          const head = document.createElement('div');
          head.className = 'stash-115-candidate-head';
          [candidateSourceLabel(candidate.source), candidateResolution(candidate), formatMagnetSize(candidate)]
            .concat((candidate.seeders !== undefined ? [`做种 ${candidate.seeders}`] : []))
            .concat((Number(candidate.files) > 0 ? [`${candidate.files} 个文件`] : []))
            .forEach(text => {
              const chip = document.createElement('span');
              chip.className = 'stash-115-candidate-chip';
              chip.textContent = text;
              head.appendChild(chip);
            });
          body.appendChild(head);
          const name = document.createElement('div');
          name.className = 'stash-115-candidate-name';
          name.textContent = candidate.name || '未命名磁链';
          body.appendChild(name);
          const magnetText = document.createElement('code');
          magnetText.className = 'stash-115-candidate-magnet';
          magnetText.textContent = candidate.magnet || '磁力链接缺失';
          body.appendChild(magnetText);
          const links = document.createElement('div');
          links.className = 'stash-115-candidate-links';
          if (candidate.url) {
            if (isSafeHttpUrl(candidate.url)) {
              const sourceLink = document.createElement('a');
              sourceLink.href = String(candidate.url).trim();
              sourceLink.target = '_blank';
              sourceLink.rel = 'noopener noreferrer';
              sourceLink.textContent = '打开来源页面';
              links.appendChild(sourceLink);
            } else {
              const sourceText = document.createElement('span');
              sourceText.textContent = String(candidate.url);
              links.appendChild(sourceText);
            }
          }
          if (hash) {
            const hashText = document.createElement('span');
            hashText.textContent = `infoHash: ${hash}`;
            links.appendChild(hashText);
          }
          body.appendChild(links);
          magnet.appendChild(radio);
          magnet.appendChild(body);
          radio.addEventListener('change', () => {
            if (!radio.checked) return;
            modal._candidateSelections.set(itemKey, hash);
            details.querySelectorAll('.stash-115-candidate').forEach(option => {
              option.classList.toggle('selected', option.contains(radio));
            });
            selectionSummary.textContent = `当前选择：${candidateBrief(candidate)}`;
          });
          magnet.classList.toggle('selected', radio.checked);
          details.appendChild(magnet);
        });
        row.appendChild(details);
      }
      if (item.output_path) {
        const output = document.createElement('div');
        output.className = 'stash-115-output';
        output.textContent = `已保存文件：\n${item.output_path}`;
        row.appendChild(output);
      }
      list.appendChild(row);
    });
    if (visibleItems.length > 300) {
      const more = document.createElement('div');
      more.textContent = `当前筛选有 ${visibleItems.length} 条，仅显示前 300 条，后台仍会处理完整队列。`;
      list.appendChild(more);
    } else if (!visibleItems.length) {
      const empty = document.createElement('div');
      empty.className = 'stash-115-item';
      empty.textContent = '当前状态没有影片；再次点击状态按钮可显示全部。';
      list.appendChild(empty);
    }
  }

  async function pollJob(jobId) {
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
      ensureModal().querySelector('.stash-115-error').textContent = error.message;
      pollTimer = window.setTimeout(() => pollJob(jobId), 5000);
    }
  }

  async function createJob(kind, id, extra = null, mode = '115') {
    const modal = ensureModal();
    modal.style.display = 'flex';
    modal._jobInfo = { kind, id, extra, mode };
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
      const payload = await fetchJson('/api/batches', {
        method: 'POST', body: JSON.stringify({ kind, id, mode, ...(extra ? { filter: extra } : {}) }),
      });
      localStorage.setItem(storageKey(kind, id, mode), payload.job_id);
      await pollJob(payload.job_id);
    } catch (error) {
      modal.querySelector('.stash-115-error').textContent = error.message;
    }
  }

  async function loadCanonicalStatus() {
    const target = ensureModal().querySelector('.stash-115-canonical');
    try {
      const payload = await fetchJson('/api/canonical-status');
      const value = payload.canonical || {};
      const scope = value.source_full_complete ? '全量索引' : '部分索引';
      target.textContent = `本地去重（${scope}）：主条目 ${value.canonical_films || 0}`
        + `｜版本 ${value.version_records || 0}｜待复核 ${value.review_groups || 0}`;
    } catch (_) {
      target.textContent = '';
    }
  }

  async function openJob(kind, id, forceNew = false, extra = null, mode = '115') {
    const modal = ensureModal();
    modal.style.display = 'flex';
    modal._jobInfo = { kind, id, extra, mode };
    modal.querySelectorAll('[data-mode]').forEach(button => {
      if (button.dataset.mode === 'm3u8') button.hidden = !uiFeatures.m3u8_enabled;
      button.classList.toggle('active', button.dataset.mode === mode);
    });
    loadCanonicalStatus();
    const saved = forceNew ? '' : localStorage.getItem(storageKey(kind, id, mode));
    if (saved) {
      activeJobId = saved;
      await pollJob(saved);
    } else {
      await createJob(kind, id, extra, mode);
    }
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

  async function openCurrentFilterJob() {
    try {
      const filter = currentSceneFilter();
      const extra = { scene_filter: filter.makeFilter(), q: filter.searchTerm || '' };
      const id = window.location.pathname + window.location.search;
      await openJob('filter', id, false, extra);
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

  function taskCenterElement(tag, className, text = '') {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    return element;
  }

  function taskCenterNumber(value) {
    return (Number(value) || 0).toLocaleString('zh-CN');
  }

  function taskCenterTime(value) {
    const time = Number(value);
    if (!time) return '';
    return new Date(time * 1000).toLocaleString('zh-CN', { hour12: false });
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

  function taskCenterPostStatus(job) {
    if (job.status === 'completed') return ['已完成', 'success'];
    if (job.status === 'failed') return ['失败', 'failed'];
    if (job.status === 'processing') return ['执行中', 'active'];
    return ['等待中', 'waiting'];
  }

  function taskCenterJobTitle(job) {
    const kinds = { scene: '单部影片', performer: '演员', studio: '厂商', tag: '标签', group: '系列', filter: '当前筛选', selection: '勾选影片' };
    const mode = job.mode === 'm3u8' ? 'M3U8' : '115';
    const action = job.operation === 'apply' ? (job.mode === 'm3u8' ? '抓取' : '转存') : '解析';
    return `${mode} ${action}｜${kinds[job.kind] || job.kind || '任务'}${['filter', 'selection'].includes(job.kind) ? '' : ` #${job.entity_id}`}`;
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
  }

  function applyPrivacyMode(enabled, persist = true) {
    privacyMode = Boolean(enabled);
    document.documentElement.classList.toggle('stash-privacy-mode', privacyMode);
    if (persist) {
      try { window.localStorage.setItem(privacyModeStorageKey, privacyMode ? '1' : '0'); } catch (_) { /* Storage can be unavailable. */ }
    }
    updatePrivacyModeUi();
  }

  function createPrivacyModeSlot() {
    const slot = taskCenterElement('div', `nav-utility nav-link ${privacyModeSlotClass}`);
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

  function taskCenterCanControl(job, action) {
    if (action === 'pause') return ['queued', 'collecting', 'preview', 'running'].includes(job.phase);
    if (action === 'resume') return job.phase === 'paused';
    if (action === 'cancel') return !['completed', 'cancelled'].includes(job.phase);
    return false;
  }

  async function taskCenterControlJob(job, action, buttons) {
    if (action === 'cancel' && !window.confirm('确认取消此任务？正在提交的项目会先完成核验，未开始的项目不会提交。')) return;
    const modal = ensureTaskCenterModal();
    modal.querySelector('.stash-task-center-error').textContent = '';
    buttons.forEach(button => { button.disabled = true; });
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
      buttons.forEach(button => { button.disabled = !taskCenterCanControl(job, button.dataset.taskAction); });
    }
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
        if (Object.values(shortcutTagIds).some(v => !v)) {
          resolveShortcutTagsViaGraphql();
        }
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

  function ensureTaskCenterModal() {
    let modal = document.getElementById(taskCenterModalId);
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = taskCenterModalId;
    modal.innerHTML = `
      <div class="stash-task-center-dialog" role="dialog" aria-modal="true" aria-label="Stash 任务中心">
        <div class="stash-task-center-head">
          <h3>Stash 任务中心</h3>
          <div class="stash-task-center-tabs" role="tablist">
            <button type="button" class="stash-task-center-tab active" data-task-tab="tasks" role="tab">任务监控</button>
            <button type="button" class="stash-task-center-tab" data-task-tab="settings" role="tab">系统设置</button>
          </div>
          <button type="button" data-task-refresh>刷新</button>
          <button type="button" data-task-close>关闭</button>
        </div>
        <div class="stash-task-center-body">
          <div class="stash-task-center-error"></div>
          <div class="stash-task-center-content" data-tab-panel="tasks"></div>
          <div class="stash-task-center-settings" data-tab-panel="settings" hidden></div>
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.querySelector('[data-task-close]').addEventListener('click', closeTaskCenter);
    modal.querySelector('[data-task-refresh]').addEventListener('click', () => {
      if (taskCenterActiveTab === 'settings') loadAndRenderSettings(true);
      else refreshTaskCenter();
    });
    modal.querySelectorAll('[data-task-tab]').forEach(tabBtn => {
      tabBtn.addEventListener('click', () => switchTaskCenterTab(tabBtn.dataset.taskTab || 'tasks'));
    });
    modal.addEventListener('click', event => {
      if (event.target !== modal) return;
      if (backdropDismissedPopoverAt && Date.now() - backdropDismissedPopoverAt < 400) {
        backdropDismissedPopoverAt = 0;
        return;
      }
      closeTaskCenter();
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !taskCenterOpen) return;
      if (activeSettingsHelp) {
        event.preventDefault();
        event.stopPropagation();
        const triggerBtn = activeSettingsHelp.btn;
        closeActiveSettingsHelp();
        if (triggerBtn && triggerBtn.isConnected) triggerBtn.focus();
        return;
      }
      closeTaskCenter();
    }, true);
    return modal;
  }

  function switchTaskCenterTab(tabName) {
    closeActiveSettingsHelp();
    taskCenterActiveTab = tabName === 'settings' ? 'settings' : 'tasks';
    const modal = ensureTaskCenterModal();
    modal.querySelector('.stash-task-center-error').textContent = '';
    modal.querySelectorAll('[data-task-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.taskTab === taskCenterActiveTab);
    });
    const tasksPanel = modal.querySelector('[data-tab-panel="tasks"]');
    const settingsPanel = modal.querySelector('[data-tab-panel="settings"]');
    if (tasksPanel) tasksPanel.hidden = taskCenterActiveTab !== 'tasks';
    if (settingsPanel) settingsPanel.hidden = taskCenterActiveTab !== 'settings';
    if (taskCenterActiveTab === 'settings') {
      loadAndRenderSettings(!settingsState);
    } else if (taskCenterPayload) {
      renderTaskCenter(taskCenterPayload);
    } else {
      refreshTaskCenter();
    }
  }

  function closeTaskCenter() {
    closeActiveSettingsHelp();
    taskCenterOpen = false;
    const modal = document.getElementById(taskCenterModalId);
    if (modal) modal.style.display = 'none';
  }

  function openTaskCenter(initialTab = 'tasks') {
    taskCenterOpen = true;
    const modal = ensureTaskCenterModal();
    modal.style.display = 'flex';
    modal.querySelector('.stash-task-center-error').textContent = '';
    switchTaskCenterTab(initialTab);
    if (taskCenterActiveTab === 'tasks') {
      if (taskCenterPayload) renderTaskCenter(taskCenterPayload);
      else modal.querySelector('.stash-task-center-content').textContent = '正在读取任务状态…';
      refreshTaskCenter();
    }
  }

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

    // === 6. JHS 协同与常驻 Worker 开关（11 项）===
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
    'workers.shadow_readonly': {
      purpose: '全系统最高级别的“演练 / 防误操作安全锁”！开启后可照常浏览影片、解析预览磁链、修改保存系统设置与执行连通性自检，但所有产生外部副作用的真实写操作（115 离线转存、M3U8 下载、修改 JHS/Stash 标签、自动后处理、磁链预取及全部 4 个常驻 Worker）均被一键冻结拦截！',
      fillGuide: '• 不勾选（日常正常使用必须取消勾选！）：解除只读锁定，正常使用 115 离线转存、打标与下载功能。\n• 勾选（新机器迁移调试 / 灰度对账时开启）：刚迁到新机器想先测连接和预览磁链，又怕手滑提交真离线任务或改乱线上标签时临时勾选。',
      defaultWay: '默认不勾选（关闭）。开启时系统设置顶部横幅会变为醒目的琥珀色警告条提示“当前处于【影子只读保护模式】”。',
      caution: '若点击「转存到 115」提示“影子只读模式下已拦截”，来此处取消勾选并保存即可立即恢复！若此复选框本身呈灰色不可点选，说明宿主机环境变量设置了强制锁 STASH_115_SHADOW_MODE=true，需将宿主机环境变量改为 false 重启容器后才可在网页端自由开关。',
      antiRisk: true,
    },
  };

  let activeSettingsHelp = null;
  let backdropDismissedPopoverAt = 0;

  function safeHelpId(nameAttr) {
    return String(nameAttr || '').replace(/[^a-zA-Z0-9_-]/g, '-');
  }

  async function copyHelpExample(text, btn) {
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
      const ta = document.createElement('textarea');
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
        btn.textContent = '复制';
        btn.classList.remove('copied');
      }
    }, 1600);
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
    const popover = taskCenterElement('div', 'stash-settings-popover');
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
      event.stopPropagation();
      if (activeSettingsHelp && activeSettingsHelp.key === nameAttr) {
        closeActiveSettingsHelp();
        return;
      }
      openSettingsHelpPopover(nameAttr, labelText, fieldEl, btn, doc);
    });
    return btn;
  }

  function buildSecretField(labelText, nameAttr, secretMeta, hintText = '') {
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
      configured ? '已配置 ******' : '未配置',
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

    const clearWrap = document.createElement('label');
    clearWrap.style.fontWeight = '400';
    clearWrap.style.fontSize = '11.5px';
    clearWrap.style.whiteSpace = 'nowrap';
    const clearBox = document.createElement('input');
    clearBox.type = 'checkbox';
    clearBox.dataset.clearFor = nameAttr;
    clearWrap.append(clearBox, document.createTextNode('清空'));
    row.appendChild(clearWrap);
    field.appendChild(row);
    if (hintText) field.appendChild(taskCenterElement('div', 'stash-settings-hint', hintText));
    return field;
  }

  function buildTextField(labelText, nameAttr, value, hintText = '', opts = {}) {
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
    return field;
  }

  function buildCheckField(labelText, nameAttr, checked, hintText = '', full = false) {
    const field = taskCenterElement('div', 'stash-settings-field' + (full ? ' full' : ''));
    const labelRow = taskCenterElement('div', 'stash-settings-label-row');
    const lbl = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.name = nameAttr;
    input.checked = Boolean(checked);
    lbl.append(input, taskCenterElement('span', '', labelText));
    labelRow.appendChild(lbl);
    const helpBtn = createSettingsHelpButton(nameAttr, labelText, field);
    if (helpBtn) labelRow.appendChild(helpBtn);
    field.appendChild(labelRow);
    if (hintText) field.appendChild(taskCenterElement('div', 'stash-settings-hint', hintText));
    return field;
  }

  function buildSelectField(labelText, nameAttr, currentValue, choices, hintText = '') {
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
    return field;
  }

  function collectSettingsPayloadFromForm(panel) {
    const val = name => {
      const el = panel.querySelector(`[name="${name}"]`);
      return el ? el.value.trim() : '';
    };
    const num = (name, fallback) => {
      const parsed = Number(val(name));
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
          shadow_readonly: chk('workers.shadow_readonly'),
          jhs_sync_enabled: chk('workers.jhs_sync_enabled'),
          library_marker_enabled: chk('workers.library_marker_enabled'),
          japanese_crawl_enabled: chk('workers.japanese_crawl_enabled'),
          performer_enrich_enabled: chk('workers.performer_enrich_enabled'),
        },
      },
    };
  }

  async function loadAndRenderSettings(force = false) {
    const modal = ensureTaskCenterModal();
    const panel = modal.querySelector('[data-tab-panel="settings"]');
    if (!panel) return;
    if (settingsLoading) return;
    if (!force && settingsState) {
      renderSettingsPanel(panel, settingsState);
      return;
    }
    settingsLoading = true;
    closeActiveSettingsHelp();
    panel.replaceChildren(taskCenterElement('div', 'stash-task-center-meta', '正在加载统一配置中心…'));
    try {
      const payload = await fetchJson('/api/settings');
      settingsState = payload;
      renderSettingsPanel(panel, payload);
    } catch (error) {
      const msg = error && error.status === 401
        ? '无法加载系统设置（HTTP 401 未登录认证）：新环境请先在 Stash「设置 -> 安全 (Settings -> Security)」中启用登录用户名与密码并重新登录（或配置 STASH_API_KEY），然后再访问系统设置。'
        : `无法加载系统设置（若当前仍运行旧版宿主机服务属正常现象，切换到新版 stash-115 容器后即可使用）：${error.message}`;
      panel.replaceChildren(taskCenterElement(
        'div',
        'stash-task-center-error',
        msg,
      ));
    } finally {
      settingsLoading = false;
    }
  }

  function renderSettingsPanel(panel, payload) {
    closeActiveSettingsHelp();
    panel.replaceChildren();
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

    const wrap = taskCenterElement('div', 'stash-settings-wrap');

    const bannerText = meta.forced_shadow_mode || meta.shadow_readonly
      ? '当前处于【影子只读保护模式】：配置保存与连通性自检正常可用，所有 115 离线投递、后台爬虫与自动后处理写操作均已被安全锁定拦截。'
      : '统一配置中心：保存后 1 秒内热重载生效（无需重启容器）。所有密钥均在后端 0600 隔离托管，前端仅展示掩码且留空不会覆盖原密钥。';
    wrap.appendChild(taskCenterElement(
      'div',
      'stash-settings-banner' + ((meta.forced_shadow_mode || meta.shadow_readonly) ? ' warn' : ''),
      bannerText,
    ));

    // 1. CD2 Group
    const g1 = taskCenterElement('section', 'stash-settings-group');
    g1.appendChild(taskCenterElement('h4', '', '1. CloudDrive2 连接设置'));
    const g1Grid = taskCenterElement('div', 'stash-settings-grid');
    g1Grid.appendChild(buildCheckField('启用 CloudDrive2 离线转存', 'cd2.enabled', cd2.enabled, '关闭后仍可使用元数据浏览、在线播放与 M3U8 下载'));
    g1Grid.appendChild(buildTextField('CD2 gRPC 地址', 'cd2.grpc_addr', cd2.grpc_addr, '如 host.docker.internal:19798 或 clouddrive2:19798'));
    g1Grid.appendChild(buildSelectField('CD2 认证方式', 'cd2.auth_mode', cd2.auth_mode, [
      ['api_token', 'API Token（推荐，跨容器/跨主机通用）'],
      ['password', '账号 + 密码（gRPC GetToken 自动续期）'],
      ['sqlite_legacy', '同机旧版 SQLite 只读兼容（仅迁移过渡用）'],
    ]));
    g1Grid.appendChild(buildSecretField('CD2 API Token', 'cd2.api_token', cd2.api_token, '在 CD2 Web 界面生成 API Token'));
    g1Grid.appendChild(buildTextField('CD2 用户名（密码模式）', 'cd2.username', cd2.username));
    g1Grid.appendChild(buildSecretField('CD2 密码（密码模式）', 'cd2.password', cd2.password));
    g1Grid.appendChild(buildTextField('旧版 SQLite 路径（仅 legacy 模式）', 'cd2.sqlite_db_path', cd2.sqlite_db_path));

    const rootField = taskCenterElement('div', 'stash-settings-field');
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
      }
    });
    rootField.append(rootInput, rootSelect, taskCenterElement('div', 'stash-settings-hint', '仅单层读取 CD2 顶层 "/" 挂载点名称，绝不扫描 115 内部目录'));
    g1Grid.appendChild(rootField);
    g1.appendChild(g1Grid);

    const cd2Actions = taskCenterElement('div', 'stash-settings-actions');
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

    // 2. Paths Group
    const g2 = taskCenterElement('section', 'stash-settings-group');
    g2.appendChild(taskCenterElement('h4', '', '2. 目录与三域路径映射'));
    const g2Grid = taskCenterElement('div', 'stash-settings-grid');
    g2Grid.appendChild(buildTextField('容器内 CD2 FUSE 挂载根目录', 'paths.cd2_fuse_mount_root', paths.cd2_fuse_mount_root, '默认 /cd2-mount/115（注意：严禁挂载为 Stash /data 媒体库，防 115 扫描风控）'));
    g2Grid.appendChild(buildTextField('离线投递相对子目录 (offline_drop_rel)', 'paths.offline_drop_rel', paths.offline_drop_rel, '单一事实源自动推导云端投递目录与本地监控目录'));
    g2Grid.appendChild(buildTextField('刮削源相对目录 (source_rel)', 'paths.source_rel', scrape.source_rel));
    g2Grid.appendChild(buildTextField('去广告暂存相对目录 (ads_rel)', 'paths.ads_rel', scrape.ads_rel));
    g2Grid.appendChild(buildTextField('刮削输出相对目录 (output_rel)', 'paths.output_rel', scrape.output_rel));
    g2Grid.appendChild(buildTextField('重复旧版隔离相对目录 (quarantine_rel)', 'paths.quarantine_rel', scrape.quarantine_rel));
    g2Grid.appendChild(buildTextField('M3U8 实际落盘目录', 'paths.m3u8_output_dir', paths.m3u8_output_dir));
    g2Grid.appendChild(buildTextField('M3U8 前端展示文案', 'paths.m3u8_display_label', paths.m3u8_display_label, '用于前端抓取确认弹窗提示，消除硬编码宿主机路径'));
    const mappingText = (paths.stash_media_mappings || [])
      .map(m => `${m.host_or_fuse_prefix} => ${m.stash_container_prefix}`)
      .join('\n');
    g2Grid.appendChild(buildTextField('可选 Stash 媒体路径映射（每行：本地或STRM前缀 => Stash容器前缀）', 'paths.stash_media_mappings', mappingText, '纯元数据模式下留空即可；严禁将 115 FUSE 目录直接交给 Stash 扫描', { textarea: true, full: true }));
    g2.appendChild(g2Grid);

    const previewBox = taskCenterElement('div', 'stash-settings-preview');
    function updateDerivedPreview() {
      const cRoot = (panel.querySelector('[name="cd2.cloud_root"]')?.value || '').trim().replace(/\/+$/, '');
      const fRoot = (panel.querySelector('[name="paths.cd2_fuse_mount_root"]')?.value || '/cd2-mount/115').trim().replace(/\/+$/, '');
      const dRel = (panel.querySelector('[name="paths.offline_drop_rel"]')?.value || '').trim().replace(/^\/+|\/+$/g, '');
      const maskedRoot = cRoot.replace(/(\/(?:115open|115)\()[^)]+(\))/g, '$1***$2');
      const cloudTarget = cRoot ? (dRel ? `${maskedRoot}/${dRel}` : maskedRoot) : '(待选择 cloud_root)';
      const localTarget = dRel ? `${fRoot}/${dRel}` : fRoot;
      previewBox.textContent = `实时推导预览：\n• CD2 云端离线投递目标：${cloudTarget}\n• 本地 FUSE 定点监控目录：${localTarget}`;
    }
    g2.appendChild(previewBox);
    ['cd2.cloud_root', 'paths.cd2_fuse_mount_root', 'paths.offline_drop_rel'].forEach(fieldName => {
      const el = g1.querySelector(`[name="${fieldName}"]`) || g2.querySelector(`[name="${fieldName}"]`);
      if (el) el.addEventListener('input', updateDerivedPreview);
    });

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

    // 3. Stash Group
    const g3 = taskCenterElement('section', 'stash-settings-group');
    g3.appendChild(taskCenterElement('h4', '', '3. Stash 联动与同源安全'));
    const g3Grid = taskCenterElement('div', 'stash-settings-grid');
    g3Grid.appendChild(buildTextField('Stash GraphQL 内部地址', 'stash.graphql_url', stash.graphql_url, '容器网络默认 http://stash:9999/graphql'));
    g3Grid.appendChild(buildSecretField('Stash API Key', 'stash.api_key', stash.api_key, '用于后台打标与同步写操作，免除宿主机密钥文件耦合'));
    g3Grid.appendChild(buildTextField('Stash SQLite 只读挂载路径（可选）', 'stash.sqlite_ro_path', stash.sqlite_ro_path, '存在时走只读高速查询；远端部署不存在时自动优雅回退 GraphQL'));
    g3Grid.appendChild(buildCheckField('信任同源反代网关 (Host / X-Forwarded-Host)', 'stash.trust_same_origin_proxy', stash.trust_same_origin_proxy, '开启后更换 IP、端口、域名或 Cloudflare Tunnel 均无需手改白名单'));
    g3Grid.appendChild(buildTextField('额外允许的 Origin 白名单（逗号或换行分隔）', 'stash.extra_allowed_origins', (stash.extra_allowed_origins || []).join(', '), '仅在跨域直连时需要填写', { full: true }));
    g3.appendChild(g3Grid);
    wrap.appendChild(g3);

    // 4. Network & Sources Group
    const g4 = taskCenterElement('section', 'stash-settings-group');
    g4.appendChild(taskCenterElement('h4', '', '4. 网络代理与磁链解析源'));
    const g4Grid = taskCenterElement('div', 'stash-settings-grid');
    g4Grid.appendChild(buildTextField('统一出站代理 (proxy_url)', 'network.proxy_url', net.proxy_url, '如 http://proxy-host:7890，留空则直连'));
    g4Grid.appendChild(buildTextField('FlareSolverr 地址', 'network.flaresolverr_url', net.flaresolverr_url, '如 http://flaresolverr:8191/v1，留空自动禁用 MissAV'));
    g4Grid.appendChild(buildCheckField('启用欧美在线播放 (PornMz / FXPornHD)', 'network.enable_western_playback', net.enable_western_playback));
    g4Grid.appendChild(buildCheckField('启用 MissAV 在线播放', 'network.enable_missav', net.enable_missav));
    g4Grid.appendChild(buildCheckField('启用 123av M3U8 备用流抓取', 'network.enable_m3u8', net.enable_m3u8));
    g4Grid.appendChild(buildTextField('M3U8 超时秒数', 'network.m3u8_download_timeout', net.m3u8_download_timeout, '', { type: 'number', min: 300 }));
    const activeJp = new Set(src.japanese_sources || ['sukebei', 'u9a9']);
    g4Grid.appendChild(buildCheckField('启用 Sukebei 磁链源', 'sources.src_sukebei', activeJp.has('sukebei')));
    g4Grid.appendChild(buildCheckField('启用 U9A9 磁链源', 'sources.src_u9a9', activeJp.has('u9a9')));
    g4Grid.appendChild(buildTextField('U9A9 站点地址', 'sources.u9a9_base_url', src.u9a9_base_url));
    g4Grid.appendChild(buildSecretField('Firecrawl API Key（可选备用）', 'sources.firecrawl_api_key', src.firecrawl_api_key));
    g4Grid.appendChild(buildCheckField('启用后台磁链解析 Worker', 'sources.magnet_worker_enabled', src.magnet_worker_enabled));
    g4Grid.appendChild(buildCheckField('启用番号磁链后台自动预取', 'sources.prefetch_enabled', src.prefetch_enabled));
    g4Grid.appendChild(buildTextField('单批预取数量', 'sources.prefetch_batch', src.prefetch_batch, '', { type: 'number', min: 1 }));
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

    // 5. Postprocess & Library Marker Group
    const g5 = taskCenterElement('section', 'stash-settings-group');
    g5.appendChild(taskCenterElement('h4', '', '5. 自动后处理与在库打标'));
    const g5Grid = taskCenterElement('div', 'stash-settings-grid');
    g5Grid.appendChild(buildCheckField('启用离线后自动刮削后处理', 'postprocess.enabled', pp.enabled, '通用环境默认关闭，可独立运行磁链转存；仅单层检查离线落盘目录'));
    g5Grid.appendChild(buildSelectField('后处理驱动类型', 'postprocess.driver', pp.driver, [
      ['none', '不执行外部驱动 (none)'],
      ['command_hook', '命令模板钩子 (command_hook)'],
      ['webhook', 'HTTP Webhook 回调 (webhook)'],
    ]));
    g5Grid.appendChild(buildTextField('转存后冷却等待秒数', 'postprocess.delay_seconds', pp.delay_seconds, '', { type: 'number', min: 0 }));
    g5Grid.appendChild(buildTextField('定点轮询周期秒数', 'postprocess.poll_seconds', pp.poll_seconds, '', { type: 'number', min: 5 }));
    const allowCmdEdit = Boolean(
      payload.allow_ui_cmd_edit ?? meta.allow_ui_cmd_edit ?? uiFeatures.allow_ui_cmd_edit,
    );
    const cmdLockNote = allowCmdEdit
      ? ''
      : '｜当前已只读锁定（需通过容器环境变量 STASH_115_ALLOW_UI_CMD_EDIT=true 开启编辑）';
    g5Grid.appendChild(buildTextField('去广告命令模板 (cleanup_cmd)', 'postprocess.cleanup_cmd', pp.cleanup_cmd, `支持占位符 {mode} {drop_path} {folder_name}${cmdLockNote}`, { full: true, readOnly: !allowCmdEdit }));
    g5Grid.appendChild(buildTextField('命名规范化命令模板 (normalize_cmd)', 'postprocess.normalize_cmd', pp.normalize_cmd, `支持占位符 {folder_name} {ads_path}${cmdLockNote}`, { full: true, readOnly: !allowCmdEdit }));
    g5Grid.appendChild(buildTextField('刮削流水线命令模板 (pipeline_cmd)', 'postprocess.pipeline_cmd', pp.pipeline_cmd, `支持占位符 {extra_flags} {folder_name}${cmdLockNote}`, { full: true, readOnly: !allowCmdEdit }));
    g5Grid.appendChild(buildTextField('Webhook 回调 URL', 'postprocess.webhook_url', pp.webhook_url, '仅当驱动选为 webhook 时生效', { full: true }));
    g5Grid.appendChild(buildCheckField('转存成功后自动打在库标签', 'library_marker.enabled', lm.enabled));
    g5Grid.appendChild(buildTextField('在库状态标签名称', 'library_marker.tag_name', lm.tag_name, '前后端统一读取，默认 已在库中'));
    g5.appendChild(g5Grid);
    wrap.appendChild(g5);

    // 6. JHS & Workers Group
    const g6 = taskCenterElement('section', 'stash-settings-group');
    g6.appendChild(taskCenterElement('h4', '', '6. JHS 协同与常驻 Worker 开关'));
    const g6Grid = taskCenterElement('div', 'stash-settings-grid');
    g6Grid.appendChild(buildCheckField('启用 JHS 五态标签协同', 'jhs.enabled', jhs.enabled, '关闭后详情页自动隐藏 JHS 五态同步栏'));
    g6Grid.appendChild(buildTextField('JHS 主地址 (primary_url)', 'jhs.primary_url', jhs.primary_url));
    g6Grid.appendChild(buildTextField('JHS 备用地址 (fallback_url)', 'jhs.fallback_url', jhs.fallback_url));
    g6Grid.appendChild(buildTextField('TLS SNI 主机名（直连 IP 时可选）', 'jhs.tls_hostname', jhs.tls_hostname));
    g6Grid.appendChild(buildTextField('JHS 用户名', 'jhs.username', jhs.username));
    g6Grid.appendChild(buildSecretField('JHS 密码', 'jhs.password', jhs.password));
    g6Grid.appendChild(buildCheckField('常驻 Worker：JHS 增量同步', 'workers.jhs_sync_enabled', wk.jhs_sync_enabled));
    g6Grid.appendChild(buildCheckField('常驻 Worker：STRM 在库打标器', 'workers.library_marker_enabled', wk.library_marker_enabled));
    g6Grid.appendChild(buildCheckField('常驻 Worker：123av 增量爬虫', 'workers.japanese_crawl_enabled', wk.japanese_crawl_enabled));
    g6Grid.appendChild(buildCheckField('常驻 Worker：演员日文名/头像补全', 'workers.performer_enrich_enabled', wk.performer_enrich_enabled));
    const shadowField = buildCheckField('影子只读保护模式 (shadow_readonly)', 'workers.shadow_readonly', wk.shadow_readonly, '开启时锁定拦截全部 CD2/JHS/后处理后台写操作', true);
    if (meta.forced_shadow_mode) {
      const inp = shadowField.querySelector('input');
      if (inp) inp.disabled = true;
    }
    g6Grid.appendChild(shadowField);
    g6.appendChild(g6Grid);
    wrap.appendChild(g6);

    // Save Footer
    const saveBar = taskCenterElement('div', 'stash-settings-actions');
    const btnSave = taskCenterElement('button', 'stash-settings-btn primary', '保存配置并热重载');
    btnSave.type = 'button';
    const saveStatus = taskCenterElement('span', 'stash-task-center-meta', '');
    btnSave.addEventListener('click', async () => {
      btnSave.disabled = true;
      saveStatus.textContent = '正在原子写入 settings.json 并热重载…';
      try {
        const body = collectSettingsPayloadFromForm(panel);
        const res = await fetchJson('/api/settings', {
          method: 'PUT',
          body: JSON.stringify(body),
        });
        settingsState = res;
        await loadUiBootstrap(true);
        renderSettingsPanel(panel, res);
        const changed = (res.changed_keys || []).length
          ? `已更新字段：${res.changed_keys.join(', ')}`
          : '配置无变更（已保持原密钥）';
        const msgEl = panel.querySelector('[data-save-feedback]');
        if (msgEl) msgEl.textContent = `保存成功并已热重载生效！${changed}`;
      } catch (err) {
        const hint401 = err && err.status === 401
          ? '（新环境请先在 Stash 安全设置中启用登录密码并重新登录）'
          : '';
        saveStatus.textContent = `保存失败：${err.message}${hint401}`;
      } finally {
        btnSave.disabled = false;
      }
    });
    saveStatus.dataset.saveFeedback = '1';
    saveBar.append(btnSave, saveStatus);
    wrap.appendChild(saveBar);

    panel.appendChild(wrap);
    updateDerivedPreview();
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
    const bar = taskCenterElement('div', '');
    bar.id = pluginSettingsShortcutId;
    const info = taskCenterElement('div', '', 'Stash-115 扩展服务（115 离线转存 / 在线播放 / M3U8 抓取 / JHS 协同）统一配置中心');
    const btn = taskCenterElement('button', 'btn btn-primary', '打开 Stash-115 系统设置');
    btn.type = 'button';
    btn.addEventListener('click', () => openTaskCenter('settings'));
    bar.append(info, btn);
    host.insertAdjacentElement('afterbegin', bar);
  }

  function renderTaskCenter(payload) {
    const badge = document.querySelector(`#${taskCenterNavId} .stash-task-center-badge`);
    const summary = payload.summary || {};
    const magnet = payload.magnet || {};
    const running = (summary.active_jobs || 0) + (summary.active_postprocess || 0) + (magnet.running || 0);
    const active = running + (summary.queued_jobs || 0);
    if (badge) {
      badge.textContent = active > 99 ? '99+' : String(active);
      badge.hidden = !active;
      badge.classList.toggle('active', active > 0);
    }
    if (!taskCenterOpen) return;
    const content = ensureTaskCenterModal().querySelector('.stash-task-center-content');
    content.replaceChildren();
    const cards = taskCenterElement('div', 'stash-task-center-summary');
    const cardValues = [
      ['执行中', running],
      ['等待处理', (summary.waiting_postprocess || 0) + (summary.queued_jobs || 0)],
      ['待确认 / 暂停', summary.waiting_jobs || 0],
      ['最近失败', (summary.failed_jobs || 0) + (summary.failed_postprocess || 0) + (magnet.failed || 0)],
    ];
    cardValues.forEach(([label, value]) => {
      const card = taskCenterElement('div', 'stash-task-center-card');
      card.append(taskCenterElement('span', '', label), taskCenterElement('strong', '', taskCenterNumber(value)));
      cards.appendChild(card);
    });
    content.appendChild(cards);

    const magnetSection = taskCenterElement('section', 'stash-task-center-section');
    magnetSection.appendChild(taskCenterElement('h4', '', '磁链全量索引'));
    const percent = Math.max(0, Math.min(100, Number(magnet.progress) || 0));
    magnetSection.appendChild(taskCenterElement('div', 'stash-task-center-meta',
      `实际完成 ${taskCenterNumber(magnet.completed_codes)} / ${taskCenterNumber(magnet.total_codes)}（${percent.toFixed(2)}%）`
      + `｜游标覆盖 ${taskCenterNumber(magnet.cursor_codes)}｜排队 ${taskCenterNumber(magnet.queued)}｜抓取中 ${taskCenterNumber(magnet.running)}`));
    const progress = taskCenterElement('div', 'stash-task-center-progress');
    const progressValue = document.createElement('div');
    progressValue.style.width = `${percent}%`;
    progress.appendChild(progressValue);
    magnetSection.appendChild(progress);
    const sources = magnet.sources || {};
    magnetSection.appendChild(taskCenterElement('div', 'stash-task-center-meta',
      `本地已收录 ${taskCenterNumber(magnet.indexed_codes)} 个番号、${taskCenterNumber(magnet.magnets)} 条磁链`
      + `｜Sukebei ${taskCenterNumber(sources.sukebei)}｜U9A9 ${taskCenterNumber(sources.u9a9)}`
      + `｜无磁链 ${taskCenterNumber(magnet.no_magnet)}｜异常 ${taskCenterNumber(magnet.failed)}`));
    if (magnet.current) magnetSection.appendChild(taskCenterElement('div', 'stash-task-center-meta',
      `正在抓取：${magnet.current.code || ''}｜第 ${taskCenterNumber(magnet.current.attempts)} 次尝试`));
    (magnet.recent_errors || []).slice(0, 3).forEach(error => {
      magnetSection.appendChild(taskCenterElement('div', 'stash-task-center-error',
        `${error.code || ''}：${error.error || ''}`));
    });
    if (magnet.total_error) magnetSection.appendChild(taskCenterElement('div', 'stash-task-center-error', magnet.total_error));
    content.appendChild(magnetSection);

    const jobsSection = taskCenterElement('section', 'stash-task-center-section');
    jobsSection.appendChild(taskCenterElement('h4', '', '115 / M3U8 任务'));
    const jobs = payload.jobs || [];
    if (!jobs.length) jobsSection.appendChild(taskCenterElement('div', 'stash-task-center-empty', '暂无任务'));
    jobs.slice(0, 20).forEach(job => {
      const row = taskCenterElement('div', 'stash-task-center-row');
      const head = taskCenterElement('div', 'stash-task-center-row-head');
      const [status, tone] = taskCenterJobStatus(job);
      head.appendChild(taskCenterStatus(status, tone));
      const url = taskCenterJobUrl(job);
      if (url) {
        const link = taskCenterElement('a', '', taskCenterJobTitle(job));
        link.href = url;
        head.appendChild(link);
      } else head.appendChild(taskCenterElement('strong', '', taskCenterJobTitle(job)));
      head.appendChild(taskCenterElement('span', 'stash-task-center-time', taskCenterTime(job.updated_at)));
      const actions = taskCenterElement('div', 'stash-task-center-actions');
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
      jobsSection.appendChild(row);
    });
    content.appendChild(jobsSection);

    const postSection = taskCenterElement('section', 'stash-task-center-section');
    postSection.appendChild(taskCenterElement('h4', '', '自动后处理'));
    const postprocess = payload.postprocess || [];
    if (!postprocess.length) postSection.appendChild(taskCenterElement('div', 'stash-task-center-empty', '暂无后处理任务'));
    postprocess.slice(0, 20).forEach(job => {
      const row = taskCenterElement('div', 'stash-task-center-row');
      const head = taskCenterElement('div', 'stash-task-center-row-head');
      const [status, tone] = taskCenterPostStatus(job);
      head.appendChild(taskCenterStatus(status, tone));
      const title = `${job.code || '未识别番号'}｜${job.title || job.selected_name || '后处理'}`;
      if (/^\d+$/.test(String(job.scene_id))) {
        const link = taskCenterElement('a', '', title);
        link.href = `/scenes/${job.scene_id}`;
        head.appendChild(link);
      } else head.appendChild(taskCenterElement('strong', '', title));
      head.appendChild(taskCenterElement('span', 'stash-task-center-time', taskCenterTime(job.updated_at)));
      row.appendChild(head);
      row.appendChild(taskCenterElement('div', 'stash-task-center-meta',
        `${job.processing_kind || ''}｜${job.phase || job.status || ''}${job.selected_name ? `｜${job.selected_name}` : ''}`));
      if (job.error) row.appendChild(taskCenterElement('div', 'stash-task-center-error', job.error));
      postSection.appendChild(row);
    });
    content.appendChild(postSection);
    content.appendChild(taskCenterElement('div', 'stash-task-center-meta', `更新于 ${taskCenterTime(payload.generated_at)}`));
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
      item = document.createElement('div');
      item.id = taskCenterNavId;
      item.className = nativeItem ? nativeItem.className : 'col-4 col-sm-3 col-md-2 col-lg-auto nav-link';
      item.dataset.rbEventKey = 'stash-task-center';
      const button = document.createElement('a');
      button.href = '#';
      button.className = nativeButton ? nativeButton.className : 'minimal p-4 p-xl-2 d-flex d-xl-inline-block flex-column justify-content-between align-items-center btn btn-primary';
      button.setAttribute('role', 'button');
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('class', 'svg-inline--fa fa-list-ul fa-icon nav-menu-icon d-block d-xl-inline mb-2 mb-xl-0');
      icon.setAttribute('viewBox', '0 0 512 512');
      icon.setAttribute('aria-hidden', 'true');
      const iconPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      iconPath.setAttribute('fill', 'currentColor');
      iconPath.setAttribute('d', 'M64 144a48 48 0 1 0 0-96 48 48 0 1 0 0 96zM192 64c0-17.7 14.3-32 32-32H480c17.7 0 32 14.3 32 32s-14.3 32-32 32H224c-17.7 0-32-14.3-32-32zm0 160c0-17.7 14.3-32 32-32H480c17.7 0 32 14.3 32 32s-14.3 32-32 32H224c-17.7 0-32-14.3-32-32zm0 160c0-17.7 14.3-32 32-32H480c17.7 0 32 14.3 32 32s-14.3 32-32 32H224c-17.7 0-32-14.3-32-32zM64 464a48 48 0 1 0 0-96 48 48 0 1 0 0 96zm0-160a48 48 0 1 0 0-96 48 48 0 1 0 0 96z');
      icon.appendChild(iconPath);
      button.append(icon, taskCenterElement('span', '', '任务中心'));
      const badge = taskCenterElement('span', 'stash-task-center-badge', '0');
      badge.hidden = true;
      button.appendChild(badge);
      button.addEventListener('click', event => {
        event.preventDefault();
        openTaskCenter();
      });
      item.appendChild(button);
      nav.appendChild(item);
    }
    if (!taskCenterStarted) {
      taskCenterStarted = true;
      refreshTaskCenter();
    }
  }

  function ensureBatchDock(dockId, summaryId, label, titleText, positionClass) {
    let dock = document.getElementById(dockId);
    if (!dock || !dock.querySelector('.stash-115-batch-dock-body') || !dock.querySelector(`#${summaryId}`)) {
      if (dock) dock.remove();
      dock = document.createElement('section');
      dock.id = dockId;
      dock.className = `stash-115-batch-dock ${positionClass}`;
      dock.setAttribute('role', 'region');
      dock.setAttribute('aria-label', label);
      const head = document.createElement('div');
      head.className = 'stash-115-batch-dock-head';
      const title = document.createElement('span');
      title.className = 'stash-115-batch-dock-title';
      title.textContent = titleText;
      const summary = document.createElement('span');
      summary.id = summaryId;
      summary.className = 'stash-115-batch-dock-summary';
      summary.setAttribute('aria-live', 'polite');
      summary.setAttribute('aria-atomic', 'true');
      head.append(title, summary);
      const body = document.createElement('div');
      body.className = 'stash-115-batch-dock-body';
      dock.append(head, body);
      document.body.appendChild(dock);
    }
    dock.classList.remove('stash-115-filter-batch-dock', 'stash-115-selection-batch-dock');
    dock.classList.add('stash-115-batch-dock', positionClass);
    return {
      dock,
      title: dock.querySelector('.stash-115-batch-dock-title'),
      summary: dock.querySelector(`#${summaryId}`),
      body: dock.querySelector('.stash-115-batch-dock-body'),
    };
  }

  let batchDockCardObserver = null;
  let batchDockObservedCard = null;

  function applyBatchDockCardWidth(card) {
    const cardWidth = card ? Math.floor(card.getBoundingClientRect().width) : 0;
    if (cardWidth > 0) {
      document.documentElement.style.setProperty(sceneCardWidthProperty, `${cardWidth}px`);
    } else {
      document.documentElement.style.removeProperty(sceneCardWidthProperty);
    }
  }

  function syncBatchDockWidth() {
    let card = null;
    for (const candidate of document.querySelectorAll('.scene-card')) {
      if (candidate.getBoundingClientRect().width > 0) {
        card = candidate;
        break;
      }
    }
    applyBatchDockCardWidth(card);
    if (!card) {
      if (batchDockCardObserver) batchDockCardObserver.disconnect();
      batchDockCardObserver = null;
      batchDockObservedCard = null;
      return;
    }
    if (batchDockCardObserver && batchDockObservedCard === card) return;
    if (batchDockCardObserver) batchDockCardObserver.disconnect();
    batchDockObservedCard = card;
    batchDockCardObserver = new ResizeObserver(() => {
      if (batchDockObservedCard && batchDockObservedCard.isConnected) {
        applyBatchDockCardWidth(batchDockObservedCard);
      }
    });
    batchDockCardObserver.observe(card);
  }

  function ensureBatchScopeNote() {
    let note = document.getElementById(batchScopeNoteId);
    if (!note) {
      note = document.createElement('div');
      note.id = batchScopeNoteId;
      note.className = 'stash-115-batch-scope-note';
      const scope = document.createElement('strong');
      scope.textContent = '整个筛选范围';
      const detail = document.createElement('span');
      detail.textContent = '自动跳过已标记';
      note.append(scope, detail);
    }
    return note;
  }

  function setBatchDockChildren(body, children) {
    const current = [...body.children];
    if (current.length === children.length && children.every((child, index) => current[index] === child)) return;
    body.replaceChildren(...children);
  }

  function installButtons() {
    loadUiBootstrap();
    if (isLoginRoute()) return;
    installTaskCenter();
    installPluginSettingsShortcut();
    installPrivacyModeToggle();
    installCategoryBoards();
    installAv123Playback();
    installLibraryBadges();
    const scene = sceneInfo();
    installTagMultiSelect(scene);
    const oldSceneButton = document.getElementById(sceneButtonId);
    if (scene) {
      const button = oldSceneButton || document.createElement('button');
      button.id = sceneButtonId;
      button.type = 'button';
      button.className = 'btn btn-primary stash-115-inline';
      button.textContent = '转存到 115';
      button.title = '在 Stash 内查询磁链并确认转存';
      button.onclick = () => openJob('scene', scene.id);
      document.querySelectorAll('h1.stash-115-title-row').forEach(heading => {
        if (heading !== scene.heading) heading.classList.remove('stash-115-title-row');
      });
      if (scene.heading) {
        scene.heading.classList.add('stash-115-title-row');
        button.classList.remove('stash-115-scene-fallback');
        if (button.parentElement !== scene.heading) scene.heading.appendChild(button);
      } else if (scene.anchor) {
        button.classList.remove('stash-115-scene-fallback');
        if (button.previousElementSibling !== scene.anchor) scene.anchor.insertAdjacentElement('afterend', button);
      } else {
        button.classList.add('stash-115-scene-fallback');
        if (!button.isConnected) document.body.appendChild(button);
      }
    } else if (oldSceneButton) {
      oldSceneButton.remove();
      document.querySelectorAll('h1.stash-115-title-row').forEach(heading => heading.classList.remove('stash-115-title-row'));
    }
    installJhsStatusButtons();

    const category = categoryInfo();
    const sceneList = isSceneList();
    if (category || sceneList) syncBatchDockWidth();
    const oldBatchButton = document.getElementById(batchButtonId);
    const oldSelectedBatchButton = document.getElementById(selectedBatchButtonId);
    const oldPageSelectionToolbar = document.getElementById(pageSelectionToolbarId);
    const oldFilterBatchDock = document.getElementById(filterBatchDockId);
    const oldSelectedBatchDock = document.getElementById(selectedBatchDockId);
    const oldBatchScopeNote = document.getElementById(batchScopeNoteId);
    if (category || sceneList) {
      const filterDockParts = ensureBatchDock(
        filterBatchDockId,
        filterBatchDockSummaryId,
        '筛选转存',
        '筛选转存',
        'stash-115-filter-batch-dock',
      );
      const legacyTransferRow = oldFilterBatchDock && oldFilterBatchDock.querySelector('.stash-115-batch-transfer-row');
      if (legacyTransferRow) legacyTransferRow.remove();
      const button = oldBatchButton || document.createElement('button');
      button.id = batchButtonId;
      button.type = 'button';
      if (sceneList) {
        const selectedDockParts = ensureBatchDock(
          selectedBatchDockId,
          selectedBatchDockSummaryId,
          '勾选转存',
          '勾选转存',
          'stash-115-selection-batch-dock',
        );
        button.className = 'btn btn-secondary stash-115-category stash-115-batch-scope-button';
        button.textContent = '当前筛选全部转存115';
        button.title = '对整个当前筛选结果创建任务；会读取全部分页，并自动跳过已有状态标记的影片';
        button.onclick = openCurrentFilterJob;
        filterDockParts.title.textContent = '筛选转存';
        filterDockParts.summary.textContent = '全部分页';
        filterDockParts.summary.classList.remove('has-selection');
        const selectedButton = oldSelectedBatchButton || document.createElement('button');
        selectedButton.id = selectedBatchButtonId;
        selectedButton.type = 'button';
        selectedButton.className = 'btn btn-primary stash-115-selected-batch stash-115-batch-primary';
        selectedButton.onclick = openSelectedScenesJob;
        const selectedCount = selectedSceneIds().length;
        const label = `转存已勾选 (${selectedCount})`;
        if (selectedButton.textContent !== label) selectedButton.textContent = label;
        selectedButton.disabled = selectedCount === 0;
        selectedButton.title = selectedCount
          ? `仅解析并转存当前页面勾选的 ${selectedCount} 部未标记影片`
          : '先使用 Stash 影片卡片上的复选框勾选影片';
        selectedDockParts.title.textContent = '勾选转存';
        selectedDockParts.summary.textContent = selectedCount ? `已勾选 ${selectedCount} 部` : '尚未勾选';
        selectedDockParts.summary.classList.toggle('has-selection', selectedCount > 0);
        const toolbar = oldPageSelectionToolbar || document.createElement('div');
        toolbar.id = pageSelectionToolbarId;
        toolbar.className = 'stash-115-page-selection';
        if (!oldPageSelectionToolbar) {
          const selectButton = document.createElement('button');
          selectButton.id = selectPageButtonId;
          selectButton.type = 'button';
          selectButton.className = 'btn btn-secondary';
          selectButton.textContent = '全选本页';
          selectButton.title = '只勾选当前页面没有任何状态标记的影片，不包含后续分页';
          selectButton.onclick = () => changePageSelection(false);
          const invertButton = document.createElement('button');
          invertButton.id = invertPageButtonId;
          invertButton.type = 'button';
          invertButton.className = 'btn btn-secondary';
          invertButton.textContent = '反选本页';
          invertButton.title = '反转当前页面影片的勾选状态';
          invertButton.onclick = () => changePageSelection(true);
          toolbar.append(selectButton, invertButton);
        }
        const hasSceneCheckboxes = sceneSelectionCheckboxes().length > 0;
        toolbar.querySelector(`#${selectPageButtonId}`).disabled = !hasSceneCheckboxes;
        toolbar.querySelector(`#${invertPageButtonId}`).disabled = !hasSceneCheckboxes;
        const scopeNote = ensureBatchScopeNote();
        button.setAttribute('aria-describedby', batchScopeNoteId);
        setBatchDockChildren(selectedDockParts.body, [toolbar, selectedButton]);
        setBatchDockChildren(filterDockParts.body, [button, scopeNote]);
      } else {
        if (oldSelectedBatchDock) oldSelectedBatchDock.remove();
        if (oldSelectedBatchButton) oldSelectedBatchButton.remove();
        if (oldPageSelectionToolbar) oldPageSelectionToolbar.remove();
        if (oldBatchScopeNote) oldBatchScopeNote.remove();
        button.className = 'btn btn-primary stash-115-category stash-115-batch-primary';
        button.textContent = `本${category.label}全部转存115`;
        button.title = `读取本${category.label}的全部影片分页；已有状态标记的影片自动跳过`;
        button.removeAttribute('aria-describedby');
        button.onclick = () => openJob(category.kind, category.id);
        filterDockParts.title.textContent = `${category.label}批量操作`;
        filterDockParts.summary.textContent = '自动跳过标记';
        filterDockParts.summary.classList.remove('has-selection');
        setBatchDockChildren(filterDockParts.body, [button]);
      }
    } else {
      if (oldFilterBatchDock) oldFilterBatchDock.remove();
      if (oldSelectedBatchDock) oldSelectedBatchDock.remove();
      if (oldBatchButton) oldBatchButton.remove();
      if (oldSelectedBatchButton) oldSelectedBatchButton.remove();
      if (oldPageSelectionToolbar) oldPageSelectionToolbar.remove();
      if (oldBatchScopeNote) oldBatchScopeNote.remove();
    }
  }

  normalizeInitialDateSort();

  let scheduled = false;
  function scheduleInstall() {
    if (scheduled) return;
    scheduled = true;
    window.setTimeout(() => { scheduled = false; installButtons(); }, 150);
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
  });
  document.addEventListener('change', event => {
    if (event.target.matches('.scene-list input[type="checkbox"]')) {
      const entry = sceneSelectionCheckboxes().find(value => value.checkbox === event.target);
      if (entry && entry.checkbox.checked && sceneEntryHasMarker(entry)) entry.checkbox.checked = false;
      scheduleInstall();
    }
  });
  window.addEventListener('popstate', () => {
    scheduleInstall();
    scheduleSceneListReturnRestore();
  });
  window.addEventListener('resize', scheduleInstall);
  document.addEventListener('click', saveSceneListReturn, true);
  const ownUiSelector = [
    sceneButtonId, filterBatchDockId, selectedBatchDockId, batchScopeNoteId, batchButtonId,
    selectedBatchButtonId, pageSelectionToolbarId,
    categoryBoardsId, tagToggleId, tagBarId, av123ButtonId, av123NoFileId,
    av123OverlayId, modalId, taskCenterNavId, taskCenterModalId, pluginSettingsShortcutId,
  ].map(id => `#${id}`).join(',')
    + `,#stash-jhs-status-buttons,.stash-library-card-status,.${privacyModeSlotClass},.${privacyModeHiddenClass},`
    + `.${libraryBadgeClass},.stash-settings-popover`;
  new MutationObserver(mutations => {
    const hasExternalChange = mutations.some(mutation => {
      const target = mutation.target.nodeType === Node.ELEMENT_NODE
        ? mutation.target : mutation.target.parentElement;
      return !target || !target.closest(ownUiSelector);
    });
    if (hasExternalChange) scheduleInstall();
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
