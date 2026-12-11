/* LACMS Winter Social: the post-event recap (winter-social.html after the social has finished)
   Once js/winter-recap-data.js says the week is over, the portal stops being a countdown and becomes a look-back:
     Home    That's a wrap: the week in numbers, the three days, the hunt winner, the night's winners, photos, the charities
     Hunt    The treasure was found: the winner, your own hunt (if you took part), the six stops revealed, the envelopes
     Social  Every winner from the night, the Sip & Paint gallery, the £100 giveaway
   Give and Your say keep working as before (the feedback form stays open).
   Everything the database still has is used; the saved facts in winter-recap-data.js fill any gaps, so the page keeps
   telling the story after the hunt's personal data has been tidied away. Loaded before winter-social.js, which calls in. */
(function () {
  'use strict';
  var FX = window.WSFX;
  var R = window.WS_RECAP || null;
  if (!FX || !R) return;
  var esc = FX.esc;

  var JUSTGIVING = 'https://www.justgiving.com/page/lincoln-african-caribbean-medical-society-1?utm_medium=FA&utm_source=CL';
  // The games on the night, as set up in migration 140 (used when the database can't be reached)
  var GAMES = [
    { key: 'musical_chairs', title: 'Musical Chairs', emoji: '🪑' },
    { key: 'karaoke', title: 'Karaoke', emoji: '🎤' },
    { key: 'charades', title: 'Charades', emoji: '🎭' },
    { key: 'sip_paint', title: 'Sip & Paint', emoji: '🎨' },
    { key: 'fifa', title: 'FIFA Tournament', emoji: '🎮' }
  ];

  function WS() { return window.WS; }
  function S() { return WS() && WS().S; }
  function I(name) { return (WS() && WS().ICON && WS().ICON[name]) || ''; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function hunt() { return R.hunt || {}; }
  function night() { return R.night || {}; }

  // ---------------------------------------------------------------------
  // Facts: the database first, the saved file second
  function winners() {
    var db = (S() && S().games) || [], saved = night().games || [], out = [];
    var keys = db.length ? db.map(function (g) { return g.key; }) : GAMES.map(function (g) { return g.key; });
    saved.forEach(function (s) { if (keys.indexOf(s.key) === -1) keys.push(s.key); });
    keys.forEach(function (k) {
      var g = db.filter(function (x) { return x.key === k; })[0];
      var base = GAMES.filter(function (x) { return x.key === k; })[0] || {};
      var sv = saved.filter(function (x) { return x.key === k; })[0];
      var w = g && g.status === 'revealed' && g.winner && g.winner.text ? g.winner : null;
      out.push({
        key: k, title: (g && g.title) || (sv && sv.title) || base.title || k, emoji: (g && g.emoji) || (sv && sv.emoji) || base.emoji || '🏆',
        winner: w ? w.text : (sv && sv.winner) || null,
        sub: w ? w.sub : (sv && sv.sub) || null,
        runnerUp: w ? w.runner_up : (sv && sv.runnerUp) || null,
        photo: w && w.photo ? FX.publicUrl('winter-paint', w.photo) : null,
        votes: g && g.status === 'revealed' ? (g.total_votes || 0) : 0,
        game: g || null
      });
    });
    return out;
  }
  function crowned() { return winners().filter(function (w) { return w.winner; }); }
  function hunters() {
    if (hunt().hunters) return hunt().hunters;
    var h = S() && S().hunt;
    return h && h.players ? h.players : null;
  }
  function huntWinner() {
    var claimed = S() && S().hunt && S().hunt.claimed;
    return { name: hunt().winner || (claimed && claimed.name) || null, course: hunt().winnerCourse || (claimed && claimed.course) || null };
  }
  function votesCast() { return winners().reduce(function (n, w) { return n + (w.votes || 0); }, 0); }
  function paintings() {
    var g = S() && S().games && S().games.filter(function (x) { return x.key === 'sip_paint'; })[0];
    return g ? (g.nominees || []).filter(function (n) { return n.photo; }) : [];
  }

  // ---------------------------------------------------------------------
  // The photo album (Events page -> Add photos), found by slug or by name
  var album = null, albumAsked = false;
  function loadAlbum() {
    if (albumAsked || !FX.ready()) return;
    albumAsked = true;
    var sb = window.supabaseClient;
    Promise.all([
      Promise.resolve(sb.rpc('get_event_album_previews', { p_per_event: 8 })),
      Promise.resolve(sb.from('site_events').select('slug, name, starts_on').eq('is_active', true))
    ]).then(function (r) {
      if (r[0].error || r[1].error) return;
      var events = r[1].data || [], prev = {};
      (r[0].data || []).forEach(function (x) { prev[x.event_slug] = x; });
      var slug = R.albumSlug;
      if (!slug) {
        var m = events.filter(function (e) { return prev[e.slug] && /winter\s*social|winter-social/i.test(e.name + ' ' + e.slug); });
        if (!m.length) m = events.filter(function (e) { return prev[e.slug] && /winter/i.test(e.name + ' ' + e.slug) && String(e.starts_on || '').slice(0, 7) === '2026-12'; });
        if (m.length) slug = m[0].slug;
      }
      var p = slug && prev[slug];
      if (!p || !p.photos || !p.photos.length) return;
      album = { slug: slug, count: p.photo_count || p.photos.length, photos: p.photos.filter(function (x) { return x && x.thumb; }).map(function (x) { return sb.storage.from('event-photos').getPublicUrl(x.thumb).data.publicUrl; }) };
      var ws = WS(); if (ws) { ws.sig = {}; ws.renderAll(); }
    }, function () { /* no album: the section says photos are on their way */ });
  }

  // ---------------------------------------------------------------------
  // Pieces shared by the tabs
  function head(kicker, title, sub) {
    return '<div class="ws-sec-head ws-rv"><div><span class="ws-kicker">' + kicker + '</span><h2 class="ws-h2">' + title + '</h2>' + (sub ? '<p class="ws-p">' + sub + '</p>' : '') + '</div></div>';
  }
  function statsHtml(items) {
    items = items.filter(function (x) { return x && x.n != null && x.n !== 0; });
    if (!items.length) return '';
    return '<div class="wsr-stats">' + items.map(function (x, i) {
      var num = typeof x.n === 'number' ? '<b data-countup="' + x.n + '">' + x.n + '</b>' : '<b>' + esc(x.n) + '</b>';
      return '<div class="wsr-stat ws-rv" style="--d:' + i + '"><span class="wsr-stat-ico" aria-hidden="true">' + x.i + '</span>' + (x.pre ? '<b class="wsr-pre">' + x.pre + '</b>' : '') + num + '<small>' + x.t + '</small></div>';
    }).join('') + '</div>';
  }
  function winnerSpot(opts) {
    var w = huntWinner();
    if (!w.name) return '';
    return '<div class="wsr-spot ws-rv"' + (opts && opts.id ? ' id="' + opts.id + '"' : '') + '><div class="wsr-spot-rays" aria-hidden="true"></div>' +
      '<span class="wsr-spot-tag">Winter Treasure Hunt winner</span>' +
      '<div class="wsr-spot-trophy" aria-hidden="true">🏆</div>' +
      '<h3 class="wsr-spot-name">' + esc(w.name) + '</h3>' + (w.course ? '<p class="wsr-spot-sub">' + esc(w.course) + '</p>' : '') +
      '<p class="wsr-spot-line">First to check off all six stops across campus and claim the <b>' + esc(hunt().prize || '£25 gift card') + '</b>. What a hunt!</p>' +
      '<div class="wsr-giftcard" aria-hidden="true"><span>amazon <em>gift card</em></span><b>£25</b><i></i></div>' +
      (opts && opts.cta ? '<a class="ws-btn ws-btn--gold ws-btn--block" href="#hunt" data-go="hunt">See where the treasure was hidden' + I('arrow') + '</a>' : '') +
      '</div>';
  }
  function hallHtml(list) {
    return '<div class="wsr-hall">' + list.map(function (w, i) {
      return '<div class="wsr-medal ws-rv" style="--d:' + i + '">' +
        '<span class="wsr-medal-ico" aria-hidden="true">' + (w.photo ? '<img src="' + esc(w.photo) + '" alt="" loading="lazy" decoding="async">' : esc(w.emoji)) + '</span>' +
        '<span class="wsr-medal-body"><small>' + esc(w.title) + '</small><b>' + esc(w.winner) + '</b>' +
        (w.sub ? '<span>' + esc(w.sub) + '</span>' : '') + (w.runnerUp ? '<span class="ru">Runner-up: ' + esc(w.runnerUp) + '</span>' : '') + '</span>' +
        '<span class="wsr-medal-crown" aria-hidden="true">👑</span></div>';
    }).join('') + '</div>';
  }
  function giveawayHtml() {
    var n = night();
    if (!n.giveaway) return '';
    return '<div class="wsr-give ws-rv"><img src="Media/winter-social/partners/tension.webp" alt="" width="400" height="300" loading="lazy">' +
      '<div><span class="ws-kicker" style="color:#ffd0d2">On the night</span><b>' + esc(n.giveaway) + '</b>' +
      '<p>' + (n.giveawayWinner ? 'Won by <strong>' + esc(n.giveawayWinner) + '</strong>. ' : 'One lucky guest went home with it. ') +
      'Escape rooms, VR and racing sims at 53 Croft St. LACMS Gold members get 25% off there all year.</p></div></div>';
  }
  function photosHtml() {
    if (album && album.photos.length) {
      return '<section class="ws-sec">' + head('Photos', 'The night <span class="ws-script">in pictures</span>', plural(album.count, 'photo') + ' from the Winter Social.') +
        '<a class="wsr-film ws-rv" href="event-album.html?event=' + encodeURIComponent(album.slug) + '" aria-label="Open the Winter Social photo album">' +
        album.photos.slice(0, 8).map(function (u, i) { return '<span class="wsr-film-frame" style="--r:' + ((i % 2 ? 1 : -1) * (1 + (i % 3))) + 'deg"><img src="' + esc(u) + '" alt="" loading="lazy" decoding="async"></span>'; }).join('') +
        '</a><a class="ws-btn ws-btn--ghost ws-btn--block ws-rv" style="margin-top:12px" href="event-album.html?event=' + encodeURIComponent(album.slug) + '">📸 Open the full album' + I('arrow') + '</a></section>';
    }
    return '<section class="ws-sec">' + head('Photos', 'The night <span class="ws-script">in pictures</span>') +
      '<a class="wsr-soon ws-rv" href="gallery.html"><span aria-hidden="true">📸</span><div><b>Photos are on their way</b><small>The committee is picking the best shots. They&rsquo;ll appear here and in the LACMS gallery.</small></div>' + I('arrow') + '</a></section>';
  }
  function thanksCharityHtml(compact) {
    var r = R.raised || {}, facts = [];
    if (r.sickleCell) facts.push('<div><b>' + esc(r.sickleCell) + '</b><small>for The Sickle Cell Society</small></div>');
    if (r.foodbankItems) facts.push('<div><b>' + esc(r.foodbankItems) + '</b><small>tins and packets for Lincoln Foodbank</small></div>');
    return '<div class="wsr-thanks ws-rv"><div class="wsr-thanks-logos"><img src="Media/winter-social/logo-scs.webp" alt="Sickle Cell Society" width="275" height="130" loading="lazy"><img src="Media/winter-social/logo-fb.webp" alt="Lincoln Foodbank" width="330" height="120" loading="lazy"></div>' +
      '<h3>Thank you for giving</h3><p>Every entry donation went to <b>The Sickle Cell Society</b>, and every tin you brought went to <b>Lincoln Foodbank</b>, just in time for the coldest weeks of the year.</p>' +
      (facts.length ? '<div class="ws-facts-row">' + facts.join('') + '</div>' : '') +
      '<div class="wsr-thanks-cta"><a class="ws-btn ws-btn--red ws-btn--block" href="' + JUSTGIVING + '" target="_blank" rel="noopener">' + I('heart') + 'Our JustGiving page is still open</a>' +
      (compact ? '' : '<a class="ws-btn ws-btn--ghost ws-btn--block" href="#give" data-go="give">Meet our two charities</a>') + '</div></div>';
  }
  function moreHtml() {
    return '<section class="ws-sec">' + head('More from LACMS', 'Relive <span class="ws-script">semester one</span>') +
      '<div class="wsr-more">' +
      '<a class="wsr-more-card wsr-more-card--unity ws-rv" href="unity-cup.html"><span aria-hidden="true">⚽</span><div><b>The Unity Cup</b><small>Champions, top scorers and every result</small></div>' + I('arrow') + '</a>' +
      '<a class="wsr-more-card ws-rv" style="--d:1" href="events.html"><span aria-hidden="true">📅</span><div><b>Every LACMS event</b><small>Photo albums and what&rsquo;s next</small></div>' + I('arrow') + '</a>' +
      '</div></section>';
  }

  // ---------------------------------------------------------------------
  // HOME
  function home() {
    var ws = WS(), s = ws.settings(), list = crowned(), hw = huntWinner(), n = night();
    loadAlbum();
    var h = '<div class="ws-hero wsr-hero"><div class="ws-tag"><span class="ws-tag-ribbon" aria-hidden="true"></span>' +
      '<div class="ws-tag-crest"><img src="Media/ACMS%20Branding/logo.png" alt="" width="46" height="46"><span>The LACMS</span></div>' +
      '<h1 class="ws-title"><span class="w">Winter</span><span class="s" aria-label="Social">' + 'Social'.split('').map(function (c, i) { return '<span aria-hidden="true" style="--i:' + i + '">' + c + '</span>'; }).join('') + '</span></h1>' +
      '<div class="ws-band wsr-band">That&rsquo;s a wrap on semester one!</div>' +
      '<div class="ws-facts"><div class="d">' + esc(R.dates || 'December 2026') + '</div>' +
      '<div class="l">' + I('pin') + esc(n.venue ? n.venue.split(',')[0] : 'LMS0008') + ' &middot; <b>' + esc(n.time || (FX.time(s.event_starts_at) + ' – ' + FX.time(s.event_ends_at))) + '</b></div></div>' +
      '<div class="ws-count"><div class="ws-count-label">Thank you for coming</div><span class="ws-count-now wsr-now">💛 What a way to end the semester</span></div>' +
      '<div class="ws-hero-cta"><a class="ws-btn ws-btn--gold ws-btn--block ws-shine" href="#wsr-week" data-scroll-to="wsr-week">Relive the week' + I('arrow') + '</a>' +
      (ws.feedbackOpen() && !(S() && S().feedback_done) ? '<a class="ws-btn ws-btn--ghost ws-btn--block" href="#say" data-go="say">Tell us how it went</a>' : '<a class="ws-btn ws-btn--ghost ws-btn--block" href="#games" data-go="games">See every winner</a>') + '</div>' +
      '<div class="ws-tricolor" aria-hidden="true"><span></span><span></span><span></span><span></span></div></div></div>';

    // The week in numbers
    var hn = hunters(), votes = votesCast();
    h += '<section class="ws-sec">' + head('The week in numbers', 'Three days, <span class="ws-script">one community</span>') +
      statsHtml([
        { i: '🗺️', n: hn, t: hn === 1 ? 'treasure hunter' : 'treasure hunters' },
        { i: '📍', n: (hunt().stops || []).length || 6, t: 'stops hidden across campus' },
        { i: '🏆', n: list.length || null, t: list.length === 1 ? 'winner crowned' : 'winners crowned' },
        { i: '🗳️', n: votes || null, t: 'votes cast on the night' },
        { i: '🎁', n: 125, pre: '£', t: 'in prizes given away' },
        { i: '❤️', n: 2, t: 'charities supported' }
      ]) + '</section>';

    // The three days
    var days = [
      { d: 'Mon 7', e: '🎄', t: 'The countdown began', p: 'The portal opened, the posters went up and the practice round got everyone warmed up.', go: null },
      { d: 'Tue 8', e: '🗺️', t: 'The Winter Treasure Hunt', p: (hw.name ? '<b>' + esc(hw.name) + '</b> cracked all six riddles first and found the £25 gift card.' : 'Six riddles, six stops across campus and a £25 gift card at the end.'), go: 'hunt', cta: 'The hunt, revealed' },
      { d: 'Wed 9', e: '🎉', t: 'The Winter Social', p: 'Sip &amp; paint, musical chairs, karaoke, charades, a FIFA tournament and movie night in LMS0008.', go: 'games', cta: list.length ? 'See the winners' : 'The night' }
    ];
    h += '<section class="ws-sec" id="wsr-week">' + head('Three days of winter', 'One week, <span class="ws-script">three moments</span>') +
      '<ol class="wsr-time">' + days.map(function (x, i) {
        return '<li class="wsr-time-item ws-rv" style="--d:' + i + '"><span class="wsr-time-dot" aria-hidden="true">' + x.e + '</span><div class="wsr-time-card"><span class="wsr-time-date">' + x.d + ' Dec</span><b>' + x.t + '</b><p>' + x.p + '</p>' +
          (x.go ? '<a class="wsr-time-go" href="#' + x.go + '" data-go="' + x.go + '">' + x.cta + I('arrow') + '</a>' : '') + '</div></li>';
      }).join('') + '</ol></section>';

    // The hunt winner
    if (hw.name) h += '<section class="ws-sec">' + winnerSpot({ cta: true }) + '</section>';

    // The night's winners
    h += '<section class="ws-sec">' + head('Hall of fame', 'The night&rsquo;s <span class="ws-script">champions</span>') +
      (list.length ? hallHtml(list) + '<a class="ws-btn ws-btn--ghost ws-btn--block ws-rv" style="margin-top:12px" href="#games" data-go="games">Every game in full' + I('arrow') + '</a>'
        : '<a class="wsr-soon ws-rv" href="#games" data-go="games"><span aria-hidden="true">🏆</span><div><b>Crowned live on the night</b><small>Musical chairs, karaoke, charades, sip &amp; paint and FIFA. The winners are going up here.</small></div>' + I('arrow') + '</a>') +
      giveawayHtml() + '</section>';

    h += photosHtml();
    h += '<section class="ws-sec">' + thanksCharityHtml() + '</section>';

    // Your say + Wrapped
    if (ws.feedbackOpen() && !(S() && S().feedback_done)) {
      h += '<section class="ws-sec"><a class="wsr-say ws-rv" href="#say" data-go="say"><span aria-hidden="true">💬</span><div><b>Were you there? Tell us how it went</b><small>Five quick taps, anonymous. It shapes semester two.</small></div>' + I('arrow') + '</a></section>';
    }
    if (ws.wrappedCard) h += '<section class="ws-sec ws-rv">' + ws.wrappedCard(true) + '</section>';
    h += moreHtml();
    h += '<p class="ws-foot">Lincoln African Caribbean Medical Society &middot; <a href="index.html">lincolnacms.uk</a><br>See you in semester two. Questions? <a href="mailto:acms@lincolnsu.com">acms@lincolnsu.com</a></p>';
    return h;
  }

  // ---------------------------------------------------------------------
  // HUNT
  function huntView(raceHtml) {
    var ws = WS(), m = S() && S().me, hw = huntWinner(), stops = hunt().stops || [], tr = hunt().treasure;
    var h = '<div class="ws-hunt-hero ws-rv"><span class="ws-kicker">Tuesday 8 December &middot; the hunt is over</span><h1><small>The LACMS Winter</small>Treasure Hunt</h1>' +
      (window.WSMap ? '<div class="ws-map ws-map--hero"><span class="ws-map-tape" aria-hidden="true"></span>' + window.WSMap.svg({ stage: 6, finished: true, id: 'wsrm' }) + '</div>' : '') +
      '<p class="ws-map-cap">The treasure has been found. <span>Here&rsquo;s where it all was 🗺️</span></p>' +
      '<div class="ws-prize"><i>🏆</i>' + (hw.name ? 'Won by ' + esc(hw.name) : 'The £25 gift card has been claimed') + '</div></div>';

    if (hw.name) h += '<section class="ws-sec">' + winnerSpot() + '</section>';

    // Your own hunt, if this phone took part
    if (m) {
      var found = (m.found && m.found.length) || Math.min(6, m.stage || 0);
      var winnerIsMe = m.position === 1;
      h += '<section class="ws-sec"><div class="wsr-mine ws-rv"><span class="ws-kicker">Your hunt</span><h3>' + (winnerIsMe ? 'You won the treasure hunt! 🏆' : m.finished_at ? 'You checked off all six! 🎖️' : 'You found ' + found + ' of 6 stops') + '</h3>' +
        '<div class="wsr-pips" aria-label="' + found + ' of 6 stops">' + [1, 2, 3, 4, 5, 6].map(function (k) { return '<i class="' + (k <= found ? 'on' : '') + '"></i>'; }).join('') + '</div>' +
        '<p class="ws-p">' + (m.finished_at ? 'Finished ' + esc(FX.day(m.finished_at)) + ' at ' + esc(FX.time(m.finished_at)) + ' &middot; ' + esc(FX.dur(Date.parse(m.finished_at) - Date.parse(m.started_at))) + ' on the trail.' : 'Thanks for hunting, ' + esc(String(m.name || '').split(' ')[0]) + '. Every stop you found had an envelope waiting.') + '</p></div></section>';
    }

    // The numbers
    var hn = hunters(), fin = S() && S().hunt && S().hunt.finished;
    h += '<section class="ws-sec">' + statsHtml([
      { i: '🧭', n: hn, t: hn === 1 ? 'hunter took part' : 'hunters took part' },
      { i: '✅', n: fin || null, t: 'checked off all six' },
      { i: '📜', n: 7, t: 'riddles, read aloud by LACMS' },
      { i: '📩', n: 8, t: 'partner perks in the envelopes' }
    ]) + '</section>';

    // The route, revealed
    if (stops.length) {
      h += '<section class="ws-sec">' + head('The route, revealed', 'Where the six stops <span class="ws-script">really were</span>', 'Any order counted. Most hunters started at the Medical School printer.') +
        '<ol class="wsr-route">' + stops.map(function (s, i) {
          return '<li class="wsr-stop ws-rv" style="--d:' + i + '"><span class="wsr-stop-n" aria-hidden="true">' + esc(s.icon || '📍') + '<i>' + (i + 1) + '</i></span><div><b>' + esc(s.place) + '</b><small>' + esc(s.spot || '') + '</small></div></li>';
        }).join('') +
        (tr ? '<li class="wsr-stop wsr-stop--prize ws-rv" style="--d:' + stops.length + '"><span class="wsr-stop-n" aria-hidden="true">' + esc(tr.icon || '🎁') + '</span><div><b>The treasure: ' + esc(tr.place) + '</b><small>' + esc(tr.spot || '') + '</small></div></li>' : '') +
        '</ol></section>';
    }

    // The envelopes
    h += '<section class="ws-sec"><a class="wsr-soon wsr-soon--perks ws-rv" href="member-perks.html"><span aria-hidden="true">📩</span><div><b>Loved the envelopes?</b><small>Those discounts, up to 25% off around Lincoln, are a LACMS Gold membership perk all year round.</small></div>' + I('arrow') + '</a></section>';

    // The final standings, only if the committee announced them
    if (ws.announced() && raceHtml) {
      var race = raceHtml();
      if (race) h += race.replace('<span class="ws-live-pill" style="padding:3px 9px;font-size:.62rem;margin-right:6px">Live</span>', '').replace('on the trail', 'took part').replace(' finished so far', ' checked off all six').replace('>The race<', '>The final standings<');
    }
    h += '<p class="ws-foot">Thank you to everyone who hunted, and for leaving every strip where you found it 💛</p>';
    return h;
  }

  // ---------------------------------------------------------------------
  // SOCIAL (games)
  function games(gameCard) {
    var ws = WS(), all = winners(), list = all.filter(function (w) { return w.winner; }), pics = paintings();
    loadAlbum();
    var h = '<div class="ws-hunt-hero ws-rv" style="background:var(--ws-noise),radial-gradient(130% 100% at 50% 0%,#b8861c 0%,#6d4a06 50%,#2a1a04 100%)">' +
      '<span class="ws-kicker" style="color:#fff3d0">Wednesday 9 December &middot; LMS0008</span><h1><small>The Winter Social</small>Games &amp; Winners</h1>' +
      '<p class="ws-p" style="color:rgba(255,255,255,.85);max-width:34ch;margin:8px auto 0">The results are in. Here&rsquo;s everyone who was crowned on the night.</p></div>';
    h += '<section class="ws-sec">' + head('Hall of fame', 'The night&rsquo;s <span class="ws-script">champions</span>') +
      (list.length ? hallHtml(list) : '<div class="ws-empty ws-rv">The winners were crowned live on the night and are going up here shortly.</div>') + '</section>';
    var rest = all.filter(function (w) { return !w.winner; });
    if (rest.length && list.length) {
      h += '<section class="ws-sec">' + head('Also on the night', 'Played for <span class="ws-script">the glory</span>') +
        '<div class="wsr-also ws-rv">' + rest.map(function (w) { return '<span>' + esc(w.emoji) + ' ' + esc(w.title) + '</span>'; }).join('') + '</div></section>';
    }
    if (pics.length) {
      h += '<section class="ws-sec">' + head('Sip &amp; Paint', 'The <span class="ws-script">gallery</span>', plural(pics.length, 'masterpiece') + ' from the night.') +
        '<div class="wsr-gallery">' + pics.map(function (n, i) {
          return '<figure class="wsr-paint ws-rv" style="--d:' + (i % 6) + '"><img src="' + esc(FX.publicUrl('winter-paint', n.photo)) + '" alt="' + esc(n.label) + '’s painting" loading="lazy" decoding="async"><figcaption>' + esc(n.label) + '</figcaption></figure>';
        }).join('') + '</div></section>';
    }
    // Full vote breakdowns for the voted games
    var voted = ((S() && S().games) || []).filter(function (g) { return g.status === 'revealed' && g.kind === 'vote' && g.total_votes && !(g.key === 'sip_paint' && pics.length); });
    if (voted.length && gameCard) h += '<section class="ws-sec">' + head('How the votes fell', 'Every <span class="ws-script">vote</span> counted') + voted.map(gameCard).join('') + '</section>';
    h += '<section class="ws-sec">' + giveawayHtml() + '</section>';
    h += photosHtml();
    if (ws.wrappedCard) h += '<section class="ws-sec ws-rv">' + ws.wrappedCard(true) + '</section>';
    return h;
  }

  // ---------------------------------------------------------------------
  // After each redraw: numbers count up as they come into view
  var io = null;
  function after(host) {
    var els = Array.prototype.slice.call(host.querySelectorAll('[data-countup]'));
    if (!els.length || FX.reduced()) { els.forEach(function (e) { e.textContent = e.getAttribute('data-countup'); }); return; }
    if (!('IntersectionObserver' in window)) { els.forEach(function (e) { e.textContent = e.getAttribute('data-countup'); }); return; }
    if (!io) io = new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.isIntersecting) { io.unobserve(en.target); count(en.target); } }); }, { threshold: 0.4 });
    // Only numbers that are still below the fold count up; anything already on screen just shows its value.
    els.forEach(function (e) { if (e.getBoundingClientRect().top > window.innerHeight) { e.textContent = '0'; io.observe(e); } });
  }
  function count(el) {
    var to = +el.getAttribute('data-countup'), t0 = 0, dur = Math.min(1600, 500 + to * 12);
    function step(t) { if (!t0) t0 = t; var p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = Math.round(to * e); if (p < 1) requestAnimationFrame(step); }
    requestAnimationFrame(step);
  }

  // "Relive the week" scrolls within the page
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-scroll-to]'); if (!a) return;
    var t = document.getElementById(a.getAttribute('data-scroll-to')); if (!t) return;
    e.preventDefault(); FX.buzz(8);
    t.scrollIntoView({ behavior: FX.reduced() ? 'auto' : 'smooth', block: 'start' });
  });

  window.WSRecap = { home: home, hunt: huntView, games: games, after: after, thanks: thanksCharityHtml };
})();
