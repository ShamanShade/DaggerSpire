<# : batch launcher - double-click this file. The rest of it is a PowerShell script.
@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -Command "iex (${%~f0} | Out-String)"
echo.
pause
exit /b
#>

# DaggerSpire server setup for Windows.
# Installs Node.js, downloads DaggerSpire, runs the server in the background (and at every sign-in),
# and gives it a permanent public https address with Tailscale Funnel so your website can reach it.
# Safe to run again: it updates DaggerSpire to the newest version and keeps your data.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repo = 'ShamanShade/DaggerSpire'
$Port = 8787
$Root = Join-Path $env:LOCALAPPDATA 'DaggerSpire'
$App = Join-Path $Root 'app'
$Data = Join-Path $Root 'data'
$RunScript = Join-Path $Root 'run-server.ps1'
$Startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'DaggerSpire Server.vbs'

function Step($text) { Write-Host ''; Write-Host "== $text" -ForegroundColor Yellow }
function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
function Quote($s) { "'" + $s.Replace("'", "''") + "'" }  # a PowerShell string literal for any path
function Stop-DaggerSpire {
  Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.CommandLine -like '*apps/server/src/index.ts*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

try {
  Write-Host 'DaggerSpire server setup' -ForegroundColor Cyan

  # ---------------------------------------------------------------- 1. Node.js
  Step '1/5  Node.js'
  $needNode = $true
  if (Have node) { $needNode = [version]((node --version).TrimStart('v')) -lt [version]'22.18.0' }
  if ($needNode) {
    if (-not (Have winget)) { throw 'winget is missing. Install "App Installer" from the Microsoft Store, then run this setup again.' }
    Write-Host 'Installing Node.js (Windows may ask for permission)...'
    winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
    Refresh-Path
    if (-not (Have node)) { throw 'Node.js was installed but this window cannot see it yet. Close this window and run the setup again.' }
  }
  Write-Host "Node.js $(node --version)"

  # ---------------------------------------------------------------- 2. Download DaggerSpire
  Step '2/5  Downloading the newest DaggerSpire'
  New-Item -ItemType Directory -Force -Path $Root, $Data | Out-Null
  $zip = Join-Path $env:TEMP 'daggerspire.zip'
  $unpacked = Join-Path $env:TEMP 'daggerspire-src'
  Invoke-WebRequest "https://github.com/$Repo/archive/refs/heads/main.zip" -OutFile $zip -UseBasicParsing
  if (Test-Path $unpacked) { Remove-Item $unpacked -Recurse -Force }
  Expand-Archive $zip -DestinationPath $unpacked
  Stop-DaggerSpire  # the old copy can't be replaced while it runs; your data folder is untouched
  Start-Sleep -Seconds 1
  if (Test-Path $App) { Remove-Item $App -Recurse -Force }
  Move-Item (Get-ChildItem $unpacked -Directory | Select-Object -First 1).FullName $App
  Remove-Item $zip -Force

  Push-Location $App
  npm ci --workspace '@daggerspire/server' --omit=dev --ignore-scripts --no-audit --no-fund
  $npmFailed = $LASTEXITCODE
  Pop-Location
  if ($npmFailed) { throw 'Installing the server packages failed (see the messages above).' }

  # ---------------------------------------------------------------- 3. Run in the background, now and at sign-in
  Step '3/5  Starting the server'
  # Optional AI helper: a Google Gemini or Anthropic API key, kept in your data folder and readable only by your account.
  $KeyFile = Join-Path $Data 'anthropic-key.txt'
  $GeminiFile = Join-Path $Data 'gemini-key.txt'
  if (-not (Test-Path $KeyFile) -and -not (Test-Path $GeminiFile)) {
    Write-Host 'Optional AI helper: paste a Google Gemini API key (free at aistudio.google.com/apikey)' -ForegroundColor Cyan
    Write-Host 'or an Anthropic API key (console.anthropic.com), or just press Enter to skip.' -ForegroundColor Cyan
    $apiKey = (Read-Host 'API key').Trim()
    if ($apiKey) {
      $target = if ($apiKey.StartsWith('sk-ant-')) { $KeyFile } else { $GeminiFile }
      Set-Content -Path $target -Value $apiKey -Encoding ASCII
      icacls $target /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
      Write-Host "AI helper key saved ($(if ($target -eq $KeyFile) { 'Anthropic' } else { 'Gemini' }))."
    }
  }
  @(
    "`$env:PORT = '$Port'",
    "`$env:HOST = '127.0.0.1'",  # only reachable through Tailscale, not your local network
    "`$env:DB_PATH = $(Quote (Join-Path $Data 'daggerspire.db'))",
    "if (Test-Path $(Quote $KeyFile)) { `$env:ANTHROPIC_API_KEY = (Get-Content $(Quote $KeyFile) -Raw).Trim() }",
    "if (Test-Path $(Quote $GeminiFile)) { `$env:GEMINI_API_KEY = (Get-Content $(Quote $GeminiFile) -Raw).Trim() }",
    "Set-Location $(Quote $App)",
    "node apps/server/src/index.ts *>> $(Quote (Join-Path $Data 'server.log'))"
  ) | Set-Content -Path $RunScript -Encoding UTF8

  $launch = 'powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $RunScript + '"'
  # A tiny script in your Startup folder starts the server hidden each time you sign in.
  "CreateObject(""WScript.Shell"").Run ""$($launch.Replace('"', '""'))"", 0, False" | Set-Content -Path $Startup -Encoding Unicode
  Start-Process powershell.exe -WindowStyle Hidden -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$RunScript`"")

  $ok = $false
  for ($i = 0; $i -lt 20 -and -not $ok; $i++) {
    Start-Sleep -Seconds 1
    try { $ok = (Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 2).ok } catch {}
  }
  if (-not $ok) { throw "The server did not start. Its log is at $(Join-Path $Data 'server.log')" }
  Write-Host "Server running on this PC (port $Port). Data: $Data"

  # ---------------------------------------------------------------- 4. Tailscale Funnel: a permanent public https address
  Step '4/5  Public address (Tailscale Funnel)'
  $ts = "$env:ProgramFiles\Tailscale\tailscale.exe"
  if (-not (Test-Path $ts)) {
    if (-not (Have winget)) { throw 'winget is missing. Install Tailscale from https://tailscale.com/download/windows, then run this setup again.' }
    Write-Host 'Installing Tailscale (Windows may ask for permission)...'
    winget install --id Tailscale.Tailscale -e --accept-source-agreements --accept-package-agreements
    Start-Sleep -Seconds 5
  }
  if (-not (Test-Path $ts)) { throw 'Tailscale did not install. Install it from https://tailscale.com/download/windows, then run this setup again.' }

  & $ts status *> $null
  if ($LASTEXITCODE) {
    Write-Host 'Sign in to Tailscale in the browser window that opens (a free account is fine)...' -ForegroundColor Cyan
    & $ts up
    if ($LASTEXITCODE) { throw 'Tailscale sign-in did not finish. Run this setup again to retry.' }
  }
  Write-Host 'Turning on Funnel. If it shows a link, open it, allow Funnel for this computer, then come back here.' -ForegroundColor Cyan
  & $ts funnel --bg $Port
  if ($LASTEXITCODE) { throw 'Tailscale Funnel could not be turned on (see the message above).' }

  $dns = ((& $ts status --json | Out-String) | ConvertFrom-Json).Self.DNSName.TrimEnd('.')
  $url = "https://$dns"

  # ---------------------------------------------------------------- 5. Check from the internet and finish
  Step '5/5  Checking the public address'
  $public = $false
  for ($i = 0; $i -lt 12 -and -not $public; $i++) {
    try { $public = (Invoke-RestMethod "$url/api/health" -TimeoutSec 10).ok } catch { Start-Sleep -Seconds 10 }
  }
  if ($public) { Write-Host "Reachable at $url" -ForegroundColor Green }
  else { Write-Host "Not reachable yet at $url. New addresses can take a few minutes; the steps below still apply." -ForegroundColor DarkYellow }

  try { Set-Clipboard -Value $url } catch {}
  Write-Host ''
  Write-Host '================================================================' -ForegroundColor Green
  Write-Host " Your server address (copied to the clipboard):  $url" -ForegroundColor Green
  Write-Host '================================================================' -ForegroundColor Green
  Write-Host @"

Last step (only the first time):
  1. In the GitHub page that opens, add a variable named  API_URL  with the value  $url
  2. Then go to Actions -> Deploy website -> Run workflow.
Your website will then have accounts, sign-in and live campaigns.

Good to know:
  - Players can only connect while this PC is on and awake.
  - The server starts by itself when you sign in to Windows.
  - Run this file again any time to update DaggerSpire. Your data stays in:
    $Data
  - AI helper: to add or change the API key later, delete gemini-key.txt (or anthropic-key.txt) in that folder and run this file again.
"@
  Start-Process "https://github.com/$Repo/settings/variables/actions/new"
}
catch {
  Write-Host ''
  Write-Host "Setup stopped: $($_.Exception.Message)" -ForegroundColor Red
}
