{{NAME}} {{VERSION}}
by {{PUBLISHER}} - coded with Claude  {{REPO_URL}}

A keyframes editor for the Fusion page in DaVinci Resolve Studio. It sits inside Fusion's Keyframes view.

REQUIREMENTS
DaVinci Resolve Studio on Windows 10/11. Made and tested with Resolve 21.1, which brings its own Python.
Older versions have not been tried, but may work. They come without Python, so install Python 3 first.

SETUP
In Resolve, set Preferences > System > General > External scripting using: Local, then restart Resolve.

OPEN
Open the Keyframes view on the Fusion page, or use Workspace > Scripts > {{UI_NAME}}.

INSTALL FROM THE ZIP
Extract it into C:\ProgramData\Blackmagic Design\DaVinci Resolve\ (replace older files) and restart Resolve. That puts the panel in
Support\Workflow Integration Plugins\com.vizion1y.keyframes and its menu entry in Fusion\Scripts\Utility\Keyframes+.lua.

FILES
Settings: %APPDATA%\vizion1y-keyframes
Logs: %LOCALAPPDATA%\vizion1y-keyframes\worker.log and %APPDATA%\vizion1y-keyframes\inside.log

UNINSTALL
Windows Settings > Apps. After installing from the ZIP: turn off "Start with Resolve" in the panel's settings, close Resolve
and delete these two in C:\ProgramData\Blackmagic Design\DaVinci Resolve\:
Support\Workflow Integration Plugins\com.vizion1y.keyframes and Fusion\Scripts\Utility\Keyframes+.lua

LICENCES
LICENSE.txt (MIT) and THIRD-PARTY-NOTICES.txt (koffi, Open Sans).
