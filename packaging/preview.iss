; Installer for the Keyframes panel (Inno Setup 7.1). Build first:  python build.py <plugin folder> out
; then compile this file with ISCC.exe installer.iss  (it reads out\defines.iss and out\stage\).
#include "out\defines.iss"
; PREVIEW BUILD: shows the real wizard pages but installs nothing (no files, shortcut, Apps entry, panel stop)

[Setup]
; AppId never changes, so every later version upgrades this install in place
AppId={{0D7C1E4A-PREVIEW-ONLY}
Uninstallable=no
CreateUninstallRegKey=no
AppName=Keyframes+ for DaVinci Resolve
AppVersion={#AppVersion}
AppVerName=Keyframes+ for DaVinci Resolve {#AppVersion}
AppPublisher={#AppPublisher}
AppPublisherURL={#AppURL}
AppSupportURL={#AppURL}
VersionInfoVersion={#AppVersion}
; The same folder as when it was a Workflow Integration (up to 1.0.5), so an update replaces the old copy. Every user may
; write there (Resolve sets it up that way), so no admin prompt is needed.
DefaultDirName=C:\Users\Public\Documents\kfbuild\preview_install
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
OutputBaseFilename=preview-setup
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
SelectTasksLabel2=Without this option you open the panel yourself on the Fusion page: Workspace > Scripts > Keyframes+.%n%nWith it, Resolve opens the panel every time it starts, inside Fusion's Keyframes view. It closes when Resolve closes. You can change this later in the panel's Settings ("Start with Resolve").
FinishedLabel=On the Fusion page, choose Workspace > Scripts > Keyframes+.%n%nAfter a first install: set Preferences > System > General > External scripting using: Local, then restart Resolve.%n%nAfter an update from 1.0.5 or older: restart Resolve once, Keyframes+ then moves from the Workflow Integrations menu to Scripts.
FinishedLabelNoIcons=On the Fusion page, choose Workspace > Scripts > Keyframes+.%n%nAfter a first install: set Preferences > System > General > External scripting using: Local, then restart Resolve.%n%nAfter an update from 1.0.5 or older: restart Resolve once, Keyframes+ then moves from the Workflow Integrations menu to Scripts.
WizardSelectTasks=Starting the panel

[Tasks]
Name: startup; Description: "Open Keyframes+ automatically whenever Resolve starts"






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
  { the "Start with Resolve" box shows what is set now (the panel's own setting may have changed it since the last
    install). Only on the first visit and never in silent mode, so the user's click and /MERGETASKS win. }
  { an update shows the current "Start with Resolve" state (the panel's own setting may have changed it); a new
    install keeps the default (on). Only on the first visit and never in silent mode. }
  if (CurPageID = wpSelectTasks) and (not TasksPageSeen) and (not WizardSilent()) then begin
    TasksPageSeen := True;
    if FileExists(WizardDirValue() + '\main.js') then
      WizardForm.TasksList.Checked[0] := FileExists(ExpandConstant('{commonappdata}\Blackmagic Design\DaVinci Resolve\Fusion\Scripts\keyframes-plus.scriptlib')) or FileExists(StartupLnk());
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssInstall then Sleep(1500);   { preview: lets the progress page be captured }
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
