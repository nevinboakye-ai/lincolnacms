// Sankofa Interview Mentorship: the public page (sankofa-interviews.html). Programme info, the live session list, a practice
// station, school facts, and the registration form. Needs js/sankofa-interviews-data.js and js/supabase-client.js.
(function () {
  'use strict';
  var D = window.SI_DATA, U = window.SI_UTIL, esc = U.esc;
  var sb = window.supabaseClient || null;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var info = null;

  function $(sel, root) { return (root || document).querySelector(sel); }

  // ------------------------------------------------------------------ hero circuit
  function circuit() {
    var svg = $('.si-circuit'); if (!svg) return;
    var names = ['Motivation', 'Ethics', 'Role-play', 'The NHS', 'Teamwork', 'Data task', 'Reflection'];
    var g = svg.querySelector('.si-circuit-stations'), cx = 200, cy = 200, r = 150, out = '';
    names.forEach(function (n, i) {
      var a = -Math.PI / 2 + i * 2 * Math.PI / names.length;
      out += '<g class="si-circuit-st" data-i="' + i + '" transform="translate(' + (cx + r * Math.cos(a)).toFixed(1) + ' ' + (cy + r * Math.sin(a)).toFixed(1) + ')">' +
        '<circle r="17"/><text text-anchor="middle" dy="5">' + (i + 1) + '</text></g>';
    });
    g.innerHTML = out;
    var runner = svg.querySelector('.si-circuit-runner'), prog = svg.querySelector('.si-circuit-progress');
    var label = svg.querySelector('[data-si-circuit-label]'), num = svg.querySelector('[data-si-circuit-n]'), timer = svg.querySelector('[data-si-circuit-timer]');
    var C = 2 * Math.PI * r; prog.style.strokeDasharray = C;
    var per = 2600, start = performance.now(), last = -1;
    function frame(t) {
      var total = per * names.length, e = (t - start) % total, i = Math.floor(e / per), f = (e % per) / per;
      var hold = f < 0.7 ? 0 : (f - 0.7) / 0.3; // pause at each station, then travel
      var ease = hold * hold * (3 - 2 * hold);
      var a = -Math.PI / 2 + (i + ease) * 2 * Math.PI / names.length;
      runner.setAttribute('transform', 'translate(' + (cx + r * Math.cos(a)).toFixed(1) + ' ' + (cy + r * Math.sin(a)).toFixed(1) + ')');
      prog.style.strokeDashoffset = C * (1 - (i + ease) / names.length);
      if (i !== last) {
        last = i;
        label.textContent = names[i]; num.textContent = i + 1;
        svg.querySelectorAll('.si-circuit-st').forEach(function (n, k) { n.classList.toggle('is-on', k === i); n.classList.toggle('is-done', k < i); });
      }
      var secs = Math.max(0, Math.round(420 * (1 - Math.min(f / 0.7, 1))));
      timer.textContent = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
      if (!reduced) requestAnimationFrame(frame);
    }
    if (reduced) { frame(start + per * 0.2); return; }
    requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------------ static sections
  function journey() {
    var ol = $('[data-si-journey]'); if (!ol) return;
    ol.innerHTML = D.JOURNEY.map(function (j, i) {
      return '<li class="si-journey-step" data-si-reveal style="--i:' + i + '"><span class="si-journey-n">' + (i + 1) + '</span>' +
        '<div><span class="si-journey-when">' + esc(j.when) + '</span><h3>' + esc(j.title) + '</h3><p>' + esc(j.text) + '</p></div></li>';
    }).join('');
  }

  var TYPE_ICONS = {
    briefing: '<path d="M4 5h16v11H8l-4 4z"/>',
    mock_mmi: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="4" r="1.6"/><circle cx="19" cy="15" r="1.6"/><circle cx="5" cy="15" r="1.6"/>',
    workshop: '<path d="M3 7h18M6 7v12M18 7v12M3 19h18"/><path d="M9 3h6v4H9z"/>',
    panel_mock: '<circle cx="7" cy="9" r="3"/><circle cx="17" cy="9" r="3"/><path d="M2 20c0-3 2.2-5 5-5s5 2 5 5M12 20c0-3 2.2-5 5-5s5 2 5 5"/>',
    one_to_one: '<circle cx="8" cy="8" r="3.2"/><circle cx="16" cy="8" r="3.2"/><path d="M3 20c0-3 2.3-5 5-5h8c2.7 0 5 2 5 5"/>',
    debrief: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    offers: '<path d="M4 4h16v6l-8 5-8-5z"/><path d="M4 10v10h16V10"/>'
  };
  function types() {
    var g = $('[data-si-types]'); if (!g) return;
    g.innerHTML = Object.keys(D.SESSION_TYPES).map(function (k, i) {
      var t = D.SESSION_TYPES[k];
      return '<article class="si-type si-hue--' + t.hue + '" data-si-reveal style="--i:' + i + '">' +
        '<span class="si-type-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + TYPE_ICONS[k] + '</svg></span>' +
        '<h3>' + esc(t.label) + '</h3><p>' + esc(t.desc) + '</p>' +
        '<div class="si-type-meta"><span>' + esc(t.who) + '</span><span>' + esc(t.len) + '</span></div></article>';
    }).join('');
  }

  function knowledge() {
    document.querySelectorAll('[data-si-checked]').forEach(function (el) { el.textContent = D.CHECKED; });
    var s = $('[data-si-schools]');
    if (s) s.innerHTML = Object.keys(D.SCHOOL_FACTS).map(function (name, i) {
      var f = D.SCHOOL_FACTS[name];
      return '<details class="si-school"' + (i === 0 ? ' open' : '') + '><summary><b>' + esc(name) + '</b><span>' + esc(f.format) + '</span></summary>' +
        '<ul>' + f.points.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>' +
        '<a class="si-source" href="' + esc(f.source) + '" target="_blank" rel="noopener">Source: ' + esc(name) + ' admissions</a></details>';
    }).join('') + '<p class="si-small si-muted">Applied somewhere else? Your mentor will go through your school\'s format with you.</p>';
    var d = $('[data-si-dates]');
    if (d) d.innerHTML = D.KEY_DATES.map(function (k) {
      var days = U.daysUntil(k.date), past = days < 0;
      return '<li class="' + (past ? 'is-past' : '') + '"><span class="si-date-chip"><b>' + new Date(k.date + 'T12:00:00').getDate() + '</b><small>' +
        new Date(k.date + 'T12:00:00').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) + '</small></span><div><p>' + esc(k.label) + '</p>' +
        '<a class="si-source" href="' + esc(k.source) + '" target="_blank" rel="noopener">Source</a>' + (past ? '' : ' <span class="si-muted si-small">in ' + days + ' days</span>') + '</div></li>';
    }).join('');
    var t = $('[data-si-topics]');
    if (t) t.innerHTML = D.HOT_TOPICS.map(function (h) {
      return '<details class="si-topic"><summary>' + esc(h.title) + '</summary><p>' + esc(h.text) + '</p><a class="si-source" href="' + esc(h.source) + '" target="_blank" rel="noopener">Read the source</a> <span class="si-small si-muted">Checked ' + D.CHECKED + '</span></details>';
    }).join('');
  }

  // ------------------------------------------------------------------ live info
  function countUp(el, n) {
    if (reduced || !n) { el.textContent = n; return; }
    var t0 = performance.now();
    (function step(t) { var f = Math.min((t - t0) / 900, 1); el.textContent = Math.round(n * (1 - Math.pow(1 - f, 3))); if (f < 1) requestAnimationFrame(step); })(t0);
  }
  function loadInfo() {
    if (!sb) { renderForm(); return; }
    sb.rpc('si_public_info').then(function (r) {
      if (r.error) { renderForm(); return; }
      info = r.data || {};
      var st = $('[data-si-status]'), stt = $('[data-si-status-text]');
      if (st) st.classList.add(info.registration_open ? 'is-open' : 'is-soon');
      if (stt) stt.textContent = info.registration_open ? 'Registration open for ' + info.cycle : 'Registration opens soon for ' + info.cycle;
      document.querySelectorAll('[data-si-count="mentors"]').forEach(function (el) { if (info.mentors) countUp(el, info.mentors); else el.textContent = 'LACMS'; });
      var notice = $('[data-si-notice]');
      if (notice && info.notice) { notice.textContent = info.notice; notice.hidden = false; }
      var up = $('[data-si-upcoming]');
      if (up && info.sessions && info.sessions.length) {
        up.innerHTML = info.sessions.slice(0, 8).map(function (s) {
          var t = D.SESSION_TYPES[s.kind] || {};
          return '<div class="si-up si-hue--' + (t.hue || 'gold') + '"><span class="si-date-chip"><b>' + new Date(s.starts_at).toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'Europe/London' }) + '</b><small>' +
            new Date(s.starts_at).toLocaleDateString('en-GB', { month: 'short', timeZone: 'Europe/London' }) + '</small></span>' +
            '<div><span class="si-tag">' + esc(t.short || s.kind) + '</span><p class="si-up-title">' + esc(s.title) + '</p><p class="si-small si-muted">' + U.fmtDate(s.starts_at) + ', ' + U.fmtTime(s.starts_at) + ' &middot; ' + s.duration_min + ' min &middot; ' +
            (s.spaces > 0 ? s.spaces + ' place' + (s.spaces === 1 ? '' : 's') + ' left' : 'Full') + '</p></div></div>';
        }).join('');
      }
      renderForm();
    }, function () { renderForm(); });
  }

  // ------------------------------------------------------------------ registration form
  var STEPS = ['About you', 'Grades', 'Schools', 'Support', 'Availability', 'Check and send'];
  var DRAFT_KEY = 'si-register-draft';
  var form = { step: 0, data: { qualifications: [{ subject: '', level: 'A level', grade: '', kind: 'predicted' }], med_schools: [{ school: '', status: 'applied', format: 'unknown' }], help_wanted: [], wp_context: [], availability: {} } };
  try { var saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); if (saved && saved.data) form = saved; } catch (e) { /* ignore */ }
  function saveDraft() { try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(form)); } catch (e) { /* ignore */ } }
  var availEl = null;

  function age(dob) {
    if (!dob) return null;
    var b = new Date(dob + 'T00:00:00'), n = new Date();
    var a = n.getFullYear() - b.getFullYear();
    if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
    return a;
  }
  function field(name, label, opts) {
    opts = opts || {};
    var v = form.data[name] == null ? '' : form.data[name];
    var id = 'si-f-' + name, req = opts.req ? ' required' : '';
    var input;
    if (opts.type === 'textarea') input = '<textarea id="' + id + '" name="' + name + '" maxlength="' + (opts.max || 1000) + '" rows="' + (opts.rows || 3) + '" placeholder="' + esc(opts.ph || '') + '"' + req + '>' + esc(v) + '</textarea>';
    else if (opts.type === 'select') input = '<select id="' + id + '" name="' + name + '"' + req + '><option value="">Choose...</option>' + opts.options.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(v) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
    else input = '<input id="' + id + '" name="' + name + '" type="' + (opts.type || 'text') + '" value="' + esc(v) + '"' + (opts.max ? ' maxlength="' + opts.max + '"' : '') + (opts.min != null ? ' min="' + opts.min + '"' : '') + (opts.maxv != null ? ' max="' + opts.maxv + '"' : '') + (opts.ac ? ' autocomplete="' + opts.ac + '"' : '') + ' placeholder="' + esc(opts.ph || '') + '"' + req + '>';
    return '<div class="field' + (opts.wide ? ' si-wide' : '') + '"><label for="' + id + '">' + esc(label) + (opts.req ? ' <span class="si-req" aria-hidden="true">*</span>' : ' <span class="si-opt">optional</span>') + '</label>' +
      (opts.hint ? '<span class="hint">' + esc(opts.hint) + '</span>' : '') + input + '</div>';
  }
  function chips(name, list, max) {
    var cur = form.data[name] || [];
    return '<div class="si-chips" data-chips="' + name + '"' + (max ? ' data-max="' + max + '"' : '') + '>' + list.map(function (c) {
      var id = typeof c === 'string' ? c : c.id, lab = typeof c === 'string' ? c : c.label, on = cur.indexOf(id) > -1;
      return '<button type="button" class="si-chip' + (on ? ' is-on' : '') + '" aria-pressed="' + on + '" data-v="' + esc(id) + '">' + esc(lab) + '</button>';
    }).join('') + '</div>';
  }

  function stepHtml() {
    var d = form.data, a = age(d.date_of_birth);
    switch (form.step) {
      case 0: return '<div class="si-grid2">' +
        field('first_name', 'First name', { req: true, max: 60, ac: 'given-name' }) + field('last_name', 'Last name', { req: true, max: 60, ac: 'family-name' }) +
        field('email', 'Email', { req: true, type: 'email', max: 200, ac: 'email', hint: 'We\'ll send your private portal link here.' }) +
        field('phone', 'Mobile', { type: 'tel', max: 30, ac: 'tel', hint: 'Only coordinators see this, for urgent changes.' }) +
        field('date_of_birth', 'Date of birth', { req: true, type: 'date', ac: 'bday' }) + field('pronouns', 'Pronouns', { max: 30, ph: 'e.g. she/her' }) +
        field('applicant_type', 'You are applying as', { req: true, type: 'select', wide: true, options: Object.keys(D.APPLICANT_TYPES).map(function (k) { return [k, D.APPLICANT_TYPES[k]]; }) }) +
        field('school_or_uni', d.applicant_type === 'graduate' ? 'University' : 'School or college', { max: 120 }) + field('town', 'Town or city', { max: 80 }) +
        '</div>' +
        (a !== null && a < 18 ? '<div class="si-callout si-hue--blue"><strong>You\'re under 18</strong><p>We need a parent or guardian\'s details. We\'ll email them once to say you\'ve joined and how to reach us. They won\'t be added to anything else.</p>' +
          '<div class="si-grid2">' + field('guardian_name', 'Parent or guardian\'s name', { req: true, max: 120 }) + field('guardian_email', 'Their email', { req: true, type: 'email', max: 200 }) + '</div>' +
          '<label class="si-check"><input type="checkbox" name="guardian_aware"' + (d.guardian_aware ? ' checked' : '') + '><span>My parent or guardian knows I\'m signing up to Sankofa Interview Mentorship.</span></label></div>' : '');
      case 1: return '<p class="si-muted">Add your A levels (or equivalent) with predicted or achieved grades.</p>' +
        '<div class="si-rows" data-rows="qualifications">' + (d.qualifications || []).map(function (q, i) {
          return '<div class="si-row"><input aria-label="Subject" placeholder="Subject" maxlength="60" data-k="subject" data-i="' + i + '" value="' + esc(q.subject) + '">' +
            '<select aria-label="Level" data-k="level" data-i="' + i + '">' + ['A level', 'IB HL', 'IB SL', 'BTEC', 'Scottish Advanced Higher', 'EPQ', 'Degree', 'Access course', 'Other'].map(function (l) { return '<option' + (q.level === l ? ' selected' : '') + '>' + l + '</option>'; }).join('') + '</select>' +
            '<input aria-label="Grade" placeholder="Grade" maxlength="12" data-k="grade" data-i="' + i + '" value="' + esc(q.grade) + '">' +
            '<select aria-label="Predicted or achieved" data-k="kind" data-i="' + i + '"><option value="predicted"' + (q.kind === 'predicted' ? ' selected' : '') + '>Predicted</option><option value="achieved"' + (q.kind === 'achieved' ? ' selected' : '') + '>Achieved</option></select>' +
            '<button type="button" class="si-icon-btn" data-remove="qualifications" data-i="' + i + '" aria-label="Remove">&times;</button></div>';
        }).join('') + '</div>' +
        ((d.qualifications || []).length < 10 ? '<button type="button" class="si-link-btn" data-add="qualifications">+ Add another</button>' : '') +
        '<div class="si-grid2 si-mt">' + field('gcse_summary', 'GCSEs (summary)', { max: 300, ph: 'e.g. 8 grade 9s, 2 grade 8s' }) +
        field('ucat_score', 'UCAT total score', { type: 'number', min: 900, maxv: 2700, hint: 'Out of 2700, if you sat it.' }) +
        field('ucat_sjt_band', 'UCAT SJT band', { type: 'select', options: [['1', 'Band 1'], ['2', 'Band 2'], ['3', 'Band 3'], ['4', 'Band 4']] }) +
        field('other_tests', 'Other tests', { max: 200, ph: 'e.g. GAMSAT for graduate entry' }) + '</div>';
      case 2: return '<p class="si-muted">Add each medical school you\'ve applied to. Interview dates can be added later in your portal as invitations arrive.</p>' +
        '<datalist id="si-schools">' + D.SCHOOLS.map(function (s) { return '<option value="' + esc(s) + '">'; }).join('') + '</datalist>' +
        '<div class="si-rows" data-rows="med_schools">' + (d.med_schools || []).map(function (s, i) {
          return '<div class="si-school-row"><input aria-label="Medical school" list="si-schools" placeholder="Medical school" maxlength="80" data-k="school" data-i="' + i + '" value="' + esc(s.school) + '">' +
            '<select aria-label="Status" data-k="status" data-i="' + i + '">' + [['applied', 'Waiting to hear'], ['invited', 'Invited to interview'], ['interviewed', 'Interviewed'], ['offer', 'Offer'], ['waitlist', 'Waiting list'], ['rejected', 'Unsuccessful']].map(function (o) { return '<option value="' + o[0] + '"' + (s.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
            '<input aria-label="Interview date" type="date" data-k="interview_date" data-i="' + i + '" value="' + esc(s.interview_date || '') + '">' +
            '<select aria-label="Format" data-k="format" data-i="' + i + '">' + [['unknown', 'Format not known'], ['mmi', 'MMI'], ['panel', 'Panel'], ['mixed', 'Mixed'], ['group', 'Group task']].map(function (o) { return '<option value="' + o[0] + '"' + (s.format === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
            '<button type="button" class="si-icon-btn" data-remove="med_schools" data-i="' + i + '" aria-label="Remove">&times;</button></div>';
        }).join('') + '</div>' +
        ((d.med_schools || []).length < 8 ? '<button type="button" class="si-link-btn" data-add="med_schools">+ Add another school</button>' : '');
      case 3: return '<div class="field"><label>What would you like help with?</label><span class="hint">Pick as many as you like.</span>' + chips('help_wanted', D.HELP_TAGS) + '</div>' +
        '<div class="field"><label for="si-conf">How confident do you feel about interviews right now?</label><div class="si-scale" id="si-conf" role="radiogroup">' +
          [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" role="radio" class="si-scale-btn' + (String(d.confidence) === String(n) ? ' is-on' : '') + '" aria-checked="' + (String(d.confidence) === String(n)) + '" data-conf="' + n + '">' + n + '</button>'; }).join('') +
          '<span class="si-scale-ends"><span>Very nervous</span><span>Very confident</span></span></div></div>' +
        field('experience', 'Work experience, volunteering or caring roles', { type: 'textarea', max: 1500, hint: 'A few lines is fine. Your mentor uses this to help you reflect.' }) +
        field('statement_themes', 'Main themes of your personal statement', { type: 'textarea', max: 1500 }) +
        field('worries', 'Anything you\'re worried about?', { type: 'textarea', max: 1000 }) +
        field('access_needs', 'Access needs or adjustments', { type: 'textarea', max: 600, rows: 2, hint: 'For example extra time, captions, or a neurodivergence we should know about.' }) +
        '<div class="field"><label>Some context about you</label><span class="hint">Optional. It helps us reach people who\'ve had less support. It never affects whether you get a place.</span>' + chips('wp_context', D.WP_OPTIONS) + '</div>';
      case 4: return '<p class="si-muted">When are you usually free for online sessions? Tap or drag across the grid.</p><div data-avail-host></div>' +
        field('availability_note', 'Anything else about timing?', { max: 300, ph: 'e.g. free after 5pm on school days, exams 10 to 14 Jan' });
      case 5:
        var sch = (d.med_schools || []).filter(function (s) { return s.school; });
        return '<div class="si-review">' +
          '<div><span class="si-muted si-small">You</span><p><b>' + esc((d.first_name || '') + ' ' + (d.last_name || '')) + '</b><br>' + esc(d.email || '') + '<br>' + esc(D.APPLICANT_TYPES[d.applicant_type] || '') + '</p></div>' +
          '<div><span class="si-muted si-small">Schools</span><p>' + (sch.length ? sch.map(function (s) { return esc(s.school) + (s.interview_date ? ' <span class="si-muted">(' + U.fmtDate(s.interview_date + 'T12:00:00') + ')</span>' : ''); }).join('<br>') : '-') + '</p></div>' +
          '<div><span class="si-muted si-small">Help with</span><p>' + ((d.help_wanted || []).map(function (id) { var t = D.HELP_TAGS.filter(function (x) { return x.id === id; })[0]; return t ? esc(t.label) : ''; }).join(', ') || '-') + '</p></div>' +
          '</div>' +
          '<label class="si-check"><input type="checkbox" name="privacy_ack"' + (d.privacy_ack ? ' checked' : '') + '><span>I\'ve read <a href="#privacy" target="_blank">who sees my details</a> and the LACMS <a href="privacy.html" target="_blank">privacy notice</a>, and I agree to LACMS using my details to run Sankofa Interview Mentorship. <span class="si-req">*</span></span></label>' +
          '<label class="si-check"><input type="checkbox" name="updates_consent"' + (d.updates_consent ? ' checked' : '') + '><span>Email me about future LACMS events for aspiring medics. (Optional, and you can stop any time.)</span></label>' +
          field('how_heard', 'How did you hear about us?', { max: 120 });
    }
    return '';
  }

  function renderForm() {
    var host = $('[data-si-form]'); if (!host) return;
    if (!sb) { host.innerHTML = '<div class="si-empty"><p>Registration isn\'t available right now. Please try again later.</p></div>'; return; }
    if (info && !info.registration_open) {
      host.innerHTML = '<div class="si-empty si-empty--soon"><div class="si-empty-badge">Opening soon</div><h3>Registration isn\'t open yet</h3>' +
        '<p>We\'re getting our mentors ready. Follow <a href="https://www.instagram.com/lincolnacms/" target="_blank" rel="noopener">@lincolnacms</a> to hear the moment it opens. In the meantime, try a practice station above.</p></div>';
      return;
    }
    var pct = Math.round(form.step / (STEPS.length - 1) * 100);
    host.innerHTML = '<form class="si-form" novalidate>' +
      '<div class="si-steps" aria-label="Progress"><div class="si-steps-bar"><span style="width:' + pct + '%"></span></div><ol>' +
      STEPS.map(function (s, i) { return '<li class="' + (i < form.step ? 'is-done' : i === form.step ? 'is-on' : '') + '"' + (i === form.step ? ' aria-current="step"' : '') + '><span>' + (i + 1) + '</span><em>' + s + '</em></li>'; }).join('') + '</ol></div>' +
      '<div class="si-step" data-step-body><h3 class="si-step-title">' + STEPS[form.step] + '</h3>' + stepHtml() + '</div>' +
      '<p class="si-form-error" role="alert" data-form-error></p>' +
      '<div class="si-form-nav">' + (form.step > 0 ? '<button type="button" class="btn btn-outline" data-nav="back">Back</button>' : '<span></span>') +
      (form.step < STEPS.length - 1 ? '<button type="submit" class="btn btn-primary">Continue</button>' : '<button type="submit" class="btn btn-primary btn-glow" data-submit>Send my registration</button>') +
      '</div><p class="si-small si-muted si-center">Your answers are kept in this browser tab until you send them.</p></form>';
    var ah = host.querySelector('[data-avail-host]');
    if (ah) { availEl = U.availGrid(form.data.availability, function (v) { form.data.availability = v; saveDraft(); }); ah.appendChild(availEl); }
  }

  function collect(host) {
    host.querySelectorAll('[name]').forEach(function (el) {
      form.data[el.name] = el.type === 'checkbox' ? el.checked : el.value;
    });
    host.querySelectorAll('[data-rows] [data-k]').forEach(function (el) {
      var list = el.closest('[data-rows]').getAttribute('data-rows');
      form.data[list][+el.getAttribute('data-i')][el.getAttribute('data-k')] = el.value;
    });
    saveDraft();
  }

  function validate() {
    var d = form.data, a = age(d.date_of_birth);
    if (form.step === 0) {
      if (!d.first_name || !d.last_name) return 'Please give your first and last name.';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email || '')) return 'Please give a valid email address.';
      if (a === null) return 'Please give your date of birth.';
      if (a < 15 || a > 80) return 'Please check your date of birth.';
      if (!d.applicant_type) return 'Please tell us how you\'re applying.';
      if (a < 18) {
        if (!d.guardian_name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.guardian_email || '')) return 'Please give your parent or guardian\'s name and email.';
        if (String(d.guardian_email).toLowerCase() === String(d.email).toLowerCase()) return 'Your parent or guardian\'s email should be different from yours.';
        if (!d.guardian_aware) return 'Please confirm your parent or guardian knows you\'re signing up.';
      }
    }
    if (form.step === 1) {
      if (d.ucat_score && (+d.ucat_score < 900 || +d.ucat_score > 2700)) return 'UCAT total scores are between 900 and 2700.';
    }
    if (form.step === 2) {
      if (!(d.med_schools || []).some(function (s) { return s.school && s.school.trim(); })) return 'Please add at least one medical school.';
    }
    if (form.step === 5 && !d.privacy_ack) return 'Please confirm you\'ve read who sees your details.';
    return '';
  }

  function submit(host, btn) {
    var d = form.data;
    btn.disabled = true; btn.textContent = 'Sending...';
    var payload = Object.assign({}, d, {
      qualifications: (d.qualifications || []).filter(function (q) { return q.subject && q.subject.trim(); }),
      med_schools: (d.med_schools || []).filter(function (s) { return s.school && s.school.trim(); }),
      email: (d.email || '').trim()
    });
    sb.rpc('si_register', { p: payload }).then(function (r) {
      if (r.error) throw r.error;
      var token = r.data && r.data.token;
      try { sessionStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ }
      try { localStorage.setItem('si-portal-hint', '1'); } catch (e) { /* ignore */ }
      if (sb.functions) sb.functions.invoke('sankofa-interviews-email', { body: { action: 'welcome', token: token } }).then(function () {}, function () {});
      success(host, token, d.first_name);
    }).catch(function (e) {
      btn.disabled = false; btn.textContent = 'Send my registration';
      host.querySelector('[data-form-error]').textContent = U.errMsg(e);
    });
  }

  function success(host, token, first) {
    var link = location.origin + location.pathname.replace(/[^/]*$/, '') + 'sankofa-interviews-portal.html#' + encodeURIComponent(token);
    host.closest('[data-si-form]').innerHTML = '<div class="si-success">' +
      '<svg class="si-success-check" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="36"/><path d="M24 41l11 11 22-24"/></svg>' +
      '<h3>You\'re in, ' + esc(first) + '.</h3><p>We\'ve emailed you your private portal link. It can take a few minutes, so check your junk folder too.</p>' +
      '<div class="si-linkbox"><input readonly value="' + esc(link) + '" aria-label="Your private portal link"><button type="button" class="btn btn-outline" data-copy>Copy</button></div>' +
      '<p class="si-small si-muted">This link is private: anyone with it can see your details, so don\'t share it. Bookmark it now.</p>' +
      '<a class="btn btn-primary btn-glow" href="' + esc(link) + '">Open my portal</a></div>';
    var box = document.querySelector('[data-si-form]');
    box.querySelector('[data-copy]').addEventListener('click', function () {
      var inp = box.querySelector('.si-linkbox input'); inp.select();
      (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(function () { U.toast('Link copied'); }, function () { document.execCommand('copy'); U.toast('Link copied'); });
    });
    burst(box);
    box.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
  }

  function burst(host) {
    if (reduced) return;
    var colors = ['#d4a62b', '#e8c767', '#1e7a46', '#6fcf97', '#c1272d', '#f5f1e6'];
    var layer = document.createElement('div'); layer.className = 'si-burst'; host.appendChild(layer);
    for (var i = 0; i < 60; i++) {
      var p = document.createElement('i');
      var a = Math.random() * Math.PI * 2, dist = 80 + Math.random() * 220;
      p.style.setProperty('--x', Math.cos(a) * dist + 'px'); p.style.setProperty('--y', Math.sin(a) * dist - 80 + 'px');
      p.style.setProperty('--r', Math.random() * 720 - 360 + 'deg'); p.style.background = colors[i % colors.length];
      p.style.animationDelay = Math.random() * 120 + 'ms';
      layer.appendChild(p);
    }
    setTimeout(function () { layer.remove(); }, 1800);
  }

  function bindForm() {
    var host = $('[data-si-form]'); if (!host) return;
    host.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target; collect(f);
      var err = validate(), out = f.querySelector('[data-form-error]');
      if (err) { out.textContent = err; return; }
      out.textContent = '';
      if (form.step < STEPS.length - 1) {
        form.step++; saveDraft(); renderForm();
        var top = host.getBoundingClientRect().top + window.scrollY - 110;
        window.scrollTo({ top: top, behavior: reduced ? 'auto' : 'smooth' });
        var first = host.querySelector('.si-step input, .si-step select, .si-step textarea, .si-step button'); if (first) first.focus({ preventScroll: true });
      } else submit(f, f.querySelector('[data-submit]'));
    });
    host.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var f = host.querySelector('form'); if (f) collect(f);
      if (b.getAttribute('data-nav') === 'back') { form.step--; saveDraft(); renderForm(); return; }
      if (b.hasAttribute('data-add')) {
        var k = b.getAttribute('data-add');
        form.data[k].push(k === 'qualifications' ? { subject: '', level: 'A level', grade: '', kind: 'predicted' } : { school: '', status: 'applied', format: 'unknown' });
        saveDraft(); renderForm();
        var rows = host.querySelectorAll('[data-rows="' + k + '"] input'); if (rows.length) rows[rows.length - (k === 'qualifications' ? 2 : 2)].focus();
        return;
      }
      if (b.hasAttribute('data-remove')) {
        var list = b.getAttribute('data-remove'); form.data[list].splice(+b.getAttribute('data-i'), 1);
        if (!form.data[list].length) form.data[list].push(list === 'qualifications' ? { subject: '', level: 'A level', grade: '', kind: 'predicted' } : { school: '', status: 'applied', format: 'unknown' });
        saveDraft(); renderForm(); return;
      }
      if (b.hasAttribute('data-conf')) { form.data.confidence = b.getAttribute('data-conf'); saveDraft(); renderForm(); return; }
      var group = b.closest('[data-chips]');
      if (group) {
        var name = group.getAttribute('data-chips'), v = b.getAttribute('data-v'), cur = form.data[name] || (form.data[name] = []);
        var i = cur.indexOf(v);
        if (i > -1) cur.splice(i, 1); else cur.push(v);
        b.classList.toggle('is-on', i < 0); b.setAttribute('aria-pressed', i < 0); saveDraft();
      }
    });
    // Re-render step 0 when the date of birth changes, so the guardian fields appear for under-18s.
    host.addEventListener('change', function (e) {
      if (e.target.name === 'date_of_birth' || e.target.name === 'applicant_type') { collect(host.querySelector('form')); renderForm(); var el = host.querySelector('[name="' + e.target.name + '"]'); if (el) el.focus(); }
    });
  }

  function bindLost() {
    var f = $('[data-si-lost]'); if (!f) return;
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var email = f.querySelector('input').value.trim(), msg = f.querySelector('[data-si-lost-msg]'), btn = f.querySelector('button');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { msg.textContent = 'Please enter a valid email.'; return; }
      if (!sb || !sb.functions) { msg.textContent = 'This isn\'t available right now. Email acms@lincolnsu.com.'; return; }
      btn.disabled = true;
      sb.functions.invoke('sankofa-interviews-email', { body: { action: 'resend', email: email } }).then(function () {
        msg.textContent = 'If that email is registered, a new link is on its way. Check your junk folder too.'; btn.disabled = false;
      }, function () { msg.textContent = 'That didn\'t send. Please try again, or email acms@lincolnsu.com.'; btn.disabled = false; });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    circuit(); journey(); types(); knowledge();
    var pr = $('[data-si-practice]'); if (pr) U.practice(pr);
    bindForm(); bindLost(); loadInfo();
    document.querySelectorAll('[data-si-open-register]').forEach(function (a) {
      a.addEventListener('click', function () { setTimeout(function () { var i = document.querySelector('[data-si-form] input'); if (i) i.focus({ preventScroll: true }); }, 600); });
    });
    U.reveal();
    // Journey line fills as you scroll.
    var j = $('[data-si-journey]');
    if (j && !reduced) {
      var onScroll = function () {
        var r = j.getBoundingClientRect(), vh = window.innerHeight;
        var f = Math.min(Math.max((vh * 0.75 - r.top) / r.height, 0), 1);
        j.style.setProperty('--fill', f);
      };
      window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
    } else if (j) j.style.setProperty('--fill', 1);
  });
})();
