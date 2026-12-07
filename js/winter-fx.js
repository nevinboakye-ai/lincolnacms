/* Winter Social: shared helpers for the portal and the committee HQ.
   window.WSFX: escaping, database calls with a timeout, keys kept on the phone, London times, photos made small
   before upload, sound (soft bells made in the browser, no files) and a lightweight confetti burst. */
(function () {
  'use strict';

  var FX = {};
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  FX.reduced = function () { return reduce; };

  FX.esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  };
  FX.ls = {
    get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
    del: function (k) { try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };
  FX.ss = {
    get: function (k) { try { return window.sessionStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { window.sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  };

  // A random key for this phone (stored only in this browser).
  FX.randKey = function (n) {
    var a = new Uint8Array(n || 18);
    (window.crypto || window.msCrypto).getRandomValues(a);
    var s = '';
    for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  FX.key = function (name) {
    var k = FX.ls.get(name);
    if (!k || !/^[A-Za-z0-9_-]{16,64}$/.test(k)) { k = FX.randKey(18); FX.ls.set(name, k); }
    return k;
  };

  FX.ready = function () { return typeof supabaseIsConfigured !== 'undefined' && supabaseIsConfigured && typeof supabaseClient !== 'undefined' && !!supabaseClient; };

  // A database call that gives up after 20 seconds, so nothing is ever stuck spinning.
  FX.rpc = function (fn, args, ms) {
    return new Promise(function (resolve) {
      var done = false;
      var t = window.setTimeout(function () { fin({ data: null, error: { message: 'timeout' }, network: true }); }, ms || 20000);
      function fin(v) { if (done) return; done = true; window.clearTimeout(t); resolve(v); }
      if (!FX.ready()) { fin({ data: null, error: { message: 'unconfigured' }, network: true }); return; }
      function dead(err) { return navigator.onLine === false || /fetch|network|load failed/i.test(String((err && err.message) || '')); }
      try {
        supabaseClient.rpc(fn, args || {}).then(function (r) { if (r && r.error && dead(r.error)) r.network = true; fin(r); },
          function () { fin({ data: null, error: { message: 'network' }, network: true }); });
      } catch (e) { fin({ data: null, error: { message: 'server' } }); }
    });
  };

  // ---- Time (always shown in UK time) ----
  FX.offset = 0; // server clock minus this phone's clock
  FX.now = function () { return Date.now() + FX.offset; };
  FX.syncClock = function (serverIso) { var t = Date.parse(serverIso); if (!isNaN(t)) FX.offset = t - Date.now(); };
  var fmtCache = {};
  function fmt(opts) { var k = JSON.stringify(opts); if (!fmtCache[k]) { try { fmtCache[k] = new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: 'Europe/London' }, opts)); } catch (e) { fmtCache[k] = new Intl.DateTimeFormat('en-GB', opts); } } return fmtCache[k]; }
  FX.time = function (iso) { var d = new Date(iso); return isNaN(d) ? '' : fmt({ hour: 'numeric', minute: '2-digit', hour12: true }).format(d).replace(':00', '').replace(' ', '').toLowerCase(); };
  FX.day = function (iso) { var d = new Date(iso); return isNaN(d) ? '' : fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(d); };
  FX.weekday = function (iso) { var d = new Date(iso); return isNaN(d) ? '' : fmt({ weekday: 'long' }).format(d); };
  FX.ymd = function (ms) { var p = fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms)); var o = {}; p.forEach(function (x) { o[x.type] = x.value; }); return o.year + '-' + o.month + '-' + o.day; };
  FX.ago = function (iso) {
    var s = Math.max(0, Math.round((FX.now() - Date.parse(iso)) / 1000));
    if (s < 45) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return FX.day(iso);
  };
  FX.split = function (ms) {
    ms = Math.max(0, ms);
    var s = Math.floor(ms / 1000);
    return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
  };
  FX.dur = function (ms) {
    var p = FX.split(ms);
    if (p.d) return p.d + 'd ' + p.h + 'h';
    if (p.h) return p.h + 'h ' + p.m + 'm';
    if (p.m) return p.m + 'm ' + (p.s < 10 ? '0' : '') + p.s + 's';
    return p.s + 's';
  };

  // ---- Feedback for the hands and ears ----
  FX.buzz = function (p) { try { if (navigator.vibrate) navigator.vibrate(p || 12); } catch (e) { /* ignore */ } };
  var actx = null;
  FX.soundOn = FX.ls.get('ws-sound') !== 'off';
  FX.setSound = function (on) { FX.soundOn = !!on; FX.ls.set('ws-sound', on ? 'on' : 'off'); };
  function ctx() {
    if (!FX.soundOn) return null;
    try {
      if (!actx) { var C = window.AudioContext || window.webkitAudioContext; if (!C) return null; actx = new C(); }
      if (actx.state === 'suspended') actx.resume();
      return actx;
    } catch (e) { return null; }
  }
  FX.unlockAudio = function () { ctx(); };
  function bell(c, freq, at, len, vol) {
    var o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o2.type = 'sine';
    o.frequency.value = freq; o2.frequency.value = freq * 2.76;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    var g2 = c.createGain(); g2.gain.value = 0.22;
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(c.destination);
    o.start(at); o2.start(at); o.stop(at + len + 0.05); o2.stop(at + len + 0.05);
  }
  // Little chimes: 'tap', 'ok', 'magic', 'win', 'jingle'
  FX.chime = function (kind) {
    var c = ctx(); if (!c) return;
    var t = c.currentTime + 0.02;
    var seq = {
      tap: [[1318, 0, 0.18, 0.05]],
      ok: [[1046, 0, 0.35, 0.08], [1568, 0.08, 0.45, 0.07]],
      magic: [[1046, 0, 0.6, 0.06], [1318, 0.09, 0.6, 0.06], [1568, 0.18, 0.6, 0.06], [2093, 0.27, 0.9, 0.06]],
      win: [[784, 0, 0.5, 0.08], [988, 0.12, 0.5, 0.08], [1175, 0.24, 0.5, 0.08], [1568, 0.36, 1.2, 0.09], [2093, 0.5, 1.4, 0.05]],
      jingle: [[2637, 0, 0.25, 0.035], [2793, 0.05, 0.25, 0.03], [2637, 0.11, 0.25, 0.035], [3136, 0.16, 0.3, 0.03], [2637, 0.24, 0.25, 0.03], [2793, 0.3, 0.4, 0.03]]
    }[kind] || [];
    seq.forEach(function (n) { bell(c, n[0], t + n[1], n[2], n[3]); });
  };

  // ---- Confetti (a short burst on a canvas, removed when done) ----
  FX.confetti = function (opts) {
    if (reduce) return;
    opts = opts || {};
    var cv = document.createElement('canvas');
    cv.className = 'ws-confetti';
    document.body.appendChild(cv);
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = window.innerWidth, H = window.innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    var g = cv.getContext('2d'); g.scale(dpr, dpr);
    var cols = opts.colors || ['#c1272d', '#1e7a46', '#d4a62b', '#e8c767', '#ffffff', '#ef5a5f', '#49c07a'];
    var N = opts.count || (W < 500 ? 110 : 170);
    var ox = opts.x != null ? opts.x : W / 2, oy = opts.y != null ? opts.y : H * 0.35;
    var P = [];
    for (var i = 0; i < N; i++) {
      var a = Math.random() * Math.PI * 2, sp = 4 + Math.random() * 9;
      P.push({ x: ox, y: oy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 6, w: 6 + Math.random() * 6, h: 4 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.35, c: cols[i % cols.length], star: Math.random() < 0.18 });
    }
    var start = performance.now();
    function frame(t) {
      var el = t - start;
      g.clearRect(0, 0, W, H);
      var alive = 0;
      for (var i = 0; i < P.length; i++) {
        var p = P[i];
        p.vy += 0.28; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        if (p.y < H + 20) alive++;
        g.save(); g.translate(p.x, p.y); g.rotate(p.r);
        g.globalAlpha = Math.max(0, 1 - el / 3200);
        g.fillStyle = p.c;
        if (p.star) { g.font = (p.w * 2) + 'px serif'; g.fillText('❄', -p.w, p.w); }
        else g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)) + 1);
        g.restore();
      }
      if (alive && el < 3400) requestAnimationFrame(frame); else cv.remove();
    }
    requestAnimationFrame(frame);
  };

  // ---- Toast ----
  var toastEl = null, toastT = 0;
  FX.toast = function (text, bad) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'ws-toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.textContent = text;
    toastEl.classList.toggle('is-bad', !!bad);
    toastEl.classList.add('is-on');
    window.clearTimeout(toastT);
    toastT = window.setTimeout(function () { toastEl.classList.remove('is-on'); }, 3200);
  };

  // ---- Photos: shrink on the phone (max 1600px, JPEG) before upload ----
  FX.shrinkPhoto = function (file, max) {
    max = max || 1600;
    return new Promise(function (resolve, reject) {
      if (!file) { reject(new Error('no file')); return; }
      function draw(src, w, h, done) {
        var s = Math.min(1, max / Math.max(w, h));
        var cw = Math.round(w * s), ch = Math.round(h * s);
        var c = document.createElement('canvas'); c.width = cw; c.height = ch;
        c.getContext('2d').drawImage(src, 0, 0, cw, ch);
        if (done) done();
        c.toBlob(function (b) { if (b) resolve(b); else reject(new Error('encode')); }, 'image/jpeg', 0.84);
      }
      if (window.createImageBitmap) {
        createImageBitmap(file, { imageOrientation: 'from-image' }).then(function (bm) { draw(bm, bm.width, bm.height, function () { if (bm.close) bm.close(); }); }, fallback);
      } else fallback();
      function fallback() {
        var url = URL.createObjectURL(file), img = new Image();
        img.onload = function () { draw(img, img.naturalWidth, img.naturalHeight, function () { URL.revokeObjectURL(url); }); };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('read')); };
        img.src = url;
      }
    });
  };
  FX.uuid = function () {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var a = new Uint8Array(16); crypto.getRandomValues(a); a[6] = (a[6] & 15) | 64; a[8] = (a[8] & 63) | 128;
    var h = Array.prototype.map.call(a, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  };
  FX.upload = function (bucket, prefix, blob) {
    var path = prefix + '/' + FX.uuid() + '.jpg';
    if (!FX.ready()) return Promise.resolve({ error: { message: 'unconfigured' } });
    return supabaseClient.storage.from(bucket).upload(path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' })
      .then(function (r) { return r.error ? { error: r.error } : { path: path }; }, function (e) { return { error: e || { message: 'network' } }; });
  };
  FX.publicUrl = function (bucket, path) {
    if (!FX.ready() || !path) return '';
    try { return supabaseClient.storage.from(bucket).getPublicUrl(path).data.publicUrl; } catch (e) { return ''; }
  };

  // Reveal-on-scroll for elements with .ws-rv
  var io = null;
  FX.reveal = function (root) {
    var els = (root || document).querySelectorAll('.ws-rv:not(.is-in)');
    if (!('IntersectionObserver' in window) || reduce) { Array.prototype.forEach.call(els, function (e) { e.classList.add('is-in'); }); return; }
    if (!io) io = new IntersectionObserver(function (ents) { ents.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } }); }, { rootMargin: '0px 0px -6% 0px' });
    Array.prototype.forEach.call(els, function (e) { io.observe(e); });
  };

  // Layers (sheets, overlays): lock the page behind them
  var locks = 0;
  FX.lock = function () { locks++; document.body.classList.add('is-locked'); };
  FX.unlock = function () { locks = Math.max(0, locks - 1); if (!locks) document.body.classList.remove('is-locked'); };

  FX.sheet = function (html, opts) {
    opts = opts || {};
    var host = document.getElementById('ws-layers') || document.body;
    var el = document.createElement('div');
    el.className = 'ws-layer';
    el.innerHTML = '<div class="ws-scrim"></div><div class="ws-sheet" role="dialog" aria-modal="true"' + (opts.label ? ' aria-label="' + FX.esc(opts.label) + '"' : '') + '><div class="ws-grab" aria-hidden="true"></div>' +
      '<button type="button" class="ws-icon-btn ws-sheet-x" data-close aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg></button>' + html + '</div>';
    host.appendChild(el);
    FX.lock();
    var prev = document.activeElement;
    requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add('is-open'); var f = el.querySelector('input, select, textarea, button:not([data-close])'); if (f && !opts.noFocus) { try { f.focus({ preventScroll: true }); } catch (e) { /* ignore */ } } }); });
    var closed = false;
    function close() {
      if (closed) return; closed = true;
      el.classList.remove('is-open');
      FX.unlock();
      window.setTimeout(function () { el.remove(); if (prev && prev.focus) try { prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 450);
      if (opts.onClose) opts.onClose();
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    el.addEventListener('click', function (e) { if (e.target.closest('[data-close]') || e.target.classList.contains('ws-scrim')) close(); });
    // Swipe the sheet down to close it
    var sh = el.querySelector('.ws-sheet'), y0 = null, dy = 0;
    sh.addEventListener('touchstart', function (e) { if (sh.scrollTop > 0) { y0 = null; return; } y0 = e.touches[0].clientY; dy = 0; }, { passive: true });
    sh.addEventListener('touchmove', function (e) { if (y0 == null) return; dy = e.touches[0].clientY - y0; if (dy > 0) { sh.style.transition = 'none'; sh.style.transform = 'translate3d(0,' + dy + 'px,0)'; } }, { passive: true });
    sh.addEventListener('touchend', function () { if (y0 == null) return; sh.style.transition = ''; sh.style.transform = ''; if (dy > 110) close(); y0 = null; });
    return { el: el, sheet: sh, close: close };
  };

  window.WSFX = FX;
})();
