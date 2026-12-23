# Portable Agent Plugin profiles (Windows PowerShell). Same generated Node
# helper as POSIX; no duplicated host registration/compatibility table.
[CmdletBinding()]
param(
  [Alias('Profile')][string]$InstallProfile,
  [string]$Harness,
  [switch]$Register,
  [switch]$Uninstall,
  [switch]$PrintPath,
  [switch]$Quiet,
  [switch]$Help
)
$ErrorActionPreference = 'Stop'
if ($InstallProfile -and ($InstallProfile -notin @('core','full'))) {
  throw "Profile must be 'core' or 'full' (got '$InstallProfile'). Nothing was installed."
}
if ($Harness -and ($Harness -notin @('claude','pi','codex','hermes','grok','agy','other'))) {
  throw "Harness must be one of claude, pi, codex, hermes, grok, agy, other (got '$Harness'). Nothing was installed."
}
$defaultHome = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'gaia-skill-heaven-agent-plugin' } else { Join-Path $HOME '.local/share/gaia-skill-heaven-agent-plugin' }
$installHome = if ($env:SKILL_HEAVEN_PLUGIN_HOME) { $env:SKILL_HEAVEN_PLUGIN_HOME } else { $defaultHome }
if ($Help) {
  Write-Output 'Skill Heaven Agent Plugin - Core / Full'
  Write-Output 'Usage: .\install-agent-plugin.ps1 -Profile core|full -Harness claude|pi|codex|hermes|grok|agy [-Register]'
  Write-Output 'Core: runtime only. Full: Core + native console. No harness binaries; launchers are optional and separate.'
  Write-Output 'Default: Core fresh; preserves the recorded profile on repeat installs. Full requires a harness.'
  Write-Output '-Register runs the host plugin manager. Without it: stage only, exact next commands printed.'
  Write-Output 'Registered Full -> Core requires -Register. It removes the console, except on Claude Code, where it'
  Write-Output 'is turned off and stays installed so its saved options survive. -Uninstall [-Register] removes the install.'
  return
}
if ($PrintPath) { Write-Output ([IO.Path]::Combine($installHome, 'marketplace', 'plugins', 'skill-heaven')); return }
$arguments = @('--home', $installHome)
if ($InstallProfile) { $arguments += @('--profile', $InstallProfile) }
if ($Harness) { $arguments += @('--harness', $Harness) }
if ($Register) { $arguments += '--register' }
if ($Quiet) { $arguments += '--quiet' }
if ($Uninstall) {
  if (-not (Test-Path $installHome)) { Write-Output "Skill Heaven Agent Plugin is not installed at $installHome"; return }
  if (-not (Test-Path (Join-Path $installHome '.skill-heaven-agent-plugin-install')) -or -not (Test-Path (Join-Path $installHome 'install-profile.mjs'))) { throw "refusing to remove unverified directory: $installHome" }
  $arguments += '--uninstall'
  # An older helper, or an unfinished operation it may refuse, needs the current one.
  $installed = Join-Path $installHome 'install-profile.mjs'
  $receipt = Join-Path $installHome 'profile.json'
  $needsCurrent = -not (Select-String -LiteralPath $installed -Pattern 'removeMarketplace' -Quiet) -or ((Test-Path $receipt) -and (Select-String -LiteralPath $receipt -Pattern '"transaction"' -Quiet))
  if (-not $needsCurrent) {
    & node $installed @arguments
    if ($LASTEXITCODE -ne 0) { throw 'Skill Heaven uninstall failed' }
    return
  }
}
foreach ($tool in @('node','git')) { if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "missing prerequisite: $tool. Nothing was installed." } }
$nodeMajor = 0
try {
  $ErrorActionPreference = 'Continue'
  $nodeVerRaw = (& node --version 2>$null) -replace '^v', ''
  $ErrorActionPreference = 'Stop'
  $nodeVerParts = $nodeVerRaw -split '\.'
  if ($nodeVerParts[0] -match '^\d+$') { $nodeMajor = [int]$nodeVerParts[0] }
} catch {
  $ErrorActionPreference = 'Stop'
  $nodeMajor = 0
}
if ($nodeMajor -lt 22) { throw 'Node 22+ is required. Nothing was installed.' }
$sourceRef = if ($env:SKILL_HEAVEN_REF) { $env:SKILL_HEAVEN_REF } else { 'main' }
$sourceArchive = if ($env:SKILL_HEAVEN_ARCHIVE_URL) { $env:SKILL_HEAVEN_ARCHIVE_URL } else { "https://codeload.github.com/gaia-research/gaia-skill-heaven/zip/$sourceRef" }
$work = Join-Path ([IO.Path]::GetTempPath()) ('skill-heaven-install-' + [guid]::NewGuid().ToString('N'))
try {
  New-Item -ItemType Directory -Path $work | Out-Null
  if (-not $Quiet) { Write-Output '[1/4] Checking prerequisites...'; Write-Output "[2/4] Fetching Skill Heaven Agent Plugin ($sourceRef) ..." }
  $archive = Join-Path $work 'source.zip'
  $archiveUri = $null
  if (Test-Path -LiteralPath $sourceArchive) {
    Copy-Item -LiteralPath $sourceArchive -Destination $archive -Force
  } elseif ([System.Uri]::TryCreate($sourceArchive, [System.UriKind]::Absolute, [ref]$archiveUri) -and $archiveUri.IsFile) {
    Copy-Item -LiteralPath $archiveUri.LocalPath -Destination $archive -Force
  } else {
    try { Invoke-WebRequest -Uri $sourceArchive -OutFile $archive -UseBasicParsing }
    catch {
      if (-not $Uninstall) { throw }
      Write-Warning 'Could not download the current uninstaller; using the installed one.'
      & node (Join-Path $installHome 'install-profile.mjs') @arguments
      if ($LASTEXITCODE -ne 0) { throw 'Skill Heaven uninstall failed' }
      return
    }
  }
  if (-not $Quiet) { Write-Output '[3/4] Extracting plugin archive...' }
  $extract = Join-Path $work 'source'
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::ExtractToDirectory($archive, $extract)
  $dirs = @(Get-ChildItem -LiteralPath $extract -Directory -Force)
  if ($dirs.Count -ne 1) { throw 'Unexpected source archive layout. Nothing was installed.' }
  $source = $dirs[0].FullName
  $helper = [IO.Path]::Combine($source, 'scripts', 'install-profile.mjs')
  if (-not (Test-Path -LiteralPath $helper)) { throw 'source archive is missing scripts/install-profile.mjs. Nothing was installed.' }
  if (-not $Quiet) { Write-Output '[4/4] Staging portable Agent Plugin artifact...' }
  & node $helper --source $source @arguments
  if ($LASTEXITCODE -ne 0) { throw 'Skill Heaven profile installation failed; inspect host output, then retry.' }
} finally {
  if (Test-Path $work) { Remove-Item -LiteralPath $work -Recurse -Force }
}
