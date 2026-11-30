# Phase 3 — AI Social Media Manager: Architecture, Costs & Timeline

**For:** Ahmad bhai / Marina Muse International · **Status:** proposal for approval, nothing built or switched on yet
**Platforms:** Facebook Page, Instagram Business, YouTube channel

The specification (section 19) asks for this document *before* development. Nothing in Phase 3 touches production until each phase below is approved in writing, the same way WhatsApp was rolled out.

---

## 1. Summary

The social media manager is built **inside the existing Marina Muse platform**, not as a separate app. It reuses what already works:

- **The product catalogue** is the main content source. Posts and videos come from real products, real photos and real approved policies.
- **Marina AI (Gemini)** already writes grounded replies, blogs and SEO text, and already refuses to invent prices or policies.
- **The Training tab and approved policies** become the Business Knowledge Base.
- **Approvals, audit log, owner email alerts and the 15-minute job runner** are already in production and become the scheduling and approval engine.
- **Dashboard:** a new *Marina AI → Social* section.

This keeps the cost low, avoids a second login and database, and the AI already knows the products.

---

## 2. What the official APIs allow, and what they do not

The specification (section 15) asks us to identify anything the APIs cannot do before building it.

| Feature | Facebook | Instagram | YouTube |
|---|---|---|---|
| Image post | Yes | Yes | n/a |
| Carousel | Yes (multi-photo) | Yes (up to 10 items) | n/a |
| Video / Reels | Yes | Yes (Reels) | Yes (long-form) |
| Shorts | n/a | n/a | Yes (vertical, ≤ 3 min) |
| Stories | **Limited**: Page photo/video stories only, no stickers or links | Yes: image/video stories, **no stickers, polls or links** | n/a |
| Scheduled publish | Yes | Yes (we publish at the scheduled time ourselves) | Yes (`publishAt`) |
| Read comments | Yes (webhook) | Yes (webhook) | Yes (polling; YouTube has no comment webhook) |
| Reply to comments | Yes | Yes | Yes |
| Private messages (DMs) | Messenger: reply within **24 h** of the customer's last message (7 days with the human-agent tag) | Instagram DM: reply within **24 h** | YouTube has **no DMs** |
| Analytics | Reach, impressions, engagement | Reach, impressions, plays, saves | Views, watch time, likes (Analytics API) |
| Thumbnails | n/a | Reel cover image | Yes, custom thumbnails (channel must be phone-verified) |
| Playlists, category, tags | n/a | n/a | Yes |

**Important limits to know before approving:**

1. **YouTube audit:** a new Google Cloud project's uploads are **locked to Private** until Google completes an API compliance audit (free; usually 1–4 weeks). We apply on day 1 of Phase 1. Until it passes, videos upload as Private and you click *Public* in YouTube Studio.
2. **YouTube quota:** 10,000 units per day by default. One upload costs about 1,600 units, so **1 video per day plus comment replies fits**. More needs a quota increase request.
3. **Meta App Review:** publishing, comments and DMs need Meta to approve the permissions. The business is already verified for WhatsApp; App Review usually takes 1–3 weeks and needs a screen-recording demo, which we prepare.
4. **Instagram:** the account must be an **Instagram Business account linked to the Facebook Page**.
5. **Music:** no API provides licensed music. We use a licensed royalty-free music pack stored on the server (one-time purchase, or free CC0 tracks). The YouTube Audio Library cannot be used automatically.
6. **No browser automation or scraping** will be used, per section 15.

---

## 3. Architecture

```
                    ┌──────────── Marina AI → Social (dashboard) ────────────┐
                    │ Overview · Calendar · Content · Engagement · Knowledge │
                    │ base · Analytics · Settings (Auto / Approval mode)     │
                    └───────────────┬───────────────────────────┬────────────┘
                                    │                           │
   Daily job (cron, IST) ──► A. Content engine          D/E/F. Engagement engine ◄── Meta webhooks
   catalogue + knowledge base   topic plan → FB / IG / YT     comment/DM → intent → knowledge   (comments, Messenger,
   + content history            content (separate per         base → Gemini reply → safety     Instagram DMs)
                                platform) → images/video      check → send or wait for         YouTube comments
                                → validation → approval?      approval → save conversation     (polled every 15 min)
                                         │
                                         ▼
                              B. Publisher (every 15 min): due items → format check → platform API
                                 → save post ID → status → retry ×3 → notify on failure
                                         │
                              C. Video worker (FFmpeg on the server, one job at a time)
```

**Building blocks (all on the existing server and MongoDB):**

| Part | Technology |
|---|---|
| App, dashboard, API | Existing Next.js 15 app, new `lib/social/*` modules |
| Database | Existing MongoDB: `social_accounts`, `social_content`, `social_posts`, `social_comments`, `social_conversations`, `social_audit` |
| Jobs and scheduling | Existing `/api/ai/jobs` cron every 15 min (IST schedule logic), plus a separate PM2 worker for video rendering |
| Text AI | Gemini (already in use): topics, captions, scripts, SEO, replies |
| Images | Product photos first; Gemini image generation (Imagen) for graphics and thumbnails |
| Voiceover | Google Cloud Text-to-Speech (natural voices, English/Hindi) |
| Subtitles / speech-to-text | Gemini audio transcription |
| Video assembly and editing | **FFmpeg** on the server: scenes, Ken-Burns product shots, captions, music, intro/outro, pause removal |
| AI-generated video clips (optional) | Google Veo, only if approved: expensive, see costs |
| Tokens | Encrypted in MongoDB (AES-256-GCM, key in `.env.local`), refreshed automatically, alert on failure |
| Notifications | Dashboard, owner email (existing), Telegram bot (optional) |

**Safety rules (same as WhatsApp):** every platform has its own on/off flag and starts **OFF**. There is one global approval mode, every send and publish is audit-logged, there is a duplicate-post and duplicate-reply lock per item, and the AI never replies to its own comments (prevents loops). Replies respect the 24-hour windows. Complaints, negative or uncertain messages go to a human. Prices only come from the catalogue or knowledge base.

---

## 4. How each workflow works

**A. Daily content (no topic needed from you).** A 30-day content plan rotates categories: product spotlight, educational/how-it's-made, FAQ, buying guide, customer-use ideas, B2B/wholesale lead post, festival and seasonal, and brand story. It tracks what was posted so topics and products don't repeat. For each day it writes **three separate pieces**:
- **Facebook:** a conversational post with a discussion question and CTA.
- **Instagram:** a hook first line, a carousel or Reel, and up to 15 hashtags.
- **YouTube:** a script, a search-optimised title, a description with timestamps and links, tags, and thumbnail text.

**B. Publishing.** At the configured IST time per platform, the publisher posts, saves the post ID, and retries up to 3 times on temporary errors. If it still fails, it marks the post failed and emails you.

**C. Video.**
- **You upload a video:** the original is kept untouched. The AI transcribes it, cuts silences and filler, adds subtitles, a hook title card, an end CTA card and background music, makes a vertical Short version, and creates a thumbnail and SEO text.
- **No video:** the AI writes a script, records a voiceover, builds scenes from product photos and generated graphics, adds subtitles and music, and renders a 30–60 s Short or a 3–6 min long-form video.

**D/E/F. Comments and DMs.**
- **Intent types:** question, product enquiry, pricing, praise, complaint, negative, spam, irrelevant, business opportunity.
- **Routine replies:** praise, FAQs and product questions get automatic, varied replies.
- **Pricing:** replies give approved prices only, otherwise invite a DM.
- **Escalated to a human:** complaints, negative feedback and uncertain messages are flagged with an email alert, and admin can take over any conversation.
- **Ignored:** spam is hidden or left alone.
- **Languages:** English, Hindi, Hinglish and European languages.
- **Leads:** potential buyers go into **AI Leads**, the same as WhatsApp.

---

## 5. Estimated monthly running cost

Based on 1 post per day per platform (≈ 90 publishing activities/month), about 30 videos/month and a few hundred comments and DMs.

| Item | Option | Approx. per month |
|---|---|---|
| Meta Graph / Messenger / Instagram APIs | Official | **Free** |
| YouTube Data & Analytics API | Official | **Free** (within quota) |
| Gemini text (content, replies, SEO) | Existing key | ₹500 – ₹1,500 ($6–18) |
| Image generation (thumbnails, graphics, ~90/month) | Gemini / Imagen | ₹300 – ₹800 ($4–10) |
| Voiceover (~30 videos) | Google Cloud TTS | ₹0 – ₹1,500 ($0–18; free tier covers most) |
| Video rendering | FFmpeg on our server | Free; server upgrade may be needed (+ ₹800 – ₹2,000) |
| Royalty-free music pack | One-time | ₹0 – ₹4,000 once |
| **Recommended total** | | **≈ ₹2,000 – ₹6,000 / month** |
| *Optional* AI-generated video clips (Veo) | Google Veo | **₹25,000 – ₹60,000+** for 30 × 30 s Shorts; not recommended at first |

**Recommendation:** make videos from real product photos and footage, with AI voiceover and graphics. This looks more genuine for handicraft and export products and costs about 1/20th of fully AI-generated video. Veo can be added later for selected videos.

---

## 6. Timeline (about 9–10 weeks)

| Phase | Work | Duration | Live / approval gate |
|---|---|---|---|
| 1. Platform integration | Meta app permissions, Instagram link, YouTube OAuth, webhooks, token encryption, App Review and YouTube audit submissions | Week 1–2 | Connect only; nothing is posted |
| 2. Content engine and knowledge base | Knowledge base (text + documents), content plan, platform-specific captions/hashtags/SEO, calendar | Week 2–4 | Drafts only, in the dashboard |
| 3. Publishing automation | FB, IG, YouTube publishing, scheduling, retries, failure alerts | Week 4–5 | **Approval mode**: you approve each post |
| 4. Video creation | Upload-and-edit pipeline, generated videos, voiceover, subtitles, thumbnails | Week 5–7 | Videos as Private/unlisted for review |
| 5. Engagement automation | FB/IG comments, Messenger, Instagram DMs, YouTube comments, human takeover | Week 7–8 | Replies as drafts first, then auto for routine replies |
| 6. Dashboard and analytics | Overview, calendar, engagement inbox, analytics, notifications, daily summary | Week 8–9 | Read-only |
| 7. Testing and production | Tests with the **real connected accounts**, duplicate/loop tests, error recovery, test report, documentation | Week 9–10 | Switch to Automatic per platform with your written OK |

Meta App Review and the YouTube audit run in parallel. If they take longer, only the go-live dates move.

---

## 7. What we need from Marina Muse to start

1. **Facebook Page:** add the developer as Page admin (or use the existing Business Manager system user, which we extend).
2. **Instagram:** convert to a **Business** account and link it to the Facebook Page.
3. **YouTube:** the Google account that owns the channel, so it can sign in once to approve access. Phone-verify the channel for custom thumbnails.
4. **Brand voice:** 3–5 example posts you like, words to avoid, and the posting times per platform (default IST: Facebook 11:00, Instagram 19:00, YouTube 17:00).
5. **Knowledge base:** anything not already on the website (offers, wholesale terms, FAQs).
6. **Raw videos:** a shared folder for workshop/product footage, if you want Scenario A.
7. **Notifications:** emails, and whether to use Telegram.
8. **Decisions:**
   - Video style: product photos + AI voice (recommended), or Veo AI video (expensive).
   - Start mode: Approval mode (recommended).
   - Music: a free CC0 pack or a paid licence.

---

## 8. Deliverables (section 19)

1. Working system inside the admin dashboard.
2. Source code in the existing GitHub repository.
3. API integrations (Meta, Instagram, YouTube).
4. Content workflow.
5. Video workflow.
6. Publishing workflow.
7. Comment and DM workflows.
8. Dashboard.
9. Setup and deployment guide.
10. Test report with real accounts.
11. Monthly cost report from actual usage.
