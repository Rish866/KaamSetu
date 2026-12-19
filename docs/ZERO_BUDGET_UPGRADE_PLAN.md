# KaamSetu zero-budget upgrade plan

**Status:** Planning baseline; no application code or production data changed by this document.  
**Prepared:** 2026-12-18  
**Product ambition:** one ecosystem with (1) a job marketplace, (2) employer recruitment SaaS, and (3) a managed AI-assisted recruitment service.  
**Initial market:** mixed industries; start with Mumbai Metropolitan Region, Thane and Pune, then expand across India.  
**Commercial constraint:** ₹0 new recurring spend until customer revenue supports it.

## Executive decision

Do not rebuild KaamSetu. Extend the existing Expo/React Native + Supabase + PostgreSQL + GitHub Actions system. The first business objective is to create a repeatable employer-acquisition-to-placement loop, not to add a large collection of AI features.

The first commercial motion is employer-paid recruitment, with free candidate access. Run a small, clearly scoped pilot first. Charge only on written employer-agreed terms after the legal, GST, invoicing and payment-collection checks are closed. Employer subscriptions and paid AI tools come later, after employers have demonstrated recurring usage.

## Repository baseline reviewed

The following is visible in the default branch and supporting documentation as of this plan:

| Area | Existing implementation | Upgrade implication |
|---|---|---|
| App and hosting | Expo / React Native app; GitHub Pages website at getkaamsetu.in | Preserve the existing app and domains |
| Data and security | Supabase Postgres, Auth, private storage, RLS and audited RPCs | Reuse current schema and consent controls |
| Background work | Node workers, GitHub Actions, Supabase Cron and cron-job.org | Extend existing workers; do not add a server |
| Resume pipeline | Private uploads, structural checks, ClamAV worker, PDF/DOCX extraction and keyword skill suggestions | Improve extraction and taxonomy before buying AI APIs |
| Marketplace | Candidate profiles, jobs, applications, interviews, invitations and notifications | Keep job-seeker access free in the launch phase |
| Employer acquisition | Greenhouse / Lever public career-board feeds, vacancy freshness checks, CRM records and introduction drafts | Expand source coverage and improve contact qualification |
| Candidate discovery | Existing 0–100 rule-based score: skills 50, location 20, salary 15, experience 15; hard filters and candidate discovery opt-in | Improve relevance transparently; do not remove consent |
| Hiring and billing | Requirements, placements, stage history, employer-specific fee terms and invoice drafts | Use written terms; fees remain off until approvals |
| Founder operations | Business Operations dashboard, task queue, review/approval controls, videos and Needs action queue | Make this the operating cockpit |

### Important status distinctions

- scripts/workers/sourcing.mjs currently supports Greenhouse and Lever public feeds and filters location names against a hard-coded Mumbai/Thane/Pune-area list. The starter feed registry documented in KAAMSETU_AUTOMATION_PROGRESS.md includes Guidepoint, Paytm, Meesho and Coupa. This is a useful local pilot, not nationwide, all-industry coverage.
- src/components/EmployerSourcing.tsx supports feed management, vacancy intake, freshness views and draft preparation. A feed vacancy is not the same as a verified HR decision-maker.
- supabase/migrations/202612130001_reply_only_mail.sql deliberately disables automated Zoho sending. The current documented workflow is owner-reviewed one-to-one sending from Zoho, followed by Mark as sent and reply tracking. Do not reverse this safety decision or repurpose Resend transactional email for cold outreach.
- Candidate matching is explainable, deterministic scoring, not a generative AI model. Resume extraction uses the local keyword-v1 skill suggestion path.
- docs/AUDIT.md was last updated 2026-12-01, while KAAMSETU_AUTOMATION_PROGRESS.md records later December work. Reconcile evidence before treating an item as production-ready.
- docs/LAUNCH_READINESS.md still identifies lawyer approval of privacy, terms and consent text as a launch blocker, and fee activation requires CA/legal checks, GST/invoice format and written employer terms.
- The latest recorded PR history includes the hiring journey, founder Needs action queue and mail reply-only controls. Open dependency update PRs are separate maintenance work and are not part of this product plan.

## Product architecture: three products, one platform

1. **KaamSetu Jobs** — candidate and employer marketplace, applications, interviews and verified jobs.
2. **KaamSetu Recruit** — managed recruitment service operated by the founder using employer requirements, candidate matching, consent and placement tracking.
3. **KaamSetu AI** — employer-facing screening, match explanations, interview kits and hiring workflow assistance.
4. **KaamSetu Agents** — internal automation for vacancy discovery, company research, CRM preparation, follow-up reminders, content production and reporting.

All four share the current candidate, employer, job and placement records. Do not create a second candidate database or a separate CRM.

## Phase 0 — establish the true production baseline

**Priority: P0 · No schema changes**

Before product changes, complete a read-only reconciliation:

1. In the existing Production database workflow, inspect status, applied migrations and schema version. Run a dry-run only; do not click Apply.
2. Check the latest scheduled worker runs and sourcing heartbeat. Confirm that current feeds are being scanned and that fresh openings are reaching Admin → Business Operations → Sourcing.
3. Check Admin → Business Operations → Needs action for feed failures, stale openings, unanswered employer replies, consent decisions, failed tasks and hires ready for invoice.
4. Verify the current release commit and website build against main; confirm the current production feature set before claiming that a merged migration is live.
5. Reconcile docs/AUDIT.md, docs/LAUNCH_READINESS.md and KAAMSETU_AUTOMATION_PROGRESS.md using dated CI, production and owner evidence.
6. Keep the owner-approved live mailbox reply test on hold until the owner explicitly approves the controlled test.
7. Close the lawyer's review of the legal pack before public recruitment expansion or fee activation.

**Exit criteria:** a dated baseline stating what is merged, deployed, production-tested, blocked and awaiting an owner action. No production writes.

## Phase 1 — employer acquisition engine

**Priority: P1 · First revenue work · Reuse existing Supabase and workers**

### 1A. Broaden vacancy discovery safely

- Keep Greenhouse and Lever as the first supported providers.
- Convert the hard-coded geography matcher in scripts/workers/sourcing.mjs into a configurable, tested location policy. Support Mumbai/MMR, Thane, Pune, other Indian cities and remote roles, with an explicit pilot geography setting.
- Build a mixed-industry employer feed registry. Classify employers and openings into a controlled taxonomy: manufacturing/industrial, logistics/warehouse, sales/business development, retail/hospitality, IT/BPO, finance/accounts, healthcare, construction/trades and other.
- Add another ATS connector only after its official public API/feed, terms, rate limits, attribution requirements and data fields have been checked. Candidate connectors to evaluate—not commitments—include Ashby and SmartRecruiters public career-board interfaces.
- Keep source URL, provider, source observation time, posting date, location and last-seen/closed state for each opening. Deduplicate by provider + external job ID and retain the previous good snapshot after incomplete fetches.
- Use only public employer career feeds or employer-authorised vacancy submissions. Do not scrape LinkedIn, Naukri, Indeed, gated sites or private candidate databases. No CAPTCHA bypass, account automation or bulk extraction.

### 1B. Find a legitimate employer contact

The present flow needs a published business email and a public HTTPS source before it creates an introduction draft. Extend the workflow to record:

- employer and official website;
- vacancy and original source;
- published recruitment / careers / HR contact channel;
- contact type (published hiring inbox, general business inbox, or official contact form);
- exact public source URL and date checked;
- verification state and last re-check;
- contact role/name only when explicitly published for business contact;
- opt-out, bounce and contact-history state.

Do not infer or generate personal email addresses. Do not buy lists or scrape personal phone numbers. If an employer provides no public business contact, save the company and careers URL for manual research or an official contact form; do not invent an address.

### 1C. Improve the acquisition workflow

- Rank employer leads by fresh active vacancy, local relevance, multiple openings, contact-source quality and prior CRM response. Keep the reasons visible.
- Prepare one concise, vacancy-specific introduction draft. The founder reviews and sends it individually through an approved channel.
- Maintain suppression for opt-outs and bounces. Stop follow-ups after a reply. Avoid repetitive or bulk outreach.
- Add clear statuses: discovered → vacancy verified → contact verified → draft ready → owner contacted → replied → meeting → employer permission → job published → requirement open.
- Add a one-click source and contact evidence view, next action, owner and due date to the Needs action queue.
- Use official contact forms where available and record that the message was submitted manually; do not automate form submission without explicit permission and terms review.

**P1 success measures:** feed scan success, fresh valid openings, unique employers, contact-source coverage, verified contacts, drafts reviewed, messages manually sent, replies, meetings, employer permissions, published jobs and cost per qualified employer. Do not count a scraped or unverified company as an acquired employer.

## Phase 2 — candidate acquisition and matching quality

**Priority: P2 · Improve the existing marketplace**

- Keep candidate profiles private by default and respect discovery opt-in and per-opening consent.
- Improve resume parsing from keyword-v1 with better PDF/DOCX cleanup, skill aliases, abbreviations, multilingual skill terms and confidence indicators. Preserve a user-review step; never silently overwrite a candidate's profile.
- Extend the explainable score to consider required vs preferred skills, seniority, role family, experience range, salary period, location/commute or relocation, notice period, shift, work mode and employment type.
- Make hard eligibility filters separate from ranking. Explain every score and allow the recruiter to see missing information rather than treating missing data as a negative trait.
- Add tests for score stability, duplicate skills, synonyms, salary-period conversions, remote/location cases, missing data and ranking fairness. Do not use protected or sensitive personal traits as ranking factors.
- Add candidate referrals with explicit consent and source attribution. Do not import external resumes or contact details without a lawful basis and candidate permission.
- Keep candidate access and applications free at launch.

**P2 success measures:** profile completion, opted-in discoverable candidates, resume parse review rate, match-to-shortlist rate, shortlist-to-interview rate, candidate withdrawal/consent rates and placement outcomes.

## Phase 3 — recruitment SaaS and managed service

**Priority: P3 · Monetise only after pilot proof**

### Employer SaaS

Build on existing employer dashboard and hiring pipeline:

- hiring requirement intake with must-have / nice-to-have criteria;
- explainable shortlist and candidate comparison;
- interview scheduling and structured scorecards;
- candidate feedback and status SLAs;
- hiring funnel and source analytics;
- employer team roles and activity history;
- exportable hiring report.

Do not build a parallel ATS. Use the existing jobs, applications, interviews, requirements and placements.

### Managed recruitment

The founder operates a concierge service using the same records:

1. agree the role, budget, service scope and fee in writing;
2. verify that the vacancy is real and still open;
3. shortlist candidates who have opted into discovery;
4. request and record candidate consent before identity/contact disclosure;
5. coordinate interviews and feedback;
6. record offer, joining and retention milestones;
7. prepare an invoice draft only under the employer's saved written terms.

Start with a small number of roles that can be served well. Do not promise guaranteed hiring or a replacement beyond the signed terms.

### Monetisation sequence

1. Free, time-limited pilot for a small number of employers, with a written scope and measurable outcomes.
2. Employer-agreed success fee per completed placement, only after legal/CA approval, GST and invoice format, payment collection and replacement terms are settled.
3. Monthly employer subscription only when recurring hiring activity justifies it.
4. Paid screening / interview automation add-ons after they have measurable value.

Do not hard-code GoodSpace's 8.33% fee as KaamSetu's price. Existing employer-specific terms must remain explicit; no fee by default.

## Phase 4 — AI assistance without new API bills

**Priority: P4 · Only after P1/P2 quality is proven**

Zero-budget means no paid AI API or new server at the beginning. It does not mean pretending that a rules engine is a large language model.

- First deliver reliable deterministic capabilities: skill taxonomy, resume extraction, job parsing, rule-based screening, explainable ranking, interview kits and recruiter summaries.
- Keep model integration behind a provider interface so a free/local model can be evaluated without changing the product schema.
- Prototype optional local inference on the founder's own computer only; it is not a production dependency and stops when the computer is off.
- Evaluate small open-source models and local embeddings for resume/job understanding only after checking licence, device requirements, latency, accuracy and Indian-language quality.
- Do not depend on free hosted inference quotas for critical hiring workflows. Do not send candidate personal data to an external model without a documented purpose, privacy review, appropriate consent/contract and a data-minimisation plan.
- AI voice interviews, automatic calling and automated decisions are later experiments. Start with candidate-approved scheduled screening, clear disclosure, human review and accessible non-voice alternatives.

## Phase 5 — distribution and content

**Priority: P5 · Reuse existing content/video pipeline**

- Continue generating job-specific English, Hindi and Hinglish assets from employer-confirmed facts.
- Publish manually until platform credentials, permissions, terms and account ownership have been verified. Do not auto-publish by default.
- Every job post should link to the exact job, carry a tracked referral code and be measured by completed applications—not views alone.
- Build organic distribution through employer sharing, candidate referrals, local business associations, industrial clusters, colleges and training partners. Record source and outcomes.
- Do not buy ads, followers, scraped contact lists or paid lead databases.

## Zero-budget operating rules

- No new hosting, paid AI API, paid CRM, paid scraping service or paid automation service in the initial phase.
- Reuse the current Supabase project, GitHub Actions, Supabase Cron, cron-job.org, Node workers and private storage; monitor free-tier quotas and scheduled-run limits.
- Do not assume a free tier is unlimited or suitable for production. If a limit is reached, pause or reduce workload rather than silently adding a paid dependency.
- Do not use Zoho Mail for automated or bulk outreach. Its current connection is reply-tracking only; owner-reviewed individual correspondence remains the documented path.
- Keep Resend for the app's transactional messages only; do not repurpose it for unsolicited employer marketing.
- No production migration, secret change, domain/DNS change, external account connection, email send or public post without the owner's explicit approval.
- All code changes go through a feature branch, tests and a reviewable pull request. Never push product changes directly to main.
- Keep service-role keys, OAuth credentials and candidate data out of source control, logs, PRs and chat.

## Initial 30-day execution sequence

This is a work sequence, not a promise of results.

| Week | Work | Deliverable |
|---|---|---|
| 1 | Phase 0 read-only production and documentation reconciliation | Signed-off baseline and blocker list |
| 1–2 | Audit and improve feed coverage, configurable geography, source quality and deduplication | Tested employer sourcing specification and first safe connector improvements |
| 2 | Employer contact evidence and CRM status audit | Verified-contact workflow and draft quality checklist |
| 2–3 | Run a founder-reviewed employer outreach pilot | Measured employer conversations and requirements |
| 3–4 | Improve matching taxonomy and candidate funnel analytics | Better explainable shortlists and funnel report |
| 4 | Review pilot economics and legal/CA readiness | Decision on first paid pilot terms; no automatic fee activation |

### First operating targets

Use these as internal targets to learn, not external claims:

- 50 unique employers researched from legitimate public sources;
- 30 fresh, source-verified openings;
- 20 employer contacts with a traceable public source;
- 10 personalised introductions reviewed by the founder;
- 5 employer conversations targeted;
- 2 employers invited into a tightly scoped pilot;
- at least one role taken through a complete consent-based shortlist and interview workflow.

If the data quality is poor, reduce volume and fix quality before scaling.

## Release and approval gates

Every implementation PR must include:
- files and database objects changed;
- threat/privacy impact and data retention;
- unit, database/RLS, worker and UI tests appropriate to the change;
- free-tier/resource impact;
- rollback instructions;
- evidence separating local/CI tested, merged, deployed and production tested.

The first implementation should be **documentation and read-only verification only**. No schema migration is required to begin Phase 0 or the manual employer acquisition pilot.

## Repository references

- [Background worker](../scripts/workers/run.mjs)
- [Employer sourcing worker](../scripts/workers/sourcing.mjs)
- [Employer sourcing UI](../src/components/EmployerSourcing.tsx)
- [Business Operations screen](../src/app/admin/operations.tsx)
- [Reply-only Zoho migration](../supabase/migrations/202612130001_reply_only_mail.sql)
- [Needs action queue migration](../supabase/migrations/202612180001_needs_action.sql)
- [Founder dashboard guide](../business-ops/START_HERE.md)
- [Automation progress and later phase evidence](../KAAMSETU_AUTOMATION_PROGRESS.md)
- [Launch readiness and legal/fee blockers](./LAUNCH_READINESS.md)
- [Security model and known gaps](./SECURITY.md)
