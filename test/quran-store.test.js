const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const QS = require('../src/quran-store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sakina-qs-'));

test('space() reads free space, also for a folder that does not exist yet', () => {
  const d = tmp();
  const s = QS.space(path.join(d, 'not', 'yet', QS.SUB));
  assert.ok(s && s.free > 0 && s.total >= s.free);
});

test('listReciter() counts only saved mp3 files', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'Alafasy_128kbps'));
  fs.writeFileSync(path.join(root, 'Alafasy_128kbps', '001001.mp3'), 'abc');
  fs.writeFileSync(path.join(root, 'Alafasy_128kbps', '001002.mp3.part'), 'abc');
  fs.writeFileSync(path.join(root, 'Alafasy_128kbps', '001003.mp3'), '');
  const l = QS.listReciter(root, 'Alafasy_128kbps');
  assert.deepEqual(l.files, ['001001.mp3']);
  assert.equal(l.bytes, 3);
  assert.deepEqual(QS.listReciter(root, '../x').files, []);
});

test('forFolder() puts the files in a "Sakina Quran" folder once', () => {
  const d = tmp();
  assert.equal(QS.forFolder(d).path, path.join(d, QS.SUB));
  assert.equal(QS.forFolder(path.join(d, QS.SUB)).path, path.join(d, QS.SUB));
  assert.equal(QS.forFolder(d).available, true);
});

test('move() copies everything and frees the old place', async () => {
  const a = tmp(), b = path.join(tmp(), QS.SUB);
  for (const r of ['Husary_128kbps', 'Alafasy_128kbps']) {
    fs.mkdirSync(path.join(a, r));
    for (const n of ['001001.mp3', '114006.mp3']) fs.writeFileSync(path.join(a, r, n), r + n);
  }
  const seen = [];
  const r = await QS.move(a, b, (p) => seen.push(p.done));
  assert.deepEqual(r, { moved: 4, failed: 0, cancelled: false });
  assert.deepEqual(seen, [1, 2, 3, 4]);
  assert.equal(fs.readFileSync(path.join(b, 'Husary_128kbps', '114006.mp3'), 'utf8'), 'Husary_128kbps114006.mp3');
  assert.deepEqual(fs.readdirSync(a), []);
});

test('move() keeps the old copy when it is stopped', async () => {
  const a = tmp(), b = tmp();
  fs.mkdirSync(path.join(a, 'R'));
  for (const n of ['001001.mp3', '001002.mp3', '001003.mp3']) fs.writeFileSync(path.join(a, 'R', n), 'x');
  let calls = 0;
  const r = await QS.move(a, b, () => calls++, () => calls >= 1);
  assert.equal(r.cancelled, true);
  assert.equal(QS.listReciter(a, 'R').files.length, 3);
});

test('writable() is false where a folder cannot be made', () => {
  const f = path.join(tmp(), 'a-file');
  fs.writeFileSync(f, 'x');
  assert.equal(QS.writable(path.join(f, 'inside')), false);
  assert.equal(QS.writable(path.join(tmp(), 'ok')), true);
});
