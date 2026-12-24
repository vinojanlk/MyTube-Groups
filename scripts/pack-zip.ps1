param(
    [ValidateSet('chrome', 'firefox')]
    [string]$Browser = 'chrome'
)

$ErrorActionPreference = 'Stop'
$RootDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

python "$RootDir\scripts\pack.py" $Browser

if ($LASTEXITCODE -ne 0) {
    throw "pack.py failed for browser '$Browser' with exit code $LASTEXITCODE"
}

Write-Host "Packaging complete via scripts/pack.py" -ForegroundColor Green
