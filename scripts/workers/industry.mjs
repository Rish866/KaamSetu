// Industry taxonomy for sourced employer openings (Phase 1 of
// docs/ZERO_BUDGET_UPGRADE_PLAN.md).
//
// Deterministic, explainable keyword classification over the opening title
// and the department/team the employer's own feed publishes. No external
// model, no candidate data. The department counts double because it is the
// employer's own grouping; the title breaks most ties. Anything unmatched is
// honestly labelled "other" instead of being forced into a bucket.
//
// The slug list is mirrored by the check constraint in
// supabase/migrations/202612200001_sourcing_industry.sql — change both together.

export const INDUSTRY_TAXONOMY = Object.freeze([
  { slug: 'manufacturing-industrial', label: 'Manufacturing / Industrial' },
  { slug: 'logistics-warehouse', label: 'Logistics / Warehouse' },
  { slug: 'sales-business-development', label: 'Sales / Business Development' },
  { slug: 'retail-hospitality', label: 'Retail / Hospitality' },
  { slug: 'it-bpo', label: 'IT / BPO' },
  { slug: 'finance-accounts', label: 'Finance / Accounts' },
  { slug: 'healthcare', label: 'Healthcare' },
  { slug: 'construction-trades', label: 'Construction / Trades' },
  { slug: 'other', label: 'Other' },
]);

export const INDUSTRY_SLUGS = Object.freeze(INDUSTRY_TAXONOMY.map((entry) => entry.slug));
export const industryLabel = (slug) =>
  INDUSTRY_TAXONOMY.find((entry) => entry.slug === slug)?.label ?? 'Other';

// Order matters only for exact score ties: more specific trades first, so a
// "Civil Engineer" lands in construction rather than IT and a "Warehouse
// Supervisor" in logistics rather than manufacturing.
const RULES = [
  ['healthcare', [
    'nurse', 'nursing', 'doctor', 'physician', 'surgeon', 'pharmacist', 'pharmacy',
    'medical', 'clinical', 'hospital', 'patient', 'diagnostic', 'radiology',
    'physiotherapist', 'dentist', 'dental', 'lab technician', 'pathology',
    'healthcare', 'health care', 'caregiver', 'ward', 'icu', 'operation theatre',
  ]],
  ['construction-trades', [
    'civil engineer', 'site engineer', 'construction', 'electrician', 'plumber',
    'welder', 'fitter', 'carpenter', 'mason', 'painter', 'hvac', 'surveyor',
    'quantity surveyor', 'foreman', 'scaffolding', 'crane operator', 'mep',
    'structural', 'architect', 'interior designer', 'maintenance technician',
  ]],
  ['logistics-warehouse', [
    'warehouse', 'logistics', 'supply chain', 'dispatch', 'delivery', 'driver',
    'fleet', 'inventory', 'storekeeper', 'packing', 'picker', 'forklift',
    'shipping', 'freight', 'procurement', 'purchase executive', 'materials',
    'last mile', 'hub operations', 'sortation',
  ]],
  ['manufacturing-industrial', [
    'manufacturing', 'production', 'plant', 'factory', 'industrial', 'quality control',
    'quality assurance', 'qc inspector', 'assembly', 'machinist', 'cnc', 'tool room',
    'process engineer', 'maintenance engineer', 'safety officer', 'ehs', 'textile',
    'chemical plant', 'operator', 'technician',
  ]],
  ['finance-accounts', [
    'accountant', 'accounts', 'accounting', 'finance', 'financial', 'auditor', 'audit',
    'taxation', 'gst', 'tally', 'bookkeeping', 'payroll', 'billing', 'credit',
    'collections', 'banking', 'insurance', 'loan', 'underwriting', 'treasury',
    'chartered accountant', 'cost accountant',
  ]],
  ['retail-hospitality', [
    'retail', 'store manager', 'store executive', 'cashier', 'sales associate',
    'hospitality', 'hotel', 'restaurant', 'chef', 'cook', 'waiter', 'housekeeping',
    'front office', 'guest relations', 'barista', 'kitchen', 'food and beverage',
    'f&b', 'merchandiser', 'visual merchandising',
  ]],
  ['sales-business-development', [
    'sales', 'business development', 'bd executive', 'bde', 'account executive',
    'account manager', 'relationship manager', 'field sales', 'inside sales',
    'tele sales', 'telesales', 'channel sales', 'territory', 'lead generation',
    'pre sales', 'presales', 'client acquisition', 'growth manager',
  ]],
  ['it-bpo', [
    'software', 'developer', 'programmer', 'data analyst', 'data scientist',
    'data engineer', 'machine learning', 'devops', 'qa engineer', 'test engineer',
    'frontend', 'front end', 'backend', 'back end', 'full stack', 'fullstack',
    'web developer', 'mobile developer', 'android developer', 'ios developer',
    'system administrator', 'network engineer', 'technical support', 'it support',
    'customer support', 'customer service', 'customer success', 'call centre',
    'call center', 'bpo', 'telecaller', 'voice process', 'non voice', 'chat support',
    'product manager', 'ui designer', 'ux designer', 'graphic designer',
    'digital marketing', 'seo', 'content writer', 'hr executive', 'human resources',
    'recruiter', 'talent acquisition',
  ]],
];

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const compiled = RULES.map(([slug, terms]) => ({
  slug,
  terms: terms.map((term) => ({
    term,
    pattern: new RegExp(`\\b${escapeRegExp(term).replace(/ /g, '[\\s-]+')}\\b`, 'i'),
  })),
}));

const clean = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

// classifyIndustry({ title, department }) -> { industry, label, score, matched }
// matched lists the exact terms that fired, so a human can see why.
export function classifyIndustry({ title, department } = {}) {
  const titleText = clean(title);
  const departmentText = clean(department);
  let best = null;
  for (const rule of compiled) {
    let score = 0;
    const matched = [];
    for (const { term, pattern } of rule.terms) {
      if (departmentText && pattern.test(departmentText)) {
        score += 2;
        matched.push(term);
      } else if (titleText && pattern.test(titleText)) {
        score += 1;
        matched.push(term);
      }
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { industry: rule.slug, score, matched };
    }
  }
  if (!best) return { industry: 'other', label: 'Other', score: 0, matched: [] };
  return { ...best, label: industryLabel(best.industry) };
}
