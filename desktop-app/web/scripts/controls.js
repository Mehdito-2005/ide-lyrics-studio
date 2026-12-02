// UI control helpers
function setBtnGroupActive(groupId, attr, valOrPred) {
  const group = document.getElementById(groupId);
  if (!group) return;
  const isFn = typeof valOrPred === "function";
  group.querySelectorAll(".drawer-btn").forEach((b) => {
    b.classList.toggle("is-active", isFn ? valOrPred(b) : b.dataset[attr] === valOrPred);
  });
}

function bindBtnGroup(groupId, attr, onSelect) {
  document.getElementById(groupId)?.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn || btn.dataset[attr] === undefined) return;
    onSelect(btn.dataset[attr], btn);
  });
}

function setSliderUI(sliderId, badgeId, value, formatFn) {
  const slider = document.getElementById(sliderId);
  if (slider) slider.value = String(value);
  const badge = document.getElementById(badgeId);
  if (badge && formatFn) badge.textContent = formatFn(value);
}

function bindSlider(sliderId, badgeId, onValue, formatFn) {
  document.getElementById(sliderId)?.addEventListener("input", (e) => {
    const val = parseFloat(e.target.value);
    const resolved = onValue(val);
    const badge = badgeId ? document.getElementById(badgeId) : null;
    if (badge && formatFn) badge.textContent = formatFn(resolved);
  });
}

function setRowDisabled(rowId, disabled) {
  const row = document.getElementById(rowId);
  if (!row) return;
  row.style.opacity = disabled ? "0.4" : "1";
  row.style.pointerEvents = disabled ? "none" : "auto";
}

function syncClockFormatUI() {
  setBtnGroupActive("group-clock-format", "clock24", settings.clock24h ? "24" : "12");
}

function syncDrawerControlsUI() {
  setBtnGroupActive("group-tracking-toggle", "track", settings.wordTracking ? "on" : "off");
  setBtnGroupActive("group-tracking-mode", "tmode", settings.wordTrackingMode || "stable");
  setBtnGroupActive("group-dir", "dir", settings.textDirection || "auto");
  setBtnGroupActive("group-annotation", "amode", settings.annotationMode || "both");
  setBtnGroupActive("group-adlib-mode", "adlib", settings.adlibMode || "separate");
  setBtnGroupActive("group-bg-vocals", "bgvocals", settings.showBackgroundVocals !== false ? "on" : "off");
  setBtnGroupActive("group-allow-drag", "drag", settings.allowDragging ? "on" : "off");
  syncClockFormatUI();
  syncVibePresetUI();

  const tokenInput = document.getElementById("input-cider-token");
  if (tokenInput) tokenInput.value = settings.ciderToken || "";

  setSliderUI("slider-rotX", "badge-rotX", settings.rotX, (v) => `${Math.round(v)}°`);
  setSliderUI("slider-rotY", "badge-rotY", settings.rotY, (v) => `${Math.round(v)}°`);
  setSliderUI("slider-zoom", "badge-zoom", settings.wordZoomScale, (v) => `${Number(v).toFixed(2)}x`);
  setSliderUI("slider-wave", "badge-wave", settings.waveAmplitude, (v) => `${Number(v).toFixed(2)}x`);
  setSliderUI("slider-dof-intensity", "badge-dof-intensity", settings.dofIntensity ?? 1, (v) => `${Number(v).toFixed(2)}x`);
  setSliderUI("slider-glow-intensity", "badge-glow-intensity", settings.glowIntensity ?? 1, (v) => `${Number(v).toFixed(2)}x`);
  setSliderUI("slider-interlude-threshold", "badge-interlude-threshold", settings.interludeThresholdSec || 3.5, (v) => `${Number(v).toFixed(1)}s`);

  const layout = settings.stageLayout;
  settings.immersiveMode = layout === "immersive";
  setBtnGroupActive("group-immersive-mode", "layout", (b) => {
    const btnLayout = b.dataset.layout || (b.dataset.immersive === "on" ? "immersive" : (b.dataset.immersive === "kinetic" ? "kinetic" : "classic"));
    return btnLayout === layout;
  });

  const neonMode = settings.neonBorder;
  setBtnGroupActive("group-neon-border", "neonborder", neonMode);
  document.getElementById("neon-subcontrols")?.classList.toggle("is-muted", neonMode === "off");
  const neonBadge = document.getElementById("badge-neon-border");
  if (neonBadge) neonBadge.textContent = neonMode === "vibrant" ? "Vibrant" : (neonMode === "subtle" ? "Subtle" : "Off");

  setBtnGroupActive("group-kinetic-mode", "kmode", settings.kineticMode);
  setBtnGroupActive("group-kinetic-speed", "kspeed", settings.kineticSpeed);
  const kRow = document.getElementById("row-kinetic-pacing");
  if (kRow) kRow.style.opacity = layout === "kinetic" ? "1" : "0.52";

  setBtnGroupActive("group-ken-burns", "kenburns", settings.kenBurnsMotion !== false ? "on" : "off");
  setBtnGroupActive("group-neon-style", "neonstyle", settings.neonBorderStyle);
  setBtnGroupActive("group-neon-color-mode", "neoncolor", settings.neonColorMode);
  setBtnGroupActive("group-word-beat-bounce", "beatbounce", settings.wordBeatBounce ? "on" : "off");
  setBtnGroupActive("group-idle-mode", "idlemode", settings.idleMode);

  const miniCardOn = settings.miniShowTrackCard !== false;
  const miniPureOn = Boolean(settings.miniLyricsOnly);
  setBtnGroupActive("group-mini-song-card", "minicard", miniCardOn ? "on" : "off");
  setBtnGroupActive("group-mini-lyrics-only", "minilyricsonly", miniPureOn ? "on" : "off");
  document.getElementById("mini-toggle-card")?.classList.toggle("is-active", miniCardOn);
  document.getElementById("mini-toggle-pure")?.classList.toggle("is-active", miniPureOn);

  const contrastMode = settings.lyricContrast;
  setBtnGroupActive("group-lyric-contrast", "contrast", contrastMode);
  const miniContrastBtn = document.getElementById("mini-toggle-contrast");
  if (miniContrastBtn) {
    const contrastLabels = { standard: "◐ Contrast", crisp: "◐ Crisp", high: "◐ High", pill: "◐ Pill" };
    miniContrastBtn.classList.toggle("is-active", contrastMode !== "standard");
    miniContrastBtn.textContent = contrastLabels[contrastMode] || "◐ Contrast";
  }

  const ideOn = settings.ideMode !== false;
  setBtnGroupActive("group-ide-mode", "idemode", ideOn ? "on" : "off");
  setRowDisabled("row-code-syntax", !ideOn);
  setBtnGroupActive("group-code-syntax", "syntax", settings.codeSyntaxStyle || "ide");
  setBtnGroupActive("group-font-family", "font", settings.fontFamily || "mono");
  setBtnGroupActive("group-show-interlude", "interlude", settings.showInterlude !== false ? "on" : "off");
  setBtnGroupActive("group-interlude-timer", "itimer", settings.showInterludeTimer ? "on" : "off");
  setBtnGroupActive("group-video-behavior", "vbeh", settings.videoBehavior || "hide");

  document.querySelectorAll("#group-visible-elements .drawer-toggle-pill").forEach((b) => {
    const prop = b.dataset.el;
    if (prop) b.classList.toggle("is-active", settings[prop] !== false);
  });

  syncMediaKindUI();
  applyVisibilityAndStyleClasses();
}

function renderKeybindsUI() {
  const container = document.getElementById("drawer-keybinds-list");
  if (!container) return;
  container.innerHTML = "";
  const frag = document.createDocumentFragment();
  Object.keys(userKeybinds).forEach((actKey) => {
    const item = userKeybinds[actKey];
    const row = document.createElement("div");
    row.className = "drawer-keybind-row";

    const label = document.createElement("span");
    label.className = "drawer-keybind-action";
    label.textContent = item.name || actKey;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "keybind-btn" + (recordingActionKey === actKey ? " is-recording" : "");
    btn.textContent = recordingActionKey === actKey ? "Press key..." : item.label;
    btn.dataset.action = actKey;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      recordingActionKey = recordingActionKey === actKey ? null : actKey;
      renderKeybindsUI();
    });

    row.appendChild(label);
    row.appendChild(btn);
    frag.appendChild(row);
  });
  container.appendChild(frag);
}

function closeDrawer() {
  if (drawer) drawer.classList.remove("is-open");
  if (recordingActionKey) {
    recordingActionKey = null;
    renderKeybindsUI();
  }
}

function toggleDrawer() {
  if (currentDesktopMode === "overlay") {
    if (window.pywebview?.api?.open_settings) {
      Promise.resolve(window.pywebview.api.open_settings())
        .catch(() => {})
        .finally(() => {
          applyDesktopAppModeUI("app", { preserveOpen: true });
          window.openSettingsDrawer("overlay");
        });
      return;
    }
    applyDesktopAppModeUI("app", { preserveOpen: true });
    window.openSettingsDrawer("overlay");
    return;
  }
  if (!drawer) return;
  if (drawer.classList.contains("is-open")) {
    closeDrawer();
  } else {
    drawer.classList.add("is-open");
    setSettingsScope(currentDesktopMode || "app");
    renderKeybindsUI();
    syncDesktopAppModeUI({ preserveOpen: true });
  }
}

const VALID_DRAWER_TABS = ["look", "lyrics", "layout", "studio"];
function setActiveDrawerTab(tabName) {
  const nextTab = VALID_DRAWER_TABS.includes(tabName) ? tabName : "look";
  document.querySelectorAll("#drawer-tabs .drawer-tab").forEach((btn) => {
    const active = btn.dataset.tab === nextTab;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.querySelectorAll("#settings-drawer .drawer-tab-panel").forEach((panel) => {
    panel.classList.toggle("is-active", panel.dataset.tabPanel === nextTab);
  });
  lsSet("wp_drawer_tab", nextTab);
}

// Preset export / import / reset driven by SETTINGS_SCHEMA
let presetFeedbackTimer = null;
function showPresetFeedback(message, isError = false) {
  const el = document.getElementById("preset-feedback");
  if (el) {
    el.textContent = String(message || "");
    el.classList.toggle("is-error", Boolean(isError));
    el.style.display = message ? "block" : "none";
    if (presetFeedbackTimer) clearTimeout(presetFeedbackTimer);
    if (message) {
      presetFeedbackTimer = setTimeout(() => {
        el.style.display = "none";
        presetFeedbackTimer = null;
      }, 3200);
    }
  }
  showHudToast(message, isError ? 2400 : 1800);
}

function buildSettingsPresetObject() {
  const exported = {};
  for (const [prop, spec] of Object.entries(SETTINGS_SCHEMA)) {
    if (spec.preset === false) continue;
    const val = settings[prop];
    if (spec.type === "bool") {
      exported[prop] = Boolean(val);
    } else if (spec.type === "num") {
      const n = Number(val);
      const safe = Number.isFinite(n) ? n : resolveSchemaDefault(spec);
      exported[prop] = spec.round > 0 ? Number(safe.toFixed(spec.round)) : Math.round(safe);
    } else if (spec.type === "url") {
      exported[prop] = (typeof val === "string" && /^https?:\/\//i.test(val.trim())) ? val.trim() : "";
    } else if (spec.norm) {
      exported[prop] = spec.norm(val);
    } else {
      exported[prop] = val;
    }
  }

  const safeKeybinds = {};
  Object.keys(DEFAULT_KEYBINDS).forEach((k) => {
    const kb = userKeybinds[k] || DEFAULT_KEYBINDS[k];
    safeKeybinds[k] = {
      label: String(kb.label || DEFAULT_KEYBINDS[k].label),
      key: String(kb.key || DEFAULT_KEYBINDS[k].key),
      code: String(kb.code || DEFAULT_KEYBINDS[k].code),
      ctrl: Boolean(kb.ctrl),
      alt: Boolean(kb.alt),
      shift: Boolean(kb.shift),
      meta: Boolean(kb.meta)
    };
  });

  return { format: "ide-lyrics-preset", version: 1, settings: exported, keybinds: safeKeybinds };
}

function exportSettingsPresetJson() {
  return JSON.stringify(buildSettingsPresetObject(), null, 2);
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {}
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:-9999px;left:-9999px;";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand && document.execCommand("copy");
    ta.remove();
    return Boolean(ok);
  } catch (_) {
    return false;
  }
}

function importSettingsPreset(rawInput) {
  let parsed = rawInput;
  if (typeof rawInput === "string") {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      showPresetFeedback("Paste preset JSON first", true);
      return { ok: false, error: "empty" };
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch (_) {
      showPresetFeedback("Invalid preset JSON", true);
      return { ok: false, error: "parse" };
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    showPresetFeedback("Invalid preset format", true);
    return { ok: false, error: "format" };
  }

  const srcSettings = (parsed.settings && typeof parsed.settings === "object" && !Array.isArray(parsed.settings))
    ? parsed.settings
    : (parsed.format === "ide-lyrics-preset" ? {} : null);
  const srcKeybinds = (parsed.keybinds && typeof parsed.keybinds === "object" && !Array.isArray(parsed.keybinds))
    ? parsed.keybinds
    : null;
  if (!srcSettings && !srcKeybinds) {
    showPresetFeedback("Unrecognized preset JSON", true);
    return { ok: false, error: "unrecognized" };
  }

  let appliedCount = 0;
  let needsLineRerender = false;
  const posDirty = { code: false, clock: false, card: false };

  if (srcSettings) {
    const hasStageLayout = typeof srcSettings.stageLayout === "string" && VALID_STAGE_LAYOUTS.includes(srcSettings.stageLayout);

    for (const [prop, spec] of Object.entries(SETTINGS_SCHEMA)) {
      if (spec.preset === false || !Object.prototype.hasOwnProperty.call(srcSettings, prop)) continue;
      if (prop === "immersiveMode" && hasStageLayout) continue;
      const raw = srcSettings[prop];

      if (prop === "syncOffsetMs") {
        if (typeof raw === "number" && Number.isFinite(raw)) {
          saveSyncOffsetForActivePlayer(Math.max(-3000, Math.min(3000, raw)));
          appliedCount++;
        }
        continue;
      }

      if (spec.type === "url") {
        if (typeof raw === "string") {
          const trimmedUrl = raw.trim();
          if (trimmedUrl === "" || (/^https?:\/\//i.test(trimmedUrl) && trimmedUrl.length <= 2048)) {
            if (wpCustomBgObjectUrl && wpCustomBgObjectUrl !== trimmedUrl) {
              try { URL.revokeObjectURL(wpCustomBgObjectUrl); } catch (_) {}
              wpCustomBgObjectUrl = null;
            }
            wpCustomBgLabel = "";
            lsRemove("wp_custom_bg_label");
            settings.customBgUrl = trimmedUrl;
            lsSet(spec.key, trimmedUrl);
            appliedCount++;
          }
        }
        continue;
      }

      if (spec.type === "theme") {
        if (typeof raw === "string" && THEMES[raw]) {
          settings.theme = raw;
          lsSet(spec.key, raw);
          appliedCount++;
        }
        continue;
      }

      if (spec.type === "bool") {
        if (typeof raw === "boolean") {
          settings[prop] = raw;
          if (spec.key) lsSet(spec.key, raw);
          if (prop === "immersiveMode") {
            settings.stageLayout = raw ? "immersive" : "classic";
            lsSet("wp_stage_layout", settings.stageLayout);
          } else if (prop === "adaptiveScrim") {
            applyAdaptiveArtScrim(lastArtLuminance);
          }
          if (spec.rerender) needsLineRerender = true;
          appliedCount++;
        }
        continue;
      }

      if (spec.type === "enum") {
        const accepted = spec.accept || spec.values;
        if (typeof raw === "string" && accepted.includes(raw)) {
          settings[prop] = spec.norm ? spec.norm(raw) : raw;
          if (spec.key) lsSet(spec.key, settings[prop]);
          if (prop === "stageLayout") {
            settings.immersiveMode = settings.stageLayout === "immersive";
            lsSet("wp_immersive_mode", settings.immersiveMode);
          }
          if (spec.rerender) needsLineRerender = true;
          appliedCount++;
        }
        continue;
      }

      if (spec.type === "num" && typeof raw === "number" && Number.isFinite(raw)) {
        const min = spec.min !== undefined ? resolveSchemaBound(spec.min) : -Infinity;
        const max = spec.max !== undefined ? resolveSchemaBound(spec.max) : Infinity;
        const clamped = Math.max(min, Math.min(max, raw));
        settings[prop] = spec.round > 0 ? Number(clamped.toFixed(spec.round)) : Math.round(clamped);
        if (spec.key) lsSet(spec.key, settings[prop]);
        if (spec.posGroup) posDirty[spec.posGroup] = true;
        appliedCount++;
      }
    }
  }

  if (srcKeybinds) {
    let kbUpdated = false;
    Object.keys(DEFAULT_KEYBINDS).forEach((actKey) => {
      if (!Object.prototype.hasOwnProperty.call(srcKeybinds, actKey)) return;
      const kb = srcKeybinds[actKey];
      if (!kb || typeof kb !== "object" || Array.isArray(kb)) return;
      if (typeof kb.label !== "string" || !kb.label.trim() || kb.label.length > 32) return;
      if (typeof kb.key !== "string" || kb.key.length > 32) return;
      if (typeof kb.code !== "string" || kb.code.length > 32) return;
      userKeybinds[actKey] = {
        name: DEFAULT_KEYBINDS[actKey].name,
        label: kb.label.trim(),
        key: kb.key.toLowerCase(),
        code: kb.code,
        ctrl: Boolean(kb.ctrl),
        alt: Boolean(kb.alt),
        shift: Boolean(kb.shift),
        meta: Boolean(kb.meta)
      };
      kbUpdated = true;
      appliedCount++;
    });
    if (kbUpdated) {
      lsSet("wp_custom_keybinds", JSON.stringify(userKeybinds));
      renderKeybindsUI();
    }
  }

  if (appliedCount === 0) {
    showPresetFeedback("No valid preset fields found", true);
    return { ok: false, error: "empty-fields" };
  }

  if (settings.stageLayout !== "kinetic") clearKineticStage();
  applyTheme(settings.theme);
  applyPositionStyles();
  applyActiveLineOnlyUI();
  applyLyricRevealModeUI();
  applyVerticalFlowModeUI();
  updateEditFrameMetrics();
  applyEditStudioState();
  syncDrawerControlsUI();
  updateClock(true);
  updateDragCursors();
  if (posDirty.code) saveCodeNormalized();
  if (posDirty.clock) saveClockNormalized();
  if (posDirty.card) saveCardNormalized();
  if (needsLineRerender) rerenderActiveLyrics();
  else updateCachedLayoutMetrics();

  showPresetFeedback("Preset imported", false);
  return { ok: true, appliedCount };
}

function resetPositions() {
  settings.visualizerOffsetX = Math.round(window.innerWidth * 0.16) || 180;
  settings.visualizerOffsetY = 0;
  settings.visualizerScale = 0.95;
  settings.visualizerFontSize = 32;
  settings.clockOffsetX = Math.max(40, window.innerWidth - 320);
  settings.clockOffsetY = 36;
  settings.clockSize = 46;
  settings.cardOffsetX = 44;
  settings.cardOffsetY = 36;
  settings.showClock = true;
  savedNormPos.clockX = savedNormPos.clockY = null;
  savedNormPos.cardX = savedNormPos.cardY = null;
  savedNormPos.codeX = savedNormPos.codeY = null;
  applyPositionStyles();
  document.querySelectorAll("#group-code-preset .drawer-btn, #group-clock-preset .drawer-btn").forEach((b) => {
    b.classList.remove("is-active");
  });
  [
    "wp_show_clock", "wp_code_offset_x", "wp_code_offset_y", "wp_code_scale", "wp_code_font",
    "wp_clock_offset_x", "wp_clock_offset_y", "wp_clock_size", "wp_card_offset_x", "wp_card_offset_y",
    "wp_clock_norm_x", "wp_clock_norm_y", "wp_card_norm_x", "wp_card_norm_y", "wp_code_norm_x", "wp_code_norm_y"
  ].forEach(lsRemove);
  syncDrawerControlsUI();
}

function resetAllSettings() {
  const prevVideoBehavior = settings.videoBehavior;
  for (const [prop, spec] of Object.entries(SETTINGS_SCHEMA)) {
    if (spec.reset === false) continue;
    if (spec.key) lsRemove(spec.key);
    settings[prop] = resolveSchemaDefault(spec);
  }
  lsRemove("wp_player_sync_offsets");
  lsRemove("wp_custom_bg_label");
  mediaKindOverrides.clear();

  if (wpCustomBgObjectUrl) {
    try { URL.revokeObjectURL(wpCustomBgObjectUrl); } catch (_) {}
    wpCustomBgObjectUrl = null;
  }
  wpCustomBgLabel = "";
  const customBgUrlInput = document.getElementById("input-custom-bg-url");
  if (customBgUrlInput) customBgUrlInput.value = "";

  isManualLockScreenActive = false;
  clearKineticStage();
  applyAdaptiveArtScrim(0.35);
  syncActiveNeonGlowVars();
  loadSyncOffsetForPlayer(livePlayerState.sourceApp);
  resetPositions();
  applyTheme(settings.theme);
  applyActiveLineOnlyUI();
  applyLyricRevealModeUI();
  applyVerticalFlowModeUI();
  updateEditFrameMetrics();
  applyEditStudioState();
  syncDrawerControlsUI();
  updateClock(true);
  updateDragCursors();
  rerenderActiveLyrics();

  const curSig = (livePlayerState.title && livePlayerState.source === "smtc")
    ? `${livePlayerState.title}:::${livePlayerState.artist || "Unknown Artist"}`
    : "";
  if (curSig) {
    const wasVideoContent = livePlayerState.mediaKind === "video" && prevVideoBehavior !== "lyrics";
    applyEffectiveMediaKind(curSig, {
      forceRefetch: (wasVideoContent || livePlayerState.liveLines.length === 0) && livePlayerState.detectedMediaKind === "song"
    });
  }
  showHudToast("All settings reset", 1400);
}

function bindGlobalShortcuts() {
  window.addEventListener("keydown", (e) => {
    if (recordingActionKey) {
      if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        recordingActionKey = null;
        renderKeybindsUI();
        e.preventDefault();
        return;
      }
      if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
    }

    const wizModalEl = document.getElementById("setup-wizard-modal");
    if (wizModalEl && wizModalEl.classList.contains("is-open")) {
      if (e.key === "Escape") {
        e.preventDefault();
        window.closeSetupWizard(true);
      }
      return;
    }

    if (recordingActionKey) {
      e.preventDefault();
      e.stopPropagation();
      userKeybinds[recordingActionKey] = {
        name: DEFAULT_KEYBINDS[recordingActionKey]?.name || recordingActionKey,
        label: formatKeyDisplay(e),
        key: (e.key || "").toLowerCase(),
        code: e.code || "",
        ctrl: e.ctrlKey,
        alt: e.altKey,
        shift: e.shiftKey,
        meta: e.metaKey
      };
      lsSet("wp_custom_keybinds", JSON.stringify(userKeybinds));
      recordingActionKey = null;
      renderKeybindsUI();
      return;
    }

    const cmdPalEl = document.getElementById("wp-command-palette");
    if (cmdPalEl && cmdPalEl.classList.contains("is-open")) {
      if (e.key === "Escape" || matchesKeybind(e, userKeybinds.commandPalette)) {
        e.preventDefault();
        window.closeCommandPalette();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter") return;
    }

    const tag = (e.target?.tagName || "").toLowerCase();
    const isEditable = tag === "input" || tag === "textarea" || tag === "select" || Boolean(e.target?.isContentEditable);
    if (isEditable && e.key !== "Escape") return;

    // Escape dismisses modals in priority order: Command Palette -> Lockscreen -> Drawer -> Clean Feed
    if (e.key === "Escape") {
      if (cmdPalEl && cmdPalEl.classList.contains("is-open")) {
        e.preventDefault();
        window.closeCommandPalette();
      } else if (isManualLockScreenActive) {
        e.preventDefault();
        setManualLockScreen(false);
      } else if (drawer && drawer.classList.contains("is-open")) {
        e.preventDefault();
        closeDrawer();
      } else if (settings.cleanFeed) {
        e.preventDefault();
        setCleanFeed(false);
      }
      return;
    }

    if (matchesKeybind(e, userKeybinds.commandPalette)) {
      e.preventDefault();
      if (!e.repeat) window.toggleCommandPalette();
    } else if (matchesKeybind(e, userKeybinds.lockScreen)) {
      e.preventDefault();
      if (!e.repeat) setManualLockScreen(!isManualLockScreenActive);
    } else if (matchesKeybind(e, userKeybinds.toggleSettings)) {
      e.preventDefault();
      if (!e.repeat) toggleDrawer();
    } else if (matchesKeybind(e, userKeybinds.toggleCleanFeed)) {
      e.preventDefault();
      if (!e.repeat) setCleanFeed(!settings.cleanFeed);
    } else if (matchesKeybind(e, userKeybinds.toggleImmersive)) {
      e.preventDefault();
      if (!e.repeat) {
        setStageLayout(settings.stageLayout === "immersive" ? "classic" : "immersive");
        showHudToast(settings.immersiveMode ? "Immersive Album Mode" : "Classic Stage", 1200);
      }
    } else if (matchesKeybind(e, userKeybinds.toggleKinetic)) {
      e.preventDefault();
      if (!e.repeat) {
        const nextKinetic = settings.stageLayout !== "kinetic";
        setStageLayout(nextKinetic ? "kinetic" : "classic");
        showHudToast(nextKinetic ? "Kinetic 3D Stage" : "Classic Stage", 1200);
      }
    } else if (matchesKeybind(e, userKeybinds.cycleStage)) {
      e.preventDefault();
      if (!e.repeat) cycleStageLayout();
    } else if (matchesKeybind(e, userKeybinds.cycleVibe)) {
      e.preventDefault();
      if (!e.repeat) cycleVibePreset();
    } else if (matchesKeybind(e, userKeybinds.toggleClock)) {
      e.preventDefault();
      if (!e.repeat) {
        settings.showClock = !settings.showClock;
        applyPositionStyles();
      }
    } else if (matchesKeybind(e, userKeybinds.playPause)) {
      e.preventDefault();
      if (e.repeat) return;
      if (isDesktopApp && livePlayerState.source !== "manual" && livePlayerState.source !== "demo" && window.pywebview?.api?.media_command) {
        try { window.pywebview.api.media_command("play_pause")?.catch?.(() => {}); } catch (_) {}
      } else {
        livePlayerState.isPlaying = !livePlayerState.isPlaying;
        updateTrackCardStatus();
        scheduleRender();
      }
    } else if (matchesKeybind(e, userKeybinds.nextTrack) || (e.shiftKey && !e.ctrlKey && !e.altKey && (e.code === "ArrowRight" || e.key === "ArrowRight"))) {
      e.preventDefault();
      if (!e.repeat) triggerMediaTransport("next");
    } else if (matchesKeybind(e, userKeybinds.prevTrack) || (e.shiftKey && !e.ctrlKey && !e.altKey && (e.code === "ArrowLeft" || e.key === "ArrowLeft"))) {
      e.preventDefault();
      if (!e.repeat) triggerMediaTransport("previous");
    } else if (matchesKeybind(e, userKeybinds.cycleTheme)) {
      e.preventDefault();
      if (!e.repeat) cycleNextTheme();
    } else if (matchesKeybind(e, userKeybinds.resetPositions)) {
      e.preventDefault();
      if (!e.repeat) resetPositions();
    } else if (!e.ctrlKey && !e.altKey && !e.metaKey) {
      if (e.code === "BracketLeft" || e.key === "[") { e.preventDefault(); nudgeSyncOffset(-25); }
      else if (e.code === "BracketRight" || e.key === "]") { e.preventDefault(); nudgeSyncOffset(25); }
      else if (e.code === "Backslash" || e.key === "\\") { e.preventDefault(); nudgeSyncOffset(null, 0); }
    }
  });
}

function bindControls() {
  bindGlobalShortcuts();

  if (gearBtn) {
    gearBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
    gearBtn.addEventListener("mousedown", (e) => e.stopPropagation());
    gearBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleDrawer();
    });
  }
  closeBtn?.addEventListener("click", closeDrawer);
  doneBtn?.addEventListener("click", closeDrawer);

  document.getElementById("drawer-tabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".drawer-tab");
    if (btn?.dataset.tab) setActiveDrawerTab(btn.dataset.tab);
  });

  document.getElementById("btn-reset-keybinds")?.addEventListener("click", () => {
    userKeybinds = { ...DEFAULT_KEYBINDS };
    lsRemove("wp_custom_keybinds");
    recordingActionKey = null;
    renderKeybindsUI();
  });

  document.getElementById("btn-reset-positions")?.addEventListener("click", resetPositions);
  document.getElementById("btn-reset-all-settings")?.addEventListener("click", resetAllSettings);

  // Preset copy & import controls
  document.getElementById("btn-copy-preset")?.addEventListener("click", async () => {
    const jsonText = exportSettingsPresetJson();
    if (await copyTextToClipboard(jsonText)) {
      showPresetFeedback("Preset copied to clipboard", false);
    } else {
      const panel = document.getElementById("preset-import-panel");
      const input = document.getElementById("input-preset-json");
      if (panel) panel.style.display = "flex";
      if (input) { input.value = jsonText; input.focus(); input.select(); }
      showPresetFeedback("JSON ready below to copy", false);
    }
  });

  document.getElementById("btn-import-preset")?.addEventListener("click", () => {
    const panel = document.getElementById("preset-import-panel");
    const input = document.getElementById("input-preset-json");
    if (!panel) return;
    const opening = panel.style.display === "none" || !panel.style.display;
    panel.style.display = opening ? "flex" : "none";
    if (opening && input) { input.value = ""; input.focus(); }
  });

  document.getElementById("btn-apply-preset-json")?.addEventListener("click", () => {
    const input = document.getElementById("input-preset-json");
    const panel = document.getElementById("preset-import-panel");
    const res = importSettingsPreset(input ? input.value : "");
    if (res.ok) {
      if (input) input.value = "";
      if (panel) panel.style.display = "none";
    }
  });

  document.getElementById("btn-cancel-preset-json")?.addEventListener("click", () => {
    const panel = document.getElementById("preset-import-panel");
    const input = document.getElementById("input-preset-json");
    if (input) input.value = "";
    if (panel) panel.style.display = "none";
  });

  document.getElementById("input-preset-json")?.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      document.getElementById("btn-apply-preset-json")?.click();
    }
  });

  // Button groups
  bindBtnGroup("group-clock-format", "clock24", (v) => setClock24h(v === "24"));
  bindBtnGroup("group-vibe-presets", "vibe", (v) => applyVibePreset(v));
  bindBtnGroup("group-reveal-mode", "reveal", setLyricRevealMode);
  bindBtnGroup("group-vertical-flow", "vflow", setVerticalFlowMode);
  bindBtnGroup("group-backdrop-mode", "backdrop", setBackdropMode);
  bindBtnGroup("group-wave-style", "wavestyle", setWaveStyle);
  bindBtnGroup("group-frame-ratio", "frame", setFrameRatio);
  bindBtnGroup("group-frame-guide", "guide", (v) => setShowFrameGuide(v === "on"));
  bindBtnGroup("group-cinematic-fx", "cinematic", (v) => setCinematicFx(v === "on"));
  bindBtnGroup("group-clean-feed", "cleanfeed", (v) => setCleanFeed(v === "on"));
  bindBtnGroup("group-lyric-contrast", "contrast", setLyricContrast);
  bindBtnGroup("group-mini-song-card", "minicard", (v) => setMiniShowTrackCard(v === "on"));
  bindBtnGroup("group-mini-lyrics-only", "minilyricsonly", (v) => setMiniLyricsOnly(v === "on"));

  bindBtnGroup("group-tracking-mode", "tmode", (v) => {
    settings.wordTrackingMode = v;
    lsSet("wp_tracking_mode", v);
    setBtnGroupActive("group-tracking-mode", "tmode", v);
  });

  bindBtnGroup("group-tracking-toggle", "track", (v) => {
    settings.wordTracking = v === "on";
    lsSet("wp_word_tracking", settings.wordTracking);
    setBtnGroupActive("group-tracking-toggle", "track", v);
  });

  bindBtnGroup("group-allow-drag", "drag", (v) => {
    settings.allowDragging = v === "on";
    lsSet("wp_allow_dragging", settings.allowDragging);
    setBtnGroupActive("group-allow-drag", "drag", v);
    updateDragCursors();
  });

  bindBtnGroup("group-immersive-mode", "layout", (v, btn) => {
    const layout = v || (btn.dataset.immersive === "on" ? "immersive" : (btn.dataset.immersive === "kinetic" ? "kinetic" : "classic"));
    setStageLayout(layout);
  });

  bindBtnGroup("group-neon-border", "neonborder", (v) => {
    settings.neonBorder = normalizeNeonBorder(v);
    lsSet("wp_neon_border", settings.neonBorder);
    syncDrawerControlsUI();
    syncVibePresetUI();
  });

  bindBtnGroup("group-neon-style", "neonstyle", (v) => {
    settings.neonBorderStyle = normalizeNeonBorderStyle(v);
    lsSet("wp_neon_style", settings.neonBorderStyle);
    syncDrawerControlsUI();
  });

  bindBtnGroup("group-neon-color-mode", "neoncolor", (v) => {
    settings.neonColorMode = normalizeNeonColorMode(v);
    lsSet("wp_neon_color_mode", settings.neonColorMode);
    syncActiveNeonGlowVars();
    syncDrawerControlsUI();
  });

  bindBtnGroup("group-kinetic-mode", "kmode", (v) => {
    settings.kineticMode = normalizeKineticMode(v);
    lsSet("wp_kinetic_mode", settings.kineticMode);
    clearKineticStage();
    syncDrawerControlsUI();
    scheduleRender();
  });

  bindBtnGroup("group-kinetic-speed", "kspeed", (v) => {
    settings.kineticSpeed = normalizeKineticSpeed(v);
    lsSet("wp_kinetic_speed", settings.kineticSpeed);
    syncDrawerControlsUI();
  });

  bindBtnGroup("group-ken-burns", "kenburns", (v) => {
    settings.kenBurnsMotion = v === "on";
    lsSet("wp_ken_burns", settings.kenBurnsMotion);
    syncDrawerControlsUI();
  });

  bindBtnGroup("group-word-beat-bounce", "beatbounce", (v) => {
    settings.wordBeatBounce = v === "on";
    lsSet("wp_word_beat_bounce", settings.wordBeatBounce);
    syncDrawerControlsUI();
  });

  bindBtnGroup("group-idle-mode", "idlemode", (v) => {
    settings.idleMode = normalizeIdleMode(v);
    lsSet("wp_idle_mode", settings.idleMode);
    syncDrawerControlsUI();
    syncLockscreenState();
  });

  bindBtnGroup("group-ide-mode", "idemode", (v) => {
    settings.ideMode = v === "on";
    lsSet("wp_ide_mode", settings.ideMode);
    syncDrawerControlsUI();
    rerenderActiveLyrics();
  });

  bindBtnGroup("group-code-syntax", "syntax", (v) => {
    if (!VALID_CODE_SYNTAX_STYLES.includes(v)) return;
    settings.codeSyntaxStyle = v;
    lsSet("wp_code_syntax", v);
    syncDrawerControlsUI();
    rerenderActiveLyrics();
  });

  bindBtnGroup("group-font-family", "font", (v) => {
    if (!VALID_FONT_FAMILIES.includes(v)) return;
    settings.fontFamily = v;
    lsSet("wp_font_family", v);
    syncDrawerControlsUI();
    updateCachedLayoutMetrics();
  });

  bindBtnGroup("group-show-interlude", "interlude", (v) => {
    settings.showInterlude = v === "on";
    lsSet("wp_show_interlude", settings.showInterlude);
    syncDrawerControlsUI();
  });

  bindBtnGroup("group-interlude-timer", "itimer", (v) => {
    settings.showInterludeTimer = v === "on";
    lsSet("wp_show_interlude_timer", settings.showInterludeTimer);
    syncDrawerControlsUI();
  });

  bindBtnGroup("group-dir", "dir", (v) => {
    settings.textDirection = v;
    lsSet("wp_text_direction", v);
    setBtnGroupActive("group-dir", "dir", v);
    rerenderActiveLyrics();
    updateCachedLayoutMetrics();
  });

  bindBtnGroup("group-annotation", "amode", (v) => {
    settings.annotationMode = v;
    lsSet("wp_annotation_mode", v);
    setBtnGroupActive("group-annotation", "amode", v);
    rerenderActiveLyrics();
  });

  bindBtnGroup("group-adlib-mode", "adlib", (v) => {
    settings.adlibMode = ["separate", "hide", "inline"].includes(v) ? v : "separate";
    lsSet("wp_adlib_mode", settings.adlibMode);
    setBtnGroupActive("group-adlib-mode", "adlib", settings.adlibMode);
    rerenderActiveLyrics();
  });

  bindBtnGroup("group-bg-vocals", "bgvocals", (v) => {
    settings.showBackgroundVocals = v === "on";
    lsSet("wp_show_bg_vocals", settings.showBackgroundVocals);
    setBtnGroupActive("group-bg-vocals", "bgvocals", v);
    rerenderActiveLyrics();
  });

  bindBtnGroup("group-active-line-only", "activelive", (v) => {
    settings.activeLineOnly = v === "on";
    lsSet("wp_active_line_only", settings.activeLineOnly);
    applyActiveLineOnlyUI();
  });

  bindBtnGroup("group-theme", "theme", (v) => {
    applyTheme(v);
    lsSet("wp_theme", settings.theme);
  });

  bindBtnGroup("group-code-preset", "preset", (preset) => {
    setBtnGroupActive("group-code-preset", "preset", preset);
    if (preset === "center") { settings.visualizerOffsetX = 0; settings.visualizerOffsetY = 0; settings.visualizerScale = 1.0; }
    else if (preset === "right") { settings.visualizerOffsetX = Math.round(window.innerWidth * 0.16); settings.visualizerOffsetY = 0; settings.visualizerScale = 0.95; }
    else if (preset === "left") { settings.visualizerOffsetX = -Math.round(window.innerWidth * 0.16); settings.visualizerOffsetY = 0; settings.visualizerScale = 0.95; }
    else if (preset === "top") { settings.visualizerOffsetX = 0; settings.visualizerOffsetY = -Math.round(window.innerHeight * 0.15); }
    applyPositionStyles();
    lsSet("wp_code_offset_x", settings.visualizerOffsetX);
    lsSet("wp_code_offset_y", settings.visualizerOffsetY);
    lsSet("wp_code_scale", settings.visualizerScale);
    saveCodeNormalized();
  });

  bindBtnGroup("group-clock-preset", "cpreset", (cpreset) => {
    setBtnGroupActive("group-clock-preset", "cpreset", cpreset);
    if (cpreset === "top-left") { settings.showClock = true; settings.clockOffsetX = 44; settings.clockOffsetY = 36; }
    else if (cpreset === "top-right") { settings.showClock = true; settings.clockOffsetX = Math.max(40, window.innerWidth - 320); settings.clockOffsetY = 36; }
    else if (cpreset === "top-center") { settings.showClock = true; settings.clockOffsetX = (window.innerWidth / 2) - 140; settings.clockOffsetY = 36; }
    else if (cpreset === "bottom-right") { settings.showClock = true; settings.clockOffsetX = Math.max(40, window.innerWidth - 320); settings.clockOffsetY = window.innerHeight - 120; }
    else if (cpreset === "off") { settings.showClock = false; }
    applyPositionStyles();
    lsSet("wp_show_clock", settings.showClock);
    lsSet("wp_clock_offset_x", settings.clockOffsetX);
    lsSet("wp_clock_offset_y", settings.clockOffsetY);
    if (cpreset !== "off") saveClockNormalized();
  });

  // Visible elements grid
  document.getElementById("group-visible-elements")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-el]");
    const prop = btn?.dataset.el;
    const spec = prop ? SETTINGS_SCHEMA[prop] : null;
    if (!spec || spec.type !== "bool") return;
    settings[prop] = !(settings[prop] !== false);
    if (spec.key) lsSet(spec.key, settings[prop]);
    syncDrawerControlsUI();
    updateCachedLayoutMetrics();
  });

  // Video behavior & manual media kind override
  bindBtnGroup("group-video-behavior", "vbeh", (nextBeh) => {
    if (!VALID_VIDEO_BEHAVIORS.includes(nextBeh)) return;
    settings.videoBehavior = nextBeh;
    lsSet("wp_video_behavior", nextBeh);
    syncDrawerControlsUI();
    if (livePlayerState.title && livePlayerState.source === "smtc") {
      const curSig = `${livePlayerState.title}:::${livePlayerState.artist || "Unknown Artist"}`;
      applyEffectiveMediaKind(curSig, { forceRefetch: livePlayerState.mediaKind === "video" && nextBeh === "lyrics" });
    }
  });

  bindBtnGroup("group-media-kind-override", "mkind", (mode) => {
    if (livePlayerState.source !== "smtc" || !livePlayerState.title) return;
    const curSig = `${livePlayerState.title}:::${livePlayerState.artist || "Unknown Artist"}`;
    if (mode === "auto") {
      mediaKindOverrides.delete(curSig);
      showHudToast(`Auto-detected: ${livePlayerState.detectedMediaKind === "video" ? "Video" : "Song"}`, 1400);
    } else if (mode === "song" || mode === "video") {
      mediaKindOverrides.set(curSig, mode);
      showHudToast(mode === "song" ? "Marked as Song" : "Marked as Video", 1400);
    }
    applyEffectiveMediaKind(curSig, { forceRefetch: mode === "song" || (mode === "auto" && livePlayerState.detectedMediaKind === "song") });
  });

  const trackMediaKindBtn = document.getElementById("track-media-kind");
  if (trackMediaKindBtn) {
    trackMediaKindBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
    trackMediaKindBtn.addEventListener("mousedown", (e) => e.stopPropagation());
    trackMediaKindBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (livePlayerState.source !== "smtc" || !livePlayerState.title) return;
      const curSig = `${livePlayerState.title}:::${livePlayerState.artist || "Unknown Artist"}`;
      const nextKind = livePlayerState.mediaKind === "video" ? "song" : "video";
      mediaKindOverrides.set(curSig, nextKind);
      showHudToast(nextKind === "song" ? "Marked as Song — fetching lyrics..." : "Marked as Video", 1500);
      applyEffectiveMediaKind(curSig, { forceRefetch: nextKind === "song" });
    });
  }

  // Sliders
  bindSlider("slider-code-x", null, (v) => { settings.visualizerOffsetX = v; applyPositionStyles(); lsSet("wp_code_offset_x", v); saveCodeNormalized(); return v; });
  bindSlider("slider-code-y", null, (v) => { settings.visualizerOffsetY = v; applyPositionStyles(); lsSet("wp_code_offset_y", v); saveCodeNormalized(); return v; });
  bindSlider("slider-code-scale", null, (v) => { settings.visualizerScale = v; applyPositionStyles(); lsSet("wp_code_scale", v); return v; });
  bindSlider("slider-code-font", null, (v) => { settings.visualizerFontSize = v; applyPositionStyles(); updateCachedLayoutMetrics(); lsSet("wp_code_font", v); return v; });
  bindSlider("slider-clock-size", null, (v) => { settings.clockSize = v; applyPositionStyles(); lsSet("wp_clock_size", v); return v; });
  bindSlider("slider-sync-offset", null, (v) => { saveSyncOffsetForActivePlayer(Math.max(-3000, Math.min(3000, v || 0))); applySyncOffsetUI(); return settings.syncOffsetMs; });
  bindSlider("slider-rotX", "badge-rotX", (v) => { settings.rotX = v; lsSet("wp_rot_x", v); syncVibePresetUI(); return v; }, (v) => `${Math.round(v)}°`);
  bindSlider("slider-rotY", "badge-rotY", (v) => { settings.rotY = v; lsSet("wp_rot_y", v); syncVibePresetUI(); return v; }, (v) => `${Math.round(v)}°`);
  bindSlider("slider-zoom", "badge-zoom", (v) => { settings.wordZoomScale = v; lsSet("wp_word_zoom_scale", v); return v; }, (v) => `${v.toFixed(2)}x`);
  bindSlider("slider-wave", "badge-wave", (v) => { settings.waveAmplitude = v; lsSet("wp_wave_amplitude", v); return v; }, (v) => `${v.toFixed(2)}x`);
  bindSlider("slider-dof-intensity", null, (v) => { settings.dofIntensity = Number(Math.max(0, Math.min(2, v || 0)).toFixed(2)); lsSet("wp_dof_intensity", settings.dofIntensity); syncDrawerControlsUI(); return settings.dofIntensity; });
  bindSlider("slider-glow-intensity", null, (v) => { settings.glowIntensity = Number(Math.max(0.2, Math.min(2.5, v || 1)).toFixed(2)); lsSet("wp_glow_intensity", settings.glowIntensity); syncDrawerControlsUI(); return settings.glowIntensity; });
  bindSlider("slider-interlude-threshold", "badge-interlude-threshold", (v) => { settings.interludeThresholdSec = Number(Math.max(1.0, Math.min(15.0, v || 3.5)).toFixed(1)); lsSet("wp_interlude_threshold", settings.interludeThresholdSec); return settings.interludeThresholdSec; }, (v) => `${v.toFixed(1)}s`);
  bindSlider("slider-custom-bg-opacity", null, (v) => { settings.customBgOpacity = v || 0.6; lsSet("wp_custom_bg_opacity", settings.customBgOpacity); applyCustomBackground(); return settings.customBgOpacity; });
  bindSlider("slider-custom-bg-blur", null, (v) => { settings.customBgBlur = v || 0; lsSet("wp_custom_bg_blur", settings.customBgBlur); applyCustomBackground(); return settings.customBgBlur; });
  bindSlider("slider-artwork-bg-opacity", null, (v) => { settings.artworkBgOpacity = Number.isFinite(v) ? Math.max(0.20, Math.min(1, v)) : 0.82; lsSet("wp_artwork_bg_opacity", settings.artworkBgOpacity); applyCustomBackground(); return settings.artworkBgOpacity; });
  bindSlider("slider-artwork-bg-blur", null, (v) => { settings.artworkBgBlur = Number.isFinite(v) ? Math.max(0, Math.min(48, v)) : 0; lsSet("wp_artwork_bg_blur", settings.artworkBgBlur); applyCustomBackground(); return settings.artworkBgBlur; });

  document.getElementById("btn-sync-nudge-back")?.addEventListener("click", () => nudgeSyncOffset(-50));
  document.getElementById("btn-sync-nudge-fwd")?.addEventListener("click", () => nudgeSyncOffset(50));
  document.getElementById("btn-sync-nudge-reset")?.addEventListener("click", () => nudgeSyncOffset(0, 0));

  // Lockscreen controls
  document.getElementById("btn-trigger-lockscreen")?.addEventListener("click", () => setManualLockScreen(true));
  document.getElementById("lockscreen-prev-btn")?.addEventListener("click", (e) => { e.stopPropagation(); triggerMediaTransport("previous"); });
  document.getElementById("lockscreen-play-btn")?.addEventListener("click", (e) => { e.stopPropagation(); triggerMediaTransport("play_pause"); });
  document.getElementById("lockscreen-next-btn")?.addEventListener("click", (e) => { e.stopPropagation(); triggerMediaTransport("next"); });
  document.getElementById("lockscreen-card")?.addEventListener("click", (e) => {
    if (!e.target.closest(".lockscreen-pill") && isManualLockScreenActive) setManualLockScreen(false);
  });

  // Manual search, demo & Cider token
  const triggerSearch = () => {
    const title = document.getElementById("input-search-song")?.value?.trim();
    const artist = document.getElementById("input-search-artist")?.value?.trim();
    if (title) playSearchedTrack(title, artist);
  };
  document.getElementById("btn-fetch-search")?.addEventListener("click", triggerSearch);
  document.getElementById("input-search-song")?.addEventListener("keydown", (e) => { if (e.key === "Enter") triggerSearch(); });
  document.getElementById("btn-cycle-demo")?.addEventListener("click", () => advanceDemoTrack(1));

  document.getElementById("input-cider-token")?.addEventListener("change", (e) => {
    settings.ciderToken = e.target.value.trim();
    lsSet("cider_api_token", settings.ciderToken);
    pollCiderLiveState();
  });

  // Custom background upload & drag-and-drop
  const fileInput = document.getElementById("input-custom-bg-file");
  const dropzone = document.getElementById("custom-bg-dropzone");
  document.getElementById("btn-upload-custom-bg")?.addEventListener("click", () => fileInput?.click());
  dropzone?.addEventListener("click", () => fileInput?.click());
  dropzone?.addEventListener("dragover", (e) => { e.preventDefault(); dropzone.classList.add("is-dragover"); });
  dropzone?.addEventListener("dragleave", () => dropzone.classList.remove("is-dragover"));
  dropzone?.addEventListener("drop", (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropzone.classList.remove("is-dragover");
    const file = e.dataTransfer?.files?.[0];
    if (file) loadCustomBgFile(file);
  });

  window.addEventListener("dragover", (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) {
      e.preventDefault();
      if (dropzone) dropzone.classList.add("is-dragover");
    }
  });
  window.addEventListener("dragleave", (e) => {
    if (e.relatedTarget === null && dropzone) dropzone.classList.remove("is-dragover");
  });
  window.addEventListener("drop", (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    const isMedia = Boolean(file.type && (file.type.startsWith("image/") || file.type.startsWith("video/")))
      || /\.(png|jpe?g|webp|gif|bmp|avif|mp4|webm|ogg|mov)$/i.test(file.name || "");
    if (!isMedia) return;
    e.preventDefault();
    if (dropzone) dropzone.classList.remove("is-dragover");
    loadCustomBgFile(file);
  });

  fileInput?.addEventListener("change", (ev) => {
    const file = ev.target?.files?.[0];
    if (file) loadCustomBgFile(file);
    ev.target.value = "";
  });

  document.getElementById("btn-apply-custom-bg-url")?.addEventListener("click", () => {
    const url = (document.getElementById("input-custom-bg-url")?.value || "").trim();
    if (url) setCustomBackground(url, /\.(mp4|webm|ogg|mov)(\?|$)/i.test(url) ? "video" : "image", "");
  });

  document.getElementById("btn-clear-custom-bg")?.addEventListener("click", () => {
    if (wpCustomBgObjectUrl) { try { URL.revokeObjectURL(wpCustomBgObjectUrl); } catch (_) {} wpCustomBgObjectUrl = null; }
    settings.customBgUrl = "";
    settings.customBgType = "image";
    wpCustomBgLabel = "";
    lsRemove("wp_custom_bg_url");
    lsRemove("wp_custom_bg_label");
    const inp = document.getElementById("input-custom-bg-url");
    if (inp) inp.value = "";
    applyCustomBackground();
  });

  // Idle pill demo button
  document.getElementById("btn-idle-play-demo")?.addEventListener("click", () => {
    const track = DEMO_PLAYLIST[demoIndex] || DEMO_PLAYLIST[0];
    if (!track) return;
    lyricsFetchSeq++;
    livePlayerState.source = "manual";
    livePlayerState.sourceApp = "";
    livePlayerState.detectedMediaKind = "song";
    livePlayerState.mediaKind = "song";
    livePlayerState.title = track.title;
    livePlayerState.artist = track.artist;
    livePlayerState.isLiveSynced = true;
    livePlayerState.isPlaying = true;
    livePlayerState.liveLines = track.lines;
    livePlayerState.currentTime = 0;
    livePlayerState.duration = track.lines.length ? Number(track.lines[track.lines.length - 1].end) || 20 : 20;
    lastFetchedTrackSig = `demo::${demoIndex}`;
    applyRtlDirectionForLines(track.lines, (l) => (l.words || []).join(" "));
    renderLinesToDOM(track.lines, isRtlSong);
    document.getElementById("track-title").textContent = track.title;
    document.getElementById("track-artist").textContent = track.artist;
    updateTrackCardStatus();
    scheduleRender();
  });
}

function initDrawerSearch() {
  const searchInput = document.getElementById("drawer-search-input");
  const clearBtn = document.getElementById("drawer-search-clear");
  const emptyEl = document.getElementById("drawer-search-empty");
  if (!searchInput || !drawer) return;

  function applyDrawerSearch(rawQuery) {
    const q = String(rawQuery || "").trim().toLowerCase();
    if (clearBtn) clearBtn.classList.toggle("is-visible", q.length > 0);
    drawer.classList.toggle("is-searching", q.length > 0);

    const containers = drawer.querySelectorAll(".drawer-card, details.drawer-accordion");
    if (!q) {
      containers.forEach((c) => {
        c.classList.remove("is-search-hidden");
        c.querySelectorAll(".drawer-row").forEach((r) => r.classList.remove("is-search-hidden"));
        if (c.dataset.searchWasOpen !== undefined) {
          c.open = c.dataset.searchWasOpen === "true";
          delete c.dataset.searchWasOpen;
        }
      });
      if (emptyEl) emptyEl.classList.remove("is-visible");
      return;
    }

    let totalMatches = 0;
    containers.forEach((c) => {
      if (c.tagName === "DETAILS" && c.dataset.searchWasOpen === undefined) {
        c.dataset.searchWasOpen = String(Boolean(c.open));
      }
      const headerText = (c.querySelector(".drawer-card-title")?.textContent || "").toLowerCase();
      const containerMatches = headerText.includes(q);
      const rows = Array.from(c.querySelectorAll(".drawer-row"));
      let anyRowMatch = false;
      rows.forEach((r) => {
        const rowMatch = containerMatches || (r.textContent || "").toLowerCase().includes(q);
        r.classList.toggle("is-search-hidden", !rowMatch);
        if (rowMatch) anyRowMatch = true;
      });
      const showContainer = containerMatches || anyRowMatch || (rows.length === 0 && (c.textContent || "").toLowerCase().includes(q));
      c.classList.toggle("is-search-hidden", !showContainer);
      if (showContainer) {
        totalMatches++;
        if (c.tagName === "DETAILS") c.open = true;
      }
    });
    if (emptyEl) emptyEl.classList.toggle("is-visible", totalMatches === 0);
  }

  searchInput.addEventListener("input", () => applyDrawerSearch(searchInput.value));
  clearBtn?.addEventListener("click", () => {
    searchInput.value = "";
    applyDrawerSearch("");
    searchInput.focus();
  });
}

function initCommandPalette() {
  const paletteEl = document.getElementById("wp-command-palette");
  const inputEl = document.getElementById("wp-cmd-input");
  const listEl = document.getElementById("wp-cmd-list");
  if (!paletteEl || !inputEl || !listEl) return;

  let filteredItems = [];
  let selectedIdx = 0;

  function buildItems() {
    const items = [];
    Object.keys(VIBE_PRESETS).forEach((key) => {
      const p = VIBE_PRESETS[key];
      items.push({ id: `vibe:${key}`, cat: "Vibe", label: p.label, badge: isVibePresetMatched(p) ? "Active" : "", kbd: "", run: () => applyVibePreset(key) });
    });
    [
      { id: "classic", label: "Classic 3D Stage" },
      { id: "immersive", label: "Immersive Album Stage", kbd: "I" },
      { id: "kinetic", label: "Kinetic 3D Stage", kbd: "K" }
    ].forEach((s) => {
      items.push({
        id: `stage:${s.id}`, cat: "Stage", label: s.label,
        badge: settings.stageLayout === s.id ? "Active" : "", kbd: s.kbd || "",
        run: () => { setStageLayout(s.id); showHudToast(`Stage: ${s.label}`, 1300); }
      });
    });
    Object.keys(THEMES).forEach((tKey) => {
      const label = tKey === "default" ? "Song / Default" : (tKey === "tokyoNight" ? "Tokyo Night" : (tKey.charAt(0).toUpperCase() + tKey.slice(1)));
      items.push({
        id: `theme:${tKey}`, cat: "Theme", label,
        badge: settings.theme === tKey ? "Active" : "", kbd: "",
        run: () => { applyTheme(tKey); lsSet("wp_theme", tKey); showHudToast(`Theme: ${label}`, 1300); }
      });
    });
    [
      { id: "ambient", label: "Waves Backdrop" },
      { id: "artwork", label: "Album Art Backdrop" },
      { id: "vignette", label: "Vignette Backdrop" },
      { id: "simple", label: "Simple Dark Backdrop" },
      { id: "custom", label: "Custom Image / Video" },
      { id: "black", label: "Solid Black" },
      { id: "green", label: "Chroma Green" },
      { id: "blue", label: "Chroma Blue" }
    ].forEach((b) => {
      items.push({
        id: `backdrop:${b.id}`, cat: "Backdrop", label: b.label,
        badge: settings.backdropMode === b.id ? "Active" : "", kbd: "",
        run: () => { setBackdropMode(b.id); showHudToast(`Backdrop: ${b.label}`, 1300); }
      });
    });
    [
      { id: "waves", label: "Waves Visualizer" },
      { id: "bars", label: "Spectrum Bars Visualizer" },
      { id: "halo", label: "Halo Ring Visualizer" }
    ].forEach((w) => {
      items.push({
        id: `wave:${w.id}`, cat: "Wave", label: w.label,
        badge: settings.waveStyle === w.id ? "Active" : "", kbd: "",
        run: () => { setWaveStyle(w.id); showHudToast(`Visualizer: ${w.label}`, 1300); }
      });
    });
    [
      { id: "highlight", label: "Reveal: Word Highlight" },
      { id: "typewriter", label: "Reveal: Live Typewriter" }
    ].forEach((r) => {
      items.push({
        id: `reveal:${r.id}`, cat: "Reveal", label: r.label,
        badge: settings.lyricRevealMode === r.id ? "Active" : "", kbd: "",
        run: () => { setLyricRevealMode(r.id); showHudToast(r.label, 1300); }
      });
    });
    [
      { id: "phrase", label: "Kinetic Pacing: Phrase (2-4 words)" },
      { id: "line", label: "Kinetic Pacing: Full Line" }
    ].forEach((km) => {
      items.push({
        id: `kmode:${km.id}`, cat: "Kinetic", label: km.label,
        badge: settings.kineticMode === km.id ? "Active" : "", kbd: "",
        run: () => {
          settings.kineticMode = km.id;
          lsSet("wp_kinetic_mode", km.id);
          clearKineticStage();
          syncDrawerControlsUI();
          showHudToast(km.label, 1300);
        }
      });
    });
    items.push(
      { id: "act:lock", cat: "Action", label: isManualLockScreenActive ? "Unlock Screen" : "Lock Screen", kbd: "Ctrl+Alt+S", run: () => setManualLockScreen(!isManualLockScreenActive) },
      { id: "act:clean", cat: "Action", label: settings.cleanFeed ? "Exit Clean Feed" : "Clean Feed", kbd: "E", run: () => setCleanFeed(!settings.cleanFeed) },
      { id: "act:nudge-back", cat: "Action", label: "Nudge Sync -25ms", kbd: "[", run: () => nudgeSyncOffset(-25) },
      { id: "act:nudge-fwd", cat: "Action", label: "Nudge Sync +25ms", kbd: "]", run: () => nudgeSyncOffset(25) },
      { id: "act:nudge-reset", cat: "Action", label: "Reset Sync Offset (0ms)", kbd: "\\", run: () => nudgeSyncOffset(0, 0) },
      { id: "act:copy-preset", cat: "Action", label: "Copy Preset JSON", kbd: "", run: () => document.getElementById("btn-copy-preset")?.click() },
      { id: "act:reset-pos", cat: "Action", label: "Reset Layout Positions", kbd: "R", run: resetPositions },
      { id: "act:settings", cat: "Action", label: "Open Settings Drawer", kbd: "S", run: toggleDrawer }
    );
    return items;
  }

  function renderList() {
    const q = (inputEl.value || "").trim().toLowerCase();
    const terms = q ? q.split(/\s+/).filter(Boolean) : [];
    const all = buildItems();
    filteredItems = terms.length === 0
      ? all
      : all.filter((it) => {
          const hay = `${it.cat} ${it.label}`.toLowerCase();
          return terms.every((t) => hay.includes(t));
        });
    if (selectedIdx >= filteredItems.length) selectedIdx = Math.max(0, filteredItems.length - 1);
    listEl.innerHTML = "";
    if (!filteredItems.length) {
      const emp = document.createElement("div");
      emp.className = "wp-cmd-empty";
      emp.textContent = "No matching commands";
      listEl.appendChild(emp);
      return;
    }

    const frag = document.createDocumentFragment();
    filteredItems.forEach((item, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wp-cmd-item" + (idx === selectedIdx ? " is-selected" : "");
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", idx === selectedIdx ? "true" : "false");

      const left = document.createElement("span");
      left.className = "wp-cmd-item-left";
      const cat = document.createElement("span");
      cat.className = "wp-cmd-cat";
      cat.textContent = item.cat;
      const lbl = document.createElement("span");
      lbl.className = "wp-cmd-label";
      lbl.textContent = item.label;
      left.appendChild(cat);
      left.appendChild(lbl);

      const right = document.createElement("span");
      right.className = "wp-cmd-right";
      if (item.badge) {
        const b = document.createElement("span");
        b.className = "wp-cmd-badge";
        b.textContent = item.badge;
        right.appendChild(b);
      }
      if (item.kbd) {
        const k = document.createElement("span");
        k.className = "wp-cmd-kbd";
        k.textContent = item.kbd;
        right.appendChild(k);
      }

      btn.appendChild(left);
      btn.appendChild(right);
      btn.addEventListener("click", (e) => {
        selectedIdx = idx;
        item.run();
        if (e.shiftKey) renderList();
        else window.closeCommandPalette();
      });
      frag.appendChild(btn);
    });
    listEl.appendChild(frag);
  }

  window.openCommandPalette = function() {
    if (settings.cleanFeed || currentDesktopMode === "overlay") return false;
    paletteEl.classList.add("is-open");
    inputEl.value = "";
    selectedIdx = 0;
    renderList();
    requestAnimationFrame(() => inputEl.focus());
    return true;
  };

  window.closeCommandPalette = function() {
    paletteEl.classList.remove("is-open");
  };

  window.toggleCommandPalette = function() {
    if (paletteEl.classList.contains("is-open")) {
      window.closeCommandPalette();
      return false;
    }
    return window.openCommandPalette();
  };

  inputEl.addEventListener("input", () => { selectedIdx = 0; renderList(); });
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" && filteredItems.length) {
      e.preventDefault();
      selectedIdx = (selectedIdx + 1) % filteredItems.length;
      renderList();
      listEl.children[selectedIdx]?.scrollIntoView?.({ block: "nearest" });
    } else if (e.key === "ArrowUp" && filteredItems.length) {
      e.preventDefault();
      selectedIdx = (selectedIdx - 1 + filteredItems.length) % filteredItems.length;
      renderList();
      listEl.children[selectedIdx]?.scrollIntoView?.({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      const chosen = filteredItems[selectedIdx];
      if (chosen) {
        chosen.run();
        if (e.shiftKey) renderList();
        else window.closeCommandPalette();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      window.closeCommandPalette();
    }
  });
  paletteEl.addEventListener("click", (e) => {
    if (e.target === paletteEl) window.closeCommandPalette();
  });
}
