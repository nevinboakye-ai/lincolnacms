/* Winter Social: the clue scroll.
   A wax seal to break, a parchment that unrolls, and Santa reading it aloud with each line lighting up as he reads.
   The recorded voice files are encrypted (the website's code is public); the key only arrives with the clue itself,
   once a hunter has reached that stop. If the recording can't play, the phone's own voice reads it instead.
   window.WSScroll.open({ kicker, title, clue, audio: { file, key }, sign, onClose }) */
(function () {
  'use strict';
  var FX = window.WSFX;
  var SILENT = 'data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYwLjE2LjEwMAAAAAAAAAAAAAAA//NwwAAAAAAAAAAAAEluZm8AAAAPAAAABgAAAykAWlpaWlpaWlpaWlpaWlpaWnt7e3t7e3t7e3t7e3t7e3t7nJycnJycnJycnJycnJycnL29vb29vb29vb29vb29vb293t7e3t7e3t7e3t7e3t7e3t7/////////////////////AAAAAExhdmM2MC4zMQAAAAAAAAAAAAAAACQCowAAAAAAAAMpso+sIAAAAAAAAAAAAAAAAAD/80DEAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQsRbAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQMSkAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NCxKMAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NAxKQAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80LEowAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=';
  var ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  var cache = {};

  function b64u(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s), a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return a;
  }
  // Fetch + decrypt one recording -> { url, lines: [[start, end], ...], dur }
  // Bump VOICE_V whenever the recordings are re-made, so phones don't keep playing a cached old file.
  var VOICE_V = '5';
  function loadVoice(audio) {
    if (!audio || !audio.file || !audio.key || !window.crypto || !crypto.subtle) return Promise.reject(new Error('no voice'));
    var ck = audio.file + '#' + audio.key;
    if (cache[ck]) return cache[ck];
    cache[ck] = fetch(audio.file + (audio.file.indexOf('?') < 0 ? '?v=' + VOICE_V : ''), { cache: 'force-cache' }).then(function (r) { if (!r.ok) throw new Error('fetch'); return r.arrayBuffer(); })
      .then(function (buf) {
        var bytes = new Uint8Array(buf);
        return crypto.subtle.importKey('raw', b64u(audio.key), { name: 'AES-GCM' }, false, ['decrypt']).then(function (k) {
          return crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, k, bytes.slice(12));
        });
      })
      .then(function (plain) {
        var p = new Uint8Array(plain), dv = new DataView(plain);
        var n = dv.getUint32(0);
        var meta = JSON.parse(new TextDecoder().decode(p.slice(4, 4 + n)));
        var blob = new Blob([p.slice(4 + n)], { type: 'audio/mpeg' });
        return { url: URL.createObjectURL(blob), lines: meta.lines || [], dur: meta.dur || 0 };
      });
    cache[ck].catch(function () { delete cache[ck]; });
    return cache[ck];
  }

  function verseHtml(clue) {
    var idx = 0;
    var stanzas = String(clue || '').replace(/\r/g, '').split(/\n\s*\n/);
    return stanzas.map(function (st) {
      var lines = st.split('\n').filter(function (l) { return l.trim(); });
      return '<p class="st">' + lines.map(function (l) { return '<span class="ln" data-ln="' + (idx++) + '">' + FX.esc(l) + '</span>'; }).join('') + '</p>';
    }).join('');
  }

  var SEAL = '<svg viewBox="0 0 100 100" aria-hidden="true"><defs><radialGradient id="wsSealG" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#e2474d"/><stop offset=".55" stop-color="#a8141b"/><stop offset="1" stop-color="#5e0a0e"/></radialGradient></defs>' +
    '<path d="M50 4c6 0 8 5 13 6s10-3 14 1 0 9 3 13 9 4 10 10-4 8-4 13 6 8 4 13-8 5-10 9 0 10-5 13-9-1-13 1-6 8-12 8-8-5-13-6-10 3-14-1 0-9-3-13-9-4-10-10 4-8 4-13-6-8-4-13 8-5 10-9 0-10 5-13 9 1 13-1 6-8 12-8z" fill="url(#wsSealG)"/>' +
    '<circle cx="50" cy="50" r="27" fill="none" stroke="rgba(255,210,200,.35)" stroke-width="2"/>' +
    '<text x="50" y="60" text-anchor="middle" font-family="Kaushan Script, cursive" font-size="28" fill="rgba(255,225,215,.85)">L</text></svg>';
  var FLOUR = '<svg class="flour" viewBox="0 0 120 14" aria-hidden="true"><path d="M2 7h44M74 7h44" stroke="currentColor" stroke-width="1"/><path d="M60 1l5 6-5 6-5-6z" fill="currentColor"/><circle cx="50" cy="7" r="1.6" fill="currentColor"/><circle cx="70" cy="7" r="1.6" fill="currentColor"/></svg>';

  function pickVoice() {
    if (!('speechSynthesis' in window)) return null;
    var vs = speechSynthesis.getVoices() || [];
    var want = [/Daniel/i, /Google UK English Male/i, /Arthur/i, /Male.*(GB|UK)/i, /en-GB/i, /Alex/i, /Fred/i, /en-US/i];
    for (var i = 0; i < want.length; i++) {
      for (var j = 0; j < vs.length; j++) if (want[i].test(vs[j].name + ' ' + vs[j].lang) && /^en/i.test(vs[j].lang)) return vs[j];
    }
    return vs.filter(function (v) { return /^en/i.test(v.lang); })[0] || null;
  }

  function open(o) {
    o = o || {};
    var host = document.getElementById('ws-layers') || document.body;
    var el = document.createElement('div');
    el.className = 'ws-scroll-layer';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', o.title || 'Scroll');
    el.innerHTML = '<div class="ws-scrim"></div>' +
      '<div class="ws-scroll-stage">' +
        '<div class="ws-seal-wrap">' +
          '<h2>' + FX.esc(o.sealTitle || 'A scroll for you') + '</h2><p>' + FX.esc(o.sealText || 'Tap the seal to open it') + '</p>' +
          '<div class="ws-rolled"><span class="paper"></span><span class="rod l"></span><span class="rod r"></span>' +
            '<span class="ws-seal-pulse"></span><button type="button" class="ws-seal" aria-label="Break the seal and open the scroll">' + SEAL + '</button></div>' +
          '<button type="button" class="ws-linkbtn" data-x>Not now</button>' +
        '</div>' +
        '<div class="ws-scroll" aria-live="off">' +
          '<div class="rod rod--t" aria-hidden="true"></div>' +
          '<div class="ws-paper" tabindex="0">' +
            '<div class="ws-paper-head"><small>' + FX.esc(o.kicker || '') + '</small><h2>' + FX.esc(o.title || '') + '</h2>' + FLOUR + '</div>' +
            '<div class="ws-verse">' + verseHtml(o.clue) + '</div>' +
            (o.sign === false ? '' : '<div class="ws-paper-sign">~ Santa</div>') +
          '</div>' +
          '<div class="rod rod--b" aria-hidden="true"></div>' +
        '</div>' +
        '<div class="ws-scroll-controls">' +
          '<button type="button" class="ws-btn ws-btn--gold ws-btn--sm ws-santa-btn" data-play><span class="eq" aria-hidden="true"><i></i><i></i><i></i></span><span data-play-label>Hear Santa</span></button>' +
          '<button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" data-x>' + FX.esc(o.closeLabel || 'Close scroll') + '</button>' +
        '</div>' +
      '</div>';
    host.appendChild(el);
    FX.lock();

    var seal = el.querySelector('.ws-seal'), wrap = el.querySelector('.ws-seal-wrap'), scroll = el.querySelector('.ws-scroll');
    var paper = el.querySelector('.ws-paper'), sign = el.querySelector('.ws-paper-sign'), ctrls = el.querySelector('.ws-scroll-controls');
    var playBtn = el.querySelector('[data-play]'), playLbl = el.querySelector('[data-play-label]');
    var lines = Array.prototype.slice.call(el.querySelectorAll('.ln'));
    var audio = new Audio(); audio.preload = 'auto'; audio.setAttribute('playsinline', '');
    var voice = null, voiceP = loadVoice(o.audio).then(function (v) { voice = v; return v; }, function () { return null; });
    var mode = 'none', raf = 0, closed = false, speaking = false, shownAll = false;

    requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add('is-open'); try { seal.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }); });
    FX.chime('jingle');

    function showLine(i, reading) {
      var ln = lines[i]; if (!ln) return;
      ln.classList.add('is-in');
      lines.forEach(function (x, j) { x.classList.toggle('is-reading', reading && j === i); });
      if (reading) {
        var top = ln.offsetTop - paper.clientHeight * 0.4;
        if (Math.abs(paper.scrollTop - top) > 20) paper.scrollTo({ top: Math.max(0, top), behavior: FX.reduced() ? 'auto' : 'smooth' });
      }
    }
    function showAll() { shownAll = true; lines.forEach(function (l) { l.classList.add('is-in'); }); if (sign) sign.classList.add('is-in'); }
    function stagger() {
      lines.forEach(function (l, i) { window.setTimeout(function () { if (!closed) l.classList.add('is-in'); }, FX.reduced() ? 0 : 250 + i * 260); });
      window.setTimeout(function () { if (sign && !closed) sign.classList.add('is-in'); }, FX.reduced() ? 0 : 400 + lines.length * 260);
    }
    function setPlaying(on) { playBtn.classList.toggle('is-playing', on); playLbl.textContent = on ? 'Pause' : (mode === 'none' ? 'Hear Santa' : 'Hear it again'); }

    function tick() {
      if (mode !== 'audio' || audio.paused) return;
      var t = audio.currentTime, cur = -1;
      for (var i = 0; i < voice.lines.length; i++) { if (t >= voice.lines[i][0] - 0.05) cur = i; }
      if (cur >= 0) { for (var k = 0; k <= cur; k++) lines[k] && lines[k].classList.add('is-in'); showLine(cur, t <= (voice.lines[cur][1] + 0.25)); }
      raf = requestAnimationFrame(tick);
    }
    audio.addEventListener('ended', function () { if (mode !== 'audio') return; cancelAnimationFrame(raf); lines.forEach(function (x) { x.classList.remove('is-reading'); }); showAll(); setPlaying(false); });
    audio.addEventListener('pause', function () { if (mode !== 'audio') return; cancelAnimationFrame(raf); setPlaying(false); });
    audio.addEventListener('play', function () { if (mode !== 'audio') return; setPlaying(true); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); });

    function speak() {
      if (!('speechSynthesis' in window)) { showAll(); return false; }
      try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
      mode = 'speech'; speaking = true; setPlaying(true);
      var v = pickVoice(), i = 0;
      function next() {
        if (closed || !speaking) return;
        if (i >= lines.length) { speaking = false; setPlaying(false); lines.forEach(function (x) { x.classList.remove('is-reading'); }); showAll(); return; }
        var text = lines[i].textContent.replace(/Ho ho ho/gi, 'Ho, ho, ho').replace(/Ho ho/gi, 'Ho, ho');
        var u = new SpeechSynthesisUtterance(text);
        if (v) u.voice = v;
        u.lang = (v && v.lang) || 'en-GB'; u.pitch = 0.55; u.rate = 0.86; u.volume = 1;
        var me = i;
        u.onstart = function () { showLine(me, true); };
        u.onend = function () { i++; window.setTimeout(next, 120); };
        u.onerror = function () { i++; next(); };
        speechSynthesis.speak(u);
      }
      next();
      return true;
    }
    function stopAll() {
      speaking = false;
      try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) { /* ignore */ }
      try { audio.pause(); } catch (e) { /* ignore */ }
      setPlaying(false);
    }
    function play(fromGesture) {
      if (voice) {
        mode = 'audio';
        if (audio.src !== voice.url) audio.src = voice.url;
        try { audio.currentTime = 0; } catch (e) { /* ignore */ }
        var p = audio.play();
        if (p && p.catch) p.catch(function () { setPlaying(false); showAll(); });
        return;
      }
      if (fromGesture) speak(); else showAll();
    }

    function openSeal() {
      if (seal.classList.contains('is-breaking')) return;
      FX.buzz([10, 40, 18]);
      FX.chime('magic');
      // Unlock audio on iPhone inside the tap, before the real file is ready.
      try { audio.src = SILENT; var pp = audio.play(); if (pp && pp.catch) pp.catch(function () {}); } catch (e) { /* ignore */ }
      seal.classList.add('is-breaking');
      window.setTimeout(function () {
        wrap.style.display = 'none';
        scroll.classList.add('is-shown');
        var h = paper.offsetHeight;
        scroll.style.setProperty('--paper-h', (h - 6) + 'px');
        void scroll.offsetHeight;
        requestAnimationFrame(function () {
          scroll.classList.add('is-unrolled');
          ctrls.classList.add('is-shown');
          try { paper.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        });
        window.setTimeout(function () {
          if (closed) return;
          if (!FX.soundOn) { stagger(); return; }
          // Give the recording a moment to finish decrypting; otherwise use the phone's voice.
          Promise.race([voiceP, new Promise(function (r) { window.setTimeout(function () { r(null); }, 1800); })]).then(function (v) {
            if (closed) return;
            if (v) play(false);
            else if (!speak()) stagger();
          });
        }, FX.reduced() ? 50 : 1250);
      }, FX.reduced() ? 0 : 480);
    }
    seal.addEventListener('click', openSeal);
    playBtn.addEventListener('click', function () {
      FX.unlockAudio();
      if (playBtn.classList.contains('is-playing')) { stopAll(); return; }
      lines.forEach(function (l) { l.classList.add('is-in'); });
      if (voice) play(true); else voiceP.then(function (v) { if (v) play(true); else speak(); });
    });
    function close() {
      if (closed) return; closed = true;
      stopAll(); cancelAnimationFrame(raf);
      el.classList.remove('is-open');
      el.style.transition = 'opacity .35s'; el.style.opacity = '0';
      FX.unlock();
      document.removeEventListener('keydown', onKey);
      window.setTimeout(function () { el.remove(); }, 380);
      if (o.onClose) o.onClose(shownAll);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    Array.prototype.forEach.call(el.querySelectorAll('[data-x]'), function (b) { b.addEventListener('click', close); });
    if (o.autoOpen) window.setTimeout(openSeal, 650);
    return { close: close };
  }

  window.WSScroll = { open: open, preload: function (a) { loadVoice(a).catch(function () {}); }, roman: function (n) { return ROMAN[n] || String(n); } };
})();
