Athletele — Project Handoff Summary
A daily sports trivia game: players see a mystery athlete's season-by-season stat table (team column hidden) and guess who it is in 3 tries. Covers NBA, NFL, MLB, NHL. Live at athletele.com (Vercel), repo github.com/spaone3/athletele.

Repo structure
athletele/
├── web/                      ← Vercel serves this as site root
│   ├── index.html            (game UI, meta tags, AdSense, analytics)
│   ├── app.js                (all game logic — ~1300 lines)
│   ├── style.css             (CSS-variable theming, light/dark)
│   ├── about.html, privacy.html   (AdSense-required content pages)
│   ├── ads.txt, robots.txt, sitemap.xml, manifest.json
│   ├── logos/nba-sea.png     (self-hosted SuperSonics logo)
│   └── data/{nba,mlb,nfl,nhl}.json   (all player data, loaded lazily)
├── fetch_*.py                (data scrapers — dev-time only, gitignored *.py? no, committed)
└── vercel.json               (outputDirectory: web, cleanUrls)
.gitignore excludes *.db, __pycache__, the design source folder.

Data sources / APIs (the important part)
Sport	Source	Access method	Coverage
NBA	stats.nba.com official API (playercareerstats, playerprofilev2 endpoints)	curl_cffi with impersonate="chrome124", verify=False, and NBA headers (Referer: nba.com, x-nba-stats-origin: stats, x-nba-stats-token: true). Plain requests/urllib get blocked/SSL-fail.	1946-47 → present
MLB	MLB Stats API via MLB-StatsAPI pip package	statsapi.get(...) — no key needed	1876 → present
NFL	1999+: nflverse open data (CSVs from GitHub releases). Pre-1999: Pro-Football-Reference scraped via web.archive.org	pandas read_csv for nflverse; Wayback + BeautifulSoup for PFR (PFR itself is Cloudflare-blocked)	1970 → present (skill positions QB/RB/WR/TE only)
NHL	Hockey-Reference via web.archive.org	Wayback + BeautifulSoup (HR is Cloudflare-blocked)	1917-18 → present
Critical scraping techniques learned
PFR & Hockey-Reference block direct access (Cloudflare Turnstile). Workaround: fetch through https://web.archive.org/web/{year}/{url}. For recent seasons use a snapshot from after the season ended (end_year+1).
stats.nba.com needs curl_cffi (TLS fingerprint impersonation) — regular Python HTTP libs fail. Also: modern player IDs sometimes return empty from playercareerstats but work via playerprofilev2.
PFR hides secondary tables inside HTML comments — must extract Comment nodes and re-parse them.
Per-team splits for multi-team seasons: appear as partial_table rows (blank year) beneath the aggregate full_table row on PFR/HR player pages.
Old team codes must be normalized (RAM→LAR, PHO→ARI, SFO→SF, NWE→NE, etc.) to match ESPN logo slugs.
Scrapers cache pages to %TEMP%/athletele_*_cache/ — reruns are cheap and only reprocess unfinished items.
Windows: set sys.stdout.reconfigure(encoding="utf-8"); read JSON with encoding="utf-8".
Logos
Team logos: hotlinked from ESPN CDN https://a.espncdn.com/i/teamlogos/{sport}/500/{slug}.png.
Conference/league logos: ESPN has NBA east/west, NFL afc/nfc, MLB al/nl — but NOT NHL (falls back to text badge).
Historical/defunct teams: mapped to current franchise slugs via TEAM_SLUG_ALIAS in app.js (98.2% NBA coverage). SuperSonics self-hosted (LOCAL_LOGO override). ~14 defunct pre-1955 NBA teams show text (no logos exist).
Frontend architecture (app.js)
Sport-agnostic: loads data/{sport}.json lazily (cached in datasets), renders columns dynamically from the JSON's columns config keyed by each player's stat_type.
Modes: Daily (seeded per-day, same for everyone) + Infinite (random). Each has Active and All-Time pools.
URL routing: query params ?sport=&mode=&pool=&era=&team= (shareable state, history.replaceState).
localStorage: per-(sport,pool) streaks/stats, theme, reveal-toggle, reveal-mode.
Reveal mechanic: each wrong guess reveals one season's team; a diversifier ensures consecutive reveals show different teams. Reveal can be blurred (neutral league logo) or switched to show conference instead of team (dropdown in the hint line).
Community stats & daily counter: backed by a Vercel Redis serverless function (/api/record, /api/stats).
JSON schema
{ "columns": { "default"/"hitting"/"pitching"/"skater"/"goalie": [{"key","label"}] },
  "players": [{ "id", "full_name", "is_active", "stat_type",
    "seasons": [{ "season", "team", ...stats }] }] }
team is a string, or an array ["CHI","PIT"] for multi-team seasons (with a parallel team_stats array of per-team splits).
NBA seasons are "1996-97" strings; NFL/MLB integers; NHL "2019-20" strings.
Eligibility filters (in ELIGIBILITY object, app.js)
NBA active: 8+ PPG season. All-time: 3+ seasons of 10+ PPG.
NFL active: 400+ pass/rush/rec yds in a season. All-time: 7,500 career pass or 5,000 career rush+rec.
MLB active: 120+ G (hitter) / 20+ G (pitcher). All-time: 500+ career G / 200+ G or 500+ IP.
NHL active: 20+ pts (skater) / 15+ G (goalie). All-time: 300+ G or 200+ pts / 100+ G or 40+ W.
All-time is a superset of active; team-filtered all-time recomputes thresholds using only that franchise's seasons.
Deployment & ops
Vercel (Hobby), auto-deploys from main. Root dir = web. Vercel Web Analytics + Google AdSense (ca-pub-5624201392516358, EU consent CMP enabled).
Rebuild data by rerunning the relevant fetch_*.py, then hard-refresh (cache-busted fetch, but browser may hold old JSON).
DAILY_SEED_VERSION constant in app.js — bump to re-roll all daily players.
Known open items
~70 NFL players (mostly 1970s) and 26 pre-1999 multi-team seasons still show "2TM" (one team had no skill stats).
Nickname guessing not supported (e.g., "Slick Leonard" is stored as "Bob Leonard").
NHL has no conference logos (text badges only).
Copy this into your new chat and I'll have full context. Want it saved as a file in the repo (e.g., HANDOFF.md or CLAUDE.md) so it travels with the code?