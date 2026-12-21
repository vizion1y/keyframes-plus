# Changelog

## 1.0.2 (2026-12-21)

- Number boxes (Time / Value, T and V Offset, Ease In / Out, the key box and the stagger box) can be dragged left / right to change the value live, one undo step per drag. Each control drags at its own speed, taken from its slider range in Fusion (Angle, Size, Center, Blend, Width ...); Shift drags faster, Ctrl finer, Escape puts it back
- Add key at playhead (Shift+K): keys the selected controls, or the animated controls of a selected tool, at the playhead; also in the name column's right-click menu
- Double-click a control's track where there is no key to add a key on that frame for that control only
- A click selects a key only on its drawn shape (plus 1 px), so a box select can start right next to a key
- Shortcuts are kept in their own file, `shortcuts.json` in the settings folder (`%APPDATA%\vizion1y-keyframes`). Edit it or replace it with someone else's; the panel picks up the change while it runs. Shortcuts set in Settings are written there
- Path modifiers show one row. Keys locked to the path's points (where the position was keyed; Fusion keeps one curve key per point and takes its value from the path) are drawn in their key shape with a small solid lock on the top right and can be moved, eased, given a key type and deleted, but not given a value. Free Displacement keys are drawn as usual. A path's only point shows as Linear
- A key without the Linear flag whose handles lie on the straight line to its neighbours now shows as Linear, as Fusion draws it (the first point of a Path is such a key)
- Moving a key keeps its neighbours' handles where Fusion keeps them (each handle keeps its share of the gap); a path's first handle no longer stays behind. Flattening or smoothing several path keys at once, one of them Linear, no longer leaves one key unchanged
- Deleting a path point works when its Displacement curve also drives another control: that control follows the new curve
- Undo / redo of a path point delete can leave unused copies of the path's Displacement curve in the comp. The panel removes them once per comp when it opens (curves named like a path's Displacement curve that drive nothing), without an undo entry; undo and redo keep working
- Fixed: dragging a key on a path broke the path (its points collapsed) in a way Ctrl+Z could not undo. Path keys now move, ease, change value, get deleted, replace a Displacement key they land on and take any key type (Linear and Step on Position keys too), each in one clean undo step. Deleting a Position key also removes its point from the path. Position keys can't take a value or a pasted key, and no key can replace one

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
