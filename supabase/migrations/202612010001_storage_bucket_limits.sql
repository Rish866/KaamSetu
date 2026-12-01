-- 202612010001 Storage bucket limits, enforced by the Supabase Storage API on every upload.
-- The buckets were created in 202611160001 and 202611200002 with `on conflict do nothing`, so a bucket that already
-- existed (for example created in the dashboard) may not carry these limits. This sets them explicitly.
-- resumes: PDF and DOCX up to 5 MB (5242880 bytes). profile-photos: PNG, JPEG, WEBP up to 2 MB (2097152 bytes).
-- Storage checks the declared Content-Type and the size. It does not read file contents: a renamed program declared
-- as application/pdf is stopped by the app's signature check (src/lib/file-signature.ts) and the resume worker.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('resumes', 'resumes', false, 5242880, array['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
  ('profile-photos', 'profile-photos', false, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.schema_version()
returns text language sql immutable set search_path = '' as $$ select '202612010001'::text $$;
revoke all on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated, service_role;
