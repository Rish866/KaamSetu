import React, { useEffect, useRef } from 'react';
import { TURNSTILE_SITE_KEY } from '../lib/captcha';
import type { TurnstileProps } from './Turnstile';

type Api = { render: (el: HTMLElement, o: Record<string, unknown>) => string; reset: (id: string) => void; remove: (id: string) => void };
declare global { interface Window { turnstile?: Api } }

let loading: Promise<Api> | null = null;
function loadApi(): Promise<Api> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<Api>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile_unavailable')));
    s.onerror = () => { loading = null; reject(new Error('turnstile_unavailable')); };
    document.head.appendChild(s);
  });
  return loading;
}

/** Cloudflare Turnstile widget. Renders nothing when no site key is configured. Tokens are single use: change
 *  `resetSignal` after every Auth request to get a fresh one. */
export function Turnstile({ action, onToken, resetSignal = 0 }: TurnstileProps) {
  const box = useRef<HTMLDivElement | null>(null); const id = useRef<string | null>(null);
  const cb = useRef(onToken); useEffect(() => { cb.current = onToken; });
  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return;
    let alive = true;
    loadApi().then((api) => {
      if (!alive || !box.current || id.current) return;
      id.current = api.render(box.current, {
        sitekey: TURNSTILE_SITE_KEY, action, theme: 'light', 'response-field': false,
        callback: (t: string) => cb.current(t), 'expired-callback': () => cb.current(null), 'error-callback': () => cb.current(null),
      });
    }).catch(() => cb.current(null));
    return () => { alive = false; if (id.current && window.turnstile) window.turnstile.remove(id.current); id.current = null; };
  }, [action]);
  useEffect(() => { if (resetSignal && id.current && window.turnstile) { cb.current(null); window.turnstile.reset(id.current); } }, [resetSignal]);
  if (!TURNSTILE_SITE_KEY) return null;
  return <div ref={box} aria-label="Security check" style={{ minHeight: 65, display: 'flex', justifyContent: 'center' }} />;
}
