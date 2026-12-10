-- 202612150001 Job content and tracked links (Phase C, part 1, of docs/KIRO_AUTOMATION_HANDOFF.md).
-- * From a published, employer-approved listing the founder prepares 1080 × 1920 Reels in English, Hindi and/or
--   Hinglish. The script comes from the confirmed job facts only (title, city, area, salary, shift), never invented
--   claims. Each video is rendered by the existing cloud video worker (subtitles.srt, thumbnail, caption) and waits
--   in Review like every other video.
-- * Each campaign has its own short code and tracked link to the job. The caption includes the link.
-- * Batch approval. Publishing is manual for now: Instagram and LinkedIn company-page APIs need account grants and
--   app review, so the founder downloads the files, posts them and records the post link as the receipt. The same post
--   link cannot be recorded twice, and a published campaign cannot be recorded again without a correction.
-- * Applications per post: after applying, the candidate app reports the campaign code it arrived with; the database
--   records it only for a real application to that campaign's job within 30 days. No clicks or visitors are tracked.

create table private.ops_campaigns (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9]{8}$'),
  listing_id uuid not null references private.ops_listings(id) on delete cascade,
  job_id uuid not null references public.jobs(id) on delete cascade,
  language text not null check (language in ('en', 'hi', 'hinglish')),
  channel text not null check (channel in ('instagram', 'linkedin', 'whatsapp', 'other')),
  status text not null default 'rendering' check (status in ('rendering', 'review', 'approved', 'published', 'withheld', 'retired')),
  video_task_id text references private.ops_tasks(id) on delete set null,
  caption text not null check (char_length(caption) <= 2200),
  receipt jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index ops_campaigns_one_live on private.ops_campaigns (job_id, language, channel) where status not in ('withheld', 'retired');
create unique index ops_campaigns_receipt_url on private.ops_campaigns ((lower(receipt->>'url'))) where receipt is not null;

create table private.ops_campaign_applications (
  application_id uuid primary key references public.applications(id) on delete cascade,
  campaign_id uuid not null references private.ops_campaigns(id) on delete cascade,
  at timestamptz not null default now()
);
create index ops_campaign_applications_campaign on private.ops_campaign_applications (campaign_id);
alter table private.ops_campaigns enable row level security;
alter table private.ops_campaign_applications enable row level security;
revoke all on private.ops_campaigns, private.ops_campaign_applications from public, anon, authenticated, service_role;

create or replace function private.ops_inr(n bigint) returns text language sql immutable set search_path = '' as $$
  select case when n is null then null
    when n >= 100000 then regexp_replace(to_char(n / 100000.0, 'FM9999990.0'), '\.0$', '') || ' lakh'
    else to_char(n, 'FM99,99,999') end;
$$;

-- Script lines (2-8 lines, each at most 90 characters) from the confirmed listing only.
create or replace function private.ops_job_script(d jsonb, p_language text) returns text[] language plpgsql immutable set search_path = '' as $$
declare pay text; per text; place text; shift text := left(coalesce(d->>'shift', ''), 70); lines text[];
begin
  pay := '₹' || private.ops_inr((d->>'salary_min')::bigint) || case when d->>'salary_max' is distinct from d->>'salary_min'
    then '–' || private.ops_inr((d->>'salary_max')::bigint) else '' end;
  place := coalesce((d->>'locality') || ', ', '') || (d->>'city');
  if p_language = 'hi' then
    per := case when d->>'salary_period' = 'annual' then ' प्रति वर्ष' else ' प्रति माह' end;
    lines := array['भर्ती: ' || (d->>'title'), 'जगह: ' || place, 'वेतन: ' || pay || per,
      case when shift <> '' then 'शिफ्ट: ' || shift end, 'नियोक्ता ने यह जानकारी पुष्टि की है', 'KaamSetu पर मुफ़्त आवेदन करें'];
  elsif p_language = 'hinglish' then
    per := case when d->>'salary_period' = 'annual' then ' per year' else ' per month' end;
    lines := array['Hiring: ' || (d->>'title'), 'Location: ' || place, 'Salary: ' || pay || per,
      case when shift <> '' then 'Shift: ' || shift end, 'Employer ne details confirm ki hain', 'KaamSetu par free apply karein'];
  else
    per := case when d->>'salary_period' = 'annual' then ' a year' else ' a month' end;
    lines := array['Now hiring: ' || (d->>'title'), 'Location: ' || place, 'Salary: ' || pay || per,
      case when shift <> '' then 'Shift: ' || shift end, 'Details confirmed by the employer', 'Apply free on KaamSetu'];
  end if;
  return array(select left(x, 90) from unnest(lines) x where x is not null);
end $$;

create or replace function private.ops_campaign_caption(d jsonb, p_language text, p_link text) returns text
language sql immutable set search_path = '' as $$
  select left(case p_language
      when 'hi' then (d->>'title') || ' · ' || (d->>'city') || E'\n' || 'नियोक्ता द्वारा पुष्टि की गई नौकरी। आवेदन मुफ़्त है, KaamSetu कभी उम्मीदवारों से पैसे नहीं लेता।'
      when 'hinglish' then (d->>'title') || ' · ' || (d->>'city') || E'\n' || 'Employer-confirmed job. Apply free, KaamSetu candidates se kabhi paise nahi leta.'
      else (d->>'title') || ' · ' || (d->>'city') || E'\n' || 'Employer-confirmed job. Applying is free; KaamSetu never charges candidates.' end
    || E'\n\n' || p_link || E'\n\n#KaamSetu #' || replace(d->>'city', ' ', '') || 'Jobs #Hiring', 2200);
$$;

create or replace function public.ops_content_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin(array['admin']);
  return jsonb_build_object(
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('listing_id', li.id, 'job_id', li.job_id, 'title', li.confirmed->>'title',
        'city', li.confirmed->>'city', 'company', l.company) order by li.decided_at desc)
      from private.ops_listings li join private.ops_leads l on l.email = li.email
      where li.status = 'published' and li.job_id is not null and private.job_is_public(li.job_id)), '[]'),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'job_id', c.job_id, 'language', c.language, 'channel', c.channel,
        'status', case when c.status in ('approved', 'published') and not private.job_is_public(c.job_id) then 'job closed' else c.status end,
        'title', li.confirmed->>'title', 'city', li.confirmed->>'city', 'company', l.company, 'caption', c.caption,
        'link', 'https://www.getkaamsetu.in/candidate/job?id=' || c.job_id || '&ref=' || c.code,
        'video_state', t.state, 'video_error', t.error, 'files', t.result->'files', 'lines', t.payload->'lines',
        'receipt', c.receipt, 'applications', (select count(*) from private.ops_campaign_applications a where a.campaign_id = c.id),
        'created_at', c.created_at, 'updated_at', c.updated_at) order by c.updated_at desc)
      from (select * from private.ops_campaigns order by updated_at desc limit 200) c
      join private.ops_listings li on li.id = c.listing_id join private.ops_leads l on l.email = li.email
      left join private.ops_tasks t on t.id = c.video_task_id), '[]'));
end $$;

create or replace function public.ops_content_action(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid; li private.ops_listings; c private.ops_campaigns; v_lang text; v_code text; v_link text; v_task text;
  v_url text; made integer := 0; skipped integer := 0; v_id uuid; v_channel text;
begin
  uid := private.require_admin(array['admin']);
  if jsonb_typeof(p) is distinct from 'object' or pg_column_size(p) > 6000 then raise exception 'Input is too large.' using errcode = '22023'; end if;
  case p->>'action'
    when 'prepare' then
      if (select paused from private.ops_controls where id = 1) then raise exception 'Resume operations first.' using errcode = '55000'; end if;
      select * into li from private.ops_listings where id = (p->>'listing_id')::uuid and status = 'published';
      if not found or not private.job_is_public(li.job_id) then raise exception 'Choose a published job that is still open.' using errcode = '22023'; end if;
      v_channel := coalesce(nullif(p->>'channel', ''), 'instagram');
      if v_channel not in ('instagram', 'linkedin', 'whatsapp', 'other') then raise exception 'Choose a channel.' using errcode = '22023'; end if;
      if jsonb_typeof(p->'languages') is distinct from 'array' or jsonb_array_length(p->'languages') not between 1 and 3 then
        raise exception 'Choose English, Hindi and/or Hinglish.' using errcode = '22023';
      end if;
      for v_lang in select distinct x from jsonb_array_elements_text(p->'languages') x loop
        if v_lang not in ('en', 'hi', 'hinglish') then raise exception 'Choose English, Hindi and/or Hinglish.' using errcode = '22023'; end if;
        if exists (select 1 from private.ops_campaigns where job_id = li.job_id and language = v_lang and channel = v_channel and status not in ('withheld', 'retired')) then
          skipped := skipped + 1; continue;
        end if;
        v_code := left(replace(gen_random_uuid()::text, '-', ''), 8);
        v_link := 'https://www.getkaamsetu.in/candidate/job?id=' || li.job_id || '&ref=' || v_code;
        v_task := private.ops_enqueue('video', jsonb_build_object('title', left((li.confirmed->>'title') || ' · ' || (li.confirmed->>'city'), 70),
          'language', v_lang, 'lines', to_jsonb(private.ops_job_script(li.confirmed, v_lang)), 'due', private.ops_today(), 'campaign', v_code));
        insert into private.ops_campaigns (code, listing_id, job_id, language, channel, video_task_id, caption, created_by)
        values (v_code, li.id, li.job_id, v_lang, v_channel, v_task, private.ops_campaign_caption(li.confirmed, v_lang, v_link), uid);
        made := made + 1;
      end loop;
      perform private.ops_event('job content prepared', (li.confirmed->>'title') || ' · ' || made);
      return jsonb_build_object('prepared', made, 'skipped', skipped);
    when 'approve' then
      -- Batch: approves every listed campaign whose video has rendered and waits in Review; others are skipped.
      if jsonb_typeof(p->'ids') is distinct from 'array' or jsonb_array_length(p->'ids') not between 1 and 50 then
        raise exception 'Choose up to 50 videos.' using errcode = '22023';
      end if;
      for v_id in select (x)::uuid from jsonb_array_elements_text(p->'ids') x loop
        select * into c from private.ops_campaigns where id = v_id for update;
        if c.id is null or not private.job_is_public(c.job_id)
           or not exists (select 1 from private.ops_tasks where id = c.video_task_id and state = 'review') then skipped := skipped + 1; continue; end if;
        update private.ops_tasks set state = 'approved' where id = c.video_task_id;
        update private.ops_campaigns set status = 'approved', updated_at = now() where id = c.id;
        made := made + 1;
      end loop;
      perform private.ops_event('job content approved', made::text);
      return jsonb_build_object('approved', made, 'skipped', skipped);
    when 'withhold' then
      update private.ops_campaigns set status = 'withheld', updated_at = now() where id = (p->>'id')::uuid and status in ('rendering', 'review', 'approved')
        returning * into c;
      if not found then raise exception 'This video can no longer be withheld.' using errcode = '22023'; end if;
      update private.ops_tasks set state = 'withheld' where id = c.video_task_id and state in ('queued', 'review', 'approved');
    when 'record-post' then
      v_url := btrim(private.ops_text(p->'url', 500));
      if v_url !~* '^https://(www\.)?(instagram\.com|linkedin\.com|youtube\.com|youtu\.be|facebook\.com|fb\.watch|x\.com|whatsapp\.com|chat\.whatsapp\.com)/[^\s]+$' then
        raise exception 'Paste the link of the published post (Instagram, LinkedIn, YouTube, Facebook, X or WhatsApp).' using errcode = '22023';
      end if;
      select * into c from private.ops_campaigns where id = (p->>'id')::uuid for update;
      if c.id is null or c.status not in ('approved', 'published') then raise exception 'Approve the video before recording a post.' using errcode = '22023'; end if;
      if c.status = 'published' and p->>'correct' is distinct from 'true' then
        raise exception 'This video already has a post link. Use Correct to replace it.' using errcode = '55000';
      end if;
      begin
        update private.ops_campaigns set status = 'published', updated_at = now(),
          receipt = jsonb_build_object('url', v_url, 'posted_at', coalesce(nullif(p->>'posted_at', '')::timestamptz, now()), 'recorded_by', uid,
            'corrected', c.status = 'published')
        where id = c.id;
      exception when unique_violation then
        raise exception 'This post link is already recorded for another video.' using errcode = '23505';
      end;
      perform private.ops_event('job content posted', c.code);
    when 'retire' then
      update private.ops_campaigns set status = 'retired', updated_at = now() where id = (p->>'id')::uuid and status <> 'retired' returning * into c;
      if not found then raise exception 'Unknown video.' using errcode = '22023'; end if;
    else raise exception 'Unknown content action.' using errcode = '22023';
  end case;
  return 'true';
exception when invalid_text_representation or invalid_datetime_format then
  raise exception 'Check the values you entered.' using errcode = '22023';
end $$;

-- The campaign follows its video task: rendered → review, approved → approved, failed or withheld → withheld.
create or replace function private.ops_campaign_video_state() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'video' and new.state is distinct from old.state then
    -- Approving or withholding from Review (ops_action 'review') moves the campaign too.
    update private.ops_campaigns set updated_at = now(), status = case
        when new.state = 'review' and status = 'rendering' then 'review'
        when new.state = 'approved' and status in ('rendering', 'review') and private.job_is_public(job_id) then 'approved'
        when new.state in ('failed', 'withheld') and status in ('rendering', 'review', 'approved') then 'withheld'
        else status end
      where video_task_id = new.id;
  end if;
  return null;
end $$;
create trigger ops_tasks_campaign_state after update of state on private.ops_tasks for each row execute function private.ops_campaign_video_state();

-- Candidate app: after a successful application, report the campaign code the candidate arrived with.
create or replace function public.record_campaign_application(p_code text, p_job uuid, p_seen_at timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user(); c private.ops_campaigns; app uuid;
begin
  if coalesce(p_code, '') !~ '^[a-z0-9]{8}$' or p_seen_at is null or p_seen_at < now() - interval '30 days' or p_seen_at > now() + interval '5 minutes' then return false; end if;
  select * into c from private.ops_campaigns where code = p_code and job_id = p_job;
  if c.id is null then return false; end if;
  select id into app from public.applications where job_id = p_job and candidate_id = uid and applied_at >= p_seen_at - interval '5 minutes';
  if app is null then return false; end if;
  insert into private.ops_campaign_applications (application_id, campaign_id) values (app, c.id) on conflict (application_id) do nothing;
  return found;
end $$;

revoke all on function private.ops_inr(bigint), private.ops_job_script(jsonb, text), private.ops_campaign_caption(jsonb, text, text),
  private.ops_campaign_video_state() from public, anon, authenticated, service_role;
revoke all on function public.ops_content_state(), public.ops_content_action(jsonb), public.record_campaign_application(text, uuid, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.ops_content_state(), public.ops_content_action(jsonb), public.record_campaign_application(text, uuid, timestamptz) to authenticated;

create or replace function public.schema_version()
returns text language sql immutable set search_path = '' as $$ select '202612150001'::text $$;
revoke all on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated, service_role;
