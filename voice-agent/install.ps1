param([Parameter(Mandatory=$true)][string]$EnginePath,[string]$ModelManifest,[switch]$AcceptModelLicenses)
$ErrorActionPreference = 'Stop'
$engine = (Resolve-Path -LiteralPath $EnginePath).Path
if ([IO.Path]::GetExtension($engine) -ne '.exe') { throw 'Expected engine executable' }
$python = Get-Command python.exe -ErrorAction Stop
& $python.Source -c "import sys; sys.exit(0 if sys.version_info >= (3,10) else 1)"
if ($LASTEXITCODE -ne 0) { throw 'Python 3.10+ required' }
$root = Join-Path $env:LOCALAPPDATA 'DNMSVoice'
New-Item -ItemType Directory -Force -Path $root | Out-Null
Copy-Item -LiteralPath $engine -Destination (Join-Path $root 'dnms_voice.exe') -Force
foreach ($name in @('onnxruntime.dll','onnxruntime_providers_shared.dll')) {
    $dll = Join-Path (Split-Path -Parent $engine) $name
    if (Test-Path -LiteralPath $dll -PathType Leaf) {
        Copy-Item -LiteralPath $dll -Destination $root -Force
    }
}
& (Join-Path $root 'dnms_voice.exe') --self-test
if ($LASTEXITCODE -ne 0) { throw 'Installed engine self-test failed' }
foreach ($name in @('server.py','tts.py','model_cache.py','setup_models.py','stt_worker.py')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $root -Force
}
if ($ModelManifest) {
    $manifest = (Resolve-Path -LiteralPath $ModelManifest).Path
    $setupArgs = @((Join-Path $root 'setup_models.py'), $manifest)
    if ($AcceptModelLicenses) { $setupArgs += '--accept-licenses' }
    & $python.Source @setupArgs
    if ($LASTEXITCODE -ne 0) { throw 'Model setup failed' }
}
Write-Host "Installed to $root"
Write-Host 'Configure DNMS_VOICE_TOKEN, DNMS_WHISPER_MODEL and Style-Bert-VITS2 separately.'
Write-Host 'Drivers are not downloaded; models require explicit manifest and license acceptance. Use a trusted engine build with its required DLLs.'
