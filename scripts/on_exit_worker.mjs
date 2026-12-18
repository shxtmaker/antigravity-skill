import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const action = process.argv[2] === 'restore' ? 'restore' : 'install';
const timeoutMinutes = Math.max(1, Math.min(180, Number(process.argv[3]) || 30));

const patcherPath = path.join(__dirname, 'patch_asar_cn.mjs');
const stateDir = path.join(process.env.LOCALAPPDATA || '', 'AntigravityNativeZh');
const statePath = path.join(stateDir, 'pending-on-exit.json');
const logPath = path.join(stateDir, 'on-exit.log');

fs.mkdirSync(stateDir, { recursive: true });

function writeLog(msg) {
  try {
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${msg}\n`, 'utf8');
  } catch {}
}

function isAntigravityRunning() {
  try {
    const out = execFileSync(
      'tasklist.exe',
      ['/FI', 'IMAGENAME eq Antigravity.exe', '/FO', 'CSV', '/NH'],
      { encoding: 'utf8', windowsHide: true }
    );
    return /"Antigravity\.exe"/i.test(out);
  } catch {
    return true;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanupStateIfMine() {
  try {
    if (!fs.existsSync(statePath)) return;
    const cur = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    if (Number(cur?.workerPid) === process.pid) {
      fs.unlinkSync(statePath);
    }
  } catch {
    try { fs.unlinkSync(statePath); } catch {}
  }
}

async function main() {
  writeLog(`On-exit watcher started (PID=${process.pid}, Action=${action}, TimeoutMinutes=${timeoutMinutes})`);
  const deadline = Date.now() + timeoutMinutes * 60 * 1000;
  let exited = false;

  while (Date.now() < deadline) {
    if (!isAntigravityRunning()) {
      exited = true;
      break;
    }
    await sleep(1000);
  }

  try {
    if (!exited) {
      writeLog(`Timed out after ${timeoutMinutes} minute(s) while Antigravity was still running; exiting without changes.`);
      return;
    }

    await sleep(1000);
    writeLog(`Detected Antigravity exited. Executing patch_asar_cn.mjs ${action} ...`);

    let applied = false;
    for (let attempt = 1; attempt <= 8; attempt++) {
      try {
        const out = execFileSync(process.execPath, [patcherPath, action], {
          encoding: 'utf8',
          windowsHide: true,
        });
        writeLog(`Attempt ${attempt} succeeded: ${out.replace(/\s+/g, ' ').trim()}`);
        applied = true;
        break;
      } catch (err) {
        const code = err?.status ?? -1;
        const detail = String(err?.stdout || err?.stderr || err?.message || '').replace(/\s+/g, ' ').trim();
        writeLog(`Attempt ${attempt} exitCode=${code}: ${detail}`);
        const retryable = code === 2 || /EPERM|EBUSY|EACCES/i.test(detail);
        if (!retryable) break;
        await sleep(1000);
      }
    }

    if (!applied) {
      writeLog('On-exit patch did not complete cleanly.');
    }
  } finally {
    cleanupStateIfMine();
    writeLog('On-exit watcher exiting.');
  }
}

main().catch((err) => {
  writeLog(`Fatal error: ${err?.stack || err}`);
  cleanupStateIfMine();
  process.exit(1);
});
