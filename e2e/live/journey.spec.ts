// REAL end-to-end marketplace journey through the user interface of a running KaamSetu (no SQL).
// Targets LIVE_BASE_URL: either the deployed site (production Supabase) or a local build against a local Supabase stack (CI).
// Accounts are qa+<run>-...; the candidate and employer are deleted at the end through the product's own deletion flow.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { btn, card, choosePlace, configured, confirmDialog, env, expectPortal, inCard, password, qaEmail, reason, signIn, uploadResume, register } from './helpers';

test.skip(!configured, 'LIVE_BASE_URL, LIVE_ADMIN_EMAIL and LIVE_ADMIN_PASSWORD are required');
test.describe.configure({ mode: 'serial' });

const tag = Date.now().toString(36);
const cand = { name: `QA Candidate ${tag}`, email: qaEmail('cand') };
const emp = { name: `QA Employer ${tag}`, email: qaEmail('emp'), company: `QA Test Co ${tag}` };
const jobTitle = `QA Support Lead ${tag}`;
const question = `Can you work alternate Saturdays (${tag})?`;
let c: Page, e: Page, a: Page;

test.beforeAll(async ({ browser }) => {
  c = await (await browser.newContext({ acceptDownloads: true })).newPage();
  e = await (await browser.newContext()).newPage();
  a = await (await browser.newContext()).newPage();
});

test('1. candidate registers', async () => {
  await register(c, 'candidate', cand);
  await expectPortal(c, 'candidate');
});

test('2. candidate completes the profile', async () => {
  await c.goto(`${env.base}/candidate/profile`);
  await c.getByRole('textbox', { name: 'Professional headline' }).fill('Customer support specialist (QA test account)');
  await btn(c, 'Employed').click();
  await c.getByRole('textbox', { name: 'Total experience (years)' }).fill('3');
  await c.getByRole('textbox', { name: 'Expected salary (₹)' }).fill('600000');
  await choosePlace(c, 'Where do you live now?', 'Thane', 'Thane, Maharashtra');
  await btn(c, 'Save profile').click();
  await expect(c.getByText('Profile saved.')).toBeVisible();
  // Builds before 2026-11-21 show "Profile saved." before the reload that resets the form; let it finish first.
  await c.waitForLoadState('networkidle');
  for (const s of ['CRM', 'Customer support', 'English']) await c.getByRole('button', { name: s, exact: true }).last().click();
  await btn(c, 'Save skills').click();
  await expect(c.getByText('Skills saved.')).toBeVisible();
});

test('3-4. candidate uploads a resume (quarantined until scanned) or, while uploads are off, sees why', async () => {
  await c.goto(`${env.base}/candidate/profile`);
  const off = c.getByText(/Resume upload is temporarily unavailable while we set up virus scanning/);
  await expect(off.or(btn(c, /^(Upload resume|Replace resume)$/))).toBeVisible({ timeout: 20_000 });
  if (await off.isVisible()) { await expect(c.getByRole('button', { name: /Upload resume/ })).toHaveCount(0); return; }
  await uploadResume(c);
  await expect(c.getByText(/Quarantined: this resume is waiting for a security scan|Security check: passed/)).toBeVisible();
});

test('5-7. employer registers, creates a company and submits verification evidence', async () => {
  await register(e, 'employer', emp);
  await expectPortal(e, 'employer');
  await e.getByRole('textbox', { name: 'Registered legal name' }).fill(`${emp.company} Pvt Ltd`);
  await e.getByRole('textbox', { name: 'Public brand name' }).fill(emp.company);
  await e.getByRole('textbox', { name: 'City' }).fill('Thane');
  await btn(e, 'Create workspace').click();
  await btn(e, 'Website domain').click();
  await e.getByRole('textbox', { name: 'Website domain' }).fill('qa.getkaamsetu.in');
  await btn(e, 'Submit for verification').click();
  await expect(e.getByText('Verification in review')).toBeVisible({ timeout: 20_000 });
});

test('8. admin approves the company with a mandatory written reason', async () => {
  await signIn(a, 'admin', { email: env.adminEmail }, env.adminPassword);
  await expectPortal(a, 'admin');
  await btn(a, 'Companies').click();
  await inCard(a, emp.company, 'Approve');
  await expect(btn(a, 'Approve')).toBeDisabled(); // no reason yet
  await confirmDialog(a, 'Approve', reason('domain checked'));
  await expect(a.getByText(/recorded in the audit log/)).toBeVisible();
  await btn(a, 'Audit').click();
  await expect(a.getByText('company.approve').first()).toBeVisible();
});

test('9-10. employer creates a job; admin approves it', async () => {
  await e.goto(`${env.base}/post-job`);
  await e.getByRole('textbox', { name: 'Job title' }).fill(jobTitle);
  await e.getByRole('textbox', { name: 'Description' }).fill('Lead a small customer support team. This is an automated QA listing and will be closed after the test.');
  await btn(e, 'Hybrid').click();
  await choosePlace(e, 'Job location', 'Thane', 'Thane, Maharashtra');
  for (const s of ['CRM', 'Customer support']) await btn(e, s).click();
  await e.getByRole('textbox', { name: 'Minimum annual salary (₹)' }).fill('500000');
  await e.getByRole('textbox', { name: 'Maximum annual salary (₹)' }).fill('700000');
  await e.getByRole('textbox', { name: 'Minimum experience (years)' }).fill('1');
  await btn(e, '3 days').click(); // office days for a hybrid job
  await btn(e, 'Add a question').click();
  await e.getByRole('textbox', { name: 'Question 1' }).fill(question);
  await btn(e, 'Submit for review').click();
  await expect(e).toHaveURL(/\/employer\/jobs/, { timeout: 20_000 });
  await expect(card(e, jobTitle, 'Applicants').getByText('Pending review')).toBeVisible();
  await a.goto(`${env.base}/admin`); await btn(a, 'Jobs').click();
  await inCard(a, jobTitle, 'Approve and publish');
  await confirmDialog(a, 'Publish', reason('salary and description clear'));
  await expect(a.getByText(/recorded in the audit log/)).toBeVisible();
});

test('10b. employer confirms the job is still open', async () => {
  await e.goto(`${env.base}/employer/jobs`);
  await inCard(e, jobTitle, 'Still hiring');
  await expect(e.getByText('Thanks. The job stays open for another 30 days.')).toBeVisible();
  await expect(card(e, jobTitle, 'Still hiring').getByText(/Confirmed still open today/)).toBeVisible();
  // Hire fees are off in production: the dashboard says hiring is free and shows no fee entries.
  await e.goto(`${env.base}/employer`);
  await expect(e.getByText(/Hiring on KaamSetu is free right now/)).toBeVisible({ timeout: 20_000 });
  await expect(e.getByText('No hiring fees')).toBeVisible();
});

test('11-12. candidate searches, sees an explainable match and applies', async () => {
  await c.goto(`${env.base}/candidate`);
  await c.waitForLoadState('networkidle');
  // Pages are pre-rendered HTML; typing before the app has hydrated can be wiped. Retry the search until the job shows.
  await expect(async () => {
    const box = c.getByRole('textbox', { name: /Search title/ });
    await box.fill(jobTitle);
    await expect(box).toHaveValue(jobTitle);
    await btn(c, 'Search').click();
    await expect(card(c, jobTitle, 'View details')).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 45_000 });
  await inCard(c, jobTitle, 'View details');
  await expect(c.getByText(/Why this is a \d+% match/)).toBeVisible({ timeout: 20_000 });
  await expect(c.getByText(/Matches 2 of 2 listed skills/)).toBeVisible();
  // A brand-new QA company has no hiring history: the scorecard says so instead of showing numbers.
  await expect(c.getByText('Employer reliability')).toBeVisible();
  await expect(c.getByText('New employer', { exact: true })).toBeVisible();
  await expect(c.getByText(/KaamSetu is free for candidates/)).toBeVisible();
  await expect(c.getByText('3 office days a week')).toBeVisible();
  await btn(c, 'Apply with my profile').click();
  await expect(c.getByText(/Applying is free/)).toBeVisible();
  await btn(c, 'Send application').click(); // the readiness question is required
  await expect(c.getByText(`Please answer: ${question}`)).toBeVisible();
  await btn(c, 'Yes').click();
  await confirmDialog(c, 'Send application');
  await expect(c.getByText(/Application sent/)).toBeVisible();
  await c.reload(); // deep link /candidate/job?id=... must survive a reload on a static host
  await expect(c).toHaveURL(/\/candidate\/job\?id=/);
  await expect(btn(c, 'Track application')).toBeVisible({ timeout: 20_000 });
});

test('13-15. employer views and shortlists; contact stays hidden until the candidate consents', async () => {
  await e.goto(`${env.base}/employer/jobs`);
  await inCard(e, jobTitle, 'Applicants');
  await expect(e.getByText(cand.name)).toBeVisible({ timeout: 20_000 });
  await expect(e.getByText(question)).toBeVisible();
  await btn(e, 'Mark viewed').click();
  // Wait for the first transition: applied -> shortlisted is also allowed, so a fast second click can skip "Viewed".
  await expect(e.getByText(/moved to Viewed/)).toBeVisible();
  await btn(e, 'Shortlist').click();
  await expect(e.getByText(/moved to Shortlisted/)).toBeVisible();
  await btn(e, 'View contact details').click();
  await expect(e.getByText(/not agreed to share contact details/)).toBeVisible();
  await c.goto(`${env.base}/candidate/settings`);
  await inCard(c, 'Share my email and phone after I am shortlisted', 'Off · Turn on');
  await expect(c.getByText(/You can withdraw this at any time/)).toBeVisible();
  await e.reload();
  await btn(e, 'View contact details').click();
  await expect(e.getByText(cand.email, { exact: false })).toBeVisible();
});

test('16-17. interview proposed, candidate asks to reschedule, then confirms the new time', async () => {
  const pad = (n: number) => String(n).padStart(2, '0');
  const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 15:30`;
  const when = new Date(Date.now() + 3 * 86400e3);
  await btn(e, 'Propose interview').click();
  await e.getByRole('textbox', { name: /Date and time/ }).fill(fmt(when));
  await e.getByRole('textbox', { name: 'Meeting link or address' }).fill('Video link will be shared (QA)');
  await confirmDialog(e, 'Send proposal');
  await expect(e.getByText(/Interview proposed/)).toBeVisible();
  await c.goto(`${env.base}/candidate/applications`);
  await btn(c, 'Request another time').click();
  await c.getByRole('textbox', { name: /Preferred times/ }).fill('Any evening (QA)');
  await confirmDialog(c, 'Send request');
  await expect(c.getByText(/Request sent to the employer/)).toBeVisible();
  await e.reload();
  await expect(e.getByText(/Reschedule requested/)).toBeVisible({ timeout: 20_000 });
  await btn(e, 'Reschedule interview').click();
  await e.getByRole('textbox', { name: /Date and time/ }).fill(fmt(new Date(when.getTime() + 86400e3)));
  await confirmDialog(e, 'Send proposal');
  await c.reload();
  await btn(c, 'Confirm').click();
  await expect(c.getByText('Interview confirmed.')).toBeVisible();
});

test('18. employer records an offer', async () => {
  await e.reload();
  await btn(e, 'Make offer').click();
  await e.getByRole('textbox', { name: 'Offer details' }).fill('QA offer: role and salary as advertised (test only)');
  await confirmDialog(e, 'Send offer');
  await expect(e.getByText(/moved to Offer/)).toBeVisible();
});

test('19. candidate sees every status update', async () => {
  await c.goto(`${env.base}/candidate/applications`);
  for (const s of ['Applied', 'Viewed', 'Shortlisted', 'Interview', 'Offer']) await expect(c.getByText(new RegExp(`^${s} · `)).first()).toBeVisible({ timeout: 20_000 });
  await expect(c.getByText('QA offer: role and salary as advertised (test only)')).toBeVisible();
  await c.goto(`${env.base}/candidate/notifications`);
  for (const t of ['You have an offer', 'You were shortlisted', 'Interview changed']) await expect(c.getByText(t).first()).toBeVisible();
});

test('19b. candidate accepts the offer; employer records joining; candidate confirms it', async () => {
  await c.goto(`${env.base}/candidate/applications`);
  await btn(c, 'Accept offer').click();
  await expect(c.getByText(/you agree that KaamSetu records your joining/)).toBeVisible();
  await btn(c, 'Agree and accept').click();
  await expect(c.getByText('Offer accepted. Congratulations!')).toBeVisible();
  await expect(c.getByText(/Offer accepted ·/)).toBeVisible();
  await e.reload();
  await btn(e, 'Candidate joined').click();
  await btn(e, 'Save').click();
  await expect(e.getByText('Recorded. The other side will be asked to confirm.')).toBeVisible();
  await c.reload();
  await expect(c.getByText('Please confirm', { exact: true })).toBeVisible({ timeout: 20_000 });
  await btn(c, 'Confirm').click();
  await expect(c.getByText('Confirmed: Joined (day 1).')).toBeVisible();
  await e.reload();
  await expect(e.getByText(/Joined \(day 1\) ·/)).toBeVisible({ timeout: 20_000 });
});

test('20. candidate downloads a personal-data export', async () => {
  await c.goto(`${env.base}/candidate/settings`);
  const dl = c.waitForEvent('download');
  await btn(c, 'Download my data').click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^kaamsetu-my-data-\d{4}-\d{2}-\d{2}\.json$/);
  const body = JSON.parse(readFileSync(await file.path(), 'utf8'));
  expect(body.account.email).toBe(cand.email);
  expect(body.applications[0].stage).toBe('hired'); // the candidate accepted the offer in step 19b
  expect(JSON.stringify(body)).not.toContain(emp.email);
  // Access log: the contact reveal (step 15) and the joining record (step 19b) are listed for the candidate.
  await expect(c.getByText('Who used your data')).toBeVisible();
  await expect(c.getByText(/^Email and phone · 1 record$/)).toBeVisible();
  await expect(c.getByText(/^Joining records · 1 record$/)).toBeVisible();
});

test('21-22. candidate requests deletion; admin processes the privacy request', async () => {
  await btn(c, 'Request account deletion').click();
  await confirmDialog(c, 'Request deletion');
  await expect(c.getByText(/Deletion requested on/)).toBeVisible();
  await a.goto(`${env.base}/admin`); await btn(a, 'Privacy').click();
  await inCard(a, cand.name, 'Process deletion');
  await confirmDialog(a, 'Delete account', reason('test account clean-up'));
  await expect(a.getByText(/Processed\./)).toBeVisible();
  await c.reload();
  await expect(c).not.toHaveURL(/\/candidate\/settings$/, { timeout: 20_000 });
});

test('23. clean-up: close the job, suspend the test company, delete the employer account', async () => {
  await e.goto(`${env.base}/employer/jobs`);
  await inCard(e, jobTitle, 'Close');
  await confirmDialog(e, 'Close job');
  await expect(e.getByText('Job closed.')).toBeVisible();
  await e.goto(`${env.base}/employer/settings`);
  await btn(e, 'Request account deletion').click();
  await confirmDialog(e, 'Request deletion');
  await a.goto(`${env.base}/admin`); await btn(a, 'Companies').click(); await btn(a, 'Approved').click();
  await inCard(a, emp.company, 'Suspend');
  await confirmDialog(a, 'Suspend', reason('test company clean-up'));
  await btn(a, 'Privacy').click();
  await inCard(a, emp.name, 'Process deletion');
  await confirmDialog(a, 'Delete account', reason('test account clean-up'));
  await expect(a.getByText(/Processed\./)).toBeVisible();
  // The sign-in identities and files are removed afterwards by the privacy worker; that is verified separately.
  void password;
});
