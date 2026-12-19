-- 202612210001 Employer contact evidence (Phase 1B).
-- * private.ops_employer_contacts: one row per published employer contact channel (hiring inbox,
--   general business inbox, or official contact form) with the exact public source URL, the date
--   checked, an optional published role/name, and a verification state. Contacts are recorded by
--   the founder from the employer's own pages only; addresses are never inferred or generated.
-- * ops_sourcing_action gains record-contact / verify-contact / delete-contact, and prepare can
--   reuse a verified recorded contact (contact_id) instead of re-typing email + source. Prepare
--   now also refuses bounced contacts, not only opted-out ones.
-- * ops_sourcing_state returns the contacts with their CRM lead status for the admin screen.
-- Additive only: no existing rows change; recording a contact sends nothing.
create table private.ops_employer_contacts (
  id uuid primary key default gen_random_uuid(),
  feed_id uuid not null references private.ops_sourcing_feeds(id) on delete cascade,
  channel text not null check (channel in ('hiring-inbox', 'general-inbox', 'contact-form')),
  email text check (email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and email = lower(email)),
  form_url text check (length(form_url) <= 600 and form_url ~ '^https://[^/:@\s]+(/[^\s]*)?$'),
  source_url text not null check (length(source_url) <= 600 and source_url ~ '^https://[^/:@\s]+(/[^\s]*)?$'),
  published_role text check (length(published_role) between 1 and 120),
  verification text not null default 'unverified' check (verification in ('unverified', 'verified', 'stale')),
  checked_on date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((channel = 'contact-form' and form_url is not null) or (channel <> 'contact-form' and email is not null))
);
create unique index ops_employer_contacts_email_idx on private.ops_employer_contacts (feed_id, email) where email is not null;
create unique index ops_employer_contacts_form_idx on private.ops_employer_contacts (feed_id, form_url) where form_url is not null;
create index ops_employer_contacts_feed_idx on private.ops_employer_contacts (feed_id, verification);
alter table private.ops_employer_contacts enable row level security;
revoke all on private.ops_employer_contacts from public, anon, authenticated, service_role;

create or replace function public.ops_sourcing_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin(array['admin']);
  return jsonb_build_object(
    'feeds', coalesce((select jsonb_agg(to_jsonb(f) - 'lease' - 'lease_until' order by f.provider = 'manual', f.company) from private.ops_sourcing_feeds f), '[]'),
    'openings', coalesce((select jsonb_agg(to_jsonb(x) order by x.closed_at nulls first, x.posted_on desc nulls last, x.last_seen desc)
      from (select o.*, f.company, f.active, f.provider, o.last_seen >= now() - interval '48 hours' as recently_checked,
        t.state as draft_state, l.status as lead_status
        from private.ops_sourcing_openings o join private.ops_sourcing_feeds f on f.id = o.feed_id
        left join private.ops_tasks t on t.id = o.draft_id left join private.ops_leads l on l.email = o.contact_email
        where o.last_seen >= now() - interval '30 days'
        order by o.closed_at nulls first, o.posted_on desc nulls last, o.last_seen desc limit 250) x), '[]'),
    'intakes', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'url', i.url, 'company', f.company, 'provider', f.provider,
        'created_at', i.created_at, 'opening_id', o.id, 'title', o.title,
        'status', case when o.id is not null and o.closed_at is null then 'imported' when o.id is not null then 'closed'
                       when f.last_success > i.created_at then 'not-found'
                       when f.last_error is not null and f.next_scan > now() then 'retrying' else 'waiting' end) order by i.created_at desc)
      from (select * from private.ops_vacancy_intake where created_at > now() - interval '30 days' order by created_at desc limit 50) i
      join private.ops_sourcing_feeds f on f.id = i.feed_id
      left join private.ops_sourcing_openings o on o.feed_id = i.feed_id and o.external_id = i.external_id), '[]'),
    'contacts', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('company', f.company, 'lead_status', l.status)
        order by c.verification = 'verified' desc, c.checked_on desc, c.created_at desc)
      from private.ops_employer_contacts c join private.ops_sourcing_feeds f on f.id = c.feed_id
      left join private.ops_leads l on l.email = c.email), '[]'));
end $$;

create or replace function public.ops_sourcing_action(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  provider_key text; slug_key text; link text; address text; position private.ops_sourcing_openings; company_name text; task_key text; posting_date date;
  m text[]; feed private.ops_sourcing_feeds; ext text; opening_id uuid; contact private.ops_employer_contacts; channel_key text; role_text text; checked date;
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
      if (select count(*) from private.ops_sourcing_feeds where provider <> 'manual') >= 40 then raise exception 'The pilot feed limit is 40.' using errcode = '22023'; end if;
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
      if nullif(p->>'contact_id', '') is not null then
        select * into contact from private.ops_employer_contacts
          where id = (p->>'contact_id')::uuid and feed_id = position.feed_id;
        if not found or contact.email is null then
          raise exception 'Choose a recorded email contact for this employer.' using errcode = '22023';
        end if;
        if contact.verification <> 'verified' then
          raise exception 'Verify this contact against its published source before preparing a draft.' using errcode = '22023';
        end if;
        address := contact.email; link := contact.source_url;
      else
        address := lower(private.ops_text(p->'email', 200));
        link := private.ops_text(p->'contact_source', 600);
      end if;
      if address !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or link !~ '^https://[^/:@\s]+(/[^\s]*)?$' then
        raise exception 'Enter a published business email and its public HTTPS source.' using errcode = '22023';
      end if;
      if position.draft_id is not null then
        if position.contact_email = address then return to_jsonb(position.draft_id); end if;
        raise exception 'This opening already has an introduction draft.' using errcode = '22023';
      end if;
      insert into private.ops_leads (email, company, role, location, source, observed)
      values (address, company_name, position.title, position.location, position.source, private.ops_today()) on conflict (email) do nothing;
      perform 1 from private.ops_leads where email = address and status not in ('opted-out', 'bounced') for update;
      if not found then raise exception 'This business contact has opted out or bounced.' using errcode = '22023'; end if;
      task_key := private.ops_enqueue('outreach', jsonb_build_object('email', address, 'opening', position.id));
      update private.ops_tasks set state = 'review', result = jsonb_build_object('to', address, 'source', position.source,
        'subject', 'Recruitment support for ' || position.title || ' in ' || position.location,
        'text', 'Hi ' || company_name || ' team,' || E'\n\nI’m Rishabh from KaamSetu, part of Aarvya Global Ventures LLP. I saw your opening for '
        || position.title || ' in ' || position.location || '. If you’re still hiring, would you be open to a short conversation about your requirements and how we can support the search?'
        || E'\n\nIf you prefer no further messages, please let me know.\n\nRishabh Katiyar\nKaamSetu | Aarvya Global Ventures LLP') where id = task_key;
      update private.ops_sourcing_openings set contact_email = address, contact_source = link, draft_id = task_key, posted_on = posting_date where id = position.id;
      perform private.ops_event('sourcing draft prepared', position.id::text);
      return to_jsonb(task_key);
    when 'intake-url' then
      -- A Greenhouse or Lever job link: register its public board if needed and let the worker confirm the job.
      link := btrim(private.ops_text(p->'url', 600));
      m := regexp_match(lower(link), '^https://(?:job-boards|boards)\.greenhouse\.io/([a-z0-9][a-z0-9_-]{0,79})/jobs/([0-9]{1,20})/?(?:[?#].*)?$');
      if m is not null then provider_key := 'greenhouse';
      else
        m := regexp_match(lower(link), '^https://jobs\.lever\.co/([a-z0-9][a-z0-9_-]{0,79})/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:/apply)?/?(?:[?#].*)?$');
        if m is null then raise exception 'Paste a job link from a Greenhouse or Lever board, or add the vacancy by hand.' using errcode = '22023'; end if;
        provider_key := 'lever';
      end if;
      slug_key := m[1]; ext := m[2];
      perform pg_advisory_xact_lock(hashtext('kaamsetu-ops-sourcing-feeds'));
      select * into feed from private.ops_sourcing_feeds where provider = provider_key and slug = slug_key;
      if not found then
        if (select count(*) from private.ops_sourcing_feeds where provider <> 'manual') >= 40 then raise exception 'The pilot feed limit is 40.' using errcode = '22023'; end if;
        insert into private.ops_sourcing_feeds (provider, slug, company, careers_url)
        values (provider_key, slug_key, coalesce(nullif(private.ops_text(p->'company', 200, true), ''), initcap(replace(slug_key, '-', ' '))),
          case provider_key when 'greenhouse' then 'https://job-boards.greenhouse.io/' || slug_key else 'https://jobs.lever.co/' || slug_key end)
        returning * into feed;
        perform private.ops_event('sourcing feed added', provider_key || '/' || slug_key);
      elsif not feed.active then
        raise exception 'This employer feed is paused. Enable it under Manage feeds first.' using errcode = '22023';
      end if;
      select o.id into opening_id from private.ops_sourcing_openings o where o.feed_id = feed.id and o.external_id = ext
        and o.closed_at is null and o.last_seen >= now() - interval '48 hours';
      if opening_id is not null then return jsonb_build_object('status', 'imported', 'opening', opening_id); end if;
      insert into private.ops_vacancy_intake (feed_id, external_id, url, created_by) values (feed.id, ext, link, auth.uid())
        on conflict (feed_id, external_id) do update set created_at = now(), url = excluded.url;
      update private.ops_sourcing_feeds set next_scan = now() where id = feed.id and (lease_until is null or lease_until <= now());
      perform private.ops_event('vacancy link queued', provider_key || '/' || slug_key || '/' || ext);
      return jsonb_build_object('status', 'queued');
    when 'intake-manual' then
      -- A vacancy from the employer's own careers page or job post, entered by the founder.
      link := btrim(private.ops_text(p->'url', 600));
      if link !~ '^https://[^/:@\s]+/[^\s]+$' then raise exception 'Enter the full https:// link of the job page.' using errcode = '22023'; end if;
      if lower(link) ~ '^https://([a-z0-9-]+\.)*(linkedin\.com|naukri\.com|indeed\.[a-z.]+|glassdoor\.[a-z.]+|foundit\.in|shine\.com)(/|$)' then
        raise exception 'Job-board listings need that site''s permission to reuse. Use the employer''s own careers page or job post as the source.' using errcode = '22023';
      end if;
      company_name := private.ops_text(p->'company', 200);
      if company_name !~ '[A-Za-z0-9]' then raise exception 'Enter the employer name.' using errcode = '22023'; end if;
      if private.ops_text(p->'location', 200) !~* '(mumbai|bombay|thane|pune|poona|pimpri|chinchwad|hinjewadi|hinjawadi|taloja|kharghar|airoli|vashi|panvel|belapur|nerul|rabale|ghansoli)' then
        raise exception 'KaamSetu covers Mumbai, Navi Mumbai, Thane and Pune. Include the city in the location.' using errcode = '22023';
      end if;
      posting_date := case when nullif(p->>'posted_on', '') is not null then private.ops_date(p->'posted_on') end;
      if posting_date > private.ops_today() then raise exception 'The posting date cannot be in the future.' using errcode = '22023'; end if;
      slug_key := 'm-' || left(btrim(regexp_replace(lower(company_name), '[^a-z0-9]+', '-', 'g'), '-'), 70);
      perform pg_advisory_xact_lock(hashtext('kaamsetu-ops-sourcing-feeds'));
      insert into private.ops_sourcing_feeds (provider, slug, company, careers_url, next_scan)
      values ('manual', slug_key, company_name, substring(link from '^https://[^/]+') || '/', 'infinity') on conflict (provider, slug) do nothing;
      select * into feed from private.ops_sourcing_feeds where provider = 'manual' and slug = slug_key;
      if not feed.active then raise exception 'Vacancies for this employer are paused under Manage feeds.' using errcode = '22023'; end if;
      ext := md5(lower(link));
      insert into private.ops_sourcing_openings (feed_id, external_id, title, location, source, posted_on)
      values (feed.id, ext, private.ops_text(p->'title', 200), private.ops_text(p->'location', 200), link, posting_date)
      on conflict (feed_id, external_id) do update set title = excluded.title, location = excluded.location,
        posted_on = coalesce(excluded.posted_on, ops_sourcing_openings.posted_on), last_seen = now(), closed_at = null
      returning id into opening_id;
      perform private.ops_event('vacancy added by hand', company_name || ' · ' || (p->>'title'));
      return jsonb_build_object('status', 'imported', 'opening', opening_id);
    when 'reconfirm' then
      -- The founder checked a hand-added vacancy again on the employer's page.
      posting_date := case when nullif(p->>'posted_on', '') is not null then private.ops_date(p->'posted_on') end;
      if posting_date > private.ops_today() then raise exception 'The posting date cannot be in the future.' using errcode = '22023'; end if;
      update private.ops_sourcing_openings o set last_seen = now(), closed_at = null, posted_on = coalesce(posting_date, o.posted_on)
      from private.ops_sourcing_feeds f where f.id = o.feed_id and f.provider = 'manual' and o.id = (p->>'id')::uuid;
      if not found then raise exception 'Only a vacancy added by hand can be re-checked here.' using errcode = '22023'; end if;
      perform private.ops_event('vacancy re-checked', p->>'id');
    when 'close-manual' then
      update private.ops_sourcing_openings o set closed_at = now()
      from private.ops_sourcing_feeds f where f.id = o.feed_id and f.provider = 'manual' and o.id = (p->>'id')::uuid and o.closed_at is null;
      if not found then raise exception 'Only an open vacancy added by hand can be closed here.' using errcode = '22023'; end if;
      update private.ops_tasks t set state = 'withheld' from private.ops_sourcing_openings o
        where o.id = (p->>'id')::uuid and o.draft_id = t.id and t.state in ('review', 'approved');
      perform private.ops_event('vacancy closed', p->>'id');
    when 'record-contact' then
      -- Phase 1B evidence: a published employer contact channel with its exact public source.
      -- Never inferred: the founder records what the employer's own page publishes.
      select * into feed from private.ops_sourcing_feeds where id = (p->>'feed_id')::uuid;
      if not found then raise exception 'Employer feed is unavailable.' using errcode = '22023'; end if;
      channel_key := lower(private.ops_text(p->'channel', 30));
      link := private.ops_text(p->'source_url', 600);
      if link !~ '^https://[^/:@\s]+(/[^\s]*)?$' then
        raise exception 'Enter the public HTTPS page that publishes this contact.' using errcode = '22023';
      end if;
      role_text := nullif(private.ops_text(p->'published_role', 120, true), '');
      checked := coalesce(case when nullif(p->>'checked_on', '') is not null then private.ops_date(p->'checked_on') end, private.ops_today());
      if checked > private.ops_today() then raise exception 'The checked date cannot be in the future.' using errcode = '22023'; end if;
      if channel_key in ('hiring-inbox', 'general-inbox') then
        address := lower(private.ops_text(p->'email', 200));
        if address !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
          raise exception 'Enter the published business email exactly as shown.' using errcode = '22023';
        end if;
        insert into private.ops_employer_contacts (feed_id, channel, email, source_url, published_role, checked_on)
        values (feed.id, channel_key, address, link, role_text, checked)
        on conflict (feed_id, email) where email is not null do update set channel = excluded.channel,
          source_url = excluded.source_url, published_role = excluded.published_role,
          checked_on = excluded.checked_on, verification = 'unverified', updated_at = now()
        returning * into contact;
      elsif channel_key = 'contact-form' then
        link := private.ops_text(p->'form_url', 600);
        if link !~ '^https://[^/:@\s]+(/[^\s]*)?$' then
          raise exception 'Enter the official contact form link (https://).' using errcode = '22023';
        end if;
        insert into private.ops_employer_contacts (feed_id, channel, form_url, source_url, published_role, checked_on)
        values (feed.id, channel_key, link, private.ops_text(p->'source_url', 600), role_text, checked)
        on conflict (feed_id, form_url) where form_url is not null do update set
          source_url = excluded.source_url, published_role = excluded.published_role,
          checked_on = excluded.checked_on, verification = 'unverified', updated_at = now()
        returning * into contact;
      else
        raise exception 'Choose a hiring inbox, general inbox or official contact form.' using errcode = '22023';
      end if;
      perform private.ops_event('employer contact recorded', feed.company || ' / ' || channel_key);
      return to_jsonb(contact.id);
    when 'verify-contact' then
      if p->>'state' not in ('verified', 'stale', 'unverified') then
        raise exception 'Choose verified, stale or unverified.' using errcode = '22023';
      end if;
      update private.ops_employer_contacts set verification = p->>'state',
        checked_on = case when p->>'state' = 'verified' then private.ops_today() else checked_on end,
        updated_at = now()
      where id = (p->>'id')::uuid returning * into contact;
      if not found then raise exception 'Contact is unavailable.' using errcode = '22023'; end if;
      perform private.ops_event('employer contact ' || (p->>'state'), contact.id::text);
    when 'delete-contact' then
      delete from private.ops_employer_contacts where id = (p->>'id')::uuid;
      if not found then raise exception 'Contact is unavailable.' using errcode = '22023'; end if;
      perform private.ops_event('employer contact deleted', p->>'id');
    else raise exception 'Unknown sourcing action.' using errcode = '22023';
  end case;
  return 'true';
end $$;

create or replace function public.schema_version()
returns text language sql stable security definer set search_path = '' as $$ select '202612210001'::text $$;
revoke all on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated, service_role;
