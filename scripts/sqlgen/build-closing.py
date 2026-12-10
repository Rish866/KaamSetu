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
a = body.index("    when 'invoice' then\n")
b = body.index("    when 'invoice-status' then\n")
new_branch = """    when 'invoice' then
      -- Same rules and the same draft as Closing & billing: the placement must be the candidate's KaamSetu application at
      -- an employer onboarded through Listings, with joining and day 30 confirmed there (202612170001).
      select x.* into pl from private.ops_placements x where x.id = (p->>'id')::uuid for update;
      if not found then raise exception 'Candidate is unavailable.' using errcode = '22023'; end if;
      select * into req from private.ops_requirements where id = pl.requirement_id;
      v_app := private.ops_placement_application(pl.candidate_id, req.email);
      if v_app is null then
        raise exception 'Not ready to invoice: joining and day 30 must be recorded and confirmed in KaamSetu by the employer and the candidate (or decided by KaamSetu). This placement has no KaamSetu application at an onboarded employer.'
          using errcode = '55000';
      end if;
      return private.ops_invoice_application(v_app, uid, pl.id)->'number';
"""
body = body[:a] + new_branch + body[b:]
decl = 'v_id uuid; v_to text; v_skills text[]; added integer := 0; card jsonb; v_number text; v_amount integer;'
assert body.count(decl) == 1
body = body.replace(decl, decl + ' v_app uuid;')
assert template.count('-- @@PLACEMENT_ACTION@@') == 1
(root / 'supabase/migrations/202612170001_closing_billing.sql').write_text(template.replace('-- @@PLACEMENT_ACTION@@', body))
print('wrote supabase/migrations/202612170001_closing_billing.sql')
