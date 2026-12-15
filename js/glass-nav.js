// Glass navigation dock (every page with the site header).
//
// The site's navigation lives in a frosted-glass bar that floats at the bottom of the screen, the same idea as the
// Winter Social portal's tab bar. It replaces the old links in the top right and the old full-screen menu.
//
//   * Phones and tablets (up to 900px): five tabs, Home, Events, Gallery, News and More. More opens a glass sheet
//     with the rest of the site (About, Programmes, Opportunities, Member of the Semester), the Member Hub / login,
//     Join, Log out and the light/dark switch. The sheet can be dragged down, tapped outside of, or closed with Esc.
//   * Desktop: one dock with every section, labels under the icons. Member login, Join and the theme switch stay in
//     the slim header at the top.
//   * A gold pill slides to the tab you tap, and the bar tucks itself smaller while you scroll down and comes back
//     when you scroll up. It steps out of the way while the on-screen keyboard is open.
//   * Built here once, rather than copied into 40+ pages, so the links can never drift apart between pages.
//     Must load straight after js/main.js and before js/members.js, so the signed-in labels reach the sheet too.
(function () {
  'use strict';

  var header = document.querySelector('.site-header');
  if (!header || document.querySelector('.gnav')) return;

  var root = document.documentElement;
  var page = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var narrowMq = window.matchMedia ? window.matchMedia('(max-width: 900px)') : { matches: false };

  function svg(paths) {
    return '<svg class="gnav-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
  }
  var ICON = {
    home: svg('<path d="M3.5 10.6 12 3.8l8.5 6.8"/><path d="M5.8 9v10.2a1 1 0 0 0 1 1H10v-5.4h4v5.4h3.2a1 1 0 0 0 1-1V9"/>'),
    about: svg('<circle cx="12" cy="12" r="8.8"/><line x1="12" y1="11" x2="12" y2="16.2"/><circle cx="12" cy="7.8" r="0.7" fill="currentColor" stroke="none"/>'),
    events: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><line x1="3.5" y1="10" x2="20.5" y2="10"/><line x1="8" y1="3" x2="8" y2="6.6"/><line x1="16" y1="3" x2="16" y2="6.6"/><circle cx="12" cy="15" r="1.3" fill="currentColor" stroke="none"/>'),
    programmes: svg('<path d="M12 6.3c-1.6-1.1-4.2-1.7-6.6-1.7v13.2c2.4 0 5 .6 6.6 1.7 1.6-1.1 4.2-1.7 6.6-1.7V4.6c-2.4 0-5 .6-6.6 1.7z"/><line x1="12" y1="6.3" x2="12" y2="19.5"/>'),
    opportunities: svg('<rect x="3.5" y="7.2" width="17" height="12.8" rx="2.6"/><path d="M8.6 7.2V5.6a2 2 0 0 1 2-2h2.8a2 2 0 0 1 2 2v1.6"/><path d="M3.5 12.4h17"/>'),
    mots: svg('<path d="M12 3.2 14.5 8.4l5.6.8-4.1 4 1 5.6-5-2.7-5 2.7 1-5.6-4.1-4 5.6-.8z"/>'),
    news: svg('<rect x="3.5" y="4" width="17" height="16" rx="2.6"/><line x1="7.6" y1="9" x2="16.4" y2="9"/><line x1="7.6" y1="12.6" x2="16.4" y2="12.6"/><line x1="7.6" y1="16.2" x2="12.4" y2="16.2"/>'),
    gallery: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.9"/><path d="M20.5 15.6 16 11.8l-4.6 4-2.6-2.1-5.3 4.3"/>'),
    more: svg('<circle cx="6" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.5" fill="currentColor" stroke="none"/>'),
    hub: svg('<circle cx="12" cy="8.2" r="3.8"/><path d="M4.5 20c.6-3.8 3.7-6.2 7.5-6.2s6.9 2.4 7.5 6.2"/>'),
    join: svg('<path d="M12 20.4s-7.6-4.6-7.6-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.6 2.6c0 5.6-7.6 10.2-7.6 10.2z"/>'),
    logout: svg('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><polyline points="10 16 14 12 10 8"/><line x1="14" y1="12" x2="3.5" y2="12"/>'),
    sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>'),
    moon: svg('<path d="M20.5 13.2A8.5 8.5 0 1 1 10.8 3.5a6.6 6.6 0 0 0 9.7 9.7z"/>'),
    arrow: svg('<line x1="5" y1="12" x2="19" y2="12"/><polyline points="13 6 19 12 13 18"/>'),
    close: svg('<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>')
  };

  // Which tab a page belongs to.
  var SECTION = {
    'index.html': 'home',
    'about.html': 'about',
    'events.html': 'events', 'event-album.html': 'events', 'event-story.html': 'events', 'feedback.html': 'events',
    'unity-cup.html': 'events', 'unity-cup-essence.html': 'events', 'unity-cup-fixtures.html': 'events', 'unity-cup-photos.html': 'events',
    'unity-cup-raffle.html': 'events', 'unity-cup-teams.html': 'events', 'unity-cup-vote.html': 'events', 'mmg.html': 'events', 'ticket.html': 'events',
    'programmes.html': 'programmes', 'sankofa.html': 'programmes',
    'opportunities.html': 'opportunities',
    'motm.html': 'mots',
    'news.html': 'news',
    'gallery.html': 'gallery'
  };
  var current = SECTION[page] || '';
  if (!current && /^member-|^mmg-hub|^login|^request-|^president-/.test(page)) current = 'hub';

  // [key, href, label, where]: where = 'all' (dock everywhere), 'wide' (desktop dock only), 'sheet' (phone sheet only)
  var TABS = [
    ['home', 'index.html', 'Home', 'all'],
    ['about', 'about.html', 'About', 'wide'],
    ['events', 'events.html', 'Events', 'all'],
    ['programmes', 'programmes.html', 'Programmes', 'wide'],
    ['opportunities', 'opportunities.html', 'Opportunities', 'wide'],
    ['mots', 'motm.html', 'MoTS', 'wide'],
    ['news', 'news.html', 'News', 'all'],
    ['gallery', 'gallery.html', 'Gallery', 'all']
  ];
  // The phone dock order puts the busiest sections first.
  var NARROW_ORDER = ['home', 'events', 'gallery', 'news'];

  var SHEET_LINKS = [
    ['about', 'about.html', 'About us', 'Our story, values and committee'],
    ['programmes', 'programmes.html', 'Programmes', 'Sankofa mentorship and more'],
    ['opportunities', 'opportunities.html', 'Opportunities', 'Placements, bursaries, volunteering'],
    ['mots', 'motm.html', 'Member of the Semester', 'Who went above and beyond']
  ];

  // ---- Dock ----------------------------------------------------------------------------------------------------
  var nav = document.createElement('nav');
  nav.className = 'gnav';
  nav.setAttribute('aria-label', 'Site');
  var html = '<span class="gnav-ind" aria-hidden="true"></span>';
  TABS.forEach(function (t) {
    var order = NARROW_ORDER.indexOf(t[0]);
    html += '<a class="gnav-i gnav-i--' + t[3] + '" href="' + t[1] + '" data-gnav="' + t[0] + '"' +
      (order > -1 ? ' style="--narrow-order:' + order + '"' : '') +
      (t[0] === current ? ' aria-current="page"' : '') + '>' + ICON[t[0]] + '<span class="gnav-l">' + t[2] + '</span></a>';
  });
  html += '<button type="button" class="gnav-i gnav-i--narrow" data-gnav="more" aria-haspopup="dialog" aria-expanded="false" aria-controls="gsheet" style="--narrow-order:9">' +
    ICON.more + '<span class="gnav-l">More</span><i class="gnav-dot" aria-hidden="true" hidden></i></button>';
  nav.innerHTML = html;

  // ---- More sheet (phones and tablets) --------------------------------------------------------------------------
  var sheet = document.createElement('div');
  sheet.className = 'gsheet';
  sheet.id = 'gsheet';
  sheet.hidden = true;
  var links = SHEET_LINKS.map(function (l, i) {
    return '<a class="gsheet-link" href="' + l[1] + '" style="--i:' + i + '"' + (l[0] === current ? ' aria-current="page"' : '') + '>' +
      '<span class="gsheet-ico gsheet-ico--' + l[0] + '">' + ICON[l[0]] + '</span>' +
      '<span class="gsheet-txt"><b>' + l[2] + '</b><small>' + l[3] + '</small></span></a>';
  }).join('');
  sheet.innerHTML =
    '<div class="gsheet-scrim" data-gsheet-close></div>' +
    '<div class="gsheet-panel" role="dialog" aria-modal="true" aria-labelledby="gsheet-title" tabindex="-1">' +
      '<div class="gsheet-grab" aria-hidden="true"><span></span></div>' +
      '<div class="gsheet-head">' +
        '<h2 class="gsheet-title" id="gsheet-title">Explore LACMS</h2>' +
        '<button type="button" class="gsheet-x" data-gsheet-close aria-label="Close">' + ICON.close + '</button>' +
      '</div>' +
      '<div class="gsheet-grid">' + links + '</div>' +
      '<a class="gsheet-hub" href="login.html" data-member-nav-link' + (current === 'hub' ? ' aria-current="page"' : '') + '>' +
        '<span class="gsheet-ico gsheet-ico--hub">' + ICON.hub + '</span>' +
        '<span class="gsheet-txt"><b data-member-nav-label>Member login</b><small>Perks, the Network, Sankofa and your card</small></span>' +
        '<span class="gsheet-go">' + ICON.arrow + '</span></a>' +
      '<a class="btn btn-primary btn-glow btn-block gsheet-join" href="join.html" data-hide-when-signed-in>Join the society ' + ICON.arrow + '</a>' +
      '<div class="gsheet-foot">' +
        '<button type="button" class="gsheet-pref" data-gsheet-theme aria-pressed="false">' +
          '<span class="gsheet-pref-ico gsheet-pref-ico--sun">' + ICON.sun + '</span><span class="gsheet-pref-ico gsheet-pref-ico--moon">' + ICON.moon + '</span>' +
          '<span data-gsheet-theme-label>Light mode</span></button>' +
        '<button type="button" class="gsheet-pref" data-signout-btn data-show-when-signed-in style="display:none;">' + ICON.logout + '<span>Log out</span></button>' +
      '</div>' +
    '</div>';

  document.body.appendChild(nav);
  document.body.appendChild(sheet);
  root.classList.add('has-gnav');

  // The old drawer and hamburger are no longer used anywhere.
  var oldToggle = document.querySelector('.nav-toggle');
  if (oldToggle) { oldToggle.hidden = true; oldToggle.setAttribute('aria-hidden', 'true'); oldToggle.tabIndex = -1; }
  var oldDrawer = document.querySelector('.mobile-drawer');
  if (oldDrawer) oldDrawer.hidden = true;

  // ---- Sliding indicator ---------------------------------------------------------------------------------------
  var ind = nav.querySelector('.gnav-ind');
  var moreBtn = nav.querySelector('[data-gnav="more"]');

  function visible(el) { return el && el.offsetParent !== null && el.getClientRects().length > 0; }
  function activeItem() {
    var a = nav.querySelector('[aria-current="page"]');
    if (visible(a)) return a;
    // On a phone, a page that lives in the More sheet lights up More instead.
    if (narrowMq.matches && current && current !== 'home') return moreBtn;
    return null;
  }
  function placeIndicator(target, instant) {
    target = target || activeItem();
    if (!target) { ind.style.opacity = '0'; return; }
    var nr = nav.getBoundingClientRect(), r = target.getBoundingClientRect();
    if (instant) ind.style.transition = 'none';
    ind.style.opacity = '1';
    ind.style.width = r.width + 'px';
    ind.style.transform = 'translateX(' + (r.left - nr.left) + 'px)';
    if (instant) { void ind.offsetWidth; ind.style.transition = ''; }
    nav.querySelectorAll('.gnav-i').forEach(function (el) { el.classList.toggle('is-on', el === target); });
  }
  placeIndicator(null, true);
  window.addEventListener('resize', function () { placeIndicator(null, true); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { placeIndicator(null, true); });
  if (narrowMq.addEventListener) narrowMq.addEventListener('change', function () { closeSheet(true); placeIndicator(null, true); });

  // Slide the pill to the tab straight away, so the tap feels instant while the next page loads.
  nav.addEventListener('click', function (e) {
    var a = e.target.closest('a.gnav-i');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button > 0) return;
    placeIndicator(a);
  });

  // ---- Tuck away while scrolling down, come back on the way up ---------------------------------------------------
  var lastY = window.scrollY, ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(function () {
      var y = window.scrollY, dy = y - lastY;
      if (Math.abs(dy) > 6) {
        var compact = dy > 0 && y > 160;
        if (nav.classList.contains('is-compact') !== compact) {
          nav.classList.toggle('is-compact', compact);
          window.setTimeout(function () { placeIndicator(null, false); }, reduceMotion ? 0 : 20);
        }
        lastY = y;
      }
      // At the very bottom of the page, always show the full bar.
      if (window.innerHeight + y >= document.documentElement.scrollHeight - 4 && nav.classList.contains('is-compact')) {
        nav.classList.remove('is-compact');
      }
      ticking = false;
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  // The indicator follows the bar as it shrinks and grows.
  nav.addEventListener('transitionend', function (e) { if (e.target === nav && /width|height|padding/.test(e.propertyName)) placeIndicator(null, true); });

  // ---- Out of the way of the on-screen keyboard -------------------------------------------------------------------
  var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if (coarse) {
    document.addEventListener('focusin', function (e) {
      var t = e.target;
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable ||
          (t.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset|range|color|file|image)$/i.test(t.type)))) {
        root.classList.add('gnav-typing');
      }
    });
    document.addEventListener('focusout', function () {
      window.setTimeout(function () {
        var a = document.activeElement;
        if (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) root.classList.remove('gnav-typing');
      }, 60);
    });
  }

  // ---- Sheet --------------------------------------------------------------------------------------------------------
  var panel = sheet.querySelector('.gsheet-panel');
  var lastFocus = null, closeTimer = null;

  function openSheet() {
    if (!sheet.hidden && sheet.classList.contains('is-open')) return;
    window.clearTimeout(closeTimer);
    lastFocus = document.activeElement;
    sheet.hidden = false;
    panel.style.transform = '';
    void sheet.offsetWidth;
    sheet.classList.add('is-open');
    root.classList.add('gsheet-open');
    moreBtn.setAttribute('aria-expanded', 'true');
    placeIndicator(moreBtn);
    syncTheme();
    window.setTimeout(function () { panel.focus({ preventScroll: true }); }, reduceMotion ? 0 : 60);
  }
  function closeSheet(instant) {
    if (sheet.hidden) return;
    sheet.classList.remove('is-open');
    root.classList.remove('gsheet-open');
    moreBtn.setAttribute('aria-expanded', 'false');
    placeIndicator(null, false);
    window.clearTimeout(closeTimer);
    closeTimer = window.setTimeout(function () { sheet.hidden = true; panel.style.transform = ''; }, instant || reduceMotion ? 0 : 420);
    if (lastFocus && lastFocus.focus && !instant) lastFocus.focus({ preventScroll: true });
  }

  moreBtn.addEventListener('click', function () { if (sheet.classList.contains('is-open')) closeSheet(); else openSheet(); });
  sheet.addEventListener('click', function (e) {
    if (e.target.closest('[data-gsheet-close]')) { closeSheet(); return; }
    var a = e.target.closest('a[href]');
    if (a) closeSheet(true);
  });
  document.addEventListener('keydown', function (e) {
    if (!sheet.classList.contains('is-open')) return;
    if (e.key === 'Escape') { e.preventDefault(); closeSheet(); return; }
    if (e.key === 'Tab') {
      var f = Array.prototype.filter.call(panel.querySelectorAll('a[href], button:not([disabled])'), visible);
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  // Browser back (or a page restored from the back/forward cache) never leaves the sheet stuck open.
  window.addEventListener('pageshow', function () { closeSheet(true); placeIndicator(null, true); });

  // Drag the sheet down to close it.
  (function dragToClose() {
    var startY = 0, dy = 0, dragging = false, startT = 0;
    panel.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse') return;
      if (!e.target.closest('.gsheet-grab, .gsheet-head') && panel.scrollTop > 0) return;
      dragging = true; startY = e.clientY; dy = 0; startT = Date.now();
    });
    panel.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      dy = Math.max(0, e.clientY - startY);
      if (dy > 4) {
        panel.style.transition = 'none';
        panel.style.transform = 'translate3d(0,' + dy + 'px,0)';
      }
    });
    function end() {
      if (!dragging) return;
      dragging = false;
      panel.style.transition = '';
      var fast = dy > 40 && (Date.now() - startT) < 250;
      if (dy > panel.offsetHeight * 0.28 || fast) closeSheet();
      else panel.style.transform = '';
    }
    panel.addEventListener('pointerup', end);
    panel.addEventListener('pointercancel', end);
  })();

  // ---- Light / dark from the sheet --------------------------------------------------------------------------------
  var themeBtn = sheet.querySelector('[data-gsheet-theme]');
  function syncTheme() {
    var light = root.getAttribute('data-theme') === 'light';
    themeBtn.setAttribute('aria-pressed', String(light));
    themeBtn.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
    themeBtn.querySelector('[data-gsheet-theme-label]').textContent = light ? 'Dark mode' : 'Light mode';
  }
  themeBtn.addEventListener('click', function () {
    // Reuse the site's own switch (js/main.js), so every theme button on the page stays in step.
    var existing = document.querySelector('[data-theme-toggle]');
    if (existing) existing.click();
    else {
      var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('lacms-theme', next); } catch (err) { /* private browsing */ }
    }
    syncTheme();
  });
  syncTheme();
})();
