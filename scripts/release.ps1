#Requires -Version 5.1
<#
.SYNOPSIS
  DrBa7r: build the Windows release zip (Week 6 Task 9).

.DESCRIPTION
  MUST run on Windows x64: bcrypt and the Prisma engines in node_modules are
  built for the OS that runs `npm ci`, so a zip made on Linux / macOS does not
  work on the client's laptop.
    1. npm ci + npm run build (in this repo),
    2. release\drba7r-<version>-win-x64\ with:
         app\          dist, generated, prisma, prisma.config.ts, package.json,
                       package-lock.json, scripts, node_modules (no src / test)
         runtime\node\ node.exe (portable Node 22 win-x64: -NodeZip or downloaded
                       from nodejs.org and checked against SHASUMS256.txt)
         tools\        DrBa7r.exe (= WinSW x64: -WinSWExe or downloaded; the
                       service's XML is written next to it by install.ps1)
         installer\    install.ps1, backup-now.ps1, restore.ps1, uninstall.ps1, common.ps1
         frontend\     the frontend's static build (only with -FrontendDir; must
                       have index.html)
         VERSION       the version of package.json
    3. release\drba7r-<version>-win-x64.zip (+ its SHA256).
  The PostgreSQL 17 installer is NOT in the zip (too big): it is given to
  install.ps1 with -PostgresInstaller.

.EXAMPLE
  npm run release -- -FrontendDir C:\work\dr-bahr-erp\dist
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\release.ps1 -NodeZip C:\Downloads\node-v22.23.4-win-x64.zip -FrontendDir ..\dr-bahr-erp\dist
#>
[CmdletBinding()]
param(
    # A node-v22.x.y-win-x64.zip already downloaded (else: the newest Node 22 from nodejs.org).
    [string]$NodeZip,
    # The Node 22 version to download, e.g. 22.23.4 (default: the newest 22.x).
    [string]$NodeVersion,
    # A WinSW-x64.exe already downloaded (else: downloaded from GitHub).
    [string]$WinSWExe,
    [string]$WinSWVersion = 'v2.12.0',
    # The frontend's dist folder (built with VITE_API_URL=http://localhost:3000 npm run build).
    [string]$FrontendDir
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Invoke-WebRequest is very slow with the progress bar
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

function Step([string]$Message) { Write-Host "==> $Message" -ForegroundColor Cyan }

function Invoke-Checked {
    param([string]$FilePath, [string[]]$ArgumentList)
    & $FilePath @ArgumentList
    if ($LASTEXITCODE -ne 0) { throw "$FilePath $($ArgumentList -join ' ') failed (exit $LASTEXITCODE)." }
}

function Copy-Tree {
    param([string]$From, [string]$To)
    & robocopy.exe $From $To /E /R:2 /W:2 /NP /NFL /NDL /NJH /NJS | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copy $From -> $To failed (robocopy $LASTEXITCODE)." }
    $global:LASTEXITCODE = 0
}

try {
    if ($env:OS -ne 'Windows_NT' -or -not [Environment]::Is64BitOperatingSystem) {
        throw 'release.ps1 must run on Windows x64 (bcrypt and the Prisma engines differ per OS).'
    }
    $Repo = Split-Path -Parent $PSScriptRoot
    Set-Location -LiteralPath $Repo
    $version = (Get-Content -LiteralPath (Join-Path $Repo 'package.json') -Raw | ConvertFrom-Json).version
    $name = "drba7r-$version-win-x64"
    $ReleaseDir = Join-Path $Repo 'release'
    $Stage = Join-Path $ReleaseDir $name
    $Zip = Join-Path $ReleaseDir "$name.zip"
    $Work = Join-Path $ReleaseDir 'work'
    Write-Host "DrBa7r release $version" -ForegroundColor Green

    if ($FrontendDir) {
        $FrontendDir = (Resolve-Path -LiteralPath $FrontendDir).Path
        if (-not (Test-Path -LiteralPath (Join-Path $FrontendDir 'index.html'))) {
            throw "-FrontendDir $FrontendDir has no index.html: build the frontend first (VITE_API_URL=http://localhost:3000 npm run build)."
        }
    }
    $nodeOnPath = (& node --version)
    if ($nodeOnPath -notlike 'v22.*') { Write-Warning "This machine builds with Node $nodeOnPath; the client runs Node 22." }

    # ---- 1. build ----
    Step 'npm ci'
    Invoke-Checked 'npm' @('ci')
    Step 'npm run build'
    Invoke-Checked 'npm' @('run', 'build')
    if (-not (Test-Path -LiteralPath (Join-Path $Repo 'dist\src\main.js'))) { throw 'dist\src\main.js is missing after the build.' }

    # ---- 2. the folder ----
    Step "Folder $Stage"
    foreach ($p in @($Stage, $Zip, $Work)) { if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Recurse -Force } }
    New-Item -ItemType Directory -Path $Stage, $Work | Out-Null

    $App = Join-Path $Stage 'app'
    foreach ($folder in @('dist', 'generated', 'prisma', 'node_modules')) { Copy-Tree (Join-Path $Repo $folder) (Join-Path $App $folder) }
    New-Item -ItemType Directory -Path (Join-Path $App 'scripts') | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $Repo 'scripts') -File |
        Where-Object { $_.Extension -eq '.js' } |
        ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $App 'scripts') }
    foreach ($file in @('prisma.config.ts', 'package.json', 'package-lock.json')) { Copy-Item -LiteralPath (Join-Path $Repo $file) -Destination $App }

    Step 'Node 22 win-x64'
    if (-not $NodeZip) {
        if (-not $NodeVersion) {
            $index = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json' -UseBasicParsing
            $latest = $index | Where-Object { $_.version -like 'v22.*' -and $_.files -contains 'win-x64-zip' } | Select-Object -First 1
            if (-not $latest) { throw 'No Node 22 win-x64 zip found on nodejs.org.' }
            $NodeVersion = $latest.version.TrimStart('v')
        }
        $NodeVersion = $NodeVersion.TrimStart('v')
        if ($NodeVersion -notlike '22.*') { throw "-NodeVersion must be 22.x (got $NodeVersion)." }
        $nodeFile = "node-v$NodeVersion-win-x64.zip"
        $NodeZip = Join-Path $Work $nodeFile
        Write-Host "    downloading $nodeFile"
        Invoke-WebRequest -Uri "https://nodejs.org/dist/v$NodeVersion/$nodeFile" -OutFile $NodeZip -UseBasicParsing
        $sums = (Invoke-WebRequest -Uri "https://nodejs.org/dist/v$NodeVersion/SHASUMS256.txt" -UseBasicParsing).Content
        $expected = ($sums -split "`n" | Where-Object { $_ -match "\s$([regex]::Escape($nodeFile))$" } | Select-Object -First 1) -replace '\s.*$', ''
        $actual = (Get-FileHash -LiteralPath $NodeZip -Algorithm SHA256).Hash
        if (-not $expected -or $actual -ne $expected.ToUpperInvariant()) { throw "SHA256 of $nodeFile does not match SHASUMS256.txt." }
        Write-Host '    SHA256 ok'
    }
    $NodeZip = (Resolve-Path -LiteralPath $NodeZip).Path
    Expand-Archive -LiteralPath $NodeZip -DestinationPath (Join-Path $Work 'node') -Force
    $nodeExe = Get-ChildItem -LiteralPath (Join-Path $Work 'node') -Recurse -Filter 'node.exe' | Select-Object -First 1
    if (-not $nodeExe) { throw "No node.exe in $NodeZip." }
    $runtimeNode = Join-Path $Stage 'runtime\node'
    New-Item -ItemType Directory -Path $runtimeNode | Out-Null
    Copy-Item -LiteralPath $nodeExe.FullName -Destination $runtimeNode
    $licence = Join-Path $nodeExe.DirectoryName 'LICENSE'
    if (Test-Path -LiteralPath $licence) { Copy-Item -LiteralPath $licence -Destination $runtimeNode }
    $portable = Join-Path $runtimeNode 'node.exe'
    $portableVersion = (& $portable --version)
    if ($portableVersion -notlike 'v22.*') { throw "The portable node.exe is $portableVersion, not Node 22." }
    Write-Host "    node.exe $portableVersion"

    Step "WinSW x64 $WinSWVersion"
    New-Item -ItemType Directory -Path (Join-Path $Stage 'tools') | Out-Null
    $winswTarget = Join-Path $Stage 'tools\DrBa7r.exe'
    if ($WinSWExe) {
        Copy-Item -LiteralPath $WinSWExe -Destination $winswTarget
    } else {
        Invoke-WebRequest -Uri "https://github.com/winsw/winsw/releases/download/$WinSWVersion/WinSW-x64.exe" -OutFile $winswTarget -UseBasicParsing
    }
    $header = [IO.File]::ReadAllBytes($winswTarget) | Select-Object -First 2
    if ((Get-Item -LiteralPath $winswTarget).Length -lt 100KB -or $header[0] -ne 0x4D -or $header[1] -ne 0x5A) { throw 'tools\DrBa7r.exe is not a Windows program (WinSW download failed?).' }

    Step 'Installer scripts'
    New-Item -ItemType Directory -Path (Join-Path $Stage 'installer') | Out-Null
    Copy-Item -Path (Join-Path $Repo 'installer\*.ps1') -Destination (Join-Path $Stage 'installer')

    if ($FrontendDir) {
        Step "Frontend from $FrontendDir"
        Copy-Tree $FrontendDir (Join-Path $Stage 'frontend')
    } else {
        Write-Warning 'No -FrontendDir: the zip has the API only.'
    }
    Set-Content -LiteralPath (Join-Path $Stage 'VERSION') -Value $version -Encoding ASCII

    Step 'Check: the portable node.exe loads bcrypt and the app'
    Push-Location -LiteralPath $App
    try {
        Invoke-Checked $portable @('-e', "require('bcrypt'); require('dotenv'); require('./dist/src/frontend-server.js'); console.log('ok')")
        Invoke-Checked $portable @('node_modules\prisma\build\index.js', '--version')
    } finally { Pop-Location }

    # ---- 3. the zip ----
    Step "Zip $Zip"
    $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
    if (Test-Path -LiteralPath $tar) {
        Invoke-Checked $tar @('-a', '-c', '-f', $Zip, '-C', $ReleaseDir, $name)
    } else {
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::CreateFromDirectory($Stage, $Zip, [IO.Compression.CompressionLevel]::Optimal, $true)
    }
    Remove-Item -LiteralPath $Work -Recurse -Force
    $hash = (Get-FileHash -LiteralPath $Zip -Algorithm SHA256).Hash
    $size = (Get-Item -LiteralPath $Zip).Length
    Write-Host ''
    Write-Host ('Release: {0} ({1:N0} MB)' -f $Zip, ($size / 1MB)) -ForegroundColor Green
    Write-Host "SHA256:  $hash"
    Write-Host 'Give the client this zip + the PostgreSQL 17 installer (postgresql-17.x-windows-x64.exe).'
    exit 0
} catch {
    Write-Host "RELEASE FAILED: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
