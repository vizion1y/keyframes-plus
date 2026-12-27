<p align="center">
  <a href="../../releases/latest"><img src="docs/masthead.png" width="900" alt="Keyframes+, a free keyframes editor for Fusion in DaVinci Resolve Studio. Download for Windows. For Resolve Studio on Windows 10 and 11"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/panel.png">
    <img src="docs/demo.webp" width="900" alt="The Fusion page in DaVinci Resolve: four colour cards open like a fan, all at once. The view moves in to Keyframes+ in the Keyframes view. It lists the animated controls, their keys are stretched in time and eased with sliders, the Spline view opens in its place and closes again. Timeline mode adds the bars, all four are trimmed together and staggered by 8 frames, and four skins are shown. The view moves back out and the cards come in one after another">
  </picture>
</p>

Keyframes+ replaces the Keyframes view on the Fusion page. Every animated control has its own row, with keys large enough to
grab and a faint curve between them. Draw a box around some keys, then move them, stretch them in time or type in new
values.

What it improves over Fusion's own view:

- **[Keys and trim bars are kept apart.](#keys-without-the-bars)** You see just the keys, and [Timeline mode](#timeline-mode) adds the bars with one
  click.
- **[Easing](#easing) with two sliders**, for all selected keys at once and without going to the Spline view.
- **[Staggering](#staggering).** Several tools start one after another, a set number of frames apart.
- **[Search](#search-and-filters).** Find a tool or control by its name, even inside folded tools.
- **[A button to the Spline view](#spline-view) and back.** Your selection goes with it, so you see only the curves of the
  keys you selected.
- **[Seven skins](#skins)** and an accent colour. By default it looks like a part of Resolve.

Your keyframes stay ordinary Fusion keyframes: a comp opens and plays the same on a computer without Keyframes+, and you undo
your edits with Fusion's undo. The spreadsheet, sorting and custom filters of Fusion's own view are not part of Keyframes+.
For those you can [go back](#go-back-update-uninstall) at any time.

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#before-you-install">Before you install</a> ·
  <a href="#install">Install</a> ·
  <a href="#help">Help</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="../../issues">Report a bug</a>
</p>

## Features

### Keys without the bars

The same four tools with the same keys, first in Fusion's own view:

<p>
<img src="docs/native-view.png" alt="Fusion's own Keyframes view: every tool has a wide coloured trim bar, and the keys and curves of its controls lie between the bars">
</p>

And in Keyframes+:

<p>
<img src="docs/keys-only.png" alt="Keyframes+ with the same tools: no bars, each control has its own row with its keys and a faint curve">
</p>

### Easing

Change how a movement starts and lands: draw a box around its keys to select them, click the ease icon at the lower left
and drag the two sliders. The higher **Ease In**, the more gently it lands. The higher **Ease Out**, the more gently it
starts. The curves in the rows change as you drag.

<p>
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/ease.png">
  <img src="docs/ease.webp" alt="Four cards beside the panel open like a fan. Their keys are selected, Ease In is raised and Ease Out lowered, the curves in the rows bend, and the cards now start fast and land softly">
</picture>
</p>

### Time stretch

Make a movement faster or slower: select its keys, click the icon left of the ease icon and drag one of the two handles. The
keys move closer together or further apart.

<p>
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/stretch.png">
  <img src="docs/stretch.webp" alt="The cards open slowly. All keys are selected, the right handle of time stretch is dragged to the left, and the cards open in less than half the time">
</picture>
</p>

You can also reverse selected keys, change their frame and value by typing or dragging, and copy keys from one tool to
another.

### Timeline mode

Press <kbd>Shift</kbd> + <kbd>T</kbd> or click the Timeline icon, and every tool shows as a bar in its Fusion colour. Drag a
bar to move it, or one of its ends to trim it. With several tools selected, all of them follow. Switch the mode off and only
the keys are left.

<p>
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/trim.png">
  <img src="docs/trim.webp" alt="Timeline mode: Sand and Coral are selected and the start of one bar is dragged to the right. Both bars are trimmed, and the two cards appear later">
</picture>
</p>

You can also trim to the playhead with a [shortcut](#help). A group or macro moves together with the tools inside. You undo
trims like all other edits, also while Keyframes+ is closed.

### Staggering

In Timeline mode, select tools in the order they should start. Right-click one of them, choose **Stagger selected tools…**
and enter a number of frames. Each tool then starts that many frames after the one before, together with its keys. Tools you
selected together with <kbd>Shift</kbd> go from the one you clicked first to the last one, also upwards.

To stagger single controls, for example Size and Angle, select their rows instead. Only their keys move, the bars stay.
This works in Keyframes mode too.

<p>
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/stagger.png">
  <img src="docs/stagger.webp" alt="A right-click on four selected tools opens the menu, 8 is entered as the number of frames, and the cards come in one after another">
</picture>
</p>

### Search and filters

- **By name:** type a part of it in the search field. Only the matching tools and controls are shown, even inside folded tools
- **Only what is animated:** press <kbd>U</kbd>
- **Only the tools selected in Fusion:** choose **Show only selected tools** in the ••• menu

<p>
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/search.png">
  <img src="docs/search.webp" alt="Angle is typed into the search field, and the list shows the Angle control of every tool, even of the folded ones">
</picture>
</p>

### Spline view

Click the Spline icon in the toolbar, and Fusion's Spline view opens in the same place. An icon in the same spot there
brings you back. If keys or rows are selected, only their curves are switched on.

<p>
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/spline.png">
  <img src="docs/spline.webp" alt="Two rows are selected in Keyframes+, the Angle of Night and of Coral. A click on the Spline icon opens Fusion's Spline view with only these two curves, a second click brings Keyframes+ back">
</picture>
</p>

### More

Resolve's markers show in the ruler, and you can edit expressions in their row. [More features](docs/details.md#more-features)
are on the details page.

## Skins

Keyframes+ looks like Resolve by default. In the settings you can choose one of six other skins and an accent colour. Scroll
sideways to see all seven.

<!-- the wide spaces beside the names keep the pictures from shrinking, so that the table scrolls -->
<table>
  <tr>
    <td nowrap align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/skins/native.png"><img src="docs/skins/native.webp" width="660" alt="Native: grey like Resolve, with a red playhead"></picture><br>&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;Native&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;</td>
    <td nowrap align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/skins/deck.png"><img src="docs/skins/deck.webp" width="660" alt="Deck: buttons like keycaps and a playhead with the frame number"></picture><br>&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;Deck&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;</td>
    <td nowrap align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/skins/studio.png"><img src="docs/skins/studio.webp" width="660" alt="Studio: thin round icons and bold tool names"></picture><br>&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;Studio&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;</td>
    <td nowrap align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/skins/tiles.png"><img src="docs/skins/tiles.webp" width="660" alt="Tiles: a tile in the colour of its node before each tool, and bars with coloured edges"></picture><br>&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;Tiles&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;</td>
    <td nowrap align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/skins/graph.png"><img src="docs/skins/graph.webp" width="660" alt="Graph: teal, with higher rows and thin bars"></picture><br>&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;Graph&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;</td>
    <td nowrap align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/skins/spotlight.png"><img src="docs/skins/spotlight.webp" width="660" alt="Spotlight: everything dimmed except the active tool"></picture><br>&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;Spotlight&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;</td>
    <td nowrap align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/skins/neon.png"><img src="docs/skins/neon.webp" width="660" alt="Neon: dark violet with a glowing pink playhead and glowing bars"></picture><br>&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;Neon&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;</td>
  </tr>
</table>

## Before you install

- **It is new.** The first version came out in December 2026. Save your project before you try it, and please
  [report](../../issues) what goes wrong.
- **It loads a DLL into Resolve**, and a few small scripts, to show itself inside the Keyframes view. They are only loaded
  while Resolve runs, and no file of Resolve is changed. Should Resolve ever crash while it loads the DLL, Keyframes+ leaves
  the DLL out from the next start on and opens in its own window ([more](#help)).
- **It uses Resolve's scripting** to read and write your keys. That is why step 2 below sets a preference to **Local**, which
  allows it for programs on your own computer.
- **It starts together with Resolve.** You can turn that off in the installer or the settings.
- **Once a day it asks GitHub if there is a new version.** It sends nothing from Resolve or your projects.

You can read the whole source in this repository. The part for the DLL is in [native/](native/).

## Install

You need **DaVinci Resolve Studio** on **Windows 10 or 11**, not macOS or Linux. Made and tested with Resolve 21.1. Older
versions of Studio have not been tried, but may work.

1. Run the installer from [Releases](../../releases/latest). It is not signed, so Windows can
   show "Windows protected your PC". Then choose **More info** and **Run anyway**. It doesn't need administrator rights.
2. In Resolve, set Preferences > System > General > **External scripting using** to **Local**. Then restart Resolve.
3. Open the Keyframes view on the Fusion page. Keyframes+ is in its place.

<details>
<summary><b>Older versions of Studio need Python</b></summary>
<br>

Resolve 21.1 brings its own Python, older versions don't. Install [Python 3](https://www.python.org/downloads/windows/)
first. If Keyframes+ can't show itself in the Keyframes view there, it opens in its own window.

</details>

<details>
<summary><b>Install without the installer</b></summary>
<br>

Close Resolve and extract the release zip into `C:\ProgramData\Blackmagic Design\DaVinci Resolve\`, replacing the files of an
older Keyframes+. Then do step 2 and open Keyframes+ with Workspace > Scripts > Keyframes+. To have it open by itself from then on, turn on
**Start with Resolve** in its settings.

</details>

### Go back, update, uninstall

- **Go back to Fusion's own view:** choose **Close panel** in the ••• menu. To keep it that way after a restart of Resolve,
  first turn off **Start with Resolve** in the settings
- **Open Keyframes+ yourself:** Workspace > Scripts > Keyframes+
- **Update:** run the new installer
- **Uninstall:** Windows Settings > Apps > **Keyframes+ for DaVinci Resolve**

## Help

<details>
<summary><b>Shortcuts</b></summary>
<br>

| Key | Action |
| :-- | :-- |
| <kbd>Shift</kbd> + <kbd>K</kbd> | Add a key at the playhead, in the selected rows |
| <kbd>[</kbd> <kbd>]</kbd> | Previous, next key |
| <kbd>Shift</kbd> + <kbd>S</kbd> <kbd>F</kbd> <kbd>L</kbd> <kbd>H</kbd> | Smooth, flat, linear, hold |
| <kbd>Ctrl</kbd> + <kbd>T</kbd> | Ease sliders |
| <kbd>T</kbd> | Time stretch |
| <kbd>V</kbd> | Reverse keys |
| <kbd>Alt</kbd> + <kbd>Y</kbd> | Select all keys after the playhead |
| <kbd>N</kbd> | Snapping |
| <kbd>Shift</kbd> + <kbd>T</kbd> | Timeline mode |
| <kbd>Shift</kbd> + <kbd>[</kbd> <kbd>]</kbd> | Trim the start, end of selected bars to the playhead (Timeline mode) |
| <kbd>U</kbd> | Animated controls only |
| <kbd>F</kbd> | Fit the comp's range |
| <kbd>Z</kbd> | Zoom to the selection |
| <kbd>J</kbd> <kbd>K</kbd> <kbd>L</kbd> | Play backwards, stop, play |
| <kbd>Home</kbd> <kbd>End</kbd> | Go to start, end |

You can change these in the settings, where you also find the rest.

</details>

<details>
<summary><b>If something goes wrong</b></summary>
<br>

| What you see | What to do |
| :-- | :-- |
| "Resolve doesn't allow scripts yet" | Do step 2 under [Install](#install) |
| A message about Python, such as "Python not found" or "spawn py" | Keyframes+ doesn't find Python. Resolve Studio 21.1 and later bring their own, so install Resolve again. With an older version, install [Python 3](https://www.python.org/downloads/windows/) |
| "No Fusion comp open" | Open a clip or composition on the Fusion page |
| Fusion's own Keyframes view instead of Keyframes+ | Choose Workspace > Scripts > Keyframes+ |
| A tool or control is missing | Clear the search. In the ••• menu, turn off **Show only selected tools** and **Animated controls only**, and turn on **Show hidden**. For controls without keys, also turn on **Show non-animated controls** |
| Keyframes+ is in a window of its own, and you didn't undock it | You can keep working there. The text beside its title says why it isn't in the Keyframes view |
| That text says "Resolve crashed last time" | Resolve crashed while the DLL was being loaded. Keyframes+ now leaves the DLL out, so that this can't happen at every start. It tries again after an update of Resolve, or one of Keyframes+ that brings a new DLL. To try again now, delete the file `%LOCALAPPDATA%\vizion1y-keyframes\inside.txt` and restart Resolve |
| No icon for the Spline view | It is made for Resolve 21.1, and it hides while both views are open |

</details>

For anything else, open an [issue](../../issues) and attach the [log files](docs/details.md#files).

[Keyframes+ in detail](docs/details.md) explains how it starts, undocks and switches to the Spline view, and where its
settings and logs are.

---

[BUILDING.md](BUILDING.md) describes how to build the installer. Keyframes+ is under the [MIT licence](LICENSE) and
includes koffi (MIT) and Open Sans (SIL OFL 1.1). Not affiliated with Blackmagic Design.

<p align="center"><sub>by vizion1y - coded with Claude</sub></p>
