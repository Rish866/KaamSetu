// Native: no widget (Turnstile here is web-only). See Turnstile.web.tsx.
export type TurnstileProps = { action: 'signup' | 'login' | 'reset' | 'reauth'; onToken: (token: string | null) => void; resetSignal?: number };
export function Turnstile(_props: TurnstileProps) { return null; }
