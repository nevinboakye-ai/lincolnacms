// Ask the Pharma (migration 136): questions from students, answers from pharmacists, the committee and course leads.
//
// Built for any course with the 'ask' feature; Pharmacy is the one that has it. js/course-hub.js mounts it inside the
// course's "Ask the Pharma" tab:  LacmsAsk.mount(panelElement, { course, userId, isAdmin, sub, navigate, onSeen, toast })
//
// Layout: a feed of question cards on the left (newest first, with the best answer previewed under each question) and,
// on the right, either the open question with all its answers or the "how it works" panel with live numbers. On a phone
// the question opens over the feed. Everything goes through the ask_* database functions, which decide who can see
// names (anonymous questions), who can answer, verify and moderate.
(function () {
  'use strict';
  if (typeof supabaseClient === 'undefined' || !supabaseClient) return;

  var PAGE = 15;
  var POLL_MS = 45000;
  var MAX_Q = 1000;
  var MAX_A = 3000;
  var ROLE = {
    pharmacist: { label: 'Pharmacist', cls: 'green' },
    professional: { label: 'Professional', cls: 'blue' },
    committee: { label: 'Committee', cls: 'gold' },
    course_lead: { label: 'Course lead', cls: 'purple' },
    asker: { label: 'Asker', cls: 'plain' }
  };
  var STOP = 'what which when where with would could should does have about there their them they this that from into your yours like just make need help know want also been being than then some more most very much many really pharmacy pharmacist question anyone someone'.split(' ');

  var I = {
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    hand: '<path d="M18 11V6a2 2 0 0 0-4 0"/><path d="M14 10V4a2 2 0 0 0-4 0v2"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>',
    more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/>',
    pin: '<line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.8a2 2 0 0 0-1.1-1.8l-1.8-.9A2 2 0 0 1 15 10.8V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.8a2 2 0 0 1-1.1 1.7l-1.8.9A2 2 0 0 0 5 15.2Z"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    eyeoff: '<path d="M17.9 17.9A10 10 0 0 1 12 20c-7 0-10-8-10-8a18 18 0 0 1 5.1-5.9"/><path d="M9.9 4.2A9 9 0 0 1 12 4c7 0 10 8 10 8a18 18 0 0 1-2.2 3.2"/><line x1="2" y1="2" x2="22" y2="22"/>',
    back: '<polyline points="15 18 9 12 15 6"/>',
    search: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    mask: '<path d="M2 12s3-5 10-5 10 5 10 5-3 5-10 5S2 12 2 12z"/><circle cx="8" cy="12" r="1.6"/><circle cx="16" cy="12" r="1.6"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
    spark: '<path d="M12 3v3"/><path d="M12 18v3"/><path d="M3 12h3"/><path d="M18 12h3"/><path d="m5.6 5.6 2.1 2.1"/><path d="m16.3 16.3 2.1 2.1"/><path d="m5.6 18.4 2.1-2.1"/><path d="m16.3 7.7 2.1-2.1"/>',
    thumb: '<path d="M7 10v12"/><path d="M15 5.9 14 10h5.8a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.4 22H7V10l4.3-8.1A1.9 1.9 0 0 1 15 5.9z"/>',
    up: '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>',
    info: '<circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16"/><circle cx="12" cy="7.5" r="0.6" fill="currentColor"/>'
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function svg(p, cls) { return '<svg class="icon ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; }
  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/);
    return ((parts[0] || '?').charAt(0) + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : '')).toUpperCase();
  }
  function ago(iso) {
    if (!iso) return '';
    var s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm';
    if (s < 86400) return Math.floor(s / 3600) + 'h';
    if (s < 86400 * 7) return Math.floor(s / 86400) + 'd';
    return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  }
  function fullDate(iso) { return iso ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : ''; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  // Escaped text with line breaks and clickable web links.
  function rich(text) {
    return esc(text).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, function (u) {
      return '<a href="' + u + '" target="_blank" rel="noopener nofollow">' + u.replace(/^https?:\/\//, '').slice(0, 60) + (u.length > 68 ? '&hellip;' : '') + '</a>';
    }).replace(/\n/g, '<br>');
  }
  function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } }
  function friendly(err) {
    var m = (err && err.message) || '';
    if (/does not exist|schema cache/i.test(m)) return 'Ask the Pharma isn\'t switched on yet.';
    return m || 'Something went wrong. Please try again.';
  }
  function avatar(name, anon, role) {
    if (anon) return '<span class="ask-av ask-av--anon" title="Anonymous">' + svg(I.mask) + '</span>';
    return '<span class="ask-av' + (role && ROLE[role] ? ' ask-av--' + ROLE[role].cls : '') + '" aria-hidden="true">' + esc(initials(name)) + '</span>';
  }
  function roleBadge(role) {
    var r = ROLE[role];
    if (!r || role === 'asker') return role === 'asker' ? '<span class="ask-badge ask-badge--plain">Asker</span>' : '';
    return '<span class="ask-badge ask-badge--' + r.cls + '">' + (role === 'pharmacist' ? svg(I.shield) : '') + r.label + '</span>';
  }
  function statusPill(st) {
    if (st === 'resolved') return '<span class="ask-status ask-status--resolved">' + svg(I.check) + 'Solved</span>';
    if (st === 'answered') return '<span class="ask-status ask-status--answered">Answered</span>';
    return '<span class="ask-status ask-status--open">Awaiting answer</span>';
  }
  function keywords(text) {
    var seen = {};
    return String(text || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/)
      .filter(function (w) { if (w.length < 4 || STOP.indexOf(w) !== -1 || seen[w]) return false; seen[w] = 1; return true; })
      .sort(function (a, b) { return b.length - a.length; });
  }

  function mount(panel, opts) {
    var C = opts.course;
    var slug = C.slug;
    var title = C.ask_title || 'Ask';
    var topics = C.ask_topics || [];
    var toast = opts.toast || function () {};
    var draftKey = 'lacms-ask-draft-' + slug;
    var st = {
      filter: 'all', topic: '', sort: 'latest', q: '', offset: 0, rows: [], total: 0, loading: false,
      role: null, stats: null, thread: null, threadId: null, destroyed: false, topIds: [], pendingNew: 0
    };
    var wide = window.matchMedia('(min-width: 980px)');

    panel.innerHTML =
      '<div class="ask" data-view="feed">' +
        '<div class="ask-main">' +
          '<div class="ask-top">' +
            '<div class="ask-brand"><span class="ask-brand-mark">' + svg(I.chat) + '</span><div><h3>' + esc(title) + '</h3><p>Questions from students. Answers from pharmacists.</p></div></div>' +
            '<div class="ask-top-stats" data-ask-topstats></div>' +
          '</div>' +
          composerHtml() +
          '<div class="ask-filters">' +
            '<div class="ask-seg" role="tablist" aria-label="Show">' +
              [['all', 'All'], ['unanswered', 'Unanswered'], ['answered', 'Answered'], ['following', 'Following'], ['mine', 'Mine']].map(function (f) {
                return '<button type="button" role="tab" data-ask-filter="' + f[0] + '" aria-selected="' + (f[0] === 'all') + '" class="' + (f[0] === 'all' ? 'is-on' : '') + '">' + f[1] + (f[0] === 'following' ? '<b class="ask-dot" data-ask-follow-dot hidden></b>' : '') + '</button>';
              }).join('') +
            '</div>' +
            '<div class="ask-filter-row">' +
              '<label class="ask-search">' + svg(I.search) + '<input type="search" placeholder="Search questions" data-ask-q aria-label="Search questions"></label>' +
              (topics.length ? '<select data-ask-topic aria-label="Topic"><option value="">All topics</option>' + topics.map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('') + '</select>' : '') +
              '<select data-ask-sort aria-label="Sort"><option value="latest">Newest</option><option value="active">Recent activity</option><option value="top">Most "me too"</option><option value="oldest">Oldest first</option></select>' +
            '</div>' +
          '</div>' +
          '<div class="ask-feed" data-ask-feed-wrap>' +
            '<button type="button" class="ask-newpill" data-ask-newpill hidden>' + svg(I.up) + '<span></span></button>' +
            '<div data-ask-feed></div>' +
            '<div class="ask-more" data-ask-more hidden><button type="button" class="btn btn-outline">Load more</button></div>' +
          '</div>' +
        '</div>' +
        '<aside class="ask-aside" data-ask-aside></aside>' +
      '</div>';

    var root = panel.querySelector('.ask');
    var feedEl = panel.querySelector('[data-ask-feed]');
    var feedWrap = panel.querySelector('[data-ask-feed-wrap]');
    var aside = panel.querySelector('[data-ask-aside]');
    var compose = panel.querySelector('[data-ask-compose]');

    // ---- Composer ----------------------------------------------------------------------------------------------------
    function composerHtml() {
      return '<form class="ask-compose" data-ask-compose novalidate>' +
        '<button type="button" class="ask-compose-fake" data-ask-expand>' + svg(I.chat) + '<span>Ask the pharmacists something&hellip;</span><kbd>Ask</kbd></button>' +
        '<div class="ask-compose-full">' +
          '<label class="visually-hidden" for="ask-body-' + slug + '">Your question</label>' +
          '<textarea id="ask-body-' + slug + '" name="body" rows="3" maxlength="' + MAX_Q + '" placeholder="What would you like to ask? Give a little context (year, module, placement) so the answer fits."></textarea>' +
          '<div class="ask-similar" data-ask-similar hidden></div>' +
          (topics.length ? '<div class="ask-topics" role="radiogroup" aria-label="Topic">' + topics.map(function (t) { return '<button type="button" role="radio" aria-checked="false" data-ask-pick-topic="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div>' : '') +
          '<div class="ask-compose-foot">' +
            '<label class="ask-switch"><input type="checkbox" name="anon"><span class="ask-switch-ui" aria-hidden="true"></span><span>Ask anonymously <small>Hidden from students and pharmacists. The committee can see it, for safety.</small></span></label>' +
            '<div class="ask-compose-go">' +
              '<span class="ask-ring" data-ask-ring><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" class="ask-ring-bg"/><circle cx="18" cy="18" r="15" class="ask-ring-fg" data-ask-ring-fg/></svg><b data-ask-count></b></span>' +
              '<button type="button" class="btn btn-outline" data-ask-collapse>Cancel</button>' +
              '<button type="submit" class="btn btn-primary" data-ask-post disabled>Post question</button>' +
            '</div>' +
          '</div>' +
          '<p class="ask-fine">' + svg(I.info) + 'For learning, not personal medical advice. Never share patient details. If you\'re unwell, call NHS 111 (999 in an emergency).</p>' +
        '</div>' +
      '</form>';
    }

    var pickedTopic = '';
    var simTimer = null;
    function setExpanded(on, focus) {
      compose.classList.toggle('is-open', !!on);
      if (on) {
        try { var d = JSON.parse(localStorage.getItem(draftKey) || 'null'); if (d && !compose.body.value) { compose.body.value = d.body || ''; compose.anon.checked = !!d.anon; setTopic(d.topic || ''); } } catch (e) { /* ignore */ }
        updateCount();
        if (focus) setTimeout(function () { compose.body.focus(); }, 30);
      }
    }
    function setTopic(t) {
      pickedTopic = t;
      compose.querySelectorAll('[data-ask-pick-topic]').forEach(function (b) {
        var on = b.getAttribute('data-ask-pick-topic') === t;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
    }
    function saveDraft() {
      try {
        if (compose.body.value.trim()) localStorage.setItem(draftKey, JSON.stringify({ body: compose.body.value, anon: compose.anon.checked, topic: pickedTopic }));
        else localStorage.removeItem(draftKey);
      } catch (e) { /* private mode */ }
    }
    function updateCount() {
      var n = compose.body.value.trim().length;
      var left = MAX_Q - compose.body.value.length;
      var fg = compose.querySelector('[data-ask-ring-fg]');
      var circ = 2 * Math.PI * 15;
      var frac = Math.min(1, compose.body.value.length / MAX_Q);
      fg.style.strokeDasharray = circ;
      fg.style.strokeDashoffset = circ * (1 - frac);
      var ring = compose.querySelector('[data-ask-ring]');
      ring.classList.toggle('is-warn', left <= 100);
      ring.classList.toggle('is-over', left <= 20);
      compose.querySelector('[data-ask-count]').textContent = left <= 100 ? String(left) : '';
      compose.querySelector('[data-ask-post]').disabled = n < 10;
    }
    function findSimilar() {
      var box = compose.querySelector('[data-ask-similar]');
      var words = keywords(compose.body.value).slice(0, 2);
      if (compose.body.value.trim().length < 15 || !words.length) { box.hidden = true; return; }
      Promise.all(words.map(function (w) { return supabaseClient.rpc('ask_feed', { p_course: slug, p_filter: 'all', p_search: w, p_sort: 'top', p_limit: 5 }); })).then(function (res) {
        if (st.destroyed) return;
        var all = {}, kw = keywords(compose.body.value);
        res.forEach(function (r) { (r.data || []).forEach(function (q) { all[q.id] = q; }); });
        var scored = Object.keys(all).map(function (id) {
          var q = all[id], qk = keywords(q.body);
          return { q: q, score: kw.filter(function (w) { return qk.indexOf(w) !== -1; }).length };
        }).filter(function (x) { return x.score > 0; }).sort(function (a, b) { return b.score - a.score || b.q.answer_count - a.q.answer_count; }).slice(0, 3);
        if (!scored.length) { box.hidden = true; return; }
        box.hidden = false;
        box.innerHTML = '<p>' + svg(I.spark) + 'Already asked? These might help:</p><ul>' + scored.map(function (x) {
          return '<li><a href="#course/' + esc(slug) + '/ask/' + esc(x.q.id) + '" data-ask-open="' + esc(x.q.id) + '">' + statusPill(x.q.status) + '<span>' + esc(x.q.body.slice(0, 110)) + (x.q.body.length > 110 ? '&hellip;' : '') + '</span></a></li>';
        }).join('') + '</ul>';
      });
    }

    compose.addEventListener('click', function (e) {
      if (e.target.closest('[data-ask-expand]')) { setExpanded(true, true); return; }
      if (e.target.closest('[data-ask-collapse]')) { saveDraft(); setExpanded(false); if (opts.sub === 'new') opts.navigate(null, true); return; }
      var t = e.target.closest('[data-ask-pick-topic]');
      if (t) { var v = t.getAttribute('data-ask-pick-topic'); setTopic(pickedTopic === v ? '' : v); saveDraft(); }
    });
    compose.body.addEventListener('input', function () {
      updateCount(); saveDraft();
      clearTimeout(simTimer); simTimer = setTimeout(findSimilar, 450);
    });
    compose.anon.addEventListener('change', saveDraft);
    compose.body.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); compose.requestSubmit ? compose.requestSubmit() : compose.dispatchEvent(new Event('submit', { cancelable: true })); }
    });
    compose.addEventListener('submit', function (e) {
      e.preventDefault();
      var body = compose.body.value.trim();
      if (body.length < 10) { toast('Please write at least 10 characters.', 'error'); return; }
      if (topics.length && !pickedTopic) { toast('Pick a topic so the right people see it.', 'error'); compose.querySelector('.ask-topics').classList.add('is-nudge'); setTimeout(function () { compose.querySelector('.ask-topics').classList.remove('is-nudge'); }, 900); return; }
      var btn = compose.querySelector('[data-ask-post]');
      btn.disabled = true; btn.textContent = 'Posting...';
      supabaseClient.rpc('ask_post_question', { p_course: slug, p_body: body, p_topic: pickedTopic || null, p_anonymous: compose.anon.checked }).then(function (r) {
        btn.textContent = 'Post question';
        if (r.error) { btn.disabled = false; toast(friendly(r.error), 'error'); return; }
        compose.body.value = ''; compose.anon.checked = false; setTopic(''); saveDraft(); updateCount();
        compose.querySelector('[data-ask-similar]').hidden = true;
        setExpanded(false);
        toast('Posted. You\'ll see a badge here when someone answers.');
        setFilter('all');
        st.sort = 'latest'; panel.querySelector('[data-ask-sort]').value = 'latest';
        loadFeed(true).then(function () { open(r.data); });
        loadStats();
      });
    });

    // ---- Feed --------------------------------------------------------------------------------------------------------
    function cardHtml(q) {
      var anon = q.is_anonymous && !q.author_name;
      var who = anon ? 'Anonymous student' : (q.is_mine ? 'You' : q.author_name);
      var detail = anon ? '' : q.author_detail;
      var preview = '';
      if (q.top_answer) {
        var a = q.top_answer;
        preview = '<div class="ask-preview' + (a.is_accepted ? ' is-accepted' : '') + '">' +
          '<div class="ask-preview-head">' + avatar(a.author_name, false, a.author_role) + '<strong>' + esc(a.author_name) + '</strong>' + roleBadge(a.author_role) +
            (a.is_verified ? '<span class="ask-verified" title="Checked by a pharmacist or the committee">' + svg(I.shield) + 'Verified</span>' : '') +
            (a.is_accepted ? '<span class="ask-accepted">' + svg(I.check) + 'Solved it</span>' : '') + '</div>' +
          '<p>' + esc(a.body) + (a.body.length >= 280 ? '&hellip;' : '') + '</p>' +
          (q.answer_count > 1 ? '<span class="ask-preview-more">+' + plural(q.answer_count - 1, 'more answer') + '</span>' : '') +
        '</div>';
      }
      return '<article class="ask-q' + (q.is_pinned ? ' is-pinned' : '') + (q.is_hidden ? ' is-hidden' : '') + (st.threadId === q.id ? ' is-active' : '') + '" data-ask-id="' + esc(q.id) + '" tabindex="0" aria-label="Question: ' + esc(q.body.slice(0, 80)) + '">' +
        avatar(q.author_name || who, anon) +
        '<div class="ask-q-main">' +
          '<header class="ask-q-head"><span class="ask-q-who"><strong>' + esc(who) + '</strong>' + (detail ? '<span>' + esc(detail) + '</span>' : '') + '<time datetime="' + esc(q.created_at) + '" title="' + esc(fullDate(q.created_at)) + '">' + esc(ago(q.created_at)) + '</time>' + (q.edited_at ? '<span class="ask-edited">edited</span>' : '') + '</span>' + statusPill(q.status) + '</header>' +
          '<div class="ask-q-tags">' + (q.is_pinned ? '<span class="ask-tag ask-tag--pin">' + svg(I.pin) + 'Pinned</span>' : '') + (q.topic ? '<span class="ask-tag">' + esc(q.topic) + '</span>' : '') + (q.is_locked ? '<span class="ask-tag">' + svg(I.lock) + 'Closed</span>' : '') + (q.is_hidden ? '<span class="ask-tag ask-tag--warn">' + svg(I.eyeoff) + 'Hidden</span>' : '') + (q.new_answers ? '<span class="ask-tag ask-tag--new">' + plural(q.new_answers, 'new reply', 'new replies') + '</span>' : '') + '</div>' +
          '<p class="ask-q-body">' + esc(q.body) + '</p>' +
          preview +
          '<footer class="ask-actions">' +
            '<button type="button" class="ask-act" data-ask-open="' + esc(q.id) + '" aria-label="' + plural(q.answer_count, 'answer') + '">' + svg(I.chat) + '<span>' + q.answer_count + '</span></button>' +
            (q.is_mine ? '<span class="ask-act ask-act--static" title="People who want this answered too">' + svg(I.hand) + '<span>' + q.metoo_count + '</span></span>'
              : '<button type="button" class="ask-act ask-act--metoo' + (q.i_metoo ? ' is-on' : '') + '" data-ask-metoo="' + esc(q.id) + '" aria-pressed="' + q.i_metoo + '" title="I want to know this too">' + svg(I.hand) + '<span>Me too' + (q.metoo_count ? ' · ' + q.metoo_count : '') + '</span></button>') +
            '<button type="button" class="ask-act' + (q.i_follow ? ' is-on' : '') + '" data-ask-follow="' + esc(q.id) + '" aria-pressed="' + q.i_follow + '" title="' + (q.i_follow ? 'Following: you\'ll see a badge when it\'s answered' : 'Follow to get a badge when it\'s answered') + '">' + svg(I.bell) + '<span>' + (q.i_follow ? 'Following' : 'Follow') + '</span></button>' +
            '<button type="button" class="ask-act ask-act--icon" data-ask-share="' + esc(q.id) + '" aria-label="Copy link">' + svg(I.share) + '</button>' +
          '</footer>' +
        '</div>' +
      '</article>';
    }

    function emptyHtml() {
      var msg = {
        all: st.q || st.topic ? 'No questions match that.' : 'No questions yet. Be the first to ask: someone else is probably wondering too.',
        unanswered: 'Every question has an answer. Nice.',
        answered: 'No answered questions yet.',
        following: 'You aren\'t following any questions. Tap Follow (or Me too) on one to get a badge when it\'s answered.',
        mine: 'You haven\'t asked anything yet.'
      }[st.filter] || 'Nothing here.';
      return '<div class="ask-empty">' + svg(I.chat) + '<p>' + esc(msg) + '</p>' + (st.filter === 'all' && !st.q ? '<button type="button" class="btn btn-primary" data-ask-expand>Ask a question</button>' : '') + '</div>';
    }

    function skeleton() {
      return new Array(4).join('<div class="ask-q ask-q--skel" aria-hidden="true"><span class="ask-av"></span><div class="ask-q-main"><i></i><i></i><i></i></div></div>');
    }

    function loadFeed(reset) {
      if (reset) { st.offset = 0; st.rows = []; feedEl.innerHTML = skeleton(); }
      st.loading = true;
      return supabaseClient.rpc('ask_feed', {
        p_course: slug, p_filter: st.filter, p_topic: st.topic || null, p_search: st.q || null, p_sort: st.sort, p_limit: PAGE, p_offset: st.offset
      }).then(function (r) {
        st.loading = false;
        if (st.destroyed) return;
        if (r.error) { feedEl.innerHTML = '<div class="ask-empty"><p>' + esc(friendly(r.error)) + '</p></div>'; return; }
        var rows = r.data || [];
        st.rows = st.rows.concat(rows);
        st.total = rows.length ? Number(rows[0].total_count) : (reset ? 0 : st.total);
        st.offset = st.rows.length;
        if (reset) { st.topIds = st.rows.slice(0, 5).map(function (x) { return x.id; }); hideNewPill(); }
        paintFeed();
        paintFollowDot();
      });
    }
    function paintFeed() {
      feedEl.innerHTML = st.rows.length ? st.rows.map(cardHtml).join('') : emptyHtml();
      panel.querySelector('[data-ask-more]').hidden = st.rows.length >= st.total;
    }
    function updateRow(id, patch) {
      st.rows.forEach(function (q) { if (q.id === id) Object.keys(patch).forEach(function (k) { q[k] = patch[k]; }); });
      var el = feedEl.querySelector('[data-ask-id="' + id + '"]');
      var q = st.rows.filter(function (x) { return x.id === id; })[0];
      if (el && q) { var tmp = document.createElement('div'); tmp.innerHTML = cardHtml(q); el.parentNode.replaceChild(tmp.firstChild, el); }
    }
    function paintFollowDot() {
      var dot = panel.querySelector('[data-ask-follow-dot]');
      if (!dot) return;
      supabaseClient.rpc('ask_my_updates').then(function (r) {
        if (st.destroyed || r.error) return;
        var n = (r.data || []).filter(function (x) { return x.course_slug === slug; }).reduce(function (s, x) { return s + x.new_answers; }, 0);
        dot.hidden = !n;
        dot.textContent = n ? String(n) : '';
      });
    }

    function setFilter(f) {
      st.filter = f;
      panel.querySelectorAll('[data-ask-filter]').forEach(function (b) {
        var on = b.getAttribute('data-ask-filter') === f;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }

    // "N new questions" pill, like a social feed.
    function hideNewPill() { st.pendingNew = 0; panel.querySelector('[data-ask-newpill]').hidden = true; }
    function poll() {
      if (st.destroyed || document.hidden) return;
      if (st.filter === 'all' && st.sort === 'latest' && !st.q && !st.topic) {
        supabaseClient.rpc('ask_feed', { p_course: slug, p_filter: 'all', p_sort: 'latest', p_limit: 5 }).then(function (r) {
          if (st.destroyed || r.error) return;
          var fresh = (r.data || []).filter(function (q) { return !q.is_pinned && st.topIds.indexOf(q.id) === -1 && !st.rows.some(function (x) { return x.id === q.id; }); });
          if (fresh.length) {
            st.pendingNew = fresh.length;
            var pill = panel.querySelector('[data-ask-newpill]');
            pill.querySelector('span').textContent = plural(fresh.length, 'new question');
            pill.hidden = false;
          }
        });
      }
      if (st.threadId && st.thread) {
        var box = aside.querySelector('[data-ask-reply] textarea');
        if (!box || !box.value.trim()) loadThread(st.threadId, true);
      }
      paintFollowDot();
    }
    var pollTimer = setInterval(poll, POLL_MS);
    function onVisible() { if (!document.hidden) poll(); }
    document.addEventListener('visibilitychange', onVisible);

    // ---- Stats / info panel ------------------------------------------------------------------------------------------
    function loadStats() {
      return Promise.all([
        supabaseClient.rpc('ask_stats', { p_course: slug }),
        supabaseClient.rpc('ask_answer_role', { p_slug: slug }),
        opts.isAdmin ? supabaseClient.rpc('ask_admin_reports', { p_course: slug }) : Promise.resolve({ data: [] })
      ]).then(function (res) {
        if (st.destroyed) return;
        st.stats = res[0].data || null;
        st.role = res[1].data || null;
        st.reports = res[2].data || [];
        paintTopStats();
        if (!st.threadId) paintInfo();
      });
    }
    function paintTopStats() {
      var s = st.stats;
      var el = panel.querySelector('[data-ask-topstats]');
      if (!s || !s.questions) { el.innerHTML = ''; return; }
      var pct = Math.round((s.answered / s.questions) * 100);
      el.innerHTML = '<span><b>' + s.questions + '</b> asked</span><span><b>' + pct + '%</b> answered</span>' + (s.median_hours != null ? '<span><b>' + humanHours(s.median_hours) + '</b> to first answer</span>' : '');
    }
    function humanHours(h) {
      h = Number(h);
      if (h < 1) return '< 1h';
      if (h < 48) return Math.round(h) + 'h';
      return Math.round(h / 24) + ' days';
    }
    function paintInfo() {
      var s = st.stats || {};
      var answererBox = '';
      if (st.role) {
        answererBox = '<section class="ask-side-card ask-side-card--accent">' +
          '<h4>' + svg(I.shield) + 'You answer here as ' + esc((ROLE[st.role] || {}).label || st.role) + '</h4>' +
          '<p>' + (s.unanswered ? plural(s.unanswered, 'question is', 'questions are') + ' waiting for an answer.' : 'Nothing is waiting right now.') + '</p>' +
          (s.unanswered ? '<button type="button" class="btn btn-primary" data-ask-queue>Answer the oldest first</button>' : '') +
        '</section>';
      }
      var reports = '';
      if (opts.isAdmin && st.reports && st.reports.length) {
        reports = '<section class="ask-side-card ask-side-card--warn"><h4>' + svg(I.flag) + plural(st.reports.length, 'report') + ' to review</h4><ul class="ask-reports">' +
          st.reports.map(function (r) {
            return '<li><a href="#course/' + esc(slug) + '/ask/' + esc(r.question_id) + '" data-ask-open="' + esc(r.question_id) + '">' + esc(r.excerpt) + '</a><small>' + esc(r.target_kind) + ' · ' + esc(r.reason) + (r.reports > 1 ? ' · ' + r.reports + ' reports' : '') + '</small>' +
              '<button type="button" class="ask-mini-btn" data-ask-dismiss="' + esc(r.target_kind) + ':' + esc(r.target_id) + '">Dismiss</button></li>';
          }).join('') + '</ul></section>';
      }
      var top = (s.top || []).length ? '<section class="ask-side-card"><h4>' + svg(I.spark) + 'Most helpful</h4><ol class="ask-leaders">' + s.top.map(function (p) {
        return '<li>' + avatar(p.name, false, p.role) + '<span><strong>' + esc(p.name) + '</strong><small>' + esc(p.detail || (ROLE[p.role] || {}).label || '') + '</small></span><b title="Answers">' + p.answers + '</b></li>';
      }).join('') + '</ol></section>' : '';
      aside.innerHTML = '<div class="ask-info">' + reports + answererBox +
        '<section class="ask-side-card"><h4>How it works</h4><ol class="ask-how">' +
          '<li><b>1</b><span><strong>Ask</strong> anything about your course, placements or career. Go anonymous if you like.</span></li>' +
          '<li><b>2</b><span><strong>Pharmacists, the committee and course leads answer.</strong> Everyone else can read along and tap <em>Me too</em>.</span></li>' +
          '<li><b>3</b><span><strong>Mark the answer that solved it</strong>, and tap <em>Helpful</em> on good ones.</span></li>' +
        '</ol>' +
        '<div class="ask-legend">' + roleBadge('pharmacist') + roleBadge('committee') + roleBadge('course_lead') + '<span class="ask-verified">' + svg(I.shield) + 'Verified</span><span class="ask-accepted">' + svg(I.check) + 'Solved it</span></div>' +
        '</section>' + top +
        '<p class="ask-fine">' + svg(I.info) + 'Answers are for learning and don\'t replace your university, the BNF or professional advice. Report anything unsafe with the &hellip; menu.</p>' +
      '</div>';
    }

    // ---- Thread ------------------------------------------------------------------------------------------------------
    function open(id) {
      if (!id) return;
      opts.navigate(id);
      showThread(id);
    }
    function showThread(id) {
      st.threadId = id;
      root.setAttribute('data-view', 'thread');
      if (!wide.matches) document.body.classList.add('ask-sheet-open');
      feedEl.querySelectorAll('.ask-q').forEach(function (el) { el.classList.toggle('is-active', el.getAttribute('data-ask-id') === id); });
      aside.innerHTML = '<div class="ask-thread"><div class="ask-thread-bar"><button type="button" class="ask-back" data-ask-close>' + svg(I.back) + '<span>Back</span></button></div><div class="ask-thread-scroll"><div class="ask-q ask-q--skel"><span class="ask-av"></span><div class="ask-q-main"><i></i><i></i><i></i></div></div></div></div>';
      loadThread(id, false);
    }
    function closeThread(push) {
      st.threadId = null; st.thread = null;
      root.setAttribute('data-view', 'feed');
      document.body.classList.remove('ask-sheet-open');
      feedEl.querySelectorAll('.ask-q.is-active').forEach(function (el) { el.classList.remove('is-active'); });
      paintInfo();
      if (push) opts.navigate(null);
    }
    function loadThread(id, quiet) {
      return supabaseClient.rpc('ask_thread', { p_question: id }).then(function (r) {
        if (st.destroyed || st.threadId !== id) return;
        if (r.error || !r.data) {
          aside.innerHTML = '<div class="ask-thread"><div class="ask-thread-bar"><button type="button" class="ask-back" data-ask-close>' + svg(I.back) + '<span>Back</span></button></div><div class="ask-empty"><p>' + esc(r.error ? friendly(r.error) : 'That question isn\'t available. It may have been removed.') + '</p></div></div>';
          return;
        }
        var scroller = aside.querySelector('.ask-thread-scroll');
        var keep = quiet && scroller ? scroller.scrollTop : 0;
        st.thread = r.data;
        paintThread();
        if (quiet) { var sc = aside.querySelector('.ask-thread-scroll'); if (sc) sc.scrollTop = keep; }
        var q = r.data.question;
        // Keep the feed card in step with what we now know.
        updateRow(id, { answer_count: q.answer_count, metoo_count: q.metoo_count, i_metoo: q.i_metoo, i_follow: q.i_follow, status: q.status, new_answers: 0, is_pinned: q.is_pinned, is_locked: q.is_locked, is_hidden: q.is_hidden });
        if (q.i_follow) supabaseClient.rpc('ask_mark_seen', { p_question: id }).then(function () { paintFollowDot(); if (opts.onSeen) opts.onSeen(); });
      });
    }

    function answerHtml(a, q, me) {
      var anon = a.author_role === 'asker' && !a.author_name;
      var who = anon ? 'Anonymous student' : (a.is_mine ? 'You' : a.author_name);
      var tools = [];
      if (!a.is_mine && a.author_role !== 'asker' && !a.is_hidden) tools.push('<button type="button" class="ask-act' + (a.i_helpful ? ' is-on' : '') + '" data-ask-helpful="' + esc(a.id) + '" aria-pressed="' + a.i_helpful + '">' + svg(I.thumb) + '<span>Helpful' + (a.helpful_count ? ' · ' + a.helpful_count : '') + '</span></button>');
      else if (a.helpful_count) tools.push('<span class="ask-act ask-act--static">' + svg(I.thumb) + '<span>' + a.helpful_count + ' found this helpful</span></span>');
      if ((q.is_mine || me.is_admin) && a.author_role !== 'asker' && !a.is_hidden) tools.push('<button type="button" class="ask-act' + (a.is_accepted ? ' is-on is-accept' : '') + '" data-ask-accept="' + esc(a.id) + '">' + svg(I.check) + '<span>' + (a.is_accepted ? 'Solved it' : 'This solved it') + '</span></button>');
      if (me.can_verify && a.author_role !== 'asker' && (!a.is_mine || me.is_admin)) tools.push('<button type="button" class="ask-act' + (a.is_verified ? ' is-on is-verify' : '') + '" data-ask-verify="' + esc(a.id) + '">' + svg(I.shield) + '<span>' + (a.is_verified ? 'Verified' : 'Verify') + '</span></button>');
      var menu = [];
      if (a.is_mine) { menu.push(['edit-a', a.id, 'Edit']); menu.push(['delete-a', a.id, 'Delete']); }
      if (me.is_admin && !a.is_mine) { menu.push([a.is_hidden ? 'unhide-a' : 'hide-a', a.id, a.is_hidden ? 'Show again' : 'Hide']); menu.push(['delete-a', a.id, 'Delete']); }
      if (!a.is_mine) menu.push(['report-a', a.id, 'Report']);
      return '<article class="ask-a' + (a.is_accepted ? ' is-accepted' : '') + (a.is_verified ? ' is-verified' : '') + (a.is_hidden ? ' is-hidden' : '') + (a.author_role === 'asker' ? ' is-asker' : '') + '" data-ask-aid="' + esc(a.id) + '">' +
        avatar(a.author_name || who, anon, a.author_role) +
        '<div class="ask-a-main">' +
          '<header class="ask-a-head"><strong>' + esc(who) + '</strong>' + roleBadge(a.author_role) + (a.author_detail && !anon ? '<span class="ask-a-detail">' + esc(a.author_detail) + '</span>' : '') +
            '<time datetime="' + esc(a.created_at) + '" title="' + esc(fullDate(a.created_at)) + '">' + esc(ago(a.created_at)) + '</time>' + (a.edited_at ? '<span class="ask-edited">edited</span>' : '') +
            menuHtml(menu) + '</header>' +
          (a.is_accepted || a.is_verified ? '<div class="ask-a-marks">' + (a.is_accepted ? '<span class="ask-accepted">' + svg(I.check) + 'Marked as the answer by the asker</span>' : '') + (a.is_verified ? '<span class="ask-verified" title="' + esc(a.verified_by_name ? 'Verified by ' + a.verified_by_name : 'Verified') + '">' + svg(I.shield) + 'Verified' + (a.verified_by_name ? ' by ' + esc(a.verified_by_name) : '') + '</span>' : '') + '</div>' : '') +
          (a.is_hidden ? '<p class="ask-hidden-note">' + svg(I.eyeoff) + 'Hidden by the committee. Only you' + (me.is_admin ? ' and the committee' : '') + ' can see this.</p>' : '') +
          '<div class="ask-a-body" data-ask-body>' + rich(a.body) + '</div>' +
          (a.reference_url ? '<a class="ask-ref" href="' + esc(a.reference_url) + '" target="_blank" rel="noopener nofollow">' + svg(I.link) + '<span>Source: ' + esc(hostOf(a.reference_url)) + '</span></a>' : '') +
          (tools.length ? '<footer class="ask-actions">' + tools.join('') + '</footer>' : '') +
        '</div>' +
      '</article>';
    }
    function menuHtml(items) {
      if (!items.length) return '';
      return '<span class="ask-menu"><button type="button" class="ask-menu-btn" data-ask-menu aria-haspopup="true" aria-expanded="false" aria-label="More">' + svg(I.more) + '</button>' +
        '<span class="ask-menu-list" role="menu" hidden>' + items.map(function (it) { return '<button type="button" role="menuitem" data-ask-do="' + it[0] + '" data-ask-target="' + esc(it[1]) + '"' + (/delete|hide|report/.test(it[0]) ? ' class="is-danger"' : '') + '>' + esc(it[2]) + '</button>'; }).join('') + '</span></span>';
    }

    function paintThread() {
      var t = st.thread, q = t.question, me = t.me, answers = t.answers || [];
      var anon = q.is_anonymous && !q.author_name;
      var who = anon ? 'Anonymous student' : (q.is_mine ? 'You' : q.author_name);
      var qmenu = [];
      if (q.is_mine) { qmenu.push(['edit-q', q.id, 'Edit question']); qmenu.push(['delete-q', q.id, 'Delete question']); }
      if (me.is_admin) {
        qmenu.push([q.is_pinned ? 'unpin' : 'pin', q.id, q.is_pinned ? 'Unpin' : 'Pin to top']);
        qmenu.push([q.is_locked ? 'unlock' : 'lock', q.id, q.is_locked ? 'Reopen for answers' : 'Close to new answers']);
        qmenu.push([q.is_hidden ? 'unhide-q' : 'hide-q', q.id, q.is_hidden ? 'Show again' : 'Hide question']);
        if (!q.is_mine) qmenu.push(['delete-q', q.id, 'Delete question']);
      }
      if (!q.is_mine) qmenu.push(['report-q', q.id, 'Report']);
      var experts = answers.filter(function (a) { return a.author_role !== 'asker'; }).length;

      var replyBox = '';
      if (q.is_locked && !me.is_admin) replyBox = '<p class="ask-note">' + svg(I.lock) + '<span>This question is closed to new answers.</span></p>';
      else if (me.can_reply) {
        var asAsker = !me.answer_role;
        replyBox = '<form class="ask-reply" data-ask-reply>' +
          '<label for="ask-reply-' + esc(q.id) + '">' + (asAsker ? 'Add a follow-up or say thanks' : 'Your answer <span>as ' + esc((ROLE[me.answer_role] || {}).label || '') + '</span>') + '</label>' +
          '<textarea id="ask-reply-' + esc(q.id) + '" name="body" rows="2" maxlength="' + MAX_A + '" placeholder="' + (asAsker ? 'Add more detail, or tell them it helped' : 'Explain it the way you\'d explain it to a student on placement. Cite a source if you can.') + '"></textarea>' +
          (asAsker ? '' : '<input type="text" inputmode="url" autocomplete="url" name="ref" placeholder="Source link (optional): BNF, NICE CKS, a paper..." maxlength="500">') +
          '<div class="ask-reply-foot"><small data-ask-reply-count></small><button type="submit" class="btn btn-primary" disabled>' + (asAsker ? 'Post' : 'Post answer') + '</button></div>' +
        '</form>';
      } else {
        replyBox = '<p class="ask-note">' + svg(I.info) + '<span>Pharmacists, the committee and course leads answer here. ' + (q.i_metoo ? 'You\'ve said you want this answered too.' : 'Tap <strong>Me too</strong> to show you want it answered.') + '</span></p>';
      }

      aside.innerHTML = '<div class="ask-thread">' +
        '<div class="ask-thread-bar"><button type="button" class="ask-back" data-ask-close>' + svg(I.back) + '<span>All questions</span></button>' +
          '<span class="ask-thread-title">' + statusPill(q.status) + '</span>' +
          '<button type="button" class="ask-act ask-act--icon" data-ask-share="' + esc(q.id) + '" aria-label="Copy link">' + svg(I.share) + '</button></div>' +
        '<div class="ask-thread-scroll">' +
          '<article class="ask-big' + (q.is_hidden ? ' is-hidden' : '') + '">' +
            '<header class="ask-a-head">' + avatar(q.author_name || who, anon) + '<span class="ask-big-who"><strong>' + esc(who) + '</strong>' + (q.author_detail && !anon ? '<span>' + esc(q.author_detail) + '</span>' : '') + (q.is_anonymous && !anon ? '<span class="ask-tag">' + svg(I.mask) + (q.is_mine ? 'Posted anonymously' : 'Anonymous to students') + '</span>' : '') + '</span>' + menuHtml(qmenu) + '</header>' +
            '<div class="ask-q-tags">' + (q.is_pinned ? '<span class="ask-tag ask-tag--pin">' + svg(I.pin) + 'Pinned</span>' : '') + (q.topic ? '<span class="ask-tag">' + esc(q.topic) + '</span>' : '') + (q.is_locked ? '<span class="ask-tag">' + svg(I.lock) + 'Closed</span>' : '') + '</div>' +
            (q.is_hidden ? '<p class="ask-hidden-note">' + svg(I.eyeoff) + 'Hidden by the committee' + (q.hidden_reason ? ': ' + esc(q.hidden_reason) : '') + '. Only you' + (me.is_admin ? ' and the committee' : '') + ' can see it.</p>' : '') +
            '<div class="ask-big-body" data-ask-body>' + rich(q.body) + '</div>' +
            '<p class="ask-big-time"><time datetime="' + esc(q.created_at) + '">' + esc(fullDate(q.created_at)) + '</time>' + (q.edited_at ? ' · edited' : '') + '</p>' +
            '<footer class="ask-actions ask-actions--big">' +
              (q.is_mine ? '<span class="ask-act ask-act--static">' + svg(I.hand) + '<span>' + (q.metoo_count ? plural(q.metoo_count, 'person wants', 'people want') + ' this answered too' : 'No &ldquo;me too&rdquo;s yet') + '</span></span>'
                : '<button type="button" class="ask-act ask-act--metoo' + (q.i_metoo ? ' is-on' : '') + '" data-ask-metoo="' + esc(q.id) + '" aria-pressed="' + q.i_metoo + '">' + svg(I.hand) + '<span>Me too' + (q.metoo_count ? ' · ' + q.metoo_count : '') + '</span></button>') +
              '<button type="button" class="ask-act' + (q.i_follow ? ' is-on' : '') + '" data-ask-follow="' + esc(q.id) + '" aria-pressed="' + q.i_follow + '">' + svg(I.bell) + '<span>' + (q.i_follow ? 'Following' : 'Follow') + '</span></button>' +
            '</footer>' +
          '</article>' +
          (q.is_mine && experts && !q.accepted_answer_id ? '<p class="ask-tip">' + svg(I.spark) + '<span>Did an answer solve it? Tap <strong>This solved it</strong> so others can find it fast.</span></p>' : '') +
          '<h4 class="ask-answers-head">' + (experts ? plural(experts, 'answer') : 'No answers yet') + (answers.length > experts ? ' <small>+ ' + plural(answers.length - experts, 'follow-up') + '</small>' : '') + '</h4>' +
          (answers.length ? answers.map(function (a) { return answerHtml(a, q, me); }).join('') : '<p class="ask-note ask-note--wait">' + svg(I.bell) + '<span>Waiting for a pharmacist. ' + (q.is_mine ? 'You\'re following it, so you\'ll see a badge when someone answers.' : 'Tap Me too or Follow to hear when it\'s answered.') + '</span></p>') +
        '</div>' +
        replyBox +
      '</div>';

      var reply = aside.querySelector('[data-ask-reply]');
      if (reply) {
        var draftK = 'lacms-ask-reply-' + q.id;
        try { var d = localStorage.getItem(draftK); if (d) reply.body.value = d; } catch (e) { /* ignore */ }
        var btn = reply.querySelector('button[type="submit"]');
        var count = reply.querySelector('[data-ask-reply-count]');
        var sync = function () {
          btn.disabled = reply.body.value.trim().length < 2;
          reply.classList.toggle('has-text', reply.body.value.trim().length > 0);
          var left = MAX_A - reply.body.value.length;
          count.textContent = left < 300 ? left + ' left' : '';
          try { if (reply.body.value.trim()) localStorage.setItem(draftK, reply.body.value); else localStorage.removeItem(draftK); } catch (e) { /* ignore */ }
        };
        sync();
        reply.body.addEventListener('input', sync);
        reply.body.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !btn.disabled) { e.preventDefault(); reply.requestSubmit ? reply.requestSubmit() : btn.click(); } });
        reply.addEventListener('submit', function (e) {
          e.preventDefault();
          btn.disabled = true;
          supabaseClient.rpc('ask_post_answer', { p_question: q.id, p_body: reply.body.value.trim(), p_reference_url: reply.ref ? (reply.ref.value.trim() || null) : null }).then(function (r) {
            if (r.error) { btn.disabled = false; toast(friendly(r.error), 'error'); return; }
            try { localStorage.removeItem(draftK); } catch (e2) { /* ignore */ }
            toast(me.answer_role ? 'Answer posted. Thank you!' : 'Posted');
            loadThread(q.id, false).then(function () { var sc = aside.querySelector('.ask-thread-scroll'); if (sc) sc.scrollTop = sc.scrollHeight; });
            loadStats();
          });
        });
      }
    }

    // ---- Small dialogs (report, edit, confirm) -----------------------------------------------------------------------
    function dialog(html, onSubmit) {
      var wrap = document.createElement('div');
      wrap.className = 'ask-dialog';
      wrap.innerHTML = '<form class="ask-dialog-card" role="dialog" aria-modal="true">' + html + '</form>';
      document.body.appendChild(wrap);
      var form = wrap.querySelector('form');
      var first = form.querySelector('textarea, input, select, button');
      if (first) first.focus();
      function close() { wrap.remove(); document.removeEventListener('keydown', onKey); }
      function onKey(e) { if (e.key === 'Escape') close(); }
      document.addEventListener('keydown', onKey);
      wrap.addEventListener('click', function (e) { if (e.target === wrap || e.target.closest('[data-ask-dialog-cancel]')) close(); });
      form.addEventListener('submit', function (e) { e.preventDefault(); onSubmit(form, close); });
      return close;
    }
    function confirmBox(text, yes, fn) {
      dialog('<p>' + text + '</p><div class="ask-dialog-row"><button type="button" class="btn btn-outline" data-ask-dialog-cancel>Cancel</button><button type="submit" class="btn btn-primary">' + esc(yes) + '</button></div>', function (f, close) { close(); fn(); });
    }
    function report(kind, id) {
      dialog('<h4>Report this ' + kind + '</h4><p class="ask-muted">The committee will take a look. The person won\'t be told who reported it.</p>' +
        '<div class="ask-reasons">' + ['Medically unsafe or wrong', 'Shares patient or personal details', 'Rude or unkind', 'Spam or off-topic'].map(function (r, i) { return '<label><input type="radio" name="reason" value="' + esc(r) + '"' + (i === 0 ? ' checked' : '') + '> ' + esc(r) + '</label>'; }).join('') + '</div>' +
        '<label>Anything else? <small>(optional)</small><textarea name="more" rows="2" maxlength="300"></textarea></label>' +
        '<div class="ask-dialog-row"><button type="button" class="btn btn-outline" data-ask-dialog-cancel>Cancel</button><button type="submit" class="btn btn-primary">Send report</button></div>',
      function (f, close) {
        var reason = f.reason.value + (f.more.value.trim() ? ': ' + f.more.value.trim() : '');
        supabaseClient.rpc('ask_report', { p_kind: kind, p_id: id, p_reason: reason }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          close(); toast('Thanks. The committee will review it.');
        });
      });
    }
    function editQuestion(q) {
      dialog('<h4>Edit your question</h4><textarea name="body" rows="5" maxlength="' + MAX_Q + '">' + esc(q.body) + '</textarea>' +
        (topics.length ? '<label>Topic<select name="topic">' + topics.map(function (t) { return '<option' + (t === q.topic ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select></label>' : '') +
        '<div class="ask-dialog-row"><button type="button" class="btn btn-outline" data-ask-dialog-cancel>Cancel</button><button type="submit" class="btn btn-primary">Save</button></div>',
      function (f, close) {
        supabaseClient.rpc('ask_edit_question', { p_question: q.id, p_body: f.body.value, p_topic: f.topic ? f.topic.value : null }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          close(); toast('Saved'); loadThread(q.id, true); refreshRow(q.id);
        });
      });
    }
    function editAnswer(a) {
      dialog('<h4>Edit your answer</h4><textarea name="body" rows="6" maxlength="' + MAX_A + '">' + esc(a.body) + '</textarea>' +
        (a.author_role !== 'asker' ? '<input type="text" inputmode="url" autocomplete="url" name="ref" placeholder="Source link (optional)" value="' + esc(a.reference_url || '') + '">' : '') +
        (a.is_verified ? '<p class="ask-muted">Editing removes the Verified mark until it\'s checked again.</p>' : '') +
        '<div class="ask-dialog-row"><button type="button" class="btn btn-outline" data-ask-dialog-cancel>Cancel</button><button type="submit" class="btn btn-primary">Save</button></div>',
      function (f, close) {
        supabaseClient.rpc('ask_edit_answer', { p_answer: a.id, p_body: f.body.value, p_reference_url: f.ref ? f.ref.value : null }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          close(); toast('Saved'); loadThread(st.threadId, true);
        });
      });
    }
    function refreshRow(id) {
      // Re-read one question for its card (cheap: the feed function with a search is overkill, so reload the page of rows).
      loadFeed(true);
      if (id) { /* the thread reload keeps the open card highlighted */ }
    }

    function doAction(kind, id) {
      var t = st.thread;
      var q = t && t.question;
      var a = t && (t.answers || []).filter(function (x) { return x.id === id; })[0];
      var moderate = function (k, action, reason) {
        return supabaseClient.rpc('ask_moderate', { p_kind: k, p_id: id, p_action: action, p_reason: reason || null }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          toast('Done'); loadThread(st.threadId, true); loadFeed(true); loadStats();
        });
      };
      switch (kind) {
        case 'edit-q': if (q) editQuestion(q); break;
        case 'edit-a': if (a) editAnswer(a); break;
        case 'delete-q':
          confirmBox('Delete this question and all its answers? This can\'t be undone.', 'Delete', function () {
            supabaseClient.rpc('ask_delete_question', { p_question: id }).then(function (r) {
              if (r.error) { toast(friendly(r.error), 'error'); return; }
              toast('Deleted'); closeThread(true); loadFeed(true); loadStats();
            });
          });
          break;
        case 'delete-a':
          confirmBox('Delete this answer? This can\'t be undone.', 'Delete', function () {
            supabaseClient.rpc('ask_delete_answer', { p_answer: id }).then(function (r) {
              if (r.error) { toast(friendly(r.error), 'error'); return; }
              toast('Deleted'); loadThread(st.threadId, true); loadStats();
            });
          });
          break;
        case 'pin': case 'unpin': case 'lock': case 'unlock': moderate('question', kind); break;
        case 'hide-q':
          dialog('<h4>Hide this question?</h4><p class="ask-muted">It disappears for everyone except the person who asked it and the committee. You can show it again later.</p><label>Reason shown to the asker <small>(optional)</small><input type="text" name="reason" maxlength="140" placeholder="e.g. Contains patient details"></label><div class="ask-dialog-row"><button type="button" class="btn btn-outline" data-ask-dialog-cancel>Cancel</button><button type="submit" class="btn btn-primary">Hide</button></div>',
            function (f, close) { close(); moderate('question', 'hide', f.reason.value.trim()); });
          break;
        case 'unhide-q': moderate('question', 'unhide'); break;
        case 'hide-a': moderate('answer', 'hide'); break;
        case 'unhide-a': moderate('answer', 'unhide'); break;
        case 'report-q': report('question', id); break;
        case 'report-a': report('answer', id); break;
      }
    }

    // ---- Events ------------------------------------------------------------------------------------------------------
    function closeMenus(except) {
      panel.querySelectorAll('.ask-menu-list').forEach(function (m) { if (m !== except) { m.hidden = true; var b = m.previousSibling; if (b) b.setAttribute('aria-expanded', 'false'); } });
    }
    function copyLink(id) {
      var url = location.origin + location.pathname + '#course/' + slug + '/ask/' + id;
      var done = function () { toast('Link copied'); };
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) { navigator.share({ title: title, url: url }).catch(function () {}); return; }
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, function () { toast(url); });
      else toast(url);
    }

    panel.addEventListener('click', function (e) {
      var el;
      if ((el = e.target.closest('[data-ask-menu]'))) {
        var list = el.nextSibling;
        var willOpen = list.hidden;
        closeMenus(list);
        list.hidden = !willOpen;
        el.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        if (willOpen) { var f = list.querySelector('button'); if (f) f.focus(); }
        return;
      }
      if (!e.target.closest('.ask-menu')) closeMenus(null);
      if ((el = e.target.closest('[data-ask-do]'))) { closeMenus(null); doAction(el.getAttribute('data-ask-do'), el.getAttribute('data-ask-target')); return; }
      if ((el = e.target.closest('[data-ask-filter]'))) { setFilter(el.getAttribute('data-ask-filter')); if (st.filter !== 'unanswered' && st.sort === 'oldest') { st.sort = 'latest'; panel.querySelector('[data-ask-sort]').value = 'latest'; } loadFeed(true); return; }
      if ((el = e.target.closest('[data-ask-queue]'))) { setFilter('unanswered'); st.sort = 'oldest'; panel.querySelector('[data-ask-sort]').value = 'oldest'; loadFeed(true); return; }
      if ((el = e.target.closest('[data-ask-expand]'))) { setExpanded(true, true); compose.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
      if ((el = e.target.closest('[data-ask-close]'))) { closeThread(true); return; }
      if ((el = e.target.closest('[data-ask-newpill]'))) { var mainEl = panel.querySelector('.ask-main'); if (mainEl.scrollHeight > mainEl.clientHeight) mainEl.scrollTop = 0; else feedWrap.scrollIntoView({ block: 'start' }); loadFeed(true); return; }
      if ((el = e.target.closest('[data-ask-more]'))) { if (!st.loading) loadFeed(false); return; }
      if ((el = e.target.closest('[data-ask-share]'))) { copyLink(el.getAttribute('data-ask-share')); return; }
      if ((el = e.target.closest('[data-ask-dismiss]'))) {
        var parts = el.getAttribute('data-ask-dismiss').split(':');
        supabaseClient.rpc('ask_admin_dismiss_reports', { p_kind: parts[0], p_id: parts[1] }).then(function (r) { if (r.error) toast(friendly(r.error), 'error'); else { toast('Dismissed'); loadStats(); } });
        return;
      }
      if ((el = e.target.closest('[data-ask-metoo]'))) {
        var mid = el.getAttribute('data-ask-metoo');
        el.disabled = true;
        supabaseClient.rpc('ask_toggle_metoo', { p_question: mid }).then(function (r) {
          el.disabled = false;
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          var row = st.rows.filter(function (x) { return x.id === mid; })[0];
          var cnt = (row ? row.metoo_count : (st.thread ? st.thread.question.metoo_count : 0)) + (r.data ? 1 : -1);
          updateRow(mid, { i_metoo: !!r.data, metoo_count: Math.max(0, cnt), i_follow: r.data ? true : (row ? row.i_follow : false) });
          if (r.data) toast('Got it. You\'ll see a badge when it\'s answered.');
          if (st.threadId === mid) loadThread(mid, true);
        });
        return;
      }
      if ((el = e.target.closest('[data-ask-follow]'))) {
        var fid = el.getAttribute('data-ask-follow');
        supabaseClient.rpc('ask_toggle_follow', { p_question: fid }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          updateRow(fid, { i_follow: !!r.data });
          toast(r.data ? 'Following. You\'ll see a badge when there\'s a new answer.' : 'Unfollowed');
          if (st.threadId === fid) loadThread(fid, true);
          if (st.filter === 'following') loadFeed(true);
        });
        return;
      }
      if ((el = e.target.closest('[data-ask-helpful]'))) {
        supabaseClient.rpc('ask_toggle_helpful', { p_answer: el.getAttribute('data-ask-helpful') }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          loadThread(st.threadId, true);
        });
        return;
      }
      if ((el = e.target.closest('[data-ask-accept]'))) {
        supabaseClient.rpc('ask_accept_answer', { p_question: st.threadId, p_answer: el.getAttribute('data-ask-accept') }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          toast(r.data ? 'Marked as solved. Thanks for closing the loop!' : 'Unmarked');
          loadThread(st.threadId, true); loadStats();
        });
        return;
      }
      if ((el = e.target.closest('[data-ask-verify]'))) {
        supabaseClient.rpc('ask_verify_answer', { p_answer: el.getAttribute('data-ask-verify') }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          toast(r.data ? 'Marked as verified' : 'Verification removed');
          loadThread(st.threadId, true);
        });
        return;
      }
      if ((el = e.target.closest('[data-ask-open]'))) { e.preventDefault(); open(el.getAttribute('data-ask-open')); return; }
      // Tap anywhere on a question card (but not on its links/buttons) to open it.
      if ((el = e.target.closest('.ask-q[data-ask-id]')) && !e.target.closest('a, button')) {
        if (window.getSelection && String(window.getSelection()).length) return;
        open(el.getAttribute('data-ask-id'));
      }
    });
    panel.addEventListener('keydown', function (e) {
      var card = e.target.closest && e.target.closest('.ask-q[data-ask-id]');
      if (card && e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(card.getAttribute('data-ask-id')); }
      if (e.key === 'Escape') closeMenus(null);
    });
    var qTimer = null;
    panel.querySelector('[data-ask-q]').addEventListener('input', function (e) {
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { st.q = e.target.value.trim(); loadFeed(true); }, 300);
    });
    var topicSel = panel.querySelector('[data-ask-topic]');
    if (topicSel) topicSel.addEventListener('change', function () { st.topic = topicSel.value; loadFeed(true); });
    panel.querySelector('[data-ask-sort]').addEventListener('change', function (e) { st.sort = e.target.value; loadFeed(true); });

    // ---- Start -------------------------------------------------------------------------------------------------------
    loadFeed(true);
    loadStats();
    function go(sub) {
      opts.sub = sub;
      if (sub === 'new') { if (st.threadId) closeThread(false); setExpanded(true, true); return; }
      if (sub) { if (sub !== st.threadId) showThread(sub); return; }
      if (st.threadId) closeThread(false);
    }
    go(opts.sub);
    if (!opts.sub) paintInfo();

    return {
      go: go,
      destroy: function () {
        st.destroyed = true;
        document.body.classList.remove('ask-sheet-open');
        clearInterval(pollTimer);
        document.removeEventListener('visibilitychange', onVisible);
      }
    };
  }

  window.LacmsAsk = { mount: mount };
})();
