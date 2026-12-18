[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$patcherPath = Join-Path $scriptDir 'patch_asar_cn.mjs'
$statePath = Join-Path $env:LOCALAPPDATA 'AntigravityNativeZh\pending-on-exit.json'

function Invoke-PatcherStatus {
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd) {
    return (& $cmd.Source $patcherPath status)
  }
  $candidates = @(
    (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')
  )
  foreach ($c in $candidates) {
    if (Test-Path -LiteralPath $c) {
      return (& $c $patcherPath status)
    }
  }
  $agyCandidates = @(
    (Join-Path $env:LOCALAPPDATA 'Programs\Antigravity\Antigravity.exe'),
    (Join-Path $env:ProgramFiles 'Antigravity\Antigravity.exe')
  )
  foreach ($exe in $agyCandidates) {
    if (Test-Path -LiteralPath $exe) {
      $prev = $env:ELECTRON_RUN_AS_NODE
      $env:ELECTRON_RUN_AS_NODE = '1'
      try {
        return (& $exe $patcherPath status)
      } finally {
        $env:ELECTRON_RUN_AS_NODE = $prev
      }
    }
  }
  throw 'Node.js or Antigravity.exe runtime not found.'
}

$rawStatus = Invoke-PatcherStatus
$status = $rawStatus | ConvertFrom-Json

$installDir = if ($status.host.installDir) { $status.host.installDir } else { Join-Path $env:LOCALAPPDATA 'Programs\Antigravity' }
$exePath = Join-Path $installDir 'Antigravity.exe'
$lsPath = Join-Path $installDir 'resources\bin\language_server.exe'

$exeSig = if (Test-Path -LiteralPath $exePath) { (Get-AuthenticodeSignature -LiteralPath $exePath).Status.ToString() } else { 'Missing' }
$lsSig = if (Test-Path -LiteralPath $lsPath) { (Get-AuthenticodeSignature -LiteralPath $lsPath).Status.ToString() } else { 'Missing' }

$mainProcs = @(Get-CimInstance Win32_Process -Filter "Name='Antigravity.exe'" | Where-Object {
  $cmd = [string]$_.CommandLine
  ($cmd -notmatch '--type=') -and ($cmd -notmatch '--import=') -and ($cmd -notmatch '--user-data-dir')
})

$pendingOnExit = $null
if (Test-Path -LiteralPath $statePath) {
  try {
    $st = Get-Content -LiteralPath $statePath -Raw -Encoding UTF8 | ConvertFrom-Json
    $alive = $false
    if ($st.workerPid) {
      $p = Get-Process -Id ([int]$st.workerPid) -ErrorAction SilentlyContinue
      if ($p -and $p.ProcessName -match '^(node|pwsh|powershell)') { $alive = $true }
    }
    if ($alive) {
      $pendingOnExit = $st
    }
  } catch {}
}

$out = [ordered]@{
  host = [ordered]@{
    installDir      = $installDir
    version         = $status.host.version
    asarPath        = $status.host.asarPath
    asarExists      = $status.host.asarExists
    hasZhCnJson     = $status.host.hasZhCnJson
    exeSignature    = $exeSig
    lsSignature     = $lsSig
    signaturesValid = ($exeSig -eq 'Valid' -and $lsSig -eq 'Valid')
  }
  patch         = $status.patch
  storage       = $status.storage
  pendingOnExit = $pendingOnExit
  live = [ordered]@{
    running          = ($mainProcs.Count -gt 0)
    mainProcessCount = $mainProcs.Count
  }
}

$out | ConvertTo-Json -Depth 6
