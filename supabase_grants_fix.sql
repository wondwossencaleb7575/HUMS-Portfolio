-- ============================================================================
--  HUMS website — API ACCESS GRANTS
--
--  Newer Supabase projects no longer let the website's public key reach new
--  tables automatically. This file grants exactly the access the website needs.
--  Row Level Security still decides WHAT each person can do:
--    • visitors (anon): read public content only, send contact messages via function
--    • logged-in users: changes are allowed by the rules ONLY for administrators
--  Safe to run more than once. Changes no data.
-- ============================================================================
begin;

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
