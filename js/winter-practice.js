/* Winter Treasure Hunt: practice round.
   Lets anyone see how the hunt plays before it opens: a practice scroll read aloud, a pretend strip to scan with
   the real "found it" moment, and what happens next. Nothing is saved and it never touches the real hunt.
   The practice recording is not a secret (it isn't a real stop), so its key lives here. */
(function () {
  'use strict';
  var WS = window.WS, FX = window.WSFX;
  if (!WS || !FX) return;
  var AUDIO = { file: 'Media/winter-social/voice/practice.bin', key: 'pfj0hOnnbiO87TEhsVAE9lHvhDl0nPDFhxrH9CwEeLE' };
  var CLUE = 'Find the building where future doctors are made:\nthe Medical School, home of the sleep-deprived brigade.\nHead to the anatomy room, where the skeleton stands:\nyour strip\u2019s by his feet. Just don\u2019t shake any hands!';

  function step(n) { return '<span class="ws-kicker">Practice round &middot; step ' + n + ' of 3</span>'; }

  function start() {
    if (!window.WSScroll) return;
    FX.unlockAudio();
    window.WSScroll.open({
      kicker: 'Practice round · not a real stop',
      title: 'The Practice Scroll',
      clue: CLUE,
      audio: AUDIO,
      sealTitle: 'Your practice scroll',
      sealText: 'Tap the seal to open it. In the real hunt, each scroll is a riddle about where to go next.',
      closeLabel: 'Solved it? Next step →',
      autoOpen: false,
      onClose: function () { if (!skipped) findSheet(); }
    });
    // "Not now" on the sealed scroll ends the practice instead of moving on.
    var skipped = false, nots = document.querySelectorAll('.ws-seal-wrap [data-x]'), notNow = nots[nots.length - 1];
    if (notNow) notNow.addEventListener('click', function () { skipped = true; }, true);
  }

  function findSheet() {
    var sh = FX.sheet('<div class="ws-arrive">' + step(2) +
      '<h2>Head to the spot</h2>' +
      '<p class="ws-p">Building: the Medical School. Room: the anatomy room. Spot: by the skeleton\u2019s feet. (This one\u2019s just practice, so there\u2019s no strip there tomorrow.) At every real stop you’ll find a strip like this one, taped where the riddle says:</p>' +
      '<div class="ws-demo-strip ws-demo-strip--card" aria-hidden="true"><div class="l"><small>The LACMS Winter</small><b>Treasure Hunt</b><span>Stop 1 of 6</span></div><div class="q"><i></i></div></div>' +
      '<p class="ws-p">You scan it right here on this page. No need to leave the site.</p>' +
      '<button type="button" class="ws-btn ws-btn--gold ws-btn--block" style="margin-top:14px" data-demo-scan>Try a practice scan 📷</button></div>', { label: 'Practice round, step 2' });
    sh.el.querySelector('[data-demo-scan]').addEventListener('click', function () {
      sh.close();
      window.setTimeout(function () { WS.scan({ demo: true, onFound: doneSheet }); }, 300);
    });
  }

  function doneSheet() {
    FX.chime('magic'); FX.buzz([15, 50, 15, 50, 30]);
    var s = WS.settings(), open = FX.now() >= Date.parse(s.hunt_opens_at);
    FX.sheet('<div class="ws-arrive"><div class="ws-arrive-badge" aria-hidden="true">⭐</div>' + step(3) +
      '<h2>You found it!</h2>' +
      '<p class="ws-p">In the real hunt, you’d snap a quick selfie here and your <b>next riddle unlocks</b> straight away.</p>' +
      '<ol class="ws-demo-loop"><li><i>📜</i>Read the riddle</li><li><i>📍</i>Find the spot</li><li><i>📷</i>Scan the strip</li><li><i>🤳</i>Snap a selfie</li></ol>' +
      '<p class="ws-p">Repeat for <b>six stops</b>. The last riddle leads to the <b>&pound;25 Amazon gift card</b>, and the first person there keeps it.</p>' +
      '<p class="ws-p" style="margin-top:8px"><b>' + (open ? 'The hunt is open now.' : 'It starts ' + FX.esc(FX.weekday(s.hunt_opens_at)) + ' at ' + FX.esc(FX.time(s.hunt_opens_at)) + '.') + '</b> Remember to follow @lincolnacms and like our Winter Social post to be eligible.</p>' +
      '<button type="button" class="ws-btn ws-btn--gold ws-btn--block" style="margin-top:14px" data-close>Got it</button>' +
      '<button type="button" class="ws-linkbtn" data-practice>Play the practice again</button></div>', { label: 'Practice round, done' });
  }

  WS.practice = start;
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-practice]');
    if (!b) return;
    e.preventDefault();
    var sheet = b.closest('.ws-layer');
    if (sheet) { var x = sheet.querySelector('[data-close]'); if (x) x.click(); }
    window.setTimeout(start, sheet ? 350 : 0);
  });

  // ?practice=1 (for the Instagram story link) opens the practice round once the page has loaded.
  if (/[?&]practice=1/.test(location.search)) {
    var prev = WS.afterStart;
    WS.afterStart = function () { if (prev) prev(); if (WS.go) WS.go('hunt'); window.setTimeout(start, 500); };
  }
})();
