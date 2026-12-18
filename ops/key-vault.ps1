param([ValidateSet('seal','open')][string]$Operation,[Parameter(Mandatory=$true)][string]$Path)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$target=[IO.Path]::GetFullPath($Path)
$entropy=[Text.Encoding]::UTF8.GetBytes('IoMT-pilot-local-v1')
if($Operation -eq 'seal') {
 if(Test-Path -LiteralPath $target){throw 'Key file already exists'}
 $bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())
 try {
  $protected=[Security.Cryptography.ProtectedData]::Protect($bytes,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $dir=[IO.Path]::GetDirectoryName($target)
  [IO.Directory]::CreateDirectory($dir)|Out-Null
  $identity=[Security.Principal.WindowsIdentity]::GetCurrent().User
  & icacls.exe $dir '/inheritance:r' '/grant:r' "*$($identity.Value):(OI)(CI)F" | Out-Null
  if($LASTEXITCODE -ne 0){throw 'Cannot restrict key directory ACL'}
  $stream=[IO.File]::Open($target,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
  try {$stream.Write($protected,0,$protected.Length)} finally {$stream.Dispose()}
 } finally {[Array]::Clear($bytes,0,$bytes.Length)}
} else {
 $bytes=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($target),$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
 try {[Console]::Out.Write([Convert]::ToBase64String($bytes))} finally {[Array]::Clear($bytes,0,$bytes.Length)}
}
