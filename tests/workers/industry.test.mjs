import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyIndustry, INDUSTRY_SLUGS } from '../../scripts/workers/industry.mjs';

test('taxonomy has the nine plan categories', () => {
  assert.deepEqual(INDUSTRY_SLUGS, [
    'manufacturing-industrial', 'logistics-warehouse', 'sales-business-development',
    'retail-hospitality', 'it-bpo', 'finance-accounts', 'healthcare',
    'construction-trades', 'other',
  ]);
});

test('classifies representative titles in every category', () => {
  const cases = [
    ['Production Supervisor', 'manufacturing-industrial'],
    ['Warehouse Executive', 'logistics-warehouse'],
    ['Delivery Executive', 'logistics-warehouse'],
    ['Business Development Executive', 'sales-business-development'],
    ['Field Sales Officer', 'sales-business-development'],
    ['Store Manager', 'retail-hospitality'],
    ['Front Office Executive', 'retail-hospitality'],
    ['Software Developer', 'it-bpo'],
    ['Customer Support Associate', 'it-bpo'],
    ['Telecaller', 'it-bpo'],
    ['Accountant', 'finance-accounts'],
    ['Staff Nurse', 'healthcare'],
    ['Civil Engineer', 'construction-trades'],
    ['Electrician', 'construction-trades'],
  ];
  for (const [title, industry] of cases) {
    assert.equal(classifyIndustry({ title }).industry, industry, title);
  }
});

test('specific trades win ties over generic IT wording', () => {
  assert.equal(classifyIndustry({ title: 'Civil Engineer' }).industry, 'construction-trades');
  assert.equal(classifyIndustry({ title: 'Warehouse Supervisor' }).industry, 'logistics-warehouse');
  assert.equal(classifyIndustry({ title: 'Sales Engineer' }).industry, 'sales-business-development');
});

test('the employer department counts double and can decide the result', () => {
  const byDepartment = classifyIndustry({ title: 'Executive', department: 'Supply Chain' });
  assert.equal(byDepartment.industry, 'logistics-warehouse');
  assert.deepEqual(byDepartment.matched, ['supply chain']);
  const overridden = classifyIndustry({ title: 'Sales Executive', department: 'Finance' });
  assert.equal(overridden.industry, 'finance-accounts');
});

test('unmatched or empty input is honestly other, with reasons shown when matched', () => {
  assert.deepEqual(classifyIndustry({ title: 'Chief Happiness Officer' }),
    { industry: 'other', label: 'Other', score: 0, matched: [] });
  assert.equal(classifyIndustry({}).industry, 'other');
  assert.equal(classifyIndustry().industry, 'other');
  const explained = classifyIndustry({ title: 'Senior Accountant - GST' });
  assert.equal(explained.industry, 'finance-accounts');
  assert.ok(explained.matched.includes('accountant'));
  assert.ok(explained.matched.includes('gst'));
});

test('matching is word-boundary safe', () => {
  assert.equal(classifyIndustry({ title: 'Salesforce Administrator' }).industry, 'other');
  assert.equal(classifyIndustry({ title: 'Nurse Practitioner' }).industry, 'healthcare');
});
