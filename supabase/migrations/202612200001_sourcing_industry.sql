-- Industry taxonomy for sourced employer openings (Phase 1 of
-- docs/ZERO_BUDGET_UPGRADE_PLAN.md). The worker classifies each opening from
-- its title and the department/team the employer's feed publishes
-- (scripts/workers/industry.mjs); this migration only stores the result.
-- Existing openings stay null until their feed's next daily scan, and
-- hand-added vacancies stay null (shown as unclassified) — no backfill guess.

alter table private.ops_sourcing_openings
  add column industry text
  check (industry is null or industry in (
    'manufacturing-industrial',
    'logistics-warehouse',
    'sales-business-development',
    'retail-hospitality',
    'it-bpo',
    'finance-accounts',
    'healthcare',
    'construction-trades',
    'other'
  ));

create index ops_sourcing_openings_industry
  on private.ops_sourcing_openings (industry, last_seen desc)
  where industry is not null;

-- Same contract as 202612090003, plus the industry field. An unknown or
-- missing industry from the worker is stored as null rather than failing the
-- whole snapshot, so a taxonomy change can never break feed intake.
create or replace function public.ops_sourcing_finish(p_feed uuid, p_lease uuid, p_openings jsonb, p_error boolean default false) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from private.ops_sourcing_feeds where id = p_feed and active and lease = p_lease and lease_until > now() for update;
  if not found then return false; end if;
  if (select paused from private.ops_controls where id = 1) then
    update private.ops_sourcing_feeds set lease = null, lease_until = null where id = p_feed;
    return false;
  end if;
  if p_error then
    update private.ops_sourcing_feeds set lease = null, lease_until = null, next_scan = now() + interval '2 hours', last_error = 'Feed unavailable or incomplete.' where id = p_feed;
    update private.ops_tasks t set state = 'withheld' from private.ops_sourcing_openings o
      where o.feed_id = p_feed and o.last_seen < now() - interval '48 hours' and o.draft_id = t.id and t.state in ('review', 'approved');
    return true;
  end if;
  if jsonb_typeof(p_openings) is distinct from 'array' or jsonb_array_length(p_openings) > 2000 then
    raise exception 'Invalid or incomplete source snapshot.' using errcode = '22023';
  end if;
  insert into private.ops_sourcing_openings (feed_id, external_id, title, location, source, posted_on, industry)
  select p_feed, x.external_id, x.title, x.location, x.source, x.posted_on,
    case when x.industry in (
      'manufacturing-industrial', 'logistics-warehouse', 'sales-business-development',
      'retail-hospitality', 'it-bpo', 'finance-accounts', 'healthcare',
      'construction-trades', 'other'
    ) then x.industry end
  from jsonb_to_recordset(p_openings) as x(external_id text, title text, location text, source text, posted_on date, industry text)
  on conflict (feed_id, external_id) do update set title = excluded.title, location = excluded.location,
    source = excluded.source, posted_on = coalesce(excluded.posted_on, ops_sourcing_openings.posted_on),
    industry = coalesce(excluded.industry, ops_sourcing_openings.industry), last_seen = now(), closed_at = null;
  update private.ops_sourcing_openings o set closed_at = now() where o.feed_id = p_feed and o.closed_at is null
    and not exists (select 1 from jsonb_array_elements(p_openings) x where x->>'external_id' = o.external_id);
  update private.ops_tasks t set state = 'withheld' from private.ops_sourcing_openings o
    where o.feed_id = p_feed and (o.closed_at is not null or o.posted_on < private.ops_today() - 30)
      and o.draft_id = t.id and t.state in ('review', 'approved');
  update private.ops_sourcing_feeds set lease = null, lease_until = null, next_scan = now() + interval '24 hours', last_success = now(), last_error = null where id = p_feed;
  return true;
end $$;

revoke all on function public.ops_sourcing_finish(uuid, uuid, jsonb, boolean) from public, anon, authenticated, service_role;
grant execute on function public.ops_sourcing_finish(uuid, uuid, jsonb, boolean) to service_role;

create or replace function public.schema_version()
returns text language sql immutable set search_path = '' as $$ select '202612200001'::text $$;
revoke all on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated, service_role;
