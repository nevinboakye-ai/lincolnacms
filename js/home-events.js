// Homepage Events carousel, filled from the same site_events table the
// Events page lists (js/members.js loadSiteEventList), so the two always
// match: same events, same order (soonest first, undated last, then the
// manual order), same wording for the date. Hidden events (is_active false)
// don't show here either.
//
// It stays current without a reload: it listens for changes to site_events
// over Supabase Realtime (the table is in the publication, migration 071),
// re-checks when the tab comes back into view, and re-checks every few
// minutes as a safety net. The carousel then opens on the next upcoming
// event rather than the first one of the year.
//
// The slides already in index.html are the fallback if the database can't
// be reached or the table is empty.
(function () {
  'use strict';

  if (typeof supabaseIsConfigured === 'undefined' || !supabaseIsConfigured || typeof supabaseClient === 'undefined' || !supabaseClient) return;
  var track = document.querySelector('[data-home-events-track]');
  if (!track) return;

  var ARROW = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>';
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var lastSignature = '';
  var firstRender = true;

  function esc(str) {
    return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function safeUrl(url) {
    var u = String(url || '').trim();
    if (!u) return '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return /^(https?:|mailto:|tel:)/i.test(u) ? encodeURI(u) : '';
    if (u.indexOf('//') === 0) return '';
    return encodeURI(u);
  }
  function todayIso() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  // Older rows only have date_text ("21 November 2026"); read a date out of it so they still sort and count as past/upcoming.
  function dateFromText(text) {
    var m = /(\d{1,2})(?:\s*[–-]\s*\d{1,2})?\s+([A-Za-z]+)\s+(\d{4})/.exec(String(text || ''));
    if (!m) return null;
    for (var i = 0; i < 12; i++) {
      if (MONTHS[i].toLowerCase().indexOf(m[2].toLowerCase().slice(0, 3)) === 0) {
        return m[3] + '-' + ('0' + (i + 1)).slice(-2) + '-' + ('0' + m[1]).slice(-2);
      }
    }
    return null;
  }

  function slideHtml(row, today) {
    var start = row.starts_on || dateFromText(row.date_text);
    var lastDay = row.ends_on || start;
    var isPast = !!lastDay && lastDay < today;
    var flagship = !!(row.is_flagship || row.tag_is_gold);
    var flagshipUrl = flagship ? safeUrl(row.title_url) : '';
    var href = flagshipUrl || ('events.html#' + encodeURIComponent(row.slug));
    var label = flagshipUrl ? (row.link_label || 'Find out more') : (isPast ? 'See the event' : 'RSVP');
    var tag = row.tag ? '<span class="card-tag' + (row.tag_is_gold ? ' card-tag--gold' : '') + '">' + esc(row.tag) + '</span>' : '';
    var date = row.date_text || 'Date TBC';
    if (row.status === 'provisional') date += ' · Provisional';
    else if (isPast) date += ' · Past';
    return '<a class="carousel-slide card' + (flagship ? ' carousel-slide--flagship' : '') + (isPast ? ' carousel-slide--past' : '') + '" href="' + esc(href) + '"' +
      (isPast ? '' : ' data-upcoming') + '>' +
      tag +
      '<span class="event-slide-date">' + esc(date) + '</span>' +
      '<h3 class="card-title">' + esc(row.name) + '</h3>' +
      '<span class="card-link">' + esc(label) + ARROW + '</span>' +
      '</a>';
  }

  function sortRows(rows) {
    // Same order as the Events page list: by date (undated last), then sort_order.
    return rows.slice().sort(function (a, b) {
      var da = a.starts_on || dateFromText(a.date_text);
      var db = b.starts_on || dateFromText(b.date_text);
      if (da && db && da !== db) return da < db ? -1 : 1;
      if (da && !db) return -1;
      if (!da && db) return 1;
      return (a.sort_order || 0) - (b.sort_order || 0);
    });
  }

  function scrollToNext() {
    var next = track.querySelector('[data-upcoming]');
    if (!next) next = track.lastElementChild; // everything's past: show the most recent
    if (!next) return;
    // Measured on screen (offsetLeft depends on which element is the offset parent), after layout has settled.
    requestAnimationFrame(function () {
      var left = next.getBoundingClientRect().left - track.firstElementChild.getBoundingClientRect().left;
      try { track.scrollTo({ left: Math.max(0, left), behavior: 'instant' }); } catch (e) { track.scrollLeft = Math.max(0, left); }
      track.dispatchEvent(new Event('scroll'));
    });
  }

  function render(rows) {
    var today = todayIso();
    var html = sortRows(rows).map(function (r) { return slideHtml(r, today); }).join('');
    if (html === lastSignature) return;
    lastSignature = html;
    var keepScroll = firstRender ? null : track.scrollLeft;
    track.innerHTML = html;
    if (keepScroll === null) scrollToNext();
    else track.scrollLeft = keepScroll;
    firstRender = false;
    // Lets js/main.js re-check whether the prev/next buttons should be enabled.
    track.dispatchEvent(new Event('scroll'));
  }

  var loading = false;
  function load() {
    if (loading) return;
    loading = true;
    supabaseClient.from('site_events').select('*').eq('is_active', true).then(function (res) {
      loading = false;
      if (res.error) { console.warn('Homepage events: keeping the built-in list:', res.error.message); return; }
      var rows = res.data || [];
      if (rows.length) render(rows);
    }, function () { loading = false; });
  }

  load();

  // Live updates: any insert/update/delete on site_events re-loads the list.
  var pending = null;
  function soon() { clearTimeout(pending); pending = setTimeout(load, 400); }
  try {
    supabaseClient.channel('home-events')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'site_events' }, soon)
      .subscribe();
  } catch (e) { /* the checks below still keep it current */ }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) soon(); });
  setInterval(function () { if (!document.hidden) load(); }, 5 * 60 * 1000);
})();
