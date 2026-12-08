import assert from 'node:assert/strict';
import test from 'node:test';
import { proxyOperations } from './cloudflare-worker.mjs';

const site = 'https://www.getkaamsetu.in';
const env = { OPS_ACCESS_CLIENT_ID: 'test-id', OPS_ACCESS_CLIENT_SECRET: 'test-secret' };

test('only same-origin operations requests reach the upstream', async () => {
  const reject = () => assert.fail('request must stay at the Worker');
  for (const path of ['/', '/jobs', '/admin/operations', '/ops-service-other/']) {
    assert.equal((await proxyOperations(new Request(site + path), env, reject)).status, 404);
  }
  const hostile = new Request(site + '/ops-service/api/state', { headers: { Origin: 'https://other.invalid' } });
  assert.equal((await proxyOperations(hostile, env, reject)).status, 403);
  const wrongHost = new Request('https://other.invalid/ops-service/api/state');
  assert.equal((await proxyOperations(wrongHost, env, reject)).status, 404);
});

test('preserves the admin session and payload while keeping the upstream response private', async () => {
  const request = new Request(site + '/ops-service/api/action', {
    method: 'POST', body: '{"action":"example"}', headers: {
      Origin: site, Authorization: 'Bearer admin-test-token', 'Content-Type': 'application/json',
      Cookie: 'unrelated=test', 'CF-Access-Client-Secret': 'untrusted',
    },
  });
  const result = await proxyOperations(request, env, async (target, options) => {
    assert.equal(target.href, 'https://ops-origin.getkaamsetu.in/api/action');
    assert.equal(options.headers.get('Authorization'), 'Bearer admin-test-token');
    assert.equal(options.headers.get('Origin'), site);
    assert.equal(options.headers.get('CF-Access-Client-Secret'), 'test-secret');
    assert.equal(options.headers.has('Cookie'), false);
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.equal(await new Response(options.body).text(), '{"action":"example"}');
    return new Response('denied', { status: 403, headers: {
      'Cache-Control': 'public', 'Set-Cookie': 'origin=unrelated', 'Content-Security-Policy': "frame-ancestors 'self'",
    } });
  });
  assert.equal(result.status, 403);
  assert.equal(await result.text(), 'denied');
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
  assert.equal(result.headers.has('Set-Cookie'), false);
  assert.equal(result.headers.get('Content-Security-Policy'), "frame-ancestors 'self'");
});

test('keeps the upstream hostname fixed and fails closed if unavailable', async () => {
  const request = new Request(site + '/ops-service//other.invalid?test=1');
  assert.equal((await proxyOperations(request, {}, () => assert.fail('missing credentials'))).status, 503);
  let upstreamCalled = false;
  const result = await proxyOperations(request, env, target => {
    upstreamCalled = true;
    assert.equal(target.origin, 'https://ops-origin.getkaamsetu.in');
    assert.equal(target.search, '?test=1');
    return Promise.reject(new Error('upstream unavailable'));
  });
  assert.equal(upstreamCalled, true);
  assert.equal(result.status, 503);
});
