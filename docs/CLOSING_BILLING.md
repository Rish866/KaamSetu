# Closing and billing (Phase D)

Admin → Business Operations → **Closing & billing**. Migration `202612170001_closing_billing.sql`. It reuses the
existing records, so one vacancy, employer and candidate are followed end to end:

| Step | Existing record | Who acts |
|---|---|---|
| Vacancy | Sourcing feed, job link or hand-added vacancy | System / founder |
| CRM lead, draft, manual send, reply | `ops_leads`, `ops_lead_events` (Zoho reply tracking) | Founder |
| Employer permission and published job | Listings (`ops_listings`), verified email, founder authority check | Employer + founder |
| Candidate consent | Verified invitation (per-opening consent) or the candidate's own application; tracked post if any | Candidate |
| Interview | `propose_interview`, candidate confirms | Employer + candidate |
| Offer and annual CTC | Make offer, **Record offered CTC** (locks once joining is recorded) | Employer |
| Acceptance | Candidate accepts with joining-verification consent | Candidate |
| Verified joining | "Candidate joined" confirmed by the other side, auto after 7 days, or decided by KaamSetu | Both |
| 30 active days | "Still working at day 30" confirmed; no early exit or no-show | Both |
| Invoice draft | One `ops_invoices` row per hire on the employer's saved, written terms | Founder |

**Prepare invoice draft** is enabled only when nothing blocks it. The card lists the blockers: withdrawal or a closed
application, a missing CTC, a no-show or departure before day 30, unverified joining, an incomplete 30-day period,
day 30 not confirmed, no saved terms, or terms without a note of where they were agreed in writing. A retry returns
the same draft (one per hire, enforced by a unique key). Each hire has a **Full history** timeline from the sourced
vacancy through CRM, listing, invitation or application, interview, offer, milestones and the invoice. Milestones and
invoices also appear in the employer contact's CRM history.

Fee: the proposed 8.33% of annual CTC after 30 active days is only a suggestion. The amount uses the percentage saved
for that employer from their written agreement; the CA-approved invoice format (GST, bank details) is still
[FILL IN]. Drafts are never sent automatically, and the employer sees an invoice only after the founder marks it sent.
Live invoicing is on hold.
