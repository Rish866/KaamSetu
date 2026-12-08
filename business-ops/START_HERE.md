# KaamSetu founder dashboard

Open [Founder dashboard](http://127.0.0.1:8790/) on the computer that runs it. On Windows, start it from the repository by running `powershell.exe -NoProfile -File business-ops/start.ps1`. On another operating system, use Node 24 and run `node business-ops/server.mjs`.

On this PC, the **KaamSetu Founder Dashboard** task starts it after Windows sign-in. To manage it, open **Start**, search for **Task Scheduler**, open **Task Scheduler Library**, and select **KaamSetu Founder Dashboard**. Choose **Run** to start it, **End** to stop it, or **Disable** to prevent future automatic starts.

The dashboard listens on the local computer. Keep the process running for queue processing and the first daily snapshot after midnight IST. Files and the SQLite database are in `business-ops/.runtime/`. This directory is ignored by Git. For a consistent manual backup, stop the dashboard and publisher, then copy the entire runtime folder to an access-controlled location. Restore the copy with the services stopped. Use the start command to resume from disk.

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

Windows uses the offline eSpeak NG WebAssembly package when available. Otherwise it uses an installed Microsoft voice for the selected language. Review Hinglish pronunciation before publishing. FFmpeg, ffprobe and a Devanagari font are required for the full pipeline. On Linux install FFmpeg, eSpeak NG and DejaVu / Noto fonts. Set overrides with `KAAMSETU_FFMPEG`, `KAAMSETU_FFPROBE`, `KAAMSETU_ESPEAK` or `KAAMSETU_ESPEAK_WASM`. On this PC the launcher picks up the binaries and speech package from `%LOCALAPPDATA%\KaamSetuOpsMedia`.

GitHub Actions runs tests with a disposable CRM. A private long-running Node host with a persistent disk is the next cloud step. Keep the service on loopback behind a private, authenticated access layer. GitHub Pages is static and this backend requires a persistent writable disk. An n8n installation can later call approved private endpoints when it replaces a real manual step. A second workflow engine is optional.

For a production Supabase or admin issue, open [GitHub Actions](https://github.com/Rish866/KaamSetu/actions) and review **Production database**. Then open [KaamSetu](https://www.getkaamsetu.in/) and sign in, select **Admin**, and verify your account. The dashboard here has a separate runtime and does not grant production roles.

## Connect the admin website

1. On a private Node host, run `node business-ops/server.mjs` with `KAAMSETU_OPS_MODE=integrated`, `KAAMSETU_OPS_SITE_ORIGIN=https://www.getkaamsetu.in`, `KAAMSETU_OPS_SUPABASE_URL` set to the existing project origin and `KAAMSETU_OPS_SUPABASE_PUBLIC_KEY` set to its publishable key. Set `KAAMSETU_OPS_DATA` to a private persistent directory. Integrated mode verifies an active admin against Supabase on every API and media request.
2. Route `/ops-service/*` on the same HTTPS website to port 8790 on that host. Strip `/ops-service` when forwarding and preserve the original Host, Authorization, Origin and methods. Keep these responses out of proxy caches. GitHub Pages can continue to serve the website through this proxy. The operations server itself stays on loopback.
3. To move the local records, pause the local queue and wait for active tasks to finish. Run `node business-ops/snapshot.mjs PRIVATE_NEW_FOLDER`, upload that folder to the private host, and use it as `KAAMSETU_OPS_DATA`. Confirm lead, draft and video counts before resuming on one host. Keep the snapshot outside Git and public web folders.
4. Once staging works and the founder approves production, open the [repository](https://github.com/Rish866/KaamSetu), select **Settings → Secrets and variables → Actions → Variables → New repository variable**. Enter `EXPO_PUBLIC_OPERATIONS_ENABLED` with value `true`. After the approved website deployment, use **Admin sign in → Business Operations**. Leave the variable unset or false until the proxy is configured.
5. Verify that the founder’s account can enter **Admin** with its existing credentials. Check one existing draft and download one video. Confirm a candidate or employer account is redirected from `/admin/operations` and receives a denial when calling the operations API directly.
