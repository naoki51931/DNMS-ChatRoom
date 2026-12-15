param([Parameter(Mandatory=$true)][string]$EnginePath)
$ErrorActionPreference = 'Stop'
$engine = (Resolve-Path -LiteralPath $EnginePath).Path
if ([IO.Path]::GetExtension($engine) -ne '.exe') { throw 'Expected engine executable' }
$python = Get-Command python.exe -ErrorAction Stop
& $python.Source -c "import sys; sys.exit(0 if sys.version_info >= (3,10) else 1)"
if ($LASTEXITCODE -ne 0) { throw 'Python 3.10+ required' }
$root = Join-Path $env:LOCALAPPDATA 'DNMSVoice'
New-Item -ItemType Directory -Force -Path $root | Out-Null
Copy-Item -LiteralPath $engine -Destination (Join-Path $root 'dnms_voice.exe') -Force
foreach ($name in @('server.py','tts.py','model_cache.py')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $root -Force
}
Write-Host "Installed to $root"
Write-Host 'Configure DNMS_VOICE_TOKEN, DNMS_WHISPER_MODEL and Style-Bert-VITS2 separately.'
Write-Host 'No models or drivers were downloaded. Use a trusted engine build with its required DLLs.'
