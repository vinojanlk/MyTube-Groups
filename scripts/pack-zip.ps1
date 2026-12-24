<#
.SYNOPSIS
    Packages the MyTube-Groups browser extension into a clean release ZIP file.
#>

$ErrorActionPreference = 'Stop'
$RootDir = "C:\Users\VinoJan\Desktop\New folder\Extension\youtube_subscription_groups-18.12.27"
Set-Location $RootDir

$ReleaseDir = Join-Path $RootDir 'release'
$StagingDir = Join-Path $RootDir 'temp_staging'

if (Test-Path $ReleaseDir) {
    Remove-Item $ReleaseDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $ReleaseDir | Out-Null

if (Test-Path $StagingDir) {
    Remove-Item $StagingDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $StagingDir | Out-Null

Write-Host "Staging extension files..." -ForegroundColor Cyan

# Files and directories to include
$IncludeItems = @(
    'manifest.json',
    'build',
    'icon',
    'popup',
    'pockettube-app',
    '_locales',
    'purify2.min.js',
    'purify2.min.js.LICENSE.txt',
    'mozilla-recommendation.json'
)

foreach ($item in $IncludeItems) {
    $srcPath = Join-Path $RootDir $item
    if (Test-Path $srcPath) {
        Copy-Item -Path $srcPath -Destination $StagingDir -Recurse -Force
        Write-Host "  Included: $item" -ForegroundColor Green
    } else {
        Write-Warning "  Warning: Item not found: $item"
    }
}

# Clean junk files from staging
Get-ChildItem -Path $StagingDir -Recurse -Include '.DS_Store', 'Thumbs.db', 'desktop.ini', '.git*' | Remove-Item -Force -ErrorAction SilentlyContinue

$ZipName = "mytube-groups-v18.12.27.zip"
$ZipPath = Join-Path $ReleaseDir $ZipName

Write-Host "Creating archive: $ZipPath..." -ForegroundColor Cyan

if (Test-Path $ZipPath) {
    Remove-Item $ZipPath -Force
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($StagingDir, $ZipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)

# Clean up staging directory
Remove-Item $StagingDir -Recurse -Force

Write-Host "Packaging complete! Archive created at: $ZipPath" -ForegroundColor Green

# Verify ZIP contents
Write-Host "Verifying ZIP entries (depth 1 check):" -ForegroundColor Cyan
$zip = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
foreach ($entry in $zip.Entries) {
    if ($entry.FullName -match '\.DS_Store|Thumbs\.db|\.git') {
        Write-Error "Found disallowed junk file in ZIP: $($entry.FullName)"
    }
    Write-Host "  - $($entry.FullName)"
}
$zip.Dispose()
Write-Host "ZIP verification successful!" -ForegroundColor Green
