/* Winter Social HQ (winter-social-hq.html): the committee's side of the Winter Social portal.
   Who can open it: the president, and anyone given "Dashboard: Winter Social HQ" in Hub Access (migration 140).
   Tabs: the live race (shareable as an Instagram story), the hunters and their photos, the games on the night,
   feedback, settings (times, banner, clues) and the QR codes with their scan counts. */
(function () {
  'use strict';
  var FX = window.WSFX, esc = FX.esc;
  var root = document.getElementById('hq-root');
  var $ = function (s, r) { return (r || root).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || root).querySelectorAll(s)); };
  var D = null, tab = FX.ss.get('ws-hq-tab') || 'race', busy = false, lastSig = '', prevStages = {}, newIds = {};
  var signed = {}, showPlaces = false, showPhotos = false, filter = '';
  var PHASES = [['', 'Automatic (by the dates)'], ['promo', 'Countdown (before the hunt)'], ['hunt', 'Treasure hunt day'], ['live', 'Live on the night'], ['after', 'After the event']];

  function gate(title, text, btn) {
    root.innerHTML = '<div class="hq-gate ws-card"><h1 class="ws-h2">' + title + '</h1><p class="ws-p">' + text + '</p>' + (btn || '') + '</div>';
  }
  if (!FX.ready()) { gate('Not connected', 'The website isn’t connected to the database yet.'); return; }

  supabaseClient.auth.getSession().then(function (r) {
    var s = r.data && r.data.session;
    if (!s) { gate('Sign in first', 'Winter Social HQ is for the committee. Sign in with your LACMS account, then come back to this page.', '<a class="ws-btn ws-btn--gold ws-btn--block" style="margin-top:16px" href="member-login.html">Sign in</a>'); return; }
    load().then(function () { window.setInterval(function () { if (document.visibilityState === 'visible' && !editing()) load(true); }, 6000); });
  });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && D) load(true); });

  function editing() { var a = document.activeElement; return a && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); }

  function load(quiet) {
    if (busy) return Promise.resolve();
    busy = true;
    return FX.rpc('ws_admin_get', {}).then(function (r) {
      busy = false;
      if (r.error || !r.data || !r.data.ok) {
        var m = (r.error && r.error.message) || '';
        if (/not allowed/i.test(m)) gate('No access yet', 'Ask the president to give you “Dashboard: Winter Social HQ” in Hub Access.');
        else if (!D) gate('Not set up yet', 'In Supabase, open the SQL Editor and run <code>db/migrations/140-winter-social.sql</code>, then the private <code>winter-hunt-secrets.sql</code> file. Then reload this page.<br><br><small>' + esc(m) + '</small>');
        return;
      }
      FX.syncClock(r.data.now);
      var sig = JSON.stringify(r.data);
      if (quiet && sig === lastSig) return;
      lastSig = sig;
      // Who moved since last time (for the glow on the race)
      r.data.players.forEach(function (p) { if (prevStages[p.id] != null && prevStages[p.id] !== p.stage) newIds[p.id] = Date.now(); prevStages[p.id] = p.stage; });
      D = r.data;
      return signPhotos().then(function () { if (!(quiet && editing())) render(); });
    });
  }

  // Signed links for private hunt photos (an hour each)
  function signPhotos() {
    var need = [];
    D.players.forEach(function (p) { p.checkins.forEach(function (c) { if (c.photo && !signed[c.photo]) need.push(c.photo); }); });
    if (!need.length) return Promise.resolve();
    return supabaseClient.storage.from('winter-hunt').createSignedUrls(need, 3600).then(function (r) {
      (r.data || []).forEach(function (x) { if (x.signedUrl) signed[x.path] = x.signedUrl; });
    }, function () {});
  }
  function photoUrl(p) { return p ? signed[p] || '' : ''; }
  function lastPhoto(pl) { for (var i = pl.checkins.length - 1; i >= 0; i--) if (pl.checkins[i].photo) return photoUrl(pl.checkins[i].photo); return ''; }

  // ---------------------------------------------------------------------
  function render() {
    var live = D.hunt_live, s = D.settings;
    var pill = document.getElementById('hq-live'); pill.hidden = !live; pill.textContent = live ? 'Hunt live' : '';
    var tabs = [['race', 'Live race'], ['hunters', 'Hunters (' + D.players.length + ')'], ['games', 'Games'], ['feedback', 'Feedback (' + D.feedback.count + ')'], ['settings', 'Settings'], ['qr', 'QR & print']];
    var y = window.scrollY;
    root.innerHTML = '<div class="hq-tabs" role="tablist">' + tabs.map(function (t) { return '<button type="button" class="hq-tab" role="tab" data-tab="' + t[0] + '" aria-selected="' + (tab === t[0]) + '">' + esc(t[1]) + '</button>'; }).join('') + '</div>' +
      '<p class="hq-msg" data-msg role="status"></p><div data-pane>' + ({ race: raceHtml, hunters: huntersHtml, games: gamesHtml, feedback: feedbackHtml, settings: settingsHtml, qr: qrHtml }[tab])() + '</div>';
    window.scrollTo(0, y);
  }
  function msg(t, bad) { var el = $('[data-msg]'); if (!el) { FX.toast(t, bad); return; } el.textContent = t || ''; el.className = 'hq-msg' + (t ? (bad ? ' is-bad' : ' is-ok') : ''); if (t) window.setTimeout(function () { if (el.textContent === t) { el.textContent = ''; } }, 5000); }
  function call(fn, args, okText) {
    return FX.rpc(fn, args).then(function (r) {
      if (r.error || (r.data && r.data.ok === false)) { msg((r.error && r.error.message) || (r.data && r.data.error) || 'That didn’t work.', true); return false; }
      if (okText) { msg(okText); FX.chime('ok'); }
      lastSig = ''; return load().then(function () { return true; });
    });
  }

  // ---------------------------------------------------------------------
  // RACE
  function raceHtml() {
    var P = D.players.filter(function (p) { return !p.flagged && !p.test; });
    var fin = P.filter(function (p) { return p.finished_at; });
    var photos = 0, hints = 0;
    P.forEach(function (p) { photos += p.checkins.filter(function (c) { return c.photo; }).length; hints += (p.hints || []).length; });
    var winner = P.filter(function (p) { return p.position === 1; })[0];
    var h = '<div class="hq-stats"><div class="hq-stat"><b>' + P.length + '</b><small>hunters</small></div><div class="hq-stat"><b>' + fin.length + '</b><small>finished</small></div><div class="hq-stat"><b>' + photos + '</b><small>check-in photos</small></div><div class="hq-stat"><b>' + hints + '</b><small>hints used</small></div></div>';
    if (winner && !(D.settings && D.settings.announce_winner)) h += '<p class="ws-small" style="margin:12px 2px 0">🤫 Not announced on the portal yet. Switch on <b>Announce the winner</b> in Settings when you&rsquo;re ready.</p>';
    if (winner) h += '<div class="ws-claimed" style="margin-top:12px"><i>🏆</i><div><b>' + esc(winner.name) + ' found the gift card</b><span>' + esc(winner.course) + ', ' + esc(winner.year) + ' &middot; ' + esc(FX.time(winner.finished_at)) + ' &middot; <a href="mailto:' + esc(winner.email) + '">' + esc(winner.email) + '</a>' + (winner.instagram ? '<br>' + (winner.ig_verified ? '✓ Instagram checked (@' + esc(winner.instagram) + ')' : '⚠️ Before handing over the prize, check <a href="https://www.instagram.com/' + esc(winner.instagram) + '/" target="_blank" rel="noopener">@' + esc(winner.instagram) + '</a> follows us and liked the post, then tap &ldquo;Follows &amp; liked&rdquo; in Hunters.') : '') + '</span></div></div>';
    h += '<div class="hq-track"><div class="hq-track-head"><h2>The race</h2><span class="ws-live-pill">' + esc(FX.time(new Date(FX.now()).toISOString())) + '</span></div><div class="hq-lanes">';
    for (var i = 6; i >= 0; i--) {
      var st = D.stages[i] || {}, here = P.filter(function (p) { return p.stage === i; });
      var name = i === 0 ? 'Just joined' : i === 6 ? 'All six: on the final scroll' : 'checked off';
      h += '<div class="hq-lane' + (i === 6 ? ' is-prize' : '') + '"><div class="hq-lane-l"><b><i>' + ['🎄', '🌉', '🛗', '🦉', '📚', '🎯', '🎁'][i] + '</i>' + (i ? i + ' of 6' : 'Start') + '</b><small>' + esc(name) + '</small></div><div class="hq-lane-runners">' +
        (here.length ? here.map(function (p) {
          var ph = lastPhoto(p), fresh = newIds[p.id] && Date.now() - newIds[p.id] < 20000;
          return '<button type="button" class="hq-token av-' + (p.col % 8) + (fresh ? ' is-new' : '') + '" data-player="' + esc(p.id) + '" title="' + esc(p.name) + '" aria-label="' + esc(p.name) + '">' + esc(p.name.charAt(0).toUpperCase()) + (ph ? '<img src="' + esc(ph) + '" alt="" loading="lazy">' : '') + '</button>';
        }).join('') : '<small style="opacity:.5">&ndash;</small>') + '</div></div>';
    }
    h += '</div></div>';
    h += '<div class="ws-card" style="margin-top:12px"><span class="ws-kicker">Share it</span><h3 class="ws-h2" style="font-size:1.2rem">Post the race to the story</h3><p class="ws-p">Makes a 1080&times;1920 image of the race right now. On a phone, &ldquo;Share&rdquo; opens Instagram straight away.</p>' +
      '<label class="ws-check" style="margin-top:12px"><input type="checkbox" data-opt="places"' + (showPlaces ? ' checked' : '') + '><span>Show the stop names (leave off while the hunt is running so the clues aren&rsquo;t spoiled)</span></label>' +
      '<label class="ws-check" style="margin-top:10px"><input type="checkbox" data-opt="photos"' + (showPhotos ? ' checked' : '') + '><span>Use hunters&rsquo; latest photos as their race pieces (only if they&rsquo;re happy to be posted)</span></label>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px"><button type="button" class="ws-btn ws-btn--gold" data-story="share">Share story</button><button type="button" class="ws-btn ws-btn--ghost" data-story="save">Save image</button></div><div data-story-prev></div></div>';
    // Feed
    var feed = [];
    D.players.forEach(function (p) { p.checkins.forEach(function (c) { feed.push({ p: p, c: c }); }); });
    feed.sort(function (a, b) { return Date.parse(b.c.at) - Date.parse(a.c.at); });
    h += '<section class="ws-sec"><div class="ws-sec-head"><div><span class="ws-kicker">Latest check-ins</span><h2 class="ws-h2" style="font-size:1.25rem">As they happen</h2></div></div><div class="hq-feed">' +
      (feed.slice(0, 25).map(function (x) {
        var u = photoUrl(x.c.photo);
        return '<div class="hq-feed-row">' + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener"><img src="' + esc(u) + '" alt="" loading="lazy"></a>' : '<span class="ph">📍</span>') +
          '<div><b>' + esc(x.p.name) + '</b> checked off ' + esc(String((D.stages[x.c.stage] || {}).place || 'stop ' + x.c.stage).split(':')[0]) + '<small>' + esc(x.p.course) + ' &middot; ' + esc(FX.ago(x.c.at)) + (x.c.status === 'rejected' ? ' &middot; photo rejected' : '') + '</small></div><span class="ws-small">' + esc(FX.time(x.c.at)) + '</span></div>';
      }).join('') || '<div class="ws-empty">No check-ins yet.</div>') + '</div></section>';
    return h;
  }

  // ---------------------------------------------------------------------
  // HUNTERS
  function huntersHtml() {
    var list = D.players.filter(function (p) { if (!filter) return true; var f = filter.toLowerCase(); return (p.name + ' ' + p.email + ' ' + p.course).toLowerCase().indexOf(f) !== -1; });
    var h = '<input class="ws-input" type="search" placeholder="Search name, email or course" value="' + esc(filter) + '" data-filter style="margin-bottom:12px">';
    if (!list.length) return h + '<div class="ws-empty">' + (D.players.length ? 'Nobody matches that.' : 'No hunters yet. They appear here as soon as they sign up.') + '</div>';
    h += list.map(function (p) {
      var cells = '';
      for (var i = 1; i <= 6; i++) {
        var c = p.checkins.filter(function (x) { return x.stage === i; })[0];
        if (c && c.photo) cells += '<a href="' + esc(photoUrl(c.photo)) + '" target="_blank" rel="noopener" class="' + (c.status === 'rejected' ? 'is-rejected' : '') + '" data-photo="' + esc(c.id) + '"><span class="n">' + i + '</span><img src="' + esc(photoUrl(c.photo)) + '" alt="Stop ' + i + '" loading="lazy"></a>';
        else cells += '<span>' + (c ? '✓ ' + i : i) + '</span>';
      }
      return '<div class="hq-player' + (p.flagged ? ' is-flagged' : '') + '"><div class="hq-player-top"><span class="ws-runner" style="padding:0;border:0;background:none;display:block"><span class="av av-' + (p.col % 8) + '" style="width:44px;height:44px;display:grid;place-items:center;border-radius:50%;font-weight:800">' + esc(p.name.charAt(0).toUpperCase()) + '</span></span>' +
        '<div><b>' + esc(p.name) + (p.position ? ' &middot; ' + (p.position === 1 ? '🏆 1st' : '#' + p.position) : '') + '</b><small>' + esc(p.course) + ', ' + esc(p.year) + ' &middot; <a href="mailto:' + esc(p.email) + '" style="color:var(--ws-gold)">' + esc(p.email) + '</a></small>' +
        (p.instagram ? '<small>Instagram: <a href="https://www.instagram.com/' + esc(p.instagram) + '/" target="_blank" rel="noopener" style="color:var(--ws-gold)">@' + esc(p.instagram) + '</a> ' + (p.ig_verified ? '<b style="color:#b9f2cf">✓ checked</b>' : '<span style="color:#ffe7a3">not checked yet</span>') + '</small>' : '') +
        '<small>' + p.stage + '/6 checked off &middot; started ' + esc(FX.time(p.started_at)) + (p.finished_at ? ' &middot; finished ' + esc(FX.time(p.finished_at)) + ' (' + esc(FX.dur(Date.parse(p.finished_at) - Date.parse(p.started_at))) + ')' : ' &middot; last move ' + esc(FX.ago(p.stage_at))) + ((p.hints || []).length ? ' &middot; ' + p.hints.length + ' hint' + (p.hints.length > 1 ? 's' : '') : '') + '</small>' +
        (p.note ? '<small style="color:#ffe7a3">Note: ' + esc(p.note) + '</small>' : '') + '</div><span class="ws-status' + (p.test ? ' is-soon' : p.flagged ? ' is-closed' : p.finished_at ? ' is-revealed' : ' is-live') + '">' + (p.test ? '🧪 Test' : p.flagged ? 'Hidden' : p.finished_at ? 'Finished' : 'Hunting') + '</span></div>' +
        '<div class="hq-photos">' + cells + '</div>' +
        '<div class="hq-actions"><button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" data-act="' + (p.flagged ? 'unflag' : 'flag') + '" data-id="' + esc(p.id) + '">' + (p.flagged ? 'Show on the race again' : 'Hide from the race') + '</button>' +
        '<select class="ws-select" style="min-height:40px;width:auto;padding:8px 36px 8px 12px;font-size:14px" data-stage="' + esc(p.id) + '" aria-label="Move back to a stop"><option value="">Move back to&hellip;</option>' + [0, 1, 2, 3, 4, 5].filter(function (n) { return n < p.stage; }).map(function (n) { return '<option value="' + n + '">' + (n ? n + ' checked off' : 'The start') + '</option>'; }).join('') + '</select>' +
        (p.instagram ? '<button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" data-act="' + (p.ig_verified ? 'unverify' : 'verify') + '" data-id="' + esc(p.id) + '">' + (p.ig_verified ? 'Undo Instagram check' : '✓ Follows &amp; liked') + '</button>' : '') +
        '<button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" data-act="note" data-id="' + esc(p.id) + '">Note</button>' +
        '<button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" style="color:#ffb3b6" data-act="delete" data-id="' + esc(p.id) + '">Delete</button></div></div>';
    }).join('');
    return h + '<p class="ws-small" style="margin-top:12px">Tap a photo to open it full size. Long-press (or right-click) a photo and choose &ldquo;Reject&rdquo; below it if it isn&rsquo;t at the right place.</p>';
  }

  // ---------------------------------------------------------------------
  // GAMES
  var STATUS = [['soon', 'Coming up'], ['live', 'Voting open'], ['closed', 'Closed'], ['revealed', 'Winner shown']];
  function gamesHtml() {
    var h = '<div class="ws-card"><p class="ws-p" style="margin:0">Run each game from here on the night: open voting, add people, then reveal the winner. Everyone on the portal sees the reveal live, with confetti.</p>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px"><button type="button" class="ws-btn ws-btn--gold ws-btn--sm" data-story="winners">Share winners story</button><button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" data-story="winners-save">Save winners image</button></div></div>';
    h += D.games.map(function (g) {
      var noms = g.nominees, max = 0; noms.forEach(function (n) { if (n.votes > max) max = n.votes; });
      var pend = noms.filter(function (n) { return n.status === 'pending'; });
      return '<div class="ws-card" data-game="' + esc(g.key) + '"><div style="display:flex;align-items:center;gap:12px"><span style="font-size:1.8rem">' + esc(g.emoji || '🎲') + '</span><div style="flex:1"><h3 class="ws-h2" style="font-size:1.2rem">' + esc(g.title) + '</h3><small class="ws-small">' + (g.kind === 'vote' ? 'Everyone votes' : 'Committee decides') + ' &middot; ' + g.total_votes + ' vote' + (g.total_votes === 1 ? '' : 's') + '</small></div>' +
        '<button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" data-kind="' + esc(g.key) + '">' + (g.kind === 'vote' ? 'Make it judged' : 'Make it a vote') + '</button></div>' +
        '<div class="ws-chips" style="margin-top:12px">' + STATUS.map(function (s) { return '<button type="button" class="ws-chip" data-status="' + s[0] + '" data-g="' + esc(g.key) + '" aria-pressed="' + (g.status === s[0]) + '">' + s[1] + '</button>'; }).join('') + '</div>' +
        (pend.length ? '<div style="margin-top:12px"><span class="ws-kicker">Waiting for approval</span>' + pend.map(function (n) {
          return '<div class="hq-nom"><div style="display:flex;gap:10px;align-items:center">' + (n.photo ? '<a href="' + esc(FX.publicUrl('winter-paint', n.photo)) + '" target="_blank" rel="noopener"><img src="' + esc(FX.publicUrl('winter-paint', n.photo)) + '" alt=""></a>' : '') + '<div><b>' + esc(n.label) + '</b><small class="ws-small" style="display:block">' + esc(n.sub || '') + '</small></div></div>' +
            '<div style="display:flex;gap:6px"><button type="button" class="ws-btn ws-btn--green ws-btn--sm" data-nom-status="approved" data-id="' + esc(n.id) + '">Approve</button><button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" data-nom-del="' + esc(n.id) + '">✕</button></div></div>';
        }).join('') + '</div>' : '') +
        (g.kind === 'vote' ? '<div style="margin-top:12px">' + noms.filter(function (n) { return n.status !== 'pending'; }).map(function (n) {
          return '<div class="hq-nom"><div style="display:flex;gap:10px;align-items:center;min-width:0">' + (n.photo ? '<img src="' + esc(FX.publicUrl('winter-paint', n.photo)) + '" alt="">' : '') + '<div style="min-width:0;flex:1"><b>' + esc(n.label) + '</b>' + (n.status === 'hidden' ? ' <small class="ws-small">(hidden)</small>' : '') + '<small class="ws-small" style="display:block">' + esc(n.sub || '') + '</small><div class="meter"><i style="width:' + (max ? Math.round(n.votes * 100 / max) : 0) + '%"></i></div></div></div>' +
            '<div style="display:flex;gap:6px;align-items:center"><b class="ws-pct">' + n.votes + '</b><button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" data-win="' + esc(n.id) + '" data-g="' + esc(g.key) + '" aria-pressed="' + (g.winner_nominee === n.id) + '"' + (g.winner_nominee === n.id ? ' style="background:var(--ws-gold);color:#2a1405"' : '') + '>👑</button>' +
            '<button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" data-nom-status="' + (n.status === 'hidden' ? 'approved' : 'hidden') + '" data-id="' + esc(n.id) + '">' + (n.status === 'hidden' ? 'Show' : 'Hide') + '</button></div></div>';
        }).join('') +
          '<form class="ws-form" data-add-nom="' + esc(g.key) + '" style="grid-template-columns:1fr 1fr auto;gap:8px;margin-top:10px"><input class="ws-input" name="label" placeholder="Name" maxlength="60" style="min-height:44px"><input class="ws-input" name="sub" placeholder="' + (g.key === 'karaoke' ? 'Song' : 'Detail (optional)') + '" maxlength="80" style="min-height:44px"><button class="ws-btn ws-btn--gold ws-btn--sm" type="submit">Add</button></form>' +
          '<p class="ws-small" style="margin-top:8px">Most votes: <b>' + esc((noms.slice().sort(function (a, b) { return b.votes - a.votes; })[0] || {}).label || '–') + '</b>. Tap 👑 to choose the winner, then &ldquo;Winner shown&rdquo; to reveal it.</p></div>' : '') +
        '<form class="ws-form" data-win-text="' + esc(g.key) + '" style="margin-top:12px"><div class="hq-row hq-row--2"><label class="ws-field"><span>Winner' + (g.kind === 'vote' ? ' (or leave blank to use 👑)' : '') + '</span><input class="ws-input" name="w" maxlength="80" value="' + esc(g.winner_text || '') + '" placeholder="e.g. Team Jollof"></label>' +
        '<label class="ws-field"><span>Runner-up (optional)</span><input class="ws-input" name="r" maxlength="80" value="' + esc(g.runner_up_text || '') + '"></label></div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button type="submit" class="ws-btn ws-btn--ghost ws-btn--sm">Save</button><button type="button" class="ws-btn ws-btn--gold ws-btn--sm" data-reveal="' + esc(g.key) + '">Save &amp; reveal 🎉</button></div></form>' +
        (g.total_votes ? '<button type="button" class="ws-linkbtn" style="color:#ffb3b6" data-reset="' + esc(g.key) + '">Reset this game&rsquo;s votes</button>' : '') + '</div>';
    }).join('');
    return h;
  }

  // ---------------------------------------------------------------------
  // FEEDBACK
  var ACT = { sip_paint: '🎨 Sip & Paint', games: '🎲 Games & prizes', karaoke: '🎤 Karaoke', fifa: '🎮 FIFA', movie: '🍿 Movie night', hunt: '🗺️ Treasure hunt', food: '🍪 Food & drink', vibe: '✨ Atmosphere' };
  function feedbackHtml() {
    var F = D.feedback, L = F.list;
    if (!L.length) return '<div class="ws-empty">No feedback yet. The form opens on the portal at ' + esc(FX.time(D.settings.feedback_opens_at)) + ' on ' + esc(FX.day(D.settings.feedback_opens_at)) + '.</div>';
    var sums = {}, again = { yes: 0, maybe: 0, no: 0 }, fav = {};
    L.forEach(function (f) {
      Object.keys(f.ratings || {}).forEach(function (k) { var v = f.ratings[k]; if (v > 0) { sums[k] = sums[k] || [0, 0]; sums[k][0] += v; sums[k][1]++; } });
      if (f.again) again[f.again]++;
      if (f.favourite) fav[f.favourite] = (fav[f.favourite] || 0) + 1;
    });
    var h = '<div class="hq-stats"><div class="hq-stat"><b>' + F.count + '</b><small>responses</small></div><div class="hq-stat"><b>' + (F.overall || '–') + '<small style="display:inline;font-size:.5em"> / 5</small></b><small>overall</small></div><div class="hq-stat"><b>' + Math.round(again.yes * 100 / Math.max(1, L.length)) + '%</b><small>would definitely come again</small></div><div class="hq-stat"><b>' + esc(Object.keys(fav).sort(function (a, b) { return fav[b] - fav[a]; })[0] || '–') + '</b><small>favourite part</small></div></div>';
    h += '<div class="ws-card" style="margin-top:12px"><span class="ws-kicker">Each activity</span>' + Object.keys(ACT).map(function (k) {
      var s = sums[k]; var avg = s ? s[0] / s[1] : 0;
      return '<div class="hq-nom"><div style="flex:1"><b>' + esc(ACT[k]) + '</b><div class="meter"><i style="width:' + (avg * 20) + '%"></i></div></div><b class="ws-pct">' + (s ? avg.toFixed(1) + ' <small class="ws-small">(' + s[1] + ')</small>' : '–') + '</b></div>';
    }).join('') + '</div>';
    h += '<div class="ws-card"><span class="ws-kicker">What people said</span>' + L.filter(function (f) { return f.best || f.improve || f.next_idea; }).map(function (f) {
      return '<div class="hq-quote">' + ['😕', '😐', '🙂', '😄', '🤩'][f.overall - 1] + ' ' + (f.best ? '<b>Best bit:</b> ' + esc(f.best) + '<br>' : '') + (f.improve ? '<b>Next time:</b> ' + esc(f.improve) + '<br>' : '') + (f.next_idea ? '<b>Idea:</b> ' + esc(f.next_idea) : '') + '</div>';
    }).join('') + '</div>';
    h += '<button type="button" class="ws-btn ws-btn--ghost ws-btn--block" data-csv>Download all feedback (CSV)</button>';
    return h;
  }

  // ---------------------------------------------------------------------
  // SETTINGS
  function toLocal(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    var p = {}; new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day + 'T' + (p.hour === '24' ? '00' : p.hour) + ':' + p.minute;
  }
  function fromLocal(v) {
    if (!v) return null;
    var guess = new Date(v + ':00Z');
    for (var i = 0; i < 2; i++) { var shown = toLocal(guess.toISOString()); var diff = Date.parse(v + ':00Z') - Date.parse(shown + ':00Z'); guess = new Date(guess.getTime() + diff); }
    return guess.toISOString();
  }
  function settingsHtml() {
    var s = D.settings;
    function dt(k, label) { return '<label class="ws-field"><span>' + label + '</span><input class="ws-input" type="datetime-local" data-set="' + k + '" value="' + esc(toLocal(s[k])) + '"></label>'; }
    function sw(k, label, on) { return '<label class="ws-check"><input type="checkbox" data-sw="' + k + '"' + (on ? ' checked' : '') + '><span>' + label + '</span></label>'; }
    var missing = D.stages.filter(function (x) { return !x.clue; }).length;
    var h = '<div class="ws-card"><span class="ws-kicker">Live banner</span><p class="ws-p">Shows across the top of the portal for everyone, straight away.</p><div class="ws-form"><input class="ws-input" data-ann maxlength="160" value="' + esc(s.announcement || '') + '" placeholder="e.g. Karaoke voting is open!">' +
      '<div class="ws-chips">' + ['🎤 Karaoke voting is open!', '🎨 Enter your painting for Sip & Paint', '🎮 FIFA final starting now', '🍿 Movie night starting in 5 minutes', '❤️ Donate to the Sickle Cell Society'].map(function (t) { return '<button type="button" class="ws-chip" data-ann-preset="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button type="button" class="ws-btn ws-btn--gold ws-btn--sm" data-ann-save>Show banner</button><button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" data-ann-clear>Remove banner</button></div></div></div>';
    h += '<div class="ws-card"><span class="ws-kicker">What the portal shows</span><label class="ws-field" style="margin-top:8px"><span>Mode</span><select class="ws-select" data-phase>' + PHASES.map(function (p) { return '<option value="' + p[0] + '"' + ((s.phase_override || '') === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select></label><p class="ws-small" style="margin-top:8px">Leave on Automatic: it switches by itself on Tuesday morning, Wednesday evening and after the event.</p></div>';
    h += '<div class="ws-card"><span class="ws-kicker">Times (UK time)</span><div class="ws-form"><div class="hq-row hq-row--2">' + dt('hunt_opens_at', 'Hunt opens') + dt('hunt_closes_at', 'Hunt closes') + '</div><div class="hq-row hq-row--2">' + dt('event_starts_at', 'Social starts') + dt('event_ends_at', 'Social ends') + '</div>' + dt('feedback_opens_at', 'Feedback opens') +
      '<button type="button" class="ws-btn ws-btn--gold ws-btn--sm" data-save-times>Save times</button></div></div>';
    h += '<div class="ws-card"><span class="ws-kicker">The hunt</span><div class="ws-form">' + sw('hunt_paused', '<b>Pause the hunt</b> (nobody can join or check in)', s.hunt_paused) + sw('public_race', '<b>Show the live race</b> on the portal (first names and courses only)', s.public_race) + sw('announce_winner', '<b>Announce the winner</b> on the portal. While this is off, the portal doesn&rsquo;t say the treasure has been found or who found it, and nobody else on the race board shows past stop 5', s.announce_winner) + sw('photo_required', '<b>Photo required</b> at every stop', s.photo_required) +
      '<label class="ws-field"><span>Link to the Winter Social Instagram post (hunters must like it)</span><input class="ws-input" type="url" data-igpost value="' + esc(s.ig_post_url || '') + '" placeholder="https://www.instagram.com/p/..."></label>' +
      '<label class="ws-field"><span>Minutes before a hint unlocks</span><input class="ws-input" type="number" min="0" max="60" data-hintwait value="' + s.hint_wait_minutes + '" style="max-width:140px"></label></div></div>';
    h += '<div class="ws-card"><span class="ws-kicker">The clues</span>' + (missing ? '<p class="ws-p" style="color:#ffb3b6"><b>' + missing + ' clue' + (missing > 1 ? 's are' : ' is') + ' missing.</b> Run the private <code>winter-hunt-secrets.sql</code> in the Supabase SQL Editor (it isn&rsquo;t in GitHub, so the clues stay secret).</p>' : '<p class="ws-p">All seven scrolls are loaded. Editing a clue switches that scroll from the recorded LACMS voice to the phone&rsquo;s own voice.</p>') +
      D.stages.map(function (x) {
        return '<details style="margin-top:10px"><summary style="cursor:pointer;font-weight:700">' + (x.stage === 0 ? 'Scroll I (given at sign-up)' : 'Stop ' + x.stage + ': ' + esc(String(x.place).split(':')[0])) + ' &middot; <small class="ws-small">' + x.reached + ' reached' + (x.has_audio ? ' · 🎙️ voice' : '') + (x.stage && !x.has_secret ? ' · ⚠️ no QR secret' : '') + '</small></summary>' +
          '<form class="ws-form" data-stage-form="' + x.stage + '"><label class="ws-field"><span>Place (committee only)</span><input class="ws-input" name="place" value="' + esc(x.place) + '" maxlength="80"></label>' +
          '<label class="ws-field"><span>Scroll title</span><input class="ws-input" name="clue_title" value="' + esc(x.clue_title || '') + '" maxlength="80"></label>' +
          '<label class="ws-field"><span>' + (x.stage === 6 ? 'Final scroll (after all six: where the gift card is)' : 'Scroll that leads to ' + esc(String(((D.stages[x.stage + 1] || {}).place) || 'stop ' + (x.stage + 1)).split(':')[0])) + '</span><textarea class="ws-textarea" name="clue" rows="10" maxlength="2000" style="font-family:var(--ws-fell);font-size:17px">' + esc(x.clue || '') + '</textarea></label>' +
          (x.stage < 6 ? '<label class="ws-field"><span>Hint</span><textarea class="ws-textarea" name="hint" maxlength="400">' + esc(x.hint || '') + '</textarea></label>' : '') +
          '<button type="submit" class="ws-btn ws-btn--ghost ws-btn--sm">Save this scroll</button></form></details>';
      }).join('') + '</div>';
    h += '<div class="ws-card" style="border-color:rgba(239,90,95,.4)"><span class="ws-kicker" style="color:#ffb3b6">Tidy up (after the prize is handed over)</span><p class="ws-p">Deletes the hunters&rsquo; names, emails and photos. Votes, winners and feedback stay unless you choose &ldquo;everything&rdquo;.</p>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px"><button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" data-tidy="hunt">Delete hunt data</button><button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" style="color:#ffb3b6" data-tidy="all">Delete everything</button></div></div>';
    return h;
  }

  // ---------------------------------------------------------------------
  // QR & PRINT
  function qrHtml() {
    var base = new URL('go.html?c=', location.href).href;
    var testUrl = new URL('winter-social.html?test=1', location.href).href;
    return '<div class="ws-card" style="border-color:rgba(232,199,103,.55)"><span class="ws-kicker">🧪 Test it yourself</span><h3 class="ws-h2" style="font-size:1.2rem">Run the real hunt on your phone, now</h3><p class="ws-p">Open this link on your phone while signed in. You become a test hunter: the real strips work for you at any time, you hear every scroll, and you can jump to any stop or preview each day of the portal. Test hunters never appear on the race and can&rsquo;t claim the gift card.</p>' +
      '<a class="ws-btn ws-btn--gold ws-btn--block" style="margin-top:12px" href="' + esc(testUrl) + '">Start a test run</a><p class="ws-small" style="margin-top:8px">No printer yet? Open the strips PDF on a laptop and scan the codes off the screen.</p></div>' +
      '<div class="ws-card"><span class="ws-kicker">Tracked QR codes</span><p class="ws-p">Every printed code goes through the QR studio, so each scan is counted. Open <a href="president-dashboard.html#qr" style="color:var(--ws-gold)">Dashboard &rarr; QR codes</a> to restyle, pause or download any of them.</p>' +
      '<table class="hq-table" style="margin-top:10px"><thead><tr><th>Code</th><th>Scans</th><th>Last scan</th></tr></thead><tbody>' +
      (D.qr.length ? D.qr.map(function (q) { return '<tr><td><b>' + esc(q.name.replace(/^Winter (Social|hunt): /, '')) + '</b><br><span class="hq-code">' + esc(base + q.code) + '</span>' + (q.active ? '' : ' <small style="color:#ffb3b6">paused</small>') + '</td><td><b class="ws-pct" style="font-size:1.2rem">' + q.scans + '</b></td><td class="ws-small">' + (q.last ? esc(FX.ago(q.last)) : '–') + '</td></tr>'; }).join('') : '<tr><td colspan="3" class="ws-small">No Winter Social codes yet: run migration 140 and the private secrets file.</td></tr>') +
      '</tbody></table></div>' +
      '<div class="ws-card"><span class="ws-kicker">On the day</span><p class="ws-p"><b>Before 9am Tuesday:</b> put up the A3 posters, stick each strip at its stop (stop 1 Arts Bridge &rarr; stop 6 Medical School), and blue-tack the gift card envelope with the treasure tag under the side desk on the Medical School 4th floor.</p><p class="ws-p"><b>Test it:</b> scan each strip with your own phone after joining with a test email, then move that tester back or delete them in Hunters.</p><p class="ws-p"><b>Wednesday:</b> print the door QR (code <span class="hq-code">wsdoor</span>) for the scanner at the entrance. It opens the portal with the full welcome.</p></div>';
  }

  // ---------------------------------------------------------------------
  // Events
  root.addEventListener('click', function (e) {
    var t;
    if ((t = e.target.closest('[data-tab]'))) { tab = t.getAttribute('data-tab'); FX.ss.set('ws-hq-tab', tab); render(); window.scrollTo(0, 0); return; }
    if ((t = e.target.closest('[data-player]'))) { tab = 'hunters'; var p = D.players.filter(function (x) { return x.id === t.getAttribute('data-player'); })[0]; filter = p ? p.name : ''; render(); return; }
    if ((t = e.target.closest('[data-story]'))) { story(t.getAttribute('data-story'), t); return; }
    if ((t = e.target.closest('[data-act]'))) { playerAct(t.getAttribute('data-act'), t.getAttribute('data-id')); return; }
    if ((t = e.target.closest('[data-status]'))) { call('ws_admin_save_game', { p_key: t.getAttribute('data-g'), p: { status: t.getAttribute('data-status') } }, 'Updated: everyone sees it within a few seconds.'); return; }
    if ((t = e.target.closest('[data-kind]'))) { var g = gameBy(t.getAttribute('data-kind')); call('ws_admin_save_game', { p_key: g.key, p: { kind: g.kind === 'vote' ? 'judged' : 'vote' } }); return; }
    if ((t = e.target.closest('[data-win]'))) { var gw = gameBy(t.getAttribute('data-g')); var id = t.getAttribute('data-win'); call('ws_admin_save_game', { p_key: gw.key, p: { winner_nominee: gw.winner_nominee === id ? '' : id, winner_text: '' } }, 'Winner chosen. Reveal it when you’re ready.'); return; }
    if ((t = e.target.closest('[data-nom-status]'))) { call('ws_admin_save_nominee', { p_id: t.getAttribute('data-id'), p_game: null, p: { status: t.getAttribute('data-nom-status') } }); return; }
    if ((t = e.target.closest('[data-nom-del]'))) { if (!window.confirm('Remove this entry?')) return; FX.rpc('ws_admin_delete_nominee', { p_id: t.getAttribute('data-nom-del') }).then(function (r) { if (r.data && r.data.file) supabaseClient.storage.from('winter-paint').remove([r.data.file]); lastSig = ''; load(); }); return; }
    if ((t = e.target.closest('[data-reveal]'))) { var f = t.closest('form'); call('ws_admin_save_game', { p_key: t.getAttribute('data-reveal'), p: { winner_text: f.w.value, runner_up_text: f.r.value, status: 'revealed' } }, 'Revealed! 🎉').then(function (ok) { if (ok) FX.confetti(); }); return; }
    if ((t = e.target.closest('[data-reset]'))) { if (window.confirm('Delete every vote for this game?')) call('ws_admin_reset_votes', { p_game: t.getAttribute('data-reset') }, 'Votes reset.'); return; }
    if ((t = e.target.closest('[data-ann-preset]'))) { $('[data-ann]').value = t.getAttribute('data-ann-preset'); return; }
    if (e.target.closest('[data-ann-save]')) { call('ws_admin_save_settings', { p: { announcement: $('[data-ann]').value } }, 'Banner is showing.'); return; }
    if (e.target.closest('[data-ann-clear]')) { call('ws_admin_save_settings', { p: { announcement: '' } }, 'Banner removed.'); return; }
    if (e.target.closest('[data-save-times]')) {
      var p2 = {}; $$('[data-set]').forEach(function (i) { var v = fromLocal(i.value); if (v) p2[i.getAttribute('data-set')] = v; });
      call('ws_admin_save_settings', { p: p2 }, 'Times saved.'); return;
    }
    if ((t = e.target.closest('[data-tidy]'))) {
      var all = t.getAttribute('data-tidy') === 'all';
      if (!window.confirm(all ? 'Delete ALL hunters, photos, votes and feedback? This can’t be undone.' : 'Delete every hunter’s name, email and photos? This can’t be undone.')) return;
      FX.rpc('ws_admin_tidy', { p_what: all ? 'all' : 'hunt' }).then(function (r) {
        var files = (r.data && r.data.files) || [];
        var chunks = []; for (var i = 0; i < files.length; i += 100) chunks.push(files.slice(i, i + 100));
        return Promise.all(chunks.map(function (c) { return supabaseClient.storage.from('winter-hunt').remove(c); })).then(function () { msg('Tidied up. ' + files.length + ' photo' + (files.length === 1 ? '' : 's') + ' deleted.'); lastSig = ''; load(); });
      });
      return;
    }
    if (e.target.closest('[data-csv]')) { csv(); }
  });
  root.addEventListener('change', function (e) {
    var t = e.target;
    if (t.matches('[data-opt]')) { if (t.getAttribute('data-opt') === 'places') showPlaces = t.checked; else showPhotos = t.checked; return; }
    if (t.matches('[data-sw]')) { var p = {}; p[t.getAttribute('data-sw')] = t.checked; call('ws_admin_save_settings', { p: p }, 'Saved.'); return; }
    if (t.matches('[data-phase]')) { call('ws_admin_save_settings', { p: { phase: t.value } }, 'Saved. The portal switches within a few seconds.'); return; }
    if (t.matches('[data-igpost]')) { var u = t.value.trim(); if (u && !/^https:\/\/(www\.)?instagram\.com\//i.test(u)) { msg('Paste the full Instagram post link (it starts with https://www.instagram.com/).', true); return; } call('ws_admin_save_settings', { p: { ig_post_url: u } }, 'Saved. The “Like the post” button now opens it.'); return; }
    if (t.matches('[data-hintwait]')) { call('ws_admin_save_settings', { p: { hint_wait: Math.max(0, Math.min(60, parseInt(t.value, 10) || 0)) } }, 'Saved.'); return; }
    if (t.matches('[data-stage]') && t.value !== '') { if (window.confirm('Move this hunter back? Their later check-ins are removed.')) call('ws_admin_player', { p_id: t.getAttribute('data-stage'), p_action: 'stage', p_value: t.value }, 'Moved.'); else t.value = ''; }
  });
  root.addEventListener('input', function (e) { if (e.target.matches('[data-filter]')) { filter = e.target.value; var pos = e.target.selectionStart; render(); var f = $('[data-filter]'); f.focus(); try { f.setSelectionRange(pos, pos); } catch (er) { /* ignore */ } } });
  root.addEventListener('submit', function (e) {
    var f = e.target; e.preventDefault();
    if (f.matches('[data-add-nom]')) { if (!f.label.value.trim()) return; call('ws_admin_save_nominee', { p_id: null, p_game: f.getAttribute('data-add-nom'), p: { label: f.label.value, sub: f.sub.value } }, 'Added.'); return; }
    if (f.matches('[data-win-text]')) { call('ws_admin_save_game', { p_key: f.getAttribute('data-win-text'), p: { winner_text: f.w.value, runner_up_text: f.r.value } }, 'Saved.'); return; }
    if (f.matches('[data-stage-form]')) { var p = { place: f.place.value, clue_title: f.clue_title.value, clue: f.clue.value }; if (f.hint) p.hint = f.hint.value; call('ws_admin_save_stage', { p_stage: +f.getAttribute('data-stage-form'), p: p }, 'Scroll saved.'); }
  });
  // Reject / restore a check-in photo with a long press (or right-click)
  root.addEventListener('contextmenu', function (e) {
    var a = e.target.closest('[data-photo]'); if (!a) return;
    e.preventDefault();
    var rejected = a.classList.contains('is-rejected');
    if (window.confirm(rejected ? 'Restore this photo?' : 'Reject this photo (not at the right place)? The hunter stays where they are; move them back in their card if needed.')) call('ws_admin_checkin', { p_id: a.getAttribute('data-photo'), p_status: rejected ? 'ok' : 'rejected' }, rejected ? 'Restored.' : 'Rejected.');
  });

  function gameBy(k) { return D.games.filter(function (g) { return g.key === k; })[0]; }
  function playerAct(act, id) {
    if (act === 'delete') { if (!window.confirm('Delete this hunter and their photos?')) return; FX.rpc('ws_admin_player', { p_id: id, p_action: 'delete' }).then(function (r) { var files = (r.data && r.data.files) || []; if (files.length) supabaseClient.storage.from('winter-hunt').remove(files); lastSig = ''; load(); msg('Deleted.'); }); return; }
    if (act === 'note') { var p = D.players.filter(function (x) { return x.id === id; })[0]; var v = window.prompt('Note for the committee', (p && p.note) || ''); if (v != null) call('ws_admin_player', { p_id: id, p_action: 'note', p_value: v }, 'Note saved.'); return; }
    call('ws_admin_player', { p_id: id, p_action: act }, { flag: 'Hidden from the race.', unflag: 'Back on the race.', verify: 'Marked as following and liked ✓', unverify: 'Instagram check undone.' }[act]);
  }
  function story(kind, btn) {
    if (!window.WSStory) return;
    btn.classList.add('is-busy');
    var p;
    if (kind.indexOf('winners') === 0) {
      p = window.WSStory.winners({ games: D.games.map(function (g) { var n = g.nominees.filter(function (x) { return x.id === g.winner_nominee; })[0]; return Object.assign({}, g, { winner_label: n && n.label }); }) });
    } else {
      p = window.WSStory.race({ players: D.players.filter(function (x) { return !x.test; }).map(function (x) { return Object.assign({}, x, { n: x.name, photoUrl: lastPhoto(x) }); }), stops: D.stages, showPlaces: showPlaces, photos: showPhotos, finalTitle: !D.hunt_live && D.players.some(function (x) { return x.finished_at; }) });
    }
    p.then(function (blob) {
      btn.classList.remove('is-busy');
      var name = kind.indexOf('winners') === 0 ? 'lacms-winter-winners.png' : 'lacms-winter-hunt-race.png';
      var prev = $('[data-story-prev]');
      if (prev && kind.indexOf('winners') !== 0) prev.innerHTML = '<img src="' + URL.createObjectURL(blob) + '" alt="Story preview" style="width:100%;max-width:300px;display:block;margin:14px auto 0;border-radius:16px;box-shadow:0 20px 40px -20px #000">';
      if (kind === 'save' || kind === 'winners-save') window.WSStory.download(blob, name);
      else window.WSStory.share(blob, name, 'LACMS Winter Social');
    }, function () { btn.classList.remove('is-busy'); msg('Couldn’t make the image.', true); });
  }
  function csv() {
    var rows = [['When', 'Overall', 'Member', 'Again', 'Favourite'].concat(Object.keys(ACT).map(function (k) { return ACT[k].replace(/^\S+\s/, ''); })).concat(['Best bit', 'Next time', 'Idea'])];
    D.feedback.list.forEach(function (f) { rows.push([f.created_at, f.overall, f.member_status || '', f.again || '', f.favourite || ''].concat(Object.keys(ACT).map(function (k) { var v = (f.ratings || {})[k]; return v === 0 ? 'skipped' : (v || ''); })).concat([f.best || '', f.improve || '', f.next_idea || ''])); });
    var text = rows.map(function (r) { return r.map(function (c) { c = String(c == null ? '' : c); if (/^[=+\-@]/.test(c)) c = "'" + c; return '"' + c.replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n');
    var url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' }));
    var a = document.createElement('a'); a.href = url; a.download = 'winter-social-feedback.csv'; document.body.appendChild(a); a.click(); a.remove();
  }
})();
