// Admin → Business Operations through the real UI on a LOCAL Supabase stack (needs LIVE_DB_URL; never production).
import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import { btn, card, configured, confirmDialog, env, expectPortal, password, qaEmail, register, run, signIn } from './helpers';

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

// The employer's real path: the public page and listing-confirm Edge Function, then the normal sign-up with the
// emailed confirmation link (Mailpit), then permission verification and ownership on the employer home.
test('a new employer confirms through the link, verifies that exact email by signing up, and accepts company ownership', async ({ browser }) => {
  const admin = (await db.query('select id from public.profiles where email = $1', [env.adminEmail])).rows[0].id;
  const asAdmin = async (fn: string, p: unknown) => {
    const c = await db.connect();
    try {
      await c.query('begin'); await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [admin]);
      const r = await c.query(`select public.${fn}($1::jsonb) r`, [JSON.stringify(p)]); await c.query('commit'); return r.rows[0].r;
    } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
  };
  const ownerCo = `QA Owner Co ${run}`;
  const contact = `hiring-${run}@${env.qaDomain}`;
  const workEmail = qaEmail('owner');
  const today = (await db.query('select private.ops_today()::text d')).rows[0].d;
  const fillBy = (await db.query('select (private.ops_today() + 25)::text d')).rows[0].d;
  await asAdmin('ops_action', { action: 'lead', email: contact, company: ownerCo, role: 'Store Associate', location: 'Thane', source: 'https://owner-co.example/careers', observed: today });
  const link = await asAdmin('ops_listing_action', { action: 'link', email: contact,
    proposal: { company: ownerCo, title: 'Store Associate', city: 'Thane', salary_min: 15000, salary_max: 19000, salary_period: 'monthly', shift: 'Day shift, 10:00 to 19:00' } });
  const token = new URL(link.url).searchParams.get('t');

  const page = await (await browser.newContext()).newPage();
  await page.goto(`${env.base}/confirm-listing?t=${token}`);
  await expect(page.getByRole('textbox', { name: 'Job title', exact: true })).toHaveValue('Store Associate', { timeout: 30_000 });
  await page.getByRole('textbox', { name: 'Registered business name', exact: true }).fill(`${ownerCo} Private Limited`);
  await page.getByRole('textbox', { name: 'Hire by (YYYY-MM-DD)', exact: true }).fill(fillBy);
  await page.getByRole('textbox', { name: 'Job description', exact: true }).fill('Help customers, manage billing and keep the store stocked at our Thane outlet; retail experience preferred.');
  await page.getByRole('textbox', { name: 'Your name', exact: true }).fill('QA Owner');
  await page.getByRole('textbox', { name: 'Your designation', exact: true }).fill('Store Manager');
  await page.getByRole('textbox', { name: 'Your work email', exact: true }).fill(workEmail);
  await page.getByRole('button', { name: /I am authorised to hire/ }).click();
  await btn(page, 'Confirm and give permission').click();
  await expect(page.getByText('Next: verify your work email')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(new RegExp(workEmail.replace(/[.+]/g, '\\$&')))).toBeVisible();
  const pending = (await db.query('select status, permission from private.ops_listings where id = $1', [link.id])).rows[0];
  expect([pending.status, pending.permission.work_email, 'email_verified_at' in pending.permission]).toEqual(['confirmed', workEmail, false]);

  // Normal sign-up: GoTrue sends the confirmation email, the link from Mailpit confirms it, then the employer signs in.
  await btn(page, 'Sign in or create an employer account').click();
  await expect(page).toHaveURL(/\/login\?role=employer/);
  await register(page, 'employer', { name: 'QA Owner', email: workEmail }, password);
  await expectPortal(page, 'employer');
  const profile = (await db.query('select id, email_verified_at from public.profiles where email = $1', [workEmail])).rows[0];
  expect(profile.email_verified_at).not.toBeNull();
  await expect(page.getByText(`Did you give KaamSetu permission to publish Store Associate in Thane for ${ownerCo}?`)).toBeVisible({ timeout: 20_000 });
  await btn(page, 'Yes, I gave this permission').click();
  await expect(page.getByText('Thank you. Your permission is verified.')).toBeVisible();
  const verified = (await db.query('select permission from private.ops_listings where id = $1', [link.id])).rows[0].permission;
  expect([Boolean(verified.email_verified_at), verified.verified_user_id]).toEqual([true, profile.id]);

  // The founder checks authority and publishes (the Admin button is covered by the Listings spec above).
  await asAdmin('ops_listing_action', { action: 'publish', id: link.id, authority: true, authority_note: 'QA: called the store landline listed on the company website.' });
  await page.reload();
  await expect(page.getByText(`Manage ${ownerCo} on KaamSetu`)).toBeVisible({ timeout: 20_000 });
  await btn(page, 'Accept company ownership').click();
  await expect(page.getByText(`You are now the owner of ${ownerCo}.`)).toBeVisible();
  const m = (await db.query(`select cm.role::text, c.verification_status::text, private.job_is_public(li.job_id) pub from private.ops_listings li
      join public.company_members cm on cm.company_id = li.company_id join public.companies c on c.id = li.company_id
      where li.id = $1 and cm.user_id = $2`, [link.id, profile.id])).rows[0];
  expect(m).toEqual({ role: 'owner', verification_status: 'approved', pub: true });
  await expect(page.getByText(`${ownerCo} hiring desk`)).toBeVisible({ timeout: 20_000 });
});

// Phase C part 2: a verified employer's invitation, seen and answered by the candidate, with per-opening contact consent.
test('verified invitation: the candidate sees the facts, accepts with contact sharing, the employer sees contact, then the candidate withdraws', async ({ browser }) => {
  const owner = (await db.query('select id from public.profiles where email = $1', [qaEmail('owner')])).rows[0];
  const job = (await db.query(`select li.job_id from private.ops_listings li where li.email = $1 and li.status = 'published'`, [`hiring-${run}@${env.qaDomain}`])).rows[0].job_id;
  const candEmail = qaEmail('invitee');
  const cand = await (await browser.newContext()).newPage();
  await register(cand, 'candidate', { name: `QA Invitee ${run}`, email: candEmail }, password);
  await expectPortal(cand, 'candidate');
  await db.query(`update public.candidate_profiles set discovery_enabled = true, headline = 'QA retail associate',
      current_location_id = (select id from public.locations where city = 'Thane' and locality is null and kind in ('city','district') order by kind = 'city' desc limit 1)
    where user_id = (select id from public.profiles where email = $1)`, [candEmail]);
  const candId = (await db.query('select id from public.profiles where email = $1', [candEmail])).rows[0].id;
  const c = await db.connect();
  try {
    await c.query('begin'); await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [owner.id]);
    await c.query(`select public.invite_candidate_verified($1, $2, 'Day shift, 10:00 to 19:00', 3, 'Your retail experience fits our Thane store.')`, [job, candId]);
    await c.query('commit');
  } finally { c.release(); }

  await cand.goto(`${env.base}/candidate/applications`);
  await expect(cand.getByText('Store Associate', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  await expect(cand.getByText(/Day shift, 10:00 to 19:00/)).toBeVisible();
  await expect(cand.getByText(/The employer will respond within 3 days after you accept/)).toBeVisible();
  await btn(cand, 'Also share my phone and email with this employer for this opening').click();
  await btn(cand, 'Accept and apply').click();
  await expect(cand.getByText(/Only this employer sees your profile for this opening/)).toBeVisible();
  await expect(cand.getByText('Your phone and email are shared with this employer for this opening.')).toBeVisible();

  const emp = await (await browser.newContext()).newPage();
  await signIn(emp, 'employer', { email: qaEmail('owner') }, password); await expectPortal(emp, 'employer');
  await emp.goto(`${env.base}/employer/discover`);
  await expect(emp.getByText('Invitations for this job')).toBeVisible({ timeout: 20_000 });
  await expect(emp.getByText(`QA Invitee ${run}`)).toBeVisible();
  await btn(emp, 'Show phone and email').click();
  await expect(emp.getByText(candEmail)).toBeVisible();
  expect((await db.query('select count(*)::int n from public.contact_disclosures where candidate_id = $1', [candId])).rows[0].n).toBe(1);

  await btn(cand, 'Withdraw').click();
  await expect(cand.getByText(/The employer no longer sees your details for this opening/)).toBeVisible();
  await emp.reload();
  await expect(emp.getByText('Withdrawn', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(emp.getByText(`QA Invitee ${run}`)).toHaveCount(0);
  await expect(emp.getByRole('button', { name: 'Show phone and email', exact: true })).toHaveCount(0);
});

// Phase D: a hire at the onboarded employer reaches day 30 through the real functions; Admin prepares one invoice draft.
test('closing: resolve a day 30 dispute from Needs action, then prepare one invoice draft', async ({ browser }) => {
  const who = async (email: string) => (await db.query('select id from public.profiles where email = $1', [email])).rows[0].id as string;
  const asUser = async (uid: string, sql: string, params: unknown[] = []) => {
    const c = await db.connect();
    try {
      await c.query('begin'); await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid]);
      const r = await c.query(sql, params); await c.query('commit'); return r.rows[0]?.r;
    } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
  };
  const admin = await who(env.adminEmail); const owner = await who(qaEmail('owner'));
  const contact = `hiring-${run}@${env.qaDomain}`;
  const job = (await db.query(`select job_id from private.ops_listings where email = $1 and status = 'published'`, [contact])).rows[0].job_id;
  const email = qaEmail('hire');
  const page = await (await browser.newContext()).newPage();
  await register(page, 'candidate', { name: `QA Hire ${run}`, email }, password);
  await expectPortal(page, 'candidate');
  const cand = await who(email);
  await asUser(cand, `select public.set_consent('joining_verification', true, '2026-11-26') r`);
  const app = await asUser(cand, 'select public.apply_to_job($1) r', [job]);
  await asUser(owner, `select public.transition_application($1, 'shortlisted') r`, [app]);
  const iv = await asUser(owner, `select public.propose_interview($1, now() + interval '1 day', 'video', 'Meet') r`, [app]);
  await asUser(cand, `select public.respond_to_interview($1, 'confirm') r`, [iv]);
  await asUser(owner, `select public.transition_application($1, 'offer', null, 'Offer letter sent') r`, [app]);
  await asUser(owner, 'select public.set_offer_ctc($1, 300000) r', [app]);
  await asUser(cand, 'select public.respond_to_offer($1, true) r', [app]);
  const joined = await asUser(owner, `select public.report_hiring_milestone($1, 'joined_day_1', current_date - 35) r`, [app]);
  await asUser(cand, 'select public.confirm_hiring_milestone($1) r', [joined]);
  const d30 = await asUser(owner, `select public.report_hiring_milestone($1, 'retained_day_30') r`, [app]);
  const disputeReason = 'QA: please review the day 30 attendance record.';
  await asUser(cand, 'select public.dispute_hiring_milestone($1, $2) r', [d30, disputeReason]);
  await asUser(admin, 'select public.ops_placement_action($1::jsonb) r', [JSON.stringify({ action: 'terms', email: contact, fee_percent: 8.33, payment_days: 15,
    agreed_on: (await db.query(`select (current_date - 40)::text d`)).rows[0].d, note: 'QA: signed terms by email' })]);

  const adm = await (await browser.newContext()).newPage();
  await signIn(adm, 'admin', { email: env.adminEmail }, env.adminPassword); await expectPortal(adm, 'admin');
  await adm.getByRole('link', { name: /Business Operations/ }).first().click();
  const dispute = card(adm, disputeReason, 'Open Hiring disputes');
  await dispute.getByRole('button', { name: 'Open Hiring disputes', exact: true }).click();
  await expect(adm).toHaveURL(new RegExp(`[?&]milestone=${d30}(?:&|$)`));
  await card(adm, disputeReason, 'It happened').getByRole('button', { name: 'It happened', exact: true }).click();
  await confirmDialog(adm, 'Save decision', 'Checked the attendance record and confirmed day 30.');
  await expect(adm.getByText('Done. The action was recorded in the audit log.')).toBeVisible();
  await adm.goBack();
  await expect(adm.getByText('Needs action', { exact: true }).first()).toBeVisible();
  await expect(dispute).toHaveCount(0);
  await btn(adm, 'Closing & billing').click();
  const row = card(adm, `QA Hire ${run}`, 'Prepare invoice draft');
  await expect(row.getByText(/CTC ₹3,00,000/)).toBeVisible({ timeout: 20_000 });
  await row.getByRole('button', { name: 'Full history', exact: true }).click();
  await expect(row.getByText(/Vacancy found|CRM · published/).first()).toBeVisible();
  await expect(row.getByText(/Still working at day 30/)).toBeVisible();
  await row.getByRole('button', { name: 'Prepare invoice draft', exact: true }).click();
  await expect(adm.getByText(/Invoice draft KS-\d{4}-\d{4} prepared/)).toBeVisible();
  const inv = (await db.query('select count(*)::int n, max(amount_inr) a from private.ops_invoices where application_id = $1', [app])).rows[0];
  expect(inv).toEqual({ n: 1, a: 24990 });
  expect(await asUser(admin, 'select public.ops_closing_action($1::jsonb) r', [JSON.stringify({ action: 'invoice', application_id: app })])).toMatchObject({ created: false });
  expect((await db.query('select count(*)::int n from private.ops_invoices where application_id = $1', [app])).rows[0].n).toBe(1);
});

// Phase C: approved, published job → the REAL video worker renders the Reel → batch approval and post receipt in
// Admin → signed-out visitor opens the tracked link → signs up → returns to that job → applies → counted once for that post.
test('content: render with the real worker, approve, record the post, then a tracked link leads to one counted application', async ({ browser }) => {
  test.setTimeout(420_000);
  const admin = (await db.query('select id from public.profiles where email = $1', [env.adminEmail])).rows[0].id;
  const asUser = async (uid: string, sql: string, params: unknown[]) => {
    const c = await db.connect();
    try {
      await c.query('begin'); await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid]);
      const r = await c.query(sql, params); await c.query('commit'); return r.rows[0]?.r;
    } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
  };
  const content = (p: unknown) => asUser(admin, 'select public.ops_content_action($1::jsonb) r', [JSON.stringify(p)]);
  const listing = (await db.query(`select id, job_id from private.ops_listings where status = 'published' and email = $1`, [`hiring-${run}@${env.qaDomain}`])).rows[0];
  expect(listing, 'approved, published listing from the previous test').toBeTruthy();
  expect((await db.query('select private.job_is_public($1) p', [listing.job_id])).rows[0].p).toBe(true);
  expect(await content({ action: 'prepare', listing_id: listing.id, languages: ['en'], channel: 'instagram' })).toEqual({ prepared: 1, skipped: 0 });
  expect(await content({ action: 'prepare', listing_id: listing.id, languages: ['en'], channel: 'instagram' })).toEqual({ prepared: 0, skipped: 1 });
  const camp = (await db.query(`select id, code, video_task_id from private.ops_campaigns where listing_id = $1 and language = 'en'`, [listing.id])).rows[0];

  // The existing cloud video worker, unchanged (FFmpeg + eSpeak NG), against this local stack.
  const key = process.env.SECRET_KEY || process.env.SERVICE_ROLE_KEY || '';
  expect(key, 'local service key from supabase status').not.toBe('');
  const w = spawnSync('node', ['--experimental-strip-types', 'scripts/workers/run.mjs', '--task', 'ops'], { cwd: process.cwd().replace(/\/e2e\/live$/, ''),
    env: { ...process.env, SUPABASE_URL: env.supabaseUrl, SUPABASE_SERVICE_ROLE_KEY: key }, encoding: 'utf8', timeout: 300_000 });
  const summary = JSON.parse((w.stdout.trim().split('\n').filter((l) => l.startsWith('{"task"')).pop() ?? '{}')).summary ?? {};
  expect(w.status, w.stderr.slice(-500)).toBe(0);
  expect(summary.ops_videos_rendered).toBeGreaterThanOrEqual(1);
  const task = (await db.query('select state, result from private.ops_tasks where id = $1', [camp.video_task_id])).rows[0];
  expect([task.state, task.result.resolution]).toEqual(['review', '1080 × 1920']);
  const stored = (await db.query(`select name, (metadata->>'size')::int size from storage.objects where bucket_id = 'ops-media' and name like $1 order by name`, [`${camp.video_task_id}/%`])).rows;
  expect(stored.map((o: { name: string }) => o.name.split('/')[1])).toEqual(['caption.txt', 'subtitles.srt', 'thumbnail.jpg', 'video.mp4']);
  expect(stored.every((o: { size: number }) => o.size > 0)).toBe(true);
  expect((await db.query('select status from private.ops_campaigns where id = $1', [camp.id])).rows[0].status).toBe('review');

  // Admin: batch approval and the manual post receipt.
  const page = await (await browser.newContext()).newPage();
  await signIn(page, 'admin', { email: env.adminEmail }, env.adminPassword); await expectPortal(page, 'admin');
  await page.getByRole('link', { name: /Business Operations/ }).first().click();
  await btn(page, 'Content').click();
  await btn(page, 'Select all ready').click();
  await btn(page, 'Approve selected').click();
  await expect(page.getByText(/^1 approved/)).toBeVisible({ timeout: 20_000 });
  const receipt = card(page, `code ${camp.code}`, 'Save post link');
  await receipt.getByRole('textbox', { name: 'Post link after you publish', exact: true }).fill(`https://www.instagram.com/reel/qa${run}/`);
  await receipt.getByRole('button', { name: 'Save post link', exact: true }).click();
  await expect(page.getByText('Post link saved.')).toBeVisible();
  expect((await db.query('select status, receipt->>$2 url from private.ops_campaigns where id = $1', [camp.id, 'url'])).rows[0])
    .toEqual({ status: 'published', url: `https://www.instagram.com/reel/qa${run}/` });

  // Candidate: signed out → tracked link → sign-up → back to the same job → apply.
  const cand = await (await browser.newContext()).newPage();
  await cand.goto(`${env.base}/candidate/job?id=${listing.job_id}&ref=${camp.code}`);
  await expect(cand).toHaveURL(/\/login/, { timeout: 20_000 });
  const email = qaEmail('reel');
  await register(cand, 'candidate', { name: `QA Reel Candidate ${run}`, email }, password);
  await expectPortal(cand, 'candidate');
  await btn(cand, 'Open job').click();
  await expect(cand).toHaveURL(new RegExp(`/candidate/job\\?id=${listing.job_id}`));
  await btn(cand, 'Apply with my profile').click();
  await btn(cand, 'Send application').click();
  await expect(cand.getByText('Application sent. Track it under Applications.')).toBeVisible({ timeout: 20_000 });
  const count = async () => (await db.query('select count(*)::int n from private.ops_campaign_applications where campaign_id = $1', [camp.id])).rows[0].n;
  expect(await count()).toBe(1);
  expect(await cand.evaluate(() => window.localStorage.getItem('kaamsetu.ref'))).toBeNull();

  // Duplicate callback, job mismatch, expired attribution: none adds a count.
  const uid = (await db.query('select id from public.profiles where email = $1', [email])).rows[0].id;
  const seen = new Date(Date.now() - 10 * 60_000).toISOString();
  expect(await asUser(uid, 'select public.record_campaign_application($1, $2, $3) r', [camp.code, listing.job_id, seen])).toBe(false);
  const other = (await db.query(`select id from public.jobs where status = 'published' and id <> $1 limit 1`, [listing.job_id])).rows[0];
  if (other) expect(await asUser(uid, 'select public.record_campaign_application($1, $2, $3) r', [camp.code, other.id, seen])).toBe(false);
  expect(await asUser(uid, 'select public.record_campaign_application($1, $2, $3) r', [camp.code, listing.job_id, new Date(Date.now() - 31 * 86400e3).toISOString()])).toBe(false);
  expect(await count()).toBe(1);

  // Closed job: no new content, and the Admin shows it.
  await asUser(admin, `select public.admin_review_job($1, 'remove', 'QA: position filled') r`, [listing.job_id]);
  await expect(content({ action: 'prepare', listing_id: listing.id, languages: ['hi'], channel: 'instagram' })).rejects.toThrow(/still open/);
  await page.reload(); await btn(page, 'Content').click();
  await expect(card(page, `code ${camp.code}`, 'Caption and tracked link').getByText('Job closed', { exact: true })).toBeVisible();
});

// Needs action: one queue in Admin; the button opens the section that resolves it; resolving clears it.
test('needs action: an introduction draft appears, Open Review resolves it, and it leaves the queue', async ({ page }) => {
  const email = `needs-${run}@ops-example.test`;
  const admin = (await db.query('select id from public.profiles where email = $1', [env.adminEmail])).rows[0].id;
  const c = await db.connect();
  let draft: string;
  try {
    await c.query('begin'); await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [admin]);
    await c.query('select public.ops_action($1::jsonb)', [JSON.stringify({ action: 'lead', email, company: `QA Needs Co ${run}`, role: 'Loader', location: 'Thane',
      source: 'https://ops-example.test/careers', observed: (await c.query('select private.ops_today()::text d')).rows[0].d })]);
    draft = (await c.query('select public.ops_action($1::jsonb) r', [JSON.stringify({ action: 'outreach', email })])).rows[0].r;
    await c.query('commit');
  } finally { c.release(); }
  await db.query('select public.ops_tick()');
  await signIn(page, 'admin', { email: env.adminEmail }, env.adminPassword); await expectPortal(page, 'admin');
  await page.goto(`${env.base}/admin/operations`);
  await expect(page.getByText('Needs action', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  const item = card(page, `Loader opening in Thane`, 'Open Review');
  await expect(item.getByText('Owner: You', { exact: false })).toBeVisible();
  await item.getByRole('button', { name: 'Open Review', exact: true }).click();
  await card(page, `To: ${email}`, 'Approve').getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByText('Approved.')).toBeVisible();
  await btn(page, 'Needs action').click();
  await expect(page.getByText(/Send from Zoho, then Mark as sent: .*Loader opening in Thane/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/^Approve introduction: .*Loader opening in Thane/)).toHaveCount(0);
  // Deep link to a section.
  await page.goto(`${env.base}/admin/operations?section=listings`);
  await expect(page.getByText('Waiting for employer', { exact: true })).toBeVisible({ timeout: 20_000 });
  expect(draft!).toBeTruthy();
});

// The in-app digest takes the founder to Needs action, and each item opens its exact record first — on mobile and desktop.
for (const vp of [{ name: 'mobile', width: 390, height: 844 }, { name: 'desktop', width: 1366, height: 900 }]) {
  test(`digest → Needs action → exact record on ${vp.name}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await ctx.newPage();
    const email = `digest-${vp.name}-${run}@ops-example.test`;
    const admin = (await db.query('select id, account_kind from public.profiles where email = $1', [env.adminEmail])).rows[0];
    const c = await db.connect();
    let draft: string;
    try {
      await c.query('begin'); await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [admin.id]);
      await c.query('select public.ops_action($1::jsonb)', [JSON.stringify({ action: 'lead', email, company: `QA Digest ${vp.name} ${run}`, role: `Picker ${vp.name}`, location: 'Pune',
        source: 'https://ops-example.test/careers', observed: (await c.query('select private.ops_today()::text d')).rows[0].d })]);
      draft = (await c.query('select public.ops_action($1::jsonb) r', [JSON.stringify({ action: 'outreach', email })])).rows[0].r;
      await c.query('commit');
    } finally { c.release(); }
    await db.query('select public.ops_tick()');
    // Earlier specs ran the real ops worker, which may already have sent today's digest: start from a clean slate.
    await db.query(`delete from public.notifications where recipient_id = $1 and kind = 'ops.needs_action'`, [admin.id]);
    await db.query('delete from private.ops_needs_digest where day = private.ops_today()');
    const before = (await db.query('select count(*)::int n from private.email_outbox')).rows[0].n;
    const r = (await db.query('select public.ops_routine_run() r')).rows[0].r;
    expect(r.digest_sent).toBe(true);
    expect((await db.query('select count(*)::int n from private.email_outbox')).rows[0].n).toBe(before);

    await signIn(page, 'admin', { email: env.adminEmail }, env.adminPassword); await expectPortal(page, 'admin');
    await page.goto(`${env.base}/${admin.account_kind === 'employer' ? 'employer' : 'candidate'}/notifications`);
    const note = card(page, 'item(s) need your action', 'Open');
    await expect(note.getByText(/^First: /)).toBeVisible({ timeout: 20_000 });
    await note.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/operations\?section=(needs|review)/);
    if (/section=needs/.test(page.url())) {
      await page.waitForLoadState('networkidle');
      const mine = card(page, email, 'Open Review');
      await expect(mine.getByText(`Picker ${vp.name} opening in Pune`, { exact: false })).toBeVisible({ timeout: 20_000 });
      await page.waitForLoadState('networkidle');
      await mine.getByRole('button', { name: 'Open Review', exact: true }).click();
    }
    await expect(page).toHaveURL(new RegExp(`section=review&focus=${draft!}`));
    const firstDraft = page.getByText(/^To: /).first();
    await expect(firstDraft).toContainText(`To: ${email}`, { timeout: 20_000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, 'no horizontal scrolling').toBeLessThanOrEqual(1);
    await ctx.close();
  });
}

// Send from the exact record: Needs action → the approved draft first → Open in email app (prefilled mailto, nothing sent)
// or Copy draft → Mark as sent. Mobile and desktop.
for (const vp of [{ name: 'mobile', width: 390, height: 844 }, { name: 'desktop', width: 1366, height: 900 }]) {
  test(`send tools on the approved draft (${vp.name})`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: env.base });
    await ctx.addInitScript(() => { (window as unknown as { __opened: string[] }).__opened = [];
      window.open = ((u?: string | URL) => { (window as unknown as { __opened: string[] }).__opened.push(String(u)); return null; }) as typeof window.open; });
    const page = await ctx.newPage();
    const email = `send-${vp.name}-${run}@ops-example.test`;
    const admin = (await db.query('select id from public.profiles where email = $1', [env.adminEmail])).rows[0].id;
    const c = await db.connect(); let draft: string;
    try {
      await c.query('begin'); await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [admin]);
      await c.query('select public.ops_action($1::jsonb)', [JSON.stringify({ action: 'lead', email, company: `QA Send ${vp.name} ${run}`, role: `Packer ${vp.name}`, location: 'Thane',
        source: 'https://ops-example.test/careers', observed: (await c.query('select private.ops_today()::text d')).rows[0].d })]);
      draft = (await c.query('select public.ops_action($1::jsonb) r', [JSON.stringify({ action: 'outreach', email })])).rows[0].r;
      await c.query('commit');
    } finally { c.release(); }
    await db.query('select public.ops_tick()');
    const c2 = await db.connect();
    try { await c2.query('begin'); await c2.query(`select set_config('request.jwt.claim.sub', $1, true)`, [admin]);
      await c2.query('select public.ops_action($1::jsonb)', [JSON.stringify({ action: 'review', id: draft!, state: 'approved' })]); await c2.query('commit'); } finally { c2.release(); }
    const result = (await db.query('select result from private.ops_tasks where id = $1', [draft!])).rows[0].result;

    await signIn(page, 'admin', { email: env.adminEmail }, env.adminPassword); await expectPortal(page, 'admin');
    await page.goto(`${env.base}/admin/operations?section=review&focus=${draft!}`);
    const cardEl = card(page, `To: ${email}`, 'Open in email app');
    await cardEl.getByRole('button', { name: 'Open in email app', exact: true }).click();
    const opened = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
    expect(opened.length).toBe(1);
    const u = new URL(opened[0]);
    expect(u.protocol).toBe('mailto:'); expect(decodeURIComponent(u.pathname)).toBe(email);
    expect(u.searchParams.get('subject')).toBe(result.subject);
    expect(u.searchParams.get('body')).toBe(String(result.text).replace(/\n/g, '\r\n'));
    await cardEl.getByRole('button', { name: 'Copy draft', exact: true }).click();
    await expect(cardEl.getByRole('button', { name: 'Copied', exact: true })).toBeVisible();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip.startsWith(`To: ${email}\nSubject: ${result.subject}\n\n`)).toBe(true);
    expect((await db.query('select state from private.ops_tasks where id = $1', [draft!])).rows[0].state).toBe('approved');
    expect((await db.query('select count(*)::int n from private.ops_lead_events where email = $1 and kind = $2', [email, 'sent'])).rows[0].n).toBe(0);
    await cardEl.getByRole('button', { name: 'Mark as sent (I sent it myself)', exact: true }).click();
    await expect(page.getByText('Marked as sent. Follow-up is scheduled.')).toBeVisible();
    expect((await db.query('select count(*)::int n from private.ops_lead_events where email = $1 and kind = $2', [email, 'sent'])).rows[0].n).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    await ctx.close();
  });
}
