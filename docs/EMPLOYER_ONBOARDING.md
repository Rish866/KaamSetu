# Employer onboarding: vacancy → CRM → permission → published job

Admin → Business Operations. Everything runs on the existing Supabase project, GitHub Actions workers and Zoho Mail
(reply tracking). No paid service is used. Migration `202612140001_employer_onboarding.sql`.

## 1. Find vacancies
- **Daily feeds** (Sourcing → Last 30 days): public Greenhouse Job Board and Lever Postings APIs, which employers
  publish for exactly this purpose. Feeds added on 10 Dec 2026 because they listed openings in our cities that day:
  Zeta, Mindtickle (Lever); Druva, Rubrik, Databricks, Groww (Greenhouse). Together with Guidepoint, Paytm, Meesho
  and Coupa there are 10 feeds (limit 40). Only Mumbai, Navi Mumbai, Thane and Pune openings are kept.
- **Paste a job link** (Sourcing → Add a vacancy): a `job-boards.greenhouse.io/…/jobs/…`, `boards.greenhouse.io/…` or
  `jobs.lever.co/…/…` link. The board is registered if new; the next worker run (≤ 15 min) confirms the job, its city
  and posting date. Status: waiting, imported, not found in our cities, or retrying.
- **Add by hand**: from the employer's own careers page or job post. LinkedIn, Naukri, Indeed, Glassdoor, foundit and
  Shine pages are refused as sources: reusing their listings needs that site's permission (no free, permitted API).
  The same page entered twice is one vacancy. Re-check it ("Still listed") within 48 hours of preparing a draft, or
  "Mark closed" to withhold its draft.
- Openings older than 30 days, closed, unchecked for 48 hours, or from a paused feed cannot get a draft.

## 2. CRM lead and English draft
"Add to CRM" with the employer's published business email and the page that publishes it. One lead per email,
however many openings. The introduction draft appears in Review. Approve, copy it into Zoho Mail, send it yourself,
then press **Mark as sent**. Replies, bounces and opt-outs are tracked automatically and stop follow-ups.

## 3. Employer permission (Listings)
After the employer replies with interest: Listings → **Ask an employer** → pick the contact → check title, city,
salary, shift → **Prepare permission email**. Copy the email (it contains a private link valid for 14 days, shown
only once) and send it from Zoho to the same business address. The link proves the employer controls that mailbox.

The employer's page (`/confirm-listing`) asks them to check and correct: company and registered name, job title,
city and area, salary range and period, shift and hours, work mode, employment type, vacancies, hire-by date,
skills and description; and who gives permission (name, designation, work email at the same domain). They tick the
permission box and confirm, or decline (optionally "do not contact us again", which opts the lead out).

Needs action shows each listing with owner, deadline and exceptions: **Reminder due** after 3 days without an
answer ("Prepare reminder" makes a new link; the old one stops working), **Expired** after 14 days, and **Decision
overdue** when a confirmed listing waits more than 2 days for you.

## 4. Approve and publish
**Approve and publish** is possible only after the employer's recorded permission. It creates (or reuses, for the
same email domain) a verified company with a domain verification record, publishes the job with the confirmed
details (shift and area in the description, closes after the hire-by date), marks the lead onboarded and invites the
permission giver's work email to the company. The first person to accept becomes the company owner and can then add
colleagues. **Withhold** (with a reason) stops a listing at any point before publication.

## Limits and decisions
- Real outreach and publication for real employers are on hold with the pilot. Everything above is proven in
  staging with synthetic data (`tests/db/onboarding.test.mjs`, `e2e/confirm-listing.spec.ts`, `e2e/live/operations.spec.ts`).
- LinkedIn, Naukri and Indeed imports remain out of scope until a documented, permitted interface is available at
  no cost.
- The employer confirmation wording (`2026-12-10-listing-v1`) is part of the lawyer review.
