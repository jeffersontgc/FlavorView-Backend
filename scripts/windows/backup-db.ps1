<#
.SYNOPSIS
    Daily backup of the FlavorView database with pg_dump (custom format).

.DESCRIPTION
    Reads POSTGRES_HOST, POSTGRES_PORT, POSTGRES_USER, POSTGRES_PASSWORD and
    POSTGRES_DB from web-be/.env. The password only lives in PGPASSWORD inside
    this process and is never printed. Writes <db>-<date>.dump to -BackupDir
    and deletes the backups older than -RetentionDays. Its own log goes to
    web-be/logs/backup.log.

    Restore (to an empty database):
      pg_restore -h localhost -U <user> -d <db> --clean --if-exists <file>.dump

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows\backup-db.ps1
#>
[CmdletBinding()]
param(
    [string]$EnvFile = '.env',
    [string]$BackupDir = (Join-Path $env:USERPROFILE 'FlavorView-backups\db'),
    [ValidateRange(1, 365)][int]$RetentionDays = 14,
    # Folder with pg_dump.exe of PostgreSQL 18.
    [string]$PgBinDir = (Join-Path $env:ProgramFiles 'PostgreSQL\18\bin')
)

. (Join-Path $PSScriptRoot 'read-dotenv.ps1')
# Messages show in the console (Write-Information is silent by default)
$InformationPreference = 'Continue'

$REQUIRED_SETTINGS = @('POSTGRES_HOST', 'POSTGRES_PORT', 'POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB')
$logPath = Join-Path $ApiRoot 'logs\backup.log'

function Write-BackupLog {
    param([string]$Message)
    New-Item -ItemType Directory -Force -Path (Split-Path $logPath) | Out-Null
    $line = '{0:yyyy-MM-dd HH:mm:ss} {1}' -f (Get-Date), $Message
    Add-Content -LiteralPath $logPath -Value $line -Encoding UTF8
    Write-Information $line
}

$backupFile = $null
try {
    $envPath = if ([System.IO.Path]::IsPathRooted($EnvFile)) { $EnvFile } else { Join-Path $ApiRoot $EnvFile }
    $settings = Read-DotEnv -Path $envPath
    $missing = $REQUIRED_SETTINGS | Where-Object { -not $settings[$_] }
    if ($missing) { throw "Faltan en .env: $($missing -join ', ')" }

    $pgDump = Resolve-Executable -ExplicitPath (Join-Path $PgBinDir 'pg_dump.exe') -CommandName 'pg_dump'
    New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $backupFile = Join-Path $BackupDir ("{0}-{1}.dump" -f $settings['POSTGRES_DB'], $stamp)

    $env:PGPASSWORD = $settings['POSTGRES_PASSWORD']
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $dumpOutput = & $pgDump --host $settings['POSTGRES_HOST'] --port $settings['POSTGRES_PORT'] `
        --username $settings['POSTGRES_USER'] --dbname $settings['POSTGRES_DB'] `
        --format custom --no-password --file $backupFile 2>&1
    $dumpExit = $LASTEXITCODE
    $ErrorActionPreference = $previousPreference
    if ($dumpExit -ne 0) {
        throw "pg_dump fallo (codigo $dumpExit): $($dumpOutput -join ' ')"
    }

    $sizeMegabytes = [math]::Round((Get-Item -LiteralPath $backupFile).Length / 1MB, 1)
    Write-BackupLog "Respaldo creado: $backupFile ($sizeMegabytes MB)"

    $cutoff = (Get-Date).AddDays(-$RetentionDays)
    $expired = Get-ChildItem -LiteralPath $BackupDir -Filter '*.dump' | Where-Object { $_.LastWriteTime -lt $cutoff }
    foreach ($file in $expired) {
        Remove-Item -LiteralPath $file.FullName -Force
        Write-BackupLog "Respaldo antiguo borrado: $($file.Name)"
    }
} catch {
    # A half-written dump is not a backup.
    if ($backupFile -and (Test-Path -LiteralPath $backupFile)) { Remove-Item -LiteralPath $backupFile -Force }
    Write-BackupLog "ERROR: $($_.Exception.Message)"
    exit 1
} finally {
    Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
}
