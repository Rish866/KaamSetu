# Owner actions (only Aarvya Global Ventures LLP can do these)

One step at a time, in this order. Never paste a key or password into chat: enter it only on the website named.
Status of each step is recorded in docs/AUDIT.md.

## Hardening 2026-12: what only the owner can do (in this order)

**Update 2026-12-19:** items 1–3 below are DONE and verified — branch protection on `main` exists (PR required,
6 status checks, force-push/deletion blocked, no admin bypass); Dependabot alerts were already on and
Dependabot security updates were enabled 2026-12-19 (secret scanning + push protection on); the production
environment's required reviewer is the owner and the gate is active. Zoho reply tracking has been connected
since 2026-12-09 (rishabh@getkaamsetu.in, automated sending off), the sourcing registry holds 21 boards, and
production `schema_version` was `202612220001` before the funnel-metrics migration. Items 4–5 (Cloudflare
headers; email-confirmation/CAPTCHA decisions) remain open, as does the legal review.
The engineer's GitHub token cannot change repository settings (HTTP 403), and there is no Cloudflare account yet.
1. **GitHub → Settings → Branches → Add branch ruleset (or classic protection) for `main`:** require a pull request with
   1 approval (dismiss stale approvals); require status checks `Lint, types, unit, database and RLS tests`,
   `Migrations, upgrade rehearsal and DB tests on real Supabase Postgres (local stack)`, `Real UI journeys on a local
   Supabase stack (auth, storage, marketplace)`, `Edge Functions type check (Deno)`, `Web production build, browser,
   accessibility and responsive tests`, `Secret scan`; block force pushes and deletion. Allow administrators to bypass
   (you are the only maintainer and GitHub does not let an author approve their own PR).
2. **GitHub → Settings → Code security:** turn on Dependabot alerts and Dependabot security updates. Secret scanning and
   push protection are already on.
3. **GitHub → Settings → Environments → `production`:** add yourself as a required reviewer. From then on every
   "Production database" and "Live journey" run waits for your approval. ("Background workers" is deliberately not gated:
   it runs every 15 minutes.)
4. **Cloudflare (docs/CLOUDFLARE_HEADERS.md):** create the account, add `getkaamsetu.in`, check the records, switch the
   name servers at GoDaddy, create the header rule, the apex redirect and the Turnstile widget. Tell the engineer, who then
   verifies with `--require-headers` and wires the site key.
5. **Decisions:**
   * *Email confirmation in production* (off today): before turning it on, give the QA test addresses a real mailbox (for
     example a Zoho alias that catches `qa+…@getkaamsetu.in`), otherwise each live-journey run bounces confirmation mail on
     Resend. Then run "Production database" → `auth-config`, mode `apply`, tick "email confirmation".
   * *CAPTCHA in production*: needs a Turnstile widget in the Android/iPhone apps first (or accepting that the apps cannot
     sign in), and a way for the live journey to pass (a separate test site key in a staging project).
   * *Leaked-password protection*: needs the Supabase Pro plan (refused on the current plan, HTTP 402).

## Step 1 (done 2026-11-20: secrets added; status, backup and dry-run passed)
Add three repository secrets: GitHub → Rish866/KaamSetu → Settings → Secrets and variables → Actions → **New repository secret**:
* `SUPABASE_ACCESS_TOKEN`: create at supabase.com/dashboard/account/tokens (name it "KaamSetu GitHub Actions").
* `SUPABASE_DB_PASSWORD`: the database password of project `zrexqtzhdkkupyxmfqxd` (Supabase → Project Settings → Database; reset it there if unknown).
* `BACKUP_PASSPHRASE`: a long passphrase you invent and also save in your password manager. It encrypts the production backups (the repository is public).

Then say "secrets added". The engineer then runs `status`, `backup` and `dry-run` and reports the results before anything is changed.

## Step 2: approve and take part in the coordinated release (docs/RELEASE_PLAN.md)
One approval covers: merging PR #3, deploying the website, and applying migrations 202611200001–0006. Be available for
about 30 minutes at the OpenAI workspace with the Sites project for getkaamsetu.in open.
1. The engineer merges PR #3 and takes a backup. Nothing changes for users yet.
2. **You deploy the website** from `main` to the existing Sites project, the same way you published v1.3.0 (same project,
   same custom domains, same public audience). If Sites lets you upload a folder, you can instead upload the contents of
   the CI artifact `website-<merge sha>` (the engineer gives you the link and SHA-256 checksum). Say "deployed".
3. The engineer confirms the site shows "KaamSetu is being updated" on sign-in, then applies the migrations
   (about 6 minutes) and confirms sign-in works again. Expected sign-in downtime: 10–15 minutes. The home, privacy,
   terms and support pages stay up throughout.
4. If something goes wrong before the migration, you redeploy the previous version (Sites history, or the artifact
   `website-rollback-<sha>`) and nothing else changes.

## Step 3: test administrator for live verification
Create a separate account (for example qa-admin@getkaamsetu.in) on the website, give it the admin role, and add GitHub secrets `LIVE_ADMIN_EMAIL` and `LIVE_ADMIN_PASSWORD`. To grant the role, sign in with your own admin account → Admin → Access & matching → Grant role (needs the new account's user ID from the Users tab). If no admin account exists yet, the engineer will provide one SQL statement for you to run in the Supabase SQL editor.

## Step 4: background workers (nothing to do)
No secret is needed: the "Background workers" workflow uses the existing `SUPABASE_ACCESS_TOKEN`. It starts by itself
after the merge and does nothing until the migrations are applied.

## Step 5: email delivery with Resend Free ($0; 3,000 emails/month, 100/day)
1. Sign up at resend.com with the company mailbox.
2. Domains → Add domain → `getkaamsetu.in` (region of your choice). Resend shows DNS records (SPF/MX on a `send`
   subdomain, a DKIM TXT record, optionally DMARC).
3. GoDaddy → My Products → getkaamsetu.in → DNS → add each record exactly as shown. If the domain's nameservers are at
   Cloudflare (the site is served through Cloudflare), add them in Cloudflare DNS instead, with proxy **off** (grey cloud).
4. Wait until Resend shows the domain as **Verified** (minutes to a few hours).
5. API Keys → Create API key, permission "Sending access", domain `getkaamsetu.in`. Copy it once.
6. GitHub → Rish866/KaamSetu → Settings → Secrets and variables → Actions → New repository secret
   `RESEND_API_KEY` = that key. Do not paste it anywhere else.
7. Say "Resend added". The engineer runs `Production database` → `email-setup` (points Supabase Auth SMTP at
   smtp.resend.com:465 with this key) and sends a test password-reset email to the QA mailbox. The workers then deliver
   queued notification emails. Only after a confirmed delivery should email confirmation be turned on.
The free plan's 100/day limit is enough for the pilot; Resend Pro is the upgrade if daily volume grows.

## Step 6: malware scanning (nothing to buy)
Resumes are scanned by open-source ClamAV inside the "Background workers" GitHub workflow (no server, no cost). Resume
uploads stay **switched off** after the release. After the engineer has shown a production test file being scanned
`clean`, you (or another admin) switch them on in Admin → System with a reason. Decision for you and the lawyer: this sends
resume files to GitHub-hosted runners for a few seconds, so GitHub becomes a data processor for resumes.

## Step 7: mailboxes and legal
Create `support@getkaamsetu.in` and `privacy@getkaamsetu.in`. Send docs/PRIVACY.md (the "Items that need legal approval" list), `src/content/legal.ts` and docs/store/PRIVACY_DISCLOSURES.md to a qualified Indian lawyer.

## Step 8: Google Play
Create a Play Console developer account for the LLP (fee + identity verification), create app `com.rish866.kaamsetu`, enrol in Play App Signing, generate an upload keystore on your own computer and add the four `ANDROID_*` GitHub secrets (docs/RELEASE.md).

## Step 9: Apple
Enrol the LLP in the Apple Developer Program (fee; needs a D-U-N-S number), create the App Store Connect app, run `npx eas-cli@latest credentials` once on your computer, add GitHub secret `EXPO_TOKEN`.

## Step 10: pilot
Physical Android and iPhone devices for smoke tests, 3–5 employers and 20–50 candidates (docs/PILOT.md).

## Step 11: employer replies through Zoho (done 8 Dec 2026)
Zoho Mail is connected for reply tracking only (docs/ZOHO_MAIL_SETUP.md). KaamSetu never sends from it. Send each approved draft yourself from Zoho, then press **Mark as sent** in Review; replies, bounces and opt-outs are then tracked.

## Step 12: placements and fees
Decide your recruitment fee (for example a % of annual CTC) and agree it with each employer in writing. Record it in Admin → Business Operations → Candidates & closing → Fee terms & invoices. Before sending the first invoice, fill in GST (if registered) and bank details, and get the placement notice text in docs/PRIVACY.md reviewed.
