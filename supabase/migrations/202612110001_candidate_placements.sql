-- 202612110001 Candidate sourcing and closing (Phase 3) for Admin → Business Operations.
-- * private.ops_requirements: an employer contact's hiring requirement (role, city, skills, experience, salary, notice).
-- * Matching suggests only KaamSetu candidates who switched on employer discovery, with an active candidate account.
--   Until the candidate allows it, the founder sees no name or contact details (headline, city, experience, skills,
--   expected salary and notice only). Asking sends the candidate a notification; the candidate allows or declines from
--   Notifications and can withdraw later. Details are revealed to the founder (to share with that employer) only after
--   the candidate allowed it, and every reveal is audited.
-- * Pipeline: suggested → asked → consented → shared → interview → offer → joined → retained (30-day check) or left.
-- * private.ops_employer_terms: fee terms the founder agreed with that employer (entered by the founder; none by default).
--   An invoice DRAFT can be prepared only for a joined placement with an offer CTC and agreed terms. Nothing is sent.

create table private.ops_requirements (
  id uuid primary key default gen_random_uuid(),
  email text not null references private.ops_leads(email) on delete cascade,
  title text not null check (char_length(title) between 2 and 160),
  city text check (char_length(city) <= 80),
  skills text[] not null default '{}' check (cardinality(skills) <= 15),
  min_months smallint check (min_months between 0 and 600),
  max_months smallint check (max_months between 0 and 600),
  salary_max integer check (salary_max between 1 and 100000000),
  notice_max smallint check (notice_max between 0 and 365),
  vacancies smallint not null default 1 check (vacancies between 1 and 500),
  status text not null default 'open' check (status in ('open', 'on-hold', 'filled', 'closed')),
  note text check (char_length(note) <= 1000),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (min_months is null or max_months is null or min_months <= max_months)
);
create index ops_requirements_email_idx on private.ops_requirements (email);

create table private.ops_placements (
  id uuid primary key default gen_random_uuid(),
  requirement_id uuid not null references private.ops_requirements(id) on delete cascade,
  candidate_id uuid not null references public.profiles(id) on delete cascade,
  stage text not null default 'suggested' check (stage in ('suggested', 'asked', 'declined', 'consented', 'shared', 'interview',
    'offer', 'joined', 'retained', 'left', 'withdrawn', 'dropped')),
  score smallint not null check (score between 0 and 100),
  reasons text[] not null default '{}',
  asked_at timestamptz,
  consented_at timestamptz,
  shared_at timestamptz,
  interview_at timestamptz,
  ctc_annual integer check (ctc_annual between 1 and 100000000),
  joining_date date,
  note text check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (requirement_id, candidate_id)
);
create index ops_placements_candidate_idx on private.ops_placements (candidate_id);

create table private.ops_placement_events (
  id bigint generated always as identity primary key,
  placement_id uuid not null references private.ops_placements(id) on delete cascade,
  at timestamptz not null default now(),
  stage text not null,
  detail text check (char_length(detail) <= 500),
  actor uuid references public.profiles(id) on delete set null
);
create index ops_placement_events_idx on private.ops_placement_events (placement_id, at desc);

create table private.ops_employer_terms (
  email text primary key references private.ops_leads(email) on delete cascade,
  fee_percent numeric(5,2) not null check (fee_percent > 0 and fee_percent <= 30),
  replacement_days smallint not null default 0 check (replacement_days between 0 and 180),
  payment_days smallint not null default 15 check (payment_days between 0 and 90),
  agreed_on date not null,
  note text check (char_length(note) <= 500),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create sequence private.ops_invoice_seq;
create table private.ops_invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  placement_id uuid unique references private.ops_placements(id) on delete set null,
  email text not null,
  company text not null,
  role text not null,
  candidate_name text not null,
  joining_date date not null,
  ctc_annual integer not null,
  fee_percent numeric(5,2) not null,
  amount_inr integer not null check (amount_inr > 0),
  due_on date not null,
  status text not null default 'draft' check (status in ('draft', 'sent', 'paid', 'void')),
  note text check (char_length(note) <= 500),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table private.ops_requirements enable row level security;
alter table private.ops_placements enable row level security;
alter table private.ops_placement_events enable row level security;
alter table private.ops_employer_terms enable row level security;
alter table private.ops_invoices enable row level security;
revoke all on private.ops_requirements, private.ops_placements, private.ops_placement_events, private.ops_employer_terms,
  private.ops_invoices from public, anon, authenticated, service_role;
revoke all on sequence private.ops_invoice_seq from public, anon, authenticated, service_role;

-- Every stage change is recorded, whoever made it (founder or candidate).
create or replace function private.ops_placement_trail() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.stage is distinct from old.stage then
    insert into private.ops_placement_events (placement_id, stage, detail, actor)
    values (new.id, new.stage, case when tg_op = 'INSERT' then 'Match score ' || new.score else nullif(new.note, coalesce(old.note, '')) end, (select auth.uid()));
  end if;
  return null;
end $$;
create trigger ops_placements_trail after insert or update on private.ops_placements for each row execute function private.ops_placement_trail();

-- Candidate summary without identity (before permission) or with it (after permission).
create or replace function private.ops_candidate_card(p_candidate uuid, p_identity boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'headline', cp.headline, 'city', l.city, 'experience_months', cp.experience_months,
    'expected_salary', private.annual_salary(cp.salary_min, cp.salary_period), 'notice_days', cp.notice_days, 'relocation', cp.relocation,
    'skills', coalesce((select array_agg(s.name order by s.name) from public.candidate_skills cs join public.skills s on s.id = cs.skill_id
                         where cs.candidate_id = cp.user_id), '{}'),
    'available', p.status = 'active' and cp.discovery_enabled)
    || case when p_identity then jsonb_build_object('name', p.display_name, 'email', p.email, 'phone', p.phone) else '{}'::jsonb end
  from public.candidate_profiles cp join public.profiles p on p.id = cp.user_id
  left join public.locations l on l.id = cp.current_location_id
  where cp.user_id = p_candidate;
$$;

-- Score 0-100: skills 50, location 20, salary 15, experience 15. Hard filters: a matching skill (when skills are given),
-- a reachable city, expected salary within budget and notice within the limit (when both sides are known).
create or replace function private.ops_match(p_req uuid) returns table (candidate_id uuid, score integer, reasons text[])
language sql stable security definer set search_path = '' as $$
  with r as (select * from private.ops_requirements where id = p_req),
  c as (
    select cp.user_id, cp.experience_months, cp.notice_days, cp.relocation,
           private.annual_salary(cp.salary_min, cp.salary_period) expected,
           (select count(distinct s.id) from public.candidate_skills cs join public.skills s on s.id = cs.skill_id
             where cs.candidate_id = cp.user_id and lower(s.name) = any(select lower(x) from unnest(r.skills) x)) hits,
           (select lower(l.city) from public.locations l where l.id = cp.current_location_id) home,
           exists (select 1 from public.candidate_locations cl join public.locations l on l.id = cl.location_id
                    where cl.candidate_id = cp.user_id and lower(l.city) = lower(r.city)) preferred,
           r.skills, r.city, r.min_months, r.max_months, r.salary_max, r.notice_max
    from r, public.candidate_profiles cp join public.profiles p on p.id = cp.user_id
    where cp.discovery_enabled and p.status = 'active' and p.account_kind = 'candidate'
  ),
  s as (
    select c.*,
      case when cardinality(c.skills) = 0 then 25 else round(50.0 * least(c.hits, cardinality(c.skills)) / cardinality(c.skills)) end s_skills,
      case when c.city is null then 20 when c.home = lower(c.city) then 20 when c.preferred then 15 when c.relocation = 'anywhere_india' then 10 else 0 end s_loc,
      case when c.salary_max is null or c.expected is null then 8 else 15 end s_sal,
      case when c.experience_months is null or (c.min_months is null and c.max_months is null) then 8
           when c.max_months is not null and c.experience_months > c.max_months then 8 else 15 end s_exp
    from c
    where (cardinality(c.skills) = 0 or c.hits > 0)
      and (c.city is null or c.home = lower(c.city) or c.preferred or c.relocation = 'anywhere_india')
      and (c.salary_max is null or c.expected is null or c.expected <= c.salary_max)
      and (c.notice_max is null or c.notice_days is null or c.notice_days <= c.notice_max)
      and (c.min_months is null or coalesce(c.experience_months, 0) >= c.min_months)
  )
  select s.user_id, (s.s_skills + s.s_loc + s.s_sal + s.s_exp)::integer,
    array_remove(array[
      case when cardinality(s.skills) > 0 then s.hits || ' of ' || cardinality(s.skills) || ' skills' end,
      case when s.city is null then null when s.home = lower(s.city) then 'lives in ' || s.city when s.preferred then 'prefers ' || s.city else 'will relocate' end,
      case when s.salary_max is not null and s.expected is not null then 'salary within budget' end,
      case when s.notice_max is not null and s.notice_days is not null then s.notice_days || ' days notice' end], null)
  from s order by 2 desc, s.user_id limit 50;
$$;

create or replace function public.ops_placement_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin(array['admin']);
  return jsonb_build_object(
    'today', private.ops_today(),
    'requirements', coalesce((select jsonb_agg(to_jsonb(q) || jsonb_build_object('company', l.company,
        'counts', (select coalesce(jsonb_object_agg(stage, n), '{}') from (select stage, count(*) n from private.ops_placements where requirement_id = q.id group by stage) x))
        order by (q.status = 'open') desc, q.created_at desc)
      from (select * from private.ops_requirements order by created_at desc limit 200) q join private.ops_leads l on l.email = q.email), '[]'),
    'placements', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'requirement_id', x.requirement_id, 'stage', x.stage, 'score', x.score,
        'reasons', x.reasons, 'asked_at', x.asked_at, 'consented_at', x.consented_at, 'shared_at', x.shared_at, 'interview_at', x.interview_at,
        'ctc_annual', x.ctc_annual, 'joining_date', x.joining_date, 'note', x.note, 'updated_at', x.updated_at,
        'check_due', x.stage = 'joined' and x.joining_date + 30 <= private.ops_today(),
        'invoice', (select i.number from private.ops_invoices i where i.placement_id = x.id),
        'candidate', private.ops_candidate_card(x.candidate_id, x.stage in ('consented', 'shared', 'interview', 'offer', 'joined', 'retained', 'left')))
        order by x.score desc, x.created_at)
      from (select * from private.ops_placements order by updated_at desc limit 500) x), '[]'),
    'terms', coalesce((select jsonb_agg(to_jsonb(t) - 'updated_by' || jsonb_build_object('company', l.company))
      from private.ops_employer_terms t join private.ops_leads l on l.email = t.email), '[]'),
    'invoices', coalesce((select jsonb_agg(to_jsonb(i) - 'created_by' order by i.created_at desc)
      from (select * from private.ops_invoices order by created_at desc limit 100) i), '[]'));
end $$;

create or replace function public.ops_placement_history(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin(array['admin']);
  return coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'stage', e.stage, 'detail', e.detail) order by e.at desc, e.id desc)
    from private.ops_placement_events e where e.placement_id = p_id), '[]');
end $$;

create or replace function public.ops_placement_action(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid; req private.ops_requirements; pl private.ops_placements; lead private.ops_leads; terms private.ops_employer_terms;
  v_id uuid; v_to text; v_skills text[]; added integer := 0; card jsonb; v_number text; v_amount integer;
begin
  uid := private.require_admin(array['admin']);
  if jsonb_typeof(p) is distinct from 'object' or pg_column_size(p) > 6000 then raise exception 'Input is too large.' using errcode = '22023'; end if;
  case p->>'action'
    when 'requirement' then
      select * into lead from private.ops_leads where email = lower(private.ops_text(p->'email', 200));
      if not found then raise exception 'Choose an employer contact from Leads first.' using errcode = '22023'; end if;
      if lead.status in ('opted-out', 'bounced') then raise exception 'This employer contact has opted out or bounced.' using errcode = '22023'; end if;
      if jsonb_typeof(coalesce(p->'skills', '[]')) <> 'array' or jsonb_array_length(coalesce(p->'skills', '[]')) > 15 then
        raise exception 'Enter at most 15 skills.' using errcode = '22023';
      end if;
      select coalesce(array_agg(distinct private.ops_text(x, 60)), '{}') into v_skills from jsonb_array_elements(coalesce(p->'skills', '[]')) x;
      insert into private.ops_requirements (id, email, title, city, skills, min_months, max_months, salary_max, notice_max, vacancies, note, created_by)
      values (coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()), lead.email, private.ops_text(p->'title', 160), nullif(private.ops_text(p->'city', 80, true), ''), v_skills,
        nullif(p->>'min_months', '')::smallint, nullif(p->>'max_months', '')::smallint, nullif(p->>'salary_max', '')::integer,
        nullif(p->>'notice_max', '')::smallint, coalesce(nullif(p->>'vacancies', '')::smallint, 1), nullif(private.ops_text(p->'note', 1000, true), ''), uid)
      on conflict (id) do update set title = excluded.title, city = excluded.city, skills = excluded.skills, min_months = excluded.min_months,
        max_months = excluded.max_months, salary_max = excluded.salary_max, notice_max = excluded.notice_max, vacancies = excluded.vacancies,
        note = excluded.note, updated_at = now()
      where ops_requirements.email = excluded.email
      returning id into v_id;
      if v_id is null then raise exception 'Requirement is unavailable.' using errcode = '22023'; end if;
      perform private.ops_event('requirement saved', lead.company || ' · ' || (p->>'title'));
      return to_jsonb(v_id);
    when 'requirement-status' then
      v_to := p->>'status';
      if v_to not in ('open', 'on-hold', 'filled', 'closed') then raise exception 'Invalid requirement status.' using errcode = '22023'; end if;
      update private.ops_requirements set status = v_to, updated_at = now() where id = (p->>'id')::uuid;
      if not found then raise exception 'Requirement is unavailable.' using errcode = '22023'; end if;
      perform private.ops_event('requirement ' || v_to, p->>'id');
    when 'suggest' then
      select * into req from private.ops_requirements where id = (p->>'id')::uuid and status = 'open';
      if not found then raise exception 'Open the requirement before finding candidates.' using errcode = '22023'; end if;
      insert into private.ops_placements (requirement_id, candidate_id, score, reasons)
      select req.id, m.candidate_id, m.score, m.reasons from private.ops_match(req.id) m where m.score >= 40
      order by m.score desc limit 20
      on conflict (requirement_id, candidate_id) do nothing;
      get diagnostics added = row_count;
      perform private.ops_event('candidates suggested', req.title || ' · ' || added);
      return to_jsonb(added);
    when 'ask' then
      select x.* into pl from private.ops_placements x where x.id = (p->>'id')::uuid and x.stage = 'suggested' for update;
      if not found then raise exception 'Only a suggested candidate can be asked.' using errcode = '22023'; end if;
      select * into req from private.ops_requirements where id = pl.requirement_id;
      select * into lead from private.ops_leads where email = req.email;
      if not exists (select 1 from public.candidate_profiles cp join public.profiles pr on pr.id = cp.user_id
                      where cp.user_id = pl.candidate_id and cp.discovery_enabled and pr.status = 'active') then
        raise exception 'This candidate is no longer open to employers.' using errcode = '22023';
      end if;
      update private.ops_placements set stage = 'asked', asked_at = now(), updated_at = now() where id = pl.id;
      perform private.notify(pl.candidate_id, 'placement.permission', 'An employer opening may suit you',
        req.title || coalesce(' in ' || req.city, '') || ' at ' || lead.company
        || '. KaamSetu will share your profile with this employer only if you allow it. Open Notifications to allow or decline.');
      perform private.ops_event('candidate asked', pl.id::text);
    when 'share' then
      select x.* into pl from private.ops_placements x where x.id = (p->>'id')::uuid and x.stage in ('consented', 'shared', 'interview', 'offer') for update;
      if not found then raise exception 'The candidate has not allowed sharing.' using errcode = '22023'; end if;
      card := private.ops_candidate_card(pl.candidate_id, true);
      if pl.stage = 'consented' then update private.ops_placements set stage = 'shared', shared_at = now(), updated_at = now() where id = pl.id; end if;
      perform private.audit('ops.placement.share', 'profile', pl.candidate_id, null, jsonb_build_object('placement', pl.id));
      return card;
    when 'stage' then
      select x.* into pl from private.ops_placements x where x.id = (p->>'id')::uuid for update;
      if not found then raise exception 'Candidate is unavailable.' using errcode = '22023'; end if;
      v_to := p->>'stage';
      if not (v_to, pl.stage) in (('dropped', 'suggested'), ('dropped', 'asked'), ('dropped', 'consented'), ('dropped', 'shared'),
          ('dropped', 'interview'), ('dropped', 'offer'), ('interview', 'shared'), ('interview', 'interview'), ('offer', 'shared'),
          ('offer', 'interview'), ('joined', 'offer'), ('retained', 'joined'), ('left', 'joined')) then
        raise exception 'This step is not possible from %.', pl.stage using errcode = '22023';
      end if;
      if v_to = 'interview' and nullif(p->>'interview_at', '') is null then raise exception 'Enter the interview date and time.' using errcode = '22023'; end if;
      if v_to = 'offer' and coalesce(nullif(p->>'ctc_annual', '')::integer, 0) <= 0 then raise exception 'Enter the offered annual CTC.' using errcode = '22023'; end if;
      if v_to = 'joined' and nullif(p->>'joining_date', '') is null then raise exception 'Enter the joining date.' using errcode = '22023'; end if;
      if v_to = 'retained' and pl.joining_date + 30 > private.ops_today() then raise exception 'The 30-day check is due on %.', pl.joining_date + 30 using errcode = '22023'; end if;
      update private.ops_placements set stage = v_to, updated_at = now(),
        interview_at = case when v_to = 'interview' then (p->>'interview_at')::timestamptz else interview_at end,
        ctc_annual = case when v_to = 'offer' then (p->>'ctc_annual')::integer else ctc_annual end,
        joining_date = case when v_to = 'joined' then private.ops_date(p->'joining_date') else joining_date end,
        note = coalesce(nullif(private.ops_text(p->'note', 1000, true), ''), note)
      where id = pl.id;
      if v_to = 'joined' then
        update private.ops_requirements r set status = 'filled', updated_at = now() where r.id = pl.requirement_id and r.status = 'open'
          and (select count(*) from private.ops_placements where requirement_id = r.id and stage in ('joined', 'retained')) >= r.vacancies;
      end if;
      perform private.ops_event('placement ' || v_to, pl.id::text);
    when 'note' then
      update private.ops_placements set note = private.ops_text(p->'note', 1000), updated_at = now() where id = (p->>'id')::uuid returning * into pl;
      if not found then raise exception 'Candidate is unavailable.' using errcode = '22023'; end if;
      insert into private.ops_placement_events (placement_id, stage, detail, actor) values (pl.id, 'note', pl.note, uid);
    when 'terms' then
      select * into lead from private.ops_leads where email = lower(private.ops_text(p->'email', 200));
      if not found then raise exception 'Choose an employer contact from Leads first.' using errcode = '22023'; end if;
      insert into private.ops_employer_terms (email, fee_percent, replacement_days, payment_days, agreed_on, note, updated_by)
      values (lead.email, (p->>'fee_percent')::numeric, coalesce(nullif(p->>'replacement_days', '')::smallint, 0),
        coalesce(nullif(p->>'payment_days', '')::smallint, 15), private.ops_date(p->'agreed_on'), nullif(private.ops_text(p->'note', 500, true), ''), uid)
      on conflict (email) do update set fee_percent = excluded.fee_percent, replacement_days = excluded.replacement_days,
        payment_days = excluded.payment_days, agreed_on = excluded.agreed_on, note = excluded.note, updated_by = uid, updated_at = now();
      perform private.audit('ops.terms', 'ops_lead', null, null, jsonb_build_object('company', lead.company, 'fee_percent', p->>'fee_percent'));
      perform private.ops_event('fee terms saved', lead.company);
    when 'invoice' then
      select x.* into pl from private.ops_placements x where x.id = (p->>'id')::uuid and x.stage in ('joined', 'retained') for update;
      if not found then raise exception 'An invoice draft needs a joined candidate.' using errcode = '22023'; end if;
      if exists (select 1 from private.ops_invoices where placement_id = pl.id) then raise exception 'This placement already has an invoice.' using errcode = '22023'; end if;
      select * into req from private.ops_requirements where id = pl.requirement_id;
      select * into lead from private.ops_leads where email = req.email;
      select * into terms from private.ops_employer_terms where email = req.email;
      if not found then raise exception 'Save the fee terms agreed with this employer first.' using errcode = '22023'; end if;
      if pl.ctc_annual is null then raise exception 'Enter the offered annual CTC first.' using errcode = '22023'; end if;
      v_amount := round(pl.ctc_annual * terms.fee_percent / 100.0);
      v_number := 'KS-' || to_char(private.ops_today(), 'YYYY') || '-' || lpad(nextval('private.ops_invoice_seq')::text, 4, '0');
      insert into private.ops_invoices (number, placement_id, email, company, role, candidate_name, joining_date, ctc_annual, fee_percent, amount_inr, due_on, created_by)
      values (v_number, pl.id, lead.email, lead.company, req.title,
        coalesce((select display_name from public.profiles where id = pl.candidate_id), 'Candidate'), pl.joining_date, pl.ctc_annual,
        terms.fee_percent, v_amount, private.ops_today() + terms.payment_days, uid)
      returning id into v_id;
      perform private.ops_event('invoice draft prepared', v_number);
      return to_jsonb(v_number);
    when 'invoice-status' then
      v_to := p->>'status';
      if v_to not in ('sent', 'paid', 'void') then raise exception 'Invalid invoice status.' using errcode = '22023'; end if;
      update private.ops_invoices set status = v_to, updated_at = now(), note = coalesce(nullif(private.ops_text(p->'note', 500, true), ''), note)
      where id = (p->>'id')::uuid and (status = 'draft' or (status = 'sent' and v_to in ('paid', 'void')));
      if not found then raise exception 'This invoice cannot move to %.', v_to using errcode = '22023'; end if;
      perform private.audit('ops.invoice.' || v_to, 'ops_invoice', (p->>'id')::uuid);
    else raise exception 'Unknown placement action.' using errcode = '22023';
  end case;
  return 'true';
exception when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow
    or check_violation or not_null_violation then
  raise exception 'Check the numbers and dates you entered.' using errcode = '22023';
end $$;

-- Candidate side: requests to share their profile, and the answer.
create or replace function public.my_placement_requests() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'stage', x.stage, 'title', r.title, 'city', r.city, 'company', l.company,
      'asked_at', x.asked_at) order by x.asked_at desc)
    from private.ops_placements x join private.ops_requirements r on r.id = x.requirement_id join private.ops_leads l on l.email = r.email
    where x.candidate_id = uid and x.stage <> 'suggested' and (x.stage <> 'dropped' or x.asked_at is not null)), '[]');
end $$;

create or replace function public.respond_placement(p_id uuid, p_allow boolean) returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user(); pl private.ops_placements;
begin
  select * into pl from private.ops_placements where id = p_id and candidate_id = uid for update;
  if not found then raise exception 'This request is no longer available.' using errcode = '22023'; end if;
  if p_allow and pl.stage = 'asked' then
    update private.ops_placements set stage = 'consented', consented_at = now(), updated_at = now() where id = pl.id;
  elsif not p_allow and pl.stage = 'asked' then
    update private.ops_placements set stage = 'declined', updated_at = now() where id = pl.id;
  elsif not p_allow and pl.stage in ('consented', 'shared', 'interview', 'offer') then
    update private.ops_placements set stage = 'withdrawn', updated_at = now() where id = pl.id;
  else raise exception 'This request is no longer available.' using errcode = '22023';
  end if;
  perform private.audit(case when p_allow then 'placement.allowed' else 'placement.declined' end, 'ops_placement', pl.id);
  return (select stage from private.ops_placements where id = pl.id);
end $$;

revoke all on function private.ops_placement_trail(), private.ops_candidate_card(uuid, boolean), private.ops_match(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.ops_placement_state(), public.ops_placement_history(uuid), public.ops_placement_action(jsonb),
  public.my_placement_requests(), public.respond_placement(uuid, boolean) from public, anon;
grant execute on function public.ops_placement_state(), public.ops_placement_history(uuid), public.ops_placement_action(jsonb),
  public.my_placement_requests(), public.respond_placement(uuid, boolean) to authenticated;

create or replace function public.schema_version()
returns text language sql immutable set search_path = '' as $$ select '202612110001'::text $$;
revoke all on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated, service_role;
