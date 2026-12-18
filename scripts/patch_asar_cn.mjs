import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MARKER_START = '// --- Antigravity Native ZH-CN Injection Start ---';
const MARKER_END = '// --- Antigravity Native ZH-CN Injection End ---';
const MARKER_RE = /\r?\n?\/\/ --- Antigravity Native ZH-CN Injection Start ---[\s\S]*?\/\/ --- Antigravity Native ZH-CN Injection End ---\r?\n?/g;

const FLAG_KEY = 'jetski.developer.customFlagOverrides';
const MIG_KEY = `${FLAG_KEY}.migrated`;

function detectInstallDir() {
  const candidates = [
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Antigravity'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'antigravity'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Antigravity'),
  ];
  for (const dir of candidates) {
    if (dir && fs.existsSync(path.join(dir, 'resources', 'app.asar'))) {
      return dir;
    }
  }
  return candidates[0];
}

function resolveAsarArg(argv, defaultAsarPath) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--asar' && i + 1 < argv.length) return argv[i + 1];
    if (argv[i].startsWith('--asar=')) return argv[i].slice('--asar='.length);
  }
  return defaultAsarPath;
}

const INSTALL_DIR = detectInstallDir();
const DEFAULT_ASAR_PATH = path.join(INSTALL_DIR, 'resources', 'app.asar');
const ASAR_PATH = resolveAsarArg(process.argv.slice(2), DEFAULT_ASAR_PATH);
const IS_CUSTOM_ASAR = path.resolve(ASAR_PATH).toLowerCase() !== path.resolve(DEFAULT_ASAR_PATH).toLowerCase();
const LS_PATH = path.join(INSTALL_DIR, 'resources', 'bin', 'language_server.exe');
const VERSION_PATH = path.join(INSTALL_DIR, 'version');
const APP_STORAGE_PATH = path.join(process.env.APPDATA || '', 'Antigravity', 'app_storage.json');
const BACKUP_DIR = path.join(process.env.LOCALAPPDATA || '', 'AntigravityNativeZh');

const INJECTION_BLOCK = `
${MARKER_START}
(() => {
  try {
    const g = globalThis;
    const h = g.location?.hostname;
    const isLocal = !g.location || (/^https?:$/.test(g.location.protocol ?? '') && (h === '127.0.0.1' || h === 'localhost'));
    if (!isLocal || (g.top && g.self && g.top !== g.self)) return;
    try {
      const flagKey = ${JSON.stringify(FLAG_KEY)};
      let obj = {};
      try {
        const raw = g.localStorage?.getItem(flagKey);
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) obj = parsed;
      } catch {}
      if (obj['enable-i18n'] !== true) {
        obj['enable-i18n'] = true;
        g.localStorage?.setItem(flagKey, JSON.stringify(obj));
      }
    } catch {}
    if (typeof electron_1 !== 'undefined' && electron_1.webFrame && typeof electron_1.webFrame.executeJavaScript === 'function') {
      void Promise.resolve(electron_1.webFrame.executeJavaScript(\`(() => {
        try {
          const patch = (v) => Object.assign({}, v && typeof v === 'object' ? v : {}, { devMode: true, locale: 'zh-CN' });
          let _cfg = patch(window.__APP_CONFIG__);
          Object.defineProperty(window, '__APP_CONFIG__', {
            configurable: true,
            enumerable: true,
            get() { return _cfg; },
            set(v) { _cfg = patch(v); }
          });
        } catch {}
      })();\`)).catch(() => {});
    }
  } catch {}
})();
${MARKER_END}
`;

function computeIntegrity(buf, blockSize = 4 * 1024 * 1024) {
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  const blocks = [];
  if (buf.length === 0) {
    blocks.push(crypto.createHash('sha256').update(Buffer.alloc(0)).digest('hex'));
  } else {
    for (let off = 0; off < buf.length; off += blockSize) {
      const slice = buf.subarray(off, Math.min(buf.length, off + blockSize));
      blocks.push(crypto.createHash('sha256').update(slice).digest('hex'));
    }
  }
  return { algorithm: 'SHA256', hash, blockSize, blocks };
}

function readAsarHeader(fd) {
  const sizeBuf = Buffer.alloc(16);
  fs.readSync(fd, sizeBuf, 0, 16, 0);
  const headerPickleSize = sizeBuf.readUInt32LE(4);
  const headerStringSize = sizeBuf.readUInt32LE(12);
  const baseOffset = 8 + headerPickleSize;
  const jsonBuf = Buffer.alloc(headerStringSize);
  fs.readSync(fd, jsonBuf, 0, headerStringSize, 16);
  const header = JSON.parse(jsonBuf.toString('utf8'));
  return { header, baseOffset };
}

function encodeAsarHeader(header) {
  const jsonBuf = Buffer.from(JSON.stringify(header), 'utf8');
  const jsonLen = jsonBuf.length;
  const paddedJsonLen = (jsonLen + 3) & ~3;
  const padLen = paddedJsonLen - jsonLen;
  const innerPickleSize = 4 + paddedJsonLen;
  const outerPickleSize = 4 + innerPickleSize;
  const prefix = Buffer.alloc(16);
  prefix.writeUInt32LE(4, 0);
  prefix.writeUInt32LE(outerPickleSize, 4);
  prefix.writeUInt32LE(innerPickleSize, 8);
  prefix.writeUInt32LE(jsonLen, 12);
  return Buffer.concat([prefix, jsonBuf, Buffer.alloc(padLen)]);
}

function getAsarNode(header, relPath) {
  const parts = relPath.split('/').filter(Boolean);
  let cur = header;
  for (const p of parts) {
    if (!cur || !cur.files || !Object.prototype.hasOwnProperty.call(cur.files, p)) {
      return null;
    }
    cur = cur.files[p];
  }
  return cur;
}

function collectPackedEntries(node, prefix = '', out = []) {
  if (!node || !node.files) return out;
  for (const [name, child] of Object.entries(node.files)) {
    const rel = prefix ? `${prefix}/${name}` : name;
    if (child && child.files) {
      collectPackedEntries(child, rel, out);
    } else if (child && !child.unpacked && !child.link && child.offset !== undefined) {
      out.push({ rel, node: child, origOffset: Number(child.offset), origSize: Number(child.size) });
    }
  }
  return out;
}

function readAsarFile(asarPath, relPath) {
  const fd = fs.openSync(asarPath, 'r');
  try {
    const { header, baseOffset } = readAsarHeader(fd);
    const node = getAsarNode(header, relPath);
    if (!node || node.unpacked || node.offset === undefined) {
      throw new Error(`Entry not found or unpacked in app.asar: ${relPath}`);
    }
    const buf = Buffer.alloc(Number(node.size));
    fs.readSync(fd, buf, 0, buf.length, baseOffset + Number(node.offset));
    return buf;
  } finally {
    fs.closeSync(fd);
  }
}

function rewriteAsarSingleFile(asarPath, relPath, transformFn) {
  const srcFd = fs.openSync(asarPath, 'r');
  const tmpPath = `${asarPath}.tmp-${process.pid}-${Date.now()}`;
  let dstFd = null;
  let newContentBuf = null;
  let changed = false;

  try {
    const { header, baseOffset } = readAsarHeader(srcFd);
    const targetNode = getAsarNode(header, relPath);
    if (!targetNode || targetNode.unpacked || targetNode.offset === undefined) {
      throw new Error(`Target file not found in app.asar: ${relPath}`);
    }

    const origBuf = Buffer.alloc(Number(targetNode.size));
    fs.readSync(srcFd, origBuf, 0, origBuf.length, baseOffset + Number(targetNode.offset));
    const transformed = transformFn(origBuf.toString('utf8'));
    if (transformed === origBuf.toString('utf8')) {
      return { changed: false, locked: false };
    }
    changed = true;
    newContentBuf = Buffer.from(transformed, 'utf8');

    const entries = collectPackedEntries(header);
    entries.sort((a, b) => a.origOffset - b.origOffset);

    let nextOffset = 0;
    for (const entry of entries) {
      entry.newOffset = nextOffset;
      if (entry.rel === relPath) {
        entry.node.offset = String(nextOffset);
        entry.node.size = newContentBuf.length;
        entry.node.integrity = computeIntegrity(newContentBuf, entry.node.integrity?.blockSize || 4 * 1024 * 1024);
        nextOffset += newContentBuf.length;
      } else {
        entry.node.offset = String(nextOffset);
        nextOffset += entry.origSize;
      }
    }

    const headerBuf = encodeAsarHeader(header);
    dstFd = fs.openSync(tmpPath, 'w');
    fs.writeSync(dstFd, headerBuf);

    const copyBuf = Buffer.allocUnsafe(4 * 1024 * 1024);
    for (const entry of entries) {
      if (entry.rel === relPath) {
        fs.writeSync(dstFd, newContentBuf);
      } else {
        let remaining = entry.origSize;
        let readPos = baseOffset + entry.origOffset;
        while (remaining > 0) {
          const toRead = Math.min(remaining, copyBuf.length);
          const got = fs.readSync(srcFd, copyBuf, 0, toRead, readPos);
          if (got <= 0) throw new Error(`Unexpected EOF reading ${entry.rel}`);
          fs.writeSync(dstFd, copyBuf, 0, got);
          readPos += got;
          remaining -= got;
        }
      }
    }

    fs.fsyncSync(dstFd);
    fs.closeSync(dstFd);
    dstFd = null;

    const expectedTotal = headerBuf.length + nextOffset;
    const actualSize = fs.statSync(tmpPath).size;
    if (actualSize !== expectedTotal) {
      throw new Error(`Rebuilt ASAR size mismatch: expected=${expectedTotal}, actual=${actualSize}`);
    }
    const verifyBuf = readAsarFile(tmpPath, relPath);
    const expectedHash = crypto.createHash('sha256').update(newContentBuf).digest('hex');
    const actualHash = crypto.createHash('sha256').update(verifyBuf).digest('hex');
    if (expectedHash !== actualHash) {
      throw new Error('Rebuilt ASAR target SHA256 verification failed');
    }
  } catch (err) {
    if (dstFd !== null) { try { fs.closeSync(dstFd); } catch {} }
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
    throw err;
  } finally {
    fs.closeSync(srcFd);
  }

  try {
    fs.renameSync(tmpPath, asarPath);
    return { changed, locked: false };
  } catch (err) {
    const code = err?.code || '';
    if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
      const stalePath = `${asarPath}.old-${process.pid}-${Date.now()}`;
      try {
        fs.renameSync(asarPath, stalePath);
        fs.renameSync(tmpPath, asarPath);
        try { fs.unlinkSync(stalePath); } catch {}
        return { changed, locked: false, staleOldLeftover: fs.existsSync(stalePath) ? stalePath : null };
      } catch (swapErr) {
        try { if (fs.existsSync(stalePath) && !fs.existsSync(asarPath)) fs.renameSync(stalePath, asarPath); } catch {}
        try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
        return { changed: false, locked: true, errorCode: swapErr?.code || code, errorMessage: swapErr?.message || err.message };
      }
    }
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

function updateAppStorage(enable) {
  const backupPath = `${APP_STORAGE_PATH}.bak-pre-zh`;
  if (enable && fs.existsSync(APP_STORAGE_PATH) && !fs.existsSync(backupPath)) {
    fs.copyFileSync(APP_STORAGE_PATH, backupPath);
  }
  if (!fs.existsSync(APP_STORAGE_PATH)) {
    if (!enable) return { updated: false, changed: false };
    fs.mkdirSync(path.dirname(APP_STORAGE_PATH), { recursive: true });
    fs.writeFileSync(APP_STORAGE_PATH, '{}\n', 'utf8');
  }

  const data = JSON.parse(fs.readFileSync(APP_STORAGE_PATH, 'utf8'));
  let overrides = {};
  if (typeof data[FLAG_KEY] === 'string') {
    try {
      const parsed = JSON.parse(data[FLAG_KEY]);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) overrides = parsed;
    } catch {}
  }

  // Skip disk write when app_storage.json is already in the desired state
  if (enable) {
    if (overrides['enable-i18n'] === true && data[MIG_KEY] === 'true') {
      return { updated: false, changed: false, flagValue: data[FLAG_KEY] };
    }
    overrides['enable-i18n'] = true;
    data[FLAG_KEY] = JSON.stringify(overrides);
    data[MIG_KEY] = 'true';
  } else {
    if (!Object.prototype.hasOwnProperty.call(overrides, 'enable-i18n')) {
      return { updated: false, changed: false, flagValue: data[FLAG_KEY] ?? null };
    }
    delete overrides['enable-i18n'];
    if (Object.keys(overrides).length === 0) {
      delete data[FLAG_KEY];
      delete data[MIG_KEY];
    } else {
      data[FLAG_KEY] = JSON.stringify(overrides);
    }
  }

  const payload = JSON.stringify(data, null, 2) + '\n';
  const tmp = `${APP_STORAGE_PATH}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, payload, 'utf8');
  let renamed = false;
  let lastErr = null;
  for (let i = 0; i < 6; i++) {
    try {
      fs.renameSync(tmp, APP_STORAGE_PATH);
      renamed = true;
      break;
    } catch (err) {
      lastErr = err;
      const code = err?.code || '';
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100 * (i + 1));
    }
  }
  if (!renamed) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
    // Fallback to in-place write when Windows AV/indexer briefly blocks atomic rename
    try {
      fs.writeFileSync(APP_STORAGE_PATH, payload, 'utf8');
    } catch {
      throw lastErr;
    }
  }
  return { updated: true, changed: true, flagValue: data[FLAG_KEY] ?? null };
}

function getStorageStatus() {
  const backupPath = `${APP_STORAGE_PATH}.bak-pre-zh`;
  const exists = fs.existsSync(APP_STORAGE_PATH);
  const backupExists = fs.existsSync(backupPath);
  let enableI18n = false;
  let flagValue = null;
  if (exists) {
    try {
      const data = JSON.parse(fs.readFileSync(APP_STORAGE_PATH, 'utf8'));
      if (typeof data[FLAG_KEY] === 'string') {
        flagValue = data[FLAG_KEY];
        const parsed = JSON.parse(flagValue);
        enableI18n = parsed?.['enable-i18n'] === true;
      }
    } catch {}
  }
  return { path: APP_STORAGE_PATH, exists, backupExists, enableI18n, flagValue };
}

function binaryContainsAscii(filePath, needle) {
  if (!fs.existsSync(filePath)) return false;
  const pat = Buffer.from(needle, 'ascii');
  const chunkSize = 16 * 1024 * 1024;
  const overlap = pat.length - 1;
  const buf = Buffer.allocUnsafe(chunkSize + overlap);
  const fd = fs.openSync(filePath, 'r');
  try {
    let carry = 0;
    while (true) {
      const n = fs.readSync(fd, buf, carry, chunkSize, null);
      if (n <= 0) break;
      const total = carry + n;
      if (buf.subarray(0, total).indexOf(pat) !== -1) return true;
      if (total >= overlap) {
        buf.copy(buf, 0, total - overlap, total);
        carry = overlap;
      } else {
        carry = total;
      }
    }
    return false;
  } finally {
    fs.closeSync(fd);
  }
}

function injectIntoPreload(code) {
  const cleaned = code.replace(MARKER_RE, '');
  const anchor = 'installCustomFlagOverridesSync();';
  const idx = cleaned.indexOf(anchor);
  if (idx !== -1) {
    const insertPos = idx + anchor.length;
    return cleaned.slice(0, insertPos) + INJECTION_BLOCK + cleaned.slice(insertPos);
  }
  return cleaned.trimEnd() + '\n' + INJECTION_BLOCK;
}

function stripFromPreload(code) {
  return code.replace(MARKER_RE, '');
}

const cmd = process.argv[2] || 'status';

if (cmd === 'status') {
  const version = fs.existsSync(VERSION_PATH) ? fs.readFileSync(VERSION_PATH, 'utf8').trim() : null;
  const hasZhCnJson = binaryContainsAscii(LS_PATH, 'i18n/zh-CN.json');
  const asarExists = fs.existsSync(ASAR_PATH);
  let asarPatched = false;
  let contextViewerPresent = false;
  if (asarExists) {
    const preload = readAsarFile(ASAR_PATH, 'dist/preload.js').toString('utf8');
    asarPatched = preload.includes(MARKER_START) && preload.includes(MARKER_END);
    contextViewerPresent = preload.includes('Antigravity Context Meter preload Injection Start');
  }
  const backupPath = path.join(BACKUP_DIR, `app.asar.v${version || 'unknown'}.bak`);
  console.log(JSON.stringify({
    action: 'status',
    host: { installDir: INSTALL_DIR, version, asarPath: ASAR_PATH, asarExists, hasZhCnJson },
    patch: { asarPatched, contextViewerPresent, backupPath, backupExists: fs.existsSync(backupPath) },
    storage: getStorageStatus(),
  }, null, 2));
} else if (cmd === 'install' || cmd === 'apply') {
  if (!fs.existsSync(ASAR_PATH)) {
    console.error(JSON.stringify({ ok: false, error: `app.asar not found: ${ASAR_PATH}` }));
    process.exit(1);
  }
  const version = fs.existsSync(VERSION_PATH) ? fs.readFileSync(VERSION_PATH, 'utf8').trim() : 'unknown';
  let backupPath = null;
  if (!IS_CUSTOM_ASAR) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    backupPath = path.join(BACKUP_DIR, `app.asar.v${version}.bak`);
    if (!fs.existsSync(backupPath)) {
      fs.copyFileSync(ASAR_PATH, backupPath);
    }
  }
  const storageRes = IS_CUSTOM_ASAR ? { skipped: true } : updateAppStorage(true);
  const asarRes = rewriteAsarSingleFile(ASAR_PATH, 'dist/preload.js', injectIntoPreload);
  if (asarRes.locked) {
    console.log(JSON.stringify({ ok: false, action: 'install', locked: true, backupPath, storage: storageRes, ...asarRes }, null, 2));
    process.exit(2);
  }
  const verifyPreload = readAsarFile(ASAR_PATH, 'dist/preload.js').toString('utf8');
  const verified = verifyPreload.includes(MARKER_START) && verifyPreload.includes(MARKER_END);
  console.log(JSON.stringify({
    ok: verified,
    action: 'install',
    changed: asarRes.changed,
    verified,
    backupPath,
    staleOldLeftover: asarRes.staleOldLeftover || null,
    storage: storageRes,
  }, null, 2));
  if (!verified) process.exit(1);
} else if (cmd === 'restore') {
  if (!fs.existsSync(ASAR_PATH)) {
    console.error(JSON.stringify({ ok: false, error: `app.asar not found: ${ASAR_PATH}` }));
    process.exit(1);
  }
  const storageRes = IS_CUSTOM_ASAR ? { skipped: true } : updateAppStorage(false);
  const asarRes = rewriteAsarSingleFile(ASAR_PATH, 'dist/preload.js', stripFromPreload);
  if (asarRes.locked) {
    console.log(JSON.stringify({ ok: false, action: 'restore', locked: true, storage: storageRes, ...asarRes }, null, 2));
    process.exit(2);
  }
  const verifyPreload = readAsarFile(ASAR_PATH, 'dist/preload.js').toString('utf8');
  const clean = !verifyPreload.includes(MARKER_START) && !verifyPreload.includes(MARKER_END);
  console.log(JSON.stringify({
    ok: clean,
    action: 'restore',
    changed: asarRes.changed,
    clean,
    staleOldLeftover: asarRes.staleOldLeftover || null,
    storage: storageRes,
  }, null, 2));
  if (!clean) process.exit(1);
} else {
  console.error('Usage: node patch_asar_cn.mjs <status|install|restore> [--asar <path>]');
  process.exit(1);
}
