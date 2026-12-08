/* LACMS Winter Treasure Hunt: the Instagram check.
   Straight after the welcome screen, anyone arriving on hunt day (from a poster, a strip, the story link or anywhere)
   is asked whether they follow @lincolnacms, because the winner's account is checked before the prize is handed over.
   "Not yet" -> a button that opens Instagram, then "did you follow?" when they come back.
   "Yes" -> a clear reminder that without the follow, their hunt won't count.
   Skipped for hunters who've already joined (they confirmed it when they signed up) and once someone has said yes on this phone. */
(function () {
  'use strict';
  var WS = window.WS, FX = window.WSFX;
  if (!WS || !FX) return;
  var IG_WEB = 'https://www.instagram.com/lincolnacms/';
  var KEY = 'ws-ig-follow';

  function needed() {
    if (WS.token) return false; // already joined: they ticked the follow box when they signed up
    if (FX.ls.get(KEY) === 'yes') return false;
    var ph = WS.phase();
    return ph === 'promo' || ph === 'hunt';
  }

  var LOGO = '<span class="ws-igc-logo" aria-hidden="true"><span class="ws-igc-ring"><img src="Media/ACMS%20Branding/logo.png" alt="" width="84" height="84"></span><span class="ws-igc-badge"><i class="ws-ig-logo"></i></span></span>';

  function views(post) {
    return {
      ask: '<span class="ws-igc-kicker">Quick check before you hunt 👀</span>' + LOGO +
        '<h2>Do you follow <b>@lincolnacms</b> on Instagram?</h2>' +
        '<p>You need to follow us to take part. If you don&rsquo;t, <strong>your hunt won&rsquo;t count</strong>, even if you find the treasure.</p>' +
        '<div class="ws-igc-choice"><button type="button" class="ws-btn ws-btn--gold ws-btn--block" data-igc-yes>Yes, I follow 🙌</button>' +
        '<button type="button" class="ws-btn ws-btn--ghost ws-btn--block ws-igc-no" data-igc-no>No, not yet</button></div>',

      no: '<span class="ws-igc-kicker">No stress, it takes 2 seconds</span>' + LOGO +
        '<h2>Follow <b>@lincolnacms</b> to make your hunt count</h2>' +
        '<p>Tap the button, hit <strong>Follow</strong> on our profile, then come straight back here. Your spot in the hunt will be waiting.</p>' +
        '<a class="ws-btn ws-btn--block ws-igc-follow" href="' + IG_WEB + '" target="_blank" rel="noopener" data-igc-follow><i class="ws-ig-logo" aria-hidden="true"></i>Follow @lincolnacms</a>' +
        '<button type="button" class="ws-linkbtn ws-igc-small" data-igc-done>I&rsquo;ve followed now</button>',

      back: '<span class="ws-igc-kicker">Welcome back!</span>' + LOGO +
        '<h2>Did you hit <b>Follow</b>?</h2>' +
        '<p>Just checking. We look at the winner&rsquo;s account before the prize is handed over.</p>' +
        '<div class="ws-igc-choice"><button type="button" class="ws-btn ws-btn--gold ws-btn--block" data-igc-done>Yes, I follow now ✓</button>' +
        '<a class="ws-btn ws-btn--ghost ws-btn--block ws-igc-no" href="' + IG_WEB + '" target="_blank" rel="noopener" data-igc-follow>Take me back to Instagram</a></div>',

      yes: '<span class="ws-igc-kicker">Amazing, you&rsquo;re one of us 🎄</span>' +
        '<div class="ws-igc-stamp" aria-hidden="true">✓</div>' +
        '<h2>Keep following us until the hunt is over</h2>' +
        '<div class="ws-igc-warn"><span aria-hidden="true">⚠️</span><p><b>Heads up:</b> we check the winner&rsquo;s account. If you don&rsquo;t follow <b>@lincolnacms</b>, your hunt will be <strong>invalid</strong> and the prize goes to the next hunter.</p></div>' +
        (post ? '<a class="ws-igc-post" href="' + FX.esc(post) + '" target="_blank" rel="noopener">❤️ While you&rsquo;re there, like the Winter Social post too</a>' : '') +
        '<button type="button" class="ws-btn ws-btn--gold ws-btn--block ws-shine" data-igc-go>Got it. Let&rsquo;s hunt! 🗺️</button>' +
        '<button type="button" class="ws-linkbtn ws-igc-small" data-igc-recheck>Actually, let me double-check</button>'
    };
  }

  WS.igCheck = function () {
    if (!needed()) return Promise.resolve();
    var s = WS.settings(), V = views(s.ig_post_url);
    var el = document.createElement('div');
    el.className = 'ws-igc';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'ws-igc-h');
    el.innerHTML = '<div class="ws-igc-card"><div class="ws-igc-body" aria-live="polite"></div></div>';
    document.body.appendChild(el);
    FX.lock();
    var body = el.querySelector('.ws-igc-body'), state = '', wentToIg = false;

    function show(k) {
      if (state === k) return;
      state = k;
      body.classList.remove('is-in');
      body.innerHTML = V[k];
      var h = body.querySelector('h2'); if (h) h.id = 'ws-igc-h';
      requestAnimationFrame(function () { requestAnimationFrame(function () { body.classList.add('is-in'); }); });
      if (h) { h.tabIndex = -1; window.setTimeout(function () { try { h.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 350); }
      if (k === 'yes') FX.chime('ok');
    }

    // Coming back from Instagram: ask whether they followed
    function back() { if (wentToIg && document.visibilityState !== 'hidden' && (state === 'no' || state === 'back')) { wentToIg = false; show('back'); } }
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);

    return new Promise(function (resolve) {
      el.addEventListener('click', function (e) {
        var t = e.target.closest('[data-igc-yes],[data-igc-no],[data-igc-follow],[data-igc-done],[data-igc-go],[data-igc-recheck]');
        if (!t) return;
        if (t.hasAttribute('data-igc-follow')) { wentToIg = true; FX.buzz(10); return; } // the link itself opens Instagram
        FX.chime('tap');
        if (t.hasAttribute('data-igc-yes') || t.hasAttribute('data-igc-done')) { FX.ls.set(KEY, 'yes'); FX.buzz([12, 40, 12]); show('yes'); return; }
        if (t.hasAttribute('data-igc-no') || t.hasAttribute('data-igc-recheck')) { FX.ls.del(KEY); show('no'); return; }
        if (t.hasAttribute('data-igc-go')) {
          document.removeEventListener('visibilitychange', back);
          window.removeEventListener('focus', back);
          el.classList.add('is-leaving'); FX.unlock();
          window.setTimeout(function () { el.remove(); resolve(); }, 450);
        }
      });
      show('ask');
    });
  };
})();
