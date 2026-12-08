# Zoho Mail connection (owner, one time, ~10 minutes)

Admin → Business Operations → **Email & CRM** sends founder-approved drafts from your Zoho Mail address and reads replies
from contacts you emailed. The GitHub `workers` job does this every 15 minutes (`scripts/workers/mail.mjs`). Until the
steps below are done, the worker records `mail_not_configured` and does nothing; you can still send drafts yourself and
use "Mark as sent" / "Log reply".

Zoho India data centre is assumed (`accounts.zoho.in`, `mail.zoho.in`). If your Zoho login is on `zoho.com`, use the
`.com` addresses below and set the repository variable `ZOHO_DC` to `com`.

## Step 1 — Self Client banao (Create a Self Client)

1. Open https://api-console.zoho.in and sign in with the Zoho account that owns the sending mailbox.
2. **Add Client** → **Self Client** → **Create** → OK.
3. **Client Secret** tab: copy the **Client ID** and **Client Secret**. Kisi ko mat bhejna (do not share these).

## Step 2 — Code generate karo (Generate a grant code)

1. Same Self Client → **Generate Code** tab.
2. Scope (copy exactly):
   `ZohoMail.messages.CREATE,ZohoMail.messages.READ,ZohoMail.accounts.READ`
3. Time duration: **10 minutes**. Description: `KaamSetu mail worker`. **Create** → choose your mail account → copy the code.

## Step 3 — Refresh token lo (Exchange the code within 10 minutes)

Run on your computer (replace the three values):

```bash
curl -s -X POST "https://accounts.zoho.in/oauth/v2/token" \
  -d grant_type=authorization_code -d code=PASTE_CODE \
  -d client_id=PASTE_CLIENT_ID -d client_secret=PASTE_CLIENT_SECRET
```

The reply has `refresh_token` (long-lived, keep it secret) and `access_token` (valid 1 hour). If you see
`invalid_code`, the code expired: repeat Step 2.

## Step 4 — Account ID lo (Find your mail account ID)

```bash
curl -s "https://mail.zoho.in/api/accounts" -H "Authorization: Zoho-oauthtoken PASTE_ACCESS_TOKEN"
```

Copy `accountId` of the mailbox you want to send from (the entry whose `primaryEmailAddress` is that address).

## Step 5 — GitHub me save karo (Add secrets and a variable)

GitHub → `Rish866/KaamSetu` → **Settings** → **Secrets and variables** → **Actions**.

Secrets tab → **New repository secret** (four times):

| Name | Value |
| --- | --- |
| `ZOHO_CLIENT_ID` | Client ID from Step 1 |
| `ZOHO_CLIENT_SECRET` | Client Secret from Step 1 |
| `ZOHO_REFRESH_TOKEN` | `refresh_token` from Step 3 |
| `ZOHO_ACCOUNT_ID` | `accountId` from Step 4 |

Variables tab → **New repository variable**: `ZOHO_FROM` = the sending address, e.g. `rishabh@getkaamsetu.in`
(must be an address of that Zoho account). Add `ZOHO_DC` = `com` only if you are not on zoho.in.

## Step 6 — Check and start

1. Actions → **workers** → Run workflow → task `mail`. The run should pass. Admin → Email & CRM should show
   "Inbox checked … ago". If it shows "Inbox sync problem", the text under it says what failed
   (`zoho_token_failed` = wrong client/secret/refresh token or wrong data centre).
2. Set the daily limit (start with 10–20; new domains get flagged for spam if they send many cold emails at once).
3. Click **Start sending**. Only drafts you approved are sent. **Stop sending** stops it immediately.

## What is read from the inbox

Only messages from employer contacts KaamSetu emailed, plus bounce notices about them. KaamSetu stores the subject and
Zoho's short summary (max 300 characters). A reply stops follow-ups; a bounce or "unsubscribe / not interested"
blocks all further emails to that contact.

## Revoking

To disconnect: https://accounts.zoho.in → Security → Connected Apps (or the API console) → delete the Self Client, and
delete the four `ZOHO_*` secrets. The worker goes back to `mail_not_configured`.
