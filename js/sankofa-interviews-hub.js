// Sankofa Interview Mentorship: the workspace for mentors (LACMS medical students and doctors in the LACMS network)
// and coordinators. Runs on sankofa-interviews-hub.html and inside the Sankofa Hub's "Reach back" tab
// (member-sankofa-hub.html): both call window.lacmsSankofaInterviews.mount(host).
(function () {
  'use strict';
  var D = window.SI_DATA, U = window.SI_UTIL, esc = U.esc;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var STRENGTHS = ['Why medicine', 'MMI technique', 'Panel interviews', 'Ethics', 'NHS and hot topics', 'Role-play', 'Teamwork and leadership', 'Reflection', 'Data and calculation', 'Graduate entry', 'Nerves and confidence', 'Oxbridge-style questions'];
  var STATUS_LABEL = { new: 'New', approved: 'Confirmed', matched: 'Matched', waitlist: 'Waiting list', completed: 'Completed', withdrawn: 'Withdrawn', declined: 'Declined' };
  var STATUS_CLASS = { new: 'warn', approved: 'info', matched: 'ok', waitlist: 'warn', completed: 'ok', withdrawn: '', declined: 'bad' };
  var MENTOR_STATUS = { pending: ['Waiting for approval', 'warn'], approved: ['Approved', 'ok'], paused: ['Paused', ''], declined: ['Not approved', 'bad'] };

  // What LACMS has to decide before opening registration to the public. Shown to coordinators.
  // state: 'open' (not decided), 'part' (partly settled: the note says what's left), 'done'.
  var LAUNCH = [
    { state: 'open', text: 'Name a safeguarding lead (and a deputy) for the programme, and put their contact in Settings so applicants and mentors see it.' },
    { state: 'part', text: 'Mentor checks before 1 to 1 work with under-18s.',
      done: 'Medical students at Lincoln and Nottingham have an enhanced DBS check through their course (confirmed by the committee, 26 Dec 2026).',
      left: 'Still to decide: checks for doctors in the network and for any mentor who isn\'t a medical student at Lincoln or Nottingham, whether references or training are needed, and whether a University or Students\' Union policy applies.' },
    { state: 'open', text: 'Decide how 1 to 1 calls are overseen: for example LACMS-owned meeting links, a coordinator able to drop in, or 1 to 1s for under-18s only in a group call\'s breakout room.' },
    { state: 'open', text: 'Agree the mentor code of conduct shown in the sign-up form, and what happens if it\'s broken.' },
    { state: 'open', text: 'Check the programme with the Students\' Union (activities with under-18s and with the public may need their approval or insurance).' },
    { state: 'open', text: 'Agree how long applicant data is kept (we suggest deleting it by 30 September 2027) and add the programme to the LACMS privacy notice.' },
    { state: 'part', text: 'Email.', done: 'The sankofa-interviews-email function is deployed.', left: 'Send a test registration to yourself and check the portal link arrives.' },
    { state: 'open', tag: 'To do', text: 'Create the first group sessions, then switch on registration in Settings.' }
  ];
  function launchItem(l) {
    var tag = l.state === 'done' ? '<span class="si-setup-tag is-done">Done</span>' : l.state === 'part' ? '<span class="si-setup-tag is-part">Partly done</span>' : '<span class="si-setup-tag">' + esc(l.tag || 'To decide') + '</span>';
    return '<li class="is-' + l.state + '">' + tag + '<b>' + esc(l.text) + '</b>' +
      (l.done ? '<span class="si-setup-done">' + esc(l.done) + '</span>' : '') + (l.left ? '<span class="si-setup-left">' + esc(l.left) + '</span>' : '') + '</li>';
  }

  // Medical students run the programme, and their course covers an enhanced DBS check. Anyone else (doctors in the
  // network, members on other courses) is flagged so the committee confirms their checks before approving them.
  function isMedStudent(m) { return m.mentor_kind !== 'doctor' && /medic/i.test(m.member_course || m.course_year || ''); }
  function checksLine(m) {
    return isMedStudent(m)
      ? '<p class="si-check-line is-ok">Medical student: enhanced DBS through their course</p>'
      : '<p class="si-check-line">' + (m.mentor_kind === 'doctor' ? 'Doctor' : 'Not a medical student') + ': confirm their checks before approving</p>';
  }

  function rpc(fn, args) {
    return window.supabaseClient.rpc(fn, args || {}).then(function (r) { if (r.error) throw r.error; return r.data; });
  }

  function mount(host, opts) {
    opts = opts || {};
    var st = { me: null, admin: null, view: null, filter: { q: '', status: 'active', sort: 'urgency' } };
    host.classList.add('si-hub');
    if (opts.embedded) host.classList.add('si-hub--embedded');
    host.innerHTML = '<div class="si-skel"></div>';

    var sb = window.supabaseClient;
    if (!sb) { host.innerHTML = '<div class="si-empty"><h3>Not available right now</h3></div>'; return; }
    sb.auth.getSession().then(function (r) {
      if (!r.data || !r.data.session) {
        host.innerHTML = '<div class="si-empty"><div class="si-empty-badge">Mentors</div><h3>Sign in to mentor</h3><p>Use your LACMS member account, or your LACMS network account if you\'re a doctor.</p>' +
          '<a class="btn btn-primary" href="member-login.html?next=sankofa-interviews-hub.html">Sign in</a></div>';
        return;
      }
      load();
    });

    function load() {
      return rpc('si_mentor_me').then(function (d) {
        st.me = d;
        if (!st.view) st.view = d.mentor && d.mentor.status === 'approved' ? 'mentees' : (d.is_admin && !d.mentor ? 'coord' : 'me');
        if (d.is_admin && st.view.indexOf('coord') === 0) return loadAdmin();
        render();
      }).catch(function (e) {
        host.innerHTML = '<div class="si-empty"><h3>Interview mentorship isn\'t set up yet</h3><p>' + esc(U.errMsg(e)) + '</p></div>';
      });
    }
    function loadAdmin() {
      return rpc('si_admin_overview').then(function (a) { st.admin = a; render(); }, function (e) { U.toast(U.errMsg(e), 'err'); render(); });
    }

    // ---------------------------------------------------------------- shell
    function tabs() {
      var m = st.me.mentor, t = [];
      if (m && m.status === 'approved') t.push(['mentees', 'My mentees'], ['times', 'My 1 to 1 times'], ['groups', 'Group sessions']);
      t.push(['me', m ? 'My mentor profile' : 'Become a mentor'], ['toolkit', 'Toolkit']);
      if (st.me.is_admin) {
        var open = st.admin ? st.admin.concerns.filter(function (c) { return c.status === 'open'; }).length : 0;
        t.push(['coord', 'Coordinate'], ['coord-applicants', 'Applicants'], ['coord-mentors', 'Mentors'], ['coord-sessions', 'Sessions'], ['coord-concerns', 'Concerns' + (open ? ' <span class="si-tab-count">' + open + '</span>' : '')], ['coord-settings', 'Settings']);
      }
      return '<nav class="si-tabs" aria-label="Interview mentorship">' + t.map(function (x) {
        return '<button type="button" class="si-tab' + (st.view === x[0] ? ' is-on' : '') + '" data-view="' + x[0] + '">' + x[1] + '</button>';
      }).join('') + '</nav>';
    }
    function render() {
      var v = st.view, body;
      if (v.indexOf('coord') === 0 && !st.admin) { loadAdmin(); return; }
      body = (VIEWS[v] || VIEWS.me)();
      host.innerHTML = (opts.embedded ? '' : '') + tabs() + '<div class="si-panel">' + body + '</div>';
      var ah = host.querySelector('[data-avail-host]');
      if (ah) { st.avail = U.availGrid((st.me.mentor && st.me.mentor.availability) || {}); ah.appendChild(st.avail); }
      if (v === 'toolkit') { var pr = host.querySelector('[data-practice]'); if (pr) U.practice(pr); }
      U.reveal(host);
    }

    // ---------------------------------------------------------------- mentor views
    var VIEWS = {};

    VIEWS.me = function () {
      var d = st.me, m = d.mentor;
      if (!d.is_member) return '<div class="si-empty"><h3>Mentoring is for LACMS members and network doctors</h3><p>Your account isn\'t linked to a member or network profile. Email acms@lincolnsu.com if you think that\'s wrong.</p></div>';
      if (!m && !d.signups_open) return '<div class="si-empty"><h3>Mentor sign-ups are closed right now</h3><p>Thank you for wanting to reach back. We\'ll open them again soon.</p></div>';
      var html = '';
      if (m) {
        var s = MENTOR_STATUS[m.status] || ['', ''];
        html += '<div class="si-card si-card--hero"><div class="si-avatar">' + esc(m.display_name.charAt(0)) + '</div><div><h3>' + esc(m.display_name) + '</h3><span class="si-state si-state--' + s[1] + '">' + s[0] + '</span>' +
          '<p class="si-muted si-mt">' + (m.status === 'pending' ? 'Thank you for signing up. A coordinator will look at your profile soon. You can edit it below in the meantime.' :
            m.status === 'approved' ? 'You\'re an approved mentor. Your mentees, times and group sessions are in the tabs above.' :
            m.status === 'paused' ? 'Your mentoring is paused. Contact the committee to restart.' : 'Thank you for offering. The committee isn\'t able to approve you this time.') + '</p></div>' + sankofaCard() + '</div>';
      } else {
        html += '<div class="si-card si-card--hero"><div class="si-avatar">&#128038;</div><div><h3>Reach back for the next generation</h3><p class="si-muted">Mentor medicine applicants through their interviews: 1 to 1 practice, mock MMI stations and workshops, at times that suit you. ' +
          (d.member.kind === 'doctor' ? 'As a doctor, you\'d be especially valuable on mock panel interviews.' : 'You sat these interviews not long ago, which is exactly what makes you a great mentor.') + '</p></div></div>';
      }
      var mm = m || {}, sel = function (list, cur) { return list.map(function (x) { var on = (cur || []).indexOf(x) > -1; return '<button type="button" class="si-chip' + (on ? ' is-on' : '') + '" aria-pressed="' + on + '" data-v="' + esc(x) + '">' + esc(x) + '</button>'; }).join(''); };
      html += '<form class="si-card si-mt" data-mentor-form><h3>' + (m ? 'Your mentor profile' : 'Sign up to mentor') + '</h3>' +
        '<div class="si-grid2"><div class="field"><label for="m-name">Name shown to applicants</label><input id="m-name" name="display_name" maxlength="80" value="' + esc(mm.display_name || d.member.name || '') + '"><span class="hint">First name and surname initial is fine.</span></div>' +
        '<div class="field"><label for="m-year">' + (d.member.kind === 'doctor' ? 'Your role' : 'Course and year') + '</label><input id="m-year" name="course_year" maxlength="60" value="' + esc(mm.course_year || [d.member.course, d.member.year ? (d.member.kind === 'doctor' ? d.member.year : 'Year ' + d.member.year) : ''].filter(Boolean).join(', ')) + '"></div></div>' +
        '<div class="field"><label>Medical schools you interviewed at</label><div class="si-chips" data-chips="interviewed_at">' + sel(['Lincoln', 'Nottingham', 'Leicester', 'Sheffield', 'Hull York', 'UEA', 'Keele', 'Leeds', 'King\'s College London', 'Birmingham', 'Imperial', 'UCL', 'Manchester', 'Cambridge', 'Oxford'], mm.interviewed_at) + '</div></div>' +
        '<div class="field"><label>Formats you\'ve done</label><div class="si-chips" data-chips="formats">' + sel(['MMI', 'Panel', 'Group task', 'Online'], mm.formats) + '</div></div>' +
        '<div class="field"><label>What you\'re best at helping with</label><div class="si-chips" data-chips="strengths">' + sel(STRENGTHS, mm.strengths) + '</div></div>' +
        '<div class="field"><label for="m-bio">A short intro for your mentees</label><textarea id="m-bio" name="bio" maxlength="600" rows="3" placeholder="Who you are, your route into medicine, what you enjoy">' + esc(mm.bio || '') + '</textarea></div>' +
        '<div class="field"><label for="m-why">Why do you want to mentor? (coordinators only)</label><textarea id="m-why" name="motivation" maxlength="1200" rows="3">' + esc(mm.motivation || '') + '</textarea></div>' +
        '<div class="si-grid2"><div class="field"><label for="m-max">How many 1 to 1 mentees at once?</label><select id="m-max" name="max_mentees">' + [1, 2, 3, 4, 5].map(function (n) { return '<option' + ((mm.max_mentees || 2) === n ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></div>' +
        '<label class="si-check"><input type="checkbox" name="group_sessions"' + (mm.group_sessions === false ? '' : ' checked') + '><span>I\'m happy to help run group mock MMIs and workshops.</span></label></div>' +
        '<h4>When you\'re usually free</h4><div data-avail-host></div>' +
        (m && m.code_of_conduct_at ? '<p class="si-small si-muted">You agreed to the mentor code of conduct on ' + U.fmtDate(m.code_of_conduct_at, { year: 'numeric' }) + '.</p>' :
          '<div class="si-callout si-hue--blue"><strong>Mentor code of conduct</strong><ul class="si-ticks">' + D.CODE_OF_CONDUCT.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>' +
          '<label class="si-check"><input type="checkbox" name="code_of_conduct"><span>I agree to the mentor code of conduct.</span></label></div>') +
        '<div class="si-card-actions"><button type="submit" class="btn btn-primary">' + (m ? 'Save profile' : 'Sign up to mentor') + '</button></div></form>';
      return html;
    };

    function sankofaCard() {
      var s = st.me.sankofa || {}, have = (s.badges || []).map(function (b) { return b.key; });
      var all = [['reach_back', '&#128038;', 'Sankofa Bird'], ['ubuntu', '&#129782;', 'Ubuntu'], ['nkyinkyim', '&#127744;', 'Nkyinkyim']];
      return '<div><h4 style="margin-top:0">Sankofa badges</h4><div class="si-badges">' + all.map(function (b) {
        return '<span class="si-badge' + (have.indexOf(b[0]) > -1 ? '' : ' is-locked') + '" title="' + (have.indexOf(b[0]) > -1 ? 'Earned' : 'Not earned yet') + '"><i>' + b[1] + '</i>' + b[2] + '</span>';
      }).join('') + '</div>' + (s.active ? '' : '<p class="si-small si-muted">Badges and XP count once you\'re in the Sankofa Hub.</p>') + '</div>';
    }

    VIEWS.mentees = function () {
      var list = st.me.mentees || [];
      if (!list.length) return '<div class="si-empty"><h3>No mentees yet</h3><p>Coordinators match applicants to mentors, starting with whoever\'s interview is soonest. Add some 1 to 1 times so you\'re ready.</p><button type="button" class="btn btn-primary" data-view="times">Add 1 to 1 times</button></div>';
      return '<div class="si-cards">' + list.map(function (a) {
        var days = a.next_interview ? U.daysUntil(a.next_interview) : null;
        var help = (a.help_wanted || []).map(function (id) { var t = D.HELP_TAGS.filter(function (x) { return x.id === id; })[0]; return t ? '<span class="si-tag">' + esc(t.label) + '</span>' : ''; }).join('');
        return '<article class="si-card" data-si-reveal><div class="si-mentor-card"><div class="si-avatar si-avatar--sm">' + esc(a.name.charAt(0)) + '</div><div><h3 style="margin:0">' + esc(a.name) + (a.pronouns ? ' <span class="si-small si-muted">(' + esc(a.pronouns) + ')</span>' : '') + '</h3>' +
          '<span class="si-small si-muted">' + esc(D.APPLICANT_TYPES[a.applicant_type] || '') + '</span>' + (a.under_18 ? ' <span class="si-state si-state--info">Under 18</span>' : '') + '</div></div>' +
          (days != null ? '<p class="si-mt"><span class="' + (days <= 7 ? 'si-urgent' : days <= 21 ? 'si-soon' : '') + '">Next interview in ' + days + ' day' + (days === 1 ? '' : 's') + '</span></p>' : '') +
          '<h4>Schools</h4><ul class="si-ticks">' + (a.med_schools || []).map(function (s) { return '<li><strong>' + esc(s.school) + '</strong>' + (s.interview_date ? ', ' + U.fmtDate(s.interview_date + 'T12:00:00') : '') + (s.format && s.format !== 'unknown' ? ' &middot; ' + esc(s.format.toUpperCase()) : '') + ' &middot; ' + esc(s.status) + '</li>'; }).join('') + '</ul>' +
          (help ? '<h4>Wants help with</h4><div class="si-tags">' + help + '</div>' : '') +
          (a.confidence ? '<h4>Confidence</h4><p>' + a.confidence + ' out of 5</p>' : '') +
          (a.worries ? '<h4>Worried about</h4><p class="si-small">' + esc(a.worries) + '</p>' : '') +
          (a.access_needs ? '<h4>Access needs</h4><p class="si-small">' + esc(a.access_needs) + '</p>' : '') +
          '<details class="si-topic"><summary>More: grades, experience and availability</summary>' +
            '<p><b>Grades:</b> ' + ((a.qualifications || []).map(function (q) { return esc(q.subject + ' ' + q.grade + (q.kind === 'predicted' ? ' (pred.)' : '')); }).join(', ') || '-') + (a.ucat_score ? ' &middot; UCAT ' + a.ucat_score : '') + '</p>' +
            (a.experience ? '<p><b>Experience:</b> ' + esc(a.experience) + '</p>' : '') + (a.statement_themes ? '<p><b>Statement themes:</b> ' + esc(a.statement_themes) + '</p>' : '') +
            '<p><b>Free:</b> ' + availText(a.availability) + (a.availability_note ? ' &middot; ' + esc(a.availability_note) : '') + '</p></details>' +
          '<div class="si-card-actions"><button type="button" class="btn btn-primary btn-sm" data-feedback="' + a.id + '">Write feedback</button><button type="button" class="btn btn-outline btn-sm" data-view="times">Offer times</button><button type="button" class="si-link-btn" data-concern="' + a.id + '">Raise a concern</button></div>' +
          ((a.feedback || []).length ? '<h4>Feedback so far (' + a.feedback.length + ')</h4><p class="si-small si-muted">Latest from ' + esc(a.feedback[0].mentor || '') + ': ' + esc((a.feedback[0].work_on || a.feedback[0].went_well || '').slice(0, 140)) + '</p>' : '') +
          '</article>';
      }).join('') + '</div>';
    };

    function availText(av) {
      av = av || {};
      var parts = D.DAYS.filter(function (d) { return av[d[0]] && av[d[0]].length; }).map(function (d) {
        return d[1] + ' ' + av[d[0]].map(function (p) { return { am: 'am', pm: 'pm', eve: 'eve' }[p]; }).join('/');
      });
      return parts.length ? esc(parts.join(', ')) : 'not given';
    }

    VIEWS.times = function () {
      var slots = st.me.slots || [], now = Date.now();
      var up = slots.filter(function (s) { return new Date(s.starts_at) > now - s.duration_min * 60000 && s.status !== 'done' && s.status !== 'missed'; });
      var past = slots.filter(function (s) { return s.status === 'booked' && new Date(s.starts_at) < now - s.duration_min * 60000; });
      var html = '<div class="si-section-title"><h2>Offer a time</h2><span class="si-muted si-small">Your matched mentees can book these. All times are UK time.</span></div>' +
        '<form class="si-card" data-slot-form><div class="si-grid2"><div class="field"><label for="s-when">Date and time</label><input id="s-when" type="datetime-local" required></div>' +
        '<div class="field"><label for="s-len">Length</label><select id="s-len"><option value="30">30 min</option><option value="45">45 min</option><option value="60">60 min</option><option value="20">20 min (final run-through)</option></select></div>' +
        '<div class="field"><label for="s-focus">Focus (optional)</label><input id="s-focus" maxlength="80" placeholder="e.g. Ethics stations, final run-through"></div>' +
        '<div class="field"><label for="s-url">Meeting link</label><input id="s-url" type="url" maxlength="500" placeholder="https://"><span class="hint">Use a link set up for the programme. Only the booked mentee sees it.</span></div></div>' +
        '<label class="si-check"><input type="checkbox" id="s-repeat"><span>Repeat weekly for 4 weeks</span></label>' +
        '<div class="si-card-actions"><button type="submit" class="btn btn-primary">Add time</button></div></form>';
      if (past.length) html += '<div class="si-section-title"><h2>How did these go?</h2></div><div class="si-list">' + past.map(function (s) {
        return '<div class="si-item"><div class="si-item-body"><p class="si-item-title">' + esc(s.applicant || '') + ', ' + U.fmtDate(s.starts_at) + ' ' + U.fmtTime(s.starts_at) + '</p></div><div class="si-item-actions">' +
          '<button type="button" class="btn btn-primary btn-sm" data-feedback="' + s.applicant_id + '" data-slot="' + s.id + '">Done: write feedback</button><button type="button" class="btn btn-outline btn-sm" data-slot-status="done" data-id="' + s.id + '">Done</button><button type="button" class="si-link-btn" data-slot-status="missed" data-id="' + s.id + '">They didn\'t come</button></div></div>';
      }).join('') + '</div>';
      html += '<div class="si-section-title"><h2>Your upcoming times</h2></div>' + (up.length ? '<div class="si-list">' + up.map(function (s) {
        var booked = s.status === 'booked';
        return '<div class="si-item si-hue--pink' + (booked ? ' is-booked' : '') + '"><span class="si-date-chip"><b>' + new Date(s.starts_at).toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'Europe/London' }) + '</b><small>' + new Date(s.starts_at).toLocaleDateString('en-GB', { month: 'short', timeZone: 'Europe/London' }) + '</small></span>' +
          '<div class="si-item-body">' + (booked ? '<span class="si-state si-state--ok">Booked by ' + esc(s.applicant || '') + '</span>' : '<span class="si-state">Open</span>') +
          '<p class="si-item-title">' + U.fmtDate(s.starts_at, { weekday: 'long' }) + ', ' + U.fmtTime(s.starts_at) + ' &middot; ' + s.duration_min + ' min</p><p class="si-item-meta">' + (s.focus ? esc(s.focus) + ' &middot; ' : '') + (s.join_url ? 'Link added' : '<span class="si-soon">No meeting link yet</span>') + '</p></div>' +
          '<div class="si-item-actions"><button type="button" class="btn btn-outline btn-sm" data-slot-link="' + s.id + '">' + (s.join_url ? 'Change link' : 'Add link') + '</button>' + (s.join_url ? '<a class="btn btn-outline btn-sm" href="' + esc(s.join_url) + '" target="_blank" rel="noopener noreferrer">Join</a>' : '') +
          '<button type="button" class="si-link-btn" data-slot-status="cancelled" data-id="' + s.id + '">Remove</button></div></div>';
      }).join('') + '</div>' : '<p class="si-muted">No times offered yet.</p>');
      return html;
    };

    VIEWS.groups = function () {
      var list = (st.me.sessions || []).slice().sort(function (a, b) { return a.starts_at < b.starts_at ? -1 : 1; });
      if (!list.length) return '<div class="si-empty"><h3>No group sessions yet</h3><p>Coordinators add mock MMI circuits and workshops here. You\'ll be able to sign up to run a station.</p></div>';
      return '<div class="si-list">' + list.map(function (s) {
        var t = D.SESSION_TYPES[s.kind] || {}, need = Math.max(0, s.facilitators_needed - s.facilitators), past = new Date(s.starts_at) < Date.now();
        return '<div class="si-item si-hue--' + (t.hue || 'gold') + (s.mine ? ' is-booked' : '') + '"><span class="si-date-chip"><b>' + new Date(s.starts_at).toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'Europe/London' }) + '</b><small>' + new Date(s.starts_at).toLocaleDateString('en-GB', { month: 'short', timeZone: 'Europe/London' }) + '</small></span>' +
          '<div class="si-item-body"><span class="si-tag">' + esc(t.short || s.kind) + '</span>' + (s.mine ? ' <span class="si-state si-state--ok">You\'re helping</span>' : need ? ' <span class="si-state si-state--warn">' + need + ' more mentor' + (need === 1 ? '' : 's') + ' needed</span>' : '') +
          '<p class="si-item-title">' + esc(s.title) + '</p><p class="si-item-meta">' + U.fmtDate(s.starts_at, { weekday: 'long' }) + ', ' + U.fmtTime(s.starts_at) + ' &middot; ' + s.duration_min + ' min &middot; ' + s.booked + '/' + s.capacity + ' applicants</p>' +
          (s.mine && s.attendees && s.attendees.length ? '<p class="si-item-meta">Attending: ' + s.attendees.map(function (a) { return '<button type="button" class="si-link-btn" data-feedback="' + a.id + '" data-session="' + s.id + '">' + esc(a.name) + '</button>'; }).join(', ') + '</p><p class="si-small si-muted">Tap a name to write their station feedback.</p>' : '') + '</div>' +
          '<div class="si-item-actions">' + (s.mine && s.join_url ? '<a class="btn btn-outline btn-sm" href="' + esc(s.join_url) + '" target="_blank" rel="noopener noreferrer">Join</a>' : '') +
          (past ? '' : '<button type="button" class="btn btn-' + (s.mine ? 'outline' : 'primary') + ' btn-sm" data-volunteer="' + s.id + '" data-on="' + (s.mine ? 0 : 1) + '">' + (s.mine ? 'Step back' : 'I\'ll help') + '</button>') + '</div></div>';
      }).join('') + '</div>';
    };

    VIEWS.toolkit = function () {
      var plan = [
        ['Mock MMI circuit (75 min)', ['5 min: welcome, camera check, how the circuit works', '6 stations x 7 min (1 min reading + 6 min answering), mentors rotate between breakout rooms', '2 min between stations to score in the feedback form', '15 min: whole-group debrief: one strength and one target each', 'Afterwards: write each applicant\'s station feedback here the same day']],
        ['1 to 1 session (30 to 45 min)', ['5 min: how they\'re feeling, what\'s coming up', '20 to 30 min: 2 or 3 stations targeted at their schools and weak spots', '5 min: feedback using the five domains below', '2 min: agree one thing to practise before next time']],
        ['Final run-through (20 min, within a week of the interview)', ['Their school\'s exact format (see the school facts)', 'One full timed station, then confidence-building feedback', 'Logistics: ID, travel, timings, online set-up']]
      ];
      return '<div class="si-cards">' + plan.map(function (p) { return '<div class="si-card"><h3>' + esc(p[0]) + '</h3><ol class="si-setup">' + p[1].map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol></div>'; }).join('') +
        '<div class="si-card"><h3>Giving good feedback</h3><p class="si-muted">Score each station from 1 to 5 on the domains the Medical Schools Council describes, then write one thing that went well and one thing to work on. Be specific: "you named the patient\'s concern before giving facts" beats "good empathy".</p><div class="si-tags">' + D.DOMAINS.map(function (d) { return '<span class="si-tag">' + esc(d.label) + '</span>'; }).join('') + '</div></div>' +
        '<div class="si-card"><h3>Code of conduct</h3><ul class="si-ticks">' + D.CODE_OF_CONDUCT.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></div></div>' +
        '<div class="si-section-title"><h2>Station bank</h2><span class="si-muted si-small">' + D.STATIONS.length + ' original stations with what a strong answer shows. Use the timer to run one.</span></div><div data-practice></div>';
    };

    // ---------------------------------------------------------------- coordinator views
    function urgency(a) { return a.next_interview ? U.daysUntil(a.next_interview) : 999; }
    function mentorById(id) { return (st.admin.mentors || []).filter(function (m) { return m.user_id === id; })[0]; }

    VIEWS.coord = function () {
      var A = st.admin, apps = A.applicants, act = apps.filter(function (a) { return ['withdrawn', 'declined', 'completed'].indexOf(a.status) < 0; });
      var unmatched = act.filter(function (a) { return !a.mentor_id; }), soon = unmatched.filter(function (a) { return urgency(a) <= 14; });
      var mentorsOk = A.mentors.filter(function (m) { return m.status === 'approved'; });
      var cap = mentorsOk.reduce(function (n, m) { return n + Math.max(0, m.max_mentees - m.mentees); }, 0);
      var upcoming = A.sessions.filter(function (s) { return !s.cancelled && new Date(s.starts_at) > Date.now(); });
      var offers = 0, interviewed = 0;
      apps.forEach(function (a) { (a.med_schools || []).forEach(function (s) { if (s.status === 'offer') offers++; if (['interviewed', 'offer', 'waitlist', 'rejected'].indexOf(s.status) > -1) interviewed++; }); });
      var rating = A.ratings.length ? (A.ratings.reduce(function (n, r) { return n + r.rating; }, 0) / A.ratings.length).toFixed(1) : '-';
      var S = A.settings || {};
      var html = '<div class="si-stats">' +
        stat(act.length, 'Active applicants', 'gold') + stat(unmatched.length, 'Waiting for a mentor', unmatched.length ? 'red' : 'green') + stat(soon.length, 'Unmatched, interview within 14 days', soon.length ? 'red' : 'green') +
        stat(mentorsOk.length, 'Approved mentors', 'green') + stat(cap, 'Free mentee places', 'blue') + stat(upcoming.length, 'Upcoming group sessions', 'purple') + stat(offers, 'Offers reported', 'gold') + stat(rating, 'Average session rating', 'pink') + '</div>';
      html += '<div class="si-cards"><div class="si-card"><h3>Registration is ' + (S.applicant_registration_open ? '<span class="si-state si-state--ok">Open</span>' : '<span class="si-state si-state--warn">Closed</span>') + '</h3>' +
        '<p class="si-muted">Mentor sign-ups are ' + (S.mentor_signups_open ? 'open' : 'closed') + '. ' + (S.safeguarding_contact ? 'Safeguarding contact: ' + esc(S.safeguarding_contact) : '<span class="si-soon">No safeguarding contact set yet.</span>') + '</p>' +
        '<div class="si-card-actions"><button type="button" class="btn btn-outline btn-sm" data-view="coord-settings">Settings</button></div></div>' +
        '<div class="si-card"><h3>Match next</h3>' + (unmatched.length ? '<div class="si-list">' + unmatched.slice().sort(function (a, b) { return urgency(a) - urgency(b); }).slice(0, 4).map(function (a) {
          var d = urgency(a);
          return '<button type="button" class="si-item" style="text-align:left;font:inherit;color:inherit;cursor:pointer" data-applicant="' + a.id + '"><div class="si-item-body"><p class="si-item-title">' + esc(a.first_name + ' ' + a.last_name) + '</p><p class="si-item-meta">' + (d < 999 ? '<span class="' + (d <= 7 ? 'si-urgent' : 'si-soon') + '">Interview in ' + d + ' days</span>' : 'No interview date yet') + '</p></div><span aria-hidden="true">&rsaquo;</span></button>';
        }).join('') + '</div>' : '<p class="si-muted">Everyone active has a mentor.</p>') + '</div></div>';
      html += '<div class="si-section-title"><h2>When people are free</h2><span class="si-muted si-small">Applicants (gold) against approved mentors. Green outline: the best slots for a group session.</span></div>' + heatmap(act, mentorsOk);
      html += '<div class="si-section-title"><h2>Before opening to the public</h2><span class="si-muted si-small">Decisions for the committee. Only what\'s marked done is in place.</span></div><ol class="si-setup">' + LAUNCH.map(launchItem).join('') + '</ol>';
      return html;
    };
    function stat(n, label, hue) { return '<div class="si-stat si-hue--' + hue + '"><b>' + esc(String(n)) + '</b><span>' + esc(label) + '</span></div>'; }

    function heatmap(apps, mentors) {
      var cells = [], max = 1;
      D.PARTS.forEach(function (p) { D.DAYS.forEach(function (d) {
        var a = apps.filter(function (x) { return (x.availability || {})[d[0]] && x.availability[d[0]].indexOf(p[0]) > -1; }).length;
        var m = mentors.filter(function (x) { return (x.availability || {})[d[0]] && x.availability[d[0]].indexOf(p[0]) > -1; }).length;
        cells.push({ d: d, p: p, a: a, m: m, score: Math.min(a, m * 5) }); max = Math.max(max, a);
      }); });
      var best = cells.slice().sort(function (x, y) { return y.score - x.score; }).slice(0, 3).filter(function (c) { return c.score > 0; });
      var html = '<div class="si-heat"><span></span>' + D.DAYS.map(function (d) { return '<span>' + d[1] + '</span>'; }).join('');
      var i = 0;
      D.PARTS.forEach(function (p) {
        html += '<span>' + p[1] + '</span>';
        D.DAYS.forEach(function () { var c = cells[i++]; html += '<div class="si-heat-cell' + (best.indexOf(c) > -1 ? ' is-best' : '') + '" style="--a:' + (c.a / max).toFixed(2) + '" title="' + c.a + ' applicants, ' + c.m + ' mentors"><b>' + c.a + '</b><span>' + c.m + ' m</span></div>'; });
      });
      return html + '</div>';
    }

    VIEWS['coord-applicants'] = function () {
      var f = st.filter, list = st.admin.applicants.filter(function (a) {
        if (f.status === 'active' && ['withdrawn', 'declined', 'completed'].indexOf(a.status) > -1) return false;
        if (f.status === 'unmatched' && (a.mentor_id || ['withdrawn', 'declined', 'completed'].indexOf(a.status) > -1)) return false;
        if (['new', 'waitlist', 'matched', 'withdrawn', 'completed'].indexOf(f.status) > -1 && a.status !== f.status) return false;
        if (f.q) { var hay = (a.first_name + ' ' + a.last_name + ' ' + a.email + ' ' + (a.med_schools || []).map(function (s) { return s.school; }).join(' ')).toLowerCase(); if (hay.indexOf(f.q.toLowerCase()) < 0) return false; }
        return true;
      });
      list.sort(function (a, b) { return f.sort === 'newest' ? (a.created_at < b.created_at ? 1 : -1) : urgency(a) - urgency(b); });
      return '<div class="si-filters"><input type="search" placeholder="Search name, email or school" value="' + esc(f.q) + '" data-filter="q" aria-label="Search">' +
        '<select data-filter="status" aria-label="Status">' + [['active', 'Active'], ['unmatched', 'Needs a mentor'], ['new', 'New'], ['matched', 'Matched'], ['waitlist', 'Waiting list'], ['completed', 'Completed'], ['withdrawn', 'Withdrawn'], ['all', 'Everyone']].map(function (o) { return '<option value="' + o[0] + '"' + (f.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
        '<select data-filter="sort" aria-label="Sort"><option value="urgency"' + (f.sort === 'urgency' ? ' selected' : '') + '>Soonest interview first</option><option value="newest"' + (f.sort === 'newest' ? ' selected' : '') + '>Newest first</option></select>' +
        '<span class="si-small si-muted">' + list.length + ' shown</span><button type="button" class="btn btn-outline btn-sm" data-export-csv>Export CSV</button></div>' +
        '<div class="si-table-wrap"><table class="si-table"><thead><tr><th>Applicant</th><th>Next interview</th><th>Schools</th><th>Status</th><th>Mentor</th><th>Sessions</th></tr></thead><tbody>' +
        (list.length ? list.map(function (a) {
          var d = urgency(a), m = a.mentor_id ? mentorById(a.mentor_id) : null;
          return '<tr data-applicant="' + a.id + '" tabindex="0"><td><b>' + esc(a.first_name + ' ' + a.last_name) + '</b><br><span class="si-small si-muted">' + esc(D.APPLICANT_TYPES[a.applicant_type] || '') + (a.age < 18 ? ' &middot; under 18' : '') + '</span></td>' +
            '<td>' + (d < 999 ? '<span class="' + (d <= 7 ? 'si-urgent' : d <= 21 ? 'si-soon' : '') + '">' + U.fmtDate(a.next_interview + 'T12:00:00') + '</span><br><span class="si-small si-muted">in ' + d + ' days</span>' : '<span class="si-muted">-</span>') + '</td>' +
            '<td class="si-small">' + (a.med_schools || []).map(function (s) { return esc(s.school) + (s.status === 'offer' ? ' &#127881;' : ''); }).join(', ') + '</td>' +
            '<td><span class="si-state si-state--' + (STATUS_CLASS[a.status] || '') + '">' + (STATUS_LABEL[a.status] || a.status) + '</span></td>' +
            '<td>' + (m ? esc(m.display_name) : '<span class="si-muted">-</span>') + '</td><td>' + a.sessions_booked + ' group, ' + a.slots_booked + ' 1:1</td></tr>';
        }).join('') : '<tr><td colspan="6" class="si-muted">No applicants match.</td></tr>') + '</tbody></table></div>';
    };

    function suggestions(a) {
      var schools = (a.med_schools || []).map(function (s) { return s.school; });
      var wantsPanel = (a.med_schools || []).some(function (s) { return s.format === 'panel'; });
      var help = (a.help_wanted || []).map(function (id) { var t = D.HELP_TAGS.filter(function (x) { return x.id === id; })[0]; return t ? t.label.toLowerCase() : ''; });
      return st.admin.mentors.filter(function (m) { return m.status === 'approved'; }).map(function (m) {
        var score = 0, why = [];
        var free = m.max_mentees - m.mentees; if (free <= 0) { score -= 20; why.push('full'); } else score += free;
        var shared = (m.interviewed_at || []).filter(function (s) { return schools.indexOf(s) > -1; });
        if (shared.length) { score += 4 * shared.length; why.push('interviewed at ' + shared.join(', ')); }
        var overlap = 0; D.DAYS.forEach(function (d) { (m.availability[d[0]] || []).forEach(function (p) { if ((a.availability[d[0]] || []).indexOf(p) > -1) overlap++; }); });
        if (overlap) { score += Math.min(overlap, 6) * 0.7; why.push(overlap + ' shared free slot' + (overlap === 1 ? '' : 's')); }
        var str = (m.strengths || []).filter(function (s) { return help.some(function (h) { return h.indexOf(s.toLowerCase().split(' ')[0]) > -1; }); });
        if (str.length) { score += str.length; why.push('strong on ' + str.slice(0, 2).join(', ').toLowerCase()); }
        if (wantsPanel && m.mentor_kind === 'doctor') { score += 2; why.push('doctor, good for panels'); }
        return { m: m, score: score, why: why };
      }).sort(function (x, y) { return y.score - x.score; });
    }

    function openApplicant(id) {
      var a = st.admin.applicants.filter(function (x) { return x.id === id; })[0]; if (!a) return;
      var sug = suggestions(a);
      var row = function (k, v) { return v ? '<p><b>' + k + ':</b> ' + v + '</p>' : ''; };
      var inner = '<p class="si-muted">' + esc(a.email) + (a.phone ? ' &middot; ' + esc(a.phone) : '') + ' &middot; age ' + a.age + (a.pronouns ? ' &middot; ' + esc(a.pronouns) : '') + '</p>' +
        (a.age < 18 ? '<div class="si-callout si-hue--blue"><strong>Under 18</strong><p>Parent or guardian: ' + esc(a.guardian_name || '') + ', ' + esc(a.guardian_email || '') + (a.guardian_notified_at ? ' (emailed ' + U.fmtDate(a.guardian_notified_at) + ')' : ' (not emailed yet)') + '</p></div>' : '') +
        row('Applying as', esc(D.APPLICANT_TYPES[a.applicant_type] || '')) + row('School or university', esc(a.school_or_uni || '')) + row('Town', esc(a.town || '')) +
        row('Grades', (a.qualifications || []).map(function (q) { return esc(q.subject + ' ' + q.grade + ' (' + q.kind + ')'); }).join(', ')) + row('GCSEs', esc(a.gcse_summary || '')) +
        row('UCAT', a.ucat_score ? a.ucat_score + (a.ucat_sjt_band ? ', SJT band ' + a.ucat_sjt_band : '') : '') + row('Other tests', esc(a.other_tests || '')) +
        '<p><b>Schools:</b></p><ul class="si-ticks">' + (a.med_schools || []).map(function (s) { return '<li>' + esc(s.school) + ': ' + esc(s.status) + (s.interview_date ? ', ' + U.fmtDate(s.interview_date + 'T12:00:00') : '') + (s.format !== 'unknown' ? ', ' + esc(s.format) : '') + '</li>'; }).join('') + '</ul>' +
        row('Help with', (a.help_wanted || []).join(', ')) + row('Confidence', a.confidence ? a.confidence + '/5' : '') + row('Worries', esc(a.worries || '')) + row('Access needs', esc(a.access_needs || '')) +
        row('Experience', esc(a.experience || '')) + row('Statement themes', esc(a.statement_themes || '')) + row('Context', esc((a.wp_context || []).join(', '))) +
        row('Free', availText(a.availability) + (a.availability_note ? ' &middot; ' + esc(a.availability_note) : '')) + row('Heard about us', esc(a.how_heard || '')) +
        '<div class="si-grid2 si-mt"><div class="field"><label for="ap-status">Status</label><select id="ap-status">' + Object.keys(STATUS_LABEL).filter(function (k) { return k !== 'withdrawn'; }).map(function (k) { return '<option value="' + k + '"' + (a.status === k ? ' selected' : '') + '>' + STATUS_LABEL[k] + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="ap-mentor">Mentor</label><select id="ap-mentor"><option value="">No mentor</option>' + sug.map(function (s) { return '<option value="' + s.m.user_id + '"' + (a.mentor_id === s.m.user_id ? ' selected' : '') + '>' + esc(s.m.display_name) + ' (' + s.m.mentees + '/' + s.m.max_mentees + ')</option>'; }).join('') + '</select></div></div>' +
        (sug.length ? '<p class="si-small si-muted">Best matches: ' + sug.slice(0, 3).map(function (s) { return '<b>' + esc(s.m.display_name) + '</b>' + (s.why.length ? ' (' + esc(s.why.join('; ')) + ')' : ''); }).join(' &middot; ') + '</p>' : '<p class="si-small si-muted">No approved mentors yet.</p>') +
        '<label class="si-check"><input type="checkbox" id="ap-email" checked><span>Email them when I match a new mentor</span></label>' +
        '<div class="field"><label for="ap-notes">Coordinator notes (never shown to the applicant or mentor)</label><textarea id="ap-notes" rows="3" maxlength="2000">' + esc(a.committee_notes || '') + '</textarea></div>' +
        '<button type="button" class="si-link-btn" data-delete-applicant="' + a.id + '" style="color:var(--accent-red)">Delete this applicant\'s data</button>';
      modal(a.first_name + ' ' + a.last_name, inner, function (m) {
        var mentor = m.querySelector('#ap-mentor').value || null, changed = mentor !== (a.mentor_id || null);
        return rpc('si_admin_applicant', { p_id: a.id, p_status: m.querySelector('#ap-status').value, p_mentor: mentor, p_notes: m.querySelector('#ap-notes').value, p_set_mentor: changed }).then(function () {
          if (changed && mentor && m.querySelector('#ap-email').checked && window.supabaseClient.functions) {
            window.supabaseClient.functions.invoke('sankofa-interviews-email', { body: { action: 'matched', applicant_id: a.id } }).then(function () {}, function () {});
          }
          U.toast('Saved', 'ok'); return loadAdmin();
        });
      }, 'Save');
    }

    VIEWS['coord-mentors'] = function () {
      var list = st.admin.mentors;
      if (!list.length) return '<div class="si-empty"><h3>No mentors yet</h3><p>Share sankofa-interviews-hub.html with LACMS medical students. They run the programme, and doctors in the network can help with mock panels.</p></div>';
      return '<div class="si-cards">' + list.map(function (m) {
        var s = MENTOR_STATUS[m.status] || ['', ''];
        return '<article class="si-card"><div class="si-mentor-card"><div class="si-avatar si-avatar--sm">' + esc(m.display_name.charAt(0)) + '</div><div><h3 style="margin:0">' + esc(m.display_name) + '</h3><span class="si-small si-muted">' + [m.course_year || m.member_course || '', m.mentor_kind === 'doctor' ? 'Doctor' : 'Student'].filter(Boolean).map(esc).join(' &middot; ') + '</span></div></div>' +
          '<p class="si-mt"><span class="si-state si-state--' + s[1] + '">' + s[0] + '</span> <span class="si-small si-muted">' + m.mentees + '/' + m.max_mentees + ' mentees &middot; ' + m.open_slots + ' open times &middot; ' + m.done_slots + ' 1:1s done' + (m.rating ? ' &middot; &#9733; ' + m.rating : '') + '</span></p>' +
          '<p class="si-small">' + esc(m.email || '') + '</p>' + checksLine(m) +
          (m.interviewed_at && m.interviewed_at.length ? '<p class="si-small"><b>Interviewed at:</b> ' + esc(m.interviewed_at.join(', ')) + '</p>' : '') +
          (m.strengths && m.strengths.length ? '<div class="si-tags">' + m.strengths.map(function (x) { return '<span class="si-tag">' + esc(x) + '</span>'; }).join('') + '</div>' : '') +
          (m.motivation ? '<details class="si-topic"><summary>Why they want to mentor</summary><p>' + esc(m.motivation) + '</p></details>' : '') +
          '<p class="si-small si-muted">Code of conduct: ' + (m.code_of_conduct_at ? 'agreed ' + U.fmtDate(m.code_of_conduct_at, { year: 'numeric' }) : 'not yet') + '</p>' +
          '<div class="si-card-actions">' + (m.status !== 'approved' ? '<button type="button" class="btn btn-primary btn-sm" data-mentor-status="approved" data-id="' + m.user_id + '">Approve</button>' : '<button type="button" class="btn btn-outline btn-sm" data-mentor-status="paused" data-id="' + m.user_id + '">Pause</button>') +
          (m.status === 'pending' ? '<button type="button" class="si-link-btn" data-mentor-status="declined" data-id="' + m.user_id + '">Decline</button>' : '') +
          '<button type="button" class="si-link-btn" data-mentor-notes="' + m.user_id + '">Notes</button></div></article>';
      }).join('') + '</div>';
    };

    VIEWS['coord-sessions'] = function () {
      var list = st.admin.sessions;
      return '<div class="si-section-title"><h2>Group sessions</h2><button type="button" class="btn btn-primary btn-sm" data-new-session>New session</button></div>' +
        '<p class="si-small si-muted">Suggested rhythm in interview season: a mock MMI circuit every week, a themed workshop every week (rotating ethics, NHS and hot topics, role-play, teamwork and reflection, data tasks), and a debrief after busy interview weeks. Check "When people are free" on the Coordinate tab before picking a time.</p>' +
        (list.length ? '<div class="si-list">' + list.map(function (s) {
          var t = D.SESSION_TYPES[s.kind] || {};
          return '<div class="si-item si-hue--' + (t.hue || 'gold') + '"><span class="si-date-chip"><b>' + new Date(s.starts_at).toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'Europe/London' }) + '</b><small>' + new Date(s.starts_at).toLocaleDateString('en-GB', { month: 'short', timeZone: 'Europe/London' }) + '</small></span>' +
            '<div class="si-item-body"><span class="si-tag">' + esc(t.short || s.kind) + '</span>' + (s.cancelled ? ' <span class="si-state si-state--bad">Cancelled</span>' : '') + '<p class="si-item-title">' + esc(s.title) + '</p>' +
            '<p class="si-item-meta">' + U.fmtDate(s.starts_at) + ', ' + U.fmtTime(s.starts_at) + ' &middot; ' + s.booked + '/' + s.capacity + ' booked &middot; mentors: ' + (s.facilitators.length ? esc(s.facilitators.join(', ')) : 'none yet') + ' (' + s.facilitators_needed + ' needed)' + (s.rating ? ' &middot; &#9733; ' + s.rating : '') + '</p>' +
            (s.attendees.length ? '<p class="si-item-meta">' + s.attendees.map(function (x) { return '<label class="si-small" style="margin-right:0.7rem"><input type="checkbox" data-attend="' + s.id + '" data-app="' + x.id + '"' + (x.attended ? ' checked' : '') + '> ' + esc(x.name) + '</label>'; }).join('') + '</p>' : '') + '</div>' +
            '<div class="si-item-actions"><button type="button" class="btn btn-outline btn-sm" data-edit-session="' + s.id + '">Edit</button></div></div>';
        }).join('') + '</div>' : '<p class="si-muted">No sessions yet.</p>');
    };

    function sessionForm(s) {
      s = s || { kind: 'mock_mmi', duration_min: 75, capacity: 6, facilitators_needed: 6, audience: 'all' };
      var local = s.starts_at ? new Date(new Date(s.starts_at).getTime() - new Date(s.starts_at).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
      var inner = '<div class="si-grid2"><div class="field"><label for="se-kind">Type</label><select id="se-kind">' + Object.keys(D.SESSION_TYPES).filter(function (k) { return k !== 'one_to_one'; }).map(function (k) { return '<option value="' + k + '"' + (s.kind === k ? ' selected' : '') + '>' + D.SESSION_TYPES[k].label + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="se-title">Title</label><input id="se-title" maxlength="100" value="' + esc(s.title || '') + '" placeholder="e.g. Mock MMI circuit: ethics and role-play"></div>' +
        '<div class="field"><label for="se-when">Starts (UK time)</label><input id="se-when" type="datetime-local" value="' + local + '"></div>' +
        '<div class="field"><label for="se-len">Length (minutes)</label><input id="se-len" type="number" min="15" max="240" value="' + s.duration_min + '"></div>' +
        '<div class="field"><label for="se-cap">Applicant places</label><input id="se-cap" type="number" min="1" max="200" value="' + s.capacity + '"></div>' +
        '<div class="field"><label for="se-fac">Mentors needed</label><input id="se-fac" type="number" min="0" max="30" value="' + s.facilitators_needed + '"></div>' +
        '<div class="field"><label for="se-aud">Who can book</label><select id="se-aud"><option value="all"' + (s.audience === 'all' ? ' selected' : '') + '>Everyone confirmed</option><option value="interview_soon"' + (s.audience === 'interview_soon' ? ' selected' : '') + '>Interview within 4 weeks</option><option value="matched"' + (s.audience === 'matched' ? ' selected' : '') + '>Matched applicants</option></select></div>' +
        '<div class="field"><label for="se-loc">Where</label><input id="se-loc" maxlength="120" value="' + esc(s.location || 'Online') + '"></div></div>' +
        '<div class="field"><label for="se-url">Meeting link (shown only to people who booked)</label><input id="se-url" type="url" maxlength="500" value="' + esc(s.join_url || '') + '" placeholder="https://"></div>' +
        '<div class="field"><label for="se-desc">Description</label><textarea id="se-desc" rows="3" maxlength="1000">' + esc(s.description || D.SESSION_TYPES[s.kind].desc) + '</textarea></div>' +
        (s.id ? '<label class="si-check"><input type="checkbox" id="se-cancel"' + (s.cancelled ? ' checked' : '') + '><span>Cancelled</span></label><button type="button" class="si-link-btn" data-delete-session="' + s.id + '" style="color:var(--accent-red)">Delete session</button>' : '');
      modal(s.id ? 'Edit session' : 'New group session', inner, function (m) {
        var when = m.querySelector('#se-when').value; if (!when) throw new Error('Pick a date and time.');
        var title = m.querySelector('#se-title').value.trim() || D.SESSION_TYPES[m.querySelector('#se-kind').value].label;
        return rpc('si_admin_session_save', { p: { id: s.id || '', kind: m.querySelector('#se-kind').value, title: title, starts_at: new Date(when).toISOString(), duration_min: m.querySelector('#se-len').value,
          capacity: m.querySelector('#se-cap').value, facilitators_needed: m.querySelector('#se-fac').value, audience: m.querySelector('#se-aud').value, location: m.querySelector('#se-loc').value,
          join_url: m.querySelector('#se-url').value, description: m.querySelector('#se-desc').value, cancelled: !!(m.querySelector('#se-cancel') && m.querySelector('#se-cancel').checked) } })
          .then(function () { U.toast('Session saved', 'ok'); return loadAdmin(); });
      }, 'Save session');
    }

    VIEWS['coord-concerns'] = function () {
      var list = st.admin.concerns;
      var html = '<p class="si-muted">Concerns from applicants and mentors. Act on anything about someone\'s safety the same day, following LACMS\'s safeguarding procedure.</p>';
      html += list.length ? '<div class="si-list">' + list.map(function (c) {
        return '<div class="si-item"><div class="si-item-body"><span class="si-state si-state--' + (c.status === 'open' ? 'bad' : 'ok') + '">' + (c.status === 'open' ? 'Open' : 'Handled') + '</span> <span class="si-small si-muted">' + U.fmtDate(c.created_at, { year: 'numeric' }) + ' ' + U.fmtTime(c.created_at) + ' &middot; from ' + (c.raised_by === 'applicant' ? 'applicant ' + esc(c.applicant_name || '') : 'mentor ' + esc(c.mentor_name || '')) + (c.raised_by === 'mentor' && c.applicant_name ? ' about ' + esc(c.applicant_name) : '') + (c.raised_by === 'applicant' && c.mentor_name ? ' (mentor: ' + esc(c.mentor_name) + ')' : '') + '</span>' +
          (c.about ? '<p class="si-item-title">' + esc(c.about) + '</p>' : '') + '<p style="white-space:pre-line">' + esc(c.message) + '</p>' + (c.handled_note ? '<p class="si-small si-muted">Handled: ' + esc(c.handled_note) + '</p>' : '') + '</div>' +
          (c.status === 'open' ? '<div class="si-item-actions"><button type="button" class="btn btn-outline btn-sm" data-handle="' + c.id + '">Mark handled</button></div>' : '') + '</div>';
      }).join('') + '</div>' : '<p class="si-muted">No concerns raised.</p>';
      if (st.admin.ratings.length) html += '<div class="si-section-title"><h2>Session ratings</h2></div><div class="si-list">' + st.admin.ratings.slice(0, 30).map(function (r) {
        return '<div class="si-item"><div class="si-item-body"><p class="si-item-title">' + '&#9733;'.repeat(r.rating) + ' <span class="si-small si-muted">' + esc(r.session || ('1 to 1 with ' + (r.mentor || ''))) + '</span></p>' + (r.comment ? '<p class="si-small">' + esc(r.comment) + '</p>' : '') + '</div></div>';
      }).join('') + '</div>';
      return html;
    };

    VIEWS['coord-settings'] = function () {
      var S = st.admin.settings;
      return '<form class="si-card" data-settings-form><h3>Programme settings</h3>' +
        '<label class="si-check"><input type="checkbox" name="applicant_registration_open"' + (S.applicant_registration_open ? ' checked' : '') + '><span><b>Applicant registration open</b><br><span class="si-small si-muted">Work through "Before opening to the public" first.</span></span></label>' +
        '<label class="si-check"><input type="checkbox" name="mentor_signups_open"' + (S.mentor_signups_open ? ' checked' : '') + '><span><b>Mentor sign-ups open</b></span></label>' +
        '<div class="si-grid2"><div class="field"><label for="st-cycle">Cycle</label><input id="st-cycle" name="cycle_label" maxlength="40" value="' + esc(S.cycle_label) + '"></div>' +
        '<div class="field"><label for="st-safe">Safeguarding contact shown to applicants and mentors</label><input id="st-safe" name="safeguarding_contact" maxlength="200" value="' + esc(S.safeguarding_contact || '') + '" placeholder="e.g. Name, safeguarding lead, email"></div></div>' +
        '<div class="field"><label for="st-notice">Notice on the public page (optional)</label><textarea id="st-notice" name="public_notice" maxlength="400" rows="2">' + esc(S.public_notice || '') + '</textarea></div>' +
        '<div class="si-card-actions"><button type="submit" class="btn btn-primary">Save settings</button></div></form>' +
        '<div class="si-card si-mt"><h3>Links to share</h3><p><b>Applicants:</b> lincolnacms.uk/sankofa-interviews.html</p><p><b>Mentors:</b> lincolnacms.uk/sankofa-interviews-hub.html</p></div>';
    };

    // ---------------------------------------------------------------- modal + actions
    function modal(title, inner, onOk, okLabel) {
      var m = document.createElement('div');
      m.className = 'si-modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', title);
      m.innerHTML = '<div class="si-modal-box"><h2>' + esc(title) + '</h2>' + inner + '<p class="si-form-error" data-modal-err role="alert"></p><div class="si-modal-actions"><button type="button" class="btn btn-outline" data-close>Close</button>' +
        (onOk ? '<button type="button" class="btn btn-primary" data-ok>' + esc(okLabel || 'Save') + '</button>' : '') + '</div></div>';
      document.body.appendChild(m);
      var prev = document.activeElement;
      m.close = function () { m.remove(); if (prev && prev.focus) prev.focus(); };
      m.addEventListener('click', function (e) { if (e.target === m || e.target.closest('[data-close]')) m.close(); });
      m.addEventListener('keydown', function (e) { if (e.key === 'Escape') m.close(); });
      var ok = m.querySelector('[data-ok]');
      if (ok) ok.addEventListener('click', function () {
        ok.disabled = true;
        Promise.resolve().then(function () { return onOk(m); }).then(function () { m.close(); }, function (e) { ok.disabled = false; m.querySelector('[data-modal-err]').textContent = U.errMsg(e); });
      });
      m.addEventListener('click', function (e) { delegate(e, m); });
      var f = m.querySelector('input, select, textarea, [data-ok]'); if (f) f.focus();
      return m;
    }

    function celebrate(badges) {
      if (!badges || !badges.length) return;
      var b = badges[0], el = document.createElement('div');
      el.className = 'si-badge-pop';
      el.innerHTML = '<div><i aria-hidden="true">' + esc(b.icon) + '</i><span class="eyebrow">New Sankofa badge</span><h2 style="font-family:var(--font-display);margin:0.4rem 0">' + esc(b.name) + '</h2><p class="si-muted">' + esc(b.description) + '</p><button type="button" class="btn btn-primary">Lovely</button></div>';
      document.body.appendChild(el);
      el.addEventListener('click', function (e) { if (e.target === el || e.target.closest('button')) el.remove(); });
    }

    function feedbackModal(appId, slotId, sessionId) {
      var name = '';
      (st.me.mentees || []).forEach(function (a) { if (a.id === appId) name = a.name; });
      (st.me.sessions || []).forEach(function (s) { (s.attendees || []).forEach(function (a) { if (a.id === appId) name = a.name; }); });
      (st.me.slots || []).forEach(function (s) { if (s.applicant_id === appId) name = s.applicant; });
      var inner = '<p class="si-muted">For ' + esc(name || 'this applicant') + '. They\'ll see this in their portal, with your name.</p>' +
        '<div class="field"><label for="fb-st">Station or topic</label><input id="fb-st" maxlength="100" list="fb-st-list" placeholder="e.g. Ethics: confidentiality"><datalist id="fb-st-list">' + D.STATION_CATS.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist></div>' +
        '<div class="si-fb-scorer">' + D.DOMAINS.map(function (d) {
          return '<div class="field"><label>' + d.label + '</label><div class="si-scale" data-score="' + d.id + '">' + [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" class="si-scale-btn" data-n="' + n + '">' + n + '</button>'; }).join('') + '</div></div>';
        }).join('') + '</div>' +
        '<div class="field"><label for="fb-good">What went well</label><textarea id="fb-good" rows="3" maxlength="1500"></textarea></div>' +
        '<div class="field"><label for="fb-next">What to work on</label><textarea id="fb-next" rows="3" maxlength="1500"></textarea></div>';
      var m = modal('Write feedback', inner, function (mm) {
        var scores = {};
        mm.querySelectorAll('[data-score]').forEach(function (g) { var on = g.querySelector('.is-on'); if (on) scores[g.getAttribute('data-score')] = on.getAttribute('data-n'); });
        return rpc('si_mentor_feedback', { p_applicant: appId, p_slot: slotId || null, p_session: sessionId || null, p_station: mm.querySelector('#fb-st').value, p_scores: scores,
          p_went_well: mm.querySelector('#fb-good').value, p_work_on: mm.querySelector('#fb-next').value }).then(function (badges) { U.toast('Feedback sent', 'ok'); celebrate(badges); return load(); });
      }, 'Send feedback');
      m.addEventListener('click', function (e) {
        var b = e.target.closest('[data-score] .si-scale-btn'); if (!b) return;
        b.parentNode.querySelectorAll('.si-scale-btn').forEach(function (x) { x.classList.toggle('is-on', x === b); });
      });
    }

    function delegate(e, scope) {
      var b = e.target.closest('button, tr[data-applicant]'); if (!b) return;
      if (b.hasAttribute('data-view')) { st.view = b.getAttribute('data-view'); if (scope.close) scope.close(); render(); return; }
      if (b.hasAttribute('data-applicant')) { openApplicant(b.getAttribute('data-applicant')); return; }
      if (b.hasAttribute('data-feedback')) { feedbackModal(b.getAttribute('data-feedback'), b.getAttribute('data-slot'), b.getAttribute('data-session')); return; }
      if (b.hasAttribute('data-volunteer')) { b.disabled = true; rpc('si_mentor_volunteer', { p_session: b.getAttribute('data-volunteer'), p_on: b.getAttribute('data-on') === '1' }).then(function () { U.toast(b.getAttribute('data-on') === '1' ? 'Thank you! You\'re on the team.' : 'Done', 'ok'); return load(); }, function (er) { b.disabled = false; U.toast(U.errMsg(er), 'err'); }); return; }
      if (b.hasAttribute('data-slot-status')) {
        var stt = b.getAttribute('data-slot-status');
        rpc('si_mentor_slot_set', { p_id: b.getAttribute('data-id'), p_status: stt, p_join_url: null }).then(function (badges) { U.toast(stt === 'cancelled' ? 'Removed' : 'Updated', 'ok'); celebrate(badges); return load(); }, function (er) { U.toast(U.errMsg(er), 'err'); });
        return;
      }
      if (b.hasAttribute('data-slot-link')) {
        var sid = b.getAttribute('data-slot-link');
        modal('Meeting link', '<div class="field"><label for="sl-url">Link</label><input id="sl-url" type="url" placeholder="https://" maxlength="500"></div>', function (m) {
          var u = m.querySelector('#sl-url').value.trim(); if (!/^https:\/\//.test(u)) throw new Error('Links must start with https://');
          return rpc('si_mentor_slot_set', { p_id: sid, p_status: 'keep', p_join_url: u }).then(load);
        });
        return;
      }
      if (b.hasAttribute('data-concern')) {
        var aid = b.getAttribute('data-concern');
        modal('Raise a concern', '<p class="si-muted">Only coordinators see this. If someone is in immediate danger, call 999 first.</p>' + (st.me.safeguarding_contact ? '<p class="si-small">Safeguarding contact: ' + esc(st.me.safeguarding_contact) + '</p>' : '') +
          '<div class="field"><label for="cc-msg">What happened, and when?</label><textarea id="cc-msg" rows="5" maxlength="3000"></textarea></div>', function (m) {
          var msg = m.querySelector('#cc-msg').value.trim(); if (msg.length < 5) throw new Error('Please tell us a little more.');
          return rpc('si_mentor_concern', { p_applicant: aid, p_about: 'From a mentor', p_message: msg }).then(function () { U.toast('Sent to the coordinators', 'ok'); });
        }, 'Send');
        return;
      }
      if (b.hasAttribute('data-mentor-status') && b.getAttribute('data-mentor-status') === 'approved') {
        var who = ((st.admin && st.admin.mentors) || []).filter(function (x) { return x.user_id === b.getAttribute('data-id'); })[0];
        if (who && !isMedStudent(who) && !window.confirm(who.display_name + (who.mentor_kind === 'doctor' ? ' is a doctor' : ' isn\'t a medical student') + '. Their DBS check isn\'t covered by a medical course. Approve only once the committee has confirmed their checks. Approve now?')) return;
      }
      if (b.hasAttribute('data-mentor-status')) { rpc('si_admin_mentor', { p_user: b.getAttribute('data-id'), p_status: b.getAttribute('data-mentor-status'), p_notes: null, p_max: null }).then(function () { U.toast('Updated', 'ok'); return loadAdmin(); }, function (er) { U.toast(U.errMsg(er), 'err'); }); return; }
      if (b.hasAttribute('data-mentor-notes')) {
        var mt = mentorById(b.getAttribute('data-mentor-notes'));
        modal('Notes on ' + mt.display_name, '<div class="field"><label for="mn">Coordinator notes (for example checks done, training)</label><textarea id="mn" rows="5" maxlength="2000">' + esc(mt.committee_notes || '') + '</textarea></div>' +
          '<div class="field"><label for="mx">Maximum mentees</label><select id="mx">' + [1, 2, 3, 4, 5].map(function (n) { return '<option' + (mt.max_mentees === n ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></div>', function (m) {
          return rpc('si_admin_mentor', { p_user: mt.user_id, p_status: null, p_notes: m.querySelector('#mn').value, p_max: +m.querySelector('#mx').value }).then(loadAdmin);
        });
        return;
      }
      if (b.hasAttribute('data-new-session')) { sessionForm(); return; }
      if (b.hasAttribute('data-edit-session')) { sessionForm(st.admin.sessions.filter(function (s) { return s.id === b.getAttribute('data-edit-session'); })[0]); return; }
      if (b.hasAttribute('data-delete-session')) { if (window.confirm('Delete this session and its bookings?')) rpc('si_admin_session_delete', { p_id: b.getAttribute('data-delete-session') }).then(function () { if (scope.close) scope.close(); return loadAdmin(); }); return; }
      if (b.hasAttribute('data-delete-applicant')) { if (window.confirm('Delete everything about this applicant? This can\'t be undone.')) rpc('si_admin_delete_applicant', { p_id: b.getAttribute('data-delete-applicant') }).then(function () { if (scope.close) scope.close(); U.toast('Deleted', 'ok'); return loadAdmin(); }); return; }
      if (b.hasAttribute('data-handle')) {
        var cid = b.getAttribute('data-handle');
        modal('Mark as handled', '<div class="field"><label for="hn">What was done</label><textarea id="hn" rows="4" maxlength="2000"></textarea></div>', function (m) { return rpc('si_admin_concern', { p_id: cid, p_note: m.querySelector('#hn').value }).then(loadAdmin); });
        return;
      }
      if (b.hasAttribute('data-export-csv')) { exportCsv(); return; }
      var chip = b.closest('[data-chips] .si-chip');
      if (chip) { chip.classList.toggle('is-on'); chip.setAttribute('aria-pressed', chip.classList.contains('is-on')); }
    }

    function exportCsv() {
      var cols = ['first_name', 'last_name', 'email', 'phone', 'age', 'applicant_type', 'status', 'next_interview', 'schools', 'mentor', 'sessions_booked', 'slots_booked', 'created_at'];
      var rows = st.admin.applicants.map(function (a) {
        var m = a.mentor_id ? mentorById(a.mentor_id) : null;
        var o = Object.assign({}, a, { schools: (a.med_schools || []).map(function (s) { return s.school + ':' + s.status; }).join('; '), mentor: m ? m.display_name : '' });
        return cols.map(function (c) { var v = o[c] == null ? '' : String(o[c]); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }).join(',');
      });
      var blob = new Blob([cols.join(',') + '\n' + rows.join('\n')], { type: 'text/csv' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'sankofa-interviews-applicants.csv'; a.click();
    }

    host.addEventListener('click', function (e) { delegate(e, {}); });
    host.addEventListener('keydown', function (e) { var tr = e.target.closest('tr[data-applicant]'); if (tr && e.key === 'Enter') openApplicant(tr.getAttribute('data-applicant')); });
    host.addEventListener('input', function (e) { var f = e.target.getAttribute('data-filter'); if (f === 'q') { st.filter.q = e.target.value; clearTimeout(st.qt); st.qt = setTimeout(function () { render(); var i = host.querySelector('[data-filter="q"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); } });
    host.addEventListener('change', function (e) {
      var f = e.target.getAttribute('data-filter'); if (f && f !== 'q') { st.filter[f] = e.target.value; render(); return; }
      if (e.target.hasAttribute('data-attend')) rpc('si_admin_attendance', { p_session: e.target.getAttribute('data-attend'), p_applicant: e.target.getAttribute('data-app'), p_attended: e.target.checked }).then(function () { U.toast('Attendance saved', 'ok'); });
    });
    host.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target, btn = f.querySelector('[type="submit"]');
      if (f.matches('[data-mentor-form]')) {
        var p = {};
        f.querySelectorAll('[name]').forEach(function (el) { p[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
        f.querySelectorAll('[data-chips]').forEach(function (g) { p[g.getAttribute('data-chips')] = Array.prototype.map.call(g.querySelectorAll('.is-on'), function (x) { return x.getAttribute('data-v'); }); });
        p.availability = st.avail ? st.avail.get() : {};
        btn.disabled = true;
        rpc('si_mentor_save', { p: p }).then(function () { U.toast(st.me.mentor ? 'Profile saved' : 'Thank you for signing up!', 'ok'); return load(); }, function (er) { btn.disabled = false; U.toast(U.errMsg(er), 'err'); });
      }
      if (f.matches('[data-slot-form]')) {
        var when = f.querySelector('#s-when').value; if (!when) return;
        var start = new Date(when), reps = f.querySelector('#s-repeat').checked ? 4 : 1, url = f.querySelector('#s-url').value.trim();
        if (url && !/^https:\/\//.test(url)) { U.toast('Links must start with https://', 'err'); return; }
        btn.disabled = true;
        var chain = Promise.resolve(), made = 0;
        for (var i = 0; i < reps; i++) (function (k) {
          chain = chain.then(function () {
            return rpc('si_mentor_slot_add', { p_starts: new Date(start.getTime() + k * 7 * 86400000).toISOString(), p_duration: +f.querySelector('#s-len').value, p_focus: f.querySelector('#s-focus').value, p_join_url: url || null }).then(function () { made++; });
          });
        })(i);
        chain.then(function () { U.toast(made === 1 ? 'Time added' : made + ' times added', 'ok'); return load(); }, function (er) { btn.disabled = false; U.toast((made ? made + ' added, then: ' : '') + U.errMsg(er), 'err'); if (made) load(); });
      }
      if (f.matches('[data-settings-form]')) {
        var s = {};
        f.querySelectorAll('[name]').forEach(function (el) { s[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
        if (s.applicant_registration_open && !st.admin.settings.applicant_registration_open && !window.confirm('Open registration to the public? Make sure the committee has worked through "Before opening to the public".')) return;
        rpc('si_admin_settings', { p: s }).then(function () { U.toast('Settings saved', 'ok'); return loadAdmin(); }, function (er) { U.toast(U.errMsg(er), 'err'); });
      }
    });
  }

  window.lacmsSankofaInterviews = { mount: mount };

  document.addEventListener('DOMContentLoaded', function () {
    var host = document.querySelector('[data-si-hub]');
    if (host) mount(host);
  });
})();
