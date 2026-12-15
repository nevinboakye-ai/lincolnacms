// Homepage feature cards as a stack you swipe through (index.html, CSS in css/modern.css "Feature card stack").
//
// On phones and tablets (900px and under), the four cards under Our Impact (Discounts & Opportunities, Sankofa
// Mentorship, the Midlands Medics Gala and the LACMS Network) sit on top of each other like a hand of cards, with
// the next two peeking out underneath. Swipe the top card left or right (or use the arrows) and it flies off and
// tucks in at the back of the stack, so the next one is on top. The left arrow brings the last card back to the top.
// Tapping a card still opens it. On a wide screen the cards are the normal two-column grid.
(function () {
  'use strict';

  var stack = document.querySelector('[data-stack]');
  if (!stack || !window.matchMedia) return;
  var mq = window.matchMedia('(max-width: 900px)');
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var cards = Array.prototype.slice.call(stack.children).filter(function (c) { return c.classList.contains('impact-card'); });
  if (cards.length < 2) return;

  var PEEK = 14;              // px each card behind shows below the one in front
  var order = cards.slice();  // order[0] is the card on top
  var on = false, nav = null, busy = false, suppressClick = false;

  function titleOf(c) { var t = c.querySelector('.impact-title'); return t ? t.textContent.trim() : ''; }

  function layout(instant) {
    var maxH = 0;
    cards.forEach(function (c) { c.style.height = ''; maxH = Math.max(maxH, c.offsetHeight); });
    stack.style.height = (maxH + PEEK * 2) + 'px';
    order.forEach(function (c, k) {
      if (instant) c.style.transition = 'none';
      c.style.height = maxH + 'px';
      c.style.zIndex = String(order.length - k);
      c.style.setProperty('--k', Math.min(k, 3));
      c.style.transform = 'translate3d(0,' + (Math.min(k, 2) * PEEK) + 'px,0) scale(' + (1 - Math.min(k, 2) * 0.05) + ')';
      c.style.opacity = k > 2 ? '0' : '1';
      var front = k === 0;
      c.classList.toggle('is-top', front);
      c.setAttribute('aria-hidden', front ? 'false' : 'true');
      c.tabIndex = front ? 0 : -1;
      if (instant) { void c.offsetWidth; c.style.transition = ''; }
    });
    if (nav) {
      var at = cards.indexOf(order[0]);
      Array.prototype.forEach.call(nav.querySelectorAll('[data-stack-dot]'), function (d, i) {
        d.classList.toggle('is-on', i === at);
        if (i === at) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
      });
      var live = nav.querySelector('[data-stack-live]');
      if (live) live.textContent = (at + 1) + ' of ' + cards.length + ': ' + titleOf(order[0]);
    }
  }

  // Send the top card off to one side, then tuck it in at the back.
  function next(dir) {
    if (busy) return;
    busy = true;
    var top = order[0];
    var w = stack.offsetWidth;
    top.style.transform = 'translate3d(' + (dir * w * 1.15) + 'px,' + (-20) + 'px,0) rotate(' + (dir * 14) + 'deg)';
    top.style.opacity = '0';
    window.setTimeout(function () {
      order.push(order.shift());
      top.style.transition = 'none';
      top.style.transform = 'translate3d(0,' + (2 * PEEK + 10) + 'px,0) scale(0.86)';
      void top.offsetWidth;
      top.style.transition = '';
      layout(false);
      busy = false;
    }, reduceMotion ? 0 : 280);
    layoutBehind();
  }
  // Bring the card at the back to the top, sliding in from the left.
  function prev() {
    if (busy) return;
    busy = true;
    var last = order.pop();
    order.unshift(last);
    var w = stack.offsetWidth;
    last.style.transition = 'none';
    last.style.zIndex = String(order.length + 1);
    last.style.opacity = '0';
    last.style.transform = 'translate3d(' + (-w * 1.15) + 'px,-20px,0) rotate(-14deg)';
    void last.offsetWidth;
    last.style.transition = '';
    layout(false);
    window.setTimeout(function () { busy = false; }, reduceMotion ? 0 : 300);
  }
  function goTo(i) {
    var target = cards[i];
    var guard = 0;
    while (order[0] !== target && guard++ < cards.length) order.push(order.shift());
    layout(false);
  }
  // While the top card is being dragged away, the ones behind move up a little to meet it.
  function layoutBehind(p) {
    p = p == null ? 1 : p;
    order.slice(1).forEach(function (c, j) {
      var k = Math.max(0, Math.min(j + 1, 2) - p);
      c.style.transform = 'translate3d(0,' + (k * PEEK) + 'px,0) scale(' + (1 - k * 0.05) + ')';
      if (j + 1 === 3) c.style.opacity = String(Math.min(1, p));
    });
  }

  // ---- Dragging ----
  var startX = 0, startY = 0, dx = 0, t0 = 0, mode = '';
  stack.addEventListener('pointerdown', function (e) {
    if (!on || busy || e.button > 0) return;
    var c = e.target.closest('.impact-card');
    if (!c || c !== order[0]) return;
    startX = e.clientX; startY = e.clientY; dx = 0; t0 = Date.now(); mode = 'maybe';
  });
  stack.addEventListener('pointermove', function (e) {
    if (!on || !mode) return;
    var mx = e.clientX - startX, my = e.clientY - startY;
    if (mode === 'maybe') {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      if (Math.abs(my) > Math.abs(mx)) { mode = ''; return; } // a page scroll, not a swipe
      mode = 'drag';
      order[0].classList.add('is-dragging');
      try { stack.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }
    dx = mx;
    var top = order[0];
    top.style.transform = 'translate3d(' + dx + 'px,' + (Math.abs(dx) * -0.04) + 'px,0) rotate(' + (dx / 22) + 'deg)';
    var p = Math.min(1, Math.abs(dx) / (stack.offsetWidth * 0.6));
    order.slice(1).forEach(function (c) { c.style.transition = 'none'; });
    layoutBehind(p);
  });
  function endDrag() {
    if (mode !== 'drag') { mode = ''; return; }
    mode = '';
    var top = order[0];
    top.classList.remove('is-dragging');
    order.slice(1).forEach(function (c) { c.style.transition = ''; });
    suppressClick = true;
    window.setTimeout(function () { suppressClick = false; }, 60);
    var fast = Math.abs(dx) > 40 && (Date.now() - t0) < 260;
    if (Math.abs(dx) > stack.offsetWidth * 0.28 || fast) next(dx > 0 ? 1 : -1);
    else layout(false);
  }
  stack.addEventListener('pointerup', endDrag);
  stack.addEventListener('pointercancel', endDrag);
  stack.addEventListener('click', function (e) {
    if (!on) return;
    if (suppressClick) { e.preventDefault(); e.stopPropagation(); return; }
    var c = e.target.closest('.impact-card');
    if (c && c !== order[0]) { e.preventDefault(); goTo(cards.indexOf(c)); }
  }, true);
  stack.addEventListener('keydown', function (e) {
    if (!on) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); next(1); order[0] && window.setTimeout(function () { order[0].focus({ preventScroll: true }); }, 300); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); window.setTimeout(function () { order[0].focus({ preventScroll: true }); }, 300); }
  });

  function buildNav() {
    nav = document.createElement('div');
    nav.className = 'stack-nav';
    var arrow = function (pts) { return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="' + pts + '"/></svg>'; };
    nav.innerHTML = '<button type="button" class="deck-arrow" data-stack-prev aria-label="Previous card">' + arrow('15 18 9 12 15 6') + '</button>' +
      '<div class="deck-dots">' + cards.map(function (c, i) { return '<button type="button" data-stack-dot aria-label="Show ' + titleOf(c).replace(/"/g, '&quot;') + '"></button>'; }).join('') + '</div>' +
      '<button type="button" class="deck-arrow" data-stack-next aria-label="Next card">' + arrow('9 6 15 12 9 18') + '</button>' +
      '<span class="visually-hidden" aria-live="polite" data-stack-live></span>';
    nav.addEventListener('click', function (e) {
      if (e.target.closest('[data-stack-prev]')) prev();
      else if (e.target.closest('[data-stack-next]')) next(1);
      else {
        var d = e.target.closest('[data-stack-dot]');
        if (d) goTo(Array.prototype.indexOf.call(nav.querySelectorAll('[data-stack-dot]'), d));
      }
    });
    stack.parentNode.insertBefore(nav, stack.nextSibling);
    // The swipe hint goes once someone has swiped.
    var hint = document.createElement('p');
    hint.className = 'stack-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = 'Swipe the cards';
    nav.appendChild(hint);
  }

  function sync() {
    if (mq.matches === on) return;
    on = mq.matches;
    stack.classList.toggle('is-stack', on);
    if (on) {
      if (!nav) buildNav();
      nav.hidden = false;
      layout(true);
    } else {
      if (nav) nav.hidden = true;
      stack.style.height = '';
      cards.forEach(function (c) {
        ['height', 'zIndex', 'transform', 'opacity', 'transition'].forEach(function (p) { c.style[p] = ''; });
        c.style.removeProperty('--k');
        c.classList.remove('is-top', 'is-dragging');
        c.removeAttribute('aria-hidden');
        c.removeAttribute('tabindex');
      });
    }
  }

  if (mq.addEventListener) mq.addEventListener('change', sync); else if (mq.addListener) mq.addListener(sync);
  window.addEventListener('resize', function () { if (on && !busy) layout(true); });
  window.addEventListener('load', function () { if (on) layout(true); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (on) layout(true); });
  // js/members.js may swap a badge once it knows who is signed in, which can change a card's height.
  if (window.MutationObserver) new MutationObserver(function () { if (on && !busy) layout(true); }).observe(stack, { subtree: true, childList: true, characterData: true });
  sync();
})();
