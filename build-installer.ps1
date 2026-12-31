# Builds dist\ArmorDesk-Setup-<version>.exe
# Requires the .NET 10 SDK and Inno Setup 6 (winget install JRSoftware.InnoSetup).
param([string]$Version = "0.0.0-local", [string]$BungieAppFile = "")
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# Regenerate the app icon if it is missing.
if (-not (Test-Path Assets\ArmorDesk.ico)) {
    powershell -NoProfile -ExecutionPolicy Bypass -File Assets\make-icon.ps1
}

if (Test-Path publish) { Remove-Item publish -Recurse -Force }
dotnet publish -c Release -r win-x64 --self-contained true -o publish -p:Version=$Version "-p:BungieAppFile=$BungieAppFile"
if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed" }

$iscc = @(
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw "Inno Setup 6 not found. Install it with: winget install JRSoftware.InnoSetup" }

& $iscc "/DAppVersion=$Version" installer\ArmorDesk.iss
if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed" }
Get-ChildItem "dist\ArmorDesk-Setup-$Version.exe"
