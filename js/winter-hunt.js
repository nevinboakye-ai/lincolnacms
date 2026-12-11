/* LACMS Winter Treasure Hunt (the Hunt tab of winter-social.html)
   Start at a poster -> sign up -> the first scroll. At each stop, scanning the printed QR strip brings people back here with
   ?cp=<that stop's secret>; they take a photo, and the scroll for their next unchecked stop opens. It's a checklist (migration 145):
   start anywhere, any order. Once all six are checked off, the final scroll says where the gift card is hidden.
   The clues and secrets only ever come from the database (ws_state / ws_hunt_* in migration 140), never from this file. */
(function () {
  'use strict';
  var FX = window.WSFX, WS = window.WS;
  if (!WS) return;
  var esc = FX.esc;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var host = document.getElementById('view-hunt');
  var ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  var COURSES = ['Medicine', 'Pharmacy', 'Nursing', 'Biomedical Science', 'Biology / Life Sciences', 'Psychology', 'Sport & Exercise Science', 'Paramedic Science', 'Other healthcare course', 'Another course'];
  var YEARS = ['Foundation year', 'Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5', 'Postgraduate', 'Staff'];
  var STOP_ICONS = ['🎄', '🌉', '🛗', '🦉', '📚', '🎯', '🩺'];
  var RING = [6, 1, 2, 3, 4, 5]; // the order the scrolls go round (Medical School first), as in ws__ring()
  function foundOf(m) { if (m && m.found && m.found.length) return m.found; var a = []; for (var i = 1; i <= ((m && m.stage) || 0); i++) a.push(i); return a; }
  var sig = '';
  // What's inside the envelopes: one LACMS partner discount strip each (from the Gold member perks list).
  var PARTNERS = [
    { k: 'coffee', n: 'Coffee Aroma', pct: '20%', what: 'off drinks & cakes', note: 'Non-alcoholic drinks and cakes, Mon to Thu', where: '24 Guildhall St' },
    { k: 'tochel', n: 'Exquisitely Tochel', pct: '20%', what: 'off haircuts', note: 'Barber', where: '165 High St' },
    { k: 'hairhub', n: 'Hair Hub UK', pct: '20%', what: 'off hairstyling', note: 'Hair', where: '@hairhubbuk' },
    { k: 'jlinks', n: 'J-Links', pct: '25%', what: 'off hot food', note: 'Plus 5 to 20% off groceries', where: '16 Clasketgate' },
    { k: 'ktlounge', n: 'KTLounge', pct: '20%', what: 'off all services', note: 'Beauty', where: '@ktlounge' },
    { k: 'lizeiastes', n: 'Lizeiastes UK', pct: '20%', what: 'off lashes', note: 'Lashes', where: '@lizeiastesuk' },
    { k: 'tension', n: 'Tension Twisted Realities', pct: '25%', what: 'off everything', note: 'Escape rooms, VR and racing sims, any day', where: '53 Croft St' },
    { k: 'lounge11', n: 'The Lounge 11', pct: '20%', what: 'off nail sets', note: 'Add-ons not included', where: '@lounge11_' }
  ];

  var SCROLL_ART = '<svg class="ws-scroll-art" viewBox="0 0 140 110" aria-hidden="true"><defs><linearGradient id="wsP" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#f8ecd0"/><stop offset="1" stop-color="#e2c68d"/></linearGradient><linearGradient id="wsR" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#9a6a35"/><stop offset="1" stop-color="#3a1f0b"/></linearGradient></defs>' +
    '<rect x="26" y="18" width="88" height="74" rx="4" fill="url(#wsP)"/><g stroke="#b08a52" stroke-width="2" stroke-linecap="round" opacity=".7"><line x1="40" y1="38" x2="100" y2="38"/><line x1="40" y1="48" x2="92" y2="48"/><line x1="40" y1="58" x2="98" y2="58"/><line x1="40" y1="68" x2="80" y2="68"/></g>' +
    '<rect x="16" y="8" width="108" height="14" rx="7" fill="url(#wsR)"/><rect x="16" y="88" width="108" height="14" rx="7" fill="url(#wsR)"/><circle cx="14" cy="15" r="6" fill="#e8c767"/><circle cx="126" cy="15" r="6" fill="#e8c767"/><circle cx="14" cy="95" r="6" fill="#e8c767"/><circle cx="126" cy="95" r="6" fill="#e8c767"/>' +
    '<circle cx="98" cy="74" r="11" fill="#b3161e"/><text x="98" y="79" text-anchor="middle" font-size="12" font-family="Kaushan Script, cursive" fill="#ffd9d0">L</text></svg>';

  function S() { return WS.S; }
  function me() { return WS.S && WS.S.me; }
  function hunt() { return (WS.S && WS.S.hunt) || {}; }
  function liveNow() { var h = hunt(); return !!h.live; }

  // ---------------------------------------------------------------------
  function render(force) {
    var out = html();
    if (!force && out === sig) return;
    sig = out;
    host.innerHTML = out;
    FX.reveal(host);
    var fill = $('.ws-trail-fill', host);
    if (fill) requestAnimationFrame(function () { fill.style.height = fill.getAttribute('data-h'); });
    if (window.WSMap) window.WSMap.animate(host);
    if (WS.ticker) WS.ticker();
    var m = me();
    if (m && m.audio && window.WSScroll) window.WSScroll.preload(m.audio);
  }

  function html() {
    if (WS.recap && WS.recap()) return window.WSRecap.hunt(raceHtml);
    var m = me(), h = hunt(), s = WS.settings(), ph = WS.phase();
    var out = '';
    out += '<div class="ws-hunt-hero ws-rv"><span class="ws-kicker">Tuesday &middot; somewhere on campus</span><h1><small>The LACMS Winter</small>Treasure Hunt</h1>' +
      (window.WSMap ? '<div class="ws-map ws-map--hero"><span class="ws-map-tape" aria-hidden="true"></span>' + window.WSMap.svg() + '</div><p class="ws-map-cap">We&rsquo;ve hidden &pound;25 somewhere on campus. <span>No, we&rsquo;re not telling you where 🤫</span></p>' : SCROLL_ART) +
      '<div class="ws-prize"><i>🎁</i>A &pound;25 gift card for the first to find it</div>';
    if (!WS.ok) {
      out += WS.countHtml(s.hunt_opens_at, 'The hunt begins in');
    } else if (m) {
      out += m.finished_at ? '<p class="ws-p" style="color:#fff">You finished the hunt' + (m.position ? ' in <b>' + ordinal(m.position) + '</b> place' : '') + '. 🎉</p>'
        : '<p class="ws-p" style="color:#fff">Hunting as <b>' + esc(m.name) + '</b> &middot; ' + m.stage + ' of 6 stops checked off</p>';
    } else if (s.hunt_paused) {
      out += '<p class="ws-p" style="color:#fff">The hunt is paused for a moment. Hold tight.</p>';
    } else if (FX.now() < Date.parse(s.hunt_opens_at)) {
      out += WS.countHtml(s.hunt_opens_at, 'The hunt begins in');
    } else if (liveNow()) {
      out += WS.countHtml(s.hunt_closes_at, 'The hunt closes in') + '<div style="margin-top:16px"><button type="button" class="ws-btn ws-btn--gold ws-btn--block ws-shine" data-join>Begin the treasure hunt</button>' +
        '<button type="button" class="ws-linkbtn" style="margin-top:8px;color:#d7f7e4" data-resume>Already started on another phone?</button></div>';
    } else {
      out += '<p class="ws-p" style="color:#fff">The hunt has closed. Thank you to everyone who took part!</p>';
    }
    if (!m) out += '<button type="button" class="ws-btn ws-btn--ghost ws-btn--block" style="margin-top:12px;color:#fff;border-color:rgba(255,255,255,.35)" data-practice>🎮 Try a practice round</button>';
    out += '</div>';
    out += WS.setupNote();

    if (h.claimed && !(m && m.position === 1)) {
      out += '<div class="ws-claimed ws-rv" style="margin-top:14px"><i>🏆</i><div><b>The treasure has been found!</b><span>' + esc(h.claimed.name) + ' (' + esc(h.claimed.course) + ') reached the final stop first. ' + (m && !m.finished_at ? 'You can still finish the trail for glory.' : '') + '</span></div></div>';
    }

    if (m) out += myHuntHtml(m);
    else out += howHtml(ph);

    out += prizesHtml(m);
    out += raceHtml();
    out += '<p class="ws-foot">Stuck, or found something odd? Message us on Instagram or email <a href="mailto:acms@lincolnsu.com">acms@lincolnsu.com</a>.</p>';
    return out;
  }

  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

  function howHtml(ph) {
    var s = WS.settings();
    var when = esc(FX.time(s.hunt_opens_at)) + ' on ' + esc(FX.weekday(s.hunt_opens_at));
    var tips = [
      { i: '📱', t: 'Tap &ldquo;Begin&rdquo;, or scan any strip', d: 'From ' + when + '. Pop in your name and uni email and you&rsquo;re in. Found a strip first? Start there, it counts.', x: 'easy part ✓' },
      { i: '📜', t: 'Read your scroll', d: 'It&rsquo;s a riddle about a spot on campus. LACMS reads it out too.', x: 'think, think…' },
      { i: '✅', t: 'Find it. Scan it. Tick it off.', d: 'Scan the LACMS strip, snap a selfie, and that stop is checked off. Your next scroll opens straight away.', x: 'grab an envelope! 📩' },
      { i: '🏆', t: 'Check off all 6. Then race.', d: 'Any order you like. Tick off all six and the final scroll tells you where the &pound;25 gift card is hidden. First one there keeps it.', x: 'run. (safely)' }
    ];
    return '<section class="ws-sec"><div class="ws-sec-head ws-rv"><div><span class="ws-kicker">How it works</span><h2 class="ws-h2">Easier than your exams. <span class="ws-script">Promise.</span></h2></div></div>' +
      '<div class="ws-parch ws-rv"><ol class="ws-quest">' +
      tips.map(function (t, i) {
        return '<li style="--d:' + i + '"><span class="ws-quest-n" aria-hidden="true">' + t.i + '<i>' + (i + 1) + '</i></span><div><b>' + t.t + '</b><span>' + t.d + '</span><em>' + t.x + '</em></div></li>';
      }).join('') +
      '<li class="ws-quest-end" aria-hidden="true"><span class="ws-quest-x">✕</span><div><b>&pound;25</b><span>marks the spot</span></div></li>' +
      '</ol></div>' +
      '<div class="ws-card ws-rv" style="margin-top:12px"><div class="ws-help"><i>📜</i><p><b>House rules.</b> One entry each, with your uni email. Follow <b>@lincolnacms</b> and like the Winter Social post. Leave every strip where you found it (no sabotage). Stuck? LACMS sends a hint.</p></div></div>' +
      (ph === 'promo' ? '<div class="ws-card ws-rv"><div class="ws-help"><i>⏰</i><p><b>Starts ' + esc(FX.day(s.hunt_opens_at)) + ' at ' + esc(FX.time(s.hunt_opens_at)) + '.</b> Come back to this page then, or scan any hunt poster.</p></div></div>' : '') +
      '</section>';
  }

  // The prizes: the gift card at the end, and a partner envelope at every stop.
  function prizesHtml(m) {
    var got = m ? Math.min(6, m.stage) : 0;
    var strips = PARTNERS.map(function (p, i) {
      return '<li class="ws-strip" style="--r:' + ((i % 2 ? 1 : -1) * (1 + (i % 3))) + 'deg">' +
        '<div class="ws-strip-band">LACMS Treasure Hunt perk</div>' +
        '<div class="ws-strip-body"><img src="Media/winter-social/partners/' + p.k + '.webp" alt="" width="400" height="300">' +
        '<div><b class="ws-strip-pct">' + p.pct + '</b><span class="ws-strip-what">' + esc(p.what) + '</span></div></div>' +
        '<div class="ws-strip-foot"><b>' + esc(p.n) + '</b><small>' + esc(p.note) + '</small><small>📍 ' + esc(p.where) + '</small></div></li>';
    }).join('');
    return '<section class="ws-sec"><div class="ws-sec-head ws-rv"><div><span class="ws-kicker">The loot</span><h2 class="ws-h2">Everyone who hunts <span class="ws-script">wins something</span></h2></div></div>' +
      '<div class="ws-loot ws-rv">' +
      '<div class="ws-loot-main"><span class="ws-loot-ico" aria-hidden="true">🎁</span><div><b>The treasure: a &pound;25 gift card</b><span>Check off all six stops and the final scroll shows where it&rsquo;s hidden. First hunter there keeps it.</span></div></div>' +
      '<div class="ws-envelope"><div class="ws-envelope-art" aria-hidden="true"><span class="ws-env-back"></span><span class="ws-env-slip"></span><span class="ws-env-front"></span><span class="ws-env-seal">L</span></div>' +
      '<div><b>Psst&hellip; an envelope at every stop 📩</b><span>Inside: a discount strip from one of our Lincoln business partners. These are usually for LACMS Gold members only. <strong>Today, they&rsquo;re for anyone who finds a stop.</strong></span>' +
      (m ? '<em>' + (got ? 'You&rsquo;ve passed ' + got + ' stop' + (got === 1 ? '' : 's') + '. Did you grab your envelope' + (got === 1 ? '' : 's') + '?' : 'Your first envelope is waiting at stop 1.') + '</em>' : '') + '</div></div>' +
      '</div>' +
      '<p class="ws-p ws-rv" style="margin:16px 2px 10px">What could be inside <span aria-hidden="true">👇</span> <small class="ws-swipe">swipe</small></p>' +
      '<ul class="ws-strips ws-rv" aria-label="Partner discounts in the envelopes">' + strips + '</ul>' +
      '<div class="ws-card ws-rv" style="margin-top:12px"><div class="ws-help"><i>🧾</i><p><b>How to use your strip.</b> Show it when you pay or book. Up to 25% off, all around Lincoln. One envelope each per stop, so there&rsquo;s enough for everyone. The details are printed on each strip.</p></div></div>' +
      '</section>';
  }

  function myHuntHtml(m) {
    var out = '';
    var scrollNo = ROMAN[m.stage] || 'VII';
    if (m.finished_at) {
      out += '<section class="ws-sec ws-rv"><div class="ws-card" style="text-align:center;border-color:rgba(232,199,103,.55);background:radial-gradient(120% 120% at 50% 0%,rgba(232,199,103,.25),rgba(232,199,103,.04))">' +
        '<div style="font-size:3.2rem">' + (m.beaten ? '🎖️' : '🏆') + '</div>' +
        '<h2 class="ws-h2" style="margin-top:6px">' + (m.beaten ? 'All six checked off!' : 'All six checked off. Go, go, go!') + '</h2>' +
        '<p class="ws-p">' + (m.beaten
          ? '<b>Someone has already won the gift card</b>, so the treasure&rsquo;s gone this time. But you found every LACMS stop, which is legendary. Enjoy your partner envelopes, and come tell us about it at the Winter Social.'
          : 'You&rsquo;re the first to tick off every stop! Open the final scroll: it tells you where the &pound;25 gift card is hidden. Grab it, then show this screen to the committee. Merry Christmas!') + '</p>' +
        '<p class="ws-small" style="margin-top:10px">Finished ' + esc(FX.day(m.finished_at)) + ' at ' + esc(FX.time(m.finished_at)) + ' &middot; time taken ' + esc(FX.dur(Date.parse(m.finished_at) - Date.parse(m.started_at))) + '</p>' +
        '<button type="button" class="ws-btn ws-btn--gold ws-btn--block" style="margin-top:14px" data-open-scroll>' + (m.beaten ? 'Read your note from LACMS' : '📜 Open the final scroll') + '</button></div></section>';
    } else {
      var first = String(m.clue || '').split('\n')[0] || '';
      out += '<button type="button" class="ws-scanbtn ws-rv" style="margin:14px 0 0" data-scan><span class="ws-scanbtn-ico" aria-hidden="true"><i></i><i></i><i></i><i></i>📷</span><span><b>Found the spot? Scan the strip</b><small>Opens the camera right here. No need to leave the page.</small></span></button>';
      out += '<section class="ws-sec ws-rv"><div class="ws-clue-card"><span class="ws-kicker">Scroll ' + scrollNo + ' of VII &middot; your next stop to check off</span>' +
        '<h3>' + esc(m.clue_title || 'Your next clue') + '</h3><p>&ldquo;' + esc(first) + '&hellip;&rdquo;</p>' +
        '<div class="ws-clue-actions"><button type="button" class="ws-btn ws-btn--red ws-btn--block" data-open-scroll>📜 Open the scroll</button></div>' + hintHtml(m) + '</div></section>';
    }
    // The checklist: what they've ticked off (in the order they found them), the stop their scroll points to, the rest, then the treasure
    var found = foundOf(m), places = m.places_done || [];
    var pct = m.finished_at ? 100 : Math.round((found.length / 6) * 100);
    var rest = RING.filter(function (k) { return found.indexOf(k) === -1 && k !== m.target; });
    var rows = '';
    found.forEach(function (k, n) {
      rows += '<li class="ws-stop is-done"><span class="ws-stop-dot" aria-hidden="true">' + STOP_ICONS[k] + '</span><div><b>' + esc(String(places[n] || 'Stop ' + k).split(':')[0]) + '</b><small>✓ Checked off</small></div></li>';
    });
    if (!m.finished_at && m.target) rows += '<li class="ws-stop is-next"><span class="ws-stop-dot" aria-hidden="true">?</span><div><b>Your next stop</b><small>Where your LACMS scroll points</small></div></li>';
    rest.forEach(function () { rows += '<li class="ws-stop is-locked"><span class="ws-stop-dot" aria-hidden="true">🔒</span><div><b>A mystery stop</b><small>Its scroll opens later</small></div></li>'; });
    rows += '<li class="ws-stop is-prize' + (m.finished_at ? (m.beaten ? ' is-done' : ' is-next') : ' is-locked') + '"><span class="ws-stop-dot" aria-hidden="true">🎁</span><div><b>The treasure</b><small>' +
      (m.finished_at ? (m.beaten ? 'Already claimed by another hunter' : 'Your final scroll shows where it is') : 'Unlocks when all six are checked off') + '</small></div></li>';
    out += '<section class="ws-sec"><div class="ws-sec-head ws-rv"><div><span class="ws-kicker">Your checklist</span><h2 class="ws-h2">' + found.length + ' of 6 checked off</h2>' +
      '<p class="ws-p">Any order you like. Scan any strip you find and it counts.</p></div></div>' +
      (window.WSMap ? '<div class="ws-map ws-map--trail ws-rv">' + window.WSMap.svg({ stage: found.length, finished: !!m.finished_at }) + '</div>' : '') +
      '<div class="ws-card ws-rv"><ol class="ws-trail"><li class="ws-trail-fill" aria-hidden="true" style="height:0" data-h="calc((100% - 52px) * ' + (pct / 100) + ')"></li>' + rows;
    out += '</ol></div></section>';
    if (m.flagged) out += '<div class="ws-card" style="border-color:rgba(239,90,95,.5)"><p class="ws-p">The committee has paused your entry. Please get in touch with us.</p></div>';
    return out;
  }

  function hintHtml(m) {
    if (!m.has_hint) return '';
    if (m.hint) return '<div class="ws-hint"><b>LACMS hint:</b> ' + esc(m.hint) + '</div>';
    if (m.hint_in > 0) {
      var at = new Date(FX.now() + m.hint_in * 1000).toISOString();
      if (!hintAt[m.stage]) hintAt[m.stage] = at;
      return '<div class="ws-hint">Stuck? A hint unlocks in <b data-hint-count="' + esc(hintAt[m.stage]) + '">' + esc(FX.dur(m.hint_in * 1000)) + '</b>.</div>';
    }
    return '<button type="button" class="ws-btn ws-btn--ghost ws-btn--block" style="margin-top:10px;color:#5a1a14;border-color:rgba(139,26,32,.35);background:rgba(139,26,32,.06)" data-hint>💡 Ask LACMS for a hint</button>';
  }
  var hintAt = {};

  function raceHtml() {
    var Sx = S(), race = Sx && Sx.race, h = hunt();
    if (!Sx || !WS.settings().public_race || !race || !race.length) return '';
    var rows = race.slice(0, 12).map(function (r, i) {
      var pips = ''; for (var k = 1; k <= 6; k++) pips += '<i class="' + (k <= r.stage ? (k === 6 ? 'prize' : 'on') : '') + '"></i>';
      var ini = String(r.n || '?').slice(0, 1).toUpperCase();
      return '<div class="ws-runner' + (r.me ? ' is-me' : '') + '"><span class="rk">' + (r.pos ? (r.pos === 1 ? '🏆' : r.pos) : i + 1) + '</span><span class="av av-' + ((r.col || 0) % 8) + '">' + esc(ini) + '</span>' +
        '<span class="nm"><b>' + esc(r.n) + (r.me ? ' (you)' : '') + '</b><small>' + esc(r.c) + ' &middot; ' + (r.pos ? 'finished' : r.stage + '/6 checked off &middot; ' + esc(FX.ago(r.at))) + '</small></span><span class="ws-pips" aria-label="' + r.stage + ' of 6 stops">' + pips + '</span></div>';
    }).join('');
    return '<section class="ws-sec"><div class="ws-sec-head ws-rv"><div><span class="ws-kicker"><span class="ws-live-pill" style="padding:3px 9px;font-size:.62rem;margin-right:6px">Live</span>The race</span><h2 class="ws-h2">' + (h.players || 0) + ' hunter' + (h.players === 1 ? '' : 's') + ' on the trail</h2>' +
      (h.finished ? '<p class="ws-p">' + h.finished + ' finished so far</p>' : '') + '</div></div><div class="ws-race ws-rv">' + rows + '</div></section>';
  }

  // ---------------------------------------------------------------------
  // Opening the scroll
  function openScroll(opts) {
    var m = me(); if (!m || !window.WSScroll) return;
    opts = opts || {};
    var isEnd = !!m.finished_at, beaten = isEnd && !!m.beaten;
    var clue = m.clue || '';
    if (beaten) clue = 'Ho ho ho! You made it, my persistent elf!\nSix stops checked off, and you saw it through.\nBut someone got there first and the gift card&rsquo;s been won,\nso the treasure&rsquo;s gone, but look what you&rsquo;ve done!\n\nSo hold your head high and come celebrate:\nthe Winter Social awaits, and it&rsquo;s going to be great!';
    window.WSScroll.open({
      kicker: beaten ? 'All six checked off' : isEnd ? 'Scroll VII of VII &middot; the final scroll'.replace('&middot;', '·') : 'Scroll ' + (ROMAN[m.stage] || '') + ' of VII',
      title: beaten ? 'Someone Beat You To It!' : (m.clue_title || 'Your clue'),
      clue: clue.replace(/&rsquo;/g, '’'),
      audio: beaten ? null : m.audio,
      sealTitle: opts.sealTitle || (isEnd ? 'LACMS left you a note' : 'A scroll from LACMS'),
      sealText: opts.sealText || 'Tap the seal to open it',
      autoOpen: !!opts.autoOpen,
      closeLabel: beaten ? 'Close' : 'Got it. Let&rsquo;s go!'.replace('&rsquo;', '’'),
      onClose: function () { if (isEnd && opts.celebrate) { FX.confetti(); FX.chime('win'); } }
    });
  }

  // ---------------------------------------------------------------------
  // Joining / resuming
  function joinSheet(after) {
    var s = WS.settings();
    var sh = FX.sheet('<span class="ws-kicker">The Winter Treasure Hunt</span><h2>Join the hunt</h2><p class="ws-p">So we can find you if you win. Your first name and course appear on the live race board.</p>' +
      '<form class="ws-form" novalidate>' +
      '<label class="ws-field"><span>Full name</span><input class="ws-input" name="name" autocomplete="name" maxlength="60" required placeholder="e.g. Ama Mensah"></label>' +
      '<label class="ws-field"><span>Course</span><select class="ws-select" name="course" required><option value="">Choose your course</option>' + COURSES.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('') + '</select></label>' +
      '<label class="ws-field"><span>Year group</span><select class="ws-select" name="year" required><option value="">Choose your year</option>' + YEARS.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('') + '</select></label>' +
      '<label class="ws-field"><span>University email</span><input class="ws-input" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="254" required placeholder="12345678@students.lincoln.ac.uk"></label>' +
      '<div class="ws-igbox"><div class="ws-igbox-head"><span class="ws-ig-logo" aria-hidden="true"></span><div><b>To be eligible</b><small>Follow us and like the Winter Social post. We check the winner&rsquo;s account before handing over the prize.</small></div></div>' +
      '<div class="ws-igbtns"><a class="ws-btn ws-btn--ghost ws-btn--sm" href="https://www.instagram.com/lincolnacms/" target="_blank" rel="noopener">1. Follow @lincolnacms</a><a class="ws-btn ws-btn--ghost ws-btn--sm" href="' + esc(s.ig_post_url || 'https://www.instagram.com/lincolnacms/') + '" target="_blank" rel="noopener">2. Like the post ❤️</a></div>' +
      '<label class="ws-field" style="margin-top:12px"><span>Your Instagram username</span><input class="ws-input" name="ig" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="60" required placeholder="@yourname"></label>' +
      '<label class="ws-check" style="margin-top:10px"><input type="checkbox" name="igok" required' + (FX.ls.get('ws-ig-follow') === 'yes' ? ' checked' : '') + '><span>I follow @lincolnacms and I&rsquo;ve liked the Winter Social post.</span></label></div>' +
      '<label class="ws-check"><input type="checkbox" name="ok" required><span>I agree to my first name, course and progress showing on the live race, and to the committee seeing my check-in photos and email to run the hunt. These are deleted after the prize is handed over.</span></label>' +
      '<p class="ws-err" data-err></p><button type="submit" class="ws-btn ws-btn--gold ws-btn--block">Start hunting 🎄</button>' +
      '<button type="button" class="ws-linkbtn" data-to-resume>Already started on another phone?</button></form>', { label: 'Join the treasure hunt' });
    var f = $('form', sh.el), err = $('[data-err]', sh.el);
    $('[data-to-resume]', sh.el).addEventListener('click', function () { sh.close(); window.setTimeout(function () { resumeSheet(after); }, 300); });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = f.name.value.trim(), course = f.course.value, year = f.year.value, email = f.email.value.trim().toLowerCase();
      if (name.length < 2) { err.textContent = 'Add your name.'; f.name.focus(); return; }
      if (!course) { err.textContent = 'Choose your course.'; return; }
      if (!year) { err.textContent = 'Choose your year.'; return; }
      if (!/^[a-z0-9._%+-]+@(students\.)?lincoln\.ac\.uk$/.test(email)) { err.textContent = 'Use your University of Lincoln email (it ends in @students.lincoln.ac.uk).'; f.email.focus(); return; }
      var ig = f.ig.value.trim().toLowerCase().replace(/^@+/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/.*$/, '');
      if (!/^[a-z0-9._]{1,30}$/.test(ig)) { err.textContent = 'Add your Instagram username (the one you follow us with).'; f.ig.focus(); return; }
      if (!f.igok.checked) { err.textContent = 'Follow @lincolnacms and like the Winter Social post, then tick the box.'; return; }
      if (!f.ok.checked) { err.textContent = 'Tick the box to agree, then you&rsquo;re in.'.replace('&rsquo;', '’'); return; }
      var btn = $('button[type="submit"]', f); btn.classList.add('is-busy'); err.textContent = '';
      var tok = FX.randKey(24);
      FX.unlockAudio();
      FX.rpc('ws_hunt_join', { p_name: name, p_course: course, p_year: year, p_email: email, p_token: tok, p_instagram: ig }).then(function (r) {
        btn.classList.remove('is-busy');
        if (r.data && r.data.ok) {
          saveToken(tok, r.data.me);
          sh.close();
          FX.buzz([12, 40, 12]); FX.chime('magic');
          window.setTimeout(function () { if (after) after(); else openScroll({ sealTitle: 'Your first scroll', sealText: 'Tap the seal to begin the hunt' }); }, 420);
          return;
        }
        var k = r.data && r.data.error;
        err.textContent = ({
          email: 'Use your University of Lincoln email (it ends in @students.lincoln.ac.uk).',
          instagram: 'Add your Instagram username (the one you follow us with).',
          already_joined: 'That email has already joined. Tap “Already started on another phone?” below to carry on.',
          closed: FX.now() < Date.parse(s.hunt_opens_at) ? 'The hunt opens ' + FX.day(s.hunt_opens_at) + ' at ' + FX.time(s.hunt_opens_at) + '.' : 'The hunt isn’t open right now.',
          not_ready: 'LACMS is still hiding the scrolls. Try again in a few minutes.',
          name: 'Add your name.', course: 'Choose your course.', year: 'Choose your year.'
        })[k] || (r.network ? 'No connection. Check your signal and try again.' : 'That didn’t work. Try again.');
      });
    });
  }
  function resumeSheet(after) {
    var sh = FX.sheet('<span class="ws-kicker">Welcome back</span><h2>Carry on your hunt</h2><p class="ws-p">Using a different phone, or cleared your browser? Enter the email and first name you joined with.</p>' +
      '<form class="ws-form" novalidate><label class="ws-field"><span>University email</span><input class="ws-input" name="email" type="email" inputmode="email" autocapitalize="off" autocomplete="email" required></label>' +
      '<label class="ws-field"><span>First name</span><input class="ws-input" name="name" autocomplete="given-name" required></label>' +
      '<p class="ws-err" data-err></p><button type="submit" class="ws-btn ws-btn--gold ws-btn--block">Carry on</button></form>', { label: 'Carry on your hunt' });
    var f = $('form', sh.el), err = $('[data-err]', sh.el);
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = $('button[type="submit"]', f); btn.classList.add('is-busy'); err.textContent = '';
      var tok = FX.randKey(24);
      FX.rpc('ws_hunt_resume', { p_email: f.email.value.trim(), p_name: f.name.value.trim(), p_token: tok }).then(function (r) {
        btn.classList.remove('is-busy');
        if (r.data && r.data.ok) { saveToken(tok, r.data.me); sh.close(); FX.toast('Welcome back, ' + r.data.me.name + '!'); if (after) window.setTimeout(after, 400); return; }
        err.textContent = r.network ? 'No connection. Try again.' : 'We couldn’t find a hunter with that email and first name.';
      });
    });
  }
  function saveToken(tok, m) {
    WS.token = tok; FX.ls.set('ws-token', tok);
    if (!WS.S) WS.S = { settings: WS.settings(), hunt: {}, games: [] };
    WS.S.me = WS.tidyMe(m);
    render(true);
    WS.renderView && (WS.sig.home = null, WS.renderView('home'));
    WS.load();
  }

  // ---------------------------------------------------------------------
  // Arriving at a stop (?cp=...)
  function handleCheckpoint() {
    var secret = (WS.params.cp || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!secret) return;
    try { history.replaceState(null, '', location.pathname + '#hunt'); } catch (e) { /* ignore */ }
    WS.params.cp = '';
    // A strip still up after the week is over: no scan, just a friendly note and the look-back.
    if (WS.recap && WS.recap()) {
      FX.sheet('<div class="ws-arrive"><div class="ws-arrive-badge" aria-hidden="true">🗺️</div><h2>You found a hunt stop!</h2><p class="ws-p">The Winter Treasure Hunt has finished and the treasure has been found. Thanks for looking, and see where all six stops were.</p>' +
        '<button type="button" class="ws-btn ws-btn--gold ws-btn--block" style="margin-top:16px" data-close>See the hunt, revealed</button></div>', { label: 'The hunt is over' });
      return;
    }
    FX.rpc('ws_hunt_scan', { p_token: WS.token || null, p_secret: secret }).then(function (r) {
      var d = r.data;
      if (!d) { FX.toast(r.network ? 'No connection. Scan the code again when you have signal.' : 'Something went wrong. Scan again.', true); return; }
      if (!d.ok) {
        if (d.error === 'no_player') {
          var sh = FX.sheet('<div class="ws-arrive"><div class="ws-arrive-badge" aria-hidden="true">🗺️</div><h2>You found a hunt stop!</h2><p class="ws-p">' +
            'You haven&rsquo;t joined the hunt yet. Join now and this stop is the first one you check off.' + '</p>' +
            '<div style="display:grid;gap:10px;margin-top:16px"><button type="button" class="ws-btn ws-btn--gold ws-btn--block" data-j>Join the hunt</button><button type="button" class="ws-btn ws-btn--ghost ws-btn--block" data-r>I&rsquo;ve already joined</button></div></div>', { label: 'Hunt stop' });
          $('[data-j]', sh.el).addEventListener('click', function () { sh.close(); window.setTimeout(function () { joinSheet(function () { WS.params.cp = secret; handleCheckpoint(); }); }, 300); });
          $('[data-r]', sh.el).addEventListener('click', function () { sh.close(); window.setTimeout(function () { resumeSheet(function () { WS.params.cp = secret; handleCheckpoint(); }); }, 300); });
          return;
        }
        if (d.error === 'closed') { FX.toast('The hunt isn’t open right now.', true); return; }
        FX.toast('That code isn’t part of the hunt.', true); return;
      }
      if (d.status === 'done') { FX.toast('You’ve already checked off this stop ✓ Follow your scroll to the next one.'); return; }
      if (d.status === 'ahead') {
        FX.sheet('<div class="ws-arrive"><div class="ws-arrive-badge" style="background:radial-gradient(circle at 40% 30%,#e0363d,#6e1015)" aria-hidden="true">🤫</div><h2>Not so fast!</h2><p class="ws-p">This is stop ' + d.stage + ', but you&rsquo;re still looking for stop ' + (d.mine + 1) + '. LACMS says the stops must be found in order. Solve your current scroll first.</p>' +
          '<button type="button" class="ws-btn ws-btn--gold ws-btn--block" style="margin-top:16px" data-close>Back to my clue</button></div>', { label: 'Wrong stop' });
        FX.buzz([30, 50, 30]);
        return;
      }
      arriveSheet(secret, d);
    });
  }

  function arriveSheet(secret, d) {
    var blob = null, isFinal = !!d.final, photoNeeded = d.photo_required !== false;
    FX.chime('magic'); FX.buzz([15, 50, 15, 50, 30]);
    var sh = FX.sheet('<div class="ws-arrive"><div class="ws-arrive-badge' + (isFinal ? ' is-final' : '') + '" aria-hidden="true">' + (isFinal ? '🏆' : STOP_ICONS[d.stage] || '⭐') + '</div>' +
      '<span class="ws-kicker">' + (d.count ? 'Stop ' + d.count + ' of 6 checked off' : 'You found a stop') + '</span><h2>' + (isFinal ? 'That&rsquo;s all six!' : 'You found it!') + '</h2>' +
      '<p class="ws-p">' + (isFinal ? 'Snap a photo here to tick off your last stop, and the final scroll unrolls: it says where the gift card is hidden.' : 'Prove you made it: take a selfie here, or a photo of the spot. Then it&rsquo;s ticked off and your next scroll unrolls.') + '</p>' +
      '<div class="ws-photo-pick" data-pick><label><input type="file" accept="image/*" capture="user" data-file><span>🤳</span>Take a selfie</label><label><input type="file" accept="image/*" capture="environment" data-file><span>📸</span>Photo of the spot</label></div>' +
      ('<div class="ws-env-note"><span aria-hidden="true">📩</span><p><b>Grab an envelope while you&rsquo;re here.</b> There&rsquo;s a partner discount inside. One each, please!</p></div>') +
      '<div data-prev></div><div class="ws-progress" data-prog hidden><i></i></div><p class="ws-err" data-err></p>' +
      '<button type="button" class="ws-btn ws-btn--gold ws-btn--block" style="margin-top:14px" data-go disabled>' + (isFinal ? 'Unlock the final scroll 🏆' : 'Tick it off &amp; unlock my next scroll 📜') + '</button>' +
      (photoNeeded ? '' : '<button type="button" class="ws-linkbtn" data-skip>Skip the photo</button>') + '</div>', { label: 'You found stop ' + d.stage });
    var go = $('[data-go]', sh.el), err = $('[data-err]', sh.el), prog = $('[data-prog]', sh.el);
    $$('[data-file]', sh.el).forEach(function (inp) {
      inp.addEventListener('change', function () {
        var file = inp.files && inp.files[0]; if (!file) return;
        err.textContent = '';
        FX.shrinkPhoto(file, 1600).then(function (b) {
          blob = b;
          $('[data-pick]', sh.el).style.display = 'none';
          $('[data-prev]', sh.el).innerHTML = '<div class="ws-photo-prev"><img alt="Your photo at stop ' + d.stage + '" src="' + URL.createObjectURL(b) + '"><span class="ws-polaroid-cap">Stop ' + d.stage + ' ✓</span><button type="button" class="ws-btn ws-btn--ghost ws-btn--sm ws-retake" data-retake>Retake</button></div>';
          go.disabled = false; FX.chime('ok');
        }, function () { err.textContent = 'That photo couldn’t be read. Try again.'; });
      });
    });
    sh.el.addEventListener('click', function (e) {
      if (e.target.closest('[data-retake]')) { blob = null; go.disabled = true; $('[data-prev]', sh.el).innerHTML = ''; $('[data-pick]', sh.el).style.display = ''; }
      if (e.target.closest('[data-skip]')) submit(true);
    });
    go.addEventListener('click', function () { submit(false); });
    function submit(skip) {
      if (!blob && !skip) { err.textContent = 'Take a photo first.'; return; }
      go.classList.add('is-busy'); err.textContent = '';
      FX.unlockAudio();
      var up = skip ? Promise.resolve({ path: null }) : (prog.hidden = false, $('i', prog).style.width = '35%', FX.upload('winter-hunt', 'c', blob));
      up.then(function (u) {
        if (u.error) throw u.error;
        $('i', prog).style.width = '80%';
        return FX.rpc('ws_hunt_checkin', { p_token: WS.token, p_secret: secret, p_photo: u.path });
      }).then(function (r) {
        go.classList.remove('is-busy'); $('i', prog).style.width = '100%';
        if (r && r.data && r.data.ok) {
          WS.S.me = WS.tidyMe(r.data.me);
          sh.close();
          render(true);
          WS.load();
          if (isFinal) {
            window.setTimeout(function () { FX.confetti(); FX.chime('win'); FX.buzz([30, 60, 30, 60, 80]); }, 350);
            window.setTimeout(function () { openScroll({ sealTitle: WS.S.me.beaten ? 'You checked off all six!' : 'The final scroll!', sealText: WS.S.me.beaten ? 'Tap the seal for your note' : 'Tap the seal: it says where the gift card is', celebrate: true }); }, 1500);
          } else {
            window.setTimeout(function () { openScroll({ sealTitle: 'Scroll ' + (ROMAN[r.data.me.stage] || '') + ' unlocked', sealText: 'Tap the seal for your next clue' }); }, 380);
          }
          return;
        }
        var k = r && r.data && r.data.error;
        err.textContent = ({ photo_needed: 'Add a photo first.', missing_photo: 'The photo didn’t arrive. Try again.', bad_photo: 'Try a different photo.', ahead: 'This isn’t your next stop.', closed: 'The hunt has closed.', no_player: 'We lost track of your hunt. Use “Already started on another phone?” on the Hunt page.' })[k] ||
          (r && r.network ? 'No connection. Hold on to this screen and try again when you have signal.' : 'That didn’t go through. Try again.');
      }).catch(function () { go.classList.remove('is-busy'); prog.hidden = true; err.textContent = 'The photo didn’t upload. Check your signal and try again.'; });
    }
  }

  // ---------------------------------------------------------------------
  host.addEventListener('click', function (e) {
    if (e.target.closest('[data-join]')) { FX.chime('tap'); joinSheet(); return; }
    if (e.target.closest('[data-resume]')) { resumeSheet(); return; }
    if (e.target.closest('[data-open-scroll]')) { FX.unlockAudio(); openScroll(); return; }
    var hb = e.target.closest('[data-hint]');
    if (hb) {
      hb.classList.add('is-busy');
      FX.rpc('ws_hunt_hint', { p_token: WS.token }).then(function (r) {
        hb.classList.remove('is-busy');
        if (r.data && r.data.ok) { WS.S.me = WS.tidyMe(r.data.me); FX.chime('magic'); render(true); return; }
        FX.toast(r.data && r.data.error === 'too_soon' ? 'LACMS says: give it a little longer!' : 'Couldn’t get a hint right now.', true);
      });
    }
  });

  WS.hunt = { saveToken: saveToken, openScroll: openScroll, render: render, checkpoint: function (secret) { WS.params.cp = secret; handleCheckpoint(); } };
  WS.views.hunt = {
    render: render,
    onEnter: function () { },
    afterWelcome: handleCheckpoint
  };
  render();
})();
