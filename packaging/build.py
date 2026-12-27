#!/usr/bin/env python3
"""Build the release folder, zip and installer defines for the Keyframes panel.

    python build.py <plugin folder> <output folder> [--draft]

Only files on the ALLOW list are shipped. Any other file found in the plugin folder stops the build (unless it is on
the IGNORE list), so dev and test files can never slip into a release. --draft allows the *_PENDING placeholders in
build.json for test builds.
"""
import sys, os, re, json, shutil, zipfile, fnmatch, py_compile, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))

ALLOW = [
    "package.json", "main.js", "nativeview.js", "kfview.dll", "preload.js", "ncfix.js", "index.html",
    "kfworker.py", "winwatch.py", "autostart.scriptlib", "viewswitch.js", "viewswitch.lua", "hotkeys.js", "fusionicons.js",
    "icons/spline.svg", "icons/spline-over.svg", "icons/keyframes.svg", "icons/keyframes-over.svg",
    "js/core.js", "js/draw.js", "js/fusion.js", "js/keys.js", "js/input.js", "js/bars.js", "js/tools.js",
    "js/controls.js", "js/extras.js", "js/menus.js", "js/popup.js", "js/skins.js", "js/native.js", "js/nativepage.js",
    "fonts/OpenSans-latin.woff2", "fonts/OpenSans-latin-ext.woff2", "fonts/OFL-OpenSans.txt",
    "node_modules/koffi/index.cjs", "node_modules/koffi/package.json", "node_modules/koffi/LICENSE.txt",
    "node_modules/koffi/src/koffi/index.cjs", "node_modules/koffi/src/koffi/src/static.cjs",
    "node_modules/koffi/src/koffi/src/trampolines.cjs",
    "node_modules/@koromix/koffi-win32-x64/index.js", "node_modules/@koromix/koffi-win32-x64/package.json",
    "node_modules/@koromix/koffi-win32-x64/win32_x64/koffi.node",
]
# files that may sit in a live plugin folder but are never shipped
IGNORE = ["__pycache__/*", "*/__pycache__/*", "*.pyc", "*.log", "*.tmp", "_*/*", "*.png",
          # left by an installed copy (the build writes its own LICENSE/README/notices)
          "unins*.exe", "unins*.dat", "LICENSE.txt", "README.txt", "THIRD-PARTY-NOTICES.txt", "keyframes.ico",
          "manifest.xml"]   # up to 1.0.5: it made Resolve list the panel under Workflow Integrations
# the script for Workspace > Scripts, and where the zip puts it and the plugin (seen from ...\Blackmagic Design\DaVinci Resolve)
MENU = "Keyframes+.lua"
ZIP_MENU, ZIP_PLUGIN = "Fusion/Scripts/Utility", "Support/Workflow Integration Plugins"
# text that must not appear in shipped JS
BANNED_JS = [r"--remote-debugging", r"\bdebugger\s*;", r"\bconsole\.log\s*\("]


def fail(msg):
    print("BUILD FAILED: " + msg)
    sys.exit(1)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    draft = "--draft" in sys.argv
    if len(args) != 2:
        fail(__doc__)
    src, out = (os.path.abspath(a) for a in args)
    cfg = json.load(open(os.path.join(HERE, "build.json"), encoding="utf-8"))
    for k, v in cfg.items():
        if isinstance(v, str) and v.endswith("_PENDING") and not draft:
            fail(f"build.json: {k} is still {v} (use --draft for a test build)")
    if not re.fullmatch(r"\d+\.\d+\.\d+", cfg["version"]):
        fail("version must be MAJOR.MINOR.PATCH")

    # 1. every file in the plugin folder must be allowed or ignored
    found = []
    for root, _dirs, files in os.walk(src):
        for f in files:
            rel = os.path.relpath(os.path.join(root, f), src).replace(os.sep, "/")
            found.append(rel)
    unknown = [r for r in found if r not in ALLOW and not any(fnmatch.fnmatch(r, p) for p in IGNORE)]
    if unknown:
        fail("files not on the allowlist (add them to ALLOW or remove them):\n  " + "\n  ".join(sorted(unknown)))
    missing = [r for r in ALLOW if r not in found]
    if missing:
        fail("missing files:\n  " + "\n  ".join(missing))

    # 2. copy into a clean stage folder
    pid = cfg["plugin_id"]
    if os.path.isdir(out):
        shutil.rmtree(out)   # the output folder is the build's own: never point it at anything else
    stage = os.path.join(out, "stage", pid)
    for rel in ALLOW:
        dst = os.path.join(stage, *rel.split("/"))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copyfile(os.path.join(src, *rel.split("/")), dst)

    # 3. checks on shipped code
    for rel in ALLOW:
        if rel.endswith(".js") and not rel.startswith("node_modules/"):
            text = open(os.path.join(stage, *rel.split("/")), encoding="utf-8").read()
            for pat in BANNED_JS:
                m = re.search(pat, text)
                if m:
                    line = text.count("\n", 0, m.start()) + 1
                    fail(f"{rel}:{line} contains {m.group(0)!r}")
        if rel.endswith(".py"):
            try:
                py_compile.compile(os.path.join(stage, *rel.split("/")), cfile=os.path.join(tempfile.gettempdir(), "kfbuild.pyc"), doraise=True)
            except py_compile.PyCompileError as e:
                fail(f"{rel} does not compile: {e.msg}")

    # 4. the version
    pp = os.path.join(stage, "package.json")
    pkg = json.load(open(pp, encoding="utf-8"))
    pkg["version"] = cfg["version"]
    open(pp, "w", encoding="utf-8", newline="\n").write(json.dumps(pkg, indent=4) + "\n")

    # 5. licence, notices, readme
    def tmpl(name):
        return open(os.path.join(HERE, "templates", name), encoding="utf-8").read()

    subs = {"NAME": cfg["name"], "UI_NAME": cfg["ui_name"], "VERSION": cfg["version"], "PUBLISHER": cfg["publisher"],
            "REPO_URL": cfg.get("repo_url") or "", "YEAR": "2026"}

    def fill(t):
        return re.sub(r"\{\{(\w+)\}\}", lambda mm: subs.get(mm.group(1), mm.group(0)), t)

    lic = os.path.join(HERE, "templates", f"LICENSE-{cfg['license']}.txt")
    if os.path.exists(lic):
        open(os.path.join(stage, "LICENSE.txt"), "w", encoding="utf-8", newline="\r\n").write(fill(open(lic, encoding="utf-8").read()))
    elif not draft:
        fail(f"no licence template for {cfg['license']}")
    notices = fill(tmpl("THIRD-PARTY-NOTICES.txt"))
    notices += "\n\n" + open(os.path.join(stage, "node_modules", "koffi", "LICENSE.txt"), encoding="utf-8").read()
    notices += "\n\n" + "=" * 70 + "\nOpen Sans\n" + "=" * 70 + "\n\n"
    notices += open(os.path.join(stage, "fonts", "OFL-OpenSans.txt"), encoding="utf-8").read()
    open(os.path.join(stage, "THIRD-PARTY-NOTICES.txt"), "w", encoding="utf-8", newline="\r\n").write(notices)
    open(os.path.join(stage, "README.txt"), "w", encoding="utf-8", newline="\r\n").write(fill(tmpl("README.txt")))

    # 6. zip: unzips straight into ProgramData\Blackmagic Design\DaVinci Resolve
    safe = cfg.get("file_name") or re.sub(r"[^A-Za-z0-9._-]+", "-", cfg["name"]).strip("-")
    zpath = os.path.join(out, f"{safe}-{cfg['version']}.zip")
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for root, _dirs, files in os.walk(stage):
            for f in sorted(files):
                full = os.path.join(root, f)
                z.write(full, ZIP_PLUGIN + "/" + os.path.relpath(full, os.path.dirname(stage)).replace(os.sep, "/"))
        z.write(os.path.join(HERE, "menu", MENU), ZIP_MENU + "/" + MENU)

    # 7. defines for the Inno Setup script
    with open(os.path.join(out, "defines.iss"), "w", encoding="utf-8") as f:
        f.write(f'#define AppName "{cfg["name"]}"\n#define AppVersion "{cfg["version"]}"\n')
        f.write(f'#define AppPublisher "{cfg["publisher"]}"\n#define PluginId "{pid}"\n')
        f.write(f'#define AppURL "{cfg.get("repo_url") or ""}"\n#define OutName "{safe}-Setup-{cfg["version"]}"\n')

    total = sum(os.path.getsize(os.path.join(r, f)) for r, _d, fs in os.walk(stage) for f in fs)
    n = sum(len(fs) for _r, _d, fs in os.walk(stage))
    print(f"OK {cfg['name']} {cfg['version']}{' (draft)' if draft else ''}: {n} files, {total / 1e6:.2f} MB, zip {os.path.getsize(zpath) / 1e6:.2f} MB")
    print("  " + zpath)


if __name__ == "__main__":
    main()
