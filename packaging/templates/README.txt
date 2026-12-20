{{NAME}} {{VERSION}}
by {{PUBLISHER}}  {{REPO_URL}}

A live keyframes editor for the Fusion page of DaVinci Resolve Studio. It opens as "{{UI_NAME}}" and docks over
Fusion's own Keyframes view.

REQUIREMENTS
- DaVinci Resolve Studio 21.1 or later on Windows 10/11 (64-bit). The free version of Resolve has no Python
  scripting and no workflow integrations, so the panel cannot run there.
- Nothing else: the panel uses the Electron and Python that come with Resolve.

ONE-TIME SETTING IN RESOLVE
Preferences > System > General > External scripting using: Local. Restart Resolve after changing it.

OPEN THE PANEL
Fusion page, then Workspace > Workflow Integrations > {{UI_NAME}}.
"Start with Windows" (background mode) in the panel's settings keeps it ready between Resolve sessions.

INSTALL FROM THE ZIP (the installer does all of this for you)
1. Close the panel.
2. Copy the folder com.vizion1y.keyframes from the zip into
   C:\ProgramData\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\
   replacing an older copy.
3. Restart Resolve.

WHERE THINGS ARE KEPT
- Settings: %APPDATA%\vizion1y-keyframes
- Log for bug reports: %LOCALAPPDATA%\vizion1y-keyframes\worker.log
- Background mode shortcut: %APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Keyframes.lnk

UNINSTALL
Use Windows Settings > Apps > Installed apps, or delete the plugin folder, the shortcut above and, if you like,
the settings and log folders.

LICENCES
See LICENSE.txt for this panel and THIRD-PARTY-NOTICES.txt for koffi (MIT) and the Open Sans font (SIL OFL 1.1).
