const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

global.window = {};
const Astro = require('../app/js/astro.js');
require('../app/audio/adhan/manifest.js');
require('../app/js/adhan.js');
const ROOT = path.join(__dirname, '..');

function setup(old) {
  const settings = Object.assign({ prayerAlerts: true, alertOff: [], location: { name: 'Kampala', lat: 0.3476, lng: 32.5825 }, method: 'MWL', asr: 'standard' }, old);
  const localDate = (off = 0) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + off); return d; };
  const A = window.SakinaAdhan.install({
    settings, saveSettings() {}, esc: (s) => String(s), toast() {}, Platform: { mobile: false, web: true, platform: 'web' }, MyAudio: {},
    timesFor: (off) => Astro.prayerTimes(localDate(off), settings.location.lat, settings.location.lng, { method: settings.method, asr: settings.asr }),
    localDate, prayerName: (k, n) => n, PRAYERS: [['fajr', 'Fajr'], ['sunrise', 'Sunrise'], ['dhuhr', 'Dhuhr'], ['asr', 'Asr'], ['maghrib', 'Maghrib'], ['isha', 'Isha']],
  });
  return { A, settings };
}

test('settings from older versions carry over: a prayer switched off stays off, the rest get the adhan', () => {
  const { A, settings } = setup({ alertOff: ['asr'], theme: 'light', amOn: true });
  assert.strictEqual(A.kindOf('asr'), 'off');
  assert.strictEqual(A.kindOf('fajr'), 'adhan');
  assert.strictEqual(settings.theme, 'light');
  assert.strictEqual(settings.amOn, true);
  assert.strictEqual(settings.adhanBefore, 0);
});

test('per prayer: adhan, notification, off, and back', () => {
  const { A, settings } = setup();
  A.setKind('maghrib', A.nextKind('maghrib'));
  assert.strictEqual(A.kindOf('maghrib'), 'notify');
  A.setKind('maghrib', A.nextKind('maghrib'));
  assert.strictEqual(A.kindOf('maghrib'), 'off');
  assert.ok(settings.alertOff.includes('maghrib'));
  A.setKind('maghrib', A.nextKind('maghrib'));
  assert.strictEqual(A.kindOf('maghrib'), 'adhan');
  assert.ok(!settings.alertOff.includes('maghrib'));
});

test('notifications for the coming week skip prayers that are off, and add the reminder before', () => {
  const { A, settings } = setup({ alertOff: ['isha'] });
  const fmt = (d) => d.toISOString();
  const items = A.notifyItems(fmt);
  assert.ok(items.length >= 4 * 6 && items.length <= 4 * 7);
  assert.ok(items.every((i) => !/Isha/.test(i.title)));
  settings.adhanBefore = 10;
  const withBefore = A.notifyItems(fmt);
  assert.ok(withBefore.some((i) => /in 10 minutes/.test(i.title)));
  assert.strictEqual(new Set(withBefore.map((i) => i.id)).size, withBefore.length);
  settings.prayerAlerts = false;
  assert.strictEqual(A.notifyItems(fmt).length, 0);
});

test('built-in adhan list points at files that exist', () => {
  for (const s of window.SakinaAdhanSounds) assert.ok(fs.existsSync(path.join(ROOT, 'app', 'audio', 'adhan', s.file)), s.file);
});

test('backup restores every saved item', () => {
  const mem = new Map();
  global.localStorage = { get length() { return mem.size; }, key: (i) => [...mem.keys()][i], getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  require('../app/js/backup.js');
  localStorage.setItem('sakina.settings', JSON.stringify({ theme: 'light', prayerAlerts: true }));
  localStorage.setItem('sakina.favs', '["m1"]');
  localStorage.setItem('other.app', 'x');
  const file = JSON.stringify({ app: 'sakina', kind: 'settings-backup', data: window.SakinaBackup.collect() });
  mem.clear();
  assert.strictEqual(window.SakinaBackup.restore(file), 2);
  assert.strictEqual(JSON.parse(localStorage.getItem('sakina.settings')).theme, 'light');
  assert.strictEqual(localStorage.getItem('other.app'), null);
  assert.throws(() => window.SakinaBackup.restore('{"app":"else"}'));
});

test('Android builds are signed with the same key every time, so updates install over the app', () => {
  const g = fs.readFileSync(path.join(ROOT, 'mobile/android/app/build.gradle'), 'utf8');
  assert.match(g, /debug \{\s*if \(updatesKey\.exists\(\)\) signingConfig signingConfigs\.updates/);
  assert.match(fs.readFileSync(path.join(ROOT, '.github/workflows/build.yml'), 'utf8'), /SAKINA_KEYSTORE_B64/);
  assert.ok(!fs.existsSync(path.join(ROOT, 'mobile/android/keys/sakina-updates.jks')) || /keys\//.test(fs.readFileSync(path.join(ROOT, 'mobile/android/.gitignore'), 'utf8')));
  assert.strictEqual(g.match(/applicationId "([^"]+)"/)[1], 'app.sakina.duas');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.strictEqual(g.match(/versionName "([^"]+)"/)[1], pkg.version);
});
