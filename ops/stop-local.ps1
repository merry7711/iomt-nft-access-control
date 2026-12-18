$ErrorActionPreference='Stop'
$runtimePath=[IO.Path]::GetFullPath('C:/Users/merry/tmp/iomt-besu-pilot')
Get-CimInstance Win32_Process -Filter "name='java.exe'" | Where-Object { $_.CommandLine -like "*$runtimePath*" -or $_.CommandLine -like '*C:/Users/merry/tmp/iomt-besu-pilot*' } | ForEach-Object { Stop-Process -Id $_.ProcessId }
$listeners=Get-NetTCPConnection -State Listen -LocalPort 8787 -ErrorAction SilentlyContinue
foreach($listener in $listeners){
 $proc=Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
 if($listener.LocalAddress -eq '127.0.0.1' -and $proc.Name -eq 'node.exe' -and $proc.CommandLine -match 'web[/\\]server\.cjs'){Stop-Process -Id $proc.ProcessId}
}
