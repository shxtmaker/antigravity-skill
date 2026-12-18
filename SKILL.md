---
name: cn
description: >-
  一键检查并维护 Antigravity 官方内置简体中文界面（免独立启动器方案：向 app.asar 的 dist/preload.js
  注入最小标记块并在 app_storage.json 启用 enable-i18n，不修改 Antigravity.exe 与 language_server.exe），
  默认不触发重启；支持 /cn restore 恢复默认英文界面。当用户输入 /cn、/cn restore，或要求检查、开启、修复、
  恢复 Antigravity 内置中文界面时使用此技能。 Also triggered by the /cn slash command.
---

# Antigravity 内置中文界面管理 (`/cn`)

用于一键检查并维护 Antigravity 官方内置简体中文界面（免独立启动器方案，原版快捷方式直开即中文；仅在 `app.asar` 的 `dist/preload.js` 注入最小标记块并在 `app_storage.json` 启用 `enable-i18n`，不修改 `Antigravity.exe` 和 `language_server.exe`）。

## 安全与执行边界

- **严禁强杀或重启宿主进程**：在 Antigravity 会话内执行时，`/cn` 与 `/cn restore` **绝不**关闭或重启运行中的 `Antigravity.exe`；若写入 `app.asar` 遇到文件占用（`EBUSY` / `EPERM`，退出码 `2`），必须如实报告，请用户手动完全退出 Antigravity（含系统托盘退出）后双击 [apply_cn.cmd](./scripts/apply_cn.cmd) 或 [restore_cn.cmd](./scripts/restore_cn.cmd)。
- **不破坏二进制签名与共存补丁**：严禁修改 `Antigravity.exe`、`language_server.exe`；对 `dist/preload.js` 仅增删 `// --- Antigravity Native ZH-CN Injection Start ---` 至 `End ---` 标记块，保留 `antigravity-context-viewer` 等其他注入不受影响。
- **自动备份**：首次写入前自动备份 `app_storage.json` 至 `app_storage.json.bak-pre-zh`，并备份当前版本 `app.asar` 至 `%LOCALAPPDATA%\AntigravityNativeZh\app.asar.v<version>.bak`。

## 子命令约定

- `/cn`：一键检查并确保 `app.asar` 内置中文补丁与 `app_storage.json` 的 `enable-i18n` 已就绪（若未安装或被客户端更新覆盖则自动写入），**不触发重启**。
- `/cn restore`（兼容 `/cn 恢复` / `/cn en`）：剥离 `app.asar` 中的内置中文标记块并移除 `app_storage.json` 中的 `enable-i18n`（保留其他设置），恢复原版英文界面，**不触发重启**。

---

## 执行流程

### 第一步：状态诊断

运行诊断脚本 [check_cn_status.ps1](./scripts/check_cn_status.ps1)（默认位于全局技能目录 `%USERPROFILE%\.gemini\config\skills\cn\scripts\`，或当前技能所在相对路径）：

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\skills\cn\scripts\check_cn_status.ps1"
```

核对以下字段：
1. `host`：Antigravity 版本、`language_server.exe` 是否含 `i18n/zh-CN.json`、`Antigravity.exe` 与 `language_server.exe` 数字签名是否为 `Valid`。
2. `patch`：`asarPatched`（`dist/preload.js` 是否已注入标记块）、`contextViewerPresent`（是否共存 `antigravity-context-viewer`）、`backupExists`。
3. `storage`：`app_storage.json` 备份与 `enableI18n` 状态。
4. `live`：当前是否有运行中的 `Antigravity.exe`。

---

### 第二步：决策与执行

1. **若 `host.hasZhCnJson` 为 `false`**：
   - 停止写入并向用户报告当前客户端版本未内含 `i18n/zh-CN.json`。
2. **若为 `/cn`（检查并启用/修复）**：
   - 若 `patch.asarPatched` 为 `true` 且 `storage.enableI18n` 为 `true`：
     - **无需重复改写 `app.asar`**，直接汇报已就绪（若窗口仍为英文，提示手动完全退出并重新打开原版 Antigravity 生效）。
   - 否则执行写入：
     ```powershell
     node "$env:USERPROFILE\.gemini\config\skills\cn\scripts\patch_asar_cn.mjs" install
     ```
     - 退出码 `0`：写入与 SHA256 校验通过，提示手动完全退出并重开原版 Antigravity 生效。
     - 退出码 `2`（`locked: true` / `EBUSY`）：说明当前运行中的 `Antigravity.exe` 锁定了 `app.asar`；如实告知用户先手动完全退出 Antigravity（含系统托盘），再双击 [apply_cn.cmd](./scripts/apply_cn.cmd) 或运行上述 `node` 命令即可完成写入。
3. **若为 `/cn restore`（恢复默认英文）**：
   - 若 `patch.asarPatched` 为 `false` 且 `storage.enableI18n` 为 `false`：
     - 无需改写，直接汇报已处于默认英文配置。
   - 否则执行恢复：
     ```powershell
     node "$env:USERPROFILE\.gemini\config\skills\cn\scripts\patch_asar_cn.mjs" restore
     ```
     - 退出码 `0`：已剥离标记块并清理 `enable-i18n`，提示手动完全退出并重开原版 Antigravity 恢复英文界面。
     - 退出码 `2`（`locked: true` / `EBUSY`）：告知用户先完全退出 Antigravity（含系统托盘），再双击 [restore_cn.cmd](./scripts/restore_cn.cmd) 或运行上述 `node` 命令完成恢复。

---

### 第三步：汇报结果

用简体中文简洁列出：
- 客户端版本、`i18n/zh-CN.json` 状态与二进制签名状态；
- `app.asar` 补丁状态（`asarPatched`）、备份位置与 `app_storage.json` 状态；
- 本次执行动作及下一步手动操作指引（不自动重启）。
