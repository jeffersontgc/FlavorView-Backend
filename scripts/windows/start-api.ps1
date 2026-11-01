<#
.SYNOPSIS
    Starts the FlavorView API in production mode on this PC.

.DESCRIPTION
    1. Builds web-be (nest build) when dist/ is missing or older than src/.
    2. Applies the pending database migrations (unless -SkipMigrations).
    3. Runs `node --env-file=.env dist/main.js` with NODE_ENV=production.
    Everything the API prints goes to web-be/logs/api.log, rotated by size
    (api-<date>.log, the last -KeepLogFiles are kept).

    With -Supervise (what the startup task uses) the API is started again
    after it stops or crashes, waiting -RestartDelaySeconds in between.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows\start-api.ps1
#>
[CmdletBinding()]
param(
    # Relative to web-be, or absolute.
    [string]$EnvFile = '.env',
    # node.exe to use; by default the one in PATH.
    [string]$NodePath,
    [switch]$Rebuild,
    [switch]$SkipMigrations,
    [switch]$Supervise,
    [ValidateRange(1, 1024)][int]$MaxLogSizeMB = 10,
    [ValidateRange(1, 100)][int]$KeepLogFiles = 10,
    [ValidateRange(1, 3600)][int]$RestartDelaySeconds = 15
)

. (Join-Path $PSScriptRoot 'read-dotenv.ps1')
# Messages show in the console (Write-Information is silent by default)
$InformationPreference = 'Continue'

$DEFAULT_PORT = 3000
$BYTES_PER_MEGABYTE = 1MB
$LOG_FILE_NAME = 'api.log'

$logsDir = Join-Path $ApiRoot 'logs'
$logPath = Join-Path $logsDir $LOG_FILE_NAME
$maxLogBytes = $MaxLogSizeMB * $BYTES_PER_MEGABYTE
$rotatedLogsToKeep = $KeepLogFiles
$script:logWriter = $null

function Open-LogWriter {
    New-Item -ItemType Directory -Force -Path $logsDir | Out-Null
    $script:logWriter = New-Object System.IO.StreamWriter($logPath, $true, [System.Text.Encoding]::UTF8)
    $script:logWriter.AutoFlush = $true
}

# Moves api.log aside (api-<date>.log) and deletes the oldest rotated files.
function Invoke-LogRotation {
    if ($script:logWriter) { $script:logWriter.Dispose(); $script:logWriter = $null }
    if (Test-Path -LiteralPath $logPath) {
        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        Move-Item -LiteralPath $logPath -Destination (Join-Path $logsDir "api-$stamp.log") -Force
    }
    Get-ChildItem -LiteralPath $logsDir -Filter 'api-*.log' |
        Sort-Object LastWriteTime -Descending |
        Select-Object -Skip $rotatedLogsToKeep |
        Remove-Item -Force
    Open-LogWriter
}

function Write-LogLine {
    param([string]$Message)
    if (-not $script:logWriter) { Open-LogWriter }
    if ($script:logWriter.BaseStream.Length -ge $maxLogBytes) { Invoke-LogRotation }
    $script:logWriter.WriteLine($Message)
    Write-Information $Message
}

function Write-ScriptLog {
    param([string]$Message)
    Write-LogLine ("[start-api] {0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $Message)
}

# Runs node with the given arguments from web-be, its output into the log.
# Returns the exit code.
function Invoke-NodeLogged {
    param([string[]]$Arguments)
    # Windows PowerShell turns native stderr lines into errors: never stop on them.
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $script:nodeExe @Arguments 2>&1 | ForEach-Object { Write-LogLine $_.ToString() }
        return $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previousPreference
    }
}

function Test-BuildIsStale {
    $mainFile = Join-Path $ApiRoot 'dist\main.js'
    if (-not (Test-Path -LiteralPath $mainFile)) { return $true }
    $builtAt = (Get-Item -LiteralPath $mainFile).LastWriteTimeUtc
    $newestSource = Get-ChildItem -LiteralPath (Join-Path $ApiRoot 'src') -Recurse -File |
        Sort-Object LastWriteTimeUtc -Descending |
        Select-Object -First 1
    $manifest = Get-Item -LiteralPath (Join-Path $ApiRoot 'package.json')
    return ($newestSource.LastWriteTimeUtc -gt $builtAt) -or ($manifest.LastWriteTimeUtc -gt $builtAt)
}

function Test-PortIsListening {
    param([int]$Port)
    $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    return $null -ne $listener
}

function Invoke-ApiOnce {
    param([string]$EnvPath, [int]$Port)

    if (Test-PortIsListening -Port $Port) {
        Write-ScriptLog "El puerto $Port ya esta en uso (otro API o el servidor de desarrollo). No se inicia."
        return 1
    }
    Write-ScriptLog "Iniciando el API en produccion (puerto $Port)."
    $exitCode = Invoke-NodeLogged -Arguments @("--env-file=$EnvPath", 'dist/main.js')
    Write-ScriptLog "El API termino con codigo $exitCode."
    return $exitCode
}

Set-Location -LiteralPath $ApiRoot
try {
    $script:nodeExe = Resolve-Executable -ExplicitPath $NodePath -CommandName 'node' `
        -FallbackPaths @("$env:ProgramFiles\nodejs\node.exe")
    $envPath = if ([System.IO.Path]::IsPathRooted($EnvFile)) { $EnvFile } else { Join-Path $ApiRoot $EnvFile }
    $envValues = Read-DotEnv -Path $envPath
    $port = if ($envValues['PORT']) { [int]$envValues['PORT'] } else { $DEFAULT_PORT }

    # Wins over the .env (node --env-file never overrides a variable already set).
    $env:NODE_ENV = 'production'
    # Plain log lines, without terminal colors.
    $env:NO_COLOR = '1'

    if ($Rebuild -or (Test-BuildIsStale)) {
        Write-ScriptLog 'Compilando web-be (nest build)...'
        $buildExit = Invoke-NodeLogged -Arguments @('node_modules/@nestjs/cli/bin/nest.js', 'build')
        if ($buildExit -ne 0) { throw "La compilacion fallo (codigo $buildExit). Revisa $logPath" }
    }

    if (-not $SkipMigrations) {
        Write-ScriptLog 'Aplicando migraciones pendientes...'
        $migrationExit = Invoke-NodeLogged -Arguments @(
            "--env-file=$envPath", 'node_modules/typeorm/cli.js', 'migration:run', '-d', 'dist/database/data-source.js')
        if ($migrationExit -ne 0) { throw "Las migraciones fallaron (codigo $migrationExit). Revisa $logPath" }
    }

    if (-not $Supervise) {
        exit (Invoke-ApiOnce -EnvPath $envPath -Port $port)
    }
    while ($true) {
        [void](Invoke-ApiOnce -EnvPath $envPath -Port $port)
        Write-ScriptLog "Reinicio en $RestartDelaySeconds s."
        Start-Sleep -Seconds $RestartDelaySeconds
    }
} catch {
    Write-ScriptLog "ERROR: $($_.Exception.Message)"
    exit 1
} finally {
    if ($script:logWriter) { $script:logWriter.Dispose() }
}
