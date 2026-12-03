"""Standalone cross-platform desktop shell entrypoint for IDE Lyrics Studio.

Serves live-wallpaper.html over localhost inside a pywebview window, relays
system media playback state via SMTCBridge, and switches between desktop app,
live wallpaper, and always-on-top mini overlay modes from the system tray.
"""

from __future__ import annotations

import argparse
import atexit
from contextlib import suppress
from pathlib import Path
import signal
import sys
import threading
from typing import Any, Optional

_SCRIPT_DIR = Path(__file__).resolve().parent
if str(_SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPT_DIR))

from studio.autostart import (
    build_autostart_command,
    is_autostart_enabled,
    render_linux_autostart_desktop,
    render_macos_launchagent_plist,
    set_autostart,
)
from studio.config import (
    APP_DIR,
    APP_VERSION,
    AUTOSTART_REG_PATH,
    AUTOSTART_REG_VALUE,
    CONFIG_PATH,
    DATA_DIR,
    DEFAULT_APP_SIZE,
    DEFAULT_AUTO_YIELD_MODE,
    DEFAULT_MODE,
    DEFAULT_OVERLAY_CLICK_THROUGH,
    DEFAULT_OVERLAY_OPACITY,
    DEFAULT_OVERLAY_SIDE,
    DEFAULT_OVERLAY_SIZE,
    DEFAULT_WALLPAPER_MONITOR,
    GITHUB_REPO,
    IS_FROZEN,
    IS_LINUX,
    IS_MACOS,
    IS_WINDOWS,
    LINUX_AUTOSTART_DESKTOP,
    LOG_PATH,
    MACOS_LAUNCHAGENT_LABEL,
    MACOS_LAUNCHAGENT_PLIST,
    OVERLAY_OPACITY_PRESETS,
    PREFERRED_HTTP_PORT,
    REPO_ROOT,
    RUNTIME_PORT_PATH,
    STORAGE_DIR,
    VALID_AUTO_YIELD_MODES,
    VALID_MODES,
    VALID_OVERLAY_SIDES,
    WINDOW_TITLE,
    get_saved_auto_yield_mode,
    get_saved_geometry,
    get_saved_mode,
    get_saved_overlay_click_through,
    get_saved_overlay_on_top,
    get_saved_overlay_opacity,
    get_saved_overlay_side,
    get_saved_wallpaper_monitor,
    is_wizard_completed,
    load_config,
    safe_call as _safe_call,
    save_auto_yield_mode,
    save_config,
    save_geometry,
    save_mode,
    save_overlay_click_through,
    save_overlay_on_top,
    save_overlay_opacity,
    save_overlay_side,
    save_wallpaper_monitor,
    set_wizard_completed,
    setup_logging,
)
from studio.controller import DesktopApi, DesktopAppController
from studio.server import (
    SingleInstanceLock,
    notify_running_instance_show,
    start_local_server,
    stop_local_server,
)
from studio.tray import (
    create_tray_icon_image,
    format_tray_tooltip,
    has_linux_tray_host as _has_linux_tray_host,
    show_mode_picker,
)
from studio.updates import _query_latest_release, check_for_updates, is_newer_version

__all__ = [
    "APP_DIR",
    "APP_VERSION",
    "AUTOSTART_REG_PATH",
    "AUTOSTART_REG_VALUE",
    "CONFIG_PATH",
    "DATA_DIR",
    "DEFAULT_APP_SIZE",
    "DEFAULT_AUTO_YIELD_MODE",
    "DEFAULT_MODE",
    "DEFAULT_OVERLAY_CLICK_THROUGH",
    "DEFAULT_OVERLAY_OPACITY",
    "DEFAULT_OVERLAY_SIDE",
    "DEFAULT_OVERLAY_SIZE",
    "DEFAULT_WALLPAPER_MONITOR",
    "DesktopApi",
    "DesktopAppController",
    "GITHUB_REPO",
    "IS_FROZEN",
    "LINUX_AUTOSTART_DESKTOP",
    "LOG_PATH",
    "MACOS_LAUNCHAGENT_LABEL",
    "MACOS_LAUNCHAGENT_PLIST",
    "OVERLAY_OPACITY_PRESETS",
    "PREFERRED_HTTP_PORT",
    "REPO_ROOT",
    "RUNTIME_PORT_PATH",
    "STORAGE_DIR",
    "SingleInstanceLock",
    "VALID_AUTO_YIELD_MODES",
    "VALID_MODES",
    "VALID_OVERLAY_SIDES",
    "WINDOW_TITLE",
    "_has_linux_tray_host",
    "_query_latest_release",
    "build_autostart_command",
    "check_for_updates",
    "create_tray_icon_image",
    "format_tray_tooltip",
    "get_saved_auto_yield_mode",
    "get_saved_geometry",
    "get_saved_mode",
    "get_saved_overlay_click_through",
    "get_saved_overlay_on_top",
    "get_saved_overlay_opacity",
    "get_saved_overlay_side",
    "get_saved_wallpaper_monitor",
    "is_autostart_enabled",
    "is_newer_version",
    "is_wizard_completed",
    "load_config",
    "main",
    "notify_running_instance_show",
    "parse_args",
    "render_linux_autostart_desktop",
    "render_macos_launchagent_plist",
    "save_auto_yield_mode",
    "save_config",
    "save_geometry",
    "save_mode",
    "save_overlay_click_through",
    "save_overlay_on_top",
    "save_overlay_opacity",
    "save_overlay_side",
    "save_wallpaper_monitor",
    "set_autostart",
    "set_wizard_completed",
    "setup_logging",
    "show_mode_picker",
    "start_local_server",
    "stop_local_server",
]


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="IDE Lyrics Studio - Standalone Desktop App & Live Wallpaper"
    )
    parser.add_argument(
        "--mode",
        choices=VALID_MODES,
        default=None,
        help="Launch mode: app, wallpaper, or overlay (overrides saved preference)",
    )
    parser.add_argument(
        "--choose",
        action="store_true",
        help="Show launch mode picker dialog before starting",
    )
    parser.add_argument(
        "--show",
        action="store_true",
        help="Show the window immediately instead of starting hidden in the tray",
    )
    parser.add_argument(
        "--tray",
        "--background",
        dest="tray",
        action="store_true",
        help="Start quietly in the system tray (skips first-run setup wizard)",
    )
    parser.add_argument(
        "--wizard",
        action="store_true",
        help="Open the Setup & Integrations Wizard on launch",
    )
    return parser.parse_args(argv)


def main(argv: Optional[list[str]] = None) -> int:
    setup_logging(LOG_PATH)
    args = parse_args(argv)

    instance_lock = SingleInstanceLock()
    if not instance_lock.acquire():
        if not args.tray:
            notify_running_instance_show(RUNTIME_PORT_PATH)
        return 0
    atexit.register(instance_lock.release)

    with suppress(Exception):
        from wallpaper_host import enable_dpi_awareness

        enable_dpi_awareness()

    cfg = load_config(CONFIG_PATH)
    mode = str(cfg.get("mode") or DEFAULT_MODE)
    if args.mode:
        mode = save_mode(args.mode, CONFIG_PATH)
    elif args.choose:
        picked = show_mode_picker(mode)
        if picked in VALID_MODES:
            mode = save_mode(picked, CONFIG_PATH)

    try:
        import webview
    except ImportError as exc:
        print("ERROR: pywebview is not installed. Run: pip install -r desktop-app/requirements.txt", file=sys.stderr)
        print(f"Details: {exc}", file=sys.stderr)
        return 1

    wizard_done = bool(cfg.get("wizard_completed", False))
    first_run_wizard = bool(
        args.wizard or (not wizard_done and not args.tray and not args.mode)
    )
    controller = DesktopAppController(
        initial_mode=mode,
        config_path=CONFIG_PATH,
        start_hidden=bool(args.tray and not args.show and not args.choose and not first_run_wizard),
        open_wizard=first_run_wizard,
    )
    api = DesktopApi(controller)

    server, port = start_local_server(REPO_ROOT, on_show_request=controller.show_existing_window)
    controller.http_server = server
    controller.http_port = port
    with suppress(OSError):
        RUNTIME_PORT_PATH.parent.mkdir(parents=True, exist_ok=True)
        RUNTIME_PORT_PATH.write_text(str(port), encoding="utf-8")
    url = f"http://127.0.0.1:{port}/live-wallpaper.html?desktopApp=1"
    controller._url = url

    atexit.register(controller.shutdown)

    _sig_shutdown_started = False

    def _sig_handler(_signum: int, _frame: Any) -> None:
        nonlocal _sig_shutdown_started
        controller._allow_close = True
        if _sig_shutdown_started or controller._shutting_down:
            return
        _sig_shutdown_started = True
        threading.Thread(
            target=controller.shutdown,
            kwargs={"destroy_window": True},
            name="ide-lyrics-signal-shutdown",
            daemon=True,
        ).start()

    def _register_signals() -> None:
        for sig_name in ("SIGINT", "SIGTERM"):
            sig = getattr(signal, sig_name, None)
            if sig is not None:
                _safe_call(signal.signal, sig, _sig_handler)

    _register_signals()

    initial_w, initial_h = DEFAULT_OVERLAY_SIZE if mode == "overlay" else DEFAULT_APP_SIZE
    window = webview.create_window(
        WINDOW_TITLE,
        url=url,
        js_api=api,
        width=initial_w,
        height=initial_h,
        resizable=True,
        hidden=True,
        focus=True,
        easy_drag=False,
        background_color="#0b0d14",
        on_top=(mode == "overlay" and controller.overlay_on_top),
    )
    controller.window = window

    window.events.before_show += controller.on_before_show
    window.events.loaded += controller.on_webview_loaded
    window.events.closing += controller.on_window_closing
    window.events.closed += lambda: controller.shutdown(destroy_window=False)

    controller._on_signals_reinstall = _register_signals
    controller.start_smtc()
    controller.start_yield_watcher()
    if IS_WINDOWS:
        controller.start_tray()
        _register_signals()

    with suppress(Exception):
        STORAGE_DIR.mkdir(parents=True, exist_ok=True)

    gui_backend: Optional[str] = (
        "edgechromium"
        if IS_WINDOWS
        else ("cocoa" if IS_MACOS else ("gtk" if IS_LINUX else None))
    )
    try:
        webview.start(
            gui=gui_backend,
            debug=False,
            private_mode=False,
            storage_path=str(STORAGE_DIR),
        )
    finally:
        controller.shutdown(destroy_window=False)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
