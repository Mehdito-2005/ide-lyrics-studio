"""Cross-platform login autostart helpers (Windows Run key, macOS LaunchAgent, Linux XDG)."""

from __future__ import annotations

from contextlib import suppress
import os
from pathlib import Path
import shlex
import sys
from typing import Callable, Optional
import xml.sax.saxutils as saxutils

from .config import (
    APP_DIR,
    AUTOSTART_REG_PATH,
    AUTOSTART_REG_VALUE,
    IS_FROZEN,
    IS_LINUX,
    IS_MACOS,
    IS_WINDOWS,
    LINUX_AUTOSTART_DESKTOP,
    MACOS_LAUNCHAGENT_LABEL,
    MACOS_LAUNCHAGENT_PLIST,
    WINDOW_TITLE,
    get_logger,
    safe_call,
)


def build_autostart_command() -> str:
    """Resolve the windowless launch command used for OS login startup."""
    launcher = os.environ.get("IDE_LYRICS_LAUNCHER", "").strip()
    if launcher:
        return f'"{launcher}" --tray'
    if IS_FROZEN:
        return f'"{Path(sys.executable).resolve()}" --tray'
    exe_path = Path(sys.executable)
    app_script = APP_DIR / "app.py"
    if IS_WINDOWS:
        if exe_path.name.lower() == "pythonw.exe":
            return f'"{exe_path}" "{app_script}" --tray'
        sibling_pythonw = exe_path.with_name("pythonw.exe")
        if sibling_pythonw.exists():
            return f'"{sibling_pythonw}" "{app_script}" --tray'
        vbs_launcher = APP_DIR / "IDE-Lyrics-Tray.vbs"
        if vbs_launcher.exists():
            return f'wscript.exe //B "{vbs_launcher}"'
    return f'"{exe_path}" "{app_script}" --tray'


def _build_autostart_argv(command: Optional[str] = None) -> list[str]:
    if command:
        parts = safe_call(shlex.split, command)
        if parts:
            return parts
    launcher = os.environ.get("IDE_LYRICS_LAUNCHER", "").strip()
    if launcher:
        return [launcher, "--tray"]
    if IS_FROZEN:
        return [str(Path(sys.executable).resolve()), "--tray"]
    return [str(Path(sys.executable).resolve()), str(APP_DIR / "app.py"), "--tray"]


def render_macos_launchagent_plist(
    program_args: list[str],
    label: str = MACOS_LAUNCHAGENT_LABEL,
) -> str:
    escaped_label = saxutils.escape(label)
    args_xml = "\n".join(
        f"        <string>{saxutils.escape(str(arg))}</string>" for arg in program_args
    )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" '
        '"http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'
        '<plist version="1.0">\n'
        "<dict>\n"
        "    <key>Label</key>\n"
        f"    <string>{escaped_label}</string>\n"
        "    <key>ProgramArguments</key>\n"
        "    <array>\n"
        f"{args_xml}\n"
        "    </array>\n"
        "    <key>RunAtLoad</key>\n"
        "    <true/>\n"
        "</dict>\n"
        "</plist>\n"
    )


def render_linux_autostart_desktop(exec_cmd: str) -> str:
    return (
        "[Desktop Entry]\n"
        "Type=Application\n"
        "Version=1.0\n"
        f"Name={WINDOW_TITLE}\n"
        "Comment=Live IDE Lyrics Desktop App & Wallpaper\n"
        f"Exec={exec_cmd}\n"
        "Terminal=false\n"
        "Categories=AudioVideo;Audio;\n"
        "X-GNOME-Autostart-enabled=true\n"
    )


def is_autostart_enabled(
    reg_value_name: str = AUTOSTART_REG_VALUE,
    reg_path: str = AUTOSTART_REG_PATH,
    plist_path: Path = MACOS_LAUNCHAGENT_PLIST,
    desktop_path: Path = LINUX_AUTOSTART_DESKTOP,
) -> bool:
    if IS_WINDOWS:
        try:
            import winreg

            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, reg_path, 0, winreg.KEY_READ) as key:
                value, _reg_type = winreg.QueryValueEx(key, reg_value_name)
                return bool(isinstance(value, str) and value.strip())
        except (FileNotFoundError, OSError):
            return False
    if IS_MACOS:
        return Path(plist_path).is_file()
    if IS_LINUX:
        return Path(desktop_path).is_file()
    return False


def _sync_autostart_file(target: Path, enabled: bool, content_fn: Callable[[], str], label: str) -> bool:
    try:
        if enabled:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content_fn(), encoding="utf-8")
        elif target.exists():
            target.unlink()
        return True
    except OSError as exc:
        get_logger().warning("Failed to update %s autostart: %s", label, exc)
        return False


def set_autostart(
    enabled: bool,
    reg_value_name: str = AUTOSTART_REG_VALUE,
    reg_path: str = AUTOSTART_REG_PATH,
    command: Optional[str] = None,
    plist_path: Path = MACOS_LAUNCHAGENT_PLIST,
    desktop_path: Path = LINUX_AUTOSTART_DESKTOP,
) -> bool:
    """Enable or disable login autostart (HKCU Run, macOS LaunchAgent, or Linux XDG)."""
    if IS_WINDOWS:
        try:
            import winreg

            if enabled:
                cmd = (command or build_autostart_command()).strip()
                with winreg.CreateKeyEx(
                    winreg.HKEY_CURRENT_USER, reg_path, 0, winreg.KEY_SET_VALUE
                ) as key:
                    winreg.SetValueEx(key, reg_value_name, 0, winreg.REG_SZ, cmd)
                return True

            with suppress(FileNotFoundError):
                with winreg.OpenKey(
                    winreg.HKEY_CURRENT_USER, reg_path, 0, winreg.KEY_SET_VALUE
                ) as key:
                    winreg.DeleteValue(key, reg_value_name)
            return True
        except OSError as exc:
            get_logger().warning("Failed to update Windows autostart: %s", exc)
            return False

    if IS_MACOS:
        return _sync_autostart_file(
            Path(plist_path),
            enabled,
            lambda: render_macos_launchagent_plist(_build_autostart_argv(command)),
            "macOS LaunchAgent",
        )

    if IS_LINUX:
        return _sync_autostart_file(
            Path(desktop_path),
            enabled,
            lambda: render_linux_autostart_desktop((command or build_autostart_command()).strip()),
            "Linux XDG",
        )

    return False
