"""Semver comparison and non-blocking GitHub release update checks."""

from __future__ import annotations

import json
import re
import sys
import threading
from typing import Any, Callable, Optional
import urllib.error
import urllib.request
import webbrowser

from .config import APP_VERSION, GITHUB_REPO, get_logger, safe_call


def _parse_version(raw: str) -> Optional[tuple[tuple[int, ...], str]]:
    text = str(raw or "").strip()
    if not text:
        return None
    if text[:1].lower() == "v":
        text = text[1:].strip()
    text = text.split("+", 1)[0].strip()
    if not text:
        return None
    core, _, prerelease = text.partition("-")
    parts = core.split(".")
    if not parts or not all(p.isdigit() for p in parts):
        return None
    return tuple(int(p) for p in parts), prerelease.strip().lower()


def is_newer_version(latest: str, current: str) -> bool:
    """Return True if latest represents a strictly newer version than current."""
    parsed_latest = _parse_version(latest)
    parsed_current = _parse_version(current)
    if parsed_latest is None or parsed_current is None:
        return False

    latest_nums, latest_pre = parsed_latest
    current_nums, current_pre = parsed_current

    width = max(len(latest_nums), len(current_nums))
    latest_pad = latest_nums + (0,) * (width - len(latest_nums))
    current_pad = current_nums + (0,) * (width - len(current_nums))
    if latest_pad != current_pad:
        return latest_pad > current_pad

    if bool(latest_pre) != bool(current_pre):
        return not latest_pre
    if latest_pre and current_pre:
        def _pre_key(tag: str) -> tuple[tuple[int, Any], ...]:
            return tuple(
                (0, int(tok)) if tok.isdigit() else (1, tok)
                for tok in re.split(r"[.\-_]+", tag)
                if tok
            )

        return _pre_key(latest_pre) > _pre_key(current_pre)
    return False


def _query_latest_release(
    repo: str = GITHUB_REPO,
    current_version: str = APP_VERSION,
    timeout: float = 4.0,
) -> dict[str, Any]:
    api_url = f"https://api.github.com/repos/{repo}/releases/latest"
    fallback_url = f"https://github.com/{repo}/releases/latest"
    req = urllib.request.Request(
        api_url,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": f"IDE-Lyrics-Studio/{current_version}",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=max(0.5, float(timeout))) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return {
                "ok": True,
                "current": current_version,
                "latest": "",
                "update_available": False,
                "url": fallback_url,
            }
        return {
            "ok": False,
            "current": current_version,
            "latest": "",
            "update_available": False,
            "url": fallback_url,
            "error": f"HTTP {exc.code}",
        }
    except Exception as exc:
        return {
            "ok": False,
            "current": current_version,
            "latest": "",
            "update_available": False,
            "url": fallback_url,
            "error": str(exc),
        }

    if not isinstance(payload, dict):
        return {
            "ok": False,
            "current": current_version,
            "latest": "",
            "update_available": False,
            "url": fallback_url,
            "error": "Invalid release payload",
        }

    latest_tag = str(payload.get("tag_name") or "").strip()
    raw_url = str(payload.get("html_url") or "").strip()
    release_url = raw_url if raw_url.startswith("https://") else fallback_url
    return {
        "ok": True,
        "current": current_version,
        "latest": latest_tag,
        "update_available": is_newer_version(latest_tag, current_version),
        "url": release_url,
    }


_DEFAULT_QUERY_LATEST_RELEASE = _query_latest_release


def _resolve_query_fn() -> Callable[..., dict[str, Any]]:
    # Honor tests or callers that monkeypatch app._query_latest_release directly.
    for mod_name in ("app", "__main__"):
        mod = sys.modules.get(mod_name)
        if mod is not None:
            candidate = getattr(mod, "_query_latest_release", None)
            if callable(candidate) and candidate is not _DEFAULT_QUERY_LATEST_RELEASE:
                return candidate
    return _query_latest_release


def check_for_updates(
    on_complete: Optional[Callable[[dict[str, Any]], None]] = None,
    *,
    repo: str = GITHUB_REPO,
    current_version: str = APP_VERSION,
    timeout: float = 4.0,
    open_browser: bool = False,
) -> threading.Thread:
    """Fetch the latest GitHub release on a background thread without blocking."""
    query_fn = _resolve_query_fn()

    def _worker() -> None:
        result = query_fn(
            repo=repo,
            current_version=current_version,
            timeout=timeout,
        )
        logger = get_logger()
        if result["ok"]:
            if result["update_available"]:
                logger.info(
                    "Update available: %s -> %s (%s)",
                    current_version,
                    result["latest"],
                    result["url"],
                )
                if open_browser and result["url"].startswith("https://"):
                    safe_call(webbrowser.open, result["url"])
            else:
                logger.info(
                    "Up to date: current=%s latest=%s",
                    current_version,
                    result["latest"] or "none",
                )
        else:
            logger.warning("Update check failed: %s", result.get("error", "unknown error"))

        if callable(on_complete):
            safe_call(on_complete, result)

    thread = threading.Thread(target=_worker, name="ide-lyrics-update-check", daemon=True)
    thread.start()
    return thread
