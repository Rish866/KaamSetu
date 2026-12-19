// Configurable geography policy for employer-feed sourcing (Phase 1 of
// docs/ZERO_BUDGET_UPGRADE_PLAN.md).
//
// The pilot scope stays "mmr-pune" by default, matching the location list the
// sourcing worker used before this module existed, so production intake does
// not change until the owner deliberately widens it. Widening is an explicit
// configuration choice (SOURCING_GEOGRAPHY_SCOPE / SOURCING_INCLUDE_REMOTE),
// never a silent code change.
//
// Scopes are cumulative: "maharashtra" includes every "mmr-pune" term and
// "india" includes every "maharashtra" term. Remote roles are only accepted
// when includeRemote is on AND the listing also names India, so a US/EU remote
// posting on an Indian company's board is not imported into the marketplace.

// Exact pre-existing pilot list (Mumbai/MMR, Thane, Navi Mumbai, Pune).
const MMR_PUNE_TERMS = [
  'mumbai', 'bombay', 'thane', 'pune', 'poona', 'pimpri', 'chinchwad',
  'hinjewadi', 'hinjawadi', 'taloja', 'kharghar', 'airoli', 'vashi',
  'panvel', 'belapur', 'nerul', 'rabale', 'ghansoli',
];

const MAHARASHTRA_TERMS = [
  'maharashtra', 'kalyan', 'dombivli', 'bhiwandi', 'vasai', 'virar',
  'ulhasnagar', 'ambernath', 'badlapur', 'talegaon', 'lonavala', 'palghar',
  'raigad', 'nagpur', 'nashik', 'aurangabad', 'chhatrapati sambhajinagar',
  'kolhapur', 'solapur', 'amravati', 'satara', 'sangli', 'jalgaon', 'akola',
  'latur', 'ahmednagar', 'ahilyanagar', 'ratnagiri', 'wardha', 'chandrapur',
  'nanded', 'parbhani', 'beed', 'dharashiv', 'osmanabad', 'hingoli', 'washim',
  'gadchiroli', 'gondia', 'bhandara', 'yavatmal', 'buldhana', 'dhule',
  'nandurbar',
];

const INDIA_TERMS = [
  'india', 'delhi', 'new delhi', 'gurgaon', 'gurugram', 'noida',
  'greater noida', 'faridabad', 'ghaziabad', 'bengaluru', 'bangalore',
  'hyderabad', 'secunderabad', 'chennai', 'kolkata', 'ahmedabad', 'surat',
  'vadodara', 'baroda', 'jaipur', 'lucknow', 'kanpur', 'indore', 'bhopal',
  'patna', 'coimbatore', 'kochi', 'cochin', 'chandigarh', 'mohali',
  'panchkula', 'bhubaneswar', 'guwahati', 'dehradun', 'raipur', 'ranchi',
  'visakhapatnam', 'vizag', 'vijayawada', 'mysuru', 'mysore',
  'thiruvananthapuram', 'trivandrum', 'goa', 'panaji', 'ludhiana',
  'amritsar', 'agra', 'varanasi', 'meerut', 'rajkot', 'madurai', 'hubballi',
  'hubli', 'belagavi', 'belgaum', 'mangaluru', 'mangalore', 'kozhikode',
  'calicut', 'thrissur', 'jodhpur', 'udaipur', 'kota', 'prayagraj',
  'allahabad', 'gwalior', 'jabalpur', 'siliguri', 'cuttack', 'jamshedpur',
  'dhanbad', 'shillong', 'imphal', 'agartala', 'aizawl', 'kohima',
  'itanagar', 'gangtok', 'port blair', 'puducherry', 'pondicherry',
  'srinagar', 'jammu', 'shimla', 'haridwar', 'rishikesh', 'ajmer',
  'aligarh', 'bareilly', 'moradabad', 'gorakhpur', 'salem',
  'tiruchirappalli', 'trichy', 'tirupati', 'guntur', 'nellore', 'warangal',
];

const SCOPE_TERMS = {
  'mmr-pune': MMR_PUNE_TERMS,
  maharashtra: [...MMR_PUNE_TERMS, ...MAHARASHTRA_TERMS],
  india: [...MMR_PUNE_TERMS, ...MAHARASHTRA_TERMS, ...INDIA_TERMS],
};

export const GEOGRAPHY_SCOPES = Object.freeze(Object.keys(SCOPE_TERMS));
export const DEFAULT_GEOGRAPHY_SCOPE = 'mmr-pune';

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const termPattern = (terms) =>
  new RegExp(`\\b(?:${terms.map((term) => escapeRegExp(term).replace(/ /g, '\\s+')).join('|')})\\b`, 'i');
const REMOTE_PATTERN = /\bremote\b/i;
const INDIA_PATTERN = /\bindia\b/i;

export function createGeographyPolicy({ scope = DEFAULT_GEOGRAPHY_SCOPE, includeRemote = false } = {}) {
  const normalizedScope = typeof scope === 'string' ? scope.trim().toLowerCase() : '';
  if (!Object.hasOwn(SCOPE_TERMS, normalizedScope)) {
    throw new Error(
      `Unsupported sourcing geography scope "${scope}". Expected one of: ${GEOGRAPHY_SCOPES.join(', ')}.`,
    );
  }
  if (typeof includeRemote !== 'boolean') {
    throw new Error('Sourcing geography includeRemote must be a boolean.');
  }
  const terms = Object.freeze([...SCOPE_TERMS[normalizedScope]]);
  const localPattern = termPattern(terms);

  // Returns 'local' for an in-scope place, 'remote' for an India remote role
  // (only when includeRemote is on), and null when the location is out of scope.
  const classify = (location) => {
    if (typeof location !== 'string' || !location.trim()) return null;
    if (localPattern.test(location)) return 'local';
    if (includeRemote && REMOTE_PATTERN.test(location) && INDIA_PATTERN.test(location)) return 'remote';
    return null;
  };
  const matches = (location) => classify(location) !== null;
  const filter = (locations) => locations.filter(matches);

  return Object.freeze({ scope: normalizedScope, includeRemote, terms, classify, matches, filter });
}

export const DEFAULT_GEOGRAPHY_POLICY = createGeographyPolicy();

const TRUE_VALUES = new Set(['true', '1', 'yes']);
const FALSE_VALUES = new Set(['false', '0', 'no', '']);

// Reads the owner's pilot geography setting. Invalid values throw so a typo
// fails the worker run loudly instead of silently widening or narrowing intake.
export function geographyPolicyFromEnv(env = process.env) {
  const rawRemote = env.SOURCING_INCLUDE_REMOTE;
  const normalizedRemote = typeof rawRemote === 'string' ? rawRemote.trim().toLowerCase() : '';
  if (rawRemote !== undefined && !TRUE_VALUES.has(normalizedRemote) && !FALSE_VALUES.has(normalizedRemote)) {
    throw new Error(
      `Unsupported SOURCING_INCLUDE_REMOTE "${rawRemote}". Expected true/false.`,
    );
  }
  return createGeographyPolicy({
    scope: env.SOURCING_GEOGRAPHY_SCOPE ?? DEFAULT_GEOGRAPHY_SCOPE,
    includeRemote: TRUE_VALUES.has(normalizedRemote),
  });
}
