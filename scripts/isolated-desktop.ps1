<#
.SYNOPSIS
  Starts, stops or prepares an isolated OpenCode Desktop profile that loads this checkout.

.DESCRIPTION
  Everything lives under <repo>\.qualification (git-ignored): home, AppData, XDG folders, the Desktop's userData and
  the service state. The owner's live configuration and service are never read or written.

  Stop touches only processes whose identity belongs to the profile: an OpenCode.exe whose every child process carries
  the profile path in its command line, and opencode-cli.exe processes whose command line carries it.

  The Desktop binary and its updater are shared by every profile. Desktop 2.4.5 does not download updates by itself
  (autoDownload is off), but never start an update from the isolated window: its installer closes every Desktop.

.PARAMETER Action
  prepare: create the profile and its config if missing. start: prepare, then start the Desktop. stop: stop the
  profile's Desktop and service. status: list the profile's processes.

.PARAMETER Port
  Loopback port of the profile's service. Must differ from every other OpenCode service on the machine.
#>
param(
  [ValidateSet('prepare', 'start', 'stop', 'status')][string]$Action = 'status',
  [int]$Port = 28961
)
$ErrorActionPreference = 'Stop'
$Repo = Split-Path -Parent $PSScriptRoot
$Q = Join-Path $Repo '.qualification'
$Desktop = Join-Path $env:LOCALAPPDATA 'Programs\ai.opencode.desktop\OpenCode.exe'

function Get-ProfileProcesses {
  $all = Get-CimInstance Win32_Process
  $roots = @($all | Where-Object { $_.Name -eq 'OpenCode.exe' } | Where-Object {
      $id = $_.ProcessId
      $kids = @($all | Where-Object { $_.ParentProcessId -eq $id })
      $kids.Count -gt 0 -and @($kids | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($Q) }).Count -eq $kids.Count
    })
  $services = @($all | Where-Object { $_.Name -eq 'opencode-cli.exe' -and $_.CommandLine -and $_.CommandLine.Contains($Q) })
  [pscustomobject]@{ Desktops = $roots; Services = $services }
}

function Set-ProfileEnvironment {
  Get-ChildItem env: | Where-Object { $_.Name -like 'OPENCODE_*' } | ForEach-Object { Remove-Item "env:$($_.Name)" }
  $env:OPENCODE_DESKTOP_TEST_ROOT = $Q
  $env:USERPROFILE = "$Q\home"; $env:HOME = "$Q\home"
  $env:APPDATA = "$Q\home\AppData\Roaming"; $env:LOCALAPPDATA = "$Q\home\AppData\Local"
  # A missing path, so a plugin that would start the owner's Antigravity CLI cannot.
  $env:AGY_BIN = "$Q\no-agy\agy.exe"
  $env:XDG_CONFIG_HOME = "$Q\config"; $env:XDG_DATA_HOME = "$Q\data"; $env:XDG_CACHE_HOME = "$Q\cache"; $env:XDG_STATE_HOME = "$Q\state"
}

function Initialize-Profile {
  foreach ($d in 'home\AppData\Roaming', 'home\AppData\Local', 'config\opencode', 'data', 'cache', 'state', 'desktop', 'projects') {
    New-Item -ItemType Directory -Force (Join-Path $Q $d) | Out-Null
  }
  $config = Join-Path $Q 'config\opencode\opencode.json'
  if (-not (Test-Path $config)) {
    $url = 'file:///' + ($Repo -replace '\\', '/')
    @{ '$schema' = 'https://opencode.ai/config.json'; plugins = @($url) } | ConvertTo-Json | Set-Content -Encoding utf8NoBOM $config
  }
  $service = Join-Path $Q 'config\opencode\service.json'
  if (-not (Test-Path $service)) {
    $bytes = [byte[]]::new(24); [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    @{ port = $Port; password = [Convert]::ToBase64String($bytes) } | ConvertTo-Json | Set-Content -Encoding utf8NoBOM $service
  }
  $settings = Join-Path $Q 'desktop\opencode.settings'
  if (-not (Test-Path $settings)) {
    @{ firstLaunchOnboardingComplete = $true; backgroundNoticeShown = $true } | ConvertTo-Json | Set-Content -Encoding utf8NoBOM $settings
  }
  # A disposable Git project, so the branch widget has a repository to read.
  $demo = Join-Path $Q 'projects\demo'
  if (-not (Test-Path (Join-Path $demo '.git'))) {
    New-Item -ItemType Directory -Force $demo | Out-Null
    git -C $demo init -q -b feat/status-bar-demo
    Set-Content -Encoding utf8NoBOM (Join-Path $demo 'README.md') '# Status bar demo project'
  }
}

switch ($Action) {
  'prepare' { Initialize-Profile; "prepared $Q" }
  'status' {
    $p = Get-ProfileProcesses
    "desktops: $(@($p.Desktops.ProcessId) -join ', ')"
    "services: $(@($p.Services.ProcessId) -join ', ')"
  }
  'stop' {
    $p = Get-ProfileProcesses
    foreach ($d in $p.Desktops) { "stopping isolated Desktop $($d.ProcessId)"; Stop-Process -Id $d.ProcessId -Force }
    Start-Sleep -Seconds 2
    foreach ($s in (Get-ProfileProcesses).Services) { "stopping isolated service $($s.ProcessId)"; Stop-Process -Id $s.ProcessId -Force }
  }
  'start' {
    Initialize-Profile
    $p = Get-ProfileProcesses
    if ($p.Desktops.Count -gt 0) { "isolated Desktop already running: $(@($p.Desktops.ProcessId) -join ', ')"; return }
    $busy = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue
    if ($busy -and -not ($p.Services.ProcessId -contains $busy[0].OwningProcess)) { throw "port $Port is used by process $($busy[0].OwningProcess)" }
    Set-ProfileEnvironment
    Start-Process $Desktop
    "started isolated Desktop for $Q"
  }
}
