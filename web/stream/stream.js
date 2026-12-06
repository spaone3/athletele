/* stream.js — the LIVE overlay's game engine + renderer.
 *
 * Owns ALL game state: picks answers, runs the 60s round with H2H-style team
 * reveals at 20/40/50s, evaluates guesses, advances rounds, and keeps a session
 * leaderboard. Comments arrive through ONE seam — window.StreamGame.onComment() —
 * which the fake feed (Phase 1) and, later, the Ably/bridge subscriber both call.
 *
 * The page decides correctness; a comment is only ever a *candidate* name.
 */
(function () {
  "use strict";
  const E = window.StreamEngine;
  const M = window.StreamMatcher;
  const SM = window.StreamModeration;

  // Live config — defaults; overridden by /stream/admin over Ably + Redis snapshot.
  const CFG = { sport: "nfl", pool: "active", era: null, team: null, roundDuration: 60 };

  // Position badge colours (QB pink · RB/FB teal · WR blue · TE orange).
  const POS_COLORS = { QB: "#ec2f6b", RB: "#15bd9d", FB: "#15bd9d", HB: "#15bd9d", WR: "#4f8ee6", TE: "#eaa64a" };
  const POS_DEFAULT = "#6b7280";

  const state = {
    players: null, columns: null,
    solutionPool: null, recogPool: null, recogIndex: null,
    round: null, roundNo: 0,
    roundMs: 60000, revealAt: [20000, 40000, 50000],
    leaderboard: new Map(), lastWinner: null, lbRotateIdx: 0,
    feed: [], nearMisses: [],
    killed: false, paused: false,
    live: null, liveKey: null, allTime: [],
    hooks: { onRoundStart: null, onRoundEnd: null },
  };

  // ── DOM ──────────────────────────────────────────────────────────────────
  const el = {};
  function cacheDom() {
    ["stage", "hdrSub", "timerTrack", "timerConsumed", "timerSecs", "prompt", "statsHead", "statsBody",
     "feed", "lbList", "banner", "holdCard", "guides", "statusPill"].forEach((id) => {
      el[id] = document.getElementById(id);
    });
  }

  // ── Boot ───────────────────────────────────────────────────────────────────
  async function init() {
    setStatus("loading…", "warn");
    state.liveKey = new URLSearchParams(location.search).get("key");
    let data;
    try {
      data = await fetch("/data/nfl.json", { cache: "no-cache" }).then((r) => {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      });
    } catch (err) {
      setStatus("data error", "bad");
      el.prompt.textContent = "Couldn't load NFL data";
      return;
    }
    E.computeEligibility(data);
    state.players = data.players;
    state.columns = data.columns.default;
    // Resume the current settings on a fresh load (Live Studio browser refresh).
    try {
      const cfg = await fetch("/api/live-config").then((r) => r.json()).then((d) => d.config);
      if (cfg) applyConfig(cfg, { silent: true });
    } catch {}
    rebuildPools();
    setStatus("fake feed", "warn");
    startLoop();
    connectLive();      // optional — the overlay runs fine without Ably
    refreshAllTime();
    setInterval(refreshAllTime, 30000);
    startRound();
  }

  // Apply settings from admin (over Ably) or the Redis snapshot (on load).
  function applyConfig(cfg, opts) {
    opts = opts || {};
    if (!cfg) return;
    CFG.pool = cfg.pool || CFG.pool;
    CFG.era = cfg.era || null;
    CFG.team = cfg.team || null;
    if (cfg.roundDuration) {
      CFG.roundDuration = cfg.roundDuration;
      const d = cfg.roundDuration * 1000;
      state.roundMs = d;
      state.revealAt = [Math.round(d / 3), Math.round((2 * d) / 3), Math.round((5 * d) / 6)];
      updateTimerLabels();
    }
    state.paused = !!cfg.paused;
    if (state.players) rebuildPools();
    renderHeader();
    updateCover();
  }

  // Reveal-time labels reflect the (possibly custom) round length.
  function updateTimerLabels() {
    const labels = document.querySelectorAll(".timer-labels .tl");
    labels.forEach((elm, i) => {
      const remaining = Math.round((state.roundMs - state.revealAt[i]) / 1000);
      elm.textContent = "🏈 " + remaining + "s";
    });
  }

  // ── Live channel (config/control/comments over Ably) ────────────────────────
  function connectLive() {
    if (!window.LiveChannel) return;
    window.LiveChannel.connect({
      key: state.liveKey || undefined,
      onStatus: (s) => { if (s === "connected") setStatus("live", "ok"); },
      onMessage: (name, msg) => {
        if (name === "config") applyConfig(msg);
        else if (name === "control") handleControl(msg && msg.action, msg);
        else if (name === "comment") onComment(msg);
      },
    }).then((c) => { state.live = c; }).catch(() => {});
  }

  function handleControl(action, data) {
    if (action === "skip") { if (state.round && state.round.state === "active") endRound("timeout"); }
    else if (action === "kill") setKilled(true);
    else if (action === "unkill") setKilled(false);
    else if (action === "block" && data && data.user) SM.blockUser(data.user);
    else if (action === "unblock" && data && data.user) SM.unblockUser(data.user);
  }

  function publishRound(payload) {
    if (state.live) state.live.publish("round", payload);
  }

  function persistWin(handle, display) {
    if (!state.liveKey) return; // only the operator's keyed overlay writes scores
    fetch("/api/live-leaderboard", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: state.liveKey, handle, display }),
    }).then(() => refreshAllTime()).catch(() => {});
  }

  function refreshAllTime() {
    fetch("/api/live-leaderboard?limit=3").then((r) => r.json()).then((d) => {
      state.allTime = d.top || [];
      renderLeaderboard();
    }).catch(() => {});
  }

  function rebuildPools() {
    state.solutionPool = E.getPool(state.players, CFG);
    state.recogPool = E.recognitionPool(state.players);
    state.recogIndex = M.buildIndex(state.recogPool);
  }

  // ── Round lifecycle ─────────────────────────────────────────────────────────
  function startRound() {
    updateCover();
    state.roundNo++;
    // Guard: a filter combo can empty the solution pool — fall back so we never crash.
    const pool = (state.solutionPool && state.solutionPool.length) ? state.solutionPool : state.recogPool;
    const answer = pool[Math.floor(Math.random() * pool.length)];
    const family = CFG.team ? new Set([CFG.team]) : null;
    state.round = {
      answer,
      revealOrder: E.h2hRevealOrder(answer.seasons, family),
      startedAt: Date.now(),
      state: "active",
      revealedCount: 0,
      lastRevealedIdx: -1,
      winner: null, winnerDisplay: null,
      perUser: new Map(),
      seen: new Map(),
    };
    state.feed = [];
    clearBanner();
    renderHeader();
    renderTable();
    renderFeed();
    publishRound({ round: state.roundNo, state: "active", sport: CFG.sport });
    if (state.hooks.onRoundStart) state.hooks.onRoundStart(answer, state.roundNo);
  }

  function endRound(outcome) {
    const r = state.round;
    if (!r || r.state === "over") return;
    r.state = "over";
    r.outcome = outcome;
    r.overUntil = Date.now() + E.CELEBRATE_MS;
    r.revealedCount = r.revealOrder.length; // reveal everything
    r.lastRevealedIdx = -1;
    renderTable();
    setTimer(0);
    showBanner(outcome, r);
    publishRound({ round: state.roundNo, state: "over", outcome, winner: r.winnerDisplay || null, answer: r.answer.full_name });
    if (state.hooks.onRoundEnd) state.hooks.onRoundEnd(outcome, r);
  }

  // ── The seam: fake feed + (later) the real bridge both call this ────────────
  function onComment(c) {
    if (state.killed) return;
    const r = state.round;
    if (!r || r.state !== "active") return;
    const username = String((c && c.username) || "").trim();
    const text = String((c && c.text) || "");
    if (!username || !text) return;

    // Moderation / anti-spam: drop identical repeats within 2s, cap 3 per round.
    const uKey = username.toLowerCase();
    const now = Date.now();
    const dKey = uKey + "|" + E.normalize(text);
    const lastSeen = r.seen.get(dKey);
    if (lastSeen && now - lastSeen < 2000) return;
    r.seen.set(dKey, now);
    const used = r.perUser.get(uKey) || 0;
    if (used >= 3) return;
    r.perUser.set(uKey, used + 1);

    const res = M.match(text, state.recogIndex, CFG.sport);
    if (!res || !res.player) {
      if (res && res.near) recordNearMiss(text, res); // mine these later to grow aliases
      return; // silent drop
    }
    const correct = res.player.id === r.answer.id;
    const display = SM.maskUser(username); // slur usernames → "[hidden]", guess still counts
    pushFeed(display, res.player, correct);
    if (correct) solve(username, display, res.player);
  }

  function recordNearMiss(text, res) {
    state.nearMisses.push({ text, nearest: res.near, score: res.score, at: Date.now() });
    if (state.nearMisses.length > 300) state.nearMisses.shift();
  }

  function solve(username, display, player) {
    state.round.winner = username;
    state.round.winnerDisplay = display;
    award(username, display);
    persistWin(username, display); // persist to the all-time board (keyed overlay only)
    endRound("solved");
  }

  function award(username, display) {
    const lb = state.leaderboard;
    const u = lb.get(username) || { points: 0, streak: 0, solves: 0, best: 0 };
    u.streak = state.lastWinner === username ? u.streak + 1 : 1;
    state.lastWinner = username;
    u.points += 1; // one point per correct guess
    u.solves += 1;
    u.best = Math.max(u.best, u.streak);
    u.lastPts = 1;
    u.display = display || u.display || username;
    lb.set(username, u);
    renderLeaderboard();
  }

  // ── Ticker: smooth timer via rAF, state transitions via interval ────────────
  function startLoop() {
    setInterval(logicTick, 200);
    setInterval(() => { if (state.leaderboard.size > 3 || state.allTime.length) { state.lbRotateIdx++; renderLeaderboard(); } }, 3000);
    requestAnimationFrame(rafTick);
  }
  function revealsDue(elapsed) {
    let n = 0;
    for (const at of state.revealAt) if (elapsed >= at) n++;
    return n;
  }
  function logicTick() {
    const r = state.round;
    if (!r) return;
    const now = Date.now();
    if (r.state === "active") {
      const elapsed = now - r.startedAt;
      const due = revealsDue(elapsed);
      if (due !== r.revealedCount) {
        r.lastRevealedIdx = r.revealOrder[due - 1];
        r.revealedCount = due;
        renderTable();
        flashTimer();
      }
      if (elapsed >= state.roundMs) endRound("timeout");
    } else if (r.state === "over") {
      if (now >= r.overUntil) { if (state.paused) updateCover(); else startRound(); }
    }
  }
  function rafTick() {
    const r = state.round;
    if (r && r.state === "active") {
      setTimer(Math.max(0, state.roundMs - (Date.now() - r.startedAt)));
    }
    requestAnimationFrame(rafTick);
  }

  // ── Rendering ────────────────────────────────────────────────────────────
  function renderHeader() {
    const poolLabel = CFG.pool === "active" ? "Active" : "All-Time";
    el.hdrSub.textContent = `NFL · ${poolLabel} · Round ${state.roundNo}`;
    el.prompt.textContent = "Guess the player";
  }

  function renderTable() {
    const r = state.round;
    if (!r) return;
    const answer = r.answer;
    const cols = E.displayColumns(state.columns, answer);
    const revealed = new Set(r.revealOrder.slice(0, r.revealedCount));
    const over = r.state === "over";

    el.statsHead.innerHTML = "<tr>" + cols.map((c) => `<th>${c.label}</th>`).join("") + "</tr>";

    const rowsHtml = answer.seasons.map((s, i) => {
      const tds = cols.map((c) => {
        if (c.key === "team") {
          const shown = over || revealed.has(i);
          if (!shown) return `<td class="team-hidden">···</td>`;
          const fresh = i === r.lastRevealedIdx ? " just-revealed" : "";
          return `<td class="team-revealed${fresh}">${E.teamLogoHtml(s.team, E.seasonStartYear(s))}</td>`;
        }
        if (c.key === "position") {
          const pos = String(s.position || "").toUpperCase();
          const color = POS_COLORS[pos] || POS_DEFAULT;
          return `<td><span class="pos-badge" style="background:${color}">${escapeHtml(E.fmtValue(s.position) || "—")}</span></td>`;
        }
        const isYear = c.key === "season";
        return `<td class="${isYear ? "col-season" : ""}">${E.fmtValue(s[c.key])}</td>`;
      }).join("");
      return `<tr>${tds}</tr>`;
    }).join("");
    el.statsBody.innerHTML = rowsHtml;
    applyTableSizing(cols.length);
  }

  // Fit the table into a fixed vertical budget. Column count sets the starting
  // type size (for width legibility); then type + logo + row padding shrink
  // together until even a 23-season career fits. The LOGO drives row height (not
  // the font), so all three must scale. Measures real height each step, so it's
  // self-correcting regardless of exact metrics. Short careers never enter the
  // loop, so a 6-season rookie stays big.
  const TABLE_BUDGET = 860; // px in stage coords
  function applyTableSizing(nCols) {
    const t = el.statsHead.parentElement;
    let fs = nCols <= 8 ? 34 : nCols <= 10 ? 30 : nCols <= 12 ? 27 : 24;
    let logo = 44, pad = 12;
    const apply = () => {
      t.style.setProperty("--stat-fs", fs + "px");
      t.style.setProperty("--stat-hs", Math.max(14, fs - 5) + "px");
      t.style.setProperty("--logo-size", logo + "px");
      t.style.setProperty("--row-pad", pad + "px");
    };
    apply();
    let guard = 60;
    while (t.offsetHeight > TABLE_BUDGET && guard-- > 0) {
      if (pad > 3) pad -= 1;
      if (logo > 20) logo -= 2;
      if (fs > 16) fs -= 1;
      apply();
    }
  }

  function pushFeed(username, player, correct) {
    state.feed.unshift({ username, player: player.full_name, correct, ts: Date.now() });
    if (state.feed.length > 30) state.feed.pop();
    renderFeed();
  }
  function renderFeed() {
    if (state.killed) { el.feed.innerHTML = ""; return; }
    el.feed.innerHTML = state.feed.map((f) => `
      <div class="feed-row ${f.correct ? "hit" : "miss"}">
        <span class="feed-user">@${escapeHtml(f.username)}</span>
        <span class="feed-arrow">→</span>
        <span class="feed-player">${escapeHtml(f.player)}</span>
        <span class="feed-mark">${f.correct ? "✓" : "✗"}</span>
      </div>`).join("");
  }

  // Top 3 fixed + a 4th slot that rotates through everyone else every few seconds,
  // so the board stays compact but everyone gets seen.
  function renderLeaderboard() {
    const sorted = [...state.leaderboard.entries()]
      .map(([user, u]) => ({ display: u.display || user, points: u.points, streak: u.streak, best: u.best }))
      .sort((a, b) => b.points - a.points || b.best - a.best);
    const row = (label, display, points, extra, opts) => `
      <li class="lb-row${opts && opts.rotating ? " rotating" : ""}${opts && opts.alltime ? " alltime" : ""}">
        <span class="lb-rank">${label}</span>
        <span class="lb-user">@${escapeHtml(display)}</span>
        <span class="lb-streak">${extra || ""}</span>
        <span class="lb-pts">${points}</span>
      </li>`;
    let html = sorted.slice(0, 3).map((r, i) => row(i + 1, r.display, r.points, r.streak > 1 ? "🔥" + r.streak : "")).join("");
    // Rotating 4th slot cycles through session ranks 4+ then the all-time leaders.
    const rest = sorted.slice(3).map((r, i) => ({ label: 4 + i, display: r.display, points: r.points, extra: r.streak > 1 ? "🔥" + r.streak : "", alltime: false }));
    const at = state.allTime.map((r) => ({ label: "★", display: r.display, points: r.points, extra: "all-time", alltime: true }));
    const cycle = rest.concat(at);
    if (cycle.length) {
      const e = cycle[state.lbRotateIdx % cycle.length];
      html += row(e.label, e.display, e.points, e.extra, { rotating: true, alltime: e.alltime });
    }
    el.lbList.innerHTML = html || `<li class="lb-empty">First to guess gets on the board</li>`;
  }

  function showBanner(outcome, r) {
    const name = r.answer.full_name;
    if (outcome === "solved") {
      el.banner.className = "banner show solved";
      el.banner.innerHTML = `
        <div class="banner-tag">Correct!</div>
        <div class="banner-name">${escapeHtml(name)}</div>
        <div class="banner-by">@${escapeHtml(r.winnerDisplay || r.winner)} got it · +${state.leaderboard.get(r.winner)?.lastPts || 1}</div>`;
    } else {
      el.banner.className = "banner show timeout";
      el.banner.innerHTML = `
        <div class="banner-tag">Time!</div>
        <div class="banner-name">${escapeHtml(name)}</div>
        <div class="banner-by">Nobody got it</div>`;
    }
  }
  function clearBanner() { el.banner.className = "banner"; el.banner.innerHTML = ""; }

  function setTimer(ms) {
    const elapsedFrac = 1 - Math.max(0, Math.min(1, ms / state.roundMs));
    el.timerConsumed.style.width = (elapsedFrac * 100) + "%";
    el.timerSecs.textContent = Math.ceil(ms / 1000) + "s";
    const secs = ms / 1000;
    el.timerSecs.style.color = secs > 40 ? "#3fce77" : secs > 20 ? "#e6c04a" : secs > 10 ? "#f0964a" : "#ff5a5a";
  }
  let _flashT = null;
  function flashTimer() {
    el.timerTrack.classList.add("reveal-flash");
    clearTimeout(_flashT);
    _flashT = setTimeout(() => el.timerTrack.classList.remove("reveal-flash"), 600);
  }

  function setStatus(text, kind) {
    if (!el.statusPill) return;
    el.statusPill.textContent = text;
    el.statusPill.className = "status-pill " + (kind || "");
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // ── Stage fit + dev hotkeys ─────────────────────────────────────────────────
  function fitStage() {
    const scale = Math.min(window.innerWidth / 1080, window.innerHeight / 1920);
    el.stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
  }

  function setKilled(v) {
    state.killed = v;
    updateCover();
    if (!v) renderFeed();
    setStatus(v ? "KILLED" : (state.live ? "live" : "fake feed"), v ? "bad" : (state.live ? "ok" : "warn"));
  }

  // The "be right back" (kill) / "stream paused" cover.
  function updateCover() {
    const holding = state.paused && state.round && state.round.state === "over" && Date.now() >= (state.round.overUntil || 0);
    const show = state.killed || holding;
    el.holdCard.classList.toggle("show", show);
    const msg = el.holdCard.querySelector(".hc-msg");
    if (msg && show) msg.textContent = state.killed ? "Be right back…" : "Stream paused";
    if (state.killed) el.feed.innerHTML = "";
  }

  function onKey(e) {
    if (e.key === "k") setKilled(!state.killed);
    else if (e.key === "g") el.guides.classList.toggle("show");
    else if (e.key === "s") { if (state.round && state.round.state === "active") endRound("timeout"); }
  }

  // ── Public API (the seam) ───────────────────────────────────────────────────
  window.StreamGame = {
    onComment,
    setHook: (name, fn) => { state.hooks[name] = fn; },
    blockUser: (u) => SM.blockUser(u),
    unblockUser: (u) => SM.unblockUser(u),
    getNearMisses: () => state.nearMisses.slice(),
    _state: state, // debug only
  };

  window.addEventListener("DOMContentLoaded", () => {
    cacheDom();
    fitStage();
    window.addEventListener("resize", fitStage);
    window.addEventListener("keydown", onKey);
    renderLeaderboard();
    init();
  });
})();
