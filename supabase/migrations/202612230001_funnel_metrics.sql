-- 202612230001 Founder funnel metrics (Phase 1C follow-up): one admin-only RPC returning aggregate
-- counts only — no names, emails or candidate data — so the founder (and an investor) can see the
-- whole funnel on one screen: supply, demand, outreach and placements.

create or replace function public.ops_funnel_metrics() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin(array['admin']);
  return jsonb_build_object(
    'today', private.ops_today(),
    'profiles', (select count(*) from public.profiles),
    'candidates', (select count(*) from public.candidate_profiles),
    'candidates_discoverable', (select count(*) from public.candidate_profiles where discovery_enabled),
    'resumes', (select count(*) from public.resumes where deleted_at is null),
    'companies', (select count(*) from public.companies),
    'companies_approved', (select count(*) from public.companies where verification_status = 'approved'),
    'jobs_by_status', coalesce((select jsonb_object_agg(status, n) from
      (select status, count(*) n from public.jobs group by status) s), '{}'),
    'applications', (select count(*) from public.applications),
    'applications_7d', (select count(*) from public.applications where applied_at >= now() - interval '7 days'),
    'applications_30d', (select count(*) from public.applications where applied_at >= now() - interval '30 days'),
    'applications_hired', (select count(*) from public.applications where stage = 'hired'),
    'interviews', (select count(*) from public.interviews),
    'sourcing_feeds', (select count(*) from private.ops_sourcing_feeds where active),
    'sourcing_openings_open', (select count(*) from private.ops_sourcing_openings where closed_at is null),
    'sourcing_openings_fresh_30d', (select count(*) from private.ops_sourcing_openings
      where closed_at is null and posted_on >= private.ops_today() - 30),
    'employer_contacts', (select count(*) from private.ops_employer_contacts),
    'employer_contacts_verified', (select count(*) from private.ops_employer_contacts where verification = 'verified'),
    'leads_by_status', coalesce((select jsonb_object_agg(status, n) from
      (select status, count(*) n from private.ops_leads group by status) s), '{}'),
    'introductions_sent', (select count(*) from private.ops_lead_events where kind = 'sent'),
    'employer_replies', (select count(*) from private.ops_lead_events where kind = 'reply'),
    'placements_by_stage', coalesce((select jsonb_object_agg(stage, n) from
      (select stage, count(*) n from private.ops_placements group by stage) s), '{}'),
    'hires_joined', (select count(*) from public.hiring_milestones
      where kind = 'joined_day_1' and status = 'confirmed'));
end $$;
revoke all on function public.ops_funnel_metrics() from public, anon, authenticated, service_role;
grant execute on function public.ops_funnel_metrics() to authenticated;

create or replace function public.schema_version() returns text
language sql stable security definer set search_path = '' as $$ select '202612230001'::text $$;
revoke all on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated, service_role;
