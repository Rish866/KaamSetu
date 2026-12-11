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
| Verified joining | "Candidate joined" confirmed by the other side, or a recorded KaamSetu decision (silence-based auto-confirmation does not count) | Both / founder |
| 30 active days | "Still working at day 30" confirmed the same way; no early exit or no-show | Both / founder |
| Invoice draft | One `ops_invoices` row per hire on the written terms of the contact who listed that vacancy; the terms are saved with the draft | Founder |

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

## One rule set, one draft per actual hire
- Closing & billing and Candidates & closing → Placements use the same invoice routine under a company lock, so
  retries on either screen, even at the same time, return one draft.
- A placement is billed only through the exact KaamSetu application it is linked to. With one possible application it
  is linked automatically; with several (for example two vacancies at the same company) the founder chooses with
  **Which application? → This one**. Founder-entered stages alone never produce an invoice.
- The same person at the same company again is the **same hire** when the two joining dates are less than 30 days
  apart, whichever was invoiced first (no second draft). Otherwise only an **earlier** hire makes it a **rehire**:
  billed only when that vacancy's written terms say a fee is charged again ("rehire fee" in the terms form), and only
  after its own joining and day 30 are verified. A later rehire never affects an earlier draft.
- Joining and day 30 qualify only when the other side confirmed them or KaamSetu recorded a decision with a reason.
  Confirmation by 7 days of silence does not count.
- Terms come from the contact who listed that vacancy; the terms used are saved on the draft.
- **Mark sent** re-checks eligibility. If anything changed after the draft (terms no longer recorded in writing, the
  company suspended, a milestone no longer confirmed), the draft cannot be sent until the record is fixed, or it is voided.
