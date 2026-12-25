# Changelog

## 1.0.3 (unreleased)

- Keyframes+ now starts and closes together with Resolve. It uses a Fusion startup script (`.scriptlib`) instead of a Windows startup shortcut, so nothing runs in the background while Resolve is closed. "Start with Resolve" in Settings replaces "Start with Windows" and keeps your current choice; updating removes the old shortcut
- The Keyframes button above the Fusion page now reads "Keyframes+" (in an English Resolve)
- Opening the Keyframes view shows the panel right away, without Fusion's own view showing first
- Timeline bars snap to the comp's first and last frame
- Press N while dragging to flip snapping for that drag only
- Undo and redo now include trims, also with Ctrl+Z in Resolve
- Other tools can read which keys are selected in the panel, and the keys stay selected when such a tool edits them
- Fixed: a trim made as the last change could be missing after saving and reopening the project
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
