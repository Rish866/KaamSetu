# KaamSetu automation progress

## Current shared status 9 December 2026 IST

**Current phase:** Founder daily workflow. Everything through PR #62 is live (`b5c368b`). The owned-mailbox live reply check is on hold until the owner approves it. Real outreach, live invoicing, the real-employer pilot and store publication are on hold. Zoho outreach and social posting stay manual.

## Phase C production handoff 11 December 2026 IST

- [PR #56](https://github.com/Rish866/KaamSetu/pull/56) released job Reels, captions and application attribution at `2384a98`. The [apply run](https://github.com/Rish866/KaamSetu/actions/runs/48594903144) verified the encrypted backup, applied only `202612150001_job_content.sql` and passed the database checks. The real-worker render and attribution journey passed in staging.
- [PR #57](https://github.com/Rish866/KaamSetu/pull/57) released verified employer invitations and per-opening contact consent at `bb87a82`. The first apply attempt was cancelled before any step executed. [Attempt 2](https://github.com/Rish866/KaamSetu/actions/runs/48600881632/attempts/2) verified encrypted backup artifact 16431118372 and applied only `202612160001_verified_invitations.sql`. Catalog and public API checks passed. The [Pages deploy](https://github.com/Rish866/KaamSetu/actions/runs/48603617334) passed. The live site served the merge SHA and the employer and candidate routes returned HTTPS 200. The authenticated consent and withdrawal journey passed in [staging CI](https://github.com/Rish866/KaamSetu/actions/runs/48596688281).
- The [production worker](https://github.com/Rish866/KaamSetu/actions/runs/48652181144) passed on `bb87a82`. It logged zero invitation reminders or overdue items, zero feeds due, and zero watched contacts. It confirmed Zoho connection, an inbox check, and disabled automated sending. This run confirms the deployed worker paths, while a fresh feed scan, live CRM reply capture and real invitation delivery still need evidence.
- **Next:** Reuse the existing placements, hiring stages, consent, employer fee terms and invoice drafts. Connect job and candidate records to one CRM history. Prove a staging flow from sourced vacancy and verified employer permission through candidate consent, interview, offer, confirmed joining, 30 active days and one invoice draft. Cover retries, withdrawals, early departure and missing terms. Keep spend at ₹0, use owned test accounts and keep live outreach and billing gated. The founder handles CA and privacy review.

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

## Send from the record and the live-check plan (Kiro, started 11 Dec 2026 23:40 IST; staging only)

### PR #61 release (verified in production, recorded by Codex on PR #61)
- [Apply 48802065942](https://github.com/Rish866/KaamSetu/actions/runs/48802065942) on `ba42ef1`; the [read-only preflight 48799929050](https://github.com/Rish866/KaamSetu/actions/runs/48799929050) ran on `920ef47`, and the only intervening change was this file. The workflow verified the encrypted backup (one unexpired artifact with a SHA-256 digest), applied only `202612190001_digest_links.sql`, and the post-apply history shows `202612190001`. Catalog and anonymous API checks passed.
- Merged at `cbd3e5e`. [Pages 48842325647](https://github.com/Rish866/KaamSetu/actions/runs/48842325647): `version.json` serves `cbd3e5e`; home, Admin Operations and the Listings deep link returned HTTPS 200.

### Production worker on `cbd3e5e` (read-only, 11 Dec 2026 23:41 IST)
- The only run on the new build so far is [48842627999](https://github.com/Rish866/KaamSetu/actions/runs/48842627999) (workflow_dispatch, the external 15-minute trigger, 18:01 UTC), green. Logged:
  - `sourcing_feeds_due=0`
  - `needs_action_items=0`, `needs_action_founder=0`, `consent_reminders=0`, no `needs_action_digest_sent`
  - `mail_connected=1`, `mail_inbox_checked=1`, `mail_watching=0`, `mail_sending_disabled=1`, no `mail_sent`
  - `invitations_reminded=0`, `invitations_overdue=0`
- Observed: the worker ran on the new build, the inbox check worked and sending stayed disabled. With zero watched contacts, **live CRM reply capture is unverified**. Live digest delivery is also unproven: no founder items, so no digest.

### [PR #62](https://github.com/Rish866/KaamSetu/pull/62) — send from the exact record
- **Bottleneck:** after Needs action opens the approved draft, the founder had to select and copy To, Subject and Body separately into Zoho (three copy-pastes, hard on a phone).
- **Change:** each approved draft now has **Open in email app**, which opens a `mailto:` link with To, Subject and Body filled in (set Zoho Mail as the default mail app), and **Copy draft**, which copies all three on web. **Mark as sent** stays next to them. The flow drops from three copy-pastes to one tap before Send.
- KaamSetu still sends nothing. The link accepts exactly one plain address (no extra recipients or headers), the opt-out line is kept, it appears only on approved drafts, and a contact who opts out or bounces has their approved drafts withheld before this point.
- `npm run test:rehearsal` runs the no-send rehearsal on demand. `docs/LIVE_REPLY_CHECK.md` describes the smallest controlled live test (owner-controlled mailboxes only) and the exact evidence it produces. **Not run; it needs the owner's approval.**
- Tests: `tests/unit/draft-mail.test.ts` (3: encoding, refusal of extra recipients or headers, copy). A live-stack spec, `send tools on the approved draft`, runs on mobile and desktop: the focused draft opens one `mailto:` with the exact To, Subject and Body, Copy draft puts all three on the clipboard, nothing is recorded as sent until Mark as sent, then one `sent` event is recorded, with no horizontal scrolling.
- Local results: lint 0, typecheck, unit 44, workers 10, db 218, rehearsal 36 checks, web build, browser 66.
- **Staging passed on `04df29f`:** [CI 48845618968](https://github.com/Rish866/KaamSetu/actions/runs/48845618968), all 7 jobs green on the first attempt. The live stack ran `send tools on the approved draft` on mobile and desktop (2.9 s each) and the digest specs; 49 live specs passed. No failures in this slice.
- A second production run on `cbd3e5e`, [48845292553](https://github.com/Rish866/KaamSetu/actions/runs/48845292553) (18:15 UTC), logged the same zeros: feeds due 0, Needs action 0 and 0, consent reminders 0, `mail_watching=0`, `mail_sending_disabled=1`, no digest.
- **Released (verified in production, 12 Dec 2026 01:30 IST):**
  - Merged on owner approval at `b5c368b`, after all 8 checks were green on `32ba3d0`. No database migration, so no production database run was needed.
  - [Pages 48863152056](https://github.com/Rish866/KaamSetu/actions/runs/48863152056): build, deploy and verify passed.
  - Live checks: `https://www.getkaamsetu.in/version.json` returned `b5c368b33d032966f2a88436a4f05ee63929086f`. `/`, `/admin/operations`, `?section=review` and `?section=needs` returned HTTPS 200. The served `operations-*.js` bundle contains the new "Open in email app" control.
  - This is a public deployment check. The signed-in send tools were tested in staging only.
- **Remaining:** the owned-mailbox live reply check (`docs/LIVE_REPLY_CHECK.md`), on hold until the owner approves it. The next daily feed scans should show `sourcing_feeds_scanned` in the worker logs.

## Automation proof and direct record links (Kiro, started 11 Dec 2026 16:15 IST; staging only)

### Needs action release (verified in production, recorded by Codex on PR #60)
- Codex added `fc07020` before release: hiring disputes route to Admin → Hiring with that dispute, and the queue reminders insert in-app notifications only (no email outbox).
- [Apply 48764764724](https://github.com/Rish866/KaamSetu/actions/runs/48764764724) on `fc07020`, after the [read-only preflight](https://github.com/Rish866/KaamSetu/actions/runs/48752771502): verified the encrypted backup and applied only `202612180001_needs_action.sql`. Catalog and anonymous API checks passed.
- PR #60 merged at `a5897bf`. [Pages 48765670905](https://github.com/Rish866/KaamSetu/actions/runs/48765670905): `version.json` serves `a5897bf`; home, `/admin/operations` and the listings deep link returned HTTPS 200.

### First production worker run on `a5897bf` (read-only check, 11 Dec 2026 16:17 IST)
- [Run 48766691801](https://github.com/Rish866/KaamSetu/actions/runs/48766691801) (workflow_dispatch from the scheduled external trigger, 10:45 UTC), green. Logged counters:
  - `needs_action_items=0`, `needs_action_founder=0`, `consent_reminders=0`; `needs_action_digest_sent` not logged, so no digest was sent.
  - `mail_connected=1`, `mail_inbox_checked=1`, `mail_sending_disabled=1`, `mail_watching=0`.
  - `sourcing_feeds_due=0`, `invitations_reminded=0`, `invitations_overdue=0`.
- **The worker ran the new queue and routine paths in production, but with zero live items they remain unproven with live data.** CRM reply capture is still unverified (no contact marked as sent).

### [PR #61](https://github.com/Rish866/KaamSetu/pull/61) — end-to-end rehearsal, record links, quieter new feeds
- Migration `202612190001_digest_links.sql`, generated by `scripts/sqlgen/build-digest-links.py`:
  - `ops_needs_items` is a patched copy of the applied `202612180001`; only the feed rule changes.
  - `public.notifications.link` (app paths only); item links carry `&focus=<record>`.
  - The daily digest names the first item and links to it when there is one, otherwise to Needs action. The consent reminder links to the candidate's Notifications.
  - `ops_sourcing_feeds.created_at` lets a new feed's first failures retry quietly for 26 hours.
- **Gap found by the rehearsal:** a newly added feed whose first scan failed appeared as an exception immediately, because it had never succeeded. Fixed as above.
- UI: notifications show **Open** when they carry a link; Needs action buttons follow the item link; Review, Listings and Closing & billing put the focused record first with a highlighted border.
- **Staging rehearsal** (`tests/db/rehearsal.test.mjs`, 7 steps, real sourcing and mail worker modules, synthetic accounts and records):
  1. Greenhouse import: a 503 retries quietly, a missed day surfaces once with a focus link, and the next scan clears it.
  2. The draft is deduplicated; Review → approve → "Send from Zoho" → Mark as sent; the worker makes no POST to Zoho; Mark as sent works only once.
  3. The follow-up is drafted; the mail worker records the reply once (a duplicate message is ignored); the follow-up is withheld; "Employer replied" is routed to the founder.
  4. A permission link answers the reply; waiting for verification is not shown; once verified it routes to the founder with a focus link; publishing clears it.
  5. A verified invitation (duplicate refused); accepted without contact sharing; an overdue employer response is routed to the employer and clears when the application moves on.
  6. Interview, offer and CTC, joining and day 30 confirmed (a late day 30 is routed to the employer); "ready to invoice" appears only with written terms; retries give one ₹29,988 draft; the timeline spans vacancy to day 30.
  7. Pause holds the routine; the consent reminder and the digest create no email outbox rows and are deduplicated; the links are correct; users cannot write or forge links.
- Live-stack spec `digest → Needs action → exact record` on **mobile (390×844) and desktop (1366×900)**: the notification Open → Needs action → Open Review lands on `section=review&focus=<draft>` with that draft first, with no horizontal scrolling.
- Local results: lint 0, typecheck, unit 41, workers 10, db 218 (including the rehearsal), web build, browser 66.
- **Staging passed on `4d2d59a`:** [CI 48774845640](https://github.com/Rish866/KaamSetu/actions/runs/48774845640), all 7 jobs green. The real-Postgres job ran all 7 rehearsal steps; the live-stack job passed `digest → Needs action → exact record` on mobile and desktop (3.5 s each); 47 live specs passed.
- **Failures and fixes along the way:**
  - The first live run failed: opening an item pushed a second copy of the Operations screen, so the hidden old copy still showed the resolved item. Opening now updates the current screen's parameters instead.
  - The digest spec then opened the wrong record. An earlier spec runs the real ops worker, which had already sent that day's digest when only one item existed, and the test tapped that older notification. Diagnostics (navigation log) confirmed the app followed the link correctly; the spec now clears earlier digests first. Diagnostics removed.
  - Known limitation: a one-item digest links to that record; if the item is resolved before it is opened, the section simply opens without it.
- **Read-only production dry-run: passed** on `920ef47` ([run 48799929050](https://github.com/Rish866/KaamSetu/actions/runs/48799929050), approved by the owner). Ref `feat/rehearsal-and-digest-links @ 920ef47ab66a`, action `dry-run`. The only planned migration was `202612190001_digest_links.sql`. Migration history, pre-flight data checks and the dry run passed; backup and apply were skipped as expected. Warnings: the Supabase CLI `--linked` deprecation (use `--remote` in v4) and the GitHub Node.js 20 → 24 action runtime notice. Neither affects the result. Commits after `920ef47` change only this file. Production apply and merge need separate owner approval.
- **Founder daily steps after this PR:**
  - *Automatic today:* feed scans and retries; draft preparation; follow-up drafting and stopping on reply, bounce or opt-out; Zoho inbox sync (once a contact is marked as sent); invitation reminders and overdue notices; the candidate consent reminder; the auto-confirm notices; Needs action derivation; one in-app digest a day with a link.
  - *Still a click by design:* approving drafts; sending each approved draft from Zoho, then Mark as sent; employer permission (authority check and publish); sharing consented candidate details; KaamSetu decisions on silence-confirmed or disputed hiring records; preparing invoice drafts; approving and posting videos.
  - *Blocked on live evidence:* real Zoho reply capture (needs a real email marked as sent), live Needs action items and digests (production items and the digest were 0 on the first run), and real-employer flows (pilot on hold).

## Founder Needs action queue (Kiro, started 11 Dec 2026 12:55 IST; staging only)

### Phase D release (verified in production, recorded by Codex on PR #59)
- [Apply 48734615464](https://github.com/Rish866/KaamSetu/actions/runs/48734615464) on `49a584d`: verified encrypted backup artifact 16496511861 and applied only `202612170001_closing_billing.sql`. The repeat dry-run, migration history and catalog checks passed. The anonymous public API check passed with no fallback warning.
- PR #59 merged at `f368786` after all eight checks were green on `49a584d`. [Pages 48735371970](https://github.com/Rish866/KaamSetu/actions/runs/48735371970): `version.json` serves `f368786`. Home, Admin Operations, Employer Discover and Candidate Applications returned HTTPS 200.
- The vacancy-to-invoice-draft journey is proven in staging only. No live invoice or real outreach was created.
- PR #58 (Phase C handoff) is merged, and main contains all of its content. Its only differing line, an older "current phase" line, has been superseded.
- The stuck dry-run 48665116722 (queued, 0 jobs) did not block later production-database runs.

### Production worker evidence (read 11 Dec 2026 12:54 IST, worker logs only)
- 40 runs on `bb87a82` from 10 Dec 21:45 to 11 Dec 07:15 UTC, all green: `mail_connected`, `mail_inbox_checked` and `mail_sending_disabled` were 1 in every run; `mail_watching=0`; `sourcing_feeds_due=0`; invitation reminders and overdue notices 0.
- **Fresh vacancy import:** unchanged. Verified on 10 Dec, 107 regional openings seen across the 10 feeds. No feed was due in this window; the next daily scans are due around 10 Dec 15:15 UTC + 24 h.
- **CRM reply capture: still unverified.** No reply event has been recorded, because no contact has been marked as sent.

### [PR #60](https://github.com/Rish866/KaamSetu/pull/60) — Needs action

- Release review fixes: disputed milestones open the existing Hiring disputes resolver with the correct milestone first. Returning to Needs action refreshes the queue. Silence-confirmed milestones still link to Closing & billing.
- New consent reminders and the founder digest write in-app notifications only. The database checks assert no email outbox entry for either. The staging browser journey resolves a dispute from Needs action and checks that the item clears.
- Migration `202612180001_needs_action.sql`: `private.ops_needs_items()` derives items live from feeds, mail sync, the review and send queues, failed tasks, CRM replies, listings, placements, verified invitations, hiring milestones and invoices. One item per record key; the earliest due date wins on a duplicate.
- Admin view `ops_needs_action()` orders items: pause first, then overdue, then founder-owned, then due date. Each item links to `/admin/operations?section=…`.
- Worker `ops_routine_run()` (service only, in the ops task) sends a once-only candidate consent reminder after 3 days and a once-per-IST-day admin notification when founder items exist. It does nothing while paused.
- UI: Admin → Business Operations opens on **Needs action** (Mine / Waiting on others / All, owner, due time in IST, an Open button); sections accept `?section=`.
- Staging proof, `tests/db/needs-action.test.mjs` (9 tests, synthetic data):
  - Access: admin only; the routine is service only.
  - Feed retries: one retry is routine; a missed daily success appears once despite repeated failures; a successful scan clears it.
  - Review → approve → send → Mark as sent, each step clearing its item; a duplicate inbound reply gives one item; the reply clears after a founder note.
  - Listings: unanswered → reminder clears; waiting verification is not shown; verified → publish clears.
  - Consent: one reminder, surfaced at day 7, allow → share clears.
  - Content: one item per video task, and approval clears it.
  - Pause/resume. Daily digest once per day. A Zoho sync error appears and clears.
  - Hiring and billing: silence-confirmed joining → decision clears; late day 30 → report clears; ready to invoice → draft clears; an ineligible draft appears and clears when fixed.
  - No duplicate keys; overdue items first.
- Live-stack spec: the queue shows an introduction draft; Open Review → Approve moves it to "Send from Zoho"; the `?section=listings` deep link works.
- Local results: lint 0 problems, typecheck, unit 41, workers 10, db 211, web build, browser 66.
- Not done: production dry-run and apply (owner approvals).

## Phase D — closing and billing (Kiro, started 11 Dec 2026 03:15 IST; staging only)

### Production evidence from the scheduled workers (read 11 Dec 2026 03:18 IST, worker logs only)
- **Fresh vacancy import: verified in production.** On `ee1ea09` (after the Phase B feeds), runs [48578001969](https://github.com/Rish866/KaamSetu/actions/runs/48578001969), [48581284461](https://github.com/Rish866/KaamSetu/actions/runs/48581284461) and [48584357280](https://github.com/Rish866/KaamSetu/actions/runs/48584357280) logged `sourcing_feeds_scanned` 4 + 4 + 1 with `sourcing_openings_seen` 20 + 48 + 4 and `sourcing_openings_dated_30d` 5 + 12 + 1. On `bb87a82`, [run 48605071141](https://github.com/Rish866/KaamSetu/actions/runs/48605071141) scanned the 10th feed (35 regional openings, 7 dated in the last 30 days). No `sourcing_feed_retries`. All 10 feeds have a daily scan; the counters show openings seen in the covered cities, not how many were new rows.
- **CRM reply capture: still unverified.** All 18 runs on `bb87a82` (10 Dec 17:30 → 21:45 UTC) logged `mail_connected=1, mail_inbox_checked=1, mail_sending_disabled=1, mail_watching=0`, and none logged `mail_events_recorded`. No contact has been marked as sent, so there is nothing to watch. This needs one real, founder-sent email and a reply, which is on hold with real outreach.
- Invitation reminders and overdue notices: 0 in all 18 runs (no real invitations).

### [PR #59](https://github.com/Rish866/KaamSetu/pull/59) — one journey from sourced vacancy to one invoice draft
- Migration `202612170001_closing_billing.sql` reuses the listings, invitations, applications, interviews, hiring milestones, employer fee terms and invoice drafts. New: `private.offer_terms` (annual CTC, employer-recorded with the offer, locked at joining), `ops_invoices.application_id` (unique), `set_offer_ctc`, `ops_closing_state`, `ops_hire_timeline`, `ops_closing_action('invoice')`, and `company_hires` (an employer's own hires; invoices only once marked sent). A trigger mirrors milestones into the employer contact's CRM history.
- Invoice rules: hired; CTC recorded; joining confirmed (counterparty, auto or admin); 30 days elapsed and day 30 confirmed; no no-show or early exit; terms saved with where they were agreed in writing. Amount = CTC × the saved fee %. One draft per hire; a retry returns it. 8.33% appears only as the suggested value.
- UI: Admin → Business Operations → **Closing & billing** (ready / in progress / all, blockers, full history, Prepare invoice draft). Employer offer box: **Record offered CTC**. Fee terms form: 8.33 placeholder and a required "where agreed in writing" note.
- Staging proof, `tests/db/closing.test.mjs` (4 tests, real functions only, synthetic data):
  - Journey: hand-added vacancy → CRM lead → draft → manual send → synced reply → permission link → employer confirms → verified work email → founder publishes → verified owner → verified invitation accepted → shortlisted → interview confirmed → offer + CTC → accepted → joining confirmed (35 days ago) → day 30 confirmed. Missing terms, then unwritten terms, block the invoice; written 8.33% terms produce one ₹34,986 draft.
  - Retries return the same number and a second row is refused. The timeline covers every step from "Vacancy found" to the invoice, and the CRM shows the milestones and the invoice.
  - Blocked cases: withdrawal after acceptance, departure before day 30, joined 10 days ago, joining pending, day 30 pending, no CTC, hired but not joined. Day 30 cannot be reported early.
  - A direct application follows the same rules, and its CTC locks after joining.
  - Isolation: a second employer cannot set the CTC, read `company_hires`, see milestones (RLS) or report on another employer's hire. Employers and candidates cannot reach the closing state, invoicing, the timeline or invoice rows. The employer sees its invoice only after it is marked sent.
  - Live-stack spec: a hire reaches day 30 through the real functions; Admin's Closing & billing shows the CTC and full history, prepares one ₹24,990 draft, and a retry creates nothing.
- Local results: lint, typecheck, unit 41, workers 10, db 192, web build, browser 66.
- **Staging passed on `2995787`:** [CI 48657772031](https://github.com/Rish866/KaamSetu/actions/runs/48657772031), all 7 jobs green. The real-Postgres job ran the 4 closing tests, with retries sent in parallel. The live-stack job ran `closing: hire, verified joining and day 30 lead to one invoice draft from Admin` (8.8 s; 44 live specs passed). The first CI run on `ac75426` failed lint (an apostrophe in UI text and an unused import). My local lint check had shown only the last output line, which hid the error. Fixed in `2995787`.
- **Billing review fixes, 11 Dec 2026 (before any production dry-run):**
  - Gap found: the older Placements "invoice" action drafted an invoice from founder-entered stages on the day of joining (reproduced against the previous migration: `CREATED`). Fixed: it now delegates to the same routine as Closing & billing (`private.ops_invoice_application`) and needs the candidate's KaamSetu hire (`refused` after the fix).
  - One hire, one draft across both paths: the draft is unique per application and per candidate and company (non-void). Retries from either path return the existing draft, and the placement is linked to it.
  - Joining and day 30 qualify only when confirmed by the counterparty or by a recorded admin decision (`ops_closing_action('decide')`, reason of at least 10 characters). A silence-based auto-confirmation does not qualify.
  - Terms are bound to the contact who listed the vacancy (`private.ops_job_contact`), not the latest contact of the company. The applicable terms are saved on the draft (`ops_invoices.terms`, also `candidate_id`, `company_id`, `source`).
  - `202612170001` is now generated by `scripts/sqlgen/build-closing.py` (ops_placement_action is a patched copy of 202612110001).
  - New regressions (8 tests in `tests/db/closing.test.mjs`): legacy-path early invoicing; the same hire across both paths in both orders; a second application of an invoiced candidate at the same company; auto-confirmed joining and day 30 blocked until decided; one company with two contacts on 8.33% and 7% terms, with the 7% draft (₹29,400) unchanged after later edits. `tests/db/placements.test.mjs` now asserts the legacy path refuses.
  - Local: lint (0 problems), typecheck, unit 41, workers 10, db 196, web build, browser 66.
  - PR #58's Phase C production handoff is merged into this branch and preserved.
- **Second billing review, 11 Dec 2026:**
  - The candidate-and-company unique index from the first fix would have blocked a legitimate rehire. It is replaced by a rule in `invoice_blockers`, which runs under a company lock. The same candidate at the same company with joining within 30 days of the earlier invoiced joining is the **same hire** (no second draft). Later, it is a **rehire**, billed only when the vacancy's written terms set `rehire_fee` and its own milestones are verified.
  - Legacy placements now link to an exact application (`ops_placements.application_id`). With one possible application it is linked automatically; with several, the founder must choose (`link-application`, `ops_placement_link_options`, "Which application?" in the UI). A link to another candidate's application, or a relink after an invoice, is refused.
  - **Mark sent** re-runs the eligibility check, and a new blocker refuses invoicing when the company is not active.
  - New regressions (12 in `tests/db/closing.test.mjs`):
    - One hire reached through both screens: 4 retries, run in parallel on real Postgres, give one number, linked to the exact application.
    - Two vacancies at one company: an explicit choice is required, the ambiguity creates nothing, and the other vacancy is refused as the same hire.
    - A rehire is refused under terms without a rehire fee and allowed with one (two drafts, `rehire_fee` saved on the draft); a rehire not yet joined stays blocked.
    - Sending is refused after the written-terms note is cleared and after the company is suspended, allowed after restore, and void is always possible.
  - **Staging passed on `3be78a6`:** [CI 48725839061](https://github.com/Rish866/KaamSetu/actions/runs/48725839061), all 7 jobs green. The real-Postgres job ran all 12 closing tests, including the 4 new ones. The live-stack Admin closing spec passed (44 live specs). Locally: lint 0 problems, typecheck, unit 41, workers 10, db 200, web build, browser 66.
  - **Dry-run not started yet:** the earlier read-only dry-run [48665116722](https://github.com/Rish866/KaamSetu/actions/runs/48665116722) (on `5c9ae01`) has been `queued` with zero jobs since 10 Dec 22:42 UTC. Cancel and force-cancel both return HTTP 409. Two Background-workers runs from 24 Nov are stuck the same way, and later runs were not blocked by them. A new dry-run waits until GitHub shows the old run as terminal, or until the owner decides otherwise.
- **Third billing review, 11 Dec 2026:**
  - Gap: the rehire check compared a hire with the latest other draft for the same candidate and company. Once a later rehire draft existed, the earlier valid draft became "the same hire" and could no longer be marked sent. Fixed in `invoice_blockers`:
    - The same-hire check compares with every other live draft in either order: joining dates less than 30 days apart mean the same hire.
    - Only earlier drafts make a hire a rehire, and only then do the rehire terms apply.
  - Regressions (14 tests in `tests/db/closing.test.mjs`):
    - An original draft and an eligible later rehire draft are both marked sent.
    - Overlap is refused in reverse order: an application joining 15 days before an invoiced one is the same hire.
    - A hire invoiced after a later one is never treated as its rehire. The later one then becomes a rehire, and under terms without a rehire fee it can no longer be sent.
    - Both new tests fail against the previous migration and pass with the fix.
  - **Staging passed on `41fe5e5`:** [CI 48729620916](https://github.com/Rish866/KaamSetu/actions/runs/48729620916), all 7 jobs green. The real-Postgres job ran both new tests; 44 live specs passed. Locally: lint 0 problems, typecheck, unit 41, workers 10, db 202. The read-only dry-run result is recorded on PR #59.
- Not done: production dry-run and apply (owner approvals), CA-approved invoice format, real invoicing (on hold).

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
- **Staging passed on `bef5b6a`:** [CI 48583442490](https://github.com/Rish866/KaamSetu/actions/runs/48583442490), all 7 jobs green. The live-stack job ran `content: render with the real worker, approve, record the post, then a tracked link leads to one counted application` in 16.3 s; 42 live specs passed. Not merged and not in production.
- **Read-only production dry-run: passed** on `ce2619f` ([run 48594472813](https://github.com/Rish866/KaamSetu/actions/runs/48594472813), 10 Dec 2026 22:04 IST). Ref: `feat/phase-c-job-content @ ce2619f784a6`. The only planned migration was `202612150001_job_content.sql`. Pre-flight checks and the dry run passed; backup and apply were skipped as expected. Warnings: the Supabase CLI notice that `--linked` is deprecated (`--remote` in v4), and GitHub's Node.js 20 → 24 action runtime notice. Neither affects the result. The earlier waiting run 48590697233 was cancelled without running.
- **Content tracking production:** [apply 48594903144](https://github.com/Rish866/KaamSetu/actions/runs/48594903144) verified encrypted backup artifact 16429911553, applied only `202612150001_job_content.sql`, and passed the production catalog and public API checks. [PR #56](https://github.com/Rish866/KaamSetu/pull/56) passed [CI 48595039927](https://github.com/Rish866/KaamSetu/actions/runs/48595039927) and merged at `2384a98`. Social posting remains manual.
- Not done yet in Phase C: social API publishing (needs the founder's account grants).

### [PR #57](https://github.com/Rish866/KaamSetu/pull/57) (linked to PR #56) — verified employer invitations
- Migration `202612160001_verified_invitations.sql` on top of the existing marketplace invitations (unchanged): `private.invitation_details` (shift, response days and date, fit reasons, per-opening contact consent, withdrawal, reminder and overdue markers) and `private.invitation_events`. New functions: `invite_candidate_verified`, `respond_verified_invitation`, `withdraw_invitation`, `company_job_invitations`, `invitation_contact`, the service-only `invitation_reminders_run` (called by the ops worker) and the admin `ops_invitation_state`. `my_invitations` gains location, work mode, shift, fit, response promise, consent and open state. Reminder emails are optional mail.
- UI: Employer → Discover invite dialog asks for the shift and response days and lists the invitations for the job (name after acceptance, contact only with per-opening consent). Candidate → Applications shows the facts, the "also share my phone and email" choice, and Withdraw. Admin → Business Operations → Invitations shows the CRM history without candidate identity.
- Staging proof: `tests/db/verified-invitations.test.mjs` (6 tests) covers opted-in only, the shift and response-day rules, duplicate invitations, two employers unable to reach each other's records, candidates unable to use employer functions, profile-but-not-contact consent, contact with consent (logged), withdrawal stopping both, decline sharing nothing, closed and stale jobs, one reminder and one overdue notice mirrored into the CRM, the employer clearing overdue by deciding, and unchanged marketplace invitations. A live-stack spec runs the candidate and employer screens: facts shown → accept with contact sharing → employer reveals contact → withdraw → employer sees Withdrawn, with no name or contact.
- Local results: lint, typecheck, unit 41, workers 10, db 185, web build, browser 66.
- **Review fix, 11 Dec 2026 (before release):** the existing Applicants contact flow (`get_applicant_contact`) used only the global contact-sharing consent, so a candidate with global sharing on who accepted a verified invitation *without* ticking phone/email would have had contact exposed after shortlisting. The function now applies the per-opening choice whenever the application came from an accepted verified invitation (`private.invitation_contact_consent`), in both flows; withdrawal ends it. Direct applications and marketplace invitations keep the global rule. Regression tests (3 new, 9 in the file): global on + per-opening no → neither flow exposes contact and nothing is logged; per-opening yes with global off → both flows allowed, withdrawal ends both, other employers never; direct applications (global yes/no), a pending-then-direct application and marketplace invitations behave as before. The leak test fails against the previous migration and passes with the fix.
- **Staging passed on `c10c77b`:** [CI 48585044018](https://github.com/Rish866/KaamSetu/actions/runs/48585044018), all 7 jobs green. The live-stack job ran the verified invitation spec and the real-worker content spec; 43 live specs passed. The real-Postgres job ran the 6 invitation tests. Not merged and not in production.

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
