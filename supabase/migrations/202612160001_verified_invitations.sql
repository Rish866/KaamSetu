-- 202612160001 Verified employer invitations (Phase C, part 2, of docs/KIRO_AUTOMATION_HANDOFF.md).
-- Builds on the existing marketplace invitations (public.job_invitations, invite_candidate, respond_to_invitation),
-- whose behaviour is unchanged.
-- * A verified employer (owner or recruiter of an approved company) invites a candidate who switched on employer
--   discovery to a published opening the employer confirmed in the last 30 days. The invitation states the shift and
--   how many days the employer will take to respond after the candidate accepts. KaamSetu adds the salary range,
--   location and the rule-based reasons the role matches.
-- * Before the candidate accepts, the employer sees no name or contact details. Accepting is consent to share the
--   profile for that opening only (it creates the application). Phone and email are shared only if the candidate also
--   ticks that for that opening; this per-opening choice also governs Applicants → contact (get_applicant_contact),
--   whatever the candidate's global contact-sharing setting. The candidate can decline, or withdraw later, which withdraws the application and
--   stops contact sharing. Hiring decisions stay with the employer.
-- * Every step is logged (private.invitation_events, audit) and, for employers onboarded through Business Operations,
--   in the CRM history of that employer contact. A daily run reminds candidates once after 3 days and tells the employer
--   once when its promised response date has passed.

create table private.invitation_details (
  invitation_id uuid primary key references public.job_invitations(id) on delete cascade,
  shift text not null check (char_length(shift) between 2 and 100),
  respond_days smallint not null check (respond_days between 2 and 14),
  respond_by date,
  fit jsonb not null default '[]',
  share_contact boolean not null default false,
  consent_at timestamptz,
  withdrawn_at timestamptz,
  reminder_sent_at timestamptz,
  overdue_notified_at timestamptz
);
create table private.invitation_events (
  id bigint generated always as identity primary key,
  invitation_id uuid not null references public.job_invitations(id) on delete cascade,
  at timestamptz not null default now(),
  kind text not null check (kind in ('sent', 'accepted', 'declined', 'withdrawn', 'reminded', 'overdue', 'contact-shared', 'contact-viewed')),
  actor uuid references public.profiles(id) on delete set null
);
create index invitation_events_idx on private.invitation_events (invitation_id, at);
alter table private.invitation_details enable row level security;
alter table private.invitation_events enable row level security;
revoke all on private.invitation_details, private.invitation_events from public, anon, authenticated, service_role;

alter table private.ops_lead_events drop constraint if exists ops_lead_events_kind_check;
alter table private.ops_lead_events add constraint ops_lead_events_kind_check check (kind in ('created', 'status', 'drafted', 'approved',
  'withheld', 'sent', 'reply', 'bounce', 'opt-out', 'note', 'listing-link', 'permission', 'declined', 'published', 'invitation'));

-- Log an invitation step, and mirror it into the CRM history when the company came from a Business Operations listing.
create or replace function private.invitation_log(p_invitation uuid, p_kind text) returns void language plpgsql security definer set search_path = '' as $$
declare v_email text; v_title text;
begin
  insert into private.invitation_events (invitation_id, kind, actor) values (p_invitation, p_kind, auth.uid());
  select li.email, j.title into v_email, v_title from public.job_invitations i join public.jobs j on j.id = i.job_id
    join private.ops_listings li on li.company_id = j.company_id where i.id = p_invitation order by li.updated_at desc limit 1;
  if v_email is not null then
    insert into private.ops_lead_events (email, kind, detail, actor) values (v_email, 'invitation', left('Candidate invitation for ' || v_title || ': ' || p_kind, 500), auth.uid());
  end if;
end $$;

create or replace function private.invitation_fit(p_candidate uuid, p_job uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.e order by x.w desc), '[]') from (
    select c.value->>'explanation' e, (c.value->>'score')::numeric * (c.value->>'weight')::numeric w
    from jsonb_each(private.match_score(p_candidate, p_job)->'components') c
    where c.key in ('skills', 'location', 'salary', 'experience') and not (c.value->>'missing')::boolean and (c.value->>'score')::numeric >= 60
    order by 2 desc limit 3) x;
$$;

create or replace function public.invite_candidate_verified(p_job uuid, p_candidate uuid, p_shift text, p_respond_days integer, p_message text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user(); j public.jobs%rowtype; inv uuid; v_shift text := btrim(coalesce(p_shift, ''));
begin
  select * into j from public.jobs where id = p_job;
  if j.id is null or not private.is_company_member(j.company_id, array['owner','recruiter']::public.company_role[]) then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if not private.job_is_public(p_job) then raise exception 'Only published jobs of verified companies can invite candidates' using errcode = '55000'; end if;
  if coalesce(j.last_confirmed_at, j.published_at) < now() - interval '30 days' then
    raise exception 'Confirm that this job is still open before inviting candidates' using errcode = '55000';
  end if;
  if char_length(v_shift) not between 2 and 100 then raise exception 'State the shift and working hours' using errcode = '22023'; end if;
  if p_respond_days is null or p_respond_days not between 2 and 14 then
    raise exception 'Choose how many days (2 to 14) you will take to respond after the candidate accepts' using errcode = '22023';
  end if;
  inv := public.invite_candidate(p_job, p_candidate, p_message);   -- existing checks: discovery on, not applied, not invited, daily quota
  insert into private.invitation_details (invitation_id, shift, respond_days, fit) values (inv, v_shift, p_respond_days, private.invitation_fit(p_candidate, p_job));
  perform private.invitation_log(inv, 'sent');
  return inv;
end $$;

-- Candidate view: the existing fields plus location, work mode, shift, fit reasons and the response promise.
create or replace function public.my_invitations()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'job_id', j.id, 'title', j.title, 'company', c.display_name,
      'message', i.message, 'status', i.status, 'expires_at', i.expires_at, 'salary_min', j.salary_min, 'salary_max', j.salary_max,
      'salary_period', j.salary_period, 'created_at', i.created_at,
      'city', l.city, 'locality', l.locality, 'work_mode', j.work_mode, 'verified', d.invitation_id is not null, 'shift', d.shift,
      'respond_days', d.respond_days, 'respond_by', d.respond_by, 'fit', d.fit, 'share_contact', coalesce(d.share_contact, false),
      'withdrawn', d.withdrawn_at is not null, 'job_open', private.job_is_public(j.id)) order by i.created_at desc)
    from public.job_invitations i join public.jobs j on j.id = i.job_id join public.companies c on c.id = j.company_id
    left join public.locations l on l.id = j.location_id left join private.invitation_details d on d.invitation_id = i.id
    where i.candidate_id = uid), '[]'::jsonb);
end $$;

create or replace function public.respond_verified_invitation(p_invitation uuid, p_accept boolean, p_share_contact boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user(); d private.invitation_details;
begin
  select dd.* into d from private.invitation_details dd join public.job_invitations i on i.id = dd.invitation_id
    where dd.invitation_id = p_invitation and i.candidate_id = uid for update of dd;
  perform public.respond_to_invitation(p_invitation, p_accept);   -- existing rules: own, pending, not expired, job open
  if d.invitation_id is null then return; end if;                  -- a marketplace invitation without the verified details
  if p_accept then
    update private.invitation_details set consent_at = now(), share_contact = coalesce(p_share_contact, false),
      respond_by = private.ops_today() + respond_days where invitation_id = p_invitation;
    perform private.invitation_log(p_invitation, 'accepted');
    if coalesce(p_share_contact, false) then perform private.invitation_log(p_invitation, 'contact-shared'); end if;
  else
    perform private.invitation_log(p_invitation, 'declined');
  end if;
end $$;

-- Withdraw after accepting: the application is withdrawn and contact sharing stops for this opening.
create or replace function public.withdraw_invitation(p_invitation uuid) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user(); i public.job_invitations%rowtype; app uuid; comp uuid;
begin
  select * into i from public.job_invitations where id = p_invitation and candidate_id = uid for update;
  if i.id is null or i.status <> 'accepted' or exists (select 1 from private.invitation_details where invitation_id = i.id and withdrawn_at is not null) then
    raise exception 'Invitation not found' using errcode = 'P0002';
  end if;
  select id into app from public.applications where job_id = i.job_id and candidate_id = uid;
  if app is not null and (select stage from public.applications where id = app) not in ('hired', 'rejected', 'withdrawn') then
    perform public.withdraw_application(app);
  end if;
  update private.invitation_details set withdrawn_at = now(), share_contact = false where invitation_id = i.id;
  select company_id into comp from public.jobs where id = i.job_id;
  perform private.notify_company(comp, array['owner','recruiter']::public.company_role[], 'invitation.withdrawn', 'Invitation withdrawn',
    'A candidate withdrew from an opening they had accepted.');
  perform private.audit('invitation.withdrawn', 'invitation', i.id, comp);
  perform private.invitation_log(i.id, 'withdrawn');
end $$;

-- Employer: invitations for one of its jobs. Names appear only after acceptance; contact only via invitation_contact.
create or replace function public.company_job_invitations(p_job uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare comp uuid;
begin
  select company_id into comp from public.jobs where id = p_job;
  if comp is null or not private.is_company_member(comp, array['owner','recruiter']::public.company_role[]) then raise exception 'Job not found' using errcode = 'P0002'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'status', i.status, 'sent_at', i.created_at, 'expires_at', i.expires_at,
      'candidate', case when i.status = 'accepted' and d.withdrawn_at is null then p.display_name end,
      'headline', cp.headline, 'shift', d.shift, 'respond_days', d.respond_days, 'respond_by', d.respond_by,
      'overdue', d.respond_by < private.ops_today() and a.stage in ('applied', 'viewed') and d.withdrawn_at is null,
      'withdrawn', d.withdrawn_at is not null, 'contact_available', coalesce(d.share_contact, false) and d.withdrawn_at is null and i.status = 'accepted',
      'application_id', case when d.withdrawn_at is null then a.id end, 'stage', a.stage) order by i.created_at desc)
    from public.job_invitations i join public.candidate_profiles cp on cp.user_id = i.candidate_id join public.profiles p on p.id = i.candidate_id
    left join private.invitation_details d on d.invitation_id = i.id
    left join public.applications a on a.job_id = i.job_id and a.candidate_id = i.candidate_id
    where i.job_id = p_job), '[]');
end $$;

create or replace function public.invitation_contact(p_invitation uuid)
returns table (email text, phone text) language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user(); i public.job_invitations%rowtype; d private.invitation_details; comp uuid; app uuid;
begin
  select * into i from public.job_invitations where id = p_invitation;
  select company_id into comp from public.jobs where id = i.job_id;
  if i.id is null or comp is null or not private.is_company_member(comp, array['owner','recruiter']::public.company_role[]) then
    raise exception 'Invitation not found' using errcode = 'P0002';
  end if;
  if not private.company_is_approved(comp) then raise exception 'Company is not verified' using errcode = '55000'; end if;
  select * into d from private.invitation_details where invitation_id = i.id;
  if i.status <> 'accepted' or d.invitation_id is null or private.invitation_contact_consent(i.job_id, i.candidate_id) is not true then
    raise exception 'The candidate has not agreed to share contact details for this opening' using errcode = '42501';
  end if;
  select id into app from public.applications where job_id = i.job_id and candidate_id = i.candidate_id;
  insert into public.contact_disclosures (application_id, candidate_id, company_id, disclosed_to, fields) values (app, i.candidate_id, comp, uid, array['email','phone']);
  perform private.audit('contact.disclosed', 'invitation', i.id, comp);
  perform private.invitation_log(i.id, 'contact-viewed');
  return query select p.email, p.phone from public.profiles p where p.id = i.candidate_id;
end $$;

-- Daily (worker task ops): one reminder to the candidate after 3 days; one notice to the employer when overdue.
create or replace function public.invitation_reminders_run() returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; n_rem integer := 0; n_over integer := 0;
begin
  if (select auth.uid()) is not null then raise exception 'Not authorised' using errcode = '42501'; end if;
  for r in select i.id, i.candidate_id from public.job_invitations i join private.invitation_details d on d.invitation_id = i.id
    where i.status = 'pending' and i.expires_at > now() and i.created_at < now() - interval '3 days' and d.reminder_sent_at is null
      and private.job_is_public(i.job_id) for update of d skip locked loop
    perform private.notify(r.candidate_id, 'invitation.reminder', 'An employer invitation is waiting', 'An employer invited you to apply. Open KaamSetu to accept or decline.');
    update private.invitation_details set reminder_sent_at = now() where invitation_id = r.id;
    perform private.invitation_log(r.id, 'reminded'); n_rem := n_rem + 1;
  end loop;
  for r in select i.id, j.company_id from public.job_invitations i join private.invitation_details d on d.invitation_id = i.id
    join public.jobs j on j.id = i.job_id join public.applications a on a.job_id = i.job_id and a.candidate_id = i.candidate_id
    where i.status = 'accepted' and d.withdrawn_at is null and d.respond_by < private.ops_today() and a.stage in ('applied', 'viewed')
      and d.overdue_notified_at is null for update of d skip locked loop
    perform private.notify_company(r.company_id, array['owner','recruiter']::public.company_role[], 'invitation.response_overdue',
      'Candidate waiting for your response', 'A candidate who accepted your invitation is past the response date you gave. Review the application in KaamSetu.');
    update private.invitation_details set overdue_notified_at = now() where invitation_id = r.id;
    perform private.invitation_log(r.id, 'overdue'); n_over := n_over + 1;
  end loop;
  return jsonb_build_object('reminded', n_rem, 'overdue', n_over);
end $$;

-- Admin CRM view (no candidate identity).
create or replace function public.ops_invitation_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin(array['admin']);
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'company', c.display_name, 'job', j.title, 'status', i.status, 'sent_at', i.created_at,
      'respond_by', d.respond_by, 'withdrawn', d.withdrawn_at is not null, 'reminded', d.reminder_sent_at is not null,
      'overdue', d.respond_by < private.ops_today() and a.stage in ('applied', 'viewed') and d.withdrawn_at is null, 'stage', a.stage,
      'events', (select jsonb_agg(jsonb_build_object('at', e.at, 'kind', e.kind) order by e.at) from private.invitation_events e where e.invitation_id = i.id))
      order by i.created_at desc)
    from (select * from public.job_invitations order by created_at desc limit 300) i join private.invitation_details d on d.invitation_id = i.id
    join public.jobs j on j.id = i.job_id join public.companies c on c.id = j.company_id
    left join public.applications a on a.job_id = i.job_id and a.candidate_id = i.candidate_id), '[]');
end $$;

-- Contact consent for applications that came from an accepted verified invitation is per opening: the candidate's
-- choice on that invitation decides, in BOTH employer flows (invitation_contact and Applicants → get_applicant_contact).
-- The global contact-sharing setting never overrides it, and withdrawal ends it. Other applications keep the existing
-- rule (shortlisted and the global contact-sharing consent).
create or replace function private.invitation_contact_consent(p_job uuid, p_candidate uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select d.share_contact and d.withdrawn_at is null
  from public.job_invitations i join private.invitation_details d on d.invitation_id = i.id
  where i.job_id = p_job and i.candidate_id = p_candidate and i.status = 'accepted';
$$;

drop function if exists public.get_applicant_contact(uuid);
create function public.get_applicant_contact(p_application uuid)
returns table (email text, email_verified boolean, phone text, phone_verified boolean) language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user(); a public.applications%rowtype; comp uuid; per_opening boolean;
begin
  select a2.* into a from public.applications a2 where a2.id = p_application;
  select company_id into comp from public.jobs where id = a.job_id;
  if a.id is null or comp is null or not private.is_company_member(comp, array['owner','recruiter']::public.company_role[]) then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;
  if not private.company_is_approved(comp) then raise exception 'Company is not verified' using errcode = '55000'; end if;
  if a.stage not in ('shortlisted','interview','offer','hired') then
    raise exception 'Contact details are available after shortlisting' using errcode = '42501';
  end if;
  per_opening := private.invitation_contact_consent(a.job_id, a.candidate_id);
  if per_opening is not null then
    if not per_opening then
      raise exception 'The candidate has not agreed to share contact details for this opening' using errcode = '42501';
    end if;
  elsif not private.latest_consent(a.candidate_id, 'contact_sharing') then
    raise exception 'The candidate has not agreed to share contact details' using errcode = '42501';
  end if;
  insert into public.contact_disclosures (application_id, candidate_id, company_id, disclosed_to, fields)
  values (a.id, a.candidate_id, comp, uid, array['email','phone']);
  perform private.audit('contact.disclosed', 'application', a.id, comp);
  return query select p.email, p.email_verified_at is not null, p.phone, p.phone_verified_at is not null from public.profiles p where p.id = a.candidate_id;
end $$;
revoke all on function private.invitation_contact_consent(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.get_applicant_contact(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_applicant_contact(uuid) to authenticated;

-- Reminder emails are optional mail (they respect the candidate's email setting); the rest stays as before.
create or replace function private.email_category(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_kind like 'security.%' or p_kind like 'privacy.%' then 'security'
    when p_kind in ('application.viewed','application.received','invitation.accepted','invitation.declined',
                    'interview.confirmed','interview.reschedule_requested','resume.suggestions','account.registered','job.match_alert',
                    'invitation.reminder') then 'optional'
    else 'essential' end;
$$;

revoke all on function private.invitation_log(uuid, text), private.invitation_fit(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.invite_candidate_verified(uuid, uuid, text, integer, text), public.respond_verified_invitation(uuid, boolean, boolean),
  public.withdraw_invitation(uuid), public.company_job_invitations(uuid), public.invitation_contact(uuid), public.invitation_reminders_run(),
  public.ops_invitation_state(), public.my_invitations() from public, anon, authenticated, service_role;
grant execute on function public.invite_candidate_verified(uuid, uuid, text, integer, text), public.respond_verified_invitation(uuid, boolean, boolean),
  public.withdraw_invitation(uuid), public.company_job_invitations(uuid), public.invitation_contact(uuid), public.ops_invitation_state(),
  public.my_invitations() to authenticated;
grant execute on function public.invitation_reminders_run() to service_role;

create or replace function public.schema_version()
returns text language sql immutable set search_path = '' as $$ select '202612160001'::text $$;
revoke all on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated, service_role;
