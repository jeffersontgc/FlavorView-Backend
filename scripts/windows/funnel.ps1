<#
.SYNOPSIS
    Tailscale Funnel for the FlavorView API: publishes http://localhost:3000
    at https://<machine>.<tailnet>.ts.net.

.DESCRIPTION
    start   tailscale funnel --bg <port>  (stays on across reboots)
    status  tailscale funnel status
    url     prints the public URL of this PC
    reset   tailscale funnel reset        (stops publishing)
    Only the API port is published; Postgres is never exposed.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows\funnel.ps1 start
#>
[CmdletBinding()]
param(
    [Parameter(Position = 0)][ValidateSet('start', 'status', 'url', 'reset')][string]$Action = 'status',
    [ValidateRange(1, 65535)][int]$Port = 3000,
    [string]$TailscalePath
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'read-dotenv.ps1')
# Messages show in the console (Write-Information is silent by default)
$InformationPreference = 'Continue'

$tailscale = Resolve-Executable -ExplicitPath $TailscalePath -CommandName 'tailscale' `
    -FallbackPaths @("$env:ProgramFiles\Tailscale\tailscale.exe")

function Get-FunnelUrl {
    $status = & $tailscale status --json | Out-String | ConvertFrom-Json
    $dnsName = $status.Self.DNSName.TrimEnd('.')
    if (-not $dnsName) { throw 'Tailscale no tiene nombre DNS: inicia sesion y activa MagicDNS.' }
    return "https://$dnsName"
}

switch ($Action) {
    'start' {
        & $tailscale funnel --bg $Port
        if ($LASTEXITCODE -ne 0) { throw 'tailscale funnel fallo. Revisa HTTPS y el atributo funnel en la consola de Tailscale.' }
        Write-Information "API publicada en $(Get-FunnelUrl) -> http://localhost:$Port"
    }
    'status' { & $tailscale funnel status }
    'url' { Get-FunnelUrl }
    'reset' {
        & $tailscale funnel reset
        Write-Information 'Funnel detenido: el API ya no es publico.'
    }
}
