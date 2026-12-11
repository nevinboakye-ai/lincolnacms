// event-story.html?event=<slug> - the article for an event (migration 150).
//
// Everyone: a long-read in three chapters (the build-up, on the day, afterwards) with a cover, headline, standfirst
// and byline; a reading-progress bar; a chapter bar that follows you down the page; photos that open full screen;
// pull quotes, key numbers that count up, a timeline of moments from the day, and the event's Instagram posts and
// stories playing in place. Only the published version is shown (get_event_article), never the draft.
//
// Committee (Events, Gallery or News in Hub Access): an Edit button loads js/event-story-editor.js, which edits the
// article right here on the page, saves a draft as you type and publishes when you're ready.
//
// window.LACMSStory is shared with the editor: the sanitiser, block rendering and the photo viewer.
(function () {
  'use strict';

  var G = window.LACMSEventIG;
  var root = document.querySelector('[data-es-root]');
  if (!root || !G) return;
  var esc = G.esc;
  var hasClient = typeof supabaseIsConfigured !== 'undefined' && supabaseIsConfigured && typeof supabaseClient !== 'undefined' && !!supabaseClient;
  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  var params = new URLSearchParams(window.location.search);
  var slug = params.get('event') || '';
  var wantEdit = params.get('edit') === '1';

  var CHAPTERS = [
    { key: 'before', phase: 'promo', n: '01', title: 'The build-up', hint: 'How it came together: the idea, the promo, ticket sales, the prep and the countdown.' },
    { key: 'day', phase: 'day', n: '02', title: 'On the day', hint: 'What happened: the atmosphere, the highlights, the moments people will remember.' },
    { key: 'after', phase: 'recap', n: '03', title: 'Afterwards', hint: 'How it went: the numbers, the winners, what people said, thank-yous and what\'s next.' }
  ];

  var SVG = function (p, sw) { return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 1.9) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; };
  var I = {
    share: SVG('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/>'),
    edit: SVG('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
    cam: SVG('<path d="M3 8a2 2 0 0 1 2-2h2.2l1.4-2h6.8l1.4 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.6"/>'),
    close: SVG('<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>', 2.2),
    prev: SVG('<polyline points="15 18 9 12 15 6"/>', 2.2),
    next: SVG('<polyline points="9 18 15 12 9 6"/>', 2.2),
    quote: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9.6 5C6 6.6 3.8 9.6 3.8 13.4c0 3.1 1.9 5.2 4.4 5.2 2.2 0 3.8-1.6 3.8-3.7 0-2.1-1.5-3.5-3.4-3.5-.4 0-.8.1-1 .2.4-2 2-3.9 4.1-5L9.6 5zm9.4 0c-3.6 1.6-5.8 4.6-5.8 8.4 0 3.1 1.9 5.2 4.4 5.2 2.2 0 3.8-1.6 3.8-3.7 0-2.1-1.5-3.5-3.4-3.5-.4 0-.8.1-1 .2.4-2 2-3.9 4.1-5L19 5z"/></svg>',
    clock: SVG('<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/>')
  };

  // ---- Sanitising rich text ----------------------------------------------------------------------------------
  // Paragraphs, quotes, list items and the like keep bold, italic, links and line breaks; everything else is
  // reduced to its text. Used when saving (editor) and again when showing (here), so a damaged or hand-edited
  // document can never put markup on the page.
  function safeHref(h) {
    h = String(h || '').trim();
    if (/^mailto:[^\s]+$/i.test(h)) return h;
    try {
      var u = new URL(h, window.location.href);
      if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
    } catch (e) { /* not a link */ }
    return '';
  }
  function clean(html) {
    var tpl = document.createElement('template');
    tpl.innerHTML = String(html || '');
    function walk(node) {
      var out = '';
      Array.prototype.forEach.call(node.childNodes, function (n) {
        if (n.nodeType === 3) { out += esc(n.nodeValue); return; }
        if (n.nodeType !== 1) return;
        var tag = n.tagName.toLowerCase();
        var inner = walk(n);
        if (tag === 'b' || tag === 'strong') out += inner ? '<b>' + inner + '</b>' : '';
        else if (tag === 'i' || tag === 'em') out += inner ? '<i>' + inner + '</i>' : '';
        else if (tag === 'br') out += '<br>';
        else if (tag === 'a') {
          var h = safeHref(n.getAttribute('href'));
          out += h && inner ? '<a href="' + esc(h) + '">' + inner + '</a>' : inner;
        } else if (tag === 'div' || tag === 'p') out += (out && !/<br>$/.test(out) ? '<br>' : '') + inner;
        else if (/^(script|style|template|iframe|object|embed|svg|math|video|audio|img|picture|source|noscript)$/.test(tag)) { /* dropped */ }
        else out += inner;
      });
      return out;
    }
    return walk(tpl.content).replace(/(<br>)+$/, '').replace(/^\s+|\s+$/g, '');
  }
  // On the page, links to other sites open in a new tab.
  function show(html) {
    return clean(html).replace(/<a href="([^"]*)">/g, function (m, h) {
      var ext = !/^mailto:/i.test(h) && h.indexOf(window.location.origin) !== 0;
      return '<a href="' + h + '"' + (ext ? ' target="_blank" rel="noopener nofollow"' : '') + '>';
    });
  }
  function plain(html) { var t = document.createElement('template'); t.innerHTML = clean(html); return t.content.textContent || ''; }

  // ---- Dates and helpers ------------------------------------------------------------------------------------
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function eventDate(ev) {
    if (!ev.starts_on) return ev.date_text || '';
    var p = ev.starts_on.split('-');
    var a = +p[2] + ' ' + MONTHS[+p[1] - 1] + ' ' + p[0];
    if (ev.ends_on && ev.ends_on !== ev.starts_on) { var q = ev.ends_on.split('-'); a = +p[2] + ' ' + MONTHS[+p[1] - 1] + ' – ' + (+q[2]) + ' ' + MONTHS[+q[1] - 1] + ' ' + q[0]; }
    return a;
  }
  function longDate(iso) {
    try { return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso)); } catch (e) { return ''; }
  }
  function photoUrl(path) { return G.url('event-photos', path); }
  function wordCount(doc) {
    var n = 0;
    var add = function (s) { n += plain(s).split(/\s+/).filter(Boolean).length; };
    add(doc.title); add(doc.dek);
    CHAPTERS.forEach(function (c) {
      (((doc.chapters || {})[c.key] || {}).blocks || []).forEach(function (b) {
        add(b.html); add(b.text); add(b.title); add(b.caption); add(b.cite);
        (b.items || []).forEach(function (x) { add(typeof x === 'string' ? x : (x.value + ' ' + x.label)); });
      });
    });
    return n;
  }
  function emptyDoc(ev) {
    var d = { v: 1, title: ev ? ev.name : '', dek: '', byline: '', cover: null, chapters: {} };
    CHAPTERS.forEach(function (c) { d.chapters[c.key] = { title: c.title, blocks: [] }; });
    return d;
  }
  function normaliseDoc(doc, ev) {
    var d = doc && typeof doc === 'object' ? doc : {};
    var base = emptyDoc(ev);
    var out = { v: 1, title: typeof d.title === 'string' ? d.title : base.title, dek: d.dek || '', byline: d.byline || '', cover: d.cover && d.cover.path ? d.cover : null, chapters: {} };
    CHAPTERS.forEach(function (c) {
      var ch = (d.chapters || {})[c.key] || {};
      out.chapters[c.key] = { title: ch.title || c.title, blocks: Array.isArray(ch.blocks) ? ch.blocks.filter(function (b) { return b && typeof b.t === 'string'; }) : [] };
    });
    return out;
  }
  function blockId() { return 'b' + Math.random().toString(36).slice(2, 10); }

  // ---- Rendering a block (reader) -----------------------------------------------------------------------------
  // ctx: { ig: { id -> item }, photos: [] (collected for the viewer), first: { done } }
  function figure(ph, ctx, cls) {
    if (!ph || !ph.path) return '';
    var i = ctx.photos.push(ph) - 1;
    var r = ph.w && ph.h ? (ph.w / ph.h) : 1.5;
    return '<button type="button" class="es-photo-btn' + (cls ? ' ' + cls : '') + '" data-es-photo="' + i + '" style="--r:' + r.toFixed(4) + '" aria-label="' + esc(ph.caption ? 'Open photo: ' + ph.caption : 'Open photo') + '">' +
      '<img src="' + esc(photoUrl(ph.thumb || ph.path)) + '" data-full="' + esc(photoUrl(ph.path)) + '" alt="' + esc(ph.alt || ph.caption || '') + '" loading="lazy" decoding="async" width="' + (ph.w || 1200) + '" height="' + (ph.h || 800) + '">' +
    '</button>';
  }
  function renderBlock(b, ctx) {
    switch (b.t) {
      case 'p': {
        var h = show(b.html);
        if (!h) return '';
        var cls = '';
        if (!ctx.first.done) { ctx.first.done = true; cls = ' class="es-lead"'; }
        return '<p' + cls + '>' + h + '</p>';
      }
      case 'h': return b.text ? '<h3 class="es-h">' + esc(b.text) + '</h3>' : '';
      case 'quote': return plain(b.html) ? '<blockquote class="es-quote"><span class="es-quote-mark" aria-hidden="true">' + I.quote + '</span><p>' + show(b.html) + '</p>' + (b.cite ? '<cite>' + esc(b.cite) + '</cite>' : '') + '</blockquote>' : '';
      case 'list': {
        var items = (b.items || []).map(function (x) { return show(x); }).filter(Boolean);
        if (!items.length) return '';
        var tag = b.ordered ? 'ol' : 'ul';
        return '<' + tag + ' class="es-list">' + items.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</' + tag + '>';
      }
      case 'photo': {
        if (!b.photo) return '';
        return '<figure class="es-figure es-figure--' + (b.size || 'normal') + '">' + figure(b.photo, ctx) +
          (b.caption ? '<figcaption>' + esc(b.caption) + '</figcaption>' : '') + '</figure>';
      }
      case 'gallery': {
        var ps = (b.photos || []).filter(function (p) { return p && p.path; });
        if (!ps.length) return '';
        return '<figure class="es-figure es-figure--wide es-gallery es-gallery--' + Math.min(ps.length, 4) + '">' +
          '<div class="es-gallery-grid">' + ps.map(function (p) { return figure(p, ctx); }).join('') + '</div>' +
          (b.caption ? '<figcaption>' + esc(b.caption) + '</figcaption>' : '') + '</figure>';
      }
      case 'ig': {
        var it = ctx.ig[b.item];
        if (!it || (!it.active && !ctx.manager)) return '';
        return '<div class="es-ig">' + G.cardHtml(it) + (b.caption ? '<p class="es-ig-cap">' + esc(b.caption) + '</p>' : '') + '</div>';
      }
      case 'stats': {
        var st = (b.items || []).filter(function (x) { return x && (x.value || x.label); }).slice(0, 4);
        if (!st.length) return '';
        return '<div class="es-stats es-stats--' + st.length + '">' + st.map(function (x) {
          return '<div class="es-stat"><span class="es-stat-v" data-count="' + esc(x.value) + '">' + esc(x.value) + '</span><span class="es-stat-l">' + esc(x.label) + '</span></div>';
        }).join('') + '</div>';
      }
      case 'moment': {
        if (!b.title && !plain(b.html)) return '';
        return '<div class="es-moment">' +
          '<span class="es-moment-time">' + (b.time ? I.clock + '<span>' + esc(b.time) + '</span>' : '') + '</span>' +
          '<div class="es-moment-body">' + (b.title ? '<h4>' + esc(b.title) + '</h4>' : '') + (plain(b.html) ? '<p>' + show(b.html) + '</p>' : '') + '</div>' +
        '</div>';
      }
      case 'callout': return plain(b.html) ? '<aside class="es-callout">' + (b.emoji ? '<span class="es-callout-emoji" aria-hidden="true">' + esc(b.emoji) + '</span>' : '') + '<p>' + show(b.html) + '</p></aside>' : '';
      case 'divider': return '<hr class="es-divider">';
      default: return '';
    }
  }

  function chapterHtml(c, ch, ctx) {
    var blocks = (ch.blocks || []).map(function (b) { return renderBlock(b, ctx); }).filter(Boolean);
    // Moments next to each other become one timeline.
    var html = '', inTl = false;
    blocks.forEach(function (h) {
      var isM = h.indexOf('<div class="es-moment">') === 0;
      if (isM && !inTl) { html += '<div class="es-timeline">'; inTl = true; }
      if (!isM && inTl) { html += '</div>'; inTl = false; }
      html += h;
    });
    if (inTl) html += '</div>';
    if (!html) return '';
    return '<section class="es-chapter es-chapter--' + c.phase + '" id="' + c.key + '" data-es-chapter="' + c.key + '" aria-labelledby="es-ch-' + c.key + '">' +
      '<header class="es-chapter-head"><span class="es-chapter-n" aria-hidden="true">' + c.n + '</span><h2 id="es-ch-' + c.key + '">' + esc(ch.title || c.title) + '</h2></header>' +
      '<div class="es-body">' + html + '</div></section>';
  }

  // ---- The page -----------------------------------------------------------------------------------------------
  var S = { event: null, doc: null, meta: null, ig: {}, igList: [], manager: false, photos: [] };

  function heroHtml(doc, opts) {
    var ev = S.event;
    var cover = doc.cover && doc.cover.path ? doc.cover : null;
    var mins = Math.max(1, Math.round(wordCount(doc) / 230));
    var bits = [];
    if (doc.byline) bits.push('<span>By <strong>' + esc(doc.byline) + '</strong></span>');
    if (opts && opts.published) bits.push('<time datetime="' + esc(opts.published) + '">' + esc(longDate(opts.published)) + '</time>');
    bits.push('<span>' + mins + ' min read</span>');
    return '<header class="es-hero' + (cover ? ' es-hero--cover' : '') + '">' +
      (cover ? '<div class="es-hero-media"><img src="' + esc(photoUrl(cover.path)) + '" alt="" decoding="async" fetchpriority="high"></div>' : '<div class="es-hero-glow" aria-hidden="true"></div>') +
      '<div class="es-hero-inner container">' +
        '<a class="es-kicker" href="event-album.html?event=' + encodeURIComponent(ev.slug) + '">' + esc(ev.name) + (eventDate(ev) ? ' <span aria-hidden="true">·</span> ' + esc(eventDate(ev)) : '') + '</a>' +
        '<h1 class="es-title">' + esc(doc.title || ev.name) + '</h1>' +
        (doc.dek ? '<p class="es-dek">' + esc(doc.dek) + '</p>' : '') +
        '<p class="es-byline">' + bits.join('<span class="es-dot" aria-hidden="true">·</span>') + '</p>' +
        '<div class="es-hero-actions" data-es-actions></div>' +
      '</div>' +
      '<div class="tricolor-bar tricolor-bar--sm" aria-hidden="true"><span></span><span></span><span></span></div>' +
    '</header>';
  }

  function chapterNavHtml(present) {
    if (present.length < 2) return '';
    return '<nav class="es-chapnav" aria-label="Chapters" data-es-chapnav><div class="es-chapnav-inner">' + present.map(function (c) {
      return '<a href="#' + c.key + '" class="es-chapnav-link es-chapnav-link--' + c.phase + '" data-es-navlink="' + c.key + '"><span class="es-chapnav-n">' + c.n + '</span><span>' + esc(c.short || c.title) + '</span><i class="es-chapnav-fill" aria-hidden="true"></i></a>';
    }).join('') + '</div></nav>';
  }

  function renderReader() {
    var doc = S.doc;
    var ctx = { ig: S.ig, photos: [], first: { done: false }, manager: S.manager };
    var present = [];
    var chapters = CHAPTERS.map(function (c) {
      var h = chapterHtml(c, doc.chapters[c.key], ctx);
      if (h) present.push({ key: c.key, phase: c.phase, n: c.n, title: doc.chapters[c.key].title || c.title });
      return h;
    }).join('');
    S.photos = ctx.photos;
    root.innerHTML = heroHtml(doc, { published: S.meta && (S.meta.first_published_at || S.meta.published_at) }) +
      chapterNavHtml(present) +
      '<div class="es-chapters">' + chapters + '</div>' +
      '<footer class="es-end container">' +
        '<div class="es-end-mark" aria-hidden="true"><span></span><span></span><span></span></div>' +
        '<p class="es-end-text">More from <strong>' + esc(S.event.name) + '</strong></p>' +
        '<div class="es-end-links">' +
          '<a class="btn btn-primary btn-glow" href="event-album.html?event=' + encodeURIComponent(S.event.slug) + '#photos">' + I.cam + '<span>Photos</span></a>' +
          (S.igList.length ? '<a class="btn btn-outline" href="event-album.html?event=' + encodeURIComponent(S.event.slug) + '#instagram">' + G.ICON.ig + '<span>Instagram</span></a>' : '') +
          '<button type="button" class="btn btn-outline" data-es-share>' + I.share + '<span>Share</span></button>' +
        '</div>' +
        (S.meta && S.meta.published_at && S.meta.first_published_at && Math.abs(new Date(S.meta.published_at) - new Date(S.meta.first_published_at)) > 6e4
          ? '<p class="es-updated">Updated ' + esc(longDate(S.meta.published_at)) + '</p>' : '') +
      '</footer>';
    root.removeAttribute('aria-busy');
    renderActions();
    afterRender();
  }

  function renderActions() {
    var el = root.querySelector('[data-es-actions]');
    if (!el) return;
    el.innerHTML = '<button type="button" class="es-icon-btn" data-es-share aria-label="Share this story">' + I.share + '</button>' +
      (S.manager ? '<button type="button" class="btn btn-outline es-edit-btn" data-es-edit>' + I.edit + '<span>Edit story</span></button>' : '');
  }

  function renderMissing(message, canWrite) {
    root.removeAttribute('aria-busy');
    root.innerHTML = '<header class="es-hero"><div class="es-hero-glow" aria-hidden="true"></div><div class="es-hero-inner container">' +
      (S.event ? '<a class="es-kicker" href="event-album.html?event=' + encodeURIComponent(S.event.slug) + '">' + esc(S.event.name) + '</a>' : '<span class="es-kicker">LACMS events</span>') +
      '<h1 class="es-title">' + esc(message.title) + '</h1><p class="es-dek">' + esc(message.text) + '</p>' +
      '<div class="es-hero-actions">' +
        (canWrite ? '<button type="button" class="btn btn-primary btn-glow" data-es-edit>' + I.edit + '<span>Write the story</span></button>' : '') +
        (S.event ? '<a class="btn btn-outline" href="event-album.html?event=' + encodeURIComponent(S.event.slug) + '">Go to the event page</a>' : '<a class="btn btn-outline" href="events.html">See all events</a>') +
      '</div></div></header>';
  }

  // ---- Interactions -----------------------------------------------------------------------------------------------
  root.addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('[data-es-edit]')) { startEditing(); return; }
    if (t.closest('[data-es-share]')) { share(); return; }
    var ph = t.closest('[data-es-photo]');
    if (ph && !root.classList.contains('is-editing')) { openPhoto(+ph.getAttribute('data-es-photo')); return; }
    var card = t.closest('[data-eig-card]');
    if (card && !root.classList.contains('is-editing')) {
      var it = S.ig[card.getAttribute('data-eig-card')];
      if (!it) return;
      if (it.kind === 'story') {
        var stories = S.igList.filter(function (x) { return x.kind === 'story' && (x.active || S.manager); });
        G.openStories(stories, stories.indexOf(it), S.event);
      } else G.openPost(it, S.igList.filter(function (x) { return x.kind === 'post'; }));
      return;
    }
    var nav = t.closest('[data-es-navlink]');
    if (nav) {
      e.preventDefault();
      var target = document.getElementById(nav.getAttribute('data-es-navlink'));
      if (target) {
        var y = target.getBoundingClientRect().top + window.scrollY - 110;
        window.scrollTo({ top: y, behavior: reduceMotion ? 'auto' : 'smooth' });
        try { history.replaceState(null, '', '#' + target.id); } catch (er) { /* ignore */ }
      }
    }
  });

  function share() {
    var u = window.location.origin + window.location.pathname + '?event=' + encodeURIComponent(slug);
    var title = (S.doc && S.doc.title) || (S.event && S.event.name) || 'LACMS';
    if (navigator.share) { navigator.share({ title: title, text: S.doc && S.doc.dek ? S.doc.dek : undefined, url: u }).catch(function () {}); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(u).then(function () { G.toast('Link copied.'); }, function () { window.prompt('Copy this link', u); });
    else window.prompt('Copy this link', u);
  }

  // Reading progress, the chapter bar and the numbers that count up.
  var io = null, statIo = null;
  function afterRender() {
    if (io) io.disconnect();
    if (statIo) statIo.disconnect();
    var nav = root.querySelector('[data-es-chapnav]');
    var chapters = Array.prototype.slice.call(root.querySelectorAll('[data-es-chapter]'));
    if (nav && 'IntersectionObserver' in window) {
      io = new IntersectionObserver(function () { syncNav(); }, { rootMargin: '-40% 0px -55% 0px' });
      chapters.forEach(function (c) { io.observe(c); });
    }
    if ('IntersectionObserver' in window && !reduceMotion) {
      statIo = new IntersectionObserver(function (es) {
        es.forEach(function (en) { if (en.isIntersecting) { countUp(en.target); statIo.unobserve(en.target); } });
      }, { threshold: 0.6 });
      root.querySelectorAll('.es-stat-v').forEach(function (s) { statIo.observe(s); });
    }
    root.querySelectorAll('.es-photo-btn img').forEach(function (img) {
      var b = img.parentNode;
      if (img.complete && img.naturalWidth) b.classList.add('is-loaded');
      else { img.addEventListener('load', function () { b.classList.add('is-loaded'); }, { once: true }); img.addEventListener('error', function () { b.classList.add('is-loaded', 'is-broken'); }, { once: true }); }
    });
    onScroll();
    if (window.location.hash && /^#(before|day|after)$/.test(window.location.hash)) {
      var tgt = document.getElementById(window.location.hash.slice(1));
      if (tgt) setTimeout(function () { window.scrollTo({ top: tgt.getBoundingClientRect().top + window.scrollY - 110 }); }, 60);
    }
  }
  // "120", "£340", "4.8/5", "1,200+" -> counts the first number up, keeps the rest.
  function countUp(el) {
    var raw = el.getAttribute('data-count') || '';
    var m = raw.match(/^(\D*)(\d[\d,]*(?:\.\d+)?)(.*)$/);
    if (!m) return;
    var target = parseFloat(m[2].replace(/,/g, ''));
    if (!isFinite(target) || target === 0) return;
    var dec = (m[2].split('.')[1] || '').length;
    var commas = m[2].indexOf(',') !== -1 || target >= 10000;
    var t0 = performance.now(), dur = Math.min(1600, 500 + target * 4);
    (function step(now) {
      var p = Math.min(1, (now - t0) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      var v = (target * e).toFixed(dec);
      if (commas) v = Number(v).toLocaleString('en-GB', { minimumFractionDigits: dec, maximumFractionDigits: dec });
      el.textContent = m[1] + v + m[3];
      if (p < 1) requestAnimationFrame(step); else el.textContent = raw;
    })(t0);
  }
  var bar = document.querySelector('[data-es-progress]');
  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var art = root.querySelector('.es-chapters');
      if (bar && art) {
        var r = art.getBoundingClientRect();
        var total = r.height - window.innerHeight * 0.6;
        var p = total > 0 ? Math.min(1, Math.max(0, -r.top / total)) : 0;
        bar.style.transform = 'scaleX(' + p + ')';
      }
      syncNav();
    });
  }
  function syncNav() {
    var nav = root.querySelector('[data-es-chapnav]');
    if (!nav) return;
    var mid = window.innerHeight * 0.42;
    var current = null;
    root.querySelectorAll('[data-es-chapter]').forEach(function (c) {
      var r = c.getBoundingClientRect();
      var link = nav.querySelector('[data-es-navlink="' + c.id + '"]');
      if (!link) return;
      var p = r.height > 0 ? Math.min(1, Math.max(0, (mid - r.top) / r.height)) : 0;
      link.querySelector('.es-chapnav-fill').style.transform = 'scaleX(' + p + ')';
      if (r.top <= mid && r.bottom > mid) current = c.id;
    });
    nav.querySelectorAll('[data-es-navlink]').forEach(function (l) {
      var on = l.getAttribute('data-es-navlink') === current;
      l.classList.toggle('is-on', on);
      if (on) l.setAttribute('aria-current', 'true'); else l.removeAttribute('aria-current');
    });
    nav.classList.toggle('is-stuck', nav.getBoundingClientRect().top <= 72);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);

  // ---- Photo viewer -------------------------------------------------------------------------------------------
  var PV = { el: null, i: 0, last: null };
  function openPhoto(i) {
    if (!S.photos.length) return;
    if (!PV.el) {
      PV.el = document.createElement('dialog');
      PV.el.className = 'es-viewer';
      PV.el.setAttribute('aria-label', 'Photo');
      PV.el.innerHTML = '<figure class="es-viewer-fig"><img data-v-img alt=""><figcaption data-v-cap></figcaption></figure>' +
        '<span class="es-viewer-count" data-v-count></span>' +
        '<button type="button" class="es-viewer-btn es-viewer-close" data-v-close aria-label="Close">' + I.close + '</button>' +
        '<button type="button" class="es-viewer-btn es-viewer-prev" data-v-go="-1" aria-label="Previous photo">' + I.prev + '</button>' +
        '<button type="button" class="es-viewer-btn es-viewer-next" data-v-go="1" aria-label="Next photo">' + I.next + '</button>';
      document.body.appendChild(PV.el);
      PV.el.addEventListener('click', function (e) {
        if (e.target.closest('[data-v-close]') || e.target === PV.el || e.target.classList.contains('es-viewer-fig')) closePhoto();
        var g = e.target.closest('[data-v-go]');
        if (g) showPhoto(PV.i + (+g.getAttribute('data-v-go')));
      });
      PV.el.addEventListener('cancel', function (e) { e.preventDefault(); closePhoto(); });
      PV.el.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowRight') showPhoto(PV.i + 1);
        else if (e.key === 'ArrowLeft') showPhoto(PV.i - 1);
      });
      var sx = null, sy = 0;
      PV.el.addEventListener('pointerdown', function (e) { if (e.pointerType !== 'mouse') { sx = e.clientX; sy = e.clientY; } });
      PV.el.addEventListener('pointerup', function (e) {
        if (sx === null) return;
        var dx = e.clientX - sx, dy = e.clientY - sy; sx = null;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) showPhoto(PV.i + (dx < 0 ? 1 : -1));
        else if (dy > 100 && Math.abs(dy) > Math.abs(dx) * 1.5) closePhoto();
      });
    }
    PV.last = document.activeElement;
    document.documentElement.classList.add('eig-lock');
    PV.el.showModal();
    requestAnimationFrame(function () { PV.el.classList.add('is-in'); });
    showPhoto(i);
  }
  function showPhoto(i) {
    var n = S.photos.length;
    PV.i = ((i % n) + n) % n;
    var p = S.photos[PV.i];
    var img = PV.el.querySelector('[data-v-img]');
    img.src = photoUrl(p.thumb || p.path);
    img.alt = p.alt || p.caption || '';
    var full = new Image();
    full.onload = function () { if (S.photos[PV.i] === p) img.src = full.src; };
    full.src = photoUrl(p.path);
    PV.el.querySelector('[data-v-cap]').textContent = p.caption || '';
    PV.el.querySelector('[data-v-count]').textContent = n > 1 ? (PV.i + 1) + ' / ' + n : '';
    PV.el.querySelectorAll('[data-v-go]').forEach(function (b) { b.hidden = n < 2; });
  }
  function closePhoto() {
    PV.el.classList.remove('is-in');
    setTimeout(function () { PV.el.close(); document.documentElement.classList.remove('eig-lock'); if (PV.last) PV.last.focus({ preventScroll: true }); }, reduceMotion ? 0 : 160);
  }

  // ---- Loading ------------------------------------------------------------------------------------------------
  function startEditing() {
    var go = function () {
      if (!window.LACMSStoryEditor) return;
      window.LACMSStoryEditor.start(API);
    };
    if (window.LACMSStoryEditor) { go(); return; }
    var s = document.createElement('script');
    s.src = 'js/event-story-editor.js?v=20261211-1';
    s.onload = go;
    s.onerror = function () { G.toast('Couldn\'t load the editor. Reload the page to try again.', true); };
    document.body.appendChild(s);
  }

  function setTitle() {
    var t = (S.doc && S.doc.title) || (S.event && S.event.name) || 'Event story';
    document.title = t + ' - LACMS';
    var desc = document.querySelector('meta[name="description"]');
    if (desc && S.doc && S.doc.dek) desc.setAttribute('content', S.doc.dek);
    var back = document.querySelector('[data-es-back]');
    if (back && S.event) {
      back.href = 'event-album.html?event=' + encodeURIComponent(S.event.slug);
      back.querySelector('[data-es-back-label]').textContent = S.event.name;
    }
  }

  function loadIg() {
    return G.load(S.event).then(function (r) {
      S.igList = r.items;
      S.ig = {};
      r.items.forEach(function (it) { S.ig[it.id] = it; });
    });
  }

  function load() {
    document.querySelectorAll('.nav-links a[href="events.html"]').forEach(function (a) { a.setAttribute('aria-current', 'page'); });
    if (!hasClient) { renderMissing({ title: 'Story unavailable', text: 'This story can\'t be loaded right now.' }); return; }
    if (!slug || !/^[a-z0-9-]+$/.test(slug)) { renderMissing({ title: 'Story not found', text: 'This event doesn\'t exist, or isn\'t on the website any more.' }); return; }
    Promise.all([
      Promise.resolve(supabaseClient.from('site_events').select('id, slug, name, summary, date_text, starts_on, ends_on, venue, is_active').eq('slug', slug).maybeSingle()),
      Promise.resolve(supabaseClient.rpc('get_event_article', { p_slug: slug })),
      G.canManage()
    ]).then(function (res) {
      if (res[0].error || !res[0].data) { renderMissing({ title: 'Story not found', text: 'This event doesn\'t exist, or isn\'t on the website any more.' }); return; }
      S.event = res[0].data;
      S.manager = !!res[2];
      var row = !res[1].error && res[1].data && res[1].data[0];
      if (row && row.doc) { S.doc = normaliseDoc(row.doc, S.event); S.meta = row; }
      return loadIg().then(function () {
        setTitle();
        if (S.doc) renderReader();
        else if (S.manager) renderMissing({ title: 'No story yet', text: 'Write up the build-up, the day and what came after. It stays a draft until you publish it.' }, true);
        else renderMissing({ title: 'The story is on its way', text: 'The write-up for this event hasn\'t been published yet. In the meantime, see the photos and Instagram on the event page.' });
        if (S.manager && (wantEdit || res[1].error)) {
          if (res[1].error && /function|schema cache/i.test(res[1].error.message || '')) G.toast(G.friendlyError(res[1].error), true);
          else if (wantEdit) startEditing();
        }
      });
    }).catch(function (err) { renderMissing({ title: 'Story unavailable', text: G.friendlyError(err) }); });
  }

  var API = {
    root: root,
    CHAPTERS: CHAPTERS,
    clean: clean,
    show: show,
    plain: plain,
    esc: esc,
    renderBlock: renderBlock,
    renderReader: function () { renderReader(); setTitle(); },
    renderMissing: renderMissing,
    heroHtml: heroHtml,
    wordCount: wordCount,
    emptyDoc: emptyDoc,
    normaliseDoc: normaliseDoc,
    blockId: blockId,
    photoUrl: photoUrl,
    eventDate: eventDate,
    longDate: longDate,
    loadIg: loadIg,
    state: S,
    I: I
  };
  window.LACMSStory = API;

  load();
})();
