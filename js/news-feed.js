// LACMS News: an Instagram-style feed (migration 147).
//
// Everyone
//   * A profile header (crest, name, bio, post and like counts, Follow on Instagram, Share).
//   * Story highlights: circles that open a full-screen story viewer (progress bars, tap or arrow keys to move,
//     hold or press space to pause, swipe down or Esc to close, swipe sideways for the next highlight, sound on/off
//     for videos, link stickers). Highlights you have watched lose their coloured ring.
//   * Three views: Feed (full posts), Grid (three across, like a profile) and Reels (videos), plus search
//     (captions, hashtags, places, collaborators) and year filters for scrolling back through older posts.
//   * Posts are photo/video carousels: swipe, arrow buttons, keyboard arrows, dots, "2/5" counter. Videos play
//     muted while on screen; tap for sound. Double-tap a photo to like it.
//   * A post opens in a viewer (?post=<id> links straight to it) with the comments. Comments copied over from
//     Instagram are shown to everyone; comments written here by members are shown to signed-in members only.
//   * Signed-in LACMS members can like, comment and reply. Likes shown are Instagram likes + website likes.
//
// Committee (Hub Access "News feed: post and edit"): js/news-admin.js is loaded on top and adds New post,
// New highlight, editing, copying comments over from Instagram, pin / hide / delete. The database decides who
// can do what (migration 147); this file only shows the controls.
(function () {
  'use strict';

  var root = document.querySelector('[data-ig]');
  if (!root) return;

  var hasClient = typeof supabaseIsConfigured !== 'undefined' && supabaseIsConfigured && typeof supabaseClient !== 'undefined' && !!supabaseClient;
  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var BUCKET = 'news-media';
  var HANDLE = 'lincolnacms';
  var IG_PROFILE = 'https://www.instagram.com/lincolnacms/';
  var FEED_PAGE = 8;
  var GRID_PAGE = 30;
  var STORY_IMAGE_MS = 5000;

  // ---- Elements ----------------------------------------------------------------------------------------------
  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };
  var el = {
    stats: $('[data-ig-stats]'),
    manageBar: $('[data-ig-manage]'),
    highlights: $('[data-ig-highlights]'),
    tabs: $('[data-ig-tabs]'),
    search: $('[data-ig-search]'),
    years: $('[data-ig-years]'),
    filterNote: $('[data-ig-filter-note]'),
    feed: $('[data-ig-feed]'),
    grid: $('[data-ig-grid]'),
    empty: $('[data-ig-empty]'),
    more: $('[data-ig-more]'),
    shareProfile: $('[data-ig-share-profile]')
  };

  // ---- State -------------------------------------------------------------------------------------------------
  var S = {
    posts: [],            // newest first, pinned first; each with .media (sorted)
    highlights: [],       // each with .items (sorted)
    manager: false,
    session: null,
    isMember: false,
    memberName: '',
    liked: {},            // post id -> true
    view: 'feed',
    query: '',
    year: '',
    shown: 0,
    needsMigration: false,
    comments: {}          // post id -> rows
  };

  // ---- Small helpers -----------------------------------------------------------------------------------------
  function esc(str) {
    return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function publicUrl(path) {
    if (!hasClient || !path) return '';
    return supabaseClient.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  }
  function safeHttpUrl(u) {
    try {
      var x = new URL(String(u || ''), window.location.href);
      return (x.protocol === 'https:' || x.protocol === 'http:') ? x.href : '';
    } catch (e) { return ''; }
  }
  function nf(n) { return Number(n || 0).toLocaleString('en-GB'); }
  function compact(n) {
    n = Number(n || 0);
    if (n < 10000) return nf(n);
    if (n < 1000000) return (Math.round(n / 100) / 10).toString().replace(/\.0$/, '') + 'K';
    return (Math.round(n / 100000) / 10).toString().replace(/\.0$/, '') + 'M';
  }
  function plural(n, one, many) { return nf(n) + ' ' + (n === 1 ? one : many); }

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function longDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var s = d.getDate() + ' ' + MONTHS[d.getMonth()];
    return d.getFullYear() === new Date().getFullYear() ? s : s + ' ' + d.getFullYear();
  }
  function fullDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  // Instagram style: 5m, 3h, 2d, 3w, then the date.
  function shortAgo(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var s = Math.max(0, (Date.now() - d.getTime()) / 1000);
    if (s < 60) return 'now';
    if (s < 3600) return Math.floor(s / 60) + 'm';
    if (s < 86400) return Math.floor(s / 3600) + 'h';
    if (s < 7 * 86400) return Math.floor(s / 86400) + 'd';
    if (s < 5 * 7 * 86400) return Math.floor(s / (7 * 86400)) + 'w';
    var short = d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3);
    return d.getFullYear() === new Date().getFullYear() ? short : short + ' ' + d.getFullYear();
  }
  function longAgo(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var s = (Date.now() - d.getTime()) / 1000;
    if (s >= 0 && s < 7 * 86400) {
      if (s < 3600) { var m = Math.max(1, Math.floor(s / 60)); return m + (m === 1 ? ' minute ago' : ' minutes ago'); }
      if (s < 86400) { var h = Math.floor(s / 3600); return h + (h === 1 ? ' hour ago' : ' hours ago'); }
      var dd = Math.floor(s / 86400); return dd + (dd === 1 ? ' day ago' : ' days ago');
    }
    return longDate(iso);
  }

  // Caption text -> safe HTML with #hashtags (filter the feed), @mentions (open on Instagram) and links.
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
        out += esc(m[2]) + '<a href="?tag=' + encodeURIComponent(m[3].toLowerCase()) + '" class="ig-tag" data-tag="' + esc(m[3].toLowerCase()) + '">#' + esc(m[3]) + '</a>';
      } else if (m[5]) {
        var handle = m[5].replace(/\.+$/, '');
        var trail = m[5].slice(handle.length);
        out += esc(m[4]) + '<a href="https://www.instagram.com/' + encodeURIComponent(handle) + '/" target="_blank" rel="noopener nofollow" class="ig-mention">@' + esc(handle) + '</a>' + esc(trail);
      }
      last = re.lastIndex;
    }
    return out + esc(src.slice(last));
  }

  function aspectCss(a) {
    return { '1:1': '1 / 1', '4:5': '4 / 5', '1.91:1': '1.91 / 1', '9:16': '9 / 16' }[a] || '4 / 5';
  }
  function aspectNum(a) {
    return { '1:1': 1, '4:5': 0.8, '1.91:1': 1.91, '9:16': 0.5625 }[a] || 0.8;
  }

  // The shape a post is shown at. Imported Instagram posts use the real shape of their first photo or video (so a
  // 16:9 or 3:2 video isn't cropped to the nearest preset); in the feed very tall ones are cut to 4:5 like Instagram.
  function frameRatio(p, modal) {
    var r = aspectNum(p.aspect);
    var f = p.media[0];
    if (p.instagram_media_id && f && f.width && f.height) r = f.width / f.height;
    if (!modal && p.aspect === '9:16') r = Math.min(r, 0.8);
    return Math.max(modal ? 0.5625 : 0.8, Math.min(1.91, r));
  }
  function coverMode(p) {
    if (!p.instagram_media_id || !/instagram\.com\/(?:[^\/]+\/)?(?:reels?|tv)\//i.test(p.instagram_url || '')) return null;
    var cover = null, video = null;
    p.media.forEach(function (m) {
      // Instagram's cover for a reel it wouldn't share is saved as an image named "<id>-thumb.jpg" by the importer.
      if (!cover && m.kind === 'image' && /-thumb\.\w+$/.test(m.storage_path || '')) cover = m;
      if (!video && m.kind === 'video') video = m;
    });
    return cover && video ? { cover: cover, video: video } : null;
  }
  function coverHtml(p) {
    var c = p._cover;
    var r = Math.max(0.8, Math.min(1.91, c.width && c.height ? c.width / c.height : 0.8));
    return '<div class="ig-media ig-media--cover" style="--ar:' + r.toFixed(4) + ' / 1;--arn:' + r.toFixed(4) + '" data-post="' + esc(p.id) + '">' +
      '<a class="ig-cover-play" href="?post=' + esc(p.id) + '" data-open-post="' + esc(p.id) + '" aria-label="Play the video">' +
        '<img src="' + esc(srcFull(c)) + '" alt="" loading="lazy" decoding="async" draggable="false">' +
        '<span class="ig-igplay-btn" aria-hidden="true">' + I.play + '</span></a>' +
    '</div>';
  }
  function needsFit(vr, r, leads) {
    if (Math.abs(vr / r - 1) <= 0.06) return false;
    return !(leads && vr < r);
  }
  // Instagram withholds the video file for reels with licensed music; only its cover image could be brought over.
  function playsOnlyOnInstagram(p) {
    return !!(p.instagram_url && /instagram\.com\/(?:[^\/]+\/)?(?:reels?|tv)\//i.test(p.instagram_url) && safeHttpUrl(p.instagram_url) &&
      p.media.length === 1 && p.media[0].kind === 'image');
  }

  function toast(html, isError) {
    $$('.ig-toast').forEach(function (t) { t.remove(); });
    var t = document.createElement('div');
    t.className = 'ig-toast' + (isError ? ' is-error' : '');
    t.setAttribute('role', isError ? 'alert' : 'status');
    t.innerHTML = html;
    var open = $$('dialog[open]');
    (open.length ? open[open.length - 1] : document.body).appendChild(t);
    requestAnimationFrame(function () { t.classList.add('is-in'); });
    setTimeout(function () { t.classList.remove('is-in'); setTimeout(function () { t.remove(); }, 300); }, isError ? 7000 : 3500);
  }
  function friendlyError(err) {
    var m = (err && err.message) || String(err || '');
    if (/row-level security|permission|not allowed|42501|Unauthorized|403/i.test(m)) return 'You don\'t have permission to do that.';
    if (/news_media|news_highlight|bucket not found|schema cache|column .* does not exist|function .* does not exist/i.test(m)) return 'The database needs updating first: run migration 147 in Supabase (README-members-setup.md, section 192).';
    if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Couldn\'t reach the server. Check your connection and try again.';
    return m || 'Something went wrong.';
  }

  var SVG = function (paths, extra) { return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra || '') + '>' + paths + '</svg>'; };
  var I = {
    heart: SVG('<path d="M20.8 8.6a4.6 4.6 0 0 0-7.9-3.2L12 6.3l-.9-.9a4.6 4.6 0 1 0-6.5 6.5L12 19.5l7.4-7.6a4.6 4.6 0 0 0 1.4-3.3z"/>'),
    comment: SVG('<path d="M20.7 11.6a8.4 8.4 0 0 1-12.3 7.5L3.3 20.7l1.6-4.9A8.4 8.4 0 1 1 20.7 11.6z"/>'),
    share: SVG('<line x1="22" y1="3" x2="9.2" y2="10.9"/><polygon points="22 3 15 21 11.2 12.8 3 9 22 3"/>'),
    ig: SVG('<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.4" cy="6.6" r="0.9" fill="currentColor" stroke="none"/>'),
    more: SVG('<circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/>'),
    prev: SVG('<polyline points="15 18 9 12 15 6"/>', ' stroke-width="2.4"'),
    next: SVG('<polyline points="9 18 15 12 9 6"/>', ' stroke-width="2.4"'),
    close: SVG('<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>', ' stroke-width="2.2"'),
    pin: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a1 1 0 0 1 1 1v6.5l3.4 3.9a1 1 0 0 1-.75 1.6H13v6a1 1 0 1 1-2 0v-6H6.35a1 1 0 0 1-.75-1.6L9 9.5V3a1 1 0 0 1 1-1h2Z"/></svg>',
    carousel: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 3h11a3 3 0 0 1 3 3v11a1 1 0 0 1-1 1V6a2 2 0 0 0-2-2H6a1 1 0 0 1 1-1z"/><rect x="3" y="6" width="15" height="15" rx="2.5"/></svg>',
    reel: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.6-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
    heartFill: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.8 8.6a4.6 4.6 0 0 0-7.9-3.2L12 6.3l-.9-.9a4.6 4.6 0 1 0-6.5 6.5L12 19.5l7.4-7.6a4.6 4.6 0 0 0 1.4-3.3z"/></svg>',
    commentFill: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.7 11.6a8.4 8.4 0 0 1-12.3 7.5L3.3 20.7l1.6-4.9A8.4 8.4 0 1 1 20.7 11.6z"/></svg>',
    soundOff: SVG('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>'),
    soundOn: SVG('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>'),
    play: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="7 4 20 12 7 20 7 4"/></svg>',
    pause: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>',
    link: SVG('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
    location: SVG('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
    calendar: SVG('<rect x="3" y="5" width="18" height="16" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="8" y1="3" x2="8" y2="7"/><line x1="16" y1="3" x2="16" y2="7"/>'),
    lock: SVG('<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>')
  };

  // ---- Post helpers ------------------------------------------------------------------------------------------
  function sortMedia(list) {
    return (list || []).slice().sort(function (a, b) { return (a.display_order - b.display_order) || (a.created_at < b.created_at ? -1 : 1); });
  }
  function normalisePost(p) {
    p.media = sortMedia(p.news_media);
    delete p.news_media;
    if (!p.media.length && p.image_url && safeHttpUrl(p.image_url)) {
      p.media = [{ id: 'legacy-' + p.id, kind: 'image', external: safeHttpUrl(p.image_url), alt_text: '' }];
    }
    // A licensed-music reel whose own video was added on the website: the feed shows Instagram's cover, and tapping it
    // opens the post and plays the video.
    var cm = coverMode(p);
    if (cm) { p._allMedia = p.media; p._cover = cm.cover; p.media = [cm.video]; }
    p.collaborators = p.collaborators || [];
    p.ig_like_count = p.ig_like_count || 0;
    p.aspect = p.aspect || '4:5';
    p.post_type = p.post_type || (p.media.length ? 'post' : 'text');
    if (p.comments_enabled == null) p.comments_enabled = true;
    p._search = [p.title, p.body, p.location, p.collaborators.join(' ')].join(' ').toLowerCase();
    return p;
  }
  function srcFull(m) { return m.external || publicUrl(m.storage_path); }
  function srcThumb(m) { return m.external || publicUrl(m.thumb_path); }
  function totalLikes(p) { return (p.like_count || 0) + (p.ig_like_count || 0); }
  function hasVideo(p) { return p.media.some(function (m) { return m.kind === 'video'; }) || playsOnlyOnInstagram(p); }
  function isScheduled(p) { return new Date(p.published_at).getTime() > Date.now(); }
  function findPost(id) { for (var i = 0; i < S.posts.length; i++) if (S.posts[i].id === id) return S.posts[i]; return null; }
  function postUrl(id) { var u = new URL(window.location.href); u.search = '?post=' + encodeURIComponent(id); u.hash = ''; return u.href; }

  function sortPosts() {
    S.posts.sort(function (a, b) {
      if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
      return new Date(b.published_at) - new Date(a.published_at);
    });
  }

  // ---- Loading -----------------------------------------------------------------------------------------------
  function load() {
    if (!hasClient) { renderAll(); showEmpty('The feed can\'t be loaded right now.'); return; }
    Promise.all([loadSession(), loadPosts(), loadHighlights()]).then(function () {
      S.posts.forEach(normalisePost);
      sortPosts();
      return Promise.all([loadLikes(), loadEvents()]);
    }).then(function () {
      root.removeAttribute('aria-busy');
      renderAll();
      routeFromUrl(true);
      if (S.manager) loadAdmin();
    }).catch(function (err) {
      root.removeAttribute('aria-busy');
      renderAll();
      showEmpty(friendlyError(err));
    });
  }

  function loadSession() {
    return Promise.resolve(supabaseClient.auth.getSession()).then(function (r) {
      S.session = r && r.data && r.data.session;
      if (!S.session) return;
      var uid = S.session.user.id;
      return Promise.all([
        Promise.resolve(supabaseClient.from('members').select('full_name').eq('id', uid).maybeSingle()).then(function (m) {
          if (m && m.data) { S.isMember = true; S.memberName = m.data.full_name || 'Member'; }
        }).catch(function () {}),
        Promise.resolve(supabaseClient.rpc('news_can_manage')).then(function (res) {
          S.manager = !!(res && !res.error && res.data === true);
        }).catch(function () {})
      ]);
    }).catch(function () {});
  }

  function loadPosts() {
    return Promise.resolve(supabaseClient.from('news_posts').select('*, news_media(*)')
      .order('pinned', { ascending: false }).order('published_at', { ascending: false })).then(function (res) {
      if (res.error) {
        // Migration 147 not run yet: fall back to the old posts so the page still works.
        S.needsMigration = true;
        return Promise.resolve(supabaseClient.from('news_posts').select('*').eq('is_active', true)
          .order('pinned', { ascending: false }).order('published_at', { ascending: false })).then(function (r2) {
          if (r2.error) throw r2.error;
          S.posts = r2.data || [];
        });
      }
      S.posts = res.data || [];
    });
  }

  function loadHighlights() {
    return Promise.resolve(supabaseClient.from('news_highlights').select('*, news_highlight_items(*)')
      .order('display_order', { ascending: true }).order('created_at', { ascending: true })).then(function (res) {
      if (res.error) { S.highlights = []; return; }
      S.highlights = (res.data || []).map(normaliseHighlight);
    }).catch(function () { S.highlights = []; });
  }
  function normaliseHighlight(h) {
    h.items = (h.news_highlight_items || []).slice().sort(function (a, b) {
      return (a.display_order - b.display_order) || (new Date(a.posted_at) - new Date(b.posted_at));
    });
    delete h.news_highlight_items;
    return h;
  }

  function loadLikes() {
    S.liked = {};
    if (!S.isMember || !S.posts.length) return Promise.resolve();
    var ids = S.posts.map(function (p) { return p.id; });
    var chunks = [];
    for (var i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150));
    return Promise.all(chunks.map(function (c) {
      return Promise.resolve(supabaseClient.from('news_likes').select('post_id').eq('member_id', S.session.user.id).in('post_id', c)).then(function (r) {
        (r.data || []).forEach(function (l) { S.liked[l.post_id] = true; });
      });
    })).catch(function () {});
  }

  function loadAdmin() {
    if (window.LACMSNewsAdmin) { window.LACMSNewsAdmin.init(API); return; }
    var s = document.createElement('script');
    s.src = 'js/news-admin.js?v=20261230-4';
    s.onload = function () { if (window.LACMSNewsAdmin) window.LACMSNewsAdmin.init(API); };
    s.onerror = function () { toast('Couldn\'t load the editing tools. Reload the page to try again.', true); };
    document.body.appendChild(s);
  }

  // ---- Rendering: header, highlights, tabs -------------------------------------------------------------------
  function visiblePosts() {
    return S.posts.filter(function (p) { return S.manager || (p.is_active !== false && !isScheduled(p)); });
  }

  function renderAll() {
    renderStats();
    renderHighlights();
    renderTabs();
    renderYears();
    renderList();
    if (S.manager && window.LACMSNewsAdmin && window.LACMSNewsAdmin.afterRender) window.LACMSNewsAdmin.afterRender();
  }

  function renderStats() {
    if (!el.stats) return;
    var pub = S.posts.filter(function (p) { return p.is_active !== false && !isScheduled(p); });
    var likes = pub.reduce(function (n, p) { return n + totalLikes(p); }, 0);
    var comments = pub.reduce(function (n, p) { return n + (p.comment_count || 0); }, 0);
    el.stats.innerHTML =
      '<li><strong>' + compact(pub.length) + '</strong> ' + (pub.length === 1 ? 'post' : 'posts') + '</li>' +
      '<li><strong>' + compact(likes) + '</strong> ' + (likes === 1 ? 'like' : 'likes') + '</li>' +
      '<li><strong>' + compact(comments) + '</strong> ' + (comments === 1 ? 'comment' : 'comments') + '</li>';
  }

  var SEEN_KEY = 'lacms-news-highlights-seen';
  function seenMap() { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function markSeen(h) {
    var m = seenMap();
    m[h.id] = highlightStamp(h);
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(m)); } catch (e) { /* private mode */ }
  }
  function highlightStamp(h) { return h.items.map(function (i) { return i.id; }).join(',').length + ':' + (h.items.length ? h.items[h.items.length - 1].id : ''); }
  function isSeen(h) { return seenMap()[h.id] === highlightStamp(h); }
  function highlightCover(h) {
    if (h.cover_path) return publicUrl(h.cover_path);
    return h.items.length ? publicUrl(h.items[0].thumb_path) : '';
  }
  function visibleHighlights() {
    return S.highlights.filter(function (h) { return S.manager || (h.is_active && h.items.length); });
  }

  function renderHighlights() {
    if (!el.highlights) return;
    var list = visibleHighlights();
    var html = list.map(function (h) {
      var cover = highlightCover(h);
      var cls = 'ig-hl' + (isSeen(h) ? ' is-seen' : '') + (!h.is_active || !h.items.length ? ' is-off' : '');
      return '<li class="' + cls + '">' +
        '<button type="button" class="ig-hl-btn" data-hl="' + esc(h.id) + '" aria-label="' + esc(h.title) + ' highlight, ' + plural(h.items.length, 'story', 'stories') + '">' +
          '<span class="ig-hl-ring"><span class="ig-hl-img">' + (cover ? '<img src="' + esc(cover) + '" alt="" loading="lazy" decoding="async">' : '') + '</span></span>' +
          '<span class="ig-hl-title">' + esc(h.title) + '</span>' +
        '</button>' +
        (S.manager ? '<button type="button" class="ig-hl-edit" data-admin="edit-highlight" data-id="' + esc(h.id) + '" aria-label="Edit ' + esc(h.title) + ' highlight">' + SVG('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>') + '</button>' : '') +
      '</li>';
    }).join('');
    if (S.manager) {
      html += '<li class="ig-hl ig-hl--new"><button type="button" class="ig-hl-btn" data-admin="new-highlight">' +
        '<span class="ig-hl-ring"><span class="ig-hl-img ig-hl-plus">' + SVG('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>', ' stroke-width="1.6"') + '</span></span>' +
        '<span class="ig-hl-title">New</span></button></li>';
    }
    el.highlights.innerHTML = html;
    el.highlights.closest('.ig-highlights-wrap').hidden = !html;
  }

  function renderTabs() {
    if (!el.tabs) return;
    var hasReels = visiblePosts().some(hasVideo);
    var reelTab = $('[data-view="reels"]', el.tabs);
    if (reelTab) reelTab.hidden = !hasReels;
    if (!hasReels && S.view === 'reels') S.view = 'feed';
    $$('[data-view]', el.tabs).forEach(function (b) {
      var on = b.getAttribute('data-view') === S.view;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
  }

  function renderYears() {
    if (!el.years) return;
    var years = {};
    visiblePosts().forEach(function (p) { years[new Date(p.published_at).getFullYear()] = true; });
    var list = Object.keys(years).sort().reverse();
    if (list.length < 2) { el.years.innerHTML = ''; el.years.hidden = true; return; }
    el.years.hidden = false;
    el.years.innerHTML = ['<button type="button" class="ig-chip' + (!S.year ? ' is-active' : '') + '" data-year="" aria-pressed="' + (!S.year) + '">All</button>']
      .concat(list.map(function (y) {
        return '<button type="button" class="ig-chip' + (S.year === y ? ' is-active' : '') + '" data-year="' + y + '" aria-pressed="' + (S.year === y) + '">' + y + '</button>';
      })).join('');
  }

  // ---- Filtering -----------------------------------------------------------------------------------------------
  function filteredPosts() {
    var q = S.query.trim().toLowerCase();
    var tag = q.charAt(0) === '#' ? q.slice(1) : '';
    return visiblePosts().filter(function (p) {
      if (S.view === 'reels' && !hasVideo(p)) return false;
      if (S.year && String(new Date(p.published_at).getFullYear()) !== S.year) return false;
      if (!q) return true;
      if (tag) return new RegExp('#' + tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}_])', 'iu').test(p.body || '');
      return q.split(/\s+/).every(function (w) { return p._search.indexOf(w) !== -1; });
    });
  }

  function renderFilterNote(n) {
    if (!el.filterNote) return;
    var bits = [];
    if (S.query.trim()) bits.push('“' + esc(S.query.trim()) + '”');
    if (S.year) bits.push(esc(S.year));
    if (!bits.length) { el.filterNote.hidden = true; el.filterNote.innerHTML = ''; return; }
    el.filterNote.hidden = false;
    el.filterNote.innerHTML = '<span>' + plural(n, 'post', 'posts') + ' for ' + bits.join(' in ') + '</span>' +
      '<button type="button" class="ig-link-btn" data-clear-filters>Clear</button>';
  }

  // ---- Rendering: feed and grid -------------------------------------------------------------------------------
  var listCache = [];
  function renderList() {
    stopAllVideos(el.feed);
    listCache = filteredPosts();
    S.shown = 0;
    el.feed.innerHTML = '';
    el.grid.innerHTML = '';
    var feedMode = S.view === 'feed';
    el.feed.hidden = !feedMode;
    el.grid.hidden = feedMode;
    el.grid.classList.toggle('ig-grid--reels', S.view === 'reels');
    renderFilterNote(listCache.length);
    if (!listCache.length) {
      if (S.query || S.year) showEmpty('No posts match. Try another word or year.');
      else showEmpty(S.needsMigration && S.manager ? friendlyError({ message: 'news_media' }) : 'No posts yet. Check back soon, or follow us on Instagram.');
      el.more.hidden = true;
      return;
    }
    el.empty.hidden = true;
    renderMore();
  }

  function renderMore() {
    var feedMode = S.view === 'feed';
    var page = feedMode ? FEED_PAGE : GRID_PAGE;
    var next = listCache.slice(S.shown, S.shown + page);
    S.shown += next.length;
    var frag = document.createElement('div');
    frag.innerHTML = next.map(feedMode ? renderPost : renderTile).join('');
    var target = feedMode ? el.feed : el.grid;
    var added = Array.prototype.slice.call(frag.children);
    added.forEach(function (n) { target.appendChild(n); });
    if (feedMode) added.forEach(initMediaIn);
    el.more.hidden = S.shown >= listCache.length;
  }

  function showEmpty(msg) {
    el.empty.hidden = false;
    el.empty.innerHTML = '<span class="ig-empty-icon">' + SVG('<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/>', ' stroke-width="1.4"') + '</span><p>' + esc(msg) + '</p>' +
      (!S.query && !S.year ? '<a class="btn btn-outline" href="' + IG_PROFILE + '" target="_blank" rel="noopener">Open @' + HANDLE + ' on Instagram</a>' : '');
  }

  function statusBadge(p) {
    if (!S.manager) return '';
    if (p.is_active === false) return '<span class="ig-badge ig-badge--off">Hidden</span>';
    if (isScheduled(p)) return '<span class="ig-badge ig-badge--sched" title="' + esc(fullDateTime(p.published_at)) + '">Scheduled</span>';
    if (p.ig_missing_since) return '<span class="ig-badge ig-badge--gone" title="Deleted or archived on Instagram since ' + esc(longDate(p.ig_missing_since)) + '. Still shown here until you remove it.">Not on Instagram</span>';
    return '';
  }

  function namesHtml(p) {
    var html = '<a class="ig-handle" href="' + IG_PROFILE + '" target="_blank" rel="noopener">' + HANDLE + '</a>';
    var c = p.collaborators || [];
    if (c.length === 1) {
      html += ' <span class="ig-and">and</span> <a class="ig-handle" href="https://www.instagram.com/' + encodeURIComponent(c[0]) + '/" target="_blank" rel="noopener nofollow">' + esc(c[0]) + '</a>';
    } else if (c.length > 1) {
      html += ' <span class="ig-and">and</span> <span class="ig-handle" title="' + esc(c.join(', ')) + '">' + c.length + ' others</span>';
    }
    return html;
  }

  function headHtml(p, inModal) {
    return '<header class="ig-post-head">' +
      '<span class="ig-avatar"><img src="Media/ACMS%20Branding/logo.png" alt="" width="32" height="32"></span>' +
      '<div class="ig-post-who">' +
        '<div class="ig-post-names">' + namesHtml(p) +
          (inModal ? '' : ' <span class="ig-dot" aria-hidden="true">•</span> <a class="ig-time" href="?post=' + esc(p.id) + '" data-open-post="' + esc(p.id) + '"><time datetime="' + esc(p.published_at) + '" title="' + esc(fullDateTime(p.published_at)) + '">' + esc(shortAgo(p.published_at)) + '</time></a>') +
        '</div>' +
        (p.location ? '<div class="ig-post-loc">' + esc(p.location) + '</div>' : '') +
      '</div>' +
      statusBadge(p) +
      (p.pinned ? '<span class="ig-pinned" title="Pinned post">' + I.pin + '<span class="visually-hidden">Pinned</span></span>' : '') +
      '<button type="button" class="ig-icon-btn ig-more-btn" data-post-menu="' + esc(p.id) + '" aria-label="More options" aria-haspopup="menu">' + I.more + '</button>' +
    '</header>';
  }

  function mediaHtml(p, opts) {
    opts = opts || {};
    var media = p.media;
    if (!media.length) return '';
    if (p._cover && !opts.modal) return coverHtml(p);
    var r = frameRatio(p, !!opts.modal);
    var multi = media.length > 1;
    var igOnly = playsOnlyOnInstagram(p);
    var slides = media.map(function (m, i) {
      var label = (multi ? (i + 1) + ' of ' + media.length : '');
      var inner;
      if (m.kind === 'video') {
        // A video whose own shape differs from the frame is shown whole (black bars) rather than cropped; only a tall
        // reel leading a post is cropped to 4:5 in the feed, like Instagram (it opens full height).
        var vr = m.width && m.height ? m.width / m.height : r;
        inner = '<video class="ig-video' + (needsFit(vr, r, i === 0) ? ' ig-fit' : '') + '" playsinline muted loop preload="' + (i === 0 ? 'metadata' : 'none') + '" poster="' + esc(srcThumb(m)) + '" data-src="' + esc(srcFull(m)) + '"' + (m.alt_text ? ' aria-label="' + esc(m.alt_text) + '"' : '') + '></video>' +
          '<button type="button" class="ig-sound" data-sound aria-label="Turn sound on">' + I.soundOff + '</button>' +
          '<span class="ig-paused" aria-hidden="true">' + I.play + '</span>';
      } else {
        inner = '<img src="' + esc(srcFull(m)) + '" alt="' + esc(m.alt_text || (p.body ? 'Photo from the post: ' + String(p.body).slice(0, 80) : 'Photo')) + '"' +
          (opts.modal || i > 0 ? ' loading="lazy"' : ' loading="lazy"') + ' decoding="async" draggable="false"' +
          (m.width && m.height ? ' width="' + m.width + '" height="' + m.height + '"' : '') + '>';
        if (igOnly) inner += '<a class="ig-igplay" href="' + esc(safeHttpUrl(p.instagram_url)) + '" target="_blank" rel="noopener">' +
          '<span class="ig-igplay-btn" aria-hidden="true">' + I.play + '</span><span class="ig-igplay-text">Play on Instagram<small>Instagram only lets this video play there because of its licensed music</small></span></a>';
      }
      return '<div class="ig-slide' + (m.kind === 'video' ? ' ig-slide--video' : '') + '"' + (multi ? ' role="group" aria-roledescription="slide" aria-label="' + label + '"' : '') + ' data-i="' + i + '">' + inner + '</div>';
    }).join('');
    return '<div class="ig-media' + (opts.modal ? ' ig-media--modal' : '') + '" style="--ar:' + r.toFixed(4) + ' / 1;--arn:' + r.toFixed(4) + '" data-media data-post="' + esc(p.id) + '"' + (multi ? ' aria-roledescription="carousel" aria-label="' + media.length + ' photos and videos"' : '') + '>' +
      '<div class="ig-track" tabindex="' + (multi ? '0' : '-1') + '">' + slides + '</div>' +
      (multi ? '<button type="button" class="ig-nav ig-nav--prev" data-slide="-1" aria-label="Previous" hidden>' + I.prev + '</button>' +
        '<button type="button" class="ig-nav ig-nav--next" data-slide="1" aria-label="Next">' + I.next + '</button>' +
        '<span class="ig-count" aria-hidden="true">1/' + media.length + '</span>' : '') +
      '<span class="ig-burst" aria-hidden="true">' + I.heartFill + '</span>' +
    '</div>' +
    (multi ? '<div class="ig-dots" aria-hidden="true">' + media.map(function (_, i) { return '<span' + (i === 0 ? ' class="is-on"' : '') + '></span>'; }).join('') + '</div>' : '');
  }

  function likeLine(p) {
    if (p.hide_like_count) return S.isMember && S.liked[p.id] ? 'You liked this' : '';
    var n = totalLikes(p);
    if (!n) return S.manager || S.isMember ? 'Be the first to like this' : '';
    return nf(n) + (n === 1 ? ' like' : ' likes');
  }

  function actionsHtml(p) {
    var liked = !!S.liked[p.id];
    return '<div class="ig-actions">' +
      '<button type="button" class="ig-icon-btn ig-like' + (liked ? ' is-liked' : '') + '" data-like="' + esc(p.id) + '" aria-pressed="' + liked + '" aria-label="' + (liked ? 'Unlike' : 'Like') + '">' + (liked ? I.heartFill : I.heart) + '</button>' +
      (p.comments_enabled || p.comment_count ? '<button type="button" class="ig-icon-btn" data-comment="' + esc(p.id) + '" aria-label="Comment">' + I.comment + '</button>' : '') +
      '<button type="button" class="ig-icon-btn" data-share="' + esc(p.id) + '" aria-label="Share">' + I.share + '</button>' +
      '<span class="ig-actions-spacer"></span>' +
      (p.instagram_url && safeHttpUrl(p.instagram_url) ? '<a class="ig-icon-btn" href="' + esc(safeHttpUrl(p.instagram_url)) + '" target="_blank" rel="noopener" aria-label="View on Instagram" title="View on Instagram">' + I.ig + '</a>' : '') +
    '</div>' +
    '<div class="ig-likes" data-likes="' + esc(p.id) + '">' + esc(likeLine(p)) + '</div>';
  }

  function eventChip(p) {
    if (!p.event_id || !p._event) return '';
    return '<a class="ig-event-chip" href="events.html#' + esc(p._event.slug) + '">' + I.calendar + '<span>' + esc(p._event.name) + '</span></a>';
  }

  function renderPost(p) {
    var caption = String(p.body || '');
    var long = caption.length > 140 || (caption.match(/\n/g) || []).length > 1;
    var comments = p.comment_count || 0;
    return '<article class="ig-post' + (p.media.length ? '' : ' ig-post--text') + (p.is_active === false ? ' is-hidden-post' : '') + '" id="post-' + esc(p.id) + '" data-post-id="' + esc(p.id) + '">' +
      headHtml(p) +
      (p.media.length ? mediaHtml(p) : textCard(p)) +
      '<div class="ig-post-body">' +
        actionsHtml(p) +
        (p.title && p.media.length ? '<h2 class="ig-post-title">' + esc(p.title) + '</h2>' : '') +
        (caption ? '<div class="ig-caption' + (long ? ' is-clamped' : '') + '"><a class="ig-handle" href="' + IG_PROFILE + '" target="_blank" rel="noopener">' + HANDLE + '</a> <span class="ig-caption-text">' + richText(caption) + '</span></div>' +
          (long ? '<button type="button" class="ig-link-btn ig-caption-more" data-more>more</button>' : '') : '') +
        (comments ? '<button type="button" class="ig-link-btn ig-view-comments" data-open-post="' + esc(p.id) + '">' + (comments === 1 ? 'View 1 comment' : 'View all ' + nf(comments) + ' comments') + '</button>' : '') +
        eventChip(p) +
        '<a class="ig-date" href="?post=' + esc(p.id) + '" data-open-post="' + esc(p.id) + '"><time datetime="' + esc(p.published_at) + '" title="' + esc(fullDateTime(p.published_at)) + '">' + esc(longAgo(p.published_at)) + '</time></a>' +
      '</div>' +
    '</article>';
  }

  // Posts with no photo (older text updates) get a branded card instead.
  function textCard(p) {
    return '<div class="ig-textcard"' + (p.title ? '' : ' aria-hidden="true"') + '><span class="ig-textcard-mark" aria-hidden="true">LACMS</span>' +
      (p.title ? '<h2 class="ig-textcard-title">' + esc(p.title) + '</h2>' : '') + '</div>';
  }

  function renderTile(p) {
    var first = p.media[0];
    var icon = p.media.length > 1 ? I.carousel : (first && (first.kind === 'video' || playsOnlyOnInstagram(p)) ? I.reel : '');
    var label = (p.title || String(p.body || '').slice(0, 90) || 'Post') + ', ' + longDate(p.published_at);
    var inner = first
      ? '<img src="' + esc(srcThumb(p._cover || first)) + '" alt="" loading="lazy" decoding="async">'
      : '<span class="ig-tile-text">' + esc(p.title || String(p.body || '').slice(0, 120)) + '</span>';
    return '<a class="ig-tile' + (first ? '' : ' ig-tile--text') + (p.is_active === false ? ' is-hidden-post' : '') + '" href="?post=' + esc(p.id) + '" data-open-post="' + esc(p.id) + '" aria-label="' + esc(label) + '">' +
      inner +
      (icon ? '<span class="ig-tile-icon">' + icon + '</span>' : '') +
      (p.pinned ? '<span class="ig-tile-pin">' + I.pin + '</span>' : '') +
      (S.manager && (p.is_active === false || isScheduled(p) || p.ig_missing_since) ? '<span class="ig-tile-badge">' + (p.is_active === false ? 'Hidden' : isScheduled(p) ? 'Scheduled' : 'Not on Instagram') + '</span>' : '') +
      '<span class="ig-tile-over" aria-hidden="true">' +
        (p.hide_like_count ? '' : '<span>' + I.heartFill + compact(totalLikes(p)) + '</span>') +
        '<span>' + I.commentFill + compact(p.comment_count || 0) + '</span>' +
      '</span>' +
    '</a>';
  }

  // ---- Carousels -------------------------------------------------------------------------------------------------
  function initMediaIn(container) {
    $$('[data-media]', container).forEach(function (m) {
      if (m._ig) return;
      m._ig = true;
      var track = $('.ig-track', m);
      var raf = 0;
      track.addEventListener('scroll', function () {
        if (raf) return;
        raf = requestAnimationFrame(function () { raf = 0; syncSlide(m); });
      }, { passive: true });
      $$('video', m).forEach(function (v) { videoObserver && videoObserver.observe(v); });
    });
  }
  function slideIndex(m) {
    var track = $('.ig-track', m);
    return Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
  }
  function syncSlide(m) {
    var track = $('.ig-track', m);
    var n = track.children.length;
    var i = Math.max(0, Math.min(n - 1, slideIndex(m)));
    if (m._i === i) return;
    m._i = i;
    var count = $('.ig-count', m);
    if (count) count.textContent = (i + 1) + '/' + n;
    var prev = $('.ig-nav--prev', m), next = $('.ig-nav--next', m);
    if (prev) prev.hidden = i === 0;
    if (next) next.hidden = i === n - 1;
    var dots = m.nextElementSibling && m.nextElementSibling.classList.contains('ig-dots') ? m.nextElementSibling : null;
    if (dots) $$('span', dots).forEach(function (d, k) { d.classList.toggle('is-on', k === i); });
    // Only the slide on screen plays.
    $$('video', m).forEach(function (v, k) {
      var slide = v.closest('.ig-slide');
      if (+slide.getAttribute('data-i') === i && m._visible) playVideo(v); else pauseVideo(v);
    });
  }
  function goSlide(m, dir) {
    var track = $('.ig-track', m);
    var i = slideIndex(m) + dir;
    i = Math.max(0, Math.min(track.children.length - 1, i));
    track.scrollTo({ left: i * track.clientWidth, behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  // ---- Videos ------------------------------------------------------------------------------------------------------
  var soundOn = false;
  // If a video turns out to be a different shape from its frame, show it whole rather than cropped.
  document.addEventListener('loadedmetadata', function (e) {
    var v = e.target;
    if (!v || !v.classList || !v.classList.contains('ig-video') || !v.videoWidth) return;
    var box = v.closest('.ig-media');
    if (!box || !box.clientHeight) return;
    var slide = v.closest('.ig-slide');
    v.classList.toggle('ig-fit', needsFit(v.videoWidth / v.videoHeight, box.clientWidth / box.clientHeight, !!slide && slide.getAttribute('data-i') === '0'));
  }, true);
  function ensureSrc(v) { if (!v.src && v.getAttribute('data-src')) { v.src = v.getAttribute('data-src'); } }
  function playVideo(v) {
    ensureSrc(v);
    v.muted = !soundOn;
    syncSoundBtn(v);
    var p = v.play();
    if (p && p.catch) p.catch(function () { /* autoplay blocked: poster stays */ });
    v.closest('.ig-slide').classList.remove('is-paused');
  }
  function pauseVideo(v) { if (!v.paused) v.pause(); }
  function stopAllVideos(container) { $$('video', container || document).forEach(pauseVideo); }
  function syncSoundBtn(v) {
    var b = $('.ig-sound', v.closest('.ig-slide'));
    if (!b) return;
    b.innerHTML = v.muted ? I.soundOff : I.soundOn;
    b.setAttribute('aria-label', v.muted ? 'Turn sound on' : 'Turn sound off');
  }
  var videoObserver = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      var v = e.target;
      var m = v.closest('[data-media]');
      if (!m) return;
      m._visible = e.isIntersecting && e.intersectionRatio >= 0.6;
      var slide = v.closest('.ig-slide');
      var current = +slide.getAttribute('data-i') === (m._i || 0);
      if (m._visible && current && !reduceMotion && !slide.classList.contains('is-user-paused')) playVideo(v); else pauseVideo(v);
    });
  }, { threshold: [0, 0.6] }) : null;

  // ---- Likes -------------------------------------------------------------------------------------------------------
  function toggleLike(id, forceLike, fromEl) {
    var p = findPost(id);
    if (!p) return;
    if (!S.isMember) {
      toast(S.session
        ? 'Only LACMS members can like posts.'
        : '<a href="login.html">Log in</a> as a LACMS member to like posts.');
      return;
    }
    var was = !!S.liked[id];
    if (forceLike && was) { burst(fromEl); return; }
    var now = !was;
    setLiked(p, now);
    if (now) burst(fromEl);
    var req = now
      ? supabaseClient.from('news_likes').insert({ post_id: id, member_id: S.session.user.id })
      : supabaseClient.from('news_likes').delete().eq('post_id', id).eq('member_id', S.session.user.id);
    Promise.resolve(req).then(function (r) {
      if (r.error && !/duplicate|23505/.test(r.error.message || r.error.code || '')) {
        setLiked(p, was);
        toast(friendlyError(r.error), true);
      }
    });
  }
  function setLiked(p, on) {
    if (!!S.liked[p.id] === on) return;
    if (on) S.liked[p.id] = true; else delete S.liked[p.id];
    p.like_count = Math.max(0, (p.like_count || 0) + (on ? 1 : -1));
    $$('[data-like="' + p.id + '"]').forEach(function (b) {
      b.classList.toggle('is-liked', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.setAttribute('aria-label', on ? 'Unlike' : 'Like');
      b.innerHTML = on ? I.heartFill : I.heart;
      if (on && !reduceMotion) { b.classList.remove('is-pop'); void b.offsetWidth; b.classList.add('is-pop'); }
    });
    $$('[data-likes="' + p.id + '"]').forEach(function (l) { l.textContent = likeLine(p); });
    renderStats();
  }
  function burst(fromEl) {
    var m = fromEl && fromEl.closest('[data-media]');
    var b = m && $('.ig-burst', m);
    if (!b || reduceMotion) return;
    b.classList.remove('is-on'); void b.offsetWidth; b.classList.add('is-on');
  }

  // ---- Share ---------------------------------------------------------------------------------------------------------
  function share(url, title) {
    if (navigator.share) {
      navigator.share({ title: title || 'LACMS News', url: url }).catch(function () {});
      return;
    }
    copyText(url).then(function () { toast('Link copied'); }, function () { window.prompt('Copy this link', url); });
  }
  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? resolve() : reject(); } catch (e) { reject(e); }
      ta.remove();
    });
  }

  // ---- Post menu (⋯) ----------------------------------------------------------------------------------------------------
  var menuEl = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
  function openMenu(btn, id) {
    closeMenu();
    var p = findPost(id);
    if (!p) return;
    var items = [];
    items.push(['copy', 'Copy link']);
    items.push(['open', 'Go to post']);
    if (p.instagram_url && safeHttpUrl(p.instagram_url)) items.push(['instagram', 'View on Instagram']);
    if (S.manager && window.LACMSNewsAdmin) items = items.concat(window.LACMSNewsAdmin.menuItems(p));
    menuEl = document.createElement('div');
    menuEl.className = 'ig-menu';
    menuEl.setAttribute('role', 'menu');
    menuEl.innerHTML = items.map(function (it) {
      return '<button type="button" role="menuitem" class="' + (it[2] ? 'is-' + it[2] : '') + '" data-menu-act="' + it[0] + '">' + esc(it[1]) + '</button>';
    }).join('') + '<button type="button" role="menuitem" data-menu-act="cancel">Cancel</button>';
    (btn.closest('dialog') || document.body).appendChild(menuEl);
    var r = btn.getBoundingClientRect();
    if (window.innerWidth > 640) {
      menuEl.style.top = Math.min(window.innerHeight - menuEl.offsetHeight - 8, r.bottom + 6) + 'px';
      menuEl.style.left = Math.max(8, r.right - menuEl.offsetWidth) + 'px';
    } else menuEl.classList.add('is-sheet');
    var first = $('button', menuEl);
    if (first) first.focus();
    menuEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-menu-act]');
      if (!b) return;
      var act = b.getAttribute('data-menu-act');
      closeMenu();
      btn.focus();
      if (act === 'copy') copyText(postUrl(id)).then(function () { toast('Link copied'); }, function () { window.prompt('Copy this link', postUrl(id)); });
      else if (act === 'open') openPost(id);
      else if (act === 'instagram') window.open(safeHttpUrl(p.instagram_url), '_blank', 'noopener');
      else if (window.LACMSNewsAdmin) window.LACMSNewsAdmin.menuAction(act, p);
    });
    menuEl.addEventListener('keydown', function (e) {
      var btns = $$('button', menuEl);
      var i = btns.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); btn.focus(); }
      else if (e.key === 'Tab') { closeMenu(); }
    });
  }

  // ---- Post viewer -------------------------------------------------------------------------------------------------------
  var modal = $('[data-ig-modal]');
  var modalPost = null;
  var pushedState = false;
  var replyTo = null;      // { id, name }

  function openPost(id, fromHistory) {
    var p = findPost(id);
    if (!p || !modal) return;
    if (!S.manager && (p.is_active === false || isScheduled(p))) return;
    stopAllVideos(el.feed);
    modalPost = p;
    replyTo = null;
    renderModal();
    if (!modal.open) {
      modal.showModal();
      document.documentElement.classList.add('ig-lock');
    }
    if (!fromHistory) {
      var url = '?post=' + encodeURIComponent(id);
      if (pushedState) history.replaceState({ igPost: id }, '', url);
      else { history.pushState({ igPost: id }, '', url); pushedState = true; }
    }
    document.title = (p.title || HANDLE + ' on LACMS News') + ' - LACMS';
    loadComments(p.id);
  }

  function closePost(fromHistory) {
    if (!modal || !modal.open) return;
    stopAllVideos(modal);
    modal.close();
  }
  if (modal) {
    modal.addEventListener('close', function () {
      document.documentElement.classList.remove('ig-lock');
      $('[data-ig-modal-body]', modal).innerHTML = '';
      var id = modalPost && modalPost.id;
      modalPost = null;
      document.title = 'News - LACMS';
      if (pushedState) { pushedState = false; history.back(); }
      else if (/[?&]post=/.test(window.location.search)) history.replaceState(null, '', window.location.pathname);
      var back = id && (document.getElementById('post-' + id) || $('[data-open-post="' + id + '"]'));
      if (back) { var f = back.querySelector ? (back.matches('a,button') ? back : $('a,button', back)) : null; if (f) f.focus({ preventScroll: true }); }
    });
    modal.addEventListener('click', function (e) { if (e.target === modal) closePost(); });
  }

  function neighbour(dir) {
    if (!modalPost) return null;
    var list = listCache.length ? listCache : visiblePosts();
    var i = list.indexOf(modalPost);
    if (i === -1) list = visiblePosts(), i = list.indexOf(modalPost);
    return list[i + dir] || null;
  }

  function renderModal() {
    var p = modalPost;
    var body = $('[data-ig-modal-body]', modal);
    var prev = neighbour(-1), next = neighbour(1);
    body.innerHTML =
      '<div class="ig-modal-card' + (p.media.length ? '' : ' ig-modal-card--text') + '">' +
        (p.media.length ? '<div class="ig-modal-media">' + mediaHtml(p, { modal: true }) + '</div>' : '<div class="ig-modal-media ig-modal-media--text">' + textCard(p) + '</div>') +
        '<section class="ig-modal-side" aria-label="Post details and comments">' +
          headHtml(p, true) +
          '<div class="ig-modal-scroll" data-modal-scroll>' +
            (p.title || p.body ? '<div class="ig-cmt ig-cmt--caption">' +
              '<span class="ig-avatar ig-avatar--sm"><img src="Media/ACMS%20Branding/logo.png" alt="" width="28" height="28"></span>' +
              '<div class="ig-cmt-main">' +
                (p.title ? '<p class="ig-modal-title">' + esc(p.title) + '</p>' : '') +
                '<p class="ig-cmt-text"><a class="ig-handle" href="' + IG_PROFILE + '" target="_blank" rel="noopener">' + HANDLE + '</a> ' + richText(p.body || '') + '</p>' +
                '<div class="ig-cmt-meta"><time datetime="' + esc(p.published_at) + '" title="' + esc(fullDateTime(p.published_at)) + '">' + esc(shortAgo(p.published_at)) + '</time></div>' +
              '</div></div>' : '') +
            eventChip(p) +
            '<div class="ig-comments" data-comments aria-live="polite"><p class="ig-muted ig-loading">Loading comments…</p></div>' +
          '</div>' +
          '<div class="ig-modal-foot">' +
            actionsHtml(p) +
            '<div class="ig-date"><time datetime="' + esc(p.published_at) + '" title="' + esc(fullDateTime(p.published_at)) + '">' + esc(longAgo(p.published_at)) + '</time></div>' +
            composerHtml(p) +
          '</div>' +
          '<div data-admin-slot></div>' +
        '</section>' +
      '</div>' +
      (prev ? '<button type="button" class="ig-modal-step ig-modal-step--prev" data-step="-1" aria-label="Previous post">' + I.prev + '</button>' : '') +
      (next ? '<button type="button" class="ig-modal-step ig-modal-step--next" data-step="1" aria-label="Next post">' + I.next + '</button>' : '');
    initMediaIn(body);
    var m = $('[data-media]', body);
    if (m) { m._visible = true; m._i = -1; syncSlide(m); }
    if (window.LACMSNewsAdmin && S.manager) window.LACMSNewsAdmin.decorateModal(p, $('[data-admin-slot]', body));
  }

  function composerHtml(p) {
    if (!p.comments_enabled) return '<p class="ig-muted ig-comments-off">Comments are turned off for this post.</p>';
    if (!S.isMember) {
      return '<p class="ig-locked">' + I.lock + '<span>' + (S.session ? 'Only LACMS members can comment.' : '<a href="login.html">Log in</a> as a LACMS member to see members\' comments and join in.') + '</span></p>';
    }
    return '<form class="ig-cmt-form" data-cmt-form>' +
      '<div class="ig-replying" data-replying hidden></div>' +
      '<label class="visually-hidden" for="ig-cmt-input">Add a comment</label>' +
      '<textarea id="ig-cmt-input" class="ig-cmt-input" rows="1" maxlength="2200" placeholder="Add a comment…" required></textarea>' +
      '<button type="submit" class="ig-link-btn ig-cmt-post" disabled>Post</button>' +
    '</form>';
  }

  // ---- Comments ------------------------------------------------------------------------------------------------------
  function loadComments(postId) {
    return Promise.resolve(supabaseClient.from('news_comments').select('*').eq('post_id', postId)
      .order('created_at', { ascending: true })).then(function (r) {
      if (r.error) { S.comments[postId] = []; renderComments(postId, r.error); return; }
      S.comments[postId] = r.data || [];
      renderComments(postId);
    }).catch(function (err) { renderComments(postId, err); });
  }

  function renderComments(postId, err) {
    if (!modalPost || modalPost.id !== postId) return;
    var box = $('[data-comments]', modal);
    if (!box) return;
    if (err) { box.innerHTML = '<p class="ig-muted">' + esc(friendlyError(err)) + '</p>'; return; }
    var rows = S.comments[postId] || [];
    var top = rows.filter(function (c) { return !c.parent_id; });
    var replies = {};
    rows.forEach(function (c) { if (c.parent_id) (replies[c.parent_id] = replies[c.parent_id] || []).push(c); });
    var hiddenCount = Math.max(0, (modalPost.comment_count || 0) - rows.length);
    var html = top.map(function (c) {
      var rs = replies[c.id] || [];
      return '<div class="ig-thread">' + commentHtml(c) +
        (rs.length ? '<button type="button" class="ig-link-btn ig-replies-toggle" data-replies="' + esc(c.id) + '" aria-expanded="false"><span class="ig-replies-line"></span>View replies (' + rs.length + ')</button>' +
          '<div class="ig-replies" id="replies-' + esc(c.id) + '" hidden>' + rs.map(commentHtml).join('') + '</div>' : '') +
      '</div>';
    }).join('');
    if (!rows.length && !hiddenCount) html = '<p class="ig-muted ig-no-comments">' + (modalPost.comments_enabled ? 'No comments yet.' + (S.isMember ? ' Start the conversation.' : '') : '') + '</p>';
    if (hiddenCount && !S.isMember) {
      html += '<p class="ig-locked ig-locked--inline">' + I.lock + '<span>' + plural(hiddenCount, 'more comment is', 'more comments are') + ' from members. ' +
        (S.session ? '' : '<a href="login.html">Log in</a> to read them.') + '</span></p>';
    }
    box.innerHTML = html;
  }

  function commentHtml(c) {
    var ig = c.source === 'instagram';
    var mine = S.session && c.member_id === S.session.user.id;
    var name = c.author_name || 'Member';
    var nameHtml = ig
      ? '<a class="ig-handle" href="https://www.instagram.com/' + encodeURIComponent(name) + '/" target="_blank" rel="noopener nofollow">' + esc(name) + '</a>'
      : '<span class="ig-handle">' + esc(name) + '</span>';
    var initial = esc((name.replace(/^[^A-Za-z0-9]+/, '').charAt(0) || '?').toUpperCase());
    var hue = 0; for (var i = 0; i < name.length; i++) hue = (hue * 31 + name.charCodeAt(i)) % 360;
    return '<div class="ig-cmt" data-cmt="' + esc(c.id) + '">' +
      '<span class="ig-avatar ig-avatar--sm ig-avatar--initial" style="--h:' + hue + '" aria-hidden="true">' + initial + '</span>' +
      '<div class="ig-cmt-main">' +
        '<p class="ig-cmt-text">' + nameHtml + (ig ? ' <span class="ig-src" title="Comment from Instagram">' + I.ig + '<span class="visually-hidden">(from Instagram)</span></span>' : '') + ' ' + richText(c.body) + '</p>' +
        '<div class="ig-cmt-meta">' +
          '<time datetime="' + esc(c.created_at) + '" title="' + esc(fullDateTime(c.created_at)) + '">' + esc(shortAgo(c.created_at)) + '</time>' +
          (c.ig_like_count ? '<span>' + plural(c.ig_like_count, 'like', 'likes') + '</span>' : '') +
          (S.isMember && modalPost && modalPost.comments_enabled ? '<button type="button" class="ig-link-btn" data-reply="' + esc(c.parent_id || c.id) + '" data-reply-name="' + esc(name) + '">Reply</button>' : '') +
          (mine || S.manager ? '<button type="button" class="ig-link-btn ig-danger" data-del-cmt="' + esc(c.id) + '">Delete</button>' : '') +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function setReply(id, name) {
    var form = $('[data-cmt-form]', modal);
    if (!form) return;
    var bar = $('[data-replying]', form);
    var input = $('.ig-cmt-input', form);
    if (!id) { replyTo = null; bar.hidden = true; bar.innerHTML = ''; return; }
    replyTo = { id: id, name: name };
    bar.hidden = false;
    bar.innerHTML = '<span>Replying to <strong>' + esc(name) + '</strong></span><button type="button" class="ig-icon-btn" data-cancel-reply aria-label="Cancel reply">' + I.close + '</button>';
    var mention = '@' + name.replace(/\s+/g, '') + ' ';
    if (input.value.indexOf(mention) !== 0) input.value = mention + input.value;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new Event('input'));
  }

  function submitComment(form) {
    var p = modalPost;
    var input = $('.ig-cmt-input', form);
    var btn = $('.ig-cmt-post', form);
    var text = input.value.trim();
    if (!text || !p) return;
    btn.disabled = true;
    input.disabled = true;
    var row = { post_id: p.id, member_id: S.session.user.id, author_name: S.memberName, body: text };
    if (replyTo) row.parent_id = replyTo.id;
    Promise.resolve(supabaseClient.from('news_comments').insert(row).select().single()).then(function (r) {
      input.disabled = false;
      if (r.error) { btn.disabled = false; toast(friendlyError(r.error), true); return; }
      input.value = '';
      input.style.height = '';
      setReply(null);
      (S.comments[p.id] = S.comments[p.id] || []).push(r.data);
      p.comment_count = (p.comment_count || 0) + 1;
      renderComments(p.id);
      if (r.data.parent_id) openReplies(r.data.parent_id);
      var added = $('[data-cmt="' + r.data.id + '"]', modal);
      if (added) { added.classList.add('is-new'); added.scrollIntoView({ block: 'nearest' }); }
      refreshPostCard(p);
    });
  }

  function openReplies(id) {
    var box = document.getElementById('replies-' + id);
    var t = $('[data-replies="' + id + '"]', modal);
    if (!box || !t) return;
    box.hidden = false;
    t.setAttribute('aria-expanded', 'true');
    t.lastChild.textContent = 'Hide replies';
  }

  function deleteComment(id) {
    var p = modalPost;
    if (!p || !window.confirm('Delete this comment?')) return;
    Promise.resolve(supabaseClient.from('news_comments').delete().eq('id', id)).then(function (r) {
      if (r.error) { toast(friendlyError(r.error), true); return; }
      var rows = S.comments[p.id] || [];
      var removed = rows.filter(function (c) { return c.id === id || c.parent_id === id; }).length;
      S.comments[p.id] = rows.filter(function (c) { return c.id !== id && c.parent_id !== id; });
      p.comment_count = Math.max(0, (p.comment_count || 0) - removed);
      renderComments(p.id);
      refreshPostCard(p);
      toast('Comment deleted');
    });
  }

  function refreshPostCard(p) {
    var card = document.getElementById('post-' + p.id);
    if (card && card.closest('[data-ig-feed]')) {
      stopAllVideos(card);
      var tmp = document.createElement('div');
      tmp.innerHTML = renderPost(p);
      var fresh = tmp.firstChild;
      card.parentNode.replaceChild(fresh, card);
      initMediaIn(fresh);
    }
    var tile = $('.ig-tile[data-open-post="' + p.id + '"]', el.grid);
    if (tile) { var t2 = document.createElement('div'); t2.innerHTML = renderTile(p); tile.parentNode.replaceChild(t2.firstChild, tile); }
    renderStats();
  }

  // ---- Story viewer ----------------------------------------------------------------------------------------------------
  var story = $('[data-ig-story]');
  var SV = { h: null, i: 0, timer: 0, started: 0, elapsed: 0, paused: false, holding: false, raf: 0 };

  function openHighlight(id, fromHistory) {
    var list = visibleHighlights().filter(function (h) { return h.items.length; });
    var h = list.filter(function (x) { return x.id === id; })[0];
    if (!h || !story) return;
    stopAllVideos(document);
    SV.list = list;
    SV.h = h;
    SV.i = 0;
    if (!story.open) {
      story.showModal();
      document.documentElement.classList.add('ig-lock');
      if (!fromHistory) {
        history.pushState({ igHighlight: id }, '', '?highlight=' + encodeURIComponent(id));
        SV.pushed = true;
      }
    } else if (!fromHistory) {
      history.replaceState({ igHighlight: id }, '', '?highlight=' + encodeURIComponent(id));
    }
    renderStoryFrame();
  }

  function closeStory() { if (story && story.open) story.close(); }
  if (story) {
    story.addEventListener('close', function () {
      stopStoryTimer();
      var v = $('video', story);
      if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
      $('[data-ig-story-body]', story).innerHTML = '';
      document.documentElement.classList.remove('ig-lock');
      var id = SV.h && SV.h.id;
      SV.h = null;
      if (SV.pushed) { SV.pushed = false; history.back(); }
      else if (/[?&]highlight=/.test(window.location.search)) history.replaceState(null, '', window.location.pathname);
      renderHighlights();
      var b = id && $('[data-hl="' + id + '"]');
      if (b) b.focus({ preventScroll: true });
    });
  }

  function renderStoryFrame() {
    var h = SV.h, item = h.items[SV.i];
    var body = $('[data-ig-story-body]', story);
    var hIndex = SV.list.indexOf(h);
    var media = item.kind === 'video'
      ? '<video class="ig-story-media" playsinline preload="auto" src="' + esc(publicUrl(item.storage_path)) + '" poster="' + esc(publicUrl(item.thumb_path)) + '"></video>'
      : '<img class="ig-story-media" src="' + esc(publicUrl(item.storage_path)) + '" alt="' + esc(item.caption || (h.title + ' story ' + (SV.i + 1))) + '">';
    var link = item.link_url && safeHttpUrl(item.link_url);
    body.innerHTML =
      '<div class="ig-story-frame" data-story-frame>' +
        '<div class="ig-story-bg" style="background-image:url(\'' + esc(publicUrl(item.thumb_path)).replace(/'/g, '%27') + '\')" aria-hidden="true"></div>' +
        media +
        '<div class="ig-story-top">' +
          '<div class="ig-story-bars" aria-hidden="true">' + h.items.map(function (_, k) {
            return '<span class="ig-story-bar"><span class="ig-story-fill" style="transform:scaleX(' + (k < SV.i ? 1 : 0) + ')"></span></span>';
          }).join('') + '</div>' +
          '<div class="ig-story-head">' +
            '<span class="ig-avatar ig-avatar--sm"><img src="' + esc(highlightCover(h) || 'Media/ACMS%20Branding/logo.png') + '" alt=""></span>' +
            '<span class="ig-story-name">' + esc(h.title) + '</span>' +
            '<time class="ig-story-time" datetime="' + esc(item.posted_at) + '" title="' + esc(fullDateTime(item.posted_at)) + '">' + esc(shortAgo(item.posted_at)) + '</time>' +
            '<span class="ig-actions-spacer"></span>' +
            (item.kind === 'video' ? '<button type="button" class="ig-icon-btn ig-story-ctl" data-story-sound aria-label="' + (soundOn ? 'Turn sound off' : 'Turn sound on') + '">' + (soundOn ? I.soundOn : I.soundOff) + '</button>' : '') +
            '<button type="button" class="ig-icon-btn ig-story-ctl" data-story-pause aria-label="Pause">' + I.pause + '</button>' +
            '<button type="button" class="ig-icon-btn ig-story-ctl" data-story-close aria-label="Close stories">' + I.close + '</button>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="ig-story-tap ig-story-tap--prev" data-story-step="-1" aria-label="Previous story"></button>' +
        '<button type="button" class="ig-story-tap ig-story-tap--next" data-story-step="1" aria-label="Next story"></button>' +
        ((item.caption || link) ? '<div class="ig-story-bottom">' +
          (item.caption ? '<p class="ig-story-caption">' + richText(item.caption) + '</p>' : '') +
          (link ? '<a class="ig-story-link" href="' + esc(link) + '" target="_blank" rel="noopener">' + I.link + '<span>' + esc(item.link_label || new URL(link).hostname.replace(/^www\./, '')) + '</span></a>' : '') +
        '</div>' : '') +
        '<p class="visually-hidden" aria-live="polite">' + esc(h.title) + ', story ' + (SV.i + 1) + ' of ' + h.items.length + ', posted ' + esc(longDate(item.posted_at)) + '</p>' +
      '</div>' +
      (hIndex > 0 ? '<button type="button" class="ig-story-jump ig-story-jump--prev" data-story-jump="-1" aria-label="Previous highlight">' + I.prev + '</button>' : '') +
      (hIndex < SV.list.length - 1 ? '<button type="button" class="ig-story-jump ig-story-jump--next" data-story-jump="1" aria-label="Next highlight">' + I.next + '</button>' : '');
    SV.elapsed = 0;
    SV.paused = false;
    SV.waiting = true;
    var mediaEl = $('.ig-story-media', body);
    if (item.kind === 'video') {
      mediaEl.muted = !soundOn;
      mediaEl.addEventListener('loadedmetadata', function () { SV.duration = (mediaEl.duration && isFinite(mediaEl.duration) ? mediaEl.duration : (item.duration_s || 15)) * 1000; });
      mediaEl.addEventListener('playing', function () { SV.waiting = false; startStoryTimer(); });
      mediaEl.addEventListener('waiting', function () { SV.waiting = true; });
      mediaEl.addEventListener('ended', function () { stepStory(1); });
      mediaEl.addEventListener('error', function () { SV.waiting = false; SV.duration = STORY_IMAGE_MS; startStoryTimer(); });
      SV.duration = (item.duration_s || 15) * 1000;
      var pr = mediaEl.play();
      if (pr && pr.catch) pr.catch(function () { mediaEl.muted = true; mediaEl.play().catch(function () { SV.waiting = false; startStoryTimer(); }); });
    } else {
      SV.duration = STORY_IMAGE_MS;
      var ready = function () { SV.waiting = false; startStoryTimer(); };
      if (mediaEl.complete && mediaEl.naturalWidth) ready();
      else { mediaEl.addEventListener('load', ready); mediaEl.addEventListener('error', ready); }
    }
    preloadStory(1);
    if (SV.i === h.items.length - 1) markSeen(h);
  }
  function preloadStory(dir) {
    var item = SV.h.items[SV.i + dir];
    if (item && item.kind === 'image') { var im = new Image(); im.src = publicUrl(item.storage_path); }
  }
  function startStoryTimer() {
    stopStoryTimer();
    SV.started = performance.now() - SV.elapsed;
    var fill = $$('.ig-story-fill', story)[SV.i];
    var tick = function (now) {
      if (!SV.h) return;
      if (SV.paused || SV.holding || SV.waiting) { SV.started = now - SV.elapsed; SV.raf = requestAnimationFrame(tick); return; }
      var v = $('video.ig-story-media', story);
      SV.elapsed = v ? v.currentTime * 1000 : now - SV.started;
      var f = Math.min(1, SV.elapsed / SV.duration);
      if (fill) fill.style.transform = 'scaleX(' + f + ')';
      if (f >= 1 && !v) { stepStory(1); return; }
      SV.raf = requestAnimationFrame(tick);
    };
    SV.raf = requestAnimationFrame(tick);
  }
  function stopStoryTimer() { if (SV.raf) cancelAnimationFrame(SV.raf); SV.raf = 0; }
  function stepStory(dir) {
    stopStoryTimer();
    var n = SV.i + dir;
    if (n < 0) { if (!jumpHighlight(-1, true)) { SV.elapsed = 0; renderStoryFrame(); } return; }
    if (n >= SV.h.items.length) { markSeen(SV.h); if (!jumpHighlight(1)) closeStory(); return; }
    SV.i = n;
    renderStoryFrame();
  }
  function jumpHighlight(dir, toEnd) {
    var k = SV.list.indexOf(SV.h) + dir;
    if (k < 0 || k >= SV.list.length) return false;
    markSeen(SV.h);
    SV.h = SV.list[k];
    SV.i = toEnd ? SV.h.items.length - 1 : 0;
    history.replaceState({ igHighlight: SV.h.id }, '', '?highlight=' + encodeURIComponent(SV.h.id));
    var frame = $('[data-story-frame]', story);
    if (frame && !reduceMotion) { frame.classList.add(dir > 0 ? 'is-out-left' : 'is-out-right'); }
    setTimeout(renderStoryFrame, reduceMotion ? 0 : 160);
    return true;
  }
  function setStoryPaused(on) {
    SV.paused = on;
    var v = $('video.ig-story-media', story);
    if (v) { if (on) v.pause(); else v.play().catch(function () {}); }
    var b = $('[data-story-pause]', story);
    if (b) { b.innerHTML = on ? I.play : I.pause; b.setAttribute('aria-label', on ? 'Play' : 'Pause'); }
    story.classList.toggle('is-paused', on);
  }

  if (story) {
    story.addEventListener('click', function (e) {
      if (e.target === story) { closeStory(); return; }
      if (SV.suppressClick) { SV.suppressClick = false; e.preventDefault(); return; }
      var t;
      if ((t = e.target.closest('[data-story-close]'))) closeStory();
      else if ((t = e.target.closest('[data-story-pause]'))) setStoryPaused(!SV.paused);
      else if ((t = e.target.closest('[data-story-sound]'))) {
        soundOn = !soundOn;
        var v = $('video.ig-story-media', story);
        if (v) v.muted = !soundOn;
        t.innerHTML = soundOn ? I.soundOn : I.soundOff;
        t.setAttribute('aria-label', soundOn ? 'Turn sound off' : 'Turn sound on');
      }
      else if ((t = e.target.closest('[data-story-step]'))) stepStory(+t.getAttribute('data-story-step'));
      else if ((t = e.target.closest('[data-story-jump]'))) { stopStoryTimer(); jumpHighlight(+t.getAttribute('data-story-jump')); }
    });
    story.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); stepStory(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); stepStory(-1); }
      else if (e.key === ' ' || e.key === 'k') { if (!e.target.closest('a, [data-story-close], [data-story-sound]')) { e.preventDefault(); setStoryPaused(!SV.paused); } }
    });
    // Hold to pause; swipe down to close; swipe sideways for the next / previous highlight.
    var touch = null;
    story.addEventListener('pointerdown', function (e) {
      if (!e.target.closest('[data-story-frame]') || e.target.closest('a, .ig-story-ctl')) return;
      touch = { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId };
      SV.holdTimer = setTimeout(function () { SV.holding = true; story.classList.add('is-holding'); var v = $('video.ig-story-media', story); if (v) v.pause(); }, 220);
    });
    var endTouch = function (e) {
      clearTimeout(SV.holdTimer);
      var wasHolding = SV.holding;
      if (SV.holding) {
        SV.holding = false;
        story.classList.remove('is-holding');
        var v = $('video.ig-story-media', story);
        if (v && !SV.paused) v.play().catch(function () {});
      }
      if (!touch || e.pointerId !== touch.id) { touch = null; return; }
      var dx = e.clientX - touch.x, dy = e.clientY - touch.y;
      var frame = $('[data-story-frame]', story);
      if (frame) frame.style.transform = '';
      touch = null;
      if (dy > 90 && Math.abs(dy) > Math.abs(dx)) { SV.suppressClick = true; closeStory(); return; }
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { SV.suppressClick = true; stopStoryTimer(); if (!jumpHighlight(dx < 0 ? 1 : -1)) startStoryTimer(); return; }
      if (wasHolding) SV.suppressClick = true;
    };
    story.addEventListener('pointerup', endTouch);
    story.addEventListener('pointercancel', endTouch);
    story.addEventListener('pointermove', function (e) {
      if (!touch || e.pointerId !== touch.id) return;
      var dy = e.clientY - touch.y, dx = e.clientX - touch.x;
      if (Math.abs(dy) > 10 || Math.abs(dx) > 10) clearTimeout(SV.holdTimer);
      var frame = $('[data-story-frame]', story);
      if (frame && dy > 0 && Math.abs(dy) > Math.abs(dx)) frame.style.transform = 'translateY(' + dy + 'px) scale(' + Math.max(0.85, 1 - dy / 1200) + ')';
    });
    story.addEventListener('contextmenu', function (e) { if (e.target.closest('.ig-story-media, .ig-story-tap')) e.preventDefault(); });
    document.addEventListener('visibilitychange', function () {
      if (story.open && document.hidden && !SV.paused) setStoryPaused(true);
    });
  }

  // ---- Routing (?post=, ?highlight=, ?tag=) ---------------------------------------------------------------------------
  function routeFromUrl(initial) {
    var q = new URLSearchParams(window.location.search);
    var post = q.get('post'), hl = q.get('highlight'), tag = q.get('tag');
    if (initial && tag) {
      S.query = '#' + tag.replace(/^#/, '');
      if (el.search) el.search.value = S.query;
      renderList();
    }
    if (post) {
      if (story && story.open) { SV.pushed = false; closeStory(); }
      if (!modalPost || modalPost.id !== post) openPost(post, true);
    } else if (modal && modal.open) { pushedState = false; closePost(true); }
    if (hl) { if (!SV.h || SV.h.id !== hl) openHighlight(hl, true); }
    else if (story && story.open) { SV.pushed = false; closeStory(); }
  }
  window.addEventListener('popstate', function () {
    pushedState = !!(history.state && history.state.igPost) && pushedState;
    routeFromUrl(false);
  });

  // ---- Events ------------------------------------------------------------------------------------------------------------
  var lastTap = { t: 0, el: null };
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (menuEl && !t.closest('.ig-menu')) closeMenu();
    if (!root.contains(t) && !(modal && modal.contains(t))) return;
    var x;

    if ((x = t.closest('[data-admin]')) && window.LACMSNewsAdmin) { e.preventDefault(); window.LACMSNewsAdmin.action(x.getAttribute('data-admin'), x.getAttribute('data-id')); return; }
    if ((x = t.closest('[data-hl]'))) { openHighlight(x.getAttribute('data-hl')); return; }
    if ((x = t.closest('[data-view]'))) { setView(x.getAttribute('data-view')); return; }
    if ((x = t.closest('[data-year]'))) { S.year = x.getAttribute('data-year'); renderYears(); renderList(); return; }
    if ((x = t.closest('[data-clear-filters]'))) { S.year = ''; S.query = ''; if (el.search) el.search.value = ''; renderYears(); renderList(); return; }
    if ((x = t.closest('[data-tag]'))) {
      e.preventDefault();
      if (modal && modal.open) closePost();
      S.query = '#' + x.getAttribute('data-tag');
      if (el.search) el.search.value = S.query;
      renderList();
      (el.search || root).scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
      return;
    }
    if ((x = t.closest('[data-open-post]'))) {
      e.preventDefault();
      var pid = x.getAttribute('data-open-post');
      openPost(pid);
      // Tapping a cover post starts its video straight away, with sound: the tap is what allows it.
      var op = findPost(pid);
      if (op && op._cover && modal && modal.open) {
        var mv = $('[data-media] video', modal);
        if (mv) { soundOn = true; $$('video').forEach(function (v) { v.muted = false; syncSoundBtn(v); }); playVideo(mv); }
      }
      return;
    }
    if ((x = t.closest('[data-post-menu]'))) { e.stopPropagation(); openMenu(x, x.getAttribute('data-post-menu')); return; }
    if ((x = t.closest('[data-like]'))) { toggleLike(x.getAttribute('data-like'), false, x); return; }
    if ((x = t.closest('[data-comment]'))) {
      var id = x.getAttribute('data-comment');
      if (modal && modal.open && modalPost && modalPost.id === id) {
        var inp = $('.ig-cmt-input', modal);
        if (inp) inp.focus(); else { var lk = $('.ig-locked a', modal); if (lk) lk.focus(); }
      } else openPost(id);
      return;
    }
    if ((x = t.closest('[data-share]'))) { var sp = findPost(x.getAttribute('data-share')); share(postUrl(x.getAttribute('data-share')), sp && (sp.title || HANDLE + ' on LACMS News')); return; }
    if ((x = t.closest('[data-more]'))) { var cap = x.previousElementSibling; if (cap) cap.classList.remove('is-clamped'); x.remove(); return; }
    if ((x = t.closest('[data-slide]'))) { goSlide(x.closest('[data-media]'), +x.getAttribute('data-slide')); return; }
    if ((x = t.closest('[data-sound]'))) {
      soundOn = !soundOn;
      $$('video').forEach(function (v) { v.muted = !soundOn; syncSoundBtn(v); });
      return;
    }
    if ((x = t.closest('[data-step]'))) { var nb = neighbour(+x.getAttribute('data-step')); if (nb) openPost(nb.id); return; }
    if ((x = t.closest('[data-replies]'))) {
      var rid = x.getAttribute('data-replies');
      var box = document.getElementById('replies-' + rid);
      var open = box.hidden;
      box.hidden = !open;
      x.setAttribute('aria-expanded', open ? 'true' : 'false');
      x.lastChild.textContent = open ? 'Hide replies' : 'View replies (' + box.children.length + ')';
      return;
    }
    if ((x = t.closest('[data-reply]'))) { setReply(x.getAttribute('data-reply'), x.getAttribute('data-reply-name')); return; }
    if ((x = t.closest('[data-cancel-reply]'))) { setReply(null); return; }
    if ((x = t.closest('[data-del-cmt]'))) { deleteComment(x.getAttribute('data-del-cmt')); return; }
    if ((x = t.closest('[data-ig-modal-close]'))) { closePost(); return; }
    if ((x = t.closest('[data-ig-share-profile]'))) { share(window.location.origin + window.location.pathname, 'LACMS News'); return; }

    // Double-tap a photo to like it; single tap on a video pauses / plays it.
    var slide = t.closest('.ig-slide');
    if (slide && !t.closest('button, a')) {
      var now = Date.now();
      if (lastTap.el === slide && now - lastTap.t < 320) {
        clearTimeout(lastTap.timer);
        lastTap = { t: 0, el: null };
        var media = slide.closest('[data-media]');
        toggleLike(media.getAttribute('data-post'), true, slide);
        return;
      }
      lastTap = { t: now, el: slide };
      var vid = $('video', slide);
      if (vid) {
        lastTap.timer = setTimeout(function () {
          if (vid.paused) { slide.classList.remove('is-user-paused'); playVideo(vid); }
          else { slide.classList.add('is-user-paused', 'is-paused'); vid.pause(); }
        }, 330);
      }
    }
  });

  document.addEventListener('keydown', function (e) {
    var tr = e.target.closest && e.target.closest('.ig-track');
    if (tr && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      e.stopPropagation();
      goSlide(tr.closest('[data-media]'), e.key === 'ArrowLeft' ? -1 : 1);
      return;
    }
    if (modal && modal.open && !e.target.closest('textarea, input, select, [contenteditable]') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !(menuEl)) {
      var m = $('[data-media]', modal);
      var track = m && $('.ig-track', m);
      var n = track ? track.children.length : 0;
      var i = m ? slideIndex(m) : 0;
      var dir = e.key === 'ArrowLeft' ? -1 : 1;
      e.preventDefault();
      if (n > 1 && i + dir >= 0 && i + dir < n) goSlide(m, dir);
      else { var nb = neighbour(dir); if (nb) openPost(nb.id); }
    }
  }, true);

  if (modal) {
    modal.addEventListener('submit', function (e) {
      var f = e.target.closest('[data-cmt-form]');
      if (!f) return;
      e.preventDefault();
      submitComment(f);
    });
    modal.addEventListener('input', function (e) {
      if (!e.target.classList.contains('ig-cmt-input')) return;
      var ta = e.target;
      ta.style.height = 'auto';
      ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
      var b = $('.ig-cmt-post', ta.form);
      if (b) b.disabled = !ta.value.trim();
      if (replyTo && ta.value.indexOf('@') !== 0) setReply(null);
    });
    modal.addEventListener('keydown', function (e) {
      if (e.target.classList && e.target.classList.contains('ig-cmt-input') && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (e.target.value.trim()) submitComment(e.target.form);
      }
    });
  }

  if (el.search) {
    var st = 0;
    el.search.addEventListener('input', function () {
      clearTimeout(st);
      st = setTimeout(function () { S.query = el.search.value; renderList(); }, 150);
    });
    el.search.addEventListener('keydown', function (e) { if (e.key === 'Escape' && el.search.value) { e.preventDefault(); el.search.value = ''; S.query = ''; renderList(); } });
  }

  // Tabs: arrow keys move between them (WAI-ARIA tabs pattern).
  if (el.tabs) {
    el.tabs.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      var tabs = $$('[data-view]:not([hidden])', el.tabs);
      var i = tabs.indexOf(document.activeElement);
      if (i === -1) return;
      e.preventDefault();
      var n = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      n.focus();
      setView(n.getAttribute('data-view'));
    });
  }

  function setView(v) {
    if (v === S.view) return;
    S.view = v;
    try { localStorage.setItem('lacms-news-view', v === 'reels' ? 'feed' : v); } catch (e) { /* ignore */ }
    renderTabs();
    renderList();
  }
  // Phones always open on the grid, like an Instagram profile; on bigger screens the last choice is remembered.
  var onPhone = window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
  if (onPhone) S.view = 'grid';
  else try { var saved = localStorage.getItem('lacms-news-view'); if (saved === 'grid' || saved === 'feed') S.view = saved; } catch (e) { /* ignore */ }

  // Endless scroll, with the button as a fallback.
  if (el.more) {
    $('button', el.more).addEventListener('click', renderMore);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting && !el.more.hidden) renderMore();
      }, { rootMargin: '800px 0px' }).observe(el.more);
    }
  }

  // Related events: names for the chips (one small query, only if any post links an event).
  function loadEvents() {
    var ids = {};
    S.posts.forEach(function (p) { if (p.event_id) ids[p.event_id] = true; });
    var list = Object.keys(ids);
    if (!list.length || !hasClient) return Promise.resolve();
    return Promise.resolve(supabaseClient.from('site_events').select('id, slug, name').in('id', list)).then(function (r) {
      var by = {};
      (r.data || []).forEach(function (ev) { by[ev.id] = ev; });
      S.posts.forEach(function (p) { if (p.event_id && by[p.event_id]) p._event = by[p.event_id]; });
    }).catch(function () {});
  }

  // ---- What the admin script gets ------------------------------------------------------------------------------------------
  var API = {
    S: S, I: I, esc: esc, toast: toast, friendlyError: friendlyError, publicUrl: publicUrl, BUCKET: BUCKET,
    longDate: longDate, fullDateTime: fullDateTime, shortAgo: shortAgo, isScheduled: isScheduled, safeHttpUrl: safeHttpUrl,
    findPost: findPost, openPost: openPost, closePost: closePost, openHighlight: openHighlight, loadComments: loadComments,
    renderAll: renderAll, renderHighlights: renderHighlights, refreshPostCard: refreshPostCard,
    modalPost: function () { return modalPost; },
    // After a save: reload everything from the database and re-render, keeping the open post if there is one.
    reload: function (focusPostId) {
      return Promise.all([loadPosts(), loadHighlights()]).then(function () {
        S.posts.forEach(normalisePost);
        sortPosts();
        return Promise.all([loadLikes(), loadEvents()]);
      }).then(function () {
        renderAll();
        if (focusPostId && modal && modal.open && modalPost && modalPost.id === focusPostId) {
          var p = findPost(focusPostId);
          if (p) { modalPost = p; renderModal(); loadComments(p.id); } else closePost();
        }
      });
    },
    normaliseHighlight: normaliseHighlight
  };

  root.setAttribute('aria-busy', 'true');
  load();
})();
