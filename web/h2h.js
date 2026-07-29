// ── Head-to-head "Play a Friend" ───────────────────────────────────────────
// Lobby + realtime layer. Loaded after app.js and reuses its pure logic —
// ensureDataset, getPool, getGuessPool, TEAM_LOGOS, getTeamSlugMap — via the
// shared classic-script scope. It never touches app.js's game state: every pool
// lookup passes an explicit cfg object (see currentCfg in app.js), so a lobby's
// parameters and the daily game's selection coexist without interfering.
//
// Transport is Ably pub/sub. Tokens come from /api/ably-token, scoped to one
// lobby channel; the root key never reaches the browser. Lobby membership,
// readiness and the host's chosen settings all ride on Ably presence, so the
// waiting room needs no server state of its own.
(function () {
  "use strict";

  const NAME_KEY = "athletele_h2h_name";
  const ID_KEY = "athletele_h2h_id";
  const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // mirrors lib/h2h.js
  const CODE_LENGTH = 5;
  const CODE_RE = new RegExp("^[" + CODE_ALPHABET + "]{" + CODE_LENGTH + "}$");

  // ── Match timing ─────────────────────────────────────────────────────────
  const ROUND_MS = 60000;              // a player is on screen for one minute
  const REVEAL_AT = [20000, 40000, 50000]; // three team reveals, then no more
  const RAPID_AT = 50000;              // final 10s: cooldowns off, rapid fire
  const INTERSTITIAL_MS = 10000;       // countdown between rounds
  const FINAL_MS = 7000;               // shorter wait before the final scoreboard
  const LEADIN_MS = 3400;              // chime + 3-2-1 before the first round
  const REMATCH_LOCK_MS = 5000;        // rematch stays greyed out this long
  const QUEUE_SIZE = 40;               // answers drawn up front, so any client
                                       // can take over as engine mid-match

  // ── State ────────────────────────────────────────────────────────────────
  const state = {
    screen: "home",
    code: null,
    isHost: false,
    me: null,          // { id, name }
    members: [],       // presence members, normalized
    ready: false,      // has our dataset finished loading?
    settings: defaultSettings(),
    realtime: null,
    channel: null,
    editing: false,    // host revisiting settings from inside the lobby
    match: null,       // populated once a match starts (see freshMatch)
  };

  // Every interval a match owns. These MUST be cleared before state.match is
  // replaced or dropped — otherwise the old object's timers keep running with
  // nothing referencing them, and an orphaned between-rounds countdown fires its
  // 3-2-1 and whoosh minutes later, in the lobby, out of nowhere.
  function clearMatchTimers(m) {
    if (!m) return;
    clearInterval(m.ticker);
    clearInterval(m.interTimer);
    clearInterval(m.soundTimer);
    m.ticker = m.interTimer = m.soundTimer = null;
    for (const k in m.opponentTyping) clearTimeout(m.opponentTyping[k]);
    m.opponentTyping = {};
  }

  function freshMatch() {
    return {
      queue: [],           // player ids drawn up front and shared with everyone
      round: 0,
      answer: null,        // the player object for this round
      revealOrder: [],
      revealed: new Set(),
      late: new Set(),
      startedAt: 0,        // local receipt time of round-start
      live: false,
      scores: {},          // clientId -> points
      solvedBy: null,
      cooldownUntil: 0,    // my own lockout, epoch ms
      myWrong: [],
      skipVotes: new Set(),
      opponentTyping: {},  // clientId -> timeout handle
      cooldowns: {},       // clientId -> epoch ms, for the rings
      ticker: null,
      interTimer: null,    // between-rounds countdown
      soundTimer: null,    // 3-2-1 tick scheduler
      lastEndTick: null,   // which end-of-round second we've already ticked
      seenRounds: new Set(),  // rounds already started, to drop duplicates
      endedRounds: new Set(), // rounds already ended, likewise
    };
  }

  function defaultSettings() {
    return {
      sport: "nba",
      // Head-to-head is always an Infinite-style random pick, never the daily.
      mode: "infinite",
      pool: "active",
      era: 0,
      team: "",
      minPpg: 10,
      target: 5,     // first to this many correct wins
      cooldown: 5,   // seconds locked out after a wrong guess
      visibility: "public", // listed in the public directory, or code-only
      limit: 2,      // max players in the lobby (2-8)
    };
  }

  // The pool functions in app.js expect { sport, mode, pool, era, team, minPpg }.
  // Strip the match-only keys so nothing downstream sees fields it doesn't know.
  function poolCfg(s) {
    return { sport: s.sport, mode: s.mode, pool: s.pool, era: s.era, team: s.team, minPpg: s.minPpg };
  }

  // ── Elements ─────────────────────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);
  const soloView = $("solo-view");
  const h2hView = $("h2h-view");
  const screens = {};
  h2hView.querySelectorAll(".h2h-screen").forEach((el) => { screens[el.dataset.screen] = el; });
  // Single set of settings controls, relocated between the setup screen and the
  // lobby depending on where the host needs them.
  const settingsPanel = $("h2h-settings-panel");
  const setupScreen = screens.setup;

  // ── Identity ─────────────────────────────────────────────────────────────
  // A stable per-browser id keeps our presence identity across reconnects.
  function myId() {
    let id = null;
    try { id = localStorage.getItem(ID_KEY); } catch (e) {}
    if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
      id = "p" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4);
      try { localStorage.setItem(ID_KEY, id); } catch (e) {}
    }
    return id;
  }

  function savedName() {
    try { return localStorage.getItem(NAME_KEY) || ""; } catch (e) { return ""; }
  }

  function saveName(n) {
    try { localStorage.setItem(NAME_KEY, n); } catch (e) {}
  }

  // ── Reload survival ────────────────────────────────────────────────────────
  // A refresh shouldn't cost you your seat. sessionStorage survives a reload but
  // is dropped when the tab actually closes, which is exactly the lifetime of
  // "I'm still in this lobby." We stash enough to re-enter with the SAME identity
  // — crucially the host flag and the original joinedAt — so a host comes back as
  // the host (and the engine, which is elected by earliest joinedAt) instead of
  // rejoining as an ordinary player and leaving the lobby hostless.
  const SESSION_KEY = "athletele_h2h_session";
  function saveSession() {
    if (!state.code || !state.me) { clearSession(); return; }
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({
        code: state.code,
        isHost: state.isHost,
        joinedAt: state.joinedAt,
        name: state.me.name,
        settings: state.isHost ? state.settings : null,
      }));
    } catch (e) {}
  }
  function loadSession() {
    try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null"); } catch (e) { return null; }
  }
  function clearSession() {
    try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
  }

  function randomCode() {
    let out = "";
    for (let i = 0; i < CODE_LENGTH; i++) {
      out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    return out;
  }

  // ── Screen routing ───────────────────────────────────────────────────────
  function showScreen(name) {
    state.screen = name;
    for (const key in screens) screens[key].hidden = key !== name;
    // The public directory is only kept live while it's on screen.
    if (name === "browse") startBrowsePolling();
    else stopBrowsePolling();
  }

  function openH2H(initialScreen) {
    soloView.hidden = true;
    h2hView.hidden = false;
    const saved = savedName();
    $("h2h-name").value = saved || "player";
    // Opening from the header button is always a fresh start, never an invite.
    if (!location.hash.match(/^#play\/[A-Za-z0-9]{1,5}$/)) setInviteMode(null);
    showScreen(initialScreen || "home");
    syncHeaderButton();
    // Keep the browser's back button meaningful.
    if (!location.hash.startsWith("#play")) {
      history.pushState({ h2h: true }, "", "#play");
    }
  }

  function closeH2H() {
    stopDirectoryHeartbeat();
    stopBrowsePolling();
    unregisterLobby();
    clearMatchTimers(state.match);
    state.match = null;
    leaveChannel();
    clearSession();
    h2hView.hidden = true;
    soloView.hidden = false;
    syncHeaderButton();
    state.code = null;
    state.isHost = false;
    state.members = [];
    if (location.hash) history.pushState({}, "", location.pathname + location.search);
  }

  function showError(id, msg) {
    const el = $(id);
    el.textContent = msg;
    el.hidden = !msg;
  }

  // Arriving from an invite link is a different job than opening Play a Friend
  // cold: the code is already settled, so showing "Create a lobby" as the
  // primary action just invites people to accidentally start a second lobby.
  // In invite mode there is exactly one button, plus an escape hatch.
  let pendingInviteCode = null;
  function setInviteMode(code) {
    pendingInviteCode = code || null;
    const on = !!code;
    $("h2h-invite").hidden = !on;
    $("h2h-invite-actions").hidden = !on;
    $("h2h-create-instead").hidden = !on;
    $("h2h-default-actions").hidden = on;
    $("h2h-home-title").textContent = on ? "Join the match" : "Play a Friend";
    $("h2h-home-sub").textContent = on
      ? "Enter a name so your friends know who's who, then jump in."
      : "Race your friends to name the mystery athlete. First to the target score wins.";
    if (on) {
      $("h2h-invite-code").textContent = code;
      $("h2h-code").value = code;
    }
  }

  $("h2h-invite-join").addEventListener("click", () => {
    if (!readName()) return;
    if (pendingInviteCode) enterLobby(pendingInviteCode, false);
  });

  $("h2h-create-instead").addEventListener("click", () => {
    setInviteMode(null);
    history.replaceState({ h2h: true }, "", "#play");
  });

  // ── Confetti ─────────────────────────────────────────────────────────────
  // Pure DOM, no library: a burst of small squares that fall and fade. Cheap
  // enough to run on a phone and disposable — the whole layer removes itself.
  function confetti() {
    const layer = document.createElement("div");
    layer.className = "h2h-confetti";
    const colors = ["#8a1c1c", "#c46a1f", "#3d8a58", "#3a76b8", "#d4af37"];
    for (let i = 0; i < 70; i++) {
      const bit = document.createElement("i");
      bit.style.left = Math.random() * 100 + "%";
      bit.style.background = colors[i % colors.length];
      bit.style.animationDelay = (Math.random() * 0.5).toFixed(2) + "s";
      bit.style.animationDuration = (2.2 + Math.random() * 1.4).toFixed(2) + "s";
      bit.style.transform = "rotate(" + Math.floor(Math.random() * 360) + "deg)";
      layer.appendChild(bit);
    }
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 4200);
  }

  // ── Setup screen ─────────────────────────────────────────────────────────
  // A settings control changed. In the lobby that has to reach everyone
  // immediately — settings travel on the host's presence payload, so a presence
  // update is the broadcast. Debounced because sliders fire continuously.
  let settingsPush = null;
  function settingsChanged() {
    refreshPoolSize();
    if (!state.code || !state.isHost) return;
    saveSession(); // keep the reload snapshot's settings current
    clearTimeout(settingsPush);
    settingsPush = setTimeout(() => {
      // Changing sport invalidates readiness — ours and everyone else's.
      state.ready = datasetReady(state.settings.sport, state.settings.pool === "alltime");
      updatePresence().then(() => { refreshRoster(); beginReadiness(); });
    }, 250);
  }

  function chipGroup(containerId, onPick) {
    const box = $(containerId);
    box.addEventListener("click", (e) => {
      const btn = e.target.closest(".h2h-chip");
      if (!btn) return;
      box.querySelectorAll(".h2h-chip").forEach((b) => b.classList.toggle("active", b === btn));
      onPick(btn.dataset.value);
    });
  }

  chipGroup("h2h-sport", (v) => {
    state.settings.sport = v;
    state.settings.team = "";
    populateTeams();
    syncSetupVisibility();
    settingsChanged();
  });

  chipGroup("h2h-pool", (v) => {
    state.settings.pool = v;
    syncSetupVisibility();
    settingsChanged();
  });

  $("h2h-era").addEventListener("change", (e) => {
    state.settings.era = parseInt(e.target.value, 10) || 0;
    settingsChanged();
  });

  $("h2h-team").addEventListener("change", (e) => {
    state.settings.team = e.target.value;
    settingsChanged();
  });

  $("h2h-minppg").addEventListener("change", (e) => {
    state.settings.minPpg = parseInt(e.target.value, 10);
    settingsChanged();
  });

  $("h2h-target").addEventListener("input", (e) => {
    state.settings.target = parseInt(e.target.value, 10);
    $("h2h-target-out").textContent = state.settings.target;
    settingsChanged();
  });

  chipGroup("h2h-visibility", (v) => {
    state.settings.visibility = v;
    // Flipping to private should disappear from the directory straight away.
    if (v === "private") unregisterLobby();
    settingsChanged();
  });

  $("h2h-limit").addEventListener("input", (e) => {
    state.settings.limit = parseInt(e.target.value, 10);
    $("h2h-limit-out").textContent = state.settings.limit;
    settingsChanged();
  });

  $("h2h-cooldown").addEventListener("input", (e) => {
    state.settings.cooldown = parseInt(e.target.value, 10);
    $("h2h-cooldown-out").textContent = state.settings.cooldown + "s";
    settingsChanged();
  });

  // Era, Team and Min PPG only apply to All-Time — same rule as the solo view.
  function syncSetupVisibility() {
    const alltime = state.settings.pool === "alltime";
    $("h2h-era-group").hidden = !alltime;
    $("h2h-team-group").hidden = !alltime;
    // Min PPG is NBA All-Time only, matching the solo dropdown. Sliders for the
    // other three sports' all-time bars are a later addition.
    $("h2h-minppg-group").hidden = !(alltime && state.settings.sport === "nba");
  }

  // TEAM_LOGOS[sport] is conference → division → [abbr, slug, name] tuples.
  function teamsFor(sport) {
    const teams = [];
    for (const divisions of (TEAM_LOGOS[sport] || [])) {
      for (const div of divisions) {
        for (const [abbr, , name] of div) teams.push({ abbr, name });
      }
    }
    return teams.sort((a, b) => a.name.localeCompare(b.name));
  }

  // Team dropdown mirrors the solo one: current franchises for the chosen sport.
  function populateTeams() {
    const sel = $("h2h-team");
    sel.innerHTML = '<option value="">All teams</option>';
    for (const t of teamsFor(state.settings.sport)) {
      const o = document.createElement("option");
      o.value = t.abbr;
      o.textContent = t.name;
      sel.appendChild(o);
    }
    sel.value = state.settings.team || "";
  }

  // Push state.settings back onto the host's controls. Used when a host resumes
  // after a reload — state is restored from sessionStorage, and the chips,
  // sliders and selects need to match it so editing from the lobby starts from
  // the real values rather than the defaults in the markup.
  function applySettingsToControls() {
    const s = state.settings;
    const chips = (id, val) =>
      document.querySelectorAll("#" + id + " .h2h-chip").forEach((b) =>
        b.classList.toggle("active", b.dataset.value === val));
    chips("h2h-sport", s.sport);
    chips("h2h-pool", s.pool);
    chips("h2h-visibility", s.visibility);
    const val = (id, v) => { const el = $(id); if (el) el.value = String(v); };
    val("h2h-era", s.era);
    populateTeams(); // rebuilds options for the sport, then selects s.team
    val("h2h-minppg", s.minPpg);
    val("h2h-limit", s.limit);
    val("h2h-target", s.target);
    val("h2h-cooldown", s.cooldown);
    const out = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    out("h2h-limit-out", s.limit);
    out("h2h-target-out", s.target);
    out("h2h-cooldown-out", s.cooldown + "s");
    syncSetupVisibility();
  }

  // Show how many players can actually be the answer, so a host doesn't open a
  // lobby whose filters leave three eligible players.
  let poolSizeToken = 0;
  function refreshPoolSize() {
    const el = $("h2h-poolsize");
    const sport = state.settings.sport;
    const needFull = state.settings.pool === "alltime";
    const token = ++poolSizeToken;
    if (!datasetReady(sport, needFull)) {
      el.textContent = "Loading " + sport.toUpperCase() + " players…";
      ensureDataset(sport, needFull)
        .then(() => { if (token === poolSizeToken) refreshPoolSize(); })
        .catch(() => { if (token === poolSizeToken) el.textContent = "Couldn't load " + sport.toUpperCase() + " data."; });
      return;
    }
    const n = getPool(sport, poolCfg(state.settings)).length;
    el.textContent = n === 0
      ? "No players match these filters — loosen them to start."
      : n.toLocaleString() + (n === 1 ? " player" : " players") + " can be the answer";
    $("h2h-open-lobby").disabled = n === 0;
  }

  // The lobby's parameters as discrete labelled tiles rather than one run-on
  // sentence. Only blocks that actually apply are shown — the Era/Team/Min PPG
  // filters are All-Time concepts, so an Active-pool lobby omits them entirely.
  function settingsBlocks(s) {
    const blocks = [
      { label: "Sport", value: s.sport.toUpperCase(), sport: s.sport },
      { label: "Pool", value: s.pool === "active" ? "Active" : "All-Time" },
    ];
    if (s.pool === "alltime") {
      if (s.era) blocks.push({ label: "Era", value: s.era + "s+" });
      if (s.team) blocks.push({ label: "Team", value: teamName(s.sport, s.team) });
      if (s.sport === "nba") blocks.push({ label: "Min PPG", value: String(s.minPpg) });
    }
    blocks.push({ label: "First to", value: String(s.target) });
    blocks.push({ label: "Cooldown", value: s.cooldown === 0 ? "None" : s.cooldown + "s" });
    blocks.push({ label: "Max players", value: String(s.limit) });
    blocks.push({ label: "Lobby", value: s.visibility === "public" ? "Public" : "Private" });
    return blocks;
  }

  function renderSettingsBlocks(s) {
    const wrap = $("h2h-settings-summary");
    wrap.innerHTML = "";
    for (const b of settingsBlocks(s)) {
      const el = document.createElement("div");
      el.className = "h2h-spec" + (b.sport ? " sport-" + b.sport : "");
      const l = document.createElement("span");
      l.className = "h2h-spec-label";
      l.textContent = b.label;
      const v = document.createElement("strong");
      v.className = "h2h-spec-value";
      v.textContent = b.value;
      el.appendChild(l);
      el.appendChild(v);
      wrap.appendChild(el);
    }
  }

  function teamName(sport, abbr) {
    const hit = teamsFor(sport).find((t) => t.abbr === abbr);
    return hit ? hit.name : abbr;
  }

  // ── Ably connection ──────────────────────────────────────────────────────
  // The SDK is loaded with `async`, so it may not exist yet when an eager player
  // clicks Create two hundred milliseconds after page load.
  function waitForAbly(timeoutMs) {
    if (window.Ably) return Promise.resolve(window.Ably);
    return new Promise((resolve, reject) => {
      const started = Date.now();
      const tick = setInterval(() => {
        if (window.Ably) { clearInterval(tick); resolve(window.Ably); }
        else if (Date.now() - started > (timeoutMs || 8000)) {
          clearInterval(tick);
          reject(new Error("Ably failed to load"));
        }
      }, 60);
    });
  }

  function connect(code) {
    return waitForAbly().then((Ably) => {
      const realtime = new Ably.Realtime({
        authUrl: "/api/ably-token",
        authParams: { lobby: code, clientId: state.me.id },
        clientId: state.me.id,
        // Presence should drop quickly when someone closes the tab, so the
        // roster and host election reflect reality without a long stale window.
        closeOnUnload: true,
      });
      state.realtime = realtime;
      state.channel = realtime.channels.get("athletele:h2h:" + code);
      return state.channel;
    });
  }

  function leaveChannel() {
    if (state.channel) {
      try { state.channel.presence.leave(); } catch (e) {}
      state.channel = null;
    }
    if (state.realtime) {
      try { state.realtime.close(); } catch (e) {}
      state.realtime = null;
    }
  }

  // Our presence payload. The host's copy carries the match settings, which is
  // how joiners learn the parameters without any server-side lobby record.
  function presenceData() {
    return {
      name: state.me.name,
      host: state.isHost,
      ready: state.ready,
      // Fixed at enter and carried through every update. Ably's own member
      // timestamp is refreshed by presence.update(), so ordering by it would
      // reshuffle the roster whenever the host edited settings — and with it,
      // which client thinks it's the engine.
      joinedAt: state.joinedAt,
      settings: state.isHost ? state.settings : undefined,
    };
  }

  function updatePresence() {
    if (!state.channel) return Promise.resolve();
    return state.channel.presence.update(presenceData()).catch(() => {});
  }

  let entering = false;
  // `resume` is set only when re-entering after a page reload: it carries the
  // pre-reload joinedAt (so the engine election is unchanged) and, for a host,
  // the settings that lived on their presence payload (so the lobby isn't dead).
  function enterLobby(code, asHost, resume) {
    // Re-entering without tearing down would leave a second live connection
    // subscribed to the same channel, duplicating every message.
    if (entering) return Promise.resolve();
    entering = true;
    leaveChannel();
    state.code = code;
    state.isHost = asHost;
    state.joinedAt = (resume && resume.joinedAt) || Date.now();
    if (asHost && resume && resume.settings) {
      state.settings = Object.assign(defaultSettings(), resume.settings);
      applySettingsToControls();
    }
    showError("h2h-home-error", "");
    showError("h2h-setup-error", "");

    return connect(code)
      .then((channel) => {
        channel.presence.subscribe(refreshRoster);
        subscribeMatch(channel);
        return channel.presence.enter(presenceData());
      })
      .then(() => {
        $("h2h-code-display").textContent = code;
        showScreen("lobby");
        history.replaceState({ h2h: true }, "", "#play/" + code);
        saveSession();
        refreshRoster();
        // The dataset has to be in memory before a match can be rendered, so
        // readiness settles first and only then do we look for a match to
        // rejoin. Nothing in progress just leaves us in the lobby.
        startDirectoryHeartbeat();
        // Don't re-count a lobby that already existed before the reload.
        if (!resume) {
          track(asHost ? "lobby_created" : "lobby_joined");
          if (asHost && state.settings.visibility === "public") track("lobby_public");
        }
        return beginReadiness().then(() => tryResume());
      })
      .catch((err) => {
        const target = asHost ? "h2h-setup-error" : "h2h-home-error";
        showError(target, "Couldn't reach the lobby server. Check your connection and try again.");
        console.error("h2h connect failed:", err);
        leaveChannel();
      })
      .finally(() => { entering = false; });
  }

  // Download the sport's data, then announce readiness. A match can't start
  // until everyone is green — otherwise a player on a slow connection would
  // stare at an empty table while everyone else is already guessing.
  // Resolves once our own data is in memory, so callers can chain work that
  // needs to render players (rejoining a match in progress, for instance).
  function beginReadiness() {
    const sport = state.settings.sport;
    const needFull = state.settings.pool === "alltime";
    state.ready = datasetReady(sport, needFull);
    updatePresence();
    if (state.ready) return Promise.resolve(true);
    return ensureDataset(sport, needFull)
      .then(() => {
        if (state.code) { state.ready = true; updatePresence(); refreshRoster(); }
        return true;
      })
      .catch(() => {
        if (state.code) showError("h2h-home-error", "Couldn't load " + sport.toUpperCase() + " player data.");
        return false;
      });
  }

  // ── Roster ───────────────────────────────────────────────────────────────
  function refreshRoster() {
    if (!state.channel) return;
    state.channel.presence.get().then((members) => {
      // Ably can briefly report the same clientId twice across a reconnect.
      const byId = new Map();
      for (const m of members) {
        const prev = byId.get(m.clientId);
        if (!prev || (m.timestamp || 0) >= (prev.timestamp || 0)) byId.set(m.clientId, m);
      }
      // Order must be identical on every client — the engine (members[0]) is
      // derived from it, and the whole design assumes the engine IS the host
      // (only the host has the Start/Rematch buttons, and those are gated on
      // isEngine()). So anchor the host to index 0 explicitly rather than trusting
      // joinedAt to make them the earliest. joinedAt is a device-local Date.now()
      // stamp carried in the payload: every client reads the same values (so the
      // ordering is consistent), but a joiner whose clock runs behind the host's
      // gets a SMALLER joinedAt and would sort ahead of the host — becoming the
      // engine. The host would then click Start and nothing happened, because
      // isEngine() was false for them and the real engine (a joiner) has no Start
      // button: the lobby could never start. With no host present (the host left),
      // no member is flagged, so this falls straight back to joinedAt ordering and
      // the earliest remaining member takes over the engine — failover intact.
      // joinedAt still orders non-hosts (and keeps capacity's "host is index 0"
      // slice honest); the clientId tie-break makes the result total.
      state.members = [...byId.values()].sort((a, b) => {
        const ah = a.data && a.data.host ? 0 : 1;
        const bh = b.data && b.data.host ? 0 : 1;
        if (ah !== bh) return ah - bh;
        const aj = (a.data && a.data.joinedAt) || 0;
        const bj = (b.data && b.data.joinedAt) || 0;
        if (aj !== bj) return aj - bj;
        return String(a.clientId).localeCompare(String(b.clientId));
      });

      // Joiners adopt the host's settings so everyone sees identical parameters.
      if (!state.isHost) {
        const host = state.members.find((m) => m.data && m.data.host);
        if (host && host.data.settings) {
          const incoming = host.data.settings;
          const changedSport = incoming.sport !== state.settings.sport;
          state.settings = Object.assign(defaultSettings(), incoming);
          if (changedSport) beginReadiness();
        }
      }
      // Capacity is enforced by the HOST, not by joiners. The host is the only
      // client that reliably knows both the true limit (its own setting) and the
      // full roster, so it kicks anyone beyond the limit. An earlier version had
      // joiners bounce themselves against their *adopted* limit — but that copy
      // defaults to 2 until the host's settings sync, so it was ejecting the 3rd+
      // player from an 8-max lobby. Members are ordered identically everywhere
      // (by joinedAt), and the host is index 0, so slicing past the limit keeps
      // the earliest players and the host.
      // Enforced during the match too, not just in the lobby — a public lobby
      // stays joinable while playing, so two people racing into the last slot
      // could push it over the limit and the host trims the overflow.
      if (state.isHost) {
        const limit = state.settings.limit || 8;
        if (state.members.length > limit) {
          state.members.slice(limit).forEach((m) => {
            if (m.clientId !== state.me.id) send("kick", { target: m.clientId, reason: "full" });
          });
        }
      }

      renderRoster();
      if (state.match) { renderScorebar(); checkAbandoned(); }
      // Keep the directory's player count honest as people come and go.
      if (listable()) {
        clearTimeout(directoryRefresh);
        directoryRefresh = setTimeout(registerLobby, 400);
      }
    }).catch(() => {});
  }
  let directoryRefresh = null;

  function renderRoster() {
    const ul = $("h2h-roster");
    ul.innerHTML = "";
    for (const m of state.members) {
      const d = m.data || {};
      const li = document.createElement("li");
      li.className = "h2h-player";

      const name = document.createElement("span");
      name.className = "h2h-player-name";
      name.textContent = d.name || "Player";
      li.appendChild(name);

      if (m.clientId === state.me.id) {
        const you = document.createElement("span");
        you.className = "h2h-tag you";
        you.textContent = "You";
        li.appendChild(you);
      }
      if (d.host) {
        const host = document.createElement("span");
        host.className = "h2h-tag";
        host.textContent = "Host";
        li.appendChild(host);
      }

      const ready = document.createElement("span");
      ready.className = "h2h-ready " + (d.ready ? "yes" : "no");
      ready.textContent = d.ready ? "✓ Ready" : "Loading…";
      li.appendChild(ready);

      // Host can remove anyone but themselves.
      if (state.isHost && m.clientId !== state.me.id) {
        const kick = document.createElement("button");
        kick.className = "h2h-kick";
        kick.type = "button";
        kick.title = "Remove " + (d.name || "player") + " from the lobby";
        kick.setAttribute("aria-label", kick.title);
        kick.textContent = "×";
        kick.addEventListener("click", () => kickPlayer(m.clientId));
        li.appendChild(kick);
      }

      ul.appendChild(li);
    }

    // The host edits settings inline in the lobby; everyone else sees them as
    // read-only tiles.
    const panelHost = $("h2h-lobby-settings");
    if (state.isHost && state.screen === "lobby") {
      if (settingsPanel.parentNode !== panelHost) panelHost.appendChild(settingsPanel);
      panelHost.hidden = false;
      $("h2h-settings-summary").hidden = true;
    } else {
      panelHost.hidden = true;
      $("h2h-settings-summary").hidden = false;
      renderSettingsBlocks(state.settings);
    }

    const everyoneReady = state.members.length > 0 && state.members.every((m) => m.data && m.data.ready);
    const enough = state.members.length >= 2;
    const startBtn = $("h2h-start");
    startBtn.hidden = !state.isHost;
    startBtn.disabled = !(enough && everyoneReady);

    let hint;
    if (!enough) hint = "Waiting for at least one more player — share the code above.";
    else if (!everyoneReady) hint = "Waiting for everyone's player data to finish loading…";
    else if (state.isHost) hint = "Everyone's ready.";
    else hint = "Everyone's ready — waiting for the host to start.";
    $("h2h-lobby-hint").textContent = hint;
  }

  // ── Entry points ─────────────────────────────────────────────────────────
  function readName() {
    const n = $("h2h-name").value.trim().slice(0, 14);
    if (!n) {
      showError("h2h-home-error", "Pick a name so your friends know who's who.");
      $("h2h-name").focus();
      return null;
    }
    saveName(n);
    state.me = { id: myId(), name: n };
    return n;
  }

  $("h2h-create").addEventListener("click", () => {
    if (!readName()) return;
    showError("h2h-home-error", "");
    // The panel lives in the lobby while hosting; bring it back for setup.
    if (settingsPanel.parentNode !== setupScreen) {
      setupScreen.insertBefore(settingsPanel, $("h2h-open-lobby").parentNode);
    }
    populateTeams();
    syncSetupVisibility();
    refreshPoolSize();
    showScreen("setup");
  });

  $("h2h-open-lobby").addEventListener("click", () => {
    $("h2h-open-lobby").disabled = true;
    enterLobby(randomCode(), true).finally(() => { $("h2h-open-lobby").disabled = false; });
  });

  $("h2h-join-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!readName()) return;
    const code = $("h2h-code").value.trim().toUpperCase();
    if (!CODE_RE.test(code)) {
      showError("h2h-home-error", "That doesn't look like a lobby code — they're 5 letters and numbers.");
      return;
    }
    enterLobby(code, false);
  });

  $("h2h-copy-link").addEventListener("click", () => {
    const url = location.origin + location.pathname + "#play/" + state.code;
    const btn = $("h2h-copy-link");
    const done = () => {
      btn.textContent = "Copied!";
      btn.classList.add("copied");
      setTimeout(() => { btn.textContent = "Copy invite link"; btn.classList.remove("copied"); }, 1800);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, () => prompt("Copy this link:", url));
    else prompt("Copy this link:", url);
  });

  h2hView.querySelectorAll("[data-h2h-exit]").forEach((btn) =>
    btn.addEventListener("click", closeH2H));

  // The header button is a toggle: gold "Multiplayer Battle" on the way in,
  // plain "Singleplayer" on the way out.
  function syncHeaderButton() {
    const btn = $("h2h-btn");
    if (!btn) return;
    const inH2H = !h2hView.hidden;
    const label = $("h2h-btn-label");
    if (label) {
      // Entry state echoes the Athletele wordmark: off-red word, white "le".
      // The " Battle" half is hidden on narrow screens (CSS) so it never grows
      // wide enough to collide with the centred title.
      if (inH2H) label.textContent = "Singleplayer";
      else label.innerHTML =
        'Multiplayer<span class="mp-battle"> Batt<span class="mp-le">le</span></span>';
    }
    btn.classList.toggle("is-exit", inH2H);
    btn.title = inH2H ? "Back to the daily game" : "Play against other people live";
  }

  const headerBtn = $("h2h-btn");
  if (headerBtn) {
    headerBtn.addEventListener("click", () => {
      if (h2hView.hidden) openH2H("home");
      else closeH2H();
    });
  }

  // Clicking the wordmark goes "home" for wherever you currently are: out of a
  // lobby or match back to the multiplayer start screen, and in single-player
  // just closes anything covering the board and scrolls up. It deliberately
  // does NOT dump you out of multiplayer entirely — the header button does that.
  const titleBtn = $("site-title");
  if (titleBtn) {
    titleBtn.addEventListener("click", () => {
      document.querySelectorAll(".modal-overlay.open")
        .forEach((m) => m.classList.remove("open"));
      if (h2hView.hidden) {
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      if (state.screen === "home") return; // already there
      closeH2H();
      openH2H("home");
    });
  }

  // ── Match engine ─────────────────────────────────────────────────────────
  // One client drives round transitions: the earliest-joined member still
  // present. Everyone derives the same answer from the roster, so if the engine
  // closes their tab the next player picks it up without a handover message.
  // The answer queue is broadcast at match start precisely so any client can
  // take over knowing what comes next.
  function engineId() {
    return state.members.length ? state.members[0].clientId : null;
  }
  function isEngine() {
    return !!state.me && engineId() === state.me.id;
  }

  function send(name, data) {
    if (!state.channel) return Promise.resolve();
    return state.channel.publish(name, data || {}).catch(() => {});
  }

  // ── Usage metrics ────────────────────────────────────────────────────────
  // Aggregate counters only — see api/h2h-metrics.js. Fire-and-forget, and
  // match-level events are reported by the engine alone so a four-player match
  // counts as one match rather than four.
  function track(event) {
    fetch("/api/h2h-metrics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: event }),
      keepalive: true, // still sent if the tab is closing
    }).catch(() => {});
  }

  // ── Public lobby directory ───────────────────────────────────────────────
  // A public lobby advertises itself while it's sitting in the waiting room and
  // withdraws the moment a match starts, so every row in the directory is
  // something you can actually join. The heartbeat is what lets a host who just
  // closed their tab age out instead of haunting the list.
  const DIRECTORY_HEARTBEAT_MS = 30000;
  let directoryTimer = null;

  // A public lobby is advertised both in its waiting room AND while its match is
  // running (listed "in progress"), so people can drop into a live game. It is
  // NOT listed on the result screen (match over) or after leaving. Full lobbies
  // are hidden server-side, so listable() doesn't need to check capacity.
  function listable() {
    return !!state.code && state.isHost &&
      state.settings.visibility === "public" &&
      (state.screen === "lobby" || state.screen === "game");
  }

  function registerLobby() {
    if (!listable()) return Promise.resolve();
    return fetch("/api/h2h-lobbies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "register",
        lobby: state.code,
        host: state.me.name,
        settings: state.settings,
        players: state.members.length || 1,
        limit: state.settings.limit,
        started: !!state.match,
      }),
    })
      .then((r) => r.json())
      .then((d) => {
        // The server refuses to advertise an abusive display name.
        if (d && d.rejected === "name") {
          showError("h2h-home-error", d.message ||
            "That name can't be used for a public lobby — pick another.");
          state.settings.visibility = "private";
          syncVisibilityChips();
        }
      })
      .catch(() => {});
  }

  function unregisterLobby() {
    if (!state.code) return Promise.resolve();
    return fetch("/api/h2h-lobbies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "unregister", lobby: state.code }),
    }).catch(() => {});
  }

  function startDirectoryHeartbeat() {
    stopDirectoryHeartbeat();
    if (!listable()) return;
    registerLobby();
    directoryTimer = setInterval(() => {
      if (listable()) registerLobby();
      else stopDirectoryHeartbeat();
    }, DIRECTORY_HEARTBEAT_MS);
  }

  function stopDirectoryHeartbeat() {
    clearInterval(directoryTimer);
    directoryTimer = null;
  }

  function syncVisibilityChips() {
    document.querySelectorAll("#h2h-visibility .h2h-chip").forEach((b) =>
      b.classList.toggle("active", b.dataset.value === state.settings.visibility));
  }

  function specLine(e) {
    const bits = [e.pool === "active" ? "Active players" : "All-Time"];
    if (e.pool === "alltime" && e.era) bits.push(e.era + "s+");
    if (e.pool === "alltime" && e.team) bits.push(teamName(e.sport, e.team));
    bits.push("first to " + e.target);
    bits.push(e.cooldown === 0 ? "no cooldown" : e.cooldown + "s cooldown");
    return bits.join(" · ");
  }

  function renderLobbyList(lobbies, degraded) {
    const ul = $("h2h-lobby-list");
    ul.innerHTML = "";
    if (!lobbies.length) {
      const li = document.createElement("li");
      li.className = "h2h-lobby-empty";
      li.textContent = degraded
        ? "Couldn't reach the lobby directory. Try again in a moment."
        : "No public lobbies right now — create one and someone will join you.";
      ul.appendChild(li);
      $("h2h-browse-hint").textContent = "";
      return;
    }
    for (const e of lobbies) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "h2h-lobby-row";

      const sport = document.createElement("span");
      sport.className = "h2h-lobby-sport " + e.sport;
      sport.textContent = e.sport.toUpperCase();
      btn.appendChild(sport);

      const main = document.createElement("span");
      main.className = "h2h-lobby-main";
      const host = document.createElement("span");
      host.className = "h2h-lobby-host";
      host.textContent = e.host + "'s lobby";
      if (e.started) {
        const live = document.createElement("span");
        live.className = "h2h-lobby-live";
        live.textContent = "In progress";
        host.appendChild(live);
      }
      const specs = document.createElement("span");
      specs.className = "h2h-lobby-specs";
      specs.textContent = specLine(e);
      main.appendChild(host);
      main.appendChild(specs);
      btn.appendChild(main);

      const count = document.createElement("span");
      count.className = "h2h-lobby-count";
      count.textContent = e.players + "/" + e.limit;
      btn.appendChild(count);

      btn.addEventListener("click", () => {
        if (!readName()) return;
        enterLobby(e.code, false);
      });
      li.appendChild(btn);
      ul.appendChild(li);
    }
    $("h2h-browse-hint").textContent =
      lobbies.length + (lobbies.length === 1 ? " lobby" : " lobbies") + " open";
  }

  // The directory is polled while the browse screen is open, so counts,
  // in-progress status, and lobbies coming and going all update live rather than
  // showing a stale one-shot snapshot (which is what made a started lobby look
  // like it "disappeared" and a fresh lobby look absent until a manual refresh).
  const BROWSE_POLL_MS = 4000;
  let browseTimer = null;
  let browseFetching = false;
  let lastLobbySig = null;

  function loadPublicLobbies(isPoll) {
    if (browseFetching) return Promise.resolve();     // don't stack requests
    browseFetching = true;
    if (!isPoll) {
      showError("h2h-browse-error", "");
      $("h2h-browse-hint").textContent = "Loading…";
      lastLobbySig = null; // force a render on an explicit open/refresh
    }
    return fetch("/api/h2h-lobbies")
      .then((r) => r.json())
      .then((d) => {
        const lobbies = (d && d.lobbies) || [];
        // Only touch the DOM when something actually changed — otherwise a poll
        // mid-hover would rebuild the list and swallow a click.
        const sig = JSON.stringify(lobbies.map((l) =>
          [l.code, l.players, l.limit, l.started].join(":")).concat(d && d.degraded ? "DEG" : ""));
        if (sig !== lastLobbySig) {
          lastLobbySig = sig;
          renderLobbyList(lobbies, d && d.degraded);
        }
      })
      .catch(() => { if (!isPoll) renderLobbyList([], true); })
      .finally(() => { browseFetching = false; });
  }

  function startBrowsePolling() {
    stopBrowsePolling();
    loadPublicLobbies(false);
    browseTimer = setInterval(() => loadPublicLobbies(true), BROWSE_POLL_MS);
  }

  function stopBrowsePolling() {
    clearInterval(browseTimer);
    browseTimer = null;
  }

  $("h2h-browse").addEventListener("click", () => showScreen("browse"));
  $("h2h-refresh-lobbies").addEventListener("click", () => loadPublicLobbies(false));
  $("h2h-browse-back").addEventListener("click", () => showScreen("home"));

  // ── Rejoin snapshot ──────────────────────────────────────────────────────
  // Written by the engine at each round transition so a player who refreshes
  // (or whose phone discards the tab) can drop back into the match rather than
  // losing their score. Entirely best-effort: every call swallows its errors,
  // because a live match must never depend on this round-tripping.
  function saveSnapshot(phase, remainingMs, extra) {
    if (!state.code || !isEngine()) return;
    const m = state.match;
    const body = {
      lobby: state.code,
      remainingMs: remainingMs || 0,
      state: Object.assign({
        phase: phase,
        settings: state.settings,
        queue: m ? m.queue : [],
        round: m ? m.round : 0,
        scores: m ? m.scores : {},
        playerId: m && m.answer ? m.answer.id : null,
        revealOrder: m ? m.revealOrder : [],
        answerName: m && m.answer ? m.answer.full_name : null,
      }, extra || {}),
    };
    fetch("/api/h2h-state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => {});
  }

  // Pull the snapshot and, if a match is already under way, resume into it.
  // Resolves false when there's nothing to resume, which leaves the normal
  // lobby flow untouched.
  function tryResume() {
    if (!state.code) return Promise.resolve(false);
    return fetch("/api/h2h-state?lobby=" + encodeURIComponent(state.code))
      .then((r) => r.json())
      .then((d) => {
        const s = d && d.state;
        if (!s || (s.phase !== "round" && s.phase !== "between")) return false;

        clearMatchTimers(state.match);
        state.settings = Object.assign(defaultSettings(), s.settings || {});
        const m = freshMatch();
        state.match = m;
        m.queue = s.queue || [];
        m.round = s.round || 0;
        m.scores = s.scores || {};
        m.answer = playerById(s.playerId);
        m.revealOrder = Array.isArray(s.revealOrder) ? s.revealOrder : [];
        if (!m.answer) return false; // wrong dataset loaded — fall back to lobby

        // Don't re-run a transition we're resuming into the middle of.
        m.seenRounds.add(m.round);

        const remaining = Number(d.remainingMs) || 0;
        showScreen("game");
        renderGameSpecs();
        $("h2h-round-label").textContent = "Round " + (m.round + 1);

        if (s.phase === "round") {
          // Reconstruct the round's origin from how much time is left, so the
          // existing tick() logic drives reveals and the clock unchanged.
          m.startedAt = Date.now() - Math.max(0, ROUND_MS - remaining);
          m.live = true;
          const due = revealsDueAt(ROUND_MS - remaining);
          while (m.revealed.size < due && m.revealed.size < m.revealOrder.length) {
            m.revealed.add(m.revealOrder[m.revealed.size]);
          }
          $("h2h-between").hidden = true;
          $("h2h-guess-area").hidden = false;
          $("h2h-skip-row").hidden = false;
          document.querySelector(".h2h-timer-wrap").hidden = false;
          $("h2h-guess-input").disabled = false;
          renderMatchTable();
          renderScorebar();
          startTicker();
          setStatus("Rejoined mid-round", "muted");
        } else {
          // Between rounds: show the finished line with everything revealed and
          // let the shared countdown carry us into the next round.
          m.live = false;
          m.endedRounds.add(m.round);
          for (let i = 0; i < m.answer.seasons.length; i++) {
            if (!m.revealed.has(i)) m.late.add(i);
          }
          renderMatchTable();
          renderScorebar();
          $("h2h-between").hidden = false;
          $("h2h-guess-area").hidden = true;
          $("h2h-skip-row").hidden = true;
          document.querySelector(".h2h-timer-wrap").hidden = true;
          $("h2h-reveal-reason").textContent = "You rejoined";
          $("h2h-reveal-reason").className = "h2h-reveal-reason";
          $("h2h-reveal-answer").textContent = s.answerName || "—";
          $("h2h-reveal-sub").textContent = "Next round is coming up";
          const label = document.querySelector(".h2h-countdown");
          label.innerHTML = 'Next player in <strong id="h2h-countdown-num">' +
            Math.ceil(remaining / 1000) + "</strong>";
        }
        return true;
      })
      .catch(() => false);
  }

  function nameOf(id) {
    const m = state.members.find((x) => x.clientId === id);
    return (m && m.data && m.data.name) || "Player";
  }

  // Draw the match's answers up front, without repeats.
  function buildQueue() {
    const pool = getPool(state.settings.sport, poolCfg(state.settings));
    const ids = pool.map((p) => p.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    return ids.slice(0, Math.max(1, Math.min(QUEUE_SIZE, ids.length)));
  }

  function playerById(id) {
    const all = (datasets[state.settings.sport] || {}).players || [];
    return all.find((p) => p.id === id) || null;
  }

  $("h2h-start").addEventListener("click", () => {
    if (!isEngine()) return;
    $("h2h-start").disabled = true;
    send("match-start", { queue: buildQueue(), settings: state.settings });
  });

  function onMatchStart(d) {
    if (isEngine()) track("match_started");
    clearMatchTimers(state.match);
    state.settings = Object.assign(defaultSettings(), d.settings || {});
    saveSession(); // the match locked in these settings — persist them for a reload
    state.match = freshMatch();
    state.match.queue = d.queue || [];
    for (const m of state.members) state.match.scores[m.clientId] = 0;
    showScreen("game");
    renderGameSpecs();
    // A public lobby stays in the directory while its match runs, listed as
    // "in progress" — people can still drop into the current round (via the
    // rejoin snapshot) as long as there's an open slot. The heartbeat keeps
    // running now that listable() accepts the game screen; re-arm it because the
    // screen just changed.
    startDirectoryHeartbeat();
    // Wipe the previous match's stat line — otherwise the last player from the
    // old game sits on screen through the whole lead-in.
    $("h2h-stats-head").innerHTML = "";
    $("h2h-stats-body").innerHTML = "";
    $("h2h-feed").innerHTML = "";
    setStatus("", "");

    // Lead-in: a chime on commit, then a 3-2-1 so nobody is caught mid-blink
    // when the first stat line lands.
    playStartChime();
    const deadline = Date.now() + LEADIN_MS;
    $("h2h-between").hidden = false;
    $("h2h-guess-area").hidden = true;
    $("h2h-skip-row").hidden = true;
    document.querySelector(".h2h-timer-wrap").hidden = true;
    $("h2h-reveal-reason").textContent = "";
    $("h2h-reveal-reason").className = "h2h-reveal-reason";
    $("h2h-reveal-answer").textContent = "Get ready";
    $("h2h-reveal-sub").textContent = state.settings.pool === "active"
      ? "Active " + state.settings.sport.toUpperCase() + " players"
      : "All-Time " + state.settings.sport.toUpperCase();
    const label = document.querySelector(".h2h-countdown");
    label.innerHTML = 'Starting in <strong id="h2h-countdown-num">3</strong>';
    renderScorebar();

    clearInterval(state.match.interTimer);
    state.match.interTimer = setInterval(() => {
      const left = deadline - Date.now();
      const el = $("h2h-countdown-num");
      if (el) el.textContent = Math.max(0, Math.ceil(left / 1000));
      if (left > 0) return;
      clearInterval(state.match.interTimer);
      state.match.interTimer = null;
      if (isEngine()) startRound(0);
    }, 120);
    state.match.soundTimer = runCountdownSounds(() => deadline - Date.now());
  }

  function startRound(index) {
    const pid = state.match.queue[index % state.match.queue.length];
    const p = playerById(pid);
    // The reveal order is decided here and shipped with the round, so every
    // player watches the SAME rows turn over. Computing it per-client would
    // give each person a different sequence off their own Math.random().
    const family = state.settings.team
      ? getTeamFamily(state.settings.sport, state.settings.team)
      : null;
    const order = p ? h2hRevealOrder(p.seasons, family) : [];
    send("round-start", { round: index, playerId: pid, revealOrder: order });
  }

  function onRoundStart(d) {
    const m = state.match;
    if (!m) return;
    // Two clients can legitimately publish the same transition (see the
    // takeover failsafe below). Starting a round twice would reset its clock,
    // so the first message for a given round wins and the rest are dropped.
    if (m.seenRounds.has(d.round)) return;
    m.seenRounds.add(d.round);
    m.round = d.round;
    m.answer = playerById(d.playerId);
    m.revealed = new Set();
    m.late = new Set();
    m.solvedBy = null;
    m.myWrong = [];
    m.skipVotes = new Set();
    m.cooldownUntil = 0;
    m.cooldowns = {};
    m.live = true;
    // Timing is measured from local receipt, not a shared clock — delivery
    // variance is tens of milliseconds, far below the resolution that matters
    // here, and it avoids any dependency on players' system clocks agreeing.
    m.startedAt = Date.now();

    if (!m.answer) { // dataset gap; skip rather than stall the match
      if (isEngine()) endRound("skipped");
      return;
    }

    // Use the engine's order so everyone reveals the same rows in the same
    // sequence; only fall back to a local shuffle if it's somehow missing.
    m.revealOrder = (Array.isArray(d.revealOrder) && d.revealOrder.length)
      ? d.revealOrder
      : h2hRevealOrder(m.answer.seasons, state.settings.team
          ? getTeamFamily(state.settings.sport, state.settings.team) : null);

    // Leaving the between-rounds view: guessing comes back, card goes away.
    clearInterval(m.soundTimer);
    m.soundTimer = null;
    $("h2h-between").hidden = true;
    $("h2h-guess-area").hidden = false;
    $("h2h-skip-row").hidden = false;
    document.querySelector(".h2h-timer-wrap").hidden = false;

    $("h2h-feed").innerHTML = "";
    $("h2h-status").textContent = "";
    $("h2h-status").className = "h2h-status";
    $("h2h-skip").classList.remove("voted");
    $("h2h-skip").disabled = false;
    const input = $("h2h-guess-input");
    input.disabled = false;
    input.value = "";
    $("h2h-round-label").textContent = "Round " + (d.round + 1);
    showScreen("game");
    renderGameSpecs();
    renderMatchTable();
    renderScorebar();
    startTicker();
    input.focus();
    saveSnapshot("round", ROUND_MS);
  }

  // ── Sound ────────────────────────────────────────────────────────────────
  // Reuses app.js's Web Audio helpers so head-to-head sounds like the daily
  // game. Levels are deliberately restrained: in a match these fire many times
  // over, so everything here sits below the daily game's loudness.
  const VOL_WIN = 0.6;   // our own correct guess
  const VOL_LOSE = 0.55; // beaten to the answer

  function playBuzz() {
    // Short, low, square-wave double blip — clearly a rejection, but quiet
    // enough to hear several times a round without being grating.
    if (typeof playNote !== "function") return;
    playNote(180, 0, 0.10, "square", 0.045);
    playNote(130, 0.07, 0.12, "square", 0.045);
  }

  // Two-note lift when the host commits — "here we go".
  function playStartChime() {
    if (typeof playNote !== "function") return;
    playNote(587.33, 0,    0.20, "triangle", 0.13); // D5
    playNote(880.0,  0.13, 0.30, "triangle", 0.13); // A5
  }

  // Calm tick for a 3-2-1 countdown. The final beat is a step up so you can
  // hear the difference between "get ready" and "go" without looking.
  function playTick(last) {
    if (typeof playNote !== "function") return;
    playNote(last ? 784.0 : 523.25, 0, last ? 0.22 : 0.11, "sine", last ? 0.11 : 0.075);
  }

  // A row just turned over. Soft and short — this fires three times a round.
  function playBloop() {
    if (typeof playNote !== "function") return;
    playNote(660, 0, 0.08, "sine", 0.055);
    playNote(880, 0.05, 0.10, "sine", 0.045);
  }

  // Last three seconds of a round. Deliberately unlike the calm sine ticks that
  // start a round — lower and square, so "time's nearly up" never reads as
  // "here we go".
  function playEndTick(last) {
    if (typeof playNote !== "function") return;
    playNote(last ? 294 : 349, 0, last ? 0.24 : 0.10, "square", 0.06);
  }

  // Filtered noise sweep — the transition into a live round.
  function playWoosh() {
    const ctx = typeof getAudioCtx === "function" ? getAudioCtx() : null;
    if (!ctx) return;
    const dur = 0.38;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Decaying white noise; the bandpass sweep below turns it into a whoosh.
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.1;
    const t0 = ctx.currentTime;
    bp.frequency.setValueAtTime(320, t0);
    bp.frequency.exponentialRampToValueAtTime(2400, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.07, t0 + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  // Drives the shared 3-2-1 used by both the match lead-in and the gap between
  // rounds: a tick per second, then a whoosh as the round opens.
  function runCountdownSounds(secondsLeftFn, onDone) {
    let announced = null;
    const timer = setInterval(() => {
      const left = secondsLeftFn();
      const s = Math.ceil(left / 1000);
      if (left <= 0) {
        clearInterval(timer);
        playWoosh();
        if (onDone) onDone();
        return;
      }
      if (s <= 3 && s !== announced) {
        announced = s;
        playTick(false);
      }
    }, 100);
    return timer;
  }

  // ── Round timing rules ───────────────────────────────────────────────────
  // Named so the schedule is stated once and can be tested without running a
  // real 60-second round.

  // How many team rows should be showing at this point in the round.
  function revealsDueAt(elapsed) {
    let n = 0;
    for (const at of REVEAL_AT) if (elapsed >= at) n++;
    return n;
  }

  // The closing stretch: cooldowns are lifted so it ends in a shootout.
  function isRapid(elapsed) {
    return elapsed >= RAPID_AT;
  }

  // ── Reveal order ─────────────────────────────────────────────────────────
  // Which season rows turn over at 20s / 40s / 50s, and in what order.
  //
  //  • The 50s reveal is ALWAYS the most recent season, so the last thing shown
  //    before time runs out is the team they play for now. The first two reveals
  //    therefore avoid that team.
  //  • With a team filter on, the first reveal confirms the selected franchise —
  //    the same courtesy the daily game's teamFirstRevealOrder extends.
  //  • The second reveal prefers a team not already shown.
  //
  // Careers of one or two seasons can't satisfy any of this, so they fall back
  // to the daily game's ordering.
  function h2hRevealOrder(seasons, family) {
    const n = seasons.length;
    const teamsOf = (i) => {
      const t = seasons[i].team;
      return Array.isArray(t) ? t : [String(t)];
    };

    if (n <= 2) {
      const base = shuffledIndices(n);
      return family
        ? teamFirstRevealOrder(base, seasons, family)
        : diversifyRevealOrder(base, seasons);
    }

    const lastIdx = n - 1;
    const recent = new Set(teamsOf(lastIdx));

    // Everything except the most recent season and any earlier stint with the
    // same club — those would give the current team away early.
    let pool = [];
    for (let i = 0; i < n; i++) {
      if (i === lastIdx) continue;
      if (teamsOf(i).some((t) => recent.has(t))) continue;
      pool.push(i);
    }
    // A one-franchise career leaves nothing to draw from; better to reveal an
    // earlier season with the same team than to reveal nothing at all.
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

  function shuffleArr(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function shuffledIndices(n) {
    const a = [...Array(n).keys()];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // The match parameters, restated on the live screen. Fixed for a whole match,
  // so it's set at match start and on resume rather than every tick.
  function renderGameSpecs() {
    const el = $("h2h-game-specs");
    if (!el) return;
    const s = state.settings;
    const bits = [s.sport.toUpperCase(), s.pool === "active" ? "Active" : "All-Time"];
    if (s.pool === "alltime" && s.era) bits.push(s.era + "s+");
    if (s.pool === "alltime" && s.team) bits.push(teamName(s.sport, s.team));
    if (s.pool === "alltime" && s.sport === "nba") bits.push("Min " + s.minPpg + " PPG");
    bits.push("First to " + s.target);
    bits.push(s.cooldown === 0 ? "No cooldown" : s.cooldown + "s cooldown");
    el.textContent = bits.join(" · ");
  }

  function renderMatchTable() {
    const m = state.match;
    if (!m || !m.answer) return;
    renderTable(m.answer, {
      sport: state.settings.sport,
      head: $("h2h-stats-head"),
      body: $("h2h-stats-body"),
      revealed: m.revealed,
      late: m.late,
      over: !m.live,
      showTeams: true,
      revealMode: "team",
      showPositions: false,
    });
  }

  // ── Per-frame clock ──────────────────────────────────────────────────────
  function startTicker() {
    stopTicker();
    state.match.ticker = setInterval(tick, 100);
    tick();
  }
  function stopTicker() {
    if (state.match && state.match.ticker) {
      clearInterval(state.match.ticker);
      state.match.ticker = null;
    }
  }

  function tick() {
    const m = state.match;
    if (!m || !m.live) return;
    const elapsed = Date.now() - m.startedAt;
    const left = Math.max(0, ROUND_MS - elapsed);

    $("h2h-timer-text").textContent = Math.ceil(left / 1000);
    $("h2h-timer-fill").style.transform = "scaleX(" + (left / ROUND_MS) + ")";

    // Reveal a team row at each mark, up to three.
    const due = revealsDueAt(elapsed);
    if (due > m.revealed.size && m.revealed.size < m.revealOrder.length) {
      while (m.revealed.size < due && m.revealed.size < m.revealOrder.length) {
        m.revealed.add(m.revealOrder[m.revealed.size]);
      }
      renderMatchTable();
      playBloop();
    }

    // Final three seconds — one tick a second, the last one held slightly.
    const secsLeft = Math.ceil(left / 1000);
    if (secsLeft <= 3 && secsLeft >= 1 && m.lastEndTick !== secsLeft) {
      m.lastEndTick = secsLeft;
      playEndTick(secsLeft === 1);
    }

    // Final stretch: cooldowns are lifted entirely.
    const rapid = isRapid(elapsed);
    document.querySelector(".h2h-timer-wrap").classList.toggle("rapid", rapid);
    if (rapid && m.cooldownUntil) {
      m.cooldownUntil = 0;
      m.cooldowns[state.me.id] = 0;
      unlockInput("Rapid fire — no cooldown!");
    }
    if (rapid) $("h2h-round-label").innerHTML =
      "Round " + (m.round + 1) + ' · <span class="h2h-rapid-banner">RAPID FIRE</span>';

    // My cooldown expiring.
    if (m.cooldownUntil && Date.now() >= m.cooldownUntil) {
      m.cooldownUntil = 0;
      m.cooldowns[state.me.id] = 0;
      unlockInput("");
    }
    renderCooldownRings();

    if (elapsed >= ROUND_MS) {
      // Same takeover rule as the interstitial: the engine ends the round, but
      // if it's been throttled into silence anyone else closes it out.
      if (!isEngine() && elapsed < ROUND_MS + 3000) return;
      m.live = false;
      stopTicker();
      lockInput();
      endRound("timeout");
    }
  }

  function lockInput() {
    const i = $("h2h-guess-input");
    i.disabled = true;
    hideH2hSuggestions();
  }

  function unlockInput(msg) {
    const i = $("h2h-guess-input");
    if (state.match && state.match.live && !state.match.solvedBy) {
      i.disabled = false;
      i.focus();
    }
    if (msg !== undefined) setStatus(msg, "muted");
  }

  function setStatus(text, cls) {
    const el = $("h2h-status");
    el.textContent = text;
    el.className = "h2h-status" + (cls ? " " + cls : "");
  }

  // ── Guessing ─────────────────────────────────────────────────────────────
  function submitH2hGuess() {
    const m = state.match;
    if (!m || !m.live || m.solvedBy) return;
    const input = $("h2h-guess-input");
    if (input.disabled) return;
    const raw = input.value.trim();
    if (!raw) return;

    const guess = normalize(raw);
    const pool = getGuessPool(state.settings.sport, poolCfg(state.settings));
    if (!pool.some((p) => normalize(p.full_name) === guess)) return; // not a real name

    hideH2hSuggestions();
    input.value = "";

    const correct = guess === normalize(m.answer.full_name);
    send("guess", { by: state.me.id, name: raw, correct: correct });
    send("typing", { by: state.me.id, active: false });

    if (correct) {
      if (typeof playWinSound === "function") playWinSound(VOL_WIN);
      setStatus("Correct!", "correct");
      lockInput();
      return;
    }

    playBuzz();

    m.myWrong.push(raw);
    const rapid = isRapid(Date.now() - m.startedAt);
    if (!rapid && state.settings.cooldown > 0) {
      m.cooldownUntil = Date.now() + state.settings.cooldown * 1000;
      m.cooldowns[state.me.id] = m.cooldownUntil;
      lockInput();
      setStatus("Wrong — locked out for " + state.settings.cooldown + "s", "wrong");
    } else {
      setStatus("Wrong — keep going!", "wrong");
      input.focus();
    }
  }

  function onGuess(d) {
    const m = state.match;
    if (!m) return;
    addFeedItem(nameOf(d.by), d.name, d.correct);

    if (!d.correct) {
      // Mirror the guesser's lockout so their cooldown ring is visible to all.
      if (!isRapid(Date.now() - m.startedAt) && state.settings.cooldown > 0 && d.by !== state.me.id) {
        m.cooldowns[d.by] = Date.now() + state.settings.cooldown * 1000;
      }
      return;
    }

    // First correct answer takes the round.
    if (m.solvedBy) return;
    // Beaten to it — the daily game's "nice try" phrase. (Our own correct
    // guess already played the win sound in submitH2hGuess.)
    if (d.by !== state.me.id && typeof playLoseSound === "function") playLoseSound(VOL_LOSE);
    m.solvedBy = d.by;
    m.scores[d.by] = (m.scores[d.by] || 0) + 1;
    m.live = false;
    stopTicker();
    lockInput();
    renderScorebar(d.by);
    if (isEngine()) endRound("solved", d.by);
  }

  function addFeedItem(who, guess, correct) {
    const feed = $("h2h-feed");
    const el = document.createElement("div");
    el.className = "h2h-feed-item " + (correct ? "is-correct" : "is-wrong");
    const w = document.createElement("span");
    w.className = "h2h-feed-who";
    w.textContent = who;
    const g = document.createElement("span");
    g.className = "h2h-feed-guess";
    g.textContent = guess;
    el.appendChild(w);
    el.appendChild(g);
    // Newest on top, and pull the scroll back up to it — otherwise a busy round
    // buries the latest guess below the fold and players had to scroll up by hand.
    feed.insertBefore(el, feed.firstChild);
    while (feed.children.length > 30) feed.removeChild(feed.lastChild);
    feed.scrollTop = 0;
  }

  // ── Typing indicator ─────────────────────────────────────────────────────
  let typingSent = 0;
  function noteTyping() {
    const now = Date.now();
    if (now - typingSent < 900) return; // throttle
    typingSent = now;
    send("typing", { by: state.me.id, active: true });
  }

  function onTyping(d) {
    const m = state.match;
    if (!m || d.by === state.me.id) return;
    clearTimeout(m.opponentTyping[d.by]);
    if (d.active) {
      m.opponentTyping[d.by] = setTimeout(() => {
        delete m.opponentTyping[d.by];
        renderScorebar();
      }, 2200);
    } else {
      delete m.opponentTyping[d.by];
    }
    renderScorebar();
  }

  // ── Scorebar ─────────────────────────────────────────────────────────────
  function renderScorebar(justScored) {
    const m = state.match;
    if (!m) return;
    {
      const bar = $("h2h-scorebar");
      bar.innerHTML = "";
      for (const mem of state.members) {
        const cid = mem.clientId;
        const chip = document.createElement("div");
        chip.className = "h2h-score" + (cid === state.me.id ? " is-me" : "") +
          (cid === justScored ? " just-scored" : "");

        const nm = document.createElement("span");
        nm.className = "h2h-score-name";
        nm.textContent = (mem.data && mem.data.name) || "Player";
        chip.appendChild(nm);

        if (m.opponentTyping[cid]) {
          const t = document.createElement("span");
          t.className = "h2h-typing";
          t.innerHTML = "<i></i><i></i><i></i>";
          chip.appendChild(t);
        }

        const pts = document.createElement("span");
        pts.className = "h2h-score-pts";
        pts.textContent = m.scores[cid] || 0;
        chip.appendChild(pts);

        const until = m.cooldowns[cid] || 0;
        if (until > Date.now()) {
          const ring = document.createElement("span");
          ring.className = "h2h-cooldown-ring";
          ring.dataset.until = String(until);
          chip.appendChild(ring);
        }
        bar.appendChild(chip);
      }
    }
    renderCooldownRings();
  }

  function renderCooldownRings() {
    const m = state.match;
    if (!m) return;
    const total = Math.max(1, state.settings.cooldown * 1000);
    document.querySelectorAll(".h2h-cooldown-ring").forEach((ring) => {
      const until = Number(ring.dataset.until || 0);
      const left = until - Date.now();
      if (left <= 0) { ring.remove(); return; }
      ring.style.transform = "scaleX(" + Math.max(0, Math.min(1, left / total)) + ")";
    });
    // A chip that lost its ring needs one if a new cooldown started.
    for (const mem of state.members) {
      const until = m.cooldowns[mem.clientId] || 0;
      if (until > Date.now()) {
        const chips = $("h2h-scorebar").children;
        const idx = state.members.indexOf(mem);
        const chip = chips[idx];
        if (chip && !chip.querySelector(".h2h-cooldown-ring")) {
          const ring = document.createElement("span");
          ring.className = "h2h-cooldown-ring";
          ring.dataset.until = String(until);
          chip.appendChild(ring);
        }
      }
    }
  }

  // ── Skip ─────────────────────────────────────────────────────────────────
  $("h2h-skip").addEventListener("click", () => {
    const m = state.match;
    if (!m || !m.live) return;
    const voting = !m.skipVotes.has(state.me.id);
    send("skip-vote", { by: state.me.id, voting: voting });
    $("h2h-skip").classList.toggle("voted", voting);
  });

  function onSkipVote(d) {
    const m = state.match;
    if (!m || !m.live) return;
    if (d.voting) m.skipVotes.add(d.by); else m.skipVotes.delete(d.by);
    const need = state.members.length;
    setStatus("Skip votes: " + m.skipVotes.size + " / " + need, "muted");
    // Unanimous among everyone present.
    if (m.skipVotes.size >= need && need > 0) {
      m.live = false;
      stopTicker();
      lockInput();
      if (isEngine()) endRound("skipped");
    }
  }

  // ── Round end + interstitial ─────────────────────────────────────────────
  function endRound(reason, winner) {
    const m = state.match;
    if (!m) return;
    send("round-end", {
      round: m.round,
      reason: reason,
      winner: winner || null,
      answer: m.answer ? m.answer.full_name : "—",
      scores: m.scores,
    });
  }

  function onRoundEnd(d) {
    const m = state.match;
    if (!m) return;
    if (m.endedRounds.has(d.round)) return; // duplicate from a takeover
    m.endedRounds.add(d.round);
    if (isEngine()) track("round_played");
    m.live = false;
    stopTicker();
    lockInput();
    m.scores = d.scores || m.scores;

    // Reveal everything, then show the card.
    if (m.answer) {
      for (let i = 0; i < m.answer.seasons.length; i++) {
        if (!m.revealed.has(i)) m.late.add(i);
      }
      renderMatchTable();
    }

    const solved = d.reason === "solved";
    const reasonText = solved ? nameOf(d.winner) + " got it"
      : d.reason === "skipped" ? "Skipped"
      : d.reason === "abandoned" ? "Everyone else left"
      : "Nobody got it";
    const reasonEl = $("h2h-reveal-reason");
    reasonEl.textContent = reasonText;
    // Who took the round is the headline of this card — it shouldn't be the
    // faintest thing on it. Green when someone solved, and green-for-you vs
    // plain when it wasn't you.
    reasonEl.className = "h2h-reveal-reason" +
      (solved ? (d.winner === state.me.id ? " won-by-me" : " solved") : "");
    $("h2h-reveal-answer").textContent = d.answer;
    $("h2h-reveal-sub").textContent = d.reason === "solved"
      ? "+1 point" : "No points awarded";
    renderScorebar(d.winner);
    // Stay on the game screen — the stat table below stays visible with every
    // team filled in, so players can review the line they just missed.
    showScreen("game");
    $("h2h-between").hidden = false;
    $("h2h-guess-area").hidden = true;
    $("h2h-skip-row").hidden = true;
    document.querySelector(".h2h-timer-wrap").hidden = true;

    // Did someone just win the match, or has everyone else left?
    const target = state.settings.target;
    const hitTarget = Object.keys(m.scores).find((id) => (m.scores[id] || 0) >= target);
    const abandoned = state.members.length < 2;

    // Deadline-based, not a per-tick decrement: browsers throttle timers in
    // backgrounded tabs, so counting ticks would stretch these 10 seconds into
    // however long the engine's tab happened to be hidden — stalling everyone.
    // Reading the clock each tick keeps it honest however sparsely we're called.
    // The last wait of a match is shorter — nobody wants to sit through a full
    // ten seconds once the winner is already decided.
    const finishing = !!(hitTarget || abandoned);
    const waitMs = finishing ? FINAL_MS : INTERSTITIAL_MS;
    const deadline = Date.now() + waitMs;
    const label = document.querySelector(".h2h-countdown");
    const verb = finishing ? "Results in " : "Next player in ";
    label.innerHTML = verb + '<strong id="h2h-countdown-num">' +
      (waitMs / 1000) + "</strong>";

    clearInterval(m.interTimer);
    const step = () => {
      const left = deadline - Date.now();
      const el = $("h2h-countdown-num");
      if (el) el.textContent = Math.max(0, Math.ceil(left / 1000));
      if (left > 0) return;
      // The engine normally fires this the moment the deadline passes. If its
      // tab is hidden its timers are throttled, so anyone still watching takes
      // over after a grace period — the duplicate guards above make the
      // resulting double-publish harmless.
      if (!isEngine() && left > -3000) return;
      clearInterval(m.interTimer);
      m.interTimer = null;
      if (hitTarget || abandoned) {
        send("match-end", {
          reason: abandoned && !hitTarget ? "abandoned" : "target",
          scores: m.scores,
          winner: hitTarget || null,
        });
      } else {
        startRound(d.round + 1);
      }
    };
    m.interTimer = setInterval(step, 250);
    step();
    saveSnapshot(finishing ? "over" : "between", waitMs, { answerName: d.answer });

    // 3-2-1 ticks into the next round. Skipped when the match is finishing —
    // a countdown to a scoreboard doesn't want a starting-gun.
    clearInterval(m.soundTimer);
    if (!finishing) {
      m.soundTimer = runCountdownSounds(() => deadline - Date.now());
    }
  }

  // ── Match end ────────────────────────────────────────────────────────────
  function onMatchEnd(d) {
    const m = state.match;
    if (!m) return;
    clearMatchTimers(m);
    // The match is over and we're headed to the result screen, which isn't
    // listable — pull the lobby from the directory now rather than letting it
    // sit there "in progress" until the heartbeat goes stale. It re-lists if the
    // host rematches back to the lobby.
    stopDirectoryHeartbeat();
    if (state.isHost) unregisterLobby();
    m.scores = d.scores || m.scores;

    const rows = state.members.map((mem) => ({
      id: mem.clientId,
      name: (mem.data && mem.data.name) || "Player",
      pts: m.scores[mem.clientId] || 0,
    })).sort((a, b) => b.pts - a.pts);

    const abandoned = d.reason === "abandoned";
    if (isEngine()) track(abandoned ? "match_abandoned" : "match_completed");
    $("h2h-result-title").textContent = abandoned ? "Match ended" : "Match over";
    $("h2h-result-sub").textContent = abandoned
      ? "Everyone else left the lobby."
      : (d.winner ? nameOf(d.winner) + " wins!" : "That's a wrap.");

    const ul = $("h2h-final-scores");
    ul.innerHTML = "";
    rows.forEach((r, i) => {
      const li = document.createElement("li");
      li.className = "h2h-player" + (i === 0 && !abandoned ? " is-winner" : "");
      li.innerHTML = '<span class="h2h-final-place">' + (i + 1) + "</span>";
      const nm = document.createElement("span");
      nm.className = "h2h-player-name";
      nm.textContent = r.name;
      li.appendChild(nm);
      const pts = document.createElement("span");
      pts.className = "h2h-score-pts";
      pts.textContent = r.pts;
      li.appendChild(pts);
      ul.appendChild(li);
    });

    state.lastResult = { rows: rows, settings: state.settings };
    $("h2h-rematch").hidden = !(isEngine() && !abandoned && state.members.length >= 2);
    $("h2h-result-hint").textContent = abandoned
      ? "Lobby closed."
      : (isEngine() ? "" : "Waiting for the host to start a rematch…");
    // Clear the resume point — the match is done, so a refresh should land in
    // the lobby rather than replaying a finished round.
    saveSnapshot("over", 0);
    showScreen("result");
    // Confetti is for the person who actually won it, not the room.
    if (!abandoned && d.winner === state.me.id) confetti();

    // Brief lock so a fast click doesn't restart before anyone has read the
    // scoreboard. Counts down on the button itself so the wait is explained.
    const btn = $("h2h-rematch");
    if (!btn.hidden) {
      clearInterval(rematchTimer);
      const until = Date.now() + REMATCH_LOCK_MS;
      btn.disabled = true;
      const tickBtn = () => {
        const left = until - Date.now();
        if (left <= 0) {
          clearInterval(rematchTimer);
          rematchTimer = null;
          btn.disabled = false;
          btn.textContent = "Rematch";
          return;
        }
        btn.textContent = "Rematch in " + Math.ceil(left / 1000);
      };
      tickBtn();
      rematchTimer = setInterval(tickBtn, 200);
    }
  }
  let rematchTimer = null;

  // Rematch returns the whole room to the lobby rather than launching straight
  // into another match. That's what makes the lobby the place you adjust
  // settings between games instead of tearing it down and re-inviting everyone.
  $("h2h-rematch").addEventListener("click", () => {
    if (!isEngine()) return;
    send("to-lobby", {});
  });

  function onToLobby() {
    if (isEngine()) track("rematch");
    clearMatchTimers(state.match);
    state.match = null;
    saveSnapshot("lobby", 0);
    $("h2h-stats-head").innerHTML = "";
    $("h2h-stats-body").innerHTML = "";
    $("h2h-feed").innerHTML = "";
    showScreen("lobby");
    refreshRoster();
    // Back to a waiting room, so the remaining slots are joinable again. The
    // players already here never left, so there's nothing to rejoin.
    startDirectoryHeartbeat();
  }

  // Host removing someone. Broadcast rather than sent directly, since Ably has
  // no per-member addressing — each client checks whether it's the target.
  function onKick(d) {
    if (!d || d.target !== state.me.id) {
      refreshRoster();
      return;
    }
    closeH2H();
    showError("h2h-home-error", d.reason === "full"
      ? "That lobby is full."
      : "The host removed you from the lobby.");
    openH2H("home");
  }

  function kickPlayer(clientId) {
    if (!state.isHost || clientId === state.me.id) return;
    send("kick", { target: clientId });
  }

  // A plain copy-to-clipboard scoreboard. navigator.share opened an OS sheet
  // that mostly got dismissed; copying gives you something you can paste into
  // whatever group chat the match was organised in.
  const SPORT_EMOJI = { nba: "🏀", nfl: "🏈", mlb: "⚾", nhl: "🏒" };
  const MEDALS = ["🥇", "🥈", "🥉"];

  function resultText() {
    const r = state.lastResult;
    if (!r) return "";
    const s = r.settings;
    const head = "Athletele Multiplayer " + (SPORT_EMOJI[s.sport] || "");
    const mode = s.sport.toUpperCase() + " · " +
      (s.pool === "active" ? "Active players" : "All-Time") +
      (s.pool === "alltime" && s.team ? " · " + teamName(s.sport, s.team) : "") +
      " · first to " + s.target;
    const width = Math.max(...r.rows.map((x) => x.name.length));
    const board = r.rows
      .map((x, i) => (MEDALS[i] || "  ") + " " + x.name.padEnd(width + 2) + x.pts)
      .join("\n");
    return head + "\n" + mode + "\n\n" + board + "\n\nathletele.com";
  }

  $("h2h-share").addEventListener("click", () => {
    const text = resultText();
    if (!text) return;
    const b = $("h2h-share");
    const done = () => {
      b.textContent = "Copied!";
      b.classList.add("copied");
      setTimeout(() => { b.textContent = "Copy result"; b.classList.remove("copied"); }, 1800);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => prompt("Copy:", text));
    else prompt("Copy:", text);
  });

  // Leaving mid-match drops you back to the multiplayer home screen, so you can
  // go straight into another lobby rather than out to the daily game.
  $("h2h-leave-match").addEventListener("click", () => {
    closeH2H();
    openH2H("home");
  });

  // Result screen: back to the multiplayer menu rather than out to the daily
  // game, so setting up another match is one tap away.
  $("h2h-result-home").addEventListener("click", () => {
    closeH2H();
    openH2H("home");
  });

  // ── Suggestions (match input) ────────────────────────────────────────────
  let h2hActiveSuggestion = -1;

  function h2hSuggestions(query) {
    const qWords = normalize(query).split(" ").filter(Boolean);
    if (!qWords.length) return [];
    const pool = getGuessPool(state.settings.sport, poolCfg(state.settings));
    const out = [];
    for (const p of pool) {
      const tokens = normalize(p.full_name).split(" ");
      if (!qWords.every((qw) => tokens.some((t) => t.startsWith(qw)))) continue;
      out.push(p.full_name);
      if (out.length >= 8) break;
    }
    return out;
  }

  function renderH2hSuggestions(matches) {
    const box = $("h2h-suggestions");
    if (!matches.length) { hideH2hSuggestions(); return; }
    box.innerHTML = matches.map((n) =>
      '<div class="suggestion-item">' + n + "</div>").join("");
    box.classList.add("open");
    h2hActiveSuggestion = -1;
    box.querySelectorAll(".suggestion-item").forEach((el) => {
      el.addEventListener("mousedown", (e) => {
        e.preventDefault();
        $("h2h-guess-input").value = el.textContent;
        hideH2hSuggestions();
        submitH2hGuess();
      });
    });
  }

  function hideH2hSuggestions() {
    const box = $("h2h-suggestions");
    box.classList.remove("open");
    box.innerHTML = "";
    h2hActiveSuggestion = -1;
  }

  $("h2h-guess-input").addEventListener("input", () => {
    const m = state.match;
    if (!m || !m.live) return;
    noteTyping();
    renderH2hSuggestions(h2hSuggestions($("h2h-guess-input").value));
  });

  $("h2h-guess-input").addEventListener("keydown", (e) => {
    const items = Array.from($("h2h-suggestions").querySelectorAll(".suggestion-item"));
    const open = $("h2h-suggestions").classList.contains("open") && items.length;
    if (open && e.key === "ArrowDown") {
      e.preventDefault();
      h2hActiveSuggestion = (h2hActiveSuggestion + 1) % items.length;
      items.forEach((el, i) => el.classList.toggle("active", i === h2hActiveSuggestion));
      return;
    }
    if (open && e.key === "ArrowUp") {
      e.preventDefault();
      h2hActiveSuggestion = (h2hActiveSuggestion - 1 + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle("active", i === h2hActiveSuggestion));
      return;
    }
    if (e.key === "Escape") { hideH2hSuggestions(); return; }
    if (e.key === "Enter") {
      if (open && h2hActiveSuggestion >= 0) {
        e.preventDefault();
        $("h2h-guess-input").value = items[h2hActiveSuggestion].textContent;
      }
      hideH2hSuggestions();
      submitH2hGuess();
    }
  });

  $("h2h-guess-input").addEventListener("blur", () => setTimeout(hideH2hSuggestions, 100));
  $("h2h-guess-btn").addEventListener("click", submitH2hGuess);

  // ── Channel subscription ─────────────────────────────────────────────────
  // Ably can deliver the same message twice — on a reconnect, or if a channel
  // ends up with two subscriptions after a re-entry. That showed up as your own
  // guess appearing twice in your feed while opponents saw it once. Dedupe on
  // the message id so a repeat delivery can never be acted on twice.
  const seenMessages = new Set();
  const seenOrder = [];
  function once(handler) {
    return (msg) => {
      const id = msg.id ||
        [msg.connectionId, msg.timestamp, msg.name, JSON.stringify(msg.data)].join("|");
      if (seenMessages.has(id)) return;
      seenMessages.add(id);
      seenOrder.push(id);
      // Bounded — a long match shouldn't grow this without limit.
      if (seenOrder.length > 400) seenMessages.delete(seenOrder.shift());
      handler(msg.data || {});
    };
  }

  function subscribeMatch(channel) {
    if (channel.__athleteleSubscribed) return; // never wire the same channel twice
    channel.__athleteleSubscribed = true;
    channel.subscribe("match-start", once(onMatchStart));
    channel.subscribe("round-start", once(onRoundStart));
    channel.subscribe("guess", once(onGuess));
    channel.subscribe("typing", once(onTyping));
    channel.subscribe("skip-vote", once(onSkipVote));
    channel.subscribe("round-end", once(onRoundEnd));
    channel.subscribe("match-end", once(onMatchEnd));
    channel.subscribe("to-lobby", once(onToLobby));
    channel.subscribe("kick", once(onKick));
  }

  // A match with nobody left to play against ends rather than running the clock
  // down on an empty room. The engine calls it; the interstitial then closes out.
  function checkAbandoned() {
    const m = state.match;
    if (!m || !isEngine()) return;
    if (state.members.length >= 2) return;
    if (m.live) {
      m.live = false;
      stopTicker();
      lockInput();
      endRound("abandoned");
    }
  }

  // Deep link: /#play/ABCDE prefills the code so an invite link just works.
  function handleHash() {
    const m = location.hash.match(/^#play(?:\/([A-Za-z0-9]{1,5}))?$/);
    if (!m) return;
    const code = m[1] ? m[1].toUpperCase() : null;

    // Reload survival: if we were already in THIS exact lobby before the page
    // reloaded, rejoin with our previous identity — host flag and joinedAt
    // preserved — so a refresh keeps the host as host (and the engine) and drops
    // a mid-match player straight back into the game rather than demoting them to
    // a fresh joiner and leaving the lobby hostless.
    const sess = loadSession();
    if (code && CODE_RE.test(code) && sess && sess.code === code) {
      state.me = { id: myId(), name: (sess.name || savedName() || "player").slice(0, 14) };
      // Land straight on the lobby with a reconnecting note rather than flashing
      // the multiplayer home screen first. The reconnect still takes a moment
      // (re-fetching the sport's player data, which a reload drops from memory),
      // but this reads as "rejoining" instead of "bounced to the menu and back".
      openH2H("lobby");
      setInviteMode(null);
      $("h2h-code-display").textContent = code;
      $("h2h-lobby-hint").textContent = "Reconnecting…";
      enterLobby(code, !!sess.isHost, { joinedAt: sess.joinedAt, settings: sess.settings });
      return;
    }

    openH2H("home");
    if (code && CODE_RE.test(code)) {
      setInviteMode(code);
      // A returning player already has a name saved — take them straight in
      // rather than making them confirm something they've entered before.
      if (savedName()) $("h2h-invite-join").click();
      else $("h2h-name").focus();
    } else {
      setInviteMode(null);
    }
  }

  window.addEventListener("popstate", () => {
    if (location.hash.startsWith("#play")) handleHash();
    else if (!h2hView.hidden) closeH2H();
  });

  window.addEventListener("beforeunload", leaveChannel);

  handleHash();
})();
