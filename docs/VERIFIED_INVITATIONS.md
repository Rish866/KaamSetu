# Verified employer invitations (Phase C, part 2)

Migration `202612160001_verified_invitations.sql`. Built on the existing marketplace invitations, which keep working unchanged.

- **Who can invite:** an owner or recruiter of an approved company, for a published job confirmed in the last 30 days
  (Employer → Discover → Invite to apply). Only candidates who switched on employer discovery can be invited, once per
  job, within the existing daily quota.
- **What the candidate sees** (Applications → Employer invitations): job, company, salary range, location, work mode,
  the shift the employer stated, up to three rule-based reasons it matches (from the same match score candidates see)
  and how many days the employer will take to respond after acceptance.
- **Consent per opening:** before acceptance the employer sees only the masked profile. **Accept and apply** shares the
  profile for that opening (it creates the application). Phone and email are shared only if the candidate also ticks
  "share my phone and email with this employer for this opening"; each view is logged in `contact_disclosures`.
  **Withdraw** ends the application and stops contact sharing. **Decline** shares nothing.
- **One rule in both employer flows:** for an application that came from an accepted verified invitation, the
  candidate's per-opening phone/email choice governs both "Show phone and email" on the invitation and Applicants →
  contact after shortlisting. The global contact-sharing setting never overrides it, and withdrawal ends it. Direct
  applications and marketplace invitations keep the existing rule (shortlisted and global contact sharing).
- **Reminders and overdue:** the ops worker runs `invitation_reminders_run()`. It sends the candidate one reminder after
  3 days, and tells the employer once when its promised response date has passed while the application is still
  applied or viewed. Employers make every hiring decision; KaamSetu never changes an application stage.
- **CRM:** every step is in `private.invitation_events` and the audit log. Admin → Business Operations → Invitations
  lists them without candidate identity. Steps for an employer onboarded through Listings also appear in that
  contact's CRM history.
