; Installer for the Keyframes panel (Inno Setup 7.1). Build first:  python build.py <plugin folder> out
; then compile this file with ISCC.exe installer.iss  (it reads out\defines.iss and out\stage\).
#include "out\defines.iss"

[Setup]
; AppId never changes, so every later version upgrades this install in place
AppId={{15B52D81-9091-45B3-B309-BCB8F066C8F3}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppPublisher}
AppPublisherURL={#AppURL}
AppSupportURL={#AppURL}
VersionInfoVersion={#AppVersion}
; The same folder as when it was a Workflow Integration (up to 1.0.5), so an update replaces the old copy. Every user may
; write there (Resolve sets it up that way), so no admin prompt is needed.
DefaultDirName={commonappdata}\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\{#PluginId}
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=no
DisableWelcomePage=no
PrivilegesRequired=lowest
UsedUserAreasWarning=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=out
OutputBaseFilename={#OutName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern dark includetitlebar
WizardImageFile=art\wizard-100.png,art\wizard-125.png,art\wizard-150.png,art\wizard-175.png,art\wizard-200.png,art\wizard-250.png
WizardSmallImageFile=art\small-100.png,art\small-125.png,art\small-150.png,art\small-175.png,art\small-200.png,art\small-250.png
SetupIconFile=art\keyframes.ico
UninstallDisplayIcon={app}\keyframes.ico
UninstallDisplayName={#AppName}
; the panel is stopped by our own code (it runs inside Resolve's Electron, which Restart Manager can't close cleanly)
CloseApplications=no
RestartApplications=no

[Messages]
WelcomeLabel2=Keyframes+ is a live keyframes editor for the Fusion page.%n%nIt is made for DaVinci Resolve Studio 21.1 and later. Resolve can stay open while you install.
SelectTasksDesc=How should the panel start?
SelectTasksLabel2=Without this option you open the panel yourself on the Fusion page: Workspace > Scripts > Keyframes+.%n%nWith it, Resolve opens the panel every time it starts, inside Fusion's Keyframes view. It closes when Resolve closes. You can change this later in the panel's Settings ("Start with Resolve").
FinishedLabel=On the Fusion page, choose Workspace > Scripts > Keyframes+.%n%nAfter a first install: set Preferences > System > General > External scripting using: Local, then restart Resolve.%n%nAfter an update from 1.0.5 or older: restart Resolve once, Keyframes+ then moves from the Workflow Integrations menu to Scripts.
FinishedLabelNoIcons=On the Fusion page, choose Workspace > Scripts > Keyframes+.%n%nAfter a first install: set Preferences > System > General > External scripting using: Local, then restart Resolve.%n%nAfter an update from 1.0.5 or older: restart Resolve once, Keyframes+ then moves from the Workflow Integrations menu to Scripts.
WizardSelectTasks=Starting the panel

[Tasks]
Name: startup; Description: "Open Keyframes+ automatically whenever Resolve starts"

[InstallDelete]
; a clean folder on every install: files dropped in a new version must not linger
Type: filesandordirs; Name: "{app}\*"

[Files]
Source: "art\keyframes.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "out\stage\{#PluginId}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

; Workspace > Scripts > Keyframes+ in Resolve
Source: "menu\Keyframes+.lua"; DestDir: "{commonappdata}\Blackmagic Design\DaVinci Resolve\Fusion\Scripts\Utility"; Flags: ignoreversion

; the same file the panel's own "Start with Resolve" setting writes: Resolve runs it when it starts
Source: "out\stage\{#PluginId}\autostart.scriptlib"; DestDir: "{commonappdata}\Blackmagic Design\DaVinci Resolve\Fusion\Scripts"; DestName: "keyframes-plus.scriptlib"; Flags: ignoreversion; Tasks: startup

[Run]
Filename: "{code:ElectronExe}"; Parameters: """{app}\main.js"" --standalone"; WorkingDir: "{app}"; Flags: nowait runasoriginaluser; Check: StartAfter

[UninstallDelete]
Type: filesandordirs; Name: "{app}"

[Code]
var
  PanelWasRunning: Boolean;
  TasksPageSeen: Boolean;

function ResolveDir(): String;
begin
  Result := ExpandConstant('{commonpf64}\Blackmagic Design\DaVinci Resolve');
end;

function ElectronExe(Param: String): String;
begin
  Result := ResolveDir() + '\Electron\electron.exe';
end;

function WasRunning(): Boolean;
begin
  Result := PanelWasRunning;
end;

{ start the panel after installing when it ran before, or when starting with Resolve was just chosen (it
  closes itself again when Resolve isn't open) }
function StartAfter(): Boolean;
begin
  Result := PanelWasRunning or WizardIsTaskSelected('startup');
end;

function AutostartFile(): String;
begin
  Result := ExpandConstant('{commonappdata}\Blackmagic Design\DaVinci Resolve\Fusion\Scripts\keyframes-plus.scriptlib');
end;

{ how versions up to 1.0.2 started the panel }
function StartupLnk(): String;
begin
  Result := ExpandConstant('{userstartup}\Keyframes.lnk');
end;

{ the panel's processes: its Electron (main and helpers) and its Python worker and window watcher }
function PanelPs(Action: String): String;
begin
  Result := '-NoProfile -ExecutionPolicy Bypass -Command "$p = Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq ''electron.exe'' -or $_.Name -eq ''ResolvePython.exe'') -and $_.CommandLine -like ''*{#PluginId}*'' }; ' + Action + '"';
end;

function PanelRunning(): Boolean;
var
  Code: Integer;
begin
  Result := Exec('powershell.exe', PanelPs('if ($p) { exit 1 } else { exit 0 }'), '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 1);
end;

procedure StopPanel();
var
  Code: Integer;
begin
  { the panel first: up to 1.0.5 winwatch.py then uncovers Fusion's own view before it goes too }
  Exec('powershell.exe', PanelPs('$stop = { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; $p | Where-Object { $_.Name -eq ''electron.exe'' } | ForEach-Object $stop; Start-Sleep -Milliseconds 800; $p | ForEach-Object $stop'), '', SW_HIDE, ewWaitUntilTerminated, Code);
  Sleep(700);   { let Windows release koffi.node }
end;

function InitializeSetup(): Boolean;
begin
  { no version check: the panel is made for Resolve Studio 21.1+, but older versions may work }
  Result := True;
end;



procedure CurPageChanged(CurPageID: Integer);
begin
  { an update shows the current "Start with Resolve" state (the panel's own setting may have changed it); a new
    install keeps the default (on). Only on the first visit and never in silent mode. }
  if (CurPageID = wpSelectTasks) and (not TasksPageSeen) and (not WizardSilent()) then begin
    TasksPageSeen := True;
    if FileExists(WizardDirValue() + '\main.js') then
      WizardForm.TasksList.Checked[0] := FileExists(AutostartFile()) or FileExists(StartupLnk());
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  PanelWasRunning := PanelRunning();
  if PanelWasRunning then StopPanel();
  if PanelRunning() then
    Result := 'Keyframes+ could not be closed. Close DaVinci Resolve and run setup again.'
  else
    Result := '';
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then begin
    if not WizardIsTaskSelected('startup') then DeleteFile(AutostartFile());
    DeleteFile(StartupLnk());
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then StopPanel();   { after the user confirmed, before files are removed }
  if CurUninstallStep = usPostUninstall then begin
    DeleteFile(AutostartFile());
    DeleteFile(StartupLnk());
    if (not UninstallSilent()) and (MsgBox('Also delete the panel''s settings and log?', mbConfirmation, MB_YESNO) = IDYES) then begin
      DelTree(ExpandConstant('{userappdata}\vizion1y-keyframes'), True, True, True);
      DelTree(ExpandConstant('{localappdata}\vizion1y-keyframes'), True, True, True);
    end;
  end;
end;
