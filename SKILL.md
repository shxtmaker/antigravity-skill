---
name: cn
description: >-
  一键检查并维护 Antigravity 官方内置简体中文界面（免独立启动器方案：向 app.asar 的 dist/preload.js
  注入最小标记块并在 app_storage.json 启用 enable-i18n，不修改 Antigravity.exe 与 language_server.exe），
  默认不触发重启；遇 Windows 文件占用时自动挂起一次性「退出后自动落盘」任务（无需手动点 cmd）；支持
  /cn restore 恢复默认英文界面。当用户输入 /cn、/cn restore，或要求检查、开启、修复、恢复 Antigravity
  内置中文界面时使用此技能。 Also triggered by the /cn slash command.
---

# Antigravity 内置中文界面管理 (`/cn`)

用于一键检查并维护 Antigravity 官方内置简体中文界面（免独立启动器方案，原版快捷方式直开即中文；仅在 `app.asar` 的 `dist/preload.js` 注入最小标记块并在 `app_storage.json` 启用 `enable-i18n`，不修改 `Antigravity.exe` 和 `language_server.exe`）。

## 安全与执行边界

- **严禁强杀或重启宿主进程**：在 Antigravity 会话内执行时，`/cn` 与 `/cn restore` **绝不**关闭或重启运行中的 `Antigravity.exe`。
- **退出后自动落盘（免手动点 `.cmd`）**：若写入 `app.asar` 时遇到运行中进程占用（`EBUSY` / `EPERM`，退出码 `2`），自动调用 [schedule_on_exit.ps1](./scripts/schedule_on_exit.ps1) 启动一个脱离进程树的一次性后台等待进程（默认 30 分钟超时自动退出，不强杀窗口）。待用户自己正常完全退出 Antigravity（含系统托盘）后，该进程会在约 1 秒内自动完成 `app.asar` 写入并退出，之后直接打开原版图标即生效。
- **不破坏二进制签名与共存补丁**：严禁修改 `Antigravity.exe`、`language_server.exe`；对 `dist/preload.js` 仅增删 `// --- Antigravity Native ZH-CN Injection Start ---` 至 `End ---` 标记块，保留 `antigravity-context-viewer` 等其他注入不受影响。
- **自动备份**：首次写入前自动备份 `app_storage.json` 至 `app_storage.json.bak-pre-zh`，并备份当前版本 `app.asar` 至 `%LOCALAPPDATA%\AntigravityNativeZh\app.asar.v<version>.bak`。

## 子命令约定

- `/cn`：一键检查并确保 `app.asar` 内置中文补丁与 `app_storage.json` 的 `enable-i18n` 已就绪（若被占用则自动挂起「退出后自动落盘」），**不触发重启**。
- `/cn restore`（兼容 `/cn 恢复` / `/cn en`）：剥离 `app.asar` 中的内置中文标记块并移除 `app_storage.json` 中的 `enable-i18n`（保留其他设置；若被占用则自动挂起「退出后自动还原」），恢复原版英文界面，**不触发重启**。

---

## 执行流程

### 第一步：状态诊断

运行诊断脚本 [check_cn_status.ps1](./scripts/check_cn_status.ps1)（默认位于全局技能目录 `%USERPROFILE%\.gemini\config\skills\cn\scripts\`）：

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\skills\cn\scripts\check_cn_status.ps1"
```

核对以下字段：
1. `host`：Antigravity 版本、`language_server.exe` 是否含 `i18n/zh-CN.json`、`Antigravity.exe` 与 `language_server.exe` 数字签名是否为 `Valid`。
2. `patch`：`asarPatched`（`dist/preload.js` 是否已注入标记块）、`contextViewerPresent`、`backupExists`。
3. `storage`：`app_storage.json` 备份与 `enableI18n` 状态。
4. `pendingOnExit`：当前是否已挂起一次性退出后落盘任务（`action`、`workerPid`、`expiresAt`）。
5. `live`：当前是否有运行中的 `Antigravity.exe`。

---

### 第二步：决策与执行

1. **若 `host.hasZhCnJson` 为 `false`**：
   - 停止写入并向用户报告当前客户端版本未内含 `i18n/zh-CN.json`。
2. **若为 `/cn`（检查并启用/修复）**：
   - 若 `patch.asarPatched` 为 `true` 且 `storage.enableI18n` 为 `true`：
     - **无需重复改写 `app.asar`**，直接汇报已就绪。
   - 否则执行写入：
     ```powershell
     node "$env:USERPROFILE\.gemini\config\skills\cn\scripts\patch_asar_cn.mjs" install
     ```
     - 退出码 `0`：写入与 SHA256 校验通过，提示下次重启原版 Antigravity 即生效。
     - 退出码 `2`（`locked: true` / `EBUSY`）：立即调用退出后自动落盘脚本：
       ```powershell
       pwsh -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\skills\cn\scripts\schedule_on_exit.ps1" -Action install -TimeoutMinutes 30
       ```
       汇报已挂起退出后自动写入（`workerPid` 与 30 分钟有效期），告知用户**无需手动点 `.cmd`**，只需在方便时完全退出 Antigravity（含系统托盘），等待约 1~2 秒后正常打开原版图标即自动生效（日志见 `%LOCALAPPDATA%\AntigravityNativeZh\on-exit.log`；若超时或需手动执行，也可使用备用 [apply_cn.cmd](./scripts/apply_cn.cmd)）。
3. **若为 `/cn restore`（恢复默认英文）**：
   - 若 `patch.asarPatched` 为 `false` 且 `storage.enableI18n` 为 `false`：
     - 无需改写，直接汇报已处于默认英文配置。
   - 否则执行恢复：
     ```powershell
     node "$env:USERPROFILE\.gemini\config\skills\cn\scripts\patch_asar_cn.mjs" restore
     ```
     - 退出码 `0`：已剥离标记块并清理 `enable-i18n`，提示下次重启原版 Antigravity 恢复英文界面。
     - 退出码 `2`（`locked: true` / `EBUSY`）：立即调用退出后自动落盘脚本：
       ```powershell
       pwsh -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\skills\cn\scripts\schedule_on_exit.ps1" -Action restore -TimeoutMinutes 30
       ```
       告知用户无需手动点 `.cmd`，完全退出 Antigravity（含系统托盘）后 1~2 秒内自动完成还原，再打开原版图标即恢复默认英文（备用手动脚本：[restore_cn.cmd](./scripts/restore_cn.cmd)）。

---

### 第三步：汇报结果

用简体中文简洁列出：
- 客户端版本、`i18n/zh-CN.json` 状态与二进制签名状态；
- `app.asar` 补丁状态（`asarPatched`）、备份位置与 `app_storage.json` 状态；
- 本次执行动作（已就绪 / 已立即写入 / 已挂起退出后自动落盘任务及 `workerPid` 与日志路径）及下一步操作指引（不自动重启）。
