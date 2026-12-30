# LACMS Members Hub — setup guide (Phase 1)

This covers what's built (member login, profile, digital membership card) and the steps you need to do yourself to switch it on — none of it costs anything at LACMS's scale.

## What's live in the code

- `member-login.html` — login page, plus a "set your password" form for first-time members arriving from an invite email
- `member-hub.html` — the protected members hub: digital membership card, profile details, log out
- `js/supabase-client.js` — where your project keys go (currently placeholders)
- `js/members.js` — all the login/session/profile logic
- `db/schema.sql` — the one database table this needs, plus its security rule
- A "Member login" link has been added to the header, mobile menu and footer on every page

Nobody can access anything through this yet — the pages detect that Supabase isn't configured and show a notice instead of a broken login form. That's expected until you complete the steps below.

## 1. Create a free Supabase project (~5 minutes)

Supabase is the free backend service handling logins and storing member profiles. I can't create this account for you — it needs your email and agreement to their terms.

1. Go to [supabase.com](https://supabase.com) and sign up (free, no card required).
2. Click **New project**. Pick any name (e.g. "lacms"), set a database password (save it somewhere — you likely won't need it again, but keep it safe), and choose the region closest to the UK.
3. Wait ~2 minutes for the project to finish setting up.

## 2. Run the database schema

1. In your new project, open the **SQL Editor** (left sidebar).
2. Click **New query**, paste in the entire contents of [`db/schema.sql`](db/schema.sql) from this repo, and click **Run**.
3. This creates a `members` table and a security rule so a logged-in member can only ever see their own row — never anyone else's.

## 3. Set your site URL (needed for invite emails to work)

1. Go to **Authentication → URL Configuration**.
2. Set **Site URL** to your live site, e.g. `https://lincolnacms.uk`.
3. Under **Redirect URLs**, add `https://lincolnacms.uk/member-login.html` (and `http://localhost:8765/member-login.html` too if you want to test locally first).

Without this, invite/password-reset email links will send members to the wrong place.

## 4. Connect the site to your project

1. In Supabase, go to **Project Settings → API**.
2. Copy the **Project URL** and the **anon public** key (not the `service_role` one — that one must never appear in the website's code).
3. Open [`js/supabase-client.js`](js/supabase-client.js) and paste them in:
   ```js
   const SUPABASE_URL = 'https://your-project-ref.supabase.co';
   const SUPABASE_ANON_KEY = 'your-long-anon-key-here';
   ```
4. Commit and push — the members hub is now live.

## 5. Add your first member

This is a two-step manual process for now (Phase 1 doesn't have an admin panel yet — you use Supabase's own dashboard, which already has everything needed):

1. **Invite them:** Authentication → Users → **Invite user**. Enter their email. Supabase emails them a link that lets them set their own password and land on `member-hub.html`.
2. **Add their profile:** Table Editor → `members` table → **Insert row**. Set:
   - `id` — open the Authentication → Users list, copy the UUID next to the person you just invited, paste it here
   - `full_name`, `course`, `year_of_study`, `membership_status` (`active` / `pending` / `expired`)
   - `member_type` — one of `member`, `supporting_committee`, `executive_committee`, `senior_sankofa_mentor`, `junior_sankofa_mentor`. Shown on the membership card.
   - `committee_role` — optional free text (e.g. `President`, `Treasurer`). Leave blank for regular members — it only shows up on the card and in Your Details when set.
   - Leave `membership_number` alone — it fills itself in automatically (e.g. `LACMS-482`)

Repeat step 2 for every member. Step 1 (inviting) only needs doing once per person, ever.

Prefer to add their profile before inviting them instead? See [Section 21](#21-adding-a-member-before-theyve-signed-up).

## 6. Test it

Log in as that member at `member-login.html` (or click "Member login" in the nav) and confirm the membership card shows their real name, course, year and membership number.

## 7. Phase 2 — discounts, Sankofa, event registration, MoTM nominations

Run [`db/migrations/003-phase-2-tables.sql`](db/migrations/003-phase-2-tables.sql) in the SQL Editor (same process as before — paste, Run) to add the tables this needs. Then:

- **Partner discounts** — Table Editor → `discounts` → Insert row: `partner_name`, `description`, `code` (optional), `link` (optional), `sort_order` (lower numbers show first). Set `is_active` to false to hide one without deleting it. Shows up on `member-perks.html`.
- **Members-first opportunities** — same idea, in the `member_opportunities` table (`title` instead of `partner_name`). This is separate from the public `opportunities.html` page — it's a members-only list.
- **Sankofa applications** — members apply themselves at `member-sankofa.html`; review them in Table Editor → `sankofa_applications`. Update `status` to `accepted` / `declined` as you go — there's no notification sent automatically, so let people know by email once decided.
- **Event registration** — members register themselves from a "Register" button that appears on `events.html` when signed in (alongside the existing RSVP email link, which still works for everyone). See who's registered for what in Table Editor → `event_registrations`.
- **MoTM nominations** — a real form now shows on `motm.html` for signed-in members (the mailto button stays too, for non-members). Nominations land in Table Editor → `motm_nominations`.
- **Change password** — members can now do this themselves from `member-hub.html`, no email link needed.

Everything here is committee-reviewed manually in Supabase's dashboard, same pattern as member provisioning — there's still no separate admin panel.

## 8. Random membership numbers + Sankofa Circle eligibility

Run [`db/migrations/004-random-membership-numbers-and-sankofa-circle.sql`](db/migrations/004-random-membership-numbers-and-sankofa-circle.sql). This does two things:

- **Membership numbers become random**, not sequential (e.g. `LACMS-482` instead of `LACMS-0001`), so the number can't be used to guess how many members you have. This re-randomizes every existing member's number too — nothing else about their account changes. (If you're setting this up fresh, also run [`005-membership-number-3-digits.sql`](db/migrations/005-membership-number-3-digits.sql) right after — 004 originally generated 5-digit numbers, 005 shortens the format to 3.)
- **Adds `sankofa_eligible`** to the `members` table (defaults to `false` for everyone, including existing rows). Set it to `true` in Table Editor for Medicine and Pharmacy members, and aspiring medics/sixth formers — that's who can see the application form at `member-sankofa.html`. Everyone else sees a note explaining it's not open to them yet, instead of the form.

The Sankofa application itself is now a fuller questionnaire (stage of study, career aspirations, hobbies, social/fitness preference sliders, communication style, meeting frequency, what they want from the Circle) rather than a simple mentor/mentee choice — since every member in a Circle is both mentor and mentee to one another across the years. Review submissions the same way as before, in Table Editor → `sankofa_applications`.

## 9. Branded auth emails

By default, Supabase sends invite/magic-link/reset-password emails using its own plain generic template — no LACMS branding at all. The [`email-templates/`](email-templates) folder has 5 ready-made, LACMS-branded HTML templates (black header, crest, gold tricolor accent, gold CTA button) to replace them:

- [`invite.html`](email-templates/invite.html) — sent when the committee invites a new member (the one currently in use).
- [`magic-link.html`](email-templates/magic-link.html) — passwordless sign-in link, if that's ever enabled.
- [`reset-password.html`](email-templates/reset-password.html) — "forgot password" flow.
- [`confirm-signup.html`](email-templates/confirm-signup.html) — email confirmation, if self-signup is ever enabled.
- [`change-email.html`](email-templates/change-email.html) — confirming an email address change.

**To apply them:** in the Supabase dashboard, go to **Authentication → Emails → Templates**. For each template listed above, open the matching one in the Supabase dashboard, switch to source/HTML view, and paste in the full contents of the matching file from `email-templates/`. Leave anything inside `{{ .ConfirmationURL }}`-style double braces exactly as-is — Supabase fills those in automatically. Each file starts with an HTML comment reminding you of this.

Also worth setting while you're there, under **Authentication → Emails → SMTP Settings** (or the "Sender details" fields): set the **Sender name** to `LACMS` instead of the Supabase default, so invites arrive in inboxes clearly labelled as coming from the society, not from Supabase.

At minimum, apply `invite.html` now since it's the only flow actually in use today — the other four are there ready for whenever those flows get switched on.

## 10. Discount partner address field

Run [`db/migrations/007-discount-address.sql`](db/migrations/007-discount-address.sql). This adds an optional `address` column to `discounts` — fill it in via Table Editor with whatever's most useful for that partner: a real building address, a social media handle, or a website. If filled in, it shows on the card between the partner name and the description; leave it blank to omit it.

Note: the "Lounge 11" discount card always renders in pink regardless of its position in the grid (matched by partner name) — every other discount cycles through gold/green/red/purple automatically based on order.

## 11. Members news feed

Run [`db/migrations/008-announcements-feed.sql`](db/migrations/008-announcements-feed.sql). This creates an `announcements` table and shows a "News & updates" feed on the members hub, between the profile card and the quick links.

To post something, add a row in Table Editor → `announcements`:

- **title** / **body** — the post itself. `body` supports line breaks (typed newlines show as paragraph breaks on the feed).
- **category** — one of `announcement` (gold), `news` (purple), `update` (green), or `urgent` (red). Controls the coloured tag on the post.
- **pinned** — set `true` to keep a post at the top of the feed with a highlighted background, above everything else regardless of date.
- **published_at** — defaults to the moment you create the row; change it if you want to backdate or schedule how a post's date reads.
- **is_active** — set `false` to pull a post from the feed without deleting it.

Members only ever see `is_active = true` posts, pinned first, then newest first.

## 12. Midlands Medics Gala (MMG) portal

Run [`db/migrations/009-mmg-portal.sql`](db/migrations/009-mmg-portal.sql). This builds the whole MMG portal: [mmg.html](mmg.html) (public event info + exclusive gated content), [mmg-login.html](mmg-login.html) (login/signup for people who aren't full LACMS members), and [mmg-hub.html](mmg-hub.html) (an MMG guest's own account page — digital pass, details, access status, change password — the equivalent of member-hub.html for people who aren't full LACMS members). The homepage's two Gala links and the events-page Gala row now point at `mmg.html` instead of the events calendar.

MMG guests are routed to `mmg-hub.html`, not `member-hub.html` — the site-wide "Members hub" header link now checks which table a signed-in session actually belongs to (`members` vs `mmg_guests`) and sends them to the right one, so an MMG-only account never hits a "couldn't find your profile" error.

The site-wide "Member login" nav button (header, avatar, mobile drawer) no longer goes straight to `member-login.html` — it goes to [login.html](login.html) first, a chooser page with two cards: "Lincoln LACMS member" → `member-login.html`, and "MMG attendee or partner committee" → `mmg-login.html`. Both login pages also carry a small "choose a different login" link back to `login.html`, in case someone lands on the wrong one directly (e.g. a bookmark or the footer link, which still points straight at `member-login.html`).

**Before this goes live**, swap the placeholder ticket link — search `mmg.html` for `#mmg-ticket-link-todo` and replace it with wherever tickets are actually sold. Also replace the three `[Placeholder]` paragraphs (Location, Speaker list, Programme & night order) once those details are confirmed.

### Two separate kinds of MMG access

**Existing Lincoln LACMS members** don't need a new account — their normal login already works on the portal. But being a LACMS member doesn't automatically mean being an MMG attendee, so nothing exclusive shows until you flip a flag for them:

- Table Editor → `members` → find the person → set **mmg_attendee** to `true` to unlock location, programme, speaker list and voting.
- Set **mmg_committee** to `true` to *also* unlock the planning-updates feed (this implies attendee access too, no need to set both).

**Attendees and partner-committee members from the other 7 universities** aren't Lincoln students and can't become LACMS members via the Students' Union, so they get their own account instead, self-registered on `mmg-login.html`:

- They fill in name, university, email and password themselves — no invite needed from you.
- Every new signup lands in Table Editor → `mmg_guests` with **access_level** = `pending`, and can see nothing exclusive yet.
- Once you've verified they're legitimate (checking against a ticket list, or who partner committees confirm), change **access_level** to `attendee` or `committee` for them. That's it — the portal picks it up on their next visit.
- Their signup uses Supabase's normal "Confirm signup" email — already branded if you applied the template from [Section 9](#9-branded-auth-emails).

### Planning updates (committee only)

Same pattern as the members feed — add rows in Table Editor → `mmg_updates` (**title**, **body**, **pinned**, **is_active**, **published_at**). Only people with committee-level access (Lincoln `mmg_committee = true`, or guest `access_level = committee`) can see these — enforced at the database level, not just hidden in the page. Shown in three places: `mmg.html`'s committee panel, `mmg-hub.html` (for guest committee members), and `member-hub.html` (for Lincoln committee members).

### Awards voting

Add rows in Table Editor → `mmg_award_categories` — just a **name** (e.g. "Best Dressed") and **sort_order**. Voting is write-in: anyone with attendee or committee access can type any name, one vote per category, and can change their vote while it's open. Set **voting_open** to `false` on a category to lock it (e.g. once the night starts). To see results, use the SQL Editor: `select category_id, nominee_name, count(*) from mmg_votes group by 1, 2 order by 1, count(*) desc;`.

## 13. General MMG updates, night perks and attendee media

Run [`db/migrations/010-mmg-updates-perks-media.sql`](db/migrations/010-mmg-updates-perks-media.sql) (needs migration 009 already applied).

**General MMG updates** (separate from the committee-only planning feed) — add rows in Table Editor → `mmg_attendee_updates` (same fields as `mmg_updates`: title, body, pinned, is_active, published_at). Visible to *everyone* with attendee-or-committee access, on `mmg.html`, `mmg-hub.html` and `member-hub.html` alike — this is the one to use for anything all attendees should see (dress code reminders, timing changes, etc.), keeping it clearly separate from committee-only planning chatter.

**Night-exclusive perks/vouchers** — add rows in Table Editor → `mmg_perks`. Same fields as the LACMS `discounts` table (**partner_name**, **description**, **code**, **address**, **link**, **sort_order**, **is_active**), rendered with the same card style, shown on `mmg.html` under "Perks & vouchers."

**Attendee media uploads** — attendees can upload photos/videos on `mmg.html` for the after-gala gallery/highlight video. This uses Supabase Storage: the migration creates a private `mmg-media` bucket and a policy that only lets someone with attendee-or-committee access upload into their *own* folder (named after their user ID) — nobody can browse or download via the site itself, including other attendees.

To review submissions: Supabase Dashboard → Storage → `mmg-media`, browse by folder. There's no "select" policy for attendees, so this only works from the dashboard (which uses the service role and bypasses storage policies), not from the site.

Files over 200MB are rejected client-side with a friendly message — if you need a higher limit, that's enforced both in `js/members.js` (`MMG_MEDIA_MAX_BYTES`) and in Supabase's own per-bucket file-size limit (Dashboard → Storage → `mmg-media` → bucket settings), so raise both if needed.

## 14. Member of the Semester (was Member of the Month) — now editable from Supabase

Run [`db/migrations/011-motm-winners-table.sql`](db/migrations/011-motm-winners-table.sql). Member of the Semester is now fully data-driven — add/edit rows in Table Editor → `motm_winners` instead of asking me to edit the site's HTML.

- **This semester's winner**: add a row with **is_current** = `true`. Fields: **full_name**, **course**, **year_of_study**, **month_label** (the label shown on the badge; use the semester, e.g. "Semester A 2026/27" — the column keeps its old name), **photo_url** (optional — a public image URL; leave blank for the placeholder silhouette), **quote** (optional), **bio**, **tags** (optional, e.g. `{Community,Leadership,Impact}`). Only ever have one row marked `is_current`.
- **Past honourees**: add rows with **is_current** = `false` — these show in the "Past Honourees" archive carousel automatically, newest first (controlled by **sort_order**).
- **is_active**: set `false` on any row to pull it from the site without deleting it.

If there's no current-winner row yet, both `motm.html` and the homepage teaser show a graceful "To be announced / coming soon" state instead of anything looking unfinished — no need to add a placeholder row just to avoid that.

Nominating is a LACMS member exclusive — MMG-only guest accounts now see a locked message instead of the form, enforced at the database level (not just hidden in the UI), so it can't be bypassed via a direct API call either.

## 15. Opportunities — public preview, gated, one source of truth

Run [`db/migrations/012-opportunities-public-and-seed.sql`](db/migrations/012-opportunities-public-and-seed.sql). This adds a **category** column to `member_opportunities`, opens it up to public (anon) read, and seeds it with the same 5 example opportunities that used to be hardcoded on `opportunities.html`.

`opportunities.html` and member-perks.html's "Members-first opportunities" section now both read from this **same table** — there's only one place to manage opportunities going forward: Table Editor → `member_opportunities` (title, description, category, link, sort_order, is_active).

On the public `opportunities.html` page specifically:
- **Signed-out visitors** see the first 2 (`OPPORTUNITIES_PREVIEW_COUNT` in `js/members.js`), with the rest rendered behind a blurred gradient and a "Sign in to see more" card.
- **Signed-in LACMS members** see the full list, no gate.
- **MMG-only guests** are treated the same as signed-out visitors here — this is a LACMS member benefit specifically, not an MMG one.

The RLS policy on `member_opportunities` allows public read now (previously `authenticated` only) — this is a deliberate choice: these are recruitment postings, not sensitive data, so the "members only" framing is about encouraging sign-up, not real data protection. The gating itself happens in `js/members.js`, not the database.

## 16. Discount/perk codes — reveal instead of shown outright

Discount codes (LACMS `discounts` and MMG `mmg_perks` alike) are now hidden behind a "Reveal code" button rather than shown in plain text — blurred until clicked, then a "Copy" button appears next to it. No setup needed; this is purely front-end (`renderCodeReveal()` in `js/members.js`, shared by both discount card renderers) and works automatically for any row that has a **code** filled in.

## 17. Gallery submissions

Run [`db/migrations/013-gallery-submissions-and-news.sql`](db/migrations/013-gallery-submissions-and-news.sql) (also covers News below). LACMS members can now submit photos/videos on `gallery.html` for the committee to review — same pattern as the MMG media uploads, into a private `gallery-submissions` bucket, one folder per member.

To review submissions: Supabase Dashboard → Storage → `gallery-submissions`, browse by folder. Approved photos/videos don't go live automatically — copy them into `Media/ACMS Gallery/` and add the filename to the `FILES` array near the top of `gallery.html`'s inline script, same as any other gallery photo.

## 18. LACMS News — a real feed, editable from Table Editor

Same migration as above creates `news_posts`, `news_likes`, and `news_comments`, and seeds three placeholder posts so [news.html](news.html) isn't empty on first load — edit or delete them from Table Editor whenever you're ready.

**Posting news** — add rows in Table Editor → `news_posts`:
- **title** / **body** — the post itself. `body` supports line breaks.
- **image_url** — optional, a public image URL shown at the top of the post.
- **pinned** — keeps a post at the top with a highlighted gold background, above everything else regardless of date.
- **published_at** — defaults to now(); change it to backdate or schedule how a post's date reads.
- **is_active** — set `false` to pull a post without deleting it.
- **like_count** / **comment_count** — don't edit these by hand, they're kept in sync automatically by triggers whenever someone likes or comments.

**Who sees what**: the news feed itself (posts, and their like/comment counts) is fully public — anyone can browse `news.html`, signed in or not. Liking and commenting are LACMS-member exclusives (not available to MMG-only guests): a guest sees a "Log in as a LACMS member" prompt in place of the comment box, and clicking Like sends them to the login chooser. This is enforced by RLS, not just hidden in the UI — individual like/comment rows are never readable by anyone except the member who made them (and the committee, via the dashboard), only the aggregate counts on `news_posts` are public.

To moderate a comment: Table Editor → `news_comments`, delete the row — `comment_count` on the parent post updates automatically via the same trigger.

## 19. The LACMS Network — a member directory

Run [`db/migrations/014-network-directory.sql`](db/migrations/014-network-directory.sql). This builds [member-network.html](member-network.html), reachable from the members hub ("View the Network" / the pink "Meet the LACMS Network" card) — a directory of every active LACMS member, grouped by course then year, plus a separate section for the external healthcare professionals supporting Sankofa mentorship.

**Members are added automatically** — anyone with `membership_status = 'active'` in the `members` table shows up in the Network the next time it loads, grouped under their **course** and **year_of_study**, with committee members carrying a role badge (from **committee_role**/**member_type**). There's nothing to add by hand for this part; it's the same table you already manage from every other feature.

Because the `members` table's RLS only ever allowed a member to read their own row (by design — it holds email and membership number), the directory reads through a new `get_network_members()` function instead of the table directly. It's `security definer` so it can see every row internally, but it re-checks the caller is themselves an active LACMS member before returning anything, and only ever returns the safe subset of columns a directory card needs (name, course, year, role, LinkedIn, bio) — email and membership number are never exposed to other members.

**LinkedIn and bio are self-service** — from the members hub, "Edit network profile" opens a small form (LinkedIn URL, a 280-character bio) that saves into a new `member_profiles` table, kept deliberately separate from `members` itself so a member editing their own profile can never touch committee-controlled fields like membership status. Both fields are optional; leaving them blank just means a plainer card with no LinkedIn button and no bio in the profile modal.

**Professionals** (senior doctors/consultants, alumni doctors, pharmacists, and others supporting Sankofa) aren't LACMS members and don't fill in their own profile — add them in Table Editor → `network_professionals`: **full_name**, **title** (e.g. "Consultant Cardiologist"), **organisation** (optional), **category** (`senior_doctor` / `alumni_doctor` / `pharmacist` / `other` — controls which label they carry), **bio**, **linkedin_url**, **photo_url** (optional — leave blank for the initials avatar), **is_active**, **sort_order**. They render in their own section below the member courses, visible to LACMS members and to signed-in professionals alike. See [Section 20](#20-professional-accounts-hub-access-for-doctors-and-pharmacists) for how they actually get an account and hub access.

The directory has a live search box (filters by name/course/role as you type) and every card opens a modal with the fuller bio and a styled LinkedIn button when one's set.

## 20. Professional accounts — hub access for doctors and pharmacists

Run [`db/migrations/015-professional-accounts.sql`](db/migrations/015-professional-accounts.sql) (needs migration 014 already applied). This is what turns a `network_professionals` row into a real account with members-hub access, automatically, the first time they log in — no manual UUID-pasting needed.

**To invite a professional:**
1. Add their row in Table Editor → `network_professionals` as before ([Section 19](#19-the-lacms-network--a-member-directory)), but now also fill in **email** — this has to match exactly the address you invite them with in step 2.
2. Supabase Dashboard → Authentication → Users → **Invite user**, using that same email. They'll get the branded invite email (same template as members) and set their own password.
3. That's it. The moment they finish setting their password, they land on `member-hub.html`, which automatically links their new account to the `network_professionals` row by matching the email — no further setup from you.

If you have professionals already in the table from before this migration, add their email addresses now (Table Editor) so they can be claimed the next time each of them logs in.

**What a professional account can access**: the Network (browsing members and other professionals), Discounts & members-first opportunities, and Member of the Semester nominations — same as a full LACMS member. **What it can't**: applying for a Sankofa Circle — the hub shows a "Coming soon" card in that spot instead, since a dedicated Sankofa platform for professionals (seeing who's in their circle, etc.) is planned as a separate future build, not part of this feature.

Under the hood, this works through two new functions: `claim_professional_profile()` links the account (`security definer`, since before claiming they have no RLS access to their own row yet), and `is_professional()` is the same shape as `is_lacms_member()` — used by the Network directory and MoTM nomination policies to grant professionals the same access as members without duplicating logic. Discounts and opportunities needed no database changes — both were already open to any authenticated user or the public respectively; the gating there is purely about which UI a signed-in professional sees.

## 21. Adding a member before they've signed up

Run [`db/migrations/016-pending-members.sql`](db/migrations/016-pending-members.sql). This is what [Section 5](#5-add-your-first-member)'s original two-step process couldn't do: `members.id` is a person's Supabase Auth UUID, which only exists once they've actually signed up — trying to add their profile first hits `null value in column "id" ... violates not-null constraint`, since there's no UUID yet to put there.

**To pre-add someone:**
1. Table Editor → **pending_members** → Insert row. Same fields as `members` — **email** (this has to match exactly what you invite them with next), **full_name**, **course**, **year_of_study**, **member_type**, **committee_role**, **sankofa_eligible**, **mmg_attendee**, **mmg_committee** — just no `id` or `membership_number`, since those don't exist yet.
2. Whenever you're ready, invite them: Authentication → Users → **Invite user**, using that same email.
3. Done. The moment they set their password and land on the members hub, their `pending_members` row is automatically turned into a real `members` row (membership number generated as normal) and removed from `pending_members` — no manual UUID-pasting needed.

The original process from Section 5 (invite first, copy the UUID, add the `members` row yourself) still works exactly as before if you prefer it — this is an alternative for when you want someone's profile ready and waiting before they've had a chance to sign up, not a replacement. Nobody can read or write `pending_members` directly, from the site or via the API — not even a signed-in member — it's only ever touched from Table Editor and by the `security definer` `claim_member_profile()` function.

## 22. Pending members in the Network, and card styling

Run [`db/migrations/017-pending-members-network-visibility.sql`](db/migrations/017-pending-members-network-visibility.sql) (needs migration 016 already applied). Someone you've pre-added in `pending_members` ([Section 21](#21-adding-a-member-before-theyve-signed-up)) now shows up in the Network too, grouped under their course/year like everyone else, with a muted, dashed "Pending" card instead of a normal one — so other members can see they're on their way in, without it looking like a confirmed profile.

**To hide a pending person from the Network** (but keep them pending — they'll still be claimed normally once they sign up): Table Editor → `pending_members` → set **visible_in_network** to `false` on their row.

**Network card styling**, tightened up in the same pass:
- The role/category badge on every Network card now sits at a fixed position at the bottom, regardless of how many lines the name or title above it wraps to.
- Committee and Supporting Committee cards are always gold with a slow pulsing glow — the colour now fills the whole card, not just the left edge — regardless of which course accent colour their section landed on.
- Professional cards are always green, also filling the whole card. Same "special" treatment as committee, different colour, no glow — so the two read as distinct at a glance.
- Regular member cards are unchanged: a plain card with the course section's accent colour on the left edge only.

## 23. Perks, Sankofa applications and MoTM nominations — committee-only for now

No migration needed — this is a front-end change only. Discounts & members-first opportunities, Sankofa Circle applications, and Member of the Semester nominations aren't actually live yet, so — until you're ready to launch each one — only committee members (Executive or Supporting Committee **member_type**) see the real card and page; everyone else (regular members and professionals) sees a visually locked "Coming soon" card on the hub, and a matching locked message if they go to the page directly (`member-perks.html`, `member-sankofa.html`, `motm.html#nominate`).

This is entirely driven by `member_type` — there's no separate switch to flip. **To launch one of these features for everyone**, that's a code change (removing the committee check in `js/members.js` — search for `checkIsCommittee`), not a Table Editor setting; ask me when you're ready and I'll flip it.

The homepage's "Discounts & Opportunities" card follows the same rule — it only unlocks to link to `member-perks.html` for committee members, staying on the locked default (pointing at `member-login.html`) for everyone else, since there's no point linking anywhere that just shows "Coming soon".

## 24. Fix: professionals couldn't save a Network bio

Run [`db/migrations/018-professional-network-profile-fix.sql`](db/migrations/018-professional-network-profile-fix.sql) (needs migration 015 already applied). A professional saving their LinkedIn/bio from "Edit network profile" on the members hub hit `new row violates row-level security policy for table "member_profiles"` — the insert policy from Section 19 only ever checked `is_lacms_member()`, so a professional (who isn't a LACMS member) could never create their first row there. This adds the same `is_professional()` check used everywhere else a professional needs member-equivalent access.

## 25. Fix: a professional's saved bio didn't show on their own Network card

Run [`db/migrations/019-professional-bio-linkedin.sql`](db/migrations/019-professional-bio-linkedin.sql) (needs migration 015 already applied). Fixing Section 24 let a professional save without an error, but the bio still didn't appear on their card — "Edit network profile" always wrote to `member_profiles`, which only the LACMS-member side of the directory reads. A professional's own card comes from their `network_professionals` row instead, which has its own separate `bio`/`linkedin_url` columns.

The form now saves to the right place automatically depending on who's signed in — no Table Editor changes needed, and nothing to configure. Under the hood, a professional's save goes through a new `update_professional_profile()` function rather than a direct table update, so they can only ever touch their own bio and LinkedIn — not their committee-set title, category or active status, which live in the same table.

## 26. "Just joined the Network" activity feed

Run [`db/migrations/020-network-join-notifications.sql`](db/migrations/020-network-join-notifications.sql) (needs migration 015 already applied). No setup after that — it's fully automatic.

**How it works**: a database trigger fires every time a new row lands in `members` — whether that's you adding someone the normal way, or a `pending_members` row getting claimed automatically on someone's first login ([Section 21](#21-adding-a-member-before-theyve-signed-up)). Either way, it logs a `network_join_events` row (name, course, year, captured at that moment — so the feed still reads correctly even if that member's details change later, or they eventually leave).

**Where it shows up**:
- **member-hub.html** — pinned permanently at the very top of the page, above even the membership card, so it's the first thing anyone sees after logging in. A small one-line banner ("Kwame Asante and 2 others just joined the Network") whenever someone's joined in the last 14 days. It disappears on its own once there's been no activity for a while, rather than sitting there claiming to be "recent" forever.
- **member-network.html** — a compact single-line ticker near the top of the directory itself, showing one join at a time, auto-advancing every 6 seconds through up to the 12 most recent, with prev/next arrows, a "3 / 12" counter, and swipe support on mobile. Hovering or focusing it pauses the auto-advance; it respects reduced-motion settings too. This is deliberately compact (one fixed-height row) so it never grows the page, however much has happened since someone last visited.
- Click **View all** on the ticker to open the complete, permanent history — every join ever logged, oldest included, in a scrollable list ("5 hours ago", "5 days ago", "4 months ago" and so on). Nothing here is ever pruned or limited to a recent window.

**To hide a specific announcement** (without deleting the join record itself): Table Editor → `network_join_events` → set **is_visible** to `false` on that row.

**Existing members show up too** — run [`db/migrations/021-backfill-network-join-events.sql`](db/migrations/021-backfill-network-join-events.sql) once, straight after 020. The trigger only logs members added from that point on; this one-off backfill adds a join event for everyone already in `members`, using their real join date (`members.created_at`) so the history and relative times ("5 days ago") are accurate for people who joined long before this feature existed, not just "just now". Safe to run more than once if you're ever unsure whether it's been done.

**Professionals show up too** — run [`db/migrations/022-professional-join-events.sql`](db/migrations/022-professional-join-events.sql) (needs 020 already applied). Same idea as members: a trigger logs a join event the moment you add someone to `network_professionals`, and existing professionals are backfilled using their own `created_at`. Nothing else to configure — the hub banner and the Network ticker both already read from the same table, so professionals just start appearing in both.

**On the Network page, the ticker colours each slide to match that person's real card** — a member's course accent (whatever colour that course's section currently has, e.g. gold for Medicine), a fixed green for a professional (same as the Professionals section), and committee's gold pulsing glow overriding either. This is computed from the live directory as it renders, so if a course's colour ever shifts (new courses appearing/disappearing changes the cycle), the ticker always matches what's actually on the page below it rather than drifting out of sync.

## 27. MMG ticket countdown

No migration needed — this is a front-end change only. The "Get your ticket" button on `mmg.html` is now a live countdown to **12 October 2026** (when tickets actually go on sale), ticking down in days/hours/minutes/seconds. Once that date passes, it automatically swaps to "Tickets are live — check back for the link!" — update `mmg.html` with the real ticket link at that point (search for `ticket-countdown-live` in `css/styles.css` if you want to restyle that moment, or ask me and I'll wire up the real button then). To change the release date, edit the date in `js/main.js` — search for `ticketTarget`.

## 28. Announcement bylines — say who a post is from

Run [`db/migrations/023-announcement-posted-by.sql`](db/migrations/023-announcement-posted-by.sql). Adds an optional **posted_by** field to `announcements` (Table Editor) — e.g. "Nevin Boakye, President" or "LACMS Committee" — shown as a small byline under the post on the members hub feed. Leave it blank on any post and no byline shows, so nothing changes for existing announcements until you fill it in.

## 29. MMG update bylines too

Run [`db/migrations/024-mmg-update-posted-by.sql`](db/migrations/024-mmg-update-posted-by.sql). Same **posted_by** field as Section 28, added to both `mmg_updates` (the committee-only planning feed) and `mmg_attendee_updates` (the general feed all attendees see) — add it in Table Editor on either table, same as announcements. Both feeds share one render function, so this covers every place they show up (`mmg.html`, `mmg-hub.html`, and the MMG sections on `member-hub.html`) in one go.

## 30. President's activity dashboard

Run [`db/migrations/025-president-dashboard.sql`](db/migrations/025-president-dashboard.sql) (needs migrations 009, 015, 016 already applied). A private, president-only page — `president-dashboard.html` — showing every account on the site (LACMS members, professionals, pending invites, and MMG/partner-university guests): who's finished setting up, when they last logged in, and who's on the site right now.

**Who can see it**: exactly one Supabase Auth account, hardcoded by its user ID in `is_president()` (SQL) and `PRESIDENT_UID` (`js/members.js`) — not a role like `committee_role = 'President'`, so it never accidentally follows a Table Editor edit. The dashboard card only appears on the members hub for that one account, and even if someone guessed the page's URL directly, every `president_get_*` function it calls independently checks `is_president()` on the database side and refuses anyone else — the page-level check is just a UX shortcut, not the actual security boundary. **If the presidency ever changes hands**, update the UUID in both of those places (ask me and I'll do it) — Authentication → Users in the Supabase dashboard is where you find the new account's ID.

**How "fully set up" is tracked**: a new `activated_at` column on `members`, `network_professionals` and `mmg_guests`, set automatically — for members/professionals, the moment they finish `updateUser({password})` on the invite flow; for MMG guests, the moment their self-signup completes (there's no separate password step for them). This is deliberately not inferred from Supabase's own `last_sign_in_at`, since that timestamp gets set the moment an invite link is opened — before a password is ever chosen — which is exactly the bug from earlier this session. The dashboard actually surfaces that distinction: anyone who has a login recorded but never finished setup shows as **"Invite opened, not finished"** rather than being lumped in with people who never opened their invite at all.

**How "online now" is tracked**: a lightweight heartbeat, not a live connection — `js/members.js` upserts a timestamp to a new `member_presence` table every 30 seconds for whoever's signed in, on any page, regardless of account type. The dashboard treats anyone seen in the last 5 minutes as online, which at a 30-second beat is a wide safety margin — ten missed beats' worth — before someone actually using the site would ever wrongly drop out of "online". The dashboard page itself also re-beats its own presence every time it loads or refreshes (not just relying on the site-wide heartbeat's own independent timing), so the person actually looking at the dashboard can never see themselves show as offline. It also auto-refreshes every 45 seconds (only while the tab is actually visible) so this stays current without manual reloading.

**Layout**: a prominent green "Online right now" panel right at the top — the first thing on the page — then a stats row, then **LACMS Members and Professionals together in one activity feed**, most-recently-active first, not segregated by account type or grouped by course/year — whoever's using the site right now rises straight to the top regardless of whether they're a student or a supporting professional. "Needs a nudge" (invited but not yet set up, including still-pending invites from `pending_members`) comes after that, and MMG/partner-university guests are last, still grouped by access level (Committee / Attendee / Pending review) since that's a meaningful tier, not an academic grouping. Each member's avatar still carries their course's colour from the Network page (Medicine gold, then green/red/purple as further courses appear) purely as a visual identifier, independent of the sort order; a professional keeps the fixed Network green.

**One-click correction**: whether someone genuinely finished setup can't always be told apart from "only ever opened the invite" using the data Supabase exposes — both look identical from the outside (see [Section 33](#33-fix-false-logged-in-status-and-a-manual-override-for-the-ones-auto-detection-cant-tell) below). Any row that isn't yet marked as set up shows a **"Mark active"** button — use it once you have direct confirmation from that person (starting with yourself) rather than guessing.

No Table Editor setup needed beyond running the migrations — everything else is automatic.

## 31. Fix: dashboard failed to load with a "structure of query" error

Run [`db/migrations/026-president-dashboard-email-type-fix.sql`](db/migrations/026-president-dashboard-email-type-fix.sql) (needs migration 025 already applied). `auth.users.email` is actually `character varying(255)` in Postgres, not `text` — the three `president_get_*` functions that join `auth.users` declared their return type as plain `text`, which Postgres rejects as a mismatch. This just adds an explicit `::text` cast; nothing else changes.

## 32. Dashboard: fixed false "online" status, added a live Online Now panel, and a redesign

No migration needed — front-end only.

**Fixed**: someone who's only ever clicked an invite link (but never finished choosing a password) already has a live Supabase session — that was enough for the site-wide presence heartbeat to record them, making them wrongly appear "online" on the dashboard even though they can't actually sign back in. "Online" now also requires `activated_at` to be set, so someone stuck mid-invite correctly shows **"Invite opened, not finished"** instead.

**New — "Online right now"**: a dedicated, glowing green panel pinned at the very top of the page, above the stat tiles — a pulsing dot, a live count, and a chip per person actually online. It's the one thing on the page designed to be seen at a glance rather than read.

**New — search**: one search box filters every section at once (online panel, needs-a-nudge, members, professionals, MMG guests), collapsing any course/year group left with nothing visible inside it.

**New — live "Updated Xs ago" + manual refresh**: the existing 45-second auto-refresh now has a visible ticking label and a refresh button, so it's obvious the data is current without needing to guess.

**New — colour-coded by account type**: member/professional/MMG guest avatars now use the same gold/green/purple language as the Network page, so account type reads at a glance across every roster row.

## 33. Fix: false "logged in" status, and a manual override for the ones auto-detection can't tell

Run [`db/migrations/027-fix-false-activation-and-manual-override.sql`](db/migrations/027-fix-false-activation-and-manual-override.sql) (needs migration 025 already applied).

**The bug**: migration 025's one-off backfill marked anyone with *any* `last_sign_in_at` as fully activated — but `last_sign_in_at` gets set the instant an invite link is opened, before a password is ever chosen. That backfill accidentally credited "opened the invite" as "finished setting up", which is exactly backwards — it's why committee members who told you directly they couldn't log in were still showing as active.

**The honest limit**: there's no way to tell "opened it and got stuck" apart from "opened it and finished" from `auth.users` alone — both look identical. Rather than guess again with a cleverer heuristic that could just as easily be wrong the other way, this migration **reverts** the incorrect backfill (only the rows it actually touched — anyone activated for real, through the normal password-set flow, is untouched) and adds a **manual override** instead.

**"Mark active" button**: every roster row that isn't yet activated now has a small "Mark active" button — one click, no Table Editor needed. Use it for anyone you have direct confirmation from (starting with your own account, and anyone like Roberta who's told you it worked). Going forward, every *new* invite is still tracked automatically and correctly — this override is only for the accounts affected by the old backfill.

**Also fixes "I'm on the dashboard right now but it doesn't say I'm online"**: the page now explicitly refreshes your own presence and waits for it to land before its first data fetch, closing a timing gap where the dashboard could momentarily read your presence before that page-load's own heartbeat had finished writing.

## 34. Fix: "Active just now" not counted in the online number, tighter presence, sort by activity

No migration needed — front-end only.

**The bug**: the "Active · X ago" label and the online/count logic were reading two different signals. The label fell back to `last_sign_in_at` when there was no heartbeat yet, so it could show "Active · Just now" from a fresh login — while the online check only ever looked at the heartbeat (`last_seen_at`), missed that same fresh login, and didn't count them. Both now read from one shared function, so the label and the count can never disagree again.

**Tighter presence, still just a heartbeat, not a live socket**: the site-wide beat interval dropped from 2 minutes to 30 seconds, giving the 5-minute online window ten missed beats of headroom instead of two. The dashboard also re-beats its own presence on *every* load and refresh now, not just the first one — so however long you leave the tab open, your own row can't go stale.

**"Active" is now green**, not a neutral grey pill, so a genuinely-active person stands out from someone who's merely been invited.

**Members, Professionals and each MMG tier are now sorted by most-recently-active first** — course/year grouping is gone from the Members section entirely. Each member's avatar still carries their course's Network colour (computed fresh each load, so it can never drift out of sync with the actual Network page), it's just no longer used to group rows into sections.

**Also fixed**: a long course + year detail line (e.g. "Medicine BMBS BMedSci · Year Three") could overflow past its column and visually collide with the status pill next to it — the wrapping element was missing `min-width: 0`, the usual cause of an ellipsis rule not actually kicking in inside a flex/grid layout.

## 35. Dashboard card moved first; Members and Professionals merged into one feed

No migration needed — front-end only.

**Hub card order**: the "Platform Activity Dashboard" card is now the first card in the members hub's quick-links grid, ahead of "Meet the LACMS Network".

**Members and Professionals are no longer two separate sections** — they're one combined, most-recently-active-first roster, exactly as described in [Section 30](#30-presidents-activity-dashboard)'s updated layout above. "Needs a nudge" moved down below it, so the top of the page leads with who's actually active rather than who still needs chasing up.

## 36. "Forgot your password?" on every login

No migration needed — front-end only. Every login page now has a working password reset, covering every account type:

- **`member-login.html`** — covers LACMS members, committee, and professionals (they all share this one login form). A "Forgot your password?" link swaps in an email-only form; submitting it sends Supabase's own reset email and shows a confirmation message. The link in that email lands back on this same page with a recovery token in the URL, which the page already knew how to handle from the invite-link fix earlier — it shows the same "set a new password" form, and afterwards sends them to `member-hub.html` as normal.
- **`mmg-login.html`** — same "Forgot your password?" link and flow for MMG/partner-university guest accounts, sending them to `mmg-hub.html` afterwards instead. This page didn't have *any* password-reset handling before — self-registered guests choose their password once at signup and had no way back in if they forgot it. It's genuinely new here, not just extended: a `mmg-set-password-form` was added, and the recovery-link detection had to be built from scratch (reusing the exact same pattern as `member-login.html`).

**A real bug caught and fixed while building this**: `mmg-login.html`'s "already signed in? skip straight to the hub" check didn't know about recovery links, and a password-reset link *also* establishes a live session immediately, the same as an invite link does. Without the fix, clicking a reset link would have bounced a guest straight to `mmg-hub.html` before they ever got to actually type a new password. The check now excludes the recovery-flow case, matching how `member-login.html` already handled it correctly.

To customise the reset email's wording/branding, see [Section 9](#9-branded-auth-emails) — the same `email-templates/` folder covers this one too (`reset-password.html`), it just hasn't been applied yet since this flow wasn't in use until now. Apply it the same way as `invite.html`: Authentication → Emails → Templates → the matching template → paste in.

## 37. Join history no longer shows the same person twice

No migration needed — front-end only.

If someone's account ever gets recreated (most commonly: they were stuck on a broken invite, you deleted the old auth user and added them fresh) their old and new `network_join_events` rows both stayed in the database — which meant the join history, the Network ticker, and the "X and N others just joined" hub banner could all show the same person's name twice, once for each account.

They're now deduped by name (case/whitespace-insensitive) everywhere `network_join_events` is read, always keeping the most recent event and discarding the older one — nothing to configure, and nothing changes for anyone who's only ever had one account.

## 38. Site-wide "Back" button, and a fix for overlapping text on mobile Network cards

No migration needed — front-end only.

**Back button**: every page now has a "Back" button at the top of the main content, styled the same on desktop and mobile. It prefers real browser history — but only when the visit actually came from somewhere else on the site — so it takes you to wherever you were before, one step back, the way a normal back button should. If there's nothing to go back to (someone opened the page directly — a bookmark, a shared link, a fresh tab), it sends them to the homepage instead of leaving them on a dead click or bouncing them off the site entirely.

**Network cards overlapping on mobile**: a member's name and course/year line could render on top of each other on some phones. Two things were fixed: the card was missing `min-width: 0`, the same flex/grid shrink bug already fixed once on the president dashboard's roster rows earlier ([Section 34](#34-fix-active-just-now-not-counted-in-the-online-number-tighter-presence-sort-by-activity)) — without it, a grid item won't shrink below its content's natural width, so long text can spill into the row below it. The card's meta line also had a small negative top margin (`margin-top: -6px`) pulling it closer to the name above — a fragile trick that depends on exact font-rendering metrics being the same across browsers, which they aren't always on mobile. That negative margin is gone; spacing between the name and meta line now comes from the card's normal `gap` instead.

To insert Back on any *new* page going forward, add this as the first thing inside `<main id="main">`:

```html
<div class="container back-nav">
  <button type="button" class="back-button" data-back-button>
    <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
    Back
  </button>
</div>
```

No extra JS needed — `js/main.js` already wires up every `[data-back-button]` on the page.

## 39. Homepage back button removed; the *real* mobile Network glitch found; forgot-password auto-login race fixed; link/image fields hardened against script URLs

No migration needed — front-end only.

**No Back button on the homepage.** There's nowhere sensible for "back" to go from the homepage itself, so it's the one page without one.

**The actual mobile Network glitch, found from a real screenshot**: Section 38's Network-card fix was a reasonable defensive change, but it turned out not to be what you were actually seeing — a screenshot showed the real culprit is the "X just joined the Network" ticker at the top of the Network page, not the member cards below it. On a narrow screen its name text wraps onto several lines, but the prev/next arrow buttons and the "2 / 12" counter stayed vertically centred against the *whole* ticker row — so as the text grew taller, those controls drifted down into the middle of it, landing visually on top of the wrapped text. Fixed by giving the prev/next/counter/"View all" controls their own row underneath the text on mobile, instead of trying to keep everything on one line.

**Forgot-password could skip straight past the "choose a new password" step.** Confirmed real: Supabase's client library auto-detects the reset link's token in the URL and can silently establish a live session *and clean the token out of the URL* before the page's own check for "is this a password reset?" ever gets to look at it — a race, not something that failed every time, which is why it wasn't consistent. When it lost that race, the page saw an already-signed-in session with nothing marking it as a reset, and took the visitor straight to the hub without ever asking for a new password. Fixed by also listening for Supabase's own `PASSWORD_RECOVERY` event, which fires reliably regardless of that timing — it now has the final say over the URL check, so a reset link always lands on the set-password form.

**Security pass**: went through every place a database field is written into the page as a link or image (`href`/`src`) and confirmed one real gap — a member's own LinkedIn URL (self-edited from their hub, unlike most other link fields on the site which only committee can set) was inserted with no check on its scheme. Anyone could have set it to a `javascript:` URL, which would then run in *any other member's* browser the moment they clicked "View LinkedIn" on that profile. A shared `safeUrl()` helper now sits in front of every such field site-wide (LinkedIn links, discount/opportunity/perk links, MoTM and profile photos, news images) — only `http(s)`, `mailto:` and `tel:` links are ever rendered; anything else is silently dropped. Everything else checked (announcements, news posts, comments, feed items, roster names) was already going through the existing `escapeHtml()` and had no issue.

## 40. The ticker fix above still wasn't it — here's the actual cause

No migration needed — front-end only.

Section 39's ticker fix (giving the controls their own row) was a real improvement but a second screenshot showed the overlap was still happening — it was never the controls colliding with the text at all. The title (`network-ticker-item-title`) and the meta line (`network-ticker-item-meta`) are flex siblings inside `.network-ticker-item`, aligned with `align-items: baseline`. That's fine as long as both stay on one line each — but once the title starts wrapping to two or three lines on a narrow screen, a wrapped flex item's baseline is measured from its *first* line only. The meta line (which was still `white-space: nowrap`) was being positioned relative to that first line, not below the title's full wrapped height — so it rendered on top of the title's second/third line instead of underneath it.

On mobile, `.network-ticker-item`'s children now stack as plain blocks (`display: block`) instead of staying flex siblings, and the meta line wraps too — removing the baseline calculation from the picture entirely rather than trying to out-clever it. Verified against a self-contained reproduction with both a short name and a deliberately very long name + course string, at 375px width, confirming no overlap either way.

## 41. Ticker: time now on its own line under the name

No migration needed — front-end only.

The "X just joined the Network" ticker used to run everything together on one line under the name — course, year and "X ago" all joined with `·`. It's now three lines: the name, then just the time (e.g. "5 hours ago") directly underneath, then the course/year (or, for a professional, their title) below that. This also made the earlier flex/baseline layout unnecessary — `.network-ticker-item` is a simple top-to-bottom column now on every screen size, not just mobile, so there's one layout to reason about instead of a desktop one and a mobile override.

## 42. Site-wide scroll motion — reveal-on-scroll, header shrink, hero parallax, back-to-top

No migration needed — front-end only. This is the biggest visual change of the whole project so far: the site no longer just sits there fully rendered the moment a page loads — cards, rows and sections now fade and lift into place as they scroll into view, the same way most modern sites feel.

**How it decides what animates** — `js/main.js` auto-detects the site's own existing card/row/list classes (`.card`, `.network-card`, `.feed-item`, `.opp-row`, `.impact-card`, `.roster-row`, `.programme-card`, `.mmg-timeline-item`, section headers, and more) rather than requiring every page's HTML to be hand-annotated one element at a time. A single shared `MutationObserver` also catches anything `js/members.js` renders later from Supabase — network cards, feed posts, roster rows, ticker items, search results — so content that only exists after a database fetch animates in correctly too, not just what was already in the page's HTML at load.

**What it actually does, page-wide:**
- **Reveal-on-scroll** — each element fades up into place the first time it crosses into view, with a small stagger between siblings in the same grid/list so a row of cards cascades in rather than popping all at once.
- **Header shrink** — the site header tightens up (less padding, a stronger background, a subtle shadow) once you've scrolled a short way down, and relaxes back at the top.
- **Hero parallax** — the homepage's hero image drifts at a slightly different speed than the page scrolls, a classic depth effect, done with a translate that's recalculated every frame rather than a CSS transition (transitions lag behind fast scrolling; this doesn't).
- **Scroll-progress bar** — a slim gold-to-green line pinned to the very top of the viewport, tracking how far down the current page you are.
- **Back-to-top button** — appears bottom-right once you've scrolled far enough that "back to top" is actually useful, gone again near the top.
- **Count-up numbers** — the homepage's "Our Impact" stats (and the president dashboard's stat tiles) count up from 0 the first time they scroll into view instead of just appearing as static text.

**Reduced motion is a hard opt-out, not "less motion".** Every single piece above checks `prefers-reduced-motion: reduce` and, for anyone with that set, skips straight to the finished state — content is immediately visible, the header doesn't animate its transition, parallax doesn't run. Nothing auto-plays or moves for a reduced-motion visitor.

**A few components already had their own hand-built entrance animation** (the Opportunities list, the members' feed, news posts, programme cards, the MMG programme timeline, and the join/MMG hero's "why it exists" list) — these played once on page load or on render, regardless of whether the element was ever actually scrolled into view, which is a different thing from what was asked for here. They're now unified onto the same scroll-triggered system as everything else, so the whole site behaves consistently instead of two different animation approaches existing side by side. Two exceptions were deliberately left untouched: the MMG "signed in" welcome strip and the digital membership/attendee card, both of which are single, always-above-the-fold elements where a scroll-trigger would never actually get a chance to differ from "just show it" — they keep their simple page-load fade.

## 43. Fix: reveal-on-scroll triggered too late, especially on mobile

No migration needed — front-end only.

Section 42's reveal system waited until an element was well into the viewport before fading it in (shrinking the trigger zone inward by 8%, requiring 12% of the element visible) — the intent was to avoid triggering the instant something barely peeked in, but in practice it meant scrolling noticeably further than expected before the next thing appeared, worse on short mobile screens where that margin ate a larger share of the visible area. It now pre-triggers while an element is still up to 15% of a screen's height *below* the visible area, so by the time it's actually scrolled into view it's already animating in (or finished). Measured directly: an element that previously needed to be well inside the viewport now starts revealing while still ~55px below the fold on a mobile-sized screen. The fade itself is also quicker (0.5s, was 0.7s) and the stagger between cards in the same grid is tighter (up to 0.225s total, was 0.42s).

## 44. Member hub experience — personalized greeting, a real digital card, loading skeleton, "New" badges

No migration needed — front-end only. A pass specifically over the member experience — the hub primarily, plus a couple of things that reach the rest of the site — looking for the kind of polish a generic "add motion" pass wouldn't have covered on its own.

**Time-of-day greeting.** "Welcome back" is now "Good morning" / "Good afternoon" / "Good evening" / "Good night" depending on when you actually land on the members hub or the MMG hub — a small, cheap thing that stops the page feeling like the exact same static header every single visit.

**The digital membership/attendee card now behaves like a real card.** On any device with a mouse, it tracks the cursor with a subtle 3D tilt and a light glare that follows your pointer across it — the kind of interaction that makes a "digital card" actually feel like a physical credential catching the light, rather than a static rectangle with your name on it. It's on top of the card's existing ambient shimmer, which is what touch-device visitors still see (there's no cursor to track on a phone) — nothing was taken away, this is additive. Respects reduced motion, and only activates on devices that report a real mouse (`hover: hover` + `pointer: fine`), so it never fights with touch scrolling.

**A shaped loading skeleton, not just a spinner.** The members hub's "Checking your login…" spinner is now a shimmering placeholder shaped like the actual card-plus-details layout it's about to become — the same trick LinkedIn, Facebook and most polished apps use so the page doesn't look broken or empty for the second or so it takes to hear back from Supabase, and so there's no layout jump when the real content swaps in (the skeleton is already the right shape).

**"New" badges.** Anything posted in the last 48 hours — an announcement, a news post, an MMG update — now carries a small pulsing "New" badge next to its category tag. Checking back in after a few days now visibly rewards you with something that stands out, instead of every post in the feed looking identical regardless of age.

**Press feedback on interactive cards and buttons**, site-wide — buttons, Network cards, Opportunities rows and the general `.card` link/button all now give a small tactile "press" (a slight scale-down) on click/tap, on top of the hover-lift they already had. Small, but it's the difference between a page that reacts to touch and one that just... changes eventually.

## 45. The digital membership/attendee card is now a real, fully-3D flippable card

No migration needed — front-end only. Section 44 gave the card a cursor-tracked tilt; this replaces that with the real thing — a proper two-sided 3D card you can turn all the way around, built to work identically well with a mouse or a finger.

**How it's built.** `.member-card` is now just a sizing/perspective container; the actual rotation happens on an inner "flipper" with two faces — the existing front content, and a new back showing the LACMS crest and name. All of it is built at runtime in `js/main.js` rather than hand-duplicated into every page's HTML, so the two card variants on the members hub, the one on the MMG hub, and the one on the MMG portal page all stay in sync from one place. `backface-visibility: hidden` keeps whichever face isn't showing from bleeding through.

**Discoverability was the actual brief here** — "how does anyone know this moves?" — solved three different ways, deliberately layered so no one visitor has to find all three:
- **The card wiggles on its own**, once, briefly, the first time it's actually on screen in a given browser session (timed off `IntersectionObserver`, not a blind delay, since the card doesn't exist until the member's profile has loaded) — a small unmistakable "I'm not flat" demonstration before anyone has to guess.
- **A small corner badge** sits on the card permanently — both a visible hint icon and a genuine, keyboard-reachable button. Click it, tap it, or Tab to it and press Enter: the card turns all the way to the back, holds a moment, and returns. This is also the accessible path — the wiggle and drag are lovely but neither one is reachable without a mouse or a finger.
- **Hovering it** (any device with a real cursor) gives a light cursor-tracked tilt, same as before.

**Full drag-to-rotate, mouse and touch, through one implementation.** Click-and-drag or touch-and-drag turns the card in real 3D, all the way round to the back if you keep going — built on the Pointer Events API so mouse and touch share one code path rather than two separate ones to maintain. The tricky part was making sure dragging the card on a phone doesn't hijack an ordinary attempt to scroll the page: the first several pixels of a touch gesture decide whether it's predominantly horizontal ("spin the card" — commit, and block the page from scrolling for the rest of that gesture) or predominantly vertical ("scroll the page" — hand it straight back to normal scrolling, untouched). A horizontal drag over the card behaves as expected; a vertical swipe over the card scrolls the page exactly as it would anywhere else.

**It never stays where you leave it.** However far you turn it — a slight tilt, all the way to the back, anywhere in between — releasing always springs it back to front-facing with a soft overshoot ease, never left part-turned or stuck showing the back. That was the explicit brief, and it's also just correct: the card's real information only exists on the front.

**Reduced motion** disables the idle wiggle and the ambient shimmer entirely, and drops the "springs back" animation to instant — the card can still be dragged (that's direct, user-driven motion, not something auto-playing), it just resets without an animated tween.

## 46. Fix: the back of the card showed the front through it

No migration needed — front-end only.

`overflow: hidden` on the card's front/back faces (there to keep the ambient shimmer pattern from poking out past the rounded corners) turns out to be a known WebKit/Safari bug when combined with `backface-visibility: hidden` on a 3D-rotated element — Safari can let the face that's supposed to be hidden bleed through as a ghost of whatever's behind it, which is exactly what showed up: the front's text still faintly visible while looking at the back. `overflow: hidden` is gone from the card faces now — the shimmer and glare pseudo-elements round their own corners instead (`border-radius: inherit`), since an element always clips its *own* background to its own rounding regardless of `overflow`; it's specifically clipping *children* (which a pseudo-element counts as) that needed the removed rule. Also added the `-webkit-` prefixed versions of `perspective` and `transform-style` for older Safari, belt-and-braces. Verified in this session's browser sandbox that both faces still render with clean rounded corners and the shimmer/glare stay properly contained after the fix — the sandbox itself doesn't reproduce the original bug (it's Chromium-based; this is a WebKit-specific issue), so the real confirmation is on the device that showed it.

## 47. Second pass at the Safari backface bug — the fix above wasn't complete

No migration needed — front-end only. Confirmed fixed on Chrome, but not yet confirmed on Safari itself — this environment has no way to run real Safari (no Xcode install for the iOS Simulator, and the in-session browser tooling is Chromium-based), so this pass is built entirely from documented, corroborated WebKit bug reports rather than something directly seen failing and then fixed here.

Two more concrete gaps found:

- **The front face had no `transform` of its own at all** — it only ever moved because it's a child of the flipper, which does the actual rotating. Safari has a specifically documented bug where an *untransformed* child of a `preserve-3d` element doesn't get its `backface-visibility` evaluated against the parent's real 3D rotation, and can stay visibly "facing the camera" past 90° instead of correctly hiding. Fixed by giving the front face its own explicit `transform: rotateY(0deg) translateZ(0)` — a visual no-op, purely there to force Safari to treat it as a genuine 3D participant. The back face's existing `rotateY(180deg)` got the same `translateZ(0)` addition, which forces its own compositing layer (another commonly-cited trigger for the same class of bug).
- **`transform-style: preserve-3d` was only on the flipper, not on `.member-card` (the perspective container) above it.** Documented WebKit behaviour: when the element declaring `perspective` doesn't also carry `preserve-3d`, backface-visibility can be computed against each layer's transform *without* perspective applied, giving a different (wrong) answer than what's actually rendered once perspective is factored in. Added `preserve-3d` (with the `-webkit-` prefix too) to `.member-card` itself.

Also simplified the shimmer pseudo-element's stacking — it no longer needs an explicit `z-index`, since the content it sits behind (`.member-card-inner`) already has its own `z-index: 1` and naturally paints above it; one less explicit z-index inside an already-3D, backface-hidden context, on general principle of not stacking more complexity there than necessary.

If this still isn't fully fixed once you can check it on an actual iPhone, the next thing worth trying is moving the front face's content into its own extra wrapper div rather than relying on the face element itself for both the 3D participation and the content box — a pattern a few of the WebKit bug threads mention as a last-resort fix when the above wasn't enough on their specific Safari version.

## 48. Mobile experience hardening, site-wide

No migration needed — front-end only. Most visitors are on a phone, so this is a deliberate pass looking specifically for the kind of thing that's invisible on a laptop and annoying on an iPhone.

- **Every form on the site zoomed the whole page in when you tapped into a field.** iOS Safari does this automatically for any focused input under 16px — every text field site-wide (login, join, Sankofa application, network profile, change password, comments, MMG voting, the Network search box) was sized just under that threshold. Fixed with a mobile-only override; desktop keeps its slightly smaller, more refined sizing since the zoom only ever happens on a touchscreen.
- **A few small controls were genuinely hard to tap accurately** — the Network ticker's prev/next arrows (28px), the flip card's corner badge (34px), and the site-wide Back button, all under Apple's own 44px minimum guidance for a comfortable tap. Rather than redrawing them bigger (which would change the design), each gets a purely invisible expanded hit area — the button still looks exactly as designed, but the tappable region reaches further around it. Verified directly: a tap 15px outside the ticker arrow's visible edge now registers; one 30px outside still correctly misses, so the hit area is generous but bounded, not accidentally huge.
- **The homepage carousel's edge arrows and the back-to-top button both got *smaller* specifically on mobile** — backwards, given touch accuracy matters more there, not less. Both now hold at (or grow to) 44px on small screens instead of shrinking.
- **No safe-area handling for notched iPhones.** Added `viewport-fit=cover` to every page (required before `env(safe-area-inset-*)` has any effect at all) and applied it to the back-to-top button and the mobile nav drawer's bottom padding, so neither sits flush against the home indicator.
- **A defensive `overflow-x: hidden` on `html`/`body`** — a single stray element being a few pixels too wide anywhere on the site would otherwise make the *entire page* scroll sideways, which is one of the more jarring "this feels broken" mobile bugs there is. This doesn't fix an overflow's root cause if one exists, it just stops it from taking the whole page down with it.
- **The default OS tap-flash (gray/blue highlight) is gone** — every interactive element already has its own `:hover`/`:active` treatment from earlier passes this session, so the browser's own default flash on top of that just looked like a mismatched flicker rather than useful feedback.

## 49. Fix: the flip card only rotated on hover, not on click-and-drag, on desktop

No migration needed — front-end only.

Touch-drag worked correctly. Mouse click-and-drag looked like it did nothing — hover-tilt still worked, but pressing and dragging didn't add anything beyond that. Traced (by simulating a real `pointerdown`→`pointermove`→`pointerup` sequence dispatched at the card's actual on-screen coordinates, not just called directly against the JS) to the card's logo `<img>` and its name text: browsers natively let you drag an image and select text, and a mousedown that happens to land on either of those starts the *browser's own* drag or selection instead of — or fighting with — the card's custom rotate-drag. Touch was never affected because mobile Safari/Chrome don't have an equivalent native "drag this image" gesture competing with a touch-drag the same way.

Fixed with `user-select: none` and `-webkit-user-drag: none` on the flipper (inherited down to everything inside it), `img.draggable = false` set directly in JS on every image in the card (Firefox in particular ignores the CSS property and only respects the attribute), and an explicit `preventDefault()` on the initial mouse `pointerdown` as a third layer. Re-verified the actual rotate/spring-back logic afterwards with the same simulated real-coordinate drag — still works exactly as before, this only removed the competing native behaviour.

## 50. Fix, take two: split the mouse drag onto its own plain-mouse-event path

No migration needed — front-end only. Reported still not working after §49 — hover kept working, click-and-drag on desktop still didn't. Every simulated test here (pointer events *and* plain mouse events, dispatched at the card's real on-screen coordinates, sequences run through `mousedown`→`document mousemove`→`document mouseup`) kept coming back correct, so this is logged as a real gap in what this environment can verify, not a claim that §49's diagnosis was wrong — the `user-select`/`user-drag`/`draggable` fixes from §49 are still in place and still worth having regardless.

What changed: mouse and touch used to share one Pointer Events implementation (`pointerdown`/`pointermove`/`pointerup` on the flipper, `setPointerCapture` to keep tracking once dragging). That's a modern, correct API, but it's also more moving parts than the drag actually needs on desktop, and pointer capture behaviour has had more real-world browser inconsistency historically than the plain alternative. Mouse now gets its own, much older and more battle-tested pattern instead: `mousedown` on the card starts it, `mousemove`/`mouseup` are then listened for on `document` (not the card) until release — the standard way to implement a drag that a huge fraction of the web's drag-and-drop code has used for over a decade, and one that doesn't depend on pointer capture working correctly to keep tracking once the cursor drifts off the (possibly visually thin, mid-rotation) card. Touch keeps the original Pointer Events + axis-lock implementation unchanged, since that part was confirmed working.

**Also added: cache-busting on every page's CSS/JS tags** (`?v=20260824-2` on `css/styles.css`, `js/main.js`, `js/members.js`). There was none before this — every fix all session has been served from the exact same URL, which a browser (and GitHub Pages' own caching) is entitled to keep serving from cache indefinitely. If a fix ever appears not to have taken effect again, bump this version string on all three tags before assuming the code itself is still wrong.

## 51. Programmes: real Sankofa photos, whole-card click, and a real "signed in" check on Apply

No migration needed — front-end only.

- **Real photos on the Sankofa page**, from the new `Media/Sankofa/` folder: the hero photo is now `Sankofa Circle.png` (the circle diagram), and the "mentorship journey" block further down is now `Sankofa group.png` — swapped in the order given, not necessarily matching what the old placeholder text guessed would go there.
- **The whole "Sankofa Mentorship" card on programmes.html is clickable now**, not just its "Discover more" button — via a new generic `[data-card-link]` pattern (`js/main.js`): click anywhere on a card carrying that attribute and it navigates to the URL it names, except clicks that land on one of the card's own real links, which keep working exactly as before. Reusable for any future card that needs the same treatment.
- **Fixed: "Apply to be a mentee or mentor" always sent everyone to `join.html`** — buy-a-membership — even members and professionals who were already signed in. It now checks session state (reusing the same site-wide auth check that already keeps the header's "Member login" link in sync everywhere) and sends anyone signed in, either account type, to `member-sankofa.html` — the real application — instead. Logged-out visitors still go to `join.html` as before. The application page's own existing gating (committee-only while Sankofa applications are still being trialled, everyone else sees a "coming soon" note) is unchanged and still applies once they land there.

**Study Skills & Exam Prep and Widening Access to Medicine are now "Coming soon"** — deliberately *not* using the same locked-card treatment as the member hub's not-yet-launched cards, which desaturates everything to gray. These keep their full gold/purple colour variant exactly as designed; only the tag (now a muted, dashed "Coming soon" instead of "Academic"/"Outreach") and the CTA (now a plain "Not open yet — check back soon." note instead of a working link) changed.

## 52. Sankofa: enlargeable photo, cropped group shot, "Coming soon" countdown ribbon

No migration needed — front-end only.

- **The Sankofa Circle diagram (sankofa.html's hero photo) now opens larger on click** — a new generic `[data-lightbox]` pattern in `js/main.js`: mark any `<img>` with `data-lightbox` and it opens full-size over a dimmed, blurred backdrop, closeable by clicking the backdrop, the close button, or pressing Escape. Keyboard-reachable too (Tab to it, Enter or Space to open) since it's a real interactive element, not just a click target. One shared overlay per page, built only if the page actually has an image using it — reusable anywhere else a photo deserves a closer look.
- **The Sankofa group photo was cropped too tall** — its container's height came down from 360px to a 240–340px range, so `object-fit: cover` trims more off the top and bottom instead of showing the full frame.
- **That same (cropped) group photo now also fills the Sankofa card's photo slot on programmes.html**, replacing its placeholder — previously the only card of the three still showing "add: Media/…" text.

**Locked programme cards, two more changes:**
- The empty photo placeholder tile is now hidden entirely on `.programme-card--locked` (there's no real photo yet, so a dashed "add: Media/study-skills.jpg" box wasn't helping anyone) — the card's text takes the full width instead of leaving an empty second column.
- The small dashed "Coming soon" tag was easy to scroll straight past, so each locked card now also gets a **full-bleed countdown ribbon across its top edge** — "Launching in *N* days · 30 September 2026", the same launch date as the homepage's own countdown. Pulled flush to the card's own edges with negative margins (rather than sitting inset like normal content), coloured to match each card's own gold/purple accent rather than a single generic colour. Deliberately days-only, no hours/minutes/seconds — this is someone browsing the page, not a ticket sale under time pressure, so an hourly recalculation is plenty rather than a per-second tick.

## 53. Shorter text on mobile — Sankofa card and sankofa.html

No migration needed — front-end only. Two different fixes for two different situations, since "shorten the text" and "there's nowhere else to send them" don't call for the same answer:

- **The Sankofa Mentorship card on programmes.html** has two paragraphs; the second (the more elaborative one) is now hidden below 640px via a new `.mobile-hide-text` utility class. No "read more" toggle needed here — the whole card is already a `[data-card-link]` through to the full sankofa.html page, so tapping anywhere on it *is* the "find out more."
- **sankofa.html's own "An Akan word" section** has nowhere else to send someone — it's already the full-detail page. Its second paragraph is now wrapped in a genuine expand/collapse "Read more" toggle instead (reusing the same `reveal-panel` mechanism already used for committee bios and event details elsewhere on the site), shown only below 640px — desktop keeps seeing both paragraphs immediately, exactly as before. Built as a reusable pair of classes, `.read-more-wrap` / `.read-more-btn`, for anywhere else a paragraph is worth trimming on a small screen without actually losing it.

One honest caveat: the actual expand/collapse height animation (the `grid-template-rows: 0fr → 1fr` trick, already used elsewhere on the site) couldn't be visually confirmed in this session's testing sandbox — verified there that even the pre-existing, already-in-production version of this exact mechanism renders as permanently collapsed in that specific environment, which points to a sandbox rendering limitation rather than anything broken in the CSS itself. What *was* directly verified: the button and hidden-paragraph show/hide correctly at both the mobile and desktop breakpoints. Worth a real check on an actual phone once deployed.

## 54. Sankofa card redesigned: photo behind the text, not beside it

No migration needed — front-end only. An alternative to §53's mobile text-hiding for the Sankofa Mentorship card specifically: instead of a side-by-side image/text split (which is what made the text feel cramped enough to need hiding in the first place), the group photo is now the card's full-bleed background, with a gradient scrim darkening the side the text sits on — the exact same technique the homepage hero already uses (`.hero` / `.hero-bg` / `.hero-scrim`), scaled down to card size as new `.programme-card--photo` / `.programme-card-bg` / `.programme-card-scrim` / `.programme-card-content` classes.

Built responsively, matching how `.hero` itself already adapts:
- **Desktop**: the scrim runs diagonally, dark-to-transparent left-to-right — text reads clearly on the dark left side while the photo is fully visible on the right. Content sits vertically centred. Both paragraphs show now (there's actual room, unlike the old cramped half-width column), so this replaces §53's mobile-only paragraph-hiding *for this card specifically* rather than stacking on top of it — the same `.mobile-hide-text` class is still there for the second paragraph, still doing its job on small screens.
- **Mobile** (≤760px): the scrim rotates to vertical instead — image visible up top, gradually darkening toward the bottom, where the text and buttons sit anchored (`align-items: flex-end`). A side-by-side split doesn't work in a narrow column; "photo up top, dark readable band at the bottom" does, which is exactly the adaptation `.hero` already makes at this same breakpoint.

The ambient shimmer sweep every other card gets (`.programme-card::before`) is switched off for this variant — a moving diagonal light sweep animating on top of a real photo read as visually busy rather than premium, so it's disabled specifically for `.programme-card--photo`.

## 55. Sankofa mentors, self-registered professionals, and backend for Register/RSVP, gallery submissions and MoTM nominations

**Run `db/migrations/028-sankofa-mentors-and-admin-views.sql` once** — Supabase Dashboard → SQL Editor → New query, paste, Run. Needs 003, 014, 015 and 025 already applied.

**(Superseded by section 127 - there is no 30-day limit any more.)** **Session persistence — members now stay signed in for 30 days.** Previously a session lasted only as long as Supabase's own token refresh kept working in that one browser tab/session; there was no explicit cap or floor. `js/members.js` now stamps `localStorage['lacmsSessionStartedAt']` the moment someone signs in, and on every page load checks whether more than 30 days have passed since that stamp — if so, it force-signs-them-out (`supabaseClient.auth.signOut()`) before anything else on the page runs. Signing out (via the header's "Log out" button, or an expiry) clears the stamp. Doesn't change anything about *how* a session is kept alive session-to-session (still Supabase's own `persistSession`/`autoRefreshToken`) — it only adds an outer ceiling on how long one one is allowed to keep renewing itself for.

**Event registration is no longer one-way.** The Register button on `events.html` previously only ever inserted a row and then disabled itself — there was no way to change your mind. It now checks whether the button already carries `.is-registered`: if so, clicking it confirms ("Cancel your registration for X?") and deletes the row instead of inserting one; either way the button re-enables itself afterwards rather than staying permanently disabled. Text now reads "You're registered — cancel?" instead of a plain "Registered" with no next step.

**Sankofa Circle applications now have two completely separate branches sharing one page (`member-sankofa.html`).** Which one a visitor sees is decided purely by whether they have a `network_professionals` row at all:
- **Mentee** (existing, unchanged in substance): committee-only for now, `sankofa_eligible` gated, same questionnaire as before. **New: closes Sunday 11 October 2026.** Enforced twice — a friendly note on the page itself once the client-side clock passes that date, and (the real boundary) a `before insert` trigger in the database, `enforce_sankofa_mentee_deadline()`, so the deadline can't be bypassed by calling the API directly. Mentor applications are explicitly exempted from this trigger and never close.
- **Mentor** (new): any signed-in professional, active *or* still pending approval — no committee gate, no deadline. A different question set entirely (title, category, organisation, years of experience, specialty, motivation, what they can offer a mentee, capacity, plus the same communication-style/meeting-frequency choices as the mentee form). Both branches write into the same `sankofa_applications` table, now carrying a `applicant_type` column (`'mentee'` default, so the existing mentee insert code needed no changes) plus the new mentor-only columns.
- Whichever branch someone lands in, "already applied" is checked the same way — one row per `member_id` in `sankofa_applications`, regardless of type.

**Brand-new doctors/pharmacists — no LACMS membership needed to apply as a mentor.** New page: [mentor-signup.html](mentor-signup.html). Collects name, title, category, organisation (optional), email and password, and creates the account straight away (no separate "wait for approval before you can even sign in" step). After signup:
1. It first calls the existing `claim_professional_profile()` RPC — if the committee already pre-added this person to the Network (matched by email), this links the new account to that existing row instead of creating a duplicate.
2. If nothing was claimed, it inserts a fresh row into `network_professionals` directly, with `self_registered = true` and `is_active = false` — pending, not yet visible on the public Network page, but already able to sign in and submit a mentor application immediately.
3. If Supabase's email-confirmation setting is on (no session exists yet at signup time, so step 1/2 can't run there and then), the entered details are carried in the new account's own `user_metadata` instead, and picked up automatically the first time they land on `member-hub.html` after confirming — `loadProfessionalProfile()` there now falls back to creating the same self-registered row from `user_metadata.is_mentor_signup` if `claim_professional_profile()` found nothing. Either way, the end state is identical regardless of which email-confirmation setting this project ends up running with.
4. The RLS policy allowing this (`"A professional can create their own pending profile"`) pins `is_active = false` in its own `with check` — a self-signup can never mark itself active/public no matter what the client sends, only the president's approval action can. It checks the caller's own email via `auth.jwt() ->> 'email'` rather than querying `auth.users` directly — the `authenticated` role isn't reliably granted a table-level `select` on `auth.users`, but every session already carries its own email in its JWT claims, so this avoids that dependency entirely. (The pre-existing `security definer` functions that *do* query `auth.users`, like `claim_professional_profile()` itself, are a different case — those run with the function owner's elevated privileges, not the caller's.)
5. A link to this page now also appears on `member-sankofa.html`, above the auth gate, for anyone who lands there without an account.

**No email notifications were built** — a deliberate choice (asked directly, this was the answer): checking the president dashboard covers every one of these features, and adding email would mean either spamming an inbox on every single Register-interest click, or building a whole separate "which events matter" filtering layer that wasn't asked for. If that ever changes, revisit per-feature rather than adding one blanket "email me everything" hook.

**President dashboard (`president-dashboard.html`) gains five new sections**, each backed by its own `security definer` RPC in migration 028 (same pattern as the existing `president_get_members()` etc. — re-checks `is_president()` itself, doesn't rely on RLS alone):
- **Pending mentor accounts** — every `network_professionals` row with `self_registered = true, is_active = false`, with a one-click **Approve** button (`president_approve_professional()`) that flips `is_active` to true.
- **Sankofa applications** — every application, both types, in one filterable list (All / Mentees / Mentors tabs). Each row is a collapsed summary card that expands in place on click to show every field for that application — avoids either a giant always-expanded wall of text or a separate modal per row.
- **MoTM nominations** — same expandable-card treatment, nominee/nominator/reason.
- **Event registrations** — grouped by event, newest first within each group.
- **Gallery submissions** — a real browser for the `gallery-submissions` storage bucket (previously only viewable through the Supabase dashboard's own file browser). Uploads are stored as `{uploader's auth id}/{timestamp}-{filename}` with no name attached anywhere in storage itself, so this lists the bucket two levels deep (folders, then files inside each) and resolves every folder name back to a display name in one batched call — a new `president_lookup_names(uuid[])` RPC, the same triple-join-and-coalesce pattern as every other name lookup on this dashboard, just parameterised over a list of ids instead of returning everyone. Each file gets a 1-hour signed download URL generated on load; images get a real thumbnail, everything else gets a generic file icon.
- A new storage policy, `"President can view all gallery submissions"`, is what makes any of the last section possible — previously nobody but the Supabase dashboard itself (using the service role, bypassing RLS entirely) could read this bucket at all.

Verified the whole thing — layering, scrim direction and gradient stops, text contrast, bottom-anchoring, image visibility — using a placeholder gradient image standing in for the real photo (the real one uses a relative path that doesn't resolve in this session's isolated testing sandbox, a known limitation noted in earlier sections). What's now visually confirmed correct at both breakpoints: everything except the literal real photo pixels, which is just `object-fit: cover` on a standard `<img>` — the same call already working for `.hero-bg` on the homepage.

## 56. Dashboard reorganised into cards, mentor applications made genuinely public, a live-editable gallery, and a "what you get" preview on join.html

**Run `db/migrations/029-public-mentor-applications-and-live-gallery.sql`** — Supabase Dashboard → SQL Editor → New query, paste, Run. Doesn't need 028 to have been run first (it's independent). If 028 was already run, its account-based mentor mechanism (the `mentor_*` columns on `sankofa_applications`, `network_professionals.self_registered`, `president_get_pending_professionals()`, `president_approve_professional()`) is left in place untouched — just no longer used by any page, since the rest of this section replaces it with something simpler.

**Sankofa mentor applications no longer need an account.** Reworked based on direct feedback that asking a doctor or pharmacist to create a password just to apply as a mentor was too much friction. The "Apply to be a mentee or mentor" button (sankofa.html, programmes.html) now opens a modal asking which one first:
- **Mentee** — unchanged in substance: still needs LACMS membership, still routes to `member-sankofa.html`'s existing gated questionnaire (or `join.html` first if not yet a member).
- **Mentor** — a genuinely public five-field form right inside the modal itself: full name, email, job title, organisation (optional), LinkedIn (optional), and a short "why do you want to mentor / what can you offer" — submits straight into a new `sankofa_mentor_applications` table with **no sign-in required at all**. This fully replaces the account-based mentor flow built in §55/migration 028 — `mentor-signup.html` has been deleted, and `member-sankofa.html` is mentee-only again.
- The RLS policy allowing the public insert (`"Anyone can submit a mentor application"`, `to anon, authenticated`) validates field lengths and a basic email shape in its `with check` — the same "public contact-form" pattern this codebase already uses for read access (`news_posts`, `motm_winners`, `opportunities` are all `to anon, authenticated` for select), just extended to insert here since this is the first genuinely anonymous-write feature on the site.
- President-only: `president_get_sankofa_mentor_applications()` (read) and `president_set_mentor_application_status(id, status)` (triage: new → reviewed → contacted) — shown as small status-toggle pills inside each mentor application's expanded card on the dashboard.

**President dashboard reorganised into a card-based hub instead of one long scrolling page** — direct feedback that there were "too many parts on one page." Landing on `president-dashboard.html` now shows six clickable cards (User Activity, MMG, Sankofa, Nominations, Events, Gallery), each with a live count pulled from the same data already being fetched. Clicking one hides the grid and shows just that section, with an "All sections" back button to return; the URL's `#hash` tracks which section is open, so a link can deep-link straight into one. Data still loads once, up front (a handful of cheap indexed RPC calls) — only the *display* changed, not the loading strategy. The old "Pending mentor accounts" section is gone along with the account-based mentor mechanism it existed for.

**A live, president-editable public gallery** — direct feedback that swapping a gallery photo shouldn't require asking Claude to hand-edit a `FILES` array in `gallery.html` every time. New table `gallery_photos` + new public storage bucket `gallery-photos`, managed from the dashboard's Gallery card:
- **Upload** — pick one or more photos, they're live on `gallery.html` immediately (the bucket is public, so no signed URLs are needed for the public page to read them).
- **Hide/Show** — a toggle per photo flips `is_active` without deleting the file, so a photo can be pulled from public view and restored later without re-uploading.
- **Reorder** — simple ←/→ buttons nudge a photo's `display_order` past its neighbour (an integer swap, not a full reindex — cheap, and never collides on repeated moves).
- **Delete** — removes both the storage object and its row, after a confirmation.
- `gallery.html` itself now fetches from `gallery_photos` (public `select`, no auth needed) instead of reading a hardcoded list, with the old hardcoded `FILES` array kept as an automatic fallback — if the migration hasn't been run yet, the table's empty, or the fetch fails for any reason, the page quietly falls back to the old list rather than ever showing a blank gallery.
- The dashboard's existing "Gallery submissions" browser (§55 — the private member-upload review queue) is unchanged and sits alongside this as a separate subsection of the same Gallery card; nothing stops a submission being manually re-uploaded through the new live-upload form once approved, though the two aren't wired together automatically.

**join.html now shows what membership actually unlocks**, addressing feedback that the page didn't sell membership hard enough. Three "browser window" mockups — illustrative, CSS-only, no real screenshots or real member data — previewing the Network, Perks/discounts and Opportunities pages members get access to, sitting between the hero and the existing "what you get" list.

**Sankofa Circle diagram photo replaced** — `Media/Sankofa/Sankofa Circle.png` was swapped for a new version, same filename; the only code change needed was bumping that image's own cache-busting query string (`?v=20260824-8`, alongside the site-wide CSS/JS version bump) so browsers and GitHub Pages' CDN don't keep serving the old cached bytes under the unchanged URL.

## 57. Sankofa applications are now deletable, the gallery drops its hardcoded list entirely, the homepage carousel links to it, and MoTM nomination opens to all members with a one-a-month cap

**Run `db/migrations/030-sankofa-delete-gallery-curation-motm-monthly-limit.sql`** — Supabase Dashboard → SQL Editor → New query, paste, Run. Needs 025 and 029 already applied.

**Sankofa applications (both mentee and mentor) can now be deleted from the dashboard.** Every application card on the Sankofa dashboard card now has a "Delete application" button at the bottom — asks for confirmation, then calls one of two new president-only RPCs (`president_delete_sankofa_application()` for mentees, `president_delete_sankofa_mentor_application()` for mentors) depending on which table that application actually lives in. There was previously no way to clear one out once it had been seen and wasn't being taken forward.

**The gallery drops its hardcoded photo list entirely** — direct feedback that "select and unselect every single photo" should be genuinely possible, not just for new uploads. Migration 030 adds `gallery_photos.is_static_asset` (true = this row's `storage_path` is a plain site-relative path under `Media/`, used directly as an `<img src>`, rather than an object in the `gallery-photos` storage bucket) and seeds a row for all 27 of the photos that used to live in `gallery.html`'s hardcoded `FILES` array — every one of them is now individually selectable/unselectable from the dashboard's Gallery card exactly like a freshly uploaded photo (same toggle, now labelled "Selected"/"Not selected" rather than "Live"/"Hidden" to match how the president actually thinks about it). Unselecting just flips `is_active` off — nothing is deleted; Delete is a separate, confirmed action, and correctly skips the Storage API entirely for `is_static_asset` rows since there's no bucket object to remove, only the row.
- `gallery.html` no longer has *any* fallback content — if the fetch fails, Supabase isn't configured, or there simply aren't any active photos yet, it shows "No photos in the gallery yet — check back soon." rather than silently reaching for old hardcoded data. The photos themselves are untouched on disk either way — `Media/ACMS Gallery/` still holds the real files, gallery_photos just now decides which ones are switched on.

**The homepage's "Who we are" photo carousel is now a real link to the gallery** — previously five crossfading photos, purely decorative (`aria-hidden="true"`, no click target). It's now an `<a href="gallery.html">` wrapping the whole carousel, with a "View the gallery →" pill that fades in on hover/focus and a subtle darkening of the photos underneath it, so the affordance is clear before someone clicks.

**"Nominate a member" buttons that opened an email compose window now go to the real nomination form** (`motm.html`'s two `mailto:` buttons → `#nominate`). Also fixed along the way: the nomination form itself was wrongly gated to committee-only client-side, directly contradicting the page's own "Any member can nominate — no committee role required" copy two paragraphs above it; the same wrong gate was hiding the "Nominate" quick-link on `member-hub.html` behind a permanent "Coming soon" card for every non-committee member. Both now correctly open to any LACMS member or Network professional — which is what the underlying database policy (migration 015) already allowed; the client was the only thing actually restricting it.

**MoTM nominations are now capped at one per person per calendar month, and the page says so.** Migration 030 stamps every new nomination with `nomination_month` (e.g. `'2026-08'`, set by a trigger from the server's own clock) and adds a unique constraint on `(nominator_id, nomination_month)` — the real enforcement, immune to a stale page or a double-click. The nomination page checks this itself before ever showing the form: already nominated this month → "You've used this month's nomination — it resets on the 1st"; otherwise the form shows with a permanent reminder above it ("One nomination per member, per calendar month"). If the client-side check is ever bypassed (two tabs, a race), the resulting unique-constraint violation (`error.code === '23505'`) is caught and shown as the same friendly message instead of a raw Postgres error.

## 58. Dashboard errors stop hiding as empty sections, MoTM nominations are deletable, About's "Our story" is real copy, and Active members goes hidden-until-launch and Table Editor-editable

**Run `db/migrations/031-motm-nomination-removal-and-site-settings.sql`** — Supabase Dashboard → SQL Editor → New query, paste, Run. Needs 025 already applied.

**The dashboard used to render nothing at all when an RPC failed** — no list, no "nothing here yet," no error, for Sankofa applications, MoTM nominations or Event registrations. That's indistinguishable from "there's genuinely no data" from the outside — which is exactly how a real submission that failed to load looked like a missing submission, when the actual first report of this ("I nominated someone, it's not showing up on the dashboard") turned out to be caused by something else entirely (see below), but would have been invisible either way. `showSectionLoadError()` now puts the real Postgres/PostgREST error message directly in that section's empty-state slot and marks its dashboard card "Failed to load" — this page is president-only, so showing the raw error is safe and far more useful than a generic one.

**What actually happened to the "missing" nomination**: migration 030's dedup step (added to fix the unique-constraint creation failing on pre-existing test data) kept the *earliest* nomination per person per month and deleted later ones for that month — which meant an old throwaway test nomination ("salads" / "asd", from testing before the monthly limit existed) survived, and the real nomination submitted afterward was deleted since it wasn't the earliest. That data is unrecoverable; the test row was manually deleted via SQL Editor to free up the slot again. This can't recur the same way — the dedup only ever ran once, as part of creating the constraint, not on every future insert.

**MoTM nominations can now be deleted from the dashboard** — direct feedback that if someone wants to change who or why they nominated, the president needs a way to let them resubmit. Each nomination card gets a "Delete & let them nominate again" button (confirm, then `president_delete_motm_nomination()`); deleting it is the entire fix — the monthly slot frees up automatically the moment the row's gone, since the unique constraint only blocks while a row still exists for that month. Same pattern as the Sankofa application delete buttons from §57.

**About page's "Our story" is real, considered copy now, not `[Placeholder]` text.** Left the "Our values" cards below it untouched (not mentioned in the request) — flag if those should get the same treatment.

**"Active members" is hidden site-wide until 30 September 2026, then reads live from a new hand-editable setting** instead of a hardcoded "6" baked into `index.html` and `about.html`. New generic `site_settings` key/value table (publicly readable, so the stat can load with nobody signed in; president-writable via RLS for later, though editing it is meant to happen straight from Supabase's own Table Editor — find the `active_member_count` row, change `value`, done, no code change or redeploy). Before the reveal date, the stat tile is hidden entirely (not shown as "0" or stale) via `[data-active-member-count-item]`; after it, `js/members.js` fetches the row and reveals the tile with the live number. Same table is there for future settings that don't deserve a whole new migration and a hardcoded value each time.

## 59. Gallery submissions can be published or rejected from the dashboard, and the president can create accounts directly

**Run `db/migrations/032-president-direct-account-creation.sql`** — Supabase Dashboard → SQL Editor → New query, paste, Run. Needs 025 already applied. (This is the only migration this section needs — the gallery publish/reject feature is pure client-side storage/table calls using policies that already existed.)

**Member submissions in the Gallery card can now be added straight to the public gallery, or rejected** — previously the dashboard could only *view* a submission (a signed "Open" link), with no way to act on it without leaving the site. Each submission now gets two buttons: **"Add to gallery"** (images only — the public slideshow is images-only, so this doesn't show for a video) downloads the file out of the private `gallery-submissions` bucket and re-uploads it straight into the public `gallery-photos` bucket plus a new `gallery_photos` row, live immediately; **"Reject"** deletes the file outright after a confirm. Either action removes it from the submissions bucket afterward, so the review queue only ever shows what still needs a decision, never something already actioned. Storage has no cross-bucket copy in the client SDK, so "publish" is a genuine download-then-upload round trip through the browser — for typical photo sizes this is fast and needs no server-side code.

**The president can now create a member, professional or MMG guest account directly from a new "Create Account" card** on the dashboard — one form, a type switcher (LACMS member / Professional / MMG guest) that swaps in the relevant fields, submit, done. This replaces the old two-step dance (Table Editor row, then Authentication → Invite user, then copying the UUID back into the row by hand) with a single action, without ever touching the service-role admin API — that key must never exist in browser code, full stop, so this couldn't and doesn't use `auth.admin.createUser()`. Instead:
1. A **second, isolated Supabase client** (`persistSession: false, autoRefreshToken: false, detectSessionInUrl: false`) calls `auth.signUp()` with the given email and a random password nobody ever sees or needs — critical detail: doing this on the *main* client would have replaced the president's own logged-in session with the brand-new account's the instant it succeeded, since a normal client persists whatever session `signUp()` returns. The isolated client's session never touches `localStorage`, so the president's own session on the main client is completely unaffected.
2. The new account's id comes straight back in that response, so the president's own (real) session immediately inserts the matching profile row — `members`, `network_professionals`, or `mmg_guests` depending on the type selected — using three new `is_president()`-gated insert policies from migration 032, additive alongside the existing ones (Table Editor via service role; a professional or MMG guest's own self-registration), not replacing them.
3. The isolated client then calls `auth.resetPasswordForEmail()`, sending the new person a genuine password-reset email — the same flow (and, once branded, the same `reset-password.html` template from [Section 9](#9-branded-auth-emails)) `member-login.html`'s and `mmg-login.html`'s existing "Forgot your password?" links already use. They land on the matching login page, set their own password, and everything downstream (activated_at, the president dashboard's roster, `claim_professional_profile()` for anyone added the old email-matching way) works exactly as if they'd been invited the old way — because functionally, they have been.

One honest trade-off worth knowing: this sends a *reset-password*-styled email, not Supabase's dedicated *invite* email (`invite.html`) — the invite template is only reachable through the admin API, which the anon key can't call. If that distinction matters, apply and lean on `reset-password.html`'s branding so it reads as clearly as the invite one does.

## 60. Dashboard gets colour and motion, gallery "Reject" actually deletes now, and the account-creation email is LACMS-branded

**Run `db/migrations/033-gallery-submission-delete-policy.sql`** — Supabase Dashboard → SQL Editor → New query, paste, Run. Needs 025 already applied.

**Fixed: "Reject" on a gallery submission didn't delete anything.** The `gallery-submissions` storage bucket had an insert policy (a member uploading into their own folder) and a select policy (the president browsing the queue, §55) — but no delete policy at all, for anyone, including the president. `storage.remove()` was being silently refused by RLS rather than erroring loudly, which is exactly the class of bug that looks like "nothing happened" from the UI — the same root cause as §58's dashboard-loading issue, just in a different corner of the app. Migration 033 adds the missing `is_president()`-gated delete policy. While fixing it, also made both the Reject and "Add to gallery" actions surface a real, visible error (an `alert()`, since this page is president-only and there's no per-item status line to write into) if the underlying delete or upload ever fails, instead of only logging to console.

**President dashboard gets real colour and motion** — direct feedback that it "looks very static." Reused the site's own existing, already-proven techniques rather than inventing new ones:
- The landing grid's seven section cards now cycle through the site's four established accents (gold/green/red/purple) with a tinted gradient background, a matching icon colour, and the same diagonal shimmer sweep the homepage's impact cards use (`impact-shimmer`, staggered per card so they don't all catch the light at once) — purely for visual rhythm, the colour doesn't carry meaning per card.
- All four dashboard stat tiles are now colour-coded (previously only "Online now" and "Needs a nudge" were — "Total accounts" and "Fully set up" sat flat and grey, which was a big part of why the top of the page read as lifeless).
- Sankofa/MoTM application cards, roster rows, and gallery grid items all got a hover state (lift + border glow) where there was previously none at all — static elements that gave zero feedback on interaction.
- Switching between the landing grid and any section (or back) now fades and slides in (`dash-panel-in`), rather than an instant, jarring `display:none` ↔ `display:block` flip.
- `.dash-nav-card`, `.dash-stat`, `.app-card`, `.online-now-chip`, `.gallery-manage-item` and `.gallery-submission-item` were added to `js/main.js`'s existing site-wide scroll-reveal system (the same one every card grid, roster row and value item on the public site already uses) — they now fade/slide in on first appearance with a staggered delay, instead of just snapping into existence the moment the async data finishes loading. All of it respects `prefers-reduced-motion` the same way the rest of the site's motion already does.

**The account-creation email (§59) now reads correctly for a brand-new account, not just "you forgot your password."** `email-templates/reset-password.html` — already LACMS-branded, just not written with this second use in mind — had it said "We received a request to reset your password" and "your password will stay the same" to someone whose account the president had just created moments ago, which would've been confusing (they never requested anything, and there's no existing password to "stay the same"). Reworded to **"Set your password"** throughout, with copy that reads correctly whether this is a first-time account or an actual reset. This is still a template file in the repo, not something a code push can activate on its own — **apply it once** (if you haven't already): Supabase Dashboard → Authentication → Emails → Templates → **Reset Password** → paste in `email-templates/reset-password.html`'s content; worth updating the **Subject** field there too, e.g. to "Set your LACMS password", since that's set separately from the HTML body and doesn't come from this file.

## 61. Fix: Nominations card erroring "structure of query does not match function result type"

**Run `db/migrations/034-fix-motm-nominations-rpc.sql`** — Supabase Dashboard → SQL Editor → New query, paste, Run. Needs 025 already applied.

§58's error-visibility fix worked exactly as intended — it surfaced a real error that was previously failing silently. The error itself (`structure of query does not match function result type`) is Postgres's own runtime check inside `RETURN QUERY`, and it fires when the query's actual result columns don't match the function's declared `RETURNS TABLE`. Read literally against 028's source, `president_get_motm_nominations()`'s six selected columns line up correctly in both count and order with its six declared return columns — so the most likely explanation is the function as actually deployed on this database has drifted from that file somehow, rather than a logic bug in the SQL itself.

Rather than guess at the exact cause, this migration `drop`s every version of the function outright (`cascade`, in case anything ended up depending on it) and recreates it fresh — the reliable way to guarantee one clean, correctly-typed function regardless of how the drift happened. Also added explicit `::text` casts on `auth.users.email` (which Supabase's own schema types as `character varying`, not `text`) inside the `coalesce()` and the plain select — belt-and-braces against a type-resolution edge case that's an unlikely culprit here (the same join pattern works fine in `president_get_event_registrations()` and others) but costs nothing to rule out for certain.

If the error somehow persists after running this: Supabase Dashboard → Settings → API → **Reload schema**. PostgREST (which turns this function into the API endpoint the dashboard calls) caches function signatures separately from Postgres itself, and very occasionally needs a manual nudge to notice one changed.

## 62. "Manage Accounts" — full edit and delete for any member, professional or MMG guest, from the dashboard itself

**Run `db/migrations/035-president-manage-accounts.sql`** — Supabase Dashboard → SQL Editor → New query, paste, Run. Needs 025 already applied.

New 8th dashboard card, **Manage Accounts**: every LACMS member, Network professional and MMG guest in one searchable, filterable list (All / Members / Professionals / MMG tabs, same pattern as everywhere else on the dashboard) — click anyone to open an edit modal covering every field that actually matters for that account type, save changes, or remove them outright.

**Fields, per type:**
- **Member**: full name, course, year of study, membership status (active/expired/pending), member type (member/supporting committee/executive committee/senior or junior Sankofa mentor), committee role, and the three eligibility checkboxes (Sankofa eligible, MMG attendee, MMG committee).
- **Professional**: full name, email, title, organisation, category, bio, LinkedIn, and whether they're visible on the Network page (`is_active`) — the one field here that's genuinely new capability, since there was previously no way to hide a professional from the public Network without deleting them outright.
- **MMG guest**: full name, university, access level (pending/attendee/committee) — this replaces having to use Table Editor for every single access-level change, which until now was the only way to move someone from "pending" to "attendee" or "committee".

**Reuses rather than duplicates**: the account list reuses the exact same three `president_get_*()` RPC results already being fetched every dashboard load for the Activity and MMG cards — no extra network calls just to populate this list. Opening an account for editing fetches that one row fresh and in full (`select *`, via three new `is_president()`-gated select policies) so the edit form always has every column, including ones the summary RPCs don't return (a professional's bio, LinkedIn, `is_active`, `sort_order`). The edit modal itself is the same `.network-modal` component member-network.html's profile popup already uses, just wider (`.network-modal-panel--wide`) to fit a form instead of a read-only bio.

**Delete removes the profile row — not the login.** This is the same hard boundary as §59's Create Account: deleting a real Supabase Auth login needs the service-role admin API, which must never exist in browser code, full stop. What this *can* and does do (three new `is_president()`-gated delete policies) is exactly what deleting that row in Table Editor would do — remove their `members`/`network_professionals`/`mmg_guests` row, so they lose their profile and every feature gated on having one. Their login technically still exists and they could still sign in, but would hit the same "we couldn't find your profile" state an unlinked account already shows elsewhere on this site. The confirm dialog says this explicitly every time, and points to Authentication → Users for anyone who actually needs the login itself gone too. Checked the foreign keys first: every other table that references a person points at `auth.users` (`on delete cascade`) rather than at these three tables directly, except `network_join_events` (already `on delete set null`) — so deleting a profile row here is clean and won't fail with a constraint error or silently cascade-delete anything else.

## 63. About page's "Our story" rewritten with real copy, and no more em dashes on the public site

No migration needed — front-end only.

**"Our story" on `about.html`** now runs the copy given directly, replacing the earlier draft from §56: five paragraphs on why LACMS exists, what it's building, and the "learning from those ahead while lifting those coming behind" cycle connecting doctors, students and sixth-formers. Swapped in verbatim, no rewriting.

**Every em dash on the actual site is now a plain hyphen** — every `.html` page, the five Supabase email templates, and every user-facing string in `js/main.js`/`js/members.js` (status messages, confirm dialogs, button labels, the HTML fragments those two files build). Scoped deliberately to what a visitor or a president actually sees: developer-facing text — comments in the JS/CSS files, this README, the migration files — was left exactly as it was, since none of that is "on the website," and rewriting a project's entire internal documentation style wasn't what was asked. The JS files needed a line-by-line pass rather than a blind find-and-replace, skipping any line that's purely a `//` comment, so a rendered string like `"You're registered - cancel?"` got fixed while a comment explaining *why* that string exists stayed as originally written.

## 64. Fix: a deleted account kept showing up as "just joined" on the members hub and Network page

**Run `db/migrations/036-cleanup-join-events-on-delete.sql`** — Supabase Dashboard → SQL Editor → New query, paste, Run. Needs 020 and 022 already applied.

Direct feedback that §62's new "Manage Accounts" delete didn't fully remove someone — they'd still appear in the "X just joined the Network!" banner on `member-hub.html` and the recent-joins ticker on `member-network.html`. The cause: `network_join_events` (§migrations 020/022) deliberately captures a member or professional's name **at the moment they join**, not read live from `members`/`network_professionals` — so the feed still reads correctly even if someone's course or title changes later. That same design meant deleting their account left the captured event row behind completely untouched; the foreign key was already `on delete set null`, but "set null" only ever clears the *reference*, it was never going to delete the now-orphaned, still-visible row itself.

Two parts: a one-time cleanup deletes any join event that's already orphaned (from a deletion that happened before this migration existed), and two new `before delete` triggers — one on `members`, one on `network_professionals` — take a person's join event(s) with them the moment their account is deleted, going forward, no matter whether that deletion happens through the dashboard's Manage Accounts card or directly in Table Editor. All three places that read `network_join_events` (the hub banner, the Network ticker, and the Network page's own feed) needed no code changes — they just query the table directly, so a clean table is a clean feed everywhere at once.

## 65. Fix: the events page's RSVP button sent signed-in members to "buy a membership"

No migration needed — front-end only.

Each event card on `events.html` has always carried two buttons stacked on top of each other: a plain "RSVP" link straight to `join.html`, and — hidden by default, revealed by JS once a session is confirmed — a real one wired to `event_registrations`, the exact table the dashboard's Events card (`president_get_event_registrations()`, migration 028) already reads from. The real button was built and working (including the register/unregister toggle from an earlier session); the RSVP link next to it just never had a corresponding "hide once signed in" rule, so it stayed visible and clickable for everyone, member or committee included, sending an already-signed-in person to buy a membership they already had.

The fix is one attribute, not new logic: `data-hide-when-signed-in` on the RSVP link — the exact same site-wide mechanism that already hides "Join the society" nav buttons for anyone signed in, now doing the identical job here. Signed out, RSVP shows and Register stays hidden (join first, exactly as intended); signed in — member or professional, no distinction, matching `event_registrations`' own RLS policies, which never distinguished between the two either — RSVP disappears and the real Register/Registered toggle takes over, writing straight into the same table the president dashboard's Events card reads from. Verified the signed-out state directly: RSVP visible, Register hidden, on all eight event cards.

## 66. Fix: editing a name via Manage Accounts didn't update the "just joined" activity notification

**Run `db/migrations/036-sync-join-events-on-profile-edit.sql`** — Supabase Dashboard → SQL Editor → New query, paste, Run. Needs 020 and 022 already applied.

Reported directly: a professional created as "Odiri Oteri" was renamed to "Dr Odiri Oteri" through §62's Manage Accounts edit — the Network directory picked it up immediately (it reads `network_professionals.full_name` live), but the "just joined the Network" banner on `member-hub.html` and the ticker on `member-network.html` kept showing the old name. The cause: `network_join_events` (§migrations 020/022) deliberately *captures* a name — plus course/year/type for a member, or title/organisation/category for a professional — the moment someone joins, rather than reading it live, specifically so the feed still reads correctly even after that person's details change or they leave. Right call for "they moved courses two years later," wrong call for "I fixed a typo five minutes after creating the account" — nothing was watching for the second case.

Two new `after update` triggers — one on `members`, one on `network_professionals` — make the snapshot self-healing from here on: any future edit to a captured field, through *any* path (Manage Accounts, Table Editor, anything else that ever touches these tables), updates the matching `network_join_events` row(s) automatically, no code changes needed on the client side at all. Alongside that, a one-time backfill resyncs every existing row against its current `members`/`network_professionals` data — that's the part that actually fixes Odiri Oteri (and anything else already drifted) the moment this migration runs.

Checked whether the same staleness exists anywhere else "across the website": everywhere the Sankofa/MoTM/Events dashboard cards and the public Network page show a name, they resolve it live via a join or a direct RLS-visible select — no other snapshot to go stale. `motm_winners` was the one other candidate that looked similar at a glance, but it's a genuinely separate, hand-curated table with no foreign key back to `members`/`network_professionals` at all — the committee writes each month's winner's bio and photo themselves, so there's no "source of truth" row to sync from in the first place, and it was left alone.

## 67. Fix: creating an account via the dashboard sent two confusing emails, and the confirmation one led nowhere

No migration needed — front-end only, plus one email template's wording.

Reported directly: creating a member through the dashboard's Create Account panel sent two emails — a "confirm your email" one and a "set your password" one — and clicking the first left the new person on `member-login.html` with no way to ever actually choose a password.

**The actual bug**: the `signUp()` call that creates the login never passed `emailRedirectTo`. If this Supabase project has "Confirm email" switched on, `signUp()` sends its own confirmation email immediately and automatically — that's Supabase's behaviour, not something the code chooses — using whatever redirect the call gives it. Leaving it unset meant that email fell back to the project's generic Site URL instead of `member-login.html`, the one page that knows how to show a "set your password" form for a link carrying `?code=...` (a deliberate site-wide convention already documented at the top of the login page's own script — this site has no other flow that ever produces that param, so its mere presence already means "show the password form," confirmation links included, not just recovery ones). Land on the wrong page and that logic never runs, so the confirmation link just confirmed the address and went nowhere useful. The code then *also* fired its own follow-up password-reset email regardless, on top of whatever `signUp()` had already done — hence two emails, only one of which (sometimes neither) actually worked.

**Fixed both halves.** `signUp()` now passes `emailRedirectTo` pointing at the right login page (`member-login.html` or `mmg-login.html`), so *if* Supabase does send its own confirmation email, that link now correctly lands somewhere that shows the set-password form. And the follow-up password-reset email only fires when it's actually needed — checked via `signUpResult.data.session`: null means "Confirm email" is on and `signUp()` already sent the one email that matters (now working correctly), so nothing else is sent; a real session back means confirmation is off and `signUp()` sent nothing on its own, so the reset email is the only one that exists. Exactly one working email, either way, self-adapting to whichever "Confirm email" setting this project happens to have — no Supabase dashboard change needed on top of this.

**`email-templates/confirm-signup.html` reworded** to match, since it may now be the *only* email a new account ever gets: "Confirm your email" → **"Confirm your email & set your password"**, with copy explaining the one link does both. Kept intentionally neutral ("Your LACMS account is ready," not "has been created for you") since this same template also fires for MMG guests self-registering on `mmg-login.html`, not just accounts the president creates.

## 68. Executive Committee gets dashboard access — five cards, not eight

**Run `db/migrations/037-executive-committee-dashboard-access.sql`** — Supabase Dashboard → SQL Editor → New query, paste, Run. Needs 025, 026, 027, 028, 029, 030, 031, 033, 034 already applied (this migration only replaces function bodies and policies those already created — nothing new structurally).

Requested directly: give Executive Committee members (`members.member_type = 'executive_committee'`) access to the dashboard too, but only MMG, Sankofa, Nominations, Events and Gallery — User Activity, Create Account and Manage Accounts stay president-only, since those three touch full account rosters and the ability to create/edit/delete anyone's login, a materially bigger trust boundary than reviewing an application or curating the public gallery.

**Two new database functions establish the line**, the same way `is_president()` already does for the president alone:
- `is_executive_committee()` — true for any signed-in member whose own `members` row has `member_type = 'executive_committee'`.
- `is_dashboard_admin()` — true for the president *or* an executive committee member.

Every RPC and RLS policy behind the five shared cards (`president_get_mmg_guests`, the Sankofa application get/delete/status RPCs, `president_get_motm_nominations`/`president_delete_motm_nomination`, `president_get_event_registrations`, `president_lookup_names`, and every gallery-submissions/gallery-photos storage and table policy) swapped its `is_president()` check for `is_dashboard_admin()`. Everything behind the three restricted cards — `president_get_members`/`president_get_pending_members`/`president_get_professionals`, `president_mark_activated`, and every policy from §59 (Create Account) and §62 (Manage Accounts) — is untouched and stays `is_president()`-only. Real security boundary either way, same as it's always been: this is a database-level check, not something the page's own JS decides.

**Client side**, `president-dashboard.html`'s auth gate now checks two things instead of one: the hardcoded president UID first (unchanged), then — for anyone else signed in — their own `members.member_type`, exactly the same `auth.uid() = id` self-read every member already has. An Executive Committee session gets a `dashboardRole` of `'exec_committee'` instead of `'president'`; that value hides the three restricted landing cards outright (not just styled as locked), skips their three RPC calls entirely rather than firing a request that can only come back "Not authorized," and falls back to the landing grid if someone somehow lands on a restricted `#section` URL directly (a stale bookmark, a shared link) — defensive, not the real gate, since the RPCs behind it would refuse the data regardless of what this page does. The dashboard's own quick-link card on `member-hub.html` — previously hidden from literally everyone but the president — now reveals itself for both roles the same way.

**"President only" is "Executive Committee" everywhere it appeared** — the dashboard's own page eyebrow and meta description, and the quick-link card's tag on `member-hub.html` — since neither is accurate anymore now that a second role can be here.

## 69. Fix, properly this time: Create Account's "two emails, one of them broken" bug

No migration needed — front-end only. §67 fixed *some* of this and thought it was done; testing it for real turned up two more genuine bugs stacked underneath, both fixed now.

**Bug 1 — the double email was never actually fixed.** §67's fix for "only send the reset email when it's actually needed" checked `!signUpResult.data.session` — backwards. `session` is null exactly when "Confirm email" is *on* and `signUp()` has *already* sent its own confirmation email; that's precisely the case where a second email shouldn't fire, and the inverted check fired it anyway. It's also exactly the one case where `session` *does* come back (confirmation off, `signUp()` sent nothing itself) that a reset email is actually the only way anyone gets a link — and the inverted check skipped it there. Two real, opposite failures from one flipped `!`. Now reads `!!signUpResult.data.session`.

**Bug 2 — the surviving email's link led nowhere, on any device but the one that requested it.** This project defaults to the PKCE auth flow, where an emailed `?code=` only redeems successfully in the exact browser that requested it — the matching verifier lives in that browser's own storage, and nowhere else. That's invisible for a normal "forgot password" click (same person, same browser, both ends, most of the time) but *always* broken here: the president's browser requests the account-creation link, and a completely different person, on a completely different device, is the one who has to redeem it. No browser on earth has both halves a PKCE exchange needs. Fixed with a new shared `createImplicitFlowClient()` helper (`flowType: 'implicit'` on an isolated, non-session-persisting client) — every `signUp()`/`resetPasswordForEmail()` call that might be redeemed on a different device now goes through it, producing the older, fully self-contained `#access_token=...&type=...` link format instead, which needs no stored verifier and works from any device. Applied to Create Account (the reported case) *and*, preventively, to both regular "forgot your password?" flows (`member-login.html`, `mmg-login.html`) — the identical failure mode was always one "request on a laptop, check email on a phone" away from happening there too.

**Bug 3, found while fixing Bug 2 — `type=signup` links were never recognised at all.** Both login pages' recovery-link detection checked for `type=invite` and `type=recovery` in the URL, but not `type=signup` — the type Supabase's own `signUp()` confirmation link actually carries. A correctly-redeemable implicit-flow signup link would have still silently signed someone in and dropped them at the hub with no "set your password" prompt, on their still-unknown random password. Both `isRecoveryFlow` checks (`member-login.html`, `mmg-login.html`) now also match `type=signup`.

All three had to be fixed together for the fix to actually hold — any one alone still left a broken path. Nothing here should need a live-testing round-trip to verify again: the reasoning is that a link generated by `createImplicitFlowClient()` is fully self-contained (real tokens, not a redemption code), so it succeeds independent of which browser or device opens it, and both login pages now recognise every `type` value Supabase can put on it.

## 70. Fix: "Year Three" and "Year 3" landed a new account in its own separate group on the Network page

**Run `db/migrations/038-normalize-year-of-study.sql`** — Supabase Dashboard → SQL Editor → New query, paste, Run. No prior migration required.

Reported directly: a new account created with "Year Three" typed into `year_of_study` ended up its own separate group on the Network page, next to everyone else's "Year Three" — because most existing members were added with the year spelled out in words, and the two don't match as plain text even though they mean the same thing. (The Network page's own `yearGroupLabel()` already folds "Year 3", "Year Three" and "3rd year" into one *display* bucket — that part was already working — but the underlying *stored* value never actually changed to match, which is exactly the inconsistency being reported here.)

**Chosen digit form ("Year 3") as the one canonical form, everywhere, going forward** — not because it's inherently better than the word form, but because it's already what every display on the site (`yearGroupLabel()`, used by the Network page, the dashboard roster, and MoTM winner labels) normalises *to*. Making the stored data agree with what already gets shown, rather than the other way round, meant fewer places needed to change.

**Two places now normalise at the point of entry**, both in `js/members.js`: the dashboard's Create Account panel and its Manage Accounts edit form. A new `normalizeYearOfStudy()` — the same digit-first, then number-word ("one" through "seven"), then leave-non-numeric-text-alone logic `yearGroupLabel()` already uses for display, just a separate local copy since `member-network.html`'s script scope has no access to the president dashboard's — runs on whatever's typed before it's ever written to the database. "Year Three," "year three," "YEAR THREE" — all become "Year 3" the moment they're saved; "Foundation Doctor" and other genuinely non-numeric entries pass through completely unchanged, exactly like `yearGroupLabel()` already does for display.

**The migration is what actually fixes the *existing* mismatch** the report was about — normalising future input alone would have left old "Year Three"-style rows exactly as inconsistent as before. A one-time backfill converts every exact "Year One" through "Year Seven" (case-insensitive) already sitting in `members` and `pending_members` to its digit form. Deliberately an *exact* match only — something like "Year Three (transferred)" is left untouched rather than risk silently discarding real detail a broader pattern might have mangled.

## 71. Fix: the dashboard showed a stale "last active" even after a genuine, recent sign-in

No migration needed — front-end only.

Reported directly: Roberta signed in a few hours before the report, but the dashboard still showed her as not active in a day. Two real signals feed "how recently was this person active" — `last_seen_at` (the client-side heartbeat, upserted every 30 seconds by whichever page someone's on) and `last_sign_in_at` (Supabase's own server-side timestamp, set the instant a sign-in succeeds, no client JS execution needed afterward) — and `presidentLastActivity()` used to just take `last_seen_at` unconditionally whenever it existed at all, falling back to `last_sign_in_at` only if it didn't. That's backwards the moment the heartbeat itself goes stale for any reason (a tab closed before the next 30-second beat, a phone locked, a flaky connection on that one visit) while a real, more recent sign-in exists — exactly Roberta's case: an old heartbeat from a previous day silently outranked a real sign-in from a few hours ago, every time, because the code never actually compared *which one was newer*, just which one happened to be non-null first.

**Fixed to compare both timestamps and use whichever is genuinely more recent**, not whichever field wins an unconditional preference order. This is the one function every activity signal on the dashboard already read from — "Online now," the "Active · X ago" status pill, and the most-recently-active sort order all call `presidentLastActivity()` — so fixing it once fixes all three at once, and makes the whole system self-healing against either signal individually going stale: the heartbeat can still be missed sometimes (unavoidable — it depends on a client actually running JS), but it can no longer mask a fresher sign-in that Supabase's own server already recorded.

## 72. Fix, further: real activity was still getting hidden behind the activated_at flag

No migration needed — front-end only. Direct follow-up to §71 — reported as "members I personally know used their account earlier today, but it still doesn't show up," even after that fix landed.

**The remaining gate**: `presidentStatus()` only ever checked `presidentLastActivity()` (§71's fixed timestamp comparison) *after* first confirming `row.activated_at` was set — and `presidentIsOnline()` required it too, unconditionally. `activated_at` is a separate bookkeeping flag, set once when someone finishes `updateUser({password})` on their invite link — and this project has direct, documented history (migration 027) of that specific flag being wrong for real accounts. The practical effect: someone could have a fresh heartbeat or a same-day sign-in — genuine, unambiguous proof they used the site today — and the dashboard would still show "Hasn't opened invite," because a second, independent flag hadn't been set to agree with the timestamp that was already sitting right there.

**Reordered so real evidence is checked first, always.** `presidentIsOnline()` and `presidentStatus()` both now look at `presidentLastActivity()` on its own merits before touching `activated_at` at all — a heartbeat or a sign-in, at any point, is direct proof of use and doesn't need a second flag's permission to be believed. `activated_at` only still matters as a *fallback*, for the one case with genuinely no timestamp at all: someone the president has manually confirmed with "Mark active" but who has no tracked activity yet shows a plain "Active"; someone with neither shows "Hasn't opened invite."

**One state quietly retired: "Invite opened, not finished."** It used to mean "has `last_sign_in_at` but no `activated_at`" — but `last_sign_in_at` is now part of what `presidentLastActivity()` itself checks, so that combination now correctly reads as "Active · X ago" instead, with a real timestamp attached rather than a vague label with none. Nothing about the underlying tracking is lost, though: the "Needs a nudge" list and the "Mark active" button both still key off `activated_at` directly, completely unaffected by this — someone can now show "Active · 3 days ago" in the main roster *and* still correctly appear in "Needs a nudge" underneath it, which if anything is more useful than before: it tells the president both how long someone's been using a not-yet-flagged account, and that the flag itself needs a one-click fix.

## 73. Going-live polish: no more em dashes, banner reworded, homepage cards reordered, real social links

No migration needed — front-end only, across every page.

- **Every em dash on the site swapped for a plain hyphen.** A fresh sweep, since real content added since the last pass (committee bios, various fixes) could in principle have reintroduced one — turned out everything since then was already written with plain hyphens, so this pass changed nothing, just confirmed it stayed clean.
- **The construction-notice banner is retired.** `"From Nevin: The website is still under construction; my apologies for any errors."` → **"Website built by Nevin Boakye"**, on all 20 pages — the site's going live, so an apology for it being unfinished no longer fits; a plain attribution does.
- **Homepage impact cards reordered**: Discounts & Opportunities, then The ACMS Midlands Medics Gala, then Sankofa Mentorship, then Discover the LACMS Network, then Our Impact — a pure DOM reorder, each card's own CSS (colours, shimmer delay) is keyed to its class name, not its position, so nothing else needed to change to make the new order render correctly.
- **About page's "Our values" cards no longer say `[Placeholder]`** — Belonging, Mentorship, Excellence and Culture all read as finished copy now, matching the "Our story" section fixed earlier.
- **Instagram and TikTok buttons go somewhere now.** Every `.social-btn` IG/TikTok pair, across every page footer (40 links total), pointed at `href="#"` — now `https://www.instagram.com/lincolnacms/` and `https://www.tiktok.com/@lincolnacms`, both `target="_blank" rel="noopener"` to match how the existing LinkedIn button already opens externally.

## 74. Header banner shortened, homepage course list, Opportunities' "Learn more" is now a real gate

No migration needed — front-end only.

**The construction-notice banner is gone**, replaced with a plain "Built by Nevin Boakye" across every page — reasonable now that the site's actually launching, rather than apologising for it still being unfinished.

**Homepage course line**: "For students of Healthcare Professions-regulated courses" → "For students of healthcare-related courses" (the label is already uppercased by CSS — `.hero-courses-label`'s own `text-transform`, so the HTML just holds normal sentence case, same as every other eyebrow-style label on the site). **Biomedical Science** added to the course list underneath, between Dental Hygiene and Therapy and Diagnostic Radiography.

**Opportunities page's "Learn more" was quietly linking to whatever happened to be in each row's own `link` field** (real, member-perks-only-style external URLs) or rendering nothing at all if that field was empty — never actually gated on being signed in, and not really meant to be public-facing in the first place. It's now a deliberate, deterministic gate instead of an accidental one: every row always shows a "Learn more" button (a real `<button>`, not a link anymore); signed out, clicking it sends someone to `login.html` (the same account-type chooser this page's own "Sign in to see more" gate already uses, for consistency); signed in, since the fuller detail view this button is meant to eventually open isn't built yet, it says so plainly — the button's own label swaps to "Coming soon" for a couple of seconds rather than linking out to something that was never meant to be a public destination. `member-perks.html`'s own members-only opportunities list (`renderOpportunityCard`) is untouched — that one still links straight to the real URL, since it's genuinely member-gated already and the link there is the actual point.

## 75. Events page dropdowns rewritten, and em dashes fixed in seeded opportunity/news text

Run [`db/migrations/039-fix-em-dashes-in-seed-text.sql`](db/migrations/039-fix-em-dashes-in-seed-text.sql).

**Every "More about..." dropdown on events.html had a literal `[Placeholder]`** at the start of its expanded text, plus the copy itself read flat rather than something you'd actually want to click into. All 7 non-flagship events (Welcome and Launch, both Games Nights, the Sankofa Circle session, Professional Development, the Diabetes Day tournament, and the Winter Fundraiser) now have real, livelier copy with the same facts, no placeholder text left anywhere on the page.

**Em dashes turned up in seeded database text** that §73's site-wide sweep couldn't have caught, since that pass only covered files — this is content that lives in the database, seeded once by migrations 012 (opportunities) and 013 (news) and never touched again. Fixed the two migration files themselves (so a fresh install seeds clean text going forward) and added migration 039 above to update the same rows if you already ran 012/013 on your live database — it matches by title, so it's harmless to run even if you've since edited or deleted any of those rows yourself in Table Editor.

## 76. New: Website Activity - a president-only real-traffic dashboard

Run [`db/migrations/040-website-activity-tracking.sql`](db/migrations/040-website-activity-tracking.sql).

A brand new card on the president dashboard, separate from the existing "User Activity" card. User Activity is about signed-in *accounts* (member_presence heartbeats, last sign-in times). This new one is about the *site* - anonymous page-view traffic across all 20 pages, whether the visitor is signed in or not, or has an account at all.

**What it shows**: a live "X people on the site right now" pill (anyone who loaded a page in the last 5 minutes); five headline stat tiles (Today, Past 7 days, Past 30 days, Past year, All time - each with a views number and a visitors sub-count); a bar chart with a range switcher (Today by hour, 7/30 days by day, 90 days by week, 1 year/All time by month - one RPC, `president_activity_series`, handles every range by picking whichever bucket size actually reads well at that span, and zero-fills gaps so a quiet hour or day still draws as a real empty bar); and a top-8 pages leaderboard for whichever range is selected.

**How it's tracked**: `js/main.js` fires one insert into a new `page_views` table on every single page load, site-wide - completely anonymous, no login required. `visitor_id` is a random id generated once and kept in the visitor's own `localStorage`, purely so the dashboard can count *unique visitors* rather than just raw hits - it is never an account id, IP address, or anything else identifying, and it respects Do Not Track. There is no SELECT policy on `page_views` for anyone - the only way to read it back is through the three new `president_*` RPCs below, all `is_president()`-gated exactly like User Activity, Create Account and Manage Accounts already are (Executive Committee does not get this card).

**Three new RPCs**: `president_activity_summary()` (the stat tiles + live count in one call), `president_activity_series(range_key)` (the chart), `president_activity_top_pages(range_key, limit_n)` (the leaderboard).

One thing worth knowing: because tracking only started the moment this migration + the updated `js/main.js` go live, the dashboard will look genuinely empty (zeros everywhere, "no activity recorded yet") until traffic actually happens after that point - there's no way to backfill history for page views that were never recorded.

## 77. Website Activity: an optional manual baseline for visits before tracking started

Run [`db/migrations/041-activity-pre-tracking-baseline.sql`](db/migrations/041-activity-pre-tracking-baseline.sql) (needs 040 above already applied).

§76's tracking only counts what actually happens *after* it went live - there was never any way to know exactly how many people visited before that point, or on which days, since nothing was being recorded. This adds an optional, manually-set estimate instead of pretending that gap doesn't exist.

**To set one**: Table Editor → `site_settings` → edit the `value` for `activity_baseline_views` and `activity_baseline_visitors` (both start at `'0'`). No redeploy needed - the dashboard reads it live next time the panel opens.

**Where it shows up**: folded into the All-time stat tile only, with a small "incl. ~X est. before tracking" note so it's never mistaken for exactly-tracked data. It deliberately never touches the chart - there's no way to know which day(s) those historical visits actually happened on, so putting a lump estimate on a specific bar would be more misleading than just not showing it there at all. Switching the chart to "All time" shows a one-line footnote explaining the same thing, since that's the one range where someone might otherwise notice the bars add up to less than the stat tile above them and wonder if something's broken.

Leave both values at `0` (the default) if you don't have or want an estimate - the tile just shows exactly what's been tracked, same as every other tile.

## 78. Discounts page revamp: teaser for opportunities, rich text, partner photos, self-reported usage tracking

Run [`db/migrations/042-discounts-revamp.sql`](db/migrations/042-discounts-revamp.sql).

**"Members-first opportunities" is now a tease, not a full list.** Real titles still render behind it (not placeholder text), but blurred and faded behind a floating "Coming soon" card - the exact same pattern `opportunities.html` already uses for its own signed-out preview, just reused here.

**Discount (and opportunity) descriptions now support light formatting** - `**bold**`, `*italic*`/`_italic_`, blank lines for paragraph breaks, and a block where every line starts with `- ` becomes a bullet list. Written once in Table Editor, same as always, no new UI - just richer text than a single flat paragraph. Safe by construction: everything is HTML-escaped first, and only this fixed, small set of patterns is ever turned into real tags on top of that - there's no way stored text can inject arbitrary HTML.

**A partner photo per discount** - `discounts.image_url` (new column), optional, president-only to set in practice: paste a public image URL via Table Editor. Shows as a banner strip across the top of the card that fades into the card's normal background well before reaching the title - never a full-card photo, and card text never depends on what's in the image for contrast.

**Self-reported "times used" tracking** - new `discount_usage` table + `record_discount_reveal()`/`record_discount_used()` RPCs. Worth being upfront about the limit here: a discount gets redeemed by showing the digital membership card in person, and there's no till/POS integration, so this can never be a *verified* redemption count. What it actually tracks: "Reveal code" taps (a real, measurable action, now also a little celebration animation) and a deliberate "I used this" button a member can tap after redeeming in-store - entirely self-reported, shown back to them as "Used 3 times" on their own view of that card next time they're back.

**Also, cosmetic**: a "LACMS [current month]'s Discounts" banner at the top of the page, computed from today's date client-side, so it never needs a manual edit when the month turns over; a "New" badge on anything added in the last 14 days; and a staggered entrance animation on the discount grid, same convention as the member-hub announcements feed.

## 79. Discount photo upload straight from the site (president only)

Run [`db/migrations/043-discount-image-upload.sql`](db/migrations/043-discount-image-upload.sql).

**A second, easier way to set a discount's photo.** Migration 042 added `discounts.image_url`, settable by pasting a public image URL into Table Editor - that still works. This adds a small camera button in the top-right corner of every discount card, visible only when the president is signed in, that uploads a photo directly from their device instead: pick a file, it uploads to a new `discount-images` Storage bucket, and `image_url` is updated automatically. Either path lands in the same column and renders the same way on the card.

Gated the same way as every other privileged write on this site: storage policies restrict uploads/replacements/deletes to the president (read is public, same as the photos themselves already being visible to anyone on the page), and the column write itself goes through a `security definer` RPC (`president_set_discount_image`) that only ever touches `image_url` - never a route into editing a discount's code, description, or link. 8MB file size cap, image files only. Re-uploading for the same discount overwrites its existing photo in place rather than leaving the old one behind.

## 80. Discount photo redesign: darkened full-card tint, drag-to-reposition (president only)

Run [`db/migrations/044-discount-image-position.sql`](db/migrations/044-discount-image-position.sql).

**The photo now shows across the whole card, not just a strip at the top.** 78's original treatment faded the photo to a flat, opaque cutoff partway down the card; it now stays visible everywhere, tinted by whichever colour that card would have used anyway (gold/green/red/purple, or pink for Lounge 11) - the same fixed ~86%-opacity colour already used for every other discount card, so the photo sits at roughly the same ~12-14% visibility throughout rather than disappearing. Because that tint is always dark regardless of site theme, has-image cards now always use the light on-image text treatment, in both light and dark mode, rather than switching back to normal theme colours for the (now nonexistent) plain lower section.

**The president can also drag the photo to reframe it**, directly on the card - a new move-icon button next to the upload button (only shown once a card has a photo) toggles reposition mode: drag anywhere on the card to pan the photo, tap the checkmark to save. New `discounts.image_position` column stores it as a plain CSS background-position string (e.g. `"30% 60%"`), written through its own tightly-scoped RPC (`president_set_discount_image_position`) with the same one-column-only guarantee as the upload RPC. A freshly uploaded photo always starts centred again, since a new photo's old framing rarely still fits.

## 81. Discount card text readability fix, and the member's own card on the perks page

No migration - CSS and JS only.

**Supersedes 80's flat tint with an actual top-to-bottom fade.** The uniform ~86%-opacity wash from 80 turned out to still read as low-contrast in spots, especially on gold cards (gold is the lightest of the five card colours, so there's less natural separation between it and the off-white text on top). The photo now shows fully at the very top of the card - nothing sits there, text starts below it - then fades quickly to a strong, nearly-opaque tint for the rest of the card, where all the text lives: consistently dark enough to stay easily readable wherever text falls, photo still faintly visible underneath rather than a hard cutoff. The tint itself also switched from each colour's brighter badge-style accent to the darker end of its own `--deep-*` card gradient, which measurably held much better contrast once a bright bit of photo mixes in underneath (checked against WCAG's contrast formula directly, not just by eye).

**The member's own digital membership card now sits at the top of the Perks page**, same card as the members hub homepage (name, course/year, membership number, status) - a quick "this is you" before browsing discounts, and it flips to the LACMS branding on the back the same way every other copy of this card on the site does, automatically (the flip behaviour is wired up generically in `js/main.js` for any `.member-card` it finds, so this page's copy needed no extra JS of its own for that part).

## 82. Discount cards collapsed by default

No migration - CSS and JS only.

**Each card now starts as just a badge, the partner name, and a chevron** - the full card (photo, description, code, usage tracker, link) only shows once you tap it, tapping again collapses it back. Full-height cards were eating a lot of space in the grid, especially on mobile, before anyone had even looked at most of them; collapsed, four or five fit on a single phone screen instead of one. Built on the same expand/collapse pattern already used for committee bios and event rows elsewhere on the site (`.reveal-panel`, `[data-expand-row]`/`[data-expand-btn]`, `.is-expanded`) for a consistent feel, just wired up separately in `js/members.js` rather than reusing `js/main.js`'s generic version of it - these cards don't exist yet when that runs, since they're rendered later from the discounts fetch. A card with a photo only loads/shows it once expanded, both because there's no point rendering it before it's visible and because the photo's fade effect (81) is tuned for an expanded card's full height.

## 83. Several small fixes: Sankofa form, Network lock, member count, Opportunities lock

Run [`db/migrations/045-fix-sankofa-heritage-column.sql`](db/migrations/045-fix-sankofa-heritage-column.sql) and [`db/migrations/046-update-active-member-count.sql`](db/migrations/046-update-active-member-count.sql).

**Sankofa application form** - "Faith & spirituality" in the hobbies/interests list is now just "Faith".

**Fixes "Could not find 'heritage' column of 'sankofa_applications' in schema cache"** when submitting a Sankofa application. The column itself was already meant to exist (migration 006) - 045 re-adds it safely (`if not exists`, so it's a no-op if it's already there) in case that migration was never run, or PostgREST's schema cache just hadn't noticed it. After running it, also do Settings → API → "Reload schema" in Supabase to be sure.

**The Network page is now president-only.** Everyone else signing in sees a "Coming soon" note instead of the real page - same UX shortcut used for Perks/Sankofa/MoTM before they launched.

**The "Active members" stat** (index.html and about.html) is now 63. Same `site_settings.active_member_count` row from migration 042's era (031, really) - 046 just updates its value. It's also editable any time straight from Table Editor without needing a migration.

**The public Opportunities page is fully locked again**, for everyone, signed in or not - real titles still render behind the blur (so there's something genuine there, not placeholder text), but nobody gets a plain, un-gated view of any of it until it's actually ready. This had drifted to a partial gate (signed-out visitors got 2 free rows, any signed-in member or professional saw the full list) as the feature was being built out; reverted back to one fully-locked state for everyone, with copy that doesn't imply signing in would unlock anything right now.

## 84. Account requests - no more creating every login by hand

Run [`db/migrations/047-account-requests.sql`](db/migrations/047-account-requests.sql).

**Replaces "the committee creates every member's login by hand" with a request-and-approve flow.** Anyone who's paid their LACMS membership can now fill in their own details at [`request-account.html`](request-account.html) - full name, email, course, and year of study, both as proper dropdowns of LACMS's actual six courses and Year 1-6, not free text - plus an optional "anything else we should know?" note. No login needed to submit one, since they don't have one yet. It shows up as a pending row on a brand new **Account Requests** card on the president dashboard, sitting above Create Account (which still works exactly as before, for the rare case you want to add someone directly without them submitting anything).

The page is reachable two ways, matching what was asked for: share the link directly with whoever's just paid, or they can find it themselves from `login.html`'s new fourth card, `member-login.html`'s "already paid but no login yet" line, or `join.html` after the Students' Union payment step.

**From the dashboard, for each pending request you can:**
- Tick **"Membership payment confirmed"** once you've checked the Students' Union side - this is manual because nothing on this static site can see into the SU's payment system, so it's always the committee's own confirmation, never automatic.
- Click **"Remind to pay"** to open a pre-filled email nudging them to pay first, if they haven't - this is what covers "notify users who haven't purchased membership yet", since there's no email-sending capability on this site beyond Supabase's own auth emails, so every "contact this person" action here (same as everywhere else on the site) opens a pre-filled `mailto:` link rather than sending anything itself.
- Click **"Approve & create login"** - runs the exact same signUp()-then-insert mechanism the Create Account form already used (migration 032), just pre-filled from the request instead of typed in fresh. They're emailed to set their own password immediately. Approving without the payment checkbox ticked asks for confirmation first, but doesn't hard-block it - some edge cases are legitimately fine to wave through.
- Click **Reject** to turn a request down (they'd need to submit a new one to try again), or **Remove this request** once a request's already been approved or rejected and you don't need to keep it around.

A second submission from the same email while one's already pending is refused outright at the database level (shown as a friendly "already pending" message) rather than piling up duplicates.

**Also new: a one-time terms-of-use gate.** The first time any member - new or existing, however their account was created - lands on the members hub with `members.terms_accepted_at` still unset, a modal blocks the page (no close button, no clicking past it) explaining plainly what LACMS uses their profile and activity data for and why, with a checkbox they have to tick before "I agree & continue" enables. There's also a genuine, non-coercive way out - "I don't agree - sign me out" - rather than trapping them with no alternative. Since this checks the same column on every member row rather than just ones created through the new request flow, everyone who's used the hub before this shipped will also see it once, the next time they sign in - worth knowing before you run the migration, since it'll show up for your existing members too, not just new joiners.

## 85. Account requests fixes: course list, a submission bug, and a recurring schema-cache issue

Run [`db/migrations/048-fix-sankofa-missing-columns.sql`](db/migrations/048-fix-sankofa-missing-columns.sql) and [`db/migrations/049-fix-account-requests-course-list.sql`](db/migrations/049-fix-account-requests-course-list.sql).

**The course list changed**: Paramedic Science is gone, Nursing and Midwifery are now two separate options instead of one combined one, and Biomedical Science and Occupational Therapy are new. Updated everywhere a course list is hardcoded - request-account.html's dropdown, the dashboard's Create Account/Manage Accounts course field, and the Network page's course grouping/ordering - plus the database check constraint behind the request form, which needed its own fix (below) since it can't just read from a JS array.

**Fixes "new row violates row-level security policy for table 'account_requests'"** when submitting a request with the optional "anything else?" field left blank (i.e. almost every request). The insert policy checked `char_length(note) <= 2000` unconditionally, but `note` is nullable and `NULL <= 2000` evaluates to `NULL` in SQL, not `true` - which made the *whole* check fail, since Postgres RLS only ever lets a row through on an explicit `true`. 049 fixes the check to only measure the note's length when one was actually given, and also widens the course check constraint to the new eight-course list (using `not valid`, so it can't fail even if a row already exists with an old value like "Paramedic Science").

**Fixes "Could not find the 'study_style' column of 'sankofa_applications' in schema cache"** on the Sankofa mentee form - the same symptom as 83's heritage fix, but for a different column from the same migration (006). Since two separate columns from that one migration have now turned up missing, 048 re-adds everything 006 (and, for good measure, 004) was supposed to add - heritage, study_style, support_style, social_preference, fitness_preference - all with `if not exists`, so it's safe to run regardless of whether 045 already fixed heritage on its own. As with 045, also do Settings → API → "Reload schema" in Supabase afterward.

## 86. Account request course: an "Other" option, and a real approval bug fixed

Run [`db/migrations/050-account-requests-other-course.sql`](db/migrations/050-account-requests-other-course.sql).

**The course dropdown on request-account.html now has an "Other" option**, which reveals a plain text field to type in whatever course isn't in the usual eight yet. 050 swaps the database's fixed allow-list check (from 049) for just a sane length bound, since a free-text course obviously can't be checked against a closed list anymore.

**Fixes "insert or update on table 'members' violates foreign key constraint 'members_id_fkey'"** when approving a request. This is a genuine Supabase timing gap, not a bug in the approval logic itself: signUp() returns a brand-new account id immediately, but very occasionally the row behind it isn't visible yet to the very next query that references it - the members insert right after, in this case - because of ordinary eventual consistency between creating the auth account and it being fully queryable. Approving now retries that one insert a few times with a short backoff specifically when this happens, rather than failing outright on a race that almost always resolves within a second or two. The dashboard's existing Create Account form had the exact same latent risk (it's the same signUp()-then-insert pattern) and got the same fix, even though it hadn't been reported there yet.

**If a request already failed with this error before today**, there's some cleanup needed for that one specific person: the error message's account id is a real, already-created login with no profile attached yet. Easiest fix - in Supabase, open Authentication, delete that user by the email on the request, then hit Approve again on the dashboard; it'll create a fresh account that won't hit the same race twice in a row. Alternatively, follow what the error itself suggested at the time and finish it from Table Editor using that account id, then mark the request as approved (or just delete it) from Table Editor too, since both bypass RLS.

## 87. Automatic emails on approve/remind, and the year-of-study list

Run [`db/migrations/051-account-requests-year-list.sql`](db/migrations/051-account-requests-year-list.sql).

**Approving a request or clicking "Remind to pay" now actually sends an email on its own** - no one has to open their own inbox and click send. This is the one place on the whole site that works this way; everywhere else, "contact this person" is a mailto: link someone on the committee clicks themselves, since there's no other email-sending infrastructure here. Making these two genuinely automatic needed a real piece of backend: a Supabase Edge Function ([`supabase/functions/send-account-email/index.ts`](supabase/functions/send-account-email/index.ts)) that sends through [Resend](https://resend.com) (a transactional email API with a free tier that comfortably covers a student society's volume).

**One-time setup, all from the Supabase dashboard, no command line needed:**
1. Create a free account at [resend.com](https://resend.com) and grab an API key from there.
2. In Supabase: **Edge Functions → Deploy a new function**, name it exactly `send-account-email`, paste in the contents of `supabase/functions/send-account-email/index.ts`, and deploy.
3. Still in Edge Functions (or Project Settings → Edge Functions), add a secret: `RESEND_API_KEY` set to the key from step 1.
4. That's enough to start sending immediately, from Resend's own test address (`onboarding@resend.dev`) - fine for trying it out, but it'll look like a test sender to whoever receives it. Once you're ready for a real "from LACMS" address, verify a domain you control (e.g. `lincolnacms.uk`) with Resend, then add a second secret, `RESEND_FROM_EMAIL`, set to something like `LACMS <hello@lincolnacms.uk>`.

The function checks `is_president()` itself before sending anything, using whoever's actually signed in and clicking the button - the same authorization boundary every other privileged action on this site already uses, not something the browser could fake. If the function isn't deployed yet, or a secret's missing, Approve/Remind still work for their main job (creating the account, or just telling you it failed) - only the email itself won't go out, and you'll see a clear error rather than it silently not happening.

**Year of study also changed**: Year 6 is gone, replaced with a Foundation Year option at the start and a Masters option at the end - so the full list is now Foundation Year, Year 1-5, Masters.

## 88. CORS fix, student number, and branded emails

Run [`db/migrations/052-student-number.sql`](db/migrations/052-student-number.sql). Redeploy [`supabase/functions/send-account-email/index.ts`](supabase/functions/send-account-email/index.ts) with its latest contents (open the function in the Supabase dashboard's editor, replace everything with the current file, Deploy again - same function, no need to create a new one).

**Fixed "Failed to send a request to the Edge Function"** - a browser calling an Edge Function sends a quick preflight check first, which Supabase doesn't approve automatically; the function needed to explicitly say it accepts browser requests (CORS headers) and didn't. Every response from it, including that preflight, now carries them.

**Student number** is now collected on the request form - required, sits right under email - and carried through to the real `members` row once approved, mainly so it can be cross-checked against the Students' Union's own membership records if a payment ever needs confirming by more than name/email alone. Also addable from the dashboard's Create Account form and from an existing member's Edit Account modal (optional in both, since there's no way to require it retroactively for members who already exist).

**The two automatic emails now actually look like they're from LACMS**, not a plain, unstyled block of text: the LACMS crest, the gold/green/red tricolor strip the rest of the site uses everywhere, a serif heading in the same font family as the site's own headings (with the same web-safe fallback, since email clients can't load the real web font anyway), a proper gold call-to-action button instead of a bare link, and a footer with the university address and contact email. Built with inline styles throughout rather than a stylesheet, since most email clients strip anything that isn't inline.

## 89. Password set at request time, not approval time

Run [`db/migrations/053-account-requests-password-at-request.sql`](db/migrations/053-account-requests-password-at-request.sql).

**Fixes approved accounts not being able to log in.** The old flow had the dashboard invent a random password nobody would ever see, then email a link to replace it - approving now couldn't rely on that link reliably getting someone logged in. request-account.html now asks for a password (and a confirmation of it, checked client-side before anything's submitted) up front, and creates the real login right there at request time, with the password the requester actually chose. Approving later just has to attach a `members` row to that already-existing, already-working login - no signUp() call at approval time any more, no password-setup email, nothing that can go stranded in an inbox. The welcome email's wording changed to match: it tells them to log in with what they already set, not to go looking for a second email.

**A request submitted before this change has no login attached to it** (`auth_user_id` is null) - approving one of those now shows a clear message telling you to use Create Account for that person directly instead, then delete the old request. This should only ever affect requests sitting in the dashboard from before today.

**Known issue to check on your end:** testing this surfaced a "Error sending confirmation email" error straight from Supabase's own signUp() call, unrelated to anything in this change - it means your project has "Confirm email" switched on, and Supabase's own built-in email sending (separate entirely from the Resend setup above) is failing, most likely because its free built-in email service has a very low send-rate limit. Two ways to fix it, in Supabase → Authentication → Providers → Email:
- **Turn "Confirm email" off** - since the committee already manually reviews and approves every request, requiring Supabase's own email confirmation on top is arguably redundant here, and this is the simplest fix.
- **Or configure custom SMTP** (Authentication → Email → SMTP Settings) using the Resend account you already set up (Resend provides SMTP credentials, not just the API) - keeps email confirmation on, just routes it through infrastructure that's actually configured to send reliably.
Either way, this needs sorting on the Supabase side before account requests can be submitted successfully - it's a project setting, not something fixable from the codebase.

## 90. Perks and Sankofa opened up to every member; the Network gets its own "coming soon" card

No migration - JS and HTML only.

**Discounts/Perks and Sankofa Circle applications are no longer committee-only.** Both used to be gated behind `checkIsCommittee()` - a "coming soon" preview for every ordinary member, real accounts or not, since the account-request flow didn't exist yet and committee members were the only ones with real logins to test against. Now that real members can actually get an account, that gate was just blocking the exact people these features are for. Replaced with `checkIsMember()`, which only checks that a `members` row exists at all - member-perks.html, member-sankofa.html, their respective cards on the member hub, and the homepage's "Discounts & Opportunities" impact card all switched over. Sankofa still has its own separate `sankofa_eligible` gate on top (set per-member by the committee, same as before) - opening the committee gate doesn't change who's actually eligible to apply, just who can reach the page to find out. The now-fully-unused `checkIsCommittee()`/`isCommitteeMember()` helpers were removed rather than left behind - nothing else on the site used them.

**The Network gets the same "coming soon" treatment Perks and Sankofa used to have.** It was already locked behind `is_president()` on member-network.html itself (see 83), but its quick-link card on the member hub still showed as a normal, live-looking "Browse the network" link regardless - clicking it was the only way to discover it wasn't actually available yet. It now follows the exact same locked-card pattern as Perks/Sankofa: a `network-locked-card` ("Coming soon") shows for everyone except the president, who still sees the real, clickable card.

## 91. Sankofa Circle: Medicine members only

Run [`db/migrations/054-sankofa-medicine-only.sql`](db/migrations/054-sankofa-medicine-only.sql).

**Sankofa mentee applications are now Medicine-only**, narrowed from the old "Medicine and Pharmacy, plus aspiring medics/sixth formers" policy, and checked automatically from the member's own `course` rather than the old manual "Sankofa eligible" checkbox the committee had to tick per person. For anyone whose course isn't Medicine, the feature isn't shown as locked or "coming soon" - it just isn't shown at all, on the member hub's own card grid. It's a real, live feature; it's simply not for them, which reads differently to "not built yet." Someone who finds their way to member-sankofa.html directly without being a Medicine member still sees a plain explanation (updated to match - "Medicine members only" rather than the old, broader wording) rather than a confusing blank page.

The old "Sankofa eligible" checkbox still exists in Create Account/Edit Account (removing it felt like more than was asked for), it's just no longer what decides who sees this - course does that automatically now. Enforced a second time at the database level too: the existing deadline trigger on `sankofa_applications` (from migration 029) now also rejects a mentee application from anyone whose course isn't Medicine, so the rule holds even against a direct API call that skips the site's own UI entirely, not just client-side.

## 92. Discounts shuffle on every visit, and "I used this" can be undone

Run [`db/migrations/055-undo-discount-used.sql`](db/migrations/055-undo-discount-used.sql).

**Discount cards now show in a random order every time member-perks.html loads.** They previously always rendered in `sort_order` (the order set in the Table Editor), which meant whichever discount happened to be first always got the most attention. The fetched list is now shuffled client-side (a standard Fisher-Yates shuffle) right before rendering, so the order's different each page visit, without touching `sort_order` itself - that still controls the order shown in the dashboard and Table Editor, it's purely the member-facing page that's randomised.

**Tapping "I used this" can now be undone.** It previously incremented straight away with no way back - an accidental tap just sat there as a permanent, wrong count. The button now turns into "Undo (8)" for 8 seconds right after a tap, counting down; tapping it again during that window calls a new `undo_discount_used()` RPC that decrements instead, and the button reverts back to "I used this" immediately. If the 8 seconds run out without a second tap, it just quietly reverts to "I used this" on its own and the count stands - nothing further to do. `undo_discount_used()` mirrors `record_discount_used()` (migration 042) exactly: same `member_id = auth.uid()` scoping, same returned shape, floored at 0 so it can never go negative.

## 93. Discount photos show before tapping the card

No migration - CSS only.

**A discount's photo now shows on the collapsed card, not just once it's expanded.** The photo (and its tint, so text stays readable) used to only switch on via `.is-expanded.discount-card--has-image` in css/styles.css - a collapsed card was just badge + name on the plain card colour, and the photo only appeared after tapping to expand. Dropped `.is-expanded` from that rule (and its two light-mode `!important` overrides) so any card with a photo shows it immediately, collapsed or not; tapping still expands the same card to reveal the address/code/description underneath exactly as before, that part's unchanged.

## 94. Shorter discount photos on mobile

No migration - CSS only.

**On phones, a collapsed discount card's photo band is now shorter.** Once 93 made the photo always-visible, a grid of collapsed cards on a narrow phone screen was mostly just photo, stacked one under another - each card's 148px photo band plus its badge/title row added up fast with nothing to scroll past yet. Added a `max-width: 640px` rule that shrinks that band to 104px (and brings the tint's fade point in from 136px to 92px to match) - the hardcoded `136px` in every colour's gradient was switched to `var(--discount-photo-fade, 136px)` first so the one mobile rule adjusts all of them, in both themes, rather than needing its own override for each colour. Desktop and tablet widths are untouched; expanding a card still shows its photo at full size on any screen.

## 95. Membership fee corrected to £7.50, and Sankofa drops every mention of Pharmacy

No migration - HTML/JS only.

**The membership fee shown across the site was wrong - £10 instead of the actual £7.50.** Fixed everywhere it's quoted: join.html (the hero line, the members-hub preview blurb, and the "Ready to join?" panel), login.html's "Not a member yet?" card, and request-account.html's "Haven't paid yet?" note.

**Sankofa Circle mentee applications became Medicine-only in migration 054, but the application itself still talked about Pharmacy in several places** - leftover from before that change. Cleaned out of member-sankofa.html: the meta description, the hero lede, the stage dropdown (`Pharmacy, Year 1-4` and `Alumni Pharmacist` options removed), the "career in medicine or pharmacy" question (now just "medicine"), and the specialty placeholder's `Clinical Pharmacy, Community Pharmacy` examples. Also tidied the "Apply to Sankofa" choice modal (js/members.js, shown from sankofa.html's own apply button) to match: the mentee option now reads "Medicine student" rather than "Medical or pharmacy student", and the mentee-applications blurb drops "or Pharmacy". The mentor side of that same modal keeps "pharmacist" out of its copy too, dropping it from the mentor-option description and from the job-title placeholder's example - mentors are a separate, non-member path with no database restriction on background, but the whole flow reads as Medicine-only now rather than mixing messages. The committee's own Create/Edit Account course list and the dashboard's professional-record categories (used for already-recorded mentors) still include Pharmacy - those are unrelated to Sankofa eligibility and were left alone.

## 96. Hub "just joined" banner names professionals only, and join dates reset to this week

Run [`db/migrations/056-reset-join-dates-to-this-week.sql`](db/migrations/056-reset-join-dates-to-this-week.sql).

**The member hub's "just joined the Network" banner now only names professionals.** Students who've joined are counted into the "and N others" part instead of being named (e.g. "Dr A, Dr B and 6 others just joined the Network."). If only students joined recently, it just says "N new members just joined the Network." with no names. The Network page's own ticker and "all time" history are unchanged - those still list everyone, professional or student, by name.

**Every existing join event is reset to a random time within the last 5 days (migration 056).** Accounts were added over many weeks before anyone had access, so most had aged out of the banner's 30-day window. Only `network_join_events.created_at` is changed - the real `members.created_at` / `network_professionals.created_at` stay as they were.

## 97. Email log and resend buttons on account requests

Run [`db/migrations/057-account-request-email-log.sql`](db/migrations/057-account-request-email-log.sql).

**Every account request card now has an Emails section** listing each email category (Approval email, Payment reminder) with its latest status - Sent/Failed and when - and a Send/Resend button. Approval email can be (re)sent on approved requests, payment reminder on pending ones; earlier attempts (up to 5) are listed underneath, including the error text for failed ones. The old standalone "Remind to pay" button moved into this section. Every attempt, successful or not, is written to a new `account_request_emails` table by the dashboard itself, so the Edge Function needed no change.

**Failed sends are no longer silent.** Approving a request used to fire the welcome email and only log a console error if it failed, so a failure looked identical to success. Now the approval alert says the email failed and why, and the real reason from the Edge Function/Resend is shown (supabase-js normally hides it behind "non-2xx status code"). Most likely cause if you see "only send testing emails to your own address": `RESEND_FROM_EMAIL` isn't set to an address on a domain verified in Resend, so it's using Resend's sandbox sender, which can only deliver to the Resend account owner's own email.

## 98. Resend sandbox sender, and a bulk "send missing approval emails" button

No migration - JS only (needs 057 from section 97 already run).

**Emails to anyone but the Resend account owner fail with "You can only send testing emails to your own email address".** Until `RESEND_FROM_EMAIL` is set, send-account-email falls back to Resend's sandbox sender (`onboarding@resend.dev`), which Resend only lets deliver to the email the Resend account was created with. This is why test approvals worked and real approvals didn't. Fix (nothing to redeploy): in Resend -> Domains, add and verify `lincolnacms.uk` (add the DNS records Resend lists at wherever the domain's DNS is managed), then in Supabase -> Edge Functions -> Secrets add `RESEND_FROM_EMAIL` = `LACMS <noreply@lincolnacms.uk>`.

**The Account Requests section now shows a bar when approved accounts have no successful approval email logged** (approved while sending was broken, or before the log existed), with one button to send all of them, one at a time with a short gap to stay inside Resend's rate limit. It reports how many sent and lists any failures.

## 99. Network page merges the same course under different names

No migration - JS only, display-side (stored `members.course` values are untouched).

**Courses saved under different names now share one section on the LACMS Network page.** Older accounts carry the full degree title ("Medicine BMBS BMedSci") and newer ones from the request form carry the short name ("Medicine"), which used to land in two separate sections. They're now matched to one course and shown under one name: Medicine always as "Medicine BMBS BMedSci", and every other course under the longest/most complete variant actually in use (e.g. "Pharmacy" + "Pharmacy MPharm" shows as "Pharmacy MPharm"). The same name is used on member cards, the profile popup and the join ticker/history. The old combined "Nursing and Midwifery ..." title stays in its own section on purpose - it can't be split between Nursing and Midwifery, which are now separate courses. To change a course's displayed name, edit `NETWORK_PREFERRED_COURSE_NAMES` in js/members.js.

## 100. Events page text editable in Supabase

Run [`db/migrations/058-site-events.sql`](db/migrations/058-site-events.sql).

**Edit events in Supabase: Dashboard -> Table Editor -> `site_events`.** The migration creates the table and seeds it with the eight events currently on events.html, so nothing changes until you edit a row. Each row is one event: `name`, `date_text` (free text, e.g. "30 September 2026" or "TBC"), `time_note` (the small line under the date - put the real time/venue here), `summary` (short blurb), `tag`, `details` (the text revealed on expanding; blank lines make paragraphs), plus optional `title_url`, `link_label`/`link_url` and `button_label`/`button_url`. Untick `is_active` to hide an event, change `sort_order` to reorder, add a row to add an event. The public can read active rows; only you can edit them.

**Don't change `slug` on an event people have registered for** - registrations are stored against it. A new event needs a lowercase-with-hyphens slug (e.g. `spring-social`).

events.html still contains the original events as static HTML: it's what shows if the table is empty or can't load, and what search engines/no-JS visitors see. Once the table has active rows, the live rows replace it. The homepage's event carousel (index.html) is still static HTML and does not read this table. The Midlands Medics Gala details text no longer has an inline "MMG Portal" link (plain text only) - the title and the MMG Portal button link there instead.

## 101. Notifications - a bell with a count of what's new

Run [`db/migrations/059-notifications.sql`](db/migrations/059-notifications.sql). Needs the earlier migrations for the tables it reads (008, 003, 058, 013, 011, 029, 009, 010).

**Signed-in users now see a bell in the header** with a red count of content published since they last looked. Clicking it lists each section with how many are new, the latest title and how long ago, linking straight to the page. "Mark all as read" clears everything. The same counts also show as small pills on the Events / News / MoTM / Gallery nav links (desktop and mobile menu) and on the member hub's Perks card. The bell only appears once there's a session, so signed-out visitors see nothing new.

**What counts as new, and what clears it:** announcements (member hub), discounts + members-first opportunities (Perks), events (`site_events`), news posts, Member of the Semester honourees, gallery photos, and the MMG updates/perks you have access to. Visiting a section's own page marks it as seen (the hub marks announcements). Counting is "published after the last time you saw that section"; a section you've never opened counts from when your account was created, so someone new sees what's been added since they signed up. Only genuinely new rows count - editing an existing discount or event doesn't re-notify.

**How it's built:** per-user "last seen" times live in `notification_seen` (own rows only). `get_my_notifications()` does all the counting in one call and runs as the signed-in user, so row-level security decides what anyone is told about - e.g. MMG updates only count for people with MMG access, and nobody is notified about content they couldn't open. `mark_notifications_seen()` stamps with the server clock, not the browser's. Because it's stored server-side, read state follows the user across devices. The page shows last-known counts instantly from the session, then refreshes on load, every 60s while the tab is visible, and when the tab regains focus. If the migration hasn't been run, no bell appears (nothing breaks).

**Adding a section later:** add it to the CHECK in `notification_seen`, a UNION branch in `get_my_notifications()`, and a row in `SECTIONS` in js/notifications.js.

The migration also back-dates the eight seeded events from 058 so nobody opens the site to "8 new events" on day one. Also fixed: on a signed-in phone the header's icon buttons were wider than a 375px screen and pushed the menu button partly off-screen; the header spacing is tightened to fit the new bell as well.

## 102. "Member" tag on confirmed Network members

No migration - JS only. Confirmed members on the Network page (cards and the profile popup) with no committee role or mentor title now carry a **Member** tag, alongside the existing "Pending" tag on accounts that haven't signed up yet. Committee roles and Sankofa mentor titles still show as before; Member is only the fallback.

## 103. Hub Access - choose who can use each part of the members hub (president only)

Run [`db/migrations/060-hub-access.sql`](db/migrations/060-hub-access.sql) (wrapped in a transaction - if anything fails, nothing is applied). Needs 003, 008, 013, 015, 017, 025, 029, 054.

**New dashboard section: Hub Access** (president only - hidden from Executive Committee members, and the data functions behind it refuse anyone but you). Two parts:
- **Rules, one card per hub feature** - Discounts & opportunities, Sankofa Circle application, the Network, Member of the Semester nominations, and the News & updates feed. For each: allow Members and/or Professionals, optionally limit to certain member roles (Executive Committee, Supporting Committee, Sankofa mentors...) and/or certain courses (none ticked = no limit), and - for Perks and the Network - whether people without access see a locked "coming soon" card or nothing. Each card shows how many people currently have access.
- **Access grid** - everyone (members and professionals) by feature, with a tick or cross for whether they get it. Click any cell to force that one person on ("Always allow"), off ("Always block"), or back to following the rule. Forced cells have a gold ring; you (the president) always have everything. Search by name, or filter to members, professionals, or just people with overrides.

**It's enforced in the database, not just hidden in the page:** Discounts (Perks), the News feed, new Sankofa mentee applications, MoTM nominations, and the Network member directory all check these rules server-side. The hub cards, the Perks/Sankofa/Network/MoTM pages, the hub's "just joined" banner and the notification counts all follow them too. Not enforced in the database: the professionals directory and the "just joined" feed on the Network page itself - those are page-level only (as the Network always was).

**Defaults match how things worked before:** Perks - members; Sankofa - members on Medicine; Network - nobody but you; MoTM nominations and News feed - members and professionals. Course matching is "contains", so "Medicine" also covers "Medicine BMBS BMedSci" - the old exact "Medicine" check (page and database trigger) missed members saved with the full degree title; the Sankofa trigger now uses these rules (deadline unchanged). If the migration hasn't been run, every page quietly falls back to the old built-in rules.

**Things to know:** a Sankofa application is saved against a members row, so a professional can be granted Sankofa access but won't be able to submit. Opening the Network to people reveals the directory to them, so check the rule before ticking Members. Course/role rules only affect members; professionals are controlled by the Professionals tick (and per-person overrides).

## 104. Hub Access now covers the Platform Activity Dashboard, by committee title

Run [`db/migrations/061-hub-access-dashboard.sql`](db/migrations/061-hub-access-dashboard.sql) (after 060; also a single transaction). Needs 037 and 060.

**Each shared dashboard section now has its own rule** in Hub Access (a new "Platform Activity Dashboard" group): MMG, Sankofa, Nominations, Events and Gallery. Instead of every Executive Committee member seeing all five, you can choose who sees each one - by member role, by **committee title** (the "Committee role" set on each account, e.g. Treasurer, Events Officer - ticking titles means only people holding one of them), or person by person using the grid, which now has a Dashboard column group. The default for all five is exactly what it was: Executive Committee members. Titles can also be used on the hub-feature rules above (e.g. Network for the Treasurer only).

**What a person with partial access sees:** the dashboard card on the hub appears if they have at least one section; on the dashboard itself they only get the section cards they're allowed (a link to a section they don't have falls back to the landing grid), and the page only loads data for those sections. Anyone left with no sections is sent back to the hub.

**Enforced in the database:** every function behind the five sections (MMG guests, Sankofa applications/mentor applications and their actions, MoTM nominations, event registrations) and the gallery storage/table policies now check that section's rule instead of "president or Executive Committee". User Activity, Website Activity, Account Requests, Create/Manage Accounts and Hub Access stay president-only and aren't part of these rules. If the rules can't be loaded, the dashboard falls back to the old behaviour (Executive Committee members get all five).

Titles are matched case-insensitively against the committee role text, so "treasurer" and "Treasurer" are the same - but "Events Lead" and "Events Officer" are different titles.

## 105. Reminders, a Network profile prompt, and a guided tour

Run [`db/migrations/062-user-ui-state.sql`](db/migrations/062-user-ui-state.sql). All of this is in the new js/guidance.js (loaded on every page, does nothing for signed-out visitors). If the migration hasn't been run it still works - it just remembers things in that one browser instead of on the account.

**Reminders until they've acted.** On the members hub, the **Member of the Semester** card (until they've nominated this month - it's one a month, so it returns each month) and the **Sankofa** card (for people with Sankofa access who haven't applied yet, until the 11 October deadline) get a gentle gold pulse and a badge ("Prizes to win" / "Apply now"). On every other page a small pill ("Nominate someone for Member of the Semester - the winner and runners-up win LACMS prizes" / "Applications for a Sankofa Circle are open - apply today") appears after a few seconds; closing it hides it for that browser session, so it comes back next visit until they've acted. Sankofa shows before MoTM when both apply, one at a time, and never on the login/join pages, the dashboard, or the target page itself. Both respect Hub Access (nobody is nudged towards something they can't use), and pulses become static for anyone with reduced motion on. The MoTM hub card and motm.html now say **the winner and runners-up win exciting LACMS prizes**.

**Network profile prompt.** The first time someone opens the Network page (so for now, only you - and anyone you've let in), a dialog asks them to write a short bio (280 characters) and add a LinkedIn link, saved the same way as "Edit network profile" on the hub (professionals included). Skip it and it comes back after 3 days, then 7, 14 and 30 (never more than monthly); after two skips there's a "Don't ask me again". It only appears if the bio or LinkedIn is missing, saves a half-finished profile and asks again after 14 days for the rest, and stops for good once both are filled in. The LinkedIn field only accepts a linkedin.com link.

**Welcome tour.** The first time someone reaches the members hub (after accepting the terms, if it's their first login) they're offered a tour - once only, remembered on their account. If they accept, it spotlights each part of the hub (membership card, details, news, perks, Sankofa, Network, events, MoTM, notifications, light/dark, the menu), then walks through Perks, Events, Programmes, Opportunities, Member of the Semester, News, Gallery and About before returning to the hub. Steps that don't apply to that person (a card hidden by Hub Access, etc.) are skipped automatically. Next/Back, arrow keys, Esc to leave and "Skip tour" all work, and on phones the explanation becomes a sheet at the bottom. Anyone can replay it from "New here? Take the tour" at the top of the hub, or by opening member-hub.html?tour=1. To change what the tour covers, edit `STEPS` in js/guidance.js.

## 106. Pending members: manage them from the dashboard, and no more duplicates

Run [`db/migrations/063-pending-members-management.sql`](db/migrations/063-pending-members-management.sql) (one transaction). Needs 016, 017, 025 and 060.

**Why people were showing twice on the Network:** a pending member (added before they had an account) is only converted into a real member - and the pending row removed - when someone with that exact email logs in and has no member record yet. People who requested an account on the site (or were created from the dashboard) already had a member record by then, so their pending row was never touched and stayed listed as "Pending" next to their real card.

**What changed:**
- **New dashboard section: Pending Members** (president only). Lists everyone in `pending_members` with their email, course, year, type and when they were added, and flags likely duplicates: *Already has an account* (same email as a real member - certain) or *Same name as an existing member - check*. For each person: tick/untick **On the Network**, or **Remove**. A banner offers "Remove them" for all the certain duplicates at once; an "Add a pending member" form adds someone new (it refuses an email that already has an account or is already pending). Search and a "Possible duplicates" filter included. The table is also still in Supabase under Table Editor -> `pending_members`, unchanged.
- **Duplicates are cleaned up now and stop recurring:** the migration deletes pending rows whose email already belongs to a member (a one-off), a trigger removes a matching pending row whenever a member is created from now on, and the Network no longer lists a pending person if a member with the same email *or the same name* already exists - so duplicates with different emails disappear from the Network immediately, without deleting anything. (If two genuinely different people share a name, the pending one is hidden from the Network until the other is removed or renamed - the dashboard flags these for you to check.)

## 107. Add and remove people directly on the Network page (president only)

No new migration - uses migration 063 (pending members) and the president permissions from 032/035. Only visible when you (the president) are signed in.

**President tools bar** at the top of the Network page:
- **Manage people** switches the page into selection mode: clicking a card selects it (red tick) instead of opening the profile. **Select all N pending** grabs every not-yet-signed-up person in one go - the quick way to clear out duplicates. A bar at the bottom shows what's selected ("5 selected (3 pending, 2 member)") with **Remove selected** and **Clear**. Esc or **Done managing** leaves the mode. Your own card can't be selected.
- **Remove** always asks first and lists exactly who goes. Pending people are simply taken off (via `president_delete_pending_member`). Anyone with a **full account** has their membership/profile record permanently deleted - so the dialog says so plainly (and that their *login* stays until you delete it under Supabase -> Authentication -> Users) and the button stays disabled until you tick "I understand". If some removals fail, it tells you who and why; the page then reloads from the server so what you see is what's left. You can also open anyone's profile and use **Remove from the Network...** at the bottom.
- **Add person** opens a dialog: *Member* or *Healthcare professional*, and either **Pending** (no login yet - appears as "Pending", linked automatically when they sign in with that email) or **Create their login now** (creates the account and emails them a link to set their password, same as Create Account on the dashboard). It warns if someone with the same name is already on the Network before it adds them, and refuses emails that already have an account or are already listed.

The dashboard's Create Account form and this dialog now share one account-creation routine, so they behave identically.

## 108. Sixth-formers visible to executives only, and LACMS Resources

Run [`db/migrations/064-sixth-form-executive-only.sql`](db/migrations/064-sixth-form-executive-only.sql) then [`db/migrations/065-lacms-resources.sql`](db/migrations/065-lacms-resources.sql) (each a single transaction). 065 needs 037, 059, 060 and 061.

**Sixth-form students are now visible to the Executive Committee (and the president) only.** Everyone else - members and professionals - no longer sees them in the Network directory or in the "just joined" feed/banner. It's enforced in the database. Someone counts as sixth form if their *course* or *year of study* mentions sixth form / 6th form, A-levels, Year 12, Year 13 or "aspiring" (e.g. "Sixth form / aspiring medic"). That rule is the regular expression in `is_sixth_form_profile()` in 064 - if your entries use different wording, tweak it there and re-run just that function.

**LACMS Resources** is a new hub tile and page (member-resources.html): one tile per course (the eight courses plus "Other (All courses)"), each holding resources members have shared.
- **Sharing:** *Share a resource* - pick the course, a title and a description, then upload a **file** (PDF, Word, PowerPoint, Excel, text/CSV or image, up to 25 MB, drag-and-drop works) or add a **link** (website, video, tool). Say whether it's the member's **own work** or **from somewhere else** (external ones must credit the author/website), plus type, optional year of study and topic/module, and an optional preview image. Every card shows who shared it (name, course and year), when, the source credit and file name/size.
- **Previews:** PDFs and images preview inline; YouTube links show their thumbnail and play in a privacy-friendly embedded player; other links show the site's icon and domain; any resource can carry an uploaded preview image. Files open through short-lived signed links, so nothing is publicly hosted.
- **Review ("purgatory"):** what a non-executive member shares is **pending** - visible only to its author (under *My submissions*) and the executive committee - until an executive approves it. Executives see a **Review queue** (with a count on the hub card and on each course tile), can preview anything, then **Approve** or **Reject** with an optional reason the author sees; the author can edit and resubmit (any edit sends it back for review). Executives' own submissions publish straight away, and executives can remove any resource. All of this - including that nobody can approve their own submission or pose as another uploader - is enforced by row-level security, triggers and the private `lacms-resources` storage bucket.
- **Who can see it:** a new Hub Access rule, **LACMS Resources**, set to **Executive Committee members only** with a locked "Coming soon" card for everyone else. When you're ready to launch, open Hub Access on the dashboard and widen the rule - no code change. New approved resources also feed the notification bell.

Moderation rights are "president or Executive Committee member" (not tied to the Hub Access rule). If you re-run 065 it's safe: existing tables, policies and rows are left alone.

## 109. LACMS Resources polish: custom dropdowns, "new" markers and motion

No migration - front-end only.

**Dropdowns redesigned.** On the Resources pages the native browser dropdowns are replaced with a custom control: a rounded button that glows gold when a filter is active, a chevron that flips, and a floating menu that fades in with a tick on the chosen option. It's fully keyboard-accessible (arrows, Home/End, type-a-letter, Enter/Space, Esc - which closes only the dropdown, not the dialog behind it) and screen-reader labelled; the real `<select>` stays underneath so nothing else changes. The File/Link and Own work/From elsewhere choices in the Share dialog are now pill-style segmented toggles. Dropdowns elsewhere on the site (Sankofa form, etc.) also lose the default OS look - custom chevron, gold hover.

**Notifications adopted on the Resources pages.** Anything approved since you last opened the page is flagged: a gold "N new" pill on each course tile, a "New" tag and gold outline on the cards, a "N new resources since your last visit" banner on the home view, and a "new since your last visit" count on each course page. A **Recently added** strip shows the latest four across all courses. The hub's LACMS Resources card now carries the bell's new-count pill too. (js/notifications.js exposes the previous-visit time as `window.lacmsPreviousSeen` for any page that wants it; your own submissions never count as new.)

**More polish:** shimmering skeleton placeholders while loading; tiles and cards rise in with a stagger; smooth transitions between the home and course views; an icon per course; the tile arrow and icon animate on hover; counts ease up; thumbnails fade in (with a play badge on videos); Read more / Show less on long descriptions; a breadcrumb; sort (newest / oldest / A-Z), a clear-search button, "Showing X of Y" with Clear filters, and "/" to jump to search; friendly empty states with a Share button; the Share dialog gets a live character counter, a shake on errors and a progress bar while uploading; approved/rejected/deleted cards slide away. Everything respects "reduce motion".

## 110. Resources: standout sharer names, likes and comments, click-to-open cards

Run [`db/migrations/066-resource-likes-comments.sql`](db/migrations/066-resource-likes-comments.sql) (one transaction; needs 060 and 065). Until it's run, everything else works - the like and comment counts just don't appear.

**Who shared it now stands out.** Every card (and the preview) shows a coloured avatar with the sharer's initial - a distinct colour per person - next to their name in bold, with their course, year and when beneath.

**Likes and comments.** Anyone who can open an approved resource can like it (a heart with a pop-and-ring animation; click again to unlike) and comment on it. Counts show on every card. Comments live in the preview: author avatar and name, time, newest at the bottom, post with the button or Ctrl+Enter, up to 1000 characters. You can delete your own comments; executives can delete any. Likes and comments only open once a resource is approved. Enforced in the database: the commenter's name is stamped by the server (it can't be faked), who liked what stays private (only counts are shared), and liking never touches a resource's review status. The Comments button on a card jumps straight to the conversation.

**Click anywhere on a card to open the full preview.** (The title is a real button too, so keyboard users get the same.) Buttons and links on the card still do their own thing, and selecting text doesn't trigger it.

**Card animation.** Hover: the card lifts, gets a gold edge and glow, the thumbnail zooms, the title underlines and an arrow slides in. Press: it squashes slightly and a gold ripple spreads from the click point. Opening: the preview grows out of the card you clicked. Reduced-motion settings turn all of it off. (Also fixed: the entrance animation was freezing cards in place so hover lifts never showed.)

## 111. Resources: one list with a course filter (replaces the course tiles)

No migration - front-end only. (Supersedes the "one tile per course" layout described in section 108.)

LACMS Resources now shows **every resource in one list**, newest first, with a row of **course chips** above it ("All courses" plus each course and "Other (All courses)"), each with its resource count and a red dot when something in it is new since your last visit. Click a chip to filter; click "All courses" (or Clear filters) to go back. Each card shows its course as a badge so it's clear where it belongs. The type, source (personal/external), year and sort dropdowns and the search box (which now also matches course names) work together with the chips, and the list loads 18 at a time with a "Show more" button. `member-resources.html#c=Medicine` still deep-links to a course. On phones the chip row scrolls sideways and keeps the selected chip in view. Sharing a resource while a course chip is selected pre-selects that course in the form. "My submissions" and the executive "Review queue" are unchanged. Cards keep their avatars, likes/comments, hover and click animations, and the "Recently added" strip is gone since the whole list is already newest-first.

## 112. Resources: pick several courses and several years

Run [`db/migrations/067-resources-multiple-courses-years.sql`](db/migrations/067-resources-multiple-courses-years.sql) (one transaction; needs 065). **Run it before relying on the new Share dialog** - the site now reads and writes lists of courses/years, which only exist after this migration.

In the Share (and Edit) dialog, **Courses** and **Years of study** are now rows of toggle pills: tick as many as apply, with a live "3 selected" count and *Select all* / *Clear* links. At least one course is required; leaving years empty means "suits any year". Existing resources are carried across automatically (their one course becomes a one-item list, their year - if any - a one-item list).

On the page: a resource appears under every course chip it belongs to (and counts in each), while "All courses" counts it once. Cards show the first two courses and "+N" for the rest (full list on hover), and years are summarised ("Years 1-3", "Year 1, Year 2"). The year filter shows resources for that year **plus** any not tied to a specific year. The preview's heading lists all its courses and years. `resources.course` and `resources.year_of_study` are replaced by `courses` and `years`; `get_resource_counts()` adds an `__all` row with the true distinct total.

## 113. Heading font changed from Playfair Display to Fraunces

Front-end only. The site's display serif (headings, titles, the big numbers and names) was Playfair Display; it's now **Fraunces** - a warmer, more characterful serif with an optical-size axis, so large headings stay sharp and small ones stay sturdy. It's set in one place: the `@import` line at the top of css/styles.css and the `--font-display` variable. To try a different serif, change those two. (Emails still use Georgia, since email clients can't load web fonts.)

## 114. Resources: press and ripple only on a real click, not a drag

Front-end only. The card's squash-on-press and gold ripple used to fire on every pointer-down, so scrolling by touch, dragging, or selecting text over a card all triggered the "tap" animation. Now the press effect starts on pointer-down but is cancelled the moment the pointer moves more than 6 px (or the browser takes over for scrolling), the ripple only appears when a click actually completes, and the tail end of a drag no longer opens the preview. A small wobble while clicking (under 6 px) still counts as a click.

## 115. Resources: "Read more" opens the preview

Front-end only. On a resource card with a long description, "Read more" no longer expands the card in place - it opens the full preview popup (which shows the whole description, the file/link preview, likes and comments), growing out of the card like a click on the card itself.

## 116. Resources: sort by most popular

Front-end only (uses the likes/comments from migration 066). The sort dropdown on the Resources page has a new **Most popular** option: resources are ranked by likes plus comments (a comment counts double, since it's a stronger signal than a like), with ties broken newest-first. It ranks the whole list, not just the page of cards currently showing, and works together with the course chips and the other filters.

## 117. Resources: PDF preview fits the full page width (mobile fix)

Front-end only. On phones the browser's built-in PDF viewer inside the preview popup opened heavily zoomed in. PDFs are now drawn with PDF.js (loaded on demand from cdnjs) onto canvases sized to the popup's full width, so each page is visible edge to edge from the start, in a tall scrolling area with a "Page X of N" indicator and **-** / **Fit** / **+** zoom buttons (zoomed pages scroll sideways). Pages render lazily as they scroll into view and re-fit if the phone is rotated. If PDF.js can't load (offline, blocked), it falls back to the browser's own viewer. The popup itself is also roomier on phones (smaller padding, near-edge-to-edge), image previews size to the width instead of being letterboxed, and video embeds use 16:9.

## 118. "New" tag on pages someone has recently been given access to

Optionally run [`db/migrations/068-user-ui-state-access-seen.sql`](db/migrations/068-user-ui-state-access-seen.sql) (needs 062) so this follows people across devices; without it, it works per browser.

When a person is given access to something - by widening a Hub Access rule, or by a per-person override - a gold pulsing **New** tag appears on that card on their Members Hub: Discounts & opportunities, Sankofa, the Network, Member of the Semester nominations, LACMS Resources, and (on the hub's dashboard card, and on the individual section cards inside the dashboard) any dashboard section they've been given. The tag clears when they open that page (clicking its card, or arriving at the page by any route) or after 14 days, whichever comes first.

How it works: there's no per-person "granted on" date in the database (access comes from rules that look at someone's role, course and so on), so the site remembers, per person, when each feature *first showed up as allowed* for them. The first time it runs for someone it records everything they already have as a baseline - so nobody sees a wall of "New" tags when this ships, and brand-new accounts start clean - and from then on anything that becomes allowed is tagged. If access is removed and later given back, it counts as new again.

## 119. "What's new for you" summary when people sign in

Optionally run [`db/migrations/069-user-ui-state-welcome-seen.sql`](db/migrations/069-user-ui-state-welcome-seen.sql) (needs 062 and 068) so "when did they last see it / did they switch it off" follows people across devices; without it, this is remembered per browser.

When someone signs in, a "Hi <first name>, here's what's new" window opens with up to three groups - only the ones that have something in them, and nothing at all if there's nothing to say:

- **You've been given access** - pages newly opened to them by Hub Access (the same "New" detection as section 118), announced once. Dashboard sections are grouped into one "Dashboard access" row.
- **Waiting for you** - a Member of the Semester nomination they haven't made this month, a Sankofa application they haven't sent (with days left until the deadline), resources they shared that have been approved or not approved since they last saw this window, and for reviewers: the number of resources awaiting review (executive committee / president) and account requests awaiting approval (president only).
- **New since you last looked** - the bell's counts (announcements, perks, events, news, Member of the Semester, gallery, MMG, resources) taken *before* the page they land on marks its own section as seen, with the latest title for each. The section of the page they're on isn't repeated.

Rules: it appears every time they sign in, and otherwise at most once per browser session and not within 3 hours of the last time. It waits for the terms gate, the welcome tour offer and any other dialog to clear, and a brand-new member gets the welcome tour first (the summary starts from their next sign-in). Each row links to the page; following a "given access" row counts as opening it, which clears its "New" tag. "Don't show this when I sign in" in the window switches it off (the same link switches it back on), and the bell's new "What's new for you" link reopens it any time, even when it's switched off.

Nothing here changes what anyone is allowed to see: every figure comes from queries that run as the signed-in person, so row-level security decides what each person is told about.

## 120. Direct messages on the Network page

**Run [`db/migrations/070-chat.sql`](db/migrations/070-chat.sql) in Supabase** (needs 060/061 for Hub Access, 025, and 063). Until it's run nothing changes on the site - no Messages tab, no message icons.

Anyone who can use the Network (the Hub Access rule "network") can message anyone else who can. Open the Network page and you'll see **People | Messages** tabs:

- **Starting a chat:** the message icon that appears on a person's card (on hover on a computer, always on a phone), "Send a message" in their profile pop-up, or "New message" in the Messages tab (search by name or course). People who haven't signed up yet (pending) can't be messaged.
- **Messages tab:** conversation list (newest first, unread counts, search, "typing…"), and the thread: day separators, grouped bubbles, links clickable, "Sending… / Sent / Seen", "Not sent - Retry" if it fails (a retry can never double-send), older messages load as you scroll up, a "New messages" jump button, drafts remembered per conversation, Enter to send (Shift+Enter for a new line; on phones Enter is a new line). Up to 2,000 characters.
- **Live:** messages arrive instantly (Supabase Realtime). If Realtime is off or drops, the page polls every few seconds instead. Typing indicators use Realtime broadcast and aren't stored.
- **Unread everywhere:** a chat icon with a count sits beside the bell in the header, the Messages tab and page title show it too, a toast appears when something arrives while you're on the People tab, and the sign-in summary (section 119) lists unread messages.
- **Each person's controls** (the ⋯ menu in a conversation): mute, block/unblock, report, clear conversation (from their side only). On their own messages: delete (removes the text for both people) and copy. On someone else's: copy and report.

**Privacy and safety.** Only the two people in a conversation can read it - the president included. The only way anyone else sees a message is a **report**: it sends the reported message and the nine before it to the president, who reviews it in the dashboard's new **Message Reports** section (president only): mark resolved/dismissed with a note, reopen, or **pause that person's messaging** (they keep the rest of the site). Blocking works both ways and the blocked person isn't told. Server-side limits: 20 messages a minute per person, 10 reports a day. All of this is enforced in the database (row-level security plus functions that check who's calling) - the browser can't write to the chat tables directly.

Good to know: deleting a message removes its text, so a harasser can't be reported for something they've already deleted - but a report's snapshot is taken at the moment it's made, so reporting early matters. There are no attachments or email notifications (both would be natural next steps). If someone loses Network access (a Hub Access change, or removal from the Network), they can no longer send or receive; existing conversations stay in the database.

## 121. Live pop-ups, and the Resources buttons

**Live pop-ups.** Anything new that arrives while someone is on the site slides up from the bottom of the screen, whatever page they're on: a direct message (shows who it's from and a preview, several in a row collapse into "3 new", muted conversations stay quiet, click to open the chat) or new content in any bell section (announcements, perks, events, news, Member of the Semester, gallery, MMG, resources). They dismiss themselves after 8 seconds (the gold bar; hover or focus pauses it), can be closed with the x, and never stack more than three. The first check on each page is only a baseline, so nothing pops up for things that were already waiting - the sign-in summary (section 119) covers those. The Network page's own chat shows message pop-ups itself, so they aren't doubled there.

Messages arrive instantly once migration 070 is run. For content, optionally run [`db/migrations/071-live-notifications.sql`](db/migrations/071-live-notifications.sql) so new content is pushed instantly too; without it the pop-ups still appear, within about a minute.

**Resources toolbar.** "My submissions" and "Review queue" are now a single pill-shaped control with icons and count badges (stacked evenly across the width on phones) instead of plain text links.

## 122. Sixth-form students: blurred, and no messaging (except for the Executive Committee)

Run [`db/migrations/072-sixth-form-blurred-and-no-messaging.sql`](db/migrations/072-sixth-form-blurred-and-no-messaging.sql) (needs 064 and 070). Everyone except the Executive Committee and the president now sees sixth-form students on the Network as blurred "Executive Committee only" cards: no name, course, bio or link, not clickable, not searchable, no message icon. The redaction is done in the database (placeholder name and a meaningless id are sent), so there's nothing to uncover in the page. Messaging is blocked in both directions between a sixth-form student and anyone who isn't an executive, and such conversations drop out of inboxes and unread counts. The "just joined" ticker and banner still hide them entirely. Until 072 is run they stay hidden completely (as in 064).

## 123. PIN-protected resources

**Run [`db/migrations/073-resource-pins.sql`](db/migrations/073-resource-pins.sql) in Supabase** (needs 065-067; the chat from 070 is only needed for the "Message them" button). Until it's run the Resources page works exactly as before and just doesn't offer the lock.

**Sharing:** the Share / Edit form has a **Protect with a PIN** switch. Turn it on, type a 4-8 digit PIN (or tap Generate; Copy copies it) and the file or link is locked. When you edit one of your own resources the PIN is shown there (only to you) and you can change or remove it. Changing the PIN locks everyone out until they get the new one; removing it unlocks it for all. Locking or unlocking doesn't send a resource back for review (other edits still do).

**Opening:** everyone with access still sees the card - title, description, who shared it, likes and comments - marked **PIN protected** with a lock thumbnail and an **Unlock** button (the preview shows the same PIN form where the preview would be). Entering the right PIN opens it and remembers it for that person on every device. Underneath, **Message <name> for the PIN** opens a chat with the uploader with a polite request already typed in (never sent for them); without chat access it points to them in the Network. Wrong guesses are rate-limited: 5 wrong tries on one resource pauses that person for 15 minutes (with a live countdown), 20 an hour overall, 60 an hour on one resource from everyone.

**Who can open without a PIN:** the person who shared it, and executives (they have to review and moderate everything). Executives can take a PIN off someone else's resource but can never see or set one.

**How it's enforced:** in the database, not the page. The link / file path / preview image columns can no longer be read from the resources table (the page asks `get_resource_locations`, which only answers for resources you may open), the private storage bucket's read policy checks the same rule, and PINs sit in a table nobody can read directly. Good to know: PINs are stored as typed so the sharer can see them again (guarded by the above), and the title and description stay visible to everyone - don't put anything secret in them.

## 124. Insights for people who share resources

**Run [`db/migrations/074-resource-insights.sql`](db/migrations/074-resource-insights.sql)** (needs 064, 065, 066 and 073). Until it's run nothing is recorded and no insights appear; everything else works as before.

**What's recorded:** a *view* when someone opens a resource's preview, a *download* when they download a file, a *click* when they open a link. The database ignores your own activity, only counts approved resources the person can really see, only counts downloads/clicks they're allowed to make (a PIN-locked resource can't be "downloaded" without its PIN), and de-duplicates (one view per person per resource per 30 minutes; downloads/clicks at most once every 10 seconds).

**What the person who shared it sees** (My submissions, and the Insights button on their own cards):
- *Your impact* at the top: total views, downloads & clicks, likes and comments across everything approved, plus the most popular resource.
- A metrics row on each card (views, downloads or clicks, likes, comments, and unlocks for PIN-protected ones).
- An **Insights** window per resource: headline numbers (views, people reached, downloads/clicks, likes, comments, unlocks and wrong PIN tries), a day-by-day chart for 7, 30 or 90 days (views / downloads & clicks / likes, hover or tab to a day for the exact figure), **who liked it**, **who unlocked it** (PIN-protected only), the audience by course, recent activity, and **Download CSV**.

**Update (section 126): the person who shared a resource can now also see who downloaded it or clicked its link.** The paragraph below describes the original counts-only design.

**Privacy:** only the person who shared a resource can read its insights - the database checks, so not even executives or the president can read someone else's. Views, downloads and clicks are counts only (the audience is aggregated by course and the activity timeline doesn't name anyone for those). Names appear only for likes, comments and unlocks - things people did to that resource on purpose. Sixth-form students always appear as "Sixth form student" unless the person looking is an executive. **Likes used to be anonymous; now the person who shared a resource can see who liked it** - the like button's tooltip says so. Event rows are never readable from the browser, and there's no pruning, so the table simply grows (an index keeps it fast; ask if you ever want old events trimmed).

## 125. Messages anywhere: the floating chat dock

Needs migration 070 (and nothing new). On every page except the Network page and the login / join / request pages, people who can message see a round **Messages** button in the bottom-right corner with their unread count (it gives a little shake when something new arrives). It opens a chat panel over the page - a small window on a computer, a full-screen sheet on a phone - with the same conversations, live delivery, read receipts, typing, retry-safe sending, and mute / block / report / clear as the Messages tab, so they can read and reply without leaving what they're doing. The expand icon in the panel's header opens the full Messages page.

It remembers: if it was open (and on which conversation) it comes back after moving to another page. Everything else on the site that used to send people to the Network page now opens the dock in place: the chat icon beside the bell, a message pop-up ("Amara: ..." - and there's no pop-up for the conversation you're already looking at), and "Message them for the PIN" on a PIN-protected resource (which pre-fills the request but never sends it). On the Network page itself nothing changes - it stays the Messages tab.

To keep every page light, the dock fetches only the unread count until it's opened (or a message arrives); the conversation list loads the first time it's opened. The back-to-top button shifts left to make room for the launcher.

## 126. Insights: who liked, downloaded or clicked

Run [`db/migrations/075-resource-insights-who.sql`](db/migrations/075-resource-insights-who.sql) (needs 074). In a resource's Insights window the person who shared it now sees **who** downloaded it (or clicked its link) as well as who liked it: name and course/year or title, how many times each person did it (shown as a gold "3x" tag), and when they last did, newest first, with Show all for long lists. Names also appear on download and click entries in the Recent activity timeline, and the CSV export has a "Who downloaded it" / "Who clicked the link" section. Views stay counts only, and the "Who it reached" breakdown stays an anonymous count by course. As before, only the person who shared a resource can see any of this, their own activity isn't counted, and sixth-form students appear as "Sixth form student" unless the viewer is an executive.

Members are told: the preview of anyone else's approved resource now says "The person who shared this can see who likes, downloads or opens it", and the like button's tooltip says the same.


## 127. Stay signed in until they log out

The site no longer ends sessions on a timer. The earlier 30-day auto sign-out is removed (`js/members.js` now just deletes the old `lacmsSessionStartedAt` timestamp it used). People stay signed in across page loads, closing the browser and restarting the computer: the access token is renewed in the background with Supabase's refresh token, which doesn't expire on a schedule. Only the "Log out" buttons end a session (or someone clearing their browser data).

**One setting to check in Supabase** - these can sign people out regardless of the website code: Authentication -> Sessions (Settings -> Auth in some dashboards): leave **Time-box user sessions** and **Inactivity timeout** *off* (they're Pro-plan options; if either is set, sessions end after that long). Also keep JWT expiry at its default (1 hour) - that only sets how often the token is silently renewed, it doesn't sign anyone out. Two things outside our control: Safari clears a website's saved data after 7 days of not visiting it, and private/incognito windows forget everything when closed - in both cases people simply log in again.

## 128. View-only resources (downloads switched off)

Run [`db/migrations/076-resource-view-only.sql`](db/migrations/076-resource-view-only.sql) (needs 073; 074 for the Insights tweak). Until it's run the Resources page works as before and just doesn't offer the option.

When sharing (or editing) a **PDF or image**, an **Allow downloads** switch appears; turn it off and the resource is **view-only**. Everyone else sees a purple **View only** badge, a **View** button instead of Download, and the preview shows the file in the page with no Download button and a note saying downloads are off. PDFs render in the page's own viewer (zoom only) and never fall back to the browser's PDF viewer (which has a save button); right-click / drag-to-save are blocked on the preview. Only PDFs and images can be view-only, because Word, PowerPoint, Excel and text files can't be shown in the browser - for those the switch is disabled with a note. Links are unaffected. The person who shared it and executives (who review and moderate) can still download. Switching it doesn't send a resource back for review, and downloads of view-only files aren't counted in Insights (there are none).

**What this is and isn't:** a courtesy and a strong default, not copy-protection. To show a file in the browser the site must hand the browser the file, so someone determined (screenshots, developer tools) can still capture it. For anything sensitive, combine it with a PIN (section 123) and share it only with people you trust. It works alongside PIN protection: a view-only, PIN-protected PDF must be unlocked first, then can only be viewed.

## 129. Custom emails to account requesters

Two things to do, then it's live:
1. **Run [`db/migrations/077-custom-account-emails.sql`](db/migrations/077-custom-account-emails.sql)** (lets the email log record custom emails with their subject and message, and adds your saved templates). Without it you can still send, but they won't be logged and templates can't be saved.
2. **Redeploy the `send-account-email` Edge Function** with its latest code: Supabase -> Edge Functions -> `send-account-email` -> open the editor, replace everything with the current contents of `supabase/functions/send-account-email/index.ts`, Deploy. (Until you do, the composer says the function needs updating.) The new version also sets Reply-To to acms@lincolnsu.com on every email it sends, so when someone replies it reaches the committee inbox instead of a no-reply address.

**Using it:** on the dashboard's Account Requests section, expand any request (pending, approved or rejected) and, under **Emails**, press **Write email...** next to *Custom email*. Pick a starting point (built in: *Sign up with your university email*, *Check your student number*, *Confirm your course and year*, a blank message - or your own saved templates), then edit the subject and message. In the text, `{first_name}`, `{name}` and `{email}` become that person's details (the "Insert" buttons add them); the **Preview** underneath shows exactly what they'll see, branded like the other LACMS emails. **Save as template...** keeps what you've written for next time (saving under an existing name updates it; select a saved template to delete it). Blank lines make paragraphs and plain http(s) links become clickable.

Every custom email is logged under that request's Emails (sent / failed, when, and the subject), the same as the approval and payment-reminder emails. Nothing you type reaches the email as markup (it's escaped), and the function only sends for the president.

## 130. Site Numbers: edit the website's headline numbers from the dashboard

No migration or deploy needed (it uses the `site_settings` table from migration 031, which already lets anyone read and only the president change). On the dashboard there's a new **Site Numbers** card (president only). It lists every headline number on the public pages - **Active members** (Home and About), **Professional mentors**, **Events per year**, **Founded**, and the three **Our Impact** figures (Students, Disciplines, Professionals) - each with where it shows and the wording the page uses by default. Type a new value (`63`, `100+`, anything up to 12 characters), press **Save changes**, and the website shows it straight away; **View the home page** opens it. Clear a box and save to put that number back to the wording written in the page; for Active members, which has no default, clearing it hides the figure. Active members also has a **Show on the website** switch, so you can hide it temporarily without losing the number.

How it works: the pages tag each number (`data-site-stat="stat_mentors"` etc.) and `js/members.js` swaps in the saved text, caching the last values in the visitor's browser so returning visitors don't see the old number flash first. The 30 September 2026 "reveal date" for the member count has gone (it's passed) - the switch replaces it. To add another editable number to a page later, add `data-site-stat="your_key"` to it and a row for that key in `js/site-stats-admin.js` and the key list in `js/members.js`.

## 131. Sankofa application phases: open and close applications from the dashboard

**Run [`db/migrations/078-sankofa-rounds.sql`](db/migrations/078-sankofa-rounds.sql) in Supabase** (needs 054, 060, 061). Until it's run, the site keeps its old fixed 11 October closing date.

The mentee application is now run in **phases** you control. Dashboard -> **Sankofa**: at the top, the **current phase** (Phase 1, Phase 2...) with its status (Open / Closed / Opens soon / Closed - deadline passed), a big **Open applications / Close applications** button, **Edit phase**, and **Start a new phase...**.
- **Open / close any time:** one click (with a confirmation). Reopening a phase whose closing date has passed asks for a new date (or leave it empty to keep it open until you close it).
- **Edit phase:** the name, an open/closed switch, an optional date it opens automatically, an optional date it closes automatically, and a message members see while it's closed (e.g. "Phase 2 opens in January").
- **Start a new phase:** creates Phase 2 (or whatever you call it), closes the previous one, and becomes the phase members apply to. Open it straight away or create it closed. People who applied in an earlier phase can apply again - but only once per phase.
- **All phases:** every phase with its status, dates and number of applications, and a filter that narrows the applications list to one phase (each mentee card is also labelled with its phase). Mentor applications from doctors aren't split by phase.

**What members see:** the Members Hub's Sankofa tile shows a status line ("Phase 2 - applications open until Sun 25 Jan", "you've applied", "Phase 1 applications are closed - ...", "Phase 2 opens Mon 12 Jan"). The application page shows the phase name and closing time, or a closed / opens-on note with your message instead of the form. Reminders (the pulsing card, the pop-up strip, the sign-in summary) only appear while a phase is open and they haven't applied to it.

**It's enforced in the database:** a phase is open only while its switch is on AND the date window includes now, judged by the server's clock; the application is refused otherwise (so a stale page or changed device clock can't get past it), each application is stamped with its phase by the database, and only the president can change a phase (people with Sankofa dashboard access but who aren't the president see the status read-only). Existing applications were filed under a "Phase 1" that closes at the old deadline, so nothing changes until you use the controls.


## 132. One Sankofa application per person

**Run [`db/migrations/079-sankofa-one-application.sql`](db/migrations/079-sankofa-one-application.sql)** (needs 078). A member was found with two mentee applications. Before phases, nothing in the database stopped a second one - the page checked first, but two browser tabs, two devices or a double-submit could each slip one through. Now:
- **One application per person, ever, by default** - in the same phase or a later one. Someone who has already applied sees "Application received" instead of the form.
- **Re-applying is a switch on each phase:** "Let people who've already applied apply again" (Edit phase / Start a new phase). It's off unless you turn it on, e.g. for a Phase 2 you want past applicants to re-enter. The current phase card says which rule applies ("one application per person" / "people who've applied before may apply again").
- **Race-proof:** the check and the save happen under a per-person lock in the database, so two submissions at the same instant can't both get in, and (once there are no duplicates) a unique index makes the database itself refuse a second application in the same phase.
- **The existing duplicate:** nothing is deleted automatically. The dashboard's Sankofa section now flags anyone with more than one mentee application: a red note at the top and a red "Duplicate" tag on the later application(s). Open the tagged card and press **Delete application**. (If the unique index couldn't be added because of a duplicate, the migration says so; delete the extra and run it once more.)

## 133. Events calendar, and editing events from the website

**Run [`db/migrations/080-events-calendar.sql`](db/migrations/080-events-calendar.sql) in Supabase** (needs 058 and 061). The calendar itself works straight away (it reads the date out of each event's existing text, e.g. "21 November 2026"), but real date columns - and editing from the website - need the migration.

**Calendar view.** The Events page has a **List | Calendar** switch (it remembers your choice; `events.html#calendar` opens the calendar directly). The calendar is a month grid, Monday first, with every event on its day (multi-day events run across their days, coloured by category: Social, Mentorship, Careers, Charity, Academic, flagship gold). A day with more than three events shows "+N more". Click a day to see just that day's events under the grid (click again, or "Show the whole month", for the month); click an event for its pop-up (date, time, venue, description, links, **Register** for signed-in members, **Add to calendar** via Google or an .ics file for Apple/Outlook). **Add all to my calendar** downloads every dated event as one .ics file. Events without a date yet sit under "Dates to be confirmed". Arrow keys move between days; PageUp/PageDown change month. On phones the grid shows dots, and tapping a day lists its events underneath. The list view is unchanged apart from past events being slightly faded and the list now being in date order.

**Putting events in (Executive Committee).** Anyone with the **Events** dashboard section in Hub Access (the president and Executive Committee by default - change it under Hub Access) sees extra controls on the Events page:
- **Add event** (top right), or the **+** that appears on a day when you hover it in the calendar (pre-fills that date).
- In an event's pop-up: **Edit**, **Hide from the website / Show on the website** (hidden events appear dashed and labelled only to you), and **Delete**.
- The form has real date and time pickers (end date for multi-day events, start and end time, venue), a short description, optional longer details, a category (pick one or add your own), a flagship toggle, and optional links. The wording shown in the list - "21 November 2026", "7pm - 10pm - The Barge", or "Time & venue TBC" - is built from the pickers automatically (a live "Shows as..." line previews it). Leave the date empty for "Date TBC" or type your own label like "Spring 2027".
- Saving updates the list and the calendar straight away. Nothing else (Table Editor) is needed any more, though it still works.

An event's `slug` (its permanent id, which registrations are keyed on) is created from the name and can never be changed afterwards. Who can change events is enforced in the database (migration 080 policies), not just hidden in the page.

## 134. Edit the About page's committee from the website

**Run [`db/migrations/081-committee-members.sql`](db/migrations/081-committee-members.sql) in Supabase** (needs 037). It creates the `committee_members` table, seeds it with the six people currently on the page - **Martin Oti and Jemimah Omotola are now Co-Vice Presidents, Martin listed first** - and creates a public `committee-photos` storage bucket. Until it's run the page shows the built-in cards (which already have the new roles and order).

When you're signed in as the president (only), the About page's "Meet the team" section shows an **Edit the team** button, **+ Add a member**, and a pencil on every card.
- **Edit a person:** name, role (suggestions like Co-Vice President, Treasurer... or type your own), course line, bio, and photo. **Choose a photo** (JPG, PNG or WebP; big pictures are shrunk in your browser before uploading), **Remove photo** (the card shows their initials), and a slider to choose which part of the portrait shows (so faces sit properly). Replacing a photo tidies away the old file.
- **Edit the team:** reorder with the arrows (first = shown first), **Hide** someone without deleting them (hidden people show dashed to you only), or **Remove** them.
- **Add a member:** the same form; they appear at the end, then move them where you want.

Everyone else - Executive Committee members included - just sees the finished cards. If you'd already run 081 before this change, run it again: it's safe to repeat and switches editing to president-only. Who can change anything is enforced in the database (the table's and the bucket's policies), not only in the page. Their account role in the Network and dashboard (`members.committee_role`) is separate - update it from Manage accounts if it should match.

## 135. Automatic confirmation emails: Sankofa applications and Member of the Semester nominations

Three things to do, then it's live:
1. **Deploy the new Edge Function `send-member-email`**: Supabase -> Edge Functions -> Deploy a new function, name it exactly `send-member-email`, paste in [`supabase/functions/send-member-email/index.ts`](supabase/functions/send-member-email/index.ts), Deploy. It uses the same `RESEND_API_KEY` / `RESEND_FROM_EMAIL` secrets as the account emails (and the same verified domain) - nothing new to add.
2. **Run [`db/migrations/082-member-email-log.sql`](db/migrations/082-member-email-log.sql)** (the log that guarantees nobody gets the same email twice).
3. That's all - the website already calls it.

**What gets sent, to whom:** straight after someone submits the Sankofa application form, they get "We've received your Sankofa application" (naming the phase they applied in, with what happens next: the committee reviews it, Circles are matched ahead of each term, and we'll email with an update). Straight after someone nominates for Member of the Semester, they get "Thanks for nominating <name> for Member of the Semester" (repeating what they wrote and when winners are shared, and that they can nominate again next month). Both are branded like the other LACMS emails, go to the person's own account email, and replies reach acms@lincolnsu.com.

**Safety:** the function only emails the signed-in person about their own application or nomination (made in the last hour); it never accepts an address from the browser. A record per application/nomination in `member_email_log` means the same one can't send twice; failures are recorded there (with Resend's reason) and can be retried. Sending never blocks the form: the application is saved first, and if the email can't go (function not deployed, Resend down) the person simply doesn't get the confirmation and nothing else is affected. To see who was emailed: Supabase -> Table Editor -> `member_email_log`.

## 136. Email Sankofa applicants from the dashboard

Run [`db/migrations/083-sankofa-application-emails.sql`](db/migrations/083-sankofa-application-emails.sql) (a log of what's been sent; sending itself needs nothing new - it uses your existing `send-account-email` function with its custom-email support from section 129, so make sure that's the version deployed).

On Dashboard -> **Sankofa**, every application (mentees and mentors) now has an **Emails** area when you open its card (president only):
- **Send confirmation / Resend confirmation** - one click (with a confirmation prompt) for people who applied before the automatic confirmation (section 135) existed, or to resend it. It sends the "We've received your Sankofa application" email, naming their phase, with what happens next. The line above the button says whether the automatic confirmation already went out, or when you last emailed them.
- **Write email...** - the same composer as the account requests, with templates for a mentee: *Application received*, *Still reviewing - update*, *You've been matched into a Circle*, *We need a bit more information*, *Not placed this phase*, and a blank message; and for a mentor (a doctor): *Thanks for offering to mentor*, *Next steps - arrange a chat*, blank. Edit the subject and message however you like; `{first_name}`, `{name}`, `{email}` and `{phase}` (the phase they applied in) are filled in per person, with a live preview. The "matched" and "more information" templates have a [bracketed] gap for you to fill in. Your saved templates (Save as template...) are shared with the account-request composer.
- Everything you send is listed under that application (sent / failed, when, and the subject), so you can see exactly what each person has had. Replies go to acms@lincolnsu.com.

**Automatic and manual together (update to sections 135 and 136):** every new Sankofa application sends its own confirmation the moment it's submitted (needs the `send-member-email` function deployed and migration 082 run - section 135). That automatic email now appears in each application's **Emails** feed, tagged *automatic*, alongside anything you send by hand; if the automatic one ever fails, the card says so with Resend's reason and "Send confirmation" is there to send it yourself. For people who applied before the automatic email existed, the card says "No confirmation sent yet" and **Send confirmation** sends it (and **Resend confirmation** appears once something has gone out).

## 137. The Sankofa Hub

The Hub is where accepted Sankofa students and professionals live day to day: their Circle, their mentor, their next meeting, messages, goals and rewards - and where the committee places and moves people, from the website, at any time.

**Run these four in Supabase (SQL Editor), in order. Each is safe to run twice:**
1. [`db/migrations/084-sankofa-hub-core.sql`](db/migrations/084-sankofa-hub-core.sql) - the tables, the security rules, and the chat change below. It needs migrations 003, 014, 028, 029, 060, 061 and 070 to have been run already - if one is missing it stops straight away and names it. It doesn't need 064 or 072 (it includes the two messaging helpers from them). If you run 072 *after* 084, run 084 once more.
2. [`db/migrations/085-sankofa-hub-admin.sql`](db/migrations/085-sankofa-hub-admin.sql) - the committee's tools.
3. [`db/migrations/086-sankofa-hub-member.sql`](db/migrations/086-sankofa-hub-member.sql) - what participants use.
4. [`db/migrations/087-sankofa-hub-progress.sql`](db/migrations/087-sankofa-hub-progress.sql) - levels, streaks, badges, leaderboards.

**The Hub starts president-only.** Migration 084 adds a Hub Access rule called **Sankofa Hub** that is closed to everyone but you: nobody else sees the Hub card, the page, or the Circle manager, and anyone who opens the page by link just sees "The Sankofa Hub isn't open yet". (If you already ran 084-087 earlier, run all four again - it's safe - to switch this on.)

**Choosing who can use it:** Dashboard -> **Hub Access** -> **Sankofa Hub**. Open it to a group (by member type, course, committee title, or professionals) or just name individual people; the screen shows exactly who currently has it. Switching someone off locks them out immediately and their progress is kept. Using the Hub takes two things: *access* (this rule) **and** being added to the Hub by the committee (Dashboard -> Sankofa Hub -> Add people). The Circle manager additionally needs the existing **Dashboard: Sankofa** access, so the Executive Committee only gets it if you open the Sankofa Hub rule to them.

**Previewing it yourself:** in the Circle manager, **Add people -> Add me as a mentee / as a mentor** puts you in the Hub so you can open it as a member sees it. Remove yourself from your card's menu afterwards.

Nothing else needs deploying; the pages are in the repo (`member-sankofa-hub.html`, `js/sankofa-hub.js`, `js/sankofa-admin.js`, `js/sankofa-common.js`).

### Getting started (committee)
1. **Dashboard -> Sankofa Hub** (needs the *Sankofa* dashboard access in Hub Access - the president and Executive Committee have it by default).
2. **New Circle** a few times - name, colour, motto, how many places, optional group-chat link (e.g. a WhatsApp invite).
3. **Add people.** *Student applicants* lists everyone who applied as a mentee and isn't in yet; *Professionals* lists professionals who have an account; *Find anyone* searches by name. Adding someone carries their application answers across (specialty, interests, communication style, how often they want to meet, what they're looking for / what a mentor offers, how many mentees a mentor can take) and marks a pending application as accepted. Mentors who applied on the public form **but have no account** are listed separately - create their account first (Dashboard -> Create account); they then appear under *Professionals*.
4. **Suggest matches** proposes which Circle each unplaced person goes in and which mentor each mentee pairs with, with the reasons ("Both interested in Cardiology", "Shared interests: football", "Same meeting rhythm"). Untick anything you'd do differently, then **Apply selected**.
5. **Move anyone, any time:** drag their card onto another lane (or the **Unplaced** lane), or use the **...** menu on the card (works on a phone). A toast offers **Undo**; everything is recorded under **Activity**. People see the change immediately.

Also in the manager: set a **Circle lead**, **pair / change a mentor**, **edit the matching profile** (fix a specialty, interests, mentor capacity or the stage label shown to the Circle), **pause** someone (locks them out without losing anything) or **remove** them (their goals, XP and badges are kept if you add them back), **schedule a meeting** for one Circle or an **event for everyone**, post an **announcement**, archive or delete a Circle. The stats strip flags unplaced people, mentees without a mentor, anyone who has asked for a check-in, and Circles that are over their places or have no mentor.

### What people see (member-sankofa-hub.html, via the new Sankofa Hub card on the Members Hub)
- **Home:** the next meeting (countdown, RSVP, check-in when it opens, join link, add to calendar), this week's quests, their mentor or mentees, level and streak, the latest from the board, their Circle.
- **My Circle:** who's in it (mentors first), headline, level, streak, a **Message** button for each person. Mentors also see how each mentee is doing and a **Progress** view (shared goals and weekly check-ins).
- **Meetings:** upcoming and past; RSVP going / maybe / can't make it; **I'm here - check in** from 30 minutes before the start until 2 hours after the end; add to calendar; rate a finished meeting. Mentors schedule their Circle's meetings and see who's coming and who hasn't replied, and can mark attendance; a mentor and mentee can book a **one-to-one**.
- **Board:** posts, mentor/committee **announcements** (and pins), **kudos** to a Circle-mate, and 👏 ❤️ 🔥 💡 reactions - live.
- **Growth:** a weekly **check-in** (mood, a win, a challenge, "I'd like someone to check in with me") and personal **goals** (private or shared with the Circle's mentors).
- **Rewards:** XP, level, weekly streak, **18 badges**, the **Circle Cup** (Circles ranked by *average* XP per member over 30 days, so small Circles can win) and the Circle's own board (each person can opt out of it).
- **People:** everyone in the Hub, searchable, with a message button - a way for mentees to find a mentor who shares their interests.

XP: finish profile +20, attend a meeting +20, weekly check-in +15, finish a goal +15 (3 a week), say hello to someone +10 each (checked against the real chat), schedule a meeting +10, receive kudos +5, meeting feedback +5, reply to a meeting +3, post +3 (3 a day). Level *n* needs 30 x (n-1)^2 XP. Everything is awarded by the database; it can't be edited from the browser, and repeats and caps stop farming.

### Messaging
Sankofa participants can use the existing chat **without** Network access, but only with other participants and the Executive Committee (migration 084 widens `chat_user_eligible` and `chat_pair_allowed`; it doesn't open the wider Network to them). Everything from sections on chat (reports, blocking, suspensions) applies unchanged. Participants chat through the chat window (bottom-right of every page); the full *Messages page* is part of the Network page, which still follows the Network Hub Access rule.

### Sixth-form students
The earlier rule stands: to everyone except the Executive Committee a sixth-form member appears as **"Sixth-form member"** (no name or details) everywhere in the Hub, and can only message / be messaged by the committee. They still get their own Hub, their Circle, meetings and rewards. The committee sees real names. If you ever want sixth-formers to message their own mentors, that's the one function to change: `chat_pair_allowed` (migration 072 / 084).

### Privacy
Goals marked private are only the person's. Shared goals and every weekly check-in can be seen by the mentors in that person's Circle, their paired mentor and the committee - so nobody quietly struggles. Meeting feedback is seen by the committee only. Nobody can read another Circle's board, meetings or members.

### Reminders
Participants get **"Your Circle meets in N days"**, **"Do your weekly check-in"** and **"Finish your Sankofa Hub profile"** in the sign-in *What's new* pop-up, and a status line on the Hub card.

### Not done yet (ideas for later)
Email notifications when someone is placed in a Circle or a meeting is scheduled (for now they see it on their Hub card and in the sign-in pop-up, and you can message them from the Circle manager), a resources shelf per Circle, and a term-end summary for the committee.

## 138. Your journey: a calm layer of progress across the whole Members Hub

**Run [`db/migrations/088-member-journey.sql`](db/migrations/088-member-journey.sql) in Supabase** (needs 003, 013, 014, 042, 060, 061; safe to run twice). Nothing else to deploy. Until it's run, none of this appears and nothing breaks.

**The idea:** members earn XP for things they genuinely do, and see a level, a gentle weekly streak, badges, a few next steps and shared community goals. There are **no individual leaderboards**, no countdown timers, no pop-up windows. It's deliberately quiet, and anyone can switch it off.

**Where members see it**
- **Members Hub:** a compact "Your journey" card under the greeting (level, progress, streak, three next steps with their XP, recent badges) and a small level chip. The hub's link cards (Perks, Resources, Network, Events, Nominations) get a small "+XP" tag while there's something left to try there.
- **Perks, Events, Resources, Nominations, Network:** one calm line of progress under the page title - e.g. *"You've tried 2 of 6 discounts - reveal 1 more for the Deal hunter badge"*.
- **A small toast** (bottom-left) a moment after they do something: "+10 XP - Registered for an event". A new badge or level gets a slightly warmer toast with a little confetti. Nothing blocks the page.
- **Your journey page (member-journey.html):** level and rank ladder, next steps, the badge collection (earned and still-to-earn, with hints), recent activity, "What we're doing together" (shared goals for resources shared, event places booked and discounts used - nobody ranked), how XP works, and the **Show my progress** switch.

**What earns XP** (all worked out in the database from what members already do, so it can't be faked, and people are **credited for what they did before this existed**, with the real dates): join +10 and +5 for each month as a member (first year); visiting the hub +2 a day; adding a bio +15 and LinkedIn +10; registering for an event +10; revealing a discount +3 and using one +5; sharing a resource that gets approved +25; liking +1, commenting +2 and using a resource +1; nominating for Member of the Semester +15; liking or commenting on news +1 / +2; applying for Sankofa +20; sending a first message in the Network +10. Each thing counts once (doing and undoing it can't earn twice) and small things stop counting after a while (e.g. 15 likes). Ranks: Newcomer, Regular, Contributor, Advocate, Champion, Ambassador, Pillar, Legend (a level needs 25 x (level - 1)^2 XP). 20 badges, from *Welcome aboard* to *All-rounder*, *Consistent* (4-week streak) and *Legend*. A *streak* is weeks in a row with at least one real action; the current week doesn't break it until it's over.

**Control**
- **Each member:** the *Show my progress* switch on their journey page hides everything (the hub shows a single line, "Your journey progress is hidden - Show it"). XP keeps being counted quietly, so nothing is lost.
- **You (president):** Dashboard -> **Hub Access** -> **Member journey**. It's on for all members and off for professionals by default; narrow it or switch it off for everyone from there.
- Everyone's XP is private to them (only they can read it). The community goals are shared totals with no names.

**Not included on purpose:** leaderboards between members, daily-login pressure, or anything that expires. If you ever want a "committee view" of how engaged people are, say so and I'll add it to the dashboard.


## 139. A shorter Members Hub (and a slimmer journey bar)

No database change - this is all in the pages. Run nothing; refresh.

**What changed (on a phone the hub is about two-thirds shorter - roughly 7,800 px down to about 2,500 px):**
- **Slim header:** the greeting, your level chip and the tour link on one tidy line (the long intro and decorative bar are gone).
- **One-row journey bar** instead of the tall card: your level, a progress line, and the single best *Next* step. The chevron opens the rest (more next steps and your latest badges); the full picture is on the journey page. The one-off "you start with N XP" welcome is now a single line.
- **Compact tiles:** Perks, Resources, Network, Events, Member of the Semester, Sankofa and the dashboard are now neat tiles (two across on a phone, three on a computer) instead of tall cards. Same links, same lock/unlock rules, same "+XP" and "to review" badges - just shorter titles and a one-line description (hidden on a phone).
- **Tiles come first.** Order is now: header, journey bar, tiles, news, then your membership card. On a computer the membership card sits beside the tiles and news instead of below everything.
- **News shows the latest few** (2 on a phone, 3 on a computer) with a **Show all** button; tap a post to read all of it.
- **Account & profile folds away** (your details, network profile, change password, log out) - open on a computer, closed on a phone, and it opens by itself when you follow "Add a short bio".
- **Phone footer** uses two columns of links instead of one long list - this shortens every page on a phone, not just the hub.
- One-line progress strips on Perks / Events / Resources / Nominations / Network are tighter on a phone (tap anywhere on them to open your journey).


## 140. The compact look across the member pages, and the card moves

No database change - refresh to see it.

**Members Hub layout (update to section 139):** the gold membership card now sits **on the left on a computer** (tiles and news to its right), and **directly under the level bar on a phone**, before the tiles. On a phone the order is: header, level bar, membership card, tiles, news, then the folded *Account & profile*.

**The same short-scroll treatment on every member page** (phone page heights, before -> after): Perks 4,050 -> 2,300 px, Resources 2,600 -> 2,100 px, Sankofa application 1,680 -> 1,400 px, Network 1,700 -> 1,450 px (before any people load), Your journey 6,140 -> 3,340 px.
- **Slim page titles:** a title and a two-line summary instead of the large heading, long intro and decorative bar.
- **Perks:** the membership card folds on a phone (tap "Your membership card" to show it when you use a discount) and sits on the left on a computer; each discount is a slim one-line row (tap to open the code and details); the "coming soon" opportunities block is one short note.
- **Resources:** the filters sit two across on a phone.
- **Your journey:** earned badges show first in a compact two-across grid ("To earn" and "All" are one tap away); Recent activity, Community goals and How XP works fold away; the rank ladder is a sideways-scrolling strip on a phone.


## 141. African and Caribbean names for the game, a shared Members Hub nav, and a rebuilt Network page

**Re-run `084-sankofa-hub-core.sql` and `088-member-journey.sql` in Supabase** (safe to repeat) to update the badge names.

- **Ranks (member journey):** Akwaaba, Nkyinkyim, Mate Masie, Harambee, Tallawah, Ubuntu, Griot, Mzee - each with a short meaning shown on the journey page. **Sankofa Hub ranks** are Adinkra symbols: Akoma, Aya, Duafe, Boa Me, Nyansapo, Dwennimmen, Adinkrahene, Sankofa.
- **Badges** renamed across both systems (e.g. Kente Weaver, Susu Saver, Fete-goer, Anansi's Gift, Timbuktu Keeper, Palaver Tree, Drumbeat, Piti Piti, Riddim, Irie).
- **Shared nav:** every member page has the same row (Hub, Perks, Resources, Network, Events, Sankofa, Journey) beside the Back button; it only shows what you have access to and marks where you are. Pages also fade smoothly between each other in supported browsers.
- **Network page:** compact people rows, course chips, folding courses (your own opens first), first 8 people per course with Show all, and a Say hello panel (+XP for a first message).


## 142. Capital-city ranks, country badges, a calmer hub, and a tidier Network, Events and Resources

**Run in Supabase (all safe to repeat):** `084-sankofa-hub-core.sql` and `088-member-journey.sql` (new badge names), and the new `089-mmg-date-tbc.sql` (puts the Midlands Medics Gala on "Date TBC" on the Events page and takes it off the calendar until a date is set - the committee can set the real date again from the Events page).

- **Member ranks are now capital cities:** Accra, Kingston, Abuja, Bridgetown, Nairobi, Port of Spain, Dakar, Addis Ababa - each with a line on why it's special on the journey page.
- **Badges** now represent many countries (mostly African, plus the Caribbean): Ghana, Nigeria, South Africa, Kenya, Senegal, Mali, Botswana, Zimbabwe, Guinea, Morocco, Ethiopia, Jamaica, Trinidad and Tobago, Barbados, the Bahamas and Haiti. Each badge's description names its country. The Sankofa Hub's own badges follow the same idea.
- **Members Hub:** no top navigation row on the hub itself (the other member pages keep it); the "just joined" note sits right under the greeting; the greeting is larger; a little more space between sections; the Midlands Medics Gala updates are hidden for now (one CSS line, `#member-hub-mmg-section`, brings them back).
- **Midlands Medics Gala:** says "Date TBC" everywhere instead of 21 November, and the ticket countdown is replaced by "Date to be confirmed".
- **Network:** boxed cards again, several per row (two across on a phone), the "just joined" bar is one slim line on a phone, course headings are tidier, and everything else from section 141 stays.
- **Events (phone):** each event is a compact date-and-details card instead of a tall stack.
- **Resources:** slimmer cards (thumbnail beside the title and details, like / comment and buttons across the bottom), and a small "+25 XP" on *Share a resource* until you've shared one.
- Checked every public and member page at phone width for sideways overflow - none.


## 143. A colourful Network and Sankofa Hub, a full-width "just joined" bar, and a compact dashboard on phones

No database changes this round.

- **Network "just joined" bar:** moved out of the side column to a full-width bar directly under the progress strip, on desktop and phone. The whole sentence now wraps instead of being cut off, with course · year and the time underneath; on a phone the previous / next controls sit on their own slim row.
- **Network colour:** the course chips at the top are tinted in each course's own colour from the first paint (All = gold, Professionals = green); course headers fade in from their colour and the year labels match.
- **Sankofa Hub colour:** a warm gold-green-red header banner, and every tab has its own hue (gold Home, green Circle, blue Meetings, purple Board, teal Growth, orange Rewards, red People) carried into its cards, titles and progress bars.
- **Members Hub (phone):** more space between the greeting and the "just joined" note.
- **Platform dashboard (phone):** slim title (the long line is hidden), two-across section tiles with the descriptions hidden, smaller stat tiles, tighter section headings, and scrolling filter tabs, so far less scrolling.
- Rechecked every page at phone width for sideways overflow and cut-off text - nothing found outside the intentional hero image.


## 144. Badge stories, and the next city on the hub bar

No database changes this round.

- **Members Hub:** the small level pill under the greeting is gone (the bigger journey bar already shows it). The bar now also says how far you are from the next city, e.g. "120 XP · 40 to Kingston".
- **Badges:** tap any badge - on the Journey page, in the hub bar, or in the Sankofa Hub - to open a pop-up with its full text, how to earn it, and a short note on the culture or history behind its name (Akwaaba, Adire, Junkanoo, Ubuntu, Timbuktu, Sawubona, Piti Piti, Lalibela and so on). The text lives in `js/badge-lore.js`. The Journey page badge cards no longer cut off their text on a phone.


## 145. Sankofa Circles manager, rebuilt (dashboard, "Sankofa Hub" section)

No database changes. The long lanes of names are gone.

- **Unplaced pool (left on desktop, on top on a phone):** a slim, scrollable list - avatar, name, "Mentor / Mentee · stage" and a **Place** button - with search and All / Mentees / Mentors. Tick people (or tap a row) and use **Add N here** on any Circle, or **Place in a Circle…**, to move several at once. Mentors have a gold ring.
- **Circles are drawn as rings of seats:** one seat per place, filled by member avatars (mentors first, gold ring; ★ for the Circle lead), empty seats dashed. You see how full each Circle is at a glance, with first names underneath and a warning when there is no mentor or mentees are unpaired. Drag a person (or several ticked people) onto a Circle to place them; drag a seat to another Circle to move them; click a seat for their details. An **Undo** button appears after every move.
- **Open & pair:** each Circle opens into mentor boxes with their mentees - drag a mentee onto a mentor, or choose from the menu - plus a **Needs a mentor** list and **Suggest pairings** for just that Circle.
- Page height: 28 people in 6 Circles is about 1,350px on a phone (was several thousand).
- The existing **Suggest matches** plan, Add people, announcements and activity log are unchanged. The panel is now headed "Sankofa Circles".


## 146. "View site as…" and choosing who manages the Sankofa Circles

**Run in Supabase (both safe to repeat):** `090-sankofa-managers.sql` and `091-view-as.sql`.

### View the website as someone else (president only)
**Set-up for the exact view (once):** run `092-view-as-exact.sql` (and `091-view-as.sql` for the generic account types) in Supabase, then deploy the Edge Function: Supabase Dashboard -> Edge Functions -> Deploy a new function -> name it exactly **view-as** -> paste the whole of `supabase/functions/view-as/index.ts` -> Deploy. No new secrets are needed.

- Dashboard -> **View site as...** (or the small purple **View as** button at the bottom-left of any page while signed in as the president).
- **A real person (exact):** search or filter (students, committee, mentors, professionals, MMG guests) and click someone. You then see the site exactly as they do - their own lists, locks, counts, notifications, tours-seen state, Sankofa Hub and everything else, because the pages are answered with their access, not yours. If someone genuinely hasn't confirmed their login yet, the function says so when you click them.
- **An account type (approximate):** presets and a builder (Medicine Y1, Pharmacy Y2, Midwifery Y1, Nursing Y2, sixth former, Executive/Supporting Committee, mentors, alumni doctor, pharmacist, MMG guest, logged out). These are generic, so they use your data with that kind of account's profile and access rules; use a real person when you need it exactly.
- A purple bar at the bottom says who you're viewing as, with **Switch** and **Exit**. You stay signed in as yourself, and "Log out" while previewing just ends the preview.
- **Levels, badges and game features:** a real person's journey (level and city name, XP, streak, badges, next steps, progress lines) shows as it would on their next visit, and so do their Sankofa Hub levels and badges. **Run `094-journey-preview.sql`** for this: it works the numbers out read-only and throws away everything it computed, so nothing about them is recorded (no visit, no new badge, no first-run intro). The pop-ups and intros that belong to them don't appear. If you ever re-run 088, run 094 again afterwards.
- **What can't happen in a preview:** every save, like, registration, message, upload and email is refused; changing a password, sending a reset or signing in as someone is refused; the quiet background writes (presence, analytics, "seen" markers, journey progress) are skipped, so looking at someone's view doesn't make them look online or change their data. **Private chat is never shown** (no conversations, messages or live channels), and the person's "last signed in" time is put back afterwards.
- **How the exact view works:** the `view-as` function checks you are the president and hands back a token for that person that works for about an hour (no refresh token); the page asks again before it runs out. Each use is recorded in `view_as_log` (readable by the president only). Code: `js/view-as.js`, `supabase/functions/view-as/index.ts`.
- A preview only lasts for the browser tab and ends after six hours.

### Who can see the Sankofa Hub, and who can manage it
- **See:** the Executive Committee (and you). Everyone else doesn't see the Hub at all. This is the `sankofa_hub` rule in Dashboard > Hub Access, which migration 090 sets to Executive Committee only. People added to the Hub earlier who aren't on the Executive Committee (students, mentors) will no longer see the member-side Hub until you open the rule up again.
- **Manage** (place people in Circles, pair mentors, meetings, announcements, the whole programme): only you, Martin Oti and anyone you choose. This is its own list, no longer tied to the Hub Access rules, so being on the Executive Committee doesn't give it on its own.
- **Choose managers:** Dashboard > Sankofa Hub > **Who can manage**. Switch committee members on or off, or search for anyone with an account (sixth formers can't be added). Only you can change the list. Migration 090 adds Martin to it automatically (by name; if he has no account yet, add him here afterwards) and tidies up anything an earlier version of 090 did.
- **If a manager can't open the Circle manager:** run the latest `090-sankofa-managers.sql` (an older copy of 090 gave access a different way). Until you do, the dashboard falls back to the older rule so they aren't locked out, and the "Who can manage" dialog tells you the database is on the older version.
- Managers see just the Sankofa Hub card on the dashboard (plus whatever dashboard sections the Hub Access rules already give them).


## 147. The Network before launch: professionals blurred until you switch it on

**Run in Supabase (safe to repeat):** `093-network-prelaunch.sql`. If you ever re-run `084`, run 093 again afterwards.

- **What members see until launch:** the real members (sixth formers stay hidden exactly as before), and the healthcare professionals as **blurred, locked cards** ("Revealed at launch") grouped by category - one per professional you've actually added - plus extra locked cards marked **"Joining soon"** for professionals who are on their way. You choose how many "Joining soon" cards (0 to 30, default 10) in the box on the launch card, and they disappear when you launch. The headline "people in the network" and the Professionals count only ever count real people, and the "Joining soon" cards say what they are. No name, job, organisation, photo, LinkedIn or bio is sent to their browser at all, so there is nothing behind any blur.
- **Who still sees everything:** you and the Executive Committee. A professional always sees their own card.
- **Enforced in the database**, not just on the page: the professionals table, the "X just joined" entries about professionals, and the message directory / new chats with professionals all stay closed to others until launch (Sankofa mentors and mentees can still message each other).
- **The switch:** Dashboard > Hub Access, at the top: **Launch the Network** (and **Back to pre-launch** if you want to undo it). Only you can press it.
- **Opening the Network to everyone** is still the Network rule in the same Hub Access page (set it to allow members); that isn't changed automatically. Until you press launch, opening it only ever shows the blurred version.


## 148. MMG portal closed, and healthcare professionals can request an account

**Run in Supabase (safe to repeat):** `095-mmg-portal-closed.sql` and `096-professional-requests.sql`.

### MMG portal switched off for now
- Nobody can create an MMG account (the sign-up is gone, and the database refuses it too), and the "MMG portal login" is removed from the login page and the Gala page. `mmg-login.html` stays (so old links work) but just says the portal is closed. Existing guests, the dashboard MMG section, and Lincoln members marked as MMG attendees aren't touched; you can still add a guest yourself from the dashboard.
- To reopen later: set the site setting `mmg_portal_open` to `true` (Table Editor -> site_settings) and put the login cards back on `login.html` and `mmg.html`.

### Professional account requests
- New public page `request-professional-account.html` (linked from the login page and from the student request page). It asks for: name, email and a password; role (senior doctor, doctor/alumni, pharmacist, other); job title; workplace; specialty; their connection to Lincoln (and graduation year); how they'd like to help (mentoring, talks, careers advice, work experience, sponsorship); LinkedIn; a short bio for their Network card; anything else; and consent for their name, job and organisation to appear in the Network once approved.
- **Invited doctors (e.g. Sankofa mentors):** the page says so up front, and they choose "I've been invited to join a LACMS programme" under "Your link to LACMS". Those requests show an **Invited** tag on the dashboard, and their approval email mentions that the programme team will be in touch.
- They choose their own password when they ask (as students do), so approving needs no password email. Until you approve, they can sign in but see nothing.
- **To approve:** Dashboard -> Account requests -> the **Healthcare professionals** tab. Open a request, then **Approve & add to the Network** (adds their professional profile to their login and emails them) or **Reject**. Approved and rejected requests can be removed. Pending requests also count on the dashboard tile.
- Their approval email uses the existing `send-account-email` function's custom message, so no redeploy is needed.


## 149. Email from the website: track professional emails, and write to the people you choose

**Run in Supabase (safe to repeat):** `097-email-logs.sql`. No Edge Function change - it uses the existing `send-account-email` function.

### Professional account requests: emails and a record of them
- Each request card (Dashboard -> Account requests -> Healthcare professionals) now has an **Emails** section like the student one: **Request received** (a one-click confirmation, Send / Resend), **Approval email** (Send / Resend once approved), and **Custom email** (Write email... with templates). It shows what's been sent, when, and why anything failed.
- Approving still emails them automatically, now recorded too. If any approved professionals have no approval email on record, a bar above the list offers **Send approval email to all**.

### Dashboard -> Email: write to exactly the people you choose
- **Who:** pick a group - students who applied to Sankofa, mentors who applied, mentees or mentors in the Hub, the Executive or Supporting Committee, approved professionals, people with account requests waiting, or every member (asks twice) - and narrow it. For Sankofa applicants you can choose the **phase**, **application status**, **Medicine only / not Medicine**, and **placed in a Circle or not yet**; for people in the Hub, a particular **Circle**. Add anyone by name or email, and untick anyone you don't want in the list. Each person shows when they were last emailed from here, so you don't double up.
- **What:** start from a template (Sankofa launch with a meeting link, welcome to your Circle, an update, or your own saved templates), or write from scratch. Fill in {first_name}, {name}, {phase} and {circle} and each person gets their own version. "Dr" names are greeted as "Hi Dr Okoye". You see a live preview, and **Send me a test** sends one to yourself. A half-written email is kept in this browser.
- **Send:** one email per person (nobody sees anyone else), up to 200 at a time, with a progress bar and a stop button. If text in [square brackets] is left in the message, it checks before sending.
- **Sent:** every batch is recorded - who it went to, the message, and sent or failed for each person. **Retry the ones that failed**, or **use this message again**.
- Shortcut: on the Sankofa applications page, **Email applicants** opens this with the Sankofa applicants group already chosen.
- Only you can use this section.


## 150. Emails now say "email us at acms@lincolnsu.com", never "reply"

The emails come from a no-reply address, so none of them ask people to reply any more. Every email template (account requests, professional requests, Sankofa, the Email section's templates, and the confirmation emails) now says to email acms@lincolnsu.com, and the footer of every email says the message was sent from an address we don't read and points to acms@lincolnsu.com. (Replies still reach acms@lincolnsu.com through the Reply-To header if someone does hit reply.)

**To make the footers go live:** redeploy the two Edge Functions from the Supabase dashboard (Edge Functions -> the function -> paste its latest code from `supabase/functions/` -> Deploy): `send-account-email` and `send-member-email`. And paste the five files in `email-templates/` over the matching templates under Authentication -> Email Templates (invite, confirm signup, magic link, change email, reset password). The wording inside the website's own templates is already live.


## 151. Give anyone access to any dashboard tile

**Run in Supabase (safe to repeat):** `098-dashboard-tile-access.sql`. **Redeploy the `send-account-email` Edge Function** with its latest code (Supabase -> Edge Functions -> `send-account-email` -> paste `supabase/functions/send-account-email/index.ts` -> Deploy) so people you give Email can send.

- **Every tile can now be shared**, except Hub Access itself and "View site as" (whoever could edit access could give themselves anything). The new ones are: **User Activity, Website Activity, Account Requests, Pending Members, Chat Reports, Site Numbers, Create Account, Manage Accounts and Email**, alongside the existing MMG, Sankofa, Nominations, Events and Gallery (and the Sankofa Hub Circle manager, which stays under Dashboard -> Sankofa Hub -> Who can manage).
- **How to give one out:** Dashboard -> Hub Access. The person-by-person grid has a column for each tile (under "Platform Activity Dashboard"): click a person's cell and force it on. You can also open a tile's rule to give it to a whole role or title. Everything is **closed to everyone but you by default**, so nothing changes until you choose.
- **What each person sees:** only the tiles you've given them, on the landing grid, and nothing else is reachable by link. People you give Email can only email and see the Email record; they can't open anything else.
- **It's enforced in the database**, not just hidden on the page: each tile's data and actions now check "the president, or someone with this tile". Giving Create Account or Manage Accounts lets that person add, edit or remove anyone, so those two are marked sensitive. Account Requests lets someone approve requests (which creates the account). Site Numbers lets someone change the homepage's headline numbers only.
- **Email access** also covers the audience lists (members, professionals, Sankofa applicants and requests) so they can pick recipients. Anyone with the Email, Account Requests or Sankofa tile can send through the email function.
- If you ever re-run an old migration that redefines one of these functions (063 Pending Members, 070 Chat, 035 Manage Accounts, ...), run 098 again afterwards.


## 152. Member of the Semester: make nominating easy, visible and rewarding

**Run in Supabase (safe to repeat):** `099-motm-boost.sql`. No Edge Function change. If the site goes live before you run it, nominating keeps working the old way and the extras simply stay hidden.

- **One tap, not a blank page.** A **Nominate for Member of the Semester** button now sits on every Network card (the person's profile pop-up) and on a shared resource ("Helpful? Nominate <name>"). It opens a short dialog: pick up to three reasons (Made me feel welcome, Always shows up, Helped me with my studies...), optionally add a few words, done. The Member of the Semester page uses the same reasons.
- **Two choices, both off unless they tick them:** "Let <name> know it was me" and "Share my words on the Kind words wall (never with my name)".
- **Nominees hear about it.** On the Members Hub they see a card: "Someone thinks you've been making a difference", with the reasons straight away. Their nominator's written words appear only after you approve them, and the nominator's name only if the nominator chose to share it. Nobody else can read these. (Sixth formers are never named to a nominee and never appear on the wall.)
- **Community goal.** Dashboard -> Nominations has a **Monthly nominations goal** card: switch it on, set a target (say 20) and what it unlocks ("a free pizza night"). Members see a meter on the Hub, the Member of the Semester page and inside the nominate dialog. It only ever shows the count, never who nominated whom. It counts nominations in the current calendar month, so change the reward when you like.
- **Kind words wall.** On the Hub (below the tiles) members see approved words about each other, first names only, no nominator. Dashboard -> Nominations: each nomination shows what was ticked and what the nominator agreed to; **Approve to share** or **Hide the words** per nomination, or **Approve all** at the top (read them first). Nothing is shown anywhere until you approve it.
- **Rewards for nominating.** Nominating is 15 XP as before. When someone you nominated becomes Member of the Semester you earn **+20 XP** and the **Ohemaa's Choice** badge (from the Asante Queen Mother, who names the next king, Ghana); nominating in three different months earns the **Oriki Singer** badge (Yoruba praise poems, Nigeria). The match is by name: a nomination counts when its nominee's name equals the winner's name in the winners table (written the same way) and was made in the ~2 months before the winner was added.
- **Nominating yourself isn't allowed**, by account or by typing your own name. Typing someone's exact name links it to their account when only one person has that name; otherwise the committee still sees it but the person can't be notified (the dashboard says "Name not matched to an account").
- **Nudges from Dashboard -> Email.** Two new groups: **Members who haven't nominated this month** and **Members who nominated this month** (to say thank you), and three templates: "who stood out?", "nominations close soon" and "thank you for nominating". Anyone with the Nominations or Email tile can use the groups.
- If you ever re-run 094 (Journey preview), run 099 again afterwards so the rewards stay in the journey.


## 153. Edit someone's account from the Network page

No SQL and no Edge Function change. On the Network page, click a person (member or professional) to open their profile, then click **Edit account details** (or click their name). It opens the same form as Dashboard -> Manage accounts: name, course, year, status, member type, committee role and the Sankofa/MMG flags for members; title, organisation, category, bio, LinkedIn and visibility for professionals. **Remove this account from LACMS** is in the same form. The Network refreshes after saving. This is for the president only on the Network page; the database still applies the usual Manage Accounts rules. The shared form now lives in `js/account-edit.js` (the dashboard uses it too).


## 154. Network: committee cards use their course's colour

No SQL. Committee cards on the Network page (and the "just joined" ticker) keep their course's colour instead of always being gold: the card is filled with a deeper shade of that course's colour, with a matching glow and solid badge (Medicine stays gold, as before). **Executive Committee** cards get the full treatment; **Supporting Committee** cards are the same colour but quieter: a lighter fill, no glow, and an outlined badge instead of a solid one.

Update: Executive Committee cards are now a much deeper, richer fill with a thicker left edge and a solid avatar, so they stand out clearly from the lighter Supporting Committee cards.


## 155. Event feedback on the website (replaces the Google Forms)

**Run in Supabase (safe to repeat):** `100-event-feedback.sql`. No Edge Function change.

**For people**
- **Events page:** a "Been to an event? Tell us how it went" box (members sign in; guests need nothing), and a **Give feedback** button on every event that has started (for about four months after it).
- **The form (`feedback.html`):** pick the event, say whether you're a member (sign in, and you come straight back with your answers kept) or a guest (just an email, no account), then a one-minute form: a rating, tap-to-pick "what went well" and "what could be better" reasons (the suggestions change with the kind of event: Social, Mentorship, Careers, Charity, Flagship), would you come again, and an optional comment with sentence starters ("I loved...", "It would be even better if..."). A little-more section asks how they heard and for event ideas. Members can send anonymously (the committee then sees no name, email, course or year); anyone can say whether we may quote them (never with a name); guests can opt in to updates.
- **After sending:** members see a thank-you (and earn **10 XP** per event, plus the **Palaver Tree** badge for three). Guests see what members get and the three steps to join: Students' Union (£7.50) -> request your account -> log in. Guests who say they're healthcare professionals are pointed to the Network instead; students elsewhere are told they're always welcome at events.
- **Members Hub:** after an event they registered for, a "How was <event>?" card appears until they respond (or tap Not now).
- One response per person per event (members by account, guests by email). A hidden field catches bots, and guest sends are capped per hour. Sign-in pages now send people back where they came from (`?next=`), only to pages on this site.

**For the committee: Dashboard -> Feedback**
- Pick an event (or all): replies and the share of registered people who replied, average rating and how it splits, who'd come again, what went well and what to improve, how people heard, event ideas, and every comment (filter: with comments, low ratings, OK to quote, members, guests). Delete a response, or **Download CSV**.
- **Copy feedback link** and **QR code** for each event: put it on the last slide or a poster. (The QR code is drawn in your browser by js/qr.js: no outside service. Download it as a PNG for slides or an SVG for posters.)
- **Ask people who registered** and **Email guests** open the Email section with that group chosen (new group **Event feedback**: people registered for an event, and guests who left feedback, by default only those who asked for updates), with new templates: "how was it?" and "come and join us".
- Who sees it: Hub Access -> **Dashboard: Feedback** (the Executive Committee by default; you can give it to anyone or take it away). Guests' emails are visible there, so only share it with people you trust with that.

Update: the "Anything else?" comment box on the feedback form now has the same look as every other field on the site, and a sentence starter can't be added twice.


## 156. Partner spaces: share an event's feedback and numbers with collaborating partners

**Run in Supabase (safe to repeat):** `101-partner-spaces.sql`. No Edge Function change. Run it after 100 (it also replaces the feedback-sending function so a partner's link can be remembered).

**What it is.** For events you run with another society, charity, trust or sponsor: a private, read-only page (`partner.html`) that shows live feedback and numbers for just the events you choose. No account is needed. Anyone with the secret link can view it while it's switched on.

**Dashboard -> Partners** (closed by default: give it to people in Hub Access -> *Dashboard: Partners*; the president always has it)
- **New partner space:** a name, the partner (shown on the page), a welcome message, the events it covers (up to 12), and what to show: how many LACMS members registered, how people heard about it, who replied (members, guests, courses), event ideas, and comments (**only those people said we may quote**, **all**, or **none**; never with names). You can also type in **headline numbers** only you know (attendance, money raised, tickets sold) and set an **end date**.
- **Share link:** copy it, or email it (a ready-written message opens in your email app). **Preview** shows exactly what the partner sees and isn't counted as a view. **Pause** / **Resume** switches the link off and on. **New link** replaces the secret so the old one stops working at once. **Delete** removes the space (the feedback stays).
- Each space shows how many times it's been viewed and when it was last opened.
- **Hide one comment from partners:** Dashboard -> Feedback -> *Hide from partners* on any comment (it stays visible to you).

**What partners see.** Replies and the share of registered members who replied, average rating and how it splits, who'd come again, what went well and what to improve, replies over time, the audience, anonymous comments, and your headline numbers. They can switch between events, **print or save as PDF**, **download a summary (CSV)**, and copy a **feedback link or QR code** to share with their own members: replies that come through it are counted for them ("replies through your link").

**What they never see (enforced in the database, not just hidden on the page):** names, emails or any guest details; the time a comment was written (day only); who is a member or guest on a comment beyond that label; comments you've hidden. Breakdowns by course or type of guest appear only once an event has 5 replies, groups of fewer than 3 are folded into "Other", and sixth formers and anonymous senders always count as "Other".

**Good to know.** The registrations number counts LACMS members who registered on this website (not the partner's own registrations). The QR code is made in the browser (js/qr.js), with PNG and SVG downloads. The link's secret sits after the `#` so it isn't sent to the server or passed on when someone follows a link out of the page.

Update: the partner page layout was reworked: clear sections (From the event, At a glance, How it went, What people said, Help us hear from more people), one consistent tile style, aligned charts, replies per day as columns, matching comment cards, and a rating card that also shows who'd come again. Checked on desktop, tablet and phone widths, in dark and light themes.


## 157. QR codes made on your own website

`js/qr.js` is a small QR code generator that runs in the browser, so nothing is sent to an outside service and it works offline. It replaces api.qrserver.com in Dashboard -> Feedback and on the partner page, which now offer **Download PNG** (for slides) and **Download SVG** (sharp at any poster size).

To make a QR code anywhere else on the site, load `js/qr.js` and call `lacmsQR.svg('https://...', { size: 320 })` (an `<svg>` string), `lacmsQR.png(text)` (a PNG data URL) or `lacmsQR.download(text, 'name', 'png' | 'svg')`. It handles any text, all four error-correction levels and codes up to the maximum size. It was checked against an established QR library: its output was identical for 164 test codes (every length from 1 to 120 characters, plus longer ones, at all four levels), and codes were also read back with an independent scanner.


## 158. QR code studio (Dashboard -> QR codes) and event-specific QR codes

**Run in Supabase (safe to repeat):** `102-qr-codes.sql`. No Edge Function change.

**Event QR codes now go straight to that event.** Scanning an event's QR code (or opening its feedback link) takes you directly to that event's feedback form, with no "which event?" step. If the event hasn't started yet, the page says so ("Feedback opens when the event starts") instead of showing a picker, and an event that's long over says feedback has closed.

**The studio** (Hub Access -> *Dashboard: QR codes*, on for the Executive Committee by default; you can share or remove it):
- **What it can hold:** a link, an event's feedback form, Wi-Fi details, an email, a phone number, or text.
- **Design it:** six ready-made styles (Classic, LACMS gold, Forest, Crimson, Midnight, Poster), square / rounded / dotted squares, three styles each for the corner squares and their centres, any colours, a fade to a second colour, a transparent or coloured background, a logo in the middle (upload one, or the LACMS crest in one tap), a caption above or below, and a frame (outline or solid). Error correction is raised automatically when there's a logo.
- **"Will it scan?" advice** updates as you design: contrast, light-on-dark codes, logo size, how dense the code is, and the smallest sensible print size.
- **Two kinds of link code.** *Trackable* (recommended): the code holds a short LACMS address (`go.html?c=xxxxxxx`). You can change where it goes or pause it after it's printed, and see scans per day for the last 60 days and by device (iPhone, Android, computer). A scan stores only the time and the device type, nothing about the person. *Direct*: the code holds the link itself, so it works forever, but it can't be changed or counted. Trackable codes only ever go to web (http/https) links.
- **Library:** every code you save is kept with its design, so you can edit it, duplicate it, download it again, pause it or delete it. Deleting a trackable code stops any printed copies working.
- **Downloads:** PNG at 512 / 1024 / 2048 / 4096 px, SVG (sharp at any size), copy the image, or print a poster page.
- **From Dashboard -> Feedback:** the QR dialog has *Customise & save* to open the studio with that event's code ready.

Good to know: trackable codes depend on the website staying up (and keeping the go.html page); use *Direct* for something that must outlive the website. The generator (`js/qr.js`) draws everything in the browser. It was checked against an established QR library (identical output for 164 test codes) and the styled versions (rounded, dotted, gradient, logo, caption and frame) were read back with an independent scanner. Always give a printed code a quick test scan with your phone first.

Update: Dashboard -> Feedback was missing its styling entirely (it showed as unstyled blocks). It now has a toolbar, clear sections (At a glance, How it went, What people said, Every response), matching tiles and charts, a tidier "By event" table, and readable response cards, on desktop and phone.

Update: **Copy image** in the QR studio now works everywhere it should. It is on every saved code in your library as well as in the editor, it works in Safari and Chrome, and a trackable code that hasn't been saved yet is saved to your library automatically the first time you download, copy or print it (it needs a name). If a browser won't let the page copy images, a window opens with the code to copy by hand or save.



## 159. Typed answers and "who made the night valuable?" on the feedback form

**Run in Supabase (safe to repeat):** `103-feedback-typed-answers.sql` (after 100 and 101). Until it's run, the form still works: the typed answers are simply not saved.

- **Type as well as tap.** Under "What went well?" and "What could be better?" there is now a "+ Something else?" box for a few typed words (up to 300 characters), alongside the tap-to-pick reasons.
- **New optional question: "Who made the night valuable?"** Attendees can name a person or a team they'd like to thank (up to 300 characters). It sits before "Anything else?", which is now question 6.
- **Dashboard -> Feedback:** typed answers show on each response ("Also went well", "Could be better", "Thanked") and gather under "In their own words". A new **Who made the night valuable** chart counts the names people typed (a simple count of the names as written, so "Ama" and "ama" are one, but "Ama" and "Ama S." are two). There is a **Thank-yous** filter, and the CSV has three new columns. "Hide from partners" now also covers typed answers.
- **Partner spaces:** typed answers appear with the comments, under the same rules (only what people said we may quote, unless the space shows all comments; never anything you've hidden). The thank-you names show only if the space has **Thank-yous** ticked (off by default, because they name individuals).


## 160. Customise the feedback forms (Dashboard -> Feedback -> Forms)

**Run in Supabase (safe to repeat):** `104-feedback-forms.sql` (after 100, 101 and 103). Until it is run the website carries on with the original fixed form, and the Forms tab says it needs the migration.

**Where:** Dashboard -> Feedback now has two tabs, **Results** and **Forms**. The Forms tab lists the *default form* (used by every event that has none of its own) and each event. Press **Customise** / **Give it its own form** / **Edit**.

**Build a form** (like the editor on a phone or a computer):
- **Sections and questions.** Add as many sections (up to 10) and questions (up to 40 in total) as you like. Question types: *Pick one*, *Pick several* (with a limit), *Scale or rating* (1 to 5 as numbers, stars or faces, or 0 to 10 for a "how likely to recommend" score), *Yes or no*, *Short answer*, *Long answer*, and *Heading or note* (text on the page). The built-in questions (overall rating, what went well, what could be better, would you come again, who made the night valuable, anything else, how did you hear, an event idea) can be kept, reworded, made required or removed and added back.
- **Polls.** Switch **Make it a live poll** on a pick-one, pick-several or yes/no question: after answering, people see how everyone is voting. Results only show once **5 people** have answered, so nobody is picked out.
- **"Other".** Pick-one and pick-several questions can offer an "Other" with a text box.
- **Show only if...** A question can appear only when an earlier answer matches (for example ask "What made it your favourite?" only if they picked Mario Kart, or "What went wrong?" only if the rating is 2 or below). Answers hidden again are cleared, not sent.
- **Required**, helper text, a **partner page** switch per question (see below), duplicate, remove (with Undo), reorder by dragging the handle or with the up/down arrows, and move between sections.
- **Templates.** *Templates* offers ready-made whole forms (Standard, Quick pulse, Social night, Workshop or talk, Mentoring session, Charity or fundraiser, Collaboration with a partner, "Would you recommend us?" NPS), and you can copy another event's form. Inside a section there are ready-made questions (venue, organisation, value, food, recommend 0 to 10, polls for the next theme and the best day, yes/no, favourite moment...), and *Ready-made section* adds a whole group (the venue, the speakers, looking ahead, about you, follow-up).
- **Settings tab.** Form heading, welcome message, thank-you message, the text on the send button, **who can answer** (everyone, or LACMS members only), an optional **closing date**, whether members may reply anonymously, whether to ask permission to quote comments, and whether guests are invited to join LACMS afterwards.

**Draft, preview, publish.** Nothing changes for the public until you press **Publish**. *Save draft* keeps your work; *Preview* shows exactly how the draft looks on a phone or a computer (you can fill it in to test it; nothing is sent); *Publish* shows a short summary first. A small bar at the bottom of the screen keeps Save and Publish in reach while you work, and a copy of unsaved changes is kept in your browser in case the page is closed. The **History** tab keeps the last 30 published versions: restore one as your draft, then publish if you want it. You can also throw away a draft or send an event back to the default form.

**Past answers are safe.** Changing a form never changes what people already sent. A question you remove is remembered, so its answers still show in Results ("Removed from the form").

**Who can edit the forms.** The president always can. To let others, open **Hub Access** and give **Dashboard: Edit feedback forms** to a role or to named people. It is closed by default. Seeing the results stays separate (**Dashboard: Feedback**); someone who may edit forms but not read results sees only the Forms tab.

**Results.** Dashboard -> Feedback shows a card for each of your own questions on the event you pick (counts for choices and yes/no, a distribution and average for scales, typed answers as quotes), each response card shows its answers, and the CSV gets one column per question. A form that leaves out the overall rating simply has no average. **Partner pages** show the questions you marked *Show on the partner page* (counts, averages and typed answers under the same quote rules as comments).

**Safety.** The database checks every form when it is saved (types, options, limits, "show only if" rules that point at earlier questions) and every answer when it is sent against the form that is live, including required questions, option lists, the "pick up to" limit, the closing date, and members-only forms.


## 161. Feedback from past events on the public Events page

**Run in Supabase (safe to repeat):** `105-public-event-feedback.sql` (after 100, 101 and 104). Nothing is public until you switch an event on.

**Switch it on:** Dashboard -> Feedback -> pick an event -> **Show on website**. Choose what appears: the average rating, the % who would come again, what people loved, and quotes. A live preview shows exactly what visitors will see. It then appears under that event on the Events page (js/event-reviews.js).

**What can ever be public (enforced in the database):**
- Only positive, anonymous information. "What went well" yes; "what could be better" never. No names, emails, courses or years.
- The **rating** only once at least 5 people have given one *and* the average is at least the minimum you set (4.0 by default; you can choose 3.5, 4.5 or "always show it"), so a poor night is never advertised by accident. **Would come again** shows once 5 people answered and at least half said yes. Tags need at least 2 people.
- **Quotes** only from people who ticked "We may quote this (without your name)", never one you held back from partners. *Only the ones I feature* (default) shows only quotes you pick with **Feature on website** on a response in the list (you can also choose **Keep off website**); *Automatic* shows quotes from 4 and 5 star replies. Each is labelled "LACMS member", "Guest" or "Professional" with the month.

**Who can do it:** Hub Access -> **Dashboard: Publish feedback on the website** (closed by default, because it puts information outside LACMS; the president can always do it). Anyone who can see Feedback can look at the settings and preview.


## 162. The welcome screen (Member Hub or the website)

The first time someone opens the homepage in a browser session they see a welcome screen with two choices (it replaces the old "Enter LACMS" splash; `index.html`, `js/main.js`):
- **Enter the Member Hub** goes to `member-hub.html`, which signs them straight in if they already are, and otherwise sends them to the login page (and back to the hub afterwards).
- **Visit the website** closes the screen and shows the homepage.
- **Remember my choice on this device** skips the question next time. A remembered "website" shows the homepage straight away; a remembered "hub" goes straight to the hub (only when someone arrives from outside the site, so clicking the logo always reaches the homepage). The footer's **Welcome screen** link (homepage only), or `index.html?welcome=1`, forgets the choice and shows the screen again.
- It appears once per browser session, works with the keyboard (Tab stays inside it, Escape chooses the website) and shows without animation for people who prefer reduced motion. It only exists on the homepage; links to other pages (events, news, an event feedback link, a QR code) are not interrupted.


## 163. Sankofa guest mentors: put a doctor in a Circle before they have an account

**Run in Supabase (safe to repeat):** `106-sankofa-guest-mentors.sql` (after 084, 085 and 090). Until it is run, the Circle manager works exactly as before and "Add mentor by name" explains that it needs the migration.

**What changed (Dashboard -> Sankofa Hub, the Circle manager):**
- **Add mentor by name** (toolbar, or inside an open Circle): type a doctor's name, role, organisation and specialty, plus an optional email and private notes, and choose a Circle (or leave them Unplaced). *Add and another* keeps the form open for the next one. Mentors who applied without an account (Add people -> Professionals -> "applied without an account") have an **Add as a guest mentor now** button that fills the form for you.
- **Guest mentors look like mentors** but with a dashed ring and a "Guest mentor" tag. You can drag them between Circles, place them from the Unplaced list, edit them, or remove them, exactly like other people.
- **Link account:** when they sign up, open their card -> *They've signed up: link account* -> search -> Link. They become a real mentor in the same Circle (their specialty is carried across) and the name card is retired.
- **Several mentors and mentees in one Circle** was already possible and still is: a Circle holds as many mentors and mentees as its places allow (you can go over, with a warning), with or without accounts. Several mentors are listed side by side when you open the Circle.

**Pending or confirmed:** a guest mentor is **Pending** (the doctor hasn't confirmed yet, the default) or **Confirmed**. Either way the Circle is available to its members and they see the mentor by name; a pending mentor is shown as "Mentor · pending" so no one is misled. Change it in the mentor's form, or press **Mark as confirmed** on their card. If you ran 106 before this update, run it again (safe) to add the status.

**What a guest mentor is not:** a name card, not an account. They can't log in, message, earn XP, or be paired one-to-one with a mentee (pairing needs a real account; use *Link account* once they have one). A Circle that still has guest mentors can't be deleted, only archived.

**What Circle members see:** on their Sankofa Hub's *My Circle* page the guest mentors appear with the other mentors, with name, role, organisation and specialty. Their **email and your notes are for the committee only** (enforced in the database).


## 164. Add any professional to a Sankofa Circle

**Run in Supabase (safe to repeat):** `107-sankofa-any-professional.sql` (after 084, 085 and 096).

Some professionals who had signed up couldn't be added to a Circle, for two reasons: they had asked for an account (the request page creates their login straight away) but weren't approved yet, so they had no professional profile; or their profile was switched off in the Network. Now, in **Dashboard -> Sankofa Hub -> Add people**:
- **Professionals** lists every professional who has a login: approved, inactive, and awaiting approval (marked with a chip). Rejected requests and people with no login at all are not listed (use *Add mentor by name* for someone with no account).
- **Find anyone** searches members and professionals by **name or email**, including professionals awaiting approval or inactive.
- Someone **awaiting approval** can be placed in a Circle straight away. They appear by name with their role (from their request: "Senior doctor", job title, organisation), and the Hub opens for them once their account is approved (the Sankofa Hub access rule still applies as usual).
- Anyone you add is a normal mentor (or mentee): they can be paired, messaged and so on once they have access.


## 165. A mentee can have several mentors

**Run in Supabase (safe to repeat):** `108-sankofa-multiple-mentors.sql` (after 084, 085 and 086). Until it is run, a mentee still has one mentor and pairing a second one replaces the first, as before.

- **Pairing adds a mentor** instead of replacing one. A mentee can have up to **5** mentors at once, and a mentor can have as many mentees as their capacity allows. Each mentor-mentee pair keeps its own one-to-one meetings and messages.
- **In the Circle manager:** open a Circle and drag a mentee onto a mentor, then onto another mentor; they appear under each of their mentors, with a small gold number showing how many mentors they have. The **x** on a mentee under a mentor removes just that mentor. A mentee's own menu (click their name) now has a tick-list of mentors to add or remove several at once. "Needs a mentor" lists only mentees with no mentor in the Circle yet.
- **Whole-Circle mentoring comes first; pairing is optional.** Every mentor in a Circle mentors everyone in it, so a mentee does not need a one-to-one pairing and the manager no longer nags about "mentees without a mentor" (it only warns when a Circle has *no* mentor at all). Open a Circle to see all its mentors and mentees as they are; pair a mentee with a mentor only if you want a one-to-one.
- **What the mentee sees:** their Hub home shows **Your mentors**: every mentor in their Circle (including guest mentors, marked pending where relevant) with a Message button, plus **Book a 1:1** and a "Your 1:1 mentor" tag on the ones they are paired with.
- **Guest mentors** (added by name, without an account) still can't be paired one-to-one; they're part of the Circle and everyone in it can see them.


## 166. Open a Circle to its members (even with pending mentors)

**Run in Supabase (safe to repeat):** `109-sankofa-open-circle.sql` (after 084, 085, 086 and 106).

The full Sankofa Hub needs Hub Access, so a Circle whose mentors and mentees were still pending could not be seen by anyone in it. Now you can **open a Circle to its members**:
- Dashboard -> Sankofa Hub -> open a Circle -> **Open to members** (press it again to close). Open Circles show an "Open to members" tag.
- Everyone placed in that Circle who has a login sees it on their **Members Hub** (a "Your Sankofa Circle" card) and on the Sankofa Hub page: the Circle's name, motto and **who is in it, by name, with role and title**. This works even if the full Hub isn't open to them yet, and even if some mentors are still pending (a guest mentor added by name, or a professional awaiting approval). Pending mentors are marked "Mentor · pending".
- It is a **read-only roster**: no emails, messages, progress or meetings. Sixth-form members still appear without a name to anyone except the Executive Committee. People who are in another Circle (or none) see nothing.
- Closed by default, per Circle. When the full Hub opens to them (Hub Access -> Sankofa Hub), they get the whole Hub as before.


## 167. Data protection, privacy and regulations (Lincoln SU)

The full picture - what was checked, what the law and ULSU's policies require, what was built, and the open actions that need people - is in **[COMPLIANCE-REPORT.md](COMPLIANCE-REPORT.md)** (also as `LACMS-Compliance-Report.docx` for sending to the Students' Union). Read section 10 first: it lists what you and ULSU still have to do.

**To switch the new tools on (in this order):**
1. **Supabase -> SQL Editor:** run `db/migrations/110-data-protection-compliance.sql` then `db/migrations/111-committee-data-protection-acknowledgement.sql`, then `db/migrations/112-network-opt-in-and-event-interest.sql` (all safe to repeat). If you want the nightly retention clean-up, enable the `pg_cron` extension first (Database -> Extensions), then run 110 again.
2. **Redeploy the two email functions** (`send-account-email` and `send-member-email`) so emails identify the sender and carry the privacy and opt-out links. Send yourself a test email afterwards.
3. Publish the site (this push). Until 110 has run, the data request form and "My data & privacy" tools tell people to email `acms@lincolnsu.com` instead; nothing else breaks.

**What's new for the committee:** Dashboard -> **Data & Privacy**: requests, complaints and concerns with one-month deadlines (overdue ones are flagged red; safeguarding ones remind you to pass them to ULSU), *Download their data*, *Erase their data*, *Run clean-up now*, and *Inactive accounts*. The email centre now skips people who opted out of society updates (tick "essential message" for account/safety emails).

**What's new for members and visitors:** privacy, cookie, terms, accessibility and safeguarding pages (linked from every footer); a cookie banner (visit counting is opt-in); a "Your data rights" form that works without an account; and **My data & privacy** on the members hub (download my data, request deletion, email preferences, my requests). Members are asked to read the privacy notice again whenever its version changes (`PRIVACY_VERSION` in `js/privacy.js`).

**Also changed:** Google Fonts and the jsDelivr login library are no longer loaded from third parties (fonts are in `css/fonts`, the library in `js/vendor`), and the old always-on visit counter in `js/main.js` was removed in favour of the consent-based one in `js/privacy.js`.

**ULSU's own rules (second pass):** the report's section 2 now compares the site against ULSU's published Code of Conduct, External Speakers, Non-Student Membership, Social Media, Gmail, Safeguarding and other policies. New: a yearly committee data-protection training confirmation on the dashboard (ULSU's Code of Conduct requires the training before access to personal data), a reminder in the events editor and professional form about external speakers (ULSU must clear them first), an incident-report link on the safeguarding page, and a footer line saying this is the society's own website. Five items still need you or ULSU (report sections 10.15 to 10.18, 10.8).

**Third pass (reviewer feedback):** the "hub isn't connected yet - Nevin still needs to add the Supabase keys" developer message was replaced on every page with a neutral "members area isn't available" message; the Network is now **opt-in** for members (Show me in the Network, off until chosen; migration 112); events can be **Provisional** with "Register interest" until ULSU approves them (set it in the event editor; migration 112, existing events stay Confirmed, so mark any not yet approved as Provisional); and the "Built by" banner at the top of every page was removed. Membership is £7.50 everywhere (checked).

**Network listed by default (migration 113):** run `db/migrations/113-network-listed-by-default.sql` after 112. Every active member is now listed in the Network unless they have switched themselves off (the "Show me in the Network" box is ticked by default, on the Network page and in My data & privacy). Only a stored "off" hides someone. The privacy notice describes this as legitimate interests with an easy opt-out; consider telling members before it goes live.

## 168. Unity Cup portal (vote, raffle, photos)

A public portal, starting at `unity-cup.html` (now an overview with a page per section, see section 177), open to everyone with no account: **Player of the Tournament vote**, a **charity raffle** with a spin-the-wheel draw, and **photo/video sharing**, plus a sign-post to the ESSENCE night the next day (run by Spacecrafts). It is linked from the welcome screen, the homepage and the Events page (`js/unity-promo.js` switches the badge to "Tomorrow"/"Today" and hides the promos two weeks after the event).

**Set-up (do these before Friday, in this order):**
1. **Supabase -> SQL Editor:** run `db/migrations/114-unity-cup.sql`.
**(Superseded by section 183: the email function is no longer used, so skip this step.)** 2. **Edge function (needed for the emailed code):** Dashboard -> Edge Functions -> deploy a new function named exactly `unity-cup-code`, paste `supabase/functions/unity-cup-code/index.ts`, and **turn OFF "Enforce JWT verification"** for it (voters have no login). It uses the same Resend secrets as the other functions. Until it is deployed, voting and raffle entry show "couldn't send the email". As an emergency fallback you can switch the emailed code off in the dashboard (Settings -> Email check), but fake addresses become possible.
3. **Dashboard -> Unity Cup** (president only): add the players (Players & votes, paste "Name, Team, Number" lines), set the date/kick-off/venue, then switch on **Voting**, **Raffle** and **Uploads** when you are ready. Everything starts closed except uploads.
4. **Test it with your own email**, then press "Clear all votes (testing)" so the real count starts at zero.

**On the day:** Raffle tab: check each entry against the JustGiving donation list (name and amount), press **Verify** (or Reject). "Open the live draw" shows the full-screen wheel; the winner is chosen in the database, the wheel only displays it, and everyone watching the public page sees the wheel spin too (it checks every 15 seconds). Photos & videos tab: Approve or Reject what people send. At the end switch on **Show results to everyone** to reveal the winner.

**How the vote stays fair and anonymous:** one vote per email address (Gmail dots and +tags are ignored, throwaway-email domains are refused); a 6-digit code is emailed to prove the inbox is real; limits on code requests and wrong guesses. The email is kept only as a salted hash, and there is no record of who voted for whom, only a running total per player.

**Data and clean-up:** raffle names/emails and the voted-list are deleted by "Clean up old data" (Settings tab; once it is 30 days past the event date, running it also removes the raffle entries and voted-list). Codes are cleared after a day. The privacy notice and cookies page already describe all of this.

**Raffle and ULSU:** the raffle needs a check before it goes live. Under the Gambling Act 2005 a draw where people pay (a donation counts) to enter for a prize is normally a lottery with its own rules (a society lottery needs registration unless it qualifies as a small/incidental one). Ask ULSU what they require for raffles and fundraising, and whether a free way to enter is needed. See the compliance report (action 10.19).

**Teams, squads and fixtures (migration 115):** run `db/migrations/115-unity-cup-teams-fixtures.sql` after 114 (it keeps any teams you typed as text before). In **Dashboard -> Unity Cup**: the **Teams** tab (name, short name, colour, optional group, a line about the team, and a logo upload, which is shrunk automatically; teams without a logo show their initials in their colour); the **Players & votes** tab (each player has a team, shirt number and position; paste "Name, Team, Number, Position" lines and missing teams are created for you); the **Fixtures** tab (teams, round, kick-off, pitch, status, scores, a note; a **Live scoring** box at the top has big + and - buttons for the games today, plus Kick off / Full time). The public page shows **Fixtures & results** (with a "Live now / Next up" card, and live scores that refresh every 15 seconds), **Tables** (worked out automatically from finished games between teams in the same group), and **Teams** (tap a team for its squad, group and matches, with a Vote button beside each player while voting is open). Deleting a team also deletes its fixtures but keeps its players and their votes.

**Line-up pitch:** each team pop-up on the Unity Cup page now shows its players on a football pitch (goalkeeper at the top, then defence, midfield and attack), laid out automatically from each player's **position** (type Goalkeeper, Defender, Midfielder or Forward; abbreviations like GK, CB, CM, ST and wording like "Right back" or "Winger" are understood). Players with no position (or one it can't place) are listed under the pitch. While voting is open, tapping a player's card on the pitch selects them for the vote. In Dashboard -> Unity Cup -> Teams, "Preview the line-up" under each team shows how it will look. No database change is needed.

**Squads tab (adding players):** Dashboard -> Unity Cup -> **Squads**. Pick a team, then use the add bar: type a name, press **Enter**, and the next player is ready (the shirt number moves on to the next free one, the position you chose stays selected, and the cursor returns to the name box). Players are grouped by position and every field is editable in place and saves by itself; the cross removes a player (with an Undo for a few seconds; players who already have votes are hidden instead so the count is kept); "Move..." moves a player to another team; "Paste a whole list instead" adds many at once (`Name, Number, Position`). A live line-up pitch beside the list updates as you go.

**3D line-up:** the team line-up is drawn as a pitch in 3D perspective: it recedes into the distance, so the goalkeeper and defenders are far away and the attackers are up close, with each player standing upright as a shirt in the team colour (number on it) over a name plate showing their position. It deliberately uses **no CSS 3D** (which browsers, Safari especially, can flatten or glitch): `js/unity-pitch.js` does the perspective maths itself and draws the pitch as an SVG with the cards placed at the calculated positions, so it looks the same everywhere. Players are placed automatically from their position; a crowded line (more than four players) is split over two depths and the cards shrink a little so nothing overlaps.

## 169. Unity Cup: who can run it, and private team links (migration 116)

Run `db/migrations/116-unity-cup-access-and-team-links.sql` after 114 and 115.

**Who can run the Unity Cup.** It is now a Hub Access feature, **"Dashboard: Unity Cup"**, like the QR codes or Email tools. Open Dashboard -> **Hub Access**, find "Dashboard: Unity Cup", and choose who gets it by member type, committee title or course, or person by person with the overrides. It starts closed to everyone except the president, because the panel shows raffle entrants' names and emails. People who are allowed see the **Unity Cup** card on the dashboard; the database enforces the same rule on every function and on the uploaded media, so hiding the card is not the only protection. (Previously every Executive Committee member could use it: after this migration they need the grant.)

**Private team links (no account, no login).** In Dashboard -> Unity Cup -> **Teams**, each team has a **Private team link** box: "Create private link", then **Copy link**, **Copy a message to send**, **WhatsApp**, **Open it**, **Switch off/on** and **Make a new link** (which stops the old one working at once). "Create links for every team" and "Copy every team's link (one message)" are at the top of the tab. The team manager opens the link (`unity-team.html#...`), adds players (name, shirt number, position) with the same fast "type a name, press Enter" bar, sees the line-up on the pitch, and presses **Submit line-up**. Their own team is the only thing the link can ever touch: they cannot see votes, other teams, other links or any raffle data. Each team's box shows its status (not opened / entering players / submitted / changed after submitting / switched off) and what changed. **Switch editing off for everyone, or set a lock time**, with the "Teams can edit through their links" switch and the lock-time box. Players added by a team show a green "team" tag in the Squads tab, and appear on the public page and in the vote straight away.

**How the link is kept safe.** It carries a 144-bit random secret that cannot be guessed; it is after the `#`, which browsers never send to any server; the page is marked "noindex" and sends no referrer; every action is checked in the database against that secret; a team is capped at 30 players and a write-rate limit stops floods; positions are limited to the four standard ones (a position the committee typed is kept); players with votes are hidden instead of deleted. Treat a link like a password: send it only to the team manager. If it leaks, press "Make a new link". Players' names, teams and links are deleted 90 days after the event.

**Team order (migration 117):** run `db/migrations/117-unity-cup-team-order.sql`. In Dashboard -> Unity Cup -> Teams, the **Order of the teams** card at the top lists every team with **Move to top**, up and down buttons. The order you set is used on the public Teams section, the vote's team filter, the Squads tab and the fixture pickers. To put LACMS first, press "Move to top" on it.

## 170. Hub Access now lists every account (migration 118)

Dashboard -> Hub Access used to list only members and *active* professionals, so MMG guests, professionals not marked active and logins with no profile could never be given access. Run `db/migrations/118-hub-access-everyone.sql` and the list shows everyone who has a login: members of any status (pending and expired are marked), professionals with a login (inactive ones are marked), MMG guests, and any other login (shown as "Other account, no profile yet"). Each row now shows the person's email under their name, the search box finds people by email as well as name, and there is a new **Guests & other accounts** filter. A professional with no login at all is not listed, because there is no account to give access to. Per-person overrides (always allow / always block) work for every one of these accounts.

## 171. Hub Access: people who have no login yet (migration 119)

The Network also shows people the committee added before they had an account (pending members) and professionals who haven't signed up. Run `db/migrations/119-hub-access-people-without-logins.sql` and Dashboard -> Hub Access lists them too, marked **No account yet** (there is a **No account yet** filter). Their cells show what the rules will give them once they sign up; you can still choose "Always allow" or "Always block" for them. Because they have no login id, those choices are stored against their **email** and take effect automatically the moment someone signs up with that email. A professional with no email on file can't be listed (there is nothing to match them on). Needs migration 118 first.

## 172. Unity Cup captains (migration 120)

Run `db/migrations/120-unity-cup-captains.sql`. In **Squads**, each player has **C** (captain) and **VC** (vice-captain) buttons. A team has one of each: choosing a new captain replaces the old one, and a hidden or moved player stops being captain. Team managers can set them on their private page too. On the public page the captain wears a gold armband and a **C** badge on the 3D pitch, the vice-captain a silver armband and **VC**; there is a small legend under the pitch, and the squad list and vote cards carry a "Captain" / "Vice-captain" tag.

## 173. Hub Access: back to the people who have signed up, one row each (migration 121)

Run `db/migrations/121-hub-access-signed-up-people.sql`. This replaces the larger list from 118/119:
- **Why only some people showed:** the screen was getting one database row for every person for every feature (70+ people x 27 features is nearly 2,000 rows), and Supabase quietly cuts an API response off at 1,000 rows, so only the first people alphabetically arrived. Now there is one row per person, carrying all their access answers together, so the list can't be cut short however many members or features there are.
- **Who is listed:** every member who has signed up (active, pending or expired), plus Network professionals who have a login. Test and half-made logins, MMG guests and people who haven't signed up yet are no longer shown. (Choices saved against an email for someone who hadn't signed up still apply when they do.)
- If the migration hasn't been run, the screen warns when its list was cut off and tells you which file to run.

## 174. Share as a picture (no database change)

Anyone can turn what they're looking at into a picture to save or post (`js/unity-share.js`, drawn straight onto a canvas in the visitor's own browser; nothing is uploaded or stored):
- **Share line-up** (inside any team on the public page, and on the team manager's private page): the team's 3D pitch with the captain's armband and a legend.
- **Share fixtures & results** (Fixtures section): one picture per day, plus "All results" once games are finished; it opens on today's day.
- **Share this match** (the small icon on every fixture): a big single-match card with the score and status.
- **Share the tables** (Tables view), **Share the result** (once results are shown: Player of the Tournament with the top few and their votes), and **Share** beside each **raffle winner**.

Each comes as a **Post (4:5)** or a **Story (9:16)**, 2160 px wide. The window has **Share** (on a phone this opens the phone's own share sheet with the picture attached, which is how to reach Instagram, WhatsApp, TikTok, Snapchat and so on), **Save image** (a lossless PNG), **Copy image**, and quick links to WhatsApp, X and Facebook plus **Copy caption** (those links share the caption and the page; websites can't attach a picture to them, so the window says to save the image or use Share on a phone for that). The "Share" button only appears on devices whose browser supports sharing.


## 175. Choosing when fixtures go public (migration 122)

Run `db/migrations/122-unity-cup-publish-fixtures.sql`. Before this, every fixture appeared on the public Unity Cup page the moment it was saved. Now each one is **Hidden**, **Scheduled** or **Public**:
- **New fixtures start Hidden.** Only the committee sees them (Dashboard -> Unity Cup -> Fixtures). The match, its result, the league tables built from it and the share pictures all stay off the public page until it is published.
- **Publish now** makes one fixture public straight away; **Schedule** picks a date and time and it switches itself on then (nobody needs to be there); **Hide** takes it back off (and cancels a schedule). When adding a fixture you can also choose "Publish straight away" or "Schedule for...".
- **What the public can see** (top of the Fixtures tab) shows how many are public / scheduled / hidden, with **Publish all**, **Schedule the hidden ones** and **Hide all**.
- The live-scoring cards warn "Visitors can't see this match yet" if you kick off a hidden match, with a Publish now button next to it.
- **Fixtures that already existed stay public** when the migration is run, so nothing disappears from the live page. Use **Hide all** if you want to start from a clean slate.
- The rule is enforced in the database (the public page is only ever sent published fixtures), so it can't be bypassed. Until the migration is run, the Fixtures tab shows a reminder and everything behaves as before.

## 176. Make a resource public or private (migrations 123 and 124)

Run `db/migrations/123-resources-public-private.sql`, then `db/migrations/124-resources-private-means-private.sql`. Every resource on **LACMS Resources** has a public / private switch:
- **Make private** takes it out of the library, and **only the person who shared it can see it. Not even the committee.** It isn't in the library, the review queue or any list, its file and preview can't be opened by anyone else, and the committee can't edit or delete it. **Nothing is deleted**: likes, comments and any PIN are kept, and **Make public** puts it straight back **without another review**.
- **Where:** a **Make private / Make public** button on the author's resource (in the library and in **My submissions**). A private one shows a grey **Private** badge and a note, in the author's My submissions.
- **Only the person who shared it can switch it.** The committee can no longer make someone else's resource private (so there is no "Private" list for them). A committee member can make their own private like anyone else.
- **Nothing can be slipped past review:** editing a resource still sends it back for review, private or not, so changing it in secret and then making it public doesn't put it in the library. The committee still reviews and removes public ones as before.
- **Enforced in the database,** not just the page: row-level security, the file-storage rule, the course counts, the notification bell, and likes / comments / view-tracking all treat a private resource as invisible to everyone but its author.
- If the committee had made anything private under 123, it stays private and now belongs to its author. Until the migrations are run, the page behaves exactly as before.

## 177. Unity Cup: a page for each section (no database change)

The Unity Cup portal used to be one long page. It is now an **overview** plus **one page per section**, so a tap on a tab opens just that section:

| Page | What is on it |
|---|---|
| `unity-cup.html` | Overview: the hero, a "live now / next up" match, and a card for every section with its live status (for example "Voting open", "14 entries") |
| `unity-cup-fixtures.html` | Fixtures, results and group tables |
| `unity-cup-teams.html` | The squads (tap a team for its line-up) |
| `unity-cup-vote.html` | Player of the Tournament vote |
| `unity-cup-raffle.html` | Charity raffle, the wheel and the winners |
| `unity-cup-photos.html` | Share and browse photos and videos |
| `unity-cup-essence.html` | The ESSENCE party the next night |

- **Nothing to run.** No migration, no setting. Push to `main` as usual. The committee panel and every switch work exactly as before.
- **Old links still work.** Anything shared as `unity-cup.html#vote` (or `#raffle`, `#fixtures`, `#teams`, `#moments`, `#essence`) is sent straight to the right page, so printed QR codes and old posts are fine. The QR code can keep pointing at `unity-cup.html`.
- **Tabs on every page** (Overview, Fixtures, Teams, Vote, Raffle, Your photos, Essence) stay at the top of the screen as you scroll. A small green dot on a tab shows something is on right now: a live match, voting open, raffle open.
- **Previous / next** links at the foot of every page lead on to the next section.
- **Voting from a squad:** the Vote button on a team's squad (on the Teams or Fixtures pages) opens the Vote page with that player already picked.
- **Raffle draw:** the wheel spins on the Raffle page. Anyone on another Unity Cup page when a draw starts sees a small "The raffle draw is happening" prompt with a Watch button.
- **Share as a picture** now points people at the page that matches what they share (a line-up goes to Teams, fixtures and tables to Fixtures, the result to Vote, a raffle winner to Raffle).
- The share-as-a-picture, Hub Access, private team links and committee panel are unchanged. `unity-team.html` (the private team page) is a separate page and is not part of this.
- **If you add a section later:** the tab bar is written into each page (so it works before anything loads), so add a link in all of the `unity-cup*.html` pages.

## 178. Who scored the goal (migration 125)

Run `db/migrations/125-unity-cup-goalscorers.sql` in the Supabase SQL Editor (after 115, 116, 120 and 122; safe to run again). It adds one table (`unity_goals`) and four committee-only functions, and the public Unity Cup page now shows the scorers.

**On the day (Dashboard -> Unity Cup -> Fixtures -> Live scoring)**
- Tap **+** next to a team when a goal goes in. A search box opens listing the players of **both teams in that match** (the scoring team first). Type part of a name or a shirt number, then tap the name (or press Enter on a computer; arrow keys move up and down, Escape clears or closes). The goal is saved and that team's score goes up by one in the same step.
- **Minute** is optional: type it in the small box first.
- Picking a player from the **other** team records an **own goal**: it counts for the team they were playing against and is marked "own goal".
- Someone not on the squad list? Type their name and choose **Use "name"**.
- No time to look it up? **Record the goal without a name** adds the goal and the score; add the name afterwards with **Add scorer**.
- Tap **-** to take the most recent goal for that team back off (the score goes down by one). A message at the bottom of the screen has an **Undo** for about 10 seconds.

**Afterwards (All fixtures list)**
- Each match has a **Goalscorers** box under the score boxes: edit a scorer or minute (**Edit**), remove a goal (**x**, which also lowers the score by one), or add one.
- For a result that was **typed in without scorers**, the buttons say **+ Scorer for ...**: they fill in a scorer for a goal that is already in the score and leave the score alone. When every goal has a scorer they change to **+ Goal for ...**, which adds a new goal and raises the score.
- If you have unsaved changes in a match's form, you are asked to save first (adding a goal redraws that match).

**Good to know**
- Typing a score in by hand still works and never touches the goal list. The Goalscorers box points out when the score and the list don't match.
- **On the public page** each team's scorers appear under its score (for example "Marcus Tolliver 12'", "(OG)" for own goals), and the "Share as a picture" result card lists them too. Only goals with a name are sent, and only for fixtures that are public (see 175), so hidden fixtures never leak their scorers.
- Player names shown are the ones already on the public squads. If a player is deleted later, the goal keeps the name it had.
- Until the migration is run the dashboard shows a reminder and + / - only change the score, as before.

## 179. Match control page, cards, clock and Man of the Match (migration 126)

Run `db/migrations/126-unity-cup-match-control.sql` in the Supabase SQL Editor (after 114 to 116, 120, 122 and 125; safe to run again). **(The re-deploy instruction that used to be here is no longer needed: see section 183.)** Old text: re-deploy the emailed-code function once: Supabase Dashboard -> Edge Functions -> `unity-cup-code` -> open it, paste in the whole of `supabase/functions/unity-cup-code/index.ts` (it now accepts a third purpose, "mom") and Deploy. Leave "Enforce JWT verification" OFF as before. Until that is done, visitors can't be emailed a code to vote for Man of the Match (the rest of the page works).

**The match page (committee)**
- **Dashboard -> Unity Cup -> Fixtures -> "Run a match"** lists every fixture as a big tappable row (live ones first). Tap one to open `unity-match.html?id=...`: one page for just that match, built for a phone (two columns of big buttons on a computer). Each fixture in the lists below also has an "Open the match page" link. The page is private to the committee: it asks you to sign in, and needs "Dashboard: Unity Cup" (or the president), exactly like the dashboard. The back arrow returns to the Fixtures tab.
- **Scoreboard and clock:** **Kick off** starts the match clock and sets the match live; **Pause / Resume** for half-time; **Full time** (tap twice) stops the clock and ends the match; **Re-open the match** undoes that. The clock is kept in the database, so a reload or a second phone shows the same time. When the clock has run, the minute is filled in for you on every goal and card (you can change it).
- **Goal:** under each team. Opens the player search (same as the dashboard's + button: both teams, own goals, type-in names, or "record the goal without a name"). The score goes up by one. **Take off last goal** (or "Score minus 1" if no goal is listed) undoes it. Every action shows a message at the bottom of the screen with an **Undo** for about 10 seconds.
- **Yellow card:** pick the player and a **2 minute sin-bin timer** starts at once, in an "In the sin bin" box with a draining bar. The last 15 seconds flash, and when time is up it says **Back on** (and a phone vibrates). The timer uses the database clock, so it survives a reload and shows the same on every phone. A player with a second yellow is flagged ("2 yellows") so you can decide whether it is a red.
- **Red card:** pick the player. They are listed under **Sent off** (off for the rest of the game, their team a player down), and they are greyed out and can't be picked for a goal or another card.
- **What has happened** lists goals and cards, newest first, with Edit (change the scorer or minute) and Remove. It also reminds you when the score has goals with no scorer, with an **Add scorer** button that fills one in without changing the score.
- **Fix the score, status or clock** (closed by default): type a score or pick a status by hand, or reset the clock to 00:00. Typing a score never changes the goal list.
- If the match is hidden or scheduled (see 175) the page says so and has a **Publish now** button. Nothing about a hidden match, its scorers or its cards is shown publicly, and Man of the Match voting stays closed.

**Man of the Match (public)**
- Every public match that is **live or finished** takes Man of the Match votes by default. On the public Fixtures page each such match card has a gold **"Vote: Man of the match"** button, and a banner at the top of the Fixtures, Overview and Vote pages says voting is open and lists the games (the Fixtures tab also gets a green dot).
- A visitor picks any player from either team, then types their email **once** (no code any more, see section 183). After that, their browser is signed in and every other game is one tap. One vote per game. Their pick is shown back to them ("You voted for ...").
- It is anonymous like the Player of the Tournament vote: we keep a scrambled email, a private sign-in code (stored in their browser), which games it has voted in and a total per player per game, never who voted for whom. If the committee has switched the email check off in Settings, voting only asks for the email address.
- **Committee controls** are in the **Man of the Match** box on the match page, and the live totals are visible to the committee only: **Close voting**, **Close and reveal winner** (tap twice), **Re-open voting**, **Hide the winner**, or switch voting off for a match. When revealed, the winner (and "shared" if tied) appears on that match's public card. Results stay private until you reveal them.
- On the public page the scorers now also show the cards given (yellow and red squares beside each team).
- The privacy notice has a new row for match voting. Its "last updated" date and version were **not** changed (that would ask every member to read it again): change them in the notice if you want to announce it. Voters' scrambled emails and sign-in codes for match voting are cleared together with the Player of the Tournament voter list (Settings -> Clean up old data, or automatically 30 days after the event).

## 180. Private scorer links: let anyone keep score for one match (migration 127)

Run `db/migrations/127-unity-cup-scorer-links.sql` in the Supabase SQL Editor (after 114, 116 and 126; safe to run again). Nothing to re-deploy.

**What it does:** you can send a private link for a match to anyone (a volunteer, a team captain, a friend with a phone). They don't need an account and don't have to be on the committee. They open the link on their phone and get the match control page (see 179) for **that match only**: goals and scorers, yellow and red cards (with the 2 minute sin bin), the clock, the score and the match status.

**Making and sending links**
- Open a match (Dashboard -> Unity Cup -> Fixtures -> tap the match) and scroll to **Scorer links**. Type who it's for (optional, e.g. "Sam, pitch 1") and press **Make a link**. A match can have up to 10 links, so two people can keep score at once, and each is separate.
- **Send...** opens your phone's share sheet (WhatsApp, text, email) with a ready-written message; **Copy link** copies just the link; **Copy message** copies the message. Each link also shows when it was last used and how many actions were made with it.
- **Turn off / Turn on** stops or restores a link straight away. **New link** replaces it (the old one stops at once, so send the new one). **Remove** deletes it.
- On the Fixtures tab, **Scorer links** can **make a link for every match without one** and **copy all links as a message** (one block per match, ready to paste). Matches with a link show a green "Scorer link" tag in the "Run a match" list.

**What a link holder can and can't do**
- They see the match page with a green bar: "You're keeping score with a private link". They can record goals (with the scorer), cards, run the clock, change the status and fix the score, with the same Undo messages.
- They **can't**: publish or hide the match, run or even see Man of the Match (the voting controls and totals are not shown to them), edit teams, times or players, make links, or touch any other match or anything else on the dashboard. This is enforced in the database on every action, not just hidden in the page: a link for one match is refused if it tries to change another.
- If the match isn't public yet they're told so. What they record is saved and appears publicly once the committee publishes it (see 175).

**How long links last:** a link stops working by itself **24 hours after the match's kick-off** (2 days after the event date if the match has no kick-off time). If you move the kick-off the deadline moves with it. Old links are also deleted by Settings -> Clean up old data.

**Keeping them private:** the code is in the part of the link after `#`, so it is never sent to the website's server or to other sites, and the page is kept out of search engines. Treat the link like a password and send it only to the person keeping score. If one gets shared by mistake, turn it off or press **New link**. The "who is it for" label is only ever shown to the committee. Until the migration is run the match page shows a reminder instead of the Scorer links box.

## 181. Referee links: one link for every match (migration 128)

Run `db/migrations/128-unity-cup-referee-links.sql` in the Supabase SQL Editor (after 127; safe to run again). It lets a private link cover **every match**, which is what you want for two referees who move from game to game. Links made for a single match (section 180) still work.

- **Make them:** Dashboard -> Unity Cup -> Fixtures -> **Referee links**. Type who it's for (or press **Make "Ref 1" and "Ref 2"**) and send each one with **Send...** (your phone's share sheet), **Copy link** or **Copy message**. Each link shows when it was last used and how many actions were made with it. **Turn off / on**, **New link** (the old one stops at once) and **Remove** are there too.
- **What the referee sees:** they open the link on their phone (no account) and get **"Which match are you refereeing?"**: the live games first, then the ones coming up, then the finished ones (folded away). They tap a game and get the match control page (see 179): goals with the scorer, yellow and red cards with the sin bin, the clock, score and status. When the game ends they tap **Full time**, then **All matches** at the top (the phone's back button works too) and pick the next game. The match list updates by itself.
- **What they can't do:** publish or hide a match, run or see Man of the Match, edit teams, players, kick-off times or settings, or make links. Checked in the database on every action.
- **How long it lasts:** a referee link works until the **end of the day two days after the event date** (so the Saturday after a Friday event), then stops by itself. You can turn it off any time. Links for a single match still stop 24 hours after that match's kick-off.
- Two referees can use their links at the same time. If both open the same match they will both be able to change it, so tell them which pitch or game each is on. Anything either of them records shows on the other's screen within about 5 seconds.
- On a single match's page the old box is now called "Links for this match only" (for someone who should only ever see that one game).

## 182. Line-ups on the match page, with a referee check-in (migration 129)

Run `db/migrations/129-unity-cup-lineup-checkin.sql` in the Supabase SQL Editor (after 126, 127 and 128; safe to run again). Nothing to re-deploy. Until it is run the line-ups can still be read, but the ticks are switched off and a reminder is shown.

**For the referee (or the committee) on the match page:** tap **Line-ups** under the clock. It opens a full-screen sheet with a tab for each team:
- **Check in:** every player on the squad list, in shirt-number order, with their position and captain/vice-captain. Tap a player to tick them as **on the pitch**; tap again to untick. **Everyone's here** ticks the whole team in one tap, **Clear ticks** unticks them. The tab shows how many are ticked (for example "9/10").
- **Pitch:** the same line-up picture as the public Teams page, showing **only the players you have ticked** (the whole squad until you tick someone). Players are placed by their position (set in the Squads tab).
- Players who have been **sent off** are crossed out and flagged in red, and anyone in the **sin bin** or carrying yellows is flagged, so the line-up always matches what has happened in the game.
- The ticks are saved **per match** and shared with everyone running it (two phones, or a referee and a committee member, see each other's ticks within about 5 seconds). The Line-ups button on the scoreboard shows the totals at a glance (for example "10/10 · 9/11 confirmed").
- If any ticks have been made for a team, a player who isn't ticked gets a small **Not checked in** note in the Goal / card pickers. They can still be picked: it is only a prompt to double-check.

Works for the committee, single-match scorer links and referee links alike (a link can tick players for the match(es) it covers). The ticks are not shown on the public page. If a player is missing from a squad, add them in the dashboard's Squads tab first.


## 183. No more emailed codes: entering and voting just work (migration 130)

Run `db/migrations/130-unity-cup-no-email-codes.sql` in the Supabase SQL Editor (after 114, 116 and 126; safe to run again). **Run it before the raffle is used**: until it is run the database still asks for a code, and the entry form (which no longer shows a code step) will be refused.

**Why:** the raffle and the votes asked people to type a 6-digit code emailed to them. That needed the `unity-cup-code` email function to be deployed in Supabase. It wasn't (the live address answered "function not found"), so every entry failed. Separately, a bug in the page left the button stuck on "Sending..." after any error, so people could not tell anything had gone wrong. Both are fixed.

**What changed**
- **Raffle:** name, email, donation amount and the tick box are enough. The entry is saved straight away and the person gets their ticket number. You still check every entry against the JustGiving donations (Dashboard -> Unity Cup -> Raffle) before the draw, so an entry with no real donation behind it never wins. Still in place: one entry per email address, the minimum donation, the "no more than 60 entries a minute" cap, and the hidden spam-trap field.
- **Player of the Tournament vote** and **Man of the Match:** same, no code. Still one vote per email address (and per game for Man of the Match), still anonymous, still no throwaway email domains.
- **The trade-off, plainly:** without a code nothing proves someone owns the address they typed, so a determined person could vote more than once by making up addresses. Votes are a fun extra, not money, so this is usually fine; keep an eye on the vote totals. The raffle is protected by your donation check.
- **Buttons never get stuck:** every entry or vote button now goes back to normal after an error and shows what went wrong, and a request that takes more than 20 seconds gives up with a clear message instead of waiting for ever.
- **Cleaned up:** the "Email a code" switch is gone from Settings, the `unity-cup-code` function is deleted from the repo and the two code functions are dropped from the database. **You can delete `unity-cup-code` in Supabase (Edge Functions) if it exists.** The privacy notice no longer mentions emailed codes.

## 184. The Unity Cup is over: final results page, home screen cleared, voting closed (migration 131)

Run `db/migrations/131-unity-cup-close-voting.sql` in the Supabase SQL Editor (safe to run again). The website already hides voting by itself; this makes the database refuse votes too (Man of the Match is closed for every match, and Player of the Tournament voting is closed). It does **not** touch the raffle or photo uploads: close or leave them in Dashboard -> Unity Cup -> Settings.

**What changed on the site**
- **Home screen:** the Unity Cup card on the welcome screen ("Where would you like to go?") and the Unity Cup band on the home page are gone. The Events page card now says "See the results".
- **`unity-cup.html` is now the final results page** (hero, then): the **champions** (Islamic Society, the final 4-2 over Black Student Network with scorers, "Meet the champions" line-up, and a **Share the final** picture); the **awards** (Player of the Tournament, Golden Boot, Best attack, Best defence); **the tournament in numbers** (teams, players, matches, goals, goals per match, clean sheets, hat-tricks, cards) with records (biggest win, most goals in a match, hat-tricks, the champions' run); the **top scorers** bar chart; **the road to the final** (semi-finals and final); the **final group tables**; **every result** with scorers; a thank-you; and the other Unity Cup sections below for looking back.
- **Voting is closed everywhere:** no Man of the Match buttons or banner, and the Vote page now shows the Player of the Tournament winner card (Sami, Islamic Society) instead of asking for votes.

**Where the numbers come from:** `js/unity-results-data.js` is a snapshot of the finished tournament (teams, squads, every match with its scorers and cards) taken from the database on 9 November 2026. The page is built from it by `js/unity-results.js`, so it keeps working after "Clean up old data" removes the live records. Standings, the top scorers, the Golden Boot, best attack and defence, and every record are **worked out from the recorded matches**; only the Player of the Tournament is typed in (it is not in the match data).

**Attendance** ("100+ attendees") is typed in as `event.attendees` (set `event.attendeesPlus` to `false` to drop the "+"); it is the first tile in the numbers and a chip under the hero.

**To correct something:** edit `js/unity-results-data.js` and push. A wrong score or scorer is in the `fixtures` list; the Player of the Tournament is `awards.playerOfTournament`; to hand the Golden Boot to someone other than the recorded top scorer, set `awards.goldenBootOverride` to `{"name":"...","team":"<team id>","goals":N}`. To bring the live tournament pages back, set `over` to `false` and reopen voting in the dashboard.

**Worth knowing:** the recorded goals put Joel Yeboah (Black Student Network) top with 9 goals; the two Islamic Society players called Sami have 4 (shirt 4) and 2 (shirt 8), so the Golden Boot shows Joel. "Best defence" is goals conceded per game, so a team that went out early can't win it by playing fewer matches.

## 185. Member of the Month is now Member of the Semester (migration 132)

Run `db/migrations/132-member-of-the-semester.sql` in the Supabase SQL Editor (safe to run again). It updates the few places that keep the old name inside the database: the badge texts (for example "Griot's Praise" and "Ohemaa's Choice"), the Member Journey step titles and the data-protection check message. It reads each affected function back from the database, swaps the words and re-creates it, so the latest version of each is the one updated.

**What changed on the site**
- Everywhere people see it now says **Member of the Semester**: the page (`motm.html`), the homepage teaser, the Members Hub card, the menus and footers (header link is **MoTS**, the mobile menu and footers spell it out), the nomination pop-up, the Journey and badges, the help tour and "Waiting for you" prompts, the notification bell, Hub Access labels and the dashboard (Nominations).
- The wording about timing now matches a semester award: "Each semester, we spotlight a member...", "this semester's Member of the Semester", "past honourees will appear here from next semester", and the committee "reviews all the nominations at the end of each semester".
- The privacy notice, the compliance documents and these notes use the new name.

**What did not change (on purpose)**
- **Nominations are still limited to one per member per calendar month.** That is an anti-spam limit, not the award's rhythm, so members can back someone new as the semester goes on, and the monthly nominations goal and the "nominated in three different months" badge keep working. If you would rather have one nomination per semester, that needs a database change (the limit is a unique rule on `nomination_month`); ask and it can be done.
- Internal names are unchanged so nothing breaks: the page address (`motm.html`), the tables (`motm_nominations`, `motm_winners`), the `month_label` column and the Hub Access feature names. Old links and shared URLs keep working.

**Entering a winner:** in Table Editor -> `motm_winners`, put the semester in **month_label** (for example `Semester A 2026/27`); it shows on the badge and the homepage teaser. See section 14.

**Redeploy the email function once:** the "thanks for nominating" email is sent by `supabase/functions/send-member-email`. Its text now says Member of the Semester and "nominated in <month>", so open the function in Supabase (Edge Functions), paste in the updated `index.ts` and deploy it again. Until you do, nomination emails still say Member of the Month.

## 186. LACMS Wrapped: members and non-members vote on what goes in the Semester One Wrapped (migration 133)

**One-off setup:** run `db/migrations/133-lacms-wrapped.sql` in the Supabase SQL Editor (safe to run again; it needs 114 and 116 first). It creates the Wrapped tables, the questions below, and a new Hub Access feature **Dashboard: LACMS Wrapped** (closed by default; the president can always run it). Until it is run, the promos stay hidden and the vote page says it is not open yet.

**What people see**
- **`wrapped.html`**: a full-screen, one-question-at-a-time vote (dark, colourful, big buttons, works on a phone with a thumb or on a laptop with a keyboard). Questions can be required or optional (see migration 135 below). At the end people give their name and an email address (one vote per email; the email is stored only as a scrambled code) and say whether they are a member, not a member, or not sure. No account needed. Their half-finished vote is kept in their own browser until they send it.
- **Promos:** a card at the top of the welcome screen ("Where would you like to go?") and a purple band on the homepage above the launch section. Both are hidden until the vote is open, show "N days left" from the closing time, and switch to "See the results" if you reveal the results after closing. It also shows as a band at the top of the **Members Hub** (`member-hub.html`). Code: `js/wrapped-promo.js`.
- **The questions (editable):** Member of the Semester (type a name), Favourite event (built from the Events on the site that took place in the date window), Moment of the semester, Song of the semester, One word for LACMS, What you value most about LACMS (pick one), a Semester Two wishlist (pick up to 3), and a 1 to 10 rating of your semester.

**Running it** (Dashboard -> LACMS Wrapped)
- **Overview:** votes so far (members / not members / not sure); the switches **Voting is open** and **Show results to everyone**; title, subtitle, welcome message, an optional automatic closing time, and the dates the favourite-event list covers; the share link; **Download results (CSV)**; **Forget emails** (after closing: removes the scrambled emails; answers stay); **Clear all votes (testing)** (type RESET). Do a test vote, then clear votes before announcing it.
- **Results:** live ranking for every question (a bar chart per question and the rating spread). Typed answers are grouped when they match exactly ignoring capital letters, so add together the same name spelt two ways when you write the Wrapped.
- **Questions:** change wording and emoji, hide a question without losing its answers, set how many people can pick, add or remove the answers in a pick list, or add a whole new question.

**Good to know:** the vote and the "who voted" check use the same safeguards as the Unity Cup vote (throw-away emails refused, a rate cap, a hidden trap field for bots). Answers are never stored with an email. Since migration 135 each vote is stored with the voter's name, which only the committee can see. The privacy notice has a new row for it and a retention row for the scrambled emails. To give another committee member access, use Hub Access -> **Dashboard: LACMS Wrapped**.

**Favourite business partner (migration 134):** run `db/migrations/134-wrapped-favourite-partner.sql` once, after 133, to add a "Favourite business partner" question (pick one, or type another) just after "Favourite event". Its answers are copied from the businesses currently on the Perks page, names only (never the codes). It is then an ordinary question: in Dashboard -> LACMS Wrapped -> Questions you can rename, hide or remove businesses and add new ones. Safe to run again.

**Wrapped as a phone app (no setup needed):** `wrapped.html` can be added to a phone's home screen and opens full screen like an app (own icon, launch screen, no browser bars). Nothing to run in Supabase; it deploys with the site.
- **How people add it:** Android/Chrome shows the real install prompt from the **Add to home screen** button on the first screen (and on the thank-you screen). iPhone has no prompt, so the same button opens a short "Tap Share, then Add to Home Screen" sheet. Inside the Instagram/TikTok/Facebook browsers (which cannot install anything) it says to open the page in the phone's browser first. The button disappears once the app is installed.
- **What feels like an app:** the phone's back button / swipe walks back through the questions; swipe left/right to move between questions; light vibration on taps (Android); status-bar colour follows each question's colour; no pull-to-refresh or text selection; it works on a weak signal (see below).
- **Offline:** a service worker (`sw-wrapped.js`, scope `wrapped.html` only, so no other page is affected) keeps a copy of the page and its files, and the app remembers the last questions it saw for 10 days. With no signal it still opens and can be filled in (answers are kept on the phone); sending needs a connection and says so. Votes themselves are never cached.
- **Files:** `wrapped.webmanifest` (name, icons, colours), `sw-wrapped.js`, `js/wrapped-app.js` (install + offline UI), `Media/wrapped-app/` (icons and the iPhone launch screens). To refresh everything people have cached, change `VERSION` at the top of `sw-wrapped.js`.
- **Good to know:** on iPhone the home-screen app has its own storage, separate from Safari, so someone who voted in Safari and then opens the app is not recognised as having voted; the one-vote-per-email rule still applies and they will see the "already voted" message if they try again. After you change the site, installed apps pick it up the next time they open with a connection.

**Names, required questions and "why" boxes (migration 135):** run `db/migrations/135-wrapped-names-required.sql` once in the Supabase SQL Editor, after 133 and 134. **Run it as soon as this is deployed: until it has been run, the vote page cannot send votes** (the vote page now sends a name, which the old database function does not accept). What it does:
- **Name required:** everyone must give their name (at least two letters) with their vote. It is stored with the vote, only the committee can see it (Dashboard -> LACMS Wrapped -> **Voters & reasons**), and it is never shown publicly. The Voters tab marks any name used more than once, so you can spot one person voting twice with two email addresses.
- **Required questions:** the first time it runs it makes every shown question required. Each question has an **Answer required** switch under Dashboard -> LACMS Wrapped -> Questions, and the **Required answers** card at the top has **Require / Make optional** buttons for a whole type at once (Type an answer, Pick one, Pick several, Rate 1 to 10, or every question). A required question blocks the Next button until it is answered, and the database refuses any vote that is missing one, so it cannot be bypassed. If a pick-list has nothing to pick from (and no "something else"), it is never required.
- **"Why" boxes:** the **Ask them why** switch adds a box under a question (at least 10 characters, label editable). It is switched on for Member of the Semester, and each reason is shown next to the voter's name on the Voters & reasons tab (and in its CSV download).
- **Song of the semester** is removed (hidden instead, if anyone had already answered it).
- **Forget emails and names** (after voting closes) now clears the names as well as the scrambled emails. The answers and reasons stay.
- **Privacy:** the privacy notice rows for the Wrapped were updated to say names are stored with votes. Its version number was *not* changed (changing it asks every member to read the notice again): bump `PRIVACY_VERSION` in `js/privacy.js` and the date in `privacy.html` if you want members to re-read it.


## 187. Members Hub by course, course leads and reps, and Ask the Pharma (migration 136)

**One-off setup:** run `db/migrations/136-course-spaces-and-ask-the-pharma.sql` in the Supabase SQL Editor (safe to run again). Until it is run, the hub still shows the course tiles (from a built-in list), but without numbers, leads and reps, and Ask the Pharma says it is opening soon.

**The new Members Hub (`member-hub.html`)**
- **Course spaces first.** The hub opens on a tile for each course (Medicine, MPharm & PharmSci, Biomedical Science, Nursing, Midwifery, Dental Hygiene and Therapy, Diagnostic Radiography, Occupational Therapy). The member's own course is first and marked "Your course". Every member and professional can open every course.
- **One screen.** Beside the tiles: shortcuts (Dashboard, Network, Perks, Resources, Events, Member of the Semester) and a panel with **All resources** (newest from every course, searchable) and **News & updates**. Opening a course fills the screen with that course's space instead of a long page; each tab scrolls inside the space.
- **My membership** (button under the greeting) opens a side drawer with the membership card, Account & profile, password, and My data & privacy. Nothing was removed, it just moved.
- **A course space** has tabs: **Overview** (about, numbers, course team, latest resources, the course's feature), **Resources** (that course's resources with search and year filters, plus Share and Open the library buttons), **People** (course leads and reps, with Message and LinkedIn buttons), then **Sankofa** for Medicine (the existing Sankofa cards moved here) and **Ask the Pharma** for Pharmacy. The bar at the top switches course without going back.
- Links can be shared: `member-hub.html#course/pharmacy`, `#course/pharmacy/people`, `#course/pharmacy/ask`, `#course/pharmacy/ask/new` (opens the ask box) and `#course/pharmacy/ask/<question id>`.
- `member-resources.html` now understands `#r=<id>` (opens one resource) and `#share=<course>` (opens the share form with that course ticked), which the course spaces use.

**Course leads and reps (committee)**
- Open a course -> **People** -> **Add**. Search for a member or professional by name, or add someone by name only if they have no account yet. Optional title (e.g. "Year 2 rep"), year and short intro. **Remove** (tap twice) on any card.
- **Overview -> Edit** changes the course's tagline and description, and can hide a course from the hub.
- Who can do this: the president, the Executive Committee, and anyone given **Members Hub: Course spaces** in Hub Access (closed by default).
- Course leads can also answer in their course's Ask the Pharma.

**Ask the Pharma (MPharm & PharmSci)**
- **Students ask; pharmacists, the committee and course leads answer.** Every member and professional can read everything. The feed is like a social feed (newest first, with the best answer previewed under each question); tapping a question opens it beside the feed (or full screen on a phone).
- **Asking:** a topic is required (Pharmacology, Clinical & therapeutics, Calculations, Pharmaceutics, Law & ethics, Placements & foundation year, OSCEs & exams, Careers, Other). While someone types, **"Already asked?"** suggests similar questions. Drafts are kept in the browser. **Ask anonymously** hides the name from students and professionals; the committee can still see it, for safety.
- **Answering:** active professionals in the *pharmacist* category, the Executive and Supporting Committee, the president and the course's leads. Answers can carry a source link (BNF, NICE...). The asker can add follow-ups.
- **Making it useful:** *Me too* (I want this answered too, also follows it), *Follow* (a red badge on the course tile, the Ask tab and the Following filter when there's a new answer), *Helpful* on answers, *This solved it* (the asker marks the answer, shown as Solved), and **Verified** (a pharmacist or the committee checks an answer; editing removes it). Filters: All, Unanswered, Answered, Following, Mine; topic; sort by newest, recent activity, most "me too" or oldest. A "N new questions" pill appears when others post.
- **For answerers:** "You answer here as Pharmacist" with **Answer the oldest first**, which opens the unanswered queue oldest first. A **Most helpful** list credits the people answering, and the header shows how many questions are answered and the typical time to a first answer.
- **Safety and moderation:** every question and answer has a ... menu: Report (unsafe or wrong, patient details, unkind, spam), and for the committee Pin, Close to new answers, Hide (with a reason the asker sees), Show again and Delete. Reports appear at the top of the right-hand panel for the committee. People can edit or delete their own posts. A note under the ask box and in the panel says it is for learning, not personal medical advice.
- **Enforced in the database:** everything goes through `ask_*` functions (no direct table access), which check who can see names, who can answer, verify and moderate, cap posting (6 questions or 30 answers an hour), and keep hidden posts visible only to their author and the committee.
- **Changing who can answer:** `hub_courses.ask_pro_categories` for the course (`{pharmacist}` for Pharmacy; set it to `null` to let any active professional answer). Topics are `hub_courses.ask_topics`. To give another course its own Ask, add `'ask'` to its `features` and set `ask_title`.

**Privacy:** the privacy notice has a new row for Ask the Pharma and course leads/reps, and a retention row. Its version number was *not* changed.

## 188. New course line-up, hub news feed with likes and comments, cookies on by default, shorter mobile pages (migration 137)

**One-off setup:** run `db/migrations/137-course-lineup-and-hub-news-feed.sql` in the Supabase SQL Editor after 136 (safe to run again).

**Courses** (hub tiles, sign-up and resource course lists)
- BMBS Medicine, MPharm & BSc PharmSci, BSc Biomed Stream, BSc Nursing & Midwifery (one space; Midwifery's leads and reps move into it), BSc Psychology (replaces Dental Hygiene and Therapy), BSc Diagnostic Radiography.
- **Other healthcare courses** (Occupational Therapy and any course that isn't one of the above) sits in its own row under the main tiles. `hub_courses.section` is `main` or `other`.
- "Psychology" is now a course for account requests and resources. Old rows that say Dental Hygiene and Therapy are left as they are.

**Members Hub home**
- Courses across the full width, then the shortcuts (Dashboard, Network, Perks, Resources, Events, Member of the Semester) in one row (a swipeable strip on a phone), then **News & updates**. The "All resources" panel is gone; the Resources shortcut and each course's Resources tab cover it.
- **News & updates** is a feed of the `announcements` table. Members and professionals can **like** and **comment** (600 characters, rate-limited), delete their own comments, and copy a link to a post (`member-hub.html#post-<id>`). The committee (anyone who can manage course spaces) can **post** straight from the feed (optional headline, type, pin), **pin/unpin** and **remove** posts, and delete any comment. Long posts fold with "Read more". Before 137 is run the feed shows the plain list, as before.
- **Course → People** now also lists **everyone on that course** from the Network (respecting Network visibility and access), with a Message button, search when there are lots, and **View full network**.

**Cookies:** there is no cookie banner any more. Anonymous visit counting is on for everyone by default and can be switched off on `cookies.html` (or "Cookie settings" in the footer). A browser that sends Do Not Track / Global Privacy Control is always treated as off. Anyone who said "No thanks" before stays opted out. The privacy and cookies pages describe this; the privacy version number was not changed.

**Shorter pages on a phone:** home page feature cards, the committee on About, Programmes and the selection steps on Member of the Semester are swipe decks (`data-deck` on the container, handled in `js/main.js`). Opportunities shows a short blurred peek. The News page shows the newest post in full and the rest as short rows that open on tap, six at a time. The Member of the Semester form folds behind a "Nominate someone" button on a phone. About's "Why LACMS exists" is shorter and speaks to every healthcare course.

## 189. Ask the Pharma portal (migration 138)

**One-off setup:** run `db/migrations/138-ask-the-pharma-portal.sql` in the Supabase SQL Editor after 136 (and 137, if it hasn't been run yet). It is safe to run again. Until it is run the portal still works, using the 136 functions: Home shows the numbers, topics and trending from the feed, the Library shows a short preview, and the Live page is hidden.

Ask the Pharma (Pharmacy course space → Ask the Pharma tab) is now a portal of its own with six pages, each with its own link (`member-hub.html#course/pharmacy/ask/<page>`):

- **Home**: a hero with live numbers (answered %, questions asked, typical wait, solved), an ask box that searches questions and the Library as you type, popular prompts, the next live session with a countdown, a "Happening now" activity feed (it never names students), topic tiles with counts, trending questions, Library highlights, the people answering, and a 12-week chart of questions.
- **Questions**: the feed and question view from before, restyled, with a Solved filter. Answers support light formatting (`**bold**`, `*italic*`, `- ` and `1. ` lists) with a toolbar and preview, a **Listen** button that reads an answer aloud, and a burst of confetti when an asker marks the answer that solved it.
- **Library** (`/library`): every answer that a pharmacist verified or that the asker marked as solving it, searchable and by topic, with **Study as flashcards** (`/study`): flip cards, "Got it" / "Review again", keyboard and swipe, progress kept in the browser.
- **Experts** (`/experts`): everyone who answers, with answers, verified, solved and helpful counts and the photo from their Network profile. People who answer can write a short **expert profile** (headline, up to 6 topics, intro, office hours).
- **Live** (`/live`): live Q&As and clinics. The committee and anyone who answers can schedule, edit and remove sessions; members tap **I'm going** and download a calendar file. Sessions show for 30 days after they finish.
- **My desk** (`/desk`): your numbers, what you follow, your questions, and for answerers the oldest unanswered questions; for the committee, reports to review.

**The Ask sheet** replaces the old inline box: templates to start from, a question coach (detail, context, a clear question, a topic), similar questions already asked, and a **patient-details check** that spots things like NHS numbers, dates of birth, "Mrs Smith" or ward and bed numbers and asks the person to confirm nobody can be identified before posting.

Keyboard: `/` opens search, `n` opens the Ask sheet. Styles are in `css/ask-pharma.css`; the old Ask styles were removed from `css/course-hub.css`.

**Privacy:** the Ask the Pharma rows in the privacy notice now mention expert profiles, live sessions and "I'm going", and that flashcard progress stays in the browser. Its version number was *not* changed.

## 190. The email system: target any course, year, role or person; event tickets; meeting invitations (migration 139)

Dashboard → **Email** is now a full email system. Anyone with the Email tile (and the president) can use it.

**One-off setup (about 10 minutes)**

1. **Database:** run `db/migrations/139-email-system.sql` in the Supabase SQL Editor (safe to run again). Until it is run, the Email section shows a short "one step to switch on" note instead.
2. **Sending:** Supabase → Edge Functions → Deploy a new function named exactly `send-campaign`, paste `supabase/functions/send-campaign/index.ts`, Deploy. It uses the `RESEND_API_KEY` and `RESEND_FROM_EMAIL` secrets you already have. Optional secret: `SITE_URL` (defaults to `https://lincolnacms.uk`).
3. **Tracking and one-click unsubscribe:** deploy a second function named exactly `email-hooks` from `supabase/functions/email-hooks/index.ts`, and in its settings switch **Verify JWT off** (Resend and email apps call it without a login; it checks Resend's signature itself).
4. **Delivery tracking (opens, clicks, bounces):** in Resend → Webhooks → Add endpoint: `https://<your-project>.supabase.co/functions/v1/email-hooks`, events *email.delivered, email.opened, email.clicked, email.bounced, email.complained, email.failed*. Copy its signing secret (`whsec_…`) into a Supabase secret named `RESEND_WEBHOOK_SECRET`. In Resend → Domains → your domain, switch on **open tracking** and **click tracking**. Without this step everything still sends; the Sent list just shows "Sent" rather than opened/clicked.
5. **Scheduled sends (recommended):** scheduled emails also go out whenever anyone opens the Email section after their time, but to send them on time without that, add a Supabase Cron job (Integrations → Cron → Create job, every minute, type "Edge Function" → `send-campaign`, method POST, body `{"action":"cron"}`, add the header `x-cron-secret: <a long random text>` and keep the Authorization header Supabase fills in), and put the same random text in a secret named `EMAIL_CRON_SECRET`.
6. Optional: redeploy `send-account-email` and `send-member-email`. A fix in this change makes their fonts and buttons display properly in every email app (a quote mark was ending the style early).

**Writing an email** is a guided set of steps, shown along the top. Each step says what it still needs before **Next** works, **Back** never loses anything, and you can jump back to any finished step (or tap the summary line above each step). The email is kept in your browser as you go, and **Save draft** puts it in the database for the rest of the committee.

1. **Type.** A *message*, an *event ticket* or a *meeting invitation*, then **Start from** one of the templates for that kind (or the committee's own saved ones). Some templates choose the usual people for you, for example *Committee notice* picks the whole committee and *A message for one course* opens the course list.
2. **Recipients.** Five tabs, and you can mix them (nobody gets it twice):
   - **Everyone:** every member, general members (not committee), sixth-formers, people listed but not signed in yet.
   - **By course:** **every course is its own option** (Medicine, Pharmacy, Biomed, Nursing & Midwifery…, from the Members Hub course spaces) with how many people are on it, year by year. Pick one or several, and optionally only some **years** (these apply to the courses only, so "Pharmacy Year 2 + the Supporting Committee" works).
   - **Committee:** whole committee, Executive Committee, Supporting Committee, course leads, course reps.
   - **Specific people:** search by name or email, or **paste addresses** (anyone, e.g. guest speakers; "Name <email>" works).
   - **More groups:** professionals (by kind), Sankofa, Member of the Semester, event registrants and guests, account requests, and people from an earlier email.
   Below the tabs: the total, everything chosen (tap × to remove), **Narrow it down** (only some courses, years or committee / not committee, across everything), and **See everyone on the list** to untick anyone. People who unsubscribed or bounced are left out automatically and counted.
3. **Event / Meeting** (tickets and meetings only). Tickets: event (pick from the Events page or type), date and times (UK time), venue, address, ticket type (Exclusive invitation, VIP…), admits, dress code, notes. Meetings: name, link (Teams / Zoom / Meet detected), date and time, meeting ID, passcode, notes. A calendar invitation is attached (Gmail and Outlook show "Add to calendar").
4. **Write.** The From name (LACMS, LACMS Events…), subject, preview text, and a toolbar for bold, headings, lists, links, gold buttons, notes and lines, with the **live preview** beside it. Fill-ins: `{first_name}`, `{name}`, `{course}`, `{year}`, `{event}`, `{date}`, `{time}`, `{ticket_code}`, `{meeting_link}`, and `{details}` to place the ticket or meeting box. **Save as a template** for the committee.
5. **Check & send.** Everything on one page with a **Change** link for each part, the preview as any chosen person on a computer or phone, **send yourself a test** (plus up to two more addresses), then **send now** or **send later** (with quick picks like Tomorrow 9am). It checks for missing details, `[square brackets]` left to fill in, past dates and big sends, then asks you to confirm.

**Essential** (tick box): account, membership, safety or an event the person is attending. Goes to people who unsubscribed too, with no unsubscribe link. Not for news.

**Drafts & scheduled:** drafts are saved in the database, so any committee member can pick them up. Scheduled emails can be opened (which pauses them), sent now or unscheduled.

**Sent:** every email with sent / opened / clicked / came (tickets) bars. Open one to see each person's status, filter (opened, not opened, clicked, failed, checked in…), search, **retry the failed ones**, **email these people again** (everyone, only those who didn't open it, only those who came…), **reuse the email**, **download a CSV**. Meetings: **change the time or link** (updates the entry already in people's calendars) or **cancel the meeting** (removes it from their calendars). Emails sent before this change are under "Earlier emails".

**Tickets at the door:** each person gets their own code (like `K7QM-29XD`, no look-alike letters) and QR code, and a ticket page (`ticket.html`) with Add to calendar and Print. Scan the QR with any phone camera while signed in with the Email or Events tile and a big **Check in** button appears; a second scan says "Already used". Or type the code in Sent → the email → Door. **Send this ticket to more people** adds people to the same door list. People who already have a ticket for the same event are left out of a new ticket email unless you choose otherwise.

**Unsubscribes:** every update has an unsubscribe link (`unsubscribe.html`, nothing happens until they press the button) and the one-click Unsubscribe header Gmail and Yahoo require for bulk senders. Bounces and spam complaints are added automatically. The Unsubscribes tab lists everyone, lets you take someone off by hand, or allow emails again if they ask. Switching updates back on in My data & privacy clears an email unsubscribe too.

**How it works:** `email_campaigns` (one row per email) and `email_recipients` (one per person: status, Resend id, delivered/opened/clicked/bounced, ticket code, check-in). `send-campaign` sends on the server in batches of 50 (singly, about 8 a second, when there is a calendar attachment), so closing the page doesn't stop it; very long lists carry on in the next call. It never sends the same email twice (claimed rows plus Resend idempotency keys). Up to 2,000 people per email.

**Privacy:** the "We email you" row, the Emails section and the retention table in the privacy notice now cover opens and clicks, tickets and check-ins, meeting invitations and unsubscribes. Its version number was *not* changed.

## 191. Event photo albums (migration 146)

Every event on the Events page can now have its own photo album. The main Gallery stays as it is, and photos added to an event also join the Gallery slideshow unless you untick that.

**Set up (once):** Supabase → SQL Editor → New query, paste `db/migrations/146-event-photo-albums.sql`, Run. It creates the `event_photos` table, the public `event-photos` storage bucket and their permissions. Safe to run again. Until it has been run, the Events page and Gallery simply work as before.

**Who can add photos:** anyone with the **Events** or the **Gallery** section in Hub Access (president and Executive Committee by default).

**Adding photos:** on the Events page, signed in, every event has an **Add photos** button (it says **Manage photos** once there are some; it's also in the calendar's event pop-up). That opens the event's album (`event-album.html?event=<slug>`). Drop photos onto the box (or anywhere on the page), or click it to choose, as many as you like. Each photo is resized in your browser (up to 2560px, plus a small 800px version for cards), has its location and camera data removed, and uploads three at a time with a progress list. Failed ones can be retried. Tick or untick **Also show them in the main Gallery** before uploading. iPhone HEIC photos upload from Safari; on other browsers, share them as JPEG first.

**Edit album:** select photos to **Hide**, **Show**, **Delete**, **Add to Gallery** or **Remove from Gallery**. The star makes a photo the **cover** (shown first on the event card). Drag photos, or use the arrows, to change the order (saved automatically). Open a photo to write a caption.

**What visitors see:**
- **Events page:** an event with photos shows a preview on its card. It changes photo every 3 seconds (cover first, then the album order, up to 6 photos), pauses while hovered or off screen, and opens the album when clicked.
- **Album page:** all the photos in a grid that keeps each photo's shape, a full-screen viewer (arrows, swipe, keyboard, a 3-second slideshow, download, share a link to a single photo), and links to other event albums.
- **Gallery:** a new **Event albums** section, and album photos in the slideshow.

Hiding or deleting an event hides its album too. Deleting an event removes its album entries; the files stay in the `event-photos` bucket under the event's id folder and can be deleted there.

## 192. News as an Instagram-style feed (migration 147)

The News page (`news.html`) is now laid out like the LACMS Instagram profile: a header with the crest, bio and post/like/comment counts, **story highlights**, and the posts in a **Feed**, a **Grid** or **Reels** view. Everything you upload is your own copy, so nothing depends on Instagram's API.

**Set up (once):** Supabase → SQL Editor → New query, paste `db/migrations/147-news-instagram-feed.sql`, Run. It adds the new post fields, the `news_media`, `news_highlights` and `news_highlight_items` tables, the public `news-media` storage bucket, Instagram comments, and a Hub Access feature. Safe to run again. Until it has been run, the page shows the existing posts and the committee sees a note asking for the migration.

**Who can post:** the president, plus anyone with **News feed: post and edit** in Hub Access (Executive Committee by default). Sign in and open the News page: you get **New post** and **New highlight** buttons, a ⋯ menu on every post and a pencil on every highlight.

**Adding a post (including old ones):**
- Drop in photos and videos (up to 20, in order; drag or use the arrows to reorder). Each photo can have alt text. Pick the shape: Square 1:1, Portrait 4:5, Landscape 1.91:1 or Reel 9:16 (it guesses from the first photo).
- **Date posted** sets the date the post shows. Use the original Instagram date for older posts; they slot into the feed in the right place and don't count as "new" in members' notification bell. A future date schedules the post: it appears automatically at that time.
- **Instagram details:** link to the Instagram post, how many likes it had there (added to likes from the website), location, collaborators (shown as "lincolnacms and …"), a related event, and an optional headline.
- Options: show on the website (untick to keep it as a hidden draft), pin to the top, allow comments, hide the like count.
- **Save and add another** keeps the window open, for adding lots of old posts in one go.
- Photos are resized in your browser (1440px, plus a 640px thumbnail) and lose their location/camera data. Videos upload as they are, up to 50 MB; a still frame becomes the thumbnail.

**Copying comments over from Instagram:** ⋯ → **Copy comments from Instagram** (or the button in the open post). Add them one at a time (username, comment, date, likes, which comment it replies to) or **Paste many**: one per line as `username: comment`, start a line with `>` to make it a reply to the one above, and add `· 3 likes` at the end for likes. Text copied straight from Instagram on a computer also works. You see a preview before adding. Comments copied from Instagram are shown to everyone (they're already public there) with a small Instagram mark; comments written on the website stay visible to signed-in members only, as before. The committee can delete any comment.

**Story highlights:** **New highlight** → name, stories (photos/videos, each with the date it was posted, an optional caption and an optional link sticker), order, and a cover (upload one or star a story). The pencil on a highlight edits it, moves it left/right, hides or deletes it. Visitors tap a circle to watch: tap or arrow keys to move, hold or space to pause, swipe down or Esc to close, swipe sideways for the next highlight. Watched highlights lose their coloured ring.

**For everyone:** carousels (swipe, arrows, dots, "2/5"), videos that play muted on screen (tap for sound), double-tap to like (members), share links straight to a post (`news.html?post=<id>`) or highlight (`?highlight=<id>`), #hashtags that filter the feed, search, and year filters.

**Pin / hide / delete:** from the ⋯ menu. Deleting a post also deletes its files, likes and comments; Hide is the reversible option.

## 193. Import posts from Instagram, with a daily refresh of likes and comments (migration 148)

On the News page, committee members get **Import from Instagram**. Paste the link to any post or reel from **@lincolnacms** and it brings over every photo and video (carousels too), the caption, the date it was posted, its likes, and every comment and reply. **Import all missing posts** brings over everything on the account that isn't on the website yet, newest first. After that, each imported post refreshes about once a day: likes, comments (new ones added, deleted ones removed) and the caption (switch that off per post in Edit post if you've changed the caption here).

**If a post is deleted or archived on Instagram, it stays on the website** with its photos and comments. The committee sees a "Not on Instagram" mark on it and a note at the top of the page; remove it yourself from the ⋯ menu if you want to.

It uses the official Instagram API with our own account, so nothing is scraped and nobody's password is stored.

**Set up (once):**
1. **Professional account:** in the Instagram app, signed in as @lincolnacms: Settings → Account type and tools → Switch to professional account (Business or Creator). Skip if it already is.
2. **Meta developer app:** at developers.facebook.com → My Apps → Create app, choose the use case for managing messaging and content on Instagram (Business type). In the app open **Instagram → API setup with Instagram login**, under **Generate access tokens** add the @lincolnacms account (log in as it), and press **Generate token**. The permissions it needs are `instagram_business_basic` and `instagram_business_manage_comments` (comments' usernames need the second). The app can stay in Development mode because it only reads our own account.
   *Newer Meta dashboards (Dec 2026):* the page is **Use cases → Customise → API setup with Unified login**. It asks you to attach a **business portfolio** (create a free one, e.g. "Lincoln ACMS"), add the account as an **Instagram Tester** (App roles; accept the invite in Instagram), and create a **configuration** in Step 1 before **Generate token** works. That gives an `EAA…` token that never expires; the importer accepts it as well as the older `IGAA…` tokens. If connecting says it can't tell which account the token is for, also type the account id shown under lincolnacms (starts 1784).
3. **Database:** Supabase → Database → Extensions: turn on **pg_cron** and **pg_net**. Then SQL Editor → paste `db/migrations/148-instagram-import.sql` → Run (safe to run again; if it says the extensions are missing, turn them on and run it again).
4. **Edge Function:** Supabase → Edge Functions → Deploy a new function, name it exactly **instagram-sync**, paste `supabase/functions/instagram-sync/index.ts`, Deploy. Then in its settings turn **OFF "Enforce JWT verification"** (the hourly job has no login; the function checks every caller itself). No secrets to add.
5. **Connect:** News page → Import from Instagram → paste the token → Connect Instagram. The token is kept privately in the database (only the Edge Function can read it) and renews itself every week, so it doesn't expire while the refresh keeps running. If it ever stops working (for example the account password was changed), the window says so: generate a new token and paste it again.

**The daily refresh** is an hourly job (`lacms-instagram-sync` in pg_cron) that refreshes the posts that haven't been updated in the last 20 hours, so every post is refreshed about once a day however many there are. Turn it off or on with the switch in the window; **Refresh now** runs it straight away; each post's ⋯ menu also has **Refresh from Instagram now**. The window shows when it last ran and any problem.

**What Instagram doesn't share** (add these by hand in Edit post if you want them): location, collaborators and story highlights (Instagram's API only shares stories while they're live, so highlights stay manual). A video with licensed music, or over 50 MB, comes over as its preview image. Imported comments appear with an Instagram mark and are public, like the ones you copy over by hand; comments written on the website stay members-only.

**Page token renewal (every ~90 days).** A Facebook Page token never expires, but Meta stops sharing data 90 days after it was made ("Data access expires" in the Access Token Debugger). The website reads that date every hour and, three weeks before, shows a "Renew the Instagram connection" warning on the News page with the steps: Graph API Explorer → Generate Access Token → Extend in the Access Token Tool → `me/accounts?fields=name,access_token` → copy the Page's token → Disconnect and connect again with account id 17841432027740722. Posts already on the website are never affected.

**Videos that only play on Instagram.** Instagram doesn't hand out the video file for reels with licensed music (Meta omits `media_url`), so only the cover image comes over and the post shows "Play on Instagram". Photo posts with music: the API never gives the music, so it can't be copied.

## 194. Story highlights from Instagram (migration 149)

Instagram's API doesn't share highlights, and only shares a story for the 24 hours it's live. So highlights come onto the News page two ways, both from **Import stories** (on the News page manage bar, or **Import stories from Instagram** inside any highlight):

1. **Saved automatically** (new stories): run `db/migrations/149-news-story-archive.sql` in the Supabase SQL Editor, and redeploy `supabase/functions/instagram-sync/index.ts` (paste it in again). After that, the hourly job saves every live story from @lincolnacms (photo or video, with its date) into a private archive. Pick them into a highlight any time later.
2. **From Instagram's download** (older stories): in Instagram, Settings → Accounts Centre → Your information and permissions → Download your information → Download or transfer information → lincolnacms → Some of your information → tick **Stories** → Download to device, All time, **JSON**, High quality. When Instagram emails, download the .zip and choose it in Import stories (or unzip it and choose the folder). Every story shows with its real date and time, grouped by month (and by highlight, if Instagram includes a highlights list). The .zip is read in the browser piece by piece and never uploaded whole; only the stories you pick are uploaded.

**If new stories aren't being saved:** open **Import from Instagram** on the News page and look at the **Stories** section. It says when the website last checked, how many stories were live, and what's wrong if anything is. The usual fix is to turn on **pg_cron** and **pg_net** (Database → Extensions), then run `db/migrations/153-instagram-sync-health.sql`. That (re)schedules the hourly job, which never got scheduled if the extensions were switched on after 148 was run. **Check for new stories now** saves whatever is live straight away and shows Instagram's exact error if it refuses.

Pick stories, then **Make a highlight** (or **Add**): they go into the highlight editor in date order with their dates filled in, ready for a name, cover and captions before saving.


## 195. Instagram on each event, and an article for every event (migration 150)

Every event's page (`event-album.html?event=<slug>`, opened from its card on the Events page) now has three parts: **the story** (an article), **the photos** (the album, as before) and **From Instagram** (the posts and stories from the event).

**Set up (once):** Supabase → SQL Editor → New query, paste `db/migrations/150-event-instagram-and-articles.sql`, Run. Safe to run again. It needs 146 (albums) and 147 (News feed); 149 (story archive) is optional but lets you pick stories that were saved automatically. Until it has been run, event pages and the Events page work as before.

**Who can do it:** anyone with the **Events**, **Gallery** or **News feed** section in Hub Access (president and Executive Committee by default).

### Instagram posts and stories on an event
On the event page, signed in, press **Attach from Instagram**. Three tabs:
- **Posts:** everything on the News page. Posts tagged with the event, or posted from three weeks before to two weeks after it, are listed first. Paste an Instagram link to import a post that isn't on News yet (uses the importer from section 193) and it's selected for you.
- **Stories:** stories saved automatically from Instagram (section 194) and the stories in News highlights, grouped by day around the event's dates (**Show every date** for the rest).
- **From your phone:** photos and videos (up to 50 MB), for example stories saved from Instagram's archive. Check the time each one was posted, since it decides where it goes.

Pick as many as you like across the tabs and press **Attach**. Each one is sorted into **the build-up**, **on the day** or **afterwards** from its date and the event's date (or choose one part for all of them). Stories are copied into the event's own folder, so deleting the original highlight or saved story doesn't break the event. Posts stay linked to News: hiding or deleting a post there takes it off the event too.

**Manage** lets you move an item to another part, change the order, add a short note (shown on the story or under the post), hide it, or take it off the event.

Visitors see the three parts as a timeline with a filter (All, Build-up, On the day, After). Stories play full screen like Instagram (tap or arrow keys to move, hold or space to pause, swipe down or Esc to close, sound on/off, **Watch all** for a whole part). Posts open with the carousel, caption, likes and links to Instagram and to the comments on News.

### The article
On the event page the committee sees **Write the story of this event** (or **Continue the draft**). It opens `event-story.html?event=<slug>` with the editor on the page, looking the same as readers will see it:
- A cover photo (from the album or uploaded), headline, standfirst and byline.
- Three chapters, **The build-up**, **On the day** and **Afterwards** (rename them if you like), each made of blocks: text, heading, pull quote, list, photo (normal, wide or full width), a row of 2 to 4 photos, an Instagram post or story attached to the event, key numbers, a timeline moment (time, title, text), a callout and a divider.
- **+** adds a block (or type **/** on an empty line). The **⋮** menu on a block moves it up or down or to another chapter, turns text into a heading, quote or callout, duplicates or deletes it (with Undo).
- Select text for **bold**, *italic* and links, or use Ctrl/Cmd + B, I, K. Enter starts a new paragraph, Shift+Enter a new line. Pasting brings in plain text and blank lines become new paragraphs.
- **Lay it out for me** (on a new article) sets up all three chapters from what the event already has: the album cover, a row of photos, the attached Instagram posts and stories in the right chapters, a timeline for the day and key numbers, ready for your words. Empty blocks are never shown to readers.

**Saving and publishing:** the draft saves itself as you type (and keeps a copy on your device if the connection drops; you're offered it back next time). Nothing is public until you press **Publish**. After that, edits stay in the draft (the bar says **Live · unpublished changes**) until you press **Publish changes**. If two people edit at once, the second save asks whose version to keep instead of silently overwriting. **Preview** shows exactly what readers will see. **History** keeps every published version (the last 40) to preview or bring back as the draft. The ⋮ menu has **Unpublish** and **Delete this story**.

**What readers see:** a long-read with the cover, a reading-progress bar, a chapter bar that follows them down the page, photos that open full screen, numbers that count up, the day's timeline, and the Instagram posts and stories playing in place. The event page shows a card for it with the reading time, and the event's card on the Events page gets **Read the story** and an Instagram chip with the number of stories and posts.

## 196. Event pages for the Unity Cup and the Winter Social (migration 151)

The Unity Cup and the Winter Social each had an event-day portal. Their cards on the Events page now open their **event page** (`event-album.html?event=unity-cup` and `?event=winter-social`), like every other event: photos, Instagram posts and stories, and the article, all added in the usual way (sections 191 and 195). A small **Go to portal** link stays on the card.

At the top of each of these event pages is a banner with the main numbers and highlights from the day (Unity Cup: champions, matches, goals, Player of the Tournament and Golden Boot; Winter Social: the treasure hunt winner, hunt stops, prizes, charities and what happened on the night) and a big **Open the full … portal** button. The page's "On this page" links also get an **Event-day portal** link.

**Set up (once):** Supabase → SQL Editor → New query, paste `db/migrations/151-portal-event-pages.sql`, Run. It adds a site_events row for each event that isn't in the table yet (an event the committee already added under another slug is found by name and left alone). Safe to run again. Until it's run, the card's photo still opens the portal, and the event page shows the banner with a note that photos are on their way.

**Changing the numbers:** the banner reads the saved results, `js/unity-results-data.js` and `js/winter-recap-data.js` (fill in `raised` there once the charity totals are confirmed and they appear on the banner). The wording, the fallback numbers and the portal links live in `js/event-portal-data.js`, which is also where a future event with a portal is added.

## 197. Likes and comments on Gallery photos (migration 152)

Every photo in the **Gallery** slideshow and in each **event album** now has a like button and comments.

**Who can do what:**
- **Everyone** sees how many likes and comments a photo has.
- **LACMS members** (signed in with a members account) can like a photo (the heart, or double-tap / double-click the photo), see who liked it, read the comments, comment, edit or delete their own comments, and report someone else's. Names stay inside the society: a visitor who isn't signed in sees only the numbers and a **Log in** button that brings them back to the same photo.
- **Moderators** (the president, the Executive Committee, and anyone with the **Gallery** or **Events** dashboard section in Hub Access) can **Hide**, **Restore** or **Delete** any comment from the comment's ⋯ menu, and see how many times it was reported.
- A comment **reported by 3 different members** is hidden straight away until a moderator restores or deletes it. The person who wrote it still sees it, marked as hidden.
- Comments are 1-500 characters. Each person can post at most 5 a minute and 100 a day, and can't post the same comment on a photo twice within two minutes.
- When a photo, an event or a member account is deleted, its likes and comments go with it.

**Where:** on the Gallery page the heart and comment buttons sit under the photo; opening the comments pauses the slideshow, and each photo now has its own link (`gallery.html#photo-g-…` or `#photo-e-…`). Event-album photos show their caption and a **From <event>** link. In an event album, each tile shows its like and comment count, and the full-screen viewer has the buttons under the photo with the comments in a side panel (a sheet on phones). Keyboard: **L** likes, **C** opens the comments, **Esc** closes them. An event photo that's also in the main Gallery has the same likes and comments in both places.

**Set up (once):** Supabase → SQL Editor → New query, paste `db/migrations/152-gallery-photo-likes-comments.sql`, Run. Needs migrations 029/030 and 146. Safe to run again. Until it has been run, the Gallery and albums work exactly as before and the buttons stay hidden.
