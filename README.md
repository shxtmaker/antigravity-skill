# Antigravity 官方内置简体中文界面管理技能 (`/cn`)

一个面向 **Windows** 桌面版 Google Antigravity 的全局 Agent Skill（`/cn`）。  
本技能采用**免独立启动器**方案，激活 Antigravity 客户端自带的**官方内置简体中文语言包**，安装后直接点击原版 Antigravity 图标即可进入简体中文界面，并支持随时通过 `/cn restore` 无损恢复默认英文界面。

> **架构升级说明**：本仓库早期版本基于第三方 DOM 文本替换词典（`antigravity-desktop-cn`）。现已全面升级为**直接启用官方内置 `i18n/zh-CN.json`**，不再维护或依赖任何第三方词典与外部 DOM 翻译引擎，零外部依赖、零网络请求。

---

## 核心特性

- **官方原生中文**：直接加载 Antigravity 客户端自带的 `i18n/zh-CN.json`，译文准确、界面布局与占位符原生适配，无第三方词典漏译/错位/性能损耗问题。
- **免独立启动器**：无需额外桌面快捷方式或后台常驻 CDP 守护进程，双击原版 Antigravity 图标即直接生效。
- **最小化标记块注入**：仅在 `resources/app.asar` 内的 `dist/preload.js` 写入约 30 行带起止标记的代码，并在 `app_storage.json` 启用 `enable-i18n`；**不修改 `Antigravity.exe` 与 `language_server.exe`**（二者数字签名保持 `Valid`）。
- **零外部依赖 & 兼容共存**：自带原生 Node.js ASAR 解析与重打包逻辑（自动重算 ASAR 头部 `SHA256` 完整性字段）；剥离时仅精确移除自身标记块，可与 `antigravity-context-viewer` 等其他 `app.asar` 插件共存。
- **安全不强杀 & 退出后自动落盘**：对话内执行 `/cn` 或 `/cn restore` 默认**绝不**强杀或重启正在运行的 Antigravity；如遇 Windows 占用锁定（`EBUSY`），自动挂起一个一次性脱离后台任务（默认 30 分钟超时自退），待你正常完全退出客户端后 1 秒内**自动完成写入**，**无需手动点击 `.cmd` 文件**。

---

## 汉化包来源与工作原理

### 1. 汉化包来源

**本技能不包含、不分发、也不从互联网下载任何第三方汉化包或翻译词典。**

所有中文界面文本 **100% 源自您本机已安装的 Google Antigravity 官方客户端**：
- 位置：`%LOCALAPPDATA%\Programs\Antigravity\resources\bin\language_server.exe` 内嵌的官方 Web 资源包中的 `i18n/zh-CN.json`（以 Antigravity `44.9.1` 为例，内含 **6,957 条**官方简体中文词条，另有 `zh-TW`、`ja`、`ko`、`fr`、`de` 等多国官方语言包）。
- 启用前，脚本会先校验您本机的 `language_server.exe` 确实内含 `i18n/zh-CN.json`。

### 2. 为什么默认不显示中文？本技能做了什么？

在当前 Antigravity 版本中，官方内置多语言功能受实验门控限制：
1. 前端 `main.js` 只有在 **Google 服务端下发了 `enable-i18n` 实验位**，或 **页面 `window.__APP_CONFIG__.devMode === true` 且本地 `jetski.developer.customFlagOverrides` 中包含 `"enable-i18n": true`** 时，才会去加载 `/i18n/zh-CN.json`。
2. `app_storage.json` 负责跨会话同步 `jetski.developer.customFlagOverrides`，而普通发行版页面默认 `window.__APP_CONFIG__.devMode` 为 `false`。

因此本技能只做了两件事：
1. **配置开关**：首次修改前备份 `%APPDATA%\Antigravity\app_storage.json` 为 `app_storage.json.bak-pre-zh`，并写入：
   - `"jetski.developer.customFlagOverrides": "{\"enable-i18n\":true}"`
   - `"jetski.developer.customFlagOverrides.migrated": "true"`
2. **前端预加载注入**：首次修改前备份当前版本 `app.asar` 至 `%LOCALAPPDATA%\AntigravityNativeZh\app.asar.v<version>.bak`，并在 `app.asar` 内的 `dist/preload.js` 注入最小标记块：
   - 仅作用于本机回环宿主页面（`127.0.0.1` / `localhost` 且为顶层窗口，不影响任何外部网页）；
   - 通过 `electron.webFrame.executeJavaScript` 在页面主世界拦截并合并 `window.__APP_CONFIG__`，注入 `devMode: true` 与 `locale: "zh-CN"`（保留服务端原有字段），同时确保 `localStorage` 中的 `enable-i18n` 为 `true`。

---

## 目录结构

```text
antigravity-translate-CN-skill/
├── README.md                  # 项目说明、汉化包来源与风险提示
├── SKILL.md                   # Antigravity 全局技能主指令（支持 /cn 与 /cn restore）
└── scripts/
    ├── check_cn_status.ps1    # 只读诊断脚本（版本、i18n/zh-CN.json、签名、补丁与挂起任务状态）
    ├── patch_asar_cn.mjs      # 零依赖 ASAR 注入/状态检查/无损还原核心脚本
    ├── schedule_on_exit.ps1   # 通过 WMI 拉起脱离进程树的「退出后自动落盘」入口脚本
    ├── on_exit_worker.mjs     # 轻量 Node 后台等待进程（检测退出后自动写入并自退）
    ├── apply_cn.cmd           # （备用）Windows 退出客户端后手动双击写入中文补丁脚本
    └── restore_cn.cmd         # （备用）Windows 退出客户端后手动双击恢复默认英文脚本
```

---

## 安装方式

将本仓库克隆至 Antigravity 全局技能目录（Windows）：

```powershell
git clone https://github.com/shxtmaker/antigravity-translate-CN-skill.git "$env:USERPROFILE\.gemini\config\skills\cn"
```

克隆完成后，新建对话或重启一次 Antigravity，即可在输入框中直接调用 `/cn`。

---

## 使用方法

### 1. 在 Antigravity 对话中使用斜杠命令（推荐，免手动点 `.cmd`）

- **`/cn`**：一键检查客户端版本、`language_server.exe` 内嵌 `i18n/zh-CN.json`、二进制签名、`app.asar` 补丁状态与 `app_storage.json` 配置；若未安装或被客户端升级覆盖则自动写入（**默认不触发重启**）。
- **`/cn restore`**（兼容 `/cn 恢复` / `/cn en`）：剥离 `app.asar` 中的内置中文标记块并移除 `app_storage.json` 中的 `enable-i18n`（保留其他用户配置），恢复默认英文界面（**默认不触发重启**）。

### 2. Windows 文件占用（`EBUSY`）的自动处理机制

在 Windows 上，运行中的 `Antigravity.exe` 会锁定 `resources\app.asar`，导致会话内直接写入返回退出码 `2`（`EBUSY`）。此时 `/cn` 与 `/cn restore` 会自动调用 `schedule_on_exit.ps1`：
1. 通过 WMI `Win32_Process.Create` 启动一个**脱离 Antigravity 进程树的一次性后台等待进程**（默认 30 分钟超时自动退出，不会强杀当前窗口，若重复触发会自动替换旧任务）；
2. 待你方便时**正常完全退出所有 Antigravity 窗口**（务必右键右下角**系统托盘图标**选择退出）；
3. 后台任务检测到进程完全退出后，在约 **1 秒内自动完成 `app.asar` 写入/还原**并立即退出（日志记录于 `%LOCALAPPDATA%\AntigravityNativeZh\on-exit.log`）；
4. 直接点击**原版「Antigravity」图标**重新打开即可生效，全程无需手动找或双击任何 `.cmd` 文件。

> 若超过 30 分钟仍未退出客户端，后台等待任务会自动退出不留驻；此时再执行一次 `/cn`，或退出客户端后直接双击备用脚本 `apply_cn.cmd` / `restore_cn.cmd` 即可。

### 3. 命令行直接调用

```powershell
# 查看完整状态（JSON 输出）
pwsh -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\skills\cn\scripts\check_cn_status.ps1"

# 启用内置中文（需先完全退出 Antigravity）
node "$env:USERPROFILE\.gemini\config\skills\cn\scripts\patch_asar_cn.mjs" install

# 恢复默认英文（需先完全退出 Antigravity）
node "$env:USERPROFILE\.gemini\config\skills\cn\scripts\patch_asar_cn.mjs" restore
```

---

## 风险说明与限制

使用前请充分了解以下技术风险与已知限制：

1. **修改 `app.asar` 的完整性与平台限制（仅限 Windows）**
   - 本方案会改写安装目录下的 `resources/app.asar`（并同步重算其内部 `SHA256` 完整性元数据）。
   - 虽然本工具**绝不修改** `Antigravity.exe` 与 `language_server.exe`（Windows 下二者 Authenticode 数字签名保持 `Valid`），但在启用了严格 `ElectronAsarIntegrity` 签名校验的平台（**尤其是 macOS**，修改 `app.asar` 会直接破坏 `.app` 签名并触发“应用已损坏，无法打开”弹窗），**请勿使用本方案**。当前脚本仅针对 **Windows** 桌面版设计。
2. **前端 `devMode: true` 的潜在副作用**
   - 本方案仅在前端渲染层注入 `window.__APP_CONFIG__.devMode = true`（**不会**给后端 `language_server.exe` 传递 `--dev_mode`，因此不影响后端认证与接口行为）。
   - 但开启前端 `devMode` 后，页面 `window.process.env.NODE_ENV` 会变为 `"development"`，且设置/界面中可能出现少量面向开发者的调试项或实验开关。请勿随意修改不熟悉的开发者选项，并注意极少数依赖 `NODE_ENV === "production"` 的前端逻辑可能表现略有差异。
3. **客户端自动更新与第三方插件覆盖风险**
   - Antigravity 每次版本更新时，官方安装器会替换 `resources/app.asar`，导致中文界面回退为英文。
   - 若同时使用了其他会重建 `app.asar` 的工具（例如 `antigravity-context-viewer`），在重装或升级那些工具时也可能覆盖本补丁。遇到覆盖后，退出客户端重新运行 `apply_cn.cmd`（或 `/cn`）即可补回。
4. **官方内部机制变更导致失效的风险**
   - `i18n/zh-CN.json`、`jetski.developer.customFlagOverrides["enable-i18n"]` 与 `window.__APP_CONFIG__` 均属于 Antigravity 尚未正式公开的内部实现，Google 随时可能在后续版本中更改键名、重构加载逻辑或直接向所有用户开放官方多语言切换（届时请执行 `/cn restore` 卸载本补丁并使用官方原生设置）。
5. **翻译完整度限制**
   - 界面中文化覆盖率完全取决于您当前版本官方 `language_server.exe` 内置 `i18n/zh-CN.json` 的翻译进度，部分新上线功能、硬编码英文文案或第三方插件 UI 仍可能显示英文。
6. **备份与兜底恢复**
   - 首次执行 `install` 时会自动生成备份：
     - `app.asar` 备份：`%LOCALAPPDATA%\AntigravityNativeZh\app.asar.v<version>.bak`
     - `app_storage.json` 备份：`%APPDATA%\Antigravity\app_storage.json.bak-pre-zh`
   - 正常恢复请优先使用 `/cn restore` 或 `restore_cn.cmd`（仅精确剥离自身标记块，保留客户端更新与其他插件）。若发生任何意外异常，可直接用上述备份文件覆盖还原，或重新运行官方 Antigravity 安装包覆盖修复（不会丢失您的本地对话记录与用户数据）。

---

## 免责声明

本项目仅供个人学习研究与本地界面本地化体验使用，与 Google LLC 无任何官方关联。使用本工具修改本地客户端文件所产生的任何风险均由使用者自行承担。
