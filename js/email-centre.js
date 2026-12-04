// Dashboard > Email: the society's email system (the president, or anyone given the Email tile).
//
// What it does
//   * Writing an email is a guided set of steps: 1 what kind of email and where to start from,
//     2 who it is for (everyone, each course as its own option, committee, specific people, other
//     groups), 3 the event or meeting details (tickets and meetings only), 4 write it with a live
//     preview, 5 check everything, send a test, and send now or schedule it.
//   * Write to exactly the people you mean: whole courses (only Pharmacy, only Medicine ...), years,
//     the Executive or Supporting Committee, course leads and reps, professionals, Sankofa, event
//     guests, people who got an earlier email (or only those who didn't open it), and any individual
//     person, by name or by pasting addresses. Groups can be combined and narrowed down.
//   * Three kinds of email: a message, an event ticket (each person gets their own ticket code and
//     QR code, checked in at the door) and an online meeting invitation (join button, passcode and a
//     calendar invitation that Gmail and Outlook add with one tap).
//   * Templates (built in and your own), formatting, a live preview exactly as it will arrive (on a
//     computer or a phone), test sends, drafts that any committee member can pick up, and sending
//     later at a time you choose.
//   * A record of everything: delivered, opened, clicked, bounced, unsubscribed; retry the failed
//     ones, email the same people again, export to a spreadsheet, check tickets in.
//   * Unsubscribes are respected automatically. Essential messages (account, safety, an event the
//     person is attending) can still go to everyone they concern.
//
// How it works
//   * Who can be emailed comes from email_audience() (migration 139) plus the Sankofa, Member of the
//     Semester, event and account-request lists the dashboard already has. Nothing about anyone
//     leaves the database until you send.
//   * An email is saved as a row in email_campaigns, with one row per person in email_recipients.
//     The send-campaign Edge Function does the sending on the server (closing this page doesn't stop
//     it), and the email-hooks Edge Function records delivery, opens, clicks, bounces and unsubscribes.
//   * Emails sent before migration 139 (email_log) are still listed under Sent > Earlier emails.
(function () {
  'use strict';

  if (typeof supabaseIsConfigured === 'undefined' || !supabaseIsConfigured || typeof supabaseClient === 'undefined' || !supabaseClient) return;
  var root = document.getElementById('email-centre-root');
  if (!root) return;
  var panel = document.getElementById('dash-panel-email');

  var MAX_RECIPIENTS = 2000;
  var BIG_SEND = 100;
  var DRAFT_KEY = 'lacms-email-compose-v2';
  var TZ = 'Europe/London';
  var SITE = 'https://lincolnacms.uk';

  // ---------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function lc(s) { return String(s || '').trim().toLowerCase(); }
  function plural(n, one, many) { return n.toLocaleString('en-GB') + ' ' + (n === 1 ? one : (many || one + 's')); }
  function pct(n, d) { return d ? Math.round((n / d) * 100) + '%' : '–'; }
  function timeAgo(iso) {
    var t = new Date(iso); if (isNaN(t.getTime())) return '';
    var m = Math.floor((Date.now() - t.getTime()) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    var h = Math.floor(m / 60);
    if (h < 24) return h + ' hr ago';
    var d = Math.floor(h / 24);
    if (d < 14) return d + (d === 1 ? ' day ago' : ' days ago');
    return t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: TZ });
  }
  function when(iso) {
    if (!iso) return '';
    return new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ }).replace(/\s?(am|pm)/i, function (m) { return m.trim().toLowerCase(); });
  }
  function uuid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function validEmail(s) { return /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/.test(String(s || '').trim()); }
  function greetName(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length > 1 && /^(dr|prof|professor)\.?$/i.test(parts[0])) return parts[0] + ' ' + parts[parts.length - 1];
    return parts[0] || 'there';
  }
  function debounce(fn, ms) {
    var t = null;
    return function () { var a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); };
  }
  function describeError(error) {
    if (error && error.context && typeof error.context.json === 'function') {
      return error.context.json().then(
        function (body) { return (body && body.error) || error.message || 'Something went wrong'; },
        function () { return error.message || 'Something went wrong'; }
      );
    }
    return Promise.resolve((error && error.message) || 'Something went wrong');
  }
  function invoke(body) {
    return supabaseClient.functions.invoke('send-campaign', { body: body }).then(function (r) {
      if (r.error) {
        return describeError(r.error).then(function (msg) {
          if (/failed to send a request|not found|404|fetch/i.test(msg)) msg = 'The send-campaign function isn\'t reachable. Has it been deployed? (README section 190.) ' + msg;
          throw new Error(msg);
        });
      }
      return r.data || {};
    });
  }

  // Times are always UK time, whatever computer you're on: "2026-12-12" + "19:30" -> the right instant.
  function londonOffsetMinutes(utcMs) {
    var parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(utcMs));
    var o = {}; parts.forEach(function (p) { o[p.type] = p.value; });
    var asUtc = Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour % 24, +o.minute);
    return Math.round((asUtc - utcMs) / 60000);
  }
  function londonIso(date, time) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return '';
    var t = /^\d{2}:\d{2}$/.test(time || '') ? time : '00:00';
    var guess = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), +t.slice(0, 2), +t.slice(3, 5));
    var off = londonOffsetMinutes(guess);
    var ms = guess - off * 60000;
    var off2 = londonOffsetMinutes(ms);
    if (off2 !== off) ms = guess - off2 * 60000;
    return new Date(ms).toISOString();
  }
  function londonParts(iso) {
    if (!iso) return { date: '', time: '' };
    var d = new Date(iso); if (isNaN(d.getTime())) return { date: '', time: '' };
    var parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d);
    var o = {}; parts.forEach(function (p) { o[p.type] = p.value; });
    return { date: o.year + '-' + o.month + '-' + o.day, time: (o.hour === '24' ? '00' : o.hour) + ':' + o.minute };
  }
  function prettyWhen(details) {
    if (!details || !details.starts_at) return '';
    var opts = { weekday: 'short', day: 'numeric', month: 'short', timeZone: details.all_day ? 'UTC' : TZ };
    var s = new Date(details.starts_at).toLocaleDateString('en-GB', opts);
    if (details.all_day) return s;
    var t = function (iso) { return new Date(iso).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ }).replace(/\s/g, '').toLowerCase(); };
    return s + ', ' + t(details.starts_at) + (details.ends_at ? ' to ' + t(details.ends_at) : '');
  }
  function platformOf(url) {
    var u = lc(url);
    if (!u) return '';
    if (u.indexOf('teams.microsoft') !== -1 || u.indexOf('teams.live') !== -1) return 'Microsoft Teams';
    if (u.indexOf('zoom.us') !== -1) return 'Zoom';
    if (u.indexOf('meet.google') !== -1) return 'Google Meet';
    if (u.indexOf('webex') !== -1) return 'Webex';
    return 'Online';
  }
  // Fetch every row of a query, 1000 at a time (Supabase returns at most 1000 per request).
  function selectAll(makeQuery) {
    var out = [];
    function page(from) {
      return makeQuery().range(from, from + 999).then(function (r) {
        if (r.error) throw r.error;
        out = out.concat(r.data || []);
        return (r.data || []).length === 1000 ? page(from + 1000) : out;
      });
    }
    return page(0);
  }
  function csvCell(v) { var s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function download(name, text, type) {
    var blob = new Blob([text], { type: type || 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------
  function freshRefine() { return { phase: 'all', status: 'all', placed: 'all', circle: 'all', event: 'all', updates: 'asked', procat: 'all', subset: 'all' }; }
  function freshCompose(kind) {
    return {
      id: null, kind: kind || 'message', template: '', step: 'type', reached: 'type',
      subject: '', preheader: '', body: '', fromName: '', essential: false,
      details: { calendar: true, admits: 1 },
      dateParts: { date: '', start: '', end: '', allDay: false },
      groups: [], refine: freshRefine(), fromCampaign: null,
      filters: { courses: {}, years: {}, role: 'any' }, courseYears: {},
      manual: {}, extras: [], excluded: {}, allowSecondTicket: false,
      when: 'now', sendAt: ''
    };
  }

  var state = {
    tab: 'compose',
    loaded: false, loading: false, setupNeeded: false, loadErrors: [],
    people: {}, courses: [], years: [], rounds: [], circles: [], siteEvents: [],
    suppressed: {},               // lower(email) -> { reason, at }
    me: { email: '', name: '' },
    fbUnavailable: true, motmUnavailable: true,
    campaigns: [], stats: {}, campaignsError: '',
    ticketHolders: {},            // event key -> { lower(email): true }
    saved: null,                  // saved templates
    legacy: [], legacyOpen: false,
    c: freshCompose(),
    search: '', paste: '', pasteOpen: false, audTab: '', listOpen: false, suggestNote: '',
    previewAs: '', previewMode: 'desktop', previewHtml: '', previewError: '', previewBusy: false,
    testTo: '', testOpen: false, testBusy: false, testResult: '',
    confirm: null,                // { kind: 'send'|'schedule', n }
    progress: null,               // { campaignId, total, sent, failed, skipped, done, error }
    flash: '',
    openCampaign: '', detail: null, detailFilter: 'all', detailSearch: '', doorCode: '', doorResult: '', addPeople: '',
    supSearch: '', supAdd: ''
  };

  // ---------------------------------------------------------------------
  // Built-in templates, by kind
  // ---------------------------------------------------------------------
  var TEMPLATES = [
    // Messages
    { id: 'general', kind: 'message', name: 'General message', subject: '', preheader: '',
      body: 'Hi {first_name},\n\n[your message]\n\nThe LACMS Committee' },
    { id: 'course', kind: 'message', name: 'A message for one course', subject: 'For {course} students: [topic]', preheader: 'Something just for your course',
      body: 'Hi {first_name},\n\nA quick one just for {course} students.\n\n[your message]\n\nAny questions, email us at acms@lincolnsu.com.\n\nThe LACMS Committee' },
    { id: 'announce', kind: 'message', name: 'Event announcement', subject: '[Event name] - save the date', preheader: '[Date] at [venue]. Spaces are limited.',
      body: '# [Event name]\n\nHi {first_name},\n\nWe are excited to announce [event name], on [date] at [venue].\n\n- [What happens]\n- [Who is it for]\n- [Anything to bring]\n\n[button: Book your place](https://lincolnacms.uk/events.html)\n\nSee you there,\nThe LACMS Committee' },
    { id: 'newsletter', kind: 'message', name: 'Newsletter', subject: 'LACMS this month', preheader: 'Events, opportunities and news from your society',
      body: '# This month at LACMS\n\nHi {first_name}, here is what is coming up.\n\n## Events\n- **[Event]** - [date]. [One line.]\n- **[Event]** - [date]. [One line.]\n\n## Opportunities\n[Placement, mentoring or job.]\n\n## From the committee\n[A short note.]\n\n[button: See everything in the Members Hub](https://lincolnacms.uk/member-hub.html)\n\nThe LACMS Committee' },
    { id: 'opportunity', kind: 'message', name: 'Opportunity', subject: 'Opportunity: [title]', preheader: 'Closing date [date]',
      body: 'Hi {first_name},\n\nWe thought this might interest you.\n\n**[Opportunity title]**\n[What it is, who it is for and why it is worth it.]\n\n> Closing date: [date]\n\n[button: Find out more and apply](https://)\n\nThe LACMS Committee' },
    { id: 'committee', kind: 'message', name: 'Committee notice', subject: 'Committee: [topic]', preheader: '',
      body: 'Hi {first_name},\n\n[your message to the committee]\n\nThanks,\nNevin' },
    { id: 'sk-update', kind: 'message', name: 'Sankofa - an update', subject: 'An update on Sankofa Circles', preheader: '',
      body: 'Hi {first_name},\n\nA quick update on Sankofa Circles: [your update here].\n\nIf you have any questions, just email us at acms@lincolnsu.com.\n\nThe LACMS Committee' },
    { id: 'sk-welcome', kind: 'message', name: 'Sankofa - welcome to your Circle', subject: 'Welcome to Sankofa - your Circle is ready', preheader: '',
      body: 'Hi {first_name},\n\nYou have been placed in {circle}. Log in to the Sankofa Hub to meet your Circle, see upcoming meetings and set your first goal.\n\n[button: Open the Sankofa Hub](https://lincolnacms.uk/member-sankofa-hub.html)\n\nWe are glad you are part of it.\n\nThe LACMS Committee' },
    { id: 'motm-nudge', kind: 'message', name: 'Member of the Semester - who stood out?', subject: 'Who stood out for you lately?', preheader: 'Nominating takes ten seconds',
      body: 'Hi {first_name},\n\nIs there someone who made a difference to you this semester? Maybe they helped you revise, made you feel welcome, or showed up when it counted.\n\nNominating them for Member of the Semester takes about ten seconds.\n\n[button: Nominate someone](https://lincolnacms.uk/motm.html#nominate)\n\nThe LACMS Committee' },
    { id: 'motm-close', kind: 'message', name: 'Member of the Semester - nominations close soon', subject: 'Member of the Semester nominations close soon', preheader: '',
      body: 'Hi {first_name},\n\nNominations for this semester\'s Member of the Semester close on [date]. If someone deserves a thank you, there is still time.\n\n[button: Nominate someone](https://lincolnacms.uk/motm.html#nominate)\n\nThe LACMS Committee' },
    { id: 'motm-thanks', kind: 'message', name: 'Member of the Semester - thank you for nominating', subject: 'Thank you for nominating', preheader: '',
      body: 'Hi {first_name},\n\nThank you for nominating someone for Member of the Semester. Recognising the people around us is what makes this community what it is.\n\nThe LACMS Committee' },
    { id: 'fb-request', kind: 'message', name: 'Event feedback - how was it?', subject: 'How was {event}?', preheader: 'One minute, and it decides what we run next',
      body: 'Hi {first_name},\n\nThanks for being part of {event}. We would love to know how it went. It takes about a minute, and what you tell us decides what we run next.\n\n[button: Give feedback]({feedback_link})\n\nThe LACMS Committee' },
    { id: 'fb-join', kind: 'message', name: 'Event guests - come and join us', subject: 'Thanks for your feedback - come and join LACMS', preheader: '',
      body: 'Hi {first_name},\n\nThank you for telling us how {event} went. We hope to see you at the next one.\n\nIf you are a student at the University of Lincoln, membership is only £7.50 for the year and gets you first access to events, Sankofa mentoring, local discounts and our Network.\n\n[button: Join through the Students\' Union](https://lincolnsu.com/activities/view/acs-medical)\n\nOnce you have joined, request your account at https://lincolnacms.uk/request-account.html and we will set up your login.\n\nThe LACMS Committee' },
    { id: 'blank', kind: 'message', name: 'Blank message', subject: '', preheader: '', body: '' },
    // Tickets
    { id: 't-exclusive', kind: 'ticket', name: 'Exclusive invitation with ticket', subject: 'You\'re invited: {event}', preheader: 'Your personal ticket is inside',
      details: { ticket_type: 'Exclusive invitation' },
      body: 'Hi {first_name},\n\nWe would be delighted to have you at **{event}** on {date}. This is an invitation-only event, and your personal ticket is below.\n\n{details}\n\nPlease bring your ticket on your phone or quote your code at the door. If you can no longer come, email us at acms@lincolnsu.com so we can offer your place to someone else.\n\nWe look forward to seeing you,\nThe LACMS Committee' },
    { id: 't-standard', kind: 'ticket', name: 'Your ticket', subject: 'Your ticket for {event}', preheader: '{date} - show this at the door',
      details: { ticket_type: 'General admission' },
      body: 'Hi {first_name},\n\nHere is your ticket for **{event}**.\n\n{details}\n\nSee you there!\nThe LACMS Committee' },
    { id: 't-gala', kind: 'ticket', name: 'Gala ticket (black tie)', subject: 'Your ticket to {event}', preheader: 'Black tie. Doors open [time].',
      details: { ticket_type: 'Gala guest', dress_code: 'Black tie' },
      body: '# An evening to remember\n\nDear {first_name},\n\nThank you for booking your place at **{event}**. Your ticket is below. Doors open at [time], with a drinks reception before dinner.\n\n{details}\n\n> Dress code: black tie. Please tell us about any dietary needs by replying to acms@lincolnsu.com by [date].\n\nWith warm wishes,\nThe LACMS Committee' },
    // Meetings
    { id: 'm-invite', kind: 'meeting', name: 'Online meeting invitation', subject: 'Invitation: {event}', preheader: '{date}, {time} on {venue}',
      body: 'Hi {first_name},\n\nYou are invited to **{event}**. The details are below, and the invitation is attached so you can add it to your calendar in one tap.\n\n{details}\n\n[Agenda or what to prepare]\n\nSee you there,\nThe LACMS Committee' },
    { id: 'm-committee', kind: 'meeting', name: 'Committee meeting', subject: 'Committee meeting: {date}', preheader: 'Agenda inside',
      body: 'Hi {first_name},\n\nOur next committee meeting is online. Please join a couple of minutes early.\n\n{details}\n\n## Agenda\n1. [Item]\n2. [Item]\n3. Any other business\n\nIf you can\'t make it, let the group know beforehand.\n\nThanks,\nNevin' },
    { id: 'm-webinar', kind: 'meeting', name: 'Online talk or info session', subject: '{event}: your joining link', preheader: 'Join us online on {date}',
      body: 'Hi {first_name},\n\nThank you for signing up to **{event}**. Here is everything you need to join.\n\n{details}\n\nYou can ask questions in the chat during the session. It will last about [length].\n\nThe LACMS Committee' },
    { id: 'm-reminder', kind: 'meeting', name: 'Reminder: starting soon', subject: 'Starting soon: {event}', preheader: 'Your joining link is inside',
      body: 'Hi {first_name},\n\nA quick reminder that **{event}** starts at {time}.\n\n{details}\n\nSee you shortly,\nThe LACMS Committee' }
  ];
  var FROM_NAMES = ['LACMS', 'LACMS Committee', 'LACMS Events', 'LACMS Sankofa', 'LACMS President'];
  var KINDS = {
    message: { label: 'Message', desc: 'News, updates, opportunities, anything', icon: '<path d="M4 4h16v16H4z" fill="none"/><path d="M4 6l8 6 8-6"/>' },
    ticket: { label: 'Event ticket', desc: 'A personal ticket with a code and QR, checked in at the door', icon: '<path d="M3 8a2 2 0 0 0 0 4 2 2 0 0 1 0 4v2h18v-2a2 2 0 0 1 0-4 2 2 0 0 0 0-4V6H3z"/><path d="M14 6v12" stroke-dasharray="2 2"/>' },
    meeting: { label: 'Meeting invitation', desc: 'Teams, Zoom or Meet link with a calendar invitation', icon: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>' }
  };
  function kindIcon(kind) { return '<svg class="em-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + KINDS[kind].icon + '</svg>'; }

  // ---------------------------------------------------------------------
  // Loading
  // ---------------------------------------------------------------------
  function rpcSafe(name, args, label) {
    return supabaseClient.rpc(name, args || {}).then(function (res) {
      if (res.error) { if (label) state.loadErrors.push(label + ': ' + res.error.message); return null; }
      return res.data;
    }, function (err) { if (label) state.loadErrors.push(label + ': ' + ((err && err.message) || 'failed')); return null; });
  }
  function personFor(email, name) {
    var k = lc(email);
    if (!validEmail(k)) return null;
    var p = state.people[k];
    if (!p) p = state.people[k] = { key: k, email: String(email).trim(), name: name || '', kinds: {} };
    if (name && !p.name) p.name = name;
    return p;
  }
  var YEAR_ORDER = ['Foundation Year', 'Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5', 'Year 6', 'Masters'];

  function loadAll() {
    if (state.loading) return Promise.resolve();
    state.loading = true;
    state.loadErrors = [];
    return Promise.all([
      supabaseClient.rpc('email_audience').then(function (r) { return r; }, function (e) { return { error: e }; }),
      rpcSafe('president_get_sankofa_applications', {}, 'Sankofa applications'),
      rpcSafe('president_get_sankofa_application_rounds', {}, 'Sankofa phases'),
      supabaseClient.from('sankofa_rounds').select('id, name, created_at').order('created_at', { ascending: true }).then(function (r) { return r.error ? [] : (r.data || []); }, function () { return []; }),
      rpcSafe('president_get_sankofa_mentor_applications', {}, null),
      rpcSafe('sankofa_admin_overview', {}, null),
      rpcSafe('president_get_account_requests', {}, null),
      rpcSafe('president_get_professional_requests', {}, null),
      rpcSafe('email_motm_nominators', {}, null),
      rpcSafe('email_event_registrants', {}, null),
      rpcSafe('email_feedback_guests', {}, null),
      supabaseClient.from('site_events').select('slug, name, date_text, time_note, starts_on').order('starts_on', { ascending: false, nullsFirst: false }).then(function (r) { return r.error ? [] : (r.data || []); }, function () { return []; })
    ]).then(function (res) {
      var aud = res[0];
      if (aud.error || !aud.data) {
        var msg = (aud.error && aud.error.message) || '';
        state.setupNeeded = /does not exist|schema cache|could not find/i.test(msg) || !msg;
        if (!state.setupNeeded) state.loadErrors.push('People: ' + msg);
        state.loading = false; state.loaded = true;
        return;
      }
      var A = aud.data;
      state.people = {};
      state.me = A.me || { email: '', name: '' };
      state.courses = A.courses || [];
      state.suppressed = {};
      (A.suppressed || []).forEach(function (s) { var k = lc(s.email); if (!state.suppressed[k] || s.reason !== 'opted_out') state.suppressed[k] = { reason: s.reason, at: s.at }; });
      var years = {};
      (A.people || []).forEach(function (m) {
        var p = personFor(m.email, m.name); if (!p) return;
        if (m.source === 'member') p.kinds.member = true; else p.kinds.pending = true;
        p.course = m.course || ''; p.courseSlug = m.course_slug || ''; p.year = m.year || '';
        p.memberType = m.member_type || 'member'; p.committeeRole = m.committee_role || ''; p.sixthForm = !!m.sixth_form;
        p.status = m.membership_status || ''; p.courseRoles = m.course_roles || [];
        if (p.year) years[p.year] = true;
      });
      (A.professionals || []).forEach(function (m) {
        var p = personFor(m.email, m.name); if (!p) return;
        p.kinds.professional = true; p.proCategory = m.category || ''; p.jobTitle = m.title || '';
      });
      state.years = Object.keys(years).sort(function (a, b) {
        var ia = YEAR_ORDER.indexOf(a), ib = YEAR_ORDER.indexOf(b);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
      });

      // Sankofa
      var apps = res[1] || [], appRounds = res[2] || [], rounds = res[3] || [], mentorForms = res[4] || [], overview = res[5];
      state.rounds = rounds.map(function (r) { return { id: r.id, name: r.name }; });
      var roundName = {}; state.rounds.forEach(function (r) { roundName[r.id] = r.name; });
      var roundOfApp = {}; appRounds.forEach(function (x) { roundOfApp[x.application_id] = x.round_id; });
      apps.forEach(function (a) {
        var p = personFor(a.email, a.full_name); if (!p) return;
        if (a.applicant_type === 'mentor') p.mentorApp = { status: a.status };
        else { p.menteeApp = { status: a.status, round_id: roundOfApp[a.id] || null, phase: roundName[roundOfApp[a.id]] || '' }; p.phase = p.menteeApp.phase; }
      });
      mentorForms.forEach(function (a) { var p = personFor(a.email, a.full_name); if (p && !p.mentorApp) p.mentorApp = { status: a.status }; });
      state.circles = [];
      if (overview) {
        (overview.circles || []).forEach(function (c) { state.circles.push({ id: c.id, name: c.name }); });
        var circleName = {}; state.circles.forEach(function (c) { circleName[c.id] = c.name; });
        var all = (overview.unplaced || []).slice();
        (overview.circles || []).forEach(function (c) { all = all.concat(c.members || []); });
        all.forEach(function (x) {
          var p = personFor(x.email, x.name); if (!p) return;
          p.hubRole = x.role;
          if (x.circle_id) { p.circleId = x.circle_id; p.circle = circleName[x.circle_id] || ''; }
        });
      }
      (res[6] || []).forEach(function (r) { if (r.status === 'pending') { var p = personFor(r.email, r.full_name); if (p) p.reqStudent = true; } });
      (res[7] || []).forEach(function (r) { if (r.status === 'pending') { var p = personFor(r.email, r.full_name); if (p) p.reqPro = true; } });
      state.motmUnavailable = res[8] === null;
      var noms = {}; (res[8] || []).forEach(function (x) { if (x && x.email) noms[lc(x.email)] = true; });
      Object.keys(state.people).forEach(function (k) { state.people[k].nominated = !!noms[k]; });
      state.fbUnavailable = res[9] === null && res[10] === null;
      (res[9] || []).forEach(function (x) { var p = personFor(x.email, ''); if (p) { p.eventSlugs = p.eventSlugs || {}; p.eventSlugs[x.event_slug] = true; } });
      (res[10] || []).forEach(function (x) {
        var p = personFor(x.email, x.full_name);
        if (p) { p.fbGuest = true; if (x.wants_updates) p.fbWantsUpdates = true; if (!p.lastFeedbackEvent) p.lastFeedbackEvent = x.event_name; }
      });
      groupsCache = null;
      state.siteEvents = (res[11] || []).map(function (e) { return { slug: e.slug, name: e.name, date_text: e.date_text, time_note: e.time_note }; });
      state.loaded = true;
      state.loading = false;
      return Promise.all([loadCampaigns(), loadTemplates(), loadLegacy()]);
    }).then(function () {
      state.loading = false;
      restoreLocalDraft();
      render();
      schedulePreview();
      tick();
    }, function (e) { state.loading = false; state.loaded = true; state.loadErrors.push((e && e.message) || 'Loading failed'); render(); });
  }

  function loadCampaigns() {
    return Promise.all([
      supabaseClient.from('email_campaigns').select('*').order('created_at', { ascending: false }).limit(300),
      supabaseClient.rpc('email_campaign_stats')
    ]).then(function (res) {
      if (res[0].error) { state.campaignsError = res[0].error.message; state.campaigns = []; return; }
      state.campaignsError = '';
      state.campaigns = res[0].data || [];
      state.stats = (res[1] && !res[1].error && res[1].data) || {};
      updateTileCount();
      return loadTicketHolders();
    }, function (e) { state.campaignsError = (e && e.message) || 'Could not load emails'; });
  }
  function eventKey(details) { return details ? (details.event_slug ? 'slug:' + details.event_slug : (details.title ? 't:' + lc(details.title) : '')) : ''; }
  function loadTicketHolders() {
    var ids = state.campaigns.filter(function (c) { return c.kind === 'ticket' && c.started_at; }).map(function (c) { return c.id; });
    state.ticketHolders = {};
    if (!ids.length) return Promise.resolve();
    var keyOf = {}; state.campaigns.forEach(function (c) { keyOf[c.id] = eventKey(c.details); });
    return selectAll(function () { return supabaseClient.from('email_recipients').select('campaign_id, email, status').in('campaign_id', ids).in('status', ['sent', 'sending', 'queued']); }).then(function (rows) {
      rows.forEach(function (r) { var k = keyOf[r.campaign_id]; if (!k) return; (state.ticketHolders[k] = state.ticketHolders[k] || {})[lc(r.email)] = true; });
    }, function () { /* not essential */ });
  }
  function loadTemplates() {
    return supabaseClient.from('account_email_templates').select('*').order('name').then(function (r) {
      state.saved = r.error ? [] : (r.data || []);
    }, function () { state.saved = []; });
  }
  function loadLegacy() {
    return supabaseClient.from('email_log').select('*').order('created_at', { ascending: false }).limit(1000).then(function (r) {
      state.legacy = r.error ? [] : (r.data || []);
    }, function () { state.legacy = []; });
  }
  function updateTileCount() {
    var el = document.getElementById('dash-count-email'); if (!el) return;
    var sent = state.campaigns.filter(function (c) { return c.status === 'sent'; }).length;
    var sched = state.campaigns.filter(function (c) { return c.status === 'scheduled'; }).length;
    el.textContent = (sent ? plural(sent, 'email') + ' sent' : 'Nothing sent yet') + (sched ? ' · ' + sched + ' scheduled' : '');
  }
  // Send anything scheduled whose time has come (in case the scheduler isn't set up).
  var ticked = false;
  function tick() {
    if (ticked) return; ticked = true;
    var due = state.campaigns.some(function (c) { return (c.status === 'scheduled' && c.send_at && new Date(c.send_at).getTime() <= Date.now()) || c.status === 'sending'; });
    if (!due) return;
    invoke({ action: 'tick' }).then(function () { return loadCampaigns(); }).then(render, function () { /* the scheduler will do it */ });
  }

  // ---------------------------------------------------------------------
  // Audiences
  // ---------------------------------------------------------------------
  function isCommittee(p) { return p.memberType === 'executive_committee' || p.memberType === 'supporting_committee'; }
  function isMemberish(p) { return !!(p.kinds.member || p.kinds.pending); }
  function courseSlugOf(p) {
    if (p.courseSlug) return p.courseSlug;
    if (p.course && !p.sixthForm && state.courses.some(function (c) { return c.slug === 'other-healthcare'; })) return 'other-healthcare';
    return '';
  }
  function courseName(slug) { var c = state.courses.filter(function (x) { return x.slug === slug; })[0]; return c ? c.name : ''; }
  function courseShort(slug) { var c = state.courses.filter(function (x) { return x.slug === slug; })[0]; return c ? (c.short_name || c.name) : ''; }
  function hasCourseRole(p, role) { return (p.courseRoles || []).some(function (r) { return r.role === role; }); }

  function groupList() {
    var g = [];
    g.push({ id: 'all_members', section: 'Everyone', panel: 'everyone', label: 'Every member', desc: 'Everyone with a membership, on every course and in every year', big: true, match: function (p) { return isMemberish(p) && !p.sixthForm; } });
    state.courses.forEach(function (c) {
      g.push({ id: 'course:' + c.slug, section: 'By course', panel: 'courses', label: c.short_name || c.name, title: c.name, accent: c.accent,
        match: function (p) { return isMemberish(p) && courseSlugOf(p) === c.slug; } });
    });
    g.push({ id: 'committee', section: 'Committee and roles', panel: 'committee', label: 'Whole committee', desc: 'The Executive and Supporting Committee together', match: function (p) { return isMemberish(p) && isCommittee(p); } });
    g.push({ id: 'exec', section: 'Committee and roles', panel: 'committee', label: 'Executive Committee', desc: 'President, officers and secretaries', match: function (p) { return isMemberish(p) && p.memberType === 'executive_committee'; } });
    g.push({ id: 'supp', section: 'Committee and roles', panel: 'committee', label: 'Supporting Committee', desc: 'Everyone in a supporting role', match: function (p) { return isMemberish(p) && p.memberType === 'supporting_committee'; } });
    g.push({ id: 'general', section: 'Committee and roles', panel: 'everyone', label: 'General members', desc: 'Every member who is not on the committee', match: function (p) { return isMemberish(p) && !isCommittee(p) && !p.sixthForm; } });
    g.push({ id: 'leads', section: 'Committee and roles', panel: 'committee', label: 'Course leads', desc: 'Leads for each course in the Members Hub', match: function (p) { return hasCourseRole(p, 'lead'); } });
    g.push({ id: 'reps', section: 'Committee and roles', panel: 'committee', label: 'Course reps', desc: 'Reps for each course and year', match: function (p) { return hasCourseRole(p, 'rep'); } });
    g.push({ id: 'sixth', section: 'Committee and roles', panel: 'everyone', label: 'Sixth-formers and aspiring', desc: 'Not counted in Every member', match: function (p) { return isMemberish(p) && p.sixthForm; } });
    g.push({ id: 'pending', section: 'Committee and roles', panel: 'everyone', label: 'Listed, not signed in yet', desc: 'On the members list but haven\'t logged in yet', match: function (p) { return !!p.kinds.pending; } });
    g.push({ id: 'pros', panel: 'more', section: 'Professionals', label: 'Healthcare professionals', refine: ['procat'], match: function (p) { return !!p.kinds.professional; } });
    g.push({ id: 'sk_mentee_apps', panel: 'more', section: 'Sankofa', label: 'Students who applied', refine: ['phase', 'status', 'placed'], match: function (p) { return !!p.menteeApp; } });
    g.push({ id: 'sk_mentor_apps', panel: 'more', section: 'Sankofa', label: 'Mentors who applied', refine: ['placed'], match: function (p) { return !!p.mentorApp; } });
    g.push({ id: 'sk_hub_mentees', panel: 'more', section: 'Sankofa', label: 'Mentees in the Hub', refine: ['circle'], match: function (p) { return p.hubRole === 'mentee'; } });
    g.push({ id: 'sk_hub_mentors', panel: 'more', section: 'Sankofa', label: 'Mentors in the Hub', refine: ['circle'], match: function (p) { return p.hubRole === 'mentor'; } });
    if (!state.motmUnavailable) {
      g.push({ id: 'motm_not_yet', panel: 'more', section: 'Member of the Semester', label: 'Haven\'t nominated this month', match: function (p) { return !!p.kinds.member && !p.nominated; } });
      g.push({ id: 'motm_done', panel: 'more', section: 'Member of the Semester', label: 'Nominated this month', match: function (p) { return !!p.kinds.member && !!p.nominated; } });
    }
    if (!state.fbUnavailable) {
      g.push({ id: 'ev_registrants', panel: 'more', section: 'Events', label: 'Registered for an event', refine: ['event'], match: function (p) { return !!p.eventSlugs && Object.keys(p.eventSlugs).length > 0; } });
      g.push({ id: 'fb_guests', panel: 'more', section: 'Events', label: 'Guests who left feedback', refine: ['updates'], match: function (p) { return !!p.fbGuest && !p.kinds.member; } });
    }
    g.push({ id: 'req_students', panel: 'more', section: 'Requests', label: 'Student account requests waiting', match: function (p) { return !!p.reqStudent; } });
    g.push({ id: 'req_pros', panel: 'more', section: 'Requests', label: 'Professional requests waiting', match: function (p) { return !!p.reqPro; } });
    return g;
  }
  var groupsCache = null;
  function groups() { if (!groupsCache) groupsCache = groupList(); return groupsCache; }
  function groupById(id) { return groups().filter(function (g) { return g.id === id; })[0] || null; }
  function allPeople() { return Object.keys(state.people).map(function (k) { return state.people[k]; }); }

  function passesRefine(g, p) {
    var rf = state.c.refine, r = g.refine || [];
    if (r.indexOf('phase') !== -1 && rf.phase !== 'all' && (!p.menteeApp || p.menteeApp.round_id !== rf.phase)) return false;
    if (r.indexOf('status') !== -1 && rf.status !== 'all' && (!p.menteeApp || p.menteeApp.status !== rf.status)) return false;
    if (r.indexOf('placed') !== -1) {
      if (rf.placed === 'placed' && !p.circleId) return false;
      if (rf.placed === 'unplaced' && p.circleId) return false;
    }
    if (r.indexOf('circle') !== -1 && rf.circle !== 'all' && p.circleId !== rf.circle) return false;
    if (r.indexOf('event') !== -1 && rf.event !== 'all' && !(p.eventSlugs && p.eventSlugs[rf.event])) return false;
    if (r.indexOf('updates') !== -1 && rf.updates === 'asked' && !p.fbWantsUpdates) return false;
    if (r.indexOf('procat') !== -1 && rf.procat !== 'all' && lc(p.proCategory) !== lc(rf.procat)) return false;
    return true;
  }
  function filtersActive() {
    var f = state.c.filters;
    return Object.keys(f.courses).length > 0 || Object.keys(f.years).length > 0 || f.role !== 'any';
  }
  function passesFilters(p) {
    var f = state.c.filters;
    var cs = Object.keys(f.courses), ys = Object.keys(f.years);
    if (cs.length && cs.indexOf(courseSlugOf(p)) === -1) return false;
    if (ys.length && ys.indexOf(p.year) === -1) return false;
    if (f.role === 'committee' && !isCommittee(p)) return false;
    if (f.role === 'not_committee' && isCommittee(p)) return false;
    return true;
  }

  // Years picked on the "By course" tab apply to the courses only (Pharmacy Year 2 + the whole Supporting Committee).
  function passesCourseYears(g, p) {
    var ys = Object.keys(state.c.courseYears || {});
    return g.panel !== 'courses' || !ys.length || ys.indexOf(p.year) !== -1;
  }
  // People from an earlier email ("everyone who got X", "only those who didn't open it" ...).
  var campaignPeople = {};   // campaign id -> rows
  function fromCampaignRows() {
    var fc = state.c.fromCampaign; if (!fc) return [];
    var rows = campaignPeople[fc.id] || [];
    return rows.filter(function (r) {
      switch (state.c.refine.subset) {
        case 'received': return r.status === 'sent';
        case 'unopened': return r.status === 'sent' && !r.opened_at;
        case 'opened': return !!r.opened_at;
        case 'clicked': return !!r.clicked_at;
        case 'checked_in': return !!r.checked_in_at;
        case 'not_checked_in': return r.status === 'sent' && !r.checked_in_at;
        default: return r.status === 'sent' || r.status === 'sending' || r.status === 'queued';
      }
    });
  }
  function loadCampaignPeople(id) {
    if (campaignPeople[id]) return Promise.resolve(campaignPeople[id]);
    return selectAll(function () { return supabaseClient.from('email_recipients').select('*').eq('campaign_id', id).order('name', { ascending: true }); }).then(function (rows) {
      campaignPeople[id] = rows; return rows;
    });
  }

  function extraPerson(x) {
    var k = lc(x.email);
    return state.people[k] || { key: k, email: x.email, name: x.name || '', kinds: {}, extra: true };
  }

  // Everyone who could be emailed right now (before ticks and unsubscribes).
  function candidates() {
    var seen = {}, out = [];
    function add(p) { if (p && !seen[p.key]) { seen[p.key] = true; out.push(p); } }
    var sel = state.c.groups.map(groupById).filter(Boolean);
    if (sel.length) {
      allPeople().forEach(function (p) {
        for (var i = 0; i < sel.length; i++) if (sel[i].match(p) && passesRefine(sel[i], p) && passesCourseYears(sel[i], p)) { if (passesFilters(p)) add(p); return; }
      });
    }
    fromCampaignRows().forEach(function (r) {
      var p = state.people[lc(r.email)] || { key: lc(r.email), email: r.email, name: r.name || '', kinds: {}, merge: r.merge };
      if (!filtersActive() || passesFilters(p)) add(p);
    });
    Object.keys(state.c.manual).forEach(function (k) { add(state.people[k] || state.c.manual[k]); });
    state.c.extras.forEach(function (x) { add(extraPerson(x)); });
    out.sort(function (a, b) { return (a.name || a.email).localeCompare(b.name || b.email); });
    return out;
  }
  function suppressedReason(p) { var s = state.suppressed[p.key]; return s ? s.reason : ''; }
  function hasTicketAlready(p) {
    if (state.c.kind !== 'ticket') return false;
    var k = eventKey(state.c.details); if (!k || !state.ticketHolders[k]) return false;
    return !!state.ticketHolders[k][p.key];
  }
  function leftOutWhy(p) {
    if (!state.c.essential) {
      var r = suppressedReason(p);
      if (r) return { unsubscribed: 'unsubscribed', opted_out: 'switched off updates', manual: 'taken off the list', bounced: 'address bounced', complained: 'marked us as spam' }[r] || 'unsubscribed';
    }
    if (hasTicketAlready(p) && !state.c.allowSecondTicket) return 'already has a ticket';
    return '';
  }
  function recipients() { return candidates().filter(function (p) { return !state.c.excluded[p.key] && !leftOutWhy(p); }); }

  function roleLabel(p) {
    if (p.memberType === 'executive_committee') return p.committeeRole || 'Executive Committee';
    if (p.memberType === 'supporting_committee') return p.committeeRole || 'Supporting Committee';
    if (p.kinds && p.kinds.professional) return p.jobTitle || 'Healthcare professional';
    return 'Member';
  }
  function mergeFor(p) {
    var slug = courseSlugOf(p);
    var m = {
      course: slug ? courseShort(slug) : (p.course || ''),
      year: p.year || '', phase: p.phase || '', circle: p.circle || '', role: roleLabel(p)
    };
    if (state.c.refine.event !== 'all') {
      var ev = state.siteEvents.filter(function (e) { return e.slug === state.c.refine.event; })[0];
      if (ev) { m.event = ev.name; m.feedback_link = feedbackLink(ev.slug); }
    } else if (p.lastFeedbackEvent) m.event = p.lastFeedbackEvent;
    if (p.merge) Object.keys(p.merge).forEach(function (k) { if (m[k] == null || m[k] === '') m[k] = p.merge[k]; });
    return m;
  }
  function feedbackLink(slug) { try { return new URL('feedback.html?event=' + encodeURIComponent(slug), window.location.origin + window.location.pathname.replace(/[^/]*$/, '')).href; } catch (e) { return SITE + '/feedback.html?event=' + encodeURIComponent(slug); } }

  function describePerson(p) {
    var bits = [];
    if (p.kinds && p.kinds.professional) bits.push(p.proCategory ? 'Professional · ' + p.proCategory : 'Professional');
    if (p.memberType === 'executive_committee') bits.push('Executive' + (p.committeeRole ? ' · ' + p.committeeRole : ''));
    else if (p.memberType === 'supporting_committee') bits.push('Supporting' + (p.committeeRole ? ' · ' + p.committeeRole : ''));
    if (p.course) bits.push((courseShort(courseSlugOf(p)) || p.course) + (p.year ? ' ' + p.year : ''));
    if (p.kinds && p.kinds.pending) bits.push('not signed in yet');
    (p.courseRoles || []).forEach(function (r) { bits.push('Course ' + r.role + ' · ' + (courseShort(r.course) || r.course)); });
    if (p.menteeApp) bits.push('Sankofa applicant' + (p.menteeApp.phase ? ' · ' + p.menteeApp.phase : ''));
    if (p.hubRole) bits.push((p.hubRole === 'mentor' ? 'Mentor' : 'Mentee') + (p.circle ? ' · ' + p.circle : ''));
    if (p.extra) bits.push('added by address');
    return bits.join(' · ');
  }
  function audienceLabel() {
    var cy = Object.keys(state.c.courseYears || {}), cyTxt = cy.length ? ' (' + cy.join(', ') + ')' : '';
    var bits = state.c.groups.map(function (id) { var g = groupById(id); return g ? (g.panel === 'courses' ? courseShort(id.slice(7)) + cyTxt : (g.title || g.label)) : ''; }).filter(Boolean);
    var rf = state.c.refine;
    state.c.groups.forEach(function (id) {
      var g = groupById(id); if (!g || !g.refine) return;
      if (g.refine.indexOf('phase') !== -1 && rf.phase !== 'all') bits.push((state.rounds.filter(function (r) { return r.id === rf.phase; })[0] || {}).name || 'one phase');
      if (g.refine.indexOf('status') !== -1 && rf.status !== 'all') bits.push(rf.status);
      if (g.refine.indexOf('placed') !== -1 && rf.placed !== 'all') bits.push(rf.placed === 'placed' ? 'placed in a Circle' : 'not placed yet');
      if (g.refine.indexOf('circle') !== -1 && rf.circle !== 'all') bits.push((state.circles.filter(function (c) { return c.id === rf.circle; })[0] || {}).name || 'one Circle');
      if (g.refine.indexOf('event') !== -1 && rf.event !== 'all') bits.push((state.siteEvents.filter(function (e) { return e.slug === rf.event; })[0] || {}).name || 'one event');
      if (g.refine.indexOf('procat') !== -1 && rf.procat !== 'all') bits.push(rf.procat);
    });
    if (state.c.fromCampaign) bits.push('People who got "' + state.c.fromCampaign.subject + '"' + (rf.subset !== 'all' ? ' (' + SUBSETS[rf.subset] + ')' : ''));
    var f = state.c.filters;
    if (Object.keys(f.courses).length) bits.push('only ' + Object.keys(f.courses).map(courseShort).join(', '));
    if (Object.keys(f.years).length) bits.push(Object.keys(f.years).join(', '));
    if (f.role === 'committee') bits.push('committee only'); else if (f.role === 'not_committee') bits.push('not committee');
    var named = Object.keys(state.c.manual).length + state.c.extras.length;
    if (named) bits.push((bits.length ? '+ ' : '') + plural(named, 'person chosen by name', 'people chosen by name'));
    return bits.join(' · ');
  }
  var SUBSETS = { all: 'everyone it went to', received: 'everyone it reached', unopened: 'didn\'t open it', opened: 'opened it', clicked: 'clicked a link', checked_in: 'came (checked in)', not_checked_in: 'didn\'t check in' };

  // ---------------------------------------------------------------------
  // Draft kept in this browser between visits (as well as "Save draft" to the database)
  // ---------------------------------------------------------------------
  function serializeAudience() {
    return { groups: state.c.groups, refine: state.c.refine, filters: state.c.filters, courseYears: state.c.courseYears, manual: Object.keys(state.c.manual), extras: state.c.extras,
      excluded: Object.keys(state.c.excluded), allowSecondTicket: state.c.allowSecondTicket, fromCampaign: state.c.fromCampaign };
  }
  function applyAudience(a) {
    a = a || {};
    state.c.groups = (a.groups || []).filter(function (id) { return !!groupById(id); });
    state.c.refine = Object.assign(freshRefine(), a.refine || {});
    state.c.filters = Object.assign({ courses: {}, years: {}, role: 'any' }, a.filters || {});
    state.c.courseYears = Object.assign({}, a.courseYears || {});
    state.c.manual = {};
    (a.manual || []).forEach(function (k) { if (state.people[k]) state.c.manual[k] = true; });
    state.c.extras = (a.extras || []).filter(function (x) { return x && validEmail(x.email); });
    state.c.excluded = {}; (a.excluded || []).forEach(function (k) { state.c.excluded[k] = true; });
    state.c.allowSecondTicket = !!a.allowSecondTicket;
    state.c.fromCampaign = a.fromCampaign || null;
    if (state.c.fromCampaign) loadCampaignPeople(state.c.fromCampaign.id).then(render, function () { /* ignore */ });
  }
  function saveLocalDraft() {
    var c = state.c;
    if (!c.subject && !c.body && !c.groups.length && c.step === 'type') { lsDel(DRAFT_KEY); return; }
    lsSet(DRAFT_KEY, JSON.stringify({ id: c.id, kind: c.kind, template: c.template, step: c.step, reached: c.reached, subject: c.subject, preheader: c.preheader, body: c.body, fromName: c.fromName,
      essential: c.essential, details: c.details, dateParts: c.dateParts, audience: serializeAudience(), when: c.when, sendAt: c.sendAt }));
  }
  var saveLocalSoon = debounce(saveLocalDraft, 400);
  function restoreLocalDraft() {
    try {
      var d = JSON.parse(lsGet(DRAFT_KEY) || 'null');
      if (!d) return;
      var c = freshCompose(d.kind);
      ['id', 'template', 'step', 'reached', 'subject', 'preheader', 'body', 'fromName', 'essential', 'when', 'sendAt'].forEach(function (k) { if (d[k] != null) c[k] = d[k]; });
      c.details = Object.assign(c.details, d.details || {});
      c.dateParts = Object.assign(c.dateParts, d.dateParts || {});
      // A draft id that has since been sent or deleted is forgotten.
      if (c.id && !state.campaigns.some(function (x) { return x.id === c.id && (x.status === 'draft' || x.status === 'scheduled'); })) c.id = null;
      state.c = c;
      applyAudience(d.audience);
    } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------------
  // The campaign as saved / previewed
  // ---------------------------------------------------------------------
  function buildDetails() {
    var c = state.c, d = clone(c.details || {}), dp = c.dateParts;
    if (c.kind === 'message') return {};
    if (dp.date) {
      if (dp.allDay) { d.all_day = true; d.starts_at = dp.date + 'T00:00:00.000Z'; delete d.ends_at; }
      else {
        d.all_day = false;
        d.starts_at = londonIso(dp.date, dp.start || '00:00');
        if (dp.end) {
          var endIso = londonIso(dp.date, dp.end);
          if (new Date(endIso) <= new Date(d.starts_at)) endIso = new Date(new Date(endIso).getTime() + 86400000).toISOString();   // goes past midnight
          d.ends_at = endIso;
        } else delete d.ends_at;
      }
    } else { delete d.starts_at; delete d.ends_at; }
    if (c.kind === 'meeting') { d.platform = platformOf(d.meeting_url) || 'Online'; delete d.venue; delete d.address; delete d.ticket_type; delete d.admits; delete d.dress_code; }
    if (c.kind === 'ticket') { delete d.meeting_url; delete d.meeting_id; delete d.passcode; delete d.platform; d.admits = Math.max(1, Math.min(10, parseInt(d.admits, 10) || 1)); }
    Object.keys(d).forEach(function (k) { if (d[k] === '' || d[k] == null) delete d[k]; });
    return d;
  }
  function campaignPayload() {
    var c = state.c;
    return { id: c.id || undefined, kind: c.kind, subject: c.subject.trim(), preheader: c.preheader.trim(), body: c.body, from_name: c.fromName || null, essential: c.essential, details: buildDetails() };
  }
  function samplePerson() {
    var list = recipients();
    var p = (state.previewAs && list.filter(function (x) { return x.key === state.previewAs; })[0]) || list[0] || { email: state.me.email || 'member@example.com', name: state.me.name || 'Alex Member', kinds: {} };
    return { email: p.email, name: p.name || p.email, merge: p.key ? mergeFor(p) : {} };
  }

  // ---------------------------------------------------------------------
  // Checks before sending
  // ---------------------------------------------------------------------
  function problems() {
    var c = state.c, warn = [];
    var list = recipients();
    var out = [].concat(stepBlockers('audience'), stepBlockers('details'), stepBlockers('write'));
    var d = buildDetails();
    if (c.kind !== 'message' && d.starts_at && !d.cancelled && new Date(d.ends_at || d.starts_at).getTime() < Date.now()) warn.push('The ' + (c.kind === 'ticket' ? 'event' : 'meeting') + ' date is in the past.');
    var leftover = (c.subject + ' ' + c.body).match(/\[(?!button:)[^\]\n]{2,60}\](?!\()/g);
    if (leftover) warn.push('There is still text in [square brackets] to fill in: ' + leftover.slice(0, 3).join(', '));
    var unknown = (c.subject + ' ' + c.body).match(/\{(?!first_name|name|email|course|year|phase|circle|role|event|date|time|venue|ticket_code|ticket_link|meeting_link|passcode|feedback_link|details)[a-z_]+\}/gi);
    if (unknown) warn.push('These won\'t be filled in: ' + unknown.slice(0, 3).join(', '));
    if (/\{feedback_link\}/i.test(c.body) && state.c.refine.event === 'all') warn.push('{feedback_link} needs an event chosen under "Registered for an event".');
    if (c.when === 'later') {
      if (!c.sendAt) out.push('Choose when to send it.');
      else if (new Date(c.sendAt).getTime() < Date.now() - 60000) out.push('The send time is in the past.');
    }
    if (list.length >= BIG_SEND) warn.push('This goes to ' + plural(list.length, 'person', 'people') + '.');
    return { blockers: out, warnings: warn, count: list.length };
  }

  // ---------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------
  function selectOptions(opts, current) {
    return opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(current) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
  }
  function countFor(g) {
    var n = 0, people = allPeople();
    for (var i = 0; i < people.length; i++) if (g.match(people[i])) n++;
    return n;
  }

  function render() {
    groupsCache = null;
    var html = '';
    if (state.setupNeeded) {
      root.innerHTML = '<div class="em-setup"><h3>One step to switch on the new Email section</h3><p>Run <code>db/migrations/139-email-system.sql</code> in the Supabase SQL Editor, then deploy the <code>send-campaign</code> and <code>email-hooks</code> Edge Functions. README-members-setup.md, section 190, walks through it (about five minutes).</p></div>';
      return;
    }
    var queued = state.campaigns.filter(function (c) { return c.status === 'draft' || c.status === 'scheduled' || c.status === 'sending'; }).length;
    var sent = state.campaigns.filter(function (c) { return c.status === 'sent' || c.status === 'cancelled'; }).length;
    var supN = Object.keys(state.suppressed).length;
    html += '<div class="em-tabs" role="tablist">' + [
      ['compose', 'Write'], ['queue', 'Drafts & scheduled' + (queued ? ' <span class="em-count">' + queued + '</span>' : '')],
      ['sent', 'Sent' + (sent ? ' <span class="em-count">' + sent + '</span>' : '')], ['unsub', 'Unsubscribes' + (supN ? ' <span class="em-count">' + supN + '</span>' : '')]
    ].map(function (t) { return '<button type="button" role="tab" class="' + (state.tab === t[0] ? 'is-active' : '') + '" aria-selected="' + (state.tab === t[0]) + '" data-em-tab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>';
    if (state.flash) html += '<div class="em-flash" role="status"><span>' + state.flash + '</span><button type="button" class="em-x" data-em-flash-close aria-label="Dismiss">&times;</button></div>';
    if (!state.loaded) html += '<p class="sh-muted">Loading who you can email…</p>';
    else if (state.tab === 'compose') html += composeHtml();
    else if (state.tab === 'queue') html += queueHtml();
    else if (state.tab === 'sent') html += sentHtml();
    else html += unsubHtml();
    if (state.confirm) html += confirmHtml();

    var active = document.activeElement, keepId = active && root.contains(active) ? active.id : '', sel = null;
    if (keepId && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') && typeof active.selectionStart === 'number') sel = [active.selectionStart, active.selectionEnd];
    var scrolls = {};
    Array.prototype.forEach.call(root.querySelectorAll('[data-keep-scroll]'), function (el) { scrolls[el.getAttribute('data-keep-scroll')] = el.scrollTop; });
    root.innerHTML = html;
    Array.prototype.forEach.call(root.querySelectorAll('[data-keep-scroll]'), function (el) { var v = scrolls[el.getAttribute('data-keep-scroll')]; if (v) el.scrollTop = v; });
    if (keepId) {
      var el = document.getElementById(keepId);
      if (el) { el.focus(); if (sel && el.setSelectionRange) { try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* ignore */ } } }
    }
    paintPreview();
  }

  // ---- Write: a guided, step-by-step composer ----
  //   1 Type        message, event ticket or meeting invitation, and where to start from
  //   2 Recipients  everyone, one or more courses (each its own option), committee, specific people, other groups
  //   3 Details     event or meeting details (tickets and meetings only)
  //   4 Write       subject, message and a live preview
  //   5 Check       everything on one page, a test send, now or later, send
  var STEPS = {
    type: { short: 'Type', title: 'What are you sending?' },
    audience: { short: 'Recipients', title: 'Who is it for?' },
    details: { short: 'Details', title: '' },
    write: { short: 'Write', title: 'Write your email' },
    review: { short: 'Check & send', title: 'Check and send' }
  };
  function stepList() { return state.c.kind === 'message' ? ['type', 'audience', 'write', 'review'] : ['type', 'audience', 'details', 'write', 'review']; }
  function stepShort(id) { return id === 'details' ? (state.c.kind === 'ticket' ? 'Event' : 'Meeting') : STEPS[id].short; }
  function curStep() {
    var s = stepList();
    if (s.indexOf(state.c.step) !== -1) return state.c.step;
    return state.c.step === 'details' ? 'write' : 'type';
  }
  // What still needs doing on a step before moving on.
  function stepBlockers(id) {
    var c = state.c, out = [];
    if (id === 'audience') {
      var n = recipients().length;
      if (!n) out.push('Choose who it is for.');
      if (n > MAX_RECIPIENTS) out.push('That is more than ' + MAX_RECIPIENTS.toLocaleString('en-GB') + ' people. Narrow it down, or send in more than one go.');
    } else if (id === 'details' && c.kind !== 'message') {
      var d = buildDetails();
      if (c.kind === 'ticket') {
        if (!d.title) out.push('Give the event a name.');
        if (!d.starts_at) out.push('Add the date of the event.');
      } else {
        if (!d.title) out.push('Give the meeting a name.');
        if (!/^https?:\/\/\S+$/i.test(d.meeting_url || '')) out.push('Add the meeting link (it starts with https://).');
        if (!d.starts_at) out.push('Add the date and time of the meeting.');
      }
    } else if (id === 'write') {
      if (!c.subject.trim()) out.push('Add a subject.');
      if (!c.body.trim()) out.push('Write the message.');
    }
    return out;
  }
  function stepIndex(id) { return stepList().indexOf(id); }
  function reachedIndex() { var i = stepIndex(state.c.reached); return Math.max(i, stepIndex(curStep())); }
  function canReach(id) {
    var s = stepList(), i = s.indexOf(id);
    if (i === -1) return false;
    if (i <= stepIndex(curStep())) return true;
    for (var j = 0; j < i; j++) if (stepBlockers(s[j]).length) return false;
    return true;
  }
  function goStep(id) {
    if (!canReach(id)) return;
    state.c.step = id;
    if (stepIndex(id) > stepIndex(state.c.reached)) state.c.reached = id;
    state.confirm = null; state.search = '';
    saveLocalDraft(); render();
    if (id === 'write' || id === 'review') schedulePreview();
    var top = root.getBoundingClientRect().top + window.scrollY - 80;
    if (window.scrollY > top) window.scrollTo({ top: top, behavior: 'smooth' });
  }

  function composeHtml() {
    var c = state.c, html = '';
    if (state.loadErrors.length) html += '<p class="em-warn">Some lists couldn\'t be loaded, so they may be missing: ' + esc(state.loadErrors.join(' · ')) + '</p>';
    if (state.progress) return html + progressHtml();
    if (c.id) {
      var cur = state.campaigns.filter(function (x) { return x.id === c.id; })[0];
      html += '<div class="em-editing"><span>Editing ' + (cur && cur.status === 'scheduled' ? 'a scheduled email' : 'a saved draft') + (cur && cur.created_by_name ? ' by ' + esc(cur.created_by_name) : '') + '. Changes are kept when you save or send.</span><button type="button" class="link-button" data-em-new>Start a new email instead</button></div>';
    } else if (c.step !== 'type' || c.subject || c.groups.length) {
      html += '<div class="em-restart"><button type="button" class="link-button" data-em-new>Start again</button></div>';
    }
    var step = curStep();
    html += '<nav class="em-wiz" aria-label="Steps">' + stepperHtml() + '</nav>';
    if (step !== 'type') html += summaryHtml();
    if (step === 'type') html += typeStepHtml();
    else if (step === 'audience') html += audienceHtml();
    else if (step === 'details') html += detailsHtml();
    else if (step === 'write') html += messageHtml();
    else html += reviewHtml();
    html += footHtml();
    return html;
  }
  function stepperHtml() {
    var steps = stepList(), ci = stepIndex(curStep()), ri = reachedIndex();
    return '<ol class="em-stepper" id="em-stepper">' + steps.map(function (id, i) {
      var done = i !== ci && i <= ri && !stepBlockers(id).length;
      var reach = canReach(id);
      return '<li class="em-st' + (i === ci ? ' is-current' : '') + (done ? ' is-done' : '') + '">' +
        '<button type="button" data-em-step="' + id + '"' + (reach ? '' : ' disabled') + (i === ci ? ' aria-current="step"' : '') + '>' +
        '<span class="em-st-n" aria-hidden="true">' + (done ? '✓' : (i + 1)) + '</span><span class="em-st-l"><span class="em-sr">Step ' + (i + 1) + ': </span>' + esc(stepShort(id)) + (done ? '<span class="em-sr"> (done)</span>' : '') + '</span></button></li>';
    }).join('') + '</ol>';
  }
  function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  // A one-line reminder of the choices so far, shown above every step after the first.
  function summaryHtml() {
    var c = state.c, n = recipients().length, bits = [];
    bits.push('<button type="button" class="em-sum-item" data-em-step="type">' + kindIcon(c.kind) + '<span>' + esc(KINDS[c.kind].label) + '</span></button>');
    bits.push('<button type="button" class="em-sum-item" data-em-step="audience"><strong>' + (n ? plural(n, 'person', 'people') : 'No one yet') + '</strong>' + (n ? '<span class="em-sum-faint">' + esc(clip(audienceLabel(), 60)) + '</span>' : '') + '</button>');
    if (c.kind !== 'message') {
      var d = buildDetails();
      if (d.title) bits.push('<button type="button" class="em-sum-item" data-em-step="details"><span>' + esc(clip(d.title, 40)) + '</span>' + (d.starts_at ? '<span class="em-sum-faint">' + esc(prettyWhen(d)) + '</span>' : '') + '</button>');
    }
    if (c.subject.trim() && curStep() !== 'write') bits.push('<button type="button" class="em-sum-item" data-em-step="write"><span class="em-sum-faint">Subject</span><span>' + esc(clip(c.subject, 60)) + '</span></button>');
    return '<div class="em-sum" id="em-sum">' + bits.join('') + '</div>';
  }
  function footHtml() {
    var steps = stepList(), step = curStep(), i = steps.indexOf(step), next = steps[i + 1], prev = steps[i - 1];
    var bl = stepBlockers(step);
    return '<div class="em-wiz-foot" id="em-wiz-foot">' +
      (prev ? '<button type="button" class="btn btn-outline" data-em-step="' + prev + '"><span aria-hidden="true">&larr;</span> Back</button>' : '<span></span>') +
      '<div class="em-wiz-foot-r">' +
      (next && bl.length ? '<span class="em-wiz-why">' + esc(bl[0]) + '</span>' : '') +
      (step !== 'type' && step !== 'review' ? '<button type="button" class="btn btn-outline" data-em-save-draft>Save draft</button>' : '') +
      (next ? '<button type="button" class="btn btn-primary" data-em-next' + (bl.length ? ' disabled' : '') + '>Next: ' + esc(stepShort(next)) + ' <span aria-hidden="true">&rarr;</span></button>' : '') +
      '</div></div>';
  }
  // Re-draw the parts that depend on what is being typed, without touching the field being typed in.
  function swapHtml(sel, html) {
    var el = root.querySelector(sel); if (!el) return;
    var tmp = document.createElement('div'); tmp.innerHTML = html;
    if (tmp.firstChild) el.parentNode.replaceChild(tmp.firstChild, el);
  }
  function refreshChrome() {
    if (state.tab !== 'compose' || state.progress) return;
    swapHtml('#em-stepper', stepperHtml());
    swapHtml('#em-wiz-foot', footHtml());
    if (curStep() !== 'type') swapHtml('#em-sum', summaryHtml());
  }

  // ---- Step 1: what kind of email, and where to start from ----
  var TEMPLATE_BLURBS = {
    general: 'A plain message with a greeting and sign-off.',
    course: 'Written for one course, with the course name filled in.',
    announce: 'Announce an event, with a booking button.',
    newsletter: 'Events, opportunities and news, in sections.',
    opportunity: 'A placement, job or scheme with a closing date.',
    committee: 'A notice to the committee.',
    'sk-update': 'An update for people in Sankofa.',
    'sk-welcome': 'Tell mentees and mentors their Circle is ready.',
    'motm-nudge': 'Ask members to nominate someone.',
    'motm-close': 'Nominations are closing soon.',
    'motm-thanks': 'Thank people who nominated.',
    'fb-request': 'Ask people who came to an event for feedback.',
    'fb-join': 'Invite guests who left feedback to join.',
    blank: 'Start with an empty page.',
    't-exclusive': 'Invitation only, with a personal ticket.',
    't-standard': 'A simple ticket for people who booked.',
    't-gala': 'Formal wording, dress code and dietary note.',
    'm-invite': 'Any online meeting, with a calendar invitation.',
    'm-committee': 'A committee meeting, with an agenda.',
    'm-webinar': 'A talk or info session for people who signed up.',
    'm-reminder': 'A short "starting soon" note with the link.'
  };
  // Who a template is usually for. Chosen for you on the next step if you haven't picked anyone yet.
  var TEMPLATE_AUDIENCE = {
    newsletter: ['all_members'], committee: ['committee'], 'm-committee': ['committee'],
    'sk-update': ['sk_mentee_apps'], 'sk-welcome': ['sk_hub_mentees', 'sk_hub_mentors'],
    'motm-nudge': ['motm_not_yet'], 'motm-close': ['motm_not_yet'], 'motm-thanks': ['motm_done'],
    'fb-request': ['ev_registrants'], 'fb-join': ['fb_guests']
  };
  var TEMPLATE_PANEL = { course: 'courses' };

  function typeStepHtml() {
    var c = state.c;
    var html = '<section class="em-card"><h3>What are you sending?</h3>' +
      '<p class="em-hint">Choose the kind of email first. Event tickets and meeting invitations get an extra step for the event or meeting details.</p>' +
      '<div class="em-kinds">' + Object.keys(KINDS).map(function (k) {
        return '<button type="button" class="em-kind' + (c.kind === k ? ' is-on' : '') + '" data-em-kind="' + k + '" aria-pressed="' + (c.kind === k) + '">' + kindIcon(k) + '<span><strong>' + KINDS[k].label + '</strong><small>' + KINDS[k].desc + '</small></span></button>';
      }).join('') + '</div></section>';
    var built = TEMPLATES.filter(function (t) { return t.kind === c.kind; });
    var mine = (state.saved || []).filter(function (t) { return (t.kind || 'message') === c.kind; });
    html += '<section class="em-card"><h3>Start from</h3><p class="em-hint">Pick a starting point. You can change every word when you write it.</p><div class="em-tpls">' +
      built.map(function (t) {
        var v = 'b:' + t.id, on = c.template === v;
        var aud = (TEMPLATE_AUDIENCE[t.id] || []).map(function (id) { var g = groupById(id); return g ? (g.title || g.label) : ''; }).filter(Boolean);
        if (TEMPLATE_PANEL[t.id] === 'courses') aud = ['one course'];
        return '<button type="button" class="em-tpl' + (on ? ' is-on' : '') + '" data-em-pick-template="' + v + '" aria-pressed="' + on + '"><strong>' + esc(t.name) + '</strong><small>' + esc(TEMPLATE_BLURBS[t.id] || '') + '</small>' +
          (aud.length ? '<span class="em-tpl-for">Usually for: ' + esc(aud.join(', ')) + '</span>' : '') + '</button>';
      }).join('') +
      mine.map(function (t) {
        var v = 's:' + t.id, on = c.template === v;
        return '<button type="button" class="em-tpl is-saved' + (on ? ' is-on' : '') + '" data-em-pick-template="' + esc(v) + '" aria-pressed="' + on + '"><strong>' + esc(t.name) + '</strong><small>' + esc(clip(t.subject, 70)) + '</small><span class="em-tpl-for">Saved by the committee</span></button>';
      }).join('') + '</div></section>';
    return html;
  }
  function suggestAudience(v) {
    var c = state.c, id = v.indexOf('b:') === 0 ? v.slice(2) : '';
    var empty = !c.groups.length && !Object.keys(c.manual).length && !c.extras.length && !c.fromCampaign;
    state.suggestNote = '';
    if (TEMPLATE_PANEL[id]) state.audTab = TEMPLATE_PANEL[id];
    if (!empty || !TEMPLATE_AUDIENCE[id]) return;
    var ids = TEMPLATE_AUDIENCE[id].filter(function (g) { return !!groupById(g); });
    if (!ids.length) return;
    c.groups = ids.slice();
    state.audTab = '';
    var t = TEMPLATES.filter(function (x) { return x.id === id; })[0];
    state.suggestNote = 'Chosen for you because you picked "' + (t ? t.name : 'that template') + '". Change it if you like.';
  }

  // ---- Step 2: who it is for ----
  var AUD_TABS = [['everyone', 'Everyone'], ['courses', 'By course'], ['committee', 'Committee'], ['people', 'Specific people'], ['more', 'More groups']];
  function selectedIn(panel) {
    var c = state.c;
    if (panel === 'people') return Object.keys(c.manual).length + c.extras.length;
    var n = c.groups.filter(function (id) { var g = groupById(id); return g && g.panel === panel; }).length;
    if (panel === 'more' && c.fromCampaign) n++;
    return n;
  }
  function audTab() {
    if (state.audTab) return state.audTab;
    var c = state.c;
    for (var i = 0; i < c.groups.length; i++) { var g = groupById(c.groups[i]); if (g) return g.panel; }
    if (Object.keys(c.manual).length || c.extras.length) return 'people';
    if (c.fromCampaign) return 'more';
    return 'everyone';
  }
  function groupCard(g, extra) {
    var on = state.c.groups.indexOf(g.id) !== -1, n = countFor(g);
    return '<button type="button" class="em-gcard' + (on ? ' is-on' : '') + (g.accent ? ' em-accent-' + esc(g.accent) : '') + '" data-em-group="' + esc(g.id) + '" aria-pressed="' + on + '">' +
      '<span class="em-gcard-tick" aria-hidden="true">' + (on ? '✓' : '') + '</span>' +
      '<span class="em-gcard-main"><strong>' + esc(g.label) + '</strong>' + (g.desc ? '<small>' + esc(g.desc) + '</small>' : '') + (extra || '') + '</span>' +
      '<span class="em-gcard-n"><b>' + n.toLocaleString('en-GB') + '</b><small>' + (n === 1 ? 'person' : 'people') + '</small></span></button>';
  }
  function courseCard(g) {
    var slug = g.id.slice(7), byYear = {}, order = [];
    allPeople().forEach(function (p) { if (g.match(p) && p.year) { if (!byYear[p.year]) { byYear[p.year] = 0; order.push(p.year); } byYear[p.year]++; } });
    order = state.years.filter(function (y) { return byYear[y]; }).concat(order.filter(function (y) { return state.years.indexOf(y) === -1; }));
    var yrs = order.length ? '<span class="em-gcard-years">' + order.map(function (y) { return esc(y.replace(/^Year\s+/i, 'Y').replace(/^Foundation Year$/i, 'FY')) + ': ' + byYear[y]; }).join(' · ') + '</span>' : '';
    var full = courseName(slug), short = courseShort(slug);
    return groupCard({ id: g.id, label: short, desc: full && full !== short ? full : '', accent: g.accent, match: g.match }, yrs);
  }
  function chipsFor(list) {
    return '<div class="em-chips">' + list.map(function (g) {
      var on = state.c.groups.indexOf(g.id) !== -1;
      return '<button type="button" class="em-chip' + (on ? ' is-on' : '') + '" data-em-group="' + esc(g.id) + '" aria-pressed="' + on + '"' + (g.desc ? ' title="' + esc(g.desc) + '"' : '') + '>' + (on ? '<span aria-hidden="true">✓</span>' : '') + esc(g.label) + ' <b>' + countFor(g) + '</b></button>';
    }).join('') + '</div>';
  }
  function yearChips() {
    var cy = state.c.courseYears || {};
    if (!state.years.length) return '';
    return '<div class="em-aud-group"><span class="em-label">Which years? <small>(optional, leave all off for every year)</small></span><div class="em-chips em-chips-sm">' + state.years.map(function (y) {
      var on = !!cy[y];
      return '<button type="button" class="em-chip' + (on ? ' is-on' : '') + '" data-em-cyear="' + esc(y) + '" aria-pressed="' + on + '">' + esc(y) + '</button>';
    }).join('') + '</div></div>';
  }

  function audienceHtml() {
    var c = state.c, tab = audTab();
    var html = '<section class="em-card"><h3>Who is it for?</h3>' +
      '<p class="em-hint">Choose one or more. You can mix them, for example Pharmacy and Medicine, or the Supporting Committee plus a few people by name. Nobody gets it twice.</p>';
    if (state.suggestNote) html += '<p class="em-note">' + esc(state.suggestNote) + '</p>';
    html += '<div class="em-audtabs" role="tablist" aria-label="Kinds of group">' + AUD_TABS.map(function (t) {
      var n = selectedIn(t[0]), on = tab === t[0];
      return '<button type="button" role="tab" id="em-audtab-' + t[0] + '" aria-selected="' + on + '" aria-controls="em-audpanel" class="' + (on ? 'is-on' : '') + '" data-em-audtab="' + t[0] + '">' + t[1] + (n ? ' <span class="em-count">' + n + '</span>' : '') + '</button>';
    }).join('') + '</div><div class="em-audpanel" id="em-audpanel" role="tabpanel" aria-labelledby="em-audtab-' + tab + '">';

    var gs = groups();
    if (tab === 'everyone') {
      html += '<div class="em-gcards">' + gs.filter(function (g) { return g.panel === 'everyone'; }).map(function (g) { return groupCard(g); }).join('') + '</div>';
    } else if (tab === 'courses') {
      var cg = gs.filter(function (g) { return g.panel === 'courses'; });
      html += cg.length ? '<p class="em-hint">Each course is its own option. Pick one to write to just that course, or several to write to all of them.</p><div class="em-gcards em-courses">' + cg.map(courseCard).join('') + '</div>' + yearChips()
        : '<p class="sh-muted">No courses are set up yet. Courses come from the Members Hub (migration 136).</p>';
    } else if (tab === 'committee') {
      html += '<div class="em-gcards">' + gs.filter(function (g) { return g.panel === 'committee'; }).map(function (g) { return groupCard(g); }).join('') + '</div>';
    } else if (tab === 'people') {
      html += peoplePanelHtml();
    } else {
      html += morePanelHtml();
    }
    html += '</div></section>';
    html += chosenHtml();
    return html;
  }

  function peoplePanelHtml() {
    var c = state.c, html = '<div class="em-add"><label class="em-label" for="em-search">Find someone by name or email</label><div class="em-add-row"><input type="search" id="em-search" placeholder="Search members, committee, professionals, applicants…" value="' + esc(state.search) + '" autocomplete="off">' +
      '<button type="button" class="btn btn-outline btn-sm" data-em-paste-toggle aria-expanded="' + state.pasteOpen + '">Paste addresses</button></div>';
    var q = lc(state.search);
    if (q.length >= 2) {
      var hits = allPeople().filter(function (p) { return !c.manual[p.key] && (lc(p.name).indexOf(q) !== -1 || p.key.indexOf(q) !== -1); }).slice(0, 8);
      html += '<div class="em-hits">' + (hits.length ? hits.map(function (p) {
        return '<div class="em-hit"><span class="em-hit-main"><strong>' + esc(p.name || p.email) + '</strong><small>' + esc(p.email) + (describePerson(p) ? ' · ' + esc(describePerson(p)) : '') + '</small></span><button type="button" class="btn btn-outline btn-sm" data-em-add="' + esc(p.key) + '">Add</button></div>';
      }).join('') : '<p class="sh-muted">Nobody found. ' + (validEmail(state.search) ? '<button type="button" class="link-button" data-em-add-address>Add ' + esc(state.search.trim()) + ' as a new address</button>' : 'You can paste any email address with "Paste addresses".') + '</p>') + '</div>';
    } else html += '<p class="em-hint">Type at least two letters. You can add as many people as you like, on their own or on top of the groups you chose.</p>';
    if (state.pasteOpen) {
      html += '<div class="em-paste"><label class="em-field"><span>Email addresses (one per line, or separated by commas). "Name &lt;email&gt;" works too.</span><textarea id="em-paste" rows="4" placeholder="ada.okoye@nhs.net&#10;Kwame Mensah <kwame@example.com>">' + esc(state.paste) + '</textarea></label>' +
        '<div class="em-actions"><button type="button" class="btn btn-primary btn-sm" data-em-paste-add>Add them</button><button type="button" class="btn btn-outline btn-sm" data-em-paste-toggle>Close</button></div></div>';
    }
    html += '</div>';
    var named = Object.keys(c.manual).map(function (k) { return state.people[k] || c.manual[k]; }).filter(function (p) { return p && p.key; }).concat(c.extras.map(extraPerson));
    if (named.length) {
      html += '<div class="em-aud-group"><span class="em-label">Added by name (' + named.length + ')</span><div class="em-named">' + named.map(function (p) {
        return '<span class="em-pill"><span>' + esc(p.name || p.email) + '</span><button type="button" class="em-x" data-em-unadd="' + esc(p.key) + '" aria-label="Remove ' + esc(p.name || p.email) + '">&times;</button></span>';
      }).join('') + '</div></div>';
    }
    return html;
  }

  function morePanelHtml() {
    var c = state.c, html = '', sections = {}, order = [];
    groups().filter(function (g) { return g.panel === 'more'; }).forEach(function (g) { if (!sections[g.section]) { sections[g.section] = []; order.push(g.section); } sections[g.section].push(g); });
    order.forEach(function (s) { html += '<div class="em-aud-group"><span class="em-label">' + esc(s) + '</span>' + chipsFor(sections[s]) + '</div>'; });

    // Options for the groups chosen here
    var need = {};
    c.groups.forEach(function (id) { var g = groupById(id); (g && g.refine || []).forEach(function (r) { need[r] = true; }); });
    var rf = c.refine, refine = '';
    var need = {};
    c.groups.forEach(function (id) { var g = groupById(id); (g && g.refine || []).forEach(function (r) { need[r] = true; }); });
    var rf = c.refine, refine = '';
    if (need.phase) refine += '<label class="em-field"><span>Sankofa phase</span><select data-em-refine="phase">' + selectOptions([['all', 'Every phase']].concat(state.rounds.map(function (r) { return [r.id, r.name]; })), rf.phase) + '</select></label>';
    if (need.status) refine += '<label class="em-field"><span>Application status</span><select data-em-refine="status">' + selectOptions([['all', 'Any'], ['pending', 'Pending'], ['accepted', 'Accepted'], ['declined', 'Declined']], rf.status) + '</select></label>';
    if (need.placed) refine += '<label class="em-field"><span>In a Circle</span><select data-em-refine="placed">' + selectOptions([['all', 'Either'], ['placed', 'Placed in a Circle'], ['unplaced', 'Not placed yet']], rf.placed) + '</select></label>';
    if (need.circle) refine += '<label class="em-field"><span>Circle</span><select data-em-refine="circle">' + selectOptions([['all', 'Every Circle']].concat(state.circles.map(function (x) { return [x.id, x.name]; })), rf.circle) + '</select></label>';
    if (need.event) refine += '<label class="em-field"><span>Event</span><select data-em-refine="event">' + selectOptions([['all', 'Any event']].concat(state.siteEvents.map(function (e) { return [e.slug, e.name]; })), rf.event) + '</select></label>';
    if (need.updates) refine += '<label class="em-field"><span>Which guests</span><select data-em-refine="updates">' + selectOptions([['asked', 'Only those who asked for updates'], ['all', 'Every guest who left feedback']], rf.updates) + '</select></label>';
    if (need.procat) {
      var cats = {}; allPeople().forEach(function (p) { if (p.kinds.professional && p.proCategory) cats[p.proCategory] = true; });
      refine += '<label class="em-field"><span>Kind of professional</span><select data-em-refine="procat">' + selectOptions([['all', 'Every professional']].concat(Object.keys(cats).sort().map(function (x) { return [x, x[0].toUpperCase() + x.slice(1)]; })), rf.procat) + '</select></label>';
    }
    if (refine) html += '<div class="em-refine">' + refine + '</div>';
    if (refine) html += '<div class="em-refine">' + refine + '</div>';

    if (c.fromCampaign) {
      html += '<div class="em-from"><span class="em-label">From an earlier email</span><div class="em-from-row"><span>People who got <strong>' + esc(c.fromCampaign.subject) + '</strong></span>' +
        '<select data-em-refine="subset" aria-label="Which of them">' + selectOptions(Object.keys(SUBSETS).filter(function (k) { return (k !== 'checked_in' && k !== 'not_checked_in') || c.fromCampaign.kind === 'ticket'; }).map(function (k) { return [k, SUBSETS[k][0].toUpperCase() + SUBSETS[k].slice(1)]; }), c.refine.subset) + '</select>' +
        '<button type="button" class="em-x" data-em-clear-from aria-label="Remove">&times;</button></div></div>';
    } else {
      html += '<p class="em-hint">To email the people who got an earlier email (or only those who didn\'t open it), open it under Sent and choose "Email these people again".</p>';
    }
    return html;
  }

  // Everyone chosen so far, from every tab, with ways to narrow it down and check the list.
  function chosenHtml() {
    var c = state.c, list = candidates();
    var chosen = list.filter(function (p) { return !c.excluded[p.key] && !leftOutWhy(p); });
    var leftOut = list.filter(function (p) { return !!leftOutWhy(p); });
    var html = '<section class="em-card em-chosen"><h3 class="em-total" aria-live="polite">' + (list.length ? plural(chosen.length, 'person', 'people') + ' will get it' : 'No one chosen yet') + '</h3>';

    var pills = c.groups.map(function (id) {
      var g = groupById(id); if (!g) return '';
      var cyl = Object.keys(c.courseYears || {});
      return '<span class="em-pill"><span>' + esc(g.panel === 'courses' ? courseShort(id.slice(7)) + (cyl.length ? ' · ' + cyl.join(', ') : '') : g.label) + '</span><button type="button" class="em-x" data-em-group="' + esc(id) + '" aria-label="Remove ' + esc(g.label) + '">&times;</button></span>';
    });
    if (c.fromCampaign) pills.push('<span class="em-pill"><span>Got "' + esc(clip(c.fromCampaign.subject, 40)) + '"</span><button type="button" class="em-x" data-em-clear-from aria-label="Remove">&times;</button></span>');
    var named = Object.keys(c.manual).length + c.extras.length;
    if (named) pills.push('<button type="button" class="em-pill em-pill-btn" data-em-audtab="people">' + plural(named, 'person', 'people') + ' added by name</button>');
    pills = pills.filter(Boolean);
    html += pills.length ? '<div class="em-named">' + pills.join('') + '</div>' : '<p class="sh-muted">Nothing chosen yet. Pick a group above, or add people by name.</p>';

    if (c.groups.length || c.fromCampaign) {
      var f = c.filters, nf = Object.keys(f.courses).length + Object.keys(f.years).length + (f.role !== 'any' ? 1 : 0);
      html += '<details class="em-narrow"' + (nf ? ' open' : '') + '><summary>Narrow it down' + (nf ? ' <span class="em-count">' + nf + '</span>' : '') + ' <small>only some courses, years or roles, across everything chosen</small></summary><div class="em-narrow-body">' +
        '<div class="em-aud-group"><span class="em-label">Only these courses</span><div class="em-chips em-chips-sm">' + state.courses.map(function (co) {
          var on = !!f.courses[co.slug];
          return '<button type="button" class="em-chip' + (on ? ' is-on' : '') + '" data-em-fcourse="' + esc(co.slug) + '" aria-pressed="' + on + '">' + esc(co.short_name || co.name) + '</button>';
        }).join('') + '</div></div>' +
        (state.years.length ? '<div class="em-aud-group"><span class="em-label">Only these years</span><div class="em-chips em-chips-sm">' + state.years.map(function (y) {
          var on = !!f.years[y];
          return '<button type="button" class="em-chip' + (on ? ' is-on' : '') + '" data-em-fyear="' + esc(y) + '" aria-pressed="' + on + '">' + esc(y) + '</button>';
        }).join('') + '</div></div>' : '') +
        '<div class="em-aud-group"><span class="em-label">Role</span><div class="em-chips em-chips-sm">' + [['any', 'Anyone'], ['committee', 'Committee only'], ['not_committee', 'Not committee']].map(function (o) {
          return '<button type="button" class="em-chip' + (f.role === o[0] ? ' is-on' : '') + '" data-em-frole="' + o[0] + '" aria-pressed="' + (f.role === o[0]) + '">' + o[1] + '</button>';
        }).join('') + '</div></div>' +
        (nf ? '<button type="button" class="link-button" data-em-fclear>Clear these</button>' : '') + '</div></details>';
    }

    var unsubN = leftOut.filter(function (p) { return leftOutWhy(p) !== 'already has a ticket'; }).length, ticketN = leftOut.length - unsubN;
    if (unsubN || c.essential) {
      html += '<div class="em-leftout">' + (unsubN ? '<p class="em-note">' + plural(unsubN, 'person is', 'people are') + ' left out because they unsubscribed or their address bounced.</p>' : '') +
        '<label class="sh-check em-essential"><input type="checkbox" data-em-essential' + (c.essential ? ' checked' : '') + '> <span>This is essential: about their account, membership, safety, or an event they are attending. It goes to people who unsubscribed from updates too, with no unsubscribe link. Never use it for news.</span></label></div>';
    }
    if (ticketN) html += '<p class="em-note">' + plural(ticketN, 'person', 'people') + ' already ' + (ticketN === 1 ? 'has' : 'have') + ' a ticket for this event, so they are left out. <button type="button" class="link-button" data-em-second-ticket>' + (c.allowSecondTicket ? 'Don\'t send them another' : 'Send them another anyway') + '</button></p>';

    if (list.length) {
      html += '<details class="em-listbox"' + (state.listOpen ? ' open' : '') + '><summary data-em-list-toggle>See everyone on the list <small>untick anyone who shouldn\'t get it</small></summary>' +
        '<div class="em-recipients-head"><span class="em-recipients-tools"><button type="button" class="link-button" data-em-all="1">Select all</button><button type="button" class="link-button" data-em-all="0">None</button><button type="button" class="link-button" data-em-export-list>Download list</button></span></div>';
      if (state.listOpen) {
        html += '<div class="em-recipient-list" data-keep-scroll="recipients">' + list.map(function (p) {
          var why = leftOutWhy(p), on = !c.excluded[p.key] && !why;
          var last = lastEmailed(p.key);
          return '<label class="em-recipient' + (on ? '' : ' is-off') + '"><input type="checkbox" data-em-tick="' + esc(p.key) + '"' + (on ? ' checked' : '') + (why ? ' disabled' : '') + '>' +
            '<span class="em-recipient-main"><strong>' + esc(p.name || p.email) + '</strong><small>' + esc(p.email) + (describePerson(p) ? ' · ' + esc(describePerson(p)) : '') + (why ? ' · <em>' + esc(why) + '</em>' : '') + '</small>' +
            (last ? '<small class="em-last">Last emailed ' + esc(timeAgo(last.at)) + ': ' + esc(last.subject) + '</small>' : '') + '</span>' +
            (c.manual[p.key] || p.extra ? '<button type="button" class="em-x" data-em-unadd="' + esc(p.key) + '" aria-label="Remove ' + esc(p.name || p.email) + '">&times;</button>' : '') + '</label>';
        }).join('') + '</div>';
      }
      html += '</details>';
    }
    return html + '</section>';
  }
  // When each person was last emailed (from the Sent record, shown in the list so nobody gets three emails in a day).
  var lastIndex = null;
  function lastEmailed(key) {
    if (!lastIndex) {
      lastIndex = {};
      Object.keys(campaignPeople).forEach(function (id) {
        var camp = state.campaigns.filter(function (c) { return c.id === id; })[0]; if (!camp) return;
        campaignPeople[id].forEach(function (r) { if (r.status !== 'sent') return; var k = lc(r.email); if (!lastIndex[k] || lastIndex[k].at < r.sent_at) lastIndex[k] = { at: r.sent_at, subject: camp.subject }; });
      });
      state.legacy.forEach(function (row) { var k = lc(row.recipient_email); if (row.status === 'sent' && (!lastIndex[k] || lastIndex[k].at < row.created_at)) lastIndex[k] = { at: row.created_at, subject: row.subject }; });
    }
    return lastIndex[key] || null;
  }

  function detailsHtml() {
    var c = state.c, d = c.details, dp = c.dateParts, html = '<section class="em-card"><h3>' + (c.kind === 'ticket' ? 'Event details' : 'Meeting details') + '</h3>' +
      '<p class="em-hint">' + (c.kind === 'ticket' ? 'These go on everyone\'s ticket and in the calendar invitation. Fields marked * are needed.' : 'These go in the meeting box at the top of the email and in the calendar invitation. Fields marked * are needed.') + '</p>';
    if (c.kind === 'ticket') {
      if (state.siteEvents.length) {
        html += '<label class="em-field"><span>Which event?</span><select id="em-event-pick">' + selectOptions([['', 'Choose from the Events page, or type below']].concat(state.siteEvents.map(function (e) { return [e.slug, e.name + (e.date_text ? ' · ' + e.date_text : '')]; })), d.event_slug || '') + '</select></label>';
      }
      html += '<div class="em-grid">' +
        '<label class="em-field em-span2"><span>Event name *</span><input type="text" id="em-d-title" data-em-detail="title" maxlength="120" value="' + esc(d.title || '') + '" placeholder="The ACMS Midlands Medics Gala"></label>' +
        dateFields(dp, true) +
        '<label class="em-field"><span>Venue</span><input type="text" id="em-d-venue" data-em-detail="venue" maxlength="120" value="' + esc(d.venue || '') + '" placeholder="The Assembly Rooms"></label>' +
        '<label class="em-field"><span>Address</span><input type="text" id="em-d-address" data-em-detail="address" maxlength="200" value="' + esc(d.address || '') + '" placeholder="Bailgate, Lincoln LN1 3AR"></label>' +
        '<label class="em-field"><span>Ticket type</span><input type="text" id="em-d-type" data-em-detail="ticket_type" maxlength="40" value="' + esc(d.ticket_type || '') + '" placeholder="Exclusive invitation, VIP, Guest…" list="em-ticket-types"></label>' +
        '<datalist id="em-ticket-types"><option value="Exclusive invitation"><option value="VIP"><option value="General admission"><option value="Speaker"><option value="Guest of honour"><option value="Committee"></datalist>' +
        '<label class="em-field"><span>Admits</span><select id="em-d-admits" data-em-detail="admits">' + selectOptions([1, 2, 3, 4, 5, 6].map(function (n) { return [n, n === 1 ? 'One person' : n + ' people']; }), d.admits || 1) + '</select></label>' +
        '<label class="em-field"><span>Dress code</span><input type="text" id="em-d-dress" data-em-detail="dress_code" maxlength="60" value="' + esc(d.dress_code || '') + '" placeholder="Black tie"></label>' +
        '<label class="em-field em-span2"><span>Notes shown on the ticket page and in the calendar</span><textarea id="em-d-notes" data-em-detail="notes" rows="2" maxlength="600" placeholder="Doors open 6:30pm. Bring student ID.">' + esc(d.notes || '') + '</textarea></label>' +
        '</div>';
      html += '<p class="em-hint">Everyone gets their own ticket code and QR code. At the door, scan it with any phone camera (signed in with Email or Events access) or type the code in Sent &rsaquo; this email &rsaquo; Door.</p>';
    } else {
      var plat = platformOf(d.meeting_url);
      html += '<div class="em-grid">' +
        '<label class="em-field em-span2"><span>Meeting name *</span><input type="text" id="em-d-title" data-em-detail="title" maxlength="120" value="' + esc(d.title || '') + '" placeholder="Pharmacy careers Q&amp;A"></label>' +
        '<label class="em-field em-span2"><span>Meeting link *' + (plat && plat !== 'Online' ? ' <em class="em-plat">' + esc(plat) + '</em>' : '') + '</span><input type="url" id="em-d-url" data-em-detail="meeting_url" maxlength="600" value="' + esc(d.meeting_url || '') + '" placeholder="https://teams.microsoft.com/l/meetup-join/…  or a Zoom / Meet link"></label>' +
        dateFields(dp, false) +
        '<label class="em-field"><span>Meeting ID (optional)</span><input type="text" id="em-d-mid" data-em-detail="meeting_id" maxlength="60" value="' + esc(d.meeting_id || '') + '"></label>' +
        '<label class="em-field"><span>Passcode (optional)</span><input type="text" id="em-d-pass" data-em-detail="passcode" maxlength="60" value="' + esc(d.passcode || '') + '"></label>' +
        '<label class="em-field em-span2"><span>Notes for the calendar entry (agenda, what to prepare)</span><textarea id="em-d-notes" data-em-detail="notes" rows="2" maxlength="600">' + esc(d.notes || '') + '</textarea></label>' +
        '</div>';
    }
    html += '<label class="sh-check"><input type="checkbox" data-em-calendar' + (d.calendar !== false ? ' checked' : '') + '> <span>Attach a calendar invitation (Gmail and Outlook show "Add to calendar"; it updates if you send a change later)</span></label>';
    if (d.calendar_uid) html += '<p class="em-note">' + (d.cancelled ? 'This cancels the earlier invitation: it is taken out of people\'s calendars.' : 'This updates the earlier invitation in people\'s calendars rather than adding a second one.') + '</p>';
    return html + '</section>';
  }
  function dateFields(dp, allowAllDay) {
    return '<label class="em-field"><span>Date *</span><input type="date" id="em-d-date" data-em-date="date" value="' + esc(dp.date) + '"></label>' +
      '<div class="em-field em-times"><span>Time (UK)</span><div class="em-time-row">' +
      '<input type="time" id="em-d-start" data-em-date="start" value="' + esc(dp.start) + '" aria-label="Starts"' + (dp.allDay ? ' disabled' : '') + '><span aria-hidden="true">to</span>' +
      '<input type="time" id="em-d-end" data-em-date="end" value="' + esc(dp.end) + '" aria-label="Ends"' + (dp.allDay ? ' disabled' : '') + '></div>' +
      (allowAllDay ? '<label class="em-inline-check"><input type="checkbox" data-em-allday' + (dp.allDay ? ' checked' : '') + '> All day</label>' : '') + '</div>';
  }

  function messageHtml() {
    var c = state.c;
    var tpl = '<option value="">Change template…</option><optgroup label="Built in">' + TEMPLATES.filter(function (t) { return t.kind === c.kind; }).map(function (t) {
      return '<option value="b:' + t.id + '"' + (c.template === 'b:' + t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>';
    }).join('') + '</optgroup>';
    var mine = (state.saved || []).filter(function (t) { return (t.kind || 'message') === c.kind; });
    if (mine.length) tpl += '<optgroup label="Saved by the committee">' + mine.map(function (t) { return '<option value="s:' + esc(t.id) + '"' + (c.template === 's:' + t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') + '</optgroup>';
    var tokens = [['{first_name}', 'First name'], ['{name}', 'Full name'], ['{course}', 'Course'], ['{year}', 'Year']];
    if (c.kind !== 'message') tokens = tokens.concat([['{event}', c.kind === 'ticket' ? 'Event' : 'Meeting'], ['{date}', 'Date'], ['{time}', 'Time'], ['{details}', c.kind === 'ticket' ? 'Ticket (place it)' : 'Meeting box (place it)']]);
    if (c.kind === 'ticket') tokens.push(['{ticket_code}', 'Ticket code']);
    if (c.kind === 'meeting') tokens.push(['{meeting_link}', 'Meeting link']);
    if (c.groups.some(function (g) { return /^sk_/.test(g); })) tokens = tokens.concat([['{phase}', 'Phase'], ['{circle}', 'Circle']]);
    if (c.groups.indexOf('ev_registrants') !== -1 || c.groups.indexOf('fb_guests') !== -1) tokens = tokens.concat([['{event}', 'Event'], ['{feedback_link}', 'Feedback link']]);
    var seen = {}; tokens = tokens.filter(function (t) { if (seen[t[0]]) return false; seen[t[0]] = true; return true; });
    var fromOpts = FROM_NAMES.map(function (n) { return [n === 'LACMS' ? '' : n, n]; });
    var list = recipients();

    var html = '<div class="em-write-grid"><section class="em-card"><h3>Write your email</h3>' +
      '<div class="em-grid">' +
      '<label class="em-field"><span>Template</span><div class="em-tpl-row"><select id="em-template">' + tpl + '</select>' +
      (c.template.indexOf('s:') === 0 ? '<button type="button" class="em-x" data-em-del-template title="Delete this saved template" aria-label="Delete this saved template">&times;</button>' : '') + '</div></label>' +
      '<label class="em-field"><span>From</span><select id="em-from">' + selectOptions(fromOpts, c.fromName || '') + '</select></label>' +
      '<label class="em-field em-span2"><span>Subject *</span><input type="text" id="em-subject" maxlength="150" value="' + esc(c.subject) + '" autocomplete="off"></label>' +
      '<label class="em-field em-span2"><span>Preview text <small>(the grey line inboxes show after the subject)</small></span><input type="text" id="em-preheader" maxlength="150" value="' + esc(c.preheader) + '" autocomplete="off"></label>' +
      '</div>' +
      '<div class="em-editor"><div class="em-toolbar" role="toolbar" aria-label="Formatting">' +
      [['bold', '<b>B</b>', 'Bold'], ['italic', '<i>I</i>', 'Italic'], ['h1', 'H1', 'Big heading'], ['h2', 'H2', 'Small heading'], ['list', '• List', 'Bullet list'], ['olist', '1. List', 'Numbered list'],
        ['link', 'Link', 'Link'], ['button', 'Button', 'A gold button'], ['note', 'Note', 'Highlighted note'], ['hr', '—', 'Divider line']].map(function (b) {
        return '<button type="button" data-em-fmt="' + b[0] + '" title="' + b[2] + '" aria-label="' + b[2] + '">' + b[1] + '</button>';
      }).join('') + '</div>' +
      '<textarea id="em-body" rows="13" maxlength="10000" aria-label="Message" placeholder="Hi {first_name},&#10;&#10;…">' + esc(c.body) + '</textarea>' +
      '<div class="em-tools"><span class="em-insert">Fill in: ' + tokens.map(function (t) { return '<button type="button" data-em-insert="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</span><span class="em-counter">' + c.body.length.toLocaleString('en-GB') + ' / 10,000</span></div>' +
      '<details class="em-help"><summary>Formatting help</summary><ul><li><code>**bold**</code>, <code>*italic*</code></li><li><code># Heading</code>, <code>## Smaller heading</code></li><li><code>- item</code> or <code>1. item</code> for lists</li><li><code>[words](https://link)</code> for a link, <code>[button: Book now](https://link)</code> on its own line for a gold button</li><li><code>&gt; text</code> for a highlighted note, <code>---</code> for a line</li>' +
      (c.kind !== 'message' ? '<li><code>{details}</code> on its own line places the ' + (c.kind === 'ticket' ? 'ticket' : 'meeting box') + '; otherwise it goes at the end.</li>' : '') + '</ul></details></div>' +
      '<div class="em-actions"><button type="button" class="btn btn-outline btn-sm" data-em-save-template>Save as a template</button></div>' +
      '<div class="em-save-tpl" id="em-save-row" hidden><input type="text" id="em-save-name" maxlength="80" placeholder="Template name" aria-label="Template name"><button type="button" class="btn btn-primary btn-sm" data-em-save-confirm>Save</button></div>' +
      '</section>';
    html += previewHtml(false) + '</div>';
    return html;
  }
  // The live preview (on the Write step) and, on the last step, with a test send.
  function previewHtml(withTest) {
    var c = state.c, list = recipients(), html = '';

    // Preview
    html += '<section class="em-card em-preview-card"><div class="em-preview-head"><h3>Preview</h3><div class="em-preview-tools">' +
      (list.length > 1 ? '<label class="em-preview-as"><span>As</span><select id="em-preview-as">' + selectOptions(list.slice(0, 50).map(function (p) { return [p.key, p.name || p.email]; }), state.previewAs || (list[0] && list[0].key)) + '</select></label>' : '') +
      '<div class="em-seg" role="group" aria-label="Preview size"><button type="button" data-em-pmode="desktop" aria-pressed="' + (state.previewMode === 'desktop') + '" class="' + (state.previewMode === 'desktop' ? 'is-on' : '') + '">Computer</button><button type="button" data-em-pmode="mobile" aria-pressed="' + (state.previewMode === 'mobile') + '" class="' + (state.previewMode === 'mobile' ? 'is-on' : '') + '">Phone</button></div></div></div>' +
      '<div class="em-inbox"><span class="em-inbox-from">' + esc(c.fromName || 'LACMS') + '</span><span class="em-inbox-subj"><strong id="em-inbox-subject">' + esc(c.subject || '(no subject yet)') + '</strong> <span id="em-inbox-pre">' + esc(c.preheader) + '</span></span></div>' +
      '<div class="em-frame-wrap is-' + state.previewMode + '"><iframe id="em-frame" title="Email preview" sandbox="allow-popups allow-popups-to-escape-sandbox"></iframe><div class="em-frame-busy" id="em-frame-busy"' + (state.previewBusy ? '' : ' hidden') + '>Updating…</div></div>' +
      '<p class="em-hint" id="em-preview-note">' + (state.previewError ? esc(state.previewError) : 'Exactly as it will arrive, with ' + esc(greetName(samplePerson().name)) + '\'s details filled in. Links in the preview work.') + '</p>' +
      '';
    if (withTest) {
      html += '<div class="em-test"><h4>Send yourself a test first</h4><p class="em-hint">Goes to ' + esc(state.me.email || 'you') + ', marked [Test]. Add up to two more addresses to check on other phones or apps (optional).</p><div class="em-add-row"><input type="text" id="em-test-to" value="' + esc(state.testTo) + '" placeholder="another@address.com, third@address.com" aria-label="Extra test addresses">' +
        '<button type="button" class="btn btn-primary btn-sm" data-em-test' + (state.testBusy ? ' disabled' : '') + '>' + (state.testBusy ? 'Sending…' : 'Send test') + '</button></div>' + (state.testResult ? '<p class="em-note">' + esc(state.testResult) + '</p>' : '') + '</div>';
    }
    html += '</section>';
    return html;
  }

  function reviewHtml() {
    var c = state.c, list = recipients(), d = buildDetails();
    function row(label, val, step) {
      return '<div class="em-rv-row"><dt>' + label + '</dt><dd>' + val + '</dd>' + (step ? '<dd class="em-rv-edit"><button type="button" class="link-button" data-em-step="' + step + '" aria-label="Change ' + esc(label.toLowerCase()) + '">Change</button></dd>' : '<dd class="em-rv-edit"></dd>') + '</div>';
    }
    var who = '<strong>' + plural(list.length, 'person', 'people') + '</strong>' + (audienceLabel() ? '<br><small>' + esc(audienceLabel()) + '</small>' : '') +
      (list.length && list.length <= 6 ? '<br><small>' + list.map(function (p) { return esc(p.name || p.email); }).join(', ') + '</small>' : '');
    var html = '<section class="em-card"><h3>Check and send</h3><p class="em-hint">Everything in one place. Change anything, look at the preview, send yourself a test, then send it now or later.</p><dl class="em-review">' +
      row('Type', kindIcon(c.kind) + ' ' + esc(KINDS[c.kind].label), 'type') +
      row('To', who, 'audience');
    if (c.kind !== 'message') {
      var where = c.kind === 'ticket' ? [d.venue, d.address].filter(Boolean).join(', ') : (d.platform || '');
      var extra = c.kind === 'ticket' ? [d.ticket_type, d.admits > 1 ? 'admits ' + d.admits : '', d.dress_code].filter(Boolean).join(' · ') : (d.passcode ? 'Passcode ' + d.passcode : '');
      html += row(c.kind === 'ticket' ? 'Event' : 'Meeting', '<strong>' + esc(d.title || '') + '</strong><br><small>' + esc(prettyWhen(d)) + (where ? ' · ' + esc(where) : '') + '</small>' + (extra ? '<br><small>' + esc(extra) + '</small>' : '') +
        (d.calendar !== false ? '<br><small>With a calendar invitation' + (d.calendar_uid ? (d.cancelled ? ' that cancels the earlier one' : ' that updates the earlier one') : '') + '</small>' : ''), 'details');
    }
    html += row('From', esc(c.fromName || 'LACMS'), 'write') +
      row('Subject', esc(c.subject) + (c.preheader ? '<br><small>' + esc(c.preheader) + '</small>' : ''), 'write') +
      row('Unsubscribes', '<label class="sh-check em-essential"><input type="checkbox" data-em-essential' + (c.essential ? ' checked' : '') + '> <span>' + (c.essential ? 'Essential: goes to people who unsubscribed too, with no unsubscribe link.' : 'Respected: people who unsubscribed are left out, and the email has an unsubscribe link. Tick only for account, membership, safety or an event they are attending.') + '</span></label>', null) +
      '</dl></section>';
    html += '<div class="em-review-grid">' + previewHtml(true) + sendHtml() + '</div>';
    return html;
  }
  function sendHtml() {
    var c = state.c, pr = problems();
    var min = londonParts(new Date(Date.now() + 5 * 60000).toISOString());
    var html = '<section class="em-card em-send"><h3>When should it go?</h3>' +
      '<div class="em-seg em-when" role="radiogroup" aria-label="When"><button type="button" role="radio" data-em-when="now" aria-checked="' + (c.when === 'now') + '" class="' + (c.when === 'now' ? 'is-on' : '') + '">Send now</button><button type="button" role="radio" data-em-when="later" aria-checked="' + (c.when === 'later') + '" class="' + (c.when === 'later' ? 'is-on' : '') + '">Send later</button></div>';
    if (c.when === 'later') {
      var sp = londonParts(c.sendAt);
      html += '<div class="em-later"><label class="em-field"><span>Date</span><input type="date" id="em-send-date" data-em-sendat="date" min="' + esc(min.date) + '" value="' + esc(sp.date) + '"></label>' +
        '<label class="em-field"><span>Time (UK)</span><input type="time" id="em-send-time" data-em-sendat="time" value="' + esc(sp.time) + '"></label>' +
        '<div class="em-quick">' + quickTimes().map(function (q) { return '<button type="button" class="em-chip em-chip-xs" data-em-quick="' + esc(q[0]) + '">' + esc(q[1]) + '</button>'; }).join('') + '</div></div>' +
        '<p class="em-hint">The list of people is fixed when you schedule it. To change it, open it from Drafts &amp; scheduled.</p>';
    }
    if (pr.blockers.length || pr.warnings.length) {
      html += '<ul class="em-checks">' + pr.blockers.map(function (b) { return '<li class="is-bad">' + esc(b) + '</li>'; }).join('') + pr.warnings.map(function (w) { return '<li class="is-warn">' + esc(w) + '</li>'; }).join('') + '</ul>';
    } else html += '<ul class="em-checks"><li class="is-ok">Ready. Each person gets their own email from the LACMS address; nobody sees anyone else.</li></ul>';
    var label = !pr.count ? 'Choose who to send to' : (c.when === 'later' ? 'Schedule for ' + plural(pr.count, 'person', 'people') : 'Send to ' + plural(pr.count, 'person', 'people'));
    html += '<div class="em-send-row"><button type="button" class="btn btn-outline" data-em-save-draft>Save draft</button>' +
      '<button type="button" class="btn btn-primary em-send-btn" data-em-send' + (pr.blockers.length ? ' disabled' : '') + '>' + label + '</button></div></section>';
    return html;
  }
  function quickTimes() {
    var out = [], now = new Date();
    function at(daysAhead, hh) {
      var p = londonParts(new Date(now.getTime() + daysAhead * 86400000).toISOString());
      return londonIso(p.date, hh);
    }
    var t9 = at(1, '09:00'); out.push([t9, 'Tomorrow 9am']);
    out.push([at(1, '18:00'), 'Tomorrow 6pm']);
    var dow = new Date(londonParts(now.toISOString()).date + 'T12:00:00Z').getUTCDay();
    var toMon = ((8 - dow) % 7) || 7; out.push([at(toMon, '09:00'), 'Monday 9am']);
    return out;
  }

  function confirmHtml() {
    var c = state.c, list = recipients(), cf = state.confirm;
    var big = list.length >= BIG_SEND;
    var summary = audienceLabel() || 'chosen people';
    return '<div class="em-modal" role="dialog" aria-modal="true" aria-labelledby="em-confirm-title"><div class="em-modal-box">' +
      '<h3 id="em-confirm-title">' + (cf.kind === 'schedule' ? 'Schedule this email?' : 'Send this email now?') + '</h3>' +
      '<dl class="em-dl"><dt>What</dt><dd>' + kindIcon(c.kind) + ' ' + esc(c.subject) + '</dd>' +
      '<dt>To</dt><dd><strong>' + plural(list.length, 'person', 'people') + '</strong> · ' + esc(summary) + (list.length <= 5 ? '<br><small>' + list.map(function (p) { return esc(p.name || p.email); }).join(', ') + '</small>' : '') + '</dd>' +
      (c.kind !== 'message' ? '<dt>' + (c.kind === 'ticket' ? 'Event' : 'Meeting') + '</dt><dd>' + esc(buildDetails().title || '') + ' · ' + esc(prettyWhen(buildDetails())) + '</dd>' : '') +
      '<dt>When</dt><dd>' + (cf.kind === 'schedule' ? esc(when(c.sendAt)) + ' (UK time)' : 'Straight away') + '</dd>' +
      (c.essential ? '<dt>Essential</dt><dd>Yes, sent to people who unsubscribed too</dd>' : '') + '</dl>' +
      (big ? '<label class="sh-check"><input type="checkbox" data-em-confirm-big> <span>I\'ve checked this should go to all ' + list.length.toLocaleString('en-GB') + ' people</span></label>' : '') +
      '<p class="em-hint">' + (cf.kind === 'schedule' ? 'You can cancel or change it until then from Drafts &amp; scheduled.' : 'Once it goes, it can\'t be unsent.') + '</p>' +
      '<div class="em-actions em-actions-end"><button type="button" class="btn btn-outline" data-em-confirm-no>Go back</button><button type="button" class="btn btn-primary" data-em-confirm-yes' + (big ? ' disabled' : '') + '>' + (cf.kind === 'schedule' ? 'Schedule it' : 'Send now') + '</button></div>' +
      '</div></div>';
  }

  function progressHtml() {
    var p = state.progress, done = p.sent + p.failed + p.skipped, pc = p.total ? Math.round(done / p.total * 100) : 0;
    var html = '<section class="em-card em-progress-card"><h3>' + (p.done ? (p.failed ? 'Sent, with some problems' : 'Sent') : 'Sending…') + '</h3>' +
      '<div class="em-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pc + '"><span style="width:' + pc + '%"></span></div>' +
      '<p><strong>' + p.sent.toLocaleString('en-GB') + '</strong> of ' + p.total.toLocaleString('en-GB') + ' sent' + (p.skipped ? ' · ' + p.skipped + ' left out (unsubscribed)' : '') + (p.failed ? ' · <span class="em-bad">' + p.failed + ' failed</span>' : '') + '</p>';
    if (p.error) html += '<p class="em-warn">' + esc(p.error) + '</p>';
    if (!p.done) html += '<p class="em-hint">Sending happens on the server, so you can leave this page and it carries on.</p>';
    html += '<div class="em-actions">' + (p.done || p.error ? '<button type="button" class="btn btn-primary btn-sm" data-em-open-sent="' + esc(p.campaignId) + '">See who got it</button><button type="button" class="btn btn-outline btn-sm" data-em-new>Write another</button>' : '') +
      (p.error && !p.done ? '<button type="button" class="btn btn-outline btn-sm" data-em-resume="' + esc(p.campaignId) + '">Try again</button>' : '') + '</div></section>';
    return html;
  }

  // ---- Drafts & scheduled ----
  function statsOf(id) { return state.stats[id] || { total: 0, queued: 0, sending: 0, sent: 0, failed: 0, skipped: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0, checked_in: 0 }; }
  function queueHtml() {
    var list = state.campaigns.filter(function (c) { return c.status === 'draft' || c.status === 'scheduled' || c.status === 'sending'; });
    if (state.campaignsError) return '<p class="em-warn">' + esc(state.campaignsError) + '</p>';
    if (!list.length) return '<div class="em-empty"><p>No drafts or scheduled emails.</p><button type="button" class="btn btn-primary btn-sm" data-em-tab="compose">Write an email</button></div>';
    list.sort(function (a, b) { var o = { sending: 0, scheduled: 1, draft: 2 }; return o[a.status] - o[b.status] || String(a.send_at || a.updated_at).localeCompare(String(b.send_at || b.updated_at)); });
    return '<div class="em-list">' + list.map(function (c) {
      var s = statsOf(c.id);
      var badge = c.status === 'scheduled' ? '<span class="em-pill is-sched">Scheduled · ' + esc(when(c.send_at)) + '</span>' : c.status === 'sending' ? '<span class="em-pill is-sending">Sending · ' + s.sent + ' of ' + s.total + '</span>' : '<span class="em-pill">Draft</span>';
      return '<article class="em-item"><div class="em-item-main">' + kindIcon(c.kind) + '<div><strong>' + esc(c.subject || '(no subject)') + '</strong><small>' + badge + ' ' + esc(c.audience_label || 'No one chosen yet') + (c.recipient_count ? ' · ' + plural(c.recipient_count, 'person', 'people') : '') +
        ' · ' + (c.created_by_name ? esc(c.created_by_name) + ', ' : '') + 'updated ' + esc(timeAgo(c.updated_at)) + (c.last_error ? ' · <span class="em-bad">' + esc(c.last_error) + '</span>' : '') + '</small></div></div>' +
        '<div class="em-item-actions">' +
        (c.status === 'sending' ? '<button type="button" class="btn btn-primary btn-sm" data-em-resume="' + esc(c.id) + '">Carry on sending</button>' : '<button type="button" class="btn btn-outline btn-sm" data-em-edit="' + esc(c.id) + '">Open</button>') +
        (c.status === 'scheduled' ? '<button type="button" class="btn btn-outline btn-sm" data-em-send-now="' + esc(c.id) + '">Send now</button><button type="button" class="btn btn-outline btn-sm" data-em-unschedule="' + esc(c.id) + '">Unschedule</button>' : '') +
        (c.status !== 'sending' ? '<button type="button" class="em-x" data-em-delete="' + esc(c.id) + '" aria-label="Delete">&times;</button>' : '') +
        '</div></article>';
    }).join('') + '</div>';
  }

  // ---- Sent ----
  function sentHtml() {
    if (state.campaignsError) return '<p class="em-warn">' + esc(state.campaignsError) + '</p>';
    var list = state.campaigns.filter(function (c) { return c.status === 'sent' || c.status === 'cancelled' || (c.status === 'sending'); });
    var html = '';
    if (!list.length && !state.legacy.length) return '<div class="em-empty"><p>Nothing sent yet. Everything you send is recorded here, with who opened it.</p></div>';
    var totals = { sent: 0, opened: 0, delivered: 0 };
    list.forEach(function (c) { var s = statsOf(c.id); totals.sent += s.sent; totals.opened += s.opened; totals.delivered += s.delivered; });
    if (list.length) html += '<div class="em-kpis"><div><b>' + list.length + '</b><span>emails</span></div><div><b>' + totals.sent.toLocaleString('en-GB') + '</b><span>people reached</span></div><div><b>' + (totals.delivered ? pct(totals.opened, totals.delivered) : '–') + '</b><span>opened (average)</span></div></div>';
    html += '<div class="em-list">' + list.map(function (c) {
      var s = statsOf(c.id), open = state.openCampaign === c.id;
      return '<article class="em-item em-sent' + (open ? ' is-open' : '') + '"><button type="button" class="em-item-head" data-em-open="' + esc(c.id) + '" aria-expanded="' + open + '">' +
        '<span class="em-item-main">' + kindIcon(c.kind) + '<span><strong>' + esc(c.subject) + '</strong><small>' + esc(when(c.started_at || c.created_at)) + (c.created_by_name ? ' · ' + esc(c.created_by_name) : '') + ' · ' + esc(c.audience_label || '') + '</small></span></span>' +
        '<span class="em-meters">' + meter('Sent', s.sent, s.total) + (s.delivered || s.opened ? meter('Opened', s.opened, s.sent) : '') + (s.clicked ? meter('Clicked', s.clicked, s.sent) : '') + (c.kind === 'ticket' ? meter('Came', s.checked_in, s.sent) : '') +
        (s.failed ? '<span class="em-pill is-bad">' + s.failed + ' failed</span>' : '') + (c.status === 'sending' ? '<span class="em-pill is-sending">Sending</span>' : '') + '</span></button>' +
        (open ? detailHtml(c) : '') + '</article>';
    }).join('') + '</div>';
    if (state.legacy.length) html += legacyHtml();
    return html;
  }
  function meter(label, n, d) {
    var p = d ? Math.round(n / d * 100) : 0;
    return '<span class="em-meter" title="' + esc(label + ': ' + n + ' of ' + d) + '"><span class="em-meter-top"><b>' + (label === 'Sent' ? n.toLocaleString('en-GB') : p + '%') + '</b> ' + label.toLowerCase() + '</span><span class="em-meter-bar"><span style="width:' + p + '%"></span></span></span>';
  }
  function detailHtml(c) {
    var d = state.detail;
    if (!d || d.id !== c.id) return '<div class="em-detail"><p class="sh-muted">Loading…</p></div>';
    var rows = d.rows, s = statsOf(c.id);
    var filters = [['all', 'Everyone', rows.length], ['opened', 'Opened', rows.filter(function (r) { return r.opened_at; }).length], ['unopened', 'Not opened', rows.filter(function (r) { return r.status === 'sent' && !r.opened_at; }).length],
      ['clicked', 'Clicked', rows.filter(function (r) { return r.clicked_at; }).length], ['failed', 'Failed', rows.filter(function (r) { return r.status === 'failed'; }).length], ['skipped', 'Left out', rows.filter(function (r) { return r.status === 'skipped'; }).length]];
    if (c.kind === 'ticket') filters.push(['in', 'Checked in', rows.filter(function (r) { return r.checked_in_at; }).length], ['notin', 'Not checked in', rows.filter(function (r) { return r.status === 'sent' && !r.checked_in_at; }).length]);
    var f = state.detailFilter, q = lc(state.detailSearch);
    var shown = rows.filter(function (r) {
      if (q && lc(r.name).indexOf(q) === -1 && lc(r.email).indexOf(q) === -1 && lc(r.ticket_code).indexOf(q) === -1) return false;
      switch (f) {
        case 'opened': return !!r.opened_at; case 'unopened': return r.status === 'sent' && !r.opened_at; case 'clicked': return !!r.clicked_at;
        case 'failed': return r.status === 'failed'; case 'skipped': return r.status === 'skipped'; case 'in': return !!r.checked_in_at; case 'notin': return r.status === 'sent' && !r.checked_in_at;
        default: return true;
      }
    });
    var html = '<div class="em-detail">';
    if (c.kind !== 'message' && c.details) html += '<p class="em-detail-when">' + kindIcon(c.kind) + ' <strong>' + esc(c.details.title || '') + '</strong> · ' + esc(prettyWhen(c.details)) + (c.details.venue ? ' · ' + esc(c.details.venue) : '') + (c.details.cancelled ? ' · <span class="em-bad">Cancellation</span>' : '') + '</p>';
    if (!s.delivered && s.sent) html += '<p class="em-note">Delivered, opened and clicked appear here once Resend delivery tracking is switched on (README section 190, step 4).</p>';
    html += '<div class="em-actions">' +
      (s.failed ? '<button type="button" class="btn btn-primary btn-sm" data-em-retry="' + esc(c.id) + '">Retry the ' + s.failed + ' that failed</button>' : '') +
      '<button type="button" class="btn btn-outline btn-sm" data-em-again="' + esc(c.id) + '">Email these people again</button>' +
      '<button type="button" class="btn btn-outline btn-sm" data-em-duplicate="' + esc(c.id) + '">Reuse this email</button>' +
      (c.kind === 'meeting' && !(c.details || {}).cancelled ? '<button type="button" class="btn btn-outline btn-sm" data-em-mupdate="' + esc(c.id) + '">Change time or link</button><button type="button" class="btn btn-outline btn-sm" data-em-mcancel="' + esc(c.id) + '">Cancel the meeting</button>' : '') +
      '<button type="button" class="btn btn-outline btn-sm" data-em-export="' + esc(c.id) + '">Download (CSV)</button></div>';
    if (c.kind === 'ticket') {
      html += '<div class="em-door"><span class="em-label">Door</span><div class="em-add-row"><input type="text" id="em-door-code" value="' + esc(state.doorCode) + '" placeholder="Type a ticket code, e.g. K7QM-29XD" autocomplete="off" autocapitalize="characters" aria-label="Ticket code"><button type="button" class="btn btn-primary btn-sm" data-em-door>Check in</button></div>' +
        (state.doorResult ? '<p class="em-door-result">' + state.doorResult + '</p>' : '') +
        '<p class="em-hint">Or scan the QR code on someone\'s ticket with your phone camera while signed in. ' + s.checked_in + ' of ' + s.sent + ' checked in.</p>' +
        '<details class="em-addmore"><summary>Send this ticket to more people</summary><label class="em-field"><span>Email addresses (one per line, or "Name &lt;email&gt;")</span><textarea id="em-add-people" rows="3">' + esc(state.addPeople) + '</textarea></label><button type="button" class="btn btn-outline btn-sm" data-em-add-people="' + esc(c.id) + '">Send them a ticket</button></details></div>';
    }
    html += '<div class="em-filter-row"><div class="em-chips em-chips-sm">' + filters.filter(function (x) { return x[0] === 'all' || x[2]; }).map(function (x) {
      return '<button type="button" class="em-chip' + (f === x[0] ? ' is-on' : '') + '" data-em-dfilter="' + x[0] + '">' + x[1] + ' <b>' + x[2] + '</b></button>';
    }).join('') + '</div><input type="search" id="em-dsearch" placeholder="Search…" value="' + esc(state.detailSearch) + '" aria-label="Search recipients"></div>';
    html += '<div class="em-table-wrap" data-keep-scroll="detail"><table class="em-table"><thead><tr><th>Person</th><th>Status</th>' + (c.kind === 'ticket' ? '<th>Ticket</th>' : '') + '</tr></thead><tbody>' + shown.slice(0, 500).map(function (r) {
      return '<tr><td><strong>' + esc(r.name || r.email) + '</strong><small>' + esc(r.email) + '</small></td><td>' + statusHtml(r) + '</td>' +
        (c.kind === 'ticket' ? '<td class="em-ticket-cell"><code>' + esc(r.ticket_code || '') + '</code>' + (r.status === 'sent' ? (r.checked_in_at ? '<span class="em-pill is-ok">In ' + esc(new Date(r.checked_in_at).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', timeZone: TZ })) + '</span><button type="button" class="link-button" data-em-checkin="' + esc(r.token) + '" data-undo="1">Undo</button>' : '<button type="button" class="btn btn-outline btn-xs" data-em-checkin="' + esc(r.token) + '">Check in</button>') : '') + '</td>' : '') + '</tr>';
    }).join('') + (shown.length > 500 ? '<tr><td colspan="3" class="sh-muted">Showing the first 500. Search to find someone, or download the CSV.</td></tr>' : '') + (!shown.length ? '<tr><td colspan="3" class="sh-muted">Nobody here.</td></tr>' : '') + '</tbody></table></div>';
    html += '<details class="em-detail-msg"><summary>The message</summary><div class="em-msg-plain">' + esc(c.body).replace(/\n/g, '<br>') + '</div></details>';
    return html + '</div>';
  }
  function statusHtml(r) {
    if (r.status === 'failed') return '<span class="em-pill is-bad" title="' + esc(r.error || '') + '">' + (r.bounced_at ? 'Bounced' : 'Failed') + '</span><small class="em-err">' + esc(r.error || '') + '</small>';
    if (r.status === 'skipped') return '<span class="em-pill">Left out</span><small>' + esc(r.error || '') + '</small>';
    if (r.status === 'queued' || r.status === 'sending') return '<span class="em-pill is-sending">Waiting</span>';
    var bits = [];
    if (r.complained_at) bits.push('<span class="em-pill is-bad">Marked as spam</span>');
    if (r.clicked_at) bits.push('<span class="em-pill is-ok">Clicked' + (r.click_count > 1 ? ' ×' + r.click_count : '') + '</span>');
    else if (r.opened_at) bits.push('<span class="em-pill is-ok">Opened' + (r.open_count > 1 ? ' ×' + r.open_count : '') + '</span>');
    else if (r.delivered_at) bits.push('<span class="em-pill">Delivered</span>');
    else bits.push('<span class="em-pill">Sent</span>');
    return bits.join(' ') + '<small>' + esc(timeAgo(r.opened_at || r.delivered_at || r.sent_at)) + '</small>';
  }
  function legacyHtml() {
    var map = {}, order = [];
    state.legacy.forEach(function (row) {
      var b = map[row.batch_id];
      if (!b) { b = map[row.batch_id] = { subject: row.subject, audience: row.audience, at: row.created_at, sent: 0, failed: 0 }; order.push(b); }
      if (row.status === 'sent') b.sent++; else b.failed++;
    });
    return '<details class="em-legacy"' + (state.legacyOpen ? ' open' : '') + '><summary>Earlier emails, sent before the new email system (' + order.length + ')</summary><ul>' + order.map(function (b) {
      return '<li><strong>' + esc(b.subject) + '</strong><small>' + esc(when(b.at)) + (b.audience ? ' · ' + esc(b.audience) : '') + ' · ' + b.sent + ' sent' + (b.failed ? ', ' + b.failed + ' failed' : '') + '</small></li>';
    }).join('') + '</ul></details>';
  }

  // ---- Unsubscribes ----
  function unsubHtml() {
    var q = lc(state.supSearch);
    var rows = Object.keys(state.suppressed).map(function (k) { var s = state.suppressed[k], p = state.people[k]; return { email: k, name: p ? p.name : '', reason: s.reason, at: s.at }; })
      .filter(function (r) { return !q || r.email.indexOf(q) !== -1 || lc(r.name).indexOf(q) !== -1; })
      .sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
    var label = { unsubscribed: 'Unsubscribed from an email', opted_out: 'Switched off in their settings', manual: 'Taken off by the committee', bounced: 'Address bounced', complained: 'Marked an email as spam' };
    var html = '<section class="em-card"><h3>People who don\'t get society updates</h3><p class="em-hint">They are left out of every email automatically, unless you tick "Essential". Bounced and spam addresses are added for you, which protects the society\'s sending reputation.</p>' +
      '<div class="em-add-row"><input type="search" id="em-sup-search" value="' + esc(state.supSearch) + '" placeholder="Search…" aria-label="Search unsubscribes"></div>' +
      (rows.length ? '<div class="em-table-wrap"><table class="em-table"><thead><tr><th>Person</th><th>Why</th><th></th></tr></thead><tbody>' + rows.map(function (r) {
        return '<tr><td><strong>' + esc(r.name || r.email) + '</strong>' + (r.name ? '<small>' + esc(r.email) + '</small>' : '') + '</td><td>' + esc(label[r.reason] || r.reason) + '<small>' + esc(r.at ? timeAgo(r.at) : '') + '</small></td><td>' +
          (r.reason === 'opted_out' ? '<small class="sh-muted">Only they can change this</small>' : '<button type="button" class="link-button" data-em-sup-remove="' + esc(r.email) + '">Allow emails again</button>') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="sh-muted">' + (q ? 'Nobody found.' : 'Nobody has unsubscribed.') + '</p>') +
      '<div class="em-add"><label class="em-label" for="em-sup-add">Take someone off the list (they asked in person, for example)</label><div class="em-add-row"><input type="email" id="em-sup-add" value="' + esc(state.supAdd) + '" placeholder="name@example.com"><button type="button" class="btn btn-outline btn-sm" data-em-sup-add>Add</button></div></div></section>';
    return html;
  }

  // ---------------------------------------------------------------------
  // Preview (rendered by the send-campaign function, so it is exactly what arrives)
  // ---------------------------------------------------------------------
  var previewSeq = 0;
  function localPreview() {
    var c = state.c, body = esc(c.body).split(/\n{2,}/).map(function (p) { return '<p>' + p.replace(/\n/g, '<br>') + '</p>'; }).join('');
    return '<!doctype html><html><body style="margin:0;padding:24px;background:#0a0a0c;color:#f5f1e6;font-family:-apple-system,Segoe UI,Arial,sans-serif;line-height:1.6;font-size:15px"><div style="max-width:560px;margin:0 auto;background:#141414;border-radius:14px;padding:24px;border:1px solid rgba(212,166,43,.3)">' + body + '</div></body></html>';
  }
  function requestPreview() {
    if (state.tab !== 'compose' || state.progress || !state.loaded || state.setupNeeded) return;
    if (curStep() !== 'write' && curStep() !== 'review') return;
    var seq = ++previewSeq, c = state.c;
    if (!c.body.trim() && !c.subject.trim()) { state.previewHtml = ''; state.previewError = ''; paintPreview(); return; }
    state.previewBusy = true; var busy = document.getElementById('em-frame-busy'); if (busy) busy.hidden = false;
    invoke({ action: 'preview', campaign: campaignPayload(), sample: samplePerson() }).then(function (res) {
      if (seq !== previewSeq) return;
      state.previewBusy = false; state.previewHtml = res.html || ''; state.previewError = '';
      paintPreview();
    }, function (e) {
      if (seq !== previewSeq) return;
      state.previewBusy = false; state.previewHtml = localPreview();
      state.previewError = 'Showing a simple preview: ' + (e.message || 'the live preview is not available');
      paintPreview();
    });
  }
  var schedulePreview = debounce(requestPreview, 650);
  function paintPreview() {
    var f = document.getElementById('em-frame'); if (!f) return;
    var html = state.previewHtml || '<!doctype html><html><body style="margin:0;display:grid;place-items:center;height:100vh;background:#0a0a0c;color:#837e73;font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:14px">Your email appears here as you write.</body></html>';
    // Links open in a new tab, never inside the preview.
    html = html.replace('<head>', '<head><base target="_blank">');
    if (f.getAttribute('data-html') !== String(html.length) + ':' + previewSeq) { f.srcdoc = html; f.setAttribute('data-html', String(html.length) + ':' + previewSeq); }
    var busy = document.getElementById('em-frame-busy'); if (busy) busy.hidden = !state.previewBusy;
    var note = document.getElementById('em-preview-note');
    if (note) note.textContent = state.previewError || ('Exactly as it will arrive, with ' + greetName(samplePerson().name) + '\'s details filled in. Links in the preview work.');
  }
  // Typing shouldn't rebuild the page (it would lose the cursor): refresh only what depends on the text.
  function softUpdate() {
    var c = state.c;
    var cnt = root.querySelector('.em-counter'); if (cnt) cnt.textContent = c.body.length.toLocaleString('en-GB') + ' / 10,000';
    var s = document.getElementById('em-inbox-subject'); if (s) s.textContent = c.subject || '(no subject yet)';
    var pre = document.getElementById('em-inbox-pre'); if (pre) pre.textContent = c.preheader;
    if (root.querySelector('.em-send')) swapHtml('.em-send', sendHtml());
    refreshChrome();
    saveLocalSoon();
    schedulePreview();
  }

  // ---------------------------------------------------------------------
  // Saving and sending
  // ---------------------------------------------------------------------
  function campaignRow(status) {
    var p = campaignPayload(), c = state.c;
    return {
      kind: p.kind, status: status, subject: p.subject, preheader: p.preheader || null, body: p.body, from_name: p.from_name, essential: p.essential,
      details: p.details, audience: serializeAudience(), audience_label: audienceLabel() || null, recipient_count: recipients().length,
      send_at: status === 'scheduled' ? c.sendAt : null, created_by_name: state.me.name || null,
      calendar_sequence: c.calendarSequence || 0
    };
  }
  function saveCampaign(status) {
    var row = campaignRow(status), c = state.c;
    var q = c.id ? supabaseClient.from('email_campaigns').update(row).eq('id', c.id).select().single()
      : supabaseClient.from('email_campaigns').insert(row).select().single();
    return q.then(function (r) {
      if (r.error) throw new Error(r.error.message);
      c.id = r.data.id;
      var i = state.campaigns.map(function (x) { return x.id; }).indexOf(r.data.id);
      if (i === -1) state.campaigns.unshift(r.data); else state.campaigns[i] = r.data;
      saveLocalDraft();
      return r.data;
    });
  }
  function writeRecipients(campaignId, list) {
    return supabaseClient.from('email_recipients').delete().eq('campaign_id', campaignId).in('status', ['queued', 'skipped', 'failed']).then(function (r) {
      if (r.error) throw new Error(r.error.message);
      var rows = list.map(function (p) { return { campaign_id: campaignId, email: p.email, name: p.name || null, kind: personKind(p), merge: mergeFor(p) }; });
      var chunks = [];
      for (var i = 0; i < rows.length; i += 500) chunks.push(rows.slice(i, i + 500));
      return chunks.reduce(function (pr, chunk) {
        return pr.then(function () { return supabaseClient.from('email_recipients').insert(chunk).then(function (res) { if (res.error) throw new Error(res.error.message); }); });
      }, Promise.resolve());
    });
  }
  function personKind(p) {
    if (p.kinds && p.kinds.professional) return 'professional';
    if (p.kinds && p.kinds.member) return 'member';
    if (p.kinds && p.kinds.pending) return 'pending_member';
    if (p.menteeApp || p.mentorApp) return 'applicant';
    return 'other';
  }

  function saveDraftNow() {
    return saveCampaign('draft').then(function () {
      state.flash = 'Draft saved. Anyone with the Email tile can open it from Drafts &amp; scheduled.';
      render();
    }, function (e) { state.flash = '<span class="em-bad">Couldn\'t save the draft: ' + esc(e.message) + '</span>'; render(); });
  }

  function doSend() {
    var list = recipients(), c = state.c;
    var schedule = c.when === 'later';
    state.confirm = null;
    state.progress = { campaignId: null, total: list.length, sent: 0, failed: 0, skipped: 0, done: false, error: '' };
    render();
    saveCampaign('draft').then(function (row) {
      state.progress.campaignId = row.id;
      return writeRecipients(row.id, list).then(function () { return row; });
    }).then(function (row) {
      if (schedule) {
        return supabaseClient.from('email_campaigns').update({ status: 'scheduled', send_at: c.sendAt }).eq('id', row.id).then(function (r) {
          if (r.error) throw new Error(r.error.message);
          state.progress = null;
          state.flash = 'Scheduled for ' + esc(when(c.sendAt)) + ' (UK time), to ' + plural(list.length, 'person', 'people') + '.';
          finishCompose();
          return loadCampaigns().then(function () { state.tab = 'queue'; render(); });
        });
      }
      return runSend(row.id);
    }).catch(function (e) {
      if (state.progress) { state.progress.error = e.message || String(e); render(); }
    });
  }
  function finishCompose() {
    var kind = state.c.kind;
    state.c = freshCompose(kind);
    lsDel(DRAFT_KEY);
    state.previewHtml = ''; state.previewAs = ''; lastIndex = null;
    state.audTab = ''; state.listOpen = false; state.suggestNote = ''; state.search = ''; state.testResult = '';
  }
  // Keep calling the function until everyone is done; it works through the list on the server.
  function runSend(id) {
    var p = state.progress || (state.progress = { campaignId: id, total: 0, sent: 0, failed: 0, skipped: 0, done: false, error: '' });
    p.campaignId = id; p.error = '';
    state.tab = 'compose';
    render();
    var stop = false;
    function poll() {
      if (stop) return;
      supabaseClient.rpc('email_campaign_stats').then(function (r) {
        if (r.error || !r.data) return;
        state.stats = r.data;
        var s = r.data[id]; if (!s || !state.progress) return;
        state.progress.total = s.total; state.progress.sent = s.sent; state.progress.failed = s.failed; state.progress.skipped = s.skipped;
        if (state.tab === 'compose') render();
      });
      setTimeout(poll, 2000);
    }
    setTimeout(poll, 1500);
    function round(n) {
      return invoke({ action: 'send', campaign_id: id }).then(function (res) {
        if (res.done || res.scheduled || n > 30) return res;
        return round(n + 1);
      });
    }
    return round(0).then(function () {
      stop = true;
      return loadCampaigns();
    }).then(function () {
      var s = statsOf(id);
      if (state.progress) { state.progress.total = s.total; state.progress.sent = s.sent; state.progress.failed = s.failed; state.progress.skipped = s.skipped; state.progress.done = true; }
      if (state.c.id === id) finishCompose();
      delete campaignPeople[id];
      render();
    }, function (e) {
      stop = true;
      if (state.progress) state.progress.error = (e.message || String(e)) + ' Nothing is lost: it is saved under Drafts & scheduled, and you can try again.';
      loadCampaigns().then(render);
    });
  }

  function sendTest() {
    var pr = state.c;
    if (!pr.subject.trim() || !pr.body.trim()) { state.testResult = 'Add a subject and a message first.'; render(); return; }
    var extra = state.testTo.split(/[\s,;]+/).filter(validEmail).slice(0, 2);
    state.testBusy = true; state.testResult = ''; render();
    invoke({ action: 'test', campaign: campaignPayload(), sample: samplePerson(), to: extra }).then(function (res) {
      state.testBusy = false; state.testResult = 'Sent to ' + (res.sent || []).join(', ') + ', filled in as if for ' + samplePerson().name + '. Tests aren\'t recorded in Sent.'; render();
    }, function (e) { state.testBusy = false; state.testResult = 'Couldn\'t send the test: ' + e.message; render(); });
  }

  // ---------------------------------------------------------------------
  // Opening, reusing, following up
  // ---------------------------------------------------------------------
  function loadIntoCompose(camp, opts) {
    opts = opts || {};
    var c = freshCompose(camp.kind);
    if (!opts.copy) c.id = camp.id;
    c.subject = camp.subject || ''; c.preheader = camp.preheader || ''; c.body = camp.body || ''; c.fromName = camp.from_name || ''; c.essential = !!camp.essential;
    c.details = Object.assign({ calendar: true, admits: 1 }, clone(camp.details || {}));
    var sp = londonParts(c.details.starts_at), ep = londonParts(c.details.ends_at);
    c.dateParts = { date: c.details.all_day ? String(c.details.starts_at || '').slice(0, 10) : sp.date, start: c.details.all_day ? '' : sp.time, end: c.details.all_day ? '' : ep.time, allDay: !!c.details.all_day };
    if (camp.status === 'scheduled' && !opts.copy) { c.when = 'later'; c.sendAt = camp.send_at; }
    c.step = 'review'; c.reached = 'review';
    state.c = c; state.audTab = ''; state.listOpen = false; state.suggestNote = '';
    if (opts.keepAudience !== false) applyAudience(camp.audience || {});
    state.tab = 'compose'; state.previewHtml = ''; state.previewAs = ''; state.confirm = null; state.progress = null;
    saveLocalDraft();
    render(); schedulePreview();
    window.scrollTo({ top: root.getBoundingClientRect().top + window.scrollY - 80, behavior: 'smooth' });
  }
  function followUp(camp, mode) {
    // mode: 'again' | 'update' | 'cancel'
    return loadCampaignPeople(camp.id).then(function () {
      if (mode === 'again') {
        state.c = freshCompose('message');
        state.c.fromCampaign = { id: camp.id, subject: camp.subject, kind: camp.kind };
        state.c.refine.subset = 'received';
        state.c.subject = 'Re: ' + camp.subject;
        state.c.body = 'Hi {first_name},\n\n[your message]\n\nThe LACMS Committee';
        state.c.step = 'write'; state.c.reached = 'review'; state.audTab = ''; state.suggestNote = '';
      } else {
        loadIntoCompose(camp, { copy: true, keepAudience: false });
        state.c.fromCampaign = { id: camp.id, subject: camp.subject, kind: camp.kind };
        state.c.refine.subset = 'received';
        state.c.details.calendar_uid = (camp.details && camp.details.calendar_uid) || camp.id;
        state.c.calendarSequence = (camp.calendar_sequence || 0) + 1;
        state.c.essential = true;
        if (mode === 'cancel') {
          state.c.details.cancelled = true;
          state.c.subject = 'Cancelled: ' + ((camp.details && camp.details.title) || camp.subject);
          state.c.body = 'Hi {first_name},\n\nUnfortunately **{event}** on {date} is cancelled. It has been taken out of your calendar if you added it.\n\n{details}\n\n[Reason, and what happens next]\n\nSorry for any inconvenience,\nThe LACMS Committee';
        } else {
          state.c.subject = 'Updated: ' + ((camp.details && camp.details.title) || camp.subject);
          state.c.body = 'Hi {first_name},\n\nThe details for **{event}** have changed. The new details are below, and your calendar will update if you added it.\n\n{details}\n\nThe LACMS Committee';
        }
        state.c.step = mode === 'cancel' ? 'write' : 'details';
      }
      state.tab = 'compose'; state.previewHtml = '';
      saveLocalDraft(); render(); schedulePreview();
      window.scrollTo({ top: root.getBoundingClientRect().top + window.scrollY - 80, behavior: 'smooth' });
    });
  }
  function openDetail(id) {
    state.openCampaign = state.openCampaign === id ? '' : id;
    state.detailFilter = 'all'; state.detailSearch = ''; state.doorResult = ''; state.doorCode = '';
    render();
    if (!state.openCampaign) return;
    delete campaignPeople[id];
    loadCampaignPeople(id).then(function (rows) { state.detail = { id: id, rows: rows }; lastIndex = null; render(); }, function (e) { state.detail = { id: id, rows: [] }; state.flash = '<span class="em-bad">' + esc(e.message) + '</span>'; render(); });
  }
  function refreshDetail() {
    var id = state.openCampaign; if (!id) return Promise.resolve();
    delete campaignPeople[id];
    return Promise.all([loadCampaignPeople(id), supabaseClient.rpc('email_campaign_stats')]).then(function (res) {
      state.detail = { id: id, rows: res[0] }; if (res[1] && res[1].data) state.stats = res[1].data; render();
    });
  }
  function exportCsv(camp, rows) {
    var head = ['Name', 'Email', 'Status', 'Sent', 'Delivered', 'Opened', 'Clicked', 'Error'];
    if (camp.kind === 'ticket') head.push('Ticket code', 'Checked in');
    var lines = [head.join(',')].concat(rows.map(function (r) {
      var v = [r.name, r.email, r.status, r.sent_at, r.delivered_at, r.opened_at, r.clicked_at, r.error];
      if (camp.kind === 'ticket') v.push(r.ticket_code, r.checked_in_at);
      return v.map(csvCell).join(',');
    }));
    download('lacms-email-' + String(camp.subject || 'email').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40) + '.csv', '\ufeff' + lines.join('\n'));
  }
  function parseAddresses(text) {
    var out = [], seen = {};
    String(text || '').split(/[\n,;]+/).forEach(function (part) {
      var t = part.trim(); if (!t) return;
      var m = /^(.*?)<([^>]+)>$/.exec(t), name = '', email = t;
      if (m) { name = m[1].trim().replace(/^"|"$/g, ''); email = m[2].trim(); }
      if (!validEmail(email) || seen[lc(email)]) return;
      seen[lc(email)] = true; out.push({ email: email, name: name });
    });
    return out;
  }
  function checkIn(token, undo) {
    return supabaseClient.rpc('email_ticket_check_in', { p_token: token, p_undo: !!undo }).then(function (r) {
      if (r.error) throw new Error(r.error.message);
      var d = r.data || {};
      state.doorResult = undo ? 'Undone: ' + esc(d.name || '') + ' is no longer checked in.'
        : d.already ? '<span class="em-bad">Already used</span>: ' + esc(d.name || '') + ' (' + esc(d.code || '') + ') checked in at ' + esc(new Date(d.was).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', timeZone: TZ })) + '.'
        : '<span class="em-ok">✓ Welcome, ' + esc(d.name || '') + '</span> (' + esc(d.code || '') + ')';
      return refreshDetail();
    }).catch(function (e) { state.doorResult = '<span class="em-bad">' + esc(e.message) + '</span>'; render(); });
  }

  // ---------------------------------------------------------------------
  // Formatting toolbar
  // ---------------------------------------------------------------------
  function applyFormat(kind) {
    var ta = document.getElementById('em-body'); if (!ta) return;
    var v = ta.value, s = ta.selectionStart, e = ta.selectionEnd, sel = v.slice(s, e);
    var lineStart = v.lastIndexOf('\n', s - 1) + 1;
    var ins, cs, ce;
    function wrap(a, b, ph) { var t = sel || ph; ins = a + t + b; cs = s + a.length; ce = cs + t.length; v = v.slice(0, s) + ins + v.slice(e); }
    function prefixLines(pre) {
      var block = v.slice(lineStart, e) || '';
      var lines = (block || 'Item').split('\n').map(function (l, i) { return (typeof pre === 'function' ? pre(i) : pre) + l.replace(/^(#{1,2}\s|[-*]\s|\d+\.\s|>\s?)/, ''); });
      ins = lines.join('\n'); v = v.slice(0, lineStart) + ins + v.slice(Math.max(e, lineStart + block.length)); cs = lineStart; ce = lineStart + ins.length;
    }
    function block(text, selFrom, selLen) {
      var before = s > 0 && v[s - 1] !== '\n' ? '\n\n' : (s > 1 && v[s - 2] !== '\n' ? '\n' : '');
      ins = before + text + '\n'; v = v.slice(0, s) + ins + v.slice(e); cs = s + before.length + selFrom; ce = cs + selLen;
    }
    switch (kind) {
      case 'bold': wrap('**', '**', 'bold words'); break;
      case 'italic': wrap('*', '*', 'italic words'); break;
      case 'h1': prefixLines('# '); break;
      case 'h2': prefixLines('## '); break;
      case 'list': prefixLines('- '); break;
      case 'olist': prefixLines(function (i) { return (i + 1) + '. '; }); break;
      case 'note': prefixLines('> '); break;
      case 'link': if (/^https?:\/\//.test(sel)) { ins = '[link words](' + sel + ')'; v = v.slice(0, s) + ins + v.slice(e); cs = s + 1; ce = s + 11; } else wrap('[', '](https://)', 'link words'); break;
      case 'button': block('[button: ' + (sel || 'Book your place') + '](https://)', 9, (sel || 'Book your place').length); break;
      case 'hr': block('---', 3, 0); break;
    }
    ta.value = v; state.c.body = v;
    ta.focus(); try { ta.setSelectionRange(cs, ce); } catch (x) { /* ignore */ }
    softUpdate();
  }

  var lastTemplateBody = '';
  function applyTemplate(v) {
    var c = state.c;
    c.template = v;
    var t = null;
    if (v.indexOf('b:') === 0) t = TEMPLATES.filter(function (x) { return x.id === v.slice(2); })[0];
    else if (v.indexOf('s:') === 0) { var s = (state.saved || []).filter(function (x) { return x.id === v.slice(2); })[0]; if (s) t = { subject: s.subject, preheader: s.preheader || '', body: s.message, details: s.details || {} }; }
    if (!t) return;
    if (c.body.trim().length > 40 && c.body.trim() !== String(lastTemplateBody || '').trim() && !window.confirm('Replace what you have written with this template?')) { c.template = ''; return; }
    lastTemplateBody = t.body || '';
    c.subject = t.subject || ''; c.preheader = t.preheader || ''; c.body = t.body || '';
    if (t.details) Object.keys(t.details).forEach(function (k) { if (['starts_at', 'ends_at', 'calendar_uid', 'cancelled'].indexOf(k) === -1 && !c.details[k]) c.details[k] = t.details[k]; });
    saveLocalDraft();
  }

  // ---------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------
  function busy(btn, text) { if (btn) { btn.disabled = true; btn.setAttribute('data-label', btn.textContent); btn.textContent = text || 'Working…'; } }

  root.addEventListener('click', function (e) {
    var el, t = e.target;
    if ((el = t.closest('[data-em-tab]'))) { state.tab = el.getAttribute('data-em-tab'); state.flash = ''; if (state.tab === 'compose' && state.progress && state.progress.done) state.progress = null; render(); if (state.tab === 'compose') schedulePreview(); return; }
    if (t.closest('[data-em-flash-close]')) { state.flash = ''; render(); return; }
    // The steps
    if ((el = t.closest('[data-em-step]'))) { if (!el.disabled) goStep(el.getAttribute('data-em-step')); return; }
    if (t.closest('[data-em-next]')) {
      var st = stepList(), si = st.indexOf(curStep());
      if (!stepBlockers(curStep()).length && st[si + 1]) goStep(st[si + 1]);
      return;
    }
    if ((el = t.closest('[data-em-pick-template]'))) {
      var pv = el.getAttribute('data-em-pick-template');
      applyTemplate(pv);
      if (state.c.template !== pv) { render(); return; }   // they chose to keep what they had written
      suggestAudience(pv);
      goStep('audience'); return;
    }
    if ((el = t.closest('[data-em-audtab]'))) { state.audTab = el.getAttribute('data-em-audtab'); state.search = ''; render(); if (state.audTab === 'people') { var sf = document.getElementById('em-search'); if (sf) sf.focus(); } return; }
    if (t.closest('[data-em-list-toggle]')) { e.preventDefault(); state.listOpen = !state.listOpen; render(); return; }
    if ((el = t.closest('[data-em-kind]'))) {
      var k = el.getAttribute('data-em-kind'); if (k === state.c.kind) return;
      var keepBody = state.c.body.trim() && !/^b:/.test(state.c.template);
      state.c.kind = k;
      if (!keepBody) { var first = TEMPLATES.filter(function (x) { return x.kind === k; })[0]; if (first && k !== 'message') applyTemplate('b:' + first.id); else if (k === 'message' && /^b:[tm]-/.test(state.c.template)) { state.c.template = ''; state.c.subject = ''; state.c.preheader = ''; state.c.body = ''; } }
      saveLocalDraft(); render(); schedulePreview(); return;
    }
    if ((el = t.closest('[data-em-group]'))) {
      var gid = el.getAttribute('data-em-group'), i = state.c.groups.indexOf(gid);
      if (i === -1) state.c.groups.push(gid); else state.c.groups.splice(i, 1);
      state.c.excluded = {}; state.suggestNote = ''; saveLocalDraft(); render(); schedulePreview(); return;
    }
    if ((el = t.closest('[data-em-fcourse]'))) { var cs = el.getAttribute('data-em-fcourse'), fc = state.c.filters.courses; if (fc[cs]) delete fc[cs]; else fc[cs] = true; saveLocalDraft(); render(); schedulePreview(); return; }
    if ((el = t.closest('[data-em-cyear]'))) { var cyv = el.getAttribute('data-em-cyear'), cyo = state.c.courseYears; if (cyo[cyv]) delete cyo[cyv]; else cyo[cyv] = true; state.c.excluded = {}; saveLocalDraft(); render(); schedulePreview(); return; }
    if ((el = t.closest('[data-em-fyear]'))) { var ys = el.getAttribute('data-em-fyear'), fy = state.c.filters.years; if (fy[ys]) delete fy[ys]; else fy[ys] = true; saveLocalDraft(); render(); schedulePreview(); return; }
    if ((el = t.closest('[data-em-frole]'))) { state.c.filters.role = el.getAttribute('data-em-frole'); saveLocalDraft(); render(); schedulePreview(); return; }
    if (t.closest('[data-em-fclear]')) { state.c.filters = { courses: {}, years: {}, role: 'any' }; saveLocalDraft(); render(); schedulePreview(); return; }
    if (t.closest('[data-em-clear-from]')) { state.c.fromCampaign = null; saveLocalDraft(); render(); return; }
    if ((el = t.closest('[data-em-add]'))) { state.c.manual[el.getAttribute('data-em-add')] = true; state.search = ''; saveLocalDraft(); render(); var si = document.getElementById('em-search'); if (si) si.focus(); return; }
    if (t.closest('[data-em-add-address]')) { state.c.extras = state.c.extras.concat(parseAddresses(state.search)); state.search = ''; saveLocalDraft(); render(); return; }
    if ((el = t.closest('[data-em-unadd]'))) {
      e.preventDefault();
      var uk = el.getAttribute('data-em-unadd');
      delete state.c.manual[uk]; state.c.extras = state.c.extras.filter(function (x) { return lc(x.email) !== uk; });
      saveLocalDraft(); render(); return;
    }
    if (t.closest('[data-em-paste-toggle]')) { state.pasteOpen = !state.pasteOpen; render(); var pa = document.getElementById('em-paste'); if (pa) pa.focus(); return; }
    if (t.closest('[data-em-paste-add]')) {
      var found = parseAddresses(state.paste), have = {};
      state.c.extras.forEach(function (x) { have[lc(x.email)] = true; });
      var added = 0;
      found.forEach(function (x) {
        var key = lc(x.email);
        if (state.people[key]) { state.c.manual[key] = true; added++; }
        else if (!have[key]) { state.c.extras.push(x); added++; }
      });
      state.paste = ''; state.pasteOpen = false;
      state.flash = added ? plural(added, 'address', 'addresses') + ' added.' : 'No valid email addresses found.';
      saveLocalDraft(); render(); schedulePreview(); return;
    }
    if ((el = t.closest('[data-em-all]'))) {
      var on = el.getAttribute('data-em-all') === '1';
      candidates().forEach(function (p) { if (on) delete state.c.excluded[p.key]; else state.c.excluded[p.key] = true; });
      saveLocalDraft(); render(); return;
    }
    if (t.closest('[data-em-second-ticket]')) { state.c.allowSecondTicket = !state.c.allowSecondTicket; render(); return; }
    if (t.closest('[data-em-export-list]')) {
      download('lacms-recipients.csv', '\ufeff' + ['Name,Email,Details,Included'].concat(candidates().map(function (p) { return [p.name, p.email, describePerson(p), !state.c.excluded[p.key] && !leftOutWhy(p) ? 'yes' : 'no (' + (leftOutWhy(p) || 'unticked') + ')'].map(csvCell).join(','); })).join('\n'));
      return;
    }
    if ((el = t.closest('[data-em-insert]'))) {
      var ta = document.getElementById('em-body'); if (!ta) return;
      var tok = el.getAttribute('data-em-insert'), s0 = ta.selectionStart, e0 = ta.selectionEnd;
      if (tok === '{details}') tok = (s0 > 0 && ta.value[s0 - 1] !== '\n' ? '\n\n' : '') + '{details}\n';
      ta.value = ta.value.slice(0, s0) + tok + ta.value.slice(e0); state.c.body = ta.value;
      ta.focus(); ta.setSelectionRange(s0 + tok.length, s0 + tok.length); softUpdate(); return;
    }
    if ((el = t.closest('[data-em-fmt]'))) { applyFormat(el.getAttribute('data-em-fmt')); return; }
    if ((el = t.closest('[data-em-pmode]'))) { state.previewMode = el.getAttribute('data-em-pmode'); render(); return; }
    if (t.closest('[data-em-test]')) { sendTest(); return; }
    if (t.closest('[data-em-save-template]')) { var row = document.getElementById('em-save-row'); if (row) { row.hidden = false; var inp = document.getElementById('em-save-name'); if (inp) inp.focus(); } return; }
    if (t.closest('[data-em-save-confirm]')) {
      var nameEl = document.getElementById('em-save-name'), nm = nameEl ? nameEl.value.trim() : '';
      if (!nm || !state.c.subject.trim() || !state.c.body.trim()) { state.flash = 'Give the template a name, and write a subject and message first.'; render(); return; }
      var det = buildDetails(); delete det.starts_at; delete det.ends_at; delete det.calendar_uid; delete det.cancelled;
      supabaseClient.from('account_email_templates').insert({ name: nm, subject: state.c.subject.trim(), message: state.c.body.trim(), kind: state.c.kind, preheader: state.c.preheader.trim() || null, details: det }).select().single().then(function (r) {
        if (r.error) { state.flash = '<span class="em-bad">Couldn\'t save it: ' + esc(r.error.message) + '</span>'; render(); return; }
        state.saved = (state.saved || []).concat([r.data]); state.c.template = 's:' + r.data.id; state.flash = 'Template "' + esc(nm) + '" saved for the whole committee.'; render();
      });
      return;
    }
    if (t.closest('[data-em-del-template]')) {
      var tid = state.c.template.slice(2), tt = (state.saved || []).filter(function (x) { return x.id === tid; })[0];
      if (!tt || !window.confirm('Delete the saved template "' + tt.name + '" for everyone?')) return;
      supabaseClient.from('account_email_templates').delete().eq('id', tid).then(function (r) {
        if (r.error) { state.flash = '<span class="em-bad">' + esc(r.error.message) + '</span>'; render(); return; }
        state.saved = state.saved.filter(function (x) { return x.id !== tid; }); state.c.template = ''; render();
      });
      return;
    }
    if ((el = t.closest('[data-em-when]'))) {
      state.c.when = el.getAttribute('data-em-when');
      if (state.c.when === 'later' && !state.c.sendAt) state.c.sendAt = quickTimes()[0][0];
      saveLocalDraft(); render(); return;
    }
    if ((el = t.closest('[data-em-quick]'))) { state.c.sendAt = el.getAttribute('data-em-quick'); saveLocalDraft(); render(); return; }
    if ((el = t.closest('[data-em-save-draft]'))) { busy(el, 'Saving…'); saveDraftNow(); return; }
    if (t.closest('[data-em-send]')) { var pr = problems(); if (pr.blockers.length) return; state.confirm = { kind: state.c.when === 'later' ? 'schedule' : 'send' }; render(); var yes = root.querySelector('[data-em-confirm-yes]'); if (yes && !yes.disabled) yes.focus(); return; }
    if (t.closest('[data-em-confirm-no]') || t.classList.contains('em-modal')) { state.confirm = null; render(); return; }
    if (t.closest('[data-em-confirm-yes]')) { doSend(); return; }
    if (t.closest('[data-em-new]')) { finishCompose(); state.progress = null; state.tab = 'compose'; render(); return; }
    if ((el = t.closest('[data-em-open-sent]'))) { var oid = el.getAttribute('data-em-open-sent'); state.progress = null; state.tab = 'sent'; state.openCampaign = ''; openDetail(oid); return; }
    if ((el = t.closest('[data-em-resume]'))) { var rid = el.getAttribute('data-em-resume'); state.progress = { campaignId: rid, total: statsOf(rid).total, sent: statsOf(rid).sent, failed: 0, skipped: 0, done: false, error: '' }; runSend(rid); return; }

    // Drafts & scheduled
    if ((el = t.closest('[data-em-edit]'))) {
      var ec = state.campaigns.filter(function (x) { return x.id === el.getAttribute('data-em-edit'); })[0];
      if (!ec) return;
      if (ec.status === 'scheduled') {
        // Opening a scheduled email takes it off the schedule until it is scheduled again.
        supabaseClient.from('email_campaigns').update({ status: 'draft' }).eq('id', ec.id).then(function () { ec.status = 'draft'; ec.audience = ec.audience || {}; loadIntoCompose(ec); state.c.when = 'later'; state.c.sendAt = ec.send_at; state.flash = 'This was scheduled for ' + esc(when(ec.send_at)) + '. It is paused while you edit; schedule it again when you\'re done.'; render(); });
      } else loadIntoCompose(ec);
      return;
    }
    if ((el = t.closest('[data-em-send-now]'))) {
      var sn = el.getAttribute('data-em-send-now');
      if (!window.confirm('Send it now instead of at the scheduled time?')) return;
      supabaseClient.from('email_campaigns').update({ status: 'draft', send_at: null }).eq('id', sn).then(function () { state.progress = { campaignId: sn, total: 0, sent: 0, failed: 0, skipped: 0, done: false, error: '' }; runSend(sn); });
      return;
    }
    if ((el = t.closest('[data-em-unschedule]'))) {
      supabaseClient.from('email_campaigns').update({ status: 'draft' }).eq('id', el.getAttribute('data-em-unschedule')).then(function (r) {
        state.flash = r.error ? '<span class="em-bad">' + esc(r.error.message) + '</span>' : 'Unscheduled. It is a draft again and won\'t be sent.';
        loadCampaigns().then(render);
      });
      return;
    }
    if ((el = t.closest('[data-em-delete]'))) {
      var dc = state.campaigns.filter(function (x) { return x.id === el.getAttribute('data-em-delete'); })[0];
      if (!dc || !window.confirm('Delete "' + (dc.subject || 'this draft') + '"? This can\'t be undone.')) return;
      supabaseClient.from('email_campaigns').delete().eq('id', dc.id).then(function (r) {
        if (r.error) { state.flash = '<span class="em-bad">' + esc(r.error.message) + '</span>'; render(); return; }
        if (state.c.id === dc.id) state.c.id = null;
        state.campaigns = state.campaigns.filter(function (x) { return x.id !== dc.id; }); updateTileCount(); render();
      });
      return;
    }

    // Sent
    if ((el = t.closest('[data-em-open]'))) { openDetail(el.getAttribute('data-em-open')); return; }
    if ((el = t.closest('[data-em-dfilter]'))) { state.detailFilter = el.getAttribute('data-em-dfilter'); render(); return; }
    if ((el = t.closest('[data-em-retry]'))) {
      var rc = el.getAttribute('data-em-retry');
      busy(el, 'Retrying…');
      supabaseClient.from('email_recipients').update({ status: 'queued', error: null, claimed_at: null }).eq('campaign_id', rc).eq('status', 'failed').then(function (r) {
        if (r.error) { state.flash = '<span class="em-bad">' + esc(r.error.message) + '</span>'; render(); return; }
        return invoke({ action: 'send', campaign_id: rc }).then(function () { return loadCampaigns(); }).then(refreshDetail, function (er) { state.flash = '<span class="em-bad">' + esc(er.message) + '</span>'; return refreshDetail(); });
      });
      return;
    }
    if ((el = t.closest('[data-em-again]'))) { followUp(state.campaigns.filter(function (x) { return x.id === el.getAttribute('data-em-again'); })[0], 'again'); return; }
    if ((el = t.closest('[data-em-mupdate]'))) { followUp(state.campaigns.filter(function (x) { return x.id === el.getAttribute('data-em-mupdate'); })[0], 'update'); return; }
    if ((el = t.closest('[data-em-mcancel]'))) { followUp(state.campaigns.filter(function (x) { return x.id === el.getAttribute('data-em-mcancel'); })[0], 'cancel'); return; }
    if ((el = t.closest('[data-em-duplicate]'))) {
      var dup = state.campaigns.filter(function (x) { return x.id === el.getAttribute('data-em-duplicate'); })[0];
      if (dup) { loadIntoCompose(dup, { copy: true }); delete state.c.details.calendar_uid; delete state.c.details.cancelled; state.flash = 'A copy of "' + esc(dup.subject) + '" with the same people. Change anything, then send.'; render(); }
      return;
    }
    if ((el = t.closest('[data-em-export]'))) {
      var xc = state.campaigns.filter(function (x) { return x.id === el.getAttribute('data-em-export'); })[0];
      if (xc && state.detail && state.detail.id === xc.id) exportCsv(xc, state.detail.rows);
      return;
    }
    if ((el = t.closest('[data-em-checkin]'))) { checkIn(el.getAttribute('data-em-checkin'), el.getAttribute('data-undo') === '1'); return; }
    if (t.closest('[data-em-door]')) { doorLookup(); return; }
    if ((el = t.closest('[data-em-add-people]'))) {
      var ac = el.getAttribute('data-em-add-people'), people = parseAddresses(state.addPeople);
      if (!people.length) { state.doorResult = '<span class="em-bad">No valid addresses.</span>'; render(); return; }
      busy(el, 'Sending…');
      var rows2 = people.map(function (x) { var p = state.people[lc(x.email)] || { email: x.email, name: x.name, kinds: {} }; return { campaign_id: ac, email: p.email, name: p.name || x.name || null, kind: personKind(p), merge: p.key ? mergeFor(p) : {} }; });
      supabaseClient.from('email_recipients').insert(rows2).then(function (r) {
        if (r.error) throw new Error(/duplicate|unique/i.test(r.error.message) ? 'Someone in that list already has this ticket.' : r.error.message);
        return invoke({ action: 'send', campaign_id: ac });
      }).then(function () { state.addPeople = ''; state.doorResult = plural(people.length, 'ticket') + ' sent.'; return loadCampaigns(); }).then(refreshDetail, function (er) { state.doorResult = '<span class="em-bad">' + esc(er.message) + '</span>'; render(); });
      return;
    }

    // Unsubscribes
    if ((el = t.closest('[data-em-sup-remove]'))) {
      var sr = el.getAttribute('data-em-sup-remove'), why = (state.suppressed[sr] || {}).reason;
      if (!window.confirm(why === 'bounced' || why === 'complained' ? 'This address ' + (why === 'bounced' ? 'bounced' : 'marked an email as spam') + '. Only allow emails again if you know it now works and they want them. Continue?' : 'Allow society updates to ' + sr + ' again? Only do this if they asked.')) return;
      supabaseClient.from('email_suppressions').delete().eq('email', sr).then(function (r) {
        if (r.error) { state.flash = '<span class="em-bad">' + esc(r.error.message) + '</span>'; render(); return; }
        delete state.suppressed[sr]; render();
      });
      return;
    }
    if (t.closest('[data-em-sup-add]')) {
      var sa = lc(state.supAdd); if (!validEmail(sa)) { state.flash = 'That doesn\'t look like an email address.'; render(); return; }
      supabaseClient.from('email_suppressions').insert({ email: sa, reason: 'manual', note: 'Added from the dashboard' }).then(function (r) {
        if (r.error && !/duplicate/i.test(r.error.message)) { state.flash = '<span class="em-bad">' + esc(r.error.message) + '</span>'; render(); return; }
        if (!state.suppressed[sa]) state.suppressed[sa] = { reason: 'manual', at: new Date().toISOString() };
        state.supAdd = ''; render();
      });
      return;
    }
  });

  function doorLookup() {
    var code = state.doorCode.trim(); if (!code) return;
    supabaseClient.rpc('email_ticket_find', { p_code: code }).then(function (r) {
      if (r.error) throw new Error(r.error.message);
      if (!r.data) { state.doorResult = '<span class="em-bad">No ticket with the code ' + esc(code.toUpperCase()) + '.</span> Check the letters (there is no O, I or L in codes).'; render(); return; }
      state.doorCode = '';
      return checkIn(r.data.token, false);
    }).catch(function (e) { state.doorResult = '<span class="em-bad">' + esc(e.message) + '</span>'; render(); });
  }

  root.addEventListener('change', function (e) {
    var t = e.target, el;
    if ((el = t.closest('[data-em-refine]'))) { state.c.refine[el.getAttribute('data-em-refine')] = el.value; state.c.excluded = {}; saveLocalDraft(); render(); schedulePreview(); return; }
    if (t.matches('[data-em-essential]')) { state.c.essential = t.checked; saveLocalDraft(); render(); schedulePreview(); return; }
    if (t.matches('[data-em-calendar]')) { state.c.details.calendar = t.checked; saveLocalDraft(); schedulePreview(); return; }
    if (t.matches('[data-em-allday]')) { state.c.dateParts.allDay = t.checked; saveLocalDraft(); render(); schedulePreview(); return; }
    if (t.matches('[data-em-confirm-big]')) { var y = root.querySelector('[data-em-confirm-yes]'); if (y) y.disabled = !t.checked; return; }
    if ((el = t.closest('[data-em-tick]'))) {
      var k = el.getAttribute('data-em-tick');
      if (el.checked) delete state.c.excluded[k]; else state.c.excluded[k] = true;
      saveLocalDraft(); render(); return;
    }
    if (t.id === 'em-template') { applyTemplate(t.value); render(); schedulePreview(); return; }
    if (t.id === 'em-from') { state.c.fromName = t.value; saveLocalDraft(); render(); schedulePreview(); return; }
    if (t.id === 'em-preview-as') { state.previewAs = t.value; requestPreview(); return; }
    if (t.id === 'em-event-pick') {
      var ev = state.siteEvents.filter(function (x) { return x.slug === t.value; })[0];
      state.c.details.event_slug = t.value || undefined;
      if (ev) {
        state.c.details.title = ev.name;
        var parsed = Date.parse(ev.date_text);
        if (!isNaN(parsed) && !state.c.dateParts.date) { var dd = new Date(parsed); state.c.dateParts.date = dd.getFullYear() + '-' + String(dd.getMonth() + 1).padStart(2, '0') + '-' + String(dd.getDate()).padStart(2, '0'); }
      }
      saveLocalDraft(); render(); schedulePreview(); return;
    }
    if ((el = t.closest('[data-em-date]'))) { state.c.dateParts[el.getAttribute('data-em-date')] = el.value; saveLocalDraft(); render(); schedulePreview(); return; }
    if ((el = t.closest('[data-em-sendat]'))) {
      var sp = londonParts(state.c.sendAt), part = el.getAttribute('data-em-sendat');
      sp[part] = el.value;
      state.c.sendAt = sp.date ? londonIso(sp.date, sp.time || '09:00') : '';
      saveLocalDraft(); render(); return;
    }
    if (t.matches('[data-em-detail="admits"]')) { state.c.details.admits = parseInt(t.value, 10) || 1; saveLocalDraft(); schedulePreview(); return; }
  });

  root.addEventListener('input', function (e) {
    var t = e.target, el;
    if (t.id === 'em-search') { state.search = t.value; render(); return; }
    if (t.id === 'em-paste') { state.paste = t.value; return; }
    if (t.id === 'em-subject') { state.c.subject = t.value; softUpdate(); return; }
    if (t.id === 'em-preheader') { state.c.preheader = t.value; softUpdate(); return; }
    if (t.id === 'em-body') { state.c.body = t.value; softUpdate(); return; }
    if (t.id === 'em-test-to') { state.testTo = t.value; return; }
    if (t.id === 'em-dsearch') { state.detailSearch = t.value; render(); return; }
    if (t.id === 'em-door-code') { state.doorCode = t.value; return; }
    if (t.id === 'em-add-people') { state.addPeople = t.value; return; }
    if (t.id === 'em-sup-search') { state.supSearch = t.value; render(); return; }
    if (t.id === 'em-sup-add') { state.supAdd = t.value; return; }
    if ((el = t.closest('[data-em-detail]')) && el.tagName !== 'SELECT') {
      state.c.details[el.getAttribute('data-em-detail')] = el.value;
      if (el.getAttribute('data-em-detail') === 'meeting_url') {
        var lab = el.parentNode.querySelector('.em-plat'), plat = platformOf(el.value);
        if (lab) lab.textContent = plat;
      }
      softUpdate(); return;
    }
  });
  root.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.id === 'em-door-code') { e.preventDefault(); doorLookup(); }
    if (e.key === 'Escape' && state.confirm) { state.confirm = null; render(); }
    if ((e.metaKey || e.ctrlKey) && e.target.id === 'em-body' && (e.key === 'b' || e.key === 'i')) { e.preventDefault(); applyFormat(e.key === 'b' ? 'bold' : 'italic'); }
  });

  // ---------------------------------------------------------------------
  // Boot: load when the section is opened
  // ---------------------------------------------------------------------
  function visible() { return panel && panel.style.display !== 'none'; }
  function ensureLoaded() {
    if (state.loaded || state.loading) return;
    render();
    loadAll();
  }
  if (panel && window.MutationObserver) {
    new MutationObserver(function () { if (visible()) ensureLoaded(); }).observe(panel, { attributes: true, attributeFilter: ['style'] });
  }
  if (visible()) ensureLoaded();

  // Shortcut on the Sankofa applications page: "Email applicants" opens this section with that group chosen.
  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-email-sankofa]') : null;
    if (!btn) return;
    window.lacmsEmailCentre.open('sk_mentee_apps');
  });
  var emailCard = document.querySelector('[data-dash-section="email"]');
  if (emailCard && emailCard.style.display === 'none') {
    Array.prototype.forEach.call(document.querySelectorAll('[data-email-sankofa-wrap]'), function (el) { el.parentNode.removeChild(el); });
  }

  window.lacmsEmailCentre = {
    // Opens the Email section with a group already chosen (used by shortcuts elsewhere on the dashboard).
    open: function (groupId, opts) {
      function apply() {
        state.c = freshCompose('message');
        if (groupById(groupId)) state.c.groups = [groupId];
        if (opts && opts.event) state.c.refine.event = opts.event;
        if (opts && opts.template) applyTemplate('b:' + opts.template);
        state.c.step = 'audience'; state.c.reached = 'audience'; state.audTab = ''; state.suggestNote = '';
        state.tab = 'compose'; state.progress = null;
        render(); schedulePreview();
      }
      var card = document.querySelector('[data-dash-section="email"]');
      if (card) card.click();
      if (state.loaded) apply();
      else {
        var tries = 0;
        (function wait() { if (state.loaded) apply(); else if (tries++ < 100) setTimeout(wait, 150); })();
      }
    }
  };
})();
