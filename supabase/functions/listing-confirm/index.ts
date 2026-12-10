// Public employer page /confirm-listing → this function → ops_listing_view / ops_listing_submit (service role).
// The 64-character link token is the credential; the database stores only its SHA-256 hash. Nothing is logged.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleListing } from '../_shared/listing-confirm-core.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const allowed = new Set(['https://www.getkaamsetu.in', 'https://getkaamsetu.in', 'http://localhost:8081', 'http://127.0.0.1:8081', 'http://localhost:4173']);

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  const headers = {
    'Access-Control-Allow-Origin': origin && allowed.has(origin) ? origin : 'https://www.getkaamsetu.in',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin',
    'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
  };
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'Method not allowed.' }), { status: 405, headers });
  let input: unknown;
  try { input = await req.json(); } catch { input = null; }
  const r = await handleListing(input, async (fn, args) => {
    const { data, error } = await db.rpc(fn, args);
    return { data, error: error ? { message: error.message, code: error.code } : null };
  });
  return new Response(JSON.stringify(r.body), { status: r.status, headers });
});
