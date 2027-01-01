(function () {
  if (window.__stashGallerySourceV3Loaded) return;
  window.__stashGallerySourceV3Loaded = true;

  const API = "/stash-gallery-api";
  const VIEWER_ADMIN_API = "/stash-viewer-admin-api";
  const BOARD_ID = "stash-gallery-category-boards";
  const TOOLBAR_BOX_ID = "stash-gal-toolbar-actions";
  const INLINE_PANEL_ID = "stash-gal-inline-viewer";
  const LIGHTBOX_ID = "stash-gal-lightbox";
  const TC_NAV_ID = "stash-gal-tc-nav";
  const TC_PANE_ID = "stash-gal-tc-pane";
  const VU_NAV_ID = "stash-viewer-users-nav";
  const VU_PANE_ID = "stash-viewer-users-pane";
  const SCENE_SYNC_WRAP_ID = "sg-scene-sync-actions";
  const SCENE_SYNC_BTN_ID = "sg-scene-sync-now";

  const state = {
    boards: [],
    boardsLoaded: false,
    boardsLoading: false,
    sceneSyncEnabled: false,
    storageLabel: "本地图库目录",
    lightboxItems: [],
    lightboxIdx: -1,
    inlineGid: null,
    inlineData: null,
    inlineLoading: false,
    inlineJob: null,
    inlinePoll: null,
    syncPoll: null,
    sceneSyncPoll: null,
    sceneSyncBusy: false,
    sceneSyncLabel: "🔄 同步新短片",
    sceneSyncTitle: "立即同步欧美（StashDB/JavDB）与日系（有码/无码/FC2）最新短片",
    tcActive: false,
    tcData: null,
    tcPoll: null,
    tcBadgeTs: 0,
    vuActive: false,
    vuSupported: null,
    vuData: null,
    vuMsg: "",
  };

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeHttpUrl(url) {
    return /^https?:\/\//i.test(String(url || "").trim()) ? String(url).trim() : "";
  }

  async function apiGet(path) {
    const res = await fetch(API + path, { credentials: "same-origin" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  async function apiPost(path, body) {
    const res = await fetch(API + path, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  // Client-direct image loader with graceful proxy fallback if client cannot reach CDN directly
  function bindDirectImgFallback(root) {
    if (!root) return;
    root.querySelectorAll("img[data-fallback-src]").forEach((img) => {
      if (img.dataset.fbBound) return;
      img.dataset.fbBound = "1";
      img.addEventListener("error", function () {
        if (this.dataset.fbDone) return;
        this.dataset.fbDone = "1";
        const fb = this.dataset.fallbackSrc;
        if (fb && this.src !== fb) {
          this.removeAttribute("referrerpolicy");
          this.src = fb;
        }
      });
    });
  }

  function makeImagePairs(data) {
    const raw = data.raw_images || [];
    const proxy = data.images || [];
    const len = Math.max(raw.length, proxy.length);
    const out = [];
    for (let i = 0; i < len; i++) {
      out.push({
        direct: raw[i] || proxy[i] || "",
        fallback: proxy[i] || "",
      });
    }
    return out;
  }

  function injectStyle() {
    if (document.getElementById("stash-gal-style-v3")) return;
    document.getElementById("stash-gal-style")?.remove();
    document.getElementById("stash-gal-style-v2")?.remove();
    const st = document.createElement("style");
    st.id = "stash-gal-style-v3";
    st.textContent = `
      /* === FIX: Global Stash .preview-button (GalleryCard + ImageCard) solid square bug === */
      .preview-button {
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        pointer-events: none;
      }
      .preview-button .btn,
      .preview-button .btn.btn-primary,
      .preview-button .btn.btn-primary:focus,
      .preview-button .btn.btn-primary:active {
        pointer-events: auto;
        width: 48px !important;
        height: 48px !important;
        min-width: 48px !important;
        min-height: 48px !important;
        padding: 0 !important;
        border-radius: 999px !important;
        background: rgba(11, 17, 27, 0.64) !important;
        border: 1px solid rgba(255, 255, 255, 0.28) !important;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.48) !important;
        color: #f8fafc !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        font-size: 18px !important;
        line-height: 1 !important;
        opacity: 0 !important;
        backdrop-filter: blur(8px) !important;
        -webkit-backdrop-filter: blur(8px) !important;
        transition: opacity .18s ease, transform .16s ease, background .16s ease, border-color .16s ease !important;
      }
      .card:hover .preview-button .btn,
      .image-card-preview:hover .preview-button .btn,
      .preview-button .btn:hover,
      .preview-button .btn:focus-visible {
        opacity: 1 !important;
      }
      .preview-button .btn.btn-primary:hover {
        background: rgba(37, 117, 252, 0.88) !important;
        border-color: rgba(125, 211, 252, 0.9) !important;
        color: #ffffff !important;
        transform: scale(1.08) !important;
      }
      .preview-button .btn svg,
      .preview-button .fa-icon {
        width: 19px !important;
        height: 19px !important;
        fill: currentColor !important;
        opacity: 1 !important;
        filter: none !important;
      }
      @media (hover: none), (pointer: coarse) {
        .preview-button {
          align-items: flex-end !important;
          justify-content: flex-end !important;
          padding: 8px !important;
        }
        .preview-button .btn {
          width: 36px !important;
          height: 36px !important;
          min-width: 36px !important;
          min-height: 36px !important;
          opacity: 0.85 !important;
        }
      }

      /* === Gallery Category Quick Boards (matches /scenes #stash-category-boards 1:1) === */
      #${BOARD_ID} {
        display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
        margin: 0 0 16px; padding: 10px 14px;
        border: 1px solid var(--s115-border, rgba(126,178,230,0.18));
        border-radius: var(--s115-radius-card, 12px);
        background: var(--s115-surface, rgba(16,24,36,0.82));
        backdrop-filter: var(--s115-backdrop, blur(12px));
        box-shadow: var(--s115-specular, inset 0 1px 0 rgba(255,255,255,0.06));
      }
      #${BOARD_ID} .sg-bgroup { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 7px; }
      #${BOARD_ID} .sg-bdiv { width: 1px; height: 20px; margin: 0 4px; background: var(--s115-border, rgba(126,178,230,0.22)); }
      #${BOARD_ID} .sg-blabel { margin-right: 2px; color: var(--s115-muted, #8fa3b8); font-size: 12.5px; font-weight: 600; }
      #${BOARD_ID} .sg-blink {
        display: inline-flex; align-items: center; gap: 5px;
        padding: 5px 14px; border: 1px solid var(--s115-border, rgba(126,178,230,0.18));
        border-radius: 999px; background: rgba(255, 255, 255, 0.035);
        color: var(--s115-text-secondary, #b5c7d9); font-size: 13px; font-weight: 600;
        text-decoration: none; transition: all 0.15s ease; cursor: pointer;
      }
      #${BOARD_ID} .sg-blink:hover {
        border-color: var(--s115-border-strong, rgba(126,178,230,0.42));
        background: rgba(255, 255, 255, 0.08); color: #fff; text-decoration: none;
      }
      #${BOARD_ID} .sg-blink.active {
        border-color: var(--s115-accent-border, rgba(56,189,248,0.55));
        background: var(--s115-accent-grad, linear-gradient(135deg, #0ea5e9, #2563eb));
        color: var(--s115-accent-fg, #fff);
        box-shadow: var(--s115-accent-glow, 0 4px 14px rgba(14,165,233,0.32));
      }
      #${BOARD_ID} .sg-bcount {
        font-size: 11px; opacity: 0.78; font-variant-numeric: tabular-nums;
      }
      #${BOARD_ID} .sg-bactions,
      #stash-category-boards #${SCENE_SYNC_WRAP_ID} {
        margin-left: auto; display: inline-flex; align-items: center; gap: 7px;
      }
      #${BOARD_ID} .sg-bact,
      #stash-category-boards .sg-bact {
        display: inline-flex; align-items: center; gap: 5px;
        height: 30px; padding: 0 12px; border-radius: 999px;
        border: 1px solid rgba(96, 185, 255, 0.38);
        background: rgba(24, 42, 66, 0.72); color: #e2f1ff;
        font-size: 12.5px; font-weight: 600; cursor: pointer; white-space: nowrap;
        transition: all .15s ease;
      }
      #${BOARD_ID} .sg-bact:hover:not(:disabled),
      #stash-category-boards .sg-bact:hover:not(:disabled) {
        background: var(--s115-accent-grad, linear-gradient(135deg, #0ea5e9, #2563eb));
        border-color: rgba(125, 211, 252, 0.85); color: #fff;
      }
      #${BOARD_ID} .sg-bact:disabled,
      #stash-category-boards .sg-bact:disabled { opacity: 0.65; cursor: wait; }
      @media (max-width: 768px) {
        #${BOARD_ID} {
          flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden;
          -webkit-overflow-scrolling: touch; scrollbar-width: none;
          gap: 6px; margin: 0 0 10px; padding: 7px 10px;
        }
        #${BOARD_ID}::-webkit-scrollbar { display: none; }
        #${BOARD_ID} .sg-bgroup, #${BOARD_ID} .sg-bactions, #stash-category-boards #${SCENE_SYNC_WRAP_ID} { flex-wrap: nowrap; flex: none; gap: 6px; }
        #${BOARD_ID} .sg-blabel { display: none; }
        #${BOARD_ID} .sg-blink { flex: none; padding: 4px 12px; font-size: 12.5px; white-space: nowrap; }
      }

      /* === Right-hand MAIN image gallery panel inside /galleries/<id> === */
      .sg-hide-empty-native > .filtered-list-toolbar,
      .sg-hide-empty-native > .filter-container,
      .sg-hide-empty-native > .row,
      .sg-hide-empty-native > .image-list,
      .sg-hide-empty-native > .item-list-container {
        display: none !important;
      }
      #${INLINE_PANEL_ID} {
        width: 100%; padding: 16px 18px 28px; margin-top: 8px;
        border-radius: 14px;
        background: rgba(14, 21, 32, 0.78);
        border: 1px solid rgba(110, 175, 235, 0.2);
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.3);
        color: #e2edf8;
      }
      #${INLINE_PANEL_ID} .sgi-bar {
        display: flex; flex-wrap: wrap; align-items: center; gap: 10px;
        padding-bottom: 14px; margin-bottom: 16px;
        border-bottom: 1px solid rgba(126, 178, 230, 0.16);
      }
      #${INLINE_PANEL_ID} .sgi-badge {
        display: inline-flex; align-items: center; gap: 6px;
        padding: 4px 12px; border-radius: 999px; font-size: 12.5px; font-weight: 650;
        background: rgba(56, 189, 248, 0.15); border: 1px solid rgba(56, 189, 248, 0.38); color: #bae6fd;
      }
      #${INLINE_PANEL_ID} .sgi-count { color: #94a9be; font-size: 13px; margin-right: auto; }
      #${INLINE_PANEL_ID} .sgi-btn {
        height: 35px; padding: 0 16px; border-radius: 999px;
        border: 1px solid rgba(126, 178, 230, 0.26); background: rgba(255,255,255,0.06);
        color: #e2edf8; font-size: 13px; font-weight: 650; cursor: pointer;
        text-decoration: none; display: inline-flex; align-items: center; gap: 6px;
      }
      #${INLINE_PANEL_ID} .sgi-btn.primary {
        border: 0; background: var(--s115-accent-grad, linear-gradient(135deg, #0ea5e9, #2563eb)); color: #fff;
        box-shadow: 0 4px 16px rgba(14, 165, 233, 0.32);
      }
      #${INLINE_PANEL_ID} .sgi-btn.primary:hover:not(:disabled) { filter: brightness(1.08); }
      #${INLINE_PANEL_ID} .sgi-btn:disabled { opacity: 0.65; cursor: wait; }
      #${INLINE_PANEL_ID} .sgi-progress {
        margin-bottom: 14px; padding: 10px 14px; border-radius: 10px;
        background: rgba(37, 117, 252, 0.16); border: 1px solid rgba(96, 165, 250, 0.4);
        font-size: 13px; color: #dbeafe;
      }
      #${INLINE_PANEL_ID} .sgi-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
        gap: 14px;
      }
      #${INLINE_PANEL_ID} .sgi-cell {
        position: relative; aspect-ratio: 3/4; background: #080d14;
        border-radius: 11px; overflow: hidden; cursor: zoom-in;
        border: 1px solid rgba(126,178,230,0.14);
        transition: transform .16s ease, border-color .16s ease, box-shadow .16s ease;
      }
      #${INLINE_PANEL_ID} .sgi-cell:hover {
        transform: translateY(-3px); border-color: rgba(96,185,255,0.65);
        box-shadow: 0 10px 26px rgba(0,0,0,0.45);
      }
      #${INLINE_PANEL_ID} .sgi-cell img { width: 100%; height: 100%; object-fit: cover; display: block; }
      #${INLINE_PANEL_ID} .sgi-idx {
        position: absolute; bottom: 7px; right: 7px; padding: 2px 7px; border-radius: 6px;
        background: rgba(6,10,16,0.72); color: #cbd5e1; font-size: 11px; font-weight: 600;
      }
      html.stash-privacy-mode #${INLINE_PANEL_ID} .sgi-cell img { filter: blur(22px) saturate(0.85); transform: scale(1.08); }

      /* Shared Fullscreen Lightbox */
      #${LIGHTBOX_ID} {
        position: fixed; inset: 0; z-index: 10600; background: rgba(2, 5, 10, 0.94);
        display: none; align-items: center; justify-content: center; flex-direction: column;
      }
      #${LIGHTBOX_ID}.open { display: flex; }
      #${LIGHTBOX_ID} img {
        max-width: 94vw; max-height: 86vh; object-fit: contain; border-radius: 8px;
        box-shadow: 0 18px 48px rgba(0,0,0,0.7);
      }
      #${LIGHTBOX_ID} .sg-lb-bar {
        margin-top: 12px; display: flex; align-items: center; gap: 14px; color: #dbeafe; font-size: 13px;
      }
      #${LIGHTBOX_ID} button {
        height: 32px; padding: 0 14px; border-radius: 999px; cursor: pointer;
        border: 1px solid rgba(255,255,255,0.25); background: rgba(255,255,255,0.1); color: #fff;
      }

      /* === Task Center Native Gallery Sync & Viewer Users Tabs === */
      #stash-task-center-modal.sg-tc-active .stash-task-center-body > :not(#${TC_PANE_ID}),
      #stash-task-center-modal.sg-vu-active .stash-task-center-body > :not(#${VU_PANE_ID}),
      #stash-task-center-modal.sg-tc-active .s115-wb-footer,
      #stash-task-center-modal.sg-vu-active .s115-wb-footer {
        display: none !important;
      }
      #${TC_PANE_ID},
      #${VU_PANE_ID} {
        display: none; flex-direction: column; gap: 14px; color: var(--s115-text, #e2edf8);
      }
      #stash-task-center-modal.sg-tc-active #${TC_PANE_ID},
      #stash-task-center-modal.sg-vu-active #${VU_PANE_ID} {
        display: flex !important;
      }
      #${VU_PANE_ID} .sgvu-form {
        display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
        padding: 12px 14px; border-radius: 12px;
        background: rgba(255,255,255,0.03); border: 1px solid var(--s115-border, rgba(126,178,230,0.16));
      }
      #${VU_PANE_ID} .sgvu-input {
        flex: 1 1 140px; min-width: 125px;
        height: 34px; padding: 0 11px; border-radius: 8px;
        border: 1px solid var(--s115-border, rgba(126,178,230,0.22));
        background: rgba(7,12,20,0.65); color: #eef6ff; font-size: 12.5px; outline: none;
      }
      #${VU_PANE_ID} .sgvu-input:focus { border-color: #38bdf8; }
      #${VU_PANE_ID} .sgvu-row {
        display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
        padding: 10px 13px; border-radius: 10px;
        background: rgba(255,255,255,0.028); border: 1px solid var(--s115-border, rgba(126,178,230,0.14));
        font-size: 12.5px;
      }
      #${VU_PANE_ID} .sgvu-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      #${VU_PANE_ID} .sgvu-msg {
        padding: 9px 12px; border-radius: 9px; font-size: 12.5px;
        background: rgba(56,189,248,0.14); border: 1px solid rgba(56,189,248,0.35); color: #bae6fd;
      }
      #${VU_PANE_ID} .sgtc-btn {
        height: 32px; padding: 0 13px; border-radius: 999px;
        border: 1px solid var(--s115-border, rgba(126,178,230,0.25));
        background: rgba(255,255,255,0.05); color: #dce9f7;
        font-size: 12px; font-weight: 600; cursor: pointer;
        white-space: nowrap; flex: none; display: inline-flex; align-items: center; gap: 4px;
      }
      #${VU_PANE_ID} .sgtc-btn:hover { background: rgba(255,255,255,0.12); color: #fff; }
      #${VU_PANE_ID} .sgtc-btn.primary {
        border: 0; background: var(--s115-accent-grad, linear-gradient(135deg, #0ea5e9, #2563eb)); color: #fff;
      }
      #${VU_PANE_ID} .sgtc-btn.danger {
        border-color: rgba(248,113,113,0.45); background: rgba(239,68,68,0.14); color: #fecaca;
      }
      #${TC_PANE_ID} .sgtc-kpis {
        display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px;
      }
      #${TC_PANE_ID} .sgtc-kpi {
        padding: 12px 14px; border-radius: 12px;
        background: rgba(255,255,255,0.035); border: 1px solid var(--s115-border, rgba(126,178,230,0.16));
      }
      #${TC_PANE_ID} .sgtc-kpi-lbl { font-size: 11.5px; color: var(--s115-muted, #8fa3b8); margin-bottom: 4px; }
      #${TC_PANE_ID} .sgtc-kpi-val { font-size: 20px; font-weight: 800; font-variant-numeric: tabular-nums; color: #f1f7ff; }
      #${TC_PANE_ID} .sgtc-bar {
        display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
        padding: 10px 14px; border-radius: 12px;
        background: rgba(255,255,255,0.03); border: 1px solid var(--s115-border, rgba(126,178,230,0.16));
      }
      #${TC_PANE_ID} .sgtc-pill {
        display: inline-flex; align-items: center; gap: 6px;
        padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 650;
        background: rgba(16,185,129,0.16); border: 1px solid rgba(52,211,153,0.4); color: #6ee7b7;
      }
      #${TC_PANE_ID} .sgtc-pill.paused {
        background: rgba(245,158,11,0.16); border-color: rgba(251,191,36,0.45); color: #fcd34d;
      }
      #${TC_PANE_ID} .sgtc-btn {
        height: 30px; padding: 0 12px; border-radius: 999px;
        border: 1px solid var(--s115-border, rgba(126,178,230,0.25));
        background: rgba(255,255,255,0.05); color: #dce9f7;
        font-size: 12px; font-weight: 600; cursor: pointer;
      }
      #${TC_PANE_ID} .sgtc-btn:hover { background: rgba(255,255,255,0.12); color: #fff; }
      #${TC_PANE_ID} .sgtc-btn.primary {
        border: 0; background: var(--s115-accent-grad, linear-gradient(135deg, #0ea5e9, #2563eb)); color: #fff;
      }
      #${TC_PANE_ID} .sgtc-sec-title {
        font-size: 13px; font-weight: 700; color: var(--s115-text-secondary, #cbd5e1);
        display: flex; align-items: center; justify-content: space-between;
      }
      #${TC_PANE_ID} .sgtc-list {
        display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 9px;
      }
      #${TC_PANE_ID} .sgtc-card {
        padding: 10px 12px; border-radius: 10px;
        background: rgba(255,255,255,0.028); border: 1px solid var(--s115-border, rgba(126,178,230,0.14));
        display: flex; flex-direction: column; gap: 6px;
      }
      #${TC_PANE_ID} .sgtc-card-top {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; font-weight: 650;
      }
      #${TC_PANE_ID} .sgtc-st { font-size: 11px; padding: 1px 7px; border-radius: 999px; font-weight: 650; }
      #${TC_PANE_ID} .sgtc-st.running { background: rgba(56,189,248,0.16); color: #7dd3fc; }
      #${TC_PANE_ID} .sgtc-st.done { background: rgba(16,185,129,0.16); color: #6ee7b7; }
      #${TC_PANE_ID} .sgtc-st.error { background: rgba(239,68,68,0.16); color: #fca5a5; }
      #${TC_PANE_ID} .sgtc-st.pending { background: rgba(148,163,184,0.16); color: #cbd5e1; }
      #${TC_PANE_ID} .sgtc-track {
        height: 6px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden;
      }
      #${TC_PANE_ID} .sgtc-fill {
        height: 100%; border-radius: 999px;
        background: var(--s115-accent-grad, linear-gradient(135deg, #0ea5e9, #2563eb));
        transition: width .3s ease;
      }
      #${TC_PANE_ID} .sgtc-meta {
        display: flex; justify-content: space-between; font-size: 11px; color: var(--s115-muted, #8fa3b8);
        font-variant-numeric: tabular-nums;
      }
      #${TC_PANE_ID} .sgtc-job-row {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        padding: 9px 12px; border-radius: 10px;
        background: rgba(255,255,255,0.028); border: 1px solid var(--s115-border, rgba(126,178,230,0.14));
        font-size: 12.5px;
      }
    `;
    document.head.appendChild(st);
  }

  function ensureLightbox() {
    if (document.getElementById(LIGHTBOX_ID)) return;
    const lb = document.createElement("div");
    lb.id = LIGHTBOX_ID;
    lb.setAttribute("data-s115-ui", "1");
    lb.innerHTML = `
      <img id="sg-lb-img" src="" alt="" />
      <div class="sg-lb-bar">
        <button id="sg-lb-prev">← 上一张</button>
        <span id="sg-lb-info"></span>
        <button id="sg-lb-next">下一张 →</button>
        <button id="sg-lb-close">关闭 (Esc)</button>
      </div>
    `;
    lb.addEventListener("click", (e) => {
      if (e.target === lb) closeLightbox();
    });
    document.body.appendChild(lb);
    document.getElementById("sg-lb-prev").onclick = () => moveLightbox(-1);
    document.getElementById("sg-lb-next").onclick = () => moveLightbox(1);
    document.getElementById("sg-lb-close").onclick = closeLightbox;
  }

  function openLightbox(items, idx) {
    ensureLightbox();
    if (!items || !items.length) return;
    state.lightboxItems = items;
    state.lightboxIdx = idx;
    const item = items[idx];
    const img = document.getElementById("sg-lb-img");
    delete img.dataset.fbDone;
    img.dataset.fallbackSrc = item.fallback || "";
    img.referrerPolicy = "no-referrer";
    img.src = item.direct || item.fallback || "";
    img.onerror = function () {
      if (this.dataset.fbDone) return;
      this.dataset.fbDone = "1";
      if (this.dataset.fallbackSrc && this.src !== this.dataset.fallbackSrc) {
        this.removeAttribute("referrerpolicy");
        this.src = this.dataset.fallbackSrc;
      }
    };
    document.getElementById("sg-lb-info").textContent = `${idx + 1} / ${items.length}`;
    document.getElementById(LIGHTBOX_ID).classList.add("open");
  }

  function moveLightbox(delta) {
    const items = state.lightboxItems;
    if (!items || !items.length) return;
    openLightbox(items, (state.lightboxIdx + delta + items.length) % items.length);
  }

  function closeLightbox() {
    state.lightboxIdx = -1;
    document.getElementById(LIGHTBOX_ID)?.classList.remove("open");
  }

  document.addEventListener("keydown", (e) => {
    if (state.lightboxIdx >= 0) {
      if (e.key === "Escape") closeLightbox();
      else if (e.key === "ArrowLeft") moveLightbox(-1);
      else if (e.key === "ArrowRight") moveLightbox(1);
    }
  });

  /* === 1. GALLERY CATEGORY QUICK BOARDS ON /galleries (same look & URL format as /scenes) === */
  function galleryTagCriterion(board) {
    if (!board || !board.tag_id) return "";
    const obj = {
      type: "tags",
      value: {
        items: [{ id: String(board.tag_id), label: board.tag_name || board.label }],
        excluded: [],
        depth: 0,
      },
      modifier: "INCLUDES",
    };
    return JSON.stringify(obj).replace(/\{/g, "(").replace(/\}/g, ")");
  }

  function galleryBoardUrl(board) {
    const crit = galleryTagCriterion(board);
    const cPart = crit ? "c=" + encodeURIComponent(crit) + "&" : "";
    return "/galleries?" + cPart + "sortby=created_at&sortdir=desc";
  }

  async function ensureBoardsLoaded() {
    if (state.boardsLoaded || state.boardsLoading) return;
    state.boardsLoading = true;
    try {
      const data = await apiGet("/api/sources");
      state.boards = data.boards || [];
      state.sceneSyncEnabled = Boolean(data.scene_sync_enabled);
      state.storageLabel = data.storage_label || "本地图库目录";
      state.boardsLoaded = true;
      mountGalleryCategoryBoards();
      mountScenesSyncButton();
    } catch (_) {
    } finally {
      state.boardsLoading = false;
    }
  }

  function mountGalleryCategoryBoards() {
    document.getElementById("stash-gal-nav-btn")?.remove();
    document.getElementById("stash-gal-empty-cta")?.remove();
    document.getElementById("stash-gal-modal")?.remove();
    document.getElementById(TOOLBAR_BOX_ID)?.remove();

    const isGalleriesList = /^\/galleries\/?$/.test(location.pathname);
    const old = document.getElementById(BOARD_ID);
    if (!isGalleriesList) {
      if (old) old.remove();
      return;
    }
    if (!state.boardsLoaded) {
      ensureBoardsLoaded();
      return;
    }
    const list =
      document.querySelector(".gallery-list") ||
      document.querySelector(".main .item-list-container") ||
      document.querySelector(".filtered-list-toolbar")?.closest(".item-list-container, .container-fluid, .main > div");
    if (!list || !list.parentElement) return;

    const currentC = new URLSearchParams(location.search).get("c") || "";
    const sig = `${location.pathname}${location.search}#${state.boards.length}`;
    if (old && old.dataset.sig === sig && list.previousElementSibling === old) return;

    const nav = old || document.createElement("nav");
    nav.id = BOARD_ID;
    nav.setAttribute("data-s115-ui", "1");
    nav.dataset.sig = sig;
    nav.setAttribute("aria-label", "图库分类导航");

    const mainBoards = state.boards.filter((b) => b.group === "main");
    const subBoards = state.boards.filter((b) => b.group === "sub");

    const renderGroup = (label, arr) => `
      <div class="sg-bgroup">
        <span class="sg-blabel">${esc(label)}</span>
        ${arr
          .map((b) => {
            const crit = galleryTagCriterion(b);
            const active = b.tag_id ? currentC === crit : !currentC;
            const cnt = typeof b.count === "number" && b.count > 0 ? `<span class="sg-bcount">${b.count}</span>` : "";
            return `<a class="sg-blink ${active ? "active" : ""}" href="${esc(galleryBoardUrl(b))}">${esc(b.label)}${cnt}</a>`;
          })
          .join("")}
      </div>
    `;

    nav.innerHTML = `
      ${renderGroup("图库分类", mainBoards)}
      ${subBoards.length ? `<span class="sg-bdiv"></span>${renderGroup("厂牌/状态", subBoards)}` : ""}
      <div class="sg-bactions">
        <button type="button" class="sg-bact" id="sg-sync-now" title="立即抓取 Everia 与 PornPics 最新一页套图">🔄 同步新写真</button>
      </div>
    `;

    if (list.previousElementSibling !== nav) {
      list.parentElement.insertBefore(nav, list);
    }

    document.getElementById("sg-sync-now").onclick = async () => {
      const btn = document.getElementById("sg-sync-now");
      if (!btn || btn.disabled) return;
      btn.disabled = true;
      btn.textContent = "⏳ 同步中...";
      try {
        await apiPost("/api/sync", { pages: 1 });
        if (state.syncPoll) clearInterval(state.syncPoll);
        state.syncPoll = setInterval(async () => {
          try {
            const st = await apiGet("/api/sync/status");
            const b2 = document.getElementById("sg-sync-now");
            if (!st.running) {
              clearInterval(state.syncPoll);
              state.syncPoll = null;
              if (b2) {
                b2.disabled = false;
                b2.textContent = `✓ 新增 ${st.added} 套`;
              }
              if (st.added > 0) setTimeout(() => location.reload(), 900);
              else setTimeout(() => { if (b2) b2.textContent = "🔄 同步新写真"; }, 2500);
            } else if (b2) {
              b2.textContent = `⏳ 已同步 ${st.added} 套...`;
            }
          } catch (_) {}
        }, 1800);
      } catch (_) {
        btn.disabled = false;
        btn.textContent = "🔄 同步新写真";
      }
    };
  }

  /* === 2. WIDE RIGHT-HAND MAIN GALLERY VIEWER INSIDE /galleries/<id> (CLIENT-DIRECT LOADING!) === */
  function getDetailGalleryId() {
    const m = location.pathname.match(/^\/galleries\/(\d+)(?:\/|$)/);
    return m ? m[1] : null;
  }

  function findRightImagesPane() {
    // Specifically target the RIGHT-HAND "图片" tab pane (NOT the left .gallery-tabs sidebar!)
    const byId = document.querySelector('[id$="-tabpane-images"]');
    if (byId && !byId.closest(".gallery-tabs")) return byId;

    const allTabContents = Array.from(document.querySelectorAll(".tab-content"));
    for (const tc of allTabContents) {
      if (tc.closest(".gallery-tabs")) continue;
      const pane = tc.querySelector(".tab-pane.active") || tc;
      if (pane) return pane;
    }
    return null;
  }

  async function syncInlineGalleryViewer() {
    const gid = getDetailGalleryId();
    const isAddTab = /\/add\/?$/.test(location.pathname);
    if (!gid || isAddTab) {
      state.inlineGid = null;
      state.inlineData = null;
      if (state.inlinePoll) {
        clearInterval(state.inlinePoll);
        state.inlinePoll = null;
      }
      document.querySelectorAll(".sg-hide-empty-native").forEach((el) => el.classList.remove("sg-hide-empty-native"));
      document.getElementById(INLINE_PANEL_ID)?.remove();
      return;
    }
    if (state.inlineGid === gid) {
      ensureInlinePanelMounted();
      return;
    }
    state.inlineGid = gid;
    state.inlineData = null;
    state.inlineJob = null;
    state.inlineLoading = true;
    if (state.inlinePoll) {
      clearInterval(state.inlinePoll);
      state.inlinePoll = null;
    }
    document.querySelectorAll(".sg-hide-empty-native").forEach((el) => el.classList.remove("sg-hide-empty-native"));
    document.getElementById(INLINE_PANEL_ID)?.remove();

    try {
      const meta = await apiGet("/api/gallery-meta/" + encodeURIComponent(gid));
      if (state.inlineGid !== gid) return;
      state.inlineLoading = false;
      if (!meta || !meta.managed || meta.downloaded) {
        state.inlineData = null;
        return;
      }
      state.inlineData = meta;
      renderInlinePanel();
      if (meta.importing_job_id) startInlineJobPoll(meta.importing_job_id);
    } catch (_) {
      state.inlineLoading = false;
    }
  }

  function ensureInlinePanelMounted() {
    if (!state.inlineData || state.inlineData.downloaded) return;
    const existing = document.getElementById(INLINE_PANEL_ID);
    const rightPane = findRightImagesPane();
    if (!rightPane) return;
    if (!existing || !rightPane.contains(existing)) {
      if (existing) existing.remove();
      renderInlinePanel();
    }
  }

  function renderInlinePanel() {
    const d = state.inlineData;
    if (!d || d.downloaded) return;
    const rightPane = findRightImagesPane();
    if (!rightPane) return;

    // Hide the empty native "0-0 of 0" image-list area in the right pane
    rightPane.classList.add("sg-hide-empty-native");

    let panel = document.getElementById(INLINE_PANEL_ID);
    if (!panel || !rightPane.contains(panel)) {
      if (panel) panel.remove();
      panel = document.createElement("div");
      panel.id = INLINE_PANEL_ID;
      panel.setAttribute("data-s115-ui", "1");
      rightPane.appendChild(panel);
    }

    const busy = state.inlineJob && (state.inlineJob.status === "queued" || state.inlineJob.status === "running");
    const pairs = makeImagePairs(d);
    const safeUrl = safeHttpUrl(d.url);

    panel.innerHTML = `
      <div class="sgi-bar">
        <span class="sgi-badge">🌐 在线写真 · 客户端直连加载</span>
        <span class="sgi-count">来源：${d.source === "everia" ? "Everia" : "PornPics"} · 共 ${pairs.length} 张高清原图（未下载不占硬盘，点击全屏翻看）</span>
        <button class="sgi-btn primary" id="sgi-dl-btn" ${busy ? "disabled" : ""}>${busy ? "⏳ 正在下载入库..." : "📥 下载整套原图入库"}</button>
        ${safeUrl ? `<a class="sgi-btn" href="${esc(safeUrl)}" target="_blank" rel="noreferrer">🔗 原站</a>` : ""}
      </div>
      <div class="sgi-progress" id="sgi-progress-box" style="${state.inlineJob ? "" : "display:none;"}">${state.inlineJob ? esc(state.inlineJob.stage) : ""}</div>
      <div class="sgi-grid">
        ${pairs
          .map(
            (p, i) => `
          <div class="sgi-cell" data-idx="${i}">
            <img loading="lazy" referrerpolicy="no-referrer" src="${esc(p.direct)}" data-fallback-src="${esc(p.fallback)}" alt="" />
            <span class="sgi-idx">${i + 1}</span>
          </div>`
          )
          .join("")}
      </div>
    `;
    bindDirectImgFallback(panel);

    const dlBtn = document.getElementById("sgi-dl-btn");
    if (dlBtn) {
      dlBtn.onclick = async () => {
        try {
          const job = await apiPost("/api/import", {
            source: d.source,
            id: d.id,
            url: d.url,
            stash_gallery_id: d.stash_gallery_id,
          });
          state.inlineJob = job;
          updateInlineJobUi();
          startInlineJobPoll(job.job_id);
        } catch (e) {
          state.inlineJob = { status: "failed", stage: "提交失败：" + e.message };
          updateInlineJobUi();
        }
      };
    }
    panel.querySelectorAll(".sgi-cell").forEach((cell) => {
      cell.onclick = () => openLightbox(pairs, Number(cell.dataset.idx));
    });
  }

  function updateInlineJobUi() {
    const busy = state.inlineJob && (state.inlineJob.status === "queued" || state.inlineJob.status === "running");
    const dlBtn = document.getElementById("sgi-dl-btn");
    if (dlBtn) {
      dlBtn.disabled = Boolean(busy);
      dlBtn.textContent = busy ? "⏳ 正在下载入库..." : "📥 下载整套原图入库";
    }
    const prog = document.getElementById("sgi-progress-box");
    if (prog) {
      if (state.inlineJob && state.inlineJob.stage) {
        prog.style.display = "";
        prog.textContent = state.inlineJob.stage;
      } else {
        prog.style.display = "none";
      }
    }
  }

  function startInlineJobPoll(jobId) {
    if (state.inlinePoll) clearInterval(state.inlinePoll);
    state.inlinePoll = setInterval(async () => {
      try {
        const j = await apiGet("/api/jobs/" + encodeURIComponent(jobId));
        state.inlineJob = j;
        updateInlineJobUi();
        if (j.status === "done") {
          clearInterval(state.inlinePoll);
          state.inlinePoll = null;
          if (j.stash_gallery_id) {
            setTimeout(() => {
              location.href = "/galleries/" + encodeURIComponent(j.stash_gallery_id);
            }, 600);
          }
        } else if (j.status === "failed") {
          clearInterval(state.inlinePoll);
          state.inlinePoll = null;
        }
      } catch (_) {}
    }, 1500);
  }

  /* === 3. SCENES CATEGORY BAR "🔄 同步新短片" BUTTON ON /scenes === */
  function applySceneSyncBtnState() {
    const btn = document.getElementById(SCENE_SYNC_BTN_ID);
    if (!btn) return;
    const wantDisabled = Boolean(state.sceneSyncBusy);
    if (btn.disabled !== wantDisabled) btn.disabled = wantDisabled;
    if (btn.textContent !== state.sceneSyncLabel) btn.textContent = state.sceneSyncLabel;
    if (btn.title !== state.sceneSyncTitle) btn.title = state.sceneSyncTitle;
  }

  function startSceneSyncPoll() {
    if (state.sceneSyncPoll) clearInterval(state.sceneSyncPoll);
    state.sceneSyncPoll = setInterval(async () => {
      try {
        const st = await apiGet("/api/scenes/sync/status");
        if (!st.running) {
          clearInterval(state.sceneSyncPoll);
          state.sceneSyncPoll = null;
          state.sceneSyncBusy = false;
          if (st.error && !st.added) {
            state.sceneSyncLabel = "⚠ 同步部分异常";
            state.sceneSyncTitle = st.stage || st.error;
            applySceneSyncBtnState();
            setTimeout(() => {
              state.sceneSyncLabel = "🔄 同步新短片";
              state.sceneSyncTitle = "立即同步欧美（StashDB/JavDB）与日系（有码/无码/FC2）最新短片";
              applySceneSyncBtnState();
            }, 4000);
          } else {
            state.sceneSyncLabel = `✓ 新增 ${st.added || 0} 部`;
            state.sceneSyncTitle = st.stage || `欧美 +${st.western_added || 0} / 日系 +${st.jp_created || 0}`;
            applySceneSyncBtnState();
            if ((st.added || 0) > 0) {
              setTimeout(() => location.reload(), 1000);
            } else {
              setTimeout(() => {
                state.sceneSyncLabel = "🔄 同步新短片";
                state.sceneSyncTitle = "立即同步欧美（StashDB/JavDB）与日系（有码/无码/FC2）最新短片";
                applySceneSyncBtnState();
              }, 3000);
            }
          }
        } else {
          state.sceneSyncBusy = true;
          const stage = st.stage || "";
          if (stage.includes("日系")) state.sceneSyncLabel = "⏳ 同步日系最新...";
          else if (stage.includes("入库")) state.sceneSyncLabel = "⏳ 同步欧美入库...";
          else state.sceneSyncLabel = "⏳ 拉取欧美最新...";
          state.sceneSyncTitle = stage;
          applySceneSyncBtnState();
        }
      } catch (_) {}
    }, 1800);
  }

  function mountScenesSyncButton() {
    if (!/^\/scenes\/?$/.test(location.pathname)) return;
    if (!state.boardsLoaded) {
      ensureBoardsLoaded();
      return;
    }
    if (!state.sceneSyncEnabled) {
      document.getElementById(SCENE_SYNC_WRAP_ID)?.remove();
      return;
    }
    const nav = document.getElementById("stash-category-boards");
    if (!nav) return;
    if (nav.querySelector("#" + SCENE_SYNC_BTN_ID)) {
      applySceneSyncBtnState();
      return;
    }
    const wrap = document.createElement("div");
    wrap.id = SCENE_SYNC_WRAP_ID;
    wrap.setAttribute("data-s115-ui", "1");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = SCENE_SYNC_BTN_ID;
    btn.className = "sg-bact";
    btn.setAttribute("data-s115-ui", "1");
    btn.textContent = state.sceneSyncLabel;
    btn.title = state.sceneSyncTitle;
    btn.disabled = Boolean(state.sceneSyncBusy);
    btn.onclick = async () => {
      if (state.sceneSyncBusy) return;
      state.sceneSyncBusy = true;
      state.sceneSyncLabel = "⏳ 拉取欧美最新...";
      state.sceneSyncTitle = "正在触发欧美 + 日系最新短片同步...";
      applySceneSyncBtnState();
      try {
        await apiPost("/api/scenes/sync", {});
        startSceneSyncPoll();
      } catch (e) {
        state.sceneSyncBusy = false;
        state.sceneSyncLabel = "🔄 同步新短片";
        state.sceneSyncTitle = "同步触发失败：" + e.message;
        applySceneSyncBtnState();
      }
    };
    wrap.appendChild(btn);
    nav.appendChild(wrap);
  }

  /* === 4. TASK CENTER INTEGRATION (#stash-task-center-modal) === */
  function isTaskCenterVisible() {
    const m = document.getElementById("stash-task-center-modal");
    return Boolean(m && getComputedStyle(m).display !== "none");
  }

  function deactivateTcPane() {
    state.tcActive = false;
    state.vuActive = false;
    if (state.tcPoll) {
      clearInterval(state.tcPoll);
      state.tcPoll = null;
    }
    const modal = document.getElementById("stash-task-center-modal");
    if (modal) {
      modal.classList.remove("sg-tc-active");
      modal.classList.remove("sg-vu-active");
    }
    const btn = document.getElementById(TC_NAV_ID);
    if (btn) btn.classList.remove("active");
    const vbtn = document.getElementById(VU_NAV_ID);
    if (vbtn) vbtn.classList.remove("active");
  }

  async function refreshTcData() {
    try {
      const data = await apiGet("/api/crawler/status");
      state.tcData = data;
      const badge = document.querySelector(`#${TC_NAV_ID} .s115-wb-nav-badge`);
      if (badge) {
        badge.textContent = String(data.indexed_count || 0);
        badge.hidden = false;
      }
      if (state.tcActive) renderTcPane();
    } catch (_) {}
  }

  function renderTcPane() {
    const pane = document.getElementById(TC_PANE_ID);
    if (!pane) return;
    const d = state.tcData;
    if (!d) {
      pane.innerHTML = `<div style="padding:36px;text-align:center;color:#8fa3b8;">正在加载写真图库同步进度...</div>`;
      return;
    }
    const evCnt = (d.by_source && d.by_source.everia) || 0;
    const ppCnt = (d.by_source && d.by_source.pornpics) || 0;
    const cursors = d.cursors || [];
    const jobs = d.jobs || [];
    const paused = Boolean(d.paused);
    const doneStreams = cursors.filter((c) => c.status === "done").length;

    pane.innerHTML = `
      <div class="sgtc-kpis">
        <div class="sgtc-kpi">
          <div class="sgtc-kpi-lbl">已同步图库总数</div>
          <div class="sgtc-kpi-val">${esc(d.indexed_count || 0)}</div>
        </div>
        <div class="sgtc-kpi">
          <div class="sgtc-kpi-lbl">Everia 亚洲写真</div>
          <div class="sgtc-kpi-val">${esc(evCnt)}</div>
        </div>
        <div class="sgtc-kpi">
          <div class="sgtc-kpi-lbl">PornPics 欧美厂牌</div>
          <div class="sgtc-kpi-val">${esc(ppCnt)}</div>
        </div>
        <div class="sgtc-kpi">
          <div class="sgtc-kpi-lbl">已下载入库</div>
          <div class="sgtc-kpi-val">${esc(d.downloaded_count || 0)}</div>
        </div>
      </div>

      <div class="sgtc-bar">
        <span class="sgtc-pill ${paused ? "paused" : ""}">${paused ? "⏸ 爬虫已暂停" : "● 后台全量同步运行中"}</span>
        <span style="font-size:12px;color:#94a9be;margin-right:auto;">
          15 条赛道轮询 · 已完成 ${doneStreams}/${cursors.length || 15} 条 · 封面 302 客户端直连 · 零本地封面占盘
        </span>
        <button type="button" class="sgtc-btn" id="sgtc-toggle-btn">${paused ? "▶ 恢复同步" : "⏸ 暂停同步"}</button>
        <button type="button" class="sgtc-btn primary" id="sgtc-refresh-btn">🔄 立即刷新</button>
      </div>

      <div class="sgtc-sec-title">
        <span>各分类赛道全量同步进度（断点续传）</span>
        <span style="font-size:11.5px;color:#8fa3b8;">每 3 秒自动刷新</span>
      </div>
      <div class="sgtc-list">
        ${cursors
          .map((c) => {
            const totalP = c.total_pages || 1;
            const curP = c.status === "done" ? totalP : Math.max(0, (c.next_page || 1) - 1);
            const pct = Math.min(100, Math.round((curP / totalP) * 100));
            const stMap = { running: "抓取中", done: "已完成", error: "重试中", pending: "等待中" };
            return `
              <div class="sgtc-card">
                <div class="sgtc-card-top">
                  <span>${esc(c.label || c.cursor_key)}</span>
                  <span class="sgtc-st ${esc(c.status)}">${esc(stMap[c.status] || c.status)}</span>
                </div>
                <div class="sgtc-track"><div class="sgtc-fill" style="width:${pct}%"></div></div>
                <div class="sgtc-meta">
                  <span>第 ${curP} / ${totalP} 页 (${pct}%)</span>
                  <span>+${c.added_count || 0} 套 · ${esc((c.updated_at || "").slice(11, 19))}</span>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>

      ${
        jobs.length
          ? `
        <div class="sgtc-sec-title" style="margin-top:4px;">
          <span>按需下载入库（CBZ）</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:7px;">
          ${jobs
            .map(
              (j) => `
            <div class="sgtc-job-row">
              <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                <b>${esc(j.key)}</b> · <span style="color:#94a9be;">${esc(j.stage)}</span>
              </div>
              <div style="flex:none;display:flex;align-items:center;gap:8px;">
                <span class="sgtc-st ${j.status === "done" ? "done" : j.status === "failed" ? "error" : "running"}">${esc(j.status)}</span>
                ${j.stash_gallery_id ? `<a class="sgtc-btn" href="/galleries/${encodeURIComponent(String(j.stash_gallery_id))}" style="text-decoration:none;display:inline-flex;align-items:center;">查看 ↗</a>` : ""}
              </div>
            </div>`
            )
            .join("")}
        </div>`
          : ""
      }
    `;

    const refreshBtn = document.getElementById("sgtc-refresh-btn");
    if (refreshBtn) refreshBtn.onclick = refreshTcData;
    const toggleBtn = document.getElementById("sgtc-toggle-btn");
    if (toggleBtn) {
      toggleBtn.onclick = async () => {
        toggleBtn.disabled = true;
        try {
          await apiPost("/api/crawler/control", { action: paused ? "resume" : "pause" });
          await refreshTcData();
        } finally {
          toggleBtn.disabled = false;
        }
      };
    }
  }

  /* === 4B. ADMIN VIEWER USERS MANAGEMENT TAB (Admin Gateway Only) === */
  async function vuApi(path, method = "GET", body = null) {
    const opts = { method, credentials: "same-origin" };
    if (body !== null) {
      opts.headers = { "Content-Type": "application/json" };
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(VIEWER_ADMIN_API + path, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    return data;
  }

  async function refreshVuData() {
    try {
      const data = await vuApi("/api/users");
      state.vuSupported = true;
      state.vuData = data;
      const badge = document.querySelector(`#${VU_NAV_ID} .s115-wb-nav-badge`);
      if (badge) {
        badge.textContent = String(data.total || 0);
        badge.hidden = false;
      }
      if (state.vuActive) renderVuPane();
    } catch (_) {
      if (state.vuSupported === null) state.vuSupported = false;
    }
  }

  function genRandomPass() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
    let out = "";
    const arr = new Uint32Array(12);
    crypto.getRandomValues(arr);
    for (let i = 0; i < arr.length; i++) out += chars[arr[i] % chars.length];
    return out;
  }

  function ensureVuShell(pane) {
    if (pane.dataset.vuInit === "1") return;
    pane.dataset.vuInit = "1";
    pane.innerHTML = `
      <div id="sgvu-msg-wrap" style="display:none;"></div>
      <div class="sgvu-form">
        <input id="sgvu-new-u" class="sgvu-input" autocomplete="off" placeholder="用户名（字母/数字）" />
        <input id="sgvu-new-n" class="sgvu-input" autocomplete="off" placeholder="显示昵称（可选）" />
        <input id="sgvu-new-p" class="sgvu-input" autocomplete="off" placeholder="初始密码（至少4位）" />
        <input id="sgvu-new-note" class="sgvu-input" autocomplete="off" placeholder="备注（可选）" />
        <div style="display:inline-flex;gap:6px;align-items:center;flex:none;">
          <button type="button" class="sgtc-btn" id="sgvu-rand-pw">🎲 随机密码</button>
          <button type="button" class="sgtc-btn primary" id="sgvu-create-btn">➕ 创建访客</button>
        </div>
      </div>
      <div style="font-size:12px;color:#94a9be;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:0 2px;">
        <span id="sgvu-summary-text">正在加载只读访客账号列表...</span>
        <button type="button" class="sgtc-btn" id="sgvu-refresh-btn">🔄 刷新</button>
      </div>
      <div id="sgvu-list-wrap" style="display:flex;flex-direction:column;gap:8px;"></div>
    `;

    document.getElementById("sgvu-refresh-btn").onclick = refreshVuData;
    document.getElementById("sgvu-rand-pw").onclick = () => {
      const inp = document.getElementById("sgvu-new-p");
      if (inp) inp.value = genRandomPass();
    };
    document.getElementById("sgvu-create-btn").onclick = async () => {
      const uEl = document.getElementById("sgvu-new-u");
      const nEl = document.getElementById("sgvu-new-n");
      const pEl = document.getElementById("sgvu-new-p");
      const noteEl = document.getElementById("sgvu-new-note");
      const username = (uEl.value || "").trim();
      const display_name = (nEl.value || "").trim();
      const password = pEl.value || "";
      const note = (noteEl.value || "").trim();
      if (!username || !password) {
        state.vuMsg = "请填写用户名和密码";
        renderVuPane();
        return;
      }
      try {
        await vuApi("/api/users", "POST", { username, display_name, password, note });
        uEl.value = "";
        nEl.value = "";
        pEl.value = "";
        noteEl.value = "";
        state.vuMsg = `已创建只读访客账号「${username}」（密码：${password}，请及时复制保存）`;
        await refreshVuData();
      } catch (e) {
        state.vuMsg = "创建失败：" + e.message;
        renderVuPane();
      }
    };
  }

  function renderVuPane() {
    const pane = document.getElementById(VU_PANE_ID);
    if (!pane) return;
    ensureVuShell(pane);

    const msgWrap = document.getElementById("sgvu-msg-wrap");
    if (msgWrap) {
      if (state.vuMsg) {
        msgWrap.style.display = "";
        msgWrap.innerHTML = `<div class="sgvu-msg">${esc(state.vuMsg)}</div>`;
      } else {
        msgWrap.style.display = "none";
        msgWrap.innerHTML = "";
      }
    }

    const d = state.vuData;
    const sumEl = document.getElementById("sgvu-summary-text");
    const listWrap = document.getElementById("sgvu-list-wrap");
    if (!d) {
      if (sumEl) sumEl.textContent = "正在加载只读访客账号列表...";
      return;
    }
    const users = d.users || [];
    if (sumEl) {
      sumEl.textContent = `只读访客账号共 ${users.length} 个（仅限浏览与在线观看，服务端硬拦截所有修改/下载/设置请求 · 访客网关端口 :${d.viewer_port || 10081}）`;
    }
    if (!listWrap) return;

    listWrap.innerHTML = users.length
      ? users
          .map(
            (u) => `
          <div class="sgvu-row">
            <div>
              <div style="font-weight:700;color:#f1f7ff;">
                ${esc(u.username)}
                ${u.display_name && u.display_name !== u.username ? `<span style="color:#94a9be;font-weight:500;">（${esc(u.display_name)}）</span>` : ""}
                <span style="margin-left:6px;font-size:11px;padding:1px 7px;border-radius:999px;background:${u.enabled ? "rgba(16,185,129,0.16)" : "rgba(239,68,68,0.16)"};color:${u.enabled ? "#6ee7b7" : "#fca5a5"};">${u.enabled ? "已启用" : "已停用"}</span>
              </div>
              <div style="font-size:11.5px;color:#8fa3b8;margin-top:3px;">
                在线会话: ${esc(u.active_sessions || 0)} · 累计登录: ${esc(u.login_count || 0)} 次
                ${u.last_login_at ? ` · 最近登录: ${esc(u.last_login_at)} (${esc(u.last_login_ip || "-")})` : " · 尚未登录"}
                ${u.note ? ` · 备注: ${esc(u.note)}` : ""}
              </div>
            </div>
            <div class="sgvu-acts">
              <button type="button" class="sgtc-btn" data-vu-act="toggle" data-id="${u.id}" data-en="${u.enabled ? 1 : 0}">${u.enabled ? "停用" : "启用"}</button>
              <button type="button" class="sgtc-btn" data-vu-act="passwd" data-id="${u.id}" data-u="${esc(u.username)}">改密码</button>
              <button type="button" class="sgtc-btn" data-vu-act="kick" data-id="${u.id}" data-u="${esc(u.username)}">踢下线</button>
              <button type="button" class="sgtc-btn danger" data-vu-act="del" data-id="${u.id}" data-u="${esc(u.username)}">删除</button>
            </div>
          </div>`
          )
          .join("")
      : `<div style="padding:26px;text-align:center;color:#8fa3b8;border:1px dashed rgba(126,178,230,0.2);border-radius:10px;">暂无访客账号，可在上方创建一个只读观影账号～</div>`;

    listWrap.querySelectorAll("[data-vu-act]").forEach((btn) => {
      btn.onclick = async () => {
        const act = btn.dataset.vuAct;
        const uid = btn.dataset.id;
        const uname = btn.dataset.u || "";
        try {
          if (act === "toggle") {
            const nextEn = btn.dataset.en !== "1";
            await vuApi(`/api/users/${uid}/update`, "POST", { enabled: nextEn });
            state.vuMsg = nextEn ? "已重新启用该账号" : "已停用该账号并强制下线";
          } else if (act === "passwd") {
            const npw = window.prompt(`请输入账号「${uname}」的新密码（至少 4 位，留空取消）：`, genRandomPass());
            if (!npw) return;
            await vuApi(`/api/users/${uid}/password`, "POST", { password: npw });
            state.vuMsg = `已重置账号「${uname}」密码为：${npw}（旧会话已自动失效）`;
          } else if (act === "kick") {
            const r = await vuApi(`/api/users/${uid}/kick`, "POST", {});
            state.vuMsg = `已踢下线账号「${uname}」（清除 ${r.revoked || 0} 个会话）`;
          } else if (act === "del") {
            if (!window.confirm(`确定永久删除只读访客账号「${uname}」吗？`)) return;
            await vuApi(`/api/users/${uid}`, "DELETE");
            state.vuMsg = `已删除账号「${uname}」`;
          }
          await refreshVuData();
        } catch (e) {
          state.vuMsg = "操作失败：" + e.message;
          renderVuPane();
        }
      };
    });
  }

  function mountTaskCenterTab() {
    const modal = document.getElementById("stash-task-center-modal");
    if (!modal) return;
    const visible = isTaskCenterVisible();
    if (!visible && (state.tcActive || state.vuActive)) {
      deactivateTcPane();
    }
    const monSection = modal.querySelector(".s115-wb-nav-section");
    const body = modal.querySelector(".stash-task-center-body");
    if (!monSection || !body) return;

    // Auto-deactivate if a native workbench nav item becomes active programmatically
    if (state.tcActive || state.vuActive) {
      const otherActive = Array.from(modal.querySelectorAll(".s115-wb-nav-item.active")).some(
        (b) => b.id !== TC_NAV_ID && b.id !== VU_NAV_ID
      );
      if (otherActive) deactivateTcPane();
    }

    // Bind native nav clicks & workbench search input to cleanly exit our custom tabs
    modal.querySelectorAll(".s115-wb-nav-item").forEach((btn) => {
      if (btn.id === TC_NAV_ID || btn.id === VU_NAV_ID || btn.dataset.sgTcBound) return;
      btn.dataset.sgTcBound = "1";
      btn.addEventListener("click", () => deactivateTcPane());
    });
    const wbSearch = modal.querySelector(".s115-wb-search-input");
    if (wbSearch && !wbSearch.dataset.sgSearchBound) {
      wbSearch.dataset.sgSearchBound = "1";
      wbSearch.addEventListener("input", () => deactivateTcPane());
      wbSearch.addEventListener("focus", () => {
        if (wbSearch.value) deactivateTcPane();
      });
    }

    if (!document.getElementById(TC_NAV_ID)) {
      const btn = document.createElement("button");
      btn.id = TC_NAV_ID;
      btn.type = "button";
      btn.className = "s115-wb-nav-item";
      btn.dataset.wbNav = "gallery-sync";
      btn.innerHTML = `
        <span style="width:15px;text-align:center;font-size:13px;">🖼️</span>
        <span class="s115-wb-nav-label">写真图库同步</span>
        <span class="s115-wb-nav-badge active" hidden>0</span>
      `;
      btn.onclick = () => {
        deactivateTcPane();
        modal.querySelectorAll(".s115-wb-nav-item.active").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.tcActive = true;
        modal.classList.add("sg-tc-active");
        const h3 = modal.querySelector(".s115-wb-head-titles h3");
        const sub = modal.querySelector(".s115-wb-head-sub");
        if (h3) h3.textContent = "写真图库同步监控";
        if (sub) sub.textContent = "Everia 亚洲写真 + PornPics 欧美厂牌 · 后台全量断点续传 & 按需下载";
        renderTcPane();
        refreshTcData();
        if (state.tcPoll) clearInterval(state.tcPoll);
        state.tcPoll = setInterval(() => {
          if (!state.tcActive || !isTaskCenterVisible()) {
            clearInterval(state.tcPoll);
            state.tcPoll = null;
            return;
          }
          refreshTcData();
        }, 3000);
      };
      monSection.appendChild(btn);
    }

    if (!document.getElementById(TC_PANE_ID)) {
      const pane = document.createElement("div");
      pane.id = TC_PANE_ID;
      body.appendChild(pane);
    }

    // Mount Admin Viewer Users tab only when Admin Viewer API is available
    if (visible && state.vuSupported === null) {
      refreshVuData();
    }
    if (state.vuSupported && !document.getElementById(VU_NAV_ID)) {
      const vbtn = document.createElement("button");
      vbtn.id = VU_NAV_ID;
      vbtn.type = "button";
      vbtn.className = "s115-wb-nav-item";
      vbtn.dataset.wbNav = "viewer-users";
      vbtn.innerHTML = `
        <span style="width:15px;text-align:center;font-size:13px;">👥</span>
        <span class="s115-wb-nav-label">访客账号管理</span>
        <span class="s115-wb-nav-badge" hidden>0</span>
      `;
      vbtn.onclick = () => {
        deactivateTcPane();
        modal.querySelectorAll(".s115-wb-nav-item.active").forEach((b) => b.classList.remove("active"));
        vbtn.classList.add("active");
        state.vuActive = true;
        state.vuMsg = "";
        modal.classList.add("sg-vu-active");
        const h3 = modal.querySelector(".s115-wb-head-titles h3");
        const sub = modal.querySelector(".s115-wb-head-sub");
        if (h3) h3.textContent = "外网只读访客账号管理";
        if (sub) sub.textContent = "分域名只读观影入口 · 随时创建/停用/改密/踢下线（零写权限）";
        renderVuPane();
        refreshVuData();
      };
      monSection.appendChild(vbtn);
    }
    if (state.vuSupported && !document.getElementById(VU_PANE_ID)) {
      const vpane = document.createElement("div");
      vpane.id = VU_PANE_ID;
      body.appendChild(vpane);
    }

    // Periodically refresh sidebar badge count whenever Task Center is open
    if (visible && Date.now() - state.tcBadgeTs > 8000) {
      state.tcBadgeTs = Date.now();
      refreshTcData();
      if (state.vuSupported) refreshVuData();
    }
  }

  let moTimer = null;
  function scheduleUiSync() {
    if (moTimer) return;
    moTimer = setTimeout(() => {
      moTimer = null;
      mountGalleryCategoryBoards();
      mountScenesSyncButton();
      ensureInlinePanelMounted();
      mountTaskCenterTab();
    }, 120);
  }

  function tick() {
    injectStyle();
    mountGalleryCategoryBoards();
    mountScenesSyncButton();
    syncInlineGalleryViewer();
    mountTaskCenterTab();
  }

  const _push = history.pushState;
  history.pushState = function () {
    const r = _push.apply(this, arguments);
    setTimeout(tick, 120);
    return r;
  };
  window.addEventListener("popstate", () => setTimeout(tick, 120));
  new MutationObserver(() => {
    scheduleUiSync();
  }).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(tick, 1500);
  tick();
})();
