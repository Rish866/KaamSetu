#!/usr/bin/env node
// Post-export step for the web build (runs after `expo export --platform web`).
// 1. Finds every inline <script> in dist/**/*.html, computes its sha256 and adds the hashes to script-src in that page's
//    <meta http-equiv="Content-Security-Policy">, so script-src needs no 'unsafe-inline'.
// 2. Applies the union of hashes to dist/_headers (for hosts that honour it).
// 3. Writes dist/version.json with the build SHA (EXPO_PUBLIC_BUILD_SHA, "local" otherwise).
// Fails the build if a page with inline scripts has no CSP meta tag, or if 'unsafe-inline' is left in script-src.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = process.argv[2] ?? 'dist';
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const INLINE = /<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi;
const META = /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")([^"]*)(")/i;

/** Returns the CSP with the given hashes on script-src; throws if script-src still allows 'unsafe-inline'. */
export function withHashes(policy, hashes) {
  const parts = decode(policy).split(';').map((p) => p.trim()).filter(Boolean);
  const i = parts.findIndex((p) => p.split(/\s+/)[0] === 'script-src');
  if (i < 0) throw new Error('CSP has no script-src directive');
  const tokens = parts[i].split(/\s+/).filter((t) => !t.startsWith("'sha256-"));
  if (tokens.includes("'unsafe-inline'")) throw new Error("script-src must not contain 'unsafe-inline'");
  parts[i] = [...tokens, ...[...new Set(hashes)].sort().map((h) => `'sha256-${h}'`)].join(' ');
  return parts.join('; ');
}

export function hashInline(html) {
  return [...html.matchAll(INLINE)].map((m) => m[1]).filter((body) => body.length > 0)
    .map((body) => createHash('sha256').update(body, 'utf8').digest('base64'));
}

function main() {
  if (!existsSync(dist)) throw new Error(`${dist} not found: run expo export first`);
  const all = new Set(); let pages = 0;
  for (const file of walk(dist).filter((f) => f.endsWith('.html'))) {
    const html = readFileSync(file, 'utf8'); const hashes = hashInline(html);
    const m = html.match(META);
    if (!m) { if (hashes.length) throw new Error(`${file} has inline scripts but no CSP meta tag`); continue; }
    hashes.forEach((h) => all.add(h));
    const policy = withHashes(m[2], hashes).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    writeFileSync(file, html.replace(META, `$1${policy}$3`)); pages += 1;
  }
  const headers = join(dist, '_headers');
  if (existsSync(headers)) {
    writeFileSync(headers, readFileSync(headers, 'utf8').replace(/(Content-Security-Policy:\s*)(.*)/, (_, k, v) => k + withHashes(v, [...all])));
  }
  const sha = process.env.EXPO_PUBLIC_BUILD_SHA || 'local';
  writeFileSync(join(dist, 'version.json'), `${JSON.stringify({ sha, built_at: new Date().toISOString() })}\n`);
  console.log(JSON.stringify({ csp_pages: pages, script_hashes: [...all], version: sha }));
}

if (import.meta.url === `file://${process.argv[1]}`) main();
