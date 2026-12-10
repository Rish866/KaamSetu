// Employer listing confirmation (no Supabase import), shared by the listing-confirm Edge Function and its unit test.
// The link token is the only credential. All rules live in the database (ops_listing_view / ops_listing_submit).
export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string; code?: string } | null }>;
export type Reply = { status: number; body: Record<string, unknown> };

const TOKEN = /^[0-9a-f]{64}$/;
const USER_FACING = new Set(['22023', '55000', 'P0002']);
const SUBMIT_KEYS = ['decision', 'permission', 'name', 'designation', 'work_email', 'details', 'reason', 'stop'] as const;

export async function handleListing(input: unknown, rpc: Rpc): Promise<Reply> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { status: 400, body: { error: 'Invalid request.' } };
  const body = input as Record<string, unknown>;
  const token = typeof body.token === 'string' ? body.token.trim().toLowerCase() : '';
  if (!TOKEN.test(token)) return { status: 404, body: { error: 'This link is not valid. Please use the full link from our email.' } };

  if (body.action === 'view') {
    const { data, error } = await rpc('ops_listing_view', { p_token: token });
    if (error) return { status: 500, body: { error: 'Something went wrong. Please try again in a few minutes.' } };
    if (!data) return { status: 404, body: { error: 'This link is not valid. It may have been replaced by a newer link.' } };
    return { status: 200, body: { listing: data } };
  }
  if (body.action === 'submit') {
    const p: Record<string, unknown> = {};
    for (const k of SUBMIT_KEYS) if (body[k] !== undefined) p[k] = typeof body[k] === 'boolean' ? String(body[k]) : body[k];
    if (JSON.stringify(p).length > 7000) return { status: 413, body: { error: 'The form is too long. Please shorten the description.' } };
    const { data, error } = await rpc('ops_listing_submit', { p_token: token, p });
    if (error) {
      return USER_FACING.has(error.code ?? '') && error.message
        ? { status: 400, body: { error: error.message } }
        : { status: 500, body: { error: 'Something went wrong. Please try again in a few minutes.' } };
    }
    return { status: 200, body: { status: data } };
  }
  return { status: 400, body: { error: 'Invalid request.' } };
}
