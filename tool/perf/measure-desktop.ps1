<#
Measures launch time, memory, CPU, threads and handles of a desktop build.

  .\tool\perf\measure-desktop.ps1 -Exe <path to release exe> -Label flutter -Runs 6

Each run: start the exe, time until a main window exists ("window"), time until
the window shows drawn UI ("content", read with PrintWindow so other windows
on top do not count) and until the UI stops changing ("settled"), wait
-IdleSeconds, then sum memory, threads and handles over the whole process tree
(the app and any child process such as WebView2) and measure CPU use over
-CpuSeconds. The app is closed after each run.

The app's profile folders (-ProfileDir) are moved aside for the measurements
and put back afterwards, so real data is not touched. Run 1 starts on a fresh
profile (first launch); later runs reuse the one it made. Close the app first.
Writes one JSON file per label into -OutDir (results/ next to this script).

For the Tauri build, also pass the Flutter profile folder, or its first run
imports the old data.
#>
param(
  [Parameter(Mandatory)] [string] $Exe,
  [Parameter(Mandatory)] [string] $Label,
  [string[]] $ProfileDir = @(),
  [int] $Runs = 6,
  [int] $IdleSeconds = 10,
  [int] $CpuSeconds = 20,
  [string] $OutDir = (Join-Path $PSScriptRoot 'results'),
  [hashtable] $Env = @{},
  [string] $ShotDir = ""
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class PerfWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
}
'@
[void][PerfWin]::SetProcessDPIAware()

function Get-Tree([int] $RootId) {
  $all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId
  $ids = [System.Collections.Generic.List[int]]::new(); $ids.Add($RootId)
  for ($i = 0; $i -lt $ids.Count; $i++) {
    foreach ($p in $all) { if ($p.ParentProcessId -eq $ids[$i] -and -not $ids.Contains([int]$p.ProcessId)) { $ids.Add([int]$p.ProcessId) } }
  }
  $ids
}

# Reads the window's own client area with PrintWindow (PW_CLIENTONLY |
# PW_RENDERFULLCONTENT), so windows on top of it do not count. Returns the
# number of distinct colours in an 80 x 50 sample grid and a signature of it.
function Read-Frame([IntPtr] $Handle, [string] $SavePath) {
  $r = New-Object PerfWin+RECT
  if (-not [PerfWin]::GetClientRect($Handle, [ref] $r)) { return $null }
  $w = $r.Right; $h = $r.Bottom
  if ($w -lt 200 -or $h -lt 200) { return $null }
  $bmp = New-Object System.Drawing.Bitmap $w, $h
  try {
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $hdc = $g.GetHdc(); [void][PerfWin]::PrintWindow($Handle, $hdc, 3); $g.ReleaseHdc($hdc); $g.Dispose()
    if ($SavePath) { $bmp.Save($SavePath) }
    $colours = @{}; $sig = [System.Text.StringBuilder]::new()
    for ($x = 0; $x -lt 80; $x++) { for ($y = 0; $y -lt 50; $y++) {
      $c = $bmp.GetPixel([int](($x + 0.5) * $w / 80), [int](($y + 0.5) * $h / 50)).ToArgb()
      $colours[$c] = 1; [void]$sig.Append($c)
    } }
    [pscustomobject]@{ colours = $colours.Count; sig = $sig.ToString() }
  } finally { $bmp.Dispose() }
}

function Measure-Run([int] $N) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo $Exe
  $psi.WorkingDirectory = Split-Path $Exe
  $psi.UseShellExecute = $false
  foreach ($k in $Env.Keys) { $psi.Environment[$k] = $Env[$k] }
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $p = [System.Diagnostics.Process]::Start($psi)
  # window: a visible main window exists. content: the client area shows
  # drawn UI (12+ colours, not a blank surface). settled: the last change
  # before the frame stayed the same for 1.5 s.
  $windowMs = $null; $contentMs = $null; $settledMs = $null
  $lastSig = $null; $lastChange = $null; $h = [IntPtr]::Zero
  while ($sw.ElapsedMilliseconds -lt 20000) {
    if ($null -eq $windowMs) {
      $p.Refresh(); $h = $p.MainWindowHandle
      if ($h -ne [IntPtr]::Zero -and [PerfWin]::IsWindowVisible($h)) { $windowMs = $sw.ElapsedMilliseconds }
    }
    if ($null -ne $windowMs) {
      $t = $sw.ElapsedMilliseconds
      $f = Read-Frame $h $null
      if ($f) {
        if ($null -eq $contentMs -and $f.colours -ge 12) { $contentMs = $t }
        if ($f.sig -ne $lastSig) { $lastSig = $f.sig; $lastChange = $t }
        elseif ($null -ne $contentMs -and $t - $lastChange -ge 1500) { $settledMs = $lastChange; break }
      }
    }
    Start-Sleep -Milliseconds 15
  }
  if ($ShotDir -and $h -ne [IntPtr]::Zero) { [void](Read-Frame $h (Join-Path $ShotDir "$Label-run$N.png")) }
  $remaining = $IdleSeconds * 1000 - $sw.ElapsedMilliseconds
  if ($remaining -gt 0) { Start-Sleep -Milliseconds $remaining }

  $tree = Get-Tree $p.Id
  $procs = $tree | ForEach-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue }
  $perf = Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property IDProcess, WorkingSetPrivate |
    Where-Object { $tree -contains [int]$_.IDProcess }
  $cpuStart = ($procs | ForEach-Object { $_.TotalProcessorTime.TotalMilliseconds } | Measure-Object -Sum).Sum
  $snapshot = [ordered]@{
    run = $N
    window_ms = $windowMs
    content_ms = $contentMs
    settled_ms = $settledMs
    processes = @($procs).Count
    private_bytes_mb = [math]::Round((($procs | Measure-Object PrivateMemorySize64 -Sum).Sum) / 1MB, 1)
    private_working_set_mb = [math]::Round((($perf | Measure-Object WorkingSetPrivate -Sum).Sum) / 1MB, 1)
    working_set_mb = [math]::Round((($procs | Measure-Object WorkingSet64 -Sum).Sum) / 1MB, 1)
    threads = ($procs | ForEach-Object { $_.Threads.Count } | Measure-Object -Sum).Sum
    handles = ($procs | Measure-Object HandleCount -Sum).Sum
  }
  Start-Sleep -Seconds $CpuSeconds
  $procs2 = $tree | ForEach-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue }
  $cpuEnd = ($procs2 | ForEach-Object { $_.TotalProcessorTime.TotalMilliseconds } | Measure-Object -Sum).Sum
  $snapshot.idle_cpu_pct_of_one_core = [math]::Round(($cpuEnd - $cpuStart) / ($CpuSeconds * 10), 2)

  [void]$p.CloseMainWindow()
  if (-not $p.WaitForExit(5000)) { $tree | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue } }
  Start-Sleep -Seconds 2
  # Leftover children (WebView2) that outlived the window.
  $tree | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }
  [pscustomobject]$snapshot
}

# Check everything before touching any folder. A running copy would keep the
# profile open, and a single-instance app would take over each launch.
$name = [System.IO.Path]::GetFileNameWithoutExtension($Exe)
if (Get-Process -Name $name -ErrorAction SilentlyContinue) { throw "Close $name before measuring" }
$ProfileDir = @($ProfileDir | ForEach-Object { $_.TrimEnd('\', '/') })
foreach ($d in $ProfileDir) {
  if (Test-Path "$d.perf-backup") { throw "Backup already exists: $d.perf-backup" }
}

# Only a folder in $scratch may be deleted: its real content has been moved
# aside, or it did not exist before this script ran.
$scratch = @(); $moved = @()
try {
  foreach ($d in $ProfileDir) {
    if (Test-Path $d) { Rename-Item $d "$d.perf-backup"; $moved += $d }
    $scratch += $d
  }
  $results = for ($i = 1; $i -le $Runs; $i++) {
    $r = Measure-Run $i; $r | Format-List | Out-String | Write-Host; $r
  }
} finally {
  # One folder that cannot be cleaned or restored must not strand the others.
  foreach ($d in $scratch) {
    try {
      if (Test-Path $d) { Remove-Item $d -Recurse -Force }
      if ($moved -contains $d) { Rename-Item "$d.perf-backup" (Split-Path $d -Leaf) }
    } catch {
      Write-Warning "Could not restore $d (backup: $d.perf-backup): $_"
    }
  }
}

New-Item -ItemType Directory -Force $OutDir | Out-Null
[ordered]@{ label = $Label; exe = $Exe; measured = (Get-Date -Format o); runs = $results } |
  ConvertTo-Json -Depth 5 | Set-Content -Encoding utf8 (Join-Path $OutDir "$Label.json")
