<#
.SYNOPSIS
  Samples CPU and memory of the isolated qualification profile's processes (command line carries the profile path).
  Read-only: it starts and stops nothing. Run it idle, then during a session, and compare.
.PARAMETER Seconds  Sampling window (default 60).
#>
param([int]$Seconds = 60)
$ErrorActionPreference = 'Stop'
$root = Join-Path (Split-Path $PSScriptRoot -Parent) '.qualification'
$pick = { Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($root) } }
$before = @{}; & $pick | ForEach-Object { $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; if ($p) { $before[$_.ProcessId] = $p.TotalProcessorTime.TotalSeconds } }
if ($before.Count -eq 0) { Write-Output 'No isolated processes running.'; exit 0 }
Start-Sleep -Seconds $Seconds
foreach ($id in $before.Keys) {
  $p = Get-Process -Id $id -ErrorAction SilentlyContinue
  if (-not $p) { continue }
  [pscustomobject]@{ Pid = $id; Name = $p.ProcessName; Seconds = $Seconds; CpuPercentOfOneCore = [math]::Round(($p.TotalProcessorTime.TotalSeconds - $before[$id]) / $Seconds * 100, 2); WorkingSetMB = [math]::Round($p.WorkingSet64 / 1MB, 1) }
}
