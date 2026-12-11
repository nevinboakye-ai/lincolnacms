// Instagram posts and stories on an event (migration 150).
//
// window.LACMSEventIG - shared by the event page (event-album.html) and the event article (event-story.html):
//   load(event)            -> Promise of the items attached to the event, in phase and display order
//   phaseOf(iso, event)    -> 'promo' | 'day' | 'recap' from a date and the event's dates
//   openStories(list, i)   -> full-screen story viewer
//   openPost(item, list)   -> post viewer (carousel, caption, likes, link to Instagram and the News page)
//   cardHtml(item)         -> a compact card for one item (used inside articles)
//   mountSection(el, ctx)  -> the "From Instagram" section on the event page
//
// Everyone sees the posts and stories the committee attached, grouped into the build-up, the day and afterwards,
// with a filter at the top. Stories play like Instagram (progress bars, tap or arrow keys to move, hold or space to
// pause, swipe down or Esc to close, sound on/off); posts open in a viewer with the carousel and caption.
//
// The committee (Events, Gallery or News in Hub Access) also gets "Attach from Instagram" and a manage mode:
// move items between phases, write a short note, hide, remove and reorder. The picker itself lives in
// js/event-instagram-admin.js and is only loaded for them. The database decides who can do what.
(function () {
  'use strict';

  var hasClient = typeof supabaseIsConfigured !== 'undefined' && supabaseIsConfigured && typeof supabaseClient !== 'undefined' && !!supabaseClient;
  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var EVENT_BUCKET = 'event-photos';
  var NEWS_BUCKET = 'news-media';
  var HANDLE = 'lincolnacms';
  var CREST = 'Media/ACMS%20Branding/logo.png';
  var STORY_IMAGE_MS = 5500;
  var TZ = 'Europe/London';

  var PHASES = [
    { key: 'promo', label: 'The build-up', short: 'Build-up', blurb: 'Promo, announcements and the countdown.' },
    { key: 'day', label: 'On the day', short: 'On the day', blurb: 'Stories and posts from the event itself.' },
    { key: 'recap', label: 'Afterwards', short: 'After', blurb: 'Recaps, winners and thank-yous.' }
  ];
  var PHASE_BY_KEY = {};
  PHASES.forEach(function (p) { PHASE_BY_KEY[p.key] = p; });

  // ---- Helpers ------------------------------------------------------------------------------------------------
  function esc(str) {
    return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function $(sel, el) { return (el || document).querySelector(sel); }
  function $$(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }
  function url(bucket, path) {
    if (!hasClient || !path) return '';
    return supabaseClient.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  }
  function safeHttpUrl(u) {
    try {
      var x = new URL(String(u || ''), window.location.href);
      return (x.protocol === 'https:' || x.protocol === 'http:') ? x.href : '';
    } catch (e) { return ''; }
  }
  function nf(n) { return Number(n || 0).toLocaleString('en-GB'); }
  function londonDay(iso) {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); }
    catch (e) { return String(iso || '').slice(0, 10); }
  }
  function niceDate(iso, withTime) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var opts = { timeZone: TZ, day: 'numeric', month: 'short' };
    if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
    if (withTime) { opts.hour = 'numeric'; opts.minute = '2-digit'; }
    try { return new Intl.DateTimeFormat('en-GB', opts).format(d); } catch (e) { return d.toDateString(); }
  }
  // "2 days before", "On the day", "3 days after": how a date sits against the event.
  function relDay(iso, ev) {
    if (!ev || !ev.starts_on) return niceDate(iso);
    var day = londonDay(iso);
    var end = ev.ends_on || ev.starts_on;
    var ms = 864e5;
    if (day < ev.starts_on) {
      var n = Math.round((Date.parse(ev.starts_on) - Date.parse(day)) / ms);
      return n === 1 ? 'The day before' : n + ' days before';
    }
    if (day > end) {
      var m = Math.round((Date.parse(day) - Date.parse(end)) / ms);
      return m === 1 ? 'The day after' : m + ' days after';
    }
    return 'On the day';
  }
  function phaseOf(iso, ev) {
    if (!iso || !ev || !ev.starts_on) return 'day';
    var day = londonDay(iso);
    if (day < ev.starts_on) return 'promo';
    if (day > (ev.ends_on || ev.starts_on)) return 'recap';
    return 'day';
  }
  // Caption text -> safe HTML: links, @mentions (to Instagram) and #hashtags (to the News feed).
  function richText(text) {
    var out = '';
    var re = /(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])|(^|[^\w&])#([\p{L}\p{N}_]{1,60})|(^|[^\w.])@([A-Za-z0-9._]{1,30})/gu;
    var last = 0, m;
    var src = String(text || '');
    while ((m = re.exec(src))) {
      out += esc(src.slice(last, m.index));
      if (m[1]) {
        var u = safeHttpUrl(m[1]);
        out += u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener nofollow">' + esc(m[1]) + '</a>' : esc(m[1]);
      } else if (m[3]) {
        out += esc(m[2]) + '<a href="news.html?tag=' + encodeURIComponent(m[3].toLowerCase()) + '" class="eig-tag">#' + esc(m[3]) + '</a>';
      } else if (m[5]) {
        var handle = m[5].replace(/\.+$/, '');
        out += esc(m[4]) + '<a href="https://www.instagram.com/' + encodeURIComponent(handle) + '/" target="_blank" rel="noopener nofollow" class="eig-mention">@' + esc(handle) + '</a>' + esc(m[5].slice(handle.length));
      }
      last = re.lastIndex;
    }
    return out + esc(src.slice(last));
  }
  function toast(message, isError) {
    $$('.eig-toast').forEach(function (t) { t.remove(); });
    var t = document.createElement('div');
    t.className = 'eig-toast' + (isError ? ' is-error' : '');
    t.setAttribute('role', isError ? 'alert' : 'status');
    t.textContent = message;
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('is-in'); });
    setTimeout(function () { t.classList.remove('is-in'); setTimeout(function () { t.remove(); }, 300); }, isError ? 7000 : 3200);
  }
  function friendlyError(err) {
    var m = (err && err.message) || String(err || '');
    if (/row-level security|permission|not allowed|42501|Unauthorized|403|Only the committee/i.test(m)) return 'You don\'t have permission to change this.';
    if (/event_ig_items|event_articles|schema cache|function .* does not exist/i.test(m)) return 'The database needs updating first: run migration 150 in Supabase (README-members-setup.md, section 195).';
    if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Couldn\'t reach the server. Check your connection and try again.';
    return m || 'Something went wrong.';
  }

  var SVG = function (paths, sw) { return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 1.9) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>'; };
  var I = {
    ig: SVG('<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.5" cy="6.5" r="0.9" fill="currentColor" stroke="none"/>'),
    close: SVG('<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>', 2.2),
    prev: SVG('<polyline points="15 18 9 12 15 6"/>', 2.2),
    next: SVG('<polyline points="9 18 15 12 9 6"/>', 2.2),
    pause: SVG('<line x1="8" y1="5" x2="8" y2="19"/><line x1="16" y1="5" x2="16" y2="19"/>', 2.4),
    play: SVG('<polygon points="7 4 20 12 7 20 7 4" fill="currentColor"/>'),
    soundOn: SVG('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>'),
    soundOff: SVG('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/>'),
    heart: SVG('<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>'),
    comment: SVG('<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.6A8.4 8.4 0 1 1 21 11.5z"/>'),
    carousel: SVG('<rect x="7" y="7" width="14" height="14" rx="2"/><path d="M3 17V5a2 2 0 0 1 2-2h12"/>', 2),
    reel: SVG('<rect x="3" y="3" width="18" height="18" rx="4"/><line x1="3" y1="8" x2="21" y2="8"/><line x1="8" y1="3" x2="11" y2="8"/><line x1="14" y1="3" x2="17" y2="8"/><polygon points="10 11.5 15 14.5 10 17.5" fill="currentColor"/>', 1.7),
    external: SVG('<path d="M14 4h6v6"/><line x1="20" y1="4" x2="11" y2="13"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>'),
    news: SVG('<path d="M4 4h16v16H4z"/><line x1="8" y1="9" x2="16" y2="9"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="12" y2="17"/>'),
    plus: SVG('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>', 2.2),
    edit: SVG('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
    up: SVG('<polyline points="15 18 9 12 15 6"/>', 2.2),
    down: SVG('<polyline points="9 18 15 12 9 6"/>', 2.2),
    eye: SVG('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'),
    eyeoff: SVG('<path d="M17.9 17.9A10 10 0 0 1 12 20C5 20 1 12 1 12a18 18 0 0 1 5.1-5.9"/><path d="M9.9 4.2A9 9 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.2 3.2"/><line x1="1" y1="1" x2="23" y2="23"/>'),
    trash: SVG('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>'),
    note: SVG('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
    check: SVG('<polyline points="20 6 9 17 4 12"/>', 2.6)
  };

  // ---- Data ---------------------------------------------------------------------------------------------------
  function sortMedia(list) {
    return (list || []).slice().sort(function (a, b) { return (a.display_order - b.display_order) || (a.created_at < b.created_at ? -1 : 1); });
  }
  // One shape for both kinds, so the views don't need to care where an item came from.
  function normalise(row, ev) {
    var it = { id: row.id, row: row, kind: row.kind, phase: row.phase || 'day', note: row.note || '', active: row.is_active !== false, order: row.display_order || 0 };
    if (row.kind === 'post') {
      var p = row.news_posts;
      if (!p) return null; // hidden or deleted on the News page
      var media = sortMedia(p.news_media).map(function (m) {
        return { kind: m.kind, src: url(NEWS_BUCKET, m.storage_path), thumb: url(NEWS_BUCKET, m.thumb_path), w: m.width, h: m.height, alt: m.alt_text || '' };
      });
      if (!media.length && p.image_url && safeHttpUrl(p.image_url)) media = [{ kind: 'image', src: safeHttpUrl(p.image_url), thumb: safeHttpUrl(p.image_url), w: 1080, h: 1350, alt: '' }];
      it.post = p;
      it.media = media;
      it.at = p.published_at;
      it.caption = p.body || '';
      it.title = p.title || '';
      it.aspect = p.aspect || '4:5';
      it.likes = (p.like_count || 0) + (p.ig_like_count || 0);
      it.hideLikes = !!p.hide_like_count;
      it.comments = p.comment_count || 0;
      it.igUrl = safeHttpUrl(p.instagram_url);
      it.reel = p.post_type === 'reel';
      it.thumb = media[0] ? media[0].thumb : '';
      it.text = p.post_type === 'text' || !media.length;
    } else {
      it.media = [{ kind: row.media_kind, src: url(EVENT_BUCKET, row.storage_path), thumb: url(EVENT_BUCKET, row.thumb_path), w: row.width, h: row.height, duration: row.duration_s }];
      it.at = row.posted_at;
      it.thumb = it.media[0].thumb;
      it.link = safeHttpUrl(row.link_url);
      it.video = row.media_kind === 'video';
    }
    it.rel = relDay(it.at, ev);
    return it;
  }

  function load(ev) {
    if (!hasClient || !ev || !ev.id) return Promise.resolve({ items: [], error: null });
    return Promise.resolve(supabaseClient.from('event_ig_items').select('*, news_posts(*, news_media(*))').eq('event_id', ev.id)
      .order('display_order', { ascending: true }).order('created_at', { ascending: true })).then(function (res) {
      if (res.error) return { items: [], error: res.error };
      var items = (res.data || []).map(function (r) { return normalise(r, ev); }).filter(Boolean);
      return { items: sortItems(items), error: null };
    }, function (err) { return { items: [], error: err }; });
  }
  function phaseIndex(k) { return k === 'promo' ? 0 : k === 'day' ? 1 : 2; }
  function sortItems(items) {
    return items.sort(function (a, b) {
      return (phaseIndex(a.phase) - phaseIndex(b.phase)) || (a.order - b.order) || (new Date(a.at) - new Date(b.at));
    });
  }

  // Who can manage: Events / Gallery / News in Hub Access (the same rule as the database, which has the final say).
  var managePromise = null;
  function canManage() {
    if (managePromise) return managePromise;
    if (!hasClient) return (managePromise = Promise.resolve(false));
    managePromise = Promise.resolve(supabaseClient.auth.getSession()).then(function (r) {
      if (!(r && r.data && r.data.session)) return false;
      return Promise.resolve(supabaseClient.rpc('event_content_can_manage')).then(function (res) {
        if (res && !res.error) return res.data === true;
        // Migration 150 not run yet: fall back to the album rule so the committee sees the set-up note.
        return Promise.resolve(supabaseClient.rpc('get_my_hub_access')).then(function (h) {
          return !!(h && h.data && h.data.some(function (x) { return /^(dash_events|dash_gallery|dash_news)$/.test(x.feature) && x.allowed; }));
        });
      });
    }).catch(function () { return false; });
    return managePromise;
  }

  // ---- Story viewer -------------------------------------------------------------------------------------------
  var SV = { list: [], i: 0, el: null, timer: 0, start: 0, elapsed: 0, duration: STORY_IMAGE_MS, paused: false, waiting: false, lastFocus: null, ev: null };
  var soundOn = false;

  function buildStory() {
    var d = document.createElement('dialog');
    d.className = 'eig-story';
    d.setAttribute('aria-label', 'Instagram stories');
    d.innerHTML = '<div class="eig-story-body" data-sv-body></div>';
    document.body.appendChild(d);
    d.addEventListener('cancel', function (e) { e.preventDefault(); closeStories(); });
    d.addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest('[data-sv-close]')) { closeStories(); return; }
      if (t.closest('[data-sv-pause]')) { togglePause(); return; }
      if (t.closest('[data-sv-sound]')) { toggleSound(); return; }
      if (t.closest('a')) return;
      var step = t.closest('[data-sv-step]');
      if (step) { if (!SV.held) stepStory(+step.getAttribute('data-sv-step')); SV.held = false; return; }
      if (t === d) closeStories();
    });
    d.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); stepStory(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); stepStory(-1); }
      else if (e.key === ' ' || e.key === 'k') { e.preventDefault(); togglePause(); }
      else if (e.key === 'm') toggleSound();
    });
    // Hold to pause, swipe down to close (phones).
    var sx = 0, sy = 0, holdT = 0, down = false;
    d.addEventListener('pointerdown', function (e) {
      if (!e.target.closest('[data-sv-step]')) return;
      down = true; sx = e.clientX; sy = e.clientY; SV.held = false;
      clearTimeout(holdT);
      holdT = setTimeout(function () { if (down) { SV.held = true; pauseStory(true); } }, 220);
    });
    function up(e) {
      if (!down) return;
      down = false;
      clearTimeout(holdT);
      var dy = e.clientY - sy, dx = e.clientX - sx;
      if (SV.held) { pauseStory(false); }
      if (dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.4) { SV.held = true; closeStories(); }
      else if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) { SV.held = true; stepStory(dx < 0 ? 1 : -1); }
    }
    d.addEventListener('pointerup', up);
    d.addEventListener('pointercancel', function () { down = false; clearTimeout(holdT); if (SV.held) pauseStory(false); });
    document.addEventListener('visibilitychange', function () { if (SV.el && SV.el.open) pauseStory(document.hidden); });
    return d;
  }

  function openStories(list, i, ev) {
    list = (list || []).filter(function (x) { return x.kind === 'story'; });
    if (!list.length) return;
    if (!SV.el) SV.el = buildStory();
    SV.list = list;
    SV.ev = ev || null;
    SV.i = Math.max(0, Math.min(list.length - 1, i || 0));
    SV.paused = false;
    SV.lastFocus = document.activeElement;
    document.documentElement.classList.add('eig-lock');
    if (!SV.el.open) SV.el.showModal();
    SV.el.classList.remove('is-in'); void SV.el.offsetWidth; SV.el.classList.add('is-in');
    renderStory();
  }
  function closeStories() {
    if (!SV.el || !SV.el.open) return;
    stopTimer();
    var v = $('video', SV.el);
    if (v) { try { v.pause(); } catch (e) { /* ignore */ } }
    SV.el.classList.remove('is-in');
    setTimeout(function () {
      if (!SV.el.open) return;
      SV.el.close();
      $('[data-sv-body]', SV.el).innerHTML = '';
      document.documentElement.classList.remove('eig-lock');
      if (SV.lastFocus && document.body.contains(SV.lastFocus)) SV.lastFocus.focus({ preventScroll: true });
    }, reduceMotion ? 0 : 180);
  }

  function renderStory() {
    stopTimer();
    var it = SV.list[SV.i];
    var m = it.media[0];
    var body = $('[data-sv-body]', SV.el);
    var ph = PHASE_BY_KEY[it.phase];
    var media = m.kind === 'video'
      ? '<video class="eig-story-media" playsinline preload="auto" src="' + esc(m.src) + '" poster="' + esc(m.thumb) + '"' + (soundOn ? '' : ' muted') + '></video>'
      : '<img class="eig-story-media" src="' + esc(m.src) + '" alt="' + esc(it.note || ('Instagram story ' + (SV.i + 1) + ' of ' + SV.list.length)) + '" decoding="async">';
    body.innerHTML =
      '<div class="eig-story-bg" style="background-image:url(\'' + esc(m.thumb).replace(/'/g, '%27') + '\')" aria-hidden="true"></div>' +
      '<div class="eig-story-frame">' +
        media +
        '<span class="eig-story-spin" data-sv-spin aria-hidden="true"></span>' +
        '<div class="eig-story-top">' +
          '<div class="eig-story-bars" aria-hidden="true">' + SV.list.map(function (_, k) {
            return '<span class="eig-story-bar"><span class="eig-story-fill" style="transform:scaleX(' + (k < SV.i ? 1 : 0) + ')"></span></span>';
          }).join('') + '</div>' +
          '<div class="eig-story-head">' +
            '<img class="eig-story-avatar" src="' + CREST + '" alt="" width="32" height="32">' +
            '<span class="eig-story-who"><strong>' + HANDLE + '</strong><span>' + esc(niceDate(it.at, true)) + (ph ? ' · ' + esc(ph.short) : '') + '</span></span>' +
            (m.kind === 'video' ? '<button type="button" class="eig-story-ctl" data-sv-sound aria-label="' + (soundOn ? 'Turn sound off' : 'Turn sound on') + '">' + (soundOn ? I.soundOn : I.soundOff) + '</button>' : '') +
            '<button type="button" class="eig-story-ctl" data-sv-pause aria-label="Pause">' + I.pause + '</button>' +
            '<button type="button" class="eig-story-ctl" data-sv-close aria-label="Close stories">' + I.close + '</button>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="eig-story-tap eig-story-tap--prev" data-sv-step="-1" aria-label="Previous story"></button>' +
        '<button type="button" class="eig-story-tap eig-story-tap--next" data-sv-step="1" aria-label="Next story"></button>' +
        ((it.note || it.link) ? '<div class="eig-story-bottom">' +
          (it.note ? '<p class="eig-story-note">' + esc(it.note) + '</p>' : '') +
          (it.link ? '<a class="eig-story-link" href="' + esc(it.link) + '" target="_blank" rel="noopener">' + I.external + '<span>' + esc(hostOf(it.link)) + '</span></a>' : '') +
        '</div>' : '') +
      '</div>' +
      '<p class="visually-hidden" aria-live="polite">Story ' + (SV.i + 1) + ' of ' + SV.list.length + ', ' + esc(it.rel) + '</p>';
    SV.elapsed = 0;
    SV.waiting = true;
    var el = $('.eig-story-media', body);
    var spin = $('[data-sv-spin]', body);
    spin.classList.add('is-on');
    if (m.kind === 'video') {
      SV.duration = (m.duration && m.duration > 0 ? m.duration * 1000 : 15000);
      el.addEventListener('loadedmetadata', function () { if (el.duration && isFinite(el.duration)) SV.duration = el.duration * 1000; });
      el.addEventListener('playing', function () { spin.classList.remove('is-on'); if (SV.waiting) { SV.waiting = false; startTimer(); } });
      el.addEventListener('waiting', function () { spin.classList.add('is-on'); });
      el.addEventListener('ended', function () { stepStory(1); });
      el.addEventListener('error', function () { spin.classList.remove('is-on'); SV.waiting = false; SV.duration = STORY_IMAGE_MS; startTimer(); });
      var pr = el.play();
      if (pr && pr.catch) pr.catch(function () { el.muted = true; soundOn = false; el.play().catch(function () { spin.classList.remove('is-on'); SV.waiting = false; startTimer(); }); });
    } else {
      SV.duration = STORY_IMAGE_MS;
      var ready = function () { spin.classList.remove('is-on'); if (SV.waiting) { SV.waiting = false; startTimer(); } };
      if (el.complete && el.naturalWidth) ready();
      else { el.addEventListener('load', ready); el.addEventListener('error', ready); }
    }
    // Warm the next one up.
    var nx = SV.list[SV.i + 1];
    if (nx && nx.media[0].kind === 'image') { var pre = new Image(); pre.src = nx.media[0].src; }
    $('[data-sv-close]', body).focus({ preventScroll: true });
  }
  function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return 'Open link'; } }

  function fillNode() { return SV.el && $$('.eig-story-fill', SV.el)[SV.i]; }
  function startTimer() {
    stopTimer();
    if (SV.paused) return;
    SV.start = performance.now() - SV.elapsed;
    var tick = function (now) {
      SV.elapsed = now - SV.start;
      var f = fillNode();
      var p = Math.min(1, SV.elapsed / SV.duration);
      if (f) f.style.transform = 'scaleX(' + p + ')';
      if (p >= 1) {
        var v = SV.el && $('video', SV.el);
        if (!v || v.ended || v.error) { stepStory(1); return; }
      }
      SV.timer = requestAnimationFrame(tick);
    };
    SV.timer = requestAnimationFrame(tick);
  }
  function stopTimer() { if (SV.timer) cancelAnimationFrame(SV.timer); SV.timer = 0; }
  function pauseStory(on) {
    if (!SV.el || !SV.el.open) return;
    var v = $('video', SV.el);
    if (on) { stopTimer(); if (v) v.pause(); SV.el.classList.add('is-paused'); }
    else if (!SV.paused) { if (v) { var p = v.play(); if (p && p.catch) p.catch(function () {}); } if (!SV.waiting) startTimer(); SV.el.classList.remove('is-paused'); }
  }
  function togglePause() {
    SV.paused = !SV.paused;
    var b = $('[data-sv-pause]', SV.el);
    if (b) { b.innerHTML = SV.paused ? I.play : I.pause; b.setAttribute('aria-label', SV.paused ? 'Play' : 'Pause'); }
    if (SV.paused) pauseStory(true); else pauseStory(false);
  }
  function toggleSound() {
    soundOn = !soundOn;
    var v = $('video', SV.el);
    if (v) v.muted = !soundOn;
    var b = $('[data-sv-sound]', SV.el);
    if (b) { b.innerHTML = soundOn ? I.soundOn : I.soundOff; b.setAttribute('aria-label', soundOn ? 'Turn sound off' : 'Turn sound on'); }
  }
  function stepStory(dir) {
    var n = SV.i + dir;
    if (n < 0) { SV.elapsed = 0; renderStory(); return; }
    if (n >= SV.list.length) { closeStories(); return; }
    SV.i = n;
    SV.paused = false;
    SV.el.classList.remove('is-paused');
    renderStory();
  }

  // ---- Post viewer --------------------------------------------------------------------------------------------
  var PV = { el: null, list: [], i: 0, lastFocus: null };
  function aspectCss(a) { return { '1:1': '1 / 1', '4:5': '4 / 5', '1.91:1': '1.91 / 1', '9:16': '9 / 16' }[a] || '4 / 5'; }

  function buildPost() {
    var d = document.createElement('dialog');
    d.className = 'eig-post';
    d.setAttribute('aria-label', 'Instagram post');
    d.innerHTML = '<div class="eig-post-shell" data-pv-body></div>' +
      '<button type="button" class="eig-post-close" data-pv-close aria-label="Close">' + I.close + '</button>' +
      '<button type="button" class="eig-post-nav eig-post-nav--prev" data-pv-go="-1" aria-label="Previous post">' + I.prev + '</button>' +
      '<button type="button" class="eig-post-nav eig-post-nav--next" data-pv-go="1" aria-label="Next post">' + I.next + '</button>';
    document.body.appendChild(d);
    d.addEventListener('cancel', function (e) { e.preventDefault(); closePost(); });
    d.addEventListener('click', function (e) {
      if (e.target.closest('[data-pv-close]') || e.target === d) { closePost(); return; }
      var go = e.target.closest('[data-pv-go]');
      if (go) { showPost(PV.i + (+go.getAttribute('data-pv-go'))); return; }
      var sl = e.target.closest('[data-pv-slide]');
      if (sl) { slideBy(+sl.getAttribute('data-pv-slide')); }
    });
    d.addEventListener('keydown', function (e) {
      if (/INPUT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); if (!slideBy(1)) showPost(PV.i + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); if (!slideBy(-1)) showPost(PV.i - 1); }
    });
    return d;
  }
  function openPost(item, list) {
    if (!PV.el) PV.el = buildPost();
    PV.list = (list || [item]).filter(function (x) { return x.kind === 'post'; });
    PV.i = Math.max(0, PV.list.indexOf(item));
    PV.lastFocus = document.activeElement;
    document.documentElement.classList.add('eig-lock');
    if (!PV.el.open) PV.el.showModal();
    PV.el.classList.remove('is-in'); void PV.el.offsetWidth; PV.el.classList.add('is-in');
    showPost(PV.i);
  }
  function closePost() {
    if (!PV.el || !PV.el.open) return;
    $$('video', PV.el).forEach(function (v) { try { v.pause(); } catch (e) { /* ignore */ } });
    PV.el.classList.remove('is-in');
    setTimeout(function () {
      if (!PV.el.open) return;
      PV.el.close();
      $('[data-pv-body]', PV.el).innerHTML = '';
      document.documentElement.classList.remove('eig-lock');
      if (PV.lastFocus && document.body.contains(PV.lastFocus)) PV.lastFocus.focus({ preventScroll: true });
    }, reduceMotion ? 0 : 160);
  }
  function showPost(i) {
    if (i < 0 || i >= PV.list.length) return;
    PV.i = i;
    var it = PV.list[i];
    var multi = it.media.length > 1;
    var ph = PHASE_BY_KEY[it.phase];
    var slides = it.media.map(function (m, k) {
      return '<div class="eig-slide" role="group" aria-roledescription="slide" aria-label="' + (k + 1) + ' of ' + it.media.length + '">' +
        (m.kind === 'video'
          ? '<video src="' + esc(m.src) + '" poster="' + esc(m.thumb) + '" playsinline controls preload="metadata"></video>'
          : '<img src="' + esc(k === 0 ? m.src : m.thumb) + '" data-full="' + esc(m.src) + '" alt="' + esc(m.alt || ('Photo ' + (k + 1) + ' from the post')) + '" decoding="async">') +
      '</div>';
    }).join('');
    $('[data-pv-body]', PV.el).innerHTML =
      '<div class="eig-post-media' + (it.text ? ' is-text' : '') + '" style="--ar:' + aspectCss(it.aspect) + '">' +
        (it.text ? '<div class="eig-post-textcard"><p>' + esc(it.title || it.caption.slice(0, 220)) + '</p></div>'
          : '<div class="eig-track" data-pv-track>' + slides + '</div>' +
            (multi ? '<button type="button" class="eig-slide-btn eig-slide-btn--prev" data-pv-slide="-1" aria-label="Previous photo" hidden>' + I.prev + '</button>' +
              '<button type="button" class="eig-slide-btn eig-slide-btn--next" data-pv-slide="1" aria-label="Next photo">' + I.next + '</button>' +
              '<span class="eig-count" data-pv-count>1/' + it.media.length + '</span>' +
              '<div class="eig-dots" aria-hidden="true">' + it.media.map(function (_, k) { return '<span' + (k ? '' : ' class="is-on"') + '></span>'; }).join('') + '</div>' : '')) +
      '</div>' +
      '<div class="eig-post-side">' +
        '<header class="eig-post-head"><img src="' + CREST + '" alt="" width="34" height="34"><span><strong>' + HANDLE + '</strong>' +
          (it.post.location ? '<span>' + esc(it.post.location) + '</span>' : '') + '</span>' +
          (ph ? '<span class="eig-phase-pill eig-phase-pill--' + it.phase + '">' + esc(ph.short) + '</span>' : '') + '</header>' +
        '<div class="eig-post-caption">' +
          (it.title ? '<h3>' + esc(it.title) + '</h3>' : '') +
          (it.caption ? '<p>' + richText(it.caption) + '</p>' : '') +
          (it.note ? '<p class="eig-post-note">' + I.note + '<span>' + esc(it.note) + '</span></p>' : '') +
        '</div>' +
        '<footer class="eig-post-foot">' +
          '<div class="eig-post-stats">' +
            (!it.hideLikes && it.likes ? '<span>' + I.heart + nf(it.likes) + (it.likes === 1 ? ' like' : ' likes') + '</span>' : '') +
            (it.comments ? '<span>' + I.comment + nf(it.comments) + '</span>' : '') +
          '</div>' +
          '<time datetime="' + esc(it.at) + '">' + esc(niceDate(it.at)) + ' · ' + esc(it.rel) + '</time>' +
          '<div class="eig-post-links">' +
            (it.igUrl ? '<a class="btn btn-outline eig-small" href="' + esc(it.igUrl) + '" target="_blank" rel="noopener">' + I.ig + '<span>View on Instagram</span></a>' : '') +
            '<a class="btn btn-outline eig-small" href="news.html?post=' + encodeURIComponent(it.post.id) + '">' + I.news + '<span>Comments on News</span></a>' +
          '</div>' +
        '</footer>' +
      '</div>';
    $('[data-pv-go="-1"]', PV.el).hidden = i === 0;
    $('[data-pv-go="1"]', PV.el).hidden = i >= PV.list.length - 1;
    var track = $('[data-pv-track]', PV.el);
    if (track) {
      var raf = 0;
      track.addEventListener('scroll', function () { if (!raf) raf = requestAnimationFrame(function () { raf = 0; syncSlide(); }); }, { passive: true });
    }
    $('[data-pv-close]', PV.el).focus({ preventScroll: true });
  }
  function curSlide() {
    var track = PV.el && $('[data-pv-track]', PV.el);
    if (!track) return { track: null, i: 0, n: 0 };
    return { track: track, i: Math.round(track.scrollLeft / Math.max(1, track.clientWidth)), n: track.children.length };
  }
  function slideBy(d) {
    var c = curSlide();
    if (!c.track || c.n < 2) return false;
    var j = c.i + d;
    if (j < 0 || j >= c.n) return false;
    c.track.scrollTo({ left: j * c.track.clientWidth, behavior: reduceMotion ? 'auto' : 'smooth' });
    return true;
  }
  function syncSlide() {
    var c = curSlide();
    if (!c.track) return;
    var cnt = $('[data-pv-count]', PV.el);
    if (cnt) cnt.textContent = (c.i + 1) + '/' + c.n;
    $$('.eig-dots span', PV.el).forEach(function (s, k) { s.classList.toggle('is-on', k === c.i); });
    var pv = $('[data-pv-slide="-1"]', PV.el), nx = $('[data-pv-slide="1"]', PV.el);
    if (pv) pv.hidden = c.i === 0;
    if (nx) nx.hidden = c.i >= c.n - 1;
    $$('img[data-full]', c.track).forEach(function (img, k) { if (Math.abs(k - c.i) <= 1 && img.src !== img.getAttribute('data-full')) img.src = img.getAttribute('data-full'); });
    $$('video', c.track).forEach(function (v) { if (!v.paused) v.pause(); });
  }

  // ---- Cards --------------------------------------------------------------------------------------------------
  function storyTile(it, i) {
    return '<button type="button" class="eig-story-tile' + (it.active ? '' : ' is-hidden') + '" data-eig-story="' + i + '" data-id="' + esc(it.id) + '" aria-label="' + esc('Watch story: ' + it.rel + (it.note ? ', ' + it.note : '')) + '">' +
      '<span class="eig-story-tile-img"><img src="' + esc(it.thumb) + '" alt="" loading="lazy" decoding="async"></span>' +
      '<span class="eig-story-tile-ring" aria-hidden="true"></span>' +
      (it.video ? '<span class="eig-tile-kind" aria-hidden="true">' + I.play + '</span>' : '') +
      '<span class="eig-story-tile-meta"><strong>' + esc(it.rel) + '</strong><span>' + esc(niceDate(it.at, true)) + '</span></span>' +
    '</button>';
  }
  function postTile(it) {
    var m = it.media[0];
    var icon = it.reel ? I.reel : (it.media.length > 1 ? I.carousel : (m && m.kind === 'video' ? I.reel : ''));
    return '<button type="button" class="eig-post-tile' + (it.active ? '' : ' is-hidden') + '" data-eig-post="' + esc(it.id) + '" data-id="' + esc(it.id) + '" aria-label="' + esc('Open post from ' + niceDate(it.at) + (it.caption ? ': ' + it.caption.slice(0, 80) : '')) + '">' +
      (it.text || !m ? '<span class="eig-post-tile-text">' + esc((it.title || it.caption).slice(0, 140)) + '</span>'
        : '<img src="' + esc(m.thumb) + '" alt="" loading="lazy" decoding="async">') +
      (icon ? '<span class="eig-tile-kind" aria-hidden="true">' + icon + '</span>' : '') +
      '<span class="eig-post-tile-over" aria-hidden="true">' +
        (!it.hideLikes && it.likes ? '<span>' + I.heart + nf(it.likes) + '</span>' : '') +
        (it.comments ? '<span>' + I.comment + nf(it.comments) + '</span>' : '') +
      '</span>' +
      '<span class="eig-post-tile-date">' + esc(it.rel) + '</span>' +
    '</button>';
  }
  // A compact card for articles: a post shows its first photo and a line of its caption; a story is a tall card.
  function cardHtml(it) {
    if (!it) return '';
    if (it.kind === 'story') {
      return '<button type="button" class="eig-card eig-card--story" data-eig-card="' + esc(it.id) + '" aria-label="' + esc('Watch the Instagram story from ' + niceDate(it.at, true)) + '">' +
        '<span class="eig-card-img"><img src="' + esc(it.thumb) + '" alt="" loading="lazy" decoding="async">' + (it.video ? '<span class="eig-tile-kind" aria-hidden="true">' + I.play + '</span>' : '') + '</span>' +
        '<span class="eig-card-body"><span class="eig-card-brand">' + I.ig + 'Story · ' + esc(it.rel) + '</span>' + (it.note ? '<span class="eig-card-text">' + esc(it.note) + '</span>' : '') + '</span>' +
      '</button>';
    }
    var m = it.media[0];
    return '<button type="button" class="eig-card eig-card--post" data-eig-card="' + esc(it.id) + '" aria-label="' + esc('Open the Instagram post from ' + niceDate(it.at)) + '">' +
      (m ? '<span class="eig-card-img" style="--ar:' + aspectCss(it.aspect) + '"><img src="' + esc(m.thumb) + '" alt="" loading="lazy" decoding="async">' + (it.media.length > 1 ? '<span class="eig-tile-kind" aria-hidden="true">' + I.carousel + '</span>' : '') + '</span>' : '') +
      '<span class="eig-card-body"><span class="eig-card-brand">' + I.ig + '@' + HANDLE + ' · ' + esc(niceDate(it.at)) + '</span>' +
        '<span class="eig-card-text">' + esc((it.title || it.caption).slice(0, 180)) + ((it.title || it.caption).length > 180 ? '…' : '') + '</span>' +
        (!it.hideLikes && it.likes ? '<span class="eig-card-likes">' + I.heart + nf(it.likes) + ' likes</span>' : '') +
      '</span>' +
    '</button>';
  }

  // ---- The section on the event page --------------------------------------------------------------------------
  function mountSection(root, ctx) {
    var ev = ctx.event;
    var S = { items: [], filter: 'all', manager: false, editing: false, error: null };

    function counts() {
      var c = { all: 0, promo: 0, day: 0, recap: 0 };
      visible().forEach(function (it) { c.all++; c[it.phase]++; });
      return c;
    }
    function visible() { return S.items.filter(function (it) { return S.manager || it.active; }); }
    function playable(list) { return list.filter(function (x) { return x.kind === 'story' && (x.active || S.manager); }); }

    function render() {
      var list = visible();
      var c = counts();
      root.hidden = !list.length && !S.manager;
      if (root.hidden) { if (ctx.onChange) ctx.onChange(S.items); return; }
      var phases = PHASES.filter(function (p) { return (S.filter === 'all' || S.filter === p.key) && (c[p.key] || (S.manager && S.filter === p.key)); });
      var head =
        '<div class="eig-head">' +
          '<div class="eig-head-text"><span class="eyebrow">' + I.ig + ' From Instagram</span><h2>The story on @' + HANDLE + '</h2>' +
            '<p>' + (list.length ? 'Every story and post from the build-up, the day itself and afterwards.' : 'Nothing attached yet.') + '</p></div>' +
          (S.manager ? '<div class="eig-head-tools">' +
            '<button type="button" class="btn btn-primary btn-glow" data-eig-attach>' + I.plus + '<span>Attach from Instagram</span></button>' +
            (S.items.length ? '<button type="button" class="btn btn-outline" data-eig-edit aria-pressed="' + S.editing + '">' + I.edit + '<span>' + (S.editing ? 'Done' : 'Manage') + '</span></button>' : '') +
          '</div>' : '') +
        '</div>' +
        (list.length > 2 ? '<div class="eig-filter" role="tablist" aria-label="Show">' +
          [{ key: 'all', short: 'All' }].concat(PHASES).map(function (p) {
            var n = c[p.key];
            if (p.key !== 'all' && !n) return '';
            return '<button type="button" role="tab" class="eig-filter-btn' + (S.filter === p.key ? ' is-on' : '') + '" aria-selected="' + (S.filter === p.key) + '" data-eig-filter="' + p.key + '">' + esc(p.short) + '<span class="eig-filter-n">' + n + '</span></button>';
          }).join('') + '<span class="eig-filter-glider" aria-hidden="true"></span></div>' : '');

      var body = '';
      if (S.error && S.manager) body += '<p class="eig-setup">' + esc(friendlyError(S.error)) + '</p>';
      if (!list.length && S.manager && !S.error) {
        body += '<div class="eig-empty"><span class="eig-empty-icon" aria-hidden="true">' + I.ig + '</span>' +
          '<p><strong>Bring the event\'s Instagram here.</strong> Attach promo posts, the stories from the day and the recap, from the News feed, saved stories and highlights, or straight from your phone.</p></div>';
      }
      phases.forEach(function (p, pi) {
        var inPhase = list.filter(function (it) { return it.phase === p.key; });
        var stories = inPhase.filter(function (it) { return it.kind === 'story'; });
        var posts = inPhase.filter(function (it) { return it.kind === 'post'; });
        body += '<section class="eig-phase eig-phase--' + p.key + '" style="--d:' + (pi * 70) + 'ms" aria-labelledby="eig-ph-' + p.key + '">' +
          '<header class="eig-phase-head"><span class="eig-phase-dot" aria-hidden="true"></span><h3 id="eig-ph-' + p.key + '">' + esc(p.label) + '</h3>' +
            '<span class="eig-phase-meta">' + [stories.length ? stories.length + (stories.length === 1 ? ' story' : ' stories') : '', posts.length ? posts.length + (posts.length === 1 ? ' post' : ' posts') : ''].filter(Boolean).join(' · ') + '</span>' +
            (stories.length > 1 ? '<button type="button" class="eig-watch" data-eig-watch="' + p.key + '">' + I.play + '<span>Watch all</span></button>' : '') +
          '</header>' +
          (stories.length ? '<div class="eig-rail" data-eig-rail>' + stories.map(function (it) { return wrapManage(it, storyTile(it, playable(list).indexOf(it))); }).join('') + '</div>' : '') +
          (posts.length ? '<div class="eig-grid">' + posts.map(function (it) { return wrapManage(it, postTile(it)); }).join('') + '</div>' : '') +
          (!inPhase.length ? '<p class="eig-phase-empty">Nothing here yet.</p>' : '') +
        '</section>';
      });
      root.innerHTML = '<div class="container">' + head + '<div class="eig-phases' + (S.editing ? ' is-editing' : '') + '">' + body + '</div></div>';
      placeGlider();
      if (ctx.onChange) ctx.onChange(S.items);
    }

    function wrapManage(it, inner) {
      if (!S.editing) return inner;
      return '<div class="eig-managed' + (it.kind === 'story' ? ' eig-managed--story' : '') + '" data-id="' + esc(it.id) + '">' + inner +
        '<div class="eig-mtools" role="group" aria-label="Manage">' +
          '<label class="visually-hidden" for="eig-ph-' + esc(it.id) + '">Part of the event</label>' +
          '<select id="eig-ph-' + esc(it.id) + '" class="eig-mselect" data-eig-phase>' + PHASES.map(function (p) { return '<option value="' + p.key + '"' + (p.key === it.phase ? ' selected' : '') + '>' + esc(p.short) + '</option>'; }).join('') + '</select>' +
          '<button type="button" class="eig-mbtn" data-eig-move="-1" aria-label="Move earlier">' + I.up + '</button>' +
          '<button type="button" class="eig-mbtn" data-eig-move="1" aria-label="Move later">' + I.down + '</button>' +
          '<button type="button" class="eig-mbtn' + (it.note ? ' is-on' : '') + '" data-eig-note aria-label="' + (it.note ? 'Edit the note' : 'Add a note') + '">' + I.note + '</button>' +
          '<button type="button" class="eig-mbtn" data-eig-toggle aria-label="' + (it.active ? 'Hide from the page' : 'Show on the page') + '">' + (it.active ? I.eye : I.eyeoff) + '</button>' +
          '<button type="button" class="eig-mbtn eig-danger" data-eig-remove aria-label="Remove from this event">' + I.trash + '</button>' +
        '</div></div>';
    }

    function placeGlider() {
      var bar = $('.eig-filter', root);
      if (!bar) return;
      var on = $('.eig-filter-btn.is-on', bar), g = $('.eig-filter-glider', bar);
      if (!on || !g) return;
      g.style.width = on.offsetWidth + 'px';
      g.style.transform = 'translateX(' + on.offsetLeft + 'px)';
    }
    window.addEventListener('resize', placeGlider);

    function find(id) { for (var i = 0; i < S.items.length; i++) if (S.items[i].id === id) return S.items[i]; return null; }

    root.addEventListener('click', function (e) {
      var t = e.target;
      var f = t.closest('[data-eig-filter]');
      if (f) { S.filter = f.getAttribute('data-eig-filter'); render(); var b = $('[data-eig-filter="' + S.filter + '"]', root); if (b) b.focus(); return; }
      if (t.closest('[data-eig-attach]')) { openAttach(); return; }
      if (t.closest('[data-eig-edit]')) { S.editing = !S.editing; render(); return; }
      var w = t.closest('[data-eig-watch]');
      if (w) { var k = w.getAttribute('data-eig-watch'); var pl = playable(visible()); var first = pl.filter(function (x) { return x.phase === k; })[0]; openStories(pl, pl.indexOf(first), ev); return; }
      var managed = t.closest('.eig-managed');
      if (managed && S.editing) {
        var it = find(managed.getAttribute('data-id'));
        if (!it) return;
        var mv = t.closest('[data-eig-move]');
        if (mv) { move(it, +mv.getAttribute('data-eig-move')); return; }
        if (t.closest('[data-eig-note]')) { editNote(it); return; }
        if (t.closest('[data-eig-toggle]')) { patch(it, { is_active: !it.active }, it.active ? 'Hidden from the page.' : 'Showing on the page.'); return; }
        if (t.closest('[data-eig-remove]')) { remove(it); return; }
        if (t.closest('.eig-mtools')) return;
      }
      var s = t.closest('[data-eig-story]');
      if (s) { openStories(playable(visible()), +s.getAttribute('data-eig-story'), ev); return; }
      var p = t.closest('[data-eig-post]');
      if (p) { var item = find(p.getAttribute('data-eig-post')); if (item) openPost(item, visible().filter(function (x) { return x.kind === 'post'; })); }
    });
    root.addEventListener('change', function (e) {
      var sel = e.target.closest('[data-eig-phase]');
      if (!sel) return;
      var it = find(sel.closest('.eig-managed').getAttribute('data-id'));
      if (it) patch(it, { phase: sel.value }, 'Moved to ' + PHASE_BY_KEY[sel.value].label.toLowerCase() + '.');
    });
    root.addEventListener('keydown', function (e) {
      var bar = e.target.closest('.eig-filter');
      if (!bar || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
      var btns = $$('.eig-filter-btn', bar), i = btns.indexOf(e.target);
      if (i < 0) return;
      e.preventDefault();
      btns[(i + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length].click();
    });

    function patch(it, values, msg) {
      supabaseClient.from('event_ig_items').update(values).eq('id', it.id).then(function (res) {
        if (res.error) { toast(friendlyError(res.error), true); return; }
        Object.keys(values).forEach(function (k) { it.row[k] = values[k]; });
        if ('phase' in values) it.phase = values.phase;
        if ('is_active' in values) it.active = values.is_active;
        if ('note' in values) it.note = values.note || '';
        sortItems(S.items);
        render();
        if (msg) toast(msg);
      });
    }
    function editNote(it) {
      var v = window.prompt('A short note shown with this ' + (it.kind === 'story' ? 'story' : 'post') + ' (up to 300 characters). Leave empty to remove it.', it.note || '');
      if (v === null) return;
      v = v.trim().slice(0, 300);
      patch(it, { note: v || null }, v ? 'Note saved.' : 'Note removed.');
    }
    function remove(it) {
      if (!window.confirm('Take this ' + (it.kind === 'story' ? 'story' : 'post') + ' off the event? ' + (it.kind === 'post' ? 'The post stays on the News page.' : 'The event\'s copy of the story is deleted.'))) return;
      supabaseClient.from('event_ig_items').delete().eq('id', it.id).then(function (res) {
        if (res.error) { toast(friendlyError(res.error), true); return; }
        if (it.kind === 'story') supabaseClient.storage.from(EVENT_BUCKET).remove([it.row.storage_path, it.row.thumb_path]).then(function () {}, function () {});
        S.items = S.items.filter(function (x) { return x !== it; });
        render();
        toast('Removed from the event.');
      });
    }
    var orderTimer = 0;
    function move(it, dir) {
      var same = S.items.filter(function (x) { return x.phase === it.phase && x.kind === it.kind; });
      var i = same.indexOf(it), j = i + dir;
      if (j < 0 || j >= same.length) return;
      var other = same[j];
      var ai = S.items.indexOf(it), bi = S.items.indexOf(other);
      S.items[ai] = other; S.items[bi] = it;
      S.items.forEach(function (x, k) { x.order = (k + 1) * 10; x.row.display_order = x.order; });
      render();
      var btn = $('.eig-managed[data-id="' + it.id + '"] [data-eig-move="' + dir + '"]', root);
      if (btn) btn.focus();
      clearTimeout(orderTimer);
      orderTimer = setTimeout(function () {
        supabaseClient.rpc('reorder_event_ig_items', { p_event: ev.id, p_ids: S.items.map(function (x) { return x.id; }) }).then(function (res) {
          if (res.error) toast('Couldn\'t save the new order: ' + friendlyError(res.error), true);
        });
      }, 600);
    }

    function openAttach() {
      var go = function () {
        window.LACMSEventIGAdmin.open({
          event: ev,
          items: S.items,
          onAdded: function () { refresh().then(function () { toast('Attached to the event.'); }); }
        });
      };
      if (window.LACMSEventIGAdmin) { go(); return; }
      var s = document.createElement('script');
      s.src = 'js/event-instagram-admin.js?v=20261211-1';
      s.onload = go;
      s.onerror = function () { toast('Couldn\'t load the attach tools. Reload the page and try again.', true); };
      document.body.appendChild(s);
    }

    function refresh() {
      return load(ev).then(function (r) { S.items = r.items; S.error = r.error; render(); });
    }

    root.hidden = true;
    Promise.all([load(ev), canManage()]).then(function (res) {
      S.items = res[0].items;
      S.error = res[0].error;
      S.manager = !!res[1];
      render();
      if (window.location.hash === '#instagram' && !root.hidden) root.scrollIntoView({ block: 'start' });
      if (S.manager && window.location.hash === '#attach') openAttach();
    });

    return { refresh: refresh, items: function () { return S.items; } };
  }

  window.LACMSEventIG = {
    PHASES: PHASES,
    load: load,
    phaseOf: phaseOf,
    relDay: relDay,
    niceDate: niceDate,
    londonDay: londonDay,
    canManage: canManage,
    openStories: openStories,
    openPost: openPost,
    cardHtml: cardHtml,
    mountSection: mountSection,
    toast: toast,
    friendlyError: friendlyError,
    esc: esc,
    url: url,
    ICON: I
  };
})();
