// Safe localStorage wrappers (WebView/sandboxed origins can throw on quota or policy)
function lsGet(key, fallback = null) {
  try {
    const val = localStorage.getItem(key);
    return val === null ? fallback : val;
  } catch (_) {
    return fallback;
  }
}

function lsSet(key, val) {
  try {
    localStorage.setItem(key, String(val));
  } catch (_) {}
}

function lsRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch (_) {}
}

function readStoredNum(key, fallback) {
  const raw = lsGet(key, null);
  if (raw === null || raw === "") return fallback;
  const v = parseFloat(raw);
  return Number.isFinite(v) ? v : fallback;
}

function makeEnumNormalizer(validList, fallback, { aliases = null, allowIndex = false } = {}) {
  return function normalize(val) {
    if (allowIndex && typeof val === "number" && val >= 0 && val < validList.length) {
      return validList[val];
    }
    if (typeof val === "string") {
      const s = val.trim().toLowerCase();
      if (allowIndex && /^\d+$/.test(s)) {
        const idx = parseInt(s, 10);
        if (idx >= 0 && idx < validList.length) return validList[idx];
      }
      if (aliases && Object.prototype.hasOwnProperty.call(aliases, s)) return aliases[s];
      if (validList.includes(s)) return s;
    }
    return fallback;
  };
}

const VALID_BACKDROP_MODES = ["ambient", "vignette", "black", "green", "blue", "simple", "custom", "artwork"];
const VALID_WAVE_STYLES = ["waves", "bars", "halo"];
const VALID_FRAME_RATIOS = ["off", "9:16", "16:9", "1:1"];
const VALID_REVEAL_MODES = ["highlight", "typewriter"];
const VALID_VERTICAL_FLOW_MODES = ["centered", "clamped"];
const VALID_STAGE_LAYOUTS = ["classic", "immersive", "kinetic"];
const VALID_KINETIC_MODES = ["phrase", "line"];
const VALID_KINETIC_SPEEDS = ["chill", "normal", "snappy"];
const VALID_NEON_BORDERS = ["off", "subtle", "vibrant"];
const VALID_NEON_BORDER_STYLES = ["steady", "breathe", "orbit", "dual-orbit", "pulse", "sweep", "corners", "prism"];
const VALID_NEON_COLOR_MODES = ["contrast", "theme"];
const VALID_IDLE_MODES = ["off", "lock", "screensaver"];
const VALID_CODE_SYNTAX_STYLES = ["ide", "oop", "loops", "python", "javascript", "dict", "chain", "classic"];
const VALID_FONT_FAMILIES = ["mono", "sans", "serif", "rounded"];
const VALID_VIDEO_BEHAVIORS = ["hide", "info", "lyrics"];
const VALID_LYRIC_CONTRASTS = ["standard", "crisp", "high", "pill"];

const normalizeStageLayout = makeEnumNormalizer(VALID_STAGE_LAYOUTS, "classic", { aliases: { on: "immersive" } });
const normalizeKineticMode = makeEnumNormalizer(VALID_KINETIC_MODES, "phrase", { aliases: { word: "phrase" } });
const normalizeKineticSpeed = makeEnumNormalizer(VALID_KINETIC_SPEEDS, "normal");
const normalizeNeonBorder = makeEnumNormalizer(VALID_NEON_BORDERS, "off");
const normalizeNeonBorderStyle = makeEnumNormalizer(VALID_NEON_BORDER_STYLES, "breathe");
const normalizeNeonColorMode = makeEnumNormalizer(VALID_NEON_COLOR_MODES, "contrast", { aliases: { album: "contrast" } });
const normalizeIdleMode = makeEnumNormalizer(VALID_IDLE_MODES, "off");
const normalizeLyricRevealMode = makeEnumNormalizer(VALID_REVEAL_MODES, "highlight", { aliases: { "live typewriter": "typewriter" }, allowIndex: true });
const normalizeVerticalFlowMode = makeEnumNormalizer(VALID_VERTICAL_FLOW_MODES, "centered", { aliases: { "limited drift": "clamped", "always centered": "centered" }, allowIndex: true });
const normalizeBackdropMode = makeEnumNormalizer(VALID_BACKDROP_MODES, "ambient", { allowIndex: true });
const normalizeWaveStyle = makeEnumNormalizer(VALID_WAVE_STYLES, "waves", { allowIndex: true });
const normalizeLyricContrast = makeEnumNormalizer(VALID_LYRIC_CONTRASTS, "standard");
const normalizeFrameRatio = makeEnumNormalizer(VALID_FRAME_RATIOS, "off", { allowIndex: true });

function isSolidBackdrop(mode) {
  return mode === "black" || mode === "green" || mode === "blue";
}

const FONT_FAMILY_MAP = {
  mono: '"SF Mono", "JetBrains Mono", "Fira Code", Menlo, Monaco, "Cascadia Code", Consolas, "Vazirmatn", "Sahel", "Segoe UI", sans-serif',
  sans: '"Inter", "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", "Vazirmatn", sans-serif',
  serif: '"Georgia", "Times New Roman", "Cambria", "Vazirmatn", serif',
  rounded: '"Segoe UI Variable", "SF Pro Rounded", "Quicksand", "Nunito", "Vazirmatn", system-ui, sans-serif'
};

const DEFAULT_PLAYER_SYNC_OFFSETS = {
  "Apple Music": 250
};

const EDIT_FRAME_RATIO_MAP = { "9:16": 9 / 16, "16:9": 16 / 9, "1:1": 1.0 };

const VIBE_PRESETS = {
  "cyberpunk-neon": {
    label: "Cyberpunk Neon",
    stageLayout: "classic",
    neonBorder: "off",
    theme: "cyber",
    lyricRevealMode: "highlight",
    verticalFlowMode: "centered",
    backdropMode: "ambient",
    rotX: 16,
    rotY: -14,
    cinematicFx: true
  },
  "minimal-studio": {
    label: "Minimal Studio",
    stageLayout: "classic",
    neonBorder: "off",
    theme: "monokai",
    lyricRevealMode: "highlight",
    verticalFlowMode: "centered",
    backdropMode: "simple",
    rotX: 0,
    rotY: 0,
    cinematicFx: false
  },
  "lofi-typewriter": {
    label: "Lo-Fi Typewriter",
    stageLayout: "classic",
    neonBorder: "off",
    theme: "default",
    lyricRevealMode: "typewriter",
    verticalFlowMode: "clamped",
    backdropMode: "vignette",
    rotX: 8,
    rotY: -6,
    cinematicFx: true
  },
  "cinematic-clean": {
    label: "Cinematic Clean",
    stageLayout: "classic",
    neonBorder: "off",
    theme: "default",
    lyricRevealMode: "highlight",
    verticalFlowMode: "centered",
    backdropMode: "vignette",
    rotX: 14,
    rotY: -12,
    cinematicFx: true
  },
  "kinetic-neon": {
    label: "Kinetic Neon",
    stageLayout: "kinetic",
    kineticMode: "phrase",
    kineticSpeed: "normal",
    neonBorder: "vibrant",
    neonBorderStyle: "orbit",
    neonColorMode: "contrast",
    theme: "synthwave",
    lyricRevealMode: "highlight",
    verticalFlowMode: "centered",
    backdropMode: "artwork",
    rotX: 0,
    rotY: 0,
    cinematicFx: true,
    wordBeatBounce: true,
    fontFamily: "sans",
    ideMode: false
  }
};

const DEFAULT_KEYBINDS = {
  commandPalette: { label: "Ctrl + K", key: "k", code: "KeyK", ctrl: true, alt: false, shift: false, meta: false, name: "Command Palette" },
  toggleSettings: { label: "S", key: "s", code: "KeyS", ctrl: false, alt: false, shift: false, name: "Toggle Settings" },
  toggleCleanFeed: { label: "E", key: "e", code: "KeyE", ctrl: false, alt: false, shift: false, meta: false, name: "Clean Feed" },
  toggleImmersive: { label: "I", key: "i", code: "KeyI", ctrl: false, alt: false, shift: false, meta: false, name: "Immersive Album" },
  toggleKinetic: { label: "K", key: "k", code: "KeyK", ctrl: false, alt: false, shift: false, meta: false, name: "Kinetic 3D Stage" },
  cycleStage: { label: "Shift + G", key: "g", code: "KeyG", ctrl: false, alt: false, shift: true, meta: false, name: "Cycle Stage Layout" },
  cycleVibe: { label: "V", key: "v", code: "KeyV", ctrl: false, alt: false, shift: false, meta: false, name: "Cycle Vibe Preset" },
  lockScreen: { label: "Ctrl + Alt + S", key: "s", code: "KeyS", ctrl: true, alt: true, shift: false, meta: false, name: "Lock / Unlock Screen" },
  toggleClock: { label: "C", key: "c", code: "KeyC", ctrl: false, alt: false, shift: false, name: "Toggle Clock" },
  playPause: { label: "Space", key: " ", code: "Space", ctrl: false, alt: false, shift: false, name: "Play / Pause" },
  nextTrack: { label: "→", key: "arrowright", code: "ArrowRight", ctrl: false, alt: false, shift: false, name: "Next Track" },
  prevTrack: { label: "←", key: "arrowleft", code: "ArrowLeft", ctrl: false, alt: false, shift: false, name: "Previous Track" },
  cycleTheme: { label: "T", key: "t", code: "KeyT", ctrl: false, alt: false, shift: false, name: "Cycle Theme" },
  resetPositions: { label: "R", key: "r", code: "KeyR", ctrl: false, alt: false, shift: false, name: "Reset Layout" }
};

let userKeybinds = { ...DEFAULT_KEYBINDS };
(() => {
  const raw = lsGet("wp_custom_keybinds");
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        userKeybinds = Object.assign({}, DEFAULT_KEYBINDS, parsed);
      }
    } catch (_) {}
  }
  Object.keys(DEFAULT_KEYBINDS).forEach((k) => {
    if (!userKeybinds[k] || !userKeybinds[k].label || !userKeybinds[k].name) {
      userKeybinds[k] = { ...DEFAULT_KEYBINDS[k] };
    }
  });
})();

let recordingActionKey = null;

function formatKeyDisplay(e) {
  const parts = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Cmd");

  const special = { Space: "Space", ArrowRight: "→", ArrowLeft: "←", ArrowUp: "↑", ArrowDown: "↓" };
  let keyName = special[e.code] || (e.key === " " ? "Space" : e.key);
  if (keyName.length === 1) keyName = keyName.toUpperCase();

  parts.push(keyName);
  return parts.join(" + ");
}

function matchesKeybind(e, kb) {
  if (!kb) return false;
  const keyLower = (e.key || "").toLowerCase();
  if (!(kb.code && e.code === kb.code) && !(kb.key && keyLower === kb.key.toLowerCase())) return false;
  if (Boolean(e.ctrlKey || e.metaKey) !== Boolean(kb.ctrl || kb.meta)) return false;
  if (Boolean(e.altKey) !== Boolean(kb.alt)) return false;
  if (Boolean(e.shiftKey) !== Boolean(kb.shift)) return false;
  return true;
}

// Single schema driving hydration, preset export/import, and full reset
const SETTINGS_SCHEMA = {
  theme: { key: "wp_theme", type: "theme", def: "default" },
  lyricContrast: { key: "wp_lyric_contrast", type: "enum", values: VALID_LYRIC_CONTRASTS, norm: normalizeLyricContrast, def: "standard" },
  stageLayout: { key: "wp_stage_layout", type: "enum", values: VALID_STAGE_LAYOUTS, norm: normalizeStageLayout, def: "classic" },
  immersiveMode: { key: "wp_immersive_mode", type: "bool", def: false },
  kineticMode: { key: "wp_kinetic_mode", type: "enum", values: VALID_KINETIC_MODES, accept: ["phrase", "line", "word"], norm: normalizeKineticMode, def: "phrase" },
  kineticSpeed: { key: "wp_kinetic_speed", type: "enum", values: VALID_KINETIC_SPEEDS, norm: normalizeKineticSpeed, def: "normal" },
  neonBorder: { key: "wp_neon_border", type: "enum", values: VALID_NEON_BORDERS, norm: normalizeNeonBorder, def: "off" },
  neonBorderStyle: { key: "wp_neon_style", type: "enum", values: VALID_NEON_BORDER_STYLES, norm: normalizeNeonBorderStyle, def: "breathe" },
  neonColorMode: { key: "wp_neon_color_mode", type: "enum", values: VALID_NEON_COLOR_MODES, accept: ["album", "contrast", "theme"], norm: normalizeNeonColorMode, def: "contrast" },
  kenBurnsMotion: { key: "wp_ken_burns", type: "bool", def: true },
  adaptiveScrim: { key: "wp_adaptive_scrim", type: "bool", def: true },
  energyEmphasis: { key: "wp_energy_emphasis", type: "bool", def: true },
  showHudToasts: { key: "wp_show_hud_toasts", type: "bool", def: true },
  idleMode: { key: "wp_idle_mode", type: "enum", values: VALID_IDLE_MODES, norm: normalizeIdleMode, def: "off" },
  wordBeatBounce: { key: "wp_word_beat_bounce", type: "bool", def: false },
  dofIntensity: { key: "wp_dof_intensity", type: "num", def: 1.0, min: 0, max: 2, round: 2 },
  glowIntensity: { key: "wp_glow_intensity", type: "num", def: 1.0, min: 0.2, max: 2.5, round: 2 },
  miniShowTrackCard: { key: "wp_mini_song_card", type: "bool", def: true },
  miniLyricsOnly: { key: "wp_mini_lyrics_only", type: "bool", def: false },
  ideMode: { key: "wp_ide_mode", type: "bool", def: true, rerender: true },
  codeSyntaxStyle: { key: "wp_code_syntax", type: "enum", values: VALID_CODE_SYNTAX_STYLES, def: "ide", rerender: true },
  fontFamily: { key: "wp_font_family", type: "enum", values: VALID_FONT_FAMILIES, def: "mono", rerender: true },
  showTrackCard: { key: "wp_show_track_card", type: "bool", def: true },
  showTrackArt: { key: "wp_show_track_art", type: "bool", def: true },
  showTrackProgress: { key: "wp_show_track_progress", type: "bool", def: true },
  showClockDate: { key: "wp_show_clock_date", type: "bool", def: true },
  showWaves: { key: "wp_show_waves", type: "bool", def: true },
  showProgressHairline: { key: "wp_show_hairline", type: "bool", def: true },
  showLineNumbers: { key: "wp_show_line_numbers", type: "bool", def: true },
  showHoverTimestamps: { key: "wp_show_hover_ts", type: "bool", def: true },
  showVignette: { key: "wp_show_vignette", type: "bool", def: true },
  showMediaKindBadge: { key: "wp_show_media_kind", type: "bool", def: true },
  videoBehavior: { key: "wp_video_behavior", type: "enum", values: VALID_VIDEO_BEHAVIORS, def: "hide" },
  showInterlude: { key: "wp_show_interlude", type: "bool", def: true },
  interludeThresholdSec: { key: "wp_interlude_threshold", type: "num", def: 3.5, min: 1.0, max: 15.0, round: 1 },
  showInterludeTimer: { key: "wp_show_interlude_timer", type: "bool", def: false },
  lyricRevealMode: { key: "wp_reveal_mode", type: "enum", values: VALID_REVEAL_MODES, norm: normalizeLyricRevealMode, def: "highlight" },
  verticalFlowMode: { key: "wp_vertical_flow", type: "enum", values: VALID_VERTICAL_FLOW_MODES, norm: normalizeVerticalFlowMode, def: "centered" },
  backdropMode: { key: "wp_backdrop_mode", type: "enum", values: VALID_BACKDROP_MODES, norm: normalizeBackdropMode, def: "ambient" },
  waveStyle: { key: "wp_wave_style", type: "enum", values: VALID_WAVE_STYLES, norm: normalizeWaveStyle, def: "waves" },
  cinematicFx: { key: "wp_cinematic_fx", type: "bool", def: true },
  frameRatio: { key: "wp_frame_ratio", type: "enum", values: VALID_FRAME_RATIOS, norm: normalizeFrameRatio, def: "off" },
  showFrameGuide: { key: "wp_show_frame_guide", type: "bool", def: true },
  activeLineOnly: { key: "wp_active_line_only", type: "bool", def: false },
  cleanFeed: { key: null, type: "bool", def: false, preset: false },
  textDirection: { key: "wp_text_direction", type: "enum", values: ["auto", "ltr", "rtl"], def: "auto", rerender: true },
  annotationMode: { key: "wp_annotation_mode", type: "enum", values: ["off", "roman", "trans", "both"], def: "both", rerender: true },
  adlibMode: { key: "wp_adlib_mode", type: "enum", values: ["separate", "hide", "inline"], def: "separate", rerender: true },
  showBackgroundVocals: { key: "wp_show_bg_vocals", type: "bool", def: true, rerender: true },
  syncOffsetMs: { key: "wp_sync_offset_ms", type: "num", def: 0, min: -3000, max: 3000, round: 0 },
  showClock: { key: "wp_show_clock", type: "bool", def: true },
  clock24h: { key: "wp_clock_24h", type: "bool", def: false },
  clockSize: { key: "wp_clock_size", type: "num", def: 46, min: 24, max: 72, round: 0 },
  clockOffsetX: { key: "wp_clock_offset_x", type: "num", def: () => Math.max(40, (window.innerWidth || screen.width || 1920) - 340), min: 10, max: () => Math.max(10, (window.innerWidth || 1920) - 180), round: 0, posGroup: "clock" },
  clockOffsetY: { key: "wp_clock_offset_y", type: "num", def: 36, min: 10, max: () => Math.max(10, (window.innerHeight || 1080) - 80), round: 0, posGroup: "clock" },
  cardOffsetX: { key: "wp_card_offset_x", type: "num", def: 44, min: 10, max: () => Math.max(10, (window.innerWidth || 1920) - 300), round: 0, posGroup: "card" },
  cardOffsetY: { key: "wp_card_offset_y", type: "num", def: 36, min: 10, max: () => Math.max(10, (window.innerHeight || 1080) - 68), round: 0, posGroup: "card" },
  visualizerOffsetX: { key: "wp_code_offset_x", type: "num", def: () => Math.round((window.innerWidth || screen.width || 1920) * 0.16) || 180, min: -800, max: 800, round: 0, posGroup: "code" },
  visualizerOffsetY: { key: "wp_code_offset_y", type: "num", def: 0, min: -500, max: 500, round: 0, posGroup: "code" },
  visualizerScale: { key: "wp_code_scale", type: "num", def: 0.95, min: 0.5, max: 1.5, round: 2 },
  visualizerFontSize: { key: "wp_code_font", type: "num", def: 32, min: 20, max: 60, round: 0 },
  allowDragging: { key: "wp_allow_dragging", type: "bool", def: false },
  wordTracking: { key: "wp_word_tracking", type: "bool", def: false },
  wordTrackingMode: { key: "wp_tracking_mode", type: "enum", values: ["stable", "live", "anticipate"], def: "stable" },
  dynamicWordZoom: { key: null, type: "bool", def: true },
  wordZoomScale: { key: "wp_word_zoom_scale", type: "num", def: 1.25, min: 1.0, max: 1.6, round: 2 },
  waveAmplitude: { key: "wp_wave_amplitude", type: "num", def: 1.15, min: 0.2, max: 2.5, round: 2 },
  rotX: { key: "wp_rot_x", type: "num", def: 14, min: -30, max: 45, round: 0 },
  rotY: { key: "wp_rot_y", type: "num", def: -12, min: -45, max: 45, round: 0 },
  rotZ: { key: null, type: "num", def: -4, preset: false, reset: false },
  customBgUrl: { key: "wp_custom_bg_url", type: "url", def: "" },
  customBgType: { key: "wp_custom_bg_type", type: "enum", values: ["image", "video"], def: "image" },
  customBgOpacity: { key: "wp_custom_bg_opacity", type: "num", def: 0.6, min: 0.15, max: 1.0, round: 2 },
  customBgBlur: { key: "wp_custom_bg_blur", type: "num", def: 0, min: 0, max: 16, round: 0 },
  artworkBgOpacity: { key: "wp_artwork_bg_opacity", type: "num", def: 0.82, min: 0.2, max: 1.0, round: 2 },
  artworkBgBlur: { key: "wp_artwork_bg_blur", type: "num", def: 0, min: 0, max: 48, round: 0 },
  ciderToken: { key: "cider_api_token", type: "str", def: "", preset: false, reset: false }
};

function resolveSchemaDefault(spec) {
  return typeof spec.def === "function" ? spec.def() : spec.def;
}

function resolveSchemaBound(bound) {
  return typeof bound === "function" ? bound() : bound;
}

function hydrateSettings() {
  const out = {};
  for (const [prop, spec] of Object.entries(SETTINGS_SCHEMA)) {
    const defVal = resolveSchemaDefault(spec);
    if (!spec.key) {
      out[prop] = defVal;
      continue;
    }
    const raw = lsGet(spec.key, null);
    if (spec.type === "bool") {
      out[prop] = defVal ? raw !== "false" : raw === "true";
    } else if (spec.type === "num") {
      let n = readStoredNum(spec.key, defVal);
      if (spec.min !== undefined) n = Math.max(resolveSchemaBound(spec.min), n);
      if (spec.max !== undefined) n = Math.min(resolveSchemaBound(spec.max), n);
      out[prop] = n;
    } else if (spec.type === "enum") {
      if (spec.norm) out[prop] = spec.norm(raw);
      else out[prop] = spec.values.includes(raw) ? raw : defVal;
    } else {
      out[prop] = raw || defVal;
    }
  }
  // Honor legacy wp_immersive_mode when wp_stage_layout hasn't been written yet
  if (lsGet("wp_stage_layout") === null && lsGet("wp_immersive_mode") === "true") {
    out.stageLayout = "immersive";
  }
  out.immersiveMode = out.stageLayout === "immersive";
  return out;
}

const settings = hydrateSettings();

const RTL_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\u0590-\u05FF]/u;

const DEMO_PLAYLIST = [
  {
    title: "Regresa",
    artist: "Lucha Reyes",
    isRtl: false,
    lines: [
      { start: 0.0, end: 4.2, words: ["Te", "estoy", "buscando"] },
      { start: 4.2, end: 8.5, words: ["porque", "mis", "labios", "extrañan", "tus", "besos"] },
      { start: 8.5, end: 12.0, words: ["Te", "estoy", "llamando"] },
      { start: 12.0, end: 16.5, words: ["en", "mis", "palabras", "mi", "voz", "es", "un", "ruego"] }
    ]
  },
  {
    title: "Shabooneh",
    artist: "Shervin Hajipour",
    isRtl: true,
    lines: [
      { start: 0.0, end: 3.5, words: ["شبونه", "با", "تو", "توی", "خیابونا"] },
      { start: 3.5, end: 7.0, words: ["قدم", "زدن", "زیر", "نم", "بارونا"] },
      { start: 7.0, end: 10.5, words: ["دلم", "میخواد", "که", "همینجا", "بمونیم"] },
      { start: 10.5, end: 14.0, words: ["تا", "صبح", "برامون", "ترانه", "بخونی"] }
    ]
  }
];

const livePlayerState = {
  source: "demo",
  sourceApp: "",
  mediaKind: "song",
  detectedMediaKind: "song",
  mediaKindReason: "",
  playbackType: "unknown",
  album: "",
  isPlaying: false,
  currentTime: 0,
  _lastRawAudioTime: null,
  duration: 0,
  title: "",
  artist: "",
  artworkUrl: "",
  isLiveSynced: false,
  liveLines: []
};

const mediaKindOverrides = new Map();

let demoIndex = 0;
let demoStartTime = performance.now();
let currentCameraZoom = 1.0;
let currentPanX = 0;
let targetPanX = 0;
let bassPulse = 0;
const SPECTRUM_BANDS = 32;
const spectrumTargets = new Float32Array(SPECTRUM_BANDS);
const spectrumSmoothed = new Float32Array(SPECTRUM_BANDS);
let lastRealAudioMs = 0;
let isDesktopYieldPaused = false;
let isCurrentlySpeaking = false;
let isRtlSong = false;
let lastFetchedTrackSig = "";

let wavePhase = 0;
let lastFrameTime = performance.now();
let lastSpokenTimestamp = 0;
let sustainedPanX = 0;
let currentScrollY = 0;
let trackedLineIdx = -1;
let trackedVisualTop = undefined;
let lineMinPanX = Infinity;

let wpCustomBgObjectUrl = null;
let wpCustomBgLabel = lsGet("wp_custom_bg_label", "");

// Cached static DOM references
const wallpaperContainer = document.getElementById("wallpaper-container");
const wallpaperVignette = document.getElementById("wallpaper-vignette");
const editFrameGuide = document.getElementById("edit-frame-guide");
const editFrameGuideLabel = editFrameGuide ? editFrameGuide.querySelector(".edit-frame-guide-label") : null;
const codePlane = document.getElementById("code-plane");
const stageContainer = document.getElementById("stage-container");
const clockHud = document.getElementById("clock-hud");
const trackCard = document.getElementById("track-card");
const DEFAULT_TRACK_ART_SVG = document.getElementById("track-art")?.getAttribute("src") || "";
const canvas = document.getElementById("wave-canvas");
const ctx = canvas.getContext("2d");

const hairlineEl = document.getElementById("stage-progress-hairline");
const trackProgressFillEl = document.getElementById("track-progress-fill");
const lockProgressFillEl = document.getElementById("lockscreen-progress-fill");
const trackTimeEl = document.getElementById("track-time");
const kineticStageEl = document.getElementById("kinetic-word-stage");
const clockTimeEl = document.getElementById("clock-time");
const clockDateEl = document.getElementById("clock-date");
const interludeEl = document.getElementById("interlude-indicator");
const interludeLabelEl = interludeEl ? interludeEl.querySelector(".interlude-label") : null;
const interludeFillEl = interludeEl ? interludeEl.querySelector(".interlude-fill") : null;
const gearBtn = document.getElementById("gear-btn");
const drawer = document.getElementById("settings-drawer");
const closeBtn = document.getElementById("close-drawer-btn");
const doneBtn = document.getElementById("btn-done");

const isDesktopApp = new URLSearchParams(window.location.search).get("desktopApp") === "1" || Boolean(window.pywebview);
let currentDesktopMode = isDesktopApp ? "app" : "wallpaper";

function resetTrackCameraState(resetScroll = true) {
  if (resetScroll) currentScrollY = 0;
  currentPanX = 0;
  targetPanX = 0;
  sustainedPanX = 0;
  trackedLineIdx = -1;
  trackedVisualTop = undefined;
  lineMinPanX = isRtlSong ? -Infinity : Infinity;
}

function readPlayerSyncOffsetsMap() {
  const raw = lsGet("wp_player_sync_offsets");
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch (_) {}
  return {};
}

function getActivePlayerKey() {
  const appName = typeof livePlayerState.sourceApp === "string" ? livePlayerState.sourceApp.trim() : "";
  if (appName) return appName;
  if (livePlayerState.source === "cider") return "Cider";
  return "Global";
}

function loadSyncOffsetForPlayer(playerName) {
  const key = String(playerName || "").trim();
  const map = readPlayerSyncOffsetsMap();
  let ms;
  if (key && typeof map[key] === "number" && Number.isFinite(map[key])) {
    ms = map[key];
  } else if (key && typeof DEFAULT_PLAYER_SYNC_OFFSETS[key] === "number") {
    ms = DEFAULT_PLAYER_SYNC_OFFSETS[key];
  } else {
    ms = readStoredNum("wp_sync_offset_ms", 0);
  }
  settings.syncOffsetMs = Math.max(-3000, Math.min(3000, Math.round(ms)));
  applySyncOffsetUI();
  return settings.syncOffsetMs;
}

function saveSyncOffsetForActivePlayer(ms) {
  const clamped = Math.max(-3000, Math.min(3000, Math.round(Number(ms) || 0)));
  settings.syncOffsetMs = clamped;
  const map = readPlayerSyncOffsetsMap();
  map[getActivePlayerKey()] = clamped;
  lsSet("wp_player_sync_offsets", JSON.stringify(map));
  lsSet("wp_sync_offset_ms", clamped);
  return clamped;
}

let syncHudTimer = null;
function showHudToast(message, durationMs = 1800, opts = {}) {
  if (!opts.force && settings.showHudToasts === false) return;
  const hud = document.getElementById("wp-sync-hud");
  if (!hud) return;
  hud.textContent = String(message || "");
  hud.classList.add("is-visible");
  if (syncHudTimer) clearTimeout(syncHudTimer);
  syncHudTimer = setTimeout(() => {
    hud.classList.remove("is-visible");
    syncHudTimer = null;
  }, durationMs);
}

function showSyncOffsetHud(ms) {
  const rounded = Math.round(ms || 0);
  showHudToast(`sync: ${rounded > 0 ? "+" : ""}${rounded}ms`, 1200);
}

function nudgeSyncOffset(deltaMs, exactMs = null) {
  const current = Number(settings.syncOffsetMs) || 0;
  const rawNext = exactMs !== null ? exactMs : current + deltaMs;
  const next = saveSyncOffsetForActivePlayer(rawNext);
  applySyncOffsetUI();
  showSyncOffsetHud(next);
}
