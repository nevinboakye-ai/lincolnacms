// Members Hub course spaces (migration 136).
//
// The hub opens on a grid of courses (Medicine, MPharm & PharmSci, ...). Tapping one opens that course's space in the
// same screen: Overview, Resources, People (course leads and reps), and any features the course has (Sankofa for
// Medicine, Ask the Pharma for Pharmacy). Every member can look around every course. The committee manages course
// leads/reps and the course text from the course page itself.
//
// Routes live in the URL hash so the back button works and links can be shared:
//   #course/<slug>                 a course's Overview
//   #course/<slug>/<tab>           resources | people | sankofa | ask
//   #course/<slug>/ask/<id|new>    one Ask the Pharma question, or the ask box open
//   #course/<slug>/ask/<section>   an Ask the Pharma portal page: questions | library | experts | live | desk | study
//
// If migration 136 hasn't been run the grid still shows (built-in list, no numbers or people) so nothing breaks.
(function () {
  'use strict';

  if (typeof supabaseIsConfigured === 'undefined' || !supabaseIsConfigured || typeof supabaseClient === 'undefined' || !supabaseClient) return;
  var root = document.getElementById('course-hub');
  if (!root) return;

  // ---- Static bits ---------------------------------------------------------------------------------------------------
  var ICONS = {
    medicine: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/><path d="M6.5 12.5h3l1.5-3 2.5 5 1.5-2h2.5"/>',
    pharmacy: '<path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/>',
    dental: '<path d="M7 3c-2 0-4 1.5-4 4.5 0 4 2 5.5 2.5 9.5.2 1.5.8 4 2 4 1.5 0 1.5-4 4.5-4s3 4 4.5 4c1.2 0 1.8-2.5 2-4 .5-4 2.5-5.5 2.5-9.5C21 4.5 19 3 17 3c-2 0-3 1-5 1S9 3 7 3z"/>',
    radiography: '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>',
    nursing: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',
    midwifery: '<path d="M9 12h.01"/><path d="M15 12h.01"/><path d="M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5"/><path d="M19 6.3a9 9 0 0 1 1.8 3.9 2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1"/>',
    biomed: '<path d="M10 2v7.31"/><path d="M14 9.3V1.99"/><path d="M8.5 2h7"/><path d="M14 9.3a6.5 6.5 0 1 1-4 0"/><path d="M5.52 16h12.96"/>',
    ot: '<path d="M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2"/><path d="M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v2"/><path d="M10 10.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
    psychology: '<path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 1.98-3A2.5 2.5 0 0 1 9.5 2Z"/><path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-1.98-3A2.5 2.5 0 0 0 14.5 2Z"/>',
    other: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8"/><path d="M8 12h8"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>'
  };
  var UI = {
    back: '<polyline points="15 18 9 12 15 6"/>',
    arrow: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    search: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    reach: '<path d="M20 12a8 8 0 1 1-2.3-5.7"/><polyline points="20 4 20 9 15 9"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    sankofa: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="8" r="2"/><circle cx="8" cy="15" r="2"/><circle cx="16" cy="15" r="2"/>',
    ask: '<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.2A8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z"/><path d="M9.5 9a2.5 2.5 0 0 1 4.9.8c0 1.7-2.4 2.2-2.4 3.7"/><line x1="12" y1="16.5" x2="12" y2="16.6"/>',
    star: '<path d="M12 2 9 8l-6.5 1 4.7 4.6L6 20l6-3.2L18 20l-1.2-6.4L21.5 9 15 8Z"/>',
    linkedin: '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/>'
  };
  var TYPES = {
    notes: 'Notes', past_paper: 'Past paper', slides: 'Slides', video: 'Video', website: 'Website / tool',
    textbook: 'Textbook', flashcards: 'Flashcards', tool: 'App / software', other: 'Other'
  };
  // Used until migration 136 has been run (no numbers, no people, no Ask).
  var FALLBACK = [
    { slug: 'medicine', name: 'BMBS Medicine', short_name: 'Medicine', accent: 'gold', icon: 'medicine', member_courses: ['Medicine'], resource_courses: ['Medicine'], features: ['sankofa', 'interviews'], section: 'main', tagline: 'BMBS at Lincoln: Sankofa Circles, interview mentoring, resources and your course team.' },
    { slug: 'pharmacy', name: 'MPharm & BSc PharmSci', short_name: 'Pharmacy', accent: 'green', icon: 'pharmacy', member_courses: ['Pharmacy', 'MPharm', 'Pharmaceutical Science'], resource_courses: ['Pharmacy'], features: ['ask'], ask_title: 'Ask the Pharma', section: 'main', tagline: 'Pharmacy and Pharmaceutical Science: ask a pharmacist, share resources, meet your reps.' },
    { slug: 'biomedical-science', name: 'BSc Biomed Stream', short_name: 'Biomed', accent: 'red', icon: 'biomed', member_courses: ['Biomedical Science'], resource_courses: ['Biomedical Science'], features: [], section: 'main', tagline: 'Lab skills, modules and next steps for the Biomed Stream.' },
    { slug: 'nursing', name: 'BSc Nursing & Midwifery', short_name: 'Nursing & Midwifery', accent: 'blue', icon: 'nursing', member_courses: ['Nursing', 'Midwifery'], resource_courses: ['Nursing', 'Midwifery'], features: [], section: 'main', tagline: 'Placements, revision and support from nurses and midwives who have been there.' },
    { slug: 'psychology', name: 'BSc Psychology', short_name: 'Psychology', accent: 'purple', icon: 'psychology', member_courses: ['Psychology'], resource_courses: ['Psychology'], features: [], section: 'main', tagline: 'Modules, research skills and your psychology community.' },
    { slug: 'radiography', name: 'BSc Diagnostic Radiography', short_name: 'Radiography', accent: 'gold', icon: 'radiography', member_courses: ['Diagnostic Radiography'], resource_courses: ['Diagnostic Radiography'], features: [], section: 'main', tagline: 'Imaging, placements and resources for radiographers.' },
    { slug: 'other-healthcare', name: 'Other healthcare courses', short_name: 'Other courses', accent: 'blue', icon: 'other', member_courses: ['Occupational Therapy', 'Other'], resource_courses: ['Occupational Therapy'], features: [], section: 'other', tagline: 'Occupational Therapy and every other healthcare course.' }
  ];

  // ---- State ---------------------------------------------------------------------------------------------------------
  var S = {
    userId: null, me: null, isAdmin: false, migrationMissing: false,
    courses: [], overview: {}, people: [], resources: [], resourcesError: null,
    loaded: false, slug: null, tab: 'overview', sub: null, askHandle: null,
    resFilter: { q: '', year: '' }, homeResQ: '', sideTab: 'resources'
  };

  // ---- Helpers -------------------------------------------------------------------------------------------------------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function svg(paths, cls) { return '<svg class="icon ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>'; }
  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/);
    return ((parts[0] || '?').charAt(0) + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : '')).toUpperCase();
  }
  function ago(iso) {
    if (!iso) return '';
    var s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm';
    if (s < 86400) return Math.floor(s / 3600) + 'h';
    if (s < 86400 * 7) return Math.floor(s / 86400) + 'd';
    return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function course(slug) { return S.courses.filter(function (c) { return c.slug === slug; })[0] || null; }
  function has(c, f) { return !!(c && c.features && c.features.indexOf(f) !== -1); }
  function ov(slug) { return S.overview[slug] || {}; }
  function isMine(c) {
    if (ov(c.slug).is_mine != null) return !!ov(c.slug).is_mine;
    var mc = S.me && S.me.course ? S.me.course.toLowerCase().trim() : '';
    return !!mc && (c.member_courses || []).some(function (x) { return x.toLowerCase() === mc; });
  }
  function myCourse() { return S.courses.filter(isMine)[0] || null; }
  function avatar(name, photo, cls) {
    if (photo) return '<span class="ch-av ' + (cls || '') + '"><img src="' + esc(photo) + '" alt="" loading="lazy"></span>';
    return '<span class="ch-av ' + (cls || '') + '" aria-hidden="true">' + esc(initials(name)) + '</span>';
  }
  function resourcesFor(c) {
    var want = c.resource_courses || [];
    return S.resources.filter(function (r) { return (r.courses || []).some(function (x) { return want.indexOf(x) !== -1; }); });
  }
  function peopleFor(slug) { return S.people.filter(function (p) { return p.course_slug === slug; }); }
  function friendly(err) {
    var m = (err && err.message) || String(err || '');
    if (/JWT|session/i.test(m)) return 'Your session has expired. Please log in again.';
    return m || 'Something went wrong. Please try again.';
  }
  var toastTimer = null;
  function toast(msg, kind) {
    var t = document.getElementById('ch-toast');
    if (!t) { t = document.createElement('div'); t.id = 'ch-toast'; t.className = 'ch-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg;
    t.className = 'ch-toast is-on' + (kind === 'error' ? ' is-error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'ch-toast'; }, 3200);
  }
  window.lacmsCourseHub = window.lacmsCourseHub || {};
  window.lacmsCourseHub.toast = toast;

  // ---- Moving existing hub pieces into the new layout ----------------------------------------------------------------
  // The cards and feed keep their ids, so js/members.js, js/sankofa-hub.js and js/guidance.js still find them.
  var stash = document.createElement('div');
  stash.hidden = true;
  stash.id = 'ch-stash';
  document.body.appendChild(stash);
  var sankofaBox = document.createElement('div');
  sankofaBox.className = 'ch-sankofa-cards';
  ['sankofa-hub-card', 'sankofa-apply-card'].forEach(function (id) { var el = document.getElementById(id); if (el) sankofaBox.appendChild(el); });
  stash.appendChild(sankofaBox);
  function sankofaCardsVisible() {
    return Array.prototype.some.call(sankofaBox.children, function (el) { return el.style.display !== 'none'; });
  }

  // ---- Loading -------------------------------------------------------------------------------------------------------
  function selectResources(withHidden) {
    var cols = 'id, title, resource_type, courses, years, approved_at, uploader_name, kind' + (withHidden ? ', is_hidden' : '');
    return supabaseClient.from('resources').select(cols).eq('status', 'approved').order('approved_at', { ascending: false }).limit(400);
  }
  function load() {
    var uid = S.userId;
    return Promise.all([
      supabaseClient.from('hub_courses').select('*').order('sort_order'),
      supabaseClient.rpc('hub_course_overview'),
      supabaseClient.rpc('hub_get_course_people', { p_slug: null }),
      supabaseClient.from('members').select('id, full_name, course, year_of_study, member_type').eq('id', uid).maybeSingle(),
      supabaseClient.rpc('hub_course_admin'),
      selectResources(true).then(function (r) { return r.error ? selectResources(false) : r; })
    ]).then(function (res) {
      var courses = res[0], over = res[1], people = res[2], me = res[3], admin = res[4], resources = res[5];
      S.migrationMissing = !!courses.error;
      S.courses = courses.error ? FALLBACK.slice() : (courses.data || []);
      S.overview = {};
      (over.data || []).forEach(function (row) { S.overview[row.slug] = row; });
      S.people = people.error ? [] : (people.data || []);
      S.me = me.data || null;
      S.isAdmin = !admin.error && !!admin.data;
      S.resourcesError = resources.error ? resources.error.message : null;
      S.resources = (resources.data || []).filter(function (r) { return !r.is_hidden; });
      S.loaded = true;
    });
  }
  function refreshOverview() {
    return Promise.all([supabaseClient.rpc('hub_course_overview'), supabaseClient.rpc('hub_get_course_people', { p_slug: null })]).then(function (res) {
      if (!res[0].error) { S.overview = {}; (res[0].data || []).forEach(function (row) { S.overview[row.slug] = row; }); }
      if (!res[1].error) S.people = res[1].data || [];
    });
  }
  window.lacmsCourseHub.refreshCounts = function () { refreshOverview().then(function () { if (!S.slug) renderHome(); else paintCourseBadges(); }); };

  // ---- Home ----------------------------------------------------------------------------------------------------------
  var homeEl = root.querySelector('[data-ch-home]');
  var courseEl = root.querySelector('[data-ch-course]');
  var gridEl = root.querySelector('[data-ch-grid]');
  
  function orderedCourses() {
    var mine = S.courses.filter(isMine);
    return mine.concat(S.courses.filter(function (c) { return !isMine(c); }));
  }

  function tileHtml(c, i) {
    var o = ov(c.slug);
    var mine = isMine(c);
    var badges = '';
    if (mine) badges += '<span class="ch-pill ch-pill--mine">Your course</span>';
    if (has(c, 'ask')) {
      var newA = o.ask_new_answers || 0;
      badges += '<span class="ch-pill ch-pill--feature">' + svg(UI.ask) + esc(c.ask_title || 'Ask') + (newA ? ' <b class="ch-dot-count" title="New answers on questions you follow">' + newA + '</b>' : '') + '</span>';
    }
    if (has(c, 'sankofa')) badges += '<span class="ch-pill ch-pill--feature">' + svg(UI.sankofa) + 'Sankofa</span>';
    if (has(c, 'interviews')) badges += '<span class="ch-pill ch-pill--feature' + (interviewSeason() ? ' ch-pill--live' : '') + '">' + svg(UI.reach) + 'Interview mentoring</span>';
    var meta = [];
    if (o.member_count != null) meta.push(plural(o.member_count, 'member'));
    if (o.resource_count != null) meta.push(plural(o.resource_count, 'resource'));
    else if (!S.resourcesError) meta.push(plural(resourcesFor(c).length, 'resource'));
    if (has(c, 'ask') && o.ask_questions) meta.push(plural(o.ask_questions, 'question'));
    var ppl = peopleFor(c.slug).slice(0, 3);
    var stack = ppl.length ? '<span class="ch-stack" title="' + esc(ppl.map(function (p) { return p.name + (p.role === 'lead' ? ' (lead)' : ' (rep)'); }).join(', ')) + '">' +
      ppl.map(function (p) { return avatar(p.name, p.photo_url, 'ch-av--xs'); }).join('') + '</span>' : '';
    return '<a class="ch-tile ch-acc--' + esc(c.accent || 'gold') + (mine ? ' is-mine' : '') + (c.is_active === false ? ' is-off' : '') + '" href="#course/' + esc(c.slug) + '" role="listitem" style="--i:' + i + '">' +
      '<span class="ch-tile-top"><span class="ch-tile-icon">' + svg(ICONS[c.icon] || ICONS.book) + '</span>' +
        '<strong class="ch-tile-name">' + esc(c.name) + (c.is_active === false ? ' <small>(hidden)</small>' : '') + '</strong></span>' +
      '<span class="ch-tile-tag">' + esc(c.tagline || '') + '</span>' +
      (badges ? '<span class="ch-tile-badges">' + badges + '</span>' : '') +
      '<span class="ch-tile-foot"><span class="ch-tile-meta">' + esc(meta.join(' · ')) + '</span>' + stack + '</span>' +
      '</a>';
  }

  function isOther(c) { return c.section === 'other'; }
  function otherHtml(list) {
    if (!list.length) return '';
    return '<div class="ch-other" role="listitem"><span class="ch-other-label">Other healthcare courses</span>' + list.map(function (c) {
      var o = ov(c.slug);
      var meta = [];
      if (o.member_count != null) meta.push(plural(o.member_count, 'member'));
      if (o.resource_count != null) meta.push(plural(o.resource_count, 'resource'));
      return '<a class="ch-other-row ch-acc--' + esc(c.accent || 'blue') + (isMine(c) ? ' is-mine' : '') + '" href="#course/' + esc(c.slug) + '">' +
        '<span class="ch-tile-icon">' + svg(ICONS[c.icon] || ICONS.book) + '</span>' +
        '<span class="ch-other-text"><strong>' + esc(c.name) + (c.is_active === false ? ' <small>(hidden)</small>' : '') + '</strong><span>' + esc(c.tagline || '') + '</span></span>' +
        (isMine(c) ? '<span class="ch-pill ch-pill--mine">Your course</span>' : '') +
        '<span class="ch-tile-meta">' + esc(meta.join(' · ')) + '</span>' + svg(UI.arrow) + '</a>';
    }).join('') + '</div>';
  }

  function renderHome() {
    var all = orderedCourses();
    gridEl.innerHTML = all.filter(function (c) { return !isOther(c); }).map(tileHtml).join('') + otherHtml(all.filter(isOther));
    var note = root.querySelector('[data-ch-note]');
    if (note) {
      note.hidden = !(S.migrationMissing && S.isAdmin);
      note.innerHTML = 'Course numbers, leads and reps, and Ask the Pharma switch on once <code>db/migrations/136-course-spaces-and-ask-the-pharma.sql</code> has been run in Supabase.';
    }
    var mc = myCourse();
    var sub = root.querySelector('[data-ch-sub]');
    if (sub) sub.textContent = mc ? 'Your course is first. Open any course to see its resources, people and features: every member can look around every course.' : 'Open any course to see its resources, people and features. Every member can look around every course.';
  }

  function resRow(r, showCourses) {
    var icon = r.kind === 'link' ? UI.link : UI.file;
    var courses = showCourses ? (r.courses || []).slice(0, 2).map(function (c) { return '<span class="ch-chip">' + esc(c === 'General' ? 'All courses' : c) + '</span>'; }).join('') : '';
    var years = (r.years || []).length ? '<span class="ch-chip ch-chip--soft">' + esc(r.years.length > 2 ? r.years[0] + ' +' + (r.years.length - 1) : r.years.join(', ')) + '</span>' : '';
    var fresh = r.approved_at && (Date.now() - new Date(r.approved_at).getTime()) < 7 * 86400000;
    return '<li><a class="ch-res" href="member-resources.html#r=' + esc(r.id) + '">' +
      '<span class="ch-res-icon">' + svg(icon) + '</span>' +
      '<span class="ch-res-body"><span class="ch-res-title">' + esc(r.title) + (fresh ? ' <span class="ch-new">New</span>' : '') + '</span>' +
      '<span class="ch-res-meta">' + esc(TYPES[r.resource_type] || 'Resource') + (r.uploader_name ? ' · ' + esc(r.uploader_name) : '') + ' · ' + esc(ago(r.approved_at)) + '</span>' +
      '<span class="ch-res-chips">' + courses + years + '</span></span></a></li>';
  }

  // ---- Course view ---------------------------------------------------------------------------------------------------
  function tabsFor(c) {
    var t = [{ key: 'overview', label: 'Overview' }, { key: 'resources', label: 'Resources' }, { key: 'people', label: 'People' }];
    if (has(c, 'sankofa')) t.push({ key: 'sankofa', label: 'Sankofa', icon: UI.sankofa });
    if (has(c, 'interviews')) t.push({ key: 'interviews', label: 'Interview mentoring', icon: UI.reach, feature: true });
    if (has(c, 'ask')) t.push({ key: 'ask', label: c.ask_title || 'Ask', icon: UI.ask, feature: true });
    return t;
  }

  function renderCourse() {
    var c = course(S.slug);
    if (!c) { go(''); return; }
    var o = ov(c.slug);
    var mine = isMine(c);
    var tabs = tabsFor(c);
    if (!tabs.some(function (t) { return t.key === S.tab; })) S.tab = 'overview';
    var stats = [];
    if (o.member_count != null) stats.push('<span>' + svg(UI.users) + plural(o.member_count, 'member') + '</span>');
    stats.push('<span>' + svg(UI.file) + plural(o.resource_count != null ? o.resource_count : resourcesFor(c).length, 'resource') + '</span>');
    var leads = peopleFor(c.slug).length;
    if (leads) stats.push('<span>' + svg(UI.star) + plural(leads, 'lead & rep', 'leads & reps') + '</span>');
    var mc = myCourse();

    courseEl.className = 'ch-course ch-acc--' + (c.accent || 'gold') + (S.tab === 'overview' ? '' : ' is-compact') + (S.tab === 'ask' ? ' is-ask' : '');
    courseEl.innerHTML =
      '<header class="ch-course-head">' +
        '<div class="ch-course-bar">' +
          '<a class="ch-back" href="#">' + svg(UI.back) + '<span>All courses</span></a>' +
          '<nav class="ch-switch" aria-label="Switch course">' + orderedCourses().map(function (x) {
            return '<a href="#course/' + esc(x.slug) + (S.tab !== 'overview' && tabsFor(x).some(function (t) { return t.key === S.tab; }) ? '/' + S.tab : '') + '" class="ch-acc--' + esc(x.accent || 'gold') + (x.slug === c.slug ? ' is-on' : '') + '"' + (x.slug === c.slug ? ' aria-current="page"' : '') + '>' + svg(ICONS[x.icon] || ICONS.book) + '<span>' + esc(x.short_name || x.name) + '</span></a>';
          }).join('') + '</nav>' +
        '</div>' +
        '<div class="ch-course-title">' +
          '<span class="ch-course-icon">' + svg(ICONS[c.icon] || ICONS.book) + '</span>' +
          '<div class="ch-course-text"><p class="ch-course-eyebrow">' + (mine ? '<span class="ch-pill ch-pill--mine">Your course</span>' : '<span class="ch-pill">Visiting' + (mc ? ' from ' + esc(mc.short_name || mc.name) : '') + '</span>') + '</p>' +
            '<h2>' + esc(c.name) + '</h2><p class="ch-course-tag">' + esc(c.tagline || '') + '</p></div>' +
          '<div class="ch-course-stats">' + stats.join('') + '</div>' +
        '</div>' +
        '<div class="ch-tabs" role="tablist" aria-label="' + esc(c.name) + '">' + tabs.map(function (t) {
          var on = t.key === S.tab;
          var badge = t.key === 'ask' && o.ask_new_answers ? '<b class="ch-dot-count" data-ch-ask-badge>' + o.ask_new_answers + '</b>' : (t.key === 'ask' ? '<b class="ch-dot-count" data-ch-ask-badge hidden></b>' : '');
          return '<a role="tab" href="#course/' + esc(c.slug) + (t.key === 'overview' ? '' : '/' + t.key) + '" class="ch-tab' + (t.feature ? ' ch-tab--feature' : '') + (on ? ' is-on' : '') + '" aria-selected="' + on + '">' + (t.icon ? svg(t.icon) : '') + '<span>' + esc(t.label) + '</span>' + badge + '</a>';
        }).join('') + '</div>' +
      '</header>' +
      '<div class="ch-panel" role="tabpanel" data-ch-panel></div>';

    // Keep the current course chip in view in the switcher.
    var onTab = courseEl.querySelector('.ch-tab.is-on');
    if (onTab && onTab.scrollIntoView && onTab.offsetLeft + onTab.offsetWidth > onTab.parentNode.clientWidth) { try { onTab.parentNode.scrollLeft = onTab.offsetLeft - 12; } catch (e) { /* ignore */ } }
    var on = courseEl.querySelector('.ch-switch .is-on');
    if (on && on.scrollIntoView) { try { on.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* old browsers */ } }
    renderPanel(c);
  }

  function paintCourseBadges() {
    var c = course(S.slug);
    var b = courseEl.querySelector('[data-ch-ask-badge]');
    if (!c || !b) return;
    var n = ov(c.slug).ask_new_answers || 0;
    b.hidden = !n;
    b.textContent = n ? String(n) : '';
  }

  function unmountPanel() {
    if (S.askHandle && S.askHandle.destroy) S.askHandle.destroy();
    S.askHandle = null;
    stash.appendChild(sankofaBox);
  }

  function renderPanel(c) {
    // A fresh element each time, so listeners from the previous tab don't pile up.
    var old = courseEl.querySelector('[data-ch-panel]');
    unmountPanel();
    var panel = old.cloneNode(false);
    old.parentNode.replaceChild(panel, old);
    panel.className = 'ch-panel ch-panel--' + S.tab;
    if (S.tab === 'resources') return renderResources(panel, c);
    if (S.tab === 'people') return renderPeople(panel, c);
    if (S.tab === 'sankofa') return renderSankofa(panel, c);
    if (S.tab === 'ask') return renderAsk(panel, c);
    if (S.tab === 'interviews') return renderInterviews(panel, c);
    return renderOverview(panel, c);
  }

  // -- Overview --
  function renderOverview(panel, c) {
    var o = ov(c.slug);
    var res = resourcesFor(c).slice(0, 4);
    var ppl = peopleFor(c.slug);
    var mine = isMine(c);
    var about = '<section class="ch-card ch-card--about">' +
      '<div class="ch-card-head"><h3>About this space</h3>' + (S.isAdmin && !S.migrationMissing ? '<button type="button" class="ch-link-btn" data-ch-edit-course>' + svg(UI.edit) + 'Edit</button>' : '') + '</div>' +
      '<p>' + esc(c.description || c.tagline || '') + '</p>' +
      (!mine ? '<p class="ch-muted">Not your course? Look around anyway: resources, people and questions here are open to every LACMS member.</p>' : '') +
      '<div class="ch-mini-stats">' +
        (o.member_count != null ? '<div><b>' + o.member_count + '</b><span>members</span></div>' : '') +
        '<div><b>' + (o.resource_count != null ? o.resource_count : resourcesFor(c).length) + '</b><span>resources</span></div>' +
        (has(c, 'ask') ? '<div><b>' + (o.ask_questions || 0) + '</b><span>questions</span></div>' : '') +
        '<div><b>' + ppl.length + '</b><span>leads &amp; reps</span></div>' +
      '</div>' +
      '<form class="ch-edit" data-ch-edit-form hidden>' +
        '<label>Tagline<input type="text" name="tagline" maxlength="140" value="' + esc(c.tagline || '') + '"></label>' +
        '<label>About this space<textarea name="description" maxlength="1200" rows="4">' + esc(c.description || '') + '</textarea></label>' +
        '<label class="ch-check"><input type="checkbox" name="active"' + (c.is_active === false ? '' : ' checked') + '> Show this course in the Members Hub</label>' +
        '<div class="ch-row"><button type="submit" class="btn btn-primary">Save</button><button type="button" class="btn btn-outline" data-ch-edit-cancel>Cancel</button></div>' +
      '</form>' +
    '</section>';

    var team = '<section class="ch-card"><div class="ch-card-head"><h3>Course team</h3><a class="ch-link-btn" href="#course/' + esc(c.slug) + '/people">See all' + svg(UI.arrow) + '</a></div>' +
      (ppl.length ? '<ul class="ch-team-mini">' + ppl.slice(0, 4).map(function (p) {
        return '<li>' + avatar(p.name, p.photo_url) + '<span><strong>' + esc(p.name) + '</strong><small>' + esc(p.title || (p.role === 'lead' ? 'Course lead' : 'Course rep')) + (p.year_label ? ' · ' + esc(p.year_label) : '') + '</small></span><span class="ch-role ch-role--' + esc(p.role) + '">' + (p.role === 'lead' ? 'Lead' : 'Rep') + '</span></li>';
      }).join('') + '</ul>' : '<p class="ch-empty">Course leads and reps will appear here' + (S.isAdmin ? '. <a href="#course/' + esc(c.slug) + '/people">Add them</a>' : ' soon') + '.</p>') +
    '</section>';

    var resCard = '<section class="ch-card"><div class="ch-card-head"><h3>Latest resources</h3><a class="ch-link-btn" href="#course/' + esc(c.slug) + '/resources">All' + svg(UI.arrow) + '</a></div>' +
      (S.resourcesError ? '<p class="ch-empty">Resources aren\'t open to your account yet.</p>' :
        res.length ? '<ul class="ch-res-list ch-res-list--tight">' + res.map(function (r) { return resRow(r, false); }).join('') + '</ul>' : '<p class="ch-empty">Nothing shared for ' + esc(c.short_name || c.name) + ' yet. <a href="member-resources.html#share=' + encodeURIComponent((c.resource_courses || [])[0] || 'General') + '">Share the first one</a>.</p>') +
    '</section>';

    var feature = '';
    if (has(c, 'ask')) {
      feature = '<section class="ch-card ch-card--feature"><div class="ch-card-head"><h3>' + svg(UI.ask) + esc(c.ask_title || 'Ask') + '</h3><a class="ch-link-btn" href="#course/' + esc(c.slug) + '/ask">Open' + svg(UI.arrow) + '</a></div>' +
        '<p class="ch-muted">Ask anything about your course. Pharmacists and the committee answer, and everyone learns from it.</p>' +
        '<div data-ch-ask-latest><p class="ch-empty">Loading questions&hellip;</p></div>' +
        '<a class="btn btn-primary ch-ask-cta" href="#course/' + esc(c.slug) + '/ask/new">' + svg(UI.plus) + 'Ask a question</a></section>';
    } else if (has(c, 'sankofa')) {
      feature = '<section class="ch-card ch-card--feature"><div class="ch-card-head"><h3>' + svg(UI.sankofa) + 'Sankofa Circles</h3><a class="ch-link-btn" href="#course/' + esc(c.slug) + '/sankofa">Open' + svg(UI.arrow) + '</a></div>' +
        '<p class="ch-muted">Mentoring Circles that link sixth formers, medical students, foundation doctors and consultants. Look back to move forward.</p>' +
        '<ol class="ch-steps"><li><b>1</b>Apply</li><li><b>2</b>Get matched</li><li><b>3</b>Meet termly</li></ol></section>';
    }
    if (has(c, 'interviews')) feature += interviewsCard(c);
    panel.innerHTML = '<div class="ch-overview' + (feature ? '' : ' ch-overview--plain') + '">' + about + feature + team + resCard + '</div>';
    if (has(c, 'interviews')) fillInterviewsCard(panel);

    if (has(c, 'ask') && !S.migrationMissing) {
      supabaseClient.rpc('ask_feed', { p_course: c.slug, p_filter: 'all', p_sort: 'active', p_limit: 3 }).then(function (r) {
        var box = panel.querySelector('[data-ch-ask-latest]');
        if (!box) return;
        var rows = r.data || [];
        box.innerHTML = rows.length ? '<ul class="ch-q-mini">' + rows.map(function (q) {
          var st = q.status === 'resolved' ? 'Solved' : q.status === 'answered' ? 'Answered' : 'Open';
          return '<li><a href="#course/' + esc(c.slug) + '/ask/' + esc(q.id) + '"><span class="ch-q-status ch-q-status--' + esc(q.status) + '">' + st + '</span><span class="ch-q-body">' + esc(q.body) + '</span><small>' + plural(q.answer_count, 'answer') + ' · ' + esc(ago(q.created_at)) + '</small></a></li>';
        }).join('') + '</ul>' : '<p class="ch-empty">No questions yet. Ask the first one.</p>';
      });
    } else if (has(c, 'ask')) {
      var box = panel.querySelector('[data-ch-ask-latest]');
      if (box) box.innerHTML = '<p class="ch-empty">Opening soon.</p>';
    }

    var form = panel.querySelector('[data-ch-edit-form]');
    var editBtn = panel.querySelector('[data-ch-edit-course]');
    if (editBtn && form) {
      editBtn.addEventListener('click', function () { form.hidden = !form.hidden; if (!form.hidden) form.querySelector('input').focus(); });
      panel.querySelector('[data-ch-edit-cancel]').addEventListener('click', function () { form.hidden = true; });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var patch = {
          tagline: form.tagline.value.trim() || null,
          description: form.description.value.trim() || null,
          is_active: form.active.checked,
          updated_at: new Date().toISOString()
        };
        supabaseClient.from('hub_courses').update(patch).eq('slug', c.slug).select('slug').then(function (r) {
          if (r.error || !(r.data || []).length) { toast(r.error ? friendly(r.error) : 'Not saved: you may not have access.', 'error'); return; }
          Object.keys(patch).forEach(function (k) { c[k] = patch[k]; });
          toast('Saved');
          renderCourse();
        });
      });
    }
  }

  // -- Resources --
  function renderResources(panel, c) {
    var all = resourcesFor(c);
    var years = [];
    all.forEach(function (r) { (r.years || []).forEach(function (y) { if (years.indexOf(y) === -1) years.push(y); }); });
    var order = ['Foundation Year', 'Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5', 'Masters'];
    years.sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); });
    var share = 'member-resources.html#share=' + encodeURIComponent((c.resource_courses || [])[0] || 'General');
    panel.innerHTML =
      '<div class="ch-res-tools">' +
        '<label class="ch-search">' + svg(UI.search) + '<input type="search" placeholder="Search ' + esc(c.short_name || c.name) + ' resources" value="' + esc(S.resFilter.q) + '" data-ch-res-q aria-label="Search resources"></label>' +
        '<div class="ch-chipbar" role="group" aria-label="Year">' +
          ['', ].concat(years).map(function (y) { return '<button type="button" class="ch-fchip' + (S.resFilter.year === y ? ' is-on' : '') + '" data-ch-year="' + esc(y) + '">' + esc(y || 'Every year') + '</button>'; }).join('') +
        '</div>' +
        '<div class="ch-res-actions"><a class="btn btn-primary" href="' + share + '">' + svg(UI.plus) + 'Share a resource</a><a class="btn btn-outline" href="member-resources.html#c=' + encodeURIComponent((c.resource_courses || [])[0] || '') + '">Open the library</a></div>' +
      '</div>' +
      '<div class="ch-scroll" data-ch-res-list></div>';
    function paint() {
      var q = S.resFilter.q.toLowerCase();
      var rows = all.filter(function (r) {
        if (S.resFilter.year && (r.years || []).indexOf(S.resFilter.year) === -1 && (r.years || []).length) return false;
        return !q || [r.title, r.uploader_name, TYPES[r.resource_type]].join(' ').toLowerCase().indexOf(q) !== -1;
      });
      var list = panel.querySelector('[data-ch-res-list]');
      if (S.resourcesError) { list.innerHTML = '<p class="ch-empty">Resources aren\'t open to your account yet.</p>'; return; }
      list.innerHTML = rows.length ? '<ul class="ch-res-list ch-res-grid">' + rows.map(function (r) { return resRow(r, false); }).join('') + '</ul>'
        : '<div class="ch-empty-big">' + svg(UI.file) + '<p>' + (all.length ? 'Nothing matches that search.' : 'No ' + esc(c.short_name || c.name) + ' resources yet.') + '</p><a class="btn btn-outline" href="' + share + '">Share one</a></div>';
    }
    paint();
    panel.querySelector('[data-ch-res-q]').addEventListener('input', function (e) { S.resFilter.q = e.target.value; paint(); });
    panel.querySelector('.ch-chipbar').addEventListener('click', function (e) {
      var b = e.target.closest('[data-ch-year]');
      if (!b) return;
      S.resFilter.year = b.getAttribute('data-ch-year');
      panel.querySelectorAll('[data-ch-year]').forEach(function (x) { x.classList.toggle('is-on', x === b); });
      paint();
    });
  }

  // -- People --
  function personCard(p) {
    var canMsg = p.user_id && p.user_id !== S.userId && p.person_kind !== 'guest';
    return '<li class="ch-person ch-person--' + esc(p.role) + '">' +
      avatar(p.name, p.photo_url, 'ch-av--lg') +
      '<div class="ch-person-body">' +
        '<span class="ch-role ch-role--' + esc(p.role) + '">' + (p.role === 'lead' ? 'Course lead' : 'Course rep') + '</span>' +
        '<strong>' + esc(p.name) + '</strong>' +
        '<small>' + esc([p.title, p.year_label].filter(Boolean).join(' · ') || p.detail || '') + '</small>' +
        (p.blurb ? '<p>' + esc(p.blurb) + '</p>' : '') +
        '<div class="ch-person-actions">' +
          (canMsg ? '<button type="button" class="ch-link-btn" data-ch-msg="' + esc(p.user_id) + '" data-ch-name="' + esc(p.name) + '">' + svg(UI.chat) + 'Message</button>' : '') +
          (p.linkedin_url ? '<a class="ch-link-btn" href="' + esc(p.linkedin_url) + '" target="_blank" rel="noopener">' + svg(UI.linkedin) + 'LinkedIn</a>' : '') +
          (S.isAdmin ? '<button type="button" class="ch-link-btn ch-danger" data-ch-remove="' + esc(p.id) + '">' + svg(UI.x) + 'Remove</button>' : '') +
        '</div>' +
      '</div></li>';
  }

  function renderPeople(panel, c) {
    var ppl = peopleFor(c.slug);
    var leads = ppl.filter(function (p) { return p.role === 'lead'; });
    var reps = ppl.filter(function (p) { return p.role === 'rep'; });
    function group(title, desc, list, role) {
      return '<section class="ch-people-group"><div class="ch-card-head"><h3>' + title + ' <small>' + list.length + '</small></h3>' +
        (S.isAdmin && !S.migrationMissing ? '<button type="button" class="ch-link-btn" data-ch-add="' + role + '">' + svg(UI.plus) + 'Add</button>' : '') + '</div>' +
        '<p class="ch-muted">' + desc + '</p>' +
        (list.length ? '<ul class="ch-people">' + list.map(personCard).join('') + '</ul>' : '<p class="ch-empty">None yet' + (S.isAdmin ? '. Use Add to choose someone.' : '.') + '</p>') +
      '</section>';
    }
    panel.innerHTML = '<div class="ch-scroll"><div class="ch-people-wrap">' +
      group('Course leads', 'Lead ' + esc(c.short_name || c.name) + ' in LACMS and can answer questions in this space.', leads, 'lead') +
      group('Course reps', 'Your voice for each year. Message them with ideas, worries or questions.', reps, 'rep') +
      '</div>' + (S.isAdmin && !S.migrationMissing ? adminPersonForm() : '') +
      '<section class="ch-people-group ch-classmates">' +
        '<div class="ch-card-head"><h3>Members on this course <small data-ch-mates-count></small></h3>' +
          '<a class="ch-link-btn" href="member-network.html">' + svg(UI.users) + 'View full network</a></div>' +
        '<label class="ch-search ch-search--sm" data-ch-mates-search hidden>' + svg(UI.search) +
          '<input type="search" placeholder="Search by name or year" aria-label="Search members on this course" data-ch-mates-q></label>' +
        '<div data-ch-mates><p class="ch-empty">Loading&hellip;</p></div>' +
      '</section></div>';
    paintClassmates(panel, c);

    panel.addEventListener('click', function (e) {
      var m = e.target.closest('[data-ch-msg]');
      if (m) {
        var detail = { userId: m.getAttribute('data-ch-msg'), name: m.getAttribute('data-ch-name') };
        if (window.lacmsChat && window.lacmsChat.isReady && window.lacmsChat.isReady()) window.lacmsChat.open(detail.userId, { name: detail.name });
        else document.dispatchEvent(new CustomEvent('lacms:chat-open', { detail: detail }));
        return;
      }
      var add = e.target.closest('[data-ch-add]');
      if (add) { openPersonForm(panel, c, add.getAttribute('data-ch-add')); return; }
      var rm = e.target.closest('[data-ch-remove]');
      if (rm) {
        var id = rm.getAttribute('data-ch-remove');
        if (rm.getAttribute('data-armed') !== '1') { rm.setAttribute('data-armed', '1'); rm.lastChild.textContent = 'Tap again to remove'; return; }
        supabaseClient.from('hub_course_people').delete().eq('id', id).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          S.people = S.people.filter(function (p) { return p.id !== id; });
          toast('Removed');
          renderCourse();
        });
      }
    });
  }

  // Everyone on this course, from the Network (respects Network visibility and Hub Access).
  function courseMembers(c) {
    var main = S.courses.filter(function (x) { return x.section !== 'other'; });
    function inCourse(x, m) { var mc = (m.course || '').toLowerCase().trim(); return (x.member_courses || []).some(function (k) { return k.toLowerCase() === mc; }); }
    return (S.network || []).filter(function (m) {
      if (m.is_restricted) return false;
      if (inCourse(c, m)) return true;
      return c.section === 'other' && !main.some(function (x) { return inCourse(x, m); });
    });
  }
  function loadNetwork() {
    if (!S.networkReq) {
      S.networkReq = supabaseClient.rpc('get_network_members').then(function (r) {
        S.networkError = !!r.error;
        S.network = r.error ? [] : (r.data || []);
      }, function () { S.networkError = true; S.network = []; });
    }
    return S.networkReq;
  }
  var YEAR_ORDER = ['Foundation Year', 'Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5', 'Masters'];
  function paintClassmates(panel, c) {
    var box = panel.querySelector('[data-ch-mates]');
    loadNetwork().then(function () {
      if (!box.isConnected) return;
      if (S.networkError) {
        box.innerHTML = '<p class="ch-empty">Members show here once the Network is open to your account. <a href="member-network.html">Go to the Network</a></p>';
        return;
      }
      var all = courseMembers(c).sort(function (a, b) {
        var ya = YEAR_ORDER.indexOf(a.year_of_study), yb = YEAR_ORDER.indexOf(b.year_of_study);
        return (ya === -1 ? 99 : ya) - (yb === -1 ? 99 : yb) || String(a.full_name).localeCompare(String(b.full_name));
      });
      panel.querySelector('[data-ch-mates-count]').textContent = all.length ? String(all.length) : '';
      var search = panel.querySelector('[data-ch-mates-search]');
      search.hidden = all.length < 9;
      var showAll = false;
      function paint() {
        var q = (panel.querySelector('[data-ch-mates-q]').value || '').toLowerCase().trim();
        var rows = all.filter(function (m) { return !q || [m.full_name, m.year_of_study, m.committee_role].join(' ').toLowerCase().indexOf(q) !== -1; });
        var cap = showAll || q ? rows.length : 12;
        box.innerHTML = rows.length ? '<ul class="ch-mates">' + rows.slice(0, cap).map(function (m) {
          var mine = m.id === S.userId;
          var tag = m.member_type === 'executive_committee' || m.member_type === 'supporting_committee' ? '<span class="ch-pill ch-pill--feature">Committee</span>' : '';
          return '<li class="ch-mate">' + avatar(m.full_name, null, 'ch-av--sm') +
            '<span class="ch-mate-text"><strong>' + esc(m.full_name) + (mine ? ' <small>(you)</small>' : '') + '</strong><span>' + esc(m.year_of_study || '') + '</span></span>' + tag +
            (mine ? '' : '<button type="button" class="ch-icon-btn" data-ch-msg="' + esc(m.id) + '" data-ch-name="' + esc(m.full_name) + '" aria-label="Message ' + esc(m.full_name) + '" title="Message">' + svg(UI.chat) + '</button>') +
            '</li>';
        }).join('') + '</ul>' + (rows.length > cap ? '<p class="ch-more"><button type="button" class="ch-link-btn" data-ch-mates-all>Show all ' + rows.length + '</button></p>' : '')
          : '<p class="ch-empty">' + (q ? 'No one matches that.' : 'No one from ' + esc(c.short_name || c.name) + ' is in the Network yet. <a href="member-network.html">Browse the full network</a>') + '</p>';
      }
      panel.querySelector('[data-ch-mates-q]').addEventListener('input', paint);
      box.addEventListener('click', function (e) { if (e.target.closest('[data-ch-mates-all]')) { showAll = true; paint(); } });
      paint();
    });
  }

  function adminPersonForm() {
    return '<form class="ch-card ch-person-form" data-ch-person-form hidden>' +
      '<div class="ch-card-head"><h3 data-ch-pf-title>Add someone</h3><button type="button" class="ch-link-btn" data-ch-pf-close>' + svg(UI.x) + 'Close</button></div>' +
      '<div class="ch-pf-grid">' +
        '<label>Role<select name="role"><option value="lead">Course lead</option><option value="rep">Course rep</option></select></label>' +
        '<label class="ch-pf-who">Who<input type="text" name="who" autocomplete="off" placeholder="Start typing a member or professional\'s name" data-ch-pf-search>' +
          '<ul class="ch-pf-results" data-ch-pf-results hidden></ul></label>' +
        '<p class="ch-pf-picked" data-ch-pf-picked hidden></p>' +
        '<label>Title <small>(optional)</small><input type="text" name="title" maxlength="60" placeholder="e.g. Year 2 rep, MPharm course lead"></label>' +
        '<label>Year <small>(optional)</small><input type="text" name="year" maxlength="40" placeholder="e.g. Year 2"></label>' +
        '<label class="ch-pf-wide">Short intro <small>(optional, shown on their card)</small><textarea name="blurb" maxlength="280" rows="2" placeholder="What they can help with"></textarea></label>' +
      '</div>' +
      '<p class="ch-muted">No account yet? Type their full name and pick &ldquo;Add by name only&rdquo;.</p>' +
      '<div class="ch-row"><button type="submit" class="btn btn-primary">Add</button></div>' +
    '</form>';
  }

  function openPersonForm(panel, c, role) {
    var form = panel.querySelector('[data-ch-person-form]');
    if (!form) return;
    form.hidden = false;
    form.role.value = role;
    var picked = null;
    var pickedEl = form.querySelector('[data-ch-pf-picked]');
    var results = form.querySelector('[data-ch-pf-results]');
    var input = form.querySelector('[data-ch-pf-search]');
    input.value = '';
    pickedEl.hidden = true;
    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    input.focus();
    var timer = null;
    var found = [];
    input.oninput = function () {
      picked = null; pickedEl.hidden = true;
      clearTimeout(timer);
      var q = input.value.trim();
      if (q.length < 2) { results.hidden = true; return; }
      timer = setTimeout(function () {
        supabaseClient.rpc('hub_admin_search_people', { p_query: q }).then(function (r) {
          found = r.data || [];
          results.innerHTML = found.map(function (p, i) {
            return '<li><button type="button" data-i="' + i + '">' + avatar(p.name, null, 'ch-av--xs') + '<span><strong>' + esc(p.name) + '</strong><small>' + esc(p.kind === 'professional' ? 'Professional' : 'Member') + (p.detail ? ' · ' + esc(p.detail) : '') + '</small></span></button></li>';
          }).join('') + '<li><button type="button" data-guest>' + svg(UI.plus) + '<span><strong>Add by name only</strong><small>&ldquo;' + esc(q) + '&rdquo; (no account)</small></span></button></li>';
          results.hidden = false;
        });
      }, 220);
    };
    results.onclick = function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-guest')) picked = { kind: 'guest', name: input.value.trim() };
      else picked = found[+b.getAttribute('data-i')];
      results.hidden = true;
      pickedEl.hidden = false;
      pickedEl.innerHTML = 'Adding <strong>' + esc(picked.name) + '</strong>' + (picked.detail ? ' (' + esc(picked.detail) + ')' : '');
    };
    form.querySelector('[data-ch-pf-close]').onclick = function () { form.hidden = true; };
    form.onsubmit = function (e) {
      e.preventDefault();
      if (!picked) { toast('Pick someone from the list first.', 'error'); input.focus(); return; }
      var row = {
        course_slug: c.slug, role: form.role.value,
        member_id: picked.kind === 'member' ? picked.id : null,
        professional_id: picked.kind === 'professional' ? picked.id : null,
        display_name: picked.kind === 'guest' ? picked.name : null,
        title: form.title.value.trim() || null, year_label: form.year.value.trim() || null, blurb: form.blurb.value.trim() || null,
        sort_order: peopleFor(c.slug).length
      };
      supabaseClient.from('hub_course_people').insert(row).then(function (r) {
        if (r.error) { toast(/duplicate|unique/i.test(r.error.message) ? 'They already have that role here.' : friendly(r.error), 'error'); return; }
        toast('Added');
        refreshOverview().then(renderCourse);
      });
    };
  }

  // -- Sankofa --
  function renderSankofa(panel, c) {
    panel.innerHTML = '<div class="ch-scroll"><div class="ch-sankofa">' +
      '<section class="ch-card ch-sankofa-intro"><h3>' + svg(UI.sankofa) + 'Sankofa Circles</h3>' +
        '<p><em>Sankofa</em> is an Akan word: go back and fetch it. Each Circle links a sixth former, medical students in every year, a foundation doctor and a senior doctor, so wisdom flows both ways.</p>' +
        '<ol class="ch-steps"><li><b>1</b>Apply</li><li><b>2</b>Get matched</li><li><b>3</b>Meet termly</li></ol>' +
        '<a class="ch-link-btn" href="sankofa.html">How Sankofa works' + svg(UI.arrow) + '</a></section>' +
      '<div class="ch-sankofa-slot" data-ch-sankofa-slot></div>' +
    '</div>' + (has(c, 'interviews') ? '<a class="ch-si-strip" href="#course/' + esc(c.slug) + '/interviews"><span class="ch-si-strip-icon">' + svg(UI.reach) + '</span><span><b>Sankofa starts before medical school.</b> Reach back to this year\'s medicine applicants as an interview mentor.</span>' + svg(UI.arrow) + '</a>' : '') + '</div>';
    var slot = panel.querySelector('[data-ch-sankofa-slot]');
    slot.appendChild(sankofaBox);
    if (!sankofaCardsVisible()) {
      slot.insertAdjacentHTML('beforeend', '<section class="ch-card"><h3>Not in a Circle?</h3><p class="ch-muted">' +
        (isMine(c) ? 'Applications open each round. Keep an eye on this space or ask the committee.' : 'Sankofa Circles are for Medicine members and aspiring medics. Read about how they work, or tell a medic friend.') + '</p></section>');
    }
  }

  // -- Interview mentoring (Sankofa Interview Mentorship, migration 154) --
  // The first link in the Sankofa chain: medical students mentor medicine applicants through interview season.
  // The Overview gets a live card; the tab mounts the full mentor (and, for coordinators, coordinator) workspace
  // from js/sankofa-interviews-hub.js, under a strip that makes the applicant page easy to share.
  var SI_PUBLIC = location.origin + location.pathname.replace(/[^/]*$/, '') + 'sankofa-interviews.html';
  function interviewSeason() { var m = new Date().getMonth(); return m >= 10 || m <= 2; }
  function siDate(iso) { try { return new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }); } catch (e) { return ''; } }
  function copyLink(btn) {
    var done = function () { toast('Link copied. Share it with anyone applying to medicine.'); if (btn) { btn.classList.add('is-done'); setTimeout(function () { btn.classList.remove('is-done'); }, 1600); } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(SI_PUBLIC).then(done, function () { window.prompt('Copy this link', SI_PUBLIC); });
    else window.prompt('Copy this link', SI_PUBLIC);
  }

  function interviewsCard(c) {
    return '<section class="ch-card ch-card--feature ch-si-card"><div class="ch-card-head"><h3>' + svg(UI.reach) + 'Interview mentoring</h3><a class="ch-link-btn" href="#course/' + esc(c.slug) + '/interviews">Open' + svg(UI.arrow) + '</a></div>' +
      '<p class="ch-si-state"><span class="ch-si-dot" data-si-ov-dot></span><span data-si-ov-state>' + (interviewSeason() ? 'Interview season is on' : 'Sankofa Interview Mentorship') + '</span></p>' +
      '<p class="ch-muted">Mentor someone applying to medicine through their interviews: 1 to 1 practice calls, mock MMI stations and mock panels. It counts towards Sankofa XP and badges.</p>' +
      '<div class="ch-si-stats" data-si-ov-stats><span><b>&middot;</b>mentors</span><span><b>&middot;</b>applicants</span><span><b>&middot;</b>next session</span></div>' +
      '<div class="ch-si-me" data-si-ov-me></div>' +
      '<div class="ch-si-actions"><a class="btn btn-primary btn-sm" href="#course/' + esc(c.slug) + '/interviews" data-si-ov-cta>Become a mentor</a>' +
      '<button type="button" class="btn btn-outline btn-sm ch-si-copy" data-si-copy>' + svg(UI.copy) + '<span>Copy applicant link</span></button></div></section>';
  }

  function fillInterviewsCard(panel) {
    if (!window.supabaseClient) return;
    var card = panel.querySelector('.ch-si-card'); if (!card) return;
    var copyBtn = card.querySelector('[data-si-copy]');
    if (copyBtn) copyBtn.addEventListener('click', function () { copyLink(copyBtn); });
    supabaseClient.rpc('si_public_info').then(function (r) {
      if (r.error || !r.data || !card.isConnected) { if (r.error) card.querySelector('[data-si-ov-stats]').hidden = true; return; }
      var d = r.data, next = (d.sessions || [])[0];
      card.querySelector('[data-si-ov-stats]').innerHTML =
        '<span><b>' + (d.mentors || 0) + '</b>' + (d.mentors === 1 ? 'mentor' : 'mentors') + '</span>' +
        '<span><b>' + (d.applicants || 0) + '</b>' + (d.applicants === 1 ? 'applicant' : 'applicants') + '</span>' +
        '<span><b>' + (next ? esc(siDate(next.starts_at).split(',')[0]) : '&ndash;') + '</b>' + (next ? esc(next.title) : 'no group sessions yet') + '</span>';
      var st = card.querySelector('[data-si-ov-state]'), dot = card.querySelector('[data-si-ov-dot]');
      st.textContent = d.registration_open ? 'Applicants can register now' : 'Applicant registration opens soon';
      dot.classList.toggle('is-open', !!d.registration_open);
    });
    supabaseClient.rpc('si_mentor_me').then(function (r) {
      if (r.error || !r.data || !card.isConnected) return;
      var d = r.data, m = d.mentor, me = card.querySelector('[data-si-ov-me]'), cta = card.querySelector('[data-si-ov-cta]');
      if (m && m.status === 'approved') {
        var mentees = (d.mentees || []).length;
        var slot = (d.slots || []).filter(function (x) { return x.status === 'booked' && new Date(x.starts_at) > new Date(); })
          .sort(function (a, b) { return new Date(a.starts_at) - new Date(b.starts_at); })[0];
        me.innerHTML = '<p><b>You\'re a mentor.</b> ' + (mentees ? 'Mentoring ' + plural(mentees, 'applicant') + '.' : 'No mentees yet: add some 1 to 1 times so you\'re ready.') +
          (slot ? ' Next 1 to 1: ' + esc(siDate(slot.starts_at)) + '.' : '') + '</p>';
        cta.textContent = mentees ? 'Open my mentees' : 'Add 1 to 1 times';
      } else if (m && m.status === 'pending') {
        me.innerHTML = '<p><b>Your sign-up is with the committee.</b> You\'ll be matched once it\'s approved.</p>';
        cta.textContent = 'View my profile';
      } else if (m && m.status === 'paused') {
        me.innerHTML = '<p>Your mentoring is paused.</p>'; cta.textContent = 'View my profile';
      } else if (d.is_admin) {
        cta.textContent = 'Coordinate';
      }
      if (d.is_admin && !(m && m.status === 'approved')) me.insertAdjacentHTML('beforeend', '<p class="ch-muted">You can coordinate the programme from the tab.</p>');
    });
  }

  function renderInterviews(panel, c) {
    panel.innerHTML = '<div class="ch-scroll"><div class="ch-si">' +
      '<section class="ch-si-head">' +
        '<div class="ch-si-head-text"><p class="ch-si-eyebrow">Sankofa &middot; the first link in the chain</p>' +
          '<h3>Reach back to the next medics</h3>' +
          '<p class="ch-muted">You got in. Help someone else through their interviews. Mentor an applicant 1 to 1, run a station at a mock MMI or sit on a mock panel. Sixth formers, gap year students and graduates all apply through one free form.</p></div>' +
        '<ol class="ch-si-chain" aria-label="The Sankofa chain"><li class="is-them">Applicants</li><li class="is-here">You</li><li>F1/F2</li><li>Senior doctors</li></ol>' +
        '<div class="ch-si-head-actions"><button type="button" class="btn btn-outline btn-sm ch-si-copy" data-si-copy>' + svg(UI.copy) + '<span>Copy applicant link</span></button>' +
          '<a class="btn btn-outline btn-sm" href="sankofa-interviews.html" target="_blank" rel="noopener">What applicants see</a></div>' +
      '</section>' +
      '<div class="ch-si-host" data-si-host></div>' +
    '</div></div>';
    var copyBtn = panel.querySelector('[data-si-copy]');
    copyBtn.addEventListener('click', function () { copyLink(copyBtn); });
    var host = panel.querySelector('[data-si-host]');
    if (!window.lacmsSankofaInterviews) { host.innerHTML = '<div class="ch-empty-big">' + svg(UI.reach) + '<p>Interview mentoring couldn\'t load here. <a href="sankofa-interviews-hub.html">Open it on its own page</a>.</p></div>'; return; }
    window.lacmsSankofaInterviews.mount(host, { embedded: true });
  }

  // -- Ask --
  function renderAsk(panel, c) {
    if (S.migrationMissing || !window.LacmsAsk) {
      panel.innerHTML = '<div class="ch-empty-big">' + svg(UI.ask) + '<p>' + esc(c.ask_title || 'Ask') + ' is opening soon.</p></div>';
      return;
    }
    S.askHandle = window.LacmsAsk.mount(panel, {
      course: c,
      userId: S.userId,
      isAdmin: S.isAdmin,
      sub: S.sub,
      navigate: function (sub, replace) {
        var h = '#course/' + c.slug + '/ask' + (sub ? '/' + sub : '');
        S.sub = sub || null;
        if (replace) history.replaceState(null, '', location.pathname + location.search + h);
        else history.pushState(null, '', location.pathname + location.search + h);
      },
      onSeen: function () { refreshOverview().then(paintCourseBadges); },
      toast: toast
    });
  }

  // ---- Routing -------------------------------------------------------------------------------------------------------
  function parse() {
    var h = decodeURIComponent((location.hash || '').replace(/^#/, ''));
    var m = /^course\/([a-z0-9-]+)(?:\/([a-z]+))?(?:\/([0-9a-f-]{36}|new|questions|library|experts|live|desk|study))?$/.exec(h);
    if (!m) return { slug: null };
    return { slug: m[1], tab: m[2] || 'overview', sub: m[3] || null };
  }
  function go(hash) {
    if (!hash) { history.pushState(null, '', location.pathname + location.search); route(); return; }
    location.hash = hash;
  }

  var lastSlug = null;
  function route() {
    if (!S.loaded) return;
    var r = parse();
    if (!r.slug || !course(r.slug)) {
      if (S.slug) unmountPanel();
      S.slug = null;
      document.body.classList.remove('ch-focus');
      homeEl.hidden = false;
      courseEl.hidden = true;
      renderHome();
      if (lastSlug) { var t = gridEl.querySelector('a[href="#course/' + lastSlug + '"]'); if (t) t.focus({ preventScroll: true }); }
      lastSlug = null;
      return;
    }
    var sameCourse = S.slug === r.slug;
    var sameTab = sameCourse && S.tab === r.tab;
    S.slug = r.slug; S.tab = r.tab; S.sub = r.sub;
    if (!sameCourse) S.resFilter = { q: '', year: '' };
    lastSlug = r.slug;
    document.body.classList.add('ch-focus');
    homeEl.hidden = true;
    courseEl.hidden = false;
    if (sameTab && S.tab === 'ask' && S.askHandle && S.askHandle.go) { S.askHandle.go(S.sub); return; }
    if (sameCourse) {
      courseEl.querySelectorAll('.ch-tab').forEach(function (t) {
        var on = /\/([a-z]+)$/.exec(t.getAttribute('href'));
        var key = on && t.getAttribute('href').split('/').length > 2 ? on[1] : 'overview';
        t.classList.toggle('is-on', key === S.tab);
        t.setAttribute('aria-selected', key === S.tab ? 'true' : 'false');
      });
      courseEl.classList.toggle('is-compact', S.tab !== 'overview');
      courseEl.classList.toggle('is-ask', S.tab === 'ask');
      renderPanel(course(S.slug));
    } else {
      renderCourse();
      var top = root.getBoundingClientRect().top + window.pageYOffset - (document.querySelector('.site-header') ? document.querySelector('.site-header').offsetHeight : 0) - 8;
      if (Math.abs(window.pageYOffset - top) > 40) window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
    }
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('popstate', route);

  // Clicking a link to the hash we're already on (e.g. the Back button to "#") should still work.
  root.addEventListener('click', function (e) {
    var a = e.target.closest('a.ch-back');
    if (a) { e.preventDefault(); go(''); }
  });

  // ---- Membership drawer --------------------------------------------------------------------------------------------
  function wireDrawer() {
    var drawer = document.getElementById('hub-drawer');
    if (!drawer) return;
    var lastFocus = null;
    function open() {
      lastFocus = document.activeElement;
      drawer.hidden = false;
      requestAnimationFrame(function () { drawer.classList.add('is-open'); });
      document.body.classList.add('ch-drawer-open');
      var f = drawer.querySelector('.ch-drawer-close');
      if (f) f.focus();
    }
    function close() {
      drawer.classList.remove('is-open');
      document.body.classList.remove('ch-drawer-open');
      setTimeout(function () { drawer.hidden = true; }, 220);
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }
    document.querySelectorAll('[data-hub-drawer-open]').forEach(function (b) { b.addEventListener('click', open); });
    drawer.addEventListener('click', function (e) { if (e.target === drawer || e.target.closest('[data-hub-drawer-close]')) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !drawer.hidden) close(); });
    if (location.hash === '#network-profile' || location.hash === '#my-privacy') open();
    window.lacmsCourseHub.openDrawer = open;
  }

  // Mirror the membership card's name/number onto the "My card" button.
  function mirrorCard() {
    var name = document.getElementById('member-full-name');
    var num = document.getElementById('member-number');
    var pro = document.getElementById('member-card-professional');
    var btnNum = document.querySelector('[data-hub-card-num]');
    if (!btnNum) return;
    var isPro = pro && pro.style.display !== 'none';
    var n = num && num.textContent && num.textContent.trim() !== '-' ? num.textContent.trim() : '';
    if (isPro) btnNum.textContent = 'Professional · card, profile, privacy';
    else if (n) btnNum.textContent = n + ' · card, profile, privacy';
  }

  // ---- Start ---------------------------------------------------------------------------------------------------------
  function whenHubReady(cb) {
    var content = document.getElementById('member-hub-content');
    if (!content) { cb(); return; }
    if (content.style.display !== 'none') { cb(); return; }
    var mo = new MutationObserver(function () {
      if (content.style.display !== 'none') { mo.disconnect(); cb(); }
    });
    mo.observe(content, { attributes: true, attributeFilter: ['style'] });
  }
  wireDrawer();

  supabaseClient.auth.getSession().then(function (result) {
    var session = result.data && result.data.session;
    if (!session) return;
    S.userId = session.user.id;
    whenHubReady(function () {
      root.hidden = false;
      gridEl.innerHTML = new Array(7).join('<span class="ch-tile ch-tile--skel" aria-hidden="true"></span>');
      mirrorCard();
      setTimeout(mirrorCard, 1500);
      load().then(route, function (err) {
        console.warn('Course spaces failed to load', err);
        S.courses = FALLBACK.slice();
        S.loaded = true;
        route();
      });
    });
  });
})();
