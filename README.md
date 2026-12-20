# Keyframes+ for DaVinci Resolve

A better Keyframes view for Fusion in Resolve Studio. It sits right on top of the built-in one, looks like it
belongs there, and adds the stuff I kept missing.

![Keyframes+ on the Fusion page](docs/panel.png)

![Timeline mode](docs/timeline.png)

## What it does

- Keyframes mode, plus a Timeline mode with tool bars, trims and stagger
- Drag, box-select, copy/paste, reverse and time stretch keys
- Ease sliders and key types (smooth, flat, linear, hold)
- Search, filters, "animated controls only" (U) and hide/unhide
- Expressions and Resolve markers in the track
- Resolve shortcuts: J/K/L, Home/End, [ and ]
- A few skins and an accent colour
- Everything goes through Fusion's undo, so Ctrl+Z just works

## Install

You need **Resolve Studio 21.1 or newer** on Windows. The free version doesn't allow scripting, so it won't run there.

1. Grab `KeyframesPlus-Setup-x.y.z.exe` from [Releases](../../releases) and run it. The installer isn't signed,
   so Windows might warn you: **More info > Run anyway**.
2. In Resolve, set Preferences > System > General > **External scripting using: Local** and restart Resolve.
3. Open the Keyframes view on the Fusion page. Keyframes+ shows up on top of it. You can also open it from
   Workspace > Workflow Integrations > Keyframes+.

No installer? Unzip the release into
`C:\ProgramData\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\` and restart Resolve.

To update, run the new installer. To remove it, uninstall **Keyframes+ for DaVinci Resolve** from Windows
Settings > Apps.

If something breaks, attach `%LOCALAPPDATA%\vizion1y-keyframes\worker.log` to the issue. Settings live in
`%APPDATA%\vizion1y-keyframes`.

## Building it yourself

`plugin/` is the Workflow Integration itself: an Electron UI plus a Python worker (`kfworker.py`) that talks to
Fusion. To build the installer you need Resolve Studio and [Inno Setup 7](https://jrsoftware.org/isinfo.php):

```bat
cd packaging
"C:\Program Files\Blackmagic Design\DaVinci Resolve\ResolvePython\ResolvePython.exe" build.py ..\plugin out
"%LOCALAPPDATA%\Programs\Inno Setup 7\ISCC.exe" installer.iss
```

The output lands in `packaging/out/`.

## Licence

MIT. Includes koffi (MIT) and Open Sans (OFL). Not affiliated with Blackmagic Design.
