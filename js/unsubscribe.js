// unsubscribe.html: the "Unsubscribe from society updates" link at the bottom of every LACMS email
// (migration 139). The private link (?t=<token>) is the key, so no sign-in is needed. Nothing
// happens until the person presses the button, so an email scanner opening the link can't
// unsubscribe anyone. Email apps' own one-click "Unsubscribe" button goes to the email-hooks
// function instead.
(function () {
  'use strict';
  var root = document.getElementById('unsub-root');
  if (!root) return;
  var token = '';
  try { token = new URLSearchParams(window.location.search).get('t') || ''; } catch (e) { /* ignore */ }

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function box(inner) { root.innerHTML = '<div class="tk-wrap"><article class="tk-card"><div class="tk-band"></div><div class="tk-top">' + inner + '</div></article></div>'; }

  function show(info, justChanged) {
    if (info.unsubscribed) {
      box('<div class="tk-kicker">Email preferences</div><h1 class="tk-title">' + (justChanged ? 'You\'re unsubscribed' : 'You\'re already unsubscribed') + '</h1>' +
        '<p>' + esc(info.email) + ' won\'t get LACMS society updates any more (news, events, opportunities).</p>' +
        '<p class="tk-when">You\'ll still get essential emails: about your account or membership, your safety, or an event you have a ticket for.</p>' +
        '<div class="tk-actions"><button type="button" class="btn btn-outline" data-resub>I changed my mind, resubscribe</button><a class="btn btn-outline" href="index.html">LACMS website</a></div>');
    } else {
      box('<div class="tk-kicker">Email preferences</div><h1 class="tk-title">' + (justChanged ? 'Welcome back' : 'Unsubscribe from society updates?') + '</h1>' +
        (justChanged ? '<p>' + esc(info.email) + ' will get LACMS society updates again.</p><div class="tk-actions"><a class="btn btn-primary" href="index.html">LACMS website</a></div>'
          : '<p>' + esc(info.email) + ' will stop getting LACMS news, events and opportunities. Essential emails about your account, your safety or an event you are attending still come.</p>' +
            '<div class="tk-actions"><button type="button" class="btn btn-primary" data-unsub>Unsubscribe</button><a class="btn btn-outline" href="index.html">Keep getting updates</a></div>') +
        '<p class="tk-help" style="text-align:left;">Members can also change this any time in <a href="member-hub.html#my-privacy">My data &amp; privacy</a>.</p>');
    }
  }
  function fail(msg) { box('<h1 class="tk-title">Something went wrong</h1><p>' + msg + '</p><p>You can always email <a href="mailto:acms@lincolnsu.com?subject=Unsubscribe">acms@lincolnsu.com</a> and we will take you off the list.</p>'); }

  root.addEventListener('click', function (e) {
    var on = !!e.target.closest('[data-unsub]'), off = !!e.target.closest('[data-resub]');
    if (!on && !off) return;
    var btn = e.target.closest('button'); btn.disabled = true; btn.textContent = 'One moment…';
    if (token === 'test') { show({ email: 'you***@example.com', unsubscribed: on }, true); return; }
    supabaseClient.rpc('email_unsubscribe', { p_token: token, p_unsubscribe: on }).then(function (r) {
      if (r.error || !r.data) { fail(esc((r.error && r.error.message) || 'This link isn\'t valid.')); return; }
      show(r.data, true);
    }, function () { fail('Please check your connection and try again.'); });
  });

  if (token === 'test') { show({ email: 'you***@example.com', unsubscribed: false }); return; }
  if (!/^[0-9a-f-]{36}$/i.test(token)) { fail('This link isn\'t complete. Open it again from the email.'); return; }
  if (typeof supabaseClient === 'undefined' || !supabaseClient) { fail('Please try again in a moment.'); return; }
  supabaseClient.rpc('email_unsubscribe_info', { p_token: token }).then(function (r) {
    if (r.error || !r.data) { fail('This link isn\'t valid any more.'); return; }
    show(r.data);
  }, function () { fail('Please check your connection and try again.'); });
})();
