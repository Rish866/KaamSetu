# KaamSetu founder dashboard

**Use it at [www.getkaamsetu.in](https://www.getkaamsetu.in/login?role=admin) → sign in as admin → Business Operations.**
It runs in the cloud on the existing services, free: the data lives in Supabase (admin-only, migration
`202612090001`) and the existing background workers (GitHub Actions, every 15 minutes) prepare the daily report,
follow-up drafts, agent packets and videos. Your PC can stay off. Nothing is emailed or published automatically:
every draft and video waits for your approval, and approved drafts are sent by you from your own mailbox.

The older local version (`node business-ops/server.mjs`, SQLite in `business-ops/.runtime/`) still works for
offline testing and is what the "Business operations smoke test" workflow exercises. It is not connected to the
website and holds its own separate data. If you kept leads or drafts in it, enter them again in the website dashboard.

## Daily use

- **Employer CRM.** Enter a recent opening from the employer's careers page or verified public listing. Save the source URL and date checked. Select **Draft email** for an English partnership email. Set the contact to **contacted** and choose a follow-up date after an authorized message. The worker prepares one draft for that date and leaves it for review. Moving the date or marking a reply withdraws the old follow-up draft. Recording an opt-out keeps the suppression in place and withdraws related drafts.
- **Agent tasks.** Select a specialty and enter a brief and due date. The dashboard prepares a work packet. Run the named repository skill in Codex, then record the reviewed result in the dashboard. The local queue prepares the packet. Actual AI work uses your Codex session.
- **Topics.** Use the Market Research skill to check fresh primary sources and record dates and URLs. Use the Content skill to draft all three language versions. Start with the scripts in [starter-content.md](starter-content.md).
- **Video.** Enter a script, choose a language and select **Generate review package**. Review the MP4, thumbnail, subtitles and caption. The renderer uses original brand cards, offline speech and FFmpeg. Listen to the voice track and confirm the facts before approving a draft. Due dates are planning dates.
- **Reporting.** Marketing figures, API usage and costs currently use manual entries. The daily snapshot records the queue and CRM at the time it ran. A snapshot appears at the next start if the dashboard was off at midnight.
- **Pause.** **Pause queue** prevents new tasks from starting and blocks new publication attempts. Work that has already started can finish. **Resume queue** releases queued tasks. Failed local jobs retry at most three times and can be requeued manually.

## Connect publishing only when ready

The CLI connects to YouTube, Instagram and LinkedIn through their official APIs. Live credentials, scopes, account ownership and provider responses remain to be verified. Approval in the dashboard and a separate explicit publishing command are both required. YouTube creates a private upload for review. Instagram and LinkedIn submission can publish publicly. Only run the command for a confirmed account and destination.

| Provider | Account and approval steps |
| --- | --- |
| YouTube | In [Google Cloud Console](https://console.cloud.google.com/) choose your project, open **APIs & Services → Library**, and enable **YouTube Data API v3**. Open **Google Auth Platform → Clients** to configure an OAuth client. Sign in as the correct channel owner and authorize the upload scope through the OAuth flow. Set the resulting access token as `KAAMSETU_YOUTUBE_TOKEN` for the current shell. Review the private upload under **YouTube Studio → Content** before changing visibility. [Official guide](https://developers.google.com/youtube/data/guides/uploading_a_video) |
| Instagram | In [Meta for Developers](https://developers.facebook.com/apps/) open your app, set up **Instagram API with Facebook Login for Business**, and connect a professional account to your Facebook Page. Request the publishing permission and complete review where required. Supply the Page access token, professional account ID and selected API version via `KAAMSETU_INSTAGRAM_TOKEN`, `KAAMSETU_INSTAGRAM_ACCOUNT` and `KAAMSETU_META_API_VERSION`. [Official guide](https://developers.facebook.com/documentation/instagram-platform/content-publishing) |
| LinkedIn | In [LinkedIn Developers](https://www.linkedin.com/developers/apps) open your app and check **Products** for the required posting access. Authorize the organization or member publishing scope and verify the company page role. Supply the access token, owner URN and supported API version via `KAAMSETU_LINKEDIN_TOKEN`, `KAAMSETU_LINKEDIN_OWNER` and `KAAMSETU_LINKEDIN_VERSION`. [Official guide](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api) |

Keep credentials in a password manager or on your approved private host's secret store. Do not paste them into a chat, the dashboard or GitHub issues. The command is `node business-ops/publish.mjs VIDEO_ID CHANNEL --publish-approved`. The task ID is the part after `/media/` in that video's download link. If the dashboard shows **needs reconciliation**, check the platform's account first. Retries are deliberately manual because a platform can accept a request even if the response is lost. The local publication receipt table preserves the previous attempt.

## Runtime and hosting

* **Cloud (what the website uses):** Supabase tables in the private schema, reachable only through `ops_state` and
  `ops_action`, which refuse everyone except platform admins. The worker task `ops` (scripts/workers/run.mjs) calls
  `ops_tick`; when a video is queued, the workflow installs FFmpeg, eSpeak NG and fonts, renders it and stores the
  files in the private `ops-media` bucket (opened from the dashboard with 5-minute links). Emergency pause stops all
  of it. Free-plan limits: GitHub may delay scheduled runs, and a Supabase Free project pauses after a week with no
  activity (the 15-minute workers keep it active).
* **Local (testing only): Windows uses the offline eSpeak NG WebAssembly package when available, otherwise an installed Microsoft voice. Review Hinglish pronunciation before publishing. Overrides: `KAAMSETU_FFMPEG`, `KAAMSETU_FFPROBE`, `KAAMSETU_ESPEAK`, `KAAMSETU_ESPEAK_WASM`.

For a production Supabase or admin issue, open [GitHub Actions](https://github.com/Rish866/KaamSetu/actions) and review **Production database** and **Background workers**.

## Connect the admin website

Nothing to connect: the dashboard is a normal admin screen of the website. No separate server, no Cloudflare Worker,
no DNS or nameserver change. The Cloudflare zone created during the earlier attempt is not used by this setup (GoDaddy
still serves DNS); it remains available for the security-header work in docs/CLOUDFLARE_HEADERS.md.
