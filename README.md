# Keyframes+ for DaVinci Resolve

A live keyframes editor for the Fusion page of DaVinci Resolve Studio. It docks exactly over Fusion's own
Keyframes view and looks and behaves like Resolve, with the things the built-in view is missing.

![Keyframes+ docked over the Keyframes view on the Fusion page](docs/panel.png)

Timeline mode shows each tool as a bar in its node colour, with its trim range and keys:

![Keyframes+ in Timeline mode](docs/timeline.png)

## Features

- **Keyframes and Timeline modes**: keys per control, or tool bars with trims and stagger.
- **Edit keys directly**: drag, box-select, copy and paste, reverse, time stretch.
- **Ease sliders** that change only the handle length, plus key types (Shift+H cycles linear, smooth, hold).
- **Filters and search**, "Animated controls only" (U), and one Hide/Unhide for tools and controls.
- **Expressions** shown as faint keys in the track.
- **Markers** in the track, in the same colours as in Resolve.
- **Resolve shortcuts**: J/K/L, Home/End, [ and ] for previous/next key.
- **Skins and accent colours**, with the Resolve look as the default.
- Edits go through Fusion's own undo (Ctrl+Z works as usual).

## Requirements

- **DaVinci Resolve Studio 21.1 or later** on Windows 10/11 (64-bit). The free version of Resolve has no Python
  scripting and no workflow integrations, so the panel can't run there.
- Nothing else: Keyframes+ uses the Electron and Python that come with Resolve.

## Install

1. Download `KeyframesPlus-Setup-x.y.z.exe` from [Releases](../../releases) and run it. No admin rights needed.
   Windows may show "Windows protected your PC" because the installer isn't code-signed: click
   **More info > Run anyway**.
2. **One-time setting in Resolve:** Preferences > System > General > **External scripting using: Local**, then
   restart Resolve. (If this is off, the panel tells you so.)
3. On the Fusion page, open the Keyframes view. With "Open Keyframes+ automatically" (the default) the panel docks
   over it by itself. Otherwise open it from **Workspace > Workflow Integrations > Keyframes+**.

Prefer no installer? Download the zip and copy the `com.vizion1y.keyframes` folder into
`C:\ProgramData\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\`, then restart Resolve.

### Update

Run the new installer over the old one. Your settings are kept.

### Uninstall

Windows Settings > Apps > Installed apps > **Keyframes+ for DaVinci Resolve**. You'll be asked whether to keep
your settings.

## Where things are kept

| What | Where |
| --- | --- |
| Plugin | `C:\ProgramData\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\com.vizion1y.keyframes` |
| Settings | `%APPDATA%\vizion1y-keyframes` |
| Log (attach it to bug reports) | `%LOCALAPPDATA%\vizion1y-keyframes\worker.log` |
| Background-mode shortcut | `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Keyframes.lnk` |

## How it works

`plugin/` is a Resolve Workflow Integration: an Electron UI (`main.js`, `index.html`, `js/`) plus a Python worker
(`kfworker.py`) that does all Fusion reading and writing through Resolve's external scripting API, over a
JSON-lines pipe. `winwatch.py` follows Resolve's window. `ncfix.js` uses [koffi](https://koffi.dev) to stop
Windows painting a title bar into the frameless panel.

## Building a release

Needs Windows, Resolve Studio 21.1+ (for its Python) and [Inno Setup 7](https://jrsoftware.org/isinfo.php).

```bat
cd packaging
"C:\Program Files\Blackmagic Design\DaVinci Resolve\ResolvePython\ResolvePython.exe" build.py ..\plugin out
"%LOCALAPPDATA%\Programs\Inno Setup 7\ISCC.exe" installer.iss
```

`build.json` holds the name and version. `build.py` ships only the files on its allowlist and stops on any
other file or on leftover debug code. The installer and zip land in `packaging/out/`.

## Licence

MIT, see [LICENSE](LICENSE). Bundled: koffi (MIT) and the Open Sans font (SIL OFL 1.1); see
`THIRD-PARTY-NOTICES.txt` in a release. DaVinci Resolve and Fusion are trademarks of Blackmagic Design; this
project is not affiliated with Blackmagic Design.
