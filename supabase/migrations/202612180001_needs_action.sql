-- 202612180001 Needs action: one prioritised founder queue in Admin → Business Operations.
-- Read-only over the existing queues and CRM records (no copies): each item is derived live, so resolving it in its
-- own workflow removes it. One item per underlying record (stable key). Routine work stays with the workers: feed
-- retries, invitation reminders and a once-per-candidate consent reminder are not shown; only exceptions and
-- decisions that need the founder (or a party who is late) appear.
--
-- Item: { key, kind, title, detail, owner (founder | employer | candidate | worker), due_at, overdue, section, ref }.
-- `section` is the Business Operations section that resolves it (/admin/operations?section=…).

create table private.ops_consent_reminders (
  placement_id uuid primary key references private.ops_placements(id) on delete cascade,
  sent_at timestamptz not null default now()
);
create table private.ops_needs_digest (
  day date primary key,
  items integer not null,
  sent_at timestamptz not null default now()
);
alter table private.ops_consent_reminders enable row level security;
alter table private.ops_needs_digest enable row level security;
revoke all on private.ops_consent_reminders, private.ops_needs_digest from public, anon, authenticated, service_role;

create or replace function private.ops_needs_items() returns table (key text, kind text, title text, detail text, owner text,
  due_at timestamptz, overdue boolean, section text, ref text)
language sql stable security definer set search_path = '' as $$
  with today as (select private.ops_today() d),
  items as (
    -- Operations paused: nothing new is prepared until resumed.
    select 'paused' key, 'operations' kind, 'Operations are paused' title, 'Drafts, feed scans and videos wait until you resume.' detail,
      'founder' owner, now() due_at, true overdue, 'review' section, null::text ref
    from private.ops_controls where id = 1 and paused
    -- Permitted feed that missed its daily success (single failures retry automatically after 2 hours).
    union all select 'feed:' || f.id, 'feed', 'Career feed failing: ' || f.company, coalesce(f.last_error, 'No successful check') ||
        ' Last success ' || coalesce(to_char(f.last_success at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'never') || '. The worker keeps retrying; pause the feed if the employer removed it.',
      'founder', coalesce(f.last_success, f.next_scan) + interval '26 hours', true, 'sourcing', f.id::text
    from private.ops_sourcing_feeds f
    where f.active and f.provider <> 'manual' and f.last_error is not null and (f.last_success is null or f.last_success < now() - interval '26 hours')
    -- Zoho reply tracking failing.
    union all select 'mail-sync', 'mail', 'Zoho reply tracking is failing', s.last_sync_error, 'founder', now(), true, 'email', null
    from private.ops_mail_settings s where s.id = 1 and s.last_sync_error is not null
    -- Drafts and videos waiting for approval (one item per task, including campaign videos).
    union all select 'task:' || t.id, case t.kind when 'video' then 'content' else 'review' end,
      case when t.kind = 'outreach' and t.payload ? 'follow' then 'Approve follow-up: ' when t.kind = 'outreach' then 'Approve introduction: '
           when t.kind = 'video' then 'Approve video: ' else 'Review: ' end || coalesce(t.result->>'subject', t.result->>'title', t.payload->>'title', t.kind),
      coalesce(t.result->>'to', ''), 'founder', t.created_at + interval '2 days', t.created_at < now() - interval '2 days',
      case when t.kind = 'video' and exists (select 1 from private.ops_campaigns c where c.video_task_id = t.id) then 'content' else 'review' end, t.id
    from private.ops_tasks t where t.state = 'review'
    -- Approved introductions waiting for the founder to send them from Zoho.
    union all select 'send:' || t.id, 'review', 'Send from Zoho, then Mark as sent: ' || coalesce(t.result->>'subject', ''), t.result->>'to', 'founder',
      ap.at + interval '1 day', ap.at < now() - interval '1 day', 'review', t.id
    from private.ops_tasks t
    cross join lateral (select coalesce((select max(e.at) from private.ops_lead_events e where e.ref = t.id and e.kind = 'approved'), t.created_at) at) ap
    where t.kind = 'outreach' and t.state = 'approved'
    -- Tasks the worker gave up on after three attempts.
    union all select 'failed:' || t.id, 'worker', 'Failed after 3 attempts: ' || t.kind, left(t.error, 200), 'founder', now(), true, 'review', t.id
    from private.ops_tasks t where t.state = 'failed'
    -- An employer replied and nothing has happened since (no note, link, status change or new send within 2 days).
    union all select 'reply:' || l.email, 'crm', 'Employer replied: ' || l.company, left(r.detail, 200), 'founder', r.at + interval '2 days', r.at < now() - interval '2 days', 'email', l.email
    from private.ops_leads l
    join lateral (select e.at, e.detail from private.ops_lead_events e where e.email = l.email and e.kind = 'reply' order by e.at desc limit 1) r on true
    where l.status = 'replied' and not exists (select 1 from private.ops_lead_events e2 where e2.email = l.email and e2.at > r.at
      and (e2.kind in ('note', 'listing-link', 'sent', 'published', 'declined') or (e2.kind = 'status' and e2.detail not like '%→ replied%')))
    -- Employer permission confirmed and verified: the founder approves (authority check) and publishes.
    union all select 'listing:' || li.id, 'listing', 'Check authority and publish: ' || (li.confirmed->>'title'), l.company || ' · ' || (li.permission->>'name'),
      'founder', li.updated_at + interval '2 days', li.updated_at < now() - interval '2 days', 'listings', li.id::text
    from private.ops_listings li join private.ops_leads l on l.email = li.email
    where li.status = 'confirmed' and li.permission ? 'email_verified_at'
    -- Employer has not answered or verified: prepare a reminder (a new link) or withhold.
    union all select 'listing:' || li.id, 'listing',
      case when li.status = 'confirmed' then 'Employer has not verified their work email: ' else 'Employer has not answered: ' end || coalesce(li.confirmed->>'title', li.proposal->>'title'),
      l.company || ' · ' || li.email, 'employer', case when li.status = 'confirmed' then li.updated_at + interval '3 days' else li.last_link_at + interval '3 days' end, true, 'listings', li.id::text
    from private.ops_listings li join private.ops_leads l on l.email = li.email
    where (li.status = 'awaiting' and (li.expires_at <= now() or li.last_link_at < now() - interval '3 days'))
       or (li.status = 'confirmed' and not (li.permission ? 'email_verified_at') and li.updated_at < now() - interval '3 days')
    -- Candidate allowed sharing: the founder shares the details with the employer.
    union all select 'placement:' || x.id, 'consent', 'Candidate allowed sharing: ' || r.title, l.company, 'founder', x.consented_at + interval '1 day',
      x.consented_at < now() - interval '1 day', 'closing', x.id::text
    from private.ops_placements x join private.ops_requirements r on r.id = x.requirement_id join private.ops_leads l on l.email = r.email
    where x.stage = 'consented'
    -- Candidate has not answered a sharing request a week after the automatic reminder.
    union all select 'placement:' || x.id, 'consent', 'Candidate has not answered: ' || r.title, l.company, 'candidate', x.asked_at + interval '7 days', true, 'closing', x.id::text
    from private.ops_placements x join private.ops_requirements r on r.id = x.requirement_id join private.ops_leads l on l.email = r.email
    where x.stage = 'asked' and x.asked_at < now() - interval '7 days'
    -- Verified employer invitation: the employer is past the response date it promised.
    union all select 'invitation:' || i.id, 'consent', 'Employer response overdue: ' || j.title, c.display_name, 'employer', d.respond_by::timestamptz, true, 'invitations', i.id::text
    from public.job_invitations i join private.invitation_details d on d.invitation_id = i.id join public.jobs j on j.id = i.job_id
    join public.companies c on c.id = j.company_id join public.applications a on a.job_id = i.job_id and a.candidate_id = i.candidate_id
    where i.status = 'accepted' and d.withdrawn_at is null and d.respond_by < (select d from today) and a.stage in ('applied', 'viewed')
    -- Hiring records the founder must decide: disputed, or confirmed only by silence (needed for billing).
    union all select 'milestone:' || m.id, 'hiring',
      case when m.status = 'disputed' then 'Disputed: ' else 'Confirmed only by silence: ' end || private.milestone_label(m.kind) || ' · ' || j.title,
      c.display_name || coalesce(' · ' || m.dispute_reason, ''), 'founder', coalesce(m.disputed_at, m.confirmed_at) + interval '3 days', m.status = 'disputed',
      case when m.status = 'disputed' then 'hiring-disputes' else 'billing' end,
      case when m.status = 'disputed' then m.id::text else m.application_id::text end
    from public.hiring_milestones m join public.applications a on a.id = m.application_id join public.jobs j on j.id = a.job_id
    join public.companies c on c.id = j.company_id
    where (m.status = 'disputed' or (m.status = 'confirmed' and m.confirmed_via = 'auto' and m.kind in ('joined_day_1', 'retained_day_30')))
      and exists (select 1 from private.ops_listings li where li.job_id = j.id)
    -- Day 30 has passed for a joined hire but nobody recorded it (a week late).
    union all select 'day30:' || a.id, 'hiring', 'Day 30 not recorded: ' || j.title, c.display_name, 'employer', (jm.occurred_on + 37)::timestamptz, true, 'billing', a.id::text
    from public.applications a join public.jobs j on j.id = a.job_id join public.companies c on c.id = j.company_id
    join lateral (select * from public.hiring_milestones m where m.application_id = a.id and m.kind = 'joined_day_1' and m.status = 'confirmed') jm on true
    where a.stage = 'hired' and jm.occurred_on + 37 <= (select d from today) and exists (select 1 from private.ops_listings li where li.job_id = j.id)
      and not exists (select 1 from public.hiring_milestones m where m.application_id = a.id and m.kind in ('retained_day_30', 'left_before_day_30') and m.status <> 'rejected')
    -- Ready to invoice (nothing blocks it) and no draft yet.
    union all select 'invoice:' || a.id, 'billing', 'Ready to prepare invoice draft: ' || j.title, c.display_name, 'founder',
      ((select max(m.confirmed_at) from public.hiring_milestones m where m.application_id = a.id and m.kind = 'retained_day_30') + interval '3 days'), false, 'billing', a.id::text
    from public.applications a join public.jobs j on j.id = a.job_id join public.companies c on c.id = j.company_id
    where a.stage = 'hired' and exists (select 1 from private.ops_listings li where li.job_id = j.id)
      and not exists (select 1 from private.ops_invoices v where v.application_id = a.id)
      and exists (select 1 from public.hiring_milestones m where m.application_id = a.id and m.kind = 'retained_day_30' and m.status = 'confirmed')
      and cardinality(private.invoice_blockers(a.id)) = 0
    -- A draft whose hire is no longer eligible: fix the record or void it before sending.
    union all select 'invoice:' || a.id, 'billing', 'Draft ' || v.number || ' is no longer eligible', array_to_string(private.invoice_blockers(a.id), '; '),
      'founder', now(), true, 'billing', a.id::text
    from private.ops_invoices v join public.applications a on a.id = v.application_id
    where v.status = 'draft' and cardinality(private.invoice_blockers(a.id)) > 0
  )
  -- One item per key: the earliest due wins if two sources describe the same record.
  select distinct on (key) key, kind, title, detail, owner, due_at, overdue, section, ref from items order by key, due_at;
$$;

create or replace function public.ops_needs_action() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin(array['admin']);
  return jsonb_build_object('today', private.ops_today(),
    'items', coalesce((select jsonb_agg(to_jsonb(n) || jsonb_build_object('link', case when n.section = 'hiring-disputes'
        then '/admin?tab=hiring&milestone=' || n.ref else '/admin/operations?section=' || n.section end)
        order by (n.key = 'paused') desc, n.overdue desc, (n.owner = 'founder') desc, n.due_at nulls last, n.key) from private.ops_needs_items() n), '[]'));
end $$;

-- Worker (ops task): routine reminders, plus one daily notification to admins when founder action is needed.
create or replace function public.ops_routine_run() returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; n_rem integer := 0; n_items integer; n_founder integer; digest boolean := false;
begin
  if (select auth.uid()) is not null then raise exception 'Not authorised' using errcode = '42501'; end if;
  if (select paused from private.ops_controls where id = 1) then return jsonb_build_object('paused', true); end if;
  -- One reminder to a candidate who has not answered a sharing request after 3 days.
  for r in select x.id, x.candidate_id from private.ops_placements x
    where x.stage = 'asked' and x.asked_at < now() - interval '3 days'
      and not exists (select 1 from private.ops_consent_reminders c where c.placement_id = x.id) for update of x skip locked loop
    insert into private.ops_consent_reminders (placement_id) values (r.id) on conflict do nothing;
    if found then
      insert into public.notifications (recipient_id, kind, title, body)
      values (r.candidate_id, 'placement.permission', 'An employer opening is waiting for your answer',
        'KaamSetu asked whether we may share your profile with an employer. Open Notifications to allow or decline.');
      n_rem := n_rem + 1;
    end if;
  end loop;
  select count(*), count(*) filter (where owner = 'founder') into n_items, n_founder from private.ops_needs_items();
  if n_founder > 0 then
    insert into private.ops_needs_digest (day, items) values (private.ops_today(), n_founder) on conflict (day) do nothing;
    if found then
      digest := true;
      insert into public.notifications (recipient_id, kind, title, body)
      select ar.user_id, 'ops.needs_action', 'KaamSetu: ' || n_founder || ' item(s) need your action',
        'Open Admin → Business Operations → Needs action.'
      from private.app_roles ar join public.profiles p on p.id = ar.user_id
      where ar.role = 'admin' and p.status = 'active';
    end if;
  end if;
  return jsonb_build_object('consent_reminders', n_rem, 'needs_action', n_items, 'founder_items', n_founder, 'digest_sent', digest);
end $$;

revoke all on function private.ops_needs_items() from public, anon, authenticated, service_role;
revoke all on function public.ops_needs_action(), public.ops_routine_run() from public, anon, authenticated, service_role;
grant execute on function public.ops_needs_action() to authenticated;
grant execute on function public.ops_routine_run() to service_role;

create or replace function public.schema_version()
returns text language sql immutable set search_path = '' as $$ select '202612180001'::text $$;
revoke all on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated, service_role;
