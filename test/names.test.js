const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

global.window = {};
require('../app/js/names-data.js');
const N = window.SakinaNames;

test('99 names, numbered in order, each with Arabic, transliteration and meaning', () => {
  assert.strictEqual(N.list.length, 99);
  N.list.forEach((x, i) => {
    assert.strictEqual(x.n, i + 1);
    assert.ok(/[؀-ۿ]/.test(x.ar) && x.tr && x.en, `name ${x.n}`);
  });
  assert.strictEqual(new Set(N.list.map((x) => x.tr)).size, 99);
});

test('recitation timings are inside the track and in order', () => {
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'app', N.audio)));
  let last = N.intro[1] - 0.2;
  for (const x of N.list) {
    if (!x.t) continue;
    assert.ok(x.t[0] < x.t[1] && x.t[1] - x.t[0] < 4, `clip ${x.n}`);
    assert.ok(x.t[0] >= last - 0.2, `order ${x.n}`);
    assert.ok(x.t[1] <= 141);
    last = x.t[1];
  }
  assert.strictEqual(N.list.filter((x) => !x.t).length, 1); // Al-Ahad is not in the recording
});
