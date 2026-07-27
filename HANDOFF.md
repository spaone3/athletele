# Athletele — Project Handoff Summary

A daily sports trivia game: players see a mystery athlete's season-by-season stat table (team column hidden) and guess who it is in 3 tries. Covers NBA, NFL, MLB, NHL. Live at athletele.com (Vercel), repo github.com/spaone3/athletele.

## Repo structure

```
athletele/
├── web/                      ← Vercel serves this as site root
│   ├── index.html            (game UI + #solo-view / #h2h-view, meta tags, AdSense)
│   ├── app.js                (single-player game logic)
│   ├── h2h.js                (head-to-head lobby + match engine)
│   ├── style.css             (CSS-variable theming, light/dark)
│   ├── h2h.css               (head-to-head styles, same variables)
│   ├── about.html, privacy.html   (AdSense-required content pages)
│   ├── ads.txt, robots.txt, sitemap.xml, manifest.json
│   ├── logos/                (self-hosted logos ESPN's CDN lacks)
│   │   ├── nba-sea.png       (SuperSonics — note: actually a WebP, 500x531)
│   │   ├── nfl-hou-oilers.png  (500x500 RGBA)
│   │   └── nfl-bal-colts.png   (500x500 RGBA)
│   └── data/{nba,mlb,nfl,nhl}.json   (all player data, loaded lazily)
├── api/                      (Vercel serverless functions)
│   ├── stats.js, record.js   (daily community counters)
│   ├── ably-token.js         (scoped Ably tokens for H2H lobbies)
│   ├── h2h-state.js          (H2H rejoin snapshot)
│   ├── h2h-lobbies.js        (public lobby directory)
│   └── h2h-metrics.js        (multiplayer usage counters)
├── lib/                      (shared by functions; outside /api so it isn't routed)
│   ├── redis.js, h2h.js, localenv.js, profanity.js
├── fetch_*.py / build_*.py   (data scrapers — dev-time only, committed)
└── vercel.json               (outputDirectory: web, cleanUrls)
```

`.gitignore` excludes `*.db`, `__pycache__`, the design source folder.
**Note:** `sports.db` (the MLB/NFL/NHL staging DB) is gitignored and no longer exists locally — a full MLB rebuild would mean re-fetching ~23k player careers. Use the incremental updater instead (below).

Current data volume: NBA 4,873 players (659 active) · MLB 23,507 (1,716) · NFL 6,644 (610) · NHL 8,585 (1,185).

## Data sources / APIs

| Sport | Source | Access method | Coverage |
|---|---|---|---|
| NBA | stats.nba.com official API (playercareerstats, playerprofilev2) | `curl_cffi` with `impersonate="chrome124"`, `verify=False`, NBA headers (Referer nba.com, x-nba-stats-origin, x-nba-stats-token). Plain requests/urllib get blocked. | 1946-47 → present |
| MLB | MLB Stats API (statsapi.mlb.com) | **Plain `requests` against the REST API** — the `MLB-StatsAPI` pip package is NOT installed and isn't needed. No key. | 1876 → present |
| NFL | 1999+: nflverse CSVs. Pre-1999: Pro-Football-Reference via web.archive.org | pandas read_csv; Wayback + BeautifulSoup (PFR is Cloudflare-blocked) | 1970 → present (skill positions QB/RB/WR/TE only) |
| NHL | Hockey-Reference via web.archive.org | Wayback + BeautifulSoup (HR is Cloudflare-blocked) | 1917-18 → present |

### Critical scraping techniques
- PFR & Hockey-Reference block direct access (Cloudflare Turnstile). Fetch through `https://web.archive.org/web/{year}/{url}`. For recent seasons use a snapshot from after the season ended (`end_year+1`).
- **Hockey-Reference renamed its goalie `data-stat` attributes** in modern (2024+) snapshots: `games_goalie`→`goalie_games`, `wins_goalie`→`goalie_wins`, `goals_against`→`goalie_goals_against`, `shots_against`→`shots_against_goalie`, `save_pct`→`save_pct_goalie`, `shutouts`→`goalie_shutouts`. `goals_against_avg` was unchanged — which is why a past scrape silently zeroed every goalie stat except GAA for 2022-23 → 2025-26. `fetch_nhl_hr_historical.py`'s ALIAS map now translates both schemas; `fetch_nhl_goalie_patch.py` repaired the 406 broken rows.
- stats.nba.com needs `curl_cffi` (TLS fingerprint impersonation). Modern player IDs sometimes return empty from playercareerstats but work via playerprofilev2.
- PFR hides secondary tables inside HTML comments — extract Comment nodes and re-parse.
- Per-team splits for multi-team seasons appear as `partial_table` rows (blank year) beneath the aggregate `full_table` row.
- Old team codes must be normalized (RAM→LAR, PHO→ARI, SFO→SF, NWE→NE) to match ESPN slugs.
- Scrapers cache to `%TEMP%/athletele_*_cache/` — reruns are cheap.
- Windows: `sys.stdout.reconfigure(encoding="utf-8")`; read JSON with `encoding="utf-8"`.

### MLB incremental updater — `fetch_mlb_update.py`
Bypasses `sports.db` entirely and patches `web/data/mlb.json` in place. Two jobs in one pass:
1. **Refreshes the current season** (`CURRENT_SEASON` constant). Per-team queries (`&teamId=`) because the league-wide split omits the team; the league-wide aggregate supplies the combined row for multi-team players.
2. **Tags every season row with `pos`** — the most-played fielding position that year (`group=fielding` returns one split per position with games; take the max), falling back to the position on the hitting/pitching split for DH-only seasons. ~151 season calls, 100% coverage (135,758 rows).

Responses cache to `%TEMP%/athletele_mlb_update_cache/`.

## Logos
- Current teams: hotlinked from ESPN CDN `https://a.espncdn.com/i/teamlogos/{sport}/500/{slug}.png`.
- Conference/league logos: ESPN has NBA east/west, NFL afc/nfc, MLB al/nl — but NOT NHL (text badge fallback).
- Relocated franchises map to current slugs via `TEAM_SLUG_ALIAS` (98.2% NBA coverage). ~14 defunct pre-1955 NBA teams show text.
- `LOCAL_LOGO` — self-hosted overrides keyed by abbreviation (SuperSonics).
- **`HISTORICAL_TEAMS` — year-aware overrides.** Some abbreviations now belong to a *different* modern franchise, so the current logo is flat-out wrong. Resolved by season start year (`through` = last year the rule applies):
  - `HOU` ≤1996 → Houston Oilers (became the Titans; the modern Texans are an unrelated 2002 expansion club)
  - `BAL` ≤1983 → Baltimore Colts (became the Indianapolis Colts; the Ravens arrived 1996)

  If the local file is missing, the cell falls back to the abbreviation as text with the full name on hover — never a misleading logo. To add a case: add a rule + drop a square RGBA PNG in `web/logos/`. The season year is threaded through `teamCellContent(teamVal, sport, year)` → `_singleTeamCell`.

  Same-franchise city moves (San Diego Chargers, Oakland Raiders, St. Louis Rams, Phoenix Cardinals, Vancouver Grizzlies…) deliberately still show the modern logo — only wrong-franchise collisions are overridden.

## Frontend architecture (app.js)
- Sport-agnostic: loads `data/{sport}.json` lazily (cached in `datasets`), renders columns from the JSON's `columns` config keyed by each player's `stat_type`.
- Modes: Daily (seeded per-day) + Infinite (random). Each has Active and All-Time pools.
- URL routing: `?sport=&mode=&pool=&era=&team=&mp=` (shareable, `history.replaceState`).
- localStorage: per-(sport,pool) streaks/stats, theme, reveal-toggle, reveal-mode, display-positions.
- Community stats & daily counter: Vercel Redis serverless functions (`/api/record`, `/api/stats`).

### Reveal mechanic
Each wrong guess reveals one season's team. `diversifyRevealOrder` ensures consecutive reveals show *different* teams. Reveal can be blurred (neutral league logo) or switched to conference (dropdown in the hint line).

**Team-filtered games** use `teamFirstRevealOrder`: the first reveal is a season with the *selected* team (confirming the franchise you filtered on), and the `used` set is pre-seeded with that family so the next reveal prefers a different team.

### MLB positions
A **"Display positions"** checkbox sits directly below the reveal line (MLB only, `updatePositionsToggleVisibility`). When on, `withPositionColumn` injects a `Pos` column immediately right of `Age`. Its cells unlock on the *same* `revealedIndices` as the team column — position and team reveal together. Position display is independent of the "reveal a team" blur toggle.

## JSON schema
```
{ "columns": { "default"/"hitting"/"pitching"/"skater"/"goalie": [{"key","label"}] },
  "players": [{ "id", "full_name", "is_active", "stat_type",
    "seasons": [{ "season", "team", "pos"?, ...stats }] }] }
```
- `team` is a string, or an array `["CHI","PIT"]` for multi-team seasons (with a parallel `team_stats` array of per-team splits).
- **MLB stores multi-team seasons as separate rows** — one aggregate row with `team: ""` plus one row per club — collapsed client-side by `collapseMlbSeasons` (PREPROCESS). Other sports arrive pre-collapsed.
- `pos` (MLB only) — most-played fielding position that season.
- NBA seasons are `"1996-97"` strings; NFL/MLB integers-as-strings; NHL `"2019-20"`.

## Eligibility (ELIGIBILITY object, app.js)

**Active pool** (currently-rostered players):
- NBA: a season averaging 8+ PPG
- NFL: a season with 400+ pass/rush/rec yards
- MLB: hitters 2 seasons of 300+ AB; pitchers 2 seasons of 125+ IP
- NHL: skaters a 20+ point season; goalies a 15+ game season

**All-Time pool** — career bar, applied to active and retired alike (the old "active players get in via the active threshold" superset was removed):
- NBA: 5+ seasons averaging at least the **Min PPG szn** value (default 10)
- NFL: 7,500+ career pass **or** 4,000+ career rush+rec
- MLB: hitters 500+ career G; pitchers 200+ career G or 500+ IP
- NHL: skaters 300+ G or 200+ pts; goalies 100+ G or 40+ W

**Daily All-Time is retired-only** (`!p.is_active && p._alltimeEligible`); **Infinite All-Time includes active players**. This asymmetry is intentional.

**Team-scoped All-Time** (`teamScopedEligible`) — must have played for the franchise, then:
- NBA: 1+ season hitting the Min PPG value *with that team*
- NFL: the **full-career** bar (yards need not be with the selected team)
- others: the career bar applied to only that team's seasons

### Guess pool vs solution pool
`getGuessPool` is always a superset of `getPool` — what you may *type* is broader than what can be the *answer*:
- Team selected → any player who ever played for that franchise
- NBA All-Time → any player with a single 10+ PPG season (answer still needs 5)
- otherwise → identical to the solution pool

Reference sizes: NBA All-Time guess 1,714 / solution 775. Celtics-filtered guess 515 / solution 118.

### Min PPG szn dropdown
NBA All-Time (Infinite) only, beside the team selector. Options 0/5/10/15/20, default 10; `0` makes the solution pool equal the guess pool. Drives both the no-team bar (5+ seasons) and the team-scoped bar (1+ season). Persists to the URL as `mp` when non-default.

## Daily player pinning
`DAILY_OVERRIDES` in app.js pins a specific answer for a given day, keyed `"YYYY-MM-DD|sport|pool"` (pool = `active`|`alltime`). `getDailyPlayer` checks it first and falls back to the seeded pick if the key is absent or the name doesn't resolve.

**Why it matters:** the daily player is recomputed from the pool on every load — saved state stores your *progress*, not *which* player. Any change to eligibility or the data shifts `seed % pool.length`, so deploying rule changes would silently swap the answer out from under people mid-puzzle. Pin today (and any already-announced future day) before deploying pool changes.

Currently pinned: **2026-07-21** (all 8 slots, matching what was live pre-deploy) and **2026-07-22** (all 8, including Mikal Bridges for NBA active). Days after that float with the current rules.

`DAILY_SEED_VERSION` (currently 3) salts the seed — bump it to re-roll every daily.

## ⚠️ Current state — multiplayer is LIVE and fully committed

Head-to-head multiplayer is **deployed and working on athletele.com** — the core
(`web/h2h.js`, `web/h2h.css`, `api/ably-token.js`, `api/h2h-state.js`,
`api/h2h-lobbies.js`, `api/h2h-metrics.js`, `lib/h2h.js`, `lib/profanity.js`) is
committed and pushed on `main` (auto-deploys). Public lobbies and the metrics
endpoint are live.

As of **`df35490`** the working tree is **clean**. The clickable wordmark, the
`channelName()` preview fix, and a mobile/reload bug-fix pass are all committed.
That pass is documented in *Reload survival*, *Match screen furniture*,
*Two mobile rules worth not re-learning*, and the button notes under
*Head-to-head*.

`lib/h2h.js` `channelName()` is deliberately **un-namespaced** — see *Environment
namespacing*. Re-adding `envTag()` to it breaks preview lobbies with Ably error
40160, because the browser builds the same string and can't know `VERCEL_ENV`.

Two action items whenever you next deploy:
- Set **`METRICS_KEY`** in Vercel (Production) to read usage stats over HTTP —
  until then `GET /api/h2h-metrics` 404s (writes/counting still work). You can
  read the counters **with no deploy at all** straight from Redis — see
  *Usage metrics*.
- Daily pins run through 2026-07-23 (see *Daily player pinning*) — pin ahead
  before any deploy that could shift the daily pool.

Verification harnesses live in the scratchpad (NOT committed): `golden.js`
(proves pools/dailies unchanged), `timing.js`, `reveal.js`, `snapshot.js`,
`lobbies.js`, `metrics.js`. Re-run with `node <file>` after any H2H change;
golden-master needs `node --max-old-space-size=4096 golden.js <baseline.json> --check`.
To recreate a baseline: `node --max-old-space-size=4096 golden.js baseline.json`
on known-good code, then `--check` after changes.

## Head-to-head ("Play a Friend")

A live multiplayer race: everyone sees the same mystery athlete, first to the
target score wins. Entered via the gold **"Multiplayer Battle"** pill in the
header's top-left (`#h2h-btn`, styled `.mp-btn`). That button is a toggle: it
reads "Multiplayer Battle" from the daily game and flips to a plain
"Singleplayer" while you're in multiplayer (`syncHeaderButton` / `.is-exit`).
It's a **view swap inside index.html** (`#solo-view` / `#h2h-view`), not a
separate page — a real navigation would re-download the sport's JSON (up to 32MB
for MLB).

**The entry label is markup, not text.** `syncHeaderButton` writes
`Multiplayer<span class="mp-battle"> Batt<span class="mp-le">le</span></span>`
for the entry state (and plain `"Singleplayer"` text on the way out), because two
things ride on the structure:
- **Mobile drops " Battle".** At ≤480px `.mp-battle` is `display:none`, so the
  pill reads just "Multiplayer" — at full width it grew past the centred wordmark
  and covered the "At" in *Athletele*.
- **It echoes the wordmark.** The word is `--accent-solid` (deep red) and the
  "le" is white on dark / **black on light** — plain white washed out on the gold
  pill in the light theme.

Because the label is `innerHTML`, anything that resets it with `textContent`
silently drops the mobile-collapse span and the colouring.

**The centred wordmark is a button** (`#site-title`). Clicking it goes "home for
where you are": from any multiplayer sub-screen back to the multiplayer start
screen (staying in multiplayer), and in single-player it just closes any open
modal and scrolls to top. It deliberately does *not* exit multiplayer — the
header toggle does that.

**Statistics** is no longer a header button; it's the second tab inside the "?"
(info) modal (`.info-tab` / `#info-pane-help` / `#info-pane-stats`). The old
`#stats-modal` and `#stats-btn` are gone.

### Transport
- **Ably pub/sub** (`cdn.ably.com/lib/ably.min-2.js`, loaded `async`). One channel
  per lobby: `athletele:h2h:{CODE}`.
- Clients authenticate via `authUrl: /api/ably-token`, which mints a one-hour
  token scoped to that single channel with publish/subscribe/presence only. The
  root `ABLY_API_KEY` is a **Sensitive** Vercel env var and never reaches the
  browser. Sensitive vars can't exist in Vercel's Development environment, so
  local dev needs its own key in `.env.local` (see `.env.example`) — `lib/localenv.js`
  reads that file directly because `vercel dev`'s env handling varies by link mode.
- **Lobby state rides on Ably presence** — the host's presence payload carries the
  match settings, so joiners read parameters straight off the roster and the
  waiting room needs no server state at all.

### The engine
One client drives round transitions: the earliest-joined member still present.
Everyone derives it identically from the roster, so if the engine closes its tab
the next player takes over with no handover message. Two consequences:
- Roster order **must** be identical on every client. It sorts by a `joinedAt`
  stamped into the presence payload at enter (Ably's own member timestamp is
  refreshed by `presence.update()`, which reshuffled the roster — and therefore
  the engine — whenever the host edited settings).
- The answer queue is drawn up front and broadcast with `match-start`, so any
  client can take over already knowing what comes next.

Browsers throttle timers in hidden tabs, so every countdown reads the clock
against a deadline rather than counting ticks, and if the engine goes silent for
3s past a deadline any other client closes the transition out. `seenRounds` /
`endedRounds` make the resulting duplicate publishes idempotent.

### Round shape
60s per player · team rows reveal at 20s / 40s / 50s (max 3) · wrong guess locks
you out for the host's cooldown (default 5s) · **the final 10s lift cooldowns
entirely** · unanimous vote to skip · first correct answer takes the round and
ends it for everyone · 10s between rounds (7s before the final scoreboard), with
the finished stat line left on screen fully revealed. If only one player remains,
the match reveals the answer, counts down, and closes the lobby.

`revealsDueAt()` and `isRapid()` exist as named functions so the schedule can be
tested without running a live 60-second round.

### Match screen furniture
- **Spec line** (`#h2h-game-specs`, `renderGameSpecs()`) restates the match
  parameters — sport · pool · era/team/Min PPG · first-to · cooldown — on the live
  screen, so nobody has to remember what the host set. It's fixed for a whole
  match, so it's written at `onMatchStart`, `onRoundStart` and on resume rather
  than every tick.
- **Guess feed** (`#h2h-feed`) puts the **newest guess on top**. It used to be
  `flex-direction: column-reverse` + `appendChild`, which *placed* the newest at
  the visual top but left the scroll pinned to the oldest entries — players had to
  scroll up to see live guesses. It's now a plain `column`, newest
  **prepended**, with `feed.scrollTop = 0` after each insert. The 30-item cap
  therefore drops `lastChild` (the oldest), not `firstChild`.
- **Two exits on the result screen** (`.h2h-exit-row`): **← Multiplayer menu**
  (`#h2h-result-home` — `closeH2H()` then `openH2H("home")`, so you stay in
  multiplayer) and **Back to the daily game** (`data-h2h-exit`). Previously only
  the latter existed, so lining up another match meant leaving multiplayer
  entirely and coming back in.

### Reveal order (`h2hRevealOrder`)
Stricter than the daily game's:
- The **50s reveal is always the most recent season**, so the last thing shown is
  the team they play for now — and the first two reveals therefore skip that team
  entirely (including earlier stints with the same club).
- With a team filter on, the **first** reveal confirms the selected franchise, the
  same courtesy `teamFirstRevealOrder` extends in the daily game.
- The second reveal prefers a team not already shown.
- Careers of one or two seasons can't satisfy any of this and fall back to the
  daily ordering. A single-franchise career falls back to revealing earlier
  seasons with that same team rather than revealing nothing.

The order is computed **once by the engine** and shipped inside `round-start`.
Computing it per-client gave every player a different sequence off their own
`Math.random()`.

### Public lobbies
`api/h2h-lobbies.js` keeps the directory in **one Redis hash**
(`athletele:h2h:public`, field = lobby code), so listing it is a single command
rather than a key scan. A public host re-registers every 30s; entries that stop
refreshing for 75s are dropped and swept on the next read, which is what stops a
host who closed their tab from haunting the list forever. Full lobbies
(`players >= limit`) are filtered out server-side.

**The browse screen polls the directory live** (every 4s while open, via
`startBrowsePolling` hooked into `showScreen`). It renders only when the lobby
set actually changes (signature check) so a poll can't rebuild the list mid-click.
Without this the list was a one-shot snapshot: a freshly-created lobby looked
absent until a manual refresh, and a lobby that started a match looked like it
"disappeared" — both were just stale DOM, which is what the polling fixes.

**In-progress lobbies stay listed and joinable.** A public lobby remains in the
directory while its match runs (registration carries `started: true`, shown as an
"In progress" badge) as long as it isn't full. Clicking it joins the running
match: `enterLobby` → `beginReadiness` → `tryResume`, which reads the rejoin
snapshot and drops the newcomer into the current round with 0 points (they score
normally from there; the engine adds unseen ids in `onGuess`). `listable()`
therefore accepts both the `lobby` and `game` screens; it delists on the result
screen. Lifecycle: waiting (`started:false`) → Start keeps it listed
(`started:true`) → match end delists (`onMatchEnd` stops the heartbeat +
unregisters) → rematch returns to the lobby and re-lists (`started:false`).
Capacity is enforced by the host during the match too (the `!state.match` guard
was removed), so two people racing into the last slot can't push a live lobby
over its limit.

Nothing from the client is trusted: `sanitizeEntry` rebuilds a known shape with
sports/pools validated against allow-lists and every number clamped.

**Capacity** is enforced by the **host**, in `refreshRoster`: when the host's
roster exceeds its own `settings.limit`, it kicks the members past the limit
(reusing the `kick` broadcast with `reason: "full"`, which the target renders as
"That lobby is full."). Members are ordered identically everywhere by `joinedAt`
and the host is index 0, so `state.members.slice(limit)` is exactly the excess
and the host never kicks itself.

  ⚠️ **Do NOT move this back to joiner-side self-eviction.** An earlier version
  had each joiner bounce itself when `state.members.length > state.settings.limit`
  — but a joiner's `settings.limit` is the default **2** until the host's settings
  finish propagating over presence, so it was ejecting the 3rd+ player from an
  8-max lobby (the "won't let more than 2 join" bug). Only the host reliably knows
  the true limit, so only the host may enforce it.

**Names** — `lib/profanity.js` checks the host's display name when a *public*
lobby registers (server-side, so it can't be skipped from the browser). It folds
leetspeak, strips spacing and accents, and collapses stretched letters, then
matches a blocklist. A second pass fully flattens repeated letters to catch
"fuuuuuck", but only against blocklist entries with no doubled letters — otherwise
"Bob" would match "boob". `FALSE_POSITIVES` protects Scunthorpe, Hancock,
Analyst, Essex and friends, and is flattened alongside the name for the second
pass. Private lobbies and in-lobby display are untouched. This is a speed bump,
not a wall; extend the list rather than reaching for a dependency.

### Lobby as the hub
Rematch returns everyone to the **lobby**, not straight into another match. The
host's settings controls (`#h2h-settings-panel`) are physically moved into the
lobby screen while hosting, so sliders can be tweaked between games without
tearing the lobby down and re-inviting anyone; changes broadcast on a debounced
presence update. Non-hosts see the same settings as read-only tiles. The host can
remove a player with the `×` on their roster row (broadcast `kick`, each client
checks whether it's the target — Ably has no per-member addressing).

### Timers must be cleared when a match object is replaced
`state.match` holds `ticker`, `interTimer` and `soundTimer`. Replacing the object
without clearing them orphans live intervals that keep counting to a dead
deadline — which shipped once as 3-2-1 countdown audio firing at random, minutes
later, while sitting in the lobby. **Always** go through `clearMatchTimers(m)`;
it's called from `onMatchStart`, `onMatchEnd`, `onToLobby`, `tryResume` and
`closeH2H`.

Message handlers are wrapped in `once()`, which dedupes on the Ably message id —
a repeat delivery had been showing your own guess twice in your feed while
opponents saw it once.

### Rejoin
`api/h2h-state.js` stores one snapshot per round transition in Redis
(`athletele:h2h:{CODE}:state`, 4h TTL) — roughly ten commands per match. Timing is
stored as an **absolute server deadline and read back as a remaining duration**,
so no client ever has to reconcile its clock with anyone else's. On joining, a
client fetches the snapshot and, if a match is in progress, reconstructs
`startedAt` from the remaining time and resumes mid-round with its score intact.
Every snapshot call swallows its errors: **a live match never depends on Redis.**

### Reload survival (the session, not the match)
The Redis snapshot restores **the match**. It cannot restore **who you were** —
and that was the bug: a reload fell through `handleHash`'s invite path and
re-entered via `enterLobby(code, false)`, i.e. as an ordinary joiner with a brand
new `joinedAt`. A host who refreshed came back **demoted, and a solo host left a
dead, hostless lobby behind**; mid-match it also reshuffled the engine election.

`sessionStorage["athletele_h2h_session"]` now holds
`{ code, isHost, joinedAt, name, settings }`. **sessionStorage, not localStorage,
on purpose:** it survives a reload but dies with the tab, which is exactly the
lifetime of "I'm still in this lobby."

- Written on `enterLobby` success, when a host edits settings (`settingsChanged`),
  and at `onMatchStart`; cleared by `closeH2H`.
- `handleHash` checks it **before** the invite flow. If the saved code matches the
  URL code it re-enters with `enterLobby(code, sess.isHost, { joinedAt, settings })`.
- Preserving `joinedAt` is what keeps the **engine election** stable — the engine
  is the earliest-joined member, so a fresh timestamp would have sent a returning
  host to the back of the roster.
- `settings` is restored for a host (they lived on the host's presence payload,
  which the reload destroyed) and `applySettingsToControls()` pushes them back
  onto the chips, sliders and selects so editing resumes from real values.
- A resume does **not** re-fire `lobby_created` / `lobby_joined`, so a refresh
  can't inflate the counters.
- The resume lands on the **lobby screen showing "Reconnecting…"** rather than
  flashing the multiplayer home screen first.

If sessionStorage is unavailable the helpers swallow it, `loadSession()` returns
null, and you simply get the old invite-join behaviour back.

**It takes ~3s**, almost all of it re-downloading the sport's JSON — a reload
drops the dataset from memory and a mid-match resume can't render the table
without it. Fixing that means caching the dataset locally (see Known open items),
not tuning the reconnect.

### Usage metrics
`api/h2h-metrics.js` keeps **aggregate counters**, not a per-event log — a log
would grow unbounded and cost a write per round, while the only questions worth
answering are totals. Events: `lobby_created`, `lobby_public`, `lobby_joined`,
`match_started`, `match_completed`, `match_abandoned`, `round_played`, `rematch`
(the allow-list is in the endpoint). Each POST does two `hIncrBy`s — an all-time
`…:metrics:total` hash and a per-day `…:metrics:YYYY-MM-DD` hash (ET, ~4-month
TTL). The client's `track()` is fire-and-forget with `keepalive`; **match-level
events fire only from the engine** (`if (isEngine())`) so a 4-player match counts
once, while `lobby_created`/`lobby_joined` are recorded by whoever did the action.

Writing is open (any client POSTs); **reading is gated** by a `METRICS_KEY`
secret: `GET /api/h2h-metrics?key=<secret>` returns `{ totals, daily }`. If
`METRICS_KEY` is unset the read endpoint 404s (writes still work). To view stats:
set `METRICS_KEY` in Vercel (Production) to any long random string, then
`curl "https://athletele.com/api/h2h-metrics?key=<secret>"`.

**Reading with no deploy at all.** The counters are just Redis hashes, so with the
production `REDIS_URL` in `.env.local` you can read them straight from your
machine — no `METRICS_KEY`, no redeploy. The keys are
`athletele:h2h:metrics:total` and `athletele:h2h:metrics:YYYY-MM-DD`.

⚠️ **Production keys carry no env tag.** A local script must build those strings
literally (or set `VERCEL_ENV=production` first) — calling `metricsKey()` from a
dev machine returns the `:development` namespace and will read back empty. Same
trap applies to `directoryKey()` and `lobbyKey()`.

### Environment namespacing (preview vs production)
Preview deployments share the same Redis and Ably as production. `lib/h2h.js`
`envTag()` (from `VERCEL_ENV`) namespaces the Redis-backed keys so preview traffic
is invisible to production: `directoryKey()`, `lobbyKey()` (snapshot) and
`metricsKey()` all carry `:preview` / `:development` on non-production. **The Ably
`channelName()` is deliberately NOT namespaced** — the browser builds that same
string itself and can't know `VERCEL_ENV`, so tagging it server-side would desync
the two and Ably would deny the token's capability (error 40160). A cross-env
5-char code collision is ~1 in 28M and would only place two testers in one room;
the directory is namespaced so they'd never discover each other's public lobbies.

**This is how to test multiplayer without a local server that can't see it:**
push to a branch, and Vercel builds a Preview deployment with real Redis + Ably
(env vars are set for Preview too). Open the preview URL on two devices. Preview
lobbies stay out of the production directory thanks to the namespacing above.

### Isolation from the daily game
H2H holds its own settings and never mutates the single-player view. That works
because pool selection takes an explicit config — `getPool(sport, cfg)`,
`getGuessPool(sport, cfg)`, `passesEraTeamFilter(p, cfg)`,
`alltimeSolutionEligible(sport, p, cfg)`, `teamScopedEligible(sport, p, family, cfg)`
— defaulting to `currentCfg()` (the live solo selection) when omitted. Likewise
`renderTable(player, view)` takes a target/reveal-state object, defaulting to
`soloTableView()`. Omitting the argument preserves every original call site.

## Deployment & ops
- Vercel (Hobby), auto-deploys from `main`. Root dir = `web`. Vercel Web Analytics + Google AdSense (ca-pub-5624201392516358, EU consent CMP).
- Rebuild data by rerunning the relevant `fetch_*.py`, then hard-refresh. **`app.js`/`style.css` are cached aggressively by the browser** — a plain reload may serve stale JS/CSS after an edit; force-reload when verifying.
- Dev preview: `python -m http.server 8123 --directory web` (see `.claude/launch.json`).
- Dev-only Python deps: `requests`, `curl_cffi`, `bs4`, `pandas`, `Pillow` (image squaring). Not shipped to the site.

## UI details
- Top banner (`.top-banner`) links to the in-app feedback modal with issue type preset to "suggestion". Single-line on mobile via `white-space: nowrap` + 11px.
- Info modal documents eligibility; sport labels are colored per-sport via `--sport-{nba,nfl,mlb,nhl}` (theme-aware) and the `.elig-sport` classes.
- `.decade-row` uses `flex-wrap: wrap` so Era / Team / Min PPG don't overflow on mobile.

### Two mobile rules worth not re-learning

**Any text input must be ≥16px or iOS zooms the whole page on focus.**
`#guess-input` always was; `#h2h-guess-input` had **no** font-size rule, so it
took the ~13px UA default and Safari zoomed hard every time you tapped it in a
match — and it rendered as a plain white box that ignored the theme in both
modes. It now mirrors the solo input (themed `--input-bg` / `--input-border`,
16px). Its `padding: 6px 12px` is deliberately 2px under the button's `8px` to
offset its 1px border, so it lands the same height as `#h2h-guess-btn`.

**Don't autofocus the guess input on touch devices.** `startGame()` re-runs on
every sport / mode / pool switch, and its `input.focus()` forced the on-screen
keyboard up and scroll-jumped the page — which players reported as "the textbox
appears randomly when I switch tabs". `focusInputAtStart()` no-ops when
`matchMedia("(pointer: coarse)")` matches. The **mid-game** refocus after a wrong
guess still fires unconditionally, because there you're already typing.

## Gotcha: a missing element used to take down the whole game

Listener registrations run at the **top level** of `app.js`, so
`document.getElementById("x").addEventListener(...)` on an element that no longer
exists throws and aborts the rest of the file — including the `loadAndStart()`
call on the last line. The page renders but stays empty, with no console error
visible unless you're watching from before load. This shipped once: commenting
out the top banner removed `#banner-feedback-link` and broke the live site, and
clicking a sport tab "fixed" it only because those listeners are registered
earlier and survive.

Use the `on(id, event, handler)` helper for anything bound by id — it warns to the
console and carries on instead of throwing.

## Known open items
- ~70 NFL players (mostly 1970s) and 26 pre-1999 multi-team seasons still show "2TM" (one team had no skill stats).
- Nickname guessing not supported ("Slick Leonard" is stored as "Bob Leonard").
- NHL has no conference logos (text badges only).
- `nba-sea.png` is a WebP with a `.png` extension and is 500x531, not square. Renders fine (browsers sniff content) but is inconsistent with the two NFL historical logos.
- Only HOU/BAL have year-aware historical logos; other relocated franchises still show the modern logo for old seasons.
- Daily pins stop after 2026-07-23.
- H2H: a dropped player takes ~5–8s to leave the roster (Ably presence timeout, no
  heartbeat), so a unanimous skip can briefly wait on someone who already left.
- H2H: per-sport All-Time sliders exist for NBA only (Min PPG). NFL/MLB/NHL reuse
  their fixed career bars.
- H2H: no fewer-rows scoring bonus yet; every solve is worth 1.
- H2H answers are visible in devtools — deliberate, it's a play-with-friends mode.
- H2H public-lobby name filter (`lib/profanity.js`) is a substring blocklist — a
  speed bump, not a wall. Extend the list rather than adding a dependency. No
  report button exists yet if something slips through.
- H2H metrics are anonymous aggregate counts only (no per-user tracking, no log
  of individual games) — enough to answer "is it being used / are matches
  finished", not "who played what".
- H2H: a mid-match reload takes **~3s** to land back in the round, almost all of
  it re-downloading the sport JSON (a reload drops the dataset from memory and the
  table can't render without it). The real fix is caching the dataset in the Cache
  API / IndexedDB, which needs cache-versioning so a `fetch_*.py` rebuild
  invalidates it — deliberately not done yet.
- `.claude/launch.json` has two dev servers: `athletele-web` (python http.server
  on :8123, static only — the `api/` functions don't run) and `athletele-api`
  (`vercel dev` on :3000, runs the functions). Use `athletele-api` for anything
  touching multiplayer. Static files cache hard under `vercel dev` — hard-refresh
  (Ctrl+Shift+R) or `fetch(url,{cache:'reload'})` after editing `h2h.js`/`.css`.

## ⚠️ Testing multiplayer locally needs two separate storage contexts

Two tabs **in the same browser share `localStorage["athletele_h2h_id"]`**, so both
players present the *same* Ably `clientId`. `refreshRoster` dedupes members by
clientId, so the roster collapses to a single row — which looks exactly like
"I joined and the host isn't there" / "it kicked the host". It's a testing
artifact, not a bug.

Use a **normal window + an incognito window**, two different browsers, or two
physical devices. Same applies to the reload tests, since the whole point is that
each context keeps its own identity.

Whether a localhost lobby is joinable from athletele.com depends **only on the
Ably app**, not Redis — the live match rides the Ably channel, and `channelName()`
is not env-namespaced. Same Ably key as production ⇒ you can join by typing the
code (the *public directory* is namespaced, so it won't be listed). A separate
local Ably app ⇒ no cross-play at all, which is what `.env.example` recommends.
