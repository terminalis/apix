param([string]$Version)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$rel = Join-Path $root 'src-tauri\target\release'
$manifest = Join-Path $root 'Package.appxmanifest'
$arch = 'x64'

if ($Version) {
  $ver = "$Version.0"
} else {
  $ver = ([xml](Get-Content $manifest -Raw)).Package.Identity.Version
}
if ($ver -like '0.*') { throw "Package version $ver has major 0, which the Store rejects. Use >= 1.0.0." }

$makeappx = Get-ChildItem (Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin') -Recurse -Filter makeappx.exe -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -match '\\x64\\' } | Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
if (-not $makeappx) { throw 'makeappx.exe not found. Install the Windows SDK.' }

$files = @('apix.exe', 'DirectML.dll') | ForEach-Object { Join-Path $rel $_ }
foreach ($f in $files) {
  if (-not (Test-Path $f)) { throw "Missing build artifact: $f (run the release build first)." }
}

$payload = Join-Path $env:TEMP 'apix-msix-payload'
if (Test-Path $payload) { Remove-Item $payload -Recurse -Force }
New-Item -ItemType Directory -Force $payload | Out-Null
Copy-Item $files $payload
Copy-Item (Join-Path $root 'LICENSE'), (Join-Path $root 'LICENSE-EXCEPTION.txt'), (Join-Path $root 'THIRD_PARTY_NOTICES.txt') $payload
Copy-Item (Join-Path $root 'Assets') (Join-Path $payload 'Assets') -Recurse

$enc = New-Object System.Text.UTF8Encoding($false)
$mxText = [IO.File]::ReadAllText($manifest)
$mxText = $mxText -replace '(?m)^(\s*)Version="[\d.]+"', ('${1}Version="' + $ver + '"')
[IO.File]::WriteAllText((Join-Path $payload 'AppxManifest.xml'), $mxText, $enc)

$makepri = Join-Path (Split-Path $makeappx -Parent) 'makepri.exe'
$priConfig = Join-Path $env:TEMP 'apix-priconfig.xml'
& $makepri createconfig /cf $priConfig /dq en-US /o | Out-Null
if ($LASTEXITCODE -ne 0) { throw "makepri createconfig failed (exit $LASTEXITCODE)" }
& $makepri new /pr $payload /cf $priConfig /of (Join-Path $payload 'resources.pri') /o | Out-Null
if ($LASTEXITCODE -ne 0) { throw "makepri failed (exit $LASTEXITCODE)" }

$outDir = Join-Path $root 'out'
New-Item -ItemType Directory -Force $outDir | Out-Null
$out = Join-Path $outDir ('Apix_{0}_{1}.msix' -f $ver, $arch)
if (Test-Path $out) { Remove-Item $out -Force }

& $makeappx pack /o /d $payload /p $out
if ($LASTEXITCODE -ne 0) { throw "makeappx failed (exit $LASTEXITCODE)" }

$mb = [math]::Round((Get-Item $out).Length / 1MB, 2)
('Built {0} ({1} MB), unsigned.' -f $out, $mb)
