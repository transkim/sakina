/* The 99 Names of Allah: list with Arabic, transliteration and meaning, recitation of all
 * names or one at a time, and the reminder to read them (a set time, or after the adhkar). */
(function () {
  function install({ views, settings, saveSettings, esc, toast, Platform, setCleanup, reschedule, view: $view }) {
    const N = window.SakinaNames;
    const list = N.list;
    const timed = list.filter((x) => x.t);
    const MODES = [
      ['off', 'Off'],
      ['time', 'At a time I choose'],
      ['am', 'After the morning adhkar'],
      ['pm', 'After the evening adhkar'],
      ['both', 'After morning and evening adhkar'],
    ];
    // does the reminder follow this adhkar category ('morning' / 'evening')?
    const after = (cat) => (settings.namesMode === 'both' || settings.namesMode === (cat === 'morning' ? 'am' : 'pm'));

    // the reminder controls, shown on the Names page and in Settings
    function reminderHtml() {
      return `<div class="field"><label for="namesMode">Remind me to read them<div class="muted small">${Platform.adhkar ? 'After the adhkar, the names play right after them, even with Sakina closed' : 'After the adhkar, the names start when the adhkar finish'}</div></label>
          <select id="namesMode">${MODES.map(([v, n]) => `<option value="${v}" ${settings.namesMode === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        <div class="field" id="namesTimeRow" ${settings.namesMode === 'time' ? '' : 'hidden'}><label for="namesTime">Reminder time</label><input type="time" id="namesTime" value="${esc(settings.namesTime)}"></div>`;
    }
    function bindReminder(root) {
      const $ = (id) => root.querySelector('#' + id);
      $('namesMode').onchange = async (e) => {
        const v = e.target.value;
        if (v === 'time' && !(await Platform.askNotify())) toast('Notifications are blocked. Allow them in system settings.');
        settings.namesMode = v; saveSettings(); reschedule();
        $('namesTimeRow').hidden = v !== 'time';
        if (v === 'time') toast(`Reminder set for ${settings.namesTime} every day`);
        else if (v !== 'off') {
          const cats = v === 'both' ? ['amOn', 'pmOn'] : [v === 'am' ? 'amOn' : 'pmOn'];
          toast(cats.every((k) => settings[k]) ? 'The names will follow the adhkar' : 'The names will follow the adhkar when you play them. Turn on “Start adhkar automatically” in Settings for every day.');
        }
      };
      $('namesTime').onchange = (e) => { settings.namesTime = e.target.value || '07:00'; saveSettings(); reschedule(); };
    }

    views.names = (params) => {
      const auto = params.get('auto') === '1';
      $view.innerHTML = `
        <a class="back" href="#/home">‹ Today</a>
        <h1>99 Names of Allah</h1>
        <div class="card names-intro">
          <div class="ar" style="margin:0 0 6px;text-align:center">وَلِلَّهِ الْأَسْمَاءُ الْحُسْنَىٰ فَادْعُوهُ بِهَا</div>
          <div class="muted small" style="text-align:center">“And to Allah belong the best names, so call upon Him by them.” (Al-A'raf 7:180)<br>
          “Allah has ninety-nine names; whoever learns them by heart (ahsaha) will enter Paradise.” (Bukhari 2736, Muslim 2677)</div>
        </div>
        <div class="actions"><button class="btn primary" id="namesPlay">▶ Play all</button><input class="search" id="namesQ" type="search" placeholder="Search a name or meaning" autocomplete="off" style="flex:1;margin:0;min-width:140px"></div>
        <div class="small" id="namesBar" hidden style="display:flex;align-items:center;gap:8px;margin:4px 0 8px;position:sticky;top:8px;z-index:3;background:var(--primary);color:var(--on-primary);padding:6px 6px 6px 14px;border-radius:14px;box-shadow:0 4px 16px rgba(0,0,0,.25)"><span id="namesNow" style="flex:1"></span><button class="btn" id="namesStop">■ Stop</button></div>
        <div class="names-grid" id="namesGrid">${list.map((x) => `
          <button class="name-card" data-n="${x.n}" ${x.t ? '' : 'data-silent="1"'} aria-label="${esc(x.tr)}: ${esc(x.en)}">
            <span class="nn">${x.n}</span>
            <span class="nar">${esc(x.ar)}</span>
            <span class="ntr">${esc(x.tr)}</span>
            <span class="nen">${esc(x.en)}</span>
            ${x.t ? '' : '<span class="nmute" title="Not in this recording">no audio</span>'}
          </button>`).join('')}</div>
        <h2>Reminder</h2>
        <div class="card" id="namesRem">${reminderHtml()}</div>
        <p class="muted small">Recitation from the video you added. Al-Ahad (67) is not in that recording, so Play all goes from Al-Wahid straight to As-Samad. Meanings are short and approximate; check with a teacher you trust.</p>`;

      bindReminder($view);
      const grid = document.getElementById('namesGrid');
      document.getElementById('namesQ').oninput = (e) => {
        const q = e.target.value.trim().toLowerCase().replace(/['’-]/g, '');
        grid.querySelectorAll('.name-card').forEach((b) => {
          const x = list[b.dataset.n - 1];
          b.hidden = !!q && !(`${x.n} ${x.ar} ${x.tr} ${x.en}`.toLowerCase().replace(/['’-]/g, '').includes(q));
        });
      };

      let alive = true, audio = null, mode = null, end = null, cur = 0, paused = false, nowShown = false;
      const bar = document.getElementById('namesBar'), nowEl = document.getElementById('namesNow'), playBtn = document.getElementById('namesPlay');
      const mark = (n, scroll) => {
        if (n === cur) return;
        cur = n;
        grid.querySelectorAll('.name-card.now').forEach((b) => b.classList.remove('now'));
        const x = list[n - 1];
        if (!x) { nowEl.textContent = 'Allah'; return; }
        const b = grid.querySelector(`[data-n="${n}"]`);
        if (b) { b.classList.add('now'); if (scroll && settings.followAudio !== false) b.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
        nowEl.textContent = `${x.n}. ${x.tr}: ${x.en}`;
        if (mode === 'all') { nowShown = true; Platform.nowPlaying({ title: '99 Names of Allah', text: `${x.n}. ${x.tr} · Sakina`, playing: !paused }); }
      };
      const stop = () => {
        if (audio) { audio.onended = audio.ontimeupdate = audio.onerror = null; audio.pause(); audio.src = ''; audio = null; }
        const wasAll = mode === 'all';
        mode = null; end = null; paused = false; cur = 0;
        if (document.body.contains(bar)) { bar.hidden = true; playBtn.textContent = '▶ Play all'; grid.querySelectorAll('.name-card.now').forEach((b) => b.classList.remove('now')); }
        if (nowShown) { nowShown = false; Platform.nowPlaying(null); }
        return wasAll;
      };
      const open = () => {
        stop();
        audio = new Audio(N.audio);
        audio.onerror = () => { toast('Could not play the recording'); stop(); };
        return audio;
      };
      // which name is being recited at time s (the intro "Allah" is 0)
      const at = (s) => { let n = 0; for (const x of timed) { if (s >= x.t[0] - 0.05) n = x.n; else break; } return n; };

      const playAll = () => {
        const a = open(); mode = 'all';
        bar.hidden = false; playBtn.textContent = '■ Stop'; nowEl.textContent = 'Allah';
        a.ontimeupdate = () => mark(at(a.currentTime), true);
        a.onended = () => { stop(); Platform.done(); toast('All 99 names read. May Allah accept it.'); store('namesLast', new Date().toDateString()); };
        a.play().catch(() => { stop(); toast('Tap ▶ Play all to start'); });
      };
      const playOne = (x) => {
        const a = open(); mode = 'one'; end = x.t[1];
        a.onloadedmetadata = () => { a.currentTime = x.t[0]; a.play().catch(() => stop()); };
        a.ontimeupdate = () => { if (a.currentTime >= end) stop(); };
        a.onended = () => stop();
        mark(x.n, false);
        bar.hidden = false; playBtn.textContent = '▶ Play all';
      };
      const store = (k, v) => { try { localStorage.setItem('sakina.' + k, JSON.stringify(v)); } catch (_) {} };

      playBtn.onclick = () => { if (mode === 'all') stop(); else playAll(); };
      document.getElementById('namesStop').onclick = stop;
      grid.onclick = (e) => {
        const b = e.target.closest('.name-card'); if (!b) return;
        const x = list[b.dataset.n - 1];
        if (!x.t) return toast(`${x.tr} is not in this recording`);
        playOne(x);
      };
      Platform.onPlaybackAction((act) => {
        if (!alive || mode !== 'all' || !audio) return;
        if (act === 'pause') { paused = true; audio.pause(); }
        else if (act === 'play') { paused = false; audio.play().catch(() => {}); }
        else if (act === 'stop') return stop();
        const x = list[cur - 1];
        Platform.nowPlaying({ title: '99 Names of Allah', text: x ? `${x.n}. ${x.tr} · Sakina` : 'Sakina', playing: !paused });
      });
      if (auto) { history.replaceState(null, '', '#/names'); playAll(); }
      setCleanup(() => { alive = false; stop(); });
    };

    return { reminderHtml, bindReminder, after, MODES, audio: N.audio, count: list.length };
  }
  window.SakinaNamesUI = { install };
})();
