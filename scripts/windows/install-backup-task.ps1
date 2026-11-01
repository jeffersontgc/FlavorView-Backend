<#
.SYNOPSIS
    Registers (or removes) the daily scheduled task that runs backup-db.ps1.

.DESCRIPTION
    Built-in Task Scheduler only. Runs every day at -At as the current user
    with the "S4U" logon (whether or not the user is signed in, no password
    stored). If the PC was off at that time, it runs as soon as it starts.
    Run it from a PowerShell opened as administrator.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows\install-backup-task.ps1 -At 03:00
.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows\install-backup-task.ps1 -Uninstall
#>
[CmdletBinding()]
param(
    [string]$TaskName = 'FlavorView DB backup',
    # Daily time, 24 h (HH:mm).
    [ValidatePattern('^([01]\d|2[0-3]):[0-5]\d$')][string]$At = '03:00',
    [string]$BackupDir = (Join-Path $env:USERPROFILE 'FlavorView-backups\db'),
    [ValidateRange(1, 365)][int]$RetentionDays = 14,
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'read-dotenv.ps1')
# Messages show in the console (Write-Information is silent by default)
$InformationPreference = 'Continue'

$BACKUP_TIME_LIMIT_HOURS = 2

if (-not (Test-IsAdministrator)) {
    throw 'Abre PowerShell como administrador y vuelve a ejecutar este script.'
}

if ($Uninstall) {
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Information "Tarea '$TaskName' eliminada."
    } else {
        Write-Information "No existe la tarea '$TaskName'."
    }
    return
}

$backupScript = Join-Path $PSScriptRoot 'backup-db.ps1'
$powershellExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{0}" -BackupDir "{1}" -RetentionDays {2}' -f `
    $backupScript, $BackupDir, $RetentionDays

$action = New-ScheduledTaskAction -Execute $powershellExe -Argument $arguments -WorkingDirectory $ApiRoot
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$currentUser = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $currentUser -LogonType S4U -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Hours $BACKUP_TIME_LIMIT_HOURS)

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal `
    -Settings $settings -Description 'Respaldo diario de la base de FlavorView (pg_dump, 14 dias)' -Force | Out-Null

Write-Information "Tarea '$TaskName' registrada: todos los dias a las $At, en $BackupDir ($RetentionDays dias)."
Write-Information "Para probarla ahora: Start-ScheduledTask -TaskName '$TaskName'"
