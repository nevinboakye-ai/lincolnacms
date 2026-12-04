// Supabase Edge Function: send-campaign
//
// Sends everything written in Dashboard > Email (migration 139): plain messages, event tickets
// and online meeting invitations, to any group of people, now or at a time you choose.
//
//   action "preview"  -> { subject, html } exactly as one person would get it (nothing is sent)
//   action "test"     -> sends that preview to you (and up to two more addresses), marked [Test]
//   action "send"     -> starts (or carries on) sending one email to everyone queued for it
//   action "tick"     -> sends anything scheduled whose time has come (the Email page calls this
//                        when it opens, so scheduled emails go even without the scheduler below)
//   action "cron"     -> the same, from Supabase Cron, with the x-cron-secret header
//
// Each person gets their own email: their name and details filled in, their own ticket code or
// meeting details, a calendar invitation (.ics) that Gmail and Outlook show as "Add to calendar",
// and their own unsubscribe link. Nobody sees anyone else's address.
//
// Sending is done here, on the server, not in the browser: closing the page doesn't stop a send.
// It works through the list in chunks; if a very long list takes more than about 100 seconds the
// rest is picked up by the next call (the page calls again while it is open, and the scheduler
// every minute). Two senders running at once never send the same email twice (see
// email_claim_recipients in migration 139, and Resend's idempotency key).
//
// ---------------------------------------------------------------------
// Deploying (README-members-setup.md, section 190):
//   Supabase Dashboard -> Edge Functions -> Deploy a new function, name it exactly "send-campaign",
//   paste this file, Deploy. Secrets (Edge Functions -> Secrets):
//     RESEND_API_KEY     already set for send-account-email
//     RESEND_FROM_EMAIL  already set, e.g. "LACMS <hello@lincolnacms.uk>"
//     SITE_URL           optional, defaults to https://lincolnacms.uk
//     EMAIL_CRON_SECRET  optional: any long random text, only needed for the scheduler
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// ---------------------------------------------------------------------

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') || '';
const RESEND_FROM_EMAIL = Deno.env.get('RESEND_FROM_EMAIL') || 'LACMS <onboarding@resend.dev>';
const SITE_URL = (Deno.env.get('SITE_URL') || 'https://lincolnacms.uk').replace(/\/+$/, '');
const CRON_SECRET = Deno.env.get('EMAIL_CRON_SECRET') || '';
const FUNCTIONS_URL = SUPABASE_URL.replace(/\/+$/, '') + '/functions/v1';

const REPLY_TO = 'acms@lincolnsu.com';
const ORGANIZER = 'acms@lincolnsu.com';
const TZ = 'Europe/London';
const TIME_BUDGET_MS = 100_000;
const SINGLE_GAP_MS = 120;     // Resend allows 10 requests a second per team; this stays well under it
const BATCH_SIZE = 50;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------
type Kind = 'message' | 'ticket' | 'meeting';
interface Details {
  title?: string; starts_at?: string; ends_at?: string; all_day?: boolean;
  venue?: string; address?: string; ticket_type?: string; admits?: number; dress_code?: string; notes?: string;
  event_slug?: string; meeting_url?: string; platform?: string; meeting_id?: string; passcode?: string;
  calendar?: boolean;
  // An update to (or cancellation of) an earlier ticket / invitation: the calendar entry it replaces.
  calendar_uid?: string; cancelled?: boolean;
}
interface Campaign {
  id: string; kind: Kind; status: string; subject: string; preheader?: string | null; body: string;
  from_name?: string | null; essential: boolean; details: Details; send_at?: string | null;
  calendar_sequence?: number; started_at?: string | null;
}
interface Recipient {
  id: string; campaign_id: string; email: string; name: string | null; kind?: string | null;
  merge: Record<string, string>; token: string; ticket_code?: string | null; status: string; attempts?: number;
}

// ---------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------
function esc(s: unknown) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function safeUrl(u: string) {
  const t = String(u || '').trim();
  return /^https?:\/\/[^\s<>"']+$/i.test(t) ? t : '';
}
// "Dr Ada Okoye" -> "Dr Okoye", anyone else by first name.
function greetName(name: string) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length > 1 && /^(dr|prof|professor)\.?$/i.test(parts[0])) return parts[0] + ' ' + parts[parts.length - 1];
  return parts[0] || 'there';
}

function fmtDate(iso?: string, allDay = false) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: allDay ? 'UTC' : TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}
function fmtTime(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }).format(d).replace(/\s/g, '').toLowerCase().replace(/^(12|0):00am$/, 'midnight');
}
function whenLine(d: Details) {
  if (!d.starts_at) return '';
  if (d.all_day) return fmtDate(d.starts_at, true);
  const start = fmtTime(d.starts_at), end = d.ends_at ? fmtTime(d.ends_at) : '';
  // An evening that runs past midnight (a gala until 1am) still reads as one evening.
  const short = d.ends_at && new Date(d.ends_at).getTime() - new Date(d.starts_at).getTime() < 20 * 3600 * 1000;
  if (d.ends_at && !short) return fmtDate(d.starts_at) + ', ' + start + ' to ' + fmtDate(d.ends_at) + ', ' + end;
  return fmtDate(d.starts_at) + ', ' + start + (end ? ' to ' + end : '');
}
function platformName(d: Details) {
  if (d.platform && d.platform !== 'auto') return d.platform;
  const u = String(d.meeting_url || '').toLowerCase();
  if (u.includes('teams.microsoft') || u.includes('teams.live')) return 'Microsoft Teams';
  if (u.includes('zoom.us')) return 'Zoom';
  if (u.includes('meet.google')) return 'Google Meet';
  if (u.includes('webex')) return 'Webex';
  return 'Online';
}

// The values a message can use: {first_name}, {name}, {course}, {event}, {ticket_code} ...
function mergeValues(c: Campaign, r: Recipient, ticketUrl: string): Record<string, string> {
  const d = c.details || {};
  const m = r.merge || {};
  return {
    first_name: greetName(r.name || ''),
    name: r.name || '',
    email: r.email,
    course: m.course || 'your course',
    year: m.year || '',
    phase: m.phase || 'this phase',
    circle: m.circle || 'your Circle',
    role: m.role || '',
    event: d.title || m.event || '[event name]',
    date: d.starts_at ? (d.all_day ? fmtDate(d.starts_at, true) : fmtDate(d.starts_at)) : '[date]',
    time: d.starts_at && !d.all_day ? fmtTime(d.starts_at) : '',
    venue: d.venue || (c.kind === 'meeting' ? platformName(d) : '[venue]'),
    ticket_code: r.ticket_code || '',
    ticket_link: ticketUrl,
    meeting_link: safeUrl(d.meeting_url || '') || '[meeting link]',
    passcode: d.passcode || '',
    feedback_link: m.feedback_link || '[feedback link]'
  };
}
function fill(text: string, vals: Record<string, string>) {
  return String(text || '').replace(/\{([a-z_]+)\}/gi, (whole, key: string) => {
    const k = key.toLowerCase();
    return Object.prototype.hasOwnProperty.call(vals, k) ? vals[k] : whole;
  });
}

// ---------------------------------------------------------------------
// Formatting. What the committee types is plain text with a few simple marks:
//   # Heading   ## Smaller heading   - bullet   1. numbered   > highlighted note   --- line
//   **bold**  *italic*  [words](https://link)  [button: Words](https://link) on its own line
// Everything is escaped first, so nothing typed can ever become markup. The same rules are used
// for the preview on the page (js/email-centre.js asks this function for the preview).
// ---------------------------------------------------------------------
const GOLD = '#d4a62b';
// Single quotes inside: these go inside style="..." attributes.
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
const LOGO_URL = SITE_URL + '/Media/ACMS%20Branding/logo.png';
const P = 'margin:0 0 14px;';

function button(href: string, label: string, secondary = false) {
  const bg = secondary ? 'transparent' : GOLD;
  const color = secondary ? GOLD : '#1a1500';
  const border = secondary ? 'border:1px solid ' + GOLD + ';' : '';
  return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;"><tr><td style="border-radius:8px; background:' + bg + ';' + border + '">' +
    '<a href="' + esc(href) + '" style="display:inline-block; padding:12px 24px; font-family:' + SANS + '; font-size:15px; font-weight:700; color:' + color + '; text-decoration:none; border-radius:8px;">' + esc(label) + '</a>' +
    '</td></tr></table>';
}

function inline(escaped: string) {
  // links written as [words](url) - the url is already escaped, so only &amp; can appear in it
  let out = escaped.replace(/\[([^\]\n]{1,120})\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) =>
    '<a href="' + url + '" style="color:' + GOLD + '; text-decoration:underline;">' + label + '</a>');
  // bare links (not ones already inside an href)
  out = out.replace(/(^|[^"'>=])(https?:\/\/[^\s<]+)/g, (_m, pre: string, url: string) => {
    const trail = (/[.,;:!?)\]]+$/.exec(url) || [''])[0];
    const u = trail ? url.slice(0, url.length - trail.length) : url;
    return pre + '<a href="' + u + '" style="color:' + GOLD + '; text-decoration:underline; word-break:break-all;">' + u + '</a>' + trail;
  });
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  return out;
}

export function formatBody(text: string) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let para: string[] = [];
  let list: { type: 'ul' | 'ol'; items: string[] } | null = null;
  const flushPara = () => {
    if (para.length) out.push('<p style="' + P + '">' + para.map((l) => inline(esc(l))).join('<br>') + '</p>');
    para = [];
  };
  const flushList = () => {
    if (list) {
      out.push('<' + list.type + ' style="margin:0 0 14px; padding-left:22px;">' + list.items.map((i) => '<li style="margin:0 0 6px;">' + inline(esc(i)) + '</li>').join('') + '</' + list.type + '>');
    }
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m: RegExpExecArray | null;
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if ((m = /^\s*\[button:\s*([^\]]{1,60})\]\((https?:\/\/[^\s)]+)\)\s*$/i.exec(line))) {
      flushPara(); flushList();
      out.push(button(m[2], m[1].trim()));
      continue;
    }
    if ((m = /^(#{1,2})\s+(.+)$/.exec(line))) {
      flushPara(); flushList();
      out.push(m[1].length === 1
        ? '<h1 style="font-family:' + SERIF + '; font-size:24px; line-height:1.25; font-weight:400; color:#f5f1e6; margin:10px 0 10px;">' + inline(esc(m[2])) + '</h1>'
        : '<h2 style="font-family:' + SANS + '; font-size:16px; font-weight:700; color:' + GOLD + '; margin:18px 0 8px; letter-spacing:0.02em;">' + inline(esc(m[2])) + '</h2>');
      continue;
    }
    if (/^\s*(-{3,}|_{3,})\s*$/.test(line)) {
      flushPara(); flushList();
      out.push('<hr style="border:0; border-top:1px solid rgba(255,255,255,0.12); margin:20px 0;">');
      continue;
    }
    if ((m = /^\s*>\s?(.*)$/.exec(line))) {
      flushPara(); flushList();
      out.push('<div style="margin:0 0 14px; padding:12px 16px; border-left:3px solid ' + GOLD + '; background:rgba(212,166,43,0.08); border-radius:4px;">' + inline(esc(m[1])) + '</div>');
      continue;
    }
    if ((m = /^\s*[-*•]\s+(.+)$/.exec(line))) {
      flushPara();
      if (!list || list.type !== 'ul') { flushList(); list = { type: 'ul', items: [] }; }
      list.items.push(m[1]);
      continue;
    }
    if ((m = /^\s*\d{1,2}[.)]\s+(.+)$/.exec(line))) {
      flushPara();
      if (!list || list.type !== 'ol') { flushList(); list = { type: 'ol', items: [] }; }
      list.items.push(m[1]);
      continue;
    }
    flushList();
    para.push(line.trim());
  }
  flushPara(); flushList();
  return out.join('');
}

function toPlainText(text: string) {
  return String(text || '')
    .replace(/^\s*\[button:\s*([^\]]+)\]\((https?:\/\/[^\s)]+)\)\s*$/gim, '$1: $2')
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/^#{1,2}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '');
}

// ---------------------------------------------------------------------
// The ticket and meeting cards
// ---------------------------------------------------------------------
function row(label: string, value: string) {
  if (!value) return '';
  return '<tr><td style="padding:4px 12px 4px 0; color:#837e73; font-size:12px; text-transform:uppercase; letter-spacing:0.06em; vertical-align:top; white-space:nowrap;">' + esc(label) + '</td>' +
    '<td style="padding:4px 0; color:#f5f1e6; font-size:14px;">' + value + '</td></tr>';
}

function calendarLinks(c: Campaign, r: Recipient, pageUrl: string) {
  const d = c.details || {};
  if (!d.starts_at) return '';
  const start = new Date(d.starts_at);
  const end = d.ends_at ? new Date(d.ends_at) : new Date(start.getTime() + 60 * 60 * 1000);
  const z = (x: Date) => x.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const where = c.kind === 'meeting' ? (safeUrl(d.meeting_url || '') || platformName(d)) : [d.venue, d.address].filter(Boolean).join(', ');
  const about = (c.kind === 'meeting' ? 'Join: ' + (safeUrl(d.meeting_url || '') || '') + (d.passcode ? '\nPasscode: ' + d.passcode : '') + '\n\n' : '') +
    (c.kind === 'ticket' && r.ticket_code ? 'Your ticket: ' + pageUrl + ' (code ' + r.ticket_code + ')\n\n' : '') + (d.notes || '');
  const g = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(d.title || c.subject) +
    '&dates=' + (d.all_day ? d.starts_at.slice(0, 10).replace(/-/g, '') + '/' + new Date(new Date(d.starts_at.slice(0, 10) + 'T00:00:00Z').getTime() + 86400000).toISOString().slice(0, 10).replace(/-/g, '') : z(start) + '/' + z(end)) +
    '&details=' + encodeURIComponent(about) + '&location=' + encodeURIComponent(where);
  const o = 'https://outlook.office.com/calendar/0/deeplink/compose?path=%2Fcalendar%2Faction%2Fcompose&rru=addevent&subject=' + encodeURIComponent(d.title || c.subject) +
    '&startdt=' + encodeURIComponent(start.toISOString()) + '&enddt=' + encodeURIComponent(end.toISOString()) +
    (d.all_day ? '&allday=true' : '') + '&body=' + encodeURIComponent(about) + '&location=' + encodeURIComponent(where);
  const link = (href: string, label: string) => '<a href="' + esc(href) + '" style="color:' + GOLD + '; text-decoration:none; font-weight:600;">' + label + '</a>';
  return '<p style="margin:10px 0 0; font-size:13px; color:#b5b0a3;">Add to calendar: ' + link(g, 'Google') + ' &middot; ' + link(o, 'Outlook') + ' &middot; ' + link(pageUrl + '#calendar', 'Apple / other') + '</p>';
}

function cancelledCard(c: Campaign) {
  const d = c.details || {};
  return '<div style="margin:22px 0; padding:16px 20px; border:1px solid rgba(193,39,45,0.6); border-radius:14px; background:rgba(193,39,45,0.08);">' +
    '<div style="color:#e5676c; font-size:11px; font-weight:700; letter-spacing:0.14em; text-transform:uppercase;">Cancelled</div>' +
    '<div style="font-family:' + SERIF + '; color:#f5f1e6; font-size:20px; margin-top:4px;">' + esc(d.title || c.subject) + '</div>' +
    '<div style="color:#b5b0a3; font-size:14px; margin-top:4px; text-decoration:line-through;">' + esc(whenLine(d)) + '</div>' +
    '<div style="color:#b5b0a3; font-size:13px; margin-top:8px;">It has been taken out of your calendar if you added it.</div></div>';
}

function ticketCard(c: Campaign, r: Recipient, pageUrl: string, test: boolean) {
  const d = c.details || {};
  const qr = test ? '' : FUNCTIONS_URL + '/email-hooks?qr=' + encodeURIComponent(r.token);
  const where = [d.venue, d.address].filter(Boolean).map(esc).join('<br>');
  return '<div style="margin:22px 0; border:1px solid rgba(212,166,43,0.45); border-radius:14px; overflow:hidden; background:#0f0f10;">' +
    '<div style="padding:14px 20px; background:linear-gradient(90deg, rgba(212,166,43,0.22), rgba(212,166,43,0.05)); border-bottom:1px dashed rgba(212,166,43,0.45);">' +
    '<div style="color:' + GOLD + '; font-size:11px; font-weight:700; letter-spacing:0.14em; text-transform:uppercase;">' + esc(d.ticket_type || 'Your ticket') + '</div>' +
    '<div style="font-family:' + SERIF + '; color:#f5f1e6; font-size:22px; line-height:1.25; margin-top:4px;">' + esc(d.title || c.subject) + '</div></div>' +
    '<div style="padding:16px 20px;">' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%; font-family:' + SANS + ';">' +
    row('Name', esc(r.name || r.email)) + row('When', esc(whenLine(d))) + row('Where', where) +
    row('Admits', d.admits && d.admits > 1 ? esc(d.admits + ' people') : '') + row('Dress code', esc(d.dress_code || '')) +
    '</table>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%; margin-top:14px;"><tr>' +
    (qr ? '<td style="width:132px; vertical-align:middle; padding-right:16px;"><img src="' + esc(qr) + '" width="120" height="120" alt="Ticket QR code" style="display:block; width:120px; height:120px; border-radius:8px; background:#ffffff;"></td>' : '') +
    '<td style="vertical-align:middle;"><div style="color:#837e73; font-size:11px; letter-spacing:0.1em; text-transform:uppercase;">Ticket code</div>' +
    '<div style="font-family:Menlo, Consolas, monospace; font-size:24px; font-weight:700; color:#f5f1e6; letter-spacing:0.12em; margin-top:2px;">' + esc(r.ticket_code || 'TEST-0000') + '</div>' +
    '<div style="color:#837e73; font-size:12px; margin-top:4px;">Show the QR code or this code at the door. It is yours alone, please don\'t share it.</div></td>' +
    '</tr></table>' +
    button(pageUrl, 'Open your ticket') + calendarLinks(c, r, pageUrl) +
    '</div></div>';
}

function meetingCard(c: Campaign, r: Recipient, pageUrl: string) {
  const d = c.details || {};
  const url = safeUrl(d.meeting_url || '');
  return '<div style="margin:22px 0; border:1px solid rgba(212,166,43,0.45); border-radius:14px; overflow:hidden; background:#0f0f10;">' +
    '<div style="padding:14px 20px; border-bottom:1px solid rgba(255,255,255,0.08);">' +
    '<div style="color:' + GOLD + '; font-size:11px; font-weight:700; letter-spacing:0.14em; text-transform:uppercase;">' + esc(platformName(d)) + ' meeting</div>' +
    '<div style="font-family:' + SERIF + '; color:#f5f1e6; font-size:22px; line-height:1.25; margin-top:4px;">' + esc(d.title || c.subject) + '</div></div>' +
    '<div style="padding:16px 20px;">' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%; font-family:' + SANS + ';">' +
    row('When', esc(whenLine(d)) + (d.starts_at && !d.all_day ? ' <span style="color:#837e73;">(UK time)</span>' : '')) +
    row('Meeting ID', esc(d.meeting_id || '')) + row('Passcode', d.passcode ? '<span style="font-family:Menlo, Consolas, monospace;">' + esc(d.passcode) + '</span>' : '') +
    '</table>' +
    (url ? button(url, 'Join the meeting') + '<p style="margin:0; font-size:12px; color:#837e73; word-break:break-all;">Or copy this link: ' + esc(url) + '</p>' : '') +
    calendarLinks(c, r, pageUrl) +
    '</div></div>';
}

// ---------------------------------------------------------------------
// The whole email
// ---------------------------------------------------------------------
function shell(preheader: string, bodyHtml: string, footerExtra: string) {
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="dark light"><title></title></head>' +
    '<body style="margin:0; padding:0; background:#0a0a0c;">' +
    '<div style="display:none; max-height:0; overflow:hidden; opacity:0; color:transparent;">' + esc(preheader) + '&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>' +
    '<div style="padding:32px 12px; font-family:' + SANS + ';">' +
    '<div style="max-width:560px; margin:0 auto; background:#141414; border-radius:14px; overflow:hidden; border:1px solid rgba(212,166,43,0.3);">' +
    '<div style="height:5px; background:linear-gradient(90deg, #d4a62b 0%, #d4a62b 33%, #1e7a46 33%, #1e7a46 66%, #c1272d 66%, #c1272d 100%);"></div>' +
    '<div style="padding:28px 28px 4px; text-align:center;">' +
    '<img src="' + LOGO_URL + '" width="52" height="52" alt="LACMS" style="border-radius:50%; display:inline-block;">' +
    '<div style="margin-top:10px; color:' + GOLD + '; font-weight:700; letter-spacing:0.08em; font-size:13px; text-transform:uppercase;">LACMS</div>' +
    '<div style="color:#837e73; font-size:11px; margin-top:2px;">Lincoln African Caribbean Medical Society</div>' +
    '</div>' +
    '<div style="padding:12px 28px 8px; color:#f5f1e6; font-size:15px; line-height:1.65;">' + bodyHtml + '</div>' +
    '<div style="padding:20px 28px 26px; border-top:1px solid rgba(255,255,255,0.08); margin-top:12px; text-align:center; font-size:12px; line-height:1.6; color:#837e73;">' +
    'Sent by LACMS, a student society of the University of Lincoln Students\' Union. Please don\'t reply to this address; email us at ' +
    '<a href="mailto:' + REPLY_TO + '" style="color:' + GOLD + '; text-decoration:none;">' + REPLY_TO + '</a> instead.<br>' +
    '<a href="' + SITE_URL + '/privacy.html" style="color:' + GOLD + ';">Privacy notice</a> &middot; <a href="' + SITE_URL + '/data-request.html" style="color:' + GOLD + ';">Your data rights</a>' +
    footerExtra + '<br>Lincoln Students\' Union, Brayford Pool, Lincoln, LN6 7TS</div>' +
    '</div></div></body></html>'
  );
}

interface Rendered { subject: string; html: string; text: string; headers: Record<string, string>; attachments: { filename: string; content: string; content_type: string }[]; }

function render(c: Campaign, r: Recipient, opts: { test?: boolean } = {}): Rendered {
  const test = !!opts.test;
  const pageUrl = SITE_URL + '/ticket.html?t=' + encodeURIComponent(test ? 'test' : r.token);
  const vals = mergeValues(c, r, pageUrl);
  const subject = fill(c.subject, vals).replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
  const body = fill(c.body, vals);
  let card = '';
  if (c.kind === 'ticket') card = ticketCard(c, r, pageUrl, test);
  if (c.kind === 'meeting') card = meetingCard(c, r, pageUrl);
  if (c.kind !== 'message' && (c.details || {}).cancelled) card = cancelledCard(c);
  let bodyHtml = formatBody(body);
  // {details} in the message puts the ticket / meeting card there; otherwise it goes after the message.
  const marker = /<p style="[^"]*">\{details\}<\/p>/i;
  if (card) bodyHtml = marker.test(bodyHtml) ? bodyHtml.replace(marker, card) : bodyHtml + card;
  else bodyHtml = bodyHtml.replace(marker, '');
  const unsubUrl = SITE_URL + '/unsubscribe.html?t=' + encodeURIComponent(test ? 'test' : r.token);
  const footer = c.essential
    ? '<br>This is an essential message about your account, membership, an event you are attending or your safety, so it is sent to everyone it concerns.'
    : '<br>You\'re getting this as a LACMS member or contact. <a href="' + unsubUrl + '" style="color:' + GOLD + ';">Unsubscribe from society updates</a>.';
  const html = shell(fill(c.preheader || '', vals) || subject, bodyHtml, footer);

  const d = c.details || {};
  let text = toPlainText(body).replace(/\{details\}/gi, '');
  if (c.kind === 'ticket') text += '\n\n' + (d.title || '') + '\n' + whenLine(d) + '\n' + [d.venue, d.address].filter(Boolean).join(', ') + '\nTicket code: ' + (r.ticket_code || 'TEST-0000') + '\nYour ticket: ' + pageUrl;
  if (c.kind === 'meeting') text += '\n\n' + (d.title || '') + '\n' + whenLine(d) + ' (UK time)\nJoin: ' + (safeUrl(d.meeting_url || '') || '') + (d.meeting_id ? '\nMeeting ID: ' + d.meeting_id : '') + (d.passcode ? '\nPasscode: ' + d.passcode : '');
  text += '\n\n--\nLACMS, Lincoln African Caribbean Medical Society. Email us at ' + REPLY_TO + '.' + (c.essential ? '' : '\nUnsubscribe from society updates: ' + unsubUrl);

  const headers: Record<string, string> = {};
  if (!c.essential && !test) {
    headers['List-Unsubscribe'] = '<' + FUNCTIONS_URL + '/email-hooks?u=' + encodeURIComponent(r.token) + '>, <mailto:' + REPLY_TO + '?subject=Unsubscribe>';
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  }
  const attachments: Rendered['attachments'] = [];
  if ((c.kind === 'ticket' || c.kind === 'meeting') && d.starts_at && d.calendar !== false) {
    attachments.push({ filename: 'invite.ics', content: b64(ics(c, r, pageUrl)), content_type: 'text/calendar; charset=utf-8; method=' + (d.cancelled ? 'CANCEL' : 'REQUEST') });
  }
  return { subject, html, text, headers, attachments };
}

// ---------------------------------------------------------------------
// Calendar invitation (RFC 5545). One UID per email, so a later update with a higher SEQUENCE
// replaces the event in people's calendars rather than adding a second one.
// ---------------------------------------------------------------------
function b64(s: string) {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function icsEscape(s: string) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}
function icsFold(line: string) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 74) return line;
  const parts: string[] = [];
  let cur = '';
  let curLen = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (curLen + n > (parts.length ? 73 : 74)) { parts.push(cur); cur = ''; curLen = 0; }
    cur += ch; curLen += n;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}
function ics(c: Campaign, r: Recipient, pageUrl: string) {
  const d = c.details || {};
  const z = (x: Date) => x.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const start = new Date(d.starts_at as string);
  const end = d.ends_at ? new Date(d.ends_at) : new Date(start.getTime() + 60 * 60 * 1000);
  const url = safeUrl(d.meeting_url || '');
  const location = c.kind === 'meeting' ? (url || platformName(d)) : [d.venue, d.address].filter(Boolean).join(', ');
  const desc = (c.kind === 'meeting' ? 'Join: ' + url + (d.meeting_id ? '\nMeeting ID: ' + d.meeting_id : '') + (d.passcode ? '\nPasscode: ' + d.passcode : '') + '\n\n' : '') +
    (c.kind === 'ticket' ? 'Your ticket: ' + pageUrl + (r.ticket_code ? ' (code ' + r.ticket_code + ')' : '') + '\n\n' : '') +
    (d.notes || '') + '\n\nLACMS - ' + REPLY_TO;
  const lines = [
    'BEGIN:VCALENDAR', 'PRODID:-//LACMS//Email//EN', 'VERSION:2.0', 'CALSCALE:GREGORIAN', 'METHOD:' + (d.cancelled ? 'CANCEL' : 'REQUEST'),
    'BEGIN:VEVENT',
    'UID:' + (/^[0-9a-f-]{36}$/i.test(d.calendar_uid || '') ? d.calendar_uid : c.id) + '@lincolnacms.uk',
    'SEQUENCE:' + (c.calendar_sequence || 0),
    'DTSTAMP:' + z(new Date()),
    d.all_day ? 'DTSTART;VALUE=DATE:' + d.starts_at!.slice(0, 10).replace(/-/g, '') : 'DTSTART:' + z(start),
    d.all_day ? 'DTEND;VALUE=DATE:' + new Date(new Date(d.starts_at!.slice(0, 10) + 'T00:00:00Z').getTime() + 86400000).toISOString().slice(0, 10).replace(/-/g, '') : 'DTEND:' + z(end),
    'SUMMARY:' + icsEscape(d.title || c.subject),
    'DESCRIPTION:' + icsEscape(desc.trim()),
    'LOCATION:' + icsEscape(location),
    url ? 'URL:' + url : 'URL:' + pageUrl,
    'ORGANIZER;CN=LACMS:mailto:' + ORGANIZER,
    'ATTENDEE;CN="' + String(r.name || r.email).replace(/["\r\n]/g, '') + '";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:' + r.email,
    'STATUS:' + (d.cancelled ? 'CANCELLED' : 'CONFIRMED'), 'TRANSP:OPAQUE',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEscape(d.title || c.subject), 'TRIGGER:-PT' + (c.kind === 'meeting' ? '15' : '60') + 'M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'
  ];
  return lines.map(icsFold).join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------------
// Resend
// ---------------------------------------------------------------------
function fromAddress(c: Campaign) {
  const m = /<([^>]+)>/.exec(RESEND_FROM_EMAIL);
  const addr = m ? m[1] : RESEND_FROM_EMAIL.trim();
  const defName = m ? RESEND_FROM_EMAIL.slice(0, RESEND_FROM_EMAIL.indexOf('<')).trim().replace(/^"|"$/g, '') : 'LACMS';
  const name = String(c.from_name || '').replace(/[^\p{L}\p{N} &'.\-]/gu, '').trim() || defName || 'LACMS';
  return '"' + name.replace(/"/g, '') + '" <' + addr + '>';
}

async function resend(path: string, payload: unknown, idempotencyKey: string): Promise<{ ok: boolean; data?: any; error?: string; retryAfter?: number }> {
  if (!RESEND_API_KEY) return { ok: false, error: 'RESEND_API_KEY is not set for this function' };
  const res = await fetch('https://api.resend.com' + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey.slice(0, 256) },
    body: JSON.stringify(payload)
  });
  const txt = await res.text();
  let data: any = null;
  try { data = JSON.parse(txt); } catch { /* not json */ }
  if (res.status === 429) return { ok: false, error: 'Rate limited', retryAfter: Number(res.headers.get('retry-after') || '1') };
  if (!res.ok) return { ok: false, error: 'Resend: ' + ((data && (data.message || data.error)) || txt || res.status) };
  return { ok: true, data };
}

function emailPayload(c: Campaign, r: Recipient, out: Rendered, to: string) {
  const p: Record<string, unknown> = {
    from: fromAddress(c), to: [to], reply_to: REPLY_TO, subject: out.subject, html: out.html, text: out.text,
    tags: [{ name: 'campaign', value: c.id }, { name: 'recipient', value: r.id }]
  };
  if (Object.keys(out.headers).length) p.headers = out.headers;
  if (out.attachments.length) p.attachments = out.attachments;
  return p;
}

// ---------------------------------------------------------------------
// Sending one campaign
// ---------------------------------------------------------------------
async function suppressedMap(admin: SupabaseClient) {
  const map = new Map<string, string>();
  const { data, error } = await admin.rpc('email_suppressed_addresses');
  if (error) throw new Error('Could not load unsubscribes: ' + error.message);
  for (const row of (data || []) as { email: string; reason: string }[]) {
    if (!map.has(row.email) || row.reason !== 'opted_out') map.set(row.email, row.reason);
  }
  return map;
}
const SKIP_REASON: Record<string, string> = {
  unsubscribed: 'Unsubscribed from society updates',
  opted_out: 'Switched off society updates',
  manual: 'Taken off the list by the committee',
  bounced: 'This address bounced before',
  complained: 'Marked an earlier email as spam'
};

async function finishIfDone(admin: SupabaseClient, c: Campaign) {
  const { count } = await admin.from('email_recipients').select('id', { count: 'exact', head: true })
    .eq('campaign_id', c.id).in('status', ['queued', 'sending']);
  if ((count || 0) === 0) {
    await admin.from('email_campaigns').update({ status: 'sent', finished_at: new Date().toISOString() }).eq('id', c.id).in('status', ['sending', 'scheduled']);
    return true;
  }
  return false;
}

async function processCampaign(admin: SupabaseClient, c: Campaign, deadline: number) {
  const stats = { sent: 0, failed: 0, skipped: 0 };
  if (c.status !== 'sending') {
    const { data } = await admin.from('email_campaigns')
      .update({ status: 'sending', started_at: c.started_at || new Date().toISOString(), last_error: null })
      .eq('id', c.id).in('status', ['draft', 'scheduled', 'sending']).select().single();
    if (!data) return { ...stats, done: false, error: 'This email can no longer be sent (it was cancelled or already sent).' };
    c = data as Campaign;
  }
  const suppressed = c.essential ? new Map<string, string>() : await suppressedMap(admin);
  const needsSingle = (c.kind === 'ticket' || c.kind === 'meeting') && !!(c.details || {}).starts_at && (c.details || {}).calendar !== false;

  while (Date.now() < deadline) {
    const { data: claimed, error } = await admin.rpc('email_claim_recipients', { p_campaign: c.id, p_limit: needsSingle ? 20 : BATCH_SIZE });
    if (error) throw new Error(error.message);
    const list = (claimed || []) as Recipient[];
    if (!list.length) break;

    const toSend: Recipient[] = [];
    for (const r of list) {
      const why = suppressed.get(r.email.trim().toLowerCase());
      if (why) {
        stats.skipped++;
        await admin.from('email_recipients').update({ status: 'skipped', error: SKIP_REASON[why] || 'Not sent' }).eq('id', r.id);
      } else toSend.push(r);
    }

    if (needsSingle) {
      for (let i = 0; i < toSend.length; i++) {
        const r = toSend[i];
        if (Date.now() >= deadline) {
          // Out of time: put the rest back for the next call.
          await admin.from('email_recipients').update({ status: 'queued', claimed_at: null }).in('id', toSend.slice(i).map((x) => x.id));
          break;
        }
        let res = await resend('/emails', emailPayload(c, r, render(c, r), r.email), 'lacms-' + r.id);
        if (!res.ok && res.retryAfter !== undefined) { await sleep(Math.min(5, Math.max(1, res.retryAfter)) * 1000); res = await resend('/emails', emailPayload(c, r, render(c, r), r.email), 'lacms-' + r.id); }
        if (res.ok) {
          stats.sent++;
          await admin.from('email_recipients').update({ status: 'sent', error: null, resend_id: res.data?.id || null, sent_at: new Date().toISOString() }).eq('id', r.id);
        } else {
          stats.failed++;
          await admin.from('email_recipients').update({ status: 'failed', error: String(res.error).slice(0, 500) }).eq('id', r.id);
        }
        await sleep(SINGLE_GAP_MS);
      }
    } else if (toSend.length) {
      const payload = toSend.map((r) => emailPayload(c, r, render(c, r), r.email));
      const key = 'lacms-batch-' + c.id + '-' + toSend.map((r) => r.id.slice(0, 8)).join('').slice(0, 200);
      let res = await resend('/emails/batch', payload, key);
      if (!res.ok && res.retryAfter !== undefined) { await sleep(Math.min(5, Math.max(1, res.retryAfter)) * 1000); res = await resend('/emails/batch', payload, key); }
      const now = new Date().toISOString();
      if (res.ok) {
        const ids = ((res.data && res.data.data) || []) as { id: string }[];
        for (let i = 0; i < toSend.length; i++) {
          stats.sent++;
          await admin.from('email_recipients').update({ status: 'sent', error: null, resend_id: ids[i]?.id || null, sent_at: now }).eq('id', toSend[i].id);
        }
      } else {
        stats.failed += toSend.length;
        await admin.from('email_recipients').update({ status: 'failed', error: String(res.error).slice(0, 500) }).in('id', toSend.map((r) => r.id));
      }
      await sleep(SINGLE_GAP_MS);
    }
  }
  const done = await finishIfDone(admin, c);
  return { ...stats, done };
}

async function processDue(admin: SupabaseClient, deadline: number) {
  const nowIso = new Date().toISOString();
  const { data } = await admin.from('email_campaigns').select('*')
    .or('and(status.eq.scheduled,send_at.lte.' + nowIso + '),status.eq.sending')
    .order('send_at', { ascending: true, nullsFirst: true }).limit(10);
  const results: Record<string, unknown> = {};
  for (const c of (data || []) as Campaign[]) {
    if (Date.now() >= deadline) break;
    try {
      results[c.id] = await processCampaign(admin, c, deadline);
    } catch (e) {
      await admin.from('email_campaigns').update({ last_error: String(e).slice(0, 500) }).eq('id', c.id);
      results[c.id] = { error: String(e) };
    }
  }
  return results;
}

// A campaign as the page sends it for a preview or test (not saved yet).
function draftCampaign(body: any): Campaign {
  const c = body?.campaign || {};
  const kind: Kind = ['ticket', 'meeting'].includes(c.kind) ? c.kind : 'message';
  return {
    id: typeof c.id === 'string' && /^[0-9a-f-]{36}$/i.test(c.id) ? c.id : crypto.randomUUID(),
    kind, status: 'draft',
    subject: String(c.subject || '').slice(0, 150), preheader: String(c.preheader || '').slice(0, 150),
    body: String(c.body || '').slice(0, 10000), from_name: c.from_name ? String(c.from_name).slice(0, 40) : null,
    essential: !!c.essential, details: (c.details && typeof c.details === 'object') ? c.details : {},
    calendar_sequence: 0
  };
}
function samplePerson(body: any, fallbackEmail: string): Recipient {
  const s = body?.sample || {};
  return {
    id: '00000000-0000-0000-0000-000000000000', campaign_id: '', email: String(s.email || fallbackEmail || 'member@example.com'),
    name: String(s.name || 'Alex Member'), merge: (s.merge && typeof s.merge === 'object') ? s.merge : {},
    token: 'test', ticket_code: 'TEST-0000', status: 'queued'
  };
}

// ---------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');
    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

    if (action === 'cron') {
      if (!CRON_SECRET || req.headers.get('x-cron-secret') !== CRON_SECRET) return json({ error: 'Not authorized' }, 403);
      return json({ ok: true, results: await processDue(admin, Date.now() + TIME_BUDGET_MS) });
    }

    // Everything else acts for the signed-in committee member who called it.
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false }
    });
    const { data: can, error: canErr } = await userClient.rpc('email_can_manage');
    if (canErr || can !== true) return json({ error: canErr && /does not exist|schema cache/i.test(canErr.message) ? 'Run migration 139 in Supabase first' : 'Not authorized' }, 403);
    const { data: who } = await userClient.auth.getUser();
    const myEmail = who?.user?.email || '';

    if (action === 'preview') {
      const c = draftCampaign(body);
      const out = render(c, samplePerson(body, myEmail), { test: true });
      return json({ subject: out.subject, html: out.html, text: out.text, calendar: out.attachments.length > 0 });
    }

    if (action === 'test') {
      const c = draftCampaign(body);
      if (!c.subject.trim() || !c.body.trim()) return json({ error: 'Add a subject and a message first' }, 400);
      const extra = (Array.isArray(body?.to) ? body.to : []).map((x: unknown) => String(x).trim()).filter((x: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)).slice(0, 2);
      const to = [myEmail, ...extra].filter(Boolean);
      if (!to.length) return json({ error: 'Your account has no email address' }, 400);
      const person = samplePerson(body, myEmail);
      const out = render(c, person, { test: true });
      out.subject = '[Test] ' + out.subject;
      const sent: string[] = [];
      for (const addr of to) {
        const res = await resend('/emails', emailPayload(c, person, out, addr), 'lacms-test-' + crypto.randomUUID());
        if (!res.ok) return json({ error: res.error, sent }, 502);
        sent.push(addr);
      }
      return json({ ok: true, sent });
    }

    if (action === 'send') {
      const id = String(body?.campaign_id || '');
      const { data: c } = await admin.from('email_campaigns').select('*').eq('id', id).maybeSingle();
      if (!c) return json({ error: 'That email was not found' }, 404);
      if (c.status === 'sent' || c.status === 'cancelled') {
        // Retrying failed people on a finished email: put it back to sending.
        const { count } = await admin.from('email_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', id).eq('status', 'queued');
        if (!count) return json({ ok: true, done: true, sent: 0, failed: 0, skipped: 0 });
        if (c.status === 'cancelled') return json({ error: 'This email was cancelled' }, 400);
        await admin.from('email_campaigns').update({ status: 'sending' }).eq('id', id);
        c.status = 'sending';
      }
      if (c.status === 'scheduled' && c.send_at && new Date(c.send_at).getTime() > Date.now() + 30_000) {
        return json({ ok: true, scheduled: true, done: false });
      }
      if (!String(c.subject || '').trim() || !String(c.body || '').trim()) return json({ error: 'This email has no subject or message' }, 400);
      const result = await processCampaign(admin, c as Campaign, Date.now() + TIME_BUDGET_MS);
      return json({ ok: true, ...result });
    }

    if (action === 'tick') {
      return json({ ok: true, results: await processDue(admin, Date.now() + 40_000) });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    return json({ error: String(e instanceof Error ? e.message : e) }, 500);
  }
});
