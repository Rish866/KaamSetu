import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const publicPages = ['/', '/login', '/privacy', '/terms', '/support', '/download'];

// These checks are about this build, not about the database it happens to point at: report a current schema so the
// maintenance redirect (covered in maintenance.spec.ts) does not race them. Tests that register their own routes win.
test.beforeEach(async ({ page }) => {
  await page.route('**/rest/v1/rpc/schema_version', (route) => route.fulfill({ json: '202612090001' }));
});

test('every same-origin file the pages request exists, and no asset path contains node_modules', async ({ page }) => {
  const failures: string[] = []; const requested: string[] = [];
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (u.origin !== new URL(page.url() || 'http://localhost:4173').origin && !u.host.startsWith('localhost')) return;
    requested.push(u.pathname);
    if (r.status() >= 400) failures.push(`${r.status()} ${u.pathname}`);
  });
  for (const p of ['/', '/login?role=candidate']) { await page.goto(p); await page.waitForLoadState('networkidle'); }
  expect(failures).toEqual([]);
  expect(requested.filter((p) => p.includes('node_modules')), 'static hosts drop node_modules folders').toEqual([]);
  expect(requested.some((p) => /\/assets\/vendor\/.+Ionicons\.[0-9a-f]+\.ttf$/.test(p)), 'icon font requested from /assets/vendor').toBe(true);
});

test.describe('production build is honest and safe', () => {
  test('landing page contains no fabricated statistics or prototype labels', async ({ page }) => {
    await page.goto('/');
    const text = (await page.locator('body').innerText()).toLowerCase();
    for (const banned of ['12 new matches', '92% match', 'private prototype', 'harbourcloud', 'kiteroute', 'bluemango', 'ai matching'])
      expect(text, `landing page mentions "${banned}"`).not.toContain(banned);
    await expect(page.getByText('How a match score works')).toBeVisible();
    await expect(page.getByText('Aarvya Global Ventures LLP')).toBeVisible();
  });

  for (const path of ['/candidate', '/candidate/profile', '/candidate/applications', '/candidate/job?id=00000000-0000-0000-0000-000000000000', '/employer', '/employer/jobs', '/employer/job?id=00000000-0000-0000-0000-000000000000', '/employer/discover', '/post-job', '/admin']) {
    test(`anonymous visitors are redirected away from ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
      const text = await page.locator('body').innerText();
      expect(text).not.toMatch(/Trust & safety console|Applicants|Hiring pipeline/);
    });
  }

  test('sign-up rejects a weak password before contacting the server, and admin sign-up is impossible', async ({ page }) => {
    await page.goto('/login?role=candidate');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.getByRole('textbox', { name: 'Full name' }).fill('Weak Password Tester');
    await page.getByRole('textbox', { name: 'Email address' }).fill('weak@example.test');
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill('password1');
    await page.getByRole('textbox', { name: 'Confirm password' }).fill('password1');
    await page.getByRole('checkbox').click();
    await page.getByRole('button', { name: 'Create my account' }).click();
    await expect(page.getByRole('alert')).toContainText('at least 10 characters');
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill('Password1234');
    await page.getByRole('textbox', { name: 'Confirm password' }).fill('Password1234');
    await page.getByRole('button', { name: 'Create my account' }).click();
    await expect(page.getByRole('alert')).toContainText('too common');
    await page.goto('/login?role=admin');
    await expect(page.getByText(/only by the platform owner|granted only by the platform owner/i).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create account' })).toBeDisabled();
  });

  test('legal pages are clearly marked as drafts pending legal review', async ({ page }) => {
    for (const p of ['/privacy', '/terms']) { await page.goto(p); await expect(page.getByText(/draft prepared for legal review/i)).toBeVisible(); }
  });
});

test('public pages render even when the backend never responds (slow or hung network)', async ({ page }) => {
  await page.route(/supabase\.co/, () => { /* never fulfil: simulates a hung connection */ });
  for (const p of ['/', '/login', '/privacy']) {
    await page.goto(p);
    await expect(page.locator('body')).not.toHaveText(/^\s*$/, { timeout: 5000 });
  }
  await page.goto('/'); await expect(page.getByText('How a match score works')).toBeVisible({ timeout: 5000 });
  await page.goto('/login?role=candidate'); await expect(page.getByRole('button', { name: 'Sign in securely' })).toBeVisible({ timeout: 5000 });
});

test('pages load without console errors or CSP violations', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|supabase|fetch/i.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  for (const p of ['/', '/login', '/privacy']) { await page.goto(p); await page.waitForLoadState('networkidle'); }
  expect(problems).toEqual([]);
  await page.goto('/'); await expect(page).toHaveTitle(/KaamSetu/);
});

test('script-src has no unsafe-inline and the browser reports no CSP violations on any public page', async ({ page }) => {
  const { readFileSync, readdirSync } = await import('node:fs');
  for (const f of readdirSync('dist').filter((x) => x.endsWith('.html'))) {
    const csp = readFileSync(`dist/${f}`, 'utf8').match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1] ?? '';
    const scriptSrc = csp.split(';').find((d) => d.trim().startsWith('script-src')) ?? '';
    expect(scriptSrc, f).not.toContain('unsafe-inline');
    expect(scriptSrc, f).toMatch(/'sha256-[A-Za-z0-9+/=]+'/);
  }
  const violations: string[] = [];
  page.on('console', (m) => { if (/Content Security Policy|Refused to (execute|load|apply|connect)/i.test(m.text())) violations.push(m.text()); });
  await page.addInitScript(() => { document.addEventListener('securitypolicyviolation', (e) => console.error(`Content Security Policy violation: ${e.violatedDirective} ${e.blockedURI}`)); });
  for (const p of ['/', '/login', '/privacy', '/terms', '/support', '/download']) {
    await page.goto(p); await page.waitForLoadState('networkidle');
    // The inline hydration script ran, i.e. its hash was accepted.
    expect(await page.evaluate(() => (globalThis as { __EXPO_ROUTER_HYDRATE__?: boolean }).__EXPO_ROUTER_HYDRATE__), p).toBe(true);
  }
  expect(violations).toEqual([]);
});

test('link-preview metadata, robots, sitemap and version.json are published', async ({ page, request }) => {
  await page.goto('/');
  const meta = async (sel: string) => page.locator(sel).first().getAttribute('content');
  expect(await meta('meta[property="og:image"]')).toBe('https://www.getkaamsetu.in/og.png');
  expect(await meta('meta[name="twitter:card"]')).toBe('summary_large_image');
  expect(await meta('meta[property="og:description"]')).toMatch(/Mumbai, Navi Mumbai, Thane and Pune/);
  expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toBe('https://www.getkaamsetu.in/');
  expect(await page.locator('meta[name="kaamsetu-build"]').count()).toBe(0);
  const og = await request.get('/og.png'); expect(og.status()).toBe(200); expect(og.headers()['content-type']).toContain('image/png');
  expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap: https://www.getkaamsetu.in/sitemap.xml');
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toContain('<loc>https://www.getkaamsetu.in/download</loc>'); expect(sitemap).not.toMatch(/admin|candidate|employer/);
  expect(Object.keys(await (await request.get('/version.json')).json())).toContain('sha');
});

test('every route is a real static file, so deep links work on any static host (no [param] routes)', async () => {
  const { readdirSync, statSync } = await import('node:fs');
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(`${d}/${f}`).isDirectory() ? walk(`${d}/${f}`) : [`${d}/${f}`]));
  expect(walk('dist').filter((f) => f.endsWith('.html') && /\[/.test(f))).toEqual([]);
});

test.describe('accessibility (axe, WCAG 2 A/AA)', () => {
  for (const path of publicPages) {
    test(`no serious violations on ${path}`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).disableRules(['color-contrast']).analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
    });
  }
});

test.describe('responsive layout', () => {
  for (const [name, width, height] of [['phone', 375, 740], ['tablet', 768, 1024], ['desktop', 1280, 800]] as const) {
    for (const path of publicPages) {
      test(`${path} fits a ${name} viewport without horizontal scrolling`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto(path); await page.waitForLoadState('networkidle');
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(1);
      });
    }
  }
});
