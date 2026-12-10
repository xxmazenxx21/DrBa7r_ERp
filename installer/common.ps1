# Shared helpers of the Windows installer scripts (Week 6 Task 9).
# Dot-sourced by install.ps1, backup-now.ps1, restore.ps1 and uninstall.ps1:
#   . "$PSScriptRoot\common.ps1"
# Windows PowerShell 5.1 compatible (the one every Windows 10 / 11 has): no
# `??`, no ternary, no `&&`. Messages are English on purpose (the console may
# not show Arabic).

$script:DrBa7rRoot = 'C:\DrBa7r'
$script:ServiceName = 'DrBa7r'
$script:PgServiceName = 'postgresql-x64-17'
$script:PgDefaultBin = 'C:\Program Files\PostgreSQL\17\bin'

# Well-known SIDs (the group NAMES differ on an Arabic Windows).
$script:SidAdministrators = '*S-1-5-32-544'
$script:SidSystem = '*S-1-5-18'

# $script:LogFile (set by Start-Log) = the log file; not set = console only.
function Write-Log {
    param(
        [Parameter(Mandatory = $true)][AllowEmptyString()][string]$Message,
        [ValidateSet('INFO', 'WARN', 'ERROR', 'OK')][string]$Level = 'INFO'
    )
    $line = '{0} [{1}] {2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Level, $Message
    $color = 'Gray'
    if ($Level -eq 'WARN') { $color = 'Yellow' }
    if ($Level -eq 'ERROR') { $color = 'Red' }
    if ($Level -eq 'OK') { $color = 'Green' }
    Write-Host $Message -ForegroundColor $color
    if ($script:LogFile) {
        try { Add-Content -LiteralPath $script:LogFile -Value $line -Encoding UTF8 } catch { }
    }
}

function Start-Log {
    param([Parameter(Mandatory = $true)][string]$Path)
    $dir = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $script:LogFile = $Path
}

function Assert-Administrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Run this script as Administrator (right-click PowerShell > Run as administrator).'
    }
}

function Assert-64BitPowerShell {
    if (-not [Environment]::Is64BitOperatingSystem) { throw 'Windows must be 64-bit (x64).' }
    if (-not [Environment]::Is64BitProcess) {
        throw 'Use the 64-bit PowerShell ("Windows PowerShell", not "Windows PowerShell (x86)").'
    }
}

function ConvertTo-PlainText {
    param([Parameter(Mandatory = $true)][Security.SecureString]$Secure)
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

# A random string from a crypto RNG (no modulo bias). Letters + digits only by
# default: safe in a URL, a .env file and an SQL literal without escaping.
function New-RandomString {
    param(
        [int]$Length = 32,
        [string]$Chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    )
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    $limit = 256 - (256 % $Chars.Length)
    $buffer = New-Object byte[] 1
    $sb = New-Object Text.StringBuilder
    try {
        while ($sb.Length -lt $Length) {
            $rng.GetBytes($buffer)
            if ($buffer[0] -lt $limit) { [void]$sb.Append($Chars[$buffer[0] % $Chars.Length]) }
        }
    } finally { $rng.Dispose() }
    return $sb.ToString()
}

# ---------- the .env file (read by scripts/start.js with dotenv) ----------

# One KEY=value line in dotenv syntax. Single quotes = literal (backslashes of
# Windows paths stay as they are); a value with a ' gets double quotes.
function Format-EnvLine {
    param([Parameter(Mandatory = $true)][string]$Key, [AllowEmptyString()][string]$Value)
    if ($null -eq $Value) { $Value = '' }
    if ($Value -match "[`r`n]") { throw "$Key can't contain a line break." }
    if (-not $Value.Contains("'")) { return "$Key='$Value'" }
    # dotenv turns \n and \r inside double quotes into line breaks: refused.
    if ($Value -match '\\[nr]') { throw "$Key can't contain both ' and \n or \r." }
    if (-not $Value.Contains('"')) { return "$Key=`"$Value`"" }
    throw "$Key can't contain both ' and `"."
}

# Reads KEY=value lines (dotenv syntax: quotes, # comments) into a hashtable.
function Read-EnvFile {
    param([Parameter(Mandatory = $true)][string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { throw "Config file not found: $Path" }
    $map = @{}
    foreach ($raw in [IO.File]::ReadAllLines($Path)) {
        $line = $raw.Trim()
        if ($line -eq '' -or $line.StartsWith('#')) { continue }
        if ($line.StartsWith('export ')) { $line = $line.Substring(7).Trim() }
        $eq = $line.IndexOf('=')
        if ($eq -lt 1) { continue }
        $key = $line.Substring(0, $eq).Trim()
        $value = $line.Substring($eq + 1).Trim()
        if ($value.Length -ge 1 -and ($value[0] -eq "'" -or $value[0] -eq '"')) {
            $quote = $value[0]
            $end = $value.IndexOf($quote, 1)
            if ($end -gt 0) { $value = $value.Substring(1, $end - 1) } else { $value = $value.Substring(1) }
        } else {
            $hash = $value.IndexOf(' #')
            if ($hash -ge 0) { $value = $value.Substring(0, $hash).Trim() }
        }
        $map[$key] = $value
    }
    return $map
}

# Removes KEY= lines from the file (the file keeps its permissions).
function Remove-EnvKey {
    param([Parameter(Mandatory = $true)][string]$Path, [Parameter(Mandatory = $true)][string]$Key)
    $kept = @()
    foreach ($line in [IO.File]::ReadAllLines($Path)) {
        if ($line -notmatch ('^\s*(export\s+)?' + [regex]::Escape($Key) + '\s*=')) { $kept += $line }
    }
    Write-TextFile -Path $Path -Text (($kept -join "`r`n") + "`r`n")
}

# UTF-8 WITHOUT a BOM (dotenv and JSON.parse don't expect one).
function Write-TextFile {
    param([Parameter(Mandatory = $true)][string]$Path, [AllowEmptyString()][string]$Text)
    [IO.File]::WriteAllText($Path, $Text, (New-Object Text.UTF8Encoding($false)))
}

# ---------- native programs ----------

# Runs a program, returns @{ ExitCode; Output }. Never throws on stderr (in
# PowerShell 5.1 a native stderr line + ErrorActionPreference=Stop would).
# -EnvVars: variables set only for this call (e.g. PGPASSWORD). -InputText: stdin.
function Invoke-Native {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string[]]$ArgumentList = @(),
        [hashtable]$EnvVars = @{},
        [string]$InputText = $null
    )
    $saved = @{}
    foreach ($k in $EnvVars.Keys) {
        $saved[$k] = [Environment]::GetEnvironmentVariable($k, 'Process')
        [Environment]::SetEnvironmentVariable($k, [string]$EnvVars[$k], 'Process')
    }
    $oldPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        if ($InputText) {
            $output = $InputText | & $FilePath @ArgumentList 2>&1 | ForEach-Object { "$_" }
        } else {
            $output = & $FilePath @ArgumentList 2>&1 | ForEach-Object { "$_" }
        }
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $oldPreference
        foreach ($k in $saved.Keys) { [Environment]::SetEnvironmentVariable($k, $saved[$k], 'Process') }
    }
    return @{ ExitCode = $code; Output = @($output) }
}

# ---------- the database (from DATABASE_URL) ----------

# postgresql://user:password@host:port/db?schema=public -> its parts.
function Get-DbConnection {
    param([Parameter(Mandatory = $true)][string]$DatabaseUrl)
    $uri = [Uri]$DatabaseUrl
    $userInfo = $uri.UserInfo
    $colon = $userInfo.IndexOf(':')
    if ($colon -lt 0) { throw 'DATABASE_URL has no password.' }
    $port = $uri.Port
    if ($port -le 0) { $port = 5432 }
    return @{
        Host     = $uri.Host
        Port     = [string]$port
        User     = [Uri]::UnescapeDataString($userInfo.Substring(0, $colon))
        Password = [Uri]::UnescapeDataString($userInfo.Substring($colon + 1))
        Database = [Uri]::UnescapeDataString($uri.AbsolutePath.TrimStart('/'))
    }
}

function Get-PgTool {
    param([string]$BinDir, [Parameter(Mandatory = $true)][string]$Name)
    if (-not $BinDir) { $BinDir = $script:PgDefaultBin }
    $exe = Join-Path $BinDir "$Name.exe"
    if (-not (Test-Path -LiteralPath $exe)) { throw "$Name.exe not found in $BinDir (PG_BIN_DIR)." }
    return $exe
}

# pg_restore --list: the number of items, or -1 when the file is not a backup.
function Test-BackupFile {
    param([Parameter(Mandatory = $true)][string]$PgRestore, [Parameter(Mandatory = $true)][string]$File)
    $r = Invoke-Native -FilePath $PgRestore -ArgumentList @('--list', $File)
    if ($r.ExitCode -ne 0) { return -1 }
    return @($r.Output | Where-Object { $_ -and -not $_.StartsWith(';') }).Count
}

# ---------- time ----------

# The Cairo day and minute, like the app's backupFileName(): drba7r-YYYY-MM-DD-HHmm.dump
function Get-BackupFileName {
    $tz = [TimeZoneInfo]::FindSystemTimeZoneById('Egypt Standard Time')
    $cairo = [TimeZoneInfo]::ConvertTimeFromUtc([DateTime]::UtcNow, $tz)
    return 'drba7r-' + $cairo.ToString('yyyy-MM-dd-HHmm', [Globalization.CultureInfo]::InvariantCulture) + '.dump'
}

# ---------- the service ----------

# GET /health until ok or the time is up: $true / $false.
function Wait-Health {
    param([int]$Port = 3000, [int]$TimeoutSeconds = 120)
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        try {
            $res = Invoke-WebRequest -Uri "http://localhost:$Port/health" -UseBasicParsing -TimeoutSec 5
            $body = $res.Content | ConvertFrom-Json
            if ($body.status -eq 'ok') { return $true }
        } catch { }
        Start-Sleep -Seconds 3
    }
    return $false
}

function Show-ServiceLogTail {
    param([int]$Lines = 30)
    foreach ($name in @('DrBa7r.err.log', 'DrBa7r.out.log', 'DrBa7r.wrapper.log')) {
        $file = Join-Path $script:DrBa7rRoot "logs\$name"
        if (Test-Path -LiteralPath $file) {
            Write-Log "----- last lines of $file -----" 'WARN'
            foreach ($l in (Get-Content -LiteralPath $file -Tail $Lines)) { Write-Log "  $l" 'WARN' }
        }
    }
}
