// Events page: each event that had its own portal links to it from its own card, in date order.
//
// The Unity Cup (6 November) and the Winter Social (9 December) each have a portal that is now a look-back
// (unity-cup.html, winter-social.html). Whichever list is showing (the live one from the database, or the
// built-in one), the matching event card gets a portal panel inside it. If an event isn't in the list at all,
// a card for it is added in the right place by date, so the portal always sits in its own part of the year.
//
// To add a portal for a future event, add an entry to PORTALS.
(function () {
  'use strict';

  var list = document.querySelector('[data-events-from-db]');
  if (!list) return;

  var PORTALS = [
    {
      key: 'unity', href: 'unity-cup.html', date: '2026-11-06', dateText: '6 November 2026',
      match: /unity\s*cup|unity-cup/i,
      name: 'LACMS Unity Cup', summary: 'Our inter-society football tournament: eight societies, one trophy.', tag: 'Sport',
      kicker: 'Final results', title: 'Unity Cup portal',
      text: 'Islamic Society are the champions, beating Black Student Network 4–2 in the final. Every result, the top scorers and the awards.',
      chips: ['🏆 Islamic Society', '⭐ Sami, Player of the Tournament', '👟 Joel Yeboah, 9 goals'],
      go: 'See the results', icon: '⚽'
    },
    {
      key: 'winter', href: 'winter-social.html', date: '2026-12-09', dateText: '9 December 2026',
      match: /winter\s*social|winter-social/i,
      name: 'The LACMS Winter Social', summary: 'The final event of semester one: sip & paint, games, prizes and movie night, with the Winter Treasure Hunt the day before.', tag: 'Social',
      kicker: 'That’s a wrap', title: 'Winter Social portal',
      text: 'Sam won the Winter Treasure Hunt. See where all six stops were hidden, every winner from the night and the charities your entry supported.',
      chips: ['🗺️ The hunt, revealed', '🏆 The night’s winners', '❤️ Sickle Cell Society'],
      go: 'Relive the week', icon: '🎁'
    }
  ];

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

  function panelHtml(p) {
    return '<a class="evp evp--' + p.key + '" href="' + esc(p.href) + '" data-evp>' +
      '<span class="evp-glow" aria-hidden="true"></span>' +
      '<span class="evp-ico" aria-hidden="true">' + p.icon + '</span>' +
      '<span class="evp-body"><span class="evp-kicker">' + esc(p.kicker) + '</span><strong class="evp-title">' + esc(p.title) + '</strong>' +
      '<span class="evp-text">' + esc(p.text) + '</span>' +
      '<span class="evp-chips">' + p.chips.map(function (c) { return '<span>' + esc(c) + '</span>'; }).join('') + '</span></span>' +
      '<span class="evp-go">' + esc(p.go) + ' <span aria-hidden="true">&rarr;</span></span></a>';
  }

  function makeRow(p) {
    var a = document.createElement('article');
    a.className = 'event-row event-row--past';
    a.id = p.key === 'unity' ? 'unity-cup' : 'winter-social';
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

  function decorate() {
    PORTALS.forEach(function (p) {
      var rows = Array.prototype.slice.call(list.querySelectorAll('.event-row'));
      var row = findRow(p, rows);
      if (!row) { row = makeRow(p); place(row, p, rows); }
      row.classList.add('event-row--portal');
      if (row.querySelector('[data-evp]')) return;
      var col = row.children[1] || row;
      col.insertAdjacentHTML('beforeend', panelHtml(p));
    });
    // A click on the portal panel opens the portal, not the card's expand/collapse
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
})();
