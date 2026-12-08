// Event photo albums (migration 146).
//
// Two jobs:
//  1. window.LACMSAlbums - small shared helpers used here and by the album page
//     (js/event-album-page.js): public URLs for the event-photos bucket, "can this
//     person manage albums?", and turning a camera photo into a web-sized JPEG plus
//     a thumbnail in the browser before it is uploaded.
//  2. On the Events page, every event that has photos gets a preview on its card: the
//     photos crossfade every 3 seconds, and clicking it opens event-album.html for that
//     event. Committee members (Events or Gallery section in Hub Access) also get an
//     "Add photos" button on every event.
//
// The preview pauses while it is off screen, while the tab is in the background and
// while it is hovered or focused, and each card is staggered so they don't all change
// at once. If migration 146 hasn't been run, the page simply shows no previews.
(function () {
  'use strict';

  var BUCKET = 'event-photos';
  var ROTATE_MS = 3000;
  var hasClient = typeof supabaseIsConfigured !== 'undefined' && supabaseIsConfigured && typeof supabaseClient !== 'undefined' && !!supabaseClient;
  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function esc(str) {
    return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function publicUrl(path, opts) {
    if (!hasClient || !path) return '';
    return supabaseClient.storage.from(BUCKET).getPublicUrl(path, opts || undefined).data.publicUrl;
  }

  // ---- Who can manage albums (same rule as the database: Events or Gallery section) ----
  var managePromise = null;
  function canManage() {
    if (managePromise) return managePromise;
    if (!hasClient) return (managePromise = Promise.resolve(false));
    managePromise = Promise.resolve(supabaseClient.auth.getSession()).then(function (r) {
      if (!(r && r.data && r.data.session)) return false;
      return Promise.resolve(supabaseClient.rpc('get_my_hub_access')).then(function (res) {
        if (!res || res.error || !res.data) return false;
        return res.data.some(function (x) { return (x.feature === 'dash_events' || x.feature === 'dash_gallery') && x.allowed; });
      });
    }).catch(function () { return false; });
    return managePromise;
  }

  // ---- Preparing photos for upload --------------------------------------------------
  // Decodes the file the right way up (phones store rotation as EXIF), then draws it
  // into a canvas at the size we want. Re-encoding as JPEG also drops EXIF, so GPS
  // location and camera details never reach the website.
  function decodeImage(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return decodeWithImg(file); });
    }
    return decodeWithImg(file);
  }
  function decodeWithImg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve(img); setTimeout(function () { URL.revokeObjectURL(url); }, 0); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
      img.src = url;
    });
  }
  function sourceSize(src) {
    return { w: src.naturalWidth || src.width, h: src.naturalHeight || src.height };
  }
  // Halves the image step by step before the final resize, which keeps big phone
  // photos sharp instead of shimmery when they're shrunk a lot.
  function drawScaled(src, maxEdge) {
    var s = sourceSize(src);
    var scale = Math.min(1, maxEdge / Math.max(s.w, s.h));
    var tw = Math.max(1, Math.round(s.w * scale)), th = Math.max(1, Math.round(s.h * scale));
    var cur = src, cw = s.w, ch = s.h;
    while (cw / 2 >= tw * 1.05 && ch / 2 >= th * 1.05) {
      var half = document.createElement('canvas');
      half.width = Math.round(cw / 2); half.height = Math.round(ch / 2);
      var hctx = half.getContext('2d');
      hctx.imageSmoothingEnabled = true; hctx.imageSmoothingQuality = 'high';
      hctx.drawImage(cur, 0, 0, half.width, half.height);
      cur = half; cw = half.width; ch = half.height;
    }
    var out = document.createElement('canvas');
    out.width = tw; out.height = th;
    var ctx = out.getContext('2d');
    ctx.fillStyle = '#ffffff'; // transparent PNGs get a white background rather than black
    ctx.fillRect(0, 0, tw, th);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cur, 0, 0, tw, th);
    return out;
  }
  function toJpeg(canvas, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (b) { if (b) resolve(b); else reject(new Error('encode')); }, 'image/jpeg', quality);
    });
  }
  // -> { full: Blob, thumb: Blob, width, height }
  function preparePhoto(file) {
    return decodeImage(file).then(function (src) {
      var full = drawScaled(src, 2560);
      var thumb = drawScaled(full, 800);
      if (src.close) { try { src.close(); } catch (e) { /* ignore */ } }
      return Promise.all([toJpeg(full, 0.86), toJpeg(thumb, 0.8)]).then(function (blobs) {
        var out = { full: blobs[0], thumb: blobs[1], width: full.width, height: full.height };
        full.width = full.height = thumb.width = thumb.height = 0; // free the memory straight away on phones
        return out;
      });
    });
  }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16); crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map.call(b, function (x) { return (x + 0x100).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  var ICON = {
    camera: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8a2 2 0 0 1 2-2h2.2l1.4-2h6.8l1.4 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.6"/></svg>',
    arrow: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>',
    plus: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>'
  };

  window.LACMSAlbums = {
    BUCKET: BUCKET,
    ICON: ICON,
    esc: esc,
    hasClient: hasClient,
    reduceMotion: reduceMotion,
    publicUrl: publicUrl,
    canManage: canManage,
    preparePhoto: preparePhoto,
    uuid: uuid,
    albumUrl: function (slug) { return 'event-album.html?event=' + encodeURIComponent(slug); },
    previews: {} // slug -> { count, photos: [{ thumb, w, h }] }, filled on the Events page
  };

  // ---- Album cards (the Gallery's "Event albums" and the album page's "More event albums") ----
  // -> Promise of [{ slug, name, dateText, startsOn, count, thumb }] for every showing event
  //    with photos, newest event first.
  function listAlbums() {
    if (!hasClient) return Promise.resolve([]);
    return Promise.all([
      Promise.resolve(supabaseClient.rpc('get_event_album_previews', { p_per_event: 1 })),
      Promise.resolve(supabaseClient.from('site_events').select('slug, name, date_text, starts_on').eq('is_active', true))
    ]).then(function (r) {
      if (r[0].error || r[1].error) return [];
      var bySlug = {};
      (r[1].data || []).forEach(function (e) { bySlug[e.slug] = e; });
      return (r[0].data || []).filter(function (x) { return bySlug[x.event_slug] && x.photos && x.photos.length; }).map(function (x) {
        var e = bySlug[x.event_slug];
        return { slug: x.event_slug, name: e.name, dateText: e.date_text || '', startsOn: e.starts_on || '', count: x.photo_count, thumb: x.photos[0].thumb };
      }).sort(function (a, b) { return String(b.startsOn).localeCompare(String(a.startsOn)); });
    }, function () { return []; });
  }
  function albumCardsHtml(items) {
    return items.map(function (x) {
      return '<a class="ea-more-card" href="' + esc(window.LACMSAlbums.albumUrl(x.slug)) + '">' +
        '<span class="ea-more-img"><img src="' + esc(publicUrl(x.thumb)) + '" alt="" loading="lazy" decoding="async"></span>' +
        '<span class="ea-more-body"><strong>' + esc(x.name) + '</strong><span>' + esc((x.dateText ? x.dateText + ' \u00b7 ' : '') + (x.count === 1 ? '1 photo' : x.count + ' photos')) + '</span></span></a>';
    }).join('');
  }
  window.LACMSAlbums.listAlbums = listAlbums;
  window.LACMSAlbums.albumCardsHtml = albumCardsHtml;

  var galleryAlbums = document.querySelector('[data-ea-gallery-albums]');
  if (galleryAlbums) {
    listAlbums().then(function (items) {
      if (!items.length) return;
      galleryAlbums.querySelector('[data-ea-gallery-albums-grid]').innerHTML = albumCardsHtml(items);
      galleryAlbums.hidden = false;
    });
  }

  // ======================================================================================
  // Events page: rotating previews on the event cards.
  // ======================================================================================
  var list = document.querySelector('[data-events-from-db]');
  if (!list || !hasClient) return;

  var previews = null;   // slug -> summary, once loaded
  var manager = false;
  var cards = [];        // live rotators

  // One shared observer: rotators only run while their card is on screen.
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      var r = en.target.__eaRotator;
      if (r) { r.visible = en.isIntersecting; r.sync(); }
    });
  }, { rootMargin: '80px 0px' }) : null;

  document.addEventListener('visibilitychange', function () { cards.forEach(function (r) { r.sync(); }); });

  function Rotator(el, urls, offset) {
    var self = this;
    var imgs = el.querySelectorAll('.ea-card-img');
    var dots = el.querySelectorAll('.ea-card-dot');
    var front = 0, index = 0, timer = null, busy = false;
    this.visible = !io; // without IntersectionObserver, just run
    this.hovered = false;
    this.alive = true;

    function setDot(i) {
      for (var d = 0; d < dots.length; d++) dots[d].classList.toggle('is-on', d === i);
    }
    function step() {
      timer = null;
      if (!self.alive || urls.length < 2) return;
      if (busy) { schedule(); return; }
      busy = true;
      var next = (index + 1) % urls.length;
      var back = imgs[1 - front];
      var pre = new Image();
      pre.decoding = 'async';
      var done = function (ok) {
        busy = false;
        if (!self.alive) return;
        // Hovered (or scrolled away) while the next photo was loading: hold this one.
        if (ok && !self.running()) return;
        if (ok) {
          back.src = pre.src;
          // restart the slow zoom on the incoming photo
          back.classList.remove('is-on'); void back.offsetWidth;
          back.classList.add('is-on');
          imgs[front].classList.remove('is-on');
          front = 1 - front;
          index = next;
          setDot(index);
        } else {
          urls.splice(next, 1); // a photo that won't load just drops out of the rotation
          if (index >= urls.length) index = 0;
        }
        schedule();
      };
      pre.onload = function () { (pre.decode ? pre.decode().catch(function () {}) : Promise.resolve()).then(function () { done(true); }); };
      pre.onerror = function () { done(false); };
      pre.src = urls[next];
    }
    function schedule(delay) {
      if (timer || !self.alive) return;
      if (!self.running()) return;
      timer = setTimeout(step, delay == null ? ROTATE_MS : delay);
    }
    this.running = function () { return self.visible && !self.hovered && !document.hidden && urls.length > 1; };
    this.sync = function () {
      if (self.running()) schedule(ROTATE_MS + (offset || 0));
      else if (timer) { clearTimeout(timer); timer = null; }
      offset = 0; // only the first run is staggered
    };
    this.destroy = function () {
      self.alive = false;
      if (timer) clearTimeout(timer);
      if (io) io.unobserve(el);
    };
    el.addEventListener('mouseenter', function () { self.hovered = true; self.sync(); });
    el.addEventListener('mouseleave', function () { self.hovered = false; self.sync(); });
    el.addEventListener('focusin', function () { self.hovered = true; self.sync(); });
    el.addEventListener('focusout', function () { self.hovered = false; self.sync(); });
    el.__eaRotator = this;
    if (io) io.observe(el);
    this.sync();
  }

  function cardHtml(slug, name, summary) {
    var photos = summary.photos.slice(0, 6);
    var first = photos[0];
    var count = summary.count;
    var label = count === 1 ? '1 photo' : count + ' photos';
    var dots = photos.length > 1
      ? '<span class="ea-card-dots" aria-hidden="true">' + photos.map(function (_, i) { return '<span class="ea-card-dot' + (i === 0 ? ' is-on' : '') + '"></span>'; }).join('') + '</span>'
      : '';
    return '<a class="ea-card" href="' + esc(window.LACMSAlbums.albumUrl(slug)) + '" aria-label="' + esc('Open the photo album for ' + name + ' (' + label + ')') + '" data-ea-card>' +
      '<span class="ea-card-frame">' +
        '<img class="ea-card-img is-on" src="' + esc(publicUrl(first.thumb)) + '" alt="" decoding="async" loading="lazy" width="' + (first.w || 800) + '" height="' + (first.h || 600) + '">' +
        '<img class="ea-card-img" alt="" decoding="async">' +
        '<span class="ea-card-shade" aria-hidden="true"></span>' +
      '</span>' +
      '<span class="ea-card-badge">' + ICON.camera + '<span>' + count + '<span class="ea-badge-word">' + (count === 1 ? ' photo' : ' photos') + '</span></span></span>' +
      dots +
      '<span class="ea-card-cta" aria-hidden="true">View album ' + ICON.arrow + '</span>' +
    '</a>';
  }

  function eventName(row) {
    var t = row.querySelector('.event-row-title');
    return t ? t.textContent.trim() : 'this event';
  }

  function decorate() {
    if (!previews) return;
    cards.forEach(function (r) { r.destroy(); });
    cards = [];
    var i = 0;
    // Every row shares the album layout as soon as one event has photos (or the
    // committee is signed in, who get an "Add photos" tile on every event), so
    // the whole list stays aligned.
    var any = manager || Object.keys(previews).some(function (k) { var p = previews[k]; return p && p.count && p.photos.length && list.querySelector('#' + CSS.escape(k)); });
    list.classList.toggle('ea-list', any);
    list.querySelectorAll('.event-row').forEach(function (row) {
      var slug = row.id;
      if (!slug) return;
      // Clean up anything from a previous pass (the list re-renders after edits).
      row.querySelectorAll('[data-ea-card], [data-ea-add]').forEach(function (n) { n.remove(); });
      row.classList.remove('ea-has-album', 'ea-has-media');
      var summary = previews[slug];
      var content = row.children[1];
      if (!content) return;
      var hasPhotos = !!(summary && summary.count && summary.photos.length);
      if (hasPhotos) {
        content.insertAdjacentHTML('afterend', cardHtml(slug, eventName(row), summary));
        row.classList.add('ea-has-album', 'ea-has-media');
        var card = row.querySelector('[data-ea-card]');
        var urls = summary.photos.slice(0, 6).map(function (p) { return publicUrl(p.thumb); });
        // the row opens/closes its details when clicked; the album link shouldn't do that
        card.addEventListener('click', function (e) { e.stopPropagation(); });
        cards.push(new Rotator(card, urls, (i * 650) % ROTATE_MS));
        i++;
      }
      if (manager) {
        // Committee: a "Manage" pill on the photo, or an "Add photos" tile where the photo would go.
        var add = document.createElement('a');
        add.href = window.LACMSAlbums.albumUrl(slug) + '#add';
        add.setAttribute('data-ea-add', '');
        if (hasPhotos) {
          add.className = 'ea-manage-pill';
          add.setAttribute('aria-label', 'Manage the photos for ' + eventName(row));
          add.innerHTML = ICON.camera + '<span>Manage</span>';
        } else {
          add.className = 'ea-add-tile';
          add.setAttribute('aria-label', 'Add photos to ' + eventName(row));
          add.innerHTML = '<span class="ea-add-tile-icon">' + ICON.plus + '</span><span>Add photos</span>';
          row.classList.add('ea-has-media');
        }
        add.addEventListener('click', function (e) { e.stopPropagation(); });
        content.insertAdjacentElement('afterend', add);
      }
    });
  }


  function load() {
    return Promise.resolve(supabaseClient.rpc('get_event_album_previews', { p_per_event: 6 })).then(function (res) {
      if (res.error) {
        // Not migrated yet (or offline): the page works exactly as before.
        if (!/function|schema cache/i.test(res.error.message || '')) console.warn('Event albums: couldn\'t load previews:', res.error.message);
        return {};
      }
      var out = {};
      (res.data || []).forEach(function (r) {
        var photos = Array.isArray(r.photos) ? r.photos.filter(function (p) { return p && p.thumb; }) : [];
        out[r.event_slug] = { count: r.photo_count || photos.length, photos: photos };
      });
      return out;
    }, function () { return {}; });
  }

  Promise.all([load(), canManage()]).then(function (res) {
    previews = res[0];
    window.LACMSAlbums.previews = previews;
    manager = res[1];
    decorate();
    document.dispatchEvent(new CustomEvent('lacms:albums-ready'));
  });
  // members.js swaps in the live list (and re-renders it after edits): decorate the new rows.
  document.addEventListener('lacms:events-list-rendered', decorate);
  // An edit in the calendar can change which events are showing; refresh the counts too.
  document.addEventListener('lacms:events-changed', function () {
    load().then(function (p) { previews = p; window.LACMSAlbums.previews = p; decorate(); });
  });
})();
