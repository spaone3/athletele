/* admin.js — the /stream/admin control room. Gated by the admin key: it mints a
 * PUBLISH token, so only a valid key can drive the stream. Publishes config +
 * control over the LIVE Ably channel and persists config to Redis.
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const CHANNEL_KEY_LS = "athletele_live_key";

  const state = { key: null, live: null, killed: false, config: defaultConfig() };
  function defaultConfig() {
    return { sport: "nfl", pool: "active", era: null, team: null, roundDuration: 60, paused: false };
  }

  // ── Key gate ───────────────────────────────────────────────────────────────
  async function validateKey(key) {
    if (!key) return false;
    const cid = "admin_" + Math.random().toString(36).slice(2, 10);
    try {
      const r = await fetch(`/api/ably-token?live=1&clientId=${cid}&key=${encodeURIComponent(key)}`);
      if (!r.ok) return false;
      const t = await r.json();
      const perms = (JSON.parse(t.capability) || {})["athletele:live:stream"] || [];
      return perms.includes("publish");
    } catch { return false; }
  }

  async function tryUnlock(key) {
    $("keyErr").textContent = "";
    const ok = await validateKey(key);
    if (!ok) { $("keyErr").textContent = "Invalid key (or server unreachable)."; return; }
    await init(key);
  }

  $("keyBtn").addEventListener("click", () => tryUnlock($("keyInput").value.trim()));
  $("keyInput").addEventListener("keydown", (e) => { if (e.key === "Enter") tryUnlock($("keyInput").value.trim()); });

  // ── Init after unlock ────────────────────────────────────────────────────
  async function init(key) {
    state.key = key;
    try { localStorage.setItem(CHANNEL_KEY_LS, key); } catch {}
    $("gate").hidden = true;
    $("panel").hidden = false;
    $("overlayLink").href = "/stream?key=" + encodeURIComponent(key);

    try {
      state.live = await window.LiveChannel.connect({ key, onMessage, onStatus });
    } catch (e) { setConn("off", "Ably error"); }

    const stored = await fetch("/api/live-config").then((r) => r.json()).then((d) => d.config).catch(() => null);
    applyConfigToControls(stored || state.config);
    fetchAllTime();
    setInterval(fetchAllTime, 30000);
  }

  // ── Controls → config ──────────────────────────────────────────────────────
  function applyConfigToControls(cfg) {
    state.config = Object.assign(defaultConfig(), cfg);
    document.querySelectorAll("#poolSeg button").forEach((b) =>
      b.classList.toggle("on", b.dataset.pool === state.config.pool));
    $("eraSel").value = state.config.era ? String(state.config.era) : "";
    $("teamInput").value = state.config.team || "";
    $("durRange").value = state.config.roundDuration;
    $("durOut").textContent = state.config.roundDuration + "s";
    updateStartStop();
  }

  function readControls() {
    const pool = document.querySelector("#poolSeg button.on")?.dataset.pool || "active";
    const era = $("eraSel").value ? parseInt($("eraSel").value, 10) : null;
    const team = $("teamInput").value.trim().toUpperCase() || null;
    const roundDuration = parseInt($("durRange").value, 10);
    return Object.assign({}, state.config, { pool, era, team, roundDuration });
  }

  let saveTimer = null;
  function pushConfig(immediate) {
    state.config = readControls();
    if (state.live) state.live.publish("config", state.config);
    clearTimeout(saveTimer);
    const doSave = () => fetch("/api/live-config", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: state.key, config: state.config }),
    }).catch(() => {});
    if (immediate) doSave(); else saveTimer = setTimeout(doSave, 400);
  }

  document.querySelectorAll("#poolSeg button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("#poolSeg button").forEach((x) => x.classList.toggle("on", x === b));
    pushConfig(true);
  }));
  $("eraSel").addEventListener("change", () => pushConfig(true));
  $("teamInput").addEventListener("change", () => pushConfig(true));
  $("durRange").addEventListener("input", () => { $("durOut").textContent = $("durRange").value + "s"; pushConfig(false); });

  // ── Live controls ──────────────────────────────────────────────────────────
  function updateStartStop() {
    const btn = $("startStopBtn");
    btn.textContent = state.config.paused ? "▶ Start stream" : "⏸ Stop stream";
    btn.classList.toggle("on", state.config.paused);
  }
  $("startStopBtn").addEventListener("click", () => {
    state.config.paused = !state.config.paused;
    updateStartStop();
    pushConfig(true);
  });
  $("skipBtn").addEventListener("click", () => state.live && state.live.publish("control", { action: "skip" }));
  $("killBtn").addEventListener("click", () => {
    state.killed = !state.killed;
    $("killBtn").classList.toggle("active", state.killed);
    $("killBtn").textContent = state.killed ? "▶ Resume feed" : "🛑 Kill switch (blank feed)";
    if (state.live) state.live.publish("control", { action: state.killed ? "kill" : "unkill" });
  });
  $("blockBtn").addEventListener("click", () => {
    const user = $("blockInput").value.trim().replace(/^@+/, "");
    if (!user) return;
    if (state.live) state.live.publish("control", { action: "block", user });
    $("blockInput").value = "";
    $("blockBtn").textContent = "Blocked ✓";
    setTimeout(() => ($("blockBtn").textContent = "Block"), 1200);
  });
  $("resetLbBtn").addEventListener("click", () => {
    if (!confirm("Wipe the all-time leaderboard? This cannot be undone.")) return;
    fetch("/api/live-leaderboard", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: state.key, reset: true }),
    }).then(() => fetchAllTime()).catch(() => {});
  });

  // ── Incoming (telemetry + status) ────────────────────────────────────────
  function onMessage(name, data) {
    if (name === "round" && data) {
      $("stRound").textContent = data.round != null ? data.round : "—";
      $("stState").textContent = data.state || "—";
      if (data.winner) $("stWinner").textContent = "@" + data.winner + " → " + (data.answer || "");
      else if (data.outcome === "timeout") $("stWinner").textContent = "(nobody) → " + (data.answer || "");
    }
  }
  function onStatus(s) {
    if (s === "connected") setConn("on", "connected");
    else if (s === "connecting" || s === "initialized") setConn("", "connecting…");
    else setConn("off", s);
  }
  function setConn(cls, text) {
    $("connDot").className = "dot " + cls;
    $("connText").textContent = text;
  }

  function fetchAllTime() {
    fetch("/api/live-leaderboard?limit=1").then((r) => r.json()).then((d) => {
      const top = (d.top || [])[0];
      $("stAllTime").textContent = top ? "@" + top.display + " (" + top.points + ")" : "—";
    }).catch(() => {});
  }

  // Auto-unlock if we already have a valid key saved.
  (async function boot() {
    let saved = null;
    try { saved = localStorage.getItem(CHANNEL_KEY_LS); } catch {}
    if (saved && await validateKey(saved)) init(saved);
  })();
})();
