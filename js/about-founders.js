// "The Founders" film on the homepage (index.html, just above "We've launched"; it used to sit on the About page).
//
// Plays the video from our Instagram post captioned "THE FOUNDERS!" (imported into the News feed, migration 148) in a
// 16:9 frame. A Comments button opens the post's comments in a panel that slides open underneath the video, not to
// the side, so it reads the same on phones and desktops.
//
//   * The post is found by its id (data-post-id). If that post is ever removed or re-imported, it falls back to the
//     newest public post whose caption contains data-caption-match, so the section keeps working.
//   * Comments are the same ones as on the News page (news_comments): comments copied over from Instagram are shown
//     to everyone; comments written on the website are shown to, and can be written by, signed-in LACMS members only.
//     The database decides who can see and write what.
//   * If nothing can be loaded, the whole section hides itself rather than showing an empty box.
(function () {
  'use strict';

  var root = document.querySelector('[data-founders-film]');
  if (!root) return;
  var section = root.closest('section') || root;

  var hasClient = typeof supabaseIsConfigured !== 'undefined' && supabaseIsConfigured && typeof supabaseClient !== 'undefined' && !!supabaseClient;
  if (!hasClient) { section.hidden = true; return; }

  var BUCKET = 'news-media';
  var HANDLE = 'lincolnacms';
  var IG_PROFILE = 'https://www.instagram.com/' + HANDLE + '/';
  var CREST = 'Media/ACMS%20Branding/logo.png';
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  var S = { post: null, session: null, isMember: false, memberName: '', manager: false, comments: null, loading: false, replyTo: null };

  // ---- Helpers ------------------------------------------------------------------------------------------------
  function esc(str) {
    return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function $(sel, el) { return (el || root).querySelector(sel); }
  function publicUrl(path) { return path ? supabaseClient.storage.from(BUCKET).getPublicUrl(path).data.publicUrl : ''; }
  function safeHttpUrl(u) {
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
    if (/row-level security|permission|not allowed/i.test(msg)) return 'You can\'t do that with this account.';
    if (/fetch|network/i.test(msg)) return 'Couldn\'t reach the server. Check your connection and try again.';
    return 'Something went wrong. Please try again.';
  }

  var ICON = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
    comment: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.7 11.6a8.4 8.4 0 0 1-12.3 7.5L3.3 20.7l1.6-4.9A8.4 8.4 0 1 1 20.7 11.6z"/></svg>',
    chevron: '<svg class="icon ff-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    ig: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="0.6" fill="currentColor"/></svg>',
    lock: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    close: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>'
  };

  // ---- Loading ------------------------------------------------------------------------------------------------
  var SELECT = 'id, body, instagram_url, comment_count, comments_enabled, published_at, news_media(kind, storage_path, thumb_path, width, height, alt_text, display_order)';

  function loadPost() {
    var id = root.getAttribute('data-post-id');
    var match = (root.getAttribute('data-caption-match') || '').replace(/[%_]/g, '');
    var byId = id
      ? Promise.resolve(supabaseClient.from('news_posts').select(SELECT).eq('id', id).maybeSingle()).then(function (r) { return r && !r.error ? r.data : null; })
      : Promise.resolve(null);
    return byId.then(function (p) {
      if ((p && videoOf(p)) || !match) return p;
      return Promise.resolve(supabaseClient.from('news_posts').select(SELECT).ilike('body', '%' + match + '%')
        .order('published_at', { ascending: false }).limit(5)).then(function (r) {
        var rows = (r && !r.error && r.data) || [];
        for (var i = 0; i < rows.length; i++) if (videoOf(rows[i])) return rows[i];
        return null;
      });
    });
  }
  function videoOf(p) {
    var list = (p && p.news_media || []).slice().sort(function (a, b) { return (a.display_order || 0) - (b.display_order || 0); });
    for (var i = 0; i < list.length; i++) if (list[i].kind === 'video') return list[i];
    return null;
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

  // ---- Rendering ----------------------------------------------------------------------------------------------
  function render() {
    var p = S.post;
    var v = videoOf(p);
    var caption = String(p.body || '').trim();
    var title = caption.split('\n')[0] || 'The Founders';
    var count = p.comment_count || 0;
    var igUrl = safeHttpUrl(p.instagram_url);

    root.innerHTML =
      '<div class="ff-frame">' +
        '<video class="ff-video" playsinline preload="metadata" controls controlslist="nodownload" ' +
          'poster="' + esc(publicUrl(v.thumb_path)) + '" aria-label="' + esc(v.alt_text || 'The Founders - LACMS launch video') + '">' +
          '<source src="' + esc(publicUrl(v.storage_path)) + '" type="video/mp4">' +
        '</video>' +
        '<button type="button" class="ff-play" data-ff-play aria-label="Play The Founders video">' +
          '<span class="ff-play-ring" aria-hidden="true"></span>' + ICON.play +
        '</button>' +
      '</div>' +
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
          '<button type="button" class="ff-toggle" data-ff-toggle aria-expanded="false" aria-controls="ff-comments">' +
            ICON.comment + '<span>Comments</span>' + (count ? '<span class="ff-count" data-ff-count>' + nf(count) + '</span>' : '<span class="ff-count" data-ff-count hidden></span>') + ICON.chevron +
          '</button>' +
        '</div>' +
      '</div>' +
      (caption ? '<div class="ff-caption">' +
        '<p class="ff-caption-short" data-ff-cap-short>' + richText(title) + (caption.length > title.length ? ' <button type="button" class="ff-link ff-more" data-ff-more aria-expanded="false">more</button>' : '') + '</p>' +
        '<p class="ff-caption-full" data-ff-cap-full hidden>' + richText(caption) + '</p>' +
      '</div>' : '') +
      '<div class="ff-panel" id="ff-comments" data-ff-panel role="region" aria-label="Comments on The Founders" inert>' +
        '<div class="ff-panel-inner">' +
          '<div class="ff-panel-body">' +
            '<div class="ff-comments" data-ff-list aria-live="polite"></div>' +
            '<div class="ff-compose" data-ff-compose></div>' +
            (igUrl ? '<a class="ff-panel-ig" href="' + esc(igUrl) + '" target="_blank" rel="noopener">' + ICON.ig + '<span>See this post on Instagram</span></a>' : '') +
          '</div>' +
        '</div>' +
      '</div>';
    root.removeAttribute('aria-busy');
    root.setAttribute('data-title', title);
    wireVideo();
  }

  function wireVideo() {
    var video = $('.ff-video');
    var play = $('[data-ff-play]');
    if (!video || !play) return;
    function sync() { root.classList.toggle('is-playing', !video.paused && !video.ended); root.classList.toggle('has-started', video.currentTime > 0 || !video.paused); }
    play.addEventListener('click', function () {
      var pr = video.play();
      if (pr && pr.catch) pr.catch(function () {});
    });
    ['play', 'pause', 'ended', 'seeked'].forEach(function (ev) { video.addEventListener(ev, sync); });
    video.addEventListener('error', function () { root.classList.add('has-error'); }, true);
  }

  // ---- Comments panel -----------------------------------------------------------------------------------------
  function setOpen(open) {
    var btn = $('[data-ff-toggle]');
    var panel = $('[data-ff-panel]');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    root.classList.toggle('is-open', open);
    if (open) panel.removeAttribute('inert'); else panel.setAttribute('inert', '');
    if (open && !S.comments && !S.loading) loadComments();
    if (open) {
      // Bring the opened panel into view on small screens without jumping past the video.
      window.setTimeout(function () {
        var r = btn.getBoundingClientRect();
        if (r.top > window.innerHeight * 0.55) btn.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    }
  }

  function loadComments() {
    S.loading = true;
    $('[data-ff-list]').innerHTML = '<div class="ff-cmt-skel" aria-hidden="true"><span></span><span></span><span></span></div><p class="visually-hidden">Loading comments…</p>';
    Promise.resolve(supabaseClient.from('news_comments').select('*').eq('post_id', S.post.id).order('created_at', { ascending: true })).then(function (r) {
      S.loading = false;
      if (r.error) { renderComments(r.error); return; }
      S.comments = r.data || [];
      renderComments();
    }).catch(function (err) { S.loading = false; renderComments(err); });
    renderComposer();
  }

  function renderComments(err) {
    var box = $('[data-ff-list]');
    if (err) { box.innerHTML = '<p class="ff-muted">' + esc(friendlyError(err)) + '</p>'; return; }
    var rows = S.comments || [];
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
    btn.disabled = true;
    input.disabled = true;
    var row = { post_id: S.post.id, member_id: S.session.user.id, author_name: S.memberName, body: text };
    if (S.replyTo) row.parent_id = S.replyTo.id;
    Promise.resolve(supabaseClient.from('news_comments').insert(row).select().single()).then(function (r) {
      input.disabled = false;
      if (r.error) { btn.disabled = false; flash(friendlyError(r.error)); return; }
      input.value = '';
      input.style.height = '';
      setReply(null);
      S.comments.push(r.data);
      S.post.comment_count = (S.post.comment_count || 0) + 1;
      renderComments();
      if (r.data.parent_id) openReplies(r.data.parent_id);
      var added = root.querySelector('[data-ff-cmt="' + r.data.id + '"]');
      if (added) { added.classList.add('is-new'); added.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
    }).catch(function (err) { input.disabled = false; btn.disabled = false; flash(friendlyError(err)); });
  }

  function deleteComment(id) {
    if (!window.confirm('Delete this comment?')) return;
    Promise.resolve(supabaseClient.from('news_comments').delete().eq('id', id)).then(function (r) {
      if (r.error) { flash(friendlyError(r.error)); return; }
      var before = S.comments.length;
      S.comments = S.comments.filter(function (c) { return c.id !== id && c.parent_id !== id; });
      S.post.comment_count = Math.max(0, (S.post.comment_count || 0) - (before - S.comments.length));
      renderComments();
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
    var t = e.target.closest('button');
    if (!t || !root.contains(t)) return;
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

  // ---- Start --------------------------------------------------------------------------------------------------
  Promise.all([loadPost(), loadSession()]).then(function (res) {
    var p = res[0];
    if (!p || !videoOf(p)) { section.hidden = true; return; }
    S.post = p;
    render();
  }).catch(function () { section.hidden = true; });
})();
