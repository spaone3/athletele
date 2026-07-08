const SPORT_FILES = { nba: "data/nba.json", mlb: "data/mlb.json", nfl: "data/nfl.json", nhl: "data/nhl.json" };
const SPORTS = ["nba", "mlb", "nfl", "nhl"];
const STORAGE_KEY = "athletele_v1";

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
  `).join("");
}

// ── State ──────────────────────────────────────────────────────────────────
let datasets = {};
let currentSport = "nba";
let currentMode = "daily";
let infinitePool = "active"; // "active" | "alltime"
let current = null;
let gameOver = false;
let wrongGuesses = [];
let revealedIndices = new Set();   // revealed during gameplay
let lateRevealedIndices = new Set(); // revealed at game-over
let revealOrder = [];

// ── Persistence ────────────────────────────────────────────────────────────
function loadStorage() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; }
  catch { return {}; }
}
function saveStorage(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

// ── Date / Seeded RNG ──────────────────────────────────────────────────────
function todayUTC() {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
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

// ── Player pools ───────────────────────────────────────────────────────────
function getPool(sport) {
  const all = datasets[sport]?.players || [];
  if (currentMode === "daily") return all.filter(p => p.is_active);
  return infinitePool === "active" ? all.filter(p => p.is_active) : all;
}

function getDailyPlayer(sport) {
  const pool = datasets[sport]?.players.filter(p => p.is_active) || [];
  if (!pool.length) return null;
  const seed = dateSeed(todayUTC(), SPORTS.indexOf(sport));
  return pool[seed % pool.length];
}

function getDailyRevealOrder(player, sport) {
  const n = player.seasons.length;
  const seed = dateSeed(todayUTC(), SPORTS.indexOf(sport) + 100);
  return seededShuffle([...Array(n).keys()], seed);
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
let activeSuggestion = -1;

// ── Streak display ─────────────────────────────────────────────────────────
function renderStreaks() {
  const s = loadStorage();
  if (currentMode === "daily") {
    const streak = s.dailyStreak?.streak || 0;
    const best = s.dailyStreak?.bestStreak || 0;
    streakEl.innerHTML = `Daily streak: <strong>${streak}</strong><span class="streak-best"> Best: ${best}</span>`;
  } else {
    const streak = s.infiniteStreak?.streak || 0;
    const best = s.infiniteStreak?.bestStreak || 0;
    streakEl.innerHTML = `Streak: <strong>${streak}</strong><span class="streak-best"> Best: ${best}</span>`;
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

function renderTable(player) {
  const data = datasets[currentSport];
  const columns = data.columns[player.stat_type] || data.columns.default;

  const tr = document.createElement("tr");
  tr.innerHTML = columns.map((c) => `<th>${c.label}</th>`).join("");
  statsHead.innerHTML = "";
  statsHead.appendChild(tr);

  statsBody.innerHTML = "";
  for (let i = 0; i < player.seasons.length; i++) {
    const s = player.seasons[i];
    const row = document.createElement("tr");
    row.innerHTML = columns.map((c) => {
      if (c.key === "team") {
        if (revealedIndices.has(i)) return `<td class="team-revealed">${fmtValue(s[c.key]) || "—"}</td>`;
        if (lateRevealedIndices.has(i)) return `<td class="team-late">${fmtValue(s[c.key]) || "—"}</td>`;
        return `<td class="team-hidden">???</td>`;
      }
      const isPct = c.label.endsWith("%");
      return `<td>${fmtValue(s[c.key], isPct)}</td>`;
    }).join("");
    statsBody.appendChild(row);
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
}

function startGame() {
  resetGameUI();
  if (currentMode === "daily") {
    startDailyGame();
  } else {
    startInfiniteGame();
  }
  renderStreaks();
}

function startDailyGame() {
  const today = todayUTC();
  const s = loadStorage();
  const saved = s.daily?.[currentSport];

  current = getDailyPlayer(currentSport);
  if (!current) return;

  revealOrder = getDailyRevealOrder(current, currentSport);

  if (saved && saved.date === today) {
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
  } else {
    saveDailyState(false, false);
  }

  renderTable(current);
  if (!gameOver) input.focus();
}

function startInfiniteGame() {
  const pool = getPool(currentSport);
  if (!pool.length) return;
  current = pool[Math.floor(Math.random() * pool.length)];
  revealOrder = seededShuffle([...Array(current.seasons.length).keys()], Math.floor(Math.random() * 1e9));
  renderTable(current);
  input.focus();
}

function saveDailyState(solved, failed) {
  const s = loadStorage();
  if (!s.daily) s.daily = {};
  s.daily[currentSport] = {
    date: todayUTC(),
    guesses: wrongGuesses,
    solved,
    failed,
    revealedIndices: [...revealedIndices],
    lateRevealedIndices: [...lateRevealedIndices],
  };
  saveStorage(s);
}

function updateDailyStreak(won) {
  if (!won) return;
  const today = todayUTC();
  const s = loadStorage();
  const ds = s.dailyStreak || { streak: 0, lastDate: null, bestStreak: 0 };
  if (ds.lastDate === today) return; // already counted today
  const prev = new Date(Date.now() - 86400000);
  const yesterday = `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}-${String(prev.getUTCDate()).padStart(2, "0")}`;
  ds.streak = ds.lastDate === yesterday ? ds.streak + 1 : 1;
  ds.lastDate = today;
  ds.bestStreak = Math.max(ds.bestStreak || 0, ds.streak);
  s.dailyStreak = ds;
  saveStorage(s);
}

function updateInfiniteStreak(won) {
  const s = loadStorage();
  const is_ = s.infiniteStreak || { streak: 0, bestStreak: 0 };
  is_.streak = won ? is_.streak + 1 : 0;
  is_.bestStreak = Math.max(is_.bestStreak || 0, is_.streak);
  s.infiniteStreak = is_;
  saveStorage(s);
}

function submitGuess() {
  if (gameOver) return;
  const raw = input.value.trim();
  const guess = normalize(raw);
  if (!guess) return;

  const pool = getPool(currentSport);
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
    showResult("correct", `Correct! It was ${current.full_name}.`);
    updateTriesDisplay();
    if (currentMode === "daily") { saveDailyState(true, false); updateDailyStreak(true); }
    else { updateInfiniteStreak(true); }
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
    showResult("lost", `The answer was ${current.full_name}.`);
    if (currentMode === "daily") { saveDailyState(false, true); }
    else { updateInfiniteStreak(false); }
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
  const pool = getPool(currentSport);
  const matches = [];
  for (const p of pool) {
    const tokens = normalize(p.full_name).split(" ");
    if (qWords.every((qw) => tokens.some((t) => t.startsWith(qw)))) matches.push(p);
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
  document.querySelectorAll(".sport-tab").forEach((el) => el.classList.toggle("active", el.dataset.sport === sport));
  renderLogoBank();
  loadAndStart();
}

const infinitePoolTabs = document.getElementById("infinite-pool-tabs");

function switchMode(mode) {
  currentMode = mode;
  document.querySelectorAll(".mode-tab").forEach((el) => el.classList.toggle("active", el.dataset.mode === mode));
  newPlayerBtn.style.display = mode === "infinite" ? "" : "none";
  infinitePoolTabs.style.display = mode === "infinite" ? "" : "none";
  loadAndStart();
}

function loadAndStart() {
  if (datasets[currentSport]) {
    startGame();
  } else {
    fetch(SPORT_FILES[currentSport]).then((r) => r.json()).then((data) => {
      datasets[currentSport] = data;
      startGame();
    });
  }
}

// ── Event listeners ────────────────────────────────────────────────────────
document.getElementById("guess-btn").addEventListener("click", submitGuess);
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
    infinitePool = el.dataset.pool;
    document.querySelectorAll("[data-pool]").forEach(b => b.classList.toggle("active", b.dataset.pool === infinitePool));
    resetGameUI();
    startInfiniteGame();
    renderStreaks();
  });
});

// ── Modals ─────────────────────────────────────────────────────────────────
function openModal(id) { document.getElementById(id).classList.add("open"); }
function closeModal(id) { document.getElementById(id).classList.remove("open"); }

document.getElementById("info-btn").addEventListener("click", () => openModal("info-modal"));
document.getElementById("feedback-btn").addEventListener("click", () => {
  document.getElementById("feedback-sport").value = currentSport.toUpperCase();
  openModal("feedback-modal");
});
document.querySelectorAll(".modal-close").forEach((btn) => btn.addEventListener("click", () => closeModal(btn.dataset.close)));
document.querySelectorAll(".modal-overlay").forEach((overlay) => overlay.addEventListener("click", (e) => { if (e.target === overlay) closeModal(overlay.id); }));

document.getElementById("feedback-form").addEventListener("submit", async (e) => {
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
renderLogoBank();
loadAndStart();
