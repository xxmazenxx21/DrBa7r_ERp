#Requires -Version 5.1
<#
.SYNOPSIS
  DrBa7r: restore a backup file (Week 6 Task 9). Run as Administrator.

.DESCRIPTION
  REPLACES the whole database with the backup file (the Windows twin of
  scripts/restore.sh):
    1. checks the file with pg_restore --list (a bad file changes nothing),
    2. asks you to type YES,
    3. a safety dump of the CURRENT database first:
       C:\DrBa7r\backups\safety-before-restore-YYYY-MM-DD-HHMMSS.dump
       (never deleted by the retention: it is not a drba7r-...dump name),
    4. stops the DrBa7r service,
    5. drops + creates the database, pg_restore --no-owner (one transaction),
    6. starts the service (its start runs the migrations, so an older backup
       is brought up to date) and waits for GET /health.
  Then log in as the system administrator and open the integrity check
  (GET /accounts/integrity): it must say ok.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File C:\DrBa7r\installer\restore.ps1 -File C:\DrBa7r\backups\drba7r-2026-12-08-0300.dump
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$File
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\common.ps1"

try {
    Assert-Administrator
    Start-Log -Path (Join-Path $DrBa7rRoot ('logs\restore-' + (Get-Date -Format 'yyyy-MM-dd-HHmmss') + '.log'))

    $config = Read-EnvFile -Path (Join-Path $DrBa7rRoot 'config\.env')
    $db = Get-DbConnection -DatabaseUrl $config['DATABASE_URL']
    $pgEnv = @{ PGPASSWORD = $db.Password }
    $pgDump = Get-PgTool -BinDir $config['PG_BIN_DIR'] -Name 'pg_dump'
    $pgRestore = Get-PgTool -BinDir $config['PG_BIN_DIR'] -Name 'pg_restore'
    $psql = Get-PgTool -BinDir $config['PG_BIN_DIR'] -Name 'psql'
    $port = $config['PORT']
    if (-not $port) { $port = '3000' }
    $backupDir = $config['BACKUP_DIR']
    if (-not $backupDir) { $backupDir = Join-Path $DrBa7rRoot 'backups' }
    $name = $db.Database
    # A plain name only: PowerShell 5.1 breaks double quotes inside native arguments.
    if ($name -cnotmatch '^[a-z_][a-z0-9_]*$') { throw "Database name '$name' must be lower-case letters, digits and _ only." }
    $connection = @("--host=$($db.Host)", "--port=$($db.Port)", "--username=$($db.User)")

    if (-not (Test-Path -LiteralPath $File -PathType Leaf)) { throw "File not found: $File" }
    $File = (Resolve-Path -LiteralPath $File).Path

    Write-Log "1/6 Checking $File ..."
    $items = Test-BackupFile -PgRestore $pgRestore -File $File
    if ($items -lt 0) { throw 'This is not a backup pg_restore can read: nothing was changed.' }
    Write-Log "    OK ($items items)."

    Write-Host ''
    Write-Log "2/6 This REPLACES the whole database '$($db.Database)' with $File."
    Write-Log '    Everything entered after that backup is lost (a safety dump is taken first).'
    $answer = Read-Host '    Type YES to continue'
    if ($answer -cne 'YES') {
        Write-Log 'Cancelled: nothing was changed.' 'WARN'
        exit 1
    }

    if (-not (Test-Path -LiteralPath $backupDir)) { New-Item -ItemType Directory -Path $backupDir -Force | Out-Null }
    $safety = Join-Path $backupDir ('safety-before-restore-' + (Get-Date -Format 'yyyy-MM-dd-HHmmss') + '.dump')
    Write-Log "3/6 Safety dump of the current database -> $safety"
    $r = Invoke-Native -FilePath $pgDump -EnvVars $pgEnv -ArgumentList ($connection + @(
            '--format=custom', '--no-owner', "--file=$safety", "--dbname=$($db.Database)"))
    if ($r.ExitCode -ne 0) { throw ('The safety dump failed, nothing was changed: ' + ($r.Output -join ' ')) }
    if ((Test-BackupFile -PgRestore $pgRestore -File $safety) -lt 0) { throw 'The safety dump is not readable, nothing was changed.' }
    Write-Log "    OK ($((Get-Item -LiteralPath $safety).Length) bytes)."

    Write-Log "4/6 Stopping the service $ServiceName ..."
    if (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue) {
        Stop-Service -Name $ServiceName -Force
        (Get-Service -Name $ServiceName).WaitForStatus('Stopped', (New-TimeSpan -Seconds 60))
    }

    Write-Log "5/6 Drop + create '$($db.Database)', then pg_restore --no-owner ..."
    $r = Invoke-Native -FilePath $psql -EnvVars $pgEnv -ArgumentList ($connection + @(
            '-X', '-v', 'ON_ERROR_STOP=1', '--dbname=postgres',
            '-c', "DROP DATABASE IF EXISTS $name WITH (FORCE)",
            '-c', "CREATE DATABASE $name ENCODING 'UTF8' TEMPLATE template0"))
    if ($r.ExitCode -ne 0) {
        throw ("Drop / create failed: " + ($r.Output -join ' ') + " | The service is STOPPED. Fix the problem, then run restore.ps1 again (the safety dump: $safety).")
    }
    $r = Invoke-Native -FilePath $pgRestore -EnvVars $pgEnv -ArgumentList ($connection + @(
            '--no-owner', '--exit-on-error', '--single-transaction', "--dbname=$name", $File))
    if ($r.ExitCode -ne 0) {
        foreach ($l in $r.Output) { Write-Log "    $l" 'ERROR' }
        # The service stays STOPPED on purpose: started on an empty database it
        # would create a new system administrator with the default password.
        throw ("pg_restore FAILED: the database is empty now and the service is STOPPED. Restore the safety dump: " +
            "powershell -ExecutionPolicy Bypass -File $PSScriptRoot\restore.ps1 -File $safety")
    }
    Write-Log '    OK.'

    Write-Log "6/6 Starting the service $ServiceName (the migrations run on start) ..."
    Start-Service -Name $ServiceName
    if (Wait-Health -Port $port -TimeoutSeconds 120) {
        Write-Log "    GET http://localhost:$port/health: ok" 'OK'
    } else {
        Show-ServiceLogTail
        throw "The service did not answer /health in 120 seconds: see $DrBa7rRoot\logs."
    }

    Write-Host ''
    Write-Log "Restored $File." 'OK'
    Write-Log 'Now log in as the system administrator and open the integrity check (GET /accounts/integrity): it must say ok.'
    Write-Log "(The safety dump of the database before the restore: $safety)"
    exit 0
} catch {
    Write-Log "RESTORE FAILED: $($_.Exception.Message)" 'ERROR'
    exit 1
}
