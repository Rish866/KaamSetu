# Security model and evidence

## Principles
* The app holds only the **publishable** key. Every authorisation decision is made in PostgreSQL (RLS, column grants, `security definer` functions with `search_path = ''`).
* All sensitive state changes (company verification, job moderation, application stages, interviews, invitations, consent, resumes, roles, privacy) go through validated, audited functions. Clients cannot write those tables directly.
* `private.audit_events`, consent records, application events, job events and contact disclosures reject UPDATE, DELETE and TRUNCATE by trigger, including for the table owner (a superuser can still disable triggers; this protects against application and operator mistakes, not a compromised superuser).
* Candidate contact details are released only by `get_applicant_contact`, which requires an approved company, a recruiter or owner role, a shortlisted (or later) stage, **and** the candidate's latest `contact_sharing` consent. Every release is logged and visible to the candidate.
* Employers can see candidates only if they applied to the employer's job or currently consent to discovery. Discovery results never include name, email, phone or resume.
* Resumes, profile photos and company evidence live in private buckets. Resume objects are readable only when the resume is registered, not deleted and `scan_status = 'clean'`, by its owner or by recruiters of an approved company the candidate applied to (enforced in the storage SELECT policy, migration 0004). Downloads use 60-second signed URLs (expiry not yet verified against Supabase Storage). Uploads require an active account.

## Test evidence (local; CI re-runs the same suites)
| Area | File | Tests |
|------|------|-------|
| RLS isolation, privilege escalation, storage policies, literal handling of SQL metacharacters, grants | `tests/db/rls.test.mjs` | 16 |
| State machines, contact disclosure, discovery, admin roles | `tests/db/workflow.test.mjs` | 9 |
| Matching components, hard filters, ranking, fairness, governance | `tests/db/matching.test.mjs` | 10 |
| Feed, profile, resume review, export/deletion, reports, team, notifications, admin | `tests/db/product.test.mjs` | 10 |
| Fixes for each independent-review finding incl. v1.3.0 upgrade path | `tests/db/review-fixes.test.mjs` | 15 |
| Database-simulated 19-step journey (SQL + RLS roles, **no UI**) | `tests/db/journey.test.mjs` | 20 |
| Formatting, error redaction, password policy | `tests/unit/format.test.ts` | 9 |
| Resume structural inspection, DOCX/PDF text extraction, skill suggestions | `tests/unit/resume-core.test.ts` | 6 |
| Email templates, subject safety, provider and scanner adapters (fake HTTP) | `tests/unit/email.test.ts` | 7 |
| Local production build: route guards, honesty checks, weak-password rejection, axe on 5 public pages, 3 viewports, console/CSP | `e2e/smoke.spec.ts` | 32 |

All database tests run on PGlite with an emulation of Supabase roles and tables. They prove SQL, RLS and grants. They do **not** exercise
GoTrue (sessions, refresh, rate limits, enumeration behaviour), the Storage HTTP API (signed-URL expiry, MIME enforcement), Edge Functions at runtime, or email delivery.

## Staging checks that need a real Supabase project (not yet run)
- [ ] Signed URL returns 400/403 after 60 seconds.
- [ ] Upload of a `.exe` renamed `.pdf`: refused by the app (signature check); through the raw API it is accepted when declared as PDF and then rejected by the worker (`not_a_pdf`); wrong declared types and oversize files are refused by the buckets (local stack spec).
- [ ] Session refresh works after 1 hour; inactivity timeout signs the user out.
- [ ] 31st sign-in attempt within the rate-limit window is throttled.
- [x] Password `password12` is rejected server-side (2026-12-01: 422 `weak_password`, no user created).
- [ ] Email change requires confirmation from both addresses.

## Known gaps and decisions (reviewed 2026-12-01)
* **Malware scanning works.** Resumes are scanned by the background worker with the ClamAV command-line scanner (Docker
  image, bundled signatures) plus structural checks; verified in production on 2026-11-25 (go-live test 9/9, run
  45597894838), uploads switched on since. Until a file is scanned it stays quarantined. The ClamAV REST adapter in
  `supabase/functions/_shared/scanner.ts` is not used.
* **Email works.** Outbound app and Auth mail via Resend on `send.getkaamsetu.in` since 2026-11-24 (runs 45366612896, 45367289078).
* **Email confirmation:** on in `supabase/config.toml` and the local test stack; **off in production** until the QA test
  addresses have a mailbox (otherwise every live-journey run bounces confirmation mail on Resend). One command turns it on
  (`auth-config` with email confirmation; docs/OWNER_ACTIONS.md).
* **Production Auth (applied 2026-12-01, run 46618824678):** passwords at least 10 characters with lower, upper and digit
  (was 6, no rules), reauthentication for password change, redirect list `https://www.getkaamsetu.in/reset-password` only,
  Auth email 10/hour. Server refusal of weak passwords checked with the public API (422 `weak_password`).
* **CAPTCHA:** Cloudflare Turnstile on sign-up, sign-in, reset request and the password re-check (web, when
  `EXPO_PUBLIC_TURNSTILE_SITE_KEY` is set); config enables it with the secret from env. **Not yet active in production**:
  it needs a Turnstile site (Cloudflare account) and the secret in Supabase. **Decision needed before enabling:** the
  Android/iPhone apps have no Turnstile widget, so production CAPTCHA would stop the apps from signing in or up; and
  the production live journey cannot pass a real Turnstile challenge non-interactively.
* **Leaked-password protection:** not enabled; Supabase refuses it on the current plan (HTTP 402, "available on Pro Plans and up").
* **CSP:** `script-src` has no `'unsafe-inline'`; `scripts/csp-hash.mjs` adds the sha256 of Expo's one inline hydration
  script at build time (browser test asserts no violations). `style-src` still allows `'unsafe-inline'` (React Native Web
  writes styles at run time). The CSP is a `<meta>` tag, which cannot set `frame-ancestors`.
* **HTTP security headers (HSTS, X-Frame-Options, frame-ancestors, nosniff, Referrer-Policy, Permissions-Policy):
  not sent** (checked by `verify-production.mjs`; reported, required only with `--require-headers`). GitHub Pages ignores `public/_headers`. They need the Cloudflare proxy described in
  docs/CLOUDFLARE_HEADERS.md. Until then the site can be framed (clickjacking) and has no HSTS beyond the browser's HTTPS upgrade.
* **Uploads:** the app checks file signatures before upload (`src/lib/file-signature.ts`) and the buckets limit declared
  types and sizes (migration 202612010001). Storage does not inspect content, so a client that bypasses the app can
  still store a renamed file declared as PDF; the worker's structural check then rejects it (`not_a_pdf`) and it is never served.
* **Open review items (medium/low):** a job id can be probed through `report_job` existence errors (ids are random
  UUIDs); identical company identifiers across companies are not flagged; default privileges for objects created by
  `supabase_admin` are Supabase-managed. `job_feed`/`search_candidates` now filter before scoring (migration 202612010002).
* **Repository settings:** secret scanning and push protection on. Branch protection, Dependabot alerts/security updates and
  the approval gate on the `production` environment are owner actions (the engineer's token gets HTTP 403).
* **Supply chain:** every GitHub Action is pinned to a commit SHA; Dependabot (npm, actions) weekly; CI fails on high
  or critical `npm audit --omit=dev` findings. 3 moderate findings remain in Expo build tooling (minimatch via
  @expo/fingerprint); npm's suggested fix is an SDK downgrade, so they are accepted until Expo ships a patch.

## Independent penetration test checklist (for an external tester)
- [ ] Attempt to read or modify another user's rows through the REST API with a valid JWT (all tables in `public`).
- [ ] Attempt every `public.*` RPC as anon, candidate, employer (other company), viewer, moderator, support, privacy.
- [ ] Attempt to self-grant `private.app_roles` or flip `profiles.account_kind`/`status`.
- [ ] IDOR on application, interview, invitation, resume, privacy-request IDs.
- [ ] Storage: list, read and delete across folders and buckets; path traversal in object names.
- [ ] Signup and login enumeration (messages must not reveal whether an account exists).
- [ ] Brute force and credential stuffing against `/auth/v1/token`.
- [ ] Stored XSS via headline, job description, notes, company description (React escapes output; verify the email worker's HTML escaping).
- [ ] CSP, clickjacking (`frame-ancestors`), HSTS on the production domain.
- [ ] Email worker and unsubscribe functions: auth bypass, token guessing.
- [ ] Review `.github/workflows/workers.yml` and `production-database.yml` secret handling (secret key fetched at run time and masked; never written to artifacts).
