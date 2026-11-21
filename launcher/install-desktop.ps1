# Creates the "Ajan Komuta Merkezi" desktop shortcut (and Start Menu entry) with its own icon.
#   powershell -ExecutionPolicy Bypass -File launcher\install-desktop.ps1            create shortcuts
#   ... -Autostart                                                                    also start the server when you sign in to Windows
#   ... -Remove                                                                       remove everything this script created
# NOTE: keep this file ASCII-only (Windows PowerShell 5.1 reads BOM-less files as ANSI).
param([switch]$Autostart, [switch]$Remove)
$ErrorActionPreference = 'Stop'

$root    = Split-Path -Parent $PSScriptRoot
$vbs     = Join-Path $PSScriptRoot 'start.vbs'
$ico     = Join-Path $PSScriptRoot 'app.ico'
$name    = 'Ajan Komuta Merkezi'
$desktop = [Environment]::GetFolderPath('Desktop')
$startM  = Join-Path ([Environment]::GetFolderPath('Programs')) "$name.lnk"
$startUp = Join-Path ([Environment]::GetFolderPath('Startup')) "$name (sunucu).lnk"
$deskLnk = Join-Path $desktop "$name.lnk"

if ($Remove) {
  foreach ($f in @($deskLnk, $startM, $startUp)) { if (Test-Path $f) { Remove-Item $f -Force; "removed: $f" } }
  return
}

# --- icon: rounded indigo square with a small agent network, drawn with GDI+ and saved as a PNG-in-ICO ---
Add-Type -AssemblyName System.Drawing
$size = 256
$bmp = New-Object System.Drawing.Bitmap $size, $size
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'; $g.Clear([System.Drawing.Color]::Transparent)
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$r = 56; $d = $r * 2
$path.AddArc(8, 8, $d, $d, 180, 90); $path.AddArc($size - 8 - $d, 8, $d, $d, 270, 90)
$path.AddArc($size - 8 - $d, $size - 8 - $d, $d, $d, 0, 90); $path.AddArc(8, $size - 8 - $d, $d, $d, 90, 90); $path.CloseFigure()
$grad = New-Object System.Drawing.Drawing2D.LinearGradientBrush ([System.Drawing.Point]::new(0,0)), ([System.Drawing.Point]::new($size,$size)), ([System.Drawing.Color]::FromArgb(255,79,70,229)), ([System.Drawing.Color]::FromArgb(255,168,85,247))
$g.FillPath($grad, $path)
$pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(235,255,255,255)), 9
$pen.StartCap = 'Round'; $pen.EndCap = 'Round'
$hub = [System.Drawing.PointF]::new(128, 112)
$nodes = @([System.Drawing.PointF]::new(70, 178), [System.Drawing.PointF]::new(186, 178), [System.Drawing.PointF]::new(128, 62))
foreach ($n in $nodes) { $g.DrawLine($pen, $hub, $n) }
$white = [System.Drawing.Brushes]::White
$g.FillEllipse($white, 128 - 26, 112 - 26, 52, 52)
foreach ($n in $nodes) { $g.FillEllipse($white, $n.X - 16, $n.Y - 16, 32, 32) }
$g.Dispose()
$ms = New-Object System.IO.MemoryStream
$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $png = $ms.ToArray(); $ms.Dispose(); $bmp.Dispose()
$fs = [System.IO.File]::Create($ico); $bw = New-Object System.IO.BinaryWriter($fs)
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]1)
$bw.Write([byte]0); $bw.Write([byte]0); $bw.Write([byte]0); $bw.Write([byte]0)
$bw.Write([uint16]1); $bw.Write([uint16]32); $bw.Write([uint32]$png.Length); $bw.Write([uint32]22)
$bw.Write($png); $bw.Dispose(); $fs.Dispose()

# --- shortcuts ---
$sh = New-Object -ComObject WScript.Shell
function New-Lnk($path, $arguments) {
  $l = $sh.CreateShortcut($path)
  $l.TargetPath = "$env:WINDIR\System32\wscript.exe"
  $l.Arguments = $arguments
  $l.WorkingDirectory = $root
  $l.IconLocation = "$ico,0"
  $l.Description = 'Ajan Komuta Merkezi: Claude yonetici + Antigravity/Claude iscileri'
  $l.WindowStyle = 7
  $l.Save()
  "created: $path"
}
New-Lnk $deskLnk ('"' + $vbs + '"')
New-Lnk $startM  ('"' + $vbs + '"')
if ($Autostart) { New-Lnk $startUp ('"' + $vbs + '" /serveronly') }
"done. Open '$name' from the desktop."
