// event-album.html?event=<slug> - one event's full photo album (migration 146).
//
// Everyone: a justified photo grid (no cropping, keeps the order the committee set),
// a full-screen viewer with swipe / arrow keys / slideshow / download / share, links
// straight to a photo (#photo-<id>), and "More event albums" underneath.
//
// Likes and comments (js/photo-social.js, migration 152): everyone sees the counts on each
// tile and in the viewer; LACMS members can like (button, L key, or double-tap the photo)
// and open the comments (button or C key) in a side panel, or a sheet on phones.
//
// Committee (Events or Gallery section in Hub Access):
//   * Add photos: drop or pick many at once. Each photo is resized in the browser
//     (full size up to 2560px plus an 800px thumbnail), stripped of location data and
//     uploaded three at a time with a progress list; failures can be retried.
//     "Also show in the main Gallery" is ticked by default.
//   * Edit album: pick photos to hide, show, delete, or add to / take out of the main
//     Gallery; set the cover (shown first on the event card); drag (or use the arrows)
//     to change the order; write a caption from the viewer.
// The database decides who can do what (policies in migration 146); this page only
// shows the controls.
(function () {
  'use strict';

  var A = window.LACMSAlbums;
  if (!A) return;
  var esc = A.esc;
  var PS = window.LACMSPhotoSocial || null;
  function evPhoto(p) { return { kind: 'event', id: p.id }; }

  var hero = document.querySelector('[data-ea-hero]');
  var titleEl = document.querySelector('[data-ea-title]');
  var metaEl = document.querySelector('[data-ea-meta]');
  var actionsEl = document.querySelector('[data-ea-actions]');
  var manageEl = document.querySelector('[data-ea-manage]');
  var grid = document.querySelector('[data-ea-grid]');
  var emptyEl = document.querySelector('[data-ea-empty]');
  var moreEl = document.querySelector('[data-ea-more]');
  var moreGrid = document.querySelector('[data-ea-more-grid]');
  if (!grid) return;

  document.querySelectorAll('.nav-links a[href="events.html"]').forEach(function (a) { a.setAttribute('aria-current', 'page'); });

  var slug = new URLSearchParams(window.location.search).get('event') || '';
  var event = null;
  var photos = [];        // rows from event_photos, in display order
  var manager = false;
  var editing = false;
  var selected = {};      // id -> true while editing

  var SVG = function (paths, sw) { return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>'; };
  var I = {
    camera: A.ICON.camera,
    plus: A.ICON.plus,
    play: SVG('<polygon points="7 4 20 12 7 20 7 4"/>'),
    pause: SVG('<line x1="8" y1="5" x2="8" y2="19"/><line x1="16" y1="5" x2="16" y2="19"/>'),
    share: SVG('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/>'),
    download: SVG('<path d="M12 3v12"/><polyline points="7 10 12 15 17 10"/><path d="M5 21h14"/>'),
    close: SVG('<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>'),
    prev: SVG('<polyline points="15 18 9 12 15 6"/>'),
    next: SVG('<polyline points="9 18 15 12 9 6"/>'),
    left: SVG('<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>'),
    right: SVG('<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>'),
    star: SVG('<path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z"/>'),
    edit: SVG('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
    check: SVG('<polyline points="20 6 9 17 4 12"/>', 2.6),
    eyeoff: SVG('<path d="M17.9 17.9A10 10 0 0 1 12 20C5 20 1 12 1 12a18 18 0 0 1 5.1-5.9"/><path d="M9.9 4.2A9 9 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.2 3.2"/><line x1="1" y1="1" x2="23" y2="23"/>'),
    eye: SVG('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'),
    trash: SVG('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>'),
    gallery: SVG('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.2"/><path d="M21 16l-5-4-4 3-3-2-6 5"/>', 1.8),
    upload: SVG('<path d="M12 16V4"/><polyline points="7 9 12 4 17 9"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>', 1.8)
  };

  // ---- Small helpers -------------------------------------------------------------
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function niceDate(ev) {
    if (!ev.starts_on) return ev.date_text || '';
    var p = ev.starts_on.split('-');
    var a = +p[2] + ' ' + MONTHS[+p[1] - 1] + ' ' + p[0];
    if (ev.ends_on && ev.ends_on !== ev.starts_on) {
      var q = ev.ends_on.split('-');
      return a + ' – ' + (+q[2]) + ' ' + MONTHS[+q[1] - 1] + ' ' + q[0];
    }
    return a;
  }
  // Not started yet (local date). Events with no date set aren't treated as upcoming.
  function isUpcoming() {
    if (!event || !event.starts_on) return false;
    var d = new Date();
    var today = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    return event.starts_on > today;
  }
  function countText(n) { return n === 1 ? '1 photo' : n + ' photos'; }
  function visiblePhotos() { return manager ? photos : photos.filter(function (p) { return p.is_active; }); }
  function toast(message, isError) {
    document.querySelectorAll('.ev-toast.ea-toast').forEach(function (old) { old.remove(); }); // one at a time
    var t = document.createElement('div');
    t.className = 'ev-toast ea-toast' + (isError ? ' is-error' : '');
    t.setAttribute('role', isError ? 'alert' : 'status');
    t.textContent = message;
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('is-in'); });
    setTimeout(function () { t.classList.remove('is-in'); setTimeout(function () { t.remove(); }, 250); }, isError ? 7000 : 3500);
  }
  function friendlyError(err) {
    var m = (err && err.message) || String(err || '');
    if (/row-level security|permission|not allowed|42501|Unauthorized|403/i.test(m)) return 'You don\'t have permission to change this album.';
    if (/relation .*event_photos|bucket not found|schema cache|function/i.test(m)) return 'The database needs updating first: run migration 146 in Supabase (README-members-setup.md, section 191).';
    if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Couldn\'t reach the server. Check your connection and try again.';
    return m || 'Something went wrong.';
  }

  // ---- Loading -------------------------------------------------------------------
  function notFound(message) {
    hero.removeAttribute('aria-busy');
    // An event with its own portal (js/event-portal-data.js) still gets its page: the banner and a way into the portal,
    // even before its row is in site_events (migration 151).
    var portal = window.LACMSPortals && slug ? window.LACMSPortals.forEvent({ slug: slug }) : null;
    if (portal) {
      titleEl.textContent = portal.name;
      metaEl.innerHTML = '<span>' + esc(portal.dateText) + '</span>';
      document.title = portal.name + ' - LACMS';
      grid.innerHTML = '';
      emptyEl.hidden = false;
      emptyEl.innerHTML = '<span class="ea-empty-icon" aria-hidden="true">' + I.camera + '</span><p>Photos, Instagram stories and the write-up from the day are on their way.</p>';
      document.dispatchEvent(new CustomEvent('lacms:event-page-missing', { detail: { slug: slug } }));
      loadMore();
      return;
    }
    titleEl.textContent = 'Album not found';
    metaEl.textContent = message || 'This event doesn\'t exist, or isn\'t on the website any more.';
    grid.innerHTML = '';
    emptyEl.hidden = false;
    emptyEl.innerHTML = '<p>Have a look at the <a href="events.html">Events page</a> or the <a href="gallery.html">Gallery</a>.</p>';
    document.title = 'Album not found - LACMS';
    loadMore();
  }

  function load() {
    if (!A.hasClient) { notFound('Photos can\'t be loaded right now.'); return; }
    if (!slug || !/^[a-z0-9-]+$/.test(slug)) { notFound(); return; }
    Promise.all([
      Promise.resolve(supabaseClient.from('site_events').select('id, slug, name, summary, date_text, starts_on, ends_on, venue, is_active').eq('slug', slug).maybeSingle()),
      A.canManage()
    ]).then(function (res) {
      var evRes = res[0];
      manager = !!res[1];
      if (evRes.error || !evRes.data) { notFound(); return; }
      event = evRes.data;
      return Promise.resolve(supabaseClient.from('event_photos').select('*').eq('event_id', event.id)
        .order('display_order', { ascending: true }).order('created_at', { ascending: true })).then(function (pr) {
        if (pr.error) {
          if (manager) toast(friendlyError(pr.error), true);
          photos = [];
        } else photos = pr.data || [];
        if (PS) PS.loadCounts(photos.map(evPhoto));
        renderHero();
        renderGrid();
        if (manager) renderManage();
        // The Instagram section and the article link (js/event-hub.js) build on the same event.
        document.dispatchEvent(new CustomEvent('lacms:event-page-ready', { detail: { event: event, photos: photos, manager: manager } }));
        openFromHash();
        if (manager && window.location.hash === '#add') {
          var dz = manageEl.querySelector('[data-ea-drop]');
          if (dz) { manageEl.scrollIntoView({ block: 'start' }); dz.focus({ preventScroll: true }); }
        }
        loadMore();
      });
    }).catch(function (err) { notFound(friendlyError(err)); });
  }

  // ---- Hero --------------------------------------------------------------------------
  function renderHero() {
    hero.removeAttribute('aria-busy');
    document.title = event.name + ' - LACMS';
    var desc = document.querySelector('meta[name="description"]');
    if (desc) desc.setAttribute('content', 'Photos, Instagram and the story of ' + event.name + ', an LACMS event.');
    titleEl.textContent = event.name;
    var vis = visiblePhotos().filter(function (p) { return p.is_active; }).length;
    var bits = [];
    var d = niceDate(event);
    if (d) bits.push('<span>' + esc(d) + '</span>');
    if (event.venue) bits.push('<span>' + esc(event.venue) + '</span>');
    // "0 photos" says nothing to a visitor; the committee still sees the count (and the Add photos box underneath).
    if (vis || manager) bits.push('<span data-ea-count>' + esc(countText(vis)) + '</span>');
    metaEl.innerHTML = bits.join('<span class="ea-meta-dot" aria-hidden="true">&middot;</span>') +
      (event.is_active ? '' : ' <span class="ea-flag">Event hidden from the website</span>');
    var html = '';
    if (vis) {
      html += '<button type="button" class="btn btn-primary btn-glow" data-ea-slideshow>' + I.play + '<span>Slideshow</span></button>';
      html += '<button type="button" class="btn btn-outline" data-ea-share>' + I.share + '<span>Share album</span></button>';
    }
    if (manager) html += '<button type="button" class="btn btn-outline" data-ea-edit aria-pressed="' + editing + '">' + I.edit + '<span>' + (editing ? 'Done editing' : 'Edit album') + '</span></button>';
    actionsEl.innerHTML = html;
    actionsEl.hidden = !html;
  }
  actionsEl.addEventListener('click', function (e) {
    if (e.target.closest('[data-ea-slideshow]')) { var v = visiblePhotos().filter(function (p) { return p.is_active || manager; }); if (v.length) openViewer(0, true); }
    else if (e.target.closest('[data-ea-share]')) share(window.location.origin + window.location.pathname + '?event=' + encodeURIComponent(slug), event.name + ' - LACMS photos');
    else if (e.target.closest('[data-ea-edit]')) setEditing(!editing);
  });

  function share(url, title) {
    if (navigator.share) {
      navigator.share({ title: title, url: url }).catch(function () { /* cancelled */ });
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { toast('Link copied.'); }, function () { window.prompt('Copy this link', url); });
    } else window.prompt('Copy this link', url);
  }

  // ---- Grid ----------------------------------------------------------------------------
  function ratio(p) { var r = p.width && p.height ? p.width / p.height : 1.5; return Math.max(0.5, Math.min(2.6, r)); }
  function altText(p, i) { return p.caption ? p.caption : 'Photo ' + (i + 1) + ' from ' + event.name; }

  function tileHtml(p, i, total) {
    var sel = !!selected[p.id];
    var flags = '';
    if (p.is_cover) flags += '<span class="ea-chip ea-chip--gold">' + I.star + 'Cover</span>';
    if (manager && !p.is_active) flags += '<span class="ea-chip">' + I.eyeoff + 'Hidden</span>';
    if (manager && editing && !p.in_main_gallery) flags += '<span class="ea-chip">' + I.gallery + 'Not in Gallery</span>';
    return '<figure class="ea-tile' + (p.is_active ? '' : ' is-hidden') + (sel ? ' is-selected' : '') + '" style="--r:' + ratio(p).toFixed(4) + '" data-id="' + esc(p.id) + '"' + (editing ? ' draggable="true"' : '') + '>' +
      '<i aria-hidden="true"></i>' +
      '<button type="button" class="ea-tile-btn" data-ea-open="' + i + '" aria-label="' + esc(editing ? (sel ? 'Deselect' : 'Select') + ' photo ' + (i + 1) : 'Open photo ' + (i + 1) + ' of ' + total + socialLabel(p)) + '"' + (editing ? ' aria-pressed="' + sel + '"' : '') + '>' +
        '<img src="' + esc(A.publicUrl(p.thumb_path)) + '" alt="' + esc(altText(p, i)) + '" loading="' + (i < 8 ? 'eager' : 'lazy') + '" decoding="async" width="' + p.width + '" height="' + p.height + '">' +
      '</button>' +
      (flags ? '<span class="ea-tile-flags">' + flags + '</span>' : '') +
      (editing ? '<span class="ea-tile-check" aria-hidden="true">' + I.check + '</span>' +
        '<span class="ea-tile-tools">' +
          '<button type="button" class="ea-tool" data-ea-move="-1" aria-label="Move earlier"' + (i === 0 ? ' disabled' : '') + '>' + I.left + '</button>' +
          '<button type="button" class="ea-tool' + (p.is_cover ? ' is-on' : '') + '" data-ea-cover aria-pressed="' + !!p.is_cover + '" aria-label="' + (p.is_cover ? 'Cover photo' : 'Make this the cover photo') + '" title="' + (p.is_cover ? 'Cover photo' : 'Make cover') + '">' + I.star + '</button>' +
          '<button type="button" class="ea-tool" data-ea-move="1" aria-label="Move later"' + (i === total - 1 ? ' disabled' : '') + '>' + I.right + '</button>' +
        '</span>' : '') +
      (p.caption && !editing ? '<figcaption class="ea-tile-cap">' + esc(p.caption) + '</figcaption>' : '') +
      (PS && !editing ? '<span class="ps-chips" data-ps-chips aria-hidden="true">' + PS.chipsHtml(evPhoto(p)) + '</span>' : '') +
    '</figure>';
  }
  function socialLabel(p) {
    var t = PS ? PS.chipsLabel(evPhoto(p)) : '';
    return t ? ' (' + t + ')' : '';
  }
  // Keep the like / comment chips on the tiles in step with the counts (loaded, liked, commented...).
  if (PS) PS.onChange(function (key) {
    if (editing || key.indexOf('event:') !== 0) return;
    var id = key.slice(6);
    var tile = grid.querySelector('.ea-tile[data-id="' + id + '"]');
    if (!tile) return;
    var chips = tile.querySelector('[data-ps-chips]');
    if (chips) chips.innerHTML = PS.chipsHtml({ kind: 'event', id: id });
    var btn = tile.querySelector('[data-ea-open]');
    var p = photos.filter(function (x) { return x.id === id; })[0];
    if (btn && p) {
      var list = visiblePhotos(), i = list.indexOf(p);
      if (i !== -1) btn.setAttribute('aria-label', 'Open photo ' + (i + 1) + ' of ' + list.length + socialLabel(p));
    }
  });

  function renderGrid() {
    var list = visiblePhotos();
    grid.classList.toggle('is-editing', editing);
    grid.innerHTML = list.map(function (p, i) { return tileHtml(p, i, list.length); }).join('');
    grid.querySelectorAll('img').forEach(function (img) {
      var fig = img.closest('.ea-tile');
      if (img.complete && img.naturalWidth) fig.classList.add('is-loaded');
      else {
        img.addEventListener('load', function () { fig.classList.add('is-loaded'); }, { once: true });
        img.addEventListener('error', function () { fig.classList.add('is-loaded', 'is-broken'); }, { once: true });
      }
    });
    var count = document.querySelector('[data-ea-count]');
    if (count) count.textContent = countText(photos.filter(function (p) { return p.is_active; }).length);
    emptyEl.hidden = list.length > 0;
    if (!list.length) {
      emptyEl.innerHTML = '<span class="ea-empty-icon" aria-hidden="true">' + I.camera + '</span>' +
        (manager ? '<p><strong>No photos yet.</strong> Add the first ones above and they\'ll show on the event\'s card straight away.</p>'
          : isUpcoming()
            ? '<p><strong>This event hasn\'t happened yet.</strong> Photos and Instagram from the day will appear here afterwards. Until then, see the <a href="events.html#' + esc(event.slug) + '">event details</a> or past events in the <a href="gallery.html">Gallery</a>.</p>'
            : '<p><strong>No photos from this event yet.</strong> Check back soon, or see the <a href="gallery.html">Gallery</a>.</p>');
    }
    renderSelectBar();
  }

  grid.addEventListener('click', function (e) {
    var tile = e.target.closest('.ea-tile');
    if (!tile) return;
    var id = tile.getAttribute('data-id');
    var p = photos.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    if (e.target.closest('[data-ea-cover]')) { setCover(p); return; }
    var mv = e.target.closest('[data-ea-move]');
    if (mv) { move(p, +mv.getAttribute('data-ea-move')); return; }
    var open = e.target.closest('[data-ea-open]');
    if (!open) return;
    if (editing) {
      if (selected[id]) delete selected[id]; else selected[id] = true;
      tile.classList.toggle('is-selected', !!selected[id]);
      open.setAttribute('aria-pressed', String(!!selected[id]));
      open.setAttribute('aria-label', (selected[id] ? 'Deselect' : 'Select') + ' photo ' + (+open.getAttribute('data-ea-open') + 1));
      renderSelectBar();
    } else openViewer(+open.getAttribute('data-ea-open'));
  });

  // ---- Committee: upload panel ----------------------------------------------------------
  var queue = [];          // { file, state, el, tries }
  var active = 0;
  var MAX_PARALLEL = 3;
  var seen = {};           // name|size|lastModified of files already added this visit

  function renderManage() {
    manageEl.hidden = false;
    manageEl.innerHTML =
      '<div class="ea-upload">' +
        '<label class="ea-drop" data-ea-drop tabindex="0">' +
          '<input type="file" accept="image/*" multiple data-ea-file class="visually-hidden">' +
          '<span class="ea-drop-icon" aria-hidden="true">' + I.upload + '</span>' +
          '<span class="ea-drop-text"><strong>Add photos to this album</strong><span>Drop them here, or click to choose. Pick as many as you like.</span></span>' +
        '</label>' +
        '<div class="ea-upload-side">' +
          '<label class="checkbox-option ea-check"><input type="checkbox" data-ea-ingallery checked> Also show them in the main Gallery</label>' +
          '<p class="ea-upload-note">Photos are resized for the web and location data is removed before upload. Only post photos people are happy to be in.</p>' +
        '</div>' +
      '</div>' +
      '<div class="ea-queue" data-ea-queue hidden>' +
        '<div class="ea-queue-head"><strong data-ea-qtitle>Uploading</strong><span data-ea-qcount></span>' +
          '<button type="button" class="btn btn-outline ea-small" data-ea-retry hidden>Retry failed</button>' +
          '<button type="button" class="btn btn-outline ea-small" data-ea-qclear hidden>Clear</button></div>' +
        '<div class="ea-progress" aria-hidden="true"><span data-ea-qbar></span></div>' +
        '<ul class="ea-queue-list" data-ea-qlist aria-live="polite"></ul>' +
      '</div>';

    var input = manageEl.querySelector('[data-ea-file]');
    var drop = manageEl.querySelector('[data-ea-drop]');
    input.addEventListener('change', function () { addFiles(input.files); input.value = ''; });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    ['dragenter', 'dragover'].forEach(function (t) {
      drop.addEventListener(t, function (e) { if (hasFiles(e)) { e.preventDefault(); drop.classList.add('is-over'); } });
    });
    ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function () { drop.classList.remove('is-over'); }); });
    drop.addEventListener('drop', function (e) { if (hasFiles(e)) { e.preventDefault(); addFiles(e.dataTransfer.files); } });
    manageEl.querySelector('[data-ea-retry]').addEventListener('click', function () {
      queue.forEach(function (q) { if (q.state === 'failed') { q.state = 'waiting'; setItem(q, 'Waiting…'); } });
      pump();
    });
    manageEl.querySelector('[data-ea-qclear]').addEventListener('click', function () {
      queue = queue.filter(function (q) { return q.state !== 'done' && q.state !== 'failed'; });
      manageEl.querySelector('[data-ea-qlist]').innerHTML = '';
      queue.forEach(function (q) { manageEl.querySelector('[data-ea-qlist]').appendChild(q.el); });
      updateQueue();
    });
  }
  function hasFiles(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') !== -1; }

  // Dropping photos anywhere on the page works too, for the committee.
  document.addEventListener('dragover', function (e) { if (manager && !editing && hasFiles(e)) e.preventDefault(); });
  document.addEventListener('drop', function (e) {
    if (!manager || editing || !hasFiles(e) || e.defaultPrevented) return;
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  });

  function isImage(f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|gif|avif)$/i.test(f.name); }

  function addFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    var skipped = 0;
    files.forEach(function (f) {
      if (!isImage(f)) { skipped++; return; }
      var k = f.name + '|' + f.size + '|' + f.lastModified;
      if (seen[k]) { skipped++; return; }
      seen[k] = true;
      var li = document.createElement('li');
      li.className = 'ea-qitem';
      li.innerHTML = '<span class="ea-qthumb" aria-hidden="true"></span><span class="ea-qname">' + esc(f.name) + '</span><span class="ea-qstate">Waiting…</span>';
      var item = { file: f, state: 'waiting', el: li, tries: 0 };
      queue.push(item);
      manageEl.querySelector('[data-ea-qlist]').appendChild(li);
    });
    if (skipped) toast(skipped === 1 ? '1 file was skipped (not a photo, or already added).' : skipped + ' files were skipped (not photos, or already added).');
    updateQueue();
    pump();
  }

  function setItem(q, text, state) {
    if (state) q.state = state;
    q.el.className = 'ea-qitem is-' + q.state;
    q.el.querySelector('.ea-qstate').textContent = text;
  }

  function updateQueue() {
    var box = manageEl.querySelector('[data-ea-queue]');
    if (!box) return;
    var total = queue.length;
    var done = queue.filter(function (q) { return q.state === 'done'; }).length;
    var failed = queue.filter(function (q) { return q.state === 'failed'; }).length;
    var pending = total - done - failed;
    box.hidden = !total;
    manageEl.querySelector('[data-ea-qtitle]').textContent = pending ? 'Uploading' : (failed ? 'Finished, with problems' : 'All uploaded');
    manageEl.querySelector('[data-ea-qcount]').textContent = done + ' of ' + total + ' done' + (failed ? ' · ' + failed + ' failed' : '');
    manageEl.querySelector('[data-ea-qbar]').style.width = (total ? Math.round(((done + failed) / total) * 100) : 0) + '%';
    manageEl.querySelector('[data-ea-retry]').hidden = !failed || !!pending;
    manageEl.querySelector('[data-ea-qclear]').hidden = !!pending;
  }

  function nextOrder() {
    var max = 0;
    photos.forEach(function (p) { if (p.display_order > max) max = p.display_order; });
    return max + 10;
  }

  // Keeps the uploaded order matching the order the files were picked in, even
  // though they finish at different times.
  var orderCursor = null;
  function claimOrder() {
    if (orderCursor === null || orderCursor < nextOrder()) orderCursor = nextOrder();
    var o = orderCursor; orderCursor += 10; return o;
  }

  function pump() {
    while (active < MAX_PARALLEL) {
      var q = queue.filter(function (x) { return x.state === 'waiting'; })[0];
      if (!q) break;
      active++;
      q.order = q.order || claimOrder();
      uploadOne(q).then(finish(q), finish(q));
    }
    updateQueue();
  }
  function finish() {
    return function () { active--; pump(); };
  }

  function uploadOne(q) {
    setItem(q, 'Preparing…', 'working');
    var id = A.uuid();
    var base = event.id + '/' + id;
    var paths = { full: base + '.jpg', thumb: base + '-thumb.jpg' };
    var store = supabaseClient.storage.from(A.BUCKET);
    var uploaded = [];
    return A.preparePhoto(q.file).then(function (img) {
      var th = q.el.querySelector('.ea-qthumb');
      var turl = URL.createObjectURL(img.thumb);
      th.style.backgroundImage = 'url("' + turl + '")';
      setItem(q, 'Uploading…');
      var opts = { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false };
      return Promise.all([store.upload(paths.full, img.full, opts), store.upload(paths.thumb, img.thumb, opts)]).then(function (r) {
        r.forEach(function (x, i) { if (!x.error) uploaded.push(i === 0 ? paths.full : paths.thumb); });
        var bad = r.filter(function (x) { return x.error; })[0];
        if (bad) throw bad.error;
        setItem(q, 'Saving…');
        var inGallery = manageEl.querySelector('[data-ea-ingallery]');
        return supabaseClient.from('event_photos').insert({
          id: id, event_id: event.id, storage_path: paths.full, thumb_path: paths.thumb,
          width: img.width, height: img.height, display_order: q.order,
          in_main_gallery: inGallery ? inGallery.checked : true
        }).select('*').single();
      }).then(function (res) {
        if (res.error) throw res.error;
        setItem(q, 'Done', 'done');
        insertPhoto(res.data);
      });
    }).catch(function (err) {
      if (uploaded.length) store.remove(uploaded); // don't leave half an upload behind
      var m = err && err.message === 'unreadable'
        ? 'Couldn\'t open this photo. iPhone HEIC photos only open in Safari: share it as a JPEG, or set Camera › Formats to Most Compatible.'
        : friendlyError(err);
      setItem(q, m, 'failed');
    });
  }

  var renderTimer = null;
  function insertPhoto(row) {
    photos.push(row);
    photos.sort(function (a, b) { return a.display_order - b.display_order || (a.created_at < b.created_at ? -1 : 1); });
    // Batch redraws while a big upload is running.
    clearTimeout(renderTimer);
    renderTimer = setTimeout(function () { renderGrid(); renderHeroCount(); }, 250);
  }
  function renderHeroCount() {
    if (!actionsEl.querySelector('[data-ea-slideshow]') && photos.some(function (p) { return p.is_active; })) renderHero();
    var c = document.querySelector('[data-ea-count]');
    if (c) c.textContent = countText(photos.filter(function (p) { return p.is_active; }).length);
  }

  window.addEventListener('beforeunload', function (e) {
    if (queue.some(function (q) { return q.state === 'waiting' || q.state === 'working'; })) { e.preventDefault(); e.returnValue = ''; }
  });

  // ---- Committee: edit mode ---------------------------------------------------------------
  var bar = null;
  function setEditing(on) {
    editing = on;
    selected = {};
    renderHero();
    renderGrid();
    if (on) toast('Tap photos to select them. Drag, or use the arrows, to change the order.');
  }

  function renderSelectBar() {
    document.body.classList.toggle('ea-has-selbar', editing);
    if (!editing) { if (bar) { bar.remove(); bar = null; } return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'ea-selbar';
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', 'Selected photos');
      document.body.appendChild(bar);
      bar.addEventListener('click', onBar);
    }
    var ids = Object.keys(selected);
    var n = ids.length;
    var all = visiblePhotos().length;
    bar.innerHTML =
      '<span class="ea-selcount">' + (n ? n + ' selected' : 'Select photos') + '</span>' +
      '<button type="button" class="ea-selbtn" data-bar="all">' + (n === all && all ? 'Clear' : 'Select all') + '</button>' +
      '<span class="ea-selsep" aria-hidden="true"></span>' +
      '<button type="button" class="ea-selbtn" data-bar="hide"' + (n ? '' : ' disabled') + '>' + I.eyeoff + '<span>Hide</span></button>' +
      '<button type="button" class="ea-selbtn" data-bar="show"' + (n ? '' : ' disabled') + '>' + I.eye + '<span>Show</span></button>' +
      '<button type="button" class="ea-selbtn" data-bar="gal-on"' + (n ? '' : ' disabled') + '>' + I.gallery + '<span>Add to Gallery</span></button>' +
      '<button type="button" class="ea-selbtn" data-bar="gal-off"' + (n ? '' : ' disabled') + '>' + I.gallery + '<span>Remove from Gallery</span></button>' +
      '<button type="button" class="ea-selbtn ea-danger" data-bar="delete"' + (n ? '' : ' disabled') + '>' + I.trash + '<span>Delete</span></button>' +
      '<button type="button" class="btn btn-primary ea-small" data-bar="done">Done</button>';
  }

  function onBar(e) {
    var b = e.target.closest('[data-bar]');
    if (!b || b.disabled) return;
    var act = b.getAttribute('data-bar');
    var ids = Object.keys(selected);
    if (act === 'done') { setEditing(false); return; }
    if (act === 'all') {
      var list = visiblePhotos();
      if (ids.length === list.length) selected = {};
      else { selected = {}; list.forEach(function (p) { selected[p.id] = true; }); }
      renderGrid();
      return;
    }
    if (!ids.length) return;
    if (act === 'delete') { removePhotos(ids); return; }
    var patch = act === 'hide' ? { is_active: false } : act === 'show' ? { is_active: true } : act === 'gal-on' ? { in_main_gallery: true } : { in_main_gallery: false };
    bar.classList.add('is-busy');
    supabaseClient.from('event_photos').update(patch).in('id', ids).then(function (res) {
      bar.classList.remove('is-busy');
      if (res.error) { toast(friendlyError(res.error), true); return; }
      photos.forEach(function (p) { if (selected[p.id]) Object.keys(patch).forEach(function (k) { p[k] = patch[k]; }); });
      var label = { hide: 'hidden from the album', show: 'showing in the album', 'gal-on': 'added to the main Gallery', 'gal-off': 'taken out of the main Gallery' }[act];
      toast((ids.length === 1 ? '1 photo ' : ids.length + ' photos ') + label + '.');
      selected = {};
      renderGrid();
      renderHeroCount();
    });
  }

  function removePhotos(ids) {
    if (!window.confirm('Delete ' + (ids.length === 1 ? 'this photo' : 'these ' + ids.length + ' photos') + ' for good? To keep ' + (ids.length === 1 ? 'it' : 'them') + ' but take ' + (ids.length === 1 ? 'it' : 'them') + ' off the website, use Hide instead.')) return;
    var gone = photos.filter(function (p) { return ids.indexOf(p.id) !== -1; });
    bar.classList.add('is-busy');
    supabaseClient.from('event_photos').delete().in('id', ids).then(function (res) {
      bar.classList.remove('is-busy');
      if (res.error) { toast(friendlyError(res.error), true); return; }
      var files = [];
      gone.forEach(function (p) { files.push(p.storage_path, p.thumb_path); });
      supabaseClient.storage.from(A.BUCKET).remove(files).then(function (r) {
        if (r && r.error) console.warn('Event albums: photo rows deleted but some files were left in storage:', r.error.message);
      });
      photos = photos.filter(function (p) { return ids.indexOf(p.id) === -1; });
      selected = {};
      toast(ids.length === 1 ? 'Photo deleted.' : ids.length + ' photos deleted.');
      renderGrid();
      renderHero();
    });
  }

  function setCover(p) {
    var makeCover = !p.is_cover;
    supabaseClient.from('event_photos').update({ is_cover: makeCover }).eq('id', p.id).then(function (res) {
      if (res.error) { toast(friendlyError(res.error), true); return; }
      photos.forEach(function (x) { x.is_cover = makeCover ? x.id === p.id : (x.id === p.id ? false : x.is_cover); });
      toast(makeCover ? 'Cover photo set. It shows first on the event card.' : 'Cover photo removed.');
      renderGrid();
    });
  }

  // Order: arrows move one place; drag and drop on a computer.
  var orderTimer = null;
  function saveOrder() {
    photos.forEach(function (p, i) { p.display_order = (i + 1) * 10; });
    orderCursor = null;
    clearTimeout(orderTimer);
    orderTimer = setTimeout(function () {
      supabaseClient.rpc('reorder_event_photos', { p_event: event.id, p_ids: photos.map(function (p) { return p.id; }) }).then(function (res) {
        if (res.error) toast('Couldn\'t save the new order: ' + friendlyError(res.error), true);
        else toast('Order saved.');
      });
    }, 700);
  }
  function move(p, dir) {
    var i = photos.indexOf(p), j = i + dir;
    if (i < 0 || j < 0 || j >= photos.length) return;
    photos.splice(i, 1);
    photos.splice(j, 0, p);
    renderGrid();
    var btn = grid.querySelector('.ea-tile[data-id="' + p.id + '"] [data-ea-move="' + dir + '"]');
    if (btn && !btn.disabled) btn.focus(); else { var t = grid.querySelector('.ea-tile[data-id="' + p.id + '"] [data-ea-open]'); if (t) t.focus(); }
    saveOrder();
  }
  var dragId = null;
  grid.addEventListener('dragstart', function (e) {
    var t = e.target.closest && e.target.closest('.ea-tile');
    if (!editing || !t) return;
    dragId = t.getAttribute('data-id');
    t.classList.add('is-dragging');
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', dragId); } catch (err) { /* ignore */ }
  });
  grid.addEventListener('dragover', function (e) {
    if (!dragId) return;
    var t = e.target.closest('.ea-tile');
    e.preventDefault();
    grid.querySelectorAll('.is-drop-before, .is-drop-after').forEach(function (x) { x.classList.remove('is-drop-before', 'is-drop-after'); });
    if (!t || t.getAttribute('data-id') === dragId) return;
    var r = t.getBoundingClientRect();
    t.classList.add(e.clientX < r.left + r.width / 2 ? 'is-drop-before' : 'is-drop-after');
  });
  grid.addEventListener('drop', function (e) {
    if (!dragId) return;
    e.preventDefault();
    e.stopPropagation();
    var t = e.target.closest('.ea-tile');
    var from = photos.filter(function (p) { return p.id === dragId; })[0];
    if (t && from && t.getAttribute('data-id') !== dragId) {
      var after = t.classList.contains('is-drop-after');
      photos.splice(photos.indexOf(from), 1);
      var to = photos.filter(function (p) { return p.id === t.getAttribute('data-id'); })[0];
      photos.splice(photos.indexOf(to) + (after ? 1 : 0), 0, from);
      renderGrid();
      saveOrder();
    }
    dragId = null;
  });
  grid.addEventListener('dragend', function () {
    dragId = null;
    grid.querySelectorAll('.is-dragging, .is-drop-before, .is-drop-after').forEach(function (x) { x.classList.remove('is-dragging', 'is-drop-before', 'is-drop-after'); });
  });

  // ---- Viewer (lightbox) ---------------------------------------------------------------------
  var swiped = false; // a swipe ends with a click on the stage, which shouldn't close the viewer
  var vb = null, vIndex = 0, vList = [], playing = false, playTimer = null, lastFocus = null, loadToken = 0;
  var social = null; // likes and comments for the photo on screen (js/photo-social.js)

  function buildViewer() {
    vb = document.createElement('div');
    vb.className = 'ea-viewer';
    vb.setAttribute('role', 'dialog');
    vb.setAttribute('aria-modal', 'true');
    vb.setAttribute('aria-label', 'Photo viewer');
    vb.hidden = true;
    vb.innerHTML =
      '<div class="ea-v-top">' +
        '<span class="ea-v-count" data-v-count aria-live="polite"></span>' +
        '<span class="ea-v-tools">' +
          '<button type="button" class="ea-v-btn" data-v-play aria-label="Play slideshow">' + I.play + '</button>' +
          '<a class="ea-v-btn" data-v-download aria-label="Download this photo" href="#" download>' + I.download + '</a>' +
          '<button type="button" class="ea-v-btn" data-v-share aria-label="Share this photo">' + I.share + '</button>' +
          '<button type="button" class="ea-v-btn" data-v-close aria-label="Close">' + I.close + '</button>' +
        '</span>' +
      '</div>' +
      '<div class="ea-v-stage" data-v-stage>' +
        '<img class="ea-v-img" data-v-img alt="">' +
        '<span class="ea-v-spin" data-v-spin aria-hidden="true"></span>' +
      '</div>' +
      '<button type="button" class="ea-v-nav ea-v-prev" data-v-prev aria-label="Previous photo">' + I.prev + '</button>' +
      '<button type="button" class="ea-v-nav ea-v-next" data-v-next aria-label="Next photo">' + I.next + '</button>' +
      '<div class="ea-v-bottom">' +
        '<div class="ea-v-social" data-v-social></div>' +
        '<p class="ea-v-cap" data-v-cap></p>' +
        '<form class="ea-v-capedit" data-v-capform hidden><label class="visually-hidden" for="ea-v-capinput">Caption</label>' +
          '<input id="ea-v-capinput" type="text" maxlength="300" placeholder="Add a caption (optional)" data-v-capinput>' +
          '<button type="submit" class="btn btn-primary ea-small">Save</button></form>' +
        '<div class="ea-v-bar" aria-hidden="true"><span data-v-bar></span></div>' +
      '</div>' +
      '<aside class="ea-v-panel" data-v-panel></aside>';
    document.body.appendChild(vb);

    if (PS) {
      social = PS.createPanel({
        bar: vb.querySelector('[data-v-social]'),
        thread: vb.querySelector('[data-v-panel]'),
        variant: 'dark',
        onToggle: function (on) {
          vb.classList.toggle('has-panel', on);
          if (on) stopPlay();
        }
      });
    }

    vb.addEventListener('click', function (e) {
      if (e.target.closest('[data-v-panel]') || e.target.closest('[data-v-social]')) return; // the likes / comments panel handles its own clicks
      // With comments open, a tap on the photo's background closes the comments, not the viewer.
      // On phones the comments are a sheet over the photo, so a tap on the photo itself closes them too.
      if (social && social.isOpen() && !swiped && (e.target === vb || e.target.hasAttribute('data-v-stage') ||
          (e.target.hasAttribute('data-v-img') && window.matchMedia('(max-width: 900px)').matches))) { social.close(); swiped = false; return; }
      if (e.target.closest('[data-v-close]')) closeViewer();
      else if (e.target.closest('[data-v-prev]')) { go(-1); stopPlay(); }
      else if (e.target.closest('[data-v-next]')) { go(1); stopPlay(); }
      else if (e.target.closest('[data-v-play]')) { if (playing) stopPlay(); else startPlay(); }
      else if (e.target.closest('[data-v-share]')) {
        var p = vList[vIndex];
        var link = window.location.origin + window.location.pathname + '?event=' + encodeURIComponent(slug) + '#photo-' + p.id;
        if (window.LACMSPhotoShare) {
          // The photo itself, with a small LACMS tag, to Instagram, WhatsApp, Messages... (js/photo-share.js)
          stopPlay();
          window.LACMSPhotoShare.open({
            src: A.publicUrl(p.storage_path),
            link: link,
            title: event.name + ' - LACMS',
            text: p.caption ? p.caption + ' - ' + event.name : event.name + ' with LACMS',
            filename: 'lacms-' + slug + '-' + (vIndex + 1)
          });
        } else share(link, event.name + ' - LACMS');
      } else if (!swiped && (e.target === vb || e.target.hasAttribute('data-v-stage'))) closeViewer();
      swiped = false;
    });
    vb.querySelector('[data-v-capform]').addEventListener('submit', function (e) {
      e.preventDefault();
      var p = vList[vIndex];
      var val = vb.querySelector('[data-v-capinput]').value.trim() || null;
      supabaseClient.from('event_photos').update({ caption: val }).eq('id', p.id).then(function (res) {
        if (res.error) { toast(friendlyError(res.error), true); return; }
        p.caption = val;
        toast(val ? 'Caption saved.' : 'Caption removed.');
        renderGrid();
        show(vIndex);
      });
    });
    document.addEventListener('keydown', function (e) {
      if (!vb || vb.hidden) return;
      if (window.LACMSPhotoShare && window.LACMSPhotoShare.isOpen()) return; // the share window has the keys
      var typing = e.target && /INPUT|TEXTAREA/.test(e.target.tagName);
      if (e.key === 'Escape') {
        e.preventDefault();
        if (social && social.handleEscape()) return; // closes the comments first
        closeViewer();
        return;
      }
      if (e.key === 'Tab') { trap(e); return; }
      if (typing) return;
      if (e.target && e.target.closest && e.target.closest('[data-v-panel]') && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (social && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === 'l' || e.key === 'L') { e.preventDefault(); social.toggleLike(); return; }
        if (e.key === 'c' || e.key === 'C') { e.preventDefault(); social.toggle(); return; }
      }
      if (e.key === 'ArrowLeft') { go(-1); stopPlay(); }
      else if (e.key === 'ArrowRight') { go(1); stopPlay(); }
      else if (e.key === ' ' || e.key === 'k') { e.preventDefault(); if (playing) stopPlay(); else startPlay(); }
      else if (e.key === 'Home') show(0);
      else if (e.key === 'End') show(vList.length - 1);
    });

    // Swipe left / right on phones (vertical scrolling and pinch zoom still work).
    var stage = vb.querySelector('[data-v-stage]');
    var sx = null, sy = null, st = 0;
    stage.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse') return; sx = e.clientX; sy = e.clientY; st = Date.now(); });
    stage.addEventListener('pointerup', function (e) {
      if (sx === null) return;
      var dx = e.clientX - sx, dy = e.clientY - sy;
      sx = null;
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12) swiped = true;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3 && Date.now() - st < 800) { go(dx < 0 ? 1 : -1); stopPlay(); }
      else if (dy > 110 && Math.abs(dy) > Math.abs(dx) * 1.5) closeViewer(); // swipe down to close
    });
    stage.addEventListener('pointercancel', function () { sx = null; });

    // Double-click (mouse) or double-tap (touch) on the photo likes it, with a heart burst.
    var lastTap = 0, lastTapX = 0, lastTapY = 0, lastTouchLike = 0;
    var imgEl = vb.querySelector('[data-v-img]');
    imgEl.addEventListener('dblclick', function (e) {
      if (!social || Date.now() - lastTouchLike < 600) return;
      e.preventDefault();
      social.likeFromGesture(stage, e.clientX, e.clientY);
    });
    imgEl.addEventListener('pointerup', function (e) {
      if (!social || e.pointerType === 'mouse' || swiped) return;
      var now = Date.now();
      if (now - lastTap < 320 && Math.abs(e.clientX - lastTapX) < 40 && Math.abs(e.clientY - lastTapY) < 40) {
        lastTap = 0; lastTouchLike = now;
        social.likeFromGesture(stage, e.clientX, e.clientY);
      } else { lastTap = now; lastTapX = e.clientX; lastTapY = e.clientY; }
    });
  }

  function trap(e) {
    var f = Array.prototype.filter.call(vb.querySelectorAll('button, a[href], input, textarea, [tabindex]:not([tabindex="-1"])'), function (el) { return !el.disabled && el.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function openViewer(i, play) {
    vList = visiblePhotos().filter(function (p) { return p.is_active || manager; });
    if (!vList.length) return;
    if (!vb) buildViewer();
    lastFocus = document.activeElement;
    vb.hidden = false;
    document.documentElement.classList.add('ea-lock');
    requestAnimationFrame(function () { vb.classList.add('is-open'); });
    show(i);
    vb.querySelector('[data-v-close]').focus({ preventScroll: true });
    if (play) startPlay();
  }

  function closeViewer() {
    if (!vb || vb.hidden) return;
    stopPlay();
    if (social) social.close();
    vb.classList.remove('is-open');
    document.documentElement.classList.remove('ea-lock');
    setTimeout(function () { vb.hidden = true; }, 200);
    try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) { /* ignore */ }
    if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
    else {
      var p = vList[vIndex];
      var t = p && grid.querySelector('.ea-tile[data-id="' + p.id + '"] [data-ea-open]');
      if (t) t.focus();
    }
  }

  function go(d) { show(vIndex + d); }

  function show(i) {
    var n = vList.length;
    vIndex = ((i % n) + n) % n;
    var p = vList[vIndex];
    var img = vb.querySelector('[data-v-img]');
    var spin = vb.querySelector('[data-v-spin]');
    var token = ++loadToken;
    // The thumbnail is already loaded, so show it straight away, then swap in the full size.
    img.classList.add('is-soft');
    img.src = A.publicUrl(p.thumb_path);
    img.alt = altText(p, vIndex);
    spin.classList.add('is-on');
    var full = new Image();
    full.decoding = 'async';
    full.onload = function () {
      if (token !== loadToken) return;
      img.src = full.src;
      img.classList.remove('is-soft');
      spin.classList.remove('is-on');
    };
    full.onerror = function () { if (token === loadToken) spin.classList.remove('is-on'); };
    full.src = A.publicUrl(p.storage_path);
    // Warm up the neighbours so next / previous feel instant.
    [1, -1, 2].forEach(function (d) { var q = vList[(vIndex + d + n) % n]; if (q) { var x = new Image(); x.src = A.publicUrl(q.storage_path); } });

    vb.querySelector('[data-v-count]').textContent = (vIndex + 1) + ' / ' + n + (p.is_active ? '' : ' · hidden');
    if (social) social.setPhoto(evPhoto(p));
    var cap = vb.querySelector('[data-v-cap]');
    cap.textContent = p.caption || '';
    cap.hidden = !p.caption || manager;
    var form = vb.querySelector('[data-v-capform]');
    form.hidden = !manager;
    if (manager) vb.querySelector('[data-v-capinput]').value = p.caption || '';
    var dl = vb.querySelector('[data-v-download]');
    var fname = (event.slug + '-' + (vIndex + 1) + '.jpg');
    dl.href = A.publicUrl(p.storage_path, { download: fname });
    dl.setAttribute('download', fname);
    vb.querySelector('[data-v-prev]').hidden = n < 2;
    vb.querySelector('[data-v-next]').hidden = n < 2;
    vb.querySelector('[data-v-play]').hidden = n < 2;
    try { history.replaceState(null, '', window.location.pathname + window.location.search + '#photo-' + p.id); } catch (e) { /* ignore */ }
    if (playing) restartBar();
  }

  function restartBar() {
    var b = vb.querySelector('[data-v-bar]');
    b.style.transition = 'none'; b.style.width = '0%';
    void b.offsetWidth;
    b.style.transition = 'width 3000ms linear'; b.style.width = '100%';
  }
  function startPlay() {
    if (vList.length < 2) return;
    if (social && social.isOpen()) social.close(); // the slideshow gets the whole screen
    playing = true;
    var btn = vb.querySelector('[data-v-play]');
    btn.innerHTML = I.pause; btn.setAttribute('aria-label', 'Pause slideshow');
    vb.classList.add('is-playing');
    restartBar();
    clearInterval(playTimer);
    playTimer = setInterval(function () { if (!document.hidden && !(social && social.isBusy())) go(1); }, 3000);
  }
  function stopPlay() {
    if (!playing) return;
    playing = false;
    clearInterval(playTimer);
    var btn = vb.querySelector('[data-v-play]');
    btn.innerHTML = I.play; btn.setAttribute('aria-label', 'Play slideshow');
    vb.classList.remove('is-playing');
    var b = vb.querySelector('[data-v-bar]'); b.style.transition = 'none'; b.style.width = '0%';
  }

  function openFromHash() {
    var m = /^#photo-([0-9a-f-]{36})$/.exec(window.location.hash);
    if (!m) return;
    var list = visiblePhotos().filter(function (p) { return p.is_active || manager; });
    for (var i = 0; i < list.length; i++) if (list[i].id === m[1]) { openViewer(i); return; }
  }

  // ---- More albums ---------------------------------------------------------------------------
  function loadMore() {
    if (!moreEl || !A.listAlbums) return;
    A.listAlbums().then(function (items) {
      items = items.filter(function (x) { return x.slug !== slug; }).slice(0, 6);
      if (!items.length) return;
      moreGrid.innerHTML = A.albumCardsHtml(items);
      moreEl.hidden = false;
    });
  }

  load();
})();
