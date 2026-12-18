[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('install', 'restore')]
  [string]$Action,

  [ValidateRange(1, 180)]
  [int]$TimeoutMinutes = 30,

  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$workerPath = Join-Path $scriptDir 'on_exit_worker.mjs'
$patcherPath = Join-Path $scriptDir 'patch_asar_cn.mjs'

if (-not (Test-Path -LiteralPath $workerPath)) {
  throw "on_exit_worker.mjs not found: $workerPath"
}
if (-not (Test-Path -LiteralPath $patcherPath)) {
  throw "patch_asar_cn.mjs not found: $patcherPath"
}

function Find-NodeExe {
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $candidates = @(
    (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')
  )
  foreach ($c in $candidates) {
    if (Test-Path -LiteralPath $c) { return $c }
  }
  throw 'Node.js executable (node.exe) not found in PATH or standard install locations.'
}

$nodeExe = Find-NodeExe
$stateDir = Join-Path $env:LOCALAPPDATA 'AntigravityNativeZh'
$statePath = Join-Path $stateDir 'pending-on-exit.json'
$logPath = Join-Path $stateDir 'on-exit.log'

$cmdLine = "`"$nodeExe`" `"$workerPath`" $Action $TimeoutMinutes"

if ($DryRun) {
  [ordered]@{
    dryRun         = $true
    action         = $Action
    timeoutMinutes = $TimeoutMinutes
    nodeExe        = $nodeExe
    workerPath     = $workerPath
    statePath      = $statePath
    logPath        = $logPath
    commandLength  = $cmdLine.Length
  } | ConvertTo-Json -Depth 4
  exit 0
}

New-Item -ItemType Directory -Path $stateDir -Force | Out-Null

# Replace any previously armed on-exit watcher so only the latest action runs
if (Test-Path -LiteralPath $statePath) {
  try {
    $old = Get-Content -LiteralPath $statePath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($old.workerPid) {
      $oldProc = Get-Process -Id ([int]$old.workerPid) -ErrorAction SilentlyContinue
      if ($oldProc -and $oldProc.ProcessName -match '^(node|pwsh|powershell)') {
        Stop-Process -Id ([int]$old.workerPid) -Force -ErrorAction SilentlyContinue
      }
    }
  } catch {}
}

$startup = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
$res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
  CommandLine               = $cmdLine
  ProcessStartupInformation = $startup
}
if ($res.ReturnValue -ne 0) {
  throw "Win32_Process.Create failed with ReturnValue=$($res.ReturnValue)"
}

$now = Get-Date
$state = [ordered]@{
  armed       = $true
  action      = $Action
  workerPid   = [int]$res.ProcessId
  scheduledAt = $now.ToString('o')
  expiresAt   = $now.AddMinutes($TimeoutMinutes).ToString('o')
  logPath     = $logPath
}
$state | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $statePath -Encoding UTF8
$state | ConvertTo-Json -Depth 4
