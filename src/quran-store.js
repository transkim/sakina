/*
 * Where Sakina keeps offline Quran recitation on a computer: the app's own data folder (default),
 * any drive (USB sticks, external disks, D:, E: ...) or any folder the user picks.
 * Layout: <root>/<reciter>/<001001.mp3>. No Electron here so it can be tested with plain Node.
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const SUB = 'Sakina Quran';
const safeName = (s) => typeof s === 'string' && s.length > 0 && !s.includes('/') && !s.includes('\\') && !s.includes('..');

/** the nearest folder that exists (the drive root at worst), or null when the drive is gone */
function existingAncestor(p) {
  let cur = path.resolve(p);
  for (;;) {
    if (fs.existsSync(cur)) return cur;
    const up = path.dirname(cur);
    if (up === cur) return null;
    cur = up;
  }
}

/** { free, total } in bytes for the drive holding p, or null when it cannot be read */
function space(p) {
  const at = existingAncestor(p);
  if (!at) return null;
  try {
    const s = fs.statfsSync(at);
    return { free: Number(s.bavail) * Number(s.bsize), total: Number(s.blocks) * Number(s.bsize) };
  } catch (_) { return null; }
}

/** can we write there? (creates the folder) */
function writable(root) {
  try {
    fs.mkdirSync(root, { recursive: true });
    const probe = path.join(root, '.sakina-write-check');
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe, { force: true });
    return true;
  } catch (_) { return false; }
}

function describe(loc) {
  const sp = space(loc.path);
  return { ...loc, available: !!sp && !!existingAncestor(loc.path), free: sp ? sp.free : -1, total: sp ? sp.total : -1 };
}

/** Windows drives with their type; falls back to trying every letter. */
function drives() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([]);
    const fallback = () => {
      const out = [];
      for (let c = 67; c <= 90; c++) { // C..Z
        const root = String.fromCharCode(c) + ':\\';
        if (space(root) && fs.existsSync(root)) out.push({ letter: String.fromCharCode(c), name: '', type: 3 });
      }
      return out;
    };
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,DriveType,VolumeName | ConvertTo-Json -Compress'],
    { timeout: 8000, windowsHide: true }, (err, stdout) => {
      if (err || !stdout.trim()) return resolve(fallback());
      try {
        let list = JSON.parse(stdout);
        if (!Array.isArray(list)) list = [list];
        resolve(list.filter((d) => d && /^[A-Z]:$/i.test(d.DeviceID) && [2, 3, 4].includes(d.DriveType))
          .map((d) => ({ letter: d.DeviceID[0].toUpperCase(), name: d.VolumeName || '', type: d.DriveType })));
      } catch (_) { resolve(fallback()); }
    });
  });
}

function driveLabel(d) {
  const kind = d.type === 2 ? 'USB / removable drive' : d.type === 4 ? 'Network drive' : 'Drive';
  return `${kind} ${d.letter}:${d.name ? ` (${d.name})` : ''}`;
}

/** every place the user can choose; defaultRoot is the app data folder */
async function options(defaultRoot) {
  const out = [{ id: 'default', kind: 'internal', label: 'This computer (Sakina folder)', path: defaultRoot }];
  const sysDrive = path.parse(defaultRoot).root.toUpperCase();
  for (const d of await drives()) {
    const root = `${d.letter}:\\`;
    out.push({ id: `drive:${d.letter}`, kind: d.type === 2 ? 'removable' : 'drive', label: driveLabel(d), path: path.join(root, SUB), system: root.toUpperCase() === sysDrive });
  }
  return out.map(describe);
}

function forFolder(dir) {
  return describe({ id: `folder:${dir}`, kind: 'folder', label: dir, path: path.basename(dir) === SUB ? dir : path.join(dir, SUB) });
}

function listReciter(root, reciter) {
  const out = { dir: root, files: [], bytes: 0 };
  if (!safeName(reciter)) return out;
  const dir = path.join(root, reciter);
  let names = [];
  try { names = fs.readdirSync(dir); } catch (_) { return out; }
  for (const n of names) {
    if (!n.endsWith('.mp3')) continue;
    try {
      const size = fs.statSync(path.join(dir, n)).size;
      if (size > 0) { out.files.push(n); out.bytes += size; }
    } catch (_) { /* skip */ }
  }
  return out;
}

/** copy every saved file from one root to another; the old copy is deleted only when all of it arrived */
async function move(from, to, onProgress, isCancelled = () => false) {
  const all = [];
  let recs = [];
  try { recs = fs.readdirSync(from, { withFileTypes: true }).filter((d) => d.isDirectory() && safeName(d.name)).map((d) => d.name); } catch (_) { /* nothing saved */ }
  for (const r of recs) for (const n of listReciter(from, r).files) all.push([r, n]);
  let done = 0, failed = 0;
  for (const [r, n] of all) {
    if (isCancelled()) break;
    try {
      fs.mkdirSync(path.join(to, r), { recursive: true });
      const dest = path.join(to, r, n);
      await fs.promises.copyFile(path.join(from, r, n), dest + '.part');
      fs.renameSync(dest + '.part', dest);
    } catch (_) {
      failed++;
      try { fs.rmSync(path.join(to, r, n + '.part'), { force: true }); } catch (_) { /* ignore */ }
    }
    done++;
    if (onProgress) onProgress({ done, total: all.length, failed });
  }
  const cancelled = isCancelled();
  if (!failed && !cancelled) for (const r of recs) fs.rmSync(path.join(from, r), { recursive: true, force: true });
  return { moved: done - failed, failed, cancelled };
}

module.exports = { SUB, safeName, space, writable, describe, options, forFolder, listReciter, move, existingAncestor };
