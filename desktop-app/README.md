# IDE Lyrics Studio

Desktop lyrics visualizer, live wallpaper host, and floating mini overlay for Windows, macOS (Apple Silicon), and Linux. Syncs with whatever media player is active on your OS and fetches timed lyrics from LRCLIB.

## Building & Running

### Windows

Run the prebuilt portable binary or installer from Releases, or build locally from source (requires Python 3.10+):

```powershell
# Rebuild live-wallpaper.html from desktop-app/web/
python .\desktop-app\web\build.py

# Launch in the system tray
.\desktop-app\launch.ps1

# Build portable .exe (add -Installer if Inno Setup 6 is installed)
powershell -ExecutionPolicy Bypass -File .\desktop-app\build-exe.ps1
```

`build-exe.ps1` compiles `desktop-app/web/` -> `live-wallpaper.html`, builds the `.ico` from the Pillow tray renderer, embeds `version_info.txt`, and writes PyInstaller build files to `%TEMP%`. With `-Installer`, Inno Setup produces `desktop-app\dist\IDE-Lyrics-Studio-Setup-1.0.0.exe` (per-user install under `%LOCALAPPDATA%\IDE Lyrics Studio`, no UAC prompt).

### macOS (Apple Silicon)

```bash
bash desktop-app/setup-mac.sh
bash desktop-app/launch-mac.sh
bash desktop-app/build-mac.sh
```

Spotify and Apple Music sync out of the box via AppleScript. For browser and third-party player sync on macOS 15.4+, install `media-control` (`brew tap ungive/media-control && brew install media-control`) or `nowplaying-cli`.

`build-mac.sh` outputs `IDE-Lyrics-Studio.app`, `IDE-Lyrics-Studio-macOS-arm64.dmg`, and `IDE-Lyrics-Studio-macOS.zip` with `LSUIElement=true` so the app stays in the Menu Bar without cluttering the Dock.

### Linux

```bash
bash desktop-app/setup-linux.sh
bash desktop-app/launch-linux.sh
bash desktop-app/build-linux.sh
```

Media sync uses MPRIS2 over D-Bus (`playerctl`, falling back to `gdbus`). `build-linux.sh` produces `ide-lyrics-studio_1.0.0_all.deb` (using distro GTK3/WebKitGTK/Pillow with pure-Python wheels vendored) and `IDE-Lyrics-Studio-Linux.tar.gz`. A Flatpak manifest is in `desktop-app/flatpak/com.idelyrics.studio.yml`.

## Architecture

- `desktop-app/web/` — Modular frontend sources (`styles/`, `markup/`, `scripts/`, `template.html`) compiled into the single-file `live-wallpaper.html` by `desktop-app/web/build.py`.
- `desktop-app/studio/` — Desktop shell package (`config.py`, `autostart.py`, `server.py`, `updates.py`, `tray.py`, `controller.py`), exposed through the `desktop-app/app.py` entry point.
- `desktop-app/smtc_bridge.py` — Cross-platform OS media session reader and transport bridge.
- `desktop-app/wallpaper_host.py` — Platform window host for live wallpaper attachment, multi-monitor bounds, overlay transparency/click-through, and focus/fullscreen auto-yield.
- `desktop-app/integrations.py` — Optional Cider plugin and Spicetify extension installer used by the setup wizard.

User config, logs, and WebView storage live outside the install folder:
- Windows: `%APPDATA%\IDELyricsStudio`
- macOS: `~/Library/Application Support/IDELyricsStudio`
- Linux: `~/.config/ide-lyrics-studio`

## Tests

```powershell
python .\desktop-app\web\build.py --check
powershell -ExecutionPolicy Bypass -File .\desktop-app\test-desktop-app.ps1
```
