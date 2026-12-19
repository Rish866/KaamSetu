# KaamSetu Phase 0 — read-only baseline

**Checked:** 2026-12-18  
**Updated:** 2026-12-19 (Production database `status` evidence, section 9)  
**Scope:** public repository, GitHub Actions metadata, committed documentation and worker source.  
**Not accessed:** Supabase production database, private Admin dashboard, Zoho mailbox, GitHub secrets or external account settings.  
**Safety:** no production writes, migrations, secret changes, email sends, DNS changes or public posts were performed.

## 1. Repository and release evidence

| Check | Observation | Confidence |
|---|---|---|
| Default branch | `main` currently points to `67044b405ec11b63330a142df636d13db0e141a3`. | GitHub read |
| Latest main commit | Merge of PR #63, whose first parent is `b5c368b33d032966f2a88436a4f05ee63929086f`. PR #63 records release evidence for PR #62; this is a documentation merge after the app release commit. | GitHub commit metadata |
| Website release evidence | Automation handoff records Pages run 48863152056 serving `b5c368b` and returning HTTPS 200 for the checked routes on 2026-12-12. This pass did not independently fetch the live site's version endpoint. | Committed handoff; not re-probed |
| Open product plan | PR #67 is open as a draft, based on `main`; no merge has occurred. | GitHub read |
| PR #67 CI | Run 50353486934 was in progress at the time checked. Web build/browser/accessibility, rollback website package, Deno type check and secret scan had passed; lint/types/unit/database/RLS, local Supabase UI journeys and migration/real-Postgres rehearsal jobs were still running. | GitHub Actions read |

Do not treat a CI pass as a production deployment or production database proof.

## 2. Employer sourcing — code-level facts

The current `scripts/workers/sourcing.mjs` implementation:

- supports Greenhouse and Lever public career-board feeds;
- filters job locations using a hard-coded Mumbai/MMR, Thane and Pune-area matcher;
- limits feed responses to 3 MB, uses request deadlines, validates identifiers and rejects incomplete or duplicate snapshots;
- scans Lever in pages of 100, up to 20 pages;
- records source links and posting dates for openings that pass the location filter.

**Implication:** this is a useful regional foundation, not nationwide coverage. The location policy and industry classification still need a separately tested implementation. A vacancy in a feed is not proof of an employer relationship or a verified hiring contact.

The committed automation handoff records a starter set of 10 Greenhouse/Lever feeds and six added boards. It also explicitly says the private current feed results were not inspected in that audit. Therefore the number of currently fresh, active and actionable vacancies is **not verified here**.

## 3. Worker and outreach evidence

The committed handoff records production worker runs on 2026-12-11 where:

- the worker executed on the then-current release;
- `sourcing_feeds_due=0`, so those runs did not prove a fresh feed scan/import;
- Zoho inbox connectivity/check was observed;
- automated Zoho sending remained disabled;
- `mail_watching=0`, so live CRM reply capture was not demonstrated.

These are dated historical observations, not a claim about today's live worker state. A new read-only check of the latest scheduled run and current Sourcing dashboard is still required.

**Outreach guardrail:** keep owner-reviewed, individual correspondence only. Do not enable automated Zoho sending, repurpose Resend for cold outreach, infer personal email addresses, buy contact lists or scrape gated job sites. Keep opt-outs and bounces suppressed.

## 4. Legal, candidate privacy and billing gates

The committed `docs/LAUNCH_READINESS.md` still marks lawyer approval of the privacy notice, terms and candidate/employer consent wording as a blocker. It also says fee activation needs CA/legal review, GST and invoice format, payment collection and written employer terms.

The automation handoff says the live employer pilot, real outreach and invoicing remain on hold. Fees must stay off until those gates are closed. Candidate discovery opt-in and per-opening contact consent must remain intact.

The legal sign-off state was not independently confirmed in this repository-only check. Treat it as **open until written evidence is recorded**.

## 5. Production checks still required (owner-side, read-only)

Complete these in the existing Admin / GitHub workflows. Do not paste credentials or service-role keys into chat.

1. **Production database:** open the existing Production database workflow and inspect status, current schema version and applied migration history. Run the read-only dry-run/preflight only. Do not select Apply.
2. **Latest worker run:** inspect the latest scheduled Background workers run and confirm whether sourcing feeds were due, scanned, imported, retried or skipped. A green run with zero feeds due is not proof of a fresh import.
3. **Sourcing dashboard:** in Admin → Business Operations → Sourcing, inspect feed health, last scan time, fresh openings, stale/closed openings and errors. Record counts and timestamp, not candidate personal data.
4. **Needs action:** in Admin → Business Operations → Needs action, inspect feed failures, stale openings, unanswered employer replies, consent decisions, failed tasks and hires ready for invoice. Record aggregate counts only.
5. **Legal pack:** obtain the lawyer's written approval of the current legal pack and record the approved document version/date. Until then, no public recruitment expansion or fee activation.
6. **Mailbox reply test:** keep the controlled owner-mailbox test on hold until the owner explicitly approves it. No send test is part of this baseline.

## 6. Exit decision

**Phase 0 is partially complete.** Repository and CI evidence has been reconciled enough to proceed with a non-production code-design task, but the production baseline is not signed off.

Safe next engineering task after this report: implement a configurable, unit-tested sourcing geography policy on a separate feature branch, retaining the current MMR-first default and existing feed safety limits. Do not add a new ATS provider or change production schedules until the location-policy tests and source terms review are complete.

## Evidence locations

- `docs/AUDIT.md` — historical production audit, last updated 2026-12-01.
- `docs/LAUNCH_READINESS.md` — launch, legal and fee gates.
- `KAAMSETU_AUTOMATION_PROGRESS.md` — later December implementation and release handoff.
- `scripts/workers/sourcing.mjs` — current feed scanning and location filtering.
- `.github/workflows/workers.yml` — scheduled worker execution path.
- PR #67 — zero-budget upgrade plan and its CI run.


## 7. Additional live production evidence collected after the first draft

A successful Background workers run was inspected directly from GitHub Actions:

- Run [50352851032](https://github.com/Rish866/KaamSetu/actions/runs/50352851032), started 2026-12-18 17:45 UTC, completed successfully on `main` at `67044b4`.
- The worker authenticated to the configured Supabase project and read production schema version **`202612190001`**. This is the latest migration filename present on the inspected `main` tree at the time of this check.
- The worker summary reported: `sourcing_feeds_due=0`, `mail_connected=1`, `mail_watching=0`, `mail_inbox_checked=1`, `mail_sending_disabled=1`, `ops_task_errors=0`, `needs_action_items=0`, `needs_action_founder=0`, and `scan_timeouts=0`.
- The same log showed the Zoho refresh-token environment value was empty. Therefore this run does **not** prove an active Zoho mailbox connection or CRM reply capture, despite the worker summary's mail-connected flag. Automated sending remained disabled.
- Because `sourcing_feeds_due=0`, this run proves the worker executed and read the production schema, but it does **not** prove that feeds were fetched or fresh vacancies imported during this run.
- This run did not run `supabase migration list`, `scripts/preflight.sql` or the production schema drift check. It is not a substitute for the Production database workflow's `status` or `dry-run` action.

**Updated status:** production worker access and schema version are now evidenced; production migration-history reconciliation, preflight and drift remain unverified. The next safe database check is the workflow's `status` action, followed by `dry-run` only if a migration comparison is required. Neither action applies migrations.

## 8. Execution limitation

The connected GitHub integration available to this assistant supports repository reads and file/PR operations, but does not expose the GitHub Actions `workflow_dispatch` operation. It therefore cannot start the Production database workflow itself. No workaround was attempted that would write to production or bypass the repository's audited workflow.

## 9. Production database status evidence (2026-12-19)

The outstanding read-only check from section 5, item 1 was completed on 2026-12-19.
The owner authorised running the Production database workflow with the `status`
action only, on branch `main` at commit `67044b4`; `apply` was not selected and no
production data, code, secrets or settings were changed. The run was held by the
production environment protection rule and released through that approval gate,
which confirms the gate described as pending in older documentation is now active.

- Run: [Production database #98](https://github.com/Rish866/KaamSetu/actions/runs/50440663311) — **success** (41s total).
- Migration history: 34 migrations listed, every local version identical to the
  remote version — no pending or missing migrations. Earliest `202611160001`;
  latest applied remotely and present locally: **`202612190001`**, matching the
  worker evidence in section 7.
- Pre-flight checks (`scripts/preflight.sql`): auth migration blocker rows **0**.
  Aggregate counts: profiles 148, companies 31, jobs 29, applications 26,
  resumes 21, consent_records 185.
- The `status` action skips the server-version and schema-drift steps, so drift
  remains unchecked; run the `drift` action if that evidence is required.
- Warnings only: Node.js 20 actions are being forced to Node.js 24, and the
  Supabase CLI `--linked` flag is deprecated in favour of `--project-ref`
  (installed CLI v3.2.0; v3.7.0 noted as available).

**Updated exit decision:** the production database baseline is now signed off —
production schema matches `main`, pre-flight is clean, and the approval gate is
active. Phase 0's remaining open items are the non-database checks in section 5
(latest worker/sourcing dashboard inspection, Needs action counts, legal pack
sign-off, mailbox reply test), which stay open until evidenced. The safe next
engineering task remains the configurable, unit-tested sourcing geography policy
on a separate feature branch, retaining the MMR-first default.
