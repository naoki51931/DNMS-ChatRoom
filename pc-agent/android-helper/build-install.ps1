$ErrorActionPreference = 'Stop'
$sdk = $env:ANDROID_HOME
if (!$sdk) { $sdk = $env:ANDROID_SDK_ROOT }
if (!$sdk) { $sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$bt = Get-ChildItem (Join-Path $sdk 'build-tools') -Directory | Where-Object { $_.Name -match '^\d+\.\d+\.\d+$' } | Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
$platform = Get-ChildItem (Join-Path $sdk 'platforms') -Directory | Where-Object { $_.Name -match '^android-\d+$' -and (Test-Path (Join-Path $_.FullName 'android.jar')) } | Sort-Object { [int]($_.Name -replace 'android-','') } -Descending | Select-Object -First 1
if (!$bt -or !$platform) { throw 'Install Android SDK build-tools and platform first' }
$java = $env:JAVA_HOME
if (!$java) { $java = Join-Path $env:ProgramFiles 'Android\Android Studio\jbr' }
if (!(Test-Path (Join-Path $java 'bin\java.exe'))) { throw "Java not found at $java. Set JAVA_HOME to the Android Studio jbr directory." }
$env:JAVA_HOME = $java
$env:Path = (Join-Path $java 'bin') + ';' + $env:Path
function Run($exe, [string[]]$argv) {
 & $exe @argv
 if ($LASTEXITCODE -ne 0) { throw "Failed: $exe ($LASTEXITCODE)" }
}
$out = Join-Path $PSScriptRoot 'build'
New-Item -ItemType Directory -Force $out, "$out\classes", "$out\dex" | Out-Null
$jar = Join-Path $platform.FullName 'android.jar'
Run "$java\bin\javac.exe" @('-encoding','UTF-8','-source','8','-target','8','-classpath',$jar,'-d',"$out\classes","$PSScriptRoot\src\dnms\helper\ChatInput.java")
Run "$java\bin\jar.exe" @('cf',"$out\classes.jar",'-C',"$out\classes",'.')
Run "$($bt.FullName)\d8.bat" @('--lib',$jar,'--min-api','23','--output',"$out\dex","$out\classes.jar")
Run "$($bt.FullName)\aapt.exe" @('package','-f','-M',"$PSScriptRoot\AndroidManifest.xml",'-I',$jar,'-F',"$out\unsigned.apk")
Push-Location "$out\dex"
try { Run "$($bt.FullName)\aapt.exe" @('add',"$out\unsigned.apk",'classes.dex') } finally { Pop-Location }
Run "$($bt.FullName)\zipalign.exe" @('-f','4',"$out\unsigned.apk","$out\aligned.apk")
$key = Join-Path $out 'helper.keystore'
if (!(Test-Path $key)) { Run "$java\bin\keytool.exe" @('-genkeypair','-keystore',$key,'-storepass','android','-keypass','android','-alias','helper','-keyalg','RSA','-keysize','2048','-validity','10000','-dname','CN=DNMS Local Debug') }
Run "$($bt.FullName)\apksigner.bat" @('sign','--ks',$key,'--ks-pass','pass:android','--key-pass','pass:android','--out',"$out\helper.apk","$out\aligned.apk")
$adb = Join-Path $sdk 'platform-tools\adb.exe'
$devices = @(& $adb devices | Where-Object { $_ -match '^emulator-\d+\s+device$' })
if ($devices.Count -ne 1) { throw 'Exactly one running emulator required' }
$serial = ($devices[0] -split '\s+')[0]
Run $adb @('-s',$serial,'install','-r',"$out\helper.apk")
Write-Host 'DNMS helper installed. No message was sent.'
