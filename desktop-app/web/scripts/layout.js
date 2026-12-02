const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const LONG_MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];

let lastClockTimeStr = "";
let lastClockDateStr = "";
let cachedPlaneHeight = 0;
let cachedRowMetrics = [];

function applyPositionStyles() {
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty("--visualizer-offset-x", `${settings.visualizerOffsetX}px`);
  rootStyle.setProperty("--visualizer-offset-y", `${settings.visualizerOffsetY}px`);
  rootStyle.setProperty("--visualizer-scale", settings.visualizerScale);
  rootStyle.setProperty("--visualizer-font-size", `${settings.visualizerFontSize}px`);
  rootStyle.setProperty("--clock-offset-x", `${settings.clockOffsetX}px`);
  rootStyle.setProperty("--clock-offset-y", `${settings.clockOffsetY}px`);
  rootStyle.setProperty("--clock-size", `${settings.clockSize}px`);
  rootStyle.setProperty("--card-offset-x", `${settings.cardOffsetX}px`);
  rootStyle.setProperty("--card-offset-y", `${settings.cardOffsetY}px`);

  setSliderUI("slider-code-x", "badge-code-x", settings.visualizerOffsetX, (v) => `${Math.round(v)}px`);
  setSliderUI("slider-code-y", "badge-code-y", settings.visualizerOffsetY, (v) => `${Math.round(v)}px`);
  setSliderUI("slider-code-scale", "badge-code-scale", settings.visualizerScale, (v) => `${Number(v).toFixed(2)}x`);
  setSliderUI("slider-code-font", "badge-code-font", settings.visualizerFontSize, (v) => `${Math.round(v)}px`);
  setSliderUI("slider-clock-size", "badge-clock-size", settings.clockSize, (v) => `${Math.round(v)}px`);

  applySyncOffsetUI();
  if (clockHud) clockHud.style.display = settings.showClock ? "block" : "none";
}

function applySyncOffsetUI() {
  const val = Math.max(-3000, Math.min(3000, Number(settings.syncOffsetMs) || 0));
  setSliderUI("slider-sync-offset", "badge-sync-offset", val, (v) => `${v > 0 ? "+" : ""}${Math.round(v)}ms`);
  const label = document.getElementById("label-sync-offset");
  if (label) {
    const activeKey = getActivePlayerKey();
    label.textContent = activeKey && activeKey !== "Global" ? `Sync Offset (${activeKey})` : "Sync Offset";
  }
}

function applyVisibilityAndStyleClasses() {
  if (!wallpaperContainer) return;
  const ideOn = settings.ideMode !== false;
  const syntax = VALID_CODE_SYNTAX_STYLES.includes(settings.codeSyntaxStyle) ? settings.codeSyntaxStyle : "ide";
  const fontKey = VALID_FONT_FAMILIES.includes(settings.fontFamily) ? settings.fontFamily : "mono";
  const hasCustomFont = lsGet("wp_font_family") !== null && fontKey !== "mono";

  wallpaperContainer.classList.toggle("is-plain-lyrics", !ideOn);
  wallpaperContainer.setAttribute("data-code-syntax", syntax);
  wallpaperContainer.setAttribute("data-font", fontKey);
  wallpaperContainer.classList.toggle("has-custom-font", hasCustomFont);

  document.documentElement.style.setProperty(
    "--code-font",
    (hasCustomFont || ideOn) ? (FONT_FAMILY_MAP[fontKey] || FONT_FAMILY_MAP.mono) : FONT_FAMILY_MAP.sans
  );

  wallpaperContainer.classList.toggle("hide-track-card", settings.showTrackCard === false);
  wallpaperContainer.classList.toggle("hide-track-art", settings.showTrackArt === false);
  wallpaperContainer.classList.toggle("hide-track-progress", settings.showTrackProgress === false);
  wallpaperContainer.classList.toggle("hide-clock-date", settings.showClockDate === false);
  wallpaperContainer.classList.toggle("hide-waves", settings.showWaves === false);
  wallpaperContainer.classList.toggle("hide-hairline", settings.showProgressHairline === false);
  wallpaperContainer.classList.toggle("hide-line-numbers", settings.showLineNumbers === false);
  wallpaperContainer.classList.toggle("hide-hover-timestamps", settings.showHoverTimestamps === false);
  wallpaperContainer.classList.toggle("hide-vignette", settings.showVignette === false);
  wallpaperContainer.classList.toggle("hide-media-kind", settings.showMediaKindBadge === false);
  wallpaperContainer.classList.toggle("show-interlude-timer", Boolean(settings.showInterludeTimer));

  const layout = normalizeStageLayout(settings.stageLayout);
  settings.stageLayout = layout;
  settings.immersiveMode = layout === "immersive";
  wallpaperContainer.classList.toggle("is-immersive-mode", layout === "immersive");
  wallpaperContainer.classList.toggle("is-kinetic-mode", layout === "kinetic");
  wallpaperContainer.setAttribute("data-stage-layout", layout);
  wallpaperContainer.setAttribute("data-kinetic-mode", settings.kineticMode);
  wallpaperContainer.setAttribute("data-kinetic-speed", settings.kineticSpeed);
  wallpaperContainer.setAttribute("data-neon-border", settings.neonBorder);
  wallpaperContainer.setAttribute("data-neon-style", settings.neonBorderStyle);
  wallpaperContainer.setAttribute("data-neon-color-mode", settings.neonColorMode);
  wallpaperContainer.classList.toggle("has-beat-bounce", Boolean(settings.wordBeatBounce));
  wallpaperContainer.classList.toggle("has-ken-burns", settings.kenBurnsMotion !== false);

  const isPlaybackPaused = !livePlayerState.isPlaying && (isDesktopApp || livePlayerState.isLiveSynced);
  wallpaperContainer.classList.toggle("is-playback-paused", isPlaybackPaused);

  const dofVal = Math.max(0, Math.min(2, Number.isFinite(Number(settings.dofIntensity)) ? Number(settings.dofIntensity) : 1.0));
  const glowVal = Math.max(0.2, Math.min(2.5, Number.isFinite(Number(settings.glowIntensity)) ? Number(settings.glowIntensity) : 1.0));
  document.documentElement.style.setProperty("--ide-dof-mult", dofVal.toFixed(2));
  document.documentElement.style.setProperty("--ide-glow-mult", glowVal.toFixed(2));

  wallpaperContainer.classList.toggle("show-mini-track-card", settings.miniShowTrackCard !== false);
  wallpaperContainer.classList.toggle("is-mini-lyrics-only", Boolean(settings.miniLyricsOnly));
  wallpaperContainer.setAttribute("data-lyric-contrast", settings.lyricContrast);
  document.body.classList.toggle("is-mini-lyrics-only", Boolean(settings.miniLyricsOnly));

  if (clockHud) clockHud.style.display = settings.showClock ? "block" : "none";
  if (canvas) {
    const mode = settings.backdropMode;
    const hideCanvas = isSolidBackdrop(mode) || mode === "simple" || mode === "custom" || settings.showWaves === false || currentDesktopMode === "overlay";
    canvas.style.display = hideCanvas ? "none" : "";
  }
  syncWaveStyleUI();
  applyCustomBackground();
}

function applyActiveLineOnlyUI() {
  codePlane.classList.toggle("is-active-line-only", Boolean(settings.activeLineOnly));
  setBtnGroupActive("group-active-line-only", "activelive", settings.activeLineOnly ? "on" : "off");
}

function isCompactViewport() {
  return viewportW <= 768 || viewportH <= 520;
}

function isCinematicActive() {
  return settings.cinematicFx !== false && !isCompactViewport() && !isSolidBackdrop(settings.backdropMode);
}

function updateEditFrameMetrics() {
  if (!wallpaperContainer) return null;
  const ratioKey = settings.frameRatio;
  const ratio = EDIT_FRAME_RATIO_MAP[ratioKey];
  if (!ratio) {
    wallpaperContainer.style.removeProperty("--edit-frame-w");
    wallpaperContainer.style.removeProperty("--edit-frame-h");
    wallpaperContainer.style.removeProperty("--edit-plane-max-w");
    if (editFrameGuideLabel) editFrameGuideLabel.textContent = "";
    return null;
  }

  let frameW, frameH;
  if (viewportW / Math.max(1, viewportH) > ratio) {
    frameH = Math.round(viewportH * 0.94);
    frameW = Math.round(frameH * ratio);
  } else {
    frameW = Math.round(viewportW * 0.94);
    frameH = Math.round(frameW / ratio);
  }
  frameW = Math.min(Math.round(viewportW), Math.max(160, frameW));
  frameH = Math.min(Math.round(viewportH), Math.max(160, frameH));
  const planeMaxW = Math.max(200, Math.round(frameW * 0.88));

  wallpaperContainer.style.setProperty("--edit-frame-w", `${frameW}px`);
  wallpaperContainer.style.setProperty("--edit-frame-h", `${frameH}px`);
  wallpaperContainer.style.setProperty("--edit-plane-max-w", `${planeMaxW}px`);
  if (editFrameGuideLabel) editFrameGuideLabel.textContent = `${ratioKey} SAFE FRAME`;
  return { frameW, frameH, planeMaxW };
}

function applyEditStudioState() {
  const mode = settings.backdropMode;
  const ratio = settings.frameRatio;
  const solid = isSolidBackdrop(mode);
  const cleanOn = Boolean(settings.cleanFeed);
  const showGuide = settings.showFrameGuide !== false;
  const compact = isCompactViewport();
  const cinematicOn = isCinematicActive();

  if (wallpaperContainer) {
    wallpaperContainer.classList.toggle("is-compact", compact);
    wallpaperContainer.classList.toggle("is-clean-feed", cleanOn);
    wallpaperContainer.setAttribute("data-backdrop", mode);
    wallpaperContainer.classList.toggle("is-solid-backdrop", solid);
    wallpaperContainer.setAttribute("data-frame-ratio", ratio);
    wallpaperContainer.classList.toggle("has-frame-ratio", ratio !== "off");
    wallpaperContainer.classList.toggle("show-frame-guide", showGuide);
    wallpaperContainer.classList.toggle("is-cinematic-fx", cinematicOn);
    if (!cinematicOn) {
      if (lastCinematicBassStr !== "0") {
        wallpaperContainer.style.setProperty("--cinematic-bass", "0");
        lastCinematicBassStr = "0";
      }
      if (lastSongEnergyStr !== "0") {
        wallpaperContainer.style.setProperty("--song-energy", "0");
        lastSongEnergyStr = "0";
        rollingSongEnergy = 0;
      }
      if (wallpaperVignette && lastVignetteOpacityStr !== "") {
        wallpaperVignette.style.opacity = "";
        lastVignetteOpacityStr = "";
      }
    }
  }
  document.documentElement.setAttribute("data-backdrop", mode);
  document.documentElement.classList.toggle("is-solid-backdrop", solid);
  document.body.classList.toggle("is-clean-feed", cleanOn);

  if (canvas) {
    const hideCanvas = solid || mode === "simple" || mode === "custom" || settings.showWaves === false || currentDesktopMode === "overlay";
    canvas.style.display = hideCanvas ? "none" : "";
  }
  const customRow = document.getElementById("row-custom-bg-controls");
  if (customRow) customRow.style.display = mode === "custom" ? "" : "none";
  const artworkRow = document.getElementById("row-artwork-bg-controls");
  if (artworkRow) artworkRow.style.display = mode === "artwork" ? "" : "none";

  applyCustomBackground();
  syncWaveStyleUI();

  setBtnGroupActive("group-clean-feed", "cleanfeed", cleanOn ? "on" : "off");
  setBtnGroupActive("group-backdrop-mode", "backdrop", mode);
  setBtnGroupActive("group-frame-ratio", "frame", ratio);
  setBtnGroupActive("group-frame-guide", "guide", showGuide ? "on" : "off");
  setBtnGroupActive("group-cinematic-fx", "cinematic", settings.cinematicFx !== false ? "on" : "off");

  setRowDisabled("row-frame-guide", ratio === "off");
  setRowDisabled("row-cinematic-fx", solid);
  syncVibePresetUI();
  syncInteractiveLinesUI();
}

function setCleanFeed(val) {
  const next = Boolean(val);
  settings.cleanFeed = next;
  if (next && drawer) drawer.classList.remove("is-open");
  applyEditStudioState();
  updateDragCursors();
  updateCachedLayoutMetrics();
}

function setBackdropMode(val) {
  settings.backdropMode = normalizeBackdropMode(val);
  lsSet("wp_backdrop_mode", settings.backdropMode);
  applyEditStudioState();
}

function syncWaveStyleUI() {
  const style = settings.waveStyle;
  const mode = settings.backdropMode;
  const disabled = settings.showWaves === false || isSolidBackdrop(mode) || mode === "simple" || mode === "custom";
  if (wallpaperContainer) wallpaperContainer.setAttribute("data-wave-style", style);
  setBtnGroupActive("group-wave-style", "wavestyle", style);
  setRowDisabled("row-wave-style", disabled);
}

function setWaveStyle(val) {
  settings.waveStyle = normalizeWaveStyle(val);
  lsSet("wp_wave_style", settings.waveStyle);
  syncWaveStyleUI();
}

function setFrameRatio(val) {
  settings.frameRatio = normalizeFrameRatio(val);
  lsSet("wp_frame_ratio", settings.frameRatio);
  updateEditFrameMetrics();
  applyEditStudioState();
  updateCachedLayoutMetrics();
}

function setShowFrameGuide(val) {
  settings.showFrameGuide = Boolean(val);
  lsSet("wp_show_frame_guide", settings.showFrameGuide);
  applyEditStudioState();
}

function setCinematicFx(val) {
  settings.cinematicFx = Boolean(val);
  lsSet("wp_cinematic_fx", settings.cinematicFx);
  applyEditStudioState();
}

function applyLyricRevealModeUI() {
  codePlane.classList.toggle("is-typewriter", settings.lyricRevealMode === "typewriter");
  setBtnGroupActive("group-reveal-mode", "reveal", settings.lyricRevealMode);
  syncVibePresetUI();
}

function applyVerticalFlowModeUI() {
  setBtnGroupActive("group-vertical-flow", "vflow", settings.verticalFlowMode);
  syncVibePresetUI();
}

function setLyricRevealMode(val) {
  settings.lyricRevealMode = normalizeLyricRevealMode(val);
  lsSet("wp_reveal_mode", settings.lyricRevealMode);
  applyLyricRevealModeUI();
}

function setVerticalFlowMode(val) {
  settings.verticalFlowMode = normalizeVerticalFlowMode(val);
  lsSet("wp_vertical_flow", settings.verticalFlowMode);
  applyVerticalFlowModeUI();
}

function setClock24h(val) {
  settings.clock24h = Boolean(val);
  lsSet("wp_clock_24h", settings.clock24h);
  syncClockFormatUI();
  updateClock(true);
}

function setMiniShowTrackCard(val) {
  settings.miniShowTrackCard = Boolean(val);
  lsSet("wp_mini_song_card", settings.miniShowTrackCard);
  syncDrawerControlsUI();
  updateCachedLayoutMetrics();
}

function setMiniLyricsOnly(val) {
  settings.miniLyricsOnly = Boolean(val);
  lsSet("wp_mini_lyrics_only", settings.miniLyricsOnly);
  syncDrawerControlsUI();
  updateCachedLayoutMetrics();
}

function setLyricContrast(val) {
  settings.lyricContrast = normalizeLyricContrast(val);
  lsSet("wp_lyric_contrast", settings.lyricContrast);
  applyVisibilityAndStyleClasses();
  syncDrawerControlsUI();
}

function isVibePresetMatched(preset) {
  if (!preset) return false;
  return (
    settings.theme === preset.theme &&
    settings.lyricRevealMode === preset.lyricRevealMode &&
    settings.verticalFlowMode === preset.verticalFlowMode &&
    settings.backdropMode === preset.backdropMode &&
    settings.stageLayout === normalizeStageLayout(preset.stageLayout || "classic") &&
    settings.neonBorder === normalizeNeonBorder(preset.neonBorder || "off") &&
    Math.round(Number(settings.rotX) || 0) === preset.rotX &&
    Math.round(Number(settings.rotY) || 0) === preset.rotY &&
    (settings.cinematicFx !== false) === preset.cinematicFx
  );
}

function syncVibePresetUI() {
  document.querySelectorAll("#group-vibe-presets .vibe-preset-btn").forEach((btn) => {
    btn.classList.toggle("is-active", isVibePresetMatched(VIBE_PRESETS[btn.dataset.vibe]));
  });
}

function applyVibePreset(presetId) {
  const preset = VIBE_PRESETS[presetId];
  if (!preset) return false;

  const updates = {
    theme: preset.theme,
    lyricRevealMode: preset.lyricRevealMode,
    verticalFlowMode: preset.verticalFlowMode,
    backdropMode: preset.backdropMode,
    stageLayout: normalizeStageLayout(preset.stageLayout || "classic"),
    neonBorder: normalizeNeonBorder(preset.neonBorder || "off"),
    rotX: preset.rotX,
    rotY: preset.rotY,
    cinematicFx: preset.cinematicFx
  };
  if (preset.neonBorderStyle) updates.neonBorderStyle = normalizeNeonBorderStyle(preset.neonBorderStyle);
  if (preset.neonColorMode) updates.neonColorMode = normalizeNeonColorMode(preset.neonColorMode);
  if (typeof preset.wordBeatBounce === "boolean") updates.wordBeatBounce = preset.wordBeatBounce;
  if (typeof preset.fontFamily === "string" && VALID_FONT_FAMILIES.includes(preset.fontFamily)) updates.fontFamily = preset.fontFamily;
  if (typeof preset.ideMode === "boolean") updates.ideMode = preset.ideMode;
  if (typeof preset.kineticMode === "string") updates.kineticMode = normalizeKineticMode(preset.kineticMode);
  if (typeof preset.kineticSpeed === "string") updates.kineticSpeed = normalizeKineticSpeed(preset.kineticSpeed);

  let needsLineRerender = false;
  for (const [prop, val] of Object.entries(updates)) {
    settings[prop] = val;
    const spec = SETTINGS_SCHEMA[prop];
    if (spec?.key) lsSet(spec.key, val);
    if (spec?.rerender) needsLineRerender = true;
  }
  settings.immersiveMode = settings.stageLayout === "immersive";
  lsSet("wp_immersive_mode", settings.immersiveMode);

  if (settings.stageLayout !== "kinetic") clearKineticStage();
  applyTheme(settings.theme);
  applyLyricRevealModeUI();
  applyVerticalFlowModeUI();
  applyEditStudioState();
  syncDrawerControlsUI();
  syncVibePresetUI();
  if (needsLineRerender) rerenderActiveLyrics();
  scheduleRender();
  showHudToast(`Preset: ${preset.label}`, 1500);
  return true;
}

function cycleVibePreset() {
  const keys = Object.keys(VIBE_PRESETS);
  if (!keys.length) return false;
  const curIdx = keys.findIndex((k) => isVibePresetMatched(VIBE_PRESETS[k]));
  const nextIdx = curIdx >= 0 ? (curIdx + 1) % keys.length : 0;
  const nextKey = keys[nextIdx];
  applyVibePreset(nextKey);
  showHudToast(`Vibe: ${VIBE_PRESETS[nextKey].label} (${nextIdx + 1}/${keys.length})`, 1500);
  return true;
}
window.applyVibePreset = applyVibePreset;

function isInteractiveLinesEnabled() {
  if (settings.cleanFeed) return false;
  if (isDesktopApp) return currentDesktopMode !== "wallpaper";
  return Boolean(settings.allowDragging);
}

function isLineSeekAllowed() {
  if (!isInteractiveLinesEnabled()) return false;
  if (livePlayerState.source === "manual" && livePlayerState.isLiveSynced && livePlayerState.liveLines.length > 0) return true;
  if (livePlayerState.source === "demo" && !livePlayerState.isLiveSynced && !isDesktopApp) return true;
  return false;
}

function syncInteractiveLinesUI() {
  const interactive = isInteractiveLinesEnabled();
  const seekable = isLineSeekAllowed();
  if (wallpaperContainer) wallpaperContainer.classList.toggle("is-interactive-lines", interactive);
  if (codePlane) {
    codePlane.querySelectorAll(".code-line").forEach((row) => {
      const hasStart = row.dataset.startSec !== undefined && row.dataset.startSec !== "";
      row.classList.toggle("is-seekable", seekable && hasStart);
    });
  }
}

// Proportional layout persistence across window/monitor resizes
function readNormCoord(key) {
  const raw = lsGet(key, null);
  if (raw === null || raw === "") return null;
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : null;
}

const savedNormPos = {
  clockX: readNormCoord("wp_clock_norm_x"),
  clockY: readNormCoord("wp_clock_norm_y"),
  cardX: readNormCoord("wp_card_norm_x"),
  cardY: readNormCoord("wp_card_norm_y"),
  codeX: readNormCoord("wp_code_norm_x"),
  codeY: readNormCoord("wp_code_norm_y")
};

function isInteractiveDraggingAllowed() {
  return Boolean(settings.allowDragging || (isDesktopApp && currentDesktopMode === "app"));
}

function isImmersiveLayoutActive() {
  return Boolean(settings.immersiveMode && !settings.cleanFeed && currentDesktopMode !== "overlay");
}

function updateDragCursors() {
  const enabled = isInteractiveDraggingAllowed();
  const immersiveLocked = isImmersiveLayoutActive();
  const cursor = enabled ? "grab" : "default";
  clockHud.style.cursor = cursor;
  trackCard.style.cursor = (enabled && !immersiveLocked) ? "grab" : "default";
  stageContainer.style.cursor = (enabled && !immersiveLocked) ? "grab" : "default";
  syncInteractiveLinesUI();
}

function saveClockNormalized() {
  const ew = clockHud.offsetWidth || 180;
  const eh = clockHud.offsetHeight || 80;
  savedNormPos.clockX = Math.max(0, Math.min(1, (settings.clockOffsetX - 10) / Math.max(1, viewportW - ew - 20)));
  savedNormPos.clockY = Math.max(0, Math.min(1, (settings.clockOffsetY - 10) / Math.max(1, viewportH - eh - 20)));
  lsSet("wp_clock_norm_x", savedNormPos.clockX.toFixed(5));
  lsSet("wp_clock_norm_y", savedNormPos.clockY.toFixed(5));
}

function saveCardNormalized() {
  const ew = trackCard.offsetWidth || 300;
  const eh = trackCard.offsetHeight || 68;
  savedNormPos.cardX = Math.max(0, Math.min(1, (settings.cardOffsetX - 10) / Math.max(1, viewportW - ew - 20)));
  savedNormPos.cardY = Math.max(0, Math.min(1, (settings.cardOffsetY - 10) / Math.max(1, viewportH - eh - 20)));
  lsSet("wp_card_norm_x", savedNormPos.cardX.toFixed(5));
  lsSet("wp_card_norm_y", savedNormPos.cardY.toFixed(5));
}

function saveCodeNormalized() {
  savedNormPos.codeX = settings.visualizerOffsetX / Math.max(1, viewportW);
  savedNormPos.codeY = settings.visualizerOffsetY / Math.max(1, viewportH);
  lsSet("wp_code_norm_x", savedNormPos.codeX.toFixed(5));
  lsSet("wp_code_norm_y", savedNormPos.codeY.toFixed(5));
}

function applyNormalizedPositions() {
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  let changed = false;

  if (savedNormPos.clockX !== null && savedNormPos.clockY !== null) {
    const ew = clockHud.offsetWidth || 180;
    const eh = clockHud.offsetHeight || 80;
    settings.clockOffsetX = Math.round(10 + savedNormPos.clockX * Math.max(1, w - ew - 20));
    settings.clockOffsetY = Math.round(10 + savedNormPos.clockY * Math.max(1, h - eh - 20));
    changed = true;
  }
  if (savedNormPos.cardX !== null && savedNormPos.cardY !== null) {
    const ew = trackCard.offsetWidth || 300;
    const eh = trackCard.offsetHeight || 68;
    settings.cardOffsetX = Math.round(10 + savedNormPos.cardX * Math.max(1, w - ew - 20));
    settings.cardOffsetY = Math.round(10 + savedNormPos.cardY * Math.max(1, h - eh - 20));
    changed = true;
  }
  if (savedNormPos.codeX !== null && savedNormPos.codeY !== null) {
    settings.visualizerOffsetX = Math.round(savedNormPos.codeX * w);
    settings.visualizerOffsetY = Math.round(savedNormPos.codeY * h);
    changed = true;
  }
  if (changed) applyPositionStyles();
}

// Pointer-captured drag helper for WebView2
function makeDraggable(element, onMove, onEnd, canDrag = isInteractiveDraggingAllowed) {
  let isDragging = false;
  let activePointerId = null;
  let startX = 0, startY = 0;
  let initialLeft = 0, initialTop = 0;

  element.style.touchAction = "none";
  element.addEventListener("dragstart", (e) => e.preventDefault());

  element.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !canDrag()) return;
    if (e.target.closest("button") || e.target.closest("input") || e.target.closest("#settings-drawer")) return;
    isDragging = true;
    activePointerId = e.pointerId;
    element.classList.add("is-dragging");
    startX = e.clientX;
    startY = e.clientY;
    const rect = element.getBoundingClientRect();
    initialLeft = rect.left;
    initialTop = rect.top;
    try { element.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault();
    e.stopPropagation();
  });

  element.addEventListener("pointermove", (e) => {
    if (!isDragging || (activePointerId !== null && e.pointerId !== activePointerId)) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    onMove(initialLeft + dx, initialTop + dy, dx, dy);
  });

  const finishDrag = (e) => {
    if (!isDragging || (activePointerId !== null && e && e.pointerId !== activePointerId)) return;
    isDragging = false;
    const pid = activePointerId;
    activePointerId = null;
    element.classList.remove("is-dragging");
    if (pid !== null) {
      try { element.releasePointerCapture(pid); } catch (_) {}
    }
    if (onEnd) onEnd();
  };

  element.addEventListener("pointerup", finishDrag);
  element.addEventListener("pointercancel", finishDrag);
}

let suppressNextLineClick = false;

function bindDragInteractions() {
  makeDraggable(clockHud, (x, y) => {
    const ew = clockHud.offsetWidth || 180;
    const eh = clockHud.offsetHeight || 80;
    settings.clockOffsetX = Math.max(10, Math.min(window.innerWidth - ew - 10, x));
    settings.clockOffsetY = Math.max(10, Math.min(window.innerHeight - eh - 10, y));
    applyPositionStyles();
  }, () => {
    lsSet("wp_clock_offset_x", settings.clockOffsetX);
    lsSet("wp_clock_offset_y", settings.clockOffsetY);
    saveClockNormalized();
  });

  makeDraggable(trackCard, (x, y) => {
    const ew = trackCard.offsetWidth || 300;
    const eh = trackCard.offsetHeight || 68;
    settings.cardOffsetX = Math.max(10, Math.min(window.innerWidth - ew - 10, x));
    settings.cardOffsetY = Math.max(10, Math.min(window.innerHeight - eh - 10, window.innerHeight - y - eh));
    applyPositionStyles();
  }, () => {
    lsSet("wp_card_offset_x", settings.cardOffsetX);
    lsSet("wp_card_offset_y", settings.cardOffsetY);
    saveCardNormalized();
  }, () => isInteractiveDraggingAllowed() && !isImmersiveLayoutActive());

  stageContainer.style.touchAction = "none";
  stageContainer.addEventListener("dragstart", (e) => e.preventDefault());
  stageContainer.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !isInteractiveDraggingAllowed() || isImmersiveLayoutActive()) return;
    if (e.target.closest("#clock-hud, #track-card, #gear-btn, #settings-drawer")) return;

    let isTrackingPointer = true;
    let hasMovedBeyondThreshold = false;
    const clickedLine = e.target.closest(".code-line");
    const pid = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const startOffsetX = settings.visualizerOffsetX;
    const startOffsetY = settings.visualizerOffsetY;
    try { stageContainer.setPointerCapture(pid); } catch (_) {}
    e.preventDefault();

    const onPointerMove = (ev) => {
      if (!isTrackingPointer || ev.pointerId !== pid) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!hasMovedBeyondThreshold && Math.hypot(dx, dy) > 5) {
        hasMovedBeyondThreshold = true;
        stageContainer.classList.add("is-dragging");
      }
      if (!hasMovedBeyondThreshold) return;
      settings.visualizerOffsetX = startOffsetX + dx;
      settings.visualizerOffsetY = startOffsetY + dy;
      applyPositionStyles();
    };

    const onPointerUp = (ev) => {
      if (!isTrackingPointer || (ev && ev.pointerId !== pid)) return;
      isTrackingPointer = false;
      stageContainer.classList.remove("is-dragging");
      try { stageContainer.releasePointerCapture(pid); } catch (_) {}
      stageContainer.removeEventListener("pointermove", onPointerMove);
      stageContainer.removeEventListener("pointerup", onPointerUp);
      stageContainer.removeEventListener("pointercancel", onPointerUp);
      if (hasMovedBeyondThreshold) {
        lsSet("wp_code_offset_x", settings.visualizerOffsetX);
        lsSet("wp_code_offset_y", settings.visualizerOffsetY);
        saveCodeNormalized();
      } else if (clickedLine && ev && ev.type === "pointerup") {
        suppressNextLineClick = true;
        setTimeout(() => { suppressNextLineClick = false; }, 60);
        seekToLyricLine(clickedLine);
      }
    };

    stageContainer.addEventListener("pointermove", onPointerMove);
    stageContainer.addEventListener("pointerup", onPointerUp);
    stageContainer.addEventListener("pointercancel", onPointerUp);
  });

  codePlane.addEventListener("click", (e) => {
    if (suppressNextLineClick) return;
    const lineEl = e.target.closest(".code-line");
    if (lineEl) seekToLyricLine(lineEl);
  });
}

function updateClock(force = false) {
  if (!force && (document.hidden || isDesktopYieldPaused)) return;
  const now = new Date();
  let h = now.getHours();
  const m = String(now.getMinutes()).padStart(2, "0");
  const timeStr = settings.clock24h
    ? `${String(h).padStart(2, "0")}:${m}`
    : `${h % 12 || 12}:${m} ${h >= 12 ? "PM" : "AM"}`;

  if (clockTimeEl && timeStr !== lastClockTimeStr) {
    clockTimeEl.textContent = timeStr;
    lastClockTimeStr = timeStr;
  }

  const isKineticOrLock = wallpaperContainer && (
    wallpaperContainer.classList.contains("is-kinetic-mode") ||
    wallpaperContainer.classList.contains("is-lockscreen-active") ||
    wallpaperContainer.classList.contains("is-screensaver-active")
  );
  const dateStr = isKineticOrLock
    ? `${SHORT_DAYS[now.getDay()]} ${now.getDate()} ${SHORT_MONTHS[now.getMonth()]}`
    : `${LONG_DAYS[now.getDay()]}, ${LONG_MONTHS[now.getMonth()]} ${now.getDate()}`;

  if (clockDateEl && dateStr !== lastClockDateStr) {
    clockDateEl.textContent = dateStr;
    lastClockDateStr = dateStr;
  }
}

function updateCachedLayoutMetrics() {
  cachedPlaneHeight = codePlane ? codePlane.clientHeight : 0;
  const rows = codePlane ? codePlane.children : [];
  cachedRowMetrics = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) {
    cachedRowMetrics[i] = { top: rows[i].offsetTop, height: rows[i].offsetHeight };
  }
}

// Custom & album-artwork backdrop management
function updateCustomBgDropzoneUI() {
  const statusEl = document.getElementById("custom-bg-status");
  const hintEl = document.getElementById("custom-bg-session-hint");
  const url = typeof settings.customBgUrl === "string" ? settings.customBgUrl.trim() : "";
  if (statusEl) {
    if (!url) statusEl.textContent = "No file selected";
    else if (wpCustomBgLabel) statusEl.textContent = `Active: ${wpCustomBgLabel}`;
    else if (url.startsWith("data:")) statusEl.textContent = `Active: Uploaded ${settings.customBgType === "video" ? "Video" : "Image"}`;
    else if (url.startsWith("blob:")) statusEl.textContent = `Active: Local ${settings.customBgType === "video" ? "Video" : "Image"}`;
    else statusEl.textContent = `Active: ${url.length > 38 ? url.slice(0, 35) + "..." : url}`;
  }
  if (hintEl) hintEl.style.display = url.startsWith("blob:") ? "block" : "none";
}

function applyCustomBackground() {
  const mode = settings.backdropMode;
  const url = typeof settings.customBgUrl === "string" ? settings.customBgUrl.trim() : "";
  const isVideo = settings.customBgType === "video";
  const customActive = mode === "custom" && url.length > 0;
  const fallbackCardArt = document.getElementById("track-art")?.getAttribute("src") || "";
  const artUrl = (typeof livePlayerState.artworkUrl === "string" && livePlayerState.artworkUrl.trim())
    ? livePlayerState.artworkUrl.trim()
    : fallbackCardArt.trim();
  const hasValidArtwork = Boolean(artUrl && artUrl !== DEFAULT_TRACK_ART_SVG);
  const stageNeedsArt = (settings.stageLayout === "kinetic" || settings.stageLayout === "immersive") && !isSolidBackdrop(mode) && mode !== "custom";
  const artworkActive = (mode === "artwork" || stageNeedsArt) && hasValidArtwork;

  const imgEl = document.getElementById("wallpaper-custom-bg-img");
  const heroEl = document.getElementById("wallpaper-artwork-hero");
  const vidEl = document.getElementById("wallpaper-custom-bg-video");

  if (wallpaperContainer) {
    wallpaperContainer.classList.toggle("has-custom-bg", customActive);
    wallpaperContainer.classList.toggle("has-artwork-bg", artworkActive);
  }

  const op = Math.max(0.1, Math.min(1, Number(settings.customBgOpacity) || 0.6));
  const blurPx = Math.max(0, Math.min(24, Number(settings.customBgBlur) || 0));
  const artOpRaw = Number(settings.artworkBgOpacity);
  const artOp = Math.max(0.20, Math.min(1, Number.isFinite(artOpRaw) ? artOpRaw : 0.82));
  const artBlurRaw = Number(settings.artworkBgBlur);
  const artBlur = Math.max(0, Math.min(48, Number.isFinite(artBlurRaw) ? artBlurRaw : 0));
  const filterCss = blurPx > 0 ? `blur(${blurPx}px)` : "none";
  const scaleCss = blurPx > 0 ? "scale(1.05)" : "none";

  const hideVideo = () => {
    if (vidEl) {
      vidEl.style.display = "none";
      try { vidEl.pause(); } catch (_) {}
    }
  };

  if (artworkActive && imgEl) {
    hideVideo();
    if (imgEl.getAttribute("src") !== artUrl) imgEl.src = artUrl;
    imgEl.style.display = "block";
    imgEl.style.opacity = String(Math.min(1, Number((artOp * 0.92).toFixed(3))));
    imgEl.style.filter = `blur(${Math.max(48, artBlur + 40)}px) saturate(1.38) brightness(0.78)`;
    imgEl.style.transform = "";
    if (heroEl) {
      if (heroEl.getAttribute("src") !== artUrl) heroEl.src = artUrl;
      heroEl.style.display = "block";
      heroEl.style.opacity = String(artOp);
      heroEl.style.filter = artBlur > 0 ? `blur(${artBlur}px) saturate(1.08) contrast(1.04)` : "saturate(1.08) contrast(1.04)";
    }
  } else if (customActive && isVideo && vidEl) {
    if (heroEl) heroEl.style.display = "none";
    if (imgEl) { imgEl.style.display = "none"; imgEl.style.transform = ""; }
    if (vidEl.getAttribute("src") !== url) vidEl.src = url;
    vidEl.style.display = "block";
    vidEl.style.opacity = String(op);
    vidEl.style.filter = filterCss;
    vidEl.style.transform = scaleCss;
    if (!document.hidden && !isDesktopYieldPaused) {
      try { const p = vidEl.play(); if (p && p.catch) p.catch(() => {}); } catch (_) {}
    } else {
      try { vidEl.pause(); } catch (_) {}
    }
  } else if (customActive && imgEl) {
    if (heroEl) heroEl.style.display = "none";
    hideVideo();
    if (imgEl.getAttribute("src") !== url) imgEl.src = url;
    imgEl.style.display = "block";
    imgEl.style.opacity = String(op);
    imgEl.style.filter = filterCss;
    imgEl.style.transform = scaleCss;
  } else {
    if (heroEl) heroEl.style.display = "none";
    if (imgEl) { imgEl.style.display = "none"; imgEl.style.transform = ""; }
    hideVideo();
  }

  setSliderUI("slider-custom-bg-opacity", "badge-custom-bg-opacity", op, (v) => `${Math.round(v * 100)}%`);
  setSliderUI("slider-custom-bg-blur", "badge-custom-bg-blur", blurPx, (v) => `${Math.round(v)}px`);
  setSliderUI("slider-artwork-bg-opacity", "badge-artwork-bg-opacity", artOp, (v) => `${Math.round(v * 100)}%`);
  setSliderUI("slider-artwork-bg-blur", "badge-artwork-bg-blur", artBlur, (v) => `${Math.round(v)}px`);
  updateCustomBgDropzoneUI();
}

function setCustomBackground(url, type = "image", label = "") {
  if (wpCustomBgObjectUrl && wpCustomBgObjectUrl !== url) {
    try { URL.revokeObjectURL(wpCustomBgObjectUrl); } catch (_) {}
    wpCustomBgObjectUrl = null;
  }
  settings.customBgUrl = String(url || "").trim();
  settings.customBgType = type === "video" ? "video" : "image";
  settings.backdropMode = "custom";
  wpCustomBgLabel = String(label || "").trim();
  lsSet("wp_backdrop_mode", "custom");
  lsSet("wp_custom_bg_type", settings.customBgType);
  if (!settings.customBgUrl.startsWith("blob:")) {
    lsSet("wp_custom_bg_url", settings.customBgUrl);
    if (wpCustomBgLabel) lsSet("wp_custom_bg_label", wpCustomBgLabel);
    else lsRemove("wp_custom_bg_label");
  }
  applyEditStudioState();
}

function loadCustomBgFile(file) {
  if (!file) return;
  const isVideo = Boolean(file.type && file.type.startsWith("video/")) || /\.(mp4|webm|ogg|mov)$/i.test(file.name || "");
  const isImage = Boolean(file.type && file.type.startsWith("image/")) || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name || "");
  if (!isVideo && !isImage) return;
  const fileLabel = file.name || (isVideo ? "Local Video" : "Local Image");
  if (!isVideo && file.size <= 2500000 && typeof FileReader !== "undefined") {
    const reader = new FileReader();
    reader.onload = () => { if (typeof reader.result === "string") setCustomBackground(reader.result, "image", fileLabel); };
    reader.readAsDataURL(file);
  } else if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    const objUrl = URL.createObjectURL(file);
    setCustomBackground(objUrl, isVideo ? "video" : "image", fileLabel);
    wpCustomBgObjectUrl = objUrl;
  }
}
