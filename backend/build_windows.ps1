$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$python = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $python)) {
    $pythonCommand = Get-Command python -ErrorAction Stop
    $python = $pythonCommand.Source
}

Push-Location (Join-Path $projectRoot "frontend")
try {
    npm ci
    if ($LASTEXITCODE -ne 0) { throw "npm ci is mislukt." }

    npm run build
    if ($LASTEXITCODE -ne 0) { throw "De frontendbuild is mislukt." }
}
finally {
    Pop-Location
}

Push-Location $projectRoot
try {
    & $python -m PyInstaller --noconfirm --clean --distpath backend\dist --workpath backend\build backend\PBG.spec
    if ($LASTEXITCODE -ne 0) { throw "De executable-build is mislukt." }

    $bundle = Join-Path $projectRoot "backend\dist\PBG"
    $runtimeSource = Join-Path $bundle "PBG_runtime"
    $runtimeDestination = Join-Path $projectRoot "PBG_runtime"
    if (-not (Test-Path (Join-Path $bundle "PBG.exe")) -or -not (Test-Path $runtimeSource)) {
        throw "De executablebundel is niet volledig."
    }

    if (Test-Path $runtimeDestination) {
        Remove-Item -LiteralPath $runtimeDestination -Recurse -Force
    }
    Copy-Item -LiteralPath $runtimeSource -Destination $runtimeDestination -Recurse
    Copy-Item -LiteralPath (Join-Path $bundle "PBG.exe") -Destination (Join-Path $projectRoot "PBG.exe") -Force
}
finally {
    Pop-Location
}

Write-Output "PBG is gebouwd: PBG.exe (ondersteunende bestanden staan in PBG_runtime)."
