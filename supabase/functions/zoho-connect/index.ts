// Admin → Business Operations → Email & CRM → "Connect Zoho Mail".
// Exchanges the one-time Self Client code for a refresh token on the server, finds the Zoho Mail account of the chosen
// address, and saves both with ops_mail_connect AS THE SIGNED-IN USER (the database refuses anyone who is not a platform
// admin). The refresh token and client secret are never returned to the browser and never logged.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { connectZoho, type ConnectInput } from '../_shared/zoho-connect-core.ts';

const allowed = new Set(['https://www.getkaamsetu.in', 'https://getkaamsetu.in', 'http://localhost:8081', 'http://127.0.0.1:8081']);
const cors = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin && allowed.has(origin) ? origin : 'https://www.getkaamsetu.in',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin',
});

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get('Origin')), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return reply({ error: 'Sign in as an administrator.' }, 401);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, req.headers.get('apikey') ?? Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false }, global: { headers: { Authorization: auth } } });

  // Refuse non-admins before contacting Zoho.
  const probe = await db.rpc('ops_mail_state');
  if (probe.error) return reply({ error: 'Only a KaamSetu administrator can connect the mailbox.' }, 403);

  let input: ConnectInput;
  try { input = await req.json(); } catch { return reply({ error: 'Invalid request.' }, 400); }
  const result = await connectZoho(input, fetch);
  if ('error' in result) return reply({ error: result.error }, 400);
  const saved = await db.rpc('ops_mail_connect', { p_client_id: result.clientId, p_client_secret: result.clientSecret,
    p_refresh_token: result.refreshToken, p_account_id: result.accountId, p_from: result.from, p_dc: result.dc });
  if (saved.error) return reply({ error: 'Zoho accepted the code, but saving the connection failed. Try again with a new code.' }, 500);
  return reply({ ok: true, from: result.from });
});
