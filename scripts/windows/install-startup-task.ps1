<#
.SYNOPSIS
    Registers (or removes) the Windows scheduled task that keeps the FlavorView
    API running: it starts at boot, without anyone signed in, and comes back
    after a crash.

.DESCRIPTION
    Built-in Task Scheduler only. The task runs start-api.ps1 -Supervise as the
    current user with the "S4U" logon (runs whether the user is signed in or
    not, no password stored), so it sees the same node.exe and folders as you.
    start-api.ps1 restarts the API when it stops; Task Scheduler also restarts
    the task itself if it ever fails.

    Run it from a PowerShell opened as administrator.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows\install-startup-task.ps1
.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows\install-startup-task.ps1 -Uninstall
#>
[CmdletBinding()]
param(
    [string]$TaskName = 'FlavorView API',
    # node.exe for the task; by default the one in your PATH right now.
    [string]$NodePath,
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'read-dotenv.ps1')
# Messages show in the console (Write-Information is silent by default)
$InformationPreference = 'Continue'

# Lets Postgres and the network come up first.
$BOOT_DELAY = 'PT1M'
$RESTART_INTERVAL_MINUTES = 1
$MAX_TASK_RESTARTS = 999

if (-not (Test-IsAdministrator)) {
    throw 'Abre PowerShell como administrador y vuelve a ejecutar este script.'
}

if ($Uninstall) {
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
        Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Information "Tarea '$TaskName' eliminada."
    } else {
        Write-Information "No existe la tarea '$TaskName'."
    }
    return
}

$nodeExe = Resolve-Executable -ExplicitPath $NodePath -CommandName 'node' `
    -FallbackPaths @("$env:ProgramFiles\nodejs\node.exe")
$startScript = Join-Path $PSScriptRoot 'start-api.ps1'
$powershellExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{0}" -Supervise -NodePath "{1}"' -f $startScript, $nodeExe

$action = New-ScheduledTaskAction -Execute $powershellExe -Argument $arguments -WorkingDirectory $ApiRoot
$trigger = New-ScheduledTaskTrigger -AtStartup
$trigger.Delay = $BOOT_DELAY
$currentUser = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $currentUser -LogonType S4U -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -DontStopOnIdleEnd `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount $MAX_TASK_RESTARTS `
    -RestartInterval (New-TimeSpan -Minutes $RESTART_INTERVAL_MINUTES)

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal `
    -Settings $settings -Description 'FlavorView API (web-be) en produccion. Ver web-fe/docs/deploy/despliegue-gratis.md' `
    -Force | Out-Null

Write-Information "Tarea '$TaskName' registrada para $currentUser (arranca 1 minuto despues de encender el PC)."
Write-Information "Node: $nodeExe"
Write-Information "Para iniciarla ahora: Start-ScheduledTask -TaskName '$TaskName'"
Write-Information "Logs: $(Join-Path $ApiRoot 'logs\api.log')"
