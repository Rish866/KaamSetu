// Employer listing confirmation page against a mocked listing-confirm function (no backend, no network).
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const token = 'c'.repeat(64);
const listing = { status: 'awaiting', expires_at: '2026-12-24T10:00:00Z', contact: 'careers@bright.example', company: 'Bright Logistics',
  cities: ['Mumbai', 'Navi Mumbai', 'Thane', 'Pune'],
  details: { company: 'Bright Logistics', title: 'Warehouse Supervisor', city: 'Navi Mumbai', locality: 'Taloja', salary_min: 22000, salary_max: 28000, salary_period: 'monthly', shift: 'Day shift' } };

test.beforeEach(async ({ page }) => {
  await page.route('**/rest/v1/rpc/schema_version', (route) => route.fulfill({ json: '202612140001' }));
});

test('the employer reviews the prefilled job, gives permission and confirms; only form fields are sent', async ({ page }) => {
  const sent: Record<string, unknown>[] = [];
  await page.route('**/functions/v1/listing-confirm', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    sent.push(body);
    if (body.action === 'view') return route.fulfill({ json: { listing } });
    if (!body.details || (body.details as Record<string, string>).description?.length < 50) return route.fulfill({ status: 400, json: { error: 'Please describe the job in at least 50 characters.' } });
    return route.fulfill({ json: { status: 'confirmed' } });
  });
  await page.goto(`/confirm-listing?t=${token}`);
  await expect(page.getByRole('heading', { name: 'Confirm your job listing' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Job title', exact: true })).toHaveValue('Warehouse Supervisor');
  await expect(page.getByRole('textbox', { name: 'Your work email', exact: true })).toHaveValue('careers@bright.example');
  const confirm = page.getByRole('button', { name: 'Confirm and give permission', exact: true });
  await expect(confirm).toBeDisabled();
  await page.getByRole('textbox', { name: 'Registered business name', exact: true }).fill('Bright Logistics Private Limited');
  await page.getByRole('textbox', { name: 'Your name', exact: true }).fill('Priya Shah');
  await page.getByRole('textbox', { name: 'Your designation', exact: true }).fill('HR Manager');
  await page.getByRole('textbox', { name: 'Hire by (YYYY-MM-DD)', exact: true }).fill('2027-01-15');
  await page.getByRole('button', { name: /I am authorised to hire/ }).click();
  await confirm.click();
  await expect(page.getByText('Please describe the job in at least 50 characters.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Job description', exact: true }).fill('Supervise inbound and outbound shifts and a team of 12 pickers at our Taloja warehouse.');
  await confirm.click();
  await expect(page.getByText('Thank you. Your answers are recorded.')).toBeVisible();
  await expect(page.getByText('Next: verify your work email')).toBeVisible();
  await expect(page.getByText(/This link shows that you received our email, not who you are/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in or create an employer account', exact: true })).toBeVisible();
  const last = sent.at(-1)!;
  expect(last).toMatchObject({ action: 'submit', token, decision: 'confirm', permission: true, name: 'Priya Shah', designation: 'HR Manager', work_email: 'careers@bright.example' });
  expect((last.details as Record<string, unknown>).city).toBe('Navi Mumbai');
  expect(Object.keys(last).sort()).toEqual(['action', 'designation', 'details', 'name', 'permission', 'token', 'work_email', 'decision'].sort());
});

test('declining can ask KaamSetu not to contact again; a bad or missing link shows a clear message', async ({ page }) => {
  let declined: Record<string, unknown> | null = null;
  await page.route('**/functions/v1/listing-confirm', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (body.action === 'view') return body.token === token ? route.fulfill({ json: { listing } }) : route.fulfill({ status: 404, json: { error: 'This link is not valid. It may have been replaced by a newer link.' } });
    declined = body; return route.fulfill({ json: { status: 'declined' } });
  });
  await page.goto(`/confirm-listing?t=${token}`);
  await page.getByRole('button', { name: 'We are not hiring for this', exact: true }).click();
  await page.getByRole('button', { name: 'Please do not contact us again', exact: true }).click();
  await page.getByRole('button', { name: 'Decline', exact: true }).click();
  await expect(page.getByText('Thank you for letting us know. Nothing will be published.')).toBeVisible();
  expect(declined).toMatchObject({ decision: 'decline', stop: true });
  await page.goto(`/confirm-listing?t=${'d'.repeat(64)}`);
  await expect(page.getByText(/replaced by a newer link/)).toBeVisible();
  await page.goto('/confirm-listing');
  await expect(page.getByText(/Please use the full link from our email/)).toBeVisible();
});

test('the confirmation page meets WCAG 2 A/AA and is excluded from search engines', async ({ page, request }) => {
  await page.route('**/functions/v1/listing-confirm', (route) => route.fulfill({ json: { listing } }));
  await page.goto(`/confirm-listing?t=${token}`);
  await expect(page.getByRole('textbox', { name: 'Job title', exact: true })).toBeVisible();
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(r.violations.map((v) => v.id)).toEqual([]);
  expect(await (await request.get('/robots.txt')).text()).toContain('Disallow: /confirm-listing');
});
