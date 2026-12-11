# Needs action (founder queue)

Admin → Business Operations opens on **Needs action**. Migration `202612180001_needs_action.sql`. Items are derived
live from the existing queues and CRM (nothing is copied), one per underlying record, so resolving an item in its own
section removes it. Each item shows what is needed, the owner (You, Employer, Candidate, Worker), the due time in IST
and an **Open …** button for the section that resolves it (also linkable as `/admin/operations?section=…`).

| Item | Appears when | Resolved by |
|---|---|---|
| Operations paused | Emergency pause is on (listed first) | Resume operations |
| Career feed failing | An active feed has an error and no success for 26 hours (a single failure retries quietly after 2 hours) | A successful scan, or pausing the feed |
| Zoho reply tracking failing | The inbox sync reported an error | The next successful sync |
| Approve introduction / follow-up / video | A draft or video is in Review | Approve or withhold |
| Send from Zoho, then Mark as sent | An introduction is approved but not sent | Mark as sent |
| Failed after 3 attempts | A worker task gave up | Retry |
| Employer replied | A reply is recorded and nothing followed (note, link, status, send) | Any of those |
| Check authority and publish | The employer confirmed and verified their work email | Publish or withhold |
| Employer has not answered / verified | Link 3 days old or expired; or confirmed but unverified for 3 days (owner: employer) | A reminder link, or withhold |
| Candidate allowed sharing | A placement is consented | Show details to share |
| Candidate has not answered | 7 days after asking (the worker already reminded once at day 3) | The candidate's answer, or Drop |
| Employer response overdue | A verified invitation passed the employer's promised date | The employer moving the application on |
| Disputed milestone | A hiring record is disputed | Open Hiring disputes and resolve the selected milestone |
| Confirmed only by silence | Joining or day 30 needs a KaamSetu decision | Record KaamSetu decision in Closing & billing |
| Day 30 not recorded | A week after day 30 (owner: employer) | Reporting day 30 or an early exit |
| Ready to prepare invoice draft | Nothing blocks billing and no draft exists | Prepare invoice draft |
| Draft no longer eligible | Something changed after the draft was made | Fix the record or void |

The ops worker (`ops_routine_run`, every 15 minutes) sends the one-time candidate reminder and, once per IST day when
anything needs you, one notification "KaamSetu: N item(s) need your action" to active admins. Both are in-app
notifications. While operations are paused it does nothing. Logs show `needs_action_items`, `needs_action_founder`,
`consent_reminders` and `needs_action_digest_sent`.

## Straight to the record (migration 202612190001)
- Each item's **Open …** button goes to `/admin/operations?section=…&focus=<record>`. Review, Listings and Closing &
  billing show that record first, with a highlighted border. Hiring disputes open Admin → Hiring with that dispute first.
- The daily notification says how many items need you and names the first one. It has an **Open** button: with one
  item it opens that record; with more it opens Needs action. The candidate consent reminder opens the candidate's
  Notifications. Both are in-app only and create no email.
- A newly added feed that fails its first scans retries quietly every 2 hours. It is listed only after 26 hours
  without any success since it was added.
