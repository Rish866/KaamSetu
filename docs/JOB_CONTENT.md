# Job Reels, captions and tracked links (Phase C, part 1)

Admin → Business Operations → **Content**. Migration `202612150001_job_content.sql`. ₹0: it reuses the cloud video
worker (FFmpeg, eSpeak NG, DejaVu Sans and Noto Sans Devanagari on GitHub Actions) and the private `ops-media` bucket.

1. **Prepare videos** for a published listing (one the employer confirmed and you approved). Choose English, Hindi
   and/or Hinglish and the channel. The script uses only the confirmed facts: title, area and city, salary range and
   period, shift, "details confirmed by the employer", "apply free". One video per job, language and channel.
2. The worker renders each video at 1080 × 1920 with voice, `subtitles.srt`, `thumbnail.jpg` and `caption.txt`. A
   failed render retries automatically (three attempts).
3. **Approve selected** approves every selected video that has rendered. Videos for a job that has closed are skipped.
   Approving from Review works the same way.
4. **Posting is manual for now.** Instagram (Graph API content publishing) and LinkedIn (company-page posting through
   the Community Management API) need a business account, an app and app review before KaamSetu could post. Until you
   grant that access, download the files, post the video with the caption (it contains the tracked link), then paste
   the post link. The same post link cannot be saved for two videos, and a saved link changes only through Correct.
5. **Applications per post.** The tracked link is `https://www.getkaamsetu.in/candidate/job?id=<job>&ref=<code>`.
   The browser keeps the code (local storage only) through sign-in; after the candidate applies to that job, the app
   reports it once. The database counts it only for a real application to that job made after the visit and within
   30 days. Visits and clicks are not tracked.
