# Athletele — Project Handoff Summary

A daily sports trivia game: players see a mystery athlete's season-by-season stat table (team column hidden) and guess who it is in 3 tries. Covers NBA, NFL, MLB, NHL. Live at athletele.com (Vercel), repo github.com/spaone3/athletele.

## Repo structure

```
athletele/
├── web/                      ← Vercel serves this as site root
│   ├── index.html            (game UI, meta tags, AdSense, analytics)
│   ├── app.js                (all game logic — ~1570 lines)
│   ├── style.css             (CSS-variable theming, light/dark)
│   ├── about.html, privacy.html   (AdSense-required content pages)
│   ├── ads.txt, robots.txt, sitemap.xml, manifest.json
│   ├── logos/                (self-hosted logos ESPN's CDN lacks)
│   │   ├── nba-sea.png       (SuperSonics — note: actually a WebP, 500x531)
│   │   ├── nfl-hou-oilers.png  (500x500 RGBA)
│   │   └── nfl-bal-colts.png   (500x500 RGBA)
│   └── data/{nba,mlb,nfl,nhl}.json   (all player data, loaded lazily)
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

## Deployment & ops
- Vercel (Hobby), auto-deploys from `main`. Root dir = `web`. Vercel Web Analytics + Google AdSense (ca-pub-5624201392516358, EU consent CMP).
- Rebuild data by rerunning the relevant `fetch_*.py`, then hard-refresh. **`app.js`/`style.css` are cached aggressively by the browser** — a plain reload may serve stale JS/CSS after an edit; force-reload when verifying.
- Dev preview: `python -m http.server 8123 --directory web` (see `.claude/launch.json`).
- Dev-only Python deps: `requests`, `curl_cffi`, `bs4`, `pandas`, `Pillow` (image squaring). Not shipped to the site.

## UI details
- Top banner (`.top-banner`) links to the in-app feedback modal with issue type preset to "suggestion". Single-line on mobile via `white-space: nowrap` + 11px.
- Info modal documents eligibility; sport labels are colored per-sport via `--sport-{nba,nfl,mlb,nhl}` (theme-aware) and the `.elig-sport` classes.
- `.decade-row` uses `flex-wrap: wrap` so Era / Team / Min PPG don't overflow on mobile.

## Known open items
- ~70 NFL players (mostly 1970s) and 26 pre-1999 multi-team seasons still show "2TM" (one team had no skill stats).
- Nickname guessing not supported ("Slick Leonard" is stored as "Bob Leonard").
- NHL has no conference logos (text badges only).
- `nba-sea.png` is a WebP with a `.png` extension and is 500x531, not square. Renders fine (browsers sniff content) but is inconsistent with the two NFL historical logos.
- Only HOU/BAL have year-aware historical logos; other relocated franchises still show the modern logo for old seasons.
- Daily pins stop after 2026-07-22.
