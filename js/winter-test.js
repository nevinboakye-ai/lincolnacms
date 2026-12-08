/* Winter Social test mode (committee only, needs migration 141).
   Open winter-social.html?test=1 while signed in with Winter Social HQ access to start a test run: you become a
   "test hunter" who can scan the real printed QR codes, take photos and open every scroll at any time, even while
   the hunt is closed. Test hunters never count: they're hidden from the public race and numbers and can't claim the
   gift card. A bar at the top gives the test tools: preview each day of the portal, jump to any stop, replay the
   welcome, and end the test run. */
(function () {
  'use strict';
  var WS = window.WS, FX = window.WSFX;
  if (!WS || !FX) return;
  var esc = FX.esc;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  var STOPS = ['Scroll I (from the poster)', 'Stop 1', 'Stop 2', 'Stop 3', 'Stop 4', 'Stop 5', 'Stop 6 (the treasure)'];
  var PREVIEWS = [['', 'Live dates'], ['promo', 'Monday (countdown)'], ['hunt', 'Tuesday (hunt day)'], ['live', 'Wednesday night'], ['after', 'After the event']];

  function me() { return WS.S && WS.S.me; }
  function isTest() { var m = me(); return !!(m && m.test); }
  WS.preview = function () { return isTest() ? (FX.ss.get('ws-preview') || null) : null; };

  // The bar under the header
  var bar = document.createElement('div');
  bar.className = 'ws-testbar'; bar.hidden = true;
  bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Test mode');
  var top = $('.ws-top') || $('header');
  if (top && top.parentNode) top.parentNode.insertBefore(bar, top.nextSibling); else document.body.insertBefore(bar, document.body.firstChild);
  var lastSig = '';
  function paintBar() {
    var m = me(), on = isTest();
    var sig = on ? [m.stage, !!m.finished_at, FX.ss.get('ws-preview') || ''].join('|') : 'off';
    if (sig === lastSig) return;
    lastSig = sig; bar.hidden = !on;
    if (!on) return;
    var pv = FX.ss.get('ws-preview');
    bar.innerHTML = '<span class="ws-testbar-tag">🧪 Test mode</span><span class="ws-testbar-txt">' + (m.finished_at ? 'Finished' : 'Looking for stop ' + Math.min(6, m.stage + 1)) +
      (pv ? ' &middot; showing ' + esc(PREVIEWS.filter(function (x) { return x[0] === pv; })[0][1]) : '') + '</span><button type="button" class="ws-testbar-btn" data-test-tools>Test tools</button>';
  }
  window.setInterval(paintBar, 1200);
  bar.addEventListener('click', function (e) { if (e.target.closest('[data-test-tools]')) tools(); });

  function rerender() { if (WS.sig) Object.keys(WS.sig).forEach(function (k) { WS.sig[k] = null; }); WS.renderAll && WS.renderAll(); if (WS.hunt) WS.hunt.render(true); lastSig = ''; paintBar(); }

  // Tools sheet
  function tools() {
    var m = me(); if (!m) return;
    var pv = FX.ss.get('ws-preview') || '';
    var sh = FX.sheet('<span class="ws-kicker">Committee test mode</span><h2>Test tools</h2>' +
      '<p class="ws-p">You&rsquo;re a test hunter, so the real QR strips work for you right now. Scan them in any order (from the printed strips, or from the strips PDF on a laptop screen). Nobody else sees you on the race.</p>' +
      '<h3 class="ws-testh">See the portal as it looks on&hellip;</h3><div class="ws-chips">' +
      PREVIEWS.map(function (x) { return '<button type="button" class="ws-chip" data-pv="' + x[0] + '" aria-pressed="' + (pv === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<p class="ws-small" style="margin-top:6px">Only changes your phone. To try voting, open a game&rsquo;s voting in HQ &rarr; Games, then close it again.</p>' +
      '<h3 class="ws-testh">Jump to any scroll</h3><div class="ws-testgrid">' +
      STOPS.map(function (t, i) { return '<button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" data-jump="' + i + '"' + (m.stage === i ? ' aria-pressed="true" style="border-color:var(--ws-gold)"' : '') + '>' + (i < 6 ? 'Scroll ' + ROMAN[i] : '🎁 Victory') + '<small>' + (i === 0 ? 'Start' : 'After ' + t.toLowerCase()) + '</small></button>'; }).join('') + '</div>' +
      '<p class="ws-small" style="margin-top:6px">Jumping puts you just after that stop, so the next strip you scan is the one after it. The hint unlocks straight away.</p>' +
      '<div style="display:grid;gap:10px;margin-top:16px"><button type="button" class="ws-btn ws-btn--gold ws-btn--block" data-open>📜 Open my current scroll</button>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" data-wel="door">Replay door welcome</button><button type="button" class="ws-btn ws-btn--ghost ws-btn--sm" data-wel="poster">Replay poster welcome</button></div>' +
      '<button type="button" class="ws-btn ws-btn--ghost ws-btn--block" style="color:#ffb3b6" data-end>End test run</button></div>', { label: 'Test tools' });
    sh.el.addEventListener('click', function (e) {
      var t;
      if ((t = e.target.closest('[data-pv]'))) { var v = t.getAttribute('data-pv'); if (v) FX.ss.set('ws-preview', v); else FX.ss.set('ws-preview', ''); sh.close(); rerender(); FX.toast(v ? 'Showing ' + t.textContent : 'Back to the live dates'); return; }
      if ((t = e.target.closest('[data-jump]'))) {
        var n = +t.getAttribute('data-jump'); t.classList.add('is-busy');
        FX.rpc('ws_test_control', { p_token: WS.token, p_action: 'stage', p_stage: n }).then(function (r) {
          t.classList.remove('is-busy');
          if (!r.data || !r.data.ok) { FX.toast('Couldn’t move you. Try again.', true); return; }
          WS.S.me = r.data.me; sh.close(); rerender(); WS.go && WS.go('hunt');
          window.setTimeout(function () { WS.hunt.openScroll({ sealTitle: n === 6 ? 'The victory scroll' : 'Scroll ' + ROMAN[n], celebrate: n === 6 }); }, 380);
          WS.load();
        });
        return;
      }
      if (e.target.closest('[data-open]')) { sh.close(); WS.go && WS.go('hunt'); window.setTimeout(function () { WS.hunt.openScroll({ celebrate: !!(me() && me().finished_at) }); }, 380); return; }
      if ((t = e.target.closest('[data-wel]'))) { FX.ss.set('ws-welcomed', ''); location.href = 'winter-social.html?from=' + t.getAttribute('data-wel') + (t.getAttribute('data-wel') === 'poster' ? '#hunt' : ''); return; }
      if (e.target.closest('[data-end]')) {
        if (!window.confirm('End your test run? Your test check-ins and photos are deleted.')) return;
        FX.rpc('ws_test_control', { p_token: WS.token, p_action: 'end' }).then(function (r) {
          var files = (r.data && r.data.files) || [];
          if (files.length && window.supabaseClient) supabaseClient.storage.from('winter-hunt').remove(files);
          var real = FX.ls.get('ws-token-real');
          WS.token = real || null; FX.ls.set('ws-token', real || ''); FX.ls.set('ws-token-real', '');
          FX.ss.set('ws-preview', '');
          if (WS.S) WS.S.me = null;
          sh.close(); rerender(); WS.load(); FX.toast('Test run ended.');
        });
      }
    });
  }

  // ?test=1 starts (or reopens) a test run
  function start() {
    if (!WS.params.test) return;
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* ignore */ }
    if (isTest()) { tools(); return; }
    if (!window.supabaseClient) return;
    supabaseClient.auth.getSession().then(function (r) {
      var sess = r.data && r.data.session;
      if (!sess) {
        FX.sheet('<span class="ws-kicker">Committee test mode</span><h2>Sign in first</h2><p class="ws-p">Test mode is for the committee. Sign in with your LACMS account on this phone, then open the test link again.</p>' +
          '<a class="ws-btn ws-btn--gold ws-btn--block" style="margin-top:16px" href="member-login.html">Sign in</a>', { label: 'Sign in for test mode' });
        return;
      }
      var meta = (sess.user && sess.user.user_metadata) || {};
      var guess = meta.full_name || meta.name || '';
      var sh = FX.sheet('<span class="ws-kicker">Committee test mode</span><h2>Start a test run</h2>' +
        '<p class="ws-p">Try the whole hunt now: scan the real strips in any order, take the photos, hear every scroll. Test runs never show on the race and can&rsquo;t claim the gift card.</p>' +
        '<form class="ws-form"><label class="ws-field"><span>Your name</span><input class="ws-input" name="name" maxlength="60" value="' + esc(guess) + '" placeholder="e.g. Nevin"></label>' +
        '<p class="ws-err" data-err></p><button type="submit" class="ws-btn ws-btn--gold ws-btn--block">Start my test run 🧪</button></form>', { label: 'Start a test run' });
      var f = $('form', sh.el), err = $('[data-err]', sh.el);
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var btn = $('button[type="submit"]', f); btn.classList.add('is-busy');
        var tok = FX.randKey(24);
        FX.unlockAudio();
        FX.rpc('ws_test_join', { p_token: tok, p_name: f.name.value }).then(function (res) {
          btn.classList.remove('is-busy');
          var d = res.data;
          if (!d || !d.ok) {
            var k = (d && d.error) || (res.error && res.error.message) || '';
            err.textContent = k === 'not_allowed' ? 'Your account doesn’t have Winter Social HQ access. Ask the president to add it in Hub Access.' :
              k === 'not_ready' ? 'The clues aren’t loaded yet. Run the private winter-hunt-secrets.sql in Supabase first.' :
              /function|does not exist|schema cache/i.test(k) ? 'Test mode isn’t set up yet. Run db/migrations/141-winter-social-test-mode.sql in Supabase.' : 'That didn’t work. Try again.';
            return;
          }
          var cur = FX.ls.get('ws-token');
          if (cur && !(WS.S && WS.S.me && WS.S.me.test)) FX.ls.set('ws-token-real', cur);
          sh.close();
          WS.go && WS.go('hunt');
          WS.hunt.saveToken(tok, d.me);
          FX.chime('magic');
          window.setTimeout(function () { WS.hunt.openScroll({ sealTitle: 'Your first scroll', sealText: 'Tap the seal to begin the test' }); }, 450);
        });
      });
    });
  }
  WS.afterStart = start;
  paintBar();
})();
