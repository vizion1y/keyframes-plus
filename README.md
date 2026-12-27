# Keyframes+ for DaVinci Resolve

By vizion1y - coded with Claude.

A keyframes editor for the Fusion page in DaVinci Resolve Studio. It sits inside Fusion's Keyframes view and
matches Resolve's look.

![Keyframes+ on the Fusion page](docs/panel.png)

![Timeline mode](docs/timeline.png)

## Features

- Keyframes mode and Timeline mode (tool bars, trims, stagger)
- Drag, box select, copy, paste, reverse and time stretch keys
- Draggable number boxes, add a key at the playhead (Shift+K) or by double-clicking a control's track
- Ease sliders and key types: smooth, flat, linear, hold
- Search, filters, animated controls only (U), hide and unhide
- Expressions and Resolve markers in the track
- An icon that switches between Keyframes+ and Fusion's Spline view, in both toolbars (Resolve 21.1.1)
- Resolve shortcuts: J/K/L, Home/End, [ and ]
- Skins and an accent colour
- All edits use Fusion's undo

## Requirements

DaVinci Resolve Studio 21.1 or later on Windows 10/11 (older versions are untested). macOS and Linux are not supported. The free version of
Resolve does not include Python scripting or Workflow Integrations, which Keyframes+ needs.

## Install

1. Download `KeyframesPlus-Setup-x.y.z.exe` from [Releases](../../releases) and run it.
2. In Resolve, set Preferences > System > General > **External scripting using** to **Local**, then restart Resolve.
3. Open the Keyframes view on the Fusion page. Keyframes+ opens in it. It is also in
   Workspace > Workflow Integrations > Keyframes+.

The installer option "Open Keyframes+ automatically whenever Resolve starts" (on by default) lets Resolve
start the panel, so it opens with the Keyframes view without going through the Workflow Integrations menu. It closes
together with Resolve. "Start with Resolve" in the panel's settings turns it on or off.

To sit inside the view, Keyframes+ adds a small helper to the running Resolve. No file of Resolve is changed, and the
helper is gone when Resolve closes. Where that isn't possible (for example in another version of Resolve) Keyframes+ is a
window that lies on top of the view instead.

While Keyframes+ runs, the Keyframes button above the Fusion page reads "Keyframes+". This only happens in an English
Resolve, and Resolve shows its own name again after a restart without Keyframes+.

Without the installer: extract the release zip into
`C:\ProgramData\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\` and restart Resolve.

To update, run the new installer. To uninstall, use Windows Settings > Apps > **Keyframes+ for DaVinci Resolve**.

Settings: `%APPDATA%\vizion1y-keyframes`. Logs: `%LOCALAPPDATA%\vizion1y-keyframes\worker.log` and `%APPDATA%\vizion1y-keyframes\inside.log`.

If the panel lies on top of the view instead of inside it, `inside.log` says why. If Resolve crashed while the panel was
being put there, delete `%LOCALAPPDATA%\vizion1y-keyframes\inside.txt` to have it try again.

The icon in both toolbars puts Fusion's Spline view in the place of Keyframes+ and back. If keys or rows are
selected, only their splines are ticked in the Spline view. While both views are open there is no icon. Settings > Shortcuts has a shortcut for it
(none by default). In versions of Resolve where it isn't possible, neither is shown; `view-switch.log` and `worker.log` in
`%LOCALAPPDATA%\vizion1y-keyframes` say why.

Shortcuts can be changed in Settings. They are stored in `%APPDATA%\vizion1y-keyframes\shortcuts.json`: copy that
file to share your shortcuts, or replace it with someone else's. The panel picks up the new file while it runs.

Other tools can read which keys are selected, see [docs/selection-file.md](docs/selection-file.md).

Report bugs in [Issues](../../issues) and attach the logs.

## Building

See [BUILDING.md](BUILDING.md).

## Licence

MIT. Includes koffi (MIT) and Open Sans (SIL OFL 1.1). Not affiliated with Blackmagic Design.
