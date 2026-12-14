// The event page (event-album.html) around the photo album: the article teaser, the "On this page" links, and the
// "From Instagram" section (js/event-instagram.js). Waits for js/event-album-page.js to load the event, then:
//   * shows a card for the event's article (event-story.html) once it's published, with its cover, headline,
//     standfirst and reading time. The committee sees "Write the story" or "Continue the draft" instead;
//   * adds quick links to the Story, Photos and Instagram parts of the page, with counts;
//   * hides the empty photo grid from visitors when the event only has Instagram content or an article.
(function () {
  'use strict';

  var G = window.LACMSEventIG;
  if (!G) return;
  var esc = G.esc;
  var hasClient = typeof supabaseIsConfigured !== 'undefined' && supabaseIsConfigured && typeof supabaseClient !== 'undefined' && !!supabaseClient;

  var nav = document.querySelector('[data-ev-subnav]');
  var teaser = document.querySelector('[data-ev-story]');
  var igRoot = document.querySelector('[data-eig-section]');
  var photosSection = document.getElementById('photos');

  var BOOK = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6c-1.5-1-4-1.5-6-1.5v13c2 0 4.5.5 6 1.5 1.5-1 4-1.5 6-1.5V4.5c-2 0-4.5.5-6 1.5z"/><line x1="12" y1="6" x2="12" y2="19"/></svg>';
  var CAM = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8a2 2 0 0 1 2-2h2.2l1.4-2h6.8l1.4 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.6"/></svg>';
  var PEN = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
  var PORTAL = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18"/><path d="M10 14.5h5m0 0-2-2m2 2-2 2"/></svg>';
  var ARROW = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="13 6 19 12 13 18"/></svg>';

  var state = { event: null, photos: 0, ig: 0, article: null, draft: null, manager: false };

  // Reading time from the article's blocks (about 230 words a minute).
  function words(doc) {
    var n = 0;
    var add = function (s) { n += String(s || '').replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length; };
    if (!doc) return 0;
    add(doc.title); add(doc.dek);
    ['before', 'day', 'after'].forEach(function (k) {
      var ch = doc.chapters && doc.chapters[k];
      (ch && ch.blocks || []).forEach(function (b) {
        add(b.html); add(b.text); add(b.title); add(b.caption); add(b.cite);
        (b.items || []).forEach(function (x) { add(typeof x === 'string' ? x : (x.label + ' ' + x.value)); });
      });
    });
    return n;
  }
  function storyUrl(slug, edit) { return 'event-story.html?event=' + encodeURIComponent(slug) + (edit ? '&edit=1' : ''); }

  function renderNav() {
    if (!nav || !state.event) return;
    var links = [];
    if (state.article || state.manager) links.push('<a class="ev-subnav-link" href="' + esc(storyUrl(state.event.slug)) + '">' + BOOK + '<span>The story</span></a>');
    if (state.photos || state.manager) links.push('<a class="ev-subnav-link" href="#photos">' + CAM + '<span>Photos</span>' + (state.photos ? '<b>' + state.photos + '</b>' : '') + '</a>');
    if (state.ig) links.push('<a class="ev-subnav-link" href="#instagram">' + G.ICON.ig + '<span>Instagram</span><b>' + state.ig + '</b></a>');
    // An event with its own portal: the banner at the top (js/event-portal-banner.js) and a link straight into the portal
    var pb = window.LACMSPortalBanner && window.LACMSPortalBanner.portal;
    if (pb) links.push('<a class="ev-subnav-link ev-subnav-link--portal" href="' + esc(pb.href) + '">' + PORTAL + '<span>Event-day portal</span></a>');
    nav.innerHTML = links.join('');
    nav.hidden = links.length < 2;
  }

  function renderTeaser() {
    if (!teaser || !state.event) return;
    var a = state.article;
    if (a && a.doc) {
      var doc = a.doc;
      var mins = Math.max(1, Math.round(words(doc) / 230));
      var cover = doc.cover && doc.cover.path ? G.url('event-photos', doc.cover.thumb || doc.cover.path) : '';
      teaser.innerHTML = '<a class="ev-teaser" href="' + esc(storyUrl(state.event.slug)) + '">' +
        (cover ? '<span class="ev-teaser-img"><img src="' + esc(cover) + '" alt="" loading="lazy" decoding="async"></span>' : '<span class="ev-teaser-img ev-teaser-img--plain" aria-hidden="true">' + BOOK + '</span>') +
        '<span class="ev-teaser-body">' +
          '<span class="ev-teaser-kicker">The story · ' + mins + ' min read</span>' +
          '<strong class="ev-teaser-title">' + esc(doc.title || state.event.name) + '</strong>' +
          (doc.dek ? '<span class="ev-teaser-dek">' + esc(doc.dek) + '</span>' : '') +
          '<span class="ev-teaser-cta">Read the build-up, the day and the aftermath ' + ARROW + '</span>' +
        '</span>' +
        (state.manager && state.draft && state.draft.changed ? '<span class="ev-teaser-flag">Unpublished changes</span>' : '') +
      '</a>';
      teaser.hidden = false;
    } else if (state.manager) {
      var hasDraft = !!state.draft;
      teaser.innerHTML = '<a class="ev-teaser ev-teaser--write" href="' + esc(storyUrl(state.event.slug, true)) + '">' +
        '<span class="ev-teaser-img ev-teaser-img--plain" aria-hidden="true">' + PEN + '</span>' +
        '<span class="ev-teaser-body">' +
          '<span class="ev-teaser-kicker">' + (hasDraft ? 'Draft · only the committee can see it' : 'Committee') + '</span>' +
          '<strong class="ev-teaser-title">' + (hasDraft ? esc(state.draft.title || 'Continue the story') : 'Write the story of this event') + '</strong>' +
          '<span class="ev-teaser-dek">' + (hasDraft ? 'Pick up where you left off, then publish it when it\'s ready.' : 'A write-up in three parts: the build-up, the day itself and what happened after. Written and edited right here.') + '</span>' +
          '<span class="ev-teaser-cta">' + (hasDraft ? 'Continue writing' : 'Start writing') + ' ' + ARROW + '</span>' +
        '</span></a>';
      teaser.hidden = false;
    } else {
      teaser.hidden = true;
    }
  }

  function updatePhotosVisibility() {
    if (!photosSection || state.manager) return;
    // A visitor doesn't need an empty album when the event has other things to show.
    photosSection.hidden = !state.photos && (state.ig > 0 || !!state.article);
  }

  document.addEventListener('lacms:event-page-ready', function (e) {
    var d = e.detail || {};
    state.event = d.event;
    state.photos = (d.photos || []).filter(function (p) { return p.is_active; }).length;
    if (igRoot) {
      G.mountSection(igRoot, {
        event: d.event,
        onChange: function (items) {
          state.ig = items.filter(function (x) { return x.active; }).length;
          renderNav();
          updatePhotosVisibility();
        }
      });
    }
    var jobs = [G.canManage().then(function (m) { state.manager = m; })];
    if (hasClient) {
      jobs.push(Promise.resolve(supabaseClient.rpc('get_event_article', { p_slug: d.event.slug })).then(function (r) {
        if (!r.error && r.data && r.data[0] && r.data[0].doc) state.article = r.data[0];
      }, function () {}));
    }
    Promise.all(jobs).then(function () {
      if (!state.manager || !hasClient) return;
      return Promise.resolve(supabaseClient.from('event_articles').select('draft, draft_updated_at, published_at').eq('event_id', d.event.id).maybeSingle()).then(function (r) {
        if (r.error || !r.data) return;
        state.draft = { title: r.data.draft && r.data.draft.title, changed: !!r.data.published_at && new Date(r.data.draft_updated_at) > new Date(r.data.published_at) };
      }, function () {});
    }).then(function () {
      renderNav();
      renderTeaser();
      updatePhotosVisibility();
    });
  });

  // The portal banner can arrive after the links are drawn: draw them again with the portal link.
  document.addEventListener('lacms:portal-banner', function () { if (state.event) renderNav(); });

  // The photo count changes as the committee uploads or hides photos.
  var grid = document.querySelector('[data-ea-grid]');
  if (grid && 'MutationObserver' in window) {
    new MutationObserver(function () {
      if (!state.event) return;
      var n = grid.querySelectorAll('.ea-tile:not(.is-hidden):not(.ea-tile--skel)').length;
      if (n !== state.photos) { state.photos = n; renderNav(); }
    }).observe(grid, { childList: true });
  }
})();
