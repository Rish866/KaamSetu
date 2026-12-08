-- 202612090001 Founder operations (Admin → Business Operations), hosted in Supabase instead of a local PC server.
-- Replaces the local SQLite queue of business-ops/server.mjs with the same model: controls (emergency pause), a work
-- queue with retries and leases, an employer-lead CRM (opt-outs are permanent), manual cost/usage records and an
-- event log. Everything lives in the private schema; the website reaches it only through two admin-only functions
-- (ops_state, ops_action). The background worker (scripts/workers/run.mjs --task ops, every 15 minutes) calls
-- ops_tick (daily IST report, follow-up drafts, agent packets) and renders queued videos into the private bucket
-- ops-media. Nothing here sends email or publishes anything: drafts and videos wait for the founder's approval.
-- Lead records hold organisation business contacts with a public source URL and observation date.

create table private.ops_controls (id smallint primary key check (id = 1), paused boolean not null default false, updated_at timestamptz not null default now());
insert into private.ops_controls (id, paused) values (1, false);

create table private.ops_agents (
  key text primary key check (key ~ '^[a-z]+$'), name text not null, instruction text not null, position smallint not null unique);
insert into private.ops_agents (key, name, instruction, position) values
  ('development', 'Software development', 'Work from a clean branch, map existing entry points, make the smallest change, run lint and typecheck, and return a reviewable diff.', 1),
  ('quality', 'Testing and security', 'Run existing unit and database tests and identify regression gaps. Review authentication, least privilege, secret exposure and logging defensively. Report evidence without reproducing exploits or touching production.', 2),
  ('research', 'Market research', 'Use recent primary sources. Record source URLs and dates. Separate observations from hypotheses and suggest one low-cost experiment.', 3),
  ('leads', 'Employer lead generation', 'Find current Indian vacancies and publicly listed employer business contacts. Verify dates and URLs and normalize company names before entering the CRM. Prefer organization mailboxes.', 4),
  ('candidates', 'Candidate acquisition', 'Draft employer-approved vacancy copy for community partners. Ask group managers for permission and collect candidates through KaamSetu’s consent flow.', 5),
  ('content', 'Content creation', 'Prepare Hindi, Hinglish and English scripts with the same verified facts, accessible short subtitles, a caption and relevant hashtags.', 6),
  ('video', 'Video production', 'Use the video queue for original title cards or authorized assets, check exports and forward the private review package to the founder.', 7),
  ('social', 'Social media', 'Adapt an approved asset to each channel. Prepare the platform handoff with a caption, subtitles and attribution. Require explicit approval of the destination and exact asset before external publication.', 8),
  ('marketing', 'SEO and marketing', 'Prioritize local employer intent and current vacancies. Use verified company-approved terms, measure qualified replies and live vacancies, and identify one improvement per week.', 9),
  ('sales', 'Sales and CRM', 'Use verified employer sources and actual roles when drafting English introductions. Respect opt-outs and record approvals and follow-ups. Present direct posting and managed recruitment terms accurately.', 10),
  ('support', 'Customer support', 'Draft replies grounded in verified platform features. Escalate privacy requests, billing disputes and incidents to the founder without exposing candidate data.', 11),
  ('analytics', 'Business analytics', 'Use observed counts and explicit denominators. Report outreach, active jobs, applicants, approvals, API usage and errors. Label manually entered metrics and missing data.', 12);

create table private.ops_tasks (
  id text primary key check (char_length(id) between 1 and 120),
  kind text not null check (kind in ('agent', 'video', 'report', 'outreach')),
  payload jsonb not null,
  state text not null default 'queued' check (state in ('queued', 'running', 'review', 'approved', 'withheld', 'ready', 'completed', 'failed')),
  attempts smallint not null default 0,
  ready_at timestamptz not null default now(),
  lease_until timestamptz,
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null
);
create index ops_tasks_due_idx on private.ops_tasks (ready_at) where state = 'queued';

create table private.ops_leads (
  email text primary key check (email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and email = lower(email)),
  company text not null, role text not null, location text not null,
  source text not null check (source ~ '^https://'),
  observed date not null,
  status text not null default 'new' check (status in ('new', 'contacted', 'replied', 'onboarded', 'opted-out')),
  next_followup date,
  updated_at timestamptz not null default now()
);

create table private.ops_records (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('marketing', 'API', 'expense')),
  day date not null, name text not null, units numeric not null check (units >= 0), rupees numeric not null default 0 check (rupees >= 0),
  created_by uuid references public.profiles(id) on delete set null
);

create table private.ops_events (id bigint generated always as identity primary key, at timestamptz not null default now(),
  action text not null, subject text not null, actor uuid references public.profiles(id) on delete set null);

revoke all on private.ops_controls, private.ops_agents, private.ops_tasks, private.ops_leads, private.ops_records, private.ops_events
  from public, anon, authenticated, service_role;

create or replace function private.ops_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Kolkata')::date $$;

-- Same rule as the local server: required (unless optional), at most max characters, no control characters.
create or replace function private.ops_text(v jsonb, max_len integer, optional boolean default false)
returns text language plpgsql immutable set search_path = '' as $$
declare s text := case when jsonb_typeof(v) = 'string' then btrim(v #>> '{}') else '' end;
begin
  if (s = '' and not optional) or char_length(s) > max_len or s ~ '[\x01-\x08\x0b-\x1f]' then
    raise exception 'A required field is missing, invalid or too long.' using errcode = '22023';
  end if;
  return s;
end $$;

create or replace function private.ops_date(v jsonb) returns date language plpgsql immutable set search_path = '' as $$
declare s text := v #>> '{}';
begin
  if s is null or s !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Enter a valid date.' using errcode = '22023'; end if;
  begin return s::date; exception when others then raise exception 'Enter a valid date.' using errcode = '22023'; end;
end $$;

create or replace function private.ops_event(p_action text, p_subject text) returns void language sql security definer set search_path = '' as $$
  insert into private.ops_events (action, subject, actor) values (p_action, left(p_subject, 200), auth.uid()) $$;

create or replace function private.ops_enqueue(p_kind text, p_payload jsonb, p_id text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_id text := coalesce(p_id, gen_random_uuid()::text);
begin
  insert into private.ops_tasks (id, kind, payload, created_by) values (v_id, p_kind, p_payload, auth.uid()) on conflict (id) do nothing;
  return v_id;
end $$;

create or replace function private.ops_summary() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'tasks', coalesce((select jsonb_agg(jsonb_build_object('state', state, 'count', n) order by state) from (select state, count(*) n from private.ops_tasks group by state) t), '[]'),
    'employerLeads', coalesce((select jsonb_agg(jsonb_build_object('status', status, 'count', n) order by status) from (select status, count(*) n from private.ops_leads group by status) t), '[]'),
    'dueFollowups', (select count(*) from private.ops_leads where status <> 'opted-out' and next_followup <= private.ops_today()),
    'metrics', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'name', name, 'units', u, 'rupees', r) order by kind, name)
                 from (select kind, name, sum(units) u, round(sum(rupees), 2) r from private.ops_records group by kind, name) t), '[]'),
    'topics', coalesce((select jsonb_agg(jsonb_build_object('role', role, 'location', location, 'source', source, 'observed', observed) order by observed desc)
                 from (select role, location, source, observed from private.ops_leads where status <> 'opted-out'
                        and observed between private.ops_today() - 7 and private.ops_today() order by observed desc limit 8) t), '[]')) $$;

-- Draft for an introduction or a follow-up. Returns null when the lead is gone or opted out; {"stale":true} when the
-- follow-up no longer matches the lead (status changed or the date moved).
create or replace function private.ops_outreach_draft(p jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l private.ops_leads; follow date := (p->>'follow')::date;
begin
  select * into l from private.ops_leads where email = p->>'email' and status <> 'opted-out';
  if l.email is null then return null; end if;
  if follow is not null and (l.status <> 'contacted' or l.next_followup is distinct from follow) then return jsonb_build_object('stale', true); end if;
  return jsonb_build_object('to', l.email, 'source', l.source,
    'subject', case when follow is not null then 'Following up on your ' else 'Free KaamSetu listing for ' end || l.role || ' opening in ' || l.location,
    'text', 'Hi ' || l.company || ' team,' || E'\n\n' ||
      case when follow is not null
        then 'I’m following up about your ' || l.role || ' opening in ' || l.location || '. If it’s still active, we can prepare a free KaamSetu listing and share a preview for your approval.'
        else 'I saw your opening for ' || l.role || ' in ' || l.location || '. I’m Rishabh from KaamSetu. Employer accounts and job posts are free during our pilot. If the role is still open, may we prepare a listing from your existing job description for your approval?' end ||
      E'\n\nIf you prefer no further messages, reply and let me know.\n\nRishabh Katiyar\nKaamSetu | Aarvya Global Ventures LLP');
end $$;

-- Admin view of everything the dashboard shows.
create or replace function public.ops_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin(array['admin']);
  return jsonb_build_object(
    'paused', (select paused from private.ops_controls where id = 1), 'today', private.ops_today(),
    'agents', (select jsonb_agg(jsonb_build_object('key', key, 'name', name, 'instruction', instruction) order by position) from private.ops_agents),
    'summary', private.ops_summary(),
    'leads', coalesce((select jsonb_agg(to_jsonb(l) order by l.observed desc, l.company) from (select * from private.ops_leads order by observed desc, company limit 500) l), '[]'),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'payload', t.payload, 'state', t.state, 'attempts', t.attempts,
                         'result', t.result, 'error', t.error, 'created_at', t.created_at) order by t.created_at desc)
                       from (select * from private.ops_tasks order by created_at desc limit 100) t), '[]'),
    'events', coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'action', e.action, 'subject', e.subject) order by e.id desc)
                        from (select * from private.ops_events order by id desc limit 15) e), '[]'));
end $$;

-- Every dashboard action. Mirrors mutate() of the local server, including its validation rules.
create or replace function public.ops_action(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  act text := p->>'action'; v_email text; v_follow date; v_url text; n integer; v_lines text[]; v_status text;
  paused boolean := (select paused from private.ops_controls where id = 1);
begin
  perform private.require_admin(array['admin']);
  if jsonb_typeof(p) <> 'object' or char_length(p::text) > 12000 then raise exception 'Input too large.' using errcode = '22023'; end if;
  case act
  when 'agent' then
    if not exists (select 1 from private.ops_agents where key = p->>'agent') then raise exception 'Unknown agent.' using errcode = '22023'; end if;
    return to_jsonb(private.ops_enqueue('agent', jsonb_build_object('agent', p->>'agent', 'brief', private.ops_text(p->'brief', 1500), 'due', private.ops_date(p->'due'))));
  when 'video' then
    if coalesce(p->>'language', '') not in ('en', 'hi', 'hinglish') then raise exception 'Select a supported language.' using errcode = '22023'; end if;
    select coalesce(array_agg(btrim(x)), '{}') into v_lines from unnest(string_to_array(private.ops_text(p->'script', 1200), E'\n')) x where btrim(x) <> '';
    if cardinality(v_lines) < 2 or cardinality(v_lines) > 8 or exists (select 1 from unnest(v_lines) x where char_length(x) > 90) then
      raise exception 'Use two to eight lines of at most 90 characters each.' using errcode = '22023';
    end if;
    return to_jsonb(private.ops_enqueue('video', jsonb_build_object('title', private.ops_text(p->'title', 70), 'language', p->>'language',
      'lines', to_jsonb(v_lines), 'due', private.ops_date(p->'due'))));
  when 'lead' then
    v_email := lower(private.ops_text(p->'email', 200));
    if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'Enter a business email.' using errcode = '22023'; end if;
    v_url := private.ops_text(p->'source', 600);
    if v_url !~ '^https://[^/@\s]+(/\S*)?$' then raise exception 'Enter a public HTTPS source.' using errcode = '22023'; end if;
    -- Re-entering a lead updates its details but never its status, so an opt-out survives re-entry.
    insert into private.ops_leads (email, company, role, location, source, observed)
    values (v_email, private.ops_text(p->'company', 200), private.ops_text(p->'role', 200), private.ops_text(p->'location', 200), v_url, private.ops_date(p->'observed'))
    on conflict (email) do update set company = excluded.company, role = excluded.role, location = excluded.location,
      source = excluded.source, observed = excluded.observed, updated_at = now();
    perform private.ops_event('lead saved', 'CRM');
    return 'true';
  when 'lead-status' then
    v_status := p->>'status';
    if coalesce(v_status, '') not in ('new', 'contacted', 'replied', 'onboarded', 'opted-out') then raise exception 'Invalid lead status.' using errcode = '22023'; end if;
    v_email := lower(private.ops_text(p->'email', 200));
    v_follow := case when v_status <> 'opted-out' and coalesce(p->>'follow', '') <> '' then private.ops_date(p->'follow') end;
    update private.ops_leads set status = v_status, next_followup = v_follow, updated_at = now() where email = v_email and status <> 'opted-out';
    -- Follow-up drafts that no longer match are withheld; an opt-out withholds every pending draft for that address.
    update private.ops_tasks set state = 'withheld'
     where kind = 'outreach' and state in ('queued', 'review', 'approved') and payload->>'email' = v_email
       and (v_status = 'opted-out' or (payload ? 'follow' and (v_status <> 'contacted' or (payload->>'follow')::date is distinct from v_follow)));
    perform private.ops_event('lead status updated', 'CRM');
    return 'true';
  when 'outreach' then
    v_email := lower(private.ops_text(p->'email', 200));
    if not exists (select 1 from private.ops_leads where email = v_email and status <> 'opted-out') then raise exception 'Lead is missing or opted out.' using errcode = '22023'; end if;
    return to_jsonb(private.ops_enqueue('outreach', jsonb_build_object('email', v_email)));
  when 'pause' then
    if coalesce(p->>'mode', '') not in ('pause', 'resume') then raise exception 'Select pause or resume.' using errcode = '22023'; end if;
    update private.ops_controls set paused = (p->>'mode' = 'pause'), updated_at = now() where id = 1;
    perform private.ops_event(p->>'mode', 'queue');
    perform private.audit('ops.' || (p->>'mode'), 'ops', null, null, '{}'::jsonb);
    return 'true';
  when 'review' then
    if coalesce(p->>'state', '') not in ('approved', 'withheld') then raise exception 'Choose an approval outcome.' using errcode = '22023'; end if;
    if paused then raise exception 'Resume operations before reviewing.' using errcode = '55000'; end if;
    update private.ops_tasks set state = p->>'state' where id = private.ops_text(p->'id', 120) and state = 'review';
    get diagnostics n = row_count;
    if n = 0 then raise exception 'This item is no longer pending review.' using errcode = '55000'; end if;
    perform private.ops_event(p->>'state', p->>'id');
    return 'true';
  when 'retry' then
    update private.ops_tasks set state = 'queued', attempts = 0, ready_at = now(), lease_until = null, error = null
     where id = private.ops_text(p->'id', 120) and state = 'failed';
    perform private.ops_event('manual retry', p->>'id');
    return 'true';
  when 'complete-agent' then
    update private.ops_tasks set state = 'completed', result = coalesce(result, '{}') || jsonb_build_object('completion', private.ops_text(p->'note', 1500))
     where id = private.ops_text(p->'id', 120) and kind = 'agent' and state = 'ready';
    get diagnostics n = row_count;
    if n = 0 then raise exception 'This agent task is not awaiting completion.' using errcode = '55000'; end if;
    perform private.ops_event('agent completion recorded', p->>'id');
    return 'true';
  when 'metric' then
    if coalesce(p->>'kind', '') not in ('marketing', 'API', 'expense') or jsonb_typeof(p->'units') <> 'number' or (p->>'units')::numeric < 0
       or (p ? 'rupees' and p->'rupees' <> 'null'::jsonb and (jsonb_typeof(p->'rupees') <> 'number' or (p->>'rupees')::numeric < 0)) then
      raise exception 'Enter a category and nonnegative amounts.' using errcode = '22023';
    end if;
    insert into private.ops_records (kind, day, name, units, rupees, created_by)
    values (p->>'kind', private.ops_date(p->'day'), private.ops_text(p->'name', 200), (p->>'units')::numeric, coalesce((p->>'rupees')::numeric, 0), auth.uid());
    return 'true';
  else
    raise exception 'Unknown action.' using errcode = '22023';
  end case;
end $$;

-- Worker step (service role): daily report, due follow-up drafts, then every queued non-video task.
create or replace function public.ops_tick(p_limit integer default 50) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t private.ops_tasks; r jsonb; done integer := 0; failed integer := 0; l record;
begin
  if (select auth.uid()) is not null then raise exception 'Not authorised' using errcode = '42501'; end if;
  if (select paused from private.ops_controls where id = 1) then return jsonb_build_object('paused', true); end if;
  perform private.ops_enqueue('report', jsonb_build_object('date', private.ops_today()), 'report-' || private.ops_today());
  for l in select email, next_followup from private.ops_leads where status = 'contacted' and next_followup <= private.ops_today() loop
    perform private.ops_enqueue('outreach', jsonb_build_object('email', l.email, 'follow', l.next_followup),
      'follow-up-' || encode(sha256(convert_to(l.email || E'\n' || l.next_followup, 'UTF8')), 'hex'));
  end loop;
  update private.ops_tasks set state = 'failed', error = 'Worker lease expired after final attempt'
   where state = 'running' and lease_until < now() and attempts >= 3;
  for t in select * from private.ops_tasks
            where kind <> 'video' and attempts < 3 and ((state = 'queued' and ready_at <= now()) or (state = 'running' and lease_until < now()))
            order by ready_at, created_at limit greatest(1, least(coalesce(p_limit, 50), 200)) for update skip locked loop
    begin
      if t.kind = 'report' then
        r := jsonb_build_object('date', t.payload->>'date', 'timezone', 'Asia/Kolkata') || private.ops_summary();
        update private.ops_tasks set state = 'completed', result = r, error = null, attempts = attempts + 1 where id = t.id;
      elsif t.kind = 'outreach' then
        r := private.ops_outreach_draft(t.payload);
        if r is null then raise exception 'Lead is missing or opted out.'; end if;
        update private.ops_tasks set state = case when r ? 'stale' then 'withheld' else 'review' end, result = r, error = null, attempts = attempts + 1 where id = t.id;
      else
        select jsonb_build_object('agent', a.name, 'instruction', a.instruction, 'brief', t.payload->>'brief', 'due', t.payload->>'due',
                 'execution', 'Ready to run in Codex', 'skill', '.agents/skills/kaamsetu-' || a.key || '/SKILL.md') into r
          from private.ops_agents a where a.key = t.payload->>'agent';
        if r is null then raise exception 'Unknown agent.'; end if;
        update private.ops_tasks set state = 'ready', result = r, error = null, attempts = attempts + 1 where id = t.id;
      end if;
      insert into private.ops_events (action, subject) values ((select state from private.ops_tasks where id = t.id), t.id);
      done := done + 1;
    exception when others then
      update private.ops_tasks set attempts = attempts + 1, error = left(sqlerrm, 400),
        state = case when attempts + 1 >= 3 then 'failed' else 'queued' end, ready_at = now() + make_interval(mins => 15 * (attempts + 1))
       where id = t.id;
      insert into private.ops_events (action, subject) values ('retry scheduled', t.id);
      failed := failed + 1;
    end;
  end loop;
  return jsonb_build_object('paused', false, 'processed', done, 'failed', failed,
    'videos_waiting', (select count(*) from private.ops_tasks where kind = 'video' and state = 'queued' and attempts < 3));
end $$;

-- Video rendering (service role): claim with a 30-minute lease, then report the result.
create or replace function public.ops_video_claim(p_limit integer default 3)
returns table (id text, payload jsonb, attempts smallint) language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if (select auth.uid()) is not null then raise exception 'Not authorised' using errcode = '42501'; end if;
  if (select paused from private.ops_controls where id = 1) then return; end if;
  update private.ops_tasks set state = 'failed', error = 'Worker lease expired after final attempt'
   where kind = 'video' and state = 'running' and lease_until < now() and ops_tasks.attempts >= 3;
  return query
  update private.ops_tasks t set state = 'running', lease_until = now() + interval '30 minutes', attempts = t.attempts + 1
   where t.id in (select x.id from private.ops_tasks x where x.kind = 'video' and x.attempts < 3
                    and ((x.state = 'queued' and x.ready_at <= now()) or (x.state = 'running' and x.lease_until < now()))
                  order by x.ready_at, x.created_at limit greatest(1, least(coalesce(p_limit, 3), 10)) for update skip locked)
  returning t.id, t.payload, t.attempts;
end $$;

create or replace function public.ops_video_finish(p_id text, p_ok boolean, p_result jsonb default null, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null then raise exception 'Not authorised' using errcode = '42501'; end if;
  update private.ops_tasks set
    state = case when p_ok then 'review' when attempts >= 3 then 'failed' else 'queued' end,
    result = case when p_ok then p_result else result end,
    error = case when p_ok then null else left(coalesce(p_error, 'Render failed'), 400) end,
    ready_at = case when p_ok then ready_at else now() + make_interval(mins => 15 * attempts) end,
    lease_until = null
   where id = p_id and kind = 'video' and state = 'running';
  insert into private.ops_events (action, subject) values (case when p_ok then 'review' else 'retry scheduled' end, p_id);
end $$;

-- How many videos wait (service role; lets the worker install FFmpeg only when needed).
create or replace function public.ops_video_pending() returns integer language sql stable security definer set search_path = '' as $$
  select case when (select auth.uid()) is not null or (select paused from private.ops_controls where id = 1) then 0
              else (select count(*)::int from private.ops_tasks where kind = 'video' and attempts < 3
                     and ((state = 'queued' and ready_at <= now()) or (state = 'running' and lease_until < now()))) end $$;

-- Rendered videos, thumbnails, subtitles and captions: private, readable only by admins (signed URLs in the app).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ops-media', 'ops-media', false, 52428800, array['video/mp4', 'image/jpeg', 'text/plain'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy ops_media_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'ops-media' and private.is_admin(array['admin']));

revoke all on function private.ops_today(), private.ops_text(jsonb, integer, boolean), private.ops_date(jsonb), private.ops_event(text, text),
  private.ops_enqueue(text, jsonb, text), private.ops_summary(), private.ops_outreach_draft(jsonb) from public, anon, authenticated;
revoke all on function public.ops_state(), public.ops_action(jsonb) from public, anon;
grant execute on function public.ops_state(), public.ops_action(jsonb) to authenticated;
revoke all on function public.ops_tick(integer), public.ops_video_claim(integer), public.ops_video_finish(text, boolean, jsonb, text), public.ops_video_pending() from public, anon, authenticated;
grant execute on function public.ops_tick(integer), public.ops_video_claim(integer), public.ops_video_finish(text, boolean, jsonb, text), public.ops_video_pending() to service_role;

create or replace function public.schema_version()
returns text language sql immutable set search_path = '' as $$ select '202612090001'::text $$;
revoke all on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated, service_role;
