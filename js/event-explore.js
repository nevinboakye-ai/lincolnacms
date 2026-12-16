// Events page: an "Explore the event" button on every event card.
//
// It opens the event's own page (event-album.html?event=<slug>): the photo album, the Instagram posts and stories
// from the day, and the write-up if there is one. Upcoming events get the button too; their page says the photos
// and Instagram will appear there after the day.
//
// Works on whichever list is showing (the built-in one, the live one from the database, and the cards
// js/event-portals.js adds for events with their own portal), and runs again whenever the list is redrawn.
// Load it after js/event-portals.js so the button sits first in each card's row of buttons.
(function () {
  'use strict';

  var list = document.querySelector('[data-events-from-db]');
  if (!list) return;

  var COMPASS = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polygon points="15.5 8.5 13.4 13.4 8.5 15.5 10.6 10.6 15.5 8.5"/></svg>';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function eventName(row) {
    var t = row.querySelector('.event-row-title');
    return t ? t.textContent.replace(/\s+/g, ' ').trim() : 'this event';
  }

  function decorate() {
    list.querySelectorAll('.event-row').forEach(function (row) {
      var slug = row.id;
      // Slugs are what the event page accepts; anything else has no page to open.
      if (!slug || !/^[a-z0-9-]+$/.test(slug)) return;
      if (row.querySelector('[data-ev-explore]')) return;
      var actions = row.querySelector('.event-row-actions');
      if (!actions) {
        actions = document.createElement('div');
        actions.className = 'event-row-actions';
        var details = row.querySelector('.event-row-details');
        row.insertBefore(actions, details || null);
      }
      var a = document.createElement('a');
      a.className = 'btn btn-outline ev-explore-btn';
      a.href = 'event-album.html?event=' + encodeURIComponent(slug);
      a.setAttribute('data-ev-explore', '');
      a.setAttribute('aria-label', 'Explore ' + eventName(row) + ': photos, Instagram and the story');
      a.innerHTML = COMPASS + '<span>Explore<span class="ev-explore-more"> the event</span></span>';
      actions.insertBefore(a, actions.firstChild);
    });
  }

  decorate();
  document.addEventListener('lacms:events-list-rendered', decorate);
  document.addEventListener('lacms:albums-ready', decorate);
})();
