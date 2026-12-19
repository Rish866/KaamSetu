import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGeographyPolicy,
  DEFAULT_GEOGRAPHY_POLICY,
  geographyPolicyFromEnv,
} from '../../scripts/workers/geography.mjs';

test('default pilot policy keeps the pre-existing MMR/Thane/Pune behaviour', () => {
  assert.equal(DEFAULT_GEOGRAPHY_POLICY.scope, 'mmr-pune');
  assert.equal(DEFAULT_GEOGRAPHY_POLICY.includeRemote, false);
  for (const location of ['Mumbai, India', 'Navi Mumbai', 'Thane West', 'Pune', 'Hinjewadi Phase 2', 'Taloja MIDC', 'Panvel']) {
    assert.equal(DEFAULT_GEOGRAPHY_POLICY.classify(location), 'local', location);
  }
  for (const location of ['Bengaluru', 'Delhi', 'Nagpur', 'Remote - India', 'Remote', 'India']) {
    assert.equal(DEFAULT_GEOGRAPHY_POLICY.classify(location), null, location);
  }
});

test('maharashtra scope is cumulative and still excludes other states', () => {
  const policy = createGeographyPolicy({ scope: 'maharashtra' });
  assert.equal(policy.classify('Mumbai'), 'local');
  assert.equal(policy.classify('Nagpur, Maharashtra'), 'local');
  assert.equal(policy.classify('Chhatrapati Sambhajinagar'), 'local');
  assert.equal(policy.classify('Kalyan'), 'local');
  assert.equal(policy.classify('Bengaluru, Karnataka'), null);
  assert.equal(policy.classify('Remote - India'), null);
});

test('india scope covers major cities and an India-wide listing', () => {
  const policy = createGeographyPolicy({ scope: 'india' });
  for (const location of ['Bengaluru', 'Gurugram, Haryana', 'Greater Noida', 'Hyderabad', 'Kochi', 'India', 'Pune']) {
    assert.equal(policy.classify(location), 'local', location);
  }
  for (const location of ['Singapore', 'Dubai, UAE', 'Remote - US', 'London']) {
    assert.equal(policy.classify(location), null, location);
  }
});

test('remote roles require includeRemote and an explicit India mention', () => {
  const policy = createGeographyPolicy({ includeRemote: true });
  assert.equal(policy.classify('Remote - India'), 'remote');
  assert.equal(policy.classify('Remote (India)'), 'remote');
  assert.equal(policy.classify('India Remote'), 'remote');
  assert.equal(policy.classify('Remote'), null);
  assert.equal(policy.classify('Remote - United States'), null);
  assert.equal(policy.classify('Mumbai (Remote)'), 'local');
});

test('matching is word-boundary safe and tolerates messy input', () => {
  const policy = createGeographyPolicy();
  assert.equal(policy.classify('  pune,  maharashtra '), 'local');
  assert.equal(policy.classify('Puneri Paltan'), null);
  assert.equal(policy.classify(''), null);
  assert.equal(policy.classify(null), null);
  assert.equal(policy.classify(undefined), null);
  assert.deepEqual(policy.filter(['Delhi', 'Thane', 'Goa']), ['Thane']);
});

test('invalid configuration fails loudly instead of guessing', () => {
  assert.throws(() => createGeographyPolicy({ scope: 'worldwide' }), /Unsupported sourcing geography scope/);
  assert.throws(() => createGeographyPolicy({ scope: '' }), /Unsupported sourcing geography scope/);
  assert.throws(() => createGeographyPolicy({ includeRemote: 'yes' }), /must be a boolean/);
  assert.throws(() => geographyPolicyFromEnv({ SOURCING_INCLUDE_REMOTE: 'maybe' }), /SOURCING_INCLUDE_REMOTE/);
});

test('environment configuration defaults to the pilot and parses explicit widening', () => {
  const fallback = geographyPolicyFromEnv({});
  assert.equal(fallback.scope, 'mmr-pune');
  assert.equal(fallback.includeRemote, false);

  const widened = geographyPolicyFromEnv({
    SOURCING_GEOGRAPHY_SCOPE: ' India ',
    SOURCING_INCLUDE_REMOTE: 'true',
  });
  assert.equal(widened.scope, 'india');
  assert.equal(widened.includeRemote, true);
  assert.equal(widened.classify('Remote - India'), 'local');

  const explicitOff = geographyPolicyFromEnv({ SOURCING_INCLUDE_REMOTE: 'false' });
  assert.equal(explicitOff.includeRemote, false);
});
