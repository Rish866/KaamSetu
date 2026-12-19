// Pure validation for the public Supabase config, kept separate so it is unit-testable.
// A production build with missing/placeholder config must fail loudly instead of silently
// talking to a dummy project (every request then fails as a confusing network/auth error).
export type SupabaseConfigCheck = { ok: true } | { ok: false; error: string };

const PLACEHOLDER_HOSTS = ['example.supabase.co', 'ci-placeholder.supabase.co'];

export function checkSupabaseConfig(url: string | undefined, key: string | undefined): SupabaseConfigCheck {
  if (!url || !key) return { ok: false, error: 'EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY are not set.' };
  let parsed: URL;
  try { parsed = new URL(url); } catch { return { ok: false, error: 'EXPO_PUBLIC_SUPABASE_URL is not a valid URL.' }; }
  if (parsed.protocol !== 'https:' && parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost')
    return { ok: false, error: 'EXPO_PUBLIC_SUPABASE_URL must be https (http is only allowed for a local stack).' };
  if (PLACEHOLDER_HOSTS.includes(parsed.hostname) || key === 'missing-publishable-key' || key === 'ci-placeholder')
    return { ok: false, error: 'Supabase config is a placeholder, not a real project.' };
  return { ok: true };
}
