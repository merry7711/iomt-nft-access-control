param([ValidateSet('start','stop')][string]$Action,[ValidateRange(0,3)][int]$Index,[string]$Runtime='C:/Users/merry/tmp/iomt-four-validator',[switch]$Restored)
$ErrorActionPreference='Stop'
$resolved=[IO.Path]::GetFullPath($Runtime)
if($resolved -ne 'C:\Users\merry\tmp\iomt-four-validator'){throw 'Unexpected research runtime'}
$data="$resolved/node$Index"
if($Restored){if($Index -ne 3){throw 'Restore fixture only supports node 3'};$data="$resolved/node3-restored"}
if($Action -eq 'stop'){
 Get-CimInstance Win32_Process -Filter "name='java.exe'" | Where-Object {$_.CommandLine -and $_.CommandLine.Contains("--data-path=$data")} | ForEach-Object {Stop-Process -Id $_.ProcessId}
 exit
}
$java='C:/Users/merry/tmp/iomt-besu-runtime/jdk-21.0.13+9/bin/java.exe'
$argsList=@('-Xms128m','-Xmx384m','-XX:MaxDirectMemorySize=128m','-cp','C:/Users/merry/tmp/iomt-besu-runtime/besu-25.7.0/lib/*','org.hyperledger.besu.Besu',"--genesis-file=$resolved/genesis.json","--data-path=$data","--node-private-key-file=$resolved/keys/validator$Index.key",'--rpc-http-enabled','--rpc-http-host=127.0.0.1',"--rpc-http-port=$(18600+$Index)",'--rpc-http-api=ETH,NET,WEB3,QBFT','--host-allowlist=127.0.0.1,localhost','--p2p-interface=127.0.0.1','--p2p-host=127.0.0.1',"--p2p-port=$(30400+$Index)",'--discovery-enabled=false','--nat-method=NONE','--min-gas-price=0','--sync-mode=FULL','--data-storage-format=FOREST')
$proc=Start-Process -FilePath $java -ArgumentList $argsList -WindowStyle Hidden -PassThru -RedirectStandardOutput "$resolved/node$Index.stdout.log" -RedirectStandardError "$resolved/node$Index.stderr.log"
Write-Output "Node $Index started: PID $($proc.Id)"
