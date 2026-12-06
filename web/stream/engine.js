/* engine.js — self-contained port of Athletele's NFL game rules for the LIVE
 * stream overlay. This deliberately does NOT import or touch app.js / h2h.js, so
 * the live site is completely unaffected. It reuses the same *data*
 * (web/data/nfl.json) and mirrors the same rules (eligibility, reveal order,
 * column ordering, normalization) so the stream behaves like the real game.
 *
 * Everything is attached to window.StreamEngine.
 */
(function () {
  "use strict";

  // Round shape — mirrors h2h.js exactly.
  const ROUND_MS = 60000; // a player is on screen for one minute
  const REVEAL_AT = [20000, 40000, 50000]; // three team reveals, then no more
  const CELEBRATE_MS = 10000; // fully-revealed answer held between rounds

  // Stream-only: drop stat columns that are zero for EVERY season of a player, so
  // a QB's empty receiving columns don't shrink the whole table. Toggle off to
  // show the full authentic box score.
  const TRIM_ZERO_COLS = true;

  // ── Normalization ──────────────────────────────────────────────────────────
  // Same idea as app.js normalize(): lowercase, strip accents, drop punctuation.
  // Adds whitespace-collapse so messy comment spacing still matches. Used on BOTH
  // sides of every comparison, so it just needs to be internally consistent.
  function normalize(name) {
    return String(name == null ? "" : name)
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9 ]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function fmtValue(v) {
    if (v === null || v === undefined || v === "") return "";
    if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(1);
    return String(v);
  }

  // NFL season is an integer year (2024). Handles the other sports' formats too.
  function seasonStartYear(s) {
    return parseInt(String(s && s.season != null ? s.season : "").slice(0, 4)) || 0;
  }

  function teamsOfSeason(s) {
    const t = s.team;
    return Array.isArray(t) ? t.map(String) : [String(t)];
  }

  // ── NFL columns ──────────────────────────────────────────────────────────
  const NFL_STAT_GROUPS = {
    pass: ["pass_att", "pass_yds", "pass_td", "interceptions"],
    rush: ["rush_att", "rush_yds", "rush_td"],
    rec: ["rec", "rec_yds", "rec_td"],
  };

  function nflPrimaryPosition(player) {
    const counts = {};
    for (const s of player.seasons) {
      const p = s.position || "";
      counts[p] = (counts[p] || 0) + 1;
    }
    return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || "";
  }

  // Order the stat groups to match the player's position (port of app.js).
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

  // The columns actually shown for one player: ordered, with irrelevant stat
  // GROUPS removed for legibility — a QB drops the whole receiving group, not
  // just the zero cells (so a fluke 1-yard catch can't keep 3 columns alive).
  // season / team / position / games always stay.
  // Which stat groups a position shows — the box-score convention:
  //   QB → passing + rushing · RB → rushing + receiving · WR/TE → receiving + rushing.
  // orderNflColumns already sequences them (WR receiving-first, RB rushing-first);
  // this just drops the groups that don't belong to the position.
  const POS_GROUPS = {
    QB: ["pass", "rush"],
    RB: ["rush", "rec"], FB: ["rush", "rec"], HB: ["rush", "rec"],
    WR: ["rec", "rush"], TE: ["rec", "rush"],
  };
  function displayColumns(columns, player) {
    const ordered = orderNflColumns(columns, player);
    if (!TRIM_ZERO_COLS) return ordered;
    const pos = nflPrimaryPosition(player);
    let groups = POS_GROUPS[pos];
    if (!groups) {
      // Unknown/utility position — keep whichever groups have real volume.
      const y = { pass: 0, rush: 0, rec: 0 };
      for (const s of player.seasons) { y.pass += s.pass_yds || 0; y.rush += s.rush_yds || 0; y.rec += s.rec_yds || 0; }
      groups = ["pass", "rush", "rec"].filter((g) => y[g] >= 50);
      if (!groups.length) groups = ["pass", "rush", "rec"];
    }
    const show = new Set(groups);
    const keyGroup = {};
    for (const [g, keys] of Object.entries(NFL_STAT_GROUPS)) for (const k of keys) keyGroup[k] = g;
    return ordered.filter((c) => {
      const g = keyGroup[c.key];
      return g ? show.has(g) : true; // season / team / position / g always
    });
  }

  // ── NFL team logos (ported from app.js teamCellContent) ────────────────────
  const NFL_SLUG = {
    BUF: "buf", MIA: "mia", NE: "ne", NYJ: "nyj", BAL: "bal", CIN: "cin", CLE: "cle",
    PIT: "pit", HOU: "hou", IND: "ind", JAX: "jax", TEN: "ten", DEN: "den", KC: "kc",
    LV: "lv", LAC: "lac", DAL: "dal", NYG: "nyg", PHI: "phi", WAS: "wsh", CHI: "chi",
    DET: "det", GB: "gb", MIN: "min", ATL: "atl", CAR: "car", NO: "no", TB: "tb",
    ARI: "ari", LAR: "lar", SF: "sf", SEA: "sea", LA: "lar",
  };
  // Year-aware overrides where a code now belongs to a DIFFERENT franchise.
  const HISTORICAL_NFL = {
    HOU: [{ through: 1996, name: "Houston Oilers", logo: "/logos/nfl-hou-oilers.png" }],
    BAL: [{ through: 1983, name: "Baltimore Colts", logo: "/logos/nfl-bal-colts.png" }],
  };
  const _onerr = "this.style.display='none';this.nextElementSibling.style.display='inline';";
  function _logoCell(teamVal, year) {
    const hist = (HISTORICAL_NFL[teamVal] || []).find((r) => year && year <= r.through);
    if (hist) {
      return `<span class="team-cell"><img class="team-cell-logo" src="${hist.logo}" alt="${hist.name}" title="${hist.name}" onerror="${_onerr}"><span class="team-cell-abbr" style="display:none">${teamVal}</span></span>`;
    }
    const slug = NFL_SLUG[teamVal];
    if (!slug) return `<span class="team-cell"><span class="team-cell-abbr">${teamVal}</span></span>`;
    return `<span class="team-cell"><img class="team-cell-logo" src="https://a.espncdn.com/i/teamlogos/nfl/500/${slug}.png" alt="${teamVal}" title="${teamVal}" onerror="${_onerr}"><span class="team-cell-abbr" style="display:none">${teamVal}</span></span>`;
  }
  function teamLogoHtml(teamVal, year) {
    if (Array.isArray(teamVal)) {
      return `<span class="team-cell team-cell-multi">` + teamVal.map((t) => _logoCell(String(t), year)).join("") + `</span>`;
    }
    return _logoCell(String(teamVal), year);
  }

  // ── Eligibility (NFL) — identical thresholds to app.js ELIGIBILITY ─────────
  const ELIGIBILITY = {
    active: (seasons) =>
      seasons.some((s) => (s.pass_yds || 0) >= 400 || (s.rush_yds || 0) >= 400 || (s.rec_yds || 0) >= 400),
    alltime: (seasons) => {
      let pass = 0, rush = 0, rec = 0;
      for (const s of seasons) { pass += s.pass_yds || 0; rush += s.rush_yds || 0; rec += s.rec_yds || 0; }
      return pass >= 7500 || (rush + rec) >= 4000;
    },
  };

  function computeEligibility(data) {
    for (const p of data.players) {
      p._activeEligible = ELIGIBILITY.active(p.seasons);
      p._alltimeEligible = ELIGIBILITY.alltime(p.seasons);
    }
  }

  // ── Pools ──────────────────────────────────────────────────────────────────
  function passesFilters(p, cfg) {
    if (cfg.era && !p.seasons.some((s) => seasonStartYear(s) >= cfg.era)) return false;
    if (cfg.team && !p.seasons.some((s) => teamsOfSeason(s).includes(cfg.team))) return false;
    return true;
  }

  // Solution pool: who can be the mystery answer.
  function getPool(players, cfg) {
    const wantActive = cfg.pool === "active";
    return players.filter((p) => {
      const baseOk = wantActive ? (p.is_active && p._activeEligible) : p._alltimeEligible;
      return baseOk && passesFilters(p, cfg);
    });
  }

  // Recognition pool: which names the matcher will recognise in the feed. Broader
  // than the solution pool on purpose — so a viewer guessing a real player who
  // simply isn't answerable this round still shows up as a wrong guess instead of
  // silently vanishing. Anyone with a real NFL footprint qualifies.
  function recognitionPool(players) {
    return players.filter((p) => p._activeEligible || p._alltimeEligible);
  }

  // ── Reveal order — ported verbatim from h2h.js ─────────────────────────────
  function shuffleArr(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function shuffledIndices(n) { return shuffleArr([...Array(n).keys()]); }

  function diversifyRevealOrder(order, seasons, initialUsed) {
    const teamsOf = (i) => teamsOfSeason(seasons[i]);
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

  function teamFirstRevealOrder(order, seasons, family) {
    const teamsOf = (i) => teamsOfSeason(seasons[i]);
    const pos = order.findIndex((i) => teamsOf(i).some((t) => family.has(t)));
    if (pos === -1) return diversifyRevealOrder(order, seasons);
    const first = order[pos];
    const rest = order.filter((_, k) => k !== pos);
    return [first, ...diversifyRevealOrder(rest, seasons, new Set(family))];
  }

  // Which season rows turn over at 20s / 40s / 50s, and in what order.
  //  • The 50s reveal is ALWAYS the most recent season (their current team); the
  //    first two reveals avoid that team.
  //  • With a team filter on, the first reveal confirms the selected franchise.
  //  • Careers of one or two seasons fall back to the diversified ordering.
  function h2hRevealOrder(seasons, family) {
    const n = seasons.length;
    const teamsOf = (i) => teamsOfSeason(seasons[i]);

    if (n <= 2) {
      const base = shuffledIndices(n);
      return family ? teamFirstRevealOrder(base, seasons, family) : diversifyRevealOrder(base, seasons);
    }

    const lastIdx = n - 1;
    const recent = new Set(teamsOf(lastIdx));

    let pool = [];
    for (let i = 0; i < n; i++) {
      if (i === lastIdx) continue;
      if (teamsOf(i).some((t) => recent.has(t))) continue;
      pool.push(i);
    }
    if (pool.length < 2) {
      pool = [];
      for (let i = 0; i < n; i++) if (i !== lastIdx) pool.push(i);
    }
    shuffleArr(pool);

    const picks = [];
    const used = new Set();

    if (family) {
      const k = pool.findIndex((i) => teamsOf(i).some((t) => family.has(t)));
      if (k >= 0) {
        picks.push(pool[k]);
        teamsOf(pool[k]).forEach((t) => used.add(t));
        pool.splice(k, 1);
      }
    }
    while (picks.length < 2 && pool.length) {
      let k = pool.findIndex((i) => teamsOf(i).some((t) => !used.has(t)));
      if (k === -1) k = 0;
      picks.push(pool[k]);
      teamsOf(pool[k]).forEach((t) => used.add(t));
      pool.splice(k, 1);
    }

    picks.push(lastIdx); // the 50s reveal

    const rest = [];
    for (let i = 0; i < n; i++) if (picks.indexOf(i) === -1) rest.push(i);
    return picks.concat(rest);
  }

  function revealsDueAt(elapsed) {
    let n = 0;
    for (const at of REVEAL_AT) if (elapsed >= at) n++;
    return n;
  }

  window.StreamEngine = {
    ROUND_MS, REVEAL_AT, CELEBRATE_MS,
    normalize, fmtValue, seasonStartYear, teamsOfSeason,
    displayColumns, orderNflColumns, nflPrimaryPosition, teamLogoHtml,
    computeEligibility, getPool, recognitionPool,
    h2hRevealOrder, revealsDueAt,
  };
})();
