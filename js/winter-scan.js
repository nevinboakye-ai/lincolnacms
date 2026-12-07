/* Winter Treasure Hunt: the QR scanner built into the portal, so hunters never leave the page.
   Opens the camera full screen with an animated viewfinder. When it sees a hunt strip it plays a "found it" burst,
   then hands the stop over to the hunt (the same check-in as scanning with the phone's own camera).
   Uses the browser's BarcodeDetector where there is one (Android Chrome), otherwise jsQR (loaded only when needed). */
(function () {
  'use strict';
  var WS = window.WS, FX = window.WSFX;
  if (!WS || !FX) return;
  var JSQR_SRC = 'js/vendor/jsQR-1.4.0.js';
  var jsqrLoading = null;

  function loadJsQR() {
    if (window.jsQR) return Promise.resolve();
    if (jsqrLoading) return jsqrLoading;
    jsqrLoading = new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = JSQR_SRC; s.async = true;
      s.onload = function () { res(); }; s.onerror = function () { jsqrLoading = null; rej(new Error('jsqr')); };
      document.head.appendChild(s);
    });
    return jsqrLoading;
  }

  // What a scanned code means for the hunt: { secret } for a stop, { code } for a tracked LACMS code, or null.
  function parse(text) {
    var t = String(text || '').trim(), u;
    try { u = new URL(t, location.href); } catch (e) { return null; }
    if (!/(^|\.)lincolnacms\.uk$|^localhost$|^127\.0\.0\.1$/i.test(u.hostname) && u.hostname !== location.hostname) return null;
    var cp = u.searchParams.get('cp');
    if (cp) return { secret: cp.toLowerCase().replace(/[^a-z0-9]/g, '') };
    if (/go\.html$/i.test(u.pathname) && u.searchParams.get('c')) return { code: u.searchParams.get('c').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) };
    if (/winter-social\.html$/i.test(u.pathname)) return { portal: true };
    return null;
  }
  function device() { var ua = navigator.userAgent || ''; return /iPhone|iPad|iPod/i.test(ua) ? 'ios' : /Android/i.test(ua) ? 'android' : /Mobi/i.test(ua) ? 'other' : 'desktop'; }

  // WS.scan() opens the real camera. WS.scan({ demo: true, onFound: fn }) plays the practice round: no camera,
  // a pretend strip slides into the frame, and the same "found it" moment plays.
  WS.scan = function (opts) {
    opts = opts && !opts.target ? opts : {};
    var demo = !!opts.demo;
    if (!demo && (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)) { noCamera('This browser can&rsquo;t open the camera here. Scan the strip with your phone&rsquo;s own camera app instead: it brings you straight back.'); return; }

    FX.unlockAudio();
    var el = document.createElement('div');
    el.className = 'ws-scan'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Scan the QR code');
    el.innerHTML = '<video class="ws-scan-video" playsinline muted autoplay></video>' +
      (demo ? '<div class="ws-scan-demo" aria-hidden="true"><div class="ws-demo-strip"><div class="l"><small>The LACMS Winter</small><b>Treasure Hunt</b><span>Practice</span></div><div class="q"><i></i></div></div></div>' : '') +
      '<div class="ws-scan-shade" aria-hidden="true"></div>' +
      '<div class="ws-scan-frame" aria-hidden="true"><i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i><i class="line"></i><i class="glow"></i></div>' +
      '<div class="ws-scan-top"><button type="button" class="ws-scan-x" data-x aria-label="Close the scanner">&times;</button><span>' + (demo ? 'Practice scan' : 'Scan the strip') + '</span><button type="button" class="ws-scan-torch" data-torch hidden aria-label="Torch">🔦</button></div>' +
      '<div class="ws-scan-msg" data-msg><b>' + (demo ? 'This is your camera in the real hunt' : 'Point at the QR code on the strip') + '</b><small>' + (demo ? 'Point it at the strip and it finds the code by itself' : 'Hold steady, it finds it by itself') + '</small></div>' +
      '<div class="ws-scan-found" aria-hidden="true"><div class="ring"></div><div class="ring r2"></div><div class="tick">✓</div><div class="spark">' + new Array(13).join('<i></i>') + '</div><b>Found it!</b></div>' +
      '<canvas hidden></canvas>';
    document.body.appendChild(el);
    FX.lock();
    requestAnimationFrame(function () { el.classList.add('is-open'); });

    var video = el.querySelector('video'), canvas = el.querySelector('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
    var msg = el.querySelector('[data-msg]');
    var stream = null, track = null, detector = null, stopped = false, busy = false, last = 0, torchOn = false, badUntil = 0;

    function close() {
      if (stopped) return; stopped = true;
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      el.classList.remove('is-open'); FX.unlock();
      window.setTimeout(function () { el.remove(); }, 350);
    }
    el.querySelector('[data-x]').addEventListener('click', close);
    document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); } });
    el.querySelector('[data-torch]').addEventListener('click', function () {
      if (!track) return; torchOn = !torchOn;
      track.applyConstraints({ advanced: [{ torch: torchOn }] }).catch(function () { /* ignore */ });
    });

    function say(b, s, bad) {
      msg.innerHTML = '<b>' + b + '</b>' + (s ? '<small>' + s + '</small>' : '');
      msg.classList.toggle('is-bad', !!bad);
      if (bad) { el.classList.remove('is-shake'); void el.offsetWidth; el.classList.add('is-shake'); FX.buzz([20, 40, 20]); }
    }

    var ready = ('BarcodeDetector' in window ? window.BarcodeDetector.getSupportedFormats().then(function (f) {
      if (f.indexOf('qr_code') !== -1) detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    }).catch(function () { /* fall back */ }) : Promise.resolve()).then(function () { if (!detector) return loadJsQR(); });

    if (demo) {
      window.setTimeout(function () { if (!stopped) el.classList.add('is-live', 'is-demo'); }, 350);
      window.setTimeout(function () { if (!stopped) found(null); }, 2600);
      return;
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }).then(function (s) {
      if (stopped) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = s; track = s.getVideoTracks()[0];
      video.srcObject = s;
      var p = video.play(); if (p && p.catch) p.catch(function () { /* autoplay muted is allowed */ });
      try { var caps = track.getCapabilities && track.getCapabilities(); if (caps && caps.torch) el.querySelector('[data-torch]').hidden = false; } catch (e) { /* ignore */ }
      return ready.then(function () { el.classList.add('is-live'); loop(); });
    }).catch(function (err) {
      close();
      var denied = err && /NotAllowed|Permission|Security/i.test(err.name || err.message || '');
      noCamera(denied ? 'Camera access was blocked. Allow the camera for this site in your browser settings, or scan the strip with your phone&rsquo;s camera app instead.' : 'Couldn&rsquo;t open the camera. Scan the strip with your phone&rsquo;s camera app instead: it brings you straight back here.');
    });

    function loop() {
      if (stopped) return;
      requestAnimationFrame(loop);
      var now = performance.now();
      if (busy || now - last < 140 || video.readyState < 2) return;
      last = now;
      busy = true;
      read().then(function (text) {
        busy = false;
        if (!text || stopped) return;
        handle(text);
      }, function () { busy = false; });
    }
    function read() {
      if (detector) return detector.detect(video).then(function (r) { return r && r[0] && r[0].rawValue; });
      var vw = video.videoWidth, vh = video.videoHeight; if (!vw) return Promise.resolve(null);
      // Look at the middle of the picture, scaled down: fast enough for older phones.
      var side = Math.min(vw, vh) * 0.8, sx = (vw - side) / 2, sy = (vh - side) / 2, size = 420;
      canvas.width = size; canvas.height = size;
      ctx.drawImage(video, sx, sy, side, side, 0, 0, size, size);
      var img = ctx.getImageData(0, 0, size, size);
      var code = window.jsQR && window.jsQR(img.data, size, size, { inversionAttempts: 'dontInvert' });
      return Promise.resolve(code && code.data);
    }
    function handle(text) {
      var info = parse(text), now = performance.now();
      if (!info || info.portal) {
        if (now > badUntil) { badUntil = now + 2500; say('That&rsquo;s not a hunt strip', 'Look for the LACMS Treasure Hunt strip at this stop', true); }
        return;
      }
      stopped = true; // pause scanning while we work out the stop
      if (info.secret) return found(info.secret);
      say('Checking the code&hellip;', '');
      FX.rpc('qr_resolve', { p_code: info.code, p_device: device() }).then(function (r) {
        var d = r.data, inner = d && d.ok && parse(d.url);
        if (inner && inner.secret) { found(inner.secret); return; }
        stopped = false; loop();
        badUntil = performance.now() + 2500;
        say(r.network ? 'No signal' : 'That&rsquo;s not a hunt strip', r.network ? 'Move somewhere with signal and try again' : 'Look for the LACMS Treasure Hunt strip at this stop', true);
      });
    }
    function found(secret) {
      el.classList.add('is-found');
      FX.chime('magic'); FX.buzz([15, 40, 15, 40, 60]);
      try { if (!demo) video.pause(); } catch (e) { /* ignore */ }
      window.setTimeout(function () {
        stopped = false; close();
        window.setTimeout(function () { if (demo) { if (opts.onFound) opts.onFound(); } else if (WS.hunt && WS.hunt.checkpoint) WS.hunt.checkpoint(secret); }, 250);
      }, 1350);
    }
  };

  function noCamera(text) {
    FX.sheet('<div class="ws-arrive"><div class="ws-arrive-badge" aria-hidden="true">📷</div><h2>Use your camera app</h2><p class="ws-p">' + text + '</p>' +
      '<button type="button" class="ws-btn ws-btn--gold ws-btn--block" style="margin-top:16px" data-close>Okay</button></div>', { label: 'Camera unavailable' });
  }

  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-scan]')) { e.preventDefault(); WS.scan(); }
  });
})();
