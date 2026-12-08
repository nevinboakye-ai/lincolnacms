(function () {
  'use strict';

  // Show/hide the "not configured yet" notices that live on the login and
  // hub pages. If the Supabase keys in js/supabase-client.js are still the
  // placeholder values, there's nothing else this script can safely do.
  var notConfiguredEls = document.querySelectorAll('[data-supabase-not-configured]');
  if (typeof supabaseIsConfigured === 'undefined' || !supabaseIsConfigured) {
    notConfiguredEls.forEach(function (el) { el.style.display = ''; });
    var pendingAuthGate = document.getElementById('auth-gate');
    if (pendingAuthGate) pendingAuthGate.style.display = 'none';
    return;
  }
  notConfiguredEls.forEach(function (el) { el.style.display = 'none'; });

  // ---- Site-wide: stay signed in until they sign out ----------------------
  // persistSession + autoRefreshToken (js/supabase-client.js) keep someone
  // signed in across page loads and browser restarts: the short-lived access
  // token is renewed in the background with a refresh token that doesn't
  // expire on a schedule. Nothing here ends a session - only the "Log out"
  // buttons do (or the person clearing their browser data). An earlier
  // version force-signed everyone out 30 days after sign-in; that's gone, and
  // this tidies away the timestamp it left behind.
  // (For this to hold, Supabase's own "Time-box user sessions" and
  // "Inactivity timeout" must be off - Authentication -> Sessions.)
  try { localStorage.removeItem('lacmsSessionStartedAt'); } catch (e) { /* ignore */ }

  // The one account allowed onto the president-only activity dashboard —
  // client-side use of this is purely a UX shortcut (hiding the card/
  // redirecting early); the actual security boundary is is_president()
  // on the database side, which every president_get_* RPC checks itself.
  var PRESIDENT_UID = '22044cd2-6804-4142-96c4-5c475ce9347a';

  // Any password-setting link this site emails to someone who isn't
  // provably the same person, same browser, right now (an account the
  // president creates on their behalf, or just someone who checks their
  // email on their phone after requesting a reset on their laptop)
  // needs to be self-contained, not tied to this browser's own storage.
  // The site's main client defaults to the PKCE flow, where the emailed
  // ?code= only ever redeems successfully in the exact browser that
  // requested it, since the matching verifier lives only in that
  // browser's storage — fine for "click forgot password, then click the
  // link in the same tab a minute later," broken for anything else.
  // Every signUp()/resetPasswordForEmail() call built from this instead
  // forces the older #access_token=...&type=... link format, which is
  // fully self-contained and needs no stored verifier — it works from
  // any device, which is exactly what these calls actually need.
  function createImplicitFlowClient() {
    return window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'implicit' }
    });
  }

  // A brand new signUp() account occasionally isn't visible yet to the
  // very next query that references it by foreign key (members.id,
  // mmg_guests.id -> auth.users.id) - an eventual-consistency gap, not a
  // real failure, that shows up as "violates foreign key constraint
  // ..._id_fkey" on the profile insert that immediately follows signUp()
  // everywhere this site creates an account (Create Account, and
  // approving an account request). Retries a few times with backoff
  // specifically for that one Postgres error code (23503, foreign_key_
  // violation) before giving up for real - it almost always resolves
  // within a second or two. insertFn is a thunk (not an already-started
  // request) so each retry is a genuinely new attempt, not a reused,
  // already-settled promise.
  function insertWithFkRetry(insertFn, attempt) {
    attempt = attempt || 1;
    return insertFn().then(function (result) {
      if (result.error && result.error.code === '23503' && attempt < 5) {
        return new Promise(function (resolve) {
          setTimeout(function () { resolve(insertWithFkRetry(insertFn, attempt + 1)); }, 500 * attempt);
        });
      }
      return result;
    });
  }

  // President-only: creates a real login plus its profile row, then makes
  // sure exactly one email goes to the new person to set their password.
  // Shared by the dashboard's Create Account form and the Network page's
  // Add person dialog. The login is created with a second, isolated
  // Supabase client (persistSession: false) so it can never replace the
  // president's own session; the profile row is then inserted with the
  // president's real session (the is_president()-gated policies from
  // migration 032). kind: 'member' | 'professional' | 'mmg'; profile: the
  // table's own columns for that kind (the new user's id is added here).
  // Resolves { error } on failure, or { userId, emailed } on success.
  var accountCreationClient = null;
  function randomLoginPassword() {
    // Never shown or communicated - the new person gets a link to set
    // their own. signUp() just requires some password.
    var bytes = new Uint8Array(24);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  function createLoginAndProfile(spec) {
    if (!accountCreationClient) accountCreationClient = createImplicitFlowClient();
    var loginPageUrl = window.location.origin + '/' + (spec.kind === 'mmg' ? 'mmg-login.html' : 'member-login.html');

    return accountCreationClient.auth.signUp({
      email: spec.email,
      password: randomLoginPassword(),
      options: { emailRedirectTo: loginPageUrl }
    }).then(function (signUpResult) {
      if (signUpResult.error || !signUpResult.data || !signUpResult.data.user) {
        return { error: (signUpResult.error && signUpResult.error.message) || "Couldn't create the account - the email may already be in use." };
      }
      var userId = signUpResult.data.user.id;
      // A session coming back means "Confirm email" is off, so signUp()
      // sent nothing itself and a password-reset email is the only way
      // they'll get a working link; with it on, signUp() already sent its
      // own confirmation email (routed to loginPageUrl) and a second one
      // would just be a confusing duplicate.
      var needsPasswordEmail = !!signUpResult.data.session;

      var table = spec.kind === 'member' ? 'members' : spec.kind === 'professional' ? 'network_professionals' : 'mmg_guests';
      var row = Object.assign({}, spec.profile);
      if (spec.kind === 'professional') { row.user_id = userId; row.email = spec.email; row.full_name = spec.name; }
      else { row.id = userId; row.full_name = spec.name; }

      return insertWithFkRetry(function () { return supabaseClient.from(table).insert(row); }).then(function (profileResult) {
        if (profileResult.error) {
          return { error: "The login was created, but saving their profile failed (" + profileResult.error.message + "). Finish it from Table Editor using this account id: " + userId };
        }
        if (needsPasswordEmail) {
          return accountCreationClient.auth.resetPasswordForEmail(spec.email, { redirectTo: loginPageUrl }).then(function () {
            return { userId: userId, emailed: true };
          });
        }
        return { userId: userId, emailed: true };
      });
    });
  }

  // Fisher-Yates, in place on a shallow copy — used by the discounts
  // page to show partners in a different order on every load, so the
  // same few names at the top don't quietly become the only ones anyone
  // actually sees.
  function shuffleArray(arr) {
    var copy = arr.slice();
    for (var i = copy.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  // The "thanks, we've got it" email after someone applies to Sankofa or
  // nominates for Member of the Semester (supabase/functions/send-member-email).
  // Fire-and-forget: the application is already saved, so a missing function
  // or a failed send never gets in the way - it just logs to the console.
  // Sign-in pages can send people back where they came from (e.g. the event feedback
  // form): ?next=feedback.html%3Fevent%3Dgames-night-1. Only plain pages on this site are
  // accepted, never a full URL, so a link can't send someone to another site after login.
  function loginDestination() {
    try {
      var next = new URLSearchParams(window.location.search).get('next') || '';
      if (/^[a-z0-9-]+\.html(\?[A-Za-z0-9=&%._-]*)?(#[A-Za-z0-9_-]*)?$/i.test(next)) return next;
    } catch (e) { /* fall through */ }
    return 'member-hub.html';
  }

  function sendMemberConfirmation(type, refId) {
    if (!refId || !supabaseClient.functions) return;
    supabaseClient.functions.invoke('send-member-email', { body: { type: type, ref_id: refId } }).then(function (res) {
      if (res && res.error) console.warn('Confirmation email not sent:', res.error.message || res.error);
    }, function () { /* ignore */ });
  }

  function showMessage(el, message) {
    if (!el) return;
    el.textContent = message;
    el.style.display = 'block';
  }
  function hideMessage(el) {
    if (!el) return;
    el.style.display = 'none';
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Every href/src built from a database field (a discount link, a
  // profile's LinkedIn URL, a photo) goes through this before it's ever
  // written into HTML. Some of those fields are edited by members
  // themselves (e.g. a professional's own LinkedIn URL), not just
  // committee — so a plain encodeURI() isn't enough, since it happily
  // passes through a "javascript:" URL unchanged. Only http(s)/mailto/tel
  // make it through; anything else (or anything that fails to parse) is
  // dropped rather than rendered.
  function safeUrl(url) {
    if (!url) return '';
    var trimmed = String(url).trim();
    if (!/^(https?:|mailto:|tel:)/i.test(trimmed)) return '';
    try {
      return encodeURI(trimmed);
    } catch (e) {
      return '';
    }
  }

  // Shared by the members hub (professional profile card) and the
  // Network page (professional cards + modal) — one place to edit the
  // wording for each category.
  var PROFESSIONAL_CATEGORY_LABELS = {
    senior_doctor: 'Senior Doctor / Consultant',
    alumni_doctor: 'Alumni Doctor',
    pharmacist: 'Pharmacist',
    other: 'Professional'
  };

  var MEMBER_TYPE_LABELS = {
    member: 'Member',
    supporting_committee: 'Supporting Committee Member',
    executive_committee: 'Executive Committee Member',
    senior_sankofa_mentor: 'Senior Sankofa Mentor',
    junior_sankofa_mentor: 'Junior Sankofa Mentor'
  };

  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value || '-';
  }

  // Populates just the digital membership card's own fields (not the
  // "Your details" panel below it on the hub page) — shared by anywhere
  // .member-card markup with these same element ids is embedded, so the
  // card itself never has two different implementations to keep in sync
  // (same spirit as js/main.js's shared card-flip builder, just for the
  // data instead of the 3D behaviour).
  function renderMemberCardFields(member) {
    var courseYear = [member.course, member.year_of_study].filter(Boolean).join(' · ');
    var typeLabel = MEMBER_TYPE_LABELS[member.member_type] || MEMBER_TYPE_LABELS.member;

    setText('member-full-name', member.full_name);
    setText('member-course-year', courseYear);
    setText('member-number', member.membership_number);
    setText('member-type-badge', typeLabel);

    // committee_role (e.g. "President") is optional free text — only
    // show it on the card when it's set.
    var positionEl = document.getElementById('member-position');
    if (positionEl) {
      if (member.committee_role) {
        positionEl.textContent = member.committee_role;
        positionEl.style.display = '';
      } else {
        positionEl.style.display = 'none';
      }
    }

    var statusEl = document.getElementById('member-status');
    if (statusEl) {
      var status = member.membership_status || 'active';
      var label = status.charAt(0).toUpperCase() + status.slice(1);
      statusEl.className = 'member-status-badge member-status-badge--' + status;
      statusEl.innerHTML = '<span class="member-status-badge-dot" aria-hidden="true"></span>' + label;
    }
  }

  // Shared by request-account.html's dropdowns and the Account Requests
  // dashboard section (migration 047) — one source of truth for "what
  // are LACMS's actual courses/years", rather than free text that could
  // drift (a typo'd course name would never match anything elsewhere on
  // the site that groups or filters by course).
  var LACMS_COURSES = ['Medicine', 'Pharmacy', 'Psychology', 'Diagnostic Radiography', 'Nursing', 'Midwifery', 'Biomedical Science', 'Occupational Therapy'];
  var LACMS_YEARS = ['Foundation Year', 'Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5', 'Masters'];

  // ---- Request-account page (request-account.html): public, no login
  // needed — replaces the committee creating every member's login by
  // hand with a request the president reviews and approves from the
  // dashboard (migration 047's account_requests table). ----
  var requestAccountForm = document.getElementById('request-account-form');
  if (requestAccountForm) {
    var requestCourseSelect = document.getElementById('request-course');
    var requestYearSelect = document.getElementById('request-year');
    var requestCourseOtherWrap = document.getElementById('request-course-other-wrap');
    var requestCourseOtherInput = document.getElementById('request-course-other');
    LACMS_COURSES.forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      requestCourseSelect.appendChild(opt);
    });
    // "Other" is deliberately not part of the shared LACMS_COURSES list
    // (that one also feeds the Network page's course grouping and the
    // dashboard's course field, where a literal "Other" entry wouldn't
    // mean anything) - it only exists here, as an escape hatch for a
    // course that isn't one of LACMS's usual ones yet.
    var otherOpt = document.createElement('option');
    otherOpt.value = 'Other';
    otherOpt.textContent = 'Other';
    requestCourseSelect.appendChild(otherOpt);
    LACMS_YEARS.forEach(function (y) {
      var opt = document.createElement('option');
      opt.value = y;
      opt.textContent = y;
      requestYearSelect.appendChild(opt);
    });

    requestCourseSelect.addEventListener('change', function () {
      var isOther = requestCourseSelect.value === 'Other';
      requestCourseOtherWrap.style.display = isOther ? '' : 'none';
      requestCourseOtherInput.required = isOther;
      if (!isOther) requestCourseOtherInput.value = '';
    });

    requestAccountForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var statusEl = document.getElementById('request-account-status');
      hideMessage(statusEl);

      var name = document.getElementById('request-name').value.trim();
      var email = document.getElementById('request-email').value.trim();
      var password = document.getElementById('request-password').value;
      var passwordConfirm = document.getElementById('request-password-confirm').value;
      var studentNumber = document.getElementById('request-student-number').value.trim();
      var course = requestCourseSelect.value === 'Other'
        ? requestCourseOtherInput.value.trim()
        : requestCourseSelect.value;
      var year = requestYearSelect.value;
      var note = document.getElementById('request-note').value.trim();

      if (!name || !email || !password || !studentNumber || !course || !year) {
        showMessage(statusEl, requestCourseSelect.value === 'Other' && !course
          ? 'Tell us what course you\'re on.'
          : 'Fill in your name, email, password, student number, course and year.');
        return;
      }
      if (password.length < 8) {
        showMessage(statusEl, 'Your password needs to be at least 8 characters.');
        return;
      }
      if (password !== passwordConfirm) {
        showMessage(statusEl, "Those passwords don't match.");
        return;
      }

      var btn = requestAccountForm.querySelector('button[type="submit"]');
      btn.disabled = true;
      statusEl.style.color = 'var(--color-text-muted)';
      showMessage(statusEl, 'Sending…');

      // The password is set here, for real, rather than at approval time
      // - so this is a genuine signUp() (on an isolated, non-session-
      // persisting client, so this browser never ends up holding a live
      // session for an account that isn't approved yet), not the
      // random-password-then-email-a-link dance the dashboard's Create
      // Account form still uses. Approving later just has to attach a
      // members row to this same auth id - no further signUp() call, no
      // second email needed to get them logged in.
      var requestSignupClient = createImplicitFlowClient();
      // emailRedirectTo matters even though no password step happens on
      // the other end of it any more - if this project has "Confirm
      // email" switched on, signUp() still sends its own confirmation
      // email regardless of anything here, and without this it would
      // fall back to the project's generic Site URL instead of landing
      // them somewhere that actually makes sense once confirmed.
      var requestSignupRedirect = window.location.origin + '/member-login.html';
      requestSignupClient.auth.signUp({ email: email, password: password, options: { emailRedirectTo: requestSignupRedirect } }).then(function (signUpResult) {
        if (signUpResult.error || !signUpResult.data || !signUpResult.data.user) {
          btn.disabled = false;
          statusEl.style.color = '#ef8b8f';
          showMessage(statusEl, (signUpResult.error && signUpResult.error.message) || "Couldn't create your login - the email may already be in use.");
          return;
        }
        var authUserId = signUpResult.data.user.id;

        supabaseClient
          .from('account_requests')
          .insert({
            full_name: name, email: email, auth_user_id: authUserId, student_number: studentNumber,
            course: course, year_of_study: year, note: note || null
          })
          .then(function (result) {
            if (result.error) {
              btn.disabled = false;
              statusEl.style.color = '#ef8b8f';
              // Postgres' unique-violation code, from the one-pending-
              // request-per-email index — worth catching and
              // rephrasing, since the raw constraint-violation message
              // means nothing to someone filling in a form (and in this
              // specific case genuinely can't happen on a first-ever
              // submission, since signUp() above would already have
              // rejected a second attempt with the same email first).
              // Every other error shows as-is.
              showMessage(statusEl, result.error.code === '23505'
                ? "You've already got a request pending review - the committee will get to it soon."
                : (result.error.message || "Your login was created, but saving your request failed - email acms@lincolnsu.com so the committee can finish this for you."));
              return;
            }
            document.getElementById('request-account-sent-email').textContent = email;
            document.getElementById('request-account-form-wrap').style.display = 'none';
            document.getElementById('request-account-success').style.display = '';
          });
      });
    });
  }

  // ---- Request-professional-account page (request-professional-account.html): public, like the
  // student request above. The professional sets their own password now (so approving later just adds
  // their profile to that login), and the committee reviews the rest from the dashboard
  // (migration 096's professional_requests table). ----
  var requestProForm = document.getElementById('request-pro-form');
  if (requestProForm) {
    var rpConnection = document.getElementById('rp-connection');
    var rpGradWrap = document.getElementById('rp-gradyear-wrap');
    var rpGradYear = document.getElementById('rp-gradyear');
    function syncProConnection() {
      var grad = rpConnection.value === 'lincoln_graduate';
      rpGradWrap.style.display = grad ? '' : 'none';
      rpGradYear.required = grad;
      if (!grad) rpGradYear.value = '';
    }
    rpConnection.addEventListener('change', syncProConnection);
    syncProConnection();

    requestProForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var statusEl = document.getElementById('request-pro-status');
      hideMessage(statusEl);
      function val(id) { return document.getElementById(id).value.trim(); }
      var name = val('rp-name'), email = val('rp-email');
      var password = document.getElementById('rp-password').value;
      var passwordConfirm = document.getElementById('rp-password-confirm').value;
      var category = document.getElementById('rp-category').value;
      var title = val('rp-title'), org = val('rp-org');
      var connection = rpConnection.value, gradYear = rpGradYear.value.trim();
      var linkedin = val('rp-linkedin');
      var ways = Array.prototype.map.call(requestProForm.querySelectorAll('input[name="rp-help"]:checked'), function (c) { return c.value; });

      if (!name || !email || !password || !category || !title || !org || !connection) {
        showMessage(statusEl, 'Fill in your name, email, password, role, job title, workplace and your connection to Lincoln.');
        return;
      }
      if (connection === 'lincoln_graduate' && !gradYear) { showMessage(statusEl, 'Tell us the year you graduated.'); return; }
      if (password.length < 8) { showMessage(statusEl, 'Your password needs to be at least 8 characters.'); return; }
      if (password !== passwordConfirm) { showMessage(statusEl, "Those passwords don't match."); return; }
      if (!document.getElementById('rp-consent').checked) { showMessage(statusEl, 'Please tick the box to agree to how we use your details.'); return; }
      if (linkedin) {
        if (!/^https?:\/\//i.test(linkedin)) linkedin = 'https://' + linkedin;
        if (!/^https?:\/\/([a-z0-9-]+\.)*linkedin\.com\//i.test(linkedin)) { showMessage(statusEl, 'That LinkedIn link doesn\'t look right - paste your profile address, or leave it blank.'); return; }
      }

      var btn = requestProForm.querySelector('button[type="submit"]');
      btn.disabled = true;
      statusEl.style.color = 'var(--color-text-muted)';
      showMessage(statusEl, 'Sending…');

      // Same approach as the student request: a real signUp() on an isolated client (no live session
      // here for an account that isn't approved yet), then the request row pointing at that login.
      var proSignupClient = createImplicitFlowClient();
      proSignupClient.auth.signUp({ email: email, password: password, options: { emailRedirectTo: window.location.origin + '/member-login.html' } }).then(function (signUpResult) {
        if (signUpResult.error || !signUpResult.data || !signUpResult.data.user) {
          btn.disabled = false;
          statusEl.style.color = '#ef8b8f';
          showMessage(statusEl, (signUpResult.error && signUpResult.error.message) || "Couldn't create your login - the email may already be in use.");
          return;
        }
        supabaseClient.from('professional_requests').insert({
          full_name: name, email: email, auth_user_id: signUpResult.data.user.id,
          category: category, job_title: title, organisation: org,
          specialty: val('rp-specialty') || null,
          lincoln_connection: connection, graduation_year: connection === 'lincoln_graduate' ? gradYear : null,
          ways_to_help: ways, linkedin_url: linkedin || null,
          bio: val('rp-bio') || null, note: val('rp-note') || null, consent_network: true
        }).then(function (result) {
          if (result.error) {
            btn.disabled = false;
            statusEl.style.color = '#ef8b8f';
            showMessage(statusEl, result.error.code === '23505'
              ? "You've already got a request pending review - the committee will get to it soon."
              : (result.error.message || "Your login was created, but saving your request failed - email acms@lincolnsu.com so the committee can finish this for you."));
            return;
          }
          document.getElementById('request-pro-sent-email').textContent = email;
          document.getElementById('request-pro-form-wrap').style.display = 'none';
          document.getElementById('request-pro-success').style.display = '';
          window.scrollTo(0, 0);
        });
      });
    });
  }

  // A professional has no row in `members` — this is how every gate
  // that already checks the `members` table (nav, homepage perks card,
  // the members hub itself, opportunities, MoTM nominations) also
  // recognises a signed-in professional. Returns the full row, or null.
  function getProfessionalRow(session) {
    return supabaseClient
      .from('network_professionals')
      .select('*')
      .eq('user_id', session.user.id)
      .maybeSingle()
      .then(function (result) { return result.data || null; });
  }

  // Perks and Sankofa applications used to be committee-only "coming
  // soon" previews; now open to any signed-in LACMS member (not
  // professionals, not MMG guests — this only ever checks `members`),
  // now that real member accounts actually exist via request-account.html
  // rather than everyone still waiting on a feature with nobody able to
  // use it yet. Sankofa itself still has its own separate
  // sankofa_eligible gate on top of this, set per-member by the
  // committee — this only ever controls whether someone can reach the
  // page/section at all. Shared by the homepage impact card, the hub,
  // and the Perks and Sankofa pages themselves.
  function checkIsMember(session) {
    return supabaseClient
      .from('members')
      .select('id')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(function (result) { return !!result.data; });
  }

  // Hub Access (migration 060): what the signed-in user is allowed to use
  // is decided by rules the president edits on the dashboard, evaluated
  // in Postgres. This asks once per page for the caller's own result:
  // { feature: { allowed, blockedDisplay } }, or null if it couldn't be
  // loaded (e.g. the migration hasn't been run) - every caller then falls
  // back to the rule it used before this existed, so nothing breaks.
  var hubAccessPromise = null;
  function getHubAccess() {
    if (!hubAccessPromise) {
      hubAccessPromise = supabaseClient.rpc('get_my_hub_access').then(function (result) {
        if (result.error) {
          console.warn('Hub access unavailable, using built-in rules:', result.error.message);
          return null;
        }
        var map = {};
        (result.data || []).forEach(function (r) {
          map[r.feature] = { allowed: !!r.allowed, blockedDisplay: r.blocked_display };
        });
        return map;
      }, function () { return null; });
    }
    return hubAccessPromise;
  }
  var DASHBOARD_FEATURES = ['dash_mmg', 'dash_sankofa', 'dash_motm', 'dash_events', 'dash_gallery'];
  function hubFeatureAllowed(access, feature, fallbackAllowed) {
    return access && access[feature] ? access[feature].allowed : fallbackAllowed;
  }

  // ---- Site-wide: headline numbers (index.html, about.html) ---------------
  // The "Active members" figure and the other stat numbers (mentors, events a
  // year, founded, the impact card) read live from site_settings, which the
  // president edits in the dashboard's "Site numbers" section (no code change
  // or redeploy). Elements marked data-site-stat="<key>" get that setting's
  // text; if there isn't one the number written in the page stays. The active
  // member count (data-active-member-count) stays hidden until it has a value,
  // and can be switched off with the setting show_active_member_count =
  // 'false'. The last values are cached in this browser so a returning
  // visitor sees the right numbers straight away rather than a flash of the
  // old ones. Public data, no session needed. ----
  var siteStatEls = document.querySelectorAll('[data-site-stat], [data-active-member-count]');
  if (siteStatEls.length) {
    var STAT_CACHE_KEY = 'lacms-site-stats';
    var applySiteStats = function (map) {
      Array.prototype.forEach.call(document.querySelectorAll('[data-site-stat]'), function (el) {
        // Remember the wording written in the page, so a number the president
        // has since cleared goes back to it rather than sticking from the cache.
        if (!el.hasAttribute('data-site-default')) el.setAttribute('data-site-default', el.textContent);
        var v = map[el.getAttribute('data-site-stat')];
        el.textContent = v != null && String(v).trim() !== '' ? String(v).trim() : el.getAttribute('data-site-default');
      });
      var count = map.active_member_count;
      var show = count != null && String(count).trim() !== '' && String(map.show_active_member_count).toLowerCase() !== 'false';
      Array.prototype.forEach.call(document.querySelectorAll('[data-active-member-count]'), function (el) { if (show) el.textContent = String(count).trim(); });
      Array.prototype.forEach.call(document.querySelectorAll('[data-active-member-count-item]'), function (el) { el.style.display = show ? '' : 'none'; });
    };
    try { var cachedStats = JSON.parse(localStorage.getItem(STAT_CACHE_KEY) || 'null'); if (cachedStats) applySiteStats(cachedStats); } catch (e) { /* ignore */ }
    supabaseClient
      .from('site_settings')
      .select('key, value')
      .in('key', ['active_member_count', 'show_active_member_count', 'stat_mentors', 'stat_events_per_year', 'stat_founded', 'impact_students', 'impact_disciplines', 'impact_professionals'])
      .then(function (result) {
        if (result.error || !result.data) return;
        var map = {};
        result.data.forEach(function (row) { map[row.key] = row.value; });
        applySiteStats(map);
        try { localStorage.setItem(STAT_CACHE_KEY, JSON.stringify(map)); } catch (e) { /* ignore */ }
      });
  }

  // ---- Site-wide presence heartbeat: powers the president's "currently
  // online" view. Not a live socket — just a timestamp upserted every
  // 30 seconds for whoever's signed in, on whichever page they happen to
  // be on (member, professional, or MMG guest alike). The dashboard
  // treats "seen in the last 5 minutes" as online — with a 30-second
  // beat that's ten missed beats of headroom before someone actually
  // using the site would ever wrongly drop out of "online". ----
  supabaseClient.auth.getSession().then(function (result) {
    var session = result.data && result.data.session;
    if (!session) return;

    function beat() {
      supabaseClient
        .from('member_presence')
        .upsert({ id: session.user.id, last_seen_at: new Date().toISOString() })
        .then(function (result) {
          if (result.error) console.error('Presence heartbeat failed:', result.error.message);
        });
    }

    beat();
    setInterval(beat, 30000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') beat();
    });
  });

  // Professionals are stored as "Dr Andrew Smith" — a plain
  // split(' ')[0] greets them "Hi, Dr", dropping their actual name.
  // This keeps a recognised title attached to the first real name
  // instead ("Dr Andrew"). Falls back to a plain first name otherwise.
  var NAME_TITLES = { dr: 1, mr: 1, mrs: 1, ms: 1, miss: 1, prof: 1, professor: 1 };
  function greetingName(fullName) {
    var parts = (fullName || '').trim().split(/\s+/);
    if (!parts.length || !parts[0]) return '';
    if (parts.length > 1 && NAME_TITLES[parts[0].toLowerCase().replace(/\.$/, '')]) {
      return parts[0] + ' ' + parts[1];
    }
    return parts[0];
  }

  // Shared by the members-hub feed and the MMG portal feeds.
  function timeAgo(dateStr) {
    var date = new Date(dateStr);
    if (isNaN(date.getTime())) return '';
    var diffMin = Math.floor((Date.now() - date.getTime()) / 60000);
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return diffMin + (diffMin === 1 ? ' minute ago' : ' minutes ago');
    var diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return diffHr + (diffHr === 1 ? ' hour ago' : ' hours ago');
    var diffDay = Math.floor(diffHr / 24);
    if (diffDay < 7) return diffDay + (diffDay === 1 ? ' day ago' : ' days ago');
    var diffWeek = Math.floor(diffDay / 7);
    if (diffWeek < 5) return diffWeek + (diffWeek === 1 ? ' week ago' : ' weeks ago');
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  // A small "New" badge for anything posted in the last 48 hours —
  // shared by the members feed, news posts and MMG updates, so
  // checking back in after a couple of days actually feels rewarded
  // instead of every post looking identical regardless of age.
  function newBadgeHtml(dateStr) {
    var date = new Date(dateStr);
    if (isNaN(date.getTime())) return '';
    var hoursOld = (Date.now() - date.getTime()) / 3600000;
    return hoursOld >= 0 && hoursOld < 48
      ? '<span class="new-badge">New</span>'
      : '';
  }

  // Shared by every network_join_events reader (the hub banner, the
  // Network ticker, and its full-history modal) — if someone's account
  // ever gets recreated (e.g. after getting stuck on a broken invite
  // and being re-added), their old and new join events would otherwise
  // both show up as if two different people joined. Keeps only the
  // most recent event per name; assumes rows arrive newest-first, so
  // keeping the first occurrence of each name is enough.
  function dedupeJoinEventsByName(rows) {
    var seen = {};
    var result = [];
    rows.forEach(function (row) {
      var key = (row.full_name || '').trim().toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      result.push(row);
    });
    return result;
  }

  // A small, deliberately safe "rich text" renderer for discount/
  // opportunity descriptions, written by the committee via Table Editor.
  // Everything is HTML-escaped first, then a small fixed set of
  // markdown-style patterns is re-introduced as real tags on top of the
  // already-escaped text — so there's no way for stored text to smuggle
  // in arbitrary HTML, only the handful of tags this function itself
  // chooses to emit. Blank lines become paragraph breaks, single line
  // breaks become <br>, **bold**/*italic*/_italic_ work inline, and a
  // block where every line starts with "- " or "* " becomes a bullet list.
  function formatInlineRichText(str) {
    var escaped = escapeHtml(str);
    escaped = escaped.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    escaped = escaped.replace(/\*(.+?)\*/g, '<em>$1</em>');
    escaped = escaped.replace(/_(.+?)_/g, '<em>$1</em>');
    return escaped;
  }
  function renderRichText(text) {
    if (!text) return '';
    var paragraphs = String(text).split(/\n\s*\n/);
    return paragraphs.map(function (para) {
      var lines = para.split('\n').map(function (l) { return l.trim(); }).filter(function (l) { return l.length; });
      if (!lines.length) return '';
      var isList = lines.every(function (l) { return /^[-*]\s+/.test(l); });
      if (isList) {
        var items = lines.map(function (l) {
          return '<li>' + formatInlineRichText(l.replace(/^[-*]\s+/, '')) + '</li>';
        }).join('');
        return '<ul class="rich-text-list">' + items + '</ul>';
      }
      return '<p>' + lines.map(formatInlineRichText).join('<br>') + '</p>';
    }).join('');
  }

  // A small confetti pop centred on the just-revealed code chip — plain
  // DOM spans animated with a CSS keyframe (.discount-confetti-piece),
  // removed once the animation finishes. Skipped outright for
  // prefers-reduced-motion rather than firing an instant version of it.
  var DISCOUNT_CONFETTI_COLORS = ['#d4a62b', '#e8c767', '#6fcf97', '#b28ff0', '#ef8bc4', '#7ab2f0'];
  function celebrateDiscountReveal(cardEl) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var codeEl = cardEl.querySelector('.discount-code');
    if (!codeEl) return;
    var cardRect = cardEl.getBoundingClientRect();
    var codeRect = codeEl.getBoundingClientRect();
    var burst = document.createElement('div');
    burst.className = 'discount-confetti-burst';
    burst.style.left = (codeRect.left - cardRect.left + codeRect.width / 2) + 'px';
    burst.style.top = (codeRect.top - cardRect.top + codeRect.height / 2) + 'px';
    for (var i = 0; i < 14; i++) {
      var piece = document.createElement('span');
      piece.className = 'discount-confetti-piece';
      var angle = Math.random() * Math.PI * 2;
      var distance = 36 + Math.random() * 54;
      piece.style.setProperty('--x', (Math.cos(angle) * distance) + 'px');
      piece.style.setProperty('--y', (Math.sin(angle) * distance - 20) + 'px');
      piece.style.setProperty('--rot', (Math.random() * 540 - 270) + 'deg');
      piece.style.background = DISCOUNT_CONFETTI_COLORS[Math.floor(Math.random() * DISCOUNT_CONFETTI_COLORS.length)];
      piece.style.animationDelay = (Math.random() * 0.08) + 's';
      burst.appendChild(piece);
    }
    cardEl.appendChild(burst);
    setTimeout(function () { burst.remove(); }, 1000);
  }

  function discountUsageLabelHtml(usedCount) {
    return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>' +
      (usedCount === 0 ? "Haven't used this yet" : usedCount === 1 ? 'Used once' : 'Used ' + usedCount + ' times');
  }

  // Shared by every discount/perk card (LACMS discounts and MMG night
  // perks alike) — the code stays blurred behind a "Reveal code" button
  // until clicked, then a "Copy" button appears. Click handling for both
  // buttons is delegated site-wide, below, so this only needs to emit
  // the markup.
  function renderCodeReveal(code) {
    if (!code) return '';
    return '<div class="discount-code">' +
      '<span class="discount-code-label">Code</span>' +
      '<span class="discount-code-scratch">' +
        '<span class="discount-code-value">' + escapeHtml(code) + '</span>' +
        '<button type="button" class="discount-code-reveal-btn"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>Reveal code</button>' +
      '</span>' +
      '<button type="button" class="discount-code-copy-btn"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>Copy</button>' +
    '</div>';
  }

  // Site-wide delegated handling for the two buttons above — delegated
  // because discount/perk cards are always inserted after page load, so
  // binding directly to them at parse time would miss every one.
  document.addEventListener('click', function (e) {
    var revealBtn = e.target.closest('.discount-code-reveal-btn');
    if (revealBtn) {
      var revealWrap = revealBtn.closest('.discount-code');
      if (revealWrap) revealWrap.classList.add('is-revealed');

      // The celebration + reveal-count RPC only apply to the LACMS
      // discounts page — mmg-hub.html's perk cards share this exact
      // button/markup via renderCodeReveal() too, but their row ids
      // belong to mmg_perks, not public.discounts, so calling the RPC
      // for them would just fail a foreign key check for no reason.
      var discountCard = revealBtn.closest('#discounts-list .discount-card');
      if (discountCard) {
        celebrateDiscountReveal(discountCard);
        var discountId = discountCard.getAttribute('data-discount-id');
        if (discountId && window.supabaseClient) {
          supabaseClient.rpc('record_discount_reveal', { p_discount_id: discountId }).then(function (result) {
            if (result.error) console.error('Recording discount reveal failed:', result.error.message);
          });
        }
      }
      return;
    }
    var copyBtn = e.target.closest('.discount-code-copy-btn');
    if (copyBtn) {
      var copyWrap = copyBtn.closest('.discount-code');
      var valueEl = copyWrap && copyWrap.querySelector('.discount-code-value');
      if (!valueEl || !navigator.clipboard) return;
      navigator.clipboard.writeText(valueEl.textContent).then(function () {
        var original = copyBtn.innerHTML;
        copyBtn.textContent = 'Copied!';
        setTimeout(function () { copyBtn.innerHTML = original; }, 1500);
      });
      return;
    }
    var usageBtn = e.target.closest('[data-discount-usage-btn]');
    if (usageBtn) {
      var usageDiscountId = usageBtn.getAttribute('data-discount-id');
      if (!usageDiscountId || !window.supabaseClient || usageBtn.disabled) return;

      // While this button reads "Undo", tapping it means exactly that -
      // covers both "realised the mistake a few seconds later" and "the
      // accidental tap right after the first one", which a plain
      // confirm-before-counting dialog wouldn't catch on its own.
      if (usageBtn.classList.contains('is-undo')) {
        usageBtn.disabled = true;
        supabaseClient.rpc('undo_discount_used', { p_discount_id: usageDiscountId }).then(function (result) {
          usageBtn.disabled = false;
          if (result.error) { console.error('Undoing discount usage failed:', result.error.message); return; }
          var row = (result.data && result.data[0]) || {};
          updateDiscountUsageLabel(usageBtn, row.used_count || 0);
          endDiscountUsageUndoWindow(usageBtn);
        });
        return;
      }

      usageBtn.disabled = true;
      supabaseClient.rpc('record_discount_used', { p_discount_id: usageDiscountId }).then(function (result) {
        usageBtn.disabled = false;
        if (result.error) { console.error('Marking discount as used failed:', result.error.message); return; }
        var row = (result.data && result.data[0]) || {};
        updateDiscountUsageLabel(usageBtn, row.used_count || 0);
        startDiscountUsageUndoWindow(usageBtn);
      });
    }
  });

  function updateDiscountUsageLabel(usageBtn, usedCount) {
    var wrap = usageBtn.closest('[data-discount-usage]');
    var labelEl = wrap && wrap.querySelector('[data-discount-usage-label]');
    if (labelEl) {
      labelEl.innerHTML = discountUsageLabelHtml(usedCount);
      labelEl.classList.toggle('is-used', usedCount > 0);
      labelEl.classList.remove('discount-usage-bump');
      void labelEl.offsetWidth; // restart the bump animation even on repeat clicks
      labelEl.classList.add('discount-usage-bump');
    }
  }

  // A brief, counted-down "Undo" window right after tapping "I used
  // this" - the fix for "tapped it by accident, no way back". Turns the
  // same button into "Undo (N)" for a few seconds rather than adding a
  // confirm() dialog in front of every tap, which would get in the way
  // of the common case (genuinely using a discount again) just to catch
  // the rare one. Reverts to the normal button on its own once the
  // window closes, so a real re-use later still works the same as always.
  var DISCOUNT_USAGE_UNDO_SECONDS = 8;
  function startDiscountUsageUndoWindow(usageBtn) {
    var secondsLeft = DISCOUNT_USAGE_UNDO_SECONDS;
    usageBtn.classList.add('is-undo');
    usageBtn.textContent = 'Undo (' + secondsLeft + ')';
    usageBtn._discountUndoTimer = setTimeout(function tick() {
      secondsLeft -= 1;
      if (secondsLeft <= 0) {
        endDiscountUsageUndoWindow(usageBtn);
        return;
      }
      usageBtn.textContent = 'Undo (' + secondsLeft + ')';
      usageBtn._discountUndoTimer = setTimeout(tick, 1000);
    }, 1000);
  }
  function endDiscountUsageUndoWindow(usageBtn) {
    clearTimeout(usageBtn._discountUndoTimer);
    usageBtn._discountUndoTimer = null;
    usageBtn.classList.remove('is-undo');
    usageBtn.textContent = 'I used this';
  }

  // MMG portal: makes sure a self-registered external guest ends up with a
  // row in mmg_guests. Called after both sign-up and sign-in, since with
  // email confirmation on, signUp() doesn't return a live session — the
  // row can only actually be created once they have one, i.e. on their
  // first real sign-in after confirming. full_name/university survive
  // that gap because signUp() stores them in the user's own metadata.
  // No-ops for full Lincoln members (they already have a members row).
  function ensureMmgGuestProfile(session) {
    return supabaseClient
      .from('members')
      .select('id')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(function (memberResult) {
        if (memberResult.data) return;
        return supabaseClient
          .from('mmg_guests')
          .select('id')
          .eq('id', session.user.id)
          .maybeSingle()
          .then(function (guestResult) {
            if (guestResult.data) return;
            var meta = session.user.user_metadata || {};
            return supabaseClient.from('mmg_guests').insert({
              id: session.user.id,
              full_name: meta.full_name || session.user.email,
              university: meta.university || 'Not specified',
              activated_at: new Date().toISOString()
            });
          });
      });
  }

  // ---- Site-wide: keep the "Member login" nav link in sync with whether
  // there's actually a signed-in session, on every single page (not just
  // the login/hub pages). Without this, the link's label and destination
  // were hardcoded per page, so a signed-in member browsing the rest of
  // the site would still see "Member login" everywhere — which looks
  // exactly like being logged out, even though the session was fine the
  // whole time.
  var memberNavLinks = document.querySelectorAll('[data-member-nav-link]');
  var hideWhenSignedInEls = document.querySelectorAll('[data-hide-when-signed-in]');
  var showWhenSignedInEls = document.querySelectorAll('[data-show-when-signed-in]');

  if (memberNavLinks.length || hideWhenSignedInEls.length || showWhenSignedInEls.length) {
    supabaseClient.auth.getSession().then(function (result) {
      var session = result.data && result.data.session;
      var loggedIn = !!session;

      memberNavLinks.forEach(function (el) {
        el.href = loggedIn ? 'member-hub.html' : 'login.html';
        el.classList.toggle('is-signed-in', loggedIn);
        setNavLinkText(el, loggedIn ? 'Members hub' : 'Member login', loggedIn);
      });

      // "Join the society" / "Become a member" buttons are redundant once
      // you're already a member — hide them rather than nag someone who's
      // signed in to join a society they're already part of.
      hideWhenSignedInEls.forEach(function (el) {
        el.style.display = loggedIn ? 'none' : '';
      });

      // "Log out" only makes sense once there's actually a session to end.
      showWhenSignedInEls.forEach(function (el) {
        el.style.display = loggedIn ? '' : 'none';
      });

      // "Apply to be a mentee or mentor" (programmes.html, sankofa.html)
      // now opens a choice modal instead of linking straight to
      // join.html: mentee applications still need LACMS membership (the
      // modal routes to member-sankofa.html if already signed in, or
      // join.html to become a member first, exactly as before), but
      // mentor applications are a genuinely public short form right
      // inside the modal — no account needed at all.
      initSankofaApplyModal(loggedIn);

      // Once we know they're signed in, upgrade the label to their first
      // name — a much more obvious "yes, still you, still logged in" cue
      // than a generic label that doesn't change between pages. Also
      // figure out which hub they actually belong to: a full LACMS member
      // goes to member-hub.html as before, but an MMG-only guest has no
      // row in `members` at all — sending them there would just hit a
      // "couldn't find your profile" error, so point them at their own
      // mmg-hub.html instead.
      if (loggedIn) {
        supabaseClient
          .from('members')
          .select('full_name')
          .eq('id', session.user.id)
          .maybeSingle()
          .then(function (memberResult) {
            if (memberResult.data && memberResult.data.full_name) {
              var firstName = memberResult.data.full_name.trim().split(' ')[0];
              memberNavLinks.forEach(function (el) {
                setNavLinkText(el, 'Hi, ' + firstName, true);
              });
              return;
            }
            supabaseClient
              .from('mmg_guests')
              .select('full_name')
              .eq('id', session.user.id)
              .maybeSingle()
              .then(function (guestResult) {
                var fullName = guestResult.data && guestResult.data.full_name;
                if (fullName) {
                  var firstName = fullName.trim().split(' ')[0];
                  memberNavLinks.forEach(function (el) {
                    el.href = 'mmg-hub.html';
                    setNavLinkText(el, 'Hi, ' + firstName, true);
                  });
                  return;
                }
                // Not a member, not an MMG guest — check whether they're a
                // signed-in professional instead (they belong on the
                // members hub too, just with a different profile there).
                getProfessionalRow(session).then(function (proRow) {
                  if (!proRow || !proRow.full_name) return;
                  memberNavLinks.forEach(function (el) {
                    setNavLinkText(el, 'Hi, ' + greetingName(proRow.full_name), true);
                  });
                });
              });
          });
      }
    });
  }

  // ---- Sankofa apply modal (sankofa.html, programmes.html) — asks
  // mentee or mentor first, since the two have completely different
  // requirements: a mentee needs LACMS membership, a mentor doesn't need
  // an account at all, just a short public form submitted straight into
  // sankofa_mentor_applications (migration 029). One shared modal, built
  // once per page and reused for every [data-sankofa-apply] trigger on
  // it (there are two: the programme card and the page's own CTA).
  function initSankofaApplyModal(loggedIn) {
    var triggers = document.querySelectorAll('[data-sankofa-apply]');
    if (!triggers.length) return;

    var modal = document.getElementById('sankofa-apply-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'sankofa-apply-modal';
      modal.className = 'sankofa-apply-modal';
      modal.innerHTML =
        '<div class="sankofa-apply-modal-backdrop" data-sankofa-apply-close></div>' +
        '<div class="sankofa-apply-modal-panel" role="dialog" aria-modal="true" aria-labelledby="sankofa-apply-modal-title">' +
        '<button type="button" class="sankofa-apply-modal-close" data-sankofa-apply-close aria-label="Close">' +
        '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/></svg>' +
        '</button>' +

        '<div data-sankofa-apply-step="choice">' +
        '<h2 id="sankofa-apply-modal-title" style="margin-top:0;">Apply to Sankofa</h2>' +
        '<p>Are you applying as a mentee or a mentor?</p>' +
        '<div class="sankofa-apply-choice-grid">' +
        '<button type="button" class="sankofa-apply-choice-btn" data-sankofa-apply-choice="mentee">' +
        '<strong>Mentee</strong><span>Medicine student - LACMS membership required</span>' +
        '</button>' +
        '<button type="button" class="sankofa-apply-choice-btn" data-sankofa-apply-choice="mentor">' +
        '<strong>Mentor</strong><span>Doctor or healthcare professional - no account needed</span>' +
        '</button>' +
        '</div></div>' +

        '<div data-sankofa-apply-step="mentee" style="display:none;">' +
        '<h2 style="margin-top:0;">Mentee applications</h2>' +
        '<p>Open to LACMS members - Medicine students. Applications close Sunday 11 October 2026.</p>' +
        '<a class="btn btn-primary btn-block" id="sankofa-apply-mentee-cta" href="join.html">Continue</a>' +
        '</div>' +

        '<div data-sankofa-apply-step="mentor" style="display:none;">' +
        '<h2 style="margin-top:0;">Apply to mentor</h2>' +
        '<p>Takes under a minute - no account needed, we\'ll reach out by email.</p>' +
        '<form id="sankofa-mentor-quick-form">' +
        '<div class="field"><label for="sqf-name">Full name</label><input type="text" id="sqf-name" autocomplete="name" required></div>' +
        '<div class="field"><label for="sqf-email">Email</label><input type="email" id="sqf-email" autocomplete="email" required></div>' +
        '<div class="field"><label for="sqf-title">Job title</label><input type="text" id="sqf-title" placeholder="e.g. Consultant Cardiologist, F1 Doctor, GP" required></div>' +
        '<div class="field"><label for="sqf-org">Organisation <span style="font-weight:400; color: var(--color-text-faint);">(optional)</span></label><input type="text" id="sqf-org" placeholder="e.g. Nottingham University Hospitals NHS Trust"></div>' +
        '<div class="field"><label for="sqf-linkedin">LinkedIn <span style="font-weight:400; color: var(--color-text-faint);">(optional)</span></label><input type="url" id="sqf-linkedin" placeholder="https://linkedin.com/in/…"></div>' +
        '<div class="field"><label for="sqf-offer">Why do you want to mentor, or what can you offer?</label><textarea id="sqf-offer" maxlength="600" placeholder="A sentence or two is plenty - specialty, what you could help with, why it matters to you." required></textarea></div>' +
        '<p style="margin: var(--space-3) 0; font-size: 0.85rem; color: var(--color-text-faint); line-height: 1.55;">We use these details only to review your application and contact you. See the <a href="privacy.html" style="color: var(--color-gold-light);">privacy notice</a>.</p>' +
        '<button type="submit" class="btn btn-primary btn-block">Submit application</button>' +
        '<p id="sqf-status" class="auth-error" role="status" style="display:none;"></p>' +
        '</form></div>' +

        '<div data-sankofa-apply-step="success" style="display:none;">' +
        '<h2 style="margin-top:0;">Thank you</h2>' +
        '<p>We\'ve received your mentor application - the committee will be in touch by email.</p>' +
        '<button type="button" class="btn btn-outline" data-sankofa-apply-close>Close</button>' +
        '</div>' +

        '</div>';
      document.body.appendChild(modal);

      function showStep(step) {
        modal.querySelectorAll('[data-sankofa-apply-step]').forEach(function (el) {
          el.style.display = el.getAttribute('data-sankofa-apply-step') === step ? '' : 'none';
        });
      }
      function openModal() {
        showStep('choice');
        modal.classList.add('is-open');
        document.body.classList.add('lightbox-open');
      }
      function closeModal() {
        modal.classList.remove('is-open');
        document.body.classList.remove('lightbox-open');
      }
      modal._sankofaOpen = openModal;

      modal.querySelectorAll('[data-sankofa-apply-close]').forEach(function (el) {
        el.addEventListener('click', closeModal);
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && modal.classList.contains('is-open')) closeModal();
      });
      modal.querySelectorAll('[data-sankofa-apply-choice]').forEach(function (btn) {
        btn.addEventListener('click', function () { showStep(btn.getAttribute('data-sankofa-apply-choice')); });
      });

      var mentorQuickForm = modal.querySelector('#sankofa-mentor-quick-form');
      mentorQuickForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var statusEl = modal.querySelector('#sqf-status');
        hideMessage(statusEl);

        var name = modal.querySelector('#sqf-name').value.trim();
        var email = modal.querySelector('#sqf-email').value.trim();
        var title = modal.querySelector('#sqf-title').value.trim();
        var org = modal.querySelector('#sqf-org').value.trim();
        var linkedin = modal.querySelector('#sqf-linkedin').value.trim();
        var offer = modal.querySelector('#sqf-offer').value.trim();

        if (!name || !email || !title || !offer) {
          showMessage(statusEl, 'Fill in the required fields before submitting.');
          return;
        }

        var btn = mentorQuickForm.querySelector('button[type="submit"]');
        btn.disabled = true;

        supabaseClient
          .from('sankofa_mentor_applications')
          .insert({
            full_name: name,
            email: email,
            job_title: title,
            organisation: org || null,
            linkedin_url: linkedin || null,
            offer_statement: offer
          })
          .then(function (result) {
            btn.disabled = false;
            if (result.error) {
              showMessage(statusEl, result.error.message || 'Something went wrong - try again, or email acms@lincolnsu.com.');
              return;
            }
            mentorQuickForm.reset();
            showStep('success');
          });
      });
    }

    // Mentee CTA routes the same way the old href-rewrite used to:
    // straight to the real form if already signed in (either account
    // type), otherwise to join.html to become a member first.
    var menteeCta = modal.querySelector('#sankofa-apply-mentee-cta');
    if (menteeCta) menteeCta.href = loggedIn ? 'member-sankofa.html' : 'join.html';

    triggers.forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.preventDefault();
        modal._sankofaOpen();
      });
    });
  }

  // ---- Site-wide: "Log out" buttons in the header and mobile drawer ----
  var signOutButtons = document.querySelectorAll('[data-signout-btn]');
  signOutButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      btn.disabled = true;
      supabaseClient.auth.signOut().then(function () {
        window.location.href = 'index.html';
      });
    });
  });

  // ---- Homepage: the "Discounts & Opportunities" impact card starts
  // locked (pointing at member-login.html) and only unlocks — new href,
  // "you have access" badge — for signed-in LACMS members. Signed out,
  // professionals and MMG guests all correctly stay on the locked
  // default. ----
  var perksImpactCard = document.getElementById('perks-impact-card');
  if (perksImpactCard) {
    supabaseClient.auth.getSession().then(function (result) {
      var session = result.data && result.data.session;
      if (!session) return;
      checkIsMember(session).then(function (isMember) {
        if (!isMember) return;
        perksImpactCard.href = 'member-perks.html';
        var badge = document.getElementById('perks-impact-badge');
        if (badge) {
          badge.className = 'impact-badge impact-badge--green';
          badge.innerHTML = '<span class="impact-badge-dot" aria-hidden="true"></span> You have access';
        }
      });
    });
  }

  // ---- Homepage: the "Discover the LACMS Network" impact card — starts
  // locked the same way, but unlocks for any confirmed LACMS member OR
  // professional, since the Network itself (unlike Perks) isn't
  // committee-only. ----
  var networkImpactCard = document.getElementById('network-impact-card');
  if (networkImpactCard) {
    supabaseClient.auth.getSession().then(function (result) {
      var session = result.data && result.data.session;
      if (!session) return;
      function unlockNetworkCard() {
        networkImpactCard.href = 'member-network.html';
        var badge = document.getElementById('network-impact-badge');
        if (badge) {
          badge.className = 'impact-badge impact-badge--green';
          badge.innerHTML = '<span class="impact-badge-dot" aria-hidden="true"></span> You have access';
        }
      }
      supabaseClient
        .from('members')
        .select('id')
        .eq('id', session.user.id)
        .maybeSingle()
        .then(function (memberResult) {
          if (memberResult.data) {
            unlockNetworkCard();
            return;
          }
          getProfessionalRow(session).then(function (proRow) {
            if (proRow) unlockNetworkCard();
          });
        });
    });
  }

  function setNavLinkText(el, text, signedIn) {
    var label = el.querySelector('[data-member-nav-label]');
    var target = label || el;
    var greeting = signedIn && /^Hi, /.test(text);
    // "Hi, Name" alone doesn't say it can be clicked, so a small line says where it goes.
    var hiddenLabel = label && label.classList.contains('visually-hidden');
    target.innerHTML = signedIn
      ? '<span class="member-nav-dot" aria-hidden="true"></span>' + (greeting && !hiddenLabel
          ? '<span class="member-nav-name">' + text + '</span><span class="member-nav-sub">Open Member Hub &rarr;</span>'
          : text)
      : text;
    if (el.classList.contains('member-nav-avatar')) el.title = signedIn ? 'Go to your Member Hub' : '';
  }

  // ---- Login page: sign-in form + first-time "set your password" form ----
  // Members arrive at the set-password form via the invite/reset/signup
  // email link Supabase sends. This site's own createImplicitFlowClient()
  // calls (see the top of this file) deliberately force the older,
  // self-contained link format — #access_token=...&type=invite (or
  // recovery, or signup) in the URL hash — over this project's own PKCE
  // default, since a PKCE link only ever redeems in the exact browser
  // that requested it, and every one of these links is opened by someone
  // other than (or some device other than) whoever requested it. type=
  // signup is the one Supabase's own signUp() confirmation link carries —
  // easy to miss since it's neither "invite" nor "recovery," but it's
  // exactly the case the dashboard's Create Account panel produces
  // whenever the project has "Confirm email" switched on, and it needs
  // the same "let them set a password" treatment as the other two, not
  // silently falling through to a plain "you're signed in" redirect that
  // leaves them stuck on a password they were never shown. The ?code=
  // check stays as a catch-all for anything that still arrives via the
  // project's PKCE default (this site has no other flow — no OAuth, no
  // magic links — that ever produces a `code` param, so treating its
  // mere presence as "set a password" is safe here).
  var loginForm = document.getElementById('login-form');
  var setPasswordForm = document.getElementById('set-password-form');

  if (loginForm || setPasswordForm) {
    var loginStatus = document.getElementById('login-status');
    var setPasswordStatus = document.getElementById('set-password-status');

    var hash = window.location.hash || '';
    var search = window.location.search || '';
    var isRecoveryFlow = hash.indexOf('type=invite') !== -1
      || hash.indexOf('type=recovery') !== -1
      || hash.indexOf('type=signup') !== -1
      || search.indexOf('type=invite') !== -1
      || search.indexOf('type=recovery') !== -1
      || search.indexOf('type=signup') !== -1
      || /[?&]code=/.test(search);

    var recoveryFormShown = false;
    function showSetPasswordForm() {
      if (recoveryFormShown || !setPasswordForm) return;
      recoveryFormShown = true;
      if (loginForm) loginForm.classList.remove('is-active');
      setPasswordForm.classList.add('is-active');
    }

    if (isRecoveryFlow && setPasswordForm) {
      showSetPasswordForm();
    } else if (loginForm) {
      loginForm.classList.add('is-active');
    }

    // Supabase's client library auto-detects the invite/recovery
    // token in the URL and can strip it (history.replaceState) before
    // this script's isRecoveryFlow check above even runs — a race that
    // let "forgot password" links silently sign someone in and skip
    // straight to the hub without ever asking for a new password.
    // onAuthStateChange's PASSWORD_RECOVERY event is Supabase's own
    // race-free signal for exactly this case, so it's the final say:
    // it can show the set-password form even if the URL check above
    // missed it, and the "already signed in, go straight to the hub"
    // redirect below only fires once we're sure this ISN'T that case.
    var initialAuthHandled = false;
    supabaseClient.auth.onAuthStateChange(function (event, session) {
      if (event === 'PASSWORD_RECOVERY') {
        initialAuthHandled = true;
        showSetPasswordForm();
        return;
      }
      if (initialAuthHandled || recoveryFormShown) return;
      initialAuthHandled = true;
      if (session && loginForm && !isRecoveryFlow) {
        window.location.href = loginDestination();
      }
    });

    if (loginForm) {
      loginForm.addEventListener('submit', function (e) {
        e.preventDefault();
        hideMessage(loginStatus);
        var email = document.getElementById('login-email').value.trim();
        var password = document.getElementById('login-password').value;
        var btn = loginForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        supabaseClient.auth.signInWithPassword({ email: email, password: password })
          .then(function (result) {
            if (result.error) {
              showMessage(loginStatus, result.error.message);
              btn.disabled = false;
              return;
            }
            window.location.href = loginDestination();
          });
      });
    }

    // "Forgot your password?" — swaps in a small email-only form that
    // triggers Supabase's own reset email. The link it sends back lands
    // on this exact page with type=recovery in the URL, which the
    // isRecoveryFlow check above already treats identically to a fresh
    // invite — same set-password form, same flow, no separate handling
    // needed for the reset case itself.
    var forgotPasswordForm = document.getElementById('forgot-password-form');
    var forgotPasswordToggle = document.getElementById('forgot-password-toggle');
    var forgotPasswordBack = document.getElementById('forgot-password-back');
    if (forgotPasswordForm && forgotPasswordToggle) {
      var forgotPasswordStatus = document.getElementById('forgot-password-status');

      forgotPasswordToggle.addEventListener('click', function () {
        if (loginForm) loginForm.classList.remove('is-active');
        forgotPasswordForm.classList.add('is-active');
      });
      if (forgotPasswordBack) {
        forgotPasswordBack.addEventListener('click', function () {
          forgotPasswordForm.classList.remove('is-active');
          if (loginForm) loginForm.classList.add('is-active');
        });
      }

      forgotPasswordForm.addEventListener('submit', function (e) {
        e.preventDefault();
        hideMessage(forgotPasswordStatus);
        var email = document.getElementById('forgot-password-email').value.trim();
        var btn = forgotPasswordForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        // createImplicitFlowClient(), not supabaseClient directly — this
        // link is very often opened on a different device than the one
        // that requested it (check email on a phone after asking for a
        // reset on a laptop), which the site's default PKCE flow can't
        // support at all.
        createImplicitFlowClient().auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname })
          .then(function (result) {
            btn.disabled = false;
            if (result.error) {
              showMessage(forgotPasswordStatus, result.error.message);
              return;
            }
            forgotPasswordStatus.className = 'auth-error';
            forgotPasswordStatus.style.color = '#6fcf97';
            forgotPasswordStatus.style.borderColor = 'rgba(111, 207, 151, 0.35)';
            forgotPasswordStatus.style.background = 'rgba(30, 122, 70, 0.1)';
            showMessage(forgotPasswordStatus, "Check your email for a reset link - it may take a minute to arrive.");
          });
      });
    }

    if (setPasswordForm) {
      setPasswordForm.addEventListener('submit', function (e) {
        e.preventDefault();
        hideMessage(setPasswordStatus);
        var password = document.getElementById('set-password-password').value;
        var confirmPassword = document.getElementById('set-password-confirm').value;

        if (password.length < 8) {
          showMessage(setPasswordStatus, 'Password must be at least 8 characters.');
          return;
        }
        if (password !== confirmPassword) {
          showMessage(setPasswordStatus, "Passwords don't match - try again.");
          return;
        }

        var btn = setPasswordForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        supabaseClient.auth.updateUser({ password: password })
          .then(function (result) {
            if (result.error) {
              showMessage(setPasswordStatus, result.error.message);
              btn.disabled = false;
              return;
            }
            // Marks this account "fully set up" for the president's
            // dashboard — awaited before navigating away so the request
            // isn't cut off mid-flight by the redirect.
            supabaseClient.rpc('mark_account_activated').then(function () {
              window.location.href = loginDestination();
            });
          });
      });
    }
  }

  // ---- Member hub page: auth gate + profile + digital membership card ----
  var hubContent = document.getElementById('member-hub-content');
  if (hubContent) {
    var authGate = document.getElementById('auth-gate');
    var hubError = document.getElementById('hub-error');
    var hubSessionUserId = null;

    supabaseClient.auth.getSession().then(function (result) {
      var session = result.data && result.data.session;
      if (!session) {
        window.location.href = 'member-login.html';
        return;
      }
      hubSessionUserId = session.user.id;
      loadProfile(session);
      loadFeed();
      loadRecentJoins();

      // The dashboard quick-link card — hidden from everyone except the
      // president and Executive Committee members, not just styled as
      // locked. Matches the same two-role check the dashboard page
      // itself enforces for real (via is_president()/is_dashboard_admin()
      // in the RPCs behind it) — this is only ever the UX shortcut.
      var presidentCard = document.getElementById('president-dashboard-card');
      if (session.user.id === PRESIDENT_UID) {
        if (presidentCard) presidentCard.style.display = '';
      } else if (presidentCard) {
        // Anyone the Hub Access rules give at least one dashboard section
        // (by default: Executive Committee members). If the rules can't
        // be loaded, the original Executive-Committee-only check.
        getHubAccess().then(function (access) {
          if (access) {
            if (DASHBOARD_FEATURES.some(function (f) { return access[f] && access[f].allowed; })) presidentCard.style.display = '';
            return;
          }
          supabaseClient
            .from('members')
            .select('member_type')
            .eq('id', session.user.id)
            .maybeSingle()
            .then(function (memberResult) {
              if (memberResult.data && memberResult.data.member_type === 'executive_committee') {
                presidentCard.style.display = '';
              }
            });
        });
      }

    });

    var FEED_CATEGORY = {
      announcement: { label: 'Announcement', accent: 'gold' },
      news: { label: 'News', accent: 'purple' },
      update: { label: 'Update', accent: 'green' },
      urgent: { label: 'Urgent', accent: 'red' }
    };

    function loadFeed() {
      var feedList = document.getElementById('feed-list');
      if (!feedList) return;
      var feedSection = document.getElementById('member-feed-section');
      var feedEmpty = document.getElementById('feed-empty');

      getHubAccess().then(function (access) {
        // No access to the feed (Hub Access rules): leave the section
        // hidden rather than showing an empty "No news yet".
        if (!hubFeatureAllowed(access, 'news_feed', true)) return null;
        // Members Hub: js/hub-feed.js draws the feed with likes and comments.
        if (window.lacmsHubFeed) { window.lacmsHubFeed.load(); return null; }
        return supabaseClient
          .from('announcements')
          .select('*')
          .order('pinned', { ascending: false })
          .order('published_at', { ascending: false });
      }).then(function (result) {
          if (!result) return;
          if (feedSection) feedSection.style.display = '';
          var rows = result.data || [];
          if (!rows.length) {
            if (feedEmpty) feedEmpty.style.display = 'block';
            return;
          }
          feedList.innerHTML = rows.map(renderFeedItem).join('');
        });
    }

    function renderFeedItem(row) {
      var meta = FEED_CATEGORY[row.category] || FEED_CATEGORY.announcement;
      var pinHtml = row.pinned
        ? '<span class="feed-item-pin" title="Pinned"><svg class="icon" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2a1 1 0 0 1 1 1v6.5l3.4 3.9a1 1 0 0 1-.75 1.6H13v6a1 1 0 1 1-2 0v-6H6.35a1 1 0 0 1-.75-1.6L9 9.5V3a1 1 0 0 1 1-1h2Z"/></svg></span>'
        : '';
      var classes = 'feed-item feed-item--' + meta.accent + (row.pinned ? ' feed-item--pinned' : '');
      var fromHtml = row.posted_by
        ? '<p class="feed-item-from">- ' + escapeHtml(row.posted_by) + '</p>'
        : '';
      return '<article class="' + classes + '">' +
        '<div class="feed-item-meta">' + pinHtml + newBadgeHtml(row.published_at) +
        '<span class="feed-item-tag">' + escapeHtml(meta.label) + '</span>' +
        '<span class="feed-item-date">' + escapeHtml(timeAgo(row.published_at)) + '</span></div>' +
        '<h3 class="feed-item-title">' + escapeHtml(row.title) + '</h3>' +
        '<p class="feed-item-body">' + escapeHtml(row.body) + '</p>' +
        fromHtml +
        '</article>';
    }

    // A compact "N people just joined" banner, fed by network_join_events
    // (migration 020) — only surfaced here if someone's actually joined
    // recently, so it never sits around claiming to be "recent" forever.
    // 30 days rather than a tighter window — this is a small, pre-launch
    // society where new accounts get added in occasional bursts (a
    // committee session, not a steady daily trickle), so a short window
    // was going quiet between bursts and making the banner look broken
    // even though nothing was actually wrong.
    function loadRecentJoins() {
      var banner = document.getElementById('network-recent-joins');
      var bannerText = document.getElementById('network-recent-joins-text');
      if (!banner || !bannerText) return;

      var since = new Date();
      since.setDate(since.getDate() - 30);
      var sinceIso = since.toISOString();

      getHubAccess().then(function (access) {
        // Names of who joined the Network - only for people the Hub
        // Access rules let into the Network.
        if (!hubFeatureAllowed(access, 'network', true)) return null;
        return supabaseClient
          .from('network_join_events')
          .select('full_name, event_type')
          .gte('created_at', sinceIso)
          .order('created_at', { ascending: false });
      }).then(function (result) {
          if (!result) return;
          // A failed query used to just render nothing here — no banner,
          // no error, indistinguishable from "no one's joined recently"
          // from the outside. Logging it means a real problem (RLS,
          // a renamed column, whatever) is at least visible in the
          // console instead of silently looking like the feature
          // vanished.
          if (result.error) {
            console.error('Recent joins banner failed to load:', result.error.message);
            return;
          }
          // Deduped first (see dedupeJoinEventsByName) so a re-added
          // account within the window can't inflate the count or push
          // a real second person out of the first three names shown.
          var deduped = dedupeJoinEventsByName(result.data || []);
          if (!deduped.length) return;

          // Only professionals are named here - students who joined are
          // folded into the "and N others" count instead (the Network
          // page's own ticker/history still lists everyone by name).
          var professionals = deduped.filter(function (r) { return r.event_type === 'professional'; });
          var shown = professionals.slice(0, 3);
          var names = shown.map(function (r) { return '<strong>' + escapeHtml(r.full_name) + '</strong>'; });
          var extra = deduped.length - names.length;
          var text;
          if (!names.length) {
            text = deduped.length + (deduped.length === 1 ? ' new member' : ' new members') + ' just joined the Network.';
          } else if (extra <= 0) {
            text = names.length === 1
              ? names[0] + ' just joined the Network.'
              : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] + ' just joined the Network.';
          } else {
            text = names.join(', ') + ' and ' + extra + (extra === 1 ? ' other' : ' others') + ' just joined the Network.';
          }
          bannerText.innerHTML = text;
          banner.style.display = 'flex';
        });
    }

    function loadProfile(session) {
      supabaseClient
        .from('members')
        .select('*')
        .eq('id', session.user.id)
        .single()
        .then(function (result) {
          if (result.data) {
            if (authGate) authGate.style.display = 'none';
            renderProfile(result.data, session);
            // Perks is open to every LACMS member now, not just
            // committee; Sankofa is Medicine-only — showHubContent reads
            // the row itself to work out which cards to show.
            showHubContent(result.data);
            return;
          }
          // No members row yet — they might be a member the committee
          // pre-added before they signed up (a pending_members row,
          // matched and claimed by email), or a professional. Try both
          // before giving up.
          supabaseClient.rpc('claim_member_profile').then(function (claimResult) {
            var claimedRow = claimResult.data && claimResult.data[0];
            if (claimedRow) {
              if (authGate) authGate.style.display = 'none';
              renderProfile(claimedRow, session);
              showHubContent(claimedRow);
              return;
            }
            loadProfessionalProfile(session);
          });
        });
    }

    // A signed-in user with no `members` row might be a professional
    // instead — e.g. a doctor or pharmacist the committee added to the
    // Network. claim_professional_profile() links their auth account to
    // the network_professionals row the committee already created for
    // them (matched by email) the first time they land here; it's a
    // no-op on every visit after that. Only if that finds nothing either
    // do we fall back to the original "not set up yet" error.
    function loadProfessionalProfile(session) {
      supabaseClient.rpc('claim_professional_profile').then(function () {
        getProfessionalRow(session).then(function (proRow) {
          if (authGate) authGate.style.display = 'none';
          if (!proRow) {
            showMessage(hubError, "We couldn't find your membership profile yet - the committee may still be setting it up. Email acms@lincolnsu.com if this doesn't resolve soon.");
            return;
          }
          renderProfessionalProfile(proRow, session);
          // Professionals have no members row, so no course to check —
          // every one of these cards stays locked/hidden for them.
          showHubContent(null);
        });
      });
    }

    // Shared by both profile types — reveals the hub content/links grid,
    // toggles the locked/live Perks card (open to any LACMS member),
    // and shows the Sankofa card only for Medicine members specifically
    // — not a locked/"coming soon" state, just not shown at all for
    // anyone else, since it's a real, live feature that simply isn't
    // for them rather than something not built yet. MoTM nomination is
    // open to every member and professional alike (not gated at all,
    // see motm.html's own nomination form), so its card always shows
    // unlocked here regardless. `member` is the signed-in member's own
    // row, or null for a professional (who gets every one of these
    // locked/hidden, same as before).
    function showHubContent(member) {
      getHubAccess().then(function (access) {
        hubContent.style.display = '';
        var linksSection = document.getElementById('member-hub-content-links');
        if (linksSection) linksSection.style.display = '';

        // Which cards someone sees comes from the Hub Access rules; if
        // those can't be loaded, the rules these cards used before.
        var isPresident = !!(hubSessionUserId && hubSessionUserId === PRESIDENT_UID);
        applyHubCard(access, 'perks', 'perks-card', 'perks-locked-card', !!member);
        applyHubCard(access, 'sankofa', 'sankofa-apply-card', null, !!(member && /medicine/i.test(member.course || '')));
        applyHubCard(access, 'network', 'network-card', 'network-locked-card', isPresident);
        applyHubCard(access, 'motm_nominate', 'motm-nominate-card', 'motm-locked-card', true);
        // LACMS Resources: if the rules can't be read, executives only.
        var isExecViewer = isPresident || !!(member && member.member_type === 'executive_committee');
        applyHubCard(access, 'resources', 'resources-card', 'resources-locked-card', isExecViewer);
        var resourcesCard = document.getElementById('resources-card');
        if (resourcesCard && resourcesCard.style.display !== 'none' && isExecViewer) {
          // Executives see how many submissions are waiting for review.
          supabaseClient.rpc('get_resource_counts').then(function (r) {
            if (r.error) return;
            var rows = r.data || [];
            var allRow = rows.filter(function (row) { return row.course === '__all'; })[0];
            var pending = allRow ? (allRow.pending_count || 0) : rows.reduce(function (sum, row) { return sum + (row.pending_count || 0); }, 0);
            if (pending > 0 && !resourcesCard.querySelector('.nudge-badge')) {
              resourcesCard.style.position = 'relative';
              resourcesCard.insertAdjacentHTML('beforeend', '<span class="nudge-badge"><span class="nudge-badge-dot" aria-hidden="true"></span>' + pending + ' to review</span>');
            }
          });
        }
      });
    }

    // Shows the live card when allowed; otherwise a locked "coming soon"
    // card or nothing, per the rule's "without access" setting (and only
    // where a locked variant of that card actually exists).
    function applyHubCard(access, feature, liveId, lockedId, fallbackAllowed) {
      var allowed = hubFeatureAllowed(access, feature, fallbackAllowed);
      var display = access && access[feature] ? access[feature].blockedDisplay : 'locked';
      var live = document.getElementById(liveId);
      var locked = lockedId ? document.getElementById(lockedId) : null;
      if (live) live.style.display = allowed ? '' : 'none';
      if (locked) locked.style.display = (!allowed && display === 'locked') ? '' : 'none';
    }

    function togglePair(liveId, lockedId, isCommittee) {
      var live = document.getElementById(liveId);
      var locked = document.getElementById(lockedId);
      if (live) live.style.display = isCommittee ? '' : 'none';
      if (locked) locked.style.display = isCommittee ? 'none' : '';
    }

    function renderProfile(member, session) {
      checkTermsGate(member);
      renderMemberCardFields(member);
      var courseYear = [member.course, member.year_of_study].filter(Boolean).join(' · ');
      var typeLabel = MEMBER_TYPE_LABELS[member.member_type] || MEMBER_TYPE_LABELS.member;

      setText('member-course-year-2', courseYear);
      setText('member-number-2', member.membership_number);
      setText('member-email', session.user.email);
      setText('member-type-2', typeLabel);

      // committee_role (e.g. "President") is optional free text — only
      // show it in the details list when it's set (the card's own copy
      // is handled by renderMemberCardFields above).
      var roleRow = document.getElementById('member-role-row');
      if (member.committee_role) {
        if (roleRow) {
          roleRow.style.display = '';
          setText('member-role-2', member.committee_role);
        }
      } else if (roleRow) {
        roleRow.style.display = 'none';
      }

      document.querySelectorAll('[data-member-name-inline]').forEach(function (el) {
        el.textContent = member.full_name;
      });

      // Being a LACMS member doesn't automatically mean being an MMG
      // attendee — only show the MMG section (and the right feed inside
      // it) once the committee has actually flagged this member.
      if (member.mmg_attendee || member.mmg_committee) {
        var mmgSection = document.getElementById('member-hub-mmg-section');
        if (mmgSection) mmgSection.style.display = '';
        loadMmgFeed('mmg_attendee_updates', 'member-hub-mmg-updates-list', 'member-hub-mmg-updates-empty', 'MMG update', 'gold');
      }
      if (member.mmg_committee) {
        var mmgCommitteeSection = document.getElementById('member-hub-mmg-committee-section');
        if (mmgCommitteeSection) mmgCommitteeSection.style.display = '';
        loadMmgFeed('mmg_updates', 'member-hub-mmg-committee-list', 'member-hub-mmg-committee-empty', 'Planning update', 'purple');
      }
    }

    // ---- One-time terms-of-use gate (migration 047) — blocks the hub
    // behind a modal, no close button and no backdrop-dismiss, until a
    // member explicitly agrees. Checked here rather than once at
    // sign-in, since terms_accepted_at applies to every member row, not
    // just ones created via the new account-request flow - an existing
    // member logging in for the first time after this shipped needs to
    // see it too, exactly as if their account were brand new. Built
    // once, reused on every subsequent load (same pattern as the
    // account-edit modal on the dashboard). ----
    function buildTermsGateModal() {
      if (document.getElementById('terms-gate-modal')) return;
      var modal = document.createElement('div');
      modal.id = 'terms-gate-modal';
      modal.className = 'network-modal';
      modal.style.display = 'none';
      modal.innerHTML =
        '<div class="network-modal-backdrop"></div>' +
        '<div class="network-modal-panel" role="dialog" aria-modal="true" aria-labelledby="terms-gate-title" style="max-height: 90vh; overflow-y: auto;">' +
        '<h2 id="terms-gate-title" style="margin-top:0;">Welcome to LACMS</h2>' +
        '<p style="color: var(--color-text-muted); line-height: 1.6;">Before you carry on, please read how we look after your information. The short version:</p>' +
        '<ul style="color: var(--color-text-muted); line-height: 1.6; padding-left: 1.2rem; list-style: disc;">' +
        '<li>We use your name, course, year and how you use this site to run the society: your membership, events, perks, the Network and Sankofa.</li>' +
        '<li>We never sell it, and we don\'t use advertising or social-media tracking. Visit counting only happens if you allow it.</li>' +
        '<li>Your student number is only used to check your membership with the Students\' Union.</li>' +
        '<li>You can download your data, correct it, or ask us to delete it, any time, from <strong>My data &amp; privacy</strong> on your hub.</li></ul>' +
        '<p style="line-height: 1.6;"><a href="privacy.html" target="_blank" rel="noopener" style="color: var(--color-gold-light);">Read the full privacy notice</a> &middot; <a href="terms.html" target="_blank" rel="noopener" style="color: var(--color-gold-light);">Terms of use</a></p>' +
        '<label class="checkbox-option" style="margin: var(--space-4) 0;"><input type="checkbox" id="terms-gate-checkbox"> I have read the privacy notice and the terms of use.</label>' +
        '<button type="button" class="btn btn-primary btn-block" id="terms-gate-accept-btn" disabled>Continue</button>' +
        '<p id="terms-gate-status" class="auth-error" role="status" style="display:none; margin-top: var(--space-3);"></p>' +
        '<p style="margin-top: var(--space-4); margin-bottom: 0; text-align: center;"><button type="button" class="link-button" id="terms-gate-decline-btn" style="color: var(--color-text-faint); font-size: 0.85rem;">I\'d rather not &ndash; log me out</button></p>' +
        '</div>';
      document.body.appendChild(modal);

      var checkbox = document.getElementById('terms-gate-checkbox');
      var acceptBtn = document.getElementById('terms-gate-accept-btn');
      checkbox.addEventListener('change', function () { acceptBtn.disabled = !checkbox.checked; });

      acceptBtn.addEventListener('click', function () {
        var statusEl = document.getElementById('terms-gate-status');
        hideMessage(statusEl);
        acceptBtn.disabled = true;
        acceptBtn.textContent = 'Saving…';
        // accept_terms() sets the members-row timestamp (not applicable to professionals, so its
        // error is ignored for them); privacy_acknowledge() records which version of the privacy
        // notice they read (migration 110 - ignored if it hasn't been run yet).
        var version = window.LACMS_PRIVACY_VERSION || '';
        supabaseClient.rpc('accept_terms').then(function (result) {
          if (result.error && !gateIsProfessional) {
            acceptBtn.disabled = false;
            acceptBtn.textContent = 'Continue';
            showMessage(statusEl, "Couldn't save that - try again, or email acms@lincolnsu.com if it keeps happening.");
            return;
          }
          return supabaseClient.rpc('privacy_acknowledge', { p_version: version }).then(function () {
            modal.style.display = 'none';
          }, function () { modal.style.display = 'none'; });
        });
      });

      document.getElementById('terms-gate-decline-btn').addEventListener('click', function () {
        supabaseClient.auth.signOut().then(function () {
          window.location.href = 'member-login.html';
        });
      });
    }

    var gateIsProfessional = false;
    function checkTermsGate(member) {
      if (!member.terms_accepted_at) {
        buildTermsGateModal();
        document.getElementById('terms-gate-modal').style.display = 'flex';
        return;
      }
      checkPrivacyVersion();
    }
    // If the privacy notice has changed since someone last read it (migration 110 records the
    // version), show the same modal again. Applies to professionals too. If 110 hasn't been run,
    // the call fails and nothing is shown.
    function checkPrivacyVersion() {
      var current = window.LACMS_PRIVACY_VERSION;
      if (!current) return;
      supabaseClient.rpc('privacy_ack_status').then(function (res) {
        if (res.error || !res.data || res.data.version === current) return;
        buildTermsGateModal();
        document.getElementById('terms-gate-modal').style.display = 'flex';
      }, function () {});
    }

    // Professionals get their own card/details variant — title and
    // organisation instead of course/year and membership number, since
    // those fields don't mean anything for a doctor or pharmacist. The
    // shared actions below (Network, edit profile, change password, log
    // out) work exactly the same for both, so those markup blocks aren't
    // duplicated.
    function renderProfessionalProfile(pro, session) {
      gateIsProfessional = true;
      checkPrivacyVersion();
      var categoryLabel = PROFESSIONAL_CATEGORY_LABELS[pro.category] || PROFESSIONAL_CATEGORY_LABELS.other;

      setText('professional-full-name', pro.full_name);
      setText('professional-title', pro.title);
      setText('professional-organisation', pro.organisation);
      setText('professional-email', session.user.email);
      setText('professional-category-badge', categoryLabel);
      setText('professional-category-2', categoryLabel);
      setText('professional-title-2', pro.title);
      setText('professional-organisation-2', pro.organisation);

      document.querySelectorAll('[data-member-name-inline]').forEach(function (el) {
        el.textContent = pro.full_name;
      });

      var memberCard = document.getElementById('member-card-member');
      var proCard = document.getElementById('member-card-professional');
      if (memberCard) memberCard.style.display = 'none';
      if (proCard) proCard.style.display = '';

      var memberDetails = document.getElementById('member-details-member');
      var proDetails = document.getElementById('member-details-professional');
      if (memberDetails) memberDetails.style.display = 'none';
      if (proDetails) proDetails.style.display = '';
    }

    var logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', function () {
        supabaseClient.auth.signOut().then(function () {
          window.location.href = 'member-login.html';
        });
      });
    }

    var networkProfileToggle = document.getElementById('network-profile-toggle');
    var networkProfileForm = document.getElementById('network-profile-form');
    if (networkProfileToggle && networkProfileForm) {
      var networkProfileLoaded = false;

      networkProfileToggle.addEventListener('click', function () {
        var isOpen = networkProfileForm.style.display !== 'none';
        networkProfileForm.style.display = isOpen ? 'none' : 'block';
        if (!isOpen && !networkProfileLoaded) {
          networkProfileLoaded = true;
          supabaseClient.auth.getSession().then(function (result) {
            var session = result.data && result.data.session;
            if (!session) return;
            // A professional's LinkedIn/bio lives on their own
            // network_professionals row, not member_profiles.
            getProfessionalRow(session).then(function (proRow) {
              if (proRow) {
                document.getElementById('network-linkedin').value = proRow.linkedin_url || '';
                document.getElementById('network-bio').value = proRow.bio || '';
                return;
              }
              supabaseClient
                .from('member_profiles')
                .select('linkedin_url, bio')
                .eq('id', session.user.id)
                .maybeSingle()
                .then(function (profileResult) {
                  if (!profileResult.data) return;
                  document.getElementById('network-linkedin').value = profileResult.data.linkedin_url || '';
                  document.getElementById('network-bio').value = profileResult.data.bio || '';
                });
            });
          });
        }
      });

      networkProfileForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var statusEl = document.getElementById('network-profile-status');
        hideMessage(statusEl);
        var linkedinUrl = document.getElementById('network-linkedin').value.trim();
        var bio = document.getElementById('network-bio').value.trim();

        supabaseClient.auth.getSession().then(function (result) {
          var session = result.data && result.data.session;
          if (!session) return;

          var btn = networkProfileForm.querySelector('button[type="submit"]');
          btn.disabled = true;

          // A professional's LinkedIn/bio lives on their own
          // network_professionals row — updated through a narrow RPC
          // rather than a direct table update, so they can only ever
          // touch those two fields, not their committee-set title,
          // category or is_active.
          getProfessionalRow(session).then(function (proRow) {
            var savePromise = proRow
              ? supabaseClient.rpc('update_professional_profile', {
                  p_linkedin_url: linkedinUrl || null,
                  p_bio: bio || null
                })
              : supabaseClient.from('member_profiles').upsert({
                  id: session.user.id,
                  linkedin_url: linkedinUrl || null,
                  bio: bio || null,
                  updated_at: new Date().toISOString()
                });

            savePromise.then(function (saveResult) {
              btn.disabled = false;
              if (saveResult.error) {
                showMessage(statusEl, saveResult.error.message);
                return;
              }
              statusEl.style.color = 'var(--color-gold-light)';
              showMessage(statusEl, 'Saved - this is what other members see on your Network card.');
            });
          });
        });
      });
    }

    var changePasswordToggle = document.getElementById('change-password-toggle');
    var changePasswordForm = document.getElementById('change-password-form');
    if (changePasswordToggle && changePasswordForm) {
      changePasswordToggle.addEventListener('click', function () {
        var isOpen = changePasswordForm.style.display !== 'none';
        changePasswordForm.style.display = isOpen ? 'none' : 'block';
      });

      changePasswordForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var statusEl = document.getElementById('change-password-status');
        hideMessage(statusEl);
        var password = document.getElementById('new-password').value;
        var confirmPassword = document.getElementById('new-password-confirm').value;

        if (password.length < 8) {
          showMessage(statusEl, 'Password must be at least 8 characters.');
          return;
        }
        if (password !== confirmPassword) {
          showMessage(statusEl, "Passwords don't match - try again.");
          return;
        }

        var btn = changePasswordForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        supabaseClient.auth.updateUser({ password: password }).then(function (result) {
          btn.disabled = false;
          if (result.error) {
            showMessage(statusEl, result.error.message);
            return;
          }
          changePasswordForm.reset();
          statusEl.className = 'auth-error';
          statusEl.style.color = '#6fcf97';
          statusEl.style.borderColor = 'rgba(111, 207, 151, 0.35)';
          statusEl.style.background = 'rgba(30, 122, 70, 0.1)';
          showMessage(statusEl, 'Password updated.');
        });
      });
    }
  }

  // ---- Members Perks page: discounts + members-first opportunities ----
  var perksContent = document.getElementById('member-perks-content');
  if (perksContent) {
    var perksAuthGate = document.getElementById('auth-gate');
    var perksLocked = document.getElementById('perks-locked');
    var isPresidentViewer = false;

    // Reposition button icon (feather "move") / its "Done" state (a
    // checkmark) - swapped via innerHTML rather than keeping two hidden
    // SVGs around, since only one is ever shown at a time.
    var REPOSITION_ICON_SVG = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/><polyline points="15 19 12 22 9 19"/><polyline points="19 9 22 12 19 15"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/></svg>';
    var REPOSITION_DONE_ICON_SVG = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
    // At most one card is ever being repositioned at a time; both reset
    // to null whenever loadPerks() re-renders the list from scratch, so
    // stale references never point at detached DOM nodes.
    var repositioningCard = null;
    var repositionDrag = null;

    supabaseClient.auth.getSession().then(function (result) {
      var session = result.data && result.data.session;
      if (!session) {
        window.location.href = 'member-login.html';
        return;
      }
      isPresidentViewer = session.user.id === PRESIDENT_UID;
      Promise.all([checkIsMember(session), getHubAccess()]).then(function (gate) {
        var isMember = gate[0];
        if (!hubFeatureAllowed(gate[1], 'perks', isMember)) {
          if (perksAuthGate) perksAuthGate.style.display = 'none';
          if (perksLocked) perksLocked.style.display = 'flex';
          return;
        }
        // The member's own digital card at the top of the page — same
        // card as member-hub.html (renderMemberCardFields), just this
        // page's own copy of the markup. checkIsMember above only
        // selected id, so this fetches the full row; a members row is
        // guaranteed to exist by this point (that's what checkIsMember
        // just confirmed), never a professional.
        supabaseClient.from('members').select('*').eq('id', session.user.id).maybeSingle().then(function (result) {
          if (result.data) renderMemberCardFields(result.data);
        });
        loadPerks();
      });
    });

    function loadPerks() {
      repositioningCard = null;
      repositionDrag = null;
      var monthLabel = document.getElementById('discounts-month-label');
      if (monthLabel) monthLabel.textContent = new Date().toLocaleDateString('en-GB', { month: 'long' }) + "'s";

      Promise.all([
        supabaseClient.from('discounts').select('*').order('sort_order', { ascending: true }),
        supabaseClient.from('member_opportunities').select('*').order('sort_order', { ascending: true }),
        // The signed-in member's own reveal/used counters (migration
        // 042) — RLS only ever returns their own rows, so this is safe
        // to fetch unfiltered; folded into each discount card below so
        // "Used 3 times" survives a reload instead of resetting to zero.
        supabaseClient.from('discount_usage').select('discount_id, reveal_count, used_count')
      ]).then(function (results) {
        if (perksAuthGate) perksAuthGate.style.display = 'none';
        perksContent.style.display = '';

        var usageByDiscountId = {};
        (results[2].data || []).forEach(function (u) {
          usageByDiscountId[u.discount_id] = u;
        });
        if (results[2].error) console.error('Loading discount usage failed:', results[2].error.message);

        // Shuffled fresh on every load (not just once per session) so
        // the same handful of partners at the top doesn't quietly become
        // the only ones anyone actually scrolls to - sort_order above
        // still matters for literally everything else that reads this
        // table (the dashboard, Table Editor), this only reorders the
        // member-facing list itself.
        var discounts = shuffleArray(results[0].data || []);
        renderPerkList(discounts, document.getElementById('discounts-list'), document.getElementById('discounts-empty'), function (row) {
          return renderDiscountCard(row, usageByDiscountId[row.id], isPresidentViewer);
        });
        var countLine = document.getElementById('discounts-count-line');
        if (countLine) countLine.textContent = discounts.length ? (discounts.length === 1 ? '1 partner live right now' : discounts.length + ' partners live right now') : '';

        renderOpportunitiesTeaser(results[1].data || []);
      });
    }

    function renderPerkList(rows, listEl, emptyEl, cardFn) {
      if (!listEl) return;
      rows = rows || [];
      if (!rows.length) {
        if (emptyEl) emptyEl.style.display = 'block';
        return;
      }
      listEl.innerHTML = rows.map(cardFn).join('');
    }

    // Members-first opportunities get a "coming soon" tease rather than
    // being shown in full — real titles/descriptions still render (so
    // there's something genuine behind the blur, not placeholder text),
    // just behind the same blur + gradient + floating-card treatment
    // opportunities.html already uses for its own signed-out preview.
    function renderOpportunitiesTeaser(rows) {
      var wrap = document.getElementById('member-opportunities-wrap');
      var listEl = document.getElementById('member-opportunities-list');
      var emptyEl = document.getElementById('member-opportunities-empty');
      if (!wrap || !listEl) return;
      if (!rows.length) {
        wrap.style.display = 'none';
        if (emptyEl) emptyEl.style.display = 'block';
        return;
      }
      if (emptyEl) emptyEl.style.display = 'none';
      listEl.innerHTML = rows.map(renderOpportunityCard).join('');
      wrap.style.display = '';
    }

    function cardLink(url, label) {
      var safe = safeUrl(url);
      if (!safe) return '';
      return '<a class="card-link" href="' + safe + '" target="_blank" rel="noopener">' + label +
        '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg></a>';
    }

    function renderDiscountCard(row, usage, isPresidentViewer) {
      usage = usage || { reveal_count: 0, used_count: 0 };
      var initial = escapeHtml((row.partner_name || '?').trim().charAt(0).toUpperCase());
      var isLounge11 = /lounge\s*11/i.test(row.partner_name || '');
      var imageUrl = safeUrl(row.image_url);
      // Validated strictly (NN% NN%) before going into an inline style
      // attribute - image_position is free text in the database, and
      // while only the president can write it (migration 044's RPC
      // already validates server-side), this is cheap insurance against
      // a malformed/stale value breaking the attribute on render.
      var imagePos = (row.image_position && /^\d{1,3}% \d{1,3}%$/.test(row.image_position)) ? row.image_position : '50% 50%';
      var cardClass = 'card discount-card' +
        (isLounge11 ? ' discount-card--pink' : '') +
        (imageUrl ? ' discount-card--has-image' : '');
      var styleAttr = imageUrl ? ' style="--card-bg-image: url(\'' + escapeHtml(imageUrl) + '\'); --card-bg-pos: ' + imagePos + ';"' : '';

      var isNew = row.created_at && (Date.now() - new Date(row.created_at).getTime()) < 14 * 24 * 60 * 60 * 1000;
      var topHtml = '<div class="discount-card-top"><span class="discount-card-badge" aria-hidden="true">' + initial + '</span>' +
        (isNew ? '<span class="new-badge">New</span>' : '') + '</div>';

      // President-only — a small corner control to upload a photo for
      // this specific card directly, as an alternative to pasting an
      // image URL into Table Editor (migration 042). Fixed dark/white
      // styling rather than theme tokens, deliberately: this sits on
      // top of six different card colours in both themes, and needs to
      // stay legible against all of them rather than needing a separate
      // override for every combination (same reasoning as the on-photo
      // controls elsewhere on the site, e.g. the committee card toggle).
      // Reposition toggle (migration 044) only makes sense once a card
      // already has a photo to drag around - rendered next to the
      // upload button, not instead of it, since re-uploading is still
      // how the president replaces the photo itself.
      var repositionHtml = isPresidentViewer && imageUrl
        ? '<button type="button" class="discount-image-reposition-btn" data-discount-reposition-btn data-discount-id="' + escapeHtml(row.id) + '" title="Reposition photo (president only)">' +
          REPOSITION_ICON_SVG +
          '</button>'
        : '';
      var uploadHtml = isPresidentViewer
        ? repositionHtml +
          '<label class="discount-image-upload-btn" title="Upload a photo for this card (president only)">' +
          '<input type="file" accept="image/*" data-discount-image-input data-discount-id="' + escapeHtml(row.id) + '">' +
          '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2Z"/><circle cx="12" cy="13" r="4"/></svg>' +
          '</label>' +
          '<span class="discount-image-upload-status" data-discount-image-status></span>'
        : '';

      var addressHtml = row.address
        ? '<p class="discount-address"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.6"/></svg><span>' + escapeHtml(row.address) + '</span></p>'
        : '';
      var codeHtml = renderCodeReveal(row.code);
      var usageHtml = row.code
        ? '<div class="discount-usage" data-discount-usage>' +
          '<span class="discount-usage-label' + (usage.used_count > 0 ? ' is-used' : '') + '" data-discount-usage-label>' + discountUsageLabelHtml(usage.used_count || 0) + '</span>' +
          '<button type="button" class="discount-usage-btn" data-discount-usage-btn data-discount-id="' + escapeHtml(row.id) + '">I used this</button>' +
          '</div>'
        : '';

      // Collapsed by default (just this button's own content - badge,
      // name, chevron) until tapped — reuses the site's reveal-panel
      // toggle pattern (css/styles.css's "Expandable reveal panels"),
      // wired up by the delegated click listener below rather than
      // js/main.js's generic version of it, since this card doesn't
      // exist yet when that one runs.
      var toggleHtml = '<button type="button" class="discount-card-toggle" data-expand-btn aria-expanded="false" aria-label="Show details for ' + escapeHtml(row.partner_name) + '">' +
        topHtml +
        '<div class="discount-card-title-row"><h3 class="card-title">' + escapeHtml(row.partner_name) + '</h3>' +
        '<svg class="discount-card-chevron icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg></div>' +
        '</button>';
      var detailsHtml = '<div class="reveal-panel"><div class="reveal-panel-inner"><div class="reveal-panel-content">' +
        addressHtml +
        '<div class="discount-description">' + renderRichText(row.description) + '</div>' +
        codeHtml + usageHtml + cardLink(row.link, 'Visit partner') +
        '</div></div></div>';

      return '<div class="' + cardClass + '" data-expand-row' + styleAttr + ' data-discount-id="' + escapeHtml(row.id) + '">' +
        uploadHtml + toggleHtml + detailsHtml + '</div>';
    }

    function renderOpportunityCard(row) {
      var tagHtml = row.category ? '<span class="card-tag">' + escapeHtml(row.category) + '</span>' : '';
      return '<div class="card">' + tagHtml + '<h3 class="card-title"' + (row.category ? ' style="margin-top: var(--space-2);"' : '') + '>' + escapeHtml(row.title) + '</h3>' +
        '<div class="discount-description">' + renderRichText(row.description) + '</div>' + cardLink(row.link, 'Learn more') + '</div>';
    }

    // President-only discount photo upload — straight to Storage, then
    // one tightly-scoped RPC (president_set_discount_image, migration
    // 043) writes just the image_url column, never anything else on the
    // row. Delegated 'change' listener since every card (and its file
    // input) is only ever inserted after this script has already run.
    var MAX_DISCOUNT_IMAGE_BYTES = 8 * 1024 * 1024;
    document.addEventListener('change', function (e) {
      var input = e.target.closest('[data-discount-image-input]');
      if (!input || !perksContent || !perksContent.contains(input)) return;
      var file = input.files && input.files[0];
      if (!file) return;
      var discountId = input.getAttribute('data-discount-id');
      var statusEl = input.closest('.discount-card').querySelector('[data-discount-image-status]');

      function setStatus(text, cls) {
        if (!statusEl) return;
        statusEl.textContent = text;
        statusEl.className = 'discount-image-upload-status is-visible' + (cls ? ' ' + cls : '');
      }

      if (!/^image\//.test(file.type)) {
        setStatus('Please choose an image file.', 'is-error');
        input.value = '';
        return;
      }
      if (file.size > MAX_DISCOUNT_IMAGE_BYTES) {
        setStatus('Image is too large (max 8MB).', 'is-error');
        input.value = '';
        return;
      }

      setStatus('Uploading…');
      supabaseClient.storage
        .from('discount-images')
        .upload(discountId, file, { upsert: true, contentType: file.type, cacheControl: '3600' })
        .then(function (uploadResult) {
          if (uploadResult.error) {
            setStatus("Couldn't upload: " + uploadResult.error.message, 'is-error');
            return null;
          }
          var publicUrlResult = supabaseClient.storage.from('discount-images').getPublicUrl(discountId);
          var publicUrl = publicUrlResult.data && publicUrlResult.data.publicUrl;
          // Cache-busted so the new photo shows immediately even if the
          // old one at this same path was already cached by the browser.
          var bustedUrl = publicUrl ? publicUrl + '?v=' + Date.now() : null;
          return supabaseClient.rpc('president_set_discount_image', { p_discount_id: discountId, p_image_url: bustedUrl });
        })
        .then(function (rpcResult) {
          if (!rpcResult) return; // the upload itself already failed and reported its own error above
          if (rpcResult.error) {
            setStatus("Couldn't save: " + rpcResult.error.message, 'is-error');
            return;
          }
          setStatus('Photo updated', 'is-success');
          input.value = '';
          setTimeout(loadPerks, 700); // re-render so the card picks up its new photo properly
        });
    });

    // President-only photo repositioning (migration 044) — drag anywhere
    // on a has-image card, while its reposition button is toggled on, to
    // pan the photo; the button becomes "Done" and saves the final
    // position via president_set_discount_image_position. Pixel deltas
    // are converted to background-position percent as a simple fraction
    // of the card's own box — not a strict inverse of how `cover`
    // actually overflows the image, but close enough to feel direct
    // without needing the image's natural dimensions.
    function clampPercent(n) { return Math.min(100, Math.max(0, n)); }

    function parseCardBgPos(cardEl) {
      var raw = (cardEl.style.getPropertyValue('--card-bg-pos') || '50% 50%').trim();
      var m = raw.match(/^(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%$/);
      return m ? { x: parseFloat(m[1]), y: parseFloat(m[2]) } : { x: 50, y: 50 };
    }

    function exitRepositionMode(cardEl) {
      if (!cardEl) return;
      cardEl.classList.remove('is-repositioning', 'is-dragging');
      var btn = cardEl.querySelector('[data-discount-reposition-btn]');
      if (btn) {
        btn.innerHTML = REPOSITION_ICON_SVG;
        btn.title = 'Reposition photo (president only)';
        btn.classList.remove('is-active');
      }
      if (repositioningCard === cardEl) repositioningCard = null;
      repositionDrag = null;
    }

    document.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-discount-reposition-btn]');
      if (!btn || !perksContent || !perksContent.contains(btn)) return;
      e.preventDefault();
      var cardEl = btn.closest('.discount-card');
      var discountId = btn.getAttribute('data-discount-id');
      var statusEl = cardEl.querySelector('[data-discount-image-status]');

      if (cardEl.classList.contains('is-repositioning')) {
        var pos = parseCardBgPos(cardEl);
        var posStr = Math.round(pos.x) + '% ' + Math.round(pos.y) + '%';
        exitRepositionMode(cardEl);
        if (statusEl) {
          statusEl.textContent = 'Saving position…';
          statusEl.className = 'discount-image-upload-status is-visible';
        }
        supabaseClient.rpc('president_set_discount_image_position', { p_discount_id: discountId, p_position: posStr }).then(function (result) {
          if (!statusEl) return;
          if (result.error) {
            statusEl.textContent = "Couldn't save position: " + result.error.message;
            statusEl.className = 'discount-image-upload-status is-visible is-error';
            return;
          }
          statusEl.textContent = 'Position saved';
          statusEl.className = 'discount-image-upload-status is-visible is-success';
          setTimeout(function () { statusEl.className = 'discount-image-upload-status'; }, 2000);
        });
        return;
      }

      // Only one card can be in reposition mode at a time — starting on
      // another cancels the first (without saving whatever it's mid-drag).
      if (repositioningCard && repositioningCard !== cardEl) exitRepositionMode(repositioningCard);
      repositioningCard = cardEl;
      cardEl.classList.add('is-repositioning');
      btn.innerHTML = REPOSITION_DONE_ICON_SVG;
      btn.title = 'Save this position';
      btn.classList.add('is-active');
      if (statusEl) {
        statusEl.textContent = 'Drag the photo, then tap the check to save';
        statusEl.className = 'discount-image-upload-status is-visible';
      }
    });

    document.addEventListener('pointerdown', function (e) {
      var cardEl = e.target.closest('.discount-card.is-repositioning');
      if (!cardEl || !perksContent || !perksContent.contains(cardEl)) return;
      if (e.target.closest('a, button, input, label')) return; // let normal controls work even mid-reposition
      e.preventDefault();
      var pos = parseCardBgPos(cardEl);
      var rect = cardEl.getBoundingClientRect();
      repositionDrag = { cardEl: cardEl, startX: e.clientX, startY: e.clientY, x: pos.x, y: pos.y, width: rect.width, height: rect.height };
      cardEl.classList.add('is-dragging');
      if (cardEl.setPointerCapture) cardEl.setPointerCapture(e.pointerId);
    });

    document.addEventListener('pointermove', function (e) {
      if (!repositionDrag) return;
      var dx = e.clientX - repositionDrag.startX;
      var dy = e.clientY - repositionDrag.startY;
      // Dragging the photo right/down should reveal more of its
      // left/top (like panning a map with a hand tool), which means the
      // background-position percentage moves the opposite way.
      var xPct = clampPercent(repositionDrag.x - (dx / repositionDrag.width) * 100);
      var yPct = clampPercent(repositionDrag.y - (dy / repositionDrag.height) * 100);
      repositionDrag.cardEl.style.setProperty('--card-bg-pos', xPct.toFixed(1) + '% ' + yPct.toFixed(1) + '%');
    });

    function endRepositionDrag() {
      if (!repositionDrag) return;
      repositionDrag.cardEl.classList.remove('is-dragging');
      repositionDrag = null;
    }
    document.addEventListener('pointerup', endRepositionDrag);
    document.addEventListener('pointercancel', endRepositionDrag);

    // Collapsed-by-default discount cards — same [data-expand-row]/
    // [data-expand-btn]/is-expanded pattern as committee bios and event
    // rows (see css/styles.css's "Expandable reveal panels"), just
    // wired up locally: js/main.js's own generic version of this only
    // runs once at page load, long before these cards exist (they're
    // rendered after the discounts fetch resolves), so it would never
    // find them. Ignores clicks on a real link, and on anything other
    // than the toggle button itself while the card is mid-reposition-
    // drag, so the upload/reposition/code/usage/link controls all keep
    // working normally instead of also toggling the card.
    document.addEventListener('click', function (e) {
      var row = e.target.closest('[data-expand-row]');
      if (!row || !perksContent || !perksContent.contains(row)) return;
      if (row.classList.contains('is-repositioning')) return;
      var expandBtn = e.target.closest('[data-expand-btn]');
      if (!expandBtn && e.target.closest('a, button, input, label')) return;
      var open = row.classList.toggle('is-expanded');
      var btn = expandBtn || row.querySelector('[data-expand-btn]');
      if (btn) btn.setAttribute('aria-expanded', String(open));
    });
  }

  // ---- Opportunities page: public preview, gated. Signed-out visitors
  // (and MMG-only guests) see the first couple of rows, with the rest
  // rendered behind a blurred gradient and a "sign in" card. Any signed-
  // in LACMS member sees the full list. Same member_opportunities table
  // as the members hub's "Members-first opportunities" section — one
  // source of truth, just shown differently depending on who's looking.
  //
  // "Learn more" here is a deliberate gate, not a real external link
  // (that's what member-perks.html's own "Members-first opportunities"
  // section, and renderOpportunityCard below, are for): signed out, it
  // sends someone to log in first; signed in, the detailed view this
  // button will eventually open isn't built yet, so it says so plainly
  // instead of linking to nothing (or to whatever happens to be in the
  // row's own link field, which was never meant to be public-facing).
  // The public opportunities page is fully locked for now — real titles
  // still render behind the blur (so there's something genuine there,
  // not placeholder text), but nobody gets a plain, un-gated view of
  // any of it yet, signed in or not. Was previously gated per-visitor
  // (signed-out saw 2 free rows + the rest locked; any signed-in member
  // or professional saw the full list) — simplified back down to one
  // state for everyone until this is actually ready to launch.
  var oppListEl = document.getElementById('opportunities-list');
  if (oppListEl) {
    supabaseClient
      .from('member_opportunities')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .then(function (result) {
        var rows = result.data || [];
        if (!rows.length) return;
        renderOpportunitiesGated(rows);
      });
  }

  function renderOpportunitiesGated(rows) {
    var lockWrap = document.getElementById('opportunities-locked-wrap');
    var lockedRowsEl = document.getElementById('opportunities-locked-rows');
    if (lockWrap && lockedRowsEl) {
      lockedRowsEl.innerHTML = rows.slice(0, 4).map(renderOpportunityRow).join('');
      lockWrap.style.display = '';
    }
  }

  function renderOpportunityRow(row) {
    var tagHtml = row.category ? '<span class="card-tag">' + escapeHtml(row.category) + '</span>' : '';
    return '<div class="opp-row">' +
      '<div>' + tagHtml + '<h2 class="card-title" style="margin-top: var(--space-2);">' + escapeHtml(row.title) + '</h2><p>' + escapeHtml(row.description) + '</p></div>' +
      '<div class="opp-row-actions"><button type="button" class="btn btn-outline" data-opportunity-learn-more>Learn more</button></div>' +
      '</div>';
  }

  // ---- Events page content from Supabase (site_events, migration 058).
  // events.html ships the same events as static HTML - the fallback if
  // the table's empty or can't be reached - and this swaps in the live
  // rows (editable in Table Editor) once they load. The swapped-in rows
  // need the same behaviours the static ones got at page load (expand/
  // collapse, the signed-in Register button, hiding "RSVP" for signed-in
  // visitors), so those are re-wired here. ----
  function safeEventUrl(url) {
    var u = String(url || '').trim();
    if (!u) return '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return /^(https?:|mailto:|tel:)/i.test(u) ? encodeURI(u) : '';
    if (u.indexOf('//') === 0) return '';
    return encodeURI(u);
  }

  function renderSiteEventRow(row) {
    var chevron = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';
    var titleUrl = safeEventUrl(row.title_url);
    var titleHtml = titleUrl ? '<a href="' + escapeHtml(titleUrl) + '">' + escapeHtml(row.name) + '</a>' : escapeHtml(row.name);
    var tagHtml = row.tag ? '<span class="card-tag' + (row.tag_is_gold ? ' card-tag--gold' : '') + '">' + escapeHtml(row.tag) + '</span>' : '';
    var linkUrl = safeEventUrl(row.link_url);
    var linkHtml = linkUrl && row.link_label
      ? '<a class="card-link" href="' + escapeHtml(linkUrl) + '" style="margin-top: var(--space-2);">' + escapeHtml(row.link_label) +
        '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg></a>'
      : '';
    var buttonUrl = safeEventUrl(row.button_url);
    var buttonHtml = buttonUrl && row.button_label
      ? '<a class="btn btn-primary btn-glow" href="' + escapeHtml(buttonUrl) + '">' + escapeHtml(row.button_label) + '</a>'
      : '';
    var detailsId = 'details-' + row.slug;
    var detailsHtml = row.details
      ? '<div class="reveal-panel event-row-details" id="' + escapeHtml(detailsId) + '"><div class="reveal-panel-inner"><div class="reveal-panel-content">' + renderRichText(row.details) + '</div></div></div>'
      : '';
    var lastDay = row.ends_on || row.starts_on;
    var isPast = !!lastDay && lastDay < new Date().toISOString().slice(0, 10);
    // Once an event has started, and for a few months after, people can tell us how it went (feedback.html, migration 100).
    var todayIso = new Date().toISOString().slice(0, 10);
    var feedbackOpen = !!row.starts_on && row.starts_on <= todayIso && lastDay >= new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
    var feedbackHtml = feedbackOpen
      ? '<a class="btn btn-primary event-feedback-btn" href="feedback.html?event=' + encodeURIComponent(row.slug) + '">Give feedback</a>'
      : '';
    var provisional = row.status === 'provisional';
    var provHtml = provisional ? '<p class="event-prov"><span class="event-prov-badge">Provisional</span> Waiting for the Students\' Union to approve this event. You can register your interest and we\'ll tell you when it\'s confirmed.</p>' : '';
    return '<article class="event-row' + (row.is_flagship ? ' event-row--flagship' : '') + (isPast ? ' event-row--past' : '') + '" id="' + escapeHtml(row.slug) + '" data-expand-row>' +
      '<div class="event-row-date">' + escapeHtml(row.date_text) + (row.time_note ? '<br><span class="event-row-date-note">' + escapeHtml(row.time_note) + '</span>' : '') + '</div>' +
      '<div><h2 class="event-row-title">' + titleHtml + '</h2><p>' + escapeHtml(row.summary) + '</p>' + provHtml + tagHtml + linkHtml + '</div>' +
      '<div class="event-row-actions">' + feedbackHtml + buttonHtml +
      '<a class="btn btn-outline" href="join.html" data-hide-when-signed-in>RSVP</a>' +
      '<button type="button" class="btn btn-outline member-register-btn" data-event-slug="' + escapeHtml(row.slug) + '" data-event-name="' + escapeHtml(row.name) + '"' + (provisional ? ' data-event-interest="1"' : '') + ' style="display:none;">' + (provisional ? 'Register interest' : 'Register') + '</button>' +
      (detailsHtml ? '<button type="button" class="chevron-toggle-btn" data-expand-btn aria-expanded="false" aria-controls="' + escapeHtml(detailsId) + '" aria-label="More about ' + escapeHtml(row.name) + '">' + chevron + '</button>' : '') +
      '</div>' + detailsHtml + '</article>';
  }

  var dbEventList = document.querySelector('[data-events-from-db]');
  // Loads the events list from the database. Called once on load and again
  // whenever the calendar's editor (js/events-calendar.js) changes an event
  // ("lacms:events-changed"), so the list never goes stale.
  function loadSiteEventList() {
    if (!dbEventList) return;
    var q = supabaseClient.from('site_events').select('*').eq('is_active', true);
    // Soonest first (events with no date yet last), then the manual order. Falls
    // back to the manual order alone if the date columns (migration 080) aren't there.
    q.order('starts_on', { ascending: true, nullsFirst: false }).order('sort_order', { ascending: true }).then(function (first) {
      if (!first.error) return first;
      return supabaseClient.from('site_events').select('*').eq('is_active', true).order('sort_order', { ascending: true });
    }).then(function (result) {
        if (result.error) {
          console.error('Events failed to load from Supabase, keeping the built-in list:', result.error.message);
          return;
        }
        var rows = result.data || [];
        if (!rows.length) return;
        dbEventList.innerHTML = rows.map(renderSiteEventRow).join('');

        // Same expand/collapse behaviour js/main.js gives static rows at load.
        dbEventList.querySelectorAll('[data-expand-row]').forEach(function (row) {
          var btn = row.querySelector('[data-expand-btn]');
          row.addEventListener('click', function (e) {
            if (e.target.closest('a')) return;
            var open = row.classList.toggle('is-expanded');
            if (btn) btn.setAttribute('aria-expanded', String(open));
          });
        });

        wireEventRegisterButtons();
        supabaseClient.auth.getSession().then(function (sessionResult) {
          if (!(sessionResult.data && sessionResult.data.session)) return;
          dbEventList.querySelectorAll('[data-hide-when-signed-in]').forEach(function (el) { el.style.display = 'none'; });
        });

        // Lets other scripts (event photo albums, js/event-albums.js) decorate the new rows.
        document.dispatchEvent(new CustomEvent('lacms:events-list-rendered'));

        var hashTarget = window.location.hash && document.getElementById(window.location.hash.slice(1));
        if (hashTarget) hashTarget.scrollIntoView();
      });
  }
  if (dbEventList) {
    loadSiteEventList();
    document.addEventListener('lacms:events-changed', loadSiteEventList);
  }

  // ---- Events page: member registration. Each event card carries two
  // buttons: a plain "RSVP" link to join.html (data-hide-when-signed-in,
  // so it only ever shows to a signed-out visitor — prompting them to
  // join first) and this real, backend-connected one, hidden by default
  // and only revealed here once a session is confirmed. Previously the
  // RSVP link had no such gate and stayed visible to everyone including
  // signed-in members, sending them to "buy a membership" even though
  // they already had one — this is what actually fixes that. Works for
  // any signed-in account, member or professional alike, since neither
  // this check nor the event_registrations RLS policies distinguish
  // between the two. ----
  function wireEventRegisterButtons() {
  var registerButtons = document.querySelectorAll('.member-register-btn');
  if (registerButtons.length) {
    supabaseClient.auth.getSession().then(function (result) {
      var session = result.data && result.data.session;
      if (!session) return;

      registerButtons.forEach(function (btn) { btn.style.display = ''; });

      function isInterestBtn(btn) { return btn.getAttribute('data-event-interest') === '1'; }
      // A full registration counts for every button; an "interest" row only counts on provisional events
      // (once an event is confirmed, interest is not a place: they can register properly).
      function applyRegistrations(rows) {
        var bySlug = {};
        rows.forEach(function (r) { bySlug[r.event_slug] = r; });
        registerButtons.forEach(function (btn) {
          var r = bySlug[btn.getAttribute('data-event-slug')];
          if (!r) return;
          if (isInterestBtn(btn) || !r.is_interest) markRegistered(btn);
        });
      }
      supabaseClient.from('event_registrations').select('event_slug, is_interest').eq('member_id', session.user.id).then(function (result) {
        if (!result.error) { applyRegistrations(result.data || []); return; }
        // migration 112 not run yet: no interest column
        supabaseClient.from('event_registrations').select('event_slug').eq('member_id', session.user.id).then(function (r2) { applyRegistrations(r2.data || []); });
      });

      registerButtons.forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          if (btn.disabled) return;
          var slug = btn.getAttribute('data-event-slug');
          var interest = isInterestBtn(btn);

          if (btn.classList.contains('is-registered')) {
            if (!window.confirm((interest ? 'Remove your interest in ' : 'Cancel your registration for ') + btn.getAttribute('data-event-name') + '?')) return;
            btn.disabled = true;
            supabaseClient
              .from('event_registrations')
              .delete()
              .eq('member_id', session.user.id)
              .eq('event_slug', slug)
              .then(function (result) {
                btn.disabled = false;
                if (result.error) return;
                markUnregistered(btn);
              });
            return;
          }

          var name = btn.getAttribute('data-event-name');
          btn.disabled = true;
          // event_register (migration 112) records interest separately from a full registration.
          supabaseClient.rpc('event_register', { p_slug: slug, p_name: name, p_interest: interest }).then(function (result) {
            if (!result.error) { btn.disabled = false; markRegistered(btn); return; }
            if (interest) { btn.disabled = false; btn.textContent = 'Try again'; return; }
            // Not migrated yet: fall back to the plain registration insert for confirmed events.
            supabaseClient.from('event_registrations').insert({ member_id: session.user.id, event_slug: slug, event_name: name }).then(function (r2) {
              btn.disabled = false;
              if (r2.error) { btn.textContent = 'Try again'; return; }
              markRegistered(btn);
            });
          }, function () { btn.disabled = false; btn.textContent = 'Try again'; });
        });
      });

      function markUnregistered(btn) {
        btn.classList.remove('is-registered');
        btn.textContent = isInterestBtn(btn) ? 'Register interest' : 'Register';
      }

      function markRegistered(btn) {
        btn.classList.add('is-registered');
        btn.textContent = isInterestBtn(btn) ? "Interest registered - remove?" : "You're registered - cancel?";
      }
    });
  }
  }
  wireEventRegisterButtons();

  // ---- MoTM page: nomination form for any signed-in LACMS member or
  // Network professional (matches the DB insert policy from migration
  // 015 — this used to be wrongly restricted to committee-only client-
  // side, contradicting the page's own "no committee role required"
  // copy just above it). MMG-only guests (neither a member nor a
  // professional) get a locked message instead of the form. One
  // nomination per person per calendar month — checked here for a
  // friendly message, enforced for real by the unique constraint added
  // in migration 030 (nominator_id, nomination_month), which a fresh
  // month automatically lifts since the month it's keyed on changes. ----
  var nominateForm = document.getElementById('nominate-form');
  var nominateNotSignedIn = document.getElementById('nominate-not-signed-in');
  var nominateLocked = document.getElementById('nominate-locked');
  var nominateAlreadyUsed = document.getElementById('nominate-already-used');
  var nominateFormWrap = document.getElementById('nominate-form-wrap');
  if (nominateForm && nominateNotSignedIn && nominateFormWrap) {
    var nominateSession = null;
    var currentNominationMonth = new Date().toISOString().slice(0, 7);

    supabaseClient.auth.getSession().then(function (result) {
      var session = result.data && result.data.session;
      if (!session) return;
      nominateSession = session;
      nominateNotSignedIn.style.display = 'none';

      supabaseClient
        .from('members')
        .select('id')
        .eq('id', session.user.id)
        .maybeSingle()
        .then(function (memberResult) {
          if (memberResult.data) return true;
          return getProfessionalRow(session).then(function (proRow) { return !!proRow; });
        })
        .then(function (isEligible) {
          return getHubAccess().then(function (access) {
            return hubFeatureAllowed(access, 'motm_nominate', true) ? isEligible : false;
          });
        })
        .then(function (isEligible) {
          if (!isEligible) {
            if (nominateLocked) nominateLocked.style.display = 'flex';
            return;
          }
          supabaseClient
            .from('motm_nominations')
            .select('id')
            .eq('nominator_id', session.user.id)
            .eq('nomination_month', currentNominationMonth)
            .maybeSingle()
            .then(function (existingResult) {
              if (existingResult.data) {
                if (nominateAlreadyUsed) nominateAlreadyUsed.style.display = 'flex';
                return;
              }
              nominateFormWrap.style.display = 'block';
            });
        });
    });

    nominateForm.addEventListener('submit', function (e) {
      // The chips, the choices and the sending now live in js/nominate.js; this is only the older plain form.
      if (nominateForm.getAttribute('data-nominate-mounted')) return;
      e.preventDefault();
      var statusEl = document.getElementById('nominate-status');
      hideMessage(statusEl);

      var name = document.getElementById('nominate-name').value.trim();
      var reason = document.getElementById('nominate-reason').value.trim();
      if (!name || !reason) {
        showMessage(statusEl, 'Fill in both fields before submitting.');
        return;
      }

      var btn = nominateForm.querySelector('button[type="submit"]');
      btn.disabled = true;
      supabaseClient
        .from('motm_nominations')
        .insert({ nominator_id: nominateSession.user.id, nominee_name: name, reason: reason })
        .select('id')
        .single()
        .then(function (result) {
          btn.disabled = false;
          if (result.error) {
            // 23505 = unique_violation — the monthly-limit constraint,
            // most likely from a second tab or a double-click racing
            // past the friendly pre-check above.
            var msg = result.error.code === '23505'
              ? "You've already used this month's nomination - it resets on the 1st."
              : result.error.message;
            showMessage(statusEl, msg);
            return;
          }
          nominateFormWrap.style.display = 'none';
          document.getElementById('nominate-confirmation').style.display = 'block';
          sendMemberConfirmation('motm_nomination', result.data && result.data.id);
        });
    });
  }

  // ---- MoTM page: data-driven current winner + past-honourees archive.
  // The HTML already carries "coming soon" fallback copy, so if there's
  // no current winner (or the table's empty) we simply don't touch the
  // DOM at all and that fallback stands. ----
  var motmNameEl = document.getElementById('motm-name');
  if (motmNameEl) {
    supabaseClient
      .from('motm_winners')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: false })
      .then(function (result) {
        var rows = result.data || [];
        var current = rows.filter(function (r) { return r.is_current; })[0];
        var archive = rows.filter(function (r) { return !r.is_current; });
        renderMotmHero(current);
        renderMotmArchive(archive);
      });
  }

  function renderMotmHero(winner) {
    if (!winner || !winner.full_name) return;

    var nameEl = document.getElementById('motm-name');
    var roleEl = document.getElementById('motm-role');
    var bioEl = document.getElementById('motm-bio');
    var monthBadge = document.getElementById('motm-month-badge');
    var photoPlaceholder = document.getElementById('motm-photo-placeholder');
    var photoLabel = document.getElementById('motm-photo-label');
    var photoImg = document.getElementById('motm-photo-img');
    var quoteBlock = document.getElementById('motm-quote-block');
    var quoteText = document.getElementById('motm-quote-text');
    var tagsEl = document.getElementById('motm-tags');

    if (nameEl) nameEl.textContent = winner.full_name;

    var courseYear = [winner.course, winner.year_of_study].filter(Boolean).join(' · ');
    if (roleEl && courseYear) {
      roleEl.textContent = courseYear;
      roleEl.style.display = '';
    }

    if (bioEl && winner.bio) bioEl.textContent = winner.bio;
    if (monthBadge) monthBadge.textContent = winner.month_label || 'This semester';

    if (winner.photo_url && photoImg && photoPlaceholder) {
      photoImg.src = winner.photo_url;
      photoImg.alt = winner.full_name;
      photoImg.style.display = '';
      photoPlaceholder.style.display = 'none';
    } else if (photoLabel) {
      photoLabel.textContent = 'Photo - ' + winner.full_name;
    }

    if (winner.quote && quoteBlock && quoteText) {
      quoteText.textContent = winner.quote;
      quoteBlock.style.display = '';
    }

    if (winner.tags && winner.tags.length && tagsEl) {
      tagsEl.innerHTML = winner.tags.map(function (t) {
        return '<span class="motm-tag"><span class="motm-tag-dot motm-tag-dot--gold" aria-hidden="true"></span>' + escapeHtml(t) + '</span>';
      }).join('');
      tagsEl.style.display = '';
    }
  }

  function renderMotmArchive(rows) {
    var track = document.getElementById('motm-archive-track');
    var emptyEl = document.getElementById('motm-archive-empty');
    if (!track) return;
    if (!rows.length) {
      if (emptyEl) emptyEl.style.display = 'block';
      return;
    }
    track.innerHTML = rows.map(renderMotmArchiveCard).join('');
  }

  function renderMotmArchiveCard(row) {
    var courseYear = [row.course, row.year_of_study].filter(Boolean).join(' · ');
    var motmSafePhoto = safeUrl(row.photo_url);
    var photoHtml = motmSafePhoto
      ? '<img src="' + motmSafePhoto + '" alt="' + escapeHtml(row.full_name || '') + '" style="width:100%; height:100%; object-fit:cover;">'
      : '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4.4 3.6-8 8-8s8 3.6 8 8"/></svg>';
    return '<div class="card motm-archive-card">' +
      '<div class="motm-archive-photo' + (row.photo_url ? '' : ' img-placeholder') + '">' + photoHtml +
      '<span class="motm-month-badge motm-month-badge--sm">' + escapeHtml(row.month_label || '') + '</span></div>' +
      '<div class="motm-archive-name">' + escapeHtml(row.full_name || 'To be announced') + '</div>' +
      '<div class="motm-archive-course">' + escapeHtml(courseYear) + '</div>' +
      '</div>';
  }

  // ---- Homepage: MoTM teaser card, same data source as motm.html's
  // hero, but only the compact fields the teaser actually shows ----
  var homeMotmNameEl = document.getElementById('home-motm-name');
  if (homeMotmNameEl) {
    supabaseClient
      .from('motm_winners')
      .select('*')
      .eq('is_active', true)
      .eq('is_current', true)
      .limit(1)
      .then(function (result) {
        var winner = result.data && result.data[0];
        if (!winner || !winner.full_name) return;

        var eyebrowEl = document.getElementById('home-motm-eyebrow');
        var roleEl = document.getElementById('home-motm-role');
        var photoPlaceholder = document.getElementById('home-motm-photo-placeholder');
        var photoImg = document.getElementById('home-motm-photo-img');

        homeMotmNameEl.textContent = winner.full_name;
        if (eyebrowEl) eyebrowEl.textContent = 'Member of the Semester · ' + (winner.month_label || 'This semester');

        var courseYear = [winner.course, winner.year_of_study].filter(Boolean).join(' · ');
        if (roleEl && courseYear) {
          roleEl.textContent = courseYear;
          roleEl.style.display = '';
        }

        if (winner.photo_url && photoImg && photoPlaceholder) {
          photoImg.src = winner.photo_url;
          photoImg.alt = winner.full_name;
          photoImg.style.display = '';
          photoPlaceholder.style.display = 'none';
        }
      });
  }

  // ---- Sankofa Circle application page — mentee applications only.
  // (Mentor applications moved off this page entirely — see sankofa.html's
  // apply modal, which is a public, no-account short form submitting
  // straight into sankofa_mentor_applications, reviewed on the president
  // dashboard.) Medicine members only now (not Pharmacy, not the old
  // manual "Sankofa eligible" checkbox) — automatic, based on the
  // member's own course, not something the committee has to flag
  // per-person. Whether applications are open is a "phase" the president
  // opens and closes from the dashboard (Sankofa -> Applications, migration
  // 078); both rules are enforced again in the database, this client-side
  // check just gives a friendlier message. ----
  var sankofaFormWrap = document.getElementById('sankofa-form-wrap');
  var sankofaAlreadyApplied = document.getElementById('sankofa-already-applied');
  var sankofaNotEligible = document.getElementById('sankofa-not-eligible');
  // Only used if the phases table (migration 078) isn't there yet.
  var SANKOFA_MENTEE_DEADLINE = new Date('2026-10-11T23:59:59+01:00').getTime();
  var sankofaRound = null;
  function sankofaDateText(iso, withTime) {
    var d = new Date(iso);
    var opts = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
    var text = d.toLocaleDateString('en-GB', opts);
    return withTime ? text + ' at ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : text;
  }
  // The note shown instead of the form when this phase isn't open.
  function sankofaClosedHtml(round) {
    var name = escapeHtml(round.name);
    var extra = round.message ? ' ' + escapeHtml(round.message) : ' Keep an eye on the members hub for the next phase.';
    if (round.state === 'scheduled') {
      return '<strong>' + name + ' opens ' + escapeHtml(sankofaDateText(round.opens_at, true)) + '</strong> - come back then to apply.' + (round.message ? ' ' + escapeHtml(round.message) : '');
    }
    if (round.state === 'ended' && round.closes_at) {
      return '<strong>Applications closed</strong> - ' + name + ' applications closed on ' + escapeHtml(sankofaDateText(round.closes_at)) + '.' + extra;
    }
    return '<strong>Applications closed</strong> - ' + name + ' applications are closed right now.' + extra;
  }
  if (sankofaFormWrap || sankofaAlreadyApplied) {
    var sankofaAuthGate = document.getElementById('auth-gate');
    var sankofaSession = null;

    supabaseClient.auth.getSession().then(function (result) {
      var session = result.data && result.data.session;
      if (!session) {
        window.location.href = 'member-login.html';
        return;
      }
      sankofaSession = session;

      Promise.all([checkIsMember(session), getHubAccess()]).then(function (gate) {
        var isMember = gate[0];
        var access = gate[1];
        // The application is saved against a members row, so it needs a
        // real member on top of whatever the access rules say.
        if (!isMember) {
          if (sankofaAuthGate) sankofaAuthGate.style.display = 'none';
          var comingSoonNote = document.getElementById('sankofa-coming-soon-note');
          if (comingSoonNote) comingSoonNote.style.display = 'flex';
          return;
        }

        function proceed(allowed) {
          if (sankofaAuthGate) sankofaAuthGate.style.display = 'none';
          if (!allowed) {
            if (sankofaNotEligible) sankofaNotEligible.style.display = 'flex';
            return;
          }
          // The server decides whether this phase is open (not the visitor's clock).
          supabaseClient.rpc('get_sankofa_round').then(function (rr) {
            var deadlineNote = document.getElementById('sankofa-mentee-deadline-passed');
            if (rr.error) {
              // Phases not set up yet: the original fixed deadline.
              if (Date.now() > SANKOFA_MENTEE_DEADLINE) { if (deadlineNote) deadlineNote.style.display = 'flex'; return; }
              checkExistingApplication(session);
              return;
            }
            sankofaRound = Array.isArray(rr.data) ? (rr.data[0] || null) : rr.data;
            if (!sankofaRound) {
              if (deadlineNote) { deadlineNote.querySelector('span').innerHTML = '<strong>Applications closed</strong> - Sankofa Circle applications aren\'t open right now. Keep an eye on the members hub for the next phase.'; deadlineNote.style.display = 'flex'; }
              return;
            }
            if (sankofaRound.state !== 'open') {
              if (deadlineNote) { deadlineNote.querySelector('span').innerHTML = sankofaClosedHtml(sankofaRound); deadlineNote.style.display = 'flex'; }
              return;
            }
            checkExistingApplication(session);
          });
        }

        if (access && access.sankofa) {
          proceed(access.sankofa.allowed);
          return;
        }
        // Hub access unavailable - the original Medicine-only rule.
        supabaseClient
          .from('members')
          .select('course')
          .eq('id', session.user.id)
          .single()
          .then(function (result) {
            proceed(!result.error && !!result.data && /medicine/i.test(result.data.course || ''));
          });
      });
    });

    function checkExistingApplication(session) {
      supabaseClient
        .from('sankofa_applications')
        .select(sankofaRound ? 'created_at, round_id' : 'created_at')
        .eq('member_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(50)
        .then(function (result) {
          var rows = result.data || [];
          // One application per person - an earlier phase's application still counts,
          // unless this phase has been opened up to people who've already applied.
          var sameRound = sankofaRound ? rows.filter(function (a) { return a.round_id === sankofaRound.id; })[0] : null;
          var existing = sameRound || (rows.length && !(sankofaRound && sankofaRound.allow_reapply) ? rows[0] : null);
          if (existing) {
            showAlreadyApplied(existing);
          } else if (sankofaFormWrap) {
            showSankofaRoundBanner(rows.length > 0);
            sankofaFormWrap.style.display = 'block';
          }
        });
    }

    // "Phase 2 is open until ..." above the form (and a welcome-back line if they applied before).
    function showSankofaRoundBanner(appliedBefore) {
      var banner = document.getElementById('sankofa-round-banner');
      if (!banner || !sankofaRound) return;
      var text = '<strong>' + escapeHtml(sankofaRound.name) + ' is open</strong>' +
        (sankofaRound.closes_at ? ' - applications close ' + escapeHtml(sankofaDateText(sankofaRound.closes_at, true)) + '.' : '.') +
        (appliedBefore ? ' You applied in an earlier phase - you\'re welcome to apply again for this one.' : '');
      banner.querySelector('span').innerHTML = text;
      banner.style.display = 'flex';
    }

    function showAlreadyApplied(row) {
      if (!sankofaAlreadyApplied) return;
      document.getElementById('sankofa-applied-date').textContent = new Date(row.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
      sankofaAlreadyApplied.style.display = 'block';
    }

    var sankofaForm = document.getElementById('sankofa-form');
    if (sankofaForm) {
      sankofaForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var statusEl = document.getElementById('sankofa-status');
        hideMessage(statusEl);

        var stage = document.getElementById('sankofa-stage').value;
        var heritage = document.getElementById('sankofa-heritage').value;
        var aspirations = document.getElementById('sankofa-aspirations').value.trim();
        var specialty = document.getElementById('sankofa-specialty').value.trim();
        var hobbies = Array.from(sankofaForm.querySelectorAll('input[name="hobby"]:checked')).map(function (el) { return el.value; });
        var hobbyOther = document.getElementById('sankofa-hobby-other').value.trim();
        if (hobbyOther) hobbies.push(hobbyOther);
        var social = parseInt(document.getElementById('sankofa-social').value, 10);
        var fitness = parseInt(document.getElementById('sankofa-fitness').value, 10);
        var studyStyle = parseInt(document.getElementById('sankofa-study').value, 10);
        var supportStyle = parseInt(document.getElementById('sankofa-support').value, 10);
        var communication = sankofaForm.querySelector('input[name="sankofa-communication"]:checked');
        var frequency = sankofaForm.querySelector('input[name="sankofa-frequency"]:checked');
        var lookingFor = document.getElementById('sankofa-looking-for').value.trim();
        var statement = document.getElementById('sankofa-statement').value.trim();

        if (!stage || !aspirations || !specialty || !communication || !frequency || !lookingFor) {
          showMessage(statusEl, 'Fill in the required fields before submitting.');
          return;
        }

        var btn = sankofaForm.querySelector('button[type="submit"]');
        btn.disabled = true;

        supabaseClient
          .from('sankofa_applications')
          .insert({
            member_id: sankofaSession.user.id,
            current_stage: stage,
            heritage: heritage || null,
            career_aspirations: aspirations,
            specialty_interest: specialty || null,
            hobbies_interests: hobbies.length ? hobbies : null,
            social_preference: social,
            fitness_preference: fitness,
            study_style: studyStyle,
            support_style: supportStyle,
            communication_style: communication.value,
            meeting_frequency: frequency.value,
            looking_for: lookingFor,
            statement: statement || null
          })
          .select('id')
          .single()
          .then(function (result) {
            btn.disabled = false;
            if (result.error) {
              showMessage(statusEl, result.error.message);
              return;
            }
            sendMemberConfirmation('sankofa_application', result.data && result.data.id);
            sankofaFormWrap.style.display = 'none';
            showAlreadyApplied({ created_at: new Date().toISOString() });
          });
      });
    }
  }

  // ---- MMG portal login/signup page ----
  var mmgSigninForm = document.getElementById('mmg-signin-form');
  var mmgSignupForm = document.getElementById('mmg-signup-form');
  if (mmgSigninForm || mmgSignupForm) {
    var mmgTabSignin = document.getElementById('mmg-tab-signin');
    var mmgTabSignup = document.getElementById('mmg-tab-signup');
    var mmgSignupConfirmation = document.getElementById('mmg-signup-confirmation');
    var mmgSetPasswordForm = document.getElementById('mmg-set-password-form');
    var mmgAuthTabs = document.querySelector('.mmg-auth-tabs');

    // Same detection as member-login.html — a password-reset link also
    // establishes a live session immediately, same as an invite link
    // does, so without this check the "already signed in" redirect
    // below would fire first and bounce a reset visitor straight to
    // the hub before they ever get to actually choose a new password.
    // type=signup is the one an MMG guest account created via the
    // dashboard's Create Account panel arrives with (Supabase's own
    // signUp() confirmation link, forced into this self-contained
    // #access_token=... format by createImplicitFlowClient() rather
    // than this project's PKCE default, since the account owner is
    // never the same browser that created it) — needs the same
    // "let them set a password" treatment as an actual recovery link.
    var mmgHash = window.location.hash || '';
    var mmgSearch = window.location.search || '';
    var mmgIsRecoveryFlow = mmgHash.indexOf('type=recovery') !== -1
      || mmgHash.indexOf('type=signup') !== -1
      || mmgSearch.indexOf('type=recovery') !== -1
      || mmgSearch.indexOf('type=signup') !== -1
      || /[?&]code=/.test(mmgSearch);

    var mmgRecoveryFormShown = false;
    function showMmgSetPasswordForm() {
      if (mmgRecoveryFormShown || !mmgSetPasswordForm) return;
      mmgRecoveryFormShown = true;
      if (mmgAuthTabs) mmgAuthTabs.style.display = 'none';
      if (mmgSigninForm) mmgSigninForm.classList.remove('is-active');
      if (mmgSignupForm) mmgSignupForm.classList.remove('is-active');
      mmgSetPasswordForm.classList.add('is-active');
    }

    if (mmgIsRecoveryFlow && mmgSetPasswordForm) {
      showMmgSetPasswordForm();
    }

    // Same race as member-login.html: Supabase's client can strip the
    // recovery token from the URL before the mmgIsRecoveryFlow check
    // above runs, so PASSWORD_RECOVERY is the final, race-free say on
    // whether this session came from a reset link.
    var mmgInitialAuthHandled = false;
    supabaseClient.auth.onAuthStateChange(function (event, session) {
      if (event === 'PASSWORD_RECOVERY') {
        mmgInitialAuthHandled = true;
        showMmgSetPasswordForm();
        return;
      }
      if (mmgInitialAuthHandled || mmgRecoveryFormShown) return;
      mmgInitialAuthHandled = true;
      if (session && !mmgIsRecoveryFlow) {
        window.location.href = 'mmg-hub.html';
      }
    });

    if (mmgSetPasswordForm) {
      mmgSetPasswordForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var statusEl = document.getElementById('mmg-set-password-status');
        hideMessage(statusEl);
        var password = document.getElementById('mmg-set-password-password').value;
        var confirmPassword = document.getElementById('mmg-set-password-confirm').value;

        if (password.length < 8) {
          showMessage(statusEl, 'Password must be at least 8 characters.');
          return;
        }
        if (password !== confirmPassword) {
          showMessage(statusEl, "Passwords don't match - try again.");
          return;
        }

        var btn = mmgSetPasswordForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        supabaseClient.auth.updateUser({ password: password }).then(function (result) {
          if (result.error) {
            showMessage(statusEl, result.error.message);
            btn.disabled = false;
            return;
          }
          ensureMmgGuestProfile(result.data.session).then(function () {
            window.location.href = 'mmg-hub.html';
          });
        });
      });
    }

    // "Forgot your password?" — same pattern as member-login.html: an
    // email-only form that triggers Supabase's reset email, which lands
    // back on this exact page with type=recovery, handled above.
    var mmgForgotPasswordForm = document.getElementById('mmg-forgot-password-form');
    var mmgForgotPasswordToggle = document.getElementById('mmg-forgot-password-toggle');
    var mmgForgotPasswordBack = document.getElementById('mmg-forgot-password-back');
    if (mmgForgotPasswordForm && mmgForgotPasswordToggle) {
      var mmgForgotPasswordStatus = document.getElementById('mmg-forgot-password-status');

      mmgForgotPasswordToggle.addEventListener('click', function () {
        if (mmgSigninForm) mmgSigninForm.classList.remove('is-active');
        mmgForgotPasswordForm.classList.add('is-active');
      });
      if (mmgForgotPasswordBack) {
        mmgForgotPasswordBack.addEventListener('click', function () {
          mmgForgotPasswordForm.classList.remove('is-active');
          if (mmgSigninForm) mmgSigninForm.classList.add('is-active');
        });
      }

      mmgForgotPasswordForm.addEventListener('submit', function (e) {
        e.preventDefault();
        hideMessage(mmgForgotPasswordStatus);
        var email = document.getElementById('mmg-forgot-password-email').value.trim();
        var btn = mmgForgotPasswordForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        // createImplicitFlowClient(), not supabaseClient directly - see
        // its own comment for why: the site's default PKCE flow can't
        // support a link opened on a different device than the one that
        // requested it.
        createImplicitFlowClient().auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname })
          .then(function (result) {
            btn.disabled = false;
            if (result.error) {
              showMessage(mmgForgotPasswordStatus, result.error.message);
              return;
            }
            mmgForgotPasswordStatus.className = 'auth-error';
            mmgForgotPasswordStatus.style.color = '#6fcf97';
            mmgForgotPasswordStatus.style.borderColor = 'rgba(111, 207, 151, 0.35)';
            mmgForgotPasswordStatus.style.background = 'rgba(30, 122, 70, 0.1)';
            showMessage(mmgForgotPasswordStatus, "Check your email for a reset link - it may take a minute to arrive.");
          });
      });
    }

    function switchMmgTab(tab) {
      var showSignup = tab === 'signup';
      mmgSigninForm.classList.toggle('is-active', !showSignup);
      mmgSignupForm.classList.toggle('is-active', showSignup);
      mmgSignupConfirmation.classList.remove('is-active');
      mmgTabSignin.classList.toggle('is-active', !showSignup);
      mmgTabSignin.setAttribute('aria-selected', String(!showSignup));
      mmgTabSignup.classList.toggle('is-active', showSignup);
      mmgTabSignup.setAttribute('aria-selected', String(showSignup));
    }
    if (mmgTabSignin) mmgTabSignin.addEventListener('click', function () { switchMmgTab('signin'); });
    if (mmgTabSignup) mmgTabSignup.addEventListener('click', function () { switchMmgTab('signup'); });

    if (mmgSigninForm) {
      mmgSigninForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var statusEl = document.getElementById('mmg-signin-status');
        hideMessage(statusEl);
        var email = document.getElementById('mmg-signin-email').value.trim();
        var password = document.getElementById('mmg-signin-password').value;
        var btn = mmgSigninForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        supabaseClient.auth.signInWithPassword({ email: email, password: password }).then(function (result) {
          if (result.error) {
            showMessage(statusEl, result.error.message);
            btn.disabled = false;
            return;
          }
          ensureMmgGuestProfile(result.data.session).then(function () {
            window.location.href = 'mmg-hub.html';
          });
        });
      });
    }

    if (mmgSignupForm) {
      mmgSignupForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var statusEl = document.getElementById('mmg-signup-status');
        hideMessage(statusEl);
        var name = document.getElementById('mmg-signup-name').value.trim();
        var university = document.getElementById('mmg-signup-university').value.trim();
        var email = document.getElementById('mmg-signup-email').value.trim();
        var password = document.getElementById('mmg-signup-password').value;
        var confirmPassword = document.getElementById('mmg-signup-confirm').value;

        if (password.length < 8) {
          showMessage(statusEl, 'Password must be at least 8 characters.');
          return;
        }
        if (password !== confirmPassword) {
          showMessage(statusEl, "Passwords don't match - try again.");
          return;
        }

        var btn = mmgSignupForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        supabaseClient.auth.signUp({
          email: email,
          password: password,
          options: { data: { full_name: name, university: university } }
        }).then(function (result) {
          btn.disabled = false;
          if (result.error) {
            showMessage(statusEl, result.error.message);
            return;
          }
          var session = result.data && result.data.session;
          if (session) {
            ensureMmgGuestProfile(session).then(function () {
              window.location.href = 'mmg-hub.html';
            });
            return;
          }
          mmgSigninForm.classList.remove('is-active');
          mmgSignupForm.classList.remove('is-active');
          mmgSignupConfirmation.classList.add('is-active');
        });
      });
    }
  }

  // ---- MMG portal page: tier resolution, exclusive content, voting,
  // committee planning feed ----
  var mmgAuthGate = document.getElementById('mmg-auth-gate');
  if (mmgAuthGate) {
    supabaseClient.auth.getSession().then(function (result) {
      var session = result.data && result.data.session;
      if (!session) {
        mmgAuthGate.style.display = 'none';
        var signedOutEl = document.getElementById('mmg-signed-out');
        if (signedOutEl) signedOutEl.style.display = '';
        return;
      }
      ensureMmgGuestProfile(session).then(function () {
        return resolveMmgIdentity(session);
      }).then(function (identity) {
        mmgAuthGate.style.display = 'none';
        if (identity.tier === 'none') {
          var pendingEl = document.getElementById('mmg-pending');
          if (pendingEl) pendingEl.style.display = 'flex';
          return;
        }
        renderMmgIdentity(identity);
        var exclusiveEl = document.getElementById('mmg-exclusive');
        if (exclusiveEl) exclusiveEl.style.display = '';
        loadMmgVoting(session);
        loadMmgPerks();
        loadMmgFeed('mmg_attendee_updates', 'mmg-general-updates-list', 'mmg-general-updates-empty', 'MMG update', 'gold');
        if (identity.tier === 'committee') {
          var committeeEl = document.getElementById('mmg-committee-section');
          if (committeeEl) committeeEl.style.display = '';
          loadMmgFeed('mmg_updates', 'mmg-updates-list', 'mmg-updates-empty', 'Planning update', 'purple');
        }
      });
    });
  }

  function resolveMmgIdentity(session) {
    return supabaseClient
      .from('members')
      .select('full_name, mmg_attendee, mmg_committee')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(function (result) {
        if (result.data) {
          var tier = result.data.mmg_committee ? 'committee' : (result.data.mmg_attendee ? 'attendee' : 'none');
          return { tier: tier, fullName: result.data.full_name, university: 'University of Lincoln' };
        }
        return supabaseClient
          .from('mmg_guests')
          .select('full_name, university, access_level')
          .eq('id', session.user.id)
          .maybeSingle()
          .then(function (guestResult) {
            var level = guestResult.data && guestResult.data.access_level;
            var tier = (level === 'committee' || level === 'attendee') ? level : 'none';
            var meta = session.user.user_metadata || {};
            return {
              tier: tier,
              fullName: (guestResult.data && guestResult.data.full_name) || meta.full_name || session.user.email,
              university: (guestResult.data && guestResult.data.university) || meta.university || ''
            };
          });
      });
  }

  function renderMmgIdentity(identity) {
    var firstName = (identity.fullName || '').trim().split(' ')[0] || 'there';
    var tierLabel = identity.tier === 'committee' ? 'Committee' : 'Attendee';

    var welcomeText = document.getElementById('mmg-welcome-text');
    if (welcomeText) welcomeText.textContent = 'Welcome back, ' + firstName + ' - you’re attending MMG.';

    setMmgCardText('mmg-card-name', identity.fullName);
    setMmgCardText('mmg-card-university', identity.university);
    setMmgCardText('mmg-card-access', tierLabel);
    setMmgCardText('mmg-card-tier', 'MMG · ' + tierLabel);
  }

  function setMmgCardText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value || '-';
  }

  function loadMmgVoting(session) {
    var list = document.getElementById('mmg-vote-list');
    if (!list) return;
    Promise.all([
      supabaseClient.from('mmg_award_categories').select('*').order('sort_order', { ascending: true }),
      supabaseClient.from('mmg_votes').select('category_id, nominee_name').eq('voter_id', session.user.id)
    ]).then(function (results) {
      var categories = results[0].data || [];
      var myVotes = {};
      (results[1].data || []).forEach(function (v) { myVotes[v.category_id] = v.nominee_name; });

      if (!categories.length) {
        var emptyEl = document.getElementById('mmg-vote-empty');
        if (emptyEl) emptyEl.style.display = 'block';
        return;
      }

      list.innerHTML = categories.map(function (cat) {
        return renderVoteCard(cat, myVotes[cat.id]);
      }).join('');

      list.querySelectorAll('.vote-form').forEach(function (form) {
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          submitMmgVote(form, session);
        });
      });
    });
  }

  function renderVoteCard(cat, myVote) {
    var closed = !cat.voting_open;
    var currentHtml = myVote
      ? '<p class="vote-current">You voted: <strong>' + escapeHtml(myVote) + '</strong></p>'
      : '';
    var bodyHtml = closed
      ? '<p class="vote-closed-note">Voting is closed for this category.</p>'
      : '<form class="vote-form" data-category-id="' + cat.id + '">' +
          '<input type="text" name="nominee" placeholder="Type a name" value="' + escapeHtml(myVote || '') + '" required>' +
          '<button type="submit" class="btn btn-outline">' + (myVote ? 'Change vote' : 'Submit vote') + '</button>' +
          '<span class="vote-form-status" role="status"></span>' +
        '</form>';
    return '<div class="card vote-card' + (closed ? ' vote-card--closed' : '') + '">' +
      '<span class="vote-card-icon" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4a1 1 0 0 0-1 1c0 2.5 1.5 4 4 4M17 6h3a1 1 0 0 1 1 1c0 2.5-1.5 4-4 4"/></svg></span>' +
      '<h3 class="card-title">' + escapeHtml(cat.name) + '</h3>' +
      currentHtml + bodyHtml +
      '</div>';
  }

  function submitMmgVote(form, session) {
    var categoryId = form.getAttribute('data-category-id');
    var input = form.querySelector('input[name="nominee"]');
    var btn = form.querySelector('button[type="submit"]');
    var statusEl = form.querySelector('.vote-form-status');
    var nominee = input.value.trim();
    if (!nominee) return;

    btn.disabled = true;
    supabaseClient
      .from('mmg_votes')
      .upsert({
        category_id: categoryId,
        voter_id: session.user.id,
        nominee_name: nominee,
        updated_at: new Date().toISOString()
      }, { onConflict: 'category_id,voter_id' })
      .then(function (result) {
        btn.disabled = false;
        if (result.error) {
          statusEl.textContent = result.error.message;
          statusEl.classList.add('vote-form-status--error');
          return;
        }
        btn.textContent = 'Change vote';
        statusEl.classList.remove('vote-form-status--error');
        statusEl.textContent = 'Vote saved.';
      });
  }

  // Night-exclusive perks/vouchers — same card treatment as the LACMS
  // discount cards, just sourced from mmg_perks instead of discounts.
  function loadMmgPerks() {
    var list = document.getElementById('mmg-perks-list');
    if (!list) return;
    supabaseClient
      .from('mmg_perks')
      .select('*')
      .order('sort_order', { ascending: true })
      .then(function (result) {
        var rows = result.data || [];
        if (!rows.length) {
          var emptyEl = document.getElementById('mmg-perks-empty');
          if (emptyEl) emptyEl.style.display = 'block';
          return;
        }
        list.innerHTML = rows.map(renderMmgPerkCard).join('');
      });
  }

  function renderMmgPerkCard(row) {
    var initial = escapeHtml((row.partner_name || '?').trim().charAt(0).toUpperCase());
    var addressHtml = row.address
      ? '<p class="discount-address"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.6"/></svg><span>' + escapeHtml(row.address) + '</span></p>'
      : '';
    var codeHtml = renderCodeReveal(row.code);
    var perkSafeLink = safeUrl(row.link);
    var linkHtml = perkSafeLink
      ? '<a class="card-link" href="' + perkSafeLink + '" target="_blank" rel="noopener">Visit partner<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg></a>'
      : '';
    return '<div class="card discount-card"><span class="discount-card-badge" aria-hidden="true">' + initial + '</span><h3 class="card-title">' +
      escapeHtml(row.partner_name) + '</h3>' + addressHtml + '<p>' +
      escapeHtml(row.description) + '</p>' + codeHtml + linkHtml + '</div>';
  }

  // Generic update-feed loader/renderer, shared by the committee-only
  // planning feed (mmg_updates) and the general attendee feed
  // (mmg_attendee_updates) — same shape, different table, audience and
  // accent colour, reused across mmg.html, mmg-hub.html and
  // member-hub.html so there's one implementation to maintain.
  function loadMmgFeed(tableName, listId, emptyId, tagLabel, accentClass) {
    var list = document.getElementById(listId);
    if (!list) return;
    supabaseClient
      .from(tableName)
      .select('*')
      .order('pinned', { ascending: false })
      .order('published_at', { ascending: false })
      .then(function (result) {
        var rows = result.data || [];
        if (!rows.length) {
          var emptyEl = document.getElementById(emptyId);
          if (emptyEl) emptyEl.style.display = 'block';
          return;
        }
        list.innerHTML = rows.map(function (row) {
          return renderMmgFeedItem(row, tagLabel, accentClass);
        }).join('');
      });
  }

  function renderMmgFeedItem(row, tagLabel, accentClass) {
    var pinHtml = row.pinned
      ? '<span class="feed-item-pin" title="Pinned"><svg class="icon" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2a1 1 0 0 1 1 1v6.5l3.4 3.9a1 1 0 0 1-.75 1.6H13v6a1 1 0 1 1-2 0v-6H6.35a1 1 0 0 1-.75-1.6L9 9.5V3a1 1 0 0 1 1-1h2Z"/></svg></span>'
      : '';
    var classes = 'feed-item feed-item--' + accentClass + (row.pinned ? ' feed-item--pinned' : '');
    var fromHtml = row.posted_by
      ? '<p class="feed-item-from">- ' + escapeHtml(row.posted_by) + '</p>'
      : '';
    return '<article class="' + classes + '">' +
      '<div class="feed-item-meta">' + pinHtml + newBadgeHtml(row.published_at) +
      '<span class="feed-item-tag">' + escapeHtml(tagLabel) + '</span>' +
      '<span class="feed-item-date">' + escapeHtml(timeAgo(row.published_at)) + '</span></div>' +
      '<h3 class="feed-item-title">' + escapeHtml(row.title) + '</h3>' +
      '<p class="feed-item-body">' + escapeHtml(row.body) + '</p>' +
      fromHtml +
      '</article>';
  }

  // ---- Shared: media-submission forms that upload straight to a
  // private Supabase Storage bucket, under the uploader's own folder.
  // Used by the MMG portal (after-gala photos/videos) and the gallery
  // page (member submissions for the committee to review) alike — same
  // flow, different bucket and status copy.
  var MEDIA_UPLOAD_MAX_BYTES = 200 * 1024 * 1024;

  function bindMediaUploadForm(formId, fileInputId, statusId, bucketName) {
    var form = document.getElementById(formId);
    if (!form) return;

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var statusEl = document.getElementById(statusId);
      var fileInput = document.getElementById(fileInputId);
      var files = fileInput.files;
      hideMessage(statusEl);
      if (!files.length) return;

      var oversized = Array.prototype.some.call(files, function (f) { return f.size > MEDIA_UPLOAD_MAX_BYTES; });
      if (oversized) {
        statusEl.style.color = '#ef8b8f';
        showMessage(statusEl, 'One or more files are over 200MB - try a smaller file or a compressed video.');
        return;
      }

      supabaseClient.auth.getSession().then(function (result) {
        var session = result.data && result.data.session;
        if (!session) return;

        var btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        statusEl.style.color = 'var(--color-text-muted)';
        showMessage(statusEl, 'Uploading ' + files.length + ' file' + (files.length > 1 ? 's' : '') + '…');

        var uploads = Array.prototype.map.call(files, function (file) {
          var safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
          var path = session.user.id + '/' + Date.now() + '-' + safeName;
          return supabaseClient.storage.from(bucketName).upload(path, file);
        });

        Promise.all(uploads).then(function (results) {
          btn.disabled = false;
          var failed = results.filter(function (r) { return r.error; });
          if (failed.length) {
            statusEl.style.color = '#ef8b8f';
            showMessage(statusEl, 'Some files failed to upload - try again, or email acms@lincolnsu.com.');
            return;
          }
          statusEl.style.color = 'var(--color-gold-light)';
          showMessage(statusEl, 'Thank you - your media has been uploaded.');
          form.reset();
        });
      });
    });
  }

  bindMediaUploadForm('mmg-media-form', 'mmg-media-file', 'mmg-media-status', 'mmg-media');
  bindMediaUploadForm('gallery-media-form', 'gallery-media-file', 'gallery-media-status', 'gallery-submissions');

  // ---- Gallery page: submission form is LACMS-member gated — swap the
  // "log in" note for the real form once membership is confirmed ----
  var gallerySignedOut = document.getElementById('gallery-submit-signed-out');
  var galleryFormWrap = document.getElementById('gallery-submit-form-wrap');
  if (gallerySignedOut && galleryFormWrap) {
    supabaseClient.auth.getSession().then(function (result) {
      var session = result.data && result.data.session;
      if (!session) return;
      supabaseClient
        .from('members')
        .select('id')
        .eq('id', session.user.id)
        .maybeSingle()
        .then(function (memberResult) {
          if (!memberResult.data) return;
          gallerySignedOut.style.display = 'none';
          galleryFormWrap.style.display = 'block';
        });
    });
  }

  // ---- MMG hub page: the equivalent of member-hub.html for MMG-only
  // guests (attendees/committee from the 7 partner universities), who
  // have no row in `members` and would otherwise hit a "couldn't find
  // your profile" error if sent to the real members hub ----
  var mmgHubContent = document.getElementById('mmg-hub-content');
  if (mmgHubContent) {
    var mmgHubAuthGate = document.getElementById('mmg-hub-auth-gate');
    var mmgHubError = document.getElementById('mmg-hub-error');

    supabaseClient.auth.getSession().then(function (result) {
      var session = result.data && result.data.session;
      if (!session) {
        window.location.href = 'mmg-login.html';
        return;
      }
      // A full Lincoln member landing here (e.g. an old bookmark) belongs
      // on the real members hub instead.
      supabaseClient
        .from('members')
        .select('id')
        .eq('id', session.user.id)
        .maybeSingle()
        .then(function (memberResult) {
          if (memberResult.data) {
            window.location.href = 'member-hub.html';
            return;
          }
          loadMmgHubProfile(session);
        });
    });

    function loadMmgHubProfile(session) {
      ensureMmgGuestProfile(session)
        .then(function () {
          return supabaseClient.from('mmg_guests').select('*').eq('id', session.user.id).maybeSingle();
        })
        .then(function (result) {
          if (mmgHubAuthGate) mmgHubAuthGate.style.display = 'none';
          if (result.error || !result.data) {
            showMessage(mmgHubError, "We couldn't find your MMG account yet - try logging out and back in, or email acms@lincolnsu.com if this doesn't resolve soon.");
            return;
          }
          renderMmgHubProfile(result.data, session);
          mmgHubContent.style.display = '';
        });
    }

    function renderMmgHubProfile(guest, session) {
      var isPending = guest.access_level === 'pending';
      var tierLabel = guest.access_level === 'committee' ? 'Committee' : (guest.access_level === 'attendee' ? 'Attendee' : 'Pending review');

      document.querySelectorAll('[data-mmg-name-inline]').forEach(function (el) {
        el.textContent = guest.full_name;
      });

      setMmgCardText('mmg-hub-card-name', guest.full_name);
      setMmgCardText('mmg-hub-card-university', guest.university);
      setMmgCardText('mmg-hub-card-access', tierLabel);
      setMmgCardText('mmg-hub-card-tier', isPending ? 'MMG · Pending' : 'MMG · ' + tierLabel);

      var statusBadge = document.getElementById('mmg-hub-card-status-badge');
      if (statusBadge) {
        statusBadge.className = 'member-status-badge ' + (isPending ? 'member-status-badge--pending' : 'member-status-badge--active');
        statusBadge.innerHTML = '<span class="member-status-badge-dot" aria-hidden="true"></span>' + (isPending ? 'Pending' : 'Confirmed');
      }

      setHubText('mmg-hub-university', guest.university);
      setHubText('mmg-hub-email', session.user.email);
      setHubText('mmg-hub-status', tierLabel);

      var pendingNote = document.getElementById('mmg-hub-pending-note');
      if (pendingNote) pendingNote.style.display = isPending ? 'flex' : 'none';

      if (guest.access_level === 'attendee' || guest.access_level === 'committee') {
        var generalUpdatesSection = document.getElementById('mmg-hub-general-updates');
        if (generalUpdatesSection) generalUpdatesSection.style.display = '';
        loadMmgFeed('mmg_attendee_updates', 'mmg-hub-general-updates-list', 'mmg-hub-general-updates-empty', 'MMG update', 'gold');
      }
      if (guest.access_level === 'committee') {
        var committeeSection = document.getElementById('mmg-hub-committee-section');
        if (committeeSection) committeeSection.style.display = '';
        loadMmgFeed('mmg_updates', 'mmg-hub-updates-list', 'mmg-hub-updates-empty', 'Planning update', 'purple');
      }
    }

    function setHubText(id, value) {
      var el = document.getElementById(id);
      if (el) el.textContent = value || '-';
    }

    var mmgHubChangePasswordToggle = document.getElementById('mmg-hub-change-password-toggle');
    var mmgHubChangePasswordForm = document.getElementById('mmg-hub-change-password-form');
    if (mmgHubChangePasswordToggle && mmgHubChangePasswordForm) {
      mmgHubChangePasswordToggle.addEventListener('click', function () {
        var isOpen = mmgHubChangePasswordForm.style.display !== 'none';
        mmgHubChangePasswordForm.style.display = isOpen ? 'none' : 'block';
      });

      mmgHubChangePasswordForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var statusEl = document.getElementById('mmg-hub-change-password-status');
        hideMessage(statusEl);
        var password = document.getElementById('mmg-hub-new-password').value;
        var confirmPassword = document.getElementById('mmg-hub-new-password-confirm').value;

        if (password.length < 8) {
          showMessage(statusEl, 'Password must be at least 8 characters.');
          return;
        }
        if (password !== confirmPassword) {
          showMessage(statusEl, "Passwords don't match - try again.");
          return;
        }

        var btn = mmgHubChangePasswordForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        supabaseClient.auth.updateUser({ password: password }).then(function (result) {
          btn.disabled = false;
          if (result.error) {
            showMessage(statusEl, result.error.message);
            return;
          }
          statusEl.style.color = 'var(--color-gold-light)';
          showMessage(statusEl, 'Password updated.');
        });
      });
    }
  }

  // ---- LACMS News page: public feed, member-only likes and comments.
  // Guests see posts and live like/comment counts (kept in sync by DB
  // triggers) but can't interact; a signed-in LACMS member gets a
  // working like button and a comment thread. MMG-only guests are
  // treated the same as signed-out visitors here — this is a LACMS
  // member feature specifically. ----
  var newsFeedListEl = document.getElementById('news-feed-list');
  if (newsFeedListEl) {
    var newsSession = null;
    var newsIsMember = false;
    var newsAuthorName = '';

    supabaseClient
      .from('news_posts')
      .select('*')
      .eq('is_active', true)
      .order('pinned', { ascending: false })
      .order('published_at', { ascending: false })
      .then(function (result) {
        var rows = result.data || [];
        if (!rows.length) {
          var emptyEl = document.getElementById('news-feed-empty');
          if (emptyEl) emptyEl.style.display = 'block';
          return;
        }

        supabaseClient.auth.getSession().then(function (sessionResult) {
          newsSession = sessionResult.data && sessionResult.data.session;
          if (!newsSession) {
            renderNewsFeed(rows, []);
            return;
          }
          supabaseClient
            .from('members')
            .select('full_name')
            .eq('id', newsSession.user.id)
            .maybeSingle()
            .then(function (memberResult) {
              if (!memberResult.data) {
                renderNewsFeed(rows, []);
                return;
              }
              newsIsMember = true;
              newsAuthorName = memberResult.data.full_name;

              var postIds = rows.map(function (r) { return r.id; });
              supabaseClient
                .from('news_likes')
                .select('post_id')
                .eq('member_id', newsSession.user.id)
                .in('post_id', postIds)
                .then(function (likesResult) {
                  var likedIds = (likesResult.data || []).map(function (l) { return l.post_id; });
                  renderNewsFeed(rows, likedIds);
                });
            });
        });
      });

    function renderNewsFeed(rows, likedIds) {
      newsFeedListEl.innerHTML = rows.map(function (row) {
        return renderNewsPost(row, likedIds.indexOf(row.id) !== -1);
      }).join('');
      compactNewsFeed();
    }

    // On a phone the first post shows in full and the rest fold into short rows (thumbnail, title, two lines)
    // that open when tapped, with older posts behind "Show more". Keeps the page to a couple of screens.
    function compactNewsFeed() {
      if (!window.matchMedia || !window.matchMedia('(max-width: 760px)').matches) return;
      var PAGE = 6;
      var posts = Array.prototype.slice.call(newsFeedListEl.querySelectorAll('.news-post'));
      newsFeedListEl.classList.add('news-feed-list--compact');
      posts.forEach(function (post, i) {
        if (i > 0) post.classList.add('is-folded');
        if (i >= PAGE) post.hidden = true;
        var body = post.querySelector('.news-post-body');
        if (i > 0 && body) {
          var open = document.createElement('button');
          open.type = 'button';
          open.className = 'news-unfold';
          open.setAttribute('aria-label', 'Read ' + ((post.querySelector('.news-post-title') || {}).textContent || 'post'));
          post.appendChild(open);
        }
      });
      if (posts.length > PAGE) {
        var more = document.createElement('p');
        more.className = 'news-more';
        more.innerHTML = '<button type="button" class="btn btn-outline">Show older posts</button>';
        newsFeedListEl.parentNode.insertBefore(more, newsFeedListEl.nextSibling);
        more.querySelector('button').addEventListener('click', function () {
          var hidden = posts.filter(function (p) { return p.hidden; });
          hidden.slice(0, PAGE).forEach(function (p) { p.hidden = false; });
          if (hidden.length <= PAGE) more.remove();
        });
      }
      newsFeedListEl.addEventListener('click', function (e) {
        var t = e.target.closest('.news-post:not(.is-folded) .news-post-text');
        if (t) { t.classList.add('is-open'); return; }
        var b = e.target.closest('.news-unfold');
        if (!b) return;
        var post = b.closest('.news-post');
        post.classList.remove('is-folded');
        b.remove();
      });
    }

    function renderNewsPost(row, isLiked) {
      var pinHtml = row.pinned
        ? '<span class="feed-item-pin" title="Pinned"><svg class="icon" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2a1 1 0 0 1 1 1v6.5l3.4 3.9a1 1 0 0 1-.75 1.6H13v6a1 1 0 1 1-2 0v-6H6.35a1 1 0 0 1-.75-1.6L9 9.5V3a1 1 0 0 1 1-1h2Z"/></svg></span>'
        : '';
      var newsSafeImage = safeUrl(row.image_url);
      var mediaHtml = newsSafeImage
        ? '<div class="news-post-media"><img src="' + newsSafeImage + '" alt="" loading="lazy"></div>'
        : '';
      var commentsInner = newsIsMember
        ? '<div class="news-comments-list" id="news-comments-list-' + row.id + '"></div>' +
          '<form class="news-comment-form" data-post-id="' + row.id + '">' +
            '<input type="text" class="news-comment-input" maxlength="500" placeholder="Write a comment…" required>' +
            '<button type="submit" class="btn btn-outline">Post</button>' +
          '</form>'
        : '<p class="news-locked-note"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg><span><a href="login.html">Log in</a> as a LACMS member to see and join the conversation.</span></p>';

      return '<article class="news-post' + (row.pinned ? ' news-post--pinned' : '') + '" data-post-id="' + row.id + '">' +
        mediaHtml +
        '<div class="news-post-body">' +
          '<div class="feed-item-meta">' + pinHtml + newBadgeHtml(row.published_at) + '<span class="feed-item-tag">News</span><span class="feed-item-date">' + escapeHtml(timeAgo(row.published_at)) + '</span></div>' +
          '<h2 class="news-post-title">' + escapeHtml(row.title) + '</h2>' +
          '<p class="news-post-text">' + escapeHtml(row.body) + '</p>' +
          '<div class="news-post-actions">' +
            '<button type="button" class="news-like-btn' + (isLiked ? ' is-liked' : '') + '" data-post-id="' + row.id + '" data-liked="' + (isLiked ? '1' : '0') + '">' +
              '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 8.6a4.6 4.6 0 0 0-7.9-3.2L12 6.3l-.9-.9a4.6 4.6 0 1 0-6.5 6.5L12 19.5l7.4-7.6a4.6 4.6 0 0 0 1.4-3.3z"/></svg>' +
              '<span class="news-like-count">' + row.like_count + '</span>' +
            '</button>' +
            '<button type="button" class="news-comment-toggle-btn" data-post-id="' + row.id + '">' +
              '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>' +
              '<span class="news-comment-count">' + row.comment_count + '</span> Comments' +
            '</button>' +
          '</div>' +
          '<div class="news-comments-panel" id="news-comments-' + row.id + '" style="display:none;">' + commentsInner + '</div>' +
        '</div>' +
      '</article>';
    }

    function renderNewsComment(row) {
      return '<div class="news-comment">' +
        '<div class="news-comment-meta"><span class="news-comment-author">' + escapeHtml(row.author_name) + '</span><span class="news-comment-date">' + escapeHtml(timeAgo(row.created_at)) + '</span></div>' +
        '<p class="news-comment-body">' + escapeHtml(row.body) + '</p>' +
      '</div>';
    }

    var newsLoadedComments = {};

    newsFeedListEl.addEventListener('click', function (e) {
      var likeBtn = e.target.closest('.news-like-btn');
      if (likeBtn) {
        if (!newsIsMember) {
          window.location.href = 'login.html';
          return;
        }
        var postId = likeBtn.getAttribute('data-post-id');
        var countEl = likeBtn.querySelector('.news-like-count');
        var wasLiked = likeBtn.getAttribute('data-liked') === '1';
        var newCount = parseInt(countEl.textContent, 10) + (wasLiked ? -1 : 1);
        likeBtn.setAttribute('data-liked', wasLiked ? '0' : '1');
        likeBtn.classList.toggle('is-liked', !wasLiked);
        countEl.textContent = newCount;
        if (!wasLiked) {
          likeBtn.classList.add('is-liked-anim');
          setTimeout(function () { likeBtn.classList.remove('is-liked-anim'); }, 400);
        }

        var request = wasLiked
          ? supabaseClient.from('news_likes').delete().eq('post_id', postId).eq('member_id', newsSession.user.id)
          : supabaseClient.from('news_likes').insert({ post_id: postId, member_id: newsSession.user.id });

        request.then(function (result) {
          if (result.error) {
            // Roll back the optimistic update on failure
            likeBtn.setAttribute('data-liked', wasLiked ? '1' : '0');
            likeBtn.classList.toggle('is-liked', wasLiked);
            countEl.textContent = parseInt(countEl.textContent, 10) + (wasLiked ? 1 : -1);
          }
        });
        return;
      }

      var toggleBtn = e.target.closest('.news-comment-toggle-btn');
      if (toggleBtn) {
        var pid = toggleBtn.getAttribute('data-post-id');
        var panel = document.getElementById('news-comments-' + pid);
        if (!panel) return;
        var isOpen = panel.style.display !== 'none';
        panel.style.display = isOpen ? 'none' : 'block';
        if (!isOpen && newsIsMember && !newsLoadedComments[pid]) {
          newsLoadedComments[pid] = true;
          loadNewsComments(pid);
        }
      }
    });

    newsFeedListEl.addEventListener('submit', function (e) {
      var form = e.target.closest('.news-comment-form');
      if (!form) return;
      e.preventDefault();
      var postId = form.getAttribute('data-post-id');
      var input = form.querySelector('.news-comment-input');
      var body = input.value.trim();
      if (!body) return;

      var btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      supabaseClient
        .from('news_comments')
        .insert({ post_id: postId, member_id: newsSession.user.id, author_name: newsAuthorName, body: body })
        .select()
        .single()
        .then(function (result) {
          btn.disabled = false;
          if (result.error) return;
          input.value = '';
          var listEl = document.getElementById('news-comments-list-' + postId);
          if (listEl) {
            var emptyNote = listEl.querySelector('.news-comments-empty');
            if (emptyNote) emptyNote.remove();
            listEl.insertAdjacentHTML('beforeend', renderNewsComment(result.data));
          }
          var post = newsFeedListEl.querySelector('.news-post[data-post-id="' + postId + '"]');
          var countEl = post && post.querySelector('.news-comment-count');
          if (countEl) countEl.textContent = parseInt(countEl.textContent, 10) + 1;
        });
    });

    function loadNewsComments(postId) {
      var listEl = document.getElementById('news-comments-list-' + postId);
      if (!listEl) return;
      supabaseClient
        .from('news_comments')
        .select('*')
        .eq('post_id', postId)
        .order('created_at', { ascending: true })
        .then(function (result) {
          var rows = result.data || [];
          if (!rows.length) {
            listEl.innerHTML = '<p class="news-comments-empty">No comments yet - be the first.</p>';
            return;
          }
          listEl.innerHTML = rows.map(renderNewsComment).join('');
        });
    }
  }

  // ---- LACMS Network page: every active member (via the
  // get_network_members() RPC, since `members` itself only allows
  // reading your own row), grouped by course then year, plus a
  // committee-curated professionals section. Auth-gated like the rest
  // of the members hub. ----
  var NETWORK_LINKEDIN_ICON = '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M6.94 5a1.94 1.94 0 1 1-3.88 0 1.94 1.94 0 0 1 3.88 0zM3.5 8.5h3.4V21H3.5V8.5zm6.1 0h3.26v1.7h.05c.45-.86 1.56-1.77 3.21-1.77 3.43 0 4.06 2.26 4.06 5.2V21h-3.4v-5.7c0-1.36-.03-3.1-1.89-3.1-1.9 0-2.19 1.48-2.19 3v5.8h-3.4V8.5z"/></svg>';

  var networkContent = document.getElementById('network-content');
  if (networkContent) {
    var networkAuthGate = document.getElementById('auth-gate');
    var networkHubError = document.getElementById('hub-error');
    var networkAllMembers = [];
    var networkAllProfessionals = [];
    var networkIsPresident = false;
    var networkSelfId = null;
    var networkManageMode = false;
    var networkSelected = {};
    var networkAdminReady = false;
    // Populated by renderNetworkMembers() — course name -> the exact
    // accent colours its section is currently using, so the ticker can
    // colour a member's join event to match their real card instead of
    // recomputing a cycle that could drift out of sync with it.
    var networkCourseAccents = {};

    // Matched as a substring, not an exact string — course is always
    // saved with the full degree title attached (e.g. "Medicine BMBS
    // BMedSci", "Nursing and Midwifery BSc (Hons)"), so an exact-match
    // lookup against these plain names would never hit and everything
    // would fall through to alphabetical order instead.
    var NETWORK_COURSE_ORDER = ['Medicine', 'Pharmacy', 'Psychology', 'Diagnostic Radiography', 'Nursing', 'Midwifery', 'Biomedical Science', 'Occupational Therapy'];
    var NETWORK_ACCENTS = ['gold', 'green', 'red', 'purple'];

    // The same course turns up under different names - older accounts
    // were saved with the full degree title ("Medicine BMBS BMedSci"),
    // newer ones from the request form with the short name ("Medicine") -
    // which used to land in separate sections. Every raw course string is
    // mapped to one display name per course: a fixed preferred full title
    // where we know it, otherwise the longest (most complete) variant
    // actually in use. The old combined "Nursing and Midwifery ..." title
    // is deliberately left on its own, since it can't be split between the
    // two courses that replaced it.
    var NETWORK_PREFERRED_COURSE_NAMES = { 'medicine': 'Medicine BMBS BMedSci' };
    var networkCourseCanon = {};
    function networkCourseBase(raw) {
      var lower = (raw || '').toLowerCase();
      if (lower.indexOf('nursing') !== -1 && lower.indexOf('midwifery') !== -1) return null;
      for (var i = 0; i < NETWORK_COURSE_ORDER.length; i++) {
        if (lower.indexOf(NETWORK_COURSE_ORDER[i].toLowerCase()) !== -1) return NETWORK_COURSE_ORDER[i].toLowerCase();
      }
      return null;
    }
    function buildNetworkCourseCanon(members) {
      var rawsByBase = {};
      networkCourseCanon = {};
      members.forEach(function (m) {
        var raw = (m.course || '').trim();
        if (!raw) return;
        var base = networkCourseBase(raw);
        if (!base) { networkCourseCanon[raw] = raw; return; }
        if (!rawsByBase[base]) rawsByBase[base] = [];
        if (rawsByBase[base].indexOf(raw) === -1) rawsByBase[base].push(raw);
      });
      Object.keys(rawsByBase).forEach(function (base) {
        var raws = rawsByBase[base];
        var display = NETWORK_PREFERRED_COURSE_NAMES[base] || raws.slice().sort(function (a, b) { return b.length - a.length; })[0];
        raws.forEach(function (raw) { networkCourseCanon[raw] = display; });
      });
    }
    function networkCourseLabel(raw) {
      var trimmed = (raw || '').trim();
      if (!trimmed) return raw;
      if (networkCourseCanon[trimmed]) return networkCourseCanon[trimmed];
      var base = networkCourseBase(trimmed);
      return (base && NETWORK_PREFERRED_COURSE_NAMES[base]) || raw;
    }
    // rgb = the deep version of the colour (committee cards are filled with it);
    // fill/on = the solid badge colour and the text that sits on it.
    var NETWORK_ACCENT_COLORS = {
      gold: { accent: 'var(--color-gold)', light: 'var(--color-gold-light)', bg: 'rgba(212, 166, 43, 0.18)', rgb: '212, 166, 43', fill: 'var(--color-gold-fill)', on: 'var(--color-on-gold)' },
      green: { accent: '#6fcf97', light: '#6fcf97', bg: 'rgba(30, 122, 70, 0.2)', rgb: '30, 122, 70', fill: '#1e7a46', on: '#ffffff' },
      red: { accent: '#ef8b8f', light: '#ef8b8f', bg: 'rgba(193, 39, 45, 0.2)', rgb: '193, 39, 45', fill: '#c1272d', on: '#ffffff' },
      purple: { accent: '#b28ff0', light: '#b28ff0', bg: 'rgba(107, 70, 193, 0.22)', rgb: '107, 70, 193', fill: '#6b46c1', on: '#ffffff' }
    };
    var NETWORK_TYPE_LABELS = {
      supporting_committee: 'Supporting Committee',
      executive_committee: 'Executive Committee',
      senior_sankofa_mentor: 'Senior Sankofa Mentor',
      junior_sankofa_mentor: 'Junior Sankofa Mentor'
    };

    var NETWORK_CHAT_ICON = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.6-.8L3 21l1.9-5.3A8.4 8.4 0 1 1 21 11.5z"/></svg>';

    // The id messages are addressed to: a member's id is their login id; a
    // professional only has one once they've signed in (user_id).
    function networkChatTarget(type, record) {
      if (!record) return null;
      if (record.is_restricted) return null;
      var uid = type === 'member' ? (record.is_pending ? null : record.id) : record.user_id;
      return uid && uid !== networkSelfId ? uid : null;
    }

    supabaseClient.auth.getSession().then(function (result) {
      var session = result.data && result.data.session;
      if (!session) {
        window.location.href = 'member-login.html';
        return;
      }
      // Who can open the Network is decided by the Hub Access rules (the
      // president edits them on the dashboard). If those can't be loaded,
      // fall back to the original rule: president only. Anyone without
      // access sees a "coming soon" note in place of the real page.
      getHubAccess().then(function (access) {
        if (!hubFeatureAllowed(access, 'network', session.user.id === PRESIDENT_UID)) {
          if (networkAuthGate) networkAuthGate.style.display = 'none';
          var networkLocked = document.getElementById('network-locked');
          if (networkLocked) networkLocked.style.display = 'flex';
          return;
        }
        networkIsPresident = session.user.id === PRESIDENT_UID;
        networkSelfId = session.user.id;
        loadNetwork();
      });
    });

    // "So-and-so just joined the LACMS Network" — one row per new
    // `members` insert, logged automatically by a database trigger
    // (migration 020), so this covers both a member the committee adds
    // directly and a pending_members row getting claimed on first
    // login. A compact single-item ticker (not a stacked feed) so it
    // stays visible without taking up real estate — anyone who missed
    // activity while they were away sees it all here, one at a time.
    function loadNetworkActivity() {
      var ticker = document.getElementById('network-ticker');
      var track = document.getElementById('network-ticker-track');
      if (!ticker || !track) return;

      supabaseClient
        .from('network_join_events')
        .select('*')
        .order('created_at', { ascending: false })
        .then(function (result) {
          if (result.error) return;
          // No .limit() on the query itself — deduping first, then
          // slicing to 12, means a re-added account (see
          // dedupeJoinEventsByName) can never crowd out a real person
          // from the ticker.
          var rows = dedupeJoinEventsByName(result.data || []).slice(0, 12);
          if (!rows.length) return;
          track.innerHTML = rows.map(renderNetworkTickerItem).join('');
          ticker.style.display = 'flex';
          initNetworkTicker(ticker, rows.length);
        });
    }

    // Each slide carries the same accent its person's real Network card
    // uses — a course's live colour for a member (falling back to gold
    // if that course currently has no section, e.g. it's since gone
    // quiet), a fixed green for a professional, and committee's gold +
    // glow overriding either. Stashed as data-attributes so switching
    // slides is just reading them back, not recomputing a lookup.
    function renderNetworkTickerItem(row) {
      var isProfessional = row.event_type === 'professional';
      var detail, colors, isCommittee;

      if (isProfessional) {
        detail = row.title || '';
        colors = NETWORK_ACCENT_COLORS.green;
        isCommittee = false;
      } else {
        detail = [networkCourseLabel(row.course), row.year_of_study].filter(Boolean).join(' · ');
        var courseKey = (row.course || '').trim() || 'Course not set';
        colors = networkCourseAccents[courseKey] || NETWORK_ACCENT_COLORS.gold;
        isCommittee = row.member_type === 'executive_committee' || row.member_type === 'supporting_committee';
      }

      return '<div class="network-ticker-item" data-accent="' + colors.accent + '" data-accent-light="' + colors.light + '" data-accent-bg="' + colors.bg + '" data-rgb="' + colors.rgb + '" data-committee="' + (isCommittee ? '1' : '0') + '">' +
        '<span class="network-ticker-item-title">' + escapeHtml(row.full_name) + ' just joined the Network</span>' +
        '<span class="network-ticker-item-time">' + escapeHtml(timeAgo(row.created_at)) + '</span>' +
        (detail ? '<span class="network-ticker-item-meta">' + escapeHtml(detail) + '</span>' : '') +
        '</div>';
    }

    function initNetworkTicker(ticker, count) {
      var track = document.getElementById('network-ticker-track');
      var prevBtn = document.getElementById('network-ticker-prev');
      var nextBtn = document.getElementById('network-ticker-next');
      var counter = document.getElementById('network-ticker-counter');
      var viewport = ticker.querySelector('.network-ticker-viewport');
      var index = 0;
      var timer = null;

      function render() {
        track.style.transform = 'translateX(-' + (index * 100) + '%)';
        if (counter) counter.textContent = (index + 1) + ' / ' + count;
        var current = track.children[index];
        if (current) {
          ticker.style.setProperty('--ticker-item-accent', current.getAttribute('data-accent'));
          ticker.style.setProperty('--ticker-item-accent-light', current.getAttribute('data-accent-light'));
          ticker.style.setProperty('--ticker-item-accent-bg', current.getAttribute('data-accent-bg'));
          ticker.style.setProperty('--network-accent-rgb', current.getAttribute('data-rgb') || '212, 166, 43');
          ticker.classList.toggle('is-committee', current.getAttribute('data-committee') === '1');
        }
      }

      function go(delta) {
        index = (index + delta + count) % count;
        render();
      }

      function stopAuto() {
        if (timer) clearInterval(timer);
        timer = null;
      }

      function startAuto() {
        stopAuto();
        if (count < 2) return;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        timer = setInterval(function () { go(1); }, 6000);
      }

      if (count < 2) {
        if (prevBtn) prevBtn.style.display = 'none';
        if (nextBtn) nextBtn.style.display = 'none';
        if (counter) counter.style.display = 'none';
      } else {
        if (prevBtn) prevBtn.addEventListener('click', function () { go(-1); startAuto(); });
        if (nextBtn) nextBtn.addEventListener('click', function () { go(1); startAuto(); });
        ticker.addEventListener('mouseenter', stopAuto);
        ticker.addEventListener('mouseleave', startAuto);
        ticker.addEventListener('focusin', stopAuto);
        ticker.addEventListener('focusout', startAuto);

        var touchStartX = null;
        if (viewport) {
          viewport.addEventListener('touchstart', function (e) {
            touchStartX = e.touches[0].clientX;
            stopAuto();
          }, { passive: true });
          viewport.addEventListener('touchend', function (e) {
            if (touchStartX === null) return;
            var dx = e.changedTouches[0].clientX - touchStartX;
            if (dx > 40) go(-1);
            else if (dx < -40) go(1);
            touchStartX = null;
            startAuto();
          }, { passive: true });
        }
      }

      render();
      startAuto();
    }

    // The ticker only ever shows the 12 most recent joins — "View all"
    // opens the full, permanent history (every member who's ever
    // joined, oldest activity never pruned) in a scrollable modal,
    // reusing the same modal shell as the Network's own profile popup.
    var networkHistoryLoaded = false;
    var networkTickerViewAll = document.getElementById('network-ticker-viewall');
    if (networkTickerViewAll) {
      networkTickerViewAll.addEventListener('click', openNetworkHistoryModal);
    }
    document.querySelectorAll('[data-network-history-close]').forEach(function (el) {
      el.addEventListener('click', closeNetworkHistoryModal);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeNetworkHistoryModal();
    });

    function openNetworkHistoryModal() {
      var modal = document.getElementById('network-history-modal');
      if (!modal) return;
      modal.style.display = 'flex';
      modal.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
      if (!networkHistoryLoaded) {
        networkHistoryLoaded = true;
        loadNetworkHistory();
      }
    }

    function closeNetworkHistoryModal() {
      var modal = document.getElementById('network-history-modal');
      if (!modal || modal.style.display === 'none') return;
      modal.style.display = 'none';
      modal.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
    }

    function loadNetworkHistory() {
      var list = document.getElementById('network-history-list');
      var countEl = document.getElementById('network-history-count');
      if (!list) return;

      supabaseClient
        .from('network_join_events')
        .select('*')
        .order('created_at', { ascending: false })
        .then(function (result) {
          var rows = dedupeJoinEventsByName(result.data || []);
          if (countEl) {
            countEl.textContent = rows.length
              ? rows.length + (rows.length === 1 ? ' member, all time' : ' members, all time')
              : '';
          }
          if (!rows.length) {
            list.innerHTML = '<p style="color: var(--color-text-faint); margin-top: var(--space-2);">No join history yet.</p>';
            return;
          }
          list.innerHTML = rows.map(renderNetworkHistoryRow).join('');
        });
    }

    function renderNetworkHistoryRow(row) {
      var subtitle = row.event_type === 'professional'
        ? [row.title, row.organisation].filter(Boolean).join(' · ')
        : [networkCourseLabel(row.course), row.year_of_study].filter(Boolean).join(' · ');
      return '<div class="network-history-row">' +
        '<div class="network-history-info">' +
        '<div class="network-history-name">' + escapeHtml(row.full_name) + '</div>' +
        (subtitle ? '<div class="network-history-course">' + escapeHtml(subtitle) + '</div>' : '') +
        '</div>' +
        '<div class="network-history-time">' + escapeHtml(timeAgo(row.created_at)) + '</div>' +
        '</div>';
    }

    function loadNetwork() {
      Promise.all([
        supabaseClient.rpc('get_network_members'),
        supabaseClient.from('network_professionals').select('*').order('sort_order', { ascending: true }),
        networkPlaceholdersRequest()
      ]).then(function (results) {
        if (networkAuthGate) networkAuthGate.style.display = 'none';

        if (results[0].error) {
          showMessage(networkHubError, "We couldn't load the Network right now - try refreshing, or email acms@lincolnsu.com if this doesn't resolve soon.");
          return;
        }

        networkAllMembers = results[0].data || [];
        networkAllProfessionals = (results[1] && results[1].data) || [];
        networkProPlaceholders = results[2] || [];

        if (!networkAllMembers.length && !networkAllProfessionals.length && !networkProPlaceholders.length && !networkIsPresident) {
          document.getElementById('network-empty').style.display = 'block';
          return;
        }

        networkContent.style.display = '';
        renderNetworkMembers(networkAllMembers);
        renderNetworkProfessionals(networkAllProfessionals);
        updateNetworkCount(networkAllMembers.length + networkAllProfessionals.length + networkProPlaceholders.length);
        wireNetworkInteractions();
        if (networkIsPresident) initNetworkAdmin();
        // Runs after renderNetworkMembers() so networkCourseAccents is
        // already populated — the ticker's colours depend on it.
        loadNetworkActivity();
        // js/guidance.js listens for this to ask people to fill in their
        // Network profile (first open, then now and then until they do).
        document.dispatchEvent(new CustomEvent('lacms:network-opened'));
      });
    }

    function courseSortKey(course) {
      var lower = (course || '').toLowerCase();
      for (var i = 0; i < NETWORK_COURSE_ORDER.length; i++) {
        if (lower.indexOf(NETWORK_COURSE_ORDER[i].toLowerCase()) !== -1) return i;
      }
      return 999;
    }

    function yearSortKey(year) {
      // Foundation Year comes first - before Year 1 - not last with the other
      // non-numeric labels. (A "Foundation Doctor" is a graduate, so that one
      // stays down with them.)
      if (/foundation/i.test(year || '') && !/doctor/i.test(year || '')) return 0;
      var match = /(\d+)/.exec(year || '');
      return match ? parseInt(match[1], 10) : 999;
    }

    // Pending and confirmed members are added by whoever's adding them,
    // at different times, and free-text year_of_study drifts as a
    // result — "Year 2", "2nd year" and "Year Two" all mean the same
    // thing but would otherwise land in three separate groups. This
    // folds any of those into one canonical "Year N" bucket so a
    // pending and a confirmed member in the same academic year always
    // show up in the same row. Genuinely non-numeric labels (e.g.
    // "Foundation Doctor") are left as their own group, unchanged.
    var YEAR_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
    function yearGroupLabel(year) {
      var raw = (year || '').trim();
      if (!raw) return 'Year not set';
      var lower = raw.toLowerCase();
      var digitMatch = /(\d+)/.exec(lower);
      if (digitMatch) return 'Year ' + parseInt(digitMatch[1], 10);
      var wordMatch = /\b(one|two|three|four|five|six|seven)\b/.exec(lower);
      if (wordMatch) return 'Year ' + YEAR_WORDS[wordMatch[1]];
      return raw;
    }

    function networkInitials(name) {
      var parts = (name || '').trim().split(/\s+/);
      if (!parts.length || !parts[0]) return '?';
      var first = parts[0].charAt(0);
      var last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
      return (first + last).toUpperCase();
    }

    function updateNetworkCount(n) {
      var el = document.getElementById('network-count');
      if (el) el.textContent = n + (n === 1 ? ' person' : ' people') + ' in the network';
    }

    function renderNetworkMembers(members) {
      var wrap = document.getElementById('network-members-sections');
      var byCourse = {};
      buildNetworkCourseCanon(members);
      members.forEach(function (m) {
        var course = networkCourseLabel((m.course || '').trim()) || 'Course not set';
        if (!byCourse[course]) byCourse[course] = [];
        byCourse[course].push(m);
      });

      var courses = Object.keys(byCourse).sort(function (a, b) {
        var diff = courseSortKey(a) - courseSortKey(b);
        return diff !== 0 ? diff : a.localeCompare(b);
      });

      networkCourseAccents = {};
      wrap.innerHTML = courses.map(function (course, i) {
        var colors = NETWORK_ACCENT_COLORS[NETWORK_ACCENTS[i % NETWORK_ACCENTS.length]];
        networkCourseAccents[course] = colors;
        Object.keys(networkCourseCanon).forEach(function (raw) {
          if (networkCourseCanon[raw] === course) networkCourseAccents[raw] = colors;
        });
        var courseMembers = byCourse[course];

        var byYear = {};
        courseMembers.forEach(function (m) {
          var year = yearGroupLabel(m.year_of_study);
          if (!byYear[year]) byYear[year] = [];
          byYear[year].push(m);
        });
        var years = Object.keys(byYear).sort(function (a, b) {
          var diff = yearSortKey(a) - yearSortKey(b);
          return diff !== 0 ? diff : a.localeCompare(b);
        });

        var yearGroupsHtml = years.map(function (year) {
          var yearMembers = byYear[year].slice().sort(function (a, b) {
            return (a.full_name || '').localeCompare(b.full_name || '');
          });
          return '<div class="network-year-group">' +
            '<h3 class="network-year-label">' + escapeHtml(year) + '</h3>' +
            '<div class="network-grid">' + yearMembers.map(renderNetworkMemberCard).join('') + '</div>' +
            '</div>';
        }).join('');

        return '<div class="network-course-section" style="--network-accent:' + colors.accent + '; --network-accent-light:' + colors.light + '; --network-accent-bg:' + colors.bg + '; --network-accent-rgb:' + colors.rgb + '; --network-accent-fill:' + colors.fill + '; --network-accent-on:' + colors.on + ';">' +
          '<div class="network-course-head"><h2>' + escapeHtml(course) + '</h2><span class="network-course-count">' + courseMembers.length + (courseMembers.length === 1 ? ' member' : ' members') + '</span></div>' +
          yearGroupsHtml +
          '</div>';
      }).join('');
    }

    // Restricted profiles are visible to the Executive Committee only. For
    // everyone else the database sends a redacted row (placeholder name, no
    // course, bio or link - see migration 072) and this draws it blurred and
    // inert, so there is nothing real behind the blur.
    var NETWORK_LOCK_ICON = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
    function renderRestrictedNetworkCard() {
      return '<div class="network-card network-card--restricted" role="group" aria-label="Restricted profile - only the Executive Committee can view or contact them">' +
        '<span class="network-card-lock">' + NETWORK_LOCK_ICON + 'Executive Committee only</span>' +
        '<span class="network-card-avatar" aria-hidden="true">AB</span>' +
        '<span class="network-card-name" aria-hidden="true">Restricted profile</span>' +
        '<span class="network-card-meta" aria-hidden="true">Name hidden</span>' +
        '<span class="network-card-badge" aria-hidden="true">Restricted</span>' +
        '</div>';
    }

    function renderNetworkMemberCard(m) {
      if (m.is_restricted) return renderRestrictedNetworkCard();
      // A pending row (added before they've signed up) always shows a
      // plain "Pending" badge — even if they're destined to be
      // committee once they join, they aren't yet, so the committee
      // gold treatment is reserved for confirmed members.
      var roleLabel = m.is_pending ? 'Pending' : (m.committee_role || NETWORK_TYPE_LABELS[m.member_type] || 'Member');
      var badgeHtml = roleLabel ? '<span class="network-card-badge">' + escapeHtml(roleLabel) + '</span>' : '';
      var linkedinHtml = safeUrl(m.linkedin_url) ? '<span class="network-card-linkedin" aria-hidden="true">' + NETWORK_LINKEDIN_ICON + '</span>' : '';
      var isCommittee = !m.is_pending && (m.member_type === 'executive_committee' || m.member_type === 'supporting_committee');
      // Executive Committee: the full treatment. Supporting Committee: the same colour, softer
      // (no glow, lighter fill, outlined badge) so the two read differently at a glance.
      var cardClass = 'network-card' + (isCommittee ? ' network-card--committee' + (m.member_type === 'supporting_committee' ? ' network-card--supporting' : '') : '') + (m.is_pending ? ' network-card--pending' : '');
      var chatTarget = networkChatTarget('member', m);
      var chatHtml = chatTarget ? '<span class="network-card-msg" data-chat-user="' + escapeHtml(chatTarget) + '" title="Message ' + escapeHtml(m.full_name) + '" aria-hidden="true">' + NETWORK_CHAT_ICON + '</span>' : '';
      return '<button type="button" class="' + cardClass + '" data-network-type="member" data-network-id="' + m.id + '">' +
        linkedinHtml + chatHtml +
        '<span class="network-card-avatar">' + escapeHtml(networkInitials(m.full_name)) + '</span>' +
        '<span class="network-card-name">' + escapeHtml(m.full_name) + '</span>' +
        '<span class="network-card-meta">' + escapeHtml([networkCourseLabel(m.course), m.year_of_study ? yearGroupLabel(m.year_of_study) : ''].filter(Boolean).join(' · ') || '-') + '</span>' +
        badgeHtml +
        '</button>';
    }

    // Before the Network is launched, professionals the viewer isn't allowed to see yet come back from the
    // database as category-only placeholders (migration 093: no name, job, photo or link is ever sent). They are
    // drawn as blurred, locked cards - one per real professional, so the numbers are true.
    var networkProPlaceholders = [];
    var networkComingSoon = 0;      // "Joining soon" cards for professionals not added yet (the president sets how many)
    function networkPlaceholdersRequest() {
      var cards = supabaseClient.rpc('get_network_professional_placeholders').then(function (r) {
        return r.error ? [] : (r.data || []);
      }, function () { return []; });
      var state = supabaseClient.rpc('network_launch_state').then(function (r) {
        networkComingSoon = (!r.error && r.data && r.data.coming_soon) ? Math.max(0, Math.min(30, parseInt(r.data.coming_soon, 10) || 0)) : 0;
      }, function () { networkComingSoon = 0; });
      return Promise.all([cards, state]).then(function (res) { return res[0]; });
    }
    function renderLockedProfessionalCard(ph) {
      var soon = !!ph.soon;
      return '<div class="network-card network-card--restricted network-card--prelaunch' + (soon ? ' network-card--soon-pro' : '') + '" role="group" aria-label="' + (soon ? 'A healthcare professional joining soon' : 'A healthcare professional - revealed when the Network launches') + '">' +
        '<span class="network-card-lock">' + NETWORK_LOCK_ICON + (soon ? 'Joining soon' : 'Revealed at launch') + '</span>' +
        '<span class="network-card-avatar" aria-hidden="true">Dr</span>' +
        '<span class="network-card-name" aria-hidden="true">Healthcare professional</span>' +
        '<span class="network-card-meta" aria-hidden="true">Name hidden until launch</span>' +
        '<span class="network-card-badge" aria-hidden="true">' + (soon ? 'Joining soon' : escapeHtml(PROFESSIONAL_CATEGORY_LABELS[ph.category] || 'Professional')) + '</span>' +
        '</div>';
    }
    function renderNetworkProfessionals(rows) {
      var gridWrap = document.getElementById('network-professionals-wrap');
      var grid = document.getElementById('network-professionals-grid');
      var locked = networkProPlaceholders || [];
      var soonCards = [];
      for (var si = 0; si < networkComingSoon; si++) soonCards.push({ soon: true });
      if (!rows.length && !locked.length && !soonCards.length) {
        gridWrap.style.display = 'none';
        grid.innerHTML = '';
        return;
      }
      gridWrap.style.display = '';
      var sorted = rows.slice().sort(function (a, b) {
        return (a.full_name || '').localeCompare(b.full_name || '');
      });
      grid.innerHTML = sorted.map(renderNetworkProfessionalCard).join('') + locked.map(renderLockedProfessionalCard).join('') + soonCards.map(renderLockedProfessionalCard).join('');
      var note = document.getElementById('network-pro-note');
      if (note) note.hidden = !(locked.length || soonCards.length);
    }

    function renderNetworkProfessionalCard(p) {
      var linkedinHtml = safeUrl(p.linkedin_url) ? '<span class="network-card-linkedin" aria-hidden="true">' + NETWORK_LINKEDIN_ICON + '</span>' : '';
      var proSafePhoto = safeUrl(p.photo_url);
      var avatarHtml = proSafePhoto
        ? '<img src="' + proSafePhoto + '" alt="">'
        : escapeHtml(networkInitials(p.full_name));
      var proChatTarget = networkChatTarget('professional', p);
      var proChatHtml = proChatTarget ? '<span class="network-card-msg" data-chat-user="' + escapeHtml(proChatTarget) + '" title="Message ' + escapeHtml(p.full_name) + '" aria-hidden="true">' + NETWORK_CHAT_ICON + '</span>' : '';
      return '<button type="button" class="network-card network-card--professional" data-network-type="professional" data-network-id="' + p.id + '">' +
        linkedinHtml + proChatHtml +
        '<span class="network-card-avatar">' + avatarHtml + '</span>' +
        '<span class="network-card-name">' + escapeHtml(p.full_name) + '</span>' +
        '<span class="network-card-meta">' + escapeHtml(p.title) + '</span>' +
        '<span class="network-card-badge">' + escapeHtml(PROFESSIONAL_CATEGORY_LABELS[p.category] || 'Professional') + '</span>' +
        '</button>';
    }


    // =====================================================================
    // President-only Network management: select people (pending or full
    // accounts, members or professionals) and remove them, or add someone
    // new. Everything goes through the president-gated policies/RPCs
    // (migrations 032, 035, 063), so this is a convenience over the same
    // permissions the dashboard already has - never a new way in.
    // =====================================================================
    function networkEntryFor(type, id) {
      var record = type === 'member'
        ? networkAllMembers.filter(function (m) { return String(m.id) === String(id); })[0]
        : networkAllProfessionals.filter(function (p) { return String(p.id) === String(id); })[0];
      if (!record) return null;
      var kind = type === 'member' ? (record.is_pending ? 'pending' : 'member') : (record.user_id ? 'professional' : 'professional-pending');
      return {
        key: type + ':' + id,
        type: type,
        id: String(id),
        kind: kind,
        name: record.full_name || 'Unnamed',
        record: record,
        // Never let the president remove their own account from here.
        protectedSelf: (type === 'member' && String(id) === String(networkSelfId)) || (type === 'professional' && record.user_id && record.user_id === networkSelfId)
      };
    }

    var NETWORK_KIND_LABEL = {
      pending: 'pending (no account)',
      member: 'member',
      professional: 'professional',
      'professional-pending': 'professional (no login yet)'
    };

    function networkAllEntries() {
      var all = networkAllMembers.map(function (m) { return networkEntryFor('member', m.id); });
      networkAllProfessionals.forEach(function (p) { all.push(networkEntryFor('professional', p.id)); });
      return all.filter(Boolean);
    }

    function openNetworkDialog(innerHtml, extraClass) {
      var previouslyFocused = document.activeElement;
      var backdrop = document.createElement('div');
      backdrop.className = 'guide-backdrop';
      var dialog = document.createElement('div');
      dialog.className = 'guide-dialog network-admin-dialog' + (extraClass ? ' ' + extraClass : '');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.innerHTML = innerHtml;
      backdrop.appendChild(dialog);
      document.body.appendChild(backdrop);
      document.body.classList.add('guide-open');
      requestAnimationFrame(function () {
        backdrop.classList.add('is-in');
        var first = dialog.querySelector('[data-autofocus]') || dialog.querySelector('input, select, button');
        if (first) first.focus();
      });

      var api = { dialog: dialog, onClose: null };
      function close() {
        document.removeEventListener('keydown', onKey, true);
        backdrop.classList.remove('is-in');
        document.body.classList.remove('guide-open');
        setTimeout(function () { backdrop.remove(); }, 200);
        if (previouslyFocused && previouslyFocused.focus) previouslyFocused.focus();
        if (api.onClose) api.onClose();
      }
      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
        if (e.key !== 'Tab') return;
        var focusable = dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, a[href]');
        if (!focusable.length) return;
        var first = focusable[0];
        var last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
      document.addEventListener('keydown', onKey, true);
      dialog.addEventListener('click', function (e) { if (e.target.closest('[data-dialog-close]')) close(); });
      api.close = close;
      return api;
    }

    // ---- Selection ------------------------------------------------------
    function networkSelectedEntries() {
      return Object.keys(networkSelected).map(function (key) {
        var parts = key.split(':');
        return networkEntryFor(parts[0], parts.slice(1).join(':'));
      }).filter(Boolean);
    }

    function toggleNetworkSelection(card) {
      var entry = networkEntryFor(card.getAttribute('data-network-type'), card.getAttribute('data-network-id'));
      if (!entry) return;
      if (entry.protectedSelf) { announceNetworkAdmin("That's your own account - it can't be removed from here."); return; }
      if (networkSelected[entry.key]) delete networkSelected[entry.key];
      else networkSelected[entry.key] = true;
      applyNetworkSelection();
    }

    function applyNetworkSelection() {
      // Drop anything that's since disappeared (removed, reloaded).
      Object.keys(networkSelected).forEach(function (key) {
        var parts = key.split(':');
        if (!networkEntryFor(parts[0], parts.slice(1).join(':'))) delete networkSelected[key];
      });

      networkContent.classList.toggle('is-managing', networkManageMode);
      document.querySelectorAll('.network-card').forEach(function (card) {
        var key = card.getAttribute('data-network-type') + ':' + card.getAttribute('data-network-id');
        var entry = networkEntryFor(card.getAttribute('data-network-type'), card.getAttribute('data-network-id'));
        var selected = !!networkSelected[key];
        card.classList.toggle('is-selected', networkManageMode && selected);
        card.classList.toggle('is-protected', networkManageMode && !!(entry && entry.protectedSelf));
        if (networkManageMode) card.setAttribute('aria-pressed', selected ? 'true' : 'false');
        else card.removeAttribute('aria-pressed');
      });

      var entries = networkSelectedEntries();
      var bar = document.getElementById('network-selection-bar');
      if (bar) {
        bar.hidden = !(networkManageMode && entries.length);
        var counts = {};
        entries.forEach(function (en) { counts[en.kind] = (counts[en.kind] || 0) + 1; });
        var detail = Object.keys(counts).map(function (k) { return counts[k] + ' ' + NETWORK_KIND_LABEL[k]; }).join(', ');
        bar.querySelector('[data-sel-text]').textContent = entries.length + ' selected' + (detail ? ' (' + detail + ')' : '');
      }
      var pendingCount = networkAllEntries().filter(function (en) { return en.kind === 'pending'; }).length;
      var selectPending = document.getElementById('network-select-pending');
      if (selectPending) {
        selectPending.hidden = !networkManageMode || !pendingCount;
        selectPending.textContent = 'Select all ' + pendingCount + ' pending';
      }
    }

    function announceNetworkAdmin(message) {
      var live = document.getElementById('network-admin-live');
      if (live) { live.textContent = ''; setTimeout(function () { live.textContent = message; }, 30); }
      var toast = document.getElementById('network-admin-toast');
      if (toast) {
        toast.textContent = message;
        toast.hidden = false;
        clearTimeout(announceNetworkAdmin.timer);
        announceNetworkAdmin.timer = setTimeout(function () { toast.hidden = true; }, 6000);
      }
    }

    function setNetworkManageMode(on) {
      networkManageMode = on;
      if (!on) networkSelected = {};
      var btn = document.getElementById('network-manage-toggle');
      if (btn) {
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.textContent = on ? 'Done managing' : 'Manage people';
      }
      applyNetworkSelection();
    }

    // ---- Reload after a change ---------------------------------------------
    function refreshNetwork() {
      return Promise.all([
        supabaseClient.rpc('get_network_members'),
        supabaseClient.from('network_professionals').select('*').order('sort_order', { ascending: true }),
        networkPlaceholdersRequest()
      ]).then(function (results) {
        if (results[0].error) {
          announceNetworkAdmin("Couldn't refresh the Network: " + results[0].error.message);
          return;
        }
        networkAllMembers = results[0].data || [];
        networkAllProfessionals = (results[1] && results[1].data) || [];
        networkProPlaceholders = results[2] || [];
        renderNetworkMembers(networkAllMembers);
        renderNetworkProfessionals(networkAllProfessionals);
        updateNetworkCount(networkAllMembers.length + networkAllProfessionals.length + networkProPlaceholders.length);
        var searchInput = document.getElementById('network-search-input');
        if (searchInput && searchInput.value.trim()) searchInput.dispatchEvent(new Event('input'));
        applyNetworkSelection();
      });
    }

    // ---- Removing -----------------------------------------------------------
    function openNetworkRemoveDialog(entries) {
      entries = entries.filter(function (en) { return !en.protectedSelf; });
      if (!entries.length) return;
      var accounts = entries.filter(function (en) { return en.kind === 'member' || en.kind === 'professional'; });
      var pendings = entries.length - accounts.length;
      var shown = entries.slice(0, 12).map(function (en) {
        return '<li>' + escapeHtml(en.name) + ' <span class="network-admin-kind">' + escapeHtml(NETWORK_KIND_LABEL[en.kind]) + '</span></li>';
      }).join('') + (entries.length > 12 ? '<li class="network-admin-more">…and ' + (entries.length - 12) + ' more</li>' : '');

      var warn = '';
      if (pendings) warn += '<p class="guide-text">' + pendings + (pendings === 1 ? ' person has' : ' people have') + ' no account yet - they\'ll just be taken off the Network and the pending list.</p>';
      if (accounts.length) {
        warn += '<p class="guide-text"><strong>' + accounts.length + (accounts.length === 1 ? ' has a full account' : ' have full accounts') + '.</strong> Removing them permanently deletes their membership/profile record (and what hangs off it, like Sankofa applications and event registrations). <strong>This can\'t be undone.</strong> Their login itself isn\'t deleted - only Supabase\'s Authentication &rarr; Users page can do that.</p>' +
          '<label class="checkbox-option network-admin-confirm"><input type="checkbox" data-confirm-accounts> I understand this permanently deletes ' + (accounts.length === 1 ? 'that account\'s record' : 'those accounts\' records') + '</label>';
      }

      var dlg = openNetworkDialog(
        '<button type="button" class="guide-close" data-dialog-close aria-label="Cancel">&times;</button>' +
        '<span class="guide-eyebrow">Remove from the Network</span>' +
        '<h2 class="guide-title">Remove ' + entries.length + (entries.length === 1 ? ' person' : ' people') + '?</h2>' +
        '<ul class="network-admin-list">' + shown + '</ul>' + warn +
        '<p class="guide-error" id="network-remove-error" role="alert" hidden></p>' +
        '<div class="guide-actions"><button type="button" class="btn btn-primary network-admin-danger" data-do-remove' + (accounts.length ? ' disabled' : '') + '>Remove ' + entries.length + (entries.length === 1 ? ' person' : ' people') + '</button>' +
        '<button type="button" class="btn btn-outline" data-dialog-close data-autofocus>Cancel</button></div>'
      );
      var doBtn = dlg.dialog.querySelector('[data-do-remove]');
      var confirmBox = dlg.dialog.querySelector('[data-confirm-accounts]');
      if (confirmBox) confirmBox.addEventListener('change', function () { doBtn.disabled = !confirmBox.checked; });
      doBtn.addEventListener('click', function () {
        doBtn.disabled = true;
        doBtn.textContent = 'Removing…';
        performNetworkRemoval(entries).then(function (summary) {
          if (summary.failed.length) {
            var err = dlg.dialog.querySelector('#network-remove-error');
            err.textContent = 'Removed ' + summary.removed + '. Couldn\'t remove ' + summary.failed.map(function (f) { return f.name + ' (' + f.message + ')'; }).join('; ');
            err.hidden = false;
            doBtn.hidden = true;
          } else {
            dlg.close();
          }
          announceNetworkAdmin('Removed ' + summary.removed + (summary.removed === 1 ? ' person' : ' people') + ' from the Network' + (summary.failed.length ? ' - ' + summary.failed.length + ' failed.' : '.'));
        });
      });
    }

    // Groups by what has to be deleted and how, then reloads from the
    // server so what's on screen is exactly what's left.
    function performNetworkRemoval(entries) {
      var failed = [];
      var removed = 0;
      var jobs = [];

      entries.filter(function (en) { return en.kind === 'pending'; }).forEach(function (en) {
        jobs.push(supabaseClient.rpc('president_delete_pending_member', { p_id: en.id }).then(function (r) {
          if (r.error) failed.push({ name: en.name, message: r.error.message }); else removed++;
        }));
      });
      [['member', 'members'], ['professional', 'network_professionals'], ['professional-pending', 'network_professionals']].forEach(function (pair) {
        var group = entries.filter(function (en) { return en.kind === pair[0]; });
        group.forEach(function (en) {
          // One by one so a single failure names exactly who it was.
          jobs.push(supabaseClient.from(pair[1]).delete().eq('id', en.id).then(function (r) {
            if (r.error) failed.push({ name: en.name, message: r.error.message }); else removed++;
          }));
        });
      });

      return Promise.all(jobs).then(function () {
        entries.forEach(function (en) { delete networkSelected[en.key]; });
        return refreshNetwork();
      }).then(function () { return { removed: removed, failed: failed }; });
    }

    // ---- Adding ----------------------------------------------------------------
    function openNetworkAddDialog() {
      var courseOptions = LACMS_COURSES.map(function (c) { return '<option value="' + escapeHtml(c) + '"></option>'; }).join('');
      var yearOptions = LACMS_YEARS.map(function (y) { return '<option>' + escapeHtml(y) + '</option>'; }).join('');
      var typeOptions = Object.keys(MEMBER_TYPE_LABELS).map(function (k) { return '<option value="' + k + '">' + escapeHtml(MEMBER_TYPE_LABELS[k]) + '</option>'; }).join('');
      var catOptions = Object.keys(PROFESSIONAL_CATEGORY_LABELS).map(function (k) { return '<option value="' + k + '">' + escapeHtml(PROFESSIONAL_CATEGORY_LABELS[k]) + '</option>'; }).join('');

      var dlg = openNetworkDialog(
        '<button type="button" class="guide-close" data-dialog-close aria-label="Cancel">&times;</button>' +
        '<span class="guide-eyebrow">Add to the Network</span>' +
        '<h2 class="guide-title">Add a person</h2>' +
        '<form class="guide-form" id="network-add-form" novalidate>' +
        '<fieldset class="network-admin-fieldset"><legend>Who</legend>' +
        '<label class="checkbox-option"><input type="radio" name="na-kind" value="member" checked> Member</label>' +
        '<label class="checkbox-option"><input type="radio" name="na-kind" value="professional"> Healthcare professional</label></fieldset>' +
        '<fieldset class="network-admin-fieldset"><legend>Account</legend>' +
        '<label class="checkbox-option"><input type="radio" name="na-account" value="pending" checked> <span><strong>Pending</strong> - no login yet. Shows as "Pending" and is linked automatically when they sign in with this email.</span></label>' +
        '<label class="checkbox-option"><input type="radio" name="na-account" value="full"> <span><strong>Create their login now</strong> - they\'re emailed a link to set their password.</span></label></fieldset>' +
        '<div class="field"><label for="na-name">Full name</label><input type="text" id="na-name" autocomplete="off" data-autofocus></div>' +
        '<div class="field"><label for="na-email">Email</label><input type="email" id="na-email" autocomplete="off"></div>' +
        '<div data-na-fields="member">' +
        '<div class="field"><label for="na-course">Course</label><input type="text" id="na-course" list="na-course-list" autocomplete="off"><datalist id="na-course-list">' + courseOptions + '</datalist></div>' +
        '<div class="field"><label for="na-year">Year of study</label><select id="na-year"><option value="">Select…</option>' + yearOptions + '</select></div>' +
        '<div class="field"><label for="na-type">Member type</label><select id="na-type">' + typeOptions + '</select></div></div>' +
        '<div data-na-fields="professional" hidden>' +
        '<div class="field"><label for="na-title">Job title</label><input type="text" id="na-title" placeholder="e.g. Consultant Cardiologist" autocomplete="off"></div>' +
        '<div class="field"><label for="na-org">Organisation <span class="guide-optional">(optional)</span></label><input type="text" id="na-org" autocomplete="off"></div>' +
        '<div class="field"><label for="na-cat">Category</label><select id="na-cat">' + catOptions + '</select></div></div>' +
        '<p class="guide-error" id="na-error" role="alert" hidden></p>' +
        '<div class="guide-actions"><button type="submit" class="btn btn-primary" id="na-submit">Add to the Network</button>' +
        '<button type="button" class="btn btn-outline" data-dialog-close>Cancel</button></div>' +
        '</form>'
      );

      var form = dlg.dialog.querySelector('#network-add-form');
      var errorEl = dlg.dialog.querySelector('#na-error');
      var submit = dlg.dialog.querySelector('#na-submit');
      var warnedFor = null;
      function val(id) { return dlg.dialog.querySelector('#' + id).value.trim(); }
      function kind() { return form.querySelector('input[name="na-kind"]:checked').value; }
      function account() { return form.querySelector('input[name="na-account"]:checked').value; }
      function showError(message) { errorEl.textContent = message; errorEl.hidden = false; }

      form.addEventListener('change', function () {
        dlg.dialog.querySelectorAll('[data-na-fields]').forEach(function (g) { g.hidden = g.getAttribute('data-na-fields') !== kind(); });
        // Pending professionals have no "member type" etc - nothing else to adjust.
        submit.textContent = account() === 'full' ? 'Create login & add' : 'Add to the Network';
        warnedFor = null;
      });

      form.addEventListener('submit', function (e) {
        e.preventDefault();
        errorEl.hidden = true;
        var name = val('na-name');
        var email = val('na-email').toLowerCase();
        if (!name) { showError('Enter their full name.'); return; }
        if (!email || email.indexOf('@') === -1) { showError('Enter a valid email address.'); return; }
        if (kind() === 'professional' && !val('na-title')) { showError('Enter their job title.'); return; }

        // Catch the duplicate before it happens: same name already listed.
        var sameName = networkAllEntries().filter(function (en) { return en.name.trim().toLowerCase() === name.toLowerCase(); })[0];
        if (sameName && warnedFor !== name.toLowerCase()) {
          warnedFor = name.toLowerCase();
          showError(name + ' is already on the Network (' + NETWORK_KIND_LABEL[sameName.kind] + '). Press the button again if this is a different person.');
          submit.textContent = 'Add anyway';
          return;
        }

        submit.disabled = true;
        var done;
        if (account() === 'pending' && kind() === 'member') {
          done = supabaseClient.rpc('president_add_pending_member', {
            p_email: email, p_full_name: name, p_course: val('na-course'), p_year_of_study: dlg.dialog.querySelector('#na-year').value, p_member_type: dlg.dialog.querySelector('#na-type').value
          }).then(function (r) { return { error: r.error && r.error.message }; });
        } else if (account() === 'pending') {
          // A professional with no login yet is just a profile row with no
          // user_id; it's linked by email when they sign in.
          done = supabaseClient.from('network_professionals').insert({
            email: email, full_name: name, title: val('na-title'), organisation: val('na-org') || null, category: dlg.dialog.querySelector('#na-cat').value
          }).then(function (r) { return { error: r.error && (r.error.code === '23505' ? 'That email is already on the Network.' : r.error.message) }; });
        } else if (kind() === 'member') {
          done = createLoginAndProfile({ kind: 'member', name: name, email: email, profile: {
            course: val('na-course') || null, year_of_study: dlg.dialog.querySelector('#na-year').value || null,
            member_type: dlg.dialog.querySelector('#na-type').value, membership_status: 'active'
          } });
        } else {
          done = createLoginAndProfile({ kind: 'professional', name: name, email: email, profile: {
            title: val('na-title'), organisation: val('na-org') || null, category: dlg.dialog.querySelector('#na-cat').value
          } });
        }

        done.then(function (res) {
          submit.disabled = false;
          if (res.error) { showError(res.error); return; }
          dlg.close();
          refreshNetwork().then(function () {
            announceNetworkAdmin(name + (account() === 'full' ? ' was added and emailed to set their password.' : ' was added as pending.'));
          });
        });
      });
    }

    // ---- The controls themselves ---------------------------------------------
    function initNetworkAdmin() {
      if (networkAdminReady) return;
      networkAdminReady = true;

      var row = networkContent.querySelector('.network-search-row');
      var bar = document.createElement('div');
      bar.className = 'network-admin-bar';
      bar.innerHTML =
        '<span class="network-admin-label">President tools</span>' +
        '<button type="button" class="btn btn-outline" id="network-manage-toggle" aria-pressed="false">Manage people</button>' +
        '<button type="button" class="btn btn-outline" id="network-select-pending" hidden>Select all pending</button>' +
        '<button type="button" class="btn btn-primary" id="network-add-btn">Add person</button>' +
        '<span class="network-admin-hint" id="network-admin-hint" hidden>Click people to select them, then remove.</span>';
      row.parentNode.insertBefore(bar, row);

      var selBar = document.createElement('div');
      selBar.className = 'network-selection-bar';
      selBar.id = 'network-selection-bar';
      selBar.hidden = true;
      selBar.innerHTML = '<span data-sel-text></span><button type="button" class="btn btn-outline" data-sel-clear>Clear</button><button type="button" class="btn btn-primary network-admin-danger" data-sel-remove>Remove selected</button>';
      document.body.appendChild(selBar);

      var toast = document.createElement('div');
      toast.className = 'network-admin-toast';
      toast.id = 'network-admin-toast';
      toast.hidden = true;
      toast.setAttribute('role', 'status');
      document.body.appendChild(toast);
      var live = document.createElement('div');
      live.className = 'visually-hidden';
      live.id = 'network-admin-live';
      live.setAttribute('aria-live', 'polite');
      document.body.appendChild(live);

      document.getElementById('network-manage-toggle').addEventListener('click', function () {
        setNetworkManageMode(!networkManageMode);
        document.getElementById('network-admin-hint').hidden = !networkManageMode;
      });
      document.getElementById('network-add-btn').addEventListener('click', openNetworkAddDialog);
      document.getElementById('network-select-pending').addEventListener('click', function () {
        networkAllEntries().forEach(function (en) { if (en.kind === 'pending') networkSelected[en.key] = true; });
        applyNetworkSelection();
      });
      selBar.querySelector('[data-sel-clear]').addEventListener('click', function () { networkSelected = {}; applyNetworkSelection(); });
      selBar.querySelector('[data-sel-remove]').addEventListener('click', function () { openNetworkRemoveDialog(networkSelectedEntries()); });
      toast.addEventListener('click', function () { toast.hidden = true; });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && networkManageMode && !document.querySelector('.guide-backdrop') && document.getElementById('network-modal').style.display !== 'flex') {
          setNetworkManageMode(false);
          document.getElementById('network-admin-hint').hidden = true;
        }
      });
      applyNetworkSelection();
    }

    function wireNetworkInteractions() {
      networkContent.addEventListener('click', function (e) {
        var card = e.target.closest('.network-card');
        if (!card || card.classList.contains('network-card--restricted')) return;
        if (networkManageMode) {
          toggleNetworkSelection(card);
          return;
        }
        // The little message icon on a card goes straight to the chat.
        var msgIcon = e.target.closest('[data-chat-user]');
        if (msgIcon) {
          e.stopPropagation();
          var cardName = card.querySelector('.network-card-name');
          document.dispatchEvent(new CustomEvent('lacms:chat-open', { detail: { userId: msgIcon.getAttribute('data-chat-user'), name: cardName ? cardName.textContent : '' } }));
          return;
        }
        openNetworkModal(card.getAttribute('data-network-id'), card.getAttribute('data-network-type'));
      });

      document.querySelectorAll('[data-network-modal-close]').forEach(function (el) {
        el.addEventListener('click', closeNetworkModal);
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') closeNetworkModal();
      });

      var searchInput = document.getElementById('network-search-input');
      if (searchInput) {
        searchInput.addEventListener('input', function () {
          var query = searchInput.value.trim().toLowerCase();
          var anyVisible = false;

          document.querySelectorAll('.network-card').forEach(function (card) {
            var name = card.querySelector('.network-card-name').textContent.toLowerCase();
            // Restricted placeholders never match a search - nothing to find.
            var match = !query || (!card.classList.contains('network-card--restricted') && name.indexOf(query) !== -1);
            card.classList.toggle('is-hidden-by-search', !match);
            if (match) anyVisible = true;
          });
          document.querySelectorAll('.network-year-group').forEach(function (group) {
            group.classList.toggle('is-hidden-by-search', !group.querySelector('.network-card:not(.is-hidden-by-search)'));
          });
          document.querySelectorAll('.network-course-section').forEach(function (section) {
            section.classList.toggle('is-hidden-by-search', !section.querySelector('.network-card:not(.is-hidden-by-search)'));
          });
          var profWrap = document.getElementById('network-professionals-wrap');
          if (networkAllProfessionals.length) {
            profWrap.classList.toggle('is-hidden-by-search', !profWrap.querySelector('.network-card:not(.is-hidden-by-search)'));
          }

          document.getElementById('network-search-empty').style.display = anyVisible ? 'none' : 'block';
          updateNetworkCount(document.querySelectorAll('.network-card:not(.is-hidden-by-search)').length);
        });
      }
    }

    function openNetworkModal(id, type) {
      var record = type === 'member'
        ? networkAllMembers.filter(function (m) { return m.id === id; })[0]
        : networkAllProfessionals.filter(function (p) { return String(p.id) === id; })[0];
      if (!record) return;

      var modal = document.getElementById('network-modal');
      var body = document.getElementById('network-modal-body');
      var linkedinBtn = function (url) {
        var safe = safeUrl(url);
        return safe ? '<a class="network-modal-linkedin" href="' + safe + '" target="_blank" rel="noopener">' + NETWORK_LINKEDIN_ICON + 'View LinkedIn</a>' : '';
      };

      if (type === 'member') {
        var roleLabel = record.is_pending ? 'Pending' : (record.committee_role || NETWORK_TYPE_LABELS[record.member_type] || 'Member');
        var bioHtml = record.is_pending
          ? '<p class="network-modal-bio" style="font-style:italic; color: var(--color-text-faint);">Still finishing sign-up - their full profile will appear here once they\'ve joined LACMS.</p>'
          : (record.bio
              ? '<p class="network-modal-bio">' + escapeHtml(record.bio) + '</p>'
              : '<p class="network-modal-bio" style="font-style:italic; color: var(--color-text-faint);">No bio added yet.</p>');
        body.innerHTML =
          '<span class="network-modal-avatar" style="background: var(--color-bg-alt); color: var(--color-gold-light);">' + escapeHtml(networkInitials(record.full_name)) + '</span>' +
          '<h2 class="network-modal-name" id="network-modal-name">' + escapeHtml(record.full_name) + '</h2>' +
          (roleLabel ? '<p class="network-modal-role">' + escapeHtml(roleLabel) + '</p>' : '') +
          '<p class="network-modal-meta">' + escapeHtml([networkCourseLabel(record.course), record.year_of_study ? yearGroupLabel(record.year_of_study) : ''].filter(Boolean).join(' · ') || '-') + '</p>' +
          bioHtml +
          linkedinBtn(record.linkedin_url);
      } else {
        var modalSafePhoto = safeUrl(record.photo_url);
        var avatarHtml = modalSafePhoto
          ? '<img src="' + modalSafePhoto + '" alt="">'
          : escapeHtml(networkInitials(record.full_name));
        body.innerHTML =
          '<span class="network-modal-avatar" style="background: var(--color-bg-alt); color: var(--color-gold-light);">' + avatarHtml + '</span>' +
          '<h2 class="network-modal-name" id="network-modal-name">' + escapeHtml(record.full_name) + '</h2>' +
          '<p class="network-modal-role">' + escapeHtml(record.title) + '</p>' +
          (record.organisation ? '<p class="network-modal-meta">' + escapeHtml(record.organisation) + '</p>' : '') +
          (record.bio ? '<p class="network-modal-bio">' + escapeHtml(record.bio) + '</p>' : '') +
          linkedinBtn(record.linkedin_url);
      }

      // One-tap Member of the Semester nomination (js/nominate.js, migration 099).
      var nominateTarget = networkChatTarget(type, record);
      if (nominateTarget && window.lacmsNominate) {
        body.insertAdjacentHTML('beforeend', '<div class="network-modal-nominate" hidden><button type="button" class="btn btn-outline" data-nominate-user="' + escapeHtml(nominateTarget) + '" data-nominate-name="' + escapeHtml(record.full_name) + '"><span aria-hidden="true">\u2605</span> Nominate for Member of the Semester</button></div>');
        var nominateBox = body.querySelector('.network-modal-nominate');
        window.lacmsNominate.allowed().then(function (ok) { if (ok && nominateBox) nominateBox.hidden = false; });
      }

      var modalChatTarget = networkContent.classList.contains('chat-on') ? networkChatTarget(type, record) : null;
      if (modalChatTarget) {
        body.insertAdjacentHTML('beforeend', '<div class="network-modal-chat"><button type="button" class="btn btn-primary" data-nm-message>' + NETWORK_CHAT_ICON + 'Send a message</button></div>');
        body.querySelector('[data-nm-message]').addEventListener('click', function () {
          closeNetworkModal();
          document.dispatchEvent(new CustomEvent('lacms:chat-open', { detail: { userId: modalChatTarget, name: record.full_name, detail: type === 'member' ? [networkCourseLabel(record.course), record.year_of_study ? yearGroupLabel(record.year_of_study) : ''].filter(Boolean).join(' · ') : record.title } }));
        });
      }

      // President: edit this person's account details (the same form as Dashboard -> Manage accounts).
      if (networkIsPresident && window.lacmsAccountEdit && !(type === 'member' && record.is_pending)) {
        var editType = type === 'member' ? 'member' : 'professional';
        var openEdit = function () {
          window.lacmsAccountEdit.open(editType, String(record.id), function () { closeNetworkModal(); refreshNetwork(); });
        };
        var nameEl = document.getElementById('network-modal-name');
        nameEl.classList.add('is-editable');
        nameEl.setAttribute('title', 'Edit account details');
        nameEl.addEventListener('click', openEdit);
        body.insertAdjacentHTML('beforeend', '<div class="network-modal-admin"><button type="button" class="btn btn-primary" data-nm-edit>Edit account details</button></div>');
        body.querySelector('[data-nm-edit]').addEventListener('click', openEdit);
      }

      if (networkIsPresident) {
        var entry = networkEntryFor(type, id);
        if (entry && !entry.protectedSelf) {
          body.insertAdjacentHTML('beforeend', '<div class="network-modal-admin"><button type="button" class="btn btn-outline network-modal-remove" data-nm-remove>Remove from the Network…</button></div>');
          body.querySelector('[data-nm-remove]').addEventListener('click', function () {
            closeNetworkModal();
            openNetworkRemoveDialog([entry]);
          });
        }
      }

      modal.style.display = 'flex';
      modal.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
    }

    function closeNetworkModal() {
      var modal = document.getElementById('network-modal');
      modal.style.display = 'none';
      modal.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
    }
  }

  // ---- Platform activity dashboard — client-side checks here are only
  // ever a UX shortcut (redirect away / hide a card, don't bother
  // rendering). The real security boundary is is_dashboard_admin() (or,
  // for the three president-only cards, is_president() specifically)
  // inside every RPC and RLS policy behind this page, which raises/
  // denies for anyone else regardless of what this page does.
  //
  // Two roles can land here: the president (full access, all eight
  // cards) and an Executive Committee member (member_type =
  // 'executive_committee' on their own members row) — restricted to
  // MMG, Sankofa, Nominations, Events and Gallery. User Activity,
  // Create Account and Manage Accounts stay president-only, since
  // those touch full account rosters and the ability to create/edit/
  // delete anyone's login — a materially bigger trust boundary than
  // reviewing applications or curating the gallery. ----
  var presidentContent = document.getElementById('president-content');
  if (presidentContent) {
    var presidentAuthGate = document.getElementById('auth-gate');
    var presidentHubError = document.getElementById('hub-error');
    var ONLINE_WINDOW_MS = 5 * 60 * 1000;
    var presidentUserId = null;
    var dashboardRole = null;
    // The five sections non-presidents can be given (by Hub Access rules),
    // and which rule feature controls each.
    var DASH_SHARED_SECTIONS = ['mmg', 'sankofa', 'sankofahub', 'motm', 'events', 'gallery',
      'activity', 'webactivity', 'requests', 'pending', 'chatreports', 'sitestats', 'create', 'manage', 'email', 'feedback', 'partners', 'qr', 'unity', 'wrapped', 'winter'];
    // The original five, which the Executive Committee got by default; used only if Hub Access can't be loaded.
    var DASH_LEGACY_SECTIONS = ['mmg', 'sankofa', 'motm', 'events', 'gallery'];
    var DASH_FEATURE_FOR = {
      mmg: 'dash_mmg', sankofa: 'dash_sankofa', sankofahub: 'sankofa_hub', motm: 'dash_motm', events: 'dash_events', gallery: 'dash_gallery',
      activity: 'dash_activity', webactivity: 'dash_webactivity', requests: 'dash_requests', pending: 'dash_pending', chatreports: 'dash_chatreports',
      sitestats: 'dash_sitestats', create: 'dash_create', manage: 'dash_manage', email: 'dash_email', feedback: 'dash_feedback', partners: 'dash_partners', qr: 'dash_qr', unity: 'dash_unity', wrapped: 'dash_wrapped', winter: 'dash_winter'
    };
    var dashAllowed = {};
    // President: everything. Anyone else: only the shared sections the
    // rules allow - never the president-only ones (accounts, activity,
    // requests, hub access).
    function dashCan(section) {
      if (dashboardRole === 'president') return true;
      return DASH_SHARED_SECTIONS.indexOf(section) !== -1 && !!dashAllowed[section];
    }
    // Never shareable: whoever could edit Hub Access could give themselves everything.
    var PRESIDENT_ONLY_SECTIONS = ['access', 'privacy', 'festive'];

    function enterDashboard(session, role) {
      presidentUserId = session.user.id;
      dashboardRole = role;
      if (role !== 'president') {
        PRESIDENT_ONLY_SECTIONS.concat(DASH_SHARED_SECTIONS).forEach(function (section) {
          if (dashCan(section)) return;
          var card = document.querySelector('[data-dash-section="' + section + '"]');
          if (card) card.style.display = 'none';
        });
        // "View site as" is the president's alone.
        Array.prototype.forEach.call(document.querySelectorAll('[data-open-view-as]'), function (el) { if (el.parentNode) el.parentNode.removeChild(el); });
        // The "place them in a Circle" shortcut only makes sense for people who can manage the Circles.
        if (!dashCan('sankofahub')) {
          Array.prototype.forEach.call(document.querySelectorAll('.sk-hub-link'), function (el) { el.style.display = 'none'; });
        }
      }
      initDashNav();
      loadPresidentDashboard();
      // Keeps "online now" honest without needing a manual reload —
      // only while the tab is actually visible, so it isn't polling
      // Supabase in the background for a tab nobody's looking at.
      setInterval(function () {
        if (document.visibilityState !== 'visible') return;
        loadPresidentDashboard();
        // Website Activity has its own independent load (a different
        // shape of data, fetched by range rather than all at once) - if
        // it's the section currently open, keep its "live now" count and
        // today's numbers fresh too, same 45s cadence as everything else.
        if (currentOpenSection === 'webactivity') loadWebActivity();
      }, 45000);
    }

    supabaseClient.auth.getSession().then(function (result) {
      var session = result.data && result.data.session;
      if (!session) {
        window.location.href = 'member-login.html';
        return;
      }
      if (session.user.id === PRESIDENT_UID) {
        enterDashboard(session, 'president');
        return;
      }
      // Anyone else gets exactly the dashboard sections the Hub Access
      // rules give them (default: Executive Committee, all five), plus the
      // Sankofa Circle manager if the president has put them on its manager
      // list (a separate list from Hub Access: seeing the Sankofa Hub and
      // managing it are different things). If the rules can't be loaded, the
      // original rule: Executive Committee members get the five sections.
      // null = the database doesn't have the newer manager list yet (migration 090 not run), so
      // fall back to the earlier rule below instead of locking a manager out.
      var canManageSankofa = supabaseClient.rpc('sankofa_can_manage').then(
        function (r) { return r.error ? null : r.data === true; },
        function () { return null; }
      );
      Promise.all([getHubAccess(), canManageSankofa]).then(function (results) {
        var access = results[0];
        var managesSankofa = results[1];
        if (managesSankofa === null) {
          // Earlier rule: whoever Hub Access lets into both the Sankofa dashboard section and the Hub.
          managesSankofa = !!(access && access.dash_sankofa && access.dash_sankofa.allowed && access.sankofa_hub && access.sankofa_hub.allowed);
        }
        if (access) {
          DASH_SHARED_SECTIONS.forEach(function (sec) {
            dashAllowed[sec] = !!(access[DASH_FEATURE_FOR[sec]] && access[DASH_FEATURE_FOR[sec]].allowed);
          });
          // Being allowed to edit the feedback forms opens the Feedback section too (it shows just the Forms tab).
          if (access.dash_feedback_edit && access.dash_feedback_edit.allowed) dashAllowed.feedback = true;
          dashAllowed.sankofahub = managesSankofa;
          if (DASH_SHARED_SECTIONS.some(function (sec) { return dashAllowed[sec]; })) {
            enterDashboard(session, 'exec_committee');
          } else {
            window.location.href = 'member-hub.html';
          }
          return;
        }
        supabaseClient
          .from('members')
          .select('member_type')
          .eq('id', session.user.id)
          .maybeSingle()
          .then(function (memberResult) {
            var isExec = !!(memberResult.data && memberResult.data.member_type === 'executive_committee');
            if (isExec) DASH_LEGACY_SECTIONS.forEach(function (sec) { dashAllowed[sec] = true; });
            dashAllowed.sankofahub = managesSankofa;
            if (isExec || managesSankofa) {
              enterDashboard(session, 'exec_committee');
              return;
            }
            window.location.href = 'member-hub.html';
          });
      });
    });

    // ---- Landing grid of section cards, replacing one long scroll —
    // click a card to see just that section, "All sections" to go back.
    // Data for every section still loads together up front (cheap — a
    // handful of indexed RPC calls), only the *display* is split by
    // section; #<section> in the URL deep-links straight to one. ----
    var DASH_SECTIONS = ['activity', 'webactivity', 'mmg', 'sankofa', 'sankofahub', 'motm', 'events', 'gallery', 'requests', 'access', 'privacy', 'unity', 'wrapped', 'winter', 'pending', 'chatreports', 'sitestats', 'festive', 'create', 'manage', 'email', 'feedback', 'partners', 'qr'];
    var dashLanding = document.getElementById('dash-landing');
    var currentOpenSection = null;
    function showDashSection(section) {
      if (DASH_SECTIONS.indexOf(section) === -1) section = null;
      // Defensive, not the real gate — a stale bookmark or shared link
      // pointing at a president-only section (e.g. #manage) for an
      // Executive Committee member falls back to the landing grid
      // instead of opening an empty, error-filled panel; the RPCs
      // behind it would refuse the data either way.
      if (section && !dashCan(section)) {
        section = null;
      }
      currentOpenSection = section;
      if (dashLanding) dashLanding.style.display = section ? 'none' : '';
      DASH_SECTIONS.forEach(function (s) {
        var panel = document.getElementById('dash-panel-' + s);
        if (panel) panel.style.display = s === section ? '' : 'none';
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    function initDashNav() {
      document.querySelectorAll('[data-dash-section]').forEach(function (card) {
        card.addEventListener('click', function () {
          var section = card.getAttribute('data-dash-section');
          showDashSection(section);
          window.history.replaceState(null, '', '#' + section);
          if (section === 'webactivity') loadWebActivity();
          if (section === 'access' && dashboardRole === 'president') loadHubAccess();
          if (section === 'pending' && dashCan('pending')) loadPendingMembers();
        });
      });
      document.querySelectorAll('[data-dash-back]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          showDashSection(null);
          window.history.replaceState(null, '', window.location.pathname);
        });
      });
      document.querySelectorAll('#activity-range-tabs [data-activity-range]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          loadWebActivityRange(btn.getAttribute('data-activity-range'));
        });
      });
      var initialSection = (window.location.hash || '').replace('#', '');
      if (DASH_SECTIONS.indexOf(initialSection) !== -1) {
        showDashSection(initialSection);
        if (initialSection === 'webactivity') loadWebActivity();
        if (initialSection === 'access' && dashboardRole === 'president') loadHubAccess();
        if (initialSection === 'pending' && dashCan('pending')) loadPendingMembers();
      }
    }
    function setDashCount(section, text) {
      var el = document.getElementById('dash-count-' + section);
      if (el) el.textContent = text;
    }

    // A failed RPC used to just render nothing — no list, no "nothing
    // here yet" message, no error — which looks exactly like "this
    // feature has no data" from the outside, when the real story is
    // "the load failed." This puts an actual, visible error in the
    // section's own empty-state slot instead, and reddens the card
    // count so it's obvious from the landing grid too.
    function showSectionLoadError(listId, emptyId, countSection, errorMessage) {
      var listEl = document.getElementById(listId);
      var emptyEl = document.getElementById(emptyId);
      if (listEl) listEl.innerHTML = '';
      if (emptyEl) {
        // This page is president/Executive Committee only, so the raw
        // Postgres/PostgREST error is safe (and far more useful than a
        // generic message) to show right here — no need to dig through
        // devtools to diagnose a migration that hasn't run yet or a
        // broken RPC.
        emptyEl.textContent = "Couldn't load this section" + (errorMessage ? ': ' + errorMessage : '') + " - try refreshing, or email acms@lincolnsu.com if this doesn't resolve soon.";
        emptyEl.style.color = '#ef8b8f';
        emptyEl.style.display = 'block';
      }
      if (countSection) setDashCount(countSection, 'Failed to load');
    }

    function loadPresidentDashboard() {
      // Re-beats the president's own presence every single time this
      // runs (initial load, the 45s auto-refresh, and manual refresh
      // alike) rather than relying on the separate site-wide heartbeat's
      // own independent timing — whoever is looking at this page right
      // now is, by definition, using the site right now, so their own
      // row should never be able to go stale while they're on it.
      var beatOwnPresence = presidentUserId
        ? supabaseClient.from('member_presence').upsert({ id: presidentUserId, last_seen_at: new Date().toISOString() })
        : Promise.resolve();

      // The three president-only RPCs behind User Activity/Manage
      // Accounts are simply never called for an Executive Committee
      // session — they'd raise "Not authorized" anyway (migration 037
      // kept them is_president()-only), so there's no reason to fire a
      // request that can only fail. Placeholder empty results keep the
      // results array the same shape either way, so every index below
      // still lines up regardless of role.
      var isPresident = dashboardRole === 'president';
      // What this person may load (the president may load everything).
      var canActivity = dashCan('activity'), canManage = dashCan('manage'), canPending = dashCan('pending'), canRequests = dashCan('requests');
      var needPeople = canActivity || canManage;
      var needPending = canActivity || canManage || canPending;
      beatOwnPresence.then(function () {
        return Promise.all([
          needPeople ? supabaseClient.rpc('president_get_members') : Promise.resolve({ data: [], error: null }),
          needPending ? supabaseClient.rpc('president_get_pending_members') : Promise.resolve({ data: [], error: null }),
          needPeople ? supabaseClient.rpc('president_get_professionals') : Promise.resolve({ data: [], error: null }),
          dashCan('mmg') ? supabaseClient.rpc('president_get_mmg_guests') : Promise.resolve({ data: [], error: null }),
          dashCan('sankofa') ? supabaseClient.rpc('president_get_sankofa_applications') : Promise.resolve({ data: [], error: null }),
          dashCan('sankofa') ? supabaseClient.rpc('president_get_sankofa_mentor_applications') : Promise.resolve({ data: [], error: null }),
          dashCan('motm') ? supabaseClient.rpc('president_get_motm_nominations') : Promise.resolve({ data: [], error: null }),
          dashCan('events') ? supabaseClient.rpc('president_get_event_registrations') : Promise.resolve({ data: [], error: null }),
          canRequests ? supabaseClient.rpc('president_get_account_requests') : Promise.resolve({ data: [], error: null }),
          canRequests
            ? supabaseClient.from('account_request_emails').select('*').order('created_at', { ascending: false })
            : Promise.resolve({ data: [], error: null }),
          isPresident
            ? supabaseClient.from('sankofa_application_emails').select('*').order('created_at', { ascending: false })
            : Promise.resolve({ data: [], error: null }),
          isPresident
            ? supabaseClient.from('member_email_log').select('ref_id, status, error, created_at').eq('kind', 'sankofa_application').order('created_at', { ascending: false })
            : Promise.resolve({ data: [], error: null })
        ]);
      }).then(function (results) {
        if (presidentAuthGate) presidentAuthGate.style.display = 'none';

        if (((needPeople && (results[0].error || results[2].error)) || (needPending && results[1].error)) || (dashCan('mmg') && results[3].error)) {
          showMessage(presidentHubError, "Couldn't load the dashboard right now - try refreshing, or email acms@lincolnsu.com if this doesn't resolve soon.");
          return;
        }

        presidentContent.style.display = '';

        var mmgGuests = results[3].data || [];

        if (needPeople || needPending) {
          var members = results[0].data || [];
          var pendingMembers = results[1].data || [];
          var professionals = results[2].data || [];
          var courseAccent = buildCourseAccentMap(members);
          var activityTotal = members.length + professionals.length + mmgGuests.length + pendingMembers.length;

          if (canActivity) {
            renderOnlineNow(members, professionals, mmgGuests, courseAccent);
            renderStats(members, pendingMembers, professionals, mmgGuests);
            renderAttentionList(members, pendingMembers, professionals, mmgGuests);
            renderPeopleSection(members, professionals, courseAccent);
            setDashCount('activity', activityTotal + (activityTotal === 1 ? ' account' : ' accounts'));
          }
          if (canManage) {
            renderManageAccountsList(members, professionals, mmgGuests);
            setDashCount('manage', activityTotal + (activityTotal === 1 ? ' account' : ' accounts'));
          }
          if (canPending || canActivity || canManage) {
            setDashCount('pending', pendingMembers.length + (pendingMembers.length === 1 ? ' without an account' : ' without accounts'));
          }
        }

        if (dashCan('mmg')) {
          renderMmgSection(mmgGuests);
          setDashCount('mmg', mmgGuests.length + (mmgGuests.length === 1 ? ' guest' : ' guests'));
        }

        // Sankofa mentee applications (migration 028) and mentor
        // applications (migration 029, a separate public no-account
        // table) are two different shapes fetched from two different
        // RPCs — normalised into one list here so the dashboard can show
        // and filter them together. Whatever succeeds still renders even
        // if the other RPC errors (e.g. a migration hasn't been run yet
        // on this database) — a missing newer feature shouldn't take
        // down the older one. Either error is still surfaced, though —
        // silently showing "no applications" when the real story is "the
        // load failed" is exactly the kind of thing that looks like a
        // missing submission but isn't.
        if (results[4].error) console.error('Sankofa mentee applications failed to load:', results[4].error.message);
        if (results[5].error) console.error('Sankofa mentor applications failed to load:', results[5].error.message);
        var mentees = results[4].error ? [] : (results[4].data || []);
        var mentors = results[5].error ? [] : (results[5].data || []).map(function (m) {
          return {
            id: m.id,
            applicant_type: 'mentor',
            full_name: m.full_name,
            email: m.email,
            created_at: m.created_at,
            job_title: m.job_title,
            organisation: m.organisation,
            linkedin_url: m.linkedin_url,
            offer_statement: m.offer_statement,
            status: m.status
          };
        });
        sankofaEmailsAll = results[10] && !results[10].error ? (results[10].data || []) : [];
        sankofaAutoSent = {};
        if (results[11] && !results[11].error) (results[11].data || []).forEach(function (x) { (sankofaAutoSent[x.ref_id] = sankofaAutoSent[x.ref_id] || []).push(x); });
        var sankofaMerged = mentees.concat(mentors).sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); });
        if (!dashCan('sankofa')) {
          // not shown to this person - nothing to render
        } else if (results[4].error && results[5].error) {
          showSectionLoadError('sankofa-applications-list', 'sankofa-applications-empty', 'sankofa', results[4].error.message);
        } else {
          renderSankofaApplications(sankofaMerged);
          setDashCount('sankofa', sankofaMerged.length + (sankofaMerged.length === 1 ? ' application' : ' applications') + (results[4].error || results[5].error ? ' (partial - see console)' : ''));
        }

        if (!dashCan('motm')) {
          // not shown to this person
        } else if (results[6].error) {
          console.error('Member of the Semester nominations failed to load:', results[6].error.message);
          showSectionLoadError('motm-nominations-list', 'motm-nominations-empty', 'motm', results[6].error.message);
        } else {
          var motmList = results[6].data || [];
          renderMotmNominations(motmList);
          renderMotmGoal();
          setDashCount('motm', motmList.length + (motmList.length === 1 ? ' nomination' : ' nominations'));
        }
        if (!dashCan('events')) {
          // not shown to this person
        } else if (results[7].error) {
          console.error('Event registrations failed to load:', results[7].error.message);
          showSectionLoadError('event-registrations-sections', 'event-registrations-empty', 'events', results[7].error.message);
        } else {
          var eventsList = results[7].data || [];
          renderEventRegistrations(eventsList);
          setDashCount('events', eventsList.length + (eventsList.length === 1 ? ' registration' : ' registrations'));
        }
        if (canRequests) {
          if (results[8].error) {
            console.error('Account requests failed to load:', results[8].error.message);
            showSectionLoadError('account-requests-list', 'account-requests-empty', 'requests', results[8].error.message);
          } else {
            var accountRequestsList = results[8].data || [];
            if (results[9].error) console.warn('Account request email log failed to load (has migration 057 been run?):', results[9].error.message);
            accountRequestEmailsAll = results[9].error ? [] : (results[9].data || []);
            renderAccountRequests(accountRequestsList);
            updateRequestCounts();
          }
          loadProfessionalRequests();
        }
        if (dashCan('gallery')) {
          loadGallerySubmissions();
          loadGalleryManage();
        }

        dashLastLoaded = new Date();
        var updatedLabel = document.getElementById('dash-updated-label');
        if (updatedLabel) updatedLabel.textContent = 'Updated just now';

        // Search filters this freshly-rendered DOM immediately, so
        // switching between an auto-refresh and an active search term
        // never shows a stale, unfiltered flash.
        if (dashSearchInput && dashSearchInput.value.trim()) {
          dashSearchInput.dispatchEvent(new Event('input'));
        }
      });
    }

    // The single source of truth for "how recently was this person
    // active" — genuinely the more recent of the two signals available,
    // not just whichever field happens to be non-null. last_seen_at is
    // the client-side 30-second heartbeat; last_sign_in_at is Supabase's
    // own server-side timestamp, set the instant a sign-in succeeds, no
    // JS execution required afterward. Comparing both and taking
    // whichever is actually newer means neither can mask a more recent
    // one from the other (this used to just prefer last_seen_at
    // unconditionally, which could show a stale sign-in from days ago
    // over a real one from an hour ago whenever that one visit's
    // heartbeat hadn't landed — a closed tab, a phone locked before the
    // first beat fires, a flaky connection).
    function presidentLastActivity(row) {
      var seenAt = row.last_seen_at ? new Date(row.last_seen_at).getTime() : 0;
      var signedInAt = row.last_sign_in_at ? new Date(row.last_sign_in_at).getTime() : 0;
      if (!seenAt && !signedInAt) return null;
      return seenAt >= signedInAt ? row.last_seen_at : row.last_sign_in_at;
    }

    // Online/active status now reads purely from real activity evidence
    // (the function above) — it no longer requires activated_at to be
    // set first. That gate used to hide genuine, recent usage the
    // moment activated_at itself was wrong for any reason (this
    // project's own history has a documented case of exactly that, see
    // migration 027) — someone could be demonstrably signing in and
    // using the site today and still show "hasn't opened invite"
    // because a separate bookkeeping flag never got set. A real
    // timestamp — a heartbeat, or Supabase's own sign-in record — is
    // direct proof of use and shouldn't need a second flag to agree
    // with it before it's trusted. activated_at still matters
    // elsewhere: the "Needs a nudge" list and the "Mark active" button
    // are unaffected by this and keep tracking it exactly as before, so
    // nothing about *that* tracking is lost — this only changes what
    // the status pill itself is willing to believe.
    function presidentIsOnline(row) {
      var lastActivity = presidentLastActivity(row);
      if (!lastActivity) return false;
      return (Date.now() - new Date(lastActivity).getTime()) < ONLINE_WINDOW_MS;
    }

    // Most-recently-active first, across every roster on the page —
    // whoever's using the site right now (or most recently did) always
    // rises to the top, rather than being buried inside a course/year
    // group. Anyone with no activity at all (never signed in) sorts to
    // the bottom, alphabetically among themselves.
    function dashByActivity(a, b) {
      var ta = presidentLastActivity(a);
      var tb = presidentLastActivity(b);
      var na = ta ? new Date(ta).getTime() : -1;
      var nb = tb ? new Date(tb).getTime() : -1;
      if (na !== nb) return nb - na;
      return (a.full_name || '').localeCompare(b.full_name || '');
    }

    // Real activity evidence always wins first — "Online now" if it's
    // within the last five minutes, otherwise "Active · X ago" with
    // whatever timestamp that evidence actually is (their most recent
    // sign-in, even from the invite link itself, is still real
    // evidence of when they last touched the account). activated_at
    // only comes into play once there's no activity evidence at all: a
    // plain "Active" for someone the president has manually confirmed
    // with "Mark active" but who has no tracked timestamp yet, and
    // "Hasn't opened invite" for genuinely nothing at all.
    function presidentStatus(row) {
      var lastActivity = presidentLastActivity(row);
      if (lastActivity) {
        if ((Date.now() - new Date(lastActivity).getTime()) < ONLINE_WINDOW_MS) {
          return { label: 'Online now', cls: 'online' };
        }
        return { label: 'Active · ' + timeAgo(lastActivity), cls: 'active' };
      }
      if (row.activated_at) {
        return { label: 'Active', cls: 'active' };
      }
      return { label: "Hasn't opened invite", cls: 'unopened' };
    }

    function presidentInitials(name) {
      var parts = (name || '').trim().split(/\s+/);
      if (!parts.length || !parts[0]) return '?';
      var first = parts[0].charAt(0);
      var last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
      return (first + last).toUpperCase();
    }

    function renderRosterRow(name, detail, row, type, accent) {
      var status = presidentStatus(row);
      var activatedLabel = row.activated_at ? timeAgo(row.activated_at) : '-';
      var loginLabel = row.last_sign_in_at ? timeAgo(row.last_sign_in_at) : '-';
      // Whether someone genuinely finished setting up can't always be
      // told apart from "only ever opened the invite" using the data
      // available — this is the manual override for when you actually
      // know, from talking to them, that they did.
      var markActiveBtn = (!row.activated_at && row.id)
        ? '<button type="button" class="roster-mark-active" data-mark-active data-id="' + escapeHtml(row.id) + '" data-type="' + escapeHtml(type || 'member') + '">Mark active</button>'
        : '';
      // A member's avatar carries their course's Network colour; a
      // professional/MMG guest keeps their fixed type colour from the
      // roster-avatar--{type} class instead (no accent passed for those).
      var avatarStyle = accent && DASH_ACCENT_COLORS[accent]
        ? ' style="background:' + DASH_ACCENT_COLORS[accent].bg + '; color:' + DASH_ACCENT_COLORS[accent].fg + ';"'
        : '';
      return '<div class="roster-row" data-name="' + escapeHtml((name || '').toLowerCase()) + '">' +
        '<div class="roster-main">' +
        '<span class="roster-avatar roster-avatar--' + (type || 'member') + '"' + avatarStyle + '>' + escapeHtml(presidentInitials(name)) + '</span>' +
        '<div class="roster-info"><div class="roster-name">' + escapeHtml(name || 'Unnamed') + '</div>' +
        (detail ? '<div class="roster-detail">' + escapeHtml(detail) + '</div>' : '') +
        '</div></div>' +
        '<span class="roster-status roster-status--' + status.cls + '">' + escapeHtml(status.label) + '</span>' +
        '<span class="roster-time" data-label="Set up">' + escapeHtml(activatedLabel) + '</span>' +
        '<span class="roster-time" data-label="Last login">' + escapeHtml(loginLabel) + '</span>' +
        markActiveBtn +
        '</div>';
    }

    function renderStats(members, pendingMembers, professionals, mmgGuests) {
      var real = members.concat(professionals).concat(mmgGuests);
      var onlineCount = real.filter(presidentIsOnline).length;
      var activatedCount = real.filter(function (r) { return !!r.activated_at; }).length;
      var needsAttentionCount = real.filter(function (r) { return !r.activated_at; }).length + pendingMembers.length;
      var totalCount = real.length + pendingMembers.length;

      var stats = [
        { num: totalCount, label: 'Total accounts', cls: 'total' },
        { num: onlineCount, label: 'Online now', cls: 'online' },
        { num: activatedCount, label: 'Fully set up', cls: 'setup' },
        { num: needsAttentionCount, label: 'Needs a nudge', cls: 'pending' }
      ];
      document.getElementById('dash-stats').innerHTML = stats.map(function (s) {
        return '<div class="dash-stat dash-stat--' + s.cls + '"><div class="dash-stat-num">' + s.num + '</div><div class="dash-stat-label">' + escapeHtml(s.label) + '</div></div>';
      }).join('');
    }

    // ---------------------------------------------------------------
    // Website Activity (president-only) — real page-view traffic across
    // the whole public site, from db/migrations/040's page_views table.
    // Loaded independently of the main Promise.all above (it's a
    // different data shape, fetched by range rather than all at once):
    // once when the panel first opens or a #webactivity link is
    // followed, again on every range-tab click, and folded into the
    // existing 45s auto-refresh while this panel is the one on screen.
    // ---------------------------------------------------------------
    var PAGE_FRIENDLY_NAMES = {
      'index.html': 'Homepage',
      'about.html': 'About us',
      'events.html': 'Events',
      'programmes.html': 'Programmes',
      'opportunities.html': 'Opportunities',
      'motm.html': 'Member of the Semester',
      'news.html': 'News',
      'gallery.html': 'Gallery',
      'join.html': 'Join LACMS',
      'login.html': 'Login (choose account type)',
      'member-login.html': 'Member login',
      'member-hub.html': 'Member hub',
      'member-network.html': 'Network',
      'member-perks.html': 'Perks & discounts',
      'member-sankofa.html': 'Sankofa application',
      'sankofa.html': 'Sankofa Mentorship',
      'mmg.html': 'MMG (public page)',
      'mmg-login.html': 'MMG login',
      'mmg-hub.html': 'MMG hub',
      'president-dashboard.html': 'President dashboard'
    };
    function friendlyPageName(path) { return PAGE_FRIENDLY_NAMES[path] || path; }
    function formatCount(n) { return (n || 0).toLocaleString('en-GB'); }
    function pluralise(n, noun) { return n + ' ' + noun + (n === 1 ? '' : 's'); }

    function formatBucketLabel(d, rangeKey) {
      if (rangeKey === 'today') {
        var h = d.getHours();
        if (h === 0) return '12am';
        if (h === 12) return '12pm';
        return h < 12 ? (h + 'am') : ((h - 12) + 'pm');
      }
      if (rangeKey === '7d') return d.toLocaleDateString('en-GB', { weekday: 'short' });
      if (rangeKey === '1y' || rangeKey === 'all') {
        return d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
      }
      return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    }
    function formatBucketTooltipDate(d, rangeKey) {
      if (rangeKey === 'today') {
        return 'Today, ' + formatBucketLabel(d, 'today') + '–' + formatBucketLabel(new Date(d.getTime() + 3600000), 'today');
      }
      if (rangeKey === '1y' || rangeKey === 'all') {
        return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
      }
      if (rangeKey === '90d') {
        return 'Week of ' + d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
      }
      return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    }
    // Showing a label under every single bar gets unreadable past ~12
    // bars (today's 24 hours, 30 days) — this thins them out to roughly
    // 8-10 evenly-spaced labels while always keeping the first and last,
    // so the chart's start/end are never ambiguous.
    function shouldShowBucketLabel(index, total) {
      if (total <= 12) return true;
      if (index === 0 || index === total - 1) return true;
      var step = Math.ceil(total / 9);
      return index % step === 0;
    }

    function renderActivitySummary(s) {
      // baseline_views/baseline_visitors (migration 041) is an optional,
      // manually-set estimate of visits before tracking existed at all -
      // site_settings.activity_baseline_views/visitors, left at 0 unless
      // the president has set one via Table Editor. It's already folded
      // into alltime_views/alltime_visitors by the RPC; this just adds a
      // one-line note so the All-time tile is honest about where the
      // extra count comes from, rather than presenting an estimate as if
      // it were exactly-tracked data.
      var baselineViews = Number(s.baseline_views) || 0;
      var alltimeSub = pluralise(s.alltime_visitors || 0, 'visitor');
      if (baselineViews > 0) {
        alltimeSub += ' · incl. ~' + formatCount(baselineViews) + ' est. before tracking';
      }
      var stats = [
        { num: s.today_views, label: 'Today', sub: pluralise(s.today_visitors || 0, 'visitor'), cls: 'today' },
        { num: s.week_views, label: 'Past 7 days', sub: pluralise(s.week_visitors || 0, 'visitor'), cls: 'week' },
        { num: s.month_views, label: 'Past 30 days', sub: pluralise(s.month_visitors || 0, 'visitor'), cls: 'month' },
        { num: s.year_views, label: 'Past year', sub: pluralise(s.year_visitors || 0, 'visitor'), cls: 'year' },
        { num: s.alltime_views, label: 'All time', sub: alltimeSub, cls: 'alltime' }
      ];
      var statsEl = document.getElementById('activity-summary-stats');
      if (!statsEl) return;
      statsEl.innerHTML = stats.map(function (st) {
        return '<div class="dash-stat dash-stat--' + st.cls + '">' +
          '<div class="dash-stat-num">' + formatCount(st.num) + '</div>' +
          '<div class="dash-stat-label">' + escapeHtml(st.label) + '</div>' +
          '<div class="dash-stat-sub">' + escapeHtml(st.sub) + '</div>' +
          '</div>';
      }).join('');
    }

    function renderActivityLive(liveCount) {
      var countEl = document.getElementById('activity-live-count');
      var wrapEl = document.getElementById('activity-live');
      if (countEl) countEl.textContent = formatCount(liveCount);
      if (wrapEl) {
        wrapEl.classList.toggle('is-empty', !liveCount);
        wrapEl.querySelector('.activity-live-label').textContent = liveCount === 1 ? 'person on the site right now' : 'people on the site right now';
      }
    }

    function renderActivityChart(rows, rangeKey) {
      var chartEl = document.getElementById('activity-chart');
      var emptyEl = document.getElementById('activity-chart-empty');
      if (!chartEl) return;
      var totalViews = rows.reduce(function (sum, r) { return sum + Number(r.views); }, 0);
      if (!rows.length || !totalViews) {
        chartEl.innerHTML = '';
        if (emptyEl) { emptyEl.style.color = ''; emptyEl.style.display = 'block'; emptyEl.textContent = 'No activity recorded yet for this range.'; }
        renderActivityBaselineNote(rangeKey);
        return;
      }
      if (emptyEl) emptyEl.style.display = 'none';
      var maxViews = Math.max.apply(null, rows.map(function (r) { return Number(r.views); }).concat([1]));
      var bars = '';
      var labels = '';
      rows.forEach(function (r, i) {
        var d = new Date(r.bucket_start);
        var pct = Math.round((Number(r.views) / maxViews) * 100);
        var tooltip = formatBucketTooltipDate(d, rangeKey) + ' · ' + pluralise(Number(r.views), 'view') + ' · ' + pluralise(Number(r.visitors), 'visitor');
        bars += '<div class="activity-bar" data-tooltip="' + escapeHtml(tooltip) + '">' +
          '<div class="activity-bar-fill" style="height:' + Math.max(pct, 2) + '%;"></div>' +
          '</div>';
        labels += '<span>' + (shouldShowBucketLabel(i, rows.length) ? escapeHtml(formatBucketLabel(d, rangeKey)) : '') + '</span>';
      });
      chartEl.innerHTML = '<div class="activity-chart-bars">' + bars + '</div><div class="activity-chart-labels">' + labels + '</div>';
      renderActivityBaselineNote(rangeKey);
    }

    // The All-time stat tile can include a manual pre-tracking estimate
    // (migration 041) that this chart never draws, since there's no way
    // to know which day(s) it belongs on - only relevant on the 'all'
    // range, where someone could otherwise notice the chart's bars add
    // up to less than the All-time tile and wonder if something's broken.
    function renderActivityBaselineNote(rangeKey) {
      var noteEl = document.getElementById('activity-chart-baseline-note');
      if (!noteEl) return;
      if (rangeKey === 'all' && activityBaselineViews > 0) {
        noteEl.textContent = 'The All-time tile above also includes an estimated ' + formatCount(activityBaselineViews) + ' visit' + (activityBaselineViews === 1 ? '' : 's') + ' from before tracking started - this chart only ever shows what was actually tracked.';
        noteEl.style.display = 'block';
      } else {
        noteEl.style.display = 'none';
      }
    }

    function renderTopPages(rows) {
      var listEl = document.getElementById('activity-top-pages');
      var emptyEl = document.getElementById('activity-top-pages-empty');
      if (!listEl) return;
      if (!rows.length) {
        listEl.innerHTML = '';
        if (emptyEl) emptyEl.style.display = 'block';
        return;
      }
      if (emptyEl) emptyEl.style.display = 'none';
      var maxViews = Math.max.apply(null, rows.map(function (r) { return Number(r.views); }).concat([1]));
      listEl.innerHTML = rows.map(function (r) {
        var pct = Math.round((Number(r.views) / maxViews) * 100);
        return '<div class="activity-page-row">' +
          '<span class="activity-page-name">' + escapeHtml(friendlyPageName(r.path)) + '</span>' +
          '<div class="activity-page-bar-track"><div class="activity-page-bar-fill" style="width:' + pct + '%;"></div></div>' +
          '<span class="activity-page-count">' + formatCount(r.views) + '</span>' +
          '</div>';
      }).join('');
    }

    var activityCurrentRange = 'today';
    var activityLoadToken = 0;
    var activityBaselineViews = 0;

    function loadWebActivitySummaryAndLive() {
      supabaseClient.rpc('president_activity_summary').then(function (result) {
        if (result.error) { console.error('Website activity summary failed to load:', result.error.message); return; }
        var row = (result.data && result.data[0]) || {};
        activityBaselineViews = Number(row.baseline_views) || 0;
        renderActivitySummary(row);
        renderActivityLive(row.live_now || 0);
        renderActivityBaselineNote(activityCurrentRange);
        setDashCount('webactivity', pluralise(row.today_views || 0, 'view') + ' today');
      });
    }

    function loadWebActivityRange(rangeKey) {
      activityCurrentRange = rangeKey;
      document.querySelectorAll('#activity-range-tabs [data-activity-range]').forEach(function (btn) {
        btn.classList.toggle('is-active', btn.getAttribute('data-activity-range') === rangeKey);
      });
      var thisLoad = ++activityLoadToken;
      Promise.all([
        supabaseClient.rpc('president_activity_series', { range_key: rangeKey }),
        supabaseClient.rpc('president_activity_top_pages', { range_key: rangeKey, limit_n: 8 })
      ]).then(function (results) {
        if (thisLoad !== activityLoadToken) return; // a newer range was picked before this one came back
        var seriesResult = results[0];
        var topPagesResult = results[1];
        if (seriesResult.error || topPagesResult.error) {
          var err = seriesResult.error || topPagesResult.error;
          console.error('Website activity range failed to load:', err.message);
          showSectionLoadError('activity-top-pages', 'activity-chart-empty', 'webactivity', err.message);
          var chartEl = document.getElementById('activity-chart');
          if (chartEl) chartEl.innerHTML = '';
          return;
        }
        renderActivityChart(seriesResult.data || [], rangeKey);
        renderTopPages(topPagesResult.data || []);
      });
    }

    function loadWebActivity() {
      loadWebActivitySummaryAndLive();
      loadWebActivityRange(activityCurrentRange);
    }

    function renderAttentionList(members, pendingMembers, professionals, mmgGuests) {
      var table = document.getElementById('attention-table');
      var emptyEl = document.getElementById('attention-empty');
      var items = [];

      members.forEach(function (m) {
        if (m.activated_at) return;
        items.push({ name: m.full_name, detail: [m.course, m.year_of_study].filter(Boolean).join(' · ') || 'LACMS member', row: m, type: 'member' });
      });
      professionals.forEach(function (p) {
        if (p.activated_at) return;
        items.push({ name: p.full_name, detail: p.title || 'Professional', row: p, type: 'professional' });
      });
      mmgGuests.forEach(function (g) {
        if (g.activated_at) return;
        items.push({ name: g.full_name, detail: g.university || 'MMG guest', row: g, type: 'mmg' });
      });
      pendingMembers.forEach(function (pm) {
        items.push({
          name: pm.full_name,
          detail: [pm.course, pm.year_of_study].filter(Boolean).join(' · ') || 'Not yet invited',
          row: {},
          type: 'member',
          isPending: true
        });
      });

      if (!items.length) {
        emptyEl.style.display = 'block';
        table.innerHTML = '';
        return;
      }
      emptyEl.style.display = 'none';
      table.innerHTML = items.map(function (it) {
        if (it.isPending) {
          return '<div class="roster-row" data-name="' + escapeHtml((it.name || '').toLowerCase()) + '">' +
            '<div class="roster-main">' +
            '<span class="roster-avatar roster-avatar--' + it.type + '">' + escapeHtml(presidentInitials(it.name)) + '</span>' +
            '<div class="roster-info"><div class="roster-name">' + escapeHtml(it.name) + '</div><div class="roster-detail">' + escapeHtml(it.detail) + '</div></div>' +
            '</div>' +
            '<span class="roster-status roster-status--unopened">Not yet invited</span>' +
            '<span class="roster-time" data-label="Set up">-</span><span class="roster-time" data-label="Last login">-</span>' +
            '</div>';
        }
        return renderRosterRow(it.name, it.detail, it.row, it.type);
      }).join('');
    }

    // Same substring-matching approach and colour cycle as the Network
    // page (course is always saved with the full degree title attached,
    // and this is the same accent language used there — Medicine gold,
    // then green/red/purple for whichever courses follow it) — dupli-
    // cated locally rather than shared since this page's script scope
    // is entirely separate from member-network.html's.
    var DASH_COURSE_ORDER = ['Medicine', 'Pharmacy', 'Psychology', 'Diagnostic Radiography', 'Nursing', 'Midwifery', 'Biomedical Science', 'Occupational Therapy'];
    var DASH_ACCENTS = ['gold', 'green', 'red', 'purple'];
    var DASH_ACCENT_COLORS = {
      gold: { bg: 'rgba(212, 166, 43, 0.22)', fg: 'var(--color-gold-light)' },
      green: { bg: 'rgba(30, 122, 70, 0.22)', fg: '#6fcf97' },
      red: { bg: 'rgba(193, 39, 45, 0.22)', fg: '#ef8b8f' },
      purple: { bg: 'rgba(107, 70, 193, 0.24)', fg: '#b28ff0' }
    };
    function dashCourseSortKey(course) {
      var lower = (course || '').toLowerCase();
      for (var i = 0; i < DASH_COURSE_ORDER.length; i++) {
        if (lower.indexOf(DASH_COURSE_ORDER[i].toLowerCase()) !== -1) return i;
      }
      return 999;
    }

    // members are no longer visually grouped by course (sorted by
    // activity instead — see dashByActivity), but each course still
    // gets a consistent colour so it's recognisable at a glance, same
    // as a course's section colour on the Network page.
    function buildCourseAccentMap(members) {
      var courses = [];
      members.forEach(function (m) {
        var course = (m.course || '').trim() || 'Course not set';
        if (courses.indexOf(course) === -1) courses.push(course);
      });
      courses.sort(function (a, b) {
        var diff = dashCourseSortKey(a) - dashCourseSortKey(b);
        return diff !== 0 ? diff : a.localeCompare(b);
      });
      var map = {};
      courses.forEach(function (course, i) { map[course] = DASH_ACCENTS[i % DASH_ACCENTS.length]; });
      return map;
    }

    // Members and professionals share one flat roster, sorted by who's
    // been active most recently — not grouped by course/year, and not
    // segregated by account type either, so anyone active rises straight
    // to the top regardless of what they study or whether they're a
    // student or a supporting professional. A member's avatar still
    // keeps its course colour (via courseAccent, built once in
    // loadPresidentDashboard so it's identical to whatever
    // renderOnlineNow is using); a professional's stays the fixed
    // Network green from its roster-avatar--professional class.
    function renderPeopleSection(members, professionals, courseAccent) {
      var wrap = document.getElementById('people-sections');
      var total = members.length + professionals.length;
      document.getElementById('people-count-line').textContent = total + (total === 1 ? ' person' : ' people') + ' total, most recently active first';
      if (!total) {
        wrap.innerHTML = '<p style="color: var(--color-text-faint);">No members or professionals yet.</p>';
        return;
      }

      var people = members.map(function (m) { return { row: m, type: 'member' }; })
        .concat(professionals.map(function (p) { return { row: p, type: 'professional' }; }))
        .sort(function (a, b) { return dashByActivity(a.row, b.row); });

      wrap.innerHTML = '<div class="roster-table" id="people-table">' + people.map(function (person) {
        var m = person.row;
        if (person.type === 'member') {
          var courseYear = [m.course, m.year_of_study].filter(Boolean).join(' · ');
          var detail = [courseYear, m.committee_role, (m.mmg_attendee || m.mmg_committee) ? 'MMG' : null].filter(Boolean).join(' · ');
          var course = (m.course || '').trim() || 'Course not set';
          return renderRosterRow(m.full_name, detail, m, 'member', courseAccent[course]);
        }
        var proDetail = [m.title, m.organisation].filter(Boolean).join(' · ');
        return renderRosterRow(m.full_name, proDetail, m, 'professional');
      }).join('') + '</div>';
    }

    var MMG_ACCESS_LABELS = { committee: 'Committee', attendee: 'Attendee', pending: 'Pending review' };
    var MMG_ACCESS_ORDER = ['committee', 'attendee', 'pending'];
    function renderMmgSection(mmgGuests) {
      var wrap = document.getElementById('mmg-sections');
      document.getElementById('mmg-count-line').textContent = mmgGuests.length + (mmgGuests.length === 1 ? ' guest' : ' guests') + ' total';
      if (!mmgGuests.length) {
        wrap.innerHTML = '<p style="color: var(--color-text-faint);">No MMG guest accounts yet.</p>';
        return;
      }

      var byLevel = {};
      mmgGuests.forEach(function (g) {
        var level = g.access_level || 'pending';
        if (!byLevel[level]) byLevel[level] = [];
        byLevel[level].push(g);
      });
      var levels = Object.keys(byLevel).sort(function (a, b) {
        return MMG_ACCESS_ORDER.indexOf(a) - MMG_ACCESS_ORDER.indexOf(b);
      });

      wrap.innerHTML = levels.map(function (level) {
        var levelGuests = byLevel[level].slice().sort(dashByActivity);
        var rowsHtml = levelGuests.map(function (g) {
          return renderRosterRow(g.full_name, g.university, g, 'mmg');
        }).join('');
        return '<div class="dash-course-section"><h2 class="dash-course-title">' + escapeHtml(MMG_ACCESS_LABELS[level] || level) + '</h2><div class="roster-table">' + rowsHtml + '</div></div>';
      }).join('');
    }

    // ---- Manage Accounts — every member, professional and MMG guest in
    // one searchable, filterable list; click any row to edit or delete
    // it. Reuses the exact three lists already fetched for the Activity
    // and MMG cards rather than fetching again. ----
    var manageAccountsData = { member: [], professional: [], mmg: [] };
    var manageCurrentFilter = 'all';
    var manageCurrentSearch = '';
    function renderManageAccountRow(row, type) {
      var status = presidentStatus(row);
      var typeLabel = type === 'member' ? 'Member' : type === 'professional' ? 'Professional' : 'MMG guest';
      var detail;
      if (type === 'member') {
        detail = [row.course, row.year_of_study].filter(Boolean).join(' · ') || 'LACMS member';
      } else if (type === 'professional') {
        detail = [row.title, row.organisation].filter(Boolean).join(' · ') || 'Professional';
      } else {
        detail = row.university || 'MMG guest';
      }
      return '<div class="roster-row" data-manage-edit data-type="' + type + '" data-id="' + escapeHtml(row.id) + '" data-name="' + escapeHtml((row.full_name || '').toLowerCase()) + '" style="cursor:pointer;">' +
        '<div class="roster-main">' +
        '<span class="roster-avatar roster-avatar--' + type + '">' + escapeHtml(presidentInitials(row.full_name)) + '</span>' +
        '<div class="roster-info"><div class="roster-name">' + escapeHtml(row.full_name || 'Unnamed') + '</div>' +
        '<div class="roster-detail">' + escapeHtml(detail) + '</div>' +
        '</div></div>' +
        '<span class="roster-status roster-status--' + status.cls + '">' + escapeHtml(status.label) + '</span>' +
        '<span class="roster-time" data-label="Type">' + typeLabel + '</span>' +
        '<span class="roster-time" data-label="Action">Edit &rarr;</span>' +
        '</div>';
    }
    function renderManageAccountsList(members, professionals, mmgGuests) {
      manageAccountsData = { member: members, professional: professionals, mmg: mmgGuests };
      renderManageAccountsFiltered(manageCurrentFilter, manageCurrentSearch);
    }
    function renderManageAccountsFiltered(filter, search) {
      manageCurrentFilter = filter;
      manageCurrentSearch = search;
      var listEl = document.getElementById('manage-accounts-list');
      var emptyEl = document.getElementById('manage-accounts-empty');
      if (!listEl) return;
      var items = [];
      if (filter === 'all' || filter === 'member') items = items.concat(manageAccountsData.member.map(function (r) { return { row: r, type: 'member' }; }));
      if (filter === 'all' || filter === 'professional') items = items.concat(manageAccountsData.professional.map(function (r) { return { row: r, type: 'professional' }; }));
      if (filter === 'all' || filter === 'mmg') items = items.concat(manageAccountsData.mmg.map(function (r) { return { row: r, type: 'mmg' }; }));
      var q = (search || '').trim().toLowerCase();
      if (q) items = items.filter(function (it) { return (it.row.full_name || '').toLowerCase().indexOf(q) !== -1; });
      items.sort(function (a, b) { return (a.row.full_name || '').localeCompare(b.row.full_name || ''); });
      if (!items.length) {
        if (emptyEl) emptyEl.style.display = 'block';
        listEl.innerHTML = '';
        return;
      }
      if (emptyEl) emptyEl.style.display = 'none';
      listEl.innerHTML = items.map(function (it) { return renderManageAccountRow(it.row, it.type); }).join('');
    }

    // "Online right now" — its own prominent panel above everything
    // else, fed by the same three account lists as renderStats(). Member
    // chips carry the same course colour as their roster row/Network
    // card (courseAccent, built once per load in loadPresidentDashboard).
    function renderOnlineNow(members, professionals, mmgGuests, courseAccent) {
      var list = document.getElementById('online-now-list');
      var emptyEl = document.getElementById('online-now-empty');
      var countEl = document.getElementById('online-now-count');

      var online = []
        .concat(members.filter(presidentIsOnline).map(function (m) {
          var course = (m.course || '').trim() || 'Course not set';
          return { name: m.full_name, type: 'member', accent: courseAccent[course] };
        }))
        .concat(professionals.filter(presidentIsOnline).map(function (p) { return { name: p.full_name, type: 'professional' }; }))
        .concat(mmgGuests.filter(presidentIsOnline).map(function (g) { return { name: g.full_name, type: 'mmg' }; }))
        .sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });

      countEl.textContent = online.length;

      if (!online.length) {
        emptyEl.style.display = 'block';
        list.innerHTML = '';
        return;
      }
      emptyEl.style.display = 'none';
      list.innerHTML = online.map(function (person) {
        var avatarStyle = person.accent && DASH_ACCENT_COLORS[person.accent]
          ? ' style="background:' + DASH_ACCENT_COLORS[person.accent].bg + '; color:' + DASH_ACCENT_COLORS[person.accent].fg + ';"'
          : '';
        return '<div class="online-now-chip" data-name="' + escapeHtml((person.name || '').toLowerCase()) + '">' +
          '<span class="online-now-chip-avatar online-now-chip-avatar--' + person.type + '"' + avatarStyle + '>' + escapeHtml(presidentInitials(person.name)) + '</span>' +
          '<span><span class="online-now-chip-name">' + escapeHtml(person.name) + '</span> ' +
          '<span class="online-now-chip-type">' + (person.type === 'mmg' ? 'MMG' : person.type) + '</span></span>' +
          '</div>';
      }).join('');
    }

    // Search filters every roster row and online chip on the page by
    // name, cascading up to hide any course/year group that's left with
    // nothing visible inside it — the same pattern the Network page
    // uses, applied across all four sections plus the online panel at
    // once rather than per-section.
    var dashSearchInput = document.getElementById('dash-search-input');
    if (dashSearchInput) {
      dashSearchInput.addEventListener('input', function () {
        var query = dashSearchInput.value.trim().toLowerCase();
        var anyVisible = false;

        document.querySelectorAll('#president-content .roster-row, #president-content .online-now-chip').forEach(function (el) {
          var matches = !query || (el.getAttribute('data-name') || '').indexOf(query) !== -1;
          el.classList.toggle('is-hidden-by-search', !matches);
          if (matches) anyVisible = true;
        });

        document.querySelectorAll('#mmg-sections .dash-course-section').forEach(function (section) {
          var hasVisible = !!section.querySelector('.roster-row:not(.is-hidden-by-search)');
          section.classList.toggle('is-hidden-by-search', !hasVisible);
        });
        ['attention-table', 'people-table'].forEach(function (id) {
          var table = document.getElementById(id);
          if (!table) return;
          var hasVisible = !!table.querySelector('.roster-row:not(.is-hidden-by-search)');
          table.classList.toggle('is-hidden-by-search', !hasVisible && !!query);
        });

        var searchEmpty = document.getElementById('dash-search-empty');
        if (searchEmpty) searchEmpty.style.display = query && !anyVisible ? 'block' : 'none';
      });
    }

    // Live "Updated Xs ago" label + manual refresh, so the auto-refresh
    // this page already does every 45s feels visible and trustworthy
    // rather than invisible and easy to distrust.
    var dashLastLoaded = null;
    var dashRefreshBtn = document.getElementById('dash-refresh-btn');
    if (dashRefreshBtn) {
      dashRefreshBtn.addEventListener('click', function () {
        dashRefreshBtn.classList.add('is-spinning');
        loadPresidentDashboard();
        setTimeout(function () { dashRefreshBtn.classList.remove('is-spinning'); }, 600);
      });
    }
    setInterval(function () {
      var label = document.getElementById('dash-updated-label');
      if (!label || !dashLastLoaded) return;
      label.textContent = 'Updated ' + timeAgo(dashLastLoaded);
    }, 1000);

    // ---- Sankofa applications — mentees and mentors share one list,
    // filterable by the tabs above it; each card carries every field
    // from president_get_sankofa_applications() relevant to its type,
    // collapsed until clicked open. ----
    var sankofaAllApplications = [];
    var sankofaCurrentFilter = 'all';
    function appCardField(label, value) {
      if (!value) return '';
      return '<div class="app-card-field"><div class="app-card-field-label">' + escapeHtml(label) + '</div><div class="app-card-field-value">' + escapeHtml(value) + '</div></div>';
    }
    function renderSankofaApplications(list) {
      sankofaAllApplications = list;
      var countEl = document.getElementById('sankofa-count-line');
      var mentees = list.filter(function (a) { return a.applicant_type === 'mentee'; }).length;
      var mentors = list.filter(function (a) { return a.applicant_type === 'mentor'; }).length;
      if (countEl) countEl.textContent = list.length + ' total - ' + mentees + ' mentee' + (mentees === 1 ? '' : 's') + ', ' + mentors + ' mentor' + (mentors === 1 ? '' : 's');
      renderSankofaApplicationsFiltered(sankofaCurrentFilter);
    }
    function renderSankofaApplicationsFiltered(filter) {
      sankofaCurrentFilter = filter;
      var listEl = document.getElementById('sankofa-applications-list');
      var emptyEl = document.getElementById('sankofa-applications-empty');
      if (!listEl) return;
      var filtered = filter === 'all' ? sankofaAllApplications : sankofaAllApplications.filter(function (a) { return a.applicant_type === filter; });
      if (!filtered.length) {
        if (emptyEl) emptyEl.style.display = 'block';
        listEl.innerHTML = '';
        return;
      }
      if (emptyEl) emptyEl.style.display = 'none';
      listEl.innerHTML = filtered.map(renderSankofaAppCard).join('');
    }
    var MENTOR_STATUS_LABELS = { new: 'New', reviewed: 'Reviewed', contacted: 'Contacted' };
    function renderSankofaAppCard(a) {
      var isMentor = a.applicant_type === 'mentor';
      var meta = isMentor
        ? [a.job_title, a.organisation].filter(Boolean).join(' · ')
        : [a.current_stage, a.specialty_interest].filter(Boolean).join(' · ');
      var body = isMentor
        ? appCardField('Job title', a.job_title) +
          appCardField('Organisation', a.organisation) +
          appCardField('LinkedIn', a.linkedin_url) +
          appCardField('Why they want to mentor / what they offer', a.offer_statement) +
          '<div class="app-card-field"><div class="app-card-field-label">Status</div>' +
          '<div class="dash-filter-tabs" style="margin-top:0;">' +
          ['new', 'reviewed', 'contacted'].map(function (s) {
            return '<button type="button" class="dash-filter-tab' + (a.status === s ? ' is-active' : '') + '" data-mentor-status data-id="' + escapeHtml(a.id) + '" data-status="' + s + '">' + MENTOR_STATUS_LABELS[s] + '</button>';
          }).join('') +
          '</div></div>'
        : appCardField('Current stage', a.current_stage) +
          appCardField('Heritage', a.heritage) +
          appCardField('Career aspirations', a.career_aspirations) +
          appCardField('Specialty interest', a.specialty_interest) +
          appCardField('Hobbies & interests', (a.hobbies_interests || []).join(', ')) +
          appCardField('Homebody ↔ always out (1–5)', a.social_preference != null ? String(a.social_preference) : '') +
          appCardField('Fitness (1–5)', a.fitness_preference != null ? String(a.fitness_preference) : '') +
          appCardField('Solo ↔ group studier (1–5)', a.study_style != null ? String(a.study_style) : '') +
          appCardField('Academic ↔ personal support (1–5)', a.support_style != null ? String(a.support_style) : '') +
          appCardField('Communication style', a.communication_style) +
          appCardField('Meeting frequency', a.meeting_frequency) +
          appCardField('Looking for', a.looking_for) +
          appCardField('Statement', a.statement);
      return '<div class="app-card">' +
        '<div class="app-card-head" data-app-card-toggle>' +
        '<div class="app-card-head-main">' +
        '<span class="app-badge app-badge--' + (isMentor ? 'mentor' : 'mentee') + '">' + (isMentor ? 'Mentor' : 'Mentee') + '</span>' +
        '<span class="app-card-name">' + escapeHtml(a.full_name || 'Unnamed') + '</span>' +
        '<span class="app-card-meta">' + escapeHtml(meta) + (meta ? ' · ' : '') + escapeHtml(timeAgo(a.created_at)) + '</span>' +
        '</div>' +
        '<svg class="icon app-card-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18"><polyline points="6 9 12 15 18 9"/></svg>' +
        '</div>' +
        '<div class="app-card-body">' + appCardField('Email', a.email) + body +
        (dashboardRole === 'president' && a.email ? '<div class="app-card-field" data-sk-emails data-id="' + escapeHtml(a.id) + '">' + renderSankofaEmailsInner(a) + '</div>' : '') +
        '<button type="button" class="app-card-delete-btn" data-sankofa-delete data-id="' + escapeHtml(a.id) + '" data-type="' + (isMentor ? 'mentor' : 'mentee') + '">Delete application</button>' +
        '</div>' +
        '</div>';
    }

    // ---- MoTM nominations ----
    var MOTM_REASON_LABELS = {
      welcoming: 'Made me feel welcome', helped_study: 'Helped me with my studies', showed_up: 'Always shows up',
      led: 'Led from the front', listened: 'Listened when I needed it', energy: 'Brought great energy',
      went_extra: 'Went above and beyond', mentor: 'A mentor to others'
    };
    // Words (or a Kind words wall entry) that no one on the committee has looked at yet.
    function motmNeedsReview(n) { return n.share_status === 'pending' && (n.reason_custom || n.wall_ok); }

    function renderMotmNominations(list) {
      var listEl = document.getElementById('motm-nominations-list');
      var emptyEl = document.getElementById('motm-nominations-empty');
      var countEl = document.getElementById('motm-count-line');
      var bulkEl = document.getElementById('motm-bulk');
      if (!listEl) return;
      var thisMonth = new Date().toISOString().slice(0, 7);
      var monthCount = list.filter(function (n) { return n.nomination_month === thisMonth; }).length;
      if (countEl) countEl.textContent = list.length + (list.length === 1 ? ' nomination' : ' nominations') + (list.length ? ' · ' + monthCount + ' this month' : '');
      var review = list.filter(motmNeedsReview);
      if (bulkEl) {
        bulkEl.innerHTML = review.length
          ? '<div class="motm-bulk"><span><strong>' + review.length + '</strong> ' + (review.length === 1 ? 'nomination has' : 'nominations have') + ' words waiting for you to read. Nominees only see the words once you approve them.</span>' +
            '<button type="button" class="btn btn-outline" data-motm-share-all data-ids="' + escapeHtml(review.map(function (n) { return n.id; }).join(',')) + '">Approve all ' + review.length + '</button></div>'
          : '';
      }
      if (!list.length) {
        if (emptyEl) emptyEl.style.display = 'block';
        listEl.innerHTML = '';
        return;
      }
      if (emptyEl) emptyEl.style.display = 'none';
      listEl.innerHTML = list.map(function (n) {
        var hasNew = n.share_status !== undefined;
        var tags = (n.reason_tags || []).map(function (t) { return MOTM_REASON_LABELS[t] || t; });
        var pills = '';
        if (hasNew) {
          pills += n.nominee_matched ? '<span class="motm-pill motm-pill--ok">Nominee told</span>' : '<span class="motm-pill motm-pill--warn">Name not matched to an account</span>';
          if (n.show_name_to_nominee) pills += '<span class="motm-pill">Name shared with nominee</span>';
          if (n.wall_ok) pills += '<span class="motm-pill motm-pill--gold">OK for Kind words wall</span>';
          pills += n.share_status === 'approved' ? '<span class="motm-pill motm-pill--ok">Words approved</span>'
            : n.share_status === 'hidden' ? '<span class="motm-pill motm-pill--warn">Words hidden</span>'
            : (motmNeedsReview(n) ? '<span class="motm-pill motm-pill--gold">Words to review</span>' : '');
        }
        var shareBtns = '';
        if (hasNew && (n.reason_custom || n.wall_ok)) {
          shareBtns = '<div class="motm-share-row">' +
            (n.share_status !== 'approved' ? '<button type="button" class="btn btn-outline" data-motm-share data-id="' + escapeHtml(n.id) + '" data-status="approved">Approve to share</button>' : '') +
            (n.share_status !== 'hidden' ? '<button type="button" class="btn btn-outline" data-motm-share data-id="' + escapeHtml(n.id) + '" data-status="hidden">Hide the words</button>' : '') +
            '</div>';
        }
        return '<div class="app-card">' +
          '<div class="app-card-head" data-app-card-toggle>' +
          '<div class="app-card-head-main">' +
          '<span class="app-card-name">' + escapeHtml(n.nominee_name || 'Unnamed') + '</span>' +
          '<span class="app-card-meta">Nominated by ' + escapeHtml(n.nominator_name || 'someone') + ' · ' + escapeHtml(timeAgo(n.created_at)) + (motmNeedsReview(n) ? ' · words to review' : '') + '</span>' +
          '</div>' +
          '<svg class="icon app-card-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18"><polyline points="6 9 12 15 18 9"/></svg>' +
          '</div>' +
          '<div class="app-card-body">' +
          (tags.length ? appCardField('What stood out', tags.join(' · ')) : '') +
          (n.reason_custom === false ? '' : appCardField('Their words', n.reason)) +
          (pills ? '<div class="motm-pills">' + pills + '</div>' : '') +
          appCardField('Nominator email', n.nominator_email) +
          shareBtns +
          '<button type="button" class="app-card-delete-btn" data-motm-delete data-id="' + escapeHtml(n.id) + '">Delete &amp; let them nominate again</button>' +
          '</div>' +
          '</div>';
      }).join('');
    }

    // The monthly goal: on/off, how many nominations, and what it unlocks.
    function renderMotmGoal() {
      var host = document.getElementById('motm-goal-card');
      if (!host) return;
      supabaseClient.rpc('motm_community_goal').then(function (r) {
        var g = r && r.data;
        if (!g || r.error || g.target === undefined) { host.innerHTML = ''; return; }
        host.innerHTML = '<div class="motm-goal-card">' +
          '<h3>Monthly nominations goal</h3>' +
          '<p>Members see a meter on the Members Hub and the Member of the Semester page: how many nominations so far this month, and what you unlock when it\'s reached. <strong>' + (g.count || 0) + '</strong> so far in ' + escapeHtml(g.month || 'this month') + '.</p>' +
          '<label class="motm-goal-switch"><input type="checkbox" id="motm-goal-enabled"' + (g.enabled ? ' checked' : '') + '> Show the goal to members</label>' +
          '<div class="motm-goal-grid"><div><label for="motm-goal-target">Target</label><input type="number" id="motm-goal-target" min="1" max="1000" value="' + escapeHtml(g.target || 20) + '"></div>' +
          '<div><label for="motm-goal-reward">What it unlocks <span class="guide-optional">(optional)</span></label><input type="text" id="motm-goal-reward" maxlength="160" placeholder="e.g. a free pizza night" value="' + escapeHtml(g.reward || '') + '"></div></div>' +
          '<div class="motm-goal-actions"><button type="button" class="btn btn-primary" id="motm-goal-save">Save goal</button><span class="motm-goal-status" id="motm-goal-status" role="status"></span></div>' +
          '</div>';
        var save = document.getElementById('motm-goal-save');
        var status = document.getElementById('motm-goal-status');
        save.addEventListener('click', function () {
          var target = parseInt(document.getElementById('motm-goal-target').value, 10);
          var on = document.getElementById('motm-goal-enabled').checked;
          if (on && !(target >= 1)) { status.textContent = 'Enter a target of 1 or more.'; return; }
          save.disabled = true;
          status.textContent = 'Saving…';
          supabaseClient.rpc('motm_set_goal', {
            p_enabled: on, p_target: target >= 1 ? target : 20, p_reward: document.getElementById('motm-goal-reward').value.trim()
          }).then(function (res) {
            save.disabled = false;
            status.textContent = res.error ? 'Couldn\'t save: ' + res.error.message : (on ? 'Saved - members can see it now.' : 'Saved - hidden from members.');
          });
        });
      }, function () { host.innerHTML = ''; });
    }

    // ---- Event registrations, grouped by event ----
    function renderEventRegistrations(list) {
      var wrap = document.getElementById('event-registrations-sections');
      var emptyEl = document.getElementById('event-registrations-empty');
      var countEl = document.getElementById('event-regs-count-line');
      if (!wrap) return;
      var nInterest = list.filter(function (r) { return r.is_interest; }).length;
      if (countEl) countEl.textContent = (list.length - nInterest) + ((list.length - nInterest) === 1 ? ' registration' : ' registrations') + (nInterest ? ' and ' + nInterest + ' interest only' : '') + ' total';
      if (!list.length) {
        if (emptyEl) emptyEl.style.display = 'block';
        wrap.innerHTML = '';
        return;
      }
      if (emptyEl) emptyEl.style.display = 'none';
      var byEvent = {};
      list.forEach(function (r) {
        var key = r.event_name || r.event_slug || 'Unknown event';
        if (!byEvent[key]) byEvent[key] = [];
        byEvent[key].push(r);
      });
      var eventNames = Object.keys(byEvent).sort();
      wrap.innerHTML = eventNames.map(function (name) {
        var regs = byEvent[name].slice().sort(function (a, b) { return new Date(b.registered_at) - new Date(a.registered_at); });
        var rows = regs.map(function (r) {
          return '<div class="roster-row" data-name="' + escapeHtml((r.member_name || '').toLowerCase()) + '">' +
            '<div class="roster-main"><span class="roster-avatar">' + escapeHtml(presidentInitials(r.member_name)) + '</span>' +
            '<div class="roster-info"><div class="roster-name">' + escapeHtml(r.member_name || 'Unnamed') + (r.is_interest ? ' <span class="priv-chip">Interest only</span>' : '') + '</div></div></div>' +
            '<span class="roster-time" data-label="Registered">' + escapeHtml(timeAgo(r.registered_at)) + '</span>' +
            '</div>';
        }).join('');
        return '<div class="dash-course-section"><h2 class="dash-course-title">' + escapeHtml(name) + ' (' + regs.filter(function (r) { return !r.is_interest; }).length + (regs.some(function (r) { return r.is_interest; }) ? ' + ' + regs.filter(function (r) { return r.is_interest; }).length + ' interested' : '') + ')</h2><div class="roster-table">' + rows + '</div></div>';
      }).join('');
    }

    // ---- Account requests (migration 047) — replaces the committee
    // creating every login by hand: a public, no-account form
    // (request-account.html) feeds this list, filterable by status,
    // defaulting to Pending since that's the actionable queue. Approving
    // one runs the same signUp()-then-insert mechanism as the Create
    // Account form below, just sourced from the request's own data
    // instead of typed in fresh (see approveAccountRequest). ----
    var accountRequestsAll = [];
    var accountRequestsFilter = 'pending';
    var accountRequestEmailsAll = [];
    function renderAccountRequests(list) {
      accountRequestsAll = list;
      renderAccountRequestsFiltered(accountRequestsFilter);
    }
    function renderAccountRequestsFiltered(filter) {
      accountRequestsFilter = filter;
      var listEl = document.getElementById('account-requests-list');
      var emptyEl = document.getElementById('account-requests-empty');
      var countEl = document.getElementById('account-requests-count-line');
      if (!listEl) return;
      var pendingTotal = accountRequestsAll.filter(function (r) { return r.status === 'pending'; }).length;
      if (countEl) countEl.textContent = accountRequestsAll.length + ' total - ' + pendingTotal + ' pending';
      var filtered = filter === 'all' ? accountRequestsAll : accountRequestsAll.filter(function (r) { return r.status === filter; });
      if (!filtered.length) {
        if (emptyEl) {
          emptyEl.style.display = 'block';
          emptyEl.textContent = filter === 'pending' ? "No pending requests right now - you're all caught up." : 'Nothing here.';
        }
        listEl.innerHTML = '';
        return;
      }
      if (emptyEl) emptyEl.style.display = 'none';
      listEl.innerHTML = renderBulkApprovalBar() + filtered.map(renderAccountRequestCard).join('');
    }

    // Approved requests that have no successful approval email logged -
    // e.g. approved while sending was misconfigured, or before the email
    // log existed. One click sends all of them (see the bulk handler).
    function requestsMissingApprovalEmail() {
      return accountRequestsAll.filter(function (r) {
        return r.status === 'approved' && !accountRequestEmailsAll.some(function (m) {
          return m.request_id === r.id && m.email_type === 'approved' && m.status === 'sent';
        });
      });
    }
    function renderBulkApprovalBar() {
      var missing = requestsMissingApprovalEmail();
      if (!missing.length) return '';
      return '<div class="app-card" style="padding: var(--space-3); display:flex; align-items:center; justify-content:space-between; gap: var(--space-2); flex-wrap:wrap;">' +
        '<span style="font-size:0.88rem;">' + missing.length + (missing.length === 1 ? ' approved account has' : ' approved accounts have') + ' no approval email sent yet.</span>' +
        '<button type="button" class="btn btn-primary request-email-btn" data-request-email-bulk>Send approval email to ' + (missing.length === 1 ? 'them' : 'all ' + missing.length) + '</button>' +
        '</div>';
    }
    var ACCOUNT_REQUEST_STATUS_KEY = { pending: 'pending', approved: 'active', rejected: 'expired' };
    function renderAccountRequestCard(r) {
      var statusLabel = r.status.charAt(0).toUpperCase() + r.status.slice(1);
      var meta = [r.course, r.year_of_study].filter(Boolean).join(' · ') + ' · ' + timeAgo(r.created_at);
      var paidBadge = r.membership_paid
        ? '<span class="member-status-badge member-status-badge--active"><span class="member-status-badge-dot" aria-hidden="true"></span>Membership paid</span>'
        : '<span class="member-status-badge member-status-badge--pending"><span class="member-status-badge-dot" aria-hidden="true"></span>Payment not confirmed</span>';

      var actionsHtml = '';
      if (r.status === 'pending') {
        actionsHtml =
          '<div class="app-card-field">' +
          '<label class="checkbox-option"><input type="checkbox" data-request-paid-toggle data-id="' + escapeHtml(r.id) + '"' + (r.membership_paid ? ' checked' : '') + '> Membership payment confirmed</label>' +
          '</div>' +
          '<div style="display:flex; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-3);">' +
          '<button type="button" class="btn btn-primary" data-request-approve data-id="' + escapeHtml(r.id) + '">Approve &amp; create login</button>' +
          '<button type="button" class="btn btn-outline" data-request-reject data-id="' + escapeHtml(r.id) + '" style="color: #ef8b8f; border-color: #ef8b8f;">Reject</button>' +
          '</div>';
      }

      return '<div class="app-card">' +
        '<div class="app-card-head" data-app-card-toggle>' +
        '<div class="app-card-head-main">' +
        '<span class="member-status-badge member-status-badge--' + ACCOUNT_REQUEST_STATUS_KEY[r.status] + '"><span class="member-status-badge-dot" aria-hidden="true"></span>' + statusLabel + '</span>' +
        '<span class="app-card-name">' + escapeHtml(r.full_name || 'Unnamed') + '</span>' +
        '<span class="app-card-meta">' + escapeHtml(meta) + '</span>' +
        '</div>' +
        '<svg class="icon app-card-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18"><polyline points="6 9 12 15 18 9"/></svg>' +
        '</div>' +
        '<div class="app-card-body">' +
        appCardField('Email', r.email) +
        appCardField('Student number', r.student_number) +
        appCardField('Course', r.course) +
        appCardField('Year of study', r.year_of_study) +
        appCardField('Anything else', r.note) +
        '<div class="app-card-field">' + paidBadge + '</div>' +
        '<div class="app-card-field" data-request-emails data-id="' + escapeHtml(r.id) + '">' + renderRequestEmailsInner(r) + '</div>' +
        actionsHtml +
        (r.status !== 'pending' ? '<button type="button" class="app-card-delete-btn" data-request-delete data-id="' + escapeHtml(r.id) + '">Remove this request</button>' : '') +
        '</div>' +
        '</div>';
    }

    // Sends one of the two automatic emails behind this section - "your
    // account is live" on approval, or a payment reminder - through the
    // send-account-email Supabase Edge Function (see
    // supabase/functions/send-account-email/index.ts), which does the
    // actual sending via Resend. This is the one place on the whole site
    // that sends an email with nobody clicking "send" themselves -
    // everywhere else, "contact this person" is a mailto: link, since
    // there's no other email infrastructure here at all. Fails clearly
    // (rather than silently) if the function hasn't been deployed yet or
    // Resend isn't configured, since that's exactly the kind of thing
    // worth knowing about immediately rather than assuming it worked.
    function sendAccountEmail(type, request, onDone) {
      supabaseClient.functions.invoke('send-account-email', {
        body: { type: type, email: request.email, full_name: request.full_name }
      }).then(function (result) {
        return result.error ? describeEmailError(result.error) : null;
      }).then(function (errorMessage) {
        // Logged (migration 057) whether it worked or not, so the card's
        // Emails section shows what was sent and why a send failed.
        supabaseClient.from('account_request_emails').insert({
          request_id: request.id,
          email_type: type,
          recipient: request.email,
          status: errorMessage ? 'failed' : 'sent',
          error: errorMessage ? String(errorMessage).slice(0, 1000) : null
        }).select().single().then(function (logResult) {
          if (logResult.error) console.error('Logging the email failed:', logResult.error.message);
          else accountRequestEmailsAll.unshift(logResult.data);
          onDone(errorMessage);
        });
      });
    }

    // supabase-js hides the Edge Function's own error text behind a
    // generic "non-2xx status code" message - the real reason (e.g.
    // Resend rejecting the recipient) is in the response body.
    function describeEmailError(error) {
      if (error && error.context && typeof error.context.json === 'function') {
        return error.context.json().then(
          function (body) { return (body && body.error) || error.message || 'Failed to send the email'; },
          function () { return error.message || 'Failed to send the email'; }
        );
      }
      return Promise.resolve((error && error.message) || 'Failed to send the email');
    }


    // ---- Custom emails to requesters ------------------------------------------
    // The president writes their own message to anyone who's requested an
    // account (e.g. "please sign up with your University of Lincoln email"),
    // from a built-in or saved template, with {first_name} / {name} / {email}
    // filled in for that person. It goes out through the same Edge Function as
    // the other two emails (type 'custom', see supabase/functions/
    // send-account-email/index.ts), is logged with its subject and message
    // (migration 077); it tells people to email the committee address rather than reply.
    var BUILT_IN_EMAIL_TEMPLATES = [
      {
        id: 'uni-email', name: 'Sign up with your university email',
        subject: 'Please request your LACMS account with your University of Lincoln email',
        message: 'Hi {first_name},\n\nThanks for requesting a LACMS account! We can only approve members who sign up with their University of Lincoln email address (it ends in lincoln.ac.uk), but your request came from {email}.\n\nCould you please submit a new request using your university email? You can do that here:\nhttps://lincolnacms.uk/request-account.html\n\nOnce it\'s in, we\'ll get you approved as quickly as we can.\n\nThanks,\nThe LACMS Committee'
      },
      {
        id: 'student-number', name: 'Check your student number',
        subject: 'A quick check on your LACMS account request',
        message: 'Hi {first_name},\n\nThanks for requesting a LACMS account. We couldn\'t match the student number on your request to a University of Lincoln student, so we haven\'t been able to approve it yet.\n\nCould you email us at acms@lincolnsu.com with your correct student number (the one on your student card)? As soon as we have it, we\'ll get your account approved.\n\nThanks,\nThe LACMS Committee'
      },
      {
        id: 'course-year', name: 'Confirm your course and year',
        subject: 'Can you confirm your course and year of study?',
        message: 'Hi {first_name},\n\nThanks for requesting a LACMS account! Before we approve it, could you email us at acms@lincolnsu.com and confirm which course you\'re studying and what year you\'re in? That\'s how we place you in the right part of the Network.\n\nThanks,\nThe LACMS Committee'
      },
      {
        id: 'blank', name: 'Blank message', subject: '', message: 'Hi {first_name},\n\n\n\nThanks,\nThe LACMS Committee'
      }
    ];
    var savedEmailTemplates = null; // null = not loaded yet; [] once loaded
    var emailTemplatesAvailable = true; // false if migration 077 hasn't been run

    function fillEmailPlaceholders(text, r) {
      var first = String(r.full_name || '').trim().split(/\s+/)[0] || r.full_name || '';
      return String(text || '')
        .replace(/\{first_name\}/gi, first)
        .replace(/\{name\}/gi, r.full_name || '')
        .replace(/\{email\}/gi, r.email || '')
        .replace(/\{phase\}/gi, r.round_name || 'this phase');
    }
    // Same rules as the Edge Function's textToHtml, so the preview matches what's sent.
    function emailPreviewHtml(text) {
      return String(text || '').replace(/\r\n/g, '\n').split(/\n{2,}/).filter(function (para) { return para.trim(); }).map(function (para) {
        var html = escapeHtml(para.trim()).replace(/https?:\/\/[^\s<]+/g, function (m) {
          var trail = (/[.,;:!?)\]]+$/.exec(m) || [''])[0];
          var url = trail ? m.slice(0, m.length - trail.length) : m;
          return '<a href="' + url + '" target="_blank" rel="noopener">' + url + '</a>' + trail;
        });
        return '<p>' + html.replace(/\n/g, '<br>') + '</p>';
      }).join('');
    }

    function loadSavedEmailTemplates() {
      if (savedEmailTemplates !== null) return Promise.resolve();
      return supabaseClient.from('account_email_templates').select('*').order('name').then(function (res) {
        if (res.error) { emailTemplatesAvailable = false; savedEmailTemplates = []; console.warn('Saved email templates unavailable (has migration 077 been run?):', res.error.message); return; }
        savedEmailTemplates = res.data || [];
      }, function () { emailTemplatesAvailable = false; savedEmailTemplates = []; });
    }

    function openEmailComposer(r, ctx) {
      ctx = ctx || {};
      var TPLS = ctx.templates || BUILT_IN_EMAIL_TEMPLATES;
      var previouslyFocused = document.activeElement;
      var backdrop = document.createElement('div');
      backdrop.className = 'guide-backdrop';
      var dialog = document.createElement('div');
      dialog.className = 'guide-dialog email-composer';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'ce-title');
      dialog.innerHTML =
        '<button type="button" class="guide-close" data-ce-close aria-label="Close">&times;</button>' +
        '<span class="guide-eyebrow">' + escapeHtml(ctx.eyebrow || 'Account request') + '</span>' +
        '<h2 class="guide-title" id="ce-title">Email ' + escapeHtml(r.full_name) + '</h2>' +
        '<p class="guide-text">To <strong>' + escapeHtml(r.email) + '</strong>. The email tells them to write to acms@lincolnsu.com, not to reply.</p>' +
        '<form class="guide-form" id="ce-form" novalidate>' +
        '<div class="field"><label for="ce-template">Start from</label><select id="ce-template"></select></div>' +
        '<div class="field"><label for="ce-subject">Subject</label><input type="text" id="ce-subject" maxlength="150" autocomplete="off" data-autofocus></div>' +
        '<div class="field"><label for="ce-message">Message</label><textarea id="ce-message" rows="9" maxlength="5000"></textarea>' +
        '<div class="ce-tools"><span class="ce-insert">Insert: ' +
        '<button type="button" data-ce-insert="{first_name}">first name</button>' +
        '<button type="button" data-ce-insert="{name}">full name</button>' +
        '<button type="button" data-ce-insert="{email}">their email</button>' +
        (ctx.phase ? '<button type="button" data-ce-insert="{phase}">phase</button>' : '') + '</span>' +
        '<span class="guide-count" id="ce-count">0 / 5000</span></div></div>' +
        '<details class="ce-preview" open><summary>Preview for ' + escapeHtml(r.full_name.split(/\s+/)[0] || r.full_name) + '</summary>' +
        '<div class="ce-preview-box"><strong id="ce-preview-subject"></strong><div id="ce-preview-body"></div></div></details>' +
        '<div class="ce-save" id="ce-save-row" hidden><input type="text" id="ce-save-name" maxlength="80" placeholder="Template name, e.g. Use your uni email" aria-label="Template name"><button type="button" class="btn btn-outline" data-ce-save-confirm>Save</button></div>' +
        '<p class="guide-error" id="ce-error" role="alert" hidden></p>' +
        '<div class="guide-actions"><button type="submit" class="btn btn-primary" id="ce-send">Send email</button>' +
        '<button type="button" class="btn btn-outline" data-ce-save>Save as template…</button>' +
        '<button type="button" class="btn btn-outline ce-delete" data-ce-delete hidden>Delete template</button>' +
        '<button type="button" class="btn btn-outline" data-ce-close>Cancel</button></div>' +
        '</form>';
      backdrop.appendChild(dialog);
      document.body.appendChild(backdrop);
      document.body.classList.add('guide-open');
      requestAnimationFrame(function () { backdrop.classList.add('is-in'); dialog.querySelector('#ce-subject').focus(); });

      var form = dialog.querySelector('#ce-form');
      var tplSel = dialog.querySelector('#ce-template');
      var subjectEl = dialog.querySelector('#ce-subject');
      var messageEl = dialog.querySelector('#ce-message');
      var errorEl = dialog.querySelector('#ce-error');
      var sendBtn = dialog.querySelector('#ce-send');
      var saveRow = dialog.querySelector('#ce-save-row');
      var deleteBtn = dialog.querySelector('[data-ce-delete]');
      var currentSaved = null;

      function showError(m) { errorEl.textContent = m; errorEl.hidden = !m; }
      function close() {
        document.removeEventListener('keydown', onKey, true);
        backdrop.classList.remove('is-in');
        document.body.classList.remove('guide-open');
        setTimeout(function () { backdrop.remove(); }, 200);
        if (previouslyFocused && previouslyFocused.focus) previouslyFocused.focus();
      }
      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
        if (e.key !== 'Tab') return;
        var f = dialog.querySelectorAll('button:not([disabled]):not([hidden]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary');
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
      document.addEventListener('keydown', onKey, true);

      function updatePreview() {
        dialog.querySelector('#ce-preview-subject').textContent = fillEmailPlaceholders(subjectEl.value, r) || '(no subject yet)';
        dialog.querySelector('#ce-preview-body').innerHTML = messageEl.value.trim() ? emailPreviewHtml(fillEmailPlaceholders(messageEl.value, r)) : '<p class="ce-empty">Your message appears here.</p>';
        dialog.querySelector('#ce-count').textContent = messageEl.value.length + ' / 5000';
      }
      function fillTemplates() {
        var html = '<option value="">Start from scratch</option><optgroup label="Built in">' +
          TPLS.map(function (t) { return '<option value="b:' + t.id + '">' + escapeHtml(t.name) + '</option>'; }).join('') + '</optgroup>';
        if (savedEmailTemplates && savedEmailTemplates.length) {
          html += '<optgroup label="Your saved templates">' + savedEmailTemplates.map(function (t) { return '<option value="s:' + escapeHtml(t.id) + '">' + escapeHtml(t.name) + '</option>'; }).join('') + '</optgroup>';
        }
        var keep = tplSel.value;
        tplSel.innerHTML = html;
        if (keep) tplSel.value = keep;
        if (tplSel.value !== keep) tplSel.value = '';
      }
      function applyTemplate() {
        var v = tplSel.value;
        currentSaved = null;
        var t = null;
        if (v.indexOf('b:') === 0) t = TPLS.filter(function (x) { return x.id === v.slice(2); })[0];
        else if (v.indexOf('s:') === 0) { t = (savedEmailTemplates || []).filter(function (x) { return x.id === v.slice(2); })[0]; currentSaved = t || null; }
        if (t) { subjectEl.value = t.subject; messageEl.value = t.message; }
        deleteBtn.hidden = !currentSaved;
        updatePreview();
      }
      fillTemplates();
      loadSavedEmailTemplates().then(function () { fillTemplates(); });
      applyTemplate();
      tplSel.addEventListener('change', function () { applyTemplate(); showError(''); });
      subjectEl.addEventListener('input', updatePreview);
      messageEl.addEventListener('input', updatePreview);

      dialog.addEventListener('click', function (e) {
        if (e.target.closest('[data-ce-close]')) { close(); return; }
        var ins = e.target.closest('[data-ce-insert]');
        if (ins) {
          var token = ins.getAttribute('data-ce-insert');
          var start = messageEl.selectionStart, end = messageEl.selectionEnd;
          messageEl.value = messageEl.value.slice(0, start) + token + messageEl.value.slice(end);
          messageEl.focus();
          messageEl.setSelectionRange(start + token.length, start + token.length);
          updatePreview();
          return;
        }
        if (e.target.closest('[data-ce-save]')) {
          if (!emailTemplatesAvailable) { showError('Saving templates needs migration 077 to be run in Supabase first (see README-members-setup.md, section 129).'); return; }
          saveRow.hidden = false;
          var nameEl = dialog.querySelector('#ce-save-name');
          if (!nameEl.value) nameEl.value = currentSaved ? currentSaved.name : '';
          nameEl.focus();
          return;
        }
        if (e.target.closest('[data-ce-save-confirm]')) { saveTemplate(); return; }
        if (e.target.closest('[data-ce-delete]')) {
          if (!currentSaved || !window.confirm('Delete the template "' + currentSaved.name + '"?')) return;
          var delId = currentSaved.id;
          supabaseClient.from('account_email_templates').delete().eq('id', delId).then(function (res) {
            if (res.error) { showError("Couldn't delete it: " + res.error.message); return; }
            savedEmailTemplates = savedEmailTemplates.filter(function (t) { return t.id !== delId; });
            tplSel.value = '';
            fillTemplates();
            applyTemplate();
          });
        }
      });

      function saveTemplate() {
        var name = dialog.querySelector('#ce-save-name').value.trim();
        var subject = subjectEl.value.trim();
        var message = messageEl.value.trim();
        if (!name) { showError('Give the template a name.'); return; }
        if (!subject || !message) { showError('Write a subject and message first, then save it.'); return; }
        var existing = (savedEmailTemplates || []).filter(function (t) { return t.name.toLowerCase() === name.toLowerCase(); })[0];
        var q = existing
          ? supabaseClient.from('account_email_templates').update({ name: name, subject: subject, message: message, updated_at: new Date().toISOString() }).eq('id', existing.id).select().single()
          : supabaseClient.from('account_email_templates').insert({ name: name, subject: subject, message: message }).select().single();
        q.then(function (res) {
          if (res.error) { showError("Couldn't save the template: " + res.error.message); return; }
          showError('');
          savedEmailTemplates = (savedEmailTemplates || []).filter(function (t) { return t.id !== res.data.id; }).concat([res.data]).sort(function (a, b) { return a.name.localeCompare(b.name); });
          saveRow.hidden = true;
          tplSel.value = 's:' + res.data.id;
          fillTemplates();
          tplSel.value = 's:' + res.data.id;
          applyTemplate();
        });
      }

      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var subject = subjectEl.value.trim();
        var message = messageEl.value.trim();
        if (!subject) { showError('Add a subject.'); subjectEl.focus(); return; }
        if (!message) { showError('Write a message first.'); messageEl.focus(); return; }
        showError('');
        sendBtn.disabled = true;
        sendBtn.textContent = 'Sending…';
        deliverCustomEmail(r, subject, message, ctx).then(function (errorMessage) {
          if (errorMessage) {
            sendBtn.disabled = false;
            sendBtn.textContent = 'Send email';
            showError(/Invalid request|known type/i.test(errorMessage)
              ? "The email function needs updating before it can send custom emails - redeploy supabase/functions/send-account-email/index.ts (README-members-setup.md, section 129)."
              : "Couldn't send it: " + errorMessage);
            return;
          }
          dialog.innerHTML = '<div class="guide-done"><span class="guide-done-tick">&#10003;</span><h2 class="guide-title">Email sent</h2>' +
            '<p class="guide-text">Sent to ' + escapeHtml(r.email) + '. It\'s logged under this ' + (ctx.noun || 'request') + '\'s Emails.</p>' +
            '<div class="guide-actions guide-actions--stack"><button type="button" class="btn btn-primary btn-block" data-ce-close>Done</button></div></div>';
          var done = dialog.querySelector('[data-ce-close]'); if (done) done.focus();
        });
      });
    }


    // Sends a custom email (through the same Edge Function as the account
    // emails) and logs it. {phase} is filled in here; {first_name}, {name} and
    // {email} are filled in by the function. Resolves to an error message, or
    // null if it went. Used by the composer and the one-click Sankofa confirmation.
    function deliverCustomEmail(r, subject, message, ctx) {
      ctx = ctx || {};
      var phase = function (t) { return String(t).replace(/\{phase\}/gi, r.round_name || 'this phase'); };
      var outSubject = phase(subject);
      var outMessage = phase(message);
      return supabaseClient.functions.invoke('send-account-email', {
        body: { type: 'custom', email: r.email, full_name: r.full_name, subject: outSubject, message: outMessage }
      }).then(function (result) {
        return result.error ? describeEmailError(result.error) : null;
      }).then(function (errorMessage) {
        var row = {
          recipient: r.email, email_type: 'custom',
          status: errorMessage ? 'failed' : 'sent',
          error: errorMessage ? String(errorMessage).slice(0, 1000) : null,
          subject: fillEmailPlaceholders(outSubject, r).slice(0, 150), message: outMessage.slice(0, 5000)
        };
        var logging = ctx.log ? ctx.log(row) : supabaseClient.from('account_request_emails').insert(Object.assign({ request_id: r.id }, row)).select().single().then(function (lr) {
          if (lr.error) console.error('Logging the email failed (has migration 077 been run?):', lr.error.message);
          else accountRequestEmailsAll.unshift(lr.data);
          refreshRequestEmails(r.id);
        });
        if (logging && logging.then) logging.then(null, function () { /* the email already went */ });
        return errorMessage;
      });
    }

    // ---- Emails from the Sankofa applications list (president only) -----------
    // Same idea as the account-request emails: a one-click "send / resend the
    // confirmation" for people who applied before the automatic confirmation
    // existed, plus a composer with templates for anything else about their
    // application (matched, still reviewing, need more info, not this phase...).
    var SANKOFA_MENTEE_TEMPLATES = [
      {
        id: 'received', name: 'Application received (confirmation)',
        subject: "We've received your Sankofa application",
        message: 'Hi {first_name},\n\nThanks for applying for a Sankofa Circle ({phase}) - we\'ve got your application.\n\nWhat happens next:\n1. The committee reviews every application.\n2. We pair Circles around what you have in common, ahead of the coming cycle.\n3. We\'ll email you as soon as there\'s an update.\n\nThere\'s nothing more you need to do. If you\'d like to add anything to your application, just email us at acms@lincolnsu.com.\n\nThanks,\nThe LACMS Committee'
      },
      {
        id: 'reviewing', name: 'Still reviewing - update',
        subject: 'An update on your Sankofa application',
        message: 'Hi {first_name},\n\nA quick update on your Sankofa application ({phase}): we\'re still going through applications and putting Circles together. You don\'t need to do anything - we\'ll email you as soon as we have news.\n\nThanks for your patience,\nThe LACMS Committee'
      },
      {
        id: 'matched', name: "You've been matched into a Circle",
        subject: "You've been matched into a Sankofa Circle",
        message: 'Hi {first_name},\n\nGreat news - you\'ve been matched into a Sankofa Circle!\n\n[Add the details here: who\'s in your Circle, when and where you\'ll first meet, and how to get in touch.]\n\nWe\'re really looking forward to seeing what you get out of it. If anything doesn\'t work for you, just email us at acms@lincolnsu.com.\n\nThanks,\nThe LACMS Committee'
      },
      {
        id: 'more-info', name: 'We need a bit more information',
        subject: 'A quick question about your Sankofa application',
        message: 'Hi {first_name},\n\nThanks for applying to Sankofa. Before we can place you in a Circle, could you email us at acms@lincolnsu.com and tell us:\n\n[Add what you need - e.g. your year of study, your availability or your specialty interests.]\n\nThanks,\nThe LACMS Committee'
      },
      {
        id: 'not-this-phase', name: 'Not placed this phase',
        subject: 'Your Sankofa application',
        message: 'Hi {first_name},\n\nThank you for applying to Sankofa ({phase}). We had far more applicants than places this time, and we weren\'t able to place you in a Circle in this phase.\n\nWe really appreciate your interest, and we\'ll let you know when applications open again - we\'d love to hear from you then.\n\nThanks,\nThe LACMS Committee'
      },
      { id: 'blank', name: 'Blank message', subject: '', message: 'Hi {first_name},\n\n\n\nThanks,\nThe LACMS Committee' }
    ];
    var SANKOFA_MENTOR_TEMPLATES = [
      {
        id: 'mentor-received', name: 'Thanks for offering to mentor',
        subject: 'Thank you for offering to mentor with LACMS Sankofa',
        message: 'Hi {first_name},\n\nThank you for applying to mentor with Sankofa - it means a great deal that you\'d give your time to students who are following in your footsteps.\n\nWe\'ve got your application and a member of the committee will be in touch soon about next steps. If there\'s anything you\'d like to add in the meantime, just email us at acms@lincolnsu.com.\n\nWith thanks,\nThe LACMS Committee'
      },
      {
        id: 'mentor-next', name: 'Next steps - arrange a chat',
        subject: 'Next steps for mentoring with Sankofa',
        message: 'Hi {first_name},\n\nThank you again for offering to mentor with Sankofa. We\'d love to arrange a short chat to talk through how it works and find the right Circle for you.\n\nCould you email us at acms@lincolnsu.com with a few times that suit you over the next couple of weeks?\n\nThanks,\nThe LACMS Committee'
      },
      { id: 'blank', name: 'Blank message', subject: '', message: 'Hi {first_name},\n\n\n\nThanks,\nThe LACMS Committee' }
    ];
    var sankofaEmailsAll = [];       // rows of sankofa_application_emails (migration 083), newest first
    var sankofaAutoSent = {};        // application id -> the automatic confirmations (member_email_log, 082) for it, newest first

    function sankofaEmailTarget(a) {
      return Object.assign({}, a, { round_name: a.round_name || (a.applicant_type === 'mentee' ? (window.__sankofaRoundNameFor ? window.__sankofaRoundNameFor(a.id) : '') : '') });
    }
    function sankofaLog(a) {
      return function (row) {
        return supabaseClient.from('sankofa_application_emails').insert({
          application_id: a.id, applicant_type: a.applicant_type, recipient: row.recipient,
          status: row.status, error: row.error, subject: row.subject, message: row.message
        }).select().single().then(function (lr) {
          if (lr.error) console.error('Logging the Sankofa email failed (has migration 083 been run?):', lr.error.message);
          else sankofaEmailsAll.unshift(lr.data);
          refreshSankofaEmails(a.id);
        });
      };
    }
    var SANKOFA_AUTO_SUBJECT = "We've received your Sankofa application";
    function renderSankofaEmailsInner(a) {
      // One feed: the automatic confirmation sent the moment they applied, plus
      // everything sent from here, newest first.
      var feed = sankofaEmailsAll.filter(function (m) { return m.application_id === a.id; }).map(function (m) {
        return { at: m.created_at, status: m.status, subject: m.subject, error: m.error, auto: false };
      });
      (sankofaAutoSent[a.id] || []).forEach(function (m) {
        feed.push({ at: m.created_at, status: m.status, subject: SANKOFA_AUTO_SUBJECT, error: m.error, auto: true });
      });
      feed.sort(function (x, y) { return new Date(y.at) - new Date(x.at); });
      var sentAny = feed.some(function (m) { return m.status === 'sent'; });
      var autoRows = feed.filter(function (m) { return m.auto; });
      var confirmStatus;
      if (autoRows.length && autoRows[0].status === 'sent') confirmStatus = '<span class="request-email-status is-sent">Automatic confirmation sent ' + escapeHtml(timeAgo(autoRows[0].at)) + '</span>';
      else if (autoRows.length && autoRows[0].status === 'failed') confirmStatus = '<span class="request-email-status is-failed">Automatic confirmation failed - send it from here</span>';
      else if (feed.length && feed[0].status === 'sent') confirmStatus = '<span class="request-email-status is-sent">Last email ' + escapeHtml(timeAgo(feed[0].at)) + '</span>';
      else confirmStatus = '<span class="request-email-status">No confirmation sent yet</span>';
      var rows = '<div class="request-email-row"><div class="request-email-info"><strong>Confirmation</strong>' + confirmStatus + '</div>' +
        '<button type="button" class="btn btn-outline request-email-btn" data-sk-email-confirm data-id="' + escapeHtml(a.id) + '">' + (sentAny ? 'Resend confirmation' : 'Send confirmation') + '</button></div>' +
        '<div class="request-email-row"><div class="request-email-info"><strong>Write an email</strong><span class="request-email-status">Templates or your own words</span></div>' +
        '<button type="button" class="btn btn-outline request-email-btn" data-sk-email-compose data-id="' + escapeHtml(a.id) + '">Write email…</button></div>';
      var hist = feed.length
        ? '<div class="request-email-history">' + feed.slice(0, 8).map(function (m) {
            return '<div>' + (m.status === 'sent' ? 'Sent' : (m.status === 'failed' ? 'Failed' : 'Sending')) + ' - ' +
              escapeHtml(new Date(m.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) +
              (m.auto ? ' <span class="request-email-auto">automatic</span>' : '') +
              (m.subject ? ' - &ldquo;' + escapeHtml(m.subject) + '&rdquo;' : '') +
              (m.status === 'failed' && m.error ? ' - ' + escapeHtml(m.error) : '') + '</div>';
          }).join('') + '</div>'
        : '';
      return '<div class="app-card-field-label">Emails to ' + escapeHtml((a.full_name || 'them').split(/\s+/)[0]) + '</div>' + rows + hist;
    }
    function refreshSankofaEmails(appId) {
      var a = sankofaAllApplications.filter(function (x) { return x.id === appId; })[0];
      if (!a) return;
      document.querySelectorAll('[data-sk-emails][data-id="' + appId + '"]').forEach(function (el) { el.innerHTML = renderSankofaEmailsInner(a); });
    }
    function openSankofaComposer(a) {
      var target = sankofaEmailTarget(a);
      openEmailComposer(target, {
        templates: a.applicant_type === 'mentor' ? SANKOFA_MENTOR_TEMPLATES : SANKOFA_MENTEE_TEMPLATES,
        eyebrow: a.applicant_type === 'mentor' ? 'Sankofa mentor application' : 'Sankofa application',
        phase: a.applicant_type === 'mentee', noun: 'application', log: sankofaLog(a)
      });
    }
    function sendSankofaConfirmation(a, btn) {
      if (!a.email) { window.alert('There\'s no email address on this application.'); return; }
      var tpl = (a.applicant_type === 'mentor' ? SANKOFA_MENTOR_TEMPLATES : SANKOFA_MENTEE_TEMPLATES)[0];
      var already = (sankofaAutoSent[a.id] || []).some(function (m) { return m.status === 'sent'; }) || sankofaEmailsAll.some(function (m) { return m.application_id === a.id && m.status === 'sent'; });
      var msg = already
        ? 'They\'ve already been sent a confirmation. Send it again to ' + a.email + '?'
        : 'Send the confirmation email to ' + a.full_name + ' (' + a.email + ')?';
      if (!window.confirm(msg)) return;
      btn.disabled = true;
      var oldText = btn.textContent;
      btn.textContent = 'Sending…';
      deliverCustomEmail(sankofaEmailTarget(a), tpl.subject, tpl.message, { log: sankofaLog(a) }).then(function (err) {
        btn.disabled = false;
        btn.textContent = oldText;
        if (err) window.alert(/Invalid request|known type/i.test(err) ? 'The email function needs updating - see README-members-setup.md, section 129.' : "Couldn't send it: " + err);
        else refreshSankofaEmails(a.id);
      });
    }

    var REQUEST_EMAIL_CATEGORIES = [
      { type: 'approved', label: 'Approval email', eligibleStatus: 'approved', sendLabel: 'Send', resendLabel: 'Resend' },
      { type: 'payment_reminder', label: 'Payment reminder', eligibleStatus: 'pending', sendLabel: 'Send reminder', resendLabel: 'Resend reminder' }
    ];
    function renderRequestEmailsInner(r) {
      var rows = REQUEST_EMAIL_CATEGORIES.map(function (cat) {
        var history = accountRequestEmailsAll.filter(function (m) { return m.request_id === r.id && m.email_type === cat.type; });
        var canSend = r.status === cat.eligibleStatus;
        if (!history.length && !canSend) return '';
        var latest = history[0];
        var statusHtml;
        if (!latest) {
          statusHtml = '<span class="request-email-status">Not sent yet</span>';
        } else if (latest.status === 'sent') {
          statusHtml = '<span class="request-email-status is-sent">Sent ' + escapeHtml(timeAgo(latest.created_at)) + '</span>';
        } else {
          statusHtml = '<span class="request-email-status is-failed">Failed ' + escapeHtml(timeAgo(latest.created_at)) + '</span>';
        }
        var historyHtml = history.length > 1 || (latest && latest.status === 'failed')
          ? '<div class="request-email-history">' + history.slice(0, 5).map(function (m) {
              return '<div>' + (m.status === 'sent' ? 'Sent' : 'Failed') + ' - ' +
                escapeHtml(new Date(m.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) +
                (m.status === 'failed' && m.error ? ' - ' + escapeHtml(m.error) : '') + '</div>';
            }).join('') + '</div>'
          : '';
        var btnHtml = canSend
          ? '<button type="button" class="btn btn-outline request-email-btn" data-request-email-send data-type="' + cat.type + '" data-id="' + escapeHtml(r.id) + '">' + (history.length ? cat.resendLabel : cat.sendLabel) + '</button>'
          : '';
        return '<div class="request-email-row"><div class="request-email-info"><strong>' + cat.label + '</strong>' + statusHtml + '</div>' + btnHtml + '</div>' + historyHtml;
      }).join('');
      // Custom emails: always available, whatever the request's status.
      var customHistory = accountRequestEmailsAll.filter(function (m) { return m.request_id === r.id && m.email_type === 'custom'; });
      var customLatest = customHistory[0];
      var customStatus = !customLatest
        ? '<span class="request-email-status">Write your own message</span>'
        : (customLatest.status === 'sent'
          ? '<span class="request-email-status is-sent">Last sent ' + escapeHtml(timeAgo(customLatest.created_at)) + '</span>'
          : '<span class="request-email-status is-failed">Last failed ' + escapeHtml(timeAgo(customLatest.created_at)) + '</span>');
      var customHistoryHtml = customHistory.length
        ? '<div class="request-email-history">' + customHistory.slice(0, 5).map(function (m) {
            return '<div>' + (m.status === 'sent' ? 'Sent' : 'Failed') + ' - ' +
              escapeHtml(new Date(m.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) +
              (m.subject ? ' - &ldquo;' + escapeHtml(m.subject) + '&rdquo;' : '') +
              (m.status === 'failed' && m.error ? ' - ' + escapeHtml(m.error) : '') + '</div>';
          }).join('') + '</div>'
        : '';
      rows += '<div class="request-email-row"><div class="request-email-info"><strong>Custom email</strong>' + customStatus + '</div>' +
        '<button type="button" class="btn btn-outline request-email-btn" data-request-email-compose data-id="' + escapeHtml(r.id) + '">Write email…</button></div>' + customHistoryHtml;
      return '<div class="app-card-field-label">Emails</div>' + rows;
    }
    function refreshRequestEmails(requestId) {
      var r = accountRequestsAll.filter(function (x) { return x.id === requestId; })[0];
      if (!r) return;
      document.querySelectorAll('[data-request-emails][data-id="' + requestId + '"]').forEach(function (el) {
        el.innerHTML = renderRequestEmailsInner(r);
      });
    }

    // The requester already chose and confirmed their own password back
    // on request-account.html, so their login already fully exists
    // (r.auth_user_id) - approving just has to attach a real members row
    // to that same account. No signUp() here at all, and so no password-
    // setup email either (the old flow needed one because the dashboard
    // had just invented a random password nobody could ever use).
    function approveAccountRequest(r, onDone) {
      if (!r.auth_user_id) {
        onDone("This request has no account attached to it (it predates the switch to setting a password at request time) - create their login from Create Account instead, then delete this request.");
        return;
      }

      insertWithFkRetry(function () {
        return supabaseClient.from('members').insert({
          id: r.auth_user_id,
          full_name: r.full_name,
          course: r.course,
          year_of_study: r.year_of_study,
          student_number: r.student_number,
          member_type: 'member',
          membership_status: 'active'
        });
      }).then(function (insertResult) {
        if (insertResult.error) {
          onDone("Their login already exists, but saving their profile failed (" + insertResult.error.message + "). Finish it from Table Editor using this account id: " + r.auth_user_id);
          return;
        }

        supabaseClient.rpc('president_mark_account_request_approved', { target_id: r.id, new_member_id: r.auth_user_id }).then(function () {
          // The account is already fully live by this point regardless of
          // whether this send succeeds, so a failed email isn't an approval
          // failure - it's reported back separately (second argument) and
          // can be resent from the request's Emails section.
          sendAccountEmail('approved', r, function (emailError) {
            if (emailError) console.error('Welcome email failed to send:', emailError);
            onDone(null, emailError);
          });
        });
      });
    }


    // ---- Professional account requests (migration 096) ----
    // Same idea as the student requests above: the professional chose their own password when they
    // asked, so approving just adds their professional profile to that login. Shown in the same
    // "Account requests" section, under the Professionals tab.
    var proRequestsAll = [];
    var proRequestEmailsAll = [];      // rows of professional_request_emails (migration 097), newest first
    var requestsKind = 'member';
    var PRO_CATEGORY_NAMES = { senior_doctor: 'Senior doctor', alumni_doctor: 'Doctor / alumni doctor', pharmacist: 'Pharmacist', other: 'Other healthcare professional' };
    var PRO_CONNECTION_NAMES = { lincoln_graduate: 'University of Lincoln graduate', other_university: 'Studied elsewhere', invited: 'Invited to join a LACMS programme', none: 'No connection yet' };
    var PRO_HELP_NAMES = { sankofa_mentor: 'Mentor through Sankofa Circles', speak_at_events: 'Speak or run a session at an event', careers_advice: 'Careers, applications and interview advice', work_experience: 'Work experience, shadowing or placements', partnership: 'Sponsorship or partnership' };
    function proRequestsPending() { return proRequestsAll.filter(function (r) { return r.status === 'pending'; }).length; }
    function memberRequestsPending() { return accountRequestsAll.filter(function (r) { return r.status === 'pending'; }).length; }
    function updateRequestCounts() {
      var m = memberRequestsPending(), p = proRequestsPending();
      var mc = document.getElementById('req-count-member'), pc = document.getElementById('req-count-pro');
      if (mc) mc.textContent = m ? '(' + m + ')' : '';
      if (pc) pc.textContent = p ? '(' + p + ')' : '';
      setDashCount('requests', (m + p) + ' pending');
    }
    function loadProfessionalRequests() {
      return Promise.all([
        supabaseClient.rpc('president_get_professional_requests'),
        supabaseClient.from('professional_request_emails').select('*').order('created_at', { ascending: false })
      ]).then(function (res) {
        if (res[0].error) {
          console.warn('Professional requests failed to load (has migration 096 been run?):', res[0].error.message);
          proRequestsAll = [];
        } else {
          proRequestsAll = res[0].data || [];
        }
        if (res[1].error) { console.warn('Professional request email log failed to load (has migration 097 been run?):', res[1].error.message); proRequestEmailsAll = []; }
        else proRequestEmailsAll = res[1].data || [];
        renderProfessionalRequests();
        updateRequestCounts();
      });
    }
    function setRequestsKind(kind) {
      requestsKind = kind === 'professional' ? 'professional' : 'member';
      var tabs = document.querySelectorAll('[data-requests-kind]');
      Array.prototype.forEach.call(tabs, function (b) { b.classList.toggle('is-active', b.getAttribute('data-requests-kind') === requestsKind); });
      var memberWrap = document.getElementById('requests-member-wrap'), proWrap = document.getElementById('requests-pro-wrap');
      if (memberWrap) memberWrap.style.display = requestsKind === 'member' ? '' : 'none';
      if (proWrap) proWrap.style.display = requestsKind === 'professional' ? '' : 'none';
      renderProfessionalRequests();
    }
    function renderProfessionalRequests() {
      var listEl = document.getElementById('professional-requests-list');
      var emptyEl = document.getElementById('professional-requests-empty');
      var countEl = document.getElementById('professional-requests-count-line');
      if (!listEl) return;
      var filter = accountRequestsFilter;
      if (countEl) countEl.textContent = proRequestsAll.length + ' total - ' + proRequestsPending() + ' pending';
      var filtered = filter === 'all' ? proRequestsAll : proRequestsAll.filter(function (r) { return r.status === filter; });
      if (!filtered.length) {
        if (emptyEl) {
          emptyEl.style.display = 'block';
          emptyEl.textContent = filter === 'pending' ? 'No professional requests waiting.' : 'Nothing here.';
        }
        listEl.innerHTML = '';
        return;
      }
      if (emptyEl) emptyEl.style.display = 'none';
      listEl.innerHTML = '<div id="pro-requests-bulk">' + renderProBulkBar() + '</div>' + filtered.map(renderProfessionalRequestCard).join('');
    }
    function renderProfessionalRequestCard(r) {
      var statusLabel = r.status.charAt(0).toUpperCase() + r.status.slice(1);
      var meta = [PRO_CATEGORY_NAMES[r.category] || 'Professional', r.job_title].filter(Boolean).join(' · ') + ' · ' + timeAgo(r.created_at);
      var invitedTag = r.lincoln_connection === 'invited' ? '<span class="member-status-badge member-status-badge--active"><span class="member-status-badge-dot" aria-hidden="true"></span>Invited</span>' : '';
      var connection = (PRO_CONNECTION_NAMES[r.lincoln_connection] || r.lincoln_connection) + (r.graduation_year ? ' (' + r.graduation_year + ')' : '');
      var ways = (r.ways_to_help || []).map(function (w) { return PRO_HELP_NAMES[w] || w; }).join(', ');
      var linkedin = safeUrl(r.linkedin_url);
      var actionsHtml = r.status === 'pending'
        ? '<div style="display:flex; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-3);">' +
          '<button type="button" class="btn btn-primary" data-pro-approve data-id="' + escapeHtml(r.id) + '">Approve &amp; add to the Network</button>' +
          '<button type="button" class="btn btn-outline" data-pro-reject data-id="' + escapeHtml(r.id) + '" style="color: #ef8b8f; border-color: #ef8b8f;">Reject</button></div>'
        : '';
      return '<div class="app-card">' +
        '<div class="app-card-head" data-app-card-toggle>' +
        '<div class="app-card-head-main">' +
        '<span class="member-status-badge member-status-badge--' + ACCOUNT_REQUEST_STATUS_KEY[r.status] + '"><span class="member-status-badge-dot" aria-hidden="true"></span>' + statusLabel + '</span>' +
        '<span class="app-card-name">' + escapeHtml(r.full_name || 'Unnamed') + '</span>' + invitedTag +
        '<span class="app-card-meta">' + escapeHtml(meta) + '</span></div>' +
        '<svg class="icon app-card-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18"><polyline points="6 9 12 15 18 9"/></svg>' +
        '</div>' +
        '<div class="app-card-body">' +
        appCardField('Email', r.email) +
        appCardField('Role', PRO_CATEGORY_NAMES[r.category] || r.category) +
        appCardField('Job title', r.job_title) +
        appCardField('Where they work', r.organisation) +
        appCardField('Specialty', r.specialty) +
        appCardField('Link to Lincoln', connection) +
        appCardField('Would like to help by', ways) +
        (linkedin ? '<div class="app-card-field"><div class="app-card-field-label">LinkedIn</div><div class="app-card-field-value"><a href="' + escapeHtml(linkedin) + '" target="_blank" rel="noopener noreferrer" style="color: var(--color-gold-light);">' + escapeHtml(linkedin) + '</a></div></div>' : '') +
        appCardField('Short bio (for their Network card)', r.bio) +
        appCardField('Anything else', r.note) +
        '<div class="app-card-field" data-pro-emails data-id="' + escapeHtml(r.id) + '">' + renderProEmailsInner(r) + '</div>' +
        actionsHtml +
        (r.status !== 'pending' ? '<button type="button" class="app-card-delete-btn" data-pro-delete data-id="' + escapeHtml(r.id) + '">Remove this request</button>' : '') +
        '</div></div>';
    }
    // ---- Emails about a professional's request: what's been sent, a one-click "request received"
    // confirmation and approval email, and anything you want to write (migration 097). ----
    var PRO_EMAIL_TEMPLATES = [
      {
        id: 'received', name: 'We have your request',
        subject: 'We have received your LACMS professional account request',
        message: 'Hi {first_name},\n\nThank you for asking to join the Lincoln African Caribbean Medical Society as a healthcare professional. We have received your request and the committee will review it shortly.\n\nWe will email you again once it has been looked at. If you have any questions in the meantime, just email us at acms@lincolnsu.com.\n\nThe LACMS Committee'
      },
      {
        id: 'more-info', name: 'A quick question about your request',
        subject: 'A quick question about your LACMS request',
        message: 'Hi {first_name},\n\nThank you for your LACMS professional account request. Before we approve it, could you email us at acms@lincolnsu.com and tell us a little more about [what you need to know]?\n\nThank you,\nThe LACMS Committee'
      },
      { id: 'blank', name: 'Blank message', subject: '', message: 'Hi {first_name},\n\n\n\nThanks,\nThe LACMS Committee' }
    ];
    function proLog(r, type) {
      return function (row) {
        return supabaseClient.from('professional_request_emails').insert({
          request_id: r.id, email_type: type || 'custom', recipient: row.recipient, status: row.status, error: row.error,
          subject: row.subject || null, message: row.message || null
        }).select().single().then(function (lr) {
          if (lr.error) console.error('Logging the email failed (has migration 097 been run?):', lr.error.message);
          else proRequestEmailsAll.unshift(lr.data);
          refreshProEmails(r.id);
        });
      };
    }
    var PRO_EMAIL_CATEGORIES = [
      { type: 'received', label: 'Request received', eligible: ['pending', 'approved', 'rejected'], sendLabel: 'Send confirmation', resendLabel: 'Resend confirmation' },
      { type: 'approved', label: 'Approval email', eligible: ['approved'], sendLabel: 'Send', resendLabel: 'Resend' }
    ];
    function renderProEmailsInner(r) {
      function status(latest) {
        if (!latest) return '<span class="request-email-status">Not sent yet</span>';
        return latest.status === 'sent'
          ? '<span class="request-email-status is-sent">Sent ' + escapeHtml(timeAgo(latest.created_at)) + '</span>'
          : '<span class="request-email-status is-failed">Failed ' + escapeHtml(timeAgo(latest.created_at)) + '</span>';
      }
      function history(list, withSubject) {
        if (!(list.length > 1 || (list[0] && list[0].status === 'failed') || withSubject)) return '';
        return '<div class="request-email-history">' + list.slice(0, 5).map(function (m) {
          return '<div>' + (m.status === 'sent' ? 'Sent' : 'Failed') + ' - ' + escapeHtml(new Date(m.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) +
            (withSubject && m.subject ? ' - &ldquo;' + escapeHtml(m.subject) + '&rdquo;' : '') + (m.status === 'failed' && m.error ? ' - ' + escapeHtml(m.error) : '') + '</div>';
        }).join('') + '</div>';
      }
      var rows = PRO_EMAIL_CATEGORIES.map(function (cat) {
        var list = proRequestEmailsAll.filter(function (m) { return m.request_id === r.id && m.email_type === cat.type; });
        var canSend = cat.eligible.indexOf(r.status) !== -1;
        if (!list.length && !canSend) return '';
        var btn = canSend ? '<button type="button" class="btn btn-outline request-email-btn" data-pro-email-send data-type="' + cat.type + '" data-id="' + escapeHtml(r.id) + '">' + (list.length ? cat.resendLabel : cat.sendLabel) + '</button>' : '';
        return '<div class="request-email-row"><div class="request-email-info"><strong>' + cat.label + '</strong>' + status(list[0]) + '</div>' + btn + '</div>' + history(list, false);
      }).join('');
      var custom = proRequestEmailsAll.filter(function (m) { return m.request_id === r.id && m.email_type === 'custom'; });
      rows += '<div class="request-email-row"><div class="request-email-info"><strong>Custom email</strong>' +
        (custom.length ? status(custom[0]) : '<span class="request-email-status">Write your own message</span>') + '</div>' +
        '<button type="button" class="btn btn-outline request-email-btn" data-pro-email-compose data-id="' + escapeHtml(r.id) + '">Write email…</button></div>' + history(custom, true);
      return '<div class="app-card-field-label">Emails</div>' + rows;
    }
    function refreshProEmails(requestId) {
      var r = proRequestsAll.filter(function (x) { return x.id === requestId; })[0];
      if (!r) return;
      Array.prototype.forEach.call(document.querySelectorAll('[data-pro-emails][data-id="' + requestId + '"]'), function (el) { el.innerHTML = renderProEmailsInner(r); });
      var bar = document.getElementById('pro-requests-bulk'); if (bar) bar.innerHTML = renderProBulkBar();
    }
    // Approved professionals with no successful approval email on record.
    function renderProBulkBar() {
      var missing = proRequestsAll.filter(function (r) {
        return r.status === 'approved' && !proRequestEmailsAll.some(function (m) { return m.request_id === r.id && m.email_type === 'approved' && m.status === 'sent'; });
      });
      if (!missing.length) return '';
      return '<div class="app-card" style="padding: var(--space-3); display:flex; align-items:center; justify-content:space-between; gap: var(--space-2); flex-wrap:wrap;">' +
        '<span style="font-size:0.88rem;">' + missing.length + (missing.length === 1 ? ' approved professional has' : ' approved professionals have') + ' no approval email sent yet.</span>' +
        '<button type="button" class="btn btn-primary request-email-btn" data-pro-email-bulk>Send approval email to ' + (missing.length === 1 ? 'them' : 'all ' + missing.length) + '</button></div>';
    }
    function sendProEmail(r, type, btn) {
      var tpl = type === 'approved' ? proApprovalEmail(r) : PRO_EMAIL_TEMPLATES[0];
      // "Dr Ada Okoye" -> "Dr Okoye", anyone else by first name (filled in here rather than by the email function).
      var parts = String(r.full_name || '').trim().split(/\s+/).filter(Boolean);
      var greet = parts.length > 1 && /^(dr|prof|professor)\.?$/i.test(parts[0]) ? parts[0] + ' ' + parts[parts.length - 1] : (parts[0] || 'there');
      if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
      return deliverCustomEmail({ id: r.id, email: r.email, full_name: r.full_name }, tpl.subject, tpl.message.replace(/\{first_name\}/gi, greet), { log: proLog(r, type) });
    }

    function proApprovalEmail(r) {
      // "Dr Ada Okoye" -> "Dr Okoye"; anyone else by first name.
      var parts = String(r.full_name || '').trim().split(/\s+/).filter(Boolean);
      var first = parts.length > 1 && /^(dr|prof|professor)\.?$/i.test(parts[0]) ? parts[0] + ' ' + parts[parts.length - 1] : (parts[0] || 'there');
      return {
        subject: 'Your LACMS professional account is approved',
        message: 'Hi ' + first + ',\n\nThank you for offering to support the Lincoln African Caribbean Medical Society. Your professional account has been approved.\n\n' +
          'You can log in at ' + window.location.origin + '/member-login.html with the email address and password you chose when you made your request.\n\n' +
          (r.lincoln_connection === 'invited' ? 'As you were invited to join one of our programmes, the team running it will be in touch with you directly about the next steps.\n\n' : '') +
          'Once you are in, you can add or update your profile, and we will be in touch about the ways you said you would like to help. If anything looks wrong, just email us at acms@lincolnsu.com.\n\nThe LACMS committee'
      };
    }
    // The login already exists (they set their own password when they asked), so this adds their
    // professional profile to it, marks the request approved, and emails them.
    function approveProfessionalRequest(r, onDone) {
      if (!r.auth_user_id) {
        onDone('This request has no login attached to it - create their account from Create Account instead, then remove this request.');
        return;
      }
      insertWithFkRetry(function () {
        return supabaseClient.from('network_professionals').insert({
          user_id: r.auth_user_id, email: r.email, full_name: r.full_name, title: r.job_title,
          organisation: r.organisation || null, category: r.category,
          bio: r.bio || null, linkedin_url: safeUrl(r.linkedin_url) || null,
          is_active: true, activated_at: new Date().toISOString()
        }).select('id').single();
      }).then(function (ins) {
        if (ins.error) {
          onDone('Their login exists, but adding their profile failed (' + ins.error.message + '). Their account id is ' + r.auth_user_id + '.');
          return;
        }
        supabaseClient.rpc('president_mark_professional_request_approved', { target_id: r.id, new_professional_id: ins.data.id }).then(function (mark) {
          if (mark.error) { onDone('Their profile was added, but marking the request approved failed: ' + mark.error.message); return; }
          var mail = proApprovalEmail(r);
          deliverCustomEmail({ id: r.id, email: r.email, full_name: r.full_name }, mail.subject, mail.message, { log: proLog(r, 'approved') }).then(function (emailError) {
            onDone(null, emailError);
          });
        });
      });
    }

    // ---- Hub Access (president only): rules for who can use each part
    // of the members hub (hub_access_rules), plus a person-by-person grid
    // showing the resulting access and letting the president force one
    // person on/off (hub_access_overrides). All evaluation happens in
    // Postgres (migration 060) - this only edits rules and displays the
    // computed result, so what's shown here is what's really enforced. ----
    var HUB_FEATURES = [
      { key: 'perks', label: 'Discounts & opportunities', short: 'Perks', desc: 'Partner discount codes and members-first opportunities.', canLock: true },
      { key: 'sankofa', label: 'Sankofa Circle application', short: 'Sankofa', desc: 'Applying for a Sankofa mentorship Circle.', canLock: false },
      { key: 'network', label: 'The LACMS Network', short: 'Network', desc: 'The member and professional directory.', canLock: true },
      { key: 'motm_nominate', label: 'Member of the Semester nominations', short: 'MoTS', desc: 'Nominating someone for Member of the Semester.', canLock: false },
      { key: 'news_feed', label: 'News & updates feed', short: 'News', desc: 'The announcements feed on the hub.', canLock: false },
      { key: 'sankofa_hub', label: 'Sankofa Hub', short: 'Sankofa Hub', desc: 'Who can SEE the Sankofa Hub - Circles, meetings, board, goals and rewards (Executive Committee only to start with). Managing it is a separate list: Dashboard > Sankofa Hub > Who can manage. People also have to be added to the Hub from Dashboard > Sankofa Hub.', canLock: false },
      { key: 'journey', label: 'Member journey', short: 'Journey', desc: 'XP, levels, badges and the small progress lines around the Members Hub (on for all members; each member can also hide it for themselves).', canLock: false },
      { key: 'resources', label: 'LACMS Resources', short: 'Resources', desc: 'The study resources library shared by members (until opened up, executives only).', canLock: true },
      { key: 'dash_mmg', label: 'Dashboard: MMG', short: 'MMG', desc: 'The MMG guests section of the Platform Activity Dashboard.', dash: true },
      { key: 'dash_sankofa', label: 'Dashboard: Sankofa', short: 'Sankofa', desc: 'Sankofa mentee and mentor applications on the dashboard.', dash: true },
      { key: 'dash_motm', label: 'Dashboard: Nominations', short: 'Nominations', desc: 'Member of the Semester nominations on the dashboard.', dash: true },
      { key: 'dash_events', label: 'Dashboard: Events', short: 'Events', desc: 'Who has registered for which event.', dash: true },
      { key: 'dash_gallery', label: 'Dashboard: Gallery', short: 'Gallery', desc: 'Member gallery submissions and the live gallery.', dash: true },
      { key: 'dash_activity', label: 'Dashboard: User Activity', short: 'User activity', desc: 'Who is online, who has set up their account, and who needs a nudge. Shows every member and professional\'s name, course and email.', dash: true },
      { key: 'dash_webactivity', label: 'Dashboard: Website Activity', short: 'Web activity', desc: 'Traffic across the whole website: today, this week and this year.', dash: true },
      { key: 'dash_requests', label: 'Dashboard: Account Requests', short: 'Requests', desc: 'Review, approve and email student and professional account requests. Approving creates their account.', dash: true },
      { key: 'dash_pending', label: 'Dashboard: Pending Members', short: 'Pending', desc: 'People added to the Network before they have an account.', dash: true },
      { key: 'dash_chatreports', label: 'Dashboard: Chat Reports', short: 'Chat reports', desc: 'Reports of messages and the ability to pause someone\'s chat.', dash: true },
      { key: 'dash_sitestats', label: 'Dashboard: Site numbers', short: 'Site numbers', desc: 'The headline numbers on the homepage and About page.', dash: true },
      { key: 'dash_create', label: 'Dashboard: Create Accounts', short: 'Create', desc: 'Create a member, professional or guest login directly. Sensitive: they can add anyone.', dash: true },
      { key: 'dash_manage', label: 'Dashboard: Manage Accounts', short: 'Manage', desc: 'Edit or remove any member, professional or guest account. Sensitive: they can change or delete anyone.', dash: true },
      { key: 'dash_unity', label: 'Dashboard: Unity Cup', short: 'Unity Cup', desc: 'Run the Unity Cup page: teams, players, fixtures and live scores, voting, the charity raffle and live draw, photo and video approvals, and the private links teams use to enter their own players. Raffle entrants\' names and emails are visible. Closed by default: the president can always do it.', dash: true },
      { key: 'dash_wrapped', label: 'Dashboard: LACMS Wrapped', short: 'Wrapped', desc: 'Run the LACMS Wrapped vote: open and close it, watch the results come in, change the questions and answers, reveal the results and export them. Votes are anonymous. Closed by default: the president can always do it.', dash: true },
      { key: 'dash_winter', label: 'Dashboard: Winter Social HQ', short: 'Winter Social', desc: 'Run Winter Social HQ: the treasure hunt live race, hunters\' names, uni emails and check-in photos, game votes and winners on the night, feedback, the live banner and the clues. The Executive Committee has it by default.', dash: true },
      { key: 'dash_courses', label: 'Members Hub: Course spaces', short: 'Courses', desc: 'Manage the course spaces in the Members Hub: add and remove course leads and reps, edit each course\'s text, and moderate Ask the Pharma (pin, close, hide and delete questions and answers, see reports and anonymous askers\' names). Closed by default: the president and the Executive Committee can always do it.', dash: true },
      { key: 'dash_qr', label: 'Dashboard: QR codes', short: 'QR codes', desc: 'Design QR codes (colours, logo, caption), put any link behind them, track scans, and keep a library. The Executive Committee has it by default.', dash: true },
      { key: 'dash_partners', label: 'Dashboard: Partners', short: 'Partners', desc: 'Create private, read-only spaces so collaborating partners can follow the feedback and numbers for shared events. Closed by default: it shares information outside LACMS.', dash: true },
      { key: 'dash_feedback', label: 'Dashboard: Feedback', short: 'Feedback', desc: 'What people said about each event: ratings, comments, the feedback link and QR code. Guests\' emails are visible. Anonymous members show no name.', dash: true },
      { key: 'dash_feedback_edit', label: 'Dashboard: Edit feedback forms', short: 'Edit forms', desc: 'Build and change the feedback forms: add sections, questions and polls, use templates, preview and publish. Closed by default: the president can always do it. Results are controlled separately by Dashboard: Feedback.', dash: true },
      { key: 'dash_feedback_public', label: 'Dashboard: Publish feedback on the website', short: 'Publish feedback', desc: 'Choose which events show their rating, what people loved and featured quotes on the public Events page, and feature quotes. Closed by default: it puts information outside LACMS. The president can always do it.', dash: true },
      { key: 'dash_email', label: 'Dashboard: Email', short: 'Email', desc: 'Write emails to groups or people you choose and see what has been sent. They can email any member, professional or applicant.', dash: true }
    ];
    var HUB_ROLE_ORDER = ['member', 'executive_committee', 'supporting_committee', 'senior_sankofa_mentor', 'junior_sankofa_mentor'];
    var hubRules = [];
    var hubPeople = [];
    var hubTypeFilter = 'all';
    var hubSearchText = '';
    var hubMenuEl = null;

    function showHubStatus(message, kind) {
      var el = document.getElementById('hub-access-status');
      if (!el) return;
      if (!message) { el.style.display = 'none'; return; }
      el.textContent = message;
      el.style.display = 'block';
      el.classList.toggle('is-success', kind === 'success');
    }

    // ---- Network launch switch (migration 093) ----
    // Until the president launches the Network, everyone else sees professionals as blurred, locked cards.
    function loadNetworkLaunch() {
      var box = document.getElementById('network-launch-card');
      if (!box) return;
      // The president's own view of the state reports 0 "joining soon" cards (they see the real thing), so the
      // number to edit is read from the setting itself.
      Promise.all([
        supabaseClient.rpc('network_launch_state'),
        supabaseClient.from('site_settings').select('value').eq('key', 'network_coming_soon').maybeSingle()
      ]).then(function (both) {
        var r = both[0];
        var soonSetting = both[1] && both[1].data ? parseInt(both[1].data.value, 10) : NaN;
        if (r.error) {
          box.className = 'net-launch';
          box.innerHTML = '<div class="net-launch-text"><h3>Network launch</h3><p>Not available yet - run db/migrations/093-network-prelaunch.sql in Supabase.</p></div>';
          return;
        }
        var launched = !!(r.data && r.data.launched);
        box.className = 'net-launch' + (launched ? ' is-live' : '');
        box.innerHTML = '<div class="net-launch-text"><h3>' + (launched ? 'The Network is launched' : 'The Network is in pre-launch') + '</h3>' +
          '<p>' + (launched
            ? 'Everyone with Network access can see the professionals\' names, photos and profiles, and can message them.'
            : 'Everyone except the Executive Committee sees the professionals as blurred, locked cards (no names or details are sent). Restricted profiles stay hidden as always. Nothing changes until you press launch.') + '</p></div>' +
          (launched ? '' : '<label class="net-launch-soon" for="network-soon-count"><span>"Joining soon" cards</span><input type="number" id="network-soon-count" min="0" max="30" value="' + (isNaN(soonSetting) ? 10 : Math.max(0, Math.min(30, soonSetting))) + '"><small>Extra locked cards for professionals not added yet. They show on the Network until you launch.</small></label>') +
          '<button type="button" class="btn ' + (launched ? 'btn-outline' : 'btn-primary') + '" id="network-launch-btn">' + (launched ? 'Back to pre-launch' : 'Launch the Network') + '</button>';
        var soonInput = document.getElementById('network-soon-count');
        if (soonInput) {
          var shown = soonInput.value;
          soonInput.addEventListener('change', function () {
            var n = Math.max(0, Math.min(30, parseInt(soonInput.value, 10) || 0));
            soonInput.value = n;
            supabaseClient.rpc('president_set_network_coming_soon', { p_count: n }).then(function (res) {
              if (res.error) { soonInput.value = shown; window.alert("Couldn't change that: " + res.error.message); return; }
              shown = String(n);
            });
          });
        }
        var btn = document.getElementById('network-launch-btn');
        btn.addEventListener('click', function () {
          var msg = launched
            ? 'Go back to pre-launch? Professionals will be blurred again for everyone except the Executive Committee.'
            : 'Launch the Network? Professionals\' names, photos and profiles become visible to everyone with Network access, and they can be messaged.';
          if (!window.confirm(msg)) return;
          btn.disabled = true;
          supabaseClient.rpc('president_set_network_launched', { p_launched: !launched }).then(function (res) {
            if (res.error) { btn.disabled = false; window.alert("Couldn't change that: " + res.error.message); return; }
            loadNetworkLaunch();
          });
        });
      });
    }

    // Who is on the screen: one entry per person who has signed up, each with their answer for every feature.
    function hubPerson(row, cells) {
      return { id: row.user_id, hasAccount: true, name: row.full_name || row.email || 'Unnamed', email: row.email || '', status: row.account_status || '',
        type: row.person_type, memberType: row.member_type, title: row.committee_role, course: row.course, year: row.year_of_study, cells: cells || {} };
    }

    function loadHubAccess() {
      loadNetworkLaunch();
      var missing = function (err) { return err && /function|schema cache|does not exist|not found/i.test(err.message || ''); };
      return supabaseClient.rpc('president_get_hub_rules').then(function (rulesRes) {
        if (rulesRes.error) return { error: rulesRes.error };
        // Normal path (migration 121): one row per person, so the list can never be cut short by the API's row limit.
        return supabaseClient.rpc('president_get_hub_people').then(function (peopleRes) {
          if (!peopleRes.error) {
            return { rules: rulesRes.data || [], people: (peopleRes.data || []).map(function (r) { return hubPerson(r, r.cells); }) };
          }
          if (!missing(peopleRes.error)) return { error: peopleRes.error };
          // Older database: one row per person per feature (can be cut off at 1,000 rows by the API).
          return supabaseClient.rpc('president_get_hub_access').then(function (oldRes) {
            if (oldRes.error) return { error: oldRes.error };
            var byUser = {}, rows = oldRes.data || [];
            rows.forEach(function (row) {
              var key = row.person_key || row.user_id;
              var p = byUser[key] || (byUser[key] = hubPerson(row, {}));
              p.id = key;
              p.cells[row.feature] = { allowed: row.allowed, via: row.via };
            });
            return { rules: rulesRes.data || [], people: Object.keys(byUser).map(function (k) { return byUser[k]; }), legacy: rows.length };
          });
        });
      }).then(function (res) {
        if (res.error) {
          console.error('Hub access failed to load:', res.error.message);
          showHubStatus("Couldn't load hub access - has migration 060 been run? (" + res.error.message + ')');
          return;
        }
        hubRules = res.rules;
        hubPeople = res.people.sort(function (a, b) { return a.name.localeCompare(b.name); });
        if (res.legacy && res.legacy >= 1000) showHubStatus('Only part of the list could be loaded. Run db/migrations/121-hub-access-signed-up-people.sql in Supabase to see everyone.');
        else showHubStatus('');
        renderHubRules();
        renderHubMatrix();
      });
    }

    function hubCheckbox(attrs, label, checked) {
      return '<label class="checkbox-option"><input type="checkbox" ' + attrs + (checked ? ' checked' : '') + '> ' + escapeHtml(label) + '</label>';
    }

    function renderHubRules() {
      var wrap = document.getElementById('hub-access-rules');
      if (!wrap) return;
      // Cards with unsaved edits are kept as they are (only their "N of M
      // people" count is refreshed), so saving or forcing one thing never
      // throws away what's half-edited in another card.
      var dirty = {};
      wrap.querySelectorAll('[data-hub-rule].is-dirty').forEach(function (c) { dirty[c.getAttribute('data-hub-rule')] = c; });

      var html = HUB_FEATURES.map(function (f) {
        var rule = hubRules.filter(function (r) { return r.feature === f.key; })[0];
        if (!rule && (f.key === 'dash_unity' || f.key === 'dash_wrapped' || f.key === 'dash_winter')) {
          return '<div class="hub-rule-card"><div class="hub-rule-head"><div class="hub-rule-headtext"><h3 class="hub-rule-title">' + escapeHtml(f.label) + '</h3><p class="hub-rule-desc">Not set up in the database yet. In Supabase (SQL Editor), run <code>' + (f.key === 'dash_wrapped' ? 'db/migrations/133-lacms-wrapped.sql' : f.key === 'dash_winter' ? 'db/migrations/140-winter-social.sql' : 'db/migrations/116-unity-cup-access-and-team-links.sql') + '</code>, then reload this page and it will appear here with the other access rules.</p></div></div></div>';
        }
        if (!rule) return '';
        var withAccess = hubPeople.filter(function (p) { return p.cells[f.key] && p.cells[f.key].allowed; }).length;
        var courseOptions = LACMS_COURSES.slice();
        (rule.courses || []).forEach(function (c) { if (courseOptions.indexOf(c) === -1) courseOptions.push(c); });
        var titleOptions = [];
        hubPeople.forEach(function (p) { if (p.title && titleOptions.indexOf(p.title) === -1) titleOptions.push(p.title); });
        (rule.titles || []).forEach(function (t) { if (titleOptions.indexOf(t) === -1) titleOptions.push(t); });
        titleOptions.sort(function (a, b) { return a.localeCompare(b); });
        var titles = titleOptions.length
          ? titleOptions.map(function (t) { return hubCheckbox('data-hub-title="' + escapeHtml(t) + '"', t, rule.titles && rule.titles.indexOf(t) !== -1); }).join('')
          : '<span class="hub-rule-desc">No one has a committee title set yet - add titles in Manage Accounts.</span>';

        var roles = HUB_ROLE_ORDER.map(function (t) {
          return hubCheckbox('data-hub-role="' + t + '"', MEMBER_TYPE_LABELS[t] || t, rule.member_types && rule.member_types.indexOf(t) !== -1);
        }).join('');
        var courses = courseOptions.map(function (c) {
          return hubCheckbox('data-hub-course="' + escapeHtml(c) + '"', c, rule.courses && rule.courses.indexOf(c) !== -1);
        }).join('');
        var blockedHtml = f.canLock
          ? '<div class="hub-rule-group"><span class="hub-rule-label">Without access, the hub shows</span>' +
            '<label class="checkbox-option"><input type="radio" name="hub-blocked-' + f.key + '" value="locked"' + (rule.blocked_display === 'locked' ? ' checked' : '') + '> A locked "coming soon" card</label>' +
            '<label class="checkbox-option"><input type="radio" name="hub-blocked-' + f.key + '" value="hidden"' + (rule.blocked_display === 'hidden' ? ' checked' : '') + '> Nothing at all</label></div>'
          : '<input type="hidden" data-hub-blocked value="hidden">';

        var who = [];
        if (rule.allow_members) who.push('Members');
        if (rule.allow_professionals) who.push('Professionals');
        var summaryParts = [who.length ? who.join(' + ') : 'Nobody (just you)'];
        if (rule.allow_members && rule.member_types && rule.member_types.length) {
          summaryParts.push(rule.member_types.map(function (t) { return MEMBER_TYPE_LABELS[t] || t; }).join(', '));
        }
        if (rule.allow_members && rule.titles && rule.titles.length) summaryParts.push(rule.titles.join(', '));
        if (rule.allow_members && rule.courses && rule.courses.length) summaryParts.push(rule.courses.join(', '));

        return '<details class="hub-rule-card" data-hub-rule="' + f.key + '">' +
          '<summary class="hub-rule-head"><div class="hub-rule-headtext"><h3 class="hub-rule-title">' + escapeHtml(f.label) + '</h3>' +
          '<p class="hub-rule-desc">' + escapeHtml(summaryParts.join(' · ')) + '</p></div>' +
          '<div class="hub-rule-count"><strong>' + withAccess + '</strong> of ' + hubPeople.length + ' have access</div>' +
          '<svg class="icon hub-rule-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg></summary>' +
          '<div class="hub-rule-body">' +
          '<p class="hub-rule-desc">' + escapeHtml(f.desc) + '</p>' +
          '<div class="hub-rule-fields">' +
          '<div class="hub-rule-group"><span class="hub-rule-label">Who</span>' +
          hubCheckbox('data-hub-allow-members', 'Members', rule.allow_members) +
          hubCheckbox('data-hub-allow-pros', 'Professionals', rule.allow_professionals) + '</div>' +
          '<div class="hub-rule-group"><span class="hub-rule-label">Only these member roles <small>(none ticked = every role)</small></span><div class="hub-rule-chips">' + roles + '</div></div>' +
          '<div class="hub-rule-group"><span class="hub-rule-label">Only these committee titles <small>(none ticked = every title)</small></span><div class="hub-rule-chips">' + titles + '</div></div>' +
          (f.dash ? '' : '<div class="hub-rule-group"><span class="hub-rule-label">Only these courses <small>(none ticked = every course)</small></span><div class="hub-rule-chips">' + courses + '</div></div>') +
          blockedHtml +
          '</div>' +
          '<div class="hub-rule-actions"><button type="button" class="btn btn-primary" data-hub-save disabled>Save changes</button></div>' +
          '</div></details>';
      }).join('');

      var fresh = document.createElement('div');
      fresh.innerHTML = html;
      var dashKeys = HUB_FEATURES.filter(function (f) { return f.dash; }).map(function (f) { return f.key; });
      var nodes = [];
      var addedHubHeading = false;
      var addedDashHeading = false;
      Array.from(fresh.children).forEach(function (card) {
        var key = card.getAttribute('data-hub-rule');
        var isDash = dashKeys.indexOf(key) !== -1;
        if (!isDash && !addedHubHeading) {
          addedHubHeading = true;
          nodes.push(hubGroupHeading('Members hub', 'Which parts of the hub each person sees.'));
        }
        if (isDash && !addedDashHeading) {
          addedDashHeading = true;
          nodes.push(hubGroupHeading('Platform Activity Dashboard', 'Which dashboard tiles each person sees, and what they can do in them. Tiles are closed to everyone but you until you give them to someone (click a cell below). Only you can ever open this page or View site as.'));
        }
        nodes.push(hubKeepOrNew(card, key, dirty));
      });
      wrap.replaceChildren.apply(wrap, nodes);
    }

    function hubGroupHeading(title, sub) {
      var h = document.createElement('div');
      h.className = 'hub-group-title';
      h.innerHTML = '<h3>' + escapeHtml(title) + '</h3><p>' + escapeHtml(sub) + '</p>';
      return h;
    }

    function hubKeepOrNew(card, key, dirty) {
      var kept = dirty[key];
      if (!kept) return card;
      var keptCount = kept.querySelector('.hub-rule-count');
      var newCount = card.querySelector('.hub-rule-count');
      if (keptCount && newCount) keptCount.innerHTML = newCount.innerHTML;
      kept.open = true;
      return kept;
    }

    function renderHubMatrix() {
      var table = document.getElementById('hub-access-matrix');
      var emptyEl = document.getElementById('hub-access-empty');
      if (!table) return;
      var q = hubSearchText.trim().toLowerCase();
      var features = HUB_FEATURES.filter(function (f) { return hubRules.some(function (r) { return r.feature === f.key; }); });

      var rows = hubPeople.filter(function (p) {
        if (q && p.name.toLowerCase().indexOf(q) === -1 && (p.email || '').toLowerCase().indexOf(q) === -1) return false;
        if (hubTypeFilter === 'member' || hubTypeFilter === 'professional') return p.type === hubTypeFilter;
        if (hubTypeFilter === 'others') return p.type === 'guest' || p.type === 'other';
        if (hubTypeFilter === 'noaccount') return !p.hasAccount;
        if (hubTypeFilter === 'forced') {
          return features.some(function (f) { var c = p.cells[f.key]; return c && (c.via === 'override_allow' || c.via === 'override_deny'); });
        }
        return true;
      });

      if (emptyEl) emptyEl.style.display = rows.length ? 'none' : 'block';
      table.style.display = rows.length ? '' : 'none';

      var hubCols = features.filter(function (f) { return !f.dash; });
      var dashCols = features.filter(function (f) { return f.dash; });
      var head = '<thead>' +
        '<tr class="hub-matrix-groups"><th class="hub-matrix-person"></th>' +
        (hubCols.length ? '<th colspan="' + hubCols.length + '">Members hub</th>' : '') +
        (dashCols.length ? '<th colspan="' + dashCols.length + '" class="hub-matrix-group-dash">Dashboard</th>' : '') +
        '</tr><tr><th class="hub-matrix-person">Person</th>' +
        features.map(function (f) { return '<th title="' + escapeHtml(f.label) + '"' + (f.dash ? ' class="hub-matrix-group-dash"' : '') + '>' + escapeHtml(f.short) + '</th>'; }).join('') + '</tr></thead>';

      var body = '<tbody>' + rows.map(function (p) {
        var statusNote = p.status && p.status !== 'active' ? p.status : '';
        if (!p.hasAccount) statusNote = 'no account yet';
        var sub = (p.type === 'professional'
          ? ['Professional', statusNote === 'inactive' ? 'not active' : '']
          : p.type === 'guest' ? ['MMG guest']
          : p.type === 'other' ? ['Other account', 'no profile yet']
          : [MEMBER_TYPE_LABELS[p.memberType] || 'Member', p.title, p.course, p.year, statusNote]).concat([p.email]).filter(Boolean).join(' · ');
        var cells = features.map(function (f) {
          var c = p.cells[f.key] || { allowed: false, via: 'rule' };
          var cls = 'hub-cell ' + (c.allowed ? 'hub-cell--yes' : 'hub-cell--no');
          var label;
          if (c.via === 'president') { cls += ' hub-cell--president'; label = 'Always has access (president)'; }
          else if (c.via === 'override_allow') { cls += ' hub-cell--forced'; label = 'Forced on for this person'; }
          else if (c.via === 'override_deny') { cls += ' hub-cell--forced'; label = 'Forced off for this person'; }
          else label = c.allowed ? 'Has access by the rule' : 'No access by the rule';
          if (!p.hasAccount) label += ' (no account yet: this applies when they sign up with ' + (p.email || 'their email') + ')';
          var disabled = c.via === 'president' ? ' disabled' : '';
          return '<td' + (f.dash ? ' class="hub-matrix-group-dash"' : '') + '><button type="button" class="' + cls + '" data-hub-cell data-uid="' + escapeHtml(p.id) + '" data-feature="' + f.key + '"' + disabled +
            ' aria-label="' + escapeHtml(p.name + ', ' + f.label + ': ' + label) + '" title="' + escapeHtml(label) + '">' +
            (c.via === 'president' ? '&#9733;' : (c.allowed ? '&#10003;' : '&#10005;')) + '</button></td>';
        }).join('');
        return '<tr data-hub-row' + (p.hasAccount ? '' : ' class="hub-row--noaccount"') + '><th scope="row" class="hub-matrix-person"><span class="hub-matrix-name">' + escapeHtml(p.name) + '</span><span class="hub-matrix-sub">' + escapeHtml(sub) + '</span></th>' + cells + '</tr>';
      }).join('') + '</tbody>';

      table.innerHTML = head + body;
    }

    function closeHubMenu() {
      if (hubMenuEl) { hubMenuEl.remove(); hubMenuEl = null; }
    }

    function openHubMenu(btn) {
      closeHubMenu();
      var uid = btn.getAttribute('data-uid');
      var feature = btn.getAttribute('data-feature');
      var person = hubPeople.filter(function (p) { return p.id === uid; })[0];
      var meta = HUB_FEATURES.filter(function (f) { return f.key === feature; })[0];
      if (!person || !meta) return;
      var via = person.cells[feature] ? person.cells[feature].via : 'rule';
      var current = via === 'override_allow' ? 'allow' : (via === 'override_deny' ? 'deny' : 'default');
      var options = [
        { mode: 'default', label: 'Follow the rule' },
        { mode: 'allow', label: 'Always allow' },
        { mode: 'deny', label: 'Always block' }
      ];
      var menu = document.createElement('div');
      menu.className = 'hub-cell-menu';
      menu.setAttribute('role', 'menu');
      menu.innerHTML = '<div class="hub-cell-menu-title">' + escapeHtml(person.name) + '<span>' + escapeHtml(meta.label) + '</span></div>' +
        options.map(function (o) {
          return '<button type="button" role="menuitemradio" aria-checked="' + (o.mode === current) + '" class="hub-cell-menu-item' + (o.mode === current ? ' is-current' : '') + '" data-hub-mode="' + o.mode + '" data-uid="' + escapeHtml(uid) + '" data-feature="' + feature + '">' + o.label + '</button>';
        }).join('');
      document.body.appendChild(menu);
      hubMenuEl = menu;
      var rect = btn.getBoundingClientRect();
      var left = Math.min(Math.max(8, rect.left + rect.width / 2 - menu.offsetWidth / 2), window.innerWidth - menu.offsetWidth - 8);
      menu.style.left = left + window.scrollX + 'px';
      menu.style.top = (rect.bottom + window.scrollY + 6) + 'px';
      var first = menu.querySelector('.is-current') || menu.querySelector('button');
      if (first) first.focus();
    }

    function saveHubRule(card) {
      var feature = card.getAttribute('data-hub-rule');
      var roles = Array.from(card.querySelectorAll('[data-hub-role]:checked')).map(function (el) { return el.getAttribute('data-hub-role'); });
      var courses = Array.from(card.querySelectorAll('[data-hub-course]:checked')).map(function (el) { return el.getAttribute('data-hub-course'); });
      var titles = Array.from(card.querySelectorAll('[data-hub-title]:checked')).map(function (el) { return el.getAttribute('data-hub-title'); });
      var blockedRadio = card.querySelector('input[type="radio"]:checked');
      var blockedHidden = card.querySelector('[data-hub-blocked]');
      var allowMembers = card.querySelector('[data-hub-allow-members]').checked;
      var allowPros = card.querySelector('[data-hub-allow-pros]').checked;
      var saveBtn = card.querySelector('[data-hub-save]');

      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving…';
      supabaseClient.rpc('president_set_hub_rule', {
        p_feature: feature,
        p_allow_members: allowMembers,
        p_allow_professionals: allowPros,
        p_member_types: roles.length ? roles : null,
        p_courses: courses.length ? courses : null,
        p_titles: titles.length ? titles : null,
        p_blocked_display: blockedRadio ? blockedRadio.value : (blockedHidden ? blockedHidden.value : 'hidden')
      }).then(function (result) {
        if (result.error) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save changes';
          showHubStatus("Couldn't save: " + result.error.message);
          return;
        }
        card.classList.remove('is-dirty');
        var meta = HUB_FEATURES.filter(function (f) { return f.key === feature; })[0];
        loadHubAccess().then(function () { showHubStatus('Saved - ' + (meta ? meta.label : feature) + ' access updated.', 'success'); });
      });
    }

    var hubAccessPanel = document.getElementById('dash-panel-access');
    if (hubAccessPanel) {
      hubAccessPanel.addEventListener('change', function (e) {
        var card = e.target.closest('[data-hub-rule]');
        if (!card) return;
        card.classList.add('is-dirty');
        var btn = card.querySelector('[data-hub-save]');
        if (btn) btn.disabled = false;
      });
      hubAccessPanel.addEventListener('click', function (e) {
        var saveBtn = e.target.closest('[data-hub-save]');
        if (saveBtn) { saveHubRule(saveBtn.closest('[data-hub-rule]')); return; }
        var cell = e.target.closest('[data-hub-cell]');
        if (cell && !cell.disabled) { e.stopPropagation(); openHubMenu(cell); return; }
        var filterTab = e.target.closest('[data-hub-filter]');
        if (filterTab) {
          filterTab.parentElement.querySelectorAll('[data-hub-filter]').forEach(function (t) { t.classList.remove('is-active'); });
          filterTab.classList.add('is-active');
          hubTypeFilter = filterTab.getAttribute('data-hub-filter');
          renderHubMatrix();
        }
      });
      var hubSearchInput = document.getElementById('hub-access-search');
      if (hubSearchInput) {
        hubSearchInput.addEventListener('input', function () { hubSearchText = hubSearchInput.value; renderHubMatrix(); });
      }
      document.addEventListener('click', function (e) {
        if (!hubMenuEl) return;
        var item = e.target.closest('[data-hub-mode]');
        if (item && hubMenuEl.contains(item)) {
          var uid = item.getAttribute('data-uid');
          var feature = item.getAttribute('data-feature');
          closeHubMenu();
          var viaEmail = String(uid).indexOf('email:') === 0;
          (viaEmail
            ? supabaseClient.rpc('president_set_hub_email_override', { p_email: uid.slice(6), p_feature: feature, p_mode: item.getAttribute('data-hub-mode') })
            : supabaseClient.rpc('president_set_hub_override', { p_user: uid, p_feature: feature, p_mode: item.getAttribute('data-hub-mode') })).then(function (result) {
            if (result.error) { showHubStatus("Couldn't change that: " + result.error.message); return; }
            loadHubAccess();
          });
          return;
        }
        if (!hubMenuEl.contains(e.target) && !e.target.closest('[data-hub-cell]')) closeHubMenu();
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && hubMenuEl) closeHubMenu();
      });
    }


    // ---- Pending Members (president only): people added to the Network
    // before they had an account (pending_members). Lists them (flagging
    // ones that already have an account or share a member's name - the
    // duplicates), and lets the president add, hide from the Network, or
    // remove them (migration 063). ----
    var pendingAll = [];
    var pendingFilter = 'all';
    var pendingSearchText = '';

    function showPendingStatus(message, kind) {
      var el = document.getElementById('pending-status');
      if (!el) return;
      if (!message) { el.style.display = 'none'; return; }
      el.textContent = message;
      el.style.display = 'block';
      el.classList.toggle('is-success', kind === 'success');
    }

    function loadPendingMembers() {
      return supabaseClient.rpc('president_get_pending_members_detailed').then(function (result) {
        if (result.error) {
          console.error('Pending members failed to load:', result.error.message);
          showPendingStatus("Couldn't load pending members - has migration 063 been run? (" + result.error.message + ')');
          return;
        }
        showPendingStatus('');
        pendingAll = result.data || [];
        renderPendingMembers();
      });
    }

    function renderPendingMembers() {
      var list = document.getElementById('pending-list');
      var emptyEl = document.getElementById('pending-empty');
      var countEl = document.getElementById('pending-count-line');
      var bulk = document.getElementById('pending-bulk');
      var bulkText = document.getElementById('pending-bulk-text');
      if (!list) return;

      var certain = pendingAll.filter(function (p) { return p.dup_kind === 'account'; });
      var dups = pendingAll.filter(function (p) { return p.dup_kind; });
      if (countEl) countEl.textContent = pendingAll.length + ' pending - ' + dups.length + ' possible ' + (dups.length === 1 ? 'duplicate' : 'duplicates');
      if (bulk) {
        bulk.style.display = certain.length ? 'flex' : 'none';
        if (bulkText) bulkText.textContent = certain.length + (certain.length === 1 ? ' pending member already has' : ' pending members already have') + ' an account with the same email.';
      }

      var q = pendingSearchText.trim().toLowerCase();
      var rows = pendingAll.filter(function (p) {
        if (pendingFilter === 'dups' && !p.dup_kind) return false;
        if (q && (p.full_name || '').toLowerCase().indexOf(q) === -1 && (p.email || '').toLowerCase().indexOf(q) === -1) return false;
        return true;
      });
      if (emptyEl) {
        emptyEl.style.display = rows.length ? 'none' : 'block';
        emptyEl.textContent = pendingFilter === 'dups' && !q ? 'No duplicates - nice and clean.' : 'No pending members match.';
      }

      list.innerHTML = rows.map(function (p) {
        var meta = [MEMBER_TYPE_LABELS[p.member_type] || 'Member', p.committee_role, p.course, p.year_of_study].filter(Boolean).join(' · ');
        var flag = '';
        if (p.dup_kind === 'account') flag = '<span class="pending-flag pending-flag--certain">Already has an account (' + escapeHtml(p.dup_name || '') + ')</span>';
        else if (p.dup_kind === 'name') flag = '<span class="pending-flag">Same name as an existing member - check</span>';
        return '<div class="pending-row' + (p.dup_kind ? ' is-dup' : '') + '">' +
          '<div class="pending-row-main"><span class="pending-row-name">' + escapeHtml(p.full_name) + '</span>' +
          '<span class="pending-row-meta">' + escapeHtml(p.email) + '</span>' +
          '<span class="pending-row-meta">' + escapeHtml(meta) + ' · added ' + escapeHtml(timeAgo(p.created_at)) + '</span>' + flag + '</div>' +
          '<div class="pending-row-actions">' +
          '<label class="checkbox-option"><input type="checkbox" data-pending-visible data-id="' + escapeHtml(p.id) + '"' + (p.visible_in_network ? ' checked' : '') + '> On the Network</label>' +
          '<button type="button" class="btn btn-outline pending-remove-btn" data-pending-remove data-id="' + escapeHtml(p.id) + '" data-name="' + escapeHtml(p.full_name) + '">Remove</button>' +
          '</div></div>';
      }).join('');
    }

    var pendingPanel = document.getElementById('dash-panel-pending');
    if (pendingPanel) {
      var pendingCourses = document.getElementById('pending-course-options');
      if (pendingCourses) pendingCourses.innerHTML = LACMS_COURSES.map(function (c) { return '<option value="' + escapeHtml(c) + '"></option>'; }).join('');
      var pendingYear = document.getElementById('pending-add-year');
      if (pendingYear) LACMS_YEARS.forEach(function (y) { pendingYear.insertAdjacentHTML('beforeend', '<option>' + escapeHtml(y) + '</option>'); });
      var pendingType = document.getElementById('pending-add-type');
      if (pendingType) pendingType.innerHTML = Object.keys(MEMBER_TYPE_LABELS).map(function (k) { return '<option value="' + k + '">' + escapeHtml(MEMBER_TYPE_LABELS[k]) + '</option>'; }).join('');

      var pendingSearchInput = document.getElementById('pending-search');
      if (pendingSearchInput) pendingSearchInput.addEventListener('input', function () { pendingSearchText = pendingSearchInput.value; renderPendingMembers(); });

      pendingPanel.addEventListener('click', function (e) {
        var tab = e.target.closest('[data-pending-filter]');
        if (tab) {
          tab.parentElement.querySelectorAll('[data-pending-filter]').forEach(function (t) { t.classList.remove('is-active'); });
          tab.classList.add('is-active');
          pendingFilter = tab.getAttribute('data-pending-filter');
          renderPendingMembers();
          return;
        }
        var removeBtn = e.target.closest('[data-pending-remove]');
        if (removeBtn) {
          if (!window.confirm('Remove ' + removeBtn.getAttribute('data-name') + ' from the pending list? They will also disappear from the Network.')) return;
          removeBtn.disabled = true;
          supabaseClient.rpc('president_delete_pending_member', { p_id: removeBtn.getAttribute('data-id') }).then(function (result) {
            if (result.error) { removeBtn.disabled = false; showPendingStatus("Couldn't remove them: " + result.error.message); return; }
            loadPendingMembers();
            loadPresidentDashboard();
          });
          return;
        }
        if (e.target.closest('#pending-remove-dups')) {
          var certainCount = pendingAll.filter(function (p) { return p.dup_kind === 'account'; }).length;
          if (!window.confirm('Remove ' + certainCount + ' pending ' + (certainCount === 1 ? 'member' : 'members') + ' who already ' + (certainCount === 1 ? 'has' : 'have') + ' an account? Their accounts are not affected.')) return;
          supabaseClient.rpc('president_remove_pending_duplicates').then(function (result) {
            if (result.error) { showPendingStatus("Couldn't remove duplicates: " + result.error.message); return; }
            loadPendingMembers().then(function () { showPendingStatus('Removed ' + result.data + ' duplicate' + (result.data === 1 ? '' : 's') + '.', 'success'); });
            loadPresidentDashboard();
          });
        }
      });

      pendingPanel.addEventListener('change', function (e) {
        var box = e.target.closest('[data-pending-visible]');
        if (!box) return;
        box.disabled = true;
        supabaseClient.rpc('president_set_pending_visibility', { p_id: box.getAttribute('data-id'), p_visible: box.checked }).then(function (result) {
          box.disabled = false;
          if (result.error) { box.checked = !box.checked; showPendingStatus("Couldn't change that: " + result.error.message); return; }
          var row = pendingAll.filter(function (p) { return p.id === box.getAttribute('data-id'); })[0];
          if (row) row.visible_in_network = box.checked;
        });
      });

      var pendingAddForm = document.getElementById('pending-add-form');
      if (pendingAddForm) {
        pendingAddForm.addEventListener('submit', function (e) {
          e.preventDefault();
          var submitBtn = pendingAddForm.querySelector('button[type="submit"]');
          submitBtn.disabled = true;
          supabaseClient.rpc('president_add_pending_member', {
            p_email: document.getElementById('pending-add-email').value,
            p_full_name: document.getElementById('pending-add-name').value,
            p_course: document.getElementById('pending-add-course').value,
            p_year_of_study: document.getElementById('pending-add-year').value,
            p_member_type: document.getElementById('pending-add-type').value
          }).then(function (result) {
            submitBtn.disabled = false;
            if (result.error) { showPendingStatus(result.error.message); return; }
            pendingAddForm.reset();
            document.getElementById('pending-add-card').open = false;
            loadPendingMembers().then(function () { showPendingStatus('Added - they\'ll be claimed automatically when they sign in with that email.', 'success'); });
            loadPresidentDashboard();
          });
        });
      }
    }

    // ---- Gallery submissions browser — the storage bucket has no name
    // attached to any file, just the uploader's auth id as the folder
    // name (see bindMediaUploadForm), so this lists two levels (folders,
    // then files within each) and resolves folder names to display
    // names in one batched president_lookup_names() call rather than
    // one lookup per file. Runs on its own, separately from the RPC
    // Promise.all above — a slow or failed storage listing shouldn't
    // hold up or break the rest of the dashboard. ----
    function loadGallerySubmissions() {
      var grid = document.getElementById('gallery-submissions-grid');
      var emptyEl = document.getElementById('gallery-submissions-empty');
      var countEl = document.getElementById('gallery-submissions-count-line');
      if (!grid) return;

      function showEmpty() {
        if (countEl) countEl.textContent = '0 files';
        if (emptyEl) emptyEl.style.display = 'block';
        grid.innerHTML = '';
        setDashCount('gallery', '0 to review');
      }

      supabaseClient.storage.from('gallery-submissions').list('', { limit: 500, sortBy: { column: 'name', order: 'desc' } }).then(function (folderResult) {
        var folders = (folderResult.data || []).map(function (f) { return f.name; }).filter(Boolean);
        if (folderResult.error || !folders.length) {
          showEmpty();
          return;
        }
        Promise.all(folders.map(function (folder) {
          return supabaseClient.storage.from('gallery-submissions').list(folder, { limit: 200, sortBy: { column: 'name', order: 'desc' } })
            .then(function (fileResult) {
              return (fileResult.data || []).map(function (f) { return { folder: folder, name: f.name, path: folder + '/' + f.name }; });
            });
        })).then(function (nested) {
          var files = [].concat.apply([], nested);
          if (!files.length) {
            showEmpty();
            return;
          }
          if (emptyEl) emptyEl.style.display = 'none';
          if (countEl) countEl.textContent = files.length + (files.length === 1 ? ' file' : ' files') + ' from ' + folders.length + (folders.length === 1 ? ' member' : ' members');
          setDashCount('gallery', files.length + (files.length === 1 ? ' submission to review' : ' submissions to review'));

          supabaseClient.rpc('president_lookup_names', { target_ids: folders }).then(function (nameResult) {
            var nameMap = {};
            (nameResult.data || []).forEach(function (row) { nameMap[row.id] = row.full_name; });

            Promise.all(files.map(function (f) {
              return supabaseClient.storage.from('gallery-submissions').createSignedUrl(f.path, 3600).then(function (signedResult) {
                f.url = signedResult.data && signedResult.data.signedUrl;
                return f;
              });
            })).then(function (filesWithUrls) {
              grid.innerHTML = filesWithUrls.map(function (f) {
                var uploaderName = nameMap[f.folder] || 'Unknown member';
                var isImage = /\.(jpe?g|png|gif|webp|heic)$/i.test(f.name);
                var thumb = isImage && f.url
                  ? '<img class="gallery-submission-thumb" src="' + escapeHtml(f.url) + '" alt="" loading="lazy">'
                  : '<div class="gallery-submission-thumb gallery-submission-thumb--file"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" width="32" height="32"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg></div>';
                // Video submissions can be reviewed and rejected the
                // same way, but there's nowhere for them to go yet —
                // gallery.html's slideshow is images only — so "Add to
                // gallery" only ever shows for an image file.
                return '<div class="gallery-submission-item">' + thumb +
                  '<div class="gallery-submission-info">' +
                  '<div class="gallery-submission-name">' + escapeHtml(uploaderName) + '</div>' +
                  '<div class="gallery-submission-actions">' +
                  (f.url ? '<a class="gallery-submission-link" href="' + escapeHtml(f.url) + '" target="_blank" rel="noopener">Open</a>' : '<span class="gallery-submission-link" style="color:var(--color-text-faint);">Unavailable</span>') +
                  (isImage ? '<button type="button" class="gallery-manage-btn gallery-manage-btn--active" data-submission-publish data-path="' + escapeHtml(f.path) + '" data-filename="' + escapeHtml(f.name) + '">Add to gallery</button>' : '') +
                  '<button type="button" class="gallery-manage-btn gallery-manage-btn--danger" data-submission-reject data-path="' + escapeHtml(f.path) + '">Reject</button>' +
                  '</div></div></div>';
              }).join('');
            });
          });
        });
      });
    }

    // ---- Live public gallery management — what actually shows on
    // gallery.html, driven by the gallery_photos table + the public
    // gallery-photos bucket (migration 029) instead of a hand-edited
    // FILES array. Upload goes live immediately (bucket is public, no
    // signed URLs needed); "Hide"/"Show" flips is_active without
    // deleting the file, so a photo can be pulled without losing it. ----
    function loadGalleryManage() {
      var grid = document.getElementById('gallery-manage-grid');
      var emptyEl = document.getElementById('gallery-manage-empty');
      if (!grid) return;
      supabaseClient
        .from('gallery_photos')
        .select('*')
        .order('display_order', { ascending: true })
        .order('created_at', { ascending: false })
        .then(function (result) {
          var photos = result.data || [];
          if (result.error || !photos.length) {
            if (emptyEl) emptyEl.style.display = 'block';
            grid.innerHTML = '';
            return;
          }
          if (emptyEl) emptyEl.style.display = 'none';
          grid.innerHTML = photos.map(function (p, i) {
            var url = p.is_static_asset
              ? encodeURI(p.storage_path)
              : supabaseClient.storage.from('gallery-photos').getPublicUrl(p.storage_path).data.publicUrl;
            var prevOrder = i > 0 ? photos[i - 1].display_order - 1 : p.display_order;
            var nextOrder = i < photos.length - 1 ? photos[i + 1].display_order + 1 : p.display_order;
            return '<div class="gallery-manage-item' + (p.is_active ? '' : ' is-inactive') + '">' +
              '<img class="gallery-manage-thumb" src="' + escapeHtml(url) + '" alt="" loading="lazy">' +
              '<div class="gallery-manage-actions">' +
              '<button type="button" class="gallery-manage-btn' + (p.is_active ? ' gallery-manage-btn--active' : '') + '" data-gallery-toggle-active data-id="' + escapeHtml(p.id) + '" data-active="' + (p.is_active ? 'true' : 'false') + '">' + (p.is_active ? 'Selected' : 'Not selected') + '</button>' +
              (i > 0 ? '<button type="button" class="gallery-manage-btn" data-gallery-move data-id="' + escapeHtml(p.id) + '" data-new-order="' + prevOrder + '" aria-label="Move earlier">&larr;</button>' : '') +
              (i < photos.length - 1 ? '<button type="button" class="gallery-manage-btn" data-gallery-move data-id="' + escapeHtml(p.id) + '" data-new-order="' + nextOrder + '" aria-label="Move later">&rarr;</button>' : '') +
              '<button type="button" class="gallery-manage-btn gallery-manage-btn--danger" data-gallery-delete data-id="' + escapeHtml(p.id) + '" data-path="' + escapeHtml(p.storage_path) + '" data-static="' + (p.is_static_asset ? 'true' : 'false') + '">Delete</button>' +
              '</div></div>';
          }).join('');
        });
    }

    var galleryLiveUploadForm = document.getElementById('gallery-live-upload-form');
    if (galleryLiveUploadForm) {
      galleryLiveUploadForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var statusEl = document.getElementById('gallery-live-upload-status');
        var fileInput = document.getElementById('gallery-live-upload-file');
        var files = fileInput.files;
        hideMessage(statusEl);
        if (!files.length) return;

        var btn = galleryLiveUploadForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        statusEl.style.color = 'var(--color-text-muted)';
        showMessage(statusEl, 'Uploading ' + files.length + (files.length === 1 ? ' photo…' : ' photos…'));

        var uploads = Array.prototype.map.call(files, function (file) {
          var safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
          var path = Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + safeName;
          return supabaseClient.storage.from('gallery-photos').upload(path, file).then(function (uploadResult) {
            if (uploadResult.error) return uploadResult;
            return supabaseClient.from('gallery_photos').insert({ storage_path: path });
          });
        });

        Promise.all(uploads).then(function (results) {
          btn.disabled = false;
          var failed = results.filter(function (r) { return r.error; });
          if (failed.length) {
            statusEl.style.color = '#ef8b8f';
            showMessage(statusEl, 'Some photos failed to upload - try again.');
          } else {
            statusEl.style.color = '#6fcf97';
            showMessage(statusEl, 'Added to the public gallery.');
          }
          galleryLiveUploadForm.reset();
          loadGalleryManage();
        });
      });
    }

    var manageSearchInput = document.getElementById('manage-search-input');
    if (manageSearchInput) {
      manageSearchInput.addEventListener('input', function () {
        renderManageAccountsFiltered(manageCurrentFilter, manageSearchInput.value);
      });
    }
    var manageTypeTabs = document.getElementById('manage-type-tabs');
    if (manageTypeTabs) {
      manageTypeTabs.addEventListener('click', function (e) {
        var tab = e.target.closest('[data-manage-filter]');
        if (!tab) return;
        manageTypeTabs.querySelectorAll('.dash-filter-tab').forEach(function (t) { t.classList.remove('is-active'); });
        tab.classList.add('is-active');
        renderManageAccountsFiltered(tab.getAttribute('data-manage-filter'), manageSearchInput ? manageSearchInput.value : '');
      });
    }

    // Editing an account (and normalising "Year Three" to "Year 3") lives in
    // js/account-edit.js, shared with the Network page.
    function normalizeYearOfStudy(raw) {
      return window.lacmsAccountEdit ? window.lacmsAccountEdit.normalizeYear(raw) : (raw || '').trim();
    }
    function openAccountEditModal(type, id) {
      if (window.lacmsAccountEdit) window.lacmsAccountEdit.open(type, id, loadPresidentDashboard);
    }

    var sankofaFilterTabs = document.getElementById('sankofa-filter-tabs');
    if (sankofaFilterTabs) {
      sankofaFilterTabs.addEventListener('click', function (e) {
        var tab = e.target.closest('[data-sankofa-filter]');
        if (!tab) return;
        sankofaFilterTabs.querySelectorAll('.dash-filter-tab').forEach(function (t) { t.classList.remove('is-active'); });
        tab.classList.add('is-active');
        renderSankofaApplicationsFiltered(tab.getAttribute('data-sankofa-filter'));
      });
    }

    // ---- Create account panel — type tabs + form. Creates the login
    // via a second, isolated Supabase client (persistSession: false),
    // so it can never clobber the president's own logged-in session on
    // this same page (a plain signUp() on the main client would replace
    // the active session with the brand-new account's the moment it
    // succeeds — this keeps the two completely separate). The profile
    // row is then inserted using the president's own real session (the
    // is_president()-gated insert policies from migration 032). Exactly
    // one email then sends the new person to set their own password —
    // either the project's own signup-confirmation email (if "Confirm
    // email" is on) or a follow-up password-reset email (if it's off,
    // since signUp() sends nothing on its own in that case) — never
    // both, and never a link that leads nowhere. No service-role admin
    // API involved anywhere, since that key must never exist in browser
    // code.
    //
    // Uses createImplicitFlowClient() (see above) rather than a plain
    // client — the president's browser is requesting this link, but a
    // completely different person on a completely different device is
    // the one who has to redeem it, which the site's default PKCE flow
    // can never support (no browser on earth has both halves it needs). ----
    var createAccountForm = document.getElementById('create-account-form');
    if (createAccountForm) {
      var createAccountTypeTabs = document.getElementById('create-account-type-tabs');
      var currentAccountType = 'member';
      function showAccountTypeFields(type) {
        currentAccountType = type;
        document.querySelectorAll('[data-account-type-fields]').forEach(function (el) {
          el.style.display = el.getAttribute('data-account-type-fields') === type ? '' : 'none';
        });
      }

      if (createAccountTypeTabs) {
        createAccountTypeTabs.addEventListener('click', function (e) {
          var tab = e.target.closest('[data-account-type]');
          if (!tab) return;
          createAccountTypeTabs.querySelectorAll('.dash-filter-tab').forEach(function (t) { t.classList.remove('is-active'); });
          tab.classList.add('is-active');
          showAccountTypeFields(tab.getAttribute('data-account-type'));
        });
      }

      createAccountForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var statusEl = document.getElementById('create-account-status');
        hideMessage(statusEl);

        var name = document.getElementById('create-account-name').value.trim();
        var email = document.getElementById('create-account-email').value.trim();
        if (!name || !email) {
          showMessage(statusEl, 'Fill in their name and email.');
          return;
        }

        var btn = createAccountForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        statusEl.style.color = 'var(--color-text-muted)';
        showMessage(statusEl, 'Creating account…');

        var profile;
        if (currentAccountType === 'member') {
          profile = {
            course: document.getElementById('create-member-course').value.trim() || null,
            year_of_study: normalizeYearOfStudy(document.getElementById('create-member-year').value) || null,
            student_number: document.getElementById('create-member-student-number').value.trim() || null,
            member_type: document.getElementById('create-member-type').value,
            committee_role: document.getElementById('create-member-role').value.trim() || null,
            sankofa_eligible: document.getElementById('create-member-sankofa').checked,
            mmg_attendee: document.getElementById('create-member-mmg-attendee').checked,
            mmg_committee: document.getElementById('create-member-mmg-committee').checked
          };
        } else if (currentAccountType === 'professional') {
          profile = {
            title: document.getElementById('create-pro-title').value.trim() || 'Professional',
            organisation: document.getElementById('create-pro-organisation').value.trim() || null,
            category: document.getElementById('create-pro-category').value,
            linkedin_url: document.getElementById('create-pro-linkedin').value.trim() || null
          };
        } else {
          profile = {
            university: document.getElementById('create-mmg-university').value.trim() || 'Not set',
            access_level: document.getElementById('create-mmg-access').value
          };
        }

        createLoginAndProfile({ kind: currentAccountType, name: name, email: email, profile: profile }).then(function (res) {
          btn.disabled = false;
          if (res.error) {
            statusEl.style.color = '#ef8b8f';
            showMessage(statusEl, res.error);
            return;
          }
          statusEl.style.color = '#6fcf97';
          showMessage(statusEl, name + "'s account is live - they've been emailed to set their password.");
          createAccountForm.reset();
          showAccountTypeFields(currentAccountType);
          loadPresidentDashboard();
        });
      });
    }

    // Delegated since every "Mark active"/"Approve" button and expandable
    // card is injected dynamically on every reload — a direct listener
    // would only ever catch the first render's elements.
    presidentContent.addEventListener('click', function (e) {
      var markBtn = e.target.closest('[data-mark-active]');
      if (markBtn) {
        markBtn.disabled = true;
        markBtn.textContent = 'Marking…';
        supabaseClient
          .rpc('president_mark_activated', { target_id: markBtn.getAttribute('data-id'), target_type: markBtn.getAttribute('data-type') })
          .then(function (result) {
            if (result.error) {
              markBtn.disabled = false;
              markBtn.textContent = 'Mark active';
              console.error('Mark active failed:', result.error.message);
              return;
            }
            loadPresidentDashboard();
          });
        return;
      }

      var motmShareBtn = e.target.closest('[data-motm-share], [data-motm-share-all]');
      if (motmShareBtn) {
        var shareAll = motmShareBtn.hasAttribute('data-motm-share-all');
        var shareIds = shareAll ? (motmShareBtn.getAttribute('data-ids') || '').split(',').filter(Boolean) : [motmShareBtn.getAttribute('data-id')];
        var shareStatus = shareAll ? 'approved' : motmShareBtn.getAttribute('data-status');
        if (shareAll && !window.confirm('Approve all ' + shareIds.length + '? Nominees will see these words, and any marked for the Kind words wall will be shown there (without the nominator\'s name). Only do this once you\'ve read them.')) return;
        motmShareBtn.disabled = true;
        supabaseClient.rpc('president_set_motm_share', { p_ids: shareIds, p_status: shareStatus }).then(function (result) {
          if (result.error) {
            motmShareBtn.disabled = false;
            console.error('Updating nominations failed:', result.error.message);
            return;
          }
          loadPresidentDashboard();
        });
        return;
      }

      var motmDeleteBtn = e.target.closest('[data-motm-delete]');
      if (motmDeleteBtn) {
        if (!window.confirm("Delete this nomination? They'll be able to submit a new one straight away - this month's slot frees up as soon as this is deleted.")) return;
        motmDeleteBtn.disabled = true;
        supabaseClient
          .rpc('president_delete_motm_nomination', { target_id: motmDeleteBtn.getAttribute('data-id') })
          .then(function (result) {
            if (result.error) {
              motmDeleteBtn.disabled = false;
              console.error('Delete nomination failed:', result.error.message);
              return;
            }
            loadPresidentDashboard();
          });
        return;
      }

      var manageEditRow = e.target.closest('[data-manage-edit]');
      if (manageEditRow) {
        openAccountEditModal(manageEditRow.getAttribute('data-type'), manageEditRow.getAttribute('data-id'));
        return;
      }

      var sankofaDeleteBtn = e.target.closest('[data-sankofa-delete]');
      if (sankofaDeleteBtn) {
        if (!window.confirm("Delete this application? This can't be undone.")) return;
        sankofaDeleteBtn.disabled = true;
        var deleteRpc = sankofaDeleteBtn.getAttribute('data-type') === 'mentor'
          ? 'president_delete_sankofa_mentor_application'
          : 'president_delete_sankofa_application';
        supabaseClient
          .rpc(deleteRpc, { target_id: sankofaDeleteBtn.getAttribute('data-id') })
          .then(function (result) {
            if (result.error) {
              sankofaDeleteBtn.disabled = false;
              console.error('Delete application failed:', result.error.message);
              return;
            }
            loadPresidentDashboard();
          });
        return;
      }

      var mentorStatusBtn = e.target.closest('[data-mentor-status]');
      if (mentorStatusBtn) {
        var tabs = mentorStatusBtn.parentElement.querySelectorAll('[data-mentor-status]');
        tabs.forEach(function (t) { t.disabled = true; });
        supabaseClient
          .rpc('president_set_mentor_application_status', { target_id: mentorStatusBtn.getAttribute('data-id'), new_status: mentorStatusBtn.getAttribute('data-status') })
          .then(function (result) {
            tabs.forEach(function (t) { t.disabled = false; });
            if (result.error) {
              console.error('Update mentor status failed:', result.error.message);
              return;
            }
            tabs.forEach(function (t) { t.classList.toggle('is-active', t === mentorStatusBtn); });
          });
        return;
      }

      var requestsFilterTab = e.target.closest('[data-requests-filter]');
      if (requestsFilterTab) {
        requestsFilterTab.parentElement.querySelectorAll('[data-requests-filter]').forEach(function (t) { t.classList.remove('is-active'); });
        requestsFilterTab.classList.add('is-active');
        renderAccountRequestsFiltered(requestsFilterTab.getAttribute('data-requests-filter'));
        renderProfessionalRequests();
        return;
      }

      var requestsKindTab = e.target.closest('[data-requests-kind]');
      if (requestsKindTab) { setRequestsKind(requestsKindTab.getAttribute('data-requests-kind')); return; }

      var proEmailSend = e.target.closest('[data-pro-email-send]');
      if (proEmailSend) {
        var peReq = proRequestsAll.filter(function (r) { return r.id === proEmailSend.getAttribute('data-id'); })[0];
        if (!peReq) return;
        var peType = proEmailSend.getAttribute('data-type');
        var already = proRequestEmailsAll.some(function (m) { return m.request_id === peReq.id && m.email_type === peType && m.status === 'sent'; });
        if (already && !window.confirm('They have already been sent this. Send it again to ' + peReq.email + '?')) return;
        sendProEmail(peReq, peType, proEmailSend).then(function (err) {
          refreshProEmails(peReq.id);
          if (err) window.alert("Couldn't send that email: " + err);
        });
        return;
      }

      var proEmailCompose = e.target.closest('[data-pro-email-compose]');
      if (proEmailCompose) {
        var pcReq = proRequestsAll.filter(function (r) { return r.id === proEmailCompose.getAttribute('data-id'); })[0];
        if (pcReq) openEmailComposer({ id: pcReq.id, email: pcReq.email, full_name: pcReq.full_name }, { templates: PRO_EMAIL_TEMPLATES, eyebrow: 'Professional request', noun: 'request', log: proLog(pcReq, 'custom') });
        return;
      }

      var proEmailBulk = e.target.closest('[data-pro-email-bulk]');
      if (proEmailBulk) {
        var todo = proRequestsAll.filter(function (r) {
          return r.status === 'approved' && !proRequestEmailsAll.some(function (m) { return m.request_id === r.id && m.email_type === 'approved' && m.status === 'sent'; });
        });
        if (!todo.length || !window.confirm('Send the approval email to ' + todo.length + (todo.length === 1 ? ' professional?' : ' professionals?'))) return;
        proEmailBulk.disabled = true;
        var bi = 0, failedCount = 0;
        (function nextOne() {
          if (bi >= todo.length) { if (failedCount) window.alert(failedCount + ' could not be sent - see each request\'s Emails section.'); refreshProEmails(todo[0].id); return; }
          var cur = todo[bi++];
          proEmailBulk.textContent = 'Sending ' + bi + ' of ' + todo.length + '…';
          sendProEmail(cur, 'approved', null).then(function (err) { if (err) failedCount++; setTimeout(nextOne, 450); });
        })();
        return;
      }

      var proApproveBtn = e.target.closest('[data-pro-approve]');
      if (proApproveBtn) {
        var proReq = proRequestsAll.filter(function (r) { return r.id === proApproveBtn.getAttribute('data-id'); })[0];
        if (!proReq) return;
        if (!window.confirm('Approve ' + proReq.full_name + ' and add them to the Network?\n\nThey will be emailed, and they can log in straight away.')) return;
        proApproveBtn.disabled = true;
        proApproveBtn.textContent = 'Adding…';
        approveProfessionalRequest(proReq, function (errorMessage, emailError) {
          if (errorMessage) {
            proApproveBtn.disabled = false;
            proApproveBtn.textContent = 'Approve & add to the Network';
            window.alert("Couldn't approve this request: " + errorMessage);
            return;
          }
          if (emailError) window.alert('Approved and added - but the email to them failed to send: ' + emailError + '\n\nYou may want to let them know yourself at ' + proReq.email + '.');
          loadPresidentDashboard();
        });
        return;
      }

      var proRejectBtn = e.target.closest('[data-pro-reject]');
      if (proRejectBtn) {
        if (!window.confirm("Reject this request? They'll need to submit a new one to try again.")) return;
        proRejectBtn.disabled = true;
        supabaseClient.rpc('president_reject_professional_request', { target_id: proRejectBtn.getAttribute('data-id') }).then(function (result) {
          if (result.error) { proRejectBtn.disabled = false; window.alert("Couldn't reject this request: " + result.error.message); return; }
          loadProfessionalRequests();
        });
        return;
      }

      var proDeleteBtn = e.target.closest('[data-pro-delete]');
      if (proDeleteBtn) {
        if (!window.confirm("Remove this request? This can't be undone.")) return;
        proDeleteBtn.disabled = true;
        supabaseClient.rpc('president_delete_professional_request', { target_id: proDeleteBtn.getAttribute('data-id') }).then(function (result) {
          if (result.error) { proDeleteBtn.disabled = false; return; }
          loadProfessionalRequests();
        });
        return;
      }

      var emailBulkBtn = e.target.closest('[data-request-email-bulk]');
      if (emailBulkBtn) {
        var queue = requestsMissingApprovalEmail();
        if (!queue.length) return;
        if (!window.confirm('Send the approval email to ' + queue.length + (queue.length === 1 ? ' person' : ' people') + '?')) return;
        emailBulkBtn.disabled = true;
        var done = 0;
        var failures = [];
        // One at a time with a short gap - Resend rate-limits to a couple
        // of requests per second, and a burst would get rejected.
        (function next() {
          if (done >= queue.length) {
            renderAccountRequestsFiltered(accountRequestsFilter);
            window.alert((queue.length - failures.length) + ' of ' + queue.length + ' sent.' +
              (failures.length ? '\n\nFailed:\n' + failures.slice(0, 5).join('\n') + (failures.length > 5 ? '\n...and ' + (failures.length - 5) + ' more (see each request\'s Emails section).' : '') : ''));
            return;
          }
          var req = queue[done];
          emailBulkBtn.textContent = 'Sending ' + (done + 1) + ' of ' + queue.length + '…';
          sendAccountEmail('approved', req, function (emailError) {
            if (emailError) failures.push(req.full_name + ': ' + emailError);
            done += 1;
            setTimeout(next, 700);
          });
        })();
        return;
      }

      var skCompose = e.target.closest('[data-sk-email-compose]');
      if (skCompose) {
        var skA = sankofaAllApplications.filter(function (x) { return x.id === skCompose.getAttribute('data-id'); })[0];
        if (skA) openSankofaComposer(skA);
        return;
      }
      var skConfirm = e.target.closest('[data-sk-email-confirm]');
      if (skConfirm) {
        var skB = sankofaAllApplications.filter(function (x) { return x.id === skConfirm.getAttribute('data-id'); })[0];
        if (skB) sendSankofaConfirmation(skB, skConfirm);
        return;
      }

      var emailComposeBtn = e.target.closest('[data-request-email-compose]');
      if (emailComposeBtn) {
        var composeReq = accountRequestsAll.filter(function (r) { return r.id === emailComposeBtn.getAttribute('data-id'); })[0];
        if (composeReq) openEmailComposer(composeReq);
        return;
      }

      var emailSendBtn = e.target.closest('[data-request-email-send]');
      if (emailSendBtn) {
        var emailReqId = emailSendBtn.getAttribute('data-id');
        var emailType = emailSendBtn.getAttribute('data-type');
        var emailRequest = accountRequestsAll.filter(function (r) { return r.id === emailReqId; })[0];
        if (!emailRequest) return;
        var alreadySent = accountRequestEmailsAll.some(function (m) { return m.request_id === emailReqId && m.email_type === emailType && m.status === 'sent'; });
        if (alreadySent && !window.confirm('This email has already been sent to ' + emailRequest.email + '. Send it again?')) return;
        emailSendBtn.disabled = true;
        emailSendBtn.textContent = 'Sending…';
        sendAccountEmail(emailType, emailRequest, function (emailError) {
          refreshRequestEmails(emailReqId);
          if (emailError) window.alert("Couldn't send that email: " + emailError);
        });
        return;
      }

      var requestApproveBtn = e.target.closest('[data-request-approve]');
      if (requestApproveBtn) {
        var approveId = requestApproveBtn.getAttribute('data-id');
        var approveRequest = accountRequestsAll.filter(function (r) { return r.id === approveId; })[0];
        if (!approveRequest) return;
        if (!approveRequest.membership_paid && !window.confirm("This person hasn't been marked as having confirmed their membership payment yet. Approve and create their login anyway?")) {
          return;
        }
        requestApproveBtn.disabled = true;
        requestApproveBtn.textContent = 'Creating account…';
        approveAccountRequest(approveRequest, function (errorMessage, emailError) {
          if (errorMessage) {
            requestApproveBtn.disabled = false;
            requestApproveBtn.textContent = 'Approve & create login';
            window.alert("Couldn't approve this request: " + errorMessage);
            return;
          }
          if (emailError) {
            window.alert("Approved - but the welcome email failed to send: " + emailError + "\n\nYou can resend it from this request's Emails section.");
          }
          loadPresidentDashboard();
        });
        return;
      }

      var requestRejectBtn = e.target.closest('[data-request-reject]');
      if (requestRejectBtn) {
        if (!window.confirm("Reject this request? They'll need to submit a new one if they want to try again.")) return;
        requestRejectBtn.disabled = true;
        supabaseClient.rpc('president_reject_account_request', { target_id: requestRejectBtn.getAttribute('data-id') }).then(function (result) {
          if (result.error) {
            requestRejectBtn.disabled = false;
            console.error('Reject account request failed:', result.error.message);
            window.alert("Couldn't reject this request: " + result.error.message);
            return;
          }
          loadPresidentDashboard();
        });
        return;
      }

      var requestDeleteBtn = e.target.closest('[data-request-delete]');
      if (requestDeleteBtn) {
        if (!window.confirm("Remove this request? This can't be undone.")) return;
        requestDeleteBtn.disabled = true;
        supabaseClient.rpc('president_delete_account_request', { target_id: requestDeleteBtn.getAttribute('data-id') }).then(function (result) {
          if (result.error) {
            requestDeleteBtn.disabled = false;
            console.error('Delete account request failed:', result.error.message);
            return;
          }
          loadPresidentDashboard();
        });
        return;
      }

      var galleryToggleBtn = e.target.closest('[data-gallery-toggle-active]');
      if (galleryToggleBtn) {
        galleryToggleBtn.disabled = true;
        supabaseClient
          .from('gallery_photos')
          .update({ is_active: galleryToggleBtn.getAttribute('data-active') !== 'true' })
          .eq('id', galleryToggleBtn.getAttribute('data-id'))
          .then(function (result) {
            if (result.error) {
              galleryToggleBtn.disabled = false;
              console.error('Toggle gallery photo failed:', result.error.message);
              return;
            }
            loadGalleryManage();
          });
        return;
      }

      var galleryDeleteBtn = e.target.closest('[data-gallery-delete]');
      if (galleryDeleteBtn) {
        var isStaticAsset = galleryDeleteBtn.getAttribute('data-static') === 'true';
        if (!window.confirm(isStaticAsset ? 'Remove this photo from the gallery selection?' : 'Remove this photo from the public gallery? This deletes the uploaded file too.')) return;
        galleryDeleteBtn.disabled = true;
        var deletePath = galleryDeleteBtn.getAttribute('data-path');
        var deleteId = galleryDeleteBtn.getAttribute('data-id');
        // A static asset's "file" is a real, committed site file under
        // Media/ — nothing to remove from Storage, and nothing this
        // page should ever try to delete from disk. Only an uploaded
        // photo actually lives in the gallery-photos bucket.
        var removeFromStorage = isStaticAsset ? Promise.resolve() : supabaseClient.storage.from('gallery-photos').remove([deletePath]);
        removeFromStorage.then(function () {
          return supabaseClient.from('gallery_photos').delete().eq('id', deleteId);
        }).then(function (result) {
          if (result.error) {
            galleryDeleteBtn.disabled = false;
            console.error('Delete gallery photo failed:', result.error.message);
            return;
          }
          loadGalleryManage();
        });
        return;
      }

      var galleryMoveBtn = e.target.closest('[data-gallery-move]');
      if (galleryMoveBtn) {
        galleryMoveBtn.disabled = true;
        supabaseClient
          .from('gallery_photos')
          .update({ display_order: parseInt(galleryMoveBtn.getAttribute('data-new-order'), 10) })
          .eq('id', galleryMoveBtn.getAttribute('data-id'))
          .then(function () {
            loadGalleryManage();
          });
        return;
      }

      var submissionPublishBtn = e.target.closest('[data-submission-publish]');
      if (submissionPublishBtn) {
        submissionPublishBtn.disabled = true;
        submissionPublishBtn.textContent = 'Adding…';
        var pubPath = submissionPublishBtn.getAttribute('data-path');
        var pubFilename = submissionPublishBtn.getAttribute('data-filename');
        // Storage has no cross-bucket copy in the client SDK, so this
        // downloads the bytes out of the private gallery-submissions
        // bucket and re-uploads them into the public gallery-photos
        // bucket — two round trips, but it works entirely from the
        // browser with no server-side code needed.
        supabaseClient.storage.from('gallery-submissions').download(pubPath).then(function (downloadResult) {
          if (downloadResult.error) {
            submissionPublishBtn.disabled = false;
            submissionPublishBtn.textContent = 'Add to gallery';
            console.error('Download submission failed:', downloadResult.error.message);
            return;
          }
          var safeName = pubFilename.replace(/[^a-zA-Z0-9.\-_]/g, '_');
          var newPath = Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + safeName;
          supabaseClient.storage.from('gallery-photos').upload(newPath, downloadResult.data, { contentType: downloadResult.data.type }).then(function (uploadResult) {
            if (uploadResult.error) {
              submissionPublishBtn.disabled = false;
              submissionPublishBtn.textContent = 'Add to gallery';
              console.error('Upload to public gallery failed:', uploadResult.error.message);
              return;
            }
            supabaseClient.from('gallery_photos').insert({ storage_path: uploadResult.data.path }).then(function (insertResult) {
              if (insertResult.error) {
                submissionPublishBtn.disabled = false;
                submissionPublishBtn.textContent = 'Add to gallery';
                console.error('Add gallery photo row failed:', insertResult.error.message);
                return;
              }
              // Removes it from the submissions bucket now that it's
              // live — keeps the review queue showing only what still
              // needs a decision, rather than the same file sitting
              // there forever after being actioned. It's already live
              // in the public gallery at this point regardless of
              // whether this step succeeds, so a failure here is
              // flagged but doesn't roll anything back.
              supabaseClient.storage.from('gallery-submissions').remove([pubPath]).then(function (removeResult) {
                if (removeResult.error) {
                  console.error('Remove original submission failed:', removeResult.error.message);
                  window.alert("Added to the gallery, but couldn't clear the original submission from the review queue (" + removeResult.error.message + ") - it may show up here again after a refresh.");
                }
                loadGallerySubmissions();
                loadGalleryManage();
              });
            });
          });
        });
        return;
      }

      var submissionRejectBtn = e.target.closest('[data-submission-reject]');
      if (submissionRejectBtn) {
        if (!window.confirm('Reject this submission? This permanently deletes the file.')) return;
        submissionRejectBtn.disabled = true;
        supabaseClient.storage.from('gallery-submissions').remove([submissionRejectBtn.getAttribute('data-path')]).then(function (result) {
          if (result.error) {
            submissionRejectBtn.disabled = false;
            console.error('Reject submission failed:', result.error.message);
            window.alert("Couldn't reject this submission: " + result.error.message);
            return;
          }
          loadGallerySubmissions();
        });
        return;
      }

      var cardToggle = e.target.closest('[data-app-card-toggle]');
      if (cardToggle) {
        cardToggle.closest('.app-card').classList.toggle('is-expanded');
      }
    });

    // Separate from the click delegation above since a checkbox's state
    // is only reliably known on 'change', not 'click' (which fires
    // before the box's checked state has actually settled in some
    // browsers/input methods).
    presidentContent.addEventListener('change', function (e) {
      var paidToggle = e.target.closest('[data-request-paid-toggle]');
      if (!paidToggle) return;
      var checked = paidToggle.checked;
      paidToggle.disabled = true;
      supabaseClient.rpc('president_set_account_request_paid', { target_id: paidToggle.getAttribute('data-id'), is_paid: checked }).then(function (result) {
        paidToggle.disabled = false;
        if (result.error) {
          paidToggle.checked = !checked;
          console.error('Update membership-paid flag failed:', result.error.message);
          window.alert("Couldn't update that: " + result.error.message);
          return;
        }
        var request = accountRequestsAll.filter(function (r) { return r.id === paidToggle.getAttribute('data-id'); })[0];
        if (request) request.membership_paid = checked;
        var badge = paidToggle.closest('.app-card-body').querySelector('.member-status-badge');
        if (badge) {
          badge.className = 'member-status-badge member-status-badge--' + (checked ? 'active' : 'pending');
          badge.innerHTML = '<span class="member-status-badge-dot" aria-hidden="true"></span>' + (checked ? 'Membership paid' : 'Payment not confirmed');
        }
      });
    });
  }
})();
