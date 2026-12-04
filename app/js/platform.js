/*
 * Platform layer: one API over Android (Capacitor plugins), Windows (Electron) and a plain browser.
 */
(function (root) {
  const cap = root.Capacitor;
  const isNative = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  const P = (cap && cap.Plugins) || {};
  const isDesktop = !!root.sakinaDesktop;
  const platform = isNative ? ((cap.getPlatform && cap.getPlatform()) || 'android') : isDesktop ? 'windows' : 'web';

  let desktopTimers = [];

  // Web version: keep the app on the phone (offline) and allow "Install" on Android Chrome.
  if (!isNative && !isDesktop && root.location && (root.location.protocol === 'https:' || root.location.hostname === 'localhost') && 'serviceWorker' in root.navigator) {
    root.addEventListener('load', () => root.navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  if (!isNative && !isDesktop) root.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); Platform.installPrompt = e; });

  const Platform = {
    platform,
    mobile: isNative,
    web: !isNative && !isDesktop,
    // Web version (iPhone "Add to Home Screen"): 'ios' / 'android' when it should show how to install, else null.
    installHint() {
      if (isNative || isDesktop) return null;
      const standalone = root.navigator.standalone === true || (root.matchMedia && root.matchMedia('(display-mode: standalone)').matches);
      if (standalone) return null;
      const ua = root.navigator.userAgent;
      if (/iPhone|iPad|iPod/.test(ua) || (root.navigator.platform === 'MacIntel' && root.navigator.maxTouchPoints > 1)) return 'ios';
      if (/Android/.test(ua)) return 'android';
      return null;
    },
    installPrompt: null,
    /**
     * Offline Quran recitation store, or null when this version cannot save audio.
     * list(reciter) -> { dir, files: [names], bytes }; download(reciter, items[{name,url,alt}], onProgress) -> { done, failed, cancelled };
     * cancel(); remove(reciter, names|null); localUrl(dir, reciter, name, uri) -> URL the <audio> element can play.
     * Where it is kept (Android and Windows): locations() -> { current, options[], canPick }, each place
     * { id, kind, label, path, available, free, total }; pickFolder() -> place or null; setLocation(place, move, onProgress).
     */
    audioStore: (() => {
      if (isNative && P.QuranAudio) {
        const Q = P.QuranAudio;
        return {
          kind: 'native',
          list: (reciter) => Q.list({ reciter }),
          async download(reciter, items, onProgress) {
            let h = null;
            try { h = await Promise.resolve(Q.addListener('progress', (p) => { if (p.reciter === reciter && onProgress) onProgress(p); })); } catch (_) {}
            try { return await Q.download({ reciter, items }); } finally { try { if (h) h.remove(); } catch (_) {} }
          },
          cancel: () => Q.cancel(),
          remove: (reciter, names) => Q.remove(names ? { reciter, names } : { reciter }),
          localUrl: (dir, reciter, name, uri) => cap.convertFileSrc(uri || `${dir}/${reciter}/${name}`),
          // Android only (older builds and iPhone keep everything inside the app)
          locations: platform === 'android' ? () => Q.locations() : null,
          async pickFolder() {
            try { return await Q.pickFolder(); } catch (e) { if (e && e.code === 'cancelled') return null; throw e; }
          },
          async setLocation(loc, move, onProgress) {
            let h = null;
            try { h = await Promise.resolve(Q.addListener('move', (p) => { if (onProgress) onProgress(p); })); } catch (_) {}
            try { return await Q.setLocation({ location: loc, move: !!move }); } finally { try { if (h) h.remove(); } catch (_) {} }
          },
        };
      }
      if (isDesktop && root.sakinaDesktop.quranAudio) {
        const D = root.sakinaDesktop.quranAudio;
        return {
          kind: 'desktop',
          list: (reciter) => D.list(reciter),
          async download(reciter, items, onProgress) {
            const off = D.onProgress((p) => { if (p.reciter === reciter && onProgress) onProgress(p); });
            try { return await D.download(reciter, items); } finally { off(); }
          },
          cancel: () => D.cancel(),
          remove: (reciter, names) => D.remove(reciter, names || null),
          locations: D.locations ? () => D.locations() : null,
          pickFolder: () => D.pickFolder(),
          async setLocation(loc, move, onProgress) {
            const off = D.onMove((p) => { if (onProgress) onProgress(p); });
            try { return await D.setLocation(loc, !!move); } finally { off(); }
          },
          localUrl: (dir, reciter, name) => 'file:///' + `${dir}/${reciter}/${name}`.replace(/\\/g, '/').replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/').replace(/^([A-Za-z])%3A/, '$1:'),
        };
      }
      // Web version: the browser's Cache Storage, served by the service worker at the same address (needs the site to allow it)
      if (!isNative && !isDesktop && root.caches && root.isSecureContext) {
        const NAME = 'sakina-quran-audio';
        const prefix = (reciter) => `/data/${reciter}/`;
        let stop = false;
        return {
          kind: 'web',
          async list(reciter) {
            const c = await caches.open(NAME);
            const files = (await c.keys()).map((r) => new URL(r.url)).filter((u) => u.pathname.startsWith(prefix(reciter))).map((u) => u.pathname.split('/').pop());
            return { dir: '', files, bytes: 0 };
          },
          async download(reciter, items, onProgress) {
            const c = await caches.open(NAME);
            stop = false;
            let done = 0, failed = 0, i = 0, blocked = 0;
            const worker = async () => {
              while (i < items.length && !stop) {
                const it = items[i++];
                let ok = !!(await c.match(it.url));
                if (!ok) {
                  try {
                    const res = await fetch(it.url, { mode: 'cors' });
                    if (res.ok) { await c.put(it.url, res); ok = true; }
                  } catch (_) { blocked++; }
                }
                done++; if (!ok) failed++;
                if (onProgress) onProgress({ reciter, done, total: items.length, failed });
                if (blocked >= 3 && done === blocked) { stop = true; const e = new Error('blocked'); e.code = 'blocked'; throw e; }
              }
            };
            await Promise.all([worker(), worker(), worker(), worker()]);
            return { done, failed, cancelled: stop };
          },
          async cancel() { stop = true; },
          async remove(reciter, names) {
            const c = await caches.open(NAME);
            for (const r of await c.keys()) {
              const u = new URL(r.url);
              if (u.pathname.startsWith(prefix(reciter)) && (!names || names.includes(u.pathname.split('/').pop()))) await c.delete(r);
            }
          },
          localUrl: null, // the service worker answers the normal address from the cache
        };
      }
      return null;
    })(),

    // Android: native alarm + player so the adhkar start by themselves even when Sakina is closed.
    adhkar: isNative && platform === 'android' && P.Adhkar ? P.Adhkar : null,

    tap() {
      try {
        if (isNative && P.Haptics) P.Haptics.impact({ style: 'LIGHT' });
        else if (navigator.vibrate) navigator.vibrate(12);
      } catch (_) { /* ignore */ }
    },
    done() {
      try {
        if (isNative && P.Haptics) P.Haptics.vibrate({ duration: 250 });
        else if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
      } catch (_) { /* ignore */ }
    },

    async copy(text) {
      try { await navigator.clipboard.writeText(text); return true; } catch (_) { /* fall through */ }
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy'); ta.remove(); return ok;
    },

    async share(title, text) {
      if (isNative && P.Share) {
        try { await P.Share.share({ title, text, dialogTitle: 'Share dua' }); return 'shared'; } catch (_) { return 'cancelled'; }
      }
      if (navigator.share) {
        try { await navigator.share({ title, text }); return 'shared'; } catch (_) { return 'cancelled'; }
      }
      return (await Platform.copy(text)) ? 'copied' : 'failed';
    },

    /** Shares a canvas as a PNG picture. Falls back to saving the picture, then to sharing text. */
    async shareImage(canvas, name, title, text) {
      const dataUrl = canvas.toDataURL('image/png');
      if (isNative && P.Share && P.QuranAudio && P.QuranAudio.saveShareImage) {
        try {
          const { uri } = await P.QuranAudio.saveShareImage({ data: dataUrl, name });
          try { await P.Share.share({ title, text, files: [uri], dialogTitle: 'Share' }); return 'shared'; } catch (_) { return 'cancelled'; }
        } catch (_) { return Platform.share(title, text); }
      }
      if (!isNative && !isDesktop && navigator.canShare) {
        try {
          const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
          const file = new File([blob], name, { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            try { await navigator.share({ files: [file], title, text }); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
          }
        } catch (_) { /* fall through to download */ }
      }
      if (!isNative) {
        const a = document.createElement('a');
        a.href = dataUrl; a.download = name; document.body.appendChild(a); a.click(); a.remove();
        return 'saved';
      }
      return Platform.share(title, text);
    },

    getPosition() {
      return new Promise((resolve, reject) => {
        if (!navigator.geolocation) return reject(new Error('Location is not available on this device.'));
        navigator.geolocation.getCurrentPosition(
          (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
          (e) => reject(new Error(e.message || 'Could not get your location.')),
          { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 }
        );
      });
    },

    async askNotify() {
      if (isNative && P.LocalNotifications) {
        const r = await P.LocalNotifications.requestPermissions();
        return r.display === 'granted';
      }
      if (!('Notification' in root)) return false;
      if (Notification.permission === 'granted') return true;
      return (await Notification.requestPermission()) === 'granted';
    },

    /**
     * Replace all scheduled reminders.
     * items: [{ id, at: Date, title, body }] one-off alerts
     * daily: { hour, minute, title, body, extra? } | array of those | null (repeat every day)
     */
    async schedule(items, daily) {
      const dailies = (Array.isArray(daily) ? daily : daily ? [daily] : []).map((d, i) => ({ id: d.id || 1 + i, ...d }));
      if (isNative && P.LocalNotifications) {
        const LN = P.LocalNotifications;
        try {
          const pending = await LN.getPending();
          if (pending.notifications.length) await LN.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
          const list = items.filter((i) => i.at > new Date()).map((i) => ({
            id: i.id, title: i.title, body: i.body, schedule: { at: i.at, allowWhileIdle: true },
          }));
          for (const d of dailies) list.push({ id: d.id, title: d.title, body: d.body, extra: d.extra || null, schedule: { on: { hour: d.hour, minute: d.minute }, allowWhileIdle: true } });
          if (list.length) await LN.schedule({ notifications: list });
        } catch (e) { console.warn('schedule failed', e); }
        return;
      }
      // desktop / browser: timers while the app is running
      desktopTimers.forEach(clearTimeout);
      desktopTimers = [];
      const now = Date.now();
      const show = (title, body) => {
        if ('Notification' in root && Notification.permission === 'granted') new Notification(title, { body, icon: 'img/icon.png' });
      };
      for (const i of items) {
        const ms = i.at - now;
        if (ms > 0 && ms < 2 ** 31 - 1) desktopTimers.push(setTimeout(() => show(i.title, i.body), ms));
      }
      for (const d of dailies) {
        if (d.inApp) continue; // the app itself handles these while it runs
        const next = new Date();
        next.setHours(d.hour, d.minute, 0, 0);
        if (next <= new Date()) next.setDate(next.getDate() + 1);
        desktopTimers.push(setTimeout(() => show(d.title, d.body), next - now));
      }
    },

    /** Called with a notification's `extra` when the user taps a reminder (phones). */
    onNotificationTap(handler) {
      if (isNative && P.LocalNotifications) {
        try { P.LocalNotifications.addListener('localNotificationActionPerformed', (e) => handler((e && e.notification && e.notification.extra) || {})); } catch (_) {}
      }
    },

    /**
     * Live compass. Calls onHeading(degreesFromTrueNorth, accuracy) until the returned stop() is called.
     * Android uses the phone's rotation sensor (native); elsewhere the browser's device orientation.
     * Returns { stop, needsTap } — on iPhone the first reading needs a tap (needsTap = function to call from a tap).
     */
    compass(lat, lng, onHeading) {
      let got = false;
      const emit = (heading, accuracy) => { if (heading != null) got = true; onHeading(heading, accuracy); };
      const web = () => {
        const evt = 'ondeviceorientationabsolute' in root ? 'deviceorientationabsolute' : 'deviceorientation';
        const h = (e) => {
          let heading = null;
          if (typeof e.webkitCompassHeading === 'number') heading = e.webkitCompassHeading;
          else if (e.absolute && typeof e.alpha === 'number') heading = (360 - e.alpha) % 360;
          if (heading != null) emit(heading, typeof e.webkitCompassAccuracy === 'number' && e.webkitCompassAccuracy > 25 ? 1 : 3);
        };
        const DOE = root.DeviceOrientationEvent;
        const isIOS = platform === 'ios' || /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const res = { stop() { root.removeEventListener(evt, h); } };
        if (isIOS && DOE && typeof DOE.requestPermission === 'function') {
          res.needsTap = async () => { const r = await DOE.requestPermission(); if (r === 'granted') root.addEventListener(evt, h); return r === 'granted'; };
        } else root.addEventListener(evt, h);
        return res;
      };
      const C = P.Compass;
      if (isNative && C && platform === 'android') {
        // Native rotation sensor (true north). If it fails or stays silent, fall back to the WebView's orientation events.
        let handle = null, stopped = false, fallback = null, timer = null;
        const useWeb = () => {
          if (stopped || fallback) return;
          fallback = web();
          setTimeout(() => { if (!got && !stopped) onHeading(null, null, 'none'); }, 2500);
        };
        try {
          // The bridge's addListener returns the handle directly (not a promise) without @capacitor/core loaded.
          Promise.resolve(C.addListener('heading', (e) => { if (!stopped) emit(e.heading, e.accuracy); }))
            .then((h) => { handle = h; if (stopped && h) h.remove(); }).catch(() => {});
          Promise.resolve(C.start({ lat, lng })).catch(useWeb);
          timer = setTimeout(() => { if (!got) useWeb(); }, 2500);
        } catch (_) { useWeb(); }
        return { stop() {
          stopped = true; clearTimeout(timer);
          try { if (handle) handle.remove(); } catch (_) {}
          try { Promise.resolve(C.stop()).catch(() => {}); } catch (_) {}
          if (fallback) fallback.stop();
        } };
      }
      const res = web();
      if (!res.needsTap) setTimeout(() => { if (!got) onHeading(null, null, 'none'); }, 3000);
      return res;
    },

    // Quran recitation in the background: Android keeps a media notification + foreground service.
    async nowPlaying(info) {
      const QP = P.QuranPlayback;
      if (!isNative || !QP) return;
      try {
        if (info) await QP.update(info);
        else await QP.stop();
      } catch (e) { console.warn('background playback', e); }
    },
    onPlaybackAction(handler) {
      if (isNative && P.QuranPlayback) P.QuranPlayback.addListener('action', (e) => handler(e.action));
    },

    onBack(handler) {
      if (isNative && P.App) P.App.addListener('backButton', handler);
    },
    exit() { if (isNative && P.App) P.App.exitApp(); },
  };

  root.Platform = Platform;
})(window);
