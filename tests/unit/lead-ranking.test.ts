import test from 'node:test';
import assert from 'node:assert/strict';
import { leadScore } from '../../src/lib/leadRanking.ts';

const today = '2026-12-19';
const opening = { posted_on: '2026-12-17', draft_id: null, lead_status: null };
const verified = [{ channel: 'hiring-inbox', email: 'careers@example.test', verification: 'verified', lead_status: null }];

test('fresh vacancy with verified contact ranks highest, with reasons', () => {
  const best = leadScore(opening, 6, verified, today);
  assert.equal(best.score, 85);
  assert.deepEqual(best.reasons, ['Posted within 7 days', '6 openings at this employer', 'Verified published contact']);
  const bare = leadScore({ posted_on: null, draft_id: null, lead_status: null }, 1, [], today);
  assert.equal(bare.score, 0);
  assert.ok(best.score > bare.score);
});

test('contact quality tiers: recorded > form > none; suppressed contacts do not count', () => {
  const recorded = leadScore(opening, 1, [{ ...verified[0], verification: 'unverified' }], today);
  const form = leadScore(opening, 1, [{ channel: 'contact-form', email: null, verification: 'verified', lead_status: null }], today);
  const suppressed = leadScore(opening, 1, [{ ...verified[0], lead_status: 'opted-out' }], today);
  assert.ok(recorded.score > form.score);
  assert.equal(suppressed.reasons.at(-1), 'No contact recorded yet');
});

test('prior CRM state moves the score both ways', () => {
  const replied = leadScore({ ...opening, lead_status: 'replied' }, 1, verified, today);
  const drafted = leadScore({ ...opening, draft_id: 'task-1', lead_status: 'contacted' }, 1, verified, today);
  assert.ok(replied.score > leadScore(opening, 1, verified, today).score);
  assert.ok(drafted.score < leadScore(opening, 1, verified, today).score);
});
