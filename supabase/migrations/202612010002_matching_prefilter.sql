-- 202612010002 job_feed and search_candidates: filter first, score last. Results are unchanged (tests/db/matching.test.mjs
-- compares them with the previous definitions on the fixtures).
-- * job_feed: published status, category, place, work mode, employment type, salary, experience, text query and "saved
--   only" are applied before match_score runs. private.job_is_public still decides visibility (it also requires
--   status = 'published', so the cheap indexed status filter cannot drop a visible job). For sorts other than "match" the
--   page is chosen first and only those rows are scored.
-- * search_candidates: the same 500 most recently updated consenting profiles are considered, but profiles that
--   match_score would mark ineligible for work mode or employment type are dropped before scoring (NULL preferences are
--   kept, exactly as match_score treats them).

create or replace function public.job_feed(
  p_query text default null, p_city text default null, p_locality text default null,
  p_min_salary integer default null, p_max_exp_months integer default null, p_work_mode text default null,
  p_category uuid default null, p_employment_type text default null, p_sort text default 'match',
  p_saved_only boolean default false, p_limit integer default 30, p_offset integer default 0)
returns table (job_id uuid, title text, company_id uuid, company_name text, company_verified boolean, city text, locality text,
  work_mode text, employment_type text, salary_min integer, salary_max integer, salary_period text, annual_max numeric,
  experience_min_months integer, published_at timestamptz, skills text[], saved boolean, applied boolean,
  score numeric, eligible boolean, match jsonb)
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user(); q text := nullif(trim(coalesce(p_query, '')), '');
        lim integer := least(greatest(coalesce(p_limit, 30), 1), 100); off integer := greatest(coalesce(p_offset, 0), 0);
begin
  return query
  with f as materialized (
    select j.id as job_id, j.title as title, c.id as company_id, c.display_name as company_name,
      (c.verification_status = 'approved') as company_verified, l.city as city, l.locality as locality,
      j.work_mode as work_mode, j.employment_type as employment_type, j.salary_min as salary_min, j.salary_max as salary_max,
      j.salary_period as salary_period, private.annual_salary(j.salary_max, j.salary_period) as annual_max,
      j.experience_min_months as experience_min_months, j.published_at as published_at,
      exists (select 1 from public.saved_jobs sj where sj.job_id = j.id and sj.candidate_id = uid) as saved
    from public.jobs j
    join public.companies c on c.id = j.company_id
    left join public.locations l on l.id = j.location_id
    where j.status = 'published'
      and (p_category is null or j.category_id = p_category)
      and (p_work_mode is null or j.work_mode = p_work_mode)
      and (p_employment_type is null or j.employment_type = p_employment_type)
      and (p_max_exp_months is null or j.experience_min_months <= p_max_exp_months)
      and (p_city is null or l.city = p_city or j.work_mode = 'remote')
      and (p_locality is null or l.locality = p_locality)
      and (p_min_salary is null or private.annual_salary(j.salary_max, j.salary_period) >= p_min_salary)
      and (not p_saved_only or exists (select 1 from public.saved_jobs sj where sj.job_id = j.id and sj.candidate_id = uid))
      and (q is null or j.title ilike '%' || q || '%' or c.display_name ilike '%' || q || '%'
           or exists (select 1 from public.job_skills js join public.skills s on s.id = js.skill_id where js.job_id = j.id and s.name ilike '%' || q || '%'))
      and private.job_is_public(j.id)
  ), page as (
    -- Non-match sorts do not depend on the score: number the rows in the final order and keep only the requested page.
    select f.*, case when p_sort = 'match' then null
                     else row_number() over (order by case when p_sort = 'salary' then f.annual_max end desc nulls last, f.published_at desc, f.job_id) end as rn
      from f
  ), s as materialized (
    select page.*, private.match_score(uid, page.job_id) as v
      from page where p_sort = 'match' or page.rn between off + 1 and off + lim
  )
  select s.job_id, s.title, s.company_id, s.company_name, s.company_verified, s.city, s.locality, s.work_mode, s.employment_type,
    s.salary_min, s.salary_max, s.salary_period, s.annual_max, s.experience_min_months, s.published_at,
    coalesce((select array_agg(sk.name order by sk.name) from public.job_skills js join public.skills sk on sk.id = js.skill_id where js.job_id = s.job_id), '{}'::text[]),
    s.saved,
    exists (select 1 from public.applications a where a.job_id = s.job_id and a.candidate_id = uid),
    (s.v->>'score')::numeric, (s.v->>'eligible')::boolean, s.v
  from s
  order by
    case when p_sort = 'match' then (s.v->>'eligible')::boolean::int end desc nulls last,
    case when p_sort = 'match' then (s.v->>'score')::numeric end desc nulls last,
    case when p_sort = 'salary' then s.annual_max end desc nulls last,
    s.published_at desc, s.job_id
  limit lim offset case when p_sort = 'match' then off else 0 end;
end $$;

create or replace function public.search_candidates(
  p_job uuid, p_skill text default null, p_city text default null,
  p_min_months integer default null, p_max_months integer default null, p_max_salary integer default null, p_limit integer default 25)
returns table (candidate_id uuid, headline text, city text, locality text, experience_months integer,
               expected_salary integer, salary_period text, notice_days integer, skills text[], score numeric, match jsonb)
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user(); j public.jobs%rowtype; lim integer := least(greatest(coalesce(p_limit, 25), 1), 50);
begin
  select * into j from public.jobs where id = p_job;
  if j.id is null or not private.is_company_member(j.company_id, array['owner','recruiter']::public.company_role[]) then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if not private.job_is_public(p_job) then raise exception 'Candidate discovery requires a published job of a verified company' using errcode = '55000'; end if;
  perform private.enforce_quota('candidate.search', j.company_id, null, 60, interval '1 hour');
  perform private.audit('candidate.search', 'job', p_job, j.company_id,
    jsonb_build_object('skill', left(p_skill, 60), 'city', left(p_city, 60), 'min_months', p_min_months, 'max_months', p_max_months));
  return query
  with w as materialized (
    select cp.user_id, cp.headline, l.city, l.locality, cp.experience_months, cp.salary_min, cp.salary_period, cp.notice_days,
      cp.work_modes, cp.employment_types
    from public.candidate_profiles cp
    join public.profiles p on p.id = cp.user_id and p.status = 'active' and p.account_kind = 'candidate'
    left join public.locations l on l.id = cp.current_location_id
    where cp.discovery_enabled
      and not exists (select 1 from public.applications a where a.job_id = p_job and a.candidate_id = cp.user_id)
      and not exists (select 1 from public.job_invitations i where i.job_id = p_job and i.candidate_id = cp.user_id)
      and (p_city is null or l.city = p_city)
      and (p_min_months is null or cp.experience_months >= p_min_months)
      and (p_max_months is null or cp.experience_months <= p_max_months)
      and (p_max_salary is null or cp.salary_min is null or private.annual_salary(cp.salary_min, cp.salary_period) <= p_max_salary)
      and (p_skill is null or exists (select 1 from public.candidate_skills cs join public.skills s on s.id = cs.skill_id
            where cs.candidate_id = cp.user_id and cs.confirmed and lower(s.name) = lower(trim(p_skill))))
    order by cp.updated_at desc
    limit 500
  ), scored as materialized (
    -- match_score marks these ineligible ("work_mode_not_preferred", "employment_type_not_preferred"); skip scoring them.
    select w.*, private.match_score(w.user_id, p_job) as m
      from w
     where (j.work_mode = any(w.work_modes)) is not false and (j.employment_type = any(w.employment_types)) is not false
  )
  select q.user_id, q.headline, q.city, q.locality, q.experience_months, q.salary_min, q.salary_period, q.notice_days,
    coalesce((select array_agg(s.name order by s.name) from public.candidate_skills cs join public.skills s on s.id = cs.skill_id
              where cs.candidate_id = q.user_id and cs.confirmed), '{}'::text[]),
    (q.m->>'score')::numeric, q.m
  from scored q
  where (q.m->>'eligible')::boolean
  order by (q.m->>'score')::numeric desc, q.user_id
  limit lim;
end $$;

-- Supporting indexes for the cheap filters (all partial on published jobs / consenting candidates).
create index if not exists jobs_published_category_idx on public.jobs (category_id, published_at desc) where status = 'published';
create index if not exists jobs_published_location_idx on public.jobs (location_id) where status = 'published';
create index if not exists jobs_published_mode_type_idx on public.jobs (work_mode, employment_type) where status = 'published';
create index if not exists locations_city_locality_idx on public.locations (city, locality);
create index if not exists candidate_profiles_discovery_idx on public.candidate_profiles (updated_at desc) where discovery_enabled;

create or replace function public.schema_version()
returns text language sql immutable set search_path = '' as $$ select '202612010002'::text $$;
revoke all on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated, service_role;
