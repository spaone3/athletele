# Athletele LIVE — comment bridge

Reads comments from your TikTok LIVE and forwards them to the `/stream` overlay
over Ably. Runs locally on the machine you stream from — it is **not** deployed
(a Vercel serverless function can't hold a long-lived WebSocket).

```
TikTok LIVE ──(tiktok-live-connector + signing)──▶ bridge ──(Ably)──▶ /stream overlay
```

The overlay does all the matching, moderation and scoring. The bridge only
publishes `{ username, text }` per comment. If the bridge dies, the overlay keeps
cycling rounds — it never freezes.

## Setup (once)

```bash
cd bridge
npm install
cp .env.example .env      # then edit .env
```

Fill in `bridge/.env`:
- `TIKTOK_USERNAME` — the account you go live from.
- `ABLY_API_KEY` — the **same** key the site uses (Vercel → `ABLY_API_KEY`). In
  local dev you can leave it blank; the bridge falls back to `../.env.local`.
- `SIGN_API_KEY` — optional but recommended: a **free** EulerStream key
  (https://www.eulerstream.com). Without it you share a rate-limited pool and
  will hit 429s on long sessions.

## Run

Start it **after** you're live on TikTok:

```bash
npm start
```

It connects, forwards comments, and reconnects automatically (exponential
backoff, jitter, hard back-off on a 429, and a 10-minute silent-socket watchdog).
If you're not live yet it waits and keeps checking. `Ctrl+C` to stop.

## Test without going live

```bash
npm run replay
```

Publishes scripted comments to Ably every 1.5s (no TikTok connection), so you can
confirm the overlay is receiving and scoring guesses. Open the overlay at
`http://localhost:3000/stream?key=<KEY>&feed=off` (the `feed=off` silences the
built-in fake feed so you only see bridge comments).

## Notes

- Keep it running on the same PC as Live Studio; a laptop is fine.
- The bridge reuses your site's Ably app, so its comments land on the same
  `athletele:live:stream` channel the overlay already listens to.
- You are responsible for comments shown on your stream — the overlay only ever
  renders matched player names and screens usernames, but keep the admin room's
  **Kill switch** and **Block** within reach.
