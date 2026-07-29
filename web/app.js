const SPORT_FILES = { nba: "data/nba.json", mlb: "data/mlb.json", nfl: "data/nfl.json", nhl: "data/nhl.json" };
// Active-only companion files (only is_active players, same schema and order).
// Loaded by default; the full file above is fetched only when the All-Time pool
// is selected. See build_active_data.py — regenerate these after a data rebuild.
const SPORT_ACTIVE_FILES = { nba: "data/nba-active.json", mlb: "data/mlb-active.json", nfl: "data/nfl-active.json", nhl: "data/nhl-active.json" };
const SPORTS = ["nba", "mlb", "nfl", "nhl"];
const STORAGE_KEY = "athletele_v1";
// Bump to re-roll the daily player for every day (past today and forward)
// without touching the midnight-ET reset. Used as a salt in the daily seed.
const DAILY_SEED_VERSION = 3;

// Manual daily overrides: pin a specific mystery player for a given day.
// Key format: `${YYYY-MM-DD}|${sport}|${pool}` (pool = "active" | "alltime").
// The named player must exist in that sport's data; otherwise the normal
// seeded pick is used.
const DAILY_OVERRIDES = {
  // 2026-07-21 (today): pinned to the currently-live picks so deploying the
  // new eligibility rules doesn't change today's puzzle for anyone mid-game.
  "2026-07-21|mlb|active": "Robert Suarez",
  "2026-07-21|mlb|alltime": "Bob Boone",
  "2026-07-21|nba|active": "Gui Santos",
  "2026-07-21|nba|alltime": "Gail Goodrich",
  "2026-07-21|nfl|active": "Nick Mullens",
  "2026-07-21|nfl|alltime": "Alfred Morris",
  "2026-07-21|nhl|active": "Devon Toews",
  "2026-07-21|nhl|alltime": "Devan Dubnyk",
  // 2026-07-22 (tomorrow): pinned to the intended lineup under the new rules,
  // locked so further tweaks won't shift tomorrow's already-scheduled puzzle.
  "2026-07-22|mlb|active": "Vinnie Pasquantino",
  "2026-07-22|mlb|alltime": "Bob Bescher",
  "2026-07-22|nba|active": "Mikal Bridges",
  "2026-07-22|nba|alltime": "Tim Duncan",
  "2026-07-22|nfl|active": "Nick Chubb",
  "2026-07-22|nfl|alltime": "Ron Jessie",
  "2026-07-22|nhl|active": "Dmitri Voronkov",
  "2026-07-22|nhl|alltime": "Devante Smith-Pelly",

  // 2026-07-23: all 8 slots pinned ahead of the head-to-head build, so further
  // changes to app.js can't shift tomorrow's answers mid-puzzle.
  "2026-07-23|nba|alltime": "Stephon Marbury",
  "2026-07-23|nba|active": "Payton Pritchard",
  "2026-07-23|nfl|active": "Justin Fields",
  "2026-07-23|mlb|alltime": "Mark Teixeira",
  "2026-07-23|mlb|active": "Kyle Tucker",
  "2026-07-23|nfl|alltime": "Harold Carmichael",
  "2026-07-23|nhl|active": "Dmitry Kulikov",
  "2026-07-23|nhl|alltime": "Dick Duff",
};

// ── Team logo banks (grouped by conference → division; each conference = 1 row) ──
// [abbr shown, ESPN CDN slug, full name]
const TEAM_LOGOS = {
  nba: [
    // Eastern
    [
      [["BOS","bos","Celtics"],["BKN","bkn","Nets"],["NYK","ny","Knicks"],["PHI","phi","76ers"],["TOR","tor","Raptors"]],
      [["CHI","chi","Bulls"],["CLE","cle","Cavaliers"],["DET","det","Pistons"],["IND","ind","Pacers"],["MIL","mil","Bucks"]],
      [["ATL","atl","Hawks"],["CHA","cha","Hornets"],["MIA","mia","Heat"],["ORL","orl","Magic"],["WAS","wsh","Wizards"]],
    ],
    // Western
    [
      [["DEN","den","Nuggets"],["MIN","min","Timberwolves"],["OKC","okc","Thunder"],["POR","por","Trail Blazers"],["UTA","utah","Jazz"]],
      [["GSW","gs","Warriors"],["LAC","lac","Clippers"],["LAL","lal","Lakers"],["PHX","phx","Suns"],["SAC","sac","Kings"]],
      [["DAL","dal","Mavericks"],["HOU","hou","Rockets"],["MEM","mem","Grizzlies"],["NOP","no","Pelicans"],["SAS","sa","Spurs"]],
    ],
  ],
  mlb: [
    // AL
    [
      [["BAL","bal","Orioles"],["BOS","bos","Red Sox"],["NYY","nyy","Yankees"],["TB","tb","Rays"],["TOR","tor","Blue Jays"]],
      [["CHW","chw","White Sox"],["CLE","cle","Guardians"],["DET","det","Tigers"],["KC","kc","Royals"],["MIN","min","Twins"]],
      [["HOU","hou","Astros"],["LAA","laa","Angels"],["OAK","oak","Athletics"],["SEA","sea","Mariners"],["TEX","tex","Rangers"]],
    ],
    // NL
    [
      [["ATL","atl","Braves"],["MIA","mia","Marlins"],["NYM","nym","Mets"],["PHI","phi","Phillies"],["WSH","wsh","Nationals"]],
      [["CHC","chc","Cubs"],["CIN","cin","Reds"],["MIL","mil","Brewers"],["PIT","pit","Pirates"],["STL","stl","Cardinals"]],
      [["ARI","ari","Diamondbacks"],["COL","col","Rockies"],["LAD","lad","Dodgers"],["SD","sd","Padres"],["SF","sf","Giants"]],
    ],
  ],
  nfl: [
    // AFC
    [
      [["BUF","buf","Bills"],["MIA","mia","Dolphins"],["NE","ne","Patriots"],["NYJ","nyj","Jets"]],
      [["BAL","bal","Ravens"],["CIN","cin","Bengals"],["CLE","cle","Browns"],["PIT","pit","Steelers"]],
      [["HOU","hou","Texans"],["IND","ind","Colts"],["JAX","jax","Jaguars"],["TEN","ten","Titans"]],
      [["DEN","den","Broncos"],["KC","kc","Chiefs"],["LV","lv","Raiders"],["LAC","lac","Chargers"]],
    ],
    // NFC
    [
      [["DAL","dal","Cowboys"],["NYG","nyg","Giants"],["PHI","phi","Eagles"],["WAS","wsh","Commanders"]],
      [["CHI","chi","Bears"],["DET","det","Lions"],["GB","gb","Packers"],["MIN","min","Vikings"]],
      [["ATL","atl","Falcons"],["CAR","car","Panthers"],["NO","no","Saints"],["TB","tb","Buccaneers"]],
      [["ARI","ari","Cardinals"],["LAR","lar","Rams"],["SF","sf","49ers"],["SEA","sea","Seahawks"]],
    ],
  ],
  nhl: [
    // Eastern
    [
      [["BOS","bos","Bruins"],["BUF","buf","Sabres"],["DET","det","Red Wings"],["FLA","fla","Panthers"],["MTL","mtl","Canadiens"],["OTT","ott","Senators"],["TBL","tb","Lightning"],["TOR","tor","Maple Leafs"]],
      [["CAR","car","Hurricanes"],["CBJ","cbj","Blue Jackets"],["NJD","nj","Devils"],["NYI","nyi","Islanders"],["NYR","nyr","Rangers"],["PHI","phi","Flyers"],["PIT","pit","Penguins"],["WSH","wsh","Capitals"]],
    ],
    // Western
    [
      [["CHI","chi","Blackhawks"],["COL","col","Avalanche"],["DAL","dal","Stars"],["MIN","min","Wild"],["NSH","nsh","Predators"],["STL","stl","Blues"],["UTA","utah","Utah HC"],["WPG","wpg","Jets"]],
      [["ANA","ana","Ducks"],["CGY","cgy","Flames"],["EDM","edm","Oilers"],["LAK","la","Kings"],["SJS","sj","Sharks"],["SEA","sea","Kraken"],["VAN","van","Canucks"],["VGK","vgs","Golden Knights"]],
    ],
  ],
};

// Aliases: data-source abbrs that don't match a TEAM_LOGOS entry but map to a current franchise
const TEAM_SLUG_ALIAS = {
  nba: {
    // relocated/renamed franchises → current team logo
    GOS: "gs", SDC: "lac", KCK: "sac", NJN: "bkn", VAN: "mem",
    SAN: "sa",                       // San Antonio Spurs (early code)
    MNL: "lal",                      // Minneapolis Lakers
    PHW: "gs", SFW: "gs",            // Philadelphia / San Francisco Warriors
    PHL: "phi", SYR: "phi",          // 76ers (alt code) / Syracuse Nationals
    UTH: "utah", NOJ: "utah",        // Utah Jazz (alt code) / New Orleans Jazz
    CIN: "sac", ROC: "sac",          // Cincinnati / Rochester Royals → Kings
    STL: "atl", TCB: "atl", MIH: "atl", // St. Louis Hawks / Tri-Cities / Milwaukee Hawks
    BLT: "wsh", CHZ: "wsh", CHP: "wsh", CAP: "wsh", // Baltimore/Chicago Zephyrs/Packers/Capital Bullets
    CHH: "cha",                      // original Charlotte Hornets
    // NOH / NOK (New Orleans Hornets) intentionally left as text, not Pelicans
    SDR: "hou",                      // San Diego Rockets → Houston
    FTW: "det",                      // Fort Wayne Pistons → Detroit
    BUF: "lac",                      // Buffalo Braves → Clippers
    NYN: "bkn",                      // New York Nets → Brooklyn
    SEA: "okc",                      // Seattle SuperSonics → OKC (self-hosted Sonics logo TODO)
  },
  mlb: { ATH: "oak", AZ: "ari", CWS: "chw" },
  nfl: { LA: "lar" },
  nhl: {
    // HR uses these current-team abbrs that differ from TEAM_LOGOS keys
    TBL: "tb", LAK: "la", SJS: "sj", NJD: "nj", VGK: "vgs", VEG: "vgs",
    // Franchise-continuity for relocated teams
    WPG: "wpg", ATL: "wpg", // Atlanta Thrashers → Winnipeg Jets
    ARI: "utah", PHX: "utah", // Coyotes → Utah Mammoth
    HFD: "car", // Hartford Whalers → Carolina Hurricanes
    QUE: "col", // Quebec Nordiques → Colorado Avalanche
    MNS: "dal", // Minnesota North Stars → Dallas Stars (MIN itself stays as current Wild)
    KCS: "nj", CLR: "nj", // KC Scouts → Colorado Rockies (NHL) → NJ Devils
    // Full-name aliases kept for backward compat with any old cached JSON
    Avalanche: "col", Blackhawks: "chi", "Blue Jackets": "cbj",
    Bruins: "bos", Canadiens: "mtl", Canucks: "van",
    Devils: "nj", Ducks: "ana", Flames: "cgy",
    Hurricanes: "car", Jets: "wpg", Kings: "la",
    Kraken: "sea", Lightning: "tb", Mammoth: "utah",
    "Maple Leafs": "tor", Oilers: "edm", Predators: "nsh",
    Sabres: "buf", Senators: "ott", Wild: "min",
  },
};

const _teamSlugCache = {};
function getTeamSlugMap(sport) {
  if (_teamSlugCache[sport]) return _teamSlugCache[sport];
  const map = {};
  for (const divisions of (TEAM_LOGOS[sport] || [])) {
    for (const teams of divisions) {
      for (const [abbr, slug] of teams) map[abbr] = slug;
    }
  }
  Object.assign(map, TEAM_SLUG_ALIAS[sport] || {});
  _teamSlugCache[sport] = map;
  return map;
}

// Self-hosted logos for defunct/rebranded teams ESPN's CDN doesn't carry.
const LOCAL_LOGO = {
  nba: { SEA: { url: "/logos/nba-sea.png", name: "Seattle SuperSonics" } },
};

// Abbreviations that a DIFFERENT modern franchise now uses, so the current-team
// logo would be plain wrong for old seasons. Resolved by season year: a rule
// applies when the season's start year is <= `through`.
//   HOU — Oilers (1960-96, became the Tennessee Titans). The modern Texans are
//         an unrelated 2002 expansion club, so pre-1997 HOU must not show them.
//   BAL — Colts (1953-83, became the Indianapolis Colts). The Ravens only
//         arrived in 1996, so pre-1984 BAL must not show them.
// Drop the named file into web/logos/ for real period art; until it exists the
// cell falls back to the abbreviation as text (never a misleading logo).
const HISTORICAL_TEAMS = {
  nfl: {
    HOU: [{ through: 1996, name: "Houston Oilers", logo: "/logos/nfl-hou-oilers.png" }],
    BAL: [{ through: 1983, name: "Baltimore Colts", logo: "/logos/nfl-bal-colts.png" }],
  },
};

function historicalTeam(sport, abbr, year) {
  const rules = (HISTORICAL_TEAMS[sport] || {})[abbr];
  if (!rules || !year) return null;
  return rules.find((r) => year <= r.through) || null;
}

function _singleTeamCell(teamVal, sport, year) {
  const hist = historicalTeam(sport, teamVal, year);
  if (hist) {
    return `<span class="team-cell">
      <img class="team-cell-logo" src="${hist.logo}" alt="${hist.name}" title="${hist.name}" onerror="this.style.display='none'; this.nextElementSibling.style.display='inline';">
      <span class="team-cell-abbr" style="display:none" title="${hist.name}">${teamVal}</span>
    </span>`;
  }
  const local = (LOCAL_LOGO[sport] || {})[teamVal];
  if (local) {
    return `<span class="team-cell">
      <img class="team-cell-logo" src="${local.url}" alt="${local.name}" title="${local.name}" onerror="this.style.display='none'; this.nextElementSibling.style.display='inline';">
      <span class="team-cell-abbr" style="display:none">${teamVal}</span>
    </span>`;
  }
  const slug = getTeamSlugMap(sport)[teamVal];
  if (!slug) return `<span class="team-cell"><span class="team-cell-abbr">${teamVal}</span></span>`;
  return `<span class="team-cell">
    <img class="team-cell-logo" src="https://a.espncdn.com/i/teamlogos/${sport}/500/${slug}.png" alt="${teamVal}" title="${teamVal}" onerror="this.style.display='none'; this.nextElementSibling.style.display='inline';">
    <span class="team-cell-abbr" style="display:none">${teamVal}</span>
  </span>`;
}

function teamCellContent(teamVal, sport, year) {
  if (Array.isArray(teamVal)) {
    return `<span class="team-cell team-cell-multi">` +
      teamVal.map((t) => _singleTeamCell(t, sport, year)).join("") +
      `</span>`;
  }
  return _singleTeamCell(teamVal, sport, year);
}

// ── Conference / league reveal ─────────────────────────────────────────────
// Index 0 / 1 lines up with the two top-level groups in TEAM_LOGOS[sport]
// (East/West, AFC/NFC, AL/NL). Logos from ESPN's CDN; NHL has none, so it
// falls back to a text badge.
const CONFERENCE_INFO = {
  nba: { label: "Conference", confs: [
    { name: "Eastern Conference", short: "East", logo: "https://a.espncdn.com/i/teamlogos/nba/500/east.png" },
    { name: "Western Conference", short: "West", logo: "https://a.espncdn.com/i/teamlogos/nba/500/west.png" },
  ] },
  nfl: { label: "Conference", confs: [
    { name: "AFC", short: "AFC", logo: "https://a.espncdn.com/i/teamlogos/nfl/500/afc.png" },
    { name: "NFC", short: "NFC", logo: "https://a.espncdn.com/i/teamlogos/nfl/500/nfc.png" },
  ] },
  mlb: { label: "League", confs: [
    { name: "American League", short: "AL", logo: "https://a.espncdn.com/i/teamlogos/mlb/500/al.png" },
    { name: "National League", short: "NL", logo: "https://a.espncdn.com/i/teamlogos/mlb/500/nl.png" },
  ] },
  nhl: { label: "Conference", confs: [
    { name: "Eastern Conference", short: "East", logo: null },
    { name: "Western Conference", short: "West", logo: null },
  ] },
};

const _confBySlugCache = {};
function getConfBySlug(sport) {
  if (_confBySlugCache[sport]) return _confBySlugCache[sport];
  const map = {};
  const confs = TEAM_LOGOS[sport] || [];
  for (let ci = 0; ci < confs.length; ci++) {
    for (const division of confs[ci]) {
      for (const [, slug] of division) map[slug] = ci;
    }
  }
  _confBySlugCache[sport] = map;
  return map;
}

function getTeamConfIndex(sport, abbr) {
  const slug = getTeamSlugMap(sport)[abbr];
  if (!slug) return null;
  const ci = getConfBySlug(sport)[slug];
  return ci === undefined ? null : ci;
}

function _confBadge(sport, ci) {
  const info = CONFERENCE_INFO[sport];
  if (!info || ci == null || !info.confs[ci]) return `<span class="team-cell"><span class="conf-badge">?</span></span>`;
  const conf = info.confs[ci];
  if (conf.logo) {
    return `<span class="team-cell">
      <img class="team-cell-logo" src="${conf.logo}" alt="${conf.name}" title="${conf.name}" onerror="this.style.display='none'; this.nextElementSibling.style.display='inline-flex';">
      <span class="conf-badge" style="display:none">${conf.short}</span>
    </span>`;
  }
  return `<span class="team-cell"><span class="conf-badge" title="${conf.name}">${conf.short}</span></span>`;
}

// Uniform "hidden" placeholder: the league logo (same for every hidden cell),
// shown slightly blurred so it reads as concealed without leaking the team.
function leagueLogoPlaceholder(sport) {
  return `<span class="team-cell"><img class="team-cell-logo" src="https://a.espncdn.com/i/teamlogos/leagues/500/${sport}.png" alt="Hidden" title="Check the box to reveal"></span>`;
}

// Renders the conference(s) for a season's team(s), de-duplicated.
function confCellContent(teamVal, sport, year) {
  const teams = Array.isArray(teamVal) ? teamVal : [teamVal];
  const seen = new Set();
  const parts = [];
  for (const t of teams) {
    const ci = getTeamConfIndex(sport, t);
    const key = ci == null ? "t:" + t : "c:" + ci;
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push(ci == null ? _singleTeamCell(t, sport, year) : _confBadge(sport, ci));
  }
  if (parts.length > 1) return `<span class="team-cell team-cell-multi">${parts.join("")}</span>`;
  return parts.join("") || _singleTeamCell(teamVal, sport, year);
}

function renderLogoBank() {
  const bank = document.getElementById("logo-bank");
  if (!bank) return;
  const conferences = TEAM_LOGOS[currentSport] || [];
  bank.innerHTML = conferences.map((divisions) => `
    <div class="logo-row">
      ${divisions.map((teams) => `
        <div class="logo-division">
          ${teams.map(([abbr, slug, name]) => `
            <div class="team-logo" title="${name} (${abbr})">
              <img src="https://a.espncdn.com/i/teamlogos/${currentSport}/500/${slug}.png"
                   alt="${name}"
                   onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
              <span class="team-abbr-fallback">${abbr}</span>
              <span class="team-abbr-label">${abbr}</span>
            </div>
          `).join("")}
        </div>
      `).join("")}
    </div>
  `).join("") + renderConfBank(currentSport);
}

// Conference logos beneath the team logos in the logo bank.
function renderConfBank(sport) {
  const info = CONFERENCE_INFO[sport];
  if (!info) return "";
  const items = info.confs.map((conf) => `
    <div class="team-logo conf-bank-item" title="${conf.name}">
      ${conf.logo
        ? `<img src="${conf.logo}" alt="${conf.name}" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
           <span class="team-abbr-fallback">${conf.short}</span>`
        : `<span class="conf-bank-badge">${conf.short}</span>`}
      <span class="team-abbr-label">${conf.short}</span>
    </div>
  `).join("");
  return `<div class="logo-conf-row">${items}</div>`;
}

// ── URL state (sport / mode / pool / era / team) ──────────────────────────
function readUrlState() {
  const q = new URLSearchParams(window.location.search);
  const rawSport = (q.get("sport") || "").toLowerCase();
  const rawMode = (q.get("mode") || "").toLowerCase();
  const rawPool = (q.get("pool") || "").toLowerCase();
  return {
    sport: SPORTS.includes(rawSport) ? rawSport : null,
    mode: ["daily", "infinite"].includes(rawMode) ? rawMode : null,
    pool: ["active", "alltime"].includes(rawPool) ? rawPool : null,
    era: parseInt(q.get("era")) || 0,
    team: q.get("team") || "",
    minPpg: [0, 5, 10, 15, 20].includes(parseInt(q.get("mp"))) ? parseInt(q.get("mp")) : null,
  };
}

function writeUrlState() {
  const p = new URLSearchParams();
  if (currentSport !== "nba") p.set("sport", currentSport);
  if (currentMode !== "daily") p.set("mode", currentMode);
  if (currentPool !== "active") p.set("pool", currentPool);
  if (currentMode === "infinite" && currentPool === "alltime") {
    if (decadeCutoff) p.set("era", String(decadeCutoff));
    if (teamFilter) p.set("team", teamFilter);
    if (currentSport === "nba" && minPpg !== 10) p.set("mp", String(minPpg));
  }
  const qs = p.toString();
  const newUrl = window.location.pathname + (qs ? "?" + qs : "");
  if (newUrl !== window.location.pathname + window.location.search) {
    history.replaceState(null, "", newUrl);
  }
}

// ── State ──────────────────────────────────────────────────────────────────
let datasets = {};
let currentSport = "nba";
let currentMode = "daily";
let currentPool = "active"; // "active" | "alltime" — applies to both Daily and Infinite
let decadeCutoff = 0; // 0 = all eras; else min season start year (Infinite All-Time only)
let teamFilter = "";  // "" = all teams; else team abbr (Infinite All-Time only)
let minPpg = 10;      // NBA team-mode: min PPG a season needs to make the answer pool (0/5/10/15/20)
let revealMode = "team"; // "team" | "conference" — what the reveal shows
try { const _rm = localStorage.getItem("athletele_reveal_mode"); if (_rm === "team" || _rm === "conference") revealMode = _rm; } catch (e) {}
let current = null;
let gameOver = false;
let wrongGuesses = [];
let revealedIndices = new Set();   // revealed during gameplay
let lateRevealedIndices = new Set(); // revealed at game-over
let revealOrder = [];

// ── Sound ────────────────────────────────────────────────────────────────────
// Synthesized via Web Audio API — no audio assets to load. The AudioContext is
// created lazily on first playback (a guess is a user gesture, so it's allowed).
let audioCtx = null;
function getAudioCtx() {
  if (audioCtx === null) {
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = AC ? new AC() : false;
  }
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx || null;
}

// Play one note. type: waveform; when: seconds from now; dur: length; peak: gain.
function playNote(freq, when, dur, type = "triangle", peak = 0.18) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const t0 = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  // Quick attack, smooth exponential release — avoids clicks.
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

// Rising major arpeggio (C5–E5–G5–C6) — bright and celebratory.
// `vol` scales the level: head-to-head plays these often enough that it wants
// them softer, while the daily game keeps its original loudness (vol = 1).
function playWinSound(vol = 1) {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
    playNote(f, i * 0.09, 0.28, "triangle", 0.2 * vol)
  );
}

// Gentle descending three-note phrase — soft and friendly, a "nice try"
// rather than a buzzer. Smooth triangle waveform, low volume.
function playLoseSound(vol = 1) {
  playNote(440.0, 0,    0.26, "triangle", 0.14 * vol); // A4
  playNote(392.0, 0.15, 0.30, "triangle", 0.14 * vol); // G4
  playNote(329.63, 0.3, 0.5,  "triangle", 0.13 * vol); // E4
}

// ── Persistence ────────────────────────────────────────────────────────────
function loadStorage() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; }
  catch { return {}; }
}
function saveStorage(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

// ── Date / Seeded RNG ──────────────────────────────────────────────────────
// The daily rolls over at midnight US Eastern time. Intl handles EST/EDT (DST)
// automatically. The server (lib/redis.js) uses the same America/New_York date
// so the community counter keys line up with the client.
function todayET() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

// The calendar day before an ET date string ("YYYY-MM-DD"). Pure date math via
// UTC so DST never shifts the result.
function yesterdayET(todayStr) {
  const [y, m, d] = todayStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function dateSeed(dateStr, extra = 0) {
  let h = extra;
  for (const c of dateStr) h = (Math.imul(31, h) + c.charCodeAt(0)) | 0;
  return (Math.abs(h) || 1) >>> 0;
}

function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s ^= s >> 17; s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function seededShuffle(arr, seed) {
  const a = [...arr];
  const rng = makeRng(seed);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ── Eligibility filters (per-sport quality gate) ───────────────────────────
// Checkers take (statType, seasons) so they can be run over a player's full
// career OR over a team-restricted subset of seasons (team filter).
const ELIGIBILITY = {
  active: {
    nba: (st, seasons) => seasons.some((s) => (s.pts || 0) >= 8),
    nfl: (st, seasons) => seasons.some((s) =>
      (s.pass_yds || 0) >= 400 || (s.rush_yds || 0) >= 400 || (s.rec_yds || 0) >= 400),
    mlb: (st, seasons) => {
      if (st === "pitching") {
        return seasons.filter((s) => (parseFloat(s.ip) || 0) >= 125).length >= 2;
      }
      return seasons.filter((s) => (s.ab || 0) >= 300).length >= 2;
    },
    nhl: (st, seasons) => {
      if (st === "goalie") {
        return seasons.some((s) => (s.gp || 0) >= 15);
      }
      return seasons.some((s) => (s.pts || 0) >= 20);
    },
  },
  alltime: {
    nba: (st, seasons) => seasons.filter((s) => (s.pts || 0) >= 10).length >= 5,
    nfl: (st, seasons) => {
      let pass = 0, rush = 0, rec = 0;
      for (const s of seasons) {
        pass += s.pass_yds || 0;
        rush += s.rush_yds || 0;
        rec += s.rec_yds || 0;
      }
      return pass >= 7500 || (rush + rec) >= 4000;
    },
    mlb: (st, seasons) => {
      if (st === "pitching") {
        let g = 0, ip = 0;
        for (const s of seasons) { g += s.g || 0; ip += parseFloat(s.ip) || 0; }
        return g >= 200 || ip >= 500;
      }
      let g = 0;
      for (const s of seasons) g += s.g || 0;
      return g >= 500;
    },
    nhl: (st, seasons) => {
      if (st === "goalie") {
        let gp = 0, w = 0;
        for (const s of seasons) { gp += s.gp || 0; w += s.w || 0; }
        return gp >= 100 || w >= 40;
      }
      let gp = 0, pts = 0;
      for (const s of seasons) { gp += s.gp || 0; pts += s.pts || 0; }
      return gp >= 300 || pts >= 200;
    },
  },
  // Team-scoped All-Time thresholds, applied to only the selected franchise's
  // seasons. A sport with no entry here means "any player who ever played for
  // the team is guessable" (no statistical threshold).
  alltimeTeam: {
    // Threshold is user-curated via the Min PPG dropdown (default 10; 0 lets
    // anyone who played for the team be the answer). Takes minPpg explicitly so
    // a head-to-head lobby can evaluate a different value than the one the
    // single-player view currently has selected.
    nba: (st, seasons, minPpgVal) =>
      seasons.filter((s) => (s.pts || 0) >= minPpgVal).length >= 1,
  },
};

function computeEligibility(sport, data) {
  const a = ELIGIBILITY.active[sport];
  const t = ELIGIBILITY.alltime[sport];
  for (const p of data.players) {
    p._activeEligible = a ? a(p.stat_type, p.seasons) : true;
    // All-Time eligibility is the career threshold for everyone — active and
    // retired players alike are held to the same all-time standard.
    p._alltimeEligible = t ? t(p.stat_type, p.seasons) : true;
  }
}

// Restrict a player's seasons to those with a given franchise. Multi-team
// seasons contribute only the matching per-team split from team_stats.
function seasonsForTeamFamily(p, family) {
  const out = [];
  for (const s of p.seasons) {
    if (Array.isArray(s.team)) {
      for (const ts of (s.team_stats || [])) {
        if (family.has(ts.team)) out.push({ ...ts, season: s.season });
      }
    } else if (family.has(s.team)) {
      out.push(s);
    }
  }
  return out;
}

// Team-scoped SOLUTION eligibility: who can be the mystery player with a team
// selected. The player must have played for the franchise; then:
//   • NFL — judged on FULL-CAREER totals (7,500+ career pass, or 4,000+ career
//     rush+rec); the yards need not have come with the selected team.
//   • NBA — the relaxed team rule (1 season of 10+ PPG *with* the team).
//   • others — the full career bar applied to only that team's seasons.
// Active/retired status is irrelevant here. (Valid *guesses* are broader — see
// getGuessPool.)
function teamScopedEligible(sport, p, family, cfg) {
  cfg = cfg || currentCfg();
  const seasons = seasonsForTeamFamily(p, family);
  if (!seasons.length) return false;
  if (sport === "nfl") return p._alltimeEligible;
  const teamFn = ELIGIBILITY.alltimeTeam[sport] || ELIGIBILITY.alltime[sport];
  return teamFn ? teamFn(p.stat_type, seasons, cfg.minPpg) : true;
}

// Collapse per-team split rows within a season into a single row that carries
// aggregate stats + the list of teams (for logo rendering) + per-team splits
// (kept in `team_stats` in case we want to render one-row-per-team later).
function collapseMlbSeasons(player) {
  const groups = {};
  const order = [];
  for (const s of player.seasons) {
    if (!(s.season in groups)) { groups[s.season] = []; order.push(s.season); }
    groups[s.season].push(s);
  }
  const out = [];
  for (const season of order) {
    const rows = groups[season];
    if (rows.length === 1) { out.push(rows[0]); continue; }
    const agg = rows.find((r) => !r.team) || rows[0];
    const teamRows = rows.filter((r) => r.team);
    if (teamRows.length >= 2) {
      out.push({ ...agg, team: teamRows.map((r) => r.team), team_stats: teamRows });
    } else {
      out.push({ ...agg, team: (agg.team || (teamRows[0] && teamRows[0].team) || "") });
    }
  }
  player.seasons = out;
}

const PREPROCESS = {
  mlb: (data) => { for (const p of data.players) collapseMlbSeasons(p); },
};

function preprocess(sport, data) {
  const fn = PREPROCESS[sport];
  if (fn) fn(data);
}

// Season start year, handling NBA "1979-80", NFL/MLB int year, and NHL 20172018 compressed.
function seasonStartYear(s) {
  return parseInt(String(s.season ?? "").slice(0, 4)) || 0;
}

function getTeamFamily(sport, abbr) {
  // Returns the set of abbrs that map to the same modern franchise (via TEAM_LOGOS + aliases).
  if (!abbr) return null;
  const slugMap = getTeamSlugMap(sport);
  const targetSlug = slugMap[abbr];
  if (!targetSlug) return new Set([abbr]);
  const family = new Set();
  for (const [code, slug] of Object.entries(slugMap)) {
    if (slug === targetSlug) family.add(code);
  }
  return family;
}

// ── Pool configuration ─────────────────────────────────────────────────────
// Pool selection used to read the module-level globals directly, which meant
// only one set of filters could exist at a time. Every pool function now takes
// an explicit config so a head-to-head lobby can evaluate its host's parameters
// without disturbing the single-player view running beside it.
//
// Shape: { sport, mode, pool, era, team, minPpg }. Omitting the argument falls
// back to the live single-player selection, so existing call sites are unchanged.
function currentCfg() {
  return {
    sport: currentSport,
    mode: currentMode,
    pool: currentPool,
    era: decadeCutoff,
    team: teamFilter,
    minPpg: minPpg,
  };
}

// Filters must be satisfied by the SAME season: a Celtics-in-2010s pick means a
// Celtics season that's ALSO 2010+, not "any Celtics season" AND "any 2010+ season".
function passesEraTeamFilter(p, cfg) {
  cfg = cfg || currentCfg();
  const active = cfg.mode === "infinite" && cfg.pool === "alltime";
  const applyDecade = active && cfg.era;
  const applyTeam = active && cfg.team;
  if (!applyDecade && !applyTeam) return true;
  const family = applyTeam ? getTeamFamily(cfg.sport, cfg.team) : null;
  return p.seasons.some((s) => {
    if (applyDecade && seasonStartYear(s) < cfg.era) return false;
    if (applyTeam) {
      const teams = Array.isArray(s.team) ? s.team : [s.team];
      if (!teams.some((t) => family && family.has(t))) return false;
    }
    return true;
  });
}

// ── Player pools ───────────────────────────────────────────────────────────
// All-Time SOLUTION eligibility with no team selected. NBA reads the live
// Min PPG dropdown (5+ seasons averaging at least that PPG); other sports use
// the precomputed career flag.
function alltimeSolutionEligible(sport, p, cfg) {
  cfg = cfg || currentCfg();
  if (sport === "nba") {
    return p.seasons.filter((s) => (s.pts || 0) >= cfg.minPpg).length >= 5;
  }
  return p._alltimeEligible;
}

function getPool(sport, cfg) {
  cfg = cfg || currentCfg();
  const all = datasets[sport]?.players || [];
  const wantActive = cfg.pool === "active";
  // With a team selected (Infinite → All-Time), thresholds are computed from
  // that franchise's seasons only — not the player's whole career.
  const family = (!wantActive && cfg.mode === "infinite" && cfg.team)
    ? getTeamFamily(sport, cfg.team) : null;
  return all.filter((p) => {
    const baseOk = wantActive
      ? p.is_active && p._activeEligible
      : (family ? teamScopedEligible(sport, p, family, cfg) : alltimeSolutionEligible(sport, p, cfg));
    return baseOk && passesEraTeamFilter(p, cfg);
  });
}

// Valid-guess pool: which names the player is allowed to type / see suggested.
// Always a superset of the solution pool:
//   • team selected — ANY player who ever played for that franchise.
//   • NBA All-Time  — any player with a single season at the Min PPG threshold
//     (the answer still needs 5 such seasons; see alltimeSolutionEligible).
//     The threshold MUST fall with cfg.minPpg: it was hardcoded to 10, so
//     lowering Min PPG to 5 or 0 grew the *solution* pool to include sub-10-PPG
//     role players (Jeff Foster, Boban Marjanović, Larry Sanders, …) while the
//     guess pool stayed at 10+ — making them unguessable ANSWERS, since
//     submitGuess silently rejects any name outside this pool. 10 stays as a
//     floor so raising Min PPG never shrinks the autocomplete below what it
//     historically was; lowering it opens the pool up to match the new answers.
//   • otherwise     — matches the solution pool.
function getGuessPool(sport, cfg) {
  cfg = cfg || currentCfg();
  const isAlltime = cfg.pool === "alltime";
  const teamMode = isAlltime && cfg.mode === "infinite" && cfg.team;
  const all = datasets[sport]?.players || [];
  if (teamMode) return all.filter((p) => passesEraTeamFilter(p, cfg));
  if (isAlltime && sport === "nba") {
    const guessThreshold = Math.min(cfg.minPpg, 10);
    return all.filter((p) =>
      p.seasons.some((s) => (s.pts || 0) >= guessThreshold) && passesEraTeamFilter(p, cfg));
  }
  return getPool(sport, cfg);
}

function getDailyPlayer(sport) {
  const isAlltime = currentPool === "alltime";
  const players = datasets[sport]?.players || [];
  const override = DAILY_OVERRIDES[`${todayET()}|${sport}|${isAlltime ? "alltime" : "active"}`];
  if (override) {
    const hit = players.find((p) => normalize(p.full_name) === normalize(override));
    if (hit) return hit;
  }
  const pool = players.filter(p => isAlltime
    ? (!p.is_active && p._alltimeEligible)
    : (p.is_active && p._activeEligible));
  if (!pool.length) return null;
  const seed = dateSeed(todayET(), SPORTS.indexOf(sport) + (isAlltime ? 1000 : 0) + DAILY_SEED_VERSION * 10000);
  return pool[seed % pool.length];
}

function getDailyRevealOrder(player, sport) {
  const n = player.seasons.length;
  const isAlltime = currentPool === "alltime";
  const seed = dateSeed(todayET(), SPORTS.indexOf(sport) + 100 + (isAlltime ? 1000 : 0) + DAILY_SEED_VERSION * 10000);
  return diversifyRevealOrder(seededShuffle([...Array(n).keys()], seed), player.seasons);
}

// Reorder revealed seasons so each successive reveal introduces a team the
// player hasn't shown yet — so a 2nd wrong guess reveals a *different* team.
// Falls back to the base order once every team has appeared.
function diversifyRevealOrder(order, seasons, initialUsed) {
  const teamsOf = (i) => {
    const t = seasons[i].team;
    return Array.isArray(t) ? t : [String(t)];
  };
  const result = [];
  const used = new Set(initialUsed || []);
  const remaining = [...order];
  while (remaining.length) {
    let idx = remaining.findIndex((i) => teamsOf(i).some((t) => !used.has(t)));
    if (idx === -1) idx = 0;
    const pick = remaining.splice(idx, 1)[0];
    result.push(pick);
    teamsOf(pick).forEach((t) => used.add(t));
  }
  return result;
}

// Team-filtered reveal order: reveal a season with the *selected* team first
// (confirming the franchise they filtered on), then a different team next if
// the player has one. Falls back to plain diversify if no season matches.
function teamFirstRevealOrder(order, seasons, family) {
  const teamsOf = (i) => {
    const t = seasons[i].team;
    return Array.isArray(t) ? t : [String(t)];
  };
  const pos = order.findIndex((i) => teamsOf(i).some((t) => family.has(t)));
  if (pos === -1) return diversifyRevealOrder(order, seasons);
  const first = order[pos];
  const rest = order.filter((_, k) => k !== pos);
  // Seed `used` with the whole selected family so the next reveal prefers a
  // season whose team is *not* the one already selected.
  return [first, ...diversifyRevealOrder(rest, seasons, new Set(family))];
}

// ── DOM refs ───────────────────────────────────────────────────────────────
const statsHead = document.getElementById("stats-head");
const statsBody = document.getElementById("stats-body");
const statusEl = document.getElementById("status");
const triesEl = document.getElementById("tries");
const wrongGuessesEl = document.getElementById("wrong-guesses");
const streakEl = document.getElementById("streak-display");
const input = document.getElementById("guess-input");
const suggestionsEl = document.getElementById("suggestions");
const newPlayerBtn = document.getElementById("new-player-btn");

// Autofocus at the START of a game (which re-runs on every sport/mode/pool
// switch) forces the on-screen keyboard up and scroll-jumps the page on a
// phone — it read as the textbox "appearing" out of nowhere when switching
// tabs. Only steal focus where a physical keyboard is likely; mid-game refocus
// after a guess still fires so active typing isn't interrupted.
function focusInputAtStart() {
  if (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) return;
  input.focus();
}

// Reveal-teams preference: defaults to on; an uncheck is remembered.
const revealTeamsCheckbox = document.getElementById("reveal-teams-checkbox");
try { revealTeamsCheckbox.checked = localStorage.getItem("athletele_reveal_teams") !== "0"; } catch (e) {}
revealTeamsCheckbox.addEventListener("change", () => {
  try { localStorage.setItem("athletele_reveal_teams", revealTeamsCheckbox.checked ? "1" : "0"); } catch (e) {}
  if (current) renderTable(current);
});

// "Display positions" (MLB only): adds a Pos column right of Age. Its cells
// unlock on the same wrong-guess reveals as the team column.
const displayPositionsCheckbox = document.getElementById("display-positions-checkbox");
try { displayPositionsCheckbox.checked = localStorage.getItem("athletele_display_positions") === "1"; } catch (e) {}
displayPositionsCheckbox.addEventListener("change", () => {
  try { localStorage.setItem("athletele_display_positions", displayPositionsCheckbox.checked ? "1" : "0"); } catch (e) {}
  if (current) renderTable(current);
});

function updatePositionsToggleVisibility() {
  const row = document.getElementById("positions-toggle");
  if (row) row.style.display = currentSport === "mlb" ? "" : "none";
}

// Team / Conference dropdown sits inline in the "Reveal a ___ on wrong guesses"
// line. The second option's word (conference/league) is sport-dependent.
const revealModeSelect = document.getElementById("reveal-mode-select");
function updateRevealModeDropdown() {
  const info = CONFERENCE_INFO[currentSport];
  revealModeSelect.options[1].text = info ? info.label.toLowerCase() : "conference";
  revealModeSelect.value = revealMode;
}
revealModeSelect.addEventListener("change", () => {
  revealMode = revealModeSelect.value;
  try { localStorage.setItem("athletele_reveal_mode", revealMode); } catch (e) {}
  if (current) renderTable(current);
});
let activeSuggestion = -1;

// ── Per-sport, per-pool storage helpers ────────────────────────────────────
// Shape: s[key][sport][pool] = value
function getPoolBucket(key, sport, pool) {
  const s = loadStorage();
  const sportEntry = s[key] && s[key][sport];
  if (!sportEntry || typeof sportEntry !== "object") return null;
  // Detect legacy per-sport flat shape and discard
  if ("streak" in sportEntry || "wins" in sportEntry || "date" in sportEntry) return null;
  return sportEntry[pool] || null;
}
function setPoolBucket(key, sport, pool, value) {
  const s = loadStorage();
  if (!s[key] || typeof s[key] !== "object" || Array.isArray(s[key])) s[key] = {};
  const sportEntry = s[key][sport];
  const legacy = sportEntry && typeof sportEntry === "object" &&
    ("streak" in sportEntry || "wins" in sportEntry || "date" in sportEntry);
  if (!sportEntry || typeof sportEntry !== "object" || legacy) s[key][sport] = {};
  s[key][sport][pool] = value;
  saveStorage(s);
}

// ── Community daily stats ──────────────────────────────────────────────────
// Shared "X played today · Y solved" counters, backed by the /api endpoints
// (Upstash Redis). Recorded once per browser per day per daily puzzle; the
// game locks after finishing, so a completion fires the record exactly once.
const communityEl = document.getElementById("community-stats");

function communityKey() {
  return `${currentSport}:${currentPool}`;
}

function hasReportedToday() {
  const s = loadStorage();
  return s.dailyReported && s.dailyReported[communityKey()] === todayET();
}

function markReportedToday() {
  const s = loadStorage();
  if (!s.dailyReported || typeof s.dailyReported !== "object") s.dailyReported = {};
  s.dailyReported[communityKey()] = todayET();
  saveStorage(s);
}

function renderCommunity(stats) {
  if (!communityEl) return;
  if (currentMode !== "daily" || !stats || !stats.played) {
    communityEl.style.display = "none";
    communityEl.innerHTML = "";
    return;
  }
  const pct = stats.played ? Math.round((stats.correct / stats.played) * 100) : 0;
  communityEl.style.display = "";
  communityEl.innerHTML =
    `<strong>${stats.played.toLocaleString()}</strong> played today` +
    ` · <strong>${stats.correct.toLocaleString()}</strong> solved` +
    ` <span class="community-pct">(${pct}%)</span>`;
}

async function fetchCommunityStats() {
  if (currentMode !== "daily") { renderCommunity(null); return; }
  const sport = currentSport, pool = currentPool;
  try {
    const r = await fetch(`/api/stats?sport=${sport}&pool=${pool}`);
    if (!r.ok) return;
    const data = await r.json();
    // Ignore late responses if the user has since switched context.
    if (currentMode === "daily" && currentSport === sport && currentPool === pool) {
      renderCommunity(data);
    }
  } catch (_) { /* offline / local dev without functions — stay hidden */ }
}

async function recordCommunityResult(won) {
  if (currentMode !== "daily") return;
  if (hasReportedToday()) { fetchCommunityStats(); return; }
  const sport = currentSport, pool = currentPool;
  try {
    const r = await fetch("/api/record", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sport, pool, won }),
    });
    if (!r.ok) return;
    const data = await r.json();
    markReportedToday();
    if (currentMode === "daily" && currentSport === sport && currentPool === pool) {
      renderCommunity(data);
    }
  } catch (_) { /* network error — will try to record next completion */ }
}

// ── Streak display ─────────────────────────────────────────────────────────
function renderStreaks() {
  if (currentMode === "daily") {
    const ds = getPoolBucket("dailyStreak", currentSport, currentPool) || { streak: 0, bestStreak: 0 };
    streakEl.innerHTML = `<span class="streak-label">Daily streak:</span><strong>${ds.streak || 0}</strong><span class="streak-best">Best: ${ds.bestStreak || 0}</span>`;
  } else {
    const is_ = getPoolBucket("infiniteStreak", currentSport, currentPool) || { streak: 0, bestStreak: 0 };
    streakEl.innerHTML = `<span class="streak-label">Streak:</span><strong>${is_.streak || 0}</strong><span class="streak-best">Best: ${is_.bestStreak || 0}</span>`;
  }
}

// ── Render ─────────────────────────────────────────────────────────────────
function normalize(name) {
  return name.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, "");
}

function fmtValue(v, isPct = false) {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") {
    if (isPct) return v.toFixed(3).replace(/^0\./, ".").replace(/^-0\./, "-.");
    if (Number.isInteger(v)) return String(v);
    return v.toFixed(1);
  }
  return String(v);
}

// NFL: order the stat groups to match the player's position.
// QB: passing first (default). RB: rushing, receiving, passing.
// WR/TE: receiving, rushing, passing.
const NFL_STAT_GROUPS = {
  pass: ["pass_att", "pass_yds", "pass_td", "interceptions"],
  rush: ["rush_att", "rush_yds", "rush_td"],
  rec: ["rec", "rec_yds", "rec_td"],
};

function nflPrimaryPosition(player) {
  const counts = {};
  for (const s of player.seasons) {
    const pos = s.position || "";
    counts[pos] = (counts[pos] || 0) + 1;
  }
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || "";
}

function orderNflColumns(columns, player) {
  const pos = nflPrimaryPosition(player);
  const groupOrder =
    pos === "RB" || pos === "FB" ? ["rush", "rec", "pass"] :
    pos === "WR" || pos === "TE" ? ["rec", "rush", "pass"] :
    ["pass", "rush", "rec"]; // QB and anything else
  const grouped = new Set(Object.values(NFL_STAT_GROUPS).flat());
  const byKey = {};
  for (const c of columns) byKey[c.key] = c;
  const lead = columns.filter((c) => !grouped.has(c.key));
  const tail = groupOrder.flatMap((g) => NFL_STAT_GROUPS[g].map((k) => byKey[k]).filter(Boolean));
  return [...lead, ...tail];
}

// Insert a Pos column immediately to the right of Age (MLB only).
function withPositionColumn(columns) {
  if (columns.some((c) => c.key === "pos")) return columns;
  const out = [...columns];
  const ageIdx = out.findIndex((c) => c.key === "age");
  out.splice(ageIdx >= 0 ? ageIdx + 1 : Math.min(1, out.length), 0, { key: "pos", label: "Pos" });
  return out;
}

// Everything renderTable needs that isn't the player: where to draw, which rows
// are revealed, and how. Defaults to the single-player view's live state so
// existing callers are unchanged; a head-to-head match passes its own so both
// tables can be on screen with independent reveals.
function soloTableView() {
  return {
    sport: currentSport,
    head: statsHead,
    body: statsBody,
    revealed: revealedIndices,
    late: lateRevealedIndices,
    over: gameOver,
    showTeams: revealTeamsCheckbox.checked,
    revealMode: revealMode,
    showPositions: displayPositionsCheckbox.checked,
  };
}

function renderTable(player, view) {
  view = view || soloTableView();
  const data = datasets[view.sport];
  let columns = data.columns[player.stat_type] || data.columns.default;
  if (view.sport === "nfl") columns = orderNflColumns(columns, player);
  if (view.sport === "mlb" && view.showPositions) columns = withPositionColumn(columns);

  const tr = document.createElement("tr");
  tr.innerHTML = columns.map((c) => `<th>${c.label}</th>`).join("");
  view.head.innerHTML = "";
  view.head.appendChild(tr);

  view.body.innerHTML = "";
  for (let i = 0; i < player.seasons.length; i++) {
    const s = player.seasons[i];
    const row = document.createElement("tr");
    row.innerHTML = columns.map((c) => {
      if (c.key === "team") {
        const raw = s[c.key];
        const teamVal = Array.isArray(raw) ? raw : (fmtValue(raw) || "—");
        const year = seasonStartYear(s);
        const isRevealed = view.revealed.has(i);
        const isLate = view.late.has(i);
        // Game over: always show the real teams, unblurred (regardless of mode).
        if (view.over) {
          if (isRevealed || isLate) {
            const cls = isLate ? "team-late" : "team-revealed";
            return `<td class="${cls}">${teamCellContent(teamVal, view.sport, year)}</td>`;
          }
          return `<td class="team-hidden">???</td>`;
        }
        // Mid-game revealed cell.
        if (isRevealed) {
          if (view.showTeams) {
            const inner = view.revealMode === "conference"
              ? confCellContent(teamVal, view.sport, year)
              : teamCellContent(teamVal, view.sport, year);
            return `<td class="team-revealed">${inner}</td>`;
          }
          // Hidden: uniform blurred league logo — leaks nothing about the team.
          return `<td class="team-revealed team-cell-blurred">${leagueLogoPlaceholder(view.sport)}</td>`;
        }
        return `<td class="team-hidden">???</td>`;
      }
      // Position unlocks on the same reveals as the team column.
      if (c.key === "pos") {
        const val = fmtValue(s.pos) || "—";
        const isRevealed = view.revealed.has(i);
        const isLate = view.late.has(i);
        if (view.over) {
          if (isRevealed || isLate) {
            return `<td class="${isLate ? "team-late" : "team-revealed"}">${val}</td>`;
          }
          return `<td class="team-hidden">???</td>`;
        }
        if (isRevealed) return `<td class="team-revealed">${val}</td>`;
        return `<td class="team-hidden">???</td>`;
      }
      if (c.key === "season" && view.sport === "nhl") {
        const str = String(s[c.key] ?? "");
        return `<td>${str.length === 8 ? `${str.slice(0, 4)}-${str.slice(6, 8)}` : str}</td>`;
      }
      const isPct = c.label.endsWith("%");
      return `<td>${fmtValue(s[c.key], isPct)}</td>`;
    }).join("");
    view.body.appendChild(row);
  }
}

function updateTriesDisplay() {
  if (gameOver) { triesEl.textContent = ""; return; }
  const left = 3 - wrongGuesses.length;
  triesEl.textContent = `Tries left: ${left}`;
}

function renderWrongGuesses() {
  if (!wrongGuesses.length) { wrongGuessesEl.innerHTML = ""; return; }
  wrongGuessesEl.innerHTML = "Guessed: " + wrongGuesses.map((g) => `<span>${g}</span>`).join("");
}

function showResult(type, message) {
  statusEl.textContent = message;
  statusEl.className = "status " + type;
  statusEl.classList.remove("result-pop");
  void statusEl.offsetWidth;
  statusEl.classList.add("result-pop");
}

// ── Game logic ─────────────────────────────────────────────────────────────
function revealNextTeam() {
  const next = revealOrder.find((i) => !revealedIndices.has(i));
  if (next !== undefined) revealedIndices.add(next);
}

function resetGameUI() {
  wrongGuesses = [];
  revealedIndices = new Set();
  lateRevealedIndices = new Set();
  gameOver = false;
  statusEl.textContent = "";
  statusEl.className = "status";
  statusEl.classList.remove("result-pop");
  input.value = "";
  input.disabled = false;
  hideSuggestions();
  renderWrongGuesses();
  updateTriesDisplay();
  newPlayerBtn.style.display = "none";
}

function showNewPlayerBtn() {
  if (currentMode === "infinite") newPlayerBtn.style.display = "";
}

function startGame() {
  resetGameUI();
  if (currentMode === "daily") {
    startDailyGame();
  } else {
    startInfiniteGame();
  }
  renderStreaks();
  renderCommunity(null); // hide immediately so stale counts never linger
  if (currentMode === "daily") fetchCommunityStats();
}

function startDailyGame() {
  const today = todayET();
  const saved = getPoolBucket("daily", currentSport, currentPool);

  current = getDailyPlayer(currentSport);
  if (!current) return;

  revealOrder = getDailyRevealOrder(current, currentSport);

  if (saved && saved.date === today && (saved.version || 0) === DAILY_SEED_VERSION) {
    // Restore saved state
    wrongGuesses = saved.guesses || [];
    revealedIndices = new Set(saved.revealedIndices || []);
    lateRevealedIndices = new Set(saved.lateRevealedIndices || []);
    gameOver = saved.solved || saved.failed;
    renderWrongGuesses();
    updateTriesDisplay();
    if (saved.solved) {
      showResult("correct", `Correct! It was ${current.full_name}.`);
      input.disabled = true;
    } else if (saved.failed) {
      showResult("lost", `The answer was ${current.full_name}.`);
      input.disabled = true;
    }
    // If this daily finished but was never counted (e.g. finished before the
    // backend existed, or the record POST failed), record it now. Guarded by
    // hasReportedToday() so it fires at most once per browser per day.
    if (gameOver && !hasReportedToday()) recordCommunityResult(!!saved.solved);
  } else {
    saveDailyState(false, false);
  }

  renderTable(current);
  if (!gameOver) focusInputAtStart();
}

// function startInfiniteGame() {
//   const pool = getPool(currentSport);
//   if (!pool.length) return;
//   current = pool[Math.floor(Math.random() * pool.length)];
//   revealOrder = seededShuffle([...Array(current.seasons.length).keys()], Math.floor(Math.random() * 1e9));
//   renderTable(current);
//   input.focus();
// }


//FOR SELECTING PLAYERS FOR PROMOTION CLIPS
//http://localhost:8000/?sport=nba&player=Jayson+Tatum
//http://localhost:8000/?sport=nfl&mode=infinite&pool=alltime&player=Emmitt+Smith

function startInfiniteGame() {
  const pool = getPool(currentSport);
  if (!pool.length) return;
  const forced = new URLSearchParams(location.search).get("player");
  const forcedHit = forced && pool.find(p => normalize(p.full_name) === normalize(forced));
  current = forcedHit || pool[Math.floor(Math.random() * pool.length)];
  const baseOrder = seededShuffle([...Array(current.seasons.length).keys()], Math.floor(Math.random() * 1e9));
  const family = (currentPool === "alltime" && teamFilter)
    ? getTeamFamily(currentSport, teamFilter) : null;
  revealOrder = family
    ? teamFirstRevealOrder(baseOrder, current.seasons, family)
    : diversifyRevealOrder(baseOrder, current.seasons);
  renderTable(current);
  focusInputAtStart();

}

function saveDailyState(solved, failed) {
  setPoolBucket("daily", currentSport, currentPool, {
    date: todayET(),
    version: DAILY_SEED_VERSION,
    guesses: wrongGuesses,
    solved,
    failed,
    revealedIndices: [...revealedIndices],
    lateRevealedIndices: [...lateRevealedIndices],
  });
}

function updateDailyStreak(won) {
  if (!won) return;
  const today = todayET();
  const ds = getPoolBucket("dailyStreak", currentSport, currentPool) || { streak: 0, lastDate: null, bestStreak: 0 };
  if (ds.lastDate === today) return; // already counted today
  const yesterday = yesterdayET(today);
  ds.streak = ds.lastDate === yesterday ? ds.streak + 1 : 1;
  ds.lastDate = today;
  ds.bestStreak = Math.max(ds.bestStreak || 0, ds.streak);
  setPoolBucket("dailyStreak", currentSport, currentPool, ds);
}

function updateInfiniteStreak(won) {
  const is_ = getPoolBucket("infiniteStreak", currentSport, currentPool) || { streak: 0, bestStreak: 0 };
  is_.streak = won ? is_.streak + 1 : 0;
  is_.bestStreak = Math.max(is_.bestStreak || 0, is_.streak);
  setPoolBucket("infiniteStreak", currentSport, currentPool, is_);
}

function recordResult(mode, won) {
  const key = mode === "daily" ? "dailyTotals" : "infiniteTotals";
  const t = getPoolBucket(key, currentSport, currentPool) || { wins: 0, losses: 0 };
  if (won) t.wins += 1; else t.losses += 1;
  setPoolBucket(key, currentSport, currentPool, t);
}

function submitGuess() {
  if (gameOver) return;
  const raw = input.value.trim();
  const guess = normalize(raw);
  if (!guess) return;

  const pool = getGuessPool(currentSport);
  if (!pool.some((p) => normalize(p.full_name) === guess)) return;

  hideSuggestions();
  input.value = "";

  if (guess === normalize(current.full_name)) {
    gameOver = true;
    input.disabled = true;
    for (let i = 0; i < current.seasons.length; i++) {
      if (!revealedIndices.has(i)) lateRevealedIndices.add(i);
    }
    renderTable(current);
    playWinSound();
    showResult("correct", `Correct! It was ${current.full_name}.`);
    updateTriesDisplay();
    recordResult(currentMode, true);
    if (currentMode === "daily") { saveDailyState(true, false); updateDailyStreak(true); recordCommunityResult(true); }
    else { updateInfiniteStreak(true); showNewPlayerBtn(); }
    renderStreaks();
    return;
  }

  wrongGuesses.push(raw);
  const triesLeft = 3 - wrongGuesses.length;
  if (triesLeft > 0) revealNextTeam();
  renderWrongGuesses();
  renderTable(current);
  if (triesLeft <= 0) {
    gameOver = true;
    input.disabled = true;
    for (let i = 0; i < current.seasons.length; i++) {
      if (!revealedIndices.has(i)) lateRevealedIndices.add(i);
    }
    renderTable(current);
    playLoseSound();
    showResult("lost", `The answer was ${current.full_name}.`);
    recordResult(currentMode, false);
    if (currentMode === "daily") { saveDailyState(false, true); recordCommunityResult(false); }
    else { updateInfiniteStreak(false); showNewPlayerBtn(); }
  } else {
    showResult("wrong", `Wrong — ${triesLeft} ${triesLeft === 1 ? "try" : "tries"} left.`);
    if (currentMode === "daily") saveDailyState(false, false);
    input.focus();
  }
  updateTriesDisplay();
  renderStreaks();
}

// ── Suggestions ────────────────────────────────────────────────────────────
function getSuggestions(query) {
  const qWords = normalize(query).split(" ").filter(Boolean);
  if (!qWords.length) return [];
  const pool = getGuessPool(currentSport);
  const seen = new Set();
  const matches = [];
  for (const p of pool) {
    const tokens = normalize(p.full_name).split(" ");
    if (!qWords.every((qw) => tokens.some((t) => t.startsWith(qw)))) continue;
    const key = normalize(p.full_name);
    if (seen.has(key)) continue;
    seen.add(key);
    matches.push(p);
  }
  matches.sort((a, b) => a.full_name.localeCompare(b.full_name));
  return matches.slice(0, 8);
}

function hideSuggestions() {
  suggestionsEl.classList.remove("open");
  suggestionsEl.innerHTML = "";
  activeSuggestion = -1;
}

function renderSuggestions(matches) {
  activeSuggestion = -1;
  if (!matches.length) { hideSuggestions(); return; }
  suggestionsEl.innerHTML = matches.map((p, i) =>
    `<div class="suggestion-item" data-index="${i}">${p.full_name}</div>`
  ).join("");
  suggestionsEl.classList.add("open");
  suggestionsEl.querySelectorAll(".suggestion-item").forEach((el) => {
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      input.value = el.textContent;
      hideSuggestions();
      submitGuess();
    });
  });
}

function updateActiveSuggestionHighlight(items) {
  items.forEach((el, i) => el.classList.toggle("active", i === activeSuggestion));
  if (activeSuggestion >= 0 && items[activeSuggestion]) items[activeSuggestion].scrollIntoView({ block: "nearest" });
}

// ── Sport / Mode switching ─────────────────────────────────────────────────
function switchSport(sport) {
  currentSport = sport;
  currentMode = "daily";
  currentPool = "active";
  decadeCutoff = 0;
  teamFilter = "";
  document.querySelectorAll(".sport-tab").forEach((el) => el.classList.toggle("active", el.dataset.sport === sport));
  document.querySelectorAll(".mode-tab[data-mode]").forEach((el) => el.classList.toggle("active", el.dataset.mode === "daily"));
  document.querySelectorAll("[data-pool]").forEach((el) => el.classList.toggle("active", el.dataset.pool === "active"));
  populateTeamDropdown();
  updateRevealModeDropdown();
  updateDecadeRowVisibility();
  updatePositionsToggleVisibility();
  renderLogoBank();
  writeUrlState();
  loadAndStart();
}

function switchMode(mode) {
  currentMode = mode;
  document.querySelectorAll(".mode-tab").forEach((el) => el.classList.toggle("active", el.dataset.mode === mode));
  currentPool = "active";
  document.querySelectorAll("[data-pool]").forEach((b) => b.classList.toggle("active", b.dataset.pool === "active"));
  updateDecadeRowVisibility();
  writeUrlState();
  loadAndStart();
}

function updateDecadeRowVisibility() {
  const row = document.getElementById("decade-row");
  const visible = currentMode === "infinite" && currentPool === "alltime";
  row.style.display = visible ? "" : "none";
  if (!visible) {
    decadeCutoff = 0;
    teamFilter = "";
    minPpg = 10;
    const dsel = document.getElementById("decade-filter");
    if (dsel) dsel.value = "0";
    const tsel = document.getElementById("team-filter");
    if (tsel) tsel.value = "";
    const mpsel = document.getElementById("min-ppg-filter");
    if (mpsel) mpsel.value = "10";
  }
  updateMinPpgVisibility();
}

// The Min PPG curation dropdown applies to NBA All-Time (Infinite). It tunes
// the per-season PPG threshold for both the whole-career pool (5+ seasons) and,
// when a team is selected, the team-scoped pool (1+ season with that team).
function updateMinPpgVisibility() {
  const wrap = document.getElementById("min-ppg-wrap");
  if (!wrap) return;
  const show = currentSport === "nba" && currentMode === "infinite"
    && currentPool === "alltime";
  wrap.style.display = show ? "" : "none";
}

function populateTeamDropdown() {
  const sel = document.getElementById("team-filter");
  if (!sel) return;
  const teams = [];
  for (const divisions of (TEAM_LOGOS[currentSport] || [])) {
    for (const div of divisions) {
      for (const [abbr, slug, name] of div) teams.push({ abbr, name });
    }
  }
  teams.sort((a, b) => a.name.localeCompare(b.name));
  sel.innerHTML = `<option value="">All teams</option>` +
    teams.map((t) => `<option value="${t.abbr}">${t.name}</option>`).join("");
  sel.value = teamFilter || "";
}

// Is the loaded dataset good enough for what the caller needs? The Active-only
// file covers Active-pool play; anything that reads retired players (the All-Time
// pool) needs the full file. A loaded full file satisfies every need.
function datasetReady(sport, needFull) {
  const d = datasets[sport];
  return !!d && (d._full || !needFull);
}

// Fetch + prepare one sport's dataset, at most once per variant. Concurrent
// callers share the in-flight request, so a head-to-head lobby joining on the
// same sport the daily game is already loading doesn't pull the file twice.
//
// `needFull` picks the file: false → the small Active-only file (the default),
// true → the full all-time file (fetched only when someone selects All-Time).
// Loading the full file upgrades the in-memory copy; the Active file never
// overwrites an already-loaded full one.
const _datasetPromises = {};
function ensureDataset(sport, needFull) {
  needFull = !!needFull;
  if (datasetReady(sport, needFull)) return Promise.resolve(datasets[sport]);
  const variant = needFull ? "full" : "active";
  const key = sport + ":" + variant;
  if (_datasetPromises[key]) return _datasetPromises[key];
  const url = needFull ? SPORT_FILES[sport] : SPORT_ACTIVE_FILES[sport];
  const attempt = (n) =>
    fetch(url)
      .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then((data) => {
        preprocess(sport, data);
        computeEligibility(sport, data);
        data._full = needFull;
        // Never downgrade: keep a full dataset if one is already in memory.
        if (!datasets[sport] || (needFull && !datasets[sport]._full)) datasets[sport] = data;
        return datasets[sport];
      })
      .catch((err) => {
        // Flaky connection or interrupted transfer — retry with backoff (max 3).
        if (n < 3) {
          return new Promise((res) => setTimeout(res, 1000 * (n + 1))).then(() => attempt(n + 1));
        }
        delete _datasetPromises[key]; // let a later attempt start clean
        throw err;
      });
  _datasetPromises[key] = attempt(0);
  return _datasetPromises[key];
}

function loadAndStart() {
  const sport = currentSport;
  const needFull = currentPool === "alltime";
  if (datasetReady(sport, needFull)) {
    startGame();
    return;
  }
  ensureDataset(sport, needFull)
    .then(() => { if (sport === currentSport) startGame(); })
    .catch(() => {});
}

// ── Event listeners ────────────────────────────────────────────────────────
// Bind a handler by element id, tolerating a missing element.
//
// These registrations run at the top level of the script, so a bare
// getElementById(...).addEventListener() on an element that no longer exists
// throws and aborts the REST of the file — including the loadAndStart() call at
// the bottom, which leaves the page rendered but empty with no data. That is
// exactly what happened when the top banner (and its #banner-feedback-link) was
// commented out. Warn loudly in the console, but never take the game down over
// a piece of optional chrome.
function on(id, event, handler, opts) {
  const el = document.getElementById(id);
  if (!el) {
    console.warn("[athletele] no #" + id + " in the DOM — skipping its " + event + " handler");
    return null;
  }
  el.addEventListener(event, handler, opts);
  return el;
}
on("guess-btn", "click", submitGuess);
newPlayerBtn.addEventListener("click", () => { if (currentMode === "infinite") { resetGameUI(); startInfiniteGame(); renderStreaks(); } });

input.addEventListener("input", () => { if (!gameOver) renderSuggestions(getSuggestions(input.value)); });

input.addEventListener("keydown", (e) => {
  const items = Array.from(suggestionsEl.querySelectorAll(".suggestion-item"));
  const isOpen = suggestionsEl.classList.contains("open") && items.length;
  if (isOpen && e.key === "ArrowDown") { e.preventDefault(); activeSuggestion = (activeSuggestion + 1) % items.length; updateActiveSuggestionHighlight(items); return; }
  if (isOpen && e.key === "ArrowUp") { e.preventDefault(); activeSuggestion = (activeSuggestion - 1 + items.length) % items.length; updateActiveSuggestionHighlight(items); return; }
  if (isOpen && e.key === "Escape") { hideSuggestions(); return; }
  if (e.key === "Enter") {
    if (isOpen && activeSuggestion >= 0) { e.preventDefault(); input.value = items[activeSuggestion].textContent; hideSuggestions(); submitGuess(); return; }
    hideSuggestions();
    submitGuess();
  }
});

input.addEventListener("blur", () => setTimeout(hideSuggestions, 100));

document.querySelectorAll(".sport-tab").forEach((el) => el.addEventListener("click", () => switchSport(el.dataset.sport)));
document.querySelectorAll(".mode-tab[data-mode]").forEach((el) => el.addEventListener("click", () => switchMode(el.dataset.mode)));
document.querySelectorAll("[data-pool]").forEach((el) => {
  el.addEventListener("click", () => {
    currentPool = el.dataset.pool;
    document.querySelectorAll("[data-pool]").forEach(b => b.classList.toggle("active", b.dataset.pool === currentPool));
    updateDecadeRowVisibility();
    writeUrlState();
    // All-Time needs the full (retired players) file. It isn't shipped by
    // default, so the first switch into All-Time fetches it, then starts.
    const needFull = currentPool === "alltime";
    if (datasetReady(currentSport, needFull)) { startGame(); return; }
    const sport = currentSport, pool = currentPool;
    resetGameUI();
    statusEl.textContent = "Loading players…";
    ensureDataset(sport, needFull)
      .then(() => { if (sport === currentSport && pool === currentPool) startGame(); })
      .catch(() => { if (sport === currentSport && pool === currentPool) statusEl.textContent = "Couldn't load players — check your connection and try again."; });
  });
});

on("decade-filter", "change", (e) => {
  decadeCutoff = parseInt(e.target.value) || 0;
  writeUrlState();
  if (currentMode === "infinite") { resetGameUI(); startInfiniteGame(); renderStreaks(); }
});

on("team-filter", "change", (e) => {
  teamFilter = e.target.value || "";
  updateMinPpgVisibility();
  writeUrlState();
  if (currentMode === "infinite") { resetGameUI(); startInfiniteGame(); renderStreaks(); }
});

on("min-ppg-filter", "change", (e) => {
  const v = parseInt(e.target.value);
  minPpg = [0, 5, 10, 15, 20].includes(v) ? v : 10;
  writeUrlState();
  if (currentMode === "infinite") { resetGameUI(); startInfiniteGame(); renderStreaks(); }
});

// ── Modals ─────────────────────────────────────────────────────────────────
function openModal(id) { document.getElementById(id).classList.add("open"); }
function closeModal(id) { document.getElementById(id).classList.remove("open"); }
function openFeedbackModal(type) {
  const sportEl = document.getElementById("feedback-sport");
  if (sportEl) sportEl.value = currentSport.toUpperCase();
  const typeEl = document.getElementById("feedback-type");
  if (typeEl) typeEl.value = type || typeEl.value || "suggestion";
  openModal("feedback-modal");
}

// ── Theme toggle ───────────────────────────────────────────────────────────
const themeBtn = document.getElementById("theme-btn");

function updateThemeBtn() {
  const t = document.documentElement.getAttribute("data-theme");
  // Label shows the mode you'd switch TO
  themeBtn.textContent = t === "dark" ? "Light" : "Dark";
}

themeBtn.addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try { localStorage.setItem("athletele_theme", next); } catch (e) {}
  updateThemeBtn();
});

updateThemeBtn();

on("info-btn", "click", () => openModal("info-modal"));
on("info-feedback-link", "click", () => {
  closeModal("info-modal");
  openFeedbackModal();
});
let statsSport = "nba";
let statsPool = "active";
// Statistics now lives as a tab inside the info ("?") modal rather than behind
// its own header button — streaks are the fun part, the totals are a footnote.
document.querySelectorAll(".info-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    const want = tab.dataset.infoTab;
    document.querySelectorAll(".info-tab").forEach((t) =>
      t.classList.toggle("active", t === tab));
    const help = document.getElementById("info-pane-help");
    const stats = document.getElementById("info-pane-stats");
    if (help) help.hidden = want !== "help";
    if (stats) stats.hidden = want !== "stats";
    if (want === "stats") {
      statsSport = currentSport;
      statsPool = currentPool;
      renderStatsModal();
    }
  });
});
document.querySelectorAll("[data-stats-sport]").forEach((el) => {
  el.addEventListener("click", () => { statsSport = el.dataset.statsSport; renderStatsModal(); });
});
document.querySelectorAll("[data-stats-pool]").forEach((el) => {
  el.addEventListener("click", () => { statsPool = el.dataset.statsPool; renderStatsModal(); });
});

function renderStatsModal() {
  document.querySelectorAll("[data-stats-sport]").forEach((el) => el.classList.toggle("active", el.dataset.statsSport === statsSport));
  document.querySelectorAll("[data-stats-pool]").forEach((el) => el.classList.toggle("active", el.dataset.statsPool === statsPool));
  const daily = getPoolBucket("dailyTotals", statsSport, statsPool) || { wins: 0, losses: 0 };
  const dStreak = getPoolBucket("dailyStreak", statsSport, statsPool) || { streak: 0, bestStreak: 0 };
  const inf = getPoolBucket("infiniteTotals", statsSport, statsPool) || { wins: 0, losses: 0 };
  const iStreak = getPoolBucket("infiniteStreak", statsSport, statsPool) || { streak: 0, bestStreak: 0 };
  const rate = (w, l) => (w + l) ? Math.round((w / (w + l)) * 100) + "%" : "—";

  const cell = (val, label) => `<div class="stat-cell"><span class="stat-value">${val}</span><span class="stat-label">${label}</span></div>`;

  document.getElementById("stats-daily").innerHTML =
    cell(daily.wins + daily.losses, "Played") +
    cell(daily.wins, "Correct") +
    cell(daily.losses, "Wrong") +
    cell(rate(daily.wins, daily.losses), "Win %") +
    cell(dStreak.bestStreak || 0, "Best Streak");

  document.getElementById("stats-infinite").innerHTML =
    cell(inf.wins + inf.losses, "Played") +
    cell(inf.wins, "Correct") +
    cell(inf.losses, "Wrong") +
    cell(rate(inf.wins, inf.losses), "Win %") +
    cell(iStreak.bestStreak || 0, "Best Streak");
}
on("feedback-btn", "click", () => {
  openFeedbackModal();
});
on("banner-feedback-link", "click", (e) => {
  e.preventDefault();
  openFeedbackModal("bug");
});
document.querySelectorAll(".modal-close").forEach((btn) => btn.addEventListener("click", () => closeModal(btn.dataset.close)));
document.querySelectorAll(".modal-overlay").forEach((overlay) => overlay.addEventListener("click", (e) => { if (e.target === overlay) closeModal(overlay.id); }));

on("feedback-form", "submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  try {
    const res = await fetch(form.action, { method: "POST", body: new FormData(form), headers: { Accept: "application/json" } });
    if (res.ok) {
      form.reset();
      document.getElementById("feedback-success").style.display = "block";
      setTimeout(() => { document.getElementById("feedback-success").style.display = "none"; closeModal("feedback-modal"); }, 2500);
    }
  } catch (_) {}
});

// ── Init ───────────────────────────────────────────────────────────────────
(function applyInitialUrlState() {
  const u = readUrlState();
  if (u.sport) currentSport = u.sport;
  if (u.mode) currentMode = u.mode;
  if (u.pool) currentPool = u.pool;
  if (u.era) decadeCutoff = u.era;
  if (u.team) teamFilter = u.team;
  if (u.minPpg != null) minPpg = u.minPpg;
  // Sync visible tab highlighting to match the initial state
  document.querySelectorAll(".sport-tab").forEach((el) =>
    el.classList.toggle("active", el.dataset.sport === currentSport));
  document.querySelectorAll(".mode-tab[data-mode]").forEach((el) =>
    el.classList.toggle("active", el.dataset.mode === currentMode));
  document.querySelectorAll("[data-pool]").forEach((el) =>
    el.classList.toggle("active", el.dataset.pool === currentPool));
  const dsel = document.getElementById("decade-filter");
  if (dsel) dsel.value = String(decadeCutoff || 0);
  updateDecadeRowVisibility();
})();
renderLogoBank();
populateTeamDropdown();
updateRevealModeDropdown();
updatePositionsToggleVisibility();
// team dropdown is populated per-sport; if a team was in URL, reselect it
const _tsel = document.getElementById("team-filter");
if (_tsel && teamFilter) _tsel.value = teamFilter;
const _mpsel = document.getElementById("min-ppg-filter");
if (_mpsel) _mpsel.value = String(minPpg);
updateMinPpgVisibility();
loadAndStart();
