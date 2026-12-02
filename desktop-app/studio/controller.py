"""Desktop window controller and JS bridge exposed to live-wallpaper.html."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
import ctypes
import hashlib
from http.server import ThreadingHTTPServer
import inspect
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
from typing import Any, Callable, Optional

from wallpaper_host import clamp_overlay_opacity

from .autostart import is_autostart_enabled, set_autostart
from .config import (
    APP_VERSION,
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
    IS_LINUX,
    IS_MACOS,
    IS_WINDOWS,
    REPO_ROOT,
    RUNTIME_PORT_PATH,
    VALID_AUTO_YIELD_MODES,
    VALID_MODES,
    VALID_OVERLAY_SIDES,
    WINDOW_TITLE,
    get_logger,
    get_saved_geometry,
    is_wizard_completed,
    load_config,
    safe_call,
    save_auto_yield_mode,
    save_geometry,
    save_mode,
    save_overlay_click_through,
    save_overlay_on_top,
    save_overlay_opacity,
    save_overlay_side,
    save_wallpaper_monitor,
    set_wizard_completed,
)
from .server import stop_local_server
from .tray import (
    build_tray_menu,
    create_tray_icon_image,
    format_track_summary,
    format_tray_tooltip,
    has_linux_tray_host,
    run_on_tray_thread,
)
from .updates import check_for_updates

_MONITOR_RECT_CACHE_TTL = 15.0


def _resolve_window_hwnd(window: Any, title: str = WINDOW_TITLE) -> int:
    if window is None:
        return 0
    with suppress(Exception):
        native = getattr(window, "native", None)
        handle = getattr(native, "Handle", None) if native is not None else None
        if handle is not None:
            val = int(handle.ToInt64()) if hasattr(handle, "ToInt64") else int(handle)
            if val:
                return val

    with suppress(Exception):
        hwnd = getattr(window, "_hwnd", 0)
        if hwnd:
            return int(hwnd)

    if os.name == "nt":
        with suppress(Exception):
            hwnd = ctypes.windll.user32.FindWindowW(None, title)
            if hwnd:
                return int(hwnd)
    return 0


class DesktopAppController:
    """Coordinates the WebView window, wallpaper host, media bridge, local server, and tray."""

    def __init__(
        self,
        initial_mode: str = DEFAULT_MODE,
        config_path: Path = CONFIG_PATH,
        start_hidden: bool = True,
        open_wizard: bool = False,
    ) -> None:
        self.config_path = config_path
        cfg = load_config(config_path)
        self.mode: str = initial_mode if initial_mode in VALID_MODES else DEFAULT_MODE
        self.wallpaper_monitor: str = str(cfg.get("wallpaper_monitor") or DEFAULT_WALLPAPER_MONITOR)
        self.overlay_side: str = str(cfg.get("overlay_side") or DEFAULT_OVERLAY_SIDE)
        self.overlay_on_top: bool = bool(cfg.get("overlay_on_top", True))
        self.overlay_click_through: bool = bool(
            cfg.get("overlay_click_through", DEFAULT_OVERLAY_CLICK_THROUGH)
        )
        self.overlay_opacity: float = clamp_overlay_opacity(
            cfg.get("overlay_opacity", DEFAULT_OVERLAY_OPACITY)
        )
        self.auto_yield_mode: str = str(cfg.get("auto_yield_mode") or DEFAULT_AUTO_YIELD_MODE)
        self._autostart_enabled: bool = is_autostart_enabled()
        self.start_hidden: bool = bool(start_hidden)
        self._open_wizard_on_load: bool = bool(open_wizard)
        self.window: Any = None
        self._url: str = ""
        self._hwnd: int = 0
        self._is_loaded = threading.Event()
        self._initial_load_handled = False
        self._shutdown_lock = threading.Lock()
        self._shutting_down = False
        self._allow_close = False
        self._window_visible = False
        self._hidden_to_tray = False
        self._mode_lock = threading.Lock()
        self._attached_to_wallpaper = False
        self._last_tooltip_key: Optional[tuple[str, str, str, str]] = None
        self._now_playing_label: str = "Nothing playing"
        self._update_label: str = "Check for Updates"
        self._update_check_lock = threading.Lock()
        self._checking_updates = False
        self._yield_lock = threading.Lock()
        self._yield_stop_event = threading.Event()
        self._yield_thread: Optional[threading.Thread] = None
        self._yield_state: dict[str, Any] = {
            "paused": False,
            "reason": "active",
            "mode": self.auto_yield_mode,
        }
        self._power_state_notified: bool = False
        self._cached_monitor_rect: Optional[tuple[str, Optional[tuple[int, int, int, int]], float]] = None
        self._media_push_lock = threading.Lock()
        self._media_push_event = threading.Event()
        self._pending_media_snap: Optional[dict[str, Any]] = None
        self._media_push_thread: Optional[threading.Thread] = None
        self._last_pushed_media_art: Optional[tuple[str, str, int, bytes]] = None
        self._js_exec_lock = threading.Lock()
        self._js_executor: Optional[ThreadPoolExecutor] = None

        self.http_server: Optional[ThreadingHTTPServer] = None
        self.http_port: int = 0
        self.tray_icon: Any = None
        self._tray_available: bool = False
        self._on_signals_reinstall: Optional[Callable[[], None]] = None
        self.smtc_bridge: Any = None
        self.wallpaper_host: Any = None
        self._smtc_cls: Any = None
        self._integrations: Any = None

        self._init_backends()

    def _init_backends(self) -> None:
        with suppress(Exception):
            from wallpaper_host import WallpaperHost

            self.wallpaper_host = WallpaperHost()

        with suppress(Exception):
            from smtc_bridge import SMTCBridge

            self._smtc_cls = SMTCBridge

        with suppress(Exception):
            import integrations

            self._integrations = integrations

    def get_hwnd(self) -> int:
        hwnd = _resolve_window_hwnd(self.window, WINDOW_TITLE)
        if hwnd:
            self._hwnd = hwnd
        return self._hwnd

    def _get_native_form(self) -> Any:
        return getattr(self.window, "native", None) if self.window is not None else None

    def _get_host_handle(self) -> Any:
        if IS_WINDOWS:
            return self.get_hwnd()
        return self._get_native_form()

    def _get_screen_size(self) -> tuple[int, int]:
        if self.wallpaper_host is not None and hasattr(self.wallpaper_host, "get_primary_screen_rect"):
            rect = safe_call(self.wallpaper_host.get_primary_screen_rect)
            if rect and len(rect) == 4:
                return int(rect[2]), int(rect[3])
        return 1920, 1080

    def get_mode(self) -> str:
        return self.mode

    def get_version(self) -> str:
        return APP_VERSION

    def _set_taskbar_visible(self, visible: bool) -> None:
        # Never toggle WinForms ShowInTaskbar post-handle-creation; that recreates
        # the HWND and tears down the hosted WebView2 control.
        handle = self._get_host_handle()
        if (
            self.wallpaper_host is not None
            and (handle or IS_MACOS)
            and hasattr(self.wallpaper_host, "set_taskbar_visible")
        ):
            safe_call(
                self.wallpaper_host.set_taskbar_visible,
                handle,
                visible,
                native_form=self._get_native_form(),
            )

    def on_before_show(self) -> None:
        """Runs synchronously before initial handle creation to prevent a taskbar/Dock flash."""
        if IS_MACOS:
            self._set_taskbar_visible(not self.start_hidden and self.mode == "app")
            self.start_tray()
            return
        with suppress(Exception):
            native = self._get_native_form()
            if native is not None and hasattr(native, "ShowInTaskbar"):
                if not getattr(native, "IsHandleCreated", False):
                    native.ShowInTaskbar = False
            elif IS_LINUX:
                if (
                    native is not None
                    and self.wallpaper_host is not None
                    and hasattr(self.wallpaper_host, "prepare_linux_window")
                ):
                    safe_call(self.wallpaper_host.prepare_linux_window, native)
                if native is not None:
                    self._set_taskbar_visible(not self.start_hidden and self.mode == "app")
                self.start_tray()

    def _focus_window(self) -> None:
        if self.wallpaper_host is None or not hasattr(self.wallpaper_host, "focus_window"):
            return
        handle = self._get_host_handle()
        if handle:
            safe_call(
                self.wallpaper_host.focus_window,
                handle,
                native_form=self._get_native_form(),
            )

    def _show_window(self) -> None:
        if self.window is None:
            return
        # pywebview 6.x GTK reads window.hidden on show; clear it before showing.
        if IS_LINUX:
            with suppress(Exception):
                if hasattr(self.window, "hidden"):
                    self.window.hidden = False
        safe_call(self.window.show)
        if IS_LINUX and self.wallpaper_host is not None and hasattr(self.wallpaper_host, "present_linux_window"):
            handle = self._get_host_handle()
            if handle:
                safe_call(self.wallpaper_host.present_linux_window, handle)
        self._set_taskbar_visible(bool(IS_MACOS or IS_LINUX) and self.mode == "app")
        self._window_visible = True
        if self.mode == "app":
            self._focus_window()

    def _detach_wallpaper_if_attached(self, handle: Any = None) -> None:
        if not self._attached_to_wallpaper:
            return
        target = self._get_host_handle() if handle is None else handle
        if self.wallpaper_host is not None and target:
            safe_call(
                self.wallpaper_host.detach_from_wallpaper,
                target,
                native_form=self._get_native_form(),
            )
        self._attached_to_wallpaper = False

    def _set_on_top(self, handle: Any, enabled: bool) -> None:
        if self.wallpaper_host is not None and handle:
            safe_call(
                self.wallpaper_host.set_always_on_top,
                handle,
                enabled,
                native_form=self._get_native_form(),
            )
        # Never mutate pywebview window.on_top on Windows directly: WinForms' Form.TopMost
        # setter isn't marshaled via Invoke() and deadlocks cross-thread calls.
        if not IS_WINDOWS and self.window is not None:
            with suppress(Exception):
                self.window.on_top = enabled

    def _set_overlay_appearance(self, handle: Any, enabled: bool) -> None:
        if (
            self.wallpaper_host is not None
            and (handle or IS_MACOS)
            and hasattr(self.wallpaper_host, "set_overlay_appearance")
        ):
            safe_call(
                self.wallpaper_host.set_overlay_appearance,
                handle,
                enabled,
                native_form=self._get_native_form(),
            )

    def _set_window_z_layer(self, handle: Any, layer: str) -> None:
        if self.wallpaper_host is not None and handle and hasattr(self.wallpaper_host, "set_window_z_layer"):
            safe_call(
                self.wallpaper_host.set_window_z_layer,
                handle,
                layer,
                native_form=self._get_native_form(),
            )
            return
        self._set_on_top(handle, layer == "top")

    def _set_click_through(self, handle: Any, enabled: bool) -> None:
        if (
            self.wallpaper_host is not None
            and handle
            and hasattr(self.wallpaper_host, "set_click_through")
        ):
            safe_call(
                self.wallpaper_host.set_click_through,
                handle,
                bool(enabled),
                native_form=self._get_native_form(),
            )

    def _set_window_opacity(self, handle: Any, opacity: float) -> None:
        if (
            self.wallpaper_host is not None
            and handle
            and hasattr(self.wallpaper_host, "set_window_opacity")
        ):
            safe_call(
                self.wallpaper_host.set_window_opacity,
                handle,
                clamp_overlay_opacity(opacity),
                native_form=self._get_native_form(),
            )

    def _apply_overlay_effects(self, handle: Any, active: bool) -> None:
        if active:
            self._set_click_through(handle, self.overlay_click_through)
            self._set_window_opacity(handle, self.overlay_opacity)
        else:
            self._set_click_through(handle, False)
            self._set_window_opacity(handle, 1.0)

    def _run_eval_js(self, js: str) -> None:
        if self.window is not None and not self._shutting_down:
            safe_call(self.window.evaluate_js, js)

    def _eval_js(self, js: str, *, background: bool = True) -> None:
        if not self._is_loaded.is_set() or self.window is None or self._shutting_down:
            return
        if not background:
            self._run_eval_js(js)
            return
        with self._js_exec_lock:
            if self._shutting_down:
                return
            if self._js_executor is None:
                self._js_executor = ThreadPoolExecutor(
                    max_workers=1,
                    thread_name_prefix="ide-lyrics-js",
                )
            executor = self._js_executor
        with suppress(RuntimeError):
            executor.submit(self._run_eval_js, js)

    def _push_current_snapshot(self) -> None:
        if self.smtc_bridge is None:
            return
        snap = safe_call(self.smtc_bridge.get_snapshot)
        if isinstance(snap, dict):
            self.push_media_update(snap)

    def _can_hide_to_tray(self) -> bool:
        return bool(self.tray_icon is not None and self._tray_available)

    def _is_hidden_in_tray(self) -> bool:
        if self._hidden_to_tray:
            return True
        return bool(
            self.window is not None and not self._window_visible and not self._attached_to_wallpaper
        )

    def show_existing_window(self) -> dict[str, Any]:
        target_mode = (
            "app"
            if (self.mode == "wallpaper" and self._attached_to_wallpaper)
            else (self.mode if self.mode in ("app", "overlay") else "app")
        )
        return self.set_mode(target_mode, show_window=True)

    def hide_to_tray(self) -> dict[str, Any]:
        with self._mode_lock:
            self._capture_and_save_geometry()
            self._detach_wallpaper_if_attached()
            self._set_taskbar_visible(False)
            if self.window is not None:
                safe_call(self.window.hide)
            self._window_visible = False
            self._hidden_to_tray = True
            self._last_pushed_media_art = None
            with self._media_push_lock:
                self._pending_media_snap = None
            self._refresh_tray_menu()
        self._apply_yield_state(self._evaluate_current_yield())
        return {"ok": True, "visible": False}

    def on_window_closing(self) -> Optional[bool]:
        """Hide back to the tray on window close unless an explicit quit was requested."""
        if self._allow_close or self._shutting_down or not self._can_hide_to_tray():
            self.shutdown(destroy_window=False)
            return None
        threading.Thread(target=self.hide_to_tray, daemon=True).start()
        return False

    def _capture_and_save_geometry(self, mode: Optional[str] = None) -> None:
        target_mode = str(mode or self.mode).strip().lower()
        if target_mode not in ("app", "overlay") or self._attached_to_wallpaper or not self._window_visible:
            return

        rect: Optional[tuple[int, int, int, int]] = None
        hwnd = self.get_hwnd()
        if IS_WINDOWS and hwnd:
            with suppress(Exception):
                if ctypes.windll.user32.IsIconic(ctypes.c_void_p(hwnd)):
                    return
        if self.wallpaper_host is not None and hwnd and hasattr(self.wallpaper_host, "get_window_rect"):
            rect = safe_call(self.wallpaper_host.get_window_rect, hwnd)

        if rect is None and self.window is not None:
            with suppress(Exception):
                w = int(getattr(self.window, "width", 0))
                h = int(getattr(self.window, "height", 0))
                if w > 0 and h > 0:
                    rect = (int(getattr(self.window, "x", 0)), int(getattr(self.window, "y", 0)), w, h)

        if rect is not None:
            safe_call(save_geometry, target_mode, rect, self.config_path)

    def _resolve_wallpaper_rect(self) -> Optional[tuple[int, int, int, int]]:
        if self.wallpaper_host is not None and hasattr(self.wallpaper_host, "resolve_monitor_rect"):
            return safe_call(self.wallpaper_host.resolve_monitor_rect, self.wallpaper_monitor)
        return None

    def get_monitors(self) -> list[dict[str, Any]]:
        if self.wallpaper_host is not None and hasattr(self.wallpaper_host, "list_monitors"):
            mons = safe_call(self.wallpaper_host.list_monitors)
            if mons is not None:
                return list(mons)
        return []

    def set_wallpaper_monitor(self, target: str) -> dict[str, Any]:
        normalized = save_wallpaper_monitor(target, self.config_path)
        self.wallpaper_monitor = normalized
        self._cached_monitor_rect = None
        rect = self._resolve_wallpaper_rect()

        with self._mode_lock:
            if self.mode == "wallpaper" and self._attached_to_wallpaper and self.wallpaper_host is not None:
                handle = self._get_host_handle()
                if handle:
                    try:
                        attached = bool(
                            self.wallpaper_host.attach_to_wallpaper(
                                handle,
                                monitor_rect=rect,
                                native_form=self._get_native_form(),
                            )
                        )
                        self._attached_to_wallpaper = attached
                        self._window_visible = attached
                    except Exception as exc:
                        get_logger().warning("Failed to re-attach wallpaper on monitor %s: %s", normalized, exc)
                        return {"ok": False, "target": normalized, "error": str(exc)}

        self._refresh_tray_menu()
        return {
            "ok": True,
            "target": normalized,
            "rect": list(rect) if rect is not None else None,
        }

    def toggle_autostart(self) -> dict[str, Any]:
        ok = set_autostart(not self._autostart_enabled)
        self._autostart_enabled = is_autostart_enabled()
        self._refresh_tray_menu()
        return {"ok": ok, "enabled": self._autostart_enabled}

    def media_command(self, cmd: str) -> dict[str, Any]:
        normalized = str(cmd or "").strip().lower()
        ok = False
        if self.smtc_bridge is not None and hasattr(self.smtc_bridge, "send_command"):
            try:
                ok = bool(self.smtc_bridge.send_command(normalized))
            except Exception as exc:
                get_logger().warning("media_command(%s) failed: %s", normalized, exc)
        return {"ok": ok, "command": normalized}

    def reload_ui(self) -> dict[str, Any]:
        self._last_pushed_media_art = None
        if self.window is not None and self._url:
            try:
                self.window.load_url(self._url)
            except Exception as exc:
                get_logger().warning("reload_ui load_url failed: %s", exc)

        with self._mode_lock:
            if self.mode == "wallpaper" and self.wallpaper_host is not None:
                handle = self._get_host_handle()
                if handle:
                    try:
                        attached = bool(
                            self.wallpaper_host.attach_to_wallpaper(
                                handle,
                                monitor_rect=self._resolve_wallpaper_rect(),
                                native_form=self._get_native_form(),
                            )
                        )
                        self._attached_to_wallpaper = attached
                        self._window_visible = attached
                    except Exception as exc:
                        get_logger().warning("reload_ui re-attach failed: %s", exc)

        self._push_current_snapshot()
        self._refresh_tray_menu()
        return {"ok": True}

    def open_logs_folder(self) -> dict[str, Any]:
        target_dir = DATA_DIR
        try:
            target_dir.mkdir(parents=True, exist_ok=True)
            if IS_WINDOWS and hasattr(os, "startfile"):
                os.startfile(str(target_dir))  # type: ignore[attr-defined]
                return {"ok": True, "path": str(target_dir)}
            if IS_MACOS:
                subprocess.Popen(["open", str(target_dir)])
                return {"ok": True, "path": str(target_dir)}
            if IS_LINUX:
                subprocess.Popen(["xdg-open", str(target_dir)])
                return {"ok": True, "path": str(target_dir)}
        except Exception as exc:
            get_logger().warning("open_logs_folder failed: %s", exc)
            return {"ok": False, "error": str(exc)}
        return {"ok": False, "path": str(target_dir)}

    def set_mode(self, mode: str, show_window: bool = True) -> dict[str, Any]:
        normalized = str(mode).strip().lower()
        if normalized not in VALID_MODES:
            return {"ok": False, "mode": self.mode, "error": f"Invalid mode: {mode}"}

        was_hidden = self._is_hidden_in_tray()
        with self._mode_lock:
            if self.mode in ("app", "overlay") and normalized != self.mode:
                self._capture_and_save_geometry(self.mode)

            handle = self._get_host_handle()
            attached = self._attached_to_wallpaper

            try:
                self._set_taskbar_visible(False)

                if normalized == "wallpaper":
                    self._cached_monitor_rect = None
                    handle = self._get_host_handle()
                    if self.wallpaper_host is not None and handle:
                        if self._window_visible and self.window is not None:
                            safe_call(self.window.hide)
                        self._apply_overlay_effects(handle, False)
                        self._set_overlay_appearance(handle, False)
                        rect = self._resolve_wallpaper_rect()
                        attached = bool(
                            self.wallpaper_host.attach_to_wallpaper(
                                handle,
                                monitor_rect=rect,
                                native_form=self._get_native_form(),
                            )
                        )
                        if attached:
                            if IS_WINDOWS:
                                safe_call(
                                    self.wallpaper_host.set_always_on_top,
                                    handle,
                                    False,
                                    native_form=self._get_native_form(),
                                )
                            if IS_LINUX and self.window is not None and hasattr(self.window, "hidden"):
                                with suppress(Exception):
                                    self.window.hidden = False
                        elif self.window is not None:
                            safe_call(self.window.hide)
                        self._attached_to_wallpaper = attached
                        self._window_visible = attached
                        if attached:
                            self._hidden_to_tray = False
                    else:
                        if self.window is not None:
                            safe_call(self.window.hide)
                        attached = False
                        self._attached_to_wallpaper = False
                        self._window_visible = False
                        if show_window:
                            self._hidden_to_tray = False
                else:
                    self._detach_wallpaper_if_attached(handle)
                    attached = False
                    is_overlay = normalized == "overlay"
                    self.mode = normalized
                    self._set_overlay_appearance(handle, is_overlay)
                    target_handle = self._get_host_handle() or handle
                    if not is_overlay:
                        self._apply_overlay_effects(target_handle, False)
                        self._set_window_z_layer(target_handle, "normal")
                    self._set_taskbar_visible(bool(IS_MACOS or IS_LINUX) and not is_overlay)
                    self._apply_window_geometry(normalized)
                    if show_window:
                        self._show_window()
                        self._hidden_to_tray = False
                        if self.window is None:
                            self._window_visible = True
                    target_handle = self._get_host_handle() or target_handle
                    if is_overlay:
                        self._set_window_z_layer(
                            target_handle,
                            "top" if self.overlay_on_top else "bottom",
                        )
                        self._apply_overlay_effects(target_handle, True)
                    else:
                        self._apply_overlay_effects(target_handle, False)
                        if show_window:
                            self._focus_window()
            except Exception as exc:
                get_logger().warning("set_mode(%s) failed: %s", normalized, exc)
                return {"ok": False, "mode": self.mode, "error": str(exc)}

            self.mode = normalized
            safe_call(save_mode, normalized, self.config_path)
            self._refresh_tray_menu()
            self._notify_js_mode(normalized)
            self._notify_js_overlay_prefs()

        self._apply_yield_state(self._evaluate_current_yield())
        if was_hidden and not self._is_hidden_in_tray():
            self._last_pushed_media_art = None
            self._push_current_snapshot()
        return {"ok": True, "mode": self.mode, "attached": attached}

    def _clamp_geometry(self, rect: tuple[int, int, int, int], *, work_area: bool = False) -> tuple[int, int, int, int]:
        if self.wallpaper_host is not None:
            if work_area and hasattr(self.wallpaper_host, "clamp_rect_to_work_area"):
                clamped = safe_call(self.wallpaper_host.clamp_rect_to_work_area, rect)
                if clamped is not None:
                    return clamped
            if hasattr(self.wallpaper_host, "clamp_rect_to_virtual_screen"):
                clamped = safe_call(self.wallpaper_host.clamp_rect_to_virtual_screen, rect)
                if clamped is not None:
                    return clamped
        return rect

    def _compute_overlay_side_rect(
        self,
        side: str,
        size: Optional[tuple[int, int]] = None,
    ) -> tuple[int, int, int, int]:
        w, h = size if size is not None else DEFAULT_OVERLAY_SIZE
        w, h = max(280, int(w)), max(140, int(h))
        sw, sh = self._get_screen_size()
        margin = 24
        norm_side = side if side in VALID_OVERLAY_SIDES else DEFAULT_OVERLAY_SIDE
        if norm_side == "left":
            x = margin
            y = max(24, (sh - h) // 2)
        elif norm_side == "center":
            x = max(0, (sw - w) // 2)
            y = max(24, sh - h - 72)
        else:
            x = max(0, sw - w - margin)
            y = max(24, (sh - h) // 2)
        return self._clamp_geometry((x, y, w, h))

    def _apply_rect(self, rect: tuple[int, int, int, int]) -> None:
        if self.window is None:
            return
        x, y, w, h = (int(v) for v in rect)
        if IS_WINDOWS and self.wallpaper_host is not None and hasattr(self.wallpaper_host, "set_window_rect"):
            hwnd = self.get_hwnd()
            if hwnd and self.wallpaper_host.set_window_rect(
                hwnd,
                (x, y, w, h),
                native_form=self._get_native_form(),
            ):
                return
        safe_call(self.window.resize, w, h)
        safe_call(self.window.move, x, y)

    def _apply_window_geometry(self, mode: str) -> None:
        if self.window is None:
            return
        saved = get_saved_geometry(mode, self.config_path)
        if saved is not None:
            rect = self._clamp_geometry(saved, work_area=(mode == "app"))
        elif mode == "overlay":
            rect = self._compute_overlay_side_rect(self.overlay_side)
        else:
            w, h = DEFAULT_APP_SIZE
            sw, sh = self._get_screen_size()
            x = max(0, (sw - w) // 2)
            y = max(0, (sh - h) // 2)
            rect = self._clamp_geometry((x, y, w, h), work_area=True)
        self._apply_rect(rect)

    def snap_overlay_side(self, side: str) -> dict[str, Any]:
        normalized = save_overlay_side(side, self.config_path)
        self.overlay_side = normalized

        with self._mode_lock:
            if self.mode == "overlay" and not self._attached_to_wallpaper:
                self._capture_and_save_geometry("overlay")
            saved = get_saved_geometry("overlay", self.config_path)
            size = (saved[2], saved[3]) if saved is not None else DEFAULT_OVERLAY_SIZE
            rect = self._compute_overlay_side_rect(normalized, size=size)
            safe_call(save_geometry, "overlay", rect, self.config_path)
            if self.mode == "overlay" and not self._attached_to_wallpaper:
                self._apply_rect(rect)

        self._refresh_tray_menu()
        self._eval_js(
            f"window.onOverlaySideChanged && window.onOverlaySideChanged({json.dumps(normalized)})",
            background=True,
        )
        return {"ok": True, "side": normalized, "rect": list(rect)}

    def set_overlay_on_top(self, enabled: bool) -> dict[str, Any]:
        val = save_overlay_on_top(enabled, self.config_path)
        self.overlay_on_top = val
        with self._mode_lock:
            if self.mode == "overlay" and not self._attached_to_wallpaper:
                handle = self._get_host_handle()
                if handle:
                    self._set_window_z_layer(handle, "top" if val else "bottom")
        self._refresh_tray_menu()
        self._notify_js_overlay_prefs()
        return {"ok": True, "on_top": val}

    def toggle_overlay_on_top(self) -> dict[str, Any]:
        return self.set_overlay_on_top(not self.overlay_on_top)

    def set_overlay_click_through(self, enabled: bool) -> dict[str, Any]:
        val = save_overlay_click_through(enabled, self.config_path)
        self.overlay_click_through = val
        with self._mode_lock:
            if self.mode == "overlay" and not self._attached_to_wallpaper:
                handle = self._get_host_handle()
                if handle:
                    self._set_click_through(handle, val)
        self._refresh_tray_menu()
        self._notify_js_overlay_prefs()
        return {"ok": True, "click_through": val}

    def toggle_overlay_click_through(self) -> dict[str, Any]:
        return self.set_overlay_click_through(not self.overlay_click_through)

    def set_overlay_opacity(self, opacity: float) -> dict[str, Any]:
        val = save_overlay_opacity(opacity, self.config_path)
        self.overlay_opacity = val
        with self._mode_lock:
            if self.mode == "overlay" and not self._attached_to_wallpaper:
                handle = self._get_host_handle()
                if handle:
                    self._set_window_opacity(handle, val)
        self._refresh_tray_menu()
        self._notify_js_overlay_prefs()
        return {"ok": True, "opacity": val}

    def start_window_drag(self) -> dict[str, Any]:
        if self.wallpaper_host is not None and hasattr(self.wallpaper_host, "start_window_drag"):
            handle = self._get_host_handle()
            ok = bool(
                self.wallpaper_host.start_window_drag(
                    handle,
                    native_form=self._get_native_form(),
                )
            )
            return {"ok": ok}
        return {"ok": False}

    def _notify_js_mode(self, mode: str) -> None:
        self._eval_js(
            f"window.onDesktopModeChanged && window.onDesktopModeChanged({json.dumps(mode)})",
            background=True,
        )

    def _notify_js_overlay_prefs(self) -> None:
        side_js = json.dumps(self.overlay_side)
        top_js = "true" if self.overlay_on_top else "false"
        ghost_js = "true" if self.overlay_click_through else "false"
        opacity_js = json.dumps(self.overlay_opacity)
        self._eval_js(
            f"(function(){{"
            f"window.onOverlaySideChanged&&window.onOverlaySideChanged({side_js});"
            f"window.onOverlayLayerChanged&&window.onOverlayLayerChanged({top_js});"
            f"window.onOverlayGhostChanged&&window.onOverlayGhostChanged({ghost_js});"
            f"window.onOverlayOpacityChanged&&window.onOverlayOpacityChanged({opacity_js});"
            f"}})()",
            background=True,
        )

    def _notify_js_power_state(self, state: Optional[dict[str, Any]] = None) -> None:
        payload = json.dumps(state if state is not None else self.get_power_yield_state())
        self._power_state_notified = True
        self._eval_js(
            f"window.onDesktopPowerStateChanged && window.onDesktopPowerStateChanged({payload})",
            background=True,
        )

    def _sync_js_state(self, *, refresh_tray: bool = True, push_power: bool = True) -> None:
        self._notify_js_mode(self.mode)
        self._notify_js_overlay_prefs()
        if push_power:
            self._notify_js_power_state()
        self._push_current_snapshot()
        if refresh_tray:
            self._refresh_tray_menu()

    def _get_target_monitor_screen_rect(self) -> Optional[tuple[int, int, int, int]]:
        if self.mode != "wallpaper":
            return None
        target = str(self.wallpaper_monitor or DEFAULT_WALLPAPER_MONITOR).strip().lower()
        if target == "all":
            return None

        now = time.monotonic()
        cached = self._cached_monitor_rect
        if cached is not None and cached[0] == target and (now - cached[2]) < _MONITOR_RECT_CACHE_TTL:
            return cached[1]

        rect: Optional[tuple[int, int, int, int]] = None
        if self.wallpaper_host is not None and hasattr(self.wallpaper_host, "resolve_monitor_rect"):
            try:
                rect = self.wallpaper_host.resolve_monitor_rect(target, screen_coords=True)
            except TypeError:
                rect = safe_call(self.wallpaper_host.resolve_monitor_rect, target)
            except Exception:
                rect = None
        if rect is not None and len(rect) == 4:
            rect = (int(rect[0]), int(rect[1]), int(rect[2]), int(rect[3]))
        else:
            rect = None
        self._cached_monitor_rect = (target, rect, now)
        return rect

    def _evaluate_current_yield(self) -> dict[str, Any]:
        policy = self.auto_yield_mode
        if self._is_hidden_in_tray():
            return {"paused": True, "reason": "tray_hidden", "mode": policy}
        if policy == "off" or self.wallpaper_host is None:
            return {"paused": False, "reason": "active", "mode": policy}

        os_state = {
            "is_locked": False,
            "is_fullscreen": False,
            "is_maximized": False,
            "is_other_app_focused": False,
            "is_battery_saver": False,
        }
        if hasattr(self.wallpaper_host, "detect_desktop_yield_state"):
            own_hwnd = self.get_hwnd() if self.window is not None else 0
            target_rect = self._get_target_monitor_screen_rect()
            try:
                detected = self.wallpaper_host.detect_desktop_yield_state(
                    own_hwnd=own_hwnd,
                    target_monitor_rect=target_rect,
                    policy=policy,
                )
            except TypeError:
                detected = safe_call(
                    self.wallpaper_host.detect_desktop_yield_state,
                    own_hwnd=own_hwnd,
                    target_monitor_rect=target_rect,
                )
            except Exception as exc:
                get_logger().debug("detect_desktop_yield_state failed: %s", exc)
                detected = None
            if isinstance(detected, dict):
                os_state.update(detected)

        keep_pinned_overlay = bool(self.mode == "overlay" and self.overlay_on_top)
        if hasattr(self.wallpaper_host, "evaluate_yield_state"):
            evaluated = safe_call(
                self.wallpaper_host.evaluate_yield_state,
                policy,
                is_locked=bool(os_state.get("is_locked", False)),
                is_fullscreen=False if keep_pinned_overlay else bool(os_state.get("is_fullscreen", False)),
                is_maximized=False if keep_pinned_overlay else bool(os_state.get("is_maximized", False)),
                is_other_app_focused=False
                if keep_pinned_overlay
                else bool(os_state.get("is_other_app_focused", False)),
                is_battery_saver=bool(os_state.get("is_battery_saver", False)),
            )
            if isinstance(evaluated, dict):
                return {
                    "paused": bool(evaluated.get("paused", False)),
                    "reason": str(evaluated.get("reason") or "active"),
                    "mode": policy,
                }
        return {"paused": False, "reason": "active", "mode": policy}

    def _apply_yield_state(self, state: dict[str, Any], *, force_notify: bool = False) -> None:
        new_paused = bool(state.get("paused", False))
        new_reason = str(state.get("reason") or "active")
        new_mode = str(state.get("mode") or self.auto_yield_mode)
        with self._yield_lock:
            prev = dict(self._yield_state)
            changed = (
                force_notify
                or prev.get("paused") != new_paused
                or prev.get("reason") != new_reason
                or prev.get("mode") != new_mode
            )
            self._yield_state = {
                "paused": new_paused,
                "reason": new_reason,
                "mode": new_mode,
            }

        if changed:
            if self.smtc_bridge is not None and hasattr(self.smtc_bridge, "set_poll_interval"):
                safe_call(self.smtc_bridge.set_poll_interval, 1.5 if new_paused else 0.15)
            self._notify_js_power_state(
                {"paused": new_paused, "reason": new_reason, "mode": new_mode}
            )

    def get_power_yield_state(self) -> dict[str, Any]:
        with self._yield_lock:
            state = dict(self._yield_state)
        state["mode"] = self.auto_yield_mode
        return state

    def set_auto_yield_mode(self, mode: str) -> dict[str, Any]:
        normalized = str(mode or "").strip().lower()
        if normalized not in VALID_AUTO_YIELD_MODES:
            return {
                "ok": False,
                "mode": self.auto_yield_mode,
                "error": f"Invalid auto-yield mode: {mode}",
            }
        saved = save_auto_yield_mode(normalized, self.config_path)
        self.auto_yield_mode = saved
        state = self._evaluate_current_yield()
        self._apply_yield_state(state, force_notify=True)
        self._refresh_tray_menu()
        return {
            "ok": True,
            "mode": saved,
            "paused": bool(state["paused"]),
            "reason": str(state["reason"]),
        }

    def start_yield_watcher(self) -> None:
        with self._yield_lock:
            if self._yield_thread is not None and self._yield_thread.is_alive():
                return
            self._yield_stop_event.clear()
            self._yield_thread = threading.Thread(
                target=self._yield_watch_loop,
                name="ide-lyrics-yield-watcher",
                daemon=True,
            )
            self._yield_thread.start()

    def _yield_watch_loop(self) -> None:
        while not self._yield_stop_event.is_set() and not self._shutting_down:
            with suppress(Exception):
                state = self._evaluate_current_yield()
                self._apply_yield_state(state)
            if self._yield_stop_event.wait(1.5):
                break

    def open_settings_in_app_mode(self) -> None:
        prev_mode = self.mode if self.mode in VALID_MODES else "app"
        self.set_mode("app", show_window=True)
        self._focus_window()
        scope_js = json.dumps(prev_mode)
        self._eval_js(
            f"(function(){{"
            f"window.onDesktopModeChanged&&window.onDesktopModeChanged('app');"
            f"window.openSettingsDrawer&&window.openSettingsDrawer({scope_js});"
            f"}})()",
            background=True,
        )

    def open_command_palette(self) -> dict[str, Any]:
        if self.mode != "app" or not self._window_visible:
            self.set_mode("app", show_window=True)
        else:
            self._focus_window()
        self._eval_js("window.openCommandPalette && window.openCommandPalette()", background=True)
        return {"ok": True}

    def apply_vibe_preset(self, preset_id: str) -> dict[str, Any]:
        pid = str(preset_id or "").strip()
        if not pid:
            return {"ok": False, "error": "Missing preset_id"}
        self._eval_js(
            f"window.applyVibePreset && window.applyVibePreset({json.dumps(pid)})",
            background=True,
        )
        return {"ok": True, "preset": pid}

    def open_setup_wizard(self) -> dict[str, Any]:
        self.set_mode("app", show_window=True)
        self._eval_js("window.openSetupWizard && window.openSetupWizard()", background=True)
        return {"ok": True}

    def is_wizard_needed(self) -> bool:
        return bool(self._open_wizard_on_load or not is_wizard_completed(self.config_path))

    def mark_wizard_completed(self) -> dict[str, Any]:
        self._open_wizard_on_load = False
        set_wizard_completed(True, self.config_path)
        return {"ok": True, "wizard_completed": True}

    def detect_integrations(self) -> dict[str, Any]:
        if self._integrations is None:
            return {
                "platform": sys.platform,
                "cider": {"detected": False, "installed": False},
                "spicetify": {"detected": False, "cli_found": False, "installed": False},
            }
        return self._integrations.detect_integrations(REPO_ROOT)

    def get_setup_state(self) -> dict[str, Any]:
        return {
            "version": APP_VERSION,
            "mode": self.mode,
            "autostart": self._autostart_enabled,
            "wizard_completed": is_wizard_completed(self.config_path),
            "wizard_needed": self.is_wizard_needed(),
            "integrations": self.detect_integrations(),
        }

    def install_cider_plugin(self) -> dict[str, Any]:
        if self._integrations is None:
            return {"ok": False, "error": "Integrations module unavailable."}
        return self._integrations.install_cider_plugin(REPO_ROOT)

    def uninstall_cider_plugin(self) -> dict[str, Any]:
        if self._integrations is None:
            return {"ok": False, "error": "Integrations module unavailable."}
        return self._integrations.uninstall_cider_plugin()

    def install_spicetify_extension(self) -> dict[str, Any]:
        if self._integrations is None:
            return {"ok": False, "error": "Integrations module unavailable."}
        return self._integrations.install_spicetify_extension(REPO_ROOT)

    def uninstall_spicetify_extension(self) -> dict[str, Any]:
        if self._integrations is None:
            return {"ok": False, "error": "Integrations module unavailable."}
        return self._integrations.uninstall_spicetify_extension()

    def apply_wizard_setup(self, options: Optional[dict[str, Any]] = None) -> dict[str, Any]:
        opts = options if isinstance(options, dict) else {}
        results: dict[str, Any] = {"ok": True, "steps": {}}

        if "autostart" in opts:
            want_auto = bool(opts.get("autostart"))
            ok_auto = set_autostart(want_auto)
            self._autostart_enabled = is_autostart_enabled()
            self._refresh_tray_menu()
            results["steps"]["autostart"] = {"ok": ok_auto, "enabled": self._autostart_enabled}

        if opts.get("install_cider"):
            res_cider = self.install_cider_plugin()
            results["steps"]["cider"] = res_cider
            if not res_cider.get("ok"):
                results["ok"] = False

        if opts.get("install_spicetify"):
            res_sp = self.install_spicetify_extension()
            results["steps"]["spicetify"] = res_sp
            if not res_sp.get("ok"):
                results["ok"] = False

        chosen_mode = str(opts.get("mode") or "").strip().lower()
        if chosen_mode in VALID_MODES:
            safe_call(save_mode, chosen_mode, self.config_path)
            results["mode"] = chosen_mode
            if opts.get("apply_mode_now", False):
                results["steps"]["mode"] = self.set_mode(chosen_mode, show_window=True)

        self.mark_wizard_completed()
        results["state"] = self.get_setup_state()
        return results

    def _run_on_tray_thread(self, fn: Callable[[], Any]) -> None:
        run_on_tray_thread(fn)

    def toggle_fullscreen(self) -> dict[str, Any]:
        if self.window is None:
            return {"ok": False, "error": "Window not ready"}
        try:
            self.window.toggle_fullscreen()
            return {"ok": True}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def toggle_clean_feed(self) -> None:
        js = (
            "(function(){"
            "if (typeof setCleanFeed === 'function' && typeof settings !== 'undefined') {"
            "  setCleanFeed(!settings.cleanFeed);"
            "} else {"
            "  var onBtn = document.querySelector('[data-cleanfeed=\"on\"]');"
            "  var offBtn = document.querySelector('[data-cleanfeed=\"off\"]');"
            "  if (onBtn && offBtn) {"
            "    (onBtn.classList.contains('is-active') ? offBtn : onBtn).click();"
            "  }"
            "}"
            "})();"
        )
        self._eval_js(js)

    def _update_tray_now_playing(self, snap: dict[str, Any]) -> None:
        title = str(snap.get("title") or "").strip()
        artist = str(snap.get("artist") or "").strip()
        status = str(snap.get("status") or "stopped").strip().lower()
        media_kind = str(snap.get("mediaKind") or "song").strip().lower()
        key = (title, artist, status, media_kind)
        if key == self._last_tooltip_key:
            return
        self._last_tooltip_key = key

        summary = format_track_summary(snap)
        label = (f"[Video] {summary}" if (summary and media_kind == "video") else summary) or "Nothing playing"
        if len(label) > 64:
            label = label[:63].rstrip() + "…"
        self._now_playing_label = label

        if self.tray_icon is not None:
            tip = format_tray_tooltip(snap)
            icon_ref = self.tray_icon
            self._run_on_tray_thread(lambda: setattr(icon_ref, "title", tip))
            self._refresh_tray_menu()

    def _ensure_media_push_worker_locked(self) -> None:
        if self._media_push_thread is not None and self._media_push_thread.is_alive():
            return
        self._media_push_thread = threading.Thread(
            target=self._media_push_loop,
            name="ide-lyrics-media-push",
            daemon=True,
        )
        self._media_push_thread.start()

    def _media_push_loop(self) -> None:
        while not self._shutting_down:
            self._media_push_event.wait(timeout=0.5)
            self._media_push_event.clear()
            while not self._shutting_down:
                with self._media_push_lock:
                    snap = self._pending_media_snap
                    self._pending_media_snap = None
                if snap is None:
                    break
                if (
                    self._shutting_down
                    or self._is_hidden_in_tray()
                    or not self._is_loaded.is_set()
                    or self.window is None
                ):
                    continue
                out_snap = dict(snap)
                art = out_snap.get("artworkDataUrl")
                art_str = art if isinstance(art, str) else ""
                art_sig = (
                    (
                        str(out_snap.get("title") or ""),
                        str(out_snap.get("artist") or ""),
                        len(art_str),
                        hashlib.sha256(art_str.encode("utf-8", errors="ignore")).digest(),
                    )
                    if art_str
                    else None
                )
                if art_sig is not None and self._last_pushed_media_art == art_sig:
                    out_snap.pop("artworkDataUrl", None)
                else:
                    self._last_pushed_media_art = art_sig
                payload = json.dumps(out_snap, ensure_ascii=False)
                if self.window is not None and not self._shutting_down:
                    safe_call(
                        self.window.evaluate_js,
                        f"window.onDesktopMediaUpdate && window.onDesktopMediaUpdate({payload})",
                    )

    def push_media_update(self, snap: dict[str, Any]) -> None:
        if self._shutting_down or not isinstance(snap, dict):
            return
        self._update_tray_now_playing(snap)
        if self._is_hidden_in_tray() or not self._is_loaded.is_set() or self.window is None:
            return
        with self._media_push_lock:
            self._pending_media_snap = dict(snap)
            self._ensure_media_push_worker_locked()
            self._media_push_event.set()

    def start_smtc(self) -> None:
        if self._smtc_cls is None:
            return
        try:
            init_params = [
                p for name, p in inspect.signature(self._smtc_cls.__init__).parameters.items()
                if name != "self"
            ]
            if init_params and init_params[0].name in ("on_update", "callback"):
                self.smtc_bridge = self._smtc_cls(self.push_media_update)
            else:
                self.smtc_bridge = self._smtc_cls()

            start_fn = getattr(self.smtc_bridge, "start", None)
            if callable(start_fn):
                start_params = list(inspect.signature(start_fn).parameters.values())
                if start_params and start_params[0].name in ("callback", "on_update"):
                    start_fn(self.push_media_update)
                else:
                    start_fn()
        except Exception:
            self.smtc_bridge = None

    def check_for_updates(self, open_browser: bool = True) -> dict[str, Any]:
        with self._update_check_lock:
            if self._checking_updates:
                return {"ok": True, "status": "checking", "version": APP_VERSION}
            self._checking_updates = True

        self._update_label = "Checking for Updates…"
        self._refresh_tray_menu()

        def _on_complete(result: dict[str, Any]) -> None:
            if result.get("ok"):
                if result.get("update_available"):
                    latest = str(result.get("latest") or "").lstrip("vV")
                    self._update_label = f"Update Available (v{latest})" if latest else "Update Available"
                else:
                    self._update_label = f"Up to Date (v{APP_VERSION})"
            else:
                self._update_label = "Update Check Failed (Retry)"
            with self._update_check_lock:
                self._checking_updates = False
            self._refresh_tray_menu()

        check_for_updates(on_complete=_on_complete, open_browser=open_browser)
        return {"ok": True, "status": "checking", "version": APP_VERSION}

    def build_tray_menu(self) -> Any:
        return build_tray_menu(self)

    def start_tray(self) -> None:
        if self.tray_icon is not None:
            return
        try:
            import pystray

            menu = self.build_tray_menu()
        except Exception as exc:
            get_logger().warning("Tray initialization skipped: %s", exc)
            return

        image = safe_call(create_tray_icon_image, 64)
        if image is None:
            return

        try:
            self.tray_icon = pystray.Icon("ide_lyrics_studio", image, WINDOW_TITLE, menu)
            if IS_MACOS or IS_LINUX:
                def _tray_setup(icon: Any) -> None:
                    self._run_on_tray_thread(lambda: safe_call(setattr, icon, "visible", True))

                if hasattr(self.tray_icon, "run_detached"):
                    try:
                        self.tray_icon.run_detached(setup=_tray_setup)
                    except NotImplementedError:
                        threading.Thread(
                            target=lambda: self.tray_icon.run(setup=_tray_setup),
                            name="ide-lyrics-tray",
                            daemon=True,
                        ).start()
                else:
                    threading.Thread(
                        target=lambda: self.tray_icon.run(setup=_tray_setup),
                        name="ide-lyrics-tray",
                        daemon=True,
                    ).start()
                self._tray_available = True if IS_MACOS else has_linux_tray_host()
                if callable(self._on_signals_reinstall):
                    safe_call(self._on_signals_reinstall)
            else:
                if hasattr(self.tray_icon, "run_detached"):
                    self.tray_icon.run_detached()
                else:
                    threading.Thread(target=self.tray_icon.run, name="ide-lyrics-tray", daemon=True).start()
                self._tray_available = True
        except Exception as exc:
            get_logger().warning("Failed to start system tray: %s", exc)
            self.tray_icon = None
            self._tray_available = False

    def _refresh_tray_menu(self) -> None:
        if self.tray_icon is not None:
            icon_ref = self.tray_icon
            self._run_on_tray_thread(icon_ref.update_menu)

    def on_webview_loaded(self) -> None:
        self._is_loaded.set()
        self._last_pushed_media_art = None
        self._power_state_notified = False

        def _post_load() -> None:
            if self._shutting_down:
                return
            is_initial = False
            with self._mode_lock:
                if not self._initial_load_handled:
                    self._initial_load_handled = True
                    is_initial = True

            if not is_initial:
                self._sync_js_state(refresh_tray=True, push_power=True)
                return

            self.get_hwnd()
            self._set_taskbar_visible(False)

            if self._open_wizard_on_load:
                self._open_wizard_on_load = False
                self.start_hidden = False
                self.set_mode("app", show_window=True)
                self._eval_js("window.openSetupWizard && window.openSetupWizard()", background=True)
            elif self.mode == "wallpaper":
                self.start_hidden = False
                self.set_mode("wallpaper", show_window=True)
            elif not self.start_hidden:
                self.set_mode(self.mode, show_window=True)
            else:
                self.start_hidden = False
                self._window_visible = False
                self._hidden_to_tray = True
                self._apply_yield_state(self._evaluate_current_yield())
                self._sync_js_state(refresh_tray=True, push_power=not self._power_state_notified)
                return

            if not self._power_state_notified:
                self._notify_js_power_state()
            self._push_current_snapshot()

        threading.Thread(target=_post_load, name="ide-lyrics-post-load", daemon=True).start()

    def quit_app(self) -> dict[str, Any]:
        self._allow_close = True
        self.shutdown(destroy_window=True)
        return {"ok": True}

    def shutdown(self, destroy_window: bool = False) -> None:
        with self._shutdown_lock:
            if self._shutting_down:
                return
            self._shutting_down = True

        self._capture_and_save_geometry()
        self._detach_wallpaper_if_attached()

        with self._js_exec_lock:
            js_executor = self._js_executor
            self._js_executor = None
        if js_executor is not None:
            with suppress(Exception):
                js_executor.shutdown(wait=False, cancel_futures=True)

        self._media_push_event.set()
        with self._media_push_lock:
            self._pending_media_snap = None
            media_thread = self._media_push_thread
            self._media_push_thread = None
        if media_thread is not None and media_thread.is_alive() and media_thread is not threading.current_thread():
            media_thread.join(timeout=1.5)

        self._yield_stop_event.set()
        with self._yield_lock:
            yield_thread = self._yield_thread
            self._yield_thread = None
        if yield_thread is not None and yield_thread.is_alive() and yield_thread is not threading.current_thread():
            yield_thread.join(timeout=2.0)

        if self.smtc_bridge is not None:
            safe_call(self.smtc_bridge.stop)

        stop_local_server(self.http_server)
        self.http_server = None
        with suppress(OSError):
            if RUNTIME_PORT_PATH.is_file():
                RUNTIME_PORT_PATH.unlink()

        if self.tray_icon is not None:
            icon_ref = self.tray_icon
            self.tray_icon = None
            self._tray_available = False
            if IS_MACOS:
                def _cleanup_mac_tray() -> None:
                    with suppress(Exception):
                        status_bar = getattr(icon_ref, "_status_bar", None)
                        status_item = getattr(icon_ref, "_status_item", None)
                        if status_bar is not None and status_item is not None:
                            status_bar.removeStatusItem_(status_item)
                    safe_call(icon_ref.stop)

                self._run_on_tray_thread(_cleanup_mac_tray)
            else:
                self._run_on_tray_thread(icon_ref.stop)

        if destroy_window and self.window is not None:
            safe_call(self.window.destroy)


class DesktopApi:
    """JS bridge exposed on window.pywebview.api inside live-wallpaper.html."""

    def __init__(self, controller: DesktopAppController) -> None:
        self._controller = controller

    def get_mode(self) -> str:
        return self._controller.get_mode()

    def get_version(self) -> str:
        return self._controller.get_version()

    def check_for_updates(self) -> dict[str, Any]:
        return self._controller.check_for_updates()

    def set_mode(self, mode: str) -> dict[str, Any]:
        return self._controller.set_mode(mode)

    def get_overlay_side(self) -> str:
        return self._controller.overlay_side

    def snap_overlay_side(self, side: str) -> dict[str, Any]:
        return self._controller.snap_overlay_side(side)

    def get_overlay_on_top(self) -> bool:
        return bool(self._controller.overlay_on_top)

    def set_overlay_on_top(self, enabled: bool) -> dict[str, Any]:
        return self._controller.set_overlay_on_top(enabled)

    def toggle_overlay_on_top(self) -> dict[str, Any]:
        return self._controller.toggle_overlay_on_top()

    def get_overlay_click_through(self) -> bool:
        return bool(self._controller.overlay_click_through)

    def set_overlay_click_through(self, enabled: bool) -> dict[str, Any]:
        return self._controller.set_overlay_click_through(enabled)

    def toggle_overlay_click_through(self) -> dict[str, Any]:
        return self._controller.toggle_overlay_click_through()

    def get_overlay_opacity(self) -> float:
        return float(self._controller.overlay_opacity)

    def set_overlay_opacity(self, opacity: float) -> dict[str, Any]:
        return self._controller.set_overlay_opacity(opacity)

    def get_auto_yield_mode(self) -> str:
        return self._controller.auto_yield_mode

    def set_auto_yield_mode(self, mode: str) -> dict[str, Any]:
        return self._controller.set_auto_yield_mode(mode)

    def get_power_yield_state(self) -> dict[str, Any]:
        return self._controller.get_power_yield_state()

    def start_window_drag(self) -> dict[str, Any]:
        return self._controller.start_window_drag()

    def open_settings(self) -> dict[str, Any]:
        self._controller.open_settings_in_app_mode()
        return {"ok": True}

    def get_monitors(self) -> list[dict[str, Any]]:
        return self._controller.get_monitors()

    def set_wallpaper_monitor(self, target: str) -> dict[str, Any]:
        return self._controller.set_wallpaper_monitor(target)

    def media_command(self, cmd: str) -> dict[str, Any]:
        return self._controller.media_command(cmd)

    def toggle_fullscreen(self) -> dict[str, Any]:
        return self._controller.toggle_fullscreen()

    def is_wizard_needed(self) -> bool:
        return self._controller.is_wizard_needed()

    def mark_wizard_completed(self) -> dict[str, Any]:
        return self._controller.mark_wizard_completed()

    def get_setup_state(self) -> dict[str, Any]:
        return self._controller.get_setup_state()

    def detect_integrations(self) -> dict[str, Any]:
        return self._controller.detect_integrations()

    def install_cider_plugin(self) -> dict[str, Any]:
        return self._controller.install_cider_plugin()

    def uninstall_cider_plugin(self) -> dict[str, Any]:
        return self._controller.uninstall_cider_plugin()

    def install_spicetify_extension(self) -> dict[str, Any]:
        return self._controller.install_spicetify_extension()

    def uninstall_spicetify_extension(self) -> dict[str, Any]:
        return self._controller.uninstall_spicetify_extension()

    def apply_wizard_setup(self, options: Optional[dict[str, Any]] = None) -> dict[str, Any]:
        return self._controller.apply_wizard_setup(options)

    def quit_app(self) -> dict[str, Any]:
        return self._controller.quit_app()
