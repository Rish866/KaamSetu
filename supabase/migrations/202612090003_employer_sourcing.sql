create table private.ops_sourcing_feeds (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('greenhouse', 'lever')),
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9_-]{0,79}$'),
  company text not null check (length(company) between 1 and 200),
  careers_url text not null check (length(careers_url) <= 600 and careers_url ~ '^https://[^/:@\s]+(/[^\s]*)?$'),
  active boolean not null default true,
  next_scan timestamptz not null default now(),
  lease uuid,
  lease_until timestamptz,
  last_success timestamptz,
  last_error text,
  unique (provider, slug)
);
create table private.ops_sourcing_openings (
  id uuid primary key default gen_random_uuid(),
  feed_id uuid not null references private.ops_sourcing_feeds(id),
  external_id text not null check (external_id ~ '^[a-zA-Z0-9_-]{1,110}$'),
  title text not null check (length(title) between 1 and 200),
  location text not null check (length(location) between 1 and 200),
  source text not null check (length(source) <= 600 and source ~ '^https://[^/:@\s]+/[^\s]+$'),
  posted_on date,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  closed_at timestamptz,
  contact_email text references private.ops_leads(email) on delete set null,
  contact_source text,
  draft_id text references private.ops_tasks(id) on delete set null,
  unique (feed_id, external_id)
);
create index ops_sourcing_openings_last_seen on private.ops_sourcing_openings (feed_id, last_seen desc);
alter table private.ops_sourcing_feeds enable row level security;
alter table private.ops_sourcing_openings enable row level security;
revoke all on private.ops_sourcing_feeds, private.ops_sourcing_openings from public, anon, authenticated, service_role;

-- First-party starter sources. Discovery imports vacancy metadata, with no contact or email configured.
insert into private.ops_sourcing_feeds (provider, slug, company, careers_url) values
  ('greenhouse', 'guidepoint', 'Guidepoint', 'https://www.guidepoint.com/company/careers/'),
  ('lever', 'paytm', 'Paytm', 'https://jobs.lever.co/paytm/'),
  ('lever', 'meesho', 'Meesho', 'https://jobs.lever.co/meesho/'),
  ('lever', 'coupa', 'Coupa', 'https://jobs.lever.co/coupa/');

create function public.ops_sourcing_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin(array['admin']);
  return jsonb_build_object(
    'feeds', coalesce((select jsonb_agg(to_jsonb(f) - 'lease' - 'lease_until' order by f.company) from private.ops_sourcing_feeds f), '[]'),
    'openings', coalesce((select jsonb_agg(to_jsonb(x) order by x.closed_at nulls first, x.posted_on desc nulls last, x.last_seen desc)
      from (select o.*, f.company, f.active, o.last_seen >= now() - interval '48 hours' as recently_checked,
        t.state as draft_state, l.status as lead_status
        from private.ops_sourcing_openings o join private.ops_sourcing_feeds f on f.id = o.feed_id
        left join private.ops_tasks t on t.id = o.draft_id left join private.ops_leads l on l.email = o.contact_email
        where o.last_seen >= now() - interval '30 days'
        order by o.closed_at nulls first, o.posted_on desc nulls last, o.last_seen desc limit 250) x), '[]'));
end $$;

create function public.ops_sourcing_action(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  provider_key text; slug_key text; link text; address text; position private.ops_sourcing_openings; company_name text; task_key text; posting_date date;
begin
  perform private.require_admin(array['admin']);
  if coalesce(pg_column_size(p), 0) > 4000 then raise exception 'Input is too large.' using errcode = '22023'; end if;
  case p->>'action'
    when 'add-feed' then
      provider_key := lower(private.ops_text(p->'provider', 20));
      slug_key := lower(private.ops_text(p->'slug', 80));
      link := private.ops_text(p->'careers_url', 600);
      if provider_key not in ('greenhouse', 'lever') or slug_key !~ '^[a-z0-9][a-z0-9_-]{0,79}$' then
        raise exception 'Choose a supported career feed and enter its board name.' using errcode = '22023';
      end if;
      perform pg_advisory_xact_lock(hashtext('kaamsetu-ops-sourcing-feeds'));
      if (select count(*) from private.ops_sourcing_feeds) >= 40 then raise exception 'The pilot feed limit is 40.' using errcode = '22023'; end if;
      insert into private.ops_sourcing_feeds (provider, slug, company, careers_url)
      values (provider_key, slug_key, private.ops_text(p->'company', 200), link);
      perform private.ops_event('sourcing feed added', provider_key || '/' || slug_key);
    when 'set-feed' then
      if jsonb_typeof(p->'active') is distinct from 'boolean' then raise exception 'Choose whether to enable or pause the feed.' using errcode = '22023'; end if;
      update private.ops_sourcing_feeds set active = (p->>'active')::boolean, lease = null, lease_until = null, next_scan = now()
      where id = (p->>'id')::uuid;
      if not found then raise exception 'Feed is unavailable.' using errcode = '22023'; end if;
      if (p->>'active')::boolean is false then
        update private.ops_tasks t set state = 'withheld' from private.ops_sourcing_openings o
        where o.feed_id = (p->>'id')::uuid and o.draft_id = t.id and t.state in ('review', 'approved');
      end if;
      perform private.ops_event('sourcing feed updated', p->>'id');
    when 'prepare' then
      if (select paused from private.ops_controls where id = 1) then raise exception 'Resume operations before preparing drafts.' using errcode = '55000'; end if;
      select f.company into company_name from private.ops_sourcing_feeds f where f.active and f.id =
        (select feed_id from private.ops_sourcing_openings where id = (p->>'id')::uuid) for update;
      if not found then raise exception 'This job requires a fresh, active source check.' using errcode = '22023'; end if;
      select o.* into position from private.ops_sourcing_openings o
        where o.id = (p->>'id')::uuid and o.closed_at is null and o.last_seen >= now() - interval '48 hours' for update;
      if not found then raise exception 'This job requires a fresh, active source check.' using errcode = '22023'; end if;
      posting_date := coalesce(position.posted_on, case when nullif(p->>'posted_on','') is not null then private.ops_date(p->'posted_on') end);
      if posting_date is null or posting_date not between private.ops_today() - 30 and private.ops_today() then
        raise exception 'Verify a posting date within the last 30 days on the original listing.' using errcode = '22023';
      end if;
      address := lower(private.ops_text(p->'email', 200));
      link := private.ops_text(p->'contact_source', 600);
      if address !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or link !~ '^https://[^/:@\s]+(/[^\s]*)?$' then
        raise exception 'Enter a published business email and its public HTTPS source.' using errcode = '22023';
      end if;
      if position.draft_id is not null then
        if position.contact_email = address then return to_jsonb(position.draft_id); end if;
        raise exception 'This opening already has an introduction draft.' using errcode = '22023';
      end if;
      insert into private.ops_leads (email, company, role, location, source, observed)
      values (address, company_name, position.title, position.location, position.source, private.ops_today()) on conflict (email) do nothing;
      perform 1 from private.ops_leads where email = address and status <> 'opted-out' for update;
      if not found then raise exception 'This business contact has opted out.' using errcode = '22023'; end if;
      task_key := private.ops_enqueue('outreach', jsonb_build_object('email', address, 'opening', position.id));
      update private.ops_tasks set state = 'review', result = jsonb_build_object('to', address, 'source', position.source,
        'subject', 'Recruitment support for ' || position.title || ' in ' || position.location,
        'text', 'Hi ' || company_name || ' team,' || E'\n\nI’m Rishabh from KaamSetu, part of Aarvya Global Ventures LLP. I saw your opening for '
        || position.title || ' in ' || position.location || '. If you’re still hiring, would you be open to a short conversation about your requirements and how we can support the search?'
        || E'\n\nIf you prefer no further messages, please let me know.\n\nRishabh Katiyar\nKaamSetu | Aarvya Global Ventures LLP') where id = task_key;
      update private.ops_sourcing_openings set contact_email = address, contact_source = link, draft_id = task_key, posted_on = posting_date where id = position.id;
      perform private.ops_event('sourcing draft prepared', position.id::text);
      return to_jsonb(task_key);
    else raise exception 'Unknown sourcing action.' using errcode = '22023';
  end case;
  return 'true';
end $$;

create function public.ops_sourcing_claim() returns table (id uuid, provider text, slug text, lease uuid)
language sql security definer set search_path = '' as $$
  update private.ops_sourcing_feeds f set lease = gen_random_uuid(), lease_until = now() + interval '10 minutes'
  where f.id in (select x.id from private.ops_sourcing_feeds x where x.active and x.next_scan <= now()
    and (x.lease_until is null or x.lease_until <= now()) and not (select paused from private.ops_controls where ops_controls.id = 1)
    order by x.next_scan, x.id limit 4 for update skip locked)
  returning f.id, f.provider, f.slug, f.lease;
$$;

create function public.ops_sourcing_finish(p_feed uuid, p_lease uuid, p_openings jsonb, p_error boolean default false) returns boolean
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
  insert into private.ops_sourcing_openings (feed_id, external_id, title, location, source, posted_on)
  select p_feed, x.external_id, x.title, x.location, x.source, x.posted_on
  from jsonb_to_recordset(p_openings) as x(external_id text, title text, location text, source text, posted_on date)
  on conflict (feed_id, external_id) do update set title = excluded.title, location = excluded.location,
    source = excluded.source, posted_on = coalesce(excluded.posted_on, ops_sourcing_openings.posted_on), last_seen = now(), closed_at = null;
  update private.ops_sourcing_openings o set closed_at = now() where o.feed_id = p_feed and o.closed_at is null
    and not exists (select 1 from jsonb_array_elements(p_openings) x where x->>'external_id' = o.external_id);
  update private.ops_tasks t set state = 'withheld' from private.ops_sourcing_openings o
    where o.feed_id = p_feed and (o.closed_at is not null or o.posted_on < private.ops_today() - 30)
      and o.draft_id = t.id and t.state in ('review', 'approved');
  update private.ops_sourcing_feeds set lease = null, lease_until = null, next_scan = now() + interval '24 hours', last_success = now(), last_error = null where id = p_feed;
  return true;
end $$;

revoke all on function public.ops_sourcing_state(), public.ops_sourcing_action(jsonb), public.ops_sourcing_claim(), public.ops_sourcing_finish(uuid, uuid, jsonb, boolean) from public, anon, authenticated, service_role;
grant execute on function public.ops_sourcing_state(), public.ops_sourcing_action(jsonb) to authenticated;
grant execute on function public.ops_sourcing_claim(), public.ops_sourcing_finish(uuid, uuid, jsonb, boolean) to service_role;

create or replace function public.schema_version()
returns text language sql immutable set search_path = '' as $$ select '202612090003'::text $$;
