import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

// Static HTML shell for the web build. Security and SEO metadata live here.
// connect-src is limited to the Supabase project this build is configured for (read at build time).
const supabaseOrigin = (() => {
  try { return new URL(process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').origin; } catch { return 'https://*.supabase.co'; }
})();
const turnstile = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY ? ' https://challenges.cloudflare.com' : '';
const wsOrigin = supabaseOrigin.replace(/^http/, 'ws');
const csp = [
  "default-src 'self'",
  // No 'unsafe-inline': scripts/csp-hash.mjs adds the sha256 of each inline script (Expo's hydration flag) after export.
  `script-src 'self'${turnstile}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabaseOrigin}`,
  "font-src 'self' data:",
  // blob: is required: picked files are read with fetch(blob:...) before upload (caught by the local-stack UI test).
  `connect-src 'self' blob: ${supabaseOrigin} ${wsOrigin}`,
  // Turnstile renders in an iframe from challenges.cloudflare.com (only when a site key is configured).
  ...(turnstile ? [`frame-src${turnstile}`] : []),
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const SITE = 'https://www.getkaamsetu.in';
const TITLE = 'KaamSetu: verified jobs with visible salaries';
const DESCRIPTION = 'KaamSetu connects candidates with verified employers in Mumbai, Navi Mumbai, Thane and Pune. Every job shows its salary and every match score explains itself.';

// SDK 58: custom HTML must render headNodes/bodyNodes (https://docs.expo.dev/router/web/static-rendering/).
export default function Root({ children }: PropsWithChildren) {
  const { headNodes, bodyNodes, htmlAttributes, bodyAttributes } = useServerDocumentContext();
  return <html lang="en" {...htmlAttributes}>
    <head>
      <meta charSet="utf-8" />
      <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
      <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
      <meta httpEquiv="Content-Security-Policy" content={csp} />
      <meta name="referrer" content="strict-origin-when-cross-origin" />
      <title>{TITLE}</title>
      <meta name="description" content={DESCRIPTION} />
      <meta name="theme-color" content="#151D2A" />
      <link rel="canonical" href={`${SITE}/`} />
      <meta property="og:site_name" content="KaamSetu" />
      <meta property="og:type" content="website" />
      <meta property="og:url" content={`${SITE}/`} />
      <meta property="og:title" content={TITLE} />
      <meta property="og:description" content={DESCRIPTION} />
      <meta property="og:image" content={`${SITE}/og.png`} />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta property="og:image:alt" content="KaamSetu logo with the tagline Verified jobs with visible salaries" />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={TITLE} />
      <meta name="twitter:description" content={DESCRIPTION} />
      <meta name="twitter:image" content={`${SITE}/og.png`} />
      <ScrollViewStyleReset />
      {headNodes}
    </head>
    <body {...bodyAttributes}>{children}{bodyNodes}</body>
  </html>;
}
