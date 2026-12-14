// The event page (event-album.html) for an event that had its own event-day portal (js/event-portal-data.js):
// a banner across the top with the main numbers and highlights from the day, and a big button into the full portal.
//
//   * Waits for js/event-album-page.js to load the event ("lacms:event-page-ready"). If the event has no row in
//     site_events yet (migration 151 not run), the page says so ("lacms:event-page-missing") and the banner still shows,
//     so a link to event-album.html?event=winter-social never lands on a dead end.
//   * The numbers come from the saved results (js/unity-results-data.js, js/winter-recap-data.js), loaded only here and
//     only for that event. If that file can't be loaded, the banner shows the numbers saved in js/event-portal-data.js.
//   * Numbers count up once the banner is on screen (not with reduced motion). The background photos crossfade slowly,
//     only while the banner is on screen and the tab is in front.
//   * Adds a "Portal" link to the page's "On this page" links (js/event-hub.js reads window.LACMSPortalBanner).
(function () {
  'use strict';

  var P = window.LACMSPortals;
  var root = document.querySelector('[data-ev-portal]');
  if (!P || !root) return;
  var esc = P.esc;
  var REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  var ARROW = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="13 6 19 12 13 18"/></svg>';
  var PORTAL = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18"/><circle cx="6.5" cy="6.5" r="0.6" fill="currentColor" stroke="none"/><circle cx="9" cy="6.5" r="0.6" fill="currentColor" stroke="none"/><path d="M10 14.5h5m0 0-2-2m2 2-2 2"/></svg>';
  var MARK = { unity: '⚽', winter: '❄️' };

  var state = { portal: null, model: null, rendered: false };

  // Known from the address already: set up the page for the banner before anything loads, so nothing jumps.
  var urlSlug = new URLSearchParams(window.location.search).get('event') || '';
  if (urlSlug && P.forEvent({ slug: urlSlug })) document.documentElement.classList.add('has-evb');

  // ---- Loading the saved results for this event only ----
  function loadData(p) {
    return new Promise(function (resolve) {
      if (!p.data) { resolve(null); return; }
      if (window[p.data.global]) { resolve(window[p.data.global]); return; }
      var s = document.createElement('script');
      s.src = p.data.src;
      s.async = true;
      var done = function () { resolve(window[p.data.global] || null); };
      s.onload = done;
      s.onerror = function () { resolve(null); };
      setTimeout(done, 4000); // a slow network doesn't hold the banner back
      document.head.appendChild(s);
    });
  }
  function model(p, data) {
    try { return (p.build && data ? p.build(data, p.fallback) : null) || p.fallback; }
    catch (e) { return p.fallback; }
  }

  // ---- Markup ----
  function statHtml(s, i) {
    var val = (s.prefix || '') + s.n + (s.suffix || '');
    return '<li class="evb-stat" style="--i:' + i + '">' +
      '<b class="evb-stat-n" aria-label="' + esc(val) + '">' +
        (s.prefix ? '<span aria-hidden="true">' + esc(s.prefix) + '</span>' : '') +
        '<span aria-hidden="true" data-evb-count="' + (+s.n || 0) + '">' + esc(s.n) + '</span>' +
        (s.suffix ? '<span aria-hidden="true">' + esc(s.suffix) + '</span>' : '') +
      '</b><span class="evb-stat-l">' + esc(s.label) + '</span></li>';
  }
  function highlightHtml(h, i) {
    return '<li class="evb-hl" style="--i:' + i + '"><span class="evb-hl-ico" aria-hidden="true">' + esc(h.icon) + '</span>' +
      '<span class="evb-hl-body"><small>' + esc(h.label) + '</small><b>' + esc(h.value) + '</b>' + (h.extra ? '<em>' + esc(h.extra) + '</em>' : '') + '</span></li>';
  }
  function render(p, m, ev) {
    var photos = (p.photos || []).slice(0, 6);
    var date = p.bannerDate || p.dateText;
    root.innerHTML =
      '<section class="evb evb--' + esc(p.key) + '" aria-labelledby="evb-title">' +
        '<div class="evb-bg" aria-hidden="true">' +
          photos.map(function (u, i) { return '<img class="evb-bg-img' + (i === 0 ? ' is-on' : '') + '" ' + (i === 0 ? 'src' : 'data-src') + '="' + esc(u) + '" alt="" decoding="async"' + (i === 0 ? ' fetchpriority="high"' : '') + '>'; }).join('') +
          '<span class="evb-bg-shade"></span><span class="evb-bg-fx"></span>' +
        '</div>' +
        '<div class="evb-inner">' +
          '<div class="evb-head">' +
            (MARK[p.key] ? '<span class="evb-mark" aria-hidden="true">' + MARK[p.key] + '</span>' : '') +
            '<div class="evb-head-text">' +
              '<span class="evb-kicker"><i aria-hidden="true"></i>' + esc(m.kicker) + (date ? '<span class="evb-kicker-date"> · ' + esc(date) + '</span>' : '') + '</span>' +
              '<h2 class="evb-title" id="evb-title">' + m.title + '</h2>' +
              (m.lede ? '<p class="evb-lede">' + m.lede + '</p>' : '') +
            '</div>' +
          '</div>' +
          (m.stats && m.stats.length ? '<ul class="evb-stats" aria-label="The day in numbers">' + m.stats.map(statHtml).join('') + '</ul>' : '') +
          '<div class="evb-foot">' +
            (m.highlights && m.highlights.length ? '<ul class="evb-hls" aria-label="Highlights">' + m.highlights.map(highlightHtml).join('') + '</ul>' : '') +
            '<a class="evb-cta" href="' + esc(p.href) + '" data-evb-cta>' +
              '<span class="evb-cta-ico" aria-hidden="true">' + PORTAL + '</span>' +
              '<span class="evb-cta-text"><b>Open the full ' + esc(p.portalName) + '</b><small>' + esc(p.portalWhat) + '</small></span>' +
              '<span class="evb-cta-go" aria-hidden="true">' + ARROW + '</span>' +
            '</a>' +
          '</div>' +
        '</div>' +
      '</section>';
    root.hidden = false;
    state.rendered = true;
    animate();
  }

  // ---- Motion: count-up and the background crossfade, only while on screen ----
  var visible = false, counted = false, bgTimer = null;
  function countUp() {
    if (counted) return;
    counted = true;
    var els = root.querySelectorAll('[data-evb-count]');
    if (REDUCED || !window.requestAnimationFrame) return;
    els.forEach(function (el, k) {
      var to = +el.getAttribute('data-evb-count');
      if (!(to > 1)) return;
      var t0 = null, dur = 900 + k * 120;
      el.textContent = '0';
      function step(t) {
        if (t0 === null) t0 = t;
        var x = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - x, 3);
        el.textContent = String(Math.round(to * e));
        if (x < 1) requestAnimationFrame(step); else el.textContent = String(to);
      }
      requestAnimationFrame(step);
    });
  }
  function bgTick() {
    bgTimer = null;
    var imgs = root.querySelectorAll('.evb-bg-img');
    if (imgs.length < 2 || REDUCED) return;
    if (visible && !document.hidden) {
      var cur = 0;
      for (var i = 0; i < imgs.length; i++) if (imgs[i].classList.contains('is-on')) cur = i;
      var next = imgs[(cur + 1) % imgs.length];
      var go = function () { next.classList.add('is-on'); imgs[cur].classList.remove('is-on'); };
      if (next.getAttribute('data-src')) {
        next.onload = go;
        next.src = next.getAttribute('data-src');
        next.removeAttribute('data-src');
      } else go();
    }
    schedule();
  }
  function schedule() { if (!bgTimer && visible && !document.hidden) bgTimer = setTimeout(bgTick, 5200); }
  function animate() {
    var sec = root.querySelector('.evb');
    if (!sec) return;
    if (!('IntersectionObserver' in window)) { visible = true; sec.classList.add('is-in'); countUp(); schedule(); return; }
    new IntersectionObserver(function (es) {
      es.forEach(function (en) {
        visible = en.isIntersecting;
        if (visible) { sec.classList.add('is-in'); countUp(); schedule(); }
      });
    }, { threshold: 0.2 }).observe(sec);
    document.addEventListener('visibilitychange', schedule);
  }

  // ---- Wiring ----
  function start(p, ev) {
    if (state.portal) return;
    state.portal = p;
    window.LACMSPortalBanner = { portal: p };
    document.documentElement.classList.add('has-evb');
    // The results file is small and local: wait for it briefly, and fall back to the saved numbers if it's slow.
    Promise.race([loadData(p), new Promise(function (r) { setTimeout(function () { r(null); }, 900); })]).then(function (data) {
      render(p, model(p, data), ev);
    });
    document.dispatchEvent(new CustomEvent('lacms:portal-banner', { detail: { portal: p } }));
  }

  document.addEventListener('lacms:event-page-ready', function (e) {
    var ev = e.detail && e.detail.event;
    var p = P.forEvent(ev);
    if (p) start(p, null);
  });
  document.addEventListener('lacms:event-page-missing', function (e) {
    var slug = e.detail && e.detail.slug;
    var p = slug ? P.forEvent({ slug: slug }) : null;
    if (p) start(p, null);
  });
})();
