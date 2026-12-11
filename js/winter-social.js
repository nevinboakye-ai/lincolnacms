/* LACMS Winter Social portal (winter-social.html)
   One page, five tabs (Home, Hunt, Games, Give, Your say), built for phones first.
   Everything comes from one database call, ws_state (migration 140), refreshed every few seconds while the page is open.
   The page changes with the days: Monday is the countdown, Tuesday the Winter Treasure Hunt, Wednesday the social itself,
   and afterwards feedback and the winners. The treasure hunt itself lives in winter-hunt.js. */
(function () {
  'use strict';
  var FX = window.WSFX;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = FX.esc;

  var JUSTGIVING = 'https://www.justgiving.com/page/lincoln-african-caribbean-medical-society-1?utm_medium=FA&utm_source=CL';
  var MAPS = 'https://www.google.com/maps/search/?api=1&query=Ross+Lucas+Medical+Sciences+Building+University+of+Lincoln';
  // Used until the database answers (and if it never does), so the page still says the right thing.
  var DEFAULTS = {
    hunt_opens_at: '2026-12-08T12:00:00Z', hunt_closes_at: '2026-12-08T21:00:00Z', hunt_paused: false,
    event_starts_at: '2026-12-09T18:30:00Z', event_ends_at: '2026-12-09T21:30:00Z', feedback_opens_at: '2026-12-09T20:30:00Z',
    phase: null, announcement: null, public_race: true, photo_required: true, hint_wait: 4, announce_winner: false
  };

  var params = {};
  try { new URLSearchParams(window.location.search).forEach(function (v, k) { params[k] = v; }); } catch (e) { /* ignore */ }

  var WS = window.WS = {
    S: null, ok: false, loaded: false, setupMissing: false,
    voter: FX.key('ws-voter'),
    token: FX.ls.get('ws-token'),
    params: params,
    views: {},
    tab: 'home',
    sig: {}
  };

  // ---------------------------------------------------------------------
  // Settings and the phase of the week
  function st() { return (WS.S && WS.S.settings) || DEFAULTS; }
  function ms(iso) { return Date.parse(iso); }
  WS.phase = function () {
    var s = st();
    var pv = WS.preview && WS.preview(); if (pv) return pv;
    if (WS.recap()) return 'after';
    if (s.phase) return s.phase;
    var n = FX.now();
    if (n < ms(s.hunt_opens_at)) return 'promo';
    if (n < ms(s.hunt_closes_at)) return 'hunt';
    if (n < ms(s.event_starts_at)) return 'eve';
    if (n < ms(s.event_ends_at) + 30 * 60000) return 'live';
    return 'after';
  };
  WS.settings = st;
  // After the social (and once js/winter-recap-data.js says so), the whole portal becomes a look-back (winter-recap.js).
  // A committee test run can still preview the earlier days.
  WS.recap = function () {
    var R = window.WS_RECAP;
    if (!R || !R.over || !window.WSRecap) return false;
    if (WS.preview && WS.preview()) return false;
    return FX.now() >= ms(st().event_ends_at) + 30 * 60000;
  };
  // Wednesday's games and LACMS Wrapped stay "coming soon" until the day of the social.
  WS.wedSoon = function () {
    var ph = WS.phase();
    if (ph === 'live' || ph === 'after') return false;
    if (WS.preview && WS.preview()) return ph === 'promo' || ph === 'hunt';
    return FX.ymd(FX.now()) < FX.ymd(ms(st().event_starts_at));
  };
  var SOON_WRAPPED = '<div class="ws-wrapped ws-soon-card"><div class="ws-wrapped-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div><span class="wk">Coming soon</span><h3>LACMS Wrapped</h3><p>The semester&rsquo;s best moments, songs and Member of the Semester. Voting opens on Wednesday 9th.</p></div>';
  WS.feedbackOpen = function () { var s = st(); return s.phase === 'after' || FX.now() >= ms(s.feedback_opens_at); };

  // ---------------------------------------------------------------------
  // Announcing the winner (HQ -> The hunt -> "Announce the winner"). Off by default.
  // While it's off, nothing on the portal says the treasure has been found or who found it.
  // The database already holds this back (migration 144); this is a second line, and covers the time before 144 is run.
  WS.announced = function () { return !!st().announce_winner || WS.recap(); };
  WS.tidyMe = function (m) {
    if (m && m.finished_at && m.beaten == null && m.position) m.beaten = m.position > 1; // before migration 145
    if (m && !WS.announced() && m.position !== 1) m.position = null;
    return m;
  };
  function tidy(d) {
    if (!d || (d.settings && d.settings.announce_winner)) return d;
    if (WS.recap()) return d; // the winner has been announced on Instagram; the database still holds back the race board itself
    if (d.hunt) { d.hunt.claimed = null; d.hunt.finished = null; }
    if (d.race) d.race.forEach(function (r) {
      if (!r.me) { r.stage = Math.min(r.stage, 5); r.pos = null; } else if (r.pos !== 1) r.pos = null;
    });
    if (d.race) d.race = d.race.map(function (r, i) { return [r, i]; }).sort(function (a, b) { return (b[0].stage - a[0].stage) || (a[1] - b[1]); }).map(function (x) { return x[0]; });
    if (d.me) WS.tidyMe(d.me);
    return d;
  }

  // ---------------------------------------------------------------------
  // Loading
  var loading = false, failCount = 0;
  WS.load = function () {
    if (loading) return Promise.resolve();
    loading = true;
    return FX.rpc('ws_state', { p_token: WS.token || null, p_voter: WS.voter }).then(function (r) {
      loading = false;
      if (r.error || !r.data) {
        failCount++;
        if (r.error && /ws_state|function|schema cache|does not exist/i.test(r.error.message || '')) WS.setupMissing = true;
        if (!WS.loaded) { WS.loaded = true; renderAll(); }
        return;
      }
      failCount = 0; WS.setupMissing = false;
      FX.syncClock(r.data.now);
      var first = !WS.ok;
      WS.S = tidy(r.data); WS.ok = true; WS.loaded = true;
      if (WS.token && !r.data.me) { /* the key no longer matches (e.g. tidied up) */ }
      checkReveals(first);
      renderAll();
    });
  };
  var pollT = 0;
  function schedule() {
    window.clearTimeout(pollT);
    var fast = WS.tab === 'games' || WS.tab === 'hunt' || WS.phase() === 'live' || WS.phase() === 'hunt';
    var wait = WS.recap() ? 90000 : (fast ? 7000 : 20000) * Math.min(4, 1 + failCount);
    pollT = window.setTimeout(function () { if (document.visibilityState === 'visible') WS.load().then(schedule); else schedule(); }, wait);
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') WS.load().then(schedule); });
  window.addEventListener('online', function () { WS.load(); });

  // ---------------------------------------------------------------------
  // Rendering: each view only redraws when what it shows has changed
  function renderAll() {
    renderTop();
    ['home', 'games', 'give', 'say'].forEach(function (v) { renderView(v); });
    if (WS.views.hunt) WS.views.hunt.render();
    dots();
  }
  function renderView(name) {
    var host = document.getElementById('view-' + name);
    if (!host) return;
    var fn = { home: homeHtml, games: gamesHtml, give: giveHtml, say: sayHtml }[name];
    if (WS.recap() && name === 'home') fn = window.WSRecap.home;
    if (WS.recap() && name === 'games') fn = function () { return window.WSRecap.games(gameCard); };
    if (!fn) return;
    if (name === 'say' && sayState.step > 0 && !sayState.done) return; // never redraw a form someone is filling in
    var out = fn();
    if (WS.sig[name] === out) return;
    var y = window.scrollY;
    WS.sig[name] = out;
    host.innerHTML = out;
    if (WS.tab === name) window.scrollTo(0, y);
    FX.reveal(host);
    if (name === 'games') animateBars(host);
    if (WS.recap()) window.WSRecap.after(host);
    ticker();
  }
  WS.renderView = renderView;
  WS.renderAll = renderAll;

  function renderTop() {
    var s = st(), ph = WS.phase(), pill = $('#ws-phase-pill');
    var txt = { hunt: 'Hunt live', live: 'Live now' }[ph];
    if (ph === 'hunt' && (s.hunt_paused || (WS.S && WS.S.hunt && WS.S.hunt.claimed))) txt = WS.S && WS.S.hunt && WS.S.hunt.claimed ? 'Treasure found' : 'Hunt paused';
    if (txt) { pill.hidden = false; pill.textContent = txt; pill.classList.toggle('is-gold', ph === 'hunt'); } else pill.hidden = true;
    var an = $('#ws-announce');
    if (s.announcement) { an.hidden = false; if (an.textContent !== s.announcement) an.textContent = s.announcement; } else an.hidden = true;
  }
  function dots() {
    var S = WS.S, ph = WS.phase();
    var live = S && S.games && S.games.some(function (g) { return g.status === 'live' && g.kind === 'vote' && !g.my_vote; });
    toggleDot('games', live, true);
    toggleDot('hunt', ph === 'hunt' && !(S && S.me), false);
    toggleDot('say', WS.feedbackOpen() && S && !S.feedback_done && (ph === 'after' || ph === 'live'), true);
  }
  function toggleDot(name, on, green) { var d = $('[data-dot="' + name + '"]'); if (d) { d.hidden = !on; d.classList.toggle('is-green', !!green); } }

  // Countdown numbers tick without redrawing anything else
  var tickT = 0;
  function ticker() {
    window.clearTimeout(tickT);
    var els = $$('[data-count]');
    els.forEach(function (el) {
      var t = ms(el.getAttribute('data-count')), left = t - FX.now();
      if (left <= 0) { if (!el.hasAttribute('data-done')) { el.setAttribute('data-done', '1'); window.setTimeout(function () { WS.sig = {}; renderAll(); }, 1200); } return; }
      var p = FX.split(left);
      var cells = el.querySelectorAll('b');
      if (cells.length === 4) { cells[0].textContent = p.d; cells[1].textContent = pad(p.h); cells[2].textContent = pad(p.m); cells[3].textContent = pad(p.s); }
      else el.textContent = FX.dur(left);
    });
    $$('[data-hint-count]').forEach(function (el) {
      var left = ms(el.getAttribute('data-hint-count')) - FX.now();
      if (left <= 0) { if (!el.hasAttribute('data-done')) { el.setAttribute('data-done', '1'); if (WS.views.hunt) WS.views.hunt.render(true); } }
      else el.textContent = FX.dur(left);
    });
    tickT = window.setTimeout(ticker, 1000);
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  WS.ticker = ticker;

  // ---------------------------------------------------------------------
  // Tabs
  var TABS = ['home', 'hunt', 'games', 'give', 'say'];
  var tabsEl = $('#ws-tabs'), ind = document.createElement('span');
  ind.className = 'ws-tab-ind'; tabsEl.insertBefore(ind, tabsEl.firstChild);
  function placeInd() {
    var a = $('[data-tab="' + WS.tab + '"]', tabsEl); if (!a) return;
    ind.style.width = a.offsetWidth + 'px';
    ind.style.transform = 'translateX(' + (a.offsetLeft - 6) + 'px)';
  }
  WS.go = function (tab, opts) {
    if (TABS.indexOf(tab) === -1) tab = 'home';
    var changed = WS.tab !== tab;
    WS.tab = tab;
    $$('.ws-view').forEach(function (v) { v.classList.toggle('is-active', v.getAttribute('data-view') === tab); });
    $$('[data-tab]', tabsEl).forEach(function (a) { if (a.getAttribute('data-tab') === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    placeInd();
    if (changed && !(opts && opts.keepScroll)) window.scrollTo(0, 0);
    if (location.hash.slice(1) !== tab) { try { history.replaceState(null, '', location.pathname + location.search + '#' + tab); } catch (e) { /* ignore */ } }
    FX.reveal(document.getElementById('view-' + tab));
    if (tab === 'hunt' && WS.views.hunt && WS.views.hunt.onEnter) WS.views.hunt.onEnter();
    schedule();
  };
  tabsEl.addEventListener('click', function (e) {
    var a = e.target.closest('[data-tab]'); if (!a) return;
    e.preventDefault(); FX.buzz(8); FX.chime('tap');
    WS.go(a.getAttribute('data-tab'));
  });
  window.addEventListener('hashchange', function () { var h = location.hash.slice(1); if (TABS.indexOf(h) !== -1 && h !== WS.tab) WS.go(h); });
  window.addEventListener('resize', placeInd);
  document.addEventListener('click', function (e) {
    var a = e.target.closest('[data-go]'); if (!a) return;
    e.preventDefault(); FX.buzz(8);
    WS.go(a.getAttribute('data-go'));
    var to = a.getAttribute('data-scroll');
    if (to) window.setTimeout(function () { var t = document.getElementById(to); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 80);
  });

  // Sound toggle
  var snd = $('#ws-sound');
  function syncSnd() { snd.setAttribute('aria-pressed', FX.soundOn ? 'true' : 'false'); snd.setAttribute('aria-label', FX.soundOn ? 'Sound on (tap to mute)' : 'Sound off (tap to turn on)'); }
  snd.addEventListener('click', function () { FX.setSound(!FX.soundOn); syncSnd(); if (FX.soundOn) { FX.unlockAudio(); FX.chime('ok'); } });
  syncSnd();

  // ---------------------------------------------------------------------
  // Shared bits
  var ICON = {
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="13 6 19 12 13 18"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="8" y1="3" x2="8" y2="7"/><line x1="16" y1="3" x2="16" y2="7"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21.2 4.2 13.6a5.2 5.2 0 0 1 7.4-7.3l.4.4.4-.4a5.2 5.2 0 0 1 7.4 7.3z"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="5 12.5 10 17.5 19 7"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/></svg>',
    map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="1 6 8 3 16 6 23 3 23 18 16 21 8 18 1 21"/><line x1="8" y1="3" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="21"/></svg>',
    gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="9" width="17" height="11.5" rx="1.6"/><path d="M2.5 9h19v-3h-19z"/><line x1="12" y1="6" x2="12" y2="20.5"/><path d="M12 6c-1.5-3.6-6-3.6-5.2-1 .5 1.5 3.4 1 5.2 1zM12 6c1.5-3.6 6-3.6 5.2-1-.5 1.5-3.4 1-5.2 1z"/></svg>'
  };
  WS.ICON = ICON;
  function countHtml(iso, label) {
    return '<div class="ws-count"><div class="ws-count-label">' + esc(label) + '</div><div class="ws-count-row" data-count="' + esc(iso) + '">' +
      ['days', 'hours', 'mins', 'secs'].map(function (u) { return '<div class="ws-count-cell"><b>&ndash;</b><small>' + u + '</small></div>'; }).join('') + '</div></div>';
  }
  WS.countHtml = countHtml;
  function setupNote() {
    if (!WS.setupMissing) return '';
    return '<div class="ws-card ws-rv" style="margin-top:14px;border-color:rgba(232,199,103,.5)"><b>Almost ready.</b><p class="ws-p">The live parts of this page (the hunt, voting and feedback) switch on shortly. Everything else is below.</p></div>';
  }
  WS.setupNote = setupNote;

  // ---------------------------------------------------------------------
  // HOME
  function homeHtml() {
    var s = st(), ph = WS.phase(), S = WS.S;
    var huntDay = s.hunt_opens_at, eventDay = s.event_starts_at;
    var claimed = S && S.hunt && S.hunt.claimed;
    var h = '';
    h += setupNote();
    // Hero gift tag
    h += '<div class="ws-hero"><div class="ws-tag"><span class="ws-tag-ribbon" aria-hidden="true"></span>' +
      '<div class="ws-tag-crest"><img src="Media/ACMS%20Branding/logo.png" alt="" width="46" height="46"><span>The LACMS</span></div>' +
      '<h1 class="ws-title"><span class="w">Winter</span><span class="s" aria-label="Social">' + 'Social'.split('').map(function (c, i) { return '<span aria-hidden="true" style="--i:' + i + '">' + c + '</span>'; }).join('') + '</span></h1>' +
      '<div class="ws-band">The final event of semester one!</div>' +
      '<div class="ws-facts"><div class="d">' + esc(FX.weekday(eventDay)) + ' <b>' + esc(dayNum(eventDay)) + ' Dec</b></div>' +
      '<div class="l">' + ICON.pin + 'LMS0008 &middot; <b>' + esc(FX.time(s.event_starts_at)) + ' &ndash; ' + esc(FX.time(s.event_ends_at)) + '</b></div></div>';
    if (ph === 'promo') h += countHtml(huntDay, 'The treasure hunt begins in');
    else if (ph === 'hunt') h += claimed ? '<div class="ws-count"><div class="ws-count-label">The treasure has been found</div><span class="ws-count-now">🏆 ' + esc(claimed.name) + ' found the gift card</span></div>' + countHtml(eventDay, 'The Winter Social starts in') : countHtml(s.hunt_closes_at, 'The treasure hunt is live. It closes in');
    else if (ph === 'eve') h += countHtml(eventDay, 'Doors open in');
    else if (ph === 'live') h += '<div class="ws-count"><div class="ws-count-label">Happening right now</div><span class="ws-count-now">🎄 Doors open until ' + esc(FX.time(s.event_ends_at)) + '</span></div>';
    else h += '<div class="ws-count"><div class="ws-count-label">That&rsquo;s a wrap on semester one</div><span class="ws-count-now">💛 Thank you for coming</span></div>';
    h += '<div class="ws-hero-cta">' + heroCta(ph, claimed) + '</div>';
    h += '<div class="ws-tricolor" aria-hidden="true"><span></span><span></span><span></span><span></span></div></div></div>';

    // Three days
    h += '<section class="ws-sec ws-rv"><div class="ws-sec-head"><div><span class="ws-kicker">Three days of winter</span><h2 class="ws-h2">One week, <span class="ws-script">three moments</span></h2></div></div>' + daysHtml() + '</section>';

    // Quick actions
    h += '<section class="ws-sec"><div class="ws-quick">' + quickHtml(ph) + '</div></section>';

    // Live games now
    if (S && S.games && (ph === 'live' || S.games.some(function (g) { return g.status === 'live'; }))) {
      var live = S.games.filter(function (g) { return g.status === 'live'; });
      var won = S.games.filter(function (g) { return g.status === 'revealed'; });
      if (live.length || won.length) {
        h += '<section class="ws-sec ws-rv"><div class="ws-sec-head"><div><span class="ws-kicker">On the night</span><h2 class="ws-h2">Games &amp; winners</h2></div></div>';
        if (live.length) h += '<a class="ws-live-banner" href="#games" data-go="games"><span class="ws-live-pill">Voting open</span><div><b>' + esc(live.map(function (g) { return g.title; }).join(', ')) + '</b><br><span>Tap to vote. You can change it until voting closes.</span></div></a>';
        if (won.length) h += '<div class="ws-hall" style="margin-top:10px">' + won.map(hallRow).join('') + '</div>';
        h += '</section>';
      }
    }

    // What to expect
    h += '<section class="ws-sec"><div class="ws-sec-head ws-rv"><div><span class="ws-kicker">What to expect</span><h2 class="ws-h2">You&rsquo;ve worked hard this semester</h2><p class="ws-p">So we&rsquo;re treating you to a relaxing evening to send you off for winter break, in LACMS fashion of course.</p></div></div>' +
      '<div class="ws-expect">' +
      exCard('🎨', '01 Sip &amp; Paint', 'Take a sip, pick up a brush and unleash your inner Picasso. Artistic talent optional, good vibes compulsory.', 0) +
      exCard('🏆', '02 Games, prizes, awards', 'Musical chairs, karaoke, charades and a FIFA tournament where bragging rights are on the line. Vote for the winners right here.', 1) +
      exCard('🍿', '03 Movie night', 'And finally&hellip; the LACMS movie night to close the semester. Get comfy.', 2) +
      '</div></section>';

    // Entry (the receipt)
    h += '<section class="ws-sec" id="ws-entry"><div class="ws-sec-head ws-rv"><div><span class="ws-kicker">We just ask for one thing</span><h2 class="ws-h2">Entry is a <span class="ws-script">good deed</span></h2></div></div>' +
      '<div class="ws-receipt ws-rv"><h3>Charity Fundraiser</h3>' +
      '<div class="ws-price ws-price--free"><b>Free</b><span>for <strong>LACMS members</strong> bringing packaged or tinned food for Lincoln Foodbank</span></div>' +
      '<div class="ws-price ws-price--mid"><b>&pound;3.50</b><span>for <strong>non-members</strong> bringing packaged or tinned food for Lincoln Foodbank</span></div>' +
      '<div class="ws-price ws-price--full"><b>&pound;5.00</b><span>entry with no food donation</span></div>' +
      '<div class="ws-receipt-foot">All ticket proceeds are donated to The Sickle Cell Society</div></div>' +
      '<div style="margin-top:22px"><a class="ws-btn ws-btn--ghost ws-btn--block" href="#give" data-go="give">' + ICON.heart + 'Meet our two charities</a></div></section>';

    // LACMS Wrapped
    h += '<section class="ws-sec ws-rv">' + wrappedCard() + '</section>';

    h += '<p class="ws-foot">Lincoln African Caribbean Medical Society &middot; <a href="index.html">lincolnacms.uk</a><br>Questions? <a href="mailto:acms@lincolnsu.com">acms@lincolnsu.com</a></p>';
    return h;
  }
  function dayNum(iso) { var d = new Date(iso); try { return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: '2-digit' }).format(d); } catch (e) { return String(d.getDate()); } }
  function heroCta(ph, claimed) {
    if (ph === 'promo') return '<button type="button" class="ws-btn ws-btn--gold ws-btn--block ws-shine" data-practice>🎮 Try a practice round' + ICON.arrow + '</button><a class="ws-btn ws-btn--ghost ws-btn--block" href="#hunt" data-go="hunt">How the treasure hunt works</a>';
    if (ph === 'hunt') {
      if (WS.S && WS.S.me) return '<a class="ws-btn ws-btn--gold ws-btn--block ws-shine" href="#hunt" data-go="hunt">' + (WS.S.me.finished_at ? 'See my finish &amp; the race' : 'Continue my hunt') + ICON.arrow + '</a>';
      return claimed ? '<a class="ws-btn ws-btn--ghost ws-btn--block" href="#hunt" data-go="hunt">See the final race</a><button type="button" class="ws-btn ws-btn--gold ws-btn--block" data-ics>' + ICON.cal + 'Add the social to my calendar</button>'
        : '<a class="ws-btn ws-btn--gold ws-btn--block ws-shine" href="#hunt" data-go="hunt">Begin the treasure hunt' + ICON.arrow + '</a>';
    }
    if (ph === 'eve') return '<a class="ws-btn ws-btn--gold ws-btn--block ws-shine" href="' + MAPS + '" target="_blank" rel="noopener">' + ICON.map + 'Directions to the Medical School</a><button type="button" class="ws-btn ws-btn--ghost ws-btn--block" data-ics>' + ICON.cal + 'Add to my calendar</button>';
    if (ph === 'live') return '<a class="ws-btn ws-btn--gold ws-btn--block ws-shine" href="#games" data-go="games">Vote for tonight&rsquo;s winners' + ICON.arrow + '</a><a class="ws-btn ws-btn--red ws-btn--block" href="' + JUSTGIVING + '" target="_blank" rel="noopener">' + ICON.heart + 'Donate to Sickle Cell Society</a>';
    return '<a class="ws-btn ws-btn--gold ws-btn--block ws-shine" href="#say" data-go="say">Tell us how it went' + ICON.arrow + '</a><a class="ws-btn ws-btn--ghost ws-btn--block" href="#games" data-go="games">See every winner</a>';
  }
  function daysHtml() {
    var s = st(), today = FX.ymd(FX.now());
    var tue = FX.ymd(ms(s.hunt_opens_at)), wed = FX.ymd(ms(s.event_starts_at)), mon = FX.ymd(ms(s.hunt_opens_at) - 86400000);
    var days = [
      { d: mon, n: 'Mon', e: '🎄', t: 'The countdown begins', go: 'home' },
      { d: tue, n: 'Tue', e: '🗺️', t: 'Winter Treasure Hunt', go: 'hunt' },
      { d: wed, n: 'Wed', e: '🎉', t: 'The Winter Social', go: 'games' }
    ];
    return '<div class="ws-days">' + days.map(function (x) {
      var cls = x.d === today ? ' is-today' : (x.d < today ? ' is-past' : '');
      return '<a class="ws-day' + cls + '" href="#' + x.go + '" data-go="' + x.go + '"><span class="dn">' + x.n + '</span><span class="dd">' + esc(x.d.slice(8)) + '</span><span class="de">' + x.e + '</span><span class="dt">' + x.t + '</span></a>';
    }).join('') + '</div>';
  }
  function quickHtml(ph) {
    var S = WS.S, me = S && S.me;
    var hunt = me ? (me.finished_at ? 'All six checked off' : me.stage + ' of 6 stops checked off') : (ph === 'promo' ? 'Starts ' + FX.weekday(st().hunt_opens_at) + ' ' + FX.time(st().hunt_opens_at) : '£25 gift card up for grabs');
    var votes = S && S.games ? S.games.filter(function (g) { return g.status === 'live'; }).length : 0;
    var wins = S && S.games ? S.games.filter(function (g) { return g.status === 'revealed'; }).length : 0;
    return '<a class="ws-qa ws-qa--green ws-rv" style="--d:0" href="#hunt" data-go="hunt"><span class="qi">🗺️</span><span><b>Tuesday 8th: Treasure Hunt</b><small>' + esc(hunt) + '</small></span></a>' +
      '<a class="ws-qa ws-qa--gold ws-rv" style="--d:1" href="#games" data-go="games"><span class="qi">🎉</span><span><b>Wednesday 9th: Winter Social</b><small>' + (WS.wedSoon() ? 'Coming soon' : votes ? votes + ' vote' + (votes > 1 ? 's' : '') + ' open now' : wins ? wins + ' winner' + (wins > 1 ? 's' : '') + ' crowned' : 'Vote on the night') + '</small></span></a>' +
      '<a class="ws-qa ws-qa--red ws-rv" style="--d:2" href="#give" data-go="give"><span class="qi">❤️</span><span><b>Give</b><small>Sickle Cell Society &amp; Lincoln Foodbank</small></span></a>' +
      (WS.wedSoon() ? '<div class="ws-qa ws-qa--ink ws-qa--soon ws-rv" style="--d:3"><span class="qi">📊</span><span><b>LACMS Wrapped</b><small>Coming soon</small></span></div>' : '<a class="ws-qa ws-qa--ink ws-rv" style="--d:3" href="wrapped.html"><span class="qi">📊</span><span><b>LACMS Wrapped</b><small>Vote for the semester&rsquo;s best</small></span></a>') +
      '<a class="ws-qa ws-qa--wide ws-rv" style="--d:4;background:linear-gradient(150deg,rgba(255,245,230,.1),rgba(255,245,230,.04))" href="#say" data-go="say"><span class="qi">💬</span><span><b>Your say</b><small>' + (WS.feedbackOpen() ? 'Feedback is open. It takes a minute.' : 'Feedback opens on the night') + '</small></span></a>';
  }
  function exCard(emoji, title, text, i) {
    return '<div class="ws-ex ws-rv" style="--d:' + i + '"><div class="ws-ex-n" aria-hidden="true">' + emoji + '</div><div><h3>' + title + '</h3><p>' + text + '</p></div></div>';
  }

  // LACMS Wrapped: fetched once, used on Home, Games and Your say
  var wrapped = null;
  if (FX.ready()) FX.rpc('wrapped_get', {}).then(function (r) { if (r.data && r.data.ok) { wrapped = r.data; WS.sig = {}; renderAll(); } });
  function wrappedCard(compact) {
    if (WS.wedSoon()) return SOON_WRAPPED;
    var c = wrapped && wrapped.campaign, cats = (wrapped && wrapped.categories) || [];
    var open = !c || c.open;
    var chips = cats.slice(0, 6).map(function (k) { return '<span>' + (k.emoji ? esc(k.emoji) + ' ' : '') + esc(k.title) + '</span>'; }).join('');
    if (!chips) chips = ['🏅 Member of the Semester', '🎉 Event of the semester', '🎵 Song of the semester', '✨ Moment of the semester'].map(function (t) { return '<span>' + t + '</span>'; }).join('');
    return '<a class="ws-wrapped" href="wrapped.html"><div class="ws-wrapped-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>' +
      '<span class="wk">' + (open ? 'Voting open' : (c && c.show_results ? 'Results are out' : 'Voting closed')) + '</span>' +
      '<h3>' + esc((c && c.title) || 'LACMS Wrapped') + (c && c.subtitle ? '<br><small style="font-size:.6em;opacity:.8">' + esc(c.subtitle) + '</small>' : '') + '</h3>' +
      '<p>' + (compact ? 'While you&rsquo;re here, help decide what goes into the semester&rsquo;s Wrapped.' : 'Before we wrap up semester one, help decide what goes into our Wrapped. It takes about a minute, no account needed.') + '</p>' +
      (compact ? '' : '<div class="ws-wrapped-chips">' + chips + '</div>') +
      '<span class="ws-btn ws-btn--light ws-btn--sm" style="margin-top:' + (compact ? '14px' : '0') + '">' + (open ? 'Have your say' : 'Open Wrapped') + ICON.arrow + '</span>' +
      (c && c.ballots ? '<p class="ws-small" style="margin-top:10px;color:rgba(255,255,255,.7)">' + c.ballots + ' people have voted so far</p>' : '') + '</a>';
  }
  WS.wrappedCard = wrappedCard;

  // Add-to-calendar file (.ics), made on the phone
  document.addEventListener('click', function (e) {
    if (!e.target.closest('[data-ics]')) return;
    var s = st();
    function z(iso) { return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
    var ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LACMS//Winter Social//EN', 'BEGIN:VEVENT', 'UID:winter-social-2026@lincolnacms.uk', 'DTSTAMP:' + z(new Date().toISOString()),
      'DTSTART:' + z(s.event_starts_at), 'DTEND:' + z(s.event_ends_at), 'SUMMARY:LACMS Winter Social', 'LOCATION:LMS0008\\, Ross Lucas Medical Sciences Building\\, University of Lincoln',
      'DESCRIPTION:Sip & paint\\, games\\, prizes\\, awards and movie night. Bring tinned or packaged food for Lincoln Foodbank. https://lincolnacms.uk/winter-social.html',
      'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:LACMS Winter Social tonight', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    var url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    var a = document.createElement('a'); a.href = url; a.download = 'lacms-winter-social.ics'; document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    FX.toast('Added. See you on Wednesday 🎄');
  });

  // ---------------------------------------------------------------------
  // GAMES
  var openGames = {};
  function gamesHtml() {
    var S = WS.S, ph = WS.phase();
    if (WS.wedSoon()) {
      return '<div class="ws-hunt-hero ws-rv" style="background:var(--ws-noise),radial-gradient(130% 100% at 50% 0%,#b8861c 0%,#6d4a06 50%,#2a1a04 100%)">' +
        '<span class="ws-kicker" style="color:#fff3d0">Wednesday 9th</span><h1><small>The LACMS</small>Winter Social</h1>' +
        '<p class="ws-p" style="color:rgba(255,255,255,.85);max-width:34ch;margin:8px auto 0">LMS0008, 6.30 to 9.30pm.</p></div>' +
        '<div class="ws-card ws-done ws-rv" style="margin-top:14px"><div class="big">🎁</div><h2>Coming soon</h2><p class="ws-p">Games, voting and the winners all open here on Wednesday. Until then, good luck in the treasure hunt!</p>' +
        '<button type="button" class="ws-btn ws-btn--gold ws-btn--block" style="margin-top:14px" data-ics>' + ICON.cal + 'Add the social to my calendar</button></div>' +
        '<section class="ws-sec ws-rv">' + SOON_WRAPPED + '</section>';
    }
    var h = '<div class="ws-hunt-hero ws-rv" style="background:var(--ws-noise),radial-gradient(130% 100% at 50% 0%,#b8861c 0%,#6d4a06 50%,#2a1a04 100%)">' +
      '<span class="ws-kicker" style="color:#fff3d0">' + (ph === 'live' ? 'Live from LMS0008' : ph === 'after' ? 'The results are in' : 'On Wednesday night') + '</span>' +
      '<h1><small>The Winter Social</small>Games &amp; Winners</h1>' +
      '<p class="ws-p" style="color:rgba(255,255,255,.85);max-width:34ch;margin:8px auto 0">Vote for your favourites when voting opens, then watch the winners get crowned live.</p></div>';
    if (!S || !S.games) return h + setupNote() + '<div class="ws-empty" style="margin-top:14px">The games appear here on the night.</div>';
    var live = S.games.filter(function (g) { return g.status === 'live'; });
    var won = S.games.filter(function (g) { return g.status === 'revealed'; });
    if (live.length) h += '<div class="ws-live-banner ws-rv" style="margin-top:14px"><span class="ws-live-pill">Live</span><div><b>Voting is open for ' + esc(live.map(function (g) { return g.title; }).join(' & ')) + '</b><br><span>One vote each. Change it any time until voting closes.</span></div></div>';
    if (won.length) h += '<section class="ws-sec ws-rv"><div class="ws-sec-head"><div><span class="ws-kicker">Hall of fame</span><h2 class="ws-h2">Tonight&rsquo;s <span class="ws-script">champions</span></h2></div></div><div class="ws-hall">' + won.map(hallRow).join('') + '</div></section>';
    h += '<section class="ws-sec"><div class="ws-sec-head ws-rv"><div><span class="ws-kicker">Every game</span><h2 class="ws-h2">The line-up</h2></div></div>';
    h += S.games.map(gameCard).join('');
    h += '</section>';
    h += '<section class="ws-sec ws-rv">' + wrappedCard(true) + '</section>';
    return h;
  }
  function hallRow(g) {
    var w = g.winner || {};
    return '<div class="ws-hall-row"><i aria-hidden="true">' + esc(g.emoji || '🏆') + '</i><div><small>' + esc(g.title) + '</small><b>' + esc(w.text || 'To be announced') + '</b>' + (w.sub ? ' <span class="ws-small">&middot; ' + esc(w.sub) + '</span>' : '') + '</div></div>';
  }
  function gameCard(g) {
    var isOpen = openGames[g.key] != null ? openGames[g.key] : (g.status === 'live' || g.status === 'revealed');
    var label = { soon: 'Coming up', live: 'Vote now', closed: 'Votes in', revealed: 'Winner' }[g.status] || '';
    if (g.kind === 'judged') label = { soon: 'Coming up', live: 'In play', closed: 'Judging', revealed: 'Winner' }[g.status];
    var h = '<article class="ws-game ws-rv is-' + g.status + '" data-game="' + esc(g.key) + '">' +
      '<div class="ws-game-head" data-toggle-game="' + esc(g.key) + '" role="button" tabindex="0" aria-expanded="' + isOpen + '"><div class="ws-game-emoji" aria-hidden="true">' + esc(g.emoji || '🎲') + '</div>' +
      '<div><h3>' + esc(g.title) + '</h3><p>' + esc(g.blurb || '') + '</p></div><span class="ws-status is-' + g.status + '">' + esc(label) + '</span></div>';
    if (isOpen) h += '<div class="ws-game-body">' + gameBody(g) + '</div>';
    return h + '</article>';
  }
  function gameBody(g) {
    var h = '';
    if (g.status === 'revealed' && g.winner) {
      var w = g.winner, photo = w.photo ? FX.publicUrl('winter-paint', w.photo) : '';
      h += '<div class="ws-winner"><div class="cr">' + (photo ? '<img src="' + esc(photo) + '" alt="">' : '👑') + '</div><div><small>Winner</small><b>' + esc(w.text || '') + '</b>' + (w.sub ? '<span>' + esc(w.sub) + '</span>' : '') + (w.runner_up ? '<span>Runner-up: ' + esc(w.runner_up) + '</span>' : '') + '</div></div>';
    }
    if (g.kind === 'judged') {
      if (g.status !== 'revealed') h += '<div class="ws-empty">' + (g.status === 'soon' ? 'This one is decided on the floor. The winner appears here the moment it&rsquo;s called.' : g.status === 'live' ? 'Game on! Winner announced here shortly.' : 'The judges are deciding&hellip;') + '</div>';
      return h;
    }
    var noms = g.nominees || [];
    var photos = noms.some(function (n) { return n.photo; });
    if (g.entries && (g.status === 'soon' || g.status === 'live')) {
      if (g.my_entry) h += '<div class="ws-empty" style="margin-bottom:10px">Your painting &ldquo;' + esc(g.my_entry.label) + '&rdquo; is ' + (g.my_entry.status === 'approved' ? 'in the gallery below 🎨' : g.my_entry.status === 'pending' ? 'with the committee to approve' : 'not shown') + '.</div>';
      else h += '<button type="button" class="ws-btn ws-btn--ghost ws-btn--block" style="margin-bottom:12px" data-enter="' + esc(g.key) + '">🎨 Enter my painting</button>';
    }
    if (!noms.length) return h + '<div class="ws-empty">' + (g.status === 'soon' ? 'The ' + (g.entries ? 'entries' : 'nominees') + ' appear here when voting opens.' : 'No nominees yet.') + '</div>';
    var total = g.total_votes || 0, max = 0;
    noms.forEach(function (n) { if ((n.votes || 0) > max) max = n.votes || 0; });
    var canVote = g.status === 'live';
    h += '<div class="ws-noms' + (photos ? ' has-photos' : '') + '" role="group" aria-label="' + esc(g.title) + ' vote">';
    noms.forEach(function (n) {
      var mine = g.my_vote === n.id;
      var pct = g.status === 'revealed' && total ? Math.round((n.votes || 0) * 100 / total) : null;
      var url = n.photo ? FX.publicUrl('winter-paint', n.photo) : '';
      h += '<button type="button" class="ws-nom' + (url ? ' ws-nom--photo' : '') + '" data-vote="' + esc(g.key) + '" data-nom="' + esc(n.id) + '" aria-pressed="' + mine + '"' + (canVote ? '' : ' disabled') + '>' +
        (pct != null && !url ? '<span class="ws-bar-res" data-pct="' + pct + '"></span>' : '') +
        (url ? '<img src="' + esc(url) + '" alt="' + esc(n.label) + '’s painting" loading="lazy" decoding="async"><span class="cap">' : '<span>') +
        '<b>' + esc(n.label) + '</b>' + (n.sub ? '<small>' + esc(n.sub) + '</small>' : '') + (pct != null && url ? '<small class="ws-pct">' + pct + '%</small>' : '') + '</span>' +
        (pct != null && !url ? '<span class="ws-pct">' + pct + '%</span>' : (canVote || mine ? '<span class="tick">' + ICON.check + '</span>' : '')) + '</button>';
    });
    h += '</div>';
    if (canVote) h += '<p class="ws-small" style="margin:10px 2px 0">' + (g.my_vote ? 'Your vote is in. Tap another to change it.' : 'Tap to vote. Results are revealed live.') + '</p>';
    else if (g.status === 'closed') h += '<p class="ws-small" style="margin:10px 2px 0">Voting has closed. The winner is revealed soon&hellip;</p>';
    return h;
  }
  function animateBars(host) {
    window.setTimeout(function () { $$('.ws-bar-res', host).forEach(function (b) { b.style.transform = 'scaleX(' + (parseInt(b.getAttribute('data-pct'), 10) / 100) + ')'; }); }, 60);
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-toggle-game]');
    if (t) { var k = t.getAttribute('data-toggle-game'); var cur = t.getAttribute('aria-expanded') === 'true'; openGames[k] = !cur; FX.chime('tap'); WS.sig.games = null; renderView('games'); return; }
    var v = e.target.closest('[data-vote]');
    if (v && !v.disabled) { castVote(v.getAttribute('data-vote'), v.getAttribute('data-nom')); return; }
    var en = e.target.closest('[data-enter]');
    if (en) enterSheet(en.getAttribute('data-enter'));
  });
  document.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-toggle-game]')) { e.preventDefault(); e.target.click(); } });

  var votedOnce = FX.ls.get('ws-voted') === '1';
  function castVote(game, nom) {
    var g = WS.S && WS.S.games && WS.S.games.filter(function (x) { return x.key === game; })[0];
    if (!g || g.status !== 'live') return;
    if (g.my_vote === nom) { FX.toast('That’s already your vote ✓'); return; }
    var prev = g.my_vote;
    g.my_vote = nom; // show it straight away
    WS.sig.games = null; renderView('games'); dots();
    FX.buzz([8, 30, 12]); FX.chime('ok');
    FX.rpc('ws_vote', { p_voter: WS.voter, p_game: game, p_nominee: nom }).then(function (r) {
      if (r.data && r.data.ok) {
        FX.toast(prev ? 'Vote changed ✓' : 'Vote saved ✓');
        if (!votedOnce) { votedOnce = true; FX.ls.set('ws-voted', '1'); window.setTimeout(wrappedNudge, 1600); }
        return;
      }
      g.my_vote = prev; WS.sig.games = null; renderView('games');
      var err = (r.data && r.data.error) || '';
      FX.toast(err === 'closed' ? 'Voting has just closed for this one.' : r.network ? 'No connection. Try again in a moment.' : 'That vote didn’t go through. Try again.', true);
      WS.load();
    });
  }
  function wrappedNudge() {
    if (FX.ss.get('ws-wr-nudge')) return;
    FX.ss.set('ws-wr-nudge', '1');
    FX.sheet('<span class="ws-kicker">One more vote?</span><h2>LACMS Wrapped</h2><p class="ws-p">You&rsquo;re on a roll. Help decide the semester&rsquo;s best moments, songs and Member of the Semester for our Wrapped.</p><div style="margin-top:16px">' + wrappedCard(true) + '</div><button type="button" class="ws-btn ws-btn--ghost ws-btn--block" style="margin-top:12px" data-close>Maybe later</button>', { label: 'LACMS Wrapped' });
  }

  // Enter a painting (photo + name)
  function enterSheet(game) {
    var blob = null;
    var sh = FX.sheet('<span class="ws-kicker">Sip &amp; Paint</span><h2>Enter your painting</h2><p class="ws-p">Snap your masterpiece. Once the committee approves it, it joins the gallery and everyone can vote.</p>' +
      '<form class="ws-form" novalidate><div class="ws-photo-pick" data-pick><label><input type="file" accept="image/*" capture="environment" data-file><span>📸</span>Take a photo</label><label><input type="file" accept="image/*" data-file><span>🖼️</span>Choose a photo</label></div>' +
      '<div data-prev></div>' +
      '<label class="ws-field"><span>Your name (as it should show)</span><input class="ws-input" name="label" maxlength="60" autocomplete="name" required></label>' +
      '<label class="ws-field"><span>Give it a title <small style="opacity:.7">(optional)</small></span><input class="ws-input" name="sub" maxlength="80" placeholder="e.g. Snowy cabin at midnight"></label>' +
      '<p class="ws-err" data-err></p><button class="ws-btn ws-btn--gold ws-btn--block" type="submit">Enter my painting</button></form>', { label: 'Enter your painting' });
    var f = $('form', sh.el), err = $('[data-err]', sh.el);
    $$('[data-file]', sh.el).forEach(function (inp) {
      inp.addEventListener('change', function () {
        var file = inp.files && inp.files[0]; if (!file) return;
        FX.shrinkPhoto(file, 1400).then(function (b) {
          blob = b;
          $('[data-pick]', sh.el).style.display = 'none';
          $('[data-prev]', sh.el).innerHTML = '<div class="ws-photo-prev" style="aspect-ratio:1"><img alt="Your painting" src="' + URL.createObjectURL(b) + '"><button type="button" class="ws-btn ws-btn--ghost ws-btn--sm ws-retake" data-retake>Change</button></div>';
        }, function () { err.textContent = 'That photo couldn’t be read. Try another one.'; });
      });
    });
    sh.el.addEventListener('click', function (e) { if (e.target.closest('[data-retake]')) { blob = null; $('[data-prev]', sh.el).innerHTML = ''; $('[data-pick]', sh.el).style.display = ''; } });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var label = f.label.value.trim(), sub = f.sub.value.trim();
      if (!blob) { err.textContent = 'Add a photo of your painting first.'; return; }
      if (!label) { err.textContent = 'Add your name.'; return; }
      var btn = $('button[type="submit"]', f); btn.classList.add('is-busy'); err.textContent = '';
      FX.upload('winter-paint', 'p', blob).then(function (up) {
        if (up.error) throw up.error;
        return FX.rpc('ws_enter', { p_voter: WS.voter, p_game: game, p_label: label, p_sub: sub, p_photo: up.path });
      }).then(function (r) {
        btn.classList.remove('is-busy');
        if (r && r.data && r.data.ok) { sh.close(); FX.confetti({ count: 70 }); FX.chime('magic'); FX.toast('Entered! The committee will add it to the gallery 🎨'); WS.load(); return; }
        var k = r && r.data && r.data.error;
        err.textContent = k === 'already' ? 'You’ve already entered a painting from this phone.' : k === 'closed' ? 'Entries have closed.' : 'That didn’t go through. Try again.';
      }).catch(function () { btn.classList.remove('is-busy'); err.textContent = 'The photo didn’t upload. Check your connection and try again.'; });
    });
  }

  // Winner reveals: a full-screen moment the first time a phone sees a newly crowned winner
  function checkReveals(first) {
    var S = WS.S; if (!S || !S.games) return;
    var seen = {}; try { seen = JSON.parse(FX.ls.get('ws-seen-reveals') || '{}'); } catch (e) { seen = {}; }
    var fresh = S.games.filter(function (g) { return g.status === 'revealed' && g.winner && !seen[g.key] && FX.now() - ms(g.winner.at || g.revealed_at || 0) < 25 * 60000; });
    S.games.forEach(function (g) { if (g.status === 'revealed') seen[g.key] = 1; });
    FX.ls.set('ws-seen-reveals', JSON.stringify(seen));
    if (fresh.length && !(first && document.querySelector('.ws-welcome'))) reveal(fresh[0]);
    else if (fresh.length) pendingReveal = fresh[0];
  }
  var pendingReveal = null;
  function reveal(g) {
    var w = g.winner || {};
    var el = document.createElement('div');
    el.className = 'ws-reveal'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', g.title + ' winner');
    el.innerHTML = '<div class="ws-reveal-rays" aria-hidden="true"></div><div class="ws-reveal-inner"><div class="ws-reveal-trophy" aria-hidden="true">' + esc(g.emoji || '🏆') + '</div><small>' + esc(g.title) + ' winner</small><h2>' + esc(w.text || '') + '</h2>' + (w.sub ? '<p>' + esc(w.sub) + '</p>' : '') +
      '<button type="button" class="ws-btn ws-btn--gold" data-x>Amazing! 👏</button></div>';
    (document.getElementById('ws-layers') || document.body).appendChild(el);
    FX.lock();
    requestAnimationFrame(function () { el.classList.add('is-open'); });
    window.setTimeout(function () { FX.confetti(); FX.chime('win'); FX.buzz([20, 60, 20, 60, 40]); }, 500);
    function close() { el.classList.remove('is-open'); FX.unlock(); window.setTimeout(function () { el.remove(); }, 500); }
    el.addEventListener('click', function (e) { if (e.target.closest('[data-x]') || e.target === el) close(); });
    WS.say(g.title + ' winner: ' + (w.text || ''));
  }

  // ---------------------------------------------------------------------
  // GIVE
  function giveHtml() {
    var recap = WS.recap();
    var hearts = '';
    for (var i = 0; i < 7; i++) hearts += '<span class="ws-heart" aria-hidden="true" style="left:' + (8 + i * 13) + '%;bottom:-10px;animation-delay:' + (i * 0.55) + 's">' + (i % 2 ? '❤️' : '💛') + '</span>';
    return '<div class="ws-donate ws-rv">' + hearts + '<span class="ws-kicker" style="color:#ffe3a6">' + (recap ? 'Thank you for giving' : 'All proceeds go to charity') + '</span><h3>' + (recap ? 'You kept someone warm' : 'Give a little warmth') + '</h3>' +
      (recap ? '<p>Every entry donation from the Winter Social went to The Sickle Cell Society, and every tin to Lincoln Foodbank. Our JustGiving page is still open if you&rsquo;d like to give a little more.</p>'
        : '<p>Every ticket from the Winter Social goes to The Sickle Cell Society. Can&rsquo;t make it, or want to give a bit more? Our JustGiving page takes a minute.</p>') +
      '<a class="ws-btn ws-btn--light ws-btn--block ws-shine" href="' + JUSTGIVING + '" target="_blank" rel="noopener">' + ICON.heart + 'Donate on JustGiving</a></div>' +

      '<section class="ws-sec"><div class="ws-sec-head ws-rv"><div><span class="ws-kicker">Our charity partners</span><h2 class="ws-h2">Who you&rsquo;re <span class="ws-script">helping</span></h2></div></div>' +
      '<article class="ws-charity ws-rv"><div class="ws-charity-logo"><img src="Media/winter-social/logo-scs.webp" alt="Sickle Cell Society" width="275" height="130" loading="lazy"></div><div class="ws-charity-body">' +
        '<h3>The Sickle Cell Society</h3>' +
        '<p>Set up in 1979 by patients, parents and health professionals, it is the only national charity in the UK that supports and represents people affected by sickle cell disorder. It gives information, advice and advocacy, funds research and education, runs support and respite services (including holidays for children) and campaigns for better standards of care.</p>' +
        '<div class="ws-facts-row"><div><b>1979</b><small>founded</small></div><div><b>17,000+</b><small>people in England live with sickle cell</small></div><div><b>#1</b><small>the UK&rsquo;s only national sickle cell charity</small></div></div>' +
        '<div class="ws-why"><b>Why we&rsquo;re backing them:</b> sickle cell disorder mostly affects people of African and Caribbean heritage, our community. As future doctors, pharmacists and health professionals, we want people living with it to be understood, believed and treated well, especially in a sickle cell crisis.</div>' +
        '<a class="ws-btn ws-btn--red ws-btn--block" style="margin-top:14px" href="' + JUSTGIVING + '" target="_blank" rel="noopener">' + ICON.heart + 'Donate to Sickle Cell Society</a>' +
      '</div></article>' +
      '<article class="ws-charity ws-rv"><div class="ws-charity-logo"><img src="Media/winter-social/logo-fb.webp" alt="Lincoln Foodbank, together with Trussell" width="330" height="120" loading="lazy"></div><div class="ws-charity-body">' +
        '<h3>Lincoln Foodbank</h3>' +
        '<p>Run with local churches and part of the Trussell network, Lincoln Foodbank gives emergency food parcels to people in crisis across Lincoln, from distribution centres around the city. Every parcel is packed by volunteers from food donated by people like you.</p>' +
        '<div class="ws-facts-row"><div><b>Local</b><small>run with churches across Lincoln</small></div><div><b>Trussell</b><small>part of the national foodbank network</small></div><div><b>Winter</b><small>its busiest, coldest season</small></div></div>' +
        '<div class="ws-why"><b>Why we&rsquo;re backing them:</b> this is our city. Winter is the hardest time of year for many households in Lincoln, students included. A tin from your cupboard is a free ticket in for members, and a warm meal for someone nearby.</div>' +
      '</div></article></section>' +

      '<section class="ws-sec ws-rv"><div class="ws-sec-head"><div><span class="ws-kicker">' + (recap ? 'Still want to help?' : 'Bring along') + '</span><h2 class="ws-h2">Food that helps most</h2><p class="ws-p">' + (recap ? 'Lincoln Foodbank takes donations all year, at its drop-off points and in supermarket collection baskets around the city.' : 'Packaged or tinned, in date and unopened.') + '</p></div></div>' +
      '<div class="ws-bring">' + ['🥫 Tinned meat or fish', '🍅 Tinned tomatoes', '🍝 Pasta & pasta sauce', '🍚 Rice', '🥣 Cereal', '🫘 Tinned beans & veg', '☕ Tea & coffee', '🧃 Long-life juice & milk'].map(function (x) { return '<span>' + x + '</span>'; }).join('') + '</div>' +
      (recap ? '' : '<p class="ws-small" style="margin-top:10px">Bringing food? Members get in free, and non-members pay &pound;3.50 instead of &pound;5.</p>') + '</section>';
  }

  // ---------------------------------------------------------------------
  // YOUR SAY (feedback)
  var sayState = { step: 0, a: { ratings: {} }, done: false, sending: false };
  var ACTS = [['sip_paint', '🎨 Sip & Paint'], ['games', '🎲 Games & prizes'], ['karaoke', '🎤 Karaoke'], ['fifa', '🎮 FIFA tournament'], ['movie', '🍿 Movie night'], ['hunt', '🗺️ Treasure hunt'], ['food', '🍪 Food & drink'], ['vibe', '✨ Atmosphere']];
  var FACES = ['😕', '😐', '🙂', '😄', '🤩'];
  function sayHtml() {
    var S = WS.S, open = WS.feedbackOpen();
    var head = '<div class="ws-hunt-hero ws-rv" style="background:var(--ws-noise),radial-gradient(130% 100% at 50% 0%,#5a3fb8 0%,#2c1a6e 50%,#120a33 100%)"><span class="ws-kicker" style="color:#e3d8ff">Your say</span><h1><small>The Winter Social</small>How was it?</h1>' +
      '<p class="ws-p" style="color:rgba(255,255,255,.85);max-width:32ch;margin:8px auto 0">A minute of your time shapes next semester. Anonymous, no account needed.</p></div>';
    if (sayState.done || (S && S.feedback_done && sayState.step === 0)) {
      return head + '<div class="ws-card ws-done ws-rv" style="margin-top:14px"><div class="big">💛</div><h2>Thank you!</h2><p class="ws-p">Your feedback is in. Have a restful winter break, and we&rsquo;ll see you in semester two.</p>' +
        (sayState.done ? '' : '<button type="button" class="ws-linkbtn" data-fb-again>Change my answers</button>') + '</div>' +
        '<section class="ws-sec ws-rv">' + wrappedCard(true) + '</section>' +
        '<section class="ws-sec ws-rv"><a class="ws-btn ws-btn--red ws-btn--block" href="' + JUSTGIVING + '" target="_blank" rel="noopener">' + ICON.heart + 'Donate to Sickle Cell Society</a></section>';
    }
    if (!open) {
      return head + '<div class="ws-card ws-rv" style="margin-top:14px;text-align:center"><span class="ws-kicker">Opens on the night</span><p class="ws-p">The feedback form opens at ' + esc(FX.time(st().feedback_opens_at)) + ' on ' + esc(FX.day(st().feedback_opens_at)) + '.</p>' + countHtml(st().feedback_opens_at, 'Feedback opens in') + '</div>' +
        '<section class="ws-sec ws-rv"><div class="ws-sec-head"><div><span class="ws-kicker">In the meantime</span><h2 class="ws-h2">Vote in LACMS Wrapped</h2></div></div>' + wrappedCard() + '</section>';
    }
    if (sayState.step === 0) {
      return head + '<div class="ws-card ws-rv" style="margin-top:14px"><h2 class="ws-h2" style="font-size:1.25rem">Five quick taps</h2><p class="ws-p">Overall vibe, each activity, and anything you&rsquo;d change. Skip anything you didn&rsquo;t do.</p>' +
        '<button type="button" class="ws-btn ws-btn--gold ws-btn--block ws-shine" style="margin-top:14px" data-fb-start>Start the feedback' + ICON.arrow + '</button></div>' +
        '<section class="ws-sec ws-rv">' + wrappedCard(true) + '</section>';
    }
    return head;
  }
  function fbStepHtml() {
    var a = sayState.a, s = sayState.step, h = '<div class="ws-dots" aria-hidden="true">' + [1, 2, 3, 4].map(function (i) { return '<i class="' + (i === s ? 'on' : '') + '"></i>'; }).join('') + '</div><div class="ws-fb-step">';
    if (s === 1) {
      h += '<h2>Overall, how was the Winter Social?</h2><div class="ws-faces" role="group" aria-label="Overall rating">' + FACES.map(function (f, i) { return '<button type="button" class="ws-face" data-face="' + (i + 1) + '" aria-pressed="' + (a.overall === i + 1) + '" aria-label="' + (i + 1) + ' out of 5">' + f + '</button>'; }).join('') + '</div>' +
        '<p class="ws-p" style="margin-top:16px">Were you there as a&hellip;</p><div class="ws-chips" style="margin-top:8px">' + [['member', 'LACMS member'], ['not_member', 'Not a member'], ['unsure', 'Not sure']].map(function (x) { return '<button type="button" class="ws-chip" data-member="' + x[0] + '" aria-pressed="' + (a.member === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>';
    } else if (s === 2) {
      h += '<h2>Rate what you did</h2><p class="ws-p">Tap &ldquo;Skipped&rdquo; for anything you didn&rsquo;t do.</p><div style="margin-top:8px">' + ACTS.map(function (x) {
        var v = a.ratings[x[0]];
        return '<div class="ws-rate-row"><span>' + esc(x[1]) + '</span><div class="ws-stars" role="group" aria-label="' + esc(x[1]) + '">' +
          [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" class="ws-star' + (v && v >= n ? ' on' : '') + '" data-rate="' + x[0] + '" data-n="' + n + '" aria-label="' + n + ' stars">' + ICON.star + '</button>'; }).join('') +
          '<button type="button" class="ws-star na' + (v === 0 ? ' on' : '') + '" data-rate="' + x[0] + '" data-n="0">Skipped</button></div></div>';
      }).join('') + '</div>';
    } else if (s === 3) {
      h += '<h2>Your favourite part?</h2><div class="ws-chips" style="margin-top:10px">' + ACTS.map(function (x) { return '<button type="button" class="ws-chip" data-fav="' + esc(x[1]) + '" aria-pressed="' + (a.favourite === x[1]) + '">' + esc(x[1]) + '</button>'; }).join('') + '</div>' +
        '<p class="ws-p" style="margin-top:18px">Would you come to the next LACMS social?</p><div class="ws-chips" style="margin-top:8px">' + [['yes', 'Definitely 🙌'], ['maybe', 'Maybe'], ['no', 'Probably not']].map(function (x) { return '<button type="button" class="ws-chip" data-again="' + x[0] + '" aria-pressed="' + (a.again === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>';
    } else {
      h += '<h2>Anything to add?</h2><div class="ws-form"><label class="ws-field"><span>The best bit was&hellip;</span><textarea class="ws-textarea" data-txt="best" maxlength="500" placeholder="Optional">' + esc(a.best || '') + '</textarea></label>' +
        '<label class="ws-field"><span>Next time, we should&hellip;</span><textarea class="ws-textarea" data-txt="improve" maxlength="500" placeholder="Optional">' + esc(a.improve || '') + '</textarea></label>' +
        '<label class="ws-field"><span>An idea for a semester two event</span><input class="ws-input" data-txt="next_idea" maxlength="300" placeholder="Optional" value="' + esc(a.next_idea || '') + '"></label></div>';
    }
    h += '<p class="ws-err" data-fb-err></p><div style="display:grid;grid-template-columns:auto 1fr;gap:10px;margin-top:18px">' +
      (s > 1 ? '<button type="button" class="ws-btn ws-btn--ghost" data-fb-back aria-label="Back">&larr;</button>' : '<span></span>') +
      '<button type="button" class="ws-btn ws-btn--gold" data-fb-next>' + (s === 4 ? 'Send my feedback' : 'Next') + '</button></div></div>';
    return h;
  }
  var fbSheet = null;
  function openFb() {
    if (sayState.step < 1) sayState.step = 1;
    fbSheet = FX.sheet('<div data-fb-body>' + fbStepHtml() + '</div>', { label: 'Feedback', noFocus: true, onClose: function () { fbSheet = null; if (!sayState.done) sayState.step = 0; WS.sig.say = null; renderView('say'); } });
  }
  function fbRedraw() { if (!fbSheet) return; var b = $('[data-fb-body]', fbSheet.el); b.innerHTML = fbStepHtml(); fbSheet.sheet.scrollTop = 0; }
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-fb-start]') || e.target.closest('[data-fb-again]')) { FX.chime('tap'); openFb(); return; }
    if (!fbSheet || !fbSheet.el.contains(e.target)) return;
    var a = sayState.a, t;
    if ((t = e.target.closest('[data-face]'))) { a.overall = +t.getAttribute('data-face'); FX.buzz(10); FX.chime('tap'); fbRedraw(); return; }
    if ((t = e.target.closest('[data-member]'))) { a.member = t.getAttribute('data-member'); fbRedraw(); return; }
    if ((t = e.target.closest('[data-rate]'))) { a.ratings[t.getAttribute('data-rate')] = +t.getAttribute('data-n'); FX.buzz(6); fbRedraw(); return; }
    if ((t = e.target.closest('[data-fav]'))) { a.favourite = t.getAttribute('data-fav'); fbRedraw(); return; }
    if ((t = e.target.closest('[data-again]'))) { a.again = t.getAttribute('data-again'); fbRedraw(); return; }
    if (e.target.closest('[data-fb-back]')) { saveTxt(); sayState.step--; fbRedraw(); return; }
    if (e.target.closest('[data-fb-next]')) {
      saveTxt();
      var err = $('[data-fb-err]', fbSheet.el);
      if (sayState.step === 1 && !a.overall) { err.textContent = 'Pick a face for the overall rating.'; return; }
      if (sayState.step < 4) { sayState.step++; FX.chime('tap'); fbRedraw(); return; }
      sendFb(e.target.closest('[data-fb-next]'), err);
    }
  });
  function saveTxt() { if (!fbSheet) return; $$('[data-txt]', fbSheet.el).forEach(function (x) { sayState.a[x.getAttribute('data-txt')] = x.value; }); }
  function sendFb(btn, err) {
    if (sayState.sending) return;
    sayState.sending = true; btn.classList.add('is-busy');
    var a = sayState.a;
    FX.rpc('ws_feedback_submit', { p_voter: WS.voter, p: { overall: a.overall, ratings: a.ratings, favourite: a.favourite, again: a.again, member: a.member, best: a.best, improve: a.improve, next_idea: a.next_idea } }).then(function (r) {
      sayState.sending = false; btn.classList.remove('is-busy');
      if (r.data && r.data.ok) {
        sayState.done = true; if (fbSheet) fbSheet.close();
        if (WS.S) WS.S.feedback_done = true;
        WS.sig.say = null; renderView('say'); dots();
        FX.confetti({ count: 80 }); FX.chime('win'); FX.buzz([15, 40, 15]);
        return;
      }
      err.textContent = r.data && r.data.error === 'not_open' ? 'Feedback isn’t open yet.' : r.network ? 'No connection. Your answers are kept: try again in a moment.' : 'That didn’t send. Try again.';
    });
  }

  // ---------------------------------------------------------------------
  // Welcome overlay ("Welcome to LACMS Winter Social")
  function welcome() {
    var from = params.from || '';
    if (params.cp) return Promise.resolve();
    var seen = FX.ss.get('ws-welcomed');
    if (seen && from !== 'door') return Promise.resolve();
    FX.ss.set('ws-welcomed', '1');
    var recap = WS.recap();
    var short = recap || (from !== 'door' && WS.phase() !== 'live');
    var sub = recap ? 'Thank you for a wonderful week. Here&rsquo;s how it all went.' : from === 'door' ? 'Grab a drink, find a brush, and make yourself at home.' : from === 'poster' ? 'The Winter Treasure Hunt starts here.' : 'The final event of semester one.';
    var el = document.createElement('div');
    el.className = 'ws-welcome' + (short ? ' is-short' : '');
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Welcome to the LACMS Winter Social');
    var bulbs = ''; for (var i = 0; i < 9; i++) bulbs += '<i style="--i:' + i + '"></i>';
    el.innerHTML = '<div class="ws-bulbs" aria-hidden="true">' + bulbs + '</div><div class="ws-wl-inner"><img class="ws-wl-crest" src="Media/ACMS%20Branding/logo.png" alt="" width="92" height="92">' +
      '<div class="ws-wl-small">' + (recap ? 'Relive' : 'Welcome to') + '</div><h1 class="ws-wl-title"><span>The LACMS</span><span>Winter</span><span>Social</span></h1>' +
      '<div class="ws-wl-bar" aria-hidden="true"><i></i><i></i><i></i><i></i></div><p class="ws-wl-sub">' + (recap ? sub : esc(sub)) + '</p></div><div class="ws-wl-tap">Tap to come in</div>';
    document.body.appendChild(el);
    FX.lock();
    return new Promise(function (resolve) {
      var gone = false;
      function go() {
        if (gone) return; gone = true;
        FX.unlockAudio(); FX.chime('jingle');
        el.classList.add('is-leaving'); FX.unlock();
        window.setTimeout(function () { el.remove(); resolve(); if (pendingReveal) { var g = pendingReveal; pendingReveal = null; reveal(g); } }, 800);
      }
      el.addEventListener('click', go);
      el.addEventListener('keydown', go);
      window.setTimeout(go, FX.reduced() ? 1200 : (short ? 3300 : 5600));
      if (from === 'door') window.setTimeout(function () { FX.confetti({ count: 90, y: window.innerHeight * 0.3 }); }, short ? 1400 : 2600);
    });
  }

  // ---------------------------------------------------------------------
  WS.say = function (t) { var l = $('#ws-live'); if (l) { l.textContent = ''; window.setTimeout(function () { l.textContent = t; }, 40); } };

  // Start: pick the first tab, show the welcome, then load
  var startTab = (location.hash || '').slice(1);
  if (params.cp || params.from === 'poster') startTab = 'hunt';
  if (TABS.indexOf(startTab) === -1) startTab = 'home';
  renderAll();
  WS.go(startTab, { keepScroll: true });
  // After the welcome, the Instagram check (winter-igcheck.js) before anything hunt-related happens
  // (waits for the page's later scripts, which is where WS.igCheck comes from)
  var domReady = new Promise(function (r) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', r); else r(); });
  var wp = welcome().then(function () { return domReady; }).then(function () { return WS.igCheck ? WS.igCheck() : null; });
  WS.load().then(function () { schedule(); wp.then(function () { if (WS.views.hunt && WS.views.hunt.afterWelcome) WS.views.hunt.afterWelcome(); if (WS.afterStart) WS.afterStart(); }); });
  requestAnimationFrame(placeInd);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(placeInd);
})();
