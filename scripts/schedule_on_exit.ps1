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
$patcherPath = Join-Path $scriptDir 'patch_asar_cn.mjs'
if (-not (Test-Path -LiteralPath $patcherPath)) {
  throw "patch_asar_cn.mjs not found: $patcherPath"
}

$stateDir = Join-Path $env:LOCALAPPDATA 'AntigravityNativeZh'
$statePath = Join-Path $stateDir 'pending-on-exit.json'
$logPath = Join-Path $stateDir 'on-exit.log'
$workerPath = Join-Path $stateDir 'on-exit-worker.ps1'

function Escape-PsSingleQuoted([string]$Value) {
  return $Value.Replace("'", "''")
}

$workerTemplate = @'
$ErrorActionPreference = 'SilentlyContinue'
$action = '__ACTION__'
$timeoutMinutes = __TIMEOUT_MIN__
$patcherPath = '__PATCHER_PATH__'
$statePath = '__STATE_PATH__'
$logPath = '__LOG_PATH__'

function Write-Log([string]$msg) {
  $ts = Get-Date -Format 'o'
  Add-Content -LiteralPath $logPath -Value "[$ts] $msg" -Encoding UTF8
}

function Invoke-Patcher([string]$act) {
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd) {
    $out = & $cmd.Source $patcherPath $act 2>&1
    return @{ code = $LASTEXITCODE; output = ($out -join "`n") }
  }
  $nodeCandidates = @(
    (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')
  )
  foreach ($c in $nodeCandidates) {
    if (Test-Path -LiteralPath $c) {
      $out = & $c $patcherPath $act 2>&1
      return @{ code = $LASTEXITCODE; output = ($out -join "`n") }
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
        $out = & $exe $patcherPath $act 2>&1
        return @{ code = $LASTEXITCODE; output = ($out -join "`n") }
      } finally {
        $env:ELECTRON_RUN_AS_NODE = $prev
      }
    }
  }
  return @{ code = 1; output = 'Node.js or Antigravity.exe runtime not found.' }
}

Write-Log "On-exit watcher started (PID=$PID, Action=$action, TimeoutMinutes=$timeoutMinutes)"
$deadline = (Get-Date).AddMinutes($timeoutMinutes)
$exited = $false

while ((Get-Date) -lt $deadline) {
  $running = @(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue)
  if ($running.Count -eq 0) {
    $exited = $true
    break
  }
  Start-Sleep -Seconds 1
}

try {
  if (-not $exited) {
    Write-Log "Timed out after $timeoutMinutes minute(s) while Antigravity was still running; exiting without changes."
    exit 0
  }

  Start-Sleep -Milliseconds 700
  Write-Log "Detected Antigravity exited. Executing patch_asar_cn.mjs $action ..."

  $applied = $false
  for ($attempt = 1; $attempt -le 5; $attempt++) {
    $res = Invoke-Patcher $action
    Write-Log "Attempt $attempt exitCode=$($res.code)"
    if ($res.code -eq 0) {
      Write-Log "Success: $($res.output)"
      $applied = $true
      break
    }
    if ($res.code -ne 2) {
      Write-Log "Failed with non-lock error: $($res.output)"
      break
    }
    Start-Sleep -Seconds 1
  }
  if (-not $applied) {
    Write-Log "On-exit patch did not complete cleanly."
  }
} finally {
  if (Test-Path -LiteralPath $statePath) {
    try {
      $cur = Get-Content -LiteralPath $statePath -Raw -Encoding UTF8 | ConvertFrom-Json
      if ([int]$cur.workerPid -eq $PID) {
        Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue
      }
    } catch {
      Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue
    }
  }
  Write-Log "On-exit watcher exiting."
}
'@

$workerScript = $workerTemplate.
  Replace('__ACTION__', $Action).
  Replace('__TIMEOUT_MIN__', [string]$TimeoutMinutes).
  Replace('__PATCHER_PATH__', (Escape-PsSingleQuoted $patcherPath)).
  Replace('__STATE_PATH__', (Escape-PsSingleQuoted $statePath)).
  Replace('__LOG_PATH__', (Escape-PsSingleQuoted $logPath))

$cmdLine = "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$workerPath`""

if ($DryRun) {
  $tokens = $null
  $parseErrors = $null
  [void][System.Management.Automation.Language.Parser]::ParseInput($workerScript, [ref]$tokens, [ref]$parseErrors)
  [ordered]@{
    dryRun            = $true
    action            = $Action
    timeoutMinutes    = $TimeoutMinutes
    workerPath        = $workerPath
    statePath         = $statePath
    logPath           = $logPath
    commandLength     = $cmdLine.Length
    workerParseErrors = $parseErrors.Count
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
      if ($oldProc -and $oldProc.ProcessName -match '^powershell') {
        Stop-Process -Id ([int]$old.workerPid) -Force -ErrorAction SilentlyContinue
      }
    }
  } catch {}
}

# Write worker script with UTF-8 BOM for Windows PowerShell 5.1 compatibility
$utf8Bom = New-Object System.Text.UTF8Encoding($true)
[System.IO.File]::WriteAllText($workerPath, $workerScript, $utf8Bom)

$res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmdLine }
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
