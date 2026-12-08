-- Require an active account for every new access to the private operations media bucket.
alter policy ops_media_admin_read on storage.objects
  using (
    bucket_id = 'ops-media'
    and private.is_admin(array['admin'])
    and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'active')
  );

-- Drafts, reports and agent packets only need Postgres. The GitHub worker still handles FFmpeg.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('kaamsetu-founder-operations', '7,22,37,52 * * * *', 'select public.ops_tick()');
  end if;
end $$;

create or replace function public.schema_version()
returns text language sql immutable set search_path = '' as $$ select '202612090002'::text $$;
