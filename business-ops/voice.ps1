param([string]$InputFile,[string]$OutputFile,[string]$Language)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$reader = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $voice = $reader.GetInstalledVoices() | Where-Object {
    $_.Enabled -and ($_.VoiceInfo.Culture.Name -eq $Language -or $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq $Language)
  } | Select-Object -First 1
  if (!$voice) { throw "Install an enabled $Language voice or configure eSpeak NG." }
  $reader.SelectVoice($voice.VoiceInfo.Name)
  $reader.SetOutputToWaveFile($OutputFile)
  $reader.Speak([System.IO.File]::ReadAllText($InputFile,[System.Text.Encoding]::UTF8))
} finally {
  $reader.Dispose()
}
