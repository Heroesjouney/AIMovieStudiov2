$ErrorActionPreference = 'Stop'
$root = if ($env:AIMOVIE_ROOT) { $env:AIMOVIE_ROOT } else { (Resolve-Path "$PSScriptRoot/../../../..").Path }
$python = Join-Path $root '.venv\Scripts\python.exe'
$backend = Join-Path $root 'backend'
$runtime = Join-Path (Split-Path $PSScriptRoot) 'runtime'
$health = 'http://127.0.0.1:8001/health'
function Get-StudioHealth {
    try {
        $result = Invoke-RestMethod -Uri $health -TimeoutSec 2 -MaximumRedirection 0
    } catch {
        return $null
    }
    if ($result.service -ne 'AI Movie Studio 2' -or $result.status -ne 'healthy') {
        throw 'Unexpected service on port 8001'
    }
    return $result
}
$running = Get-StudioHealth
if ($running) {
    $running | ConvertTo-Json -Compress
    exit 0
}
if (Get-NetTCPConnection -LocalPort 8001 -State Listen -ErrorAction SilentlyContinue) {
    throw 'Port 8001 is occupied. Check the existing service.'
}
if (!(Test-Path -LiteralPath $python) -or !(Test-Path -LiteralPath (Join-Path $backend 'main.py'))) {
    throw 'Studio installation missing. Check AIMOVIE_ROOT.'
}
New-Item -ItemType Directory -Path $runtime -Force | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$log = Join-Path $runtime "backend-$stamp"
$server = Start-Process -FilePath $python -ArgumentList @('main.py','serve','--host','127.0.0.1','--port','8001') -WorkingDirectory $backend -WindowStyle Hidden -RedirectStandardOutput "$log.out" -RedirectStandardError "$log.err" -PassThru
$deadline = (Get-Date).AddSeconds(60)
while ((Get-Date) -lt $deadline) {
    if ($server.HasExited) { throw "Backend exited. See $log.err" }
    $running = Get-StudioHealth
    if ($running) {
        [pscustomobject]@{ pid=$server.Id; health=$running; log=$log } | ConvertTo-Json -Compress
        exit 0
    }
    Start-Sleep -Milliseconds 500
}
throw "Backend readiness timed out. See $log.err"