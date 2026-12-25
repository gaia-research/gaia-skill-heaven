# Skill Heaven installer for the Skill Zero launcher doors (Windows PowerShell).
# Installs source-built doors under one user-owned directory, then registers the
# Claude plugin (which bundles its own summon engine) when Claude Code is already
# available. It never installs a harness.

[CmdletBinding()]
param(
  [switch]$Uninstall,
  [switch]$Help,
  [switch]$Onboarding,
  [switch]$NonInteractive
)

$ErrorActionPreference = 'Stop'

$PROGRAM = "gaia-skill-heaven-install"
$DEFAULT_HOME = if ($env:LOCALAPPDATA) {
  Join-Path $env:LOCALAPPDATA "gaia-skill-heaven"
} elseif ($env:USERPROFILE) {
  Join-Path $env:USERPROFILE ".local\share\gaia-skill-heaven"
} else {
  Join-Path $HOME ".local\share\gaia-skill-heaven"
}
$INSTALL_HOME = if ($env:SKILL_HEAVEN_HOME) { $env:SKILL_HEAVEN_HOME } else { $DEFAULT_HOME }
$BIN_DIR = Join-Path $INSTALL_HOME "bin"
$USER_BIN = if ($env:USERPROFILE) {
  Join-Path $env:USERPROFILE ".local\bin"
} else {
  Join-Path $HOME ".local\bin"
}
$USER_BIN_LINKS = Join-Path $INSTALL_HOME ".user-bin-links"
$PATH_MANAGED = Join-Path $INSTALL_HOME ".path-managed"
$SOURCE_REF = if ($env:SKILL_HEAVEN_REF) { $env:SKILL_HEAVEN_REF } else { "main" }
$SOURCE_ARCHIVE = if ($env:SKILL_HEAVEN_ARCHIVE_URL) {
  $env:SKILL_HEAVEN_ARCHIVE_URL
} else {
  "https://codeload.github.com/gaia-research/gaia-skill-heaven/zip/$SOURCE_REF"
}
$PLUGIN_ID = "skill-heaven@gaia-skill-heaven"
$MARKETPLACE = "gaia-skill-heaven"
$PLUGIN_MANAGED = Join-Path $INSTALL_HOME ".claude-plugin-managed"
$MARKETPLACE_MANAGED = Join-Path $INSTALL_HOME ".claude-marketplace-managed"

function Say-Message {
  param([string]$Message)
  Write-Host $Message
}

function Test-InteractiveInstall {
  # The installer never prompts; this only picks the closing wording (#147).
  if ($NonInteractive -or $env:SKILL_HEAVEN_NONINTERACTIVE -or $env:CI) { return $false }
  try { return (-not [Console]::IsOutputRedirected) } catch { return $false }
}

function Show-Onboarding {
  Say-Message ""
  Say-Message "== Skill Heaven: first run =="
  Say-Message "Installed:"
  Say-Message "  claude-zero (the Claude Code door) and its sibling doors, as launchers under $INSTALL_HOME;"
  Say-Message "  the bundled summon engine; $INSTALL_HOME\uninstall.ps1."
  Say-Message "  The Claude plugin (/summon, /skill-zero, /skill-heaven, /skill-hell, /skill-ultra) is"
  Say-Message "  registered only when a working claude is on PATH (see the plugin line above)."
  Say-Message "Not installed:"
  Say-Message "  Claude Code or any other harness; no edits to your Claude config, settings or skills; no daemons."
  Say-Message "Default: the zero rung (Skill Zero: zero skills, zero skill entropy, /summon available)."
  Say-Message "  Ladder, one line: zero . low . med . high . xhigh . max . ultra"
  Say-Message "  zero = Skill Zero; low|med = /skill-heaven (converge); high|xhigh|max = /skill-hell (explore);"
  Say-Message "  ultra = /skill-ultra. A session sits at exactly one rung. Nothing refuses."
  Say-Message "First command:"
  Say-Message "  claude-zero                   # launch Claude Code at the zero rung"
  Say-Message "  claude-zero --print           # dry run: the exact claude command, flags and manifest; no model call"
  Say-Message "Reduced tools (optional, this session only, nothing saved):"
  Say-Message "  claude-zero --tools minimal --print   # preview: built-in tools cut to Read,Grep,Glob,Skill"
  Say-Message "  claude-zero --tools minimal           # launch that way; MCP tools (the summon tool) are unchanged"
  Say-Message "  claude-zero --remove-tools Bash,WebFetch      # drop named built-in tools"
  Say-Message "  claude-zero --remove-tools mcp__skill-summon__summon   # drops summon: /summon stops working, with a warning"
  Say-Message "  Built-in tools and MCP tools are separate surfaces: --tools only reduces built-ins."
  Say-Message "Change or reverse it: launch again without --tools/--remove-tools. The choice is never stored."
  Say-Message "Uninstall:"
  Say-Message "  $INSTALL_HOME\uninstall.ps1"
  if (Test-InteractiveInstall) {
    Say-Message "Try it now: run  claude-zero --print  first, then  claude-zero"
  } else {
    Say-Message "Non-interactive install: no prompts were used. Copy the commands above as needed."
  }
}

function Fail-Installation {
  param([string]$Message)
  Write-Error "${PROGRAM}: $Message"
  exit 1
}

function Show-Usage {
  @"
Usage: irm https://gaia-research.github.io/gaia-skill-heaven/install.ps1 | iex
       .\install.ps1 -Uninstall
       .\install.ps1 -Onboarding        print the first-run guide only (no install)
       .\install.ps1 -NonInteractive    force the no-TTY wording (also: SKILL_HEAVEN_NONINTERACTIVE=1, CI)

Installs the five Skill Zero launcher doors (claude-zero is the verified door; the others are launcher prototypes) and the Claude
plugin (/summon, /skill-zero, /skill-heaven, /skill-hell, /skill-ultra) when the
user's own claude binary is on PATH. The plugin bundles its own summon engine -
no external package is installed. No harness is installed. Set SKILL_HEAVEN_HOME
to override:
  $INSTALL_HOME
"@
}

# Runs a program from PATH. A .cmd goes through cmd.exe, which would otherwise look for the node it
# names in the current folder first.
function Invoke-FromPath {
  $previous = $env:NoDefaultCurrentDirectoryInExePath
  $env:NoDefaultCurrentDirectoryInExePath = '1'
  $rest = @($args | Select-Object -Skip 1)
  try { & $args[0] @rest } finally { $env:NoDefaultCurrentDirectoryInExePath = $previous }
}

function Test-ClaudeWorking {
  if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
    return $false
  }
  try {
    $ErrorActionPreference = 'Continue'
    $null = Invoke-FromPath claude --version 2>$null
    return ($LASTEXITCODE -eq 0)
  } catch {
    return $false
  }
}

function Plugin-Is-Installed {
  if (-not (Test-ClaudeWorking)) { return $false }
  try {
    $ErrorActionPreference = 'Continue'
    $pluginJson = Invoke-FromPath claude plugin list --json 2>$null
    if (-not $pluginJson) { return $false }
    $plugins = @(($pluginJson -join "`n") | ConvertFrom-Json)
    return @($plugins | Where-Object { $_ -and $_.id -eq $PLUGIN_ID }).Count -gt 0
  } catch {
    return $false
  }
}

function Marketplace-Is-Configured {
  if (-not (Test-ClaudeWorking)) { return $false }
  try {
    $ErrorActionPreference = 'Continue'
    $marketplaces = Invoke-FromPath claude plugin marketplace list 2>$null
    if (-not $marketplaces) { return $false }
    return (($marketplaces -join "`n") -match [regex]::Escape($MARKETPLACE))
  } catch {
    return $false
  }
}

function Uninstall-All {
  if (-not (Test-Path $INSTALL_HOME)) {
    Say-Message "Skill Heaven is not installed at $INSTALL_HOME"
    exit 0
  }

  Say-Message "Skill Heaven - uninstalling everything from $INSTALL_HOME"

  if (Test-Path $USER_BIN_LINKS) {
    try {
      Get-Content $USER_BIN_LINKS | ForEach-Object {
        $linkPath = $_.Trim()
        if ($linkPath -and (Test-Path $linkPath)) {
          Remove-Item -Force $linkPath -ErrorAction SilentlyContinue
        }
      }
    } catch {}
  }

  if (Test-Path $PATH_MANAGED) {
    try {
      $recordedBin = (Get-Content $PATH_MANAGED -ErrorAction SilentlyContinue | Select-Object -First 1)
      if ($recordedBin) { $recordedBin = $recordedBin.Trim() }
      $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
      if ($userPath) {
        $remaining = ($userPath -split ';' | Where-Object { $_ -and $_ -ne $BIN_DIR -and $_ -ne $recordedBin }) -join ';'
        [Environment]::SetEnvironmentVariable("Path", $remaining, "User")
      }
    } catch {}
  }

  if (Test-Path $PLUGIN_MANAGED) {
    if (Test-ClaudeWorking) {
      Say-Message "Removing Claude plugin $PLUGIN_ID ..."
      try { Invoke-FromPath claude plugin uninstall $PLUGIN_ID } catch {}
    } elseif (Get-Command claude -ErrorAction SilentlyContinue) {
      Say-Message "Claude Code binary is present but execution failed (--version error)."
      Say-Message "Skipping automated plugin uninstall. Remove it manually once Claude is fixed:"
      Say-Message "  claude plugin uninstall $PLUGIN_ID"
    } else {
      Say-Message "Claude Code is not on PATH; remove the installer-managed plugin later with:"
      Say-Message "  claude plugin uninstall $PLUGIN_ID"
    }
  }

  if (Test-Path $MARKETPLACE_MANAGED) {
    if (Test-ClaudeWorking) {
      Say-Message "Removing Claude marketplace $MARKETPLACE ..."
      try { Invoke-FromPath claude plugin marketplace remove $MARKETPLACE } catch {}
    } elseif (Get-Command claude -ErrorAction SilentlyContinue) {
      Say-Message "Claude Code binary is present but execution failed (--version error)."
      Say-Message "Skipping automated marketplace removal. Remove it manually once Claude is fixed:"
      Say-Message "  claude plugin marketplace remove $MARKETPLACE"
    } else {
      Say-Message "Claude Code is not on PATH; remove the installer-managed marketplace later with:"
      Say-Message "  claude plugin marketplace remove $MARKETPLACE"
    }
  }

  Remove-Item -Recurse -Force $INSTALL_HOME
  Say-Message "Removed the doors and installer-managed Claude plugin state."
  exit 0
}

if ($Help) {
  Show-Usage
  exit 0
}

if ($Onboarding) {
  Show-Onboarding
  exit 0
}

if ($Uninstall) {
  Uninstall-All
}

Say-Message "SKILL HEAVEN - LIVE. claude-zero is the verified door; the other launchers are prototypes."
Say-Message "Installing Skill Zero doors and the Claude plugin under the Skill Heaven umbrella; the plugin bundles its own summon engine."
Say-Message "Harnesses are never installed; every door uses the user's own harness binary."

Say-Message "[1/5] Checking prerequisites..."
$missing = @()
foreach ($tool in @("node", "npm", "git")) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
    $missing += $tool
  }
}
if ($missing.Count -gt 0) {
  Fail-Installation ("missing prerequisite(s): " + ($missing -join " ") + ". Install them with your package manager; Node must be 22+ (https://nodejs.org/), then run this command again. Nothing was installed.")
}

$NODE_MAJOR = 0
try {
  $ErrorActionPreference = 'Continue'
  $nodeVerRaw = (Invoke-FromPath node --version 2>$null) -replace '^v', ''
  $ErrorActionPreference = 'Stop'
  $nodeVerParts = $nodeVerRaw -split '\.'
  if ($nodeVerParts[0] -match '^\d+$') {
    $NODE_MAJOR = [int]$nodeVerParts[0]
  }
} catch {
  $ErrorActionPreference = 'Stop'
  $NODE_MAJOR = 0
}

if ($NODE_MAJOR -lt 22) {
  $currentVersion = try { $ErrorActionPreference = 'Continue'; Invoke-FromPath node --version 2>$null } catch { "an unreadable Node install" }
  $ErrorActionPreference = 'Stop'
  Fail-Installation "Node 22+ is required; found $currentVersion. Install Node 22+ from https://nodejs.org/ and run this command again. Nothing was installed."
}

$INSTALL_PARENT = Split-Path -Parent $INSTALL_HOME
if (-not (Test-Path $INSTALL_PARENT)) {
  New-Item -ItemType Directory -Force -Path $INSTALL_PARENT | Out-Null
}

$uuid = [System.Guid]::NewGuid().ToString("N")
$STAGE = Join-Path $INSTALL_PARENT ".gaia-skill-heaven-install.$uuid"
$OLD = Join-Path $INSTALL_PARENT ".gaia-skill-heaven-old.$uuid"

try {
  New-Item -ItemType Directory -Force -Path (Join-Path $STAGE "source") | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path $STAGE "bin") | Out-Null

  $ARCHIVE = Join-Path $STAGE "source.zip"
  Say-Message "[2/5] Fetching Skill Heaven source ($SOURCE_REF) ..."
  $archiveUri = $null
  if (Test-Path -LiteralPath $SOURCE_ARCHIVE) {
    Copy-Item -LiteralPath $SOURCE_ARCHIVE -Destination $ARCHIVE -Force
  } elseif ([System.Uri]::TryCreate($SOURCE_ARCHIVE, [System.UriKind]::Absolute, [ref]$archiveUri) -and $archiveUri.IsFile) {
    Copy-Item -LiteralPath $archiveUri.LocalPath -Destination $ARCHIVE -Force
  } else {
    Invoke-WebRequest -Uri $SOURCE_ARCHIVE -OutFile $ARCHIVE -UseBasicParsing
  }

  Say-Message "[3/5] Extracting source archive..."
  $EXTRACT_TEMP = Join-Path $STAGE "extract_temp"
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::ExtractToDirectory($ARCHIVE, $EXTRACT_TEMP)
  Remove-Item -Force $ARCHIVE

  $extractedDirs = @(Get-ChildItem -LiteralPath $EXTRACT_TEMP -Directory -Force)
  if ($extractedDirs.Count -eq 1) {
    Get-ChildItem -LiteralPath $extractedDirs[0].FullName -Force | Move-Item -Destination (Join-Path $STAGE "source")
  } else {
    Get-ChildItem -LiteralPath $EXTRACT_TEMP -Force | Move-Item -Destination (Join-Path $STAGE "source")
  }
  Remove-Item -Recurse -Force $EXTRACT_TEMP

  $doors = @("claude", "pi", "codex", "hermes", "grok", "agy")
  foreach ($door in $doors) {
    $doorFile = Join-Path $STAGE "source\packages\$door-zero\bin\$door-zero.mjs"
    if (-not (Test-Path $doorFile)) {
      Fail-Installation "source archive is missing $door-zero; nothing was installed."
    }
  }

  Say-Message "[4/5] Configuring Skill Zero doors and harness plugins..."

  foreach ($door in $doors) {
    # An absolute path to the final install location, not a %~dp0-relative one:
    # this same .cmd file gets copied into $USER_BIN below, which is not a
    # sibling of "source", so a relative path would resolve to the wrong place.
    # Given a bare name, cmd.exe takes a node.* in the current folder before PATH,
    # and doors are started inside freshly cloned projects. So: node.exe from PATH,
    # unless that is the current folder's; else (node.cmd, quoted PATH entries) by
    # name with that habit turned off. The door unsets all three variables again.
    $cmdContent = @(
      '@echo off'
      'setlocal'
      'set "SKILL_HEAVEN_NODE=node"'
      'for %%I in (node.exe) do if not "%%~$PATH:I"=="" if /i not "%%~$PATH:I"=="%%~fI" set "SKILL_HEAVEN_NODE=%%~$PATH:I"'
      'if not defined NoDefaultCurrentDirectoryInExePath set "SKILL_HEAVEN_PATH_ONLY=1"'
      'set "NoDefaultCurrentDirectoryInExePath=1"'
      "`"%SKILL_HEAVEN_NODE%`" `"$INSTALL_HOME\source\packages\$door-zero\bin\$door-zero.mjs`" %*"
    ) -join "`r`n"
    Set-Content -Path (Join-Path $STAGE "bin\$door-zero.cmd") -Value $cmdContent -Encoding ASCII
  }

  $uninstallScript = @'
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$ROOT = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$PLUGIN_ID = "skill-heaven@gaia-skill-heaven"
$MARKETPLACE = "gaia-skill-heaven"

# Runs a program from PATH. A .cmd goes through cmd.exe, which would otherwise look for the node it
# names in the current folder first.
function Invoke-FromPath {
  $previous = $env:NoDefaultCurrentDirectoryInExePath
  $env:NoDefaultCurrentDirectoryInExePath = '1'
  $rest = @($args | Select-Object -Skip 1)
  try { & $args[0] @rest } finally { $env:NoDefaultCurrentDirectoryInExePath = $previous }
}

function Test-ClaudeWorking {
  if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
    return $false
  }
  try {
    $ErrorActionPreference = 'Continue'
    $null = Invoke-FromPath claude --version 2>$null
    return ($LASTEXITCODE -eq 0)
  } catch {
    return $false
  }
}

Write-Host "Skill Heaven - uninstalling everything from $ROOT"
$userBinLinksFile = Join-Path $ROOT ".user-bin-links"
if (Test-Path $userBinLinksFile) {
  try {
    Get-Content $userBinLinksFile | ForEach-Object {
      $linkPath = $_.Trim()
      if ($linkPath -and (Test-Path $linkPath)) {
        Remove-Item -Force $linkPath -ErrorAction SilentlyContinue
      }
    }
  } catch {}
}
$pathManagedFile = Join-Path $ROOT ".path-managed"
if (Test-Path $pathManagedFile) {
  try {
    $recordedBin = (Get-Content $pathManagedFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($recordedBin) { $recordedBin = $recordedBin.Trim() }
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    if ($userPath) {
      $binDir = Join-Path $ROOT "bin"
      $remaining = ($userPath -split ';' | Where-Object { $_ -and $_ -ne $binDir -and $_ -ne $recordedBin }) -join ';'
      [Environment]::SetEnvironmentVariable("Path", $remaining, "User")
    }
  } catch {}
}
$pluginManaged = Join-Path $ROOT ".claude-plugin-managed"
if (Test-Path $pluginManaged) {
  if (Test-ClaudeWorking) {
    Write-Host "Removing Claude plugin $PLUGIN_ID ..."
    try { Invoke-FromPath claude plugin uninstall $PLUGIN_ID } catch {}
  } elseif (Get-Command claude -ErrorAction SilentlyContinue) {
    Write-Warning "Claude Code binary is present but execution failed; skipping plugin uninstall."
  } else {
    Write-Warning "Claude Code is not on PATH; run this later before uninstalling:`n  claude plugin uninstall $PLUGIN_ID"
  }
}

$marketplaceManaged = Join-Path $ROOT ".claude-marketplace-managed"
if (Test-Path $marketplaceManaged) {
  if (Test-ClaudeWorking) {
    Write-Host "Removing Claude marketplace $MARKETPLACE ..."
    try { Invoke-FromPath claude plugin marketplace remove $MARKETPLACE } catch {}
  } elseif (Get-Command claude -ErrorAction SilentlyContinue) {
    Write-Warning "Claude Code binary is present but execution failed; skipping marketplace removal."
  } else {
    Write-Warning "Claude Code is not on PATH; run this later before uninstalling:`n  claude plugin marketplace remove $MARKETPLACE"
  }
}

Remove-Item -Recurse -Force $ROOT
Write-Host "Removed the doors and installer-managed Claude plugin state."
'@
  Set-Content -Path (Join-Path $STAGE "uninstall.ps1") -Value $uninstallScript -Encoding UTF8

  # Preserve ownership records across an idempotent update.
  if (Test-Path $PLUGIN_MANAGED) {
    New-Item -ItemType File -Force -Path (Join-Path $STAGE ".claude-plugin-managed") | Out-Null
  }
  if (Test-Path $MARKETPLACE_MANAGED) {
    New-Item -ItemType File -Force -Path (Join-Path $STAGE ".claude-marketplace-managed") | Out-Null
  }

  if (Test-Path $INSTALL_HOME) {
    Move-Item -Path $INSTALL_HOME -Destination $OLD
  }
  Move-Item -Path $STAGE -Destination $INSTALL_HOME

  Say-Message "[5/5] Installing launcher runtime dependencies ..."
  # npm ci must run at the install's final path, not in the staging directory:
  # it bakes absolute-path symlinks for workspace packages (e.g.
  # node_modules/skill-zero -> packages/core), and renaming the tree afterward
  # (staging -> install home) would leave those symlinks dangling.
  Push-Location (Join-Path $INSTALL_HOME "source")
  try {
    # In a block: npm.ps1 reads its arguments from the text of the command that called it.
    Invoke-FromPath {
      npm ci --omit=dev --ignore-scripts --no-audit --no-fund `
        --workspace=skill-zero `
        --workspace=claude-zero `
        --workspace=pi-zero `
        --workspace=codex-zero `
        --workspace=hermes-zero `
        --workspace=grok-zero `
        --workspace=agy-zero `
        --include-workspace-root
    }
    $npmExitCode = $LASTEXITCODE
  } finally {
    Pop-Location
  }
  if ($npmExitCode -ne 0) {
    Remove-Item -Recurse -Force $INSTALL_HOME -ErrorAction SilentlyContinue
    if (Test-Path $OLD) {
      Move-Item -Path $OLD -Destination $INSTALL_HOME
    }
    Fail-Installation "launcher dependency installation failed; the previous installation (if any) was restored."
  }

  if (Test-Path $OLD) {
    Remove-Item -Recurse -Force $OLD -ErrorAction SilentlyContinue
  }

  $userBinLinksList = @()
  try {
    if (-not (Test-Path $USER_BIN)) {
      New-Item -ItemType Directory -Force -Path $USER_BIN | Out-Null
    }
    foreach ($door in $doors) {
      $cmdSource = Join-Path $BIN_DIR "$door-zero.cmd"
      $cmdDest = Join-Path $USER_BIN "$door-zero.cmd"
      Copy-Item -Path $cmdSource -Destination $cmdDest -Force
      $userBinLinksList += $cmdDest
    }
    Set-Content -Path (Join-Path $INSTALL_HOME ".user-bin-links") -Value $userBinLinksList -Encoding UTF8
    Say-Message "Linked door launchers to $USER_BIN"
  } catch {}

  if (Test-ClaudeWorking) {
    Say-Message "Claude Code detected and functional; installing its /summon, /skill-zero, /skill-heaven, /skill-hell, and /skill-ultra plugin ..."
    # A failed step must not end in "plugin ready": the copy Claude already has
    # stays in place, stale. Ownership markers are written only on success.
    $pluginFailed = $false
    if (Marketplace-Is-Configured) {
      Invoke-FromPath claude plugin marketplace update $MARKETPLACE
      if ($LASTEXITCODE -ne 0) { $pluginFailed = $true }
    } else {
      Invoke-FromPath claude plugin marketplace add https://github.com/gaia-research/gaia-skill-heaven.git
      if ($LASTEXITCODE -eq 0) {
        New-Item -ItemType File -Force -Path (Join-Path $INSTALL_HOME ".claude-marketplace-managed") | Out-Null
      } else { $pluginFailed = $true }
    }

    if (Plugin-Is-Installed) {
      Invoke-FromPath claude plugin update $PLUGIN_ID
      if ($LASTEXITCODE -ne 0) { $pluginFailed = $true }
    } else {
      Invoke-FromPath claude plugin install --scope user $PLUGIN_ID
      if ($LASTEXITCODE -eq 0) {
        New-Item -ItemType File -Force -Path (Join-Path $INSTALL_HOME ".claude-plugin-managed") | Out-Null
      } else { $pluginFailed = $true }
    }
    if (-not $pluginFailed) {
      Say-Message "Claude plugin ready: type /skill-heaven:summon <what you need> (also /skill-heaven:skill-zero, :skill-heaven, :skill-hell, :skill-ultra)."
    } else {
      Say-Message "WARNING: the Claude plugin was NOT installed or updated; a claude plugin command failed above."
      Say-Message "The Skill Zero doors were installed. Claude Code keeps whatever plugin copy it already had."
      Say-Message "Re-run this installer, or run these yourself:"
      Say-Message "  claude plugin marketplace add https://github.com/gaia-research/gaia-skill-heaven.git"
      Say-Message "  claude plugin marketplace update $MARKETPLACE"
      Say-Message "  claude plugin install --scope user $PLUGIN_ID"
      Say-Message "  claude plugin update $PLUGIN_ID"
    }
  } elseif (Get-Command claude -ErrorAction SilentlyContinue) {
    Say-Message "Claude Code binary detected, but 'claude --version' failed."
    Say-Message "This typically indicates missing platform-native binaries or an unsupported architecture."
    Say-Message "Skipping Claude plugin auto-registration. The Skill Zero doors were installed successfully."
    Say-Message "Once Claude Code is functional on this platform, register the plugin manually with:"
    Say-Message "  claude plugin marketplace add https://github.com/gaia-research/gaia-skill-heaven.git"
    Say-Message "  claude plugin install --scope user $PLUGIN_ID"
  } else {
    Say-Message "Claude Code was not detected, so no harness was installed and plugin registration is deferred."
    Say-Message "After installing Claude Code yourself, register the already-delivered plugin with:"
    Say-Message "  claude plugin marketplace add https://github.com/gaia-research/gaia-skill-heaven.git"
    Say-Message "  claude plugin install --scope user $PLUGIN_ID"
  }

  Say-Message "Installed Skill Zero doors:"
  foreach ($door in $doors) {
    Say-Message "  $door-zero"
  }

  Say-Message "Harnesses detected (not installed by this script):"
  foreach ($harness in $doors) {
    if (Get-Command $harness -ErrorAction SilentlyContinue) {
      try {
        $ErrorActionPreference = 'Continue'
        $null = Invoke-FromPath $harness --version 2>$null
        $harnessExit = $LASTEXITCODE
        $ErrorActionPreference = 'Stop'
        if ($harnessExit -eq 0) {
          Say-Message "  ${harness}: yes (functional)"
        } else {
          Say-Message "  ${harness}: binary present, but failed execution (--version failed)"
        }
      } catch {
        $ErrorActionPreference = 'Stop'
        Say-Message "  ${harness}: binary present, but failed execution"
      }
    } else {
      Say-Message "  ${harness}: no"
    }
  }

  $pathEntries = if ($env:Path) { $env:Path -split ';' } else { @() }
  if (($pathEntries -contains $USER_BIN) -or ($pathEntries -contains $BIN_DIR)) {
    Say-Message "PATH already includes door launchers."
  } else {
    try {
      $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
      $userParts = if ($userPath) { $userPath -split ';' | Where-Object { $_ } } else { @() }
      if ($userParts -notcontains $BIN_DIR) {
        $newUserPath = if ($userPath) { "$BIN_DIR;$userPath" } else { $BIN_DIR }
        [Environment]::SetEnvironmentVariable("Path", $newUserPath, "User")
        $env:Path = "$BIN_DIR;$env:Path"
        Set-Content -Path (Join-Path $INSTALL_HOME ".path-managed") -Value $BIN_DIR -Encoding UTF8
        Say-Message "Added $BIN_DIR to User PATH."
      }
    } catch {
      Say-Message "Add the install directory to PATH (this installer does not edit shell profile files):"
      Say-Message "  `$env:Path = `"$BIN_DIR;`$env:Path`""
    }
  }
  Say-Message "Uninstall everything this command added with:"
  Say-Message "  $INSTALL_HOME\uninstall.ps1"
  Show-Onboarding
  Say-Message "Install complete. Re-run the same one-liner to update idempotently."
  $global:LASTEXITCODE = 0

} finally {
  if (Test-Path $STAGE) {
    Remove-Item -Recurse -Force $STAGE -ErrorAction SilentlyContinue
  }
  if (Test-Path $OLD) {
    # $OLD is only still here if we never reached the confirmed-good cleanup
    # after npm ci (e.g. interrupted mid install) - restore the last-known-good
    # install rather than deleting the only backup of it.
    Remove-Item -Recurse -Force $INSTALL_HOME -ErrorAction SilentlyContinue
    Move-Item -Path $OLD -Destination $INSTALL_HOME -ErrorAction SilentlyContinue
  }
}
