param([Parameter(Mandatory=$true)][string]$Runtime,[Parameter(Mandatory=$true)][string]$BesuHome,[Parameter(Mandatory=$true)][string]$JavaHome)
$ErrorActionPreference='Stop'
$env:JAVA_HOME=[IO.Path]::GetFullPath($JavaHome)
$runtimePath=[IO.Path]::GetFullPath($Runtime)
if(-not(Test-Path -LiteralPath "$runtimePath/genesis.json")){throw 'Bootstrap first'}
$arguments=@("--genesis-file=$runtimePath/genesis.json","--data-path=$runtimePath/data","--node-private-key-file=$runtimePath/keys/validator.key",'--rpc-http-enabled','--rpc-http-host=127.0.0.1','--rpc-http-port=18545','--rpc-http-api=ETH,NET,WEB3,QBFT','--host-allowlist=127.0.0.1,localhost','--rpc-http-cors-origins=http://127.0.0.1:8787,chrome-extension://nkbihfbeogaeaoehlefnkodbefgpgknn','--p2p-enabled=true','--p2p-interface=127.0.0.1','--p2p-host=127.0.0.1','--p2p-port=30309','--discovery-enabled=false','--min-gas-price=0','--sync-mode=FULL','--data-storage-format=FOREST')
$proc=Start-Process -FilePath "$BesuHome/bin/besu.bat" -ArgumentList $arguments -WindowStyle Hidden -PassThru -RedirectStandardOutput "$runtimePath/besu.stdout.log" -RedirectStandardError "$runtimePath/besu.stderr.log"
$proc.Id | Set-Content -LiteralPath "$runtimePath/launcher.pid"
Write-Output "Besu launcher PID: $($proc.Id)"
