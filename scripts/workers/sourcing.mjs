import { DEFAULT_GEOGRAPHY_POLICY, geographyPolicyFromEnv } from './geography.mjs';
import { classifyIndustry } from './industry.mjs';

const pageSize = 100;
const clean = (value, max) => typeof value === 'string' ? value.replace(/\s+/g,' ').trim().slice(0,max) : '';
const postingDate = (value) => {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const millis = new Date(value).getTime();
  return Number.isFinite(millis) && millis > 0 ? new Date(millis).toISOString().slice(0,10) : null;
};

async function read(url, fetcher, deadline) {
  const response = await fetcher(url,{redirect:'error',signal:AbortSignal.any([deadline,AbortSignal.timeout(9000)]),headers:{Accept:'application/json'}});
  if (!response.ok || !response.body) throw new Error('Career feed did not respond.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, text = '';
  while (true) {
    const {done,value} = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > 3_000_000) {
      await reader.cancel();
      throw new Error('Career feed exceeded the response limit.');
    }
    text += decoder.decode(value,{stream:true});
  }
  return JSON.parse(text + decoder.decode());
}

export async function scanEmployerFeed(source, fetcher = fetch, policy = DEFAULT_GEOGRAPHY_POLICY) {
  const {provider,slug} = source;
  if (!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(slug) || !['lever','greenhouse'].includes(provider)) throw new Error('Unsupported career feed.');
  const deadline = AbortSignal.timeout(45000);
  const jobs = [];
  if (provider === 'greenhouse') {
    const result = await read(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`,fetcher,deadline);
    if (!Array.isArray(result.jobs) || result.meta?.total !== result.jobs.length) throw new Error('Greenhouse snapshot is incomplete.');
    jobs.push(...result.jobs);
  } else {
    for (let page = 0; page < 20; page++) {
      const batch = await read(`https://api.lever.co/v0/postings/${slug}?mode=json&skip=${page * pageSize}&limit=${pageSize}`,fetcher,deadline);
      if (!Array.isArray(batch) || batch.length > pageSize) throw new Error('Lever snapshot is incomplete.');
      jobs.push(...batch);
      if (batch.length < pageSize) break;
      if (page === 19) throw new Error('Lever snapshot exceeded the page limit.');
    }
  }

  const ids = new Set();
  const openings = [];
  for (const job of jobs) {
    const external_id = String(job?.id ?? '');
    if (!/^[a-zA-Z0-9_-]{1,110}$/.test(external_id) || ids.has(external_id)) throw new Error('Career feed records are incomplete or duplicated.');
    ids.add(external_id);
    const listedLocations = provider === 'greenhouse' ? [job.location?.name]
      : [job.categories?.location,...(Array.isArray(job.categories?.allLocations) ? job.categories.allLocations : [])];
    const locations = [...new Set(listedLocations.map(location => clean(location,200)).filter(Boolean))];
    const matchedLocations = policy.filter(locations);
    if (!matchedLocations.length) continue;
    const location = matchedLocations.join(' / ').slice(0,200);
    const title = clean(provider === 'greenhouse' ? job.title : job.text,200);
    if (!title) throw new Error('Career feed is missing an opening title.');
    const department = provider === 'greenhouse'
      ? (Array.isArray(job.departments) ? job.departments.map(entry => clean(entry?.name,200)).filter(Boolean).join(' / ') : '')
      : [job.categories?.department,job.categories?.team].map(value => clean(value,200)).filter(Boolean).join(' / ');
    openings.push({ external_id,title,location,industry:classifyIndustry({title,department}).industry,
      source:provider === 'greenhouse' ? `https://job-boards.greenhouse.io/${slug}/jobs/${external_id}` : `https://jobs.lever.co/${slug}/${external_id}`,
      posted_on:postingDate(provider === 'greenhouse' ? job.first_published : job.createdAt),
    });
  }
  return openings;
}

export async function runEmployerSourcing(db, bump, scan, env = process.env) {
  // Resolve (and validate) the pilot geography before claiming any feed, so a
  // misconfigured scope fails the run without touching feed state.
  const policy = geographyPolicyFromEnv(env);
  const scanFeed = scan ?? ((source) => scanEmployerFeed(source, fetch, policy));
  const claim = await db.rpc('ops_sourcing_claim');
  if (claim.error?.code === 'PGRST202') return;
  if (claim.error) throw claim.error;
  // Heartbeat: 0 means no feed was due this run (each feed is scanned once a day, retries after 2 hours).
  bump('sourcing_feeds_due',(claim.data ?? []).length);
  for (const source of claim.data ?? []) {
    const args = {p_feed:source.id,p_lease:source.lease,p_openings:[]};
    try {
      args.p_openings = await scanFeed(source, policy);
      const saved = await db.rpc('ops_sourcing_finish',args);
      if (saved.error) throw saved.error;
      if (saved.data) {
        bump('sourcing_feeds_scanned');
        bump('sourcing_openings_seen',args.p_openings.length);
        bump('sourcing_openings_dated_30d',args.p_openings.filter(o => o.posted_on && Date.now() - Date.parse(o.posted_on) <= 30 * 86400e3).length);
        for (const opening of args.p_openings) {
          if (opening.industry) bump(`sourcing_industry_${opening.industry.replaceAll('-','_')}`);
        }
      }
    } catch {
      const retry = await db.rpc('ops_sourcing_finish',{...args,p_openings:[],p_error:true});
      if (retry.error) throw retry.error;
      bump('sourcing_feed_retries');
    }
  }
}
