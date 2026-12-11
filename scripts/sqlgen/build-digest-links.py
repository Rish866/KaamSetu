#!/usr/bin/env python3
"""Builds supabase/migrations/202612190001_digest_links.sql. private.ops_needs_items is copied from the applied
202612180001_needs_action.sql and only the feed-failure rule is patched, so every other queue rule stays identical."""
from pathlib import Path
root = Path(__file__).resolve().parents[2]
src = (root / 'supabase/migrations/202612180001_needs_action.sql').read_text()
tpl = (root / 'scripts/sqlgen/digest-links.template.sql').read_text()
start = src.index('create or replace function private.ops_needs_items()')
body = src[start:src.index('$$;', src.index('select distinct on (key)', start)) + 3]
old = "where f.active and f.provider <> 'manual' and f.last_error is not null and (f.last_success is null or f.last_success < now() - interval '26 hours')"
new = "where f.active and f.provider <> 'manual' and f.last_error is not null and coalesce(f.last_success, f.created_at) < now() - interval '26 hours'"
assert body.count(old) == 1
body = body.replace(old, new).replace("coalesce(f.last_success, f.next_scan) + interval '26 hours'", "coalesce(f.last_success, f.created_at) + interval '26 hours'")
assert tpl.count('-- @@NEEDS_ITEMS@@') == 1
out = tpl.replace('-- @@NEEDS_ITEMS@@', body + "\nrevoke all on function private.ops_needs_items() from public, anon, authenticated, service_role;")
(root / 'supabase/migrations/202612190001_digest_links.sql').write_text(out)
print('wrote supabase/migrations/202612190001_digest_links.sql')
