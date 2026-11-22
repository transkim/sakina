/*
 * Daily reflection card. One entry from reflections-data.js a day, painted on a canvas with
 * artwork that is made fresh from the date: 7 scenes x 6 colour palettes, so the same words
 * come back later dressed differently. Everything is drawn here, so it works offline.
 */
(function () {
  const W = 1080, H = 1350, PAD = 92;
  const DATA = window.SakinaReflections || [];

  const PALETTES = [
    { name: 'night', sky: ['#0a1330', '#1b2c57', '#3d5482'], glow: '#f5e6bb', accent: '#e4c47c', ink: '#060b1a' },
    { name: 'dusk', sky: ['#1c0f33', '#4b2452', '#b45a50'], glow: '#ffd59c', accent: '#f2c48a', ink: '#12091d' },
    { name: 'emerald', sky: ['#031c18', '#0f4a3f', '#3f8566'], glow: '#f3e5b6', accent: '#e2c27c', ink: '#021210' },
    { name: 'desert', sky: ['#26140a', '#7a4521', '#dba05c'], glow: '#fff1cc', accent: '#ffd99c', ink: '#1a0d05' },
    { name: 'rose', sky: ['#261431', '#7c4a6c', '#e6a98c'], glow: '#fff2d8', accent: '#ffd6ae', ink: '#190c1c' },
    { name: 'teal', sky: ['#03161c', '#0d3c47', '#45908d'], glow: '#ecf7e8', accent: '#dcc68c', ink: '#020d11' },
  ];

  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

  // ---------- shared drawing pieces ----------
  function sky(ctx, p, top = 0, bottom = H) {
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, p.sky[0]); g.addColorStop(0.55, p.sky[1]); g.addColorStop(1, p.sky[2]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  function glow(ctx, x, y, r, color, a = 0.55) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(color, a)); g.addColorStop(0.35, rgba(color, a * 0.35)); g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function stars(ctx, r, n, maxY, color = '#ffffff') {
    for (let i = 0; i < n; i++) {
      const x = r() * W, y = r() * maxY, s = r() < 0.08 ? 2.6 : 0.8 + r() * 1.4;
      ctx.fillStyle = rgba(color, 0.25 + r() * 0.6);
      ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fill();
      if (s > 2.4) { ctx.strokeStyle = rgba(color, 0.35); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - 9, y); ctx.lineTo(x + 9, y); ctx.moveTo(x, y - 9); ctx.lineTo(x, y + 9); ctx.stroke(); }
    }
  }
  function crescent(ctx, x, y, R, color, tilt = -0.5) {
    const c = document.createElement('canvas'); c.width = c.height = Math.ceil(R * 2 + 8);
    const g = c.getContext('2d'), m = c.width / 2;
    const grad = g.createRadialGradient(m - R * 0.3, m - R * 0.3, R * 0.1, m, m, R);
    grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, color);
    g.fillStyle = grad; g.beginPath(); g.arc(m, m, R, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.arc(m + Math.cos(tilt) * R * 0.42, m + Math.sin(tilt) * R * 0.42, R * 0.86, 0, Math.PI * 2); g.fill();
    glow(ctx, x, y, R * 4.2, color, 0.32);
    ctx.drawImage(c, x - m, y - m);
  }
  function fullMoon(ctx, x, y, R, color) {
    glow(ctx, x, y, R * 4.5, color, 0.4);
    const g = ctx.createRadialGradient(x - R * 0.3, y - R * 0.3, R * 0.1, x, y, R);
    g.addColorStop(0, '#fffdf4'); g.addColorStop(1, color);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
  }
  // A pointed (equilateral) arch, the shape of a mihrab or a mosque window.
  function archPath(ctx, xL, xR, springY, baseY) {
    const w = xR - xL;
    ctx.moveTo(xL, baseY); ctx.lineTo(xL, springY);
    ctx.arc(xR, springY, w, Math.PI, Math.PI * 4 / 3);
    ctx.arc(xL, springY, w, Math.PI * 5 / 3, Math.PI * 2);
    ctx.lineTo(xR, baseY); ctx.closePath();
  }
  function dome(ctx, cx, baseY, w, h) {
    ctx.moveTo(cx - w / 2, baseY);
    ctx.bezierCurveTo(cx - w * 0.62, baseY - h * 0.75, cx - w * 0.12, baseY - h * 0.82, cx, baseY - h);
    ctx.bezierCurveTo(cx + w * 0.12, baseY - h * 0.82, cx + w * 0.62, baseY - h * 0.75, cx + w / 2, baseY);
    ctx.closePath();
  }
  function finial(ctx, x, y, s) { ctx.fillRect(x - 1.5, y - s * 1.6, 3, s * 1.6); ctx.beginPath(); ctx.arc(x, y - s * 1.8, s * 0.35, 0, Math.PI * 2); ctx.fill(); }
  function mosque(ctx, r, baseY, scale, color) {
    ctx.fillStyle = color;
    const cx = W * (0.55 + r() * 0.25);
    const dw = 260 * scale, dh = 210 * scale;
    ctx.fillRect(cx - dw * 0.75, baseY - 120 * scale, dw * 1.5, 120 * scale + 400);
    ctx.beginPath(); dome(ctx, cx, baseY - 118 * scale, dw, dh); ctx.fill();
    finial(ctx, cx, baseY - 118 * scale - dh, 14 * scale);
    for (const side of [-1, 1]) {
      const sx = cx + side * dw * 0.95;
      ctx.fillRect(sx - 60 * scale, baseY - 80 * scale, 120 * scale, 480);
      ctx.beginPath(); dome(ctx, sx, baseY - 78 * scale, 110 * scale, 90 * scale); ctx.fill();
      const mx = cx + side * dw * 1.45, mh = 430 * scale, mw = 26 * scale;
      ctx.fillRect(mx - mw / 2, baseY - mh, mw, mh + 400);
      ctx.fillRect(mx - mw * 0.85, baseY - mh * 0.72, mw * 1.7, 10 * scale);
      ctx.fillRect(mx - mw * 0.75, baseY - mh * 0.98, mw * 1.5, 8 * scale);
      ctx.beginPath(); ctx.moveTo(mx - mw * 0.6, baseY - mh); ctx.lineTo(mx, baseY - mh - 60 * scale); ctx.lineTo(mx + mw * 0.6, baseY - mh); ctx.fill();
      finial(ctx, mx, baseY - mh - 58 * scale, 9 * scale);
    }
    ctx.fillRect(0, baseY, W, H - baseY);
  }
  function eightStar(ctx, x, y, R) {
    for (let k = 0; k < 2; k++) {
      ctx.beginPath();
      for (let i = 0; i < 4; i++) { const a = k * Math.PI / 4 + i * Math.PI / 2 + Math.PI / 4; const px = x + Math.cos(a) * R, py = y + Math.sin(a) * R; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
      ctx.closePath(); ctx.stroke();
    }
  }

  // ---------- scenes ----------
  const SCENES = [
    function crescentCity(ctx, p, r) {
      sky(ctx, p); stars(ctx, r, 170, H * 0.55);
      crescent(ctx, W * (0.62 + r() * 0.2), 210 + r() * 70, 78, p.glow, -0.6 - r() * 0.5);
      const g = ctx.createLinearGradient(0, H * 0.45, 0, H * 0.7); g.addColorStop(0, rgba(p.glow, 0)); g.addColorStop(1, rgba(p.glow, 0.14));
      ctx.fillStyle = g; ctx.fillRect(0, H * 0.45, W, H * 0.25);
      mosque(ctx, r, H * 0.6, 1, rgba(p.ink, 0.92));
    },
    function dunes(ctx, p, r) {
      sky(ctx, p); stars(ctx, r, 60, H * 0.3);
      const sx = W * (0.25 + r() * 0.5), sy = H * 0.25;
      fullMoon(ctx, sx, sy, 92, p.glow);
      for (let i = 0; i < 5; i++) {
        const base = H * (0.3 + i * 0.1), amp = 40 + r() * 50, ph = r() * 6;
        const g = ctx.createLinearGradient(0, base - amp, 0, base + 220);
        g.addColorStop(0, rgba(i % 2 ? p.sky[2] : p.accent, 0.34 - i * 0.03)); g.addColorStop(1, p.ink);
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, H);
        for (let x = 0; x <= W; x += 20) ctx.lineTo(x, base + Math.sin(x / (260 + i * 60) + ph) * amp + Math.sin(x / 90 + ph * 2) * 6);
        ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
        ctx.fillStyle = rgba(p.ink, 0.35 + i * 0.12); ctx.fill();
        ctx.strokeStyle = rgba(p.glow, 0.16 - i * 0.025); ctx.lineWidth = 2; ctx.stroke();
      }
    },
    function mihrab(ctx, p, r) {
      sky(ctx, p); stars(ctx, r, 90, H * 0.5);
      const xL = 250, xR = W - 250, spring = 470;
      glow(ctx, W / 2, 400, 520, p.glow, 0.5);
      crescent(ctx, W / 2 + 40, 300, 54, p.glow, -0.9);
      // wall with a pointed arch cut out of it
      ctx.fillStyle = p.ink; ctx.beginPath(); ctx.rect(0, 0, W, H); archPath(ctx, xL, xR, spring, H); ctx.fill('evenodd');
      ctx.strokeStyle = rgba(p.accent, 0.55); ctx.lineWidth = 4; ctx.beginPath(); archPath(ctx, xL - 26, xR + 26, spring, H); ctx.stroke();
      ctx.strokeStyle = rgba(p.accent, 0.25); ctx.lineWidth = 2; ctx.beginPath(); archPath(ctx, xL - 44, xR + 44, spring, H); ctx.stroke();
      ctx.strokeStyle = rgba(p.accent, 0.12); ctx.lineWidth = 2;
      for (let y = 60; y < H; y += 120) for (let x = (y / 120) % 2 ? 60 : 0; x < W; x += 120) if (x < xL - 90 || x > xR + 90 || y > H) eightStar(ctx, x, y, 30);
      // light spilling on the floor
      const fl = ctx.createRadialGradient(W / 2, H * 0.9, 0, W / 2, H * 0.9, 520); fl.addColorStop(0, rgba(p.glow, 0.18)); fl.addColorStop(1, rgba(p.glow, 0));
      ctx.fillStyle = fl; ctx.fillRect(0, H * 0.6, W, H * 0.4);
    },
    function lattice(ctx, p, r) {
      sky(ctx, p);
      const cx = W * (0.3 + r() * 0.4), cy = 300;
      glow(ctx, cx, cy, 700, p.glow, 0.35);
      const step = 135, R = step * 0.5;
      ctx.lineWidth = 2;
      for (let y = -step; y < H + step; y += step) for (let x = -step; x < W + step; x += step) {
        const d = Math.hypot(x - cx, y - cy), a = Math.max(0, 0.34 - d / 2600);
        ctx.strokeStyle = rgba(p.accent, a); eightStar(ctx, x, y, R);
        ctx.beginPath(); ctx.arc(x, y, R * 0.42, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x + R, y); ctx.lineTo(x + step - R, y); ctx.moveTo(x, y + R); ctx.lineTo(x, y + step - R); ctx.stroke();
      }
      // central rosette
      ctx.strokeStyle = rgba(p.glow, 0.55); ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) { ctx.save(); ctx.translate(cx, cy); ctx.rotate(i * Math.PI / 12); eightStar(ctx, 0, 0, 125 - i * 28); ctx.restore(); }
      ctx.beginPath(); ctx.arc(cx, cy, 152, 0, Math.PI * 2); ctx.stroke();
    },
    function moonlitSea(ctx, p, r) {
      const horizon = H * 0.4;
      sky(ctx, p, 0, horizon); stars(ctx, r, 130, horizon - 60);
      const mx = W * (0.3 + r() * 0.4), my = horizon - 170 - r() * 60;
      fullMoon(ctx, mx, my, 74, p.glow);
      const sea = ctx.createLinearGradient(0, horizon, 0, H); sea.addColorStop(0, p.sky[1]); sea.addColorStop(1, p.ink);
      ctx.fillStyle = sea; ctx.fillRect(0, horizon, W, H - horizon);
      for (let i = 0; i < 70; i++) {
        const t = i / 70, y = horizon + 6 + t * t * (H - horizon), w = (30 + r() * 140) * (0.5 + t * 1.6);
        ctx.fillStyle = rgba(p.glow, (0.55 - t * 0.45) * (0.4 + r() * 0.6));
        ctx.fillRect(mx - w / 2 + (r() - 0.5) * 60 * (0.3 + t), y, w, 2 + t * 5);
      }
      ctx.fillStyle = rgba(p.glow, 0.25); ctx.fillRect(0, horizon, W, 2);
    },
    function mountains(ctx, p, r) {
      sky(ctx, p); stars(ctx, r, 110, H * 0.4);
      crescent(ctx, W * (0.2 + r() * 0.6), 220, 60, p.glow, -0.3 - r());
      for (let i = 0; i < 5; i++) {
        const base = H * (0.3 + i * 0.08);
        ctx.fillStyle = i === 4 ? p.ink : rgba(p.ink, 0.28 + i * 0.16);
        ctx.beginPath(); ctx.moveTo(0, H);
        let y = base - r() * 80;
        for (let x = 0; x <= W + 40; x += 40) { y += (r() - 0.5) * 70; y = Math.min(base + 60, Math.max(base - 170 + i * 15, y)); ctx.lineTo(x, y); }
        ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
        const mist = ctx.createLinearGradient(0, base - 40, 0, base + 120); mist.addColorStop(0, rgba(p.glow, 0)); mist.addColorStop(0.5, rgba(p.glow, 0.06)); mist.addColorStop(1, rgba(p.glow, 0));
        ctx.fillStyle = mist; ctx.fillRect(0, base - 40, W, 160);
      }
    },
    function lanterns(ctx, p, r) {
      sky(ctx, p);
      for (let i = 0; i < 26; i++) { const x = r() * W, y = r() * H * 0.7, s = 20 + r() * 70; glow(ctx, x, y, s, p.glow, 0.08 + r() * 0.12); }
      const n = 3 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) {
        const x = W * (0.12 + (i + 0.5) / n * 0.8) + (r() - 0.5) * 60, s = 0.7 + r() * 0.55, top = 0, y = 180 + r() * 220;
        ctx.strokeStyle = rgba(p.accent, 0.6); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, y - 70 * s); ctx.stroke();
        glow(ctx, x, y + 10 * s, 260 * s, p.glow, 0.42);
        ctx.fillStyle = p.ink;
        ctx.beginPath(); ctx.moveTo(x - 46 * s, y - 40 * s); ctx.lineTo(x, y - 80 * s); ctx.lineTo(x + 46 * s, y - 40 * s); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.arc(x, y - 84 * s, 9 * s, 0, Math.PI * 2); ctx.fill();
        const body = ctx.createLinearGradient(x - 40 * s, 0, x + 40 * s, 0); body.addColorStop(0, rgba(p.accent, 0.75)); body.addColorStop(0.5, '#fff7df'); body.addColorStop(1, rgba(p.accent, 0.75));
        ctx.fillStyle = body; ctx.beginPath(); ctx.moveTo(x - 38 * s, y - 40 * s); ctx.lineTo(x + 38 * s, y - 40 * s); ctx.lineTo(x + 30 * s, y + 60 * s); ctx.lineTo(x - 30 * s, y + 60 * s); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = p.ink; ctx.lineWidth = 5 * s; ctx.beginPath(); ctx.moveTo(x, y - 40 * s); ctx.lineTo(x, y + 60 * s); ctx.stroke();
        ctx.beginPath(); archPath(ctx, x - 18 * s, x + 18 * s, y - 6 * s, y + 44 * s); ctx.lineWidth = 3 * s; ctx.stroke();
        ctx.fillStyle = p.ink; ctx.beginPath(); ctx.moveTo(x - 34 * s, y + 60 * s); ctx.lineTo(x + 34 * s, y + 60 * s); ctx.lineTo(x, y + 100 * s); ctx.closePath(); ctx.fill();
      }
      const fl = ctx.createLinearGradient(0, H * 0.55, 0, H); fl.addColorStop(0, rgba(p.ink, 0)); fl.addColorStop(1, p.ink);
      ctx.fillStyle = fl; ctx.fillRect(0, H * 0.55, W, H * 0.45);
    },
  ];

  // ---------- text ----------
  function spaced(ctx, text, x, y, spacing) {
    let cx = x;
    for (const ch of text) { ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + spacing; }
    return cx - x - spacing;
  }
  function spacedWidth(ctx, text, spacing) { let w = 0; for (const ch of text) w += ctx.measureText(ch).width + spacing; return w - spacing; }
  function wrap(ctx, text, maxW, measure = (t) => ctx.measureText(t).width) {
    const words = text.split(/\s+/).filter(Boolean), lines = [];
    let line = '';
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (line && measure(t) > maxW) { lines.push(line); line = w; } else line = t;
    }
    if (line) lines.push(line);
    return lines;
  }

  function dayNumber(date) { return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 864e5); }
  function pick(date) {
    const n = dayNumber(date);
    return { n, entry: DATA[((n % DATA.length) + DATA.length) % DATA.length], scene: ((n % 7) + 7) % 7, palette: ((n % 6) + 6) % 6 };
  }

  async function arabicFor(entry) {
    if (entry.ar) return entry.ar;
    if (entry.q && window.SakinaQuran && window.SakinaQuran.get) {
      const [s, a] = entry.q.split(':').map(Number);
      try { const d = await window.SakinaQuran.get(s); return (d.ar && d.ar[a - 1]) || ''; } catch (_) { return ''; }
    }
    return '';
  }

  let fontsReady = null;
  function loadFonts() {
    if (!fontsReady) {
      fontsReady = document.fonts && document.fonts.load
        ? Promise.all(['700 80px "Playfair Display"', 'italic 500 40px "Cormorant Garamond"', '700 60px Amiri', '60px "Amiri Quran"', '600 26px Poppins', '500 24px Poppins']
          .map((f) => document.fonts.load(f, f.includes('Amiri') ? 'بسم' : 'Aa').catch(() => null)))
        : Promise.resolve();
    }
    return fontsReady;
  }

  async function render(canvas, date, opts = {}) {
    const { n, entry, scene, palette } = pick(date);
    if (!entry) return null;
    const [ar] = await Promise.all([arabicFor(entry), loadFonts()]);
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const p = PALETTES[palette], r = rng(n * 2654435761);

    const maxW = W - PAD * 2;
    const quranic = !!entry.q || /^Quran/.test(entry.src);
    const arFont = quranic ? '"Amiri Quran", Amiri, serif' : 'Amiri, serif';
    const arWeight = quranic ? '400' : '700';

    // Lay out from the bottom up, shrinking everything a little until it fits under the artwork.
    let L;
    for (let s = 1; s >= 0.55; s -= 0.05) {
      L = { s };
      ctx.font = `600 ${Math.round(26 * s)}px Poppins`;
      L.kick = wrap(ctx, entry.k.toUpperCase(), maxW, (t) => spacedWidth(ctx, t, 6 * s));
      let hs = 88 * s;
      for (;;) { ctx.font = `700 ${Math.round(hs)}px "Playfair Display", Georgia, serif`; L.head = wrap(ctx, entry.h, maxW); if (L.head.length <= 3 || hs < 50 * s) break; hs -= 4; }
      L.hs = Math.round(hs);
      L.as = Math.round((ar.length > 140 ? 46 : ar.length > 80 ? 52 : 60) * s);
      ctx.font = `${arWeight} ${L.as}px ${arFont}`; ctx.direction = 'rtl';
      L.ar = ar ? wrap(ctx, ar, maxW) : []; ctx.direction = 'ltr';
      L.es = Math.round((entry.en.length > 170 ? 36 : 42) * s);
      ctx.font = `italic 500 ${L.es}px "Cormorant Garamond", Georgia, serif`;
      L.en = wrap(ctx, entry.en, maxW);
      L.kLH = 40 * s; L.hLH = L.hs * 1.14; L.aLH = L.as * (quranic ? 1.95 : 1.75); L.eLH = L.es * 1.3;
      L.height = L.kick.length * L.kLH + 30 * s + L.head.length * L.hLH + 34 * s + L.ar.length * L.aLH + 16 * s + L.en.length * L.eLH + 34 * s + 30 * s;
      if (L.height <= H - 170 - (s > 0.82 ? 560 : 330)) break; // long ones rise into the artwork rather than turning tiny
    }
    const s = L.s;
    let y = H - 170 - L.height;

    ctx.save(); SCENES[scene](ctx, p, r); ctx.restore();
    // darken behind the words (from just above where they start) so they always read clearly
    const top = Math.max(0, y - 260), shade = ctx.createLinearGradient(0, top, 0, H);
    const k = (y + 40 - top) / (H - top);
    shade.addColorStop(0, rgba(p.ink, 0)); shade.addColorStop(k, rgba(p.ink, 0.74)); shade.addColorStop(1, rgba(p.ink, 0.94));
    ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H);
    const side = ctx.createLinearGradient(0, 0, W, 0);
    side.addColorStop(0, rgba(p.ink, 0.35)); side.addColorStop(0.6, rgba(p.ink, 0));
    ctx.fillStyle = side; ctx.fillRect(0, 0, W, H);

    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 14;
    ctx.fillStyle = p.accent; ctx.font = `600 ${Math.round(26 * s)}px Poppins`;
    for (const t of L.kick) { y += L.kLH; spaced(ctx, t, PAD, y - 10 * s, 6 * s); }
    ctx.shadowBlur = 0; ctx.fillRect(PAD, y + 8 * s, 64, 3); ctx.shadowBlur = 14;
    y += 30 * s;
    ctx.fillStyle = '#fbf7ee'; ctx.font = `700 ${L.hs}px "Playfair Display", Georgia, serif`;
    for (const t of L.head) { y += L.hLH; ctx.fillText(t, PAD, y - L.hs * 0.14); }
    y += 34 * s;
    ctx.fillStyle = '#ffffff'; ctx.font = `${arWeight} ${L.as}px ${arFont}`; ctx.direction = 'rtl'; ctx.textAlign = 'left';
    // one line sits on the left with the rest of the text; several lines are set from the right, as Arabic is read
    const multi = L.ar.length > 1; if (multi) ctx.textAlign = 'right';
    for (const t of L.ar) { y += L.aLH; ctx.fillText(t, multi ? W - PAD : PAD, y - L.aLH * 0.3); }
    ctx.textAlign = 'left';
    ctx.direction = 'ltr';
    y += 16 * s;
    ctx.fillStyle = 'rgba(244,237,221,.92)'; ctx.font = `italic 500 ${L.es}px "Cormorant Garamond", Georgia, serif`;
    for (const t of L.en) { y += L.eLH; ctx.fillText(t, PAD, y - L.es * 0.25); }
    y += 34 * s + 30 * s;
    ctx.fillStyle = rgba(p.accent, 0.9); ctx.font = `500 ${Math.round(22 * s)}px Poppins`;
    spaced(ctx, entry.src.toUpperCase(), PAD, y - 6, 3.5 * s);

    // date at the top, brand at the bottom
    ctx.shadowBlur = 10;
    ctx.fillStyle = 'rgba(255,255,255,.78)'; ctx.font = '500 22px Poppins';
    spaced(ctx, (opts.dateLabel || date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })).toUpperCase(), PAD, 110, 4);
    ctx.shadowBlur = 0;
    ctx.fillStyle = rgba(p.accent, 0.8); ctx.fillRect(PAD, H - 104, 40, 3);
    ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.font = '600 24px Poppins';
    spaced(ctx, 'SAKINA', PAD + 56, H - 94, 8);
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.font = '500 20px Poppins'; ctx.textAlign = 'right';
    ctx.fillText('transkim.github.io/sakina', W - PAD, H - 95);
    ctx.textAlign = 'left';
    return { entry, ar, n, scene: SCENES[scene].name, palette: p.name };
  }

  window.SakinaReflection = { render, pick, arabicFor, count: DATA.length };
})();
