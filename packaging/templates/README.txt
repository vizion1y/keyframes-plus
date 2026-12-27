{{NAME}} {{VERSION}}
by {{PUBLISHER}} - coded with Claude  {{REPO_URL}}

A keyframes editor for the Fusion page in DaVinci Resolve Studio. It sits inside Fusion's Keyframes view.

REQUIREMENTS
DaVinci Resolve Studio 21.1 or later on Windows 10/11. The free version of Resolve does not include Python
scripting or Workflow Integrations, which {{UI_NAME}} needs.

SETUP
In Resolve, set Preferences > System > General > External scripting using: Local, then restart Resolve.

OPEN
Open the Keyframes view on the Fusion page, or use Workspace > Workflow Integrations > {{UI_NAME}}.

INSTALL FROM THE ZIP
Copy the folder com.vizion1y.keyframes into
C:\ProgramData\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\
(replace any older copy) and restart Resolve.

FILES
Settings: %APPDATA%\vizion1y-keyframes
Logs: %LOCALAPPDATA%\vizion1y-keyframes\worker.log and %APPDATA%\vizion1y-keyframes\inside.log

UNINSTALL
Windows Settings > Apps, or turn off "Start with Resolve" in the panel's settings and delete the plugin folder.

LICENCES
LICENSE.txt (MIT) and THIRD-PARTY-NOTICES.txt (koffi, Open Sans).
