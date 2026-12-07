<#
.SYNOPSIS
  Samples CPU and memory of the isolated qualification profile's processes (command line carries the profile path).
  Read-only: it starts and stops nothing. Run it idle, then during a session, and compare.
.PARAMETER Seconds  Sampling window (default 60).
#>
param([int]$Seconds = 60)
$ErrorActionPreference = 'Stop'
$root = Join-Path (Split-Path $PSScriptRoot -Parent) '.qualification'
# The Desktop's main process carries no profile path itself; it is the parent of the profile's own child processes.
$pick = {
  $all = Get-CimInstance Win32_Process
  $own = @($all | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($root) })
  $parents = $own | Where-Object { $_.Name -eq 'OpenCode.exe' } | Select-Object -ExpandProperty ParentProcessId -Unique
  $own + @($all | Where-Object { $parents -contains $_.ProcessId -and $_.Name -eq 'OpenCode.exe' })
}
$before = @{}; & $pick | ForEach-Object { $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; if ($p) { $before[$_.ProcessId] = $p.TotalProcessorTime.TotalSeconds } }
if ($before.Count -eq 0) { Write-Output 'No isolated processes running.'; exit 0 }
Start-Sleep -Seconds $Seconds
foreach ($id in $before.Keys) {
  $p = Get-Process -Id $id -ErrorAction SilentlyContinue
  if (-not $p) { continue }
  $kind = ((Get-CimInstance Win32_Process -Filter "ProcessId=$id").CommandLine -replace '.*--type=([a-z-]+).*', '$1'); if ($kind -notmatch '^[a-z-]+$') { $kind = 'main' }
  [pscustomobject]@{ Pid = $id; Name = $p.ProcessName; Type = $kind; Seconds = $Seconds; CpuPercentOfOneCore = [math]::Round(($p.TotalProcessorTime.TotalSeconds - $before[$id]) / $Seconds * 100, 2); WorkingSetMB = [math]::Round($p.WorkingSet64 / 1MB, 1) }
}
