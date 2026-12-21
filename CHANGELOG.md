# Changelog

## 1.0.2 (2026-12-21)

- Number boxes (Time / Value, T and V Offset, Ease In / Out, the key box and the stagger box) can be dragged left / right to change the value live, one undo step per drag. Each control drags at its own speed, taken from its slider range in Fusion (Angle, Size, Center, Blend, Width ...); Shift drags faster, Ctrl finer, Escape puts it back
- Add key at playhead (Shift+K): keys the selected controls, or the animated controls of a selected tool, at the playhead; also in the name column's right-click menu
- Double-click a control's track where there is no key to add a key on that frame for that control only
- A click selects a key only on its drawn shape (plus 1 px), so a box select can start right next to a key
- Shortcuts are kept in their own file, `shortcuts.json` in the settings folder (`%APPDATA%\vizion1y-keyframes`). Edit it or replace it with someone else's; the panel picks up the change while it runs. Shortcuts set in Settings are written there
- Path modifiers: keys locked to the path's points (where the position was keyed) show a small lock and can be moved, eased, given a key type and deleted; deleting one also removes its point from the path. They can't take a value, as in Fusion. Free Displacement keys work as usual
- Fixed: dragging a key on a path could collapse the path's points in a way Ctrl+Z could not undo. Every path key edit is now one clean undo step
- A key whose handles lie on the straight line to its neighbours shows as Linear, as Fusion draws it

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
