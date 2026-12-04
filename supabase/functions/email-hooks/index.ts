// Supabase Edge Function: email-hooks
//
// Three small public endpoints for the emails sent by send-campaign (migration 139):
//
//   POST ?u=<token>    One-click unsubscribe. Gmail, Yahoo and Apple Mail show an "Unsubscribe" button
//                      next to the sender because every society update carries a List-Unsubscribe
//                      header pointing here (RFC 8058). GET on the same link opens the website's
//                      unsubscribe page instead, so a link scanner can never unsubscribe anyone.
//   GET  ?qr=<token>   The QR code picture inside a ticket email (a small GIF). It encodes the link
//                      to that person's ticket page, which is what the committee scans at the door.
//   POST (no query)    Delivery tracking from Resend: delivered, opened, clicked, bounced, marked as
//                      spam. Every request is checked against RESEND_WEBHOOK_SECRET (Svix signature)
//                      before anything is recorded. Bounces and spam complaints stop future updates
//                      going to that address.
//
// ---------------------------------------------------------------------
// Deploying (README-members-setup.md, section 190):
//   Edge Functions -> Deploy a new function, name it exactly "email-hooks", paste this file.
//   Turn OFF "Verify JWT" for this function (Edge Functions -> email-hooks -> Settings): email
//   apps and Resend call it without a Supabase login.
//   Secrets: RESEND_WEBHOOK_SECRET (the "whsec_..." signing secret from Resend -> Webhooks),
//   SITE_URL (optional, defaults to https://lincolnacms.uk).
// ---------------------------------------------------------------------

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import qrcode from 'https://esm.sh/qrcode-generator@1.4.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const WEBHOOK_SECRET = Deno.env.get('RESEND_WEBHOOK_SECRET') || '';
const SITE_URL = (Deno.env.get('SITE_URL') || 'https://lincolnacms.uk').replace(/\/+$/, '');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const admin = () => createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

function text(body: string, status = 200, headers: Record<string, string> = {}) {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...headers } });
}

// ---------------------------------------------------------------------
// Svix signature check (what Resend uses): HMAC-SHA256 over "id.timestamp.body" with the
// base64 secret after "whsec_", compared against every "v1,<base64>" in the svix-signature header.
// ---------------------------------------------------------------------
function b64decode(s: string) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function b64encode(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
export async function verifySvix(secret: string, id: string, timestamp: string, payload: string, signatureHeader: string) {
  if (!secret || !id || !timestamp || !signatureHeader) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 5 * 60) return false;
  const key = await crypto.subtle.importKey('raw', b64decode(secret.replace(/^whsec_/, '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = b64encode(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(id + '.' + timestamp + '.' + payload)));
  return signatureHeader.split(' ').some((part) => {
    const [version, value] = part.split(',');
    return version === 'v1' && !!value && safeEqual(value, sig);
  });
}

const TRACKED = new Set(['email.delivered', 'email.opened', 'email.clicked', 'email.bounced', 'email.complained', 'email.failed', 'email.delivery_delayed']);

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);

  // ---- One-click unsubscribe ----
  const u = url.searchParams.get('u');
  if (u !== null) {
    if (!UUID.test(u)) return text('This link is not valid.', 400);
    if (req.method === 'POST') {
      const { error } = await admin().rpc('email_unsubscribe_one_click', { p_token: u });
      if (error) return text('Could not unsubscribe: ' + error.message, 500);
      return text('You have been unsubscribed from LACMS society updates.');
    }
    return new Response(null, { status: 302, headers: { Location: SITE_URL + '/unsubscribe.html?t=' + encodeURIComponent(u) } });
  }

  // ---- Ticket QR picture ----
  const qr = url.searchParams.get('qr');
  if (qr !== null) {
    if (!UUID.test(qr)) return text('Not found', 404);
    const code = qrcode(0, 'M');
    code.addData(SITE_URL + '/ticket.html?t=' + qr);
    code.make();
    // createDataURL(cellSize, margin) gives a GIF: black on white, which every email app shows.
    const dataUrl: string = code.createDataURL(6, 4);
    const bytes = b64decode(dataUrl.slice(dataUrl.indexOf(',') + 1));
    return new Response(bytes, { headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'public, max-age=31536000, immutable' } });
  }

  // ---- Resend webhook ----
  if (req.method !== 'POST') return text('Method not allowed', 405);
  const payload = await req.text();
  const id = req.headers.get('svix-id') || '';
  const ok = await verifySvix(WEBHOOK_SECRET, id, req.headers.get('svix-timestamp') || '', payload, req.headers.get('svix-signature') || '');
  if (!ok) return text('Invalid signature', 401);

  let event: { type?: string; created_at?: string; data?: { email_id?: string } };
  try { event = JSON.parse(payload); } catch { return text('Bad JSON', 400); }
  const type = String(event.type || '');
  const emailId = event.data?.email_id;
  if (!TRACKED.has(type) || !emailId) return text('ignored');

  const db = admin();
  // Resend retries with the same svix-id: record each event once.
  const { error: dupErr } = await db.from('email_webhook_events').insert({ id, type });
  if (dupErr) {
    if (/duplicate key|already exists|23505/i.test(dupErr.message + ' ' + (dupErr as { code?: string }).code)) return text('already processed');
    return text('Could not record: ' + dupErr.message, 500);
  }
  if (type === 'email.delivery_delayed') return text('ok');
  const at = event.created_at && !isNaN(new Date(event.created_at).getTime()) ? event.created_at : new Date().toISOString();
  const { error } = await db.rpc('email_track_event', { p_resend_id: emailId, p_type: type, p_at: at });
  if (error) {
    await db.from('email_webhook_events').delete().eq('id', id);   // let Resend retry
    return text('Could not record: ' + error.message, 500);
  }
  return text('ok');
});
