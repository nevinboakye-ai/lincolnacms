// Homepage card stack on phones (index.html, CSS in css/home-deck.css).
//
// On a phone the homepage is no longer one long scroll: every section is a card, and the cards are stacked. Swiping
// up slides the next card up over the one you were reading, which settles back into the stack behind it (smaller,
// dimmed, its top edge still peeking out). One swipe moves exactly one card. Swiping down brings the last one back.
//
// How it is built, so it stays smooth and accessible:
//   * The page still scrolls normally underneath. Each card is position: sticky, so the browser itself pins it while
//     the next one rides over it, and scroll snapping (one stop per card) gives the one-card-per-swipe feel. Native
//     scrolling means momentum, screen readers, find-in-page and links to #anchors all keep working.
//   * Snap points sit on tiny markers placed just before each card, not on the cards themselves: a pinned (sticky)
//     card would otherwise offer a snap point wherever it happens to be pinned, and snapping would go haywire.
//   * The only thing this script animates is the depth of the cards underneath (a --depth value per card, read by
//     the CSS for a small scale, lift and shade), plus the progress dots on the right.
//   * Any [data-hcard] element is a card. Sections that are hidden (the Winter Social banner after the event) are
//     skipped. A card whose content is taller than the screen scrolls inside itself first.
//   * Wider than 760px, or with the html.hdeck-on class removed, the page is exactly the normal homepage.
(function () {
  'use strict';

  var root = document.documentElement;
  var main = document.getElementById('main');
  if (!main || !window.matchMedia) return;
  var mq = window.matchMedia('(max-width: 760px)');
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var cards = [], markers = [], tops = [], dots = null, hint = null, footMarker = null;
  var deckTop = 0, cardH = 0, active = -1, raf = 0, on = false;

  var LABELS = { hero: 'Welcome', winter: 'Winter Social', founders: 'The Founders', launch: 'We’ve launched', who: 'Who we are',
    events: 'Events', impact: 'Our impact', features: 'What you get', motm: 'Member of the Semester', join: 'Join us' };

  function px(name) {
    var v = getComputedStyle(root).getPropertyValue(name);
    var probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;height:' + (v || '0px');
    document.body.appendChild(probe);
    var h = probe.offsetHeight;
    probe.remove();
    return h;
  }

  function measure() {
    if (!on) return;
    deckTop = px('--deck-top');
    cardH = cards.length ? cards[0].offsetHeight : 0;
    var y = window.scrollY;
    // A marker is the gap above its card, so the card's resting place in the page starts at the marker's bottom.
    tops = markers.map(function (m) { return m.getBoundingClientRect().bottom + y; });
    update();
  }

  // How far card i has risen over the card before it: 0 = still below, 1 = settled on top.
  function coverage(i, y) {
    if (i >= cards.length) return 0;
    var pos = tops[i] - y - deckTop;
    return Math.min(1, Math.max(0, 1 - pos / (cardH || 1)));
  }

  function update() {
    raf = 0;
    if (!on) return;
    var y = window.scrollY;
    var cov = cards.map(function (c, i) { return coverage(i, y); });
    var now = 0;
    for (var i = 0; i < cards.length; i++) {
      var depth = Math.min(2, (cov[i + 1] || 0) + (cov[i + 2] || 0));
      var buried = (cov[i + 3] || 0) >= 1;
      var c = cards[i];
      c.style.setProperty('--depth', depth.toFixed(3));
      c.classList.toggle('is-buried', buried);
      if (cov[i] > 0.5) now = i;
    }
    if (footMarker && footMarker.getBoundingClientRect().bottom < window.innerHeight * 0.55) now = cards.length; // in the footer
    if (now !== active) {
      active = now;
      if (dots) {
        dots.classList.toggle('is-away', active >= cards.length);
        Array.prototype.forEach.call(dots.children, function (d, j) {
          d.classList.toggle('is-on', j === active);
          if (j === active) d.setAttribute('aria-current', 'step'); else d.removeAttribute('aria-current');
        });
      }
      cards.forEach(function (c, j) {
        c.classList.toggle('is-front', j === active);
        // Cards buried in the stack are left out of the tab order's way for screen-reader users swiping by.
        c.setAttribute('aria-hidden', j < active - 1 ? 'true' : 'false');
      });
    }
    if (hint) hint.classList.toggle('is-gone', y > 24);
  }
  function schedule() { if (!raf) raf = window.requestAnimationFrame(update); }

  function goTo(i) {
    var target = i >= cards.length ? footMarker : markers[i];
    if (!target) return;
    var y = target.getBoundingClientRect().bottom + window.scrollY - deckTop;
    window.scrollTo({ top: Math.max(0, y), behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  function build() {
    cards = Array.prototype.filter.call(main.querySelectorAll(':scope > [data-hcard]'), function (c) {
      return !c.hidden && getComputedStyle(c).display !== 'none';
    });
    if (!cards.length) return;
    cards.forEach(function (c, i) {
      var m = document.createElement('i');
      m.className = 'hdeck-snap';
      m.setAttribute('aria-hidden', 'true');
      c.parentNode.insertBefore(m, c);
      markers.push(m);
      c.classList.add('hcard');
      c.style.setProperty('--i', i);
      c.style.zIndex = String(i + 1);
      var shade = document.createElement('i');
      shade.className = 'hcard-shade';
      shade.setAttribute('aria-hidden', 'true');
      c.appendChild(shade);
    });

    // The footer is the last stop.
    var footer = document.querySelector('.site-footer');
    if (footer) {
      footMarker = document.createElement('i');
      footMarker.className = 'hdeck-snap hdeck-snap--foot';
      footMarker.setAttribute('aria-hidden', 'true');
      footer.parentNode.insertBefore(footMarker, footer);
    }

    // Progress dots on the right edge; each one jumps to its card.
    dots = document.createElement('nav');
    dots.className = 'hdeck-dots';
    dots.setAttribute('aria-label', 'Homepage cards');
    dots.innerHTML = cards.map(function (c, i) {
      var name = LABELS[c.getAttribute('data-hcard')] || ('Card ' + (i + 1));
      return '<button type="button" aria-label="' + name + '"><span></span></button>';
    }).join('');
    dots.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (b) goTo(Array.prototype.indexOf.call(dots.children, b));
    });
    document.body.appendChild(dots);

    // "Swipe up" nudge on the first card, gone after the first move.
    var hero = cards[0];
    if (hero && hero.getAttribute('data-hcard') === 'hero') {
      hint = document.createElement('button');
      hint.type = 'button';
      hint.className = 'hdeck-hint';
      hint.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 14 12 8 18 14"/></svg><span>Swipe up</span>';
      hint.setAttribute('aria-label', 'Next card');
      hint.addEventListener('click', function () { goTo(1); });
      hero.appendChild(hint);
    }
  }

  function teardown() {
    markers.forEach(function (m) { m.remove(); });
    if (footMarker) footMarker.remove();
    if (dots) dots.remove();
    if (hint) hint.remove();
    cards.forEach(function (c) {
      c.classList.remove('hcard', 'is-buried', 'is-front');
      c.style.removeProperty('--depth'); c.style.removeProperty('--i'); c.style.zIndex = '';
      c.removeAttribute('aria-hidden');
      var s = c.querySelector(':scope > .hcard-shade'); if (s) s.remove();
    });
    cards = []; markers = []; tops = []; dots = null; hint = null; footMarker = null; active = -1;
  }

  function sync() {
    var want = mq.matches;
    if (want === on) return;
    on = want;
    root.classList.toggle('hdeck-on', on);
    if (on) { build(); measure(); } else teardown();
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', function () { if (on) measure(); });
  window.addEventListener('load', function () { if (on) measure(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (on) measure(); });
  if (window.ResizeObserver) new ResizeObserver(function () { if (on) measure(); }).observe(main);
  if (mq.addEventListener) mq.addEventListener('change', sync); else if (mq.addListener) mq.addListener(sync);

  // A card can hide itself later (The Founders hides if its video cannot load): rebuild the stack without it.
  new MutationObserver(function (records) {
    if (!on) return;
    for (var i = 0; i < records.length; i++) {
      if (records[i].target.hasAttribute && records[i].target.hasAttribute('data-hcard')) { teardown(); build(); measure(); return; }
    }
  }).observe(main, { attributes: true, subtree: true, attributeFilter: ['hidden'] });

  // Keyboard: Page Down / Page Up / arrows on the page itself step one card at a time.
  document.addEventListener('keydown', function (e) {
    if (!on || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    var t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (t && t !== document.body && t.closest && t.closest('.hcard') && t.closest('.hcard').scrollHeight > t.closest('.hcard').clientHeight + 2) return;
    if (e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) { e.preventDefault(); goTo(Math.min(active + 1, cards.length)); }
    else if (e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) { e.preventDefault(); goTo(Math.max(active - 1, 0)); }
  });

  // The Winter Social banner hides itself after the event (an inline script runs before this one), so cards are
  // collected after that. The head of index.html already set html.hdeck-on, so the first paint is the deck.
  on = false;
  sync();
})();
