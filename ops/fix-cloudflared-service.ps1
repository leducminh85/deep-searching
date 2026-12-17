# Run once in an elevated PowerShell (Run as administrator).
#
# Problem: after a reboot the "Cloudflared" Windows service (tunnel for deep-search.wevic.vn and the
# other *.wevic.vn apps) starts before the network is ready, crashes a few times, and the last copy
# can stay alive with zero tunnel connections. Windows sees it as "Running", so nothing restarts it,
# and Cloudflare answers every request with error 1033 / HTTP 530.
#
# Fix:
#   1. Start the service with a delay after boot, once networking is up.
#   2. Always restart it when it crashes.
#   3. Give it a fixed metrics port so its health can be read at http://127.0.0.1:20243/ready.
#   4. A watchdog task (SYSTEM, every 2 minutes) restarts the service whenever /ready is not 200.

$ErrorActionPreference = 'Stop'
$ServiceName = 'Cloudflared'
$MetricsAddr = '127.0.0.1:20243'
$TaskName = 'Cloudflared tunnel watchdog'
$WatchdogPath = 'C:\ProgramData\cloudflared-watchdog\watchdog.ps1'

$svc = Get-CimInstance Win32_Service -Filter "Name='$ServiceName'"
if (-not $svc) { throw "Service '$ServiceName' not found." }

# 1 + 3: delayed auto start and a fixed metrics address (token in the command line is kept as is).
# Written straight to the registry: sc.exe binPath= mangles the quoted path when called from PowerShell.
$regKey = "HKLM:\SYSTEM\CurrentControlSet\Services\$ServiceName"
$path = (Get-ItemProperty $regKey).ImagePath
if ($path -notmatch '--metrics') {
    $path = $path -replace 'tunnel run', "tunnel --metrics $MetricsAddr run"
    Set-ItemProperty $regKey -Name ImagePath -Value $path
}
if ((Get-ItemProperty $regKey).ImagePath -notmatch [regex]::Escape("--metrics $MetricsAddr")) {
    throw 'Could not set the metrics address on the service.'
}
& sc.exe config $ServiceName start= delayed-auto | Out-Null

# 2: restart after 10s on every failure; reset the failure count after a day.
& sc.exe failure $ServiceName reset= 86400 actions= restart/10000/restart/10000/restart/30000 | Out-Null
& sc.exe failureflag $ServiceName 1 | Out-Null

# 4: watchdog script + scheduled task.
New-Item -ItemType Directory -Force (Split-Path $WatchdogPath) | Out-Null
@"
`$log = 'C:\ProgramData\cloudflared-watchdog\watchdog.log'
try {
    `$r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 'http://$MetricsAddr/ready'
    if (`$r.StatusCode -eq 200) { exit 0 }
} catch { }
Add-Content `$log "`$(Get-Date -Format s) tunnel not ready, restarting $ServiceName"
Restart-Service $ServiceName -Force
"@ | Set-Content -Encoding UTF8 $WatchdogPath

$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$WatchdogPath`""
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Minutes 2)
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null

# Apply now.
Restart-Service $ServiceName -Force
Start-Sleep 15
try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 "http://$MetricsAddr/ready").Content } catch { "Not ready yet: $($_.Exception.Message)" }
