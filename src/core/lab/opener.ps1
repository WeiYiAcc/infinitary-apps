# Runs each case in its own Electron process beside the window watcher.
param([string]$Electron, [string]$Bundle, [string]$Cases, [string]$Out)
$ErrorActionPreference = 'Continue'; New-Item -ItemType Directory -Force $Out | Out-Null
$machine = [ordered]@{ os = (Get-CimInstance Win32_OperatingSystem).Caption; build = [Environment]::OSVersion.Version.ToString(); session = (Get-Process -Id $PID).SessionId; interactive = [Environment]::UserInteractive
  terminal = @(Get-AppxPackage Microsoft.WindowsTerminal | ForEach-Object { "$($_.Version) $($_.InstallLocation)" }); defaultTerminal = [string](Get-ItemProperty 'HKCU:\Console\%%Startup' -ErrorAction SilentlyContinue).DelegationTerminal
  alias = @(Get-Item "$env:LOCALAPPDATA\Microsoft\WindowsApps\wt.exe" -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Attributes), $($_.Length) bytes" }); whereWt = [string](where.exe wt.exe 2>$null) }
$machine | ConvertTo-Json | Tee-Object "$Out\machine.json"
foreach ($case in $Cases -split ',') {
  $w = "$Out\$case.windows.json"; Remove-Item "$w*" -ErrorAction SilentlyContinue
  $watch = Start-Process powershell.exe -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSScriptRoot\watch.ps1`"", '-Out', "`"$w`"", '-Seconds', '40' -WindowStyle Hidden -PassThru
  $n = 0; while (-not (Test-Path "$w.ready") -and $n++ -lt 100) { Start-Sleep -Milliseconds 100 }
  $p = Start-Process $Electron -ArgumentList "`"$PSScriptRoot\probe.cjs`"", "`"$Bundle`"", $case, "`"$Out`"" -PassThru
  if (-not $p.WaitForExit(35000)) { taskkill /F /T /PID $p.Id; "timed out" | Set-Content "$Out\$case.timeout.txt" }
  Set-Content "$w.stop" 1; [void]$watch.WaitForExit(8000)
  Get-Process WindowsTerminal, OpenConsole -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Remove-Item "$w.ready", "$w.stop" -ErrorAction SilentlyContinue
  Write-Host "===== $case"; Get-Content "$Out\$case.json", $w -ErrorAction SilentlyContinue
}
