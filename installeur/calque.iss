; Installeur de Calque : pour l'utilisateur seul, sans droits d'administrateur.
#define V GetEnv("VERSION")
[Setup]
AppId={{6C1E0F0B-6B0A-4B57-9D0B-CA10E0000001}
AppName=Calque
AppVersion={#V}
AppPublisher=hichamAbd
AppPublisherURL=https://github.com/hichamAbd/Calque
DefaultDirName={localappdata}\Programs\Calque
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
DisableDirPage=yes
DisableReadyPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\sortie
OutputBaseFilename=Calque-Setup
SetupIconFile=calque.ico
UninstallDisplayIcon={app}\Calque.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=force
[Languages]
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"
[Files]
Source: "..\paquet\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
[Icons]
Name: "{autoprograms}\Calque"; Filename: "{app}\Calque.exe"
Name: "{autodesktop}\Calque"; Filename: "{app}\Calque.exe"
[Run]
Filename: "{app}\Calque.exe"; Description: "Ouvrir Calque"; Flags: nowait postinstall
[InstallDelete]
Type: filesandordirs; Name: "{app}\moteurs\tesseract"
[UninstallDelete]
Type: filesandordirs; Name: "{localappdata}\Calque\fenetre"
[Code]
procedure CurUninstallStepChanged(S: TUninstallStep);
begin
  if (S = usPostUninstall) and not UninstallSilent then
    if MsgBox('Effacer aussi vos comptes rendus enregistrés et l''IA téléchargée ?', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      DelTree(ExpandConstant('{localappdata}\Calque'), True, True, True);
end;
