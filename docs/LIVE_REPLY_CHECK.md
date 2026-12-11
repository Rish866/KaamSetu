# Live reply-capture check (not run; needs the owner's approval)

The no-send rehearsal runs on every PR in CI and on demand with `npm run test:rehearsal` (synthetic data, mock Zoho):
manual send recording, a reply captured once in the CRM, follow-up suppression, opt-out and bounce handling, and the
Needs action items. The live-stack specs `digest → Needs action → exact record` and `send tools on the approved draft`
cover the digest link and the send tools on mobile (390×844) and desktop (1366×900).

What CI cannot prove is that a real reply in the founder's Zoho inbox reaches the production CRM. The smallest
controlled live test uses only mailboxes the owner controls.

## Steps (about 30 minutes, ₹0)
1. **Owner:** pick a second mailbox you own (for example a personal Gmail). It must not be a real employer.
2. **Admin → Business Operations → Leads:** add a lead with that address, company "KaamSetu live check",
   role "Test", location "Navi Mumbai" and a source page you own (for example https://www.getkaamsetu.in/support).
3. **Review:** press "Prepare introduction draft" on the lead, approve it, then use **Open in email app** (or Copy
   draft) and send it from your Zoho Mail to that address. Press **Mark as sent**.
4. From the second mailbox, **reply** to that email with "Live check reply".
5. Wait for the next scheduled worker run (at most 15 minutes).
6. **Clean up:** in Email & CRM press "They asked to stop" for the test contact (opt-out), so it is never contacted again.

## Evidence it produces
- **Worker log** (GitHub Actions → Background workers, the first run after step 4): `mail_watching` ≥ 1 and
  `mail_events_recorded` = 1, with `mail_sending_disabled` = 1 and no `mail_sent`.
- **CRM history** for the test contact (Email & CRM → Show history): Added, Draft ready, Approved, Sent, then
  **Reply** with "Live check reply". The status changes to Replied and the next follow-up is cleared.
- **Needs action:** "Employer replied: KaamSetu live check" appears, then clears after you add a note.
- **Run again:** a second worker run records no second reply (`mail_events_recorded` absent or 0).

Record the run link and these observations in KAAMSETU_AUTOMATION_PROGRESS.md. Only then is live CRM reply capture
verified.
