// Ask the Pharma portal (migrations 136 + 138): a pharmacy-only portal inside the Pharmacy course space.
//
// js/course-hub.js mounts it in the course's "Ask the Pharma" tab:
//   LacmsAsk.mount(panelElement, { course, userId, isAdmin, sub, navigate, onSeen, toast })
//
// Sections (the part after #course/<slug>/ask/):
//   (none) Home       hero with live numbers, ask box with instant search, live sessions, activity, topics, trending,
//                     the Library, the people answering and a 12-week pulse chart
//   questions         the feed and, beside it (or over it on a phone), one question with its answers
//   <uuid>            one question open in the Questions section
//   new               the Ask sheet, over whatever was showing
//   library           verified and accepted answers; "study" opens them as flashcards
//   experts           the people who answer, with profiles they write themselves
//   live              live Q&A sessions and clinics, with "I'm going" and calendar files
//   desk              your questions, what you follow, your numbers, and (for answerers) the queue
//
// Everything goes through the ask_* database functions. Migration 138 adds ask_portal, ask_library, sessions and
// expert profiles; until it has been run the portal falls back to the 136 functions and hides Live.
(function () {
  'use strict';
  if (typeof supabaseClient === 'undefined' || !supabaseClient) return;

  var PAGE = 15;
  var POLL_MS = 45000;
  var MAX_Q = 1000;
  var MAX_A = 3000;
  var SECTIONS = ['home', 'questions', 'library', 'experts', 'live', 'desk'];
  var ROLE = {
    pharmacist: { label: 'Pharmacist', cls: 'green' },
    professional: { label: 'Professional', cls: 'blue' },
    committee: { label: 'Committee', cls: 'gold' },
    course_lead: { label: 'Course lead', cls: 'purple' },
    asker: { label: 'Asker', cls: 'plain' }
  };
  var STOP = 'what which when where with would could should does have about there their them they this that from into your yours like just make need help know want also been being than then some more most very much many really pharmacy pharmacist question anyone someone'.split(' ');
  var REDUCED = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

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
    next: '<polyline points="9 18 15 12 9 6"/>',
    arrow: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
    search: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    mask: '<path d="M2 12s3-5 10-5 10 5 10 5-3 5-10 5S2 12 2 12z"/><circle cx="8" cy="12" r="1.6"/><circle cx="16" cy="12" r="1.6"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
    spark: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    thumb: '<path d="M7 10v12"/><path d="M15 5.9 14 10h5.8a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.4 22H7V10l4.3-8.1A1.9 1.9 0 0 1 15 5.9z"/>',
    up: '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>',
    info: '<circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16"/><circle cx="12" cy="7.5" r="0.6" fill="currentColor"/>',
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M9 7h7"/><path d="M9 11h5"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
    desk: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/>',
    place: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
    video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m22 8-6 4 6 4z"/>',
    flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
    speak: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    bold: '<path d="M6 4h8a4 4 0 0 1 0 8H6z"/><path d="M6 12h9a4 4 0 0 1 0 8H6z"/>',
    italic: '<line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/>',
    list: '<line x1="9" y1="6" x2="20" y2="6"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="18" x2="20" y2="18"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    olist: '<line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
    eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    warn: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9" x2="12" y2="13"/><circle cx="12" cy="17" r="0.6" fill="currentColor"/>',
    trophy: '<path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3"/><path d="M7 5H4v2a3 3 0 0 0 3 3"/>',
    inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    // Topic icons
    pill: '<path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/>',
    steth: '<path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6 6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6 6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/>',
    calc: '<rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="16" y1="14" x2="16" y2="18"/><path d="M8 10h.01"/><path d="M12 10h.01"/><path d="M16 10h.01"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/>',
    flask: '<path d="M9 3h6"/><path d="M10 3v6.5L4.5 19A2 2 0 0 0 6.2 22h11.6a2 2 0 0 0 1.7-3L14 9.5V3"/><path d="M7 15h10"/>',
    scale: '<path d="M12 3v18"/><path d="M5 7h14"/><path d="m5 7-3 7a3.5 3.5 0 0 0 6 0z"/><path d="m19 7-3 7a3.5 3.5 0 0 0 6 0z"/><path d="M8 21h8"/>',
    hospital: '<path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M12 9v6"/><path d="M9 12h6"/>',
    clip: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
    brief: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/><path d="M2 13h20"/>',
    dots: '<circle cx="12" cy="12" r="9"/><circle cx="8" cy="12" r="0.8" fill="currentColor"/><circle cx="12" cy="12" r="0.8" fill="currentColor"/><circle cx="16" cy="12" r="0.8" fill="currentColor"/>'
  };

  // Each topic gets an icon and one of the site's accent colours. Topics the committee adds later fall back by keyword.
  var TOPIC_LOOK = [
    [/pharmacolog/i, 'pill', 'green'],
    [/clinical|therapeut/i, 'steth', 'blue'],
    [/calculat|maths?/i, 'calc', 'gold'],
    [/pharmaceutic|formulat|chemistry/i, 'flask', 'purple'],
    [/law|ethic/i, 'scale', 'red'],
    [/placement|foundation|pre-?reg/i, 'hospital', 'blue'],
    [/osce|exam|revision/i, 'clip', 'pink'],
    [/career|job|industry/i, 'brief', 'gold'],
    [/.*/, 'dots', 'plain']
  ];
  function topicLook(t) {
    for (var i = 0; i < TOPIC_LOOK.length; i++) if (TOPIC_LOOK[i][0].test(t || '')) return { icon: I[TOPIC_LOOK[i][1]], hue: TOPIC_LOOK[i][2] };
    return { icon: I.dots, hue: 'plain' };
  }

  // ---- Small helpers --------------------------------------------------------------------------------------------------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function svg(p, cls) { return '<svg class="icon ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; }
  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/).filter(function (w) { return !/^(dr|mr|mrs|ms|miss|prof)\.?$/i.test(w); });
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
  function agoLong(iso) {
    var a = ago(iso);
    if (!a || a === 'just now' || !/^\d+[mhd]$/.test(a)) return a;
    return a + ' ago';
  }
  function fullDate(iso) { return iso ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : ''; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } }
  function friendly(err) {
    var m = (err && err.message) || '';
    if (/does not exist|schema cache/i.test(m)) return 'This part of Ask the Pharma isn\'t switched on yet.';
    return m || 'Something went wrong. Please try again.';
  }
  function missingFn(err) { return !!(err && /does not exist|schema cache|Could not find the function/i.test(err.message || '')); }
  function humanHours(h) {
    h = Number(h);
    if (h < 1) return Math.max(1, Math.round(h * 60)) + 'm';
    if (h < 48) return Math.round(h) + 'h';
    return Math.round(h / 24) + 'd';
  }
  function keywords(text) {
    var seen = {};
    return String(text || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/)
      .filter(function (w) { if (w.length < 4 || STOP.indexOf(w) !== -1 || seen[w]) return false; seen[w] = 1; return true; })
      .sort(function (a, b) { return b.length - a.length; });
  }
  function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '\u2026' : s; }
  function plain(md) { return String(md || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1$2').replace(/`([^`]+)`/g, '$1').replace(/^\s*(?:[-*\u2022]|\d+[.)])\s+/gm, ''); }

  // Light formatting for answers: **bold**, *italic*, `code`, "- " lists, "1. " lists, links and paragraphs.
  // Everything is escaped first, so only these few patterns turn into HTML.
  function inline(s) {
    return s
      .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, function (u) {
        var raw = u.replace(/&amp;/g, '&');
        return '<a href="' + u + '" target="_blank" rel="noopener nofollow">' + esc(raw.replace(/^https?:\/\//, '').slice(0, 56)) + (raw.length > 64 ? '&hellip;' : '') + '</a>';
      })
      .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1<em>$2</em>')
      .replace(/`([^`\n]+)`/g, '<code>$1</code>');
  }
  function md(text) {
    var lines = esc(text).split('\n');
    var out = [], para = [], list = null;
    function flushPara() { if (para.length) { out.push('<p>' + inline(para.join('<br>')) + '</p>'); para = []; } }
    function flushList() { if (list) { out.push('<' + list.tag + '>' + list.items.map(function (i) { return '<li>' + inline(i) + '</li>'; }).join('') + '</' + list.tag + '>'); list = null; } }
    lines.forEach(function (raw) {
      var line = raw.replace(/\s+$/, '');
      var ul = /^\s*(?:[-*\u2022])\s+(.*)$/.exec(line);
      var ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
      if (ul || ol) {
        flushPara();
        var tag = ul ? 'ul' : 'ol';
        if (!list || list.tag !== tag) { flushList(); list = { tag: tag, items: [] }; }
        list.items.push((ul || ol)[1]);
        return;
      }
      if (!line.trim()) { flushPara(); flushList(); return; }
      flushList();
      para.push(line);
    });
    flushPara(); flushList();
    return out.join('');
  }

  // Things that can identify a patient or a person. Shown as a warning before posting; not a filter.
  var PRIVACY = [
    [/\b\d{3}[\s-]?\d{3}[\s-]?\d{4}\b/, 'a number that looks like an NHS number'],
    [/\b(?:dob|date of birth)\b|\b\d{1,2}[\/.-]\d{1,2}[\/.-](?:19|20)\d{2}\b/i, 'a date of birth'],
    [/\b(?:mrn|hospital (?:no|number)|patient (?:id|number))\b/i, 'a hospital or patient number'],
    [/\b(?:[Mm]rs?|[Mm]s|[Mm]iss|[Mm]x)\.?\s+[A-Z][a-z]{2,}/, 'what looks like a patient\'s name'],
    [/[^\s@]+@[^\s@]+\.[a-z]{2,}/i, 'an email address'],
    [/\b(?:\+44\s?7\d{3}|07\d{3})\s?\d{3}\s?\d{3}\b/, 'a phone number'],
    [/\bmy patient\b|\bthe patient(?:'s)? name\b|\bward \d+\b|\bbed \d+\b/i, 'details about a real patient or ward']
  ];
  function privacyIssues(text) { return PRIVACY.filter(function (p) { return p[0].test(text); }).map(function (p) { return p[1]; }); }

  function avatar(name, anon, role, photo, size) {
    var cls = 'ap-av' + (size ? ' ap-av--' + size : '');
    if (anon) return '<span class="' + cls + ' ap-av--anon" title="Anonymous">' + svg(I.mask) + '</span>';
    if (photo && /^https:\/\//.test(photo)) return '<span class="' + cls + (role && ROLE[role] ? ' ap-av--' + ROLE[role].cls : '') + '"><img src="' + esc(photo) + '" alt="" loading="lazy" referrerpolicy="no-referrer"></span>';
    return '<span class="' + cls + (role && ROLE[role] ? ' ap-av--' + ROLE[role].cls : '') + '" aria-hidden="true">' + esc(initials(name)) + '</span>';
  }
  function roleBadge(role) {
    var r = ROLE[role];
    if (!r) return '';
    return '<span class="ap-badge ap-badge--' + r.cls + '">' + (role === 'pharmacist' ? svg(I.shield) : '') + r.label + '</span>';
  }
  function statusPill(st) {
    if (st === 'resolved') return '<span class="ap-status ap-status--resolved">' + svg(I.check) + 'Solved</span>';
    if (st === 'answered') return '<span class="ap-status ap-status--answered">' + svg(I.chat) + 'Answered</span>';
    return '<span class="ap-status ap-status--open"><i></i>Awaiting answer</span>';
  }
  function topicTag(t) {
    if (!t) return '';
    var look = topicLook(t);
    return '<span class="ap-topic ap-hue--' + look.hue + '">' + svg(look.icon) + esc(t) + '</span>';
  }
  // A progress ring (0..1) drawn with stroke-dasharray; the CSS animates it in.
  function ring(frac, label, sub, hue) {
    var c = 2 * Math.PI * 26;
    frac = Math.max(0, Math.min(1, frac || 0));
    return '<span class="ap-ring ap-hue--' + (hue || 'green') + '" style="--c:' + c.toFixed(1) + ';--off:' + (c * (1 - frac)).toFixed(1) + '">' +
      '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" class="ap-ring-bg"/><circle cx="32" cy="32" r="26" class="ap-ring-fg"/></svg>' +
      '<b>' + label + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span>';
  }

  // Count numbers up from zero the first time they appear.
  function countUp(root) {
    root.querySelectorAll('[data-ap-count]').forEach(function (el) {
      var to = Number(el.getAttribute('data-ap-count')) || 0;
      var suffix = el.getAttribute('data-ap-suffix') || '';
      if (REDUCED.matches || to < 2) { el.textContent = to + suffix; return; }
      var t0 = null, dur = 900 + Math.min(700, to * 4);
      function step(t) {
        if (t0 === null) t0 = t;
        var p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
        el.textContent = Math.round(to * e) + suffix;
        if (p < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
  }

  // A small burst of colour from an element (a solved question, a posted question, a finished study deck).
  function burst(from, n) {
    if (REDUCED.matches || !from || !from.getBoundingClientRect) return;
    var r = from.getBoundingClientRect();
    var layer = document.createElement('div');
    layer.className = 'ap-burst';
    layer.style.left = (r.left + r.width / 2) + 'px';
    layer.style.top = (r.top + r.height / 2) + 'px';
    var colours = ['var(--accent-green)', 'var(--color-gold-fill)', 'var(--accent-blue)', 'var(--accent-pink)', 'var(--accent-purple)'];
    for (var i = 0; i < (n || 26); i++) {
      var p = document.createElement('i');
      var a = Math.random() * Math.PI * 2, d = 50 + Math.random() * 90;
      p.style.setProperty('--x', Math.cos(a) * d + 'px');
      p.style.setProperty('--y', (Math.sin(a) * d - 30) + 'px');
      p.style.setProperty('--r', (Math.random() * 540 - 270) + 'deg');
      p.style.background = colours[i % colours.length];
      p.style.animationDelay = (Math.random() * 80) + 'ms';
      if (i % 3 === 0) p.style.borderRadius = '50%';
      layer.appendChild(p);
    }
    document.body.appendChild(layer);
    setTimeout(function () { layer.remove(); }, 1300);
  }

  // Reveal blocks as they scroll into view.
  function reveal(root) {
    var els = root.querySelectorAll('.ap-reveal:not(.is-in)');
    if (REDUCED.matches || !('IntersectionObserver' in window)) { els.forEach(function (el) { el.classList.add('is-in'); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.05 });
    els.forEach(function (el) { io.observe(el); });
  }

  // An .ics file so a session lands in the student's own calendar.
  function icsFor(s, courseName) {
    function stamp(d) { return new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
    function txt(v) { return String(v || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;'); }
    var end = s.ends_at || new Date(new Date(s.starts_at).getTime() + 3600e3).toISOString();
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LACMS//Ask the Pharma//EN', 'BEGIN:VEVENT',
      'UID:' + s.id + '@lacms-ask', 'DTSTAMP:' + stamp(new Date()), 'DTSTART:' + stamp(s.starts_at), 'DTEND:' + stamp(end),
      'SUMMARY:' + txt(s.title + ' (' + courseName + ')'),
      'DESCRIPTION:' + txt((s.description || '') + (s.host_name ? '\nHost: ' + s.host_name : '') + (s.join_url ? '\nJoin: ' + s.join_url : '')),
      'LOCATION:' + txt(s.location || s.join_url || 'Online'), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  }
  function download(name, text, type) {
    var blob = new Blob([text], { type: type || 'text/plain' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // Read an answer aloud (handy on a commute or for anyone who prefers listening).
  var speaking = null;
  function speak(text, btn) {
    if (!('speechSynthesis' in window)) return false;
    var synth = window.speechSynthesis;
    if (speaking === btn) { synth.cancel(); return true; }
    synth.cancel();
    var u = new SpeechSynthesisUtterance(plain(text));
    u.lang = 'en-GB';
    u.rate = 1.02;
    var voices = synth.getVoices().filter(function (v) { return /en-GB/i.test(v.lang); });
    if (voices.length) u.voice = voices[0];
    function done() { if (speaking === btn) speaking = null; if (btn) { btn.classList.remove('is-on'); btn.querySelector('span').textContent = 'Listen'; } }
    u.onend = done; u.onerror = done;
    if (speaking && speaking.classList) { speaking.classList.remove('is-on'); speaking.querySelector('span').textContent = 'Listen'; }
    speaking = btn;
    if (btn) { btn.classList.add('is-on'); btn.querySelector('span').textContent = 'Stop'; }
    synth.speak(u);
    return true;
  }

  // =====================================================================================================================
  // The portal
  // =====================================================================================================================
  function mount(panel, opts) {
    var C = opts.course;
    var slug = C.slug;
    var title = C.ask_title || 'Ask the Pharma';
    var topics = C.ask_topics || [];
    var toast = opts.toast || function () {};
    var base = '#course/' + slug + '/ask';
    var S = {
      section: 'home', portal: null, v138: null, stats: null, role: null, reports: [], library: null,
      libTopic: '', libQ: '', thread: null, threadId: null, destroyed: false, updates: 0, timers: [],
      feed: { filter: 'all', topic: '', sort: 'latest', q: '', offset: 0, rows: [], total: 0, loading: false, topIds: [] }
    };
    var wide = window.matchMedia('(min-width: 980px)');

    var NAV = [
      ['home', 'Home', I.home],
      ['questions', 'Questions', I.chat],
      ['library', 'Library', I.book],
      ['experts', 'Experts', I.users],
      ['live', 'Live', I.cal],
      ['desk', 'My desk', I.desk]
    ];

    panel.innerHTML =
      '<div class="ap" data-section="home">' +
        '<div class="ap-bar">' +
          '<a class="ap-logo" href="' + base + '" data-ap-nav="home" aria-label="' + esc(title) + ' home">' +
            '<span class="ap-logo-mark" aria-hidden="true"><svg viewBox="0 0 32 32"><g transform="rotate(-38 16 16)"><rect x="5" y="11" width="22" height="10" rx="5" class="ap-logo-a"/><path d="M16 11h6a5 5 0 0 1 0 10h-6z" class="ap-logo-b"/></g><circle cx="25" cy="7" r="2.2" class="ap-logo-c"/></svg></span>' +
            '<span class="ap-logo-text"><b>' + esc(title) + '</b><small>Pharmacy &middot; Lincoln</small></span>' +
          '</a>' +
          '<nav class="ap-nav" aria-label="' + esc(title) + '"><span class="ap-nav-ink" aria-hidden="true"></span>' + NAV.map(function (n) {
            return '<a href="' + base + (n[0] === 'home' ? '' : '/' + n[0]) + '" data-ap-nav="' + n[0] + '"' + (n[0] === 'live' ? ' data-ap-live-link' : '') + '>' + svg(n[2]) + '<span>' + n[1] + '</span>' +
              (n[0] === 'desk' ? '<b class="ap-nav-dot" data-ap-updates hidden></b>' : '') + (n[0] === 'live' ? '<b class="ap-nav-dot ap-nav-dot--live" data-ap-live-dot hidden></b>' : '') + '</a>';
          }).join('') + '</nav>' +
          '<div class="ap-bar-act">' +
            '<button type="button" class="ap-icon-btn" data-ap-search aria-label="Search questions and the Library" title="Search ( / )">' + svg(I.search) + '</button>' +
            '<button type="button" class="btn btn-primary ap-ask-btn" data-ap-ask>' + svg(I.plus) + '<span>Ask a question</span></button>' +
          '</div>' +
        '</div>' +
        '<div class="ap-stage" data-ap-stage>' +
          SECTIONS.map(function (s) { return '<section class="ap-view ap-view--' + s + '" data-ap-view="' + s + '"' + (s === 'home' ? '' : ' hidden') + '></section>'; }).join('') +
        '</div>' +
        '<button type="button" class="ap-fab" data-ap-ask aria-label="Ask a question">' + svg(I.plus) + '</button>' +
      '</div>';

    var root = panel.querySelector('.ap');
    var stage = panel.querySelector('[data-ap-stage]');
    var views = {};
    SECTIONS.forEach(function (s) { views[s] = panel.querySelector('[data-ap-view="' + s + '"]'); });

    function later(fn, ms) { var t = setTimeout(fn, ms); S.timers.push(t); return t; }

    // ---- Navigation ----------------------------------------------------------------------------------------------------
    function moveInk() {
      var nav = panel.querySelector('.ap-nav');
      var on = nav.querySelector('[data-ap-nav].is-on');
      var ink = nav.querySelector('.ap-nav-ink');
      if (!on) { ink.style.opacity = '0'; return; }
      ink.style.opacity = '1';
      ink.style.width = on.offsetWidth + 'px';
      ink.style.transform = 'translateX(' + on.offsetLeft + 'px)';
      if (nav.scrollWidth > nav.clientWidth) {
        var l = on.offsetLeft - nav.clientWidth / 2 + on.offsetWidth / 2;
        try { nav.scrollTo({ left: l, behavior: REDUCED.matches ? 'auto' : 'smooth' }); } catch (e) { nav.scrollLeft = l; }
      }
    }
    function show(section, keepScroll) {
      if (SECTIONS.indexOf(section) === -1) section = 'home';
      var changed = S.section !== section;
      S.section = section;
      root.setAttribute('data-section', section);
      SECTIONS.forEach(function (s) { views[s].hidden = s !== section; });
      panel.querySelectorAll('[data-ap-nav]').forEach(function (a) {
        var on = a.getAttribute('data-ap-nav') === section && a.closest('.ap-nav');
        a.classList.toggle('is-on', !!on);
        if (a.closest('.ap-nav')) { if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
      });
      moveInk();
      if (changed) {
        views[section].classList.remove('is-entering'); void views[section].offsetWidth; views[section].classList.add('is-entering');
        if (!keepScroll) {
          stage.scrollTop = 0;
          if (!wide.matches) { var top = root.getBoundingClientRect().top + window.pageYOffset - headerH() - 6; if (window.pageYOffset > top) window.scrollTo(0, Math.max(0, top)); }
        }
      }
      render(section);
    }
    function headerH() { var h = document.querySelector('.site-header'); return h ? h.offsetHeight : 0; }
    function nav(section, replace) {
      if (S.threadId && section !== 'questions') closeThread(false);
      opts.navigate(section === 'home' ? null : section, replace);
      show(section);
    }
    function render(section) {
      if (section === 'home') return paintHome();
      if (section === 'questions') return enterQuestions();
      if (section === 'library') return paintLibrary();
      if (section === 'experts') return paintExperts();
      if (section === 'live') return paintLive();
      if (section === 'desk') return paintDesk();
    }

    // ---- Data -------------------------------------------------------------------------------------------------------------
    function loadCore() {
      return Promise.all([
        supabaseClient.rpc('ask_stats', { p_course: slug }),
        supabaseClient.rpc('ask_answer_role', { p_slug: slug }),
        opts.isAdmin ? supabaseClient.rpc('ask_admin_reports', { p_course: slug }) : Promise.resolve({ data: [] }),
        supabaseClient.rpc('ask_portal', { p_course: slug })
      ]).then(function (res) {
        if (S.destroyed) return;
        S.stats = res[0].data || null;
        S.statsError = res[0].error || null;
        S.role = res[1].data || null;
        S.reports = res[2].data || [];
        if (res[3].error) { S.v138 = !missingFn(res[3].error) ? true : false; S.portal = null; }
        else { S.v138 = true; S.portal = res[3].data || null; }
        panel.querySelector('[data-ap-live-link]').hidden = !S.v138;
        paintLiveDot();
        if (!S.v138) return fallbackPortal();
      });
    }
    // Before migration 138: build what we can from the 136 functions.
    function fallbackPortal() {
      return supabaseClient.rpc('ask_feed', { p_course: slug, p_filter: 'all', p_sort: 'top', p_limit: 30 }).then(function (r) {
        if (S.destroyed) return;
        var rows = r.data || [];
        var byTopic = {};
        rows.forEach(function (q) { if (q.topic) { var t = byTopic[q.topic] = byTopic[q.topic] || { questions: 0, answered: 0 }; t.questions++; if (q.answer_count) t.answered++; } });
        S.portal = {
          fallback: true,
          topics: topics.map(function (t) { return { topic: t, questions: byTopic[t] ? byTopic[t].questions : null, answered: byTopic[t] ? byTopic[t].answered : null }; }),
          trending: rows.slice(0, 6).map(function (q) { return { id: q.id, body: q.body, topic: q.topic, status: q.status, answer_count: q.answer_count, metoo_count: q.metoo_count, created_at: q.created_at }; }),
          activity: [],
          experts: ((S.stats && S.stats.top) || []).map(function (p) { return { name: p.name, role: p.role, detail: p.detail, answers: p.answers, verified: p.stars }; }),
          weekly: [], sessions: [], me: null, can_host: false
        };
        S.fallbackPearls = rows.filter(function (q) { return q.top_answer && (q.top_answer.is_verified || q.top_answer.is_accepted); }).map(function (q) {
          var a = q.top_answer;
          return { question_id: q.id, question: q.body, topic: q.topic, answer_id: a.id, answer: a.body, author_name: a.author_name, author_role: a.author_role, author_detail: a.author_detail, is_verified: a.is_verified, is_accepted: a.is_accepted, helpful_count: a.helpful_count, answered_at: a.created_at, truncated: a.body.length >= 280 };
        });
      });
    }
    function loadLibrary(force) {
      if (S.library && !force) return Promise.resolve(S.library);
      if (S.v138 === false) { S.library = S.fallbackPearls || []; return Promise.resolve(S.library); }
      return supabaseClient.rpc('ask_library', { p_course: slug, p_limit: 100 }).then(function (r) {
        if (S.destroyed) return [];
        if (r.error) { if (missingFn(r.error)) { S.v138 = false; S.library = S.fallbackPearls || []; } else S.library = []; return S.library; }
        S.library = r.data || [];
        return S.library;
      });
    }
    function refreshPortal() {
      if (!S.v138) return Promise.resolve();
      return supabaseClient.rpc('ask_portal', { p_course: slug }).then(function (r) {
        if (S.destroyed || r.error) return;
        S.portal = r.data || S.portal;
        paintLiveDot();
      });
    }
    function upcoming() {
      var now = Date.now();
      return ((S.portal && S.portal.sessions) || []).filter(function (s) { return new Date(s.ends_at || new Date(s.starts_at).getTime() + 3600e3).getTime() > now; });
    }
    function paintLiveDot() {
      var dot = panel.querySelector('[data-ap-live-dot]');
      var soon = upcoming().filter(function (s) { return new Date(s.starts_at).getTime() - Date.now() < 7 * 864e5; });
      dot.hidden = !soon.length;
      moveInk();
    }
    function paintUpdates() {
      supabaseClient.rpc('ask_my_updates').then(function (r) {
        if (S.destroyed || r.error) return;
        var n = (r.data || []).filter(function (x) { return x.course_slug === slug; }).reduce(function (s, x) { return s + x.new_answers; }, 0);
        S.updates = n;
        panel.querySelectorAll('[data-ap-updates]').forEach(function (d) { d.hidden = !n; d.textContent = n ? String(n) : ''; });
        moveInk();
      });
    }

    // =====================================================================================================================
    // Home
    // =====================================================================================================================
    var EXAMPLES = ['How do I get faster at pharmacy calculations?', 'Hospital or community for my foundation year?', 'Best way to revise pharmacology mechanisms?', 'How do I handle the OSCE counselling station?', 'What careers are there in industry and regulation?', 'Which BNF sections should I know inside out?'];

    function heroArt() {
      return '<svg class="ap-hero-art" viewBox="0 0 640 360" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">' +
        '<defs>' +
          '<radialGradient id="apg1-' + slug + '" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="rgb(var(--green-light-rgb))" stop-opacity=".55"/><stop offset="1" stop-color="rgb(var(--green-light-rgb))" stop-opacity="0"/></radialGradient>' +
          '<radialGradient id="apg2-' + slug + '" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="rgb(var(--gold-rgb))" stop-opacity=".45"/><stop offset="1" stop-color="rgb(var(--gold-rgb))" stop-opacity="0"/></radialGradient>' +
          '<pattern id="apdots-' + slug + '" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.1" fill="currentColor" opacity=".22"/></pattern>' +
        '</defs>' +
        '<rect width="640" height="360" fill="url(#apdots-' + slug + ')"/>' +
        '<circle class="ap-orb ap-orb--1" cx="520" cy="90" r="150" fill="url(#apg1-' + slug + ')"/>' +
        '<circle class="ap-orb ap-orb--2" cx="400" cy="300" r="130" fill="url(#apg2-' + slug + ')"/>' +
        // A molecule: a benzene ring with side chains, slowly turning.
        '<g class="ap-mol" transform="translate(500 175)"><g class="ap-mol-spin"><animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="90s" repeatCount="indefinite"/>' +
          '<polygon points="0,-46 40,-23 40,23 0,46 -40,23 -40,-23" class="ap-bond"/>' +
          '<circle r="25" class="ap-bond ap-bond--soft"/>' +
          '<line x1="40" y1="-23" x2="78" y2="-46" class="ap-bond"/><line x1="0" y1="46" x2="0" y2="88" class="ap-bond"/><line x1="-40" y1="-23" x2="-78" y2="-46" class="ap-bond"/>' +
          '<line x1="78" y1="-46" x2="112" y2="-28" class="ap-bond"/>' +
          '<circle cx="0" cy="-46" r="6" class="ap-atom"/><circle cx="40" cy="-23" r="6" class="ap-atom"/><circle cx="40" cy="23" r="6" class="ap-atom"/><circle cx="0" cy="46" r="6" class="ap-atom"/><circle cx="-40" cy="23" r="6" class="ap-atom"/><circle cx="-40" cy="-23" r="6" class="ap-atom"/>' +
          '<circle cx="78" cy="-46" r="9" class="ap-atom ap-atom--o"/><circle cx="0" cy="88" r="9" class="ap-atom ap-atom--n"/><circle cx="-78" cy="-46" r="8" class="ap-atom ap-atom--o"/><circle cx="112" cy="-28" r="6" class="ap-atom"/>' +
        '</g></g>' +
        // Floating capsules and tablets.
        '<g transform="translate(330 70) rotate(-30)"><g class="ap-float ap-float--1"><rect x="-26" y="-10" width="52" height="20" rx="10" class="ap-cap-a"/><path d="M0 -10h16a10 10 0 0 1 0 20H0z" class="ap-cap-b"/></g></g>' +
        '<g transform="translate(600 300) rotate(24)"><g class="ap-float ap-float--2"><rect x="-20" y="-8" width="40" height="16" rx="8" class="ap-cap-a ap-cap-a--gold"/><path d="M0 -8h12a8 8 0 0 1 0 16H0z" class="ap-cap-b"/></g></g>' +
        '<g transform="translate(395 230)"><g class="ap-float ap-float--3"><circle r="13" class="ap-tab"/><line x1="-8" y1="0" x2="8" y2="0" class="ap-tab-line"/></g></g>' +
        '<g transform="translate(610 60)"><g class="ap-float ap-float--4"><circle r="9" class="ap-tab ap-tab--gold"/></g></g>' +
        '<g transform="translate(300 300) rotate(60)"><g class="ap-float ap-float--5"><rect x="-15" y="-6" width="30" height="12" rx="6" class="ap-cap-a ap-cap-a--blue"/><path d="M0 -6h9a6 6 0 0 1 0 12H0z" class="ap-cap-b"/></g></g>' +
        // A pulse line along the bottom.
        '<path class="ap-pulse" d="M0 330 H220 l14 -26 l14 46 l14 -62 l14 42 h18 l10 -12 l10 12 H640"/>' +
      '</svg>';
    }

    function paintHome() {
      var v = views.home;
      var s = S.stats || {};
      var p = S.portal;
      if (!S.stats && !S.statsError && !p) { v.innerHTML = homeSkeleton(); return; }
      if (S.statsError && !p) { v.innerHTML = '<div class="ap-empty">' + svg(I.chat) + '<p>' + esc(friendly(S.statsError)) + '</p></div>'; return; }
      var pct = s.questions ? Math.round((s.answered / s.questions) * 100) : 0;
      var lastAnswer = p && p.activity && p.activity.filter(function (a) { return a.kind === 'answer'; })[0];
      var experts = (p && p.experts) || [];
      var helpers = s.answerers || experts.length;
      var eyebrow = lastAnswer ? '<span class="ap-live"><i></i>Last answer ' + esc(agoLong(lastAnswer.at)) + '</span>' : '<span class="ap-live"><i></i>Open to every member</span>';
      if (helpers) eyebrow += '<span class="ap-eyebrow-sep" aria-hidden="true"></span><span>' + plural(helpers, 'person', 'people') + ' answering</span>';

      v.innerHTML =
        '<section class="ap-hero">' + heroArt() +
          '<div class="ap-hero-copy">' +
            '<p class="ap-eyebrow">' + eyebrow + '</p>' +
            '<h3 class="ap-hero-title">Ask a pharmacist.<br><em>Learn from every answer.</em></h3>' +
            '<p class="ap-hero-sub">Questions from Lincoln pharmacy students, answered by practising pharmacists, the committee and your course leads. Ask openly or anonymously.</p>' +
            '<form class="ap-askbox" data-ap-askbox role="search" autocomplete="off">' +
              svg(I.search, 'ap-askbox-icon') +
              '<label class="visually-hidden" for="ap-hero-q-' + slug + '">Search or ask a question</label>' +
              '<input id="ap-hero-q-' + slug + '" type="text" data-ap-hero-q placeholder="" aria-autocomplete="list" aria-controls="ap-instant-' + slug + '" aria-expanded="false">' +
              '<span class="ap-askbox-ph" data-ap-ph aria-hidden="true"></span>' +
              '<button type="submit" class="btn btn-primary">Ask</button>' +
              '<div class="ap-instant" id="ap-instant-' + slug + '" role="listbox" data-ap-instant hidden></div>' +
            '</form>' +
            '<div class="ap-prompts" aria-label="Popular starting points">' + ['Calculations speed', 'Foundation year', 'OSCE counselling', 'Careers in industry'].map(function (t) {
              return '<button type="button" data-ap-prompt="' + esc(t) + '">' + esc(t) + '</button>';
            }).join('') + '</div>' +
          '</div>' +
          '<div class="ap-hero-stats">' +
            '<div class="ap-stat ap-stat--ring">' + ring(pct / 100, '<span data-ap-count="' + pct + '" data-ap-suffix="%">0%</span>', 'answered', 'green') + '<span class="ap-stat-label">' + (s.unanswered ? plural(s.unanswered, 'question', 'questions') + ' waiting' : 'Nothing waiting') + '</span></div>' +
            '<div class="ap-stat"><b data-ap-count="' + (s.questions || 0) + '">0</b><span>questions asked</span></div>' +
            '<div class="ap-stat"><b>' + (s.median_hours != null ? esc(humanHours(s.median_hours)) : '&ndash;') + '</b><span>typical wait for a first answer</span></div>' +
            '<div class="ap-stat"><b data-ap-count="' + (s.resolved || 0) + '">0</b><span>marked as solved</span></div>' +
          '</div>' +
        '</section>' +

        (S.reports.length || S.role ? '<div class="ap-strip ap-reveal">' + answererStrip() + '</div>' : '') +

        '<div class="ap-grid ap-grid--2">' +
          '<section class="ap-card ap-card--live ap-reveal" data-ap-next-session>' + nextSessionHtml() + '</section>' +
          '<section class="ap-card ap-reveal"><header class="ap-card-head"><h4>' + svg(I.flame) + 'Happening now</h4><a href="' + base + '/questions" data-ap-nav="questions" class="ap-link">All questions' + svg(I.arrow) + '</a></header>' + activityHtml() + '</section>' +
        '</div>' +

        '<section class="ap-section ap-reveal"><header class="ap-section-head"><div><p class="ap-kicker">Browse</p><h4>Pick a topic</h4></div><a href="' + base + '/questions" data-ap-nav="questions" class="ap-link">Everything' + svg(I.arrow) + '</a></header>' +
          '<div class="ap-topics">' + topicsHtml() + '</div></section>' +

        ((p && p.trending && p.trending.length) ? '<section class="ap-section ap-reveal"><header class="ap-section-head"><div><p class="ap-kicker">Trending</p><h4>What people want answered</h4></div></header>' +
          '<div class="ap-trend">' + p.trending.slice(0, p.trending.length >= 6 ? 6 : p.trending.length >= 3 ? 3 : p.trending.length).map(trendCard).join('') + '</div></section>' : '') +

        '<section class="ap-section ap-reveal" data-ap-home-library>' + libraryTeaser() + '</section>' +

        '<div class="ap-grid ap-grid--2">' +
          '<section class="ap-card ap-reveal"><header class="ap-card-head"><h4>' + svg(I.users) + 'The people answering</h4><a href="' + base + '/experts" data-ap-nav="experts" class="ap-link">Meet them' + svg(I.arrow) + '</a></header>' + expertsStrip(experts) + '</section>' +
          '<section class="ap-card ap-reveal">' + pulseHtml() + '</section>' +
        '</div>' +

        '<section class="ap-how ap-reveal">' +
          '<div class="ap-how-step"><span>' + svg(I.chat) + '</span><h5>Ask</h5><p>Anything about your course, placements, exams or career. Go anonymous if you like. Add a topic so the right person sees it.</p></div>' +
          '<div class="ap-how-step"><span>' + svg(I.shield) + '</span><h5>Pharmacists answer</h5><p>Practising pharmacists, the committee and course leads reply. Other pharmacists verify answers so you know they\'re sound.</p></div>' +
          '<div class="ap-how-step"><span>' + svg(I.layers) + '</span><h5>Everyone learns</h5><p>Solved and verified answers join the Library, where you can study them as flashcards before exams.</p></div>' +
        '</section>' +
        '<p class="ap-fine">' + svg(I.info) + '<span>For learning, not personal medical advice. Never share patient details. If you\'re unwell, call NHS 111, or 999 in an emergency. Answers don\'t replace your university, the BNF or professional guidance.</span></p>';

      countUp(v);
      reveal(v);
      startPlaceholder();
      var art = v.querySelector('.ap-hero-art');
      if (art && REDUCED.matches && art.pauseAnimations) art.pauseAnimations();
      if (!S.library) loadLibrary().then(function () { var box = v.querySelector('[data-ap-home-library]'); if (box && S.section === 'home') { box.innerHTML = libraryTeaser(); } });
    }
    function homeSkeleton() {
      return '<div class="ap-hero ap-hero--skel"><div class="ap-hero-copy"><i></i><i></i><i></i><i></i></div></div><div class="ap-grid ap-grid--2"><div class="ap-card ap-skel"></div><div class="ap-card ap-skel"></div></div>';
    }
    function answererStrip() {
      var s = S.stats || {};
      var out = '';
      if (S.reports.length) out += '<a class="ap-pill-alert ap-pill-alert--warn" href="' + base + '/desk" data-ap-nav="desk">' + svg(I.flag) + '<span>' + plural(S.reports.length, 'report') + ' for the committee to review</span>' + svg(I.arrow) + '</a>';
      if (S.role) out += '<a class="ap-pill-alert" href="' + base + '/desk" data-ap-nav="desk">' + svg(I.inbox) + '<span>You answer here as <b>' + esc((ROLE[S.role] || {}).label || S.role) + '</b>. ' + (s.unanswered ? plural(s.unanswered, 'question is', 'questions are') + ' waiting.' : 'Nothing is waiting right now.') + '</span>' + svg(I.arrow) + '</a>';
      return out;
    }

    function nextSessionHtml() {
      if (!S.v138) {
        return '<header class="ap-card-head"><h4>' + svg(I.cal) + 'Live sessions</h4></header><div class="ap-live-empty">' + svg(I.video) + '<p>Live Q&amp;As with pharmacists are coming soon.</p></div>';
      }
      var next = upcoming()[0];
      var host = S.portal && S.portal.can_host;
      if (!next) {
        return '<header class="ap-card-head"><h4>' + svg(I.cal) + 'Live sessions</h4><a href="' + base + '/live" data-ap-nav="live" class="ap-link">' + (host ? 'Schedule' : 'Live page') + svg(I.arrow) + '</a></header>' +
          '<div class="ap-live-empty">' + svg(I.video) + '<p>No live Q&amp;A booked yet.' + (host ? ' Run one: students love a live clinic before exams.' : ' Follow the Live page: clinics are announced here.') + '</p>' +
          (host ? '<button type="button" class="btn btn-outline" data-ap-session-new>' + svg(I.plus) + 'Schedule a session</button>' : '') + '</div>';
      }
      var d = new Date(next.starts_at);
      var live = d.getTime() <= Date.now();
      return '<div class="ap-next">' +
        '<div class="ap-next-date"><small>' + esc(d.toLocaleDateString('en-GB', { weekday: 'short' })) + '</small><b>' + d.getDate() + '</b><small>' + esc(d.toLocaleDateString('en-GB', { month: 'short' })) + '</small></div>' +
        '<div class="ap-next-body">' +
          '<p class="ap-kicker">' + (live ? '<span class="ap-live"><i></i>Live now</span>' : 'Next live session &middot; <span data-ap-countdown="' + esc(next.starts_at) + '">' + countdown(next.starts_at) + '</span>') + '</p>' +
          '<h4>' + esc(next.title) + '</h4>' +
          '<p class="ap-next-meta">' + svg(I.clock) + esc(d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })) + (next.location ? ' &middot; ' + esc(next.location) : '') + (next.host_name ? ' &middot; with ' + esc(next.host_name) : '') + '</p>' +
          '<div class="ap-next-act">' + goingBtn(next) +
            '<button type="button" class="ap-act" data-ap-ics="' + esc(next.id) + '">' + svg(I.download) + '<span>Add to calendar</span></button>' +
            (next.join_url && (live || d.getTime() - Date.now() < 3600e3) ? '<a class="btn btn-primary" href="' + esc(next.join_url) + '" target="_blank" rel="noopener">' + svg(I.video) + 'Join</a>' : '') +
          '</div>' +
          (next.description ? '<p class="ap-next-desc">' + esc(clip(next.description, 220)) + '</p>' : '') +
        '</div></div>' +
        (upcoming().length > 1 ? '<div class="ap-also"><p class="ap-kicker">Also coming up</p><ul>' + upcoming().slice(1, 4).map(function (s) {
          return '<li><b>' + esc(new Date(s.starts_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })) + '</b><a href="' + base + '/live" data-ap-nav="live">' + esc(s.title) + '</a></li>';
        }).join('') + '</ul></div>' : '') +
        '<a href="' + base + '/live" data-ap-nav="live" class="ap-link ap-live-all">All sessions' + svg(I.arrow) + '</a>';
    }
    function goingBtn(s) {
      return '<button type="button" class="ap-act ap-act--going' + (s.i_going ? ' is-on' : '') + '" data-ap-going="' + esc(s.id) + '" aria-pressed="' + !!s.i_going + '">' + svg(s.i_going ? I.check : I.hand) + '<span>' + (s.i_going ? 'Going' : 'I\'m going') + (s.going ? ' &middot; ' + s.going : '') + '</span></button>';
    }
    function countdown(iso) {
      var ms = new Date(iso).getTime() - Date.now();
      if (ms <= 0) return 'starting now';
      var m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
      if (d) return 'in ' + d + 'd ' + h + 'h';
      if (h) return 'in ' + h + 'h ' + mm + 'm';
      return 'in ' + mm + 'm';
    }

    function activityHtml() {
      var items = (S.portal && S.portal.activity) || [];
      if (!items.length) {
        var rows = S.feed.rows.length ? S.feed.rows : [];
        if (!rows.length) return '<p class="ap-muted ap-pad">Questions and answers appear here as they happen.</p>';
      }
      return '<ol class="ap-activity">' + items.slice(0, 6).map(function (a, i) {
        var what;
        if (a.kind === 'answer') what = '<strong>' + esc(a.actor) + '</strong> ' + roleBadge(a.role) + ' answered';
        else if (a.kind === 'verify') what = '<strong>' + esc(a.actor || 'A pharmacist') + '</strong> verified an answer to';
        else if (a.kind === 'solved') what = 'Solved';
        else what = 'New question' + (a.topic ? ' in <strong>' + esc(a.topic) + '</strong>' : '');
        var icon = a.kind === 'answer' ? I.chat : a.kind === 'question' ? I.spark : I.check;
        return '<li style="--i:' + i + '"><span class="ap-activity-icon ap-activity-icon--' + esc(a.kind) + '">' + svg(icon) + '</span>' +
          '<a href="' + base + '/' + esc(a.question_id) + '" data-ap-open="' + esc(a.question_id) + '"><span class="ap-activity-what">' + what + '</span><span class="ap-activity-q">&ldquo;' + esc(clip(a.excerpt, 90)) + '&rdquo;</span></a>' +
          '<time datetime="' + esc(a.at) + '">' + esc(ago(a.at)) + '</time></li>';
      }).join('') + '</ol>';
    }

    function topicsHtml() {
      var list = (S.portal && S.portal.topics && S.portal.topics.length) ? S.portal.topics : topics.map(function (t) { return { topic: t, questions: null }; });
      if (!list.length) return '<p class="ap-muted">Topics appear once the committee sets them.</p>';
      var max = Math.max.apply(null, list.map(function (t) { return t.questions || 0; }).concat([1]));
      return list.map(function (t, i) {
        var look = topicLook(t.topic);
        var n = t.questions;
        var pc = n ? Math.round((t.answered / n) * 100) : 0;
        return '<button type="button" class="ap-topic-tile ap-hue--' + look.hue + '" data-ap-topic="' + esc(t.topic) + '" style="--i:' + i + ';--fill:' + (n ? Math.max(8, Math.round((n / max) * 100)) : 0) + '%">' +
          '<span class="ap-topic-icon">' + svg(look.icon) + '</span>' +
          '<span class="ap-topic-name">' + esc(t.topic) + '</span>' +
          '<span class="ap-topic-meta">' + (n == null ? 'Browse' : n ? plural(n, 'question') + ' &middot; ' + pc + '% answered' : 'Be the first to ask') + '</span>' +
          '<span class="ap-topic-bar" aria-hidden="true"><i></i></span>' +
        '</button>';
      }).join('');
    }

    function trendCard(q, i) {
      return '<a class="ap-trend-card" href="' + base + '/' + esc(q.id) + '" data-ap-open="' + esc(q.id) + '" style="--i:' + i + '">' +
        '<span class="ap-trend-rank">' + (i < 9 ? '0' : '') + (i + 1) + '</span>' +
        '<span class="ap-trend-top">' + topicTag(q.topic) + statusPill(q.status) + '</span>' +
        '<span class="ap-trend-body">' + esc(clip(q.body, 150)) + '</span>' +
        '<span class="ap-trend-meta"><span>' + svg(I.hand) + q.metoo_count + ' me too</span><span>' + svg(I.chat) + plural(q.answer_count, 'answer') + '</span><span>' + esc(ago(q.created_at)) + '</span></span>' +
      '</a>';
    }

    function libraryTeaser() {
      var lib = S.library || [];
      var head = '<header class="ap-section-head"><div><p class="ap-kicker">The Library</p><h4>Answers you can trust</h4></div>' +
        '<div class="ap-section-act">' + (lib.length >= 3 ? '<button type="button" class="btn btn-outline" data-ap-study>' + svg(I.layers) + 'Study as flashcards</button>' : '') + '<a href="' + base + '/library" data-ap-nav="library" class="ap-link">Open the Library' + svg(I.arrow) + '</a></div></header>';
      if (!S.library) return head + '<div class="ap-pearls"><div class="ap-pearl ap-skel"></div><div class="ap-pearl ap-skel"></div><div class="ap-pearl ap-skel"></div></div>';
      if (!lib.length) return head + '<div class="ap-callout">' + svg(I.book) + '<p>Answers that a pharmacist verifies, or that the asker marks as the one that solved it, are collected here. None yet: the first ones arrive with the first answers.</p></div>';
      return head + '<div class="ap-pearls">' + lib.slice(0, 3).map(pearlCard).join('') + '</div>';
    }

    function expertsStrip(list) {
      if (!list.length) return '<p class="ap-muted ap-pad">Pharmacists from the LACMS network, the committee and course leads answer here.</p>';
      return '<ul class="ap-faces">' + list.slice(0, 6).map(function (e, i) {
        return '<li style="--i:' + i + '">' + avatar(e.name, false, e.role, e.photo_url, 'md') + '<span><strong>' + esc(e.name) + '</strong><small>' + esc(e.headline || e.detail || (ROLE[e.role] || {}).label || '') + '</small></span>' +
          '<b title="Answers">' + (e.answers || 0) + '<small>answers</small></b></li>';
      }).join('') + '</ul>';
    }

    // One series (questions per week), so no legend: the title names it. Hover or focus a bar for its numbers.
    function pulseHtml() {
      var weeks = (S.portal && S.portal.weekly) || [];
      var head = '<header class="ap-card-head"><h4>' + svg(I.spark) + 'Questions per week</h4><span class="ap-muted">Last 12 weeks</span></header>';
      if (!weeks.length) return head + '<p class="ap-muted ap-pad">The weekly pulse appears once there\'s a little history.</p>';
      var max = Math.max.apply(null, weeks.map(function (w) { return w.questions; }).concat([1]));
      var total = weeks.reduce(function (s, w) { return s + w.questions; }, 0);
      var answers = weeks.reduce(function (s, w) { return s + w.answers; }, 0);
      var W = 300, H = 110, gap = 6, bw = (W - gap * (weeks.length - 1)) / weeks.length;
      var bars = weeks.map(function (w, i) {
        var h = w.questions ? Math.max(4, (w.questions / max) * (H - 14)) : 2;
        var x = i * (bw + gap), y = H - h;
        var label = 'Week of ' + new Date(w.week).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ': ' + plural(w.questions, 'question') + ', ' + plural(w.answers, 'answer');
        return '<g class="ap-bar-g" tabindex="0" role="img" aria-label="' + esc(label) + '" data-ap-tip="' + esc(label) + '">' +
          '<rect class="ap-bar-hit" x="' + (x - gap / 2) + '" y="0" width="' + (bw + gap) + '" height="' + H + '"/>' +
          '<path class="ap-bar' + (i === weeks.length - 1 ? ' is-now' : '') + '" style="--d:' + (i * 40) + 'ms" d="M' + x + ' ' + H + 'V' + (y + 4) + 'q0 -4 4 -4h' + (bw - 8) + 'q4 0 4 4V' + H + 'z"/></g>';
      }).join('');
      return head +
        '<div class="ap-pulse-nums"><span><b>' + total + '</b> questions</span><span><b>' + answers + '</b> answers</span></div>' +
        '<div class="ap-chart"><svg viewBox="0 0 ' + W + ' ' + (H + 2) + '" preserveAspectRatio="none" class="ap-chart-svg">' +
          '<line x1="0" x2="' + W + '" y1="' + (H + 1) + '" y2="' + (H + 1) + '" class="ap-chart-base"/>' + bars + '</svg>' +
          '<div class="ap-chart-tip" data-ap-chart-tip hidden></div>' +
          '<div class="ap-chart-x"><span>' + esc(new Date(weeks[0].week).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })) + '</span><span>This week</span></div>' +
        '</div>' +
        '<table class="visually-hidden"><caption>Questions and answers per week</caption><tr><th>Week of</th><th>Questions</th><th>Answers</th></tr>' + weeks.map(function (w) {
          return '<tr><td>' + esc(new Date(w.week).toLocaleDateString('en-GB')) + '</td><td>' + w.questions + '</td><td>' + w.answers + '</td></tr>';
        }).join('') + '</table>';
    }

    // Typewriter placeholder in the hero ask box. Stops while the box has focus or text.
    var phTimer = null;
    function startPlaceholder() {
      clearTimeout(phTimer);
      var box = views.home.querySelector('[data-ap-ph]');
      var input = views.home.querySelector('[data-ap-hero-q]');
      if (!box || !input) return;
      if (REDUCED.matches) { box.textContent = EXAMPLES[0]; return; }
      var ex = 0, ch = 0, dir = 1;
      function tick() {
        if (S.destroyed || !box.isConnected) return;
        if (document.activeElement === input || input.value) { box.textContent = ''; phTimer = setTimeout(tick, 600); return; }
        var t = EXAMPLES[ex];
        ch += dir;
        box.textContent = t.slice(0, ch);
        var wait = dir > 0 ? 38 + Math.random() * 40 : 18;
        if (dir > 0 && ch >= t.length) { dir = -1; wait = 2200; }
        else if (dir < 0 && ch <= 0) { dir = 1; ex = (ex + 1) % EXAMPLES.length; wait = 350; }
        phTimer = setTimeout(tick, wait);
      }
      tick();
    }

    // ---- Instant search (hero box and the search sheet share this) ------------------------------------------------------
    function instantSearch(q) {
      var calls = [supabaseClient.rpc('ask_feed', { p_course: slug, p_filter: 'all', p_search: q, p_sort: 'top', p_limit: 6 })];
      if (S.v138) calls.push(supabaseClient.rpc('ask_library', { p_course: slug, p_search: q, p_limit: 3 }));
      return Promise.all(calls).then(function (res) {
        var qs = (res[0].data || []);
        if (qs.length < 2) {
          // Try the strongest keyword too, so "calc speed" still finds "calculations under time pressure".
          var kw = keywords(q)[0];
          if (kw && kw !== q.toLowerCase()) return supabaseClient.rpc('ask_feed', { p_course: slug, p_filter: 'all', p_search: kw.slice(0, Math.max(4, kw.length - 2)), p_sort: 'top', p_limit: 6 }).then(function (r2) {
            var seen = {}; qs.forEach(function (x) { seen[x.id] = 1; });
            return { questions: qs.concat((r2.data || []).filter(function (x) { return !seen[x.id]; })).slice(0, 6), pearls: res[1] ? res[1].data || [] : [] };
          });
        }
        return { questions: qs, pearls: res[1] ? res[1].data || [] : [] };
      });
    }
    function instantHtml(q, r) {
      var html = '';
      if (r.pearls && r.pearls.length) html += '<p class="ap-instant-h">' + svg(I.book) + 'From the Library</p>' + r.pearls.map(function (p) {
        return '<a role="option" href="' + base + '/' + esc(p.question_id) + '" data-ap-open="' + esc(p.question_id) + '" class="ap-instant-row"><span class="ap-instant-badge ap-instant-badge--lib">' + svg(I.shield) + '</span><span><strong>' + esc(clip(p.question, 90)) + '</strong><small>' + esc(clip(plain(p.answer), 110)) + '</small></span></a>';
      }).join('');
      if (r.questions.length) html += '<p class="ap-instant-h">' + svg(I.chat) + 'Questions</p>' + r.questions.map(function (x) {
        return '<a role="option" href="' + base + '/' + esc(x.id) + '" data-ap-open="' + esc(x.id) + '" class="ap-instant-row"><span class="ap-instant-badge ap-instant-badge--' + esc(x.status) + '">' + svg(x.status === 'open' ? I.clock : I.check) + '</span><span><strong>' + esc(clip(x.body, 100)) + '</strong><small>' + (x.topic ? esc(x.topic) + ' &middot; ' : '') + plural(x.answer_count, 'answer') + '</small></span></a>';
      }).join('');
      if (!html) html = '<p class="ap-instant-none">Nobody has asked that yet.</p>';
      return html + '<button type="button" role="option" class="ap-instant-ask" data-ap-ask-with="' + esc(q) + '">' + svg(I.plus) + '<span>Ask &ldquo;' + esc(clip(q, 60)) + '&rdquo;</span><kbd>Enter</kbd></button>';
    }
    function wireInstant(input, list, onPick) {
      var t = null, seq = 0, idx = -1;
      function rows() { return Array.prototype.slice.call(list.querySelectorAll('[role="option"]')); }
      function mark() { rows().forEach(function (r, i) { r.classList.toggle('is-hot', i === idx); if (i === idx) r.scrollIntoView({ block: 'nearest' }); }); }
      function close() { list.hidden = true; input.setAttribute('aria-expanded', 'false'); idx = -1; }
      input.addEventListener('input', function () {
        clearTimeout(t);
        var q = input.value.trim();
        if (q.length < 3) { close(); return; }
        t = setTimeout(function () {
          var my = ++seq;
          list.hidden = false; input.setAttribute('aria-expanded', 'true');
          list.innerHTML = '<p class="ap-instant-none"><span class="ap-spin"></span>Searching&hellip;</p>';
          instantSearch(q).then(function (r) { if (my !== seq || S.destroyed) return; idx = -1; list.innerHTML = instantHtml(q, r); });
        }, 260);
      });
      input.addEventListener('keydown', function (e) {
        var rs = rows();
        if (e.key === 'ArrowDown' && rs.length) { e.preventDefault(); idx = Math.min(rs.length - 1, idx + 1); mark(); }
        else if (e.key === 'ArrowUp' && rs.length) { e.preventDefault(); idx = Math.max(0, idx - 1); mark(); }
        else if (e.key === 'Escape') { close(); }
        else if (e.key === 'Enter' && idx >= 0 && rs[idx]) { e.preventDefault(); rs[idx].click(); }
      });
      document.addEventListener('click', function outside(e) {
        if (!list.isConnected) { document.removeEventListener('click', outside); return; }
        if (!list.hidden && !list.contains(e.target) && e.target !== input) close();
      });
      list.addEventListener('click', function (e) {
        var a = e.target.closest('[data-ap-ask-with]');
        if (a) { e.preventDefault(); close(); onPick(a.getAttribute('data-ap-ask-with')); }
        else if (e.target.closest('[data-ap-open]')) close();
      });
      return close;
    }

    // The search sheet: "/" anywhere in the portal, or the search button.
    function openSearch() {
      var wrap = document.createElement('div');
      wrap.className = 'ap-modal ap-modal--search';
      wrap.innerHTML = '<div class="ap-sheet ap-sheet--search" role="dialog" aria-modal="true" aria-label="Search">' +
        '<div class="ap-search-row">' + svg(I.search) + '<input type="text" placeholder="Search questions and the Library" aria-label="Search" data-ap-sq aria-controls="ap-sq-list" aria-expanded="false" autocomplete="off"><kbd>Esc</kbd></div>' +
        '<div class="ap-instant ap-instant--sheet" id="ap-sq-list" role="listbox" data-ap-sq-list hidden></div>' +
        '<div class="ap-search-jump"><p class="ap-instant-h">Go to</p>' + NAV.map(function (n) {
          return '<a href="' + base + (n[0] === 'home' ? '' : '/' + n[0]) + '" data-ap-nav="' + n[0] + '"' + (n[0] === 'live' && !S.v138 ? ' hidden' : '') + '>' + svg(n[2]) + '<span>' + n[1] + '</span></a>';
        }).join('') + '</div></div>';
      document.body.appendChild(wrap);
      document.body.classList.add('ap-modal-open');
      var input = wrap.querySelector('[data-ap-sq]');
      var list = wrap.querySelector('[data-ap-sq-list]');
      function close() { wrap.classList.add('is-leaving'); setTimeout(function () { wrap.remove(); if (!document.querySelector('.ap-modal')) document.body.classList.remove('ap-modal-open'); }, 160); document.removeEventListener('keydown', onKey); }
      function onKey(e) { if (e.key === 'Escape') close(); }
      document.addEventListener('keydown', onKey);
      wireInstant(input, list, function (q) { close(); openComposer(q); });
      input.addEventListener('input', function () { wrap.querySelector('.ap-search-jump').hidden = input.value.trim().length >= 3; });
      wrap.addEventListener('click', function (e) {
        if (e.target === wrap) { close(); return; }
        var o = e.target.closest('[data-ap-open]');
        if (o) { e.preventDefault(); close(); open(o.getAttribute('data-ap-open')); return; }
        var n = e.target.closest('[data-ap-nav]');
        if (n) { e.preventDefault(); close(); nav(n.getAttribute('data-ap-nav')); }
      });
      setTimeout(function () { input.focus(); }, 30);
    }

    // =====================================================================================================================
    // Questions: the feed, and one question open beside it
    // =====================================================================================================================
    var FILTERS = [['all', 'All'], ['unanswered', 'Unanswered'], ['answered', 'Answered'], ['resolved', 'Solved'], ['following', 'Following'], ['mine', 'Mine']];
    views.questions.innerHTML =
      '<div class="ap-q" data-view="feed">' +
        '<div class="ap-q-main" data-ap-qmain>' +
          '<div class="ap-q-head">' +
            '<button type="button" class="ap-fakeask" data-ap-ask>' + svg(I.chat) + '<span>What would you like to ask the pharmacists?</span><kbd>Ask</kbd></button>' +
            '<div class="ap-seg" role="tablist" aria-label="Show">' + FILTERS.map(function (f) {
              return '<button type="button" role="tab" data-ap-filter="' + f[0] + '" aria-selected="' + (f[0] === 'all') + '" class="' + (f[0] === 'all' ? 'is-on' : '') + '">' + f[1] + (f[0] === 'following' ? '<b class="ap-nav-dot" data-ap-updates hidden></b>' : '') + '</button>';
            }).join('') + '</div>' +
            '<div class="ap-filter-row">' +
              '<label class="ap-search">' + svg(I.search) + '<input type="search" placeholder="Search questions" data-ap-q aria-label="Search questions"></label>' +
              (topics.length ? '<select data-ap-topic-sel aria-label="Topic"><option value="">All topics</option>' + topics.map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('') + '</select>' : '') +
              '<select data-ap-sort aria-label="Sort"><option value="latest">Newest</option><option value="active">Recent activity</option><option value="top">Most &ldquo;me too&rdquo;</option><option value="oldest">Oldest first</option></select>' +
            '</div>' +
          '</div>' +
          '<div class="ap-feed" data-ap-feed-wrap>' +
            '<button type="button" class="ap-newpill" data-ap-newpill hidden>' + svg(I.up) + '<span></span></button>' +
            '<div data-ap-feed></div>' +
            '<div class="ap-more" data-ap-more hidden><button type="button" class="btn btn-outline">Load more</button></div>' +
          '</div>' +
        '</div>' +
        '<aside class="ap-q-aside" data-ap-aside></aside>' +
      '</div>';
    var qRoot = views.questions.querySelector('.ap-q');
    var feedEl = views.questions.querySelector('[data-ap-feed]');
    var aside = views.questions.querySelector('[data-ap-aside]');
    var F = S.feed;
    var feedLoaded = false;

    function enterQuestions() {
      syncFilterUi();
      if (!feedLoaded) { feedLoaded = true; loadFeed(true); }
      if (!S.threadId) paintReader();
    }
    function syncFilterUi() {
      views.questions.querySelectorAll('[data-ap-filter]').forEach(function (b) {
        var on = b.getAttribute('data-ap-filter') === F.filter;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      var ts = views.questions.querySelector('[data-ap-topic-sel]');
      if (ts) ts.value = F.topic;
      views.questions.querySelector('[data-ap-sort]').value = F.sort;
    }
    function setFilter(f) { F.filter = f; syncFilterUi(); }

    function cardHtml(q, i) {
      var anon = q.is_anonymous && !q.author_name;
      var who = anon ? 'Anonymous student' : (q.is_mine ? 'You' : q.author_name);
      var preview = '';
      if (q.top_answer) {
        var a = q.top_answer;
        preview = '<div class="ap-preview' + (a.is_accepted ? ' is-accepted' : a.is_verified ? ' is-verified' : '') + '">' +
          '<div class="ap-preview-head">' + avatar(a.author_name, false, a.author_role, null, 'xs') + '<strong>' + esc(a.author_name) + '</strong>' + roleBadge(a.author_role) +
            (a.is_accepted ? '<span class="ap-mark ap-mark--solved">' + svg(I.check) + 'Solved it</span>' : a.is_verified ? '<span class="ap-mark ap-mark--verified">' + svg(I.shield) + 'Verified</span>' : '') + '</div>' +
          '<p>' + esc(clip(plain(a.body), 220)) + '</p>' +
          (q.answer_count > 1 ? '<span class="ap-preview-more">+' + plural(q.answer_count - 1, 'more answer') + '</span>' : '') +
        '</div>';
      }
      return '<article class="ap-qcard' + (q.is_pinned ? ' is-pinned' : '') + (q.is_hidden ? ' is-hidden' : '') + (S.threadId === q.id ? ' is-active' : '') + '" data-ap-id="' + esc(q.id) + '" tabindex="0" style="--i:' + (i || 0) + '" aria-label="Question: ' + esc(clip(q.body, 80)) + '">' +
        '<header class="ap-qcard-head">' + avatar(q.author_name || who, anon, null, null, 'sm') +
          '<span class="ap-who"><strong>' + esc(who) + '</strong>' + (!anon && q.author_detail ? '<span>' + esc(q.author_detail) + '</span>' : '') + '<time datetime="' + esc(q.created_at) + '" title="' + esc(fullDate(q.created_at)) + '">' + esc(ago(q.created_at)) + '</time></span>' +
          statusPill(q.status) + '</header>' +
        '<div class="ap-tags">' + (q.is_pinned ? '<span class="ap-tag ap-tag--pin">' + svg(I.pin) + 'Pinned</span>' : '') + topicTag(q.topic) + (q.is_locked ? '<span class="ap-tag">' + svg(I.lock) + 'Closed</span>' : '') + (q.is_hidden ? '<span class="ap-tag ap-tag--warn">' + svg(I.eyeoff) + 'Hidden</span>' : '') + (q.new_answers ? '<span class="ap-tag ap-tag--new">' + plural(q.new_answers, 'new reply', 'new replies') + '</span>' : '') + '</div>' +
        '<p class="ap-qcard-body">' + esc(q.body) + '</p>' +
        preview +
        '<footer class="ap-actions">' +
          '<button type="button" class="ap-act" data-ap-open="' + esc(q.id) + '" aria-label="' + plural(q.answer_count, 'answer') + '">' + svg(I.chat) + '<span>' + q.answer_count + '</span></button>' +
          (q.is_mine ? '<span class="ap-act ap-act--static" title="People who want this answered too">' + svg(I.hand) + '<span>' + q.metoo_count + '</span></span>'
            : '<button type="button" class="ap-act ap-act--metoo' + (q.i_metoo ? ' is-on' : '') + '" data-ap-metoo="' + esc(q.id) + '" aria-pressed="' + q.i_metoo + '" title="I want to know this too">' + svg(I.hand) + '<span>Me too' + (q.metoo_count ? ' &middot; ' + q.metoo_count : '') + '</span></button>') +
          '<button type="button" class="ap-act' + (q.i_follow ? ' is-on' : '') + '" data-ap-follow="' + esc(q.id) + '" aria-pressed="' + q.i_follow + '">' + svg(I.bell) + '<span>' + (q.i_follow ? 'Following' : 'Follow') + '</span></button>' +
          '<button type="button" class="ap-act ap-act--icon" data-ap-share="' + esc(q.id) + '" aria-label="Share link">' + svg(I.share) + '</button>' +
        '</footer>' +
      '</article>';
    }
    function emptyHtml() {
      var msg = {
        all: F.q || F.topic ? 'No questions match that yet.' : 'No questions yet. Be the first to ask: someone else is probably wondering too.',
        unanswered: 'Every question has an answer. Nice.',
        answered: 'No answered questions yet.',
        resolved: 'Nothing marked as solved yet.',
        following: 'You aren\'t following any questions. Tap Follow (or Me too) to get a badge when one is answered.',
        mine: 'You haven\'t asked anything yet.'
      }[F.filter] || 'Nothing here.';
      return '<div class="ap-empty">' + emptyArt() + '<p>' + esc(msg) + '</p>' + ((F.filter === 'all' || F.filter === 'mine') ? '<button type="button" class="btn btn-primary" data-ap-ask' + (F.q ? ' data-ap-ask-with="' + esc(F.q) + '"' : '') + '>' + svg(I.plus) + 'Ask a question</button>' : '') + '</div>';
    }
    function emptyArt() {
      return '<svg class="ap-empty-art" viewBox="0 0 120 90" aria-hidden="true"><rect x="14" y="16" width="70" height="46" rx="12" class="ap-ea-1"/><path d="M28 62v14l14-14" class="ap-ea-1"/><rect x="44" y="30" width="62" height="40" rx="12" class="ap-ea-2"/><path d="M92 70v12l-12-12" class="ap-ea-2"/><circle cx="62" cy="50" r="3" class="ap-ea-dot"/><circle cx="75" cy="50" r="3" class="ap-ea-dot"/><circle cx="88" cy="50" r="3" class="ap-ea-dot"/></svg>';
    }
    function skeleton(n) { return new Array((n || 4) + 1).join('<div class="ap-qcard ap-qcard--skel" aria-hidden="true"><i></i><i></i><i></i></div>'); }

    function loadFeed(reset) {
      if (reset) { F.offset = 0; F.rows = []; feedEl.innerHTML = skeleton(); }
      F.loading = true;
      return supabaseClient.rpc('ask_feed', {
        p_course: slug, p_filter: F.filter, p_topic: F.topic || null, p_search: F.q || null, p_sort: F.sort, p_limit: PAGE, p_offset: F.offset
      }).then(function (r) {
        F.loading = false;
        if (S.destroyed) return;
        if (r.error) { feedEl.innerHTML = '<div class="ap-empty"><p>' + esc(friendly(r.error)) + '</p></div>'; return; }
        var rows = r.data || [];
        var start = F.rows.length;
        F.rows = F.rows.concat(rows);
        F.total = rows.length ? Number(rows[0].total_count) : (reset ? 0 : F.total);
        F.offset = F.rows.length;
        if (reset) { F.topIds = F.rows.slice(0, 5).map(function (x) { return x.id; }); hideNewPill(); }
        if (reset || !start) feedEl.innerHTML = F.rows.length ? F.rows.map(cardHtml).join('') : emptyHtml();
        else feedEl.insertAdjacentHTML('beforeend', rows.map(function (q, i) { return cardHtml(q, i); }).join(''));
        views.questions.querySelector('[data-ap-more]').hidden = F.rows.length >= F.total;
      });
    }
    function updateRow(id, patch) {
      F.rows.forEach(function (q) { if (q.id === id) Object.keys(patch).forEach(function (k) { q[k] = patch[k]; }); });
      var el = feedEl.querySelector('[data-ap-id="' + id + '"]');
      var q = F.rows.filter(function (x) { return x.id === id; })[0];
      if (el && q) { var tmp = document.createElement('div'); tmp.innerHTML = cardHtml(q, 0); tmp.firstChild.style.animation = 'none'; el.parentNode.replaceChild(tmp.firstChild, el); }
    }

    function hideNewPill() { views.questions.querySelector('[data-ap-newpill]').hidden = true; }
    function poll() {
      if (S.destroyed || document.hidden) return;
      if (S.section === 'questions' && F.filter === 'all' && F.sort === 'latest' && !F.q && !F.topic && feedLoaded) {
        supabaseClient.rpc('ask_feed', { p_course: slug, p_filter: 'all', p_sort: 'latest', p_limit: 5 }).then(function (r) {
          if (S.destroyed || r.error) return;
          var fresh = (r.data || []).filter(function (q) { return !q.is_pinned && F.topIds.indexOf(q.id) === -1 && !F.rows.some(function (x) { return x.id === q.id; }); });
          if (fresh.length) {
            var pill = views.questions.querySelector('[data-ap-newpill]');
            pill.querySelector('span').textContent = plural(fresh.length, 'new question');
            pill.hidden = false;
          }
        });
      }
      if (S.threadId && S.thread) {
        var box = aside.querySelector('[data-ap-reply] textarea');
        if (!box || !box.value.trim()) loadThread(S.threadId, true);
      }
      paintUpdates();
    }
    var pollTimer = setInterval(poll, POLL_MS);
    function onVisible() { if (!document.hidden) poll(); }
    document.addEventListener('visibilitychange', onVisible);

    // The right-hand side when no question is open (desktop).
    function paintReader() {
      var s = S.stats || {};
      var top = (S.portal && S.portal.experts && S.portal.experts.length ? S.portal.experts : (s.top || [])).slice(0, 4);
      aside.innerHTML = '<div class="ap-reader">' +
        '<div class="ap-reader-hero">' + emptyArt() + '<h4>Pick a question to read it here</h4><p>Or ask your own. A pharmacist usually replies within ' + (s.median_hours != null ? esc(humanHours(s.median_hours)) : 'a day or two') + '.</p>' +
          '<button type="button" class="btn btn-primary" data-ap-ask>' + svg(I.plus) + 'Ask a question</button></div>' +
        (S.role ? '<section class="ap-card ap-card--accent"><h4>' + svg(I.shield) + 'You answer here as ' + esc((ROLE[S.role] || {}).label || S.role) + '</h4><p>' + (s.unanswered ? plural(s.unanswered, 'question is', 'questions are') + ' waiting for an answer.' : 'Nothing is waiting right now.') + '</p>' + (s.unanswered ? '<button type="button" class="btn btn-outline" data-ap-queue>Answer the oldest first</button>' : '') + '</section>' : '') +
        '<section class="ap-card"><h4>' + svg(I.info) + 'What the marks mean</h4><ul class="ap-legend">' +
          '<li><span class="ap-mark ap-mark--verified">' + svg(I.shield) + 'Verified</span><span>Another pharmacist or the committee checked it.</span></li>' +
          '<li><span class="ap-mark ap-mark--solved">' + svg(I.check) + 'Solved it</span><span>The person who asked says this answered it.</span></li>' +
          '<li>' + roleBadge('pharmacist') + '<span>A practising pharmacist from the LACMS network.</span></li>' +
        '</ul></section>' +
        (top.length ? '<section class="ap-card"><h4>' + svg(I.trophy) + 'Most helpful</h4><ol class="ap-leaders">' + top.map(function (p, i) {
          return '<li><span class="ap-leader-n">' + (i + 1) + '</span>' + avatar(p.name, false, p.role, p.photo_url, 'sm') + '<span><strong>' + esc(p.name) + '</strong><small>' + esc(p.detail || (ROLE[p.role] || {}).label || '') + '</small></span><b>' + p.answers + '</b></li>';
        }).join('') + '</ol></section>' : '') +
      '</div>';
    }

    // ---- One question ------------------------------------------------------------------------------------------------
    function open(id) {
      if (!id) return;
      if (S.section !== 'questions') show('questions', false);
      opts.navigate(id);
      showThread(id);
    }
    function showThread(id) {
      S.threadId = id;
      qRoot.setAttribute('data-view', 'thread');
      if (!wide.matches) document.body.classList.add('ap-sheet-open');
      feedEl.querySelectorAll('.ap-qcard').forEach(function (el) { el.classList.toggle('is-active', el.getAttribute('data-ap-id') === id); });
      aside.innerHTML = '<div class="ap-thread"><div class="ap-thread-bar"><button type="button" class="ap-back" data-ap-close>' + svg(I.back) + '<span>Back</span></button></div><div class="ap-thread-scroll"><div class="ap-qcard ap-qcard--skel"><i></i><i></i><i></i></div></div></div>';
      loadThread(id, false);
    }
    function closeThread(push) {
      S.threadId = null; S.thread = null;
      qRoot.setAttribute('data-view', 'feed');
      document.body.classList.remove('ap-sheet-open');
      if (speaking) window.speechSynthesis.cancel();
      feedEl.querySelectorAll('.ap-qcard.is-active').forEach(function (el) { el.classList.remove('is-active'); });
      paintReader();
      if (push) opts.navigate('questions');
    }
    function loadThread(id, quiet) {
      return supabaseClient.rpc('ask_thread', { p_question: id }).then(function (r) {
        if (S.destroyed || S.threadId !== id) return;
        if (r.error || !r.data) {
          aside.innerHTML = '<div class="ap-thread"><div class="ap-thread-bar"><button type="button" class="ap-back" data-ap-close>' + svg(I.back) + '<span>Back</span></button></div><div class="ap-empty">' + emptyArt() + '<p>' + esc(r.error ? friendly(r.error) : 'That question isn\'t available. It may have been removed.') + '</p></div></div>';
          return;
        }
        var scroller = aside.querySelector('.ap-thread-scroll');
        var keep = quiet && scroller ? scroller.scrollTop : 0;
        var draft = aside.querySelector('[data-ap-reply] textarea');
        S.thread = r.data;
        paintThread(quiet);
        if (quiet) { var sc = aside.querySelector('.ap-thread-scroll'); if (sc) sc.scrollTop = keep; }
        if (draft && draft === document.activeElement) { var nb = aside.querySelector('[data-ap-reply] textarea'); if (nb) nb.focus(); }
        var q = r.data.question;
        updateRow(id, { answer_count: q.answer_count, metoo_count: q.metoo_count, i_metoo: q.i_metoo, i_follow: q.i_follow, status: q.status, new_answers: 0, is_pinned: q.is_pinned, is_locked: q.is_locked, is_hidden: q.is_hidden });
        if (q.i_follow) supabaseClient.rpc('ask_mark_seen', { p_question: id }).then(function () { paintUpdates(); if (opts.onSeen) opts.onSeen(); });
      });
    }

    function answerHtml(a, q, me, i) {
      var anon = a.author_role === 'asker' && !a.author_name;
      var who = anon ? 'Anonymous student' : (a.is_mine ? 'You' : a.author_name);
      var tools = [];
      if (!a.is_mine && a.author_role !== 'asker' && !a.is_hidden) tools.push('<button type="button" class="ap-act' + (a.i_helpful ? ' is-on' : '') + '" data-ap-helpful="' + esc(a.id) + '" aria-pressed="' + a.i_helpful + '">' + svg(I.thumb) + '<span>Helpful' + (a.helpful_count ? ' &middot; ' + a.helpful_count : '') + '</span></button>');
      else if (a.helpful_count) tools.push('<span class="ap-act ap-act--static">' + svg(I.thumb) + '<span>' + a.helpful_count + ' found this helpful</span></span>');
      if ((q.is_mine || me.is_admin) && a.author_role !== 'asker' && !a.is_hidden) tools.push('<button type="button" class="ap-act ap-act--solve' + (a.is_accepted ? ' is-on' : '') + '" data-ap-accept="' + esc(a.id) + '">' + svg(I.check) + '<span>' + (a.is_accepted ? 'Solved it' : 'This solved it') + '</span></button>');
      if (me.can_verify && a.author_role !== 'asker' && (!a.is_mine || me.is_admin)) tools.push('<button type="button" class="ap-act ap-act--verify' + (a.is_verified ? ' is-on' : '') + '" data-ap-verify="' + esc(a.id) + '">' + svg(I.shield) + '<span>' + (a.is_verified ? 'Verified' : 'Verify') + '</span></button>');
      if ('speechSynthesis' in window && a.author_role !== 'asker' && a.body.length > 60) tools.push('<button type="button" class="ap-act ap-act--listen" data-ap-listen="' + esc(a.id) + '">' + svg(I.speak) + '<span>Listen</span></button>');
      var menu = [];
      if (a.is_mine) { menu.push(['edit-a', a.id, 'Edit']); menu.push(['delete-a', a.id, 'Delete']); }
      if (me.is_admin && !a.is_mine) { menu.push([a.is_hidden ? 'unhide-a' : 'hide-a', a.id, a.is_hidden ? 'Show again' : 'Hide']); menu.push(['delete-a', a.id, 'Delete']); }
      if (!a.is_mine) menu.push(['report-a', a.id, 'Report']);
      return '<article class="ap-answer' + (a.is_accepted ? ' is-accepted' : '') + (a.is_verified ? ' is-verified' : '') + (a.is_hidden ? ' is-hidden' : '') + (a.author_role === 'asker' ? ' is-asker' : '') + '" data-ap-aid="' + esc(a.id) + '" style="--i:' + (i || 0) + '">' +
        (a.is_accepted ? '<div class="ap-answer-ribbon">' + svg(I.check) + 'Marked as the answer</div>' : '') +
        '<header class="ap-answer-head">' + avatar(a.author_name || who, anon, a.author_role) +
          '<span class="ap-who"><strong>' + esc(who) + '</strong>' + roleBadge(a.author_role) + (a.author_detail && !anon ? '<span>' + esc(a.author_detail) + '</span>' : '') +
          '<time datetime="' + esc(a.created_at) + '" title="' + esc(fullDate(a.created_at)) + '">' + esc(ago(a.created_at)) + (a.edited_at ? ' &middot; edited' : '') + '</time></span>' +
          menuHtml(menu) + '</header>' +
        (a.is_verified ? '<p class="ap-answer-verified">' + svg(I.shield) + 'Verified' + (a.verified_by_name ? ' by ' + esc(a.verified_by_name) : '') + '</p>' : '') +
        (a.is_hidden ? '<p class="ap-hidden-note">' + svg(I.eyeoff) + 'Hidden by the committee. Only you' + (me.is_admin ? ' and the committee' : '') + ' can see this.</p>' : '') +
        '<div class="ap-prose">' + md(a.body) + '</div>' +
        (a.reference_url ? '<a class="ap-ref" href="' + esc(a.reference_url) + '" target="_blank" rel="noopener nofollow">' + svg(I.link) + '<span>Source: ' + esc(hostOf(a.reference_url)) + '</span>' + svg(I.arrow) + '</a>' : '') +
        (tools.length ? '<footer class="ap-actions">' + tools.join('') + '</footer>' : '') +
      '</article>';
    }
    function menuHtml(items) {
      if (!items.length) return '';
      return '<span class="ap-menu"><button type="button" class="ap-menu-btn" data-ap-menu aria-haspopup="true" aria-expanded="false" aria-label="More">' + svg(I.more) + '</button>' +
        '<span class="ap-menu-list" role="menu" hidden>' + items.map(function (it) { return '<button type="button" role="menuitem" data-ap-do="' + it[0] + '" data-ap-target="' + esc(it[1]) + '"' + (/delete|hide|report/.test(it[0]) ? ' class="is-danger"' : '') + '>' + esc(it[2]) + '</button>'; }).join('') + '</span></span>';
    }
    function toolbarHtml() {
      return '<div class="ap-tools" role="toolbar" aria-label="Formatting">' +
        '<button type="button" data-ap-fmt="bold" aria-label="Bold" title="Bold">' + svg(I.bold) + '</button>' +
        '<button type="button" data-ap-fmt="italic" aria-label="Italic" title="Italic">' + svg(I.italic) + '</button>' +
        '<button type="button" data-ap-fmt="list" aria-label="Bulleted list" title="Bulleted list">' + svg(I.list) + '</button>' +
        '<button type="button" data-ap-fmt="olist" aria-label="Numbered list" title="Numbered list">' + svg(I.olist) + '</button>' +
        '<button type="button" data-ap-fmt="preview" aria-pressed="false" class="ap-tools-preview">' + svg(I.eye) + '<span>Preview</span></button>' +
      '</div>';
    }
    function applyFormat(ta, kind) {
      var s = ta.selectionStart, e = ta.selectionEnd, v = ta.value, sel = v.slice(s, e);
      var wrap = kind === 'bold' ? '**' : kind === 'italic' ? '*' : null;
      if (wrap) {
        var inner = sel || (kind === 'bold' ? 'bold text' : 'italic text');
        ta.value = v.slice(0, s) + wrap + inner + wrap + v.slice(e);
        ta.setSelectionRange(s + wrap.length, s + wrap.length + inner.length);
      } else {
        var ls = v.lastIndexOf('\n', s - 1) + 1;
        var block = v.slice(ls, e) || '';
        var n = 0;
        var lines = block.split('\n').map(function (l) { n++; return (kind === 'list' ? '- ' : n + '. ') + l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ''); });
        var out = lines.join('\n');
        ta.value = v.slice(0, ls) + out + v.slice(e);
        ta.setSelectionRange(ls + out.length, ls + out.length);
      }
      ta.focus();
      ta.dispatchEvent(new Event('input'));
    }

    function paintThread(quiet) {
      var t = S.thread, q = t.question, me = t.me, answers = t.answers || [];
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
      if (q.is_locked && !me.is_admin) replyBox = '<p class="ap-note">' + svg(I.lock) + '<span>This question is closed to new answers.</span></p>';
      else if (me.can_reply) {
        var asAsker = !me.answer_role;
        replyBox = '<form class="ap-reply" data-ap-reply>' +
          '<label for="ap-reply-' + esc(q.id) + '">' + (asAsker ? 'Add a follow-up or say thanks' : 'Your answer <span>as ' + esc((ROLE[me.answer_role] || {}).label || '') + '</span>') + '</label>' +
          (asAsker ? '' : toolbarHtml()) +
          '<textarea id="ap-reply-' + esc(q.id) + '" name="body" rows="2" maxlength="' + MAX_A + '" placeholder="' + (asAsker ? 'Add more detail, or tell them it helped' : 'Explain it the way you would to a student on placement. Lists and **bold** work. Cite a source if you can.') + '"></textarea>' +
          '<div class="ap-prose ap-reply-preview" data-ap-preview hidden></div>' +
          (asAsker ? '' : '<input type="text" inputmode="url" autocomplete="url" name="ref" placeholder="Source link (optional): BNF, NICE CKS, a paper..." maxlength="500">') +
          '<div class="ap-reply-foot"><small data-ap-reply-count></small><kbd class="ap-kbd-hint">Ctrl + Enter</kbd><button type="submit" class="btn btn-primary" disabled>' + (asAsker ? 'Post' : 'Post answer') + '</button></div>' +
        '</form>';
      } else {
        replyBox = '<p class="ap-note">' + svg(I.info) + '<span>Pharmacists, the committee and course leads answer here. ' + (q.i_metoo ? 'You\'ve said you want this answered too.' : 'Tap <strong>Me too</strong> to show you want it answered.') + '</span></p>';
      }

      aside.innerHTML = '<div class="ap-thread' + (quiet ? ' is-quiet' : '') + '">' +
        '<div class="ap-thread-bar"><button type="button" class="ap-back" data-ap-close>' + svg(I.back) + '<span>All questions</span></button>' +
          '<span class="ap-thread-status">' + statusPill(q.status) + '</span>' +
          '<button type="button" class="ap-act ap-act--icon" data-ap-share="' + esc(q.id) + '" aria-label="Share link">' + svg(I.share) + '</button></div>' +
        '<div class="ap-thread-scroll">' +
          '<article class="ap-bigq' + (q.is_hidden ? ' is-hidden' : '') + '">' +
            '<header class="ap-answer-head">' + avatar(q.author_name || who, anon) + '<span class="ap-who"><strong>' + esc(who) + '</strong>' + (q.author_detail && !anon ? '<span>' + esc(q.author_detail) + '</span>' : '') + '<time datetime="' + esc(q.created_at) + '">' + esc(fullDate(q.created_at)) + (q.edited_at ? ' &middot; edited' : '') + '</time></span>' + menuHtml(qmenu) + '</header>' +
            '<div class="ap-tags">' + (q.is_pinned ? '<span class="ap-tag ap-tag--pin">' + svg(I.pin) + 'Pinned</span>' : '') + topicTag(q.topic) + (q.is_locked ? '<span class="ap-tag">' + svg(I.lock) + 'Closed</span>' : '') + (q.is_anonymous && !anon ? '<span class="ap-tag">' + svg(I.mask) + (q.is_mine ? 'Posted anonymously' : 'Anonymous to students') + '</span>' : '') + '</div>' +
            (q.is_hidden ? '<p class="ap-hidden-note">' + svg(I.eyeoff) + 'Hidden by the committee' + (q.hidden_reason ? ': ' + esc(q.hidden_reason) : '') + '. Only you' + (me.is_admin ? ' and the committee' : '') + ' can see it.</p>' : '') +
            '<div class="ap-bigq-body">' + esc(q.body).replace(/\n/g, '<br>') + '</div>' +
            '<footer class="ap-actions">' +
              (q.is_mine ? '<span class="ap-act ap-act--static">' + svg(I.hand) + '<span>' + (q.metoo_count ? plural(q.metoo_count, 'person wants', 'people want') + ' this answered too' : 'No &ldquo;me too&rdquo;s yet') + '</span></span>'
                : '<button type="button" class="ap-act ap-act--metoo' + (q.i_metoo ? ' is-on' : '') + '" data-ap-metoo="' + esc(q.id) + '" aria-pressed="' + q.i_metoo + '">' + svg(I.hand) + '<span>Me too' + (q.metoo_count ? ' &middot; ' + q.metoo_count : '') + '</span></button>') +
              '<button type="button" class="ap-act' + (q.i_follow ? ' is-on' : '') + '" data-ap-follow="' + esc(q.id) + '" aria-pressed="' + q.i_follow + '">' + svg(I.bell) + '<span>' + (q.i_follow ? 'Following' : 'Follow') + '</span></button>' +
            '</footer>' +
          '</article>' +
          (q.is_mine && experts && !q.accepted_answer_id ? '<p class="ap-tip">' + svg(I.spark) + '<span>Did an answer solve it? Tap <strong>This solved it</strong> so it joins the Library and others find it fast.</span></p>' : '') +
          '<h4 class="ap-answers-head"><span>' + (experts ? plural(experts, 'answer') : 'No answers yet') + '</span>' + (answers.length > experts ? '<small>+ ' + plural(answers.length - experts, 'follow-up') + '</small>' : '') + '</h4>' +
          (answers.length ? answers.map(function (a, i) { return answerHtml(a, q, me, i); }).join('') : '<div class="ap-waiting"><span class="ap-waiting-dots"><i></i><i></i><i></i></span><p>Waiting for a pharmacist. ' + (q.is_mine ? 'You\'re following it, so you\'ll see a badge on My desk when someone answers.' : 'Tap Me too or Follow to hear when it\'s answered.') + '</p></div>') +
        '</div>' +
        replyBox +
      '</div>';

      var reply = aside.querySelector('[data-ap-reply]');
      if (reply) wireReply(reply, q, me);
    }
    function wireReply(reply, q, me) {
      var draftK = 'lacms-ask-reply-' + q.id;
      try { var d = localStorage.getItem(draftK); if (d) reply.body.value = d; } catch (e) { /* ignore */ }
      var btn = reply.querySelector('button[type="submit"]');
      var count = reply.querySelector('[data-ap-reply-count]');
      var prev = reply.querySelector('[data-ap-preview]');
      var sync = function () {
        btn.disabled = reply.body.value.trim().length < 2;
        reply.classList.toggle('has-text', reply.body.value.trim().length > 0);
        var left = MAX_A - reply.body.value.length;
        count.textContent = left < 300 ? left + ' left' : '';
        if (!prev.hidden) prev.innerHTML = md(reply.body.value) || '<p class="ap-muted">Nothing to preview yet.</p>';
        try { if (reply.body.value.trim()) localStorage.setItem(draftK, reply.body.value); else localStorage.removeItem(draftK); } catch (e) { /* ignore */ }
      };
      sync();
      reply.body.addEventListener('input', sync);
      reply.body.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !btn.disabled) { e.preventDefault(); if (reply.requestSubmit) reply.requestSubmit(); else btn.click(); } });
      reply.addEventListener('click', function (e) {
        var f = e.target.closest('[data-ap-fmt]');
        if (!f) return;
        var k = f.getAttribute('data-ap-fmt');
        if (k === 'preview') {
          prev.hidden = !prev.hidden;
          reply.body.hidden = !prev.hidden;
          f.setAttribute('aria-pressed', String(!prev.hidden));
          f.classList.toggle('is-on', !prev.hidden);
          sync();
          return;
        }
        if (!prev.hidden) return;
        applyFormat(reply.body, k);
      });
      reply.addEventListener('submit', function (e) {
        e.preventDefault();
        btn.disabled = true;
        supabaseClient.rpc('ask_post_answer', { p_question: q.id, p_body: reply.body.value.trim(), p_reference_url: reply.ref ? (reply.ref.value.trim() || null) : null }).then(function (r) {
          if (r.error) { btn.disabled = false; toast(friendly(r.error), 'error'); return; }
          try { localStorage.removeItem(draftK); } catch (e2) { /* ignore */ }
          toast(me.answer_role ? 'Answer posted. Thank you!' : 'Posted');
          loadThread(q.id, false).then(function () { var sc = aside.querySelector('.ap-thread-scroll'); if (sc) sc.scrollTo({ top: sc.scrollHeight, behavior: REDUCED.matches ? 'auto' : 'smooth' }); });
          loadCore().then(function () { if (S.section === 'home') paintHome(); });
        });
      });
    }

    // =====================================================================================================================
    // The Ask sheet
    // =====================================================================================================================
    var draftKey = 'lacms-ask-draft-' + slug;
    var TEMPLATES = [
      ['Stuck on something', 'I\'m stuck on '],
      ['Seen on placement', 'On placement I saw '],
      ['Exam prep', 'How should I prepare for '],
      ['Career question', 'I\'m thinking about a career in ']
    ];
    var COACH = [
      ['len', 'Enough detail', function (v) { return v.trim().length >= 40; }],
      ['ctx', 'Some context (year, module or placement)', function (v) { return /\b(year|yr|module|placement|exam|osce|foundation|pre-?reg|lecture|assignment|ward|hospital|community|semester|unit|mpharm|y[1-5])\b|\d/i.test(v); }],
      ['ask', 'Asks something specific', function (v) { return /\?|^\s*(how|what|why|when|where|which|who|is|are|can|could|should|would|do|does|any)\b/i.test(v); }],
      ['topic', 'Topic picked', function (v, t) { return !!t || !topics.length; }]
    ];
    var composerOpen = null;
    function openComposer(prefill, topic) {
      if (composerOpen) { composerOpen.focus(); return; }
      var wrap = document.createElement('div');
      wrap.className = 'ap-modal';
      var picked = topic || '';
      var draft = null;
      try { draft = JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch (e) { /* ignore */ }
      wrap.innerHTML = '<form class="ap-sheet ap-composer" role="dialog" aria-modal="true" aria-labelledby="ap-cmp-title" novalidate>' +
        '<header class="ap-sheet-head"><span class="ap-sheet-mark">' + svg(I.chat) + '</span><div><h4 id="ap-cmp-title">Ask the pharmacists</h4><p>Practising pharmacists, the committee and course leads will see it.</p></div><button type="button" class="ap-icon-btn" data-ap-x aria-label="Close">' + svg(I.x) + '</button></header>' +
        '<div class="ap-sheet-body">' +
          '<div class="ap-templates" aria-label="Start with">' + TEMPLATES.map(function (t) { return '<button type="button" data-ap-tpl="' + esc(t[1]) + '">' + esc(t[0]) + '</button>'; }).join('') + '</div>' +
          '<div class="ap-cmp-field"><label class="visually-hidden" for="ap-cmp-body">Your question</label>' +
            '<textarea id="ap-cmp-body" name="body" rows="5" maxlength="' + MAX_Q + '" placeholder="What would you like to ask? A little context (your year, the module, the placement) helps the answer fit."></textarea>' +
            '<span class="ap-cmp-ring" data-ap-ring><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" class="ap-cmp-ring-bg"/><circle cx="18" cy="18" r="15" class="ap-cmp-ring-fg" data-ap-ring-fg/></svg><b data-ap-left></b></span></div>' +
          '<div class="ap-privacy" data-ap-privacy hidden role="alert"></div>' +
          '<div class="ap-coach" aria-live="polite"><div class="ap-coach-meter"><span data-ap-meter></span></div><p class="ap-coach-label" data-ap-coach-label>Start typing and we\'ll help you shape it</p><ul>' + COACH.map(function (c) { return '<li data-ap-coach="' + c[0] + '">' + svg(I.check) + '<span>' + c[1] + '</span></li>'; }).join('') + '</ul></div>' +
          '<div class="ap-similar" data-ap-similar hidden></div>' +
          (topics.length ? '<fieldset class="ap-cmp-topics"><legend>Topic</legend><div role="radiogroup" aria-label="Topic">' + topics.map(function (t) {
            var look = topicLook(t);
            return '<button type="button" role="radio" aria-checked="false" class="ap-hue--' + look.hue + '" data-ap-pick="' + esc(t) + '">' + svg(look.icon) + esc(t) + '</button>';
          }).join('') + '</div></fieldset>' : '') +
          '<label class="ap-switch"><input type="checkbox" name="anon"><span class="ap-switch-ui" aria-hidden="true"></span><span><b>Ask anonymously</b><small>Your name is hidden from students and pharmacists. The committee can still see it, for safety.</small></span></label>' +
        '</div>' +
        '<footer class="ap-sheet-foot"><p class="ap-fine">' + svg(I.info) + '<span>For learning, not personal medical advice. Never share patient details.</span></p>' +
          '<div class="ap-sheet-btns"><button type="button" class="btn btn-outline" data-ap-x>Cancel</button><button type="submit" class="btn btn-primary" data-ap-post disabled>Post question</button></div></footer>' +
        '<div class="ap-posted" data-ap-posted hidden><span class="ap-posted-check"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-15"/></svg></span><h4>Question posted</h4><p>You\'re following it. You\'ll see a badge on My desk when someone answers.</p></div>' +
      '</form>';
      document.body.appendChild(wrap);
      document.body.classList.add('ap-modal-open');
      var form = wrap.querySelector('form');
      composerOpen = form.body;
      var simTimer = null;
      if (prefill) form.body.value = prefill;
      else if (draft && draft.body) { form.body.value = draft.body; form.anon.checked = !!draft.anon; if (!picked) picked = draft.topic || ''; }
      function setTopic(t) {
        picked = t;
        form.querySelectorAll('[data-ap-pick]').forEach(function (b) { var on = b.getAttribute('data-ap-pick') === t; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
        update();
      }
      function save() {
        try { if (form.body.value.trim()) localStorage.setItem(draftKey, JSON.stringify({ body: form.body.value, anon: form.anon.checked, topic: picked })); else localStorage.removeItem(draftKey); } catch (e) { /* ignore */ }
      }
      function update() {
        var v = form.body.value;
        var circ = 2 * Math.PI * 15;
        var fg = form.querySelector('[data-ap-ring-fg]');
        fg.style.strokeDasharray = circ;
        fg.style.strokeDashoffset = circ * (1 - Math.min(1, v.length / MAX_Q));
        var left = MAX_Q - v.length;
        var ringEl = form.querySelector('[data-ap-ring]');
        ringEl.classList.toggle('is-warn', left <= 100);
        ringEl.classList.toggle('is-over', left <= 20);
        form.querySelector('[data-ap-left]').textContent = left <= 100 ? String(left) : '';
        var ok = 0;
        COACH.forEach(function (c) { var pass = c[2](v, picked); if (pass) ok++; form.querySelector('[data-ap-coach="' + c[0] + '"]').classList.toggle('is-ok', pass); });
        var meter = form.querySelector('[data-ap-meter]');
        meter.style.width = (v.trim() ? Math.max(8, (ok / COACH.length) * 100) : 0) + '%';
        meter.className = ok >= 4 ? 'is-great' : ok >= 2 ? 'is-ok' : '';
        form.querySelector('[data-ap-coach-label]').textContent = !v.trim() ? 'Start typing and we\'ll help you shape it' : ok >= 4 ? 'Great question. Ready to post.' : ok >= 2 ? 'Good start. A little more context helps.' : 'Keep going';
        var issues = privacyIssues(v);
        var pv = form.querySelector('[data-ap-privacy]');
        pv.hidden = !issues.length;
        if (issues.length) pv.innerHTML = svg(I.warn) + '<div><strong>Check for patient or personal details</strong><p>This looks like it may include ' + issues.map(esc).join(', ') + '. Remove anything that could identify a real person before you post.</p><label><input type="checkbox" data-ap-privacy-ok> I\'ve checked: nobody can be identified from this</label></div>';
        else pv.innerHTML = '';
        sync();
      }
      function sync() {
        var pv = form.querySelector('[data-ap-privacy-ok]');
        form.querySelector('[data-ap-post]').disabled = form.body.value.trim().length < 10 || (pv && !pv.checked);
      }
      function findSimilar() {
        var box = form.querySelector('[data-ap-similar]');
        var words = keywords(form.body.value).slice(0, 2);
        if (form.body.value.trim().length < 15 || !words.length) { box.hidden = true; return; }
        Promise.all(words.map(function (w) { return supabaseClient.rpc('ask_feed', { p_course: slug, p_filter: 'all', p_search: w, p_sort: 'top', p_limit: 5 }); })).then(function (res) {
          if (S.destroyed || !form.isConnected) return;
          var all = {}, kw = keywords(form.body.value);
          res.forEach(function (r) { (r.data || []).forEach(function (q) { all[q.id] = q; }); });
          var scored = Object.keys(all).map(function (id) {
            var q = all[id], qk = keywords(q.body);
            return { q: q, score: kw.filter(function (w) { return qk.indexOf(w) !== -1; }).length };
          }).filter(function (x) { return x.score > 0; }).sort(function (a, b) { return b.score - a.score || b.q.answer_count - a.q.answer_count; }).slice(0, 3);
          if (!scored.length) { box.hidden = true; return; }
          box.hidden = false;
          box.innerHTML = '<p>' + svg(I.spark) + 'Already asked? These might help:</p><ul>' + scored.map(function (x) {
            return '<li><a href="' + base + '/' + esc(x.q.id) + '" data-ap-sim="' + esc(x.q.id) + '">' + statusPill(x.q.status) + '<span>' + esc(clip(x.q.body, 110)) + '</span></a></li>';
          }).join('') + '</ul>';
        });
      }
      function close(posted) {
        if (!posted) save();
        composerOpen = null;
        document.removeEventListener('keydown', onKey);
        wrap.classList.add('is-leaving');
        setTimeout(function () { wrap.remove(); if (!document.querySelector('.ap-modal')) document.body.classList.remove('ap-modal-open'); }, 180);
        if (!posted && opts.sub === 'new') { opts.sub = null; opts.navigate(S.section === 'home' ? null : S.section, true); }
      }
      function onKey(e) {
        if (e.key === 'Escape') { close(false); return; }
        if (e.key === 'Tab') { // keep focus in the sheet
          var f = Array.prototype.filter.call(form.querySelectorAll('button, textarea, input, a[href]'), function (x) { return !x.disabled && x.offsetParent !== null; });
          if (!f.length) return;
          if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
          else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
        }
      }
      document.addEventListener('keydown', onKey);
      wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) close(false); });
      form.addEventListener('click', function (e) {
        var el;
        if ((el = e.target.closest('[data-ap-x]'))) { close(false); return; }
        if ((el = e.target.closest('[data-ap-pick]'))) { var v = el.getAttribute('data-ap-pick'); setTopic(picked === v ? '' : v); save(); return; }
        if ((el = e.target.closest('[data-ap-tpl]'))) {
          var tpl = el.getAttribute('data-ap-tpl');
          if (!form.body.value.trim()) form.body.value = tpl; else form.body.value = tpl + form.body.value.replace(/^\s+/, '');
          form.body.focus(); form.body.setSelectionRange(form.body.value.length, form.body.value.length);
          update(); save(); return;
        }
        if ((el = e.target.closest('[data-ap-sim]'))) { e.preventDefault(); close(false); open(el.getAttribute('data-ap-sim')); }
      });
      form.addEventListener('change', function (e) { if (e.target.matches('[data-ap-privacy-ok]')) sync(); if (e.target.name === 'anon') save(); });
      form.body.addEventListener('input', function () { update(); save(); clearTimeout(simTimer); simTimer = setTimeout(findSimilar, 450); });
      form.body.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (form.requestSubmit) form.requestSubmit(); else form.querySelector('[data-ap-post]').click(); } });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var body = form.body.value.trim();
        if (body.length < 10) { toast('Please write at least 10 characters.', 'error'); return; }
        if (topics.length && !picked) {
          toast('Pick a topic so the right people see it.', 'error');
          var fs = form.querySelector('.ap-cmp-topics');
          fs.classList.remove('is-nudge'); void fs.offsetWidth; fs.classList.add('is-nudge');
          fs.scrollIntoView({ block: 'nearest', behavior: REDUCED.matches ? 'auto' : 'smooth' });
          return;
        }
        var btn = form.querySelector('[data-ap-post]');
        btn.disabled = true; btn.textContent = 'Posting…';
        supabaseClient.rpc('ask_post_question', { p_course: slug, p_body: body, p_topic: picked || null, p_anonymous: form.anon.checked }).then(function (r) {
          btn.textContent = 'Post question';
          if (r.error) { btn.disabled = false; toast(friendly(r.error), 'error'); return; }
          try { localStorage.removeItem(draftKey); } catch (e2) { /* ignore */ }
          form.classList.add('is-posted');
          form.querySelector('[data-ap-posted]').hidden = false;
          burst(form.querySelector('.ap-posted-check'), 34);
          setTimeout(function () {
            close(true);
            setFilter('all'); F.sort = 'latest'; F.topic = ''; F.q = '';
            var qi = views.questions.querySelector('[data-ap-q]'); if (qi) qi.value = '';
            feedLoaded = true;
            show('questions', false);
            loadFeed(true).then(function () { open(r.data); });
            loadCore();
          }, REDUCED.matches ? 300 : 1250);
        });
      });
      setTopic(picked);
      update();
      if (form.body.value.trim()) findSimilar();
      setTimeout(function () { form.body.focus(); form.body.setSelectionRange(form.body.value.length, form.body.value.length); }, 40);
    }

    // ---- Small dialogs (report, edit, confirm, forms) ------------------------------------------------------------------
    function dialog(html, onSubmit, cls) {
      var wrap = document.createElement('div');
      wrap.className = 'ap-modal';
      wrap.innerHTML = '<form class="ap-sheet ap-dialog' + (cls ? ' ' + cls : '') + '" role="dialog" aria-modal="true">' + html + '</form>';
      document.body.appendChild(wrap);
      document.body.classList.add('ap-modal-open');
      var form = wrap.querySelector('form');
      var first = form.querySelector('textarea, input:not([type="radio"]):not([type="checkbox"]), select, button[type="submit"]');
      if (first) setTimeout(function () { first.focus(); }, 30);
      function close() { wrap.classList.add('is-leaving'); setTimeout(function () { wrap.remove(); if (!document.querySelector('.ap-modal')) document.body.classList.remove('ap-modal-open'); }, 160); document.removeEventListener('keydown', onKey); }
      function onKey(e) { if (e.key === 'Escape') close(); }
      document.addEventListener('keydown', onKey);
      wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) close(); });
      form.addEventListener('click', function (e) { if (e.target.closest('[data-ap-cancel]')) close(); });
      form.addEventListener('submit', function (e) { e.preventDefault(); onSubmit(form, close); });
      return close;
    }
    function dialogButtons(yes) { return '<div class="ap-dialog-row"><button type="button" class="btn btn-outline" data-ap-cancel>Cancel</button><button type="submit" class="btn btn-primary">' + esc(yes) + '</button></div>'; }
    function confirmBox(text, yes, fn) { dialog('<p>' + text + '</p>' + dialogButtons(yes), function (f, close) { close(); fn(); }); }
    function report(kind, id) {
      dialog('<h4>Report this ' + kind + '</h4><p class="ap-muted">The committee will take a look. The person won\'t be told who reported it.</p>' +
        '<div class="ap-reasons">' + ['Medically unsafe or wrong', 'Shares patient or personal details', 'Rude or unkind', 'Spam or off-topic'].map(function (r, i) { return '<label><input type="radio" name="reason" value="' + esc(r) + '"' + (i === 0 ? ' checked' : '') + '> ' + esc(r) + '</label>'; }).join('') + '</div>' +
        '<label>Anything else? <small>(optional)</small><textarea name="more" rows="2" maxlength="300"></textarea></label>' + dialogButtons('Send report'),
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
        (topics.length ? '<label>Topic<select name="topic">' + topics.map(function (t) { return '<option' + (t === q.topic ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select></label>' : '') + dialogButtons('Save'),
      function (f, close) {
        supabaseClient.rpc('ask_edit_question', { p_question: q.id, p_body: f.body.value, p_topic: f.topic ? f.topic.value : null }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          close(); toast('Saved'); loadThread(q.id, true); loadFeed(true);
        });
      });
    }
    function editAnswer(a) {
      dialog('<h4>Edit your answer</h4>' + (a.author_role !== 'asker' ? toolbarHtml().replace(/<button type="button" data-ap-fmt="preview"[\s\S]*?<\/button>/, '') : '') + '<textarea name="body" rows="7" maxlength="' + MAX_A + '">' + esc(a.body) + '</textarea>' +
        (a.author_role !== 'asker' ? '<input type="text" inputmode="url" autocomplete="url" name="ref" placeholder="Source link (optional)" value="' + esc(a.reference_url || '') + '">' : '') +
        (a.is_verified ? '<p class="ap-muted">Editing removes the Verified mark until it\'s checked again.</p>' : '') + dialogButtons('Save'),
      function (f, close) {
        supabaseClient.rpc('ask_edit_answer', { p_answer: a.id, p_body: f.body.value, p_reference_url: f.ref ? f.ref.value : null }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          close(); toast('Saved'); loadThread(S.threadId, true);
        });
      });
      var ta = document.querySelector('.ap-dialog textarea[name="body"]');
      document.querySelector('.ap-dialog').addEventListener('click', function (e) { var f = e.target.closest('[data-ap-fmt]'); if (f) applyFormat(ta, f.getAttribute('data-ap-fmt')); });
    }

    function doAction(kind, id) {
      var t = S.thread;
      var q = t && t.question;
      var a = t && (t.answers || []).filter(function (x) { return x.id === id; })[0];
      var moderate = function (k, action, reason) {
        return supabaseClient.rpc('ask_moderate', { p_kind: k, p_id: id, p_action: action, p_reason: reason || null }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          toast('Done'); loadThread(S.threadId, true); loadFeed(true); loadCore();
        });
      };
      switch (kind) {
        case 'edit-q': if (q) editQuestion(q); break;
        case 'edit-a': if (a) editAnswer(a); break;
        case 'delete-q':
          confirmBox('Delete this question and all its answers? This can\'t be undone.', 'Delete', function () {
            supabaseClient.rpc('ask_delete_question', { p_question: id }).then(function (r) {
              if (r.error) { toast(friendly(r.error), 'error'); return; }
              toast('Deleted'); closeThread(true); loadFeed(true); loadCore();
            });
          });
          break;
        case 'delete-a':
          confirmBox('Delete this answer? This can\'t be undone.', 'Delete', function () {
            supabaseClient.rpc('ask_delete_answer', { p_answer: id }).then(function (r) {
              if (r.error) { toast(friendly(r.error), 'error'); return; }
              toast('Deleted'); loadThread(S.threadId, true); loadCore();
            });
          });
          break;
        case 'pin': case 'unpin': case 'lock': case 'unlock': moderate('question', kind); break;
        case 'hide-q':
          dialog('<h4>Hide this question?</h4><p class="ap-muted">It disappears for everyone except the person who asked it and the committee. You can show it again later.</p><label>Reason shown to the asker <small>(optional)</small><input type="text" name="reason" maxlength="140" placeholder="e.g. Contains patient details"></label>' + dialogButtons('Hide'),
            function (f, close) { close(); moderate('question', 'hide', f.reason.value.trim()); });
          break;
        case 'unhide-q': moderate('question', 'unhide'); break;
        case 'hide-a': moderate('answer', 'hide'); break;
        case 'unhide-a': moderate('answer', 'unhide'); break;
        case 'report-q': report('question', id); break;
        case 'report-a': report('answer', id); break;
      }
    }

    // =====================================================================================================================
    // Library
    // =====================================================================================================================
    function pearlCard(p, i) {
      var look = topicLook(p.topic);
      return '<article class="ap-pearl ap-hue--' + look.hue + '" style="--i:' + (i || 0) + '">' +
        '<header class="ap-pearl-head">' + topicTag(p.topic) + '<span class="ap-pearl-marks">' + (p.is_verified ? '<span class="ap-mark ap-mark--verified">' + svg(I.shield) + 'Verified</span>' : '') + (p.is_accepted ? '<span class="ap-mark ap-mark--solved">' + svg(I.check) + 'Solved it</span>' : '') + '</span></header>' +
        '<h5 class="ap-pearl-q"><a href="' + base + '/' + esc(p.question_id) + '" data-ap-open="' + esc(p.question_id) + '">' + esc(clip(p.question, 170)) + '</a></h5>' +
        '<div class="ap-pearl-a ap-prose">' + md(p.answer) + '</div>' +
        '<footer class="ap-pearl-foot">' + avatar(p.author_name, false, p.author_role, null, 'xs') + '<span class="ap-pearl-by"><strong>' + esc(p.author_name) + '</strong><small>' + esc(p.author_detail || (ROLE[p.author_role] || {}).label || '') + '</small></span>' +
          (p.helpful_count ? '<span class="ap-pearl-helpful" title="Found this helpful">' + svg(I.thumb) + p.helpful_count + '</span>' : '') +
          ('speechSynthesis' in window ? '<button type="button" class="ap-act ap-act--icon ap-act--listen" data-ap-listen-text="' + esc(p.answer_id) + '" aria-label="Listen to this answer"><span hidden>Listen</span>' + svg(I.speak) + '</button>' : '') +
          '<a class="ap-act ap-act--icon" href="' + base + '/' + esc(p.question_id) + '" data-ap-open="' + esc(p.question_id) + '" aria-label="Open the full question">' + svg(I.arrow) + '</a>' +
        '</footer>' +
      '</article>';
    }
    function filteredLibrary() {
      var q = S.libQ.toLowerCase();
      return (S.library || []).filter(function (p) {
        if (S.libTopic && p.topic !== S.libTopic) return false;
        if (q && (p.question + ' ' + p.answer + ' ' + (p.topic || '')).toLowerCase().indexOf(q) === -1) return false;
        return true;
      });
    }
    function paintLibrary() {
      var v = views.library;
      if (!S.library) {
        v.innerHTML = pageHead('The Library', 'Answers you can trust', '') + '<div class="ap-pearls ap-pearls--grid"><div class="ap-pearl ap-skel"></div><div class="ap-pearl ap-skel"></div><div class="ap-pearl ap-skel"></div><div class="ap-pearl ap-skel"></div></div>';
        loadLibrary().then(function () { if (S.section === 'library') paintLibrary(); });
        return;
      }
      var counts = {};
      S.library.forEach(function (p) { if (p.topic) counts[p.topic] = (counts[p.topic] || 0) + 1; });
      var used = topics.filter(function (t) { return counts[t]; });
      v.innerHTML = pageHead('The Library', 'Answers you can trust',
        'Every answer here was verified by a pharmacist or marked by the asker as the one that solved it. Read them, listen to them, or study them as flashcards.',
        S.library.length >= 2 ? '<button type="button" class="btn btn-primary" data-ap-study>' + svg(I.layers) + 'Study as flashcards</button>' : '') +
        '<div class="ap-lib-tools">' +
          '<label class="ap-search">' + svg(I.search) + '<input type="search" placeholder="Search the Library" data-ap-lib-q aria-label="Search the Library" value="' + esc(S.libQ) + '"></label>' +
          (used.length ? '<div class="ap-chips" role="group" aria-label="Topic"><button type="button" data-ap-lib-topic="" class="' + (!S.libTopic ? 'is-on' : '') + '" aria-pressed="' + !S.libTopic + '">All <b>' + S.library.length + '</b></button>' + used.map(function (t) {
            var look = topicLook(t);
            return '<button type="button" data-ap-lib-topic="' + esc(t) + '" class="ap-hue--' + look.hue + (S.libTopic === t ? ' is-on' : '') + '" aria-pressed="' + (S.libTopic === t) + '">' + svg(look.icon) + esc(t) + ' <b>' + counts[t] + '</b></button>';
          }).join('') + '</div>' : '') +
        '</div>' +
        '<div class="ap-pearls ap-pearls--grid" data-ap-lib-list></div>' +
        (S.v138 === false ? '<p class="ap-fine">' + svg(I.info) + '<span>Showing a preview. The full Library switches on with the latest site update.</span></p>' : '');
      paintLibraryList();
    }
    function paintLibraryList() {
      var box = views.library.querySelector('[data-ap-lib-list]');
      if (!box) return;
      var list = filteredLibrary();
      box.innerHTML = list.length ? list.map(pearlCard).join('') : '<div class="ap-empty">' + emptyArt() + '<p>' + (S.library.length ? 'Nothing in the Library matches that.' : 'The Library fills up as pharmacists verify answers and askers mark what solved their question.') + '</p></div>';
    }
    function pageHead(kicker, title, sub, action) {
      return '<header class="ap-page-head"><div><p class="ap-kicker">' + esc(kicker) + '</p><h3>' + esc(title) + '</h3>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div>' + (action ? '<div class="ap-page-act">' + action + '</div>' : '') + '</header>';
    }

    // ---- Study mode: flashcards from the Library ------------------------------------------------------------------------
    var knownKey = 'lacms-ask-known-' + slug;
    function getKnown() { try { return JSON.parse(localStorage.getItem(knownKey) || '{}') || {}; } catch (e) { return {}; } }
    function setKnown(k) { try { localStorage.setItem(knownKey, JSON.stringify(k)); } catch (e) { /* ignore */ } }
    function openStudy(deckIn) {
      var known = getKnown();
      var deck = (deckIn || filteredLibrary()).slice();
      if (!deck.length) { toast('Nothing to study yet.'); return; }
      // Cards you haven't marked "Got it" come first; shuffle within each group.
      deck.sort(function () { return Math.random() - 0.5; });
      deck.sort(function (a, b) { return (known[a.answer_id] ? 1 : 0) - (known[b.answer_id] ? 1 : 0); });
      var idx = 0, flipped = false, got = 0, again = [];
      var wrap = document.createElement('div');
      wrap.className = 'ap-modal ap-modal--study';
      wrap.innerHTML = '<div class="ap-study" role="dialog" aria-modal="true" aria-label="Study mode">' +
        '<header class="ap-study-head"><span class="ap-sheet-mark">' + svg(I.layers) + '</span><div><h4>Study mode</h4><p data-ap-study-sub></p></div><button type="button" class="ap-icon-btn" data-ap-x aria-label="Close">' + svg(I.x) + '</button></header>' +
        '<div class="ap-study-progress"><span data-ap-study-bar></span></div>' +
        '<div class="ap-study-stage" data-ap-study-stage></div>' +
        '<footer class="ap-study-foot" data-ap-study-foot></footer>' +
      '</div>';
      document.body.appendChild(wrap);
      document.body.classList.add('ap-modal-open');
      var stageEl = wrap.querySelector('[data-ap-study-stage]');
      var foot = wrap.querySelector('[data-ap-study-foot]');
      function card() {
        var p = deck[idx];
        flipped = false;
        wrap.querySelector('[data-ap-study-sub]').textContent = 'Card ' + (idx + 1) + ' of ' + deck.length + (S.libTopic ? ' · ' + S.libTopic : '');
        wrap.querySelector('[data-ap-study-bar]').style.width = ((idx) / deck.length * 100) + '%';
        stageEl.innerHTML = '<div class="ap-flash" role="button" tabindex="0" data-ap-flip aria-label="Show the answer">' +
          '<span class="ap-flash-inner">' +
            '<span class="ap-flash-face ap-flash-front">' + topicTag(p.topic) + '<span class="ap-flash-q">' + esc(p.question) + '</span><span class="ap-flash-hint">' + svg(I.eye) + 'Think it through, then tap to reveal</span></span>' +
            '<span class="ap-flash-face ap-flash-back"><span class="ap-flash-label">' + (p.is_verified ? svg(I.shield) + 'Verified answer' : svg(I.check) + 'The answer that solved it') + '</span><span class="ap-prose">' + md(p.answer) + '</span><span class="ap-flash-by">' + esc(p.author_name) + (p.author_detail ? ', ' + esc(p.author_detail) : '') + '</span></span>' +
          '</span></div>';
        foot.innerHTML = '<button type="button" class="btn btn-primary ap-study-reveal" data-ap-flip>' + svg(I.eye) + 'Show answer <kbd>Space</kbd></button>';
      }
      function flip() {
        if (flipped) return;
        flipped = true;
        stageEl.querySelector('.ap-flash').classList.add('is-flipped');
        stageEl.querySelector('.ap-flash').setAttribute('aria-label', 'Answer shown');
        foot.innerHTML = '<button type="button" class="btn btn-outline ap-study-again" data-ap-rate="again">' + svg(I.back) + 'Review again <kbd>&larr;</kbd></button><button type="button" class="btn btn-primary ap-study-got" data-ap-rate="got">' + svg(I.check) + 'Got it <kbd>&rarr;</kbd></button>';
        var g = foot.querySelector('[data-ap-rate="got"]'); if (g) g.focus();
      }
      function rate(ok) {
        var p = deck[idx];
        if (ok) { got++; known[p.answer_id] = Date.now(); } else { again.push(p); delete known[p.answer_id]; }
        setKnown(known);
        var f = stageEl.querySelector('.ap-flash');
        if (f && !REDUCED.matches) f.classList.add(ok ? 'is-out-right' : 'is-out-left');
        setTimeout(function () { idx++; if (idx >= deck.length) finish(); else card(); }, REDUCED.matches ? 0 : 260);
      }
      function finish() {
        wrap.querySelector('[data-ap-study-bar]').style.width = '100%';
        wrap.querySelector('[data-ap-study-sub]').textContent = 'Deck complete';
        stageEl.innerHTML = '<div class="ap-study-done">' + ring(got / deck.length, got + '/' + deck.length, 'got it', got === deck.length ? 'gold' : 'green') +
          '<h4>' + (got === deck.length ? 'Perfect run.' : got >= deck.length / 2 ? 'Nicely done.' : 'Good practice.') + '</h4>' +
          '<p>' + (again.length ? plural(again.length, 'card') + ' to review again. Your progress is saved on this device.' : 'You knew every card. Your progress is saved on this device.') + '</p></div>';
        foot.innerHTML = (again.length ? '<button type="button" class="btn btn-primary" data-ap-redo>' + svg(I.layers) + 'Review the ' + again.length + ' again</button>' : '') + '<button type="button" class="btn btn-outline" data-ap-x>Done</button>';
        if (got >= deck.length / 2) burst(stageEl.querySelector('.ap-ring'), 40);
      }
      function close() { document.removeEventListener('keydown', onKey); wrap.classList.add('is-leaving'); setTimeout(function () { wrap.remove(); if (!document.querySelector('.ap-modal')) document.body.classList.remove('ap-modal-open'); }, 180); }
      function onKey(e) {
        if (e.key === 'Escape') { close(); return; }
        if (idx >= deck.length) return;
        if ((e.key === ' ' || e.key === 'Enter') && !flipped) { e.preventDefault(); flip(); }
        else if (flipped && (e.key === 'ArrowRight' || e.key === 'k')) rate(true);
        else if (flipped && (e.key === 'ArrowLeft' || e.key === 'j')) rate(false);
      }
      document.addEventListener('keydown', onKey);
      wrap.addEventListener('click', function (e) {
        if (e.target === wrap || e.target.closest('[data-ap-x]')) { close(); return; }
        if (e.target.closest('[data-ap-flip]')) { flip(); return; }
        var r = e.target.closest('[data-ap-rate]');
        if (r) { rate(r.getAttribute('data-ap-rate') === 'got'); return; }
        if (e.target.closest('[data-ap-redo]')) { close(); setTimeout(function () { openStudy(again); }, 200); }
      });
      // Swipe on touch screens: right = got it, left = again.
      var sx = null;
      stageEl.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; }, { passive: true });
      stageEl.addEventListener('touchend', function (e) {
        if (sx == null || !flipped) return;
        var dx = e.changedTouches[0].clientX - sx; sx = null;
        if (Math.abs(dx) > 70) rate(dx > 0);
      });
      card();
      setTimeout(function () { var b = foot.querySelector('button'); if (b) b.focus(); }, 40);
    }

    // =====================================================================================================================
    // Experts
    // =====================================================================================================================
    function paintExperts() {
      var v = views.experts;
      var list = (S.portal && S.portal.experts) || [];
      if (!S.portal && S.v138 == null) { v.innerHTML = pageHead('Experts', 'The people answering', '') + '<div class="ap-experts"><div class="ap-expert ap-skel"></div><div class="ap-expert ap-skel"></div><div class="ap-expert ap-skel"></div></div>'; return; }
      var mine = S.portal && S.portal.my_profile;
      var me = list.filter(function (e) { return e.is_me; })[0];
      var profileCard = '';
      if (S.role && S.v138) {
        profileCard = '<section class="ap-card ap-card--accent ap-profile-cta"><div><h4>' + svg(I.edit) + (mine ? 'Your expert profile' : 'Introduce yourself') + '</h4><p>' +
          (mine ? 'Students see your headline, specialties and office hours here. Keep it current.' : 'Add a headline and the topics you know best, so students know who to ask about what.') + '</p></div>' +
          '<button type="button" class="btn btn-' + (mine ? 'outline' : 'primary') + '" data-ap-profile-edit>' + (mine ? 'Edit profile' : 'Create profile') + '</button></section>';
      }
      v.innerHTML = pageHead('Experts', 'The people answering', 'Practising pharmacists from the LACMS network, the committee and course leads. Ask about the topics they know best.') +
        profileCard +
        (list.length ? '<div class="ap-experts">' + list.map(expertCard).join('') + '</div>'
          : '<div class="ap-empty">' + emptyArt() + '<p>Nobody has answered yet. Pharmacists in the LACMS network, the committee and course leads can all answer.</p></div>') +
        (me ? '' : '<p class="ap-fine">' + svg(I.info) + '<span>Are you a pharmacist who\'d like to answer? Join the LACMS professional network and the committee will switch it on for you.</span></p>');
      countUp(v);
    }
    function expertCard(e, i) {
      var specs = (e.specialties || []).filter(Boolean);
      var askAbout = specs.filter(function (s) { return topics.indexOf(s) !== -1; })[0];
      return '<article class="ap-expert ap-expert--' + esc((ROLE[e.role] || {}).cls || 'plain') + '" style="--i:' + i + '">' +
        '<div class="ap-expert-top">' + avatar(e.name, false, e.role, e.photo_url, 'lg') +
          '<div><h5>' + esc(e.name) + (e.is_me ? ' <small>(you)</small>' : '') + '</h5>' + roleBadge(e.role) + '<p class="ap-expert-line">' + esc(e.headline || e.detail || '') + '</p></div></div>' +
        (e.bio ? '<p class="ap-expert-bio">' + esc(clip(e.bio, 220)) + '</p>' : '') +
        (specs.length ? '<div class="ap-tags">' + specs.map(topicTag).join('') + '</div>' : '') +
        '<dl class="ap-expert-stats"><div><dt>Answers</dt><dd data-ap-count="' + (e.answers || 0) + '">0</dd></div><div><dt>Verified</dt><dd>' + (e.verified || 0) + '</dd></div><div><dt>Solved</dt><dd>' + (e.accepted || 0) + '</dd></div><div><dt>Helpful</dt><dd>' + (e.helpful || 0) + '</dd></div></dl>' +
        '<footer class="ap-expert-foot">' +
          (e.office_hours ? '<span>' + svg(I.clock) + esc(e.office_hours) + '</span>' : e.last_at ? '<span>' + svg(I.clock) + 'Active ' + esc(agoLong(e.last_at)) + '</span>' : '<span></span>') +
          (e.is_me ? '' : '<button type="button" class="ap-act" data-ap-expert-ask="' + esc(askAbout || '') + '">' + svg(I.chat) + '<span>' + (askAbout ? 'Ask about ' + esc(askAbout.split(/[ &]/)[0].toLowerCase()) : 'Ask a question') + '</span></button>') +
        '</footer>' +
      '</article>';
    }
    function editProfile() {
      var p = (S.portal && S.portal.my_profile) || {};
      var specs = p.specialties || [];
      dialog('<h4>Your expert profile</h4><p class="ap-muted">Shown to members on the Experts page.</p>' +
        '<label>Headline<input type="text" name="headline" maxlength="90" placeholder="e.g. Hospital pharmacist, 8 years in acute care" value="' + esc(p.headline || '') + '"></label>' +
        (topics.length ? '<fieldset class="ap-cmp-topics"><legend>Topics you know best <small>(up to 6)</small></legend><div>' + topics.map(function (t) {
          var look = topicLook(t);
          var on = specs.indexOf(t) !== -1;
          return '<button type="button" class="ap-hue--' + look.hue + (on ? ' is-on' : '') + '" aria-pressed="' + on + '" data-ap-spec="' + esc(t) + '">' + svg(look.icon) + esc(t) + '</button>';
        }).join('') + '</div></fieldset>' : '') +
        '<label>About you <small>(optional)</small><textarea name="bio" rows="3" maxlength="600" placeholder="Where you work, what you love about pharmacy, what students can ask you.">' + esc(p.bio || '') + '</textarea></label>' +
        '<label>Office hours <small>(optional)</small><input type="text" name="hours" maxlength="90" placeholder="e.g. I usually answer on Thursday evenings" value="' + esc(p.office_hours || '') + '"></label>' +
        dialogButtons('Save profile'),
      function (f, close) {
        var chosen = Array.prototype.map.call(f.querySelectorAll('[data-ap-spec].is-on'), function (b) { return b.getAttribute('data-ap-spec'); });
        supabaseClient.rpc('ask_save_expert_profile', { p_course: slug, p_headline: f.headline.value, p_specialties: chosen, p_bio: f.bio.value, p_office_hours: f.hours.value }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          close(); toast('Profile saved');
          refreshPortal().then(function () { if (S.section === 'experts') paintExperts(); });
        });
      }, 'ap-dialog--wide');
      document.querySelector('.ap-dialog').addEventListener('click', function (e) {
        var b = e.target.closest('[data-ap-spec]');
        if (!b) return;
        var on = !b.classList.contains('is-on');
        if (on && document.querySelectorAll('.ap-dialog [data-ap-spec].is-on').length >= 6) { toast('Pick up to 6 topics.'); return; }
        b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on));
      });
    }

    // =====================================================================================================================
    // Live sessions
    // =====================================================================================================================
    function paintLive() {
      var v = views.live;
      if (!S.v138) {
        v.innerHTML = pageHead('Live', 'Live Q&As and clinics', '') + '<div class="ap-empty">' + svg(I.video) + '<p>Live sessions switch on with the latest site update.</p></div>';
        return;
      }
      var all = (S.portal && S.portal.sessions) || [];
      var up = upcoming();
      var past = all.filter(function (s) { return up.indexOf(s) === -1; }).reverse();
      var host = S.portal && S.portal.can_host;
      v.innerHTML = pageHead('Live', 'Live Q&As and clinics', 'Drop-in sessions where pharmacists answer questions live: application clinics, calculation workshops, exam prep. Tap "I\'m going" and add it to your calendar.',
        host ? '<button type="button" class="btn btn-primary" data-ap-session-new>' + svg(I.plus) + 'Schedule a session</button>' : '') +
        (up.length ? '<div class="ap-sessions">' + up.map(function (s, i) { return sessionCard(s, i, i === 0); }).join('') + '</div>'
          : '<div class="ap-empty ap-empty--live">' + svg(I.video) + '<p>No sessions booked right now.' + (host ? ' Schedule one: a live clinic before exams is the most popular thing we run.' : ' New sessions appear here, and on the portal home.') + '</p>' + (host ? '<button type="button" class="btn btn-primary" data-ap-session-new>' + svg(I.plus) + 'Schedule a session</button>' : '') + '</div>') +
        (past.length ? '<h4 class="ap-subhead">Recently</h4><div class="ap-sessions ap-sessions--past">' + past.map(function (s, i) { return sessionCard(s, i, false, true); }).join('') + '</div>' : '');
    }
    function sessionCard(s, i, featured, past) {
      var d = new Date(s.starts_at);
      var end = s.ends_at ? new Date(s.ends_at) : null;
      var live = !past && d.getTime() <= Date.now();
      var soon = !past && d.getTime() - Date.now() < 3600e3;
      return '<article class="ap-session' + (featured ? ' is-featured' : '') + (past ? ' is-past' : '') + (live ? ' is-live' : '') + '" style="--i:' + i + '">' +
        '<div class="ap-next-date"><small>' + esc(d.toLocaleDateString('en-GB', { weekday: 'short' })) + '</small><b>' + d.getDate() + '</b><small>' + esc(d.toLocaleDateString('en-GB', { month: 'short' })) + '</small></div>' +
        '<div class="ap-session-body">' +
          '<p class="ap-kicker">' + (live ? '<span class="ap-live"><i></i>Live now</span>' : past ? 'Finished' : '<span data-ap-countdown="' + esc(s.starts_at) + '">' + countdown(s.starts_at) + '</span>') + '</p>' +
          '<h4>' + esc(s.title) + '</h4>' +
          '<p class="ap-next-meta">' + svg(I.clock) + esc(d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })) + (end ? '&ndash;' + esc(end.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })) : '') +
            (s.location ? '<span>' + svg(I.place) + esc(s.location) + '</span>' : '') + (s.host_name ? '<span>' + svg(I.users) + esc(s.host_name) + '</span>' : '') + '</p>' +
          (s.description ? '<p class="ap-session-desc">' + esc(s.description) + '</p>' : '') +
          '<div class="ap-next-act">' +
            (past ? (s.going ? '<span class="ap-act ap-act--static">' + svg(I.users) + '<span>' + plural(s.going, 'person', 'people') + ' went</span></span>' : '') : goingBtn(s) + '<button type="button" class="ap-act" data-ap-ics="' + esc(s.id) + '">' + svg(I.download) + '<span>Add to calendar</span></button>') +
            (!past && s.join_url ? '<a class="btn ' + (soon ? 'btn-primary' : 'btn-outline') + '" href="' + esc(s.join_url) + '" target="_blank" rel="noopener">' + svg(I.video) + (soon ? 'Join now' : 'Join link') + '</a>' : '') +
            (s.can_edit ? '<span class="ap-session-admin"><button type="button" class="ap-act ap-act--icon" data-ap-session-edit="' + esc(s.id) + '" aria-label="Edit session">' + svg(I.edit) + '</button><button type="button" class="ap-act ap-act--icon" data-ap-session-del="' + esc(s.id) + '" aria-label="Remove session">' + svg(I.x) + '</button></span>' : '') +
          '</div>' +
        '</div>' +
      '</article>';
    }
    function sessionById(id) { return ((S.portal && S.portal.sessions) || []).filter(function (s) { return s.id === id; })[0]; }
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function editSession(s) {
      var d = s ? new Date(s.starts_at) : new Date(Date.now() + 7 * 864e5);
      if (!s) { d.setHours(18, 0, 0, 0); }
      var e = s && s.ends_at ? new Date(s.ends_at) : new Date(d.getTime() + 3600e3);
      var dateV = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
      dialog('<h4>' + (s ? 'Edit session' : 'Schedule a live session') + '</h4>' +
        '<label>Title<input type="text" name="title" required maxlength="90" placeholder="e.g. Foundation year applications: live Q&amp;A" value="' + esc(s ? s.title : '') + '"></label>' +
        '<div class="ap-form-row"><label>Date<input type="date" name="date" required value="' + dateV + '"></label><label>Starts<input type="time" name="start" required value="' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + '"></label><label>Ends<input type="time" name="end" value="' + pad(e.getHours()) + ':' + pad(e.getMinutes()) + '"></label></div>' +
        '<label>Host <small>(optional)</small><input type="text" name="host" maxlength="80" placeholder="Who\'s running it" value="' + esc(s ? s.host_name || '' : '') + '"></label>' +
        '<label>Where <small>(optional)</small><input type="text" name="where" maxlength="120" placeholder="e.g. Online (Teams), or a room on campus" value="' + esc(s ? s.location || '' : '') + '"></label>' +
        '<label>Join link <small>(optional)</small><input type="url" name="url" maxlength="500" placeholder="https://..." value="' + esc(s ? s.join_url || '' : '') + '"></label>' +
        '<label>What\'s it about? <small>(optional)</small><textarea name="desc" rows="3" maxlength="600">' + esc(s ? s.description || '' : '') + '</textarea></label>' +
        dialogButtons(s ? 'Save' : 'Schedule'),
      function (f, close) {
        var start = new Date(f.date.value + 'T' + f.start.value);
        var end = f.end.value ? new Date(f.date.value + 'T' + f.end.value) : null;
        if (isNaN(start.getTime())) { toast('Pick a date and start time.', 'error'); return; }
        if (end && end <= start) { toast('The end time needs to be after the start.', 'error'); return; }
        if (f.url.value.trim() && !/^https?:\/\//i.test(f.url.value.trim())) { toast('The join link should start with https://', 'error'); return; }
        supabaseClient.rpc('ask_session_save', { p_course: slug, p_id: s ? s.id : null, p_title: f.title.value, p_description: f.desc.value, p_host_name: f.host.value, p_starts_at: start.toISOString(), p_ends_at: end ? end.toISOString() : null, p_location: f.where.value, p_join_url: f.url.value.trim() }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          close(); toast(s ? 'Session updated' : 'Session scheduled');
          refreshPortal().then(function () { render(S.section); });
        });
      }, 'ap-dialog--wide');
    }

    // =====================================================================================================================
    // My desk
    // =====================================================================================================================
    function miniRow(q) {
      return '<li><a href="' + base + '/' + esc(q.id) + '" data-ap-open="' + esc(q.id) + '" class="ap-mini">' +
        '<span class="ap-mini-icon ap-mini-icon--' + esc(q.status) + '">' + svg(q.status === 'open' ? I.clock : I.check) + '</span>' +
        '<span class="ap-mini-body"><strong>' + esc(clip(q.body, 120)) + '</strong><small>' + (q.topic ? esc(q.topic) + ' &middot; ' : '') + plural(q.answer_count, 'answer') + ' &middot; ' + esc(ago(q.created_at)) + '</small></span>' +
        (q.new_answers ? '<b class="ap-mini-new">' + q.new_answers + ' new</b>' : '') + svg(I.next, 'ap-mini-go') + '</a></li>';
    }
    function paintDesk() {
      var v = views.desk;
      var me = (S.portal && S.portal.me) || null;
      var isAnswerer = !!S.role;
      v.innerHTML = pageHead('My desk', 'Your corner of ' + title, 'Your questions, what you follow' + (isAnswerer ? ', and the questions waiting for you.' : ', and how they\'re going.')) +
        '<div class="ap-desk-stats" data-ap-desk-stats>' + deskStats(me) + '</div>' +
        (isAnswerer ? '<section class="ap-card ap-card--accent"><header class="ap-card-head"><h4>' + svg(I.inbox) + 'Waiting for an answer</h4><span class="ap-muted">Oldest first</span></header><ul class="ap-minis" data-ap-desk-queue><li class="ap-skel ap-skel--row"></li></ul></section>' : '') +
        (opts.isAdmin && S.reports.length ? '<section class="ap-card ap-card--warn"><header class="ap-card-head"><h4>' + svg(I.flag) + plural(S.reports.length, 'report') + ' to review</h4></header><ul class="ap-reports">' +
          S.reports.map(function (r) {
            return '<li><a href="' + base + '/' + esc(r.question_id) + '" data-ap-open="' + esc(r.question_id) + '">' + esc(r.excerpt) + '</a><small>' + esc(r.target_kind) + ' &middot; ' + esc(r.reason) + (r.reports > 1 ? ' &middot; ' + r.reports + ' reports' : '') + '</small>' +
              '<button type="button" class="ap-mini-btn" data-ap-dismiss="' + esc(r.target_kind) + ':' + esc(r.target_id) + '">Dismiss</button></li>';
          }).join('') + '</ul></section>' : '') +
        '<div class="ap-grid ap-grid--2">' +
          '<section class="ap-card"><header class="ap-card-head"><h4>' + svg(I.bell) + 'Following</h4><a href="' + base + '/questions" data-ap-filter-go="following" class="ap-link">See all' + svg(I.arrow) + '</a></header><ul class="ap-minis" data-ap-desk-following><li class="ap-skel ap-skel--row"></li></ul></section>' +
          '<section class="ap-card"><header class="ap-card-head"><h4>' + svg(I.chat) + 'Your questions</h4><a href="' + base + '/questions" data-ap-filter-go="mine" class="ap-link">See all' + svg(I.arrow) + '</a></header><ul class="ap-minis" data-ap-desk-mine><li class="ap-skel ap-skel--row"></li></ul></section>' +
        '</div>' +
        '<section class="ap-card ap-desk-study"><div><h4>' + svg(I.layers) + 'Revise with the Library</h4><p>' + (function () { var k = Object.keys(getKnown()).length; return k ? 'You\'ve marked ' + plural(k, 'card') + ' as known on this device. Keep the streak going.' : 'Turn verified answers into flashcards. Your progress stays on this device.'; })() + '</p></div><button type="button" class="btn btn-outline" data-ap-study>Start studying</button></section>';
      countUp(v);
      var calls = [
        supabaseClient.rpc('ask_feed', { p_course: slug, p_filter: 'following', p_sort: 'active', p_limit: 6 }),
        supabaseClient.rpc('ask_feed', { p_course: slug, p_filter: 'mine', p_sort: 'latest', p_limit: 6 })
      ];
      if (isAnswerer) calls.push(supabaseClient.rpc('ask_feed', { p_course: slug, p_filter: 'unanswered', p_sort: 'oldest', p_limit: 6 }));
      Promise.all(calls).then(function (res) {
        if (S.destroyed || S.section !== 'desk') return;
        function fill(sel, rows, empty) { var el = v.querySelector(sel); if (el) el.innerHTML = rows.length ? rows.map(miniRow).join('') : '<li class="ap-muted ap-pad">' + empty + '</li>'; }
        fill('[data-ap-desk-following]', res[0].data || [], 'Nothing yet. Tap Follow or Me too on a question to keep track of it.');
        fill('[data-ap-desk-mine]', res[1].data || [], 'You haven\'t asked anything yet. Your first question is one tap away.');
        if (isAnswerer) fill('[data-ap-desk-queue]', res[2].data || [], 'Nothing is waiting. Thank you for keeping on top of it.');
        if (!me) {
          var mine = res[1].data || [], fol = res[0].data || [];
          v.querySelector('[data-ap-desk-stats]').innerHTML = deskStats({ asked: mine.length ? Number(mine[0].total_count) : 0, answers_received: mine.reduce(function (s, q) { return s + q.answer_count; }, 0), solved: mine.filter(function (q) { return q.status === 'resolved'; }).length, following: fol.length ? Number(fol[0].total_count) : 0 });
          countUp(v.querySelector('[data-ap-desk-stats]'));
        }
      });
    }
    function deskStats(me) {
      if (!me) return '<div class="ap-stat ap-skel"></div><div class="ap-stat ap-skel"></div><div class="ap-stat ap-skel"></div><div class="ap-stat ap-skel"></div>';
      var out = [
        ['asked', 'Questions asked', I.chat, 'green'], ['answers_received', 'Answers received', I.inbox, 'blue'], ['solved', 'Solved', I.check, 'gold'], ['following', 'Following', I.bell, 'purple']
      ];
      if (S.role) out = [['answers_given', 'Answers given', I.chat, 'green'], ['helpful_received', '"Helpful" taps', I.thumb, 'gold'], ['verified_given', 'Verified answers', I.shield, 'blue'], ['following', 'Following', I.bell, 'purple']];
      return out.map(function (o, i) {
        return '<div class="ap-stat ap-stat--icon ap-hue--' + o[3] + '" style="--i:' + i + '"><span class="ap-stat-icon">' + svg(o[2]) + '</span><b data-ap-count="' + (me[o[0]] || 0) + '">0</b><span>' + o[1] + '</span></div>';
      }).join('');
    }

    // =====================================================================================================================
    // Events
    // =====================================================================================================================
    function closeMenus(except) {
      panel.querySelectorAll('.ap-menu-list').forEach(function (m) { if (m !== except) { m.hidden = true; var b = m.previousSibling; if (b) b.setAttribute('aria-expanded', 'false'); } });
    }
    function copyLink(id) {
      var url = location.origin + location.pathname + '#course/' + slug + '/ask/' + id;
      var done = function () { toast('Link copied'); };
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) { navigator.share({ title: title, url: url }).catch(function () {}); return; }
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, function () { toast(url); });
      else toast(url);
    }
    function answerById(id) { return S.thread && (S.thread.answers || []).filter(function (a) { return a.id === id; })[0]; }

    panel.addEventListener('click', function (e) {
      var el;
      if ((el = e.target.closest('[data-ap-menu]'))) {
        var list = el.nextSibling, willOpen = list.hidden;
        closeMenus(list);
        list.hidden = !willOpen;
        el.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        if (willOpen) { var f = list.querySelector('button'); if (f) f.focus(); }
        return;
      }
      if (!e.target.closest('.ap-menu')) closeMenus(null);
      if ((el = e.target.closest('[data-ap-do]'))) { closeMenus(null); doAction(el.getAttribute('data-ap-do'), el.getAttribute('data-ap-target')); return; }
      if ((el = e.target.closest('[data-ap-nav]'))) { e.preventDefault(); nav(el.getAttribute('data-ap-nav')); return; }
      if ((el = e.target.closest('[data-ap-filter-go]'))) { e.preventDefault(); setFilter(el.getAttribute('data-ap-filter-go')); F.topic = ''; feedLoaded = true; nav('questions'); loadFeed(true); return; }
      if ((el = e.target.closest('[data-ap-ask-with]'))) { e.preventDefault(); openComposer(el.getAttribute('data-ap-ask-with')); return; }
      if ((el = e.target.closest('[data-ap-ask]'))) { e.preventDefault(); openComposer('', F.topic || ''); return; }
      if ((el = e.target.closest('[data-ap-search]'))) { openSearch(); return; }
      if ((el = e.target.closest('[data-ap-study]'))) { if (S.library) openStudy(); else loadLibrary().then(function () { openStudy(); }); return; }
      if ((el = e.target.closest('[data-ap-topic]'))) {
        F.topic = el.getAttribute('data-ap-topic'); setFilter('all'); F.q = '';
        var qi = views.questions.querySelector('[data-ap-q]'); if (qi) qi.value = '';
        feedLoaded = true; nav('questions'); loadFeed(true); return;
      }
      if ((el = e.target.closest('[data-ap-prompt]'))) {
        var inp = views.home.querySelector('[data-ap-hero-q]');
        if (inp) { inp.value = el.getAttribute('data-ap-prompt'); inp.focus(); inp.dispatchEvent(new Event('input')); }
        return;
      }
      if ((el = e.target.closest('[data-ap-lib-topic]'))) {
        S.libTopic = el.getAttribute('data-ap-lib-topic');
        views.library.querySelectorAll('[data-ap-lib-topic]').forEach(function (b) { var on = b === el; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
        paintLibraryList(); return;
      }
      if ((el = e.target.closest('[data-ap-profile-edit]'))) { editProfile(); return; }
      if ((el = e.target.closest('[data-ap-expert-ask]'))) { openComposer('', el.getAttribute('data-ap-expert-ask')); return; }
      if ((el = e.target.closest('[data-ap-session-new]'))) { editSession(null); return; }
      if ((el = e.target.closest('[data-ap-session-edit]'))) { editSession(sessionById(el.getAttribute('data-ap-session-edit'))); return; }
      if ((el = e.target.closest('[data-ap-session-del]'))) {
        var sid = el.getAttribute('data-ap-session-del');
        confirmBox('Remove this session? Anyone who said they\'re going will no longer see it.', 'Remove', function () {
          supabaseClient.rpc('ask_session_delete', { p_id: sid }).then(function (r) {
            if (r.error) { toast(friendly(r.error), 'error'); return; }
            toast('Session removed'); refreshPortal().then(function () { render(S.section); });
          });
        });
        return;
      }
      if ((el = e.target.closest('[data-ap-going]'))) {
        var gid = el.getAttribute('data-ap-going');
        el.disabled = true;
        supabaseClient.rpc('ask_session_toggle_going', { p_id: gid }).then(function (r) {
          el.disabled = false;
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          var s = sessionById(gid);
          if (s) { s.i_going = !!r.data; s.going = Math.max(0, (s.going || 0) + (r.data ? 1 : -1)); }
          if (r.data) { burst(el, 18); toast('See you there. Add it to your calendar so you don\'t miss it.'); }
          var tmp = document.createElement('div'); tmp.innerHTML = goingBtn(s); el.parentNode.replaceChild(tmp.firstChild, el);
        });
        return;
      }
      if ((el = e.target.closest('[data-ap-ics]'))) { var ss = sessionById(el.getAttribute('data-ap-ics')); if (ss) download(ss.title.replace(/[^\w]+/g, '-').toLowerCase() + '.ics', icsFor(ss, C.name || title), 'text/calendar'); return; }
      if ((el = e.target.closest('[data-ap-filter]'))) { setFilter(el.getAttribute('data-ap-filter')); if (F.filter !== 'unanswered' && F.sort === 'oldest') { F.sort = 'latest'; syncFilterUi(); } loadFeed(true); return; }
      if ((el = e.target.closest('[data-ap-queue]'))) { setFilter('unanswered'); F.sort = 'oldest'; syncFilterUi(); loadFeed(true); return; }
      if ((el = e.target.closest('[data-ap-close]'))) { closeThread(true); return; }
      if ((el = e.target.closest('[data-ap-newpill]'))) { var mainEl = views.questions.querySelector('[data-ap-qmain]'); if (mainEl.scrollHeight > mainEl.clientHeight) mainEl.scrollTop = 0; loadFeed(true); return; }
      if ((el = e.target.closest('[data-ap-more]'))) { if (!F.loading) loadFeed(false); return; }
      if ((el = e.target.closest('[data-ap-share]'))) { copyLink(el.getAttribute('data-ap-share')); return; }
      if ((el = e.target.closest('[data-ap-listen]'))) { var la = answerById(el.getAttribute('data-ap-listen')); if (la) speak(la.body, el); return; }
      if ((el = e.target.closest('[data-ap-listen-text]'))) { var lp = (S.library || []).filter(function (p) { return p.answer_id === el.getAttribute('data-ap-listen-text'); })[0]; if (lp) speak(lp.question + '. ' + lp.answer, el); return; }
      if ((el = e.target.closest('[data-ap-dismiss]'))) {
        var parts = el.getAttribute('data-ap-dismiss').split(':');
        supabaseClient.rpc('ask_admin_dismiss_reports', { p_kind: parts[0], p_id: parts[1] }).then(function (r) { if (r.error) toast(friendly(r.error), 'error'); else { toast('Dismissed'); loadCore().then(function () { render(S.section); }); } });
        return;
      }
      if ((el = e.target.closest('[data-ap-metoo]'))) {
        var mid = el.getAttribute('data-ap-metoo');
        el.disabled = true;
        supabaseClient.rpc('ask_toggle_metoo', { p_question: mid }).then(function (r) {
          el.disabled = false;
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          var row = F.rows.filter(function (x) { return x.id === mid; })[0];
          var cnt = (row ? row.metoo_count : (S.thread ? S.thread.question.metoo_count : 0)) + (r.data ? 1 : -1);
          updateRow(mid, { i_metoo: !!r.data, metoo_count: Math.max(0, cnt), i_follow: r.data ? true : (row ? row.i_follow : false) });
          if (r.data) { burst(el, 12); toast('Got it. You\'ll see a badge when it\'s answered.'); }
          if (S.threadId === mid) loadThread(mid, true);
        });
        return;
      }
      if ((el = e.target.closest('[data-ap-follow]'))) {
        var fid = el.getAttribute('data-ap-follow');
        supabaseClient.rpc('ask_toggle_follow', { p_question: fid }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          updateRow(fid, { i_follow: !!r.data });
          toast(r.data ? 'Following. You\'ll see a badge when it\'s answered.' : 'Unfollowed');
          if (S.threadId === fid) loadThread(fid, true);
          paintUpdates();
        });
        return;
      }
      if ((el = e.target.closest('[data-ap-helpful]'))) {
        var hid = el.getAttribute('data-ap-helpful');
        el.classList.toggle('is-on'); el.classList.add('is-pop');
        supabaseClient.rpc('ask_toggle_helpful', { p_answer: hid }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); }
          loadThread(S.threadId, true);
        });
        return;
      }
      if ((el = e.target.closest('[data-ap-accept]'))) {
        var aid = el.getAttribute('data-ap-accept');
        var was = el.classList.contains('is-on');
        supabaseClient.rpc('ask_accept_answer', { p_question: S.threadId, p_answer: aid }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          if (!was) { burst(el, 36); toast('Marked as solved. It\'s now in the Library for everyone.'); S.library = null; }
          loadThread(S.threadId, true); loadCore();
        });
        return;
      }
      if ((el = e.target.closest('[data-ap-verify]'))) {
        var vid = el.getAttribute('data-ap-verify');
        supabaseClient.rpc('ask_verify_answer', { p_answer: vid }).then(function (r) {
          if (r.error) { toast(friendly(r.error), 'error'); return; }
          toast(r.data ? 'Verified. Thank you for checking it.' : 'Verification removed');
          if (r.data) burst(el, 14);
          S.library = null;
          loadThread(S.threadId, true);
        });
        return;
      }
      if ((el = e.target.closest('[data-ap-open]'))) { e.preventDefault(); open(el.getAttribute('data-ap-open')); return; }
      if ((el = e.target.closest('.ap-qcard[data-ap-id]')) && !e.target.closest('a, button')) {
        if (window.getSelection && String(window.getSelection()).length) return;
        open(el.getAttribute('data-ap-id'));
      }
    });
    panel.addEventListener('keydown', function (e) {
      var card = e.target.closest && e.target.closest('.ap-qcard[data-ap-id]');
      if (card && e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(card.getAttribute('data-ap-id')); }
      if (e.key === 'Escape') closeMenus(null);
    });
    panel.addEventListener('submit', function (e) {
      if (!e.target.matches('[data-ap-askbox]')) return;
      e.preventDefault();
      var inp = e.target.querySelector('[data-ap-hero-q]');
      var hot = e.target.querySelector('.ap-instant-row.is-hot');
      if (hot) { hot.click(); return; }
      openComposer(inp.value.trim());
    });
    // The hero ask box searches as you type.
    panel.addEventListener('focusin', function (e) {
      var inp = e.target.closest && e.target.closest('[data-ap-hero-q]');
      if (inp && !inp._apWired) { inp._apWired = true; wireInstant(inp, inp.parentNode.querySelector('[data-ap-instant]'), function (q) { openComposer(q); }); }
    });
    // Library search
    var libT = null;
    panel.addEventListener('input', function (e) {
      if (e.target.matches('[data-ap-lib-q]')) { clearTimeout(libT); libT = setTimeout(function () { S.libQ = e.target.value.trim(); paintLibraryList(); }, 180); }
    });
    // Chart tooltips
    function tip(e) {
      var g = e.target.closest && e.target.closest('.ap-bar-g');
      var box = panel.querySelector('[data-ap-chart-tip]');
      if (!box) return;
      if (!g) { box.hidden = true; return; }
      var chart = g.closest('.ap-chart').getBoundingClientRect(), r = g.getBoundingClientRect();
      box.textContent = g.getAttribute('data-ap-tip');
      box.hidden = false;
      var x = r.left - chart.left + r.width / 2;
      box.style.left = Math.max(70, Math.min(chart.width - 70, x)) + 'px';
    }
    panel.addEventListener('mouseover', tip);
    panel.addEventListener('focusin', tip);
    panel.addEventListener('mouseleave', function () { var b = panel.querySelector('[data-ap-chart-tip]'); if (b) b.hidden = true; });

    var qTimer = null;
    views.questions.querySelector('[data-ap-q]').addEventListener('input', function (e) {
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { F.q = e.target.value.trim(); loadFeed(true); }, 300);
    });
    var topicSel = views.questions.querySelector('[data-ap-topic-sel]');
    if (topicSel) topicSel.addEventListener('change', function () { F.topic = topicSel.value; loadFeed(true); });
    views.questions.querySelector('[data-ap-sort]').addEventListener('change', function (e) { F.sort = e.target.value; loadFeed(true); });

    // Keyboard: "/" searches, "n" asks. Never while typing or with a sheet open.
    function onDocKey(e) {
      if (S.destroyed || !panel.isConnected || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('.ap-modal')) return;
      var t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === '/') { e.preventDefault(); openSearch(); }
      else if (e.key === 'n') { e.preventDefault(); openComposer('', F.topic || ''); }
    }
    document.addEventListener('keydown', onDocKey);
    function onResize() { moveInk(); }
    window.addEventListener('resize', onResize);
    var tickTimer = setInterval(function () {
      panel.querySelectorAll('[data-ap-countdown]').forEach(function (el) { el.textContent = countdown(el.getAttribute('data-ap-countdown')); });
    }, 30000);

    // ---- Start ---------------------------------------------------------------------------------------------------------
    function go(sub) {
      opts.sub = sub;
      if (!sub) { if (S.threadId) closeThread(false); show('home'); return; }
      if (sub === 'new') { openComposer(''); return; }
      if (sub === 'study') { show('library'); loadLibrary().then(function () { openStudy(); }); return; }
      if (SECTIONS.indexOf(sub) !== -1) { if (S.threadId && sub === 'questions') closeThread(false); show(sub); return; }
      if (/^[0-9a-f-]{36}$/.test(sub)) { show('questions', S.section === 'questions'); if (sub !== S.threadId) showThread(sub); return; }
      show('home');
    }
    go(opts.sub);
    loadCore().then(function () { if (!S.destroyed) render(S.section); });
    paintUpdates();
    requestAnimationFrame(moveInk);

    return {
      go: go,
      destroy: function () {
        S.destroyed = true;
        document.body.classList.remove('ap-sheet-open', 'ap-modal-open');
        document.querySelectorAll('.ap-modal').forEach(function (m) { m.remove(); });
        if (speaking && window.speechSynthesis) window.speechSynthesis.cancel();
        clearInterval(pollTimer); clearInterval(tickTimer); clearTimeout(phTimer);
        S.timers.forEach(clearTimeout);
        document.removeEventListener('visibilitychange', onVisible);
        document.removeEventListener('keydown', onDocKey);
        window.removeEventListener('resize', onResize);
      }
    };
  }

  window.LacmsAsk = { mount: mount };
})();
