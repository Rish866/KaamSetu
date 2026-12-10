#!/usr/bin/env python3
"""Builds supabase/migrations/202612140001_employer_onboarding.sql.

public.ops_sourcing_action is copied from 202612090003_employer_sourcing.sql and patched, so the existing actions keep
their exact behaviour: the 40-feed pilot limit ignores hand-added 'manual' feeds, and four actions are added
(intake-url, intake-manual, reconfirm, close-manual). Every patch must match exactly once.
"""
from pathlib import Path

root = Path(__file__).resolve().parents[2]
source = (root / 'supabase/migrations/202612090003_employer_sourcing.sql').read_text()
template = (root / 'scripts/sqlgen/onboarding.template.sql').read_text()


def fn(name: str) -> str:
    start = source.index(f'create function {name}(')
    return source[start:source.index('end $$;', start) + len('end $$;')]


def patch(body: str, pairs) -> str:
    for old, new in pairs:
        assert body.count(old) == 1, f'patch target not unique: {old[:80]!r}'
        body = body.replace(old, new)
    return body


NEW_ACTIONS = r"""    when 'intake-url' then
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
"""

action = patch(fn('public.ops_sourcing_action'), [
    ('create function public.ops_sourcing_action(', 'create or replace function public.ops_sourcing_action('),
    ('company_name text; task_key text; posting_date date;',
     'company_name text; task_key text; posting_date date;\n  m text[]; feed private.ops_sourcing_feeds; ext text; opening_id uuid;'),
    ('if (select count(*) from private.ops_sourcing_feeds) >= 40',
     "if (select count(*) from private.ops_sourcing_feeds where provider <> 'manual') >= 40"),
    ("    else raise exception 'Unknown sourcing action.'", NEW_ACTIONS + "    else raise exception 'Unknown sourcing action.'"),
])

assert template.count('-- @@SOURCING_ACTION@@') == 1
out = template.replace('-- @@SOURCING_ACTION@@', action)
(root / 'supabase/migrations/202612140001_employer_onboarding.sql').write_text(out)
print('wrote supabase/migrations/202612140001_employer_onboarding.sql')
