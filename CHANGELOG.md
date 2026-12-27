# Changelog

## 1.1 (2026-12-27)

**What changes for you when you update**

- Keyframes+ is no longer a Workflow Integration. Open it with Workspace > Scripts > Keyframes+. After updating, restart Resolve once to see it there
- For a manual install, extract the zip into `C:\ProgramData\Blackmagic Design\DaVinci Resolve\`

**Part of Fusion's view**

- Fusion now draws the docked panel itself, as a part of its Keyframes view. The panel stays exactly in place while you drag the view's edges, dragged keys follow the mouse more closely, and playback takes less CPU
- Undocking works like Fusion's own: at once, with selection, search and open rows as they were. Resolve's button for the Keyframes view opens and closes the undocked panel, and it stays undocked until you dock it
- The icon and shortcut for the Spline view work while the panel is undocked too
- The header shows Fusion's own icons and the menus look like Fusion's (Native skin). Tooltips are Fusion's in every skin
- After switching between Spline and Keyframes+, the opened view has the keyboard
- The plus on the Keyframes+ button is grey while the view is closed
- If Fusion can't draw the panel, it opens in its own window and says why in the title bar. It no longer lies on top of the view

**Keys and bars**

- Shift+[ and Shift+] trim the start or the end of the selected bars to the playhead, like on the Edit page. Also in a bar's right-click menu
- Alt+Y selects all keys after the playhead
- Position (Center) keys can be copied and pasted with their ease, also onto a tool that has none yet
- Stagger follows the order in which you selected the tools or rows. A range selected with Shift goes from the row you clicked first to the last one, also upwards
- Single controls can be staggered in Timeline mode too: select their rows, and only their keys move
- The scrollbar at the bottom covers the render range and a bit on each side, wherever the keys lie. The wheel and panning go further
- Keys are easier to hit. Dragging up or down from right beside a key still starts a box select
- Trims can be undone while Keyframes+ is closed too
- Time stretch is off after a restart, and the pointer shows where its lines can be dragged

**Rows and selection**

- The tools of the rows and keys you select join Fusion's selection, so a Spline view that shows only selected tools shows them. They leave it when you deselect the rows and keys. What you selected in Fusion yourself stays selected
- A click on the row of a tool that is already selected makes it the active one, so the Inspector shows it
- In Keyframes mode, a click on an empty spot between the keys now deselects the rows too, as it already did in Timeline mode
- Modifiers on text controls, such as Follower on Styled Text, show under their tool even without keys
- Search also finds the controls of modifiers
- The list of animated controls only (U) shows a path as one row, like the full list
- Settings > Shortcuts has two new entries, without a key by default: select the keys of the selected rows, and select the tool in Fusion

**Fixed**

- Fusion's Console showed "Script execution blocked by preferences" in red for tools that were trimmed in the panel. Tools trimmed with an earlier version are cleaned up when their comp opens
- Rows of a tool could swap places after an edit, for example Size and Angle after a time stretch
- Modifiers inside another modifier, and their keys, didn't show under the tool they drive
- Quick presses of the shortcut between Spline and Keyframes+ got lost
- After an undo or redo, a moved bar showed its old place for a moment
- A typed expression could take up to two seconds to show in its row

**Known limit**

- Text fields in the docked panel don't take dead keys (for example ^ on a German keyboard) or input methods for languages such as Japanese

## 1.0.5 (2026-12-27)

- A new icon in the toolbar switches to Fusion's Spline view, and one in the Spline view's toolbar switches back. The other view opens in the same place at the same size. The icons are hidden while both views are open (needs Resolve 21.1.1)
- If keys or rows are selected when you switch, only their splines are ticked in the Spline view; without a selection the ticks stay as they are
- One shortcut for switching in both directions can be set in Settings > Shortcuts (none by default)
- Shortcuts the panel doesn't use itself now reach Resolve and Fusion while the panel has the keyboard, for example 1 and 2 to load a node into a viewer. Keys that do something in Fusion's own Keyframes view are left out (needs Resolve 21.1.1)
- Resizing with the panel open is smoother, and the panel's edge moves together with Resolve's
- The "+" of the Keyframes+ button above the Fusion page is now a small raised plus in the panel's accent color, or red without one
- The panel shows more quietly that it has the keyboard: only the title gets a little brighter. If "Show focus indicators in the User Interface" is on in Resolve's preferences, the line under the header turns red as in Resolve's own views
- Quick nudges of keys (Alt + arrow keys) are one undo step, and a key they only pass stays
- Escape does one thing per press: it closes a menu or Settings first, then ends Time stretch, then clears the selected keys, then the selected rows
- An untrimmed bar can be dragged: it stays where it is and its keys move
- Ease works on a Linear key next to a key of another type: its handle gets longer or shorter along the straight line
- Fixed: paste put the keys back on the tool they came from after another tool was clicked. They now go to what was clicked last, and a short message says so if nothing there matches
- Fixed: bars couldn't be moved together while an untrimmed one was selected too
- Fixed: the start and end numbers were missing on the bars of opened tools
- Fixed: during a fast resize the panel's frame could stand still for up to a second while its content moved inside it
- Fixed: the panel could freeze for seconds during a resize while another program was reading Resolve's window through Windows' accessibility interface
- Fixed: the first click on a Resolve button did nothing while the panel had the keyboard
- Fixed: pressing Alt by itself in the panel, or letting it go after Alt + mouse wheel, could freeze the panel until a click or until it restarted
- Fixed: Resolve didn't get the keyboard back when the Keyframes view was closed while the panel had it
- Fixed: after opening a project, the panel could show frames 0 to 1000 instead of the comp's length
- Fixed: on a path made by a script, Linear (Shift+L) could move the keys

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
