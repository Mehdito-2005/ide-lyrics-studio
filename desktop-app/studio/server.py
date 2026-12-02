"""Localhost static server, single-instance lock, and instance wake endpoint."""

from __future__ import annotations

from contextlib import suppress
import ctypes
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading
from typing import Any, Callable, Optional
import urllib.request

from .config import (
    DATA_DIR,
    IS_WINDOWS,
    PREFERRED_HTTP_PORT,
    REPO_ROOT,
    RUNTIME_PORT_PATH,
    safe_call,
)

_SINGLE_INSTANCE_MUTEX_NAME = "Local\\IDE_Lyrics_Studio_SingleInstance_v1"
_ERROR_ALREADY_EXISTS = 183


def _make_handler(
    root_dir: Path,
    on_show_request: Optional[Callable[[], None]] = None,
) -> type[SimpleHTTPRequestHandler]:
    root_str = str(root_dir)

    class QuietLocalHandler(SimpleHTTPRequestHandler):
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, directory=root_str, **kwargs)

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def end_headers(self) -> None:
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def handle_one_request(self) -> None:
            with suppress(ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
                super().handle_one_request()

        def do_POST(self) -> None:
            if self.path.split("?", 1)[0] == "/_studio/show" and callable(on_show_request):
                threading.Thread(target=lambda: safe_call(on_show_request), daemon=True).start()
                body = b'{"ok":true}'
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                with suppress(OSError):
                    self.wfile.write(body)
                return
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self.end_headers()

    return QuietLocalHandler


class _DaemonThreadingHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows, SO_REUSEADDR lets a second server bind the same port silently;
    # keep False on Windows so start_local_server falls back cleanly when busy.
    allow_reuse_address = not IS_WINDOWS


def start_local_server(
    root_dir: Path = REPO_ROOT,
    on_show_request: Optional[Callable[[], None]] = None,
) -> tuple[ThreadingHTTPServer, int]:
    """Start a localhost HTTP server on a stable port (falling back to ephemeral).

    Keeping a stable port preserves WebView localStorage (themes, layout,
    custom backgrounds) across launches.
    """
    handler_cls = _make_handler(root_dir, on_show_request=on_show_request)
    try:
        server = _DaemonThreadingHTTPServer(("127.0.0.1", PREFERRED_HTTP_PORT), handler_cls)
    except OSError:
        server = _DaemonThreadingHTTPServer(("127.0.0.1", 0), handler_cls)
    port = int(server.server_address[1])
    threading.Thread(target=server.serve_forever, name="ide-lyrics-http", daemon=True).start()
    return server, port


def notify_running_instance_show(
    port_file: Path = RUNTIME_PORT_PATH,
    default_port: int = PREFERRED_HTTP_PORT,
    timeout: float = 0.8,
) -> bool:
    """Ask an already-running Studio instance to bring its window to the front."""
    ports: list[int] = []
    with suppress(Exception):
        if Path(port_file).is_file():
            raw = Path(port_file).read_text(encoding="utf-8").strip()
            if raw.isdigit() and int(raw) > 0:
                ports.append(int(raw))
    if default_port not in ports:
        ports.append(default_port)

    for port in ports:
        try:
            req = urllib.request.Request(
                f"http://127.0.0.1:{port}/_studio/show",
                data=b"{}",
                method="POST",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=max(0.2, float(timeout))) as resp:
                if int(getattr(resp, "status", 0)) == 200:
                    return True
        except Exception:
            continue
    return False


def stop_local_server(server: Optional[ThreadingHTTPServer]) -> None:
    if server is None:
        return
    with suppress(Exception):
        server.shutdown()
    with suppress(Exception):
        server.server_close()


def _win32_kernel32() -> Any:
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateMutexW.argtypes = [ctypes.c_void_p, ctypes.c_bool, ctypes.c_wchar_p]
    kernel32.CreateMutexW.restype = ctypes.c_void_p
    kernel32.CloseHandle.argtypes = [ctypes.c_void_p]
    kernel32.CloseHandle.restype = ctypes.c_bool
    return kernel32


class SingleInstanceLock:
    """Process-level single-instance guard (Win32 named mutex on Windows, flock on POSIX)."""

    def __init__(
        self,
        name: str = _SINGLE_INSTANCE_MUTEX_NAME,
        lock_file: Optional[Path] = None,
    ) -> None:
        self._name = name
        self._lock_file = lock_file or (DATA_DIR / "ide-lyrics.lock")
        self._handle: int = 0
        self._fp: Any = None
        self.acquired: bool = False

    def acquire(self) -> bool:
        if IS_WINDOWS:
            try:
                kernel32 = _win32_kernel32()
                handle = kernel32.CreateMutexW(None, False, self._name)
                last_err = ctypes.get_last_error()
                if not handle:
                    self.acquired = True
                    return True
                if last_err == _ERROR_ALREADY_EXISTS:
                    kernel32.CloseHandle(handle)
                    self._handle = 0
                    self.acquired = False
                    return False
                self._handle = int(handle)
                self.acquired = True
                return True
            except Exception:
                self.acquired = True
                return True

        try:
            import fcntl

            self._lock_file.parent.mkdir(parents=True, exist_ok=True)
            fp = open(self._lock_file, "a+", encoding="utf-8")
            try:
                fcntl.flock(fp.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError:
                fp.close()
                self._fp = None
                self.acquired = False
                return False
            self._fp = fp
            self.acquired = True
            return True
        except Exception:
            self.acquired = True
            return True

    def release(self) -> None:
        if self._handle and IS_WINDOWS:
            with suppress(Exception):
                _win32_kernel32().CloseHandle(ctypes.c_void_p(self._handle))
            self._handle = 0
            self.acquired = False
        if self._fp is not None:
            with suppress(Exception):
                import fcntl

                fcntl.flock(self._fp.fileno(), fcntl.LOCK_UN)
            with suppress(Exception):
                self._fp.close()
            self._fp = None
            self.acquired = False
