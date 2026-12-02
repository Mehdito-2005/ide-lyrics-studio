let isManualLockScreenActive = false;
let lastKineticSignature = "";
let lastKineticLineIdx = -1;
let lastKineticSpawnMs = 0;
let kineticWordSeq = 0;
let activeKineticSpans = null;
let lastKineticActiveWordIdx = -2;
let lastKineticBeatStr = "";

const KINETIC_CLAUSE_RE = /[,;:.!?…—–]["'”’\)\]]*$/;
const KINETIC_HARD_BREAK_RE = /[.!?…]["'”’\)\]]*$/;

function clearKineticStage() {
  lastKineticSignature = "";
  lastKineticLineIdx = -1;
  lastKineticSpawnMs = 0;
  activeKineticSpans = null;
  lastKineticActiveWordIdx = -2;
  lastKineticBeatStr = "";
  if (kineticStageEl) {
    kineticStageEl.innerHTML = "";
    kineticStageEl.style.removeProperty("--kinetic-cam-x");
    kineticStageEl.style.removeProperty("--kinetic-cam-y");
    kineticStageEl.style.removeProperty("--kinetic-cam-yaw");
    kineticStageEl.style.removeProperty("--kinetic-cam-roll");
    kineticStageEl.style.removeProperty("--kinetic-beat");
  }
}

function buildKineticChunks(line, mode = "phrase") {
  if (!line || !Array.isArray(line.words) || line.words.length === 0) return [];
  const kMode = normalizeKineticMode(mode);
  if (line._kineticChunksMode === kMode && Array.isArray(line._kineticChunks)) {
    return line._kineticChunks;
  }

  const timings = getLineWordTimings(line);
  const normWords = [];
  for (let i = 0; i < line.words.length; i++) {
    const text = String(line.words[i] || "").trim();
    if (!text) continue;
    const wt = timings[i] || { start: line.start || 0, end: (line.start || 0) + 0.25 };
    normWords.push({ text, start: wt.start, end: wt.end, idx: i });
  }
  if (!normWords.length) return [];

  const toChunk = (arr) => {
    const text = arr.map((w) => w.text).join(" ");
    return { startIdx: arr[0].idx, endIdx: arr[arr.length - 1].idx, charLen: text.length, text, words: arr };
  };

  let chunks = [];
  if (kMode === "line") {
    const fullText = normWords.map((w) => w.text).join(" ");
    if (fullText.length > 44 && normWords.length >= 4) {
      const mid = Math.floor(normWords.length / 2);
      let splitAt = mid - 1;
      for (let j = Math.max(1, mid - 2); j <= Math.min(normWords.length - 2, mid + 1); j++) {
        if (KINETIC_CLAUSE_RE.test(normWords[j].text)) {
          splitAt = j;
          break;
        }
      }
      chunks = [toChunk(normWords.slice(0, splitAt + 1)), toChunk(normWords.slice(splitAt + 1))];
    } else {
      chunks = [toChunk(normWords)];
    }
  } else {
    let curWords = [];
    let curLen = 0;
    const flush = () => {
      if (!curWords.length) return;
      chunks.push({
        startIdx: curWords[0].idx,
        endIdx: curWords[curWords.length - 1].idx,
        charLen: curLen,
        text: curWords.map((w) => w.text).join(" "),
        words: curWords
      });
      curWords = [];
      curLen = 0;
    };

    for (let i = 0; i < normWords.length; i++) {
      const w = normWords[i];
      const next = i + 1 < normWords.length ? normWords[i + 1] : null;
      curLen = curWords.length === 0 ? w.text.length : curLen + 1 + w.text.length;
      curWords.push(w);
      if (!next) {
        flush();
        continue;
      }
      const gap = next.start - w.end;
      const nextLen = curLen + 1 + next.text.length;
      if (
        KINETIC_CLAUSE_RE.test(w.text) ||
        gap >= 0.38 ||
        curWords.length >= 4 ||
        (nextLen > 22 && curWords.length >= 2) ||
        nextLen > 26
      ) {
        flush();
      }
    }

    // Fold a trailing orphan word into the previous chunk unless separated by a hard stop
    if (chunks.length >= 2) {
      const last = chunks[chunks.length - 1];
      const prev = chunks[chunks.length - 2];
      if (last.words.length === 1 && prev.words.length <= 3) {
        const prevLast = prev.words[prev.words.length - 1];
        const mergedLen = prev.charLen + 1 + last.charLen;
        const hardStop = KINETIC_HARD_BREAK_RE.test(prevLast.text) || (last.words[0].start - prevLast.end) >= 0.55;
        if (!hardStop && mergedLen <= 24) {
          prev.words = prev.words.concat(last.words);
          prev.endIdx = last.endIdx;
          prev.charLen = mergedLen;
          prev.text = prev.words.map((w) => w.text).join(" ");
          chunks.pop();
        }
      }
    }
  }

  line._kineticChunksMode = kMode;
  line._kineticChunks = chunks;
  return chunks;
}

function triggerMediaTransport(cmd) {
  if (isDesktopApp && livePlayerState.source === "smtc") {
    try { window.pywebview?.api?.media_command?.(cmd)?.catch?.(() => {}); } catch (_) {}
    return;
  }
  if (cmd === "play_pause") {
    livePlayerState.isPlaying = !livePlayerState.isPlaying;
    updateTrackCardStatus();
  } else if (cmd === "next") {
    advanceDemoTrack(1);
  } else if (cmd === "previous") {
    advanceDemoTrack(-1);
  }
}

function syncLockscreenMeta() {
  const titleEl = document.getElementById("lockscreen-title");
  const artistEl = document.getElementById("lockscreen-artist");
  const artEl = document.getElementById("lockscreen-art");
  const activeDemo = DEMO_PLAYLIST[demoIndex] || DEMO_PLAYLIST[0];
  const title = livePlayerState.isLiveSynced
    ? (livePlayerState.title || "No Track Playing")
    : (activeDemo?.title || "IDE Lyrics Studio");
  const artist = livePlayerState.isLiveSynced
    ? (livePlayerState.artist || "Unknown Artist")
    : (activeDemo?.artist || "Demo Mode");
  if (titleEl) titleEl.textContent = title;
  if (artistEl) artistEl.textContent = artist;
  if (artEl) {
    const srcArt = livePlayerState.artworkUrl || document.getElementById("track-art")?.src || DEFAULT_TRACK_ART_SVG;
    if (srcArt && artEl.src !== srcArt) artEl.src = srcArt;
  }
}

function syncLockscreenState() {
  if (!wallpaperContainer) return;
  const idleMode = settings.idleMode;
  const isMediaIdle = isDesktopApp && !(livePlayerState.isLiveSynced && livePlayerState.isPlaying);
  const showLock = isManualLockScreenActive || (idleMode === "lock" && isMediaIdle && currentDesktopMode !== "overlay");
  const showSaver = !isManualLockScreenActive && idleMode === "screensaver" && isMediaIdle && currentDesktopMode !== "overlay";
  wallpaperContainer.classList.toggle("is-lockscreen-active", Boolean(showLock));
  wallpaperContainer.classList.toggle("is-screensaver-active", Boolean(showSaver));
  if (showLock) syncLockscreenMeta();
}

function setManualLockScreen(active) {
  isManualLockScreenActive = Boolean(active);
  if (isManualLockScreenActive && drawer) drawer.classList.remove("is-open");
  syncLockscreenState();
  updateClock(true);
  if (!isManualLockScreenActive) scheduleRender();
  showHudToast(isManualLockScreenActive ? "Lockscreen Active" : "Unlocked", 1100);
}

function setStageLayout(nextLayout) {
  const layout = normalizeStageLayout(nextLayout);
  settings.stageLayout = layout;
  settings.immersiveMode = layout === "immersive";
  lsSet("wp_stage_layout", layout);
  lsSet("wp_immersive_mode", settings.immersiveMode);
  clearKineticStage();
  syncDrawerControlsUI();
  applyEditStudioState();
  applyCustomBackground();
  updateClock(true);
  updateDragCursors();
  updateCachedLayoutMetrics();
  syncVibePresetUI();
  scheduleRender();
}

function cycleStageLayout() {
  const order = VALID_STAGE_LAYOUTS;
  const next = order[(order.indexOf(settings.stageLayout) + 1) % order.length];
  setStageLayout(next);
  const labels = { classic: "Classic 3D", immersive: "Immersive Album", kinetic: "Kinetic 3D" };
  showHudToast(`Stage: ${labels[next] || next}`, 1400);
}

function updateKineticWordStage(curLine, activeLineIdx, activeWordIdx, isSpeaking, bass) {
  if (!kineticStageEl || settings.stageLayout !== "kinetic") return;

  const beatStr = Math.max(0, Math.min(1, bass || 0)).toFixed(2);
  if (beatStr !== lastKineticBeatStr) {
    kineticStageEl.style.setProperty("--kinetic-beat", beatStr);
    lastKineticBeatStr = beatStr;
  }

  const kMode = settings.kineticMode;
  const kSpeed = settings.kineticSpeed;
  const chunks = buildKineticChunks(curLine, kMode);
  if (!chunks.length) return;

  const wIdx = activeWordIdx >= 0 ? activeWordIdx : 0;
  let chunkIdx = chunks.findIndex((c) => wIdx >= c.startIdx && wIdx <= c.endIdx);
  if (chunkIdx < 0) {
    chunkIdx = chunks.findIndex((c) => c.startIdx >= wIdx);
    if (chunkIdx < 0) chunkIdx = chunks.length - 1;
  }
  const chunk = chunks[chunkIdx];
  if (!chunk || !chunk.text) return;

  const chunkSig = `${livePlayerState.title || demoIndex}:${activeLineIdx}:${chunkIdx}:${chunk.text}`;
  const nowMs = performance.now();
  const minHoldMs = kSpeed === "chill" ? 360 : (kSpeed === "snappy" ? 70 : 180);
  const lineChanged = activeLineIdx !== lastKineticLineIdx;
  const maxDepth = 4;

  if (chunkSig !== lastKineticSignature) {
    if (!lineChanged && lastKineticSpawnMs > 0 && minHoldMs > 0 && (nowMs - lastKineticSpawnMs) < minHoldMs) {
      return;
    }
    lastKineticSignature = chunkSig;
    lastKineticLineIdx = activeLineIdx;
    lastKineticSpawnMs = nowMs;

    const seq = ++kineticWordSeq;
    const side = (seq % 2 === 1) ? -1 : 1;
    const lenFactor = Math.max(0.32, 1 - Math.max(0, chunk.text.length - 8) / 28);
    const maxVw = kMode === "line" ? 3.0 : 8.5;
    const rawVw = (5.2 + ((seq * 2) % 3) * 1.4) * lenFactor;
    const kxVw = side * Math.min(maxVw, rawVw);
    const kyPx = ((seq % 3) - 1) * 5;
    const kRot = side * (0.6 + (seq % 3) * 0.25);
    const kYaw = -side * (8.5 + (seq % 3) * 2.0) * (kMode === "line" ? 0.55 : 1.0);

    const children = kineticStageEl.children;
    for (let i = children.length - 1; i >= 0; i--) {
      const node = children[i];
      const nextDepth = parseInt(node.getAttribute("data-depth") || "0", 10) + 1;
      if (nextDepth > maxDepth) node.remove();
      else node.setAttribute("data-depth", String(nextDepth));
    }

    const el = document.createElement("div");
    el.className = "kinetic-word-item";
    el.setAttribute("data-depth", "0");
    el.setAttribute("data-side", side < 0 ? "left" : "right");
    if (curLine?.isRtl || isRtlSong) el.setAttribute("dir", "rtl");
    el.style.setProperty("--kx", `${kxVw.toFixed(2)}vw`);
    el.style.setProperty("--ky", `${kyPx.toFixed(0)}px`);
    el.style.setProperty("--krot", `${kRot.toFixed(2)}deg`);
    el.style.setProperty("--kyaw", `${kYaw.toFixed(2)}deg`);

    const spans = new Array(chunk.words.length);
    for (let i = 0; i < chunk.words.length; i++) {
      const wObj = chunk.words[i];
      if (i > 0) el.appendChild(document.createTextNode(" "));
      const span = document.createElement("span");
      span.className = "kinetic-tok";
      span.dataset.widx = String(wObj.idx);
      span.textContent = wObj.text;
      el.appendChild(span);
      spans[i] = { el: span, widx: wObj.idx };
    }
    kineticStageEl.prepend(el);
    activeKineticSpans = spans;
    lastKineticActiveWordIdx = -2;

    const camShift = kSpeed === "chill" ? 9.0 : 14.0;
    const camBob = ((seq % 3) - 1) * (kSpeed === "chill" ? 3.5 : 5.0);
    const camYaw = kSpeed === "chill" ? 1.8 : 2.6;
    const camRoll = kSpeed === "chill" ? 0.65 : 0.95;
    kineticStageEl.style.setProperty("--kinetic-cam-x", `${(-side * camShift).toFixed(1)}px`);
    kineticStageEl.style.setProperty("--kinetic-cam-y", `${camBob.toFixed(1)}px`);
    kineticStageEl.style.setProperty("--kinetic-cam-yaw", `${(-side * camYaw).toFixed(2)}deg`);
    kineticStageEl.style.setProperty("--kinetic-cam-roll", `${(side * camRoll).toFixed(2)}deg`);
  }

  const activeWordAbs = activeWordIdx >= 0 ? activeWordIdx : -1;
  if (activeKineticSpans && activeWordAbs !== lastKineticActiveWordIdx) {
    lastKineticActiveWordIdx = activeWordAbs;
    for (let i = 0; i < activeKineticSpans.length; i++) {
      const { el: sp, widx } = activeKineticSpans[i];
      sp.classList.toggle("is-active", activeWordAbs >= 0 && widx === activeWordAbs);
      sp.classList.toggle("is-sung", activeWordAbs >= 0 && widx < activeWordAbs);
      sp.classList.toggle("is-upcoming", activeWordAbs >= 0 && widx > activeWordAbs);
    }
  }
}
