// Pure Zoho connection logic (no Supabase), shared by the zoho-connect Edge Function and its unit test.
export type ConnectInput = { client_id?: unknown; client_secret?: unknown; code?: unknown; from?: unknown; dc?: unknown };
export type Connected = { clientId: string; clientSecret: string; refreshToken: string; accountId: string; from: string; dc: string };
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export async function connectZoho(input: ConnectInput, fetcher: Fetch): Promise<Connected | { error: string }> {
  const clientId = str(input.client_id); const clientSecret = str(input.client_secret); const code = str(input.code);
  const from = str(input.from).toLowerCase(); const dc = str(input.dc) || 'in';
  if (!['in', 'com', 'eu'].includes(dc)) return { error: 'Choose the Zoho region.' };
  if (!/^1000\.[A-Za-z0-9]{10,100}$/.test(clientId)) return { error: 'The Client ID should start with 1000. (copy it from the Client Secret tab).' };
  if (clientSecret.length < 10 || clientSecret.length > 200 || /\s/.test(clientSecret)) return { error: 'Paste the Client Secret exactly as shown.' };
  if (!/^1000\.[A-Za-z0-9.]{10,300}$/.test(code)) return { error: 'The code should start with 1000. (copy it from Generate Code).' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from) || from.length > 200) return { error: 'Enter the email address to send from.' };

  const tok = await fetcher(`https://accounts.zoho.${dc}/oauth/v2/token`, { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: clientId, client_secret: clientSecret }) });
  const tj = await tok.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; error?: string };
  if (tj.error === 'invalid_code') return { error: 'The code expired or was already used. Generate a new code (10 minutes) and paste it straight away.' };
  if (tj.error === 'invalid_client') return { error: 'Zoho did not recognise this Client ID and Secret. Check them, or choose the other Zoho region.' };
  if (!tok.ok || !tj.access_token) return { error: `Zoho refused the code (${tj.error ?? tok.status}).` };
  if (!tj.refresh_token) return { error: 'Zoho returned no refresh token. Generate a new code and try again.' };

  const acc = await fetcher(`https://mail.zoho.${dc}/api/accounts`, { headers: { Authorization: `Zoho-oauthtoken ${tj.access_token}`, Accept: 'application/json' } });
  const aj = await acc.json().catch(() => ({})) as { data?: { accountId?: string | number; primaryEmailAddress?: string; emailAddress?: { mailId?: string }[];
    sendMailDetails?: { fromAddress?: string; status?: boolean }[] }[] };
  if (acc.status === 401 || acc.status === 403) return { error: 'Add ZohoMail.accounts.READ to the scope, generate a new code and try again.' };
  if (!acc.ok) return { error: `Could not read your Zoho Mail accounts (${acc.status}).` };
  const owns = (a: NonNullable<typeof aj.data>[number]) => [a.primaryEmailAddress, ...(a.emailAddress ?? []).map((e) => e.mailId),
    ...(a.sendMailDetails ?? []).filter((d) => d.status !== false).map((d) => d.fromAddress)].some((x) => String(x ?? '').toLowerCase() === from);
  const account = (aj.data ?? []).find(owns);
  if (!account?.accountId) return { error: `This Zoho login has no mailbox or verified alias for ${from}. Use the address you sign in to Zoho Mail with.` };
  return { clientId, clientSecret, refreshToken: tj.refresh_token, accountId: String(account.accountId), from, dc };
}
