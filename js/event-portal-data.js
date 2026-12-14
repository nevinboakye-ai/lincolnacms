// Events that had their own event-day portal (the Unity Cup and the Winter Social), in one place.
//
// Used by:
//   * js/event-portals.js on the Events page: the card for each of these events opens its event page
//     (photos, Instagram and the story), with a small "Go to portal" link beside it.
//   * js/event-portal-banner.js on the event page (event-album.html): a banner across the top with the main numbers
//     from the day and a button that opens the full event-day portal.
//
// Each entry:
//   key        short id, also the banner's colour theme (css/event-portal-banner.css: .evb--<key>)
//   slug       the site_events slug the event page uses (migration 151 adds the row if the event isn't there yet).
//              If the committee made the event under another slug, it's found by name with `match` instead.
//   href       the portal
//   data       optional script with the saved results, loaded only on that event's page; build() turns it into the banner
//   fallback   what the banner shows if that script can't be loaded
//
// To give a future event a portal banner, add an entry here and a theme in css/event-portal-banner.css.
(function () {
  'use strict';

  var PORTALS = [
    {
      key: 'unity',
      slug: 'unity-cup',
      href: 'unity-cup.html',
      date: '2026-11-06', dateText: '6 November 2026',
      match: /unity\s*cup|unity-cup/i,
      name: 'LACMS Unity Cup',
      summary: 'Our inter-society football tournament: eight societies, one trophy.',
      tag: 'Sport',
      note: 'Islamic Society won the trophy, beating Black Student Network 4–2 in the final.',
      photos: [1, 2, 3, 4, 5, 6].map(function (n) { return 'Media/Unity%20Cup/preview/unity-' + n + '.webp'; }),
      portalName: 'Unity Cup portal',
      portalWhat: 'Every result, the fixtures, the teams and the awards',
      data: { src: 'js/unity-results-data.js?v=20261109', global: 'UNITY_RESULTS' },
      build: buildUnity,
      fallback: {
        kicker: 'Final results',
        title: 'Islamic Society lift the <em>Unity Cup</em>',
        lede: 'Eight societies, one night of football. Islamic Society beat Black Student Network 4–2 in the final.',
        stats: [
          { n: 8, label: 'societies' },
          { n: 15, label: 'matches' },
          { n: 60, label: 'goals' },
          { n: 100, suffix: '+', label: 'fans' }
        ],
        highlights: [
          { icon: '🏆', label: 'Champions', value: 'Islamic Society' },
          { icon: '⭐', label: 'Player of the Tournament', value: 'Sami' },
          { icon: '👟', label: 'Golden Boot', value: 'Joel Yeboah', extra: '9 goals' }
        ]
      }
    },
    {
      key: 'winter',
      slug: 'winter-social',
      href: 'winter-social.html',
      date: '2026-12-09', dateText: '9 December 2026', bannerDate: '7–9 December 2026',
      match: /winter\s*social|winter-social/i,
      name: 'The LACMS Winter Social',
      summary: 'The final event of semester one: sip & paint, games, prizes and movie night, with the Winter Treasure Hunt the day before.',
      tag: 'Social',
      note: 'Sam won the Winter Treasure Hunt, and the portal now has every winner from the week.',
      photos: ['Media/winter-social/preview/winter-1.webp', 'Media/winter-social/preview/winter-2.webp'],
      portalName: 'Winter Social portal',
      portalWhat: 'The hunt route revealed, every winner and the week in full',
      data: { src: 'js/winter-recap-data.js?v=20261211', global: 'WS_RECAP' },
      build: buildWinter,
      fallback: {
        kicker: 'Semester one finale',
        title: 'That&rsquo;s a wrap on the <em>Winter Social</em>',
        lede: 'Three days to close semester one: a treasure hunt across campus, then sip &amp; paint, games, prizes and movie night in LMS0008.',
        stats: [
          { n: 3, label: 'days of winter' },
          { n: 6, label: 'hunt stops on campus' },
          { n: 125, prefix: '£', label: 'in prizes' },
          { n: 2, label: 'charities supported' }
        ],
        highlights: [
          { icon: '🗺️', label: 'Treasure Hunt winner', value: 'Sam', extra: '£25 gift card' },
          { icon: '🎁', label: 'Giveaway', value: '£100 gift card' },
          { icon: '🎨', label: 'On the night', value: 'Sip & paint, FIFA, karaoke, movie night' }
        ]
      }
    }
  ];

  // ---- Unity Cup: everything worked out from the saved results ----
  function buildUnity(R, fb) {
    if (!R || !R.teams || !R.fixtures) return fb;
    var teams = {};
    R.teams.forEach(function (t) { teams[t.id] = t; });
    var name = function (id) { return teams[id] ? teams[id].name : ''; };
    var played = R.fixtures.filter(function (f) { return f.hs != null && f.as != null; });
    var goals = 0, scorers = {};
    played.forEach(function (f) {
      goals += (+f.hs || 0) + (+f.as || 0);
      (f.goals || []).forEach(function (g) {
        if (g.og || !g.p) return;
        var s = scorers[g.p] || (scorers[g.p] = { name: g.n, n: 0 });
        s.n++;
      });
    });
    var boot = Object.keys(scorers).map(function (k) { return scorers[k]; }).sort(function (a, b) { return b.n - a.n; })[0] || null;
    if (R.awards && R.awards.goldenBootOverride && R.awards.goldenBootOverride.name) boot = { name: R.awards.goldenBootOverride.name, n: R.awards.goldenBootOverride.goals || (boot && boot.n) };
    var champId = R.awards && R.awards.champion;
    var fin = played.filter(function (f) { return /^final$/i.test(f.stage || ''); })[0];
    var champ = name(champId) || (fin ? name(fin.hs > fin.as ? fin.home : fin.away) : '');
    var finalLine = '';
    if (fin && champ) {
      var champHome = fin.home === champId || (!champId && fin.hs > fin.as);
      var hi = champHome ? fin.hs : fin.as, lo = champHome ? fin.as : fin.hs;
      finalLine = ' ' + esc(champ) + ' beat ' + esc(name(champHome ? fin.away : fin.home)) + ' ' + hi + '–' + lo + ' in the final.';
    }
    var potT = R.awards && R.awards.playerOfTournament;
    var attendees = R.event && R.event.attendees;
    var stats = [
      { n: R.teams.length, label: 'societies' },
      { n: played.length, label: played.length === 1 ? 'match' : 'matches' },
      { n: goals, label: 'goals' }
    ];
    if (attendees) stats.push({ n: attendees, suffix: R.event.attendeesPlus ? '+' : '', label: 'fans' });
    var hl = [];
    if (champ) hl.push({ icon: '🏆', label: 'Champions', value: champ });
    if (potT && potT.name) hl.push({ icon: '⭐', label: 'Player of the Tournament', value: potT.name, extra: name(potT.team) });
    if (boot) hl.push({ icon: '👟', label: 'Golden Boot', value: boot.name, extra: boot.n ? boot.n + (boot.n === 1 ? ' goal' : ' goals') : '' });
    return {
      kicker: 'Final results',
      title: champ ? esc(champ) + ' lift the <em>Unity Cup</em>' : fb.title,
      lede: cap(words(R.teams.length)) + ' societies, one night of football.' + finalLine,
      stats: stats,
      highlights: hl.length ? hl : fb.highlights
    };
  }

  // ---- Winter Social: the saved recap (js/winter-recap-data.js) ----
  function buildWinter(R, fb) {
    if (!R) return fb;
    var hunt = R.hunt || {}, night = R.night || {}, raised = R.raised || {};
    var money = function (s) { var m = String(s || '').match(/£\s?(\d+)/); return m ? +m[1] : 0; };
    var prizes = money(hunt.prize) + money(night.giveaway);
    var stats = [
      { n: 3, label: 'days of winter' },
      { n: (hunt.stops || []).length || 6, label: 'hunt stops on campus' }
    ];
    if (hunt.hunters) stats.push({ n: hunt.hunters, label: 'treasure hunters' });
    if (prizes) stats.push({ n: prizes, prefix: '£', label: 'in prizes' });
    if (raised.sickleCell) stats.push({ n: raised.sickleCell, prefix: '£', label: 'raised for sickle cell' });
    if (raised.foodbankItems) stats.push({ n: raised.foodbankItems, label: 'foodbank items' });
    if (stats.length < 4) stats.push({ n: 2, label: 'charities supported' });
    var hl = [];
    if (hunt.winner) hl.push({ icon: '🗺️', label: 'Treasure Hunt winner', value: hunt.winner, extra: hunt.prize ? hunt.prize.replace(/\s*Amazon\s*/i, ' ') : '' });
    var crowned = (night.games || []).filter(function (g) { return g && g.winner; });
    crowned.slice(0, 2).forEach(function (g) { hl.push({ icon: '👑', label: g.title || g.key || 'Winner', value: g.winner }); });
    if (night.giveaway && hl.length < 3) hl.push({ icon: '🎁', label: 'Giveaway', value: night.giveaway.replace(/\s+gift card$/i, ''), extra: 'gift card' });
    if (hl.length < 3) hl.push({ icon: '🎨', label: 'On the night', value: 'Sip & paint, FIFA, karaoke, movie night' });
    return {
      kicker: 'Semester one finale',
      title: fb.title,
      lede: (hunt.winner ? esc(hunt.winner) + ' won the Winter Treasure Hunt, then we closed semester one' : 'We closed semester one') +
        ' with sip &amp; paint, games, prizes and movie night' + (night.venue ? ' in ' + esc(night.venue.split(',')[0]) : '') + '.',
      stats: stats.slice(0, 4),
      highlights: hl.slice(0, 3)
    };
  }

  function words(n) { return ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][n] || String(n); }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // The portal for a site event ({ slug, name }), or null.
  function forEvent(ev) {
    if (!ev) return null;
    for (var i = 0; i < PORTALS.length; i++) {
      var p = PORTALS[i];
      if (ev.slug === p.slug || p.match.test((ev.slug || '') + ' ' + (ev.name || ''))) return p;
    }
    return null;
  }

  window.LACMSPortals = { list: PORTALS, forEvent: forEvent, esc: esc };
})();
