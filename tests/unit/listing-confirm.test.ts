// Employer listing confirmation request handling with a fake database (no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleListing, type Rpc } from '../../supabase/functions/_shared/listing-confirm-core.ts';

const token = 'a'.repeat(64);
const recorder = (reply: Awaited<ReturnType<Rpc>>) => {
  const calls: [string, Record<string, unknown>][] = [];
  const rpc: Rpc = async (fn, args) => { calls.push([fn, args]); return reply; };
  return { calls, rpc };
};

test('malformed tokens never reach the database', async () => {
  const { calls, rpc } = recorder({ data: null, error: null });
  for (const t of [undefined, '', 'abc', 'g'.repeat(64), `${token}x`]) assert.equal((await handleListing({ action: 'view', token: t }, rpc)).status, 404);
  assert.equal((await handleListing(null, rpc)).status, 400);
  assert.equal((await handleListing([], rpc)).status, 400);
  assert.equal(calls.length, 0);
});

test('view returns the listing, or 404 for a replaced link', async () => {
  const ok = recorder({ data: { status: 'awaiting', company: 'Bright' }, error: null });
  assert.deepEqual(await handleListing({ action: 'view', token: token.toUpperCase() }, ok.rpc), { status: 200, body: { listing: { status: 'awaiting', company: 'Bright' } } });
  assert.deepEqual(ok.calls, [['ops_listing_view', { p_token: token }]]);
  const gone = recorder({ data: null, error: null });
  assert.match(String((await handleListing({ action: 'view', token }, gone.rpc)).body.error), /replaced by a newer link/);
});

test('submit forwards only the form fields, shows database rule messages, and hides internal errors', async () => {
  const ok = recorder({ data: 'confirmed', error: null });
  const r = await handleListing({ action: 'submit', token, decision: 'confirm', permission: true, name: 'P', details: { title: 'X' }, extra: 'dropped', p_token: 'evil' }, ok.rpc);
  assert.deepEqual(r, { status: 200, body: { status: 'confirmed' } });
  assert.deepEqual(ok.calls[0], ['ops_listing_submit', { p_token: token, p: { decision: 'confirm', permission: 'true', name: 'P', details: { title: 'X' } } }]);
  const rule = recorder({ data: null, error: { code: '22023', message: 'Use your work email at bright.example.' } });
  assert.deepEqual(await handleListing({ action: 'submit', token, decision: 'confirm' }, rule.rpc), { status: 400, body: { error: 'Use your work email at bright.example.' } });
  const internal = recorder({ data: null, error: { code: '42883', message: 'function does not exist' } });
  assert.match(String((await handleListing({ action: 'submit', token }, internal.rpc)).body.error), /Something went wrong/);
  const big = recorder({ data: null, error: null });
  assert.equal((await handleListing({ action: 'submit', token, details: { description: 'x'.repeat(8000) } }, big.rpc)).status, 413);
  assert.equal(big.calls.length, 0);
  assert.equal((await handleListing({ action: 'delete', token }, big.rpc)).status, 400);
});
