# Building Keyframes+

`plugin/` contains the Workflow Integration: an Electron UI and a Python worker (`kfworker.py`) for Fusion access.
Building the installer requires Resolve Studio and [Inno Setup 7](https://jrsoftware.org/isinfo.php):

```bat
cd packaging
"C:\Program Files\Blackmagic Design\DaVinci Resolve\ResolvePython\ResolvePython.exe" build.py ..\plugin out
"%LOCALAPPDATA%\Programs\Inno Setup 7\ISCC.exe" installer.iss
```

Output: `packaging/out/`.
