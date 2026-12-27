# Building Keyframes+

`plugin/` contains the panel: an Electron UI and a Python worker (`kfworker.py`) for Fusion access.
`plugin/kfview.dll`, which draws the panel inside Fusion, is built from [native/](native/README.md) with `native/build.sh` (clang and lld).

Building the installer requires Resolve Studio and [Inno Setup 7](https://jrsoftware.org/isinfo.php):

```bat
cd packaging
"C:\Program Files\Blackmagic Design\DaVinci Resolve\ResolvePython\ResolvePython.exe" build.py ..\plugin out
"%LOCALAPPDATA%\Programs\Inno Setup 7\ISCC.exe" installer.iss
```

Output: `packaging/out/`.
