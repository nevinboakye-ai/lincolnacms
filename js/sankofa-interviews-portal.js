// Sankofa Interview Mentorship: the applicant's private portal (sankofa-interviews-portal.html#<token>).
// Applicants have no LACMS account: the token in the address is their key, and every call sends it to a
// security-definer function in db/migrations/154-sankofa-interview-mentorship.sql.
(function () {
  'use strict';
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  var D = window.SI_DATA, U = window.SI_UTIL, esc = U.esc;
  var sb = window.supabaseClient || null;
  var token = decodeURIComponent((location.hash || '').replace(/^#/, ''));
  var st = null, tab = 'home', practice = null;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var TABS = [
    ['home', 'Home'], ['sessions', 'Sessions'], ['interviews', 'My interviews'], ['prepare', 'Prepare'],
    ['practise', 'Practise'], ['feedback', 'Feedback'], ['details', 'My details']
  ];
  var STATUS = {
    new: 'We\'ve got your registration', approved: 'Your place is confirmed', matched: 'Matched with a mentor', waitlist: 'On the waiting list',
    completed: 'Programme complete', declined: 'Not able to offer a place'
  };

  function $(s, r) { return (r || document).querySelector(s); }
  function call(fn, args) {
    return sb.rpc(fn, Object.assign({ p_token: token }, args || {})).then(function (r) { if (r.error) throw r.error; return r.data; });
  }
  function load() {
    return call('si_me').then(function (d) { st = d; render(); }).catch(function (e) { fail(U.errMsg(e)); });
  }
  function fail(msg) {
    $('[data-me-title]').textContent = 'We couldn\'t open your portal';
    $('[data-me-sub]').textContent = '';
    $('[data-me-body]').innerHTML = '<div class="si-empty"><h3>' + esc(msg) + '</h3><p>Links stop working when a new one is requested. You can get a fresh link by email.</p>' +
      '<a class="btn btn-primary" href="sankofa-interviews.html#lost-link">Email me a new link</a></div>';
  }

  // ------------------------------------------------------------------ shell
  function render() {
    var me = st.me;
    $('[data-me-title]').textContent = 'Hi ' + me.first_name;
    $('[data-me-sub]').textContent = STATUS[me.status] || '';
    var tabs = $('[data-me-tabs]');
    tabs.hidden = false;
    var unrated = pastUnrated().length;
    tabs.innerHTML = TABS.map(function (t) {
      var badge = t[0] === 'sessions' && unrated ? '<span class="si-tab-count">' + unrated + '</span>' : '';
      return '<button type="button" class="si-tab' + (tab === t[0] ? ' is-on' : '') + '" data-tab="' + t[0] + '"' + (tab === t[0] ? ' aria-current="page"' : '') + '>' + t[1] + badge + '</button>';
    }).join('');
    if (practice) { practice.stop(); practice = null; }
    var body = $('[data-me-body]');
    body.innerHTML = '<div class="si-panel">' + (PANELS[tab] || PANELS.home)() + '</div>';
    if (tab === 'practise') {
      practice = U.practice($('[data-practice]', body), { onDone: function (entry) {
        var log = (st.me.practice_log || []).slice(-79); log.push(entry); st.me.practice_log = log;
        call('si_me_update', { p: { practice_log: log } }).then(function () { U.toast('Saved to your practice log', 'ok'); renderLog(); }, function (e) { U.toast(U.errMsg(e), 'err'); });
      } });
      renderLog();
    }
    if (tab === 'details') { var h = $('[data-avail-host]'); if (h) h.appendChild(availEl = U.availGrid(me.availability)); }
    if (tab === 'home') animateCount();
  }
  var availEl = null;

  function pastUnrated() {
    var now = Date.now();
    return st.my_slots.filter(function (s) { return !s.rated && new Date(s.starts_at).getTime() + s.duration_min * 60000 < now && s.status !== 'cancelled'; })
      .concat(st.sessions.filter(function (s) { return s.booked && !s.rated && new Date(s.starts_at).getTime() + s.duration_min * 60000 < now; }));
  }
  function nextInterview() {
    var list = (st.me.med_schools || []).filter(function (s) { return s.interview_date && U.daysUntil(s.interview_date) >= 0; })
      .sort(function (a, b) { return a.interview_date < b.interview_date ? -1 : 1; });
    return list[0] || null;
  }
  function upcomingBooked() {
    var now = Date.now(), out = [];
    st.my_slots.forEach(function (s) { if (s.status === 'booked' && new Date(s.starts_at).getTime() + s.duration_min * 60000 > now) out.push({ t: s.starts_at, kind: 'one_to_one', title: '1 to 1 with ' + (s.mentor || 'your mentor'), s: s }); });
    st.sessions.forEach(function (s) { if (s.booked && new Date(s.starts_at).getTime() + s.duration_min * 60000 > now) out.push({ t: s.starts_at, kind: s.kind, title: s.title, s: s }); });
    return out.sort(function (a, b) { return a.t < b.t ? -1 : 1; });
  }
  function joinBtn(url, startsAt) {
    if (!url) return '<span class="si-small si-muted">Joining link coming soon</span>';
    var mins = (new Date(startsAt) - Date.now()) / 60000;
    return '<a class="btn btn-' + (mins < 20 ? 'primary btn-glow' : 'outline') + ' btn-sm" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Join</a>';
  }
  function checklistPct() {
    var total = 0, done = 0, cl = st.me.checklist || {};
    D.CHECKLIST.forEach(function (g) { g.items.forEach(function (i) { total++; if (cl[i.id]) done++; }); });
    return total ? Math.round(done / total * 100) : 0;
  }

  // ------------------------------------------------------------------ panels
  var PANELS = {
    home: function () {
      var me = st.me, ni = nextInterview(), days = ni ? U.daysUntil(ni.interview_date) : null;
      var order = ['new', 'approved', 'matched', 'completed'], idx = Math.max(order.indexOf(me.status), 0);
      var track = '<ol class="si-track">' + ['Registered', 'Place confirmed', 'Matched', 'Interview ready'].map(function (l, i) {
        return '<li class="' + (i < idx ? 'is-done' : i === idx ? 'is-on' : '') + '">' + l + '</li>';
      }).join('') + '</ol>';
      var C = 2 * Math.PI * 52, frac = days == null ? 0 : Math.max(0.04, Math.min(1, (60 - days) / 60));
      var hero = '<div class="si-card si-card--hero">' +
        (ni ? '<div class="si-count" data-frac="' + frac + '"><svg viewBox="0 0 120 120"><circle class="bg" cx="60" cy="60" r="52"/><circle class="fg" cx="60" cy="60" r="52" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + C.toFixed(1) + '"/></svg>' +
          '<div class="si-count-text"><b data-count="' + days + '">' + days + '</b><small>' + (days === 1 ? 'day' : 'days') + '</small></div></div>' :
          '<div class="si-avatar">' + esc(me.first_name.charAt(0)) + '</div>') +
        '<div><h3>' + (ni ? (days === 0 ? 'Your ' + esc(ni.school) + ' interview is today. You\'ve got this.' : 'Until your ' + esc(ni.school) + ' interview') : 'Add your interview dates as they arrive') + '</h3>' +
          '<p class="si-muted">' + (ni ? U.fmtDate(ni.interview_date + 'T12:00:00', { weekday: 'long', day: 'numeric', month: 'long' }) + (ni.format && ni.format !== 'unknown' ? ' &middot; ' + ni.format.toUpperCase() : '') : 'We prioritise 1 to 1 time for applicants whose interviews are soonest.') + '</p>' + track + '</div>' +
        '<div class="si-card-actions">' + (ni ? '<button type="button" class="btn btn-primary btn-sm" data-goto="practise">Practise now</button>' : '<button type="button" class="btn btn-primary btn-sm" data-goto="interviews">Add a date</button>') + '</div></div>';

      var up = upcomingBooked();
      var next = '<div class="si-card"><h3>Coming up</h3>' + (up.length ? '<div class="si-list">' + up.slice(0, 3).map(function (u) {
        var t = D.SESSION_TYPES[u.kind] || {};
        return '<div class="si-item si-hue--' + (t.hue || 'gold') + '"><span class="si-date-chip"><b>' + new Date(u.t).toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'Europe/London' }) + '</b><small>' + new Date(u.t).toLocaleDateString('en-GB', { month: 'short', timeZone: 'Europe/London' }) + '</small></span>' +
          '<div class="si-item-body"><p class="si-item-title">' + esc(u.title) + '</p><p class="si-item-meta">' + U.fmtDate(u.t) + ', ' + U.fmtTime(u.t) + '</p></div>' + joinBtn(u.s.join_url, u.t) + '</div>';
      }).join('') + '</div>' : '<p class="si-muted">Nothing booked yet.</p>') + '<div class="si-card-actions"><button type="button" class="btn btn-outline btn-sm" data-goto="sessions">Book a session</button></div></div>';

      var m = st.mentor;
      var mentor = '<div class="si-card"><h3>Your mentor</h3>' + (m ? '<div class="si-mentor-card"><div class="si-avatar">' + esc(m.name.charAt(0)) + '</div><div><b>' + esc(m.name) + '</b><p class="si-small si-muted">' + esc(m.course_year || 'LACMS medical student') + '</p></div></div>' +
          (m.bio ? '<p class="si-mt">' + esc(m.bio) + '</p>' : '') + (m.strengths && m.strengths.length ? '<div class="si-tags">' + m.strengths.map(function (s) { return '<span class="si-tag">' + esc(s) + '</span>'; }).join('') + '</div>' : '') +
          '<div class="si-card-actions"><button type="button" class="btn btn-outline btn-sm" data-goto="sessions">Book 1 to 1 time</button></div>' :
        '<p class="si-muted">' + (me.status === 'waitlist' ? 'You\'re on our waiting list for a mentor. You can still book group sessions.' : 'We\'re finding the right mentor for you. Applicants with the soonest interviews are matched first. Group sessions are open to you in the meantime.') + '</p>') + '</div>';

      var pct = checklistPct();
      var prep = '<div class="si-card"><h3>Your preparation</h3><p class="si-muted si-small">' + pct + '% of the checklist done &middot; ' + plural((st.me.practice_log || []).length, 'practice station') + ' &middot; ' + plural(st.feedback.length, 'piece', 'pieces') + ' of feedback</p>' +
        '<div class="si-progress"><span style="width:' + pct + '%"></span></div>' +
        '<div class="si-card-actions"><button type="button" class="btn btn-outline btn-sm" data-goto="prepare">Open checklist</button><button type="button" class="btn btn-outline btn-sm" data-goto="feedback">Read feedback</button></div></div>';
      var offers = (me.med_schools || []).filter(function (s) { return s.status === 'offer'; });
      var loop = offers.length ? '<div class="si-card si-card--hero si-hue--green"><div class="si-avatar">&#127881;</div><div><h3>Congratulations on your offer' + (offers.length > 1 ? 's' : '') + ' from ' + offers.map(function (o) { return esc(o.school); }).join(' and ') + '!</h3>' +
        '<p class="si-muted">This is where Sankofa comes full circle. Once you start medical school, you could be the one reaching back for next year\'s applicants. If you\'re heading to Lincoln, join LACMS and ask about a Sankofa Circle.</p></div>' +
        '<div class="si-card-actions"><a class="btn btn-outline btn-sm" href="sankofa.html">About Sankofa</a></div></div>' : '';
      return '<div class="si-cards">' + hero + loop + next + mentor + prep + '</div>';
    },

    sessions: function () {
      var html = '';
      var un = pastUnrated();
      if (un.length) html += '<div class="si-section-title"><h2>How did it go?</h2><span class="si-muted si-small">Your rating helps us improve. Mentors see averages only.</span></div><div class="si-list">' + un.map(function (s) {
        var isSlot = !!s.mentor || s.kind === undefined;
        return '<div class="si-item"><div class="si-item-body"><p class="si-item-title">' + esc(s.title || ('1 to 1 with ' + (s.mentor || 'your mentor'))) + '</p><p class="si-item-meta">' + U.fmtDate(s.starts_at) + '</p></div>' +
          '<div class="si-item-actions"><button type="button" class="btn btn-outline btn-sm" data-rate="' + s.id + '" data-rate-kind="' + (isSlot ? 'slot' : 'session') + '">Rate it</button></div></div>';
      }).join('') + '</div>';

      // 1 to 1
      html += '<div class="si-section-title"><h2>1 to 1 with your mentor</h2></div>';
      var mine = st.my_slots.filter(function (s) { return s.status === 'booked' && new Date(s.starts_at) > Date.now() - s.duration_min * 60000; });
      if (mine.length) html += '<div class="si-list">' + mine.map(function (s) {
        return '<div class="si-item is-booked si-hue--pink"><div class="si-item-body"><span class="si-state si-state--ok">Booked</span><p class="si-item-title">' + U.fmtDate(s.starts_at, { weekday: 'long' }) + ', ' + U.fmtTime(s.starts_at) + '</p>' +
          '<p class="si-item-meta">' + s.duration_min + ' min with ' + esc(s.mentor || 'your mentor') + (s.focus ? ' &middot; ' + esc(s.focus) : '') + '</p></div>' +
          '<div class="si-item-actions">' + joinBtn(s.join_url, s.starts_at) + '<button type="button" class="si-link-btn" data-cancel-slot="' + s.id + '">Cancel</button></div></div>';
      }).join('') + '</div>';
      if (!st.mentor) html += '<p class="si-muted">Once you\'re matched with a mentor, the times they offer will appear here.</p>';
      else if (!st.open_slots.length) html += '<p class="si-muted">' + esc(st.mentor.name) + ' hasn\'t got any free times listed right now. New times appear here as they add them.</p>';
      else html += '<p class="si-muted si-small">Pick a time ' + esc(st.mentor.name) + ' has offered. You can hold two upcoming 1 to 1s at once.</p><div class="si-slots">' + st.open_slots.map(function (s) {
        return '<button type="button" class="si-slot" data-book-slot="' + s.id + '"><b>' + U.fmtDate(s.starts_at) + ', ' + U.fmtTime(s.starts_at) + '</b><small>' + s.duration_min + ' min' + (s.focus ? ' &middot; ' + esc(s.focus) : '') + '</small></button>';
      }).join('') + '</div>';

      // Group
      html += '<div class="si-section-title"><h2>Group sessions</h2><span class="si-muted si-small">All times are UK time.</span></div>';
      var future = st.sessions.filter(function (s) { return new Date(s.starts_at) > Date.now() - s.duration_min * 60000; });
      var canBook = st.me.status === 'approved' || st.me.status === 'matched';
      if (!canBook) html += '<div class="si-callout si-hue--blue"><strong>Almost there</strong><p>You can book group sessions once the team has confirmed your place. We\'ll email you.</p></div>';
      html += future.length ? '<div class="si-list">' + future.map(function (s) {
        var t = D.SESSION_TYPES[s.kind] || {}, full = s.spaces <= 0 && !s.booked;
        var aud = s.audience === 'interview_soon' ? 'For applicants interviewing within 4 weeks' : s.audience === 'matched' ? 'For matched applicants' : '';
        return '<div class="si-item si-hue--' + (t.hue || 'gold') + (s.booked ? ' is-booked' : '') + '"><span class="si-date-chip"><b>' + new Date(s.starts_at).toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'Europe/London' }) + '</b><small>' + new Date(s.starts_at).toLocaleDateString('en-GB', { month: 'short', timeZone: 'Europe/London' }) + '</small></span>' +
          '<div class="si-item-body"><span class="si-tag">' + esc(t.short || s.kind) + '</span>' + (s.booked ? ' <span class="si-state si-state--ok">You\'re going</span>' : '') +
          '<p class="si-item-title">' + esc(s.title) + '</p><p class="si-item-meta">' + U.fmtDate(s.starts_at, { weekday: 'long' }) + ', ' + U.fmtTime(s.starts_at) + ' &middot; ' + s.duration_min + ' min &middot; ' + (s.spaces > 0 ? s.spaces + ' place' + (s.spaces === 1 ? '' : 's') + ' left' : 'Full') + (aud ? ' &middot; ' + aud : '') + '</p>' +
          (s.description ? '<p class="si-small si-muted">' + esc(s.description) + '</p>' : '') + '</div>' +
          '<div class="si-item-actions">' + (s.booked ? joinBtn(s.join_url, s.starts_at) + '<button type="button" class="si-link-btn" data-session="' + s.id + '" data-on="0">Can\'t make it</button>' :
            (canBook && !full ? '<button type="button" class="btn btn-primary btn-sm" data-session="' + s.id + '" data-on="1">Book my place</button>' : '')) + '</div></div>';
      }).join('') + '</div>' : '<p class="si-muted">No group sessions are listed yet. New ones are added every week.</p>';
      return html;
    },

    interviews: function () {
      var schools = st.me.med_schools || [];
      var html = '<div class="si-section-title"><h2>My medical schools</h2><span class="si-muted si-small">Keep this up to date: it decides how soon we prioritise you, and your mentor uses it to plan.</span></div>' +
        '<datalist id="si-schools">' + D.SCHOOLS.map(function (s) { return '<option value="' + esc(s) + '">'; }).join('') + '</datalist>' +
        '<form data-schools-form><div class="si-rows" data-rows>' + schools.map(rowHtml).join('') + '</div>' +
        '<div class="si-card-actions"><button type="button" class="si-link-btn" data-add-school>+ Add a school</button></div>' +
        '<div class="si-card-actions"><button type="submit" class="btn btn-primary">Save my interviews</button></div></form>';
      var facts = schools.filter(function (s) { return D.SCHOOL_FACTS[s.school]; });
      if (facts.length) html += '<div class="si-section-title"><h2>What we know about your schools</h2><span class="si-muted si-small">From each school\'s own page, checked ' + D.CHECKED + '.</span></div><div class="si-cards">' + facts.map(function (s) {
        var f = D.SCHOOL_FACTS[s.school];
        return '<div class="si-card"><h3>' + esc(s.school) + '</h3><p><b>' + esc(f.format) + '</b></p><ul class="si-ticks">' + f.points.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul><a class="si-source" href="' + esc(f.source) + '" target="_blank" rel="noopener">Source</a></div>';
      }).join('') + '</div>';
      html += '<div class="si-section-title"><h2>Key dates</h2></div><ol class="si-dates">' + D.KEY_DATES.filter(function (k) { return U.daysUntil(k.date) >= 0; }).map(function (k) {
        return '<li><span class="si-date-chip"><b>' + new Date(k.date + 'T12:00:00').getDate() + '</b><small>' + new Date(k.date + 'T12:00:00').toLocaleDateString('en-GB', { month: 'short' }) + '</small></span><div><p>' + esc(k.label) + '</p><a class="si-source" href="' + esc(k.source) + '" target="_blank" rel="noopener">Source</a></div></li>';
      }).join('') + '</ol>';
      return html;
    },

    prepare: function () {
      var cl = st.me.checklist || {}, pct = checklistPct();
      var html = '<div class="si-section-title"><h2>Prep checklist</h2><span class="si-muted si-small" data-cl-pct>' + pct + '% done</span></div><div class="si-progress"><span data-cl-bar style="width:' + pct + '%"></span></div>';
      html += '<div class="si-cards">' + D.CHECKLIST.map(function (g) {
        return '<div class="si-card si-cl-group"><h3>' + esc(g.group) + '</h3>' + g.items.map(function (i) {
          return '<label class="si-cl-item"><input type="checkbox" data-cl="' + i.id + '"' + (cl[i.id] ? ' checked' : '') + '><span class="si-cl-box"><svg viewBox="0 0 16 16"><path d="M3 8.5l3 3 7-7"/></svg></span>' +
            '<span class="si-cl-text"><span>' + esc(i.text) + '</span>' + (i.tip ? '<small>' + esc(i.tip) + '</small>' : '') + '</span></label>';
        }).join('') + '</div>';
      }).join('') + '</div>';
      html += '<div class="si-section-title"><h2>Topics worth knowing</h2><span class="si-muted si-small">Checked ' + D.CHECKED + '. Things move: read the latest before your interview.</span></div><div class="si-topics">' + D.HOT_TOPICS.map(function (h) {
        return '<details class="si-topic"><summary>' + esc(h.title) + '</summary><p>' + esc(h.text) + '</p><a class="si-source" href="' + esc(h.source) + '" target="_blank" rel="noopener">Read the source</a></details>';
      }).join('') + '</div>';
      html += '<div class="si-section-title"><h2>Trusted reading</h2></div><div class="si-list">' + D.RESOURCES.map(function (r) {
        return '<a class="si-item" href="' + esc(r.url) + '" target="_blank" rel="noopener" style="text-decoration:none;color:inherit"><div class="si-item-body"><p class="si-item-title">' + esc(r.title) + '</p><p class="si-item-meta">' + esc(r.by) + '</p></div><span aria-hidden="true">&#8599;</span></a>';
      }).join('') + '</div>';
      return html;
    },

    practise: function () {
      return '<div class="si-section-title"><h2>Practice stations</h2><span class="si-muted si-small">Answer out loud. Your ratings and notes are saved to your log.</span></div><div data-practice></div>' +
        '<div class="si-section-title"><h2>My practice log</h2></div><div data-log></div>';
    },

    feedback: function () {
      if (!st.feedback.length) return '<div class="si-empty"><h3>No feedback yet</h3><p>After a mock MMI or a 1 to 1, your mentors\' written feedback appears here, so you can see your progress over time.</p></div>';
      var avg = {};
      D.DOMAINS.forEach(function (d) {
        var v = st.feedback.map(function (f) { return f.scores && f.scores[d.id]; }).filter(Boolean);
        avg[d.id] = v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null;
      });
      var html = '<div class="si-stats">' + D.DOMAINS.map(function (d) {
        return '<div class="si-stat si-hue--gold"><b>' + (avg[d.id] == null ? '-' : avg[d.id].toFixed(1)) + '</b><span>' + d.label + ' (out of 5)</span></div>';
      }).join('') + '</div>';
      return html + '<div class="si-list">' + st.feedback.map(fbHtml).join('') + '</div>';
    },

    details: function () {
      var m = st.me;
      function f(name, label, opts) {
        opts = opts || {};
        var v = m[name] == null ? '' : m[name];
        return '<div class="field"><label for="d-' + name + '">' + label + '</label>' + (opts.ta ? '<textarea id="d-' + name + '" name="' + name + '" maxlength="' + (opts.max || 1000) + '" rows="3">' + esc(v) + '</textarea>' :
          '<input id="d-' + name + '" name="' + name + '" type="' + (opts.type || 'text') + '" maxlength="' + (opts.max || 120) + '" value="' + esc(v) + '">') + '</div>';
      }
      return '<form data-details-form class="si-card"><h3>About you</h3><div class="si-grid2">' + f('first_name', 'First name', { max: 60 }) + f('last_name', 'Last name', { max: 60 }) + f('phone', 'Mobile', { type: 'tel', max: 30 }) + f('pronouns', 'Pronouns', { max: 30 }) +
        f('school_or_uni', 'School, college or university') + f('town', 'Town or city', { max: 80 }) + '</div>' +
        '<p class="si-small si-muted">Email: ' + esc(m.email) + ' &middot; Date of birth: ' + esc(m.date_of_birth) + (m.guardian_name ? ' &middot; Parent or guardian: ' + esc(m.guardian_name) : '') + '. To change these, email acms@lincolnsu.com.</p>' +
        '<h3 class="si-mt">What would help</h3><div class="si-chips" data-help>' + D.HELP_TAGS.map(function (t) { var on = (m.help_wanted || []).indexOf(t.id) > -1; return '<button type="button" class="si-chip' + (on ? ' is-on' : '') + '" aria-pressed="' + on + '" data-v="' + t.id + '">' + esc(t.label) + '</button>'; }).join('') + '</div>' +
        f('worries', 'Anything you\'re worried about', { ta: true }) + f('access_needs', 'Access needs or adjustments', { ta: true, max: 600 }) +
        f('experience', 'Experience (work, volunteering, caring)', { ta: true, max: 1500 }) + f('statement_themes', 'Personal statement themes', { ta: true, max: 1500 }) +
        '<h3 class="si-mt">When you\'re free</h3><div data-avail-host></div>' + f('availability_note', 'Anything else about timing', { max: 300 }) +
        '<label class="si-check"><input type="checkbox" name="updates_consent"' + (m.updates_consent ? ' checked' : '') + '><span>Email me about future LACMS events for aspiring medics.</span></label>' +
        '<div class="si-card-actions"><button type="submit" class="btn btn-primary">Save changes</button></div></form>' +

        '<div class="si-cards si-mt">' +
        '<div class="si-card"><h3>Raise a concern</h3><p class="si-muted">If anything in a session made you uncomfortable, or you\'re worried about anything at all, tell us. Only the programme coordinators see this.' + (st.safeguarding_contact ? ' You can also contact ' + esc(st.safeguarding_contact) + '.' : '') + '</p>' +
          '<button type="button" class="btn btn-outline btn-sm" data-concern>Raise a concern</button>' +
          '<p class="si-small si-muted si-mt">If someone is in immediate danger, call 999. If you need to talk to someone now, Childline (0800 1111, for under 19s) and Samaritans (116 123) are free and open 24 hours.</p></div>' +
        '<div class="si-card"><h3>Your data</h3><p class="si-muted">Download everything we hold about you, leave the programme, or delete your data completely.</p>' +
          '<div class="si-card-actions"><button type="button" class="btn btn-outline btn-sm" data-export>Download my data</button><button type="button" class="btn btn-outline btn-sm" data-withdraw="0">Leave the programme</button><button type="button" class="btn btn-outline btn-sm" data-withdraw="1">Delete everything</button></div></div>' +
        '</div>';
    }
  };

  function rowHtml(s, i) {
    return '<div class="si-school-row"><input aria-label="Medical school" list="si-schools" placeholder="Medical school" maxlength="80" data-k="school" data-i="' + i + '" value="' + esc(s.school) + '">' +
      '<select aria-label="Status" data-k="status" data-i="' + i + '">' + [['applied', 'Waiting to hear'], ['invited', 'Invited to interview'], ['interviewed', 'Interviewed'], ['offer', 'Offer!'], ['waitlist', 'Waiting list'], ['rejected', 'Unsuccessful'], ['withdrawn', 'Withdrawn']].map(function (o) { return '<option value="' + o[0] + '"' + (s.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      '<input aria-label="Interview date" type="date" data-k="interview_date" data-i="' + i + '" value="' + esc(s.interview_date || '') + '">' +
      '<select aria-label="Format" data-k="format" data-i="' + i + '">' + [['unknown', 'Format not known'], ['mmi', 'MMI'], ['panel', 'Panel'], ['mixed', 'Mixed'], ['group', 'Group task']].map(function (o) { return '<option value="' + o[0] + '"' + (s.format === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      '<button type="button" class="si-icon-btn" data-remove-school="' + i + '" aria-label="Remove">&times;</button></div>';
  }

  function fbHtml(f) {
    var scores = D.DOMAINS.filter(function (d) { return f.scores && f.scores[d.id]; }).map(function (d) {
      var n = f.scores[d.id], dots = '';
      for (var i = 1; i <= 5; i++) dots += '<i class="' + (i <= n ? 'on' : '') + '"></i>';
      return '<span class="si-fb-score">' + d.label + ' <span class="si-fb-dots" aria-label="' + n + ' out of 5">' + dots + '</span></span>';
    }).join('');
    return '<article class="si-fb"><div class="si-fb-head"><div><b>' + esc(f.station || 'Session feedback') + '</b><div class="si-small si-muted">From ' + esc(f.mentor || 'a mentor') + ' &middot; ' + U.fmtDate(f.created_at, { year: 'numeric' }) + '</div></div></div>' +
      (scores ? '<div class="si-fb-scores">' + scores + '</div>' : '') +
      '<div class="si-fb-cols">' + (f.went_well ? '<div class="good"><strong>Went well</strong><p>' + esc(f.went_well) + '</p></div>' : '') + (f.work_on ? '<div class="next"><strong>Work on</strong><p>' + esc(f.work_on) + '</p></div>' : '') + '</div></article>';
  }

  function renderLog() {
    var host = $('[data-log]'); if (!host) return;
    var log = (st.me.practice_log || []).slice().reverse();
    if (!log.length) { host.innerHTML = '<p class="si-muted">Stations you finish will be listed here with your confidence rating and notes.</p>'; return; }
    host.innerHTML = '<div class="si-list">' + log.slice(0, 30).map(function (l) {
      return '<div class="si-item"><div class="si-item-body"><span class="si-tag">' + esc(l.cat) + '</span><p class="si-item-title">' + esc(l.q) + '</p>' + (l.note ? '<p class="si-item-meta">To improve: ' + esc(l.note) + '</p>' : '') + '</div>' +
        '<span class="si-small si-muted">' + (l.rating ? '&#9733; ' + l.rating + '/5 &middot; ' : '') + U.fmtDate(l.at) + '</span></div>';
    }).join('') + '</div>';
  }

  function animateCount() {
    var c = $('.si-count'); if (!c) return;
    var fg = c.querySelector('.fg'), C = 2 * Math.PI * 52, f = +c.getAttribute('data-frac');
    requestAnimationFrame(function () { requestAnimationFrame(function () { fg.style.strokeDashoffset = C * (1 - f); }); });
    var b = c.querySelector('[data-count]'), n = +b.getAttribute('data-count');
    if (reduced || n < 2) return;
    var t0 = performance.now();
    (function step(t) { var p = Math.min((t - t0) / 1100, 1); b.textContent = Math.round(n * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); })(t0);
  }

  // ------------------------------------------------------------------ modal
  function modal(title, inner, onOk, okLabel, danger) {
    var m = document.createElement('div');
    m.className = 'si-modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', title);
    m.innerHTML = '<div class="si-modal-box"><h2>' + esc(title) + '</h2>' + inner + '<p class="si-form-error" data-modal-err role="alert"></p><div class="si-modal-actions"><button type="button" class="btn btn-outline" data-close>Cancel</button>' +
      '<button type="button" class="btn btn-primary' + (danger ? ' si-danger' : '') + '" data-ok>' + esc(okLabel || 'Save') + '</button></div></div>';
    document.body.appendChild(m);
    var prev = document.activeElement;
    function close() { m.remove(); if (prev) prev.focus(); }
    m.addEventListener('click', function (e) { if (e.target === m || e.target.closest('[data-close]')) close(); });
    m.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    m.querySelector('[data-ok]').addEventListener('click', function () {
      var btn = this; btn.disabled = true;
      Promise.resolve(onOk(m)).then(function (keep) { if (!keep) close(); else btn.disabled = false; }, function (e) { btn.disabled = false; m.querySelector('[data-modal-err]').textContent = U.errMsg(e); });
    });
    var first = m.querySelector('textarea, input, select, [data-ok]'); if (first) first.focus();
    return m;
  }

  function act(promise, okMsg) {
    return promise.then(function () { if (okMsg) U.toast(okMsg, 'ok'); return load(); }, function (e) { U.toast(U.errMsg(e), 'err'); });
  }

  // ------------------------------------------------------------------ events
  function collectSchools() {
    var rows = [];
    document.querySelectorAll('[data-schools-form] .si-school-row').forEach(function (r) {
      var o = {}; r.querySelectorAll('[data-k]').forEach(function (el) { o[el.getAttribute('data-k')] = el.value; }); rows.push(o);
    });
    return rows;
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || !st) return;
    if (b.hasAttribute('data-tab')) { tab = b.getAttribute('data-tab'); render(); window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' }); return; }
    if (b.hasAttribute('data-goto')) { tab = b.getAttribute('data-goto'); render(); window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' }); return; }
    if (b.hasAttribute('data-book-slot')) {
      var slot = st.open_slots.filter(function (s) { return s.id === b.getAttribute('data-book-slot'); })[0];
      modal('Book this time?', '<p>' + U.fmtDate(slot.starts_at, { weekday: 'long', day: 'numeric', month: 'long' }) + ' at ' + U.fmtTime(slot.starts_at) + ' (UK time), ' + slot.duration_min + ' minutes with ' + esc(st.mentor.name) + '.</p>' +
        '<p class="si-small si-muted">The joining link appears here before the session. Please give at least 24 hours\' notice if you need to cancel.</p>', function () {
        return call('si_me_book_slot', { p_slot: slot.id }).then(function () { U.toast('Booked. See you there!', 'ok'); return load(); });
      }, 'Book it');
      return;
    }
    if (b.hasAttribute('data-cancel-slot')) {
      modal('Cancel this 1 to 1?', '<p>The time goes back to your mentor\'s list.</p>', function () { return call('si_me_cancel_slot', { p_slot: b.getAttribute('data-cancel-slot') }).then(load); }, 'Cancel session');
      return;
    }
    if (b.hasAttribute('data-session')) { b.disabled = true; act(call('si_me_book_session', { p_session: b.getAttribute('data-session'), p_on: b.getAttribute('data-on') === '1' }), b.getAttribute('data-on') === '1' ? 'You\'re booked in' : 'Booking cancelled'); return; }
    if (b.hasAttribute('data-rate')) {
      var kind = b.getAttribute('data-rate-kind'), id = b.getAttribute('data-rate'), val = 0;
      var m = modal('Rate this session', '<div class="si-stars" role="radiogroup" aria-label="Rating">' + [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" class="si-star" data-star="' + n + '" aria-label="' + n + ' out of 5">&#9733;</button>'; }).join('') + '</div>' +
        '<div class="field si-mt"><label for="rate-c">Anything to tell us? (optional)</label><textarea id="rate-c" maxlength="800" rows="3"></textarea></div>', function (mm) {
        if (!val) throw new Error('Pick a rating from 1 to 5.');
        return call('si_me_rate', { p_slot: kind === 'slot' ? id : null, p_session: kind === 'session' ? id : null, p_rating: val, p_comment: mm.querySelector('#rate-c').value }).then(function () { U.toast('Thank you!', 'ok'); return load(); });
      }, 'Send rating');
      m.addEventListener('click', function (ev) { var s = ev.target.closest('[data-star]'); if (!s) return; val = +s.getAttribute('data-star'); m.querySelectorAll('[data-star]').forEach(function (x) { x.classList.toggle('is-on', +x.getAttribute('data-star') <= val); }); });
      return;
    }
    if (b.hasAttribute('data-add-school')) { st.me.med_schools = collectSchools(); st.me.med_schools.push({ school: '', status: 'applied', format: 'unknown' }); render(); return; }
    if (b.hasAttribute('data-remove-school')) { st.me.med_schools = collectSchools(); st.me.med_schools.splice(+b.getAttribute('data-remove-school'), 1); render(); return; }
    if (b.closest('[data-help]')) { b.classList.toggle('is-on'); b.setAttribute('aria-pressed', b.classList.contains('is-on')); return; }
    if (b.hasAttribute('data-concern')) {
      modal('Raise a concern', '<p class="si-muted">Only the Sankofa coordinators will read this. We\'ll get back to you by email.</p><div class="field"><label for="c-about">What is it about?</label><select id="c-about"><option>A session or a mentor</option><option>Something else</option><option>I\'d like to talk to someone</option></select></div>' +
        '<div class="field"><label for="c-msg">Tell us what happened</label><textarea id="c-msg" rows="5" maxlength="3000"></textarea></div>', function (mm) {
        var msg = mm.querySelector('#c-msg').value.trim(); if (msg.length < 5) throw new Error('Please tell us a little more.');
        return call('si_me_concern', { p_about: mm.querySelector('#c-about').value, p_message: msg }).then(function () { U.toast('Sent. Thank you for telling us.', 'ok'); });
      }, 'Send');
      return;
    }
    if (b.hasAttribute('data-export')) {
      var blob = new Blob([JSON.stringify(st, null, 2)], { type: 'application/json' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'sankofa-interviews-my-data.json'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
      return;
    }
    if (b.hasAttribute('data-withdraw')) {
      var erase = b.getAttribute('data-withdraw') === '1';
      modal(erase ? 'Delete everything?' : 'Leave the programme?', '<p>' + (erase ? 'This deletes your registration, bookings, feedback and practice log straight away. It can\'t be undone.' : 'Your upcoming bookings will be cancelled and this link will stop working. You can register again later.') + '</p>',
        function () { return call('si_me_withdraw', { p_erase: erase }).then(function () { fail(erase ? 'Your data has been deleted.' : 'You\'ve left Sankofa Interview Mentorship. Good luck with everything.'); $('[data-me-tabs]').hidden = true; }); }, erase ? 'Delete everything' : 'Leave', true);
    }
  });

  document.addEventListener('change', function (e) {
    var cb = e.target.closest('[data-cl]'); if (!cb || !st) return;
    var cl = Object.assign({}, st.me.checklist || {});
    if (cb.checked) cl[cb.getAttribute('data-cl')] = true; else delete cl[cb.getAttribute('data-cl')];
    st.me.checklist = cl;
    var pct = checklistPct(); var bar = $('[data-cl-bar]'), lab = $('[data-cl-pct]');
    if (bar) bar.style.width = pct + '%'; if (lab) lab.textContent = pct + '% done';
    if (pct === 100) U.toast('Checklist complete. You\'re interview ready!', 'ok');
    call('si_me_update', { p: { checklist: cl } }).catch(function (err) { U.toast(U.errMsg(err), 'err'); });
  });

  document.addEventListener('submit', function (e) {
    if (!st) return;
    if (e.target.matches('[data-schools-form]')) {
      e.preventDefault();
      var rows = collectSchools().filter(function (r) { return r.school.trim(); });
      act(call('si_me_update', { p: { med_schools: rows } }), 'Interviews saved');
    }
    if (e.target.matches('[data-details-form]')) {
      e.preventDefault();
      var p = {};
      e.target.querySelectorAll('[name]').forEach(function (el) { p[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
      p.help_wanted = Array.prototype.map.call(e.target.querySelectorAll('[data-help] .is-on'), function (x) { return x.getAttribute('data-v'); });
      if (availEl) p.availability = availEl.get();
      act(call('si_me_update', { p: p }), 'Saved');
    }
  });

  document.addEventListener('DOMContentLoaded', function () {
    if (!sb) { fail('The portal isn\'t available right now.'); return; }
    if (!token) { fail('This page needs your private link.'); return; }
    load();
  });
  window.addEventListener('hashchange', function () { token = decodeURIComponent(location.hash.replace(/^#/, '')); load(); });
})();
