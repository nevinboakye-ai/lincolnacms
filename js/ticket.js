// ticket.html: the page behind "Open your ticket" in a ticket or meeting email (migration 139).
//
// Anyone holding the private link (?t=<token>) sees their own ticket: the QR code, ticket code,
// when and where, an "Add to calendar" file, and for a meeting the join button and passcode.
// The QR code is simply this page's link, so at the door a committee member scans it with their
// phone camera; if they are signed in with the Email or Events tile, a big "Check in" button
// appears (and warns if the ticket was already used).
(function () {
  'use strict';
  var root = document.getElementById('ticket-root');
  if (!root) return;
  var TZ = 'Europe/London';
  var token = '';
  try { token = new URLSearchParams(window.location.search).get('t') || ''; } catch (e) { /* ignore */ }
  var isTest = token === 'test';
  var data = null;

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function safeUrl(u) { return /^https?:\/\/[^\s<>"']+$/i.test(String(u || '').trim()) ? String(u).trim() : ''; }
  function fmtDate(iso, allDay) { return new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: allDay ? 'UTC' : TZ }); }
  function fmtTime(iso) { return new Date(iso).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ }).replace(/\s/g, '').toLowerCase().replace(/^(12|0):00am$/, 'midnight'); }
  function whenLine(d) {
    if (!d || !d.starts_at) return '';
    if (d.all_day) return fmtDate(d.starts_at, true);
    return fmtDate(d.starts_at) + ', ' + fmtTime(d.starts_at) + (d.ends_at ? ' to ' + fmtTime(d.ends_at) : '');
  }
  function platformName(d) {
    if (d.platform && d.platform !== 'auto') return d.platform;
    var u = String(d.meeting_url || '').toLowerCase();
    if (u.indexOf('teams.') !== -1) return 'Microsoft Teams';
    if (u.indexOf('zoom.us') !== -1) return 'Zoom';
    if (u.indexOf('meet.google') !== -1) return 'Google Meet';
    return 'Online';
  }
  function pageLink() { return window.location.origin + window.location.pathname + '?t=' + encodeURIComponent(token); }

  // A calendar file made right here (nothing is sent anywhere).
  function icsFile(d) {
    var z = function (x) { return x.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); };
    var e = function (s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;'); };
    var start = new Date(d.starts_at), end = d.ends_at ? new Date(d.ends_at) : new Date(start.getTime() + 3600000);
    var url = safeUrl(d.meeting_url);
    var where = data.kind === 'meeting' ? (url || platformName(d)) : [d.venue, d.address].filter(Boolean).join(', ');
    var desc = (data.kind === 'meeting' ? 'Join: ' + url + (d.passcode ? '\nPasscode: ' + d.passcode : '') + '\n\n' : 'Your ticket: ' + pageLink() + (data.code ? ' (code ' + data.code + ')' : '') + '\n\n') + (d.notes || '');
    var dayAfter = function (iso) { return new Date(new Date(iso.slice(0, 10) + 'T00:00:00Z').getTime() + 86400000).toISOString().slice(0, 10).replace(/-/g, ''); };
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LACMS//Ticket//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
      'UID:' + (d.calendar_uid || token) + '@lincolnacms.uk', 'DTSTAMP:' + z(new Date()),
      d.all_day ? 'DTSTART;VALUE=DATE:' + d.starts_at.slice(0, 10).replace(/-/g, '') : 'DTSTART:' + z(start),
      d.all_day ? 'DTEND;VALUE=DATE:' + dayAfter(d.starts_at) : 'DTEND:' + z(end),
      'SUMMARY:' + e(d.title), 'DESCRIPTION:' + e(desc), 'LOCATION:' + e(where), 'URL:' + (url || pageLink()),
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + e(d.title), 'TRIGGER:-PT' + (data.kind === 'meeting' ? '15' : '60') + 'M', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'].join('\r\n') + '\r\n';
  }
  function downloadIcs() {
    if (!data || !data.details || !data.details.starts_at) return;
    var blob = new Blob([icsFile(data.details)], { type: 'text/calendar;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = String(data.details.title || 'event').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40) + '.ics';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function googleLink(d) {
    var z = function (x) { return x.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); };
    var start = new Date(d.starts_at), end = d.ends_at ? new Date(d.ends_at) : new Date(start.getTime() + 3600000);
    var where = data.kind === 'meeting' ? (safeUrl(d.meeting_url) || platformName(d)) : [d.venue, d.address].filter(Boolean).join(', ');
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(d.title || '') + '&dates=' + z(start) + '/' + z(end) +
      '&location=' + encodeURIComponent(where) + '&details=' + encodeURIComponent(data.kind === 'meeting' ? 'Join: ' + (safeUrl(d.meeting_url) || '') : 'Your ticket: ' + pageLink());
  }

  function message(title, text) {
    root.innerHTML = '<div class="tk-msg"><h1>' + esc(title) + '</h1><p>' + text + '</p><p><a class="btn btn-outline" href="index.html">Go to the LACMS website</a></p></div>';
  }

  function render(staffNote) {
    var d = data.details || {}, meeting = data.kind === 'meeting', cancelled = !!(data.cancelled || d.cancelled);
    var html = '<div class="tk-wrap">';
    if (isTest) html += '<p class="em-note" style="margin-bottom:16px;">This is a test ticket: the real one has the person\'s own QR code and ticket code.</p>';
    html += '<article class="tk-card' + (cancelled ? ' is-cancelled' : '') + '"><div class="tk-band"></div><div class="tk-top">' +
      '<div class="tk-kicker">' + esc(cancelled ? 'Cancelled' : (meeting ? platformName(d) + ' meeting' : (d.ticket_type || 'Your ticket'))) + '</div>' +
      '<h1 class="tk-title">' + esc(d.title || 'LACMS event') + '</h1>' +
      '<div class="tk-when">' + esc(whenLine(d)) + (d.starts_at && !d.all_day ? ' <small>(UK time)</small>' : '') + '</div></div><div class="tk-tear" aria-hidden="true"></div><div class="tk-body">';
    if (!meeting) {
      var qr = '';
      try { qr = window.lacmsQR ? window.lacmsQR.svg(pageLink(), { ecc: 'M', margin: 1, size: 260 }) : ''; } catch (e) { qr = ''; }
      if (qr && !cancelled) html += '<div class="tk-qr" role="img" aria-label="QR code for this ticket">' + qr + '</div>';
      html += '<div class="tk-code-label">Ticket code</div><div class="tk-code">' + esc(data.code || 'TEST-0000') + '</div>';
    }
    html += '<dl class="tk-rows"><dt>Name</dt><dd>' + esc(data.name || '') + '</dd>';
    if (!meeting && (d.venue || d.address)) html += '<dt>Where</dt><dd>' + esc(d.venue || '') + (d.address ? '<br><small>' + esc(d.address) + '</small>' : '') + '</dd>';
    if (!meeting && d.admits > 1) html += '<dt>Admits</dt><dd>' + esc(d.admits) + ' people</dd>';
    if (!meeting && d.dress_code) html += '<dt>Dress code</dt><dd>' + esc(d.dress_code) + '</dd>';
    if (meeting && d.meeting_id) html += '<dt>Meeting ID</dt><dd>' + esc(d.meeting_id) + '</dd>';
    if (meeting && d.passcode) html += '<dt>Passcode</dt><dd><code>' + esc(d.passcode) + '</code></dd>';
    html += '</dl>';
    if (d.notes) html += '<div class="tk-notes">' + esc(d.notes) + '</div>';
    if (cancelled) html += '<div class="tk-status is-warn">This ' + (meeting ? 'meeting' : 'event') + ' has been cancelled.</div>';
    else if (data.checked_in_at) html += '<div class="tk-status is-in">✓ Checked in at ' + esc(fmtTime(data.checked_in_at)) + '</div>';
    else if (!meeting) html += '<div class="tk-status is-info">Show this at the door. Turn your screen brightness up.</div>';

    if (!cancelled) {
      html += '<div class="tk-actions">';
      var url = safeUrl(d.meeting_url);
      if (meeting && url) html += '<a class="btn btn-primary" href="' + esc(url) + '" target="_blank" rel="noopener">Join the meeting</a>';
      if (d.starts_at) html += '<button type="button" class="btn btn-outline" data-tk-ics>Add to calendar</button><a class="btn btn-outline" href="' + esc(googleLink(d)) + '" target="_blank" rel="noopener">Google Calendar</a>';
      if (!meeting) html += '<button type="button" class="btn btn-outline" data-tk-print>Print</button>';
      html += '</div>';
    }
    if (data.can_check_in && !cancelled && !isTest) {
      html += '<div class="tk-staff"><p class="em-label">Committee: door check-in</p>' +
        (data.checked_in_at ? '<button type="button" class="btn btn-outline" data-tk-undo>Undo check-in</button>' : '<button type="button" class="btn btn-primary" data-tk-checkin>Check in ' + esc(String(data.name || '').split(' ')[0]) + '</button>') +
        (staffNote ? '<p class="tk-staff-result ' + staffNote.cls + '">' + staffNote.html + '</p>' : '') + '</div>';
    }
    html += '</div></article>';
    html += '<p class="tk-help">' + (meeting ? '' : 'This ticket is yours alone. ') + 'Questions? Email <a href="mailto:acms@lincolnsu.com">acms@lincolnsu.com</a>.' +
      (!data.can_check_in && !meeting && !isTest ? '<br><a href="login.html?next=' + encodeURIComponent('ticket.html?t=' + token) + '">Committee: sign in to check people in</a>' : '') + '</p>';
    root.innerHTML = html + '</div>';
  }

  root.addEventListener('click', function (e) {
    if (e.target.closest('[data-tk-ics]')) { downloadIcs(); return; }
    if (e.target.closest('[data-tk-print]')) { window.print(); return; }
    var undo = !!e.target.closest('[data-tk-undo]');
    if (!undo && !e.target.closest('[data-tk-checkin]')) return;
    var btn = e.target.closest('button'); btn.disabled = true; btn.textContent = 'One moment…';
    supabaseClient.rpc('email_ticket_check_in', { p_token: token, p_undo: undo }).then(function (r) {
      if (r.error) { render({ cls: 'is-bad', html: esc(r.error.message) }); return; }
      var res = r.data || {};
      data.checked_in_at = res.checked_in_at;
      if (undo) render({ cls: '', html: 'Check-in undone.' });
      else if (res.already) { if (navigator.vibrate) navigator.vibrate([80, 60, 80]); render({ cls: 'is-bad', html: 'Already used: checked in at ' + esc(fmtTime(res.was)) + '.' }); }
      else { if (navigator.vibrate) navigator.vibrate(60); render({ cls: 'is-ok', html: '✓ Welcome, ' + esc(res.name || '') + '!' }); }
    });
  });

  if (isTest) {
    var now = new Date(Date.now() + 7 * 86400000); now.setMinutes(0, 0, 0);
    data = { kind: 'ticket', name: 'Alex Member', code: 'TEST-0000', details: { title: 'Sample event', starts_at: now.toISOString(), ends_at: new Date(now.getTime() + 3 * 3600000).toISOString(), venue: 'Venue', ticket_type: 'Your ticket' } };
    render();
    return;
  }
  if (!/^[0-9a-f-]{36}$/i.test(token)) { message('Ticket not found', 'This link isn\'t complete. Open it again from your email, or email <a href="mailto:acms@lincolnsu.com">acms@lincolnsu.com</a>.'); return; }
  if (typeof supabaseClient === 'undefined' || !supabaseClient) { message('Can\'t load your ticket', 'Please try again in a moment.'); return; }
  supabaseClient.rpc('email_ticket', { p_token: token }).then(function (r) {
    if (r.error) { message('Can\'t load your ticket', 'Please try again in a moment. If it keeps happening, email <a href="mailto:acms@lincolnsu.com">acms@lincolnsu.com</a>.'); return; }
    if (!r.data) { message('Ticket not found', 'This link isn\'t valid. Open it again from your email, or email <a href="mailto:acms@lincolnsu.com">acms@lincolnsu.com</a>.'); return; }
    data = r.data;
    document.title = (data.details && data.details.title ? data.details.title + ' - ' : '') + (data.kind === 'meeting' ? 'Meeting' : 'Your ticket') + ' - LACMS';
    render();
    if (window.location.hash === '#calendar') { setTimeout(downloadIcs, 300); }
  }, function () { message('Can\'t load your ticket', 'Please check your connection and try again.'); });
})();
