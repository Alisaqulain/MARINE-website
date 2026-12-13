# Phase 3 — AI Social Media Manager: Setup & Deployment Guide

Deliverable 9 of the Phase 3 proposal. Everything below is **off by default**. Each step needs Ahmad bhai's approval, as agreed on 2026-12-02.

## 0. Rules (unchanged)

- Use a **dedicated Meta app** ("Marina Social") with its own system user. Never use the WhatsApp app or its token.
- Secrets go **only through Bitwarden**. Never paste them in chat or email.
- **Never copy a local `.env.local` to the server.** Add only the lines listed here.
- Facebook and Instagram posts need approval each time. YouTube uploads are **Private**. Replies are **OFF**.
- `SOCIAL_LIVE_PUBLISHING_APPROVED` stays **false** until Ahmad bhai approves the final test results. While it is false:
  - Facebook and Instagram publishing is blocked.
  - YouTube is forced to Private.
  - Replies are off.

## 1. Server prerequisites (one time)

```bash
sudo apt-get install -y ffmpeg fonts-dejavu-core
mkdir -p /var/www/excelpro/data/social /var/www/excelpro/data/music
```

- **Optional:** put royalty-free or CC0 `.mp3` tracks in `data/music`. Do not use paid music without approval.
- **nginx:** raise the upload limit so product and raw videos can be uploaded, then reload nginx:
  ```nginx
  client_max_body_size 110M;
  ```
  ```bash
  sudo systemctl reload nginx
  ```

## 2. Meta (Facebook + Instagram)

1. In Meta for Developers, create the app **Marina Social** as a Business type app.
2. Add these products: Facebook Login for Business, Instagram Graph API and Webhooks.
3. In Business Settings → System users, create **marina-social-bot**.
   - Give it the Page (Full control) and the Instagram account.
   - Generate a token with these permissions: `pages_manage_posts`, `pages_read_engagement`, `pages_show_list`, `instagram_basic`, `instagram_content_publish`, `instagram_manage_comments`, `pages_manage_engagement`.
4. Make sure the Instagram account is a **Business** account and is linked to the Facebook Page.
5. Set up the webhook. It is only needed when replies are approved later.
   - Callback URL: `https://marinamuseinternational.com/api/social/webhook`
   - Verify token: the value of `SOCIAL_WEBHOOK_VERIFY_TOKEN`.
6. Submit App Review with a screen recording of the approval flow from admin. This usually takes 1–3 weeks.

## 3. YouTube

1. Use the same Google Cloud project, or a new one.
   - Enable the **YouTube Data API v3** and the **YouTube Analytics API**.
   - Create an OAuth client of type Web app.
   - Redirect URI: `https://marinamuseinternational.com/api/admin/social/youtube`
2. In Admin → Marina AI → Social, click **Connect YouTube**. The channel owner signs in once.
   - Scopes: `youtube.upload`, `youtube.readonly` and `yt-analytics.readonly`.
   - The page shows the refresh token. Copy it to Bitwarden.
3. Apply for the YouTube API compliance audit. It is free. Until it passes, uploads stay Private anyway.

## 4. `.env.local` lines to add on the server

Add these lines only. Get the values from Bitwarden.

```env
# Phase 3 — all off until approved
SOCIAL_ENABLED=                      # later: facebook,instagram,youtube
SOCIAL_LIVE_PUBLISHING_APPROVED=false
SOCIAL_PUBLISH_MODE=approval
SOCIAL_REPLY_MODE=off
SOCIAL_POST_TIMES=facebook=11:00,instagram=19:00,youtube=17:00
SOCIAL_DAILY_TARGET=facebook=1,instagram=1,youtube=1

SOCIAL_META_GRAPH_VERSION=v23.0
SOCIAL_META_PAGE_ID=
SOCIAL_META_PAGE_TOKEN=
SOCIAL_INSTAGRAM_ACCOUNT_ID=
SOCIAL_META_APP_SECRET=
SOCIAL_WEBHOOK_VERIFY_TOKEN=

YOUTUBE_CLIENT_ID=
YOUTUBE_CLIENT_SECRET=
YOUTUBE_REFRESH_TOKEN=
YOUTUBE_CHANNEL_ID=
YOUTUBE_PRIVACY=private

GOOGLE_TTS_API_KEY=                  # AI voiceover (free tier first; cost estimate before paid use)
GOOGLE_TTS_VOICE=en-IN-Neural2-A
SOCIAL_MEDIA_DIR=data/social
SOCIAL_MUSIC_DIR=data/music
# Optional alerts
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
```

Then restart the app:

```bash
set -a && . ./.env.local; set +a; pm2 restart marina --update-env
```

## 5. Rollout stages (each one needs Ahmad bhai's OK)

| Stage | Change | Result |
|---|---|---|
| A. Connections | Fill in the Meta and YouTube values; leave `SOCIAL_ENABLED` empty | Admin → Social shows "connected" and nothing runs |
| B. Drafts | `SOCIAL_ENABLED=facebook,instagram,youtube` | The AI writes drafts and videos at the set times, and every draft waits for approval |
| C. Test posts | Approve 1–2 drafts per platform | Facebook and Instagram are blocked by the lock (shown in admin); YouTube uploads as Private |
| D. Live | `SOCIAL_LIVE_PUBLISHING_APPROVED=true` after the test results are signed off | Approved posts go live. Still one approval per post |
| Not allowed without separate written approval | `SOCIAL_PUBLISH_MODE=auto`, `SOCIAL_REPLY_MODE=auto`, campaigns, paid AI video | — |

The 15-minute job runner (`/api/ai/jobs`) already calls the social jobs. It does nothing until `SOCIAL_ENABLED` lists a platform.

## 6. Checks after each stage

- Admin → Marina AI → Social: the connection status, the lock banner and the draft list.
- `pm2 logs marina --lines 100`: no `ffmpeg failed` errors and no token errors.
- Every action shows in `ai_audit`.

## 7. Rollback

Set `SOCIAL_ENABLED=` (empty), then run `pm2 restart marina --update-env`. Nothing posts, and drafts are kept.
