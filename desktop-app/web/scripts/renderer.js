const TWO_PI = Math.PI * 2;
const HALF_PI = Math.PI * 0.5;
const BAR_RADII = [0, 0, 0, 0];
const MOTE_COLORS = ["", "", "#ffffff"];
const HYPE_PUNCT_RE = /[!?]/;
const HYPE_CAPS_RE = /[A-Z]{3,}/;

let viewportW = window.innerWidth || 1280;
let viewportH = window.innerHeight || 720;

let ambientMotes = null;
let lastCinematicBassStr = "";
let lastVignetteOpacityStr = "";
let rollingSongEnergy = 0;
let lastSongEnergyStr = "";
let lastInterludeVisible = false;
let lastInterludeLabel = "";
let lastInterludeWidth = "";
let lastRenderedSec = -1;
let lastRenderedDurSec = -1;
let canvasCleared = false;
let rafId = null;

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function getOffsetLeftInPlane(el, plane) {
  let x = 0;
  let cur = el;
  while (cur && cur !== plane) {
    x += cur.offsetLeft || 0;
    cur = cur.offsetParent;
  }
  return x;
}

function getOffsetTopInPlane(el, plane) {
  let y = 0;
  let cur = el;
  while (cur && cur !== plane) {
    y += cur.offsetTop || 0;
    cur = cur.offsetParent;
  }
  return y;
}

function resizeCanvas() {
  viewportW = window.innerWidth || 1280;
  viewportH = window.innerHeight || 720;
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  canvas.width = Math.round(viewportW * dpr);
  canvas.height = Math.round(viewportH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  updateEditFrameMetrics();
  applyEditStudioState();
  updateCachedLayoutMetrics();
}

function getLineWordTimings(line) {
  if (!line || !Array.isArray(line.words) || line.words.length === 0) return [];
  if (Array.isArray(line.wordTimings) && line.wordTimings.length === line.words.length) {
    return line.wordTimings;
  }
  if (Array.isArray(line._weightedWordTimings) && line._weightedWordTimings.length === line.words.length) {
    return line._weightedWordTimings;
  }
  const len = line.words.length;
  const weights = new Array(len);
  let totalWeight = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.max(2, String(line.words[i] || "").length);
    weights[i] = w;
    totalWeight += w;
  }
  totalWeight = totalWeight || 1;
  const vocalSpan = Math.max(0.2, line.end - line.start) * 0.92;
  const timings = new Array(len);
  let acc = 0;
  for (let i = 0; i < len; i++) {
    const propStart = line.start + (vocalSpan * acc) / totalWeight;
    acc += weights[i];
    const propEnd = line.start + (vocalSpan * acc) / totalWeight;
    timings[i] = { start: propStart, end: Math.max(propStart + 0.06, propEnd) };
  }
  line._weightedWordTimings = timings;
  return timings;
}

function findActiveLineAndWord(lines, playTime, prevLineIdx) {
  const n = lines.length;
  if (n === 0) {
    return { activeLineIdx: 0, activeWordIdx: -1, wordProgress: 0, subWordProgress: 0, isSpeaking: false };
  }

  let activeLineIdx = 0;
  // O(1) steady-state check on current or immediate next line before falling back to binary search
  if (prevLineIdx >= 0 && prevLineIdx < n && playTime >= lines[prevLineIdx].start) {
    if (prevLineIdx + 1 >= n || playTime < lines[prevLineIdx + 1].start) {
      activeLineIdx = prevLineIdx;
    } else if (prevLineIdx + 2 >= n || playTime < lines[prevLineIdx + 2].start) {
      activeLineIdx = prevLineIdx + 1;
    } else {
      let lo = prevLineIdx + 1;
      let hi = n - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (lines[mid].start <= playTime) lo = mid;
        else hi = mid - 1;
      }
      activeLineIdx = lo;
    }
  } else if (playTime >= lines[0].start) {
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lines[mid].start <= playTime) lo = mid;
      else hi = mid - 1;
    }
    activeLineIdx = lo;
  }

  const curLine = lines[activeLineIdx];
  if (!curLine) {
    return { activeLineIdx, activeWordIdx: -1, wordProgress: 0, subWordProgress: 0, isSpeaking: false };
  }

  const inLineWindow = playTime >= curLine.start && playTime <= curLine.end;
  if (!inLineWindow) {
    return { activeLineIdx, activeWordIdx: -1, wordProgress: 1.0, subWordProgress: 0, isSpeaking: false };
  }

  const wordProgress = (playTime - curLine.start) / Math.max(0.2, curLine.end - curLine.start);
  const timings = getLineWordTimings(curLine);
  let activeWordIdx = 0;
  if (timings.length > 1 && playTime >= timings[0].start) {
    let lo = 0;
    let hi = timings.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (timings[mid].start <= playTime) lo = mid;
      else hi = mid - 1;
    }
    activeWordIdx = lo;
  }
  const wt = timings[activeWordIdx];
  const subWordProgress = wt ? Math.max(0, Math.min(1, (playTime - wt.start) / Math.max(0.06, wt.end - wt.start))) : 0;
  return { activeLineIdx, activeWordIdx, wordProgress, subWordProgress, isSpeaking: true };
}

function updateInterludeIndicator(lines, playTime, activeLineIdx) {
  if (!interludeEl || !interludeLabelEl || !interludeFillEl) return;
  if (settings.showInterlude === false || !Array.isArray(lines) || lines.length === 0) {
    if (lastInterludeVisible) {
      interludeEl.classList.remove("is-visible");
      lastInterludeVisible = false;
    }
    return;
  }

  const threshold = settings.interludeThresholdSec || 3.5;
  let show = false;
  let remaining = 0;
  let progress = 0;
  const firstLine = lines[0];

  if (activeLineIdx === 0 && playTime < firstLine.start - 0.15) {
    if (firstLine.start >= threshold) {
      show = true;
      remaining = Math.max(0, firstLine.start - playTime);
      progress = Math.max(0, Math.min(1, playTime / Math.max(0.1, firstLine.start)));
    }
  } else if (activeLineIdx >= 0 && activeLineIdx < lines.length - 1) {
    const curLine = lines[activeLineIdx];
    const nextLine = lines[activeLineIdx + 1];
    const gapDur = nextLine.start - curLine.end;
    if (gapDur >= threshold && playTime >= curLine.end + 0.15 && playTime < nextLine.start - 0.05) {
      show = true;
      remaining = Math.max(0, nextLine.start - playTime);
      progress = Math.max(0, Math.min(1, (playTime - curLine.end) / Math.max(0.1, gapDur)));
    }
  }

  if (show !== lastInterludeVisible) {
    interludeEl.classList.toggle("is-visible", show);
    lastInterludeVisible = show;
  }
  if (show) {
    const labelStr = settings.ideMode === false ? `${remaining.toFixed(1)}s` : `// ${remaining.toFixed(1)}s`;
    if (labelStr !== lastInterludeLabel) {
      interludeLabelEl.textContent = labelStr;
      lastInterludeLabel = labelStr;
    }
    const widthStr = `${(progress * 100).toFixed(1)}%`;
    if (widthStr !== lastInterludeWidth) {
      interludeFillEl.style.width = widthStr;
      lastInterludeWidth = widthStr;
    }
  }
}

function getLineVocalDensity(line) {
  if (!line || !Array.isArray(line.words) || line.words.length === 0) return 0;
  if (line._vocalDensity !== undefined) return line._vocalDensity;
  const span = Math.max(0.4, (Number(line.end) || 0) - (Number(line.start) || 0));
  const wps = line.words.length / span;
  const lineStr = line.words.join(" ");
  const hypeHint = (HYPE_PUNCT_RE.test(lineStr) || HYPE_CAPS_RE.test(lineStr)) ? 0.14 : 0;
  line._vocalDensity = Math.max(0, Math.min(1, (wps / 2.5) * 0.72 + hypeHint));
  return line._vocalDensity;
}

function updateCinematicVignette(bass, dt = 0.016, curLine = null, isSpeaking = false, playTime = 0, duration = 0) {
  if (!wallpaperContainer) return;
  const isIdle = wallpaperContainer.classList.contains("is-media-idle");
  if (!isCinematicActive()) {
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
    return;
  }

  const clamped = Math.max(0, Math.min(1, Number(bass) || 0));
  const bassStr = clamped.toFixed(2);
  if (bassStr !== lastCinematicBassStr) {
    wallpaperContainer.style.setProperty("--cinematic-bass", bassStr);
    lastCinematicBassStr = bassStr;
  }

  if (settings.energyEmphasis === false || isIdle) {
    rollingSongEnergy = 0;
    if (lastSongEnergyStr !== "0") {
      wallpaperContainer.style.setProperty("--song-energy", "0");
      lastSongEnergyStr = "0";
    }
  } else {
    const safeDt = Math.max(0.001, Math.min(0.1, Number(dt) || 0.016));
    const lowMid = (spectrumSmoothed[0] + spectrumSmoothed[1] + spectrumSmoothed[2] + spectrumSmoothed[3]) * 0.25;
    const audioEnergy = Math.max(0, Math.min(1, clamped * 0.65 + lowMid * 0.45));
    const vocalDensity = isSpeaking ? getLineVocalDensity(curLine) : 0;
    let songArc = 0;
    if (isSpeaking && duration > 15 && playTime > 0) {
      const prog = Math.max(0, Math.min(1, playTime / duration));
      if (prog >= 0.65) songArc = ((prog - 0.65) / 0.35) * 0.12;
    }
    const targetEnergy = isSpeaking
      ? Math.max(0, Math.min(1, audioEnergy * 0.6 + vocalDensity * 0.32 + songArc))
      : Math.max(0, rollingSongEnergy * 0.65);
    rollingSongEnergy += (targetEnergy - rollingSongEnergy) * (1 - Math.exp(-safeDt / 3.5));
    const energyStr = Math.max(0, Math.min(1, rollingSongEnergy)).toFixed(2);
    if (energyStr !== lastSongEnergyStr) {
      wallpaperContainer.style.setProperty("--song-energy", energyStr);
      lastSongEnergyStr = energyStr;
    }
  }

  if (wallpaperVignette) {
    const op = (settings.backdropMode === "vignette" ? (0.90 + clamped * 0.10) : (0.84 + clamped * 0.16)).toFixed(2);
    if (op !== lastVignetteOpacityStr) {
      wallpaperVignette.style.opacity = op;
      lastVignetteOpacityStr = op;
    }
  }
}

function initAmbientMotes() {
  if (ambientMotes) return;
  ambientMotes = new Array(24);
  for (let i = 0; i < 24; i++) {
    ambientMotes[i] = {
      x: Math.random(),
      y: Math.random(),
      r: 1.2 + Math.random() * 2.4,
      vx: (Math.random() - 0.5) * 0.014,
      vy: -(0.008 + Math.random() * 0.018),
      phase: Math.random() * TWO_PI,
      speed: 0.7 + Math.random() * 1.1,
      alpha: 0.16 + Math.random() * 0.24,
      colorIdx: i % 3
    };
  }
}

function drawAmbientMotes(c, w, h, dt, bass, themeObj, energy = 0) {
  if (!c || !w || !h || !isCinematicActive()) return;
  initAmbientMotes();
  MOTE_COLORS[0] = themeObj?.kw || "#ff4fa8";
  MOTE_COLORS[1] = themeObj?.method || "#ff9933";

  const safeDt = Math.max(0.001, Math.min(0.1, Number(dt) || 0.016));
  const b = Math.max(0, Math.min(1, Number(bass) || 0));
  const eBoost = Math.max(0, Math.min(1, Number(energy) || 0));
  const motionDt = safeDt * (1 + eBoost * 0.45);
  const alphaGain = 0.75 + b * 0.65 + eBoost * 0.25;
  const haloScale = 3.2 + b * 1.2;
  const coreScale = 0.95 + b * 0.25;

  c.save();
  c.globalCompositeOperation = "lighter";
  for (let i = 0; i < ambientMotes.length; i++) {
    const m = ambientMotes[i];
    m.x = (m.x + m.vx * motionDt + 1) % 1;
    m.y += m.vy * motionDt;
    if (m.y < -0.05) {
      m.y = 1.05;
      m.x = Math.random();
    }
    m.phase += m.speed * motionDt;
    const alpha = Math.min(0.85, m.alpha * (0.65 + 0.35 * Math.sin(m.phase)) * alphaGain);
    const px = m.x * w;
    const py = m.y * h;
    c.fillStyle = MOTE_COLORS[m.colorIdx];

    c.beginPath();
    c.globalAlpha = alpha * 0.28;
    c.arc(px, py, m.r * haloScale, 0, TWO_PI);
    c.fill();

    c.beginPath();
    c.globalAlpha = alpha;
    c.arc(px, py, m.r * coreScale, 0, TWO_PI);
    c.fill();
  }
  c.restore();
}

function updateSmoothedSpectrum(now, dt, playTime, speaking) {
  const hasRealAudio = lastRealAudioMs > 0 && (now - lastRealAudioMs) < 1500;
  if (!hasRealAudio) {
    const active = Boolean(livePlayerState.isPlaying) || (!isDesktopApp && !livePlayerState.isLiveSynced);
    const ampScale = 0.65 + Math.max(0.3, Math.min(2.0, Number(settings.waveAmplitude) || 1.15)) * 0.35;
    const beat = Math.pow(0.5 + 0.5 * Math.sin(playTime * TWO_PI + wavePhase * 0.65), 2);
    const base = speaking ? 0.34 : 0.16;
    const pulse = beat * (speaking ? 0.42 : 0.20);
    const wPhase22 = wavePhase * 2.2;
    const pt17 = playTime * 1.7;

    for (let i = 0; i < SPECTRUM_BANDS; i++) {
      if (active) {
        const rolloff = 1 - (i / SPECTRUM_BANDS) * 0.55;
        const harmonic = 0.5 + 0.5 * Math.sin(i * 0.42 + wPhase22) * Math.cos(i * 0.19 - pt17);
        spectrumTargets[i] = Math.min(1.25, (base + pulse * harmonic) * rolloff * ampScale);
      } else {
        spectrumTargets[i] = 0.03 + 0.015 * Math.sin(i * 0.5 + wavePhase);
      }
    }
  }
  const safeDt = Math.max(0.001, Math.min(0.1, dt || 0.016));
  const riseAlpha = 1 - Math.exp(-18 * safeDt);
  const fallAlpha = 1 - Math.exp(-7 * safeDt);
  for (let i = 0; i < SPECTRUM_BANDS; i++) {
    const target = spectrumTargets[i];
    const cur = spectrumSmoothed[i];
    spectrumSmoothed[i] = cur + (target - cur) * (target > cur ? riseAlpha : fallAlpha);
  }
}

function drawCanvasWaves(c, w, h, dt, curTheme) {
  const waveColors = curTheme.wave || ["#ff4fa8", "#ff9933", "#2dd4bf"];
  const ampPx = 26 * settings.waveAmplitude + bassPulse * 16;
  const baseY = h * 0.44;
  c.lineWidth = 1.6 + bassPulse * 0.8;
  for (let i = 0; i < 4; i++) {
    c.beginPath();
    c.strokeStyle = waveColors[i % waveColors.length] + "44";
    const yOffset = baseY + i * 32;
    const phaseI = wavePhase + i;
    for (let x = 0; x <= w; x += 18) {
      const y = yOffset + Math.sin(x * 0.0035 + phaseI) * ampPx;
      if (x === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
  }
}

function drawCanvasBars(c, w, h, curTheme) {
  const waveColors = curTheme.wave || ["#ff4fa8", "#ff9933", "#2dd4bf"];
  const spanW = Math.min(w * 0.78, 960);
  const gap = Math.max(3, Math.round(spanW / (SPECTRUM_BANDS * 3.2)));
  const barW = Math.max(3, (spanW - gap * (SPECTRUM_BANDS - 1)) / SPECTRUM_BANDS);
  const stepX = barW + gap;
  const startX = (w - (barW * SPECTRUM_BANDS + gap * (SPECTRUM_BANDS - 1))) * 0.5;
  const bottomY = h - 14;
  const maxBarH = Math.min(h * 0.30, 220) * Math.max(0.35, Math.min(1.8, Number(settings.waveAmplitude) || 1.15));
  const halfSpan = (SPECTRUM_BANDS - 1) * 0.5;
  const hasRoundRect = typeof c.roundRect === "function";
  const r = Math.min(barW * 0.5, 4);
  BAR_RADII[0] = r;
  BAR_RADII[1] = r;

  c.save();
  for (let i = 0; i < SPECTRUM_BANDS; i++) {
    const symNorm = Math.abs(i - halfSpan) / Math.max(1, halfSpan);
    const bandIdx = Math.min(SPECTRUM_BANDS - 1, Math.round(symNorm * (SPECTRUM_BANDS - 1)));
    const energy = Math.max(0.03, Math.min(1.4, spectrumSmoothed[bandIdx] || 0));
    const barH = Math.max(4, energy * maxBarH);
    const x = startX + i * stepX;
    const y = bottomY - barH;
    c.fillStyle = waveColors[Math.floor(symNorm * waveColors.length) % waveColors.length];
    c.globalAlpha = Math.min(0.75, 0.24 + energy * 0.42);
    c.beginPath();
    if (hasRoundRect) c.roundRect(x, y, barW, barH, BAR_RADII);
    else c.rect(x, y, barW, barH);
    c.fill();
  }
  c.restore();
}

function drawCanvasHalo(c, w, h, dt, curTheme, now = performance.now()) {
  const waveColors = curTheme.wave || ["#ff4fa8", "#ff9933", "#2dd4bf"];
  const immersive = isImmersiveLayoutActive();
  const cx = w * 0.5;
  const cy = immersive ? 116 : h * 0.5;
  const amp = Math.max(0.35, Math.min(1.8, Number(settings.waveAmplitude) || 1.15));
  const hasRealAudio = lastRealAudioMs > 0 && (now - lastRealAudioMs) < 1500;
  const effBass = hasRealAudio ? bassPulse : ((spectrumSmoothed[0] + spectrumSmoothed[1] + spectrumSmoothed[2]) * 0.4);
  const baseR = (immersive ? 104 : Math.min(w, h) * 0.22) + effBass * 14;
  const points = SPECTRUM_BANDS * 2;
  const angleStep = TWO_PI / points;
  const angleBase = -HALF_PI + wavePhase * 0.22;
  const outerScale = (immersive ? 38 : 64) * amp;
  const rayScale = (immersive ? 34 : 56) * amp;

  c.save();
  c.beginPath();
  c.arc(cx, cy, baseR, 0, TWO_PI);
  c.lineWidth = 1.5 + effBass * 0.9;
  c.strokeStyle = waveColors[0];
  c.globalAlpha = 0.24 + Math.min(0.28, effBass * 0.16);
  c.stroke();

  c.beginPath();
  for (let i = 0; i <= points; i++) {
    const idx = i === points ? 0 : i;
    const symBand = idx < SPECTRUM_BANDS ? idx : (points - 1 - idx);
    const energy = Math.max(0.02, Math.min(1.3, spectrumSmoothed[symBand] || 0));
    const angle = idx * angleStep + angleBase;
    const r = baseR + energy * outerScale;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) c.moveTo(px, py);
    else c.lineTo(px, py);
  }
  c.closePath();
  c.lineWidth = 2.2 + effBass;
  c.strokeStyle = waveColors[1 % waveColors.length];
  c.globalAlpha = 0.42 + Math.min(0.35, effBass * 0.22);
  c.stroke();

  c.lineWidth = 2;
  const r1 = baseR + 3;
  for (let i = 0; i < points; i += 2) {
    const symBand = i < SPECTRUM_BANDS ? i : (points - 1 - i);
    const energy = Math.max(0.02, Math.min(1.3, spectrumSmoothed[symBand] || 0));
    const angle = i * angleStep + angleBase;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const r2 = baseR + 6 + energy * rayScale;
    c.beginPath();
    c.moveTo(cx + cosA * r1, cy + sinA * r1);
    c.lineTo(cx + cosA * r2, cy + sinA * r2);
    c.strokeStyle = waveColors[Math.floor(symBand / 11) % waveColors.length];
    c.globalAlpha = 0.22 + Math.min(0.45, energy * 0.35);
    c.stroke();
  }
  c.restore();
}

function render(now) {
  const dt = Math.max(0, Math.min(0.1, (now - lastFrameTime) / 1000));
  lastFrameTime = now;

  let activeLineIdx = 0;
  let activeWordIdx = -1;
  let wordProgress = 0;
  let subWordProgress = 0;
  let lines = [];
  let playTime = 0;

  if (livePlayerState.isPlaying) {
    livePlayerState.currentTime += dt;
  }

  if (livePlayerState.isLiveSynced && livePlayerState.liveLines.length > 0) {
    lines = livePlayerState.liveLines;
    playTime = livePlayerState.currentTime + ((settings.syncOffsetMs || 0) / 1000);
    const pos = findActiveLineAndWord(lines, playTime, lastRenderActiveLineIdx);
    activeLineIdx = pos.activeLineIdx;
    activeWordIdx = pos.activeWordIdx;
    wordProgress = pos.wordProgress;
    subWordProgress = pos.subWordProgress;
    isCurrentlySpeaking = pos.isSpeaking;
  } else if (!isDesktopApp && livePlayerState.source !== "cider" && livePlayerState.source !== "smtc") {
    const track = DEMO_PLAYLIST[demoIndex];
    lines = track.lines;
    const totalDuration = lines[lines.length - 1].end + 2.5;
    playTime = Math.max(0, (now - demoStartTime) / 1000) % totalDuration;
    const pos = findActiveLineAndWord(lines, playTime, lastRenderActiveLineIdx);
    activeLineIdx = pos.activeLineIdx;
    activeWordIdx = pos.activeWordIdx;
    wordProgress = pos.wordProgress;
    subWordProgress = pos.subWordProgress;
    isCurrentlySpeaking = pos.isSpeaking;

    if (codePlane.children.length === 0) {
      applyRtlDirectionForLines(lines, (l) => (l.words || []).join(" "));
      renderLinesToDOM(lines, isRtlSong);
      document.getElementById("track-title").textContent = track.title;
      document.getElementById("track-artist").textContent = track.artist;
    }
  }

  updateInterludeIndicator(lines, playTime, activeLineIdx);

  const fallbackDur = lines.length ? (Number(lines[lines.length - 1].end) || 0) : 0;
  const dur = livePlayerState.isLiveSynced
    ? (Number(livePlayerState.duration) > 0 ? Number(livePlayerState.duration) : fallbackDur)
    : fallbackDur;
  const curT = livePlayerState.isLiveSynced ? livePlayerState.currentTime : playTime;
  const clampedCurT = dur > 0 ? Math.min(dur, Math.max(0, curT)) : Math.max(0, curT);
  const pct = dur > 0 ? Math.min(100, Math.max(0, (clampedCurT / dur) * 100)) : 0;

  const nextHairlineW = `${pct.toFixed(2)}%`;
  if (hairlineEl && nextHairlineW !== lastHairlineWidth) {
    hairlineEl.style.width = nextHairlineW;
    lastHairlineWidth = nextHairlineW;
  }
  const idleHide = isDesktopApp && !(livePlayerState.isLiveSynced && livePlayerState.isPlaying);
  const nextTrackW = idleHide ? "0%" : nextHairlineW;
  if (trackProgressFillEl && nextTrackW !== lastTrackProgressWidth) {
    trackProgressFillEl.style.width = nextTrackW;
    lastTrackProgressWidth = nextTrackW;
  }
  if (lockProgressFillEl && nextTrackW !== lastLockProgressWidth) {
    lockProgressFillEl.style.width = nextTrackW;
    lastLockProgressWidth = nextTrackW;
  }

  const curWholeSec = Math.floor(clampedCurT);
  const durWholeSec = Math.floor(Math.max(0, dur));
  if (curWholeSec !== lastRenderedSec || durWholeSec !== lastRenderedDurSec) {
    lastRenderedSec = curWholeSec;
    lastRenderedDurSec = durWholeSec;
    if (trackTimeEl) {
      trackTimeEl.textContent = durWholeSec > 0
        ? `${formatTimestampSec(curWholeSec)} / ${formatTimestampSec(durWholeSec)}`
        : formatTimestampSec(curWholeSec);
    }
  }

  const isTypewriter = settings.lyricRevealMode === "typewriter";
  let activeWordEl = null;
  const domLines = codePlane.children;
  if (cachedLineRefs.length !== domLines.length) {
    cachedLineRefs = new Array(domLines.length);
    for (let i = 0; i < domLines.length; i++) {
      const r = domLines[i];
      const tw = r.querySelector(".token-wrap");
      cachedLineRefs[i] = {
        row: r,
        tokenWrap: tw,
        tokens: Array.from(r.querySelectorAll(".code-token")),
        caretEl: tw ? tw.querySelector(".tw-caret") : null,
        isRtl: r.classList.contains("is-rtl")
      };
    }
    lastRenderActiveLineIdx = -1;
    lastRenderActiveWordIdx = -2;
  }

  const lineStateDirty = (activeLineIdx !== lastRenderActiveLineIdx) || (isTypewriter !== lastRenderTypewriter);
  if (lineStateDirty) {
    const prevActive = lastRenderActiveLineIdx;
    const modeChanged = isTypewriter !== lastRenderTypewriter;
    for (let i = 0; i < cachedLineRefs.length; i++) {
      const ref = cachedLineRefs[i];
      const lineEl = ref.row;
      const isActive = i === activeLineIdx;
      const lineDist = activeLineIdx >= 0 ? Math.abs(i - activeLineIdx) : 99;
      lineEl.classList.toggle("is-active", isActive);
      lineEl.classList.toggle("is-near-1", !isActive && lineDist === 1);
      lineEl.classList.toggle("is-near-2", !isActive && lineDist === 2);
      lineEl.classList.toggle("is-future-line", isTypewriter && activeLineIdx >= 0 && i > activeLineIdx);

      if (!isActive && (i === prevActive || modeChanged)) {
        if (ref.caretEl) ref.caretEl.classList.remove("is-visible", "is-typing-solid");
        const toks = ref.tokens;
        for (let j = 0; j < toks.length; j++) {
          const tok = toks[j];
          tok.classList.remove("is-vocal-focus", "is-sung", "is-upcoming");
          if (!isTypewriter || i < activeLineIdx) {
            if (tok.classList.contains("is-typing")) {
              tok.classList.remove("is-typing");
              tok.style.removeProperty("--type-pct");
            }
            tok.classList.remove("is-untyped");
          } else {
            tok.classList.remove("is-typing");
            tok.style.removeProperty("--type-pct");
            tok.classList.add("is-untyped");
          }
        }
      }
    }
    lastRenderActiveLineIdx = activeLineIdx;
    lastRenderTypewriter = isTypewriter;
    lastRenderActiveWordIdx = -2;
  }

  const activeRef = (activeLineIdx >= 0 && activeLineIdx < cachedLineRefs.length) ? cachedLineRefs[activeLineIdx] : null;
  if (activeRef) {
    const tokens = activeRef.tokens;
    const tokenWrap = activeRef.tokenWrap;
    if (!isTypewriter) {
      if (activeWordIdx >= 0 && activeWordIdx < tokens.length) {
        activeWordEl = tokens[activeWordIdx];
      }
      if (lineStateDirty || activeWordIdx !== lastRenderActiveWordIdx) {
        lastRenderActiveWordIdx = activeWordIdx;
        if (activeRef.caretEl) activeRef.caretEl.classList.remove("is-visible", "is-typing-solid");
        for (let j = 0; j < tokens.length; j++) {
          const tok = tokens[j];
          tok.classList.toggle("is-vocal-focus", j === activeWordIdx);
          tok.classList.toggle("is-sung", activeWordIdx >= 0 && j < activeWordIdx);
          tok.classList.toggle("is-upcoming", activeWordIdx >= 0 && j > activeWordIdx);
          if (tok.classList.contains("is-typing")) {
            tok.classList.remove("is-typing");
            tok.style.removeProperty("--type-pct");
          }
          if (tok.classList.contains("is-untyped")) {
            tok.classList.remove("is-untyped");
          }
        }
      }
    } else {
      lastRenderActiveWordIdx = activeWordIdx;
      const lineDone = activeWordIdx < 0 && wordProgress >= 0.99;
      let caretAnchorTok = null;
      let caretPct = 100;
      let pendingPctTok = null;
      let pendingPctVal = "";

      for (let j = 0; j < tokens.length; j++) {
        const tok = tokens[j];
        tok.classList.remove("is-vocal-focus", "is-sung", "is-upcoming");
        if (lineDone || (activeWordIdx >= 0 && j < activeWordIdx)) {
          tok.classList.remove("is-typing", "is-untyped");
          tok.style.removeProperty("--type-pct");
          caretAnchorTok = tok;
          caretPct = 100;
        } else if (j === activeWordIdx) {
          const charCount = Math.max(1, (tok.textContent || "").length);
          const typedChars = Math.max(1, Math.ceil(Math.max(0.01, Math.min(1, subWordProgress)) * charCount));
          const typePct = Math.min(100, (typedChars / charCount) * 100);
          activeWordEl = tok;
          caretAnchorTok = tok;
          caretPct = typePct;
          pendingPctTok = tok;
          pendingPctVal = `${typePct.toFixed(1)}%`;
        } else {
          tok.classList.remove("is-typing");
          tok.style.removeProperty("--type-pct");
          tok.classList.add("is-untyped");
        }
      }

      // Batch geometry reads before applying clip-path and caret styles
      let caretGeom = null;
      if (tokenWrap && caretAnchorTok) {
        const frac = Math.max(0, Math.min(1, caretPct / 100));
        const aLeft = caretAnchorTok.offsetLeft;
        const aWidth = caretAnchorTok.offsetWidth;
        const aTop = caretAnchorTok.offsetTop;
        const aHeight = caretAnchorTok.offsetHeight;
        caretGeom = {
          cx: activeRef.isRtl ? (aLeft + aWidth * (1 - frac) - 2) : (aLeft + aWidth * frac + 2),
          cy: aTop + 2,
          ch: Math.max(16, aHeight - 4)
        };
      }

      if (pendingPctTok) {
        pendingPctTok.classList.remove("is-untyped");
        pendingPctTok.classList.add("is-typing");
        pendingPctTok.style.setProperty("--type-pct", pendingPctVal);
      }

      if (tokenWrap) {
        if (caretGeom) {
          if (!activeRef.caretEl) {
            const cEl = document.createElement("span");
            cEl.className = "tw-caret";
            cEl.setAttribute("aria-hidden", "true");
            tokenWrap.appendChild(cEl);
            activeRef.caretEl = cEl;
          }
          const cEl = activeRef.caretEl;
          const nextCaretTx = `translate3d(${caretGeom.cx.toFixed(1)}px, ${caretGeom.cy.toFixed(1)}px, 0)`;
          if (cEl._lastTx !== nextCaretTx) {
            cEl.style.transform = nextCaretTx;
            cEl._lastTx = nextCaretTx;
          }
          const nextCaretH = `${caretGeom.ch.toFixed(1)}px`;
          if (cEl._lastH !== nextCaretH) {
            cEl.style.height = nextCaretH;
            cEl._lastH = nextCaretH;
          }
          cEl.classList.add("is-visible");
          cEl.classList.toggle("is-typing-solid", Boolean(isCurrentlySpeaking && activeWordIdx >= 0));
        } else if (activeRef.caretEl) {
          activeRef.caretEl.classList.remove("is-visible", "is-typing-solid");
        }
      }
    }
  }

  // Camera layout reads (batched before transform write)
  let nextTargetPanX = 0;
  const isWordTrackingActive = settings.wordTracking && settings.wordTrackingMode !== "stable";
  let wordTopInPlane = null;
  let wordHeightPx = 0;

  if (activeWordEl) {
    wordHeightPx = activeWordEl.offsetHeight;
    if (isWordTrackingActive || (cachedPlaneHeight > 0 && wordHeightPx > 0)) {
      wordTopInPlane = getOffsetTopInPlane(activeWordEl, codePlane);
    }
  }

  if (isWordTrackingActive) {
    if (activeWordEl && activeRef && codePlane.clientWidth > 0) {
      const planeCenterX = codePlane.clientWidth * 0.5;
      const tokens = activeRef.tokens;
      const curTokenIdx = activeWordIdx >= 0 ? activeWordIdx : 0;
      const wordSubProgress = Math.max(0, Math.min(1, subWordProgress));

      const wordLeft = getOffsetLeftInPlane(activeWordEl, codePlane);
      const wordW = activeWordEl.offsetWidth;
      const edgeX = isRtlSong ? wordLeft + (1 - wordSubProgress) * wordW : wordLeft + wordSubProgress * wordW;

      let focusX = edgeX;
      if (settings.wordTrackingMode === "anticipate" && curTokenIdx + 1 < tokens.length) {
        const nextEl = tokens[curTokenIdx + 1];
        const nextTop = getOffsetTopInPlane(nextEl, codePlane);
        if (Math.abs(nextTop - wordTopInPlane) <= 10) {
          const nextCenterX = getOffsetLeftInPlane(nextEl, codePlane) + nextEl.offsetWidth * 0.5;
          focusX = edgeX + (nextCenterX - edgeX) * smoothstep(0.35, 0.95, wordSubProgress);
        }
      }

      const maxPan = Math.min(110, viewportW * 0.12);
      const panGain = Math.min(0.85, 0.35 + Math.max(0, currentCameraZoom - 1) * 1.2);
      let clampedPan = Math.max(-maxPan, Math.min(maxPan, -(focusX - planeCenterX) * panGain));

      // Keep pan monotonic within a wrapped sub-line; reset when moving to a new line
      const wrappedToNewSubLine = trackedVisualTop !== undefined && Math.abs(wordTopInPlane - trackedVisualTop) > 10;
      if (trackedLineIdx !== activeLineIdx || wrappedToNewSubLine) {
        trackedLineIdx = activeLineIdx;
        trackedVisualTop = wordTopInPlane;
        lineMinPanX = isRtlSong ? -Infinity : Infinity;
      }
      if (isRtlSong) {
        if (clampedPan < lineMinPanX) clampedPan = lineMinPanX;
        else lineMinPanX = clampedPan;
      } else {
        if (clampedPan > lineMinPanX) clampedPan = lineMinPanX;
        else lineMinPanX = clampedPan;
      }
      nextTargetPanX = clampedPan;
      sustainedPanX = nextTargetPanX;
    }

    if (isCurrentlySpeaking) {
      lastSpokenTimestamp = now;
    } else if (now - lastSpokenTimestamp < 1000) {
      nextTargetPanX = sustainedPanX;
    } else {
      nextTargetPanX = 0;
      lineMinPanX = isRtlSong ? -Infinity : Infinity;
    }

    const panRate = (!isCurrentlySpeaking && nextTargetPanX === 0) ? 1.2 : 2.2;
    currentPanX += (nextTargetPanX - currentPanX) * (1 - Math.exp(-panRate * dt));
  } else {
    nextTargetPanX = 0;
    sustainedPanX = 0;
    currentPanX += (0 - currentPanX) * (1 - Math.exp(-3.7 * dt));
  }
  targetPanX = nextTargetPanX;

  const targetZoom = (settings.dynamicWordZoom && isCurrentlySpeaking) ? settings.wordZoomScale : 1.0;
  currentCameraZoom += (targetZoom - currentCameraZoom) * (1 - Math.exp(-5.7 * dt));

  const isSmallScreen = viewportW <= 768 || viewportH <= 520;
  const isFlatCompact = isSmallScreen || currentDesktopMode === "overlay";
  if (cachedRowMetrics.length !== domLines.length) {
    updateCachedLayoutMetrics();
  }
  const rowMetric = cachedRowMetrics[activeLineIdx];
  let targetScrollY = (rowMetric && cachedPlaneHeight > 0)
    ? (cachedPlaneHeight * 0.5) - (rowMetric.top + rowMetric.height * 0.5)
    : activeLineIdx * -58;
  if (activeWordEl && cachedPlaneHeight > 0 && wordHeightPx > 0 && wordTopInPlane !== null) {
    targetScrollY = (cachedPlaneHeight * 0.5) - (wordTopInPlane + wordHeightPx * 0.5);
  }
  currentScrollY += (targetScrollY - currentScrollY) * (1 - Math.exp(-5.0 * dt));

  let verticalDriftY = 0;
  if (settings.verticalFlowMode === "clamped" && domLines.length > 1) {
    const lineRatio = Math.max(0, Math.min(1, activeLineIdx / Math.max(1, domLines.length - 1)));
    const maxDriftPx = Math.min(120, Math.round(viewportH * 0.14));
    verticalDriftY = Math.max(-Math.round(maxDriftPx * 0.45), Math.min(maxDriftPx, (lineRatio - 0.35) * (maxDriftPx * 1.35)));
  }

  const immersiveOn = Boolean(settings.immersiveMode) && !settings.cleanFeed && currentDesktopMode !== "overlay";
  let nextCodePlaneTx;
  if (isFlatCompact) {
    currentPanX = 0;
    currentCameraZoom = 1.0;
    nextCodePlaneTx = `translate3d(0px, ${(currentScrollY + verticalDriftY).toFixed(2)}px, 0px)`;
  } else {
    const effRotX = immersiveOn ? Math.min(8, settings.rotX) : settings.rotX;
    const effectiveRotY = immersiveOn ? 0 : (isRtlSong ? -settings.rotY : settings.rotY);
    const effRotZ = immersiveOn ? 0 : settings.rotZ;
    // Translate into the 3D pivot before rotating/scaling so long songs stay centered
    nextCodePlaneTx = `translate3d(${currentPanX.toFixed(2)}px, ${verticalDriftY.toFixed(2)}px, 0px) scale(${currentCameraZoom.toFixed(3)}) rotateX(${effRotX}deg) rotateY(${effectiveRotY}deg) rotateZ(${effRotZ}deg) translate3d(0px, ${currentScrollY.toFixed(2)}px, 0px)`;
  }
  if (nextCodePlaneTx !== lastCodePlaneTransform) {
    codePlane.style.transform = nextCodePlaneTx;
    lastCodePlaneTransform = nextCodePlaneTx;
  }

  const curLineForFx = activeLineIdx >= 0 ? lines[activeLineIdx] : null;
  updateCinematicVignette(bassPulse, dt, curLineForFx, isCurrentlySpeaking, clampedCurT, dur);
  if (settings.stageLayout === "kinetic") {
    updateKineticWordStage(curLineForFx, activeLineIdx, activeWordIdx, isCurrentlySpeaking, bassPulse);
  }
  wavePhase += dt * 0.9 * settings.waveAmplitude;
  updateSmoothedSpectrum(now, dt, playTime, isCurrentlySpeaking);

  const curBackdrop = settings.backdropMode;
  const stageArtBg = (settings.stageLayout === "kinetic" || settings.stageLayout === "immersive")
    && wallpaperContainer?.classList.contains("has-artwork-bg")
    && curBackdrop !== "custom"
    && !isSolidBackdrop(curBackdrop);
  const isLockOrSaver = Boolean(
    wallpaperContainer && (
      wallpaperContainer.classList.contains("is-lockscreen-active") ||
      wallpaperContainer.classList.contains("is-screensaver-active")
    )
  );

  if (isLockOrSaver || settings.showWaves === false || isFlatCompact || isSolidBackdrop(curBackdrop) || curBackdrop === "simple" || curBackdrop === "custom" || stageArtBg) {
    if (!canvasCleared) {
      ctx.clearRect(0, 0, viewportW, viewportH);
      canvasCleared = true;
    }
  } else {
    canvasCleared = false;
    const curTheme = (settings.theme === "default" && dynamicArtworkTheme) ? dynamicArtworkTheme : (THEMES[settings.theme] || THEMES.default);
    ctx.clearRect(0, 0, viewportW, viewportH);

    if (settings.waveStyle === "bars") drawCanvasBars(ctx, viewportW, viewportH, curTheme);
    else if (settings.waveStyle === "halo") drawCanvasHalo(ctx, viewportW, viewportH, dt, curTheme, now);
    else drawCanvasWaves(ctx, viewportW, viewportH, dt, curTheme);

    if (isCinematicActive()) {
      drawAmbientMotes(ctx, viewportW, viewportH, dt, bassPulse, curTheme, rollingSongEnergy);
    }
  }

  const isPausedState = isDesktopApp ? !livePlayerState.isPlaying : (livePlayerState.isLiveSynced && !livePlayerState.isPlaying);
  const isCamSettled = Math.abs(targetScrollY - currentScrollY) < 0.25
    && Math.abs(targetPanX - currentPanX) < 0.25
    && Math.abs(targetZoom - currentCameraZoom) < 0.003;
  const shouldSleepRaf = document.hidden || isDesktopYieldPaused || isLockOrSaver || (isPausedState && isCamSettled);

  rafId = shouldSleepRaf ? null : requestAnimationFrame(render);
}

function syncYieldMediaPlayback(paused) {
  if (wallpaperContainer) {
    wallpaperContainer.classList.toggle("is-yield-paused", Boolean(paused));
  }
  const vidEl = document.getElementById("wallpaper-custom-bg-video");
  if (!vidEl) return;
  if (paused) {
    try { if (!vidEl.paused) vidEl.pause(); } catch (_) {}
  } else if (vidEl.style.display === "block" && vidEl.getAttribute("src") && settings.backdropMode === "custom") {
    try {
      const p = vidEl.play();
      if (p && p.catch) p.catch(() => {});
    } catch (_) {}
  }
}

function scheduleRender() {
  if (document.hidden || isDesktopYieldPaused) {
    syncYieldMediaPlayback(true);
    return;
  }
  syncYieldMediaPlayback(false);
  if (rafId !== null) return;
  lastFrameTime = performance.now();
  rafId = requestAnimationFrame(render);
}

function pauseRender() {
  syncYieldMediaPlayback(true);
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}
