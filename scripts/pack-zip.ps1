$ErrorActionPreference = 'Stop'
$RootDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$ReleaseDir = Join-Path $RootDir 'release'
$IsMyTube = (Test-Path (Join-Path $RootDir 'build\content.js')) -and (Test-Path (Join-Path $RootDir 'dashboard.html'))

if ($IsMyTube) {
    $IncludeItems = @(
        'manifest.json',
        'dashboard.html',
        'build\background.js',
        'build\content.js',
        'build\content.css',
        'build\storage.js',
        'icons'
    )
    $ZipName = 'mytube-groups-verified.zip'
} else {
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
    $ZipName = 'youtube-subscription-groups-verified.zip'
}

if (-not (Test-Path (Join-Path $RootDir 'manifest.json'))) {
    throw "manifest.json was not found in $RootDir"
}

$StagingDir = Join-Path $RootDir ('.pack-staging-' + [Guid]::NewGuid().ToString('N'))
$ZipPath = Join-Path $ReleaseDir $ZipName

try {
    New-Item -ItemType Directory -Force -Path $StagingDir | Out-Null
    New-Item -ItemType Directory -Force -Path $ReleaseDir | Out-Null

    foreach ($item in $IncludeItems) {
        $SourcePath = Join-Path $RootDir $item
        if (-not (Test-Path $SourcePath)) {
            throw "Required package item was not found: $SourcePath"
        }

        $DestinationPath = Join-Path $StagingDir $item
        $DestinationParent = Split-Path -Parent $DestinationPath
        New-Item -ItemType Directory -Force -Path $DestinationParent | Out-Null
        Copy-Item -Path $SourcePath -Destination $DestinationPath -Recurse -Force
    }

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    if (Test-Path $ZipPath) {
        Remove-Item -LiteralPath $ZipPath -Force
    }
    [System.IO.Compression.ZipFile]::CreateFromDirectory(
        $StagingDir,
        $ZipPath,
        [System.IO.Compression.CompressionLevel]::Optimal,
        $false
    )

    $Archive = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
    try {
        $EntryNames = @($Archive.Entries | ForEach-Object { $_.FullName })
        if ($EntryNames -notcontains 'manifest.json') {
            throw 'The ZIP does not contain manifest.json at its root.'
        }
        if (@($EntryNames | Where-Object { $_ -match '(^|/)META-INF/' -or $_ -match '\.zip$' }).Count -gt 0) {
            throw 'The ZIP contains a disallowed META-INF entry or nested ZIP.'
        }
    } finally {
        $Archive.Dispose()
    }

    Write-Host "ZIP verification successful: $ZipPath" -ForegroundColor Green
} finally {
    if (Test-Path $StagingDir) {
        Remove-Item -LiteralPath $StagingDir -Recurse -Force
    }
}
