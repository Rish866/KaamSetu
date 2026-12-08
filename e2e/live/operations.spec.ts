// Admin → Business Operations through the real UI on a LOCAL Supabase stack (needs LIVE_DB_URL; never production).
import { expect, test } from '@playwright/test';
import pg from 'pg';
import { btn, card, configured, env, expectPortal, password, qaEmail, register, run, signIn } from './helpers';

test.skip(!configured || !env.dbUrl, 'local stack only (needs LIVE_DB_URL)');
test.describe.configure({ mode: 'serial' });
const db = new pg.Pool({ connectionString: env.dbUrl, max: 1, allowExitOnIdle: true });
const company = `QA Ops Co ${run}`;
const leadEmail = `careers-${run}@ops-example.test`;

test('admin adds a lead, the worker prepares an introduction draft, and the admin approves it', async ({ page }) => {
  await signIn(page, 'admin', { email: env.adminEmail }, env.adminPassword); await expectPortal(page, 'admin');
  await page.getByRole('link', { name: /Business Operations/ }).first().click();
  await expect(page).toHaveURL(/\/admin\/operations/);
  await expect(page.getByText('Waiting for your review').first()).toBeVisible({ timeout: 20_000 });
  await btn(page, 'Leads').click();
  await page.getByRole('textbox', { name: 'Company', exact: true }).fill(company);
  await page.getByRole('textbox', { name: 'Business email', exact: true }).fill(leadEmail);
  await page.getByRole('textbox', { name: 'Role they are hiring', exact: true }).fill('Warehouse Associate');
  await page.getByRole('textbox', { name: 'Location', exact: true }).fill('Taloja, Navi Mumbai');
  await page.getByRole('textbox', { name: 'Source page (https://)', exact: true }).fill('https://ops-example.test/careers');
  await btn(page, 'Save lead').click();
  await expect(page.getByText('Lead saved.')).toBeVisible();
  await card(page, company, 'Prepare introduction draft').getByRole('button', { name: 'Prepare introduction draft', exact: true }).click();
  await expect(page.getByText(/Draft requested/)).toBeVisible();
  // The 15-minute worker, run now (service step; no user identity).
  await db.query('select public.ops_tick()');
  await btn(page, 'Refresh').click();
  await btn(page, 'Review').click();
  await expect(page.getByText('Free KaamSetu listing for Warehouse Associate opening in Taloja, Navi Mumbai')).toBeVisible({ timeout: 20_000 });
  await card(page, `To: ${leadEmail}`, 'Approve').getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByText('Approved.')).toBeVisible();
  await expect(page.getByText('Approved drafts')).toBeVisible();
  // Sent by hand: the history records it and the follow-up is scheduled.
  await card(page, `To: ${leadEmail}`, 'Mark as sent (I sent it myself)').getByRole('button', { name: 'Mark as sent (I sent it myself)', exact: true }).click();
  await expect(page.getByText('Marked as sent. Follow-up is scheduled.')).toBeVisible();
  await btn(page, 'Email & CRM').click();
  await expect(page.getByText('Sending off', { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('textbox', { name: 'Find a contact', exact: true }).fill(leadEmail);
  await card(page, company, 'Show history').getByRole('button', { name: 'Show history', exact: true }).click();
  const contact = card(page, company, 'Hide history');
  await expect(contact.getByText('Sent', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(contact.getByText('Approved', { exact: true })).toBeVisible();
  // Emergency pause blocks approvals until resumed.
  await btn(page, 'Emergency pause').click();
  await expect(page.getByText(/Operations paused/)).toBeVisible();
  await btn(page, 'Resume operations').click();
  await expect(page.getByText('Operations resumed.')).toBeVisible();
});

test('a candidate cannot open or use Business Operations', async ({ page }) => {
  await register(page, 'candidate', { name: `QA Ops Outsider ${run}`, email: qaEmail('ops-outsider') }, password);
  await expectPortal(page, 'candidate');
  await page.goto(`${env.base}/admin/operations`);
  await expect(page).not.toHaveURL(/\/admin\/operations$/, { timeout: 15_000 });
  const rows = (await db.query('select count(*)::int n from private.ops_leads where email = $1', [leadEmail])).rows;
  expect(rows[0].n).toBe(1);
});

test('a sourced opening links its verified contact to the existing CRM and review queue', async ({ page }) => {
  const title = `QA Sourcing Supervisor ${run}`;
  const email = `sourcing-${run}@ops-example.test`;
  await db.query(`insert into private.ops_sourcing_openings (feed_id, external_id, title, location, source, posted_on)
    select id, $1, $2, 'Thane', 'https://job-boards.greenhouse.io/guidepoint/jobs/qa', private.ops_today()
    from private.ops_sourcing_feeds where provider='greenhouse' and slug='guidepoint'`, [`qa-${run}`,title]);
  await signIn(page, 'admin', {email:env.adminEmail}, env.adminPassword);
  await expectPortal(page, 'admin');
  await page.getByRole('link', {name:/Business Operations/}).first().click();
  await btn(page, 'Sourcing').click();
  await expect(page.getByText(title,{exact:true})).toBeVisible();
  await btn(page, 'Add to CRM').click();
  await page.getByRole('textbox', {name:'Published business email',exact:true}).fill(email);
  await page.getByRole('textbox', {name:'Page publishing that contact (https://)',exact:true}).fill('https://ops-example.test/contact');
  await btn(page, 'Save lead and draft introduction').click();
  await expect(page.getByText('Lead saved. The English introduction is under Review.')).toBeVisible();
  await btn(page, 'Review').click();
  await expect(page.getByText(`Recruitment support for ${title} in Thane`,{exact:true})).toBeVisible();
});
