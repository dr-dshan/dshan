param(
  [Parameter(Mandatory = $true)]
  [string] $Repository
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path -LiteralPath $Repository).ProviderPath
$root = git -C $repo rev-parse --show-toplevel
if ($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($root) -ne $repo) {
  throw 'Provide the Git repository root.'
}
$workflow = Join-Path $repo '.github/workflows/pages.yml'
if (!(Test-Path -LiteralPath $workflow) -or !(Test-Path -LiteralPath (Join-Path $repo 'research-aed.css'))) {
  throw 'This repository does not match the AED Lab public site layout.'
}

$paths = @(
  'index.html', 'news.html', 'news-post.html', 'people.html', 'people_old.html',
  'publications.html', 'research.html', 'research-interconversion.html',
  'research-magnetic-materials.html', 'research-mram.html',
  'research-probabilistic-computing.html', 'research-spin-orbitronics.html',
  'Publications/Peerreviewed/publication.html', 'Publications/Talks/presentations.html',
  'Publications/book chapter/book_chapters.html',
  'Publications/inpreparation/preparation_and_submitted.html',
  'site-typography.css', 'research-outputs.js', 'data/research-outputs.json',
  'fonts/ibm-plex-sans-greek.woff2', 'fonts/ibm-plex-sans-latin-ext.woff2',
  'fonts/ibm-plex-sans-latin.woff2', 'fonts/IBM-Plex-Sans-OFL.txt',
  'fonts/source-serif-4-greek.woff2', 'fonts/source-serif-4-latin-ext.woff2',
  'fonts/source-serif-4-latin.woff2', 'fonts/Source-Serif-4-OFL.txt'
)

$repoPrefix = $repo.TrimEnd('\') + '\'
foreach ($relative in $paths) {
  $inputFile = Join-Path $PSScriptRoot $relative
  $outputFile = [IO.Path]::GetFullPath((Join-Path $repo $relative))
  if (!(Test-Path -LiteralPath $inputFile -PathType Leaf) -or
      !$outputFile.StartsWith($repoPrefix, [StringComparison]::OrdinalIgnoreCase) -or
      !(Test-Path -LiteralPath (Split-Path -Parent $outputFile) -PathType Container) -and !$relative.StartsWith('fonts/')) {
    throw "Check the package and target path for $relative."
  }
}
$changes = git -C $repo status --porcelain -- @paths
if ($LASTEXITCODE -ne 0 -or $changes) {
  throw 'Commit or back up existing edits to affected public files before applying this package.'
}
foreach ($relative in $paths) {
  if ($relative.EndsWith('.html')) {
    $headHash = git -C $repo rev-parse "f016f03:$relative"
    if ($LASTEXITCODE -ne 0) { throw "Package base commit f016f03 is required for $relative." }
    $currentHash = git -C $repo hash-object -- $relative
    if ($LASTEXITCODE -ne 0 -or $currentHash -ne $headHash) {
      throw "This package would overwrite a newer version of $relative. Merge that file manually."
    }
  }
}
foreach ($relative in $paths | Where-Object { !$_.EndsWith('.html') }) {
  if (Test-Path -LiteralPath (Join-Path $repo $relative)) {
    throw "This package would replace an existing $relative. Merge it manually."
  }
}

$duplicate = Join-Path $repo 'WEBSITE_UPLOAD'
if (Test-Path -LiteralPath $duplicate) {
  $item = Get-Item -LiteralPath $duplicate -Force
  if ($item.FullName -ne $duplicate -or !$item.PSIsContainer -or
      ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Check the WEBSITE_UPLOAD folder before archiving it.'
  }
  $archive = Join-Path (Split-Path -Parent $repo) ("{0}-WEBSITE_UPLOAD-backup-{1}" -f (Split-Path -Leaf $repo), (Get-Date -Format 'yyyyMMdd-HHmmss'))
  if ([IO.Path]::GetFullPath($archive).StartsWith($repoPrefix, [StringComparison]::OrdinalIgnoreCase) -or
      (Test-Path -LiteralPath $archive)) {
    throw 'The archive must be a new folder beside the repository.'
  }
  Move-Item -LiteralPath $duplicate -Destination $archive
  Write-Output "Archived WEBSITE_UPLOAD to $archive"
}
New-Item -ItemType Directory -Path (Join-Path $repo 'fonts') -Force | Out-Null
foreach ($relative in $paths) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot $relative) -Destination (Join-Path $repo $relative)
}
git -C $repo status --short


