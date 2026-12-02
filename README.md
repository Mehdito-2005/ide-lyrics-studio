# IDE Lyrics Studio

[![Release](https://img.shields.io/github/v/release/Mehdito-2005/ide-lyrics-studio)](https://github.com/Mehdito-2005/ide-lyrics-studio/releases)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

Desktop 3D IDE-style synced lyrics app, live desktop wallpaper, and floating mini overlay for Windows, macOS (Apple Silicon), and Linux. Syncs with whatever media player is active on your OS (Spotify, Apple Music, Cider, YouTube Music, Chrome, Firefox, VLC, Tidal, and others) and stays in the system tray / menu bar.

## What it includes

- **Three display modes**: App Window, Live Wallpaper (behind desktop icons, per-monitor or spanned), and transparent Mini Overlay (optional song card, lyrics-only mode, click-through ghost mode, opacity presets, Left/Bottom/Right dock snap, Pin on Top / Over Wallpaper).
- **Stage layouts**: Classic 3D code stage, Immersive Album (`I`), and Kinetic 3D phrase stage (`K` / `Shift+G`) with Phrase or Line pacing, Chill/Normal/Snappy speeds, album cover backdrop with subtle Ken Burns motion, and centered lockscreen clock.
- **Visuals & syntax**: IDE Code (8 syntax styles) or Clean Lyrics, 9 themes (song-adaptive + 8 curated palettes), 5 one-click vibe presets, Waves/Spectrum/Halo canvas visualizers, animated Neon Edge Glow (8 styles, Contrast or Theme color), custom image/video backdrops, Clean Feed (`E`), and Lockscreen (`Ctrl+Alt+S`).
- **Controls & power**: Command Palette (`Ctrl+K`), searchable mode-scoped Settings drawer (`S`), quick cyclers (`V` vibe, `Shift+G` stage, `T` theme), JSON preset export/import, automatic song vs. video detection, smart auto-pause when another app is fullscreen/maximized/focused, and an optional setup wizard for installing the [Cider Plugin](https://github.com/Mehdito-2005/cider-ide-lyrics) or [Spicetify Extension](https://github.com/Mehdito-2005/spicetify-ide-lyrics).

## Download

Prebuilt packages are published on the [Releases](https://github.com/Mehdito-2005/ide-lyrics-studio/releases) page:

| OS | Installer | Portable | Notes |
| --- | --- | --- | --- |
| Windows 10/11 | `IDE-Lyrics-Studio-Setup-1.0.0.exe` | `IDE-Lyrics-Studio.exe` | Unsigned binary; click **More info → Run anyway** on first SmartScreen prompt. |
| macOS (Apple Silicon) | `IDE-Lyrics-Studio-macOS-arm64.dmg` | `IDE-Lyrics-Studio-macOS.zip` | Drag to Applications, then run `xattr -cr /Applications/IDE-Lyrics-Studio.app`. For browser/third-party sync on macOS 15.4+, install `media-control`. |
| Linux | `ide-lyrics-studio_1.0.0_all.deb` | `IDE-Lyrics-Studio-Linux.tar.gz` | Debian/Ubuntu: `sudo apt install ./ide-lyrics-studio_1.0.0_all.deb`. Other distros: extract tarball and run `./install.sh`. |

## Platform layers

| Layer | Windows | macOS (Apple Silicon) | Linux |
| --- | --- | --- | --- |
| Media sync | WinRT SMTC | `media-control` / `nowplaying-cli` / AppleScript | MPRIS2 (`playerctl` / `gdbus`) |
| Live wallpaper | Win32 `WorkerW` behind `SHELLDLL_DefView` | Cocoa `NSWindow` below desktop icons | GTK3/GDK `DESKTOP` & `keep_below` |
| Web engine | Edge WebView2 (`pywebview`) | WKWebView (`cocoa`) | WebKitGTK (`gtk`) |
| Login autostart | `HKCU\...\Run` (`--tray`) | `~/Library/LaunchAgents/*.plist` | `~/.config/autostart/*.desktop` |

## Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl + K` | Command Palette |
| `S` | Settings drawer |
| `I` | Immersive Album layout |
| `K` | Kinetic 3D stage |
| `Shift + G` | Cycle stage layout |
| `V` / `T` | Cycle Vibe Preset / Cycle Theme |
| `Ctrl + Alt + S` | Toggle Lockscreen |
| `E` | Clean Feed |
| `C` | Toggle Clock HUD |
| `R` | Reset element positions |
| `[` / `]` / `\` | Nudge sync offset (`-50ms` / `+50ms` / reset) |

## Build from source

Requires Python 3.10+. See [desktop-app/README.md](desktop-app/README.md) for OS-specific build flags.

```bash
# Compile frontend modules into live-wallpaper.html
python desktop-app/web/build.py
python desktop-app/web/build.py --check
```

```powershell
# Windows: run from source or build portable .exe (+ Inno Setup installer with -Installer)
.\desktop-app\launch.ps1
powershell -ExecutionPolicy Bypass -File .\desktop-app\build-exe.ps1 -Installer
```

```bash
# macOS (Apple Silicon)
bash desktop-app/setup-mac.sh && bash desktop-app/build-mac.sh

# Linux (.deb + portable tarball)
bash desktop-app/setup-linux.sh && bash desktop-app/build-linux.sh
```

## Project structure

```text
├── live-wallpaper.html                # Compiled single-file UI loaded by pywebview
├── desktop-app/
│   ├── app.py                         # Entry point & public facade
│   ├── studio/                        # Desktop shell package (config, autostart, server, updates, tray, controller)
│   ├── web/                           # Modular frontend sources (styles/, markup/, scripts/) + build.py
│   ├── smtc_bridge.py                 # Cross-platform media sync & playback commands
│   ├── wallpaper_host.py              # Cross-platform wallpaper, monitor & overlay window host
│   ├── integrations.py                # Optional Cider / Spicetify installer used by the setup wizard
│   ├── build-exe.ps1 / build-mac.sh / build-linux.sh
│   ├── flatpak/com.idelyrics.studio.yml
│   ├── homebrew/ide-lyrics-studio.rb
│   ├── installer.iss / version_info.txt
│   └── test-desktop-app.ps1
└── .github/workflows/build-desktop-app.yml
```

## License

MIT — see [LICENSE](LICENSE).
