param(
    [switch]$Install,
    [ValidateRange(1024, 65535)][int]$Port = 3001
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$shell = New-Object -ComObject WScript.Shell

if ($Install) {
    $desktop = [Environment]::GetFolderPath('DesktopDirectory')
    $path = Join-Path $desktop 'Aether.lnk'
    $shortcut = $shell.CreateShortcut($path)
    if ((Test-Path -LiteralPath $path) -and !$shortcut.Arguments.Contains($PSCommandPath)) {
        throw "Another shortcut already exists at $path."
    }
    $shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $shortcut.Arguments = "-NoLogo -NoProfile -NonInteractive -File `"$PSCommandPath`" -Port $Port"
    $shortcut.WorkingDirectory = $root
    $shortcut.IconLocation = (Join-Path $root 'src\app\favicon.ico') + ',0'
    $shortcut.Description = 'Open Aether with the imported FAA registry'
    $shortcut.WindowStyle = 7
    $shortcut.Save()
    Write-Output "Installed $path"
    return
}

function Test-AetherReady {
    try {
        $reply = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 20 -MaximumRedirection 0
    } catch [System.Net.WebException] {
        if ($_.Exception.Status -eq [System.Net.WebExceptionStatus]::ConnectFailure) { return $false }
        throw
    }
    if ($reply.Headers['X-Aether-Preview'] -ne 'registry' -or ($reply.Content | ConvertFrom-Json).status -ne 'ready') {
        throw "Port $Port is not serving the local Aether registry. Close the other server before trying again."
    }
    return $true
}

# A second double-click must not start another writer against the embedded database.
$first = $false
$lock = [Threading.Mutex]::new($true, 'Local\AetherRegistryLaunch', [ref]$first)
try {
    if (!$first) { return }
    if (!(Test-AetherReady)) {
        $store = Join-Path $root 'pgdata-registry'
        if (!(Test-Path -LiteralPath (Join-Path $store 'PG_VERSION') -PathType Leaf)) {
            throw 'The registry is missing. Run npm run registry:init in the Aether project first.'
        }
        if (!(Test-Path -LiteralPath (Join-Path $root 'node_modules\next\dist\bin\next'))) {
            throw 'Next.js is missing. Run npm ci in the Aether project first.'
        }
        $configs = Get-ChildItem -LiteralPath $root -File -Force -Filter '.env*' |
            Where-Object Name -In '.env', '.env.local', '.env.development', '.env.development.local'
        if ($env:DATABASE_URL -or ($configs | Select-String -Quiet -Pattern '^\s*(export\s+)?DATABASE_URL\s*[:=]')) {
            throw 'DATABASE_URL is configured. The desktop shortcut only starts the local registry.'
        }
        $env:AETHER_DATA_MODE = 'registry'
        $env:PGLITE_DIR = $store
        $env:SYNC_INTERVAL_MIN = '0'
        $env:NEXT_TELEMETRY_DISABLED = '1'
        $env:NODE_ENV = 'development'
        $server = Start-Process -FilePath (Get-Command npm.cmd).Source -ArgumentList "run dev -- --port $Port" `
            -WorkingDirectory $root -WindowStyle Minimized -PassThru
        $deadline = [DateTime]::UtcNow.AddSeconds(60)
        do {
            Start-Sleep -Milliseconds 400
            if ($server.HasExited) { throw "The registry server stopped before startup. Check the Aether project at $root." }
            if ([DateTime]::UtcNow -gt $deadline) { throw 'Startup timed out. Check the minimized server window.' }
        } until (Test-AetherReady)
    }
    Start-Process -FilePath "http://localhost:$Port/"
} catch {
    $null = $shell.Popup($_.Exception.Message, 0, 'Aether could not open', 16)
    exit 1
} finally {
    if ($first) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
