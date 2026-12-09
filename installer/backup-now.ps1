#Requires -Version 5.1
<#
.SYNOPSIS
  DrBa7r: take a backup NOW (Week 6 Task 9). Run as Administrator.

.DESCRIPTION
  The same backup the system takes by itself every day (src/system/backup.service.ts):
    1. pg_dump --format=custom --no-owner -> <name>.partial
    2. pg_restore --list on it (a file it can't read is not a backup)
    3. rename to drba7r-YYYY-MM-DD-HHmm.dump (Cairo time, the app's name format)
    4. a copy to BACKUP_COPY_DIR when it is set (a failed copy = a warning)
    5. backup-status.json in BACKUP_DIR (what GET /system/status shows)
  Settings come from C:\DrBa7r\config\.env (DATABASE_URL, BACKUP_DIR,
  BACKUP_COPY_DIR, PG_BIN_DIR). Old files are removed by the system itself at
  its next automatic backup (the retention rule), not by this script.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File C:\DrBa7r\installer\backup-now.ps1
#>
[CmdletBinding()]
param(
    # The log file to append to (install.ps1 passes its own).
    [string]$LogFile
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\common.ps1"

function Write-BackupStatus {
    param([string]$Dir, [hashtable]$Changes)
    $path = Join-Path $Dir 'backup-status.json'
    $status = [ordered]@{
        lastBackupAt = $null; lastFile = $null; size = $null
        copyOk = $null; lastError = $null; lastErrorAt = $null
    }
    if (Test-Path -LiteralPath $path) {
        try {
            $old = [IO.File]::ReadAllText($path) | ConvertFrom-Json
            foreach ($k in @($status.Keys)) { if ($old.PSObject.Properties[$k]) { $status[$k] = $old.$k } }
        } catch { }
    }
    foreach ($k in $Changes.Keys) { $status[$k] = $Changes[$k] }
    $tmp = "$path.tmp"
    Write-TextFile -Path $tmp -Text ($status | ConvertTo-Json)
    Move-Item -LiteralPath $tmp -Destination $path -Force
}

function Get-IsoNow { return [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ss.fffZ', [Globalization.CultureInfo]::InvariantCulture) }

try {
    Assert-Administrator
    if (-not $LogFile) { $LogFile = Join-Path $DrBa7rRoot ('logs\backup-now-' + (Get-Date -Format 'yyyy-MM-dd') + '.log') }
    Start-Log -Path $LogFile

    $config = Read-EnvFile -Path (Join-Path $DrBa7rRoot 'config\.env')
    if (-not $config['DATABASE_URL']) { throw 'DATABASE_URL is missing in config\.env.' }
    $dir = $config['BACKUP_DIR']
    if (-not $dir) { $dir = Join-Path $DrBa7rRoot 'backups' }
    $copyDir = $config['BACKUP_COPY_DIR']
    $db = Get-DbConnection -DatabaseUrl $config['DATABASE_URL']
    $pgDump = Get-PgTool -BinDir $config['PG_BIN_DIR'] -Name 'pg_dump'
    $pgRestore = Get-PgTool -BinDir $config['PG_BIN_DIR'] -Name 'pg_restore'

    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $name = Get-BackupFileName
    $file = Join-Path $dir $name
    $partial = "$file.partial"
    Write-Log "Backup of database '$($db.Database)' -> $file"

    try {
        $r = Invoke-Native -FilePath $pgDump -EnvVars @{ PGPASSWORD = $db.Password } -ArgumentList @(
            '--format=custom', '--no-owner', "--file=$partial",
            "--host=$($db.Host)", "--port=$($db.Port)", "--username=$($db.User)", "--dbname=$($db.Database)")
        if ($r.ExitCode -ne 0) { throw ('pg_dump failed: ' + ($r.Output -join ' ')) }
        $items = Test-BackupFile -PgRestore $pgRestore -File $partial
        if ($items -lt 0) { throw 'pg_restore --list can not read the new file.' }
        Move-Item -LiteralPath $partial -Destination $file -Force
    } catch {
        Remove-Item -LiteralPath $partial -Force -ErrorAction SilentlyContinue
        Write-BackupStatus -Dir $dir -Changes @{ lastError = "$($_.Exception.Message)"; lastErrorAt = (Get-IsoNow) }
        throw
    }
    $size = (Get-Item -LiteralPath $file).Length
    Write-Log "Backup OK: $file ($size bytes, $items items)." 'OK'

    $copyOk = $null
    if ($copyDir) {
        $target = Join-Path $copyDir $name
        try {
            if (-not (Test-Path -LiteralPath $copyDir)) { New-Item -ItemType Directory -Path $copyDir -Force | Out-Null }
            Copy-Item -LiteralPath $file -Destination "$target.partial" -Force
            Move-Item -LiteralPath "$target.partial" -Destination $target -Force
            $copyOk = $true
            Write-Log "Second copy OK: $target" 'OK'
        } catch {
            Remove-Item -LiteralPath "$target.partial" -Force -ErrorAction SilentlyContinue
            $copyOk = $false
            Write-Log "Second copy to $copyDir FAILED: $($_.Exception.Message)" 'WARN'
        }
    }

    Write-BackupStatus -Dir $dir -Changes @{
        lastBackupAt = (Get-IsoNow); lastFile = $name; size = $size
        copyOk = $copyOk; lastError = $null; lastErrorAt = $null
    }
    exit 0
} catch {
    Write-Log "BACKUP FAILED: $($_.Exception.Message)" 'ERROR'
    exit 1
}
