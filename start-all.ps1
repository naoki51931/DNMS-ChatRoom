param([string]$VoiceRoot = "$HOME\Style-Bert-VITS2", [string]$ModelDir = "", [string]$VoiceEnv = "sbv2")
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (!$env:DNMS_VOICE_AGENT_TOKEN) {
    $secret = Read-Host "Voice Agent Token" -AsSecureString
    $env:DNMS_VOICE_AGENT_TOKEN = [System.Net.NetworkCredential]::new('', $secret).Password
}
if (!$env:DNMS_VOICE_AGENT_TOKEN) { throw "Voice Agent Token required" }
$python = (Get-Command python.exe).Source
$node = (Get-Command node.exe).Source
$logDir = Join-Path $PSScriptRoot 'logs\start-all'
New-Item -ItemType Directory -Force $logDir | Out-Null
$services = @()
function Test-Voice {
    try { $m = Invoke-RestMethod 'http://127.0.0.1:5000/models/info' -TimeoutSec 3
        return [bool]($m.PSObject.Properties | Where-Object { $_.Value.model_path -match '[\\/]nao[\\/]nao\.onnx$' })
    } catch { return $false }
}
function Add-Service($name,$exe,$arguments,$directory) {
    $script:services += [pscustomobject]@{Name=$name;Exe=$exe;Arguments=$arguments;Directory=$directory;Process=$null;Next=[datetime]::MinValue;Restarts=0}
}
function Start-ServiceProcess($s) {
    $s.Process = Start-Process -FilePath $s.Exe -ArgumentList $s.Arguments -WorkingDirectory $s.Directory -NoNewWindow -PassThru -RedirectStandardOutput (Join-Path $logDir ($s.Name+'.out.log')) -RedirectStandardError (Join-Path $logDir ($s.Name+'.err.log'))
    Write-Host "[START] $($s.Name) PID=$($s.Process.Id)" -ForegroundColor Green
}
try {
    if (!(Test-Voice)) {
        if (!(Test-Path (Join-Path $VoiceRoot 'server_fastapi.py'))) { throw "Voice server not found: $VoiceRoot" }
        $conda = $env:CONDA_EXE
        if (!$conda) { throw "Start from Anaconda PowerShell or set CONDA_EXE" }
        $env:CUDA_VISIBLE_DEVICES = '-1'
        $argsVoice = "run --no-capture-output -n $VoiceEnv python server_fastapi.py --cpu"
        if ($ModelDir) { $argsVoice += ' --dir "' + $ModelDir + '"' }
        Add-Service 'voice-model' $conda $argsVoice $VoiceRoot
        Start-ServiceProcess $services[-1]
        Write-Host 'Waiting for Nao ONNX model...'
        $deadline = (Get-Date).AddMinutes(5)
        while (!(Test-Voice)) {
            if ($services[-1].Process.HasExited -or (Get-Date) -gt $deadline) { throw "Voice startup failed; inspect $logDir" }
            Start-Sleep 3
        }
    } else { Write-Host '[READY] Existing Nao voice server (not managed)' -ForegroundColor Green }
    Add-Service 'chatroom-pc' $node 'pc-agent/start-pc.mjs' $PSScriptRoot
    Add-Service 'remote-voice' $python '-u voice-agent/remote_voice.py' $PSScriptRoot
    foreach ($s in $services) { if (!$s.Process) { Start-ServiceProcess $s } }
    Write-Host "Running. Ctrl+C stops managed processes. Logs: $logDir"
    while ($true) {
        foreach ($s in $services) {
            if ($s.Process.HasExited) {
                if ($s.Next -eq [datetime]::MinValue) {
                    $s.Next = (Get-Date).AddSeconds(10)
                    Write-Warning "$($s.Name) exited; restart in 10 seconds"
                }
                if ((Get-Date) -ge $s.Next) {
                    if ($s.Restarts -ge 5) { throw "$($s.Name) restart limit reached; inspect logs" }
                    $s.Restarts++; $s.Next = [datetime]::MinValue
                    Start-ServiceProcess $s
                }
            }
        }
        Start-Sleep 2
    }
} finally {
    foreach ($s in $services) {
        if ($s.Process -and !$s.Process.HasExited) {
            & taskkill.exe /PID $s.Process.Id /T /F 2>$null | Out-Null
        }
    }
    Write-Host 'Managed services stopped.'
}
