-- ============================================================================
--  HUMS website — 2026 WEBSITE UPGRADE MIGRATION
--
--  Run this ONCE on your existing database, AFTER multi_admin_migration.sql:
--    Supabase Dashboard → SQL Editor → New query → paste this whole file → Run
--
--  What it does (nothing is deleted, every existing record is kept):
--    1. Adds a few new editable text entries (hero subtitle, office hours,
--       academic section texts) — filled with the text the site already shows.
--    2. Staff: adds a "Show on website" switch (is_visible). Yared Shimelis and
--       Tamru Wogi were already hidden by the old website code, so they start
--       hidden here too — nobody is deleted. Fixes Bontu Tesfaye's photo
--       filename ("unkown.jpg" → "bontu.jpg", which the old code forced anyway).
--    3. Programs: adds an optional photo (image_url) for each program.
--    4. Contact form: a private inbox table (contact_messages). Visitors can only
--       SEND through a checked, rate-limited function; only administrators can
--       READ messages.
--    5. Activity log (audit_log): records who changed which content and when,
--       so the dashboard can show "recent changes". Written automatically.
--    6. Image uploads: a public "site-media" storage bucket that only
--       administrators can upload to (max 5 MB; JPEG, PNG, WebP or GIF only).
--    7. Grants the website's public key the table access it needs (newer
--       Supabase projects no longer do this automatically).
--
--  The whole script is one transaction: if anything fails, NOTHING is changed.
--  Re-running it later is safe.
-- ============================================================================
begin;

-- 0. Pre-flight: the administrator system from multi_admin_migration.sql must exist.
do $pre$
begin
  if to_regprocedure('public.is_admin()') is null or to_regclass('public.admins') is null then
    raise exception 'Run multi_admin_migration.sql first (public.admins / public.is_admin() not found). Nothing was changed.';
  end if;
end
$pre$;

-- ─────────────────────────────────────────────────────────────────────────────
--  1. NEW EDITABLE TEXT ENTRIES (existing entries are never overwritten)
-- ─────────────────────────────────────────────────────────────────────────────
insert into public.site_content (key, value) values
  ('hero_subtitle', 'Shaping bright futures with a commitment to academic rigor, character development, and community values.'),
  ('contact_hours', 'Monday – Friday: 8:00 AM – 5:00 PM
Saturday: 8:00 AM – 1:00 PM'),
  ('academics_daycare_text', 'Our daycare program provides professional, attentive care for the youngest members of our community. With trained caregivers and age-appropriate activities, we ensure every child feels safe, stimulated, and cherished.'),
  ('academics_kg_text', 'Our KG program offers a bilingual, play-integrated curriculum that lays a strong foundation for lifelong learning. Students are introduced to reading, writing, counting, creative arts, and social interaction in a warm and supportive classroom setting.'),
  ('academics_grades_text', 'Our primary and secondary sections combine academic rigour with extracurricular enrichment. Students advance through a structured curriculum with increasing specialisation, culminating in Grade 12 national examinations.')
on conflict (key) do nothing;

-- ─────────────────────────────────────────────────────────────────────────────
--  2. STAFF — "show on website" switch + photo filename fix
-- ─────────────────────────────────────────────────────────────────────────────
do $staff$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'staff' and column_name = 'is_visible') then
    alter table public.staff add column is_visible boolean not null default true;
    -- These two were hidden by hard-coded rules in the old script.js; keep them hidden (not deleted).
    update public.staff set is_visible = false where name like 'Yared%' or name like 'Tamru%';
  end if;
end
$staff$;

update public.staff set image_url = 'bontu.jpg' where name like 'Bontu%' and image_url = 'unkown.jpg';

create index if not exists staff_category_sort_idx on public.staff (category, sort_order);

-- ─────────────────────────────────────────────────────────────────────────────
--  3. PROGRAMS — optional photo per program
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.program_lists add column if not exists image_url text not null default '';
update public.program_lists set image_url = 'kids1.jpg'       where image_url = '' and program_title ilike 'daycare%';
update public.program_lists set image_url = 'kgstudents1.jpg' where image_url = '' and program_title ilike 'kindergarten%';
update public.program_lists set image_url = '4th.jpg'         where image_url = '' and program_title ilike 'grades 1%';
update public.program_lists set image_url = '10th.jpg'        where image_url = '' and program_title ilike 'grades 7%';

create index if not exists news_date_idx      on public.news (date desc, id desc);
create index if not exists galleries_sort_idx on public.galleries (section_key, sort_order);

-- ─────────────────────────────────────────────────────────────────────────────
--  4. CONTACT FORM INBOX
--  Visitors cannot read, change or directly insert rows. They can only call
--  submit_contact_message(), which validates the input and limits flooding.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.contact_messages (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name       text not null check (char_length(name) between 2 and 120),
  email      text not null check (char_length(email) between 5 and 200),
  subject    text not null check (char_length(subject) between 2 and 200),
  message    text not null check (char_length(message) between 10 and 5000),
  status     text not null default 'new' check (status in ('new', 'read', 'archived')),
  ip_hash    text not null default ''
);
alter table public.contact_messages enable row level security;
create index if not exists contact_messages_created_idx on public.contact_messages (created_at desc);
create index if not exists contact_messages_ip_idx      on public.contact_messages (ip_hash, created_at desc);

drop policy if exists "Admins can read messages"   on public.contact_messages;
drop policy if exists "Admins can update messages" on public.contact_messages;
drop policy if exists "Admins can delete messages" on public.contact_messages;
create policy "Admins can read messages"   on public.contact_messages for select using ((select public.is_admin()));
create policy "Admins can update messages" on public.contact_messages for update using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "Admins can delete messages" on public.contact_messages for delete using ((select public.is_admin()));
-- (No INSERT policy on purpose: messages arrive only through submit_contact_message.)

revoke all on public.contact_messages from anon, authenticated;
grant select, update, delete on public.contact_messages to authenticated;   -- still limited to admins by the rules above

create or replace function public.submit_contact_message(
  p_name    text,
  p_email   text,
  p_subject text,
  p_message text,
  p_website text default ''          -- hidden "honeypot" field: people never fill it in, bots do
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_name    text := btrim(coalesce(p_name, ''));
  v_email   text := lower(btrim(coalesce(p_email, '')));
  v_subject text := btrim(coalesce(p_subject, ''));
  v_message text := btrim(coalesce(p_message, ''));
  v_ip      text := '';
  v_hash    text := '';
begin
  -- Bots that fill the hidden field get a normal-looking "success" and nothing is stored.
  if coalesce(btrim(p_website), '') <> '' then
    return;
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'Please enter your name (2–120 characters).' using errcode = '22023';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' or char_length(v_email) > 200 then
    raise exception 'Please enter a valid email address.' using errcode = '22023';
  end if;
  if char_length(v_subject) < 2 or char_length(v_subject) > 200 then
    raise exception 'Please enter a subject (2–200 characters).' using errcode = '22023';
  end if;
  if char_length(v_message) < 10 or char_length(v_message) > 5000 then
    raise exception 'Please write a message of 10–5000 characters.' using errcode = '22023';
  end if;

  -- Anonymised sender fingerprint for rate limiting (the IP address itself is never stored).
  begin
    v_ip := split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1);
  exception when others then
    v_ip := '';
  end;
  if btrim(v_ip) <> '' then
    v_hash := md5('hums-contact:' || btrim(v_ip));
  end if;

  if (select count(*) from public.contact_messages
      where email = v_email and created_at > now() - interval '1 hour') >= 3
     or (v_hash <> '' and (select count(*) from public.contact_messages
      where ip_hash = v_hash and created_at > now() - interval '1 hour') >= 5) then
    raise exception 'You have sent several messages recently. Please wait an hour before sending another.' using errcode = '53400';
  end if;
  if (select count(*) from public.contact_messages where created_at > now() - interval '10 minutes') >= 40 then
    raise exception 'The message service is busy. Please try again later or contact the school by phone or email.' using errcode = '53400';
  end if;

  insert into public.contact_messages (name, email, subject, message, ip_hash)
  values (v_name, v_email, v_subject, v_message, v_hash);
end;
$$;

revoke all on function public.submit_contact_message(text, text, text, text, text) from public;
grant execute on function public.submit_contact_message(text, text, text, text, text) to anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
--  5. ACTIVITY LOG — filled automatically whenever website content changes
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  table_name  text not null,
  action      text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  record_id   text not null default '',
  summary     text not null default '',
  actor       uuid,
  actor_email text not null default ''
);
alter table public.audit_log enable row level security;
create index if not exists audit_log_at_idx on public.audit_log (at desc);

drop policy if exists "Admins can read the activity log" on public.audit_log;
create policy "Admins can read the activity log" on public.audit_log for select using ((select public.is_admin()));
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;   -- admins only (rule above); nobody can edit the log

create or replace function public.log_content_change()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  r       jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_email text  := '';
begin
  -- Saving a form re-saves unchanged rows too; only record real changes.
  if tg_op = 'UPDATE' and to_jsonb(old) = to_jsonb(new) then
    return null;
  end if;
  begin
    v_email := coalesce(current_setting('request.jwt.claims', true)::json ->> 'email', '');
  exception when others then
    v_email := '';
  end;

  insert into public.audit_log (table_name, action, record_id, summary, actor, actor_email)
  values (
    tg_table_name,
    tg_op,
    coalesce(r ->> 'id', r ->> 'key', ''),
    left(coalesce(r ->> 'title', r ->> 'name', r ->> 'program_title', r ->> 'category_name',
                  r ->> 'key', r ->> 'description', r ->> 'image_url', ''), 160),
    auth.uid(),
    v_email
  );
  -- keep one year of history
  delete from public.audit_log where at < now() - interval '365 days';
  return null;
end;
$$;
revoke all on function public.log_content_change() from public, anon, authenticated;

do $audit$
declare
  t text;
begin
  foreach t in array array['site_content','news','staff','academic_metrics','program_lists','galleries'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.log_content_change()', t || '_audit', t);
  end loop;
end
$audit$;

-- ─────────────────────────────────────────────────────────────────────────────
--  6. IMAGE UPLOADS — public "site-media" bucket, administrators-only writes
-- ─────────────────────────────────────────────────────────────────────────────
do $storage$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'Supabase Storage not found — skipping the upload bucket.';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('site-media', 'site-media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
  on conflict (id) do update
    set public = true,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

  -- Files in a public bucket are served to visitors by URL without any rule.
  -- These rules only control LISTING and CHANGING files: administrators only.
  drop policy if exists "HUMS admins can list site media"   on storage.objects;
  drop policy if exists "HUMS admins can upload site media" on storage.objects;
  drop policy if exists "HUMS admins can update site media" on storage.objects;
  drop policy if exists "HUMS admins can delete site media" on storage.objects;

  create policy "HUMS admins can list site media" on storage.objects for select
    using (bucket_id = 'site-media' and (select public.is_admin()));
  create policy "HUMS admins can upload site media" on storage.objects for insert
    with check (bucket_id = 'site-media' and (select public.is_admin()));
  create policy "HUMS admins can update site media" on storage.objects for update
    using (bucket_id = 'site-media' and (select public.is_admin()))
    with check (bucket_id = 'site-media' and (select public.is_admin()));
  create policy "HUMS admins can delete site media" on storage.objects for delete
    using (bucket_id = 'site-media' and (select public.is_admin()));
end
$storage$;

-- ─────────────────────────────────────────────────────────────────────────────
--  7. API ACCESS GRANTS — newer Supabase projects no longer grant the website's
--     public key access to new tables automatically. Row Level Security above
--     still decides what each person may do. (Same as supabase_grants_fix.sql.)
-- ─────────────────────────────────────────────────────────────────────────────
grant usage on schema public to anon, authenticated;

-- Public website content: everyone may read; writes are limited to admins by RLS.
grant select on public.site_content, public.news, public.staff,
                public.academic_metrics, public.program_lists, public.galleries
  to anon, authenticated;
grant insert, update, delete on public.site_content, public.news, public.staff,
                public.academic_metrics, public.program_lists, public.galleries
  to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Private tables: no visitor access at all; admins only (enforced by RLS).
revoke all on public.admins, public.contact_messages, public.audit_log from anon;
grant select, update, delete on public.admins           to authenticated;
grant select, update, delete on public.contact_messages to authenticated;
grant select                 on public.audit_log        to authenticated;

-- Functions used by the security rules and the website.
grant execute on function public.is_admin()       to anon, authenticated;
grant execute on function public.is_super_admin() to anon, authenticated;
grant execute on function public.list_admins()                         to authenticated;
grant execute on function public.add_admin_by_email(text, text, text)  to authenticated;
grant execute on function public.submit_contact_message(text, text, text, text, text) to anon, authenticated;

commit;
