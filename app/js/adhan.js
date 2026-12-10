/* Adhan at the prayer times, set up like the big adhan apps: for each prayer choose Adhan,
 * Notification or Off; pick the adhan sound (a built-in one, or your own file) and a separate one
 * for Fajr; a reminder some minutes before; stop with a volume button; the dua after the adhan.
 * Android plays it natively (AdhanAlarm + AdhanService) even when Sakina is closed; Windows plays it
 * while Sakina runs (it stays in the tray); the web version while it is open. */
(function () {
  const FIVE = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  const KINDS = [['adhan', 'Adhan'], ['notify', 'Notification'], ['off', 'Off']];
  const BEFORE = [0, 5, 10, 15, 20, 30, 45];
  const LENGTHS = [[0, 'Full adhan'], [60, 'First minute'], [30, 'First 30 seconds'], [15, 'Allahu Akbar only (15 seconds)']];
  const DAYS = 30; // how many days of prayer times Android gets ahead (refreshed each time Sakina opens)

  const DUA = {
    ar: 'اللَّهُمَّ رَبَّ هَذِهِ الدَّعْوَةِ التَّامَّةِ، وَالصَّلَاةِ الْقَائِمَةِ، آتِ مُحَمَّدًا الْوَسِيلَةَ وَالْفَضِيلَةَ، وَابْعَثْهُ مَقَامًا مَحْمُودًا الَّذِي وَعَدْتَهُ',
    tr: "Allahumma rabba hadhihid-da'watit-tammah, was-salatil-qa'imah, ati Muhammadanil-wasilata wal-fadilah, wab'athhu maqamam mahmudanil-ladhi wa'adtah.",
    en: 'O Allah, Lord of this perfect call and of the prayer about to be established, grant Muhammad al-Wasilah and excellence, and raise him to the praised station You promised him.',
    src: 'Bukhari 614',
  };

  // settings added in 0.15.0; old settings keep working (alertOff still means "this prayer is off")
  const DEFAULTS = {
    adhanKind: { fajr: 'adhan', dhuhr: 'adhan', asr: 'adhan', maghrib: 'adhan', isha: 'adhan' },
    adhanSrc: '', // '' = first built-in sound, or the phone's sound if there is none; 'b:<id>'; 'mine'; 'phone'
    adhanMine: null, // { file, name } your own adhan, kept on this device (IndexedDB)
    adhanFajrSrc: 'same', // 'same' or like adhanSrc
    adhanFajrMine: null,
    adhanBefore: 0,
    adhanLength: 0,
    adhanVolStop: true,
    adhanDua: true,
  };

  function install(ctx) {
    const { settings, saveSettings, esc, toast, Platform, MyAudio, timesFor, localDate, prayerName, PRAYERS } = ctx;
    for (const [k, v] of Object.entries(DEFAULTS)) if (settings[k] === undefined) settings[k] = JSON.parse(JSON.stringify(v));
    settings.adhanKind = Object.assign({}, DEFAULTS.adhanKind, settings.adhanKind || {});
    const native = Platform.mobile && Platform.platform === 'android' && window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.Adhan ? Capacitor.Plugins.Adhan : null;
    const BUILTIN = (window.SakinaAdhanSounds || []).filter((s) => s && s.id && s.file);
    const NAMES = Object.fromEntries(PRAYERS);

    // ----- per prayer: adhan / notification / off -----
    const kindOf = (k) => ((settings.alertOff || []).includes(k) ? 'off' : settings.adhanKind[k] === 'notify' ? 'notify' : 'adhan');
    function setKind(k, v) {
      const off = new Set(settings.alertOff || []);
      if (v === 'off') off.add(k); else { off.delete(k); settings.adhanKind[k] = v; }
      settings.alertOff = [...off];
      saveSettings();
    }
    const nextKind = (k) => ({ adhan: 'notify', notify: 'off', off: 'adhan' }[kindOf(k)]);

    // ----- sounds -----
    function srcOf(fajr) {
      let s = fajr && settings.adhanFajrSrc !== 'same' ? settings.adhanFajrSrc : settings.adhanSrc;
      const mine = fajr && settings.adhanFajrSrc !== 'same' ? settings.adhanFajrMine : settings.adhanMine;
      if (s === 'mine' && !(mine && mine.file)) s = '';
      if (!s) {
        const def = (fajr && BUILTIN.find((b) => b.fajr)) || BUILTIN.find((b) => !b.fajr) || BUILTIN[0];
        return def ? { type: 'builtin', sound: def } : { type: 'phone' };
      }
      if (s === 'phone') return { type: 'phone' };
      if (s === 'mine') return { type: 'mine', mine };
      const b = BUILTIN.find((x) => 'b:' + x.id === s);
      return b ? { type: 'builtin', sound: b } : { type: 'phone' };
    }
    const soundLabel = (fajr) => {
      const s = srcOf(fajr);
      return s.type === 'builtin' ? s.sound.name : s.type === 'mine' ? s.mine.name : "The phone's notification sound";
    };
    const hasAdhanSound = () => srcOf(false).type !== 'phone';

    // Android: a path the native player can open
    const savedPaths = {};
    const blobB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });
    async function nativePath(fajr) {
      const s = srcOf(fajr);
      if (s.type === 'builtin') return `public/audio/adhan/${s.sound.file}`;
      if (s.type !== 'mine' || !Platform.adhkar) return '';
      const id = s.mine.file;
      if (savedPaths[id]) return savedPaths[id];
      const ext = (/\.(\w{2,4})$/.exec(s.mine.name || '') || [, 'mp3'])[1].toLowerCase();
      const name = `adhan-${id}.${ext}`;
      try {
        let r = await Platform.adhkar.hasClip({ name });
        if (!r.exists) {
          const f = await MyAudio.getFile(id);
          if (!f || !f.blob) return '';
          r = await Platform.adhkar.saveClip({ name, data: await blobB64(f.blob) });
        }
        savedPaths[id] = r.path;
        return r.path;
      } catch (_) { return ''; }
    }
    // Windows / web: a URL for <audio>
    const urlCache = {};
    async function webUrl(fajr) {
      const s = srcOf(fajr);
      if (s.type === 'builtin') return `audio/adhan/${s.sound.file}`;
      if (s.type !== 'mine') return '';
      if (urlCache[s.mine.file]) return urlCache[s.mine.file];
      const f = await MyAudio.getFile(s.mine.file).catch(() => null);
      if (!f || !f.blob) return '';
      return (urlCache[s.mine.file] = URL.createObjectURL(f.blob));
    }

    // ----- the coming prayer times -----
    function upcoming(days) {
      const out = [];
      if (!settings.prayerAlerts || !settings.location) return out;
      const now = Date.now();
      for (let off = 0; off < days; off++) {
        const t = timesFor(off);
        if (!t) break;
        const day = localDate(off);
        for (const k of FIVE) {
          const kind = kindOf(k);
          if (kind === 'off' || !t[k] || t[k].getTime() <= now) continue;
          out.push({ at: t[k], key: k, name: prayerName(k, NAMES[k], day), kind });
        }
      }
      return out;
    }

    // Prayer notifications for app.js (phones without the native adhan, Windows, web)
    function notifyItems(fmtTime) {
      const items = [];
      let id = 100;
      const place = settings.location ? settings.location.name : '';
      for (const e of upcoming(7)) {
        items.push({ id: id++, at: e.at, title: `${e.name} · ${fmtTime(e.at)}`, body: `It is time for ${e.name} in ${place}.` });
        if (settings.adhanBefore > 0) {
          const at = new Date(e.at.getTime() - settings.adhanBefore * 60000);
          if (at > new Date()) items.push({ id: 400 + id, at, title: `${e.name} in ${settings.adhanBefore} minutes`, body: `Time to prepare for ${e.name}.` });
        }
      }
      return items;
    }

    // ----- schedule -----
    let timers = [];
    async function schedule() {
      if (native) {
        try {
          const paths = { main: await nativePath(false), fajr: await nativePath(true) };
          const place = settings.location ? settings.location.name : '';
          const events = upcoming(DAYS).map((e) => ({ at: e.at.getTime(), key: e.key, name: e.name, kind: e.kind, sound: e.key === 'fajr' ? paths.fajr : paths.main, place }));
          const r = await native.schedule({ events, config: { before: Number(settings.adhanBefore) || 0, volumeStop: settings.adhanVolStop !== false, length: Number(settings.adhanLength) || 0, dua: settings.adhanDua !== false } });
          schedule.exact = r && r.exact;
        } catch (e) { console.warn('adhan schedule failed', e); }
        return;
      }
      // Windows / web: play the adhan while Sakina runs (the notification comes from Platform.schedule)
      timers.forEach(clearTimeout); timers = [];
      for (const e of upcoming(2)) {
        if (e.kind !== 'adhan') continue;
        const ms = e.at - Date.now();
        if (ms > 0 && ms < 2 ** 31 - 1) timers.push(setTimeout(() => playInApp(e), ms));
      }
    }
    const usesNative = () => !!native;

    // ----- in-app player (Windows, web) -----
    let audio = null, stopTimer = null;
    function bar(show, text) {
      let b = document.getElementById('adhanBar');
      if (!show) { if (b) b.remove(); return; }
      if (!b) {
        b = document.createElement('div');
        b.id = 'adhanBar';
        b.className = 'adhan-bar';
        b.innerHTML = '<span class="ab-t"></span><button class="btn" id="adhanBarStop">■ Stop adhan</button>';
        document.body.appendChild(b);
        b.querySelector('#adhanBarStop').onclick = () => stop();
      }
      b.querySelector('.ab-t').textContent = text;
    }
    async function playInApp(e, test) {
      stop();
      const url = await webUrl(e.key === 'fajr');
      if (!url) return false;
      audio = new Audio(url);
      audio.onended = () => stop(!test);
      try { await audio.play(); } catch (_) { audio = null; return false; }
      bar(true, test ? 'Adhan test' : `It is time for ${e.name}`);
      const limit = test ? 0 : Number(settings.adhanLength) || 0;
      if (limit) stopTimer = setTimeout(() => stop(true), limit * 1000);
      if (!test) showDuaLater = true;
      return true;
    }
    let showDuaLater = false;
    function stop(ended) {
      clearTimeout(stopTimer);
      if (audio) { try { audio.pause(); } catch (_) {} audio = null; }
      bar(false);
      if (native) native.stop().catch(() => {});
      if (showDuaLater && settings.adhanDua !== false) { showDuaLater = false; duaSheet(); }
      showDuaLater = false;
      return ended;
    }
    function duaSheet() {
      if (document.getElementById('adhanDua')) return;
      const d = document.createElement('div');
      d.id = 'adhanDua';
      d.className = 'adhan-bar dua';
      d.innerHTML = `<div style="flex:1"><div class="muted small">Dua after the adhan</div><div class="ar" style="font-size:20px;margin:4px 0">${DUA.ar}</div><div class="small">${esc(DUA.en)} (${DUA.src})</div></div><button class="btn ghost" aria-label="Close">✕</button>`;
      d.querySelector('button').onclick = () => d.remove();
      document.body.appendChild(d);
      setTimeout(() => d.remove(), 5 * 60 * 1000);
    }

    async function test(fajr) {
      const e = { key: fajr ? 'fajr' : 'dhuhr', name: fajr ? 'Fajr' : 'Dhuhr' };
      if (native) {
        const sound = await nativePath(fajr);
        if (!sound) return toast('Choose an adhan sound first');
        await native.test({ sound, name: 'Adhan test' }).catch(() => toast('Could not start the adhan'));
        return toast('Playing. Press a volume button or Stop to end it.');
      }
      if (!(await playInApp(e, true))) toast(hasAdhanSound() ? 'Could not play the adhan' : 'Choose an adhan sound first');
    }

    // ----- your own adhan file -----
    async function importSound(file, fajr) {
      if (!file) return;
      if (!/^audio\//.test(file.type || '') && !/\.(mp3|m4a|aac|ogg|opus|wav)$/i.test(file.name)) return toast('Choose an audio file (mp3, m4a, ogg, wav)');
      const id = await MyAudio.addFile(file, file.name);
      const mine = { file: id, name: file.name.replace(/\.\w+$/, '') };
      if (fajr) { settings.adhanFajrMine = mine; settings.adhanFajrSrc = 'mine'; } else { settings.adhanMine = mine; settings.adhanSrc = 'mine'; }
      saveSettings();
      toast(`Adhan sound: ${mine.name}`);
    }

    // ----- settings UI -----
    const curSrc = (fajr) => (fajr ? settings.adhanFajrSrc : settings.adhanSrc || (BUILTIN[0] ? 'b:' + ((BUILTIN.find((b) => !b.fajr) || BUILTIN[0]).id) : 'phone'));
    function srcOptions(fajr) {
      const cur = curSrc(fajr);
      const mine = fajr ? settings.adhanFajrMine : settings.adhanMine;
      const opts = [];
      if (fajr) opts.push(['same', 'Same as the other prayers']);
      for (const b of BUILTIN) opts.push(['b:' + b.id, b.name + (b.fajr ? ' (Fajr)' : '')]);
      if (mine && mine.file) opts.push(['mine', 'My adhan: ' + mine.name]);
      opts.push(['phone', "Phone's notification sound"]);
      opts.push(['import', '＋ Import an adhan file…']);
      return opts.map(([v, n]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${esc(n)}</option>`).join('');
    }
    function settingsHtml() {
      const where = native ? 'Plays at each prayer time, even with Sakina closed and the screen off' : Platform.web ? 'Plays while Sakina is open' : Platform.mobile ? 'A notification at each prayer time' : 'Plays while Sakina is running (it stays in the system tray)';
      return `
        <div class="field"><label for="adhanOn">Adhan and prayer alerts<div class="muted small">${where}</div></label><input type="checkbox" class="switch" id="adhanOn" ${settings.prayerAlerts ? 'checked' : ''}></div>
        <div id="adhanMore" ${settings.prayerAlerts ? '' : 'hidden'}>
          ${FIVE.map((k) => `<div class="field"><label for="ak-${k}">${NAMES[k]}</label><select id="ak-${k}" data-k="${k}" class="akind">${KINDS.map(([v, n]) => `<option value="${v}" ${kindOf(k) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`).join('')}
          <div class="field"><label for="asrc">Adhan sound<div class="muted small" id="asrcNow">${esc(soundLabel(false))}</div></label><select id="asrc">${srcOptions(false)}</select></div>
          <div class="field"><label for="afsrc">Fajr adhan<div class="muted small">Fajr's adhan has “prayer is better than sleep”</div></label><select id="afsrc">${srcOptions(true)}</select></div>
          <input type="file" id="adhanFile" accept="audio/*,.mp3,.m4a,.aac,.ogg,.opus,.wav" hidden>
          <div class="actions" style="margin:4px 0 8px"><button class="btn" id="adhanTest">▶ Test adhan</button><button class="btn" id="adhanTestF">▶ Test Fajr</button><button class="btn ghost" id="adhanStop">■ Stop</button></div>
          <div class="field"><label for="alen">How much to play</label><select id="alen">${LENGTHS.map(([v, n]) => `<option value="${v}" ${Number(settings.adhanLength) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
          <div class="field"><label for="abefore">Remind me before<div class="muted small">A notification to get ready for the prayer</div></label><select id="abefore">${BEFORE.map((m) => `<option value="${m}" ${Number(settings.adhanBefore) === m ? 'selected' : ''}>${m ? m + ' minutes before' : 'Off'}</option>`).join('')}</select></div>
          ${native ? `<div class="field"><label for="avol">Volume button stops the adhan</label><input type="checkbox" class="switch" id="avol" ${settings.adhanVolStop !== false ? 'checked' : ''}></div>` : ''}
          <div class="field"><label for="adua">Show the dua after the adhan</label><input type="checkbox" class="switch" id="adua" ${settings.adhanDua !== false ? 'checked' : ''}></div>
          ${native ? '<p class="muted small" style="margin:6px 0 0">The adhan plays at alarm volume. If it is late or silent on your phone, allow Sakina under Settings › Apps › Sakina › Battery › Unrestricted, and keep “Alarms & reminders” allowed.</p><div class="actions" id="exactRow" hidden><button class="btn" id="exactBtn">Allow alarms & reminders</button></div>' : ''}
        </div>`;
    }
    function bindSettings(root, after) {
      const $ = (id) => root.querySelector('#' + id);
      const changed = () => { saveSettings(); after(); };
      $('adhanOn').onchange = async (e) => {
        if (e.target.checked && !(await Platform.askNotify())) { e.target.checked = false; return toast('Notifications are blocked. Allow them in system settings.'); }
        if (e.target.checked && !settings.location) toast('Set a location first so the adhan can be scheduled.');
        settings.prayerAlerts = e.target.checked; changed();
        $('adhanMore').hidden = !e.target.checked;
        if (e.target.checked) toast(hasAdhanSound() ? 'Adhan on' : 'Prayer alerts on. Choose an adhan sound below.');
      };
      root.querySelectorAll('.akind').forEach((s) => s.onchange = () => { setKind(s.dataset.k, s.value); after(); });
      let importFor = false;
      const pick = (fajr) => (e) => {
        const v = e.target.value;
        if (v === 'import') {
          importFor = fajr;
          e.target.value = curSrc(fajr);
          $('adhanFile').click();
          return;
        }
        if (fajr) settings.adhanFajrSrc = v; else settings.adhanSrc = v;
        $('asrcNow').textContent = soundLabel(false);
        changed();
      };
      $('asrc').onchange = pick(false);
      $('afsrc').onchange = pick(true);
      $('adhanFile').onchange = async (e) => {
        const f = e.target.files[0]; e.target.value = '';
        try { await importSound(f, importFor); } catch (err) { return toast('Could not import: ' + (err && err.message || err)); }
        $('asrc').innerHTML = srcOptions(false); $('afsrc').innerHTML = srcOptions(true);
        $('asrcNow').textContent = soundLabel(false);
        after();
      };
      $('adhanTest').onclick = () => test(false);
      $('adhanTestF').onclick = () => test(true);
      $('adhanStop').onclick = () => stop();
      $('alen').onchange = (e) => { settings.adhanLength = Number(e.target.value); changed(); };
      $('abefore').onchange = async (e) => { settings.adhanBefore = Number(e.target.value); changed(); };
      if ($('avol')) $('avol').onchange = (e) => { settings.adhanVolStop = e.target.checked; changed(); };
      $('adua').onchange = (e) => { settings.adhanDua = e.target.checked; changed(); };
      if (native && Platform.adhkar && $('exactRow')) {
        Platform.adhkar.canExact().then((r) => { if (r && r.exact === false) $('exactRow').hidden = false; }).catch(() => {});
        $('exactBtn').onclick = () => Platform.adhkar.openExactSettings();
      }
    }

    return { kindOf, setKind, nextKind, KINDS, schedule, usesNative, notifyItems, settingsHtml, bindSettings, test, stop, hasAdhanSound, DUA };
  }

  window.SakinaAdhan = { install, DEFAULTS };
})();
