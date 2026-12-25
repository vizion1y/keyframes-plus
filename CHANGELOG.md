# Changelog

## Next

- The "+" of the Keyframes+ button above the Fusion page is now a small raised plus in the panel's accent color (red without one). If it can't be drawn, the plain "+" stays

## 1.0.4 (2026-12-25)

- Keyframes+ now sits inside Fusion's Keyframes view instead of lying on top of it. It opens, closes, moves and changes its size together with the Fusion page
- Dragging a splitter or resizing Resolve's window: the panel keeps up instead of trailing behind
- If the panel can't be put inside the view, for example in another version of Resolve, it lies on top of it as in 1.0.3
- Markers on the comp's clip show in the panel too, not only the timeline's
- If the panel crashes or stops responding, it is started again by itself and Resolve goes on working
- Escape also closes right-click menus
- Fixed: undo after dragging or time stretching keys didn't always bring back the exact easing
- Fixed: the panel could crash when switching between windows

## 1.0.3 (2026-12-25)

- Keyframes+ now starts and closes together with Resolve. It uses a Fusion startup script (`.scriptlib`) instead of a Windows startup shortcut, so nothing runs in the background while Resolve is closed. "Start with Resolve" in Settings replaces "Start with Windows" and keeps your current choice; updating removes the old shortcut
- The panel is now called "Keyframes+" in its own header too, and so is the button above the Fusion page (in an English Resolve)
- Opening the Keyframes view shows the panel right away, without Fusion's own view showing first
- The panel uses less CPU while Resolve and the panel are not in use, and big comps are read in small steps
- Groups and macros open with an arrow to show the tools inside, with or without keyframes
- Moving or trimming the Timeline bar of a group or macro also moves or trims the tools inside; each of them can still be trimmed by itself
- Reset trim is in every right-click menu; on a group or macro it resets everything inside
- Timeline bars snap to the comp's first and last frame
- Press N while dragging to flip snapping for that drag only
- Undo and redo now include trims, also with Ctrl+Z in Resolve
- Other tools can read which keys are selected in the panel, and the keys stay selected when such a tool edits them
- Fixed: a trim made as the last change could be missing after saving and reopening the project
- Fixed: the first change after an undo and redo could be ignored
- Fixed: Timeline bars of macros and groups could be missing
- Fixed: a Timeline bar trimmed on one side only got longer when moved
- Fixed: Timeline bars of textures and 3D tools could keep their old length after a trim
- Fixed: Resolve could crash when a script switched to another project while the panel was running
- Fixed: Resolve could drop behind other open windows when the panel started
- Fixed: the window that explains how to allow scripts in Resolve could not be moved or closed

## 1.0.2 (2026-12-21)

- Drag number boxes left / right to change them (Time, Value, offsets, ease, key box). Each control drags at a speed that fits its range; Shift faster, Ctrl finer
- Add key at playhead on the selected controls: Shift+K
- Double-click a control's track to add a key on that frame
- Keys are only selected when you click on them, so box selects can start right next to them
- Shortcuts live in `%APPDATA%\vizion1y-keyframes\shortcuts.json`, easy to edit or share
- Path keys: points show a small lock and can be moved, eased, retyped and deleted
- Fixed: dragging a key on a path could break the path beyond undo
- Keys that Fusion draws as Linear now show as Linear

## 1.0.1 (2026-12-20)

- Settings shows the version and can check for updates; a daily check puts a small red dot on the gear when a newer version is out
- Keyframes mode lists every tool of the comp, like Fusion's own Keyframes view
- Opening Resolve no longer brings up the panel over the Project Manager, and it no longer appears twice at startup
- Ctrl+Space, Shift+Space and Ctrl+Shift+Space go to Resolve (Fusion's Select Tool and Select Action)
- Timeline bars of tools without an end (for example shapes) stop at the render range
- Row hover highlight clears when the mouse leaves the panel
- Close panel (in the ••• menu) keeps the panel closed until it is opened again from Workspace > Workflow Integrations or Resolve is restarted
- Closing Resolve no longer pops up the panel with the External scripting hint (background mode)

## 1.0.0 (2026-12-20)

First release.

- Keyframes panel for the Fusion page, docked over Fusion's Keyframes view or floating
- Keyframes and Timeline modes, filters, search, animated controls only (U), hide and unhide
- Key editing: drag, copy and paste, reverse, time stretch, ease sliders, key types
- Expressions and Resolve markers in the track
- Resolve shortcuts: J/K/L, Home/End, [ and ]
- Skins (Native, Deck, Studio, Tiles, Graph, Spotlight, Neon) and an accent colour
- Background mode: opens automatically when Resolve starts
- Installer without admin rights, with uninstall
