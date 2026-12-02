// Desktop app bridge (pywebview + SMTC) & Setup Wizard
function normalizeTrackField(val) {
  return String(val || "").trim().toLowerCase();
}

function isSameTrackAsActive(title, artist) {
  const t1 = normalizeTrackField(livePlayerState.title);
  const t2 = normalizeTrackField(title);
  if (!t1 || !t2 || t1 !== t2) return false;
  const a1 = normalizeTrackField(livePlayerState.artist);
  const a2 = normalizeTrackField(artist);
  if (!a1 || !a2) return true;
  return a1 === a2 || a1.includes(a2) || a2.includes(a1);
}

function syncDesktopIdleState() {
  if (!wallpaperContainer) return;
  if (!isDesktopApp) {
    wallpaperContainer.classList.remove("is-media-idle");
    return;
  }
  const isActivelyPlaying = Boolean(livePlayerState.isLiveSynced && livePlayerState.isPlaying);
  wallpaperContainer.classList.toggle("is-media-idle", !isActivelyPlaying);
  syncLockscreenState();

  const titleEl = document.getElementById("track-title");
  const artistEl = document.getElementById("track-artist");
  const artEl = document.getElementById("track-art");

  if (!isActivelyPlaying) {
    const statusDot = document.getElementById("track-status-dot");
    const statusText = document.getElementById("track-status-text");
    if (statusDot) statusDot.className = "track-status-dot is-paused";
    if (statusText) statusText.textContent = "Idle";
    if (titleEl) titleEl.textContent = "Nothing is playing";
    if (artistEl) artistEl.textContent = "Play music in any app";
    if (artEl && DEFAULT_TRACK_ART_SVG) artEl.src = DEFAULT_TRACK_ART_SVG;
    if (trackProgressFillEl) trackProgressFillEl.style.width = "0%";
  } else {
    if (titleEl && livePlayerState.title) titleEl.textContent = livePlayerState.title;
    if (artistEl && livePlayerState.artist) artistEl.textContent = livePlayerState.artist;
    if (artEl && livePlayerState.artworkUrl) artEl.src = livePlayerState.artworkUrl;
  }
}

function syncMediaKindUI() {
  const tagBtn = document.getElementById("track-media-kind");
  const badgeEl = document.getElementById("badge-detected-media-kind");
  const hasLiveMedia = livePlayerState.source === "smtc";
  const curSig = (livePlayerState.title && hasLiveMedia)
    ? `${livePlayerState.title}:::${livePlayerState.artist || "Unknown Artist"}`
    : "";
  const overrideVal = curSig ? mediaKindOverrides.get(curSig) : undefined;
  const effectiveKind = livePlayerState.mediaKind === "video" ? "video" : "song";
  const detectedKind = livePlayerState.detectedMediaKind === "video" ? "video" : "song";

  if (tagBtn) {
    const cardIsIdle = isDesktopApp && !(livePlayerState.isLiveSynced && livePlayerState.isPlaying);
    if (!hasLiveMedia || !livePlayerState.title || cardIsIdle) {
      tagBtn.classList.add("is-hidden");
    } else {
      tagBtn.classList.remove("is-hidden", "is-song", "is-video");
      tagBtn.classList.add(effectiveKind === "video" ? "is-video" : "is-song");
      tagBtn.textContent = effectiveKind === "video" ? "Video" : "Song";
      tagBtn.title = effectiveKind === "video"
        ? "Detected Video (click to treat as Song and fetch lyrics)"
        : "Detected Song (click to mark as Normal Video)";
    }
  }

  if (badgeEl) {
    if (!hasLiveMedia || !livePlayerState.title) {
      badgeEl.textContent = "Auto";
    } else if (overrideVal) {
      badgeEl.textContent = `${overrideVal === "video" ? "Video" : "Song"} (Manual)`;
    } else {
      badgeEl.textContent = `${detectedKind === "video" ? "Video" : "Song"} (Auto)`;
    }
  }

  setBtnGroupActive("group-media-kind-override", "mkind", overrideVal || "auto");

  if (wallpaperContainer) {
    const hideForVideo = Boolean(hasLiveMedia && effectiveKind === "video" && (settings.videoBehavior || "hide") === "hide");
    wallpaperContainer.classList.toggle("is-video-hidden", hideForVideo);
  }
}

function updateTrackCardStatus() {
  const statusDot = document.getElementById("track-status-dot");
  const statusText = document.getElementById("track-status-text");
  const apiDot = document.getElementById("api-status-dot");
  const apiLabel = document.getElementById("api-status-label");
  const isVideo = livePlayerState.mediaKind === "video";
  const playing = livePlayerState.isPlaying;

  if (livePlayerState.source === "cider") {
    statusDot.className = "track-status-dot" + (playing ? "" : " is-paused");
    statusText.textContent = playing ? "Playing in Cider" : "Paused in Cider";
    apiDot.className = "track-status-dot";
    apiLabel.textContent = `Cider · Song · ${playing ? "Playing" : "Paused"}`;
  } else if (livePlayerState.source === "smtc") {
    const appLabel = formatSmtcSourceName(livePlayerState.sourceApp);
    if (isVideo) {
      const cls = "track-status-dot " + (playing ? "is-video" : "is-paused");
      statusDot.className = cls;
      statusText.textContent = playing ? `Watching Video · ${appLabel}` : `Paused Video · ${appLabel}`;
      apiDot.className = cls;
      apiLabel.textContent = `${appLabel} · Video · ${playing ? "Playing" : "Paused"}`;
    } else {
      const cls = "track-status-dot" + (playing ? "" : " is-paused");
      statusDot.className = cls;
      statusText.textContent = playing ? `Playing in ${appLabel}` : `Paused in ${appLabel}`;
      apiDot.className = cls;
      apiLabel.textContent = `${appLabel} · Song · ${playing ? "Playing" : "Paused"}`;
    }
  } else if (livePlayerState.source === "manual") {
    statusDot.className = "track-status-dot" + (playing ? "" : " is-paused");
    statusText.textContent = playing ? "Manual Search" : "Paused (Search)";
    apiDot.className = "track-status-dot";
    apiLabel.textContent = `Search · ${playing ? "Playing" : "Paused"}`;
  } else if (isDesktopApp) {
    statusDot.className = "track-status-dot is-paused";
    statusText.textContent = "Idle";
    apiDot.className = "track-status-dot is-paused";
    apiLabel.textContent = "No media playing";
  } else {
    statusDot.className = "track-status-dot is-demo";
    statusText.textContent = "Demo";
    apiDot.className = "track-status-dot is-demo";
    apiLabel.textContent = "Demo mode · No player detected";
  }

  const audioInd = document.querySelector("#track-card .audio-indicator");
  if (audioInd) {
    const isPausedAudio = (livePlayerState.source === "demo" && !isDesktopApp) ? false : !playing;
    audioInd.classList.toggle("is-paused", isPausedAudio);
  }
  if (wallpaperContainer) {
    wallpaperContainer.classList.toggle("is-playback-paused", !playing && (isDesktopApp || livePlayerState.isLiveSynced));
  }

  syncDesktopIdleState();
  syncMediaKindUI();
  syncMiniPlayerMeta();
  syncInteractiveLinesUI();
  if (playing) scheduleRender();
}

window.onDesktopMediaUpdate = async function(data) {
  if (!data || typeof data !== "object") return;

  const rawTitle = typeof data.title === "string" ? data.title.trim() : "";
  const rawArtist = typeof data.artist === "string" ? data.artist.trim() : "";
  const statusLower = String(data.status || "").trim().toLowerCase();

  if (!rawTitle) {
    if (statusLower === "stopped" && livePlayerState.source === "smtc") {
      lyricsFetchSeq++;
      livePlayerState.source = "demo";
      livePlayerState.sourceApp = "";
      livePlayerState.detectedMediaKind = "song";
      livePlayerState.mediaKind = "song";
      livePlayerState.mediaKindReason = "";
      livePlayerState.playbackType = "unknown";
      livePlayerState.album = "";
      livePlayerState.isPlaying = false;
      livePlayerState.isLiveSynced = false;
      livePlayerState.liveLines = [];
      lastFetchedTrackSig = "";
      demoStartTime = performance.now();
      if (codePlane) codePlane.innerHTML = "";
      updateTrackCardStatus();
    }
    return;
  }

  // Prefer Cider when playing the same track with synced lyrics
  if (
    livePlayerState.source === "cider" &&
    livePlayerState.isPlaying &&
    livePlayerState.isLiveSynced &&
    livePlayerState.liveLines.length > 0 &&
    isSameTrackAsActive(rawTitle, rawArtist)
  ) {
    if (data.artworkDataUrl && typeof data.artworkDataUrl === "string" && !livePlayerState.artworkUrl) {
      applyResolvedArtwork(data.artworkDataUrl, true);
    }
    return;
  }

  const resolvedArtist = rawArtist || "Unknown Artist";
  const trackSig = `${rawTitle}:::${resolvedArtist}`;
  const nextSourceApp = typeof data.sourceApp === "string" ? data.sourceApp : "";
  const sourceAppChanged = nextSourceApp !== livePlayerState.sourceApp;
  const isTrackChange = trackSig !== lastFetchedTrackSig || livePlayerState.source !== "smtc";

  livePlayerState.source = "smtc";
  livePlayerState.sourceApp = nextSourceApp;
  livePlayerState.title = rawTitle;
  livePlayerState.artist = resolvedArtist;
  livePlayerState.album = typeof data.album === "string" ? data.album.trim() : "";
  livePlayerState.playbackType = typeof data.playbackType === "string" ? data.playbackType : "unknown";
  livePlayerState.isLiveSynced = true;
  livePlayerState.isPlaying = statusLower === "playing";

  if (sourceAppChanged || isTrackChange) loadSyncOffsetForPlayer(nextSourceApp);

  if (typeof data.durationSec === "number" && Number.isFinite(data.durationSec) && data.durationSec > 0) {
    livePlayerState.duration = data.durationSec;
  } else if (isTrackChange) {
    livePlayerState.duration = 0;
  }

  const classified = classifyMediaKind({
    title: rawTitle,
    artist: rawArtist,
    album: livePlayerState.album,
    sourceApp: nextSourceApp,
    durationSec: livePlayerState.duration,
    playbackType: livePlayerState.playbackType,
    backendMediaKind: typeof data.mediaKind === "string" ? data.mediaKind : "",
    backendReason: typeof data.mediaKindReason === "string" ? data.mediaKindReason : ""
  });
  const prevEffectiveKind = livePlayerState.mediaKind;
  livePlayerState.detectedMediaKind = classified.kind;
  livePlayerState.mediaKindReason = classified.reason;
  livePlayerState.mediaKind = mediaKindOverrides.get(trackSig) || classified.kind;
  const mediaKindChanged = !isTrackChange && livePlayerState.mediaKind !== prevEffectiveKind;

  if (data.artworkDataUrl && typeof data.artworkDataUrl === "string") {
    const cachedHiRes = highResArtworkCache.get(trackSig) || "";
    const nextArt = (cachedHiRes && data.artworkDataUrl.startsWith("data:")) ? cachedHiRes : upgradeArtworkUrlIfPossible(data.artworkDataUrl);
    const changed = nextArt !== livePlayerState.artworkUrl;
    livePlayerState.artworkUrl = nextArt;
    const artEl = document.getElementById("track-art");
    if (artEl && artEl.src !== nextArt) artEl.src = nextArt;
    if (changed) {
      extractArtworkTheme(nextArt);
      applyCustomBackground();
    }
    if (isTrackChange && nextArt.startsWith("data:")) {
      maybeUpgradeHighResArtwork(rawTitle, resolvedArtist, trackSig, nextArt);
    }
  } else if (isTrackChange) {
    clearTrackArtworkAndTheme();
    if (livePlayerState.mediaKind === "song") {
      maybeUpgradeHighResArtwork(rawTitle, resolvedArtist, trackSig, "");
    }
  }

  const titleEl = document.getElementById("track-title");
  const artistEl = document.getElementById("track-artist");
  if (titleEl) titleEl.textContent = livePlayerState.title;
  if (artistEl) artistEl.textContent = livePlayerState.artist;
  updateTrackCardStatus();

  if (isTrackChange || mediaKindChanged) {
    lastFetchedTrackSig = trackSig;
    if (typeof data.positionSec === "number" && Number.isFinite(data.positionSec)) {
      livePlayerState._lastRawAudioTime = data.positionSec;
      livePlayerState.currentTime = data.positionSec;
    } else if (isTrackChange) {
      livePlayerState._lastRawAudioTime = null;
      livePlayerState.currentTime = 0;
    }
    if (isTrackChange) {
      livePlayerState.liveLines = [];
      cachedLineRefs = [];
      lastRenderActiveLineIdx = -1;
      lastRenderActiveWordIdx = -2;
      if (codePlane) codePlane.innerHTML = "";
      clearKineticStage();
      cachedRowMetrics = [];
      syncInteractiveLinesUI();
      resetTrackCameraState(true);
    }
    await renderMediaContentForKind(trackSig, true);
  } else if (typeof data.positionSec === "number" && Number.isFinite(data.positionSec)) {
    syncCiderClockSample(data.positionSec);
  }
  scheduleRender();
};

function syncMiniPlayerMeta() {
  const miniTitle = document.getElementById("mini-track-title");
  const miniArtist = document.getElementById("mini-track-artist");
  const miniArt = document.getElementById("mini-track-art");
  const miniPlayPause = document.getElementById("mini-play-pause");
  const miniKindBtn = document.getElementById("mini-media-kind");
  const hasLiveMedia = livePlayerState.source === "smtc" || livePlayerState.source === "cider";
  const idleDesktop = isDesktopApp && !(livePlayerState.isLiveSynced && livePlayerState.isPlaying);

  if (miniTitle) {
    miniTitle.textContent = (!idleDesktop && livePlayerState.title)
      ? livePlayerState.title
      : (hasLiveMedia ? "Nothing playing" : "IDE Lyrics Studio");
  }
  if (miniArtist) {
    if (!idleDesktop && livePlayerState.artist) {
      const appName = formatSmtcSourceName(livePlayerState.sourceApp);
      miniArtist.textContent = (livePlayerState.mediaKind === "video" && hasLiveMedia)
        ? `${livePlayerState.artist} · Video (${appName})`
        : livePlayerState.artist;
    } else {
      miniArtist.textContent = "Hover to move or control playback";
    }
  }
  if (miniArt) {
    miniArt.src = (!idleDesktop && livePlayerState.artworkUrl) ? livePlayerState.artworkUrl : DEFAULT_TRACK_ART_SVG;
  }
  if (miniPlayPause) {
    miniPlayPause.textContent = livePlayerState.isPlaying ? "⏸" : "▶";
    miniPlayPause.title = livePlayerState.isPlaying ? "Pause" : "Play";
  }
  if (miniKindBtn) {
    if (idleDesktop || livePlayerState.source !== "smtc" || !livePlayerState.title) {
      miniKindBtn.classList.add("is-hidden");
    } else {
      const isVideo = livePlayerState.mediaKind === "video";
      miniKindBtn.classList.remove("is-hidden", "is-song", "is-video");
      miniKindBtn.classList.add(isVideo ? "is-video" : "is-song");
      miniKindBtn.textContent = isVideo ? "Video" : "Song";
    }
  }
}

const VALID_SETTINGS_SCOPES = ["app", "wallpaper", "overlay", "all"];
const SCOPE_DESCS = {
  app: "Window layout, backdrop & shared settings",
  wallpaper: "Wallpaper power auto-yield & shared settings",
  overlay: "Mini Overlay card, bar, ghost & opacity controls",
  all: "Every setting across all display modes"
};
const SCOPE_SWITCH_LABELS = {
  app: "Switch to Window",
  wallpaper: "Switch to Wallpaper",
  overlay: "Switch to Mini Overlay"
};

let activeSettingsScope = currentDesktopMode || "app";
let currentOverlayOnTop = true;
let currentOverlayGhost = false;
let currentOverlayOpacity = 1.0;
let currentAutoYieldMode = "auto";

function updateSettingsScopeBanner() {
  const activeDesktop = isDesktopApp || Boolean(window.pywebview);
  const descEl = document.getElementById("settings-scope-desc");
  const livePill = document.getElementById("settings-scope-live-pill");
  const switchBtn = document.getElementById("btn-scope-activate-mode");
  if (descEl) descEl.textContent = SCOPE_DESCS[activeSettingsScope] || SCOPE_DESCS.app;
  const isCurrent = activeDesktop && activeSettingsScope === currentDesktopMode;
  const canSwitch = activeDesktop && activeSettingsScope !== "all" && activeSettingsScope !== currentDesktopMode;
  if (livePill) livePill.style.display = isCurrent ? "" : "none";
  if (switchBtn) {
    switchBtn.style.display = canSwitch ? "" : "none";
    if (canSwitch) switchBtn.textContent = SCOPE_SWITCH_LABELS[activeSettingsScope] || "Switch";
  }
}

function setSettingsScope(scope) {
  const fallback = ["app", "wallpaper", "overlay"].includes(currentDesktopMode) ? currentDesktopMode : "app";
  const normalized = VALID_SETTINGS_SCOPES.includes(scope) ? scope : fallback;
  activeSettingsScope = normalized;
  if (drawer) {
    drawer.dataset.activeScope = normalized;
    drawer.querySelectorAll("[data-scope]").forEach((el) => {
      const tokens = String(el.dataset.scope || "").trim().split(/\s+/).filter(Boolean);
      const visible = normalized === "all" || tokens.includes("all") || tokens.includes(normalized);
      el.classList.toggle("is-scope-hidden", !visible);
    });
  }
  document.querySelectorAll("#settings-scope-bar .scope-pill").forEach((btn) => {
    const active = btn.dataset.settingsScope === normalized;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });
  updateSettingsScopeBanner();
}

function applyDesktopAppModeUI(mode, opts = {}) {
  const normalized = ["app", "wallpaper", "overlay"].includes(mode) ? mode : "app";
  currentDesktopMode = normalized;
  setBtnGroupActive("group-desktop-app-mode", "appmode", normalized);
  if (wallpaperContainer) {
    wallpaperContainer.classList.toggle("is-mini-overlay", normalized === "overlay");
  }
  document.documentElement.classList.toggle("is-desktop-overlay", normalized === "overlay");
  document.body.classList.toggle("is-desktop-overlay", normalized === "overlay");
  document.body.classList.toggle("is-desktop-app-mode", normalized === "app");
  document.body.classList.toggle("is-desktop-wallpaper-mode", normalized === "wallpaper");

  if (normalized === "wallpaper" || normalized === "overlay") {
    if (drawer && !opts.preserveOpen) drawer.classList.remove("is-open");
    if (gearBtn) gearBtn.style.display = "none";
  } else if (gearBtn) {
    gearBtn.style.display = "";
  }

  if (drawer && drawer.classList.contains("is-open")) updateSettingsScopeBanner();
  else setSettingsScope(normalized);

  applyVisibilityAndStyleClasses();
  syncMiniPlayerMeta();
  updateDragCursors();
  updateCachedLayoutMetrics();
  requestAnimationFrame(() => applyNormalizedPositions());
}

function syncOverlaySideUI(side) {
  const normalized = (side === "left" || side === "center") ? side : "right";
  if (wallpaperContainer) wallpaperContainer.setAttribute("data-overlay-side", normalized);
  setBtnGroupActive("group-overlay-side", "ovside", normalized);
  document.getElementById("mini-snap-left")?.classList.toggle("is-active", normalized === "left");
  document.getElementById("mini-snap-center")?.classList.toggle("is-active", normalized === "center");
  document.getElementById("mini-snap-right")?.classList.toggle("is-active", normalized === "right");
}

function syncOverlayLayerUI(onTop) {
  currentOverlayOnTop = Boolean(onTop);
  setBtnGroupActive("group-overlay-layer", "ovlayer", currentOverlayOnTop ? "top" : "bottom");
  const layerBtn = document.getElementById("mini-toggle-layer");
  if (layerBtn) {
    layerBtn.classList.toggle("is-active", currentOverlayOnTop);
    layerBtn.textContent = currentOverlayOnTop ? "📌 Top" : "🖼 Desktop";
    layerBtn.title = currentOverlayOnTop
      ? "Pinned above all windows (click to sit over wallpaper only)"
      : "Sitting over your wallpaper (click to pin above windows)";
  }
}

function syncOverlayGhostUI(enabled) {
  currentOverlayGhost = Boolean(enabled);
  document.body.classList.toggle("is-overlay-ghost", currentOverlayGhost);
  setBtnGroupActive("group-overlay-ghost", "ovghost", currentOverlayGhost ? "on" : "off");
}

function syncOverlayOpacityUI(opacity) {
  const parsed = Number(opacity);
  if (Number.isFinite(parsed) && parsed > 0) currentOverlayOpacity = parsed;
  let bestBtn = null;
  let bestDiff = Infinity;
  document.querySelectorAll("#group-overlay-opacity .drawer-btn").forEach((b) => {
    const diff = Math.abs(Number(b.dataset.ovopacity) - currentOverlayOpacity);
    if (diff < bestDiff) { bestDiff = diff; bestBtn = b; }
    b.classList.remove("is-active");
  });
  if (bestBtn && bestDiff <= 0.12) bestBtn.classList.add("is-active");
}

function syncAutoYieldUI(mode) {
  const normalized = ["auto", "maximized", "focused", "battery_only", "off"].includes(mode) ? mode : "auto";
  currentAutoYieldMode = normalized;
  setBtnGroupActive("group-auto-yield-mode", "yield", normalized);
}

window.onOverlaySideChanged = (side) => syncOverlaySideUI(side);
window.onOverlayLayerChanged = (onTop) => syncOverlayLayerUI(onTop);
window.onDesktopModeChanged = (mode) => applyDesktopAppModeUI(mode);
window.onOverlayGhostChanged = (enabled) => syncOverlayGhostUI(enabled);
window.onOverlayOpacityChanged = (opacity) => syncOverlayOpacityUI(opacity);

window.openSettingsDrawer = function(preferredScope) {
  if (isDesktopApp && currentDesktopMode !== "app") {
    applyDesktopAppModeUI("app", { preserveOpen: true });
  }
  if (drawer) drawer.classList.add("is-open");
  if (gearBtn && (!isDesktopApp || currentDesktopMode === "app")) {
    gearBtn.style.display = "";
  }
  recordingActionKey = null;
  renderKeybindsUI();
  setSettingsScope(preferredScope || currentDesktopMode || "app");
  syncDesktopAppModeUI({ preserveOpen: true });
};

window.onDesktopPowerStateChanged = function(state) {
  isDesktopYieldPaused = Boolean(state && state.paused);
  if (state && state.mode) syncAutoYieldUI(state.mode);
  if (isDesktopYieldPaused) {
    pauseRender();
  } else {
    updateClock(true);
    scheduleRender();
  }
};

async function syncDesktopAppModeUI(opts = {}) {
  const row = document.getElementById("row-desktop-app-mode");
  const yieldRow = document.getElementById("row-auto-yield-mode");
  const titleEl = document.getElementById("drawer-title");
  const activeDesktop = isDesktopApp || Boolean(window.pywebview);
  if (row) row.style.display = activeDesktop ? "" : "none";
  if (yieldRow) yieldRow.style.display = activeDesktop ? "" : "none";
  if (titleEl) titleEl.textContent = activeDesktop ? "IDE Lyrics" : "Wallpaper Controls";
  updateSettingsScopeBanner();
  if (!activeDesktop) return;

  try {
    const api = window.pywebview?.api;
    if (!api) return;
    const res = await api.get_mode?.();
    const mode = typeof res === "string" ? res : (res && typeof res.mode === "string" ? res.mode : "");
    if (mode) applyDesktopAppModeUI(mode, opts);
    const side = await api.get_overlay_side?.();
    if (typeof side === "string") syncOverlaySideUI(side);
    const onTop = await api.get_overlay_on_top?.();
    if (typeof onTop === "boolean") syncOverlayLayerUI(onTop);
    const ghost = await api.get_overlay_click_through?.();
    if (typeof ghost === "boolean") syncOverlayGhostUI(ghost);
    const opacity = await api.get_overlay_opacity?.();
    if (typeof opacity === "number") syncOverlayOpacityUI(opacity);
    const yieldMode = await api.get_auto_yield_mode?.();
    if (typeof yieldMode === "string") syncAutoYieldUI(yieldMode);
  } catch (_) {}
}

function bindDesktopBridgeControls() {
  const switchDesktopMode = async (mode) => {
    applyDesktopAppModeUI(mode);
    try {
      const res = await window.pywebview?.api?.set_mode?.(mode);
      const confirmed = typeof res === "string" ? res : (res && typeof res.mode === "string" ? res.mode : "");
      if (confirmed) applyDesktopAppModeUI(confirmed);
    } catch (_) {}
  };

  document.getElementById("settings-scope-bar")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".scope-pill[data-settings-scope]");
    if (btn) setSettingsScope(btn.dataset.settingsScope);
  });

  document.getElementById("btn-scope-activate-mode")?.addEventListener("click", () => {
    if (["app", "wallpaper", "overlay"].includes(activeSettingsScope)) switchDesktopMode(activeSettingsScope);
  });

  bindBtnGroup("group-desktop-app-mode", "appmode", switchDesktopMode);

  bindBtnGroup("group-overlay-ghost", "ovghost", async (v) => {
    const wantGhost = v === "on";
    syncOverlayGhostUI(wantGhost);
    try { await window.pywebview?.api?.set_overlay_click_through?.(wantGhost); } catch (_) {}
  });

  bindBtnGroup("group-overlay-opacity", "ovopacity", async (v) => {
    const val = Number(v);
    if (!Number.isFinite(val)) return;
    syncOverlayOpacityUI(val);
    try { await window.pywebview?.api?.set_overlay_opacity?.(val); } catch (_) {}
  });

  bindBtnGroup("group-auto-yield-mode", "yield", async (mode) => {
    syncAutoYieldUI(mode);
    try { await window.pywebview?.api?.set_auto_yield_mode?.(mode); } catch (_) {}
  });

  bindBtnGroup("group-overlay-side", "ovside", async (side) => {
    syncOverlaySideUI(side);
    try { await window.pywebview?.api?.snap_overlay_side?.(side); } catch (_) {}
  });

  bindBtnGroup("group-overlay-layer", "ovlayer", async (layer) => {
    const wantTop = layer === "top";
    syncOverlayLayerUI(wantTop);
    try { await window.pywebview?.api?.set_overlay_on_top?.(wantTop); } catch (_) {}
  });

  // Mini overlay hover bar controls (all 14 elements live in markup/overlays.html before <script>)
  document.getElementById("mini-player-drag-area")?.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    try { window.pywebview?.api?.start_window_drag?.(); } catch (_) {}
  });
  document.getElementById("mini-prev")?.addEventListener("click", async () => {
    try { await window.pywebview?.api?.media_command?.("previous"); } catch (_) {}
  });
  document.getElementById("mini-play-pause")?.addEventListener("click", async () => {
    try { await window.pywebview?.api?.media_command?.("play_pause"); } catch (_) {}
  });
  document.getElementById("mini-next")?.addEventListener("click", async () => {
    try { await window.pywebview?.api?.media_command?.("next"); } catch (_) {}
  });
  for (const side of ["left", "center", "right"]) {
    document.getElementById(`mini-snap-${side}`)?.addEventListener("click", async () => {
      syncOverlaySideUI(side);
      try { await window.pywebview?.api?.snap_overlay_side?.(side); } catch (_) {}
    });
  }
  document.getElementById("mini-toggle-layer")?.addEventListener("click", async () => {
    const nextTop = !currentOverlayOnTop;
    syncOverlayLayerUI(nextTop);
    try { await window.pywebview?.api?.set_overlay_on_top?.(nextTop); } catch (_) {}
  });
  document.getElementById("mini-toggle-card")?.addEventListener("click", () => {
    setMiniShowTrackCard(!(settings.miniShowTrackCard !== false));
  });
  document.getElementById("mini-toggle-pure")?.addEventListener("click", () => {
    setMiniLyricsOnly(!settings.miniLyricsOnly);
    if (settings.miniLyricsOnly) {
      showHudToast("Lyrics-only Mini Overlay (press S or Tray to restore bar)", 2200);
    }
  });
  document.getElementById("mini-toggle-contrast")?.addEventListener("click", () => {
    const cur = settings.lyricContrast;
    const next = VALID_LYRIC_CONTRASTS[(VALID_LYRIC_CONTRASTS.indexOf(cur) + 1) % VALID_LYRIC_CONTRASTS.length];
    setLyricContrast(next);
    showHudToast(`Lyric Contrast: ${next.charAt(0).toUpperCase() + next.slice(1)}`, 1600);
  });
  document.getElementById("mini-media-kind")?.addEventListener("click", (e) => {
    e.stopPropagation();
    document.getElementById("track-media-kind")?.click();
  });
  document.getElementById("mini-open-app")?.addEventListener("click", () => switchDesktopMode("app"));
  document.getElementById("mini-open-settings")?.addEventListener("click", async () => {
    if (window.pywebview?.api?.open_settings) {
      try { await window.pywebview.api.open_settings(); } catch (_) {}
    }
    applyDesktopAppModeUI("app", { preserveOpen: true });
    window.openSettingsDrawer("overlay");
  });
}

// Setup & integrations wizard
let wizardSelectedMode = "wallpaper";
let wizardPendingFinishMode = "";
let wizardAutoCheckedOnce = false;

function syncWizardOptionCards() {
  [["wiz-opt-cider", "wiz-card-cider"], ["wiz-opt-spicetify", "wiz-card-spicetify"]].forEach(([chkId, cardId]) => {
    const chk = document.getElementById(chkId);
    const card = document.getElementById(cardId);
    if (chk && card) card.classList.toggle("is-checked", Boolean(chk.checked));
  });
}

function setWizardModeSelection(mode) {
  wizardSelectedMode = ["app", "wallpaper", "overlay"].includes(mode) ? mode : "wallpaper";
  document.querySelectorAll("#wiz-mode-group .wizard-mode-btn").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.wizMode === wizardSelectedMode);
  });
}

function setWizardPill(id, text, stateClass) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.className = "wiz-pill " + (stateClass || "is-muted");
}

function renderWizardResults(lines) {
  const box = document.getElementById("wiz-results");
  if (!box) return;
  box.innerHTML = "";
  if (!lines || !lines.length) {
    box.classList.remove("is-visible");
    return;
  }
  lines.forEach((item) => {
    const row = document.createElement("div");
    row.className = "wizard-result-item " + (item.ok ? "is-ok" : "is-err");
    const icon = document.createElement("span");
    icon.textContent = item.ok ? "✓" : "!";
    const txt = document.createElement("span");
    txt.textContent = item.text;
    row.appendChild(icon);
    row.appendChild(txt);
    box.appendChild(row);
  });
  box.classList.add("is-visible");
}

async function refreshSetupWizardState(preselectDetected) {
  const api = window.pywebview?.api;
  if (!api || typeof api.get_setup_state !== "function") return;
  try {
    const state = await api.get_setup_state();
    if (!state || typeof state !== "object") return;

    const verEl = document.getElementById("wiz-version-tag");
    if (verEl && state.version) verEl.textContent = "v" + state.version;
    if (state.mode && !wizardPendingFinishMode) {
      setWizardModeSelection(state.wizard_completed ? state.mode : "wallpaper");
    }
    const autoChk = document.getElementById("wiz-opt-autostart");
    if (autoChk && typeof state.autostart === "boolean") autoChk.checked = state.autostart;

    const integ = state.integrations || {};
    const cider = integ.cider || {};
    const sp = integ.spicetify || {};

    if (cider.installed) setWizardPill("wiz-pill-cider", "Installed", "is-ok");
    else if (cider.detected) setWizardPill("wiz-pill-cider", "Cider Detected", "is-detected");
    else setWizardPill("wiz-pill-cider", "Install Ready", "is-muted");
    const unCider = document.getElementById("wiz-uninstall-cider");
    if (unCider) unCider.style.display = cider.installed ? "" : "none";

    if (sp.installed) setWizardPill("wiz-pill-spicetify", "Installed", "is-ok");
    else if (sp.cli_found) setWizardPill("wiz-pill-spicetify", "Spicetify Detected", "is-detected");
    else if (sp.detected) setWizardPill("wiz-pill-spicetify", "Folder Detected", "is-detected");
    else setWizardPill("wiz-pill-spicetify", "CLI Optional", "is-muted");
    const unSp = document.getElementById("wiz-uninstall-spicetify");
    if (unSp) unSp.style.display = sp.installed ? "" : "none";

    if (preselectDetected) {
      const chkCider = document.getElementById("wiz-opt-cider");
      const chkSp = document.getElementById("wiz-opt-spicetify");
      if (chkCider) chkCider.checked = Boolean(cider.detected && !cider.installed);
      if (chkSp) chkSp.checked = Boolean(sp.cli_found && !sp.installed);
    }
    syncWizardOptionCards();
  } catch (_) {}
}

window.openSetupWizard = function() {
  const modal = document.getElementById("setup-wizard-modal");
  if (!modal || modal.classList.contains("is-open")) return;
  if (drawer) drawer.classList.remove("is-open");
  wizardPendingFinishMode = "";
  const applyBtn = document.getElementById("wiz-apply-btn");
  if (applyBtn) {
    applyBtn.disabled = false;
    applyBtn.textContent = "Apply Selected Setup";
  }
  renderWizardResults([]);
  modal.classList.add("is-open");
  refreshSetupWizardState(true);
};

window.closeSetupWizard = async function(markDone) {
  const modal = document.getElementById("setup-wizard-modal");
  if (modal) modal.classList.remove("is-open");
  wizardPendingFinishMode = "";
  if (markDone !== false) {
    try { await window.pywebview?.api?.mark_wizard_completed?.(); } catch (_) {}
  }
};

async function maybeAutoOpenSetupWizard() {
  if (wizardAutoCheckedOnce) return;
  const api = window.pywebview?.api;
  if (!api || typeof api.is_wizard_needed !== "function") return;
  wizardAutoCheckedOnce = true;
  try {
    if (await api.is_wizard_needed()) window.openSetupWizard();
  } catch (_) {}
}

function bindSetupWizardControls() {
  const resetApplyLabel = () => {
    wizardPendingFinishMode = "";
    const applyBtn = document.getElementById("wiz-apply-btn");
    if (applyBtn) applyBtn.textContent = "Apply Selected Setup";
  };

  document.getElementById("btn-open-setup-wizard")?.addEventListener("click", () => window.openSetupWizard());
  document.getElementById("wiz-close-btn")?.addEventListener("click", () => window.closeSetupWizard(true));
  document.getElementById("wiz-skip-btn")?.addEventListener("click", () => window.closeSetupWizard(true));
  document.getElementById("wiz-refresh-btn")?.addEventListener("click", () => refreshSetupWizardState(false));

  document.getElementById("wiz-mode-group")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn?.dataset.wizMode) return;
    setWizardModeSelection(btn.dataset.wizMode);
    resetApplyLabel();
  });

  ["wiz-opt-cider", "wiz-opt-spicetify"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", () => {
      syncWizardOptionCards();
      resetApplyLabel();
    });
  });

  document.getElementById("wiz-uninstall-cider")?.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      const res = await window.pywebview?.api?.uninstall_cider_plugin?.();
      renderWizardResults([{ ok: Boolean(res?.ok), text: res?.message || res?.error || "Cider uninstall finished." }]);
      refreshSetupWizardState(false);
    } catch (err) {
      renderWizardResults([{ ok: false, text: String(err) }]);
    }
  });

  document.getElementById("wiz-uninstall-spicetify")?.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      const res = await window.pywebview?.api?.uninstall_spicetify_extension?.();
      renderWizardResults([{ ok: Boolean(res?.ok), text: res?.message || res?.error || "Spicetify uninstall finished." }]);
      refreshSetupWizardState(false);
    } catch (err) {
      renderWizardResults([{ ok: false, text: String(err) }]);
    }
  });

  document.getElementById("wiz-apply-btn")?.addEventListener("click", async () => {
    const api = window.pywebview?.api;
    const applyBtn = document.getElementById("wiz-apply-btn");
    if (!api || typeof api.apply_wizard_setup !== "function") {
      window.closeSetupWizard(true);
      return;
    }

    if (wizardPendingFinishMode) {
      const targetMode = wizardPendingFinishMode;
      await window.closeSetupWizard(true);
      try {
        const modeRes = await api.set_mode(targetMode);
        const confirmed = typeof modeRes === "string" ? modeRes : (modeRes?.mode || targetMode);
        applyDesktopAppModeUI(confirmed);
      } catch (_) {}
      return;
    }

    const wantCider = Boolean(document.getElementById("wiz-opt-cider")?.checked);
    const wantSpicetify = Boolean(document.getElementById("wiz-opt-spicetify")?.checked);
    const wantAutostart = Boolean(document.getElementById("wiz-opt-autostart")?.checked);
    const hasIntegrations = wantCider || wantSpicetify;

    if (applyBtn) {
      applyBtn.disabled = true;
      applyBtn.textContent = hasIntegrations ? "Installing Selected..." : "Applying...";
    }

    try {
      const res = await api.apply_wizard_setup({
        mode: wizardSelectedMode,
        autostart: wantAutostart,
        install_cider: wantCider,
        install_spicetify: wantSpicetify,
        apply_mode_now: !hasIntegrations
      });

      const lines = [];
      const steps = res?.steps || {};
      if (steps.cider) lines.push({ ok: Boolean(steps.cider.ok), text: "Cider: " + (steps.cider.message || steps.cider.error || "Done") });
      if (steps.spicetify) lines.push({ ok: Boolean(steps.spicetify.ok), text: "Spicetify: " + (steps.spicetify.message || steps.spicetify.error || "Done") });

      if (!hasIntegrations) {
        await window.closeSetupWizard(true);
        applyDesktopAppModeUI(wizardSelectedMode);
        return;
      }

      renderWizardResults(lines);
      await refreshSetupWizardState(false);
      const modeLabels = { wallpaper: "Live Wallpaper", app: "App Window", overlay: "Mini Overlay" };
      wizardPendingFinishMode = wizardSelectedMode;
      if (applyBtn) {
        applyBtn.disabled = false;
        applyBtn.textContent = "Finish & Switch to " + (modeLabels[wizardSelectedMode] || "Studio");
      }
    } catch (err) {
      renderWizardResults([{ ok: false, text: "Setup failed: " + String(err) }]);
      if (applyBtn) {
        applyBtn.disabled = false;
        applyBtn.textContent = "Retry Setup";
      }
    }
  });
}

function initStudio() {
  renderKeybindsUI();
  bindDragInteractions();
  bindControls();
  bindDesktopBridgeControls();
  bindSetupWizardControls();
  initDrawerSearch();
  initCommandPalette();

  setActiveDrawerTab(lsGet("wp_drawer_tab", "look"));
  setSettingsScope(currentDesktopMode || "app");
  applyTheme(settings.theme);
  applyPositionStyles();
  applyActiveLineOnlyUI();
  applyLyricRevealModeUI();
  applyVerticalFlowModeUI();
  resizeCanvas();
  applyNormalizedPositions();
  updateDragCursors();
  syncDrawerControlsUI();
  syncDesktopAppModeUI();
  updateTrackCardStatus();
  updateClock(true);

  window.addEventListener("resize", () => {
    resizeCanvas();
    applyNormalizedPositions();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pauseRender();
    else {
      updateClock(true);
      scheduleRender();
    }
  });
  window.addEventListener("pywebviewready", () => {
    syncDesktopAppModeUI();
    maybeAutoOpenSetupWizard();
  });

  setInterval(updateClock, 1000);
  setInterval(pollCiderLiveState, 1500);
  setInterval(pollCiderTime, 160);
  pollCiderLiveState();
  scheduleRender();

  setTimeout(() => {
    const t = document.getElementById("desktop-toast");
    if (t) t.style.opacity = "0";
  }, 6000);
}

initStudio();
