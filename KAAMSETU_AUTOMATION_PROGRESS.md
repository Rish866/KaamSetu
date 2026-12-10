# KaamSetu automation progress

## Current shared status 9 December 2026 IST

**Current phase:** Phase C in the [Kiro execution handoff](docs/KIRO_AUTOMATION_HANDOFF.md), staging only. Phase B is merged and in production (see below). Phase A is merged and verified in production except live vacancy import and live reply capture. The first three sourcing and closing feature slices are merged. The history below records earlier milestones.

| Area | Verified status and remaining work |
| --- | --- |
| Website and workers | Main and the live website matched `59897e15a075`. The [native scheduled run](https://github.com/Rish866/KaamSetu/actions/runs/48232556937) completed on that SHA. Its aggregate log confirms worker execution. It does not show a sourcing or mail outcome. Verify the current private Admin state separately. |
| Dashboard and media | Supabase Admin Operations, its queue and private media are merged. An [earlier production run](https://github.com/Rish866/KaamSetu/actions/runs/48017733866) proved queue → render → download and denied new access after admin suspension. Local social adapters have simulated tests. Current-release media verification and live scheduled social publishing remain separate checks. |
| Employer sourcing | [PR #49](https://github.com/Rish866/KaamSetu/pull/49) merged daily Greenhouse and Lever discovery, source health and draft-to-CRM linkage. Current private feed results were not inspected in this audit. Broader authorized coverage, employer intake and posting permission remain to be connected. |
| Mail and CRM | [PR #50](https://github.com/Rish866/KaamSetu/pull/50) and [PR #52](https://github.com/Rish866/KaamSetu/pull/52) added CRM history and Admin Zoho connection. The founder reported connecting Zoho. Live connection, sending state and reply ingestion were not independently verified. Codex did not enable sending or approve or send drafts. The legacy automated Zoho Mail path conflicts with the [Zoho Mail usage policy](https://www.zoho.com/mail/help/usage-policy.html). Fix the default at the code level and use permitted providers for each outbound purpose. |
| Candidates and billing | [PR #51](https://github.com/Rish866/KaamSetu/pull/51) merged matching, per-opening consent, placement stages, fee terms and invoice drafts. A current-release journey from discovery to invoice has not been verified. The founder is handling CA and privacy lawyer review. |
| GitHub and DNS | Dependabot alerts are enabled. Main requires a PR and six strict checks. The owner is reviewer for workflows that use the `production` environment. The approved GoDaddy update was saved and the .in registry delegates to the assigned Cloudflare servers. Before the switch, all 20 service records matched. HTTPS and Zoho MX still resolved after the change. Public caches still showed mixed delegation during the checks. Web records remain DNS-only. |
| Founder scope | Play Store, App Store and the real-employer pilot are deferred. Fee and replacement terms are subject to written employer agreement. Use owned test accounts and staging fixtures for further proof. |

Fetch GitHub before resuming in either tool. Update this file, phase PRs and evidence after meaningful progress. The older local Cloudflare Worker prototype and unpushed migration are superseded by the merged Supabase path. They remain in the original checkout and are not part of this handoff. The public repository holds project code and sanitized evidence. Keep private leads, adviser correspondence, CRM exports and credentials outside it.

## Phase C — content and candidate acquisition (Kiro, started 10 Dec 2026 IST; staging only)

### [PR #56](https://github.com/Rish866/KaamSetu/pull/56) (stacked on PR #55) — job Reels, captions, tracked links and applications per post
- Migration `202612150001_job_content.sql`: `private.ops_campaigns` (one per job, language and channel; own 8-character code; caption with the tracked link; receipt) and `private.ops_campaign_applications`; admin `ops_content_state` / `ops_content_action` (prepare, approve in batches, withhold, record-post, retire); candidate `record_campaign_application`.
- Scripts come only from the employer-confirmed listing (title, area and city, salary in ₹ with lakh for annual, shift), in English, Hindi and Hinglish. The existing cloud video worker renders 1080 × 1920 video with subtitles, thumbnail and caption; campaign status follows its video task, including approvals from Review.
- Posting: Instagram and LinkedIn company-page APIs need account grants and app review, so posting is manual. The founder records the post link as the receipt. Duplicate links across videos are refused, and replacing a link needs an explicit Correct.
- Applications per post: the browser keeps the code through sign-in (`src/lib/attribution.ts`, local storage only). After a real application to that job, made after the visit and within 30 days, it is counted once. No clicks or visits are tracked.
- Admin → Business Operations → **Content**; candidate home "Continue to the job you opened".
- Staging proof: `tests/db/content.test.mjs` (6 tests: access, scripts per language incl. annual lakh and no empty shift line, render success/failure and retry, batch approval, approval from Review, receipts, attribution rules, closed job, withhold/retire), `tests/unit/attribution.test.ts`, and a live-stack spec (signed-out tracked link → sign-up → Open job → apply → counted for that post).
- Local results: lint, typecheck, unit 41, workers 10, db 179, web build, browser 66.
- **Refresh, 11 Dec 2026:** PR #56 now targets `main`. `main` (`ee1ea09`, the #55 merge) was merged into the branch with no conflicts. The live content spec now runs the **real cloud video worker** (`scripts/workers/run.mjs --task ops`, FFmpeg + eSpeak NG installed in the CI local-stack job from the same Ubuntu packages as the scheduled workers) on an employer-approved published listing. It checks the 1080 × 1920 render and the four stored files (video, subtitles, thumbnail, caption), then Admin batch approval and the manual post receipt. After that: signed-out tracked link → sign-up → Open job → apply → counted once; the browser forgets the code. A duplicate callback, a job mismatch and an expired visit add nothing, and the closed job blocks new content and shows "Job closed".
<<<<<<< HEAD
- Not done yet in Phase C: social API publishing (needs the founder's account grants).

### [PR #57](https://github.com/Rish866/KaamSetu/pull/57) (linked to PR #56) — verified employer invitations
- Migration `202612160001_verified_invitations.sql` on top of the existing marketplace invitations (unchanged): `private.invitation_details` (shift, response days and date, fit reasons, per-opening contact consent, withdrawal, reminder and overdue markers) and `private.invitation_events`. New functions: `invite_candidate_verified`, `respond_verified_invitation`, `withdraw_invitation`, `company_job_invitations`, `invitation_contact`, the service-only `invitation_reminders_run` (called by the ops worker) and the admin `ops_invitation_state`. `my_invitations` gains location, work mode, shift, fit, response promise, consent and open state. Reminder emails are optional mail.
- UI: Employer → Discover invite dialog asks for the shift and response days and lists the invitations for the job (name after acceptance, contact only with per-opening consent). Candidate → Applications shows the facts, the "also share my phone and email" choice, and Withdraw. Admin → Business Operations → Invitations shows the CRM history without candidate identity.
- Staging proof: `tests/db/verified-invitations.test.mjs` (6 tests) covers opted-in only, the shift and response-day rules, duplicate invitations, two employers unable to reach each other's records, candidates unable to use employer functions, profile-but-not-contact consent, contact with consent (logged), withdrawal stopping both, decline sharing nothing, closed and stale jobs, one reminder and one overdue notice mirrored into the CRM, the employer clearing overdue by deciding, and unchanged marketplace invitations. A live-stack spec runs the candidate and employer screens: facts shown → accept with contact sharing → employer reveals contact → withdraw → employer sees Withdrawn, with no name or contact.
- Local results: lint, typecheck, unit 41, workers 10, db 185, web build, browser 66.
- **Staging passed on `c10c77b`:** [CI 48585044018](https://github.com/Rish866/KaamSetu/actions/runs/48585044018), all 7 jobs green. The live-stack job ran the verified invitation spec and the real-worker content spec; 43 live specs passed. The real-Postgres job ran the 6 invitation tests. Not merged and not in production.
=======
- **Staging passed on `bef5b6a`:** [CI 48583442490](https://github.com/Rish866/KaamSetu/actions/runs/48583442490), all 7 jobs green. The live-stack job ran `content: render with the real worker, approve, record the post, then a tracked link leads to one counted application` in 16.3 s; 42 live specs passed. Not merged and not in production.
- Not done yet in Phase C: verified-employer invitations driven by candidate consent (next slice), and any social API publishing (needs the founder's account grants).
>>>>>>> feat/phase-c-job-content

## Phase B — sourcing and employer onboarding (Kiro, started 10 Dec 2026 16:25 IST)

### Phase A production result (recorded by Codex, 10 Dec 2026)
- Dry-run [48289768595](https://github.com/Rish866/KaamSetu/actions/runs/48289768595) on `ce986f3` planned only `202612130001`; apply [48290317757](https://github.com/Rish866/KaamSetu/actions/runs/48290317757) verified the encrypted backup, applied it and passed the production checks. PR #54 merged; [Pages](https://github.com/Rish866/KaamSetu/actions/runs/48528015021) serves `11d5bed`.
- First production worker on `11d5bed` ([48528337093](https://github.com/Rish866/KaamSetu/actions/runs/48528337093)): `sourcing_feeds_due=0, mail_connected=1, mail_watching=0, mail_inbox_checked=1, mail_sending_disabled=1`. **Verified in production:** Zoho connected, inbox check runs, automated sending disabled. **Not yet verified in production:** a fresh vacancy import on the new counters (no feed was due) and a real reply captured in the CRM (no contact marked as sent yet).

### [PR #55](https://github.com/Rish866/KaamSetu/pull/55) — permitted feeds, vacancy intake, employer permission and approved listings
- Migration `202612140001_employer_onboarding.sql`, generated by `scripts/sqlgen/build-onboarding.py` (ops_sourcing_action is a patched copy of 202612090003).
- **Feeds:** +6 public boards that listed openings in our cities on 10 Dec 2026 (checked with the free public APIs from the build sandbox): Zeta 10, Mindtickle 15 (Lever); Druva 5, Rubrik 4, Databricks 11, Groww 1 (Greenhouse). Total 10 feeds.
- **Vacancy intake:** Greenhouse/Lever job links are confirmed by the worker from the public feed (status waiting / imported / not found / retrying, deduplicated); hand-added vacancies from the employer's own page (refuses LinkedIn, Naukri, Indeed, Glassdoor, foundit, Shine; covered cities only; no future dates; same page = one vacancy; re-check and close).
- **Employer verification and permission:** Listings → Ask an employer prepares an English email with a 14-day private link (stored as SHA-256 only) that the founder sends from Zoho to the published business address. Public page `/confirm-listing` + Edge Function `listing-confirm` (service role, no anon database access): the employer confirms company, registered name, role, city/area, salary, shift, work mode, type, vacancies, hire-by date, skills, description, and who gives permission (work email at the same domain), or declines with optional opt-out.
- **Approved listing:** Approve and publish needs the employer's permission and the founder's click; creates or reuses a verified company with a domain verification record, publishes the job, invites the permission giver (the first member of such a company becomes owner), marks the lead onboarded. Every step is in the CRM history (new kinds listing-link, permission, declined, published).
- **Verification tightened (review of 10 Dec 2026, before any production apply):** the link is treated as proof of access to the link only. The consenting work email (own address at the business domain, or exactly the written-to address for personal mail domains) must be verified by that person signing in to a verified employer account (`verify_listing_email`). Publishing requires that verification plus the founder's explicit authority check and note; personal mail domains never get domain verification or company matching and need a GSTIN or CIN. The "first member becomes owner" trigger is removed: publication creates one owner invitation bound to the verified user and email (`private.ops_owner_invitations`, one pending per company), accepted only by that user through `accept_listing_ownership` with the company row locked. Ordinary invitations never create owners. Tests cover forwarded links, the business inbox and a colleague trying to verify, unverified and candidate accounts, concurrent acceptance (parallel on the real-Postgres CI job, sequential on PGlite), forwarded invitation ids and owner reuse.
- **Queue:** Needs action shows owner, deadline and exceptions (reminder due after 3 days, expired after 14, decision overdue after 2). Reminders are prepared drafts with a new link; nothing is sent automatically.
- **Staging proof (`tests/db/onboarding.test.mjs`, real sourcing worker on all migrations, synthetic data):** job link intake → worker import (Bengaluru reported not found) → duplicate link returns the same opening → two openings, one deduplicated lead → English draft → manual send + synced reply → permission link → reminder replaces the link (old token invalid, one listing) → employer validation errors (no permission, other domain, short description, salary order, missing shift, far date) → confirm → replay refused → non-admin cannot publish → publish → job `published` and public, company `approved` with domain verification, invitation pending, lead onboarded, full CRM history → employer signs up and becomes owner; a second member stays recruiter → second listing reuses the company → withhold → decline with opt-out blocks links and outreach → expired link refused → reminder flagged after 3 days. Plus `tests/unit/listing-confirm.test.ts`, `e2e/confirm-listing.spec.ts` (form, decline, bad link, axe, robots) and a live-stack spec for the Admin listing flow.
- Local results after the verification changes: lint, typecheck, unit 39, workers 10, db 173, web build (27 CSP pages), browser 66.
- **CI on `af69190`** ([run 48543262755](https://github.com/Rish866/KaamSetu/actions/runs/48543262755)): all 7 jobs green after one re-run. The first attempt failed in the existing `tests/db/workflow.test.mjs` job-history test, whose `order by created_at, id` tiebreak uses a random uuid when two events share a timestamp. That test is unrelated to this PR; it is recorded here as a known flake. The real-Postgres job ran the onboarding tests with parallel ownership acceptance (`KAAMSETU_PG_URL` set).
- **Staging: new employer through the normal sign-up** (CI [48556047338](https://github.com/Rish866/KaamSetu/actions/runs/48556047338) on `8a7cfb6`, local Supabase stack with GoTrue email confirmation on, Mailpit and the Edge runtime; `e2e/live/operations.spec.ts` "a new employer confirms through the link…", passed in 6.4 s): the real `/confirm-listing` page and the locally served `listing-confirm` function → permission recorded unverified → "Sign in or create an employer account" → normal sign-up → GoTrue confirmation email opened from Mailpit → sign-in → "Yes, I gave this permission" → `verified_user_id` = that profile → founder publishes with an authority note → "Accept company ownership" → that user is the only owner of an approved company with a public job. `8a7cfb6` changes only the live spec and adds `http://localhost:4173` (the local test site) to the function's CORS list; the migration is identical to `4eefa5d`.
- **Read-only production dry-run: passed** on `bfd2063` ([run 48562172626](https://github.com/Rish866/KaamSetu/actions/runs/48562172626), approved by the owner, 10 Dec 2026 19:27 IST). The ref was `feat/phase-b-employer-onboarding @ bfd20630969d`, action `dry-run`. The only planned migration was `202612140001_employer_onboarding.sql`. The pre-flight data checks, production server version check and dry run passed. Backup, apply, catalog checks and function deploy were skipped as expected. Warnings: the Supabase CLI notes that `--linked` is deprecated (use `--remote` in v4), and GitHub notes that actions targeting Node.js 20 run on Node.js 24. Neither affects the result. Earlier dry-runs on `44e53cb`, `af69190` and `4eefa5d` were cancelled without running.
- **Verified in production (Codex handoff on PR #55, 10 Dec 2026):** [apply 48567183791](https://github.com/Rish866/KaamSetu/actions/runs/48567183791) on `bfd2063` verified encrypted backup artifact 16420135191, repeated the dry-run, applied `202612140001_employer_onboarding.sql` and passed the catalog checks. [Functions deploy 48575379177](https://github.com/Rish866/KaamSetu/actions/runs/48575379177) on `d4f712e` deployed `listing-confirm` and redeployed `unsubscribe` and `zoho-connect` with unchanged source. Both existing functions returned their earlier responses; `listing-confirm` accepted the browser preflight and returned the expected 404 for an unused synthetic token. PR #55 merged at `ee1ea09`; [Pages 48575693044](https://github.com/Rish866/KaamSetu/actions/runs/48575693044) serves `ee1ea09`, and `/confirm-listing` returns HTTP 200. No real employer request, listing or email was created, so the real-employer journey is proven only in staging.
- **Production:** applied, functions deployed and merged (above). Real employer use stays on hold with the pilot.
- **Limits:** LinkedIn, Naukri and Indeed: no free, documented interface for this use, so they are refused as sources rather than scraped. Social publishing is Phase C.

## Phase A — verify and secure the current workflow (Kiro, started 9 Dec 2026 16:30 IST)

Status legend: **merged** = on main; **staging** = proven on the CI local Supabase stack / PGlite harness with synthetic data (there is no hosted staging project); **production** = observed on zrexqtzhdkkupyxmfqxd.

### Baseline audit (9 Dec 2026 16:30 IST, revision `59897e15a075`)
- `origin/main` = live `version.json` = `59897e15a075`. Open PRs: #53 (this handoff, checks green), Dependabot #37, #41, #42. Dependabot alert details return HTTP 403 to the agent token; the owner can see the four advisories.
- Main protection: 6 strict required checks, 0 required reviews, admins included. Environment `production` has required reviewers, so every `production-database` and `live-journey` run now waits for the owner's **Approve and deploy**. `workers.yml` does not use that environment.
- Scheduled workers: 65 runs between 8 Dec 19:40 UTC and 9 Dec 10:45 UTC, 64 green. The single failure ([run 48266432420](https://github.com/Rish866/KaamSetu/actions/runs/48266432420)) was the `resumes` task receiving an HTML error page from upstream; the next run passed. None of these runs logged a sourcing or mail counter, and none logged `mail_sent`: the counters were only written on activity (feeds are scanned once a day; the mail worker had no emailed contacts). This PR adds heartbeat counters so every run shows the outcome.
- Earlier production evidence still stands: first sourcing scan on 8 Dec found 26 openings in 3 of 4 feeds (Paytm retried); live journey 26/26 on `59897e15a075`.

### [PR #54](https://github.com/Rish866/KaamSetu/pull/54) — reply-only Zoho Mail and proof of the sourcing → CRM → draft path
- Migration `202612130001_reply_only_mail.sql`: `sending_enabled` and `auto_followups` forced false with a check constraint and a trigger that returns a plain message; `ops_mail_claim()` returns no rows; `ops_mail_sent()` refuses; drafts left in `sending` return to `approved`; `ops_mail_state()` reports `mode: reply-tracking`, `automated_sending: false` and the number of watched contacts.
- `scripts/workers/mail.mjs`: the Zoho send step is removed. Each run signs in, records `mail_connected`, `mail_watching`, `mail_inbox_checked`, `mail_sending_disabled`, and syncs replies/bounces/opt-outs only for contacts marked as sent.
- `scripts/workers/sourcing.mjs`: heartbeat `sourcing_feeds_due` every run, plus `sourcing_openings_dated_30d`.
- Admin → Email & CRM: "Automated sending off", no Start sending or automatic follow-ups; follow-up timing remains. Connect form asks only for `ZohoMail.messages.READ,ZohoMail.accounts.READ`. Review → Approved drafts tells the founder to send from Zoho and press Mark as sent.
- Staging proof (`tests/db/phase-a-journey.test.mjs`, real worker modules on all migrations, fake Greenhouse board and fake Zoho): a scheduled run imports one fresh Navi Mumbai opening and ignores Bengaluru; a second run within 24 h scans nothing; the founder adds a published business email and gets one English draft in Review, and preparing again returns the same draft; a connected mailbox makes no send request; Mark as sent → follow-up drafted for review → Zoho reply synced once (deduplicated) → lead `replied`, follow-up withheld; provider 503 → retry in 2 h with earlier results kept; an opening removed from the board closes and its draft is withheld; pause stops scans; opted-out contacts get no new draft.
- Also: `tests/db/communications.test.mjs` rewritten for the manual send path (sending cannot be enabled even after connecting, even by direct SQL; reply, bounce and opt-out stop follow-ups; bounced/opted-out contacts leave the watch list), `tests/db/zoho-connect.test.mjs`, `tests/workers/mail.test.mjs` (no POST to Zoho), `tests/workers/sourcing.test.mjs`.
- Local results on this branch: lint, typecheck, unit 36, workers 10, db 162, web build, browser 63 passed.
- Production: pending the owner's approval of the `production-database` dry-run and apply. Then merge, then check the next scheduled worker log for `mail_connected`, `mail_inbox_checked`, `mail_sending_disabled` and the daily `sourcing_feeds_scanned`.
- Outbound: real employer outreach stays manual and one-to-one from the founder's mailbox. No other sending provider is added until the founder picks a permitted provider and scope (a spending and commercial decision).

## Read-only audit, 8 December 2026

- Started from GitHub main at `602a9ac` in a separate worktree. Preserved the existing UI checkout.
- The public website returned HTTP 200. The repository contains the Expo website and mobile app, Supabase policies and migrations, worker workflows and existing production checks.
- Existing records report production candidate/employer/admin journeys, email via Resend, and resume scanning. These are historical results. Recent background worker runs include successes and a startup failure.
- Ran the existing production database workflow with the read-only `checks` action. Catalog checks for grants, row-level access and private buckets passed. The public API check step also passed. [Run 47909747908](https://github.com/Rish866/KaamSetu/actions/runs/47909747908). The founder's admin sign-in remains unverified.
- Node 24 and GitHub CLI are available. The GitHub CLI is signed in to the repository owner's account. FFmpeg, ffprobe and eSpeak NG were not on PATH at audit time.
- Business automation, the founder dashboard, CRM and media production are separate from public recruitment. Legal review and store publication have their own existing checklists.

## Implementation order

1. Build the local founder dashboard and SQLite queue with recovery, approvals and emergency pause.
2. Add reusable agent work instructions, sourced leads, editable outreach drafts and reporting.
3. Render and inspect a video package before wiring a publishing provider.
4. Review the branch. Connect approved accounts and select a private durable host before cloud rollout.

## Delivered in the local pilot

- A separate Node 24 dashboard with a SQLite CRM, durable work queue, retry and recovery, calendar, daily IST snapshots, approval controls, error log and emergency pause.
- Twelve repo skills and dashboard work packets. A person runs the packet in Codex and marks completion. The worker does not autonomously spend AI credits.
- Lead records carry a source URL and observation date. CRM duplicates collapse by email, opt-outs survive re-entry, and approval only prepares an outreach draft.
- The local video pipeline uses original artwork made from typography and shapes, offline voiceover, FFmpeg, subtitles, thumbnails and captions. Output passes resolution, codec and audio checks before review. Installed media tools live in the current user's local app-data directory.
- YouTube, Instagram and LinkedIn adapters sit behind an approved asset and explicit publish invocation. Live account authorization and provider end-to-end verification are pending. Ambiguous sends remain visible for manual reconciliation.
- GitHub smoke workflow builds a video from disposable data. The persistent queue and reporting currently run on the local machine. Private cloud hosting, broader lead research, background AI task execution and platform analytics imports remain follow-on work.

## Verification and recovery

- Local smoke passed for CRM deduplication, opt-out persistence, approval, daily report, pause/resume across restart, task completion, cross-origin access and English 1080 × 1920 video with audio.
- The founder queue generated and checked the English, Hindi and Hinglish interview-tip videos at 1080 × 1920 with audio. All three reached review. The export checks cover media structure. Language quality remains part of editorial approval.
- Scheduled follow-ups produce one review draft per employer and due date. Local smoke verified draft creation and withholding after an employer reply.
- Chrome at a 390px viewport loaded the dashboard and agent selector without horizontal overflow. Three simulated API tests covered the YouTube, Instagram and LinkedIn publishing sequences.
- Four sourced employer leads and four private outreach drafts are in the local dashboard. SNEHA's public careers page still lists its Program Officer opening. [Employer source](https://www.snehamumbai.org/careers/).
- [Draft pull request #43](https://github.com/Rish866/KaamSetu/pull/43) covers the operating system. All eight GitHub checks passed on commit `ad967d6`, before the follow-up changes.
- The live recruitment application is unchanged by this branch. Existing release documentation records a prior 26-step production journey, a successful database restore drill, and remaining legal and operator sign-offs. See [audit](docs/AUDIT.md) and [launch readiness](docs/LAUNCH_READINESS.md).
- Founder instructions, account setup clicks and local backup/restore are in [Start here](business-ops/START_HERE.md).

## Admin sign-in integration

- The web app has a role-gated `/admin/operations` route. Integrated service mode validates the same Supabase session and active admin role for API calls, updates and media downloads.
- A private staging snapshot was verified with four employer leads, four outreach drafts and three video packages. No production transfer has taken place.
- The website toggle remains disabled until the same-domain proxy and a private persistent host are ready. See [Connect the admin website](business-ops/START_HERE.md#connect-the-admin-website).

## Cloudflare staging

- Added `getkaamsetu.in` to the signed-in Cloudflare account on the Free plan and stopped at DNS review. GoDaddy remains authoritative, and the public homepage returned HTTP 200 after staging.
- The Cloudflare scan found the GitHub Pages address records and Zoho mail exchange records. GoDaddy public DNS also confirms apex SPF, Zoho domain verification, DMARC and `zmail._domainkey` DKIM. Compare the complete GoDaddy record list against the staged zone before switching nameservers, including any additional verification records and subdomains. Review the proxy status of every imported record to preserve current routing.
- Exported the GoDaddy zone to `Downloads/getkaamsetu.in.txt`. Compared its inventory with all 14 initially scanned records in Cloudflare, including the four GitHub Pages addresses, `www`, Zoho MX, SPF and DKIM. The founder imported the six missing Resend and site-verification records from `Downloads/getkaamsetu-cloudflare-six-records.zone`. Cloudflare now shows 20 records. The registrar-managed SOA and nameservers are excluded. The public homepage still returned HTTP 200 and GoDaddy remained authoritative after the import.
- A Worker confined to `/ops-service/*` was prototyped and then dropped (see below). The GoDaddy nameservers have not been changed.

## Cloud hosting on Supabase + GitHub Actions, 9 December 2026

The founder chose the card-free option: no PC server, no Oracle, no Cloudflare Worker. The local "live karo" edits
(including an unpushed `202612080001_founder_operations.sql`) never reached GitHub; that work was rebuilt on this branch.
**Discard the unpushed local migration file** so it is never applied.

- Migration `202612090001_founder_operations.sql`: private tables for controls, agents, tasks, leads, records and
  events; admin-only `ops_state` / `ops_action` with the local server's validation rules; service-only `ops_tick`,
  `ops_video_claim`, `ops_video_finish`, `ops_video_pending`; private `ops-media` bucket readable by admins only.
- Admin → Business Operations is now a native screen of the website and apps (`src/app/admin/operations.tsx`), not
  an iframe. The `EXPO_PUBLIC_OPERATIONS_ENABLED` flag, `/ops-service/` route, `frame-src 'self'` and the Cloudflare
  Worker files are removed.
- Worker task `ops` in `scripts/workers/run.mjs` (runs with the existing 15-minute background workers). FFmpeg is
  installed only when a video is waiting. Nothing is sent or published automatically.
- Tests: `tests/db/operations.test.mjs` (access control, validation, opt-out persistence, follow-up drafts, pause,
  retries, video leases, media privacy) and `e2e/live/operations.spec.ts` (real UI on the local stack).
- Release order: apply the migration with `Production database` → `apply` (backup included), then merge.
  The local SQLite dashboard remains for offline testing only and holds separate data.

## Production scheduling and media access

- Supabase Cron prepares reports, follow-up drafts and agent packets every 15 minutes. GitHub Actions handles video rendering and now uses minutes 08, 23, 38 and 53 to avoid the busiest slots. The database and GitHub workers share the existing deduplicated queue.
- New requests for `ops-media` require an active platform admin. Previously issued signed links expire on their existing five-minute timer.
- Production QA runs through **Production database → operations-video-check**. The check queues a private QA video as a temporary admin, waits for the worker, validates and downloads its four files, then confirms access is denied after suspending that same account. It removes its own QA files and revokes the temporary admin role. The read-only **checks** action reports recent Supabase Cron run statuses.
- On 8 December 2026, the production worker rendered the queued QA video. The active admin downloaded all four files, including a 1080 × 1920 MP4 with audio. After suspension the same session could neither create a new signed URL nor download the video directly. [Worker run](https://github.com/Rish866/KaamSetu/actions/runs/48017876190) · [QA run](https://github.com/Rish866/KaamSetu/actions/runs/48017733866).
- The database recorded an automatic operations run at 13:52 IST. On the subsequent production build, all 23 quarter-hour GitHub worker dispatches from 14:00 to 19:31 IST succeeded. The [existing cron-job.org trigger](docs/LAUNCH_READINESS.md) is the source of this regular schedule. The native GitHub cron remains configured. Its most recent observed run predates the operations update, so the on-time production evidence is for the external trigger. [Supabase Cron evidence](https://github.com/Rish866/KaamSetu/actions/runs/48018853890) · [Latest worker run in the sample](https://github.com/Rish866/KaamSetu/actions/runs/48076495382).

## Sourcing and closing roadmap

### Phase 1 — Employer sourcing and CRM

- Admin → Business Operations → Sourcing shows a 30-day view, openings with unverified dates, older or unavailable openings and feed health. It links to the original listing and tracks whether an introduction and an employer CRM record exist.
- The cloud worker scans registered public Greenhouse and Lever employer boards daily for Mumbai, Navi Mumbai, Thane and Pune. The starter registry includes Guidepoint, Paytm, Meesho and Coupa. A failed or incomplete scan retries in two hours and keeps the previous results. A complete scan updates each posting once and withholds linked drafts when an opening becomes unavailable or ages out. Operations pause also stops new sourcing work.
- For an opening checked within 48 hours and posted within 30 days, entering a published employer business email and its source creates one English introduction in **Review** and links the CRM lead. Existing CRM status and opt-outs are honored. The owner can add more boards under **Manage feeds**. The first live scan needs no new account or card.
- Read-only provider checks returned 20 Guidepoint, 34 Paytm, three Meesho and three Coupa openings in the covered areas. Fifteen had posting dates within the prior 30 days at the time of that check. These figures are an observed snapshot; production will recheck them.
- Release order: review the branch, dry-run and apply `202612090003` through **Production database** with its encrypted backup, then merge. Verify the public website build, check the worker log for `sourcing_feeds_scanned`, and confirm fresh openings appear inside the admin account. The branch itself does not apply a production migration or send messages.

### Phase 2 — Employer communications and history

- Migration `202612100001_employer_communications.sql` (generated by `scripts/sqlgen/build-communications.py`): a contact history (`private.ops_lead_events`, written by triggers so every path is logged), mail settings, lead status `bounced`, task states `sending`/`sent`, and new admin actions `note`, `mark-sent`, `log-reply` and `mail-settings`.
- Admin → Business Operations → **Email & CRM**: sending on/off, daily limit (1–50, default 20), follow-up gap (default 4 days) and count (default 2), optional automatic follow-ups (off by default), inbox status, and a searchable history per contact with notes and manual reply/opt-out logging. Review → Approved drafts has **Mark as sent** for drafts sent by hand.
- Worker task `mail` (`scripts/workers/mail.mjs`) sends only founder-approved drafts through the owner's Zoho Mail account within the daily limit, skips addresses whose domain has no mail server (recorded as bounced), and reads only replies and bounce notices from contacts that were emailed. A reply stops follow-ups; a bounce or opt-out blocks all further email. First introductions always need approval.
- The historical implementation added a Zoho connection and sending control. See the current policy and reply-only guidance in [Zoho Mail setup](docs/ZOHO_MAIL_SETUP.md) before using it.
- Tests: `tests/db/communications.test.mjs`, `tests/workers/mail.test.mjs`.
- LinkedIn, Naukri and Indeed automated imports depend on confirmed partner access and permissions. The career-feed workflow supports daily discovery while those approvals are pending.

### Phase 3 — Candidate sourcing and closing

- Migration `202612110001_candidate_placements.sql`: hiring requirements per employer contact, placements, a stage history, per-employer fee terms and invoice drafts, plus candidate-side `my_placement_requests` / `respond_placement`.
- Admin → Business Operations → **Candidates & closing**: add a requirement (role, city, skills, experience, budget, notice, vacancies), **Find candidates** (only candidates with employer discovery on; score 0-100 from skills 50, location 20, salary 15, experience 15), **Ask candidate's permission**, then **Show details to share** after the candidate allows it. Pipeline: interview → offer (annual CTC) → joined → 30-day check (enabled 30 days after joining) or left; drop at any step.
- Candidate → Notifications shows each request with **Allow sharing** / **No thanks**, and **Stop sharing for this opening** later. The notification email says only that an opening may suit them.
- **Fee terms & invoices**: the founder records the % of annual CTC an employer agreed, free-replacement and payment days. "Prepare invoice draft" works only for a joined candidate with an offer CTC and saved terms; the draft has [FILL IN] for GST and bank details and is never sent automatically. No fee is set by default.
- Tests: `tests/db/placements.test.mjs`; live spec in `e2e/live/operations.spec.ts`.
