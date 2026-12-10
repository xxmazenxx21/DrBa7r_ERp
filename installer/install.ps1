#Requires -Version 5.1
<#
.SYNOPSIS
  DrBa7r ERP: install on Windows 10 / 11 x64 (Week 6 Task 9, decisions 19 and 20).
  Run as Administrator from the extracted release zip.

.DESCRIPTION
  a. checks: Administrator, Windows 10 / 11 x64, >= 2 GB free on C:, not
     installed yet (C:\DrBa7r\config\.env exists -> stops: use update.ps1),
  b. PostgreSQL 17: installs it (unattended, random superuser password) when
     the service postgresql-x64-17 is missing; then the role drba7r (random
     password, CREATEDB) and the database drba7r owned by it,
  c. copies app, runtime, tools, installer, frontend to C:\DrBa7r and creates
     config, backups, logs,
  d. writes config\.env (only Administrators + SYSTEM can read config\), then
     reads it back with the bundled node.exe + the app's dotenv (app\scripts\check-env.js,
     the parser start.js uses): a required key missing -> stops BEFORE the service exists,
  e. the Windows service DrBa7r (WinSW): node.exe app\scripts\start.js,
     starts with Windows, restarts on failure, logs in C:\DrBa7r\logs,
  f. waits for GET /health (120 s), then removes ADMIN_PASSWORD from .env (and
     checks .env again),
  g. -AllowNetwork: firewall rules (Private networks) + the machine's IP,
  h. the first backup, a desktop shortcut, a summary.
  Once /health is ok the system is installed: a failure in g / h is a warning
  (with what to do by hand), not "INSTALL FAILED".
  Everything is logged in C:\DrBa7r\logs\install-<date>.log (never a password).
  A failure after .env is written: do NOT run install.ps1 again (it stops at
  "already installed"); INSTALL_AR.md section 9 says how to finish by hand.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\installer\install.ps1 -PostgresInstaller C:\Setup\postgresql-17.6-1-windows-x64.exe -AdminUsername owner -BackupCopyDir "D:\DrBa7r-backups"
#>
[CmdletBinding()]
param(
    # The EDB PostgreSQL 17 installer (.exe). Not needed when PostgreSQL 17 is
    # already installed (service postgresql-x64-17).
    [string]$PostgresInstaller,
    # Only when PostgreSQL 17 is ALREADY installed: the password of its
    # superuser "postgres" (asked, hidden, when missing).
    [Security.SecureString]$PostgresPassword,
    # The first system administrator (asked when missing).
    [string]$AdminUsername,
    [Security.SecureString]$AdminPassword,
    # The second copy of every backup (OneDrive / Google Drive / USB disk).
    [string]$BackupCopyDir,
    [ValidateRange(1, 65535)][int]$Port = 3000,
    [ValidateRange(1, 65535)][int]$WebPort = 8080,
    # Open both ports to the other PCs of the office (Private network only).
    [switch]$AllowNetwork
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\common.ps1"

$Package = Split-Path -Parent $PSScriptRoot      # the extracted zip
$Root = $DrBa7rRoot                               # C:\DrBa7r
$EnvFile = Join-Path $Root 'config\.env'
$MinFreeBytes = 2GB

function Invoke-Robocopy {
    param([string]$From, [string]$To)
    $r = Invoke-Native -FilePath 'robocopy.exe' -ArgumentList @($From, $To, '/E', '/R:2', '/W:2', '/NP', '/NFL', '/NDL', '/NJH', '/NJS')
    if ($r.ExitCode -ge 8) { throw ("Copy $From -> $To failed (robocopy $($r.ExitCode)): " + ($r.Output -join ' ')) }
}

function Set-AdminOnlyAcl {
    param([string]$Path)
    # Only Administrators + SYSTEM (the service runs as LocalSystem), by SID.
    $r = Invoke-Native -FilePath 'icacls.exe' -ArgumentList @($Path, '/inheritance:r', '/grant:r',
        "$($SidAdministrators):(OI)(CI)F", "$($SidSystem):(OI)(CI)F")
    if ($r.ExitCode -ne 0) { throw ("icacls $Path failed: " + ($r.Output -join ' ')) }
    $r = Invoke-Native -FilePath 'icacls.exe' -ArgumentList @($Path, '/setowner', $SidAdministrators, '/T', '/C')
    if ($r.ExitCode -ne 0) { throw ("icacls /setowner $Path failed: " + ($r.Output -join ' ')) }
}

function Test-PortFree {
    param([int]$Number)
    $used = Get-NetTCPConnection -LocalPort $Number -State Listen -ErrorAction SilentlyContinue
    return -not $used
}

# PostgreSQL 17 as EDB installs it: the bin folder and the port, from the registry.
function Get-PgInstall {
    $bin = $PgDefaultBin
    $pgPort = '5432'
    $inst = Get-ItemProperty -Path "HKLM:\SOFTWARE\PostgreSQL\Installations\$PgServiceName" -ErrorAction SilentlyContinue
    if ($inst -and $inst.'Base Directory') { $bin = Join-Path $inst.'Base Directory' 'bin' }
    $svc = Get-ItemProperty -Path "HKLM:\SOFTWARE\PostgreSQL\Services\$PgServiceName" -ErrorAction SilentlyContinue
    if ($svc -and $svc.Port) { $pgPort = [string]$svc.Port }
    return @{ Bin = $bin; Port = $pgPort }
}

# Reads config\.env back the way the service will (scripts/check-env.js: the
# bundled node.exe + the app's own dotenv, the call start.js makes). Logs key
# NAMES only. $true = every required key is set (and no -Absent key is there).
function Test-EnvFile {
    param([string[]]$Required, [string[]]$Absent = @())
    $arguments = @((Join-Path $Root 'app\scripts\check-env.js'), $EnvFile) + $Required
    foreach ($key in $Absent) { $arguments += ('--absent=' + $key) }
    $r = Invoke-Native -FilePath (Join-Path $Root 'runtime\node\node.exe') -ArgumentList $arguments
    foreach ($l in $r.Output) { Write-Log "    $l" }
    return ($r.ExitCode -eq 0)
}

function Invoke-Psql {
    param([hashtable]$Pg, [string]$Password, [string]$Sql, [string]$Database = 'postgres')
    return Invoke-Native -FilePath (Join-Path $Pg.Bin 'psql.exe') -EnvVars @{ PGPASSWORD = $Password } -InputText $Sql -ArgumentList @(
        '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '--host=localhost', "--port=$($Pg.Port)", '--username=postgres', "--dbname=$Database")
}

$script:EnvWritten = $false   # .env written and checked (step d)
$script:Installed = $false    # /health ok and ADMIN_PASSWORD removed (step f)

try {
    # ---------------- a. checks ----------------
    Assert-Administrator
    Assert-64BitPowerShell
    if (Test-Path -LiteralPath $EnvFile) {
        Write-Host "already installed: use update.ps1 ($EnvFile exists; this script never overwrites an install)." -ForegroundColor Red
        exit 1
    }
    Start-Log -Path (Join-Path $Root ('logs\install-' + (Get-Date -Format 'yyyy-MM-dd-HHmmss') + '.log'))
    $version = 'unknown'
    if (Test-Path -LiteralPath (Join-Path $Package 'VERSION')) { $version = (Get-Content -LiteralPath (Join-Path $Package 'VERSION') -TotalCount 1).Trim() }
    Write-Log "DrBa7r ERP $version - installation started (package: $Package)."

    $os = Get-CimInstance -ClassName Win32_OperatingSystem
    if ([Environment]::OSVersion.Version.Major -lt 10) { throw "Windows 10 or 11 is required (this is $($os.Caption))." }
    if ($os.Caption -notmatch 'Windows 1[01]') { Write-Log "This is $($os.Caption): only Windows 10 / 11 are tested." 'WARN' }
    Write-Log "Windows: $($os.Caption) $($os.Version), 64-bit."
    $disk = Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DeviceID='C:'"
    if ($disk.FreeSpace -lt $MinFreeBytes) { throw ('At least 2 GB free on C: is required ({0:N1} GB free).' -f ($disk.FreeSpace / 1GB)) }
    Write-Log ('Free space on C: {0:N1} GB.' -f ($disk.FreeSpace / 1GB))

    foreach ($required in @('app\scripts\start.js', 'app\scripts\check-env.js', 'app\dist\src\main.js', 'runtime\node\node.exe', 'tools\DrBa7r.exe', 'installer\backup-now.ps1')) {
        if (-not (Test-Path -LiteralPath (Join-Path $Package $required))) { throw "The package is incomplete: $required is missing. Extract the whole zip again." }
    }
    if (([IO.Path]::GetFullPath($Package).TrimEnd('\') + '\').StartsWith($Root + '\', [StringComparison]::OrdinalIgnoreCase)) {
        throw "Extract the zip OUTSIDE $Root (for example C:\DrBa7r-setup) and run install.ps1 from there."
    }
    $service = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
    if ($service) {
        # left over by an earlier, unfinished install: removed before anything else (it may hold the port)
        Write-Log "Removing the old service $ServiceName ..." 'WARN'
        if ($service.Status -ne 'Stopped') { Stop-Service -Name $ServiceName -Force; $service.WaitForStatus('Stopped', (New-TimeSpan -Seconds 60)) }
        [void](Invoke-Native -FilePath 'sc.exe' -ArgumentList @('delete', $ServiceName))
        Start-Sleep -Seconds 2
    }
    $hasFrontend = Test-Path -LiteralPath (Join-Path $Package 'frontend\index.html')
    if ($hasFrontend -and $Port -eq $WebPort) { throw '-Port and -WebPort must be different.' }
    if (-not (Test-PortFree $Port)) { throw "Port $Port is used by another program: choose another one with -Port." }
    if ($hasFrontend -and -not (Test-PortFree $WebPort)) { throw "Port $WebPort is used by another program: choose another one with -WebPort." }

    # The first system administrator (decision 20: never admin / admin123).
    if (-not $AdminUsername) { $AdminUsername = Read-Host 'Name of the system administrator (letters, digits . _ -, 3-30)' }
    $AdminUsername = $AdminUsername.Trim()
    if ($AdminUsername -notmatch '^[A-Za-z0-9._-]{3,30}$') { throw 'The administrator name must be 3-30 English letters, digits, ".", "_" or "-".' }
    if (-not $AdminPassword) {
        $AdminPassword = Read-Host 'Password of the system administrator (8+ characters)' -AsSecureString
        $again = Read-Host 'Type the password again' -AsSecureString
        if ((ConvertTo-PlainText $AdminPassword) -cne (ConvertTo-PlainText $again)) { throw 'The two passwords are different.' }
    }
    $adminPlain = ConvertTo-PlainText $AdminPassword
    if ($adminPlain.Length -lt 8) { throw 'The administrator password must be at least 8 characters.' }
    if ($adminPlain -eq 'admin123' -or $adminPlain -eq $AdminUsername) { throw 'Choose a stronger administrator password.' }
    [void](Format-EnvLine -Key 'ADMIN_PASSWORD' -Value $adminPlain)   # can it be written to .env?

    if (-not $PSBoundParameters.ContainsKey('BackupCopyDir')) {
        $BackupCopyDir = Read-Host 'Folder for the SECOND copy of the backups (OneDrive / USB disk; empty = none)'
    }
    if ($BackupCopyDir) {
        $BackupCopyDir = [IO.Path]::GetFullPath($BackupCopyDir.Trim())
        New-Item -ItemType Directory -Path $BackupCopyDir -Force | Out-Null
        $probe = Join-Path $BackupCopyDir '.drba7r-write-test'
        Write-TextFile -Path $probe -Text 'ok'
        Remove-Item -LiteralPath $probe -Force
        Write-Log "Second backup copy folder: $BackupCopyDir"
    } else {
        Write-Log 'No second backup copy folder: a backup on the same laptop is lost with the laptop.' 'WARN'
    }

    # config\ first, locked to Administrators + SYSTEM: the PostgreSQL superuser
    # password is saved there the moment it exists.
    $ConfigDir = Join-Path $Root 'config'
    New-Item -ItemType Directory -Path $ConfigDir -Force | Out-Null
    Set-AdminOnlyAcl -Path $ConfigDir

    # ---------------- b. PostgreSQL 17 ----------------
    $superPassword = $null
    $installedPostgres = $false
    if (-not (Get-Service -Name $PgServiceName -ErrorAction SilentlyContinue)) {
        if (-not $PostgresInstaller) { throw "PostgreSQL 17 is not installed: pass its installer with -PostgresInstaller <postgresql-17...-windows-x64.exe>." }
        if (-not (Test-Path -LiteralPath $PostgresInstaller -PathType Leaf)) { throw "Not found: $PostgresInstaller" }
        if (-not (Test-PortFree 5432)) { throw 'Port 5432 is used by another program (another PostgreSQL?): stop it first.' }
        $superPassword = New-RandomString -Length 24
        # The superuser password exists nowhere else: kept next to .env (same lock).
        Write-TextFile -Path (Join-Path $ConfigDir 'postgres-superuser.txt') -Text ("PostgreSQL 17 superuser: postgres`r`nPassword: $superPassword`r`n")
        Write-Log 'Installing PostgreSQL 17 (unattended, a few minutes) ...'
        $p = Start-Process -FilePath $PostgresInstaller -Wait -PassThru -ArgumentList @(
            '--mode', 'unattended', '--unattendedmodeui', 'none',
            '--superpassword', $superPassword, '--serverport', '5432',
            '--servicename', $PgServiceName, '--disable-components', 'stackbuilder')
        # (ExitCode may be null in PowerShell 5.1: the service check below decides then)
        if ($null -ne $p.ExitCode -and $p.ExitCode -ne 0) { throw "The PostgreSQL installer failed (exit $($p.ExitCode)): see $env:TEMP\install-postgresql.log." }
        if (-not (Get-Service -Name $PgServiceName -ErrorAction SilentlyContinue)) { throw "The PostgreSQL installer finished but the service $PgServiceName is missing." }
        $installedPostgres = $true
        Write-Log 'PostgreSQL 17 installed.' 'OK'
    } else {
        Write-Log "PostgreSQL 17 is already installed (service $PgServiceName)."
        if (-not $PostgresPassword) { $PostgresPassword = Read-Host 'Password of the PostgreSQL superuser "postgres"' -AsSecureString }
        $superPassword = ConvertTo-PlainText $PostgresPassword
    }
    Set-Service -Name $PgServiceName -StartupType Automatic
    if ((Get-Service -Name $PgServiceName).Status -ne 'Running') { Start-Service -Name $PgServiceName }
    $pg = Get-PgInstall
    if (-not (Test-Path -LiteralPath (Join-Path $pg.Bin 'pg_dump.exe'))) { throw "pg_dump.exe not found in $($pg.Bin)." }
    $ready = $false
    for ($i = 0; $i -lt 30 -and -not $ready; $i++) {
        $r = Invoke-Native -FilePath (Join-Path $pg.Bin 'pg_isready.exe') -ArgumentList @('--host=localhost', "--port=$($pg.Port)")
        if ($r.ExitCode -eq 0) { $ready = $true } else { Start-Sleep -Seconds 2 }
    }
    if (-not $ready) { throw "PostgreSQL does not answer on port $($pg.Port)." }

    $r = Invoke-Psql -Pg $pg -Password $superPassword -Sql 'SHOW server_version_num;'
    if ($r.ExitCode -ne 0) { throw ('Can not log in to PostgreSQL as "postgres" (wrong password?): ' + ($r.Output -join ' ')) }
    $serverVersion = [int](($r.Output | Where-Object { $_ -match '^\d+$' } | Select-Object -First 1))
    if ($serverVersion -lt 170000 -or $serverVersion -ge 180000) { throw "The service $PgServiceName is not PostgreSQL 17 (server_version_num $serverVersion)." }

    $r = Invoke-Psql -Pg $pg -Password $superPassword -Sql "SELECT 1 FROM pg_database WHERE datname = 'drba7r';"
    if ($r.ExitCode -ne 0) { throw ('psql failed: ' + ($r.Output -join ' ')) }
    if (($r.Output -join '').Trim() -eq '1') {
        throw 'The database "drba7r" already exists (it may hold data): this script never overwrites it. See INSTALL_AR.md, "start over".'
    }
    $dbPassword = New-RandomString -Length 32
    $sql = @"
DO `$`$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'drba7r') THEN
    ALTER ROLE drba7r WITH LOGIN CREATEDB PASSWORD '$dbPassword';
  ELSE
    CREATE ROLE drba7r WITH LOGIN CREATEDB PASSWORD '$dbPassword';
  END IF;
END `$`$;
CREATE DATABASE drba7r OWNER drba7r ENCODING 'UTF8' TEMPLATE template0;
"@
    $r = Invoke-Psql -Pg $pg -Password $superPassword -Sql $sql
    if ($r.ExitCode -ne 0) { throw ('Creating the role / database failed: ' + ($r.Output -join ' ')) }
    Write-Log 'Role drba7r and database drba7r created.' 'OK'

    # ---------------- c. files ----------------
    Write-Log "Copying the program to $Root ..."
    foreach ($folder in @('app', 'runtime', 'tools', 'installer')) { Invoke-Robocopy -From (Join-Path $Package $folder) -To (Join-Path $Root $folder) }
    if ($hasFrontend) { Invoke-Robocopy -From (Join-Path $Package 'frontend') -To (Join-Path $Root 'frontend') }
    Copy-Item -LiteralPath (Join-Path $Package 'VERSION') -Destination (Join-Path $Root 'VERSION') -Force -ErrorAction SilentlyContinue
    foreach ($folder in @('backups', 'logs')) { New-Item -ItemType Directory -Path (Join-Path $Root $folder) -Force | Out-Null }
    # config\.env holds every secret (locked above) and backups\ the whole
    # database: both are readable by Administrators + SYSTEM only.
    Set-AdminOnlyAcl -Path (Join-Path $Root 'backups')
    Write-Log 'Files copied; config and backups are readable by Administrators + SYSTEM only.' 'OK'

    # ---------------- d. config\.env ----------------
    # Every element in ( ): in PowerShell the comma binds tighter than +, so
    #   'a' + 'b', (x), (y)   is   'a' + ('b', x, y)
    # = ONE string with every setting joined by spaces (the bug of the first
    # Windows install: the whole .env ended up inside the comment line).
    $lines = @(
        ('# DrBa7r ERP settings, written by install.ps1 on ' + (Get-Date -Format 'yyyy-MM-dd HH:mm') + '. Read by app\scripts\start.js.'),
        (Format-EnvLine 'DATABASE_URL' "postgresql://drba7r:$dbPassword@localhost:$($pg.Port)/drba7r?schema=public"),
        (Format-EnvLine 'JWT_SECRET' (New-RandomString -Length 64)),
        (Format-EnvLine 'JWT_EXPIRES_IN' '12h'),
        (Format-EnvLine 'NODE_ENV' 'production'),
        (Format-EnvLine 'PORT' ([string]$Port)),
        '# first start only (the system administrator is created when there is no user; removed after the install)',
        (Format-EnvLine 'ADMIN_USERNAME' $AdminUsername),
        (Format-EnvLine 'ADMIN_PASSWORD' $adminPlain),
        (Format-EnvLine 'BACKUP_DIR' (Join-Path $Root 'backups')),
        (Format-EnvLine 'BACKUP_COPY_DIR' $BackupCopyDir),
        (Format-EnvLine 'PG_BIN_DIR' $pg.Bin)
    )
    if ($hasFrontend) {
        $lines += (Format-EnvLine 'FRONTEND_DIR' (Join-Path $Root 'frontend'))
        $lines += (Format-EnvLine 'WEB_PORT' ([string]$WebPort))
    }
    Write-TextFile -Path $EnvFile -Text (($lines -join "`r`n") + "`r`n")
    Write-Log "Settings written to $EnvFile ($($lines.Count) lines)."

    # Safety check BEFORE the service exists: read .env back with the parser
    # the service uses. Key names only in the console and the log.
    $requiredKeys = @('DATABASE_URL', 'JWT_SECRET', 'JWT_EXPIRES_IN', 'NODE_ENV', 'PORT',
        'ADMIN_USERNAME', 'ADMIN_PASSWORD', 'BACKUP_DIR', 'PG_BIN_DIR')
    if ($BackupCopyDir) { $requiredKeys += 'BACKUP_COPY_DIR' }
    if ($hasFrontend) { $requiredKeys += @('FRONTEND_DIR', 'WEB_PORT') }
    Write-Log 'Checking config\.env with the app''s own reader (key names only) ...'
    if (-not (Test-EnvFile -Required $requiredKeys)) {
        throw ("$EnvFile is NOT readable as written (see the key names above). This is a bug of install.ps1: " +
            "the service was NOT created and nothing was started (the database drba7r is still empty). " +
            "Send $script:LogFile to the developer. To try again later: INSTALL_AR.md section 8 (start over).")
    }
    $script:EnvWritten = $true
    Write-Log "Settings written to $EnvFile and checked." 'OK'

    # ---------------- e. the Windows service ----------------
    $xml = @"
<service>
  <id>$ServiceName</id>
  <name>DrBa7r ERP</name>
  <description>DrBa7r ERP (API + frontend). Folder $Root, logs in $Root\logs.</description>
  <executable>$Root\runtime\node\node.exe</executable>
  <arguments>"$Root\app\scripts\start.js"</arguments>
  <workingdirectory>$Root\app</workingdirectory>
  <env name="DRBA7R_ENV_FILE" value="$EnvFile" />
  <startmode>Automatic</startmode>
  <depend>$PgServiceName</depend>
  <onfailure action="restart" delay="10 sec" />
  <onfailure action="restart" delay="30 sec" />
  <onfailure action="restart" delay="60 sec" />
  <resetfailure>1 hour</resetfailure>
  <stoptimeout>20 sec</stoptimeout>
  <logpath>$Root\logs</logpath>
  <log mode="roll-by-size">
    <sizeThreshold>10240</sizeThreshold>
    <keepFiles>8</keepFiles>
  </log>
</service>
"@
    Write-TextFile -Path (Join-Path $Root 'tools\DrBa7r.xml') -Text $xml
    $r = Invoke-Native -FilePath (Join-Path $Root 'tools\DrBa7r.exe') -ArgumentList @('install')
    foreach ($l in $r.Output) { Write-Log "    $l" }
    if ($r.ExitCode -ne 0) { throw 'Installing the Windows service failed.' }
    # restart also when start.js exits with an error code (not only on a crash)
    [void](Invoke-Native -FilePath 'sc.exe' -ArgumentList @('failureflag', $ServiceName, '1'))
    Write-Log "Starting the service $ServiceName (migrations + the first administrator) ..."
    try { Start-Service -Name $ServiceName } catch {
        Show-ServiceLogTail
        throw "The service $ServiceName did not start: $($_.Exception.Message)"
    }

    # ---------------- f. /health ----------------
    if (-not (Wait-Health -Port $Port -TimeoutSeconds 120)) {
        Show-ServiceLogTail
        throw "The system did not answer http://localhost:$Port/health in 120 seconds. The service keeps retrying; see $Root\logs."
    }
    Write-Log "The system is running: http://localhost:$Port/health ok." 'OK'
    Remove-EnvKey -Path $EnvFile -Key 'ADMIN_PASSWORD'
    $adminPlain = $null
    # .env was re-written: the next start of the service reads it again.
    $afterKeys = @($requiredKeys | Where-Object { $_ -ne 'ADMIN_PASSWORD' })
    if (-not (Test-EnvFile -Required $afterKeys -Absent @('ADMIN_PASSWORD'))) {
        throw "$EnvFile is wrong after removing ADMIN_PASSWORD (see the key names above): fix it by hand (INSTALL_AR.md section 9) before the service restarts."
    }
    $script:Installed = $true
    Write-Log 'ADMIN_PASSWORD removed from .env (checked).' 'OK'

    # ---------------- g. network ----------------
    $ips = @()
    if ($AllowNetwork) {
        $ports = @($Port)
        if ($hasFrontend) { $ports += $WebPort }
        foreach ($n in $ports) {
            $ruleName = "DrBa7r ERP (TCP $n)"
            try {
                # Remove-NetFirewallRule only with rules in hand: never an empty
                # pipeline / no filter (that must never touch the other rules).
                $oldRules = @(Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue)
                if ($oldRules.Count -gt 0) { $oldRules | Remove-NetFirewallRule }
                New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort $n -Action Allow -Profile Private | Out-Null
                Write-Log "Firewall: TCP $n open on Private networks." 'OK'
            } catch {
                Write-Log "Firewall rule for TCP $n FAILED ($($_.Exception.Message)). By hand (PowerShell as Administrator): New-NetFirewallRule -DisplayName '$ruleName' -Direction Inbound -Protocol TCP -LocalPort $n -Action Allow -Profile Private" 'WARN'
            }
        }
        $ips = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
                Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
                ForEach-Object { $_.IPAddress })
        foreach ($netProfile in @(Get-NetConnectionProfile -ErrorAction SilentlyContinue)) {
            if ($netProfile.NetworkCategory -ne 'Private') {
                Write-Log "The network '$($netProfile.Name)' is $($netProfile.NetworkCategory): set it to Private (Settings > Network) or the other PCs can't connect." 'WARN'
            }
        }
    }

    # ---------------- h. first backup, shortcut, summary ----------------
    Write-Log 'First backup ...'
    # Through Invoke-Native like every native call (5.1: a stderr line + Stop
    # would throw). backup-now.ps1 writes its own lines into this same log, so
    # its output is only shown here, not logged twice.
    $r = Invoke-Native -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass',
        '-File', (Join-Path $Root 'installer\backup-now.ps1'), '-LogFile', $script:LogFile)
    foreach ($l in $r.Output) { Write-Host "    $l" }
    if ($r.ExitCode -ne 0) { Write-Log "The first backup failed: run $Root\installer\backup-now.ps1 again and read its message." 'WARN' }

    $openPort = $Port
    if ($hasFrontend) { $openPort = $WebPort }
    $url = "http://localhost:$openPort/"
    try {
        $desktop = [Environment]::GetFolderPath('CommonDesktopDirectory')
        if (-not $desktop) { throw 'Windows has no Public Desktop folder' }
        Write-TextFile -Path (Join-Path $desktop 'DrBa7r ERP.url') -Text "[InternetShortcut]`r`nURL=$url`r`n"
        Write-Log "Desktop shortcut 'DrBa7r ERP' -> $url" 'OK'
    } catch {
        Write-Log "The desktop shortcut FAILED ($($_.Exception.Message)): make one by hand to $url" 'WARN'
    }

    Write-Host ''
    Write-Log '=================== DrBa7r ERP is installed ===================' 'OK'
    Write-Log "Version:               $version"
    if ($hasFrontend) { Write-Log "Open the system:       $url" } else { Write-Log 'Frontend:              not in this package (API only)' }
    Write-Log "API:                   http://localhost:$Port  (health: http://localhost:$Port/health)"
    foreach ($ip in $ips) {
        if ($hasFrontend) { Write-Log "Other PCs:             http://$($ip):$WebPort" } else { Write-Log "Other PCs (API):       http://$($ip):$Port" }
    }
    if ($AllowNetwork -and $hasFrontend) { Write-Log "Note: other PCs need a frontend built with VITE_API_URL=http://<this PC IP>:$Port (see INSTALL_AR.md)." 'WARN' }
    Write-Log "System administrator:  $AdminUsername"
    Write-Log "Backups:               $Root\backups (every day, automatically)"
    if ($BackupCopyDir) { Write-Log "Second copy:           $BackupCopyDir" } else { Write-Log 'Second copy:           NONE' 'WARN' }
    Write-Log "Settings:              $EnvFile (Administrators only)"
    if ($installedPostgres) { Write-Log "PostgreSQL password:   $Root\config\postgres-superuser.txt (Administrators only)" }
    Write-Log "Logs:                  $Root\logs  (this install: $LogFile)"
    Write-Log "Service:               $ServiceName (starts with Windows)"
    exit 0
} catch {
    if ($script:Installed) {
        # /health was ok and .env checked: the system runs; only a later step failed.
        Write-Log "The system is installed and running, but a last step failed: $($_.Exception.Message)" 'WARN'
        Write-Log "Finish it by hand: INSTALL_AR.md section 9 (backup-now.ps1, the desktop shortcut). Do NOT run install.ps1 again." 'WARN'
        if ($script:LogFile) { Write-Host "Log: $($script:LogFile)" -ForegroundColor Yellow }
        exit 1
    }
    Write-Log "INSTALL FAILED: $($_.Exception.Message)" 'ERROR'
    if ($script:EnvWritten) {
        Write-Log "$EnvFile was written and checked: do NOT run install.ps1 again (it stops at 'already installed')." 'ERROR'
        Write-Log 'Read the service logs above, fix the cause, then finish by hand: INSTALL_AR.md section 9.' 'ERROR'
    }
    if ($script:LogFile) { Write-Host "Log: $($script:LogFile)" -ForegroundColor Yellow }
    exit 1
}
