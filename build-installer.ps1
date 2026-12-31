# Builds dist\ArmorDesk-Setup-<version>.exe
# Requires the .NET 10 SDK and Inno Setup 6 (winget install JRSoftware.InnoSetup); the tests also need Node.js.
#   -Test      run the tests first, and start the built app off-screen
#   -Release   the version that gets published: builds in the Bungie app everyone signs in through
# The keys of that Bungie app are in ArmorDesk_API_Key.secret.txt in the project folder. Git ignores that file; never commit it.
param([string]$Version = "0.0.0-local", [switch]$Test, [switch]$Release)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Read-BungieApp {
    # GitDesk builds in a temporary copy without ignored files, so look in the project folder that copy was made from.
    $common = git rev-parse --path-format=absolute --git-common-dir
    $file = $PSScriptRoot, $(if ($common) { Split-Path $common }) | Where-Object { $_ } |
        ForEach-Object { Join-Path $_ 'ArmorDesk_API_Key.secret.txt' } | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $file) { throw "ArmorDesk_API_Key.secret.txt is missing, so nobody could sign in with this version. See README.md, 'Releases'." }
    $lines = @(Get-Content $file | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    $app = @{}
    foreach ($key in @{ ApiKey = '^API.?Key\b'; ClientId = 'client.?id\b'; ClientSecret = 'client.?secret\b' }.GetEnumerator()) {
        # The value is on the line below its name.
        for ($i = 0; $i -lt $lines.Count - 1; $i++) { if ($lines[$i] -match $key.Value) { $app[$key.Key] = $lines[$i + 1]; break } }
    }
    if ($app.ApiKey -notmatch '^[0-9a-f]{32}$' -or $app.ClientId -notmatch '^\d+$' -or $app.ClientSecret -notmatch '^\S{20,}$') {
        throw "ArmorDesk_API_Key.secret.txt must have the lines API Key, OAuth client_id and OAuth client_secret, each with its value on the next line."
    }
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    try { $null = Invoke-RestMethod 'https://www.bungie.net/Platform/Destiny2/Manifest/' -Headers @{ 'X-API-Key' = $app.ApiKey } }
    catch { throw "Bungie refused the API key, or can't be reached: $($_.Exception.Message)" }
    return $app
}

$keys = ''
try {
    if ($Release) {
        $app = Read-BungieApp
        $keys = Join-Path ([IO.Path]::GetTempPath()) ("armordesk-app-" + [Guid]::NewGuid() + ".json")
        [IO.File]::WriteAllText($keys, ($app | ConvertTo-Json))
    }

    if ($Test) {
        node tests/all.mjs
        if ($LASTEXITCODE -ne 0) { throw "tests failed" }
    }

    # Regenerate the app icon if it is missing.
    if (-not (Test-Path Assets\ArmorDesk.ico)) { powershell -NoProfile -ExecutionPolicy Bypass -File Assets\make-icon.ps1 }

    if (Test-Path publish) { Remove-Item publish -Recurse -Force }
    dotnet publish -c Release -r win-x64 --self-contained true -o publish -p:Version=$Version "-p:BungieAppFile=$keys"
    if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed" }

    if ($Test) {
        node tests/app.mjs $(if ($Release) { '--built-in' })
        if ($LASTEXITCODE -ne 0) { throw "the built app doesn't work" }
    }

    $iscc = @(
        "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
        "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
        "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $iscc) { throw "Inno Setup 6 not found. Install it with: winget install JRSoftware.InnoSetup" }

    & $iscc "/DAppVersion=$Version" installer\ArmorDesk.iss
    if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed" }
    Get-ChildItem "dist\ArmorDesk-Setup-$Version.exe"
} finally {
    if ($Release) {
        # The keys only belong in the installer, not in build leftovers.
        if ($keys -and (Test-Path $keys)) { Remove-Item $keys }
        foreach ($d in 'publish', 'obj', 'bin') { if (Test-Path $d) { Remove-Item $d -Recurse -Force } }
    }
}
