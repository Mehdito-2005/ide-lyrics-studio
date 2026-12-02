function extractInlineAdlibs(words) {
  const mainWords = [];
  const adlibParts = [];
  let depth = 0;
  for (let i = 0; i < words.length; i++) {
    const str = String(words[i] || "");
    const opens = (str.match(/[(\uFF08]/g) || []).length;
    const closes = (str.match(/[)\uFF09]/g) || []).length;
    if (depth > 0) {
      const cleaned = str.replace(/[()\uFF08\uFF09]/g, "").trim();
      if (cleaned) adlibParts.push(cleaned);
      depth = Math.max(0, depth + opens - closes);
      continue;
    }
    if (opens > 0) {
      if (/^[(\uFF08]/.test(str.trim())) {
        const cleaned = str.replace(/[()\uFF08\uFF09]/g, "").trim();
        if (cleaned) adlibParts.push(cleaned);
        depth = Math.max(0, opens - closes);
        continue;
      }
      let stripped = str;
      const inlineMatches = str.match(/[(\uFF08][^)\uFF09]*[)\uFF09]/g);
      if (inlineMatches) {
        for (const m of inlineMatches) {
          const inner = m.replace(/[()\uFF08\uFF09]/g, "").trim();
          if (inner) adlibParts.push(inner);
        }
        stripped = str.replace(/[(\uFF08][^)\uFF09]*[)\uFF09]/g, "").trim();
      }
      const remOpens = (stripped.match(/[(\uFF08]/g) || []).length;
      const remCloses = (stripped.match(/[)\uFF09]/g) || []).length;
      if (remOpens > remCloses) {
        const idxOpen = stripped.search(/[(\uFF08]/);
        const tail = stripped.slice(idxOpen).replace(/[()\uFF08\uFF09]/g, "").trim();
        if (tail) adlibParts.push(tail);
        stripped = stripped.slice(0, idxOpen).trim();
        depth = Math.max(0, remOpens - remCloses);
      }
      if (stripped) mainWords.push(stripped);
      continue;
    }
    mainWords.push(str);
  }
  return { mainWords, adlibText: adlibParts.join(" ").trim() };
}

function buildFallbackTrackLines(title, artist) {
  return [
    { start: 0.0, end: 6.0, words: ["//", title || "Unknown Track"], isFallback: true },
    { start: 6.0, end: 12.0, words: ["//", artist || "Unknown Artist"], isFallback: true },
    { start: 12.0, end: 20.0, words: ["//", "No", "synced", "lyrics", "found"], isFallback: true, isComment: true }
  ];
}

function buildVideoInfoLines(title, artist, sourceApp) {
  const appLabel = formatSmtcSourceName(sourceApp);
  return [
    { start: 0.0, end: 10.0, words: ["//", "video:", title || "Untitled Video"], isFallback: true },
    { start: 10.0, end: 20.0, words: ["//", "channel:", artist || "Unknown Channel"], isFallback: true },
    { start: 20.0, end: 3600.0, words: ["//", "playing", "in", appLabel, "·", "click", "VIDEO", "tag", "for", "lyrics"], isFallback: true, isComment: true }
  ];
}

function formatTimestampSec(sec) {
  const safe = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

function seekToLyricLine(lineEl) {
  if (!lineEl || !isLineSeekAllowed()) return false;
  const rawStart = lineEl.dataset.startSec;
  if (rawStart === undefined || rawStart === "") return false;
  const startSec = parseFloat(rawStart);
  if (!Number.isFinite(startSec) || startSec < 0) return false;

  if (livePlayerState.source === "manual" && livePlayerState.isLiveSynced && livePlayerState.liveLines.length > 0) {
    const offsetSec = (Number(settings.syncOffsetMs) || 0) / 1000;
    livePlayerState.currentTime = Math.max(0, startSec - offsetSec + 0.02);
    livePlayerState._lastRawAudioTime = livePlayerState.currentTime;
  } else if (livePlayerState.source === "demo" && !livePlayerState.isLiveSynced && !isDesktopApp) {
    demoStartTime = performance.now() - ((startSec + 0.02) * 1000);
  } else {
    return false;
  }

  resetTrackCameraState(false);
  showHudToast(`Seek ${formatTimestampSec(startSec)}`, 1000);
  return true;
}

function makeSyntaxPunct(text, role = "") {
  const sp = document.createElement("span");
  sp.className = role ? `code-syntax-punct ${role}` : "code-syntax-punct";
  sp.textContent = text;
  sp.setAttribute("aria-hidden", "true");
  return sp;
}

function appendSegs(tokenWrap, segs) {
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    tokenWrap.appendChild(makeSyntaxPunct(seg[0], seg[1] || ""));
  }
}

// Each entry returns [prefixSegs, wordMode ("phrase" | "str" | "arr" | "chain"), suffixSegs]
const SYNTAX_TEMPLATES = {
  ide: [
    () => [[["class ", "syn-kw"], ["Track", "syn-type"], [" extends ", "syn-kw"], ["Song", "syn-type"], [' { hook = "']], "phrase", [['"; }']]],
    () => [[["constructor", "syn-kw"], ["("], ["bpm", "syn-var"], [") { "], ["this", "syn-kw"], ["."], ["say", "syn-fn"], ['("']], "str", [['"); }']]],
    () => [[["for ", "syn-kw"], ["("], ["const ", "syn-kw"], ["w", "syn-var"], [" of ", "syn-kw"]], "arr", [[") { "], ["sing", "syn-fn"], ["(w); }"]]],
    () => [[["while ", "syn-kw"], ["("], ["this", "syn-kw"], ["."], ["isPlaying", "syn-fn"], ["()) { "], ["emit", "syn-fn"], ['("']], "phrase", [['"); }']]],
    (n) => [[["def ", "syn-kw"], [`chorus_${n}`, "syn-fn"], ["("], ["self", "syn-var"], ["): "], ["return ", "syn-kw"], ['f"']], "phrase", [['"']]],
    () => [[["if ", "syn-kw"], ["("], ["beat", "syn-var"], [".active) { "], ["await ", "syn-kw"], ["voice", "syn-var"], ["."], ["play", "syn-fn"], ['("']], "str", [['"); }']]],
    (_, ts) => [[["this", "syn-kw"], ["."], ["lines", "syn-var"], [`["${ts}"] = `]], "arr", [[";"]]],
    () => [[["return ", "syn-kw"], ["new ", "syn-kw"], ["Verse", "syn-type"], ['("']], "phrase", [['").'], ["render", "syn-fn"], ["();"]]]
  ],
  oop: [
    () => [[["class ", "syn-kw"], ["Song", "syn-type"], [" extends ", "syn-kw"], ["Audio", "syn-type"], [' { line = "']], "phrase", [['"; }']]],
    () => [[["constructor", "syn-kw"], ["("], ["tempo", "syn-var"], [") { "], ["super", "syn-kw"], ["(); "], ["this", "syn-kw"], ['.hook = "']], "str", [['"; }']]],
    () => [[["public ", "syn-kw"], ["void ", "syn-type"], ["sing", "syn-fn"], ["() { "], ["this", "syn-kw"], [".voice."], ["say", "syn-fn"], ['("']], "phrase", [['"); }']]],
    () => [[["private ", "syn-kw"], ["readonly ", "syn-kw"], ["verse", "syn-var"], [" = "]], "arr", [[";"]]],
    (n) => [[["@property ", "syn-type"], ["def ", "syn-kw"], [`lyrics_${n}`, "syn-fn"], ["("], ["self", "syn-var"], ["): "], ["return ", "syn-kw"], ['"']], "phrase", [['"']]],
    () => [[["override ", "syn-kw"], ["play", "syn-fn"], ["(beat) => "], ["new ", "syn-kw"], ["Lyric", "syn-type"], ['("']], "str", [['");']]],
    () => [[["this", "syn-kw"], [".chorus."], ["push", "syn-fn"], ["("], ["new ", "syn-kw"], ["Bar", "syn-type"], ['("']], "phrase", [['"));']]],
    () => [[["return ", "syn-kw"], ["super", "syn-kw"], ["."], ["render", "syn-fn"], ['("']], "phrase", [['");']]]
  ],
  loops: [
    () => [[["for ", "syn-kw"], ["("], ["let ", "syn-kw"], ["i = 0; i < bars; i++) { "], ["sing", "syn-fn"], ['("']], "str", [['"); }']]],
    () => [[["while ", "syn-kw"], ["("], ["track", "syn-var"], [".playing) { "], ["emit", "syn-fn"], ['("']], "phrase", [['"); }']]],
    (n) => [[["def ", "syn-kw"], [`play_line_${n}`, "syn-fn"], ["(t): "], ["return ", "syn-kw"], ['"']], "phrase", [['"']]],
    () => [[["for ", "syn-kw"], ["word", "syn-var"], [" in ", "syn-kw"]], "arr", [[": "], ["yield ", "syn-kw"], ["word", "syn-var"]]],
    () => [[["if ", "syn-kw"], ["("], ["drop", "syn-var"], [".ready) { "], ["play", "syn-fn"], ['("']], "str", [['"); }']]],
    () => [[["else ", "syn-kw"], ["{ "], ["loop", "syn-fn"], ['("']], "phrase", [['"); }']]],
    () => [[["do ", "syn-kw"], ["{ "], ["chorus", "syn-fn"], ['("']], "phrase", [['"); } '], ["while ", "syn-kw"], ["(bpm > 0);"]]],
    (n) => [[["async ", "syn-kw"], ["function ", "syn-kw"], [`verse_${n}`, "syn-fn"], ["() { "], ["return ", "syn-kw"], ["await ", "syn-kw"], ['"']], "str", [['"; }']]]
  ],
  python: [
    (n) => [[["def ", "syn-kw"], [`verse_${n}`, "syn-fn"], ["("], ["self", "syn-var"], ["): "], ["return ", "syn-kw"], ['f"']], "phrase", [['"']]],
    () => [[["for ", "syn-kw"], ["w", "syn-var"], [" in ", "syn-kw"]], "arr", [[": "], ["sing", "syn-fn"], ["(w)"]]],
    () => [[["while ", "syn-kw"], ["beat", "syn-var"], [".playing: "], ["self", "syn-var"], ["."], ["emit", "syn-fn"], ['("']], "str", [['")']]],
    (n) => [[["class ", "syn-kw"], [`Bar_${n}`, "syn-type"], ['(Song): line = "']], "phrase", [['"']]],
    () => [[["if ", "syn-kw"], ["mood", "syn-var"], [' == "live": '], ["yield ", "syn-kw"], ['"']], "phrase", [['"']]],
    () => [[["self", "syn-var"], [".queue."], ["append", "syn-fn"], ["("]], "arr", [[")"]]],
    () => [[["async ", "syn-kw"], ["def ", "syn-kw"], ["play", "syn-fn"], ["(): "], ["await ", "syn-kw"], ["voice", "syn-var"], ["."], ["say", "syn-fn"], ['("']], "str", [['")']]],
    (_, ts) => [[[`{"t": "${ts}", "line": "`]], "phrase", [['"}']]]
  ],
  javascript: [
    (n) => [[["function ", "syn-kw"], [`verse${n}`, "syn-fn"], ["() { "], ["return ", "syn-kw"], ['"']], "str", [['"; }']]],
    () => [[["for ", "syn-kw"], ["("], ["const ", "syn-kw"], ["w", "syn-var"], [" of ", "syn-kw"]], "arr", [[") { "], ["sing", "syn-fn"], ["(w); }"]]],
    () => [[["while ", "syn-kw"], ["("], ["track", "syn-var"], [".playing) { "], ["this", "syn-kw"], ["."], ["emit", "syn-fn"], ['("']], "phrase", [['"); }']]],
    () => [[["class ", "syn-kw"], ["Chorus", "syn-type"], [" extends ", "syn-kw"], ["Song", "syn-type"], [" { line = `"]], "phrase", [["`; }"]]],
    () => [[["const ", "syn-kw"], ["play", "syn-fn"], [" = "], ["async ", "syn-kw"], ["() => "], ["await ", "syn-kw"], ['"']], "str", [['";']]],
    () => [[["if ", "syn-kw"], ["("], ["beat", "syn-var"], [".active) { console."], ["log", "syn-fn"], ['("']], "phrase", [['"); }']]],
    () => [[["new ", "syn-kw"], ["LyricLine", "syn-type"], ['("']], "str", [['").'], ["render", "syn-fn"], ["();"]]],
    () => [[], "arr", [["."], ["map", "syn-fn"], ["(w => w."], ["sing", "syn-fn"], ["());"]]]
  ],
  dict: [
    (_, ts) => [[[`"${ts}"`, "syn-var"], [": "]], "arr", [[","]]]
  ],
  chain: [
    (_, ts) => [[["new ", "syn-kw"], ["Track", "syn-type"], ["()."], ["at", "syn-fn"], [`("${ts}").`], ["say", "syn-fn"], ['("']], "chain", [['")']]]
  ]
};

const TOKEN_TYPES = ["tok-variable", "tok-method", "tok-keyword", "tok-string"];

function appendLyricTokensWithSyntax(tokenWrap, displayWords, line, lIdx) {
  const makeTok = (w, wIdx, fixedType) => {
    const tok = document.createElement("span");
    const tokType = fixedType || ((line.isComment || w === "//") ? "tok-comment" : TOKEN_TYPES[wIdx % TOKEN_TYPES.length]);
    tok.className = `code-token ${tokType}`;
    tok.textContent = w;
    tok.dataset.wordIndex = wIdx;
    return tok;
  };

  const style = VALID_CODE_SYNTAX_STYLES.includes(settings.codeSyntaxStyle) ? settings.codeSyntaxStyle : "ide";
  const templates = SYNTAX_TEMPLATES[style];
  if (settings.ideMode === false || !templates || line.isFallback || line.isComment || displayWords.length === 0) {
    for (let i = 0; i < displayWords.length; i++) tokenWrap.appendChild(makeTok(displayWords[i], i));
    return;
  }

  const lineNum = lIdx + 1;
  const tsKey = (typeof line.start === "number" && Number.isFinite(line.start) && line.start >= 0)
    ? formatTimestampSec(line.start)
    : `line_${lineNum}`;

  const [pre, mode, post] = templates[lIdx % templates.length](lineNum, tsKey);
  if (pre.length) appendSegs(tokenWrap, pre);

  if (mode === "arr") {
    tokenWrap.appendChild(makeSyntaxPunct("["));
    for (let i = 0; i < displayWords.length; i++) {
      tokenWrap.appendChild(makeSyntaxPunct('"'));
      tokenWrap.appendChild(makeTok(displayWords[i], i, "tok-string"));
      tokenWrap.appendChild(makeSyntaxPunct(i + 1 < displayWords.length ? '", ' : '"'));
    }
    tokenWrap.appendChild(makeSyntaxPunct("]"));
  } else if (mode === "chain") {
    for (let i = 0; i < displayWords.length; i++) {
      tokenWrap.appendChild(makeTok(displayWords[i], i));
      if (i + 1 < displayWords.length) tokenWrap.appendChild(makeSyntaxPunct("."));
    }
  } else {
    const fixed = mode === "str" ? "tok-string" : null;
    for (let i = 0; i < displayWords.length; i++) {
      tokenWrap.appendChild(makeTok(displayWords[i], i, fixed));
    }
  }

  if (post.length) appendSegs(tokenWrap, post);
}

let cachedLineRefs = [];
let lastRenderActiveLineIdx = -1;
let lastRenderActiveWordIdx = -2;
let lastRenderTypewriter = null;
let lastCodePlaneTransform = "";
let lastHairlineWidth = "";
let lastTrackProgressWidth = "";
let lastLockProgressWidth = "";

function renderLinesToDOM(lines, isRtl) {
  codePlane.classList.toggle("is-rtl", isRtl);
  codePlane.innerHTML = "";
  cachedLineRefs = [];
  lastRenderActiveLineIdx = -1;
  lastRenderActiveWordIdx = -2;
  lastRenderTypewriter = null;

  const adlibMode = ["separate", "hide", "inline"].includes(settings.adlibMode) ? settings.adlibMode : "separate";
  const ideOn = settings.ideMode !== false;
  const commentPrefix = !ideOn ? "" : (settings.codeSyntaxStyle === "python" ? "# " : "// ");
  const annoMode = settings.annotationMode || "both";
  const showBg = settings.showBackgroundVocals !== false;

  const frag = document.createDocumentFragment();
  lines.forEach((line, lIdx) => {
    let displayWords = Array.isArray(line.words) ? line.words : [];
    let extractedAdlib = "";
    let isAdlibOnlyLine = false;
    let isHiddenAdlibLine = false;

    if (!line.isFallback && adlibMode !== "inline" && displayWords.length > 0) {
      const splitRes = extractInlineAdlibs(displayWords);
      if (splitRes.adlibText) {
        extractedAdlib = splitRes.adlibText;
        if (splitRes.mainWords.length === 0) {
          isAdlibOnlyLine = true;
          if (adlibMode === "hide") isHiddenAdlibLine = true;
        } else {
          displayWords = splitRes.mainWords;
        }
      }
    }

    const row = document.createElement("div");
    row.className = `code-line${isRtl ? " is-rtl" : ""}${isAdlibOnlyLine ? " is-adlib-only-line" : ""}${isHiddenAdlibLine ? " is-adlib-hidden" : ""}`;
    row.dataset.lineIndex = lIdx;

    const gutter = document.createElement("span");
    gutter.className = "code-gutter";
    gutter.textContent = String(lIdx + 1).padStart(2, "0");
    row.appendChild(gutter);

    const tokenWrap = document.createElement("span");
    tokenWrap.className = "token-wrap";

    if (isAdlibOnlyLine) {
      displayWords.forEach((w, wIdx) => {
        const tok = document.createElement("span");
        tok.className = "code-token tok-comment";
        tok.textContent = w;
        tok.dataset.wordIndex = wIdx;
        tokenWrap.appendChild(tok);
      });
    } else {
      appendLyricTokensWithSyntax(tokenWrap, displayWords, line, lIdx);
    }

    const commentParts = [];
    if (annoMode !== "off") {
      if ((annoMode === "roman" || annoMode === "both") && line.roman) commentParts.push(line.roman);
      if ((annoMode === "trans" || annoMode === "both") && line.trans) commentParts.push(line.trans);
      if (line.comment && !line.roman && !line.trans) commentParts.push(line.comment);
    }
    const mainComment = commentParts.length ? `${commentPrefix}${commentParts.join(" · ")}` : "";
    const rawBg = (line.bgText || "").trim();
    const bgComment = (adlibMode === "inline" && showBg && rawBg)
      ? (ideOn ? `/* bg: ${rawBg} */` : `(${rawBg})`)
      : "";
    const fullComment = [mainComment, bgComment].filter(Boolean).join("  ");
    if (fullComment) {
      const commentEl = document.createElement("div");
      commentEl.className = "code-comment cider-ide-line-comment";
      commentEl.textContent = fullComment;
      tokenWrap.appendChild(commentEl);
    }

    const adlibCombined = isAdlibOnlyLine
      ? rawBg
      : [rawBg, extractedAdlib].filter((v, i, arr) => v && arr.indexOf(v) === i).join(" · ").trim();
    if (adlibMode === "separate" && showBg && adlibCombined) {
      const adlibEl = document.createElement("div");
      adlibEl.className = "code-adlib code-comment";
      adlibEl.textContent = `${commentPrefix}${adlibCombined}`;
      tokenWrap.appendChild(adlibEl);
    }

    row.appendChild(tokenWrap);

    if (!line.isFallback && typeof line.start === "number" && Number.isFinite(line.start) && line.start >= 0) {
      row.dataset.startSec = String(line.start);
      const tsPill = document.createElement("span");
      tsPill.className = "code-line-ts";
      tsPill.setAttribute("aria-hidden", "true");
      tsPill.textContent = formatTimestampSec(line.start);
      row.appendChild(tsPill);
    }

    frag.appendChild(row);
    cachedLineRefs.push({
      row,
      tokenWrap,
      tokens: Array.from(tokenWrap.querySelectorAll(".code-token")),
      caretEl: null,
      isRtl
    });
  });

  codePlane.appendChild(frag);
  updateCachedLayoutMetrics();
  syncInteractiveLinesUI();
  scheduleRender();
}

function rerenderActiveLyrics() {
  const activeLines = livePlayerState.isLiveSynced
    ? livePlayerState.liveLines
    : (DEMO_PLAYLIST[demoIndex]?.lines || []);
  applyRtlDirectionForLines(activeLines, (l) => (l.words || []).join(" "));
  renderLinesToDOM(activeLines, isRtlSong);
}

function clearLiveLyrics() {
  livePlayerState.isLiveSynced = false;
  livePlayerState.liveLines = [];
  cachedLineRefs = [];
  lastRenderActiveLineIdx = -1;
  lastRenderActiveWordIdx = -2;
  if (codePlane) codePlane.innerHTML = "";
  clearKineticStage();
}

function applyRtlDirectionForLines(lines, getText) {
  const hasRtl = (lines || []).some((l) => RTL_REGEX.test(getText(l) || ""));
  if (settings.textDirection === "rtl") isRtlSong = true;
  else if (settings.textDirection === "ltr") isRtlSong = false;
  else isRtlSong = hasRtl;
}

// LRC parser (handles multi-timestamp lines, empty end markers, and enhanced <mm:ss.xx> tags)
function parseLrc(lrcText) {
  if (!lrcText || typeof lrcText !== "string") return [];
  const lines = lrcText.split(/\r?\n/);
  const leadingTimeRegex = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/;
  const enhancedTagRegex = /<(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?>/g;
  const parseTagSec = (m1, m2, m3) => {
    const mins = parseInt(m1, 10);
    const secs = parseInt(m2, 10);
    let ms = 0;
    if (m3) {
      if (m3.length === 1) ms = parseInt(m3, 10) * 100;
      else if (m3.length === 2) ms = parseInt(m3, 10) * 10;
      else ms = parseInt(m3.slice(0, 3), 10);
    }
    return mins * 60 + secs + ms / 1000;
  };

  const parsed = [];
  const endMarkers = [];
  for (const line of lines) {
    let remaining = line.trim();
    if (!remaining) continue;
    const times = [];
    let m;
    while ((m = remaining.match(leadingTimeRegex))) {
      times.push(parseTagSec(m[1], m[2], m[3]));
      remaining = remaining.slice(m[0].length).trimStart();
    }
    if (!times.length) continue;
    const text = remaining.trim();
    if (!text) {
      for (const t of times) endMarkers.push(t);
    } else {
      for (const t of times) parsed.push({ start: t, text });
    }
  }
  parsed.sort((a, b) => a.start - b.start);
  endMarkers.sort((a, b) => a - b);

  const grouped = [];
  for (const p of parsed) {
    const prev = grouped[grouped.length - 1];
    if (prev && Math.abs(p.start - prev.start) < 0.05) {
      const cleanComment = p.text.replace(/<\d{1,2}:\d{2}(?:\.\d{1,3})?>/g, " ").replace(/\s+/g, " ").trim();
      if (cleanComment) prev.comments.push(cleanComment);
    } else {
      grouped.push({ start: p.start, text: p.text, comments: [] });
    }
  }

  const result = [];
  for (let i = 0; i < grouped.length; i++) {
    const p = grouped[i];
    enhancedTagRegex.lastIndex = 0;
    const matches = [...p.text.matchAll(enhancedTagRegex)];
    let maxEnhancedTime = p.start;
    for (const tm of matches) {
      const tVal = parseTagSec(tm[1], tm[2], tm[3]);
      if (tVal > maxEnhancedTime) maxEnhancedTime = tVal;
    }

    const nextStart = i < grouped.length - 1 ? grouped[i + 1].start : p.start + 5.0;
    const markerEnd = endMarkers.find((t) => t > p.start + 0.05 && t < nextStart);
    let endSec;
    if (markerEnd !== undefined) {
      endSec = Math.min(nextStart, Math.max(markerEnd, maxEnhancedTime > p.start ? maxEnhancedTime + 0.6 : markerEnd));
    } else if (i < grouped.length - 1 && nextStart - p.start > 6.0) {
      const vocalFloor = maxEnhancedTime > p.start ? maxEnhancedTime + 0.6 : p.start + 6.0;
      endSec = Math.min(nextStart, Math.max(p.start + 6.0, vocalFloor));
    } else {
      endSec = nextStart;
    }
    if (endSec <= p.start) endSec = p.start + 1.0;

    const words = [];
    const rawStarts = [];
    let hasEnhanced = false;
    if (matches.length > 0) {
      hasEnhanced = true;
      const prefix = p.text.slice(0, matches[0].index).trim();
      if (prefix) {
        prefix.split(/\s+/).filter(Boolean).forEach((w) => {
          words.push(w);
          rawStarts.push(p.start);
        });
      }
      for (let k = 0; k < matches.length; k++) {
        const tm = matches[k];
        const tagTime = parseTagSec(tm[1], tm[2], tm[3]);
        const segStart = tm.index + tm[0].length;
        const segEnd = k + 1 < matches.length ? matches[k + 1].index : p.text.length;
        const segText = p.text.slice(segStart, segEnd).trim();
        if (!segText) continue;
        const segWords = segText.split(/\s+/).filter(Boolean);
        const nextTagTime = k + 1 < matches.length
          ? parseTagSec(matches[k + 1][1], matches[k + 1][2], matches[k + 1][3])
          : endSec;
        const segSpan = Math.max(0.06, nextTagTime - tagTime);
        const segWeights = segWords.map((w) => Math.max(2, w.length));
        const segTotal = segWeights.reduce((a, b) => a + b, 0) || 1;
        let acc = 0;
        segWords.forEach((w, swIdx) => {
          words.push(w);
          rawStarts.push(tagTime + (segSpan * acc) / segTotal);
          acc += segWeights[swIdx];
        });
      }
    }

    const startRounded = Math.round(p.start * 1000) / 1000;
    const endRounded = Math.round(endSec * 1000) / 1000;
    let entry;
    if (!hasEnhanced || words.length === 0) {
      const cleanText = p.text.replace(/<\d{1,2}:\d{2}(?:\.\d{1,3})?>/g, " ").trim();
      entry = { start: startRounded, end: endRounded, words: cleanText.split(/\s+/).filter(Boolean) };
    } else {
      const wordTimings = words.map((_, idx) => {
        const s = rawStarts[idx];
        const e = idx + 1 < rawStarts.length ? Math.max(s + 0.06, rawStarts[idx + 1]) : Math.max(s + 0.06, endSec);
        return { start: Math.round(s * 1000) / 1000, end: Math.round(e * 1000) / 1000 };
      });
      entry = { start: startRounded, end: endRounded, words, wordTimings };
    }
    if (p.comments.length > 0) entry.comment = p.comments.join(" · ");
    result.push(entry);
  }
  return result;
}

async function fetchLrclibCandidate(cleanTitle, cleanArtist, durationSec = null) {
  if (!cleanTitle) return null;
  const hasDur = typeof durationSec === "number" && Number.isFinite(durationSec) && durationSec > 10;
  const baseGet = `https://lrclib.net/api/get?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(cleanArtist)}`;

  const getUrls = hasDur ? [`${baseGet}&duration=${Math.round(durationSec)}`, baseGet] : [baseGet];
  for (const url of getUrls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const data = await res.json();
        if (data?.syncedLyrics) return parseLrc(data.syncedLyrics);
      }
    } catch (_) {}
  }

  try {
    const query = `${cleanTitle} ${cleanArtist}`.trim();
    const sRes = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(3000) });
    if (sRes.ok) {
      const list = await sRes.json();
      if (Array.isArray(list)) {
        const synced = list.filter((item) => item?.syncedLyrics);
        if (synced.length > 0) {
          const chosen = hasDur
            ? synced.reduce((best, item) => (
                Math.abs((Number(item?.duration) || 0) - durationSec) < Math.abs((Number(best?.duration) || 0) - durationSec)
                  ? item
                  : best
              ), synced[0])
            : synced[0];
          return parseLrc(chosen.syncedLyrics);
        }
      }
    }
  } catch (_) {}

  return null;
}

async function fetchLrcLyrics(title, artist, durationSec = null) {
  if (!title) return null;
  const cleanTitle = String(title)
    .replace(/\s*\|.*$/, "")
    .replace(/\s*\([^)]*\)|\s*\[[^\]]*\]/g, "")
    .trim();
  const cleanArtist = String(artist || "")
    .replace(/\s+-\s+topic$/i, "")
    .replace(/\s*\([^)]*\)|\s*\[[^\]]*\]/g, "")
    .trim();

  const primary = await fetchLrclibCandidate(cleanTitle, cleanArtist, durationSec);
  if (primary && primary.length > 0) return primary;

  const dashMatch = cleanTitle.match(/^(.+?)\s+[-\u2013\u2014]\s+(.+)$/);
  if (dashMatch) {
    const parsedArtist = dashMatch[1].trim();
    const parsedTitle = dashMatch[2].trim();
    if (parsedTitle && (parsedTitle !== cleanTitle || parsedArtist !== cleanArtist)) {
      const splitMatch = await fetchLrclibCandidate(parsedTitle, parsedArtist, durationSec);
      if (splitMatch && splitMatch.length > 0) return splitMatch;
    }
  }
  return null;
}

const SOURCE_APP_PATTERNS = [
  [/spotify/, "Spotify"],
  [/apple\s?music/, "Apple Music"],
  [/cider/, "Cider"],
  [/chrome/, "Chrome"],
  [/msedge|edge/, "Edge"],
  [/firefox/, "Firefox"],
  [/brave/, "Brave"],
  [/opera/, "Opera"],
  [/youtube\s?music|ytmdesktop/, "YouTube Music"],
  [/tidal/, "Tidal"],
  [/vlc/, "VLC"],
  [/foobar/, "Foobar2000"],
  [/zunemusic|music\.ui/, "Media Player"]
];

function formatSmtcSourceName(rawSourceApp) {
  const raw = String(rawSourceApp || "").trim();
  if (!raw) return "Desktop Media";
  const lower = raw.toLowerCase();
  for (const [re, label] of SOURCE_APP_PATTERNS) {
    if (re.test(lower)) return label;
  }
  const tail = raw.includes("!") ? raw.split("!").pop() : raw;
  return tail.replace(/\.exe$/i, "").replace(/_[a-z0-9]{10,}$/i, "").trim() || "Desktop Media";
}

const JS_MUSIC_ONLY_APPS = new Set([
  "Spotify", "Apple Music", "Cider", "iTunes", "YouTube Music",
  "TIDAL", "Tidal", "Deezer", "Amazon Music", "SoundCloud",
  "foobar2000", "Foobar2000", "MusicBee", "Qobuz"
]);
const JS_VIDEO_ONLY_APPS = new Set([
  "Netflix", "Twitch", "mpv", "MPC-HC", "MPC-BE", "PotPlayer",
  "Films & TV", "Plex", "Jellyfin", "Kodi", "IINA", "QuickTime"
]);
const JS_BROWSER_APPS = new Set(["Chrome", "Edge", "Firefox", "Brave", "Opera", "Vivaldi", "Safari", "Arc"]);
const JS_GENERIC_SITES = new Set([
  "youtube", "youtube.com", "twitch", "netflix", "vimeo", "tiktok",
  "instagram", "twitter", "x", "reddit", "facebook", "kick",
  "dailymotion", "bilibili", "chrome", "edge", "firefox", "brave", "opera", "safari"
]);
const JS_AUDIO_EXT_RE = /\.(?:mp3|flac|wav|m4a|ogg|opus|aac|alac|wma)(?:\b|$)/i;
const JS_VIDEO_EXT_RE = /\.(?:mp4|mkv|avi|mov|webm|wmv|m4v|flv|ts)(?:\b|$)/i;
const JS_TOPIC_VEVO_RE = /(\s+-\s+topic$|\bvevo$)/i;
const JS_MUSIC_TITLE_RE = /(\bofficial\s+(music\s+)?video\b|\bofficial\s+(lyric\s+)?video\b|\bofficial\s+audio\b|\blyrics?\s+video\b|\(\s*lyrics?\s*\)|\[\s*lyrics?\s*\]|\(\s*audio\s*\)|\[\s*audio\s*\]|\bmusic\s+video\b|\bvisualizer\b|\b(feat\.?|ft\.?|featuring)\b|\bprod\.?\s+by\b|\(\s*(remix|acoustic|sped\s+up|slowed(\s*\+\s*reverb)?|live\s+session|instrumental|extended\s+mix|radio\s+edit)\s*\)|\[\s*(remix|acoustic|sped\s+up|slowed(\s*\+\s*reverb)?|mv)\s*\])/i;
const JS_ARTIST_DASH_SONG_RE = /^.{2,45}\s+[-\u2013\u2014]\s+.{2,80}$/;
const JS_VIDEO_TITLE_RE = /(\b(ep\.?\s*\d+|episode\s*\d+|s\d{1,2}e\d{1,2}|part\s*\d+|pt\.?\s*\d+)\b|\b(tutorial|walkthrough|playthrough|gameplay|let'?s\s+play|podcast|interview|review|unboxing|vlog|reaction|reacts\s+to|trailer|teaser|highlights|compilation|documentary|explained|breakdown|tier\s+list|speedrun|livestream|live\s+stream|vod|full\s+movie|full\s+match|recap|video\s+essay|news|lecture|course|lesson|diy|q&a|ama|shorts?)\b|^\s*(i\s+(tried|built|bought|survived|spent|tested|made|played|lived|went|got)|why\s+|how\s+(to|i|we|they)\s+|top\s+\d+\b|\d+\s+(things|ways|tips|tricks|facts|reasons|mistakes)\b|what\s+happens\s+if\b|testing\s+|building\s+))/i;

function classifyMediaKind({
  title = "",
  artist = "",
  album = "",
  sourceApp = "",
  durationSec = 0,
  playbackType = "unknown",
  backendMediaKind = "",
  backendReason = ""
} = {}) {
  if (backendMediaKind === "song" || backendMediaKind === "video") {
    return { kind: backendMediaKind, reason: backendReason || "backend" };
  }
  const t = String(title || "").trim();
  const a = String(artist || "").trim();
  const alb = String(album || "").trim();
  const app = formatSmtcSourceName(sourceApp);
  const dur = Math.max(0, Number(durationSec) || 0);
  const ptype = String(playbackType || "unknown").trim().toLowerCase();

  if (JS_AUDIO_EXT_RE.test(t)) return { kind: "song", reason: "audio_file_ext" };
  if (JS_VIDEO_EXT_RE.test(t)) return { kind: "video", reason: "video_file_ext" };
  if (JS_MUSIC_ONLY_APPS.has(app) || JS_MUSIC_ONLY_APPS.has(String(sourceApp || "").trim())) {
    return { kind: "song", reason: "music_app" };
  }

  const hasRealAlbum = Boolean(alb && !JS_GENERIC_SITES.has(alb.toLowerCase()) && alb.toLowerCase() !== app.toLowerCase());
  const isTopicOrVevo = JS_TOPIC_VEVO_RE.test(a);
  const hasMusicTitleMarker = JS_MUSIC_TITLE_RE.test(t);
  const hasArtistDashSong = JS_ARTIST_DASH_SONG_RE.test(t);
  const hasVideoTitleMarker = JS_VIDEO_TITLE_RE.test(t);

  if (JS_VIDEO_ONLY_APPS.has(app)) {
    return (ptype === "music" && hasRealAlbum) ? { kind: "song", reason: "album_metadata" } : { kind: "video", reason: "video_app" };
  }
  if (app === "VLC" || app === "Foobar2000" || app === "Media Player") {
    if (app === "Foobar2000") return { kind: "song", reason: "music_app" };
    if (ptype === "video" || hasVideoTitleMarker) return { kind: "video", reason: "media_player_video" };
    if (ptype === "music" || hasRealAlbum) return { kind: "song", reason: "media_player_music" };
    if (dur > 720) return { kind: "video", reason: "long_media" };
    return !a ? { kind: "video", reason: "media_player_default" } : { kind: "song", reason: "media_player_audio" };
  }

  if (hasVideoTitleMarker && !(isTopicOrVevo || hasMusicTitleMarker)) return { kind: "video", reason: "video_title_pattern" };
  if (isTopicOrVevo) return { kind: "song", reason: "topic_or_vevo_channel" };
  if (hasRealAlbum) return { kind: "song", reason: "album_metadata" };
  if (hasMusicTitleMarker) return { kind: "song", reason: "music_title_marker" };

  if (JS_BROWSER_APPS.has(app)) {
    if (dur > 720) return { kind: "video", reason: "long_browser_media" };
    if (dur === 0 || (dur > 0 && dur < 30)) return { kind: "video", reason: "browser_short_or_live" };
    if (hasArtistDashSong && dur >= 45 && dur <= 600 && !hasVideoTitleMarker) return { kind: "song", reason: "artist_title_dash" };
    if (ptype === "music" && dur >= 30 && dur <= 720) return { kind: "song", reason: "browser_audio_playback" };
    if (ptype === "video") return { kind: "video", reason: "browser_video_playback" };
    if (!a || JS_GENERIC_SITES.has(a.toLowerCase())) return { kind: "video", reason: "browser_generic_video" };
    return { kind: "video", reason: "browser_unclassified_video" };
  }

  if (ptype === "video") return { kind: "video", reason: "os_video_type" };
  if (hasVideoTitleMarker) return { kind: "video", reason: "video_title_pattern" };
  if (dur > 900 && !hasRealAlbum) return { kind: "video", reason: "long_non_music" };
  return { kind: "song", reason: "default_song" };
}

let lyricsFetchSeq = 0;
let isPollingCiderState = false;
let isPollingCiderTime = false;

async function renderMediaContentForKind(trackSig, forceRefetch = false) {
  if (livePlayerState.source !== "smtc" || !livePlayerState.title) return;

  const effectiveKind = livePlayerState.mediaKind === "video" ? "video" : "song";
  const vbeh = VALID_VIDEO_BEHAVIORS.includes(settings.videoBehavior) ? settings.videoBehavior : "hide";
  updateTrackCardStatus();

  if (effectiveKind === "video" && vbeh === "hide") {
    lyricsFetchSeq++;
    livePlayerState.isLiveSynced = true;
    livePlayerState.liveLines = [];
    if (codePlane) codePlane.innerHTML = "";
    syncInteractiveLinesUI();
    return;
  }

  if (effectiveKind === "video" && vbeh === "info") {
    lyricsFetchSeq++;
    livePlayerState.isLiveSynced = true;
    applyRtlDirectionForLines([{ text: `${livePlayerState.title} ${livePlayerState.artist}` }], (l) => l.text);
    livePlayerState.liveLines = buildVideoInfoLines(livePlayerState.title, livePlayerState.artist, livePlayerState.sourceApp);
    renderLinesToDOM(livePlayerState.liveLines, isRtlSong);
    return;
  }

  if (!forceRefetch && livePlayerState.liveLines.length > 0 && lastFetchedTrackSig === trackSig) return;

  const reqSeq = ++lyricsFetchSeq;
  const parsedLines = await fetchLrcLyrics(livePlayerState.title, livePlayerState.artist, livePlayerState.duration);
  if (reqSeq !== lyricsFetchSeq) return;
  livePlayerState.isLiveSynced = true;
  if (parsedLines && parsedLines.length > 0) {
    livePlayerState.liveLines = parsedLines;
    applyRtlDirectionForLines(parsedLines, (l) => (l.words || []).join(" "));
    renderLinesToDOM(parsedLines, isRtlSong);
  } else {
    applyRtlDirectionForLines([{ text: `${livePlayerState.title} ${livePlayerState.artist}` }], (l) => l.text);
    livePlayerState.liveLines = buildFallbackTrackLines(livePlayerState.title, livePlayerState.artist);
    renderLinesToDOM(livePlayerState.liveLines, isRtlSong);
  }
}

function applyEffectiveMediaKind(trackSig, { forceRefetch = false } = {}) {
  const overrideVal = trackSig ? mediaKindOverrides.get(trackSig) : undefined;
  livePlayerState.mediaKind = overrideVal || (livePlayerState.detectedMediaKind === "video" ? "video" : "song");
  renderMediaContentForKind(trackSig, forceRefetch);
}

async function playSearchedTrack(title, artist) {
  if (!title) return;
  const resolvedArtist = artist || "Various Artists";
  livePlayerState.source = "manual";
  livePlayerState.title = title;
  livePlayerState.artist = resolvedArtist;
  clearTrackArtworkAndTheme();
  lastFetchedTrackSig = `${title}:::${resolvedArtist}`;
  const reqSeq = ++lyricsFetchSeq;
  livePlayerState.currentTime = 0;
  livePlayerState.isPlaying = true;
  resetTrackCameraState(true);
  document.getElementById("track-title").textContent = livePlayerState.title;
  document.getElementById("track-artist").textContent = livePlayerState.artist;
  updateTrackCardStatus();

  const parsedLines = await fetchLrcLyrics(title, artist);
  if (reqSeq !== lyricsFetchSeq) return;
  livePlayerState.isLiveSynced = true;
  if (parsedLines && parsedLines.length > 0) {
    livePlayerState.liveLines = parsedLines;
    applyRtlDirectionForLines(parsedLines, (l) => (l.words || []).join(" "));
    renderLinesToDOM(parsedLines, isRtlSong);
  } else {
    applyRtlDirectionForLines([{ text: `${title} ${artist || ""}` }], (l) => l.text);
    livePlayerState.liveLines = buildFallbackTrackLines(title, resolvedArtist);
    renderLinesToDOM(livePlayerState.liveLines, isRtlSong);
  }
}

// Cider local RPC client
async function queryCiderApi(endpoint) {
  const headers = { "User-Agent": "IDE-Lyrics-Wallpaper" };
  if (settings.ciderToken) {
    headers.apptoken = settings.ciderToken;
    headers.Authorization = `Bearer ${settings.ciderToken}`;
  }
  const res = await fetch(`http://127.0.0.1:10767${endpoint}`, {
    headers,
    signal: AbortSignal.timeout(1500)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

function syncCiderClockSample(rawTime) {
  if (typeof rawTime !== "number" || !Number.isFinite(rawTime)) return;
  const prevRaw = livePlayerState._lastRawAudioTime;
  const rawChanged = prevRaw === null || Math.abs(rawTime - prevRaw) > 0.002;
  livePlayerState._lastRawAudioTime = rawTime;

  if (!livePlayerState.isPlaying) {
    livePlayerState.currentTime = rawTime;
    return;
  }

  const drift = rawTime - livePlayerState.currentTime;
  if (!rawChanged) {
    // Ignore stale identical position samples from slow players unless looped far back
    if (Math.abs(drift) > 3.0) livePlayerState.currentTime = rawTime;
    return;
  }

  if (Math.abs(drift) > 0.55) livePlayerState.currentTime = rawTime;
  else livePlayerState.currentTime += drift * 0.35;
}

async function loadLrclibFallback(title, artist, durationSec, reqSeq) {
  const lrcLines = await fetchLrcLyrics(title, artist, durationSec);
  if (reqSeq !== lyricsFetchSeq) return;
  if (lrcLines && lrcLines.length > 0) {
    livePlayerState.isLiveSynced = true;
    livePlayerState.liveLines = lrcLines;
    applyRtlDirectionForLines(lrcLines, (l) => (l.words || []).join(" "));
    renderLinesToDOM(lrcLines, isRtlSong);
  } else {
    clearLiveLyrics();
  }
}

async function pollCiderLiveState() {
  if (isPollingCiderState || document.hidden || isDesktopYieldPaused) return;
  isPollingCiderState = true;

  try {
    const pbRes = await queryCiderApi("/api/v2/playback");
    const pb = pbRes?.data;
    if (!pb) throw new Error("No playback payload");

    // Don't let paused Cider hijack active SMTC playback from another app
    if (livePlayerState.source === "smtc" && livePlayerState.isPlaying && pb.state !== "playing") return;

    livePlayerState.source = "cider";
    livePlayerState.detectedMediaKind = "song";
    livePlayerState.mediaKind = "song";
    livePlayerState.mediaKindReason = "music_app";
    livePlayerState.playbackType = "music";
    livePlayerState.isPlaying = pb.state === "playing";

    const np = pb.nowPlaying || {};
    const title = np.name || np.title || "Unknown Track";
    const artist = np.artistName || "Unknown Artist";
    const trackKey = `${title}:::${artist}`;

    livePlayerState.title = title;
    livePlayerState.artist = artist;
    if (np.artwork?.url) {
      const nextArtUrl = np.artwork.url.replace("{w}", "128").replace("{h}", "128").replace("{f}", "webp");
      const changed = nextArtUrl !== livePlayerState.artworkUrl;
      livePlayerState.artworkUrl = nextArtUrl;
      const artEl = document.getElementById("track-art");
      if (artEl) artEl.src = nextArtUrl;
      if (changed) {
        extractArtworkTheme(nextArtUrl);
        applyCustomBackground();
      }
    } else if (trackKey !== lastFetchedTrackSig) {
      clearTrackArtworkAndTheme();
    }

    document.getElementById("track-title").textContent = title;
    document.getElementById("track-artist").textContent = artist;
    updateTrackCardStatus();

    const sampledTime = typeof pb.currentPlaybackTime === "number"
      ? pb.currentPlaybackTime
      : (typeof pb.currentTime === "number" ? pb.currentTime : null);

    if (trackKey !== lastFetchedTrackSig) {
      lastFetchedTrackSig = trackKey;
      const reqSeq = ++lyricsFetchSeq;
      livePlayerState._lastRawAudioTime = sampledTime;
      livePlayerState.currentTime = sampledTime !== null ? sampledTime : 0;
      resetTrackCameraState(true);
      clearLiveLyrics();

      try {
        const lyricsRes = await queryCiderApi("/api/v2/lyrics/current");
        if (reqSeq !== lyricsFetchSeq) return;
        const validLines = (lyricsRes?.data?.lines || []).filter((l) => l.text && l.text.trim().length > 0);
        if (validLines.length > 0) {
          livePlayerState.isLiveSynced = true;
          applyRtlDirectionForLines(validLines, (l) => l.text);
          livePlayerState.liveLines = validLines.map((l) => ({
            start: l.start,
            end: l.end,
            words: l.text.trim().split(/\s+/).filter(Boolean)
          }));
          renderLinesToDOM(livePlayerState.liveLines, isRtlSong);
        } else {
          await loadLrclibFallback(title, artist, livePlayerState.duration, reqSeq);
        }
      } catch (_) {
        await loadLrclibFallback(title, artist, null, reqSeq);
      }
    } else if (sampledTime !== null) {
      syncCiderClockSample(sampledTime);
    }
  } catch (_) {
    if (livePlayerState.source === "cider") {
      livePlayerState.source = "demo";
      updateTrackCardStatus();
    }
  } finally {
    isPollingCiderState = false;
  }
}

async function pollCiderTime() {
  if (isPollingCiderTime || document.hidden || isDesktopYieldPaused) return;
  if (livePlayerState.source !== "cider" || !livePlayerState.isPlaying) return;
  const expectedTrackSig = lastFetchedTrackSig;
  const expectedTitle = livePlayerState.title;
  const expectedArtist = livePlayerState.artist;
  const isStillSameTrack = () => (
    livePlayerState.source === "cider" &&
    livePlayerState.isPlaying &&
    lastFetchedTrackSig === expectedTrackSig &&
    livePlayerState.title === expectedTitle &&
    livePlayerState.artist === expectedArtist
  );

  isPollingCiderTime = true;
  try {
    try {
      const timeRes = await queryCiderApi("/api/v2/playback/time");
      if (typeof timeRes?.data?.currentTime === "number") {
        if (isStillSameTrack()) {
          syncCiderClockSample(timeRes.data.currentTime);
          if (timeRes.data.duration) livePlayerState.duration = timeRes.data.duration;
        }
        return;
      }
    } catch (_) {}

    if (!isStillSameTrack()) return;

    try {
      const v1Res = await queryCiderApi("/api/v1/playback/now-playing");
      const info = v1Res?.info || v1Res?.data || v1Res;
      if (typeof info?.currentPlaybackTime === "number" && isStillSameTrack()) {
        syncCiderClockSample(info.currentPlaybackTime);
        if (info.durationInMillis) livePlayerState.duration = info.durationInMillis / 1000;
      }
    } catch (_) {}
  } finally {
    isPollingCiderTime = false;
  }
}

function advanceDemoTrack(direction = 1) {
  lyricsFetchSeq++;
  livePlayerState.isLiveSynced = false;
  livePlayerState.liveLines = [];
  livePlayerState.source = "demo";
  livePlayerState.detectedMediaKind = "song";
  livePlayerState.mediaKind = "song";
  livePlayerState.isPlaying = false;
  clearTrackArtworkAndTheme();
  clearKineticStage();
  lastFetchedTrackSig = "";
  demoIndex = (demoIndex + direction + DEMO_PLAYLIST.length) % DEMO_PLAYLIST.length;
  demoStartTime = performance.now();
  resetTrackCameraState(true);
  const track = DEMO_PLAYLIST[demoIndex];
  applyRtlDirectionForLines(track.lines, (l) => (l.words || []).join(" "));
  renderLinesToDOM(track.lines, isRtlSong);
  document.getElementById("track-title").textContent = track.title;
  document.getElementById("track-artist").textContent = track.artist;
  updateTrackCardStatus();
  scheduleRender();
}
