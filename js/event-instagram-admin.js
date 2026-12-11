// "Attach from Instagram" for the committee (migration 150). Loaded on demand by js/event-instagram.js.
//
// Three tabs in one sheet (full screen on phones):
//   * Posts   - everything on the News feed (imported from Instagram or added by hand). Posts tagged with this event
//               or posted around its dates are shown first. "Paste a link" imports a post from Instagram first
//               (instagram-sync, migration 148) and then attaches it.
//   * Stories - stories saved automatically from Instagram (migration 149) and the stories inside News highlights,
//               grouped by day, around the event's dates first.
//   * Upload  - photos and videos straight from a phone (for example stories saved from the Instagram archive).
//               Each one keeps the date it was taken, which decides where it goes.
// Pick as many as you like across the tabs, then Attach. Each item is sorted into the build-up, the day or
// afterwards from its date (or all into one part, if you choose). Stories are copied into the event's own folder
// so they stay even if the original is deleted.
(function () {
  'use strict';

  var G = window.LACMSEventIG;
  var A = window.LACMSAlbums;
  if (!G) return;
  var esc = G.esc, I = G.ICON;
  var sb = function () { return supabaseClient; };
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var DAY = 864e5;

  function uuid() {
    if (A && A.uuid) return A.uuid();
    return crypto.randomUUID();
  }
  function run(q) {
    return Promise.resolve(q).then(function (r) { if (r.error) throw r.error; return r.data; });
  }
  function callIg(body) {
    return Promise.resolve(sb().functions.invoke('instagram-sync', { body: body })).then(function (r) {
      if (!r.error) { if (r.data && r.data.error) throw new Error(r.data.error); return r.data; }
      var e = r.error;
      if (e.context && typeof e.context.json === 'function') return e.context.json().then(function (j) { throw new Error((j && j.error) || e.message); }, function () { throw e; });
      if (/Failed to send|FunctionsFetchError|404/i.test(e.message || '')) throw new Error('Importing needs the instagram-sync Edge Function (README-members-setup.md, section 193). You can still pick posts that are already on the News page.');
      throw e;
    });
  }

  function open(opts) {
    var ev = opts.event;
    var start = ev.starts_on ? Date.parse(ev.starts_on) : null;
    var end = ev.ends_on ? Date.parse(ev.ends_on) : start;
    var near = function (iso) {
      if (start == null) return true;
      var t = Date.parse(G.londonDay(iso));
      return t >= start - 21 * DAY && t <= end + 14 * DAY;
    };
    var have = { posts: {}, refs: {} };
    (opts.items || []).forEach(function (it) {
      if (it.kind === 'post') have.posts[it.post.id] = true;
      else if (it.row.source_ref) have.refs[it.row.source + ':' + it.row.source_ref] = true;
    });

    var st = {
      tab: 'posts', q: '', allDates: false, phase: 'auto',
      posts: null, postsErr: null,
      stories: null, storiesNote: '',
      uploads: [],           // { id, file, url, kind, at }
      sel: {},               // key -> { type: 'post'|'archive'|'highlight'|'upload', data }
      busy: false
    };

    var d = document.createElement('dialog');
    d.className = 'eig-pick';
    d.setAttribute('aria-labelledby', 'eig-pick-title');
    d.innerHTML =
      '<div class="eig-pick-shell">' +
        '<header class="eig-pick-head">' +
          '<div><h2 id="eig-pick-title">Attach from Instagram</h2><p>' + esc(ev.name) + (ev.starts_on ? ' · ' + esc(G.niceDate(ev.starts_on + 'T12:00:00Z')) : '') + '</p></div>' +
          '<button type="button" class="eig-pick-x" data-x aria-label="Close">' + I.close + '</button>' +
        '</header>' +
        '<div class="eig-pick-tabs" role="tablist">' +
          '<button type="button" role="tab" data-tab="posts" aria-selected="true">Posts<span data-tabn="posts"></span></button>' +
          '<button type="button" role="tab" data-tab="stories" aria-selected="false">Stories<span data-tabn="stories"></span></button>' +
          '<button type="button" role="tab" data-tab="upload" aria-selected="false">From your phone<span data-tabn="upload"></span></button>' +
        '</div>' +
        '<div class="eig-pick-tools" data-tools></div>' +
        '<div class="eig-pick-body" data-body tabindex="-1"></div>' +
        '<footer class="eig-pick-foot">' +
          '<label class="eig-pick-phase"><span>Put them in</span><select data-phase>' +
            '<option value="auto">The right part, by date</option>' +
            G.PHASES.map(function (p) { return '<option value="' + p.key + '">' + esc(p.label) + '</option>'; }).join('') +
          '</select></label>' +
          '<span class="eig-pick-count" data-count aria-live="polite">Nothing selected</span>' +
          '<button type="button" class="btn btn-primary btn-glow" data-attach disabled>Attach</button>' +
        '</footer>' +
        '<div class="eig-pick-progress" data-progress hidden><div class="eig-pick-bar"><span data-bar></span></div><p data-ptext>Attaching…</p></div>' +
      '</div>';
    document.body.appendChild(d);
    document.documentElement.classList.add('eig-lock');
    d.showModal();
    requestAnimationFrame(function () { d.classList.add('is-in'); });

    function close() {
      if (st.busy) return;
      d.classList.remove('is-in');
      st.uploads.forEach(function (u) { URL.revokeObjectURL(u.url); });
      setTimeout(function () { d.close(); d.remove(); document.documentElement.classList.remove('eig-lock'); }, 180);
    }
    d.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
    d.addEventListener('click', function (e) {
      if (e.target === d || e.target.closest('[data-x]')) { close(); return; }
      var tab = e.target.closest('[data-tab]');
      if (tab) { setTab(tab.getAttribute('data-tab')); return; }
      var pick = e.target.closest('[data-pick]');
      if (pick && !pick.disabled) { toggle(pick.getAttribute('data-pick'), pick); return; }
      if (e.target.closest('[data-alldates]')) { st.allDates = !st.allDates; renderBody(); return; }
      if (e.target.closest('[data-attach]')) { attach(); return; }
      var rm = e.target.closest('[data-unup]');
      if (rm) {
        var id = rm.getAttribute('data-unup');
        st.uploads = st.uploads.filter(function (u) { if (u.id === id) { URL.revokeObjectURL(u.url); return false; } return true; });
        delete st.sel['upload:' + id];
        renderBody(); renderFoot();
      }
    });
    d.addEventListener('change', function (e) {
      if (e.target.matches('[data-phase]')) st.phase = e.target.value;
      if (e.target.matches('[data-file]')) { addFiles(e.target.files); e.target.value = ''; }
      if (e.target.matches('[data-upat]')) {
        var u = st.uploads.filter(function (x) { return x.id === e.target.getAttribute('data-upat'); })[0];
        if (u && e.target.value) { u.at = new Date(e.target.value).toISOString(); renderBody(); }
      }
    });
    d.addEventListener('input', function (e) {
      if (e.target.matches('[data-q]')) { st.q = e.target.value.trim().toLowerCase(); renderBody(); }
    });
    d.addEventListener('submit', function (e) {
      if (!e.target.matches('[data-import]')) return;
      e.preventDefault();
      importLink(e.target);
    });
    $('.eig-pick-tabs', d).addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      var tabs = $$('[data-tab]', d), i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      var n = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      n.focus(); setTab(n.getAttribute('data-tab'));
    });

    function setTab(t) {
      st.tab = t;
      $$('[data-tab]', d).forEach(function (b) { b.setAttribute('aria-selected', String(b.getAttribute('data-tab') === t)); });
      renderTools(); renderBody();
      $('[data-body]', d).scrollTop = 0;
    }

    // ---- Loading -----------------------------------------------------------------------------------------------
    function loadPosts() {
      return run(sb().from('news_posts').select('id, title, body, published_at, post_type, aspect, instagram_url, event_id, is_active, ig_like_count, like_count, news_media(thumb_path, display_order, kind)')
        .order('published_at', { ascending: false }).limit(1000)).then(function (rows) {
        st.posts = rows.map(function (p) {
          var media = (p.news_media || []).slice().sort(function (a, b) { return a.display_order - b.display_order; });
          return { p: p, thumb: media[0] ? G.url('news-media', media[0].thumb_path) : '', n: media.length, video: media.some(function (m) { return m.kind === 'video'; }),
            search: [p.title, p.body].join(' ').toLowerCase(), tagged: p.event_id === ev.id, near: near(p.published_at) };
        });
      }).catch(function (e) { st.posts = []; st.postsErr = G.friendlyError(e); });
    }
    function loadStories() {
      var out = [];
      var notes = [];
      var archive = run(sb().from('news_story_archive').select('*').order('posted_at', { ascending: false }).limit(1000)).then(function (rows) {
        rows.forEach(function (r) {
          out.push({ key: 'archive:' + r.instagram_media_id, source: 'archive', ref: r.instagram_media_id, kind: r.kind, path: r.storage_path, thumbPath: r.thumb_path,
            w: r.width, h: r.height, at: r.posted_at, from: 'Saved from Instagram', link: null });
        });
      }).catch(function (e) {
        notes.push(/news_story_archive|relation|schema cache/i.test((e && e.message) || '')
          ? 'Stories saved automatically from Instagram appear here once migration 149 is set up (README section 194).'
          : 'Saved stories need News feed access in Hub Access.');
      });
      var highlights = run(sb().from('news_highlights').select('id, title, news_highlight_items(*)')).then(function (rows) {
        rows.forEach(function (h) {
          (h.news_highlight_items || []).forEach(function (r) {
            out.push({ key: 'highlight:' + r.id, source: 'highlight', ref: r.id, kind: r.kind, path: r.storage_path, thumbPath: r.thumb_path,
              w: r.width, h: r.height, at: r.posted_at, from: 'Highlight: ' + h.title, link: r.link_url, caption: r.caption, duration: r.duration_s });
          });
        });
      }).catch(function () { /* no highlights yet */ });
      return Promise.all([archive, highlights]).then(function () {
        // The same story can be in the archive and in a highlight: keep one (they share a posted time).
        var seen = {};
        st.stories = out.sort(function (a, b) { return new Date(b.at) - new Date(a.at); }).filter(function (s) {
          var k = s.at + '|' + s.kind;
          if (seen[k]) return false;
          seen[k] = true;
          return true;
        });
        st.stories.forEach(function (s) { s.thumb = G.url('news-media', s.thumbPath); s.near = near(s.at); });
        st.storiesNote = notes.join(' ');
      });
    }

    // ---- Rendering ---------------------------------------------------------------------------------------------
    function renderTools() {
      var t = $('[data-tools]', d);
      if (st.tab === 'posts') {
        t.innerHTML =
          '<form class="eig-pick-import" data-import><label class="visually-hidden" for="eig-imp">Instagram link</label>' +
            '<input id="eig-imp" type="url" inputmode="url" placeholder="Paste an Instagram post or reel link to import it" data-url>' +
            '<button type="submit" class="btn btn-outline">Import</button></form>' +
          '<label class="eig-pick-search"><span class="visually-hidden">Search posts</span><input type="search" placeholder="Search captions" data-q value="' + esc(st.q) + '"></label>';
      } else if (st.tab === 'stories') {
        t.innerHTML = start != null ? '<button type="button" class="eig-pick-toggle" data-alldates aria-pressed="' + st.allDates + '">' + (st.allDates ? 'Showing every date' : 'Showing three weeks around the event') + ' · <u>' + (st.allDates ? 'Only around the event' : 'Show every date') + '</u></button>' : '';
      } else {
        t.innerHTML = '';
      }
    }

    function renderBody() {
      var b = $('[data-body]', d);
      if (st.tab === 'posts') b.innerHTML = postsHtml();
      else if (st.tab === 'stories') b.innerHTML = storiesHtml();
      else b.innerHTML = uploadHtml();
      if (st.tab === 'upload') wireDrop();
      renderTabCounts();
    }
    function renderTabCounts() {
      var c = { posts: 0, stories: 0, upload: 0 };
      Object.keys(st.sel).forEach(function (k) { var t = st.sel[k].type; c[t === 'post' ? 'posts' : t === 'upload' ? 'upload' : 'stories']++; });
      Object.keys(c).forEach(function (k) { var s = $('[data-tabn="' + k + '"]', d); if (s) s.textContent = c[k] ? ' ' + c[k] : ''; });
    }

    function loading(text) { return '<div class="eig-pick-loading"><span class="eig-spin" aria-hidden="true"></span>' + esc(text) + '</div>'; }

    function postsHtml() {
      if (!st.posts) return loading('Loading the News feed…');
      if (st.postsErr) return '<p class="eig-pick-note">' + esc(st.postsErr) + '</p>';
      var list = st.posts.filter(function (x) { return !st.q || st.q.split(/\s+/).every(function (w) { return x.search.indexOf(w) !== -1; }); });
      if (!list.length) return '<p class="eig-pick-note">' + (st.posts.length ? 'No posts match that search.' : 'There are no posts on the News page yet. Paste a link above to import one from Instagram.') + '</p>';
      var top = list.filter(function (x) { return x.tagged || x.near; });
      var rest = list.filter(function (x) { return !(x.tagged || x.near); });
      var html = '';
      if (top.length) html += '<h3 class="eig-pick-h">Around the event</h3><div class="eig-pick-grid">' + top.map(postCell).join('') + '</div>';
      if (rest.length) html += '<h3 class="eig-pick-h">Other posts</h3><div class="eig-pick-grid">' + rest.map(postCell).join('') + '</div>';
      return html;
    }
    function postCell(x) {
      var key = 'post:' + x.p.id;
      var done = have.posts[x.p.id];
      var on = !!st.sel[key];
      var phase = G.phaseOf(x.p.published_at, ev);
      return '<button type="button" class="eig-pick-cell' + (on ? ' is-on' : '') + (done ? ' is-done' : '') + '" data-pick="' + esc(key) + '" aria-pressed="' + on + '"' + (done ? ' disabled' : '') + '>' +
        '<span class="eig-pick-img">' + (x.thumb ? '<img src="' + esc(x.thumb) + '" alt="" loading="lazy" decoding="async">' : '<span class="eig-pick-textthumb">' + esc((x.p.title || x.p.body || '').slice(0, 80)) + '</span>') +
          (x.n > 1 ? '<span class="eig-tile-kind" aria-hidden="true">' + I.carousel + '</span>' : x.video ? '<span class="eig-tile-kind" aria-hidden="true">' + I.reel + '</span>' : '') +
          '<span class="eig-pick-tick" aria-hidden="true">' + I.check + '</span>' +
          (x.p.is_active === false ? '<span class="eig-pick-flag">Hidden on News</span>' : '') +
        '</span>' +
        '<span class="eig-pick-cap"><strong>' + esc(done ? 'Already attached' : G.relDay(x.p.published_at, ev)) + '</strong>' +
          '<span>' + esc(G.niceDate(x.p.published_at)) + (x.tagged ? ' · tagged' : '') + '</span>' +
          '<span class="eig-pick-snip">' + esc((x.p.title || x.p.body || '').slice(0, 70)) + '</span></span>' +
        '<span class="visually-hidden">' + esc(G.PHASES.filter(function (p) { return p.key === phase; })[0].label) + '</span>' +
      '</button>';
    }

    function storiesHtml() {
      if (!st.stories) return loading('Loading stories…');
      var list = st.stories.filter(function (s) { return st.allDates || s.near; });
      var html = st.storiesNote ? '<p class="eig-pick-note">' + esc(st.storiesNote) + '</p>' : '';
      if (!list.length) {
        return html + '<p class="eig-pick-note">' + (st.stories.length ? 'No saved stories around the event\'s dates. <button type="button" class="link-button" data-alldates>Show every date</button>' :
          'No saved stories or highlights yet. Add them from your phone in the next tab, or import highlights on the News page.') + '</p>';
      }
      var groups = [], cur = null;
      list.forEach(function (s) {
        var day = G.londonDay(s.at);
        if (!cur || cur.day !== day) { cur = { day: day, items: [] }; groups.push(cur); }
        cur.items.push(s);
      });
      return html + groups.map(function (g) {
        return '<h3 class="eig-pick-h">' + esc(G.niceDate(g.day + 'T12:00:00Z')) + ' <span>' + esc(G.relDay(g.day + 'T12:00:00Z', ev)) + '</span></h3>' +
          '<div class="eig-pick-grid eig-pick-grid--stories">' + g.items.map(storyCell).join('') + '</div>';
      }).join('');
    }
    function storyCell(s) {
      var on = !!st.sel[s.key];
      var done = have.refs[s.key];
      return '<button type="button" class="eig-pick-cell eig-pick-cell--story' + (on ? ' is-on' : '') + (done ? ' is-done' : '') + '" data-pick="' + esc(s.key) + '" aria-pressed="' + on + '"' + (done ? ' disabled' : '') +
        ' aria-label="' + esc('Story from ' + G.niceDate(s.at, true) + ', ' + s.from) + '">' +
        '<span class="eig-pick-img"><img src="' + esc(s.thumb) + '" alt="" loading="lazy" decoding="async">' +
          (s.kind === 'video' ? '<span class="eig-tile-kind" aria-hidden="true">' + I.play + '</span>' : '') +
          '<span class="eig-pick-tick" aria-hidden="true">' + I.check + '</span></span>' +
        '<span class="eig-pick-cap"><strong>' + esc(done ? 'Already attached' : G.niceDate(s.at, true).replace(/^.*?,\s*/, '')) + '</strong><span>' + esc(s.from) + '</span></span>' +
      '</button>';
    }

    function uploadHtml() {
      return '<label class="eig-pick-drop" data-drop tabindex="0">' +
          '<input type="file" accept="image/*,video/mp4,video/quicktime,video/webm" multiple data-file class="visually-hidden">' +
          '<span class="eig-pick-drop-icon" aria-hidden="true">' + I.plus + '</span>' +
          '<span><strong>Choose photos or videos</strong><span>Stories saved from Instagram, screen recordings or photos from the day. Videos up to 50 MB.</span></span>' +
        '</label>' +
        (st.uploads.length ? '<div class="eig-pick-uplist">' + st.uploads.map(function (u) {
          var local = new Date(new Date(u.at).getTime() - new Date(u.at).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
          return '<div class="eig-pick-up">' +
            (u.kind === 'video' ? '<video src="' + esc(u.url) + '" muted playsinline preload="metadata"></video>' : '<img src="' + esc(u.url) + '" alt="">') +
            '<div class="eig-pick-upmeta"><label><span>Posted</span><input type="datetime-local" value="' + local + '" data-upat="' + esc(u.id) + '"></label>' +
              '<span class="eig-pick-uphase">' + esc(G.relDay(u.at, ev)) + '</span></div>' +
            '<button type="button" class="eig-pick-uprm" data-unup="' + esc(u.id) + '" aria-label="Remove">' + I.close + '</button>' +
          '</div>';
        }).join('') + '</div>' : '') +
        '<p class="eig-pick-hint">Tip: on Instagram, open Your activity → Archive → Stories, then save a story to your phone. Each upload keeps the time it was taken; change it if you need to, since it decides where the story goes.</p>';
    }
    function wireDrop() {
      var drop = $('[data-drop]', d);
      if (!drop) return;
      drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('[data-file]', d).click(); } });
      ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('is-over'); }); });
      ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function () { drop.classList.remove('is-over'); }); });
      drop.addEventListener('drop', function (e) { e.preventDefault(); if (e.dataTransfer) addFiles(e.dataTransfer.files); });
    }
    function addFiles(files) {
      var skipped = 0;
      Array.prototype.forEach.call(files || [], function (f) {
        var isVideo = /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm)$/i.test(f.name);
        var isImage = /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);
        if ((!isVideo && !isImage) || f.size > 50 * 1024 * 1024) { skipped++; return; }
        var u = { id: uuid(), file: f, url: URL.createObjectURL(f), kind: isVideo ? 'video' : 'image', at: new Date(f.lastModified || Date.now()).toISOString() };
        st.uploads.push(u);
        st.sel['upload:' + u.id] = { type: 'upload', data: u };
      });
      if (skipped) G.toast(skipped === 1 ? '1 file was skipped (not a photo or video, or over 50 MB).' : skipped + ' files were skipped (not photos or videos, or over 50 MB).', true);
      renderBody(); renderFoot();
    }

    function toggle(key, el) {
      if (st.sel[key]) delete st.sel[key];
      else {
        var type = key.split(':')[0];
        var data = null;
        if (type === 'post') data = st.posts.filter(function (x) { return 'post:' + x.p.id === key; })[0];
        else data = st.stories.filter(function (s) { return s.key === key; })[0];
        if (!data) return;
        st.sel[key] = { type: type, data: data };
      }
      el.classList.toggle('is-on', !!st.sel[key]);
      el.setAttribute('aria-pressed', String(!!st.sel[key]));
      renderFoot(); renderTabCounts();
    }
    function renderFoot() {
      var n = Object.keys(st.sel).length;
      $('[data-count]', d).textContent = n ? n + ' selected' : 'Nothing selected';
      $('[data-attach]', d).disabled = !n || st.busy;
      $('[data-attach]', d).textContent = n ? 'Attach ' + n : 'Attach';
    }

    // ---- Importing a post from a link -----------------------------------------------------------------------
    function importLink(form) {
      var input = $('[data-url]', form), btn = $('button', form);
      var link = input.value.trim();
      if (!/instagram\.com\/(p|reel|tv)\//i.test(link)) { G.toast('Paste a link to an Instagram post or reel, like https://www.instagram.com/p/ABC123/.', true); input.focus(); return; }
      btn.disabled = true; btn.textContent = 'Importing…';
      callIg({ action: 'import', url: link }).then(function (r) {
        return loadPosts().then(function () {
          var x = st.posts.filter(function (y) { return y.p.id === r.post_id; })[0];
          if (x && !have.posts[x.p.id]) st.sel['post:' + x.p.id] = { type: 'post', data: x };
          input.value = '';
          renderBody(); renderFoot();
          G.toast(r.existing ? 'That post was already on News. It\'s selected.' : 'Imported from Instagram and selected.');
        });
      }).catch(function (e) { G.toast(G.friendlyError(e), true); }).then(function () { btn.disabled = false; btn.textContent = 'Import'; });
    }

    // ---- Attaching ---------------------------------------------------------------------------------------------
    function phaseFor(iso) { return st.phase === 'auto' ? G.phaseOf(iso, ev) : st.phase; }
    function extOf(blob, fallback) {
      var t = (blob && blob.type) || '';
      if (/mp4/.test(t)) return 'mp4';
      if (/quicktime/.test(t)) return 'mov';
      if (/webm/.test(t)) return 'webm';
      return fallback || 'mp4';
    }
    function store() { return sb().storage.from('event-photos'); }
    function upload(path, blob, type) {
      return run(store().upload(path, blob, { contentType: type, cacheControl: '31536000', upsert: false }));
    }
    // A still frame from a video, for its thumbnail (and its size and length).
    function videoInfo(blob) {
      return new Promise(function (resolve) {
        var v = document.createElement('video');
        var u = URL.createObjectURL(blob);
        var done = false;
        var finish = function (thumb) {
          if (done) return; done = true;
          var out = { w: v.videoWidth || 1080, h: v.videoHeight || 1920, duration: isFinite(v.duration) ? v.duration : null, thumb: thumb };
          URL.revokeObjectURL(u);
          resolve(out);
        };
        v.muted = true; v.playsInline = true; v.preload = 'auto';
        v.addEventListener('loadeddata', function () { try { v.currentTime = Math.min(0.5, (v.duration || 1) / 3); } catch (e) { finish(null); } });
        v.addEventListener('seeked', function () {
          try {
            var c = document.createElement('canvas');
            var s = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight));
            c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s);
            c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
            c.toBlob(function (b) { finish(b); }, 'image/jpeg', 0.8);
          } catch (e) { finish(null); }
        });
        v.addEventListener('error', function () { finish(null); });
        setTimeout(function () { finish(null); }, 15000);
        v.src = u;
      });
    }
    function fetchBlob(u) {
      return fetch(u, { mode: 'cors', credentials: 'omit' }).then(function (r) { if (!r.ok) throw new Error('Couldn\'t copy a story (' + r.status + ').'); return r.blob(); });
    }

    // Copies one story (from the archive, a highlight or the phone) into the event's folder and adds its row.
    function attachStory(src, order) {
      var id = uuid();
      var base = ev.id + '/ig/' + id;
      var uploaded = [];
      var getBlob = src.type === 'upload' ? Promise.resolve(src.data.file) : fetchBlob(G.url('news-media', src.data.path));
      var kind = src.type === 'upload' ? src.data.kind : src.data.kind;
      var at = src.data.at;
      return getBlob.then(function (blob) {
        if (kind === 'image') {
          if (!A || !A.preparePhoto) throw new Error('Reload the page and try again.');
          return A.preparePhoto(blob).then(function (img) {
            var full = base + '.jpg', thumb = base + '-thumb.jpg';
            return upload(full, img.full, 'image/jpeg').then(function () { uploaded.push(full); return upload(thumb, img.thumb, 'image/jpeg'); }).then(function () {
              uploaded.push(thumb);
              return { media_kind: 'image', storage_path: full, thumb_path: thumb, width: img.width, height: img.height, duration_s: null };
            });
          });
        }
        var ext = extOf(blob, src.type === 'upload' ? (src.data.file.name.split('.').pop() || 'mp4').toLowerCase().replace('m4v', 'mp4') : 'mp4');
        var full = base + '.' + ext, thumb = base + '-thumb.jpg';
        var info = videoInfo(blob);
        var thumbBlob = src.type === 'upload' ? info.then(function (x) { return x.thumb; }) :
          fetchBlob(G.url('news-media', src.data.thumbPath)).then(function (b) { return A && A.preparePhoto ? A.preparePhoto(b).then(function (p) { return p.thumb; }) : b; });
        var type = ext === 'mov' ? 'video/quicktime' : ext === 'webm' ? 'video/webm' : 'video/mp4';
        return Promise.all([info, thumbBlob]).then(function (r) {
          if (!r[1]) throw new Error('Couldn\'t read that video. Try an MP4.');
          return upload(full, blob, type).then(function () { uploaded.push(full); return upload(thumb, r[1], 'image/jpeg'); }).then(function () {
            uploaded.push(thumb);
            return { media_kind: 'video', storage_path: full, thumb_path: thumb, width: r[0].w || src.data.w || 1080, height: r[0].h || src.data.h || 1920,
              duration_s: r[0].duration ? Math.round(r[0].duration * 100) / 100 : (src.data.duration || null) };
          });
        });
      }).then(function (media) {
        var row = {
          id: id, event_id: ev.id, kind: 'story', phase: phaseFor(at), posted_at: at, display_order: order,
          source: src.type, source_ref: src.type === 'upload' ? null : src.data.ref,
          link_url: src.data.link && /^https:\/\//i.test(src.data.link) ? src.data.link : null,
          note: src.data.caption ? String(src.data.caption).slice(0, 300) : null
        };
        Object.keys(media).forEach(function (k) { row[k] = media[k]; });
        return run(sb().from('event_ig_items').insert(row));
      }).catch(function (e) {
        if (uploaded.length) store().remove(uploaded).then(function () {}, function () {});
        throw e;
      });
    }
    function attachPost(src, order) {
      return run(sb().from('event_ig_items').insert({ event_id: ev.id, kind: 'post', news_post_id: src.data.p.id, phase: phaseFor(src.data.p.published_at), source: 'news', display_order: order }));
    }

    function attach() {
      var jobs = Object.keys(st.sel).map(function (k) { return st.sel[k]; });
      if (!jobs.length || st.busy) return;
      // Oldest first, so the order on the page follows the timeline.
      jobs.sort(function (a, b) { return new Date(a.type === 'post' ? a.data.p.published_at : a.data.at) - new Date(b.type === 'post' ? b.data.p.published_at : b.data.at); });
      st.busy = true;
      renderFoot();
      d.classList.add('is-busy');
      var prog = $('[data-progress]', d);
      prog.hidden = false;
      var maxOrder = 0;
      (opts.items || []).forEach(function (it) { if (it.order > maxOrder) maxOrder = it.order; });
      var done = 0, failed = [], i = 0;
      var setP = function () {
        $('[data-bar]', d).style.width = Math.round((done + failed.length) / jobs.length * 100) + '%';
        $('[data-ptext]', d).textContent = 'Attaching ' + Math.min(done + failed.length + 1, jobs.length) + ' of ' + jobs.length + '…';
      };
      setP();
      // Two at a time: quick, but gentle on a phone's connection.
      function worker() {
        if (i >= jobs.length) return Promise.resolve();
        var j = jobs[i], order = maxOrder + (++i) * 10;
        var p = j.type === 'post' ? attachPost(j, order) : attachStory(j, order);
        return p.then(function () { done++; }, function (e) { failed.push(G.friendlyError(e)); }).then(function () { setP(); return worker(); });
      }
      Promise.all([worker(), worker()]).then(function () {
        st.busy = false;
        d.classList.remove('is-busy');
        prog.hidden = true;
        if (done) opts.onAdded();
        if (failed.length) {
          G.toast(done + ' attached, ' + failed.length + ' didn\'t work: ' + failed[0], true);
          renderFoot();
        } else { st.busy = false; close(); }
      });
    }

    renderTools();
    renderBody();
    renderFoot();
    loadPosts().then(function () { if (st.tab === 'posts') renderBody(); });
    loadStories().then(function () { if (st.tab === 'stories') renderBody(); });
  }

  window.LACMSEventIGAdmin = { open: open };
})();
