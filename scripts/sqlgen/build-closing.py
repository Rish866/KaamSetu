#!/usr/bin/env python3
"""Builds supabase/migrations/202612170001_closing_billing.sql.

public.ops_placement_action is copied from 202612110001_candidate_placements.sql and only its 'invoice' branch is
replaced: the legacy Placements path now delegates to the same invoice routine as Closing & billing
(private.ops_invoice_application), so both paths apply one set of billing rules and one hire gets one draft.
"""
from pathlib import Path

root = Path(__file__).resolve().parents[2]
source = (root / 'supabase/migrations/202612110001_candidate_placements.sql').read_text()
template = (root / 'scripts/sqlgen/closing.template.sql').read_text()

start = source.index('create or replace function public.ops_placement_action(')
body = source[start:source.index('end $$;', start) + len('end $$;')]
def branch(name, nxt):
    return body.index(f"    when '{name}' then\n"), body.index(f"    when '{nxt}' then\n") if nxt else body.index("    else raise exception 'Unknown placement action.'")

INVOICE = """    when 'link-application' then
      -- Link a legacy placement to the exact KaamSetu application it corresponds to (202612170001).
      select x.* into pl from private.ops_placements x where x.id = (p->>'id')::uuid for update;
      if not found then raise exception 'Candidate is unavailable.' using errcode = '22023'; end if;
      v_app := nullif(p->>'application_id', '')::uuid;
      if v_app is null or not (v_app = any(private.ops_placement_choices(pl.id))) then
        raise exception 'Choose one of this candidate''s applications at the employer onboarded by this contact.' using errcode = '22023';
      end if;
      if exists (select 1 from private.ops_invoices where placement_id = pl.id and application_id is distinct from v_app and status <> 'void') then
        raise exception 'This placement already has an invoice for another application.' using errcode = '55000';
      end if;
      update private.ops_placements set application_id = v_app, updated_at = now() where id = pl.id;
      insert into private.ops_placement_events (placement_id, stage, detail, actor) values (pl.id, 'note', 'Linked to KaamSetu application ' || v_app, uid);
    when 'invoice' then
      -- Same rules and the same draft as Closing & billing, through the exact application this placement is linked to.
      select x.* into pl from private.ops_placements x where x.id = (p->>'id')::uuid for update;
      if not found then raise exception 'Candidate is unavailable.' using errcode = '22023'; end if;
      v_app := pl.application_id;
      if v_app is null then
        v_choices := private.ops_placement_choices(pl.id);
        if cardinality(v_choices) = 0 then
          raise exception 'Not ready to invoice: joining and day 30 must be recorded and confirmed in KaamSetu by the employer and the candidate (or decided by KaamSetu). This placement has no KaamSetu application at an onboarded employer.'
            using errcode = '55000';
        elsif cardinality(v_choices) > 1 then
          raise exception 'Choose which KaamSetu application this placement is (the candidate has % at this employer).', cardinality(v_choices) using errcode = '55000';
        end if;
        v_app := v_choices[1];
        update private.ops_placements set application_id = v_app, updated_at = now() where id = pl.id;
      end if;
      return private.ops_invoice_application(v_app, uid, pl.id)->'number';
"""
a, b = branch('invoice', 'invoice-status')
body = body[:a] + INVOICE + body[b:]

STATUS_OLD = """      if v_to not in ('sent', 'paid', 'void') then raise exception 'Invalid invoice status.' using errcode = '22023'; end if;
"""
STATUS_NEW = STATUS_OLD + """      if v_to = 'sent' then
        -- Eligibility is checked again before a draft goes out (202612170001).
        select * into v_inv from private.ops_invoices where id = (p->>'id')::uuid;
        if v_inv.application_id is not null then
          v_blockers := private.invoice_blockers(v_inv.application_id);
          if cardinality(v_blockers) > 0 then
            raise exception 'Billing eligibility changed after this draft was made: %. Fix the record or void the draft.', array_to_string(v_blockers, '; ') using errcode = '55000';
          end if;
        end if;
      end if;
"""
assert body.count(STATUS_OLD) == 1
body = body.replace(STATUS_OLD, STATUS_NEW)

TERMS_OLD = """      insert into private.ops_employer_terms (email, fee_percent, replacement_days, payment_days, agreed_on, note, updated_by)
      values (lead.email, (p->>'fee_percent')::numeric, coalesce(nullif(p->>'replacement_days', '')::smallint, 0),
        coalesce(nullif(p->>'payment_days', '')::smallint, 15), private.ops_date(p->'agreed_on'), nullif(private.ops_text(p->'note', 500, true), ''), uid)
      on conflict (email) do update set fee_percent = excluded.fee_percent, replacement_days = excluded.replacement_days,
        payment_days = excluded.payment_days, agreed_on = excluded.agreed_on, note = excluded.note, updated_by = uid, updated_at = now();"""
TERMS_NEW = """      insert into private.ops_employer_terms (email, fee_percent, replacement_days, payment_days, agreed_on, note, rehire_fee, updated_by)
      values (lead.email, (p->>'fee_percent')::numeric, coalesce(nullif(p->>'replacement_days', '')::smallint, 0),
        coalesce(nullif(p->>'payment_days', '')::smallint, 15), private.ops_date(p->'agreed_on'), nullif(private.ops_text(p->'note', 500, true), ''),
        coalesce(p->>'rehire_fee', 'false') = 'true', uid)
      on conflict (email) do update set fee_percent = excluded.fee_percent, replacement_days = excluded.replacement_days,
        payment_days = excluded.payment_days, agreed_on = excluded.agreed_on, note = excluded.note, rehire_fee = excluded.rehire_fee, updated_by = uid, updated_at = now();"""
assert body.count(TERMS_OLD) == 1
body = body.replace(TERMS_OLD, TERMS_NEW)

decl = 'v_id uuid; v_to text; v_skills text[]; added integer := 0; card jsonb; v_number text; v_amount integer;'
assert body.count(decl) == 1
body = body.replace(decl, decl + '\n  v_app uuid; v_choices uuid[]; v_blockers text[]; v_inv private.ops_invoices;')
assert template.count('-- @@PLACEMENT_ACTION@@') == 1
(root / 'supabase/migrations/202612170001_closing_billing.sql').write_text(template.replace('-- @@PLACEMENT_ACTION@@', body))
print('wrote supabase/migrations/202612170001_closing_billing.sql')
