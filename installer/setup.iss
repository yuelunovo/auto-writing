; Auto Writing — Inno Setup 安装包脚本
; 编译：ISCC.exe installer/setup.iss
; 源目录：项目根目录 release-patched/win-unpacked（含最新 app.asar）

#define MyAppName "Auto Writing"
#define MyAppVersion "0.2.2"
#define MyAppPublisher "Auto Writing contributors"
#define MyAppURL "https://github.com/YueLunOVO/auto-writing"
#define MyAppExeName "Auto Writing.exe"

[Setup]
AppId={{A1B2C3D4-5E6F-4A7B-8C9D-0E1F2A3B4C5D}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}/releases
; 安装时显示“选择安装位置”页面，默认 Program Files\Auto Writing，可改到其他盘/目录
; OTA 更新沿用当前安装目录，绝不搬迁用户目录。
DefaultDirName={autopf}\{#MyAppName}
DisableDirPage=no
UsePreviousAppDir=yes
AppendDefaultDirName=yes
DirExistsWarning=no
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
LicenseFile=..\LICENSE
OutputDir=Output
OutputBaseFilename=Auto Writing Setup {#MyAppVersion}
SetupIconFile=..\public\icons\app.ico
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ShowLanguageDialog=yes
ArchitecturesInstallIn64BitMode=x64
MinVersion=10.0

[Languages]
; 安装开始时显示语言选择对话框，两种语言都可选，默认简体中文
Name: "chinesesimplified"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"
; 本机 Inno Setup 的 compiler:Default.isl 被汉化为简体中文，English 必须使用官方英文原文
Name: "english"; MessagesFile: "Default.en.isl"

[CustomMessages]
chinesesimplified.CreateStartMenuShortcut=创建开始菜单快捷方式(&S)
english.CreateStartMenuShortcut=Create a &Start Menu shortcut

[Tasks]
Name: "startmenuicon"; Description: "{cm:CreateStartMenuShortcut}"; GroupDescription: "{cm:AdditionalIcons}"
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "..\release-patched\win-unpacked\{#MyAppExeName}"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-patched\win-unpacked\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
; 开始菜单快捷方式：startmenuicon 任务默认勾选，安装即在开始菜单创建
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: startmenuicon
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent
