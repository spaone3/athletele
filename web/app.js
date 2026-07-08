const SPORT_FILES = {
  nba: "data/nba.json",
  mlb: "data/mlb.json",
  nfl: "data/nfl.json",
  nhl: "data/nhl.json",
};

let datasets = {}; // sport -> { columns, players }
let current = null;
let currentSport = "nba";
let triesLeft = 3;
let gameOver = false;

const statsHead = document.getElementById("stats-head");
const statsBody = document.getElementById("stats-body");
const statusEl = document.getElementById("status");
const triesEl = document.getElementById("tries");
const input = document.getElementById("guess-input");
const suggestionsEl = document.getElementById("suggestions");
let activeSuggestion = -1;
const nbaModeArea = document.getElementById("nba-mode-area");
const nflModeArea = document.getElementById("nfl-mode-area");
const mlbModeArea = document.getElementById("mlb-mode-area");
const mlbTypeArea = document.getElementById("mlb-type-area");

function getSport() {
  return document.querySelector('input[name="sport"]:checked').value;
}

function getMode() {
  const checked = document.querySelector('input[name="mode"]:checked');
  return checked ? checked.value : "all";
}

function hideTeams() {
  return document.getElementById("hide-teams").checked;
}

function getPlayerPool() {
  const data = datasets[currentSport];
  if (!data) return [];

  if (currentSport === "nba") {
    const mode = getMode();
    if (mode === "active") return data.players.filter((p) => p.is_active);
    if (mode === "20ppg") return data.players.filter((p) => p.seasons.some((s) => s.pts >= 20));
    return data.players;
  }

  if (currentSport === "nfl") {
    const checked = document.querySelector('input[name="nfl-mode"]:checked');
    const mode = checked ? checked.value : "active";
    if (mode === "active") return data.players.filter((p) => p.is_active);
    return data.players;
  }

  if (currentSport === "mlb") {
    const modeChecked = document.querySelector('input[name="mlb-mode"]:checked');
    const mode = modeChecked ? modeChecked.value : "active";
    const typeChecked = document.querySelector('input[name="mlb-type"]:checked');
    const statType = typeChecked ? typeChecked.value : "both";

    let pool = data.players;
    if (mode === "active") pool = pool.filter((p) => p.is_active);
    if (statType !== "both") pool = pool.filter((p) => p.stat_type === statType);
    return pool;
  }

  return data.players;
}

function fmtValue(v) {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") {
    return Number.isInteger(v) ? String(v) : v.toFixed(v < 1 && v > -1 ? 3 : 1).replace(/^0\./, ".").replace(/^-0\./, "-.");
  }
  return String(v);
}

function renderHead(columns) {
  const tr = document.createElement("tr");
  tr.innerHTML = columns.map((c) => `<th>${c.label}</th>`).join("");
  statsHead.innerHTML = "";
  statsHead.appendChild(tr);
}

function renderTable(player) {
  const data = datasets[currentSport];
  const columns = data.columns[player.stat_type] || data.columns.default;
  renderHead(columns);

  const teamsHidden = hideTeams();
  statsBody.innerHTML = "";
  for (const s of player.seasons) {
    const tr = document.createElement("tr");
    tr.innerHTML = columns
      .map((c) => {
        if (c.key === "team" && teamsHidden) return "<td>???</td>";
        return `<td>${fmtValue(s[c.key])}</td>`;
      })
      .join("");
    statsBody.appendChild(tr);
  }
}

function updateTriesDisplay() {
  triesEl.textContent = gameOver ? "" : `Tries left: ${triesLeft}`;
}

function pickRandomPlayer() {
  const pool = getPlayerPool();
  if (pool.length === 0) return;
  current = pool[Math.floor(Math.random() * pool.length)];
  triesLeft = 3;
  gameOver = false;
  statusEl.textContent = "";
  statusEl.className = "status";
  input.value = "";
  input.disabled = false;
  hideSuggestions();
  updateTriesDisplay();
  renderTable(current);
  input.focus();
}

function normalize(name) {
  return name.trim().toLowerCase().replace(/[^a-z0-9 ]/g, "");
}

function getSuggestions(query) {
  const qWords = normalize(query).split(" ").filter(Boolean);
  if (qWords.length === 0) return [];
  const pool = getPlayerPool();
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
  if (matches.length === 0) {
    hideSuggestions();
    return;
  }
  suggestionsEl.innerHTML = matches
    .map((p, i) => `<div class="suggestion-item" data-index="${i}">${p.full_name}</div>`)
    .join("");
  suggestionsEl.classList.add("open");
  suggestionsEl.querySelectorAll(".suggestion-item").forEach((el) => {
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      selectSuggestion(matches[Number(el.dataset.index)].full_name);
    });
  });
}

function selectSuggestion(fullName) {
  input.value = fullName;
  hideSuggestions();
  input.focus();
}

function updateActiveSuggestionHighlight(items) {
  items.forEach((el, i) => el.classList.toggle("active", i === activeSuggestion));
  if (activeSuggestion >= 0 && items[activeSuggestion]) {
    items[activeSuggestion].scrollIntoView({ block: "nearest" });
  }
}

function submitGuess() {
  if (gameOver) return;
  const guess = normalize(input.value);
  if (!guess) return;

  if (guess === normalize(current.full_name)) {
    statusEl.textContent = `Correct! It was ${current.full_name}.`;
    statusEl.className = "status correct";
    gameOver = true;
    updateTriesDisplay();
    input.disabled = true;
    return;
  }

  triesLeft -= 1;
  if (triesLeft <= 0) {
    statusEl.textContent = `Out of tries! It was ${current.full_name}.`;
    statusEl.className = "status lost";
    gameOver = true;
    input.disabled = true;
  } else {
    statusEl.textContent = "Wrong, try again.";
    statusEl.className = "status wrong";
  }
  updateTriesDisplay();
  input.value = "";
  input.focus();
}

function loadSport(sport) {
  if (datasets[sport]) {
    currentSport = sport;
    pickRandomPlayer();
    return;
  }
  fetch(SPORT_FILES[sport])
    .then((r) => r.json())
    .then((data) => {
      datasets[sport] = data;
      currentSport = sport;
      pickRandomPlayer();
    });
}

document.getElementById("guess-btn").addEventListener("click", submitGuess);
document.getElementById("new-player-btn").addEventListener("click", pickRandomPlayer);

input.addEventListener("input", () => {
  if (gameOver) return;
  renderSuggestions(getSuggestions(input.value));
});

input.addEventListener("keydown", (e) => {
  const items = Array.from(suggestionsEl.querySelectorAll(".suggestion-item"));
  const isOpen = suggestionsEl.classList.contains("open") && items.length > 0;

  if (isOpen && e.key === "ArrowDown") {
    e.preventDefault();
    activeSuggestion = (activeSuggestion + 1) % items.length;
    updateActiveSuggestionHighlight(items);
    return;
  }
  if (isOpen && e.key === "ArrowUp") {
    e.preventDefault();
    activeSuggestion = (activeSuggestion - 1 + items.length) % items.length;
    updateActiveSuggestionHighlight(items);
    return;
  }
  if (isOpen && e.key === "Escape") {
    hideSuggestions();
    return;
  }
  if (e.key === "Enter") {
    if (isOpen && activeSuggestion >= 0) {
      e.preventDefault();
      selectSuggestion(items[activeSuggestion].textContent);
      return;
    }
    hideSuggestions();
    submitGuess();
  }
});

input.addEventListener("blur", () => {
  setTimeout(hideSuggestions, 100);
});

document.getElementById("hide-teams").addEventListener("change", () => renderTable(current));

document.querySelectorAll('input[name="mode"]').forEach((el) => {
  el.addEventListener("change", pickRandomPlayer);
});
document.querySelectorAll('input[name="nfl-mode"]').forEach((el) => {
  el.addEventListener("change", pickRandomPlayer);
});
document.querySelectorAll('input[name="mlb-mode"]').forEach((el) => {
  el.addEventListener("change", pickRandomPlayer);
});
document.querySelectorAll('input[name="mlb-type"]').forEach((el) => {
  el.addEventListener("change", pickRandomPlayer);
});

document.querySelectorAll('input[name="sport"]').forEach((el) => {
  el.addEventListener("change", (e) => {
    nbaModeArea.style.display = e.target.value === "nba" ? "" : "none";
    nflModeArea.style.display = e.target.value === "nfl" ? "" : "none";
    mlbModeArea.style.display = e.target.value === "mlb" ? "" : "none";
    mlbTypeArea.style.display = e.target.value === "mlb" ? "" : "none";
    loadSport(e.target.value);
  });
});

loadSport("nba");
