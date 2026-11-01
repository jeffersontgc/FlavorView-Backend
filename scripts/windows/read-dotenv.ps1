# Shared helpers of the Windows scripts (dot-sourced, never run on its own).

# Folder of web-be (two levels above this script).
$script:ApiRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

# Reads a .env file into a hashtable without printing anything. Supports
# KEY=value, KEY="value", KEY='value', comments and blank lines.
function Read-DotEnv {
    param([Parameter(Mandatory = $true)][string]$Path)

    if (-not (Test-Path -LiteralPath $Path)) {
        throw "No existe el archivo de entorno: $Path"
    }
    $values = @{}
    foreach ($line in Get-Content -LiteralPath $Path -Encoding UTF8) {
        $trimmed = $line.Trim()
        if ($trimmed -eq '' -or $trimmed.StartsWith('#')) { continue }
        $separatorIndex = $trimmed.IndexOf('=')
        if ($separatorIndex -lt 1) { continue }
        $name = $trimmed.Substring(0, $separatorIndex).Trim()
        $value = $trimmed.Substring($separatorIndex + 1).Trim()
        $isQuoted = $value.Length -ge 2 -and (
            ($value.StartsWith('"') -and $value.EndsWith('"')) -or
            ($value.StartsWith("'") -and $value.EndsWith("'")))
        if ($isQuoted) { $value = $value.Substring(1, $value.Length - 2) }
        $values[$name] = $value
    }
    return $values
}

# Finds an executable: the explicit path when given, else the PATH, else the
# usual install folders.
function Resolve-Executable {
    param(
        [string]$ExplicitPath,
        [Parameter(Mandatory = $true)][string]$CommandName,
        [string[]]$FallbackPaths = @()
    )

    if ($ExplicitPath) {
        if (Test-Path -LiteralPath $ExplicitPath) { return $ExplicitPath }
        throw "No se encontro $CommandName en $ExplicitPath"
    }
    $command = Get-Command $CommandName -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    foreach ($candidate in $FallbackPaths) {
        if (Test-Path -LiteralPath $candidate) { return $candidate }
    }
    throw "No se encontro $CommandName. Instalalo o pasa su ruta completa."
}

# True when the current PowerShell runs as administrator.
function Test-IsAdministrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}
