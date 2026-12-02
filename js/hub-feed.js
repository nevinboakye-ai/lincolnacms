// LACMS Members Hub: News & updates feed with likes and comments (migration 137).
// js/members.js decides whether this member can see the feed (Hub Access "news_feed") and then calls
// window.lacmsHubFeed.load(). If migration 137 hasn't been run yet it falls back to the plain list.
(function () {
  if (typeof supabaseClient === 'undefined' || !supabaseClient) return;
  var listEl = document.getElementById('feed-list');
  if (!listEl) return;
  var sectionEl = document.getElementById('member-feed-section');
  var emptyEl = document.getElementById('feed-empty');
  var moreEl = document.querySelector('[data-hf-more]');
  var composeEl = document.querySelector('[data-hf-compose]');

  var PAGE = 6;
  var S = { posts: [], loading: false, done: false, admin: false, fallback: false, open: {} };
  var CAT = {
    announcement: { label: 'Announcement', acc: 'gold' },
    news: { label: 'News', acc: 'purple' },
    update: { label: 'Update', acc: 'green' },
    urgent: { label: 'Urgent', acc: 'red' }
  };
  var IC = {
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>',
    pin: '<path d="M12 17v5"/><path d="M9 10.76V6h6v4.76l2 3.24H7z"/><path d="M8 2h8"/>',
    more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'
  };
  function svg(p) { return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Escaped text with links made clickable and line breaks kept.
  function rich(s) {
    return esc(s).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, '<br>');
  }
  function initials(n) { return String(n || '?').trim().split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '?'; }
  function ago(iso) {
    var d = new Date(iso), s = (Date.now() - d.getTime()) / 1000;
    if (s < 0) return 'Scheduled ' + d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    if (s < 60) return 'now';
    if (s < 3600) return Math.floor(s / 60) + 'm';
    if (s < 86400) return Math.floor(s / 3600) + 'h';
    if (s < 7 * 86400) return Math.floor(s / 86400) + 'd';
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }
  function toast(msg, kind) {
    if (window.lacmsCourseHub && window.lacmsCourseHub.toast) window.lacmsCourseHub.toast(msg, kind);
  }
  function friendly(err) {
    var m = (err && err.message) || 'Something went wrong. Try again.';
    return /permission|not allowed|42501/i.test(m) ? 'You can\'t do that.' : m;
  }
  function byId(id) { return S.posts.filter(function (p) { return p.id === id; })[0]; }

  // ---- Rendering -----------------------------------------------------------------------------------------------------
  function commentHtml(c) {
    return '<li class="hf-c" data-hf-cid="' + esc(c.id) + '">' +
      '<span class="hf-av hf-av--sm" aria-hidden="true">' + esc(initials(c.name)) + '</span>' +
      '<div class="hf-c-body"><p class="hf-c-head"><strong>' + esc(c.name) + '</strong>' +
        (c.badge ? '<span class="hf-badge">' + esc(c.badge) + '</span>' : '') +
        '<span class="hf-time">' + esc(ago(c.created_at)) + '</span>' +
        (c.can_delete ? '<button type="button" class="hf-c-del" data-hf-del="' + esc(c.id) + '" aria-label="Delete comment">' + svg(IC.x) + '</button>' : '') +
      '</p><p class="hf-c-text">' + rich(c.body) + '</p></div></li>';
  }

  function postHtml(p) {
    var cat = CAT[p.category] || CAT.announcement;
    var author = p.posted_by || 'LACMS Committee';
    var open = !!S.open[p.id];
    var comments = open && S.open[p.id].all ? S.open[p.id].all : (p.comments || []);
    var hiddenCount = Math.max(0, (p.comment_count || 0) - comments.length);
    var actions = S.fallback ? '' :
      '<div class="hf-actions">' +
        '<button type="button" class="hf-act hf-act--like' + (p.liked ? ' is-on' : '') + '" data-hf-like aria-pressed="' + (p.liked ? 'true' : 'false') + '" aria-label="Like">' + svg(IC.heart) + '<span>' + (p.like_count || '') + '</span></button>' +
        '<button type="button" class="hf-act" data-hf-reply aria-label="Comment">' + svg(IC.chat) + '<span>' + (p.comment_count || '') + '</span></button>' +
        '<button type="button" class="hf-act" data-hf-share aria-label="Copy link">' + svg(IC.share) + '</button>' +
        (S.admin ? '<button type="button" class="hf-act hf-act--end" data-hf-menu aria-label="Manage post" aria-haspopup="true">' + svg(IC.more) + '</button>' +
          '<div class="hf-menu" data-hf-menu-box hidden>' +
            '<button type="button" data-hf-manage="' + (p.pinned ? 'unpin' : 'pin') + '">' + (p.pinned ? 'Unpin' : 'Pin to top') + '</button>' +
            '<button type="button" class="is-danger" data-hf-manage="remove">Remove post</button></div>' : '') +
      '</div>';
    var thread = S.fallback ? '' :
      '<div class="hf-thread"' + (comments.length || open ? '' : ' hidden') + '>' +
        (hiddenCount && !open ? '<button type="button" class="hf-viewall" data-hf-all>View all ' + p.comment_count + ' comments</button>' : '') +
        '<ul class="hf-comments">' + comments.map(commentHtml).join('') + '</ul>' +
        '<form class="hf-reply" data-hf-form' + (open ? '' : ' hidden') + '>' +
          '<label class="visually-hidden" for="hf-in-' + esc(p.id) + '">Write a comment</label>' +
          '<textarea id="hf-in-' + esc(p.id) + '" rows="1" maxlength="600" placeholder="Add a comment"></textarea>' +
          '<button type="submit" class="hf-send" aria-label="Post comment" disabled>' + svg(IC.send) + '</button>' +
        '</form>' +
      '</div>';
    return '<article class="hf-post hf-acc--' + cat.acc + (p.pinned ? ' is-pinned' : '') + '" id="post-' + esc(p.id) + '" data-hf-id="' + esc(p.id) + '">' +
      '<span class="hf-av" aria-hidden="true"><img src="Media/ACMS%20Branding/logo.png" alt="" onerror="this.replaceWith(document.createTextNode(\'L\'))"></span>' +
      '<div class="hf-main">' +
        '<p class="hf-head"><strong>' + esc(author) + '</strong>' +
          '<span class="hf-tag">' + esc(cat.label) + '</span>' +
          '<span class="hf-time" title="' + esc(new Date(p.published_at).toLocaleString('en-GB')) + '">' + esc(ago(p.published_at)) + '</span>' +
          (p.pinned ? '<span class="hf-pin" title="Pinned">' + svg(IC.pin) + 'Pinned</span>' : '') + '</p>' +
        (p.title ? '<h3 class="hf-title">' + esc(p.title) + '</h3>' : '') +
        '<div class="hf-body" data-hf-body>' + rich(p.body) + '</div>' +
        '<button type="button" class="hf-readmore" data-hf-readmore hidden>Read more</button>' +
        actions + thread +
      '</div></article>';
  }

  function paint() {
    listEl.innerHTML = S.posts.map(postHtml).join('');
    if (emptyEl) emptyEl.style.display = S.posts.length ? 'none' : 'block';
    if (moreEl) moreEl.hidden = S.done || S.fallback || !S.posts.length;
    clampBodies(listEl);
  }
  function repaint(id) {
    var el = document.getElementById('post-' + id);
    var p = byId(id);
    if (!el || !p) return;
    var wrap = document.createElement('div');
    wrap.innerHTML = postHtml(p);
    var fresh = wrap.firstChild;
    el.parentNode.replaceChild(fresh, el);
    clampBodies(fresh);
    return fresh;
  }
  // Long posts fold to a few lines with "Read more" so the feed stays short.
  function clampBodies(root) {
    Array.prototype.forEach.call(root.querySelectorAll('[data-hf-body]'), function (b) {
      var post = b.closest('.hf-post');
      if (post && S.open['body-' + post.getAttribute('data-hf-id')]) return;
      b.classList.add('is-clamped');
      var btn = b.nextElementSibling;
      if (btn && b.scrollHeight > b.clientHeight + 4) btn.hidden = false; else { b.classList.remove('is-clamped'); }
    });
  }

  // ---- Composer (committee) ------------------------------------------------------------------------------------------
  function paintComposer() {
    if (!composeEl) return;
    if (!S.admin || S.fallback) { composeEl.hidden = true; return; }
    composeEl.hidden = false;
    composeEl.innerHTML = '<form class="hf-compose" data-hf-compose-form>' +
      '<span class="hf-av" aria-hidden="true"><img src="Media/ACMS%20Branding/logo.png" alt="" onerror="this.replaceWith(document.createTextNode(\'L\'))"></span>' +
      '<div class="hf-compose-main">' +
        '<label class="visually-hidden" for="hf-c-title">Headline</label><input id="hf-c-title" type="text" maxlength="120" placeholder="Headline (optional)" hidden>' +
        '<label class="visually-hidden" for="hf-c-body">Post an update</label><textarea id="hf-c-body" rows="1" maxlength="2000" placeholder="Share an update with every member"></textarea>' +
        '<div class="hf-compose-bar" hidden>' +
          '<div class="hf-cats" role="radiogroup" aria-label="Type">' + Object.keys(CAT).map(function (k, i) {
            return '<label class="hf-cat hf-acc--' + CAT[k].acc + '"><input type="radio" name="hf-cat" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><span>' + CAT[k].label + '</span></label>';
          }).join('') + '</div>' +
          '<label class="hf-pincheck"><input type="checkbox" name="hf-pin"> Pin</label>' +
          '<button type="submit" class="btn btn-primary hf-post-btn" disabled>Post</button>' +
        '</div>' +
      '</div></form>';
    var form = composeEl.querySelector('form');
    var ta = form.querySelector('textarea'), title = form.querySelector('#hf-c-title'), bar = form.querySelector('.hf-compose-bar'), btn = form.querySelector('.hf-post-btn');
    ta.addEventListener('focus', function () { bar.hidden = false; title.hidden = false; });
    ta.addEventListener('input', function () { grow(ta); btn.disabled = ta.value.trim().length < 2; });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      btn.disabled = true;
      var cat = (form.querySelector('input[name="hf-cat"]:checked') || {}).value || 'announcement';
      supabaseClient.rpc('hub_feed_post', { p_title: title.value.trim(), p_body: ta.value.trim(), p_category: cat, p_pinned: form.querySelector('input[name="hf-pin"]').checked })
        .then(function (r) {
          if (r.error) { btn.disabled = false; toast(friendly(r.error), 'error'); return; }
          toast('Posted');
          paintComposer();
          reload();
        });
    });
  }
  function grow(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 220) + 'px'; }

  // ---- Data ----------------------------------------------------------------------------------------------------------
  function fetchPage(before) {
    return supabaseClient.rpc('hub_feed', { p_limit: PAGE, p_before: before || null });
  }
  function fallbackLoad() {
    S.fallback = true;
    return supabaseClient.from('announcements').select('*').order('pinned', { ascending: false }).order('published_at', { ascending: false }).limit(20)
      .then(function (r) { S.posts = (r.data || []).map(function (p) { p.comments = []; return p; }); S.done = true; });
  }
  function reload() {
    S.loading = true; S.done = false; S.open = {};
    return fetchPage(null).then(function (r) {
      if (r.error) return fallbackLoad();
      S.fallback = false;
      S.posts = r.data || [];
      S.done = S.posts.length < PAGE;
    }).then(function () { S.loading = false; paint(); paintComposer(); jumpToHash(); });
  }
  function loadMore() {
    if (S.loading || S.done) return;
    var last = S.posts.filter(function (p) { return !p.pinned; }).slice(-1)[0];
    if (!last) { S.done = true; paint(); return; }
    S.loading = true;
    var btn = moreEl && moreEl.querySelector('button');
    if (btn) { btn.disabled = true; btn.textContent = 'Loading…'; }
    fetchPage(last.published_at).then(function (r) {
      S.loading = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Show older posts'; }
      if (r.error) { toast(friendly(r.error), 'error'); return; }
      var rows = (r.data || []).filter(function (p) { return !byId(p.id); });
      S.posts = S.posts.concat(rows);
      if ((r.data || []).length < PAGE) S.done = true;
      paint();
    });
  }
  function jumpToHash() {
    var m = /^#post-([0-9a-f-]{36})$/.exec(window.location.hash || '');
    if (!m) return;
    var el = document.getElementById('post-' + m[1]);
    if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('is-flash'); }
  }

  // ---- Interactions --------------------------------------------------------------------------------------------------
  listEl.addEventListener('click', function (e) {
    var post = e.target.closest('.hf-post');
    if (!post) return;
    var id = post.getAttribute('data-hf-id');
    var p = byId(id);
    if (!p) return;

    if (e.target.closest('[data-hf-readmore]')) {
      S.open['body-' + id] = true;
      post.querySelector('[data-hf-body]').classList.remove('is-clamped');
      e.target.closest('[data-hf-readmore]').hidden = true;
      return;
    }
    if (e.target.closest('[data-hf-like]')) {
      var was = p.liked;
      p.liked = !was; p.like_count = (p.like_count || 0) + (was ? -1 : 1);
      var b = post.querySelector('[data-hf-like]');
      b.classList.toggle('is-on', p.liked); b.setAttribute('aria-pressed', p.liked ? 'true' : 'false');
      b.querySelector('span').textContent = p.like_count || '';
      if (p.liked) { b.classList.remove('is-pop'); void b.offsetWidth; b.classList.add('is-pop'); }
      supabaseClient.rpc('hub_feed_like', { p_post: id }).then(function (r) {
        if (r.error) { p.liked = was; p.like_count += was ? 1 : -1; repaint(id); toast(friendly(r.error), 'error'); return; }
        p.liked = r.data.liked; p.like_count = r.data.like_count;
        b.querySelector('span').textContent = p.like_count || '';
      });
      return;
    }
    if (e.target.closest('[data-hf-reply]') || e.target.closest('[data-hf-all]')) {
      var wantAll = !!e.target.closest('[data-hf-all]') || (p.comment_count || 0) > (p.comments || []).length;
      S.open[id] = S.open[id] || {};
      var fresh = repaint(id);
      var ta = fresh && fresh.querySelector('[data-hf-form] textarea');
      if (ta) ta.focus();
      if (wantAll && !S.open[id].all) {
        supabaseClient.rpc('hub_feed_comments', { p_post: id }).then(function (r) {
          if (r.error) return;
          S.open[id].all = r.data || [];
          p.comment_count = S.open[id].all.length;
          var keep = document.activeElement && document.activeElement.closest('#post-' + id) ? document.activeElement.value : null;
          var f2 = repaint(id);
          var t2 = f2 && f2.querySelector('[data-hf-form] textarea');
          if (t2 && keep !== null) { t2.value = keep; t2.focus(); }
        });
      }
      return;
    }
    if (e.target.closest('[data-hf-share]')) {
      var url = window.location.href.split('#')[0] + '#post-' + id;
      var done = function () { toast('Link copied'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { window.prompt('Copy this link', url); });
      else window.prompt('Copy this link', url);
      return;
    }
    var del = e.target.closest('[data-hf-del]');
    if (del) {
      if (del.getAttribute('data-armed') !== '1') { del.setAttribute('data-armed', '1'); del.classList.add('is-armed'); del.setAttribute('aria-label', 'Tap again to delete'); del.title = 'Tap again to delete'; return; }
      var cid = del.getAttribute('data-hf-del');
      supabaseClient.rpc('hub_feed_delete_comment', { p_id: cid }).then(function (r) {
        if (r.error) { toast(friendly(r.error), 'error'); return; }
        p.comments = (p.comments || []).filter(function (c) { return c.id !== cid; });
        if (S.open[id] && S.open[id].all) S.open[id].all = S.open[id].all.filter(function (c) { return c.id !== cid; });
        p.comment_count = Math.max(0, (p.comment_count || 1) - 1);
        repaint(id);
      });
      return;
    }
    if (e.target.closest('[data-hf-menu]')) {
      var box = post.querySelector('[data-hf-menu-box]');
      if (box) box.hidden = !box.hidden;
      return;
    }
    var man = e.target.closest('[data-hf-manage]');
    if (man) {
      var action = man.getAttribute('data-hf-manage');
      if (action === 'remove' && man.getAttribute('data-armed') !== '1') { man.setAttribute('data-armed', '1'); man.textContent = 'Tap again to remove'; return; }
      supabaseClient.rpc('hub_feed_manage', { p_post: id, p_action: action }).then(function (r) {
        if (r.error) { toast(friendly(r.error), 'error'); return; }
        toast(action === 'remove' ? 'Post removed' : action === 'pin' ? 'Pinned' : 'Unpinned');
        reload();
      });
    }
  });

  listEl.addEventListener('input', function (e) {
    if (!e.target.matches('[data-hf-form] textarea')) return;
    grow(e.target);
    e.target.form.querySelector('.hf-send').disabled = !e.target.value.trim();
  });
  listEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && e.target.matches('[data-hf-form] textarea')) { e.preventDefault(); e.target.form.requestSubmit(); }
  });
  listEl.addEventListener('submit', function (e) {
    var form = e.target.closest('[data-hf-form]');
    if (!form) return;
    e.preventDefault();
    var post = form.closest('.hf-post'), id = post.getAttribute('data-hf-id'), p = byId(id);
    var ta = form.querySelector('textarea'), body = ta.value.trim();
    if (!body) return;
    var send = form.querySelector('.hf-send');
    send.disabled = true; ta.disabled = true;
    supabaseClient.rpc('hub_feed_comment', { p_post: id, p_body: body }).then(function (r) {
      ta.disabled = false;
      if (r.error) { send.disabled = false; toast(friendly(r.error), 'error'); return; }
      p.comments = (p.comments || []).concat([r.data]).slice(-2);
      if (S.open[id] && S.open[id].all) S.open[id].all.push(r.data);
      p.comment_count = (p.comment_count || 0) + 1;
      S.open[id] = S.open[id] || {};
      var fresh = repaint(id);
      var t2 = fresh && fresh.querySelector('[data-hf-form] textarea');
      if (t2) t2.focus();
    });
  });
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-hf-menu]') || e.target.closest('[data-hf-menu-box]')) return;
    Array.prototype.forEach.call(listEl.querySelectorAll('[data-hf-menu-box]'), function (m) { m.hidden = true; });
  });
  if (moreEl) moreEl.addEventListener('click', function (e) { if (e.target.closest('button')) loadMore(); });

  window.lacmsHubFeed = {
    load: function () {
      if (sectionEl) sectionEl.style.display = '';
      return supabaseClient.rpc('hub_course_admin').then(function (r) { S.admin = !r.error && !!r.data; }, function () {}).then(reload);
    }
  };
})();
