// Supabase Edge Function: sankofa-interviews-email
//
// Emails for Sankofa Interview Mentorship, the LACMS medicine interview mentorship programme (sankofa-interviews.html).
//   * welcome  - right after an applicant registers: their private portal link. If they are under 18,
//                their parent or guardian gets a short note saying they have joined and how to reach us.
//   * resend   - "Lost your link?": a NEW private link to the address on file (the old link stops working).
//   * matched  - a coordinator has matched an applicant with a mentor (only coordinators can send this).
// Sent through Resend, the same as every other LACMS email.
//
// ---------------------------------------------------------------------
// Deploying this (no command line needed):
//   1. Supabase Dashboard -> Edge Functions -> Deploy a new function.
//   2. Name it exactly "sankofa-interviews-email" (the Sankofa Interview Mentorship pages call it by this name).
//   3. Paste this whole file in as its source, turn OFF "Verify JWT" (applicants have no account), then Deploy.
//   4. It uses the shared RESEND_API_KEY and RESEND_FROM_EMAIL secrets. Nothing new to add.
//   5. Needs db/migrations/154-sankofa-interview-mentorship.sql.
// ---------------------------------------------------------------------
//
// What it will and won't do: it only ever emails the address stored with the application (never an address the
// browser sends), "welcome" needs the applicant's own private token, "resend" always answers the same way whether
// or not the address is registered (so it can't be used to find out who has applied), and each application can get
// at most one email every 10 minutes from "resend".

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')!;
const RESEND_FROM_EMAIL = Deno.env.get('RESEND_FROM_EMAIL') || 'LACMS <onboarding@resend.dev>';
const REPLY_TO = 'acms@lincolnsu.com';
const SITE = 'https://lincolnacms.uk';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const GOLD = '#d4a62b';
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
const LOGO_URL = SITE + '/Media/ACMS%20Branding/logo.png';
const H1 = 'font-family:' + SERIF + '; font-size:22px; font-weight:400; color:#f5f1e6; margin:8px 0 4px;';
const MUTED = 'color:#b5b0a3;';
const LINK = 'color:' + GOLD + '; text-decoration:underline;';

function button(href: string, label: string) {
  return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 24px 0;"><tr><td style="border-radius:8px; background:' + GOLD + ';">' +
    '<a href="' + href + '" style="display:inline-block; padding:12px 24px; font-family:' + SANS + '; font-size:15px; font-weight:700; color:#1a1500; text-decoration:none; border-radius:8px;">' + label + '</a>' +
    '</td></tr></table>';
}

function shell(preheader: string, body: string) {
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>' +
    '<body style="margin:0; padding:0; background:#0a0a0c;">' +
    '<div style="display:none; max-height:0; overflow:hidden; opacity:0;">' + esc(preheader) + '</div>' +
    '<div style="padding: 32px 16px; font-family:' + SANS + ';">' +
    '<div style="max-width:480px; margin:0 auto; background:#141414; border-radius:14px; overflow:hidden; border:1px solid rgba(212,166,43,0.3);">' +
    '<div style="height:5px; background:linear-gradient(90deg, #d4a62b 0%, #d4a62b 33%, #1e7a46 33%, #1e7a46 66%, #c1272d 66%, #c1272d 100%);"></div>' +
    '<div style="padding:32px 32px 4px; text-align:center;">' +
    '<img src="' + LOGO_URL + '" width="56" height="56" alt="LACMS" style="border-radius:50%; display:inline-block;">' +
    '<div style="margin-top:12px; color:' + GOLD + '; font-weight:700; letter-spacing:0.08em; font-size:13px; text-transform:uppercase;">Sankofa Interview Mentorship</div>' +
    '<div style="color:#837e73; font-size:11px; margin-top:2px;">Medicine interview mentorship from LACMS</div>' +
    '</div>' +
    '<div style="padding:12px 32px 8px; color:#f5f1e6; font-size:15px; line-height:1.65;">' + body + '</div>' +
    '<div style="padding:20px 32px 28px; border-top:1px solid rgba(255,255,255,0.08); margin-top:12px; text-align:center; font-size:12px; color:#837e73;">' +
    'Sent by LACMS (Lincoln African Caribbean Medical Society), a student society of the University of Lincoln Students\' Union. ' +
    'Questions? Email <a href="mailto:' + REPLY_TO + '" style="color:' + GOLD + '; text-decoration:none;">' + REPLY_TO + '</a>.<br>' +
    'You\'re getting this because this address was used to register for Sankofa Interview Mentorship. ' +
    '<a href="' + SITE + '/sankofa-interviews.html#privacy" style="' + LINK + '">How we use your data</a><br>' +
    'Lincoln Students\' Union, Brayford Pool, Lincoln, LN6 7TS</div>' +
    '</div></div></body></html>';
}

function portalEmail(first: string, link: string, isNew: boolean) {
  return {
    subject: isNew ? 'Your Sankofa Interview Mentorship portal link' : 'Your new Sankofa Interview Mentorship link',
    html: shell('Your private link to Sankofa Interview Mentorship',
      '<h1 style="' + H1 + '">' + (isNew ? 'Welcome, ' + esc(first) : 'Here\'s your new link, ' + esc(first)) + '</h1>' +
      '<p style="' + MUTED + '">' + (isNew
        ? 'Thank you for registering for Sankofa Interview Mentorship. Our team reads every registration, prioritising applicants whose interviews are soonest, and will match you with a mentor as soon as we can.'
        : 'You asked for a new link to your Sankofa Interview Mentorship portal. Your old link has stopped working.') + '</p>' +
      button(link, 'Open my portal') +
      '<p style="' + MUTED + ' font-size:13px;">This link is private to you. Anyone with it can see your details, so please don\'t share it. ' +
      'Bookmark it, or come back to this email. If you lose it, ask for a new one on <a href="' + SITE + '/sankofa-interviews.html#lost-link" style="' + LINK + '">the Sankofa Interview Mentorship page</a>.</p>' +
      (isNew ? '<p style="' + MUTED + ' font-size:13px;">In your portal you can add interview dates as invitations arrive, book group mock MMIs, work through the prep checklist and practise with timed stations.</p>' : '')
    )
  };
}

function guardianEmail(guardian: string, first: string) {
  return {
    subject: esc(first) + ' has joined Sankofa Interview Mentorship',
    html: shell('About Sankofa Interview Mentorship',
      '<h1 style="' + H1 + '">Hello ' + esc(guardian) + '</h1>' +
      '<p style="' + MUTED + '">' + esc(first) + ' has registered for Sankofa Interview Mentorship, a free medicine interview mentorship programme run by LACMS, the Lincoln African Caribbean Medical Society at the University of Lincoln. They gave your name as their parent or guardian.</p>' +
      '<p style="' + MUTED + '">Sankofa Interview Mentorship offers group mock interviews, workshops and 1 to 1 practice with volunteer medical students. Sessions take place online at arranged times.</p>' +
      '<p style="' + MUTED + '">You can read how the programme works, including how we look after young people, on <a href="' + SITE + '/sankofa-interviews.html#safeguarding" style="' + LINK + '">the programme page</a>. ' +
      'If you have any questions or concerns, or did not expect this email, please email us at <a href="mailto:' + REPLY_TO + '" style="' + LINK + '">' + REPLY_TO + '</a>.</p>'
    )
  };
}

function matchedEmail(first: string, mentor: string) {
  return {
    subject: 'You\'ve been matched with an Sankofa Interview Mentorship mentor',
    html: shell('Meet your mentor',
      '<h1 style="' + H1 + '">Good news, ' + esc(first) + '</h1>' +
      '<p style="' + MUTED + '">You\'ve been matched with <strong style="color:#f5f1e6;">' + esc(mentor) + '</strong>, a LACMS medical student who will help you prepare.</p>' +
      '<p style="' + MUTED + '">Open your portal with the link from your welcome email to meet your mentor and book a 1 to 1 time that suits you.</p>' +
      button(SITE + '/sankofa-interviews.html#lost-link', 'Lost your link? Get a new one')
    )
  };
}

async function send(to: string, mail: { subject: string; html: string }) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: RESEND_FROM_EMAIL, to, reply_to: REPLY_TO, subject: mail.subject, html: mail.html })
  });
  if (!r.ok) throw new Error('Resend error: ' + (await r.text()).slice(0, 300));
}

const portalLink = (token: string) => SITE + '/sankofa-interviews-portal.html#' + encodeURIComponent(token);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

    if (body.action === 'welcome') {
      const token = String(body.token || '');
      const { data: a } = await admin.rpc('si_service_lookup', { p_token: token });
      if (!a) return json({ error: 'Not found' }, 404);
      // Only straight after registering: a welcome is sent once.
      if (a.last_email_at) return json({ ok: true, skipped: 'already sent' });
      await send(a.email, portalEmail(a.first_name, portalLink(token), true));
      let guardian = false;
      if (a.guardian_email && !a.guardian_notified_at) {
        try { await send(a.guardian_email, guardianEmail(a.guardian_name || 'there', a.first_name)); guardian = true; } catch (_) { /* the applicant's email matters most */ }
      }
      await admin.rpc('si_service_mark', { p_id: a.id, p_guardian: guardian });
      return json({ ok: true });
    }

    if (body.action === 'resend') {
      const email = String(body.email || '').trim().slice(0, 200);
      if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        const { data: r } = await admin.rpc('si_service_rotate', { p_email: email });
        if (r && r.token) await send(r.email, portalEmail(r.first_name, portalLink(r.token), false));
      }
      // Same answer either way.
      return json({ ok: true });
    }

    if (body.action === 'matched') {
      const auth = req.headers.get('Authorization') || '';
      const asUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
      const { data: isAdmin } = await asUser.rpc('si_is_admin');
      if (isAdmin !== true) return json({ error: 'Only coordinators can send this' }, 403);
      const { data: a } = await admin.rpc('si_service_applicant', { p_id: String(body.applicant_id || '') });
      if (!a || !a.mentor) return json({ error: 'Not matched' }, 400);
      await send(a.email, matchedEmail(a.first_name, a.mentor));
      return json({ ok: true });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
