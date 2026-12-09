# Zoho Mail connection (owner, one time, ~5 minutes)

Admin → Business Operations → **Email & CRM** connects to your Zoho Mail account for **reply tracking only**. Since migration `202612130001` KaamSetu cannot send from the mailbox: the legacy automated sender is removed from the worker, the database refuses to switch it on, and connecting a mailbox does not change that. You send an approved draft yourself from Zoho, then press **Mark as sent** in Review; the worker then records replies, bounces and opt-outs from that contact, which stop follow-ups. The [Zoho Mail usage policy](https://www.zoho.com/mail/help/usage-policy.html) excludes automated and marketing email. Use the mailbox for normal business correspondence, and follow the [automation handoff](KIRO_AUTOMATION_HANDOFF.md) for separately authorized outbound providers.

## Easy way: connect inside Admin (no terminal, no GitHub)

1. Open https://api-console.zoho.in and sign in with the Zoho account that owns the sending mailbox.
2. **Add Client → Self Client → Create**. On the **Client Secret** tab copy the **Client ID** and **Client Secret**.
3. **Generate Code** tab. Scope: `ZohoMail.messages.READ,ZohoMail.accounts.READ`,
   time **10 minutes**, description `KaamSetu reply tracking` → **Create** → copy the code.
4. Within 10 minutes: www.getkaamsetu.in → Admin → Business Operations → **Email & CRM** → **Connect Zoho Mail**.
   Paste Client ID, Client Secret, Code and your Zoho email, keep region `zoho.in`, press **Connect**.
5. Check that the box shows "Connected: your address", **Automated sending off**, and within 15 minutes "Inbox checked … ago" (the worker logs `mail_connected` and `mail_inbox_checked`). Keep any live reply test within an authorized mailbox and contact scope.

A connection made earlier with `ZohoMail.messages.CREATE` keeps working; the worker no longer uses that permission. Reconnect with the scope above if you want to remove it.

The `zoho-connect` Edge Function exchanges the code with Zoho on the server; the refresh token is stored in a private
database table that the app and API cannot read (only the background worker can). **Disconnect Zoho** deletes it. Common messages: "code expired" → generate a new code and paste it straight away;
"did not recognise this Client ID" → check the values or pick region `zoho.com`.

## Alternative: GitHub secrets (manual)

Use this only if you prefer not to store the connection in the database. Zoho India data centre is assumed
(`accounts.zoho.in`, `mail.zoho.in`); for `zoho.com` use the `.com` addresses and set the repository variable `ZOHO_DC`
to `com`. A connection made in Admin takes precedence over these secrets.

## Step 1 — Self Client banao (Create a Self Client)

1. Open https://api-console.zoho.in and sign in with the Zoho account that owns the sending mailbox.
2. **Add Client** → **Self Client** → **Create** → OK.
3. **Client Secret** tab: copy the **Client ID** and **Client Secret**. Kisi ko mat bhejna (do not share these).

## Step 2 — Code generate karo (Generate a grant code)

1. Same Self Client → **Generate Code** tab.
2. Scope (copy exactly):
   `ZohoMail.messages.READ,ZohoMail.accounts.READ`
3. Time duration: **10 minutes**. Description: `KaamSetu reply tracking`. **Create** → choose your mail account → copy the code.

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

## Step 6 — Verify reply tracking

1. In Admin → Email & CRM, confirm the sender is off before checking the worker. Use **Stop sending** if needed.
2. Check that the scheduled worker reports inbox activity and that replies from an authorized test contact appear in the CRM. If it shows "Inbox sync problem", inspect the status text. A `zoho_token_failed` result can indicate a credential or data-centre mismatch.

## What is read from the inbox

Only messages from employer contacts KaamSetu emailed, plus bounce notices about them. KaamSetu stores the subject and
Zoho's short summary (max 300 characters). A reply stops follow-ups; a bounce or "unsubscribe / not interested"
blocks all further emails to that contact.

## Revoking

To disconnect: https://accounts.zoho.in → Security → Connected Apps (or the API console) → delete the Self Client, and
delete the four `ZOHO_*` secrets. The worker goes back to `mail_not_configured`.
