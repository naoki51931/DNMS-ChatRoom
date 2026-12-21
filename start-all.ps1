param([string]$VoiceRoot = "$HOME\Style-Bert-VITS2", [string]$ModelDir = "", [string]$VoiceEnv = "sbv2", [string]$SttEnv = "dnms-stt")
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
Write-Host '[INIT] DNMS startup' -ForegroundColor Cyan
$env:PYTHONUNBUFFERED = '1'
$secretPath = Join-Path $PSScriptRoot 'config\secrets.local.json'
$names = @('DNMS_VOICE_AGENT_TOKEN','DNMS_CALL_OPERATOR_TOKEN')
$values = @{}
if (Test-Path -LiteralPath $secretPath) {
    try { $saved = Get-Content -LiteralPath $secretPath -Raw | ConvertFrom-Json } catch { throw 'Invalid local secrets JSON' }
    foreach ($name in $names) {
        $encrypted = $saved.$name
        if ($encrypted -is [string] -and $encrypted) {
            try { $values[$name] = [System.Net.NetworkCredential]::new('', (ConvertTo-SecureString $encrypted)).Password } catch { throw "Cannot decrypt $name for this Windows user" }
        }
    }
}
$changed = !(Test-Path -LiteralPath $secretPath)
foreach ($name in $names) {
    $existing = [Environment]::GetEnvironmentVariable($name,'Process')
    if ($existing) { if ($values[$name] -ne $existing) { $changed = $true }; $values[$name] = $existing }
    if (!$values[$name]) {
        $secret = Read-Host $name -AsSecureString
        $values[$name] = [System.Net.NetworkCredential]::new('', $secret).Password
        $changed = $true
    }
    if (!$values[$name]) { throw "$name required" }
    if ($name -eq 'DNMS_CALL_OPERATOR_TOKEN') { [Environment]::SetEnvironmentVariable($name,$null,'Process') }
    else { [Environment]::SetEnvironmentVariable($name,$values[$name],'Process') }
}
if ($changed) {
    New-Item -ItemType Directory -Force (Split-Path $secretPath -Parent) | Out-Null
    $encryptedValues = @{}
    foreach ($name in $names) { $encryptedValues[$name] = ConvertFrom-SecureString (ConvertTo-SecureString $values[$name] -AsPlainText -Force) }
    $temp = $secretPath + '.tmp'
    $encryptedValues | ConvertTo-Json | Set-Content -LiteralPath $temp -Encoding UTF8
    Move-Item -LiteralPath $temp -Destination $secretPath -Force
}
$values.Clear()
Write-Host '[READY] Local encrypted secrets loaded' -ForegroundColor Green
$python = (Get-Command python.exe).Source
$node = (Get-Command node.exe).Source
$conda = $env:CONDA_EXE
if (!$conda) { throw "Start from Anaconda PowerShell or set CONDA_EXE" }
Write-Host "[INIT] Locating $SttEnv Python" -ForegroundColor Cyan
$condaRoot = Split-Path (Split-Path $conda -Parent) -Parent
$sttPython = Join-Path $condaRoot "envs\$SttEnv\python.exe"
if (!(Test-Path -LiteralPath $sttPython -PathType Leaf)) {
    $envList = conda env list --json | ConvertFrom-Json
    $match = @($envList.envs | Where-Object { (Split-Path $_ -Leaf) -eq $SttEnv })
    if ($match.Count -ne 1) { throw "Cannot locate conda environment $SttEnv" }
    $sttPython = Join-Path $match[0] 'python.exe'
}
if (!(Test-Path -LiteralPath $sttPython -PathType Leaf)) { throw "STT Python not found: $sttPython" }
$env:DNMS_VOICE_PYTHON = $sttPython
Write-Host "[INIT] Audio route probe ($SttEnv)" -ForegroundColor Cyan
$probe = Start-Process -FilePath $conda -ArgumentList "run --no-capture-output -n $SttEnv python -u voice-agent/audio_route.py --probe" -WorkingDirectory $PSScriptRoot -NoNewWindow -PassThru
if (!$probe.WaitForExit(30000)) {
    & taskkill.exe /PID $probe.Id /T /F | Out-Null
    Write-Warning 'Audio route probe timed out; external calls must pass their own route check.'
} elseif ($probe.ExitCode -ne 0) {
    Write-Warning "Audio route probe failed ($($probe.ExitCode)); external calls must pass their own route check."
} else { Write-Host '[READY] Audio route probe OK' -ForegroundColor Green }
Write-Host "[READY] Voice bridge Python: $env:DNMS_VOICE_PYTHON" -ForegroundColor Cyan
$logDir = Join-Path $PSScriptRoot 'logs\start-all'
New-Item -ItemType Directory -Force $logDir | Out-Null
$services = @()
$logOffsets = @{}
$colors = @{'voice-model'='Cyan';'chatroom-pc'='Green';'remote-voice'='Magenta'}
function Show-ServiceLogs {
    foreach ($s in $services) {
        foreach ($kind in @('out','err')) {
            $path = Join-Path $logDir ($s.Name+'.'+$kind+'.log')
            if (!(Test-Path $path)) { continue }
            $stream = $null; $reader = $null
            try {
                $stream = [System.IO.File]::Open($path,'Open','Read','ReadWrite')
                $offset = [long]$logOffsets[$path]
                if ($offset -gt $stream.Length) { $offset = 0 }
                $stream.Position = $offset
                $reader = New-Object System.IO.StreamReader($stream,[System.Text.Encoding]::UTF8)
                $chunk = $reader.ReadToEnd()
                $logOffsets[$path] = $stream.Position
                if ($chunk) {
                    foreach ($line in ($chunk -split "\r?\n")) {
                        if (!$line.Trim()) { continue }
                        $color = $colors[$s.Name]; if ($kind -eq 'err') { $color = 'Yellow' }
                        Write-Host ('[{0:HH:mm:ss}][{1}][{2}] {3}' -f (Get-Date),$s.Name,$kind,$line) -ForegroundColor $color
                    }
                }
            } catch [System.IO.IOException] { Write-Verbose "Log temporarily unavailable: $path" } finally { if ($reader) { $reader.Dispose() } elseif ($stream) { $stream.Dispose() } }
        }
    }
}
function Test-Voice {
    try { $m = Invoke-RestMethod 'http://127.0.0.1:5000/models/info' -TimeoutSec 3
        return [bool]($m.PSObject.Properties | Where-Object { $_.Value.model_path -match '[\\/]nao[\\/]nao\.onnx$' })
    } catch { return $false }
}
function Add-Service($name,$exe,$arguments,$directory) {
    $script:services += [pscustomobject]@{Name=$name;Exe=$exe;Arguments=$arguments;Directory=$directory;Process=$null;Next=[datetime]::MinValue;Restarts=0}
}
function Start-ServiceProcess($s) {
    foreach ($kind in @('out','err')) { $logOffsets[(Join-Path $logDir ($s.Name+'.'+$kind+'.log'))] = 0 }
    $s.Process = Start-Process -FilePath $s.Exe -ArgumentList $s.Arguments -WorkingDirectory $s.Directory -NoNewWindow -PassThru -RedirectStandardOutput (Join-Path $logDir ($s.Name+'.out.log')) -RedirectStandardError (Join-Path $logDir ($s.Name+'.err.log'))
    Write-Host "[START] $($s.Name) PID=$($s.Process.Id)" -ForegroundColor Green
}
try {
    Write-Host '[INIT] Checking Nao voice server' -ForegroundColor Cyan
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
            Show-ServiceLogs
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
        Show-ServiceLogs
        Start-Sleep 1
    }
} finally {
    foreach ($s in $services) {
        if ($s.Process -and !$s.Process.HasExited) {
            & taskkill.exe /PID $s.Process.Id /T /F 2>$null | Out-Null
        }
    }
    Write-Host 'Managed services stopped.'
}
