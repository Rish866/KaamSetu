// Regenerates public/og.png (1200x630 link-preview image): node scripts/og/render.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
const icon = `data:image/png;base64,${readFileSync('assets/kaamsetu-icon.png').toString('base64')}`;
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
await p.setContent(readFileSync('scripts/og/og.html', 'utf8').replace('ICON', icon), { waitUntil: 'load' });
await p.screenshot({ path: 'public/og.png', type: 'png' });
await b.close();
