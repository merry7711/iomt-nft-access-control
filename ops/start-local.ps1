$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$runtimePath='C:/Users/merry/tmp/iomt-besu-pilot'
if(-not(Get-NetTCPConnection -State Listen -LocalPort 18545 -ErrorAction SilentlyContinue)){
 & "$PSScriptRoot/start-besu.ps1" -Runtime $runtimePath -BesuHome 'C:/Users/merry/tmp/iomt-besu-runtime/besu-25.7.0' -JavaHome 'C:/Users/merry/tmp/iomt-besu-runtime/jdk-21.0.13+9'
}
if(-not(Get-NetTCPConnection -State Listen -LocalPort 8787 -ErrorAction SilentlyContinue)){
 $env:NODE_PATH='C:/Users/merry/tmp/iomt-runtime-only/node_modules'
 $node=(Get-Command node.exe).Source
 Start-Process -FilePath $node -ArgumentList "`"$root/web/server.cjs`"" -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput "$runtimePath/web.stdout.log" -RedirectStandardError "$runtimePath/web.stderr.log" | Out-Null
}
Write-Output 'Local pilot: http://127.0.0.1:8787/ (Besu startup may take a few seconds)'
