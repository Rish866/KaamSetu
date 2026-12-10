// Tracked job links (migration 202612150001): /candidate/job?id=<job>&ref=<8-character code>.
// The code is kept in this browser only (no cookie, no server call) until the candidate applies to that job; then the
// app reports it once with record_campaign_application. Nothing about visits or clicks is sent anywhere.

const KEY = 'kaamsetu.ref';
type Ref = { code: string; job: string; seen: string };
const storage = () => (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);

/** Called once when the app module loads, before any sign-in redirect changes the address. */
export function parseRef(href: string): { code: string; job: string } | null {
  try {
    const u = new URL(href);
    const code = u.searchParams.get('ref'); const job = u.searchParams.get('id');
    if (!code || !/^[a-z0-9]{8}$/.test(code) || !job || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(job)) return null;
    return /\/candidate\/job(\.html)?$/.test(u.pathname) ? { code, job: job.toLowerCase() } : null;
  } catch { return null; }
}

export function captureRef(href = typeof window !== 'undefined' && window.location ? window.location.href : '') {
  const r = parseRef(href);
  if (r) storage()?.setItem(KEY, JSON.stringify({ ...r, seen: new Date().toISOString() } satisfies Ref));
}

export function pendingRef(): Ref | null {
  try {
    const r = JSON.parse(storage()?.getItem(KEY) ?? 'null') as Ref | null;
    if (!r || Date.now() - Date.parse(r.seen) > 30 * 86400e3) return null;
    return r;
  } catch { return null; }
}

export function clearRef() { storage()?.removeItem(KEY); }

/** After a successful application to `job`: report the campaign code once, then forget it. */
export async function reportApplication(job: string) {
  const r = pendingRef();
  if (!r || r.job !== job) return;
  const { supabase } = await import('./supabase');
  await supabase.rpc('record_campaign_application', { p_code: r.code, p_job: job, p_seen_at: r.seen });
  clearRef();
}
