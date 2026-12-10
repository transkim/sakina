/* Settings backup: everything Sakina keeps in its own storage (settings, favourites, prayers marked,
 * tasbih, reading place) in one small JSON file. An update installs over the app and keeps all of it;
 * the file is for a new phone, a reinstall, or an older Sakina that has to be removed first.
 * Android also saves one by itself (at most once a day, only when something changed) in Downloads/Sakina. */
(function () {
  const PREFIX = 'sakina.';
  const SKIP = new Set(['sakina.backupHash', 'sakina.backupDay']);
  // decided before app.js writes its first settings: is this a fresh install?
  let fresh = false;
  try { fresh = localStorage.getItem(PREFIX + 'settings') == null; } catch (_) { /* ignore */ }

  function collect() {
    const data = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX) && !SKIP.has(k)) data[k] = localStorage.getItem(k);
    }
    return data;
  }
  function fileText(version) {
    return JSON.stringify({ app: 'sakina', kind: 'settings-backup', version, saved: new Date().toISOString(), data: collect() }, null, 1);
  }
  const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); };
  const day = () => new Date().toISOString().slice(0, 10);

  /** Parses a backup file; returns the number of items restored. The page reloads afterwards. */
  function restore(text) {
    const j = JSON.parse(text);
    if (!j || j.app !== 'sakina' || !j.data || typeof j.data !== 'object') throw new Error('This is not a Sakina backup file');
    let n = 0;
    for (const [k, v] of Object.entries(j.data)) {
      if (!k.startsWith(PREFIX) || typeof v !== 'string') continue;
      localStorage.setItem(k, v); n++;
    }
    return n;
  }

  function install({ Platform, toast, version, esc }) {
    const native = Platform.mobile && window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.Adhan && Capacitor.Plugins.Adhan.saveBackup ? Capacitor.Plugins.Adhan : null;
    const name = () => `sakina-backup-${day()}.json`;

    async function save() {
      const text = fileText(version);
      if (native) {
        const r = await native.saveBackup({ json: text, name: name() });
        localStorage.setItem(PREFIX + 'backupHash', hash(JSON.stringify(collect())));
        return r.where;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = name(); document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      return 'your Downloads folder';
    }
    // Android: keep a fresh copy in Downloads/Sakina without being asked
    async function auto() {
      if (!native || fresh) return;
      try {
        const h = hash(JSON.stringify(collect()));
        if (localStorage.getItem(PREFIX + 'backupHash') === h || localStorage.getItem(PREFIX + 'backupDay') === day()) return;
        await native.saveBackup({ json: fileText(version), name: name() });
        localStorage.setItem(PREFIX + 'backupHash', h);
        localStorage.setItem(PREFIX + 'backupDay', day());
      } catch (_) { /* ignore */ }
    }

    function pickAndRestore() {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = 'application/json,.json,text/plain';
      inp.onchange = async () => {
        const f = inp.files[0];
        if (!f) return;
        try {
          const text = await f.text();
          if (!confirm('Restore the settings from this backup? Your current settings on this device will be replaced.')) return;
          const n = restore(text);
          toast(`Restored ${n} items`);
          setTimeout(() => location.reload(), 600);
        } catch (e) { toast((e && e.message) || 'Could not read the backup'); }
      };
      inp.click();
    }

    const settingsHtml = () => `
      <p class="small muted" style="margin-top:0">Updating Sakina keeps all your settings. A backup file is for a new phone or a reinstall: it holds your settings, favourites, prayers marked and tasbih counts (not the audio files).${native ? ' Sakina also keeps one by itself in Downloads › Sakina.' : ''}</p>
      <div class="actions"><button class="btn primary" id="bkSave">💾 Save a backup</button><button class="btn" id="bkLoad">Restore from a backup</button></div>`;
    function bindSettings(root) {
      root.querySelector('#bkSave').onclick = async () => {
        try { toast(`Backup saved in ${await save()}`); } catch (e) { toast((e && e.message) || 'Could not save the backup'); }
      };
      root.querySelector('#bkLoad').onclick = pickAndRestore;
    }
    // first start after a fresh install: offer to bring the old settings back
    const welcomeHtml = () => (fresh && !localStorage.getItem(PREFIX + 'restoreAsked') ? `<div class="card" id="bkWelcome" style="display:flex;gap:12px;align-items:center">
        <span style="font-size:26px">♻️</span><div style="flex:1"><div style="font-weight:600">Used Sakina before?</div><div class="muted small">Bring back your settings from a backup file${native ? ' (Downloads › Sakina)' : ''}.</div></div>
        <button class="btn" id="bkWelcomeGo">Restore</button><button class="btn ghost" id="bkWelcomeNo" aria-label="Not now">✕</button></div>` : '');
    function bindWelcome(root) {
      const go = root.querySelector('#bkWelcomeGo');
      if (!go) return;
      go.onclick = pickAndRestore;
      root.querySelector('#bkWelcomeNo').onclick = () => { localStorage.setItem(PREFIX + 'restoreAsked', '1'); root.querySelector('#bkWelcome').remove(); };
    }
    setTimeout(auto, 4000);
    return { save, settingsHtml, bindSettings, welcomeHtml, bindWelcome, auto, get fresh() { return fresh; } };
  }

  window.SakinaBackup = { install, restore, collect };
})();
