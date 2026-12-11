// The on-page editor for event articles (migration 150). Loaded by js/event-story.js for the committee.
//
// What you edit looks the same as what visitors will read: the cover, headline, standfirst and byline at the top,
// then three chapters (the build-up, on the day, afterwards), each a list of blocks.
//
// Blocks: text, heading, pull quote, list, photo (from the event's album or uploaded), a row of photos, an Instagram
// post or story attached to the event, key numbers, a timeline moment, a callout and a divider.
//   * + between blocks (or "/" in an empty line) adds one; the ⋮ menu moves, converts, duplicates or deletes it.
//   * Select text for bold, italic and links (or Ctrl/Cmd + B, I, K). Enter starts a new paragraph,
//     Shift+Enter a new line, Backspace at the start of a paragraph joins it to the one above.
//   * Pasting brings in plain text; blank lines become new paragraphs.
//
// Saving: the draft saves itself a second after you stop typing (and a copy is kept on this device in case the
// connection drops). Nothing is public until you press Publish; later edits stay in the draft until you press
// Publish changes. If someone else saves the same article while you're editing, you choose whose version to keep.
// History lists every published version, to preview or bring back as the draft.
(function () {
  'use strict';

  var G = window.LACMSEventIG;
  var A = window.LACMSAlbums;
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var sb = function () { return supabaseClient; };

  var SVG = function (p, sw) { return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 1.9) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; };
  var IC = {
    text: SVG('<line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="14" y2="17"/>'),
    h: SVG('<path d="M6 4v16M18 4v16M6 12h12"/>', 2.2),
    quote: SVG('<path d="M7 7h4v4c0 3-1.5 5-4 6M15 7h4v4c0 3-1.5 5-4 6"/>'),
    list: SVG('<line x1="9" y1="6" x2="20" y2="6"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="18" x2="20" y2="18"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/>'),
    photo: SVG('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M21 16l-5-4-4 3-3-2-6 5"/>'),
    gallery: SVG('<rect x="2.5" y="5" width="8.5" height="14" rx="1.5"/><rect x="13" y="5" width="8.5" height="6.5" rx="1.5"/><rect x="13" y="12.5" width="8.5" height="6.5" rx="1.5"/>'),
    ig: SVG('<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.5" cy="6.5" r="0.9" fill="currentColor" stroke="none"/>'),
    stats: SVG('<line x1="6" y1="20" x2="6" y2="12"/><line x1="12" y1="20" x2="12" y2="5"/><line x1="18" y1="20" x2="18" y2="9"/>', 2.2),
    moment: SVG('<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/>'),
    callout: SVG('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
    divider: SVG('<line x1="3" y1="12" x2="21" y2="12"/><circle cx="7" cy="12" r="0.6" fill="currentColor"/>'),
    plus: SVG('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>', 2.2),
    more: SVG('<circle cx="12" cy="5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/>'),
    up: SVG('<polyline points="18 15 12 9 6 15"/>', 2.2),
    down: SVG('<polyline points="6 9 12 15 18 9"/>', 2.2),
    copy: SVG('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'),
    trash: SVG('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>'),
    bold: SVG('<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>', 2.4),
    italic: SVG('<line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/>', 2.2),
    link: SVG('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
    unlink: SVG('<path d="M18.8 13.4l1.7-1.7a5 5 0 0 0-7-7l-1.7 1.7M5.2 10.6l-1.7 1.7a5 5 0 0 0 7 7l1.7-1.7"/><line x1="4" y1="4" x2="20" y2="20"/>'),
    eye: SVG('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'),
    history: SVG('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/><polyline points="12 7 12 12 15 14"/>'),
    close: SVG('<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>', 2.2),
    check: SVG('<polyline points="20 6 9 17 4 12"/>', 2.6),
    upload: SVG('<path d="M12 16V4"/><polyline points="7 9 12 4 17 9"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>'),
    spark: SVG('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>'),
    move: SVG('<polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/><polyline points="15 19 12 22 9 19"/><polyline points="19 9 22 12 19 15"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/>')
  };

  var TYPES = [
    { t: 'p', label: 'Text', icon: 'text', desc: 'A paragraph' },
    { t: 'h', label: 'Heading', icon: 'h', desc: 'A small section title' },
    { t: 'quote', label: 'Pull quote', icon: 'quote', desc: 'Something someone said' },
    { t: 'list', label: 'List', icon: 'list', desc: 'Bullets or numbers' },
    { t: 'photo', label: 'Photo', icon: 'photo', desc: 'From the album or upload' },
    { t: 'gallery', label: 'Photo row', icon: 'gallery', desc: '2 to 4 photos side by side' },
    { t: 'ig', label: 'Instagram', icon: 'ig', desc: 'A post or story from the event' },
    { t: 'stats', label: 'Key numbers', icon: 'stats', desc: 'Attendance, money raised…' },
    { t: 'moment', label: 'Moment', icon: 'moment', desc: 'A time on the night, for a timeline' },
    { t: 'callout', label: 'Callout', icon: 'callout', desc: 'A highlighted note' },
    { t: 'divider', label: 'Divider', icon: 'divider', desc: 'A break between sections' }
  ];
  var TEXTY = { p: 1, h: 1, quote: 1, callout: 1 };

  function start(API) {
    var root = API.root, esc = API.esc, S = API.state, ev = S.event;
    if (!ev) return;
    var CH = API.CHAPTERS;
    var LS_KEY = 'lacms-story-' + ev.id;

    var E = {
      doc: null, base: null, published: null, publishedAt: null, exists: false,
      dirty: false, saving: false, saveTimer: 0, lastSaved: null, offline: false, conflict: false,
      album: null, preview: false, statusTimer: 0
    };

    // ---- Loading -------------------------------------------------------------------------------------------------
    root.setAttribute('aria-busy', 'true');
    Promise.all([
      Promise.resolve(sb().from('event_articles').select('*').eq('event_id', ev.id).maybeSingle()),
      Promise.resolve(sb().from('event_photos').select('id, storage_path, thumb_path, width, height, caption, is_cover, is_active, display_order, created_at').eq('event_id', ev.id)
        .order('is_cover', { ascending: false }).order('display_order', { ascending: true }).order('created_at', { ascending: true }))
    ]).then(function (r) {
      if (r[0].error) throw r[0].error;
      E.album = r[1].error ? [] : (r[1].data || []);
      var row = r[0].data;
      if (row) {
        E.exists = true;
        E.doc = API.normaliseDoc(row.draft, ev);
        E.base = row.draft_updated_at;
        E.published = row.published;
        E.publishedAt = row.published_at;
        E.lastSaved = row.draft_updated_at;
      } else {
        E.doc = API.normaliseDoc(null, ev);
      }
      ensureIds();
      // Unsaved edits from this device (the connection dropped, or the tab closed mid-save)?
      var local = null;
      try { local = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { local = null; }
      if (local && local.doc && (local.base || null) === (E.base || null) && JSON.stringify(local.doc) !== JSON.stringify(E.doc)) {
        E.pendingLocal = local;
      } else if (local) { try { localStorage.removeItem(LS_KEY); } catch (e) { /* ignore */ } }
      root.removeAttribute('aria-busy');
      document.body.classList.add('es-editing-page');
      root.classList.add('is-editing');
      renderEditor();
      try { history.replaceState(null, '', window.location.pathname + '?event=' + encodeURIComponent(ev.slug) + '&edit=1'); } catch (e) { /* ignore */ }
    }).catch(function (err) {
      root.removeAttribute('aria-busy');
      G.toast(G.friendlyError(err), true);
    });

    function ensureIds() {
      CH.forEach(function (c) { E.doc.chapters[c.key].blocks.forEach(function (b) { if (!b.id) b.id = API.blockId(); }); });
    }
    function isEmptyDoc() {
      return !E.doc.dek && !E.doc.cover && CH.every(function (c) { return !E.doc.chapters[c.key].blocks.length; });
    }

    // ---- Rendering ---------------------------------------------------------------------------------------------
    function renderEditor() {
      E.preview = false;
      var d = E.doc;
      var cover = d.cover && d.cover.path ? d.cover : null;
      var html =
        barHtml() +
        (E.pendingLocal ? '<div class="ese-banner" data-ese-local><p><strong>Unsaved changes found on this device.</strong> They were made here but never reached the server.</p>' +
          '<div><button type="button" class="btn btn-primary ese-sm" data-ese-act="restore-local">Bring them back</button><button type="button" class="btn btn-outline ese-sm" data-ese-act="drop-local">Discard</button></div></div>' : '') +
        '<div class="ese-banner ese-banner--warn" data-ese-conflict hidden></div>' +
        '<header class="es-hero ese-hero' + (cover ? ' es-hero--cover' : '') + '">' +
          (cover ? '<div class="es-hero-media"><img src="' + esc(API.photoUrl(cover.path)) + '" alt=""></div>' : '<div class="es-hero-glow" aria-hidden="true"></div>') +
          '<div class="es-hero-inner container">' +
            '<div class="ese-cover-tools">' +
              '<button type="button" class="ese-chip" data-ese-act="cover">' + IC.photo + '<span>' + (cover ? 'Change cover' : 'Add a cover photo') + '</span></button>' +
              (cover ? '<button type="button" class="ese-chip" data-ese-act="cover-remove">' + IC.close + '<span>Remove</span></button>' : '') +
            '</div>' +
            '<span class="es-kicker">' + esc(ev.name) + (API.eventDate(ev) ? ' · ' + esc(API.eventDate(ev)) : '') + '</span>' +
            '<h1 class="es-title ese-text" contenteditable="true" data-f="title" data-plain data-ph="Headline" spellcheck="true">' + esc(d.title) + '</h1>' +
            '<p class="es-dek ese-text" contenteditable="true" data-f="dek" data-plain data-ph="Standfirst: one or two lines that sum up the night" spellcheck="true">' + esc(d.dek) + '</p>' +
            '<p class="es-byline ese-byline"><span>By</span> <span class="ese-text" contenteditable="true" data-f="byline" data-plain data-ph="who wrote it (optional)">' + esc(d.byline) + '</span></p>' +
          '</div>' +
          '<div class="tricolor-bar tricolor-bar--sm" aria-hidden="true"><span></span><span></span><span></span></div>' +
        '</header>' +
        (isEmptyDoc() ? quickStartHtml() : '') +
        '<div class="es-chapters ese-chapters">' + CH.map(chapterHtml).join('') + '</div>' +
        '<div class="ese-pop" data-ese-pop hidden></div>' +
        '<div class="ese-fmt" data-ese-fmt role="toolbar" aria-label="Text formatting" hidden>' +
          '<button type="button" data-fmt="bold" aria-label="Bold">' + IC.bold + '</button>' +
          '<button type="button" data-fmt="italic" aria-label="Italic">' + IC.italic + '</button>' +
          '<button type="button" data-fmt="link" aria-label="Link">' + IC.link + '</button>' +
          '<button type="button" data-fmt="unlink" aria-label="Remove link">' + IC.unlink + '</button>' +
        '</div>';
      root.innerHTML = html;
      updateBar();
    }

    function barHtml() {
      return '<div class="ese-bar" data-ese-bar role="region" aria-label="Story editor">' +
        '<div class="ese-bar-inner container">' +
          '<span class="ese-state" data-ese-state></span>' +
          '<span class="ese-saved" data-ese-saved aria-live="polite"></span>' +
          '<span class="ese-bar-sp"></span>' +
          '<button type="button" class="ese-bar-btn" data-ese-act="preview">' + IC.eye + '<span>Preview</span></button>' +
          '<button type="button" class="ese-bar-btn" data-ese-act="history">' + IC.history + '<span>History</span></button>' +
          '<button type="button" class="ese-bar-btn ese-bar-more" data-ese-act="more" aria-label="More options">' + IC.more + '</button>' +
          '<button type="button" class="btn btn-primary btn-glow ese-publish" data-ese-act="publish">Publish</button>' +
          '<button type="button" class="ese-bar-btn ese-done" data-ese-act="done">' + IC.check + '<span>Done</span></button>' +
        '</div></div>';
    }

    function quickStartHtml() {
      var igN = S.igList.length, phN = (E.album || []).filter(function (p) { return p.is_active; }).length;
      return '<div class="container ese-quick" data-ese-quick>' +
        '<span class="ese-quick-icon" aria-hidden="true">' + IC.spark + '</span>' +
        '<div><strong>Start from what the event already has</strong>' +
        '<p>Lays out the three chapters with ' + (phN ? 'a cover and a row of photos from the album' : 'spaces for photos') + (igN ? ', the ' + igN + ' Instagram ' + (igN === 1 ? 'post or story' : 'posts and stories') + ' in the right chapters' : '') + ', a timeline for the day and key numbers, ready for your words.</p></div>' +
        '<div class="ese-quick-btns"><button type="button" class="btn btn-primary" data-ese-act="quickstart">Lay it out for me</button><button type="button" class="btn btn-outline" data-ese-act="blank">Start blank</button></div>' +
      '</div>';
    }

    function chapterHtml(c) {
      var ch = E.doc.chapters[c.key];
      var blocks = ch.blocks;
      return '<section class="es-chapter es-chapter--' + c.phase + ' ese-chapter" data-ch="' + c.key + '" id="' + c.key + '">' +
        '<header class="es-chapter-head"><span class="es-chapter-n" aria-hidden="true">' + c.n + '</span>' +
          '<h2 class="ese-text" contenteditable="true" data-f="chapter" data-ch-title="' + c.key + '" data-plain data-ph="' + esc(c.title) + '">' + esc(ch.title) + '</h2></header>' +
        '<p class="ese-hint">' + esc(c.hint) + '</p>' +
        '<div class="es-body ese-blocks" data-blocks="' + c.key + '">' +
          blocks.map(function (b, i) { return insHtml(c.key, i) + blockHtml(b); }).join('') +
          '<div class="ese-add"><button type="button" class="ese-add-btn" data-ins="' + c.key + ':' + blocks.length + '">' + IC.plus + '<span>Add to ' + esc(ch.title || c.title) + '</span></button>' +
          (blocks.length ? '' : '<span class="ese-add-tip">or start typing below</span>') + '</div>' +
          (blocks.length ? '' : '<p class="ese-text ese-starter" contenteditable="true" data-starter="' + c.key + '" data-ph="' + esc(c.hint) + '"></p>') +
        '</div>' +
      '</section>';
    }
    function insHtml(ch, i) {
      return '<div class="ese-ins"><button type="button" class="ese-ins-btn" data-ins="' + ch + ':' + i + '" aria-label="Add a block here">' + IC.plus + '</button></div>';
    }

    function textEl(tag, cls, key, html, ph, plainField) {
      return '<' + tag + ' class="' + cls + ' ese-text" contenteditable="true" data-k="' + key + '"' + (plainField ? ' data-plain' : '') + ' data-ph="' + esc(ph) + '" spellcheck="true">' + html + '</' + tag + '>';
    }

    function blockHtml(b) {
      var inner = '';
      switch (b.t) {
        case 'p': inner = textEl('p', 'ese-p', 'html', API.clean(b.html), 'Write something, or type / for more'); break;
        case 'h': inner = textEl('h3', 'es-h', 'text', esc(b.text || ''), 'Heading', true); break;
        case 'quote':
          inner = '<blockquote class="es-quote"><span class="es-quote-mark" aria-hidden="true">' + API.I.quote + '</span>' +
            textEl('p', '', 'html', API.clean(b.html), 'What did they say?') +
            textEl('cite', '', 'cite', esc(b.cite || ''), 'Who said it', true) + '</blockquote>';
          break;
        case 'list':
          var tag = b.ordered ? 'ol' : 'ul';
          var items = (b.items && b.items.length ? b.items : ['']).map(function (x) { return '<li>' + API.clean(x) + '</li>'; }).join('');
          inner = '<' + tag + ' class="es-list ese-text ese-listed" contenteditable="true" data-k="items" data-ph="List item">' + items + '</' + tag + '>';
          break;
        case 'photo':
          inner = '<figure class="es-figure es-figure--' + (b.size || 'normal') + '">' +
            (b.photo ? '<div class="ese-media"><img src="' + esc(API.photoUrl(b.photo.thumb || b.photo.path)) + '" alt="">' +
              '<div class="ese-media-tools"><button type="button" class="ese-chip" data-ese-bact="photo-pick">' + IC.photo + '<span>Replace</span></button>' +
              '<span class="ese-seg" role="group" aria-label="Size">' + ['normal', 'wide', 'full'].map(function (s) {
                return '<button type="button" data-ese-bact="size" data-size="' + s + '" aria-pressed="' + ((b.size || 'normal') === s) + '">' + { normal: 'Normal', wide: 'Wide', full: 'Full width' }[s] + '</button>';
              }).join('') + '</span></div></div>'
              : '<button type="button" class="ese-placeholder" data-ese-bact="photo-pick">' + IC.photo + '<span>Choose a photo</span></button>') +
            textEl('figcaption', '', 'caption', esc(b.caption || ''), 'Caption (optional)', true) + '</figure>';
          break;
        case 'gallery':
          var ps = b.photos || [];
          inner = '<figure class="es-figure es-figure--wide es-gallery es-gallery--' + Math.max(1, Math.min(ps.length, 4)) + '">' +
            '<div class="es-gallery-grid ese-gallery">' + ps.map(function (p, i) {
              return '<div class="ese-gal-item" style="--r:' + ((p.w && p.h) ? (p.w / p.h).toFixed(4) : 1.5) + '"><img src="' + esc(API.photoUrl(p.thumb || p.path)) + '" alt="">' +
                '<button type="button" class="ese-x" data-ese-bact="gal-remove" data-i="' + i + '" aria-label="Remove this photo">' + IC.close + '</button></div>';
            }).join('') +
            (ps.length < 4 ? '<button type="button" class="ese-placeholder ese-gal-add" data-ese-bact="gal-add">' + IC.plus + '<span>' + (ps.length ? 'Add' : 'Choose photos') + '</span></button>' : '') +
            '</div>' + textEl('figcaption', '', 'caption', esc(b.caption || ''), 'Caption (optional)', true) + '</figure>';
          break;
        case 'ig':
          var it = b.item && S.ig[b.item];
          inner = '<div class="es-ig">' + (it ? '<div class="ese-igwrap">' + G.cardHtml(it) + '<button type="button" class="ese-chip ese-igchange" data-ese-bact="ig-pick">' + IC.ig + '<span>Change</span></button></div>'
              : (b.item ? '<p class="ese-missing">This Instagram item was taken off the event. Choose another, or delete the block.</p>' : '') +
                '<button type="button" class="ese-placeholder" data-ese-bact="ig-pick">' + IC.ig + '<span>Choose an Instagram post or story</span></button>') +
            textEl('p', 'es-ig-cap', 'caption', esc(b.caption || ''), 'Caption (optional)', true) + '</div>';
          break;
        case 'stats':
          var st = b.items && b.items.length ? b.items : [{ value: '', label: '' }];
          inner = '<div class="es-stats es-stats--' + st.length + ' ese-stats">' + st.map(function (x, i) {
            return '<div class="es-stat" data-si="' + i + '">' +
              '<span class="es-stat-v ese-text" contenteditable="true" data-k="sv" data-plain data-ph="120">' + esc(x.value || '') + '</span>' +
              '<span class="es-stat-l ese-text" contenteditable="true" data-k="sl" data-plain data-ph="people came">' + esc(x.label || '') + '</span>' +
              (st.length > 1 ? '<button type="button" class="ese-x" data-ese-bact="stat-remove" data-i="' + i + '" aria-label="Remove this number">' + IC.close + '</button>' : '') +
            '</div>';
          }).join('') + (st.length < 4 ? '<button type="button" class="ese-placeholder ese-stat-add" data-ese-bact="stat-add">' + IC.plus + '<span>Add a number</span></button>' : '') + '</div>';
          break;
        case 'moment':
          inner = '<div class="es-timeline"><div class="es-moment">' +
            '<span class="es-moment-time">' + API.I.clock + textEl('span', 'ese-time', 'time', esc(b.time || ''), '19:30', true) + '</span>' +
            '<div class="es-moment-body">' + textEl('h4', '', 'title', esc(b.title || ''), 'What happened', true) + textEl('p', '', 'html', API.clean(b.html), 'Tell the moment (optional)') + '</div>' +
          '</div></div>';
          break;
        case 'callout':
          inner = '<aside class="es-callout">' + textEl('span', 'es-callout-emoji ese-emoji', 'emoji', esc(b.emoji || ''), '✨', true) + textEl('p', '', 'html', API.clean(b.html), 'A note worth highlighting') + '</aside>';
          break;
        case 'divider': inner = '<hr class="es-divider">'; break;
      }
      return '<div class="ese-block ese-block--' + b.t + '" data-id="' + esc(b.id) + '">' +
        '<button type="button" class="ese-handle" data-ese-menu aria-label="Block options" aria-haspopup="menu">' + IC.more + '</button>' +
        inner + '</div>';
    }

    function rerenderChapter(key, focus) {
      var sec = $('[data-ch="' + key + '"]', root);
      if (!sec) { renderEditor(); return; }
      var c = CH.filter(function (x) { return x.key === key; })[0];
      var tmp = document.createElement('div');
      tmp.innerHTML = chapterHtml(c);
      sec.replaceWith(tmp.firstChild);
      if (focus) focusBlock(focus.id, focus.at);
    }
    function focusBlock(id, at) {
      var el = $('.ese-block[data-id="' + id + '"]', root);
      if (!el) return;
      var t = $('.ese-text', el);
      if (!t) { el.scrollIntoView({ block: 'nearest' }); return; }
      t.focus({ preventScroll: true });
      placeCaret(t, at === 'start' ? 'start' : at === 'end' ? 'end' : at);
      var r = el.getBoundingClientRect();
      if (r.top < 120 || r.bottom > window.innerHeight - 40) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    function placeCaret(el, where) {
      var sel = window.getSelection();
      var r = document.createRange();
      if (typeof where === 'number') {
        // a character offset into the text
        var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        var n, left = where, done = false;
        while ((n = walker.nextNode())) {
          if (n.nodeValue.length >= left) { r.setStart(n, left); done = true; break; }
          left -= n.nodeValue.length;
        }
        if (!done) { r.selectNodeContents(el); r.collapse(false); }
      } else { r.selectNodeContents(el); r.collapse(where === 'start'); }
      sel.removeAllRanges();
      sel.addRange(r);
    }

    // ---- Model helpers ----------------------------------------------------------------------------------------
    function locate(id) {
      for (var k = 0; k < CH.length; k++) {
        var list = E.doc.chapters[CH[k].key].blocks;
        for (var i = 0; i < list.length; i++) if (list[i].id === id) return { ch: CH[k].key, list: list, i: i, b: list[i] };
      }
      return null;
    }
    function newBlock(t) {
      var b = { id: API.blockId(), t: t };
      if (t === 'p' || t === 'quote' || t === 'callout' || t === 'moment') b.html = '';
      if (t === 'h') b.text = '';
      if (t === 'list') { b.items = ['']; b.ordered = false; }
      if (t === 'photo') { b.photo = null; b.size = 'normal'; }
      if (t === 'gallery') b.photos = [];
      if (t === 'stats') b.items = [{ value: '', label: '' }, { value: '', label: '' }];
      return b;
    }
    function insertBlock(ch, index, b, focusAt) {
      E.doc.chapters[ch].blocks.splice(index, 0, b);
      changed();
      rerenderChapter(ch, { id: b.id, at: focusAt || 'start' });
      var q = $('[data-ese-quick]', root);
      if (q) q.remove();
      if (b.t === 'photo') pickPhotos(false, function (ps) { if (ps[0]) { b.photo = ps[0]; if (!b.caption && ps[0].caption) b.caption = ps[0].caption; changed(); rerenderChapter(ch); } });
      if (b.t === 'gallery') pickPhotos(true, function (ps) { b.photos = ps.slice(0, 4); changed(); rerenderChapter(ch); });
      if (b.t === 'ig') pickIg(function (id) { b.item = id; changed(); rerenderChapter(ch); });
    }

    // ---- Typing ------------------------------------------------------------------------------------------------
    root.addEventListener('input', function (e) {
      var el = e.target.closest('.ese-text');
      if (!el) return;
      if (el.hasAttribute('data-starter')) {
        // Typing into an empty chapter makes its first paragraph.
        var ch = el.getAttribute('data-starter');
        var b = newBlock('p');
        b.html = API.clean(el.innerHTML);
        E.doc.chapters[ch].blocks.push(b);
        changed();
        var off = caretOffset(el);
        rerenderChapter(ch, { id: b.id, at: off });
        return;
      }
      readField(el);
      // "/" on its own in an empty paragraph opens the block menu.
      if (el.getAttribute('data-k') === 'html' && el.classList.contains('ese-p') && el.textContent === '/') {
        var blk = el.closest('.ese-block');
        openPalette(blk, { replace: blk.getAttribute('data-id') });
      }
      changed();
    });
    function readField(el) {
      var f = el.getAttribute('data-f');
      if (f) {
        var v = el.textContent.replace(/\s+/g, ' ');
        if (f === 'chapter') E.doc.chapters[el.getAttribute('data-ch-title')].title = v.trim().slice(0, 60);
        else E.doc[f] = v.slice(0, f === 'title' ? 140 : f === 'dek' ? 300 : 80);
        if (f === 'title') document.title = (v.trim() || ev.name) + ' - LACMS';
        return;
      }
      var blockEl = el.closest('.ese-block');
      if (!blockEl) return;
      var loc = locate(blockEl.getAttribute('data-id'));
      if (!loc) return;
      var b = loc.b, k = el.getAttribute('data-k');
      if (k === 'html') b.html = API.clean(el.innerHTML);
      else if (k === 'items') b.items = $$('li', el).map(function (li) { return API.clean(li.innerHTML); });
      else if (k === 'sv' || k === 'sl') {
        var i = +el.closest('[data-si]').getAttribute('data-si');
        b.items = b.items && b.items.length ? b.items : [{ value: '', label: '' }];
        b.items[i][k === 'sv' ? 'value' : 'label'] = el.textContent.trim().slice(0, k === 'sv' ? 16 : 60);
      } else if (k === 'emoji') b.emoji = Array.from(el.textContent.trim()).slice(0, 2).join('');
      else b[k] = el.textContent.replace(/\s+/g, ' ').slice(0, k === 'text' ? 120 : k === 'time' ? 20 : 300);
    }
    function caretOffset(el) {
      var sel = window.getSelection();
      if (!sel.rangeCount) return 0;
      var r = sel.getRangeAt(0).cloneRange();
      r.selectNodeContents(el);
      r.setEnd(sel.getRangeAt(0).endContainer, sel.getRangeAt(0).endOffset);
      return r.toString().length;
    }
    function atStart(el) {
      var sel = window.getSelection();
      if (!sel.rangeCount || !sel.isCollapsed) return false;
      return caretOffset(el) === 0;
    }

    root.addEventListener('keydown', function (e) {
      var el = e.target.closest && e.target.closest('.ese-text');
      if (!el) return;
      var mod = e.metaKey || e.ctrlKey;
      var plainField = el.hasAttribute('data-plain');
      if (mod && (e.key === 'b' || e.key === 'i' || e.key === 'u')) {
        e.preventDefault();
        if (!plainField && e.key !== 'u') { document.execCommand(e.key === 'b' ? 'bold' : 'italic'); readField(el); changed(); }
        return;
      }
      if (mod && e.key === 'k') { e.preventDefault(); if (!plainField) makeLink(el); return; }
      if (e.key === 'Escape') { closePop(); el.blur(); return; }
      var blockEl = el.closest('.ese-block');
      var k = el.getAttribute('data-k');
      if (e.key === 'Enter') {
        if (k === 'items') return; // lists: the browser adds a new item
        if (e.shiftKey && !plainField) return; // a line break
        e.preventDefault();
        if (el.getAttribute('data-f') === 'title') { var dk = $('[data-f="dek"]', root); if (dk) { dk.focus(); placeCaret(dk, 'end'); } return; }
        if (el.getAttribute('data-f') === 'dek') { var by = $('[data-f="byline"]', root); if (by) { by.focus(); placeCaret(by, 'end'); } return; }
        if (el.getAttribute('data-f') === 'chapter' || el.getAttribute('data-f') === 'byline') return;
        if (!blockEl) return;
        var loc = locate(blockEl.getAttribute('data-id'));
        if (!loc) return;
        if (loc.b.t === 'p' && k === 'html') { splitParagraph(el, loc); return; }
        // Anywhere else, Enter starts a new paragraph after the block.
        var nb = newBlock('p');
        loc.list.splice(loc.i + 1, 0, nb);
        changed();
        rerenderChapter(loc.ch, { id: nb.id, at: 'start' });
        return;
      }
      if (e.key === 'Backspace' && blockEl && atStart(el)) {
        var l = locate(blockEl.getAttribute('data-id'));
        if (!l) return;
        var isEmpty = !el.textContent.trim() && !$('img', el);
        if (l.b.t === 'p' && k === 'html') {
          var prev = l.list[l.i - 1];
          if (isEmpty) {
            e.preventDefault();
            l.list.splice(l.i, 1);
            changed();
            var target = prev || l.list[l.i];
            rerenderChapter(l.ch, target ? { id: target.id, at: prev ? 'end' : 'start' } : null);
            return;
          }
          if (prev && prev.t === 'p') {
            e.preventDefault();
            var joinAt = API.plain(prev.html).length;
            prev.html = API.clean((prev.html || '') + (prev.html && API.plain(prev.html) ? ' ' : '') + (l.b.html || ''));
            l.list.splice(l.i, 1);
            changed();
            rerenderChapter(l.ch, { id: prev.id, at: joinAt + (joinAt ? 1 : 0) });
          }
          return;
        }
        if (isEmpty && (l.b.t === 'h' || (l.b.t === 'quote' && k === 'html') || (l.b.t === 'callout' && k === 'html'))) {
          // An empty heading, quote or callout turns back into a paragraph.
          e.preventDefault();
          var p = newBlock('p'); p.id = l.b.id;
          l.list[l.i] = p;
          changed();
          rerenderChapter(l.ch, { id: p.id, at: 'start' });
        }
      }
    });
    function splitParagraph(el, loc) {
      var sel = window.getSelection();
      if (!sel.rangeCount) return;
      var r = sel.getRangeAt(0);
      r.deleteContents();
      var tail = document.createRange();
      tail.setStart(r.endContainer, r.endOffset);
      tail.setEnd(el, el.childNodes.length);
      var frag = tail.extractContents();
      var box = document.createElement('div');
      box.appendChild(frag);
      loc.b.html = API.clean(el.innerHTML);
      var nb = newBlock('p');
      nb.html = API.clean(box.innerHTML);
      loc.list.splice(loc.i + 1, 0, nb);
      changed();
      rerenderChapter(loc.ch, { id: nb.id, at: 'start' });
    }

    // Plain text only; blank lines become new paragraphs.
    root.addEventListener('paste', function (e) {
      var el = e.target.closest && e.target.closest('.ese-text');
      if (!el) return;
      var text = (e.clipboardData || window.clipboardData).getData('text/plain');
      if (text == null) return;
      e.preventDefault();
      text = text.replace(/\r\n?/g, '\n');
      if (el.hasAttribute('data-plain')) { document.execCommand('insertText', false, text.replace(/\s*\n\s*/g, ' ')); return; }
      var parts = text.split(/\n\s*\n/).map(function (x) { return x.trim(); }).filter(Boolean);
      var blockEl = el.closest('.ese-block');
      var loc = blockEl && locate(blockEl.getAttribute('data-id'));
      if (parts.length > 1 && loc && loc.b.t === 'p') {
        document.execCommand('insertHTML', false, linkify(parts[0]));
        readField(el);
        var last = null;
        parts.slice(1).forEach(function (pt, j) {
          var nb = newBlock('p'); nb.html = API.clean(linkify(pt));
          loc.list.splice(loc.i + 1 + j, 0, nb); last = nb;
        });
        changed();
        rerenderChapter(loc.ch, { id: last.id, at: 'end' });
        return;
      }
      document.execCommand('insertHTML', false, linkify(parts.join('\n\n') || text));
    });
    function linkify(t) {
      return esc(t).replace(/(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])/g, '<a href="$1">$1</a>').replace(/\n/g, '<br>');
    }

    // ---- Formatting toolbar ----------------------------------------------------------------------------------------
    var fmtFor = null;
    document.addEventListener('selectionchange', function () {
      var bar = $('[data-ese-fmt]', root);
      if (!bar || E.preview) return;
      var sel = window.getSelection();
      if (!sel.rangeCount || sel.isCollapsed) { bar.hidden = true; fmtFor = null; return; }
      var node = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentNode);
      var el = node && node.closest && node.closest('.ese-text');
      if (!el || el.hasAttribute('data-plain') || !root.contains(el)) { bar.hidden = true; fmtFor = null; return; }
      fmtFor = el;
      var rect = sel.getRangeAt(0).getBoundingClientRect();
      bar.hidden = false;
      var w = bar.offsetWidth;
      var x = Math.max(8, Math.min(window.innerWidth - w - 8, rect.left + rect.width / 2 - w / 2));
      var y = rect.top - bar.offsetHeight - 10;
      if (y < 70) y = rect.bottom + 10;
      bar.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
      var inLink = node.closest('a');
      $('[data-fmt="unlink"]', bar).hidden = !inLink;
      $('[data-fmt="bold"]', bar).classList.toggle('is-on', document.queryCommandState('bold'));
      $('[data-fmt="italic"]', bar).classList.toggle('is-on', document.queryCommandState('italic'));
    });
    root.addEventListener('mousedown', function (e) { if (e.target.closest('[data-ese-fmt]')) e.preventDefault(); });
    root.addEventListener('click', function (e) {
      var f = e.target.closest('[data-fmt]');
      if (!f || !fmtFor) return;
      var cmd = f.getAttribute('data-fmt');
      if (cmd === 'link') { makeLink(fmtFor); return; }
      document.execCommand(cmd === 'unlink' ? 'unlink' : cmd);
      readField(fmtFor);
      changed();
    });
    function makeLink(el) {
      var sel = window.getSelection();
      if (!sel.rangeCount) return;
      var range = sel.getRangeAt(0).cloneRange();
      var u = window.prompt('Link to (https://…)', 'https://');
      if (!u) return;
      u = u.trim();
      if (!/^(https?:\/\/|mailto:)/i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
      sel.removeAllRanges(); sel.addRange(range);
      if (range.collapsed) document.execCommand('insertHTML', false, '<a href="' + esc(u) + '">' + esc(u) + '</a>');
      else document.execCommand('createLink', false, u);
      readField(el);
      changed();
    }

    // ---- Clicks: bar, blocks, inserters -------------------------------------------------------------------------
    root.addEventListener('click', function (e) {
      var t = e.target;
      var act = t.closest('[data-ese-act]');
      if (act) { barAction(act.getAttribute('data-ese-act'), act); return; }
      var ins = t.closest('[data-ins]');
      if (ins) { var parts = ins.getAttribute('data-ins').split(':'); openPalette(ins, { ch: parts[0], index: +parts[1] }); return; }
      var menu = t.closest('[data-ese-menu]');
      if (menu) { openBlockMenu(menu.closest('.ese-block')); return; }
      var ba = t.closest('[data-ese-bact]');
      if (ba) { blockAction(ba); return; }
      var pop = t.closest('[data-ese-pop]');
      if (!pop) closePop();
      if (t.closest('[data-eig-card]')) e.preventDefault();
    });

    function blockAction(btn) {
      var blockEl = btn.closest('.ese-block');
      var loc = blockEl && locate(blockEl.getAttribute('data-id'));
      if (!loc) return;
      var b = loc.b, a = btn.getAttribute('data-ese-bact');
      if (a === 'photo-pick') pickPhotos(false, function (ps) { if (ps[0]) { b.photo = ps[0]; if (!b.caption && ps[0].caption) b.caption = ps[0].caption; changed(); rerenderChapter(loc.ch); } });
      else if (a === 'size') { b.size = btn.getAttribute('data-size'); changed(); rerenderChapter(loc.ch); }
      else if (a === 'gal-add') pickPhotos(true, function (ps) { b.photos = (b.photos || []).concat(ps).slice(0, 4); changed(); rerenderChapter(loc.ch); }, 4 - (b.photos || []).length);
      else if (a === 'gal-remove') { b.photos.splice(+btn.getAttribute('data-i'), 1); changed(); rerenderChapter(loc.ch); }
      else if (a === 'ig-pick') pickIg(function (id) { b.item = id; changed(); rerenderChapter(loc.ch); });
      else if (a === 'stat-add') { b.items = (b.items || []).concat([{ value: '', label: '' }]).slice(0, 4); changed(); rerenderChapter(loc.ch); var last = $$('.ese-block[data-id="' + b.id + '"] .es-stat-v', root).pop(); if (last) { last.focus(); } }
      else if (a === 'stat-remove') { b.items.splice(+btn.getAttribute('data-i'), 1); changed(); rerenderChapter(loc.ch); }
    }

    // ---- Popovers: block palette and block menu ------------------------------------------------------------
    var popAnchor = null;
    function closePop() {
      var pop = $('[data-ese-pop]', root);
      if (pop && !pop.hidden) { pop.hidden = true; pop.innerHTML = ''; if (popAnchor && popAnchor.focus && document.activeElement && pop.contains(document.activeElement)) popAnchor.focus(); popAnchor = null; }
    }
    function placePop(pop, anchor) {
      pop.hidden = false;
      var r = anchor.getBoundingClientRect();
      var w = pop.offsetWidth, h = pop.offsetHeight;
      var x = Math.max(8, Math.min(window.innerWidth - w - 8, r.left));
      var y = r.bottom + 6;
      if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 6);
      pop.style.left = Math.round(x + window.scrollX) + 'px';
      pop.style.top = Math.round(y + window.scrollY) + 'px';
    }
    function openPalette(anchor, where) {
      var pop = $('[data-ese-pop]', root);
      popAnchor = anchor;
      pop.className = 'ese-pop ese-palette';
      pop.setAttribute('role', 'menu');
      pop.innerHTML = '<p class="ese-pop-title">' + (where.replace ? 'Turn this line into' : 'Add a block') + '</p><div class="ese-palette-grid">' + TYPES.map(function (ty) {
        return '<button type="button" role="menuitem" data-type="' + ty.t + '">' + IC[ty.icon] + '<span><strong>' + esc(ty.label) + '</strong><small>' + esc(ty.desc) + '</small></span></button>';
      }).join('') + '</div>';
      placePop(pop, anchor);
      var first = $('button', pop); if (first) first.focus({ preventScroll: true });
      pop.onclick = function (e) {
        var b = e.target.closest('[data-type]');
        if (!b) return;
        var t = b.getAttribute('data-type');
        closePop();
        if (where.replace) {
          var loc = locate(where.replace);
          if (!loc) return;
          var nb = newBlock(t);
          loc.list.splice(loc.i, 1);
          insertBlock(loc.ch, loc.i, nb);
        } else insertBlock(where.ch, where.index, newBlock(t));
      };
      pop.onkeydown = function (e) { paletteKeys(e, pop); };
    }
    function paletteKeys(e, pop) {
      var btns = $$('button', pop), i = btns.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); closePop(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
    }
    function openBlockMenu(blockEl) {
      var loc = locate(blockEl.getAttribute('data-id'));
      if (!loc) return;
      var b = loc.b;
      var pop = $('[data-ese-pop]', root);
      popAnchor = $('[data-ese-menu]', blockEl);
      pop.className = 'ese-pop ese-menu';
      pop.setAttribute('role', 'menu');
      var others = CH.filter(function (c) { return c.key !== loc.ch; });
      var item = function (a, icon, label, dis) { return '<button type="button" role="menuitem" data-m="' + a + '"' + (dis ? ' disabled' : '') + '>' + icon + '<span>' + esc(label) + '</span></button>'; };
      pop.innerHTML =
        item('up', IC.up, 'Move up', loc.i === 0) +
        item('down', IC.down, 'Move down', loc.i === loc.list.length - 1) +
        others.map(function (c) { return item('to:' + c.key, IC.move, 'Move to ' + (E.doc.chapters[c.key].title || c.title)); }).join('') +
        (TEXTY[b.t] ? '<hr>' + ['p', 'h', 'quote', 'callout'].filter(function (t) { return t !== b.t; }).map(function (t) {
          var ty = TYPES.filter(function (x) { return x.t === t; })[0];
          return item('as:' + t, IC[ty.icon], 'Turn into ' + ty.label.toLowerCase());
        }).join('') : '') +
        (b.t === 'list' ? '<hr>' + item('ordered', IC.list, b.ordered ? 'Use bullets' : 'Use numbers') : '') +
        '<hr>' + item('dup', IC.copy, 'Duplicate') + item('del', IC.trash, 'Delete');
      placePop(pop, popAnchor);
      var first = $('button:not([disabled])', pop); if (first) first.focus({ preventScroll: true });
      pop.onkeydown = function (e) { paletteKeys(e, pop); };
      pop.onclick = function (e) {
        var m = e.target.closest('[data-m]');
        if (!m || m.disabled) return;
        var a = m.getAttribute('data-m');
        closePop();
        var l = locate(b.id);
        if (!l) return;
        if (a === 'up' || a === 'down') {
          var j = l.i + (a === 'up' ? -1 : 1);
          l.list.splice(l.i, 1); l.list.splice(j, 0, b);
          changed(); rerenderChapter(l.ch);
          var h = $('.ese-block[data-id="' + b.id + '"] [data-ese-menu]', root); if (h) { h.focus(); h.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
        } else if (a.indexOf('to:') === 0) {
          var dest = a.slice(3);
          l.list.splice(l.i, 1);
          E.doc.chapters[dest].blocks.push(b);
          changed(); rerenderChapter(l.ch); rerenderChapter(dest);
          var moved = $('.ese-block[data-id="' + b.id + '"]', root);
          if (moved) { moved.scrollIntoView({ block: 'center', behavior: 'smooth' }); moved.classList.add('is-flash'); }
          G.toast('Moved to ' + (E.doc.chapters[dest].title || dest) + '.');
        } else if (a.indexOf('as:') === 0) {
          var t = a.slice(3);
          var text = b.t === 'h' ? esc(b.text || '') : (b.html || '');
          var nb = newBlock(t); nb.id = b.id;
          if (t === 'h') nb.text = API.plain(text).slice(0, 120); else nb.html = API.clean(text);
          l.list[l.i] = nb;
          changed(); rerenderChapter(l.ch, { id: nb.id, at: 'end' });
        } else if (a === 'ordered') { b.ordered = !b.ordered; changed(); rerenderChapter(l.ch); }
        else if (a === 'dup') { var c = JSON.parse(JSON.stringify(b)); c.id = API.blockId(); l.list.splice(l.i + 1, 0, c); changed(); rerenderChapter(l.ch, { id: c.id, at: 'end' }); }
        else if (a === 'del') {
          var removed = l.list.splice(l.i, 1)[0];
          changed(); rerenderChapter(l.ch);
          undoToast('Block deleted.', function () { l.list.splice(l.i, 0, removed); changed(); rerenderChapter(l.ch, { id: removed.id, at: 'end' }); });
        }
      };
    }
    function undoToast(msg, undo) {
      $$('.eig-toast').forEach(function (t) { t.remove(); });
      var t = document.createElement('div');
      t.className = 'eig-toast ese-undo';
      t.setAttribute('role', 'status');
      t.innerHTML = '<span>' + esc(msg) + '</span><button type="button">Undo</button>';
      document.body.appendChild(t);
      requestAnimationFrame(function () { t.classList.add('is-in'); });
      var gone = false;
      var kill = function () { if (gone) return; gone = true; t.classList.remove('is-in'); setTimeout(function () { t.remove(); }, 300); };
      $('button', t).addEventListener('click', function () { undo(); kill(); });
      setTimeout(kill, 7000);
    }
    window.addEventListener('resize', function () { closePop(); });

    // ---- Photo picker ---------------------------------------------------------------------------------------------
    function pickPhotos(multi, done, max) {
      max = max || (multi ? 4 : 1);
      var chosen = [];
      var d = document.createElement('dialog');
      d.className = 'eig-pick ese-photopick';
      var album = (E.album || []);
      d.innerHTML = '<div class="eig-pick-shell">' +
        '<header class="eig-pick-head"><div><h2>' + (multi ? 'Choose up to ' + max + ' photos' : 'Choose a photo') + '</h2><p>From ' + esc(ev.name) + '\'s album, or upload one.</p></div>' +
          '<button type="button" class="eig-pick-x" data-x aria-label="Close">' + IC.close + '</button></header>' +
        '<div class="eig-pick-tools"><label class="btn btn-outline ese-upload">' + IC.upload + '<span>Upload from your device</span><input type="file" accept="image/*" ' + (multi ? 'multiple ' : '') + 'class="visually-hidden" data-file></label></div>' +
        '<div class="eig-pick-body"><div class="eig-pick-grid ese-photogrid" data-grid>' +
          (album.length ? album.map(function (p) {
            return '<button type="button" class="eig-pick-cell" data-photo="' + esc(p.id) + '" aria-pressed="false"><span class="eig-pick-img" style="aspect-ratio:' + p.width + '/' + p.height + '"><img src="' + esc(API.photoUrl(p.thumb_path)) + '" alt="' + esc(p.caption || '') + '" loading="lazy"><span class="eig-pick-tick" aria-hidden="true">' + IC.check + '</span>' + (p.is_active ? '' : '<span class="eig-pick-flag">Hidden in album</span>') + '</span></button>';
          }).join('') : '<p class="eig-pick-note">This event has no album photos yet. Upload one above, or add photos on the event page.</p>') +
        '</div></div>' +
        '<footer class="eig-pick-foot"><span class="eig-pick-count" data-count>Nothing selected</span><button type="button" class="btn btn-primary btn-glow" data-use disabled>Use</button></footer>' +
        '<div class="eig-pick-progress" data-progress hidden><div class="eig-pick-bar"><span data-bar></span></div><p data-ptext>Uploading…</p></div>' +
      '</div>';
      document.body.appendChild(d);
      d.showModal();
      requestAnimationFrame(function () { d.classList.add('is-in'); });
      var close = function () { d.classList.remove('is-in'); setTimeout(function () { d.close(); d.remove(); }, 180); };
      var finish = function (list) { close(); if (list.length) done(list); };
      var sync = function () {
        $('[data-count]', d).textContent = chosen.length ? chosen.length + ' selected' : 'Nothing selected';
        $('[data-use]', d).disabled = !chosen.length;
        $$('[data-photo]', d).forEach(function (b) { var on = chosen.indexOf(b.getAttribute('data-photo')) !== -1; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
      };
      var toPhoto = function (p) { return { path: p.storage_path, thumb: p.thumb_path, w: p.width, h: p.height, caption: p.caption || '', photoId: p.id }; };
      d.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
      d.addEventListener('click', function (e) {
        if (e.target === d || e.target.closest('[data-x]')) { close(); return; }
        var c = e.target.closest('[data-photo]');
        if (c) {
          var id = c.getAttribute('data-photo');
          if (!multi) { finish([toPhoto(album.filter(function (p) { return p.id === id; })[0])]); return; }
          var i = chosen.indexOf(id);
          if (i !== -1) chosen.splice(i, 1); else if (chosen.length < max) chosen.push(id); else G.toast('Up to ' + max + ' photos.');
          sync();
          return;
        }
        if (e.target.closest('[data-use]')) finish(chosen.map(function (id) { return toPhoto(album.filter(function (p) { return p.id === id; })[0]); }));
      });
      $('[data-file]', d).addEventListener('change', function () {
        var files = Array.prototype.slice.call(this.files || [], 0, max);
        if (!files.length) return;
        var prog = $('[data-progress]', d); prog.hidden = false;
        var out = [], n = 0;
        var next = function () {
          if (n >= files.length) { prog.hidden = true; finish(out); return; }
          $('[data-ptext]', d).textContent = 'Uploading ' + (n + 1) + ' of ' + files.length + '…';
          $('[data-bar]', d).style.width = Math.round(n / files.length * 100) + '%';
          uploadArticlePhoto(files[n]).then(function (p) { out.push(p); }, function (err) {
            G.toast(err && err.message === 'unreadable' ? 'Couldn\'t open that photo. iPhone HEIC photos open in Safari, or share it as a JPEG.' : G.friendlyError(err), true);
          }).then(function () { n++; next(); });
        };
        next();
      });
    }
    function uploadArticlePhoto(file) {
      if (!A || !A.preparePhoto) return Promise.reject(new Error('Reload the page and try again.'));
      var id = A.uuid();
      var full = ev.id + '/article/' + id + '.jpg', thumb = ev.id + '/article/' + id + '-thumb.jpg';
      var store = sb().storage.from('event-photos');
      return A.preparePhoto(file).then(function (img) {
        var opts = { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false };
        return Promise.all([store.upload(full, img.full, opts), store.upload(thumb, img.thumb, opts)]).then(function (r) {
          var bad = r.filter(function (x) { return x.error; })[0];
          if (bad) { store.remove([full, thumb]).then(function () {}, function () {}); throw bad.error; }
          return { path: full, thumb: thumb, w: img.width, h: img.height, caption: '' };
        });
      });
    }

    // ---- Instagram picker -------------------------------------------------------------------------------------
    function pickIg(done) {
      var d = document.createElement('dialog');
      d.className = 'eig-pick ese-igpick';
      var render = function () {
        var list = S.igList;
        $('[data-body]', d).innerHTML = list.length ? G.PHASES.map(function (p) {
          var inP = list.filter(function (x) { return x.phase === p.key; });
          if (!inP.length) return '';
          return '<h3 class="eig-pick-h">' + esc(p.label) + '</h3><div class="ese-igpick-grid">' + inP.map(function (it) {
            return '<div class="ese-igpick-item" data-pickig="' + esc(it.id) + '">' + G.cardHtml(it) + '</div>';
          }).join('') + '</div>';
        }).join('') : '<p class="eig-pick-note">Nothing from Instagram is attached to this event yet. Attach posts and stories on the event page first, then come back and press Refresh.</p>';
      };
      d.innerHTML = '<div class="eig-pick-shell">' +
        '<header class="eig-pick-head"><div><h2>Choose from Instagram</h2><p>Posts and stories attached to ' + esc(ev.name) + '.</p></div><button type="button" class="eig-pick-x" data-x aria-label="Close">' + IC.close + '</button></header>' +
        '<div class="eig-pick-tools"><a class="btn btn-outline" href="event-album.html?event=' + encodeURIComponent(ev.slug) + '#attach" target="_blank" rel="noopener">' + IC.ig + '<span>Attach more (opens the event page)</span></a>' +
          '<button type="button" class="btn btn-outline" data-refresh>Refresh</button></div>' +
        '<div class="eig-pick-body" data-body></div></div>';
      document.body.appendChild(d);
      render();
      d.showModal();
      requestAnimationFrame(function () { d.classList.add('is-in'); });
      var close = function () { d.classList.remove('is-in'); setTimeout(function () { d.close(); d.remove(); }, 180); };
      d.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
      d.addEventListener('click', function (e) {
        if (e.target === d || e.target.closest('[data-x]')) { close(); return; }
        if (e.target.closest('[data-refresh]')) { API.loadIg().then(render); return; }
        var it = e.target.closest('[data-pickig]');
        if (it) { close(); done(it.getAttribute('data-pickig')); }
      });
    }

    // ---- Quick start ------------------------------------------------------------------------------------------
    function quickStart() {
      var photos = (E.album || []).filter(function (p) { return p.is_active; });
      var asPhoto = function (p) { return { path: p.storage_path, thumb: p.thumb_path, w: p.width, h: p.height, caption: p.caption || '', photoId: p.id }; };
      if (!E.doc.cover && photos[0]) E.doc.cover = asPhoto(photos[0]);
      var ig = function (phase, kind, n) { return S.igList.filter(function (x) { return x.phase === phase && x.kind === kind && x.active; }).slice(0, n); };
      var add = function (ch, b) { b.id = API.blockId(); E.doc.chapters[ch].blocks.push(b); };
      var p = function (ch) { add(ch, { t: 'p', html: '' }); };
      // The build-up
      p('before');
      ig('promo', 'post', 2).forEach(function (it) { add('before', { t: 'ig', item: it.id }); });
      ig('promo', 'story', 1).forEach(function (it) { add('before', { t: 'ig', item: it.id }); });
      p('before');
      // On the day
      p('day');
      if (photos.length > 1) add('day', { t: 'gallery', photos: photos.slice(1, 4).map(asPhoto) });
      add('day', { t: 'moment', time: '', title: '', html: '' });
      add('day', { t: 'moment', time: '', title: '', html: '' });
      ig('day', 'story', 2).forEach(function (it) { add('day', { t: 'ig', item: it.id }); });
      add('day', { t: 'quote', html: '', cite: '' });
      if (photos[4]) add('day', { t: 'photo', photo: asPhoto(photos[4]), size: 'wide', caption: photos[4].caption || '' });
      // Afterwards
      add('after', { t: 'stats', items: [{ value: '', label: 'people came' }, { value: '', label: 'raised for charity' }, { value: '', label: 'games played' }] });
      p('after');
      ig('recap', 'post', 2).forEach(function (it) { add('after', { t: 'ig', item: it.id }); });
      add('after', { t: 'callout', emoji: '💛', html: '' });
      changed();
      renderEditor();
      var first = $('.ese-block--p .ese-text', root);
      if (first) { first.focus(); first.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      G.toast('Laid out. Fill in the empty lines; empty blocks don\'t show to readers.');
    }

    // ---- Bar actions ---------------------------------------------------------------------------------------------
    function barAction(a, btn) {
      if (a === 'quickstart') { quickStart(); return; }
      if (a === 'blank') { var q = $('[data-ese-quick]', root); if (q) q.remove(); var s = $('[data-starter]', root); if (s) s.focus(); return; }
      if (a === 'cover') { pickPhotos(false, function (ps) { if (ps[0]) { E.doc.cover = ps[0]; changed(); renderEditor(); } }); return; }
      if (a === 'cover-remove') { E.doc.cover = null; changed(); renderEditor(); return; }
      if (a === 'preview') { togglePreview(); return; }
      if (a === 'history') { openHistory(); return; }
      if (a === 'publish') { publish(); return; }
      if (a === 'done') { done(); return; }
      if (a === 'more') { moreMenu(btn); return; }
      if (a === 'restore-local') {
        E.doc = API.normaliseDoc(E.pendingLocal.doc, ev); ensureIds(); E.pendingLocal = null; changed(); renderEditor(); G.toast('Your unsaved changes are back and saving now.'); return;
      }
      if (a === 'drop-local') { E.pendingLocal = null; try { localStorage.removeItem(LS_KEY); } catch (e) { /* ignore */ } var b = $('[data-ese-local]', root); if (b) b.remove(); return; }
      if (a === 'conflict-mine') { E.conflict = false; hideConflict(); save(true); return; }
      if (a === 'conflict-theirs') { E.conflict = false; try { localStorage.removeItem(LS_KEY); } catch (e) { /* ignore */ } E.dirty = false; window.location.reload(); }
    }
    function moreMenu(anchor) {
      var pop = $('[data-ese-pop]', root);
      popAnchor = anchor;
      pop.className = 'ese-pop ese-menu';
      pop.innerHTML =
        (E.published ? '<button type="button" role="menuitem" data-m="view">' + IC.eye + '<span>View the live story</span></button>' : '') +
        (E.published ? '<button type="button" role="menuitem" data-m="unpublish">' + IC.close + '<span>Unpublish (back to draft)</span></button>' : '') +
        '<button type="button" role="menuitem" data-m="event">' + IC.photo + '<span>Go to the event page</span></button>' +
        (E.exists ? '<hr><button type="button" role="menuitem" data-m="delete">' + IC.trash + '<span>Delete this story</span></button>' : '');
      placePop(pop, anchor);
      pop.onkeydown = function (e) { paletteKeys(e, pop); };
      pop.onclick = function (e) {
        var m = e.target.closest('[data-m]');
        if (!m) return;
        closePop();
        var k = m.getAttribute('data-m');
        if (k === 'view') window.open('event-story.html?event=' + encodeURIComponent(ev.slug), '_blank', 'noopener');
        else if (k === 'event') { flush().then(function () { window.location.href = 'event-album.html?event=' + encodeURIComponent(ev.slug); }); }
        else if (k === 'unpublish') {
          if (!window.confirm('Take the story off the website? Your draft stays here, and you can publish it again any time.')) return;
          rpc('unpublish_event_article', { p_event: ev.id }).then(function () { E.published = null; E.publishedAt = null; updateBar(); G.toast('Unpublished. Only the committee can see it now.'); }, function (err) { G.toast(G.friendlyError(err), true); });
        } else if (k === 'delete') {
          if (!window.confirm('Delete this story for good, draft and all? Published versions stay in the database history, but it will be gone from the website.')) return;
          Promise.resolve(sb().from('event_articles').delete().eq('event_id', ev.id)).then(function (r) {
            if (r.error) throw r.error;
            try { localStorage.removeItem(LS_KEY); } catch (er) { /* ignore */ }
            E.dirty = false;
            window.location.href = 'event-album.html?event=' + encodeURIComponent(ev.slug);
          }).catch(function (err) { G.toast(G.friendlyError(err), true); });
        }
      };
    }

    // ---- Saving -------------------------------------------------------------------------------------------------
    function rpc(name, args) {
      return Promise.resolve(sb().rpc(name, args)).then(function (r) { if (r.error) throw r.error; return r.data; });
    }
    function serialise() {
      var d = JSON.parse(JSON.stringify(E.doc));
      d.v = 1;
      d.title = (d.title || '').trim();
      d.dek = (d.dek || '').trim();
      d.byline = (d.byline || '').trim();
      return d;
    }
    function changed() {
      E.dirty = true;
      try { localStorage.setItem(LS_KEY, JSON.stringify({ doc: E.doc, base: E.base || null, at: Date.now() })); } catch (e) { /* storage full or off */ }
      clearTimeout(E.saveTimer);
      E.saveTimer = setTimeout(function () { save(false); }, 1100);
      updateBar();
    }
    var savePromise = null;
    function save(force) {
      if (E.conflict) return Promise.resolve();
      if (savePromise) { E.saveAgain = true; return savePromise; }
      if (!E.dirty && !force) return Promise.resolve();
      clearTimeout(E.saveTimer);
      E.saving = true;
      E.dirty = false;
      updateBar();
      var doc = serialise();
      savePromise = rpc('save_event_article_draft', { p_event: ev.id, p_doc: doc, p_base: E.base || null, p_force: !!force }).then(function (stamp) {
        E.base = stamp;
        E.exists = true;
        E.lastSaved = stamp;
        E.offline = false;
        if (!E.dirty) { try { localStorage.removeItem(LS_KEY); } catch (e) { /* ignore */ } }
        else { try { localStorage.setItem(LS_KEY, JSON.stringify({ doc: E.doc, base: E.base, at: Date.now() })); } catch (e) { /* ignore */ } }
      }, function (err) {
        E.dirty = true;
        if (err && (err.code === '40001' || /saved this article while/i.test(err.message || ''))) { E.conflict = true; showConflict(); }
        else if (/Failed to fetch|NetworkError|network/i.test((err && err.message) || '')) { E.offline = true; clearTimeout(E.saveTimer); E.saveTimer = setTimeout(function () { save(false); }, 10000); }
        else G.toast(G.friendlyError(err), true);
      }).then(function () {
        E.saving = false;
        savePromise = null;
        updateBar();
        if (E.saveAgain) { E.saveAgain = false; if (E.dirty) return save(false); }
      });
      return savePromise;
    }
    function flush() { clearTimeout(E.saveTimer); return E.dirty || savePromise ? save(false).then(function () { return savePromise || null; }) : Promise.resolve(); }
    function showConflict() {
      var b = $('[data-ese-conflict]', root);
      if (!b) return;
      b.hidden = false;
      b.innerHTML = '<p><strong>Someone else saved this story while you were editing.</strong> Choose which version to keep.</p>' +
        '<div><button type="button" class="btn btn-outline ese-sm" data-ese-act="conflict-theirs">Load their version</button><button type="button" class="btn btn-primary ese-sm" data-ese-act="conflict-mine">Keep mine</button></div>';
      b.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    function hideConflict() { var b = $('[data-ese-conflict]', root); if (b) b.hidden = true; }

    function ago(iso) {
      var s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
      if (s < 10) return 'just now';
      if (s < 60) return s + 's ago';
      var m = Math.round(s / 60);
      if (m < 60) return m + ' min ago';
      return API.longDate(iso);
    }
    function updateBar() {
      var st = $('[data-ese-state]', root), sv = $('[data-ese-saved]', root), pub = $('[data-ese-act="publish"]', root);
      if (!st) return;
      var hasChanges = !!E.published && (E.dirty || (E.base && E.publishedAt && new Date(E.base) > new Date(E.publishedAt)));
      st.className = 'ese-state ' + (E.published ? (hasChanges ? 'is-changed' : 'is-live') : 'is-draft');
      st.textContent = E.published ? (hasChanges ? 'Live · unpublished changes' : 'Live') : 'Draft';
      sv.textContent = E.conflict ? 'Not saved' : E.saving ? 'Saving…' : E.offline ? 'Offline · kept on this device' : E.dirty ? 'Unsaved changes' : E.lastSaved ? 'Saved ' + ago(E.lastSaved) : 'Not saved yet';
      sv.classList.toggle('is-warn', E.offline || E.conflict);
      if (pub) { pub.textContent = E.published ? 'Publish changes' : 'Publish'; pub.disabled = !!E.published && !hasChanges; }
      clearInterval(E.statusTimer);
      E.statusTimer = setInterval(function () { if (!E.saving && !E.dirty && E.lastSaved && sv.isConnected) sv.textContent = 'Saved ' + ago(E.lastSaved); }, 15000);
    }
    window.addEventListener('beforeunload', function (e) {
      if (E.dirty || E.saving) { e.preventDefault(); e.returnValue = ''; }
    });
    document.addEventListener('visibilitychange', function () { if (document.hidden && E.dirty) save(false); });

    function publish() {
      if (!(E.doc.title || '').trim()) { G.toast('Give the story a headline first.', true); var t = $('[data-f="title"]', root); if (t) t.focus(); return; }
      var words = API.wordCount(E.doc);
      if (words < 40 && !window.confirm('The story is very short (' + words + ' words). Publish it anyway?')) return;
      var btn = $('[data-ese-act="publish"]', root);
      if (btn) { btn.disabled = true; btn.textContent = 'Publishing…'; }
      var first = !E.published;
      flush().then(function () {
        if (E.conflict) throw new Error('Choose which version to keep first.');
        if (!E.exists) return save(true);
      }).then(function () {
        return rpc('publish_event_article', { p_event: ev.id, p_base: E.base });
      }).then(function (stamp) {
        E.published = serialise();
        E.publishedAt = stamp;
        updateBar();
        celebrate();
        G.toast(first ? 'Published. It\'s on the event page and in Events now.' : 'Changes published.');
      }).catch(function (err) {
        if (err && /saved this article while/i.test(err.message || '')) { E.conflict = true; showConflict(); }
        else G.toast(G.friendlyError(err), true);
        updateBar();
      });
    }
    function celebrate() {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      var bar = $('[data-ese-bar]', root);
      if (!bar) return;
      bar.classList.remove('is-pop'); void bar.offsetWidth; bar.classList.add('is-pop');
    }

    function done() {
      flush().then(function () {
        E.dirty = false;
        document.body.classList.remove('es-editing-page');
        window.location.href = 'event-story.html?event=' + encodeURIComponent(ev.slug);
      });
    }

    // ---- Preview ------------------------------------------------------------------------------------------------
    function togglePreview() {
      if (E.preview) { renderEditor(); window.scrollTo({ top: 0 }); return; }
      flush();
      var keep = { doc: S.doc, meta: S.meta, manager: S.manager };
      S.doc = API.normaliseDoc(serialise(), ev);
      S.meta = { published_at: new Date().toISOString(), first_published_at: E.publishedAt || new Date().toISOString() };
      S.manager = false;
      API.renderReader();
      S.doc = keep.doc; S.meta = keep.meta; S.manager = keep.manager;
      E.preview = true;
      root.insertAdjacentHTML('afterbegin', '<div class="ese-bar ese-bar--preview" data-ese-bar><div class="ese-bar-inner container"><span class="ese-state is-preview">Preview</span><span class="ese-saved">This is how readers will see it. Empty blocks are left out.</span><span class="ese-bar-sp"></span>' +
        '<button type="button" class="btn btn-primary ese-sm" data-ese-act="preview">' + IC.text + '<span>Back to editing</span></button></div></div>');
      window.scrollTo({ top: 0 });
    }

    // ---- History ------------------------------------------------------------------------------------------------
    function openHistory() {
      var d = document.createElement('dialog');
      d.className = 'eig-pick ese-history';
      d.innerHTML = '<div class="eig-pick-shell">' +
        '<header class="eig-pick-head"><div><h2>History</h2><p>Every published version, and drafts kept before a restore.</p></div><button type="button" class="eig-pick-x" data-x aria-label="Close">' + IC.close + '</button></header>' +
        '<div class="eig-pick-body" data-body><div class="eig-pick-loading"><span class="eig-spin" aria-hidden="true"></span>Loading…</div></div></div>';
      document.body.appendChild(d);
      d.showModal();
      requestAnimationFrame(function () { d.classList.add('is-in'); });
      var close = function () { d.classList.remove('is-in'); setTimeout(function () { d.close(); d.remove(); }, 180); };
      var rows = [];
      Promise.resolve(sb().from('event_article_revisions').select('*').eq('event_id', ev.id).order('saved_at', { ascending: false }).limit(40)).then(function (r) {
        if (r.error) throw r.error;
        rows = r.data || [];
        var label = { publish: 'Published', before_restore: 'Draft kept before a restore', unpublish: 'Live version when unpublished' };
        $('[data-body]', d).innerHTML = rows.length ? '<ol class="ese-hist">' + rows.map(function (x, i) {
          var dt = new Date(x.saved_at);
          return '<li class="ese-hist-row' + (i === 0 && x.reason === 'publish' ? ' is-current' : '') + '">' +
            '<span class="ese-hist-dot" aria-hidden="true"></span>' +
            '<div class="ese-hist-meta"><strong>' + esc(label[x.reason] || x.reason) + (i === 0 && x.reason === 'publish' && E.published ? ' · live now' : '') + '</strong>' +
              '<span>' + esc(dt.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })) + (x.saved_by_name ? ' · ' + esc(x.saved_by_name) : '') + ' · ' + API.wordCount(x.doc || {}) + ' words</span>' +
              '<em>' + esc((x.doc && x.doc.title) || '') + '</em></div>' +
            '<div class="ese-hist-btns"><button type="button" class="btn btn-outline ese-sm" data-hv="' + i + '">Preview</button><button type="button" class="btn btn-outline ese-sm" data-hr="' + i + '">Restore</button></div>' +
          '</li>';
        }).join('') + '</ol>' : '<p class="eig-pick-note">Nothing yet. A copy is kept here every time the story is published.</p>';
      }).catch(function (err) { $('[data-body]', d).innerHTML = '<p class="eig-pick-note">' + esc(G.friendlyError(err)) + '</p>'; });
      d.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
      d.addEventListener('click', function (e) {
        if (e.target === d || e.target.closest('[data-x]')) { close(); return; }
        var v = e.target.closest('[data-hv]');
        if (v) {
          var x = rows[+v.getAttribute('data-hv')];
          var doc = API.normaliseDoc(x.doc, ev);
          var ctx = { ig: S.ig, photos: [], first: { done: false }, manager: true };
          $('[data-body]', d).innerHTML = '<button type="button" class="btn btn-outline ese-sm" data-back>← All versions</button>' +
            '<div class="ese-hist-preview"><h2 class="es-title">' + esc(doc.title) + '</h2>' + (doc.dek ? '<p class="es-dek">' + esc(doc.dek) + '</p>' : '') +
            CH.map(function (c) { var bl = doc.chapters[c.key].blocks.map(function (b) { return API.renderBlock(b, ctx); }).join(''); return bl ? '<h3 class="es-h">' + esc(doc.chapters[c.key].title) + '</h3>' + bl : ''; }).join('') + '</div>';
          return;
        }
        if (e.target.closest('[data-back]')) { close(); openHistory(); return; }
        var rs = e.target.closest('[data-hr]');
        if (rs) {
          var row = rows[+rs.getAttribute('data-hr')];
          if (!window.confirm('Bring this version back as the draft? Your current draft is kept in History first. It won\'t go live until you publish.')) return;
          flush().then(function () { return rpc('restore_event_article_revision', { p_revision: row.id }); }).then(function (stamp) {
            E.doc = API.normaliseDoc(row.doc, ev); ensureIds();
            E.base = stamp; E.lastSaved = stamp; E.dirty = false; E.exists = true;
            try { localStorage.removeItem(LS_KEY); } catch (er) { /* ignore */ }
            close();
            renderEditor();
            G.toast('Restored as the draft. Publish when you\'re happy with it.');
          }).catch(function (err) { G.toast(G.friendlyError(err), true); });
        }
      });
    }
  }

  window.LACMSStoryEditor = { start: start };
})();
