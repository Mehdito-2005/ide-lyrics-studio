"""System tray icon rendering, tooltip formatting, launch mode picker, and menu builder."""

from __future__ import annotations

from contextlib import suppress
import os
import threading
from typing import Any, Callable, Optional

from .config import (
    DEFAULT_MODE,
    IS_LINUX,
    IS_MACOS,
    IS_WINDOWS,
    OVERLAY_OPACITY_PRESETS,
    WINDOW_TITLE,
    safe_call,
)


def format_track_summary(snap: Optional[dict[str, Any]]) -> str:
    if not isinstance(snap, dict):
        return ""
    title = str(snap.get("title") or "").strip()
    artist = str(snap.get("artist") or "").strip()
    if title and artist:
        return f"{title} · {artist}"
    return title or artist


def format_tray_tooltip(snap: Optional[dict[str, Any]], max_len: int = 127) -> str:
    """Format the live tray tooltip within Win32's 127-char NOTIFYICONDATA limit."""
    limit = max(16, int(max_len))
    summary = format_track_summary(snap)
    media_kind = str((snap or {}).get("mediaKind") or "song").strip().lower()
    if summary:
        prefix = "IDE Lyrics [Video] - " if media_kind == "video" else "IDE Lyrics - "
        text = f"{prefix}{summary}"
    else:
        text = WINDOW_TITLE
    if len(text) > limit:
        return text[: limit - 1].rstrip() + "…"
    return text


def show_mode_picker(current_mode: str = DEFAULT_MODE) -> str:
    """Prompt the user to choose a launch mode via a lightweight Tkinter dialog."""
    try:
        import tkinter as tk
    except Exception:
        return current_mode

    chosen = current_mode

    try:
        root = tk.Tk()
        root.title("IDE Lyrics Studio - Launch Mode")
        root.configure(bg="#0f111a")
        root.resizable(False, False)

        width, height = 380, 275
        sw, sh = root.winfo_screenwidth(), root.winfo_screenheight()
        root.geometry(f"{width}x{height}+{(sw - width) // 2}+{(sh - height) // 2}")

        tk.Label(
            root,
            text=WINDOW_TITLE,
            font=("Segoe UI", 15, "bold"),
            fg="#e2e8f0",
            bg="#0f111a",
        ).pack(pady=(18, 4))

        tk.Label(
            root,
            text="Choose a launch mode (change anytime from tray or settings)",
            font=("Segoe UI", 9),
            fg="#94a3b8",
            bg="#0f111a",
        ).pack(pady=(0, 14))

        def pick(mode_val: str) -> None:
            nonlocal chosen
            chosen = mode_val
            root.destroy()

        options = (
            ("app", "App Window", "Resizable desktop window"),
            ("wallpaper", "Live Wallpaper", "Renders behind desktop icons"),
            ("overlay", "Mini Overlay", "Compact always-on-top widget"),
        )
        for mode_key, label_text, desc in options:
            is_curr = mode_key == current_mode
            tk.Button(
                root,
                text=f"{label_text} - {desc}",
                font=("Segoe UI", 9, "bold" if is_curr else "normal"),
                fg="#f8fafc",
                bg="#2b2548" if is_curr else "#1a1d2e",
                activebackground="#3b3166",
                activeforeground="#ffffff",
                relief="flat",
                cursor="hand2",
                anchor="w",
                padx=14,
                pady=9,
                command=lambda m=mode_key: pick(m),
            ).pack(fill="x", padx=22, pady=5)

        root.bind("<Escape>", lambda _e: root.destroy())
        root.attributes("-topmost", True)
        root.mainloop()
    except Exception:
        return current_mode

    return chosen


def create_tray_icon_image(size: int = 64) -> Any:
    """Render the vector tray/app icon in memory with Pillow."""
    from PIL import Image, ImageDraw

    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    pad = max(2, size // 16)
    draw.rounded_rectangle(
        [pad, pad, size - pad, size - pad],
        radius=size // 4,
        fill=(18, 20, 34, 255),
        outline=(139, 92, 246, 255),
        width=max(2, size // 24),
    )

    cx, cy = size // 2, size // 2
    for scale, color in ((0.34, (124, 58, 237, 90)), (0.24, (34, 211, 238, 120))):
        r = int(size * scale)
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color)

    bar_x0 = int(size * 0.27)
    bar_h = max(3, size // 14)
    bars = (
        (0.30, 0.73, (196, 181, 253, 255)),
        (0.46, 0.64, (103, 232, 249, 255)),
        (0.62, 0.54, (244, 114, 182, 255)),
    )
    for y_frac, x1_frac, color in bars:
        y0 = int(size * y_frac)
        draw.rounded_rectangle([bar_x0, y0, int(size * x1_frac), y0 + bar_h], radius=2, fill=color)

    dot_r = max(3, size // 14)
    dot_cx, dot_cy = int(size * 0.69), int(size * 0.65)
    draw.ellipse(
        [dot_cx - dot_r, dot_cy - dot_r, dot_cx + dot_r, dot_cy + dot_r],
        fill=(56, 189, 248, 255),
    )
    return img


def has_linux_tray_host() -> bool:
    """Return True if the current Linux session has an active tray/indicator host."""
    if not IS_LINUX:
        return True
    with suppress(Exception):
        from gi.repository import Gio, GLib  # type: ignore

        conn = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        res = conn.call_sync(
            "org.freedesktop.DBus",
            "/org/freedesktop/DBus",
            "org.freedesktop.DBus",
            "NameHasOwner",
            GLib.Variant("(s)", ("org.kde.StatusNotifierWatcher",)),
            GLib.VariantType("(b)"),
            Gio.DBusCallFlags.NONE,
            400,
            None,
        )
        if res and bool(res.unpack()[0]):
            return True
    with suppress(Exception):
        import pystray  # type: ignore

        mod_name = getattr(getattr(pystray, "Icon", None), "__module__", "")
        session_type = os.environ.get("XDG_SESSION_TYPE", "").strip().lower()
        if (mod_name.endswith("._gtk") or mod_name.endswith("._xorg")) and session_type != "wayland":
            return True
    return False


def run_on_tray_thread(fn: Callable[[], Any]) -> None:
    """Dispatch a tray mutation onto the Cocoa/GTK main loop when required."""
    if IS_MACOS:
        if threading.current_thread() is threading.main_thread():
            safe_call(fn)
            return
        try:
            from PyObjCTools import AppHelper  # type: ignore

            AppHelper.callAfter(fn)
            return
        except Exception:
            pass
    elif IS_LINUX:
        if threading.current_thread() is threading.main_thread():
            safe_call(fn)
            return
        try:
            from gi.repository import GLib  # type: ignore

            GLib.idle_add(lambda: (safe_call(fn), False)[1])
            return
        except Exception:
            pass
    safe_call(fn)


def build_tray_menu(controller: Any) -> Any:
    """Build the pystray context menu bound to a DesktopAppController instance."""
    from pystray import Menu, MenuItem

    # pystray inspects callback arity: actions take (icon, item); checked/text take (item).
    def _action(fn: Callable[[], Any]) -> Callable[[Any, Any], None]:
        def _cb(_icon: Any, _item: Any) -> None:
            threading.Thread(target=fn, daemon=True).start()

        return _cb

    def _monitor_checked(target: str) -> Callable[[Any], bool]:
        target_low = target.lower()

        def _checked(_item: Any) -> bool:
            return controller.wallpaper_monitor.lower() == target_low

        return _checked

    def _monitor_item(label: str, target: str) -> Any:
        return MenuItem(
            label,
            _action(lambda t=target: controller.set_wallpaper_monitor(t)),
            checked=_monitor_checked(target),
            radio=True,
        )

    def _build_monitor_items() -> list[Any]:
        items: list[Any] = [_monitor_item("Primary Display", "primary")]
        for mon in controller.get_monitors():
            mon_id = str(mon.get("id", "0"))
            items.append(_monitor_item(str(mon.get("label") or f"Monitor {mon_id}"), mon_id))
        items.append(Menu.SEPARATOR)
        items.append(_monitor_item("Span All Displays", "all"))
        return items

    playback_menu = Menu(
        MenuItem(lambda _item: controller._now_playing_label, None, enabled=False),
        Menu.SEPARATOR,
        MenuItem("Play / Pause", _action(lambda: controller.media_command("play_pause"))),
        MenuItem("Next", _action(lambda: controller.media_command("next"))),
        MenuItem("Previous", _action(lambda: controller.media_command("previous"))),
    )

    quick_vibe_menu = Menu(
        MenuItem("Cyberpunk Neon", _action(lambda: controller.apply_vibe_preset("cyberpunk-neon"))),
        MenuItem("Minimal Studio", _action(lambda: controller.apply_vibe_preset("minimal-studio"))),
        MenuItem("Lo-Fi Typewriter", _action(lambda: controller.apply_vibe_preset("lofi-typewriter"))),
        MenuItem("Cinematic Clean", _action(lambda: controller.apply_vibe_preset("cinematic-clean"))),
        MenuItem("Kinetic Neon", _action(lambda: controller.apply_vibe_preset("kinetic-neon"))),
    )

    return Menu(
        MenuItem("Open Settings", _action(controller.open_settings_in_app_mode), default=True),
        MenuItem(
            "Command Palette",
            _action(controller.open_command_palette),
            enabled=lambda _item: controller.mode == "app",
        ),
        MenuItem("Quick Vibe", quick_vibe_menu),
        MenuItem("Setup Wizard & Integrations...", _action(controller.open_setup_wizard)),
        MenuItem("Hide Window", _action(controller.hide_to_tray)),
        Menu.SEPARATOR,
        MenuItem("Playback", playback_menu),
        Menu.SEPARATOR,
        MenuItem(
            "App Window",
            _action(lambda: controller.set_mode("app", show_window=True)),
            checked=lambda _item: controller._window_visible and controller.mode == "app",
            radio=True,
        ),
        MenuItem(
            "Live Wallpaper",
            _action(lambda: controller.set_mode("wallpaper", show_window=True)),
            checked=lambda _item: controller._attached_to_wallpaper and controller.mode == "wallpaper",
            radio=True,
        ),
        MenuItem(
            "Mini Overlay",
            _action(lambda: controller.set_mode("overlay", show_window=True)),
            checked=lambda _item: controller._window_visible and controller.mode == "overlay",
            radio=True,
        ),
        MenuItem(
            "Mini Overlay Side",
            Menu(
                MenuItem(
                    "Dock Left",
                    _action(lambda: controller.snap_overlay_side("left")),
                    checked=lambda _item: controller.overlay_side == "left",
                    radio=True,
                ),
                MenuItem(
                    "Dock Bottom-Center",
                    _action(lambda: controller.snap_overlay_side("center")),
                    checked=lambda _item: controller.overlay_side == "center",
                    radio=True,
                ),
                MenuItem(
                    "Dock Right",
                    _action(lambda: controller.snap_overlay_side("right")),
                    checked=lambda _item: controller.overlay_side == "right",
                    radio=True,
                ),
                Menu.SEPARATOR,
                MenuItem(
                    "Pin Above Windows",
                    _action(lambda: controller.set_overlay_on_top(True)),
                    checked=lambda _item: bool(controller.overlay_on_top),
                    radio=True,
                ),
                MenuItem(
                    "Over Wallpaper Only",
                    _action(lambda: controller.set_overlay_on_top(False)),
                    checked=lambda _item: not controller.overlay_on_top,
                    radio=True,
                ),
                Menu.SEPARATOR,
                MenuItem(
                    "Click-Through (Ghost Mode)",
                    _action(controller.toggle_overlay_click_through),
                    checked=lambda _item: bool(controller.overlay_click_through),
                ),
                MenuItem(
                    "Overlay Opacity",
                    Menu(
                        *(
                            MenuItem(
                                f"{int(round(op * 100))}%",
                                _action(lambda val=op: controller.set_overlay_opacity(val)),
                                checked=lambda _item, val=op: abs(float(controller.overlay_opacity) - val) < 0.03,
                                radio=True,
                            )
                            for op in OVERLAY_OPACITY_PRESETS
                        )
                    ),
                ),
            ),
        ),
        MenuItem("Wallpaper Display", Menu(_build_monitor_items)),
        MenuItem(
            "Auto-Pause When Hidden",
            Menu(
                MenuItem(
                    "Fullscreen & Lock (Smart Auto)",
                    _action(lambda: controller.set_auto_yield_mode("auto")),
                    checked=lambda _item: controller.auto_yield_mode == "auto",
                    radio=True,
                ),
                MenuItem(
                    "When Another App Is Maximized",
                    _action(lambda: controller.set_auto_yield_mode("maximized")),
                    checked=lambda _item: controller.auto_yield_mode == "maximized",
                    radio=True,
                ),
                MenuItem(
                    "Whenever Another App Is Open",
                    _action(lambda: controller.set_auto_yield_mode("focused")),
                    checked=lambda _item: controller.auto_yield_mode == "focused",
                    radio=True,
                ),
                MenuItem(
                    "Battery Saver Only",
                    _action(lambda: controller.set_auto_yield_mode("battery_only")),
                    checked=lambda _item: controller.auto_yield_mode == "battery_only",
                    radio=True,
                ),
                MenuItem(
                    "Always Active (Never Pause)",
                    _action(lambda: controller.set_auto_yield_mode("off")),
                    checked=lambda _item: controller.auto_yield_mode == "off",
                    radio=True,
                ),
            ),
        ),
        Menu.SEPARATOR,
        MenuItem("Toggle Clean Feed", _action(controller.toggle_clean_feed)),
        MenuItem("Reload", _action(controller.reload_ui)),
        Menu.SEPARATOR,
        MenuItem(
            "Start with Windows" if IS_WINDOWS else "Launch at Login",
            _action(controller.toggle_autostart),
            checked=lambda _item: controller._autostart_enabled,
        ),
        MenuItem("Open Logs", _action(controller.open_logs_folder)),
        MenuItem(lambda _item: controller._update_label, _action(controller.check_for_updates)),
        Menu.SEPARATOR,
        MenuItem("Quit", _action(controller.quit_app)),
    )
