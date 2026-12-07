// LACMS festive theme (Christmas).
//
// Loaded in <head> on every page (straight after the light/dark script) so
// the festive colours are in place before first paint. It adds html.xmas,
// which switches on everything in css/christmas.css, then once the page has
// loaded it adds the decorations: snowfall, fairy lights under the header, a
// hat on the crest, baubles on page headers, a countdown chip, a snowy footer
// and the Christmas edition of the membership card.
//
// THE ON/OFF SWITCH: the president sets it on the dashboard (Festive theme).
// It is stored in site_settings under the key "festive_theme":
//   "on"   always on
//   "off"  always off, the site looks exactly as it did before
//   none   automatic: on from 1 December to 6 January, off the rest of the year
// The last value seen is remembered on each device so the right look shows
// instantly; the live value is fetched on every page load and wins.
//
// Visitors can also turn just the falling snow off with the snowflake button
// in the header (remembered on their device). People who ask their device for
// reduced motion never get the moving effects.
(function () {
  'use strict';

  var html = document.documentElement;
  var STATE_KEY = 'lacms-festive';      // last switch value seen: 'on' | 'off' | 'auto'
  var SNOW_KEY = 'lacms-festive-snow';  // 'off' when this visitor turned the snow off
  var THEME_KEY = 'lacms-theme';
  var SETTING = 'festive_theme';
  var API_URL = 'https://ghzmhunwghubmpvqbike.supabase.co';
  var API_KEY = 'sb_publishable_0fOsqTreiafdlWnEo6ATmA_A7I0-zJH';

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function read(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function write(key, val) { try { if (val == null) localStorage.removeItem(key); else localStorage.setItem(key, val); } catch (e) {} }

  function inSeason(d) {
    var m = d.getMonth(), day = d.getDate();
    return (m === 11) || (m === 0 && day <= 6);
  }
  function isOn(value) {
    if (value === 'on') return true;
    if (value === 'off') return false;
    return inSeason(new Date());
  }

  // ?festive=on / ?festive=off previews a state on this device for one visit,
  // handy for checking the switch before flipping it for everyone.
  var preview = null;
  try {
    var q = new URLSearchParams(location.search).get('festive');
    if (q === 'on' || q === 'off') { preview = q; sessionStorage.setItem('lacms-festive-preview', q); }
    else preview = sessionStorage.getItem('lacms-festive-preview');
  } catch (e) {}

  var current = preview || read(STATE_KEY) || 'auto';
  var active = false;

  // Festive mode looks best in the dark red, so anyone who hasn't picked light
  // or dark themselves gets dark while it's on. An explicit choice is respected.
  function applyThemeDefault(on) {
    var saved = read(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return;
    var sysLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    html.setAttribute('data-theme', on ? 'dark' : (sysLight ? 'light' : 'dark'));
  }

  function setActive(on) {
    if (on === active) return;
    active = on;
    html.classList.toggle('xmas', on);
    applyThemeDefault(on);
    if (document.readyState === 'loading') return; // decorate() runs on DOMContentLoaded
    if (on) decorate(); else undecorate();
    syncThemeButtons();
  }

  function syncThemeButtons() {
    var isLight = html.getAttribute('data-theme') === 'light';
    var btns = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-label', isLight ? 'Switch to dark mode' : 'Switch to light mode');
      btns[i].setAttribute('aria-pressed', String(isLight));
    }
  }

  setActive(isOn(current));

  // Lets the dashboard switch preview its change on the president's own screen straight away.
  window.lacmsFestive = {
    isActive: function () { return active; },
    apply: function (value) { current = value || 'auto'; write(STATE_KEY, current === 'auto' ? null : current); setActive(isOn(current)); }
  };

  // ---------- Live value from site_settings ----------
  function refresh() {
    if (preview || !window.fetch) return;
    fetch(API_URL + '/rest/v1/site_settings?select=value&key=eq.' + SETTING, {
      headers: { apikey: API_KEY, Authorization: 'Bearer ' + API_KEY },
      cache: 'no-store'
    }).then(function (r) { return r.ok ? r.json() : null; }).then(function (rows) {
      if (!rows) return;
      var v = rows.length ? String(rows[0].value || '').trim().toLowerCase() : 'auto';
      if (v !== 'on' && v !== 'off') v = 'auto';
      write(STATE_KEY, v === 'auto' ? null : v);
      current = v;
      setActive(isOn(v));
    }).catch(function () {});
  }

  // ---------- Decorations ----------
  var made = [];          // elements we added, removed again when switched off
  var snow = null;

  function el(tag, cls, htmlStr) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (htmlStr) n.innerHTML = htmlStr;
    n.setAttribute('data-xmas', '');
    made.push(n);
    return n;
  }

  var ICON_FLAKE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M9.5 3.5 12 6l2.5-2.5M9.5 20.5 12 18l2.5 2.5M3 10.2l3.4.8-1 3.3M21 13.8l-3.4-.8 1-3.3M3.6 14.6 6.4 13l-.9-3.3M20.4 9.4 17.6 11l.9 3.3"/><path class="xmas-slash" d="M3 3l18 18" stroke-width="2.2"/></svg>';
  var ICON_TREE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 15 7h-1.6l3.3 4.6h-1.9L18.8 17H5.2l4-5.4H7.3L10.6 7H9z" fill="#49c07a"/><rect x="10.8" y="17" width="2.4" height="3.6" rx=".6" fill="#c08a4a"/><circle cx="12" cy="2.6" r="1.5" fill="#f0d488"/><circle cx="10" cy="10.3" r=".9" fill="#ff7a80"/><circle cx="14.2" cy="13.6" r=".9" fill="#f0d488"/><circle cx="9.4" cy="15.2" r=".9" fill="#fff4dc"/></svg>';
  var HAT = '<svg viewBox="0 0 64 56" aria-hidden="true"><path d="M8 44 C10 26 22 8 40 6 C50 5 56 12 58 22 C54 18 50 17 46 20 C42 30 42 38 44 44 Z" fill="#c1272d"/><path d="M8 44 C10 26 22 8 40 6 C33 12 27 24 24 44 Z" fill="#e2474d" opacity=".55"/><rect x="4" y="40" width="44" height="12" rx="6" fill="#fbf3e6"/><circle cx="57" cy="26" r="6.5" fill="#fbf3e6"/></svg>';
  var BOW = '<svg viewBox="0 0 60 42" aria-hidden="true"><defs><linearGradient id="xmasGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1c4"/><stop offset=".45" stop-color="#f0d488"/><stop offset="1" stop-color="#9b7215"/></linearGradient></defs><path d="M30 22 C18 4 2 6 4 16 C6 26 20 26 30 22Z" fill="url(#xmasGold)"/><path d="M30 22 C42 4 58 6 56 16 C54 26 40 26 30 22Z" fill="url(#xmasGold)"/><path d="M28 22 L20 41 L26 38 L29 42 L31 23Z" fill="#c9a03c"/><path d="M32 22 L40 41 L34 38 L31 42 L29 23Z" fill="#e2b84a"/><ellipse cx="30" cy="21" rx="6" ry="5.5" fill="#f6dc95" stroke="#9b7215" stroke-width="1"/></svg>';

  function decorateHeader() {
    var header = document.querySelector('.site-header');
    if (!header || header.querySelector('.xmas-lights')) return;
    var bulbs = '';
    for (var i = 0; i < 30; i++) bulbs += '<i></i>';
    var lights = el('div', 'xmas-lights', '<svg viewBox="0 0 1000 12" preserveAspectRatio="none"><path d="M0 2 Q 16.6 14 33.3 4 T 66.6 4 T 100 4 T 133 4 T 166 4 T 200 4 T 233 4 T 266 4 T 300 4 T 333 4 T 366 4 T 400 4 T 433 4 T 466 4 T 500 4 T 533 4 T 566 4 T 600 4 T 633 4 T 666 4 T 700 4 T 733 4 T 766 4 T 800 4 T 833 4 T 866 4 T 900 4 T 933 4 T 966 4 T 1000 4"/></svg><div class="xmas-bulbs">' + bulbs + '</div>');
    lights.setAttribute('aria-hidden', 'true');
    header.appendChild(lights);

    var brand = header.querySelector('.brand');
    if (brand) {
      var hat = el('span', 'xmas-hat', HAT);
      hat.setAttribute('aria-hidden', 'true');
      brand.insertBefore(hat, brand.firstChild);
    }

    var themeBtn = header.querySelector('[data-theme-toggle]');
    if (themeBtn && !reduceMotion) themeBtn.parentNode.insertBefore(snowToggle('xmas-snow-toggle', false), themeBtn);
  }

  // The visitor's own snow switch. In the header while the menu is collapsed,
  // and under the footer greeting (where it always fits) on wide screens.
  var snowBtns = [];
  function syncSnowBtns() {
    var on = read(SNOW_KEY) !== 'off';
    snowBtns.forEach(function (b) {
      b.btn.setAttribute('aria-pressed', String(on));
      b.btn.setAttribute('aria-label', on ? 'Turn the falling snow off' : 'Turn the falling snow on');
      b.btn.title = on ? 'Snow: on' : 'Snow: off';
      if (b.text) b.btn.querySelector('span').textContent = on ? 'Snow on' : 'Snow off';
    });
  }
  function snowToggle(cls, withText) {
    var btn = el('button', cls, ICON_FLAKE + (withText ? '<span></span>' : ''));
    btn.type = 'button';
    snowBtns.push({ btn: btn, text: withText });
    btn.addEventListener('click', function () {
      var on = read(SNOW_KEY) !== 'off';
      write(SNOW_KEY, on ? 'off' : null);
      syncSnowBtns();
      if (on) stopSnow(); else startSnow();
    });
    setTimeout(syncSnowBtns, 0);
    return btn;
  }

  function decorateHeroes() {
    var heroes = document.querySelectorAll('.page-hero');
    for (var i = 0; i < heroes.length; i++) {
      var h = heroes[i];
      if (h.querySelector('.xmas-baubles') || h.closest('.intro-splash')) continue;
      var b = el('div', 'xmas-baubles', '<span class="xmas-bauble xmas-bauble--1"><b></b></span><span class="xmas-bauble xmas-bauble--2"><b></b></span><span class="xmas-bauble xmas-bauble--3"><b></b></span><span class="xmas-bauble xmas-bauble--4"><b></b></span>');
      b.setAttribute('aria-hidden', 'true');
      h.insertBefore(b, h.firstChild);
    }
  }

  function countdownText() {
    var now = new Date();
    var y = now.getFullYear();
    var m = now.getMonth(), d = now.getDate();
    if (m === 11 && d === 24) return 'One more sleep until <strong>Christmas</strong>';
    if (m === 11 && d === 25) return '<strong>Merry Christmas</strong> from all of us at LACMS';
    if (m === 11 && d > 25 && d < 31) return '<strong>Season&rsquo;s greetings</strong> from LACMS';
    if ((m === 11 && d === 31) || (m === 0 && d <= 6)) return '<strong>Happy New Year</strong> from LACMS';
    var xmas = new Date(y, 11, 25);
    var today = new Date(y, m, d);
    var days = Math.round((xmas - today) / 86400000);
    if (days < 0 || days > 60) return '<strong>Season&rsquo;s greetings</strong> from LACMS';
    return days + ' sleeps until <strong>Christmas</strong>';
  }

  function decorateChips() {
    var spots = [];
    var homeHero = document.querySelector('.hero .hero-text');
    if (homeHero) spots.push([homeHero, homeHero.firstElementChild]);
    // Members Hub (and the hub's other pages): top of the first page hero.
    if (/member-|mmg-hub/.test(location.pathname)) {
      var ph = document.querySelector('main .page-hero');
      if (ph) {
        var target = ph.querySelector('.container') || ph;
        var first = target.querySelector('.eyebrow, h1, .page-hero-title');
        spots.push([first ? first.parentNode : target, first]);
      }
    }
    spots.forEach(function (s) {
      if (s[0].querySelector('.xmas-chip')) return;
      var chip = el('p', 'xmas-chip', '<span class="xmas-chip-icon">' + ICON_TREE + '</span><span>' + countdownText() + '</span>');
      s[0].insertBefore(chip, s[1] || null);
    });
  }

  function decorateFooter() {
    var footer = document.querySelector('.site-footer');
    if (!footer || footer.querySelector('.xmas-footer-scene')) return;
    // Hills stretch to any width; the pines and stars are placed by percentage
    // so they keep their shape on a phone and on a wide screen.
    var items = [[3, 40], [9, 56], [15, 34], [84, 48], [90, 62], [96, 38], [27, 26], [72, 30]];
    var trees = items.map(function (t, i) {
      return '<span class="xmas-tree' + (i > 5 ? ' xmas-tree--far' : '') + '" style="left:' + t[0] + '%;height:' + t[1] + 'px"><svg viewBox="0 0 40 60" preserveAspectRatio="xMidYMax meet"><path class="xmas-pine" d="M20 0 L33 22 H27 L37 40 H30 L40 58 H0 L10 40 H3 L13 22 H7Z"/><path class="xmas-pine-snow" d="M20 0 L26.5 11 L20 9 L13.5 11Z M13 22 L27 22 L24 25 L20 23.5 L16 25Z M10 40 L30 40 L26 43 L20 41.5 L14 43Z"/></svg></span>';
    }).join('');
    var scene = el('div', 'xmas-footer-scene',
      '<svg class="xmas-hills" viewBox="0 0 1000 60" preserveAspectRatio="none" aria-hidden="true">' +
        '<path class="xmas-hill-back" d="M0 26 C 120 6 240 10 360 22 S 620 2 760 16 S 940 8 1000 18 V60 H0Z"/>' +
        '<path class="xmas-hill-front" d="M0 42 C 160 30 300 36 460 44 S 760 30 1000 38 V60 H0Z"/>' +
      '</svg>' +
      '<div class="xmas-trees" aria-hidden="true">' + trees +
        '<i class="xmas-star" style="left:21%;top:30%"></i><i class="xmas-star" style="left:78%;top:18%;animation-delay:-1.4s"></i><i class="xmas-star" style="left:62%;top:46%;animation-delay:-2.2s"></i>' +
      '</div>' +
      '<p class="xmas-footer-greeting">Merry Christmas from LACMS<small>and a happy new year</small></p>');
    footer.insertBefore(scene, footer.firstChild);
    if (!reduceMotion) scene.querySelector('.xmas-footer-greeting').appendChild(snowToggle('xmas-snow-pill', true));
  }

  function decorateIntro() {
    var splash = document.querySelector('.intro-splash .intro-content');
    if (!splash || splash.querySelector('.xmas-intro-greeting')) return;
    var g = el('span', 'xmas-intro-greeting', 'Merry Christmas');
    splash.appendChild(g);
  }

  // The membership card is built into a 3D flipper by js/main.js, which runs
  // after this. Wait a moment, then dress the front face.
  function decorateCards(tries) {
    var faces = document.querySelectorAll('.member-card-face--front');
    var cards = document.querySelectorAll('.member-card');
    if (cards.length && faces.length < cards.length && (tries || 0) < 20) {
      setTimeout(function () { decorateCards((tries || 0) + 1); }, 150);
      return;
    }
    for (var i = 0; i < faces.length; i++) {
      var f = faces[i];
      if (f.querySelector('.xmas-card-bow')) continue;
      var clip = el('span', 'xmas-card-clip', '<span class="xmas-card-ribbon"></span><span class="xmas-card-flake">' + ICON_FLAKE.replace('stroke-width="1.8"', 'stroke-width="1.2"') + '</span>');
      clip.setAttribute('aria-hidden', 'true');
      f.insertBefore(clip, f.firstChild);
      var bow = el('span', 'xmas-card-bow', BOW);
      bow.setAttribute('aria-hidden', 'true');
      f.appendChild(bow);
    }
    var backs = document.querySelectorAll('.member-card-face--back');
    for (var j = 0; j < backs.length; j++) {
      if (backs[j].querySelector('.member-card-back-festive')) continue;
      var name = backs[j].querySelector('.member-card-back-name');
      var greet = el('span', 'member-card-back-festive', 'Merry Christmas');
      backs[j].insertBefore(greet, name ? name.nextSibling : null);
    }
  }

  // ---------- Snow ----------
  // One canvas, a few dozen pre-drawn flake sprites, paused when the tab is
  // hidden. Sized for the screen so it stays light on phones.
  function startSnow() {
    if (snow || reduceMotion || read(SNOW_KEY) === 'off') return;
    var canvas = document.createElement('canvas');
    canvas.className = 'xmas-snow';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('data-xmas', '');
    document.body.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    if (!ctx) { canvas.remove(); return; }

    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    var W = 0, H = 0, flakes = [], raf = 0, last = 0, running = true, wind = 0, windT = 0;
    var light = function () { return html.getAttribute('data-theme') === 'light'; };

    function sprite(r, soft, color) {
      var s = Math.ceil(r * 2 + 4);
      var c = document.createElement('canvas');
      c.width = c.height = s * dpr;
      var g = c.getContext('2d');
      g.scale(dpr, dpr);
      var grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, r + 1);
      grd.addColorStop(0, color + '1)');
      grd.addColorStop(soft ? 0.25 : 0.6, color + (soft ? '0.55)' : '0.95)'));
      grd.addColorStop(1, color + '0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(s / 2, s / 2, r + 1, 0, Math.PI * 2); g.fill();
      return { c: c, s: s };
    }
    var sprites;
    function buildSprites() {
      var col = light() ? 'rgba(193, 39, 45, ' : 'rgba(255, 250, 242, ';
      var col2 = light() ? 'rgba(201, 150, 40, ' : 'rgba(255, 236, 200, ';
      sprites = [sprite(1.4, false, col), sprite(2.1, false, col), sprite(2.8, true, col2), sprite(4.2, true, col)];
    }

    function resize() {
      W = window.innerWidth; H = window.innerHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var target = Math.round(Math.min(W < 700 ? 46 : 85, (W * H) / 15000));
      while (flakes.length < target) flakes.push(make(true));
      if (flakes.length > target) flakes.length = target;
    }
    function make(anywhere) {
      var k = Math.random();
      var type = k < 0.45 ? 0 : k < 0.8 ? 1 : k < 0.95 ? 2 : 3;
      return {
        x: Math.random() * W,
        y: anywhere ? Math.random() * H : -10,
        t: type,
        vy: 18 + type * 10 + Math.random() * 16,
        sway: 10 + Math.random() * 22,
        ph: Math.random() * Math.PI * 2,
        f: 0.4 + Math.random() * 0.9,
        a: light() ? (0.35 + Math.random() * 0.35) : (0.45 + Math.random() * 0.5)
      };
    }
    function frame(ts) {
      if (!running) return;
      var dt = last ? Math.min((ts - last) / 1000, 0.05) : 0.016;
      last = ts;
      windT += dt;
      wind = Math.sin(windT * 0.18) * 14 + Math.sin(windT * 0.53) * 6;
      ctx.clearRect(0, 0, W, H);
      for (var i = 0; i < flakes.length; i++) {
        var p = flakes[i];
        p.ph += dt * p.f;
        p.y += p.vy * dt;
        p.x += (Math.sin(p.ph) * p.sway * 0.6 + wind * (0.5 + p.t * 0.2)) * dt;
        if (p.y > H + 10) { flakes[i] = make(false); continue; }
        if (p.x > W + 10) p.x = -10; else if (p.x < -10) p.x = W + 10;
        var sp = sprites[p.t];
        ctx.globalAlpha = p.a;
        ctx.drawImage(sp.c, p.x - sp.s / 2, p.y - sp.s / 2, sp.s, sp.s);
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    }
    function onVis() {
      if (document.hidden) { running = false; cancelAnimationFrame(raf); }
      else if (!running) { running = true; last = 0; raf = requestAnimationFrame(frame); }
    }
    var themeObs = new MutationObserver(buildSprites);
    themeObs.observe(html, { attributes: true, attributeFilter: ['data-theme'] });

    buildSprites();
    resize();
    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', onVis);
    raf = requestAnimationFrame(frame);
    requestAnimationFrame(function () { canvas.classList.add('is-on'); });

    snow = {
      stop: function () {
        running = false;
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', resize);
        document.removeEventListener('visibilitychange', onVis);
        themeObs.disconnect();
        canvas.classList.remove('is-on');
        setTimeout(function () { canvas.remove(); }, 1300);
      }
    };
  }
  function stopSnow() { if (snow) { snow.stop(); snow = null; } }

  function decorate() {
    if (!document.body) return;
    decorateHeader();
    decorateHeroes();
    decorateChips();
    decorateFooter();
    decorateIntro();
    decorateCards(0);
    // Start the snow once the page has settled, so it never competes with first paint.
    var go = function () { if (active) startSnow(); };
    if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 1200 }); else setTimeout(go, 400);
  }
  function undecorate() {
    stopSnow();
    snowBtns = [];
    made.forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
    made = [];
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (active) decorate();
    syncThemeButtons();
    refresh();
  });
})();
