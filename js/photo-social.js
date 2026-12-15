// Likes and comments on Gallery and event-album photos (migration 152).
//
// One shared piece used by gallery.html (the slideshow) and event-album.html (the full-screen
// viewer and the album grid). A photo is { kind: 'gallery' | 'event', id: <uuid> }; an event photo
// that also shows in the Gallery slideshow has the same likes and comments in both places.
//
//   LACMSPhotoSocial.loadCounts(photos)   one request for every photo's like / comment count
//   LACMSPhotoSocial.counts(photo)        { likes, comments, liked } from that cache
//   LACMSPhotoSocial.onChange(fn)         fn(key) whenever a photo's counts change (grid badges)
//   LACMSPhotoSocial.createPanel(opts)    the like / comment bar plus the comments thread
//
// Everyone sees the counts. Only signed-in LACMS members see names and comments, and only they
// can like, comment, edit or delete their own comments, and report other people's. Moderators
// (president, Executive Committee, Gallery / Events in Hub Access) can hide, restore and delete
// any comment. Every rule is enforced in the database; this file only shows the controls.
//
// If migration 152 hasn't been run yet, every piece quietly stays hidden.
(function () {
  'use strict';

  var MAX = 500;            // longest comment, same as the database
  var POLL_MS = 30000;      // refresh an open thread this often while the tab is visible
  var hasClient = typeof supabaseClient !== 'undefined' && !!supabaseClient;

  // ---------------------------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------------------------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function svg(p, sw) {
    return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 1.9) +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
  }
  var HEART = '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>';
  var IC = {
    heart: svg(HEART),
    chat: svg('<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.9-.9L3 20.5l1.6-4.4A8 8 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z"/>'),
    send: svg('<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>'),
    close: svg('<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>', 2),
    back: svg('<polyline points="15 18 9 12 15 6"/>', 2),
    more: svg('<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>', 2.2),
    lock: svg('<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'),
    flag: svg('<path d="M4 22V4"/><path d="M4 4h12l-2 4 2 4H4"/>'),
    eyeoff: svg('<path d="M17.9 17.9A10 10 0 0 1 12 20C5 20 1 12 1 12a18 18 0 0 1 5.1-5.9"/><path d="M9.9 4.2A9 9 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.2 3.2"/><line x1="1" y1="1" x2="23" y2="23"/>')
  };
  function keyOf(p) { return p ? p.kind + ':' + p.id : ''; }
  function validPhoto(p) { return p && (p.kind === 'gallery' || p.kind === 'event') && /^[0-9a-f-]{36}$/i.test(p.id || ''); }
  function compact(n) {
    n = Number(n) || 0;
    if (n < 1000) return String(n);
    if (n < 10000) return (Math.floor(n / 100) / 10).toString().replace(/\.0$/, '') + 'k';
    return Math.floor(n / 1000) + 'k';
  }
  function plural(n, one, many) { return n === 1 ? '1 ' + one : compact(n) + ' ' + many; }
  function initials(n) {
    return String(n || '?').trim().split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '?';
  }
  function hue(name) { // a steady colour per person, from the society's palette
    var h = 0, s = String(name || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return ['gold', 'green', 'red', 'plum', 'teal'][h % 5];
  }
  function ago(iso) {
    var d = new Date(iso), s = (Date.now() - d.getTime()) / 1000;
    if (!isFinite(s)) return '';
    if (s < 45) return 'just now';
    if (s < 3600) return Math.max(1, Math.floor(s / 60)) + 'm';
    if (s < 86400) return Math.floor(s / 3600) + 'h';
    if (s < 7 * 86400) return Math.floor(s / 86400) + 'd';
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  }
  function fullDate(iso) {
    var d = new Date(iso);
    return isFinite(d.getTime()) ? d.toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  }
  function bodyHtml(s) { return esc(s).replace(/\n/g, '<br>'); }
  function isMissingFn(err) {
    var m = (err && (err.message || '')) + ' ' + (err && err.code || '');
    return /PGRST202|could not find the function|does not exist|42883/i.test(m);
  }
  function friendly(err) {
    if (!err) return 'Something went wrong. Try again.';
    if (isMissingFn(err)) return 'Likes and comments aren\'t switched on yet.';
    if (/fetch|network|Failed to fetch|Load failed/i.test(err.message || '')) return 'You look offline. Check your connection and try again.';
    if (/preview/i.test(err.message || '')) return 'You\'re previewing the site as someone else, so nothing can be changed.';
    return err.message || 'Something went wrong. Try again.';
  }
  function loginHref() {
    var here = window.location.pathname.split('/').pop() || 'index.html';
    var next = here + window.location.search + window.location.hash;
    return /^[a-z0-9-]+\.html(\?[A-Za-z0-9=&%._-]*)?(#[A-Za-z0-9_-]*)?$/i.test(next) ? 'login.html?next=' + encodeURIComponent(next) : 'login.html';
  }
  function rpc(name, args) {
    if (!hasClient) return Promise.reject(new Error('Not connected.'));
    return supabaseClient.rpc(name, args).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }
  var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // A small notice at the bottom of the screen (one at a time).
  function toast(msg, isError) {
    document.querySelectorAll('.ps-toast').forEach(function (t) { t.remove(); });
    var t = document.createElement('div');
    t.className = 'ps-toast' + (isError ? ' is-error' : '');
    t.setAttribute('role', isError ? 'alert' : 'status');
    t.textContent = msg;
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('is-in'); });
    setTimeout(function () { t.classList.remove('is-in'); setTimeout(function () { t.remove(); }, 250); }, isError ? 6000 : 3000);
  }

  // ---------------------------------------------------------------------------------------------
  // Like effects. Everything runs on one fixed, click-through layer over the whole screen, so the
  // hearts can float right up and off the top of the page instead of being clipped by the photo.
  // Only transform and opacity are animated (Web Animations API), so it stays smooth on phones.
  //
  //   FX.burst(x, y, big)   a heart springs in where someone liked, with a ring and sparks,
  //                         then lifts off and floats away, trailing a stream of little hearts
  //   FX.button(el)         a smaller version around the like button itself
  //   FX.roll(el, up)       the like count rolls up (or down) to its new number
  //
  // Reduced motion: a plain heart fades in and out, nothing flies. Double-tapping again on a photo
  // you already like still sends more hearts up, and a quick run of taps builds into a bigger
  // stream, the way live-stream hearts do.
  // ---------------------------------------------------------------------------------------------
  var FX = (function () {
    var canAnimate = typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
    var PALETTE = ['#ff3d6e', '#ff5c86', '#ff8fab', '#ffb3c6', '#e8c767', '#ff2d55'];
    var MAX_NODES = 140;           // never more than this many pieces on screen at once
    var layer = null, live = 0, gid = 0, combo = 0, comboAt = 0;

    function rand(a, b) { return a + Math.random() * (b - a); }
    function pick(a) { return a[Math.floor(Math.random() * a.length)]; }

    // The layer lives in <body>; inside the full-screen album viewer it still sits on top (z-index).
    function host() {
      if (layer && layer.isConnected) return layer;
      layer = document.createElement('div');
      layer.className = 'ps-fx';
      layer.setAttribute('aria-hidden', 'true');
      document.body.appendChild(layer);
      return layer;
    }
    function heartSvg(fill) {
      return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="' + fill + '" d="' +
        'M12 21.2l-1.2-1.1C5.6 15.4 2.2 12.3 2.2 8.5 2.2 5.4 4.6 3 7.7 3c1.7 0 3.4.8 4.3 2.1C12.9 3.8 14.6 3 16.3 3c3.1 0 5.5 2.4 5.5 5.5 0 3.8-3.4 6.9-8.6 11.6L12 21.2z"/></svg>';
    }
    function gradHeart() {
      var id = 'ps-hg-' + (++gid);
      return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><defs>' +
        '<linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0" stop-color="#ff8fab"/><stop offset="0.55" stop-color="#ff3d6e"/><stop offset="1" stop-color="#e0245e"/>' +
        '</linearGradient></defs><path fill="url(#' + id + ')" stroke="#fff" stroke-width="1.1" stroke-linejoin="round" d="' +
        'M12 21.2l-1.2-1.1C5.6 15.4 2.2 12.3 2.2 8.5 2.2 5.4 4.6 3 7.7 3c1.7 0 3.4.8 4.3 2.1C12.9 3.8 14.6 3 16.3 3c3.1 0 5.5 2.4 5.5 5.5 0 3.8-3.4 6.9-8.6 11.6L12 21.2z"/>' +
        '<path d="M6.6 6.4c-1 .5-1.7 1.5-1.8 2.7" fill="none" stroke="rgba(255,255,255,.75)" stroke-width="1.3" stroke-linecap="round"/></svg>';
    }
    // One piece: a centred box at (x, y) that removes itself when its animation ends.
    function piece(cls, x, y, size, html, frames, timing) {
      if (live >= MAX_NODES) return null;
      var n = document.createElement('span');
      n.className = 'ps-fx-p ' + cls;
      n.style.left = x + 'px';
      n.style.top = y + 'px';
      n.style.width = n.style.height = size + 'px';
      n.style.margin = (-size / 2) + 'px 0 0 ' + (-size / 2) + 'px';
      if (html) n.innerHTML = html;
      host().appendChild(n);
      live++;
      var done = false;
      function end() { if (done) return; done = true; live--; n.remove(); }
      if (!canAnimate) { setTimeout(end, 50); return n; }
      var a = n.animate(frames, timing);
      a.onfinish = end; a.oncancel = end;
      setTimeout(end, (timing.duration || 0) + (timing.delay || 0) + 400); // belt and braces
      return n;
    }

    function ring(x, y, size, color, dur) {
      var n = piece('ps-fx-ring', x, y, size, '', [
        { transform: 'scale(0.15)', opacity: 0.95, borderWidth: (size * 0.09) + 'px' },
        { transform: 'scale(1)', opacity: 0, borderWidth: '1px' }
      ], { duration: dur, easing: 'cubic-bezier(0.15, 0.7, 0.3, 1)', fill: 'forwards' });
      if (n) n.style.borderColor = color;
    }
    function sparks(x, y, count, dist, size) {
      var off = rand(0, 360);
      for (var i = 0; i < count; i++) {
        var ang = (off + (360 / count) * i + rand(-8, 8)) * Math.PI / 180;
        var d = dist * rand(0.75, 1.15);
        var dx = Math.cos(ang) * d, dy = Math.sin(ang) * d;
        var s = size * rand(0.7, 1.2);
        var n = piece('ps-fx-spark', x, y, s, '', [
          { transform: 'translate(0,0) scale(0.4)', opacity: 1 },
          { transform: 'translate(' + (dx * 0.8) + 'px,' + (dy * 0.8) + 'px) scale(1)', opacity: 1, offset: 0.55 },
          { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(0)', opacity: 0 }
        ], { duration: rand(480, 620), easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)', fill: 'forwards', delay: 40 });
        if (n) n.style.background = pick(PALETTE);
      }
    }
    // A little heart that drifts up and sways from side to side, like a live-stream reaction.
    function floater(x, y, size, rise, delay) {
      var sway = rand(18, 46) * (Math.random() < 0.5 ? -1 : 1);
      var tilt = rand(8, 22) * (sway < 0 ? -1 : 1);
      var drift = rand(-30, 30);
      piece('ps-fx-float', x + rand(-14, 14), y + rand(-8, 8), size, heartSvg(pick(PALETTE)), [
        { transform: 'translate(0,0) scale(0.2) rotate(0deg)', opacity: 0 },
        { transform: 'translate(' + (sway * 0.35) + 'px,' + (-rise * 0.12) + 'px) scale(1.1) rotate(' + (-tilt * 0.4) + 'deg)', opacity: 1, offset: 0.12 },
        { transform: 'translate(' + sway + 'px,' + (-rise * 0.38) + 'px) scale(1) rotate(' + tilt + 'deg)', opacity: 1, offset: 0.4 },
        { transform: 'translate(' + (-sway * 0.6 + drift) + 'px,' + (-rise * 0.7) + 'px) scale(0.9) rotate(' + (-tilt) + 'deg)', opacity: 0.85, offset: 0.72 },
        { transform: 'translate(' + (sway * 0.3 + drift) + 'px,' + (-rise) + 'px) scale(0.7) rotate(' + (tilt * 0.5) + 'deg)', opacity: 0 }
      ], { duration: rand(1500, 2100), delay: delay, easing: 'cubic-bezier(0.33, 0, 0.4, 1)', fill: 'both' });
    }

    function burst(x, y) {
      var vw = window.innerWidth || 400;
      var size = Math.round(Math.max(88, Math.min(150, vw * 0.28)));
      if (reduceMotion || !canAnimate) {
        piece('ps-fx-heart', x, y, size, gradHeart(), [
          { opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }
        ], { duration: 900, fill: 'forwards' });
        return;
      }
      // Taps in quick succession build a bigger stream (up to a point).
      var now = Date.now();
      combo = now - comboAt < 1400 ? Math.min(combo + 1, 4) : 0;
      comboAt = now;

      var lift = y + size * 0.9 + 40;           // far enough to leave the top of the screen
      var swayX = rand(-26, 26);
      var spin = rand(-10, 10);
      // The big heart: overshoots in, settles, takes a breath, then lifts off and floats away.
      piece('ps-fx-heart', x, y, size, gradHeart(), [
        { transform: 'translate(0,0) scale(0) rotate(' + (-spin) + 'deg)', opacity: 0, offset: 0 },
        { transform: 'translate(0,0) scale(1.28) rotate(' + (spin * 0.5) + 'deg)', opacity: 1, offset: 0.13 },
        { transform: 'translate(0,0) scale(0.9) rotate(0deg)', opacity: 1, offset: 0.22 },
        { transform: 'translate(0,0) scale(1.04) rotate(0deg)', opacity: 1, offset: 0.3 },
        { transform: 'translate(0,4px) scale(0.96, 1.04) rotate(0deg)', opacity: 1, offset: 0.4 },   // crouch before the lift
        { transform: 'translate(' + (swayX * 0.6) + 'px,' + (-lift * 0.28) + 'px) scale(0.86) rotate(' + spin + 'deg)', opacity: 1, offset: 0.62 },
        { transform: 'translate(' + (-swayX * 0.4) + 'px,' + (-lift * 0.62) + 'px) scale(0.7) rotate(' + (-spin * 0.6) + 'deg)', opacity: 0.9, offset: 0.82 },
        { transform: 'translate(' + swayX + 'px,' + (-lift) + 'px) scale(0.5) rotate(' + spin + 'deg)', opacity: 0, offset: 1 }
      ], { duration: 1850, easing: 'linear', fill: 'forwards' });
      // A soft glow behind it, a shock ring and a spray of sparks as it lands.
      piece('ps-fx-glow', x, y, size * 1.9, '', [
        { transform: 'scale(0.3)', opacity: 0 },
        { transform: 'scale(1)', opacity: 0.85, offset: 0.25 },
        { transform: 'scale(1.25)', opacity: 0 }
      ], { duration: 750, easing: 'ease-out', fill: 'forwards' });
      ring(x, y, size * 1.7, '#ff5c86', 560);
      setTimeout(function () { ring(x, y, size * 2.3, 'rgba(255,255,255,0.7)', 650); }, 90);
      sparks(x, y, 12, size * 0.85, Math.max(7, size * 0.07));
      // The trail of little hearts, released as the big one lifts off.
      var n = 6 + combo * 2;
      for (var i = 0; i < n; i++) {
        floater(x, y + size * 0.15, rand(16, 30), rand(Math.max(220, y * 0.55), Math.max(320, y + 60)), 520 + i * rand(55, 95));
      }
    }

    function button(btn) {
      if (reduceMotion || !canAnimate || !btn) return;
      var icon = btn.querySelector('.ps-heart') || btn;
      var r = icon.getBoundingClientRect();
      if (!r.width) return;
      var x = r.left + r.width / 2, y = r.top + r.height / 2;
      ring(x, y, 54, '#ff5c86', 480);
      sparks(x, y, 8, 30, 5);
      for (var i = 0; i < 4; i++) floater(x, y - 6, rand(11, 18), rand(110, 190), 120 + i * 110);
    }

    // The count slides out and the new one slides in from below (or above when it goes down).
    function roll(numEl, up) {
      if (reduceMotion || !canAnimate || !numEl) return;
      numEl.animate([
        { transform: 'translateY(' + (up ? '70%' : '-70%') + ')', opacity: 0 },
        { transform: 'translateY(0)', opacity: 1 }
      ], { duration: 280, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1.2)' });
    }

    function buzz() {
      try { if (coarse && navigator.vibrate) navigator.vibrate(12); } catch (e) { /* not available */ }
    }

    return { burst: burst, button: button, roll: roll, buzz: buzz };
  })();

  // ---------------------------------------------------------------------------------------------
  // Shared state: counts for every photo, who the viewer is, and the like queue
  // ---------------------------------------------------------------------------------------------
  var S = {
    ready: false,          // get_photo_social has answered at least once
    disabled: !hasClient,  // migration 152 not run, or no Supabase
    viewer: { member: false, moderator: false },
    counts: {},            // key -> { likes, comments, liked }
    listeners: [],
    likeQ: {}              // key -> { desired, inflight }
  };

  function counts(p) {
    var c = S.counts[keyOf(p)];
    return c || { likes: 0, comments: 0, liked: false };
  }
  function setCounts(key, patch) {
    var c = S.counts[key] || { likes: 0, comments: 0, liked: false };
    Object.keys(patch).forEach(function (k) { if (patch[k] !== undefined && patch[k] !== null) c[k] = patch[k]; });
    S.counts[key] = c;
    S.listeners.forEach(function (fn) { try { fn(key, c); } catch (e) { /* keep going */ } });
  }
  function onChange(fn) { S.listeners.push(fn); }

  var readyWaiters = [];
  function whenReady(fn) { if (S.ready || S.disabled) fn(); else readyWaiters.push(fn); }
  function markReady() { S.ready = true; readyWaiters.splice(0).forEach(function (fn) { fn(); }); }

  // One request for many photos. Safe to call again with more photos later.
  function loadCounts(photos) {
    if (S.disabled) { markReady(); return Promise.resolve(S); }
    var g = [], e = [];
    (photos || []).forEach(function (p) {
      if (!validPhoto(p)) return;
      (p.kind === 'gallery' ? g : e).push(p.id);
    });
    return rpc('get_photo_social', { p_gallery: g.slice(0, 2000), p_event: e.slice(0, 2000) }).then(function (data) {
      S.viewer = (data && data.viewer) || S.viewer;
      var got = (data && data.photos) || {};
      (photos || []).forEach(function (p) {
        var k = keyOf(p);
        var c = got[k] || { likes: 0, comments: 0, liked: false };
        setCounts(k, { likes: c.likes, comments: c.comments, liked: !!c.liked });
      });
      document.documentElement.classList.toggle('ps-member', !!S.viewer.member);
      markReady();
      return S;
    }, function (err) {
      if (isMissingFn(err)) S.disabled = true;
      else console.warn('Photo likes / comments:', err && err.message);
      markReady();
      return S;
    });
  }

  // Like / unlike. The screen changes straight away; the database gets the state the person
  // ended up wanting, one request at a time per photo, so fast taps never get out of step.
  function setLike(p, want) {
    var k = keyOf(p);
    var c = counts(p);
    if (c.liked === want) return;
    setCounts(k, { liked: want, likes: Math.max(0, c.likes + (want ? 1 : -1)) });
    var q = S.likeQ[k] || (S.likeQ[k] = { desired: want, inflight: false, server: { liked: c.liked, likes: c.likes } });
    q.desired = want;
    if (!q.inflight) flushLike(p, q);
  }
  function flushLike(p, q) {
    var k = keyOf(p);
    var want = q.desired;
    q.inflight = true;
    rpc('photo_set_like', { p_kind: p.kind, p_id: p.id, p_liked: want }).then(function (r) {
      q.inflight = false;
      q.server = { liked: !!r.liked, likes: r.likes };
      if (q.desired !== want) { flushLike(p, q); return; }
      setCounts(k, { liked: !!r.liked, likes: r.likes });
      delete S.likeQ[k];
    }, function (err) {
      q.inflight = false;
      setCounts(k, { liked: q.server.liked, likes: q.server.likes }); // put it back as it was
      delete S.likeQ[k];
      toast(friendly(err), true);
    });
  }

  // ---------------------------------------------------------------------------------------------
  // The panel: a like / comment bar, and a comments thread that can live somewhere else
  // ---------------------------------------------------------------------------------------------
  var uid = 0;

  // opts:
  //   bar       element for the like / comment buttons
  //   thread    element for the comments (shown when opened)
  //   variant   'site' (follows the light / dark theme) or 'dark' (the full-screen viewer)
  //   onToggle  fn(open) when the comments open or close
  //   label     what to call the photo in screen-reader text ('this photo' by default)
  function createPanel(opts) {
    var n = ++uid;
    var bar = opts.bar, threadEl = opts.thread;
    var variant = opts.variant === 'dark' ? 'dark' : 'site';
    var photo = null;
    var open = false;
    var view = 'comments';   // or 'likers'
    var T = null;            // the thread data for the current photo
    var token = 0;           // drops answers for a photo we've moved away from
    var pollTimer = null;
    var drafts = {};         // unsent text per photo, kept when moving between photos
    var posting = false;

    // ---- Bar ----
    bar.classList.add('ps-bar', 'ps--' + variant);
    bar.hidden = true;
    bar.innerHTML =
      '<button type="button" class="ps-act ps-like" data-ps-like aria-pressed="false">' +
        '<span class="ps-heart">' + IC.heart + '</span><span class="ps-num" data-ps-likes>0</span>' +
        '<span class="visually-hidden" data-ps-like-sr></span>' +
      '</button>' +
      '<button type="button" class="ps-act ps-cmt" data-ps-cmt aria-expanded="false" aria-controls="ps-thread-' + n + '">' +
        IC.chat + '<span class="ps-num" data-ps-comments>0</span>' +
        '<span class="visually-hidden" data-ps-cmt-sr></span>' +
      '</button>' +
      '<span class="ps-sr visually-hidden" aria-live="polite" data-ps-live></span>';

    // ---- Thread ----
    threadEl.classList.add('ps-thread', 'ps--' + variant);
    threadEl.id = 'ps-thread-' + n;
    threadEl.hidden = true;
    threadEl.setAttribute('role', 'region');
    threadEl.setAttribute('aria-label', 'Likes and comments');
    threadEl.innerHTML =
      '<div class="ps-head">' +
        '<button type="button" class="ps-icon-btn" data-ps-back aria-label="Back to comments" hidden>' + IC.back + '</button>' +
        '<h3 class="ps-title" data-ps-title tabindex="-1">Comments</h3>' +
        '<button type="button" class="ps-icon-btn" data-ps-close aria-label="Close comments">' + IC.close + '</button>' +
      '</div>' +
      '<div class="ps-scroll" data-ps-scroll>' +
        '<button type="button" class="ps-likers" data-ps-likers hidden></button>' +
        '<button type="button" class="ps-older" data-ps-older hidden>See earlier comments</button>' +
        '<ol class="ps-list" data-ps-list aria-label="Comments"></ol>' +
        '<div class="ps-state" data-ps-state></div>' +
        '<ul class="ps-people" data-ps-people hidden aria-label="People who liked this photo"></ul>' +
      '</div>' +
      '<div class="ps-foot" data-ps-foot></div>';

    var el = function (sel) { return threadEl.querySelector(sel); };
    var listEl = el('[data-ps-list]'), stateEl = el('[data-ps-state]'), scrollEl = el('[data-ps-scroll]');
    var footEl = el('[data-ps-foot]'), likersBtn = el('[data-ps-likers]'), olderBtn = el('[data-ps-older]');
    var peopleEl = el('[data-ps-people]'), titleEl = el('[data-ps-title]'), backBtn = el('[data-ps-back]');
    var live = bar.querySelector('[data-ps-live]');

    function announce(msg) { live.textContent = ''; setTimeout(function () { live.textContent = msg; }, 30); }

    // ---- Bar rendering ----
    function renderBar() {
      if (S.disabled || !photo) { bar.hidden = true; return; }
      bar.hidden = false;
      var c = counts(photo);
      var likeBtn = bar.querySelector('[data-ps-like]');
      likeBtn.setAttribute('aria-pressed', c.liked ? 'true' : 'false');
      likeBtn.classList.toggle('is-on', !!c.liked);
      bar.querySelector('[data-ps-likes]').textContent = compact(c.likes);
      bar.querySelector('[data-ps-likes]').classList.toggle('is-zero', !c.likes);
      bar.querySelector('[data-ps-like-sr]').textContent = (c.liked ? 'Unlike ' : 'Like ') + (opts.label || 'this photo') + ' (' + plural(c.likes, 'like', 'likes') + ')';
      bar.querySelector('[data-ps-comments]').textContent = compact(c.comments);
      bar.querySelector('[data-ps-comments]').classList.toggle('is-zero', !c.comments);
      bar.querySelector('[data-ps-cmt-sr]').textContent = (open ? 'Hide comments' : 'Show comments') + ' (' + plural(c.comments, 'comment', 'comments') + ')';
      var cb = bar.querySelector('[data-ps-cmt]');
      cb.setAttribute('aria-expanded', open ? 'true' : 'false');
      cb.classList.toggle('is-on', open);
    }
    onChange(function (key) {
      if (photo && key === keyOf(photo)) {
        renderBar();
        if (T && open) { var c = counts(photo); T.likes = c.likes; T.liked = c.liked; renderLikers(); }
      }
    });

    // ---- Likes ----
    function nudge() {
      toast('Log in with your LACMS account to like and comment.');
      if (!open) setOpen(true);
    }
    function toggleLike() {
      if (!photo || S.disabled) return;
      if (!S.viewer.member) { nudge(); return; }
      var want = !counts(photo).liked;
      setLike(photo, want);
      FX.roll(bar.querySelector('[data-ps-likes]'), want);
      if (want) {
        pop(bar.querySelector('.ps-heart'));
        FX.button(bar.querySelector('[data-ps-like]'));
        FX.buzz();
      } else {
        unpop(bar.querySelector('.ps-heart'));
      }
      announce(want ? 'Liked' : 'Like removed');
    }
    function unpop(heartEl) {
      if (reduceMotion || !heartEl) return;
      heartEl.classList.remove('is-pop', 'is-unpop'); void heartEl.offsetWidth; heartEl.classList.add('is-unpop');
    }
    function pop(heartEl) {
      if (reduceMotion || !heartEl) return;
      heartEl.classList.remove('is-pop', 'is-unpop'); void heartEl.offsetWidth; heartEl.classList.add('is-pop');
    }
    // Double-tap / double-click on the photo: always likes (never unlikes). A big heart springs up
    // where the finger was and floats off the top of the screen; tapping again sends more hearts.
    function likeFromGesture(host, x, y) {
      if (!photo || S.disabled) return;
      if (!S.viewer.member) { nudge(); return; }
      if (!counts(photo).liked) {
        setLike(photo, true);
        FX.roll(bar.querySelector('[data-ps-likes]'), true);
        announce('Liked');
      }
      pop(bar.querySelector('.ps-heart'));
      FX.buzz();
      var r = host ? host.getBoundingClientRect() : null;
      if (x == null || y == null) {
        if (!r) return;
        x = r.left + r.width / 2; y = r.top + r.height / 2;
      }
      FX.burst(x, y);
    }

    bar.addEventListener('click', function (e) {
      if (e.target.closest('[data-ps-like]')) toggleLike();
      else if (e.target.closest('[data-ps-cmt]')) setOpen(!open, true);
    });

    // ---- Opening and closing ----
    function setOpen(on, focus) {
      if (S.disabled) return;
      if (on === open) { if (on && focus) focusComposer(); return; }
      open = on;
      threadEl.hidden = !on;
      threadEl.classList.toggle('is-open', on);
      renderBar();
      if (on) {
        showView('comments');
        loadThread();
        startPoll();
        if (focus) setTimeout(function () { (S.viewer.member ? focusComposer : function () { titleEl.focus({ preventScroll: true }); })(); }, 60);
      } else {
        stopPoll();
      }
      if (opts.onToggle) opts.onToggle(on);
    }
    function focusComposer() {
      var ta = footEl.querySelector('textarea');
      if (ta) ta.focus({ preventScroll: coarse });
    }
    threadEl.addEventListener('click', function (e) {
      if (e.target.closest('[data-ps-close]')) { setOpen(false); bar.querySelector('[data-ps-cmt]').focus({ preventScroll: true }); }
      else if (e.target.closest('[data-ps-likers]')) showLikers();
      else if (e.target.closest('[data-ps-back]')) showView('comments');
      else if (e.target.closest('[data-ps-older]')) loadOlder();
      else if (e.target.closest('[data-ps-retry]')) loadThread();
    });

    // ---- Moving between photos ----
    function setPhoto(p) {
      if (!validPhoto(p)) { photo = null; renderBar(); return; }
      if (photo && keyOf(photo) === keyOf(p)) return;
      saveDraft();
      photo = { kind: p.kind, id: p.id };
      T = null;
      token++;
      renderBar();
      if (open) { showView('comments'); loadThread(); }
    }

    // ---- Thread loading ----
    function loadThread(quiet) {
      if (!photo) return;
      var my = ++token;
      var p = photo;
      renderFoot();
      if (!S.viewer.member) { // signed out (or not a member): counts only, and a way in
        T = null;
        listEl.innerHTML = '';
        likersBtn.hidden = true; olderBtn.hidden = true;
        var c = counts(p);
        stateEl.innerHTML = '<div class="ps-gate">' + IC.lock +
          '<p><strong>' + (c.comments ? plural(c.comments, 'comment', 'comments') + ' from members' : 'Members can like and comment') + '</strong>' +
          'Log in with your LACMS account to see the comments and join in.</p>' +
          '<div class="ps-gate-actions"><a class="btn btn-primary ps-small" href="' + esc(loginHref()) + '">Log in</a>' +
          '<a class="btn btn-outline ps-small" href="join.html">Join LACMS</a></div></div>';
        return;
      }
      if (!quiet) {
        listEl.innerHTML = '';
        likersBtn.hidden = true; olderBtn.hidden = true;
        stateEl.innerHTML = '<div class="ps-skel"><i></i><i></i><i></i></div>';
      }
      rpc('get_photo_thread', { p_kind: p.kind, p_id: p.id, p_before: null, p_limit: 30 }).then(function (d) {
        if (my !== token) return;
        var stick = quiet && isNearBottom();
        var prev = T;
        T = d;
        // A background refresh only fetches the newest page: keep any earlier comments already loaded.
        if (quiet && prev && prev.items.length && d.items.length) {
          var older = prev.items.filter(function (x) { return !x.pending && x.created_at < d.items[0].created_at; });
          if (older.length) { T.items = older.concat(d.items); T.has_more = prev.has_more; }
        }
        setCounts(keyOf(p), { likes: d.likes, liked: !!d.liked, comments: d.comments });
        S.viewer.moderator = !!d.moderator;
        renderThread();
        if (!quiet || stick) scrollToBottom();
      }, function (err) {
        if (my !== token || quiet) return;
        stateEl.innerHTML = '<div class="ps-error"><p>' + esc(friendly(err)) + '</p><button type="button" class="btn btn-outline ps-small" data-ps-retry>Try again</button></div>';
      });
    }
    function loadOlder() {
      if (!T || !T.items.length || !photo) return;
      var my = token, p = photo;
      olderBtn.disabled = true; olderBtn.textContent = 'Loading…';
      var h0 = scrollEl.scrollHeight;
      rpc('get_photo_thread', { p_kind: p.kind, p_id: p.id, p_before: T.items[0].created_at, p_limit: 30 }).then(function (d) {
        if (my !== token) return;
        T.items = d.items.concat(T.items);
        T.has_more = d.has_more;
        renderThread();
        scrollEl.scrollTop += scrollEl.scrollHeight - h0; // keep what the person was reading in place
      }, function (err) { toast(friendly(err), true); }).then(function () {
        olderBtn.disabled = false; olderBtn.textContent = 'See earlier comments';
      });
    }
    function startPoll() {
      stopPoll();
      pollTimer = setInterval(function () {
        if (!open || document.hidden || !S.viewer.member || posting || view !== 'comments') return;
        if (threadEl.querySelector('.ps-c.is-editing, .ps-confirm')) return; // don't re-draw under someone's fingers
        loadThread(true);
      }, POLL_MS);
    }
    function stopPoll() { clearInterval(pollTimer); pollTimer = null; }
    document.addEventListener('visibilitychange', function () { if (!document.hidden && open && S.viewer.member && view === 'comments') loadThread(true); });

    function isNearBottom() { return scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight < 60; }
    function scrollToBottom() { scrollEl.scrollTop = scrollEl.scrollHeight; }

    // ---- Thread rendering ----
    function renderLikers() {
      if (!T || !S.viewer.member) { likersBtn.hidden = true; return; }
      var total = T.likes || 0;
      if (!total) { likersBtn.hidden = true; return; }
      // Other people's names from the database, with "you" in front when the viewer likes it
      // (kept right straight after a like or unlike, before the next refresh).
      var names = (T.likers || []).filter(function (x) { return x && !x.mine; }).map(function (x) { return x.name; });
      if (T.liked) names.unshift('you');
      var shown = names.slice(0, total > 3 ? 2 : 3);
      var rest = total - shown.length;
      var text = shown.length ? shown.map(esc).map(function (x) { return '<strong>' + x + '</strong>'; }) : [];
      var line = text.length === 0 ? '<strong>' + plural(total, 'like', 'likes') + '</strong>'
        : rest > 0 ? text.join(', ') + ' and <strong>' + (rest === 1 ? '1 other' : compact(rest) + ' others') + '</strong>'
        : text.length === 1 ? text[0] : text.slice(0, -1).join(', ') + ' and ' + text[text.length - 1];
      likersBtn.innerHTML = '<span class="ps-likers-heart">' + svg(HEART, 0) + '</span><span>Liked by ' + line + '</span>';
      likersBtn.hidden = false;
    }

    function commentHtml(c) {
      var cls = 'ps-c' + (c.mine ? ' is-mine' : '') + (c.hidden ? ' is-hidden' : '') + (c.pending ? ' is-pending' : '');
      var menu = [];
      if (!c.pending) {
        if (c.can_edit) menu.push('<button type="button" data-ps-edit>Edit</button>');
        if (c.can_moderate && !c.hidden) menu.push('<button type="button" data-ps-hide>Hide</button>');
        if (c.can_moderate && c.hidden) menu.push('<button type="button" data-ps-restore>Restore</button>');
        if (c.can_delete) menu.push('<button type="button" class="is-danger" data-ps-delete>Delete</button>');
        if (c.can_report && !c.reported) menu.push('<button type="button" data-ps-report>Report</button>');
      }
      var note = '';
      if (c.hidden) {
        note = '<p class="ps-c-note">' + IC.eyeoff + (c.can_moderate
          ? (c.hidden_reason === 'reports' ? 'Hidden after ' + (c.reports || 3) + ' reports - only the committee and the author can see it.' : 'Hidden by the committee - only the committee and the author can see it.')
          : 'Hidden while the committee reviews it. Only you can see it.') + '</p>';
      } else if (c.can_moderate && c.reports) {
        note = '<p class="ps-c-note">' + IC.flag + plural(c.reports, 'report', 'reports') + '</p>';
      } else if (c.reported) {
        note = '<p class="ps-c-note">' + IC.flag + 'You reported this. Thanks - the committee will take a look.</p>';
      }
      return '<li class="' + cls + '" data-ps-cid="' + esc(c.id) + '">' +
        '<span class="ps-av ps-av--' + hue(c.name) + '" aria-hidden="true">' + esc(initials(c.name)) + '</span>' +
        '<div class="ps-c-main">' +
          '<div class="ps-c-bubble">' +
            '<p class="ps-c-head"><span class="ps-c-name">' + esc(c.mine ? c.name + ' (you)' : c.name) + '</span>' +
              (c.badge ? '<span class="ps-badge">' + esc(c.badge) + '</span>' : '') + '</p>' +
            '<p class="ps-c-text" data-ps-text>' + bodyHtml(c.body) + '</p>' +
          '</div>' +
          '<p class="ps-c-meta">' +
            (c.pending ? '<span>Posting…</span>' : '<time datetime="' + esc(c.created_at) + '" title="' + esc(fullDate(c.created_at)) + '">' + esc(ago(c.created_at)) + '</time>') +
            (c.edited ? '<span>Edited</span>' : '') +
            (menu.length ? '<button type="button" class="ps-c-more" data-ps-more aria-expanded="false" aria-label="Comment options">' + IC.more + '</button>' : '') +
          '</p>' +
          (menu.length ? '<div class="ps-c-menu" data-ps-menu hidden>' + menu.join('') + '</div>' : '') +
          note +
        '</div>' +
      '</li>';
    }

    function renderThread() {
      if (!T) return;
      renderLikers();
      olderBtn.hidden = !T.has_more;
      listEl.innerHTML = T.items.map(commentHtml).join('');
      if (!T.items.length) {
        stateEl.innerHTML = '<div class="ps-empty">' + IC.chat + '<p><strong>No comments yet</strong>Be the first to say something about this photo.</p></div>';
      } else {
        stateEl.innerHTML = '';
      }
    }

    function showView(v) {
      view = v;
      var likers = v === 'likers';
      peopleEl.hidden = !likers;
      listEl.hidden = likers;
      stateEl.hidden = likers;
      likersBtn.style.display = likers ? 'none' : '';
      olderBtn.style.display = likers ? 'none' : '';
      backBtn.hidden = !likers;
      footEl.hidden = likers;
      titleEl.textContent = likers ? 'Likes' : 'Comments';
    }
    function showLikers() {
      if (!photo || !S.viewer.member) return;
      showView('likers');
      titleEl.focus({ preventScroll: true });
      peopleEl.innerHTML = '<li class="ps-skel"><i></i><i></i></li>';
      var my = token, p = photo;
      rpc('get_photo_likers', { p_kind: p.kind, p_id: p.id }).then(function (list) {
        if (my !== token || view !== 'likers') return;
        peopleEl.innerHTML = (list || []).map(function (x) {
          return '<li><span class="ps-av ps-av--' + hue(x.name) + '" aria-hidden="true">' + esc(initials(x.name)) + '</span>' +
            '<span class="ps-person">' + esc(x.mine ? x.name + ' (you)' : x.name) + '</span>' +
            (x.badge ? '<span class="ps-badge">' + esc(x.badge) + '</span>' : '') +
            '<span class="ps-person-heart">' + svg(HEART, 0) + '</span></li>';
        }).join('') || '<li class="ps-empty-row">No likes yet.</li>';
      }, function (err) {
        if (my !== token) return;
        peopleEl.innerHTML = '<li class="ps-empty-row">' + esc(friendly(err)) + '</li>';
      });
    }

    // ---- Composer ----
    function saveDraft() {
      var ta = footEl.querySelector('textarea');
      if (ta && photo) { if (ta.value.trim()) drafts[keyOf(photo)] = ta.value; else delete drafts[keyOf(photo)]; }
    }
    function renderFoot() {
      if (!S.viewer.member) { footEl.innerHTML = ''; return; }
      var existing = footEl.querySelector('textarea');
      if (existing) { // keep the same box (and keyboard) when moving between photos
        existing.value = (photo && drafts[keyOf(photo)]) || '';
        sizeBox(existing); updateCounter();
        return;
      }
      footEl.innerHTML =
        '<form class="ps-compose" data-ps-form novalidate>' +
          '<label class="visually-hidden" for="ps-input-' + n + '">Write a comment</label>' +
          '<textarea id="ps-input-' + n + '" rows="1" maxlength="' + MAX + '" placeholder="Add a comment…" enterkeyhint="send" autocomplete="off" data-ps-input></textarea>' +
          '<span class="ps-count" data-ps-count aria-live="polite"></span>' +
          '<button type="submit" class="ps-send" data-ps-send aria-label="Post comment" disabled>' + IC.send + '</button>' +
        '</form>' +
        '<p class="ps-form-err" data-ps-err role="alert" hidden></p>' +
        '<p class="ps-hint">Be kind - comments are seen by every LACMS member. <a href="safeguarding.html">Community guidance</a>.</p>';
      var ta = footEl.querySelector('textarea');
      ta.value = (photo && drafts[keyOf(photo)]) || '';
      sizeBox(ta); updateCounter();
      ta.addEventListener('input', function () { sizeBox(ta); updateCounter(); hideErr(); });
      ta.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey && !coarse && !e.isComposing) { e.preventDefault(); submit(); }
      });
      footEl.querySelector('[data-ps-form]').addEventListener('submit', function (e) { e.preventDefault(); submit(); });
    }
    function sizeBox(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; }
    function updateCounter() {
      var ta = footEl.querySelector('textarea'); if (!ta) return;
      var left = MAX - ta.value.length;
      var cnt = footEl.querySelector('[data-ps-count]');
      cnt.textContent = left <= 80 ? String(left) : '';
      cnt.classList.toggle('is-low', left <= 20);
      footEl.querySelector('[data-ps-send]').disabled = posting || !ta.value.trim();
    }
    function showErr(msg) { var e = footEl.querySelector('[data-ps-err]'); if (e) { e.textContent = msg; e.hidden = false; } }
    function hideErr() { var e = footEl.querySelector('[data-ps-err]'); if (e) e.hidden = true; }

    function submit() {
      var ta = footEl.querySelector('textarea');
      if (!ta || posting || !photo) return;
      var text = ta.value.trim();
      if (!text) return;
      if (text.length > MAX) { showErr('Keep comments to ' + MAX + ' characters.'); return; }
      posting = true; hideErr();
      var p = photo, k = keyOf(p), my = token;
      // Show it straight away, greyed out, then swap in what the database saved.
      var temp = { id: 'pending-' + Date.now(), body: text, name: 'You', mine: true, pending: true, created_at: new Date().toISOString() };
      if (T) { T.items.push(temp); renderThread(); scrollToBottom(); }
      ta.value = ''; delete drafts[k]; sizeBox(ta); updateCounter();
      rpc('photo_add_comment', { p_kind: p.kind, p_id: p.id, p_body: text }).then(function (c) {
        posting = false;
        setCounts(k, { comments: counts(p).comments + 1 });
        if (my === token && T) {
          T.items = T.items.map(function (x) { return x === temp ? c : x; });
          renderThread(); scrollToBottom();
        }
        announce('Comment posted');
        updateCounter();
      }, function (err) {
        posting = false;
        if (T) { T.items = T.items.filter(function (x) { return x !== temp; }); renderThread(); }
        if (my === token) {
          if (!ta.value) ta.value = text; // give the words back
          sizeBox(ta); updateCounter();
          showErr(friendly(err));
          ta.focus({ preventScroll: true });
        } else {
          drafts[k] = text;
          toast(friendly(err), true);
        }
      });
    }

    // ---- Comment actions ----
    function findComment(id) { return T && T.items.filter(function (x) { return x.id === id; })[0]; }
    function replaceComment(c) {
      if (!T) return;
      T.items = T.items.map(function (x) { return x.id === c.id ? c : x; });
      renderThread();
    }
    function closeMenus(except) {
      listEl.querySelectorAll('[data-ps-menu]').forEach(function (m) {
        if (m === except) return;
        m.hidden = true;
        var b = m.parentNode.querySelector('[data-ps-more]'); if (b) b.setAttribute('aria-expanded', 'false');
      });
    }
    function confirmIn(li, text, yesLabel, danger, onYes) {
      closeMenus();
      var old = li.querySelector('.ps-confirm'); if (old) old.remove();
      var box = document.createElement('div');
      box.className = 'ps-confirm';
      box.setAttribute('role', 'group');
      box.innerHTML = '<span>' + esc(text) + '</span><button type="button" class="ps-mini' + (danger ? ' is-danger' : '') + '" data-yes>' + esc(yesLabel) + '</button><button type="button" class="ps-mini" data-no>Cancel</button>';
      li.querySelector('.ps-c-main').appendChild(box);
      box.querySelector('[data-yes]').focus();
      box.addEventListener('click', function (e) {
        if (e.target.closest('[data-no]')) { box.remove(); var m = li.querySelector('[data-ps-more]'); if (m) m.focus(); }
        else if (e.target.closest('[data-yes]')) { box.querySelectorAll('button').forEach(function (b) { b.disabled = true; }); onYes(box); }
      });
      box.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); box.remove(); } });
    }

    listEl.addEventListener('click', function (e) {
      var li = e.target.closest('[data-ps-cid]'); if (!li) return;
      var id = li.getAttribute('data-ps-cid');
      var c = findComment(id); if (!c) return;
      var more = e.target.closest('[data-ps-more]');
      if (more) {
        var menu = li.querySelector('[data-ps-menu]');
        var show = menu.hidden;
        closeMenus(menu);
        menu.hidden = !show;
        more.setAttribute('aria-expanded', show ? 'true' : 'false');
        if (show) { var first = menu.querySelector('button'); if (first) first.focus(); }
        return;
      }
      if (e.target.closest('[data-ps-edit]')) { startEdit(li, c); return; }
      if (e.target.closest('[data-ps-delete]')) {
        confirmIn(li, c.mine ? 'Delete your comment?' : 'Delete this comment for everyone?', 'Delete', true, function () {
          rpc('photo_delete_comment', { p_comment: id }).then(function () {
            if (T) { T.items = T.items.filter(function (x) { return x.id !== id; }); renderThread(); }
            if (!c.hidden && photo) setCounts(keyOf(photo), { comments: Math.max(0, counts(photo).comments - 1) });
            announce('Comment deleted');
          }, function (err) { toast(friendly(err), true); renderThread(); });
        });
        return;
      }
      if (e.target.closest('[data-ps-report]')) {
        confirmIn(li, 'Report this comment to the committee?', 'Report', false, function () {
          rpc('photo_report_comment', { p_comment: id, p_reason: null }).then(function (r) {
            c.reported = true;
            if (r && r.hidden) { // hidden for everyone else now
              if (T) T.items = T.items.filter(function (x) { return x.id !== id; });
              if (photo) setCounts(keyOf(photo), { comments: Math.max(0, counts(photo).comments - 1) });
            }
            renderThread();
            toast('Thanks - the committee will take a look.');
          }, function (err) { toast(friendly(err), true); renderThread(); });
        });
        return;
      }
      var hide = e.target.closest('[data-ps-hide]'), restore = e.target.closest('[data-ps-restore]');
      if (hide || restore) {
        closeMenus();
        rpc('photo_moderate_comment', { p_comment: id, p_action: hide ? 'hide' : 'restore' }).then(function (nc) {
          replaceComment(nc);
          if (photo) setCounts(keyOf(photo), { comments: Math.max(0, counts(photo).comments + (hide ? -1 : 1)) });
          toast(hide ? 'Comment hidden from members.' : 'Comment restored.');
        }, function (err) { toast(friendly(err), true); });
      }
    });

    function startEdit(li, c) {
      closeMenus();
      li.classList.add('is-editing');
      var textEl = li.querySelector('[data-ps-text]');
      textEl.innerHTML = '';
      var form = document.createElement('form');
      form.className = 'ps-edit';
      form.innerHTML = '<label class="visually-hidden" for="ps-edit-' + esc(c.id) + '">Edit your comment</label>' +
        '<textarea id="ps-edit-' + esc(c.id) + '" maxlength="' + MAX + '" rows="2"></textarea>' +
        '<div class="ps-edit-actions"><span class="ps-edit-hint">' + (coarse ? '' : 'Enter to save · Esc to cancel') + '</span>' +
        '<button type="button" class="ps-mini" data-cancel>Cancel</button><button type="submit" class="ps-mini is-primary">Save</button></div>';
      textEl.appendChild(form);
      var ta = form.querySelector('textarea');
      ta.value = c.body;
      sizeBox(ta);
      ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
      function cancel() { li.classList.remove('is-editing'); renderThread(); var m = listEl.querySelector('[data-ps-cid="' + c.id + '"] [data-ps-more]'); if (m) m.focus(); }
      function save() {
        var v = ta.value.trim();
        if (!v) { ta.focus(); return; }
        if (v === c.body) { cancel(); return; }
        form.querySelectorAll('button, textarea').forEach(function (x) { x.disabled = true; });
        rpc('photo_edit_comment', { p_comment: c.id, p_body: v }).then(function (nc) {
          li.classList.remove('is-editing');
          replaceComment(nc);
          announce('Comment updated');
        }, function (err) {
          form.querySelectorAll('button, textarea').forEach(function (x) { x.disabled = false; });
          toast(friendly(err), true);
        });
      }
      ta.addEventListener('input', function () { sizeBox(ta); });
      ta.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
        else if (e.key === 'Enter' && !e.shiftKey && !coarse && !e.isComposing) { e.preventDefault(); save(); }
      });
      form.addEventListener('submit', function (e) { e.preventDefault(); save(); });
      form.querySelector('[data-cancel]').addEventListener('click', cancel);
    }

    document.addEventListener('click', function (e) {
      if (!open || e.target.closest('[data-ps-more]') || e.target.closest('[data-ps-menu]')) return;
      closeMenus();
    });

    // Escape: close a menu, then the likes list, then the thread. Returns true when it used the key,
    // so a page's own Escape handling (closing the viewer) can wait for the next press.
    function handleEscape() {
      if (!open) return false;
      var m = listEl.querySelector('[data-ps-menu]:not([hidden])');
      if (m) { closeMenus(); var b = m.parentNode.querySelector('[data-ps-more]'); if (b) b.focus(); return true; }
      if (view === 'likers') { showView('comments'); return true; }
      setOpen(false);
      bar.querySelector('[data-ps-cmt]').focus({ preventScroll: true });
      return true;
    }

    whenReady(function () { renderBar(); if (open) loadThread(); });

    return {
      setPhoto: setPhoto,
      open: function (focus) { setOpen(true, focus); },
      close: function () { setOpen(false); },
      toggle: function () { setOpen(!open, true); },
      isOpen: function () { return open; },
      isBusy: function () { // someone is typing or mid-action: pages should hold their slideshow
        if (!open) return false;
        var ta = footEl.querySelector('textarea');
        return posting || (ta && (document.activeElement === ta || !!ta.value.trim())) || !!threadEl.querySelector('.ps-c.is-editing, .ps-confirm');
      },
      toggleLike: toggleLike,
      likeFromGesture: likeFromGesture,
      handleEscape: handleEscape
    };
  }

  // Small "♥ 12  💬 3" chips for a grid tile. Empty string when there's nothing to show.
  function chipsHtml(p) {
    if (S.disabled) return '';
    var c = counts(p);
    if (!c.likes && !c.comments) return '';
    return (c.likes ? '<span class="ps-chip' + (c.liked ? ' is-on' : '') + '">' + svg(HEART, c.liked ? 0 : 2) + compact(c.likes) + '</span>' : '') +
      (c.comments ? '<span class="ps-chip">' + IC.chat + compact(c.comments) + '</span>' : '');
  }
  function chipsLabel(p) {
    var c = counts(p), bits = [];
    if (c.likes) bits.push(plural(c.likes, 'like', 'likes'));
    if (c.comments) bits.push(plural(c.comments, 'comment', 'comments'));
    return bits.join(', ');
  }

  window.LACMSPhotoSocial = {
    loadCounts: loadCounts,
    counts: counts,
    onChange: onChange,
    whenReady: whenReady,
    createPanel: createPanel,
    chipsHtml: chipsHtml,
    chipsLabel: chipsLabel,
    keyOf: keyOf,
    get enabled() { return !S.disabled; },
    get viewer() { return S.viewer; }
  };
})();
