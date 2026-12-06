# Run as Administrator in PowerShell to register an elevated BootPilot scheduled task
# that launches without UAC prompts at logon.
param(
    [string]$ExePath = "$env:LOCALAPPDATA\Programs\BootPilot\bootpilot-app.exe"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $ExePath)) {
    Write-Warning "Executable not found at '$ExePath'. Pass -ExePath <full_path_to_bootpilot-app.exe>."
    exit 1
}

$TaskName = "BootPilotElevatedTray"
$Action = New-ScheduledTaskAction -Execute $ExePath
$Trigger = New-ScheduledTaskTrigger -AtLogOn
$Principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Highest
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Seconds 0)

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Principal $Principal -Settings $Settings -Force | Out-Null
Write-Host "Registered elevated Scheduled Task '$TaskName' for '$ExePath'."
Write-Host "You can start it immediately with: schtasks /run /tn $TaskName"
