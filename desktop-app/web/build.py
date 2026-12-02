#!/usr/bin/env python3
"""Bundle desktop-app/web/ sources into the standalone live-wallpaper.html."""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

WEB_DIR = Path(__file__).resolve().parent
REPO_ROOT = WEB_DIR.parent.parent
OUTPUT_PATH = REPO_ROOT / "live-wallpaper.html"

STYLE_FILES = (
    "styles/base.css",
    "styles/stage.css",
    "styles/overlay.css",
    "styles/controls.css",
)

SCRIPT_FILES = (
    "scripts/store.js",
    "scripts/palette.js",
    "scripts/lyrics.js",
    "scripts/kinetic.js",
    "scripts/renderer.js",
    "scripts/layout.js",
    "scripts/controls.js",
    "scripts/bridge.js",
)


def _read_norm(path: Path) -> str:
    return path.read_text(encoding="utf-8").replace("\r\n", "\n").rstrip("\n")


def _indent_block(text: str, spaces: int) -> str:
    prefix = " " * spaces
    return "\n".join(f"{prefix}{line}" if line else "" for line in text.split("\n"))


def build_html() -> str:
    template = _read_norm(WEB_DIR / "template.html")

    styles = "\n\n".join(_read_norm(WEB_DIR / rel) for rel in STYLE_FILES)
    if "</style>" in styles.lower():
        raise ValueError("CSS source contains forbidden </style> tag")

    scripts = "\n\n".join(_read_norm(WEB_DIR / rel) for rel in SCRIPT_FILES)
    if "</script>" in scripts.lower():
        raise ValueError("JS source contains forbidden </script> tag")

    stage_markup = _read_norm(WEB_DIR / "markup/stage.html")
    overlays_markup = _read_norm(WEB_DIR / "markup/overlays.html")

    rendered = (
        template
        .replace("{{STYLES}}", _indent_block(styles, 4))
        .replace("{{STAGE_MARKUP}}", _indent_block(stage_markup, 2))
        .replace("{{OVERLAYS_MARKUP}}", _indent_block(overlays_markup, 2))
        .replace("{{SCRIPTS}}", _indent_block(scripts, 4))
    )
    return rendered + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build live-wallpaper.html from desktop-app/web/")
    parser.add_argument(
        "--check",
        action="store_true",
        help="Exit 0 if live-wallpaper.html is up to date, 1 otherwise.",
    )
    args = parser.parse_args(argv)

    built = build_html()

    if args.check:
        if not OUTPUT_PATH.is_file():
            print(f"Missing bundle: {OUTPUT_PATH}", file=sys.stderr)
            return 1
        existing = OUTPUT_PATH.read_text(encoding="utf-8").replace("\r\n", "\n")
        if existing != built:
            print(f"Out of date: {OUTPUT_PATH.name} differs from desktop-app/web/ sources.", file=sys.stderr)
            return 1
        print(f"OK: {OUTPUT_PATH.name} matches desktop-app/web/ ({built.count(chr(10))} lines)")
        return 0

    with OUTPUT_PATH.open("w", encoding="utf-8", newline="\n") as fh:
        fh.write(built)
    print(f"Built {OUTPUT_PATH.name} ({built.count(chr(10))} lines, {len(built.encode('utf-8')):,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
