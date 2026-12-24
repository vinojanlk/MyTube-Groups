param(
    [ValidateSet('chrome', 'firefox')]
    [string]$Browser = 'chrome'
)
$ErrorActionPreference = 'Stop'
$RootDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$ReleaseDir = Join-Path $RootDir 'release'
$IsMyTube = (Test-Path (Join-Path $RootDir 'build\content.js')) -and (Test-Path (Join-Path $RootDir 'dashboard.html'))

if ($IsMyTube) {
    $IncludeItems = @(
        'manifest.json',
        'dashboard.html',
        'build\background.js',
        'build\dashboard.js',
        'build\content.js',
        'build\content.css',
        'build\storage.js',
        'build\core.js',
        'icons'
    )
    $ZipName = "mytube-groups-$Browser.zip"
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

    # --- Rewrite manifest per browser so background block is valid ---
    if ($IsMyTube) {
        $ManifestPath = Join-Path $StagingDir 'manifest.json'
        $Manifest = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json
        $BgPath = 'build/background.js'
        if ($Browser -eq 'firefox') {
            $Manifest.background = [pscustomobject]@{ scripts = @($BgPath); type = 'module' }
            if (-not $Manifest.browser_specific_settings) {
                $Manifest | Add-Member -NotePropertyName browser_specific_settings -NotePropertyValue ([pscustomobject]@{ gecko = [pscustomobject]@{ id = 'mytubegroups@vinojanlk.github.io'; strict_min_version = '109.0' } })
            }
        } else {
            $Manifest.background = [pscustomobject]@{ service_worker = $BgPath; type = 'module' }
            if ($Manifest.PSObject.Properties.Name -contains 'browser_specific_settings') {
                $Manifest.PSObject.Properties.Remove('browser_specific_settings')
            }
        }
        ($Manifest | ConvertTo-Json -Depth 20) | Set-Content -LiteralPath $ManifestPath -Encoding UTF8
    }

    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    if (Test-Path $ZipPath) {
        Remove-Item -LiteralPath $ZipPath -Force
    }

    $FileStream = [System.IO.File]::Open(
        $ZipPath,
        [System.IO.FileMode]::CreateNew,
        [System.IO.FileAccess]::ReadWrite,
        [System.IO.FileShare]::None
    )
    try {
        $Archive = [System.IO.Compression.ZipArchive]::new(
            $FileStream,
            [System.IO.Compression.ZipArchiveMode]::Create,
            $false
        )
        try {
            foreach ($File in Get-ChildItem -LiteralPath $StagingDir -File -Recurse) {
                $EntryName = $File.FullName.Substring($StagingDir.Length + 1).Replace('\', '/')
                $Entry = $Archive.CreateEntry($EntryName, [System.IO.Compression.CompressionLevel]::Optimal)
                $InputStream = $File.OpenRead()
                $OutputStream = $Entry.Open()
                try {
                    $InputStream.CopyTo($OutputStream)
                } finally {
                    $OutputStream.Dispose()
                    $InputStream.Dispose()
                }
            }
        } finally {
            $Archive.Dispose()
        }
    } finally {
        $FileStream.Dispose()
    }

    $Archive = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
    try {
        $EntryNames = @($Archive.Entries | ForEach-Object { $_.FullName })
        if ($EntryNames -notcontains 'manifest.json') {
            throw 'The ZIP does not contain manifest.json at its root.'
        }
        if (@($EntryNames | Where-Object { $_ -match '\\' -or $_ -match '(^|/)META-INF/' -or $_ -match '\.zip$' }).Count -gt 0) {
            throw 'The ZIP contains a backslash path, META-INF entry, or nested ZIP.'
        }
        if ($IsMyTube -and $EntryNames -notcontains 'build/dashboard.js') {
            throw 'The ZIP does not contain the external dashboard module.'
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
