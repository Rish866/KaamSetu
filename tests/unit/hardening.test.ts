import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSupabaseConfig } from '../../src/lib/supabase-config.ts';
import { parseAccess } from '../../src/lib/access.ts';
import { formatErrorForLog } from '../../src/lib/error-reporting.ts';

test('supabase config: missing, placeholder and invalid are rejected', () => {
  assert.equal(checkSupabaseConfig(undefined, undefined).ok, false);
  assert.equal(checkSupabaseConfig('https://example.supabase.co', 'k').ok, false);
  assert.equal(checkSupabaseConfig('https://ci-placeholder.supabase.co', 'ci-placeholder').ok, false);
  assert.equal(checkSupabaseConfig('not a url', 'k').ok, false);
  assert.equal(checkSupabaseConfig('http://abc.supabase.co', 'k').ok, false);
  assert.equal(checkSupabaseConfig('https://abc.supabase.co', 'real-key').ok, true);
  assert.equal(checkSupabaseConfig('http://127.0.0.1:54321', 'local-key').ok, true);
});

test('parseAccess validates the RPC shape', () => {
  assert.deepEqual(
    parseAccess({ account_kind: 'candidate', display_name: 'A', is_admin: false, status: 'active' }),
    { account_kind: 'candidate', display_name: 'A', is_admin: false, status: 'active' },
  );
  assert.equal(parseAccess(null), null);
  assert.equal(parseAccess({ account_kind: 'admin', is_admin: true, status: 'active' }), null);
  assert.equal(parseAccess({ account_kind: 'employer', is_admin: 'yes', status: 'active' }), null);
  assert.equal(parseAccess({ account_kind: 'employer', is_admin: false, status: 'unknown' }), null);
  assert.equal(parseAccess({ account_kind: 'employer', is_admin: false, status: 'suspended' })?.display_name, '');
});

test('error log format strips URL query strings and truncates', () => {
  const out = formatErrorForLog(new Error('failed https://x.supabase.co/auth/v1?token=secret123'));
  assert.match(out, /^\[kaamsetu:error\]/);
  assert.equal(out.includes('secret123'), false);
  assert.ok(formatErrorForLog('x'.repeat(500)).length <= 320);
});
