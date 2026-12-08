import { Buffer } from 'node:buffer';

export function operationsAuth(env = process.env, request = fetch) {
  const mode = env.KAAMSETU_OPS_MODE || 'local';
  if (mode === 'local') return null;
  if (mode !== 'integrated') throw new Error('Invalid operations mode.');

  const site = new URL(env.KAAMSETU_OPS_SITE_ORIGIN);
  const upstream = new URL(env.KAAMSETU_OPS_SUPABASE_URL);
  const key = env.KAAMSETU_OPS_SUPABASE_PUBLIC_KEY;
  const local = url => url.protocol === 'http:' && url.hostname === '127.0.0.1';
  for (const url of [site,upstream]) {
    if ((!local(url) && url.protocol !== 'https:') || url.href !== url.origin + '/') {
      throw new Error('Set a valid site and Supabase origin.');
    }
  }
  if (!key) throw new Error('Set the Supabase publishable key.');
  if (!key.startsWith('sb_publishable_') &&
      !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) throw new Error('Use the Supabase publishable key.');
  if (!key.startsWith('sb_publishable_')) {
    const payload = JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString());
    if (payload.role !== 'anon') throw new Error('Use the Supabase anon key, without service privileges.');
  }

  return {
    site,
    async verify(authorization) {
      if (typeof authorization !== 'string' || !/^Bearer [\w.-]{1,4096}$/.test(authorization)) return 401;
      try {
        const response = await request(new URL('/rest/v1/rpc/current_user_access',upstream), {
          method:'POST', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(6000),
          headers:{apikey:key, authorization, 'Content-Type':'application/json'}, body:'{}',
        });
        if (response.status === 401 || response.status === 403) return response.status;
        if (!response.ok) return 503;
        const access = await response.json();
        return Array.isArray(access) && access.length === 1 &&
          access[0]?.is_admin === true && access[0]?.status === 'active' ? 200 : 403;
      } catch {
        return 503;
      }
    },
  };
}
