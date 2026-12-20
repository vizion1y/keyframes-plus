# Keyframes+ for DaVinci Resolve

A keyframes editor for the Fusion page in DaVinci Resolve Studio. It docks over Fusion's Keyframes view and
matches Resolve's look.

![Keyframes+ on the Fusion page](docs/panel.png)

![Timeline mode](docs/timeline.png)

## Features

- Keyframes mode and Timeline mode (tool bars, trims, stagger)
- Drag, box select, copy, paste, reverse and time stretch keys
- Ease sliders and key types: smooth, flat, linear, hold
- Search, filters, animated controls only (U), hide and unhide
- Expressions and Resolve markers in the track
- Resolve shortcuts: J/K/L, Home/End, [ and ]
- Skins and an accent colour
- All edits use Fusion's undo

## Requirements

DaVinci Resolve Studio 21.1 or later on Windows 10/11. The free version of Resolve does not support scripting.

## Install

1. Download `KeyframesPlus-Setup-x.y.z.exe` from [Releases](../../releases) and run it. The installer is not
   code-signed, so Windows may show a warning. Choose **More info > Run anyway**.
2. In Resolve, set Preferences > System > General > **External scripting using** to **Local**, then restart Resolve.
3. Open the Keyframes view on the Fusion page. Keyframes+ opens over it. It is also in
   Workspace > Workflow Integrations > Keyframes+.

Without the installer: extract the release zip into
`C:\ProgramData\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\` and restart Resolve.

To update, run the new installer. To uninstall, use Windows Settings > Apps > **Keyframes+ for DaVinci Resolve**.

Settings: `%APPDATA%\vizion1y-keyframes`. Log: `%LOCALAPPDATA%\vizion1y-keyframes\worker.log`.

## Building

`plugin/` contains the Workflow Integration: an Electron UI and a Python worker (`kfworker.py`) for Fusion access.
Building the installer requires Resolve Studio and [Inno Setup 7](https://jrsoftware.org/isinfo.php):

```bat
cd packaging
"C:\Program Files\Blackmagic Design\DaVinci Resolve\ResolvePython\ResolvePython.exe" build.py ..\plugin out
"%LOCALAPPDATA%\Programs\Inno Setup 7\ISCC.exe" installer.iss
```

Output: `packaging/out/`.

## Licence

MIT. Includes koffi (MIT) and Open Sans (SIL OFL 1.1). Not affiliated with Blackmagic Design.
