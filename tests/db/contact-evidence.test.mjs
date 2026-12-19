import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world, makeCandidate } from './fixtures.mjs';

let api, admin, outsider, feedId, openingId;
const action = (actor, p) => api.as(actor, async sql => (await sql('select public.ops_sourcing_action($1::jsonb) as result', [JSON.stringify(p)])).rows[0].result);
const state = (actor = admin) => api.as(actor, async sql => (await sql('select public.ops_sourcing_state() as result')).rows[0].result);

before(async () => {
  ({ api, admin } = await world());
  outsider = await makeCandidate(api, 'Contact outsider');
  await api.q('update private.ops_sourcing_feeds set active=false');
  await action(admin, { action: 'add-feed', provider: 'lever', slug: 'evidence-co', company: 'Evidence Co', careers_url: 'https://example.test/careers' });
  const [feed] = await api.asService(async sql => (await sql('select * from public.ops_sourcing_claim()')).rows);
  feedId = feed.id;
  const today = (await api.q('select private.ops_today()::text d')).rows[0].d;
  await api.asService(async sql => sql('select public.ops_sourcing_finish($1,$2,$3::jsonb,false)',
    [feed.id, feed.lease, JSON.stringify([{ external_id: 'sales', title: 'Sales Executive', location: 'Thane', source: 'https://jobs.lever.co/evidence-co/sales', posted_on: today }])]));
  openingId = (await state()).openings.find(o => o.external_id === 'sales').id;
});

test('contact evidence is admin-only and needs a published source', async () => {
  const record = { action: 'record-contact', feed_id: feedId, channel: 'hiring-inbox', email: 'careers@example.test', source_url: 'https://example.test/contact' };
  assert.ok(await failure(action(outsider, record)));
  assert.ok(await failure(api.as(admin, sql => sql('select * from private.ops_employer_contacts'))));
  assert.match(await failure(action(admin, { ...record, source_url: 'http://example.test/contact' })) ?? '', /public HTTPS page/);
  assert.match(await failure(action(admin, { ...record, email: 'not-an-email' })) ?? '', /published business email/);
  assert.match(await failure(action(admin, { ...record, channel: 'personal' })) ?? '', /hiring inbox/);
  const id = await action(admin, record);
  const again = await action(admin, { ...record, published_role: 'Talent Acquisition' });
  assert.equal(again, id, 're-recording the same inbox updates one evidence row');
  const contact = (await state()).contacts.find(c => c.id === id);
  assert.equal(contact.verification, 'unverified');
  assert.equal(contact.published_role, 'Talent Acquisition');
  assert.equal(contact.company, 'Evidence Co');
});

test('only a verified recorded contact can prepare a draft; forms are evidence, not email', async () => {
  const contact = (await state()).contacts[0];
  assert.match(await failure(action(admin, { action: 'prepare', id: openingId, contact_id: contact.id })) ?? '', /Verify this contact/);
  await action(admin, { action: 'verify-contact', id: contact.id, state: 'verified' });
  const draftId = await action(admin, { action: 'prepare', id: openingId, contact_id: contact.id });
  assert.ok(draftId);
  const opening = (await state()).openings.find(o => o.id === openingId);
  assert.equal(opening.contact_email, 'careers@example.test');
  assert.equal(opening.contact_source, 'https://example.test/contact');

  const formId = await action(admin, { action: 'record-contact', feed_id: feedId, channel: 'contact-form',
    form_url: 'https://example.test/hiring-form', source_url: 'https://example.test/careers' });
  await action(admin, { action: 'verify-contact', id: formId, state: 'verified' });
  assert.match(await failure(action(admin, { action: 'prepare', id: openingId, contact_id: formId })) ?? '', /recorded email contact/);
  await action(admin, { action: 'delete-contact', id: formId });
  assert.equal((await state()).contacts.some(c => c.id === formId), false);
});

test('bounced and opted-out contacts cannot prepare new drafts', async () => {
  await api.q("insert into private.ops_leads (email, company, role, location, source, observed, status) values ('bounced@example.test','Evidence Co','Sales Executive','Thane','https://example.test', private.ops_today(), 'bounced')");
  assert.match(await failure(action(admin, { action: 'prepare', id: openingId, email: 'bounced@example.test', contact_source: 'https://example.test/contact' })) ?? '',
    /already has an introduction draft|opted out or bounced/);
});
