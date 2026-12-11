// Events page: each event card links to its story and its Instagram (migration 150).
//
// One call (get_event_extras) says which events have a published article and Instagram posts or stories attached.
// Matching cards get, under their summary:
//   * "Read the story" with the article's headline (opens event-story.html), and
//   * an Instagram chip with the number of stories and posts (opens the event page at its Instagram section).
// Works with the list from the database and the built-in list, and runs again whenever the list is redrawn.
(function () {
  'use strict';

  var list = document.querySelector('[data-events-from-db]');
  var hasClient = typeof supabaseIsConfigured !== 'undefined' && supabaseIsConfigured && typeof supabaseClient !== 'undefined' && !!supabaseClient;
  if (!list || !hasClient) return;

  var extras = null;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var BOOK = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6c-1.5-1-4-1.5-6-1.5v13c2 0 4.5.5 6 1.5 1.5-1 4-1.5 6-1.5V4.5c-2 0-4.5.5-6 1.5z"/><line x1="12" y1="6" x2="12" y2="19"/></svg>';
  var IG = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.5" cy="6.5" r="0.9" fill="currentColor" stroke="none"/></svg>';

  function igLabel(x) {
    var bits = [];
    if (x.story_count) bits.push(x.story_count + (x.story_count === 1 ? ' story' : ' stories'));
    if (x.post_count) bits.push(x.post_count + (x.post_count === 1 ? ' post' : ' posts'));
    return bits.join(' · ');
  }

  function decorate() {
    if (!extras) return;
    list.querySelectorAll('.event-row').forEach(function (row) {
      var x = extras[row.id];
      var col = row.children[1];
      if (!col || col.tagName === 'A') col = row.querySelector('.event-row-title') && row.querySelector('.event-row-title').parentNode;
      if (!col) return;
      var old = col.querySelector('[data-evx]');
      if (old) old.remove();
      if (!x || (!x.article_title && !x.post_count && !x.story_count)) return;
      var html = '<div class="evx" data-evx>';
      if (x.article_title) {
        html += '<a class="evx-story" href="event-story.html?event=' + encodeURIComponent(row.id) + '">' + BOOK +
          '<span><small>Read the story</small><strong>' + esc(x.article_title) + '</strong></span></a>';
      }
      if (x.post_count || x.story_count) {
        html += '<a class="evx-ig" href="event-album.html?event=' + encodeURIComponent(row.id) + '#instagram" aria-label="' + esc('Instagram from this event: ' + igLabel(x)) + '">' +
          '<span class="evx-ig-ring" aria-hidden="true">' + IG + '</span><span>' + esc(igLabel(x)) + '</span></a>';
      }
      html += '</div>';
      var tag = col.querySelector('.card-tag');
      if (tag) tag.insertAdjacentHTML('beforebegin', html); else col.insertAdjacentHTML('beforeend', html);
      col.querySelectorAll('[data-evx] a').forEach(function (a) { a.addEventListener('click', function (e) { e.stopPropagation(); }); });
    });
  }

  Promise.resolve(supabaseClient.rpc('get_event_extras')).then(function (res) {
    if (res.error) return; // migration 150 not run yet: nothing to add
    extras = {};
    (res.data || []).forEach(function (r) { extras[r.event_slug] = r; });
    decorate();
  }, function () {});
  document.addEventListener('lacms:events-list-rendered', decorate);
  document.addEventListener('lacms:albums-ready', decorate);
})();
