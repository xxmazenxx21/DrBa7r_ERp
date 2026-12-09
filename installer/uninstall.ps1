#Requires -Version 5.1
<#
.SYNOPSIS
  DrBa7r: remove the Windows service (Week 6 Task 9). Run as Administrator.

.DESCRIPTION
  Stops and removes the DrBa7r service ONLY. Everything else STAYS:
  the database (PostgreSQL), C:\DrBa7r\config\.env, C:\DrBa7r\backups, the
  program files, the logs, the firewall rules and the desktop shortcut.
  To put the service back, use update.ps1 (install.ps1 refuses to run while
  C:\DrBa7r\config\.env exists).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File C:\DrBa7r\installer\uninstall.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\common.ps1"

try {
    Assert-Administrator
    Start-Log -Path (Join-Path $DrBa7rRoot ('logs\uninstall-' + (Get-Date -Format 'yyyy-MM-dd-HHmmss') + '.log'))

    $service = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
    if (-not $service) {
        Write-Log "The service $ServiceName is not installed: nothing to do." 'WARN'
        exit 0
    }

    Write-Log "Stopping the service $ServiceName ..."
    if ($service.Status -ne 'Stopped') {
        Stop-Service -Name $ServiceName -Force
        $service.WaitForStatus('Stopped', (New-TimeSpan -Seconds 60))
    }

    Write-Log "Removing the service $ServiceName ..."
    $winsw = Join-Path $DrBa7rRoot 'tools\DrBa7r.exe'
    $removed = $false
    if (Test-Path -LiteralPath $winsw) {
        $r = Invoke-Native -FilePath $winsw -ArgumentList @('uninstall')
        foreach ($l in $r.Output) { Write-Log "    $l" }
        $removed = ($r.ExitCode -eq 0)
    }
    if (-not $removed) {
        $r = Invoke-Native -FilePath 'sc.exe' -ArgumentList @('delete', $ServiceName)
        foreach ($l in $r.Output) { Write-Log "    $l" }
        if ($r.ExitCode -ne 0) { throw "sc.exe delete $ServiceName failed." }
    }

    Write-Log "The service $ServiceName was removed." 'OK'
    Write-Log "Kept: the database, $DrBa7rRoot\config\.env, $DrBa7rRoot\backups, the program files and the logs."
    exit 0
} catch {
    Write-Log "UNINSTALL FAILED: $($_.Exception.Message)" 'ERROR'
    exit 1
}
