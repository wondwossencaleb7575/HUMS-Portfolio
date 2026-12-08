# HUMS website upgrade — read me first

This package contains only **new and changed files**. Extract it at the root of the
existing project (the folder with `index.html`), allowing it to overwrite files.
Nothing in the original project needs to be deleted. All original photographs are
untouched; optimized copies live in `media/`.

---

## 1. Before you deploy — required actions

### 1.1 Rotate the database password (urgent, independent of this upgrade)
An earlier commit (`faf8606`, file `admin.js`) contains the Supabase **database
password** inside a `postgresql://` connection string. It has been removed from the
new files, but it is still in the Git history on GitHub.

Supabase → Project Settings → Database → **Reset database password**.

### 1.2 Confirm which Supabase project is live
The original files pointed at **two different projects**:

| File (original) | Project |
|---|---|
| `script.js` (public pages) | `aevxykavypcuympffdpz` |
| `admin.js` (dashboard) | `kuauxjiblcvmkzmpwwam` (changed most recently, in commits `faf8606`/`ec6c26d`) |

So edits made in the dashboard may never have reached the public pages. Both now
read one file, **`config.js`**, which is set to `kuauxjiblcvmkzmpwwam`. If the live
content is in the other project, change the two values in `config.js` (and the
`preconnect` line in each HTML `<head>`). Only the public *publishable/anon* key
belongs there.

### 1.3 Run the database migration
1. Supabase → Database → Backups: make sure a recent backup exists.
2. `multi_admin_migration.sql` must already have been run (it has, if the
   multi-admin dashboard works today).
3. Supabase → SQL Editor → New query → paste **`website_upgrade_migration.sql`** → Run.
   It is one transaction (all or nothing), never deletes data and is safe to re-run.

It adds: the contact-form inbox (`contact_messages` + `submit_contact_message()`),
the activity log (`audit_log`), the `site-media` upload bucket with
administrator-only write rules, `staff.is_visible`, `program_lists.image_url`, five
new editable text entries (pre-filled with the text the site already shows), and
fixes Bontu Tesfaye's photo filename (`unkown.jpg` → `bontu.jpg`).

If the site shows no data and the browser console says *permission denied for table …*, the project was created after Supabase stopped granting table access automatically: run **`supabase_grants_fix.sql`** (already included in `schema.sql` and the migration).

The new site also works **before** the migration is run (tested): the dashboard
shows a notice, and the contact form tells visitors to email or phone instead.

### 1.4 Supabase settings (recommended)
- Authentication → Providers → Email → turn **off “Allow new users to sign up”**.
  Administrators are created by hand, so public sign-up is not needed. (Non-admin
  logins can't change anything thanks to the security rules, but there is no reason
  to allow them.)
- Review the **Administrators** tab: the first run of `multi_admin_migration.sql`
  made *every* login that existed at the time an administrator.

### 1.5 Set the website address (once the domain is known)
- `sitemap.xml`: done for https://hu-model-school.buildwitheagle.com.et. When you publish a new news article, add a `<url>` line for `article.html?id=N` (and update `news.html`'s `<lastmod>`).
- `robots.txt`: done — points search engines at the sitemap.
- Social-share previews work best with absolute addresses: in each page's `<head>`,
  change `content="media/brand/og-image.jpg"` to the full address.

---

## 2. Please review — content conflicts found (not changed silently)

1. **Phone number.** `+251 913 8827 932` has 10 digits after `+251` (Ethiopian mobile
   numbers normally have 9). The old dashboard placeholder showed `+251 913 827 932`.
   The old `script.js` also *forced* the 10-digit number, ignoring the dashboard.
   That override is gone: the site now shows whatever is saved in the dashboard
   (Branding & contact).
2. **Grade structure.** The program list says *Grades 1–6 (Primary)* and *Grades 7–12
   (Secondary)*. Staff titles and enrolment figures use *1–8* and *9–12*. The
   history says 7–8 are taught in English and 9–12 is secondary school. The site
   shows the program list as stored, and the Academics page sets out 1–6 / 7–8 / 9–12
   following the history text. The 7–12 description also mentions “upper primary”.
3. **About page subtitle.** “Currently the school is providing three to four
   programs” doesn't match the four programs listed. It now reads: “The programs
   Haramaya University Model School currently provides, from early childhood care
   to secondary school.”
4. **Staff photos and titles.** Mulugeta Gudissa's photo file is `abdela.jpg`, and
   Gizachew Tadesse's is `getachew.jpg`. Please check these are the right people.
   Yared Shimelis and Tamru Wogi were hidden by the old code and their photo files
   (`yared.jpg`, `Tamru.jpg`) don't exist. They stay hidden, and can be shown from
   Staff directory once photos are added. There are two “Social Science(s) Dept. Head”
   and two “Natural Science(s) Dept. Head” entries. If these are per grade level,
   adding it to the title would help.
5. **Map.** The location uses the coordinates from the old map embed (9.4114,
   42.0338). Please confirm they point at the school.
6. **Director's message** is kept word for word (including “It is Founded within the
   walls…”). It can be edited under Home page if you'd like the grammar polished.
7. The contact email is a personal Gmail address. You may prefer an official address.

---

## 3. What was added that isn't from the database
- Home page **“Beyond the classroom”** photos (`malefootball.jpg`,
  `femalefootball.jpg`, `farm.jpg`, `allteachers.jpg`). They are existing school
  photos with captions taken from the existing news stories and gallery. They are
  in `index.html`, not the dashboard.
- `media/brand/` (logo mark, favicons, social-share image) is generated from the
  existing logo and `excellence.jpg`. No stock or invented imagery is used.
- `media/*.webp` are resized copies of the original photos (640/1280/1920 px). The
  site falls back to the original `.jpg` automatically.

---

## 4. Deploying (when you decide to)
1. Extract this ZIP over the project root, then `git add -A && git commit`.
2. Do steps 1.1–1.3 above. Run the migration **before or right after** pushing.
3. Push to the branch Vercel deploys from. `vercel.json` only adds security and
   caching headers (no build step, no URL changes).
4. After deploying, check: home page loads with figures; News → open a story; Staff;
   send a test message on Contact → it appears in the dashboard under **Messages**;
   in the dashboard, upload a photo in Photo galleries and confirm it shows on the
   home page.

## 5. Dashboard quick facts
- Address: `/admin.html`. Sign-in lasts until the browser tab is closed, or 60
  minutes without activity.
- Built-in **Help guide** tab for non-technical staff.
- Images uploaded from the dashboard are resized to ≤2000 px and compressed
  (≤5 MB) in the browser before upload.
