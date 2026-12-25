# The key selection, for other tools

While the panel runs, it keeps the selected keys in `%APPDATA%\vizion1y-keyframes\selection.json` (UTF-8 JSON). The file is
replaced as a whole each time the selection changes, so a reader never sees half of it.

```json
{
  "format": 1,
  "pid": 21564,
  "written": 1798158529219,
  "comp": { "clip": "446b630e-dee4-438e-b380-ed1841cfbe5e", "name": "" },
  "visible": true,
  "curves": [
    { "curve": "Transform1Size", "tool": "Transform1", "input": "Size", "keys": [30, 60], "positionKeys": [] },
    { "curve": "Path1Displacement", "tool": "Path1", "input": "Displacement", "keys": [20, 40], "positionKeys": [40] }
  ]
}
```

- `format`: goes up only if a field changes its meaning. New fields can appear without that.
- `pid`: the panel's process. The file is removed when the panel quits and when it starts; after a crash it stays, and no
  process with this id runs.
- `written`: when the selection last changed (ms since 1970). An old time does not mean the file is out of date.
- `comp`: `clip` is `GetUniqueId()` of the timeline's current video item, or `null`. `name` is the comp's `COMPS_FileName` or
  `COMPS_Name`, usually empty in Resolve. The whole field is `null` when no comp is open.
- `visible`: whether the panel is on screen. The selection is kept while it is not.
- `curves`: one entry per curve with selected keys, empty when nothing is selected.
  - `curve`: the curve's real name in Fusion. `tool` and `input`: the input it drives. For a path that is the Path modifier
    and its `Displacement`.
  - `keys`: the times of all selected keys, in order.
  - `positionKeys`: those of `keys` that belong to a point of a path (`LockedY` in Fusion).

Before using an entry, check that the clip is the current one, that the curve exists and that it has keys at these times. The
file is written about 50 ms after a change, and not during a drag. When something outside the panel replaces a curve or changes
keys, the panel notices up to a second or two later; until then, `tool` and `input` still lead to the new curve.

The selection stays when a tool replaces a curve by a copy under a new name, if the copy drives the same input, and for keys
whose time does not change. With "Show only selected" on, keys of tools that are not selected in Fusion are dropped, so
don't change Fusion's tool selection.
