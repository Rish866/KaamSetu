-- 202612170001 Closing and billing (Phase D of docs/KIRO_AUTOMATION_HANDOFF.md).
-- Connects one vacancy, employer and candidate end to end, reusing what exists:
--   sourced opening (ops_sourcing_openings) → CRM lead (ops_leads) → employer-confirmed listing and published job
--   (ops_listings) → candidate consent (verified invitation or the candidate's own application, plus tracked post) →
--   interview (interviews) → offer → acceptance (applications, hiring_milestones) → verified joining (joined_day_1,
--   confirmed by the other side, auto-confirmed after 7 days with joining consent, or decided by an admin) → 30 active
--   days (retained_day_30 confirmed, no early exit) → one invoice draft (ops_invoices) on the employer's agreed terms
--   (ops_employer_terms). Nothing is invoiced or sent automatically; live invoicing is on hold.
-- * The employer records the offered annual CTC with the offer (set_offer_ctc). It locks once joining is recorded.
-- * Terms are the ones the founder saved for that employer contact, with where they were agreed in writing. The
--   proposed 8.33% of annual CTC is only a suggestion in Admin; the saved, written terms decide.
-- * One invoice per application (unique). A retry returns the same draft.
-- * Every milestone for an onboarded employer is mirrored into the CRM history; Admin sees one timeline per hire.

create table private.offer_terms (
  application_id uuid primary key references public.applications(id) on delete cascade,
  ctc_annual integer not null check (ctc_annual between 10000 and 100000000),
  recorded_by uuid references public.profiles(id) on delete set null,
  recorded_at timestamptz not null default now()
);
alter table private.offer_terms enable row level security;
revoke all on private.offer_terms from public, anon, authenticated, service_role;

alter table private.ops_invoices add column if not exists application_id uuid unique references public.applications(id) on delete set null;

alter table private.ops_lead_events drop constraint if exists ops_lead_events_kind_check;
alter table private.ops_lead_events add constraint ops_lead_events_kind_check check (kind in ('created', 'status', 'drafted', 'approved',
  'withheld', 'sent', 'reply', 'bounce', 'opt-out', 'note', 'listing-link', 'permission', 'declined', 'published', 'invitation', 'hiring', 'invoice'));

-- Business Operations contact for the company of a job (the latest published listing), if it was onboarded there.
create or replace function private.ops_company_contact(p_company uuid) returns text language sql stable security definer set search_path = '' as $$
  select email from private.ops_listings where company_id = p_company and status = 'published' order by updated_at desc limit 1;
$$;

-- Employer: offered annual CTC, recorded with the offer.
create or replace function public.set_offer_ctc(p_application uuid, p_ctc_annual integer) returns void language plpgsql security definer set search_path = '' as $$
declare s record; uid uuid := private.require_user();
begin
  select * into s from private.hiring_side(p_application);
  if s.o_side <> 'employer' then raise exception 'Only the employer records the offered CTC' using errcode = '42501'; end if;
  if s.o_stage not in ('offer', 'hired') then raise exception 'Make an offer before recording the CTC' using errcode = '55000'; end if;
  if (private.active_milestone(p_application, 'joined_day_1')).id is not null then
    raise exception 'The CTC is locked once joining is recorded' using errcode = '55000';
  end if;
  if p_ctc_annual is null or p_ctc_annual not between 10000 and 100000000 then raise exception 'Enter the annual CTC in rupees' using errcode = '22023'; end if;
  insert into private.offer_terms (application_id, ctc_annual, recorded_by) values (p_application, p_ctc_annual, uid)
  on conflict (application_id) do update set ctc_annual = excluded.ctc_annual, recorded_by = uid, recorded_at = now();
  perform private.audit('hiring.offer_ctc', 'application', p_application, s.o_company, jsonb_build_object('ctc_annual', p_ctc_annual));
end $$;

-- Why an application cannot be invoiced yet (empty array = ready). Order is the journey order.
create or replace function private.invoice_blockers(p_application uuid) returns text[] language plpgsql stable security definer set search_path = '' as $$
declare a public.applications%rowtype; comp uuid; v_email text; t private.ops_employer_terms; joined public.hiring_milestones;
  d30 public.hiring_milestones; b text[] := '{}';
begin
  select * into a from public.applications where id = p_application;
  if a.id is null then return array['Application not found']; end if;
  select company_id into comp from public.jobs where id = a.job_id;
  v_email := private.ops_company_contact(comp);
  if v_email is null then b := array_append(b, ('The employer was not onboarded through Business Operations')::text); end if;
  if a.stage = 'withdrawn' then b := array_append(b, ('The candidate withdrew')::text);
  elsif a.stage = 'rejected' then b := array_append(b, ('The application was closed or the offer withdrawn')::text);
  elsif a.stage <> 'hired' then b := array_append(b, ('The candidate has not accepted an offer')::text);
  end if;
  if not exists (select 1 from private.offer_terms where application_id = a.id) then b := array_append(b, ('The offered annual CTC is not recorded')::text); end if;
  if (private.active_milestone(a.id, 'candidate_no_show')).id is not null then b := array_append(b, ('The candidate did not join')::text); end if;
  if (private.active_milestone(a.id, 'left_before_day_30')).id is not null then b := array_append(b, ('The candidate left before day 30')::text); end if;
  joined := private.active_milestone(a.id, 'joined_day_1');
  if joined.id is null then b := array_append(b, ('Joining is not recorded')::text);
  elsif joined.status <> 'confirmed' then b := array_append(b, ('Joining is not verified yet (' || joined.status || ')')::text);
  elsif joined.occurred_on + 30 > private.ops_today() then b := array_append(b, ('The 30-day period ends on ' || to_char(joined.occurred_on + 30, 'DD Mon YYYY'))::text);
  end if;
  d30 := private.active_milestone(a.id, 'retained_day_30');
  if joined.id is not null and (d30.id is null or d30.status <> 'confirmed') then b := array_append(b, ('Day 30 is not confirmed yet')::text); end if;
  if v_email is not null then
    select * into t from private.ops_employer_terms where email = v_email;
    if t.email is null then b := array_append(b, ('No fee terms are saved for this employer')::text);
    elsif nullif(btrim(coalesce(t.note, '')), '') is null then b := array_append(b, ('Record where the employer agreed the terms in writing')::text);
    end if;
  end if;
  return b;
end $$;

-- One timeline per hire, from the sourced vacancy to the invoice draft.
create or replace function private.hire_timeline(p_application uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  with a as (select a.*, j.company_id, j.title from public.applications a join public.jobs j on j.id = a.job_id where a.id = p_application),
  li as (select x.* from private.ops_listings x, a where x.job_id = a.job_id),
  ev as (
    select o.first_seen at, 'Vacancy found' what, o.title || ' · ' || o.location || coalesce(' · ' || f.provider, '') detail
      from li join private.ops_sourcing_openings o on o.id = li.opening_id join private.ops_sourcing_feeds f on f.id = o.feed_id
    union all select e.at, 'CRM · ' || e.kind, e.detail from li join private.ops_lead_events e on e.email = li.email
      where e.kind in ('created', 'sent', 'reply', 'listing-link', 'permission', 'published')
    union all select ca.at, 'Applied from post', c.channel || ' · ' || c.language || ' · code ' || c.code
      from private.ops_campaign_applications ca join private.ops_campaigns c on c.id = ca.campaign_id where ca.application_id = p_application
    union all select ie.at, 'Invitation · ' || ie.kind, null from a join public.job_invitations i on i.job_id = a.job_id and i.candidate_id = a.candidate_id
      join private.invitation_events ie on ie.invitation_id = i.id
    union all select a.applied_at, 'Application', a.source from a
    union all select e.created_at, 'Stage · ' || e.to_stage, e.reason from public.application_events e where e.application_id = p_application
    union all select coalesce(iv.confirmed_at, iv.created_at), 'Interview · ' || iv.status, iv.mode || ' · ' || to_char(iv.proposed_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI')
      from public.interviews iv where iv.application_id = p_application
    union all select ot.recorded_at, 'Offer CTC recorded', '₹' || ot.ctc_annual || ' a year' from private.offer_terms ot where ot.application_id = p_application
    union all select coalesce(m.confirmed_at, m.reported_at), private.milestone_label(m.kind), m.status || coalesce(' via ' || m.confirmed_via, '') || ' · ' || m.occurred_on
      from public.hiring_milestones m where m.application_id = p_application
    union all select inv.created_at, 'Invoice draft ' || inv.number, inv.status || ' · ₹' || inv.amount_inr from private.ops_invoices inv where inv.application_id = p_application)
  select coalesce(jsonb_agg(jsonb_build_object('at', at, 'what', what, 'detail', detail) order by at), '[]') from ev;
$$;

create or replace function public.ops_closing_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin(array['admin']);
  return jsonb_build_object('today', private.ops_today(),
    'hires', coalesce((select jsonb_agg(jsonb_build_object(
        'application_id', a.id, 'job', j.title, 'company', c.display_name, 'contact', li.email, 'stage', a.stage,
        'candidate', p.display_name,
        'via', case when exists (select 1 from public.job_invitations i join private.invitation_details d on d.invitation_id = i.id
                                  where i.job_id = a.job_id and i.candidate_id = a.candidate_id and i.status = 'accepted') then 'verified invitation'
                    when exists (select 1 from private.ops_campaign_applications ca where ca.application_id = a.id) then 'post'
                    else 'own application' end,
        'ctc_annual', ot.ctc_annual,
        'joined_on', (private.active_milestone(a.id, 'joined_day_1')).occurred_on,
        'joined_status', (private.active_milestone(a.id, 'joined_day_1')).status,
        'day30_status', (private.active_milestone(a.id, 'retained_day_30')).status,
        'terms', (select jsonb_build_object('fee_percent', t.fee_percent, 'payment_days', t.payment_days, 'replacement_days', t.replacement_days,
                    'agreed_on', t.agreed_on, 'written', nullif(btrim(coalesce(t.note, '')), '') is not null) from private.ops_employer_terms t where t.email = li.email),
        'invoice', (select jsonb_build_object('number', inv.number, 'status', inv.status, 'amount_inr', inv.amount_inr, 'due_on', inv.due_on)
                    from private.ops_invoices inv where inv.application_id = a.id),
        'blockers', to_jsonb(private.invoice_blockers(a.id)),
        'updated_at', a.updated_at) order by a.updated_at desc)
      from (select distinct on (x.job_id) x.* from private.ops_listings x where x.status = 'published' and x.job_id is not null order by x.job_id, x.updated_at desc) li
      join public.jobs j on j.id = li.job_id join public.companies c on c.id = j.company_id
      join public.applications a on a.job_id = j.id and a.stage in ('shortlisted', 'interview', 'offer', 'hired', 'withdrawn', 'rejected')
      join public.profiles p on p.id = a.candidate_id left join private.offer_terms ot on ot.application_id = a.id), '[]'));
end $$;

create or replace function public.ops_hire_timeline(p_application uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin(array['admin']);
  return private.hire_timeline(p_application);
end $$;

create or replace function public.ops_closing_action(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid; a public.applications%rowtype; j public.jobs%rowtype; t private.ops_employer_terms; v_email text; b text[];
  inv private.ops_invoices; ot private.offer_terms; v_number text; v_amount integer;
begin
  uid := private.require_admin(array['admin']);
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Invalid request.' using errcode = '22023'; end if;
  if p->>'action' is distinct from 'invoice' then raise exception 'Unknown closing action.' using errcode = '22023'; end if;
  select * into a from public.applications where id = (p->>'application_id')::uuid for update;   -- serialises retries
  if a.id is null then raise exception 'Application not found' using errcode = 'P0002'; end if;
  select * into inv from private.ops_invoices where application_id = a.id;
  if inv.id is not null then return jsonb_build_object('number', inv.number, 'created', false); end if;
  b := private.invoice_blockers(a.id);
  if cardinality(b) > 0 then raise exception 'Not ready to invoice: %', array_to_string(b, '; ') using errcode = '55000'; end if;
  select * into j from public.jobs where id = a.job_id;
  v_email := private.ops_company_contact(j.company_id);
  select * into t from private.ops_employer_terms where email = v_email;
  select * into ot from private.offer_terms where application_id = a.id;
  v_amount := round(ot.ctc_annual * t.fee_percent / 100.0);
  v_number := 'KS-' || to_char(private.ops_today(), 'YYYY') || '-' || lpad(nextval('private.ops_invoice_seq')::text, 4, '0');
  insert into private.ops_invoices (number, application_id, email, company, role, candidate_name, joining_date, ctc_annual, fee_percent, amount_inr, due_on, note, created_by)
  values (v_number, a.id, v_email, (select display_name from public.companies where id = j.company_id), j.title,
    coalesce((select display_name from public.profiles where id = a.candidate_id), 'Candidate'), (private.active_milestone(a.id, 'joined_day_1')).occurred_on,
    ot.ctc_annual, t.fee_percent, v_amount, private.ops_today() + t.payment_days, left('Terms agreed ' || t.agreed_on || ': ' || t.note, 500), uid);
  insert into private.ops_lead_events (email, kind, detail, actor) values (v_email, 'invoice',
    left('Invoice draft ' || v_number || ' for ' || j.title || ': ₹' || v_amount || ' (' || t.fee_percent || '% of ₹' || ot.ctc_annual || ')', 500), uid);
  perform private.audit('ops.invoice.draft', 'application', a.id, j.company_id, jsonb_build_object('number', v_number, 'amount_inr', v_amount));
  perform private.ops_event('invoice draft prepared', v_number);
  return jsonb_build_object('number', v_number, 'created', true);
end $$;

-- Employer: its own hires. Invoices appear only after the founder marks them sent.
create or replace function public.company_hires(p_company uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_company_member(p_company, array['owner','recruiter']::public.company_role[]) then raise exception 'Company not found' using errcode = 'P0002'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('application_id', a.id, 'job', j.title, 'candidate', p.display_name, 'stage', a.stage,
      'ctc_annual', ot.ctc_annual, 'joined_on', (private.active_milestone(a.id, 'joined_day_1')).occurred_on,
      'joined_status', (private.active_milestone(a.id, 'joined_day_1')).status, 'day30_status', (private.active_milestone(a.id, 'retained_day_30')).status,
      'invoice', (select jsonb_build_object('number', inv.number, 'status', inv.status, 'amount_inr', inv.amount_inr, 'due_on', inv.due_on)
                  from private.ops_invoices inv where inv.application_id = a.id and inv.status in ('sent', 'paid'))) order by a.updated_at desc)
    from public.applications a join public.jobs j on j.id = a.job_id join public.profiles p on p.id = a.candidate_id
    left join private.offer_terms ot on ot.application_id = a.id
    where j.company_id = p_company and a.stage in ('offer', 'hired')), '[]');
end $$;

-- Mirror hiring milestones into the CRM history of employers onboarded through Business Operations.
create or replace function private.ops_milestone_crm() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_email text := private.ops_company_contact(new.company_id);
begin
  if v_email is not null and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    insert into private.ops_lead_events (email, kind, detail, actor) values (v_email, 'hiring',
      left(private.milestone_label(new.kind) || ' · ' || new.status || ' · ' || (select title from public.jobs j join public.applications a on a.job_id = j.id where a.id = new.application_id), 500), auth.uid());
  end if;
  return null;
end $$;
create trigger hiring_milestones_crm after insert or update of status on public.hiring_milestones for each row execute function private.ops_milestone_crm();

revoke all on function private.ops_company_contact(uuid), private.invoice_blockers(uuid), private.hire_timeline(uuid), private.ops_milestone_crm()
  from public, anon, authenticated, service_role;
revoke all on function public.set_offer_ctc(uuid, integer), public.ops_closing_state(), public.ops_hire_timeline(uuid), public.ops_closing_action(jsonb),
  public.company_hires(uuid) from public, anon, authenticated, service_role;
grant execute on function public.set_offer_ctc(uuid, integer), public.ops_closing_state(), public.ops_hire_timeline(uuid), public.ops_closing_action(jsonb),
  public.company_hires(uuid) to authenticated;

create or replace function public.schema_version()
returns text language sql immutable set search_path = '' as $$ select '202612170001'::text $$;
revoke all on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated, service_role;
