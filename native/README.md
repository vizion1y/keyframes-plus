# The panel drawn by Fusion itself

The docked panel has no window of its own here. Fusion's own interface (Qt) draws the rows, keys, bars, ruler and playhead,
as a widget inside the Keyframes view. The view and the panel are resized in the same step, because they are the same window.

## How it works

1. **Drawing.** `plugin/js/draw.js` is nearly unchanged and still draws on a "canvas". `plugin/js/native.js` puts a recorder in the
   canvas' place: it writes every drawing step into a list of numbers. There are two lists, the scene (everything that moves
   with the view) and what lies over it (playhead, scrollbars, selection box). A list is only sent when it changed. The scene
   is recorded a bit wider and higher than the view, so a view that grows has something to show at once.
2. **Header, bottom bar, fields, messages** stay a web page in an invisible window. Electron hands over its picture whenever
   it changes, and `plugin/js/nativepage.js` says which parts of the picture belong where. Bars are drawn out while the view
   is resized. Drop-down lists open as the panel's own menu, sliders have their own code there. Tips are Qt's: the DLL asks the page
   what lies where the mouse rests, and shows the answer the way Fusion shows its own.
3. **Transport.** The lists go through shared memory (six places of 4 MB) from the panel's process to Resolve, with one
   message per list. The DLL copies the list, answers, and the page draws the next one when the last one is on the screen.
4. **In Resolve.** `plugin/kfview.dll` is a child widget of Fusion's MultiView that lies over Fusion's own Keyframes view. It
   plays the lists with QPainter and sends mouse and keys to the panel's process. The scene is kept as a picture, and only the
   parts that a new list changes are drawn again. A table says which keys are the panel's, which are nobody's and which stay
   Resolve's.
5. **The panel's process** (`plugin/main.js`, `plugin/nativeview.js`) feeds mouse and keys into the invisible page, so all of
   the panel's code runs as before. Moves of the mouse over rows and keys count before the page's next picture is due
   (`pointerrawupdate` in `plugin/js/input.js`).

   Undocked is the same view: Fusion's own `SetViewPoppedOut` moves it, with the panel in it, into a floating window of
   Fusion's (`settle()` in `view.c`). For the page that is only another size, so nothing starts anew. The view stays on:
   Resolve's button opens and closes that window. Every comp has its own view, so each is undocked when it first comes up.
   The DLL puts the window where the last one was, and moves and resizes it at the panel's title and edges (`pull()`). Only
   without a connection to Resolve, or when the DLL can't be used, the panel is an ordinary window, and then the page
   reloads. The places in Fusion's objects that this relies on were read in Resolve 21.1.1. If they differ, the panel stays
   docked and says so.
6. **The worker** (`plugin/kfworker.py`) loads the DLL with a short Lua job on Resolve's interface thread. Reading and
   writing keys is unchanged.

Two things Fusion does that the DLL has to live with:

- `comp:Paste` goes to the view that has the keyboard, and Fusion gives the keyboard to its own part of the view at once when
  the view gets it. So for edits that paste (key types of a path, deleting a point) the DLL lends the keyboard to its own
  widget for a moment (`lend()` in `view.c`).
- Once the older versions have run in a Resolve session, the view has a Windows handle for the rest of the session, and
  Windows then paints it over everything Qt draws. `above()` in `view.c` gives our widget a handle too in that case, and only
  ours: Qt would otherwise make every widget around it a window of Windows'.

## If something goes wrong

- Every entry into the DLL is guarded. After an error it switches itself off, Fusion's own view shows again, and
  `%TEMP%\vizion1y_kf_view_error.txt` says where it was.
- The DLL checks once a second whether the panel's process still lives, and takes itself out of the way if not.
- A mark file is written while the DLL is being put in. If two Resolves in a row end at that moment, the next start leaves it out.
- If a function of Qt is missing or the view isn't what it should be, the panel is a floating window and its status line says
  why (`giveUp` in `plugin/main.js`).

## What is tied to Windows

| Part | Tied to Windows? |
| --- | --- |
| `draw.c` (plays the lists) | No. Qt only, it reaches everything through the table in `qt.h` |
| `view.c` (the widget) | Nearly not. About 18 of its lines rely on Windows: the places in Qt's table of virtual functions, key numbers and the messages to the panel |
| `qt.h` | The names of Qt's functions are the ones of Microsoft's compiler, and some struct layouts are too. Another system needs its own list |
| `win.c`, `win.h`, `build.sh` | Yes: finding Qt, shared memory, messages, catching errors |
| `plugin/nativeview.js`, parts of `plugin/main.js` | Yes: shared memory and messages from the panel's side |
| The part of `plugin/kfworker.py` that loads the DLL | Yes |
| `plugin/js/native.js`, `plugin/js/nativepage.js` | No |

Of the roughly 1,600 lines of code this version adds, about 220 are Windows only and about 130 more depend on names and
layouts of the Windows build of Qt. A version for another system would need much more than these lines: finding the view,
the window for undocking, the worker's start, the key passing and the installer are Windows only in every version so far.

## Choices, and what was left out

- **Lists instead of pictures of the whole panel.** A picture of the track is several MB per step and arrives after the view
  has moved. A list is a few KB, and Resolve can play it again at another size without asking.
- **Keeping the page instead of rewriting the panel in C or Lua.** All functions stay the same code. A rewrite would be about
  5,000 lines of interface code.
- **Texts are laid out once.** Qt needs ten times as long to lay a text out as to draw it. Keeping the layout halved the time
  per picture (5.5 ms to 3.1 ms with 399 tools).
- **Only what changed is painted, but never cut out.** `changed()` in `view.c` gives every tile of 32 x 8 pixels a number made
  of the steps that draw in it, and compares it with the last list's. `play()` then draws the steps that reach a changed tile in
  full on a spare sheet, and the changed parts are copied from there. Clipping Qt to them would be simpler, but lines and
  shapes cut off there come out a shade different, and the parts wouldn't fit together. More than half changed, another size or
  a display scale that isn't whole (150 %): everything is drawn. The sheets take as much memory as the view and the scene once more.
- **Fusion's own widgets are left alone.** The DLL covers them and never moves, resizes or deletes them.
- **A list per change, not a drawing thread.** Qt widgets can only be painted on Resolve's interface thread. So when Resolve
  is busy (a slow edit, a render), the panel stands still with it, as Fusion's own views do.

## Known limits

- No input methods (Chinese, Japanese) and no dead keys (´ then e) in text fields. Names in Fusion can't have those letters
  anyway. Not tested: `^` as a dead key in an expression.
- Tab moves between fields only while one of them has the keyboard.
- Windows' scaling (tested at 100 % and 150 %) doesn't matter: Resolve draws its interface in the same size either way. With a
  display scale of its own in Resolve (Preferences), menus of the panel can open in the wrong place.
- Tips inside menus and the settings are still the web page's.
- The undocked panel is always above Resolve's main window and goes away with it when Resolve is minimized or shows another page.
- Drop-down lists look like the panel's menu, not like Windows' lists.
- The view's painting depends on Qt 5.15 as Resolve 21.1 brings it. With another Qt the panel can only float.

## Building

`native/build.sh` builds `plugin/kfview.dll`. It needs clang and lld, no Windows SDK and no Qt.
