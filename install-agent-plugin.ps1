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
  Write-Output '-Uninstall downloads a newer uninstaller when the installed one is older or an operation is unfinished;'
  Write-Output 'otherwise, or if it cannot, it uses the installed one.'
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
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'missing prerequisite: node. Nothing was removed.' }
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
function Get-UninstallerRevision([string]$path) {
  $found = Select-String -LiteralPath $path -Pattern 'skill-heaven-uninstaller/(\d+)' | Select-Object -First 1
  if ($found) { [int]$found.Matches[0].Groups[1].Value } else { 0 }
}
function Invoke-InstalledUninstaller([string]$why) {
  $installed = Join-Path $installHome 'install-profile.mjs'
  Write-Warning "$why; using the installed uninstaller."
  if (-not (Select-String -LiteralPath $installed -Pattern 'removeMarketplace' -Quiet)) {
    Write-Warning 'The older uninstaller may leave the gaia-skill-heaven marketplace entry behind. To remove it: claude plugin marketplace remove gaia-skill-heaven (Codex: codex plugin marketplace remove gaia-skill-heaven)'
  }
  & node $installed @arguments
  if ($LASTEXITCODE -ne 0) { throw 'Skill Heaven uninstall failed' }
}
$required = if ($Uninstall) { @('node') } else { @('node','git') }
foreach ($tool in $required) { if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "missing prerequisite: $tool. Nothing was installed." } }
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
if ($nodeMajor -lt 22) {
  if ($Uninstall) { Invoke-InstalledUninstaller 'Node is older than 22'; return }
  throw 'Node 22+ is required. Nothing was installed.'
}
$sourceRef = if ($env:SKILL_HEAVEN_REF) { $env:SKILL_HEAVEN_REF } else { 'main' }
$sourceArchive = if ($env:SKILL_HEAVEN_ARCHIVE_URL) { $env:SKILL_HEAVEN_ARCHIVE_URL } else { "https://codeload.github.com/gaia-research/gaia-skill-heaven/zip/$sourceRef" }
$work = Join-Path ([IO.Path]::GetTempPath()) ('skill-heaven-install-' + [guid]::NewGuid().ToString('N'))
try {
  New-Item -ItemType Directory -Path $work | Out-Null
  if (-not $Quiet) {
    if ($Uninstall) { Write-Output "Fetching a newer Skill Heaven uninstaller ($sourceRef) ..." }
    else { Write-Output '[1/4] Checking prerequisites...'; Write-Output "[2/4] Fetching Skill Heaven Agent Plugin ($sourceRef) ..." }
  }
  $archive = Join-Path $work 'source.zip'
  $archiveUri = $null
  try {
    if (Test-Path -LiteralPath $sourceArchive) {
      Copy-Item -LiteralPath $sourceArchive -Destination $archive -Force
    } elseif ([System.Uri]::TryCreate($sourceArchive, [System.UriKind]::Absolute, [ref]$archiveUri) -and $archiveUri.IsFile) {
      Copy-Item -LiteralPath $archiveUri.LocalPath -Destination $archive -Force
    } else {
      Invoke-WebRequest -Uri $sourceArchive -OutFile $archive -UseBasicParsing
    }
    if (-not $Quiet -and -not $Uninstall) { Write-Output '[3/4] Extracting plugin archive...' }
    $extract = Join-Path $work 'source'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory($archive, $extract)
    $dirs = @(Get-ChildItem -LiteralPath $extract -Directory -Force)
    if ($dirs.Count -ne 1) { throw 'Unexpected source archive layout. Nothing was installed.' }
    $source = $dirs[0].FullName
    $helper = [IO.Path]::Combine($source, 'scripts', 'install-profile.mjs')
    if (-not (Test-Path -LiteralPath $helper)) { throw 'source archive is missing scripts/install-profile.mjs. Nothing was installed.' }
  } catch {
    if (-not $Uninstall) { throw }
    Invoke-InstalledUninstaller 'Could not download a newer one'
    return
  }
  if ($Uninstall) {
    $new = Get-UninstallerRevision $helper
    if ($new -eq 0 -or $new -lt (Get-UninstallerRevision (Join-Path $installHome 'install-profile.mjs'))) { Invoke-InstalledUninstaller 'The downloaded one is not newer'; return }
    & node $helper @arguments
    if ($LASTEXITCODE -ne 0) { throw 'Skill Heaven uninstall failed' }
    return
  }
  if (-not $Quiet) { Write-Output '[4/4] Staging portable Agent Plugin artifact...' }
  & node $helper --source $source @arguments
  if ($LASTEXITCODE -ne 0) { throw 'Skill Heaven profile installation failed; inspect host output, then retry.' }
} finally {
  if (Test-Path $work) { Remove-Item -LiteralPath $work -Recurse -Force }
}
