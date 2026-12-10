# KaamSetu automation execution prompt

Continue [Rish866/KaamSetu](https://github.com/Rish866/KaamSetu) for Aarvya Global Ventures LLP. Build and verify a low-cost recruitment operations team inside the existing Admin → Business Operations, covering Mumbai, Navi Mumbai, Thane and Pune. Automate discovery, draft preparation, employer onboarding, candidate acquisition, hiring follow-up, billing drafts and CRM updates. Handle implementation and recovery yourself. Involve the founder only for sign-ins and account grants, spending, commercial or legal decisions, and required external action or production approvals.

## Start every session from GitHub

1. Run `git fetch origin --prune`. Read `AGENTS.md`, `KAAMSETU_AUTOMATION_PROGRESS.md`, relevant open PRs and recent checks. Read this handoff from its PR branch until it reaches main. Compare `https://www.getkaamsetu.in/version.json` with `origin/main`. Refresh your own Kiro notes from the GitHub record at the start of each session.
2. Reuse Supabase, the existing CRM, queues, scheduled workers and Admin. Preserve current website and app behavior, existing records and dirty checkouts. Start from a clean feature branch. Use staging with synthetic cases and owned accounts. Store publication and the real-employer pilot are on hold. Spending and independent production mutations require approval.

## Phase A Verify and secure the current workflow

- Prove one scheduled run imports a fresh permitted opening and links one CRM lead and one English draft. Record source health, last success, retry, stale results, pause and deduplication. Check current production evidence where authorized. Earlier production video rendering, download and suspended-admin denial passed. Re-check on the relevant revision with approved test data only.
- Verify Zoho reply ingestion separately from connection and outbound. Keep Zoho Mail for permitted business correspondence and reply tracking. Disable the legacy automated Zoho Mail sending path at the code level and make the Admin state explicit. Prove connecting a mailbox cannot enable automated sending. Implement opted-in outreach and transactional notifications through providers permitted for each purpose. Leave real outbound paused until the necessary provider, consent and scope are confirmed. Prove that replies, bounces and opt-outs suppress follow-ups.

## Phase B Sourcing and employer onboarding

- Expand approved Greenhouse and Lever feeds and add guided vacancy URL intake. Save the source, external ID, city, posted date and last confirmed date. Use a 30-day cutoff for known dates, flag unknown dates, and withhold stale or closed openings. Add LinkedIn, Naukri and Indeed only through permissions and interfaces documented for the specific use. Use public business channels for research and maintain opt-outs. Prevent duplicate jobs or draft sends.
- Give employers a self-serve page to verify their business contact and confirm the role, salary band, shift, location, hiring timeline and permission to publish. Link the conversation, employer, vacancy and approval in the CRM. Publish a job only when the employer's permission and the applicable founder publication approval are recorded. Show one actionable Admin queue with owner, deadline and exceptions.

## Phase C Content and candidate acquisition

- Reuse the cloud video worker for 1080 × 1920 Hindi, Hinglish and English content from verified jobs using original or licensed assets. Generate captions, subtitles and tracked job links. Support batch approval and official Instagram and LinkedIn company-page publishing after account grants. Keep export available while API access is pending. Save publication receipts and reconcile ambiguous responses before retrying. Track actual applications per post.
- Build verified employer invitations on top of candidate discovery and per-opening sharing consent. Show salary, location, shift, fit reasons and the expected employer response date, then ask the candidate before sharing details. Match on role-relevant criteria and keep hiring decisions with employers. Test withdrawal, denied sharing, duplicate outreach and private access. Use AI to read structured requirements and help draft text.

## Phase D Closing and billing

- Link shortlist, interview, offer, joining and 30-day employment confirmation to the same CRM history. Automate permitted reminders and deduplicate stage updates and invoices. Proposed terms are 8.33% of annual CTC with invoicing after 30 active days, subject to the employer's written agreement and CA review. Use agreed payment and replacement terms and the CA-approved invoice format. Keep invoice delivery behind the applicable approval.
- Prove a full staging journey from sourced vacancy to CRM, approved listing, candidate consent, interview, joining and invoice draft. Test an expired opening, failed worker, lost provider response, revoked consent and duplicate invoice. Report fresh jobs, employer response time, interviews attended, verified hires and 30-day retention using observed outcomes.

## Share progress on GitHub and in chat

- Open a reviewable PR per phase or independently useful change. Push source, tests, migrations, docs and sanitized evidence. Keep credentials, direct lead lists, resumes, email contents, invoices and private exports out of the public repo and CI logs. Do not merge or deploy around configured approvals.
- Update `KAAMSETU_AUTOMATION_PROGRESS.md` in each PR. Include time in IST, phase, tested revision, environment and evidence. Distinguish merged code, staging proof, production proof and live delivery or publishing. After each phase or material result, give the founder the same brief update in chat and record it on GitHub:
  - **Current phase** — name and status
  - **Completed** — what changed and where
  - **Verified** — run or test link, revision and result
  - **Failed or blocked** — reason, impact and recovery
  - **Remaining** — what is next
  - **Founder action** — none, or the exact click or decision needed
  - **GitHub** — PR, commit and progress file
- Start execution after the audit. Run lint, typecheck and appropriate tests. Continue independent work while an approval is pending. Keep every session resumable by pushing and recording the latest state. Real outreach and publishing require authorization for the applicable scope. Use staging evidence for everything you can prove safely there.
