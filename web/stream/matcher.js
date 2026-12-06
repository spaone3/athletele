/* matcher.js — turns a raw comment into a matched player (or nothing).
 * Pipeline: normalize → alias table → exact → prominent-unambiguous surname → fuzzy.
 * Duplicate names (two "Antonio Brown"s, Marvin Harrison vs his son) resolve to the
 * more PROMINENT player by career yards. Attached to window.StreamMatcher. No deps.
 */
(function () {
  "use strict";
  const { normalize } = window.StreamEngine;

  const ACCEPT = 88;     // >= this: accept outright
  const AMBIG_LOW = 80;  // 80..88: accept only if clearly ahead of the runner-up
  const AMBIG_GAP = 10;  // ...by at least this many points
  const NEAR = 70;       // log-worthy near miss (mined later for aliases)
  const SURNAME_MIN_YDS = 3000; // a bare single token must map to a PROMINENT player

  function levenshtein(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = new Array(n + 1);
    let cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= n; j++) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      [prev, cur] = [cur, prev];
    }
    return prev[n];
  }
  function ratio(a, b) {
    if (!a && !b) return 1;
    const max = Math.max(a.length, b.length);
    return max ? 1 - levenshtein(a, b) / max : 1;
  }

  function careerYards(p) {
    let y = 0;
    for (const s of p.seasons) y += (s.pass_yds || 0) + (s.rush_yds || 0) + (s.rec_yds || 0);
    return y;
  }

  // Precompute a searchable index over a pool of player objects.
  function buildIndex(pool) {
    const entries = pool.map((p) => {
      const norm = normalize(p.full_name);
      const parts = norm.split(" ").filter(Boolean);
      return {
        player: p, norm, parts,
        last: parts.length > 1 ? parts[parts.length - 1] : norm,
        yds: careerYards(p),
      };
    });
    const lastCounts = {}, normGroups = {};
    for (const e of entries) {
      lastCounts[e.last] = (lastCounts[e.last] || 0) + 1;
      (normGroups[e.norm] = normGroups[e.norm] || []).push(e);
    }
    return { entries, lastCounts, normGroups };
  }

  function mostProminent(list) {
    let best = list[0];
    for (const e of list) if (e.yds > best.yds) best = e;
    return best;
  }

  function aliasHit(text, sport) {
    const table = (window.STREAM_ALIASES || {})[sport] || {};
    return table[text] || null;
  }

  // Returns { player, score, via } for a hit, or { player:null, score, via, near }.
  function match(rawText, index, sport) {
    const text = normalize(String(rawText || "").replace(/^@+/, ""));
    if (!text || text.length < 2) return null;
    const singleToken = !text.includes(" ");

    // 1. Alias table (resolve to the prominent player of that name).
    const alias = aliasHit(text, sport);
    if (alias) {
      const g = index.normGroups[normalize(alias)];
      if (g && g.length) return { player: mostProminent(g).player, score: 100, via: "alias" };
    }

    // 2. Exact normalized full name (prominent among duplicates).
    const exactG = index.normGroups[text];
    if (exactG && exactG.length) return { player: mostProminent(exactG).player, score: 100, via: "exact" };

    // 3. Bare surname: single token, unique in the pool, AND prominent enough that
    //    someone would guess by surname ("mahomes" yes; "patrick"→a journeyman no).
    if (singleToken && index.lastCounts[text] === 1) {
      const e = index.entries.find((x) => x.last === text);
      if (e && e.yds >= SURNAME_MIN_YDS) return { player: e.player, score: 95, via: "surname" };
    }

    // 4. Fuzzy — best of full-name ratio and (unambiguous) surname ratio.
    let best = null, bestScore = -1, second = -1;
    for (const e of index.entries) {
      let s = ratio(text, e.norm);
      if (index.lastCounts[e.last] === 1) {
        const ls = ratio(text, e.last) * 0.97; // slight discount vs a full-name hit
        if (ls > s) s = ls;
      }
      if (s > bestScore) { second = bestScore; bestScore = s; best = e; }
      else if (s === bestScore) { if (best && e.yds > best.yds) best = e; } // prefer prominent on ties
      else if (s > second) { second = s; }
    }
    const pct = Math.round(bestScore * 100);
    const secPct = Math.round(second * 100);
    // A single bare token that fuzzy-matches must land on a prominent player —
    // stops "johnson" sliding into an obscure "Johnston".
    const prominentOk = !singleToken || (best && best.yds >= SURNAME_MIN_YDS);
    if (best && pct >= ACCEPT && prominentOk) return { player: best.player, score: pct, via: "fuzzy" };
    if (best && pct >= AMBIG_LOW && pct - secPct >= AMBIG_GAP && prominentOk) {
      return { player: best.player, score: pct, via: "fuzzy-clear" };
    }
    return { player: null, score: pct, via: "nomatch", near: pct >= NEAR && best ? best.player.full_name : null };
  }

  window.StreamMatcher = { buildIndex, match, ratio, careerYards, THRESHOLDS: { ACCEPT, AMBIG_LOW, AMBIG_GAP, NEAR, SURNAME_MIN_YDS } };
})();
