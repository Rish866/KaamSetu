const site = 'https://www.getkaamsetu.in';
const upstream = 'https://ops-origin.getkaamsetu.in';
const prefix = '/ops-service/';

function unavailable() {
  return new Response('Business Operations is temporarily unavailable.', {
    status: 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function proxyOperations(request, env, fetchOrigin = fetch) {
  const url = new URL(request.url);
  if (url.origin !== site || !url.pathname.startsWith(prefix)) {
    return new Response('Not found.', { status: 404 });
  }
  const origin = request.headers.get('Origin');
  if (origin && origin !== site) {
    return new Response('Forbidden.', { status: 403 });
  }
  if (request.method !== 'GET' && request.method !== 'POST') {
    return new Response('Method not allowed.', { status: 405, headers: { Allow: 'GET, POST' } });
  }
  if (!env.OPS_ACCESS_CLIENT_ID || !env.OPS_ACCESS_CLIENT_SECRET) return unavailable();

  const target = new URL(upstream);
  target.pathname = url.pathname.slice(prefix.length - 1);
  target.search = url.search;
  const headers = new Headers({
    'CF-Access-Client-Id': env.OPS_ACCESS_CLIENT_ID,
    'CF-Access-Client-Secret': env.OPS_ACCESS_CLIENT_SECRET,
  });
  for (const name of ['Authorization', 'Origin', 'Content-Type']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  try {
    const response = await fetchOrigin(target, {
      method: request.method,
      headers,
      body: request.body,
      duplex: 'half',
      redirect: 'error',
      cache: 'no-store',
    });
    const responseHeaders = new Headers(response.headers);
    responseHeaders.set('Cache-Control', 'no-store');
    responseHeaders.delete('Set-Cookie');
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  } catch {
    return unavailable();
  }
}

export default { fetch: (request, env) => proxyOperations(request, env) };
