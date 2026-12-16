# Ajan Komuta Merkezi launcher: builds if needed, starts the server hidden (no terminal), opens the app window.
# Run through start.vbs (no console flash) or directly. -ServerOnly starts the server without opening a window.
# NOTE: keep this file ASCII-only (Windows PowerShell 5.1 reads BOM-less files as ANSI).
param([switch]$ServerOnly)
$ErrorActionPreference = 'Stop'

$root    = Split-Path -Parent $PSScriptRoot
$port    = if ($env:PORT) { [int]$env:PORT } else { 4777 }
$url     = "http://127.0.0.1:$port"
$dist    = Join-Path $root 'dist\dashboard.js'
$logDir  = Join-Path $env:USERPROFILE '.collab-workspace\logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log     = Join-Path $logDir 'launcher.log'

function Log($m) { "$((Get-Date).ToString('s')) $m" | Add-Content -Path $log -Encoding UTF8 }
function Show-Error($msg) {
  Log "ERROR: $msg"
  try { Add-Type -AssemblyName PresentationFramework; [void][System.Windows.MessageBox]::Show($msg, 'Ajan Komuta Merkezi', 'OK', 'Error') } catch { }
}
function Get-State { try { Invoke-RestMethod -Uri "$url/api/state" -TimeoutSec 2 } catch { $null } }
function Find-Exe($name, $fallbacks) {
  $c = Get-Command $name -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  foreach ($f in $fallbacks) { if ($f -and (Test-Path $f)) { return $f } }
  return $null
}

try {
  # Refresh PATH from the registry so a freshly installed Node/agy is found even when started from an old shell.
  $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')

  $node = Find-Exe 'node' @("$env:ProgramFiles\nodejs\node.exe")
  if (-not $node) { Show-Error 'Node.js bulunamadi. https://nodejs.org adresinden kurun, sonra tekrar acin.'; exit 1 }

  # 1) Build when dist is missing or older than the sources.
  $needsBuild = -not (Test-Path $dist) -or -not (Test-Path (Join-Path $root 'dist\web\index.html'))
  if (-not $needsBuild) {
    $newest = Get-ChildItem (Join-Path $root 'src'),(Join-Path $root 'web') -Recurse -File | Where-Object { $_.FullName -notlike '*\node_modules\*' } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($newest -and $newest.LastWriteTime -gt (Get-Item $dist).LastWriteTime) { $needsBuild = $true }
  }
  if ($needsBuild) {
    Log 'building'
    $npm = Find-Exe 'npm.cmd' @("$env:ProgramFiles\nodejs\npm.cmd")
    if (-not $npm) { Show-Error 'npm bulunamadi; proje derlenemedi.'; exit 1 }
    $nmLock = Join-Path $root 'node_modules\.package-lock.json'
    $lockNewer = (-not (Test-Path $nmLock)) -or ((Get-Item (Join-Path $root 'package-lock.json')).LastWriteTime -gt (Get-Item $nmLock).LastWriteTime)
    if ((-not (Test-Path (Join-Path $root 'node_modules'))) -or $lockNewer) {
      Start-Process -FilePath $npm -ArgumentList 'install' -WorkingDirectory $root -WindowStyle Hidden -Wait -RedirectStandardOutput (Join-Path $logDir 'npm-install.log') -RedirectStandardError (Join-Path $logDir 'npm-install.err.log')
    }
    $p = Start-Process -FilePath $npm -ArgumentList 'run','build' -WorkingDirectory $root -WindowStyle Hidden -Wait -PassThru -RedirectStandardOutput (Join-Path $logDir 'build.log') -RedirectStandardError (Join-Path $logDir 'build.err.log')
    if ($p.ExitCode -ne 0 -or -not (Test-Path $dist)) { Show-Error "Derleme basarisiz. Ayrintilar: $logDir\build.log"; exit 1 }
  }

  # 2) Is a server already up, and is it the current build?
  $buildId = [long][Math]::Floor(((Get-Item $dist).LastWriteTimeUtc - [datetime]'1970-01-01').TotalMilliseconds)
  $st = Get-State
  $busy = $st -and @($st.running).Count -gt 0
  if ($st -and $st.buildId -and [Math]::Abs([long]$st.buildId - $buildId) -le 5) {
    Log 'server already running (current build)'
  } elseif ($st -and $busy) {
    # A stale server with running jobs: replacing it would kill them. Keep it and just open the window.
    Log 'stale server is busy; keeping it'
    if (-not $ServerOnly) { try { Add-Type -AssemblyName PresentationFramework; [void][System.Windows.MessageBox]::Show('Sunucu eski surumde ve su an calisan isler var; kesmemek icin yeniden baslatilmadi. Isler bitince uygulamayi kapatip kisayoldan yeniden acin.', 'Ajan Komuta Merkezi', 'OK', 'Information') } catch { } }
  } else {
    if ($st) {
      Log 'stale server found; replacing'
      $stopped = $false
      if ($st.buildId) { try { Invoke-RestMethod -Method Post -Uri "$url/api/shutdown" -ContentType 'application/json' -Body '{}' -TimeoutSec 3 | Out-Null; $stopped = $true } catch { } }
      if (-not $stopped) {
        # Older builds have no shutdown endpoint, and newer ones refuse it without the panel's token: stop only our own dashboard process listening on the port.
        $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($conn) {
          $cmd = (Get-CimInstance Win32_Process -Filter "ProcessId=$($conn.OwningProcess)" -ErrorAction SilentlyContinue).CommandLine
          if ($cmd -like '*dashboard.js*') { Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue }
          else { Show-Error "$port numarali portu baska bir program kullaniyor."; exit 1 }
        }
      }
      for ($i = 0; $i -lt 20 -and (Get-State); $i++) { Start-Sleep -Milliseconds 300 }
    }
    Log 'starting server'
    Start-Process -FilePath $node -ArgumentList ('"' + $dist + '"') -WorkingDirectory $root -WindowStyle Hidden `
      -RedirectStandardOutput (Join-Path $logDir 'dashboard.out.log') -RedirectStandardError (Join-Path $logDir 'dashboard.err.log')
    $up = $false
    for ($i = 0; $i -lt 60; $i++) { if (Get-State) { $up = $true; break }; Start-Sleep -Milliseconds 500 }
    if (-not $up) { Show-Error "Sunucu baslamadi. Ayrintilar: $logDir\dashboard.err.log"; exit 1 }
  }

  if ($ServerOnly) { exit 0 }

  # 3) Open the app window (Edge/Chrome app mode: no address bar, own taskbar entry), else the default browser.
  $edge   = Find-Exe 'msedge.exe' @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe")
  $chrome = Find-Exe 'chrome.exe' @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe")
  $browser = if ($edge) { $edge } else { $chrome }
  if ($browser) { Start-Process -FilePath $browser -ArgumentList "--app=$url", '--window-size=1440,900' }
  else { Start-Process $url }
  Log 'window opened'
} catch {
  Show-Error ("Beklenmeyen hata: " + $_.Exception.Message)
  exit 1
}
