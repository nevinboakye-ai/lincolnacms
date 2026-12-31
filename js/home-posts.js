// The home page carousel of chosen Instagram posts (index.html, next to "We've launched"; migration 155).
//
// Everyone
//   * Swipe through the posts the committee picked (touch, trackpad, mouse drag, the arrow buttons, the dots, or the
//     arrow keys once the carousel has focus). The first slide is The Founders film unless the committee changes it.
//   * Every slide keeps the post's own shape on a soft blurred backdrop of itself, so reels, square and portrait
//     photos and the 16:9 Founders film all sit in the same frame without being cropped.
//   * The video on screen plays by itself, muted, while the carousel is in view (not with reduced motion or data
//     saver on: then it waits for a tap). Swiping to another video starts that one, from the beginning, also when
//     you swipe back to one you've already watched. A sound button turns sound on,
//     and it stays on for the next videos; tap the video (or the pause button) to pause it. A slim slider along the
//     bottom of a video jumps to any point in it (drag, tap, or arrow keys). Posts with several
//     photos show how many there are and open in full on the News page.
//   * Under the frame: who posted it and when, View on Instagram, and a Comments button that slides the comments for
//     the post on screen open underneath (the same comments as the News page: ones copied from Instagram are shown to
//     everyone; ones written on the website are shown to, and can be written by, signed-in LACMS members only).
//
// Committee (anyone who can manage the News feed: Hub Access "News feed: post and edit")
//   * A "Choose posts" button next to the heading opens a picker: tap posts to add them (up to 10), reorder them with
//     the arrows or by dragging, then Save. Saving goes through news_set_home_posts(), which checks who you are.
//
// Fallbacks: until migration 155 has been run, or if no posts are chosen, it shows The Founders film on its own (found
// by data-post-id, or the newest post whose caption contains data-caption-match). If nothing loads at all, the
// whole section hides itself rather than showing an empty box.
(function () {
  'use strict';

  var root = document.querySelector('[data-home-posts]');
  if (!root) return;
  var section = root.closest('section') || root;

  var hasClient = typeof supabaseIsConfigured !== 'undefined' && supabaseIsConfigured && typeof supabaseClient !== 'undefined' && !!supabaseClient;
  if (!hasClient) { section.hidden = true; return; }

  var BUCKET = 'news-media';
  var HANDLE = 'lincolnacms';
  var IG_PROFILE = 'https://www.instagram.com/' + HANDLE + '/';
  var CREST = 'Media/ACMS%20Branding/logo.png';
  var MAX_POSTS = 10;
  var LIB_PAGE = 36;
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  var S = {
    posts: [], index: 0, post: null,
    ranked: false,          // migration 155 is in: the carousel can be chosen
    session: null, isMember: false, memberName: '', manager: false,
    comments: {}, loading: null, replyTo: null, open: false,
    sound: false,           // someone turned sound on: later videos play with sound too
    held: {},               // slide index -> paused by the person (don't restart it by itself)
    inView: false
  };
  // Autoplay (always muted to begin with) unless the person asked for less motion or less data.
  var autoplay = !reduceMotion && !(navigator.connection && navigator.connection.saveData);

  // ---- Helpers ------------------------------------------------------------------------------------------------
  function esc(str) {
    return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function $(sel, el) { return (el || root).querySelector(sel); }
  function $$(sel, el) { return Array.prototype.slice.call((el || root).querySelectorAll(sel)); }
  function publicUrl(path) { return path ? supabaseClient.storage.from(BUCKET).getPublicUrl(path).data.publicUrl : ''; }
  function safeHttpUrl(u) {
    if (!u) return '';
    try { var x = new URL(String(u || ''), window.location.href); return (x.protocol === 'https:' || x.protocol === 'http:') ? x.href : ''; }
    catch (e) { return ''; }
  }
  function nf(n) { return Number(n || 0).toLocaleString('en-GB'); }
  function plural(n, one, many) { return nf(n) + ' ' + (n === 1 ? one : many); }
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
  function longDate(iso) {
    var d = new Date(iso);
    return isNaN(d) ? '' : d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3) + ' ' + d.getFullYear();
  }
  function firstLine(p, fallback) {
    var line = String(p && p.body || '').trim().split('\n')[0].trim();
    return line || (p && p.title) || fallback || '';
  }
  function clip(text, n) { text = String(text || ''); return text.length > n ? text.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : text; }
  // Links, #tags (to the News page) and @handles (to Instagram), everything else escaped.
  function richText(text) {
    var out = '';
    var re = /(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])|(^|[^\w&])#([\p{L}\p{N}_]{1,60})|(^|[^\w.])@([A-Za-z0-9._]{1,30})/gu;
    var src = String(text || '');
    var last = 0, m;
    while ((m = re.exec(src))) {
      out += esc(src.slice(last, m.index));
      if (m[1]) {
        var u = safeHttpUrl(m[1]);
        out += u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener nofollow">' + esc(m[1]) + '</a>' : esc(m[1]);
      } else if (m[3]) {
        out += esc(m[2]) + '<a href="news.html?tag=' + encodeURIComponent(m[3].toLowerCase()) + '">#' + esc(m[3]) + '</a>';
      } else {
        out += esc(m[4]) + '<a href="https://www.instagram.com/' + encodeURIComponent(m[5]) + '/" target="_blank" rel="noopener nofollow">@' + esc(m[5]) + '</a>';
      }
      last = re.lastIndex;
    }
    return (out + esc(src.slice(last))).replace(/\n/g, '<br>');
  }
  function friendlyError(err) {
    var msg = (err && (err.message || err.error_description)) || '';
    if (/row-level security|permission|not allowed|only the committee/i.test(msg)) return 'You can\'t do that with this account.';
    if (/up to 10/i.test(msg)) return 'The carousel holds up to 10 posts.';
    if (/fetch|network/i.test(msg)) return 'Couldn\'t reach the server. Check your connection and try again.';
    return 'Something went wrong. Please try again.';
  }
  function cssUrl(u) { return u ? 'url(' + JSON.stringify(u) + ')' : ''; }
  function mediaOf(p) {
    return (p && p.news_media || []).slice().sort(function (a, b) { return (a.display_order || 0) - (b.display_order || 0); });
  }
  function videoOf(p) {
    var list = mediaOf(p);
    for (var i = 0; i < list.length; i++) if (list[i].kind === 'video') return list[i];
    return null;
  }
  function isLive(p) { return p && p.is_active !== false && (!p.published_at || new Date(p.published_at) <= new Date()); }
  function showable(p) { return isLive(p) && (mediaOf(p).length || String(p.body || '').trim()); }
  // Reels with licensed music come over from Instagram as their cover picture only (see js/news-feed.js).
  function playsOnlyOnInstagram(p) {
    var list = mediaOf(p);
    return p.post_type === 'reel' && list.length === 1 && list[0].kind === 'image' && /instagram\.com\/reels?\//i.test(String(p.instagram_url || '')) && !!safeHttpUrl(p.instagram_url);
  }
  // A licensed-music reel whose own video was added on the website: Instagram's cover (saved by the importer as
  // "<id>-thumb.jpg") plus the video. Shown as one video with that cover, the same rule as js/news-feed.js.
  function coverMode(p) {
    if (!/instagram\.com\/(?:[^\/]+\/)?(?:reels?|tv)\//i.test(String(p && p.instagram_url || ''))) return null;
    var cover = null, video = null;
    mediaOf(p).forEach(function (m) {
      if (!cover && m.kind === 'image' && /-thumb\.\w+$/.test(m.storage_path || '')) cover = m;
      if (!video && m.kind === 'video') video = m;
    });
    return cover && video ? { cover: cover, video: video } : null;
  }
  function slideMedia(p) {
    var cm = coverMode(p);
    return cm ? [cm.video] : mediaOf(p);
  }
  function postLink(p) { return 'news.html?post=' + encodeURIComponent(p.id); }

  var ICON = {
    play: '<svg class="i-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
    pause: '<svg class="i-pause" viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="3.8" height="14" rx="1.2" fill="currentColor"/><rect x="13.7" y="5" width="3.8" height="14" rx="1.2" fill="currentColor"/></svg>',
    muted: '<svg class="i-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor"/><path d="m22 9-6 6M16 9l6 6"/></svg>',
    sound: '<svg class="i-sound" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.6 5.4a9.5 9.5 0 0 1 0 13.2"/></svg>',
    prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>',
    stack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="7" width="14" height="14" rx="2.5"/><path d="M17 3H5.5A2.5 2.5 0 0 0 3 5.5V17"/></svg>',
    reel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="M3 8.5h18M8.5 3l3 5.5M14.5 3l3 5.5"/><path d="M10 12.2v5l4.2-2.5z" fill="currentColor" stroke="none"/></svg>',
    comment: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.7 11.6a8.4 8.4 0 0 1-12.3 7.5L3.3 20.7l1.6-4.9A8.4 8.4 0 1 1 20.7 11.6z"/></svg>',
    chevron: '<svg class="icon ff-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    ig: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="0.6" fill="currentColor"/></svg>',
    lock: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    close: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    up: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>',
    down: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    grip: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>',
    edit: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 14v7M14 17.5h7"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>'
  };

  // ---- Loading ------------------------------------------------------------------------------------------------
  var MEDIA = 'news_media(kind, storage_path, thumb_path, width, height, alt_text, display_order)';
  var SELECT = 'id, title, body, post_type, aspect, is_active, instagram_url, comment_count, comments_enabled, published_at, ' + MEDIA;

  // The chosen posts, in order. Resolves to null when migration 155 hasn't been run (no home_rank column yet).
  function loadChosen() {
    return Promise.resolve(supabaseClient.from('news_posts').select(SELECT + ', home_rank')
      .not('home_rank', 'is', null).order('home_rank', { ascending: true }).limit(MAX_POSTS)).then(function (r) {
      if (!r || r.error) return null;
      S.ranked = true;
      return (r.data || []).filter(showable);
    }).catch(function () { return null; });
  }

  // Before migration 155 (or with nothing chosen): The Founders film on its own, as the page had it before.
  function loadFounders() {
    var id = root.getAttribute('data-post-id');
    var match = (root.getAttribute('data-caption-match') || '').replace(/[%_]/g, '');
    var byId = id
      ? Promise.resolve(supabaseClient.from('news_posts').select(SELECT).eq('id', id).maybeSingle()).then(function (r) { return r && !r.error ? r.data : null; })
      : Promise.resolve(null);
    return byId.then(function (p) {
      if ((p && videoOf(p) && isLive(p)) || !match) return p && isLive(p) ? [p] : [];
      return Promise.resolve(supabaseClient.from('news_posts').select(SELECT).ilike('body', '%' + match + '%')
        .order('published_at', { ascending: false }).limit(5)).then(function (r) {
        var rows = (r && !r.error && r.data) || [];
        for (var i = 0; i < rows.length; i++) if (videoOf(rows[i]) && isLive(rows[i])) return [rows[i]];
        return [];
      });
    });
  }

  function loadPosts() {
    return loadChosen().then(function (rows) { return rows && rows.length ? rows : loadFounders(); });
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

  // ---- Slides -------------------------------------------------------------------------------------------------
  function slideHtml(p, i, n) {
    var cm = coverMode(p);
    var list = slideMedia(p);
    var first = list[0];
    var title = firstLine(p, 'Post from @' + HANDLE);
    var label = (n > 1 ? (i + 1) + ' of ' + n + ': ' : '') + clip(title, 90);
    var inner, badge = '';

    if (!first) {
      inner = '<a class="hp-text" href="' + esc(postLink(p)) + '" draggable="false"><span class="hp-text-mark" aria-hidden="true">“</span>' +
        '<span class="hp-text-body">' + esc(clip(String(p.body || '').trim(), 260)) + '</span>' +
        '<span class="hp-text-cta">Read on News</span></a>';
    } else if (first.kind === 'video') {
      var poster = cm ? publicUrl(cm.cover.storage_path) : publicUrl(first.thumb_path);
      inner = '<div class="hp-bg" data-bg="' + esc(cm ? publicUrl(cm.cover.thumb_path) : poster) + '" aria-hidden="true"></div>' +
        '<video class="hp-video" muted loop playsinline preload="none" disablepictureinpicture disableremoteplayback ' +
          'data-poster="' + esc(poster) + '" aria-label="' + esc(first.alt_text || title) + '">' +
          '<source data-src="' + esc(publicUrl(first.storage_path)) + '" type="video/mp4">' +
        '</video>' +
        '<button type="button" class="ff-play hp-play" data-hp-play aria-label="Play video: ' + esc(clip(title, 80)) + '">' +
          '<span class="ff-play-ring" aria-hidden="true"></span>' + ICON.play +
        '</button>' +
        '<div class="hp-vctl">' +
          '<button type="button" class="hp-vbtn" data-hp-pause aria-label="Pause video">' + ICON.pause + ICON.play + '</button>' +
          '<button type="button" class="hp-vbtn hp-vsound" data-hp-sound aria-pressed="false" aria-label="Turn sound on">' + ICON.muted + ICON.sound + '<span class="hp-vlabel" aria-hidden="true">Tap for sound</span></button>' +
        '</div>' +
        '<div class="hp-scrub" role="slider" tabindex="0" aria-label="Video position" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0" aria-valuetext="0:00">' +
          '<div class="hp-progress"><span class="hp-fill"></span><span class="hp-thumb"></span></div>' +
          '<span class="hp-time" aria-hidden="true"></span>' +
        '</div>';
    } else if (playsOnlyOnInstagram(p)) {
      // A reel with licensed music: Instagram gives us its cover but no video file, so it plays over there.
      inner = '<div class="hp-bg" data-bg="' + esc(publicUrl(first.thumb_path)) + '" aria-hidden="true"></div>' +
        '<a class="hp-photo" href="' + esc(safeHttpUrl(p.instagram_url)) + '" target="_blank" rel="noopener" draggable="false" aria-label="Play this reel on Instagram">' +
          '<img class="hp-img" data-src="' + esc(publicUrl(first.storage_path)) + '" alt="' + esc(first.alt_text || '') + '" draggable="false" decoding="async">' +
          '<span class="ff-play hp-play is-link" aria-hidden="true"><span class="ff-play-ring"></span>' + ICON.play + '</span>' +
          '<span class="hp-ig-cta">' + ICON.ig + 'Play on Instagram</span>' +
        '</a>';
    } else {
      inner = '<div class="hp-bg" data-bg="' + esc(publicUrl(first.thumb_path)) + '" aria-hidden="true"></div>' +
        '<a class="hp-photo" href="' + esc(postLink(p)) + '" draggable="false" aria-label="Open this post on the News page">' +
          '<img class="hp-img" data-src="' + esc(publicUrl(first.storage_path)) + '" alt="' + esc(first.alt_text || '') + '" draggable="false" decoding="async"' +
          (first.width && first.height ? ' width="' + first.width + '" height="' + first.height + '"' : '') + '>' +
        '</a>';
    }
    if (list.length > 1) {
      badge = '<a class="hp-badge" href="' + esc(postLink(p)) + '" draggable="false">' + ICON.stack + '<span>' + list.length + '</span><span class="visually-hidden"> photos and videos. See them all on the News page</span></a>';
    } else if (p.post_type === 'reel') {
      badge = '<span class="hp-badge is-static" aria-hidden="true">' + ICON.reel + '<span>Reel</span></span>';
    }
    return '<div class="hp-slide' + (first ? '' : ' is-text') + '" role="group" aria-roledescription="slide" aria-label="' + esc(label) + '" data-hp-slide="' + i + '">' +
      inner + badge + '</div>';
  }

  function render() {
    var n = S.posts.length;
    var many = n > 1;
    root.classList.toggle('hp-many', many);
    root.innerHTML =
      '<div class="ff-frame hp-stage"' + (many ? ' role="region" aria-roledescription="carousel" aria-label="Posts from our Instagram"' : '') + '>' +
        '<div class="hp-track" data-hp-track' + (many ? ' tabindex="0" aria-label="Posts from our Instagram. Use the arrow keys to move between posts."' : '') + '>' +
          S.posts.map(function (p, i) { return slideHtml(p, i, n); }).join('') +
        '</div>' +
        (many ?
          '<button type="button" class="hp-nav hp-prev" data-hp-prev aria-label="Previous post">' + ICON.prev + '</button>' +
          '<button type="button" class="hp-nav hp-next" data-hp-next aria-label="Next post">' + ICON.next + '</button>' +
          '<div class="hp-count" aria-hidden="true"><span data-hp-count>1</span> / ' + n + '</div>' +
          '<div class="hp-dots" data-hp-dots>' + S.posts.map(function (p, i) {
            return '<button type="button" class="hp-dot" data-hp-dot="' + i + '" aria-label="Go to post ' + (i + 1) + ' of ' + n + '"><span></span></button>';
          }).join('') + '</div>' : '') +
      '</div>' +
      '<div class="hp-meta" data-hp-meta></div>' +
      '<div class="ff-panel" id="ff-comments" data-ff-panel role="region" aria-label="Comments" inert>' +
        '<div class="ff-panel-inner">' +
          '<div class="ff-panel-body">' +
            '<div class="ff-comments" data-ff-list aria-live="polite"></div>' +
            '<div class="ff-compose" data-ff-compose></div>' +
            '<a class="ff-panel-ig" data-ff-panel-ig href="#" target="_blank" rel="noopener" hidden>' + ICON.ig + '<span>See this post on Instagram</span></a>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<p class="visually-hidden" aria-live="polite" data-hp-status></p>';
    root.removeAttribute('aria-busy');
    S.index = -1;
    wireTrack();
    setActive(0, true);
    watchVisibility();
    maybeHint();
  }

  // Load the picture, backdrop and video of a slide only when it's on screen or next to it.
  function hydrate(i) {
    var slide = $('[data-hp-slide="' + i + '"]');
    if (!slide || slide.hasAttribute('data-ready')) return;
    slide.setAttribute('data-ready', '');
    var bg = $('.hp-bg', slide);
    if (bg) bg.style.backgroundImage = cssUrl(bg.getAttribute('data-bg'));
    var img = $('.hp-img', slide);
    if (img) {
      img.addEventListener('load', function () { slide.classList.add('is-loaded'); });
      img.src = img.getAttribute('data-src');
      if (img.complete) slide.classList.add('is-loaded');
    }
    var video = $('.hp-video', slide);
    if (video) {
      var src = $('source', video);
      video.poster = video.getAttribute('data-poster');
      src.src = src.getAttribute('data-src');
      video.preload = 'metadata';
      video.load();
      slide.classList.add('is-loaded');
      wireVideo(slide, video);
    }
  }

  function clock(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    return Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2);
  }

  // The slider along the bottom of a video: shows how far through it is, and can be dragged or tapped to jump to any
  // point (arrow keys move 5 seconds). It catches its own pointer, so dragging it never swipes to another post.
  function wireScrub(slide, video) {
    var scrub = $('.hp-scrub', slide);
    var time = $('.hp-time', slide);
    var dragging = false, wasPlaying = false;
    function show(t) {
      var d = video.duration || 0;
      var p = d ? Math.max(0, Math.min(1, t / d)) : 0;
      scrub.style.setProperty('--p', p);
      scrub.setAttribute('aria-valuemax', String(Math.round(d)));
      scrub.setAttribute('aria-valuenow', String(Math.round(t)));
      scrub.setAttribute('aria-valuetext', clock(t) + ' of ' + clock(d));
      time.textContent = clock(t) + ' / ' + clock(d);
    }
    function at(e) {
      var r = scrub.getBoundingClientRect();
      return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (video.duration || 0);
    }
    function seek(t) {
      if (!video.duration) return;
      if (dragging && typeof video.fastSeek === 'function') video.fastSeek(t); else video.currentTime = t;
      show(t);
    }
    video.addEventListener('timeupdate', function () { if (!dragging) show(video.currentTime); });
    video.addEventListener('loadedmetadata', function () { show(video.currentTime); });
    scrub.addEventListener('pointerdown', function (e) {
      if (!video.duration || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      wasPlaying = !video.paused;
      scrub.classList.add('is-dragging');
      try { scrub.setPointerCapture(e.pointerId); } catch (err) {}
      seek(at(e));
    });
    scrub.addEventListener('pointermove', function (e) {
      if (dragging) { e.stopPropagation(); seek(at(e)); }
    });
    function end(e) {
      if (!dragging) return;
      dragging = false;
      scrub.classList.remove('is-dragging');
      video.currentTime = at(e);
      if (wasPlaying && video.paused) { var pr = video.play(); if (pr && pr.catch) pr.catch(function () {}); }
    }
    scrub.addEventListener('pointerup', end);
    scrub.addEventListener('pointercancel', function () { dragging = false; scrub.classList.remove('is-dragging'); });
    // Don't let a tap on the slider count as a tap on the video (which pauses it) or open anything.
    scrub.addEventListener('click', function (e) { e.stopPropagation(); });
    scrub.addEventListener('keydown', function (e) {
      if (!video.duration) return;
      var step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
      var t = null;
      if (step) t = video.currentTime + step;
      else if (e.key === 'Home') t = 0;
      else if (e.key === 'End') t = video.duration - 0.1;
      if (t === null) return;
      e.preventDefault();
      e.stopPropagation();
      seek(Math.max(0, Math.min(video.duration - 0.1, t)));
    });
    return show;
  }

  function wireVideo(slide, video) {
    var pauseBtn = $('[data-hp-pause]', slide);
    function sync() {
      var playing = !video.paused && !video.ended;
      slide.classList.toggle('is-playing', playing);
      slide.classList.toggle('has-started', video.currentTime > 0 || playing);
      pauseBtn.setAttribute('aria-label', playing ? 'Pause video' : 'Play video');
      pauseBtn.classList.toggle('is-paused', !playing);
    }
    ['play', 'playing', 'pause', 'ended', 'seeked'].forEach(function (ev) { video.addEventListener(ev, sync); });
    slide._hpShow = wireScrub(slide, video);
    video.addEventListener('error', function () { slide.classList.add('has-error'); }, true);
    video.muted = !S.sound;
    syncSound();
  }

  function activeVideo() {
    var slide = $('[data-hp-slide="' + S.index + '"]');
    return slide ? $('.hp-video', slide) : null;
  }

  // Start the video on screen, if it should be playing. Falls back to muted if the browser won't play sound yet.
  function playActive() {
    var v = activeVideo();
    if (!v || !S.inView || document.hidden || S.held[S.index]) return;
    var slide = v.closest('[data-hp-slide]');
    if (!autoplay && !slide.classList.contains('has-started')) return;
    slide.classList.add('is-auto');
    v.muted = !S.sound;
    var pr = v.play();
    if (pr && pr.catch) pr.catch(function () {
      if (!v.muted) {
        // Sound was on but the browser needs a tap first: carry on muted.
        S.sound = false; syncSound(); v.muted = true;
        var again = v.play();
        if (again && again.catch) again.catch(function () { slide.classList.remove('is-auto'); });
      } else {
        slide.classList.remove('is-auto');   // autoplay blocked: show the big play button
      }
    });
  }

  function pauseAll(except) {
    $$('.hp-video').forEach(function (v) { if (v !== except && !v.paused) v.pause(); });
  }

  function syncSound() {
    $$('.hp-video').forEach(function (v) { v.muted = !S.sound; });
    $$('[data-hp-sound]').forEach(function (b) {
      b.setAttribute('aria-pressed', S.sound ? 'true' : 'false');
      b.setAttribute('aria-label', S.sound ? 'Turn sound off' : 'Turn sound on');
      b.classList.toggle('is-on', S.sound);
    });
  }

  function togglePause() {
    var v = activeVideo();
    if (!v) return;
    var slide = v.closest('[data-hp-slide]');
    if (v.paused) {
      S.held[S.index] = false;
      slide.classList.remove('is-held');
      slide.classList.add('has-started');
      playActive();
    } else {
      S.held[S.index] = true;
      slide.classList.add('is-held');
      v.pause();
    }
  }

  function watchVisibility() {
    var stage = $('.hp-stage');
    if (!stage) return;
    if (!('IntersectionObserver' in window)) { S.inView = true; playActive(); return; }
    var io = new IntersectionObserver(function (entries) {
      S.inView = entries[0].isIntersecting;
      if (S.inView) playActive(); else pauseAll();
    }, { threshold: 0.5 });
    io.observe(stage);
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) pauseAll(); else playActive();
  });

  function setActive(i, initial) {
    var n = S.posts.length;
    i = Math.max(0, Math.min(n - 1, i));
    if (i === S.index) return;
    var was = S.index;
    S.index = i;
    S.post = S.posts[i];
    hydrate(i); hydrate(i + 1); hydrate(i - 1);

    // Pause whatever was playing on the slide we left, and start the one we arrived at.
    pauseAll(activeVideo());
    S.held[i] = false;
    var arrived = $('[data-hp-slide="' + i + '"]');
    if (arrived) arrived.classList.remove('is-held');
    // Coming back to a video starts it again from the beginning.
    var again = activeVideo();
    if (again && was !== -1 && again.currentTime > 0) {
      try { again.currentTime = 0; } catch (e) {}
      if (arrived._hpShow) arrived._hpShow(0);
    }
    playActive();
    $$('[data-hp-slide]').forEach(function (s, k) {
      var on = k === i;
      s.classList.toggle('is-active', on);
      s.setAttribute('aria-hidden', on ? 'false' : 'true');
      $$('a, button, video', s).forEach(function (f) { if (on) f.removeAttribute('tabindex'); else f.setAttribute('tabindex', '-1'); });
      $$('.hp-scrub', s).forEach(function (f) { f.setAttribute('tabindex', on ? '0' : '-1'); });
    });
    $$('[data-hp-dot]').forEach(function (d, k) {
      if (k === i) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
    });
    var count = $('[data-hp-count]');
    if (count) count.textContent = String(i + 1);
    var prev = $('[data-hp-prev]'), next = $('[data-hp-next]');
    if (prev) prev.disabled = i === 0;
    if (next) next.disabled = i === n - 1;

    S.replyTo = null;
    renderMeta();
    if (S.open) loadComments(); else $('[data-ff-list]').innerHTML = '';
    if (!initial && was !== -1) {
      var status = $('[data-hp-status]');
      if (status) status.textContent = 'Post ' + (i + 1) + ' of ' + n + ': ' + clip(firstLine(S.post), 90);
    }
  }

  function renderMeta() {
    var p = S.post;
    var caption = String(p.body || '').trim();
    var title = firstLine(p);
    var count = p.comment_count || 0;
    var igUrl = safeHttpUrl(p.instagram_url);
    var textOnly = !mediaOf(p).length;
    var meta = $('[data-hp-meta]');
    meta.innerHTML =
      '<div class="ff-bar">' +
        '<div class="ff-who">' +
          '<img class="ff-crest" src="' + CREST + '" alt="" width="36" height="36" loading="lazy">' +
          '<div class="ff-who-text">' +
            '<a class="ff-handle" href="' + IG_PROFILE + '" target="_blank" rel="noopener">' + HANDLE + '</a>' +
            '<time class="ff-date" datetime="' + esc(p.published_at) + '">' + esc(longDate(p.published_at)) + '</time>' +
          '</div>' +
        '</div>' +
        '<div class="ff-actions">' +
          (igUrl ? '<a class="ff-ghost" href="' + esc(igUrl) + '" target="_blank" rel="noopener">' + ICON.ig + '<span>View on Instagram</span></a>' : '') +
          '<button type="button" class="ff-toggle" data-ff-toggle aria-expanded="' + (S.open ? 'true' : 'false') + '" aria-controls="ff-comments">' +
            ICON.comment + '<span>Comments</span><span class="ff-count" data-ff-count' + (count ? '' : ' hidden') + '>' + (count ? nf(count) : '') + '</span>' + ICON.chevron +
          '</button>' +
        '</div>' +
      '</div>' +
      // The caption always takes the same room (two lines), so swiping doesn't make the page below jump.
      '<div class="ff-caption">' +
        // A text update already shows its words in the frame, so it isn't repeated here.
        (textOnly ? '<p class="ff-caption-short"></p>' :
        '<p class="ff-caption-short" data-ff-cap-short>' + richText(clip(title, 90)) + (caption.length > title.length || title.length > 90 ? ' <button type="button" class="ff-link ff-more" data-ff-more>more</button>' : '') + '</p>') +
        (caption && !textOnly ? '<p class="ff-caption-full" data-ff-cap-full hidden>' + richText(caption) + '</p>' : '') +
      '</div>';
    meta.classList.remove('is-swapping');
    if (!reduceMotion) { void meta.offsetWidth; meta.classList.add('is-swapping'); }
    $('[data-ff-panel]').setAttribute('aria-label', 'Comments on ' + clip(title || 'this post', 60));
    var panelIg = $('[data-ff-panel-ig]');
    panelIg.hidden = !igUrl;
    if (igUrl) panelIg.href = igUrl;
  }

  // ---- Moving between slides ----------------------------------------------------------------------------------
  var track = null;
  function goTo(i, instant) {
    if (!track) return;
    i = Math.max(0, Math.min(S.posts.length - 1, i));
    track.scrollTo({ left: i * track.clientWidth, behavior: instant || reduceMotion ? 'auto' : 'smooth' });
    setActive(i);
  }

  function wireTrack() {
    track = $('[data-hp-track]');
    if (!track || S.posts.length < 2) return;

    var ticking = false;
    track.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(function () {
        ticking = false;
        if (drag.on) return;
        var w = track.clientWidth || 1;
        var i = Math.round(track.scrollLeft / w);
        if (Math.abs(track.scrollLeft - i * w) < w * 0.45) setActive(i);
      });
    }, { passive: true });

    track.addEventListener('keydown', function (e) {
      if (e.target !== track) return;
      var k = e.key;
      if (k === 'ArrowRight') { e.preventDefault(); goTo(S.index + 1); }
      else if (k === 'ArrowLeft') { e.preventDefault(); goTo(S.index - 1); }
      else if (k === 'Home') { e.preventDefault(); goTo(0); }
      else if (k === 'End') { e.preventDefault(); goTo(S.posts.length - 1); }
    });

    // Mouse: drag to swipe, like on a phone. Touch and trackpads use the browser's own scrolling.
    var drag = { on: false, moved: false, x: 0, left: 0, t: 0 };
    track.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('button, .hp-scrub')) return;
      drag = { on: true, moved: false, x: e.clientX, left: track.scrollLeft, t: Date.now(), id: e.pointerId, ended: drag.ended };
    });
    track.addEventListener('pointermove', function (e) {
      if (!drag.on || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) > 6) {
        drag.moved = true;
        track.classList.add('is-dragging');
        try { track.setPointerCapture(e.pointerId); } catch (err) {}
      }
      if (drag.moved) track.scrollLeft = drag.left - dx;
    });
    function endDrag(e) {
      if (!drag.on || (e && e.pointerId !== drag.id)) return;
      var moved = drag.moved;
      drag.on = false;
      if (!moved) return;
      var dx = (e ? e.clientX : drag.x) - drag.x;
      var w = track.clientWidth || 1;
      var fast = Math.abs(dx) / Math.max(1, Date.now() - drag.t) > 0.45;
      var step = (Math.abs(dx) > w * 0.18 || fast) ? (dx < 0 ? 1 : -1) : 0;
      var from = Math.round(drag.left / w);
      track.classList.remove('is-dragging');
      goTo(from + step);
      drag.ended = Date.now();
    }
    // Swallow the click that follows a drag, so letting go over a photo doesn't open it.
    track.addEventListener('click', function (ev) {
      if (drag.ended && Date.now() - drag.ended < 350) { ev.preventDefault(); ev.stopPropagation(); }
    }, true);
    track.addEventListener('pointerup', endDrag);
    track.addEventListener('pointercancel', endDrag);

    // Keep the current slide lined up when the window changes size.
    var rw;
    window.addEventListener('resize', function () {
      window.clearTimeout(rw);
      rw = window.setTimeout(function () { if (track) track.scrollTo({ left: S.index * track.clientWidth, behavior: 'auto' }); }, 120);
    });
  }

  // A one-time nudge on phones and tablets, so people can see there's more to swipe to.
  function maybeHint() {
    if (S.posts.length < 2 || reduceMotion || !('IntersectionObserver' in window)) return;
    try { if (window.sessionStorage.getItem('lacms-hp-hint')) return; } catch (e) {}
    var stage = $('.hp-stage');
    var io = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting) return;
      io.disconnect();
      window.setTimeout(function () {
        if (S.index !== 0) return;
        root.classList.add('hp-hinting');
        window.setTimeout(function () { root.classList.remove('hp-hinting'); }, 1300);
        try { window.sessionStorage.setItem('lacms-hp-hint', '1'); } catch (e) {}
      }, 700);
    }, { threshold: 0.6 });
    io.observe(stage);
  }

  // ---- Comments panel (for the post on screen) ----------------------------------------------------------------
  function setOpen(open) {
    var btn = $('[data-ff-toggle]');
    var panel = $('[data-ff-panel]');
    S.open = open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    root.classList.toggle('is-open', open);
    if (open) panel.removeAttribute('inert'); else panel.setAttribute('inert', '');
    if (open) {
      loadComments();
      window.setTimeout(function () {
        var r = btn.getBoundingClientRect();
        if (r.top > window.innerHeight * 0.55) btn.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      }, 120);
    }
  }

  function loadComments() {
    var post = S.post;
    renderComposer();
    if (S.comments[post.id]) { renderComments(); return; }
    $('[data-ff-list]').innerHTML = '<div class="ff-cmt-skel" aria-hidden="true"><span></span><span></span><span></span></div><p class="visually-hidden">Loading comments…</p>';
    if (S.loading === post.id) return;
    S.loading = post.id;
    Promise.resolve(supabaseClient.from('news_comments').select('*').eq('post_id', post.id).order('created_at', { ascending: true })).then(function (r) {
      if (S.loading === post.id) S.loading = null;
      if (r.error) { if (S.post === post) renderComments(r.error); return; }
      S.comments[post.id] = r.data || [];
      if (S.post === post) renderComments();
    }).catch(function (err) { if (S.loading === post.id) S.loading = null; if (S.post === post) renderComments(err); });
  }

  function renderComments(err) {
    var box = $('[data-ff-list]');
    if (err) { box.innerHTML = '<p class="ff-muted">' + esc(friendlyError(err)) + '</p>'; return; }
    var rows = S.comments[S.post.id] || [];
    var top = rows.filter(function (c) { return !c.parent_id; });
    var replies = {};
    rows.forEach(function (c) { if (c.parent_id) (replies[c.parent_id] = replies[c.parent_id] || []).push(c); });
    var hidden = Math.max(0, (S.post.comment_count || 0) - rows.length);
    var html = top.map(function (c) {
      var rs = replies[c.id] || [];
      return '<div class="ff-thread">' + commentHtml(c) +
        (rs.length ? '<button type="button" class="ff-link ff-replies-toggle" data-ff-replies="' + esc(c.id) + '" aria-expanded="false"><span class="ff-replies-line" aria-hidden="true"></span>View replies (' + rs.length + ')</button>' +
          '<div class="ff-replies" id="ff-replies-' + esc(c.id) + '" hidden>' + rs.map(commentHtml).join('') + '</div>' : '') +
      '</div>';
    }).join('');
    if (!rows.length && !hidden) html = '<p class="ff-muted ff-empty">No comments yet.' + (S.isMember && S.post.comments_enabled ? ' Start the conversation.' : '') + '</p>';
    if (hidden && !S.isMember) {
      html += '<p class="ff-locked">' + ICON.lock + '<span>' + plural(hidden, 'more comment is', 'more comments are') + ' from members. ' +
        (S.session ? '' : '<a href="login.html">Log in</a> to read them.') + '</span></p>';
    }
    box.innerHTML = html;
    var shown = rows.length + (S.isMember ? 0 : hidden);
    updateCount(Math.max(shown, S.post.comment_count || 0));
  }

  function commentHtml(c) {
    var ig = c.source === 'instagram';
    var mine = S.session && c.member_id === S.session.user.id;
    var name = c.author_name || 'Member';
    var nameHtml = ig
      ? '<a class="ff-name" href="https://www.instagram.com/' + encodeURIComponent(name) + '/" target="_blank" rel="noopener nofollow">' + esc(name) + '</a>'
      : '<span class="ff-name">' + esc(name) + '</span>';
    var initial = esc((name.replace(/^[^A-Za-z0-9]+/, '').charAt(0) || '?').toUpperCase());
    var hue = 0; for (var i = 0; i < name.length; i++) hue = (hue * 31 + name.charCodeAt(i)) % 360;
    return '<div class="ff-cmt" data-ff-cmt="' + esc(c.id) + '">' +
      '<span class="ff-avatar" style="--h:' + hue + '" aria-hidden="true">' + initial + '</span>' +
      '<div class="ff-cmt-main">' +
        '<p class="ff-cmt-text">' + nameHtml + (ig ? ' <span class="ff-src" title="Comment from Instagram">' + ICON.ig + '<span class="visually-hidden">(from Instagram)</span></span>' : '') + ' ' + richText(c.body) + '</p>' +
        '<div class="ff-cmt-meta">' +
          '<time datetime="' + esc(c.created_at) + '">' + esc(shortAgo(c.created_at)) + '</time>' +
          (c.ig_like_count ? '<span>' + plural(c.ig_like_count, 'like', 'likes') + '</span>' : '') +
          (S.isMember && S.post.comments_enabled ? '<button type="button" class="ff-link" data-ff-reply="' + esc(c.parent_id || c.id) + '" data-ff-reply-name="' + esc(name) + '">Reply</button>' : '') +
          (mine || S.manager ? '<button type="button" class="ff-link ff-danger" data-ff-del="' + esc(c.id) + '">Delete</button>' : '') +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderComposer() {
    var box = $('[data-ff-compose]');
    var p = S.post;
    if (!p.comments_enabled) { box.innerHTML = '<p class="ff-muted">Comments are turned off for this post.</p>'; return; }
    if (!S.isMember) {
      box.innerHTML = '<p class="ff-locked">' + ICON.lock + '<span>' + (S.session ? 'Only LACMS members can comment.' : '<a href="login.html">Log in</a> as a LACMS member to join the conversation.') + '</span></p>';
      return;
    }
    box.innerHTML = '<form class="ff-form" data-ff-form>' +
      '<div class="ff-replying" data-ff-replying hidden></div>' +
      '<div class="ff-form-row">' +
        '<label class="visually-hidden" for="ff-input">Add a comment</label>' +
        '<textarea id="ff-input" class="ff-input" rows="1" maxlength="2200" placeholder="Add a comment…" required></textarea>' +
        '<button type="submit" class="ff-post" disabled>Post</button>' +
      '</div>' +
    '</form>';
  }

  function updateCount(n) {
    var el = $('[data-ff-count]');
    if (!el) return;
    el.textContent = nf(n);
    el.hidden = !n;
  }

  function setReply(id, name) {
    var form = $('[data-ff-form]');
    if (!form) return;
    var bar = $('[data-ff-replying]', form);
    var input = $('.ff-input', form);
    if (!id) { S.replyTo = null; bar.hidden = true; bar.innerHTML = ''; return; }
    S.replyTo = { id: id, name: name };
    bar.hidden = false;
    bar.innerHTML = '<span>Replying to <strong>' + esc(name) + '</strong></span><button type="button" class="ff-icon" data-ff-cancel-reply aria-label="Cancel reply">' + ICON.close + '</button>';
    var mention = '@' + name.replace(/\s+/g, '') + ' ';
    if (input.value.indexOf(mention) !== 0) input.value = mention + input.value;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new Event('input'));
  }

  function openReplies(id) {
    var list = document.getElementById('ff-replies-' + id);
    var btn = root.querySelector('[data-ff-replies="' + id + '"]');
    if (list) list.hidden = false;
    if (btn) { btn.setAttribute('aria-expanded', 'true'); btn.lastChild.textContent = 'Hide replies'; }
  }

  function submitComment(form) {
    var input = $('.ff-input', form);
    var btn = $('.ff-post', form);
    var text = input.value.trim();
    if (!text) return;
    var post = S.post;
    btn.disabled = true;
    input.disabled = true;
    var row = { post_id: post.id, member_id: S.session.user.id, author_name: S.memberName, body: text };
    if (S.replyTo) row.parent_id = S.replyTo.id;
    Promise.resolve(supabaseClient.from('news_comments').insert(row).select().single()).then(function (r) {
      input.disabled = false;
      if (r.error) { btn.disabled = false; flash(friendlyError(r.error)); return; }
      input.value = '';
      input.style.height = '';
      setReply(null);
      (S.comments[post.id] = S.comments[post.id] || []).push(r.data);
      post.comment_count = (post.comment_count || 0) + 1;
      if (S.post !== post) return;
      renderComments();
      if (r.data.parent_id) openReplies(r.data.parent_id);
      var added = root.querySelector('[data-ff-cmt="' + r.data.id + '"]');
      if (added) { added.classList.add('is-new'); added.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
    }).catch(function (err) { input.disabled = false; btn.disabled = false; flash(friendlyError(err)); });
  }

  function deleteComment(id) {
    if (!window.confirm('Delete this comment?')) return;
    var post = S.post;
    Promise.resolve(supabaseClient.from('news_comments').delete().eq('id', id)).then(function (r) {
      if (r.error) { flash(friendlyError(r.error)); return; }
      var list = S.comments[post.id] || [];
      var before = list.length;
      S.comments[post.id] = list.filter(function (c) { return c.id !== id && c.parent_id !== id; });
      post.comment_count = Math.max(0, (post.comment_count || 0) - (before - S.comments[post.id].length));
      if (S.post === post) renderComments();
    }).catch(function (err) { flash(friendlyError(err)); });
  }

  function flash(msg) {
    var box = $('[data-ff-compose]');
    var note = document.createElement('p');
    note.className = 'ff-flash';
    note.setAttribute('role', 'alert');
    note.textContent = msg;
    box.appendChild(note);
    window.setTimeout(function () { note.remove(); }, 4000);
  }

  // ---- Events -------------------------------------------------------------------------------------------------
  root.addEventListener('click', function (e) {
    if (e.target.classList && e.target.classList.contains('hp-video')) { togglePause(); return; }
    var t = e.target.closest('button');
    if (!t || !root.contains(t)) return;
    if (t.hasAttribute('data-hp-prev')) { goTo(S.index - 1); return; }
    if (t.hasAttribute('data-hp-next')) { goTo(S.index + 1); return; }
    if (t.hasAttribute('data-hp-dot')) { goTo(Number(t.getAttribute('data-hp-dot'))); return; }
    if (t.hasAttribute('data-hp-play') || t.hasAttribute('data-hp-pause')) {
      // Someone who has autoplay off (reduced motion, data saver) and taps play wants to hear it.
      if (t.hasAttribute('data-hp-play') && !autoplay && !S.sound) { S.sound = true; syncSound(); }
      togglePause();
      return;
    }
    if (t.hasAttribute('data-hp-sound')) {
      S.sound = !S.sound;
      syncSound();
      var av = activeVideo();
      if (av && av.paused && !S.held[S.index]) { av.closest('[data-hp-slide]').classList.add('has-started'); playActive(); }
      return;
    }
    if (t.hasAttribute('data-ff-more')) {
      $('[data-ff-cap-short]').hidden = true;
      $('[data-ff-cap-full]').hidden = false;
      return;
    }
    if (t.hasAttribute('data-ff-toggle')) { setOpen(t.getAttribute('aria-expanded') !== 'true'); return; }
    if (t.hasAttribute('data-ff-replies')) {
      var id = t.getAttribute('data-ff-replies');
      var list = document.getElementById('ff-replies-' + id);
      var open = list.hidden;
      list.hidden = !open;
      t.setAttribute('aria-expanded', open ? 'true' : 'false');
      t.lastChild.textContent = open ? 'Hide replies' : 'View replies (' + list.children.length + ')';
      return;
    }
    if (t.hasAttribute('data-ff-reply')) { setReply(t.getAttribute('data-ff-reply'), t.getAttribute('data-ff-reply-name')); return; }
    if (t.hasAttribute('data-ff-cancel-reply')) { setReply(null); return; }
    if (t.hasAttribute('data-ff-del')) { deleteComment(t.getAttribute('data-ff-del')); }
  });
  root.addEventListener('input', function (e) {
    if (!e.target.classList.contains('ff-input')) return;
    var input = e.target;
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 140) + 'px';
    var btn = root.querySelector('.ff-post');
    if (btn) btn.disabled = !input.value.trim();
  });
  root.addEventListener('keydown', function (e) {
    if (e.target.classList && e.target.classList.contains('ff-input') && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      var form = e.target.form;
      if (form && e.target.value.trim()) submitComment(form);
    }
  });
  root.addEventListener('submit', function (e) {
    if (!e.target.hasAttribute('data-ff-form')) return;
    e.preventDefault();
    submitComment(e.target);
  });

  // ---- "Choose posts" (committee) -----------------------------------------------------------------------------
  var P = { dlg: null, chosen: [], saved: [], lib: [], libDone: false, libLoading: false, query: '', dragId: null, byId: {} };

  function addManageButton() {
    if (!S.manager || !S.ranked || section.querySelector('[data-hp-choose]')) return;
    var head = section.querySelector('.section-head');
    if (!head) return;
    head.classList.add('hp-head');
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hp-choose';
    btn.setAttribute('data-hp-choose', '');
    btn.innerHTML = ICON.edit + '<span>Choose posts</span>';
    btn.addEventListener('click', openPicker);
    head.appendChild(btn);
  }

  function thumbOf(p) {
    var cm = coverMode(p);
    var m = cm ? cm.cover : mediaOf(p)[0];
    return m ? publicUrl(m.thumb_path) : '';
  }

  function buildPicker() {
    var d = document.createElement('dialog');
    d.className = 'hp-dialog';
    d.setAttribute('aria-labelledby', 'hp-dlg-title');
    d.innerHTML =
      '<div class="hp-dlg">' +
        '<header class="hp-dlg-head">' +
          '<div><h2 id="hp-dlg-title">Home page posts</h2>' +
          '<p>Tap posts to add them, then put them in order. The first one is the first slide visitors see.</p></div>' +
          '<button type="button" class="hp-x" data-p-close aria-label="Close">' + ICON.close + '</button>' +
        '</header>' +
        '<div class="hp-dlg-body">' +
          '<section class="hp-chosen" aria-labelledby="hp-chosen-title">' +
            '<h3 id="hp-chosen-title">On the home page <span class="hp-tally" data-p-tally></span></h3>' +
            '<ol class="hp-chosen-list" data-p-chosen></ol>' +
          '</section>' +
          '<section class="hp-lib" aria-labelledby="hp-lib-title">' +
            '<div class="hp-lib-head">' +
              '<h3 id="hp-lib-title">All posts</h3>' +
              '<label class="hp-search"><span class="visually-hidden">Search posts</span><input type="search" data-p-search placeholder="Search captions" autocomplete="off"></label>' +
            '</div>' +
            '<div class="hp-lib-grid" data-p-lib></div>' +
            '<button type="button" class="hp-more" data-p-more hidden>Show older posts</button>' +
          '</section>' +
        '</div>' +
        '<footer class="hp-dlg-foot">' +
          '<p class="hp-note" data-p-note role="status"></p>' +
          '<button type="button" class="hp-btn" data-p-close>Cancel</button>' +
          '<button type="button" class="hp-btn is-primary" data-p-save>Save</button>' +
        '</footer>' +
      '</div>';
    document.body.appendChild(d);

    d.addEventListener('click', function (e) {
      if (e.target === d) { closePicker(); return; }
      var t = e.target.closest('button');
      if (!t) return;
      if (t.hasAttribute('data-p-close')) closePicker();
      else if (t.hasAttribute('data-p-save')) savePicker();
      else if (t.hasAttribute('data-p-more')) loadLibrary(false);
      else if (t.hasAttribute('data-p-pick')) togglePick(t.getAttribute('data-p-pick'));
      else if (t.hasAttribute('data-p-up')) move(t.getAttribute('data-p-up'), -1);
      else if (t.hasAttribute('data-p-down')) move(t.getAttribute('data-p-down'), 1);
      else if (t.hasAttribute('data-p-remove')) togglePick(t.getAttribute('data-p-remove'));
    });
    d.addEventListener('cancel', function (e) { e.preventDefault(); closePicker(); });
    var timer;
    $('[data-p-search]', d).addEventListener('input', function (e) {
      window.clearTimeout(timer);
      var q = e.target.value.trim();
      timer = window.setTimeout(function () { P.query = q; loadLibrary(true); }, 250);
    });

    // Drag to reorder (mouse); the arrow buttons do the same with a keyboard or on a phone.
    var list = $('[data-p-chosen]', d);
    list.addEventListener('dragstart', function (e) {
      var li = e.target.closest('[data-p-item]');
      if (!li) return;
      P.dragId = li.getAttribute('data-p-item');
      li.classList.add('is-dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', P.dragId); } catch (err) {}
    });
    list.addEventListener('dragover', function (e) {
      if (!P.dragId) return;
      e.preventDefault();
      var li = e.target.closest('[data-p-item]');
      if (!li || li.getAttribute('data-p-item') === P.dragId) return;
      var r = li.getBoundingClientRect();
      var from = P.chosen.indexOf(P.dragId);
      var to = P.chosen.indexOf(li.getAttribute('data-p-item'));
      if ((e.clientY < r.top + r.height / 2 && to > from) || (e.clientY >= r.top + r.height / 2 && to < from)) return;
      P.chosen.splice(from, 1);
      P.chosen.splice(to, 0, P.dragId);
      renderChosen();
    });
    list.addEventListener('dragend', function () { P.dragId = null; renderChosen(); });
    list.addEventListener('drop', function (e) { e.preventDefault(); });
    return d;
  }

  function openPicker() {
    if (!P.dlg) P.dlg = buildPicker();
    P.saved = S.ranked ? S.posts.filter(function (p) { return p.home_rank; }).map(function (p) { return p.id; }) : [];
    P.chosen = P.saved.slice();
    S.posts.forEach(function (p) { P.byId[p.id] = p; });
    note('');
    renderChosen();
    if (!P.lib.length) loadLibrary(true); else renderLibrary();
    if (typeof P.dlg.showModal === 'function') P.dlg.showModal(); else P.dlg.setAttribute('open', '');
    document.documentElement.classList.add('hp-dialog-open');
  }

  function dirty() { return P.chosen.join() !== P.saved.join(); }

  function closePicker(force) {
    if (!force && dirty() && !window.confirm('Close without saving your changes?')) return;
    if (typeof P.dlg.close === 'function') P.dlg.close(); else P.dlg.removeAttribute('open');
    document.documentElement.classList.remove('hp-dialog-open');
    var btn = section.querySelector('[data-hp-choose]');
    if (btn) btn.focus();
  }

  function note(msg, bad) {
    var el = $('[data-p-note]', P.dlg);
    el.textContent = msg;
    el.classList.toggle('is-bad', !!bad);
  }

  function loadLibrary(reset) {
    if (P.libLoading) return;
    if (reset) { P.lib = []; P.libDone = false; }
    P.libLoading = true;
    var grid = $('[data-p-lib]', P.dlg);
    if (reset) grid.innerHTML = Array(12).join('<span class="hp-tile is-skel" aria-hidden="true"></span>');
    var q = supabaseClient.from('news_posts').select('id, title, body, post_type, is_active, published_at, home_rank, ' + MEDIA)
      .eq('is_active', true).lte('published_at', new Date().toISOString())
      .order('published_at', { ascending: false }).range(P.lib.length, P.lib.length + LIB_PAGE - 1);
    var term = P.query.replace(/[%_,()]/g, ' ').trim();
    if (term) q = q.ilike('body', '%' + term + '%');
    Promise.resolve(q).then(function (r) {
      P.libLoading = false;
      if (r.error) { grid.innerHTML = '<p class="ff-muted">' + esc(friendlyError(r.error)) + '</p>'; return; }
      var rows = (r.data || []).filter(showable);
      rows.forEach(function (p) { P.byId[p.id] = p; });
      P.lib = P.lib.concat(rows);
      P.libDone = (r.data || []).length < LIB_PAGE;
      renderLibrary();
    }).catch(function (err) { P.libLoading = false; grid.innerHTML = '<p class="ff-muted">' + esc(friendlyError(err)) + '</p>'; });
  }

  function tileType(p) {
    var list = slideMedia(p);
    if (list.length > 1) return '<span class="hp-tile-type">' + ICON.stack + '</span>';
    if (p.post_type === 'reel' || (list[0] && list[0].kind === 'video')) return '<span class="hp-tile-type">' + ICON.reel + '</span>';
    return '';
  }

  function renderLibrary() {
    var grid = $('[data-p-lib]', P.dlg);
    if (!P.lib.length) {
      grid.innerHTML = '<p class="ff-muted hp-lib-empty">' + (P.query ? 'No posts match “' + esc(P.query) + '”.' : 'No posts on the News page yet.') + '</p>';
    } else {
      grid.innerHTML = P.lib.map(function (p) {
        var at = P.chosen.indexOf(p.id);
        var thumb = thumbOf(p);
        var label = clip(firstLine(p, 'Post'), 80) + ', ' + longDate(p.published_at);
        return '<button type="button" class="hp-tile' + (at > -1 ? ' is-picked' : '') + (thumb ? '' : ' is-text') + '" data-p-pick="' + esc(p.id) + '" aria-pressed="' + (at > -1) + '" aria-label="' + esc(label) + '">' +
          (thumb ? '<img src="' + esc(thumb) + '" alt="" loading="lazy" decoding="async">' : '<span class="hp-tile-text">' + esc(clip(firstLine(p), 70)) + '</span>') +
          tileType(p) +
          '<span class="hp-tile-num" aria-hidden="true">' + (at > -1 ? at + 1 : '') + '</span>' +
        '</button>';
      }).join('');
    }
    $('[data-p-more]', P.dlg).hidden = P.libDone || !P.lib.length;
  }

  function renderChosen() {
    var list = $('[data-p-chosen]', P.dlg);
    var n = P.chosen.length;
    $('[data-p-tally]', P.dlg).textContent = n + ' of ' + MAX_POSTS;
    if (!n) {
      list.innerHTML = '<li class="hp-chosen-empty">Nothing chosen yet. Until you add some, the home page shows The Founders film on its own.</li>';
    } else {
      list.innerHTML = P.chosen.map(function (id, i) {
        var p = P.byId[id] || { id: id, body: '' };
        var thumb = thumbOf(p);
        var title = clip(firstLine(p, 'Post'), 70);
        return '<li class="hp-chosen-item' + (P.dragId === id ? ' is-dragging' : '') + '" draggable="true" data-p-item="' + esc(id) + '">' +
          '<span class="hp-grip" aria-hidden="true">' + ICON.grip + '</span>' +
          '<span class="hp-chosen-num" aria-hidden="true">' + (i + 1) + '</span>' +
          (thumb ? '<img class="hp-chosen-thumb" src="' + esc(thumb) + '" alt="" loading="lazy">' : '<span class="hp-chosen-thumb is-text" aria-hidden="true">Aa</span>') +
          '<span class="hp-chosen-text"><strong>' + esc(title) + '</strong><small>' + esc(longDate(p.published_at)) + '</small></span>' +
          '<span class="hp-chosen-actions">' +
            '<button type="button" class="hp-icon-btn" data-p-up="' + esc(id) + '" aria-label="Move ' + esc(title) + ' up"' + (i === 0 ? ' disabled' : '') + '>' + ICON.up + '</button>' +
            '<button type="button" class="hp-icon-btn" data-p-down="' + esc(id) + '" aria-label="Move ' + esc(title) + ' down"' + (i === n - 1 ? ' disabled' : '') + '>' + ICON.down + '</button>' +
            '<button type="button" class="hp-icon-btn is-remove" data-p-remove="' + esc(id) + '" aria-label="Take ' + esc(title) + ' off the home page">' + ICON.close + '</button>' +
          '</span>' +
        '</li>';
      }).join('');
    }
    // Keep the numbers on the tiles in step.
    $$('[data-p-pick]', P.dlg).forEach(function (b) {
      var at = P.chosen.indexOf(b.getAttribute('data-p-pick'));
      b.classList.toggle('is-picked', at > -1);
      b.setAttribute('aria-pressed', String(at > -1));
      $('.hp-tile-num', b).textContent = at > -1 ? String(at + 1) : '';
    });
    $('[data-p-save]', P.dlg).disabled = !dirty();
  }

  function togglePick(id) {
    var at = P.chosen.indexOf(id);
    if (at > -1) { P.chosen.splice(at, 1); note(''); }
    else if (P.chosen.length >= MAX_POSTS) { note('The carousel holds up to ' + MAX_POSTS + ' posts. Take one off first.', true); return; }
    else { P.chosen.push(id); note(''); }
    renderChosen();
  }

  function move(id, by) {
    var from = P.chosen.indexOf(id);
    var to = from + by;
    if (from < 0 || to < 0 || to >= P.chosen.length) return;
    P.chosen.splice(from, 1);
    P.chosen.splice(to, 0, id);
    renderChosen();
    var btn = $('[data-p-' + (by < 0 ? 'up' : 'down') + '="' + id + '"]', P.dlg);
    if (btn && !btn.disabled) btn.focus(); else { var other = $('[data-p-' + (by < 0 ? 'down' : 'up') + '="' + id + '"]', P.dlg); if (other) other.focus(); }
  }

  function savePicker() {
    var btn = $('[data-p-save]', P.dlg);
    btn.disabled = true;
    btn.textContent = 'Saving…';
    Promise.resolve(supabaseClient.rpc('news_set_home_posts', { p_ids: P.chosen })).then(function (r) {
      btn.textContent = 'Save';
      if (r.error) { btn.disabled = false; note(friendlyError(r.error), true); return; }
      P.saved = P.chosen.slice();
      return loadPosts().then(function (posts) {
        closePicker(true);
        if (!posts.length) { section.hidden = true; return; }
        S.posts = posts;
        S.open = false;
        root.classList.remove('is-open');
        render();
        var status = $('[data-hp-status]');
        if (status) status.textContent = 'Home page posts saved.';
        root.classList.add('hp-saved');
        window.setTimeout(function () { root.classList.remove('hp-saved'); }, 1600);
      });
    }).catch(function (err) { btn.textContent = 'Save'; btn.disabled = false; note(friendlyError(err), true); });
  }

  // ---- Start --------------------------------------------------------------------------------------------------
  Promise.all([loadPosts(), loadSession()]).then(function (res) {
    var posts = res[0] || [];
    if (!posts.length) {
      // Nothing to show to visitors, but the committee still gets the button to choose some.
      if (S.manager && S.ranked) {
        root.removeAttribute('aria-busy');
        root.innerHTML = '<div class="hp-empty"><p>No posts are chosen for the home page yet.</p></div>';
        addManageButton();
        return;
      }
      section.hidden = true;
      return;
    }
    S.posts = posts;
    render();
    addManageButton();
  }).catch(function () { section.hidden = true; });
})();
