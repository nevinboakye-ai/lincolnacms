/* Sankofa home page: scroll reveals and the live interview-mentorship status. */
(function () {
  'use strict';
  function reveal() {
    var els = document.querySelectorAll('[data-si-reveal]:not(.is-in)');
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      els.forEach(function (el) { el.classList.add('is-in'); }); return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    els.forEach(function (el) { io.observe(el); });
    requestAnimationFrame(function () {
      els.forEach(function (el) { var r = el.getBoundingClientRect(); if (r.height && r.top < window.innerHeight && r.bottom > 0) { el.classList.add('is-in'); io.unobserve(el); } });
    });
  }
  function status() {
    var sb = window.supabaseClient; if (!sb || !sb.rpc) return;
    sb.rpc('si_public_info').then(function (r) {
      if (r.error || !r.data) return;
      var st = document.querySelector('[data-sk-status]'), tx = document.querySelector('[data-sk-status-text]');
      if (st) st.classList.add(r.data.registration_open ? 'is-open' : 'is-soon');
      if (tx) tx.textContent = r.data.registration_open ? 'Open for ' + r.data.cycle : 'Opening soon for ' + r.data.cycle;
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { reveal(); status(); });
  else { reveal(); status(); }
})();
