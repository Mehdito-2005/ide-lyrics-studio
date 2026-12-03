"""Configuration paths, constants, logging, and atomic JSON persistence."""

from __future__ import annotations

from contextlib import suppress
import json
import logging
from logging.handlers import RotatingFileHandler
import os
from pathlib import Path
import sys
import tempfile
import threading
from typing import Any, Callable, Optional

IS_WINDOWS = sys.platform == "win32"
IS_MACOS = sys.platform == "darwin"
IS_LINUX = sys.platform.startswith("linux")

if IS_LINUX:
    os.environ.setdefault("WEBKIT_DISABLE_DMABUF_RENDERER", "1")
    os.environ.setdefault("GDK_BACKEND", "x11,wayland")

IS_FROZEN = bool(getattr(sys, "frozen", False))


def _user_data_dir() -> Path:
    override = os.environ.get("IDE_LYRICS_DATA_DIR", "").strip()
    if override:
        return Path(override)
    if IS_WINDOWS:
        return Path(os.environ.get("APPDATA") or Path.home()) / "IDELyricsStudio"
    if IS_MACOS:
        return Path.home() / "Library" / "Application Support" / "IDELyricsStudio"
    xdg_cfg = os.environ.get("XDG_CONFIG_HOME")
    return (Path(xdg_cfg) if xdg_cfg else Path.home() / ".config") / "ide-lyrics-studio"


if IS_FROZEN:
    APP_DIR = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
    REPO_ROOT = APP_DIR
    DATA_DIR = _user_data_dir()
else:
    APP_DIR = Path(__file__).resolve().parent.parent
    REPO_ROOT = APP_DIR.parent
    _system_install = os.environ.get("IDE_LYRICS_SYSTEM_INSTALL") == "1" or not os.access(APP_DIR, os.W_OK)
    DATA_DIR = _user_data_dir() if _system_install else APP_DIR

if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

from wallpaper_host import clamp_overlay_opacity

CONFIG_PATH = DATA_DIR / "config.json"
LOG_PATH = DATA_DIR / "desktop-app.log"
STORAGE_DIR = DATA_DIR / "webview_storage"
RUNTIME_PORT_PATH = DATA_DIR / "runtime_port"
MACOS_LAUNCHAGENT_LABEL = "com.idelyrics.studio"
MACOS_LAUNCHAGENT_PLIST = Path.home() / "Library" / "LaunchAgents" / f"{MACOS_LAUNCHAGENT_LABEL}.plist"
LINUX_AUTOSTART_DESKTOP = (
    (Path(os.environ["XDG_CONFIG_HOME"]) if os.environ.get("XDG_CONFIG_HOME") else Path.home() / ".config")
    / "autostart"
    / "ide-lyrics-studio.desktop"
)

WINDOW_TITLE = "IDE Lyrics Studio"
_VERSION_FILE = REPO_ROOT / "VERSION"
APP_VERSION = (
    _VERSION_FILE.read_text(encoding="utf-8").strip()
    if _VERSION_FILE.is_file()
    else "1.1.1"
)
GITHUB_REPO = "Mehdito-2005/ide-lyrics-studio"

VALID_MODES = ("app", "wallpaper", "overlay")
VALID_OVERLAY_SIDES = ("left", "center", "right")
VALID_AUTO_YIELD_MODES = ("auto", "maximized", "focused", "battery_only", "off")

DEFAULT_MODE = "app"
DEFAULT_WALLPAPER_MONITOR = "primary"
DEFAULT_OVERLAY_SIDE = "right"
DEFAULT_OVERLAY_CLICK_THROUGH = False
DEFAULT_OVERLAY_OPACITY = 1.0
OVERLAY_OPACITY_PRESETS = (1.0, 0.85, 0.70, 0.50, 0.35)
DEFAULT_AUTO_YIELD_MODE = "auto"
DEFAULT_APP_SIZE = (1280, 800)
DEFAULT_OVERLAY_SIZE = (460, 320)
PREFERRED_HTTP_PORT = 17385

AUTOSTART_REG_PATH = r"Software\Microsoft\Windows\CurrentVersion\Run"
AUTOSTART_REG_VALUE = "IDELyricsStudio"

LOGGER_NAME = "ide_lyrics_desktop"
_LOG_MAX_BYTES = 256 * 1024
_LOG_BACKUP_COUNT = 1
_PREV_SYS_EXCEPTHOOK = sys.excepthook
_PREV_THREADING_EXCEPTHOOK = getattr(threading, "excepthook", None)
_EXCEPTHOOKS_INSTALLED = False

_CONFIG_LOCK = threading.RLock()


def safe_call(fn: Callable[..., Any], *args: Any, default: Any = None, **kwargs: Any) -> Any:
    try:
        return fn(*args, **kwargs)
    except Exception:
        return default


def get_logger() -> logging.Logger:
    return logging.getLogger(LOGGER_NAME)


def setup_logging(log_path: Path = LOG_PATH) -> logging.Logger:
    """Attach a 256 KB rotating file handler and global crash hooks."""
    global _EXCEPTHOOKS_INSTALLED

    logger = logging.getLogger(LOGGER_NAME)
    logger.setLevel(logging.INFO)
    logger.propagate = False

    resolved = str(Path(log_path).resolve())
    has_handler = any(
        isinstance(h, RotatingFileHandler) and getattr(h, "baseFilename", "") == resolved
        for h in logger.handlers
    )
    if not has_handler:
        with suppress(Exception):
            Path(log_path).parent.mkdir(parents=True, exist_ok=True)
            handler = RotatingFileHandler(
                resolved,
                maxBytes=_LOG_MAX_BYTES,
                backupCount=_LOG_BACKUP_COUNT,
                encoding="utf-8",
            )
            handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(message)s"))
            logger.addHandler(handler)

    if not _EXCEPTHOOKS_INSTALLED:
        def _sys_hook(exc_type: Any, exc_value: Any, exc_tb: Any) -> None:
            if not issubclass(exc_type, KeyboardInterrupt):
                with suppress(Exception):
                    logger.critical("Uncaught exception", exc_info=(exc_type, exc_value, exc_tb))
            with suppress(Exception):
                _PREV_SYS_EXCEPTHOOK(exc_type, exc_value, exc_tb)

        sys.excepthook = _sys_hook

        if hasattr(threading, "excepthook"):
            def _thread_hook(args: Any) -> None:
                if args.exc_type is not SystemExit:
                    with suppress(Exception):
                        logger.critical(
                            "Uncaught exception in thread %s",
                            getattr(args.thread, "name", "unknown"),
                            exc_info=(args.exc_type, args.exc_value, args.exc_traceback),
                        )
                if callable(_PREV_THREADING_EXCEPTHOOK):
                    with suppress(Exception):
                        _PREV_THREADING_EXCEPTHOOK(args)

            threading.excepthook = _thread_hook

        _EXCEPTHOOKS_INSTALLED = True

    return logger


def normalize_geometry(val: Any) -> Optional[list[int]]:
    if not isinstance(val, (list, tuple)) or len(val) != 4:
        return None
    try:
        x, y, w, h = (int(v) for v in val)
    except Exception:
        return None
    return [x, y, w, h] if w > 0 and h > 0 else None


def normalize_config(raw: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    cfg: dict[str, Any] = {
        "mode": DEFAULT_MODE,
        "wallpaper_monitor": DEFAULT_WALLPAPER_MONITOR,
        "overlay_side": DEFAULT_OVERLAY_SIDE,
        "overlay_on_top": True,
        "overlay_click_through": DEFAULT_OVERLAY_CLICK_THROUGH,
        "overlay_opacity": DEFAULT_OVERLAY_OPACITY,
        "auto_yield_mode": DEFAULT_AUTO_YIELD_MODE,
        "wizard_completed": False,
    }
    if isinstance(raw, dict):
        cfg.update(raw)
    if cfg.get("mode") not in VALID_MODES:
        cfg["mode"] = DEFAULT_MODE
    mon = cfg.get("wallpaper_monitor")
    if not isinstance(mon, str) or not mon.strip():
        cfg["wallpaper_monitor"] = DEFAULT_WALLPAPER_MONITOR
    else:
        cfg["wallpaper_monitor"] = mon.strip()
    side = str(cfg.get("overlay_side") or DEFAULT_OVERLAY_SIDE).strip().lower()
    cfg["overlay_side"] = side if side in VALID_OVERLAY_SIDES else DEFAULT_OVERLAY_SIDE
    cfg["overlay_on_top"] = bool(cfg.get("overlay_on_top", True))
    cfg["overlay_click_through"] = bool(cfg.get("overlay_click_through", DEFAULT_OVERLAY_CLICK_THROUGH))
    cfg["overlay_opacity"] = clamp_overlay_opacity(cfg.get("overlay_opacity", DEFAULT_OVERLAY_OPACITY))
    yield_mode = str(cfg.get("auto_yield_mode") or DEFAULT_AUTO_YIELD_MODE).strip().lower()
    cfg["auto_yield_mode"] = yield_mode if yield_mode in VALID_AUTO_YIELD_MODES else DEFAULT_AUTO_YIELD_MODE
    cfg["wizard_completed"] = bool(cfg.get("wizard_completed", False))
    return cfg


def load_config(config_path: Path = CONFIG_PATH) -> dict[str, Any]:
    with _CONFIG_LOCK:
        with suppress(Exception):
            if config_path.exists():
                raw = json.loads(config_path.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    return normalize_config(raw)
        return normalize_config()


def save_config(data: dict[str, Any], config_path: Path = CONFIG_PATH) -> dict[str, Any]:
    with _CONFIG_LOCK:
        cfg = load_config(config_path)
        cfg.update(data)
        cfg = normalize_config(cfg)
        config_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_name: Optional[str] = None
        try:
            with tempfile.NamedTemporaryFile(
                mode="w",
                encoding="utf-8",
                dir=config_path.parent,
                suffix=".tmp",
                delete=False,
            ) as tmp_file:
                tmp_name = tmp_file.name
                tmp_file.write(json.dumps(cfg, indent=2) + "\n")
                tmp_file.flush()
                with suppress(OSError):
                    os.fsync(tmp_file.fileno())
            os.replace(tmp_name, config_path)
            tmp_name = None
        finally:
            if tmp_name is not None:
                with suppress(OSError):
                    os.unlink(tmp_name)
        return cfg


def get_saved_mode(config_path: Path = CONFIG_PATH) -> str:
    mode = str(load_config(config_path).get("mode", DEFAULT_MODE)).strip().lower()
    return mode if mode in VALID_MODES else DEFAULT_MODE


def save_mode(mode: str, config_path: Path = CONFIG_PATH) -> str:
    normalized = str(mode).strip().lower()
    if normalized not in VALID_MODES:
        raise ValueError(f"Invalid mode {mode!r}; expected one of {VALID_MODES}")
    save_config({"mode": normalized}, config_path)
    return normalized


def get_saved_wallpaper_monitor(config_path: Path = CONFIG_PATH) -> str:
    val = str(load_config(config_path).get("wallpaper_monitor", DEFAULT_WALLPAPER_MONITOR)).strip()
    return val or DEFAULT_WALLPAPER_MONITOR


def save_wallpaper_monitor(target: str, config_path: Path = CONFIG_PATH) -> str:
    normalized = str(target or DEFAULT_WALLPAPER_MONITOR).strip() or DEFAULT_WALLPAPER_MONITOR
    save_config({"wallpaper_monitor": normalized}, config_path)
    return normalized


def get_saved_overlay_side(config_path: Path = CONFIG_PATH) -> str:
    side = str(load_config(config_path).get("overlay_side", DEFAULT_OVERLAY_SIDE)).strip().lower()
    return side if side in VALID_OVERLAY_SIDES else DEFAULT_OVERLAY_SIDE


def save_overlay_side(side: str, config_path: Path = CONFIG_PATH) -> str:
    normalized = str(side or DEFAULT_OVERLAY_SIDE).strip().lower()
    if normalized not in VALID_OVERLAY_SIDES:
        normalized = DEFAULT_OVERLAY_SIDE
    save_config({"overlay_side": normalized}, config_path)
    return normalized


def get_saved_overlay_on_top(config_path: Path = CONFIG_PATH) -> bool:
    return bool(load_config(config_path).get("overlay_on_top", True))


def save_overlay_on_top(enabled: bool, config_path: Path = CONFIG_PATH) -> bool:
    val = bool(enabled)
    save_config({"overlay_on_top": val}, config_path)
    return val


def get_saved_overlay_click_through(config_path: Path = CONFIG_PATH) -> bool:
    return bool(load_config(config_path).get("overlay_click_through", DEFAULT_OVERLAY_CLICK_THROUGH))


def save_overlay_click_through(enabled: bool, config_path: Path = CONFIG_PATH) -> bool:
    val = bool(enabled)
    save_config({"overlay_click_through": val}, config_path)
    return val


def get_saved_overlay_opacity(config_path: Path = CONFIG_PATH) -> float:
    return clamp_overlay_opacity(load_config(config_path).get("overlay_opacity", DEFAULT_OVERLAY_OPACITY))


def save_overlay_opacity(opacity: float, config_path: Path = CONFIG_PATH) -> float:
    val = clamp_overlay_opacity(opacity)
    save_config({"overlay_opacity": val}, config_path)
    return val


def get_saved_auto_yield_mode(config_path: Path = CONFIG_PATH) -> str:
    mode = str(load_config(config_path).get("auto_yield_mode", DEFAULT_AUTO_YIELD_MODE)).strip().lower()
    return mode if mode in VALID_AUTO_YIELD_MODES else DEFAULT_AUTO_YIELD_MODE


def save_auto_yield_mode(mode: str, config_path: Path = CONFIG_PATH) -> str:
    normalized = str(mode).strip().lower()
    if normalized not in VALID_AUTO_YIELD_MODES:
        raise ValueError(f"Invalid auto_yield_mode {mode!r}; expected one of {VALID_AUTO_YIELD_MODES}")
    save_config({"auto_yield_mode": normalized}, config_path)
    return normalized


def get_saved_geometry(
    mode: str,
    config_path: Path = CONFIG_PATH,
) -> Optional[tuple[int, int, int, int]]:
    normalized = str(mode).strip().lower()
    if normalized not in ("app", "overlay"):
        return None
    geom = normalize_geometry(load_config(config_path).get(f"{normalized}_geometry"))
    return (geom[0], geom[1], geom[2], geom[3]) if geom is not None else None


def save_geometry(
    mode: str,
    rect: tuple[int, int, int, int],
    config_path: Path = CONFIG_PATH,
) -> list[int]:
    normalized = str(mode).strip().lower()
    if normalized not in ("app", "overlay"):
        raise ValueError(f"Geometry persistence only supports 'app' or 'overlay', got {mode!r}")
    geom = normalize_geometry(rect)
    if geom is None:
        raise ValueError(f"Invalid geometry rect: {rect!r}")
    save_config({f"{normalized}_geometry": geom}, config_path)
    return geom


def is_wizard_completed(config_path: Path = CONFIG_PATH) -> bool:
    return bool(load_config(config_path).get("wizard_completed", False))


def set_wizard_completed(completed: bool = True, config_path: Path = CONFIG_PATH) -> bool:
    cfg = save_config({"wizard_completed": bool(completed)}, config_path)
    return bool(cfg.get("wizard_completed", False))
