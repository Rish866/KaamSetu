# Generates supabase/migrations/202612100001_employer_communications.sql.
# ops_action and ops_outreach_draft are copied from 202612090001 (their latest definition) and patched exactly.
import re
src = open('supabase/migrations/202612090001_founder_operations.sql').read()
def fn(name):
    i = src.index(f'create or replace function {name}(')
    j = src.index('end $$;', i) + len('end $$;')
    return src[i:j]
def patch(body, pairs):
    for a, b in pairs:
        assert body.count(a) == 1, (a[:60], body.count(a))
        body = body.replace(a, b)
    return body

draft = patch(fn('private.ops_outreach_draft'), [
  ("select * into l from private.ops_leads where email = p->>'email' and status <> 'opted-out';",
   "select * into l from private.ops_leads where email = p->>'email' and status not in ('opted-out', 'bounced');"),
])
action = patch(fn('public.ops_action'), [
  ("if coalesce(v_status, '') not in ('new', 'contacted', 'replied', 'onboarded', 'opted-out') then",
   "if coalesce(v_status, '') not in ('new', 'contacted', 'replied', 'onboarded', 'opted-out', 'bounced') then"),
  ("       and (v_status = 'opted-out' or (payload ? 'follow'",
   "       and (v_status in ('opted-out', 'bounced') or (payload ? 'follow'"),
  ("if not exists (select 1 from private.ops_leads where email = v_email and status <> 'opted-out') then raise exception 'Lead is missing or opted out.'",
   "if not exists (select 1 from private.ops_leads where email = v_email and status not in ('opted-out', 'bounced')) then raise exception 'Lead is missing, bounced or opted out.'"),
  ("  else\n    raise exception 'Unknown action.' using errcode = '22023';",
   """  when 'note' then
    v_email := lower(private.ops_text(p->'email', 200));
    if not exists (select 1 from private.ops_leads where email = v_email) then raise exception 'Lead is missing.' using errcode = '22023'; end if;
    insert into private.ops_lead_events (email, kind, detail, actor) values (v_email, 'note', private.ops_text(p->'note', 500), auth.uid());
    return 'true';
  when 'mark-sent' then
    -- The founder sent an approved draft by hand: record it exactly like an automatic send.
    perform private.ops_record_send(private.ops_text(p->'id', 120), null, 'manual');
    return 'true';
  when 'log-reply' then
    v_email := lower(private.ops_text(p->'email', 200));
    perform private.ops_record_inbound(v_email, case when p->>'kind' = 'opt-out' then 'opt-out' else 'reply' end,
      private.ops_text(p->'summary', 300, true), null, 'manual');
    return 'true';
  when 'mail-settings' then
    if jsonb_typeof(p->'sending_enabled') <> 'boolean' or jsonb_typeof(p->'auto_followups') <> 'boolean'
       or jsonb_typeof(p->'daily_limit') <> 'number' or (p->>'daily_limit')::int not between 1 and 50
       or jsonb_typeof(p->'followup_days') <> 'number' or (p->>'followup_days')::int not between 2 and 21
       or jsonb_typeof(p->'max_followups') <> 'number' or (p->>'max_followups')::int not between 0 and 3 then
      raise exception 'Daily limit 1-50, follow-up gap 2-21 days, at most 3 follow-ups.' using errcode = '22023';
    end if;
    update private.ops_mail_settings set sending_enabled = (p->>'sending_enabled')::boolean, auto_followups = (p->>'auto_followups')::boolean,
      daily_limit = (p->>'daily_limit')::int, followup_days = (p->>'followup_days')::int, max_followups = (p->>'max_followups')::int, updated_at = now()
     where id = 1;
    perform private.audit('ops.mail_settings', 'ops', null, null, p - 'action');
    perform private.ops_event('email settings updated', 'mail');
    return 'true';
  else
    raise exception 'Unknown action.' using errcode = '22023';"""),
])

sql = open('scripts/sqlgen/communications.template.sql').read()
sql = sql.replace('-- @@OUTREACH_DRAFT@@', draft).replace('-- @@OPS_ACTION@@', action)
open('supabase/migrations/202612100001_employer_communications.sql', 'w').write(sql)
print('wrote 202612100001_employer_communications.sql')
