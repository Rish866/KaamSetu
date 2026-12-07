$ErrorActionPreference = 'Stop'
$media = Join-Path $env:LOCALAPPDATA 'KaamSetuOpsMedia/node_modules'
$ffmpeg = Join-Path $media '@ffmpeg-installer/win32-x64/ffmpeg.exe'
$ffprobe = Join-Path $media '@ffprobe-installer/win32-x64/ffprobe.exe'
if (!$env:KAAMSETU_FFMPEG -and (Test-Path -LiteralPath $ffmpeg)) { $env:KAAMSETU_FFMPEG = $ffmpeg }
if (!$env:KAAMSETU_FFPROBE -and (Test-Path -LiteralPath $ffprobe)) { $env:KAAMSETU_FFPROBE = $ffprobe }
$voice = Join-Path $media 'espeak-ng/dist/espeak-ng.js'
if (!$env:KAAMSETU_ESPEAK_WASM -and (Test-Path -LiteralPath $voice)) { $env:KAAMSETU_ESPEAK_WASM = $voice }
node (Join-Path $PSScriptRoot 'server.mjs')
exit $LASTEXITCODE
