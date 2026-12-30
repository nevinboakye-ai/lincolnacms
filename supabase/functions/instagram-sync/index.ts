// Supabase Edge Function: instagram-sync (migration 148, README section 193)
//
// Brings LACMS's own Instagram posts onto the News page and keeps them up to date, using the official
// Instagram API. Works with either kind of token Meta hands out:
//   * IGAA... tokens (API setup with Instagram login, graph.instagram.com): last 60 days, refreshed weekly here.
//   * EAA... tokens (API setup with Unified login / business system-user tokens, graph.facebook.com): don't expire.
//
// Actions (POST JSON { action, ... }):
//   connect      { token }        save the access token after checking it works (committee)
//   disconnect                    forget the token (committee)
//   import       { url }          import one post by its Instagram link: photos/videos (carousels too), caption,
//                                 posted date, likes, comments and replies. If it's already imported, refreshes it.
//   import_missing { max? }       import Instagram posts that aren't on the website yet, newest first, for as long as
//                                 time allows; the page calls it again until { done: true }.
//   sync         { post_id? }     refresh one post now, or (no post_id) the batch of linked posts that haven't been
//                                 refreshed for 20 hours. The hourly cron job (migration 148) calls this, and it also
//                                 saves any live stories (see capture_stories).
//   capture_stories               save the stories that are live on Instagram right now into the story archive
//                                 (migration 149), so they can be put into highlights later. Instagram only shares
//                                 stories for the 24 hours they're live, so the hourly job does this automatically.
//
// Who can call it: the committee (president, or Hub Access "News feed: post and edit"), checked with their own
// login via news_can_manage(); or the hourly job, which sends the private cron secret stored in the database.
//
// Deploying (no command line needed):
//   1. Supabase Dashboard -> Edge Functions -> Deploy a new function, name it exactly "instagram-sync".
//   2. Paste this whole file in, Deploy.
//   3. In the function's settings turn OFF "Enforce JWT verification" (the hourly job has no login; this file checks
//      every caller itself, see above).
//   No secrets to add: the Instagram token is pasted on the News page and stored privately in the database.

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const IG_GRAPH = 'https://graph.instagram.com';
const FB_GRAPH = 'https://graph.facebook.com';
// Instagram-login tokens start IG...; everything else (EAA...) is a Facebook Graph business token.
const isIgToken = (token: string) => /^IG/.test(token);
// Path of the connected account: /me on graph.instagram.com, /<instagram account id> on graph.facebook.com.
let ACCOUNT = '/me';
const BUCKET = 'news-media';
const MAX_FILE = 50 * 1024 * 1024;
const TIME_BUDGET_MS = 110_000;      // stay well inside the Edge Function wall-clock limit
const RESYNC_AFTER_H = 20;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

class Friendly extends Error {}
// The post is gone from Instagram (deleted or archived). The website copy is kept until the committee removes it.
class Missing extends Friendly {}
// The token is expired, revoked or not a token at all.
class BadToken extends Friendly {}

// ---- Instagram API --------------------------------------------------------------------------------------------
type IgMedia = {
  id: string; caption?: string; media_type: 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM'; media_url?: string; thumbnail_url?: string;
  permalink?: string; shortcode?: string; timestamp: string; like_count?: number; comments_count?: number;
  children?: { data: { id: string; media_type: string; media_url?: string; thumbnail_url?: string }[] };
};
type IgComment = { id: string; text?: string; timestamp: string; username?: string; like_count?: number; hidden?: boolean; replies?: { data: IgComment[] } };

const MEDIA_FIELDS = 'id,caption,media_type,media_url,thumbnail_url,permalink,shortcode,timestamp,like_count,comments_count,children{id,media_type,media_url,thumbnail_url}';
const COMMENT_FIELDS = 'id,text,timestamp,username,like_count,hidden,replies{id,text,timestamp,username,like_count,hidden}';

async function ig(path: string, token: string, params: Record<string, string> = {}) {
  const u = new URL(path.startsWith('http') ? path : (isIgToken(token) ? IG_GRAPH : FB_GRAPH) + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  if (!u.searchParams.has('access_token')) u.searchParams.set('access_token', token);
  const r = await fetch(u.toString());
  const body = await r.json().catch(() => ({}));
  if (!r.ok || body.error) {
    const e = body.error || {};
    if (e.code === 190 && /data access/i.test(e.message || '')) throw new BadToken('Meta\'s 90-day data access for the Instagram connection has run out. Make a new Page token (Graph API Explorer, same steps as before) and connect again (News page -> Import from Instagram).');
    if (e.code === 190) throw new BadToken('The Instagram connection has expired or was revoked. Reconnect it with a new token (News page -> Import from Instagram).');
    if (e.code === 100 && (e.error_subcode === 33 || /does not exist|not exist|cannot be loaded/i.test(e.message || ''))) throw new Missing('This post is no longer on Instagram (deleted or archived). It stays on the website until you remove it.');
    if (e.code === 4 || e.code === 17 || e.code === 32 || e.code === 613) throw new Friendly('Instagram is limiting requests right now. Try again in an hour.');
    throw new Friendly('Instagram said: ' + (e.message || r.statusText || 'unknown error'));
  }
  return body;
}

// For a business (EAA...) token, find the Instagram account it was generated for: the id typed on the News page if
// given, otherwise the Instagram account the token is scoped to (debug_token), otherwise any Page-linked account.
async function businessAccountId(token: string, typed: string): Promise<string> {
  const t = typed.replace(/\D/g, '');
  if (t.length >= 5) return t;
  try {
    // deno-lint-ignore no-explicit-any
    const dbg: any = await ig('/debug_token', token, { input_token: token });
    const ids = new Set<string>();
    for (const g of (dbg.data && dbg.data.granular_scopes) || []) {
      if (/^instagram/.test(g.scope)) for (const id of g.target_ids || []) ids.add(String(id));
    }
    for (const id of ids) {
      try { const a = await ig('/' + id, token, { fields: 'id,username' }); if (a.username) return String(a.id); } catch (e) { if (e instanceof BadToken) throw e; }
    }
  } catch (e) { if (e instanceof BadToken) throw e; }
  try {
    // deno-lint-ignore no-explicit-any
    const pages: any = await ig('/me/accounts', token, { fields: 'instagram_business_account' });
    for (const p of pages.data || []) if (p.instagram_business_account && p.instagram_business_account.id) return String(p.instagram_business_account.id);
  } catch (e) { if (e instanceof BadToken) throw e; }
  throw new Friendly('Couldn\'t tell which Instagram account this token is for. Type the account id too (the long number under lincolnacms in the Meta app, starting 1784).');
}

// Business (EAA...) tokens don't expire, but Meta stops sharing data 90 days after the person who made the token last
// approved the app ("Data access expires"). Returns that date so the News page can warn in good time.
async function dataAccessExpiry(token: string): Promise<string | null> {
  if (isIgToken(token)) return null;
  try {
    // deno-lint-ignore no-explicit-any
    const dbg: any = await ig('/debug_token', token, { input_token: token });
    const t = Number(dbg.data && dbg.data.data_access_expires_at) || 0;
    return t > 0 ? new Date(t * 1000).toISOString() : null;
  } catch (e) { if (e instanceof BadToken) throw e; return null; }
}

function shortcodeFrom(url: string): string | null {
  const m = String(url || '').match(/instagram\.com\/(?:[A-Za-z0-9._]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{2,})/i);
  return m ? m[1] : null;
}

// Finds one of our posts by its shortcode by paging through the account's media (newest first).
async function findMedia(token: string, shortcode: string): Promise<string | null> {
  let next: string | null = null;
  for (let page = 0; page < 40; page++) {
    // deno-lint-ignore no-explicit-any
    const body: any = next ? await ig(next, token) : await ig(ACCOUNT + '/media', token, { fields: 'id,shortcode,permalink', limit: '100' });
    for (const m of body.data || []) {
      if (m.shortcode === shortcode || (m.permalink && m.permalink.includes('/' + shortcode))) return m.id;
    }
    next = body.paging && body.paging.next;
    if (!next) break;
  }
  return null;
}

async function allComments(token: string, mediaId: string): Promise<IgComment[]> {
  const out: IgComment[] = [];
  let next: string | null = null;
  for (let page = 0; page < 30; page++) {
    // deno-lint-ignore no-explicit-any
    const body: any = next ? await ig(next, token) : await ig('/' + mediaId + '/comments', token, { fields: COMMENT_FIELDS, limit: '50' });
    out.push(...(body.data || []));
    next = body.paging && body.paging.next;
    if (!next) break;
  }
  return out;
}

// ---- Files ----------------------------------------------------------------------------------------------------------
// Width and height straight from the image bytes (JPEG, PNG, WebP), so we don't need an image library.
function imageSize(b: Uint8Array): { w: number; h: number } | null {
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      const len = (b[i + 2] << 8) | b[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
      }
      i += 2 + len;
    }
    return null;
  }
  if (b[0] === 0x89 && b[1] === 0x50) {
    const dv = new DataView(b.buffer, b.byteOffset);
    return { w: dv.getUint32(16), h: dv.getUint32(20) };
  }
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) {
    const t = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (t === 'VP8X') return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (t === 'VP8 ') return { w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff };
    if (t === 'VP8L') { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
  }
  return null;
}

async function download(url: string): Promise<{ bytes: Uint8Array; type: string }> {
  const r = await fetch(url);
  if (!r.ok) throw new Friendly('Couldn\'t download a photo or video from Instagram (' + r.status + ').');
  const len = Number(r.headers.get('content-length') || 0);
  if (len > MAX_FILE) throw new Friendly('too-big');
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.length > MAX_FILE) throw new Friendly('too-big');
  return { bytes, type: (r.headers.get('content-type') || '').split(';')[0] };
}

function extFor(type: string, kind: 'image' | 'video') {
  if (kind === 'video') return type.includes('webm') ? ['webm', 'video/webm'] : type.includes('quicktime') ? ['mov', 'video/quicktime'] : ['mp4', 'video/mp4'];
  return type.includes('png') ? ['png', 'image/png'] : type.includes('webp') ? ['webp', 'image/webp'] : ['jpg', 'image/jpeg'];
}

// ---- Import ---------------------------------------------------------------------------------------------------------
function nearestAspect(w: number, h: number, isVideo: boolean) {
  const r = w / h;
  if (isVideo && r < 0.66) return '9:16';
  if (r < 0.9) return '4:5';
  if (r > 1.25) return '1.91:1';
  return '1:1';
}

async function importMedia(admin: SupabaseClient, token: string, mediaId: string) {
  const { data: existing } = await admin.from('news_posts').select('id').eq('instagram_media_id', mediaId).maybeSingle();
  if (existing) {
    const r = await syncPost(admin, token, existing.id, mediaId);
    return { post_id: existing.id, existing: true, ...r };
  }
  const m: IgMedia = await ig('/' + mediaId, token, { fields: MEDIA_FIELDS });
  const parts = m.media_type === 'CAROUSEL_ALBUM' ? (m.children?.data || []) : [{ id: m.id, media_type: m.media_type, media_url: m.media_url, thumbnail_url: m.thumbnail_url }];
  const postId = crypto.randomUUID();
  const uploaded: string[] = [];
  const rows: Record<string, unknown>[] = [];
  const warnings: string[] = [];
  try {
    for (let i = 0; i < parts.length; i++) {
      const c = parts[i];
      const isVideo = c.media_type === 'VIDEO';
      const base = 'posts/' + postId + '/' + crypto.randomUUID();
      let thumbPath = '', mainPath = '', size: { w: number; h: number } | null = null, kind: 'image' | 'video' = isVideo ? 'video' : 'image';
      if (isVideo) {
        if (!c.thumbnail_url) { warnings.push('A video had no preview image, so it was skipped.'); continue; }
        const th = await download(c.thumbnail_url);
        size = imageSize(th.bytes);
        const [tx, tt] = extFor(th.type, 'image');
        thumbPath = base + '-thumb.' + tx;
        await upload(admin, thumbPath, th.bytes, tt); uploaded.push(thumbPath);
        if (c.media_url) {
          try {
            const v = await download(c.media_url);
            const [vx, vt] = extFor(v.type, 'video');
            mainPath = base + '.' + vx;
            await upload(admin, mainPath, v.bytes, vt); uploaded.push(mainPath);
          } catch (e) {
            if (e instanceof Friendly && e.message === 'too-big') warnings.push('A video is over 50 MB, so only its preview image was brought over.');
            else throw e;
          }
        } else warnings.push('Instagram didn\'t share one video (often because of licensed music), so only its preview image was brought over.');
        if (!mainPath) { kind = 'image'; mainPath = thumbPath; }
      } else {
        if (!c.media_url) { warnings.push('A photo couldn\'t be downloaded, so it was skipped.'); continue; }
        const im = await download(c.media_url);
        size = imageSize(im.bytes);
        const [ix, it] = extFor(im.type, 'image');
        mainPath = base + '.' + ix;
        thumbPath = mainPath;
        await upload(admin, mainPath, im.bytes, it); uploaded.push(mainPath);
      }
      rows.push({ id: crypto.randomUUID(), post_id: postId, kind, storage_path: mainPath, thumb_path: thumbPath,
        width: size?.w || 1080, height: size?.h || (kind === 'video' ? 1920 : 1350), display_order: i * 10 });
    }
    const first = rows[0] as { width: number; height: number; kind: string } | undefined;
    const aspect = first ? nearestAspect(first.width, first.height, first.kind === 'video') : '4:5';
    const type = !rows.length ? 'text' : (rows.length === 1 && first!.kind === 'video' && aspect === '9:16' ? 'reel' : 'post');
    const post = {
      id: postId, title: null, body: (m.caption || '').slice(0, 2200), post_type: type, aspect,
      published_at: m.timestamp, instagram_url: m.permalink || null, ig_like_count: m.like_count || 0,
      instagram_media_id: m.id, ig_sync: true, ig_synced_at: new Date().toISOString(), is_active: true
    };
    let r = await admin.from('news_posts').insert(post);
    if (r.error) throw r.error;
    if (rows.length) { r = await admin.from('news_media').insert(rows); if (r.error) throw r.error; }
  } catch (e) {
    await admin.from('news_posts').delete().eq('id', postId);
    if (uploaded.length) await admin.storage.from(BUCKET).remove(uploaded);
    throw e;
  }
  const c = await syncComments(admin, token, postId, m.id);
  return { post_id: postId, existing: false, media: rows.length, comments: c.total, warnings };
}

async function upload(admin: SupabaseClient, path: string, bytes: Uint8Array, type: string) {
  const { error } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: type, cacheControl: '31536000', upsert: false });
  if (error) throw error;
}

// ---- Story archive (migration 149) -----------------------------------------------------------------------------------
type IgStory = { id: string; media_type: string; media_url?: string; thumbnail_url?: string; permalink?: string; timestamp: string };

// Meta serves stories from different hosts depending on the kind of token and the app's permissions, and refuses some
// combinations ("API access blocked", missing permission). Try each way in turn; explain clearly if all are refused.
async function listStories(token: string) {
  const params = { fields: 'id,media_type,media_url,thumbnail_url,permalink,timestamp', limit: '100' };
  const id = ACCOUNT.replace(/^\//, '');
  const tries = [ACCOUNT + '/stories'];
  if (!isIgToken(token)) tries.push(IG_GRAPH + '/me/stories', IG_GRAPH + '/' + id + '/stories', FB_GRAPH + '/v21.0/' + id + '/stories');
  const errors: string[] = [];
  for (const path of tries) {
    try {
      // deno-lint-ignore no-explicit-any
      return await ig(path, token, params) as any;
    } catch (e) {
      if (e instanceof BadToken && path === tries[0]) throw e;
      errors.push((e as Error).message || String(e));
    }
  }
  const said = errors[0] || 'unknown error';
  throw new Friendly('Instagram won\'t let this app read stories (' + said.replace(/^Instagram said: /, '') + '). ' +
    'Meta only shares stories with apps that have the instagram_basic and pages_read_engagement permissions (Facebook login, ' +
    'with @lincolnacms linked to a Facebook Page) or an Instagram-login token. Posts, likes and comments keep working; ' +
    'for stories, use Import stories -> From your Instagram download.');
}

// Saves each live story once: the photo, or the video plus its still frame, into news-media/archive/.
async function captureStories(admin: SupabaseClient, token: string, started: number) {
  const body = await listStories(token);
  const live: IgStory[] = body.data || [];
  if (!live.length) return { live: 0, saved: 0, failed: 0, error: null };
  const { data: have, error } = await admin.from('news_story_archive').select('instagram_media_id').in('instagram_media_id', live.map((s) => s.id));
  if (error) throw new Friendly('The story archive isn\'t set up yet: run db/migrations/149-news-story-archive.sql in Supabase.');
  const known = new Set((have || []).map((r: { instagram_media_id: string }) => r.instagram_media_id));
  let saved = 0, failed = 0, firstError = '';
  for (const st of live) {
    if (known.has(st.id) || Date.now() - started > TIME_BUDGET_MS) continue;
    const base = 'archive/' + crypto.randomUUID();
    const files: string[] = [];
    try {
      const isVideo = st.media_type === 'VIDEO';
      let main = '', thumb = '', kind: 'image' | 'video' = isVideo ? 'video' : 'image';
      let size: { w: number; h: number } | null = null;
      const still = isVideo ? st.thumbnail_url : st.media_url;
      if (!still) { failed++; firstError = firstError || 'Instagram didn\'t share the picture for one story.'; continue; }
      const im = await download(still);
      size = imageSize(im.bytes);
      const [ix, it] = extFor(im.type, 'image');
      thumb = base + (isVideo ? '-thumb.' : '.') + ix;
      await upload(admin, thumb, im.bytes, it); files.push(thumb);
      main = thumb;
      if (isVideo && st.media_url) {
        try {
          const v = await download(st.media_url);
          const [vx, vt] = extFor(v.type, 'video');
          main = base + '.' + vx;
          await upload(admin, main, v.bytes, vt); files.push(main);
        } catch (e) { if (!(e instanceof Friendly && e.message === 'too-big')) throw e; }
      }
      if (main === thumb) kind = 'image';
      const r = await admin.from('news_story_archive').insert({
        instagram_media_id: st.id, kind, storage_path: main, thumb_path: thumb,
        width: size?.w || 1080, height: size?.h || 1920, posted_at: st.timestamp, permalink: st.permalink || null
      });
      if (r.error) throw r.error;
      saved++;
    } catch (e) {
      if (files.length) await admin.storage.from(BUCKET).remove(files);
      if (e instanceof BadToken) throw e;
      failed++;
      firstError = firstError || ((e as { message?: string })?.message || String(e));
    }
  }
  if (failed && !saved) throw new Friendly('Couldn\'t save ' + failed + (failed === 1 ? ' story' : ' stories') + ': ' + firstError);
  return { live: live.length, saved, failed, error: failed ? firstError : null };
}

// ---- New posts ------------------------------------------------------------------------------------------------------
// Each hourly run imports posts published on Instagram since the newest one already on the website. Only newer posts
// are taken, so a post the committee deliberately deleted from the website is never brought back.
async function importNewPosts(admin: SupabaseClient, token: string, started: number) {
  const { data: newest } = await admin.from('news_posts').select('published_at').not('instagram_media_id', 'is', null)
    .order('published_at', { ascending: false }).limit(1).maybeSingle();
  if (!newest) return { imported: 0, note: 'Nothing imported yet: use Import all missing posts once.' };
  const since = new Date(newest.published_at).getTime();
  // deno-lint-ignore no-explicit-any
  const pg: any = await ig(ACCOUNT + '/media', token, { fields: 'id,timestamp', limit: '25' });
  const fresh = ((pg.data || []) as { id: string; timestamp: string }[]).filter((m) => new Date(m.timestamp).getTime() > since);
  if (!fresh.length) return { imported: 0 };
  const { data: have } = await admin.from('news_posts').select('instagram_media_id').in('instagram_media_id', fresh.map((m) => m.id));
  const known = new Set((have || []).map((r: { instagram_media_id: string }) => r.instagram_media_id));
  let imported = 0;
  for (const m of fresh.reverse()) {             // oldest first
    if (known.has(m.id) || Date.now() - started > TIME_BUDGET_MS) continue;
    await importMedia(admin, token, m.id);
    imported++;
  }
  return { imported };
}

// ---- Sync -----------------------------------------------------------------------------------------------------------
async function syncComments(admin: SupabaseClient, token: string, postId: string, mediaId: string, expected?: number) {
  const list = await allComments(token, mediaId);
  const seen = new Set<string>();
  const clean = (c: IgComment) => (c.text || '').trim().slice(0, 2200);
  const row = (c: IgComment, parent: string | null) => ({
    post_id: postId, member_id: null, source: 'instagram', instagram_comment_id: c.id, parent_id: parent,
    author_name: (c.username || 'instagram user').slice(0, 80), body: clean(c), ig_like_count: c.like_count || 0, created_at: c.timestamp
  });
  const tops = list.filter((c) => !c.hidden && clean(c));
  tops.forEach((c) => seen.add(c.id));
  let total = 0;
  if (tops.length) {
    const { data, error } = await admin.from('news_comments').upsert(tops.map((c) => row(c, null)), { onConflict: 'instagram_comment_id' }).select('id, instagram_comment_id');
    if (error) throw error;
    total += tops.length;
    const idOf = new Map<string, string>((data || []).map((d: { id: string; instagram_comment_id: string }) => [d.instagram_comment_id, d.id] as [string, string]));
    const replies: Record<string, unknown>[] = [];
    for (const c of tops) {
      for (const r of c.replies?.data || []) {
        if (r.hidden || !clean(r)) continue;
        seen.add(r.id);
        replies.push(row(r, idOf.get(c.id) || null));
      }
    }
    if (replies.length) {
      const res = await admin.from('news_comments').upsert(replies, { onConflict: 'instagram_comment_id' });
      if (res.error) throw res.error;
      total += replies.length;
    }
  }
  // Comments deleted (or hidden) on Instagram go from here too. Comments typed in by hand or written by members stay.
  const { data: ours } = await admin.from('news_comments').select('id, instagram_comment_id').eq('post_id', postId).not('instagram_comment_id', 'is', null);
  // Safety: if Instagram suddenly returns no comments for a post that still reports some, keep ours.
  if (!list.length && (expected || 0) > 0) return { total, removed: 0 };
  const gone = (ours || []).filter((c: { instagram_comment_id: string }) => !seen.has(c.instagram_comment_id)).map((c: { id: string }) => c.id);
  if (gone.length) await admin.from('news_comments').delete().in('id', gone);
  return { total, removed: gone.length };
}

async function syncPost(admin: SupabaseClient, token: string, postId: string, mediaId: string) {
  let m: IgMedia;
  try {
    m = await ig('/' + mediaId, token, { fields: 'id,caption,like_count,comments_count,permalink' });
  } catch (e) {
    // Deleted or archived on Instagram: never delete it here. Flag it for the committee and leave everything as it is.
    if (e instanceof Missing) {
      const { data: cur } = await admin.from('news_posts').select('ig_missing_since').eq('id', postId).single();
      await admin.from('news_posts').update({ ig_synced_at: new Date().toISOString(), ig_missing_since: cur?.ig_missing_since || new Date().toISOString() }).eq('id', postId);
    }
    throw e;
  }
  const { data: p } = await admin.from('news_posts').select('ig_sync').eq('id', postId).single();
  const patch: Record<string, unknown> = { ig_synced_at: new Date().toISOString(), ig_missing_since: null };
  if (typeof m.like_count === 'number') patch.ig_like_count = m.like_count;
  if (p?.ig_sync && typeof m.caption === 'string') patch.body = m.caption.slice(0, 2200);
  if (m.permalink) patch.instagram_url = m.permalink;
  const c = await syncComments(admin, token, postId, mediaId, m.comments_count);
  const r = await admin.from('news_posts').update(patch).eq('id', postId);
  if (r.error) throw r.error;
  return { likes: m.like_count ?? null, comments: c.total, removed: c.removed };
}

// The long-lived token lasts 60 days; refreshing it once a week keeps it alive for as long as the sync runs.
async function freshToken(admin: SupabaseClient) {
  const { data: c } = await admin.from('instagram_connection').select('*').eq('id', 1).single();
  if (!c || !c.access_token) throw new Friendly('Instagram isn\'t connected yet. Open Import from Instagram on the News page to connect it.');
  if (!isIgToken(c.access_token)) {
    // Business tokens don't expire and are used with the account id rather than /me.
    if (!c.ig_user_id) throw new Friendly('The Instagram connection is missing its account id. Disconnect and connect again.');
    ACCOUNT = '/' + c.ig_user_id;
    return c.access_token as string;
  }
  ACCOUNT = '/me';
  const age = c.token_refreshed_at ? Date.now() - new Date(c.token_refreshed_at).getTime() : Infinity;
  if (age > 7 * 864e5) {
    try {
      const r = await ig('/refresh_access_token', c.access_token, { grant_type: 'ig_refresh_token' });
      if (r.access_token) {
        await admin.from('instagram_connection').update({
          access_token: r.access_token, token_refreshed_at: new Date().toISOString(),
          token_expires_at: new Date(Date.now() + (r.expires_in || 5184000) * 1000).toISOString(), updated_at: new Date().toISOString()
        }).eq('id', 1);
        return r.access_token as string;
      }
    } catch (_e) { /* a brand-new token can't be refreshed for 24 hours; keep using it */ }
  }
  return c.access_token as string;
}

// ---- Handler --------------------------------------------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const started = Date.now();
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_e) { /* empty */ }
  const action = String(body.action || '');

  // Who is calling: the hourly job (cron secret) or a signed-in committee member.
  const cronSecret = req.headers.get('x-cron-secret');
  let byCron = false;
  let userId: string | null = null;
  if (cronSecret) {
    const { data: c } = await admin.from('instagram_connection').select('cron_secret').eq('id', 1).single();
    if (!c || c.cron_secret !== cronSecret || action !== 'sync') return json({ error: 'Not allowed.' }, 403);
    byCron = true;
  } else {
    const auth = req.headers.get('Authorization') || '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'Sign in first.' }, 401);
    const asUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: u } = await asUser.auth.getUser();
    if (!u?.user) return json({ error: 'Sign in first.' }, 401);
    const { data: ok } = await asUser.rpc('news_can_manage');
    if (ok !== true) return json({ error: 'Only the committee can do this.' }, 403);
    userId = u.user.id;
  }

  const noteError = async (msg: string) => {
    await admin.from('instagram_connection').update({ last_error: msg, last_error_at: new Date().toISOString() }).eq('id', 1);
  };

  try {
    if (action === 'connect') {
      const token = String(body.token || '').trim();
      if (!/^[A-Za-z0-9_\-|.]{40,}$/.test(token)) throw new Friendly('That doesn\'t look like an access token. Use the Copy button in the Meta developer dashboard so you get all of it.');
      let me: { id?: string; user_id?: string; username?: string; account_type?: string };
      if (isIgToken(token)) me = await ig('/me', token, { fields: 'user_id,username,account_type' });
      else me = await ig('/' + (await businessAccountId(token, String(body.account_id || ''))), token, { fields: 'id,username' });
      if (!me.username) throw new Friendly('That token works, but it isn\'t linked to an Instagram account. Generate it from the Instagram account row in the Meta app.');
      const { data: prev } = await admin.from('instagram_connection').select('last_sync_result').eq('id', 1).maybeSingle();
      const dataAccess = await dataAccessExpiry(token);
      await admin.from('instagram_connection').update({
        last_sync_result: { ...((prev && prev.last_sync_result) || {}), data_access_expires_at: dataAccess },
        access_token: token, ig_user_id: me.user_id || me.id, ig_username: me.username, connected_by: userId,
        token_refreshed_at: new Date().toISOString(), token_expires_at: isIgToken(token) ? new Date(Date.now() + 60 * 864e5).toISOString() : null,
        last_error: null, last_error_at: null, updated_at: new Date().toISOString()
      }).eq('id', 1);
      return json({ ok: true, username: me.username, account_type: me.account_type || null, data_access_expires_at: dataAccess });
    }

    if (action === 'disconnect') {
      await admin.from('instagram_connection').update({ access_token: null, token_expires_at: null, ig_username: null, ig_user_id: null, updated_at: new Date().toISOString() }).eq('id', 1);
      return json({ ok: true });
    }

    const token = await freshToken(admin);

    if (action === 'import') {
      const code = shortcodeFrom(String(body.url || ''));
      if (!code) throw new Friendly('Paste a link to an Instagram post or reel, like https://www.instagram.com/p/ABC123/.');
      const mediaId = await findMedia(token, code);
      if (!mediaId) throw new Friendly('That post isn\'t on the connected Instagram account. Only posts from @' + ((await admin.from('instagram_connection').select('ig_username').eq('id', 1).single()).data?.ig_username || 'our account') + ' can be imported.');
      return json({ ok: true, ...(await importMedia(admin, token, mediaId)) });
    }

    if (action === 'import_missing') {
      const max = Math.min(Math.max(Number(body.max) || 10, 1), 25);
      const { data: have } = await admin.from('news_posts').select('instagram_media_id').not('instagram_media_id', 'is', null);
      const known = new Set((have || []).map((r: { instagram_media_id: string }) => r.instagram_media_id));
      let next: string | null = null, imported = 0, scanned = 0, done = false;
      const warnings: string[] = [];
      outer: for (let page = 0; page < 40; page++) {
        // deno-lint-ignore no-explicit-any
        const pg: any = next ? await ig(next, token) : await ig(ACCOUNT + '/media', token, { fields: 'id', limit: '100' });
        for (const m of pg.data || []) {
          scanned++;
          if (known.has(m.id)) continue;
          if (imported >= max || Date.now() - started > TIME_BUDGET_MS) break outer;
          const r = await importMedia(admin, token, m.id);
          imported++;
          warnings.push(...(r.warnings || []));
        }
        next = pg.paging && pg.paging.next;
        if (!next) { done = true; break; }
      }
      return json({ ok: true, imported, scanned, done, warnings });
    }

    if (action === 'capture_stories') {
      const { data: c0 } = await admin.from('instagram_connection').select('last_sync_result').eq('id', 1).single();
      const prev = (c0 && c0.last_sync_result) || {};
      try {
        const r = await captureStories(admin, token, started);
        await admin.from('instagram_connection').update({ last_sync_result: { ...prev, stories: r.saved, stories_live: r.live, stories_error: null, stories_checked_at: new Date().toISOString() } }).eq('id', 1);
        return json({ ok: true, ...r });
      } catch (e) {
        if (!(e instanceof BadToken)) await admin.from('instagram_connection').update({ last_sync_result: { ...prev, stories_error: (e as Error).message || String(e), stories_checked_at: new Date().toISOString() } }).eq('id', 1);
        throw e;
      }
    }

    if (action === 'sync') {
      if (body.post_id) {
        const { data: p } = await admin.from('news_posts').select('id, instagram_media_id').eq('id', String(body.post_id)).maybeSingle();
        if (!p || !p.instagram_media_id) throw new Friendly('This post wasn\'t imported from Instagram, so there\'s nothing to sync.');
        return json({ ok: true, ...(await syncPost(admin, token, p.id, p.instagram_media_id)) });
      }
      const cutoff = new Date(Date.now() - RESYNC_AFTER_H * 3600e3).toISOString();
      const { data: due } = await admin.from('news_posts').select('id, instagram_media_id')
        .not('instagram_media_id', 'is', null).or('ig_synced_at.is.null,ig_synced_at.lt.' + cutoff)
        .order('ig_synced_at', { ascending: true, nullsFirst: true }).limit(200);
      let synced = 0, failed = 0, missing = 0;
      let lastErr = '';
      // Stories first: they disappear from Instagram after 24 hours, posts don't.
      let stories: number | null = null, storiesLive: number | null = null, storiesError: string | null = null;
      try { const c = await captureStories(admin, token, started); stories = c.saved; storiesLive = c.live; }
      catch (e) { if (e instanceof BadToken) throw e; storiesError = (e as Error).message || String(e); }
      // Then any new posts.
      let newPosts = 0, newPostsError: string | null = null;
      try { newPosts = (await importNewPosts(admin, token, started)).imported; }
      catch (e) { if (e instanceof BadToken) throw e; newPostsError = (e as Error).message || String(e); lastErr = 'Importing new posts: ' + newPostsError; }
      for (const p of due || []) {
        if (Date.now() - started > TIME_BUDGET_MS) break;
        try { await syncPost(admin, token, p.id, p.instagram_media_id); synced++; }
        catch (e) {
          if (e instanceof Missing) { missing++; continue; }   // kept on the website and flagged; not an error
          failed++;
          lastErr = e instanceof Error ? e.message : String(e);
          if (/expired|limiting/.test(lastErr)) break;
          await admin.from('news_posts').update({ ig_synced_at: new Date().toISOString() }).eq('id', p.id);
        }
      }
      const dataAccess = await dataAccessExpiry(token);
      const result = { data_access_expires_at: dataAccess, synced, failed, missing, new_posts: newPosts, new_posts_error: newPostsError, stories, stories_live: storiesLive, stories_error: storiesError, stories_checked_at: new Date().toISOString(), waiting: Math.max(0, (due || []).length - synced - failed - missing), by: byCron ? 'schedule' : 'committee', at: new Date().toISOString() };
      await admin.from('instagram_connection').update({
        last_sync_at: new Date().toISOString(), last_sync_result: result,
        ...(lastErr ? { last_error: lastErr, last_error_at: new Date().toISOString() } : { last_error: null, last_error_at: null })
      }).eq('id', 1);
      return json({ ok: true, ...result });
    }

    return json({ error: 'Unknown action.' }, 400);
  } catch (e) {
    const msg = e instanceof Friendly ? e.message : ((e as { message?: string })?.message || String(e));
    if (!(e instanceof Missing)) await noteError(msg);
    return json({ error: msg }, e instanceof Friendly ? 400 : 500);
  }
});
