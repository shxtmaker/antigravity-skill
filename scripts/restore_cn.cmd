@echo off
chcp 65001 >nul
setlocal

set "NODE_EXE="
set "ELECTRON_RUN_AS_NODE="

where node >nul 2>&1
if not errorlevel 1 set "NODE_EXE=node"

if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\Antigravity\Antigravity.exe" (
  set "NODE_EXE=%LOCALAPPDATA%\Programs\Antigravity\Antigravity.exe"
  set "ELECTRON_RUN_AS_NODE=1"
)
if not defined NODE_EXE if exist "%ProgramFiles%\Antigravity\Antigravity.exe" (
  set "NODE_EXE=%ProgramFiles%\Antigravity\Antigravity.exe"
  set "ELECTRON_RUN_AS_NODE=1"
)

if not defined NODE_EXE (
  echo [错误] 未找到 Node.js 或 Antigravity.exe 运行时。
  pause
  exit /b 1
)

"%NODE_EXE%" "%~dp0patch_asar_cn.mjs" restore
if %errorlevel% equ 2 (
  echo.
  echo [提示] 检测到 app.asar 正被运行中的 Antigravity 占用。
  echo 请完全退出所有 Antigravity 窗口（含系统托盘图标中的退出）后重新双击本脚本。
) else if %errorlevel% equ 0 (
  echo.
  echo [成功] 已移除内置中文补丁并清理 enable-i18n！直接双击原版 Antigravity 图标打开即恢复英文界面。
)
echo.
pause
