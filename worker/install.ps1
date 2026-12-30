# Starts the barcode program at logon, without a window, and starts it now.
# Remove again: Unregister-ScheduledTask -TaskName 'Madlog stregkoder'
$ErrorActionPreference = 'Stop'
$me = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$node = (Get-Command node).Source
$main = Join-Path $PSScriptRoot 'main.js'
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" -Argument "--headless `"$node`" `"$main`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $me
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 10 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
$who = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'Madlog stregkoder' -Description 'Slaar ukendte stregkoder fra Madlog op med Claude' -Action $action -Trigger $trigger -Settings $settings -Principal $who -Force | Out-Null
Start-ScheduledTask -TaskName 'Madlog stregkoder'
