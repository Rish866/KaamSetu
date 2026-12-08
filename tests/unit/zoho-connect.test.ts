// "Connect Zoho Mail" exchange logic with a fake Zoho (no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { connectZoho } from '../../supabase/functions/_shared/zoho-connect-core.ts';

const input = { client_id: '1000.ABCDEFGHIJ1234567890', client_secret: 'secretsecret123', code: '1000.abcdef0123456789.fedcba9876543210', from: 'Rishabh@getkaamsetu.in', dc: 'in' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const accounts = { data: [
  { accountId: 111, primaryEmailAddress: 'other@getkaamsetu.in' },
  { accountId: 222, primaryEmailAddress: 'owner@getkaamsetu.in', emailAddress: [{ mailId: 'rishabh@getkaamsetu.in' }] }] };

test('exchanges the code, picks the mailbox that owns the address, and calls only Zoho India', async () => {
  const urls: string[] = [];
  const r = await connectZoho(input, async (url, init) => {
    urls.push(url);
    if (url.endsWith('/oauth/v2/token')) {
      const body = new URLSearchParams(String(init?.body));
      assert.equal(body.get('grant_type'), 'authorization_code'); assert.equal(body.get('code'), input.code);
      return json({ access_token: 'at', refresh_token: '1000.refresh-token-value' });
    }
    assert.equal((init?.headers as Record<string, string>).Authorization, 'Zoho-oauthtoken at');
    return json(accounts);
  });
  assert.deepEqual(r, { clientId: input.client_id, clientSecret: input.client_secret, refreshToken: '1000.refresh-token-value', accountId: '222', from: 'rishabh@getkaamsetu.in', dc: 'in' });
  assert.deepEqual(urls, ['https://accounts.zoho.in/oauth/v2/token', 'https://mail.zoho.in/api/accounts']);
});

test('bad input is refused before contacting Zoho', async () => {
  const never = async () => { throw new Error('no network expected'); };
  assert.match((await connectZoho({ ...input, client_id: 'abc' }, never) as { error: string }).error, /Client ID/);
  assert.match((await connectZoho({ ...input, code: 'hello' }, never) as { error: string }).error, /code should start/);
  assert.match((await connectZoho({ ...input, from: 'nope' }, never) as { error: string }).error, /email address/);
  assert.match((await connectZoho({ ...input, dc: 'xx' }, never) as { error: string }).error, /region/);
});

test('Zoho errors become plain guidance', async () => {
  const tokenError = (error: string) => async () => json({ error }, 400);
  assert.match((await connectZoho(input, tokenError('invalid_code')) as { error: string }).error, /expired or was already used/);
  assert.match((await connectZoho(input, tokenError('invalid_client')) as { error: string }).error, /other Zoho region/);
  const noMailbox = await connectZoho({ ...input, from: 'x@y.example' }, async (url) => url.endsWith('/token') ? json({ access_token: 'at', refresh_token: '1000.rt-value-xyz' }) : json(accounts));
  assert.match((noMailbox as { error: string }).error, /no mailbox or verified alias for x@y.example/);
  const noScope = await connectZoho(input, async (url) => url.endsWith('/token') ? json({ access_token: 'at', refresh_token: '1000.rt-value-xyz' }) : json({}, 401));
  assert.match((noScope as { error: string }).error, /ZohoMail.accounts.READ/);
});
