const THEMES = {
  default:    { bg: "#0b0813", kw: "#ff4fa8", method: "#ff9933", str: "#2dd4bf", var: "#60a5fa", glow: "#ff9933", wave: ["#ff4fa8", "#ff9933", "#2dd4bf"] },
  matrix:     { bg: "#041008", kw: "#00ff66", method: "#22dd55", str: "#88ff99", var: "#00cc44", glow: "#00ff66", wave: ["#00ff66", "#22cc55", "#118833"] },
  cyber:      { bg: "#060919", kw: "#00f0ff", method: "#ff0055", str: "#ffe600", var: "#7000ff", glow: "#00f0ff", wave: ["#00f0ff", "#ff0055", "#ffe600"] },
  monokai:    { bg: "#161714", kw: "#f92672", method: "#a6e22e", str: "#e6db74", var: "#66d9ef", glow: "#f92672", wave: ["#f92672", "#a6e22e", "#66d9ef"] },
  tokyoNight: { bg: "#1a1b26", kw: "#bb9af7", method: "#7aa2f7", str: "#9ece6a", var: "#e0af68", glow: "#7aa2f7", wave: ["#bb9af7", "#7aa2f7", "#7dcfff"] },
  dracula:    { bg: "#1e1f29", kw: "#ff79c6", method: "#50fa7b", str: "#f1fa8c", var: "#8be9fd", glow: "#ff79c6", wave: ["#ff79c6", "#bd93f9", "#50fa7b"] },
  nord:       { bg: "#1b202b", kw: "#81a1c1", method: "#88c0d0", str: "#a3be8c", var: "#ebcb8b", glow: "#88c0d0", wave: ["#88c0d0", "#81a1c1", "#a3be8c"] },
  catppuccin: { bg: "#181825", kw: "#cba6f7", method: "#f5c2e7", str: "#a6e3a1", var: "#89dceb", glow: "#cba6f7", wave: ["#cba6f7", "#f5c2e7", "#89dceb"] },
  synthwave:  { bg: "#170718", kw: "#ff2a85", method: "#ff9e2c", str: "#fede5d", var: "#36f9f6", glow: "#ff2a85", wave: ["#ff2a85", "#ff9e2c", "#72f1b8"] }
};

let dynamicArtworkTheme = null;
let dynamicContrastGlow = null;
let lastExtractedArtworkUrl = "";
let lastArtLuminance = 0.35;
let artworkThemeReqId = 0;
const ARTWORK_PALETTE_CACHE = new Map();
const ARTWORK_PALETTE_CACHE_MAX = 16;
let _lastScrimKey = "";
let _artSampleCanvas = null;

function applyAdaptiveArtScrim(avgL = 0.35) {
  const l = Number.isFinite(Number(avgL)) ? Math.max(0, Math.min(1, Number(avgL))) : 0.35;
  lastArtLuminance = l;
  let center = 0.24;
  let edge = 0.64;
  let bright = 0.85;
  if (settings.adaptiveScrim !== false) {
    if (l <= 0.35) {
      center = 0.18;
      edge = 0.56;
      bright = 0.95;
    } else if (l < 0.62) {
      const t = (l - 0.35) / 0.27;
      center = 0.18 + t * 0.14;
      edge = 0.56 + t * 0.12;
      bright = 0.95 - t * 0.07;
    } else {
      const t = Math.min(1, (l - 0.62) / 0.32);
      center = 0.32 + t * 0.26;
      edge = 0.68 + t * 0.18;
      bright = 0.88 - t * 0.10;
    }
  }
  const cStr = center.toFixed(2);
  const eStr = edge.toFixed(2);
  const bStr = bright.toFixed(2);
  const key = `${cStr}:${eStr}:${bStr}`;
  if (key === _lastScrimKey) return;
  _lastScrimKey = key;
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty("--art-scrim-center", cStr);
  rootStyle.setProperty("--art-scrim-edge", eStr);
  rootStyle.setProperty("--art-img-brightness", bStr);
}

function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
  }
  return { h: (h + 360) % 360, s, l };
}

function hslToHex(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r1 = 0, g1 = 0, b1 = 0;
  if (hue < 60)       { r1 = c; g1 = x; }
  else if (hue < 120) { r1 = x; g1 = c; }
  else if (hue < 180) { g1 = c; b1 = x; }
  else if (hue < 240) { g1 = x; b1 = c; }
  else if (hue < 300) { r1 = x; b1 = c; }
  else                { r1 = c; b1 = x; }
  const toByte = (v) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${toByte(r1)}${toByte(g1)}${toByte(b1)}`;
}

function computeComplementaryGlowPair(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!m) return { primary: "#38e8ff", secondary: "#ff4fa8" };
  const n = parseInt(m[1], 16);
  const { h } = rgbToHsl((n >> 16) & 255, (n >> 8) & 255, n & 255);
  return {
    primary: hslToHex((h + 180) % 360, 0.96, 0.64),
    secondary: hslToHex((h + 214) % 360, 0.94, 0.56)
  };
}

function applyContrastGlowVars(pair) {
  const p = pair || { primary: "#38e8ff", secondary: "#ff4fa8" };
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty("--contrast-glow", p.primary);
  rootStyle.setProperty("--contrast-glow-alt", p.secondary);
}

function syncActiveNeonGlowVars(themeObj) {
  const t = themeObj || (settings.theme === "default" ? (dynamicArtworkTheme || THEMES.default) : (THEMES[settings.theme] || THEMES.default));
  const contrastPair = dynamicContrastGlow || computeComplementaryGlowPair(t.kw);
  applyContrastGlowVars(contrastPair);
  const activePair = settings.neonColorMode === "theme"
    ? { primary: t.kw, secondary: t.method || t.kw }
    : contrastPair;
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty("--neon-glow", activePair.primary);
  rootStyle.setProperty("--neon-glow-alt", activePair.secondary);
  rootStyle.setProperty("--cursor-glow", activePair.primary);
}

function applyThemeVars(th) {
  const t = th || THEMES.default;
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty("--bg-color", t.bg);
  rootStyle.setProperty("--tok-keyword", t.kw);
  rootStyle.setProperty("--tok-method", t.method);
  rootStyle.setProperty("--tok-string", t.str);
  rootStyle.setProperty("--tok-variable", t.var);
  syncActiveNeonGlowVars(t);
}

function extractArtworkTheme(url) {
  const reqId = ++artworkThemeReqId;
  const resetToDefault = () => {
    dynamicArtworkTheme = null;
    dynamicContrastGlow = null;
    lastExtractedArtworkUrl = "";
    applyAdaptiveArtScrim(0.35);
    applyThemeVars(settings.theme === "default" ? THEMES.default : (THEMES[settings.theme] || THEMES.default));
  };

  if (!url) {
    resetToDefault();
    return;
  }
  if (url === lastExtractedArtworkUrl && (dynamicArtworkTheme || dynamicContrastGlow)) {
    applyAdaptiveArtScrim(lastArtLuminance);
    syncActiveNeonGlowVars();
    if (settings.theme === "default" && dynamicArtworkTheme) applyThemeVars(dynamicArtworkTheme);
    return;
  }
  if (ARTWORK_PALETTE_CACHE.has(url)) {
    const cached = ARTWORK_PALETTE_CACHE.get(url);
    ARTWORK_PALETTE_CACHE.delete(url);
    ARTWORK_PALETTE_CACHE.set(url, cached);
    dynamicArtworkTheme = cached.artworkTheme;
    dynamicContrastGlow = cached.contrastGlow;
    lastExtractedArtworkUrl = url;
    applyAdaptiveArtScrim(cached.avgL);
    syncActiveNeonGlowVars();
    if (settings.theme === "default" && dynamicArtworkTheme) applyThemeVars(dynamicArtworkTheme);
    return;
  }

  const onFail = () => {
    if (reqId === artworkThemeReqId) resetToDefault();
  };

  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    if (reqId !== artworkThemeReqId) return;
    try {
      if (!_artSampleCanvas) {
        _artSampleCanvas = document.createElement("canvas");
        _artSampleCanvas.width = 64;
        _artSampleCanvas.height = 64;
      }
      const octx = _artSampleCanvas.getContext("2d", { willReadFrequently: true });
      if (!octx) return onFail();
      octx.clearRect(0, 0, 64, 64);
      octx.drawImage(img, 0, 0, 64, 64);
      const data = octx.getImageData(0, 0, 64, 64).data;

      const buckets = [];
      let sumX = 0, sumY = 0, weightSum = 0, totalL = 0, totalS = 0, pixelCount = 0;
      for (let i = 0; i < data.length; i += 16) {
        const { h, s, l } = rgbToHsl(data[i], data[i + 1], data[i + 2]);
        totalL += l;
        totalS += s;
        pixelCount++;
        if (s > 0.14 && l > 0.08 && l < 0.92) {
          buckets.push({ h, s, l, score: s * (1 - Math.abs(l - 0.5) * 0.8) });
        }
        if (s > 0.10 && l > 0.05 && l < 0.95) {
          const rad = (h * Math.PI) / 180;
          const w = (0.25 + s * 1.4) * (1 - Math.abs(l - 0.5) * 0.7);
          sumX += Math.cos(rad) * w;
          sumY += Math.sin(rad) * w;
          weightSum += w;
        }
      }

      let h1 = 36, h2 = 205, baseSat = 0.78;
      if (buckets.length >= 5) {
        baseSat = 0.88;
        buckets.sort((a, b) => b.score - a.score);
        h1 = buckets[Math.floor(buckets.length * 0.05)].h;
        const distinct = buckets.find((b) => {
          const diff = Math.abs(b.h - h1);
          return Math.min(diff, 360 - diff) >= 48;
        });
        h2 = distinct ? distinct.h : (h1 + 305) % 360;
      }

      const avgL = pixelCount ? totalL / pixelCount : 0.35;
      const avgS = pixelCount ? totalS / pixelCount : 0;

      let contrastH1, contrastH2, glowL1, glowL2;
      if (weightSum > 0.25 && avgS >= 0.12) {
        const domH = ((Math.atan2(sumY, sumX) * 180) / Math.PI + 360) % 360;
        contrastH1 = (domH + 180) % 360;
        contrastH2 = (contrastH1 + 34) % 360;
        glowL1 = avgL > 0.56 ? 0.56 : 0.66;
        glowL2 = avgL > 0.56 ? 0.48 : 0.56;
      } else if (avgL >= 0.48) {
        contrastH1 = 330; contrastH2 = 262; glowL1 = 0.54; glowL2 = 0.48;
      } else {
        contrastH1 = 190; contrastH2 = 318; glowL1 = 0.66; glowL2 = 0.58;
      }

      const contrastGlow = hslToHex(contrastH1, 0.98, glowL1);
      dynamicContrastGlow = { primary: contrastGlow, secondary: hslToHex(contrastH2, 0.95, glowL2) };

      const h3 = (h1 + 115) % 360;
      const hOp = (h1 + 175) % 360;
      dynamicArtworkTheme = {
        bg: hslToHex(h1, 0.38, 0.035),
        kw: hslToHex(h1, Math.min(0.96, baseSat + 0.08), 0.76),
        method: hslToHex(h2, Math.min(0.95, baseSat + 0.06), 0.78),
        str: hslToHex(h3, Math.min(0.90, baseSat + 0.04), 0.81),
        var: hslToHex((h2 + 190) % 360, Math.min(0.88, baseSat), 0.86),
        glow: contrastGlow,
        wave: [
          hslToHex(h1, 0.75, 0.50),
          hslToHex(h2, 0.72, 0.48),
          hslToHex(hOp, 0.68, 0.48),
          hslToHex(h3, 0.70, 0.46)
        ]
      };
      lastExtractedArtworkUrl = url;
      ARTWORK_PALETTE_CACHE.set(url, { artworkTheme: dynamicArtworkTheme, contrastGlow: dynamicContrastGlow, avgL });
      if (ARTWORK_PALETTE_CACHE.size > ARTWORK_PALETTE_CACHE_MAX) {
        ARTWORK_PALETTE_CACHE.delete(ARTWORK_PALETTE_CACHE.keys().next().value);
      }
      applyAdaptiveArtScrim(avgL);
      syncActiveNeonGlowVars();
      if (settings.theme === "default") applyThemeVars(dynamicArtworkTheme);
    } catch (_) {
      onFail();
    }
  };
  img.onerror = onFail;
  img.src = url;
}

function applyTheme(themeKey) {
  const key = THEMES[themeKey] ? themeKey : "default";
  settings.theme = key;
  setBtnGroupActive("group-theme", "theme", key);
  if (key === "default") {
    if (livePlayerState.artworkUrl) {
      if (dynamicArtworkTheme && lastExtractedArtworkUrl === livePlayerState.artworkUrl) {
        applyThemeVars(dynamicArtworkTheme);
      } else {
        applyThemeVars(THEMES.default);
        extractArtworkTheme(livePlayerState.artworkUrl);
      }
    } else {
      dynamicArtworkTheme = null;
      applyThemeVars(THEMES.default);
    }
  } else {
    applyThemeVars(THEMES[key]);
  }
  syncVibePresetUI();
}

function cycleNextTheme() {
  const themes = Object.keys(THEMES);
  applyTheme(themes[(themes.indexOf(settings.theme) + 1) % themes.length]);
}

function clearTrackArtworkAndTheme() {
  livePlayerState.artworkUrl = "";
  const artEl = document.getElementById("track-art");
  if (artEl && DEFAULT_TRACK_ART_SVG) artEl.src = DEFAULT_TRACK_ART_SVG;
  extractArtworkTheme("");
  applyCustomBackground();
}

const highResArtworkCache = new Map();
const highResArtworkPending = new Map();

function upgradeArtworkUrlIfPossible(rawUrl) {
  const s = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!s) return "";
  if (/mzstatic\.com\/image\/thumb/i.test(s)) {
    return s.replace(/\/\d+x\d+bb([.-][^/?#]*)?(\?|$)/i, "/1200x1200bb$1$2");
  }
  return s;
}

function applyResolvedArtwork(url, reextract = true) {
  livePlayerState.artworkUrl = url;
  const artEl = document.getElementById("track-art");
  if (artEl && artEl.src !== url) artEl.src = url;
  if (reextract) extractArtworkTheme(url);
  applyCustomBackground();
}

async function maybeUpgradeHighResArtwork(title, artist, trackSig, currentUrl) {
  if (!title || !trackSig) return;
  const upgraded = upgradeArtworkUrlIfPossible(currentUrl);
  if (upgraded && upgraded !== currentUrl && lastFetchedTrackSig === trackSig) {
    applyResolvedArtwork(upgraded, false);
    return;
  }
  const needsLookup = !currentUrl || currentUrl.startsWith("data:") || !/^https?:\/\//i.test(currentUrl);
  if (!needsLookup) return;

  if (highResArtworkCache.has(trackSig)) {
    const cached = highResArtworkCache.get(trackSig);
    if (cached && lastFetchedTrackSig === trackSig && livePlayerState.isLiveSynced) {
      applyResolvedArtwork(cached, true);
    }
    return;
  }
  if (highResArtworkPending.has(trackSig)) return;

  const cleanArtist = artist && artist !== "Unknown Artist" ? artist : "";
  const term = encodeURIComponent(`${title} ${cleanArtist}`.trim());
  const req = (async () => {
    try {
      const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const tid = ctrl ? setTimeout(() => ctrl.abort(), 3200) : null;
      const resp = await fetch(
        `https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=3`,
        ctrl ? { signal: ctrl.signal } : undefined
      );
      if (tid) clearTimeout(tid);
      if (!resp.ok) return "";
      const payload = await resp.json();
      const results = Array.isArray(payload?.results) ? payload.results : [];
      const best = results.find((r) => r && (r.artworkUrl100 || r.artworkUrl600 || r.artworkUrl60));
      const hiRes = upgradeArtworkUrlIfPossible(best ? (best.artworkUrl600 || best.artworkUrl100 || best.artworkUrl60 || "") : "");
      highResArtworkCache.set(trackSig, hiRes || "");
      if (highResArtworkCache.size > 40) {
        highResArtworkCache.delete(highResArtworkCache.keys().next().value);
      }
      if (hiRes && lastFetchedTrackSig === trackSig && livePlayerState.isLiveSynced) {
        applyResolvedArtwork(hiRes, true);
      }
      return hiRes || "";
    } catch (_) {
      return "";
    } finally {
      highResArtworkPending.delete(trackSig);
    }
  })();
  highResArtworkPending.set(trackSig, req);
}
