-- 202612130001 Zoho Mail is reply tracking only (Phase A of docs/KIRO_AUTOMATION_HANDOFF.md).
-- The Zoho Mail usage policy excludes automated and bulk sending, so the legacy automated sender from 202612100001 is
-- switched off at the database level:
-- * sending_enabled and auto_followups are forced false and cannot be switched on again (constraint + trigger with a
--   plain message). Connecting or reconnecting a mailbox never changes this.
-- * ops_mail_claim() always returns no rows and ops_mail_sent() refuses, so no worker version can send.
-- * Approved drafts are sent by the founder from the Zoho mailbox as normal one-to-one correspondence and recorded
--   with "Mark as sent"; the worker then tracks replies, bounces and opt-outs for those contacts, which stop follow-ups.
-- * Follow-up drafts always wait for review.

update private.ops_mail_settings set sending_enabled = false, auto_followups = false, updated_at = now() where id = 1;
-- Drafts the legacy sender had claimed go back to the approved queue for a manual send.
update private.ops_tasks set state = 'approved', lease_until = null where kind = 'outreach' and state = 'sending';

create or replace function private.ops_mail_no_auto_send() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.sending_enabled or new.auto_followups then
    raise exception 'Automated sending through Zoho Mail is turned off. Send approved drafts yourself from Zoho, then press Mark as sent.'
      using errcode = '22023';
  end if;
  return new;
end $$;
create trigger ops_mail_settings_no_auto_send before insert or update on private.ops_mail_settings
  for each row execute function private.ops_mail_no_auto_send();
alter table private.ops_mail_settings add constraint ops_mail_settings_reply_only check (not sending_enabled and not auto_followups);

create or replace function public.ops_mail_claim() returns table (id text, to_address text, subject text, body text)
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null then raise exception 'Not authorised' using errcode = '42501'; end if;
  return; -- Automated sending is disabled (202612130001).
end $$;

create or replace function public.ops_mail_sent(p_id text, p_ok boolean, p_message_id text default null, p_error text default null, p_bounced boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null then raise exception 'Not authorised' using errcode = '42501'; end if;
  raise exception 'Automated sending is disabled.' using errcode = '55000';
end $$;

-- Same as 202612120001, plus the explicit mode and how many contacts the inbox sync watches.
create or replace function public.ops_mail_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s private.ops_mail_settings; c private.ops_mail_credentials;
begin
  perform private.require_admin(array['admin']);
  select * into s from private.ops_mail_settings where id = 1;
  select * into c from private.ops_mail_credentials where id = 1;
  return to_jsonb(s) - 'id' || jsonb_build_object(
    'mode', 'reply-tracking', 'automated_sending', false,
    'connected_from', c.from_address, 'connected_at', c.connected_at,
    'watching', (select count(*) from private.ops_leads l where l.status not in ('opted-out', 'bounced')
                  and exists (select 1 from private.ops_lead_events e where e.email = l.email and e.kind = 'sent')),
    'sent_today', (select count(*) from private.ops_lead_events where kind = 'sent' and (at at time zone 'Asia/Kolkata')::date = private.ops_today()),
    'waiting_to_send', (select count(*) from private.ops_tasks where kind = 'outreach' and state = 'approved'),
    'replies_7d', (select count(*) from private.ops_lead_events where kind = 'reply' and at > now() - interval '7 days'),
    'bounces_7d', (select count(*) from private.ops_lead_events where kind = 'bounce' and at > now() - interval '7 days'));
end $$;

revoke all on function private.ops_mail_no_auto_send() from public, anon, authenticated, service_role;
revoke all on function public.ops_mail_claim(), public.ops_mail_sent(text, boolean, text, text, boolean), public.ops_mail_state()
  from public, anon, authenticated, service_role;
grant execute on function public.ops_mail_state() to authenticated;
grant execute on function public.ops_mail_claim(), public.ops_mail_sent(text, boolean, text, text, boolean) to service_role;

create or replace function public.schema_version()
returns text language sql immutable set search_path = '' as $$ select '202612130001'::text $$;
revoke all on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated, service_role;
