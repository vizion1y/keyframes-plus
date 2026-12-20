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
; Resolve only looks in this folder, so it is fixed. Every user may write there (Resolve sets it up that way),
; so no admin prompt is needed.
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
WelcomeLabel2=Keyframes+ is a live keyframes editor for the Fusion page.%n%nIt needs DaVinci Resolve Studio 21.1 or later. Resolve can stay open while you install.
SelectTasksDesc=How should the panel start?
SelectTasksLabel2=Without this option you open the panel yourself on the Fusion page: Workspace > Workflow Integrations > Keyframes+. It closes when Resolve closes.%n%nWith it, a small background process starts with Windows, waits for Resolve and docks the panel over Fusion's Keyframes view every time. You can change this later in the panel's Settings ("Start with Windows").
FinishedLabel=Open the Fusion page in DaVinci Resolve and choose Workspace > Workflow Integrations > Keyframes+.%n%nOne-time setting: Preferences > System > General > External scripting using: Local (then restart Resolve).
FinishedLabelNoIcons=Open the Fusion page in DaVinci Resolve and choose Workspace > Workflow Integrations > Keyframes+.%n%nOne-time setting: Preferences > System > General > External scripting using: Local (then restart Resolve).
WizardSelectTasks=Starting the panel

[Tasks]
Name: startup; Description: "Open Keyframes+ automatically whenever Resolve starts"

[InstallDelete]
; a clean folder on every install: files dropped in a new version must not linger
Type: filesandordirs; Name: "{app}\*"

[Files]
Source: "art\keyframes.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "out\stage\{#PluginId}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
; the same shortcut the panel's own "Start with Windows" setting writes (main.js looks for Keyframes.lnk)
Name: "{userstartup}\Keyframes"; Filename: "{code:ElectronExe}"; Parameters: """{app}\main.js"" --standalone"; WorkingDir: "{app}"; Comment: "Keyframes panel for Fusion: waits for DaVinci Resolve"; IconFilename: "{app}\keyframes.ico"; Tasks: startup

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

{ start the panel after installing when it ran before, or when background mode was just chosen }
function StartAfter(): Boolean;
begin
  Result := PanelWasRunning or WizardIsTaskSelected('startup');
end;

function StartupLnk(): String;
begin
  Result := ExpandConstant('{userstartup}\Keyframes.lnk');
end;

{ Resolve writes e.g. "21.1.10010" (21.1.1 build 10) }
function ResolveVersionOk(var Found: String): Boolean;
var
  V, Major, Minor: String;
  P: Integer;
begin
  Result := False;
  Found := '';
  if not RegQueryStringValue(HKLM, 'SOFTWARE\Blackmagic Design\DaVinci Resolve', 'Version', V) then exit;
  Found := V;
  P := Pos('.', V);
  if P = 0 then exit;
  Major := Copy(V, 1, P - 1);
  V := Copy(V, P + 1, Length(V));
  Minor := Copy(V, 1, 1);
  Result := (StrToIntDef(Major, 0) > 21) or ((StrToIntDef(Major, 0) = 21) and (StrToIntDef(Minor, 0) >= 1));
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
  Exec('powershell.exe', PanelPs('$p | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }'), '', SW_HIDE, ewWaitUntilTerminated, Code);
  Sleep(700);   { let Windows release koffi.node }
end;

function InitializeSetup(): Boolean;
var
  Ver: String;
begin
  Result := False;
  if not FileExists(ResolveDir() + '\Resolve.exe') then begin
    MsgBox('DaVinci Resolve Studio was not found in ' + ResolveDir() + '.' + #13#10#13#10 +
      'The panel needs DaVinci Resolve Studio 21.1 or later, installed in its default folder.', mbCriticalError, MB_OK);
    exit;
  end;
  if (not ResolveVersionOk(Ver)) or (not FileExists(ResolveDir() + '\ResolvePython\ResolvePython.exe')) or
     (not FileExists(ElectronExe(''))) then begin
    MsgBox('The panel needs DaVinci Resolve Studio 21.1 or later (found: ' + Ver + ').' + #13#10#13#10 +
      'Please update Resolve, then run this setup again.', mbCriticalError, MB_OK);
    exit;
  end;
  Result := True;
end;



procedure CurPageChanged(CurPageID: Integer);
begin
  { the background-mode box shows what is set now (the panel's own setting may have changed it since the last
    install). Only on the first visit and never in silent mode, so the user's click and /MERGETASKS win. }
  { an update shows the current background-mode state (the panel's own setting may have changed it); a new
    install keeps the default (on). Only on the first visit and never in silent mode. }
  if (CurPageID = wpSelectTasks) and (not TasksPageSeen) and (not WizardSilent()) then begin
    TasksPageSeen := True;
    if FileExists(WizardDirValue() + '\main.js') then
      WizardForm.TasksList.Checked[0] := FileExists(StartupLnk());
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  PanelWasRunning := PanelRunning();
  if PanelWasRunning then StopPanel();
  if PanelRunning() then
    Result := 'The Keyframes panel could not be closed. Close DaVinci Resolve and run setup again.'
  else
    Result := '';
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if (CurStep = ssPostInstall) and (not WizardIsTaskSelected('startup')) and FileExists(StartupLnk()) then
    DeleteFile(StartupLnk());
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then StopPanel();   { after the user confirmed, before files are removed }
  if CurUninstallStep = usPostUninstall then begin
    DeleteFile(StartupLnk());
    if (not UninstallSilent()) and (MsgBox('Also delete the panel''s settings and log?', mbConfirmation, MB_YESNO) = IDYES) then begin
      DelTree(ExpandConstant('{userappdata}\vizion1y-keyframes'), True, True, True);
      DelTree(ExpandConstant('{localappdata}\vizion1y-keyframes'), True, True, True);
    end;
  end;
end;
