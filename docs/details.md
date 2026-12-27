# Keyframes+ in detail

What the [front page](../README.md) leaves out.

## More features

- Make keys smooth, flat, linear or hold. Each type has its own icon
- Add a key by double-clicking in a control's row
- Snap bars to the playhead and to the comp's first and last frame
- Hide tools and controls you don't need
- Undock Keyframes+ into a window, see [Undocking](#undocking)

## Starting and closing

With **Start with Resolve** in the settings, Keyframes+ starts together with Resolve and shows as soon as you open the
Keyframes view on the Fusion page. The installer turns this on unless you leave it out. Without it, open Keyframes+ with
Workspace > Scripts > Keyframes+.

**Close panel** in the ••• menu brings Fusion's own Keyframes view back. It stays until you open Keyframes+ from the
Workspace menu, or until the next start of Resolve if Keyframes+ starts together with it. Keyframes+ closes when Resolve
closes.

Once Keyframes+ has started, the Keyframes button above the Fusion page reads "Keyframes+" until Resolve closes, also
after **Close panel**. In a Resolve that isn't set to English the button keeps its name.

## Undocking

The undock button left of the ••• menu works like the one of Fusion's own views. Keyframes+ moves into a window, and
Resolve's Keyframes button opens and closes that window. It keeps its place and stays undocked until you
press the dock button, which is in the same spot.

## Rows and nodes

Selecting rows or keys adds their nodes to the selection in the Node Editor, so a Spline view that shows only selected tools
shows them too. Click an empty spot between the keys to deselect the rows and keys, and their nodes leave the selection
again. Nodes you selected in Fusion yourself stay selected, and the active node stays the same. If you click the name of a
node that is already selected, it becomes the active one, so the Inspector shows it. To select only a row's node, right-click
the row and choose **Select tool in Fusion**.

## The Spline view

The Spline icon in the toolbar puts Fusion's Spline view in the place of Keyframes+. An icon in the Spline view's toolbar
brings Keyframes+ back. If keys or rows are selected, only their curves are switched on in the Spline view. If one of the two views is
undocked, it opens and closes in its own window. While both are open there is no icon.

You can set a shortcut for switching in the settings, there is none by default. The icon is made for Resolve 21.1. In a
version where switching doesn't work, neither the icon nor the shortcut is there.

## Trims and undo

You undo a trim with Fusion's undo, like all other edits. It also works while Keyframes+ is closed.

Versions up to 1.0.5 did this with spaces in a trimmed tool's End Render Script. Because of them Fusion's Console could show
"Script execution blocked by preferences" when the tool was rendered. Keyframes+ now removes these spaces when it opens a
comp. A script of your own there stays as it is.

## Files

| File | What it is |
| :-- | :-- |
| `%APPDATA%\vizion1y-keyframes` | The folder with the settings |
| `%APPDATA%\vizion1y-keyframes\shortcuts.json` | Your shortcuts. Copy the file to share them, or replace it with someone else's. Keyframes+ takes over the new file while it runs |
| `%APPDATA%\vizion1y-keyframes\inside.log` | Log: why Keyframes+ can't be shown inside Fusion. Only there if that happened |
| `%LOCALAPPDATA%\vizion1y-keyframes` | The folder with the other logs and a copy of the DLL, which is what Resolve loads |
| `%LOCALAPPDATA%\vizion1y-keyframes\inside.txt` | Notes that the DLL is being loaded, and is deleted right after. If Resolve crashes meanwhile, the file stays, and Keyframes+ leaves the DLL out while it is there. An update of Resolve or a new DLL makes it try again |
| `%LOCALAPPDATA%\vizion1y-keyframes\worker.log` | Log: the connection to Resolve |
| `%LOCALAPPDATA%\vizion1y-keyframes\view-switch.log` | Log: switching to the Spline view |
| `%TEMP%\vizion1y_kf_view_error.txt` | Log: errors in the DLL. Only there if one happened |

To open one of these, paste its path into the address bar of the Windows Explorer.

Other programs can read which keys are selected, see [selection-file.md](selection-file.md).
