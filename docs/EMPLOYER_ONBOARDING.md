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
only once) and send it from Zoho to the same business address.

**The link proves only that someone has the link** (it can be forwarded). On `/confirm-listing` the employer checks
and corrects the job details, names who gives permission and gives that person's work email: their own address at
the same business domain, or, when we wrote to a personal mailbox (Gmail, Yahoo, Outlook, Rediffmail and similar),
exactly that address. They confirm, or decline (optionally "do not contact us again", which opts the lead out).

**Verify the exact work email.** The named person then signs in to a KaamSetu employer account whose verified email
is exactly that address (or creates one and confirms the sign-up email) and presses **Yes, I gave this permission**
on the employer home. Nobody else can verify it: not the inbox that received the link, not a colleague at the same
domain, not an unverified sign-up.

Needs action shows each listing with owner, deadline and exceptions: **Waiting to verify**, **Reminder due** after
3 days without an answer ("Prepare reminder" makes a new link; the old one stops working), **Expired** after 14 days,
and **Decision overdue** when a verified listing waits more than 2 days for you.

## 4. Approve and publish (founder)
Available only after the work email is verified. Email checks do not prove authority, so before publishing you
check that the person may hire for the company (for example, call the number on the company website) and record how,
then tick the authority box. For a personal mail domain you must also enter the company's GSTIN or CIN; personal
domains never create a domain verification and never link two employers to one company. Business domains get a
domain verification record that names the verified email and your authority note.

Publishing creates (or reuses, for the same business domain) the verified company, publishes the job with the
confirmed details (shift and area in the description, closes after the hire-by date), marks the lead onboarded and
creates **one owner invitation bound to the verified person** (their account and email). Only that person can accept
it, once, from their employer home; the company row is locked during acceptance, so concurrent clicks cannot create
two owners, and a forwarded invitation is useless to anyone else. Ordinary team invitations never create an owner.
A later listing for a company that already has an owner creates no new owner invitation. **Withhold** (with a
reason) stops a listing at any point before publication.

## Limits and decisions
- Real outreach and publication for real employers are on hold with the pilot. Everything above is proven in
  staging with synthetic data (`tests/db/onboarding.test.mjs`, `e2e/confirm-listing.spec.ts`, `e2e/live/operations.spec.ts`).
- LinkedIn, Naukri and Indeed imports remain out of scope until a documented, permitted interface is available at
  no cost.
- The employer confirmation wording (`2026-12-10-listing-v2`) is part of the lawyer review.
