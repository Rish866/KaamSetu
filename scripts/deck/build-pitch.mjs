// Builds docs/decks/KaamSetu-Pitch-Deck-2026-12.pdf (16:9) from the slides below.
// Screenshots: the CI "demo-walkthrough" artifact (fictional demo data on a local stack), unzipped to SHOTS_DIR.
//   SHOTS_DIR=.cache/deck/shots node scripts/deck/build-pitch.mjs
// Numbers come from the repository and production runs only. Orange [FILL IN] items are for the founders.
import { chromium } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.SHOTS_DIR ?? '.cache/deck/shots';
const img = (name) => { const p = join(dir, name); return existsSync(p) ? `data:image/png;base64,${readFileSync(p).toString('base64')}` : ''; };
const logo = `data:image/png;base64,${readFileSync('assets/kaamsetu-icon.png').toString('base64')}`;
const fill = (t) => `<span class="fill">[FILL IN: ${t}]</span>`;
const shot = (name, cap) => `<figure class="shot"><img src="${img(name)}"><figcaption>${cap}</figcaption></figure>`;

const slides = [
// ---------- INVESTOR ----------
`<section class="cover"><img class="logo" src="${logo}"><div><div class="eyebrow">Investor pitch · December 2026</div>
<h1>KaamSetu</h1><p class="big">Hiring that is accountable to both sides.</p>
<p>Verified employers. Visible salaries. Explainable matches. Joining and day-30 retention confirmed by both sides.</p>
<p class="small">Live at www.getkaamsetu.in · Android app v1.5.0 · Aarvya Global Ventures LLP</p></div></section>`,

`<section><h2>The problem</h2><div class="cols3">
<div class="card"><h3>Candidates cannot trust listings</h3><p>Hidden salaries, fake or stale jobs, and "registration fees". Applying feels like sending a resume into the dark: most applications get no reply.</p></div>
<div class="card"><h3>Employers drown in mismatches</h3><p>Hundreds of applicants who cannot do the shift, the location or the notice period. Then offers are accepted and the person never joins, or leaves in the first month.</p></div>
<div class="card"><h3>Nobody is accountable</h3><p>Job portals are paid for listings and views, not outcomes. There is no shared record of who replied, who honoured an offer, who joined and who stayed.</p></div></div>
<p class="note">These are the problems the founders observed and designed against. Quantified market evidence: ${fill('survey / pilot interviews, with sources')}</p></section>`,

`<section><h2>The solution: one marketplace with an accountability engine</h2><div class="cols2"><div>
<ul class="ticks">
<li><b>Only verified employers can post</b>: GSTIN, CIN, LLPIN or company domain, checked by a person.</li>
<li><b>Salary is mandatory</b> on every job.</li>
<li><b>Explainable match score</b>: skills, location, salary, experience, freshness, each with the reason written out.</li>
<li><b>Readiness questions</b> before applying ("Can you do night shifts?"), so employers see people who fit.</li>
<li><b>Offer <b class="ar">&gt;</b> joined <b class="ar">&gt;</b> day 15 <b class="ar">&gt;</b> day 30</b> recorded and confirmed by both sides.</li>
<li><b>Public reliability record</b> for every employer, computed from real events.</li>
<li><b>Consent-first privacy</b>: candidates see who accessed their data, and can withdraw in one tap.</li></ul></div>
${shot('05-job-detail-trust.png', 'Job detail: salary, GSTIN-verified badge, review commitment, zero-fee notice, employer reliability record (demo data)')}</div></section>`,

`<section><h2>What is innovative</h2><div class="cols2">
<div class="card"><h3>1. Outcome-based accountability</h3><p>Most portals stop at "applied". KaamSetu tracks the whole hiring outcome, confirmed by <b>both</b> sides, with disputes decided by a human. Unanswered reports auto-confirm after 7 days. Nobody can quietly rewrite history: events are immutable in the database.</p></div>
<div class="card"><h3>2. Employer reliability scorecard</h3><p>Response time, share answered within 7 days, offers honoured, hires who joined, still working at day 30, and whether the company keeps its promised reply time. Computed by the platform; employers cannot edit it. Small samples show "not enough data" instead of fake precision.</p></div>
<div class="card"><h3>3. Pay only for hires who stay</h3><p>The billing ledger is built so employers pay only when a hire reaches an agreed milestone (day 1, 15 or 30). Candidates never pay. Fees are switched off during the pilot.</p></div>
<div class="card"><h3>4. Transparent matching and DPDP-ready privacy</h3><p>Every score explains itself, never uses name, gender, religion, caste, age or photo, and weights are versioned and audited. Candidates see an access log of every employer view, invite, resume open and contact reveal.</p></div></div></section>`,

`<section><h2>Product: candidate side</h2><div class="cols3">
${shot('01-candidate-feed.png', 'Job feed with match scores')}
${shot('06-apply-readiness-questions.png', 'Apply with readiness questions')}
${shot('03-candidate-access-log.png', '"Who used your data" access log')}</div>
<p class="note">Also: profile with resume (virus-scanned before anyone can open it), relocation and office-day preferences, opt-in job alerts, interview scheduling, data export and account deletion. Screens show fictional demo data.</p></section>`,

`<section><h2>Product: employer and admin side</h2><div class="cols3">
${shot('07-employer-applicants.png', 'Applicants with answers, preferences and neutral reasons')}
${shot('08-employer-review-commitment.png', 'Company team and review commitment')}
${shot('09-admin-pilot-funnel.png', 'Admin pilot funnel (counts only, no personal data)')}</div>
<p class="note">Employers: company verification, team roles, job moderation, pipeline, interviews, offers, candidate discovery (only people who opted in, masked). Admin: trust and safety console, disputes, privacy queue, audit log, and a founder Business Operations dashboard.</p></section>`,

`<section><h2>How it works end to end</h2><div class="flow">
<div>Employer verifies company<small>GSTIN / CIN / domain</small></div><div>Posts job with salary<small>+ up to 2 readiness questions</small></div>
<div>Trust team approves<small>within one working day</small></div><div>Candidates matched and apply<small>score explained</small></div>
<div>Shortlist, interview, offer<small>contact shared only with consent</small></div><div>Joined <b class="ar">&gt;</b> day 15 <b class="ar">&gt;</b> day 30<small>confirmed by both sides</small></div>
<div>Reliability record updates<small>and, later, the hire fee</small></div></div>
<p>Every step closes with a neutral reason from a fixed list (for example "Role put on hold", "Accepted another offer"), so no-shows and rejections become measurable instead of anecdotal.</p></section>`,

`<section><h2>Market and potential</h2><div class="cols2"><div>
<h3>Start narrow</h3><p>Pilot region: <b>Mumbai, Navi Mumbai, Thane and Pune</b>. Roles with frequent hiring and high no-show / early-exit pain: customer support and BPO, inside sales, warehouse and logistics, retail staff, back office.</p>
<h3>Expand</h3><p>The location model already covers all 36 states and UTs, 737 districts and about 19,300 PIN codes, so new cities need supply and sales, not new software.</p></div><div>
<h3>Market size</h3><p>${fill('TAM / SAM / SOM for blue- and grey-collar and entry white-collar hiring in India and in the MMR + Pune region, each with a cited source')}</p>
<h3>Why now</h3><ul><li>DPDP Act 2023 and Rules: consent and data access become legal requirements; KaamSetu is built for them from day one.</li>
<li>Employers increasingly measure cost per <i>retained</i> hire, not per applicant.</li></ul></div></div></section>`,

`<section><h2>Business model</h2><div class="cols2"><div class="card">
<h3>Outcome-based hire fee (built, switched off)</h3><p>The employer pays a fixed fee per hire only when the hire reaches the agreed milestone, for example still working at day 15. If the candidate does not join, leaves early or the offer is withdrawn, the fee is void. Disputes go to a human. Candidates are never charged.</p>
<p>Fee amount: ${fill('₹ per hire and milestone, after pilot data')}</p></div><div class="card">
<h3>Later revenue lines (not built)</h3><ul><li>Featured jobs and employer branding</li><li>Managed recruitment for bulk hiring</li><li>Subscription for multi-location employers</li></ul>
<p class="small">Before charging: GST registration and invoicing, payment collection, and legal sign-off of the fee terms (all open).</p></div></div></section>`,

`<section><h2>Go-to-market</h2><div class="cols3">
<div class="card"><h3>Employers</h3><p>Direct outreach to companies hiring right now in Navi Mumbai and Mumbai (Airoli, Rabale, Taloja, CBD Belapur...). Free pilot, set up live on a 10-minute call. Outreach kit (English + Hindi one-pager, message templates, call script, lead tracker) is ready.</p></div>
<div class="card"><h3>Candidates</h3><p>Colleges, ITIs and community groups, with consent. Free Android app via the website, iPhone users on the web. Opt-in job alerts for strong matches only.</p></div>
<div class="card"><h3>Operations</h3><p>Founder dashboard inside the admin console: lead CRM with opt-outs, follow-up drafts, daily report, short-video pipeline in Hindi, Hinglish and English. Nothing is sent without approval.</p></div></div>
<p class="note">30-day goal: 15 verified Mumbai-region employers with a live job, and real numbers in the pilot funnel.</p></section>`,

`<section><h2>Where we are (honest status)</h2><div class="cols2"><div>
<h3>Built and live</h3><ul class="ticks"><li>Website live at www.getkaamsetu.in; Android APK v1.5.0 published</li>
<li>Full candidate, employer and admin product on production Supabase</li>
<li>Production end-to-end journey passes 26/26 automated steps</li><li>Resume virus scanning (ClamAV) and transactional email live</li>
<li>Verified restore drill: 37 tables / 22,971 rows restored and checked</li><li>Legal pack v2 prepared for lawyer review</li></ul></div><div>
<h3>Not yet</h3><ul><li>Real pilot users and traction: ${fill('employers onboarded, jobs, applications, hires')}</li><li>iPhone App Store and Play Store listing (accounts needed)</li>
<li>Lawyer sign-off; GST and invoicing; fees remain off</li><li>Cloudflare security headers (runbook ready)</li></ul></div></div></section>`,

`<section><h2>Competition and positioning</h2><table>
<tr><th></th><th>Large job portals</th><th>Placement consultancies</th><th>KaamSetu</th></tr>
<tr><td>Salary shown</td><td>Optional</td><td>Rarely</td><td><b>Mandatory</b></td></tr>
<tr><td>Employer verification</td><td>Varies</td><td>Informal</td><td><b>Every company, by a person</b></td></tr>
<tr><td>Match explained to candidate</td><td>No</td><td>No</td><td><b>Yes, every factor</b></td></tr>
<tr><td>Joining and day-30 tracked</td><td>No</td><td>Sometimes (for their fee)</td><td><b>Both sides confirm</b></td></tr>
<tr><td>Public employer reliability</td><td>Reviews only</td><td>No</td><td><b>Computed from events</b></td></tr>
<tr><td>Employer pays</td><td>For listings / database access</td><td>% of salary</td><td><b>Only for hires who stay</b></td></tr>
<tr><td>Candidate data access log</td><td>No</td><td>No</td><td><b>Yes, with one-tap withdrawal</b></td></tr></table>
<p class="note">General characterisation of the categories, not of a specific company. Named competitor comparison: ${fill('optional, with sources')}</p></section>`,

`<section><h2>Team and the ask</h2><div class="cols2"><div class="card"><h3>Team</h3><p>${fill('founders, roles, relevant experience')}</p><p class="small">Engineering so far: AI-assisted development with full test suites, CI and production runbooks (see the technical section).</p></div>
<div class="card"><h3>The ask</h3><p>${fill('amount, instrument, valuation / terms')}</p><h3>Use of funds</h3><p>${fill('split, for example employer sales in MMR + Pune, candidate acquisition, store launches, legal and compliance, paid Supabase plan')}</p>
<h3>18-month milestones</h3><p>${fill('verified employers, monthly hires, day-30 retention rate, cities')}</p></div></div></section>`,

// ---------- TECHNICAL ----------
`<section class="divider"><div class="eyebrow">Part 2</div><h1>Technical deep dive</h1><p class="big">How KaamSetu is built, secured and operated</p></section>`,

`<section><h2>Architecture</h2><div class="arch">
<div class="box"><b>Clients</b><br>One Expo SDK 58 / React Native codebase<br>Website (static export on GitHub Pages)<br>Android app · iPhone app</div>
<div class="arrow">publishable key only <b class="ar">&gt;</b></div>
<div class="box"><b>Supabase (production)</b><br>PostgreSQL 17 + row-level security<br>Auth (email / phone + password)<br>Private Storage buckets<br>Audited security-definer functions</div>
<div class="arrow"><b class="ar">&lt;</b> service key, never in the app</div>
<div class="box"><b>Background workers</b><br>GitHub Actions every 15 min<br>ClamAV resume scanning<br>Email via Resend · job alerts<br>Hiring auto-confirm · founder ops</div></div>
<p>All authorisation decisions are made in PostgreSQL, not in the app. Clients can only call validated functions for every sensitive change. Domain email on Zoho; app email on Resend (send.getkaamsetu.in). Hosting cost today: ${fill('confirm current monthly ₹; services used are on free tiers')}.</p></section>`,

`<section><h2>Data model and security</h2><div class="cols2"><div><ul>
<li><b>22 forward-only migrations</b>; applied migrations are never edited.</li>
<li><b>RLS on every table</b>, column-level grants, private schema for internal state.</li>
<li><b>Immutable history</b>: audit events, consents, application events, job events and contact disclosures reject UPDATE / DELETE by trigger.</li>
<li><b>Contact details</b> released only after shortlist <i>and</i> the candidate's consent; every release logged and shown to the candidate.</li>
<li><b>Resumes</b> quarantined until a ClamAV scan and structural checks pass; downloads use 60-second signed links.</li></ul></div><div><ul>
<li><b>CSP</b> without 'unsafe-inline' scripts (build-time hashes), Turnstile-ready forms.</li>
<li><b>Auth</b>: 10+ character passwords with mixed case and digits, reauthentication for password change, enumeration-safe messages.</li>
<li><b>Supply chain</b>: every CI action pinned to a commit SHA, Dependabot, npm audit gate, secret scanning with push protection.</li>
<li><b>Backups</b>: encrypted (AES-256) before every migration; restore drill passed into a fresh database.</li></ul></div></div></section>`,

`<section><h2>Matching engine</h2><div class="cols2"><div>
<table><tr><th>Component</th><th>Weight</th><th>How</th></tr>
<tr><td>Skills</td><td>35%</td><td>Required skills full weight, optional half; only confirmed skills count</td></tr>
<tr><td>Location and work mode</td><td>25%</td><td>Area/PIN 100, city 85, district 75, whole state 70; relocation willingness lifts weak matches</td></tr>
<tr><td>Salary</td><td>20%</td><td>Range vs. expectation, annual and monthly normalised</td></tr>
<tr><td>Experience</td><td>15%</td><td>Under-experience penalised, over-experience barely</td></tr>
<tr><td>Freshness</td><td>5%</td><td>Recent postings score higher</td></tr></table></div><div>
<ul><li>Hard filters before ranking: job open, account active, work mode, employment type, location.</li>
<li>Missing data scored neutrally and shown as missing.</li><li>Identity attributes cannot influence scores (tested).</li>
<li>Weights are versioned, admin-only, validated and audited.</li><li>Feed and discovery filter first and score last; results proven identical to the previous version.</li></ul></div></div></section>`,

`<section><h2>Hiring outcomes and the ledger</h2><div class="cols2"><div><h3>Milestone state machine</h3>
<p>offer issued <b class="ar">&gt;</b> accepted / declined / withdrawn <b class="ar">&gt;</b> joined day 1 or no-show <b class="ar">&gt;</b> still working day 15 <b class="ar">&gt;</b> day 30, or left before day 30.</p>
<ul><li>One side reports, the other confirms or disputes.</li><li>No reply in 7 days: confirmed automatically by the worker.</li>
<li>Disputes decided by an admin with a written reason.</li><li>Joining records require the candidate's "joining verification" consent (DPDP).</li></ul></div><div>
<h3>Ledger</h3><p>pending milestone <b class="ar">&gt;</b> payable <b class="ar">&gt;</b> paid / waived / disputed / void, with immutable history. Fee terms in force at offer acceptance are copied onto that hire. Candidates are never a party.</p>
${shot('10-admin-hiring-ledger.png', 'Admin hiring ledger (demo, fees on locally only)')}</div></div></section>`,

`<section><h2>Privacy by design (DPDP Act)</h2><div class="cols2"><ul>
<li>Separate, optional consents: employer discovery, contact sharing, resume reading, joining verification, marketing. No pre-ticked boxes.</li>
<li>Withdrawal takes effect immediately and is audited without personal data.</li>
<li>Access log for candidates: search appearances, invitations, resume opens, contact reveals, joining records, resume reading.</li>
<li>Data minimisation: resumes stop being shared when an application is rejected or withdrawn.</li></ul><ul>
<li>Self-service data export (JSON) and account deletion; a worker scrubs the login identity and files.</li>
<li>Configurable retention periods per data type.</li><li>Analytics are aggregate counts only; QA accounts excluded.</li>
<li>Legal pack v2 (privacy notice, terms, open questions) prepared for a qualified Indian lawyer.</li></ul></div></section>`,

`<section><h2>Quality and operations</h2><div class="cols3">
<div class="card"><h3>Automated tests</h3><p><b>143</b> database and RLS tests (including cross-account attacks), <b>33</b> unit tests, <b>63</b> browser, accessibility and responsive tests, plus real UI journeys on a local Supabase stack with real ClamAV.</p></div>
<div class="card"><h3>Production verification</h3><p>A 26-step live journey runs against the real site after each release: sign-up to hire to day 30 to deletion. Read-only checks verify RLS, grants, private buckets, headers and TLS.</p></div>
<div class="card"><h3>Release discipline</h3><p>Every database change: CI green, drift check, dry run, encrypted backup, apply through one audited workflow, post-apply checks, then the live journey. Typed confirmation and owner approval required.</p></div></div>
<p class="note">Figures from the repository and GitHub Actions runs in December 2026.</p></section>`,

`<section><h2>Roadmap</h2><div class="cols3">
<div class="card"><h3>Next 30 days</h3><ul><li>Mumbai-region employer pilot (15 verified employers)</li><li>Cloudflare security headers</li><li>Lawyer sign-off on the legal pack</li></ul></div>
<div class="card"><h3>Next 3 months</h3><ul><li>Play Store and App Store listings</li><li>Turnstile CAPTCHA in the apps</li><li>GST, invoicing, payment collection; switch hire fees on</li></ul></div>
<div class="card"><h3>Next 12 months</h3><ul><li>More cities (location data already Pan-India)</li><li>Hindi / Marathi interface</li><li>Paid Supabase plan with point-in-time recovery</li><li>${fill('other priorities')}</li></ul></div></div></section>`,

`<section class="cover"><img class="logo" src="${logo}"><div><h1>Thank you</h1><p class="big">Hiring that is accountable to both sides.</p>
<p>www.getkaamsetu.in · support@getkaamsetu.in</p><p>${fill('founder name, phone, email for investors')}</p>
<p class="small">Screens show fictional demo data from a local test system. All product facts are from the live system and its test runs; items marked [FILL IN] are to be completed by the founders.</p></div></section>`,
];

const css = `@page{size:1280px 720px;margin:0}*{box-sizing:border-box}body{margin:0;font-family:'Noto Sans',Arial,sans-serif;color:#191E2B}
section{width:1280px;height:720px;padding:52px 64px;position:relative;overflow:hidden;page-break-after:always;background:#fff}
section::after{content:'KaamSetu';position:absolute;right:40px;bottom:22px;color:#9aa3b5;font-size:13px;font-weight:700}
h1{font-size:64px;margin:6px 0;letter-spacing:-1.5px}h2{font-size:34px;margin:0 0 22px;letter-spacing:-.6px;color:#151D2A}h3{font-size:19px;margin:0 0 8px;color:#19463B}
p,li{font-size:17px;line-height:1.5}.small{font-size:13px;color:#535B6B}.note{font-size:14px;color:#535B6B;position:absolute;bottom:46px;left:64px;right:64px}
.big{font-size:26px;font-weight:700}.eyebrow{color:#D8B475;font-weight:800;letter-spacing:1px;text-transform:uppercase;font-size:15px}
.cover,.divider{background:linear-gradient(135deg,#0B0A33,#151D2A 55%,#123A44);color:#fff;display:flex;align-items:center;gap:56px}
.cover p,.divider p{color:#C9D2E5}.cover .logo{width:240px;height:240px;border-radius:52px}.divider{justify-content:center;flex-direction:column}
.cols2{display:grid;grid-template-columns:1fr 1fr;gap:28px}.cols3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:22px}
.card{background:#F4F7F6;border:1px solid #E1E5EB;border-radius:18px;padding:20px 22px}.card p,.card li{font-size:15.5px}
ul{margin:6px 0;padding-left:22px}.ticks{list-style:none;padding-left:0}.ticks li{position:relative;padding-left:30px}.ticks li::before{content:'';position:absolute;left:4px;top:7px;width:8px;height:14px;border:solid #247257;border-width:0 3px 3px 0;transform:rotate(45deg)}.ar{color:#24584C;padding:0 4px}
.shot{margin:0}.shot img{width:100%;border-radius:12px;border:1px solid #E1E5EB;box-shadow:0 8px 24px rgba(21,29,42,.12)}figcaption{font-size:12.5px;color:#535B6B;margin-top:6px}
.fill{background:#FFE7C2;color:#8A4B00;font-weight:800;padding:1px 6px;border-radius:6px}
table{border-collapse:collapse;width:100%;font-size:15px}th,td{border-bottom:1px solid #E1E5EB;padding:8px 10px;text-align:left;vertical-align:top}th{background:#151D2A;color:#fff}
.flow{display:grid;grid-template-columns:repeat(7,1fr);gap:10px;margin:24px 0 28px}.flow div{background:#E7F2ED;border-radius:14px;padding:16px 12px;font-weight:800;font-size:15px;min-height:130px}
.flow small{display:block;font-weight:500;color:#535B6B;margin-top:8px;font-size:13px}
.arch{display:flex;align-items:center;gap:10px;margin:10px 0 26px}.arch .box{flex:1;background:#F4F7F6;border:2px solid #24584C;border-radius:16px;padding:20px;font-size:15.5px;line-height:1.6;min-height:210px}
.arrow{font-size:12.5px;color:#535B6B;width:90px;text-align:center}`;

const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${slides.join('\n')}</body></html>`;
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.setContent(html, { waitUntil: 'load' });
const out = process.env.OUT ?? 'docs/decks/KaamSetu-Pitch-Deck-2026-12.pdf';
await p.pdf({ path: out, width: '1280px', height: '720px', printBackground: true });
if (process.env.PREVIEW) for (let i = 0; i < slides.length; i++) {
  await p.evaluate((y) => window.scrollTo(0, y), i * 720);
  await p.screenshot({ path: `${process.env.PREVIEW}/slide-${String(i + 1).padStart(2, '0')}.png`, clip: { x: 0, y: i * 720, width: 1280, height: 720 }, fullPage: true });
}
await b.close();
console.log(JSON.stringify({ out, slides: slides.length }));
