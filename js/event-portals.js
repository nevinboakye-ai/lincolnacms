// Events page: each event that had its own portal links to it from its own card, in date order.
//
// The Unity Cup (6 November) and the Winter Social (9 December) each have a portal that is now a look-back
// (unity-cup.html, winter-social.html). Whichever list is showing (the live one from the database, or the
// built-in one), the matching event card gets a line on how it went and a small "Go to portal" link. If an event isn't in the list at all,
// a card for it is added in the right place by date, so the portal always sits in its own part of the year.
//
// Each card also gets the rotating photo preview the album cards use (css/event-albums.css). If the event has its own
// photo album, that preview is shown instead; otherwise a few photos from the event stand in.
//
// Clicking the card's photo or title opens the event page (event-album.html): its photos, Instagram and story, with a
// banner of the day's numbers and a button into the portal (js/event-portal-banner.js). That needs the event's row in
// site_events (migration 151 adds it). Until the row is there, the photo opens the portal as before.
//
// To add a portal for a future event, add an entry to js/event-portal-data.js.
(function () {
  'use strict';

  var list = document.querySelector('[data-events-from-db]');
  if (!list) return;

  // The portal events and their details live in js/event-portal-data.js (shared with the event page's banner).
  var PORTALS = (window.LACMSPortals && window.LACMSPortals.list) || [];
  if (!PORTALS.length) return;

  var MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // "6 November 2026", "Fri 6 Nov 2026", "6-7 November 2026" -> "2026-11-06" (the first day)
  function rowDate(row) {
    var el = row.querySelector('.event-row-date');
    var t = el ? el.textContent.toLowerCase() : '';
    var m = t.match(/(\d{1,2})(?:\s*[-–]\s*\d{1,2})?\s+([a-z]{3,9})\s+(\d{4})/);
    if (!m) return '';
    var mi = -1;
    for (var i = 0; i < 12; i++) if (MONTHS[i].indexOf(m[2].slice(0, 3)) === 0) { mi = i; break; }
    if (mi < 0) return '';
    return m[3] + '-' + (mi < 9 ? '0' : '') + (mi + 1) + '-' + (m[1].length < 2 ? '0' : '') + m[1];
  }

  function findRow(p, rows) {
    var hit = null;
    rows.forEach(function (r) {
      if (hit) return;
      var title = r.querySelector('.event-row-title');
      if (p.match.test((r.id || '') + ' ' + (title ? title.textContent : ''))) hit = r;
    });
    return hit;
  }

  function linkHtml(p) {
    return '<a class="evp-link" href="' + esc(p.href) + '" data-evp>Go to portal <span aria-hidden="true">&rarr;</span></a>';
  }
  function noteHtml(p) { return '<p class="evp-note" data-evp-note>' + esc(p.note) + '</p>'; }


  // The event page for a card that came from the database (its id is the site_events slug); null for a card added here.
  function eventPage(row) {
    if (row.hasAttribute('data-evp-added') || !row.id || !/^[a-z0-9-]+$/.test(row.id)) return null;
    return 'event-album.html?event=' + encodeURIComponent(row.id);
  }

  function makeRow(p) {
    var a = document.createElement('article');
    a.className = 'event-row event-row--past';
    a.id = p.slug;
    a.innerHTML = '<div class="event-row-date">' + esc(p.dateText) + '</div>' +
      '<div><h2 class="event-row-title">' + esc(p.name) + '</h2><p>' + esc(p.summary) + '</p><span class="card-tag">' + esc(p.tag) + '</span></div>' +
      '<div class="event-row-actions"></div>';
    a.setAttribute('data-evp-added', '');
    return a;
  }

  function place(row, p, rows) {
    // before the first dated event that starts after this one; otherwise after the last dated one
    var before = null, lastDated = null;
    rows.forEach(function (r) {
      var d = rowDate(r);
      if (!d) return;
      if (d > p.date && !before) before = r;
      if (d <= p.date) lastDated = r;
    });
    if (before) before.parentNode.insertBefore(row, before);
    else if (lastDated) lastDated.parentNode.insertBefore(row, lastDated.nextSibling);
    else list.appendChild(row);
  }

  // ---- The photo preview: two stacked images crossfading every 3 seconds, only while on screen ----
  var REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var CAM = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.8"/></svg>';
  var ARROW = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="13 6 19 12 13 18"/></svg>';
  function previewHtml(p, page) {
    var label = page ? 'Open the ' + p.name + ' event page: photos, stories and the ' + p.portalName : 'Open the ' + p.portalName;
    return '<a class="ea-card evp-card" href="' + esc(page || p.href) + '" aria-label="' + esc(label) + '" data-evp-card>' +
      '<span class="ea-card-frame"><img class="ea-card-img is-on" src="' + esc(p.photos[0]) + '" alt="" decoding="async" loading="lazy" width="720" height="540"><img class="ea-card-img" alt="" decoding="async"><span class="ea-card-shade" aria-hidden="true"></span></span>' +
      '<span class="ea-card-badge">' + CAM + '<span>' + (page ? 'Recap' : 'Portal') + '</span></span>' +
      (p.photos.length > 1 ? '<span class="ea-card-dots" aria-hidden="true">' + p.photos.map(function (_, i) { return '<span class="ea-card-dot' + (i ? '' : ' is-on') + '"></span>'; }).join('') + '</span>' : '') +
      '<span class="ea-card-cta" aria-hidden="true">' + (page ? 'Open event' : 'Open portal') + ' ' + ARROW + '</span></a>';
  }
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.target.__evpRot) en.target.__evpRot.visible = en.isIntersecting; }); }, { rootMargin: '80px 0px' }) : null;
  function rotate(card, urls, offset) {
    if (card.__evpRot || urls.length < 2 || REDUCED) return;
    var imgs = card.querySelectorAll('.ea-card-img'), dots = card.querySelectorAll('.ea-card-dot');
    var st = card.__evpRot = { visible: !io, hovered: false }, front = 0, index = 0;
    card.addEventListener('mouseenter', function () { st.hovered = true; });
    card.addEventListener('mouseleave', function () { st.hovered = false; });
    if (io) io.observe(card);
    function tick() {
      if (!card.isConnected) return;
      if (st.visible && !st.hovered && !document.hidden) {
        var next = (index + 1) % urls.length, back = imgs[1 - front], pre = new Image();
        pre.onload = function () {
          back.src = pre.src; back.classList.remove('is-on'); void back.offsetWidth; back.classList.add('is-on');
          imgs[front].classList.remove('is-on'); front = 1 - front; index = next;
          for (var d = 0; d < dots.length; d++) dots[d].classList.toggle('is-on', d === index);
        };
        pre.src = urls[next];
      }
      window.setTimeout(tick, 3000);
    }
    window.setTimeout(tick, 3000 + (offset || 0));
  }

  function decorate() {
    var n = 0;
    PORTALS.forEach(function (p) {
      var rows = Array.prototype.slice.call(list.querySelectorAll('.event-row'));
      var row = findRow(p, rows);
      if (!row) { row = makeRow(p); place(row, p, rows); }
      row.classList.add('event-row--portal');
      var col = row.children[1] || row;
      var page = eventPage(row);
      // The title opens the event page too (unless the committee gave it a link of its own)
      var title = row.querySelector('.event-row-title');
      if (page && title && !title.querySelector('a')) {
        var tl = document.createElement('a');
        tl.href = page; tl.className = 'evp-title-link'; tl.setAttribute('data-evp-title', '');
        while (title.firstChild) tl.appendChild(title.firstChild);
        title.appendChild(tl);
        tl.addEventListener('click', function (e) { e.stopPropagation(); });
      }
      // One card: the event's own text, a line on how it went, and a small link to the portal beside its buttons
      if (!row.querySelector('[data-evp-note]')) {
        var tag = col.querySelector('.card-tag');
        if (tag) tag.insertAdjacentHTML('beforebegin', noteHtml(p)); else col.insertAdjacentHTML('beforeend', noteHtml(p));
      }
      if (!row.querySelector('[data-evp]')) {
        var actions = row.querySelector('.event-row-actions');
        if (!actions) { actions = document.createElement('div'); actions.className = 'event-row-actions'; row.appendChild(actions); }
        actions.insertAdjacentHTML('afterbegin', linkHtml(p));
      }
      // The photo preview: the event's own album if it has one, otherwise the portal's photos
      var own = row.querySelector('[data-evp-card]');
      if (row.querySelector('[data-ea-card]')) { if (own) own.remove(); }
      else if (!own && p.photos && p.photos.length) {
        col.insertAdjacentHTML('afterend', previewHtml(p, page));
        own = row.querySelector('[data-evp-card]');
        own.addEventListener('click', function (e) { e.stopPropagation(); });
        rotate(own, p.photos.slice(), n * 900);
      }
      if (row.querySelector('[data-ea-card], [data-evp-card]')) { row.classList.add('ea-has-album', 'ea-has-media'); list.classList.add('ea-list'); }
      n++;
    });
    // A click on the portal link opens the portal, not the card's expand/collapse
    Array.prototype.forEach.call(list.querySelectorAll('[data-evp]'), function (a) {
      if (a.__evp) return; a.__evp = 1;
      a.addEventListener('click', function (e) { e.stopPropagation(); });
    });
    // #unity-cup / #winter-social links land on the card
    var h = window.location.hash.slice(1);
    if (h === 'unity-cup' || h === 'winter-social') { var t = document.getElementById(h); if (t) t.scrollIntoView({ block: 'center' }); }
  }

  decorate();
  document.addEventListener('lacms:events-list-rendered', decorate);
  // js/event-albums.js lays out the list once it knows which events have albums: decorate again after it.
  document.addEventListener('lacms:albums-ready', decorate);
})();
