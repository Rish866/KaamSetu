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
  await expect(page.getByText('Automated sending off', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Start sending', exact: true })).toHaveCount(0);
  await expect(page.getByText('Connect Zoho Mail', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeDisabled();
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

test('an opted-in candidate is matched, allows sharing from Notifications, and only then the admin sees the details', async ({ browser }) => {
  const role = `QA Closing Role ${run}`;
  const headline = `QA Placement ${run}`;
  const name = `QA Place Candidate ${run}`;
  const email = qaEmail('placement');
  const cand = await (await browser.newContext()).newPage();
  await register(cand, 'candidate', { name, email }, password);
  await expectPortal(cand, 'candidate');
  // Profile facts set directly (the profile editor has its own specs): Navi Mumbai, CRM, visible to employers.
  await db.query(`update public.candidate_profiles set headline = $2, experience_months = 24, discovery_enabled = true,
      current_location_id = (select id from public.locations where city = 'Navi Mumbai' and kind = 'city' limit 1)
    where user_id = (select id from public.profiles where email = $1)`, [email, headline]);
  await db.query(`insert into public.candidate_skills (candidate_id, skill_id, confirmed)
    select p.id, s.id, true from public.profiles p, public.skills s where p.email = $1 and s.name = 'CRM' on conflict do nothing`, [email]);

  const page = await (await browser.newContext()).newPage();
  await signIn(page, 'admin', { email: env.adminEmail }, env.adminPassword); await expectPortal(page, 'admin');
  await page.getByRole('link', { name: /Business Operations/ }).first().click();
  await btn(page, 'Candidates & closing').click();
  await page.getByRole('textbox', { name: 'Employer contact (from Leads)', exact: true }).fill(leadEmail);
  await page.getByRole('textbox', { name: 'Role', exact: true }).fill(role);
  await page.getByRole('textbox', { name: 'City', exact: true }).fill('Navi Mumbai');
  await page.getByRole('textbox', { name: 'Skills (comma separated)', exact: true }).fill('CRM');
  await btn(page, 'Save requirement').click();
  await expect(page.getByText(/Requirement saved/)).toBeVisible();
  await card(page, role, 'Find candidates').getByRole('button', { name: 'Find candidates', exact: true }).click();
  await expect(page.getByText('Matching finished.')).toBeVisible();
  await card(page, role, /Show candidates/).getByRole('button', { name: /Show candidates/ }).click();
  await expect(page.getByText(headline, { exact: true })).toBeVisible();
  await expect(page.getByText(name)).toHaveCount(0);
  await card(page, headline, "Ask candidate's permission").getByRole('button', { name: "Ask candidate's permission", exact: true }).click();
  await expect(page.getByText(/Request sent/)).toBeVisible();

  await cand.goto(`${env.base}/candidate/notifications`);
  await expect(cand.getByText(role, { exact: true })).toBeVisible({ timeout: 20_000 });
  await card(cand, role, 'Allow sharing').getByRole('button', { name: 'Allow sharing', exact: true }).click();
  await expect(cand.getByText(/will share your profile with this employer/)).toBeVisible();

  await page.reload();
  await btn(page, 'Candidates & closing').click();
  await card(page, role, /Show candidates/).getByRole('button', { name: /Show candidates/ }).click();
  await card(page, name, 'Show details to share').getByRole('button', { name: 'Show details to share', exact: true }).click();
  await expect(page.getByText(new RegExp(email.replace(/[.+]/g, '\\$&')))).toBeVisible();
});

test('Listings: the admin prepares a permission email, the employer confirms through the link, the admin publishes the job', async ({ page }) => {
  await signIn(page, 'admin', { email: env.adminEmail }, env.adminPassword); await expectPortal(page, 'admin');
  await page.getByRole('link', { name: /Business Operations/ }).first().click();
  await btn(page, 'Listings').click();
  await btn(page, 'Ask an employer').click();
  await page.getByRole('textbox', { name: 'Find the employer contact', exact: true }).fill(leadEmail);
  await page.getByRole('button', { name: new RegExp(`^${company} · `) }).click();
  await expect(page.getByRole('textbox', { name: 'Job title', exact: true })).toHaveValue('Warehouse Associate');
  await btn(page, 'Prepare permission email').click();
  await expect(page.getByText(/Permission email prepared/)).toBeVisible();
  const text = await page.getByText(/confirm-listing\?t=/).innerText();
  const token = /confirm-listing\?t=([0-9a-f]{64})/.exec(text)?.[1];
  expect(token).toBeTruthy();
  // The employer's side runs in the listing-confirm Edge Function (service role); call the same database function.
  const fillBy = (await db.query(`select (private.ops_today() + 20)::text d`)).rows[0].d;
  const domain = leadEmail.split('@')[1];
  const r = await db.query('select public.ops_listing_submit($1, $2::jsonb) s', [token, JSON.stringify({ decision: 'confirm', permission: 'true',
    name: 'QA Employer', designation: 'HR Manager', work_email: `hr-${run}@${domain}`,
    details: { company, legal_name: `${company} Private Limited`, title: 'Warehouse Associate', city: 'Navi Mumbai', salary_min: 18000, salary_max: 22000,
      salary_period: 'monthly', shift: 'Day shift 9 to 6', work_mode: 'onsite', employment_type: 'full_time', vacancies: 2, fill_by: fillBy,
      description: 'Receive, store and dispatch goods at the Taloja warehouse; scanner and stock-count experience preferred.' } })]);
  expect(r.rows[0].s).toBe('confirmed');
  await page.reload();
  await btn(page, 'Listings').click();
  await expect(page.getByText(`Waiting for hr-${run}@${domain} to sign in and verify`)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Approve and publish', exact: true })).toHaveCount(0);
  // Her sign-in verification (verify_listing_email, covered in tests/db/onboarding.test.mjs) stands in here as a direct update.
  await db.query(`update private.ops_listings set permission = permission || jsonb_build_object('email_verified_at', now(), 'verified_user_id',
      (select id from public.profiles where email = $2)) where email = $1 and status = 'confirmed'`, [leadEmail, env.adminEmail]);
  await page.reload();
  await btn(page, 'Listings').click();
  await expect(page.getByText('Permission: QA Employer, HR Manager', { exact: false })).toBeVisible({ timeout: 20_000 });
  const pub = card(page, 'Permission: QA Employer', 'Approve and publish');
  await expect(pub.getByRole('button', { name: 'Approve and publish', exact: true })).toBeDisabled();
  await pub.getByRole('button', { name: /I checked that QA Employer may hire/ }).click();
  await pub.getByRole('textbox', { name: /How you checked/ }).fill('Called the company landline listed on its website.');
  await pub.getByRole('button', { name: 'Approve and publish', exact: true }).click();
  await expect(page.getByText(/Published\. The person who gave permission/)).toBeVisible();
  const job = (await db.query(`select j.status::text, private.job_is_public(j.id) pub from private.ops_listings li join public.jobs j on j.id = li.job_id
                               where li.email = $1 order by li.updated_at desc limit 1`, [leadEmail])).rows[0];
  expect(job).toEqual({ status: 'published', pub: true });
});
