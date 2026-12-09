// Zoho connection saved from Admin (migration 202612120001): admin-only writes, service-only reads, no secrets in state.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world, makeCandidate } from './fixtures.mjs';

let api, admin, outsider;
const args = ['1000.CLIENTID12345', 'client-secret-123', '1000.refresh-token-abc', '123456789', 'Owner@GetKaamSetu.in', 'in'];
const connect = (who, a = args) => api.as(who, (s) => s('select public.ops_mail_connect($1,$2,$3,$4,$5,$6)', a));
const mailState = async () => (await api.as(admin, (s) => s('select public.ops_mail_state() s'))).rows[0].s;

before(async () => { ({ api, admin } = await world()); outsider = await makeCandidate(api, 'Zoho Outsider'); });

test('only an admin can connect; the worker alone can read the credentials', async () => {
  assert.match(await failure(connect(outsider)), /Not authorised/);
  assert.match(await failure(connect(admin, [...args.slice(0, 3), 'abc', ...args.slice(4)])), /incomplete/);
  await connect(admin);
  const s = await mailState();
  assert.equal(s.connected_from, 'owner@getkaamsetu.in');
  assert.ok(!JSON.stringify(s).includes('refresh-token') && !JSON.stringify(s).includes('client-secret'), 'state never contains secrets');
  assert.match(await failure(api.as(admin, (q) => q('select public.ops_mail_credentials()'))), /permission denied|Not authorised/);
  assert.match(await failure(api.as(admin, (q) => q('select * from private.ops_mail_credentials'))), /permission denied/);
  const c = (await api.asService((q) => q('select public.ops_mail_credentials() c'))).rows[0].c;
  assert.deepEqual(c, { clientId: args[0], clientSecret: args[1], refreshToken: args[2], accountId: args[3], from: 'owner@getkaamsetu.in', dc: 'in' });
  const audit = (await api.q(`select metadata::text m from private.audit_events where action = 'ops.mail.connect'`)).rows[0].m;
  assert.ok(!audit.includes('refresh') && !audit.includes('secret'), 'the audit entry holds no secrets');
});

test('reconnecting replaces the connection and cannot enable sending; disconnecting deletes it', async () => {
  await connect(admin, [args[0], args[1], '1000.second-refresh-token', '987654321', 'rishabh@getkaamsetu.in', 'in']);
  assert.equal((await api.q('select count(*)::int n from private.ops_mail_credentials')).rows[0].n, 1);
  assert.equal((await mailState()).connected_from, 'rishabh@getkaamsetu.in');
  assert.match(await failure(api.as(admin, (s) => s(`select public.ops_action('{"action":"mail-settings","sending_enabled":true,"auto_followups":false,"daily_limit":10,"followup_days":4,"max_followups":2}'::jsonb)`))),
    /turned off/, 'a connected mailbox cannot enable automated sending');
  assert.match(await failure(api.as(outsider, (s) => s('select public.ops_mail_disconnect()'))), /Not authorised/);
  await api.as(admin, (s) => s('select public.ops_mail_disconnect()'));
  const s = await mailState();
  assert.equal(s.connected_from, null); assert.equal(s.sending_enabled, false);
  assert.equal((await api.asService((q) => q('select public.ops_mail_credentials() c'))).rows[0].c, null);
});
