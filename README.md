# Athletele

**A daily sports trivia game: guess the mystery athlete from their career stat line.**

▶️ **Play it at [athletele.com](https://athletele.com)**

![Athletele](web/og-image.png)

Each puzzle shows an athlete's season-by-season stats with the team column hidden. You get three guesses, and every miss reveals one season's team. It covers the **NBA, NFL, MLB and NHL**, with over 43,000 players going back as far as 1876.

- **~5,000 monthly visitors**, peaking at 3,000–4,000 in a day
- **Daily** and **Infinite** modes, with **Active** and **All-Time** player pools and team filters
- **Real-time head-to-head multiplayer** in public or private lobbies of up to 8 players
- **Athletele LIVE**: a stream overlay where viewers play by typing guesses in TikTok LIVE chat

---

## Tech stack

| Layer | Tech |
|---|---|
| Frontend | Vanilla JavaScript, HTML, CSS (light/dark theming), PWA manifest |
| Backend | Vercel serverless functions (Node.js) |
| Real-time | Ably pub/sub and presence |
| Storage | Redis (community stats, lobby directory, match snapshots) |
| Data pipeline | Python (requests, pandas, BeautifulSoup) |
| Hosting | Vercel |

## Engineering highlights

### Multiplayer with no game server
Head-to-head matches run entirely over **Ably pub/sub**, with no dedicated game server.
- **Client-side host election:** one player's browser acts as host and enforces lobby capacity and round transitions. Lobby state travels in the host's presence data.
- **Scoped auth:** `api/ably-token.js` gives each player a **one-hour token limited to a single lobby's channel**. The root API key never reaches the browser.
- **Duplicate-message handling:** message handlers dedupe on the Ably message ID, so a resent message is never applied twice.
- **Reconnect recovery:** the host saves a **Redis** snapshot at each round transition, so a player who reloads mid-match can rejoin. Every Redis call fails safe, and a live match never depends on Redis being up.

### Data pipeline
Python scrapers collect and normalize career stats from public sources (the MLB Stats API, NBA stats, nflverse, and archived reference pages) into one sport-agnostic JSON schema.
- Normalized decades of franchise moves and team-code changes (e.g. the Houston Oilers vs. the modern Texans) so historical seasons show the correct team logo.
- Found and fixed a silent data-loss bug: an upstream schema change had zeroed out goalie stats, and incomplete archive captures had dropped about **4,000 NHL player-seasons**. The scraper now picks the most complete capture.

### Performance
- **Cut Vercel bandwidth by about 85%.** By default the site ships a small active-players dataset and only loads the full all-time file when a player asks for it, with in-flight request deduplication.
- Datasets load lazily per sport and are cached on the client.

### Deterministic daily puzzles
Everyone gets the same daily player through a seeded pick from the eligible pool. Because a data or rule change would shift the seed's result, a pinning mechanism (`DAILY_OVERRIDES`) locks in already-published days so an update never swaps the answer mid-puzzle.

---

## Project structure

```
web/        Static site Vercel serves (game UI, multiplayer, LIVE overlay, guides)
api/        Vercel serverless functions (Ably tokens, lobbies, stats, snapshots)
lib/        Shared server code (Redis client, lobby helpers, profanity filter)
bridge/     Local TikTok LIVE → Ably comment bridge (not deployed)
tests/      Node tests for the LIVE guess matcher and chat moderation
fetch_*.py  Data scrapers (run at dev time)
build_*.py  Build the JSON datasets served from web/data/
```

## Running locally

```bash
npm install
cp .env.example .env.local   # add your own Ably key and Redis URL
npx vercel dev
```

Single-player works without any keys. Multiplayer needs `ABLY_API_KEY`. Without `REDIS_URL`, the Redis-backed features turn off and everything else keeps working.

Run the tests:

```bash
node tests/matcher.test.js
node tests/moderation.test.js
```

---

Built by **Samuel Paone**. Team logos and league names belong to their respective owners. This project isn't affiliated with the NBA, NFL, MLB or NHL.
