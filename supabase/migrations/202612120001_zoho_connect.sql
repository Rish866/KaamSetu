-- 202612120001 Connect Zoho Mail from Admin → Business Operations → Email & CRM (no terminal, no GitHub secrets).
-- The zoho-connect Edge Function exchanges the one-time Self Client code for a refresh token on the server, finds the
-- mailbox's account ID, and stores them here through ops_mail_connect as the signed-in admin. The browser never receives
-- the refresh token. private.ops_mail_credentials is unreachable through the API; only the background worker (service
-- role) reads it with ops_mail_credentials(). Disconnecting deletes it and switches sending off.

create table private.ops_mail_credentials (
  id smallint primary key check (id = 1),
  client_id text not null check (char_length(client_id) between 5 and 200),
  client_secret text not null check (char_length(client_secret) between 5 and 200),
  refresh_token text not null check (char_length(refresh_token) between 10 and 500),
  account_id text not null check (account_id ~ '^[0-9]{1,30}$'),
  from_address text not null check (from_address ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and char_length(from_address) <= 200),
  dc text not null default 'in' check (dc in ('in', 'com', 'eu')),
  connected_by uuid references public.profiles(id) on delete set null,
  connected_at timestamptz not null default now()
);
alter table private.ops_mail_credentials enable row level security;
revoke all on private.ops_mail_credentials from public, anon, authenticated, service_role;

create or replace function public.ops_mail_connect(p_client_id text, p_client_secret text, p_refresh_token text, p_account_id text,
  p_from text, p_dc text default 'in') returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_admin(array['admin']);
begin
  if p_dc not in ('in', 'com', 'eu') or coalesce(p_account_id, '') !~ '^[0-9]{1,30}$' or lower(coalesce(p_from, '')) !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
     or char_length(coalesce(p_client_id, '')) not between 5 and 200 or char_length(coalesce(p_client_secret, '')) not between 5 and 200
     or char_length(coalesce(p_refresh_token, '')) not between 10 and 500 then
    raise exception 'The Zoho connection details are incomplete.' using errcode = '22023';
  end if;
  insert into private.ops_mail_credentials (id, client_id, client_secret, refresh_token, account_id, from_address, dc, connected_by)
  values (1, btrim(p_client_id), btrim(p_client_secret), p_refresh_token, p_account_id, lower(btrim(p_from)), p_dc, uid)
  on conflict (id) do update set client_id = excluded.client_id, client_secret = excluded.client_secret, refresh_token = excluded.refresh_token,
    account_id = excluded.account_id, from_address = excluded.from_address, dc = excluded.dc, connected_by = uid, connected_at = now();
  update private.ops_mail_settings set last_sync_error = null, updated_at = now() where id = 1;
  perform private.audit('ops.mail.connect', 'ops_mail', null, null, jsonb_build_object('from', lower(btrim(p_from)), 'dc', p_dc));
  perform private.ops_event('zoho mail connected', lower(btrim(p_from)));
  return true;
end $$;

create or replace function public.ops_mail_disconnect() returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin(array['admin']);
  delete from private.ops_mail_credentials where id = 1;
  update private.ops_mail_settings set sending_enabled = false, last_sync = null, last_sync_error = null, updated_at = now() where id = 1;
  perform private.audit('ops.mail.disconnect', 'ops_mail', null);
  perform private.ops_event('zoho mail disconnected', 'Email & CRM');
  return true;
end $$;

-- Worker only.
create or replace function public.ops_mail_credentials() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null then raise exception 'Not authorised' using errcode = '42501'; end if;
  return (select jsonb_build_object('clientId', client_id, 'clientSecret', client_secret, 'refreshToken', refresh_token,
    'accountId', account_id, 'from', from_address, 'dc', dc) from private.ops_mail_credentials where id = 1);
end $$;

-- Same as 202612100001, plus which address is connected (never the secrets).
create or replace function public.ops_mail_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s private.ops_mail_settings; c private.ops_mail_credentials;
begin
  perform private.require_admin(array['admin']);
  select * into s from private.ops_mail_settings where id = 1;
  select * into c from private.ops_mail_credentials where id = 1;
  return to_jsonb(s) - 'id' || jsonb_build_object(
    'connected_from', c.from_address, 'connected_at', c.connected_at,
    'sent_today', (select count(*) from private.ops_lead_events where kind = 'sent' and (at at time zone 'Asia/Kolkata')::date = private.ops_today()),
    'waiting_to_send', (select count(*) from private.ops_tasks where kind = 'outreach' and state = 'approved'),
    'replies_7d', (select count(*) from private.ops_lead_events where kind = 'reply' and at > now() - interval '7 days'),
    'bounces_7d', (select count(*) from private.ops_lead_events where kind = 'bounce' and at > now() - interval '7 days'));
end $$;

revoke all on function public.ops_mail_connect(text, text, text, text, text, text), public.ops_mail_disconnect(), public.ops_mail_credentials(),
  public.ops_mail_state() from public, anon, authenticated, service_role;
grant execute on function public.ops_mail_connect(text, text, text, text, text, text), public.ops_mail_disconnect(), public.ops_mail_state() to authenticated;
grant execute on function public.ops_mail_credentials() to service_role;

create or replace function public.schema_version()
returns text language sql immutable set search_path = '' as $$ select '202612120001'::text $$;
revoke all on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated, service_role;
