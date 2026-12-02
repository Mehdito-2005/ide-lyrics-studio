$ErrorActionPreference = "Continue"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir

$Passed = 0
$Failed = 0

function Pass($msg) {
    $script:Passed++
    Write-Host "[PASS] $msg" -ForegroundColor Green
}

function Fail($msg) {
    $script:Failed++
    Write-Host "[FAIL] $msg" -ForegroundColor Red
}

Write-Host "IDE Lyrics Desktop App Test Suite" -ForegroundColor Cyan

# 1. Resolve Python 3
$PyCmd = Get-Command python -ErrorAction SilentlyContinue
if ($PyCmd) {
    $PyExe = "python"
    $PyPrefix = @()
    Pass "Python found in PATH ($($PyCmd.Source))"
} else {
    $PyLauncher = Get-Command py -ErrorAction SilentlyContinue
    if ($PyLauncher) {
        $PyExe = "py"
        $PyPrefix = @("-3")
        Pass "Python launcher found ($($PyLauncher.Source))"
    } else {
        Fail "Python 3 not found in PATH"
        exit 1
    }
}

# 2. Python syntax check (py_compile) across desktop-app/ and desktop-app/studio/
$PyFiles = @(
    "app.py",
    "smtc_bridge.py",
    "wallpaper_host.py",
    "integrations.py",
    "studio/__init__.py",
    "studio/config.py",
    "studio/autostart.py",
    "studio/server.py",
    "studio/updates.py",
    "studio/tray.py",
    "studio/controller.py"
)
foreach ($file in $PyFiles) {
    $fullPath = Join-Path $ScriptDir $file
    if (-not (Test-Path $fullPath)) {
        Fail "Missing Python file: desktop-app/$file"
        continue
    }
    $compileArgs = @($PyPrefix) + @("-m", "py_compile", $fullPath)
    $out = & $PyExe @compileArgs 2>&1
    if ($LASTEXITCODE -eq 0) {
        Pass "py_compile desktop-app/$file"
    } else {
        Fail "py_compile desktop-app/$file failed: $out"
    }
}

# 3. PowerShell AST syntax check
$PsFiles = @("setup.ps1", "launch.ps1", "build-exe.ps1", "test-desktop-app.ps1")
foreach ($file in $PsFiles) {
    $fullPath = Join-Path $ScriptDir $file
    if (-not (Test-Path $fullPath)) {
        Fail "Missing PowerShell file: desktop-app/$file"
        continue
    }
    $tokens = $null
    $errors = $null
    [System.Management.Automation.Language.Parser]::ParseFile($fullPath, [ref]$tokens, [ref]$errors) | Out-Null
    if ($errors -and $errors.Count -gt 0) {
        $errSummary = ($errors | ForEach-Object { $_.Message }) -join "; "
        Fail "PS AST syntax desktop-app/$file failed: $errSummary"
    } else {
        Pass "PS AST syntax desktop-app/$file"
    }
}

# 4. Run Python unit & invariant checks
$PyTestScript = @'
from datetime import datetime, timedelta, timezone
import html.parser
import inspect
import json
from logging.handlers import RotatingFileHandler
from pathlib import Path
import shutil
import sys
import tempfile
import threading
import time
import urllib.request
import uuid

app_dir = Path(sys.argv[1]).resolve()
repo_root = app_dir.parent
sys.path.insert(0, str(app_dir))

HTML_TEXT = (repo_root / "live-wallpaper.html").read_text(encoding="utf-8")
VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img",
    "input", "link", "meta", "param", "source", "track", "wbr",
}


class _WallpaperChildCounter(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth = None
        self.direct_children = 0

    def handle_starttag(self, tag, attrs):
        if self.depth is not None:
            if self.depth == 1:
                self.direct_children += 1
            if tag.lower() not in VOID_TAGS:
                self.depth += 1
        elif dict(attrs).get("id") == "wallpaper-container":
            self.depth = 1

    def handle_startendtag(self, tag, attrs):
        if self.depth is not None and self.depth == 1:
            self.direct_children += 1

    def handle_endtag(self, tag):
        if self.depth is not None and tag.lower() not in VOID_TAGS:
            self.depth -= 1
            if self.depth == 0:
                self.depth = None


def count_wallpaper_children(html_text: str) -> int:
    parser = _WallpaperChildCounter()
    parser.feed(html_text)
    return parser.direct_children


WALLPAPER_CHILD_COUNT = count_wallpaper_children(HTML_TEXT)

results = []


def check(name, fn):
    try:
        fn()
        results.append((True, name, ""))
    except Exception as exc:
        results.append((False, name, f"{type(exc).__name__}: {exc}"))


def test_imports():
    import app  # noqa: F401
    import integrations  # noqa: F401
    import smtc_bridge  # noqa: F401
    import studio  # noqa: F401
    import studio.autostart  # noqa: F401
    import studio.config  # noqa: F401
    import studio.controller  # noqa: F401
    import studio.server  # noqa: F401
    import studio.tray  # noqa: F401
    import studio.updates  # noqa: F401
    import wallpaper_host  # noqa: F401
    import webview  # noqa: F401
    import pystray  # noqa: F401
    import PIL  # noqa: F401


check("Python module & studio package imports", test_imports)


def test_http_server():
    import app

    server, port = app.start_local_server(repo_root)
    try:
        assert isinstance(port, int) and port > 0, f"Invalid ephemeral port: {port}"
        url = f"http://127.0.0.1:{port}/live-wallpaper.html?desktopApp=1"
        with urllib.request.urlopen(url, timeout=5) as resp:
            assert resp.status == 200, f"Expected HTTP 200, got {resp.status}"
            body = resp.read().decode("utf-8", errors="replace")
            assert "<html" in body.lower(), "Response did not look like HTML"
            assert "onDesktopMediaUpdate" in body, "live-wallpaper.html missing onDesktopMediaUpdate bridge"
    finally:
        app.stop_local_server(server)


check("Local HTTP server serves live-wallpaper.html?desktopApp=1", test_http_server)


def test_config_persistence():
    import app

    with tempfile.TemporaryDirectory() as tmpdir:
        cfg_path = Path(tmpdir) / "config.json"
        assert app.get_saved_mode(cfg_path) == "app", "Default mode should be 'app'"
        for mode in ("wallpaper", "overlay", "app"):
            saved = app.save_mode(mode, cfg_path)
            assert saved == mode
            assert app.get_saved_mode(cfg_path) == mode
            raw = json.loads(cfg_path.read_text(encoding="utf-8"))
            assert raw["mode"] == mode
        raised = False
        try:
            app.save_mode("invalid_mode", cfg_path)
        except ValueError:
            raised = True
        assert raised, "save_mode should reject invalid modes"


check("config.json mode persistence and validation", test_config_persistence)


def test_tray_icon():
    import app

    img = app.create_tray_icon_image(64)
    assert img.size == (64, 64), f"Unexpected icon size: {img.size}"


check("In-memory Pillow tray icon generation", test_tray_icon)


def test_smtc_snapshot():
    from smtc_bridge import SMTCBridge

    sig = inspect.signature(SMTCBridge.__init__)
    params = [p for n, p in sig.parameters.items() if n != "self"]
    if params and params[0].default is inspect.Parameter.empty:
        bridge = SMTCBridge(lambda _snap: None)
    else:
        bridge = SMTCBridge()
    snap = bridge.get_snapshot()
    assert isinstance(snap, dict), f"Snapshot must be dict, got {type(snap)}"
    required_keys = {
        "title", "artist", "album", "status",
        "positionSec", "durationSec", "sourceApp", "artworkDataUrl",
        "playbackType", "mediaKind", "mediaKindReason",
    }
    missing = required_keys - set(snap.keys())
    assert not missing, f"Missing snapshot keys: {sorted(missing)}"
    assert snap["status"] in ("playing", "paused", "stopped"), f"Unexpected status: {snap['status']!r}"
    assert snap["mediaKind"] in ("song", "video"), f"Unexpected mediaKind: {snap['mediaKind']!r}"


check("SMTCBridge.get_snapshot() shape and status values", test_smtc_snapshot)


def test_wallpaper_host_guards():
    from wallpaper_host import WallpaperHost

    host = WallpaperHost()
    assert host.attach_to_wallpaper(0) is False, "attach_to_wallpaper(0) should return False"
    assert host.detach_from_wallpaper(0) is False, "detach_from_wallpaper(0) should return False"
    host.set_always_on_top(0, True)
    host.set_always_on_top(0, False)


check("WallpaperHost safe guards on invalid hwnd=0", test_wallpaper_host_guards)


def test_multimonitor_and_config():
    import app
    from wallpaper_host import WallpaperHost

    monitors = WallpaperHost.list_monitors()
    assert isinstance(monitors, list) and len(monitors) >= 1, "Expected >=1 monitor"
    first = monitors[0]
    for key in ("id", "name", "rect", "workerw_rect", "is_primary"):
        assert key in first, f"Monitor dict missing key {key!r}"
    assert len(first["rect"]) == 4 and first["rect"][2] > 0 and first["rect"][3] > 0
    assert len(first["workerw_rect"]) == 4 and first["workerw_rect"][2] > 0 and first["workerw_rect"][3] > 0

    vrect = WallpaperHost.get_virtual_screen_rect()
    assert len(vrect) == 4 and vrect[0] == 0 and vrect[1] == 0 and vrect[2] > 0 and vrect[3] > 0

    all_rect = WallpaperHost.resolve_monitor_rect("all")
    assert all_rect == vrect, f"resolve_monitor_rect('all') mismatch: {all_rect} != {vrect}"
    prim_rect = WallpaperHost.resolve_monitor_rect("primary")
    assert len(prim_rect) == 4 and prim_rect[2] > 0 and prim_rect[3] > 0
    idx_rect = WallpaperHost.resolve_monitor_rect("0")
    assert len(idx_rect) == 4 and idx_rect[2] > 0 and idx_rect[3] > 0
    scr_rect = WallpaperHost.resolve_monitor_rect("primary", screen_coords=True)
    assert len(scr_rect) == 4 and scr_rect[2] > 0 and scr_rect[3] > 0

    with tempfile.TemporaryDirectory() as tmpdir:
        cfg_path = Path(tmpdir) / "config.json"
        assert app.get_saved_wallpaper_monitor(cfg_path) == "primary"
        assert app.save_wallpaper_monitor("all", cfg_path) == "all"
        assert app.get_saved_wallpaper_monitor(cfg_path) == "all"
        ctrl = app.DesktopAppController(initial_mode="app", config_path=cfg_path)
        api = app.DesktopApi(ctrl)
        assert len(api.get_monitors()) >= 1
        res = api.set_wallpaper_monitor("0")
        assert res.get("ok") is True and res.get("target") == "0"
        assert app.get_saved_wallpaper_monitor(cfg_path) == "0"


check("Multi-monitor enumeration, resolve_monitor_rect & config persistence", test_multimonitor_and_config)


def test_autostart_roundtrip():
    import app

    cmd = app.build_autostart_command()
    assert isinstance(cmd, str) and ("app.py" in cmd or "IDE-Lyrics-Tray.vbs" in cmd), f"Unexpected autostart cmd: {cmd!r}"

    tmp_val = f"IDELyricsStudio_UnitTest_{uuid.uuid4().hex[:12]}"
    try:
        assert app.is_autostart_enabled(reg_value_name=tmp_val) is False
        assert app.set_autostart(True, reg_value_name=tmp_val) is True
        assert app.is_autostart_enabled(reg_value_name=tmp_val) is True
        assert app.set_autostart(False, reg_value_name=tmp_val) is True
        assert app.is_autostart_enabled(reg_value_name=tmp_val) is False
    finally:
        app.set_autostart(False, reg_value_name=tmp_val)


check("Windows autostart HKCU Run round-trip (isolated test key)", test_autostart_roundtrip)


def test_playback_controls_and_tooltip():
    import app
    from smtc_bridge import SMTCBridge

    bridge = SMTCBridge()
    assert bridge.send_command("play_pause") is False, "send_command should return False when not started"
    assert bridge.send_command("next") is False
    assert bridge.send_command("previous") is False
    assert bridge.send_command("unknown_cmd") is False, "Unknown command should safely return False"

    long_tip = app.format_tray_tooltip({"title": "T" * 100, "artist": "A" * 100})
    assert len(long_tip) <= 127, f"Tooltip exceeded 127 chars: {len(long_tip)}"
    assert long_tip.startswith("IDE Lyrics"), f"Unexpected tooltip prefix: {long_tip!r}"
    assert app.format_tray_tooltip({}) == app.WINDOW_TITLE

    with tempfile.TemporaryDirectory() as tmpdir:
        cfg_path = Path(tmpdir) / "config.json"
        ctrl = app.DesktopAppController(initial_mode="app", config_path=cfg_path)
        api = app.DesktopApi(ctrl)
        res = api.media_command("play_pause")
        assert isinstance(res, dict) and res.get("ok") is False and res.get("command") == "play_pause"


check("SMTCBridge.send_command() guards, live tooltip truncation & DesktopApi.media_command()", test_playback_controls_and_tooltip)


def test_geometry_clamping_and_logging():
    import app
    from wallpaper_host import WallpaperHost

    assert WallpaperHost.get_window_rect(0) is None, "get_window_rect(0) should return None"
    assert WallpaperHost.focus_window(0, native_form=None) is False, "focus_window(0) should return False"

    vx, vy, vw, vh = WallpaperHost.get_virtual_screen_bounds()
    clamped_low = WallpaperHost.clamp_rect_to_virtual_screen((-99999, -99999, 640, 400))
    assert clamped_low[0] >= vx and clamped_low[1] >= vy, f"Low coords not clamped: {clamped_low}"
    clamped_high = WallpaperHost.clamp_rect_to_virtual_screen((99999, 99999, 640, 400))
    assert clamped_high[0] + clamped_high[2] <= vx + vw, f"High X not clamped: {clamped_high}"
    assert clamped_high[1] + clamped_high[3] <= vy + vh, f"High Y not clamped: {clamped_high}"
    work_clamped = WallpaperHost.clamp_rect_to_work_area((0, 0, vw + 500, vh + 500))
    assert work_clamped[2] <= vw and work_clamped[3] <= vh and work_clamped[2] >= 280 and work_clamped[3] >= 140, (
        f"Work-area clamp returned invalid bounds: {work_clamped}"
    )

    with tempfile.TemporaryDirectory() as tmpdir:
        cfg_path = Path(tmpdir) / "config.json"
        assert app.get_saved_geometry("app", cfg_path) is None
        app.save_geometry("app", (100, 120, 1100, 700), cfg_path)
        app.save_geometry("overlay", (200, 220, 480, 240), cfg_path)
        assert app.get_saved_geometry("app", cfg_path) == (100, 120, 1100, 700)
        assert app.get_saved_geometry("overlay", cfg_path) == (200, 220, 480, 240)

        log_path = Path(tmpdir) / "test-desktop-app.log"
        logger = app.setup_logging(log_path)
        matched = [
            h for h in logger.handlers
            if isinstance(h, RotatingFileHandler)
            and Path(getattr(h, "baseFilename", "")).resolve() == log_path.resolve()
        ]
        try:
            assert len(matched) == 1, "Expected RotatingFileHandler for test log"
            assert matched[0].maxBytes == 256 * 1024
            assert matched[0].backupCount == 1
            logger.info("desktop-app logging smoke test")
            matched[0].flush()
            assert log_path.exists() and "smoke test" in log_path.read_text(encoding="utf-8")
        finally:
            for h in matched:
                logger.removeHandler(h)
                h.close()


check("Window geometry persistence, virtual screen clamping, get_window_rect(0) & rotating log", test_geometry_clamping_and_logging)


def test_cross_platform_helpers():
    import app
    import smtc_bridge
    import wallpaper_host

    pctl_snap = smtc_bridge._parse_playerctl_output(
        "Playing\tspotify\tStarboy\tThe Weeknd\tStarboy\t45000000\t230000000\thttps://example.com/art.jpg"
    )
    assert pctl_snap["status"] == "playing"
    assert pctl_snap["sourceApp"] == "Spotify"
    assert pctl_snap["title"] == "Starboy"
    assert pctl_snap["artist"] == "The Weeknd"
    assert abs(pctl_snap["positionSec"] - 45.0) < 0.01
    assert abs(pctl_snap["durationSec"] - 230.0) < 0.01

    mc_snap = smtc_bridge._parse_media_control_output(
        '{"title":"Midnight City","artist":"M83","album":"Hurry Up","playing":true,"elapsedTime":42.5,"duration":243.0,"bundleIdentifier":"com.spotify.client"}'
    )
    assert mc_snap["status"] == "playing"
    assert mc_snap["sourceApp"] == "Spotify"
    assert mc_snap["title"] == "Midnight City"
    assert abs(mc_snap["positionSec"] - 42.5) < 0.01
    assert abs(mc_snap["durationSec"] - 243.0) < 0.01
    assert smtc_bridge._parse_media_control_output("null")["status"] == "stopped"

    np_snap = smtc_bridge._parse_nowplaying_output(
        "Reflections\nThe Neighbourhood\nHard To Imagine\n1\n62.5\n244.0\nMusic\nnull\n"
    )
    assert np_snap["status"] == "playing"
    assert np_snap["title"] == "Reflections"
    assert np_snap["artist"] == "The Neighbourhood"
    assert abs(np_snap["positionSec"] - 62.5) < 0.01
    assert abs(np_snap["durationSec"] - 244.0) < 0.01

    osa_snap = smtc_bridge._parse_applescript_output(
        "Spotify\tpaused\tBlinding Lights\tThe Weeknd\tAfter Hours\t12.5\t200000\t"
    )
    assert osa_snap["status"] == "paused"
    assert osa_snap["sourceApp"] == "Spotify"
    assert abs(osa_snap["durationSec"] - 200.0) < 0.01

    xrandr_sample = (
        "Screen 0: minimum 320 x 200, current 4480 x 1440\n"
        "DP-1 connected primary 2560x1440+0+0 (normal)\n"
        "HDMI-1 connected 1920x1080+2560+0 (normal)\n"
        "DP-2 disconnected\n"
    )
    mons = wallpaper_host._parse_xrandr_monitors(xrandr_sample)
    assert len(mons) == 2
    assert mons[0]["is_primary"] is True and mons[0]["rect"] == (0, 0, 2560, 1440)
    assert mons[1]["is_primary"] is False and mons[1]["rect"] == (2560, 0, 1920, 1080)

    plist_xml = app.render_macos_launchagent_plist(["/Applications/IDE-Lyrics-Studio.app/Contents/MacOS/IDE-Lyrics-Studio"])
    assert "<key>RunAtLoad</key>" in plist_xml and "com.idelyrics.studio" in plist_xml
    desktop_entry = app.render_linux_autostart_desktop("/usr/local/bin/IDE-Lyrics-Studio")
    assert "[Desktop Entry]" in desktop_entry and "Exec=/usr/local/bin/IDE-Lyrics-Studio" in desktop_entry


check("Cross-platform macOS/Linux media parsers, xrandr monitors & autostart templates", test_cross_platform_helpers)


def test_version_and_updates():
    import app

    assert app.APP_VERSION == "1.1.1", f"Expected APP_VERSION='1.1.1', got {app.APP_VERSION!r}"
    assert app.GITHUB_REPO == "Mehdito-2005/ide-lyrics-studio", f"Unexpected GITHUB_REPO: {app.GITHUB_REPO!r}"

    ver_txt = (app_dir / "version_info.txt").read_text(encoding="utf-8")
    assert 'StringStruct("FileVersion", "1.1.1")' in ver_txt
    assert 'StringStruct("ProductVersion", "1.1.1")' in ver_txt
    assert "filevers=(1, 1, 1, 0)" in ver_txt
    assert "prodvers=(1, 1, 1, 0)" in ver_txt
    iss_txt = (app_dir / "installer.iss").read_text(encoding="utf-8")
    assert '#define MyAppVersion "1.1.1"' in iss_txt
    brew_txt = (app_dir / "homebrew" / "ide-lyrics-studio.rb").read_text(encoding="utf-8")
    assert 'version "1.1.1"' in brew_txt

    assert app.is_newer_version("1.1.2", "1.1.1") is True
    assert app.is_newer_version("v1.1.2", "1.1.1") is True
    assert app.is_newer_version("v1.2", "1.1.9") is True
    assert app.is_newer_version("1.10.0", "1.1.1") is True
    assert app.is_newer_version("1.1.1.1", "1.1.1") is True
    assert app.is_newer_version("1.1.1", "1.1.1-beta.1") is True
    assert app.is_newer_version("1.1.1-beta.2", "1.1.1-beta.1") is True
    assert app.is_newer_version("1.1.1", "1.1.1") is False
    assert app.is_newer_version("v1.1.1", "1.1.1") is False
    assert app.is_newer_version("1.1.0", "1.1.1") is False
    assert app.is_newer_version("1.1.1-beta.1", "1.1.1") is False
    assert app.is_newer_version("", "1.1.1") is False
    assert app.is_newer_version("1.1.2", "") is False
    assert app.is_newer_version("not-a-version", "1.1.1") is False
    assert app.is_newer_version("1..2", "1.1.1") is False

    with tempfile.TemporaryDirectory() as tmpdir:
        cfg_path = Path(tmpdir) / "config.json"
        ctrl = app.DesktopAppController(initial_mode="app", config_path=cfg_path)
        api = app.DesktopApi(ctrl)
        assert api.get_version() == "1.1.1"

        orig_query = app._query_latest_release
        try:
            done = threading.Event()
            captured = {}

            def _mock_newer(repo=app.GITHUB_REPO, current_version=app.APP_VERSION, timeout=4.0):
                return {
                    "ok": True,
                    "current": current_version,
                    "latest": "v1.1.2",
                    "update_available": True,
                    "url": f"https://github.com/{repo}/releases/tag/v1.1.2",
                }

            app._query_latest_release = _mock_newer
            t = app.check_for_updates(
                on_complete=lambda res: (captured.update(res), done.set()),
                open_browser=False,
            )
            assert isinstance(t, threading.Thread)
            assert done.wait(timeout=3.0), "check_for_updates callback did not complete"
            assert captured.get("ok") is True and captured.get("update_available") is True

            ctrl.check_for_updates(open_browser=False)
            for _ in range(60):
                if not ctrl._checking_updates:
                    break
                threading.Event().wait(0.05)
            assert "1.1.2" in ctrl._update_label, f"Unexpected tray update label: {ctrl._update_label!r}"
        finally:
            app._query_latest_release = orig_query


check("Version 1.1.1 metadata, semver comparison & background update checker", test_version_and_updates)


def test_pystray_menu_validation():
    import pystray
    import app

    with tempfile.TemporaryDirectory() as tmpdir:
        cfg_path = Path(tmpdir) / "config.json"
        ctrl = app.DesktopAppController(initial_mode="app", config_path=cfg_path)
        menu = ctrl.build_tray_menu()
        assert isinstance(menu, pystray.Menu)
        assert bool(menu) is True, "Root tray menu should evaluate truthy"

        seen_labels = []
        seen_submenus = []

        def _validate_menu(m, depth=0):
            assert bool(m) is True, f"Menu at depth {depth} should be non-empty"
            items = list(m)
            assert len(items) > 0
            for item in items:
                text = item.text
                _ = item.visible
                _ = item.enabled
                _ = item.checked
                _ = item.radio
                _ = item.default
                if depth == 0:
                    seen_labels.append(text)
                if item.submenu is not None:
                    seen_submenus.append(text)
                    _validate_menu(item.submenu, depth + 1)

        _validate_menu(menu)
        assert "Check for Updates" in seen_labels, f"Missing 'Check for Updates' in tray menu: {seen_labels!r}"
        assert "Command Palette" in seen_labels, f"Missing 'Command Palette' in tray menu: {seen_labels!r}"
        assert "Setup Wizard & Integrations..." in seen_labels, f"Missing Setup Wizard in tray menu: {seen_labels!r}"
        assert "Quick Vibe" in seen_submenus, f"Missing 'Quick Vibe' submenu: {seen_submenus!r}"
        assert "Playback" in seen_submenus, f"Missing 'Playback' submenu: {seen_submenus!r}"
        assert "Mini Overlay Side" in seen_submenus, f"Missing 'Mini Overlay Side' submenu: {seen_submenus!r}"
        assert "Wallpaper Display" in seen_submenus, f"Missing 'Wallpaper Display' submenu: {seen_submenus!r}"
        assert "Auto-Pause When Hidden" in seen_submenus, f"Missing 'Auto-Pause When Hidden' submenu: {seen_submenus!r}"


check("pystray tray menu & submenu structure validation", test_pystray_menu_validation)


def test_setup_wizard_and_integrations():
    import app
    import integrations

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        cfg_path = tmp / "config.json"

        assert app.is_wizard_completed(cfg_path) is False
        ctrl = app.DesktopAppController(initial_mode="app", config_path=cfg_path)
        api = app.DesktopApi(ctrl)
        assert api.is_wizard_needed() is True
        state = api.get_setup_state()
        assert state["version"] == "1.1.1" and "integrations" in state
        api.mark_wizard_completed()
        assert app.is_wizard_completed(cfg_path) is True
        assert api.is_wizard_needed() is False

        fake_src = tmp / "mock_source"
        (fake_src / "spicetify").mkdir(parents=True)
        (fake_src / "index.js").write_text("console.log('cider');\n", encoding="utf-8")
        (fake_src / "plugin.json").write_text('{"identifier":"sh.cider.ide-lyric-visualizer"}\n', encoding="utf-8")
        (fake_src / "spicetify" / "ideLyrics.js").write_text("console.log('spicetify');\n", encoding="utf-8")

        cider_plugins = tmp / "FakeCider" / "plugins"
        cider_plugins.mkdir(parents=True)
        legacy_dir = cider_plugins / integrations.CIDER_LEGACY_DIR_NAME
        legacy_dir.mkdir()
        (legacy_dir / "old.txt").write_text("legacy", encoding="utf-8")

        res_cider = integrations.install_cider_plugin(
            fake_src, target_roots=[cider_plugins], allow_download=False
        )
        assert res_cider["ok"] is True, f"Cider install failed: {res_cider}"
        assert not legacy_dir.exists(), "Legacy duplicate Cider folder should be cleaned"
        assert (cider_plugins / integrations.CIDER_PLUGIN_ID / "index.js").is_file()
        det = integrations.detect_integrations(
            fake_src, cider_roots=[cider_plugins], spicetify_bin="", spicetify_extensions_dir=tmp / "sp" / "Extensions"
        )
        assert det["cider"]["installed"] is True

        res_un_cider = integrations.uninstall_cider_plugin(target_roots=[cider_plugins])
        assert res_un_cider["ok"] is True and not (cider_plugins / integrations.CIDER_PLUGIN_ID).exists()

        sp_ext_dir = tmp / "FakeSpicetify" / "Extensions"
        res_sp = integrations.install_spicetify_extension(
            fake_src, extensions_dir=sp_ext_dir, spicetify_bin="", allow_download=False, run_cli=False
        )
        assert res_sp["ok"] is True and (sp_ext_dir / "ideLyrics.js").is_file(), f"Spicetify install failed: {res_sp}"
        det_sp = integrations.detect_integrations(
            fake_src, cider_roots=[], spicetify_bin="", spicetify_extensions_dir=sp_ext_dir
        )
        assert det_sp["spicetify"]["installed"] is True
        res_un_sp = integrations.uninstall_spicetify_extension(extensions_dir=sp_ext_dir, spicetify_bin="", run_cli=False)
        assert res_un_sp["ok"] is True and not (sp_ext_dir / "ideLyrics.js").exists()

        assert "wallpaper" not in state["integrations"]
        assert not hasattr(integrations, "export_wallpaper_package")


check("Setup Wizard persistence & offline Cider/Spicetify integrations", test_setup_wizard_and_integrations)


def test_timeline_extrapolation_and_overlay_dock():
    import app
    import smtc_bridge
    from wallpaper_host import WallpaperHost

    now_utc = datetime.now(timezone.utc)
    track_key = ("Apple Music", "Starboy", "The Weeknd")
    pos, _ = smtc_bridge._extrapolate_position_sec(
        10.0, "playing", now_utc - timedelta(seconds=3.0), now_utc, None, track_key, 100.0
    )
    assert abs(pos - 13.0) < 0.05, f"Expected ~13.0, got {pos}"
    pos1, a1 = smtc_bridge._extrapolate_position_sec(20.0, "playing", None, now_utc, None, track_key, 200.0)
    assert abs(pos1 - 20.0) < 0.01
    pos2, a2 = smtc_bridge._extrapolate_position_sec(20.0, "playing", None, now_utc, a1, track_key, 202.25)
    assert abs(pos2 - 22.25) < 0.01, f"Expected monotonic +2.25s fallback, got {pos2}"
    pos3, a3 = smtc_bridge._extrapolate_position_sec(20.0, "paused", now_utc, now_utc, a2, track_key, 205.0)
    assert abs(pos3 - 20.0) < 0.01 and a3 is None

    host = WallpaperHost()
    assert WallpaperHost.set_window_rect(0, (0, 0, 500, 500), native_form=None) is False
    assert host.attach_to_wallpaper(0, native_form=None) is False
    assert host.detach_from_wallpaper(0, native_form=None) is False
    assert host.set_taskbar_visible(0, False, native_form=None) is False
    assert host.set_always_on_top(0, True, native_form=None) is False

    with tempfile.TemporaryDirectory() as tmpdir:
        cfg_path = Path(tmpdir) / "config.json"
        assert app.get_saved_overlay_side(cfg_path) == "right"
        ctrl = app.DesktopAppController(initial_mode="overlay", config_path=cfg_path)
        api = app.DesktopApi(ctrl)
        assert api.get_overlay_side() == "right"
        res_left = api.snap_overlay_side("left")
        assert res_left["ok"] is True and res_left["side"] == "left"
        assert app.get_saved_overlay_side(cfg_path) == "left"
        res_right = api.snap_overlay_side("right")
        assert res_right["ok"] is True and res_right["side"] == "right"
        assert res_right["rect"][0] > res_left["rect"][0]


check("SMTC timeline extrapolation, WallpaperHost guards & overlay dock snapping", test_timeline_extrapolation_and_overlay_dock)


def test_song_vs_video_classification():
    import app
    import smtc_bridge

    cases = [
        ("Spotify song", dict(title="Blinding Lights", artist="The Weeknd", album="After Hours", source_app="Spotify", duration_sec=200, playback_type="video"), "song"),
        ("Apple Music song", dict(title="Starboy", artist="The Weeknd", album="Starboy", source_app="Apple Music", duration_sec=230), "song"),
        ("Chrome YT official MV", dict(title="The Weeknd - Blinding Lights (Official Video)", artist="The Weeknd", source_app="Chrome", duration_sec=263, playback_type="video"), "song"),
        ("Chrome YT Topic channel", dict(title="Starboy", artist="The Weeknd - Topic", album="Starboy", source_app="Chrome", duration_sec=230, playback_type="video"), "song"),
        ("Chrome YT Artist - Song", dict(title="Daft Punk - Instant Crush ft. Julian Casablancas", artist="Daft PunkVEVO", source_app="Chrome", duration_sec=339, playback_type="video"), "song"),
        ("Chrome YT vlog", dict(title="My Morning Routine Vlog", artist="SomeCreator", source_app="Chrome", duration_sec=310, playback_type="video"), "video"),
        ("Chrome YT long gaming", dict(title="I Survived 100 Days in Hardcore Minecraft", artist="Luke TheNotable", source_app="Chrome", duration_sec=2410, playback_type="video"), "video"),
        ("Chrome YT tutorial", dict(title="Python Asyncio Tutorial", artist="TechChannel", source_app="Chrome", duration_sec=600, playback_type="video"), "video"),
        ("Chrome Twitch live", dict(title="Ranked Grind", artist="Shroud", source_app="Chrome", duration_sec=0, playback_type="video"), "video"),
        ("Chrome Shorts clip", dict(title="Cool trick", artist="Creator", source_app="Chrome", duration_sec=18, playback_type="video"), "video"),
        ("VLC mp4 video", dict(title="movie_clip.mp4", artist="", source_app="VLC", duration_sec=120, playback_type="video"), "video"),
        ("VLC flac music", dict(title="Track 01.flac", artist="Artist", album="LP", source_app="VLC", duration_sec=210, playback_type="music"), "song"),
        ("Netflix movie", dict(title="Inception", artist="", source_app="Netflix", duration_sec=8800, playback_type="video"), "video"),
    ]
    for label, kw, expected in cases:
        kind, reason = smtc_bridge.classify_media_kind(**kw)
        assert kind == expected, f"{label}: expected {expected}, got {kind} (reason={reason})"

    ytm_snap = smtc_bridge._parse_playerctl_output(
        "Playing\tchromium\tDaydreaming\tRadiohead\t\t30000000\t384000000\t\thttps://music.youtube.com/watch?v=123\tAlternative"
    )
    assert ytm_snap["mediaKind"] == "song", f"Expected song for music.youtube.com URL, got {ytm_snap}"
    yt_vid_snap = smtc_bridge._parse_playerctl_output(
        "Playing\tchrome\tMy Coding Vlog\tDevChannel\tYouTube\t45000000\t600000000\t\thttps://www.youtube.com/watch?v=abc\t"
    )
    assert yt_vid_snap["mediaKind"] == "video", f"Expected video for YT vlog, got {yt_vid_snap}"

    vid_tip = app.format_tray_tooltip({"title": "Python Asyncio Tutorial", "artist": "TechChannel", "mediaKind": "video"})
    assert "[Video]" in vid_tip and len(vid_tip) <= 127, f"Unexpected video tooltip: {vid_tip!r}"
    long_vid_tip = app.format_tray_tooltip({"title": "V" * 100, "artist": "C" * 100, "mediaKind": "video"})
    assert "[Video]" in long_vid_tip and len(long_vid_tip) <= 127


check("Song vs. video classifier, playerctl URL/genre parsing & video tray tooltip", test_song_vs_video_classification)


def test_transparent_mini_overlay_controls():
    import app
    from wallpaper_host import WallpaperHost

    host = WallpaperHost()
    assert host.set_overlay_appearance(0, True, native_form=None) is False
    assert host.set_overlay_appearance(0, False, native_form=None) is False
    assert host.set_window_z_layer(0, "top", native_form=None) is False
    assert host.set_window_z_layer(0, "bottom", native_form=None) is False
    assert WallpaperHost.start_window_drag(0, native_form=None) is False

    with tempfile.TemporaryDirectory() as tmpdir:
        cfg_path = Path(tmpdir) / "config.json"
        assert app.get_saved_overlay_on_top(cfg_path) is True
        assert app.save_overlay_on_top(False, cfg_path) is False
        assert app.get_saved_overlay_on_top(cfg_path) is False

        ctrl = app.DesktopAppController(initial_mode="overlay", config_path=cfg_path)
        api = app.DesktopApi(ctrl)
        assert api.get_overlay_on_top() is False
        toggled = api.toggle_overlay_on_top()
        assert toggled["ok"] is True and toggled["on_top"] is True
        assert app.get_saved_overlay_on_top(cfg_path) is True

        res_left = api.snap_overlay_side("left")
        res_center = api.snap_overlay_side("center")
        res_right = api.snap_overlay_side("right")
        assert res_center["ok"] is True and res_center["side"] == "center"
        assert res_left["rect"][0] < res_center["rect"][0] < res_right["rect"][0]
        assert res_center["rect"][1] > res_left["rect"][1]
        assert app.get_saved_overlay_side(cfg_path) == "right"

        drag_res = api.start_window_drag()
        assert isinstance(drag_res, dict) and drag_res.get("ok") is False


check("Transparent floating Mini Overlay, dock positions, layer toggle & drag guard", test_transparent_mini_overlay_controls)


def test_ghost_mode_opacity_and_auto_yield_rules():
    import app
    import wallpaper_host
    from smtc_bridge import SMTCBridge
    from wallpaper_host import WallpaperHost, clamp_overlay_opacity

    mons = wallpaper_host._parse_xrandr_monitors(
        "DP-1 connected primary 1920x1080+1920+0 (normal)\n"
        "HDMI-1 connected 1920x1080+0+0 (normal)\n"
    )
    assert len(mons) == 2 and mons[0]["workerw_rect"] == mons[0]["rect"]

    assert clamp_overlay_opacity(-1) == 0.25
    assert clamp_overlay_opacity(0.65) == 0.65
    assert clamp_overlay_opacity(2.0) == 1.0
    assert clamp_overlay_opacity("bad") == 1.0
    assert clamp_overlay_opacity(True) == 1.0
    assert WallpaperHost().set_click_through(0, True, native_form=None) is False
    assert WallpaperHost().set_window_opacity(0, 0.6, native_form=None) is False
    assert hasattr(wallpaper_host, "_apply_windows_dwm_overlay_attrs")
    assert wallpaper_host._apply_windows_dwm_overlay_attrs(0, True) is None

    assert WallpaperHost.evaluate_yield_state("auto", is_locked=True, is_fullscreen=True, is_battery_saver=True) == {"paused": True, "reason": "locked"}
    assert WallpaperHost.evaluate_yield_state("auto", is_locked=False, is_fullscreen=True, is_battery_saver=False) == {"paused": True, "reason": "fullscreen"}
    assert WallpaperHost.evaluate_yield_state("auto", is_locked=False, is_fullscreen=False, is_battery_saver=True) == {"paused": True, "reason": "battery"}
    assert WallpaperHost.evaluate_yield_state("auto", is_locked=False, is_fullscreen=False, is_battery_saver=False) == {"paused": False, "reason": "active"}
    assert WallpaperHost.evaluate_yield_state("auto", is_locked=False, is_fullscreen=False, is_maximized=True, is_other_app_focused=True, is_battery_saver=False) == {"paused": False, "reason": "active"}
    assert WallpaperHost.evaluate_yield_state("maximized", is_locked=False, is_fullscreen=False, is_maximized=True, is_other_app_focused=True, is_battery_saver=False) == {"paused": True, "reason": "maximized"}
    assert WallpaperHost.evaluate_yield_state("maximized", is_locked=False, is_fullscreen=False, is_maximized=False, is_other_app_focused=True, is_battery_saver=False) == {"paused": False, "reason": "active"}
    assert WallpaperHost.evaluate_yield_state("focused", is_locked=False, is_fullscreen=False, is_maximized=False, is_other_app_focused=True, is_battery_saver=False) == {"paused": True, "reason": "focused"}
    assert WallpaperHost.evaluate_yield_state("focused", is_locked=False, is_fullscreen=False, is_maximized=False, is_other_app_focused=False, is_battery_saver=False) == {"paused": False, "reason": "active"}
    assert WallpaperHost.evaluate_yield_state("focused", is_locked=True, is_fullscreen=False, is_maximized=False, is_other_app_focused=True, is_battery_saver=False) == {"paused": True, "reason": "locked"}
    assert WallpaperHost.evaluate_yield_state("battery_only", is_locked=True, is_fullscreen=True, is_battery_saver=False) == {"paused": False, "reason": "active"}
    assert WallpaperHost.evaluate_yield_state("off", is_locked=True, is_fullscreen=True, is_battery_saver=True) == {"paused": False, "reason": "active"}

    yield_snap = WallpaperHost.detect_desktop_yield_state(own_hwnd=0)
    assert set(("is_locked", "is_fullscreen", "is_maximized", "is_other_app_focused", "is_battery_saver")).issubset(yield_snap.keys())

    bridge = SMTCBridge()
    assert bridge.set_poll_interval(1.5) == 1.5
    assert bridge.set_poll_interval(0.01) == 0.08

    with tempfile.TemporaryDirectory() as tmpdir:
        cfg_path = Path(tmpdir) / "config.json"
        ctrl = app.DesktopAppController(initial_mode="overlay", config_path=cfg_path)
        api = app.DesktopApi(ctrl)

        res_ghost = api.toggle_overlay_click_through()
        assert res_ghost["ok"] is True and res_ghost["click_through"] is True
        assert api.get_overlay_click_through() is True

        res_op = api.set_overlay_opacity(0.55)
        assert res_op["ok"] is True and abs(res_op["opacity"] - 0.55) < 0.001
        assert api.set_overlay_opacity(0.05)["opacity"] == 0.25

        for mode in ("battery_only", "maximized", "focused"):
            res_yield = api.set_auto_yield_mode(mode)
            assert res_yield["ok"] is True and api.get_auto_yield_mode() == mode
        assert "paused" in api.get_power_yield_state()

        menu_items = list(ctrl.build_tray_menu())
        labels = [it.text for it in menu_items]
        assert "Auto-Pause When Hidden" in labels, f"Missing Auto-Pause submenu in tray: {labels!r}"
        overlay_item = next(it for it in menu_items if it.text == "Mini Overlay Side")
        overlay_sub = [sub.text for sub in list(overlay_item.submenu)]
        assert "Click-Through (Ghost Mode)" in overlay_sub and "Overlay Opacity" in overlay_sub
        yield_item = next(it for it in menu_items if it.text == "Auto-Pause When Hidden")
        yield_sub = [sub.text for sub in list(yield_item.submenu)]
        assert "When Another App Is Maximized" in yield_sub
        assert "Whenever Another App Is Open" in yield_sub
        ctrl.shutdown(destroy_window=False)


check("Overlay Ghost Mode, native opacity & Smart Auto-Yield rules", test_ghost_mode_opacity_and_auto_yield_rules)


def test_macos_linux_runtime_and_packaging():
    import app
    import smtc_bridge
    import wallpaper_host
    from wallpaper_host import WallpaperHost

    assert smtc_bridge._safe_float("42,5") == 42.5
    osa = smtc_bridge._parse_applescript_output("Spotify\tplaying\tSong\tArtist\tAlb\t42,5\t210000\t")
    assert osa["status"] == "playing" and abs(osa["positionSec"] - 42.5) < 0.01 and abs(osa["durationSec"] - 210.0) < 0.01
    assert 'if application "Spotify" is running then' in smtc_bridge._MACOS_POLL_APPLESCRIPT
    assert 'if application "Music" is running then' in smtc_bridge._MACOS_POLL_APPLESCRIPT
    assert smtc_bridge._MACOS_POLL_APPLESCRIPT.count("try") >= 3

    gdbus_sample = "({'PlaybackStatus': <'Playing'>, 'Metadata': <{'xesam:title': <\"Don't Stop Me Now\">, 'xesam:artist': <['Queen']>, 'xesam:album': <'Jazz'>, 'mpris:length': <int64 209000000>}>, 'Position': <int64 15000000>},)"
    gd_snap = smtc_bridge._parse_gdbus_properties(gdbus_sample, "spotify")
    assert gd_snap["title"] == "Don't Stop Me Now" and gd_snap["artist"] == "Queen" and gd_snap["sourceApp"] == "Spotify"

    assert wallpaper_host._get_macos_wallpaper_level() > wallpaper_host._MACOS_DESKTOP_WINDOW_LEVEL
    assert WallpaperHost.prepare_linux_window(0) is False
    assert WallpaperHost.present_linux_window(0) is False

    called = threading.Event()
    server, port = app.start_local_server(repo_root, on_show_request=lambda: called.set())
    try:
        with tempfile.TemporaryDirectory() as tmpdir:
            port_file = Path(tmpdir) / "runtime_port"
            port_file.write_text(str(port), encoding="utf-8")
            assert app.notify_running_instance_show(port_file=port_file, default_port=port) is True
            assert called.wait(timeout=2.0), "POST /_studio/show did not invoke callback"
    finally:
        app.stop_local_server(server)

    build_exe = (app_dir / "build-exe.ps1").read_text(encoding="utf-8")
    assert '"--collect-submodules", "studio"' in build_exe, "build-exe.ps1 must bundle studio package"

    build_mac = (app_dir / "build-mac.sh").read_text(encoding="utf-8")
    for token in ("NSAppleEventsUsageDescription", "NSAllowsLocalNetworking", '--hidden-import "Quartz"', '--collect-submodules "studio"'):
        assert token in build_mac, f"Missing macOS build token: {token}"

    build_linux = (app_dir / "build-linux.sh").read_text(encoding="utf-8")
    for token in ("WEBKIT_DISABLE_DMABUF_RENDERER", "GDK_BACKEND", "studio"):
        assert token in build_linux, f"Missing Linux build token: {token}"

    flatpak_yml = (app_dir / "flatpak" / "com.idelyrics.studio.yml").read_text(encoding="utf-8")
    assert "project.json" not in flatpak_yml and "LivelyProperties.json" not in flatpak_yml


check("macOS & Linux parsers, single-instance wake-up & packaging invariants", test_macos_linux_runtime_and_packaging)


def test_runtime_performance_and_ipc_optimizations():
    import app
    import smtc_bridge
    import studio.controller as controller_mod
    import wallpaper_host
    from smtc_bridge import SMTCBridge

    with tempfile.TemporaryDirectory() as tmpdir:
        cfg_path = Path(tmpdir) / "config.json"

        # Single config read on controller startup
        load_calls = []
        orig_load = controller_mod.load_config
        try:
            def _counting_load(path=app.CONFIG_PATH):
                load_calls.append(path)
                return orig_load(path)

            controller_mod.load_config = _counting_load
            ctrl = app.DesktopAppController(initial_mode="app", config_path=cfg_path, start_hidden=False)
            assert len(load_calls) == 1, f"Expected 1 config load on init, got {len(load_calls)}"
        finally:
            controller_mod.load_config = orig_load

        ctrl.smtc_bridge = SMTCBridge()
        ctrl._is_loaded.set()

        eval_calls = []

        class _FakeWin:
            hidden = False

            def hide(self):
                self.hidden = True

            def show(self):
                self.hidden = False

            def resize(self, w, h):
                pass

            def move(self, x, y):
                pass

            def evaluate_js(self, js):
                eval_calls.append(js)

        ctrl.window = _FakeWin()
        ctrl._window_visible = True

        # Rapid burst push_media_update -> single coalescing worker & hash-based artwork dedup
        b64_art = "data:image/png;base64,AAAA"
        for idx in range(12):
            ctrl.push_media_update({
                "title": "Kinetic Song",
                "artist": "Studio Artist",
                "status": "playing",
                "positionSec": float(idx),
                "artworkDataUrl": b64_art,
            })
        time.sleep(0.15)
        media_evals = [c for c in eval_calls if "onDesktopMediaUpdate" in c]
        assert 1 <= len(media_evals) <= 4, f"Expected coalesced media updates (1..4), got {len(media_evals)}"
        last_payload = json.loads(media_evals[-1].split("onDesktopMediaUpdate(", 1)[1][:-1])
        assert last_payload.get("positionSec") == 11.0, f"Latest snapshot should win, got {last_payload!r}"
        assert ctrl._last_pushed_media_art is not None and isinstance(ctrl._last_pushed_media_art[3], bytes)
        assert len(ctrl._last_pushed_media_art[3]) == 32, "Artwork dedup key should store SHA-256 digest bytes"

        eval_calls.clear()
        ctrl.push_media_update({
            "title": "Kinetic Song",
            "artist": "Studio Artist",
            "status": "playing",
            "positionSec": 12.0,
            "artworkDataUrl": b64_art,
        })
        time.sleep(0.12)
        media_evals2 = [c for c in eval_calls if "onDesktopMediaUpdate" in c]
        assert len(media_evals2) == 1
        second_payload = json.loads(media_evals2[0].split("onDesktopMediaUpdate(", 1)[1][:-1])
        assert "artworkDataUrl" not in second_payload, "Unchanged artworkDataUrl should be omitted on position ticks"

        # open_settings_in_app_mode switches overlay -> app, focuses window & serializes openSettingsDrawer
        eval_calls.clear()
        focus_calls = []
        click_through_calls = []
        orig_focus = ctrl.wallpaper_host.focus_window
        orig_ct = ctrl.wallpaper_host.set_click_through
        orig_hwnd = ctrl.get_hwnd
        try:
            ctrl.mode = "overlay"
            ctrl.overlay_click_through = True
            ctrl.get_hwnd = lambda: 424242
            ctrl.wallpaper_host.focus_window = lambda h, native_form=None: (focus_calls.append(h), True)[1]
            ctrl.wallpaper_host.set_click_through = lambda h, en, native_form=None: (click_through_calls.append((h, bool(en))), True)[1]
            ctrl.open_settings_in_app_mode()
            time.sleep(0.15)
            assert ctrl.mode == "app", f"Expected mode='app', got {ctrl.mode!r}"
            assert len(focus_calls) >= 1, "open_settings_in_app_mode must focus the App Window"
            assert any(en is False for _, en in click_through_calls), "Switching overlay -> app must clear click-through"
            assert any("openSettingsDrawer" in c for c in eval_calls), f"Expected openSettingsDrawer JS eval, got {eval_calls!r}"
            assert ctrl._js_executor is None or ctrl._js_executor._max_workers == 1, "JS executor must be FIFO serialized (max_workers=1)"
        finally:
            ctrl.wallpaper_host.focus_window = orig_focus
            ctrl.wallpaper_host.set_click_through = orig_ct
            ctrl.get_hwnd = orig_hwnd

        # hide_to_tray() -> pauses yield + smtc poll >= 1.5s + skips JS eval
        eval_calls.clear()
        ctrl.hide_to_tray()
        assert ctrl.get_power_yield_state()["paused"] is True
        assert ctrl.smtc_bridge._get_poll_interval() >= 1.5
        ctrl.push_media_update({"title": "Hidden Song", "artist": "A", "status": "playing", "positionSec": 1.0})
        time.sleep(0.1)
        assert not any("onDesktopMediaUpdate" in c for c in eval_calls), "Must skip JS eval while hidden to tray"

        # show_existing_window() -> restores active polling & unpauses yield
        detect_calls = []
        orig_detect = ctrl.wallpaper_host.detect_desktop_yield_state
        try:
            ctrl.wallpaper_host.detect_desktop_yield_state = lambda **kw: (
                detect_calls.append(kw),
                {"is_locked": False, "is_fullscreen": False, "is_maximized": False, "is_other_app_focused": False, "is_battery_saver": False},
            )[1]
            ctrl.show_existing_window()
            assert ctrl.get_power_yield_state()["paused"] is False
            assert ctrl.smtc_bridge._get_poll_interval() <= 0.2

            # auto_yield_mode == 'off' skips detect_desktop_yield_state
            detect_calls.clear()
            ctrl.set_auto_yield_mode("off")
            st_off = ctrl._evaluate_current_yield()
            assert st_off["paused"] is False and len(detect_calls) == 0, f"Expected 0 detect calls in off mode, got {len(detect_calls)}"
        finally:
            ctrl.wallpaper_host.detect_desktop_yield_state = orig_detect
            ctrl.shutdown(destroy_window=False)

        # Initial load with start_hidden=True emits onDesktopPowerStateChanged exactly once
        hidden_evals = []
        hidden_ctrl = app.DesktopAppController(initial_mode="app", config_path=cfg_path, start_hidden=True)

        class _HiddenWin(_FakeWin):
            def evaluate_js(self, js):
                hidden_evals.append(js)

        hidden_ctrl.window = _HiddenWin()
        hidden_ctrl.on_webview_loaded()
        time.sleep(0.2)
        power_calls = [c for c in hidden_evals if "onDesktopPowerStateChanged" in c]
        assert len(power_calls) == 1, f"Expected 1 power state notification on hidden load, got {len(power_calls)}"
        hidden_ctrl.shutdown(destroy_window=False)

    # Cached shutil.which in wallpaper_host and smtc_bridge
    wallpaper_host._LINUX_WHICH_CACHE.clear()
    smtc_bridge._UNIX_WHICH_CACHE.clear()
    which_calls = []
    orig_which = shutil.which
    try:
        shutil.which = lambda name: (which_calls.append(name), f"/usr/bin/{name}")[1]
        assert wallpaper_host._which_cached("xprop") == "/usr/bin/xprop"
        assert wallpaper_host._which_cached("xprop") == "/usr/bin/xprop"
        assert smtc_bridge._which_unix("playerctl") == "/usr/bin/playerctl"
        assert smtc_bridge._which_unix("playerctl") == "/usr/bin/playerctl"
        assert which_calls == ["xprop", "playerctl"], f"Expected cached shutil.which lookups, got {which_calls!r}"
    finally:
        shutil.which = orig_which
        wallpaper_host._LINUX_WHICH_CACHE.clear()
        smtc_bridge._UNIX_WHICH_CACHE.clear()


check("Runtime performance, coalesced IPC, artwork hash dedup & binary lookup caching", test_runtime_performance_and_ipc_optimizations)


def test_live_wallpaper_html_invariants():
    assert WALLPAPER_CHILD_COUNT == 12, (
        f"#wallpaper-container must keep exact 12 direct children, got {WALLPAPER_CHILD_COUNT}"
    )
    assert HTML_TEXT.count("let wpCustomBgObjectUrl = null;") == 1, "Duplicate wpCustomBgObjectUrl declaration!"

    required_tokens = (
        # Overlay, syntax presets, sync & settings controls
        "is-mini-overlay", "mini-overlay-bar", "is-plain-lyrics", "code-syntax-punct",
        "python", "javascript", "dict", "chain", "interludeThresholdSec",
        "DEFAULT_PLAYER_SYNC_OFFSETS", "group-visible-elements", "btn-reset-all-settings",
        # Song vs. video media classifier UI
        "track-media-kind", "classifyMediaKind", "videoBehavior", "is-video-hidden",
        "group-video-behavior", "group-media-kind-override", "buildVideoInfoLines",
        "showMediaKindBadge", "hide-media-kind",
        # Transparent floating mini overlay
        "mini-player-top", "mini-player-controls", "mini-play-pause",
        "mini-snap-center", "mini-toggle-layer", "onOverlayLayerChanged",
        "data-overlay-side", "background: transparent !important",
        "group-overlay-layer", "syncMiniPlayerMeta",
        # IDE OOP, loops & functions syntax highlighting
        'data-syntax="ide"', 'data-syntax="oop"', 'data-syntax="loops"',
        'data-syntax="python"', 'data-syntax="javascript"', 'data-syntax="dict"',
        'data-syntax="chain"', 'data-syntax="classic"',
        "syn-kw", "syn-fn", "syn-var", "syn-type",
        "constructor", "extends ", "while ", "for ", "function ", "def ", "@property",
        # Immersive album mode
        "group-immersive-mode", "is-immersive-mode", "toggleImmersive",
        # Album backdrop, spectrum/halo visualizers, ghost mode, auto-yield & contrast
        "hide-track-progress .track-progress-track", "clearTrackArtworkAndTheme", "isPollingCiderTime",
        "isImmersiveLayoutActive", 'data-backdrop="artwork"', "row-artwork-bg-controls",
        "wallpaper-artwork-hero", "maybeUpgradeHighResArtwork", "radial-gradient(ellipse 66% 68%",
        "group-mini-song-card", "group-mini-lyrics-only", "show-mini-track-card", "is-mini-lyrics-only",
        "mini-toggle-card", "mini-toggle-pure",
        "VALID_WAVE_STYLES", "drawCanvasBars", "drawCanvasHalo", "group-wave-style",
        "onDesktopPowerStateChanged", "onOverlayGhostChanged", "onOverlayOpacityChanged",
        "settings-scope-bar", "settings-scope-banner", "btn-scope-activate-mode",
        "card-mini-overlay-settings", "card-wallpaper-settings", "group-overlay-ghost",
        "group-overlay-opacity", "group-auto-yield-mode", "setSettingsScope",
        "drawer-accordion", "is-scope-hidden",
        "group-lyric-contrast", "row-lyric-contrast", "mini-toggle-contrast",
        "data-lyric-contrast", "VALID_LYRIC_CONTRASTS", "setLyricContrast",
        "#wallpaper-container.is-mini-overlay #wallpaper-custom-bg",
        'data-yield="maximized"', 'data-yield="focused"', "is-yield-paused", "syncYieldMediaPlayback",
        # Kinetic 3D stage, neon glow, lockscreen & themes
        'id="kinetic-word-stage"', 'id="lockscreen-card"', 'id="group-neon-border"',
        'id="group-word-beat-bounce"', 'id="group-idle-mode"',
        'id="slider-dof-intensity"', 'id="slider-glow-intensity"',
        'data-layout="kinetic"', '"kinetic-neon"',
        "tokyoNight:", "dracula:", "nord:", "catppuccin:", "synthwave:",
        "function updateKineticWordStage(", "function setStageLayout(", "function setManualLockScreen(",
        "toggleKinetic:", "lockScreen:",
        "--ide-dof-mult", "--ide-glow-mult", "kineticWordSeq", "data-side",
        "--kinetic-tok-dur", "kineticWordPunchIn",
        "--contrast-glow", "--contrast-glow-alt", "computeComplementaryGlowPair",
        "--neon-glow", "data-neon-style", "dual-orbit", "neonColorMode",
        # Command palette, search, kinetic chunking & rendering optimizations
        'id="wp-command-palette"', 'id="wp-idle-pill"', 'id="drawer-search-input"',
        'id="neon-subcontrols"', 'id="group-kinetic-mode"', 'id="group-kinetic-speed"',
        'id="lockscreen-progress-fill"', "function buildKineticChunks(",
        "kinetic-tok", "data-kinetic-mode", "data-kinetic-speed",
        "function cycleVibePreset(", "function cycleStageLayout(",
        "ARTWORK_PALETTE_CACHE", "applyAdaptiveArtScrim", "--song-energy",
        "has-ken-burns", "cachedLineRefs",
        "Math.min(2, Math.max(1, window.devicePixelRatio || 1))",
    )
    for token in required_tokens:
        assert token in HTML_TEXT, f"Missing expected token in live-wallpaper.html: {token}"

    forbidden_tokens = (
        "LYRIC_SCENE_CATALOG",
        "group-lyric-scene-mode",
        "lyric-scene-canvas",
        "commons.wikimedia.org/w/api.php",
        "wiz-card-wallpaper",
        "Wallpaper Engine",
        'data-neoncolor="album"',
        'data-swatch="album"',
        'data-kmode="word"',
        'id="row-adaptive-scrim"',
        'id="row-energy-emphasis"',
        'id="row-hud-toasts"',
        "var(--accent",
        "rgb(1, 2, 3)",
    )
    for token in forbidden_tokens:
        assert token not in HTML_TEXT, f"Forbidden/removed token present in live-wallpaper.html: {token}"


check("live-wallpaper.html DOM, styling, syntax, Kinetic 3D & feature invariants", test_live_wallpaper_html_invariants)

all_ok = True
for ok, name, err in results:
    if ok:
        print(f"PY_PASS|{name}")
    else:
        all_ok = False
        print(f"PY_FAIL|{name}|{err}")

sys.exit(0 if all_ok else 1)
'@

$TempPy = Join-Path ([System.IO.Path]::GetTempPath()) ("test_desktop_app_" + [System.Guid]::NewGuid().ToString("N") + ".py")
try {
    [System.IO.File]::WriteAllText($TempPy, $PyTestScript, [System.Text.UTF8Encoding]::new($false))
    $runArgs = @($PyPrefix) + @($TempPy, $ScriptDir)
    $pyOut = & $PyExe @runArgs 2>&1
    $pyExit = $LASTEXITCODE
    foreach ($line in $pyOut) {
        $text = "$line"
        if ($text.StartsWith("PY_PASS|")) {
            Pass $text.Substring(8)
        } elseif ($text.StartsWith("PY_FAIL|")) {
            $parts = $text.Split("|", 3)
            Fail "$($parts[1]) -> $($parts[2])"
        } else {
            Write-Host "  $text" -ForegroundColor DarkGray
        }
    }
    if ($pyExit -ne 0 -and $Failed -eq 0) {
        Fail "Python test runner exited with code $pyExit"
    }
} finally {
    if (Test-Path $TempPy) {
        Remove-Item -Force $TempPy -ErrorAction SilentlyContinue
    }
}

Write-Host ""
Write-Host "Summary: $Passed passed, $Failed failed" -ForegroundColor $(if ($Failed -eq 0) { "Green" } else { "Red" })
if ($Failed -gt 0) {
    exit 1
}
exit 0
